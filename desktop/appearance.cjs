'use strict';
const path=require('node:path'),fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const directory=path.join(__dirname,'../src/team-icons');
const types=fs.readdirSync(directory).filter(f=>/^[EI][NS][FT][JP]\.ico$/.test(f)).map(f=>f.slice(0,4)).sort();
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
  }
  return {read,save};
}
function syncIcons(shell,{desktops,release,exe,profile},id){
  const iconDir=path.join(profile,'team-icons'),icon=path.join(iconDir,id+'.ico');
  fs.mkdirSync(iconDir,{recursive:true});fs.copyFileSync(path.join(directory,id+'.ico'),icon);
  const launcher=path.join(release,'J人团队Leader.lnk');
  const paths=new Set();
  if(fs.existsSync(launcher))paths.add(launcher);
  for(const desktop of desktops){
    if(!fs.existsSync(desktop))continue;
    for(const f of fs.readdirSync(desktop))if(f.toLowerCase().endsWith('.lnk'))paths.add(path.join(desktop,f));
  }
  const same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
  let missed=0;
  for(const file of paths){
    let link;try{link=shell.readShortcutLink(file)}catch{continue}
    if(!link.target)continue;
    const dir=path.dirname(link.target);
    const matches=same(link.target,launcher)||same(link.target,exe)||
      (path.basename(link.target).toLowerCase()==='j人团队leader.exe'&&/^windows-\d+\.\d+\.\d+$/.test(path.basename(dir))&&same(path.dirname(dir),release));
    if(matches)try{if(!shell.writeShortcutLink(file,'update',{icon,iconIndex:0}))missed++}catch{missed++}
  }
  return missed;
}
module.exports={appearance,syncIcons,directory,types};
