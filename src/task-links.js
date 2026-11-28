'use strict';
let taskLinkStart=null;

function taskPathLabel(c){
  const names=[c.name];
  for(let chain=locationOf(c.id);chain?.parent;chain=locationOf(chain.parent))names.unshift(findCard(chain.parent).name);
  return names.join(' / ');
}
function connectTasks(from,to){
  taskLinkStart=null;
  const edges=[...model.taskEdges,{from,to,kind:'dependency',label:''}];
  try{new TaskGraph({...model,taskEdges:edges})}
  catch(error){render();notify(error.message);return}
  model.taskEdges=edges;save();render();
}
function pickTaskPort(id){
  if(taskLinkStart===id){taskLinkStart=null;render();return}
  if(taskLinkStart){
    connectTasks(taskLinkStart,id);return;
  }
  taskLinkStart=id;render();
}
function handleTaskLinkAction(act,id){
  if(act==='tc-port'){pickTaskPort(id);return true}
  if(act==='tc-link-stop'){taskLinkStart=null;render();return true}
  if(act==='tc-wire'){selectCanvasWire('task',id);return true}
  return false;
}

// Positions are local to a chain. Expanding a frame or resizing a card displaces
// its neighbours in the DOM only; collapsing restores their saved coordinates.
function layoutTaskCards(world){
  const foldedWidth=parseFloat(getComputedStyle(world).getPropertyValue('--task-card-width'));
  const rows=Array.from(world.querySelectorAll('.tc-row')).reverse();
  for(const row of rows){
    let cursor=0;
    const boxes=Array.from(row.children).filter(el=>el.matches('[data-task]')).map(el=>{
      const card=findCard(el.dataset.task),saved=card.canvasPosition;
      const expanded=el.classList.contains('tc-expanded'),x=saved?.x??cursor,y=saved?.y??0;
      const w=el.offsetWidth,height=el.offsetHeight;
      // The default position of a neighbour starts at the folded width.
      cursor=Math.max(cursor,x+(expanded?(card.cardSize?.width||foldedWidth):w)+64);
      return {el,x,y,w,height,expanded};
    });
    if(!boxes.length)continue;
    const placed=[];
    const gap=22;
    for(const box of [...boxes].sort((a,b)=>Number(b.expanded)-Number(a.expanded))){
      const overlaps=(x,y,p)=>x<p.x+p.w+gap&&x+box.w+gap>p.x&&y<p.y+p.height+gap&&y+box.height+gap>p.y;
      if(placed.some(p=>overlaps(box.x,box.y,p))){
        // Prefer the nearest free point to the right or below, keeping horizontal
        // chains readable and never pushing a default card outside the viewport.
        const candidates=placed.flatMap(p=>[[p.x+p.w+gap,box.y],[box.x,p.y+p.height+gap]])
          .filter(([x,y])=>placed.every(p=>!overlaps(x,y,p)));
        const cost=([x,y])=>Math.hypot(x-box.x,(y-box.y)*1.6);
        candidates.sort((a,b)=>cost(a)-cost(b));
        [box.x,box.y]=candidates[0];
      }
      placed.push(box);
    }
    const nested=!!row.closest('[data-task]');
    const insetX=nested?-Math.min(0,...boxes.map(box=>box.x)):0;
    const insetY=nested?-Math.min(0,...boxes.map(box=>box.y)):0;
    for(const {el,x,y} of boxes){
      el.dataset.localX=x;el.dataset.localY=y;
      el.style.left=(x+insetX)+'px';el.style.top=(y+insetY)+'px';
    }
    row.style.width=Math.max(0,...boxes.map(box=>insetX+box.x+box.w))+'px';
    row.style.height=Math.max(0,...boxes.map(box=>insetY+box.y+box.height))+'px';
  }
}
function drawTaskEdges(world,zoom=taskCamera.zoom){
  const svg=world.querySelector(':scope>.tc-wires');
  const nodes=new Map(Array.from(world.querySelectorAll('[data-task]'),el=>[el.dataset.task,el]));
  const records=measureWireNodes(nodes,world.getBoundingClientRect(),zoom,'tc-group',':scope>.tc-heading');
  const parentOf=id=>taskGraph.get(id)?.parent;
  const rows=[];
  model.taskEdges.forEach((edge,index)=>{
    const from=visibleWireEndpoint(edge.from,nodes,parentOf),to=visibleWireEndpoint(edge.to,nodes,parentOf);
    if(from!=null&&to!=null&&from!==to)rows.push({from,to,edge,index});
  });
  groupWireLanes(rows,records);
  const channels=[];
  const lines=rows.map(row=>{
    const {edge,index}=row,g=routeVisibleWire(row,records,channels);
    const projected=edge.from!==row.from||edge.to!==row.to;
    const title=findCard(edge.from).name+' → '+findCard(edge.to).name;
    return '<g data-act="tc-wire" data-id="'+index+'" data-projected="'+projected+'" class="dependency" tabindex="0" role="button" aria-pressed="false" aria-label="'+h(title)+'">'+
      '<path class="tc-edge-hit" d="'+g.d+'"/><path class="tc-edge-line" d="'+g.d+'" marker-end="url(#tc-arrowhead)"/></g>';
  }).join('');
  svg.innerHTML='<defs><marker id="tc-arrowhead" viewBox="0 0 9 9" refX="8" refY="4.5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1 L8 4.5 L1 8" fill="none" stroke="#75669a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>'+lines;
}
