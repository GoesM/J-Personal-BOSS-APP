'use strict';
let rosterField='skills',skillSearch='', selectedSkill=null, memberQuery='', skillZoom=1;
function resetSkillCanvas(){
  rosterField='skills';skillSearch='';selectedSkill=null;memberQuery='';skillZoom=1;
  source=null;skillLevel=null;cameraX=0;cameraY=0;levelViews.clear();expandedSkills=new Set();focusHistory.length=0;
  if(model&&view==='skills'){
    skillLevel=lastCanvasLevel('skill');
    if(skillLevel&&model.skills[skillLevel]?.document)skillLevel=model.skills[skillLevel].parent??null;
    const saved=readCanvasView('skill',skillLevel);
    if(saved){({x:cameraX,y:cameraY,zoom:skillZoom}=saved.camera);expandedSkills=new Set(saved.open)}
  }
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
function coverageLabel(field,count,total){
  if(field==='exploring')return '正在探索';
  return count===total?'完整掌握':'分项掌握';
}
function personCoverageButton(id,p,field,showName){
  const stat=skillIndex.stats.get(id),count=stat.counts[field].get(p.id);
  const label=coverageLabel(field,count,stat.leaves),fraction=count+'/'+stat.leaves;
  const avatar=showName&&canvasPeopleMode()==='avatars'?memberAvatar(p):'';
  return '<button type="button" class="quick-role coverage-person" data-act="skill-person-coverage" data-id="'+h(id)+'" data-person="'+h(p.id)+'" data-field="'+field+
    '" title="'+h(p.name+' · '+label+' '+fraction+'，查看末级技能')+'" aria-label="'+h('查看'+p.name+'的'+label+'明细，'+fraction+' 项')+'">'+avatar+
    (showName?'<span class="canvas-person-name">'+h(p.name)+'</span>':'<span>'+label+'</span>')+'<small>'+fraction+'</small></button>';
}
function parentSkillPeople(id,stat){
  const total=stat.leaves,mastered=total-stat.gaps-stat.exploringLeaves;
  const groups=new Map([['完整掌握',[]],['分项掌握',[]],['正在探索',[]]]);
  for(const p of model.people){
    if(p.status!=='在队')continue;
    for(const {field} of skillRoles){
      const count=stat.counts[field].get(p.id);
      if(count)groups.get(coverageLabel(field,count,total)).push(personCoverageButton(id,p,field,true));
    }
  }
  let html='<button type="button" class="quick-role team-coverage" data-act="skill-members" data-id="'+h(id)+'" title="查看或调整成员名单">'+
    skillStateLabels[stat.state]+' · 团队已掌握 <b>'+mastered+'/'+total+'</b> 项</button>';
  for(const [label,people] of groups){
    if(!people.length)continue;
    const field=label==='正在探索'?'exploring':'skills';
    html+='<div class="coverage-row canvas-people" data-mode="'+canvasPeopleMode()+'" data-role="'+field+'">'+
      '<button type="button" class="quick-role canvas-role-label" data-act="skill-quick-'+field+'" data-id="'+h(id)+'" title="查看或调整名单">'+label+'</button>'+
      '<span class="canvas-person-list">'+people.join('')+'</span></div>';
  }
  return html;
}
function activeSkillPeople(id){
  const summary=skillIndex.stats.get(id);
  if(skillIndex.children.get(id).length)return parentSkillPeople(id,summary);
  return skillRoles.map(role=>{
    const active=model.people.filter(p=>p.status==='在队'&&summary[role.set].has(p.id));
    return '<button type="button" class="quick-role" data-act="skill-quick-'+role.field+'" data-id="'+h(id)+'" title="修改'+role.label+'人">'+
      canvasPeople(active,role.label+' · 待分配',role)+'</button>';
  }).join('');
}
function skillNode([id,s]){
  const summary=skillIndex.stats.get(id),kids=skillIndex.children.get(id);
  const roster=activeSkillPeople(id);
  const label=skillCoverage(summary,kids.length);
  const open=expandedSkills.has(id),group=open&&kids.length>0;
  const tone=progressTone(skillProgressCounts(summary));
  return '<article class="skill-vertex '+summary.state+(open?' unfolded':'')+(group?' skill-group':'')+(source===id?' chosen':'')+'" data-vertex="'+h(id)+'"'+progressCardStyle(tone,!open&&s.cardSize)+'><div class="frame-head">'+
    '<div class="skill-title-block"><button type="button" class="skill-face" data-act="skill-inspect" data-id="'+h(id)+'" title="'+h(label)+' · 单击查看，双击改名">'+SkillInspector.fileMark(s.document)+'<strong>'+h(s.name)+'</strong></button>'+SkillInspector.preview(id,s,open)+'<div class="holders">'+roster+'</div></div>'+
    canvasFrameActions(id,s.name,open,'skill')+'</div>'+
    (open?skillDetails(id):'<button type="button" class="skill-resize" data-act="skill-size" data-id="'+h(id)+'" aria-label="调整卡片尺寸" title="拖动调整尺寸，点击输入尺寸"></button>')+(group?'<div class="frame-children">'+skillScene(kids)+'</div>':'')+
    '<button type="button" class="skill-port" data-act="skill-port" data-id="'+h(id)+'" title="连接到另一项技能" aria-label="从'+h(s.name)+'连线">↗</button></article>';
}
function skillScene(ids){
  return '<svg class="skill-wires" role="group" aria-label="技能连线"></svg>'+ids.map(id=>skillNode([id,model.skills[id]])).join('');
}
function skillDetails(id){
  const s=model.skills[id],stat=skillIndex.stats.get(id);
  return '<section class="frame-detail"><p>'+h(s.note||'尚未填写备注')+'</p><div class="frame-tools">'+
    button('skill-inspect',s.document?'阅读文档':'技能详情',id)+button('skill-members','成员详情',id)+button('skill-edit','编辑',id)+
    '<details class="frame-more"><summary>更多</summary><div>'+button('skill-move','调整归属',id)+button('skill-remove','删除',id,'danger')+'</div></details></div>'+
    '<small>'+h(skillCoverage(stat,skillIndex.children.get(id).length))+'</small></section>';
}
let rosterSkill=null;
function showPersonCoverage(id,trigger){
  const {person,field}=trigger.dataset,stat=skillIndex.stats.get(id);
  const p=model.people.find(p=>p.id===person),count=stat.counts[field].get(person);
  const prefix=skillPath(id).length;
  const leaves=skillIndex.subtree(id).filter(key=>!skillIndex.children.get(key).length&&skillIndex.stats.get(key).counts[field].has(person));
  const back=dialog.contains(trigger)?button('skill-role','返回成员详情',field):'';
  dialog.innerHTML='<header><h2>'+h(p.name)+' · '+coverageLabel(field,count,stat.leaves)+'</h2></header><section><p>'+
    h(model.skills[id].name)+' · '+count+'/'+stat.leaves+' 项末级技能</p><ul class="coverage-leaves">'+leaves.map(key=>
      '<li>'+h(skillPath(key).slice(prefix).map(part=>model.skills[part].name).join(' › '))+'</li>').join('')+
    '</ul></section><footer>'+back+button('cancel','关闭')+'</footer>';
  if(!dialog.open)dialog.showModal();
}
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
      '<div class="coverage-roster-row" data-roster="'+h(p.name.toLocaleLowerCase())+'"><label class="roster-row"><input type="checkbox" data-owner="'+h(p.id)+'" '+(registered.has(p.id)?'checked ':'')+(editable?'':'disabled')+'><span>'+h(p.name)+(nameCounts.get(p.name)>1?' · '+h(p.id.slice(0,6)):'')+'</span></label>'+
      (skillIndex.children.get(id).length&&registered.has(p.id)?personCoverageButton(id,p,role.field,false):'')+'</div>').join('')+'</div>';
  };
  dialog.innerHTML='<header><h2>'+h(s.name)+' · 成员详情</h2></header><section><div class="role-switch">'+skillRoles.map(r=>button('skill-role',r.label+'人 '+stat[r.set].size,r.field,rosterField===r.field?'selected':'')).join('')+'</div>'+
    (!editable?'<p>叶子技能的'+role.label+'人不同，请进入子项分别修改。</p>':skillIndex.children.get(id).length?'<p>叶子名单一致，修改将同步到每个叶子。</p>':'')+
    '<input type="search" id="holder-search" aria-label="查找团队成员" placeholder="查找成员" value="'+h(memberQuery)+'"><div class="skill-roster">'+members('在队')+members('已离队')+'<small class="no-holders" hidden>没有匹配的成员</small></div></section><footer>'+button('cancel','完成')+'</footer>';
  filterRoster();if(!dialog.open)dialog.showModal();
}
function filterRoster(){
  const rows=dialog.querySelectorAll('[data-roster]');
  let shown=0;
  for(const row of rows){row.hidden=!row.dataset.roster.includes(memberQuery.trim().toLocaleLowerCase());if(!row.hidden)shown++}
  const empty=dialog.querySelector('.no-holders');if(empty)empty.hidden=shown!==0;
}
function skillTreeView(){
  const entries=levelItems();
  const crumbs=skillLevel?'<nav class="skill-path" aria-label="技能路径">'+button('skill-back','← 返回')+button('skill-level','技能总览')+
    skillPath(skillLevel).map(key=>' › '+button('skill-level',h(model.skills[key].name),key)).join('')+'</nav>':'';
  const actions='<div class="canvas-search"><input type="search" id="skill-search" maxlength="80" aria-label="查找技能" placeholder="查找技能名称" autocomplete="off" aria-controls="skill-results" value="'+h(skillSearch)+'">'+
    '<div id="skill-results" class="canvas-results" hidden></div></div>'+
    ((entries.length||(!skillLevel&&directoryChildren('s',treeFolder).length))?'<div class="scale-tools" role="group" aria-label="技能画布缩放"><button data-act="skill-minus" aria-label="缩小画布">−</button><output>'+
      Math.round(skillZoom*100)+'%</output><button data-act="skill-plus" aria-label="放大画布">＋</button>'+button('skill-fit','全览')+'</div>':'')+
    button('skill-reset','视图复位')+SkillInspector.addButton()+
    canvasMoreTools(canvasPeopleControl()+(treeFolder&&!skillLevel?'':graphAssistantButton())+
      (skillLevel?'':button('dir-s-open','超级可视化',treeFolder||'')+button('dir-s-new','＋ 子技能树',treeFolder||'')))+
    button('skill-add',skillLevel?'＋ 新建子技能':'＋ 新建技能主干','','primary');
  const gaps=entries.filter(([id])=>skillIndex.stats.get(id).gaps).length;
  const bar=pageHeading(skillLevel?model.skills[skillLevel].name:skillDirs.nodes.get(treeFolder)?.name||'团队技能树',entries.length+' 项本层技能　·　'+gaps+' 项存在空缺',actions)+directoryTrail('s',treeFolder)+crumbs;
  const focusInfo=skillLevel?'<details class="focus-info" '+(!entries.length?'open':'')+'><summary>'+h(model.skills[skillLevel].name)+' · 技能详情</summary><div class="focus-holders holders">'+activeSkillPeople(skillLevel)+'</div>'+skillDetails(skillLevel)+'</details>':'';
  return bar+focusInfo+'<div class="skill-layout"><div class="skill-board">'+(source?'<div class="link-instruction">从「'+h(model.skills[source].name)+'」连到哪项技能？'+button('skill-stop','取消连线')+'</div>':'')+
    '<div class="surface skill-surface" tabindex="0" aria-label="技能画布"><div class="network skill-network" style="transform:translate('+cameraX+'px,'+cameraY+'px) scale('+skillZoom+')">'+skillScene(entries.map(([id])=>id))+(!skillLevel?directoryCanvasItems('s',treeFolder):'')+'<svg class="skill-wires cross-wires" role="group" aria-label="跨层技能连线"></svg></div>'+(!entries.length&&(skillLevel||!directoryChildren('s',treeFolder).length)?'<p class="empty-level">暂无'+(skillLevel?'子技能':'技能')+'</p>':'')+'</div>'+
    '<div class="canvas-hint"><span class="legend-mastered">已掌握</span><span class="legend-exploring">探索中</span><span class="legend-vacant">空缺</span>　·　滚轮缩放　·　Ctrl + 单击多选　·　拖动悬停移入</div></div></div>';
}
function drawSkillLines(){
  const net=document.querySelector('.skill-network');if(!net)return;
  applyCamera();
  const origin=net.getBoundingClientRect();
  const nodes=new Map(Array.from(net.querySelectorAll('[data-vertex]'),el=>[el.dataset.vertex,el]));
  const records=measureWireNodes(nodes,origin,skillZoom,'skill-group',':scope>.frame-head');
  const parentOf=id=>model.skills[id].parent??null;
  const rows=[];
  model.skillEdges.forEach((edge,index)=>{
    const from=visibleWireEndpoint(edge.from,nodes,parentOf),to=visibleWireEndpoint(edge.to,nodes,parentOf);
    if(from!=null&&to!=null&&from!==to)rows.push({from,to,edge,index});
  });
  groupWireLanes(rows,records);
  const channels=[];
  const layers=new Map(Array.from(net.querySelectorAll('.skill-wires'),layer=>[layer,[]]));
  for(const row of rows){
    const a=nodes.get(row.from),b=nodes.get(row.to),layer=a.parentElement===b.parentElement?
      a.parentElement.querySelector(':scope>.skill-wires'):net.querySelector(':scope>.cross-wires');
    layers.get(layer).push(row);
  }
  for(const [layer,items] of layers){
    const frame=wireRect(layer.parentElement,origin,skillZoom),shift='translate('+(-frame.x)+' '+(-frame.y)+')';
    const paths=items.map(row=>{
      const {edge,index}=row,g=routeVisibleWire(row,records,channels);
      const title=model.skills[edge.from].name+(edge.undirected?' — ':' → ')+model.skills[edge.to].name+(edge.label?' · '+edge.label:'');
      return '<g data-act="skill-wire" aria-pressed="false" data-id="'+index+'" data-projected="'+(row.from!==edge.from||row.to!==edge.to)+'" tabindex="0" role="button" aria-label="'+h(title+'（单击选中，双击编辑）')+'" transform="'+shift+'"><title>'+h(title)+'</title><path class="edge-hit" d="'+g.d+'"/><path class="relation" d="'+g.d+'" '+(edge.undirected?'':'marker-end="url(#skill-end-arrow)"')+'/>'+
        (edge.label?'<text x="'+g.label.x+'" y="'+(g.label.y-5)+'" text-anchor="middle">'+h(edge.label.length>22?edge.label.slice(0,21)+'…':edge.label)+'</text>':'')+'</g>';
    }).join('');
    const arrow=layer===net.firstElementChild?'<defs><marker id="skill-end-arrow" viewBox="0 0 9 9" refX="8" refY="4.5" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto"><path d="M1 1 L8 4.5 L1 8" fill="none" stroke="#827b9f" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>':'';
    layer.innerHTML=arrow+paths;
  }
}
function showSkillResults(open=false){
  const area=document.querySelector('#skill-results');if(!area)return;
  filterRoster();
  const q=skillSearch.trim().toLocaleLowerCase();
  area.hidden=!open||!q;
  if(area.hidden){area.replaceChildren();return}
  const trunk=skillLevel&&skillPath(skillLevel)[0];
  const found=Object.entries(model.skills).filter(([id,s])=>(s.name+' '+(s.document?.name||'')).toLocaleLowerCase().includes(q)&&(trunk?skillPath(id)[0]===trunk:(model.skills[skillPath(id)[0]].directory??null)===treeFolder));
  area.innerHTML=found.map(([id])=>button('skill-find',h(pathName(id)),id)).join('')||'<small>没有匹配的技能</small>';
  area.scrollTop=0;
}
document.addEventListener('input',e=>{
  if(e.target.id==='holder-search'){memberQuery=e.target.value;filterRoster()}
  if(e.target.id==='skill-search'){skillSearch=e.target.value;showSkillResults(true)}});
