'use strict';
let taskLinkStart=null;

function taskPathLabel(c){
  const names=[c.name];
  for(let chain=locationOf(c.id);chain?.parent;chain=locationOf(chain.parent))names.unshift(findCard(chain.parent).name);
  return names.join(' / ');
}
function taskLinkEditor(index=-1,from='',to=''){
  const existing=model.taskEdges[index],cards=localCards();
  if(cards.length<2){notify('请先创建两张任务卡');return}
  const pairs=cards.map(c=>[c.id,taskPathLabel(c)]);
  from=existing?.from||from||cards[0].id;
  to=existing?.to||to||cards.find(c=>c.id!==from).id;
  dialog.innerHTML='<form id="tc-edge-form" data-index="'+index+'"><h2>'+ (existing?'编辑任务关系':'新建任务关系')+'</h2>'+
    field('关系类型','<select name="kind">'+options([['dependency','前置依赖 →'],['related','相关关系 —']],existing?.kind||'dependency')+'</select>')+
    field('起点','<select name="from">'+options(pairs,from)+'</select>')+
    field('终点','<select name="to">'+options(pairs,to)+'</select>')+
    field('关系名称（选填）','<input name="label" maxlength="80" value="'+h(existing?.label)+'" placeholder="例如：共用验收标准">')+
    '<p class="tc-edge-guide"></p><p class="tc-edge-error" role="alert"></p><footer>'+
    (existing?button('tc-edge-delete','删除关系',String(index),'danger'):'')+button('cancel','取消')+'<button class="primary">保存</button></footer></form>';
  describeTaskLink();
  if(!dialog.open)dialog.showModal();
}
function describeTaskLink(){
  const form=dialog.querySelector('#tc-edge-form');
  if(!form)return;
  const {kind,from,to}=form.elements;
  const a=findCard(from.value),b=findCard(to.value);
  form.querySelector('.tc-edge-guide').textContent=kind.value==='dependency'?'「'+a.name+'」完成后，「'+b.name+'」才可以开始。':'此关系用于说明两项任务的关联，双方均可独立推进。';
  form.querySelector('.tc-edge-error').textContent='';
}
document.addEventListener('change',e=>{if(e.target.closest('#tc-edge-form'))describeTaskLink()});
document.addEventListener('submit',e=>{
  if(e.target.id!=='tc-edge-form')return;
  e.preventDefault();
  const form=e.target,{from,to,kind,label}=form.elements,index=Number(form.dataset.index);
  const edge={from:from.value,to:to.value,kind:kind.value,label:label.value.trim()};
  const proposed=[...model.taskEdges];
  if(index<0)proposed.push(edge);else proposed[index]=edge;
  try{new TaskGraph({...model,taskEdges:proposed})}
  catch(error){form.querySelector('.tc-edge-error').textContent=error.message;return}
  model.taskEdges=proposed;save();dialog.close();render();
});
function pickTaskPort(id){
  if(taskLinkStart===id){taskLinkStart=null;render();return}
  if(taskLinkStart){
    const from=taskLinkStart;taskLinkStart=null;render();taskLinkEditor(-1,from,id);return;
  }
  taskLinkStart=id;render();
}
function handleTaskLinkAction(act,id){
  if(act==='tc-port'){pickTaskPort(id);return true}
  if(act==='tc-link-stop'){taskLinkStart=null;render();return true}
  if(act==='tc-edge-edit'){taskLinkEditor(Number(id));return true}
  if(act==='tc-edge-delete'){
    model.taskEdges.splice(Number(id),1);save();dialog.close();render();return true;
  }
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
      const expanded=taskOpen.has(card.id),x=saved?.x??cursor,y=saved?.y??0;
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
function drawTaskEdges(world){
  const svg=world.querySelector(':scope>.tc-wires');
  const nodes=new Map(Array.from(world.querySelectorAll('[data-task]'),el=>[el.dataset.task,el]));
  const records=measureWireNodes(nodes,world.getBoundingClientRect(),taskCamera.zoom,'tc-group',':scope>.tc-heading');
  const parentOf=id=>taskGraph.get(id)?.parent;
  const rows=[];
  model.taskEdges.forEach((edge,index)=>{
    const from=visibleWireEndpoint(edge.from,nodes,parentOf),to=visibleWireEndpoint(edge.to,nodes,parentOf);
    if(from!=null&&to!=null&&from!==to)rows.push({from,to,edge,index});
  });
  groupWireLanes(rows,records);
  const channels=[];
  const lines=rows.map(row=>{
    const {edge,index}=row,related=edge.kind==='related',g=routeVisibleWire(row,records,channels);
    const projected=edge.from!==row.from||edge.to!==row.to;
    const title=findCard(edge.from).name+(related?' — ':' → ')+findCard(edge.to).name+(edge.label?' · '+edge.label:'');
    return '<g data-act="tc-edge-edit" data-id="'+index+'" data-projected="'+projected+'" class="'+(related?'related':'dependency')+'" tabindex="0" role="button" aria-label="'+h('编辑关系：'+title)+'"><title>'+h(title)+'</title>'+
      '<path class="tc-edge-hit" d="'+g.d+'"/><path class="tc-edge-line" d="'+g.d+'" '+(related?'':'marker-end="url(#tc-arrowhead)"')+'/>'+
      (edge.label?'<text x="'+g.label.x+'" y="'+(g.label.y-6)+'" text-anchor="middle">'+h(edge.label.length>22?edge.label.slice(0,21)+'…':edge.label)+'</text>':'')+'</g>';
  }).join('');
  svg.innerHTML='<defs><marker id="tc-arrowhead" viewBox="0 0 9 9" refX="8" refY="4.5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1 L8 4.5 L1 8" fill="none" stroke="#75669a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>'+lines;
}
