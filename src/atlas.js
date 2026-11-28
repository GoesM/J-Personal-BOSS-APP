'use strict';
const atlasKey=()=>['boss-atlas',session.dir,session.active,view,view==='atlas-skills'?treeFolder:projectFolder].join('|');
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
    if(key!==id)labels+=diagramNode(x-74,y+(kids.length?4:10),148,'<div class="tree-label" title="'+h(model.skills[key].name)+'">'+h(model.skills[key].name)+'</div>');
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
  const main=findChain(project.main),positions=new Map(),lanes=[];
  const loose=model.cards.filter(c=>c.space===project.id&&!locationOf(c.id)).map(c=>c.id);
  const edges=model.taskEdges.filter(e=>findCard(e.from)?.space===project.id);
  const queue=[{ids:main.order,name:canvasName(project)},...(loose.length?[{ids:loose,name:'待编排'}]:[])];
  let top=18,width=330;
  for(let i=0;i<queue.length;i++){
    const {ids,name}=queue[i];if(!ids.length)continue;
    const ranks=new Map(ids.map(id=>[id,0])),out=new Map(ids.map(id=>[id,[]])),incoming=new Map(ids.map(id=>[id,0]));
    for(const e of edges)if(ranks.has(e.from)&&ranks.has(e.to)){
      out.get(e.from).push(e.to);incoming.set(e.to,incoming.get(e.to)+1);
    }
    const ready=ids.filter(id=>!incoming.get(id));
    for(let n=0;n<ready.length;n++){
      const id=ready[n];
      for(const next of out.get(id)){
        ranks.set(next,Math.max(ranks.get(next),ranks.get(id)+1));
        incoming.set(next,incoming.get(next)-1);if(!incoming.get(next))ready.push(next);
      }
    }
    const stacks=new Map();
    for(const id of ids){
      const col=ranks.get(id),row=stacks.get(col)||0;stacks.set(col,row+1);
      positions.set(id,{x:26+col*266,y:top+35+row*88});
      width=Math.max(width,270+col*266);
      for(const ch of children(id))queue.push({ids:ch.order,name:findCard(id).name+' › '+ch.name});
    }
    const height=44+Math.max(...stacks.values())*88;lanes.push({top,height,name,count:ids.length});top+=height+12;
  }
  if(!lanes.length)return '<p class="atlas-empty">暂无任务</p>';
  const bands=lanes.map(l=>'<rect class="rail-band" x="4" y="'+l.top+'" width="'+(width-8)+'" height="'+l.height+'" rx="12"/>'+
    '<text class="rail-caption" x="25" y="'+(l.top+22)+'">'+h(l.name)+' · '+l.count+' 项任务</text>').join('');
  const paths=edges.map(e=>{
    const a=positions.get(e.from),b=positions.get(e.to);if(!a||!b)return '';
    const forward=b.x>a.x,sign=forward?1:-1;
    const x=a.x+105+sign*10,y=a.y+12,tx=b.x+105-sign*13,ty=b.y+12;
    const state=taskGraph.get(e.from),ink=atlasColors[state.needsOwner?'阻塞':state.status];
    const bend=Math.max(36,Math.min(120,Math.abs(tx-x)/2));
    const d='M'+x+' '+y+' C'+(x+sign*bend)+' '+y+' '+(tx-sign*bend)+' '+ty+' '+tx+' '+ty;
    return '<path class="track-bed" d="'+d+'"/><path class="rail-wire" style="stroke:'+ink+'" d="'+d+'" marker-end="url(#rail-'+h(project.id)+')"/>';
  }).join('');
  const nodes=Array.from(positions,([id,p])=>{
    const c=findCard(id),row=taskGraph.get(id),color=atlasColors[row.needsOwner?'阻塞':row.status];
    const owners=c.owners.map(key=>model.people.find(person=>person.id===key)?.name).filter(Boolean);
    const cx=p.x+105,cy=p.y+12;
    const station='<g class="rail-station" style="--signal:'+color+'">'+(row.status==='推进中'?'<circle class="pulse-ring" cx="'+cx+'" cy="'+cy+'" r="14"/>':'')+
      '<circle cx="'+cx+'" cy="'+cy+'" r="8"/><circle cx="'+cx+'" cy="'+cy+'" r="3"/></g>';
    return station+'<foreignObject x="'+p.x+'" y="'+(p.y+24)+'" width="210" height="57"><button xmlns="http://www.w3.org/1999/xhtml" class="rail-stop" style="--signal:'+color+
      '" data-act="jump" data-id="'+h(id)+'" title="'+h(c.name)+'"><strong>'+h(c.name)+'</strong><span>'+h(row.status+(row.needsOwner?' · 待分配':''))+'</span><small>'+
      h([owners.join('、'),c.due].filter(Boolean).join(' · '))+'</small></button></foreignObject>';
  }).join('');
  return graphic(width,top+4,arrowDef('rail-'+project.id)+bands+paths+nodes,project.name);
}
function grovePortrait(folder){
  const dirs=directoryChildren('s',folder.id),skills=skillEntries(folder.id);
  const tips=[...dirs.map(s=>({...s,subtree:true})),...skills];
  const width=Math.max(240,Math.min(4,tips.length)*148),cx=width/2;
  let lines='<path d="M'+cx+' 176 Q'+(cx-9)+' 154 '+cx+' '+(tips.length?140:105)+'" class="grove-trunk"/>';
  tips.slice(0,4).forEach((s,i)=>{
    const x=(i+.5)*width/Math.min(4,tips.length),y=i%2?39:57;
    lines+='<path d="M'+cx+' 143 C'+cx+' 102 '+x+' 115 '+x+' '+y+'" class="'+(s.subtree?'grove-trunk':'grove-twig')+'"/>'+
      '<path d="M'+x+' '+y+' q-22 -3 -22 -22 q17 2 22 22 q5 -23 24 -28 q-1 20 -24 28" fill="'+(s.subtree?'#a7ddbb':'#c5df9d')+'"/>'+
      diagramNode(x-68,y+4,136,'<div class="tree-label">'+h(s.name)+'</div>');
  });
  if(!tips.length)lines+='<circle cx="'+cx+'" cy="105" r="7" fill="#b0dba7"/>';
  return graphic(width,182,lines,folder.name);
}
function folderProjectPreview(folder){
  const items=directoryChildren('p',folder.id);
  return '<div class="project-contents">'+items.map(s=>{
    const summary=folderProgress.get(s.id);
    return button('space',uiIcon(s.chainOnly?'file':'folder')+'<strong>'+h(s.name)+'</strong><small>'+
      projectKind(s)+' · '+(summary.total?summary.counts['已完成']+' / '+summary.total:'暂无任务')+'</small>',s.id);
  }).join('')+(ownCanvas(folder)?button('dir-p-canvas',uiIcon('file')+h(findChain(folder.main).name)+'<small>任务链</small>',folder.id):'')+'</div>';
}
function atlasView(){
  const skill=view==='atlas-skills',plain=view==='project-board',s=atlasState(),kind=skill?'s':'p';
  const scope=skill?treeFolder:projectFolder,folder=dirIndex(kind).nodes.get(scope),title=folder?.name||dirName(kind);
  const index=skill?new SkillHierarchy(model):null;
  const items=directoryChildren(kind,scope).map(item=>({item,group:skill||!!(item.grouped||directoryChildren('p',item.id).length)}));
  if(skill)items.push(...skillEntries(scope).map(item=>({item,group:false})));
  else if(folder&&ownCanvas(folder))items.unshift({item:{...folder,name:findChain(folder.main).name},main:true});
  let layout;
  if(skill){
    layout=skillDepthLayout(model.skills,model.skillEdges);
    const owner=new Map();layout.internal=new Map();layout.cross=[];
    for(const {item,group} of items)if(!group){
      layout.internal.set(item.id,[]);for(const key of index.subtree(item.id))owner.set(key,item.id);
    }
    for(const edge of model.skillEdges){
      const from=owner.get(edge.from),to=owner.get(edge.to);if(!from||!to)continue;
      if(from===to)layout.internal.get(from).push(edge);else layout.cross.push(edge);
    }
  }
  const actions=(!scope?graphAssistantButton():'')+button(plain?'dir-p-open':skill?'plain-skills':'plain-projects',plain?'超级可视化':'编辑画布',scope||'')+
    button('atlas-out','−')+button('atlas-in','＋')+button('atlas-fit','全览')+
    (skill?button('dir-s-new','＋ 子技能树',scope||'')+button('branch-new','＋ 技能',scope||'','primary'):
      scope?button('dir-p-new','＋ 子项目',scope)+button('dir-p-chain','＋ 任务链',scope,'primary'):button('space-new','＋ 新建项目','','primary'))+
    (scope?button('dir-'+kind+'-menu','目录操作',scope):'');
  const cards=items.map(({item,group,main})=>{
    const folded=s.folded.has(item.id),summary=skill?index.stats.get(item.id):(main?taskGraph.projectSummary(item.id):folderProgress.get(item.id));
    const detail=skill?(group?directoryChildren(kind,item.id).length+' 棵子树 · '+skillEntries(item.id).length+' 项技能':summary.leaves+' 项末级技能 · '+summary.gaps+' 项空缺'):
      (main?'任务链':projectKind(item))+' · '+(summary.total?summary.counts['已完成']+' / '+summary.total+' 已完成':'暂无任务')+(item.due?' · 截止 '+item.due:'');
    const open=skill?(group?'dir-s-open':'branch-enter'):main?'dir-p-canvas':group?'dir-p-open':'space';
    const body=folded?'':skill?(group?grovePortrait(item):treePortrait(item.id,index,layout)):group?folderProjectPreview(item):plain?projectBoardFrame(item):projectPortrait(item);
    return '<section class="atlas-island'+(group?' atlas-folder':'')+'" data-context="'+h(item.id)+'"><header><div><h2>'+button(open,h(item.name),item.id)+'</h2><small>'+h(detail)+'</small>'+(!skill&&!plain&&summary.total?progressTrack(summary.counts):'')+'</div><div>'+
      (plain&&!group?button('new','＋ 任务',item.main):'')+button('atlas-fold',folded?'展开':'收起',item.id)+'</div></header>'+body+'</section>';
  }).join('');
  const progress=!skill&&folder?folderProgress.get(scope):null;
  const meta=[items.length+' 项',folder?.due?'截止 '+folder.due:'',progress?.status==='已完成'?completionLabel(progress.completedAt):''].filter(Boolean).join(' · ');
  return pageHeading(title,meta,actions,progress,progress?projectKind(folder)+'进度':undefined)+directoryTrail(kind,scope)+
    '<div class="atlas-port '+(plain?'atlas-plain':skill?'atlas-forest':'atlas-chains')+'"><div class="atlas-world">'+
    (skill&&items.length?'<svg class="forest-roots" aria-hidden="true"></svg><div class="forest-origin">'+h(title)+'</div>':'')+
    (skill&&layout.cross.length?'<svg class="forest-links" aria-label="跨主干技能连线"></svg>':'')+
    (cards||'<p class="atlas-empty">'+(skill?'新建子技能树或技能，开始整理这个目录。':scope?'可以在这里新建子项目或任务链。':'新建项目，开始整理团队的任务链。')+'</p>')+'</div></div>';
}
function drawForestRoots(world){
  const svg=world.querySelector('.forest-roots');if(!svg)return;
  const base=world.getBoundingClientRect(),z=Number(world.style.zoom),w=world.offsetWidth,height=world.offsetHeight;
  const x=w/2,y=height-46;
  const paths=Array.from(world.querySelectorAll('.atlas-island'),island=>{
    const r=island.getBoundingClientRect(),tx=(r.left+r.width/2-base.left)/z,ty=(r.bottom-base.top)/z;
    return '<path d="M'+x+' '+y+' C'+x+' '+(y-28)+' '+tx+' '+(ty+35)+' '+tx+' '+ty+'" stroke-width="'+(island.classList.contains('atlas-folder')?9:4)+'"/>';
  }).join('');
  svg.innerHTML=paths;
}
function restoreAtlasScroll(){
  const el=board.querySelector('.atlas-port'),world=el.firstElementChild,s=atlasState();
  for(const layer of world.querySelectorAll('.atlas-task-world'))layoutTaskCards(layer);
  world.style.zoom=s.zoom||Math.min(1,Math.max(.06,(el.clientWidth-32)/Math.max(1,world.offsetWidth)),Math.max(.06,(el.clientHeight-24)/Math.max(1,world.offsetHeight)));
  for(const layer of world.querySelectorAll('.atlas-task-world'))drawTaskEdges(layer,Number(world.style.zoom));
  drawForestRoots(world);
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
  if(handleDirectory(act,id,b))return true;
  if(act==='space'){if(discardDraft())openProjectEntry(id);return true}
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
    directoryView(act==='atlas-skills'?'s':'p',act==='plain-projects'?(id||null):null,act==='plain-projects');return true;
  }
  if(act==='branch-enter'||act==='branch-new'||act==='plain-skills'){
    if(act==='branch-enter'){treeFolder=model.skills[id]?.directory??null;revealDirectory('s',treeFolder)}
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
