'use strict';

const TASK_STATES=Object.freeze(['未开始','推进中','阻塞','已完成']);

function emptyTaskCounts(){return {'未开始':0,'推进中':0,'阻塞':0,'已完成':0}}

function aggregateTaskStatus(counts,total){
  if(counts['未开始']===total)return '未开始';
  if(counts['已完成']===total)return '已完成';
  return counts['阻塞']?'阻塞':'推进中';
}

class TaskGraph {
  constructor(model){
    this.cards=new Map(model.cards.map(card=>[card.id,card]));
    this.nodes=new Map();
    this.conflicts=[];
    const leafOrder=[],activePeople=new Set(model.people.filter(p=>p.status==='在队').map(p=>p.id));
    for(const card of model.cards){
      if(!TASK_STATES.includes(card.status))throw Error('任务「'+card.name+'」的状态无效。');
      this.nodes.set(card.id,{
        parent:null,children:[],status:card.status,completedAt:card.status==='已完成'?card.completedAt??null:null,waiting:[],conflict:false,needsOwner:false,
        counts:emptyTaskCounts(),start:0,end:0,
        get leaves(){return leafOrder.slice(this.start,this.end)},
        get blocked(){return this.leaves.filter(id=>blockedLeaves.has(id))}
      });
    }
    const placed=new Set();
    for(const chain of model.chains){
      if(chain.parent!==null && !this.nodes.has(chain.parent))throw Error('任务链的父任务不存在。');
      for(const id of chain.order){
        const node=this.nodes.get(id);
        if(!node||placed.has(id))throw Error('任务链包含不存在或重复的任务。');
        placed.add(id);node.parent=chain.parent;
        if(chain.parent!==null)this.get(chain.parent).children.push(id);
      }
    }

    // DFS leaf ranges preserve display order without copying entire subtrees per card.
    const roots=[...this.nodes.keys()].filter(id=>this.get(id).parent===null);
    const pending=roots.slice().reverse(),order=[],blockedLeaves=new Set();
    while(pending.length){
      const id=pending.pop(),node=this.get(id);order.push(id);
      if(!node.children.length){
        node.start=leafOrder.length;leafOrder.push(id);node.end=leafOrder.length;
        node.counts[node.status]=1;
        if(node.status==='阻塞')blockedLeaves.add(id);
      }else{
        for(let i=node.children.length-1;i>=0;i--)pending.push(node.children[i]);
      }
    }
    if(order.length!==this.nodes.size)throw Error('任务归属存在循环。');
    for(let i=order.length-1;i>=0;i--){
      const node=this.get(order[i]);
      if(!node.children.length)continue;
      for(const id of node.children){
        const child=this.get(id);
        for(const state of TASK_STATES)node.counts[state]+=child.counts[state];
      }
      node.start=this.get(node.children[0]).start;
      node.end=this.get(node.children[node.children.length-1]).end;
      node.status=aggregateTaskStatus(node.counts,node.end-node.start);
      node.completedAt=null;
      if(node.status==='已完成'){
        for(const id of node.children){
          const time=this.get(id).completedAt;
          if(!time){node.completedAt=null;break}
          if(!node.completedAt||time>node.completedAt)node.completedAt=time;
        }
      }
    }

    const incoming=this.checkEdges(model.taskEdges);
    for(const id of order){
      const card=this.cards.get(id),node=this.get(id);
      const inherited=node.parent===null?[]:this.get(node.parent).waiting;
      const local=incoming.get(id);
      node.waiting=local?[...new Set([...inherited,...local.filter(source=>this.get(source).status!=='已完成')])]:inherited;
      node.conflict=node.waiting.length>0 && node.status!=='未开始';
      if(node.conflict)this.conflicts.push(id);
      node.needsOwner=node.status!=='已完成'&&!node.waiting.length&&!card.owners.some(person=>activePeople.has(person));
    }

    this.projects=new Map();
    for(const card of model.cards){
      let summary=this.projects.get(card.space);
      if(!summary){summary=this.projectSummary(card.space);this.projects.set(card.space,summary)}
      summary.cardCount++;
      const node=this.get(card.id);
      if(node.children.length)continue;
      summary.total++;summary.counts[node.status]++;
      if(node.completedAt&&(!summary.completedAt||node.completedAt>summary.completedAt))summary.completedAt=node.completedAt;
      if(!node.completedAt)summary.missingTime=true;
    }
    for(const summary of this.projects.values()){
      summary.status=aggregateTaskStatus(summary.counts,summary.total);
      if(summary.status!=='已完成'||summary.missingTime)summary.completedAt=null;
      delete summary.missingTime;
    }
  }

  get(id){return this.nodes.get(id)}

  projectSummary(spaceId){
    return this.projects.get(spaceId)??{counts:emptyTaskCounts(),cardCount:0,total:0,status:'未开始',completedAt:null};
  }

  checkEdges(edges){
    if(!Array.isArray(edges))throw Error('缺少任务连线列表。');
    const incoming=new Map(),seen=new Set();
    // Each card has a start gate and a completion gate. This also detects cycles
    // formed by an ancestor dependency and a dependency on one of its descendants.
    const ids=[...this.nodes.keys()],indices=new Map(ids.map((id,i)=>[id,i*2]));
    const arcs=Array.from({length:ids.length*2},()=>[]);
    for(const [id,node] of this.nodes){
      const start=indices.get(id);
      arcs[start].push(start+1);
      if(node.parent!==null){
        const parent=indices.get(node.parent);
        arcs[parent].push(start);arcs[start+1].push(parent+1);
      }
    }
    for(const e of edges){
      if(!e||!this.cards.has(e.from)||!this.cards.has(e.to))throw Error('连线的一端没有对应的任务。');
      if(e.from===e.to)throw Error('任务不能连接自身。');
      if(this.cards.get(e.from).space!==this.cards.get(e.to).space)throw Error('只能连接同一任务链内的任务。');
      if(e.kind!=='dependency')throw Error('任务连线只支持前置依赖。');
      if(typeof e.label!=='string'||e.label.length>80)throw Error('依赖名称须在 80 字以内。');
      const key=JSON.stringify([e.from,e.to]);
      if(seen.has(key))throw Error('这两项任务已有相同连线。');
      seen.add(key);
      arcs[indices.get(e.from)+1].push(indices.get(e.to));
      if(!incoming.has(e.to))incoming.set(e.to,[]);
      incoming.get(e.to).push(e.from);
    }
    if(incoming.size)this.rejectCycles(arcs,ids);
    return incoming;
  }

  rejectCycles(arcs,ids){
    const color=new Uint8Array(arcs.length);
    for(let i=0;i<arcs.length;i++){
      if(color[i])continue;
      const stack=[{key:i,next:0}];color[i]=1;
      while(stack.length){
        const top=stack[stack.length-1];
        if(top.next===arcs[top.key].length){color[top.key]=2;stack.pop();continue}
        const to=arcs[top.key][top.next++];
        if(color[to]===1){
          const route=stack.slice(stack.findIndex(frame=>frame.key===to)).map(frame=>ids[Math.floor(frame.key/2)]);
          route.push(ids[Math.floor(to/2)]);
          const names=route.filter((id,n)=>!n||id!==route[n-1]).map(id=>'「'+this.cards.get(id).name+'」');
          throw Error('任务依赖和父子归属会形成循环：'+names.join(' → '));
        }
        if(!color[to]){color[to]=1;stack.push({key:to,next:0})}
      }
    }
  }
}

if(typeof module!=='undefined'&&module.exports)module.exports={TaskGraph,TASK_STATES};
