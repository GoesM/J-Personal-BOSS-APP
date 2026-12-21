'use strict';
const directoryViews=new Map();
let entrySelection=new Set(),entryScope='',directoryGesture=null,boardTaskActive=false;
const boardKind=()=>view==='skills'?'s':'p';
const boardScope=()=>boardKind()==='s'?treeFolder:projectFolder;
function boardKey(){return JSON.stringify(['boss.directory-canvas',teamCanvasKey(),boardKind(),boardScope()])}
function directoryViewState(){
  const key=boardKey();
  if(!directoryViews.has(key)){
    let data={};try{data=JSON.parse(localStorage.getItem(key))||{}}catch{}
    const c=data.camera,valid=c&&[c.x,c.y,c.zoom].every(Number.isFinite)&&c.zoom>0;
    directoryViews.set(key,{opened:new Set(data.opened||[]),camera:valid?c:{x:20,y:20,zoom:1}});
  }
  return directoryViews.get(key);
}
function storeDirectoryView(){
  const {opened,camera}=directoryViewState();
  localStorage.setItem(boardKey(),JSON.stringify({opened:[...opened],camera}));
}
function directoryCamera(){return directoryViewState().camera}
function restoreSkillDirectoryCamera(){
  const v=readCanvasView('skill',null);
  cameraX=v?.camera.x??0;cameraY=v?.camera.y??0;skillZoom=v?.camera.zoom??1;
  expandedSkills=new Set(v?.open??[]);
}
function boardEntry(id){
  return boardKind()==='s'?skillDirs.nodes.get(id)||model.skills[id]:projectDirs.nodes.get(id);
}
function directoryCanvasItems(kind,parent){
  const items=directoryChildren(kind,parent);
  if(!items.length)return '';
  const skill=kind==='s',index=dirIndex(kind);
  const counts=new Map();
  for(const id of index.nodes.keys())counts.set(id,[0,0,0,0]);
  function add(id,values){
    const target=counts.get(id);
    if(target)values.forEach((value,i)=>target[i]+=value);
  }
  if(skill){
    for(const root of skillIndex.children.get(null)){
      add(model.skills[root].directory,skillProgressCounts(skillIndex.stats.get(root)));
    }
  }else{
    for(const card of model.cards){
      const row=taskGraph.get(card.id);
      if(!row.children.length)counts.get(card.space)[progressOrder.indexOf(taskCardState(row))]++;
    }
  }
  // Fold each directory into its parent once. Empty folders have no progress tint.
  for(const item of index.descendants(null).reverse()){
    add(item.directory,counts.get(item.id));
  }
  return items.map(item=>directoryCanvasCard(kind,item,skill||item.grouped,counts)).join('');
}
function directoryCanvasCard(kind,item,folder,counts){
  const id=item.id,open=directoryViewState().opened.has(id),l=item.boardLayout||{},skill=kind==='s';
  const icon=folder?'folder':'chain',noun=skill?'子技能树':projectKind(item);
  const kids=folder?atlasEntries(kind,id):[],sum=skill?null:folderProgress.get(id);
  const text=folder?kids.length+' 项内容':sum.cardCount+' 张任务卡';
  const details=[text,sum?.total?sum.counts['已完成']+' / '+sum.total+' 已完成':'',item.due?'截止 '+item.due:''].filter(Boolean).join(' · ');
  let inside='';
  if(open&&folder){
    const contents=skill?skillScene(skillEntries(id).map(s=>s.id))+directoryChildren('s',id).map(s=>directoryCanvasCard('s',s,true,counts)).join(''):
      kids.map(({item:s,group})=>directoryCanvasCard(kind,s,group,counts)).join('');
    inside='<div class="frame-children directory-children">'+contents+(!kids.length?'<small class="directory-empty">目录为空</small>':'')+'</div>';
  }else if(open){
    inside='<div data-context="'+h(id)+'" class="directory-chain-content">'+button('new','＋ 任务',item.main)+projectBoardFrame(item)+'</div>';
  }
  const size=open?null:{width:Math.max(180,Math.min(900,l.width||236)),height:Math.max(90,Math.min(640,l.height||96))};
  const paint=progressCardStyle(progressTone(counts.get(id)),size);
  return '<article tabindex="-1" class="directory-card '+(folder?'is-folder ':'is-chain ')+(open?'inline-open':'')+'" data-board-entry="'+h(id)+'" data-folder="'+Number(folder)+'"'+paint+'>'+
    '<header class="directory-card-head"><div class="directory-card-title">'+uiIcon(icon)+'<div><small>'+noun+'</small><strong>'+h(item.name)+'</strong></div></div>'+
    '<span class="frame-actions">'+button('board-toggle',open?'−':'⊞',id,'frame-control')+button('board-focus','⛶',id,'frame-control')+'</span></header>'+
    '<div class="directory-card-meta">'+h(details)+(sum?.total?progressTrack(sum.counts):'')+'</div>'+inside+
    (open?'':'<span class="directory-resize" title="拖动调整尺寸"></span>')+'</article>';
}
function projectDirectoryCanvas(){
  const folder=projectDirs.nodes.get(projectFolder),items=directoryChildren('p',projectFolder);
  const actions=button('dir-p-open','超级可视化',projectFolder||'')+button('board-minus','−')+'<output class="directory-zoom"></output>'+button('board-plus','＋')+button('board-fit','视图复位')+
    button('dir-p-new','＋ 子项目',projectFolder||'')+button('dir-p-chain','＋ 任务链',projectFolder||'','primary');
  return pageHeading(folder?.name||'项目',items.length+' 项内容',actions,folder?folderProgress.get(folder.id):null,'子项目进度')+
    directoryTrail('p',projectFolder)+'<div class="directory-port" tabindex="0" aria-label="项目目录无限画布"><div class="directory-world">'+directoryCanvasItems('p',projectFolder)+'</div>'+
    (!items.length?'<p class="directory-empty">在这里新建任务链或子项目</p>':'')+'</div>';
}
function setBoardCamera(){
  const world=board.querySelector('.directory-world');if(!world)return;
  const {x,y,zoom}=directoryCamera();
  world.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')';
  board.querySelector('.directory-zoom').textContent=Math.round(zoom*100)+'%';
}
function layoutProjectDirectory(){
  const world=board.querySelector('.directory-world');
  for(const layer of world.querySelectorAll('.atlas-task-world'))layoutTaskCards(layer);
  layoutSkillFrames(world);setBoardCamera();
  for(const layer of world.querySelectorAll('.atlas-task-world'))drawTaskEdges(layer,directoryCamera().zoom);
}
function zoomDirectory(factor,x,y){
  const port=board.querySelector('.directory-port'),world=port.firstElementChild,s=directoryViewState(),c=s.camera;
  if(!factor)s.camera=fitCanvasContent(world,world.querySelectorAll(':scope > [data-board-entry]'),{x:20,y:20,zoom:1});
  else{
    x??=port.clientWidth/2;y??=port.clientHeight/2;
    const next=Math.max(.005,Math.min(32,c.zoom*factor)),ratio=next/c.zoom;
    s.camera={x:x-(x-c.x)*ratio,y:y-(y-c.y)*ratio,zoom:next};
  }
  setBoardCamera();storeDirectoryView();
}
function handleBoardAction(act,id){
  if(!act.startsWith('board-'))return false;
  if(act==='board-focus'){
    if(boardKind()==='s'||boardEntry(id).grouped)directoryView(boardKind(),id,true);else projectCanvas(id);
  }else if(act==='board-toggle'){
    const opened=directoryViewState().opened;if(!opened.delete(id))opened.add(id);
    storeDirectoryView();render();
  }else if(act==='board-paste')pasteDirectoryEntries(id||null);
  else zoomDirectory(act==='board-fit'?0:act==='board-minus'?1/1.2:1.2);
  return true;
}
function paintDirectorySelection(){
  if(!['skills','project-board'].includes(view))return;
  const key=boardKey();
  if(entryScope!==key){entrySelection.clear();entryScope=key;boardTaskActive=false}
  const visible=new Set(),cut=cardClipboard?.directory&&cardClipboard.team===teamCanvasKey()&&cardClipboard.cut?cardClipboard.roots:[];
  for(const el of board.querySelectorAll('[data-board-entry]')){
    const id=el.dataset.boardEntry;visible.add(id);el.classList.toggle('canvas-picked',entrySelection.has(id));
    el.classList.toggle('canvas-cut',cut.includes(id));
    for(const [act,title] of [['board-toggle',el.classList.contains('inline-open')?'收起为卡片':'原位展开'],['board-focus','聚焦']]){
      const b=el.querySelector(':scope > header [data-act="'+act+'"]');b.title=title;b.setAttribute('aria-label',title+'：'+boardEntry(id).name);
    }
  }
  entrySelection=new Set([...entrySelection].filter(id=>visible.has(id)));
}
function pasteDirectoryEntries(dest){
  const clip=cardClipboard,kind=boardKind();
  if(!clip?.directory||clip.team!==teamCanvasKey()||clip.kind!==kind)return;
  try{
    const candidate=structuredClone(model);
    const roots=placeDirectorySelection(candidate,clip,dest,uid);
    model=candidate;save();if(clip.cut)cardClipboard=null;
    if(dest)directoryViewState().opened.add(dest);
    revealDirectory(kind,dest);entrySelection=new Set(roots);storeDirectoryView();render();
    notify('已'+(clip.cut?'移动':'粘贴')+' '+roots.length+' 项');
  }catch(err){notify(err.message)}
}
function entryKeyboard(e){
  const target=e.target instanceof Element?e.target:document.activeElement;
  if(!['project-board','skills'].includes(view)||dialog.open||e.isComposing||target?.closest('input,textarea,select,[contenteditable=true],.side,#agent-dock,#agent-dock-reopen'))return;
  if(!entrySelection.size&&!target?.closest('.directory-port,.skill-surface'))return;
  if(!entrySelection.size&&target?.closest('[data-task],[data-vertex]'))return;
  const key=e.key.toLowerCase(),kind=boardKind();
  if(e.ctrlKey&&['c','x'].includes(key)&&entrySelection.size){
    const selected=[...entrySelection];
    const clip=key==='x'?{kind,roots:directorySelection(model,kind,selected).roots,cut:true}:directorySnapshot(model,kind,selected);
    cardClipboard={...clip,directory:true,team:teamCanvasKey()};paintDirectorySelection();
    notify((clip.cut?'已剪切 ':'已复制 ')+clip.roots.length+' 项');
  }else if(e.ctrlKey&&key==='v'&&entrySelection.size===1&&cardClipboard?.team===teamCanvasKey()&&!cardClipboard.directory){
    const id=[...entrySelection][0];
    if(kind==='s'&&cardClipboard.kind==='skill'){
      directoryViewState().opened.add(id);pasteCanvasCard('skill',null,id,null);
    }else if(kind==='p'&&!boardEntry(id).grouped&&cardClipboard.kind==='task'){
      spaceId=id;boardTaskActive=true;directoryViewState().opened.add(id);entrySelection.clear();pasteTaskSelection(null);
    }else notify(kind==='p'?'请选中一条任务链来粘贴任务卡。':'请选择技能卡或技能目录。');
  }else if(e.ctrlKey&&key==='v'&&cardClipboard?.directory&&cardClipboard.kind===kind){
    const target=entrySelection.size===1?[...entrySelection][0]:null;
    const isFolder=kind==='s'?skillDirs.nodes.has(target):boardEntry(target)?.grouped;
    const dest=isFolder&&!cardClipboard.roots.includes(target)?target:target?(boardEntry(target).directory??null):boardScope();
    pasteDirectoryEntries(dest);
  }else if(key==='delete'&&entrySelection.size===1){
    const id=[...entrySelection][0];directoryForm(kind,'delete',id,kind==='p'&&!boardEntry(id).grouped?'chain':'folder');
  }else if(key==='escape'&&(entrySelection.size||cardClipboard?.directory&&cardClipboard.cut)){
    entrySelection.clear();if(cardClipboard?.directory&&cardClipboard.cut)cardClipboard=null;paintDirectorySelection();
  }else return;
  e.preventDefault();e.stopImmediatePropagation();
}
document.addEventListener('keydown',entryKeyboard,true);
document.addEventListener('wheel',e=>{
  const port=e.target.closest('.directory-port');if(!port||!e.deltaY)return;
  e.preventDefault();const r=port.getBoundingClientRect();zoomDirectory(Math.exp(-Math.sign(e.deltaY)*.12),e.clientX-r.left,e.clientY-r.top);
},{passive:false});
document.addEventListener('pointerdown',e=>{
  if(e.button!==0||!['project-board','skills'].includes(view))return;
  const el=e.target.closest('[data-board-entry]'),port=e.target.closest('.directory-port');
  const native=e.target.closest('[data-task],[data-vertex]');
  if(native||(!el&&!port)){
    entrySelection.clear();paintDirectorySelection();boardTaskActive=!!native?.dataset.task&&!!port;
    if(boardTaskActive)spaceId=findCard(native.dataset.task).space;
    return;
  }
  boardTaskActive=false;pickedCards.clear();pickedCard=null;
  if(el&&e.target.closest('button'))return;
  const id=el?.dataset.boardEntry;
  if(!e.ctrlKey&&!entrySelection.has(id))entrySelection.clear();
  if(id&&(!e.ctrlKey||!entrySelection.delete(id)))entrySelection.add(id);
  if(!id)entrySelection.clear();
  paintDirectorySelection();(el||port).focus({preventScroll:true});
  e.stopImmediatePropagation();e.preventDefault();
  if(e.ctrlKey)return;
  const zoom=view==='skills'?skillZoom:directoryCamera().zoom;
  const selected=el?[...board.querySelectorAll('[data-board-entry].canvas-picked')].filter(n=>!n.parentElement.closest('[data-board-entry].canvas-picked')):[];
  const nodes=selected.map(n=>({n,id:n.dataset.boardEntry,x:Number(n.dataset.baseX),y:Number(n.dataset.baseY),left:n.offsetLeft,top:n.offsetTop}));
  const t=el||port;t.setPointerCapture(e.pointerId);
  directoryGesture={t,id,index:e.pointerId,nodes,resize:e.target.matches('.directory-resize'),width:el?.offsetWidth,height:el?.offsetHeight,
    startX:e.clientX,startY:e.clientY,zoom,camera:port?{...directoryCamera()}:null};
},true);
function hoverDirectory(g,x,y){
  const selected=g.nodes.map(n=>n.n);
  const target=document.elementsFromPoint(x,y).filter(node=>!selected.some(el=>el.contains(node)))
    .map(node=>node.closest('[data-board-entry]')).find(Boolean);
  const dest=target?.dataset.folder==='1'?target:null;
  if(g.dest===dest)return;
  clearTimeout(g.timer);g.dest?.classList.remove('drop-ready');g.dest=dest;g.ready=false;
  if(dest&&!selected.some(el=>el.contains(dest)))g.timer=setTimeout(()=>{
    if(directoryGesture!==g||!dest.isConnected)return;
    g.ready=true;dest.classList.add('drop-ready');
  },550);
}
document.addEventListener('pointermove',e=>{
  const g=directoryGesture;if(!g||e.pointerId!==g.index)return;
  const dx=e.clientX-g.startX,dy=e.clientY-g.startY;
  if(!g.moved&&Math.hypot(dx,dy)<4)return;
  g.moved=true;
  if(!g.id){const c=directoryCamera();c.x=g.camera.x+dx;c.y=g.camera.y+dy;setBoardCamera();return}
  if(g.resize){
    g.w=Math.round(Math.max(180,Math.min(900,g.width+dx/g.zoom)));g.h=Math.round(Math.max(90,Math.min(640,g.height+dy/g.zoom)));
    g.t.style.width=g.w+'px';g.t.style.minHeight=g.h+'px';
  }else{for(const n of g.nodes){n.n.style.left=n.left+dx/g.zoom+'px';n.n.style.top=n.top+dy/g.zoom+'px'}hoverDirectory(g,e.clientX,e.clientY)}
});
function finishBoardGesture(e){
  const g=directoryGesture;if(!g||g.index!==e.pointerId)return;
  clearTimeout(g.timer);g.dest?.classList.remove('drop-ready');directoryGesture=null;if(g.t.hasPointerCapture(e.pointerId))g.t.releasePointerCapture(e.pointerId);
  if(!g.moved)return;
  if(e.type!=='pointerup'){if(!g.id)directoryViewState().camera=g.camera;render();return}
  if(!g.id){storeDirectoryView();return}
  if(g.ready&&g.dest){
    try{
      placeDirectorySelection(model,{kind:boardKind(),roots:g.nodes.map(n=>n.id),cut:true},g.dest.dataset.boardEntry,uid);
      directoryViewState().opened.add(g.dest.dataset.boardEntry);storeDirectoryView();revealDirectory(boardKind(),g.dest.dataset.boardEntry);
      save();notify('已移入「'+boardEntry(g.dest.dataset.boardEntry).name+'」');
    }catch(err){notify(err.message)}
    render();return;
  }
  if(g.resize)Object.assign(boardEntry(g.id).boardLayout??={},{width:g.w,height:g.h});
  else for(const n of g.nodes)Object.assign(boardEntry(n.id).boardLayout??={},{x:Math.round(n.x+(e.clientX-g.startX)/g.zoom),y:Math.round(n.y+(e.clientY-g.startY)/g.zoom)});
  save();render();
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(event,finishBoardGesture);
document.addEventListener('contextmenu',e=>{
  const el=e.target.closest('[data-board-entry]'),port=e.target.closest('.directory-port');
  if((!el&&!port)||e.target.closest('[data-task],[data-vertex]'))return;
  e.preventDefault();e.stopImmediatePropagation();
  const kind=boardKind(),id=el?.dataset.boardEntry??boardScope();
  showDirectoryMenu(kind,el?.dataset.folder==='0'?'chain':id?'folder':'root',id,e.clientX,e.clientY);
  if(cardClipboard?.directory&&cardClipboard.kind===kind&&(!el||el.dataset.folder==='1'))
    canvasMenu.insertAdjacentHTML('beforeend',button('board-paste','粘贴到这里',id||''));
},true);
