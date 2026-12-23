'use strict';
let skillLevel=null,skillIndex=null,cameraX=0,cameraY=0;
const levelViews=new Map();
let expandedSkills=new Set();
const focusHistory=[];
const levelItems=()=>skillIndex.children.get(skillLevel).filter(id=>skillLevel||(model.skills[id].directory??null)===treeFolder).map(id=>[id,model.skills[id]]);
function skillPath(id){
  const path=[];
  while(id!=null){path.push(id);id=model.skills[id].parent??null}
  return path.reverse();
}
function pathName(id){return skillPath(id).map(key=>model.skills[key].name).join(' / ')}
function navigateLevel(id,remember=false){
  id=id||null;
  if(id&&model.skills[id]?.document){SkillInspector.open(id,true);return}
  if(id===skillLevel)return;
  levelViews.set(skillLevel,{x:cameraX,y:cameraY,zoom:skillZoom,expanded:expandedSkills,selected:selectedSkill});
  if(remember)focusHistory.push(skillLevel);
  else {
    const index=focusHistory.lastIndexOf(id);
    if(index<0)focusHistory.length=0;
    else focusHistory.splice(index);
  }
  const saved=readCanvasView('skill',id);
  const old=levelViews.get(id)??(saved&&{...saved.camera,expanded:new Set(saved.open)});
  skillLevel=id;cameraX=old?.x??0;cameraY=old?.y??0;skillZoom=old?.zoom??1;
  expandedSkills=old?.expanded??new Set();selectedSkill=old?.selected??null;
  source=null;memberQuery='';skillSearch='';render();
}
function returnLevel(){
  if(!skillLevel)return;
  const previous=focusHistory.length?focusHistory[focusHistory.length-1]:model.skills[skillLevel].parent;
  navigateLevel(previous && model.skills[previous]?previous:null);
}
function applyCamera(){
  const net=board.querySelector('.skill-network');if(!net)return;
  net.style.transform='translate('+cameraX+'px,'+cameraY+'px) scale('+skillZoom+')';
  rememberCanvasView('skill',skillLevel,{x:cameraX,y:cameraY,zoom:skillZoom},expandedSkills);
  const output=board.querySelector('.scale-tools output');if(output)output.textContent=Math.round(skillZoom*100)+'%';
}
function zoomAt(next,x,y){
  next=Math.max(0.005,Math.min(64,next));
  const ratio=next/skillZoom;
  cameraX=x-(x-cameraX)*ratio;cameraY=y-(y-cameraY)*ratio;skillZoom=next;applyCamera();
}
function nextSkillPosition(parent,folder=treeFolder){
  const surface=board.querySelector('.skill-surface');
  const x=surface&&parent===skillLevel?Math.round(-cameraX/skillZoom)+24:24;
  const y=surface&&parent===skillLevel?Math.round(-cameraY/skillZoom)+24:24;
  const occupied=Object.values(model.skills).filter(s=>(s.parent??null)===parent&&(parent||(s.directory??null)===folder));
  let i=0,px,py;
  do{px=x+(i%3)*280;py=y+Math.floor(i++/3)*330}while(occupied.some(s=>Math.abs(px-s.x)<235&&Math.abs(py-s.y)<220));
  return {x:px,y:py};
}
function removeSubtree(id){
  const remove=new Set(skillIndex.subtree(id)),parent=model.skills[id].parent;
  const restore=parent&&skillIndex.children.get(parent).length===1;
  for(const p of model.people)for(const role of skillRoles){
    if(!p[role.field])continue;
    p[role.field]=p[role.field].filter(key=>!remove.has(key));
    if(restore&&skillIndex.stats.get(id)[role.set].has(p.id))p[role.field].push(parent);
  }
  model.skillEdges=model.skillEdges.filter(e=>!remove.has(e.from)&&!remove.has(e.to));
  for(const key of remove){
    delete model.skills[key];levelViews.delete(key);expandedSkills.delete(key);
    for(const state of levelViews.values()){
      state.expanded.delete(key);if(state.selected===key)state.selected=null;
    }
  }
  for(let i=focusHistory.length-1;i>=0;i--)if(remove.has(focusHistory[i]))focusHistory.splice(i,1);
}
function preserveSkillLeafRoster(parent){
  if(parent&&model.skills[parent]?.document)throw Error('文档不能包含子项，请先转为普通技能。');
  // Keep explicit knowledge if a previously registered leaf becomes a group.
  if(parent && !skillIndex.children.get(parent).length && skillRoles.some(r=>skillIndex.stats.get(parent)[r.set].size)){
    const key=uid();
    model.skills[key]={parent,name:'原有人员记录',note:'从「'+model.skills[parent].name+'」保留的掌握与探索记录。',x:24,y:24};
    for(const p of model.people)for(const r of skillRoles)if(p[r.field])p[r.field]=p[r.field].map(v=>v===parent?key:v);
  }
}
function skillTransferRoots(ids){
  const selected=new Set(ids);
  for(const id of selected)if(!Object.hasOwn(model.skills,id))throw Error('所选技能已移除，请重新选择。');
  return [...selected].filter(id=>!skillPath(id).slice(0,-1).some(parent=>selected.has(parent)));
}
function moveSkills(ids,parent,folder=treeFolder){
  const roots=skillTransferRoots(ids);
  if(parent!==null&&(!Object.hasOwn(model.skills,parent)||skillPath(parent).some(id=>roots.includes(id))))
    throw Error('技能不能移入自身、自己的子项或已移除的位置。');
  const moving=new Set(roots.filter(id=>(model.skills[id].parent??null)!==parent||(!parent&&(model.skills[id].directory??null)!==folder)));
  if(!moving.size)return 0;
  preserveSkillLeafRoster(parent);
  const previous=new Set([...moving].map(id=>model.skills[id].parent).filter(Boolean));
  for(const old of previous)if(skillIndex.children.get(old).every(id=>moving.has(id))){
    for(const p of model.people)for(const r of skillRoles)
      if(skillIndex.stats.get(old)[r.set].has(p.id))(p[r.field]??=[]).push(old);
  }
  for(const id of moving)Object.assign(model.skills[id],nextSkillPosition(parent,folder),{parent,directory:parent?null:folder});
  return moving.size;
}

