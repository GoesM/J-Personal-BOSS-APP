'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Library,filename}=require('../desktop/library.cjs');
const {track,report,record,parseRates}=require('../desktop/usage.cjs');
const {complete}=require('../desktop/member-agent.cjs');
const config={base:'https://api.deepseek.com',model:'deepseek-flash'};
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-meter-'));
  const library=new Library(dir,true);
  const add=name=>library.update('create',{...library.state(),name}).active;
  t.after(()=>{library.close();fs.rmSync(dir,{recursive:true,force:true})});
  return {library,team:add('甲'),add,file:path.join(dir,filename)};
}
test('API receipts survive invalid model output and remain attached to the initiating team',async t=>{
  const {library,team,add,file}=setup(t);
  let finish;
  const pending=track(file,team,'extract',config,c=>complete(c,'',{},()=>new Promise(resolve=>{finish=resolve})));
  const second=add('乙');
  finish({ok:true,json:async()=>({usage:{prompt_tokens:100,completion_tokens:20,prompt_cache_hit_tokens:50,total_tokens:120},choices:[]})});
  await assert.rejects(pending);
  await assert.rejects(track(file,team,'test',config,c=>complete(c,'',{},async()=>{throw Error('offline')})));
  const results=report(library.db,team,'24h');
  assert.equal(results.recent.length,2);
  const billed=results.recent.find(r=>r.total!==null);
  assert.equal(billed.total,120);assert.equal(billed.usd,(50*.006+50*.3+20*1.2)/1e6);
  assert.equal(results.buckets.at(-1).unknownTokens,1);
  assert.equal(report(library.db,second,'7d').recent.length,0);
});
test('rolling and calendar boundaries, per-call rates, unknown data, deletion',t=>{
  const {library,team}=setup(t),db=library.db,now=new Date(2026,10,21,14,21).getTime();
  const at=now-24*3600000;
  const custom={...config,base:'https://example.invalid',rates:parseRates({input:'2',cached:'',output:'4'})};
  for(const time of [at-1,at,now])record(db,team,'map',custom,{prompt_tokens:3,completion_tokens:2},time);
  record(db,team,'test',{...custom,rates:null},{total_tokens:42},now);
  let r=report(db,team,'24h',now);
  assert.equal(r.buckets.length,24);assert.equal(r.buckets[0].calls,1);
  assert.equal(r.recent.length,3);assert.equal(r.buckets.at(-1).unknownCost,1);
  assert.equal(r.buckets[0].usd,14/1e6);
  assert.equal(report(db,team,'30d',now).recent.length,4);
  library.update('delete',{...library.state(),name:'甲'});
  record(db,team,'extract',config,{},now);
  assert.equal(db.prepare('select count(*) n from agent_usage').get().n,0);
  assert.throws(()=>parseRates({input:'2',output:''}));
});
