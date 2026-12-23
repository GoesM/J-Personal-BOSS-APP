'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mergeTeam}=require('../desktop/team-merge.cjs');
const {checkTeam}=require('../desktop/team-snapshot.cjs');

const card=(id,name)=>({id,name,space:'project',owners:['one'],status:'未开始',block:'',due:'',note:''});
function sample(){
  return {name:'示例',model:{
    people:['甲','乙','丙'].map((name,i)=>({id:['one','two','three'][i],name,gender:'女',status:'在队',skills:[],info:{'f-1':'旧地址'}})),
    memberFields:[{id:'f-1',name:'地址'},{id:'f-2',name:'学校'}],
    spaces:[{id:'project',name:'工具开发',type:'project',main:'main'}],
    cards:[card('first','策划'),card('second','设计'),card('third','测试')],
    chains:[{id:'main',name:'主任务链',space:'project',parent:null,order:['first','second','third']}],
    taskEdges:[],skillEdges:[],
    skills:{front:{name:'前端',note:'',x:0,y:0},web:{name:'网页',parent:'front',note:'',x:0,y:0},back:{name:'后端',note:'',x:1,y:0}}
  },archive:{
    avatar:null,intros:[],defaultIntro:null,homeWall:null,
    folders:[{id:'papers',name:'论文',parent:null}],
    entries:[{id:'award',name:'年度成果',folder:'papers',body:'摘要',files:[],members:['one']}],
    albums:[{id:'album',name:'春游'}],
    photos:[{id:'lake',album:'album',file:'img',name:'湖泊'}],
    walls:[{id:'wall',name:'照片集',aspect:'original',items:[{photo:'lake',caption:'晴天'}]}],
    files:[{id:'img',name:'风景.jpg',mime:'image/jpeg',size:322,sha256:'a'.repeat(64)}]
  },portraits:{one:'b'.repeat(64)}};
}
function fork(){
  const base=sample();checkTeam(base);
  return [base,structuredClone(base),structuredClone(base)];
}
function resolve(triple,side){
  const {changes}=mergeTeam(...triple);
  const result=mergeTeam(...triple,Object.fromEntries(changes.filter(c=>c.side==='conflict').map(c=>[c.id,side])));
  assert.equal(result.unresolved,0);
  checkTeam(result.merged);
  return result.merged;
}

test('first sync previews local additions, identical replicas are quiet and input stays detached',()=>{
  const team=sample(),first=mergeTeam(null,team,null);
  assert.deepEqual(first.merged,team);
  assert.ok(first.changes.length>12);
  assert.ok(first.changes.every(c=>c.side==='local'&&c.type==='add'));
  assert.equal(first.changes.length,new Set(first.changes.map(c=>c.id)).size);
  assert.match(first.changes.find(c=>c.title==='工具开发 / 设计').local,/负责人 · 甲/);
  assert.match(first.changes.find(c=>c.title==='甲'&&c.field==='成员').local,/地址 · 旧地址/);
  assert.equal(mergeTeam(null,team,team).changes.length,0);
  assert.deepEqual(mergeTeam(team,team,team),{merged:team,changes:[],unresolved:0});
  first.merged.model.people[0].name='改名';
  assert.equal(team.model.people[0].name,'甲');
});

test('without history neither side erases unrelated data and same-ID additions need review',()=>{
  const [,l,r]=fork();
  l.model.people[0].gender='其他';
  l.model.people.push({...l.model.people[1],id:'four',name:'丁'});
  r.model.people.push({...r.model.people[1],id:'five',name:'戊'});
  const preview=mergeTeam(null,l,r);
  assert.equal(preview.unresolved,1);
  assert.equal(preview.merged.model.people.length,5);
  assert.equal(resolve([null,l,r],'remote').model.people[0].gender,'女');
});

