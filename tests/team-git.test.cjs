'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const os=require('node:os');
const childProcess=require('node:child_process');
const {execFileSync}=childProcess;
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {normalizeRemote,openRemote,testRemote,probeRemote}=require('../desktop/team-git.cjs');

const manifest='.boss-team/team.json';
const attachment='.boss-team/files/'+'d'.repeat(64);
const data=text=>new Map([[manifest,Buffer.from(text)]]);
const branch='refs/heads/boss-team';

async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'boss-测试 '));
  const url=path.join(root,'仓库 a.git');
  const handles=[];
  t.after(async()=>{
    await Promise.all(handles.map(h=>h.close()));
    await fs.rm(root,{recursive:true,force:true,maxRetries:5});
  });
  const git=(args,input)=>execFileSync('git',args,{cwd:url,windowsHide:true,encoding:'utf8',input,
    env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(root,'empty'),GIT_AUTHOR_NAME:'test',
      GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'test',GIT_COMMITTER_EMAIL:'test@example.invalid'}}).trim();
  await fs.mkdir(url);
  git(['init','--bare','--quiet','--template=','--initial-branch=main']);
  async function open(options,signal){
    const handle=await openRemote({url,...options},signal);
    handles.push(handle);
    return handle;
  }
  return {url,git,open};
}

test('仓库设置仅接受无凭据的 HTTPS 或本地绝对路径',async()=>{
  assert.deepEqual(normalizeRemote({url:' https://EXAMPLE.test/team.git ',username:' user ',token:'do-not-return'}),
    {url:'https://example.test/team.git',branch:'boss-team',username:'user'});
  assert.equal(normalizeRemote({url:'https://example.test/group/repo',branch:'部门/团队'}).branch,'部门/团队');
  for(const url of ['','git@host:git','file:///tmp/foo','http://host/repo','--upload-pack=bad',
    'https://user:topsecret@example.test/team','https://@example.test/team','https://example.test/team?token=x',
    'https://example.test/team#abc','https://example.test/team\nnew','https://example.test\\@host/team']){
    assert.throws(()=>normalizeRemote({url}),error=>!error.message.includes('topsecret'));
  }
  for(const branch of ['--foo','../abc','a.lock','x:.','a|b\\','refs/../a','a@{b','a//b','x\n','x*']){
    assert.throws(()=>normalizeRemote({url:'https://example.test/team',branch}),/分支/);
  }
  await assert.rejects(openRemote({url:'https://example.test/team',token:'unsafe\nvalue'}),/令牌/);
});

test('空裸仓库首推、读取和移除附件，保留其他分支，不执行本地钩子',async t=>{
  const {open,git,url}=await fixture(t);
  await fs.mkdir(path.join(url,'hooks'),{recursive:true});
  await fs.writeFile(path.join(url,'hooks','reference-transaction'),'#!/bin/sh\nexit 1\n',{mode:0o755});
  const first=await open({username:'local',token:'never-written-secret'});
  assert.equal(first.head,'');
  assert.equal(await testRemote({url}),false);
  assert.deepEqual(await probeRemote({url}),{branchExists:false});
  assert.equal(await first.read(manifest),null);
  const files=data('{"team":"测试"}');
  const bytes=Buffer.from([0,255,128,10,13,0,10]);
  let reads=0;
  files.set(attachment,async()=>{reads++;return bytes});
  const head=await first.push(files,'第一次同步');
  assert.equal(await testRemote({url,proxy:'http://127.0.0.1:3128'}),true);
  assert.equal(reads,1);
  assert.equal(git(['rev-parse',branch]),head);
  assert.equal(git(['log','-1','--format=%s',head]),'第一次同步');
  const second=await open();
  assert.equal(second.head,head);
  assert.equal(await second.has(attachment),true);
  assert.equal(await second.has('.boss-team/files/'+'1'.repeat(64)),false);
  assert.equal((await second.read(manifest)).toString(),'{"team":"测试"}');
  assert.deepEqual(await second.read(attachment,bytes.length),bytes);
  await assert.rejects(second.read(attachment,2),/大小限制/);
  assert.equal(await second.push(files,'无修改'),head);
  const next=await second.push(new Map([[attachment,null]]),'移除附件');
  assert.equal(git(['rev-parse',next+'^']),head);
  const third=await open();
  assert.equal(await third.read(attachment),null);
  assert.equal((await third.read(manifest)).toString(),'{"team":"测试"}');
  const separate=await open({branch:'team/other'});
  assert.equal(separate.head,'');
  await separate.push(data('{}'),'另一分支');
  assert.equal(git(['rev-parse',branch]),next);
  assert.doesNotMatch(await fs.readFile(path.join(url,'config'),'utf8'),/never-written-secret/);
});

