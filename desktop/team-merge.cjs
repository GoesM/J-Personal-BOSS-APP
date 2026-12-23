'use strict';
const {isDeepStrictEqual:equal}=require('node:util');
const {createHash}=require('node:crypto');

const modelRows={
  people:['成员信息','成员'],memberFields:['成员信息','信息栏目'],skillFolders:['团队技能树','子技能树'],
  skills:['团队技能树','技能'],skillEdges:['团队技能树','技能连线'],spaces:['项目与任务','任务链'],
  cards:['项目与任务','任务'],chains:['项目与任务','任务分组'],taskEdges:['项目与任务','任务依赖']
};
const archiveRows={
  intros:['团队档案','团队介绍'],folders:['团队履历','履历目录'],entries:['团队履历','履历'],
  albums:['照片与相册','相册'],photos:['照片与相册','照片'],walls:['照片与相册','照片墙'],files:['团队档案','附件']
};
const groups={...modelRows,...archiveRows,portraits:['成员信息','成员头像'],items:['照片与相册','墙内照片']};
const labels=new Map(Object.entries({
  name:'名称',gender:'性别',status:'在队状态',note:'备注',skills:'掌握技能',exploring:'探索技能',
  due:'截止日期',owners:'负责人',block:'阻塞原因',completedAt:'完成时间',archivedAt:'归档时间',space:'所属任务链',
  order:'排列顺序',main:'主任务链',parent:'上级',directory:'所属目录',from:'起点',to:'终点',label:'连线说明',
  undirected:'无向连线',kind:'关系',boardLayout:'总览布局',cardSize:'卡片尺寸',canvasPosition:'画布位置',
  x:'横坐标',y:'纵坐标',width:'宽',height:'高',grouped:'子项目',chainOnly:'独立任务链',type:'类型',
  peopleDisplay:'人员显示',memberGridLayout:'成员表格',hidden:'隐藏的栏目',avatar:'团队头像',file:'原件',
  defaultIntro:'默认介绍',homeWall:'首页照片墙',album:'所属相册',folder:'履历目录',members:'关联成员',
  files:'关联附件',date:'日期',body:'正文',caption:'图注',aspect:'展示比例',photo:'照片',items:'墙内照片',
  featured:'首页展示',text:'文案',mime:'文件类型',size:'文件大小',sha256:'内容指纹',info:'成员资料',document:'技能文档原件'
}));
const refs=new Map(Object.entries({
  avatar:'files',file:'files',files:'files',defaultIntro:'intros',homeWall:'walls',members:'people',owners:'people',
  photo:'photos',album:'albums',folder:'folders',space:'spaces',main:'chains',skills:'skills',exploring:'skills'
}));
const chainKey=Symbol('chain'); // Represent placement once per card, even when it is moved between two lists.
const union=(...lists)=>[...new Set(lists.flat())];
const keys=items=>union(...items.map(item=>Object.keys(item??{})));
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const unsafe=key=>['constructor','prototype','__proto__'].includes(key);
function check(ok){if(!ok)throw Error('同步数据格式不完整，或含有非法、重复的标识。')}
function checkJSON(value,depth=0){
  check(depth<=64);
  if(value===null||typeof value!=='object'){
    check(value===null||['string','boolean'].includes(typeof value)||Number.isFinite(value));return;
  }
  if(Array.isArray(value)){for(const item of value)checkJSON(item,depth+1);return}
  check([Object.prototype,null].includes(Object.getPrototypeOf(value)));
  for(const key of Object.keys(value)){check(!unsafe(key));checkJSON(value[key],depth+1)}
}
function index(kind,rows){
  const result=new Map(),edge=kind==='taskEdges'||kind==='skillEdges';
  check(Array.isArray(rows));
  for(const row of rows){
    check(record(row));
    if(edge)check(typeof row.from==='string'&&typeof row.to==='string');
    const id=edge?JSON.stringify([row.from,row.to]):kind==='items'?row.photo:row.id;
    check(typeof id==='string'&&id&&!unsafe(id)&&!result.has(id));
    result.set(id,row);
  }
  return result;
}
function snapshot(team){
  if(team){
    checkJSON(team);
    check(record(team)&&typeof team.name==='string'&&record(team.model)&&record(team.archive)&&record(team.portraits));
  }
  const model=team?.model??{},archive=team?.archive??{},rows={};
  for(const kind of Object.keys(modelRows)){
    if(kind==='skills'){
      check(!team||record(model.skills));rows.skills=new Map(Object.entries(model.skills??{}));
      for(const skill of rows.skills.values())check(record(skill));
    }else rows[kind]=index(kind,!team||kind==='skillFolders'&&model[kind]===undefined?[]:model[kind]);
  }
  for(const kind of Object.keys(archiveRows))rows[kind]=index(kind,team?archive[kind]:[]);
  rows.portraits=new Map(Object.entries(team?.portraits??{}));
  for(const wall of rows.walls.values())index('items',wall.items);
  for(const chain of rows.chains.values()){
    check(Array.isArray(chain.order));
    for(const id of chain.order){
      const card=rows.cards.get(id);check(card&&!card[chainKey]);
      rows.cards.set(id,{...card,[chainKey]:chain.id});
    }
  }
  return {name:team?.name,model,archive,rows};
}

