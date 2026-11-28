'use strict';
// Directory membership is independent of skill mastery and task dependencies.
class DirectoryIndex {
  constructor(records){
    if(!Array.isArray(records))throw Error('目录列表无效');
    this.nodes=new Map();this.children=new Map([[null,[]]]);
    for(const item of records){
      if(!item||typeof item.id!=='string'||!/^[-\w]+$/.test(item.id)||this.nodes.has(item.id))throw Error('目录标识无效或重复');
      this.nodes.set(item.id,item);this.children.set(item.id,[]);
    }
    for(const item of records){
      const parent=item.directory??null;
      if(!this.children.has(parent)||this.nodes.get(parent)?.chainOnly)throw Error('上级目录无效');
      this.children.get(parent).push(item);
    }
    if(this.descendants(null).length!==records.length)throw Error('目录归属不能形成循环');
  }
  descendants(id){
    const queue=[...(this.children.get(id)||[])];
    for(let i=0;i<queue.length;i++)for(const child of this.children.get(queue[i].id))queue.push(child);
    return queue;
  }
  path(id){
    const path=[];
    for(let node=this.nodes.get(id);node;node=this.nodes.get(node.directory))path.push(node);
    return path.reverse();
  }
}
if(typeof module!=='undefined')module.exports={DirectoryIndex};