test('仅修改指定路径，保留已有文件，禁止越界',async t=>{
  const {open,git}=await fixture(t);
  const id=git(['hash-object','-w','--stdin'],'existing\n');
  const tree=git(['mktree'],'100644 blob '+id+'\tREADME.md\n');
  const base=git(['commit-tree',tree,'-m','existing']);
  git(['update-ref',branch,base]);
  const session=await open();
  assert.equal(await session.read(manifest),null);
  for(const file of ['README.md','.boss-team/../README.md',attachment+'/a',attachment.toUpperCase(),manifest+'\0']){
    await assert.rejects(session.read(file),/路径/);
    await assert.rejects(session.push(data('{}').set(file,null),'invalid'),/路径/);
  }
  const head=await session.push(data('{}'),'保留其他文件');
  assert.equal(git(['show',head+':README.md']),'existing');
  await session.close();
  await assert.rejects(session.read(manifest),/关闭/);
});

test('拒绝团队文件路径上的符号链接和目录替换',async t=>{
  const {open,git}=await fixture(t);
  const id=git(['hash-object','-w','--stdin'],'../other');
  const dir=git(['mktree'],'100644 blob '+id+'\tkeep\n');
  for(const entry of ['120000 blob '+id,'040000 tree '+dir]){
    const nested=git(['mktree'],entry+'\tteam.json\n');
    const tree=git(['mktree'],'040000 tree '+nested+'\t.boss-team\n');
    const base=git(['commit-tree',tree,'-m','invalid']);
    git(['update-ref',branch,base]);
    await assert.rejects(open(),/文件类型/);
    assert.equal(git(['rev-parse',branch]),base);
  }
});

test('两个设备并发，已更新和已删除的分支都要求重新核对',async t=>{
  const {open,git}=await fixture(t);
  const [a,b]=await Promise.all([open(),open()]);
  await b.assertCurrent();
  await a.push(data('A'),'first');
  await assert.rejects(b.assertCurrent(),/重新同步/);
  await assert.rejects(b.push(data('B'),'stale'),/重新同步/);
  const [c,d,e]=await Promise.all([open(),open(),open()]);
  const latest=await c.push(data('C'),'second');
  await assert.rejects(d.push(data('D'),'stale'),/重新同步/);
  assert.equal(git(['rev-parse',branch]),latest);
  git(['update-ref','-d',branch]);
  await assert.rejects(e.push(data('E'),'stale'),/重新同步/);
});

test('取消同步、非裸路径、危险本地配置均禁止传输',async t=>{
  const {url,open}=await fixture(t);
  await assert.rejects(open({},AbortSignal.abort()),/取消/);
  await assert.rejects(testRemote({url},AbortSignal.abort()),/取消/);
  await assert.rejects(open({url:path.dirname(url)}),/裸仓库/);
  await fs.appendFile(path.join(url,'config'),'\n[include]\npath = another-config\n');
  await assert.rejects(open(),/自定义配置/);
});