test('document conflicts stay atomic, can keep a separate remote leaf and retain its roster',()=>{
  const triple=fork(),[base,local,remote]=triple;
  for(const [i,team] of triple.entries()){
    team.model.skills.web.document={name:'阅读手册.md',size:100+i,sha256:String(i).repeat(64)};
  }
  local.model.skills.web.note='本地备注';
  remote.model.skills.web.note='远端备注';
  remote.model.people[0].skills.push('web');
  remote.model.people[1].exploring=['web'];
  const preview=mergeTeam(...triple);
  assert.equal(preview.unresolved,2);
  const item=preview.changes.find(c=>c.canDuplicate),note=preview.changes.find(c=>c.field==='备注');
  assert.equal(item.group,'技能文档');
  assert.equal(item.field,'技能文档原件');
  assert.match(item.remote,/阅读手册\.md/);
  assert.match(item.remote,/102 字节/);
  assert.match(item.local,/111111111111/);
  assert.deepEqual(resolve(triple,'local').model.skills.web.document,local.model.skills.web.document);
  assert.deepEqual(resolve(triple,'remote').model.skills.web.document,remote.model.skills.web.document);
  const both={ [item.id]:'duplicate',[note.id]:'local' };
  const {merged,unresolved}=mergeTeam(...triple,both);
  assert.equal(unresolved,0);
  checkTeam(merged);
  assert.deepEqual(merged,mergeTeam(...triple,both).merged);
  const {model:m}=merged;
  const key=Object.keys(m.skills).find(id=>id.startsWith('doc-'));
  assert.equal(m.skills.web.document.sha256,local.model.skills.web.document.sha256);
  assert.equal(m.skills.web.note,'本地备注');
  assert.equal(m.skills[key].document.sha256,remote.model.skills.web.document.sha256);
  assert.equal(m.skills[key].document.name,'阅读手册（远端副本）.md');
  assert.equal(m.skills[key].parent,'front');
  assert.equal(m.skills[key].note,'远端备注');
  assert.ok(m.people[0].skills.includes(key));
  assert.ok(m.people[1].exploring.includes(key));
  assert.equal(mergeTeam(...triple,{...both,[note.id]:'duplicate'}).unresolved,1);
  assert.equal(Object.keys(base.model.skills).length,3);
  assert.equal(Object.keys(remote.model.skills).length,3);
});

test('document deletion against an edit requires choosing one side, a move and a content edit merge',()=>{
  const triple=fork(),[base,local,remote]=triple;
  for(const team of triple)team.model.skills.web.document={name:'示例.png',size:111,sha256:'1'.repeat(64)};
  remote.model.skills.web.document.sha256='2'.repeat(64);
  local.model.skills.web.parent='back';
  const images=new Map(),result=mergeTeam(base,local,remote,{},images);
  assert.equal(result.unresolved,0);
  assert.equal(result.merged.model.skills.web.parent,'back');
  assert.equal(result.merged.model.skills.web.document.sha256,'2'.repeat(64));
  const doc=result.changes.find(c=>c.field==='技能文档原件');
  assert.deepEqual(images.get(doc.id),{local:'1'.repeat(64),remote:'2'.repeat(64)});
  delete local.model.skills.web;
  const conflict=mergeTeam(...triple);
  assert.equal(conflict.unresolved,1);
  assert.equal(conflict.changes[0].canDuplicate,undefined);
  assert.equal(resolve(triple,'local').model.skills.web,undefined);
  assert.deepEqual(resolve(triple,'remote').model.skills.web,remote.model.skills.web);
});

test('joining an existing team adopts the remote intro and wall when local has no defaults',()=>{
  const [,l,r]=fork();
  r.archive.intros.push({id:'intro',name:'简介',text:'欢迎加入'});
  r.archive.defaultIntro='intro';r.archive.homeWall='wall';
  const {merged,unresolved}=mergeTeam(null,l,r);
  assert.equal(unresolved,0);
  assert.deepEqual(merged,r);
});

test('independent fields merge by ID and nested member conflicts carry the actual column name',()=>{
  const triple=fork(),[b,l,r]=triple;
  l.model.people[0].info={'f-1':'本地','f-2':'学校甲'};
  r.model.people[0].info={'f-1':'远端'};
  r.model.people[0].status='已离队';
  l.name=r.name='新名称';
  r.model.people.reverse();
  const {changes,unresolved,merged}=mergeTeam(b,l,r);
  assert.equal(unresolved,1);
  const conflict=changes.find(c=>c.side==='conflict');
  assert.deepEqual([conflict.title,conflict.field,conflict.base,conflict.local,conflict.remote],['甲','地址','旧地址','本地','远端']);
  assert.equal(changes.find(c=>c.field==='团队名称').merged,'新名称');
  assert.equal(merged.model.people[2].info['f-1'],'本地');
  assert.equal(mergeTeam(b,l,r,{[conflict.id]:'invalid'}).unresolved,1);
  const person=resolve(triple,'remote').model.people[2];
  assert.deepEqual(person.info,{'f-1':'远端','f-2':'学校甲'});
  assert.equal(person.status,'已离队');
});

