'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHelpOpener}=require('../desktop/help-links.cjs');

test('help accepts only fixed keys and opens the intended HTTPS page',async()=>{
  const calls=[];
  const open=createHelpOpener({shell:{openExternal:async url=>calls.push(url)}});
  for(const key of ['github','api','keys','pricing'])assert.equal(await open(key),null);
  assert.deepEqual(calls,[
    'https://github.com/GoesM/J-Personal-BOSS-APP',
    'https://api-docs.deepseek.com/zh-cn/',
    'https://platform.deepseek.com/api_keys',
    'https://api-docs.deepseek.com/zh-cn/quick_start/pricing'
  ]);
  for(const bad of [null,undefined,'constructor','__proto__','toString',['api'],{key:'keys'},
    'api?key=secret','guide/../other','file:///tmp/doc','https://api-docs.deepseek.com/zh-cn/'])
    await assert.rejects(open(bad),/不支持的帮助入口/);
  assert.equal(calls.length,4);
});

test('offline guide resolves to the development docs or a file beside the packaged executable',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'boss-help-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const calls=[],shell={openPath:async file=>{calls.push(file);return ''}};
  const dev=createHelpOpener({shell});
  assert.equal(await dev('guide'),null);
  const release=createHelpOpener({shell,packaged:true,executable:path.join(root,'J人-团队APP.exe')});
  const guide=path.join(root,'用户指南.html');
  await assert.rejects(release('guide'),/未找到/);
  fs.mkdirSync(guide);
  await assert.rejects(release('guide'),/未找到/);
  fs.rmdirSync(guide);
  fs.writeFileSync(guide,'<!doctype html>');
  assert.equal(await release('guide'),null);
  assert.deepEqual(calls,[path.resolve(__dirname,'../docs/用户指南.html'),guide]);
});

test('help reports shell errors without exposing native diagnostics',async()=>{
  const shell={openPath:async()=>'private path',openExternal:async()=>{throw Error('private diagnostic')}};
  const open=createHelpOpener({shell});
  await assert.rejects(open('guide'),e=>e.message.includes('无法打开离线用户指南')&&!e.message.includes('private'));
  await assert.rejects(open('github'),e=>e.message.includes('无法打开浏览器')&&!e.message.includes('private'));
  shell.openPath=async()=>{throw Error('private path')};
  await assert.rejects(open('guide'),/无法打开离线用户指南/);
});
