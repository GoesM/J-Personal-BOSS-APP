'use strict';
let taskLevel=null, taskOpen=new Set(), taskTrail=[], taskCamera={x:24,y:24,zoom:1};
function enterProject(id){
  spaceId=id;view=id?'task-canvas':'canvas';
  taskLevel=null;taskTrail=[];taskOpen.clear();taskPan=null;taskLinkStart=null;taskCamera={x:24,y:24,zoom:1};
  detail=null;drag=null;linking=false;source=null;trayOpen=false;open.clear();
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
  enterProject(task.space);
  taskOpen.add(id);
  let chain=locationOf(id);
  while(chain?.parent){taskOpen.add(chain.parent);chain=locationOf(chain.parent)}
  render();locateTask(id);
}
function taskCanvasNode(c){
  const expanded=taskOpen.has(c.id),branches=children(c.id),stats=summarize([c.id]);
  const issue=taskIssue(c),flag=taskStatusText(c),ownerText=taskOwnerText(c);
  return '<article class="tc-node '+(expanded&&branches.length?'tc-group ':'')+(issue?'tc-blocked':'')+(taskLinkStart===c.id?' tc-link-origin':'')+'" data-task="'+h(c.id)+'">'+
    '<div class="tc-heading"><button class="tc-face" data-act="tc-toggle" data-id="'+h(c.id)+'" aria-expanded="'+expanded+'"><small>'+h(flag)+'</small><strong>'+h(c.name)+'</strong></button>'+
    '<button type="button" class="tc-port" data-act="tc-port" data-id="'+h(c.id)+'" title="连线：拖到另一张卡，或依次点击两张卡" aria-label="从'+h(c.name)+'连线">↗</button>'+
    '<button type="button" class="tc-focus" data-act="tc-focus" data-id="'+h(c.id)+'" title="聚焦此任务" aria-label="聚焦'+h(c.name)+'">⛶</button>'+'</div>'+progressStrip(stats)+
    '<div class="tc-meta">'+'<button type="button" class="tc-person" data-act="tc-owner" data-id="'+h(c.id)+'" title="分配负责人">'+uiIcon('person')+h(ownerText)+'</button>'+(c.due?'<time>截止 '+h(c.due)+'</time>':'')+'</div>'+
    (expanded?'<div class="tc-details"><p>'+h(c.note||'暂无备注')+'</p><div class="tc-detail-actions">'+taskCardTools(c)+'</div></div>'+branches.map(taskCanvasLane).join(''):'')+'</article>';
}
function taskCardTools(c){
  return button('tc-edit','编辑任务',c.id)+button('child','＋ 子任务',c.id)+button('tc-links','任务关系',c.id)+
    button('move','调整归属',c.id)+button('remove','删除',c.id,'danger');
}
function taskCanvasLane(ch){
  return '<section class="tc-lane"><div class="tc-lane-name">'+h(ch.name)+'　'+button('new','＋ 任务',ch.id)+'</div><div class="tc-row">'+
    (ch.order.map(id=>taskCanvasNode(findCard(id))).join('')||'<small>暂无任务</small>')+'</div></section>';
}
function taskCanvasView(){
  const c=taskLevel?findCard(taskLevel):null,branches=c?children(c.id):[findChain(current().main)];
  const waiting=c?[]:localCards().filter(card=>!locationOf(card.id));
  const actions=taskSearchControl()+button('tc-list','编排任务链')+button('tc-links','项目关系')+button('space-edit','编辑项目',spaceId)+
    (c?button('tc-back','← 返回'):'')+'<div class="scale-tools" role="group" aria-label="任务画布缩放">'+
    '<button data-act="tc-minus" aria-label="缩小画布">−</button><output class="tc-scale"></output><button data-act="tc-plus" aria-label="放大画布">＋</button></div>'+
    button('tc-reset','视图复位');
  const head=pageHeading(current().name,projectSubtitle(current()),actions);
  const focused=c?'<header class="tc-context"><strong>'+h(c.name)+'</strong>'+button('tc-owner',h(taskOwnerText(c)),c.id)+taskCardTools(c)+
    (c.due?'<time>截止 '+h(c.due)+'</time>':'')+'<span>'+h(taskStatusText(c))+'</span></header>':'';
  const leaf=c&&!branches.length?'<section class="tc-focus-detail">'+progressStrip(summarize([c.id]))+'<p>'+h(c.note||'暂无备注')+'</p></section>':'';
  const linkMode=taskLinkStart?'<div class="tc-link-hint">从「'+h(findCard(taskLinkStart)?.name)+'」连到哪张卡？'+button('tc-link-stop','取消')+'</div>':'';
  return head+focused+taskConflictBanner()+'<div class="tc-surface" tabindex="0" aria-label="任务链无限画布">'+linkMode+'<div class="tc-world"><svg class="tc-wires" aria-hidden="true"></svg>'+leaf+branches.map(taskCanvasLane).join('')+
    (waiting.length?'<section class="tc-lane"><div class="tc-lane-name">待编排</div><div class="tc-row">'+waiting.map(taskCanvasNode).join('')+'</div></section>':'')+'</div><div class="canvas-hint"><span class="legend-idle">未开始</span><span class="legend-exploring">推进中</span><span class="legend-vacant">阻塞</span><span class="legend-mastered">已完成</span></div></div>';
}
function applyTaskCamera(){
  const world=board.querySelector('.tc-world');if(!world)return;
  world.style.transform='translate('+taskCamera.x+'px,'+taskCamera.y+'px) scale('+taskCamera.zoom+')';
  if(!world.dataset.layout){
    layoutTaskCards(world);drawTaskEdges(world);world.dataset.layout='ready';
  }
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
function handleTaskCanvas(act,id){
  if(handleTaskLinkAction(act,id))return true;
  if(!act.startsWith('tc-'))return false;
  if(act==='tc-start'){
    if(!discardDraft())return true;
    enterProject(spaceId);
  }else if(act==='tc-list'){taskLinkStart=null;view='canvas';detail=null}
  else if(act==='tc-toggle'){if(taskLinkStart){pickTaskPort(id);return true}if(!taskOpen.delete(id))taskOpen.add(id)}
  else if(act==='tc-focus'){
    taskLinkStart=null;
    taskTrail.push({level:taskLevel,open:taskOpen,camera:{...taskCamera}});
    taskLevel=id;taskOpen=new Set();taskCamera={x:24,y:24,zoom:1};
  }else if(act==='tc-back'){taskLinkStart=null;const before=taskTrail.pop();if(before){taskLevel=before.level;taskOpen=before.open;taskCamera=before.camera}}
  else if(act==='tc-reset'){taskCamera={x:24,y:24,zoom:1};applyTaskCamera();return true}
  else if(act==='tc-minus'||act==='tc-plus'){const surface=board.querySelector('.tc-surface');zoomTask(act==='tc-minus'?1/1.2:1.2,surface.clientWidth/2,surface.clientHeight/2);return true}
  else if(act==='tc-owner'){chooseTaskOwner(id);return true}
  else if(act==='tc-edit'){
    const c=findCard(id);
    dialog.innerHTML='<h2>'+h(c.name)+'</h2>'+editor(c);
    const form=dialog.querySelector('form');form.insertAdjacentHTML('beforeend',button('cancel','取消'));
    dialog.querySelector('.inside>.tools')?.remove();dialog.querySelectorAll('.inside>.jump').forEach(el=>el.remove());
    dialog.showModal();return true;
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
document.addEventListener('pointerdown',e=>{
  const surface=e.target.closest('.tc-surface');
  if(!surface||e.button!==0||!e.isPrimary||taskPan)return;
  suppressTaskClick=null;
  const port=e.target.closest('.tc-port'),face=e.target.closest('.tc-face');
  if(!port&&!face&&e.target.closest('button,input,[data-act]'))return;
  if(face&&taskLinkStart)return;
  const target=port||face||surface,card=target.closest('[data-task]');
  taskPan={surface,target,card,id:e.pointerId,kind:port?'wire':face?'move':'pan',moved:false,
    x:e.clientX,y:e.clientY,left:card?.offsetLeft,top:card?.offsetTop,world:surface.querySelector('.tc-world'),camera:{...taskCamera}};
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
  if(g.kind==='move'){
    g.card.classList.add('tc-moving');
    g.card.style.left=(g.left+dx/taskCamera.zoom)+'px';g.card.style.top=(g.top+dy/taskCamera.zoom)+'px';
    drawTaskEdges(g.world);return;
  }
  const layers=g.world.querySelector('.tc-wires');
  let preview=layers.querySelector('.tc-wire-preview');
  if(!preview){preview=document.createElementNS('http://www.w3.org/2000/svg','path');preview.setAttribute('class','tc-wire-preview');layers.append(preview)}
  const rect=g.world.getBoundingClientRect(),z=taskCamera.zoom;
  preview.setAttribute('d','M '+(g.x-rect.left)/z+' '+(g.y-rect.top)/z+' L '+(e.clientX-rect.left)/z+' '+(e.clientY-rect.top)/z);
  const hovered=document.elementsFromPoint(e.clientX,e.clientY).find(el=>el.matches('[data-task]'));
  const next=hovered&&hovered!==g.card?hovered:null;
  if(next!==g.over){g.over?.classList.remove('tc-link-target');next?.classList.add('tc-link-target');g.over=next}
});
function finishTaskGesture(e){
  const g=taskPan;if(!g||g.id!==e.pointerId)return;
  taskPan=null;
  if(g.target.hasPointerCapture(g.id))g.target.releasePointerCapture(g.id);
  g.world.querySelector('.tc-wire-preview')?.remove();g.over?.classList.remove('tc-link-target');
  if(!g.moved||!g.world.isConnected)return;
  suppressTaskClick=g.id;
  const cancelled=e.type!=='pointerup';
  if(g.kind==='move'){
    if(!cancelled){
      const x=Number(g.card.dataset.localX)+parseFloat(g.card.style.left)-g.left;
      const y=Number(g.card.dataset.localY)+parseFloat(g.card.style.top)-g.top;
      findCard(g.card.dataset.task).canvasPosition={x:Math.round(x),y:Math.round(y)};
      save();
    }
    render();
  }else if(g.kind==='wire'&&!cancelled&&g.over){
    taskLinkStart=null;render();taskLinkEditor(-1,g.card.dataset.task,g.over.dataset.task);
  }
}
for(const kind of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(kind,finishTaskGesture);
document.addEventListener('click',e=>{
  if(suppressTaskClick!==null&&suppressTaskClick===e.pointerId){
    suppressTaskClick=null;e.preventDefault();e.stopImmediatePropagation();
  }
},true);
document.addEventListener('keydown',e=>{
  if(view!=='task-canvas'||e.key!=='Escape'||dialog.open)return;
  if(taskPan){finishTaskGesture({type:'pointercancel',pointerId:taskPan.id});return}
  if(taskLinkStart){taskLinkStart=null;render()}else if(taskTrail.length)handleTaskCanvas('tc-back');
});
