'use strict';
const agentDock=document.getElementById('agent-dock'),agentPane=document.getElementById('agent-pane');
const dockGrip=document.getElementById('agent-dock-grip'),dockReopen=document.getElementById('agent-dock-reopen');
const dockHeading=document.getElementById('agent-dock-title');
let mountedAgent=null;
const savedDockWidth=Number(localStorage.getItem('boss-agent-width'));
let preferredDockWidth=savedDockWidth>0?savedDockWidth:420;

function sizeAgentDock(){
  const max=Math.max(200,Math.min(760,window.innerWidth-460,Math.floor(window.innerWidth*.55)));
  const min=Math.min(300,max),width=Math.round(Math.max(min,Math.min(preferredDockWidth,max)));
  document.documentElement.style.setProperty('--agent-dock-width',width+'px');
  dockGrip.setAttribute('aria-valuemin',min);dockGrip.setAttribute('aria-valuemax',max);
  dockGrip.setAttribute('aria-valuenow',width);dockGrip.setAttribute('aria-valuetext',width+' 像素');
  return width;
}
function setDockWidth(width){
  preferredDockWidth=width;
  preferredDockWidth=sizeAgentDock();
}
function showAgentDock(){
  SkillInspector.suspend();
  sizeAgentDock();agentDock.hidden=false;dockReopen.hidden=true;
  document.body.classList.add('agent-dock-open');
  if(!agentPane.open)agentPane.show();
}
function hideAgentPane(){
  if(agentDock.classList.contains('skill-mode')){SkillInspector.hide();return}
  if(!mountedAgent)return;
  agentDock.hidden=true;dockReopen.hidden=false;
  document.body.classList.remove('agent-dock-open');
  dockReopen.focus({preventScroll:true});
}
function dismissAgentPane(){
  mountedAgent=null;panel=null;
  agentDock.hidden=true;dockReopen.hidden=true;
  document.body.classList.remove('agent-dock-open');
  if(agentPane.open)agentPane.close();
  agentPane.replaceChildren();
}
function resumeAgentPane(key){
  if(!mountedAgent||panel!==mountedAgent||panel.key!==key||
      panel.scope.active!==session.active||panel.scope.token!==session.token)return false;
  showAgentDock();
  panel.onWorkspaceChange?.();
  const target=agentPane.querySelector('textarea:not(:disabled):not([readonly])')||dockHeading;
  target.focus({preventScroll:true});
  return true;
}
function mountAgentPane(p,title){
  // Updating a form or receiving a response while hidden must keep the rail collapsed.
  const show=mountedAgent!==p||!agentPane.open||(!agentDock.hidden&&!agentDock.classList.contains('skill-mode'));
  mountedAgent=p;dockHeading.textContent=title;
  dockReopen.title='继续'+title;dockReopen.setAttribute('aria-label','展开'+title);
  const chat=agentPane.querySelector('.graph-chat');
  if(chat){
    const context=chat.querySelector('.chat-session'),compose=chat.querySelector('.chat-compose');
    const scroll=document.createElement('div');scroll.className='agent-thread-scroll';
    for(let node=context.nextElementSibling;node&&node!==compose;node=context.nextElementSibling)scroll.append(node);
    chat.insertBefore(scroll,compose);
  }
  if(show)showAgentDock();
}
function scrollAgentConversation(log){
  const scroll=log.closest('.agent-thread-scroll');
  if(scroll)scroll.scrollTop=scroll.scrollHeight;
}
document.getElementById('agent-dock-hide').addEventListener('click',hideAgentPane);
dockReopen.addEventListener('click',()=>{if(mountedAgent)resumeAgentPane(mountedAgent.key)});
agentPane.addEventListener('close',()=>{if(!agentPane.open&&mountedAgent)dismissAgentPane()});
agentDock.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!event.isComposing&&!event.defaultPrevented){event.preventDefault();hideAgentPane()}
  event.stopPropagation();
});
let dockDrag=null;
dockGrip.addEventListener('pointerdown',event=>{
  if(event.button!==0||dockDrag)return;
  event.preventDefault();dockGrip.focus({preventScroll:true});dockGrip.setPointerCapture(event.pointerId);
  dockDrag={id:event.pointerId,x:event.clientX,width:agentDock.offsetWidth};
  document.body.classList.add('agent-dock-resizing');
});
dockGrip.addEventListener('pointermove',event=>{
  if(dockDrag?.id===event.pointerId)setDockWidth(dockDrag.width+dockDrag.x-event.clientX);
});
dockGrip.addEventListener('lostpointercapture',()=>{
  if(!dockDrag)return;
  dockDrag=null;document.body.classList.remove('agent-dock-resizing');
  localStorage.setItem('boss-agent-width',preferredDockWidth);
});
dockGrip.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const width=event.key==='Home'?0:event.key==='End'?760:agentDock.offsetWidth+(event.key==='ArrowLeft'?16:-16);
  setDockWidth(width);localStorage.setItem('boss-agent-width',preferredDockWidth);
});
window.addEventListener('resize',sizeAgentDock);
sizeAgentDock();