function skillDialog(form,title,body,actions){
  dialog.innerHTML='<form id="'+form+'"><h2>'+h(title)+'</h2>'+body+'<footer>'+actions+button('cancel','取消')+'<button class="primary">'+(form==='skill-delete'?'确认删除':'保存')+'</button></footer></form>';
  if(!dialog.open)dialog.showModal();
}
function editSkill(id){
  const s=model.skills[id];
  const inherited=skillLevel&&!skillIndex.children.get(skillLevel).length?skillIndex.stats.get(skillLevel):null;
  skillDialog('skill-edit',s?'编辑技能':skillLevel?'新建子技能':'新建技能',
    '<input type="hidden" name="skillId" value="'+h(id)+'">'+field('技能名称','<input name="name" maxlength="80" required value="'+h(s?.name)+'" autofocus>')+
    field('备注说明','<textarea name="note" rows="3">'+h(s?.note)+'</textarea>')+
    (s?'':(skillLevel&&!skillIndex.children.get(skillLevel).length?'<p>第一项子技能默认承接当前技能的掌握与探索名单，可在下方调整。</p>':'')+skillRoles.map(r=>rosterPicker(r.label+'人',r.field,model.people,inherited?.[r.set]??new Set())).join('')),'');

}
function editEdge(index,from,to){
  const e=model.skillEdges[index];
  from=e?.from||from;to=e?.to||to;
  const opts=Object.keys(model.skills).map(id=>[id,pathName(id)]);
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
  selectedSkill=id;source=null;skillSearch='';
  render();if(id){SkillInspector.open(id);focusSkill(id)}
}
function skillNameError(name,id){
  if(!name||name.length>80)return '技能名称须为 1–80 个字符。';
  const parent=id?(model.skills[id].parent??null):skillLevel;
  if(name!==model.skills[id]?.name&&Object.values(model.skills).some(s=>(s.parent??null)===parent&&(parent||(s.directory??null)===treeFolder)&&s.name===name))
    return '同一层级已有此名称，请换一个技能名称。';
  return '';
}
function renameSkillInline(face){
  const id=face.dataset.id,skill=model.skills[id];
  const input=document.createElement('input');
  input.className='skill-rename';input.maxLength=80;input.value=skill.name;input.setAttribute('aria-label','技能名称');
  face.replaceWith(input);input.focus({preventScroll:true});input.select();
  let finished=false;
  function finish(commit,keyboard){
    if(finished||!input.isConnected)return;
    const name=input.value.trim(),error=commit?skillNameError(name,id):'';
    if(error&&keyboard){input.setCustomValidity(error);input.reportValidity();return}
    finished=true;commitSkillTitle=null;
    input.replaceWith(face);
    if(error)notify(error+' 已保留原名。');
    else if(commit&&name!==skill.name){
      skill.name=name;save();
      face.querySelector('strong').textContent=name;
      SkillInspector.refresh();
      const card=face.closest('[data-vertex]');
      for(const control of card.querySelectorAll(':scope > .frame-head .frame-control'))
        control.setAttribute('aria-label',control.title+'：'+name);
      card.querySelector(':scope > .skill-port').setAttribute('aria-label','从'+name+'连线');
      const nav=board.querySelector('.branch-list [data-id="'+CSS.escape(id)+'"] span');
      if(nav)nav.textContent=name;
      if(skillSearch)showSkillResults();
    }
    layoutSkillFrames();drawSkillLines();
    if(keyboard)face.focus({preventScroll:true});
  }
  commitSkillTitle=()=>finish(true,false);
  input.addEventListener('input',()=>input.setCustomValidity(''));
  input.addEventListener('blur',()=>finish(true,false));
  input.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(e.isComposing||e.keyCode===229||!['Enter','Escape'].includes(e.key))return;
    e.preventDefault();finish(e.key==='Enter',true);
  });
}
let skillTitleTimer,commitSkillTitle=null;
document.addEventListener('pointerdown',e=>{
  clearTimeout(skillTitleTimer);
  if(commitSkillTitle&&!e.target.closest('.skill-rename')){
    const finish=commitSkillTitle;commitSkillTitle=null;finish();
  }
},true);
document.addEventListener('dblclick',e=>{
  const face=e.target.closest('.skill-face');
  if(!face||source||e.ctrlKey||e.button!==0)return;
  clearTimeout(skillTitleTimer);e.preventDefault();renameSkillInline(face);
});
function toggleFrame(id){
  if(source){connectSkills(source,id);return}
  if(expandedSkills.delete(id))selectedSkill=null;
  else {expandedSkills.add(id);selectedSkill=id}
  render();focusSkill(id);
}
function startSkillLink(id){
  if(Object.keys(model.skills).length<2){notify('先添加另一项技能，再连接两张卡片');return}
  if(source&&source!==id){connectSkills(source,id);return}
  source=id;render();focusSkill(id);
}
function connectSkills(from,to){
  if(from===to){notify('请选择另一项技能');return}
  const existing=model.skillEdges.some(e=>(e.from===from&&e.to===to)||(e.undirected&&e.from===to&&e.to===from));
  if(!existing){model.skillEdges.push({from,to,label:'',undirected:false});save()}
  source=null;render();focusSkill(from);notify(existing?'两项技能已有这条关系':'已连接，可点击连线设置关系');
}

