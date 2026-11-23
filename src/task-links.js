'use strict';
let taskLinkStart=null;

function taskLinksPanel(id){
  if(taskLinkStart){taskLinkStart=null;render()}
  const cards=localCards(),local=new Set(cards.map(c=>c.id));
  const rows=model.taskEdges.flatMap((edge,index)=>{
    if(!local.has(edge.from)||id&&edge.from!==id&&edge.to!==id)return [];
    const from=findCard(edge.from),to=findCard(edge.to);
    const label=edge.label|| (edge.kind==='dependency'?'前置依赖':'相关');
    return '<li>'+button('tc-edge-edit',h(from.name)+' '+(edge.kind==='dependency'?'→':'—')+' '+h(to.name)+'<small>'+h(label)+'</small>',String(index))+'</li>';
  });
  dialog.innerHTML='<h2>'+h(id?findCard(id).name+' · 关系':'项目任务关系')+'</h2>'+
    (rows.length?'<ul class="tc-edge-list">'+rows.join('')+'</ul>':'<p>暂无关系。</p>')+
    '<footer>'+button('cancel','关闭')+(cards.length>=2?button('tc-edge-new','新建关系',id,'primary'):'')+'</footer>';
  if(!dialog.open)dialog.showModal();
}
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
  if(act==='tc-links'){taskLinksPanel(id);return true}
  if(act==='tc-edge-new'){taskLinkEditor(-1,id);return true}
  if(act==='tc-edge-edit'){taskLinkEditor(Number(id));return true}
  if(act==='tc-edge-delete'){
    model.taskEdges.splice(Number(id),1);save();dialog.close();render();return true;
  }
  return false;
}

// Local row coordinates separate hand-placed cards from the order of their group.
// Only a deliberate drag writes canvasPosition. Expanded cards use their measured size.
function layoutTaskCards(world){
  const rows=Array.from(world.querySelectorAll('.tc-row')).reverse();
  for(const row of rows){
    let cursor=0;
    const boxes=Array.from(row.children).filter(card=>card.matches('[data-task]')).map(card=>{
      const saved=findCard(card.dataset.task).canvasPosition;
      const x=saved?.x??cursor,y=saved?.y??0,w=card.offsetWidth,height=card.offsetHeight;
      cursor=Math.max(cursor,x+w+54);
      return {card,x,y,w,height};
    });
    if(!boxes.length)continue;
    const nested=!!row.closest('[data-task]');
    const insetX=nested?-Math.min(0,...boxes.map(box=>box.x)):0;
    const insetY=nested?-Math.min(0,...boxes.map(box=>box.y)):0;
    for(const {card,x,y} of boxes){
      card.dataset.localX=x;card.dataset.localY=y;
      card.style.left=(x+insetX)+'px';card.style.top=(y+insetY)+'px';
    }
    row.style.width=Math.max(0,...boxes.map(box=>insetX+box.x+box.w))+'px';
    row.style.height=Math.max(0,...boxes.map(box=>insetY+box.y+box.height))+'px';
  }
}
function taskEdgeGeometry(a,b,origin,zoom,offset){
  const measure=n=>{
    const rect=(n.classList.contains('tc-group')?n.querySelector(':scope>.tc-heading'):n).getBoundingClientRect();
    return {x:(rect.left+rect.width/2-origin.left)/zoom,y:(rect.top+rect.height/2-origin.top)/zoom,w:rect.width/zoom,h:rect.height/zoom};
  };
  const p=measure(a),q=measure(b);
  const dx=q.x-p.x,dy=q.y-p.y;
  if(!dx&&!dy)return null;
  const horizontal=Math.abs(dx)/(p.w+q.w)>=Math.abs(dy)/(p.h+q.h);
  const direction=Math.sign(horizontal?dx:dy);
  const sx=p.x+(horizontal?direction*p.w/2:offset),sy=p.y+(horizontal?offset:direction*p.h/2);
  const tx=q.x-(horizontal?direction*q.w/2:-offset),ty=q.y-(horizontal?-offset:direction*q.h/2);
  const curve=Math.max(22,Math.min(90,(horizontal?Math.abs(tx-sx):Math.abs(ty-sy))/2))*direction;
  return {d:'M '+sx+' '+sy+' C '+(sx+(horizontal?curve:0))+' '+(sy+(horizontal?0:curve))+' '+(tx-(horizontal?curve:0))+' '+(ty-(horizontal?0:curve))+' '+tx+' '+ty,
    x:(sx+tx)/2,y:(sy+ty)/2-6};
}
function drawTaskEdges(world){
  const svg=world.querySelector(':scope>.tc-wires'),origin=world.getBoundingClientRect();
  const nodes=new Map(Array.from(world.querySelectorAll('[data-task]'),el=>[el.dataset.task,el]));
  const pairs=new Set(model.taskEdges.filter(e=>e.kind==='dependency').map(e=>JSON.stringify([e.from,e.to])));
  const lines=model.taskEdges.map((edge,index)=>{
    const a=nodes.get(edge.from),b=nodes.get(edge.to);if(!a||!b)return '';
    const related=edge.kind==='related';
    const parallel=pairs.has(JSON.stringify([edge.from,edge.to]))||pairs.has(JSON.stringify([edge.to,edge.from]));
    const g=taskEdgeGeometry(a,b,origin,taskCamera.zoom,related&&parallel?15:0);
    if(!g)return '';
    const label=a.querySelector('.tc-face strong').textContent+(related?' — ':' → ')+b.querySelector('.tc-face strong').textContent;
    return '<g data-act="tc-edge-edit" data-id="'+index+'" class="'+(related?'related':'dependency')+'"><title>'+h(label+(edge.label?' · '+edge.label:''))+'</title><path class="tc-edge-hit" d="'+g.d+'"/>'+
      '<path class="tc-edge-line" d="'+g.d+'" '+(related?'':'marker-end="url(#tc-arrowhead)"')+'/>'+
      (edge.label?'<text x="'+g.x+'" y="'+g.y+'" text-anchor="middle">'+h(edge.label)+'</text>':'')+'</g>';
  }).join('');
  svg.innerHTML='<defs><marker id="tc-arrowhead" viewBox="0 0 9 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M 0 0 L 9 5 L 0 10 z" fill="#635a98"/></marker></defs>'+lines;
}
