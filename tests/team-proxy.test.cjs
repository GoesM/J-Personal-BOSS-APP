'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {proxySettings,systemProxy}=require('../desktop/team-proxy.cjs');
const url='https://example.invalid/team.git';
const manual=proxyUrl=>proxySettings({url,proxyMode:'manual',proxyUrl}).proxyUrl;

test('proxy defaults and manual endpoints are normalized without storing credentials',()=>{
  assert.deepEqual(proxySettings({url}),{proxyMode:'system',proxyUrl:''});
  assert.deepEqual(proxySettings({url:'C:/team.git',proxyMode:'manual',proxyUrl:'invalid'}),{proxyMode:'direct',proxyUrl:''});
  assert.equal(manual(' 127.0.0.1:7890 '),'http://127.0.0.1:7890');
  assert.equal(manual('HTTPS://MyProxy:443/'),'https://myproxy:443');
  assert.equal(manual('socks5h://[::1]:1080'),'socks5h://[::1]:1080');
  assert.equal(manual('socks5://localhost:1080'),'socks5://localhost:1080');
  assert.throws(()=>proxySettings({url,proxyMode:'bogus'}),/代理方式/);
  for(const invalid of ['','http://localhost','localhost:0','localhost:65536','ftp://host:21',
    'https://x:y@localhost:7890','localhost:9?key=s','localhost:9/path','http://x:80#secret','host:80\n','[::]:80;DIRECT']){
    assert.throws(()=>manual(invalid),e=>e.message.includes('端口')&&!e.message.includes('secret'));
  }
});

test('a PAC route uses the first supported choice and never silently bypasses the proxy',async()=>{
  const resolve=value=>systemProxy(url,async u=>{assert.equal(u,url);return value});
  assert.equal(await resolve('PROXY 127.0.0.1:7890; DIRECT'),'http://127.0.0.1:7890');
  assert.equal(await resolve('HTTPS proxy.example:443'),'https://proxy.example:443');
  assert.equal(await resolve('SOCKS5 [::1]:1090; PROXY host:88'),'socks5h://[::1]:1090');
  assert.equal(await resolve('DIRECT; PROXY host:88'),'');
  for(const invalid of ['','QUIC host:88; DIRECT','PROXY user:pass@localhost:88','PROXY broken']){
    await assert.rejects(resolve(invalid),/系统代理/);
  }
  await assert.rejects(systemProxy(url,async()=>{throw Error('internal data')}),e=>!e.message.includes('internal data'));
  const abort=new AbortController();
  const pending=systemProxy(url,()=>new Promise(()=>{}),abort.signal);
  abort.abort();await assert.rejects(pending,/取消/);
});