function showSkillFolders(id){
  const current=model.skills[id].parent??null,opened=new Set([null,...skillPath(current)]);
  skillDialog('skill-reparent','调整「'+model.skills[id].name+'」的归属',
    '<input type="hidden" name="skillId" value="'+h(id)+'"><input type="hidden" name="dest" value="'+h(current||'')+'">'+
    '<p>选择移入位置，子技能和连线将一同保留。</p><div class="skill-folders" aria-label="目标目录"></div>','');
  const box=dialog.querySelector('.skill-folders'),dest=dialog.querySelector('[name=dest]');
  function draw(){
    const stack=[[null,0]],rows=[];
    while(stack.length){
      const [key,depth]=stack.pop(),children=skillIndex.children.get(key).filter(child=>child!==id&&!model.skills[child].document&&(key||(model.skills[child].directory??null)===treeFolder));
      const value=key??'',label=key?model.skills[key].name:skillDirs.nodes.get(treeFolder)?.name||'团队根画布',open=opened.has(key);
      rows.push('<div class="skill-folder-row" style="--depth:'+depth+'">'+(children.length?
        '<button type="button" data-folder-toggle="'+h(value)+'" aria-expanded="'+open+'" aria-label="'+h((open?'折叠':'展开')+label)+'">'+(open?'▾':'▸')+'</button>':'<span></span>')+
        '<button type="button" data-folder-pick="'+h(value)+'" aria-pressed="'+(dest.value===value)+'">'+h(label)+(key===current?' <small>当前位置</small>':'')+'</button></div>');
      if(open)for(let i=children.length-1;i>=0;i--)stack.push([children[i],depth+1]);
    }
    box.innerHTML=rows.join('');
  }
  draw();
  box.onclick=e=>{
    const btn=e.target.closest('button');if(!btn)return;
    if(btn.hasAttribute('data-folder-toggle')){
      const key=btn.dataset.folderToggle||null;
      if(!opened.delete(key))opened.add(key);
    }else dest.value=btn.dataset.folderPick;
    const attr=btn.hasAttribute('data-folder-toggle')?'data-folder-toggle':'data-folder-pick';
    draw();box.querySelector('['+attr+'="'+CSS.escape(btn.getAttribute(attr))+'"]')?.focus({preventScroll:true});
  };
}

