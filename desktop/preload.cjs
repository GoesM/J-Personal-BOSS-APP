'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('leader',{
  appVersion:ipcRenderer.sendSync('app:version')?.value||'',
  appUpdates:op=>ipcRenderer.invoke('app:updates',op),
  openHelp:key=>ipcRenderer.invoke('app:help',key),
  appearance:()=>ipcRenderer.sendSync('appearance:get'),
  setAppearance:id=>ipcRenderer.sendSync('appearance:set',id),
  state:()=>ipcRenderer.sendSync('library:state'),
  avatars:args=>ipcRenderer.invoke('library:avatars',args),
  archive:(op,args)=>ipcRenderer.invoke('library:archive',op,args),
  skillDocuments:(op,args)=>ipcRenderer.invoke('library:skill-documents',op,args),
  readerAsset:(kind,name)=>ipcRenderer.invoke('reader:asset',kind,name),
  teamSync:(op,args)=>ipcRenderer.invoke('library:team-sync',op,args),
  onTeamSyncProgress:callback=>{
    const listener=(_event,data)=>callback(data);
    ipcRenderer.on('library:team-sync-progress',listener);
    return ()=>ipcRenderer.removeListener('library:team-sync-progress',listener);
  },
  agent:(op,args)=>ipcRenderer.invoke('members:agent',op,args),
  update:(op,args)=>ipcRenderer.sendSync('library:update',op,args),
  directory:()=>ipcRenderer.invoke('library:choose')
});
