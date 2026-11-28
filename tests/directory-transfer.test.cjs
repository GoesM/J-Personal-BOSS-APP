'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {directorySnapshot,placeDirectorySelection}=require('../src/directory-transfer.js');
const {emptyTeam}=require('../desktop/library.cjs');
test('copying a nested skill directory deduplicates selected children and remaps coverage and edges',()=>{
  const m=emptyTeam();
  m.skillFolders=[{id:'f'},{id:'g',directory:'f'}];
  m.skills={a:{directory:'g'},b:{parent:'a'},c:{parent:'a'}};
  m.skillEdges=[{from:'b',to:'c'}];m.people=[{id:'u',skills:['b'],exploring:['c']}];
  const clip=directorySnapshot(m,'s',['a','f','g']);let seq=0;
  assert.deepEqual(clip.roots,['f']);
  const [folder]=placeDirectorySelection(m,clip,null,()=>String(++seq));
  const nested=m.skillFolders.find(s=>s.directory===folder);
  const [root]=Object.entries(m.skills).find(([,s])=>s.directory===nested.id);
  const {from,to}=m.skillEdges[1];assert.notEqual(from,'b');
  assert.equal(m.skills[from].parent,root);assert.equal(m.skills[to].parent,root);
  assert.deepEqual(m.people[0].skills,['b',from]);assert.deepEqual(m.people[0].exploring,['c',to]);
});
test('a cyclic directory cut is atomic and a successful cut retains descendant identity',()=>{
  const m=emptyTeam();m.spaces=[{id:'a',grouped:true},{id:'b',grouped:true,directory:'a'},{id:'c',grouped:true}];
  const before=structuredClone(m),clip={kind:'p',cut:true,roots:['a','b']};
  assert.throws(()=>placeDirectorySelection(m,clip,'b'),/后代/);assert.deepEqual(m,before);
  assert.deepEqual(placeDirectorySelection(m,clip,'c'),['a']);
  assert.equal(m.spaces[0].directory,'c');assert.equal(m.spaces[1].directory,'a');
});
