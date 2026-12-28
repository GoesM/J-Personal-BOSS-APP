'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {checkCheckout,notesFor,assetsFor,github,publish}=require('../scripts/release.cjs');
const repo='GoesM/J-Personal-BOSS-APP',base='repos/'+repo,sha='a'.repeat(40);
const version='1.4.4',tag='v'+version;
const changelog='# 更新记录\r\n\r\n## '+version+' · 三端发布\r\n\r\n- 新增 Android 和 Linux。\r\n\r\n## 1.4.3 · 旧版\r\n\r\n忽略';
const notes=notesFor(changelog,version);
const names=['win-x64.zip','android.apk','linux-x64.tar.gz'].map(ext=>'J-Personal-BOSS-APP-'+version+'-'+ext);
const plan={...notes,sha,assets:[...names,'SHA256SUMS.txt'].map((name,i)=>({
  name,file:'release/'+name,size:i+1,digest:'sha256:'+String(i).repeat(64)
}))};

test('发布前要求单一正确 origin、main 和干净工作树，不接受错误版本或空说明',()=>{
  const calls={
    'remote get-url --all origin':'https://github.com/'+repo+'.git',
    'remote get-url --push --all origin':'git@github.com:'+repo+'.git',
    'symbolic-ref --quiet --short HEAD':'main',
    'status --porcelain=v1 --untracked-files=all':'',
    'rev-parse --verify HEAD':sha
  };
  const local=()=>checkCheckout((...args)=>{
    const key=args.join(' ');
    assert.ok(Object.hasOwn(calls,key),'发布流程不得调用任何 git 写操作');
    return calls[key];
  });
  assert.equal(local(),sha);
  for(const [name,bad] of [
    ['remote get-url --all origin','https://github.com/'+repo+'-other.git'],
    ['remote get-url --push --all origin',calls['remote get-url --push --all origin']+'\nhttps://example.invalid/team'],
    ['symbolic-ref --quiet --short HEAD','topic'],['status --porcelain=v1 --untracked-files=all',' M src/index.html']
  ]){
    const old=calls[name];calls[name]=bad;
    assert.throws(local);
    calls[name]=old;
  }
  assert.deepEqual(notes,{tag,title:'J人-团队APP v1.4.4 · 三端发布',body:'- 新增 Android 和 Linux。'});
  assert.throws(()=>notesFor(changelog,'1.4.3'));
  assert.throws(()=>notesFor(changelog,'1.4.4-rc1'));
  assert.throws(()=>notesFor(changelog+changelog,version));
  assert.throws(()=>notesFor('## 1.4.4 · 测试\n\n',version));
});

test('只接受当前版本三包，校验清单也作为第四个发布附件',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'boss-publish-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const lines=names.map(name=>{
    fs.writeFileSync(path.join(dir,name),name);
    return createHash('sha256').update(name).digest('hex')+'  '+name;
  });
  function verify(entries){
    fs.writeFileSync(path.join(dir,'SHA256SUMS.txt'),entries.join('\r\n')+'\r\n');
    return assetsFor(dir,version);
  }
  const result=verify(lines);
  assert.deepEqual(result.map(a=>a.name).sort(),plan.assets.map(a=>a.name).sort());
  assert.ok(result.every(a=>a.digest.startsWith('sha256:')&&a.size>0));
  for(const bad of [lines.slice(1),[...lines,lines[0]],lines.map(s=>s.replace('1.4.4','1.4.2')),
    lines.map(s=>s.replace('  ','  ../'))])assert.throws(()=>verify(bad));
  fs.appendFileSync(path.join(dir,names[0]),'changed');
  assert.throws(()=>verify(lines),/SHA-256/);
});

