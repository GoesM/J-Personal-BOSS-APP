'use strict';
// Use the same smart HTTPS remotes and .boss-team format as desktop Git.
// No working tree, no shell and no third-party CORS proxy.
const git=require('isomorphic-git');
const path=require('path-browserify');
const {Buffer}=require('buffer/');
const {checkPath,managedPath,transportUrl,normalizeRemote,syncError}=require('../desktop/team-remote.cjs');
const changed='远程分支已更新，请重新拉取后核对。';
const zero='0'.repeat(40);

function mobileGit({fs,request,tmpdir}){
  async function connect(options,signal,probe){
    const cfg=normalizeRemote(options);
    const url=transportUrl(cfg.url.replace(/\/$/,''));
    if(!url.startsWith('https://'))throw syncError('手机端请使用 HTTPS 仓库。');
    const token=options.token||'',ref='refs/heads/'+cfg.branch;
    if(typeof token!=='string'||token.length>8192||/[\x00-\x20\x7f]/.test(token))throw syncError('访问令牌格式无效。');
    // Present a POSIX-only namespace to isomorphic-git. Never hand a remote
    // path to the native filesystem outside this session's temporary root.
    const dir='/repo',temp=fs.mkdtempSync(path.join(tmpdir(),'mobile-git-'));
    const scoped={promises:{}};
    for(const name of ['readFile','writeFile','mkdir','unlink','rmdir','stat','lstat','readdir','readlink','symlink','rm']){
      scoped.promises[name]=async(file,...args)=>{
        const target=path.resolve('/',file);
        if((target!==dir&&!target.startsWith(dir+'/'))||/[\\:\x00]/.test(target))throw Error('临时目录外的路径');
        return fs.promises[name](temp+target.slice(dir.length),...args);
      };
    }
    const local={fs:scoped,gitdir:dir};
    let closed=false,head,expected;
    const close=async()=>{if(!closed){closed=true;fs.rmSync(temp,{recursive:true,force:true})}};
    const live=()=>{if(signal?.aborted||closed)throw syncError('同步已取消。')};
    function safe(e){
      live();
      return e?.safeSync?e:syncError('Git 传输未完成，请检查仓库地址、分支、权限和网络后重试。');
    }
    const http={async request({url:target,headers,method,body}){
      live();
      const valid=['git-upload-pack','git-receive-pack'].some(service=>
        method==='GET'?target===url+'/info/refs?service='+service:method==='POST'&&target===url+'/'+service);
      if(!valid)throw syncError('仓库请求地址发生变化，已停止同步。');
      const parts=[];
      let size=0;
      if(body)for await(const b of body){
        live();
        size+=b.byteLength;
        if(size>128*1024*1024)throw syncError('本次 Git 上传包超过 128 MiB，请在桌面端完成同步。');
        parts.push(b);
      }
      const bytes=parts.length?Buffer.concat(parts,size):null;
      if(target.endsWith('/git-receive-pack')){
        // A branch rewind or deletion between review and push must fail too.
        const line=bytes?.subarray(4,4+82+Buffer.byteLength(ref)).toString();
        if(!expected||line!==(head||zero)+' '+expected+' '+ref)throw syncError(changed);
      }
      const h={...headers};
      if(token)h.Authorization='Basic '+Buffer.from((cfg.username||'x-access-token')+':'+token).toString('base64');
      let res;
      try{res=await request(target,{headers:h,method,body:bytes,proxy:options.proxy??'',signal})}
      catch{live();throw syncError('连接 HTTPS 仓库失败，请检查网络、代理或证书。')}
      live();
      if(res.status!==200){
        const hint=[401,403,404].includes(res.status)?'请检查仓库地址、访问令牌和读写权限。':
          res.status===413?'请检查附件大小及代理上传限制。':'请检查网络和仓库地址。';
        throw syncError('Git 请求失败（HTTP '+res.status+'）。'+hint);
      }
      return {url:target,statusCode:200,statusMessage:'OK',headers:res.headers,body:[res.bytes]};
    }};
    const remote={url,http,headers:{'User-Agent':'git/2.44.0 (BOSS Android)'}};
    async function remoteHead(forPush=false){
      try{
        const refs=await git.listServerRefs({...remote,protocolVersion:1,prefix:ref,forPush});
        return refs.find(r=>r.ref===ref)?.oid||'';
      }catch(e){throw safe(e)}
    }
    async function assertCurrent(){if(await remoteHead()!==head)throw syncError(changed)}
    async function checkPush(){if(await remoteHead(true)!==head)throw syncError(changed)}
    const dirTree=async(oid)=>oid?(await git.readTree({...local,oid})).tree:[];
    function folder(tree,name){
      const entry=tree.find(v=>v.path===name);
      if(entry&&entry.type!=='tree')throw syncError('远程团队目录类型异常。');
      return entry?.oid;
    }
    try{
      head=await remoteHead();
      if(probe){
        let pushError='';
        try{await checkPush()}catch(e){live();pushError=safe(e).message}
        await close();
        return {branchExists:!!head,pushCheck:pushError?'failed':'ok',pushError};
      }
      await git.init({...local,bare:true,defaultBranch:cfg.branch});
      if(head){
        const result=await git.fetch({...local,...remote,ref,depth:1,singleBranch:true,tags:false,remote:'team'});
        if(result.fetchHead!==head)throw syncError(changed);
      }
      const root=await dirTree(head),team=await dirTree(folder(root,'.boss-team')),files=await dirTree(folder(team,'files'));
      const entries=new Map();
      for(const [items,base] of [[team,'.boss-team/'],[files,'.boss-team/files/']]){
        for(const item of items){
          const name=base+item.path;
          if(!managedPath.test(name))continue;
          if(!/^100(644|755)$/.test(item.mode)||item.type!=='blob'||entries.has(name))throw syncError('远程团队文件类型异常。');
          entries.set(name,item.oid);
        }
      }
      async function has(name){live();checkPath(name);return entries.has(name)}
      async function read(name,limit=64*1024*1024){
        if(!await has(name))return null;
        try{
          const {blob}=await git.readBlob({...local,oid:entries.get(name)});
          if(!Number.isSafeInteger(limit)||blob.length>limit)throw syncError('远程文件超出大小限制。');
          return Buffer.from(blob);
        }catch(e){throw safe(e)}
      }
      function set(tree,name,oid,type='tree'){
        const idx=tree.findIndex(e=>e.path===name);
        if(idx>=0)tree.splice(idx,1);
        if(oid)tree.push({mode:type==='tree'?'040000':'100644',path:name,oid,type});
      }
      async function push(changes,message,onProgress){
        function report(event){try{onProgress?.(event)}catch{}}
        try{
          live();
          const nextFiles=files.slice(),nextTeam=team.slice(),nextRoot=root.slice();
          let done=0;
          for(const [name,value] of changes){
            live();checkPath(name);
            const bytes=typeof value==='function'?await value():value;
            if(value!==null&&!(bytes instanceof Uint8Array))throw syncError('同步文件内容无效。');
            const oid=bytes===null?null:await git.writeBlob({...local,blob:bytes});
            set(name.endsWith('/team.json')?nextTeam:nextFiles,path.basename(name),oid,'blob');
            report({stage:'pack',done:++done,total:changes.size});
          }
          set(nextTeam,'files',nextFiles.length?await git.writeTree({...local,tree:nextFiles}):null);
          set(nextRoot,'.boss-team',await git.writeTree({...local,tree:nextTeam}));
          const tree=await git.writeTree({...local,tree:nextRoot});
          await assertCurrent();
          if(head&&(await git.readCommit({...local,oid:head})).commit.tree===tree)return head;
          const author={name:'BOSS Team Sync',email:'sync@boss.invalid',timestamp:Math.floor(Date.now()/1000),timezoneOffset:0};
          expected=await git.writeCommit({...local,commit:{tree,parent:head?[head]:[],author,committer:author,message}});
          await git.writeRef({...local,ref,value:expected,force:true});
          report({stage:'upload',done:0,total:1,percent:0});
          let failure;
          try{await git.push({...local,...remote,ref,remoteRef:ref})}catch(e){failure=safe(e)}
          report({stage:'verify',done:0,total:1});
          const actual=await remoteHead();
          if(actual!==expected)throw actual!==head?syncError(changed):failure||syncError('远端未确认提交，请重新拉取并核对。');
          report({stage:'verify',done:1,total:1});
          return actual;
        }catch(e){throw safe(e)}
      }
      return {head,has,read,checkPush,assertCurrent,push,close};
    }catch(e){
      const error=e?.safeSync?e:syncError('无法读取 Git 仓库。请检查仓库、分支以及手机存储空间。');
      await close();throw error;
    }
  }
  return {openRemote:(opts,signal)=>connect(opts,signal,false),probeRemote:(opts,signal)=>connect(opts,signal,true)};
}
module.exports={mobileGit};

