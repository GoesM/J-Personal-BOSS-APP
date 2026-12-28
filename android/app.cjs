'use strict';
const {fs,call,invoke,blob,request,safeStorage,tmpdir}=require('./runtime.cjs');
const {Library}=require('../desktop/library.cjs');
const {createTeamSync}=require('../desktop/team-sync.cjs');
const {createAgentService}=require('../desktop/agent-service.cjs');
const {createAppUpdates}=require('../desktop/app-updates.cjs');
const {documentAction}=require('../desktop/skill-documents.cjs');
const {fileName,fileLimit}=require('../desktop/archive-store.cjs');
const {links}=require('../desktop/help-links.cjs');
const version=require('../package.json').version;
const profile='/profile/mobile',types=ICON_NAMES;
let library,openError='',choosing=false;
const listeners=new Set(),getLibrary=()=>library;
const sync=fn=>(...args)=>{
  try{return {ok:true,value:fn(...args)}}
  catch(err){return {ok:false,error:err.message}}
};
const asyncCall=fn=>async(...args)=>{
  try{return {ok:true,value:await fn(...args)}}
  catch(err){return {ok:false,error:err.message}}
};
const openExternal=url=>invoke('external',{url});
const archiveThumbnail=bytes=>call('thumb',{data:blob(bytes)});
const verifyImage=bytes=>call('verify',{data:blob(bytes)});
const teamSync=createTeamSync({profile,safeStorage,getLibrary,thumbnail:archiveThumbnail,verifyImage,
  resolveProxy:url=>invoke('route',{url}),onProgress:data=>{for(const listener of listeners)listener(data)},
  ...require('./git.cjs').mobileGit({fs,request,tmpdir})});
const updates=createAppUpdates({profile,current:version,fetch:request,openExternal});
const save=(name,bytes)=>{
  if(!fileName(name)||!(bytes instanceof Uint8Array)||bytes.length>fileLimit)throw Error('文件名或大小无效。');
  return invoke('export',{name,data:blob(bytes)});
};
const agent=createAgentService({profile,safeStorage,getLibrary,teamSync,archiveThumbnail,
  exportFile:(_lib,args)=>save('成员信息-已填写.'+args.ext,args.bytes)});
function openLibrary(choice){
  const {dir,imported}=choice;
  if(dir===library?.dir)return library.state();
  const next=new Library(dir,!imported);
  try{
    const state=next.state();
    if(imported){
      for(const team of next.list())require('../desktop/library.cjs').validate(JSON.parse(next.row(team.id).model));
      // Imported bindings retain their merge base but cannot inherit a credential reference.
      next.transact(()=>{
        for(const row of next.db.prepare('SELECT team,settings FROM team_sync').all()){
          const config=JSON.parse(row.settings);
          delete config.credential;
          next.db.prepare('UPDATE team_sync SET settings=? WHERE team=?').run(JSON.stringify(config),row.team);
        }
      });
    }
    call('activate',choice);
    library?.close();library=next;openError='';
    return state;
  }catch(e){next.close();throw e}
}
fs.mkdirSync(profile,{recursive:true});
try{openLibrary({dir:call('current')})}catch(e){openError=e.message}
function ready(){
  if(!library||choosing)throw Error('请先完成数据目录选择。');
  return library;
}
const leader={
  mobile:true,appVersion:version,
  appUpdates:asyncCall(updates),
  openHelp:asyncCall(key=>{
    if(key==='guide')return invoke('guide');
    if(!links.has(key))throw Error('无效链接');
    return openExternal(links.get(key));
  }),
  appearance:sync(()=>({selected:call('icon'),types})),
  setAppearance:sync(type=>({selected:call('setIcon',{type}),missed:0})),
  state:sync(()=>library?.state()??{dir:null,teams:[],active:null,model:null,error:openError}),
  directory:asyncCall(async()=>{
    if(choosing||teamSync.busy())throw Error('请等待当前操作结束。');
    choosing=true;
    try{
      const choice=await invoke('choose');
      if(!choice)return null;
      await teamSync.dispose();
      return openLibrary(choice);
    }finally{choosing=false}
  }),
  update:sync((op,args)=>{ready();return teamSync.update(op,args,verifyImage)}),
  avatars:asyncCall(args=>ready().avatars(args)),
  agent,
  archive:asyncCall((op,args)=>{
    const lib=ready();
    lib.scope(args);
    if(op==='save'){
      if(teamSync.busy())throw Error('请等待团队同步完成。');
      return lib.saveArchive(args,archiveThumbnail);
    }
    if(op==='read')return lib.readArchiveFile(args).bytes;
    if(op==='thumbnail')return lib.archiveThumbnail(args);
    if(op==='download')return save(lib.archiveFileInfo(args).name,lib.readArchiveFile(args).bytes);
    if(op==='downloadBytes')return save(args.name,args.bytes);
    throw Error('不支持此操作。');
  }),
  skillDocuments:asyncCall(async(op,args)=>{
    const lib=ready();
    lib.scope(args,true);
    if(op==='changes')return [];
    const bytes=await documentAction(lib,'read',args);
    if(op==='read')return bytes;
    if(op==='open'||op==='show')return save(lib.state().model.skills[args.id].document.name,bytes);
    throw Error('请在技能详情里选择要导出的文档。');
  }),
  readerAsset:async(kind,name)=>call('asset',{name:'node_modules/pdfjs-dist/'+kind+'/'+name}),
  teamSync:asyncCall((op,args)=>{ready();return teamSync.run(op,args)}),
  onTeamSyncProgress(cb){listeners.add(cb);return ()=>listeners.delete(cb)}
};
window.leader=Object.freeze(leader);
document.addEventListener('click',async event=>{
  if(!event.target.closest('[data-act="android-backup"]'))return;
  event.stopImmediatePropagation();event.preventDefault();
  try{
    const lib=ready();
    if(teamSync.busy())throw Error('请等待同步完成。');
    if(await invoke('export',{name:'J-Team-Leader.sqlite',dir:lib.dir}))window.alert('已导出全部团队的数据库备份。');
  }catch(e){window.alert(e.message)}
},true);