// Resolve labels in each snapshot separately, so a move, rename or deletion still
// shows the previous path. Use an iterative walk for deep or malformed trees.
function pathOf(s,kind,id){
  const parts=[],seen=new Set();
  while(id!=null&&!seen.has(kind+'/'+id)){
    // Listing a deep tree must not materialize a quadratic number of path segments.
    if(parts.length===24){parts.push('…');break}
    seen.add(kind+'/'+id);
    const row=s.rows[kind]?.get(id);
    if(!row)break;
    parts.push(row.name);
    if(kind==='cards'){
      const parent=s.rows.chains.get(row[chainKey])?.parent;
      if(parent){id=parent;continue}
      kind='spaces';id=row.space;
    }else if(kind==='chains'){
      kind=row.parent?'cards':'spaces';id=row.parent??row.space;
    }else if(kind==='skills'&&row.parent)id=row.parent;
    else if(kind==='skills'||kind==='skillFolders'||kind==='spaces'){
      if(kind==='skills')kind='skillFolders';
      id=row.directory;
    }else if(kind==='photos'){kind='albums';id=row.album}
    else if(kind==='entries'){kind='folders';id=row.folder}
    else if(kind==='folders')id=row.parent;
    else break;
  }
  return parts.reverse().join(' / ')||'未找到关联项';
}
function rowTitle(s,kind,id){
  const row=s.rows[kind].get(id);
  if(kind==='portraits')return pathOf(s,'people',id);
  if(kind==='taskEdges'||kind==='skillEdges'){
    const target=kind==='taskEdges'?'cards':'skills';
    return pathOf(s,target,row.from)+(row.undirected?' ↔ ':' → ')+pathOf(s,target,row.to);
  }
  return pathOf(s,kind,id);
}
function display(s,kind,key,value){
  if(value===undefined)return '不存在';
  if(value===null||value==='')return '未设置';
  if(typeof value==='boolean')return value?'是':'否';
  if(Array.isArray(value))return value.map(v=>display(s,kind,key,v)).join(key==='order'?' → ':'、')||'无';
  if(kind==='info')return String(value)||'未填写';
  if(key==='items')return [pathOf(s,'photos',value.photo),value.caption].filter(Boolean).join(' · ');
  if(key==='sha256'||kind==='portraits')return '内容指纹 '+String(value).slice(0,12);
  if(key==='size')return value+' 字节';
  if((key==='completedAt'||key==='archivedAt')&&Number.isFinite(Date.parse(value)))
    return new Date(value).toLocaleString('zh-CN',{hour12:false});
  if(record(value))return Object.entries(value)
    .filter(([k,v])=>!['id','main','from','to'].includes(k)&&v!=null&&v!==''&&(!Array.isArray(v)||v.length))
    .map(([k,v])=>{
      const label=key==='info'?pathOf(s,'memberFields',k):k==='status'&&kind==='cards'?'任务状态':labels.get(k)||k;
      return label+' · '+display(s,['info','memberGridLayout'].includes(key)?key:kind,k,v);
    }).join('\n')||'无';
  if(kind==='memberGridLayout')return labels.get(value)??pathOf(s,'memberFields',value);
  if(key==='order')return pathOf(s,'cards',value);
  if(key==='parent')return pathOf(s,kind==='chains'?'cards':kind,value);
  if(key==='directory')return pathOf(s,kind==='skills'?'skillFolders':kind,value);
  if(refs.has(key))return pathOf(s,refs.get(key),value);
  if(key==='peopleDisplay')return value==='avatars'?'头像和姓名':'简洁姓名';
  if(key==='aspect'&&value==='original')return '原始比例';
  if(key==='type'&&value==='project')return '项目';
  if(key==='kind'&&value==='dependency')return '依赖';
  return String(value);
}

