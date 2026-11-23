'use strict';

let model=null;
let spaceId=null, view='canvas', detail=null, linking=false, source=null, drag=null;
let open=new Set(), trayOpen=false, popup=null, messageTimer;
const board=document.getElementById('app'), dialog=document.getElementById('editor');
const findCard=id=>model.cards.find(c=>c.id===id);
const findChain=id=>model.chains.find(c=>c.id===id);
const children=id=>model.chains.filter(ch=>ch.parent===id);
const locationOf=id=>model.chains.find(ch=>ch.order.includes(id));
const current=()=>model?.spaces.find(s=>s.id===spaceId);
const localCards=()=>model.cards.filter(c=>c.space===spaceId);
const nameOf=id=>model.people.find(p=>p.id===id)?.name||'待分配';
const uid=()=>crypto.randomUUID();
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function button(act,label,id='',cls=''){return '<button type="button" class="'+cls+'" data-act="'+act+'" data-id="'+h(id)+'">'+label+'</button>'}
function notify(message){const el=document.getElementById('msg');el.textContent=message;clearTimeout(messageTimer);messageTimer=setTimeout(()=>el.textContent='',2800)}
function taskIssue(c){
  const person=model.people.find(p=>p.id===c.person);
  return [!person?'未分配负责人':person.status==='已离队'?'负责人已离队':'',c.block].filter(Boolean).join(' · ');
}
function summarize(ids){
  const leaves=[],issues=[];
  function visit(id){
    const c=findCard(id),reason=taskIssue(c);
    if(reason)issues.push({id,name:c.name,reason});
    const subs=children(id).flatMap(ch=>ch.order);
    if(subs.length){
      const start=leaves.length;
      for(const child of subs)visit(child);
      if(reason)leaves[start].markers.push(c.name+' · '+reason);
    }else leaves.push({id,name:c.name,pct:c.progress||0,reason,markers:[]});
  }
  for(const id of ids)visit(id);
  const total=leaves.reduce((sum,l)=>sum+l.pct,0),count=leaves.length;
  return {count,total,leaves,issues,blocked:issues.length,pct:count?Math.round(total/count):0};
}
function progressStrip(summary){
  return '<div class="task-progress" aria-label="按任务顺序显示进度">'+summary.leaves.map(leaf=>{
    const reason=leaf.reason?' · '+leaf.reason:'';
    const label=h([leaf.name+' · '+leaf.pct+'%'+reason,...leaf.markers].join(' / '));
    return '<span class="'+(reason?'blocked':'')+(leaf.markers.length?' has-marker':'')+'" style="--done:'+leaf.pct+'%" title="'+label+'" aria-label="'+label+'"></span>';
  }).join('')+'</div>';
}
function options(pairs,selected){return pairs.map(([v,n])=>'<option value="'+h(v)+'" '+(v===selected?'selected':'')+'>'+h(n)+'</option>').join('')}
function field(label,html){return '<label class="field">'+label+html+'</label>'}
function projectCard(c){return model.spaces.find(s=>s.id===c.space).type==='project'}
function tags(skills){return skills.map(id=>'<span class="skill">'+h(model.skills[id].name)+'</span>').join(' ')}
function openAncestors(c){
  let ch=locationOf(c.id);
  if(!ch)trayOpen=true;
  while(ch?.parent){open.add(ch.parent);ch=locationOf(ch.parent);if(!ch)trayOpen=true}
}
function allowedDest(card,chain){
  if(chain.space!==card.space)return false;
  let ch=chain;
  while(ch?.parent){if(ch.parent===card.id)return false;ch=locationOf(ch.parent)}
  return true;
}
function moveCard(id,destination,before){
  const c=findCard(id), dest=findChain(destination),old=locationOf(id);
  if(!c||!projectCard(c)||id===before)return;
  if(destination && (!dest||!allowedDest(c,dest))){notify('子链不能包含自己的上级任务');return}
  if(old)old.order=old.order.filter(item=>item!==id);
  if(dest){const pos=dest.order.indexOf(before);dest.order.splice(pos<0?dest.order.length:pos,0,id)}
  openAncestors(c);save();render();notify('已调整任务位置');
}
function blockers(c){
  return [c,...children(c.id).flatMap(ch=>ch.order.flatMap(id=>blockers(findCard(id))))].filter(c=>taskIssue(c));
}
function editor(c){
  const project=projectCard(c), aggregate=children(c.id).some(ch=>ch.order.length);
  let form=field('卡片名称','<input name="name" required maxlength="80" value="'+h(c.name)+'">')+
    field('负责人','<select name="person">'+options([['','待分配'],...model.people.map(p=>[p.id,p.name])],c.person)+'</select>')+
    field('所需技能','<span>'+Object.entries(model.skills).map(([id,n])=>'<label><input style="width:auto" type="checkbox" name="skill" value="'+h(id)+'" '+(c.skills.includes(id)?'checked':'')+'> '+h(n.name)+'</label> ').join('')+'</span>');
  if(project){
    if(!aggregate)form+=field('完成度（%）','<input type="number" name="progress" min="0" max="100" required value="'+c.progress+'">');
    form+=field('截止日期','<input type="date" name="due" value="'+h(c.due)+'">')+field('关键阻塞原因','<input name="block" maxlength="160" value="'+h(c.block)+'">');
  }
  form+=field('备注','<textarea name="note" rows="2">'+h(c.note)+'</textarea>');
  const issues=project&&aggregate?blockers(c).filter(b=>b.id!==c.id):[];
  const problems=issues.map(b=>button('jump','↳ '+h(b.name)+' · '+h(taskIssue(b)),b.id,'jump')).join('');
  return '<div class="inside">'+problems+'<form data-card="'+h(c.id)+'">'+form+'<button class="primary">保存详情</button></form>' +
    '<div class="tools">'+(project?button('child','＋ 子任务',c.id)+button('sub','＋ 子链',c.id)+button('move','调整位置',c.id):'')+button('remove','删除',c.id)+button('close','收起')+'</div></div>';
}
function node(c){
  const project=projectCard(c),s=project?summarize([c.id]):null;
  const pct=s?.pct||0, fill=taskIssue(c)?'#f0b9b1':pct===100?'#b8ddbe':pct===0?'#f7e7aa':'linear-gradient(90deg,#b8ddbe '+Math.max(0,pct-3)+'%,#f7e7aa '+Math.min(100,pct+3)+'%)';
  const flag=taskIssue(c)?'关键阻塞':s?.blocked?'含 '+s.blocked+' 处阻塞':pct===100?'已完成':pct?'进行中':'待开始';
  const head=project?'<span class="metric">'+pct+'%</span><span class="flag" >'+flag+'</span>':'';
  const facts='<span class="meta"><span class="'+(c.person?'':'missing')+'">'+uiIcon('person')+h(nameOf(c.person))+'</span>'+(c.due?' <span>'+uiIcon('calendar')+h(c.due.slice(5).replace('-','/'))+'</span>':'')+tags(c.skills)+'</span>';
  const branches=children(c.id);
  return '<article data-node="'+h(c.id)+'" class="node '+(detail===c.id?'expanded':'')+'" data-block="'+!!taskIssue(c)+'">'+(!linking&&detail!==c.id?'<span class="grip" title="拖动卡片" aria-hidden="true">⠿</span>':'')+'<button type="button" data-act="card" data-id="'+h(c.id)+'" class="face" aria-expanded="'+(detail===c.id)+'" style="--fill:'+(project?fill:'#e2ede1')+'">'+head+'<strong>'+h(c.name)+'</strong>'+facts+'</button>'+ (s?progressStrip(s):'')+
    (branches.length?button('branch',(open.has(c.id)?'▾ ':'▸ ')+branches.length+' 条子链',c.id,'branch-toggle'):'')+
    (detail===c.id?editor(c):'')+'</article>';
}
function cell(id){return '<div class="cell" data-cell="'+h(id)+'">'+node(findCard(id))+'</div>'}
function lane(ch){
  const parent=ch.parent?findCard(ch.parent):null;
  return '<section class="chain-group" data-chain="'+h(ch.id)+'"><div class="lane-head">'+(parent?'<small>'+h(parent.name)+' ↳</small>':'')+'<strong>'+h(ch.name)+'</strong>'+button('new','＋ 卡片',ch.id)+'</div>'+
    '<div class="card-row" data-dest="'+h(ch.id)+'">'+(ch.order.map(cell).join('')||'<span class="empty">将卡片拖到这里，或添加一张卡片</span>')+'</div>'+
    ch.order.filter(id=>open.has(id)&&children(id).length).map(id=>'<div class="child-chains" data-origin="'+h(id)+'">'+children(id).map(lane).join('')+'</div>').join('')+'</section>';
}
function projectView(){
  const waiting=localCards().filter(c=>!locationOf(c.id));
  return '<div class="bar"><strong>项目任务链</strong><div class="legend"><span><i style="background:#a5cfaa"></i>完成</span><span><i style="background:#f2da89"></i>待完成</span><span><i style="background:#dc8c82"></i>关键阻塞</span></div>'+'<div class="tools">'+button('tc-start','返回画布','','primary')+button('new','＋ 待编排卡片')+'</div>'+'</div><div class="surface" tabindex="0"><div class="tree">'+lane(findChain(current().main))+'</div></div>'+
    '<section class="tray" data-dest=""><div class="tools">'+button('tray',(trayOpen?'▾ ':'▸ ')+'待编排 · '+waiting.length)+'</div>'+(trayOpen?'<div class="card-row">'+(waiting.map(idCard=>cell(idCard.id)).join('')||'<span class="empty">先记录卡片，再拖入合适的链。</span>')+'</div>':'')+(trayOpen?waiting.filter(c=>open.has(c.id)).flatMap(c=>children(c.id).map(lane)).join(''):'')+'</section>';
}
function drawLines(){
  if(view==='skills')drawSkillLines();
  const tree=document.querySelector('.tree');
  if(!tree)return;
  tree.querySelector('.wires')?.remove();
  const base=tree.getBoundingClientRect();
  const wires=[...tree.querySelectorAll('[data-origin]')].map(el=>{
    const from=tree.querySelector('[data-node="'+CSS.escape(el.dataset.origin)+'"]').getBoundingClientRect(),to=el.getBoundingClientRect();
    const x=from.left-base.left+from.width/2,y=from.bottom-base.top,tx=to.left-base.left+1,ty=to.top-base.top;
    return '<path d="M '+x+' '+y+' V '+(ty-6)+' H '+tx+' V '+(ty+3)+'"/>';
  }).join('');
  tree.insertAdjacentHTML('afterbegin','<svg class="wires" aria-hidden="true" width="'+tree.scrollWidth+'" height="'+tree.scrollHeight+'">'+wires+'</svg>');
}
function render(){
  const surfaceId=view==='skills'?'skills:'+session.active:spaceId;
  const old=document.querySelector('.surface'),offset=old?.dataset.space===surfaceId?[old.scrollLeft,old.scrollTop]:[0,0];
  if(view==='skills')skillIndex=new SkillHierarchy(model);
  renderWorkspace();
  if(view==='skills'){showSkillResults();layoutSkillFrames()}
  if(view==='task-canvas')applyTaskCamera();
  const surf=document.querySelector('.surface');
  if(surf){surf.dataset.space=surfaceId;surf.scrollTo(...offset)}
  drawLines();
}
function reveal(id){requestAnimationFrame(()=>board.querySelector('[data-node="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'}))}
function openDialog(type,id){
  popup={type,id};
  let title='',body='';
  if(type==='remove'){title='删除「'+findCard(id).name+'」';body='<p>此操作会移除这张卡及其关联。</p>'}
  else if(type==='move'){
    const c=findCard(id),ch=locationOf(id);
    title='调整「'+c.name+'」的位置';
    const choices=model.chains.filter(target=>allowedDest(c,target)).map(target=>[target.id,(target.parent?findCard(target.parent).name+' / ':'')+target.name]);
    body=field('目标链','<select name="dest">'+options([['','待编排区'],...choices],ch?.id||'')+'</select>')+field('插入位置','<select name="before"></select>');
  }else{
    title=type==='sub'?'新增并行子链':'新建任务卡';
    body=field(type==='sub'?'子链名称':'卡片名称','<input name="name" required maxlength="80" autofocus>');
  }
  dialog.innerHTML='<form id="dialogform"><h2>'+h(title)+'</h2>'+body+'<footer>'+button('cancel','取消')+'<button class="primary">确定</button></footer></form>';
  if(type==='move')refreshPositions();
  dialog.showModal();
}
function refreshPositions(){
  const f=dialog.querySelector('form'),ch=findChain(f.elements.dest.value);
  f.elements.before.innerHTML=options([...(ch?.order||[]).filter(id=>id!==popup.id).map(id=>[id,'在「'+findCard(id).name+'」之前']),['','链尾']],'');
}
document.addEventListener('change',e=>{if(e.target.name==='dest')refreshPositions();
  if(e.target.dataset.skill){
    const p=model.people.find(p=>p.id===e.target.dataset.person),id=e.target.dataset.skill;
    p.skills=p.skills.filter(v=>v!==id);if(e.target.checked)p.skills.push(id);
    save();render();
  }});
