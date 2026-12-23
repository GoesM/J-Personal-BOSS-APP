'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {Library}=require('../desktop/library.cjs');
const {createTeamSync}=require('../desktop/team-sync.cjs');
const {openRemote}=require('../desktop/team-git.cjs');
const {manifest,blobPath,digest,decodeSnapshot}=require('../desktop/team-snapshot.cjs');
const {binding}=require('../desktop/team-sync-settings.cjs');
const jpeg=fs.readFileSync(path.join(__dirname,'fixtures','portrait-256.jpg'));
const person={id:'alice',name:'小夏',gender:'女',status:'在队',skills:[],info:{}};
const data=Buffer.from('团队介绍');

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'boss-sync-')),url=path.join(root,'team.git');
  const devices=[];
  const git=(...args)=>execFileSync('git',args,{cwd:url,encoding:'utf8',windowsHide:true}).trim();
  fs.mkdirSync(url);
  git('init','--bare','--quiet','--template=','--initial-branch=main');
  function device(name='示例团队',extra={}){
    const profile=fs.mkdtempSync(path.join(root,'device-')),lib=new Library(profile,true);
    lib.update('create',{...lib.state(),name});
    const service=createTeamSync({getLibrary:()=>lib,profile,resolveProxy:async()=>'DIRECT',...extra});
    devices.push({service,lib});
    const run=(op,payload={})=>service.run(op,{...lib.state(),...payload});
    const save=(mutate,avatarChange)=>{
      const state=lib.state();mutate(state.model);
      lib.update('save',{...state,avatarChange});
    };
    async function sync(extra={}){
      const p=await run('pull');
      const value=await run('apply',{planId:p.planId,...extra});
      assert.equal(value.warning,'');
      return value;
    }
    return {profile,lib,run,service,save,sync,bind:()=>run('save',{url})};
  }
  t.after(async()=>{
    for(const {service,lib} of devices){await service.dispose();lib.close()}
    fs.rmSync(root,{force:true,recursive:true,maxRetries:4});
  });
  return {device,url,git,remote:()=>openRemote({url})};
}
function seed(d){
  d.save(m=>m.people.push({...person}),{id:person.id,bytes:jpeg});
  const state=d.lib.state(),archive=state.model.archive;
  archive.files.push({id:'f',name:'介绍.txt',size:data.length,mime:'text/plain'});
  archive.intros.push({id:'intro',name:'团队简介',text:'介绍',file:'f'});
  d.lib.saveArchive({...state,archive,uploads:[{id:'f',bytes:data}]});
}
function saveDocument(d,text){
  const state=d.lib.state(),bytes=Buffer.from(text),id='manual';
  state.model.skills.subject={name:'基础技能',note:'',x:0,y:0};
  state.model.skills[id]={name:'操作手册',note:'',parent:'subject',x:20,y:10,
    document:{name:'操作手册.md',size:bytes.length,sha256:digest(bytes)}};
  d.lib.update('save',{...state,documentUploads:[{id,bytes}]});
  return bytes;
}
test('document sync upgrades v1 on confirmation, restores bytes on another device and can keep both revisions',async t=>{
  const {device,git}=fixture(t),a=device(),b=device();
  const {readDocument}=require('../desktop/skill-documents.cjs');
  const read=(dev,id='manual')=>readDocument(dev.lib,id,dev.lib.state().model.skills[id].document);
  const snapshot=()=>JSON.parse(git('show','boss-team:'+manifest));
  await a.bind();await b.bind();await a.sync();
  assert.equal(snapshot().format,'boss-team/v1');
  await b.sync({strategy:'remote'});
  const original=saveDocument(a,'入门内容');
  const plan=await a.run('pull');
  assert.ok(plan.documentUpgrade);
  assert.match(plan.changes.find(c=>c.group==='技能文档').local,/操作手册\.md/);
  assert.equal(snapshot().format,'boss-team/v1');
  assert.deepEqual(read(a),original);
  await a.run('apply',plan);
  const upgraded=snapshot();
  assert.equal(upgraded.format,'boss-team/v2');
  assert.equal(JSON.stringify(upgraded).includes('入门内容'),false);
  assert.throws(()=>decodeSnapshot(Buffer.from(JSON.stringify({...upgraded,format:'boss-team/v1'}))),/新版格式/);
  assert.equal(git('show','boss-team:'+blobPath(digest(original))),original.toString());
  const before=b.lib.state();
  const incoming=await b.run('pull');
  assert.deepEqual(b.lib.state(),before);
  const version=()=>b.lib.db.prepare('PRAGMA user_version').get().user_version;
  assert.equal(version(),8);
  await b.run('apply',incoming);
  assert.equal(version(),9);
  assert.equal(fs.readdirSync(b.profile).filter(n=>n.includes('.v8-')&&n.endsWith('.bak')).length,1);
  assert.deepEqual(read(b),original);
  const remote=saveDocument(a,'远端修订');
  const local=saveDocument(b,'本地修订');
  await a.sync();
  const conflict=await b.run('pull');
  assert.equal(conflict.unresolved,1);
  const item=conflict.changes.find(c=>c.canDuplicate);
  assert.equal(item.group,'技能文档');
  const decision={planId:conflict.planId,choices:{[item.id]:'duplicate'}};
  assert.deepEqual(await b.run('check',decision),{unresolved:0,validationError:''});
  assert.deepEqual(read(b),local);
  const result=await b.run('apply',decision);
  assert.equal(result.warning,'');
  const copy=Object.keys(result.state.model.skills).find(k=>k.startsWith('doc-'));
  assert.deepEqual(read(b),local);
  assert.deepEqual(read(b,copy),remote);
  await a.sync();
  assert.deepEqual(read(a),local);
  assert.deepEqual(read(a,copy),remote);
  assert.equal(git('ls-tree','-r','--name-only','boss-team').split('\n').length,3);
});
test('corrupt document bytes abort before any team or baseline change',async t=>{
  const {device,remote}=fixture(t),a=device(),b=device();
  const bytes=saveDocument(a,'演示内容');
  await a.bind();await a.sync();await b.bind();
  const before=b.lib.state(),cfg=binding(b.lib),h=await remote();
  try{await h.push(new Map([[blobPath(digest(bytes)),Buffer.alloc(bytes.length)]]),'invalid document')}finally{await h.close()}
  await assert.rejects(b.run('apply',await b.run('pull')),/校验失败/);
  assert.deepEqual(b.lib.state(),before);
  assert.deepEqual(binding(b.lib),cfg);
});
test('review is read-only; two separate libraries sync the active team, its files and portraits only',async t=>{
  const {device,git}=fixture(t),a=device(),b=device('新团队',{thumbnail:bytes=>{
    assert.deepEqual(bytes,jpeg);return Buffer.from('mock thumbnail');
  }});
  const first=a.lib.active;
  a.lib.update('create',{...a.lib.state(),name:'不属于此仓库的团队'});
  a.lib.update('select',{...a.lib.state(),id:first});
  seed(a);await a.bind();await b.bind();
  const before=a.lib.state(),preview=await a.run('pull');
  assert.ok(preview.initial);assert.equal(preview.unresolved,0);
  assert.ok(preview.changes.some(c=>c.title.includes('小夏')));
  await a.run('cancel',preview);
  assert.deepEqual(a.lib.state(),before);assert.equal(git('branch','--list'),'');
  await assert.rejects(a.run('apply',preview),/失效/);
  const {head}=await a.sync();
  const text=git('show','boss-team:'+manifest);
  assert.ok(!text.includes('不属于此仓库的团队')&&!text.includes(before.token)&&!text.includes(a.profile));
  assert.equal(git('ls-tree','-r','--name-only','boss-team').split('\n').length,3);
  const incoming=await b.run('pull');
  assert.equal(incoming.joining,true);assert.equal(b.lib.state().model.people.length,0);
  const image=incoming.changes.find(c=>c.images?.remote);
  assert.match(await b.run('preview',{planId:incoming.planId,id:image.id,side:'remote'}),/^data:image\/png;base64,/);
  await assert.rejects(b.run('preview',{planId:incoming.planId,id:image.id,side:'local'}),/没有可预览/);
  const result=await b.run('apply',{planId:incoming.planId,strategy:'remote'});
  assert.equal(result.head,head);assert.equal(result.state.teams.length,1);
  assert.equal(result.state.teams[0].name,'示例团队');
  assert.deepEqual(result.state.model,before.model);
  assert.deepEqual(Buffer.from(b.lib.readArchiveFile({...b.lib.state(),id:'f'}).bytes),data);
  assert.equal((await b.sync()).head,head);
  const next=b.lib.state();
  next.model.archive.intros=[];b.lib.saveArchive({...next,archive:next.model.archive});
  b.save(()=>{},{id:person.id,bytes:null});
  await b.sync();await a.sync();
  assert.equal(git('ls-tree','-r','--name-only','boss-team'),manifest);
  assert.equal(a.lib.state().model.people[0].avatarVersion,undefined);
  assert.equal(a.lib.state().model.archive.files.length,0);
});
test('independent changes merge; conflicting fields must be decided on the reviewed revision',async t=>{
  const {device}=fixture(t),a=device(),b=device();
  a.save(m=>m.people.push({...person}));await a.bind();await b.bind();await a.sync();await b.sync();
  a.save(m=>m.people[0].status='已离队');b.save(m=>m.people[0].name='小夏乙');
  await a.sync();await b.sync();await a.sync();
  assert.deepEqual(a.lib.state().model.people,[{...person,status:'已离队',name:'小夏乙'}]);
  a.save(m=>m.people[0].name='远端值');b.save(m=>m.people[0].name='本地值');await a.sync();
  const p=await b.run('pull'),item=p.changes.find(c=>c.side==='conflict');
  assert.equal(p.unresolved,1);assert.equal(item.local,'本地值');assert.equal(item.remote,'远端值');
  await assert.rejects(b.run('apply',{planId:p.planId}),/冲突/);
  const decision={planId:p.planId,choices:{[item.id]:'remote'}};
  assert.deepEqual(await b.run('check',decision),{unresolved:0,validationError:''});
  assert.equal(b.lib.state().model.people[0].name,'本地值');
  await b.run('apply',decision);
  assert.equal(b.lib.state().model.people[0].name,'远端值');
  const stale=await b.run('pull');
  b.save(m=>m.people[0].name='新编辑');
  await assert.rejects(b.run('apply',stale),/已更新/);
  await b.run('cancel',stale);
  const old=await b.run('pull');
  a.save(m=>m.people[0].name='并发编辑');await a.sync();
  await assert.rejects(b.run('apply',old),/远程分支已更新/);
  assert.equal(b.lib.state().model.people[0].name,'新编辑');
});
test('push failure keeps the local merge and correct common ancestor for retry',async t=>{
  const {device}=fixture(t);
  let fail=false;
  const a=device(),b=device(undefined,{openRemote:async(...params)=>{
    const h=await openRemote(...params);
    if(fail)h.push=async()=>{throw Object.assign(Error('测试断网'),{safeSync:true})};
    return h;
  }});
  a.save(m=>m.people.push({...person}));await a.bind();await b.bind();await a.sync();await b.sync();
  a.save(m=>m.people[0].status='已离队');await a.sync();
  b.save(m=>m.people[0].name='待推送');fail=true;
  const result=await b.run('apply',await b.run('pull'));
  assert.match(result.warning,/测试断网/);assert.ok(result.config.pending);
  assert.equal(result.config.pushError,'测试断网');
  assert.ok(Number.isFinite(Date.parse(result.config.attemptedAt)));
  assert.equal((await b.run('get')).pushError,'测试断网');
  assert.equal(result.state.model.people[0].status,'已离队');
  assert.equal(binding(b.lib).baseline.model.people[0].name,person.name);
  fail=false;
  const retried=await b.sync();
  assert.equal(retried.config.pending,false);
  assert.equal(retried.config.pushError,'');
  assert.equal(retried.config.attemptedAt,'');
  await a.sync();assert.equal(a.lib.state().model.people[0].name,'待推送');
});
test('write preflight runs before the local transaction, is skipped for pull-only, and reports progress by plan',async t=>{
  const {device}=fixture(t),events=[];
  let reject=false,checks=0,uploads=0;
  const a=device(),b=device(undefined,{onProgress:e=>events.push(e),openRemote:async(...params)=>{
    const h=await openRemote(...params);
    return {...h,checkPush:async()=>{
      checks++;
      if(reject)throw Object.assign(Error('仓库拒绝写入'),{safeSync:true});
    },push:(...args)=>{uploads++;return h.push(...args)}};
  }});
  await a.bind();await b.bind();seed(a);await a.sync();
  await b.sync({strategy:'remote'});
  assert.equal(checks,0);assert.equal(uploads,0);
  a.save(m=>m.people[0].status='已离队');await a.sync();
  b.save(m=>m.people[0].name='本地修改');
  const before=b.lib.state(),cfg=binding(b.lib);
  reject=true;events.length=0;
  const plan=await b.run('pull');
  await assert.rejects(b.run('apply',{planId:plan.planId}),/预检失败.*拒绝写入/);
  assert.equal(checks,1);assert.equal(uploads,0);
  assert.equal(events.at(-1).stage,'access');
  assert.deepEqual(b.lib.state(),before);assert.deepEqual(binding(b.lib),cfg);
  reject=false;events.length=0;
  const retry=await b.run('pull');
  const result=await b.run('apply',{planId:retry.planId});
  assert.equal(result.config.pending,false);assert.equal(uploads,1);
  assert.equal(result.state.model.people[0].status,'已离队');
  assert.ok(events.every(e=>e.planId===retry.planId));
  assert.deepEqual([...new Set(events.map(e=>e.stage))],['prepare','access','save','pack','upload','verify']);
});