// Keep the chosen order for common items, weaving in unique insertions at the
// next common anchor. An order conflict must never discard the other side's rows.
function weave(primary,secondary){
  const known=new Set(primary),before=new Map(),result=[];
  let pending=[];
  for(const id of secondary){
    if(!known.has(id))pending.push(id);
    else if(pending.length){before.set(id,pending);pending=[]}
  }
  for(const id of primary){for(const added of before.get(id)??[])result.push(added);result.push(id)}
  return result.concat(pending);
}
function ordered(lists,keep){
  const [base,local,remote]=lists.map(list=>list.filter(id=>keep.has(id)));
  const l=new Set(local),r=new Set(remote);
  const common=base.filter(id=>l.has(id)&&r.has(id));
  const a=local.filter(id=>r.has(id)),b=remote.filter(id=>l.has(id));
  const left=weave(local,remote),right=weave(remote,local);
  if(equal(a,b))return {result:left};
  if(equal(a,common))return {result:right};
  if(equal(b,common))return {result:left};
  return {left,right};
}

// Preview links are resolved from each side's own references. Only image
// files attached to the selected change can be requested by the renderer.
function previewHash(source,[kind,key]){
  const {rows}=source;
  if(kind==='portraits')return rows.portraits.get(key);
  if(kind==='skills'){
    const doc=rows.skills.get(key)?.document;
    if(doc&&/\.(?:jpe?g|png|gif|webp)$/i.test(doc.name))return doc.sha256;
  }
  const id=kind==='files'?key:kind==='photos'||kind==='intros'?rows[kind].get(key)?.file:
    kind==='archive'&&key==='avatar'?source.archive.avatar:null;
  const f=rows.files.get(id);
  if(f&&/^image\/(jpeg|png|gif|webp)$/.test(f.mime))return f.sha256;
}

