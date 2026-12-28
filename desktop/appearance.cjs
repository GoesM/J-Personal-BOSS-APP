'use strict';
const path=require('node:path'),fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const directory=path.join(__dirname,'../src/team-icons');
const types=fs.readdirSync(directory).filter(f=>/^[EI][NS][FT][JP]\.ico$/.test(f)).map(f=>f.slice(0,4)).sort();
function syncLinuxIcon(id){
  if(process.platform!=='linux')return;
  // Only refresh an opt-in launcher installed for this exact executable.
  const home=process.env.XDG_DATA_HOME||path.join(require('node:os').homedir(),'.local','share');
  const file=path.join(home,'applications','j-personal-boss-app.desktop');
  const temp=file+'.'+randomUUID()+'.tmp';
  try{
    if(!fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())return;
    const old=fs.readFileSync(file,'utf8'),lines=old.split('\n');
    if(!lines.includes('X-J-Personal-Boss=true')||!lines.includes('Exec="'+process.execPath+'"'))return;
    const value=old.replace(/^Icon=.*$/m,()=>'Icon='+path.join(directory,id+'.png'));
    if(value===old)return;
    fs.writeFileSync(temp,value,{flag:'wx',mode:0o644});
    fs.renameSync(temp,file);
  }catch{
    // A read-only menu must not block startup or lose the saved preference.
    console.warn('未能更新应用菜单图标。');
    try{fs.rmSync(temp,{force:true})}catch{}
  }
}
function appearance(profile){
  const settings=path.join(profile,'appearance.json');
  function read(){
    try{const id=JSON.parse(fs.readFileSync(settings,'utf8')).id;if(types.includes(id))return id}catch{}
    return 'INTJ';
  }
  function save(id){
    if(!types.includes(id))throw Error('请选择列表中的团队形象。');
    fs.mkdirSync(profile,{recursive:true});
    const temp=settings+'.'+randomUUID()+'.tmp';
    try{fs.writeFileSync(temp,JSON.stringify({id}));fs.renameSync(temp,settings)}finally{fs.rmSync(temp,{force:true})}
    syncLinuxIcon(id);
  }
  syncLinuxIcon(read());
  return {read,save};
}
function syncIcons(shell,{desktops,release,exe,profile},id){
  const iconDir=path.join(profile,'team-icons'),icon=path.join(iconDir,id+'.ico');
  fs.mkdirSync(iconDir,{recursive:true});fs.copyFileSync(path.join(directory,id+'.ico'),icon);
  const names=[require('../package.json').productName,'小老板APP','J人-老板APP','J人团队Leader'];
  const roots=[release],checkout=path.dirname(release);
  // An existing sibling checkout owns its own shortcuts.
  if(['团队APP','小老板APP'].includes(path.basename(checkout))){
    for(const name of ['小老板APP','团队leader程序']){
      const previous=path.join(path.dirname(checkout),name);
      if(!fs.existsSync(previous))roots.push(path.join(previous,'release'));
    }
  }
  const key=file=>path.resolve(file).toLowerCase();
  const launchers=new Set();
  const executables=names.map(name=>name.toLowerCase()+'.exe');
  const paths=new Set();
  // Check release links first so a desktop link to another app's file is skipped.
  for(const root of roots)for(const name of names){
    const file=path.join(root,name+'.lnk');
    if(!fs.existsSync(file))launchers.add(key(file));
    else if(root===release)paths.add(file);
  }
  for(const desktop of desktops){
    if(!fs.existsSync(desktop))continue;
    for(const f of fs.readdirSync(desktop))if(f.toLowerCase().endsWith('.lnk'))paths.add(path.join(desktop,f));
  }
  let missed=0;
  for(const file of paths){
    if(!fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())continue;
    let link;try{link=shell.readShortcutLink(file)}catch{continue}
    if(!link.target||!path.isAbsolute(link.target))continue;
    const dir=path.dirname(link.target);
    const matches=key(link.target)===key(exe)||
      (executables.includes(path.basename(link.target).toLowerCase())&&/^windows-\d+\.\d+\.\d+$/i.test(path.basename(dir))&&
       roots.some(root=>key(path.dirname(dir))===key(root)));
    if(key(path.dirname(file))===key(release)){
      if(!matches)continue;
      launchers.add(key(file));
    }else if(!matches&&!launchers.has(key(link.target)))continue;
    try{if(!shell.writeShortcutLink(file,'update',{icon,iconIndex:0}))missed++}catch{missed++}
  }
  return missed;
}
module.exports={appearance,syncIcons,directory,types};
