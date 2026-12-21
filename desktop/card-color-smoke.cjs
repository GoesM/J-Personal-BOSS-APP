'use strict';
const assert=require('node:assert/strict');

// Run synchronously in the renderer so this fixture never reaches persistence or the user's canvas.
function measureCards(){
  const previous={model,skillIndex,taskGraph,expandedSkills,taskOpen,skillDirs,projectDirs,folderProgress};
  const host=document.createElement('div');
  host.style.cssText='position:fixed;left:-8000px;top:0;visibility:hidden';
  document.body.append(host);
  try{
    const status={root:'未开始',red:'阻塞',pair:'未开始',a:'已完成',b:'已完成',yellow:'推进中',gray:'未开始'};
    const parent=id=>id==='root'?null:['a','b'].includes(id)?'pair':'root';
    const ids=Object.keys(status);
    model={
      people:[{id:'p',name:'成员甲',status:'在队',skills:['a','b'],exploring:['yellow']}],
      skills:Object.fromEntries(ids.filter(id=>id!=='gray').map(id=>[id,{name:id,parent:parent(id)}])),
      cards:ids.map(id=>({id,space:'chain',name:id,status:status[id],owners:['p'],block:id==='red'?'等待反馈':''})),
      spaces:[{id:'project',name:'年度项目',grouped:true},{id:'chain',name:'汇总',directory:'project',main:'main'}],
      skillFolders:[{id:'tree',name:'技能分类'},{id:'subtree',name:'子分类',directory:'tree'}],
      chains:['root','pair'].map(id=>({id,parent:id,name:'子任务',order:ids.filter(k=>parent(k)===id)})),
      taskEdges:[]
    };
    model.skills.root.directory='subtree';
    const results=[];
    for(const skill of [true,false]){
      const root=()=>skill?skillNode(['root',model.skills.root]):taskCanvasNode(findCard('root'));
      const paint=element=>getComputedStyle(element).getPropertyValue('--card-tone').trim();
      const open=new Set();
      expandedSkills=open;taskOpen=open;
      skillIndex=new SkillHierarchy(model);taskGraph=new TaskGraph(model);
      host.innerHTML=root();
      const collapsed=paint(host.firstElementChild);
      open.add('root');open.add('pair');
      host.innerHTML=root();
      const card=host.firstElementChild;
      const node=id=>card.querySelector('['+(skill?'data-vertex':'data-task')+'="'+id+'"]');
      const header=card.querySelector(skill?'.frame-head':'.tc-heading');
      const notes=card.querySelector(skill?'.frame-detail':'.tc-details');
      const subgraph=card.querySelector(skill?'.frame-children':'.tc-lane');
      const colors=(skill?['a','yellow','red']:['a','yellow','red','gray']).map(id=>paint(node(id)));
      const expanded=paint(card),style=getComputedStyle(card),background=style.backgroundImage;
      const border=style.borderTopColor;
      card.classList.add('canvas-picked');
      results.push({
        skill,colors,collapsed,expanded,
        greenPair:paint(node('pair')),subgraph:getComputedStyle(subgraph).backgroundColor,
        captionVisible:[header,notes].every(el=>getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'),
        painted:card.hasAttribute('data-progress-card')&&background.includes('linear-gradient')&&
          style.backgroundClip.includes('border-box')&&parseFloat(style.borderTopWidth)>0&&border.startsWith('rgba('),
        picked:style.outlineStyle!=='none'&&style.backgroundImage===background
      });
      refreshDirectoryIndexes();
      host.innerHTML=directoryCanvasItems(skill?'s':'p',null);
      results.at(-1).directory=paint(host.firstElementChild);
      if(!skill){
        const idle=findCard('gray');
        idle.owners=[];
        taskGraph=new TaskGraph(model);
        host.innerHTML=taskCanvasNode(idle);
        results.at(-1).unassigned=paint(host.firstElementChild);
        model.taskEdges=[{from:'yellow',to:'gray',kind:'dependency',label:''}];
        taskGraph=new TaskGraph(model);
        host.innerHTML=taskCanvasNode(idle);
        results.at(-1).waiting=paint(host.firstElementChild);
      }
    }
    return results;
  }finally{
    host.remove();
    ({model,skillIndex,taskGraph,expandedSkills,taskOpen,skillDirs,projectDirs,folderProgress}=previous);
  }
}

async function run(evaluate){
  for(const row of await evaluate('('+measureCards.toString()+')()')){
    const kind=row.skill?'skill':'task';
    assert.equal(row.collapsed,row.expanded,kind+' keeps the same paint when expanded');
    assert.equal(row.directory,row.expanded,kind+' rolls up leaf colors through nested folders');
    if(!row.skill){
      assert.equal(row.unassigned,row.colors[2],'ready task with no owner needs attention');
      assert.equal(row.waiting,row.colors[3],'waiting on a prerequisite remains gray');
    }
    assert.match(row.expanded,/linear-gradient\(90deg/,kind+' shows mixed progress');
    assert.equal(new Set(row.colors).size,row.colors.length);
    assert.equal(row.greenPair,row.colors[0],kind+' with all children complete stays green');
    // The green branch contains two leaves. Each other branch contains one.
    const stops=Array.from(row.expanded.matchAll(/([\d.]+)%/g),match=>Number(match[1]));
    const boundaries=row.skill?[50,75]:[40,60,80];
    assert.equal(stops.length,2*boundaries.length);
    for(const [i,expected] of boundaries.entries()){
      const left=stops[2*i],right=stops[2*i+1];
      assert.ok(left<expected&&right>expected&&Math.abs((left+right)/2-expected)<0.1,kind+' leaf proportions '+row.expanded);
    }
    let index=-1;
    for(const color of row.colors){
      assert.ok(color&&!color.includes('gradient')&&row.expanded.indexOf(color)>index,kind+' status order '+JSON.stringify(row));
      index=row.expanded.indexOf(color);
    }
    assert.ok(row.captionVisible&&row.painted&&row.picked,kind+' frame paint '+JSON.stringify(row));
    assert.match(row.subgraph,/^rgb\(/,kind+' subgraph has an opaque background');
  }
}
module.exports={run};
