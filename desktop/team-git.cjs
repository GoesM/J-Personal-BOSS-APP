'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const childProcess=require('node:child_process');

const oidPattern=/^[a-f0-9]{40}$/;
const managedPath=/^\.boss-team\/(team\.json|files\/[a-f0-9]{64})$/;
const unsafeText=/[\x00-\x1f\x7f]/;
const changed='远程分支已更新。请重新同步，查看最新改动后再确认。';
const cancelled='已取消远程同步。';
const tooLarge='远程文件超出大小限制。';
const MiB=1024*1024;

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

// Never pass Git stderr through IPC. A server can echo credentials or unrelated repository data.
function gitError(stderr,proxied,pushing){
  // Match protocol status lines, not object counts, transfer rates or filenames.
  const status=Number(/(?:\bHTTP(?: code|\/[\d.]+)?|returned error|response|status(?: code)?)[\s:]+(\d{3})\b/i.exec(stderr)?.[1]);
  if(status===407||/proxy authentication required/i.test(stderr))return syncError('代理服务器要求认证，请使用无需认证的代理或切换为直连。');
  if(status===413||/request entity too large|payload too large|request body too large/i.test(stderr)){
    return syncError('上传内容过大（HTTP 413）。请检查仓库服务或代理的单次上传限制。');
  }
  if(/GH001|large files detected|exceeds .*file size limit|pack exceeds maximum allowed size/i.test(stderr)){
    return syncError('仓库拒绝了过大的文件或提交包，请检查托管服务的文件和推送大小限制。');
  }
  if(status>=500&&status<600)return syncError('仓库服务或网关返回 HTTP '+status+'。请检查服务状态和代理连接，稍后重新同步。');
  if(status===429)return syncError('仓库服务当前限制请求频率（HTTP 429），请稍后重新同步。');
  if(/could not resolve proxy|connect tunnel failed|proxy connect|via proxy|socks[45]|proxy handshake/i.test(stderr)){
    return syncError('无法通过代理连接仓库，请检查代理服务、协议和端口。');
  }
  if([301,302,303,307,308].includes(status)||/redirect|unable to update url base/i.test(stderr)){
    return syncError('仓库地址发生重定向。请填写最终的 HTTPS 克隆地址，通常以 .git 结尾。');
  }
  if(status===404||/repository .*not found|repository not found|not valid: is this a git repository/i.test(stderr)){
    return syncError('仓库不存在或无读取权限，请检查 HTTPS 克隆地址、仓库名称及令牌权限。');
  }
  if(/GH006|GH013|repository rule|protected branch/i.test(stderr))return syncError('远程分支的保护规则阻止了直接推送，请检查分支规则或使用可直接写入的分支。');
  if(/write access .*not granted|permission to .* denied|not allowed to push/i.test(stderr)||(pushing&&status===403)){
    return syncError('仓库拒绝写入，请确认账号可推送且令牌具有该仓库的内容读写权限（Contents: Read and write）。');
  }
  if([401,403].includes(status)||/authentication failed|access denied|could not read username|could not read password|permission denied/i.test(stderr)){
    return syncError('仓库认证失败或权限不足，请检查用户名、令牌和仓库读写权限。');
  }
  if(/non-fast-forward|fetch first|cannot lock ref|stale info|remote ref does not exist|couldn['’]t find remote ref/i.test(stderr))return syncError(changed);
  if(/remote rejected|pre-receive hook declined|protected branch/i.test(stderr))return syncError('仓库拒绝了推送，请检查分支保护规则、写入权限和文件大小限制。');
  if(/certificate|cert_[et]|sec_e_untrusted_root|ssl ca cert/i.test(stderr))return syncError('仓库 HTTPS 证书校验失败，请检查服务器证书。');
  if(status===411||/length required|chunked encoding/i.test(stderr))return syncError('仓库服务或代理不接受分块上传，请检查网关的上传设置或更换连接方式。');
  if(/RPC failed|unexpected disconnect|remote end hung up|connection (?:was )?reset|curl (?:18|28|52|55|56|92)\b|send failure|early EOF|broken pipe/i.test(stderr)){
    return syncError((pushing?'推送中断':'传输中断')+'（Git RPC）。'+(proxied?'请检查代理的上传限制和网络连接。':'请检查网络连接和仓库服务。'));
  }
  if(/could not resolve host|failed to connect|couldn.t connect|connection (timed out|reset|refused|closed)|timeout|timed out|unreachable|recv failure|ssl|schannel|TLS|empty reply/i.test(stderr)){
    return syncError(proxied?'通过代理连接仓库失败，请检查代理服务、地址、端口和网络。':'网络连接失败，请检查网络和仓库地址，或在远程同步中设置代理。');
  }
  return syncError('Git 操作失败，请检查网络、仓库地址、分支及访问权限。');
}

function runGit(cwd,env,signal,args,{input,limit=MiB,timeout=180000,proxied=false,onWrite}={}){
  if(signal?.aborted)throw syncError(cancelled);
  return new Promise((resolve,reject)=>{
    let child;
    try{child=childProcess.spawn('git',args,{cwd,env,windowsHide:true,stdio:'pipe'})}
    catch{reject(syncError('无法启动 Git。'));return}
    let size=0,stderr='',error;
    const output=[];
    function stop(message){
      error??=syncError(message);
      child.kill();
      // A remote helper can inherit the pipes and outlive git.exe on timeout.
      child.stdout.destroy();
      child.stderr.destroy();
      child.stdin.destroy();
    }
    const abort=()=>stop(cancelled);
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(()=>stop(proxied?'通过代理连接仓库超时，请检查代理设置和网络。':'Git 操作超时，请检查网络或代理设置后重试。'),timeout);
    child.on('error',e=>{
      error??=syncError(e.code==='ENOENT'?'未找到 Git，请安装系统 Git 并重启应用。':'无法启动 Git。');
    });
    child.stdout.on('data',chunk=>{
      size+=chunk.length;
      if(size>limit){if(!error)stop(tooLarge)}
      else output.push(chunk);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data',chunk=>{
      // --progress can produce many carriage-return-delimited lines before
      // the actual error. Keep a bounded tail, never forward the raw stream.
      const text=stderr.slice(-160)+chunk;
      stderr=(stderr+chunk).slice(-16384);
      if(onWrite){
        for(const match of text.matchAll(/(?:^|[\r\n])Writing objects:\s*(\d{1,3})%\s*\(\s*(\d+)\s*\/\s*(\d+)\s*\)/g)){
          onWrite(Number(match[2]),Number(match[3]),Number(match[1]));
        }
      }
    });
    child.stdin.on('error',()=>{}); // Git may reject the operation before consuming stdin.
    child.on('close',code=>{
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      if(error)reject(error);
      else if(code!==0)reject(gitError(args[0]==='push'?stderr+'\n'+Buffer.concat(output).toString():stderr,proxied,args[0]==='push'));
      else resolve(Buffer.concat(output,size));
    });
    child.stdin.end(input);
  });
}

function gitEnv(empty,https,auth,proxy,pushBytes){
  // Use a fresh allowlist. In particular, never inherit GIT_DIR, tracing, askpass,
  // proxies, config rewrites or the credentials of the source-code repository.
  const env={};
  for(const key of ['PATH','SystemRoot','ComSpec','TMP','TEMP','TMPDIR','WINDIR','PATHEXT']){
    if(process.env[key])env[key]=process.env[key];
  }
  Object.assign(env,{
    LC_ALL:'C.UTF-8',LANG:'C.UTF-8',LANGUAGE:'C',HOME:empty,USERPROFILE:empty,XDG_CONFIG_HOME:empty,GIT_CONFIG_NOSYSTEM:'1',
    GIT_CONFIG_GLOBAL:path.join(empty,'no-config'),GIT_TERMINAL_PROMPT:'0',GIT_ATTR_NOSYSTEM:'1',
    GIT_TEMPLATE_DIR:empty,GIT_ALLOW_PROTOCOL:https?'https':'file',GIT_NO_REPLACE_OBJECTS:'1',
    GIT_AUTHOR_NAME:'BOSS Team Sync',GIT_AUTHOR_EMAIL:'sync@boss.invalid',
    GIT_COMMITTER_NAME:'BOSS Team Sync',GIT_COMMITTER_EMAIL:'sync@boss.invalid'
  });
  const config={
    'core.hooksPath':empty,'credential.helper':'','credential.interactive':'false',
    'i18n.commitEncoding':'UTF-8','i18n.logOutputEncoding':'UTF-8',
    'http.followRedirects':'false','http.sslVerify':'true','http.lowSpeedLimit':'1',
    'http.lowSpeedTime':'45','gc.auto':'0','maintenance.auto':'false',
    'fetch.fsckObjects':'true','fetch.recurseSubmodules':'false','push.recurseSubmodules':'no'
  };
  if(https&&process.platform==='win32')config['http.sslBackend']='schannel';
  if(https&&proxy!==undefined)config['http.proxy']=proxy;
  if(https&&pushBytes!==undefined){
    // Keep medium-sized uploads in one request for proxies that mishandle
    // chunked bodies. Larger packs can still stream; this is not a size limit.
    config['http.version']='HTTP/1.1';
    if(pushBytes>=MiB)config['http.postBuffer']=String(64*MiB);
  }
  // The header is set only in child process memory, never in argv or a gitconfig.
  if(https&&auth)config['http.extraHeader']='Authorization: Basic '+auth;
  let i=0;
  for(const [key,value] of Object.entries(config)){
    env['GIT_CONFIG_KEY_'+i]=key;
    env['GIT_CONFIG_VALUE_'+i++]=value;
  }
  env.GIT_CONFIG_COUNT=String(i);
  return env;
}

async function requireBare(url,git){
  const config=path.join(url,'config');
  const [head,objects,refs,file]=await Promise.all(['HEAD','objects','refs','config'].map(name=>fs.lstat(path.join(url,name)).catch(()=>null)));
  if(!head?.isFile()||!objects?.isDirectory()||!refs?.isDirectory()||!file?.isFile()||file.size>65536){
    throw syncError('本地地址必须是已创建的 Git 裸仓库。');
  }
  const keys=(await git(['config','--file',config,'--no-includes','--list','--name-only'])).toString().toLowerCase().trim().split('\n');
  if(keys.some(key=>!/^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|symlinks|precomposeunicode)|receive\.denynonfastforwards)$/.test(key))){
    throw syncError('本地裸仓库包含自定义配置，请使用独立的标准裸仓库。');
  }
  if((await git(['config','--file',config,'--no-includes','--bool','core.bare'])).toString().trim()!=='true'){
    throw syncError('本地地址必须是 Git 裸仓库。');
  }
}

