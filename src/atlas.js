'use strict';
const atlasKey=()=>['boss-atlas',session.dir,session.active,view].join('|');
const atlasSaved=new Map();
function atlasState(){
  const key=atlasKey();
  if(!atlasSaved.has(key)){
    let old={};try{old=JSON.parse(localStorage.getItem(key))||{}}catch{}
    atlasSaved.set(key,{zoom:old.zoom||0,x:old.x||0,y:old.y||0,folded:new Set(old.folded||[]),opened:new Set(old.opened||[])});
  }
  return atlasSaved.get(key);
}
function storeAtlas(){
  const s=atlasState();localStorage.setItem(atlasKey(),JSON.stringify({...s,folded:[...s.folded],opened:[...s.opened]}));
}
function skillBranches(){
  return '<div class="branch-list nav-children">'+Object.entries(model.skills).filter(([,s])=>!s.parent).map(([id,s])=>navButton('branch-enter',s.name,'domain',id,view==='skills'&&skillLevel&&skillPath(skillLevel)[0]===id)).join('')+'</div>';
}
function taskDueButton(c){
  return button('edit-due',uiIcon('calendar')+h(c.due||'截止日'),c.id,'quick-due'+(c.due?'':' no-date'));
}
function editDue(id){
  const c=findCard(id);
  dialog.innerHTML='<form id="due-form" data-id="'+h(id)+'"><h2>'+h(c.name)+'</h2>'+field('截止日期（可清空）','<input name="due" type="date" value="'+h(c.due)+'">')+'<footer>'+button('cancel','取消')+'<button class="primary">保存</button></footer></form>';dialog.showModal();
}
document.addEventListener('submit',e=>{
  if(e.target.id!=='due-form')return;
  e.preventDefault();findCard(e.target.dataset.id).due=e.target.elements.due.value;save();dialog.close();render();
});
function graphAssistantButton(){
  const skill=view==='skills'||view==='atlas-skills';
  return button('graph-chat',uiIcon('sparkle')+(skill?'技能树智能体':'项目智能体'),'','canvas-agent-entry');
}
const atlasColors={mastered:'#79dbc1',exploring:'#f4c46d',vacant:'#f58f9c','已完成':'#79dbc1','推进中':'#f4c46d','阻塞':'#f58f9c','未开始':'#a6aecb'};
function diagramNode(x,y,w,body){return '<foreignObject x="'+x+'" y="'+y+'" width="'+w+'" height="78"><div xmlns="http://www.w3.org/1999/xhtml" class="diagram-card">'+body+'</div></foreignObject>'}
function graphic(w,height,body,label){
  return '<svg class="atlas-graph" role="group" aria-label="'+h(label)+'" width="'+w+'" height="'+height+'" viewBox="0 0 '+w+' '+height+'">'+body+'</svg>';
}
function treePortrait(id,index,layout){
  const ids=index.subtree(id),{pos,width:w,base}=skillPortraitLayout(id,ids,layout);
  const links=layout.internal.get(id)||[],fedBySibling=new Set(),successors=new Set();
  for(const e of links){
    if(e.undirected)continue;
    successors.add(e.from);
    if((model.skills[e.from].parent||null)===(model.skills[e.to].parent||null)&&layout.component.get(e.from)!==layout.component.get(e.to))fedBySibling.add(e.to);
  }
  const root=pos.get(id),prefix='wood-'+id;
  let wood='<defs><linearGradient id="'+h(prefix)+'" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#38685b"/><stop offset=".54" stop-color="#9bd5af"/><stop offset="1" stop-color="#e9dfab"/></linearGradient></defs>';
  wood+='<ellipse cx="'+root.x+'" cy="'+(base+3)+'" rx="75" ry="8" fill="#97e5b7" opacity=".09"/><path fill="url(#'+h(prefix)+')" d="M'+(root.x-57)+' '+(base+5)+' Q'+(root.x-5)+' '+(base-2)+' '+(root.x-5)+' '+(base-30)+' L'+(root.x-3)+' '+root.y+' L'+(root.x+4)+' '+root.y+' Q'+(root.x+3)+' '+(base-8)+' '+(root.x+16)+' '+(base-4)+' L'+(root.x+49)+' '+(base+4)+' Q'+root.x+' '+(base-4)+' '+(root.x-57)+' '+(base+5)+'Z"/>';
  let labels='';
  for(const key of ids){
    const point=pos.get(key),kids=index.children.get(key),stat=index.stats.get(key),color=atlasColors[stat.state],{x,y}=point;
    if(key!==id&&!fedBySibling.has(key)){
      const a=pos.get(model.skills[key].parent),delta=x-a.x,thick=Math.min(11,3+Math.sqrt(stat.leaves));
      wood+='<path fill="url(#'+h(prefix)+')" d="M'+(a.x-thick)+' '+(a.y+4)+' C'+(a.x+delta*.2-thick)+' '+(a.y-44)+' '+(x-delta*.22-2)+' '+(y+49)+' '+(x-1.2)+' '+y+' L'+(x+2)+' '+y+' C'+(x-delta*.17+2)+' '+(y+50)+' '+(a.x+delta*.25+thick)+' '+(a.y-38)+' '+(a.x+thick)+' '+(a.y+4)+'Z"/>';
    }
    wood+='<circle class="atlas-pin" data-skill-pin="'+h(key)+'" data-tier="'+point.depth+'" cx="'+x+'" cy="'+y+'" r="2" fill="transparent"/>';
    if(!kids.length&&!successors.has(key)){
      wood+='<g transform="translate('+x+' '+y+')" fill="'+color+'"><path d="M0 4 Q-25 0 -28 -17 Q-7 -18 0 4 M0 2 Q-3 -20 23 -28 Q30 -9 0 2"/><path d="M-21 -12 L0 4 L18 -21" fill="none" stroke="#20483d" stroke-width="1.1"/></g>';
    }else wood+='<circle cx="'+x+'" cy="'+y+'" r="4" fill="'+color+'"/>';
    if(key!==id||!kids.length)labels+=diagramNode(x-74,y+(kids.length?4:10),148,'<div class="tree-label" title="'+h(model.skills[key].name)+'">'+h(model.skills[key].name)+'</div>');
  }
  const relationPaths=links.map(e=>skillRelationPath(pos.get(e.from),pos.get(e.to),e,'flow-'+id)).join('');
  return graphic(w,base+17,arrowDef('flow-'+id)+wood+relationPaths+labels,model.skills[id].name);
}
function arrowDef(id){
  return '<defs><marker id="'+h(id)+'" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1 9 5 1 9" fill="none" stroke="#f5dfa2" stroke-width="1.6"/></marker></defs>';
}
function skillRelationPath(a,b,edge,marker){
  const title=model.skills[edge.from].name+(edge.undirected?' — ':' → ')+model.skills[edge.to].name+(edge.label?' · '+edge.label:'');
  const horizontal=Math.abs(a.y-b.y)<4;
  const bend=horizontal?Math.sign(b.x-a.x)*Math.min(90,Math.abs(b.x-a.x)/3):0;
  const middle=horizontal?a.y-(bend>=0?42:-42):(a.y+b.y)/2;
  const path='M'+a.x+' '+a.y+' C'+(a.x+bend)+' '+middle+' '+(b.x-bend)+' '+middle+' '+b.x+' '+(b.y+(horizontal?0:b.y<a.y?5:-5));
  return '<path class="skill-flow'+(edge.undirected?' peer':'')+'" data-flow-from="'+h(edge.from)+'" data-flow-to="'+h(edge.to)+'" d="'+path+'" '+(edge.undirected?'':'marker-end="url(#'+h(marker)+')"')+'><title>'+h(title)+'</title></path>';
}
function projectBoardFrame(project){
  const main=findChain(project.main),placed=new Set(model.chains.flatMap(ch=>ch.order));
  const loose=model.cards.filter(c=>c.space===project.id&&!placed.has(c.id));
  return '<div class="tc-world atlas-task-world"><svg class="tc-wires" aria-label="任务依赖"></svg>'+taskCanvasLane(main)+
    (loose.length?'<section class="tc-lane"><div class="tc-lane-name">待编排</div><div class="tc-row">'+loose.map(taskCanvasNode).join('')+'</div></section>':'')+'</div>';
}
function projectPortrait(project){
  const rows=[],positions=new Map(),main=findChain(project.main);
  const unplaced=model.cards.filter(c=>c.space===project.id&&!locationOf(c.id)).map(c=>c.id);
  const queue=[{ids:main.order,label:'主任务链'},...(unplaced.length?[{ids:unplaced,label:'待编排'}]:[])];
  for(let i=0;i<queue.length;i++){
    const lane=queue[i];if(!lane.ids.length)continue;
    const y=52+rows.length*127;rows.push(lane);
    lane.ids.forEach((id,col)=>{
      positions.set(id,{x:23+col*233,y});
      for(const ch of children(id))queue.push({ids:ch.order,label:findCard(id).name+' / '+ch.name});
    });
  }
  if(!rows.length)return '<p class="atlas-empty">暂无任务</p>';
  let wires='',nodes='',links='';
  rows.forEach((row,i)=>{
    for(let j=1;j<row.ids.length;j++){
      const x=23+j*233-51,y=52+i*127+22;
      links+='<g transform="translate('+x+' '+y+')" class="chain-links"><rect x="-12" y="-5" width="43" height="12" rx="6"/><rect x="15" y="-5" width="43" height="12" rx="6"/></g>';
    }
    nodes+='<text class="lane-caption" x="24" y="'+(32+i*127)+'">'+h(row.label)+'</text>'});
  for(const e of model.taskEdges){
    const a=positions.get(e.from),b=positions.get(e.to);if(!a||!b)continue;
    const x=a.x+181,y=a.y+26,end=b.x-3,to=b.y+26;
    const d=end>x?'M'+x+' '+y+' C'+(x+32)+' '+y+' '+(end-32)+' '+to+' '+end+' '+to:'M'+x+' '+y+' Q'+(x+37)+' '+(y+61)+' '+(x-8)+' '+(y+61)+' L'+(end-13)+' '+(to+61)+' Q'+(end-32)+' '+(to+61)+' '+end+' '+to;
    wires+='<path d="'+d+'" class="chain-wire"/><path d="M'+(end-8)+' '+(to-4)+' l8 4 -8 4" class="chain-wire"/>';
  }
  for(const [id,p] of positions){
    const c=findCard(id),row=taskGraph.get(id),color=atlasColors[row.needsOwner?'阻塞':row.status];
    let body='<span class="state-dot" style="--ink:'+color+'"></span>'+h(c.name);
    body='<b>'+body+'</b><div class="node-meta">'+h(row.status+(row.needsOwner?' · 待分配':''))+(c.due?' · '+h(c.due):'')+'</div>';
    nodes+=diagramNode(p.x,p.y,182,body);
  }
  return graphic(56+233*Math.max(...rows.map(r=>r.ids.length)),rows.length*127+14,links+wires+nodes,project.name);
}
function atlasView(){
  const skill=view==='atlas-skills',plain=view==='project-board',s=atlasState();
  const index=skill?new SkillHierarchy(model):null;
  const items=skill?index.children.get(null).map(id=>({id,...model.skills[id]})):model.spaces.filter(p=>!p.archivedAt);
  let layout;
  if(skill){
    layout=skillDepthLayout(model.skills,model.skillEdges);
    const owner=new Map();layout.internal=new Map();layout.cross=[];
    for(const item of items){layout.internal.set(item.id,[]);for(const key of index.subtree(item.id))owner.set(key,item.id)}
    for(const edge of model.skillEdges){
      const from=owner.get(edge.from);
      if(from===owner.get(edge.to))layout.internal.get(from).push(edge);else layout.cross.push(edge);
    }
  }
  const actions=graphAssistantButton()+button(plain?'atlas-projects':skill?'plain-skills':'plain-projects',plain?'超级可视化':'编辑画布')+
    button('atlas-out','−')+button('atlas-in','＋')+button('atlas-fit','全览')+button(skill?'branch-new':'space-new',skill?'＋ 新建技能主干':'＋ 新建项目','','primary');
  const cards=items.map(item=>{
    const folded=s.folded.has(item.id),summary=skill?index.stats.get(item.id):taskGraph.projectSummary(item.id);
    const detail=skill?summary.leaves+' 项末级技能 · '+summary.gaps+' 项空缺':summary.counts['已完成']+' / '+summary.total+' 已完成'+(item.due?' · 截止 '+item.due:'');
    return '<section class="atlas-island" data-context="'+h(item.id)+'"><header><div><h2>'+h(item.name)+'</h2><small>'+h(detail)+'</small></div><div>'+(plain?button('new','＋ 任务',item.main):'')+button('atlas-fold',folded?'展开':'收起',item.id)+button(skill?'branch-enter':'space','进入',item.id)+'</div></header>'+
      (folded?'':skill?treePortrait(item.id,index,layout):plain?projectBoardFrame(item):projectPortrait(item))+'</section>';
  }).join('');
  return pageHeading(skill?'团队技能树':'项目',items.length+(skill?' 个技能主干':' 个活跃项目'),actions)+
    '<div class="atlas-port '+(plain?'atlas-plain':skill?'atlas-forest':'atlas-chains')+'"><div class="atlas-world">'+(skill&&layout.cross.length?'<svg class="forest-links" aria-label="跨主干技能连线"></svg>':'')+(cards||'<p class="atlas-empty">使用上方新建按钮开始。</p>')+'</div></div>';
}
function restoreAtlasScroll(){
  const el=board.querySelector('.atlas-port'),world=el.firstElementChild,s=atlasState();
  for(const layer of world.querySelectorAll('.atlas-task-world'))layoutTaskCards(layer);
  world.style.zoom=s.zoom||Math.min(1,Math.max(.06,(el.clientWidth-32)/Math.max(1,world.offsetWidth)),Math.max(.06,(el.clientHeight-24)/Math.max(1,world.offsetHeight)));
  for(const layer of world.querySelectorAll('.atlas-task-world'))drawTaskEdges(layer,Number(world.style.zoom));
  const bridge=world.querySelector('.forest-links');
  if(bridge){
    const pins=new Map(),box=world.getBoundingClientRect(),z=Number(world.style.zoom);
    for(const pin of world.querySelectorAll('[data-skill-pin]')){
      const r=pin.getBoundingClientRect();
      pins.set(pin.dataset.skillPin,{x:(r.left+r.width/2-box.left)/z,y:(r.top+r.height/2-box.top)/z,frame:pin.closest('.atlas-island')});
    }
    bridge.innerHTML=arrowDef('forest-arrow')+model.skillEdges.map(e=>{
      const a=pins.get(e.from),b=pins.get(e.to);
      return a&&b&&a.frame!==b.frame?skillRelationPath(a,b,e,'forest-arrow'):'';
    }).join('');
  }
  el.scrollTo(s.x,s.y);
  el.onscroll=()=>{s.x=el.scrollLeft;s.y=el.scrollTop;storeAtlas()};
}
function atlasZoom(factor,x=0,y=0){
  const port=board.querySelector('.atlas-port'),world=port.firstElementChild,s=atlasState(),old=Number(world.style.zoom);
  s.zoom=factor?Math.max(.04,Math.min(4,old*factor)):0;
  if(factor){const ratio=s.zoom/old;s.x=(port.scrollLeft+x)*ratio-x;s.y=(port.scrollTop+y)*ratio-y}else{s.x=s.y=0}
  storeAtlas();restoreAtlasScroll();
}
function handleAtlas(act,id,b){
  if(act==='graph-chat'){openGraphAssistant();return true}
  if(act==='edit-due'){editDue(id);return true}
  if(view==='project-board'&&b.closest('[data-context]')){
    spaceId=b.closest('[data-context]').dataset.context;
    if(act==='tc-toggle'){
      const opened=atlasState().opened;if(!opened.delete(id))opened.add(id);storeAtlas();render();return true;
    }
    if(act==='tc-focus'){enterProject(spaceId,false);navigateTask(id,true);render();return true}
  }
  if(act==='atlas-skills'||act==='atlas-projects'||act==='plain-projects'){
    taskLinkStart=null;view=act==='plain-projects'?'project-board':act;render();return true;
  }
  if(act==='branch-enter'||act==='branch-new'||act==='plain-skills'){
    view='skills';resetSkillCanvas();skillIndex=new SkillHierarchy(model);
    const saved=readCanvasView('skill',null);
    skillLevel=null;expandedSkills=new Set(saved?.open??skillIndex.children.get(null));skillZoom=saved?.camera.zoom||1;cameraX=saved?.camera.x||0;cameraY=saved?.camera.y||0;
    if(act==='branch-enter')navigateLevel(id);render();
    if(act==='branch-new')editSkill('');else if(act==='plain-skills'&&!saved)scaleSkillCanvas('skill-fit');return true;
  }
  if(act==='atlas-fold'){
    const keys=atlasState().folded;if(!keys.delete(id))keys.add(id);storeAtlas();render();return true;
  }
  if(['atlas-fit','atlas-in','atlas-out'].includes(act)){atlasZoom(act==='atlas-fit'?0:act==='atlas-in'?1.24:1/1.24);return true}
  return false;
}
document.addEventListener('wheel',e=>{
  const port=e.target.closest('.atlas-port');if(!port)return;e.preventDefault();
  const box=port.getBoundingClientRect();atlasZoom(Math.exp(-Math.sign(e.deltaY)*.12),e.clientX-box.left,e.clientY-box.top);
},{passive:false});
function sizeSidebar(width){
  width=Math.max(134,Math.min(470,Math.round(width)));document.documentElement.style.setProperty('--side-width',width+'px');localStorage.setItem('boss-sidebar',width);
}
if(Number(localStorage.getItem('boss-sidebar')))sizeSidebar(Number(localStorage.getItem('boss-sidebar')));
document.addEventListener('keydown',e=>{
  if(e.target.matches?.('.side-grip')&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();sizeSidebar(board.querySelector('.side').offsetWidth+(e.key==='ArrowLeft'?-10:10))}
});
document.addEventListener('pointerdown',e=>{
  const grip=e.target.closest('.side-grip'),port=e.target.closest('.atlas-port');
  if(e.button!==0||(!grip&&(!port||e.target.closest('button'))))return;
  if(port&&e.target.closest('.tc-node,.tc-wires'))return;
  const el=grip||port,x=e.clientX,y=e.clientY,left=port?.scrollLeft,top=port?.scrollTop;
  el.setPointerCapture(e.pointerId);
  el.onpointermove=ev=>{if(grip)sizeSidebar(ev.clientX);else port.scrollTo(left+x-ev.clientX,top+y-ev.clientY)};
  el.onlostpointercapture=()=>{el.onpointermove=null};
});
