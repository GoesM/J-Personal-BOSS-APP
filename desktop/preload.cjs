'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('leader',{
  appearance:()=>ipcRenderer.sendSync('appearance:get'),
  setAppearance:id=>ipcRenderer.sendSync('appearance:set',id),
  state:()=>ipcRenderer.sendSync('library:state'),
  avatars:args=>ipcRenderer.invoke('library:avatars',args),
  archive:(op,args)=>ipcRenderer.invoke('library:archive',op,args),
  agent:(op,args)=>ipcRenderer.invoke('members:agent',op,args),
  update:(op,args)=>ipcRenderer.sendSync('library:update',op,args),
  directory:()=>ipcRenderer.invoke('library:choose')
});