function handleSkillClick(act,id,event){
  if(act==='skills'||act==='skill-profile'){
    if(!discardDraft())return true;
    if(dialog.open)dialog.close();
    treeFolder=act==='skill-profile'?(model.skills[skillPath(id)[0]].directory??null):null;view='skills';resetSkillCanvas();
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
  if(['skill-members','skill-quick-skills','skill-quick-exploring'].includes(act)){rosterField=act==='skill-quick-exploring'?'exploring':'skills';memberQuery='';showRoster(id)}
  if(act==='skill-move')showSkillFolders(id);
  if(act==='skill-add'){source=null;render();editSkill('')}
  if(act==='skill-role'&&skillRoles.some(r=>r.field===id)){rosterField=id;memberQuery='';showRoster(rosterSkill)}
  if(act==='skill-edit')editSkill(id);
  if(act==='skill-person-coverage')showPersonCoverage(id,event.target.closest('[data-person]'));
  if(act==='skill-stop'){const prev=source;source=null;render();if(prev)focusSkill(prev)}
  if(act==='skill-port'){if(dialog.open)dialog.close();startSkillLink(id)}
  if(act==='skill-open')toggleFrame(id);
  if(act==='skill-inspect'){
    if(source){connectSkills(source,id);return true}
    const face=event?.target.closest('.skill-face');
    if(!face||!event.detail)SkillInspector.open(id);
    else if(event.detail===1){
      // Keep the title mounted until a second click can reach the same element.
      clearTimeout(skillTitleTimer);
      skillTitleTimer=setTimeout(()=>{if(face.isConnected&&document.activeElement===face&&!dialog.open)SkillInspector.open(id)},270);
    }
  }
  if(act==='skill-find'){if(dialog.open)dialog.close();if(source)connectSkills(source,id);else selectSkill(id)}
  if(['skill-minus','skill-plus','skill-fit'].includes(act))scaleSkillCanvas(act);
  if(act==='skill-wire'){selectCanvasWire('skill',id)}
  if(act==='skill-edge-remove'){model.skillEdges.splice(Number(id),1);save();dialog.close();render()}
  if(act==='skill-remove'){
    const keys=new Set(skillIndex.subtree(id));
    const edges=model.skillEdges.filter(e=>keys.has(e.from)||keys.has(e.to)).length;
    const files=[...keys].map(k=>model.skills[k].document).filter(Boolean);
    skillDialog('skill-delete','删除「'+model.skills[id].name+'」','<input type="hidden" name="skillId" value="'+h(id)+'"><p>将删除此技能及 '+(keys.size-1)+' 项后代，同时解除 '+holders(id).length+' 位掌握人与 '+skillIndex.stats.get(id).explorers.size+' 位探索人的记录、'+edges+' 条连线。</p>'+
      (files.length?'<p class="danger">包含 '+files.length+' 份文档，共 '+SkillInspector.size(files.reduce((n,f)=>n+f.size,0))+'。导入时的源文件不受影响。</p>':''),'');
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
    selectedSkill=null;source=null;
    if(skillLevel && skillIndex.subtree(id).includes(skillLevel))navigateLevel(model.skills[id].parent);
    removeSubtree(id);
  }else if(form.id==='skill-reparent'){
    const parent=values.get('dest')||null;
    if(moveSkills([id],parent))save();dialog.close();navigateLevel(parent);selectedSkill=id;render();focusSkill(id);return;
  }else if(form.id==='skill-edge'){
    const index=Number(values.get('index')),from=values.get('from'),to=values.get('to');
    if(from===to || model.skillEdges.some((e,i)=>i!==index&&e.from===from&&e.to===to)){fail('请选择不同的技能，并避免重复连线。');return}
    const edge={from,to,label:values.get('label').trim(),undirected:values.get('direction')==='both'};
    if(index<0)model.skillEdges.push(edge);else model.skillEdges[index]=edge;
  }else{
    const name=values.get('name').trim();
    const error=skillNameError(name,id);
    if(error){fail(error);return}
    const key=id||uid();
    let skill=model.skills[key];
    if(!skill){
      skill=model.skills[key]={...(formCanvasPoint(form)??nextSkillPosition(skillLevel)),parent:skillLevel,directory:skillLevel?null:treeFolder};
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
