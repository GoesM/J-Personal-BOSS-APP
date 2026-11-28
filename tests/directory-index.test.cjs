'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DirectoryIndex}=require('../src/directory-index.js');
const {emptyTeam,validate}=require('../desktop/library.cjs');
test('directory lookup preserves ancestry and rejects cycles, dangling parents and children of chains',()=>{
  const rows=[{id:'team'},{id:'work',directory:'team'},{id:'chain',directory:'work',chainOnly:true}];
  const index=new DirectoryIndex(rows);
  assert.deepEqual(index.path('chain').map(s=>s.id),['team','work','chain']);
  assert.deepEqual(index.descendants('team').map(s=>s.id),['work','chain']);
  for(const directory of ['work','chain','missing'])assert.throws(()=>new DirectoryIndex([{id:'team',directory},...rows.slice(1)]));
});
test('team validation keeps directory membership independent from skill ancestry',()=>{
  const m=emptyTeam();m.skillFolders=[{id:'f',name:'领域'}];
  m.skills={a:{name:'技能',x:0,y:0,note:'',directory:'f'},b:{name:'子技能',x:0,y:0,note:'',parent:'a'}};
  validate(m);m.skills.b.directory='f';assert.throws(()=>validate(m));
  delete m.skills.b.directory;m.skills.a.directory='gone';assert.throws(()=>validate(m));
});

test('old named canvases stay at root; a legacy mixed folder keeps its original task canvas ID',()=>{
  const {separateLegacyProjectFolders}=require('../desktop/library.cjs');
  const m=emptyTeam();
  m.spaces=[
    {id:'demo',name:'示例交付项目',main:'a'},
    {id:'folder-legacy',name:'每周练习',main:'b'},
    {id:'legacy',name:'论文',main:'paper',grouped:true,keepMain:true,due:'2026-12-31',archivedAt:'2026-11-01T00:00:00.000Z'},
    {id:'sub',name:'实验',main:'s',grouped:true,directory:'legacy'},
    {id:'chain',name:'统计',main:'c',chainOnly:true,directory:'sub'}
  ].map(x=>({...x,type:'project'}));
  m.chains=m.spaces.map(s=>({id:s.main,space:s.id,parent:null,order:[],name:s.main==='paper'?'示例研究论文':'主任务链'}));
  const snapshot=structuredClone(m);
  separateLegacyProjectFolders(m);validate(m);
  assert.deepEqual(m.spaces.slice(0,2),snapshot.spaces.slice(0,2));
  const chain=m.spaces.find(s=>s.id==='legacy'),folder=m.spaces.find(s=>s.id===chain.directory);
  assert.equal(chain.name,'示例研究论文');assert.equal(chain.main,'paper');assert.equal(chain.due,folder.due);
  assert.equal(folder.name,'论文');assert.equal(folder.archivedAt,snapshot.spaces[2].archivedAt);
  assert.equal(chain.archivedAt,undefined);assert.equal(m.spaces.find(s=>s.id==='sub').directory,folder.id);
  const again=structuredClone(m);separateLegacyProjectFolders(m);assert.deepEqual(m,again);
  separateLegacyProjectFolders(snapshot);assert.deepEqual(snapshot,m);
});
