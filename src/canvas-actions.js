'use strict';

const cardSelector='[data-task],[data-vertex]';
let pickedCard=null,cardClipboard=null;
const viewWrites=new Map();
let viewWriteTimer;
function teamCanvasKey(){return JSON.stringify([session.dir,session.active])}
function canvasKey(kind){return JSON.stringify(['leader.canvas',teamCanvasKey(),kind,kind==='task'?spaceId:null])}
function canvasKind(){return view==='skills'?'skill':view==='task-canvas'?'task':null}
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
  if(!c||![c.x,c.y,c.zoom].every(Number.isFinite)||c.zoom<(kind==='skill'?0.005:0.05)||c.zoom>(kind==='skill'?64:16)||!Array.isArray(saved.open))return null;
  return {camera:c,open:saved.open.filter(id=>validCanvasId(kind,id))};
}

function visiblePickedCard(){
  const kind=canvasKind();
  if(!kind||pickedCard?.key!==canvasKey(kind))return null;
  const attr=kind==='skill'?'data-vertex':'data-task';
  return board.querySelector('['+attr+'="'+CSS.escape(pickedCard.id)+'"]');
}
function paintCardSelection(){
  closeCanvasMenu();
  const el=visiblePickedCard();
  board.querySelector('.canvas-picked')?.classList.remove('canvas-picked');
  el?.classList.add('canvas-picked');
  if(!el)pickedCard=null;
}
function pickCardElement(el){
  const kind=canvasKind();
  pickedCard=kind&&el?{key:canvasKey(kind),id:el.dataset.vertex??el.dataset.task}:null;
  paintCardSelection();
}
document.addEventListener('pointerdown',e=>{
  if(e.button===0&&e.target.closest('.skill-surface,.tc-surface')){
    clearCanvasWire();pickCardElement(e.target.closest(wireSelector)?null:e.target.closest(cardSelector));
  }
},true);
document.addEventListener('focusin',e=>{
  if(e.target.closest(wireSelector))return;
  clearCanvasWire();const el=e.target.closest(cardSelector);if(el)pickCardElement(el);
});
function copyCanvasCard(kind,id){
  const skill=kind==='skill',ids=skill?new Set(skillIndex.subtree(id)):taskSubtree(id);
  const edges=(skill?model.skillEdges:model.taskEdges).filter(e=>ids.has(e.from)&&ids.has(e.to));
  const data=skill?{
    cards:[...ids].map(key=>({key,card:model.skills[key]})),
    members:model.people.map(p=>({id:p.id,...Object.fromEntries(skillRoles.map(r=>[r.field,(p[r.field]||[]).filter(key=>ids.has(key))]))}))
  }:{
    cards:[...ids].map(key=>({key,card:findCard(key)})),chains:model.chains.filter(chain=>ids.has(chain.parent))
  };
  cardClipboard=structuredClone({team:teamCanvasKey(),kind,root:id,edges,...data});
  notify('已复制「'+data.cards[0].card.name+'」');
}
function pasteCanvasCard(kind,anchor){
  if(!cardClipboard||cardClipboard.team!==teamCanvasKey()||cardClipboard.kind!==kind)return;
  const clip=structuredClone(cardClipboard);
  const ids=new Map(clip.cards.map(({key})=>[key,uid()])),root=ids.get(clip.root);
  const edges=clip.edges.map(e=>({...e,from:ids.get(e.from),to:ids.get(e.to)}));
  if(kind==='skill'){
    const parent=anchor?(model.skills[anchor].parent??null):skillLevel;
    preserveSkillLeafRoster(parent);
    const pos=nextSkillPosition(parent);
    for(const {key,card} of clip.cards){
      model.skills[ids.get(key)]=key===clip.root?{...card,parent,...pos}:{...card,parent:ids.get(card.parent)};
    }
    for(const record of clip.members){
      const p=model.people.find(person=>person.id===record.id);if(!p)continue;
      for(const role of skillRoles)for(const key of record[role.field])(p[role.field]??=[]).push(ids.get(key));
    }
    model.skillEdges.push(...edges);
  }else{
    const members=new Set(model.people.map(p=>p.id));
    const cards=clip.cards.map(({key,card})=>{
      if(key===clip.root)delete card.canvasPosition;
      return {...card,id:ids.get(key),space:spaceId,owners:card.owners.filter(id=>members.has(id))};
    });
    const chains=model.chains.map(ch=>({...ch,order:[...ch.order]}));
    let dest=anchor?locationOf(anchor):taskLevel?children(taskLevel)[0]:findChain(current().main);
    if(dest)dest=chains.find(ch=>ch.id===dest.id);
    else if(!anchor&&taskLevel){
      dest={id:uid(),space:spaceId,parent:taskLevel,name:'子任务',order:[]};chains.push(dest);
    }
    if(dest)dest.order.splice(anchor?dest.order.indexOf(anchor)+1:dest.order.length,0,root);
    for(const ch of clip.chains)chains.push({...ch,id:uid(),space:spaceId,parent:ids.get(ch.parent),order:ch.order.map(key=>ids.get(key))});
    const candidate={...model,cards:[...model.cards,...cards],chains,taskEdges:[...model.taskEdges,...edges]};
    const graph=new TaskGraph(candidate);
    const blocked=cards.find(c=>!graph.get(c.id).children.length&&graph.get(c.id).conflict);
    if(blocked){fail('无法在此处保留「'+blocked.name+'」的状态。请先完成其前置任务，或粘贴到其他层级。');return}
    model=candidate;
  }
  save();render();
  const attr=kind==='skill'?'data-vertex':'data-task';
  pickCardElement(board.querySelector('['+attr+'="'+CSS.escape(root)+'"]'));
  if(kind==='skill')focusSkill(root);else locateTask(root);
  notify('已粘贴「'+clip.cards[0].card.name+'」');
}
document.addEventListener('keydown',e=>{
  const kind=canvasKind();
  if(!kind||dialog.open||e.isComposing||e.altKey||e.shiftKey||e.metaKey||taskPan||skillGesture)return;
  if(document.activeElement?.closest('input,textarea,select,[contenteditable=true]')||e.target.closest?.('input,textarea,select,[contenteditable=true]')||!getSelection().isCollapsed)return;
  const wire=e.target.closest?.(wireSelector)??board.querySelector('.wire-selected');
  if(wire&&e.key==='Delete'&&!e.ctrlKey){e.preventDefault();if(!e.repeat)deleteCanvasWire(wire);return}
  if(e.target.closest?.('.tc-wires,.skill-wires'))return;
  if(e.target.closest?.('button,a,[role=button]')&&!e.target.closest(cardSelector))return;
  const card=e.target.closest?.(cardSelector);
  if(card)pickCardElement(card);
  const id=visiblePickedCard()?pickedCard.id:null,key=e.key.toLowerCase();
  if(!e.ctrlKey&&key==='delete'&&id){
    e.preventDefault();if(!e.repeat){if(kind==='task')openDialog('remove',id);else handleSkillClick('skill-remove',id)}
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
