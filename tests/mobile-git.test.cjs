'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const {mobileGit}=require('../android/git.cjs');
const {openRemote}=require('../desktop/team-git.cjs');

const url='https://example.invalid/team.git',ref='refs/heads/main';
const settings={url,branch:'main',proxy:'http://127.0.0.1:8456',username:'test',token:'fake-access-token'};
const manifest='.boss-team/team.json';
const attachment='.boss-team/files/'+'d'.repeat(64);
const data=text=>new Map([[manifest,Buffer.from(text)]]);

// Use stock Git's stateless RPCs over in-process buffers. No port, network,
// provider token, real repository, or Android device is needed for this test.
function fixture(t,createGit=mobileGit){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'boss-mobile-'));
  const remote=path.join(root,'test.git'),handles=[],calls=[];
  const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(root,'none'),
    GIT_AUTHOR_NAME:'test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'test',GIT_COMMITTER_EMAIL:'test@example.invalid'};
  t.after(async()=>{
    await Promise.all(handles.map(h=>h.close()));
    assert.deepEqual(fs.readdirSync(root),['test.git']);
    fs.rmSync(root,{recursive:true,force:true,maxRetries:4});
  });
  fs.mkdirSync(remote);
  const command=(args,input)=>execFileSync('git',args,{cwd:remote,env,windowsHide:true,input,
    maxBuffer:4*1024*1024,stdio:['pipe','pipe','pipe']});
  const git=(args,input)=>command(args,input).toString().trim();
  git(['init','--bare','--quiet','--template=','--initial-branch=main']);
  const control={};
  async function request(target,{method,headers,body,proxy}){
    const query=new URL(target);
    const service=method==='GET'?query.searchParams.get('service'):path.posix.basename(query.pathname);
    assert.match(service,/^git-(?:upload|receive)-pack$/);
    assert.equal(target,url+(method==='GET'?'/info/refs?service='+service:'/'+service));
    assert.equal(proxy,settings.proxy);
    assert.equal(headers.Authorization,'Basic '+Buffer.from('test:fake-access-token').toString('base64'));
    calls.push(method+' '+service);
    const custom=await control.before?.(method,service);
    if(custom)return custom;
    const result=(type,bytes)=>({status:200,headers:{'content-type':'application/x-'+service+'-'+type},bytes});
    const args=[service.slice(4),'--stateless-rpc'];
    if(method==='GET'){
      const line='# service='+service+'\n';
      const prefix=(4+line.length).toString(16).padStart(4,'0')+line+'0000';
      return result('advertisement',Buffer.concat([Buffer.from(prefix),command([...args,'--advertise-refs','.'])]));
    }
    assert.equal(method,'POST');
    assert.equal(headers['content-type'],'application/x-'+service+'-request');
    const bytes=command([...args,'.'],body);
    if(service==='git-receive-pack'&&control.dropReply)throw Error('transport error containing fake-access-token');
    return result('result',bytes);
  }
  const client=createGit({fs,tmpdir:()=>root,request});
  async function open(opts={},signal){
    const session=await client.openRemote({...settings,...opts},signal);
    handles.push(session);return session;
  }
  async function desktop(){
    const session=await openRemote({url:remote,branch:'main'});
    handles.push(session);return session;
  }
  return {root,git,client,open,desktop,calls,control};
}

test('Android 通过 Smart HTTP 建立空分支，桌面端可读写同一清单及附件',async t=>{
  const {open,desktop,client,git,calls}=fixture(t);
  assert.deepEqual(await client.probeRemote(settings),{branchExists:false,pushCheck:'ok',pushError:''});
  assert.deepEqual(calls,['GET git-upload-pack','GET git-receive-pack']);
  const first=await open();
  assert.equal(first.head,'');
  assert.equal(await first.read(manifest),null);
  await first.checkPush();
  const binary=Buffer.from([0,255,10,0,13,127]),text='{"team":"移动端"}';
  const head=await first.push(data(text).set(attachment,async()=>binary),'初次同步');
  assert.equal(git(['rev-parse',ref]),head);
  assert.equal(git(['log','-1','--format=%s',head]),'初次同步');
  const next=await desktop();
  assert.equal(next.head,head);
  assert.equal((await next.read(manifest)).toString(),text);
  assert.deepEqual(await next.read(attachment),binary);
  const after=await next.push(data('{"team":"桌面端"}'),'desktop');
  assert.deepEqual(await client.probeRemote(settings),{branchExists:true,pushCheck:'ok',pushError:''});
  const current=await open();
  assert.equal(current.head,after);
  assert.equal((await current.read(manifest)).toString(),'{"team":"桌面端"}');
  assert.deepEqual(Buffer.from(await current.read(attachment)),binary);
  await assert.rejects(current.read(attachment,1),/大小限制/);
  const stable=await current.push(data('{"team":"桌面端"}'),'same');
  assert.equal(stable,after);
  const updated=await current.push(data('{}').set(attachment,null),'removed');
  assert.equal(git(['rev-parse',updated+'^']),after);
  const final=await desktop();
  assert.equal((await final.read(manifest)).toString(),'{}');
  assert.equal(await final.has(attachment),false);
  assert.equal(calls.filter(c=>c==='POST git-receive-pack').length,2);
  git(['fsck','--full']);
});

