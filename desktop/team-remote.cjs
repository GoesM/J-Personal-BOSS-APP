'use strict';
const path=require('node:path');
const managedPath=/^\.boss-team\/(team\.json|files\/[a-f0-9]{64})$/;
const unsafeText=/[\x00-\x1f\x7f]/;
// Only application-authored messages are safe to persist. Do not mark errors
// from the OS, the network, or an attachment callback as safe by default.
function syncError(message){
  return Object.assign(new Error(message),{safeSync:true});
}

function normalizeRemote({url,branch,username}={}){
  if(typeof url!=='string'||unsafeText.test(url)||url.length>2048)throw syncError('请填写有效的仓库地址。');
  url=url.trim();
  if(/^https:\/\//i.test(url)){
    let parsed;
    try{parsed=new URL(url)}catch{}
    if(!parsed||!/^https:\/\/[^/@\\?#\s]+(\/|$)/i.test(url)||parsed.username||parsed.password||
       /[?#\\\s]|%0[ad]|%00/i.test(url)||parsed.pathname==='/'){
      throw syncError('请使用完整的 HTTPS 仓库地址，用户名和令牌请分别填写，请勿在地址中包含凭据或参数。');
    }
    url=parsed.href;
  }else{
    if(typeof process==='undefined'||process.platform==='android')throw syncError('手机端请填写 HTTPS 仓库地址。');
    const local=process.platform==='win32'?/^[a-z]:[\\/]/i.test(url):path.isAbsolute(url)&&!url.startsWith('//');
    if(!local)throw syncError('仅支持 HTTPS 仓库地址或本地裸仓库的绝对路径。');
    url=path.normalize(url);
  }
  branch=branch??'';
  username=username??'';
  if(typeof branch!=='string'||unsafeText.test(branch))throw syncError('分支名称无效。');
  branch=branch.trim()||'boss-team';
  if(branch.length>200||branch.startsWith('-')||branch==='@'||branch==='HEAD'||branch.includes('..')||
     /[\s~^:?*\[\\]|@\{/.test(branch)||branch.split('/').some(part=>!part||part.startsWith('.')||/(\.|\.lock)$/i.test(part))){
    throw syncError('分支名称无效，请使用例如 boss-team 或 team/main 的名称。');
  }
  if(typeof username!=='string'||username.length>256||unsafeText.test(username)||username.includes(':'))throw syncError('Git 用户名无效。');
  return {url,branch,username:username.trim()};
}

function checkPath(file){
  if(typeof file!=='string'||!managedPath.test(file))throw syncError('同步文件路径无效。');
}

function transportUrl(url){
  // Keep the persisted address unchanged: it also identifies the stored token.
  const github=/^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)\/?$/i.exec(url);
  return github&&!/\.git$/i.test(github[1])?github[1]+'.git':url;
}

module.exports={syncError,normalizeRemote,checkPath,transportUrl,managedPath,unsafeText};
