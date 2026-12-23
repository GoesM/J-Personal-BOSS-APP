'use strict';
// Membership is stored on leaves only. Build derived summaries bottom-up without a depth limit.
const skillRoles=[
  {field:'skills',set:'members',uniform:'uniform',label:'掌握'},
  {field:'exploring',set:'explorers',uniform:'uniformExplorers',label:'探索'}
];
class SkillHierarchy {
  constructor(model){
    this.model=model;
    this.children=new Map([[null,[]]]);
    this.stats=new Map();
    const ids=Object.keys(model.skills);
    for(const id of ids){
      this.children.set(id,[]);
      this.stats.set(id,{members:new Set(),explorers:new Set(),counts:{skills:new Map(),exploring:new Map()},uniform:true,uniformExplorers:true,gaps:0,exploringLeaves:0,leaves:0});
    }
    for(const id of ids){
      const parent=model.skills[id].parent??null;
      if(parent&&model.skills[parent]?.document)throw Error('文档是末级技能，不能再包含子项。请先将文档转为普通技能。');
      const siblings=this.children.get(parent);
      if(!siblings)throw Error('技能的上级不存在');
      siblings.push(id);
    }
    const order=this.subtree(null);
    if(order.length!==ids.length)throw Error('技能归属不能形成循环');
    const active=new Set(model.people.filter(p=>p.status==='在队').map(p=>p.id));
    for(const p of model.people)for(const role of skillRoles){
      for(const id of p[role.field]||[]){
        if(this.children.get(id)?.length!==0)throw Error(role.label+'记录必须指向叶子技能');
        this.stats.get(id)[role.set].add(p.id);
        this.stats.get(id).counts[role.field].set(p.id,1);
      }
    }
    for(const id of order.reverse()){
      const summary=this.stats.get(id),kids=this.children.get(id);
      if(!kids.length){
        summary.leaves=1;
        const covered=[...summary.members].some(p=>active.has(p));
        if(!covered){
          if([...summary.explorers].some(p=>active.has(p)))summary.exploringLeaves=1;
          else summary.gaps=1;
        }
      }else{
        const first=this.stats.get(kids[0]);
        for(const kid of kids){
          const child=this.stats.get(kid);
          summary.gaps+=child.gaps;summary.leaves+=child.leaves;summary.exploringLeaves+=child.exploringLeaves;
          for(const role of skillRoles){
            const base=first[role.set],list=child[role.set];
            if(!child[role.uniform]||list.size!==base.size)summary[role.uniform]=false;
            for(const person of list){
              if(!base.has(person))summary[role.uniform]=false;
              summary[role.set].add(person);
              const counts=summary.counts[role.field];
              counts.set(person,(counts.get(person)||0)+child.counts[role.field].get(person));
            }
          }
        }
      }
      summary.state=summary.gaps?'vacant':summary.exploringLeaves?'exploring':'mastered';
    }
  }
  subtree(id){
    const order=id===null?[...this.children.get(null)]:[id];
    for(let i=0;i<order.length;i++)for(const child of this.children.get(order[i]))order.push(child);
    return order;
  }
  assign(id,person,checked,field='skills'){
    const role=skillRoles.find(r=>r.field===field);
    if(!role||!this.stats.get(id)?.[role.uniform])throw Error('叶子技能的人员名单不同，请到子项修改。');
    const leaves=new Set(this.subtree(id).filter(key=>!this.children.get(key).length));
    const skills=new Set(person[field]);
    for(const key of leaves){if(checked)skills.add(key);else skills.delete(key)}
    person[field]=[...skills];
  }
}
if(typeof module!=='undefined')module.exports={SkillHierarchy};
