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
let taskGraph=null;
const taskStateStyles={'未开始':'pending','推进中':'active','阻塞':'blocked','已完成':'done'};
function taskOwnerText(c){
  return c.owners.map(id=>{
    const p=model.people.find(person=>person.id===id);
    return p?p.name+(p.status==='已离队'?'（已离队）':''):'';
  }).filter(Boolean).join('、')||'待分配';
}
function taskOwnerChoices(c){
  const available=model.people.filter(p=>p.status==='在队'||c.owners.includes(p.id));
  return available.map(p=>'<label class="roster-row"><input type="checkbox" name="owner" value="'+h(p.id)+'" '+(c.owners.includes(p.id)?'checked':'')+'><span>'+h(p.name)+' · '+h(p.status)+'</span></label>').join('')||'<small>团队暂无可分配成员</small>';
}
function taskNames(ids){return ids.map(id=>'「'+findCard(id).name+'」').join('、')}
function taskIssue(c){
  const row=taskGraph.get(c.id);
  if(row.conflict)return '状态冲突';
  if(row.needsOwner)return '请安排负责人';
  if(row.status==='阻塞')return row.children.length?row.blocked.length+' 项子任务阻塞':c.block;
  return '';
}
function taskStatusText(c){
  const row=taskGraph.get(c.id);
  const notes=[];
  if(row.conflict)notes.push('状态冲突');
  else if(row.waiting.length)notes.push('等待前置');
  if(row.needsOwner)notes.push('请安排负责人');
  return [row.status,...notes].join(' · ');
}
function summarize(ids){
  const counts={'未开始':0,'推进中':0,'阻塞':0,'已完成':0},leaves=[];
  for(const id of ids){
    const row=taskGraph.get(id);
    for(const status of Object.keys(counts))counts[status]+=row.counts[status];
    for(const leaf of row.leaves)leaves.push(leaf);
  }
  return {leaves,counts,count:leaves.length};
}
function progressStrip(summary){
  return '<div class="task-progress task-states" aria-label="'+h(Object.entries(summary.counts).filter(([,n])=>n).map(([state,n])=>state+' '+n+' 项').join('，'))+'">'+summary.leaves.map(id=>{
    const c=findCard(id),row=taskGraph.get(id),label=h(c.name+' · '+taskStatusText(c)+(row.status==='阻塞'?' · '+c.block:''));
    return '<span class="'+taskStateStyles[row.status]+(row.needsOwner?' unassigned':'')+'" title="'+label+'" aria-label="'+label+'"></span>';
  }).join('')+'</div>';
}
function taskConflictBanner(){
  const ids=taskGraph.conflicts.filter(id=>findCard(id).space===spaceId);
  if(!ids.length)return '';
  return '<section class="task-conflicts" aria-label="任务状态冲突"><strong>'+ids.length+' 项任务状态与依赖冲突</strong><ul>'+
    ids.map(id=>{
      const c=findCard(id),row=taskGraph.get(id);
      return '<li>'+button('task-fix',h(c.name),id)+'<span>'+h(row.status+' · 尚待 '+taskNames(row.waiting))+'</span></li>';
    }).join('')+'</ul></section>';
}
function options(pairs,selected){return pairs.map(([v,n])=>'<option value="'+h(v)+'" '+(v===selected?'selected':'')+'>'+h(n)+'</option>').join('')}
function field(label,html){return '<label class="field">'+label+html+'</label>'}
function projectCard(c){return model.spaces.find(s=>s.id===c.space).type==='project'}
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
function preserveParentStatus(parentId){
  if(!parentId)return;
  const row=taskGraph.get(parentId);
  if(row.children.length!==1)return;
  const parent=findCard(parentId);
  parent.status=row.status;
  parent.block=row.status==='阻塞'?[...new Set(row.blocked.map(id=>findCard(id).block))].join('；').slice(0,160):'';
}
function moveCard(id,destination,before){
  const c=findCard(id), dest=findChain(destination),old=locationOf(id);
  if(!c||!projectCard(c)||id===before)return;
  if(destination && (!dest||!allowedDest(c,dest))){notify('子链不能包含自己的上级任务');return}
  const chains=model.chains.map(chain=>{
    if(chain!==old&&chain!==dest)return chain;
    const order=chain.order.filter(item=>item!==id);
    if(chain===dest){
      const at=order.indexOf(before);
      order.splice(at<0?order.length:at,0,id);
    }
    return {...chain,order};
  });
  try{new TaskGraph({...model,chains})}catch(error){fail(error.message);return}
  if(old?.parent!==dest?.parent)preserveParentStatus(old?.parent);
  model.chains=chains;delete c.canvasPosition;
  openAncestors(c);save();render();notify('已调整任务位置');
}
function editor(c){
  const row=taskGraph.get(c.id);
  let form=field('任务名称','<input name="name" required maxlength="80" value="'+h(c.name)+'">')+
    '<fieldset class="task-owner-field"><legend>负责人</legend><div class="skill-roster">'+taskOwnerChoices(c)+'</div></fieldset>';
  if(row.children.length){
    form+='<p class="task-state-note">子任务汇总 · '+h(row.status)+'</p>';
    if(row.blocked.length)form+='<ul class="task-cause-list">'+row.blocked.map(id=>'<li>'+h(findCard(id).name+' · '+findCard(id).block)+'</li>').join('')+'</ul>';
  }else{
    form+=field('状态','<select name="status">'+Object.keys(taskStateStyles).map(state=>
      '<option value="'+state+'" '+(row.status===state?'selected ':'')+(row.waiting.length&&state!=='未开始'?'disabled':'')+'>'+state+'</option>'
    ).join('')+'</select>');
    form+='<label class="field task-block-field" '+(row.status==='阻塞'?'':'hidden')+'>关键阻塞原因<input name="block" maxlength="160" '+(row.status==='阻塞'?'required':'disabled')+' value="'+h(c.block)+'"></label>';
  }
  if(row.waiting.length)form+='<p class="task-state-note">'+h('前置未完成：'+taskNames(row.waiting)+(row.children.length?'':row.conflict?'。修改状态时请选择「未开始」；也可以保留现状并编辑其他信息。':'。当前仅可设为「未开始」。'))+'</p>';
  form+=field('截止日期（选填）','<input type="date" name="due" value="'+h(c.due)+'">')+
    field('备注','<textarea name="note" rows="2">'+h(c.note)+'</textarea>');
  return '<div class="inside"><form data-card="'+h(c.id)+'">'+form+'<button class="primary">保存详情</button></form>'+
    '<div class="tools">'+button('child','＋ 子任务',c.id)+button('sub','＋ 子链',c.id)+button('move','调整位置',c.id)+button('remove','删除',c.id)+button('close','收起')+'</div></div>';
}
function node(c){
  const row=taskGraph.get(c.id),branches=children(c.id);
  const facts='<span class="meta"><span class="'+(row.needsOwner?'missing':'')+'">'+uiIcon('person')+h(taskOwnerText(c))+'</span>'+ (c.due?' <span>'+uiIcon('calendar')+h(c.due)+'</span>':'')+'</span>';
  return '<article data-node="'+h(c.id)+'" class="node task-node '+(detail===c.id?'expanded':'')+'" data-block="'+!!taskIssue(c)+'">'+
    (detail!==c.id?'<span class="grip" title="拖动卡片调整排列" aria-hidden="true">⠿</span>':'')+
    '<button type="button" data-act="card" data-id="'+h(c.id)+'" class="face" aria-expanded="'+(detail===c.id)+'"><span class="flag">'+h(taskStatusText(c))+'</span><strong>'+h(c.name)+'</strong>'+facts+'</button>'+progressStrip(summarize([c.id]))+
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
  return taskConflictBanner()+'<div class="bar"><strong>任务编排</strong>'+'<div class="tools">'+button('tc-start','返回画布','','primary')+button('new','＋ 待编排卡片')+'</div>'+'</div><div class="surface" tabindex="0"><div class="tree">'+lane(findChain(current().main))+'</div></div>'+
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
  taskGraph=model?new TaskGraph(model):null;
  if(view==='skills')skillIndex=new SkillHierarchy(model);
  renderWorkspace();
  if(view==='skills'){showSkillResults();layoutSkillFrames()}
  if(view==='task-canvas')applyTaskCamera();
  const surf=document.querySelector('.surface');
  if(surf){surf.dataset.space=surfaceId;surf.scrollTo(...offset)}
  drawLines();
}
function reveal(id){requestAnimationFrame(()=>board.querySelector('[data-node="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'}))}
function taskSubtree(id){
  const ids=new Set([id]);
  for(const key of ids)for(const child of taskGraph.get(key).children)ids.add(child);
  return ids;
}
function openDialog(type,id){
  popup={type,id};
  let title='',body='';
  if(type==='remove'){
    const ids=taskSubtree(id),edges=model.taskEdges.filter(e=>ids.has(e.from)||ids.has(e.to)).length;
    title='删除「'+findCard(id).name+'」';
    body='<p>将删除此任务'+(ids.size>1?'及 '+(ids.size-1)+' 项子任务':'')+'，同时移除 '+edges+' 条任务关系。</p>';
  }
  else if(type==='move'){
    const c=findCard(id),ch=locationOf(id);
    title='调整「'+c.name+'」的位置';
    const choices=model.chains.filter(target=>allowedDest(c,target)).map(target=>[target.id,(target.parent?findCard(target.parent).name+' / ':'')+target.name]);
    body=field('目标链','<select name="dest">'+options([['','待编排区'],...choices],ch?.id||'')+'</select>')+field('显示位置','<select name="before"></select>');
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
  f.elements.before.innerHTML=options([...(ch?.order||[]).filter(id=>id!==popup.id).map(id=>[id,'在「'+findCard(id).name+'」之前']),['','末位']],'');
}
document.addEventListener('change',e=>{
  if(e.target.matches('#dialogform [name=dest]'))refreshPositions();
  if(e.target.matches('form[data-card] select[name=status]')){
    const block=e.target.form.elements.block,required=e.target.value==='阻塞';
    block.disabled=!required;block.required=required;block.closest('label').hidden=!required;
    block.setCustomValidity('');
  }
  if(e.target.dataset.skill){
    const p=model.people.find(p=>p.id===e.target.dataset.person),id=e.target.dataset.skill;
    p.skills=p.skills.filter(v=>v!==id);if(e.target.checked)p.skills.push(id);
    save();render();
  }});
document.addEventListener('input',e=>{
  if(e.target.matches('form[data-card] input[name=block]'))e.target.setCustomValidity('');
});
function selectedOwners(values,c){
  return [...new Set(values.getAll('owner'))].filter(id=>model.people.some(p=>p.id===id&&(p.status==='在队'||c.owners.includes(id))));
}
document.addEventListener('submit',e=>{
  e.preventDefault();
  const f=e.target,values=new FormData(f);
  if(f.id==='tc-assignment'){
    const c=findCard(values.get('task'));if(!c)return;
    c.owners=selectedOwners(values,c);save();dialog.close();render();return;
  }
  if(f.id.startsWith('skill-')){submitSkillForm(f,values);return}
  if(f.id==="workspace-form"){submitWorkspace(values);return}
  if(f.id==='dialogform'){
    const {type,id}=popup;
    if(type==='move'){dialog.close();moveCard(id,values.get('dest'),values.get('before'));return}
    if(type==='remove'){
      const ids=taskSubtree(id);
      preserveParentStatus(taskGraph.get(id).parent);
      for(const chain of model.chains)chain.order=chain.order.filter(key=>!ids.has(key));
      model.chains=model.chains.filter(chain=>!ids.has(chain.parent));
      model.cards=model.cards.filter(c=>!ids.has(c.id));
      model.taskEdges=model.taskEdges.filter(edge=>!ids.has(edge.from)&&!ids.has(edge.to));
      if(view==='task-canvas')enterProject(spaceId);
      dialog.close();detail=null;save();render();return;
    }
    const name=values.get('name').trim();if(!name)return;
    if(type==='sub'){
      model.chains.push({id:uid(),space:spaceId,parent:id,name,order:[]});open.add(id);detail=null;
    }else{
      const c={id:uid(),space:spaceId,name,owners:[],due:'',status:'未开始',block:'',note:''};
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
  const row=taskGraph.get(c.id);
  if(!row.children.length){
    // A disabled, selected option (an existing conflict) is absent from FormData.
    const status=f.elements.status.value;
    if(!Object.hasOwn(taskStateStyles,status)||(row.waiting.length&&status!==row.status&&status!=='未开始')){
      fail('请将状态设为「未开始」，或先完成'+taskNames(row.waiting)+'。');return;
    }
    const block=status==='阻塞'?String(values.get('block')||'').trim():'';
    if(status==='阻塞'&&!block){
      f.elements.block.setCustomValidity('请填写具体阻塞原因');f.elements.block.reportValidity();return;
    }
    c.status=status;c.block=block;
  }
  Object.assign(c,{name,owners:selectedOwners(values,c),due:values.get('due')||'',note:values.get('note').trim()});
  save();draftDirty=false;detail=null;if(dialog.contains(f))dialog.close();render();notify('卡片已保存');
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');if(!b)return;
  const {act,id}=b.dataset;
  if(handleTaskCanvas(act,id)||handleSkillClick(act,id,e)||handleWorkspaceClick(act,id))return;
  if(act==='task-fix'){
    if(!discardDraft())return;
    const row=taskGraph.get(id);
    const key=row.children.length?row.leaves.find(leaf=>taskGraph.get(leaf).conflict):id;
    if(key){openProjectTask(key);handleTaskCanvas('tc-edit',key)}
    return;
  }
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
