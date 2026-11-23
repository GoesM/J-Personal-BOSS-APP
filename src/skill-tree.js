'use strict';
let rosterField='skills',skillSearch='', selectedSkill=null, memberQuery='', skillZoom=1;
function resetSkillCanvas(){
  rosterField='skills';skillSearch='';selectedSkill=null;memberQuery='';skillZoom=1;
  source=null;linking=false;skillLevel=null;cameraX=0;cameraY=0;levelViews.clear();expandedSkills=new Set();focusHistory.length=0;
}
const skillStateLabels={mastered:'已掌握',exploring:'探索中',vacant:'空缺'};
function skillCoverage(s,isParent){
  if(isParent)return s.gaps?s.gaps+' 项子技能空缺':s.exploringLeaves?s.exploringLeaves+' 项子技能探索中':'子技能全部已掌握';
  if(s.state!=='vacant')return skillStateLabels[s.state];
  if(s.members.size&&!s.explorers.size)return '技能空缺 · 掌握者均已离队';
  return s.explorers.size?'技能空缺 · 负责人均已离队':'技能空缺 · 尚无人掌握或探索';
}
const holders=id=>model.people.filter(p=>skillIndex.stats.get(id).members.has(p.id));
function statusTag(p){return '<span class="member-state '+(p.status==='已离队'?'left':'')+'">'+h(p.status)+'</span>'}
function activeRoleNames(summary){
  return skillRoles.map(role=>{
    const active=model.people.filter(p=>p.status==='在队'&&summary[role.set].has(p.id));
    return active.length?'<span class="holder role-'+role.field+'">'+role.label+' · '+active.slice(0,3).map(p=>h(p.name)).join('、')+(active.length>3?' 等 '+active.length+' 人':'')+'</span>':'';
  }).join('');
}
function skillNode([id,s]){
  const summary=skillIndex.stats.get(id),kids=skillIndex.children.get(id);
  const names=activeRoleNames(summary);
  const label=skillCoverage(summary,kids.length);
  const open=expandedSkills.has(id),group=open&&kids.length>0;
  const size=!open&&s.cardSize?' style="width:'+s.cardSize.width+'px;min-height:'+s.cardSize.height+'px"':'';
  const control=(act,title,icon)=>'<button type="button" class="frame-control" data-act="'+act+'" data-id="'+h(id)+'" aria-label="'+title+'" title="'+title+'">'+icon+'</button>';
  return '<article class="skill-vertex '+summary.state+(open?' unfolded':'')+(group?' skill-group':'')+(source===id?' chosen':'')+'" data-vertex="'+h(id)+'"'+size+'><div class="frame-head">'+
    '<button type="button" class="skill-face" data-act="skill-open" data-id="'+h(id)+'" aria-expanded="'+open+'" title="'+h(label)+'"><strong>'+h(s.name)+'</strong><span class="holders">'+(names||'暂无在队负责人')+'</span></button>'+
    '<div class="frame-actions">'+control('skill-open',open?'收起为卡片':'原位展开',open?'−':'⊞')+control('skill-enter','聚焦此技能','⛶')+'</div></div>'+
    (open?skillDetails(id):'<button type="button" class="skill-resize" data-act="skill-size" data-id="'+h(id)+'" aria-label="调整卡片尺寸" title="拖动调整尺寸，点击输入尺寸"></button>')+(group?'<div class="frame-children">'+skillScene(kids)+'</div>':'')+
    '<button type="button" class="skill-port" data-act="skill-port" data-id="'+h(id)+'" title="连接到另一项技能" aria-label="从'+h(s.name)+'连线">↗</button></article>';
}
function skillScene(ids){
  return '<svg class="skill-wires" aria-hidden="true"></svg>'+ids.map(id=>skillNode([id,model.skills[id]])).join('');
}
function skillDetails(id){
  const s=model.skills[id],stat=skillIndex.stats.get(id);
  return '<section class="frame-detail"><p>'+h(s.note||'尚未填写备注')+'</p><div class="frame-tools">'+
    button('skill-members','成员详情',id)+button('skill-edit','编辑',id)+button('skill-relations','关系',id)+
    '<details class="frame-more"><summary>更多</summary><div>'+button('skill-move','调整归属',id)+button('skill-remove','删除',id,'danger')+'</div></details></div>'+
    '<small>'+h(skillCoverage(stat,skillIndex.children.get(id).length))+'</small></section>';
}
let rosterSkill=null;
function showRoster(id){
  rosterSkill=id;
  const s=model.skills[id];
  const role=skillRoles.find(r=>r.field===rosterField);
  const stat=skillIndex.stats.get(id),registered=stat[role.set],editable=stat[role.uniform];
  const people=model.people.filter(p=>registered.has(p.id));
  const nameCounts=new Map();
  for(const p of model.people)nameCounts.set(p.name,(nameCounts.get(p.name)||0)+1);
  const members=status=>{
    const list=model.people.filter(p=>p.status===status&&(editable||registered.has(p.id))).sort((a,b)=>Number(registered.has(b.id))-Number(registered.has(a.id)));
    return '<div class="roster-group"><b>'+status+' · '+people.filter(p=>p.status===status).length+' 人'+role.label+'</b>'+list.map(p=>
      '<label class="roster-row" data-roster="'+h(p.name.toLocaleLowerCase())+'"><input type="checkbox" data-owner="'+h(p.id)+'" '+(registered.has(p.id)?'checked ':'')+(editable?'':'disabled')+'><span>'+h(p.name)+(nameCounts.get(p.name)>1?' · '+h(p.id.slice(0,6)):'')+'</span></label>').join('')+'</div>';
  };
  dialog.innerHTML='<header><h2>'+h(s.name)+' · 成员详情</h2></header><section><div class="role-switch">'+skillRoles.map(r=>button('skill-role',r.label+'人 '+stat[r.set].size,r.field,rosterField===r.field?'selected':'')).join('')+'</div>'+
    (!editable?'<p>叶子技能的'+role.label+'人不同，请进入子项分别修改。</p>':skillIndex.children.get(id).length?'<p>叶子名单一致，修改将同步到每个叶子。</p>':'')+
    '<input type="search" id="holder-search" aria-label="查找团队成员" placeholder="查找成员" value="'+h(memberQuery)+'"><div class="skill-roster">'+members('在队')+members('已离队')+'<small class="no-holders" hidden>没有匹配的成员</small></div></section><footer>'+button('cancel','完成')+'</footer>';
  filterRoster();if(!dialog.open)dialog.showModal();
}
function showRelations(id){
  const edges=model.skillEdges.map((e,i)=>{
    if(e.from!==id && e.to!==id)return '';
    const other=e.from===id?e.to:e.from;
    return '<div class="edge-row">'+button('skill-find',(e.undirected?'↔ ':e.from===id?'→ ':'← ')+h(model.skills[other].name),other)+button('skill-edge-edit',h(e.label||'编辑关系'),String(i))+'</div>';
  }).join('');
  dialog.innerHTML='<h2>'+h(model.skills[id].name)+' · 关联技能</h2>'+(edges||'<p>暂无关联技能</p>')+'<footer>'+button('skill-port','连接另一项技能',id)+button('cancel','关闭')+'</footer>';
  if(!dialog.open)dialog.showModal();
}
function filterRoster(){
  const rows=dialog.querySelectorAll('.roster-row');
  let shown=0;
  for(const row of rows){row.hidden=!row.dataset.roster.includes(memberQuery.trim().toLocaleLowerCase());if(!row.hidden)shown++}
  const empty=dialog.querySelector('.no-holders');if(empty)empty.hidden=shown!==0;
}
function skillTreeView(){
  const entries=levelItems();
  const crumbs=skillLevel?'<nav class="skill-path" aria-label="技能路径">'+button('skill-back','← 返回')+button('skill-level','团队技能树')+
    skillPath(skillLevel).map(key=>' › '+button('skill-level',h(model.skills[key].name),key)).join('')+'</nav>':'';
  const actions='<input type="search" id="skill-search" maxlength="80" aria-label="查找技能" placeholder="查找技能名称" value="'+h(skillSearch)+'">'+
    (entries.length?'<div class="scale-tools" role="group" aria-label="技能画布缩放"><button data-act="skill-minus" aria-label="缩小画布">−</button><output>'+
      Math.round(skillZoom*100)+'%</output><button data-act="skill-plus" aria-label="放大画布">＋</button>'+button('skill-fit','全览')+'</div>':'')+
    button('skill-reset','视图复位')+button('skill-add','＋ 新建技能','','primary');
  const gaps=entries.filter(([id])=>skillIndex.stats.get(id).gaps).length;
  const bar=pageHeading('团队技能树',entries.length+' 项本层技能　·　'+gaps+' 项存在空缺',actions)+crumbs;
  const focusInfo=skillLevel?'<details class="focus-info" '+(!entries.length?'open':'')+'><summary>'+h(model.skills[skillLevel].name)+' · 技能详情</summary><div class="focus-holders holders">'+(activeRoleNames(skillIndex.stats.get(skillLevel))||'暂无在队负责人')+'</div>'+skillDetails(skillLevel)+'</details>':'';
  return bar+'<div id="skill-results"></div>'+focusInfo+'<div class="skill-layout"><div class="skill-board">'+(source?'<div class="link-instruction">从「'+h(model.skills[source].name)+'」连到哪项技能？'+button('skill-stop','取消连线')+'</div>':'')+
    '<div class="surface skill-surface" tabindex="0" aria-label="技能画布"><div class="network skill-network" style="transform:translate('+cameraX+'px,'+cameraY+'px) scale('+skillZoom+')">'+skillScene(entries.map(([id])=>id))+'<svg class="skill-wires cross-wires" aria-hidden="true"></svg></div>'+(!entries.length?'<div class="empty-level">'+button('skill-add',skillLevel?'＋ 添加第一项子技能':'＋ 添加第一项技能')+'</div>':'')+'</div>'+
    '<div class="canvas-hint"><span class="legend-mastered">已掌握</span><span class="legend-exploring">探索中</span><span class="legend-vacant">空缺</span>　·　滚轮缩放　·　单击展开　·　⛶ 聚焦</div></div></div>';
}
function drawSkillLines(){
  const net=document.querySelector('.skill-network');if(!net)return;
  applyCamera();
  for(const scene of [net,...net.querySelectorAll('.frame-children')])drawSceneLines(scene);
  drawSceneLines(net,true);
}
function drawSceneLines(net,cross=false){
  const nodes=new Map([...net.querySelectorAll(cross?'[data-vertex]':':scope > [data-vertex]')].map(el=>[el.dataset.vertex,el]));
  const arrow=cross?'skill-cross-arrow':'skill-arrow-'+(net.closest('[data-vertex]')?.dataset.vertex||'root');
  const directions=new Set(model.skillEdges.map(e=>e.from+'|'+e.to));
  const rows=model.skillEdges.map((e,index)=>{
    const a=nodes.get(e.from),b=nodes.get(e.to);
    if(!a||!b||(cross&&a.parentElement===b.parentElement))return '';
    // Between different frames project each endpoint into root world coordinates.
    const center=el=>{
      if(!cross)return [el.offsetLeft+el.offsetWidth/2,el.offsetTop+el.offsetHeight/2];
      const origin=net.getBoundingClientRect(),rect=el.getBoundingClientRect();
      return [(rect.left+rect.width/2-origin.left)/skillZoom,(rect.top+rect.height/2-origin.top)/skillZoom];
    };
    const ac=center(a),bc=center(b);
    const dx=bc[0]-ac[0],dy=bc[1]-ac[1];if(!dx&&!dy)return '';
    const edge=(el)=>Math.min(el.offsetWidth/(2*Math.abs(dx)),el.offsetHeight/(2*Math.abs(dy)));
    const start=edge(a),end=edge(b);
    const x1=ac[0]+dx*start,y1=ac[1]+dy*start,x2=bc[0]-dx*end,y2=bc[1]-dy*end;
    const bend=directions.has(e.to+'|'+e.from)?24:0,len=Math.hypot(dx,dy);
    const cx=(x1+x2)/2-dy*bend/len,cy=(y1+y2)/2+dx*bend/len;
    const curve='M '+x1+' '+y1+' Q '+cx+' '+cy+' '+x2+' '+y2;
    return '<g data-act="skill-edge-edit" data-id="'+index+'"><path class="edge-hit" d="'+curve+'"/><path class="relation" d="'+curve+'" '+(e.undirected?'':'marker-end="url(#'+h(arrow)+')"')+'/>'+
      (e.label?'<text x="'+((x1+x2+2*cx)/4)+'" y="'+((y1+y2+2*cy)/4-5)+'" text-anchor="middle">'+h(e.label)+'</text>':'')+'</g>';
  }).join('');
  net.querySelector(cross?':scope > .cross-wires':':scope > .skill-wires').innerHTML='<defs><marker id="'+h(arrow)+'" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8" fill="#827b9f"/></marker></defs>'+rows;
}
function showSkillResults(){
  const area=document.querySelector('#skill-results');if(!area)return;
  filterRoster();
  const q=skillSearch.trim().toLocaleLowerCase();
  const found=Object.entries(model.skills).filter(([,s])=>s.name.toLocaleLowerCase().includes(q));
  area.innerHTML=q?'<div class="skill-results">'+(found.map(([id,s])=>button('skill-find',h(pathName(id)),id)).join('')||'没有匹配的技能')+'</div>':'';
}
document.addEventListener('input',e=>{
  if(e.target.id==='holder-search'){memberQuery=e.target.value;filterRoster()}
  if(e.target.id==='skill-search'){skillSearch=e.target.value;showSkillResults()}});
