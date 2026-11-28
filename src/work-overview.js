'use strict';

function localMinutes(iso){
  const d=new Date(iso);
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function completionLabel(iso){return iso?'完成于 '+localMinutes(iso).replace('T',' '):'完成时间待补录'}
function completionField(card,status){
  const done=status==='已完成',value=card.completedAt?localMinutes(card.completedAt):'';
  return '<label class="field completion-field" '+(done?'':'hidden')+'>完成时间'+(done&&!value?'（待补录）':'')+
    '<input type="datetime-local" name="completedAt" value="'+value+'" '+(done?(value?'required':''):'disabled')+'></label>';
}
function syncCompletionField(form){
  const input=form.elements.completedAt,done=form.elements.status.value==='已完成';
  input.closest('label').hidden=!done;input.disabled=!done;input.required=done;
  if(done&&!input.value)input.value=localMinutes(Date.now());
}
function applyCompletionTime(card,status,form){
  if(status!=='已完成'){delete card.completedAt;return}
  const value=form.elements.completedAt.value;
  if(card.completedAt&&value===localMinutes(card.completedAt))return;
  if(value)card.completedAt=new Date(value).toISOString();
  else if(card.status!=='已完成')card.completedAt=new Date().toISOString();
}

function projectNav(space,selected,summary=taskGraph.projectSummary(space.id),action='space'){
  const {counts,total}=summary;
  const kind=projectKind(space),label=kind+' · '+space.name;
  const progress=total?'<span class="nav-progress">'+progressTrack(counts)+'<span>'+counts['已完成']+' / '+total+'</span></span>':'';
  const due=space.due?'<time class="nav-ddl" datetime="'+h(space.due)+'" title="截止 '+h(space.due)+'">'+uiIcon('calendar')+h(space.due)+'</time>':'';
  return '<button type="button" class="nav-item'+(selected?' active':'')+'" data-act="'+action+'" data-id="'+h(space.id)+'" title="'+h(label)+'" aria-label="'+h(label+(total?'，已完成 '+counts['已完成']+' / '+total:'')+(space.due?'，截止 '+space.due:''))+'"'+(selected?' aria-current="page"':'')+'>'+
    uiIcon(space.grouped?'folder':'chain')+'<span class="nav-project-copy"><span class="nav-name">'+h(space.name)+'</span>'+
    (progress||due?'<span class="nav-task-meta">'+progress+due+'</span>':'')+'</span></button>';
}
function archiveButton(space){
  const archived=!!space.archivedAt;
  return button(archived?'archive-restore':'archive-project',uiIcon(archived?'restore':'archive')+(archived?'移出归档':'归档'+projectKind(space)),space.id,'project-archive-action');
}
function archiveHistory(){
  const archived=model.spaces.filter(s=>s.archivedAt).sort((a,b)=>b.archivedAt.localeCompare(a.archivedAt));
  return archived.map(space=>'<article class="archive-row"><div>'+button('space',h(space.name),space.id,'work-link')+
    '<small>'+projectKind(space)+' · 归档于 '+localMinutes(space.archivedAt).replace('T',' ')+'</small>'+projectProgress(folderProgress.get(space.id),projectKind(space)+'进度')+
    '</div>'+archiveButton(space)+'</article>').join('')||'<p class="empty">暂无归档记录。</p>';
}

let workPerson='',workRange=4,workUnit='week';
function workRangeStart(now,count,unit){
  const start=new Date(now);
  if(unit==='week'){start.setDate(start.getDate()-7*count);return start}
  const day=start.getDate();start.setDate(1);start.setMonth(start.getMonth()-(unit==='year'?12:count));
  const last=new Date(start.getFullYear(),start.getMonth()+1,0).getDate();start.setDate(Math.min(day,last));
  return start;
}
function workList(kind,title,count,tree,empty){
  return '<section class="work-group '+kind+'"><header>'+uiIcon(kind==='assignment'?'project':'domain')+'<h2>'+title+'</h2><span class="work-count">'+count+'</span></header>'+
    (tree||'<p class="work-empty">'+empty+'</p>')+'</section>';
}

// Build the visible ancestry from stable IDs. A matching parent doubles as its own folder.
function workTree(ids,kind,projects,detail){
  if(!ids.length)return '';
  const nodes=new Map(),roots=[],skill=kind==='skill';
  for(const id of ids){
    let key=id;
    const path=[];
    while(key&&!nodes.has(key)){
      const card=skill?model.skills[key]:taskGraph.cards.get(key);
      const node={id:key,name:card.name,children:[],card};nodes.set(key,node);path.push(node);
      key=skill?card.parent:taskGraph.get(key).parent;
    }
    let siblings;
    if(key)siblings=nodes.get(key).children;
    else if(skill)siblings=roots;
    else{
      const project=projects.get(taskGraph.cards.get(id).space),projectKey='project:'+project.id;
      if(!nodes.has(projectKey)){
        const path=projectDirs.path(project.id);
        const folder={name:path.map(p=>p.name).join(' › ')+(path.some(p=>p.archivedAt)?'（归档）':''),children:[]};
        nodes.set(projectKey,folder);roots.push(folder);
      }
      siblings=nodes.get(projectKey).children;
    }
    for(let i=path.length-1;i>=0;i--){siblings.push(path[i]);siblings=path[i].children}
    nodes.get(id).matched=true;
  }
  const html=[],stack=roots.map(node=>({node,depth:0})).reverse();
  while(stack.length){
    const {node,depth}=stack.pop(),folder=node.children.length>0;
    const icon=uiIcon(folder?'folder':'file'),label='<span class="work-node-name">'+h(node.name)+'</span>';
    const toggle='<button type="button" class="work-folder-toggle" data-work-folder aria-expanded="true" aria-label="'+h('收展 '+node.name)+'">'+uiIcon('chevron');
    const info=node.matched?detail(node.card):'';
    const item=node.matched?(folder?toggle+'</button>':'<span class="work-tree-spacer"></span>')+
      button(skill?'skill-profile':'jump',icon+label+(info?'<span class="work-row-meta">'+h(info)+'</span>':'')+'<span class="work-arrow" aria-hidden="true">›</span>',node.id,'work-node-link'):
      toggle+icon+label+'</button>';
    html.push('<div class="work-tree-row" data-depth="'+depth+'" style="--depth:'+Math.min(depth,8)+'">'+item+'</div>');
    for(let i=node.children.length-1;i>=0;i--)stack.push({node:node.children[i],depth:depth+1});
  }
  return '<div class="work-tree">'+html.join('')+'</div>';
}
document.addEventListener('click',e=>{
  const toggle=e.target.closest('[data-work-folder]');if(!toggle)return;
  const row=toggle.closest('.work-tree-row'),depth=Number(row.dataset.depth);
  const open=toggle.getAttribute('aria-expanded')==='false';toggle.setAttribute('aria-expanded',String(open));
  let foldedAt=open?Infinity:depth;
  for(let next=row.nextElementSibling;next&&Number(next.dataset.depth)>depth;next=next.nextElementSibling){
    const level=Number(next.dataset.depth);
    if(level<=foldedAt)foldedAt=Infinity;
    next.hidden=level>foldedAt;
    if(!next.hidden&&next.querySelector('[data-work-folder][aria-expanded=false]'))foldedAt=level;
  }
});

function workPicker(person){
  return '<div class="work-identity"><button type="button" id="work-person" popovertarget="work-roster" aria-label="'+h('切换成员，当前 '+person.name)+'">'+h(person.name)+uiIcon('chevron')+'</button>'+statusTag(person)+
    '<div id="work-roster" popover="auto" role="dialog" aria-label="切换成员"></div></div>';
}
document.addEventListener('beforetoggle',e=>{
  if(e.target.id!=='work-roster'||e.newState!=='open')return;
  const counts=new Map();for(const p of model.people)counts.set(p.name,(counts.get(p.name)||0)+1);
  const rows=model.people.map(p=>{
    const name=p.name+(counts.get(p.name)>1?' · '+p.id.slice(0,6):'');
    return '<button type="button" data-work-member="'+h(p.id)+'" data-name="'+h(name.toLocaleLowerCase())+'" aria-pressed="'+(p.id===workPerson)+'">'+memberAvatar(p)+
      '<span>'+h(name)+'</span>'+statusTag(p)+(p.id===workPerson?uiIcon('check'):'')+'</button>';
  });
  e.target.innerHTML='<input type="search" class="work-roster-search" autofocus placeholder="查找成员" aria-label="查找成员"><div class="work-options">'+rows.join('')+
    '<p class="work-empty" hidden>没有匹配的成员</p></div>';
},true);
document.addEventListener('input',e=>{
  if(!e.target.matches('.work-roster-search'))return;
  const roster=e.target.closest('#work-roster'),query=e.target.value.trim().toLocaleLowerCase();
  for(const option of roster.querySelectorAll('[data-work-member]'))option.hidden=!option.dataset.name.includes(query);
  roster.querySelector('.work-empty').hidden=!!roster.querySelector('[data-work-member]:not([hidden])');
});
document.addEventListener('keydown',e=>{
  const roster=e.target.closest?.('#work-roster');if(!roster||!['ArrowDown','ArrowUp'].includes(e.key))return;
  const items=[...roster.querySelectorAll('[data-work-member]:not([hidden])')];if(!items.length)return;
  e.preventDefault();const i=items.indexOf(e.target);
  items[i<0?(e.key==='ArrowDown'?0:items.length-1):(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
});
document.addEventListener('click',e=>{
  const option=e.target.closest('[data-work-member]');if(!option)return;
  workPerson=option.dataset.workMember;render();board.querySelector('#work-person')?.focus({preventScroll:true});
});
let customPeriod=false;
function workFilters(){
  const presets=[['week',4,'近 4 周'],['month',3,'近 3 月'],['year',1,'近 1 年']];
  const tabs=presets.map(([unit,n,label])=>'<button type="button" data-work-period="'+unit+'" aria-pressed="'+(!customPeriod&&workUnit===unit)+'">'+label+'</button>').join('');
  return '<div class="work-filters"><div class="work-presets" role="group" aria-label="完成记录的时间范围">'+tabs+
    '<button type="button" data-work-period="custom" aria-pressed="'+customPeriod+'">自定义</button></div>'+
    (customPeriod?'<div class="work-period"><label>近 <input type="number" min="1" max="999" id="work-range" aria-label="回看时长" value="'+workRange+'"></label>'+
      '<select id="work-unit" aria-label="时长单位">'+options([['week','周'],['month','个月']],workUnit)+'</select></div>':'')+'</div>';
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-work-period]');if(!btn||view!=='work')return;
  const period=btn.dataset.workPeriod;
  customPeriod=period==='custom';
  if(!customPeriod){workUnit=period;workRange=period==='week'?4:period==='month'?3:1}
  else if(workUnit==='year'){workUnit='month';workRange=12}
  render();board.querySelector('[data-work-period="'+period+'"]').focus({preventScroll:true});
});
function memberOverview(){
  if(!model.people.length)return '<p class="empty">团队暂无成员。</p>';
  const p=model.people.find(p=>p.id===workPerson)??model.people[0];workPerson=p.id;
  const projects=new Map(model.spaces.map(s=>[s.id,s]));
  const now=new Date(),since=workRangeStart(now,workRange,workUnit);
  const current=[],history=[],undated=[];
  for(const c of model.cards){
    if(!c.owners.includes(p.id))continue;
    const row=taskGraph.get(c.id);
    if(row.status==='推进中')current.push(c.id);
    if(row.status!=='已完成'||row.children.length)continue;
    if(!c.completedAt){undated.push(c.id);continue}
    const date=new Date(c.completedAt);
    if(date>=since&&date<=now)history.push(c);
  }
  history.sort((a,b)=>b.completedAt.localeCompare(a.completedAt));
  const skills=p.exploring??[],days=new Map();
  for(const c of history){
    const day=localMinutes(c.completedAt).slice(0,10);
    if(!days.has(day))days.set(day,[]);
    days.get(day).push(c.id);
  }
  const timeline=[...days].map(([day,ids])=>'<h3 class="work-day">'+day+'</h3>'+
    workTree(ids,'task',projects,c=>localMinutes(c.completedAt).slice(11))).join('');
  return '<div class="work-panel"><header class="work-profile">'+memberAvatar(p)+'<div><label for="work-person">查看成员</label>'+workPicker(p)+'</div></header>'+
    '<div class="work-now">'+workList('assignment','推进中的任务',current.length,workTree(current,'task',projects,c=>c.due?'截止 '+c.due:''),'暂无推进中的任务')+
    workList('exploration','探索中的技能',skills.length,workTree(skills,'skill',projects,()=>''),'暂无探索中的技能')+'</div>'+
    '<section class="work-history"><header class="work-section-head"><div>'+uiIcon('check')+'<h2>完成记录</h2><span class="work-count">'+history.length+'</span></div>'+workFilters()+'</header>'+
    (timeline?'<div class="work-timeline">'+timeline+'</div>':'<p class="work-empty">所选时段内没有完成记录</p>')+
    (undated.length?'<details class="work-undated"><summary>待补录完成时间 · '+undated.length+' 项</summary>'+workTree(undated,'task',projects,()=>'')+'</details>':'')+'</section></div>';
}
document.addEventListener('change',e=>{
  if(view!=='work')return;
  if(e.target.id==='work-unit')workUnit=e.target.value;
  else if(e.target.id==='work-range'){
    if(!e.target.reportValidity()||!e.target.value){e.target.value=workRange;return}
    workRange=e.target.valueAsNumber;
  }else return;
  const id=e.target.id;render();document.getElementById(id)?.focus({preventScroll:true});
});
