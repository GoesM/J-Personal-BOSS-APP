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
function projectKind(space){return space.grouped?'子项目':'任务链'}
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
  if(kind==='s'){treeFolder=id;view=plain?'skills':'atlas-skills';if(plain){resetSkillCanvas();skillLevel=null;restoreSkillDirectoryCamera()}}
  else{projectFolder=id;view=plain?'project-board':'atlas-projects'}
  taskLinkStart=null;source=null;revealDirectory(kind,id);render();
}
function directoryTrail(kind,id){
  if(!id&&!(kind==='p'&&view==='task-canvas'))return '';
  return '<nav class="skill-path dir-trail" aria-label="目录路径">'+
    [button('dir-'+kind+'-open',dirName(kind)),...dirIndex(kind).path(id).map(s=>button('dir-'+kind+'-open',h((kind==='p'?projectKind(s)+' · ':'')+s.name),s.id))].join(' › ')+'</nav>';
}
function dirToggle(kind,id,name){
  const open=dirExpanded(kind,id);
  return '<button class="dir-toggle" type="button" data-act="dir-'+kind+'-toggle" data-id="'+h(id||'')+'" aria-expanded="'+open+'" aria-label="'+h((open?'收起':'展开')+name)+'">'+uiIcon('chevron')+'</button>';
}
function directoryRow(kind,item,leaf=false){
  const skill=kind==='s',scope=skill?treeFolder:projectFolder;
  const atlas=view===(skill?'atlas-skills':'atlas-projects')||(!skill&&view==='project-board');
  const id=item.id,isFolder=skill?!leaf:item.grouped;
  const expanded=isFolder&&dirExpanded(kind,id);
  const selected=atlas&&scope===id;
  const body=skill?navButton(leaf?'branch-enter':'dir-s-open',item.name,leaf?'domain':'folder',id,leaf?view==='skills'&&skillLevel&&skillPath(skillLevel)[0]===id:selected):
    projectNav(item,isFolder?selected:view==='task-canvas'&&spaceId===id,folderProgress.get(id));
  const nested=expanded?directoryContents(kind,id):'';
  const type=skill?(leaf?'skill':'folder'):(isFolder?'folder':'chain');
  return '<div class="dir-item"><div class="dir-line" '+(type==='skill'||!skill?'draggable="true" ':'')+'data-dir-kind="'+kind+'" data-dir-type="'+type+'" data-dir-id="'+h(id)+'">'+
    (isFolder?dirToggle(kind,id,item.name):'<span class="dir-spacer"></span>')+body+'</div>'+
    (nested?'<div class="nav-children">'+nested+'</div>':'')+'</div>';
}
function directoryContents(kind,id){
  const folders=directoryChildren(kind,id).map(item=>directoryRow(kind,item)).join('');
  return folders+(kind==='s'?skillEntries(id).map(s=>directoryRow(kind,s,true)).join(''):'');
}
function sidebarIcon(action,icon,label,active=false){
  return '<button type="button" class="sidebar-action'+(active?' active':'')+'" data-act="'+action+'" title="'+label+'" aria-label="'+label+'">'+uiIcon(icon)+'</button>';
}
function directorySidebar(type){
  const kind=type==='skill'?'s':'p',skill=kind==='s',scope=skill?treeFolder:projectFolder;
  const atlas=view===(skill?'atlas-skills':'atlas-projects')||(!skill&&view==='project-board');
  const label=dirName(kind),rootAct=skill?'atlas-skills':'atlas-projects';
  const rootOpen=dirExpanded(kind,null);
  const contents=rootOpen?directoryContents(kind,null):'';
  const actions=sidebarIcon('dir-'+kind+'-menu','add',skill?'新建技能或子技能树':'新建任务链或子项目')+
    (skill?'':sidebarIcon('archives','archive','归档历史',view==='archives'));
  return '<section class="nav-group dir-section"><h2 data-dir-kind="'+kind+'" data-dir-type="root" data-dir-id="">'+
    navButton(rootAct,label,skill?'domain':'project','',atlas&&!scope)+actions+dirToggle(kind,null,label)+'</h2>'+
    '<div class="nav-children '+(skill?'branch-list':'')+'">'+contents+'</div></section>';
}
function skillEntries(dir){return Object.entries(model.skills).filter(([,s])=>!s.parent&&(s.directory??null)===dir).map(([id,s])=>({...s,id}))}
function projectCanvas(id){revealDirectory('p',projectDirs.nodes.get(id)?.directory);enterProject(id);render()}
function openProjectEntry(id){
  const s=projectDirs.nodes.get(id);
  if(s?.grouped)directoryView('p',id);
  else if(s)projectCanvas(id);
}
function directoryForm(kind,action,id,type){
  const skill=kind==='s',index=dirIndex(kind),node=skill&&type==='skill'?model.skills[id]:index.nodes.get(id);
  const creating=['new','chain'].includes(action),moving=action==='move',deleting=action==='delete';
  const noun=action==='chain'||type==='chain'?'任务链':skill?(type==='skill'?'技能':'子技能树'):action==='new'?'子项目':projectKind(node);
  const title=(creating?'新建':moving?'移动':deleting?'删除':'编辑')+noun;
  let body='';
  if(moving){
    const blocked=new Set(node&&type==='folder'?[id,...index.descendants(id).map(s=>s.id)]:[]);
    const locations=[...index.nodes.values()].filter(s=>(skill||s.grouped)&&!blocked.has(s.id));
    const choices=[['',dirName(kind)],...locations.map(s=>[s.id,index.path(s.id).map(p=>p.name).join(' / ')])];
    body=field('移入目录','<select name="dest">'+options(choices,node.directory||'')+'</select>');
  }else if(deleting){
    body='<p>将删除「'+h(node.name)+'」及其下属内容。</p>'+field('输入完整名称确认','<input name="name" required autofocus>');
  }else{
    const name=creating?'':node?.name||'';
    body=field('名称','<input name="name" value="'+h(name)+'" maxlength="80" required autofocus>');
    if(!skill)body+=field('截止日（选填）','<input name="due" type="date" value="'+h(creating?'':node?.due||'')+'">');
  }
  dialog.innerHTML='<form id="directory-form" data-kind="'+kind+'" data-action="'+action+'" data-id="'+h(id||'')+'" data-type="'+type+'"><h2>'+title+'</h2>'+body+
    '<footer>'+button('cancel','取消')+'<button class="primary">'+(deleting?'确认删除':'确定')+'</button></footer></form>';
  if(!dialog.open)dialog.showModal();
}
function makeProjectSpace(name,directory,chainOnly,due){
  const s={id:uid(),type:'project',name,main:uid(),directory,chainOnly,grouped:!chainOnly,due};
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
      next=space.id;
    }
  }else if(action==='edit'){
    node.name=name;if(values.has('due'))node.due=values.get('due');
    next=type==='folder'?id:node.directory??null;
  }else if(action==='move'){
    const dest=values.get('dest')||null;
    node.directory=dest;
    next=dest;
  }else if(action==='delete'){
    if(name!==node.name){notify('名称不匹配');return}
    const ids=new Set([id,...(type==='folder'?index.descendants(id).map(n=>n.id):[])]);
    next=node.directory??null;
    if(skill){
      skillIndex=new SkillHierarchy(model);
      const roots=type==='skill'?[id]:Object.keys(model.skills).filter(key=>!model.skills[key].parent&&ids.has(model.skills[key].directory));
      for(const key of roots)removeSubtree(key);
      if(type==='folder')model.skillFolders=model.skillFolders.filter(s=>!ids.has(s.id));
    }else deleteProjectSpaces(ids);
  }
  save();dialog.close();refreshDirectoryIndexes();
  if(!skill&&action==='edit'&&view==='task-canvas'&&id===spaceId&&type==='chain'){render();return}
  if(!skill&&action==='chain'){projectCanvas(next);return}
  directoryView(kind,next,(view==='project-board'&&kind==='p')||(view==='skills'&&kind==='s'));
});
function directoryCommands(kind,type,id){
  const group=type==='folder'||type==='root',skill=kind==='s';
  const action=(act,label)=>button('dir-'+kind+'-'+act,label,id||'');
  let body=group?action('new',skill?'新建子技能树':'新建子项目')+
    (skill?action('skill','新建技能'):action('chain','新建任务链')):'';
  if(type==='folder')body+=action('open','打开总览');
  if(!skill&&id)body+=archiveButton(projectDirs.nodes.get(id));
  if(type!=='root'){
    const noun=skill?(type==='skill'?'技能':'子技能树'):projectKind(projectDirs.nodes.get(id));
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
  if(action==='open')directoryView(kind,id||null,!!b.closest('.dir-trail')&&(view==='project-board'||view==='skills'));
  else if(action==='canvas')projectCanvas(id);
  else if(action==='entry')openProjectEntry(id);
  else if(action==='menu'){const r=b.getBoundingClientRect();showDirectoryMenu(kind,type,id,r.left,r.bottom)}
  else if(action==='skill'){
    treeFolder=id||null;handleAtlas('branch-new',null,b);
  }else directoryForm(kind,action,id,type);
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
function sidebarDropRow(target){
  const row=target.closest?.('[data-dir-kind]');
  if(!sidebarDrag?.row.isConnected||!row||row.dataset.dirKind!==sidebarDrag.kind)return null;
  if(!['folder','root'].includes(row.dataset.dirType))return null;
  const {kind,id}=sidebarDrag,dest=row.dataset.dirId||null,index=dirIndex(kind);
  const item=kind==='s'?model.skills[id]:index.nodes.get(id);
  if(!item||(item.directory??null)===dest)return null;
  if(dest&&!index.nodes.has(dest))return null;
  if(kind==='p'&&dest&&(!index.nodes.get(dest).grouped||index.path(dest).some(p=>p.id===id)))return null;
  return row;
}
document.addEventListener('dragstart',e=>{
  const row=e.target.closest('.dir-line[draggable="true"]');
  if(!row||!e.dataTransfer)return;
  endSidebarDrag();sidebarDrag={id:row.dataset.dirId,kind:row.dataset.dirKind,row};
  e.dataTransfer.setData('application/x-boss-sidebar-'+(sidebarDrag.kind==='s'?'skill':'project'),sidebarDrag.id);
  e.dataTransfer.effectAllowed='move';
  row.classList.add('dir-drag-source');
});
document.addEventListener('dragover',e=>{
  if(!sidebarDrag)return;
  const row=sidebarDropRow(e.target);
  if(dropRow!==row){
    clearSidebarTarget();
    if(row){
      dropRow=row;row.classList.add('dir-drop-target');
      const id=row.dataset.dirId,kind=sidebarDrag.kind;
      if(id&&!dirExpanded(kind,id))expandTimer=setTimeout(()=>{
        if(!row.isConnected||dropRow!==row)return;
        setDirExpanded(kind,id,true);
        const folder=dirIndex(kind).nodes.get(id);
        row.querySelector('.dir-toggle').outerHTML=dirToggle(kind,id,folder.name);
        const children=directoryContents(kind,id);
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
  const row=sidebarDropRow(e.target),{kind,id}=sidebarDrag;
  endSidebarDrag();
  if(!row)return;
  e.preventDefault();
  const dest=row.dataset.dirId||null;
  const index=dirIndex(kind),item=kind==='s'?model.skills[id]:index.nodes.get(id);
  item.directory=dest;save();
  if(kind==='s'&&view==='skills'&&skillLevel&&skillPath(skillLevel)[0]===id)treeFolder=dest;
  revealDirectory(kind,dest);
  if(['member-profile','people','agent-settings'].includes(view)){
    refreshDirectoryIndexes();
    row.closest('.dir-section').outerHTML=directorySidebar(kind==='s'?'skill':'project');
  }else render();
  notify('已将「'+item.name+'」移入「'+(index.nodes.get(dest)?.name||dirName(kind))+'」');
});
document.addEventListener('dragend',endSidebarDrag);
