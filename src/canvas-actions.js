'use strict';

const cardSelector='[data-task],[data-vertex]';
let pickedCard=null,cardClipboard=null;
const viewWrites=new Map();
let viewWriteTimer;
function teamCanvasKey(){return JSON.stringify([session.dir,session.active])}
function canvasKey(kind){return JSON.stringify(['leader.canvas',teamCanvasKey(),kind,kind==='task'?spaceId:treeFolder])}
function canvasKind(){return view==='skills'?'skill':(view==='task-canvas'||view==='project-board'&&boardTaskActive)?'task':null}
function fitCanvasContent(world,elements,emptyCamera){
  const surface=world.parentElement,width=surface.clientWidth,height=surface.clientHeight;
  if(!elements.length||!width||!height)return emptyCamera;
  // Measure the laid-out scene at native scale. A far-away or highly zoomed
  // camera otherwise loses precision when converting screen bounds back to canvas units.
  const previous=world.style.transform;
  world.style.transform='none';
  try{
    const origin=world.getBoundingClientRect(),viewport=surface.getBoundingClientRect();
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(const element of elements){
      const box=element.getBoundingClientRect();
      left=Math.min(left,box.left);top=Math.min(top,box.top);
      right=Math.max(right,box.right);bottom=Math.max(bottom,box.bottom);
    }
    const pad=Math.min(48,Math.min(width,height)*0.05);
    const zoom=Math.min(1,(width-2*pad)/Math.max(1,right-left),(height-2*pad)/Math.max(1,bottom-top));
    return {
      zoom,
      x:viewport.left+surface.clientLeft+width/2-origin.left-((left+right)/2-origin.left)*zoom,
      y:viewport.top+surface.clientTop+height/2-origin.top-((top+bottom)/2-origin.top)*zoom
    };
  }finally{world.style.transform=previous}
}
function flushCanvasViews(){
  clearTimeout(viewWriteTimer);
  try{for(const [key,value] of viewWrites)localStorage.setItem(key,value)}catch{}
  viewWrites.clear();
}
window.addEventListener('pagehide',flushCanvasViews);
function rememberCanvasView(kind,level,camera,open){
  const key=canvasKey(kind);
  viewWrites.set(key,JSON.stringify(level));
  viewWrites.set(key+JSON.stringify(level),JSON.stringify({camera,open:[...open]}));
  clearTimeout(viewWriteTimer);viewWriteTimer=setTimeout(flushCanvasViews,180);
}
function canvasPreference(key){
  try{return JSON.parse(viewWrites.get(key)??localStorage.getItem(key))}catch{return null}
}
function validCanvasId(kind,id){
  return typeof id==='string'&&(kind==='skill'?Object.hasOwn(model.skills,id):findCard(id)?.space===spaceId);
}
function lastCanvasLevel(kind){
  const id=canvasPreference(canvasKey(kind));return validCanvasId(kind,id)?id:null;
}
function readCanvasView(kind,level){
  const saved=canvasPreference(canvasKey(kind)+JSON.stringify(level)),c=saved?.camera;
  if(!c||![c.x,c.y,c.zoom].every(Number.isFinite)||c.zoom<=0||c.zoom>(kind==='skill'?64:16)||!Array.isArray(saved.open))return null;
  return {camera:c,open:saved.open.filter(id=>validCanvasId(kind,id))};
}

