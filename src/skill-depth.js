'use strict';
// Rank the containment and directed-relation graph. Cycles occupy one tier.
function skillDepthLayout(skills,edges){
  const ids=Object.keys(skills),forward=new Map(),reverse=new Map(),adjacent=new Map();
  for(const id of ids){forward.set(id,[]);reverse.set(id,[]);adjacent.set(id,[])}
  function arc(from,to){forward.get(from).push(to);reverse.get(to).push(from)}
  function join(a,b){adjacent.get(a).push(b);adjacent.get(b).push(a)}
  for(const id of ids){
    const parent=skills[id].parent;
    if(parent){arc(parent,id);if(skills[parent].parent)join(parent,id)}
  }
  for(const e of edges){if(!e.undirected)arc(e.from,e.to);join(e.from,e.to)}
  const seen=new Set(),finish=[];
  for(const start of ids){
    if(seen.has(start))continue;
    const stack=[{id:start,next:0}];seen.add(start);
    while(stack.length){
      const frame=stack.at(-1),next=forward.get(frame.id)[frame.next++];
      if(next===undefined){finish.push(frame.id);stack.pop()}
      else if(!seen.has(next)){seen.add(next);stack.push({id:next,next:0})}
    }
  }
  const component=new Map(),groups=[];
  for(const id of finish.reverse()){
    if(component.has(id))continue;
    const group=groups.length,items=[id];component.set(id,group);
    for(let i=0;i<items.length;i++)for(const prev of reverse.get(items[i])){
      if(!component.has(prev)){component.set(prev,group);items.push(prev)}
    }
    groups.push(items);
  }
  const children=groups.map(()=>new Set()),incoming=groups.map(()=>0),rank=groups.map(()=>0);
  for(const [from,next] of forward){
    const a=component.get(from);
    for(const to of next){
      const b=component.get(to);if(a===b||children[a].has(b))continue;
      children[a].add(b);incoming[b]++;
    }
  }
  const ready=groups.map((_,i)=>i).filter(i=>!incoming[i]);
  for(let i=0;i<ready.length;i++){
    const a=ready[i];
    for(const b of children[a]){
      rank[b]=Math.max(rank[b],rank[a]+1);if(!--incoming[b])ready.push(b);
    }
  }
  const depth=new Map(ids.map(id=>[id,rank[component.get(id)]]));
  return {depth,adjacent,component};
}
function skillPortraitLayout(root,ids,layout){
  const inside=new Set(ids);inside.delete(root);
  const pos=new Map();let cols=0,top=layout.depth.get(root);
  for(const start of inside){
    if(pos.has(start))continue;
    const family=[start],tiers=new Map();pos.set(start,null);
    for(let i=0;i<family.length;i++){
      const id=family[i],d=layout.depth.get(id);
      if(!tiers.has(d))tiers.set(d,[]);
      tiers.get(d).push(id);top=Math.max(top,d);
      for(const next of layout.adjacent.get(id))if(inside.has(next)&&!pos.has(next)){pos.set(next,null);family.push(next)}
    }
    let width=1;for(const tier of tiers.values())width=Math.max(width,tier.length);
    for(const [d,row] of tiers)row.forEach((id,i)=>pos.set(id,{x:94+158*(cols+(width-row.length)/2+i),depth:d}));
    cols+=width;
  }
  const width=188+158*Math.max(0,cols-1),base=142+Math.max(1,top)*116;
  pos.set(root,{x:width/2,depth:layout.depth.get(root)});
  for(const p of pos.values())p.y=base-83-p.depth*116;
  return {pos,width,base};
}
if(typeof module!=='undefined')module.exports={skillDepthLayout,skillPortraitLayout};
