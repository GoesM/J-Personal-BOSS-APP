'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('leader',{
  state:()=>ipcRenderer.sendSync('library:state'),
  avatars:args=>ipcRenderer.invoke('library:avatars',args),
  agent:(op,args)=>ipcRenderer.invoke('members:agent',op,args),
  update:(op,args)=>ipcRenderer.sendSync('library:update',op,args),
  directory:()=>ipcRenderer.invoke('library:choose')
});
