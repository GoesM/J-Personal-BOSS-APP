'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {Library,filename}=require('../desktop/library.cjs');

test('v2 migration keeps project references, prior holders, old owner notes and undirected links',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skill-migrate-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,filename),db=new DatabaseSync(file);
  db.exec('PRAGMA application_id=1247030340;PRAGMA user_version=2;CREATE TABLE teams(id TEXT PRIMARY KEY,name TEXT,revision INTEGER,model TEXT);CREATE TABLE library_settings(key TEXT PRIMARY KEY,value TEXT)');
  const model={skills:{plan:'规划'},memberFields:[{id:'f-old',name:'在队状态'}],
    people:[{id:'p',name:'原负责人',gender:'女',info:{'f-old':'已离队'},skills:['plan']}],
    spaces:[{id:'project',type:'project',name:'项目',main:'a'},{id:'domain',type:'domain',name:'原方向'}],
    chains:[{id:'a',space:'project',parent:null,name:'主链',order:['task']}],
    cards:[{id:'task',space:'project',name:'任务',person:'p',skills:['plan'],progress:35},
      {id:'one',space:'domain',name:'规划',person:'p',skills:['plan'],x:20,y:40,note:'首张卡'},
      {id:'two',space:'domain',name:'评审',person:'',skills:[],x:230,y:80,note:''}],
    edges:[['one','two']]};
  db.prepare('INSERT INTO teams VALUES (?,?,1,?)').run('t','团队',JSON.stringify(model));db.close();
  const lib=new Library(dir);
  try{
    const {model:m}=lib.state(),[first,second]=Object.entries(m.skills).slice(1);
    assert.equal(m.people[0].status,'已离队');assert.deepEqual(m.people[0].skills,['plan']);
    assert.deepEqual(m.cards,[{id:'task',space:'project',name:'任务',owners:['p'],status:'推进中',block:'',note:'',due:''}]);
    assert.deepEqual(m.taskEdges,[]);assert.deepEqual(m.chains,model.chains);
    assert.equal(m.spaces.length,1);assert.match(first[1].note,/首张卡\n原研究方向：原方向\n原负责人：原负责人/);
    assert.notEqual(first[1].name,m.skills.plan.name);assert.equal(second[1].y-first[1].y,40);
    assert.deepEqual(m.skillEdges,[{from:first[0],to:'plan',label:'所需技能'},{from:first[0],to:second[0],label:'关联',undirected:true}]);
  }finally{lib.close()}
  const again=new Library(dir);again.close();
  const backups=fs.readdirSync(dir).filter(f=>f.endsWith('.bak'));assert.equal(backups.length,1);
  const backup=new DatabaseSync(path.join(dir,backups[0]));try{
    assert.deepEqual(JSON.parse(backup.prepare('SELECT model FROM teams').get().model),model);
  }finally{backup.close()}
});

test('flat v3 library upgrades to roots with IDs, layouts, edges, assignments and usage intact',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skill-v3-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const lib=new Library(dir,true);
  const state=lib.update('create',{...lib.state(),name:'团队'});
  state.model.skills={x:{name:'建模',note:'记录',x:190,y:250},y:{name:'规划',note:'',x:20,y:25}};
  state.model.skillEdges=[{from:'x',to:'y',label:'前置'}];
  state.model.people=[{id:'p',name:'张同学',gender:'男',status:'已离队',skills:['x'],info:{}}];
  lib.update('save',state);
  lib.db.prepare('INSERT INTO agent_usage(team,at,operation,model) VALUES (?,0,?,?)').run(state.active,'test','demo');
  lib.db.exec('PRAGMA user_version=3');lib.close();
  const restored=new Library(dir);
  try{
    const m=restored.state().model;
    assert.deepEqual(m.skills.x,{...state.model.skills.x,parent:null});
    assert.deepEqual(m.people,state.model.people);assert.deepEqual(m.skillEdges,state.model.skillEdges);
    assert.equal(restored.db.prepare('SELECT count(*) n FROM agent_usage').get().n,1);
    assert.equal(restored.db.prepare('PRAGMA user_version').get().user_version,7);
    assert.ok(fs.readdirSync(dir).some(name=>name.includes('.v3-')&&name.endsWith('.bak')));
  }finally{restored.close()}
});
