'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {isDeepStrictEqual:equal}=require('node:util');
const {openRemote,probeRemote}=require('./team-git.cjs');
const {proxySettings,systemProxy}=require('./team-proxy.cjs');
const {mergeTeam}=require('./team-merge.cjs');
const {binding,writeBinding,settings}=require('./team-sync-settings.cjs');
const {manifest,manifestLimit,blobPath,digest,blobs,localBytes,readSnapshot,decodeSnapshot,
  encodeSnapshot,checkTeam,installSnapshot,hasDocuments}=require('./team-snapshot.cjs');

function review(plan,{choices={},strategy='merge'}={}){
  const {lib,cfg,local,remote}=plan;
  if(!['local','remote','merge'].includes(strategy)||(!remote&&strategy==='remote'))throw Error('请选择有效的合并方式。');
  if(!choices||typeof choices!=='object'||Array.isArray(choices)||Object.values(choices).some(v=>!['local','remote','duplicate'].includes(v)))
    throw Error('冲突选项无效。');
  const result=strategy==='merge'?mergeTeam(cfg.baseline,local,remote,choices,plan.phase==='pull'?plan.previews:null):
    {merged:strategy==='local'?local:remote,unresolved:0};
  result.validationError||='';
  if(!result.unresolved&&!result.validationError){
    try{
      checkTeam(result.merged);
      if(lib.list().some(t=>t.id!==lib.active&&t.name.toLowerCase()===result.merged.name.toLowerCase()))
        throw Error('本地已有其他同名团队，请先调整团队名称。');
    }catch(e){result.validationError='合并结果无法保存。'+e.message}
  }
  return result;
}