// Work from the saved local coordinates on every render. Displacements live only in the DOM.
function layoutSkillFrames(network=board.querySelector('.skill-network')){
  if(!network)return;
  const scenes=[...network.querySelectorAll('.frame-children')].reverse();
  for(const scene of [...scenes,network]){
    const native=[...scene.children].filter(el=>el.hasAttribute('data-vertex'));
    const dirTop=native.length?Math.max(...native.map(el=>model.skills[el.dataset.vertex].y+el.offsetHeight))+36:24;
    const boxes=native.map(el=>{
      const id=el.dataset.vertex,{x,y}=model.skills[id];
      const reserved=expandedSkills.has(id)||!!model.skills[id].cardSize||skillGesture?.kind==='resize'&&skillGesture.id===id;
      return {el,id,x,y,w:el.offsetWidth,h:el.offsetHeight,shifted:false,reserved};
    });
    const entries=[...scene.children].filter(el=>el.dataset.boardEntry);
    entries.forEach((el,i)=>{
      const id=el.dataset.boardEntry,s=boardEntry(id),layout=s.boardLayout||{};
      const x=layout.x??24+(i%3)*272,y=layout.y??dirTop+Math.floor(i/3)*155;
      boxes.push({el,id,x,y,w:el.offsetWidth,h:el.offsetHeight,reserved:true,shifted:false});
    });
    if(!boxes.length){if(scene!==network){scene.style.width='230px';scene.style.height='62px'}continue}
    // An open frame has first claim on its anchor; its siblings only move on collision.
    const slots=new Map(Array.from([...directoryViewState().opened,...expandedSkills],(id,index)=>[id,index]));
    boxes.sort((a,b)=>(slots.get(a.id)??Infinity)-(slots.get(b.id)??Infinity));
    const placed=[];
    for(const box of boxes){
      const overlaps=(x,y,p)=>x<p.x+p.w+16&&x+box.w+16>p.x&&y<p.y+p.h+16&&y+box.h+16>p.y;
      if(placed.some(p=>(box.reserved||p.reserved||p.shifted)&&overlaps(box.x,box.y,p))){
        const candidates=placed.flatMap(p=>[
          [p.x+p.w+16,box.y],[box.x,p.y+p.h+16],
          [p.x-box.w-16,box.y],[box.x,p.y-box.h-16]
        ]).filter(([x,y])=>placed.every(p=>!overlaps(x,y,p)));
        const cost=([x,y])=>Math.hypot(x-box.x,y-box.y)+(x<box.x||y<box.y?8:0);
        candidates.sort((a,b)=>cost(a)-cost(b));
        [box.x,box.y]=candidates[0];box.shifted=true;
      }
      placed.push(box);
    }
    const nested=scene!==network;
    const dx=nested?Math.min(...boxes.map(p=>p.x))-12:0,dy=nested?Math.min(...boxes.map(p=>p.y))-12:0;
    for(const box of boxes){
      if(box.el.dataset.boardEntry){box.el.dataset.baseX=box.x;box.el.dataset.baseY=box.y}
      box.el.style.left=(box.x-dx)+'px';box.el.style.top=(box.y-dy)+'px';
    }
    if(nested){
      scene.style.width=(Math.max(...boxes.map(p=>p.x+p.w))-dx+12)+'px';
      scene.style.height=(Math.max(...boxes.map(p=>p.y+p.h))-dy+12)+'px';
    }
  }
}
