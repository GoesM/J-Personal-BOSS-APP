'use strict';

let model=null;
let spaceId=null, view='canvas', source=null;
let popup=null, messageTimer;
const board=document.getElementById('app'), dialog=document.getElementById('editor');
const findCard=id=>model.cards.find(c=>c.id===id);
const findChain=id=>model.chains.find(c=>c.id===id);
const children=id=>model.chains.filter(ch=>ch.parent===id);
const locationOf=id=>model.chains.find(ch=>ch.order.includes(id));
const current=()=>model?.spaces.find(s=>s.id===spaceId);
const localCards=()=>model.cards.filter(c=>c.space===spaceId);
const uid=()=>crypto.randomUUID();
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function button(act,label,id='',cls=''){return '<button type="button" class="'+cls+'" data-act="'+act+'" data-id="'+h(id)+'">'+label+'</button>'}
function notify(message){const el=document.getElementById('msg');el.textContent=message;clearTimeout(messageTimer);messageTimer=setTimeout(()=>el.textContent='',2800)}
let taskGraph=null;
const taskStateStyles={'未开始':'pending','推进中':'active','阻塞':'blocked','已完成':'done'};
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
// Warnings affect the card tint. The progress strip still reports actual states.
function taskCardState(row){
  return row.needsOwner||row.conflict?'阻塞':row.status;
}
function taskCardCounts(summary){
  const counts=emptyTaskCounts();
  for(const id of summary.leaves)counts[taskCardState(taskGraph.get(id))]++;
  return counts;
}
function progressStrip(summary){
  return '<div class="task-progress task-states" style="--track-tone:'+taskProgressTone(summary.counts)+'" aria-label="'+h(Object.entries(summary.counts).filter(([,n])=>n).map(([state,n])=>state+' '+n+' 项').join('，'))+'">'+progressOrder.flatMap(state=>summary.leaves.filter(id=>taskGraph.get(id).status===state)).map(id=>{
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
function branchTitle(chain){
  if(chain.name!=='子任务'||!chain.order.length)return chain.name;
  return chain.name+'（'+findCard(chain.order[0]).name+'）';
}
function newTask(){
  return {id:uid(),space:spaceId,name:'',owners:[],due:'',status:'未开始',block:'',note:''};
}
function preserveParentStatus(parentId){
  if(!parentId)return;
  const row=taskGraph.get(parentId);
  if(row.children.length!==1)return;
  const parent=findCard(parentId);
  parent.status=row.status;
  if(row.completedAt)parent.completedAt=row.completedAt;else delete parent.completedAt;
  parent.block=row.status==='阻塞'?[...new Set(row.blocked.map(id=>findCard(id).block))].join('；').slice(0,160):'';
}
function moveCard(id,destination,before){
  const c=findCard(id),old=locationOf(id);
  if(!c||id===before)return;
  const addingBranch=destination.startsWith('@');
  const dest=addingBranch?{id:uid(),space:spaceId,parent:destination.slice(1),name:'子任务',order:[]}:findChain(destination);
  if(old===dest){
    const next=old?.order[old.order.indexOf(id)+1]||'';
    if(next===(before||''))return;
  }
  const candidates=addingBranch?[...model.chains,dest]:model.chains;
  const chains=candidates.map(chain=>{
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
  save();render();
  if(taskLevel!==id){
    if(board.querySelector('[data-task="'+CSS.escape(id)+'"]'))locateTask(id);else openProjectTask(id);
  }
  notify('已移动任务');
}
function taskStateFields(c,row){
    return field('状态','<select name="status">'+Object.keys(taskStateStyles).map(state=>
      '<option value="'+state+'" '+(row.status===state?'selected ':'')+(row.waiting.length&&state!=='未开始'?'disabled':'')+'>'+state+'</option>'
    ).join('')+'</select>')+
    completionField(c,row.status)+
    '<label class="field task-block-field" '+(row.status==='阻塞'?'':'hidden')+'>关键阻塞原因<input name="block" maxlength="160" '+(row.status==='阻塞'?'required':'disabled')+' value="'+h(c.block)+'"></label>';
}
function taskFields(c,row){
  let form=field('任务名称','<input name="name" required maxlength="80" value="'+h(c.name)+'">')+
    rosterPicker('负责人','owner',model.people.filter(p=>p.status==='在队'||c.owners.includes(p.id)),new Set(c.owners));
  if(row.children.length){
    form+='<p class="task-state-note">子任务汇总 · '+h(row.status)+'</p>';
    if(row.blocked.length)form+='<ul class="task-cause-list">'+row.blocked.map(id=>'<li>'+h(findCard(id).name+' · '+findCard(id).block)+'</li>').join('')+'</ul>';
  }else{
    form+=taskStateFields(c,row);
  }
  if(row.waiting.length)form+='<p class="task-state-note">'+h('前置未完成：'+taskNames(row.waiting)+(row.children.length?'':row.conflict?'。修改状态时请选择「未开始」；也可以保留现状并编辑其他信息。':'。当前仅可设为「未开始」。'))+'</p>';
  form+=field('截止日期（选填）','<input type="date" name="due" value="'+h(c.due)+'">')+
    field('备注','<textarea name="note" rows="2">'+h(c.note)+'</textarea>');
  return form;
}
function editor(c){
  const more='<details class="task-edit-more"><summary>更多操作</summary><div>'+
    button('move','移动任务',c.id)+button('remove','删除任务',c.id,'danger')+'</div></details>';
  return '<form data-card="'+h(c.id)+'">'+taskFields(c,taskGraph.get(c.id))+more+'<footer>'+
    button('cancel','取消')+'<button class="primary">保存</button></footer></form>';
}
function render(){
  const surfaceId=view==='skills'?'skills:'+session.active:spaceId;
  const old=document.querySelector('.surface'),offset=old?.dataset.space===surfaceId?[old.scrollLeft,old.scrollTop]:[0,0];
  taskGraph=model?new TaskGraph(model):null;
  if(view==='skills')skillIndex=new SkillHierarchy(model);
  const oldNav=board.querySelector('.module-nav'),navScroll=oldNav&&oldNav.dataset.team===session.active?oldNav.scrollTop:0;
  refreshDirectoryIndexes();renderWorkspace();hydrateArchiveMedia();
  const nav=board.querySelector('.module-nav');if(nav){nav.dataset.team=session.active;nav.scrollTop=navScroll}
  if(view==='skills'){showSkillResults();layoutSkillFrames()}
  if(view==='task-canvas')applyTaskCamera();
  const surf=document.querySelector('.surface');
  if(surf){surf.dataset.space=surfaceId;surf.scrollTo(...offset)}
  if(view==='skills')drawSkillLines();
  paintCardSelection();paintDirectorySelection();
  SkillInspector.refresh();
  panel?.onWorkspaceChange?.();
}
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
    const subtree=taskSubtree(id),targets=model.chains.filter(chain=>chain.space===c.space&&!subtree.has(chain.parent));
    const choices=targets.map(chain=>[chain.id,chain.parent?taskPathLabel(findCard(chain.parent))+' / '+branchTitle(chain):'任务链顶层']);
    const parents=new Set(targets.map(chain=>chain.parent));
    for(const target of localCards()){
      if(!subtree.has(target.id)&&!parents.has(target.id))choices.push(['@'+target.id,taskPathLabel(target)+' / 子任务']);
    }
    body=field('移动到','<select name="dest">'+options([...choices,['','待编排区']],ch?.id||'')+'</select>')+
      field('排列位置','<select name="before"></select>');
  }else{
    const child=type==='child',branches=child?children(id):[];
    title=child?'新建子任务':'新建任务';
    const waiting=child?taskGraph.get(id).waiting:[];
    body=taskFields(newTask(),{status:'未开始',children:[],waiting});
    if(child){
      const choices=branches.map(chain=>[chain.id,branchTitle(chain)]);
      if(choices.length){
        body+=field('所属分支','<select name="branch">'+options([...choices,['$new','新建并行分支…']],choices[0][0])+'</select>');
      }
      body+='<label class="field task-branch-name"'+(choices.length?' hidden':'')+'>'+
        (choices.length?'新分支名称':'分支名称（选填）')+'<input name="branchName" maxlength="80" '+
        (choices.length?'disabled':'placeholder="子任务"')+'></label>';
    }
  }
  dialog.innerHTML='<form id="dialogform"'+(['new','child'].includes(type)?' class="task-create"':'')+'><h2>'+h(title)+'</h2>'+body+'<footer>'+
    button('cancel','取消')+'<button class="'+(type==='remove'?'danger':'primary')+'">'+
    ({remove:'删除',move:'移动',new:'创建',child:'创建'}[type])+'</button></footer></form>';
  if(type==='move')refreshPositions();
  if(!dialog.open)dialog.showModal();
  if(type==='new'||type==='child')dialog.querySelector('input[name=name]').focus();
}
function refreshPositions(){
  const f=dialog.querySelector('form'),ch=findChain(f.elements.dest.value);
  const currentIndex=ch?.order.indexOf(popup.id)??-1;
  const next=currentIndex>=0?ch.order[currentIndex+1]||'':'';
  f.elements.before.innerHTML=options([...(ch?.order||[]).filter(id=>id!==popup.id).map(id=>[id,'在「'+findCard(id).name+'」之前']),['','末位']],next);
}
document.addEventListener('change',e=>{
  if(e.target.matches('#dialogform [name=dest]'))refreshPositions();
  if(e.target.matches('#dialogform [name=branch]')){
    const input=e.target.form.elements.branchName,newBranch=e.target.value==='$new';
    input.closest('label').hidden=!newBranch;input.disabled=!newBranch;input.required=newBranch;
  }
  if(e.target.matches('form[data-card] select[name=status], .task-create select[name=status], #quick-progress select[name=status]')){
    const block=e.target.form.elements.block,required=e.target.value==='阻塞';
    block.disabled=!required;block.required=required;block.closest('label').hidden=!required;
    block.setCustomValidity('');
    syncCompletionField(e.target.form);
  }
  if(e.target.dataset.skill){
    const p=model.people.find(p=>p.id===e.target.dataset.person),id=e.target.dataset.skill;
    p.skills=p.skills.filter(v=>v!==id);if(e.target.checked)p.skills.push(id);
    save();render();
  }});
document.addEventListener('input',e=>{
  if(e.target.matches('input[name=block],input[name=branchName],input[name=name]'))e.target.setCustomValidity('');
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
      reconcileTaskNavigation();dialog.close();save();render();return;
    }
    const c=newTask(),child=type==='child',waiting=child?taskGraph.get(id).waiting:[];
    if(!readTaskFields(f,values,c,{status:'未开始',children:[],waiting}))return;
    let dest=child?findChain(values.get('branch')):findChain(id);
    if(child&&!dest){
      const name=String(values.get('branchName')||'').trim();
      if(!name&&values.get('branch')==='$new'){
        f.elements.branchName.setCustomValidity('请输入分支名称');f.elements.branchName.reportValidity();return;
      }
      dest={id:uid(),space:spaceId,parent:id,name:name||'子任务',order:[]};
      model.chains.push(dest);
    }
    const point=formCanvasPoint(f,dest);
    if(point)c.canvasPosition=point;
    model.cards.push(c);if(dest)dest.order.push(c.id);
    if(child)(view==='project-board'?atlasState().opened:taskOpen).add(id);
    dialog.close();save();render();locateTask(c.id);return;
  }
  const c=findCard(f.dataset.card);
  if(!c||!readTaskFields(f,values,c,taskGraph.get(c.id)))return;
  save();draftDirty=false;dialog.close();render();notify('卡片已保存');
});
function readTaskFields(f,values,c,row){
  const name=String(values.get('name')||'').trim();
  if(!name){f.elements.name.setCustomValidity('请输入任务名称');f.elements.name.reportValidity();return false}
  if(!row.children.length){
    const status=f.elements.status.value;
    if(!Object.hasOwn(taskStateStyles,status)||(row.waiting.length&&status!==row.status&&status!=='未开始')){
      fail('请将状态设为「未开始」，或先完成'+taskNames(row.waiting)+'。');return false;
    }
    const block=status==='阻塞'?String(values.get('block')||'').trim():'';
    if(status==='阻塞'&&!block){
      f.elements.block.setCustomValidity('请填写具体阻塞原因');f.elements.block.reportValidity();return false;
    }
    applyCompletionTime(c,status,f);
    c.status=status;c.block=block;
  }
  Object.assign(c,{name,owners:selectedOwners(values,c),due:values.get('due')||'',note:String(values.get('note')||'').trim()});
  return true;
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');if(!b)return;
  const {act,id}=b.dataset;
  if(handleAtlas(act,id,b)||handleTaskCanvas(act,id)||handleSkillClick(act,id,e)||handleWorkspaceClick(act,id))return;
  if(act==='task-fix'){
    if(!discardDraft())return;
    const row=taskGraph.get(id);
    const key=row.children.length?row.leaves.find(leaf=>taskGraph.get(leaf).conflict):id;
    if(key){openProjectTask(key);handleTaskCanvas('tc-edit',key)}
    return;
  }
  if(act==='cancel'){dialog.close();return}
  if(['move','new','child','remove'].includes(act)){if(discardDraft())openDialog(act,id);return}
  if(act==='space'){if(!discardDraft())return;enterProject(id)}
  if(act==='people'){if(!discardDraft())return;view='people'}
  if(act==='jump'){if(discardDraft())openProjectTask(id);return}
  render();
});
window.addEventListener('resize',()=>{if(view==='skills')drawSkillLines()});