// This is the sole HTTP substitute. Even the CLI argument builder receives a
// fake runner; no test connects to a provider or invokes gh.
function fixture(){
  const state={writes:[],main:sha,ref:null,release:null,others:[],viewer:12};
  const writes=state.writes;
  const endpoint=base+'/releases/42';
  const listing=base+'/releases?per_page=100';
  const upload='https://uploads.github.com/'+endpoint+'/assets?name=';
  const run=(command,args,input)=>{
    assert.equal(command,'gh');
    assert.equal(args[0],'api');
    assert.equal(args[args.indexOf('--hostname')+1],'github.com');
    const path=args[1],method=args[args.indexOf('--method')+1];
    if(method==='GET'){
      switch(path){
        case base:return JSON.stringify({full_name:repo,permissions:{push:true}});
        case 'user':return JSON.stringify({id:state.viewer});
        case base+'/git/ref/heads/main':return JSON.stringify({ref:'refs/heads/main',object:{type:'commit',sha:state.main}});
        case base+'/git/matching-refs/tags/'+tag:return JSON.stringify(state.ref?[state.ref]:[]);
        case listing:
          assert.ok(args.includes('--paginate')&&args.includes('--slurp'));
          return JSON.stringify([state.others,state.release?[state.release]:[]]);
        case endpoint:return JSON.stringify(state.release);
        case base+'/releases/latest':
          assert.equal(state.release.draft,false);
          return JSON.stringify(state.release);
        default:assert.fail('Unexpected read '+path);
      }
    }
    if(method==='POST'&&path.startsWith(upload)){
      assert.ok(state.release.draft);
      assert.equal(input,undefined);
      assert.ok(args.includes('Content-Type: application/octet-stream'));
      const file=plan.assets.find(item=>item.name===path.slice(upload.length));
      assert.equal(args[args.indexOf('--input')+1],file.file);
      assert.ok(!state.release.assets.some(a=>a.name===file.name));
      writes.push(file.name);
      const item={...file,uploader:{id:state.viewer},state:'uploaded'};
      state.release.assets.push(item);
      if(state.disconnect===file.name)throw Error('interrupted');
      if(state.corrupt===file.name)item.digest='wrong';
      return JSON.stringify(item);
    }
    assert.equal(args[args.indexOf('--input')+1],'-');
    const value=JSON.parse(input);
    if(method==='POST'&&path===base+'/releases'){
      assert.equal(state.release,null);
      assert.deepEqual(value,{tag_name:tag,name:notes.title,target_commitish:sha,body:notes.body,draft:true,prerelease:false});
      writes.push('draft');
      state.release={...value,id:42,author:{id:state.viewer},assets:[]};
      return JSON.stringify(state.release);
    }
    if(method==='POST'&&path===base+'/git/refs'){
      assert.equal(state.release.assets.length,4);
      assert.equal(state.ref,null);
      assert.deepEqual(value,{ref:'refs/tags/'+tag,sha});
      writes.push('tag');
      state.ref={ref:value.ref,object:{type:'commit',sha}};
      return JSON.stringify(state.ref);
    }
    if(method==='PATCH'&&path===endpoint){
      assert.equal(state.release.assets.length,4);
      assert.equal(state.ref.object.sha,sha);
      assert.deepEqual(value,{draft:false,make_latest:'true'});
      writes.push('publish');
      state.release.draft=false;
      return JSON.stringify(state.release);
    }
    assert.fail('Unexpected mutation '+method+' '+path);
  };
  state.publish=()=>publish(plan,github(run),()=>state.recheck?.());
  return state;
}

test('同一草稿先上传四个附件再创建标签和发布，重复调用只核对',()=>{
  const f=fixture();
  const destination='https://github.com/'+repo+'/releases/tag/'+tag;
  assert.equal(f.publish(),destination);
  assert.equal(f.publish(),destination);
  assert.deepEqual(f.writes,['draft',...plan.assets.map(item=>item.name),'tag','publish']);
});

test('上传确认中断后续传，已匹配的附件不重传',()=>{
  const f=fixture();
  f.disconnect=plan.assets[1].name;
  assert.throws(f.publish,/interrupted/);
  assert.equal(f.release.draft,true);
  assert.equal(f.ref,null);
  f.publish();
  assert.deepEqual(f.writes,['draft',...plan.assets.map(item=>item.name),'tag','publish']);
});

test('拒绝其他账号、错误目标、已经存在的标签和过期版本，不覆盖同名附件',()=>{
  for(const mutate of [
    f=>{f.main='b'.repeat(40)},
    f=>{f.ref={ref:'refs/tags/'+tag,object:{type:'commit',sha}}},
    f=>{f.others=[{tag_name:'v1.5.0',draft:false,prerelease:false}]}
  ]){
    const f=fixture();mutate(f);assert.throws(f.publish);assert.deepEqual(f.writes,[]);
  }
  for(const mutate of [
    f=>{f.viewer++},
    f=>{f.release.target_commitish='b'.repeat(40)},
    f=>{f.release.body='different notes'},
    f=>{f.release.assets[0].digest='wrong'},
    f=>{f.release.assets[0].uploader.id++},
    f=>{f.release.assets[0].state='starter'},
    f=>{f.release.assets[0].name='unknown.zip'},
    f=>{f.ref={ref:'refs/tags/'+tag,object:{type:'commit',sha:'c'.repeat(40)}}},
    f=>{f.others=[{...f.release,id:43}]}
  ]){
    const f=fixture();
    f.disconnect=plan.assets[0].name;
    assert.throws(f.publish,/interrupted/);
    mutate(f);
    assert.throws(f.publish);
    assert.deepEqual(f.writes,['draft',plan.assets[0].name]);
    assert.equal(f.release.draft,true);
  }
});

test('附件校验失败或主分支在传输中变化，均停止在草稿',()=>{
  const f=fixture();
  f.corrupt=plan.assets[1].name;
  assert.throws(f.publish,/校验值/);
  assert.equal(f.ref,null);
  assert.equal(f.release.draft,true);
  const moved=fixture();
  moved.recheck=()=>{moved.main='c'.repeat(40)};
  assert.throws(moved.publish,/main/);
  assert.equal(moved.ref,null);
  assert.equal(moved.release.draft,true);
});
