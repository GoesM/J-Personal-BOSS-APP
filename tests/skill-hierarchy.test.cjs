'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {SkillHierarchy}=require('../src/skill-hierarchy.js');
const {validate,emptyTeam}=require('../desktop/library.cjs');
function fixture(){
  const m=emptyTeam();
  for(const [id,parent] of Object.entries({root:null,A:'root',B:'root',a:'A',b:'A',c:'B',d:'B'}))
    m.skills[id]={name:id,parent,note:'',x:-38,y:200};
  m.people=[{id:'one',status:'在队',skills:['a','c']},{id:'two',status:'已离队',skills:['b','d']}]
    .map(p=>({...p,name:p.id,gender:'女',info:{}}));
  return m;
}
test('recursive vacancy and union include former holders and ignore ordinary connections',()=>{
  const m=fixture();m.skillEdges.push({from:'a',to:'d',label:''});validate(m);
  let tree=new SkillHierarchy(m);
  assert.deepEqual(tree.stats.get('A').members,tree.stats.get('B').members);
  const root=tree.stats.get('root');
  assert.equal(root.gaps,2);assert.equal(root.leaves,4);assert.equal(root.members.size,2);
  assert.throws(()=>tree.assign('root',m.people[0],true),/不同/);
  m.people[1].status='在队';tree=new SkillHierarchy(m);assert.equal(tree.stats.get('root').gaps,0);
  assert.equal(tree.stats.get('root').uniform,false);
});
test('personal coverage counts distinct leaves per role independently of team coverage',()=>{
  const m=fixture(),[one,two]=m.people;
  one.skills=['a','a','b'];one.exploring=['d'];
  two.skills=['c','d'];
  m.people.push({id:'three',status:'在队',skills:['a','c'],exploring:['a']});
  let root=new SkillHierarchy(m).stats.get('root');
  assert.deepEqual(Object.fromEntries(root.counts.skills),{one:2,two:2,three:2});
  assert.deepEqual(Object.fromEntries(root.counts.exploring),{one:1,three:1});
  assert.equal(root.leaves-root.gaps-root.exploringLeaves,3);
  assert.equal(root.state,'exploring');
  one.skills=['a','b','c','d'];root=new SkillHierarchy(m).stats.get('root');
  assert.equal(root.counts.skills.get('one'),root.leaves);assert.equal(root.state,'mastered');
});
test('bulk edit traverses all leaves; equality includes people who left',()=>{
  const m=fixture();for(const p of m.people)p.skills=[];
  const leaves=['a','b','c','d'];
  let tree=new SkillHierarchy(m);assert.equal(tree.stats.get('root').uniform,true);
  tree.assign('root',m.people[0],true);
  assert.deepEqual(new Set(m.people[0].skills),new Set(leaves));
  m.people[1].skills=['a'];tree=new SkillHierarchy(m);
  assert.equal(tree.stats.get('root').uniform,false);
  m.people[1].skills=leaves.slice();tree=new SkillHierarchy(m);
  tree.assign('root',m.people[0],false);
  const summary=new SkillHierarchy(m).stats.get('root');
  assert.equal(summary.uniform,true);assert.equal(summary.gaps,4);assert.deepEqual([...summary.members],['two']);
});
test('arbitrarily deep chains use iterative traversal and reject invalid ownership',()=>{
  const model=fixture();model.skills.root.parent='d';assert.throws(()=>validate(model),/循环/);
  model.skills.root.parent='missing';assert.throws(()=>validate(model),/不存在/);
  model.skills.root.parent=null;model.people[0].skills.push('A');assert.throws(()=>validate(model),/叶子/);
  const skills={};for(let i=0;i<12000;i++)skills[i]={parent:i?String(i-1):null};
  assert.equal(new SkillHierarchy({skills,people:[]}).stats.get('0').gaps,1);
});

test('yellow requires an active explorer; red and yellow propagate by leaf priority',()=>{
  const m=fixture();const [active,former]=m.people;former.exploring=['b','d'];
  let tree=new SkillHierarchy(m);assert.equal(tree.stats.get('root').state,'vacant');
  tree.assign('a',active,true,'exploring');tree=new SkillHierarchy(m);
  assert.equal(tree.stats.get('a').state,'mastered');
  tree.assign('b',active,true,'exploring');tree=new SkillHierarchy(m);
  assert.equal(tree.stats.get('A').state,'exploring');assert.equal(tree.stats.get('root').state,'vacant');
  tree.assign('d',active,true,'exploring');tree=new SkillHierarchy(m);
  assert.equal(tree.stats.get('root').state,'exploring');assert.equal(tree.stats.get('root').exploringLeaves,2);
  former.status='在队';tree=new SkillHierarchy(m);assert.equal(tree.stats.get('root').state,'mastered');
  assert.throws(()=>tree.assign('root',active,false,'exploring'),/不同/);
  for(const p of m.people)p.exploring=[];
  tree=new SkillHierarchy(m);tree.assign('root',active,true,'exploring');
  assert.equal(active.exploring.length,4);assert.deepEqual(active.skills,['a','c']);
});
