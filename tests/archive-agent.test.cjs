'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {unzipSync,strFromU8}=require('../node_modules/fflate/umd/index.js');
const {archiveTurn,buildArchiveContext}=require('../desktop/archive-agent.cjs');
const {compose}=require('../desktop/archive-documents.cjs');
const {preparePlan,confirmedArchive}=require('../desktop/archive-operations.cjs');
const archive={
  avatar:null,defaultIntro:null,homeWall:null,intros:[],folders:[{id:'f',name:'科研',parent:null}],
  albums:[{id:'a',name:'活动'}],photos:[{id:'p',album:'a',file:'pic',name:'合影'}],walls:[{id:'w',name:'风采',items:[{photo:'p',caption:'展览'}]}],
  entries:[{id:'one',name:'课程',body:'课程已交付',folder:'f',date:'',files:['pdf']},{id:'private',name:'其他资料',body:'未选择的材料',folder:null,date:'',files:['privatefile']}],
  files:[{id:'pdf',name:'验收单.pdf',mime:'application/pdf',size:2},{id:'privatefile',name:'内部原件.doc',mime:'x/doc',size:3},{id:'pic',name:'合影.png',mime:'image/png',size:12}]
};
const request={mode:'maintain',format:'docx',refs:['entry:one','folder:f'],originals:['pdf'],uploads:[],folder:'f',dialogue:[{role:'user',text:'请整理课程验收材料'}]};
const change={kind:'entry',action:'edit',id:'one',data:{name:'课程验收'},sources:['entry:one','file:pdf']};
const config={base:'https://example.invalid',model:'fixture',key:'test'};
const respond=(answer,verify=()=>{})=>async(url,opts)=>{
  verify(opts);return {ok:true,json:async()=>({usage:{total_tokens:13},choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]})};
};
test('archive maintenance proposes reviewed changes scoped to selected records',async()=>{
  const usage=[],out={reply:'请确认。',operations:[change]};
  const fake=respond(out,opts=>{
    assert.ok(!opts.body.includes('未选择的材料'));assert.ok(!opts.body.includes('内部原件.doc'));assert.ok(!opts.body.includes('合影.png'));
  });
  const before=structuredClone(archive);
  const result=await archiveTurn({...config,recordUsage:value=>usage.push(value)},archive,request,fake);
  assert.match(result.operations[0].detail,/课程 → 课程验收/);assert.deepEqual(archive,before);
  assert.equal(usage[0].total_tokens,13);
  assert.equal(confirmedArchive(archive,result.proposal,[0],[]).archive.entries[0].name,'课程验收');
  out.operations=[{...change,sources:['entry:private']}];
  await assert.rejects(()=>archiveTurn(config,archive,request,fake),/来源/);
  assert.throws(()=>buildArchiveContext(archive,{...request,originals:['privatefile']}),/范围/);
});
test('writing mode reads selected non-ledger records and never produces a mutation plan',async()=>{
  const input={...request,mode:'write',refs:['photo:p','wall:w'],originals:['pic']};
  const out={reply:'草稿',operations:[{kind:'wall',action:'delete',id:'w'}],document:{title:'团队展示',body:'已举办展览',sources:['wall:w','photo:p']}};
  const result=await archiveTurn(config,archive,input,respond(out,opts=>{
    assert.ok(opts.body.includes('展览'));assert.ok(opts.body.includes('合影.png'));assert.ok(!opts.body.includes('课程已交付'));
  }));
  assert.ok(!result.proposal);assert.deepEqual(result.operations,[]);assert.deepEqual(result.document.sources,out.document.sources);
});
test('archive plan covers typed media, profile and team records with temporary references and atomic apply',()=>{
  const source='upload:photo1',input={...request,refs:['avatar','wall:w','folder:f','entry:one'],uploads:[{id:source,name:'新合影.png',mime:'image/png',size:8}]};
  const ops=[
    {kind:'avatar',action:'edit',data:{file:source}},
    {kind:'intro',action:'create',id:'new:intro',data:{name:'简介',text:'团队介绍'}},
    {kind:'intro',action:'default',id:'new:intro'},
    {kind:'album',action:'create',id:'new:album',data:{name:'新相册'}},
    {kind:'photo',action:'create',id:'new:photo',data:{name:'新合影',album:'new:album',file:source}},
    {kind:'wall',action:'create',id:'new:wall',data:{name:'展示',aspect:'9:16',items:[{photo:'new:photo',caption:'活动现场'}]}},
    {kind:'wall',action:'pin',id:'new:wall'},
    {kind:'folder',action:'create',id:'new:folder',data:{name:'验收',parent:'f'}},
    {kind:'entry',action:'edit',id:'one',data:{folder:'new:folder',files:['file:pdf',source]}}
  ];
  const {plan,reviews}=preparePlan(archive,buildArchiveContext(archive,input),input,ops,[]);
  assert.ok(reviews[0].detail.includes('新合影.png'));assert.deepEqual(reviews[4].uploads,[source]);
  assert.throws(()=>confirmedArchive(archive,plan,[4],[]),/前置步骤/);
  assert.throws(()=>confirmedArchive(archive,plan,[0],[]),/原件/);
  const data=confirmedArchive(archive,plan,ops.map((_,i)=>i),[{source,bytes:Buffer.from('89504e470d0a1a0a','hex')}]);
  assert.equal(data.uploads.length,1);const a=data.archive,photo=a.photos.at(-1);
  assert.equal(photo.file,a.avatar);assert.equal(photo.album,a.albums.at(-1).id);assert.equal(a.entries[0].folder,a.folders.at(-1).id);
  assert.equal(a.walls.at(-1).items[0].photo,photo.id);assert.equal(a.homeWall,a.walls.at(-1).id);assert.equal(a.defaultIntro,a.intros.at(-1).id);
  assert.equal(a.walls.at(-1).aspect,'9:16');
});
test('a wall-only aspect edit can be reviewed without selecting its photos; edits to the list preserve that aspect',()=>{
  const old=structuredClone(archive);
  old.walls[0].items[0].aspect='3:4';
  const input={...request,originals:[],refs:['wall:w']},scope=buildArchiveContext(old,input);
  assert.equal(scope.context.walls[0].aspect,'3:4');
  assert.deepEqual(scope.context.walls[0].items,[{photo:'p',caption:'展览'}]);
  const edit={kind:'wall',action:'edit',id:'w',data:{aspect:'16:9'}};
  const prepared=preparePlan(old,scope,input,[edit],[]);
  assert.match(prepared.reviews[0].detail,/整墙展示比例：3:4 → 16:9/);
  const updated=confirmedArchive(old,prepared.plan,[0],[]).archive;
  assert.equal(updated.walls[0].aspect,'16:9');
  assert.deepEqual(updated.walls[0].items,scope.context.walls[0].items);
  assert.throws(()=>preparePlan(old,scope,input,[{...edit,data:{aspect:'bad'}}],[]),/展示比例/);
  const all={...input,refs:['wall:w','photo:p']},selected=buildArchiveContext(updated,all);
  const edits=data=>preparePlan(updated,selected,all,[{...edit,data}],[]);
  assert.throws(()=>edits({items:[{photo:'p',aspect:'1:1'}]}),/整面墙/);
  const caption=edits({items:[{photo:'p',caption:'新图注'}]});
  assert.deepEqual(confirmedArchive(updated,caption.plan,[0],[]).archive.walls[0],
    {id:'w',name:'风采',aspect:'16:9',items:[{photo:'p',caption:'新图注'}]});
});
test('scope, cycles, dangling references and altered deletion side effects are rejected',()=>{
  const input={...request,refs:['photo:p','wall:w','folder:f','entry:one']},scope=buildArchiveContext(archive,input);
  const build=ops=>preparePlan(archive,scope,input,ops,[]);
  assert.throws(()=>build([{kind:'entry',action:'edit',id:'private',data:{body:'bad'}}]),/未选中/);
  assert.throws(()=>build([{kind:'folder',action:'edit',id:'f',data:{parent:'f'}}]),/目录/);
  assert.throws(()=>build([{kind:'entry',action:'edit',id:'one',data:{folder:'missing'}}]),/未选中/);
  const wall={kind:'wall',action:'edit',id:'w',data:{items:[]}},photo={kind:'photo',action:'delete',id:'p'};
  const {plan}=build([wall,photo]);assert.throws(()=>confirmedArchive(archive,plan,[1],[]),/前置步骤/);
  const next=confirmedArchive(archive,plan,[0,1],[]).archive;
  assert.deepEqual(next.photos,[]);assert.deepEqual(next.walls[0].items,[]);assert.ok(!next.files.some(f=>f.id==='pic'));
});
test('generated Office and text files are genuine editable packages and preserve literal values',()=>{
  const part=(zip,key)=>strFromU8(unzipSync(zip)[key]);
  const docx=compose('docx','验收单','## 团队\n完成 A&B');assert.match(part(docx,'word/document.xml'),/完成 A&amp;B/);
  const xlsx=compose('xlsx','台账','编号\t说明\n001\t=1+2');assert.match(part(xlsx,'xl/worksheets/sheet1.xml'),/inlineStr.*001.*=1\+2/);assert.ok(!part(xlsx,'xl/worksheets/sheet1.xml').includes('<f>'));
  const pptx=compose('pptx','汇报','# 成果甲\n阶段一\n# 成果乙\n阶段二');
  assert.match(part(pptx,'ppt/slides/slide1.xml'),/成果甲/);assert.match(part(pptx,'ppt/slides/slide2.xml'),/阶段二/);
  assert.match(part(pptx,'ppt/presentation.xml'),/archiveSlide2/);
  for(const ext of ['md','txt'])assert.match(strFromU8(compose(ext,'年度团队总结','成果')), /年度团队总结\r\n\r\n成果/);
});
