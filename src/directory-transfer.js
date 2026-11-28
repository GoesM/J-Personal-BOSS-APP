'use strict';
const TransferDirectories=typeof module==='undefined'?DirectoryIndex:require('./directory-index.js').DirectoryIndex;
const TransferSkills=typeof module==='undefined'?SkillHierarchy:require('./skill-hierarchy.js').SkillHierarchy;
// Directory entries and the cards inside them have separate identity maps.
function directorySelection(model,kind,selected){
  const skills=kind==='s',folders=skills?(model.skillFolders||[]):model.spaces;
  const entries=new Map(folders.map(item=>[item.id,item]));
  if(skills)for(const [id,s] of Object.entries(model.skills))if(!s.parent)entries.set(id,s);
  const roots=new Set(selected);
  for(const id of selected){
    if(!entries.has(id))throw Error('所选内容已删除，请重新选择。');
    for(let p=entries.get(id).directory;p;p=entries.get(p).directory)if(roots.has(p)){roots.delete(id);break}
  }
  const index=new TransferDirectories(folders),all=new Set(roots);
  for(const id of roots)if(index.nodes.has(id))for(const s of index.descendants(id))all.add(s.id);
  return {entries,roots:[...roots],all};
}
function directorySnapshot(model,kind,selected){
  const {roots,all}=directorySelection(model,kind,selected);
  if(kind==='s'){
    const dirs=(model.skillFolders||[]).filter(s=>all.has(s.id)),index=new TransferSkills(model),ids=new Set();
    for(const [id,s] of Object.entries(model.skills))if(!s.parent&&(all.has(id)||all.has(s.directory)))for(const key of index.subtree(id))ids.add(key);
    return structuredClone({kind,roots,dirs,skills:[...ids].map(id=>[id,model.skills[id]]),
      edges:model.skillEdges.filter(e=>ids.has(e.from)&&ids.has(e.to)),people:model.people.map(p=>({id:p.id,
        skills:p.skills.filter(id=>ids.has(id)),exploring:(p.exploring||[]).filter(id=>ids.has(id))}))});
  }
  const spaces=model.spaces.filter(s=>all.has(s.id)),cards=model.cards.filter(c=>all.has(c.space)),ids=new Set(cards.map(c=>c.id));
  return structuredClone({kind,roots,spaces,cards,chains:model.chains.filter(ch=>all.has(ch.space)),edges:model.taskEdges.filter(e=>ids.has(e.from)&&ids.has(e.to))});
}
function placeDirectorySelection(model,clip,dest,makeId){
  const skill=clip.kind==='s',folders=skill?model.skillFolders||[]:model.spaces;
  if(dest&&!folders.some(s=>s.id===dest&&(skill||s.grouped)))throw Error('请选择目标目录。');
  if(clip.cut){
    const {entries,roots,all}=directorySelection(model,clip.kind,clip.roots);
    if(all.has(dest))throw Error('目录不能移入自身或后代。');
    if(roots.every(id=>(entries.get(id).directory??null)===dest))throw Error('所选内容已在本目录。');
    for(const id of roots){const entry=entries.get(id);entry.directory=dest;delete entry.boardLayout}
    return roots;
  }
  const data=structuredClone(clip),roots=new Set(data.roots),ids=new Map();
  const records=skill?[...data.dirs.map(s=>s.id),...data.skills.map(([id])=>id)]:data.spaces.map(s=>s.id);
  for(const id of records)ids.set(id,makeId());
  function locate(entry,id){
    if(roots.has(id)){entry.directory=dest;delete entry.boardLayout}
    else if(entry.directory)entry.directory=ids.get(entry.directory);
  }
  if(skill){
    for(const dir of data.dirs){locate(dir,dir.id);dir.id=ids.get(dir.id);(model.skillFolders??=[]).push(dir)}
    for(const [key,s] of data.skills){locate(s,key);if(s.parent)s.parent=ids.get(s.parent);model.skills[ids.get(key)]=s}
    for(const src of data.people){
      const p=model.people.find(p=>p.id===src.id);if(!p)continue;
      for(const role of ['skills','exploring'])if(src[role].length)(p[role]??=[]).push(...src[role].map(id=>ids.get(id)));
    }
    model.skillEdges.push(...data.edges.map(e=>({...e,from:ids.get(e.from),to:ids.get(e.to)})));
  }else{
    const tasks=new Map(data.cards.map(c=>[c.id,makeId()])),chains=new Map(data.chains.map(ch=>[ch.id,makeId()]));
    const members=new Set(model.people.map(p=>p.id));
    for(const s of data.spaces){locate(s,s.id);s.id=ids.get(s.id);s.main=chains.get(s.main);model.spaces.push(s)}
    model.cards.push(...data.cards.map(c=>({...c,id:tasks.get(c.id),space:ids.get(c.space),owners:c.owners.filter(id=>members.has(id))})));
    model.chains.push(...data.chains.map(ch=>({...ch,id:chains.get(ch.id),space:ids.get(ch.space),parent:tasks.get(ch.parent)??null,order:ch.order.map(id=>tasks.get(id))})));
    model.taskEdges.push(...data.edges.map(e=>({...e,from:tasks.get(e.from),to:tasks.get(e.to)})));
  }
  return data.roots.map(id=>ids.get(id));
}
if(typeof module!=='undefined')module.exports={directorySnapshot,placeDirectorySelection};
