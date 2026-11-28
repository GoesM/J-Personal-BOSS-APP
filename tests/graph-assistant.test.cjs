'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {emptyTeam}=require('../desktop/library.cjs');
const {propose,graphTurn}=require('../desktop/graph-plan.cjs');
const {prepare}=require('../desktop/member-agent.cjs');
const scope={root:null,area:'task'};
function setup(){
  const m=emptyTeam();
  m.people.push({id:'p',name:'小林',status:'在队',gender:'女',skills:[],info:{},note:''});
  return m;
}
test('compound task draft creates real dependencies, remains separate from live data, and rejects invalid updates',()=>{
  const m=setup(),plan=propose(m,scope,[
    {kind:'project',action:'create',id:'new_project',fields:{name:'报告'}},
    {kind:'task',action:'create',id:'new_a',project:'new_project',fields:{name:'收集',owners:['p']}},
    {kind:'task',action:'create',id:'new_b',project:'new_project',fields:{name:'审阅'}},
    {action:'link',from:'new_a',to:'new_b'}
  ]);
  const next=plan.model,[a,b]=next.cards;
  assert.equal(m.cards.length,0);assert.equal(next.taskEdges[0].from,a.id);
  assert.throws(()=>propose(next,scope,[{action:'edit',kind:'task',id:b.id,fields:{status:'推进中'}}]),/前置/);
  const done=propose(next,scope,[{action:'edit',kind:'task',id:a.id,fields:{status:'已完成'}},{action:'edit',kind:'task',id:b.id,fields:{due:'2027-03-01'}}]);
  assert.ok(done.model.cards[0].completedAt);assert.equal(done.model.cards[1].due,'2027-03-01');
  const del=propose(next,scope,[{action:'delete',kind:'task',id:a.id}]);assert.equal(del.model.taskEdges.length,0);assert.ok(del.notes.some(n=>n.includes('移除连线')));
});
test('task assistant can create a root task chain and cannot write cards to a grouping folder',()=>{
  const model=setup();
  model.spaces.push({id:'folder',name:'论文',type:'project',main:'f-main',grouped:true});
  model.chains.push({id:'f-main',space:'folder',name:'主任务链',parent:null,order:[]});
  const create={action:'create',kind:'task',id:'new_task',project:'folder',fields:{name:'核对'}};
  assert.throws(()=>propose(model,scope,[create]),/范围/);
  const plan=propose(model,scope,[{action:'create',kind:'project',id:'new_chain',fields:{name:'核对清单'}},{...create,project:'new_chain'}]);
  const chain=plan.model.spaces.find(s=>s.name==='核对清单');
  assert.ok(chain.chainOnly&&!chain.directory);
  assert.equal(plan.model.cards[0].space,chain.id);
  assert.ok(plan.notes.some(line=>line.includes('新建任务链')));
});
test('skill plan respects branch scope and retains inherited roster on first child',()=>{
  const m=setup();m.skills={s:{name:'分析',note:'',x:0,y:0},other:{name:'规划',note:'',x:0,y:0}};m.people[0].skills=['s'];
  const scope={area:'skill',root:'s'};
  const result=propose(m,scope,[{action:'create',kind:'skill',id:'new_s',fields:{name:'采集',explorers:['p']}}]);
  assert.equal(Object.keys(result.model.skills).length,4);assert.notDeepEqual(result.model.people[0].skills,['s']);
  assert.throws(()=>propose(m,scope,[{action:'edit',kind:'skill',id:'other',fields:{name:'错误'}}]),/范围/);
  assert.throws(()=>propose(m,scope,[{action:'create',kind:'skill',id:'new_a',fields:{name:'解析',masters:['absent']}}]),/成员/);
});
test('both assistants send real image and native file parts without seeding person profile fields',async()=>{
  const config={model:'fixture',base:'https://fixture.invalid',key:'fixture'};
  const images=['data:image/png;base64,iVBORw0KGgo='],files=[{filename:'table.pdf',file_data:'data:application/pdf;base64,JVBERg=='}];
  const reply=out=>async(url,opts)=>{
    const parts=JSON.parse(opts.body).messages[1].content;
    assert.deepEqual(parts.map(p=>p.type),['text','image_url','file']);
    assert.equal(parts[2].file.filename,'table.pdf');assert.ok(!parts[0].text.includes('private-note'));
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(out)}}]});
  };
  const m=setup();m.people[0].note='private-note';
  const graph=await graphTurn(config,m,{...scope,dialogue:[{text:'请梳理'}],images,files},reply({reply:'还需要哪些信息？',ops:[]}));
  assert.deepEqual(graph.notes,[]);
  const member=await prepare(config,m,'member-talk',{dialogue:[{text:'给小林填表'}],images,files},reply({reply:'请核对模板',intent:'export',ids:['p','missing'],instructions:'按给定模板'}));
  assert.deepEqual(member.ids,['p']);assert.equal(member.intent,'export');
  assert.deepEqual(await prepare(config,m,'headers',{images,files},reply({headers:['姓名','部门']})),['姓名','部门']);
  assert.equal(await prepare(config,m,'transcribe',{images,files},reply({text:'小林'})),'小林');
});

test('image form detection returns editable bounded regions and rejects off-page writes',async()=>{
  const settings={base:'https://example.invalid',model:'fixture',key:'fixture'};
  const request={images:['data:image/png;base64,YQ==']},model=setup();
  const respond=field=>async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({fields:[field]})}}]});
  const field={name:'姓名',x:150,y:200,w:250,h:75};
  assert.deepEqual(await prepare(settings,model,'image-layout',request,respond(field)),[field]);
  await assert.rejects(prepare(settings,model,'image-layout',request,respond({...field,x:960})),/超出图片/);
});