test('模拟 HTTPS 首推竞态和认证失败，凭据只通过 Git 网络进程环境传递',async t=>{
  const token='only-in-memory',username='test-user',url='https://example.invalid/team.git';
  const basic=Buffer.from(username+':'+token).toString('base64');
  const spawn=childProcess.spawn;
  const requests=[];
  let authError=false,worktree;
  t.mock.method(childProcess,'spawn',(exe,args,opts)=>{
    assert.equal(exe,'git');
    assert.equal(opts.shell,undefined);
    assert.equal(opts.env.GIT_CONFIG_NOSYSTEM,'1');
    assert.equal(opts.env.GIT_TERMINAL_PROMPT,'0');
    assert.ok(!args.some(arg=>arg.includes(token)||arg.includes(basic)));
    const network=['ls-remote','push'].includes(args[0]);
    assert.equal(opts.env.GIT_ALLOW_PROTOCOL,network?'https':'');
    const values=Object.values(opts.env);
    assert.equal(values.includes('Authorization: Basic '+basic),network);
    if(!network)return spawn(exe,args,opts);
    worktree=opts.cwd;
    const config={};
    for(let i=0;i<Number(opts.env.GIT_CONFIG_COUNT);i++)config[opts.env['GIT_CONFIG_KEY_'+i]]=opts.env['GIT_CONFIG_VALUE_'+i];
    assert.equal(config['credential.helper'],'');
    assert.equal(config['http.followRedirects'],'false');
    assert.equal(config['http.sslVerify'],'true');
    requests.push(args);
    const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()});
    process.nextTick(()=>{
      if(authError)child.stderr.write('Authentication failed '+token+' '+basic);
      if(args[0]==='push')child.stdout.write('! rejected (stale info)');
      child.emit('close',authError||args[0]==='push'?1:0);
    });
    return child;
  });
  const session=await openRemote({url,username,token});
  try{
    await assert.rejects(session.push(data('{}'),'first'),/重新同步/);
    assert.deepEqual(requests.map(args=>args[0]),['ls-remote','ls-remote','push','ls-remote']);
    assert.ok(requests[2].includes('--force-with-lease='+branch+':'));
    const config=await fs.readFile(path.join(worktree,'config'),'utf8');
    assert.ok(!config.includes(token)&&!config.includes(basic));
  }finally{await session.close()}
  await assert.rejects(fs.stat(worktree),{code:'ENOENT'});
  authError=true;
  await assert.rejects(openRemote({url,username,token}),error=>/认证失败/.test(error.message)&&!error.message.includes(token)&&!error.message.includes(basic));
  await assert.rejects(fs.stat(worktree),{code:'ENOENT'});
});

// Fake all Git subprocesses, including init, so these HTTPS tests cannot reach
// the network. Each command gets the same isolated environment as in production.
function mockTransport(t,respond){
  const commands=[];
  t.mock.method(childProcess,'spawn',(exe,args,{cwd,env})=>{
    assert.equal(exe,'git');
    const config={};
    for(let i=0;i<Number(env.GIT_CONFIG_COUNT);i++)config[env['GIT_CONFIG_KEY_'+i]]=env['GIT_CONFIG_VALUE_'+i];
    commands.push({cwd,args,config,env});
    const {output,error,progress=[]}=respond(args);
    const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()});
    process.nextTick(()=>{
      if(output)child.stdout.write(output);
      for(const line of progress)child.stderr.write(line);
      if(error)child.stderr.write(error);
      child.emit('close',error?1:0);
    });
    return child;
  });
  return commands;
}

test('测试连接仅读取分支头，GitHub 地址仅在传输时补 .git，直连禁用环境代理',async t=>{
  let exists=true;
  const calls=mockTransport(t,args=>({output:exists&&args[0]==='ls-remote'?'1'.repeat(40)+'\t'+branch+'\n':''}));
  const url='https://github.com/Example/research/';
  assert.equal(normalizeRemote({url}).url,url);
  assert.equal(await testRemote({url,proxy:''}),true);
  exists=false;
  assert.equal(await testRemote({url:'https://git.example.org/group/project',proxy:'socks5://localhost:1080'}),false);
  assert.deepEqual(calls.map(c=>c.args[0]),['init','ls-remote','init','ls-remote']);
  assert.ok(calls[1].args.includes('https://github.com/Example/research.git'));
  assert.ok(calls[3].args.includes('https://git.example.org/group/project'));
  assert.equal(calls[1].config['http.proxy'],'');
  assert.equal(calls[3].config['http.proxy'],'socks5://localhost:1080');
  for(const {cwd,env} of calls){
    assert.ok(!Object.keys(env).some(name=>/^(https?|all|no)_proxy$/i.test(name)));
    await assert.rejects(fs.stat(cwd),{code:'ENOENT'});
  }
  await assert.rejects(testRemote({url,proxy:'http://user:secret@localhost:3128'}),/代理地址无效/);
});