test('unknown push errors are not recorded verbatim and an interrupted first upload can recover on restart',async t=>{
  const {device}=fixture(t);
  const a=device(undefined,{openRemote:async(...params)=>{
    const h=await openRemote(...params);
    return {...h,push:async()=>{throw Error('private: auth-value-not-for-UI')}};
  }});
  await a.bind();seed(a);
  const result=await a.run('apply',await a.run('pull'));
  assert.ok(result.config.pending);
  assert.doesNotMatch(JSON.stringify([result,binding(a.lib)]),/auth-value-not-for-UI/);
  const reopened=createTeamSync({profile:a.profile,getLibrary:()=>a.lib});
  const args=a.lib.state(),saved=await reopened.run('get',args);
  assert.equal(saved.pushError,result.config.pushError);
  const plan=await reopened.run('pull',args);
  assert.ok(plan.initial);
  assert.ok((await reopened.run('get',args)).pending);
  const retry=await reopened.run('apply',{...args,planId:plan.planId});
  assert.ok(retry.config.lastSync);assert.equal(retry.config.pending,false);
  assert.equal(retry.config.pushError,'');
});
test('bad attachment and removed manifest never overwrite local content',async t=>{
  const {device,remote}=fixture(t),a=device(),b=device();
  seed(a);await a.bind();await a.sync();await b.bind();
  const prior=b.lib.state(),h=await remote();
  try{await h.push(new Map([[blobPath(digest(data)),Buffer.alloc(data.length)]]),'corrupt fixture')}finally{await h.close()}
  await assert.rejects(b.run('apply',await b.run('pull')),/校验失败/);
  assert.deepEqual(b.lib.state(),prior);
  const g=await remote();
  try{await g.push(new Map([[manifest,null]]),'removed fixture')}finally{await g.close()}
  await assert.rejects(a.run('pull'),/消失/);
});
test('settings isolate credentials, prevent accidental cross-team binding, and remove stored tokens',async t=>{
  const {device}=fixture(t);
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:bytes=>Buffer.from(bytes).reverse().toString()};
  const received=[];
  const a=device(undefined,{safeStorage,openRemote:async cfg=>{received.push(cfg.token);throw Error('offline')}});
  const url='https://example.invalid/team.git',params={url,username:'gituser'},secret='fake-access-token';
  const saved=await a.run('save',{...params,accessToken:secret});
  assert.equal(saved.hasToken,true);assert.ok(!JSON.stringify(saved).includes(secret));
  assert.ok(!a.lib.db.prepare('SELECT settings FROM team_sync').get().settings.includes(secret));
  assert.equal((await a.run('save',params)).hasToken,true);
  await assert.rejects(a.run('pull'),/offline/);
  assert.deepEqual(received,[secret]);
  const active=a.lib.active;
  a.service.update('create',{...a.lib.state(),name:'新建团队'});
  assert.equal((await a.run('get')).bound,false);
  await assert.rejects(a.run('save',params),/其他团队/);
  a.service.update('select',{...a.lib.state(),id:active});
  assert.equal((await a.run('save',{...params,username:'another'})).hasToken,false);
  await a.run('save',{...params,accessToken:secret});
  assert.equal((await a.run('unbind')).bound,false);
  assert.deepEqual(fs.readdirSync(path.join(a.profile,'team-credentials')),[]);
  await a.run('save',{...params,accessToken:secret});
  a.service.update('delete',{...a.lib.state(),name:'示例团队'});
  assert.deepEqual(fs.readdirSync(path.join(a.profile,'team-credentials')),[]);
  assert.equal(a.lib.db.prepare('SELECT count(*) AS n FROM team_sync').get().n,0);
});

