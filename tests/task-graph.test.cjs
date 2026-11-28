'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {TaskGraph}=require('../src/task-graph.js');
const {emptyTeam,Library,validate,filename}=require('../desktop/library.cjs');

function fixture(){
  const m=emptyTeam();
  m.spaces.push({id:'p',name:'项目',type:'project',main:'main'});
  m.people.push({id:'active',name:'甲',gender:'女',status:'在队',skills:[],info:{}},
    {id:'left',name:'乙',gender:'男',status:'已离队',skills:[],info:{}});
  const card=(id,status='未开始')=>({id,name:id,space:'p',owners:[],status,block:'',note:'',due:''});
  m.cards.push(card('A','已完成'),card('B'),card('P'),card('Q'),card('C','已完成'),card('D'));
  m.chains.push({id:'main',space:'p',name:'主链',parent:null,order:['A','P','B','Q']},
    {id:'child',space:'p',name:'子链',parent:'P',order:['C','D']});
  return m;
}
const dep=(from,to)=>({from,to,kind:'dependency',label:''});
const related=(from,to)=>({from,to,kind:'related',label:'共用资料'});

test('a project counts each nested or unplaced leaf once and excludes tasks owned by other projects',()=>{
  const m=fixture(),example=m.cards[0];
  m.cards.push({...example,id:'E',status:'推进中'},{...example,id:'F',status:'阻塞',block:'等评审'},
    {...example,id:'unplaced',status:'未开始'},{...example,id:'otherTask',space:'other'});
  m.chains.push({id:'deep',space:'p',name:'孙链',parent:'D',order:['E','F']});
  m.taskEdges.push(dep('A','E'));
  const graph=new TaskGraph(m),summary=graph.projectSummary('p');
  assert.equal(summary.cardCount,9);
  assert.equal(summary.total,7);
  assert.deepEqual(summary.counts,{'未开始':3,'推进中':1,'阻塞':1,'已完成':2});
  assert.equal(summary.status,'阻塞');
  assert.equal(graph.projectSummary('other').total,1);
  assert.equal(graph.projectSummary('other').status,'已完成');
  m.chains[2].order=[];
  const rearranged=new TaskGraph(m).projectSummary('p');
  assert.equal(rearranged.total,8);
  assert.deepEqual(rearranged.counts,{'未开始':4,'推进中':1,'阻塞':1,'已完成':2});
});

test('project status uses parent-card rules for empty, uniform and mixed workloads',()=>{
  const m=fixture();
  assert.deepEqual(new TaskGraph(m).projectSummary('empty'),{cardCount:0,total:0,status:'未开始',completedAt:null,
    counts:{'未开始':0,'推进中':0,'阻塞':0,'已完成':0}});
  for(const card of m.cards)card.status='未开始';
  assert.equal(new TaskGraph(m).projectSummary('p').status,'未开始');
  m.cards[0].status='已完成';
  assert.equal(new TaskGraph(m).projectSummary('p').status,'推进中');
  for(const card of m.cards)card.status='已完成';
  assert.equal(new TaskGraph(m).projectSummary('p').status,'已完成');
});

test('new tasks have independent readiness; assignment follows roster and unblocks after all explicit prerequisites complete',()=>{
  const m=fixture();
  m.taskEdges.push(dep('A','B'),dep('D','B'));
  const b=m.cards.find(c=>c.id==='B');
  b.owners=['left'];
  let graph=new TaskGraph(m);
  assert.deepEqual(graph.get('B').waiting,['D']);
  assert.equal(graph.get('B').needsOwner,false);assert.equal(graph.get('Q').needsOwner,true);
  m.cards.find(c=>c.id==='D').status='已完成';graph=new TaskGraph(m);
  assert.equal(graph.get('B').needsOwner,true);assert.equal(graph.get('P').needsOwner,false);
  b.owners.push('active');assert.equal(new TaskGraph(m).get('B').needsOwner,false);
  assert.equal(graph.get('P').status,'已完成');
});