function skillDialog(form,title,body,actions){
  dialog.innerHTML='<form id="'+form+'"><h2>'+h(title)+'</h2>'+body+'<footer>'+actions+button('cancel','取消')+'<button class="primary">'+(form==='skill-delete'?'确认删除':'保存')+'</button></footer></form>';
  if(!dialog.open)dialog.showModal();
}
function editSkill(id){
  const s=model.skills[id];
  const inherited=skillLevel&&!skillIndex.children.get(skillLevel).length?skillIndex.stats.get(skillLevel):null;
  const choices=role=>model.people.map(p=>'<label><input type="checkbox" name="'+role.field+'" value="'+h(p.id)+'" '+(inherited?.[role.set].has(p.id)?'checked':'')+'> '+h(p.name)+(model.people.some(o=>o!==p&&o.name===p.name)?' · '+h(p.id.slice(0,6)):'')+' '+statusTag(p)+'</label>').join('');
  skillDialog('skill-edit',s?'编辑技能':skillLevel?'新建子技能':'新建技能',
    '<input type="hidden" name="skillId" value="'+h(id)+'">'+field('技能名称','<input name="name" maxlength="80" required value="'+h(s?.name)+'" autofocus>')+
    field('备注说明','<textarea name="note" rows="3">'+h(s?.note)+'</textarea>')+
    (s?'':(skillLevel&&!skillIndex.children.get(skillLevel).length?'<p>第一项子技能默认承接当前技能的掌握与探索名单，可在下方调整。</p>':'')+skillRoles.map(r=>'<fieldset class="holder-list"><legend>'+r.label+'成员</legend>'+(choices(r)||'团队尚无成员')+'</fieldset>').join('')),'');

}
function editEdge(index,from,to){
  const e=model.skillEdges[index];
  from=e?.from||from;to=e?.to||to;
  const opts=Object.entries(model.skills).map(([id,s])=>[id,s.name]);
  skillDialog('skill-edge','技能关系','<input type="hidden" name="index" value="'+index+'">'+field('起点','<select name="from">'+options(opts,from)+'</select>')+
    field('终点','<select name="to">'+options(opts,to)+'</select>')+field('关系名称（选填）','<input name="label" maxlength="80" placeholder="例如：包含、前置" value="'+h(e?.label)+'">')+
    field('方向','<select name="direction">'+options([['directed','从起点指向终点'],['both','无方向关联']],e?.undirected?'both':'directed')+'</select>'),
    e?button('skill-edge-remove','解除关系',String(index),'danger'):'');
}
function focusSkill(id){
  const el=board.querySelector('[data-vertex="'+CSS.escape(id)+'"] .skill-face');
  if(!el)return;
  const surface=el.closest('.skill-surface').getBoundingClientRect(),r=el.getBoundingClientRect();
  if(r.right<surface.left+20||r.left>surface.right-20)cameraX+=(surface.left+surface.right-r.left-r.right)/2;
  if(r.bottom<surface.top+20||r.top>surface.bottom-20)cameraY+=(surface.top+surface.bottom-r.top-r.bottom)/2;
  applyCamera();el.focus({preventScroll:true});
}
function selectSkill(id){
  if(id && !board.querySelector('[data-vertex="'+CSS.escape(id)+'"]'))navigateLevel(model.skills[id].parent);
  selectedSkill=id;source=null;linking=false;skillSearch='';
  if(id)expandedSkills.add(id);
  render();if(id)focusSkill(id);
}
function toggleFrame(id){
  if(source){connectSkills(source,id);return}
  if(expandedSkills.delete(id))selectedSkill=null;
  else {expandedSkills.add(id);selectedSkill=id}
  render();focusSkill(id);
}
function startSkillLink(id){
  if(Object.keys(model.skills).length<2){notify('先添加另一项技能，再连接两张卡片');return}
  source=id;linking=true;render();focusSkill(id);
}
function connectSkills(from,to){
  if(from===to){notify('请选择另一项技能');return}
  const existing=model.skillEdges.some(e=>(e.from===from&&e.to===to)||(e.undirected&&e.from===to&&e.to===from));
  if(!existing){model.skillEdges.push({from,to,label:'',undirected:false});save()}
  selectSkill(from);notify(existing?'两项技能已有这条关系':'已连接，可点击连线设置关系');
}

