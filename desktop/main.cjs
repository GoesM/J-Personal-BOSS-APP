'use strict';
const {app,BrowserWindow,ipcMain,dialog,Menu,safeStorage,nativeImage,shell}=require('electron');
const {settingsFile,prepare,complete}=require('./member-agent.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {Library,filename}=require('./library.cjs');
const {track,report}=require('./usage.cjs');
const smoke=process.argv.includes('--smoke-test');
const testRoot=smoke?fs.mkdtempSync(path.join(os.tmpdir(),'leader-smoke-')):null;
if(smoke)app.setPath('userData',path.join(testRoot,'profile'));
else {
  // Electron derives userData from the product name. Keep the original profile on upgrade.
  const previousProfile=path.join(app.getPath('appData'),'J人团队 Leader');
  if(fs.existsSync(previousProfile))app.setPath('userData',previousProfile);
}
const entry=path.join(__dirname,'../src/index.html'), entryUrl=pathToFileURL(entry).href;
const config=path.join(app.getPath('userData'),'location.json');
let library,win,startError='',choosing=false;
const testDirectories=smoke?[testRoot,path.join(testRoot,'second'),testRoot]:[];
if(smoke)fs.mkdirSync(testDirectories[1]);
function guard(e){
  if(e.sender!==win.webContents||e.senderFrame?.url!==entryUrl)throw Error('窗口无权访问该数据目录。');
}
function state(){return library?library.state():{dir:null,teams:[],active:null,model:null,error:startError}}
function openDirectory(dir,create,record){
  const next=new Library(dir,create);
  try{
    const result=next.state();
    if(record){
      fs.mkdirSync(path.dirname(config),{recursive:true});
      const temp=config+'.'+randomUUID()+'.tmp';
      fs.writeFileSync(temp,JSON.stringify({directory:next.dir}),'utf8');
      fs.renameSync(temp,config);
    }
    const old=library;library=next;old?.close();startError='';return result;
  }catch(e){next.close();throw e}
}
function sync(channel,fn){
  ipcMain.on(channel,(e,...args)=>{
    try{guard(e);e.returnValue={ok:true,value:fn(...args)}}
    catch(err){e.returnValue={ok:false,error:err.message}}
  });
}
function launch(){
  try{
    if(fs.existsSync(config))openDirectory(JSON.parse(fs.readFileSync(config,'utf8')).directory,false,false);
  }catch(e){startError='原目录打开失败。'+e.message}
  const {appearance,syncIcons,directory,types}=require('./appearance.cjs');
  const profile=app.getPath('userData'),appearancePrefs=appearance(profile);
  const iconPath=id=>path.join(directory,id+'.png');
  const executable=process.execPath;
  const release=smoke?testRoot:app.isPackaged?path.dirname(path.dirname(executable)):path.join(__dirname,'../release');
  const desktops=smoke?[testRoot]:[app.getPath('desktop'),...(process.env.PUBLIC?[path.join(process.env.PUBLIC,'Desktop')]:[])];
  if(smoke&&process.platform==='win32')shell.writeShortcutLink(path.join(testRoot,'小老板APP.lnk'),{target:executable});
  sync('appearance:get',()=>({selected:appearancePrefs.read(),types}));
  sync('appearance:set',id=>{
    appearancePrefs.save(id);win.setIcon(iconPath(id));
    let missed=0;
    if(process.platform==='win32'){
      try{missed=syncIcons(shell,{release,desktops,exe:app.isPackaged||smoke?executable:path.join(release,'小老板APP.exe'),profile},id)}
      catch{missed=1}
    }
    return {selected:id,missed};
  });
  sync('library:state',state);
  ipcMain.handle('library:avatars',(e,args)=>{
    try{
      guard(e);
      if(!library||choosing)throw Error('请先完成数据目录选择。');
      return {ok:true,value:library.avatars(args)};
    }catch(err){return {ok:false,error:err.message}}
  });
  const api=settingsFile(path.join(app.getPath('userData'),'member-api.json'),safeStorage);
  let graphDraft=null,graphRequest=0;
  ipcMain.handle('members:agent',async(e,op,args={})=>{
    try{
      guard(e);
      if(op==='settings')return {ok:true,value:api.get()};
      if(op==='models')return {ok:true,value:await api.models(args)};
      if(op==='configure')return {ok:true,value:api.set(args)};
      if(!library?.active)throw Error('请先选择团队。');
      if(op==='usage'){
        library.scope(args);
        return {ok:true,value:report(library.db,library.active,args.range)};
      }
      library.scope(args,true);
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
        library.scope(args,true);
        if(request!==graphRequest)throw Error('会话已更新，请使用最新方案。');
        if(turn.ops.length)graphDraft={id:randomUUID(),active:args.active,revision:args.revision,token:args.token,model:turn.model};
        return {ok:true,value:{reply:turn.reply,notes:turn.notes,ops:turn.ops,plan:turn.ops.length?graphDraft.id:null}};
      }
      if(op==='export'){
        if(!['csv','tsv','xlsx','docx','png','zip'].includes(args.ext)||!(args.bytes instanceof Uint8Array)||args.bytes.length>32*1024*1024)throw Error('导出文件无效或过大。');
        const dest=smoke?{filePath:path.join(testRoot,'filled.'+args.ext)}:await dialog.showSaveDialog(win,{defaultPath:'成员信息-已填写.'+args.ext,filters:[{name:'填写结果',extensions:[args.ext]}]});
        if(dest.canceled)return {ok:true,value:false};
        library.scope(args,true);
        const temp=dest.filePath+'.'+randomUUID()+'.tmp';
        try{fs.writeFileSync(temp,args.bytes);fs.renameSync(temp,dest.filePath)}finally{fs.rmSync(temp,{force:true})}
        return {ok:true,value:true};
      }
      const model=library.state().model;
      const value=await track(path.join(library.dir,filename),library.active,op,api.credentials(),async config=>{
        if(op!=='test')return prepare(config,model,op,args);
        const result=await complete(config,'Return JSON {"ready":true}.',{test:true});
        if(result.ready!==true)throw Error('模型未返回预期的测试结果。');
        return true;
      });
      library.scope(args,true);
      return {ok:true,value};
    }catch(err){return {ok:false,error:err.message}}
  });
  sync('library:update',(op,args)=>{
    if(!library||choosing)throw Error('请先完成数据目录选择。');
    return library.update(op,args,bytes=>{
      const portrait=nativeImage.createFromBuffer(bytes);
      const {width,height}=portrait.getSize();
      if(portrait.isEmpty()||width!==256||height!==256)throw Error('无法读取头像，请重新选择照片。');
    });
  });
  ipcMain.handle('library:choose',async e=>{
    try{
      guard(e);if(choosing)throw Error('已有目录选择窗口打开。');
      choosing=true;
      try{
        const pick=smoke?{filePaths:[testDirectories.shift()]}:await dialog.showOpenDialog(win,{title:'选择团队数据存储目录',properties:['openDirectory','createDirectory']});
        if(!pick.filePaths.length)return {ok:true,value:null};
        return {ok:true,value:openDirectory(pick.filePaths[0],true,true)};
      }finally{choosing=false}
    }catch(err){return {ok:false,error:err.message}}
  });
  Menu.setApplicationMenu(null);
  win=new BrowserWindow({icon:iconPath(appearancePrefs.read()),width:1350,height:870,minWidth:780,minHeight:560,show:!smoke,backgroundColor:'#f6f6f0',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(event,url)=>{if(url!==entryUrl)event.preventDefault()});
  win.webContents.session.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
  if(smoke)win.webContents.once('did-finish-load',async()=>{
    try{
      const {run}=require('./smoke.cjs');
      await run(win,()=>{
        const {record}=require('./usage.cjs');
        for(let day=6;day>=0;day--)
          record(library.db,library.active,'map',{base:'https://api.deepseek.com',model:'deepseek-flash'},
            {prompt_tokens:[7100,3200,14800,5300,4200,8100,1700][day],completion_tokens:350},Date.now()-day*86400000);
      });
      if(process.platform==='win32'&&!shell.readShortcutLink(path.join(testRoot,'小老板APP.lnk')).icon.endsWith('ENFP.ico'))throw Error('形象快捷方式验证失败');
      if(appearancePrefs.read()!=='ENFP')throw Error('图标偏好验证失败');
      library.close();library=null;
      openDirectory(JSON.parse(fs.readFileSync(config,'utf8')).directory,false,false);
      if(library.state().teams.length!==1||library.state().model.people[0]?.name!=='成员甲')throw Error('重启读取失败');
      console.log('PASS packaged UI: directory, teams, content isolation, persistence');app.exit(0);
    }catch(err){console.error(err);app.exit(1)}
  });
  if(smoke)win.webContents.on('console-message',event=>console.log(event.message));
  win.loadFile(entry).catch(err=>{console.error(err);app.exit(1)});
}
if(!app.requestSingleInstanceLock()){app.quit()}
else {
  app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
  app.whenReady().then(launch);
  app.on('window-all-closed',()=>app.quit());
  app.on('will-quit',()=>{library?.close();library=null});
}