test('预检通过后可增量推送，打包不会绕过代理补拉未变附件',async t=>{
  const {url,git,open}=await fixture(t);
  const initial=await open();
  await initial.push(data('{}').set(attachment,Buffer.from('original')),'initial');
  git(['config','uploadpack.allowFilter','true']);
  git(['config','uploadpack.allowAnySHA1InWant','true']);
  const original=git(['rev-parse',branch+':'+attachment]);
  const remote='https://example.invalid/team.git',proxy='http://127.0.0.1:7890';
  const spawn=childProcess.spawn;
  let attachmentMissing=false;
  // Exercise real Git partial fetch, index and push against a disposable local
  // server. Only commands carrying the chosen proxy can reach that server.
  t.mock.method(childProcess,'spawn',(exe,args,opts)=>{
    const env={...opts.env};
    const network=Object.values(env).includes(proxy);
    env.GIT_ALLOW_PROTOCOL=network?'file':'';
    const i=Number(env.GIT_CONFIG_COUNT);
    env['GIT_CONFIG_KEY_'+i]='url.'+pathToFileURL(url).href+'.insteadOf';
    env['GIT_CONFIG_VALUE_'+i]=remote;
    env.GIT_CONFIG_COUNT=String(i+1);
    if(args[0]==='write-tree'){
      const result=execFileSync('git',['rev-list','--objects','--missing=print','FETCH_HEAD'],{
        cwd:opts.cwd,env,windowsHide:true,encoding:'utf8'
      });
      attachmentMissing=result.split(/\r?\n/).includes('?'+original);
    }
    return spawn(exe,args,{...opts,env});
  });
  const options={url:remote,proxy,token:'fake'};
  assert.equal((await probeRemote(options)).pushCheck,'ok');
  const session=await open(options);
  assert.equal((await session.read(manifest)).toString(),'{}');
  await session.checkPush();
  const added='.boss-team/files/'+'e'.repeat(64);
  const head=await session.push(data('{"updated":true}').set(added,Buffer.from('new')),'increment');
  assert.ok(attachmentMissing,'未修改的远端附件应保留在服务器上，无需下载');
  assert.equal(git(['rev-parse',branch]),head);
  assert.equal(git(['show',head+':'+manifest]),'{"updated":true}');
  assert.equal(git(['show',head+':'+attachment]),'original');
  assert.equal(git(['show',head+':'+added]),'new');
});

test('代理配置贯穿 HTTPS 拉取、按需读取、核对与推送，不进入命令行或本地命令',async t=>{
  const head='1'.repeat(40),id='2'.repeat(40),tree='3'.repeat(40),commit='4'.repeat(40);
  const proxy='socks5h://127.0.0.1:1080';
  let pushed=false;
  const calls=mockTransport(t,args=>{
    if(args[0]==='push')pushed=true;
    return {output:{
    'ls-remote':(pushed?commit:head)+'\t'+branch+'\n','rev-parse':head,
    'ls-tree':'100644 blob '+id+'\t'+manifest+'\0','cat-file':'{}',
    'hash-object':id,'write-tree':tree,'commit-tree':commit
  }[args[0]]}});
  const session=await openRemote({url:'https://github.com/Example/research.git',proxy,token:'fake'});
  try{
    assert.equal((await session.read(manifest)).toString(),'{}');
    assert.equal(await session.push(data('{"x":1}'),'test'),commit);
    const network=['ls-remote','fetch','cat-file','push'];
    assert.deepEqual(calls.filter(c=>network.includes(c.args[0])).map(c=>c.args[0]),['ls-remote','fetch','cat-file','ls-remote','push','ls-remote']);
    for(const {args,config,env} of calls){
      assert.equal(config['http.proxy'],network.includes(args[0])?proxy:undefined);
      assert.equal(env.GIT_NO_LAZY_FETCH,network.includes(args[0])?undefined:'1');
      assert.equal(env.GIT_ALLOW_PROTOCOL,network.includes(args[0])?'https':'');
      assert.equal(config['http.sslVerify'],'true');
      assert.equal(!!config['http.extraHeader'],network.includes(args[0]));
      if(args[0]==='write-tree')assert.deepEqual(args,['write-tree','--missing-ok']);
      if(args[0]==='push')assert.ok(args.includes('--force-with-lease='+branch+':'+head));
      assert.ok(!args.join(' ').includes(proxy));
    }
  }finally{await session.close()}
});

