'use strict';
let treeFolder=null,projectFolder=null,skillDirs,projectDirs,folderProgress;
function refreshDirectoryIndexes(){
  skillDirs=new DirectoryIndex(model?.skillFolders??[]);projectDirs=new DirectoryIndex(model?.spaces??[]);
  folderProgress=new Map();
  for(const s of projectDirs.descendants(null).reverse()){
    const own=taskGraph?.projectSummary(s.id)??{cardCount:0,total:0,counts:emptyTaskCounts()},summary={...own,counts:{...own.counts}};
    let dated=!own.total||!!own.completedAt;
    for(const child of projectDirs.children.get(s.id)){
      const sub=folderProgress.get(child.id);
      for(const state of TASK_STATES)summary.counts[state]+=sub.counts[state];
      summary.total+=sub.total;summary.cardCount+=sub.cardCount;
      if(sub.total&&!sub.completedAt)dated=false;
      if(sub.completedAt&&(!summary.completedAt||sub.completedAt>summary.completedAt))summary.completedAt=sub.completedAt;
    }
    summary.status=aggregateTaskStatus(summary.counts,summary.total);
    if(!dated||summary.status!=='已完成')summary.completedAt=null;
    folderProgress.set(s.id,summary);
  }
}
function dirIndex(kind){return kind==='s'?skillDirs:projectDirs}
function directoryChildren(kind,id){
  return (dirIndex(kind).children.get(id)||[]).filter(item=>!item.archivedAt);
}
function ownCanvas(s){
  return !s.grouped||s.keepMain||taskGraph.projectSummary(s.id).cardCount>0;
}
function groupProject(s){
  if(!s.grouped){s.keepMain=true;s.grouped=true}
}
function projectKind(space){return space.chainOnly?'任务链':space.directory?'子项目':'项目'}
function canvasName(space){return space.chainOnly?space.name:findChain(space.main).name}
function canvasOwner(space){return space.chainOnly?projectDirs.nodes.get(space.directory):space}
function dirName(kind){return kind==='s'?'团队技能树':'项目'}
function dirKey(kind){return JSON.stringify(['boss.directories',session.dir,session.active,kind])}
function dirExpanded(kind,id){
  try{return JSON.parse(localStorage.getItem(dirKey(kind))||'{}')[id||'@root']??!id}catch{return !id}
}
function setDirExpanded(kind,id,open){
  const key=dirKey(kind);let data={};try{data=JSON.parse(localStorage.getItem(key))||{}}catch{}
  data[id||'@root']=open;localStorage.setItem(key,JSON.stringify(data));
}
function revealDirectory(kind,id){
  setDirExpanded(kind,null,true);
  for(const ancestor of dirIndex(kind).path(id))setDirExpanded(kind,ancestor.id,true);
}
function directoryView(kind,id,plain=false){
  if(kind==='s'){treeFolder=id;view='atlas-skills'}
  else{projectFolder=id;view=plain?'project-board':'atlas-projects'}
  taskLinkStart=null;source=null;revealDirectory(kind,id);render();
}
function directoryTrail(kind,id){
  if(!id)return '';
  return '<nav class="skill-path dir-trail" aria-label="目录路径">'+
    [button('dir-'+kind+'-open',dirName(kind)),...dirIndex(kind).path(id).map(s=>button('dir-'+kind+'-open',h((kind==='p'?projectKind(s)+' · ':'')+s.name),s.id))].join(' › ')+'</nav>';
}
function dirToggle(kind,id,name){
  const open=dirExpanded(kind,id);
  return '<button class="dir-toggle" type="button" data-act="dir-'+kind+'-toggle" data-id="'+h(id||'')+'" aria-expanded="'+open+'" aria-label="'+h((open?'收起':'展开')+name)+'">'+(open?'▾':'▸')+'</button>';
}
function directoryRow(kind,item,leaf=false){
  const skill=kind==='s',scope=skill?treeFolder:projectFolder;
  const atlas=view===(skill?'atlas-skills':'atlas-projects')||(!skill&&view==='project-board');
  const id=item.id,isFolder=skill?!leaf:!item.chainOnly&&!leaf;
  const kids=isFolder?directoryChildren(kind,id):[];
  const expanded=isFolder&&dirExpanded(kind,id);
  const selected=atlas&&scope===id;
  const body=skill?navButton(leaf?'branch-enter':'dir-s-open',item.name,leaf?'domain':'folder',id,leaf?view==='skills'&&skillLevel&&skillPath(skillLevel)[0]===id:selected):
    projectNav(item,leaf||item.chainOnly?view==='task-canvas'&&spaceId===id:selected||view==='task-canvas'&&spaceId===id&&!expanded,leaf?taskGraph.projectSummary(id):folderProgress.get(id),leaf?'dir-p-canvas':'space');
  let nested='';
  if(expanded){
    if(!skill&&ownCanvas(item))nested+=directoryRow(kind,{...item,name:findChain(item.main).name},true);
    nested+=kids.map(c=>directoryRow(kind,c)).join('');
    if(skill)nested+=skillEntries(id).map(s=>directoryRow(kind,s,true)).join('');
  }
  const type=skill?(leaf?'skill':'folder'):(leaf?'main':item.chainOnly?'chain':'folder');
  return '<div class="dir-item"><div class="dir-line" '+(type==='skill'?'draggable="true" title="拖动到子技能树或团队技能树" ':'')+'data-dir-kind="'+kind+'" data-dir-type="'+type+'" data-dir-id="'+h(id)+'">'+
    (isFolder?dirToggle(kind,id,item.name):'<span class="dir-spacer"></span>')+body+'</div>'+
    (nested?'<div class="nav-children">'+nested+'</div>':'')+'</div>';
}
function directorySidebar(type){
  const kind=type==='skill'?'s':'p',skill=kind==='s',scope=skill?treeFolder:projectFolder;
  const atlas=view===(skill?'atlas-skills':'atlas-projects')||(!skill&&view==='project-board');
  const label=dirName(kind),rootAct=skill?'atlas-skills':'atlas-projects';
  const rootOpen=dirExpanded(kind,null);
  const contents=rootOpen?directoryChildren(kind,null).map(s=>directoryRow(kind,s)).join('')+(skill?skillEntries(null).map(s=>directoryRow(kind,s,true)).join(''):''):'';
  return '<section class="nav-group dir-section"><h2 data-dir-kind="'+kind+'" data-dir-type="root" data-dir-id="">'+dirToggle(kind,null,label)+
    navButton(rootAct,label,skill?'domain':'project','',atlas&&!scope)+'</h2><div class="nav-children '+(skill?'branch-list':'')+'">'+contents+'</div>'+
    (!skill&&rootOpen?'<div class="nav-secondary">'+navButton('space-new','新建项目','add')+navButton('archives','归档历史','archive','',view==='archives')+'</div>':'')+'</section>';
}
function skillEntries(dir){return Object.entries(model.skills).filter(([,s])=>!s.parent&&(s.directory??null)===dir).map(([id,s])=>({...s,id}))}
function projectCanvas(id){revealDirectory('p',projectDirs.nodes.get(id)?.directory);enterProject(id);render()}
function openProjectEntry(id){
  const s=projectDirs.nodes.get(id),kids=directoryChildren('p',id);
  if(!s)return;
  if(s.chainOnly||!kids.length&&ownCanvas(s)){projectCanvas(id);return}
  if(!ownCanvas(s)&&kids.length===1&&kids[0].chainOnly){projectCanvas(kids[0].id);return}
  directoryView('p',id);
}
function directoryForm(kind,action,id,type){
  const skill=kind==='s',index=dirIndex(kind),node=skill&&type==='skill'?model.skills[id]:index.nodes.get(id);
  const creating=['new','chain'].includes(action),moving=action==='move',deleting=action==='delete';
  const noun=action==='chain'||type==='main'||type==='chain'?'任务链':skill?(type==='skill'?'技能':'子技能树'):action==='new'?(id?'子项目':'项目'):projectKind(node);
  const title=(creating?'新建':moving?'移动':deleting?'删除':'编辑')+noun;
  let body='';
  if(moving){
    const blocked=new Set(node&&type==='folder'?[id,...index.descendants(id).map(s=>s.id)]:[]);
    const locations=[...index.nodes.values()].filter(s=>!s.chainOnly&&!blocked.has(s.id));
    const choices=[['',dirName(kind)],...locations.map(s=>[s.id,index.path(s.id).map(p=>p.name).join(' / ')])];
    body=field('移入目录','<select name="dest">'+options(choices.filter(([key])=>key||skill||!['chain','main'].includes(type)),type==='main'?id:node.directory||'')+'</select>');
  }else if(deleting){
    body='<p>将删除「'+h(type==='main'?findChain(node.main).name:node.name)+'」及其下属内容。</p>'+field('输入完整名称确认','<input name="name" required autofocus>');
  }else{
    const name=creating?'':type==='main'?findChain(node.main).name:node?.name||'';
    body=field('名称','<input name="name" value="'+h(name)+'" maxlength="80" required autofocus>');
    if(!skill&&type!=='main')body+=field('截止日（选填）','<input name="due" type="date" value="'+h(creating?'':node?.due||'')+'">');
  }
  dialog.innerHTML='<form id="directory-form" data-kind="'+kind+'" data-action="'+action+'" data-id="'+h(id||'')+'" data-type="'+type+'"><h2>'+title+'</h2>'+body+
    '<footer>'+button('cancel','取消')+'<button class="primary">'+(deleting?'确认删除':'确定')+'</button></footer></form>';
  if(!dialog.open)dialog.showModal();
}
function makeProjectSpace(name,directory,chainOnly,due){
  const s={id:uid(),type:'project',name,main:uid(),directory,chainOnly,due};
  model.chains.push({id:s.main,name:'主任务链',parent:null,order:[],space:s.id});model.spaces.push(s);return s;
}
function deleteProjectSpaces(ids){
  const cards=new Set(model.cards.filter(c=>ids.has(c.space)).map(c=>c.id));
  model.cards=model.cards.filter(c=>!ids.has(c.space));model.chains=model.chains.filter(c=>!ids.has(c.space));
  model.taskEdges=model.taskEdges.filter(e=>!cards.has(e.from)&&!cards.has(e.to));model.spaces=model.spaces.filter(s=>!ids.has(s.id));
}
document.addEventListener('submit',e=>{
  const f=e.target;if(f.id!=='directory-form')return;e.preventDefault();
  const {kind,action,type}=f.dataset,id=f.dataset.id||null,skill=kind==='s',index=dirIndex(kind);
  const node=skill&&type==='skill'?model.skills[id]:index.nodes.get(id),values=new FormData(f),name=String(values.get('name')||'').trim();
  let next=id;
  if(action!=='move'&&!name){notify('请输入名称');return}
  if(action==='new'||action==='chain'){
    if(skill){const folder={id:uid(),name,directory:id};(model.skillFolders??=[]).push(folder);next=folder.id}
    else{
      const space=makeProjectSpace(name,id,action==='chain',values.get('due')||'');
      if(node)groupProject(node);
      if(action==='new')space.grouped=true;
      next=space.id;
    }
  }else if(action==='edit'){
    if(type==='main')findChain(node.main).name=name;
    else{node.name=name;if(values.has('due'))node.due=values.get('due')}
    next=type==='folder'?id:node.directory??null;
  }else if(action==='move'){
    const dest=values.get('dest')||null;
    if(type==='main'){
      if(!dest||dest===id){dialog.close();return}
      const main=findChain(node.main),space=makeProjectSpace(main.name,dest,true,'');
      const replacement=space.main;space.main=node.main;node.main=replacement;
      for(const ch of model.chains)if(ch.space===id)ch.space=space.id;
      findChain(replacement).space=id;
      for(const card of model.cards)if(card.space===id)card.space=space.id;
      node.grouped=true;node.keepMain=false;
    }else node.directory=dest;
    if(!skill&&dest)groupProject(index.nodes.get(dest));
    next=dest;
  }else if(action==='delete'){
    if(name!==(type==='main'?findChain(node.main).name:node.name)){notify('名称不匹配');return}
    const ids=new Set([id,...(type==='folder'?index.descendants(id).map(n=>n.id):[])]);
    next=node.directory??null;
    if(skill){
      skillIndex=new SkillHierarchy(model);
      const roots=type==='skill'?[id]:Object.keys(model.skills).filter(key=>!model.skills[key].parent&&ids.has(model.skills[key].directory));
      for(const key of roots)removeSubtree(key);
      if(type==='folder')model.skillFolders=model.skillFolders.filter(s=>!ids.has(s.id));
    }else if(type==='main'){
      const removed=new Set(model.cards.filter(c=>c.space===id).map(c=>c.id));
      model.cards=model.cards.filter(c=>c.space!==id);model.taskEdges=model.taskEdges.filter(e=>!removed.has(e.from)&&!removed.has(e.to));
      model.chains=model.chains.filter(ch=>ch.space!==id||ch.id===node.main);findChain(node.main).order=[];
      node.grouped=true;node.keepMain=false;next=id;
    }else deleteProjectSpaces(ids);
  }
  save();dialog.close();refreshDirectoryIndexes();
  if(!skill&&action==='edit'&&view==='task-canvas'&&id===spaceId&&['main','chain'].includes(type)){render();return}
  if(!skill&&action==='chain'){projectCanvas(next);return}
  directoryView(kind,next);
});
function directoryCommands(kind,type,id){
  const group=type==='folder'||type==='root',skill=kind==='s';
  const action=(act,label)=>button('dir-'+kind+'-'+act,label,id||'');
  let body=group?action('new',skill?'新建子技能树':id?'新建子项目':'新建项目')+
    (skill?action('skill','新建技能'):id?action('chain','新建任务链'):''):'';
  if(type==='folder')body+=action('open','打开总览')+(!skill&&id?archiveButton(projectDirs.nodes.get(id)):'');
  if(type!=='root'){
    const noun=skill?(type==='skill'?'技能':'子技能树'):type==='main'?'任务链':projectKind(projectDirs.nodes.get(id));
    body+=action('edit','编辑'+noun)+action('move','移动到…')+action('delete','删除'+noun+'…');
  }
  return body;
}
function showDirectoryMenu(kind,type,id,x,y){
  closeCanvasMenu();
  const menu=document.createElement('div');menu.className='canvas-menu dir-menu';
  menu.dataset.dirType=type;menu.innerHTML=directoryCommands(kind,type,id);document.body.append(menu);canvasMenu=menu;
  menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';
  menu.querySelector('button')?.focus();
}
document.addEventListener('contextmenu',e=>{
  const row=e.target.closest('[data-dir-kind]');if(!row)return;
  e.preventDefault();showDirectoryMenu(row.dataset.dirKind,row.dataset.dirType,row.dataset.dirId,e.clientX,e.clientY);
});
function handleDirectory(act,id,b){
  if(!act.startsWith('dir-'))return false;
  const [,kind,action]=act.split('-'),type=b.closest('[data-dir-type]')?.dataset.dirType||'folder';
  if(action==='toggle'){setDirExpanded(kind,id,!dirExpanded(kind,id));render();return true}
  closeCanvasMenu();
  if(action==='open')directoryView(kind,id||null);
  else if(action==='canvas')projectCanvas(id);
  else if(action==='entry')openProjectEntry(id);
  else if(action==='menu'){const r=b.getBoundingClientRect();showDirectoryMenu(kind,type,id,r.left,r.bottom)}
  else if(action==='skill'){
    treeFolder=id||null;handleAtlas('branch-new',null,b);
  }else if(kind==='p'&&action==='new'&&!id)manageDialog('space-new');
  else directoryForm(kind,action,id,type);
  return true;
}