test('switching teams cancels an in-flight pull and cannot reuse its review',async t=>{
  const {device}=fixture(t);
  let signal,finish,closed=0;
  const a=device(undefined,{openRemote:(_,s)=>{
    signal=s;return new Promise(resolve=>{finish=resolve});
  }});
  await a.bind();
  const pending=a.run('pull');
  a.service.update('create',{...a.lib.state(),name:'另一个团队'});
  assert.ok(signal.aborted);
  finish({close:async()=>{closed++}});
  await assert.rejects(pending,/取消|切换/);
  assert.equal(closed,1);
  assert.equal((await a.run('get')).bound,false);
  await assert.rejects(a.run('apply',{planId:'stale'}),/失效/);
});

test('testing an unsaved proxy is read-only and never reuses a token on another host or account',async t=>{
  const {device}=fixture(t),calls=[],resolvers=[];
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>Buffer.from(b).reverse().toString()};
  const a=device(undefined,{safeStorage,resolveProxy:async url=>{resolvers.push(url);return 'PROXY localhost:7890'},
    probeRemote:async params=>{calls.push(params);return {branchExists:true}},
    openRemote:async params=>{calls.push(params);throw Error('test stopped after inspecting options')}});
  const params={url:'https://example.invalid/team.git',branch:'main',username:'alice'};
  assert.deepEqual(await a.run('test',params),{branchExists:true,via:'proxy'});
  assert.equal((await a.run('get')).bound,false);
  await a.run('save',{...params,accessToken:'old'});
  const before=binding(a.lib);
  assert.equal((await a.run('get')).proxyMode,'system');
  const custom={...params,proxyMode:'manual',proxyUrl:'localhost:8080'};
  await a.run('test',custom);
  assert.deepEqual(calls.at(-1),{...params,proxy:'http://localhost:8080',token:'old'});
  assert.deepEqual(await a.run('test',{...params,proxyMode:'direct',accessToken:'draft'}),{branchExists:true,via:'direct'});
  assert.equal(calls.at(-1).token,'draft');
  assert.equal(calls.at(-1).proxy,'');
  for(const changes of [{clearToken:true},{username:'different'},{url:'https://other.invalid/team.git'}]){
    await a.run('test',{...custom,...changes});
    assert.equal(calls.at(-1).token,'');
  }
  await assert.rejects(a.run('test',{...custom,proxyUrl:'http://user:password@host:8080'}),/代理/);
  assert.deepEqual(binding(a.lib),before);
  assert.deepEqual(resolvers,[params.url]);
  const config=await a.run('save',custom);
  assert.equal(config.proxyUrl,'http://localhost:8080');
  assert.equal(config.hasToken,true);
  await assert.rejects(a.run('pull'),/test stopped/);
  assert.deepEqual(calls.at(-1),{...params,proxy:'http://localhost:8080',token:'old'});
  await a.run('save',params);
  await assert.rejects(a.run('pull'),/test stopped/);
  assert.deepEqual(calls.at(-1),{...params,proxy:'http://localhost:7890',token:'old'});
});

