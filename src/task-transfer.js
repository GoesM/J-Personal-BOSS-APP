'use strict';
function pasteTaskSelection(anchor,clip=cardClipboard){
  const roots=clip.roots,moving=!!clip.cut;
  try{
    if(moving&&roots.some(id=>!findCard(id)))throw Error('剪切的任务已删除，请重新选择。');
    const copied= moving?null:structuredClone(clip);
    const beside=!moving&&anchor&&(roots.includes(anchor)||clip.lastPastedIds?.includes(anchor));
    const parent=beside?taskGraph.get(anchor).parent:anchor||(view==='project-board'?null:taskLevel);
    const movingIds=moving?new Set(roots.flatMap(id=>[...taskSubtree(id)])):new Set();
    if(movingIds.has(parent))throw Error('任务不能移入自身或其子任务。');
    if(moving&&roots.every(id=>findCard(id).space===spaceId&&taskGraph.get(id).parent===parent)){
      notify('所选任务已在这一层。');return;
    }
    if(moving&&model.taskEdges.some(e=>movingIds.has(e.from)!==movingIds.has(e.to)&&findCard(movingIds.has(e.from)?e.from:e.to).space!==spaceId))
      throw Error('跨任务链移动会拆开依赖。请一起选择依赖两端，或先调整连线。');
    const candidate=structuredClone(model),rootSet=new Set(roots),map=new Map(),cards=new Map(candidate.cards.map(c=>[c.id,c]));
    if(moving){
      for(const chain of candidate.chains){
        chain.order=chain.order.filter(id=>!rootSet.has(id));
        if(movingIds.has(chain.parent))chain.space=spaceId;
      }
      for(const id of movingIds)cards.get(id).space=spaceId;
      for(const old of new Set(roots.map(id=>taskGraph.get(id).parent).filter(Boolean))){
        const row=taskGraph.get(old);
        if(old===parent||!row.children.every(id=>rootSet.has(id)))continue;
        const card=cards.get(old);card.status=row.status;
        if(row.completedAt)card.completedAt=row.completedAt;else delete card.completedAt;
        card.block=row.status==='阻塞'?[...new Set(row.blocked.map(id=>findCard(id).block))].join('；').slice(0,160):'';
      }
    }else{
      const members=new Set(model.people.map(p=>p.id));
      for(const {key} of copied.cards)map.set(key,uid());
      for(const {key,card} of copied.cards){
        card.id=map.get(key);card.space=spaceId;card.owners=card.owners.filter(id=>members.has(id));
        candidate.cards.push(card);cards.set(card.id,card);
      }
      candidate.chains.push(...copied.chains.map(ch=>({...ch,id:uid(),space:spaceId,parent:map.get(ch.parent),order:ch.order.map(id=>map.get(id))})));
      candidate.taskEdges.push(...copied.edges.map(e=>({...e,from:map.get(e.from),to:map.get(e.to)})));
    }
    const pasted=roots.map(id=>moving?id:map.get(id));
    for(const id of pasted)delete cards.get(id).canvasPosition;
    let dest=beside&&candidate.chains.find(ch=>ch.order.includes(anchor));
    dest ||= parent?candidate.chains.find(ch=>ch.parent===parent):candidate.chains.find(ch=>ch.id===current().main);
    if(!dest){dest={id:uid(),name:'子任务',space:spaceId,parent,order:[]};candidate.chains.push(dest)}
    dest.order.splice(beside&&dest.order.includes(anchor)?dest.order.indexOf(anchor)+1:dest.order.length,0,...pasted);
    const graph=new TaskGraph(candidate);
    if(!moving){
      const conflict=[...map.values()].find(id=>graph.get(id).conflict&&!graph.get(id).children.length);
      if(conflict)throw Error('「'+cards.get(conflict).name+'」的状态与目标层级的前置依赖冲突。');
    }
    model=candidate;save();
    if(moving){if(cardClipboard===clip)cardClipboard=null}else clip.lastPastedIds=pasted;
    if(parent)(view==='project-board'?atlasState().opened:taskOpen).add(parent);
    render();locateTask(pasted[0]);
    selectionScope=cardSelectionScope('task');pickedCards=new Set(pasted);paintCardSelection();
    notify((moving?'已移动 ':'已粘贴 ')+pasted.length+' 项任务');
  }catch(error){notify(error.message)}
}