// Keep the dragged DOM row mounted while a collapsed destination opens.
let sidebarDrag=null,dropRow=null,expandTimer=null;
function clearSidebarTarget(){
  clearTimeout(expandTimer);
  dropRow?.classList.remove('dir-drop-target');
  dropRow=null;
}
function endSidebarDrag(){
  clearSidebarTarget();
  sidebarDrag?.row.classList.remove('dir-drag-source');
  sidebarDrag=null;
}
function skillDropRow(target){
  const row=target.closest?.('[data-dir-kind="s"]');
  if(!sidebarDrag||!sidebarDrag.row.isConnected||!row||!['folder','root'].includes(row.dataset.dirType))return null;
  const dest=row.dataset.dirId||null,skill=model.skills[sidebarDrag.id];
  return skill&&!skill.parent&&(skill.directory??null)!==dest&&(!dest||skillDirs.nodes.has(dest))?row:null;
}
document.addEventListener('dragstart',e=>{
  const row=e.target.closest('.dir-line[data-dir-type="skill"]');
  if(!row||!e.dataTransfer)return;
  endSidebarDrag();sidebarDrag={id:row.dataset.dirId,row};
  e.dataTransfer.setData('application/x-boss-sidebar-skill',sidebarDrag.id);
  e.dataTransfer.effectAllowed='move';
  row.classList.add('dir-drag-source');
});
document.addEventListener('dragover',e=>{
  if(!sidebarDrag)return;
  const row=skillDropRow(e.target);
  if(dropRow!==row){
    clearSidebarTarget();
    if(row){
      dropRow=row;row.classList.add('dir-drop-target');
      const id=row.dataset.dirId;
      if(id&&!dirExpanded('s',id))expandTimer=setTimeout(()=>{
        if(!row.isConnected||dropRow!==row)return;
        setDirExpanded('s',id,true);
        const folder=skillDirs.nodes.get(id);
        row.querySelector('.dir-toggle').outerHTML=dirToggle('s',id,folder.name);
        const children=directoryChildren('s',id).map(s=>directoryRow('s',s)).join('')+
          skillEntries(id).map(s=>directoryRow('s',s,true)).join('');
        if(children)row.insertAdjacentHTML('afterend','<div class="nav-children">'+children+'</div>');
      },520);
    }
  }
  if(row){e.preventDefault();e.dataTransfer.dropEffect='move'}
});
document.addEventListener('dragleave',e=>{
  if(dropRow?.contains(e.target)&&!dropRow.contains(e.relatedTarget))clearSidebarTarget();
});
document.addEventListener('drop',e=>{
  if(!sidebarDrag)return;
  const row=skillDropRow(e.target),id=sidebarDrag.id;
  endSidebarDrag();
  if(!row)return;
  e.preventDefault();
  const dest=row.dataset.dirId||null;
  model.skills[id].directory=dest;
  save();
  if(view==='skills'&&skillLevel&&skillPath(skillLevel)[0]===id)treeFolder=dest;
  revealDirectory('s',dest);render();
  notify('已将「'+model.skills[id].name+'」移入「'+(skillDirs.nodes.get(dest)?.name||dirName('s'))+'」');
});
document.addEventListener('dragend',endSidebarDrag);
