'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createAppUpdates,isNewer}=require('../desktop/app-updates.cjs');

function fixture(t){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'boss-updates-test-'));
  t.after(()=>fs.rmSync(profile,{recursive:true,force:true}));
  const state={tag:'v1.4.0',time:Date.now(),calls:[],opened:[]};
  state.start=(options={})=>createAppUpdates({
    profile,current:'1.3.3',now:()=>state.time,
    fetch:async(url,init)=>{
      state.calls.push({url,init});
      return {ok:true,json:async()=>({tag_name:state.tag,html_url:'https://invalid.example/',...state.release})};
    },
    openExternal:async url=>state.opened.push(url),...options
  });
  state.cache=path.join(profile,'app-updates.json');
  return state;
}

test('compare numeric stable versions including legacy two-part tags',()=>{
  assert.ok(isNewer('v1.10.0','1.9.9'));
  assert.ok(isNewer('2.0','1.99.99'));
  assert.ok(isNewer('v1.3.10','1.3.9'));
  assert.equal(isNewer('v1.1','1.1.0'),false);
  for(const tag of ['v1.2.5','v1.3.3','v2.0.0-rc1','v99.1/..','https://example.org','v2.x',null,{}])
    assert.equal(isNewer(tag,'1.3.3'),false);
});

test('automatic checks coalesce, persist, and manual checks bypass the daily cache',async t=>{
  const s=fixture(t),run=s.start();
  const replies=await Promise.all([run('auto'),run('auto')]);
  assert.equal(replies.filter(r=>r.remind).length,1);
  assert.deepEqual(replies[0],{current:'1.3.3',latest:'1.4.0',available:true,remind:true});
  s.time+=3600000;
  await run('later');
  const restart=s.start();
  assert.equal((await restart('auto')).remind,false);
  assert.equal(s.calls.length,1);
  s.time+=23*3600000;
  assert.equal((await restart('auto')).remind,false);
  assert.equal(s.calls.length,2);
  s.time+=3600000;
  assert.equal((await restart('auto')).remind,true);
  await restart('later');
  s.tag='v1.4.1';
  assert.equal((await restart('check')).remind,true);
  assert.equal(s.calls.length,3);
  assert.equal((await s.start({current:'1.4.1'})('auto')).available,false);
  assert.equal((await s.start({current:'1.5.0'})('auto')).available,false);
});

test('use only the public release endpoint and open a validated release on explicit request',async t=>{
  const s=fixture(t),run=s.start();
  await assert.rejects(run('open'));
  await run('check');
  const {url,init}=s.calls[0];
  assert.equal(url,'https://api.github.com/repos/GoesM/J-Personal-BOSS-APP/releases/latest');
  assert.equal(init.credentials,'omit');
  assert.equal(init.redirect,'error');
  assert.ok(!Object.keys(init.headers).some(h=>/authorization|cookie/i.test(h)));
  assert.deepEqual(s.opened,[]);
  await run('open');
  assert.deepEqual(s.opened,['https://github.com/GoesM/J-Personal-BOSS-APP/releases/tag/v1.4.0']);
  assert.ok(!fs.readFileSync(s.cache,'utf8').includes('invalid.example'));
  s.tag='v1.2.5';
  assert.equal((await run('check')).available,false);
  await assert.rejects(run('open'));
  await assert.rejects(run('https://example.org'));
});

test('invalid cache, drafts, malformed tag and prereleases never masquerade as a usable release',async t=>{
  const s=fixture(t);
  fs.writeFileSync(s.cache,'{');
  const run=s.start();
  for(const release of [{draft:true},{prerelease:true},{tag_name:'v9.0.0-beta'},{tag_name:'v9.0.0?redirect=bad'}]){
    s.release=release;
    await assert.rejects(run('auto'),/正式版/);
    await assert.rejects(run('open'));
  }
  s.release={};
  assert.ok((await run('check')).available);
  fs.writeFileSync(s.cache,JSON.stringify({tag:'v9.1.0',checkedAt:s.time+50000}));
  assert.equal((await s.start()('auto')).latest,'1.4.0');
});

test('timeout, rate limit and offline errors are retriable and never report up to date',async t=>{
  const s=fixture(t);
  const run=s.start({timeoutMs:10,fetch:async(_url,{signal})=>{
    switch(s.calls.length++){
      case 0:return {ok:true,json:()=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))))};
      case 1:return {status:429,ok:false};
      case 2:throw Error('network details');
      default:return {ok:true,json:async()=>({tag_name:'v1.3.3'})};
    }
  }});
  await assert.rejects(run('auto'),/超时/);
  await assert.rejects(run('check'),/限制/);
  await assert.rejects(run('check'),/无法连接/);
  assert.equal(fs.existsSync(s.cache),false);
  assert.deepEqual(await run('check'),{current:'1.3.3',latest:'1.3.3',available:false,remind:false});
});