document.addEventListener('submit',e=>{
  e.preventDefault();
  const f=e.target,values=new FormData(f);
  if(f.id==='tc-assignment'){
    const c=findCard(values.get('task')),owner=values.get('owner');
    if(!c||owner===null||owner&&!model.people.some(p=>p.id===owner&&(p.status==='在队'||p.id===c.person)))return;
    c.person=owner;save();dialog.close();render();return;
  }
  if(f.id.startsWith('skill-')){submitSkillForm(f,values);return}
  if(f.id==="workspace-form"){submitWorkspace(values);return}
  if(f.id==='dialogform'){
    const {type,id}=popup;
    if(type==='move'){dialog.close();moveCard(id,values.get('dest'),values.get('before'));return}
    if(type==='remove'){
      if(children(id).some(ch=>ch.order.length)){dialog.close();notify('请先移动或移除子链中的任务');return}
      const old=locationOf(id);if(old)old.order=old.order.filter(v=>v!==id);
      model.chains=model.chains.filter(ch=>ch.parent!==id);
      model.cards=model.cards.filter(c=>c.id!==id);
      dialog.close();detail=null;save();render();return;
    }
    const name=values.get('name').trim();if(!name)return;
    if(type==='sub'){
      model.chains.push({id:uid(),space:spaceId,parent:id,name,order:[]});open.add(id);detail=null;
    }else{
      const c={id:uid(),space:spaceId,name,person:'',skills:[],due:'',progress:0,block:'',note:''};
      model.cards.push(c);
      if(type==='child'){
        model.chains.push({id:uid(),space:spaceId,parent:id,name:'子任务',order:[c.id]});
        open.add(id);
      }else if(id)findChain(id).order.push(c.id);else trayOpen=true;
      detail=c.id;
    }
    dialog.close();save();
    if(view==='task-canvas'&&detail){
      const created=detail;detail=null;
      if(type==='child')taskOpen.add(id);
      render();locateTask(created);handleTaskCanvas('tc-edit',created);return;
    }
    render();if(detail)reveal(detail);return;
  }
  const c=findCard(f.dataset.card);if(!c)return;
  const name=values.get('name').trim();if(!name)return;
  Object.assign(c,{name,person:values.get('person'),skills:values.getAll('skill'),note:values.get('note')});
  if(projectCard(c)){c.due=values.get('due');c.block=values.get('block').trim();if(values.has('progress'))c.progress=Number(values.get('progress'))}
  save();draftDirty=false;detail=null;if(dialog.contains(f))dialog.close();render();notify('卡片已保存');
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');if(!b)return;
  const {act,id}=b.dataset;
  if(handleTaskCanvas(act,id)||handleSkillClick(act,id,e)||handleWorkspaceClick(act,id))return;
  if(act==='cancel'){dialog.close();return}
  if(['move','new','sub','child','remove'].includes(act)){openDialog(act,id);return}
  if(act==='space'){if(!discardDraft())return;enterProject(id)}
  if(act==='people'){if(!discardDraft())return;view='people';detail=null}
  if(act==='jump'){if(discardDraft())openProjectTask(id);return}
  if(act==='branch'){if(open.has(id))open.delete(id);else open.add(id)}
  if(act==='tray')trayOpen=!trayOpen;
  if(act==='card')detail=detail===id?null:id;
  if(act==='close')detail=null;
  render();
});
document.addEventListener('pointerdown',e=>{
  const grip=e.target.closest('.grip');
  if(!grip||e.button!==0)return;
  const el=grip.closest('[data-cell]'),r=el.getBoundingClientRect();
  drag={id:el.dataset.cell,dx:e.clientX-r.left,dy:e.clientY-r.top,origin:el,pointer:e.pointerId};
  grip.setPointerCapture(e.pointerId);e.preventDefault();
});
function targetAt(e){
  const hit=document.elementFromPoint(e.clientX,e.clientY);
  return hit?.closest('[data-cell],[data-dest]');
}
document.addEventListener('pointermove',e=>{
  if(!drag||drag.pointer!==e.pointerId)return;
  document.querySelector('.drop')?.classList.remove('drop');
  const el=targetAt(e);
  if(el&&el!==drag.origin)el.classList.add('drop');
});
function finishDrag(e){
  if(!drag||drag.pointer!==e.pointerId)return;
  const el=targetAt(e),d=drag;drag=null;
  document.querySelector('.drop')?.classList.remove('drop');
  if(!el||e.type==='pointercancel'){render();return}
  const target=el.closest('[data-dest]');
  if(target)moveCard(d.id,target.dataset.dest,el.dataset.cell);
}
document.addEventListener('pointerup',finishDrag);
document.addEventListener('pointercancel',finishDrag);
window.addEventListener('resize',drawLines);