function handleSkillClick(act,id,event){
  if(act==='skills'||act==='skill-profile'){
    if(!discardDraft())return true;
    if(dialog.open)dialog.close();
    view='skills';detail=null;resetSkillCanvas();
    render();if(act==='skill-profile')selectSkill(id);
    return true;
  }
  if(!act.startsWith('skill-'))return false;
  if(act==='skill-enter'||act==='skill-level')navigateLevel(id,act==='skill-enter');
  if(act==='skill-back')returnLevel();
  if(act==='skill-reset')scaleSkillCanvas(act);
  if(act==='skill-size'){
    const size=model.skills[id].cardSize||{width:235,height:80};
    skillDialog('skill-size','卡片尺寸','<input type="hidden" name="skillId" value="'+h(id)+'">'+
      field('宽度（像素）','<input type="number" name="width" min="180" max="900" required value="'+size.width+'">')+
      field('最小高度（像素）','<input type="number" name="height" min="64" max="640" required value="'+size.height+'">'),
      button('skill-default-size','恢复默认尺寸',id));
  }
  if(act==='skill-default-size'){delete model.skills[id].cardSize;save();dialog.close();render()}
  if(act==='skill-members'){rosterField='skills';memberQuery='';showRoster(id)}
  if(act==='skill-relations')showRelations(id);
  if(act==='skill-move'){
    const blocked=new Set(skillIndex.subtree(id));
    const dest=[['','团队根画布'],...Object.keys(model.skills).filter(k=>!blocked.has(k)).map(k=>[k,pathName(k)])];
    skillDialog('skill-reparent','调整「'+model.skills[id].name+'」的归属','<input type="hidden" name="skillId" value="'+h(id)+'">'+field('移入画布','<select name="dest">'+options(dest,model.skills[id].parent||'')+'</select>')+'<p>子树及连线一起移动。若目标原本有掌握人或探索人，会用一张子卡保留其原名单。</p>','');
  }
  if(act==='skill-add'){source=null;linking=false;render();editSkill('')}
  if(act==='skill-role'&&skillRoles.some(r=>r.field===id)){rosterField=id;memberQuery='';showRoster(rosterSkill)}
  if(act==='skill-edit')editSkill(id);
  if(act==='skill-stop'){const prev=source;source=null;linking=false;render();if(prev)focusSkill(prev)}
  if(act==='skill-port'){if(dialog.open)dialog.close();startSkillLink(id)}
  if(act==='skill-open')toggleFrame(id);
  if(act==='skill-find'){if(dialog.open)dialog.close();if(source)connectSkills(source,id);else selectSkill(id)}
  if(['skill-minus','skill-plus','skill-fit'].includes(act))scaleSkillCanvas(act);
  if(act==='skill-edge-edit'){source=null;linking=false;render();editEdge(Number(id))}
  if(act==='skill-edge-remove'){model.skillEdges.splice(Number(id),1);save();dialog.close();render()}
  if(act==='skill-remove'){
    const keys=new Set(skillIndex.subtree(id));
    const tasks=model.cards.filter(c=>c.skills.some(k=>keys.has(k))).length,edges=model.skillEdges.filter(e=>keys.has(e.from)||keys.has(e.to)).length;
    skillDialog('skill-delete','删除「'+model.skills[id].name+'」','<input type="hidden" name="skillId" value="'+h(id)+'"><p>将删除此技能及 '+(keys.size-1)+' 项后代，同时解除 '+holders(id).length+' 位掌握人与 '+skillIndex.stats.get(id).explorers.size+' 位探索人的记录、'+tasks+' 张任务卡的技能引用及 '+edges+' 条连线。</p>','');
  }
  return true;
}
function submitSkillForm(form,values){
  const id=values.get('skillId');
  if(form.id==='skill-size'){
    model.skills[id].cardSize={width:Number(values.get('width')),height:Number(values.get('height'))};
    save();dialog.close();render();return;
  }
  if(form.id==='skill-delete'){
    selectedSkill=null;source=null;linking=false;
    if(skillLevel && skillIndex.subtree(id).includes(skillLevel))navigateLevel(model.skills[id].parent);
    removeSubtree(id);
  }else if(form.id==='skill-reparent'){
    const parent=values.get('dest')||null;
    moveSkill(id,parent);save();dialog.close();navigateLevel(parent);render();selectSkill(id);return;
  }else if(form.id==='skill-edge'){
    const index=Number(values.get('index')),from=values.get('from'),to=values.get('to');
    if(from===to || model.skillEdges.some((e,i)=>i!==index&&e.from===from&&e.to===to)){fail('请选择不同的技能，并避免重复连线。');return}
    const edge={from,to,label:values.get('label').trim(),undirected:values.get('direction')==='both'};
    if(index<0)model.skillEdges.push(edge);else model.skillEdges[index]=edge;
  }else{
    const name=values.get('name').trim();
    if(!name||Object.entries(model.skills).some(([other,s])=>other!==id&&(s.parent??null)===(id?(model.skills[id].parent??null):skillLevel)&&s.name===name)){fail('请填写未使用的技能名称。');return}
    const key=id||uid();
    let skill=model.skills[key];
    if(!skill){
      skill=model.skills[key]={...nextSkillPosition(skillLevel),parent:skillLevel};
      if(skillLevel&&!skillIndex.children.get(skillLevel).length){
        for(const p of model.people)for(const r of skillRoles)if(p[r.field])p[r.field]=p[r.field].filter(k=>k!==skillLevel);
      }
    }
    Object.assign(skill,{name,note:values.get('note').trim()});
    if(!id)for(const r of skillRoles)for(const member of values.getAll(r.field)){
      const p=model.people.find(p=>p.id===member);(p[r.field]??=[]).push(key);
    }
    selectedSkill=key;memberQuery='';skillSearch='';
  }
  save();dialog.close();render();if(selectedSkill)focusSkill(selectedSkill);
}