// Stage only incoming changes. Never materialize a remote path in the user's
// workspace or hold all of the team's photos in memory at once.
async function prepareFiles(plan,next,stage,progress){
  const {lib,local,remote,handle,teamId}=plan,files=new Map();
  const before=blobs(local),after=blobs(next),there=blobs(remote);
  if(!equal(next,remote))files.set(manifest,encodeSnapshot(teamId,next));
  const previous=new Map(local.archive.files.map(f=>[f.id,f]));
  const needed=new Set(next.archive.files.filter(f=>!equal(f,previous.get(f.id))).map(f=>f.sha256));
  for(const [id,{document}] of Object.entries(next.model.skills)){
    if(document&&local.model.skills[id]?.document?.sha256!==document.sha256)needed.add(document.sha256);
  }
  for(const [id,hash] of Object.entries(next.portraits))if(local.portraits[id]!==hash)needed.add(hash);
  let done=0;
  progress({stage:'prepare',done,total:after.size});
  for(const [hash,ref] of after){
    const file=blobPath(hash),available=there.has(hash)&&await handle.has(file);
    if(!available&&!before.has(hash))throw Error('远端缺少文件「'+ref.name+'」，请先恢复原件。');
    if(needed.has(hash)){
      const bytes=before.has(hash)?localBytes(lib,before.get(hash),hash):await handle.read(file,ref.size??256*1024);
      if(!bytes||digest(bytes)!==hash||(ref.size!==undefined&&ref.size!==bytes.length))
        throw Error('「'+ref.name+'」内容校验失败，未写入本地。');
      fs.writeFileSync(path.join(stage,hash),bytes,{flag:'wx',mode:0o600});
    }
    // The push runs after the local transaction. Look up the final IDs then.
    if(!available)files.set(file,()=>localBytes(lib,ref,hash));
    progress({stage:'prepare',done:++done,total:after.size});
  }
  for(const hash of there.keys())if(!after.has(hash))files.set(blobPath(hash),null);
  return files;
}
function createTeamSync(options){
  const {getLibrary,profile,safeStorage}=options;
  const store=settings(profile,safeStorage);
  let current=null;
  const busy=()=>current?.phase==='apply';
  async function close(plan){
    if(!plan)return;
    if(current===plan)current=null;
    plan.abort.abort();
    await plan.handle?.close();
  }
  function assertLive(plan){
    if(plan!==current||plan.lib!==getLibrary())throw Error('同步已取消或团队已切换。');
    plan.lib.scope(plan.identity,true);
    if(binding(plan.lib)?.stamp!==plan.stamp)throw Error('远程配置已变化，请重新同步。');
  }
  async function connect(lib,args,testing){
    if(current)throw Error('已有同步在进行，请先完成或取消本次同步。');
    const prior=binding(lib);
    const {cfg,token}=testing?store.draft(prior,args):{cfg:prior};
    if(!cfg)throw Error('请先为当前团队绑定仓库。');
    const plan=current={id:randomUUID(),abort:new AbortController(),lib,cfg,stamp:prior?.stamp,phase:testing?'test':'pull',previews:new Map(),
      identity:{token:args.token,active:args.active,revision:args.revision}};
    try{
      const {url,branch,username}=cfg;
      const {proxyMode,proxyUrl}=proxySettings(cfg),{signal}=plan.abort;
      const proxy=proxyMode==='system'?await systemProxy(url,options.resolveProxy,signal):proxyUrl;
      assertLive(plan);
      const params={url,branch,username,proxy,token:token||store.credentials(lib,cfg)};
      if(testing){
        const test=await (options.probeRemote||probeRemote)(params,signal);
        assertLive(plan);
        await close(plan);
        return {...test,via:proxy?'proxy':'direct'};
      }
      plan.handle=await (options.openRemote||openRemote)(params,signal);
      assertLive(plan);
      const data=decodeSnapshot(await plan.handle.read(manifest,manifestLimit));
      assertLive(plan);
      if(cfg.baseline&&!data)throw Error('原有团队清单或远程分支已消失。请检查仓库，已停止同步。');
      if(data&&cfg.baseline&&cfg.teamId!==data.teamId)throw Error('远端团队标识已变更，请检查仓库和分支。');
      plan.teamId=data?.teamId||cfg.teamId||randomUUID();
      plan.remote=data?.team||null;
      plan.local=readSnapshot(lib);
      const {changes,unresolved,validationError}=review(plan);
      plan.phase='review';
      return {planId:plan.id,head:plan.handle.head,remoteName:data?.team.name||'',initial:!data,
        documentUpgrade:hasDocuments(plan.local)&&(!data||!hasDocuments(data.team)),
        joining:!!data&&!cfg.baseline,changes,unresolved,validationError};
    }catch(e){await close(plan);throw e}
  }
  async function preview(plan,{id,side}){
    const hash=plan.previews.get(id)?.[side];
    if(!['local','remote'].includes(side)||!hash)throw Error('该改动没有可预览的图片。');
    const ref=blobs(plan[side]).get(hash);
    if(!ref)throw Error('找不到预览原件。');
    const data=side==='local'?localBytes(plan.lib,ref,hash):await plan.handle.read(blobPath(hash),ref.size??256*1024);
    assertLive(plan);
    if(!data||digest(data)!==hash)throw Error('预览原件校验失败。');
    const thumb=options.thumbnail(data);
    if(!thumb)throw Error('此图片暂不支持缩略预览。');
    return 'data:image/png;base64,'+Buffer.from(thumb).toString('base64');
  }
  async function apply(plan,args){
    const {lib,local,remote,handle,cfg,teamId}=plan;
    const {merged,unresolved,validationError}=review(plan,args);
    if(unresolved||validationError)throw Error(validationError||'请先处理全部冲突。');
    plan.phase='apply';
    const progress=({stage,done,total,percent})=>{
      if(current===plan)options.onProgress?.({planId:plan.id,stage,done,total,percent});
    };
    let stage;
    try{
      stage=fs.mkdtempSync(path.join(os.tmpdir(),'boss-incoming-'));
      const files=await prepareFiles(plan,merged,stage,progress);
      if(files.size&&handle.checkPush){
        progress({stage:'access'});
        try{await handle.checkPush()}
        catch(e){
          throw Error('推送预检失败，本次未改动本地或远端。'+(e.safeSync?e.message:'请检查连接与仓库写入权限。'));
        }
      }
      await handle.assertCurrent();
      let head=handle.head,warning='';
      const synced=()=>({...cfg,baseline:merged,teamId,head,pending:false,pushError:'',attemptedAt:'',lastSync:new Date().toISOString()});
      const pending={...cfg,teamId,head,baseline:remote,pending:true,attemptedAt:new Date().toISOString(),
        pushError:'上次推送未能完成确认，可能在传输中被中断。'};
      progress({stage:'save'});
      // The v8 backup must run outside the transaction. Recheck context before
      // backing up, since the network work above can outlive a stale preview.
      assertLive(plan);
      if(hasDocuments(merged))lib.prepareDocuments(merged.model);
      const saved=lib.transact(()=>{
        assertLive(plan);
        if(!equal(local,merged))installSnapshot(lib,local,merged,hash=>fs.readFileSync(path.join(stage,hash)),options);
        // If upload fails the next three-way diff must use the reviewed remote,
        // not the merged local copy, as its common ancestor.
        writeBinding(lib,files.size?pending:synced());
        return {};
      });
      if(files.size){
        const pendingStamp=binding(lib).stamp;
        let uploaded=false;
        try{
          head=await handle.push(files,'Sync team workspace',progress);
          uploaded=true;
          lib.transact(()=>{
            if(binding(lib)?.stamp!==pendingStamp)throw Error('同步设置已更改，请重新检查。');
            writeBinding(lib,synced());
          });
        }catch(e){
          // Only the transport's translated messages are fit for the UI and
          // the database. Raw process errors may include paths or credentials.
          warning=uploaded?'远端已更新，但未能保存本地同步记录，请重新核对。':
            e.safeSync===true?e.message:'无法完成推送，请检查本地文件、仓库写入权限和网络连接。';
          try{
            lib.transact(()=>{
              if(binding(lib)?.stamp===pendingStamp)writeBinding(lib,{...pending,pushError:warning});
            });
          }catch{
            // The pending marker was committed with the local merge. Keep it
            // intact even when persisting the detailed diagnostic fails.
            warning+=' 未能记录本次失败原因。';
          }
        }
      }
      return {state:lib.state(),warning,head,config:store.describe(lib),...saved};
    }finally{
      if(stage)fs.rmSync(stage,{recursive:true,force:true});
      await close(plan);
    }
  }
  async function run(op,args){
    const lib=getLibrary();
    if(!lib?.active)throw Error('请先选择团队。');
    lib.scope(args);
    const plan=current;
    if(op==='get')return store.describe(lib);
    if(busy())throw Error('正在保存同步结果，请稍候。');
    if(op==='cancel'){
      if(plan&&(!args.planId||args.planId===plan.id))await close(plan);
      return null;
    }
    lib.scope(args,true);
    if(op==='save'||op==='unbind'){
      if(plan)throw Error('请先取消当前同步。');
      return store.change(lib,args,op==='unbind');
    }
    if(op==='test'||op==='pull')return connect(lib,args,op==='test');
    if(!plan||plan.phase!=='review'||plan.id!==args.planId)throw Error('同步预览已失效，请重新拉取。');
    assertLive(plan);
    if(op==='preview')return preview(plan,args);
    if(op==='check'){
      const {unresolved,validationError}=review(plan,args);
      return {unresolved,validationError};
    }
    if(op==='apply')return apply(plan,args);
    throw Error('未知同步操作。');
  }
  function update(op,args,verifyImage){
    if(busy())throw Error('正在同步，请稍后再修改。');
    const lib=getLibrary();
    const secret=op==='delete'?store.secretFile(lib,binding(lib)):null;
    const result=lib.update(op,args,verifyImage);
    if(secret)store.forget(secret);
    if(op!=='save')void close(current);
    return result;
  }
  return {run,busy,update,dispose:()=>close(current)};
}
module.exports={createTeamSync};