test('task state, blocking reason and completion time resolve together, assignments merge',()=>{
  const triple=fork(),[,l,r]=triple;
  l.model.people[1].name='乙同学';
  Object.assign(l.model.cards[0],{status:'已完成',completedAt:'2026-12-01T01:00:00.000Z',owners:['one','two']});
  Object.assign(r.model.cards[0],{status:'阻塞',block:'等资料',owners:['one','three'],due:'2026-12-12'});
  const {changes,unresolved}=mergeTeam(...triple);
  assert.equal(unresolved,1);
  assert.match(changes.find(c=>c.side==='conflict').remote,/阻塞原因 · 等资料/);
  assert.equal(changes.find(c=>c.field==='负责人').merged,'甲、乙同学、丙');
  const kept=resolve(triple,'local').model.cards[0],other=resolve(triple,'remote').model.cards[0];
  assert.equal(kept.due,'2026-12-12');
  assert.equal(other.completedAt,undefined);
  assert.equal(other.block,'等资料');
  assert.deepEqual(other.owners,['one','two','three']);
});

test('delete vs edit on a card keeps placement when retaining the edit',()=>{
  const triple=fork(),[,l,r]=triple;
  l.model.cards.splice(1,1);l.model.chains[0].order.splice(1,1);
  r.model.cards[1].note='考虑两种方案';
  const {changes,unresolved}=mergeTeam(...triple);
  assert.equal(unresolved,1);
  assert.equal(changes[0].type,'delete');
  assert.equal(changes[0].local,'不存在');
  assert.match(changes[0].remote,/考虑两种方案/);
  assert.deepEqual(resolve(triple,'remote').model.chains[0].order,['first','second','third']);
  assert.deepEqual(resolve(triple,'local').model.chains[0].order,['first','third']);
});

test('conflicting moves place the card once and show both parent paths',()=>{
  const triple=fork(),[,l,r]=triple;
  for(const [side,parent] of [[l,'first'],[r,'second']]){
    side.model.chains[0].order.pop();
    side.model.chains.push({id:'under-'+parent,name:'子任务',parent,space:'project',order:['third']});
  }
  const preview=mergeTeam(...triple);
  assert.equal(preview.unresolved,1);
  const conflict=preview.changes.find(c=>c.side==='conflict');
  assert.match(conflict.local,/工具开发 \/ 策划 \/ 子任务/);
  assert.match(conflict.remote,/工具开发 \/ 设计 \/ 子任务/);
  assert.deepEqual(resolve(triple,'remote').model.chains.map(c=>c.order),[['first','second'],[],['third']]);
});

test('retaining an edited child after its entire chain disappeared reports a recoverable validation issue',()=>{
  const triple=fork(),[b,l,r]=triple;
  for(const team of [b,r]){
    team.model.chains[0].order.pop();
    team.model.chains.push({id:'nested',name:'子任务',parent:'first',space:'project',order:['third']});
  }
  l.model.chains[0].order.pop();l.model.cards.pop();
  r.model.cards[2].note='待验收';
  const conflict=mergeTeam(...triple).changes.find(c=>c.side==='conflict');
  const result=mergeTeam(...triple,{[conflict.id]:'remote'});
  assert.match(result.validationError,/工具开发 \/ 策划 \/ 测试/);
  assert.ok(result.changes.some(c=>c.field==='任务分组'));
  assert.deepEqual(resolve(triple,'local'),l);
});

test('order conflicts preserve insertions and do not resurrect deleted items',()=>{
  const triple=fork(),[,l,r]=triple;
  l.model.cards.push(card('local','本地补充'));r.model.cards.push(card('remote','远端补充'));
  l.model.chains[0].order=['second','first','local','third'];
  r.model.chains[0].order=['third','remote','first','second'];
  const preview=mergeTeam(...triple);
  assert.equal(preview.unresolved,1);
  assert.equal(preview.changes.find(c=>c.side==='conflict').field,'任务顺序');
  assert.deepEqual(resolve(triple,'remote').model.chains[0].order,['local','third','remote','first','second']);
  assert.deepEqual(resolve(triple,'local').model.chains[0].order,['second','remote','first','local','third']);
});

