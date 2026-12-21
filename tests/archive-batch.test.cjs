'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {extractArchiveMaterial,validateExtractionSource,archiveTurn}=require('../desktop/archive-agent.cjs');
const {confirmedArchive}=require('../desktop/archive-operations.cjs');
const config={base:'https://example.invalid',model:'archive-test',key:'unused'};
const archive={intros:[],albums:[],folders:[],walls:[],photos:[],entries:[
  {id:'entry',name:'以往成果',body:'年度课题验收',files:['original']},
  {id:'other',name:'无关材料',body:'',files:['private']}
],files:[
  {id:'original',name:'依据.txt',mime:'text/plain',size:16},
  {id:'private',name:'其他.txt',mime:'text/plain',size:16}
]};
const image='data:image/png;base64,iVBORw0KGgo=';
const source={id:'upload:proof',name:'验收.png',text:''};
const input={mode:'maintain',material:source,images:[image],instructions:'依据编号归档'};
function scriptedExtract(provider){
  return async (_,options)=>{
    const wire=JSON.parse(options.body),content=wire.messages[1].content;
    const page=JSON.parse(Array.isArray(content)?content[0].text:content);
    return provider(page,wire.max_tokens,Array.isArray(content)?content.slice(1):[]);
  };
}
const pageReply=(value,reason='stop')=>Response.json({usage:{completion_tokens:7},choices:[{finish_reason:reason,message:{content:JSON.stringify(value)}}]});
const truncated=()=>pageReply({facts:['被截断的内容不能作为事实'],uncertainties:[]},'length');
function fakeModel(reply){
  return async (_url,options)=>{
    const {messages}=JSON.parse(options.body),content=messages[1].content;
    const body=JSON.parse(Array.isArray(content)?content[0].text:content);
    const result=reply(body,content,messages[0].content);
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}],usage:{total_tokens:6}});
  };
}
test('each selected original or upload must match its source identity and filename',()=>{
  const request={...input,refs:['entry:entry'],originals:['original'],uploads:[{id:source.id,name:source.name}]};
  validateExtractionSource(archive,request);
  validateExtractionSource(archive,{...request,mode:'write'});
  const stored={...input.material,id:'file:original',name:'依据.txt'};
  validateExtractionSource(archive,{...request,material:stored});
  for(const overrides of [
    {originals:[],material:stored},{refs:[]},{originals:['private']},
    {material:{...stored,name:'另一个文件.txt'}},{uploads:[]},{mode:'unknown'}
  ])assert.throws(()=>validateExtractionSource(archive,{...request,...overrides}));
});
test('one original can span batches without losing text, images or source; suggestions cannot perform writes',async()=>{
  const records=[],usage=[],instructions='核对每项成果的编号和日期';
  const raw='展览台账'.repeat(2100)+'\n'+'补充证明'.repeat(1400)+'\n末行';
  const images=Array.from({length:5},(_,i)=>'data:image/jpeg;base64,'+Buffer.from(String(i)).toString('base64'));
  const result=await extractArchiveMaterial({...config,recordUsage:u=>usage.push(u)},
    {...input,images,instructions,material:{...source,text:raw}},
    fakeModel((body,content)=>{
      records.push({body,imgs:content.slice(1).map(p=>p.image_url.url)});
      return {id:'upload:invented',facts:['证书编号 '+body.part],uncertainties:['记录乙日期不清'],
        operations:[{kind:'folder',action:'create'}]};
    }));
  assert.equal(records.length,3);
  assert.equal(records.map(r=>r.body.text).join(''),raw);
  assert.deepEqual(records.flatMap(r=>r.imgs),images);
  assert.ok(records.every(r=>r.body.instructions===instructions&&r.body.filename===source.name&&r.body.parts===3));
  assert.deepEqual(usage.map(u=>u.total_tokens),[6,6,6]);
  assert.deepEqual(result,{id:source.id,name:source.name,text:'已识别事实\n证书编号 1\n证书编号 2\n证书编号 3\n\n待核对项\n记录乙日期不清',images:[],files:[]});
});
test('an invalid extraction reports its source and batch, without returning partial results',async()=>{
  let calls=0;
  await assert.rejects(extractArchiveMaterial(config,{...input,images:[image,image,image]},fakeModel(()=>{
    if(++calls===2)return {reply:'不能辨认'};
    return {facts:['识别完成'],uncertainties:[]};
  })),/验收\.png.*2\/2.*格式异常/);
  assert.equal(calls,2);
});
test('a dense scan resumes at the last accepted row with more output space and a smaller page',async()=>{
  const calls=[],usage=[];
  const digest=await extractArchiveMaterial({...config,recordUsage:u=>usage.push(u)},input,scriptedExtract((p,tokens)=>{
    calls.push([p.after||'',p.pageSize,tokens]);
    if(!p.after)return pageReply({facts:['成果 A-01，编号 501'],uncertainties:[],next:'第一行 / A-01'});
    if(calls.length===2)return truncated();
    return pageReply({facts:['成果 A-02，编号 502'],uncertainties:[],next:null});
  }));
  assert.deepEqual(calls,[['',12,4096],['第一行 / A-01',12,4096],['第一行 / A-01',4,8192]]);
  assert.equal(usage.length,3);assert.match(digest.text,/A-01，编号 501\n成果 A-02，编号 502/);
  assert.doesNotMatch(digest.text,/截断/);assert.ok(!digest.incomplete);
});
test('only persistently truncated pictures request tiles, keeping facts verified from the other picture',async()=>{
  const second='data:image/png;base64,QUJD';
  const digest=await extractArchiveMaterial(config,{...input,canTileImages:true,images:[image,second]},scriptedExtract((_,__,parts)=>
    parts.length===1&&parts[0].image_url.url===image?pageReply({facts:['首张凭证 A-123'],uncertainties:[]}):truncated()));
  assert.deepEqual(digest.tileImages,[2]);
  assert.match(digest.text,/首张凭证 A-123/);assert.doesNotMatch(digest.text,/截断/);
  const region={x:0,y:420,width:640,height:160,fullWidth:640,fullHeight:580,depth:2};
  const visited=[];
  const leaf=await extractArchiveMaterial(config,{...input,imageRegion:region,canTileImages:false},scriptedExtract((p,tokens)=>{
    assert.deepEqual(p.imageRegion,region);visited.push([p.pageSize,tokens]);return truncated();
  }));
  assert.deepEqual(visited,[[12,4096],[4,8192],[1,8192]]);
  assert.equal(leaf.incomplete,true);assert.ok(!leaf.tileImages);
  assert.match(leaf.text,/未完整识别[\s\S]*0, 420, 640, 160/);
  assert.doesNotMatch(leaf.text,/被截断的内容|请减少/);
});
test('a service that cannot reserve the higher ceiling can still answer the smaller page',async()=>{
  const calls=[];
  const result=await extractArchiveMaterial(config,input,scriptedExtract((p,tokens)=>{
    calls.push(tokens);
    if(p.pageSize===12)return truncated();
    if(tokens>4096)return Response.json({error:{code:'context_length_exceeded'}},{status:400});
    return pageReply({facts:['已校对'],uncertainties:[]});
  }));
  assert.deepEqual(calls,[4096,8192,4096]);assert.match(result.text,/已校对/);
});
test('a filtered continuation is surfaced without accepting an incomplete prior page as success',async()=>{
  let calls=0;
  await assert.rejects(extractArchiveMaterial(config,{...input,mode:'write'},scriptedExtract(p=>{
    calls++;
    return p.after?pageReply({},'content_filter'):pageReply({facts:['第一项'],uncertainties:[],next:'第一项'});
  })),{code:'content_filter'});
  assert.equal(calls,2);
});
test('native binary inputs stay native and only summary text is needed to assemble a confirmed plan',async()=>{
  const native={filename:'凭证.pdf',file_data:'data:application/pdf;base64,JVBERg=='};
  const material={...source,name:native.filename};
  const digest=await extractArchiveMaterial(config,{...input,material,files:[native],images:[]},fakeModel((_body,content)=>{
    assert.deepEqual(content[1],{type:'file',file:native});
    return {facts:['编号 EX-01'],uncertainties:[]};
  }));
  const snapshot=structuredClone(archive);
  const request={mode:'maintain',format:'docx',dialogue:[{role:'user',text:'核对成果'}],refs:['entry:entry'],originals:[],materials:[digest],
    uploads:[{id:source.id,name:native.filename,mime:'application/pdf',size:4}]};
  const result=await archiveTurn(config,archive,request,fakeModel((payload,content)=>{
    assert.equal(typeof content,'string');
    assert.deepEqual(payload.materials,[digest]);
    assert.ok(!content.includes('base64')&&!content.includes('无关材料'));
    return {reply:'请核对',operations:[{kind:'entry',action:'edit',id:'entry',data:{name:'编号 EX-01'},sources:[digest.id]}]};
  }));
  assert.deepEqual(archive,snapshot);
  assert.equal(result.operations.length,1);
  assert.equal(confirmedArchive(archive,result.proposal,[0],[]).archive.entries[0].name,'编号 EX-01');
});
test('explicit compact retry uses the summaries once, and only when assembling a text-only maintenance plan',async()=>{
  const materials=['a','b'].map(key=>({id:'upload:'+key,name:key+'.png',text:'已识别事实\n记录 '+key,images:[],files:[]}));
  const request={mode:'maintain',format:'docx',dialogue:[{role:'user',text:'登记成果'}],refs:[],materials,
    uploads:materials.map(m=>({id:m.id,name:m.name,mime:'image/png',size:8})),compactPlan:true};
  for(const [overrides,expected] of [
    [{},true],[{compactPlan:false},false],[{mode:'write'},false],[{images:[image]},false],[{materials:[materials[0]]},false]
  ]){
    let calls=0;
    await archiveTurn(config,archive,{...request,...overrides},fakeModel((body,_content,prompt)=>{
      calls++;
      assert.equal(prompt.includes('本次仅精简汇总方案'),expected);
      assert.deepEqual(body.materials,overrides.materials||materials);
      return {reply:'请核对',operations:[]};
    }));
    assert.equal(calls,1);
  }
});
