'use strict';
const fs=require('node:fs');
const path=require('node:path');

const repo='GoesM/J-Personal-BOSS-APP';
const day=24*60*60*1000;
// Early releases used v1.1. Only accept stable, numeric release tags.
function versionParts(tag){
  if(typeof tag!=='string'||!/^v?\d{1,9}\.\d{1,9}(?:\.\d{1,9})?$/.test(tag))return null;
  const [major,minor,patch=0]=tag.replace(/^v/,'').split('.').map(Number);
  return [major,minor,patch];
}
function isNewer(tag,current){
  const remote=versionParts(tag),local=versionParts(current);
  if(!remote||!local)return false;
  const i=remote.findIndex((value,index)=>value!==local[index]);
  return i!==-1&&remote[i]>local[i];
}

async function fetchTag(fetch,timeoutMs){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),timeoutMs);
  let response,release;
  try{
    response=await fetch('https://api.github.com/repos/'+repo+'/releases/latest',{
      headers:{Accept:'application/vnd.github+json','User-Agent':'J-Personal-BOSS-APP'},
      credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal
    });
    if(response.ok)release=await response.json();
  }catch{
    throw Error(controller.signal.aborted?'检查更新超时，请稍后重试。':'暂时无法连接 GitHub，请检查网络后重试。');
  }finally{clearTimeout(timeout)}
  if(response.status===403||response.status===429)throw Error('GitHub 暂时限制了请求，请稍后重试。');
  if(!response.ok||release?.draft||release?.prerelease||!versionParts(release?.tag_name))
    throw Error('暂时无法获取正式版信息，请稍后重试。');
  return release.tag_name;
}

function createAppUpdates({profile,current,fetch,openExternal,now=Date.now,timeoutMs=10000}){
  const file=path.join(profile,'app-updates.json');
  let cache={},pending;
  try{
    const saved=JSON.parse(fs.readFileSync(file,'utf8'));
    if(versionParts(saved?.tag))cache=saved;
  }catch{/* A missing or damaged cache just requires a fresh check. */}
  const recent=time=>Number.isFinite(time)&&time<=now()&&now()-time<day;
  function save(){
    try{fs.writeFileSync(file,JSON.stringify(cache),{mode:0o600})}
    catch{/* Keep the in-memory result if the profile is read-only. */}
  }
  return async function updates(op){
    if(op==='open'){
      if(!isNewer(cache.tag,current))throw Error('请先检查更新。');
      try{await openExternal('https://github.com/'+repo+'/releases/tag/'+cache.tag)}
      catch{throw Error('无法打开浏览器，请稍后重试。')}
      return null;
    }
    if(op!=='auto'&&op!=='check'&&op!=='later')throw Error('不支持的更新操作。');
    if(op==='check'||(op==='auto'&&!recent(cache.checkedAt))){
      // Coalesce overlapping startup and manual checks, including failures.
      pending??=fetchTag(fetch,timeoutMs).then(tag=>{
        cache={tag,checkedAt:now(),remindedAt:tag===cache.tag?cache.remindedAt:undefined};
        save();
      }).finally(()=>{pending=null});
      await pending;
    }
    const available=isNewer(cache.tag,current);
    const remind=available&&op!=='later'&&!recent(cache.remindedAt);
    if(available&&(remind||op==='later')){
      cache.remindedAt=now();
      save();
    }
    return {current,latest:cache.tag?.replace(/^v/,'')||'',available,remind};
  };
}

module.exports={createAppUpdates,isNewer};
