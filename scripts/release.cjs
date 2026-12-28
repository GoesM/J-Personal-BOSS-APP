'use strict';
// Explicit post-approval invocation only. Never commit, push, force a tag,
// replace an asset, or publish an incomplete set of platform packages.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const {productName}=require('../package.json');
const repo='GoesM/J-Personal-BOSS-APP';
const repository='repos/'+repo;
const checksums='SHA256SUMS.txt';
const semver=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const requireThat=(condition,message)=>{if(!condition)throw Error(message)};
const normalize=text=>text.replace(/\r\n/g,'\n').trim();

function run(command,args,input){
  const result=spawnSync(command,args,{
    cwd:root,windowsHide:true,encoding:'utf8',input,maxBuffer:16*1024*1024,
    env:{...process.env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'}
  });
  if(result.error||result.status!==0){
    // Never echo process arguments, remotes or authentication headers.
    const status=/\(HTTP (\d{3})\)/.exec(result.stderr||'')?.[1];
    throw Error(command==='gh'?'GitHub 请求失败'+(status?'（HTTP '+status+'）':'')+'。请检查权限和连接，核对草稿后重试。':
      command==='git'?'无法核对本地 Git 仓库。':'三端发行包验证失败。请运行 npm run release:verify 查看详情。');
  }
  return result.stdout.trim();
}

function checkCheckout(git){
  const urls=['https://github.com/'+repo,'git@github.com:'+repo,'ssh://git@github.com/'+repo];
  for(const opt of [[],['--push']]){
    const url=git('remote','get-url',...opt,'--all','origin');
    requireThat(urls.includes(url.replace(/\.git$/,'')),'origin 必须且只能指向 '+repo+'。');
  }
  requireThat(git('symbolic-ref','--quiet','--short','HEAD')==='main','请在 main 分支发布。');
  requireThat(!git('status','--porcelain=v1','--untracked-files=all'),'工作树不干净，请先核对本地改动。');
  const sha=git('rev-parse','--verify','HEAD');
  requireThat(/^[0-9a-f]{40}$/.test(sha),'本地提交标识无效。');
  return sha;
}

function notesFor(text,version){
  requireThat(semver.test(version),'无效的应用版本号。');
  const sections=normalize(text).split(/^## /m).slice(1);
  const prefix=version+' · ';
  requireThat(sections[0]?.startsWith(prefix)&&sections.filter(s=>s.startsWith(prefix)).length===1,
    '更新记录首段应是当前版本，且版本标题只能出现一次。');
  const [heading,...lines]=sections[0].split('\n');
  const subject=heading.slice(prefix.length).trim(),body=lines.join('\n').trim();
  requireThat(subject&&body,'缺少版本标题或发行说明。');
  return {tag:'v'+version,title:productName+' v'+version+' · '+subject,body};
}

function digestFile(file){
  const stat=fs.lstatSync(file);
  requireThat(stat.isFile()&&stat.size>0,'发行附件必须是非空常规文件。');
  const hash=createHash('sha256'),buf=Buffer.allocUnsafe(1024*1024);
  const fd=fs.openSync(file,'r');
  try{
    let n;
    while((n=fs.readSync(fd,buf,0,buf.length,null)))hash.update(buf.subarray(0,n));
  }finally{fs.closeSync(fd)}
  return {file,name:path.basename(file),size:stat.size,digest:'sha256:'+hash.digest('hex')};
}

function assetsFor(dir,version){
  requireThat(semver.test(version)&&fs.lstatSync(dir).isDirectory(),'发行目录或版本无效。');
  const names=['win-x64.zip','linux-x64.tar.gz','android.apk'].map(ext=>'J-Personal-BOSS-APP-'+version+'-'+ext);
  const manifest=path.join(dir,checksums);
  const summary=digestFile(manifest);
  requireThat(summary.size<4096,'校验清单格式错误。');
  const lines=fs.readFileSync(manifest,'utf8').replace(/^\uFEFF/,'').replace(/\r?\n$/,'').split(/\r?\n/);
  const expected=new Map();
  for(const line of lines){
    const entry=/^([a-f0-9]{64}) [ *]([a-z0-9.-]+)$/i.exec(line);
    requireThat(entry&&names.includes(entry[2])&&!expected.has(entry[2]),'校验清单文件名无效、重复或版本不符。');
    expected.set(entry[2],'sha256:'+entry[1].toLowerCase());
  }
  requireThat(expected.size===3,'校验清单必须包含 Windows、Linux、Android 三包。');
  const files=names.map(name=>{
    const asset=digestFile(path.join(dir,name));
    requireThat(asset.digest===expected.get(name),'SHA-256 校验不一致，已停止发布 '+name+'。');
    return asset;
  });
  return [...files,summary];
}

function checkRelease(release,plan,viewer,id){
  requireThat(Number.isSafeInteger(release?.id)&&release.id>0&&(!id||id===release.id)&&
    release.author?.id===viewer&&release.tag_name===plan.tag&&release.target_commitish===plan.sha&&
    release.name===plan.title&&release.prerelease===false&&typeof release.draft==='boolean'&&
    typeof release.body==='string'&&normalize(release.body)===plan.body,
    '同名发行版的作者、提交或说明不匹配，拒绝接管。');
  const remaining=new Map(plan.assets.map(asset=>[asset.name,asset]));
  for(const remote of release.assets){
    const local=remaining.get(remote.name);
    requireThat(local&&remote.uploader?.id===viewer&&remote.state==='uploaded'&&
      remote.size===local.size&&remote.digest===local.digest,
      '已存在未知、不完整或校验值不同的附件，已停止发布。请核对草稿。');
    remaining.delete(remote.name);
  }
  return remaining;
}

function isNewer(other,current){
  if(!other?.startsWith('v')||!semver.test(other.slice(1)))return false;
  const a=other.slice(1).split('.').map(Number),b=current.slice(1).split('.').map(Number);
  for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];
  return false;
}

function github(exec){
  return function api(endpoint,method='GET',payload){
    const upload=endpoint.startsWith('https://uploads.github.com/');
    const args=['api',endpoint,'--hostname','github.com','--method',method];
    if(endpoint===repository+'/releases?per_page=100')args.push('--paginate','--slurp');
    if(upload)args.push('--header','Content-Type: application/octet-stream','--input',payload.file);
    else if(payload)args.push('--input','-');
    const response=JSON.parse(exec('gh',args,!upload&&payload?JSON.stringify(payload):undefined));
    return args.includes('--slurp')?response.flat():response;
  };
}

function publish(plan,api,recheck){
  const info=api(repository),viewer=api('user').id;
  requireThat(info.full_name===repo&&info.permissions?.push===true&&Number.isSafeInteger(viewer)&&viewer>0,
    'GitHub 登录账号或目标仓库权限不匹配。');
  const tagRef='refs/tags/'+plan.tag;
  function verifyRefs(){
    const head=api(repository+'/git/ref/heads/main');
    requireThat(head.ref==='refs/heads/main'&&head.object?.type==='commit'&&head.object.sha===plan.sha,
      'GitHub main 与本地提交不一致。请先核对已推送的版本。');
    const tags=api(repository+'/git/matching-refs/tags/'+plan.tag).filter(t=>t.ref===tagRef);
    requireThat(tags.length===0||(tags.length===1&&tags[0].object?.type==='commit'&&tags[0].object.sha===plan.sha),
      '同名 Git 标签未指向当前提交。');
    return tags.length===1;
  }
  function findRelease(){
    const listed=api(repository+'/releases?per_page=100');
    requireThat(!listed.some(r=>!r.draft&&!r.prerelease&&isNewer(r.tag_name,plan.tag)),
      '已存在更高的正式版本，请检查版本号。');
    const matches=listed.filter(r=>r.tag_name===plan.tag);
    requireThat(matches.length<=1,'发现多个同名版本，请先核对草稿。');
    return matches[0];
  }
  const hasTag=verifyRefs();
  let release=findRelease();
  if(!release){
    requireThat(!hasTag,'同名标签已有其他用途，不会自动复用。');
    release=api(repository+'/releases','POST',{
      tag_name:plan.tag,target_commitish:plan.sha,name:plan.title,body:plan.body,draft:true,prerelease:false
    });
  }
  const id=release.id;
  checkRelease(release,plan,viewer);
  const endpoint=repository+'/releases/'+id;
  function refresh(){
    release=api(endpoint);
    return checkRelease(release,plan,viewer,id);
  }

  // Resume only exact content, addressed by the verified draft's numeric id.
  // A failed request is never retried blindly. Re-running starts by inspecting GitHub.
  if(release.draft){
    for(const asset of plan.assets){
      const missing=refresh();
      requireThat(release.draft,'草稿状态已改变，请重新核对发行版。');
      if(!missing.has(asset.name))continue;
      const uploaded=api('https://uploads.github.com/'+endpoint+'/assets?name='+encodeURIComponent(asset.name),'POST',asset);
      requireThat(uploaded.name===asset.name&&uploaded.state==='uploaded'&&uploaded.uploader?.id===viewer&&
        uploaded.digest===asset.digest&&uploaded.size===asset.size,'GitHub 返回的附件校验值或上传状态有误，已保留草稿。');
    }
    requireThat(refresh().size===0&&release.draft,'附件尚未齐全或草稿状态已改变。');
    recheck();
    requireThat(findRelease()?.id===id,'草稿发生变化，已停止。');
    if(!verifyRefs()){
      // Draft creation does not necessarily materialize the tag. Create it
      // only after all four assets pass verification, never update a ref.
      api(repository+'/git/refs','POST',{ref:tagRef,sha:plan.sha});
    }
    requireThat(verifyRefs()&&refresh().size===0&&release.draft,'发布前核对失败，请检查草稿和标签。');
    api(endpoint,'PATCH',{draft:false,make_latest:'true'});
  }
  requireThat(verifyRefs()&&refresh().size===0&&!release.draft&&api(repository+'/releases/latest').id===id,
    '未能确认最新正式版、标签与附件，请先核对 GitHub 状态。');
  return 'https://github.com/'+repo+'/releases/tag/'+plan.tag;
}

function main(){
  const git=(...args)=>run('git',args);
  const sha=checkCheckout(git);
  const {version}=require('../package.json');
  const notes=notesFor(fs.readFileSync(path.join(root,'docs/CHANGELOG.md'),'utf8'),version);
  run(process.execPath,['scripts/package-all.cjs','--verify']);
  const assets=assetsFor(path.join(root,'release'),version);
  const recheck=()=>requireThat(checkCheckout(git)===sha,'构建期间本地提交发生变化。');
  recheck();
  console.log(publish({...notes,sha,assets},github(run),recheck));
}
if(require.main===module){
  try{
    requireThat(process.argv.length===2,'仅在获得发布确认后执行 npm run release:publish，不接受额外参数。');
    main();
  }catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={checkCheckout,notesFor,assetsFor,github,publish};
