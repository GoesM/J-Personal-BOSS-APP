'use strict';
let skillGesture=null, suppressSkillClick=null;
function scaleSkillCanvas(action){
  const surface=board.querySelector('.skill-surface'),net=surface?.querySelector('.skill-network');
  if(!net)return;
  const nodes=[...net.querySelectorAll(':scope > [data-vertex]')];
  if(action==='skill-reset'){
    // Restore a readable scale even when one distant card makes fit-to-all tiny.
    const anchor=nodes.find(el=>el.dataset.vertex===selectedSkill)||nodes[0];
    skillZoom=1;
    cameraX=anchor?24-anchor.offsetLeft:0;cameraY=anchor?24-anchor.offsetTop:0;
    applyCamera();return;
  }
  if(action==='skill-fit'&&nodes.length){
    const left=Math.min(...nodes.map(el=>el.offsetLeft))-20,top=Math.min(...nodes.map(el=>el.offsetTop))-20;
    const width=Math.max(...nodes.map(el=>el.offsetLeft+el.offsetWidth))+20-left;
    const height=Math.max(...nodes.map(el=>el.offsetTop+el.offsetHeight))+20-top;
    skillZoom=Math.max(0.005,Math.min(1,surface.clientWidth/width,surface.clientHeight/height));
    cameraX=(surface.clientWidth-width*skillZoom)/2-left*skillZoom;
    cameraY=(surface.clientHeight-height*skillZoom)/2-top*skillZoom;
    applyCamera();return;
  }
  zoomAt(Math.round((skillZoom+(action==='skill-plus'?0.15:-0.15))*100)/100,surface.clientWidth/2,surface.clientHeight/2);
}
document.addEventListener('wheel',e=>{
  const surface=e.target.closest('.skill-surface');if(!surface||view!=='skills')return;
  if(e.target.closest('.skill-roster'))return;
  e.preventDefault();if(skillGesture||!e.deltaY)return;
  const bounds=surface.getBoundingClientRect(),unit=e.deltaMode===1?16:e.deltaMode===2?surface.clientHeight:1;
  const factor=Math.exp(-Math.max(-280,Math.min(280,e.deltaY*unit))*0.002);
  zoomAt(skillZoom*factor,e.clientX-bounds.left,e.clientY-bounds.top);
},{passive:false});
document.addEventListener('change',e=>{
  if(!e.target.matches('[data-owner]')||view!=='skills'||!rosterSkill)return;
  const p=model.people.find(p=>p.id===e.target.dataset.owner);
  const scroll=dialog.querySelector('.skill-roster').scrollTop;
  const role=skillRoles.find(r=>r.field===rosterField);
  if(!skillIndex.stats.get(rosterSkill)[role.uniform]){render();return}
  skillIndex.assign(rosterSkill,p,e.target.checked,role.field);save();render();showRoster(rosterSkill);
  dialog.querySelector('.skill-roster').scrollTop=scroll;
  dialog.querySelector('[data-owner="'+CSS.escape(p.id)+'"]')?.focus({preventScroll:true});
});
function endGesture(cancel){
  const g=skillGesture;if(!g)return;
  skillGesture=null;
  if(g.el.hasPointerCapture(g.pointer))g.el.releasePointerCapture(g.pointer);
  g.net.classList.remove('moving','panning');g.card?.classList.remove('moving');
  g.net.querySelector('.link-target')?.classList.remove('link-target');
  g.net.querySelector('.link-preview')?.remove();
  if(!g.net.isConnected)return;
  if(!g.moved){
    if(!cancel&&g.kind==='pan'&&source)handleSkillClick('skill-stop');
    return;
  }
  suppressSkillClick=g.pointer;
  if(g.kind==='resize'){
    if(!cancel){model.skills[g.id].cardSize=g.size;save()}
    render();return;
  }
  if(g.kind==='move'){
    if(!cancel){
      const skill=model.skills[g.id];
      skill.x+=Math.round(parseFloat(g.card.style.left)-g.left);
      skill.y+=Math.round(parseFloat(g.card.style.top)-g.top);save();
    }
    render();
  }else if(g.kind==='wire' && !cancel && g.target)connectSkills(g.id,g.target);
}
document.addEventListener('pointerdown',e=>{
  suppressSkillClick=null;
  const surface=e.target.closest('.skill-surface');
  if(e.target.closest('.quick-role,.frame-control,.frame-detail,.empty-level'))return;
  if(!surface||e.button!==0||!e.isPrimary||skillGesture)return;
  const port=e.target.closest('.skill-port'),face=e.target.closest('.skill-face');
  const resize=e.target.closest('.skill-resize');
  const card=(resize||port||face)?.closest('[data-vertex]');
  if((card&&source&&!port)||e.target.closest('.skill-wires [data-act]'))return;
  const net=surface.querySelector('.skill-network'),el=resize||port||face||surface;
  const kind=resize?'resize':port?'wire':card?'move':'pan';
  skillGesture={kind,card,net,surface,el,id:card?.dataset.vertex,pointer:e.pointerId,
    x:e.clientX,y:e.clientY,cameraX,cameraY,
    width:card?.offsetWidth,height:card?.offsetHeight,left:card?.offsetLeft,top:card?.offsetTop,moved:false,target:null};
  el.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove',e=>{
  const g=skillGesture;if(!g||e.pointerId!==g.pointer)return;
  if(!g.net.isConnected){endGesture(true);return}
  const dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(!g.moved&&Math.hypot(dx,dy)<6)return;
  g.moved=true;e.preventDefault();
  if(g.kind==='pan'){g.net.classList.add('panning');cameraX=g.cameraX+dx;cameraY=g.cameraY+dy;applyCamera();return}
  if(g.kind==='resize'){
    const width=Math.min(900,Math.max(180,Math.round(g.width+dx/skillZoom)));
    const height=Math.min(640,Math.max(64,Math.round(g.height+dy/skillZoom)));
    g.size={width,height};g.card.style.width=width+'px';g.card.style.minHeight=height+'px';
    layoutSkillFrames();drawSkillLines();return;
  }
  const box=g.surface.getBoundingClientRect();
  const scrollStep=(v,lo,hi)=>v<lo+20?-14:v>hi-20?14:0;
  cameraX-=scrollStep(e.clientX,box.left,box.right);cameraY-=scrollStep(e.clientY,box.top,box.bottom);applyCamera();
  if(g.kind==='move'){
    g.card.classList.add('moving');
    const left=g.left+(dx+g.cameraX-cameraX)/skillZoom;
    const top=g.top+(dy+g.cameraY-cameraY)/skillZoom;
    g.card.style.left=left+'px';g.card.style.top=top+'px';
    drawSkillLines();
  }else{
    let preview=g.net.querySelector('.link-preview');
    if(!preview){preview=document.createElementNS('http://www.w3.org/2000/svg','path');preview.setAttribute('class','link-preview');g.net.querySelector('svg').append(preview)}
    const area=g.net.getBoundingClientRect(),port=g.el.getBoundingClientRect();
    const startX=(port.left+port.width/2-area.left)/skillZoom,startY=(port.top+port.height/2-area.top)/skillZoom;
    preview.setAttribute('d','M '+startX+' '+startY+' L '+(e.clientX-area.left)/skillZoom+' '+(e.clientY-area.top)/skillZoom);
    const over=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-vertex]');
    g.target=over&&over!==g.card?over.dataset.vertex:null;
    g.net.querySelector('.link-target')?.classList.remove('link-target');if(g.target)over.classList.add('link-target');
  }
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>{
  if(skillGesture?.pointer===e.pointerId)endGesture(type!=='pointerup');
});
document.addEventListener('click',e=>{
  if(suppressSkillClick!==null&&e.pointerId===suppressSkillClick){suppressSkillClick=null;e.preventDefault();e.stopImmediatePropagation()}
},true);
document.addEventListener('keydown',e=>{
  if(view!=='skills'||dialog.open||e.isComposing)return;
  if(e.key==='Escape'){
    if(skillGesture){endGesture(true);return}
    if(source){handleSkillClick('skill-stop');return}
    if(skillSearch){skillSearch='';render();board.querySelector('#skill-search').focus();return}
    if(skillLevel)returnLevel();else if(selectedSkill&&expandedSkills.has(selectedSkill))toggleFrame(selectedSkill);
  }
  if(e.key==='Enter'&&e.target.id==='skill-search'){
    const first=board.querySelector('[data-act=skill-find]');if(first){e.preventDefault();first.click()}
  }
});
