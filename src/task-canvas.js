'use strict';
const defaultTaskCamera=()=>({x:24,y:24,zoom:1});
let taskLevel=null,taskOpen=new Set(),taskCamera=defaultTaskCamera(),taskTrail=[],taskAncestry=[];
const taskViews=new Map();

function resetTaskCanvas(){
  spaceId=null;
  taskLevel=null;taskTrail=[];taskAncestry=[];taskViews.clear();taskOpen=new Set();taskCamera=defaultTaskCamera();
  clearTimeout(taskPan?.timer);taskPan=null;taskLinkStart=null;source=null;
}
function enterProject(id,restore=true){
  resetTaskCanvas();
  spaceId=id;view=id?'task-canvas':model?.spaces.some(item=>item.archivedAt)?'archives':'canvas';
  if(id&&restore)restoreTaskView(lastCanvasLevel('task'));
}
function restoreTaskView(level){
  const saved=readCanvasView('task',level);
  const previous=taskViews.get(level)??(saved&&{open:new Set(saved.open),camera:saved.camera});
  taskLevel=level;taskOpen=previous?.open??new Set();taskCamera=previous?.camera??defaultTaskCamera();taskLinkStart=null;
}
function navigateTask(level,remember){
  level=level||null;
  if(level===taskLevel)return;
  taskViews.set(taskLevel,{open:taskOpen,camera:{...taskCamera}});
  if(remember)taskTrail.push(taskLevel);
  else{
    const index=taskTrail.lastIndexOf(level);
    taskTrail.splice(Math.max(index,0));
  }
  restoreTaskView(level);
}
function reconcileTaskNavigation(){
  const live=new Set(localCards().map(card=>card.id));
  for(const id of taskViews.keys())if(id!==null&&!live.has(id))taskViews.delete(id);
  for(const state of [taskOpen,...Array.from(taskViews.values(),v=>v.open)])
    for(const id of state)if(!live.has(id))state.delete(id);
  taskTrail=taskTrail.filter(id=>id===null||live.has(id));
  if(taskLevel&&!live.has(taskLevel)){
    const parent=taskAncestry.findLast(id=>live.has(id))??null;
    navigateTask(parent,false);taskViews.delete(taskAncestry.at(-1));
  }
  if(taskLinkStart&&!live.has(taskLinkStart))taskLinkStart=null;
}
function locateTask(id){
  const el=board.querySelector('[data-task="'+CSS.escape(id)+'"] .tc-face');
  const surface=board.querySelector('.tc-surface');
  if(!el||!surface)return;
  const card=el.getBoundingClientRect(),frame=surface.getBoundingClientRect(),pad=20;
  if(card.left<frame.left+pad||card.right>frame.right-pad)taskCamera.x+=frame.left+pad-card.left;
  if(card.top<frame.top+pad||card.bottom>frame.bottom-pad)taskCamera.y+=frame.top+pad-card.top;
  applyTaskCamera();el.focus({preventScroll:true});
}
function openProjectTask(id){
  const task=findCard(id);if(!task)return;
  enterProject(task.space,false);
  taskOpen.add(id);
  let chain=locationOf(id);
  while(chain?.parent){taskOpen.add(chain.parent);chain=locationOf(chain.parent)}
  render();locateTask(id);
}
function taskOwnerButton(c){
  const owners=c.owners.map(id=>model.people.find(person=>person.id===id)).filter(Boolean);
  return '<button type="button" class="tc-person" data-act="tc-owner" data-id="'+h(c.id)+'" title="分配负责人">'+canvasPeople(owners,'待分配')+'</button>';
}
function taskDetails(c,focused=false){
  const row=taskGraph.get(c.id);
  const blocked=row.status==='阻塞'?row.blocked.map(id=>{const card=findCard(id);return (id===c.id?'':card.name+' · ')+card.block}):[];
  const note=c.note?'<div class="tc-note"><small>备注</small><p>'+h(c.note)+'</p></div>':'';
  const explanation=blocked.length?'<div class="tc-note tc-cause"><small>阻塞原因</small><p>'+h(blocked.join('\n'))+'</p></div>':'';
  return '<div class="tc-details">'+(row.status==='已完成'?'<small>'+completionLabel(row.completedAt)+'</small>':'')+note+explanation+'<div class="tc-detail-actions">'+
    button('tc-edit','编辑任务',c.id)+(focused?'':button('child','添加子任务',c.id))+'</div></div>';
}
function taskCanvasNode(c){
  const expanded=(view==='project-board'?atlasState().opened:taskOpen).has(c.id),branches=children(c.id),kids=taskGraph.get(c.id).children.length;
  const issue=taskIssue(c),summary=summarize([c.id]);
  const tone=taskProgressTone(taskCardCounts(summary));
  const name=h(c.name),id=h(c.id);
  return '<article class="tc-node '+(expanded?'tc-expanded ':'')+(expanded&&kids?'tc-group ':'')+(issue?'tc-blocked ':'')+
    (taskLinkStart===c.id?'tc-link-origin':'')+'" data-task="'+id+'"'+progressCardStyle(tone,!expanded&&c.cardSize)+'>'+
    '<div class="tc-heading"><div class="tc-title-block"><span class="tc-face-top">'+taskStatusButton(c)+
    (kids?'<small class="tc-child-count">'+kids+' 项子任务</small>':'')+'</span><button type="button" class="tc-face" data-act="tc-name" data-id="'+id+
    '" aria-label="修改任务名称：'+name+'" title="点击改名，拖动移动任务">'+
    '<strong>'+name+'</strong></button></div>'+
    canvasFrameActions(c.id,c.name,expanded,'task')+'</div>'+
    progressStrip(summary)+'<div class="tc-meta">'+taskOwnerButton(c)+taskDueButton(c)+'</div>'+
    (expanded?taskDetails(c)+branches.map(taskCanvasLane).join(''):
      '<button type="button" class="tc-resize" data-act="tc-size" data-id="'+id+'" aria-label="调整卡片尺寸" title="拖动调整尺寸，点击输入尺寸"></button>')+
    '<button type="button" class="tc-port" data-act="tc-port" data-id="'+id+'" title="拖到或点选另一张卡以连线" aria-label="从'+name+'连线"><i aria-hidden="true"></i></button></article>';
}
function taskCanvasLane(chain){
  if(!chain.order.length)return '';
  const name=chain.parent&&chain.name!=='子任务'?'<div class="tc-lane-name">'+h(chain.name)+'</div>':'';
  return '<section class="tc-lane" data-chain="'+h(chain.id)+'">'+name+'<div class="tc-row">'+chain.order.map(id=>taskCanvasNode(findCard(id))).join('')+'</div></section>';
}
function taskBreadcrumb(c){
  taskAncestry=[];
  for(let id=c?.id;id;id=taskGraph.get(id).parent)taskAncestry.unshift(id);
  if(!c)return '';
  const ancestors=[button('tc-path',h(current().name)),...taskAncestry.slice(0,-1).map(id=>button('tc-path',h(findCard(id).name),id))];
  return '<nav class="tc-path" aria-label="任务路径">'+button('tc-back','← 返回')+'<span class="tc-path-divider"></span>'+
    ancestors.map(crumb=>crumb+'<span aria-hidden="true">›</span>').join('')+'<button type="button" aria-current="page" data-act="tc-name" data-id="'+h(c.id)+'" title="点击修改任务名称"><strong>'+h(c.name)+'</strong></button></nav>';
}
function canvasMoreTools(controls){
  return '<div class="canvas-more"><button type="button" class="canvas-more-toggle" aria-expanded="false" aria-controls="canvas-more-tools">更多 ▾</button>'+
    '<div id="canvas-more-tools">'+controls+'</div></div>';
}
document.addEventListener('click',e=>{
  const toggle=e.target.closest('.canvas-more-toggle');
  if(toggle)toggle.ariaExpanded=String(toggle.ariaExpanded!=='true');
  else if(e.target.closest('#canvas-more-tools button'))e.target.closest('.canvas-more').firstElementChild.ariaExpanded='false';
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.isComposing)return;
  const toggle=e.target.closest?.('.canvas-more')?.querySelector('[aria-expanded="true"]');
  if(!toggle)return;
  e.preventDefault();e.stopImmediatePropagation();toggle.ariaExpanded='false';toggle.focus();
},true);
function taskCanvasView(){
  const c=taskLevel?findCard(taskLevel):null,branches=c?children(c.id):[findChain(current().main)];
  const waiting=c?[]:localCards().filter(card=>!locationOf(card.id));
  const space=current();
  const actions=taskSearchControl()+'<div class="scale-tools" role="group" aria-label="任务画布缩放">'+
    '<button data-act="tc-minus" aria-label="缩小画布">−</button><output class="tc-scale"></output><button data-act="tc-plus" aria-label="放大画布">＋</button></div>'+
    button('tc-reset','视图复位')+canvasMoreTools(canvasPeopleControl()+graphAssistantButton()+
      '<span data-dir-type="chain">'+button('dir-p-edit','编辑任务链',spaceId)+'</span>'+archiveButton(current()))+
    (c?button('child','＋ 新建子任务',c.id,'primary'):button('new','＋ 新建任务',current().main,'primary'));
  const focused=c?'<details class="tc-focus-info" '+(!taskGraph.get(c.id).children.length?'open':'')+'><summary>任务详情 <span>'+
    h(taskStatusText(c))+'</span></summary><div class="tc-focus-content"><div class="tc-meta">'+taskStatusButton(c)+taskOwnerButton(c)+
    taskDueButton(c)+'</div>'+taskDetails(c,true)+'</div></details>':'';
  const links=taskLinkStart?'<div class="tc-link-hint">从「'+h(findCard(taskLinkStart)?.name)+'」连到哪张卡？可点击卡片或查找任务。'+button('tc-link-stop','取消')+'</div>':'';
  const staging=waiting.length?'<section class="tc-lane"><div class="tc-lane-name">待编排</div><div class="tc-row">'+waiting.map(taskCanvasNode).join('')+'</div></section>':'';
  const empty=!waiting.length&&!branches.some(ch=>ch.order.length);
  return projectHeading(current(),actions)+directoryTrail('p',space.directory)+taskBreadcrumb(c)+focused+taskConflictBanner()+
    '<div class="tc-surface" tabindex="0" aria-label="任务链无限画布">'+links+'<div class="tc-world">'+
    '<svg class="tc-wires" role="group" aria-label="任务连线"></svg>'+branches.map(taskCanvasLane).join('')+staging+'</div>'+
    (empty?'<div class="tc-empty">'+(c?'暂无子任务':'暂无任务，点击上方「新建任务」开始')+'</div>':
    '<div class="canvas-hint"><span class="legend-idle">未开始</span><span class="legend-exploring">推进中</span><span class="legend-vacant">阻塞</span><span class="legend-mastered">已完成</span></div>')+'</div>';
}
function applyTaskCamera(){
  const world=board.querySelector('.tc-world');if(!world)return;
  world.style.transform='translate('+taskCamera.x+'px,'+taskCamera.y+'px) scale('+taskCamera.zoom+')';
  if(!world.dataset.layout){
    layoutTaskCards(world);drawTaskEdges(world);world.dataset.layout='ready';
  }
  rememberCanvasView('task',taskLevel,taskCamera,taskOpen);
  board.querySelector('.tc-scale').textContent=Math.round(taskCamera.zoom*100)+'%';
}
function zoomTask(factor,x,y){
  const next=Math.max(0.05,Math.min(16,taskCamera.zoom*factor)),ratio=next/taskCamera.zoom;
  taskCamera={x:x-(x-taskCamera.x)*ratio,y:y-(y-taskCamera.y)*ratio,zoom:next};applyTaskCamera();
}
function chooseTaskOwner(id){
  const c=findCard(id);
  dialog.innerHTML='<form id="tc-assignment"><h2>'+h(c.name)+' · 负责人</h2><input type="hidden" name="task" value="'+h(id)+'">'+
    '<input type="search" placeholder="查找成员" aria-label="查找成员" class="tc-query"><div class="skill-roster">'+taskOwnerChoices(c)+'</div>'+
    '<footer>'+button('cancel','取消')+'<button class="primary">保存</button></footer></form>';dialog.showModal();
}
function showTaskSize(id){
  const card=board.querySelector('[data-task="'+CSS.escape(id)+'"]');
  if(!card||taskOpen.has(id))return;
  const size=findCard(id).cardSize??{width:card.offsetWidth,height:Math.min(640,card.offsetHeight)};
  dialog.innerHTML='<form id="tc-size-form" data-id="'+h(id)+'"><h2>卡片尺寸</h2>'+
    field('宽度（像素）','<input name="width" type="number" min="180" max="900" step="1" required value="'+size.width+'">')+
    field('最小高度（像素）','<input name="height" type="number" min="64" max="640" step="1" required value="'+size.height+'">')+
    '<footer>'+button('tc-size-reset','恢复自动尺寸',id)+button('cancel','取消')+'<button class="primary">保存</button></footer></form>';
  dialog.showModal();
}
document.addEventListener('submit',e=>{
  if(e.target.id!=='tc-size-form')return;
  e.preventDefault();const form=e.target,card=findCard(form.dataset.id);
  if(!card||!form.reportValidity())return;
  card.cardSize={width:form.elements.width.valueAsNumber,height:form.elements.height.valueAsNumber};
  save();dialog.close();render();
});
function toggleTaskCard(id){
  if(taskLinkStart){pickTaskPort(id);return}
  const selector='[data-task="'+CSS.escape(id)+'"] > .tc-heading .tc-face';
  const anchor=board.querySelector(selector)?.getBoundingClientRect();
  if(!taskOpen.delete(id))taskOpen.add(id);
  render();
  const face=board.querySelector(selector);
  if(!face||!anchor)return;
  const next=face.getBoundingClientRect();
  taskCamera.x+=anchor.left-next.left;taskCamera.y+=anchor.top-next.top;
  applyTaskCamera();face.focus({preventScroll:true});
}
function handleTaskCanvas(act,id){
  if(handleTaskLinkAction(act,id))return true;
  if(!act.startsWith('tc-'))return false;
  if(act==='tc-name'){if(taskLinkStart)pickTaskPort(id);else renameTaskInline(id);return true}
  if(act==='tc-status'){quickTaskStatus(id);return true}
  if(act==='tc-toggle'){toggleTaskCard(id);return true}
  if(act==='tc-focus')navigateTask(id,true);
  else if(act==='tc-path')navigateTask(id,false);
  else if(act==='tc-back'&&taskLevel){
    const before=taskTrail.length?taskTrail.pop():taskGraph.get(taskLevel).parent;
    taskViews.set(taskLevel,{open:taskOpen,camera:{...taskCamera}});
    restoreTaskView(before);
  }else if(act==='tc-reset'){
    const world=board.querySelector('.tc-world');
    const content=world.querySelectorAll('[data-task],.tc-lane-name,g[data-act="tc-wire"]');
    taskCamera=fitCanvasContent(world,content,defaultTaskCamera());applyTaskCamera();
    return true;
  }else if(act==='tc-minus'||act==='tc-plus'){
    const surface=board.querySelector('.tc-surface');
    zoomTask(act==='tc-minus'?1/1.2:1.2,surface.clientWidth/2,surface.clientHeight/2);return true;
  }else if(act==='tc-owner'){chooseTaskOwner(id);return true}
  else if(act==='tc-size'){showTaskSize(id);return true}
  else if(act==='tc-size-reset'){delete findCard(id).cardSize;save();dialog.close()}
  else if(act==='tc-edit'){
    const c=findCard(id);dialog.innerHTML='<h2>'+h(c.name)+'</h2>'+editor(c);dialog.showModal();return true;
  }
  render();return true;
}
document.addEventListener('input',e=>{
  if(!e.target.matches('.tc-query'))return;
  const q=e.target.value.trim().toLocaleLowerCase();
  for(const row of dialog.querySelectorAll('.roster-row'))row.hidden=!row.textContent.toLocaleLowerCase().includes(q);
});
document.addEventListener('wheel',e=>{
  const surface=e.target.closest('.tc-surface');if(!surface)return;
  e.preventDefault();if(taskPan)return;const box=surface.getBoundingClientRect();
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?surface.clientHeight:1);
  zoomTask(Math.exp(-Math.max(-280,Math.min(280,delta))*0.002),e.clientX-box.left,e.clientY-box.top);
},{passive:false});

