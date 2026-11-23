'use strict';
let taskLevel=null, taskOpen=new Set(), taskTrail=[], taskCamera={x:24,y:24,zoom:1};
function enterProject(id){
  spaceId=id;view=id?'task-canvas':'canvas';
  taskLevel=null;taskTrail=[];taskOpen.clear();taskPan=null;taskCamera={x:24,y:24,zoom:1};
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
  const owner=model.people.find(p=>p.id===c.person);
  const issue=taskIssue(c);
  const flag=issue|| (stats.blocked?stats.blocked+' 处子任务阻塞':stats.pct===100?'已完成':stats.pct?'进行中':'待开始');
  const ownerText=owner?owner.name+(owner.status==='已离队'?'（已离队）':''):'待分配';
  return '<article class="tc-node '+(expanded&&branches.length?'tc-group ':'')+(issue?'tc-blocked':'')+'" data-task="'+h(c.id)+'">'+
    '<div class="tc-heading"><button class="tc-face" data-act="tc-toggle" data-id="'+h(c.id)+'" aria-expanded="'+expanded+'"><small>'+stats.pct+'% · '+h(flag)+'</small><strong>'+h(c.name)+'</strong></button>'+
    '<button type="button" class="tc-focus" data-act="tc-focus" data-id="'+h(c.id)+'" title="聚焦此任务" aria-label="聚焦'+h(c.name)+'">⛶</button>'+'</div>'+progressStrip(stats)+
    '<div class="tc-meta">'+'<button type="button" class="tc-person" data-act="tc-owner" data-id="'+h(c.id)+'" title="分配负责人">'+uiIcon('person')+h(ownerText)+'</button>'+(c.due?'<time>截止 '+h(c.due)+'</time>':'')+'</div>'+
    (expanded?'<div class="tc-details"><p>'+h(c.note||'暂无备注')+'</p>'+tags(c.skills)+button('tc-edit','编辑任务',c.id)+' '+button('child','＋ 子任务',c.id)+'</div>'+branches.map(taskCanvasLane).join(''):'')+'</article>';
}
function taskCanvasLane(ch){
  return '<section class="tc-lane"><div class="tc-lane-name">'+h(ch.name)+'　'+button('new','＋ 任务',ch.id)+'</div><div class="tc-row">'+
    (ch.order.map(id=>taskCanvasNode(findCard(id))).join('<span class="tc-arrow" aria-hidden="true">→</span>')||'<small>暂无任务</small>')+'</div></section>';
}
function taskCanvasView(){
  const c=taskLevel?findCard(taskLevel):null,branches=c?children(c.id):[findChain(current().main)];
  const waiting=c?[]:localCards().filter(card=>!locationOf(card.id));
  const actions=button('tc-list','编排任务链')+button('space-edit','编辑项目',spaceId)+
    (c?button('tc-back','← 返回'):'')+'<div class="scale-tools" role="group" aria-label="任务画布缩放">'+
    '<button data-act="tc-minus" aria-label="缩小画布">−</button><output class="tc-scale"></output><button data-act="tc-plus" aria-label="放大画布">＋</button></div>'+
    button('tc-reset','视图复位');
  const head=pageHeading(current().name,projectSubtitle(current()),actions);
  const focused=c?'<header class="tc-context"><strong>'+h(c.name)+'</strong>'+button('tc-owner',h(nameOf(c.person)),c.id)+button('tc-edit','编辑任务',c.id)+button('child','＋ 子任务',c.id)+
    (c.due?'<time>截止 '+h(c.due)+'</time>':'')+'<span>'+summarize([c.id]).pct+'% · '+h(taskIssue(c)||'已分配')+'</span></header>':'';
  const leaf=c&&!branches.length?'<section class="tc-focus-detail">'+progressStrip(summarize([c.id]))+'<p>'+h(c.note||'暂无备注')+'</p>'+tags(c.skills)+'</section>':'';
  return head+focused+'<div class="tc-surface" tabindex="0" aria-label="任务链无限画布"><div class="tc-world">'+leaf+branches.map(taskCanvasLane).join('')+
    (waiting.length?'<section class="tc-lane"><div class="tc-lane-name">待编排</div><div class="tc-row">'+waiting.map(taskCanvasNode).join('')+'</div></section>':'')+'</div><div class="canvas-hint"><span class="legend-mastered">完成</span><span class="legend-exploring">待完成</span><span class="legend-vacant">阻塞</span></div></div>';
}
function applyTaskCamera(){
  const world=board.querySelector('.tc-world');if(!world)return;
  world.style.transform='translate('+taskCamera.x+'px,'+taskCamera.y+'px) scale('+taskCamera.zoom+')';
  board.querySelector('.tc-scale').textContent=Math.round(taskCamera.zoom*100)+'%';
}
function zoomTask(factor,x,y){
  const next=Math.max(0.05,Math.min(16,taskCamera.zoom*factor)),ratio=next/taskCamera.zoom;
  taskCamera={x:x-(x-taskCamera.x)*ratio,y:y-(y-taskCamera.y)*ratio,zoom:next};applyTaskCamera();
}
function chooseTaskOwner(id){
  const c=findCard(id);
  const people=model.people.filter(p=>p.status==='在队'||p.id===c.person);
  dialog.innerHTML='<form id="tc-assignment"><h2>'+h(c.name)+' · 负责人</h2><input type="hidden" name="task" value="'+h(id)+'">'+
    '<input type="search" placeholder="查找成员" aria-label="查找成员" class="tc-query"><div class="skill-roster">'+
    [['','待分配'],...people.map(p=>[p.id,p.name+' · '+p.status])].map(([value,name])=>
      '<label class="roster-row"><input type="radio" name="owner" value="'+h(value)+'" '+(value===c.person?'checked':'')+'>'+h(name)+'</label>').join('')+'</div>'+
    '<footer>'+button('cancel','取消')+'<button class="primary">保存</button></footer></form>';dialog.showModal();
}
function handleTaskCanvas(act,id){
  if(!act.startsWith('tc-'))return false;
  if(act==='tc-start'){
    if(!discardDraft())return true;
    enterProject(spaceId);
  }else if(act==='tc-list'){view='canvas';detail=null}
  else if(act==='tc-toggle'){if(!taskOpen.delete(id))taskOpen.add(id)}
  else if(act==='tc-focus'){
    taskTrail.push({level:taskLevel,open:taskOpen,camera:{...taskCamera}});
    taskLevel=id;taskOpen=new Set();taskCamera={x:24,y:24,zoom:1};
  }else if(act==='tc-back'){const before=taskTrail.pop();if(before){taskLevel=before.level;taskOpen=before.open;taskCamera=before.camera}}
  else if(act==='tc-reset'){taskCamera={x:24,y:24,zoom:1};applyTaskCamera();return true}
  else if(act==='tc-minus'||act==='tc-plus'){const surface=board.querySelector('.tc-surface');zoomTask(act==='tc-minus'?1/1.2:1.2,surface.clientWidth/2,surface.clientHeight/2);return true}
  else if(act==='tc-owner'){chooseTaskOwner(id);return true}
  else if(act==='tc-edit'){
    const c=findCard(id);
    dialog.innerHTML='<h2>'+h(c.name)+'</h2>'+editor(c);
    const form=dialog.querySelector('form');form.insertAdjacentHTML('beforeend',button('cancel','取消'));
    dialog.querySelector('.inside>.tools').remove();dialog.querySelectorAll('.inside>.jump').forEach(el=>el.remove());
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
  e.preventDefault();const box=surface.getBoundingClientRect();
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?surface.clientHeight:1);
  zoomTask(Math.exp(-Math.max(-280,Math.min(280,delta))*0.002),e.clientX-box.left,e.clientY-box.top);
},{passive:false});
let taskPan=null;
document.addEventListener('pointerdown',e=>{
  const surface=e.target.closest('.tc-surface');if(!surface||e.button!==0||!e.isPrimary||e.target.closest('button,input'))return;
  surface.setPointerCapture(e.pointerId);taskPan={surface,id:e.pointerId,x:e.clientX-taskCamera.x,y:e.clientY-taskCamera.y};
});
document.addEventListener('pointermove',e=>{
  if(taskPan?.id!==e.pointerId)return;
  taskCamera.x=e.clientX-taskPan.x;taskCamera.y=e.clientY-taskPan.y;applyTaskCamera();
});
for(const kind of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(kind,e=>{if(taskPan?.id===e.pointerId)taskPan=null});
document.addEventListener('keydown',e=>{if(view==='task-canvas'&&e.key==='Escape'&&!dialog.open&&taskTrail.length)handleTaskCanvas('tc-back')});
