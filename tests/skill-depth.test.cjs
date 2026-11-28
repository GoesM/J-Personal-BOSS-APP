'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {skillDepthLayout,skillPortraitLayout}=require('../src/skill-depth.js');
test('a fork and join follow prerequisite tiers while peers and containment remain independent',()=>{
  const skills={root:{},ros:{parent:'root'},base:{parent:'root'},arm:{parent:'root'},test:{parent:'root'},other:{parent:'root'},deep:{parent:'base'}};
  const edges=[['ros','base'],['ros','arm'],['base','test'],['arm','test']].map(([from,to])=>({from,to}));
  edges.push({from:'test',to:'other',undirected:true});
  const layout=skillDepthLayout(skills,edges),{pos}=skillPortraitLayout('root',Object.keys(skills),layout);
  assert.deepEqual(Object.fromEntries(layout.depth),{root:0,ros:1,base:2,arm:2,test:3,other:1,deep:3});
  assert.equal(pos.get('base').y,pos.get('arm').y);assert.notEqual(pos.get('base').x,pos.get('arm').x);
  assert.ok(pos.get('ros').y>pos.get('arm').y&&pos.get('arm').y>pos.get('test').y);
  assert.equal(skills.test.parent,'root');
});
test('mutual links share a tier; outgoing and cross-trunk edges advance from that tier',()=>{
  const skills={r:{},p:{parent:'r'},q:{parent:'r'},s:{},t:{parent:'s'}};
  const layout=skillDepthLayout(skills,[{from:'p',to:'q'},{from:'q',to:'p'},{from:'p',to:'t'}]);
  assert.equal(layout.depth.get('p'),layout.depth.get('q'));assert.ok(layout.depth.get('t')>layout.depth.get('q'));
});