let taskPan=null,suppressTaskClick=null;
function plainTaskFace(target){
  if(target.closest('button,input,select,a,[data-act]'))return null;
  const card=target.closest('[data-task]');
  return card&&!card.classList.contains('tc-expanded')?card:null;
}
document.addEventListener('pointerdown',e=>{
  const surface=e.target.closest('.tc-surface,.atlas-task-world');
  if(!surface||e.button!==0||!e.isPrimary||taskPan)return;
  suppressTaskClick=null;
  const port=e.target.closest('.tc-port'),face=e.target.closest('.tc-face'),resize=e.target.closest('.tc-resize');
  if(!port&&!face&&!resize&&e.target.closest('button,input,[data-act]'))return;
  if(face&&taskLinkStart)return;
  const cardFace=face||plainTaskFace(e.target);
  const target=resize||port||cardFace||surface,card=target.closest('[data-task]');
  const inline=surface.matches('.atlas-task-world');
  if(inline&&!card)return;
  if(inline)spaceId=findCard(card.dataset.task).space;
  taskPan={surface,target,card,id:e.pointerId,kind:resize?'resize':port?'wire':cardFace?'move':'pan',moved:false,width:card?.offsetWidth,height:card?.offsetHeight,
    x:e.clientX,y:e.clientY,left:card?.offsetLeft,top:card?.offsetTop,world:inline?surface:surface.querySelector('.tc-world'),zoom:inline?directoryCamera().zoom:taskCamera.zoom,camera:{...taskCamera}};
  if(taskPan.kind==='move'){
    const ids=pickedCards.has(card.dataset.task)?selectedTaskRoots():[card.dataset.task];
    taskPan.group=ids.map(id=>{
      const node=surface.querySelector('[data-task="'+CSS.escape(id)+'"]');
      return {id,node,left:node.offsetLeft,top:node.offsetTop};
    });
  }
  target.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove',e=>{
  const g=taskPan;if(!g||e.pointerId!==g.id)return;
  const dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(!g.moved&&Math.hypot(dx,dy)<5)return;
  g.moved=true;e.preventDefault();
  if(g.kind==='pan'){
    taskCamera.x=g.camera.x+dx;taskCamera.y=g.camera.y+dy;applyTaskCamera();return;
  }
  if(g.kind==='resize'){
    const width=Math.max(180,Math.min(900,Math.round(g.width+dx/g.zoom)));
    const height=Math.max(64,Math.min(640,Math.round(g.height+dy/g.zoom)));
    g.size={width,height};g.card.style.width=width+'px';g.card.style.minHeight=height+'px';
    layoutTaskCards(g.world);drawTaskEdges(g.world,g.zoom);return;
  }
  if(g.kind==='move'){
    g.card.classList.add('tc-moving');
    for(const n of g.group){n.node.style.left=n.left+dx/g.zoom+'px';n.node.style.top=n.top+dy/g.zoom+'px'}
    const target=document.elementsFromPoint(e.clientX,e.clientY).filter(el=>!g.group.some(n=>n.node.contains(el)))
      .map(el=>el.closest('[data-task]')).find(el=>el&&g.surface.contains(el));
    if(target!==g.folder){
      clearTimeout(g.timer);g.folder?.classList.remove('task-drop-ready');g.ready=false;g.folder=target;
      if(target)g.timer=setTimeout(()=>{if(taskPan===g){target.classList.add('task-drop-ready');g.ready=true}},550);
    }
    drawTaskEdges(g.world,g.zoom);return;
  }
  const layers=g.world.querySelector('.tc-wires');
  let preview=layers.querySelector('.tc-wire-preview');
  if(!preview){preview=document.createElementNS('http://www.w3.org/2000/svg','path');preview.setAttribute('class','tc-wire-preview');layers.append(preview)}
  const rect=g.world.getBoundingClientRect(),z=g.zoom;
  const port=g.target.getBoundingClientRect();
  preview.setAttribute('d',taskWirePreview((port.left+port.width/2-rect.left)/z,(port.top+port.height/2-rect.top)/z,(e.clientX-rect.left)/z,(e.clientY-rect.top)/z));
  const hovered=document.elementsFromPoint(e.clientX,e.clientY).find(el=>el.matches('[data-task]'));
  const next=hovered&&hovered!==g.card?hovered:null;
  if(next!==g.over){g.over?.classList.remove('tc-link-target');next?.classList.add('tc-link-target');g.over=next}
});
function finishTaskGesture(e){
  const g=taskPan;if(!g||g.id!==e.pointerId)return;
  clearTimeout(g.timer);g.folder?.classList.remove('task-drop-ready');taskPan=null;
  if(g.target.hasPointerCapture(g.id))g.target.releasePointerCapture(g.id);
  g.world.querySelector('.tc-wire-preview')?.remove();g.over?.classList.remove('tc-link-target');
  if(!g.moved||!g.world.isConnected)return;
  suppressTaskClick=g.id;
  const cancelled=e.type!=='pointerup';
  if(g.kind==='resize'){
    if(!cancelled){findCard(g.card.dataset.task).cardSize=g.size;save()}
    render();return;
  }
  if(g.kind==='move'){
    if(!cancelled){
      if(g.ready&&g.folder){
        pasteTaskSelection(g.folder.dataset.task,{roots:g.group.map(n=>n.id),cut:true});render();return;
      }
      for(const {id,node,left,top} of g.group){
        const x=Number(node.dataset.localX)+parseFloat(node.style.left)-left,y=Number(node.dataset.localY)+parseFloat(node.style.top)-top;
        findCard(id).canvasPosition={x:Math.round(x),y:Math.round(y)};
      }
      save();
    }
    render();
  }else if(g.kind==='wire'&&!cancelled&&g.over){
    connectTasks(g.card.dataset.task,g.over.dataset.task);
  }
}
for(const kind of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(kind,finishTaskGesture);
document.addEventListener('click',e=>{
  if(suppressTaskClick!==null&&suppressTaskClick===e.pointerId){
    suppressTaskClick=null;e.preventDefault();e.stopImmediatePropagation();
  }
},true);
document.addEventListener('click',e=>{
  const card=plainTaskFace(e.target);
  if(card)toggleTaskCard(card.dataset.task);
});
document.addEventListener('keydown',e=>{
  if(view!=='task-canvas'||e.key!=='Escape'||dialog.open)return;
  if(cardClipboard?.kind==='task'&&cardClipboard.cut&&cardClipboard.team===teamCanvasKey()){cardClipboard=null;paintCardSelection();notify('已取消剪切');return}
  if(taskPan){finishTaskGesture({type:'pointercancel',pointerId:taskPan.id});return}
  if(taskLinkStart){taskLinkStart=null;render()}else if(taskLevel)handleTaskCanvas('tc-back');
});