async function connect(options,signal,probe){
  const deadline=probe?Date.now()+18000:0;
  const {url:storedUrl,branch,username}=normalizeRemote(options);
  const url=transportUrl(storedUrl);
  const token=options.token??'';
  if(typeof token!=='string'||token.length>8192||unsafeText.test(token))throw syncError('Git 令牌无效。');
  if(signal?.aborted)throw syncError(cancelled);
  const https=url.startsWith('https://');
  const proxy=https?(options.proxy??''):'';
  if(typeof proxy!=='string'||(proxy&&(!/^(https?|socks5h?):\/\/[^/?#@\s\\]+\/?$/i.test(proxy)||unsafeText.test(proxy)))){
    throw syncError('Git 代理地址无效，请检查代理协议、主机和端口。');
  }
  const auth=https&&token?Buffer.from((username||'x-access-token')+':'+token).toString('base64'):'';
  const ref='refs/heads/'+branch;
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'boss-team-'));
  const empty=path.join(temp,'empty'),repo=path.join(temp,'repo.git');
  const env=gitEnv(empty,https);
  const networkEnv=https?gitEnv(empty,https,auth,proxy):env;
  // A partial clone can turn an object lookup into a child "git fetch".
  // Only the explicit network commands below have the proxy and credentials.
  if(https){
    env.GIT_NO_LAZY_FETCH='1';
    env.GIT_ALLOW_PROTOCOL='';
  }
  let closed=false;
  async function close(){
    if(closed)return;
    closed=true;
    await fs.rm(temp,{force:true,recursive:true,maxRetries:4,retryDelay:120});
  }
  function git(args,opts){
    if(closed)throw syncError('同步会话已关闭，请重新同步。');
    const network=https&&['ls-remote','fetch','cat-file','push'].includes(args[0]);
    const timeout=probe?Math.max(1,deadline-Date.now()):opts?.timeout;
    const commandEnv=network&&args[0]==='push'?gitEnv(empty,https,auth,proxy,opts?.bytes??0):network?networkEnv:env;
    return runGit(repo,commandEnv,signal,args,{...opts,timeout,proxied:network&&!!proxy});
  }
  async function remoteHead(timeout){
    if(!https){
      const entries=(await git(['--git-dir='+url,'for-each-ref','--format=%(objectname)%09%(refname)%09%(symref)',ref])).toString();
      const match=entries.split('\n').map(line=>line.split('\t')).find(([,name])=>name===ref);
      if(!match)return '';
      if(!oidPattern.test(match[0])||match[2])throw syncError('本地裸仓库分支不受支持。');
      return match[0];
    }
    const lines=(await git(['ls-remote','--refs','--heads',url,ref],{timeout})).toString().trim();
    if(!lines)return '';
    const [id,name]=lines.split('\t');
    if(!oidPattern.test(id)||name!==ref)throw syncError('无法识别远程分支，请使用标准 Git 仓库。');
    return id;
  }
  async function oid(args,opts){
    const id=(await git(args,opts)).toString().trim();
    if(!oidPattern.test(id))throw syncError('Git 对象标识无效。');
    return id;
  }
  try{
    await Promise.all([fs.mkdir(repo),fs.mkdir(empty)]);
    await git(['init','--bare','--quiet','--initial-branch=boss-team','--object-format=sha1']);
    if(!https){
      await requireBare(url,git);
      // Read/write bare object storage directly. Local file transport would
      // spawn a shell and a second receive-pack with its own hooks/config.
      // Only an explicit push creates objects. The branch update uses CAS.
      env.GIT_OBJECT_DIRECTORY=path.join(url,'objects');
    }
    const head=await remoteHead();
    const lease='--force-with-lease='+ref+':'+head;
    async function checkPush(){
      // A throwaway commit checks receive-pack without sending any objects.
      // Do not use the real workspace index, which might contain team data.
      const tree=await oid(['mktree'],{input:''});
      const dummy=await oid(['commit-tree',tree,'-F','-'],{input:'Check receive-pack access'});
      await git(['push','--dry-run','--no-verify','--porcelain',lease,url,dummy+':'+ref],{timeout:18000});
    }
    if(probe){
      try{
        if(probe==='read')return Boolean(head);
        const result={branchExists:Boolean(head)};
        if(!https)return result;
        try{
          await checkPush();
          return {...result,pushCheck:'ok',pushError:''};
        }catch(error){
          if(signal?.aborted)throw syncError(cancelled);
          return {...result,pushCheck:'failed',pushError:error.safeSync?error.message:'无法检查仓库推送权限。'};
        }
      }finally{await close()}
    }
    if(https&&head){
      // Shallow history and, where supported by the HTTPS server, lazy blobs.
      // The temporary remote contains only the normalized URL, never a token.
      await git(['remote','add','team',url]);
      await git(['fetch','--no-tags','--no-recurse-submodules','--depth=1','--filter=blob:none','team',ref]);
      if(await oid(['rev-parse','--verify','FETCH_HEAD'])!==head)throw syncError(changed);
    }
    const entries=new Map();
    if(head){
      const listing=await git(['ls-tree','-r','-t','-z',head,'--','.boss-team'],{limit:16*1024*1024});
      for(const record of listing.toString().split('\0')){
        if(!record)continue;
        const i=record.indexOf('\t'),name=record.slice(i+1);
        const [mode,type,id]=record.slice(0,i).split(' ');
        if(name==='.boss-team'||name==='.boss-team/files'){
          if(type!=='tree')throw syncError('远程团队目录类型异常，已停止同步。');
        }else if(managedPath.test(name)){
          if(type!=='blob'||!['100644','100755'].includes(mode)||!oidPattern.test(id)){
            throw syncError('远程团队文件类型异常，已停止同步。');
          }
          entries.set(name,id);
        }
      }
    }
    async function has(file){
      if(closed)throw syncError('同步会话已关闭，请重新同步。');
      if(signal?.aborted)throw syncError(cancelled);
      checkPath(file);
      return entries.has(file);
    }
    async function read(file,maxBytes=64*1024*1024){
      if(!Number.isSafeInteger(maxBytes)||maxBytes<0)throw syncError('文件大小限制无效。');
      if(!await has(file))return null;
      return git(['cat-file','blob',entries.get(file)],{limit:maxBytes});
    }
    async function assertCurrent(){
      if(await remoteHead()!==head)throw syncError(changed);
    }
    async function push(files,message,onProgress){
      function report(event){
        // A renderer that went away must not interrupt a Git transaction.
        try{onProgress?.(event)}catch{}
      }
      if(!(files instanceof Map))throw syncError('同步文件列表无效。');
      const pending=new Map(files);
      for(const [file,data] of pending){
        checkPath(file);
        if(data!==null&&!Buffer.isBuffer(data)&&typeof data!=='function')throw syncError('同步文件内容无效。');
      }
      if(!https)await assertCurrent();
      let bytes=0;
      report({stage:'pack',done:0,total:pending.size});
      // The existing tree is the starting point, so other paths are never staged
      // from disk or deleted. No checkout, filters or worktree merge is involved.
      await git(['read-tree',head||'--empty']);
      const changes=[];
      for(const [file,value] of pending){
        const data=typeof value==='function'?await value():value;
        if(value!==null&&!Buffer.isBuffer(data))throw syncError('同步文件内容无效。');
        const id=data===null?'0'.repeat(40):await oid(['hash-object','-w','--stdin'],{input:data});
        changes.push((data===null?'0':'100644')+' '+id+'\t'+file+'\0');
        bytes+=data?.length??0;
        report({stage:'pack',done:changes.length,total:pending.size});
      }
      if(changes.length)await git(['update-index','-z','--index-info'],{input:changes.join('')});
      // With blob:none the reviewed tree references unchanged files that are
      // only on the server. Keep those IDs without fetching their contents.
      // Every new blob was written locally by hash-object -w above.
      const tree=await oid(https&&head?['write-tree','--missing-ok']:['write-tree']);
      const unchanged=head&&tree===await oid(['rev-parse',head+'^{tree}']);
      const commit=unchanged?head:await oid(['commit-tree',tree,...(head?['-p',head]:[]),'-F','-'],{input:message||'同步团队数据'});
      if(unchanged){
        report({stage:'verify',done:0,total:1});
        await assertCurrent();
      }else{
        if(https)await assertCurrent();
        let percent=0;
        function onWrite(done,total,value){
          if(value<=percent||value>100||!Number.isSafeInteger(total)||total<1||done>total)return;
          percent=value;
          report({stage:'upload',done,total,percent});
        }
        // commit-tree above always has exactly the reviewed head as its parent.
        // The explicit lease also rejects deletion/rewind between check and push.
        report({stage:'upload',done:0,total:0,percent:0});
        let failure;
        try{
          if(https)await git(['push','--progress','--porcelain','--no-verify',lease,url,commit+':'+ref],
            {bytes,onWrite,timeout:15*60*1000});
          else await git(['--git-dir='+url,'update-ref','--no-deref',ref,commit,head||'0'.repeat(40)]);
        }catch(error){
          if(signal?.aborted)throw syncError(cancelled);
          failure=error;
        }
        // A proxy may drop the response after the server has already accepted
        // our commit. Re-read the exact branch once. Never retry the upload.
        report({stage:'verify',done:0,total:1});
        let actual;
        try{actual=await remoteHead(18000)}
        catch(error){
          if(signal?.aborted)throw syncError(cancelled);
          throw failure||error;
        }
        if(actual!==commit){
          if(actual!==head)throw syncError(changed);
          throw failure||syncError('未在远程分支上确认本次提交，请重新同步并核对。');
        }
      }
      report({stage:'verify',done:1,total:1});
      return commit;
    }
    return {head,has,read,assertCurrent,checkPush:https?checkPush:null,push,close};
  }catch(error){
    await close();
    throw error;
  }
}

const openRemote=(options,signal)=>connect(options,signal,false);
const testRemote=(options,signal)=>connect(options,signal,'read');
const probeRemote=(options,signal)=>connect(options,signal,'push');
module.exports={normalizeRemote,openRemote,testRemote,probeRemote};