function visiblePickedCard(){
  const kind=canvasKind();
  if(!kind||pickedCard?.key!==canvasKey(kind))return null;
  const attr=kind==='skill'?'data-vertex':'data-task';
  return board.querySelector('['+attr+'="'+CSS.escape(pickedCard.id)+'"]');
}
let pickedCards=new Set(),selectionScope='';
function cardSelectionScope(kind){return kind?JSON.stringify([canvasKey(kind),kind==='skill'?skillLevel:view==='project-board'?null:taskLevel]):''}
function paintCardSelection(){
  closeCanvasMenu();
  const kind=canvasKind(),scope=cardSelectionScope(kind);
  if(scope!==selectionScope){pickedCards.clear();selectionScope=scope;pickedCard=null}
  const cut=kind&&cardClipboard?.kind===kind&&cardClipboard.team===teamCanvasKey()&&cardClipboard.cut?new Set(cardClipboard.roots):null;
  const visible=new Set();
  for(const el of board.querySelectorAll(cardSelector)){
    const id=el.dataset.vertex??el.dataset.task;
    visible.add(id);
    el.classList.toggle('canvas-picked',pickedCards.has(id));
    el.classList.toggle('canvas-cut',!!cut?.has(id));
  }
  pickedCards=new Set([...pickedCards].filter(id=>visible.has(id)));
  const id=[...pickedCards].at(-1);
  pickedCard=id&&kind?{key:canvasKey(kind),id}:null;
}
function pickCardElement(el,toggle=false){
  const kind=canvasKind(),id=el?.dataset.vertex??el?.dataset.task;
  if(!kind)return;
  const scope=cardSelectionScope(kind);
  if(!toggle||selectionScope!==scope)pickedCards.clear();
  selectionScope=scope;
  if(id&&(!toggle||!pickedCards.delete(id)))pickedCards.add(id);
  paintCardSelection();
}
document.addEventListener('pointerdown',e=>{
  const surface=e.target.closest('.skill-surface,.tc-surface,.atlas-task-world');
  if(e.button!==0||!surface||e.target.closest('.skill-rename'))return;
  const el=e.target.closest(wireSelector)?null:e.target.closest(cardSelector);
  if(view==='project-board'){boardTaskActive=!!el;if(el)spaceId=findCard(el.dataset.task).space}
  clearCanvasWire();
  if(el){entrySelection.clear();paintDirectorySelection()}
  if(e.ctrlKey&&el){
    e.preventDefault();e.stopImmediatePropagation();surface.focus({preventScroll:true});pickCardElement(el,true);
  }else if(!el||!el.dataset.task||pickedCards.size<2||!pickedCards.has(el.dataset.task))pickCardElement(el);
},true);
document.addEventListener('click',e=>{
  if(e.ctrlKey&&!e.target.closest('.skill-rename')&&e.target.closest('.skill-surface [data-vertex], .tc-surface [data-task],.atlas-task-world [data-task]')){e.preventDefault();e.stopImmediatePropagation()}
},true);
document.addEventListener('focusin',e=>{
  if(e.target.closest(wireSelector))return;
  clearCanvasWire();const el=e.target.closest(cardSelector);
  if(el&&!pickedCards.has(el.dataset.vertex??el.dataset.task))pickCardElement(el);
});
function selectedTaskRoots(){
  return [...pickedCards].filter(id=>{
    for(let parent=taskGraph.get(id)?.parent;parent;parent=taskGraph.get(parent).parent)if(pickedCards.has(parent))return false;
    return true;
  });
}
function copyCanvasCard(kind,id){
  const skill=kind==='skill',roots=skill?skillTransferRoots(pickedCards):selectedTaskRoots();
  const ids=new Set(roots.flatMap(key=>skill?skillIndex.subtree(key):[...taskSubtree(key)]));
  const edges=(skill?model.skillEdges:model.taskEdges).filter(e=>ids.has(e.from)&&ids.has(e.to));
  const data=skill?{
    cards:[...ids].map(key=>({key,card:model.skills[key]})),
    members:model.people.map(p=>({id:p.id,...Object.fromEntries(skillRoles.map(r=>[r.field,(p[r.field]||[]).filter(key=>ids.has(key))]))}))
  }:{
    cards:[...ids].map(key=>({key,card:findCard(key)})),chains:model.chains.filter(chain=>ids.has(chain.parent))
  };
  cardClipboard=structuredClone({team:teamCanvasKey(),kind,root:roots[0],roots,edges,...data});
  paintCardSelection();notify(roots.length>1?'已复制 '+roots.length+(skill?' 项技能':' 项任务'):'已复制「'+data.cards[0].card.name+'」');
}
function pasteCanvasCard(kind,anchor,folder=treeFolder,level=skillLevel){
  if(!cardClipboard||cardClipboard.team!==teamCanvasKey()||cardClipboard.kind!==kind)return;
  if(kind==='task'){pasteTaskSelection(anchor);return}
  if(cardClipboard.cut){
    const {roots}=cardClipboard;
    if(roots.includes(anchor)){notify('请选择其他技能，或点击目标画布空白处粘贴到本层。');return}
    const dest=anchor??level;
    try{
      if(!moveSkills(roots,dest,folder)){notify('已在当前目录。请选择目标技能，或进入目标画布后粘贴。');return}
    }catch(err){notify(err.message);return}
    cardClipboard=null;save();render();notify('已移入「'+(dest?model.skills[dest].name:'团队根画布')+'」');return;
  }
  const clip=structuredClone(cardClipboard);
  const ids=new Map(clip.cards.map(({key})=>[key,uid()])),root=ids.get(clip.root);
  const edges=clip.edges.map(e=>({...e,from:ids.get(e.from),to:ids.get(e.to)}));
  if(kind==='skill'){
    const duplicateBeside=clip.roots.includes(anchor)||clip.lastPasted===anchor;
    const parent=anchor?(duplicateBeside?model.skills[anchor].parent??null:anchor):level;
    if(parent&&model.skills[parent].document){notify('不能粘贴到文档内。请先转为普通技能或选择其他位置。');return}
    preserveSkillLeafRoster(parent);
    const roots=new Set(clip.roots);
    for(const {key,card} of clip.cards){
      model.skills[ids.get(key)]=roots.has(key)?{...card,parent,directory:parent?null:folder,...nextSkillPosition(parent,folder)}:{...card,directory:null,parent:ids.get(card.parent)};
    }
    for(const record of clip.members){
      const p=model.people.find(person=>person.id===record.id);if(!p)continue;
      for(const role of skillRoles)for(const key of record[role.field])(p[role.field]??=[]).push(ids.get(key));
    }
    model.skillEdges.push(...edges);
  }
  save();render();
  const attr=kind==='skill'?'data-vertex':'data-task';
  const pasted=board.querySelector('['+attr+'="'+CSS.escape(root)+'"]');
  if(pasted)pickCardElement(pasted);
  cardClipboard.lastPasted=root;
  if(pasted)focusSkill(root);else if(anchor)focusSkill(anchor);
  notify(clip.roots.length>1?'已粘贴 '+clip.roots.length+' 项技能及子技能':'已粘贴「'+clip.cards[0].card.name+'」');
}
document.addEventListener('keydown',e=>{
  const kind=canvasKind();
  if(!kind||e.target.closest?.('.side')||dialog.open||e.isComposing||e.altKey||e.shiftKey||e.metaKey||taskPan||skillGesture)return;
  if(document.activeElement?.closest('input,textarea,select,[contenteditable=true]')||e.target.closest?.('input,textarea,select,[contenteditable=true]')||!getSelection().isCollapsed)return;
  const wire=e.target.closest?.(wireSelector)??board.querySelector('.wire-selected');
  if(wire&&e.key==='Delete'&&!e.ctrlKey){e.preventDefault();if(!e.repeat)deleteCanvasWire(wire);return}
  if(e.target.closest?.('.tc-wires,.skill-wires'))return;
  if(!e.ctrlKey&&e.target.closest?.('button,a,[role=button]')&&!e.target.closest(cardSelector))return;
  const card=e.target.closest?.(cardSelector);
  if(card&&!pickedCards.has(card.dataset.vertex??card.dataset.task))pickCardElement(card);
  const id=visiblePickedCard()?pickedCard.id:null,key=e.key.toLowerCase();
  if(!e.ctrlKey&&key==='delete'&&id){
    e.preventDefault();if(pickedCards.size>1){notify('请选择单张卡片后删除');return}
    if(!e.repeat){if(kind==='task')openDialog('remove',id);else handleSkillClick('skill-remove',id)}
  }else if(e.ctrlKey&&key==='x'&&id){
    e.preventDefault();if(e.repeat)return;
    const roots=kind==='skill'?skillTransferRoots(pickedCards):selectedTaskRoots();
    cardClipboard={kind,team:teamCanvasKey(),cut:true,roots};
    paintCardSelection();notify('已剪切 '+roots.length+' 项。选择目标卡或进入目标画布，再按 Ctrl+V。');
  }else if(e.ctrlKey&&key==='c'&&id){e.preventDefault();copyCanvasCard(kind,id)}
  else if(e.ctrlKey&&key==='v'&&cardClipboard?.team===teamCanvasKey()&&cardClipboard.kind===kind){
    e.preventDefault();if(!e.repeat)pasteCanvasCard(kind,id);
  }
});
function taskStatusButton(c){
  return button('tc-status',h(taskStatusText(c)),c.id,'tc-state '+taskStateStyles[taskGraph.get(c.id).status]);
}
function quickTaskStatus(id){
  const c=findCard(id),row=taskGraph.get(id);
  const body=row.children.length?'<p>父任务按子任务汇总。点击下列任务修改进度。</p>'+row.leaves.map(key=>button('tc-status',h(taskPathLabel(findCard(key))+' · '+taskStatusText(findCard(key))),key)).join(''):
    taskStateFields(c,row)+(row.waiting.length?'<p>等待前置任务完成：'+h(taskNames(row.waiting))+'</p>':'');
  dialog.innerHTML='<form id="quick-progress" data-id="'+h(id)+'"><h2>'+h(c.name)+' · 进度</h2>'+body+'<footer>'+
    button('cancel',row.children.length?'关闭':'取消')+(row.children.length?'':'<button class="primary">保存</button>')+'</footer></form>';
  if(!dialog.open)dialog.showModal();
}
document.addEventListener('submit',e=>{
  if(e.target.id!=='quick-progress')return;
  e.preventDefault();
  const f=e.target,c=findCard(f.dataset.id),row=taskGraph.get(c.id);
  if(row.children.length)return;
  const status=f.elements.status.value;
  if(!Object.hasOwn(taskStateStyles,status)||(row.waiting.length&&status!=='未开始')){notify('前置任务尚未完成，请选择「未开始」。');return}
  const reason=status==='阻塞'?f.elements.block.value.trim():'';
  if(status==='阻塞'&&!reason){f.elements.block.setCustomValidity('请填写阻塞原因');f.elements.block.reportValidity();return}
  applyCompletionTime(c,status,f);
  c.status=status;c.block=reason;save();dialog.close();render();
});
