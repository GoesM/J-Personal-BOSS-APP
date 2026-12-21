'use strict';
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openRemote}=require('./team-git.cjs');
const {manifest,decodeSnapshot,encodeSnapshot}=require('./team-snapshot.cjs');

// Invoked only by --smoke-test with a new, isolated library and no credentials.
async function run(evaluate,waitFor){
  const url=fs.mkdtempSync(path.join(os.tmpdir(),'boss-ui-test-'));
  const click=selector=>evaluate('board.querySelector('+JSON.stringify(selector)+').click()');
  const wait=selector=>waitFor('board.querySelector('+JSON.stringify(selector)+')');
  const success=()=>waitFor("board.querySelector('#team-sync .ts-center h2')?.textContent==='同步完成'");
  const sync='[data-act=team-sync]',apply='[data-sync=apply]',pull='[data-sync=pull]';
  const name=await evaluate('teamName()');
  try{
    execFileSync('git',['init','--quiet','--bare','--template=','--initial-branch=main'],{cwd:url,windowsHide:true});
    await click(sync);await wait('#sync-config');
    const mode=value=>evaluate(`(()=>{
      const f=board.querySelector('#sync-config').elements;
      if(${!!value}){
        f.proxyMode.value=${JSON.stringify(value)};
        f.proxyMode.dispatchEvent(new Event('change',{bubbles:true}));
      }
      return [f.proxyMode.value,!!f.proxyMode.offsetWidth,!!f.proxyUrl.offsetWidth,f.proxyUrl.disabled];
    })()`);
    assert.deepEqual(await mode(''),['system',true,false,true]);
    assert.deepEqual(await mode('manual'),['manual',true,true,false]);
    assert.deepEqual(await mode('direct'),['direct',true,false,true]);
    await mode('manual');
    await evaluate(`{
      const field=board.querySelector('#sync-config [name=url]');
      field.value=${JSON.stringify(url)};
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }`);
    assert.deepEqual(await mode(''),['manual',false,false,true]);
    assert.equal(await evaluate("board.querySelector('#sync-config [name=accessToken]').disabled"),true);
    await click('[data-sync=test]');await wait('.ts-test-result .success');
    assert.match(await evaluate("board.querySelector('.ts-test-result').textContent"),/仓库可读，分支尚未创建。未验证推送权限/);
    assert.equal(await evaluate("window.leader.teamSync('get',identity()).then(r=>r.value.bound)"),false);
    await evaluate("board.querySelector('#sync-config [name=branch]').dispatchEvent(new Event('input',{bubbles:true}))");
    assert.equal(await evaluate("board.querySelector('.ts-test-result').textContent"),'');
    await click('[data-sync=save]');await wait(pull);
    await click(pull);await wait(apply);
    await click('[data-sync=cancel]');await wait(pull);
    // Hold only the temporary test branch's ref lock. The local merge succeeds
    // while Git refuses the push, which must become a stopped, recoverable state.
    await click(pull);await wait(apply);
    const lock=path.join(url,'refs','heads','boss-team.lock');
    fs.writeFileSync(lock,'',{flag:'wx'});
    try{
      assert.equal(await evaluate(`(()=>{
        board.querySelector('[data-sync=apply]').click();
        return !!board.querySelector('.ts-transfer time')&&!board.querySelector('[data-sync=cancel]');
      })()`),true);
      await wait('.ts-retry');
      assert.match(await evaluate("board.querySelector('.ts-retry').textContent"),/推送未完成.*不会自动重试/);
      assert.equal(await evaluate("board.querySelector('[data-sync=pull]').textContent"),'重新拉取并重试');
      await click('[data-act=manage-teams]');await click(sync);await wait('.ts-retry');
      assert.equal(await evaluate(`(async()=>{
        const {value:c}=await window.leader.teamSync('get',identity());
        return c.pending&&!!c.pushError&&!!c.attemptedAt&&!!board.querySelector('.ts-retry-cause time').textContent&&
          board.querySelector('.ts-retry-cause').textContent.includes(c.pushError);
      })()`),true);
    }finally{fs.unlinkSync(lock)}
    await click(pull);await wait(apply);
    assert.match(await evaluate("board.querySelector('.ts-banner').textContent"),/上次推送未完成/);
    await click(apply);await success();
    assert.equal(await evaluate("window.leader.teamSync('get',identity()).then(r=>r.value.pending)"),false);
    const handle=await openRemote({url});
    try{
      const data=decodeSnapshot(await handle.read(manifest));
      assert.equal(data.team.name,name);
      data.team.name='远端名称';
      await handle.push(new Map([[manifest,encodeSnapshot(data.teamId,data.team)]]),'Second device');
    }finally{await handle.close()}
    await evaluate("mutate('rename',{name:'本地名称'},'teams')");
    await click(sync);await wait(pull);await click(pull);await wait('[data-sync=choose]');
    assert.equal(await evaluate("board.querySelector('[data-sync=apply]').disabled"),true);
    await click('[data-sync=choose][data-side=remote]');
    await wait('[data-sync=apply]:enabled');
    assert.equal(await evaluate('teamName()'),'本地名称');
    await click(apply);await success();
    assert.equal(await evaluate('teamName()'),'远端名称');
    await evaluate(`(async()=>{
      const r=await window.leader.teamSync('unbind',identity());
      if(!r.ok)throw Error(r.error);
      mutate('rename',{name:${JSON.stringify(name)}});
    })()`);
    console.log('PASS team sync: proxy modes, test, bind, review, cancel, progress, stopped push, retry, conflict, apply, unbind');
  }finally{await fs.promises.rm(url,{recursive:true,force:true,maxRetries:4})}
}
module.exports={run};
