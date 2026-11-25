'use strict';

// Everything below is measured in canvas units, so zooming never changes the route.
function wireRect(element,origin,zoom){
  const r=element.getBoundingClientRect();
  return {x:(r.left-origin.left)/zoom,y:(r.top-origin.top)/zoom,w:r.width/zoom,h:r.height/zoom};
}
function wireAnchor(box,side,offset){
  const horizontal=side==='left'||side==='right';
  const extent=horizontal?box.h:box.w,limit=Math.max(0,extent/2-10);
  const centerShift=horizontal?(box.portY??(box.y+box.h/2))-box.y-box.h/2:0;
  const n=Math.max(-limit,Math.min(limit,centerShift+offset));
  const dx=side==='left'?-1:side==='right'?1:0,dy=side==='top'?-1:side==='bottom'?1:0;
  return {x:box.x+box.w/2+(horizontal?dx*(box.w/2+2):n),
    y:box.y+box.h/2+(horizontal?n:dy*(box.h/2+2)),dx,dy};
}
const wirePoint=p=>p.x.toFixed(2)+' '+p.y.toFixed(2);
const wireDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function taskWirePreview(x1,y1,x2,y2){
  const bend=Math.min(95,Math.max(14,Math.abs(x2-x1)*.4));
  return 'M '+x1+' '+y1+' C '+(x1+bend)+' '+y1+' '+(x2-bend)+' '+y2+' '+x2+' '+y2;
}
// Clip the segment to the bounding box, leaving clearance for the stroke and arrow.
function wireCrosses(a,b,box){
  let start=0,end=1;
  for(const [axis,size] of [['x','w'],['y','h']]){
    const d=b[axis]-a[axis],low=box[axis]-6,high=box[axis]+box[size]+6;
    if(Math.abs(d)<.001){if(a[axis]<low||a[axis]>high)return false;continue}
    const p=(low-a[axis])/d,q=(high-a[axis])/d;
    start=Math.max(start,Math.min(p,q));end=Math.min(end,Math.max(p,q));
    if(start>end)return false;
  }
  return true;
}
function wireDirection(a,b){
  const dx=b.x+b.w/2-a.x-a.w/2,dy=b.y+b.h/2-a.y-a.h/2;
  const gapX=Math.max(0,a.x-b.x-b.w,b.x-a.x-a.w),gapY=Math.max(0,a.y-b.y-b.h,b.y-a.y-a.h);
  return {dx,dy,horizontal:gapX||gapY?gapX>=gapY:Math.abs(dx)/(a.w+b.w)>=Math.abs(dy)/(a.h+b.h)};
}
function wireRoute(a,b,obstacles,row,channels){
  const {dx,dy,horizontal}=wireDirection(a,b);
  const start=wireAnchor(a,horizontal?(dx>=0?'right':'left'):(dy>=0?'bottom':'top'),row.startOffset);
  const end=wireAnchor(b,horizontal?(dx>=0?'left':'right'):(dy>=0?'top':'bottom'),row.endOffset);
  const bend=Math.min(130,Math.max(12,wireDistance(start,end)*.4));
  const c1={x:start.x+start.dx*bend,y:start.y+start.dy*bend};
  const c2={x:end.x+end.dx*bend,y:end.y+end.dy*bend};
  const samples=Array.from({length:9},(_,i)=>{
    const t=i/8,u=1-t;
    return {x:u**3*start.x+3*u*u*t*c1.x+3*u*t*t*c2.x+t**3*end.x,
      y:u**3*start.y+3*u*u*t*c1.y+3*u*t*t*c2.y+t**3*end.y};
  });
  const steps=samples.slice(1);
  const blockers=obstacles.filter(box=>steps.some((p,i)=>wireCrosses(samples[i],p,box)));
  if(!blockers.length){
    return {d:'M '+wirePoint(start)+' C '+wirePoint(c1)+' '+wirePoint(c2)+' '+wirePoint(end),label:samples[4]};
  }
  // A skipped sibling, for example A → C past B, gets a bypass around its outside edge.
  const sides=[a,b,...blockers],pad=24+Math.abs(row.lane);
  let best=null;
  for(const axis of ['y','x']){
    const vertical=axis==='y',size=vertical?'h':'w';
    const far=Math.max(...sides.map(r=>r[axis]+r[size]))+pad,near=Math.min(...sides.map(r=>r[axis]))-pad;
    const occupied=channels.filter(c=>c.axis===axis);
    const candidates=new Set([far,near,...occupied.map(c=>c.value+12).filter(v=>v>far),...occupied.map(c=>c.value-12).filter(v=>v<near)]);
    for(const channel of candidates){
      const anchor=(box,offset)=>wireAnchor(box,vertical?(channel>box.y+box.h?'bottom':'top'):(channel>box.x+box.w?'right':'left'),offset);
      const s=anchor(a,row.startOffset),t=anchor(b,row.endOffset),p={...s,[axis]:channel},q={...t,[axis]:channel};
      const path=[s,p,q,t],length=wireDistance(s,p)+wireDistance(p,q)+wireDistance(q,t);
      const along=vertical?'x':'y',low=Math.min(p[along],q[along]),high=Math.max(p[along],q[along]);
      const shared=occupied.some(c=>Math.abs(c.value-channel)<10&&low<c.high+4&&high>c.low-4);
      const crossings=obstacles.filter(box=>path.slice(1).some((pt,i)=>wireCrosses(path[i],pt,box))).length;
      const score=crossings*1e7+(shared?1000:0)+length;
      if(!best||score<best.score)best={score,path,channel:{axis,value:channel,low,high}};
    }
  }
  channels.push(best.channel);
  const [s,p,q,t]=best.path;
  const rounded=(prev,pivot,next)=>{
    const back=wireDistance(prev,pivot),forward=wireDistance(next,pivot);
    const radius=Math.min(16,back/2,forward/2);
    if(radius<.01)return ' L '+wirePoint(pivot);
    const before={x:pivot.x+(prev.x-pivot.x)*radius/back,y:pivot.y+(prev.y-pivot.y)*radius/back};
    const after={x:pivot.x+(next.x-pivot.x)*radius/forward,y:pivot.y+(next.y-pivot.y)*radius/forward};
    return ' L '+wirePoint(before)+' Q '+wirePoint(pivot)+' '+wirePoint(after);
  };
  return {d:'M '+wirePoint(s)+rounded(s,p,q)+rounded(p,q,t)+' L '+wirePoint(t),
    label:{x:(p.x+q.x)/2,y:(p.y+q.y)/2}};
}
function visibleWireEndpoint(id,nodes,parentOf){
  while(id!=null&&!nodes.has(id))id=parentOf(id);
  return id;
}
function groupWireLanes(rows,records){
  const buckets=new Map(),ports=new Map();
  for(const row of rows){
    const a=records.get(row.from),b=records.get(row.to);
    // Outside links touch the frame perimeter. Only links to the frame's own
    // descendants originate at the title, so they stay inside the open frame.
    row.startBox=a.el.contains(b.el)?a.header:a.box;
    row.endBox=b.el.contains(a.el)?b.header:b.box;
    const {dx,dy,horizontal}=wireDirection(row.startBox,row.endBox);
    for(const [id,offset,sign,other] of [[row.from,'startOffset',1,row.endBox],[row.to,'endOffset',-1,row.startBox]]){
      const side=horizontal?(dx*sign>=0?'right':'left'):(dy*sign>=0?'bottom':'top');
      const key=JSON.stringify([id,side]);
      if(!ports.has(key))ports.set(key,[]);
      ports.get(key).push({row,offset,position:horizontal?other.y+other.h/2:other.x+other.w/2});
    }
    const key=JSON.stringify([row.from,row.to].sort());
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(row);
  }
  for(const group of ports.values()){
    group.sort((a,b)=>a.position-b.position);
    const spacing=Math.min(11,56/Math.max(1,group.length-1));
    group.forEach(({row,offset},i)=>{row[offset]=(i-(group.length-1)/2)*spacing});
  }
  for(const bucket of buckets.values()){
    const spacing=Math.min(15,64/Math.max(1,bucket.length-1));
    bucket.forEach((row,index)=>{row.lane=(index-(bucket.length-1)/2)*spacing});
  }
}
document.addEventListener('keydown',event=>{
  if(event.key!=='Enter'&&event.key!==' ')return;
  const edge=event.target.closest?.('.tc-wires g[data-act],.skill-wires g[data-act]');
  if(!edge||dialog.open)return;
  event.preventDefault();
  if(edge.dataset.act==='skill-wire'&&event.key==='Enter'){editEdge(Number(edge.dataset.id));return}
  edge.dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
function measureWireNodes(nodes,origin,zoom,groupClass,header){
  const records=new Map();
  for(const [id,el] of nodes){
    const box=wireRect(el,origin,zoom);
    const cap=el.classList.contains(groupClass)?wireRect(el.querySelector(header),origin,zoom):box;
    const port=el.querySelector(':scope>.tc-port,:scope>.skill-port');
    if(port){const pin=wireRect(port,origin,zoom);box.portY=pin.y+pin.h/2}
    records.set(id,{el,box,header:cap});
  }
  return records;
}
function routeVisibleWire(row,records,channels){
  const a=records.get(row.from),b=records.get(row.to),obstacles=[];
  for(const record of records.values()){
    if(record===a||record===b)continue;
    const containsEndpoint=record.el.contains(a.el)||record.el.contains(b.el);
    obstacles.push(containsEndpoint?record.header:record.box);
  }
  return wireRoute(row.startBox,row.endBox,obstacles,row,channels);
}
