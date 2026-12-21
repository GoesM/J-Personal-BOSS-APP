'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {read}=require('../src/archive-image-reader.js');

function setup(width=1300,height=5800){
  const file=new Blob(['original file']),cache=new Map(),calls=[];
  let closed=0;
  const readRegions=readRegion=>read({blob:file,imageNumber:1,cache,
    decode:async original=>{assert.equal(original,file);return {width,height,close(){closed++}}},
    encode:(bitmap,r)=>{
      assert.equal(bitmap.height,height);assert.equal(r.fullHeight,height);assert.equal(r.fullWidth,width);
      assert.ok(r.width>0&&r.height>0&&r.x>=0&&r.y>=0&&r.x+r.width<=width&&r.y+r.height<=height);
      // The full original is never handed to the crop transport.
      assert.ok(r.width<width||r.height<height);return 'shape-'+r.x+'-'+r.y+'-'+r.width+'-'+r.height;
    },
    onProgress:()=>{},readRegion:async(url,r,canSplit)=>{calls.push(r);return readRegion(r,canSplit)}});
  return {readRegions,calls,closed:()=>closed,cache};
}

test('automatic recovery covers original high-resolution pixels with overlapping row bands',async()=>{
  const probe=setup();
  const result=await probe.readRegions(r=>({text:'行段 '+r.y}));
  assert.deepEqual(probe.calls.map(r=>r.depth),[1,1]);
  const [top,bottom]=probe.calls;
  assert.equal(top.y,0);assert.equal(top.width,top.fullWidth);assert.ok(top.y+top.height>bottom.y);
  assert.equal(bottom.y+bottom.height,bottom.fullHeight);assert.ok(bottom.y>2000);
  assert.equal(result.incomplete,false);assert.ok(result.text.includes('行段 '+bottom.y));assert.equal(probe.closed(),1);
});

test('partial regions are visible; rereading retries only the unresolved leaf',async()=>{
  const probe=setup();
  const result=await probe.readRegions((r,canSplit)=>{
    if(r.y>0)return {text:'已核对该段登记号 '+r.y};
    if(canSplit)return {tileImages:[1],text:''};
    return {incomplete:true,text:'左上表头尚待核对'};
  });
  assert.equal(result.incomplete,true);assert.match(result.text,/左上表头尚待核对/);assert.match(result.text,/已核对该段登记号/);
  assert.equal(Math.max(...probe.calls.map(r=>r.depth)),3);
  const before=probe.calls.length;
  const complete=await probe.readRegions(()=>({text:'补录表头'}));
  assert.equal(probe.calls.length,before+1);assert.equal(complete.incomplete,false);
  assert.match(complete.text,/补录表头/);assert.match(complete.text,/已核对该段登记号/);
  assert.doesNotMatch(complete.text,/尚待核对/);assert.equal(probe.closed(),2);
});

test('transport errors keep finished regions and propagate without claiming a complete read',async()=>{
  const probe=setup();
  await assert.rejects(probe.readRegions(r=>{if(r.y)throw Error('连接中断');return {text:'首段结果'}}),/连接中断/);
  assert.equal(probe.closed(),1);
  const result=await probe.readRegions(()=>({text:'末段结果'}));
  assert.equal(probe.calls.length,3);assert.equal(result.incomplete,false);assert.match(result.text,/首段结果/);
});