test('parents aggregate exact leaf counts, blocked reasons and inherited gates; editing edges preserves conflicting task states',()=>{
  const m=fixture();m.taskEdges.push(dep('B','P'));
  const d=m.cards.find(c=>c.id==='D');Object.assign(d,{status:'阻塞',block:'缺资料'});
  const graph=new TaskGraph(m);
  const parent=graph.get('P');assert.equal(parent.status,'阻塞');assert.deepEqual(parent.blocked,['D']);
  assert.deepEqual(parent.leaves,['C','D']);assert.equal(parent.counts['已完成'],1);
  assert.deepEqual(parent.waiting,['B']);assert.deepEqual(graph.get('D').waiting,['B']);
  assert.equal(parent.needsOwner,false);assert.equal(graph.get('D').needsOwner,false);
  assert.deepEqual(new Set(graph.conflicts),new Set(['P','C','D']));
  validate(m);
  m.taskEdges=[];const independent=new TaskGraph(m);
  assert.deepEqual(independent.conflicts,[]);assert.equal(independent.get('D').status,'阻塞');
  assert.equal(independent.get('P').needsOwner,true);
  m.chains[1].order=['C'];assert.equal(new TaskGraph(m).get('P').status,'已完成');
});

test('cycles through descendants or ancestors and malformed or duplicate edges are rejected; related edges are rejected',()=>{
  const m=fixture();
  for(const pairs of [[dep('A','B'),dep('B','A')],[dep('P','C')],[dep('C','P')],[dep('P','B'),dep('B','D')]]){
    m.taskEdges=pairs;assert.throws(()=>new TaskGraph(m),/循环/);
  }
  m.taskEdges=[dep('P','B'),related('B','D')];assert.throws(()=>validate(m));
  m.taskEdges=[dep('P','B'),dep('P','B')];assert.throws(()=>validate(m),/相同/);
  m.taskEdges=[dep('B','B')];assert.throws(()=>validate(m),/自身/);
  m.taskEdges=[dep('A','no-card')];assert.throws(()=>validate(m),/对应的任务/);
  m.taskEdges=[dep('P','Q')];m.chains[1].parent='Q';assert.doesNotThrow(()=>validate(m));
  m.cards.find(c=>c.id==='C').space='other';m.taskEdges=[dep('A','C')];
  assert.throws(()=>new TaskGraph(m),/同一任务链/);
});

test('v5 upgrades all teams with original layouts, ownership and blocking text; ordering never introduces dependency edges',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-tasks-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const old=new Library(dir,true);
  const first=old.update('create',{...old.state(),name:'甲'}).active;
  const second=old.update('create',{...old.state(),name:'乙'}).active;
  const legacy=fixture();delete legacy.taskEdges;
  for(const [i,c] of legacy.cards.entries()){
    delete c.status;delete c.owners;Object.assign(c,{skills:[],person:i===0?'active':'',progress:[0,5,100,100,0,0][i],block:i===3?' 等物料 ':'',note:'原备注'});
  }
  const json=JSON.stringify(legacy);
  old.db.prepare('UPDATE teams SET model=?').run(json);old.db.exec('PRAGMA user_version=5');old.close();
  const lib=new Library(dir);
  try{
    for(const id of [first,second]){
      const state=lib.update('select',{...lib.state(),id});
      assert.deepEqual(state.model.cards.map(c=>c.status),['未开始','推进中','已完成','阻塞','未开始','未开始']);
      assert.deepEqual(state.model.cards[0].owners,['active']);assert.equal(state.model.cards[3].block,'等物料');
      assert.deepEqual(state.model.chains,legacy.chains);assert.deepEqual(state.model.taskEdges,[]);
      assert.ok(state.model.cards.every(c=>!('progress' in c)&&!('person' in c)&&!('skills' in c)));
    }
  }finally{lib.close()}
  const backup=fs.readdirSync(dir).filter(f=>f.startsWith(filename+'.v5-'));assert.equal(backup.length,1);
  const db=new DatabaseSync(path.join(dir,backup[0]));try{assert.equal(db.prepare('SELECT model FROM teams').get().model,json)}finally{db.close()}
});