test('Android 推送保留其他文件，拒绝越界并核对丢失的上传响应',async t=>{
  const {git,open,control,calls}=fixture(t);
  const id=git(['hash-object','-w','--stdin'],'intro\n');
  const tree=git(['mktree'],'100644 blob '+id+'\tREADME.md\n');
  const head=git(['commit-tree',tree,'-m','existing']);
  git(['update-ref',ref,head]);
  const session=await open();
  for(const name of ['.boss-team/../README.md','README.md',manifest+'\0',attachment+'/file']){
    await assert.rejects(session.read(name),/路径/);
    await assert.rejects(session.push(new Map([[name,Buffer.from('x')]]),'invalid'),/路径/);
  }
  control.dropReply=true;
  const commit=await session.push(data('{"kept":true}'),'ack lost');
  assert.equal(git(['rev-parse',ref]),commit);
  assert.equal(git(['rev-parse',ref+'^']),head);
  assert.equal(git(['show',ref+':README.md']),'intro');
  assert.equal(calls.filter(c=>c==='POST git-receive-pack').length,1);
  const second=await open({branch:'teams/demo'});
  assert.equal(second.head,'');
  await second.push(data('{}'),'other branch');
  assert.equal(git(['rev-parse',ref]),commit);
});

test('Android 阻止审阅后的分支前进、删除与回退，也保护预检后的最后一次竞态',async t=>{
  const {git,desktop,open,control,calls}=fixture(t);
  const first=await (await desktop()).push(data('1'),'first');
  const stale=await open();
  const latest=await (await desktop()).push(data('2'),'second');
  await assert.rejects(stale.assertCurrent(),/重新拉取/);
  await assert.rejects(stale.push(data('3'),'stale'),/重新拉取/);
  for(const action of ['delete','rewind']){
    const review=await open();
    assert.equal(review.head,latest);
    await review.checkPush();
    control.before=(method,service)=>{
      // After the final read check, immediately before the push advertisement.
      if(method==='GET'&&service==='git-receive-pack'){
        git(action==='delete'?['update-ref','-d',ref]:['update-ref',ref,first]);
        control.before=null;
      }
    };
    await assert.rejects(review.push(data('4'),'late conflict'),/重新拉取/);
    assert.equal(git(['for-each-ref','--format=%(objectname)',ref]),action==='delete'?'':first);
    git(['update-ref',ref,latest]);
  }
  assert.equal(calls.filter(c=>c==='POST git-receive-pack').length,0);
});

test('Android 禁止明文、凭据外泄和无权限写入，取消后不继续上传',async t=>{
  const {client,open,calls,control}=fixture(t);
  await assert.rejects(open({url:'http://example.invalid/team'}),/HTTPS/);
  await assert.rejects(open({token:'bad\nvalue'}),/令牌/);
  const cancelled=new AbortController();
  cancelled.abort();
  await assert.rejects(open({},cancelled.signal),/取消/);
  assert.equal(calls.length,0);
  control.before=(_method,service)=>service==='git-receive-pack'?
    {status:403,bytes:Buffer.from('server echo fake-access-token')}:null;
  const probe=await client.probeRemote(settings);
  assert.equal(probe.pushCheck,'failed');
  assert.match(probe.pushError,/403/);
  assert.doesNotMatch(probe.pushError,/fake-access-token|Authorization/);
  const session=await open();
  await assert.rejects(session.checkPush(),/403/);
  await assert.rejects(session.push(data('x'),'denied'),/403/);
  control.before=()=>{throw Error('secret fake-access-token')};
  await assert.rejects(open(),e=>e.safeSync&&!e.message.includes('fake-access-token'));
});

function browserGit(){
  const vm=require('node:vm');
  const root=path.resolve(__dirname,'..');
  const result=require('esbuild').buildSync({
    absWorkingDir:root,entryPoints:['android/git.cjs'],platform:'browser',
    bundle:true,format:'iife',target:'chrome110',write:false,globalName:'MobileGit',
    alias:{'node:path':'path-browserify'},inject:['./android/globals.mjs']
  });
  const context=vm.createContext({console,TextEncoder,TextDecoder,setTimeout,clearTimeout,URL,crypto,
    Uint8Array,Uint32Array,ArrayBuffer,DataView,atob,btoa,ReadableStream,AbortController});
  context.self=context.window=context;
  vm.runInContext(result.outputFiles[0].text,context);
  return context.MobileGit.mobileGit;
}
test('Android 的浏览器构建在无 Node 全局变量的环境里收发 Git 清单',async t=>{
  const {desktop,open,git}=fixture(t,browserGit());
  await (await desktop()).push(data('{"team":1}'),'desktop');
  const client=await open();
  assert.equal((await client.read(manifest)).toString(),'{"team":1}');
  const sha=await client.push(data('{"team":2}'),'mobile');
  assert.equal(git(['rev-parse',ref]),sha);
  assert.equal(git(['show',ref+':'+manifest]),'{"team":2}');
});