test('merge nested skill ownership, moves, linked records and long text with readable summaries',()=>{
  const triple=fork(),[,l,r]=triple;
  l.model.skills.web.parent='back';r.model.skills.web.note='第一节';
  l.model.people[0].skills=['web'];
  r.model.skillEdges.push({from:'web',to:'front',label:'相关'});
  l.model.taskEdges.push({from:'first',to:'second',label:'',kind:'dependency'});
  l.archive.walls[0].items[0].caption='日落';
  r.archive.walls[0].aspect='4:3';
  l.archive.entries[0].body='正文'.repeat(5000);
  r.archive.entries[0].members.push('two');
  l.portraits.one='c'.repeat(64);r.portraits.one='d'.repeat(64);
  const {changes,unresolved}=mergeTeam(...triple);
  assert.equal(unresolved,1);
  assert.match(changes.find(c=>c.field==='技能连线').title,/前端 \/ 网页 → 前端/);
  assert.match(changes.find(c=>c.field==='任务依赖').title,/策划 → 工具开发 \/ 设计/);
  assert.equal(changes.find(c=>c.title==='论文 / 年度成果'&&c.field==='正文').local.length,10000);
  assert.equal(changes.find(c=>c.field==='图注').title,'照片集 / 春游 / 湖泊');
  const merged=resolve(triple,'remote');
  assert.equal(merged.model.skills.web.parent,'back');
  assert.equal(merged.model.skills.web.note,'第一节');
  assert.equal(merged.archive.walls[0].items[0].caption,'日落');
  assert.equal(merged.portraits.one,'d'.repeat(64));
});

test('independent additions to the same wall and changes to displayed columns merge in place',()=>{
  const triple=fork(),[b,l,r]=triple;
  for(const team of triple)team.model.memberGridLayout={order:['status','f-1','f-2'],hidden:[]};
  l.model.memberGridLayout.order=['f-1','status','f-2'];
  r.model.memberGridLayout.hidden=['f-2'];
  for(const [team,id,name] of [[l,'spring','温泉'],[r,'hill','山丘']]){
    team.archive.photos.push({id,album:'album',file:'img',name});
    team.archive.walls[0].items.unshift({photo:id,caption:'雨天'});
  }
  const {changes,merged,unresolved}=mergeTeam(b,l,r);
  assert.equal(unresolved,0);
  checkTeam(merged);
  assert.deepEqual(merged.archive.walls[0].items.map(i=>i.photo),['spring','hill','lake']);
  assert.deepEqual(merged.model.memberGridLayout,{order:['f-1','status','f-2'],hidden:['f-2']});
  assert.equal(changes.find(c=>c.field==='排列顺序').local,'地址 → 在队状态 → 学校');
  assert.equal(changes.find(c=>c.field==='隐藏的栏目').remote,'学校');
});

test('one-sided archive and skill edits reproduce that snapshot exactly in either direction',()=>{
  const [base,updated]=fork();
  updated.model.skills=Object.fromEntries(Object.entries(updated.model.skills).reverse());
  updated.model.cards[1].canvasPosition={x:50,y:90};
  updated.model.cards[0].owners=[];
  updated.model.people[0].exploring=['web'];
  delete updated.model.people[1].info['f-1'];
  updated.archive.files[0].sha256='c'.repeat(64);
  updated.archive.files[0].size=123;
  updated.archive.walls[0].items=[];
  delete updated.portraits.one;
  for(const [l,r] of [[base,updated],[updated,base]]){
    const {merged,unresolved,changes}=mergeTeam(base,l,r);
    assert.equal(unresolved,0);
    assert.deepEqual(merged,updated);
    assert.deepEqual(Object.keys(merged.model.skills),Object.keys(updated.model.skills));
    assert.ok(changes.every(c=>c.side===(l===base?'remote':'local')));
  }
});

test('reject duplicate IDs, incomplete snapshots and unsafe keys without changing prototypes',()=>{
  const [base,l,r]=fork();
  for(const change of [
    m=>{m.people.push(m.people[0])},
    m=>{m.skills=JSON.parse('{"__proto__":{"polluted":true}}')},
    m=>{delete m.people},
    m=>{m.people[0].id='constructor'},
    m=>{m.chains[0].order.push('first')},
    m=>{m.people[0].info=Object.create({polluted:true})}
  ]){
    const bad=structuredClone(r);change(bad.model);
    assert.throws(()=>mergeTeam(base,l,bad),/非法/);
  }
  assert.equal({}.polluted,undefined);
});