test('测试连接区分代理、认证、证书、网络及重定向错误，服务端原文不回传',async t=>{
  const url='https://example.invalid/test.git',proxy='https://localhost:8080';
  let reason='';
  mockTransport(t,args=>({error:args[0]==='ls-remote'?reason+' server-secret':''}));
  for(const [message,expected,p] of [
    ['Failed to connect to 127.0.0.1 port 8080',/通过代理/,proxy],
    ['CONNECT tunnel failed, response 407',/代理服务器要求认证/,proxy],
    ['Could not resolve proxy: localhost',/代理连接/,proxy],
    ['Could not resolve host: example.invalid',/网络连接失败/,''],
    ['The requested URL returned error: 301',/重定向/,''],
    ['repository not found',/仓库不存在/,''],
    ['The requested URL returned error: 403',/认证失败/,''],
    ['SSL certificate problem',/证书校验/,'']
  ]){
    reason=message;
    await assert.rejects(testRemote({url,proxy:p}),err=>err.safeSync===true&&expected.test(err.message)&&!err.message.includes('server-secret'));
  }
});

test('HTTPS 写入探测只发送 dry-run 请求，兼容空分支和未下载历史，区分读取失败',async t=>{
  const url='https://example.invalid/team.git';
  let head='',failure='',readError='';
  const calls=mockTransport(t,args=>{
    if(args[0]==='ls-remote')return {output:head&&head+'\t'+branch+'\n',error:readError};
    if(args[0]==='push')return {error:failure};
    return {output:{mktree:'1'.repeat(40),'commit-tree':'2'.repeat(40)}[args[0]]};
  });
  assert.deepEqual(await probeRemote({url}),{branchExists:false,pushCheck:'ok',pushError:''});
  head='c'.repeat(40);
  assert.deepEqual(await probeRemote({url}),{branchExists:true,pushCheck:'ok',pushError:''});
  failure='Write access to repository not granted. secret-from-git';
  const denied=await probeRemote({url});
  assert.equal(denied.pushCheck,'failed');
  assert.match(denied.pushError,/写入/);
  assert.doesNotMatch(denied.pushError,/secret-from-git/);
  readError='Authentication failed. secret-from-git';
  await assert.rejects(probeRemote({url}),e=>e.safeSync&&!e.message.includes('secret-from-git'));
  const pushes=calls.filter(c=>c.args[0]==='push');
  assert.equal(pushes.length,3);
  for(const [i,{args,cwd}] of pushes.entries()){
    for(const flag of ['--dry-run','--no-verify','--porcelain','--force-with-lease='+branch+':'+(i?head:'')])assert.ok(args.includes(flag));
    assert.equal(args.at(-1),'2'.repeat(40)+':'+branch);
    await assert.rejects(fs.stat(cwd),{code:'ENOENT'});
  }
  assert.ok(calls.every(c=>['init','ls-remote','mktree','commit-tree','push'].includes(c.args[0])));
});