// Retain the local file on its existing card. A remote copy is a new leaf,
// with its own original and remote roster, not a second attachment on one card.
function addDocumentCopy(model,remote,id){
  const skill=model.skills[id],other=remote.skills[id],doc=other.document;
  const key=createHash('sha256').update(JSON.stringify([id,skill.document.sha256,doc.sha256])).digest('hex').slice(0,24);
  const siblings=Object.values(model.skills).filter(s=>(s.parent??null)===(skill.parent??null)&&(s.directory??null)===(skill.directory??null));
  const taken=new Set(siblings.flatMap(s=>[s.name,s.document?.name].filter(Boolean).map(n=>n.toLowerCase())));
  let copyId,name,filename;
  for(let i=1;;i++){
    const suffix='（远端副本'+(i===1?'':' '+i)+'）';
    const withSuffix=(value,limit)=>{
      const offset=value.lastIndexOf('.');
      const ext=offset>0&&value.length-offset<=24?value.slice(offset):'';
      const prefix=value.slice(0,value.length-ext.length).slice(0,limit-suffix.length-ext.length);
      return prefix.replace(/[\uD800-\uDBFF]$/,'')+suffix+ext;
    };
    copyId='doc-'+key+'-'+i;
    name=withSuffix(other.name,80);
    filename=withSuffix(doc.name,180);
    if(!Object.hasOwn(model.skills,copyId)&&!model.skillFolders?.some(f=>f.id===copyId)&&
       !taken.has(name.toLowerCase())&&!taken.has(filename.toLowerCase()))break;
  }
  model.skills[copyId]={...skill,name,note:other.note,document:{...doc,name:filename},y:skill.y+(skill.cardSize?.height??170)+40};
  const people=new Map(remote.people.map(p=>[p.id,p]));
  for(const person of model.people){
    const source=people.get(person.id);
    for(const role of ['skills','exploring'])if(source?.[role]?.includes(id))(person[role]??=[]).push(copyId);
  }
}
function mergeTeam(base,local,remote,choices={},previews){
  check(record(local)&&(base===null||record(base))&&(remote===null||record(remote))&&record(choices));
  // A missing branch is an initial upload, never a deletion of all local rows.
  const sources=[snapshot(remote===null?null:base),snapshot(local),snapshot(remote)];
  const changes=[],combined={rows:{}},documentCopies=[];
  let unresolved=0;
  for(const kind of Object.keys(sources[1].rows)){
    combined.rows[kind]=new Map(sources.flatMap(s=>[...s.rows[kind]]));
  }
  function delta(ctx,values,format,auto){
    const [b,l,r]=values;
    if(equal(l,r)&&(equal(b,l)||base===null))return l;
    if(remote===null&&b===undefined&&(l===null||l===''||Array.isArray(l)&&!l.length))return l;
    const side=equal(b,l)?'remote':equal(b,r)?'local':equal(l,r)||auto?.result!==undefined?'both':'conflict';
    const id=createHash('sha256').update(JSON.stringify(ctx.path)).digest('hex').slice(0,24);
    let value=side==='remote'?r:side==='both'&&auto?auto.result:l;
    const canDuplicate=side==='conflict'&&ctx.path[0]==='skills'&&ctx.path[2]==='document'&&l&&r&&l.sha256!==r.sha256;
    if(side==='conflict'){
      const choice=Object.hasOwn(choices,id)?choices[id]:null;
      if(choice==='duplicate'&&canDuplicate)documentCopies.push(ctx.path[1]);
      else if(choice!=='local'&&choice!=='remote')unresolved++;
      value=choice==='remote'?auto?.right??r:auto?.left??l;
    }
    const type=b===undefined?'add':l===undefined||r===undefined?'delete':'edit';
    const [before,here,there]=values.map((v,i)=>format(sources[i],v));
    changes.push({id,group:ctx.group,title:ctx.title,field:ctx.field,side,type,base:before,local:here,remote:there,
      ...(canDuplicate?{canDuplicate:true}:{}),
      ...(side==='both'?{merged:format(combined,value)}:{})});
    if(previews){
      const local=previewHash(sources[1],ctx.path),remote=previewHash(sources[2],ctx.path);
      if(local||remote){
        previews.set(id,{local,remote});
        changes.at(-1).images={local:!!local,remote:!!remote};
      }
    }
    return value;
  }

  // For lists of references merge membership first. Only conflicting changes
  // to the order of the same surviving items require an explicit decision.
  function references(ctx,values,format){
    if(!values.every(v=>v===undefined||Array.isArray(v))||values.slice(1).includes(undefined))
      return delta(ctx,values,format);
    const lists=values.map(v=>v??[]);
    if(lists.some(list=>list.some(id=>typeof id!=='string')||list.length!==new Set(list).size))
      return delta(ctx,values,format);
    const [b,l,r]=lists.map(list=>new Set(list));
    const keep=new Set(union(...lists).filter(id=>b.has(id)?l.has(id)&&r.has(id):l.has(id)||r.has(id)));
    return delta(ctx,values,format,ordered(lists,keep));
  }
  function rowOrder(ctx,lists,keep,label){
    const result=ordered(lists,keep);
    const sets=lists.map(list=>new Set(list));
    const shared=lists.map(list=>list.filter(id=>keep.has(id)&&sets.every(set=>set.has(id))));
    const format=(s,ids)=>ids.map(id=>label(s,id)).join(' → ')||'无';
    const key={...ctx,path:[...ctx.path,['order']],field:ctx.field+'顺序'};
    // Row additions/deletions already have their own entries. Compare only
    // surviving rows unless both sides inserted a shared row at different places.
    if(result.result){
      delta(key,shared,format);
      return result.result;
    }
    const common=lists.map(list=>list.filter(id=>keep.has(id)&&sets[1].has(id)&&sets[2].has(id)));
    return delta(key,common,format,result);
  }
  function fields(kind,ctx,values,skip=[]){
    const output={},omitted=new Set(skip);
    function bundle(label,fields,formatter){
      fields.forEach(k=>omitted.add(k));
      const parts=values.map(row=>Object.fromEntries(fields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]])));
      const chosen=delta({...ctx,path:[...ctx.path,fields],field:label},parts,formatter??((s,v)=>display(s,kind,'',v)));
      Object.assign(output,chosen);
    }
    if(kind==='cards'){
      bundle('任务状态',['status','block','completedAt']);
      bundle('任务归属',['space',chainKey],(s,v)=>v[chainKey]?pathOf(s,'chains',v[chainKey]):pathOf(s,'spaces',v.space)+' / 未编排');
    }else if(kind==='skills'){
      bundle('技能归属',['parent','directory'],(s,v)=>v.parent?pathOf(s,'skills',v.parent):v.directory?pathOf(s,'skillFolders',v.directory):'团队技能树');
      bundle('画布位置',['x','y']);
    }else if(kind==='files')bundle('附件内容',['size','mime','sha256']);
    for(const key of keys(values)){
      if(omitted.has(key))continue;
      const parts=values.map(row=>Object.hasOwn(row,key)?row[key]:undefined);
      // No common history: the empty archive's null defaults are not edits.
      if(base===null&&remote&&kind==='archive'&&['avatar','defaultIntro','homeWall'].includes(key))parts[0]=null;
      const format=(s,v)=>display(s,kind,key,v);
      const field=kind==='info'?pathOf(combined,'memberFields',key):labels.get(key)??key;
      const next={...ctx,field,path:[...ctx.path,key]};
      let value;
      if(kind==='walls'&&key==='items'){
        value=rows('items',parts.map(list=>index('items',list)),next);
      }else if((kind==='people'&&key==='info'||kind==='model'&&key==='memberGridLayout')&&parts.slice(1).every(record)){
        value=fields(key,next,parts.map(p=>p??{}));
      }else if(['owners','members','skills','exploring','files','hidden','order'].includes(key)){
        value=references(next,parts,format);
      }else value=delta(next,parts,format);
      if(value!==undefined)output[key]=value;
    }
    return output;
  }
  const placement=new Map();
  function rows(kind,maps,parent){
    const [group,label]=groups[kind],results=new Map();
    const lists=maps.map(m=>[...m.keys()]);
    const title=(s,id)=>kind==='items'?pathOf(s,'photos',id):rowTitle(s,kind,id);
    for(const id of union(...lists)){
      const parts=maps.map(m=>m.get(id)),[b,l,r]=parts;
      const name=title(l?sources[1]:r?sources[2]:sources[0],id);
      const ctx={group,title:parent?parent.title+' / '+name:name,
        field:kind==='spaces'&&(l??r??b).grouped?'子项目':label,path:[...(parent?.path??[]),kind,id]};
      if(kind==='skills'&&parts.some(s=>s?.document)){
        ctx.group='技能文档';
        ctx.field='文档卡';
      }
      let row;
      if(equal(l,r)&&(equal(l,b)||base===null))row=l;
      else if(!l||!r||!b||kind==='portraits'){
        row=delta(ctx,parts,(s,v)=>v===undefined?'不存在':display(s,kind,kind==='items'?'items':'',v));
      }else row=fields(kind,ctx,parts,kind==='chains'?['order']:[]);
      if(row===undefined)continue;
      // Later summaries (notably owners and archive members) should use
      // the surviving names, including renames made on just one side.
      if(kind!=='items')combined.rows[kind].set(id,row);
      if(kind==='cards'&&row[chainKey]){
        const key=row[chainKey];
        if(!placement.has(key))placement.set(key,new Set());
        placement.get(key).add(id);
        row={...row};delete row[chainKey];
      }
      if(kind==='chains'){
        const order=rowOrder({...ctx,field:'任务'},parts.map(p=>p?.order??[]),placement.get(id)??new Set(),(s,k)=>pathOf(s,'cards',k));
        row={...row,order};
      }
      results.set(id,row);
    }
    if(kind==='portraits')return Object.fromEntries(results);
    const ctx=parent??{group,title:group,field:label,path:[kind]};
    const order=rowOrder(ctx,lists,new Set(results.keys()),title);
    return kind==='skills'?Object.fromEntries(order.map(id=>[id,results.get(id)])):order.map(id=>results.get(id));
  }
  function section(key,types){
    const data=sources.map(s=>s[key]);
    const ctx={group:'团队设置',title:key==='model'?'显示偏好':'团队档案',path:[key]};
    const result=fields(key,ctx,data,Object.keys(types));
    for(const kind of Object.keys(types)){
      if(!data.some(obj=>Object.hasOwn(obj,kind)))continue;
      result[kind]=rows(kind,sources.map(s=>s.rows[kind]));
    }
    return result;
  }
  const name=delta({group:'团队设置',title:'团队信息',field:'团队名称',path:['name']},sources.map(s=>s.name),(_,v)=>v??'不存在');
  const model=section('model',modelRows);
  const archive=section('archive',archiveRows);
  const portraits=rows('portraits',sources.map(s=>s.rows.portraits));
  const result={merged:structuredClone({name,model,archive,portraits}),changes,unresolved};
  for(const id of documentCopies)addDocumentCopy(result.merged.model,remote.model,id);
  const chains=new Set(model.chains.map(c=>c.id));
  for(const [key,ids] of placement)if(!chains.has(key)){
    const task=pathOf(combined,'cards',ids.values().next().value);
    result.validationError='任务「'+task+'」所属的任务分组已被删除。请保留对应分组，或选择完整的本地或远端版本。';
    break;
  }
  return result;
}

module.exports={mergeTeam};
