'use strict';
const {randomUUID}=require('node:crypto');

function migrateTeam(m,version){
  if(version===1){
    m.memberFields=[];
    for(const p of m.people){p.gender='';p.info={}}
  }
  const statusColumn=m.memberFields.find(f=>f.name.trim()==='在队状态');
  if(statusColumn){
    let name='在队状态（原栏目）',i=1;
    while(m.memberFields.some(f=>f.name===name))name='在队状态（原栏目 '+(++i)+'）';
    statusColumn.name=name;
  }
  for(const p of m.people)p.status=statusColumn && p.info[statusColumn.id]==='已离队'?'已离队':'在队';
  const names=new Set();
  const unique=name=>{
    let result=name,i=1;
    while(names.has(result)){const tail='（'+(++i)+'）';result=name.slice(0,80-tail.length)+tail}
    names.add(result);return result;
  };
  const skills=Object.fromEntries(Object.entries(m.skills).map(([id,name],i)=>[id,{
    name:unique(name),note:'',x:24+280*(i%3),y:24+170*Math.floor(i/3)
  }]));
  const skillEdges=[],mapped=new Map();
  let offset=Object.keys(skills).length?Math.max(...Object.values(skills).map(s=>s.y))+180:24;
  for(const domain of m.spaces.filter(s=>s.type==='domain')){
    const cards=m.cards.filter(c=>c.space===domain.id);
    const minY=cards.reduce((v,c)=>Math.min(v,c.y),Infinity);
    for(const c of cards){
      const id=randomUUID();mapped.set(c.id,id);
      const owner=m.people.find(p=>p.id===c.person);
      skills[id]={name:unique(c.name),x:Math.max(0,c.x),y:offset+c.y-minY,
        note:[c.note,'原研究方向：'+domain.name,owner?'原负责人：'+owner.name:''].filter(Boolean).join('\n')};
      for(const required of new Set(c.skills))skillEdges.push({from:id,to:required,label:'所需技能'});
    }
    if(cards.length)offset+=Math.max(...cards.map(c=>c.y))-minY+180;
  }
  for(const [a,b] of m.edges){
    const from=mapped.get(a),to=mapped.get(b);
    if(!from||!to)throw Error('旧方向连线缺少对应卡片。');
    if(!skillEdges.some(e=>e.from===from&&e.to===to))skillEdges.push({from,to,label:'关联',undirected:true});
  }
  m.spaces=m.spaces.filter(s=>s.type==='project');
  m.cards=m.cards.filter(c=>!mapped.has(c.id));
  delete m.edges;
  Object.assign(m,{skills,skillEdges});
  return m;
}
module.exports={migrateTeam};