test('HTTPS 大包首推仅一次，解析分段 Git 进度，回包丢失后核对准确提交',async t=>{
  const url='https://example.invalid/team.git',commit='a'.repeat(40),progress=[];
  let accepted=false;
  const calls=mockTransport(t,args=>{
    if(args[0]==='ls-remote')return {output:accepted?commit+'\t'+branch+'\n':''};
    if(args[0]==='push'){
      accepted=true;
      return {progress:['Counting objects: 100% (30/30)\rWriting obj','ects:  10% (3/30)\rWriting objects: 100% (30/30), done.\n'],
        error:'RPC failed; curl 56 Recv failure: Connection was reset\nsecret-from-git'};
    }
    return {output:{'hash-object':'b'.repeat(40),'write-tree':'c'.repeat(40),'commit-tree':commit}[args[0]]};
  });
  const session=await openRemote({url,proxy:'http://localhost:3128'});
  const files=data('{"team":"测试"}');
  for(let i=0;i<21;i++)files.set('.boss-team/files/'+String(i).padStart(64,'0'),()=>Buffer.alloc(i?1200000:17*1024*1024));
  try{
    assert.equal(await session.push(files,'附件首推',event=>progress.push(event)),commit);
    assert.equal(calls.filter(c=>c.args[0]==='push').length,1);
    for(const {args,config,env} of calls){
      assert.equal(env.LC_ALL,'C.UTF-8');
      if(args[0]==='write-tree')assert.deepEqual(args,['write-tree']);
      assert.equal(config['http.version'],args[0]==='push'?'HTTP/1.1':undefined);
      assert.equal(config['http.postBuffer'],args[0]==='push'?String(64*1024*1024):undefined);
      if(args[0]==='push'){
        assert.ok(args.includes('--progress')&&args.includes('--force-with-lease='+branch+':'));
        assert.ok(!args.includes('--force')&&!args.includes('--dry-run'));
      }
    }
    assert.deepEqual(progress.filter(e=>e.stage==='pack').map(e=>e.done),Array.from({length:23},(_,i)=>i));
    assert.deepEqual(progress.filter(e=>e.stage==='upload').map(e=>e.percent),[0,10,100]);
    assert.deepEqual(progress.at(-1),{stage:'verify',done:1,total:1});
    assert.doesNotMatch(JSON.stringify(progress),/secret-from-git/);
  }finally{await session.close()}
});

test('写入失败后只核对一次。未确认提交时保留脱敏的具体错误',async t=>{
  const url='https://example.invalid/team.git';
  let reason,finalRef,verifyFailure;
  const calls=mockTransport(t,args=>{
    if(args[0]==='push')return {error:reason+' secret-from-git'};
    if(args[0]==='ls-remote'&&calls.at(-2)?.args[0]==='push'){
      return {output:finalRef&&finalRef+'\t'+branch+'\n',error:verifyFailure};
    }
    return {output:{'hash-object':'a'.repeat(40),'write-tree':'b'.repeat(40),'commit-tree':'c'.repeat(40)}[args[0]]};
  });
  const session=await openRemote({url});
  try{
    const cases=[
      ['HTTP 413 curl 22 The requested URL returned error: 413',/HTTP 413/],
      ['RPC failed; HTTP 502 curl 22',/HTTP 502/],
      ['RPC failed; curl 55 Send failure',/推送中断/],
      ['Write access to repository not granted',/写入/],
      ['GH013: Repository rule violations',/分支/],
      ['GH001: Large files detected',/文件/],
      ['RPC failed; HTTP 504',/HTTP 504/,'','Could not resolve host'],
      ['unexpected disconnect',/重新同步/,'d'.repeat(40)]
    ];
    for(const [error,expected,other,checkError] of cases){
      reason=error;finalRef=other;verifyFailure=checkError;
      await assert.rejects(session.push(data('{}'),'test'),err=>err.safeSync===true&&expected.test(err.message)&&!err.message.includes('secret-from-git'));
      assert.deepEqual(calls.slice(-3).map(c=>c.args[0]),['ls-remote','push','ls-remote']);
    }
    assert.equal(calls.filter(c=>c.args[0]==='push').length,cases.length);
  }finally{await session.close()}
});
