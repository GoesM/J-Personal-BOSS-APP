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