test('legacy HTTPS bindings follow the system without losing the common baseline on proxy edits',async t=>{
  let file=null;
  const {device}=fixture(t);
  const a=device(undefined,{openRemote:async()=>({
    head:'',read:async()=>file,close:async()=>{},assertCurrent:async()=>{},
    push:async files=>{file=files.get(manifest);return '1'.repeat(40)}
  })});
  const params={url:'https://example.invalid/team.git',branch:'main'};
  await a.run('save',params);await a.sync();
  a.lib.db.prepare("UPDATE team_sync SET settings=json_remove(settings,'$.proxyMode','$.proxyUrl') WHERE team=?").run(a.lib.active);
  const legacy=binding(a.lib);
  assert.equal((await a.run('get')).proxyMode,'system');
  await a.run('save',{...params,proxyMode:'manual',proxyUrl:'http://localhost:8888'});
  const next=binding(a.lib);
  for(const field of ['teamId','baseline','lastSync','head','pending'])assert.deepEqual(next[field],legacy[field]);
  const plan=await a.run('pull');
  assert.equal(plan.joining,false);assert.deepEqual(plan.changes,[]);
  await a.run('cancel',plan);
  assert.doesNotMatch(file.toString(),/proxyMode|proxyUrl|localhost:8888/);
});

test('rejects a replacement team, corrupt metadata and invalid references before accepting a plan',async t=>{
  const {device}=fixture(t);
  let file=null;
  const a=device(undefined,{openRemote:async()=>({
    head:'',read:async()=>file,close:async()=>{},assertCurrent:async()=>{},
    push:async files=>{file=files.get(manifest);return 'a'.repeat(40)}
  })});
  await a.bind();await a.sync();
  const original=JSON.parse(file.toString()),before=a.lib.state(),cfg=await a.run('get');
  file=Buffer.from(JSON.stringify({...original,teamId:'another-team'}));
  await assert.rejects(a.run('pull'),/团队标识/);
  file=Buffer.from('broken JSON');
  await assert.rejects(a.run('pull'),/团队清单/);
  original.team.archive.entries.push({id:'item',name:'已失效的引用',body:'正文',files:[],members:['not-a-member']});
  file=Buffer.from(JSON.stringify(original));
  await assert.rejects(a.run('pull'),/引用/);
  assert.deepEqual(a.lib.state(),before);
  assert.deepEqual(await a.run('get'),cfg);
});