test('saves require valid multi-owner membership, blocked reason and finite optional canvas position',()=>{
  const m=fixture(),c=m.cards[0];c.owners=['active','left'];validate(m);
  c.owners=['active','active'];assert.throws(()=>validate(m));
  c.owners=['unknown'];assert.throws(()=>validate(m));
  c.owners=[];c.status='阻塞';c.block=' ';assert.throws(()=>validate(m),/阻塞原因/);
  c.block='等材料';validate(m);c.status='已完成';assert.throws(()=>validate(m),/只有阻塞/);
  c.block='';c.canvasPosition={x:-5,y:26};validate(m);
  c.canvasPosition.x=Infinity;assert.throws(()=>validate(m));delete c.canvasPosition;
  c.cardSize={width:180,height:64};validate(m);
  c.cardSize={width:900,height:640};validate(m);
  for(const size of [null,{width:179,height:80},{width:380,height:64.5},{width:901,height:640},{width:220,height:641}]){
    c.cardSize=size;assert.throws(()=>validate(m));
  }
});

test('library preserves a newly conflicting state after an edge edit but rejects manual advances while gated',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-conflicts-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const lib=new Library(dir,true);
  try{
    const state=lib.update('create',{...lib.state(),name:'测试'});
    const m=state.model=fixture(),a=m.cards[0];
    const save=()=>{state.revision=lib.update('save',state).revision};
    save();m.taskEdges=[dep('B','A')];save();assert.equal(a.status,'已完成');
    a.note='仍需确认';save();
    a.status='推进中';assert.throws(save,/目前只能设为未开始/);
    assert.equal(lib.state().model.cards[0].status,'已完成');
    a.status='未开始';save();assert.deepEqual(new TaskGraph(lib.state().model).conflicts,[]);
  }finally{lib.close()}
});

test('moving the last children out preserves a conflicting parent’s effective blocked state',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-parent-leaf-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const lib=new Library(dir,true);
  try{
    const state=lib.update('create',{...lib.state(),name:'父子变更'});
    const m=state.model=fixture();
    const save=()=>{state.revision=lib.update('save',state).revision};
    Object.assign(m.cards.find(c=>c.id==='D'),{status:'阻塞',block:'等验收材料'});
    save();m.taskEdges.push(dep('B','P'));save();
    const parent=m.cards.find(c=>c.id==='P');
    assert.equal(parent.status,'未开始');assert.equal(new TaskGraph(m).get('P').status,'阻塞');
    m.chains[0].order.push(...m.chains[1].order);m.chains[1].order=[];
    Object.assign(parent,{status:'阻塞',block:'D · 等验收材料'});save();
    const graph=new TaskGraph(lib.state().model);assert.deepEqual(graph.conflicts,['P']);assert.equal(graph.get('P').status,'阻塞');
    parent.status='已完成';parent.block='';assert.throws(save,/目前只能设为未开始/);
  }finally{lib.close()}
});

test('v7 backup retains related edges while v8 retains only task dependencies',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-edges-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const old=new Library(dir,true),m=fixture();
  old.update('create',{...old.state(),name:'升级测试'});
  m.taskEdges=[dep('A','B'),related('P','Q')];
  const snapshot=JSON.stringify(m);
  old.db.prepare('UPDATE teams SET model=?').run(snapshot);old.db.exec('PRAGMA user_version=7');old.close();
  const lib=new Library(dir);
  try{assert.deepEqual(lib.state().model.taskEdges,[dep('A','B')])}finally{lib.close()}
  const backup=fs.readdirSync(dir).find(f=>f.startsWith(filename+'.v7-'));
  const db=new DatabaseSync(path.join(dir,backup));
  try{assert.equal(db.prepare('SELECT model FROM teams').get().model,snapshot)}finally{db.close()}
});

test('parent and project completion times follow the latest completed leaf and flag undated legacy work',()=>{
  const m=fixture(),early='2026-09-10T10:00:00.000Z',late='2026-11-24T10:00:00.000Z';
  for(const c of m.cards){c.status='已完成';c.completedAt=early}
  const last=m.cards.find(c=>c.id==='D');last.completedAt=late;
  m.spaces[0].archivedAt=early;
  let graph=validate(m);
  assert.equal(graph.get('P').completedAt,late);assert.equal(graph.projectSummary('p').completedAt,late);
  delete last.completedAt;graph=validate(m);
  assert.equal(graph.projectSummary('p').status,'已完成');assert.equal(graph.projectSummary('p').completedAt,null);
  last.status='推进中';assert.equal(validate(m).get('P').completedAt,null);
  last.completedAt=early;assert.throws(()=>validate(m));delete last.completedAt;
  m.spaces[0].archivedAt='invalid';assert.throws(()=>validate(m));
});
