'use strict';
const {app,BrowserWindow,ipcMain,dialog,Menu,safeStorage,nativeImage,shell}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {Library,filename}=require('./library.cjs');
const {fileName:validArchiveFileName,fileLimit}=require('./archive-store.cjs');
const {createAppUpdates}=require('./app-updates.cjs');
const {createHelpOpener}=require('./help-links.cjs');
const smoke=process.argv.includes('--smoke-test');
const testRoot=smoke?fs.mkdtempSync(path.join(os.tmpdir(),'leader-smoke-')):null;
const {productName}=require('../package.json');
const userProfile=smoke?path.join(testRoot,'profile'):
  require('./profile.cjs').selectProfile(app.getPath('appData'),app.getPath('userData'));
// Keep Chromium preferences, the single-instance lock and our config together.
app.setPath('userData',userProfile);
app.setPath('sessionData',userProfile);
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
  if(smoke&&process.platform==='win32')shell.writeShortcutLink(path.join(testRoot,productName+'.lnk'),{target:executable});
  sync('appearance:get',()=>({selected:appearancePrefs.read(),types}));
  const currentVersion=require('../package.json').version;
  sync('app:version',()=>currentVersion);
  const updates=createAppUpdates({
    profile,current:currentVersion,
    fetch:smoke?async()=>({ok:true,json:async()=>({tag_name:'v99.1.0',draft:false,prerelease:false})}):
      (...args)=>win.webContents.session.fetch(...args),
    openExternal:smoke?async()=>{}:url=>shell.openExternal(url)
  });
  ipcMain.handle('app:updates',async(e,op)=>{
    try{guard(e);return {ok:true,value:await updates(op)}}
    catch(err){return {ok:false,error:err.message}}
  });
  const openHelp=createHelpOpener({
    packaged:app.isPackaged,executable,
    shell:smoke?{openPath:async()=>'',openExternal:async()=>{}}:shell
  });
  ipcMain.handle('app:help',async(e,key)=>{
    try{guard(e);return {ok:true,value:await openHelp(key)}}
    catch(err){return {ok:false,error:err.message}}
  });
  sync('appearance:set',id=>{
    appearancePrefs.save(id);win.setIcon(iconPath(id));
    let missed=0;
    if(process.platform==='win32'){
      try{missed=syncIcons(shell,{release,desktops,exe:app.isPackaged||smoke?executable:path.join(release,productName+'.exe'),profile},id)}
      catch{missed=1}
    }
    return {selected:id,missed};
  });
  sync('library:state',state);
  const archiveThumbnail=bytes=>{
    const image=nativeImage.createFromBuffer(Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength));
    // Some platform decoders support only PNG/JPEG. Keep a valid original for Chromium.
    if(image.isEmpty())return null;
    const {width,height}=image.getSize();
    const dimensions=width>=height?{width:Math.min(480,width)}:{height:Math.min(480,height)};
    return image.resize(dimensions).toPNG();
  };
  const verifyImage=bytes=>{
    const portrait=nativeImage.createFromBuffer(bytes);
    const {width,height}=portrait.getSize();
    if(portrait.isEmpty()||width!==256||height!==256)throw Error('无法读取头像，请重新选择照片。');
  };
  const teamSync=require('./team-sync.cjs').createTeamSync({
    getLibrary:()=>library,profile,safeStorage,thumbnail:archiveThumbnail,verifyImage,
    resolveProxy:url=>win.webContents.session.resolveProxy(url),
    onProgress:data=>{
      if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('library:team-sync-progress',data);
    }
  });
  ipcMain.handle('library:team-sync',async(e,op,args)=>{
    try{
      guard(e);
      if(choosing)throw Error('请先完成数据目录选择。');
      return {ok:true,value:await teamSync.run(op,args)};
    }catch(err){return {ok:false,error:err.message}}
  });
  ipcMain.handle('reader:asset',(e,kind,name)=>{
    guard(e);
    const suffix=kind==='cmaps'?/\.bcmap$/:kind==='standard_fonts'?/\.(?:pfb|ttf)$/:null;
    if(!suffix||typeof name!=='string'||!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127}$/.test(name)||!suffix.test(name))
      throw Error('阅读器资源名称无效。');
    return fs.promises.readFile(path.join(__dirname,'../node_modules/pdfjs-dist',kind,name));
  });
  ipcMain.handle('library:skill-documents',async(e,op,args)=>{
    try{
      guard(e);
      if(!library?.active||choosing)throw Error('请先选择数据目录和团队。');
      const actions=smoke?{openPath:async()=>'',showItemInFolder:()=>{}}:shell;
      const value=await require('./skill-documents.cjs').documentAction(library,op,args,actions);
      return {ok:true,value};
    }catch(err){return {ok:false,error:err.message}}
  });
  ipcMain.handle('library:archive',async(e,op,args)=>{
    try{
      guard(e);
      if(!library?.active||choosing)throw Error('请先选择数据目录和团队。');
      library.scope(args);
      if(op==='save'){
        if(teamSync.busy())throw Error('请等待团队同步完成。');
        const result=library.saveArchive(args,archiveThumbnail);
        return {ok:true,value:result};
      }
      if(op==='read')return {ok:true,value:library.readArchiveFile(args).bytes};
      if(op==='thumbnail')return {ok:true,value:library.archiveThumbnail(args)};
      if(op!=='download'&&op!=='downloadBytes')throw Error('未知团队档案操作。');
      const file=op==='download'?library.archiveFileInfo(args):args;
      if(!validArchiveFileName(file.name)||(op==='downloadBytes'&&(!(file.bytes instanceof Uint8Array)||file.bytes.byteLength>fileLimit)))throw Error('文件名或文件内容无效。');
      const dest=smoke?{filePath:path.join(testRoot,file.name)}:await dialog.showSaveDialog(win,{defaultPath:file.name});
      if(dest.canceled)return {ok:true,value:false};
      library.scope(args);
      const bytes=op==='download'?library.readArchiveFile(args).bytes:file.bytes;
      const output=path.resolve(dest.filePath),dbfile=path.join(library.dir,filename);
      if([dbfile,dbfile+'-wal',dbfile+'-shm',dbfile+'-journal'].some(f=>f.toLowerCase()===output.toLowerCase()))throw Error('请将文件导出到团队数据库以外的位置。');
      const temp=output+'.'+randomUUID()+'.tmp';
      try{fs.writeFileSync(temp,bytes,{flag:'wx'});fs.renameSync(temp,output)}finally{fs.rmSync(temp,{force:true})}
      return {ok:true,value:true};
    }catch(err){return {ok:false,error:err.message}}
  });
  ipcMain.handle('library:avatars',(e,args)=>{
    try{
      guard(e);
      if(!library||choosing)throw Error('请先完成数据目录选择。');
      return {ok:true,value:library.avatars(args)};
    }catch(err){return {ok:false,error:err.message}}
  });
  const agent=require('./agent-service.cjs').createAgentService({
    profile,safeStorage,getLibrary:()=>library,teamSync,archiveThumbnail,
    async exportFile(source,args){
      const dest=smoke?{filePath:path.join(testRoot,'filled.'+args.ext)}:await dialog.showSaveDialog(win,{defaultPath:'成员信息-已填写.'+args.ext,filters:[{name:'填写结果',extensions:[args.ext]}]});
      if(dest.canceled)return false;
      if(source!==library)throw Error('数据目录已切换，请重新导出。');
      library.scope(args,true);
      const temp=dest.filePath+'.'+randomUUID()+'.tmp';
      try{fs.writeFileSync(temp,args.bytes);fs.renameSync(temp,dest.filePath)}finally{fs.rmSync(temp,{force:true})}
      return true;
    }
  });
  ipcMain.handle('members:agent',(e,op,args)=>{guard(e);return agent(op,args)});
  sync('library:update',(op,args)=>{
    if(!library||choosing)throw Error('请先完成数据目录选择。');
    return teamSync.update(op,args,verifyImage);
  });
  ipcMain.handle('library:choose',async e=>{
    try{
      guard(e);if(choosing)throw Error('已有目录选择窗口打开。');
      if(teamSync.busy())throw Error('请等待团队同步完成。');
      choosing=true;
      try{
        const pick=smoke?{filePaths:[testDirectories.shift()]}:await dialog.showOpenDialog(win,{title:'选择团队数据存储目录',properties:['openDirectory','createDirectory']});
        if(!pick.filePaths.length)return {ok:true,value:null};
        await teamSync.dispose();
        return {ok:true,value:openDirectory(pick.filePaths[0],true,true)};
      }finally{choosing=false}
    }catch(err){return {ok:false,error:err.message}}
  });
  Menu.setApplicationMenu(null);
  win=new BrowserWindow({icon:iconPath(appearancePrefs.read()),width:1350,height:870,minWidth:780,minHeight:560,show:!smoke,backgroundColor:'#f6f6f0',
    // Hidden smoke windows still need animation frames for UI assertions.
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:!smoke}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('did-start-loading',()=>{if(!teamSync.busy())void teamSync.dispose()});
  win.on('close',event=>{if(teamSync.busy())event.preventDefault()});
  win.on('closed',()=>{void teamSync.dispose()});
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
      if(process.platform==='win32'&&!shell.readShortcutLink(path.join(testRoot,productName+'.lnk')).icon.endsWith('ENFP.ico'))throw Error('形象快捷方式验证失败');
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
