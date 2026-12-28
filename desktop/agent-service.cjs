'use strict';
const {settingsFile,prepare,complete}=require('./member-agent.cjs');
const {track,report}=require('./usage.cjs');
const {randomUUID}=require('node:crypto');
const {filename}=require('./library.cjs');
const path=require('node:path');

// Only the platform's file picker and protected key storage are host-specific.
function createAgentService({profile,safeStorage,getLibrary,teamSync,archiveThumbnail,exportFile}){
  const api=settingsFile(path.join(profile,'member-api.json'),safeStorage);
  let graphDraft=null,graphRequest=0,archiveDraft=null,archiveRequest=0;
  return async function agent(op,args={}){
    try{
      const library=getLibrary();
      const stillCurrent=()=>{
        if(library!==getLibrary())throw Error('数据目录已切换，请重新操作。');
        library.scope(args,true);
      };
      if(op==='settings')return {ok:true,value:api.get()};
      if(op==='models')return {ok:true,value:await api.models(args)};
      if(op==='configure')return {ok:true,value:api.set(args)};
      if(!library?.active)throw Error('请先选择团队。');
      if(op==='usage'){
        library.scope(args);
        return {ok:true,value:report(library.db,library.active,args.range)};
      }
      stillCurrent();
      if(teamSync.busy()&&['archive-apply','graph-apply'].includes(op))throw Error('请等待团队同步完成。');
      if(op==='archive-extract'){
        const {validateExtractionSource,extractArchiveMaterial}=require('./archive-agent.cjs');
        validateExtractionSource(library.state().model.archive,args);
        archiveRequest++;archiveDraft=null;
        const material=await track(path.join(library.dir,filename),library.active,op,api.credentials(),
          config=>extractArchiveMaterial(config,args));
        stillCurrent();
        return {ok:true,value:material};
      }
      if(op==='archive-turn'){
        const request=++archiveRequest;archiveDraft=null;
        const model=library.state().model;
        const result=await track(path.join(library.dir,filename),library.active,op,api.credentials(),
          config=>require('./archive-agent.cjs').archiveTurn(config,model.archive,args,undefined,model.people));
        stillCurrent();
        if(request!==archiveRequest)throw Error('对话已更新，请重新生成。');
        if(args.mode==='maintain'&&result.proposal){
          archiveDraft={id:randomUUID(),token:args.token,active:args.active,revision:args.revision,proposal:result.proposal};
        }
        return {ok:true,value:{reply:result.reply,needOriginals:result.needOriginals,document:result.document,operations:result.operations,plan:archiveDraft?.id||null}};
      }
      if(op==='archive-apply'){
        const draft=archiveDraft;
        if(args.mode!=='maintain'||!draft||draft.id!==args.plan||draft.active!==args.active||draft.token!==args.token||draft.revision!==args.revision)
          throw Error('档案方案已失效，请回到维护模式并重新核对。');
        const current=library.state().model.archive;
        const update=require('./archive-operations.cjs').confirmedArchive(current,draft.proposal,args.indices,args.uploads||[]);
        const stored=library.saveArchive({...args,...update},archiveThumbnail);
        archiveDraft=null;return {ok:true,value:stored};
      }
      if(op==='archive-compose'){
        return {ok:true,value:require('./archive-documents.cjs').compose(args.format,args.title,args.body)};
      }
      if(op==='graph-apply'){
        const draft=graphDraft;
        if(!draft||draft.id!==args.plan||draft.active!==args.active||draft.token!==args.token||draft.revision!==args.revision)throw Error('方案已失效，请根据最新画布重新生成。');
        const updated=library.update('save',{...args,model:draft.model});
        graphDraft=null;return {ok:true,value:updated};
      }
      if(op==='graph-turn'){
        const request=++graphRequest;graphDraft=null;
        const model=library.state().model;
        const turn=await track(path.join(library.dir,filename),library.active,op,api.credentials(),config=>require('./graph-plan.cjs').graphTurn(config,model,args));
        stillCurrent();
        if(request!==graphRequest)throw Error('会话已更新，请使用最新方案。');
        if(turn.ops.length)graphDraft={id:randomUUID(),active:args.active,revision:args.revision,token:args.token,model:turn.model};
        return {ok:true,value:{reply:turn.reply,notes:turn.notes,ops:turn.ops,plan:turn.ops.length?graphDraft.id:null}};
      }
      if(op==='export'){
        if(!['csv','tsv','xlsx','docx','png','zip'].includes(args.ext)||!(args.bytes instanceof Uint8Array)||args.bytes.length>32*1024*1024)throw Error('导出文件无效或过大。');
        return {ok:true,value:await exportFile(library,args)};
      }
      const model=library.state().model;
      const value=await track(path.join(library.dir,filename),library.active,op,api.credentials(),async config=>{
        if(op!=='test')return prepare(config,model,op,args);
        const result=await complete(config,'Return JSON {"ready":true}.',{test:true});
        if(result.ready!==true)throw Error('模型未返回预期的测试结果。');
        return true;
      });
      stillCurrent();
      return {ok:true,value};
    }catch(err){return {ok:false,error:err.message,code:err.code}}
  };
}
module.exports={createAgentService};
