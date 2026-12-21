'use strict';
const {randomUUID,createHash}=require('node:crypto');
const {checkedArchive,wallLayout,checkedWallAspect}=require('./archive-store.cjs');

const groups={entry:'entries',folder:'folders',intro:'intros',album:'albums',photo:'photos',wall:'walls'};
const labels={entry:'履历',folder:'履历目录',intro:'介绍文案',album:'相册',photo:'照片',wall:'照片墙',avatar:'团队头像'};
const fields={
  entry:['name','date','body','folder','files','members','featured'],folder:['name','parent'],intro:['name','text','file'],
  album:['name'],photo:['name','album','file'],wall:['name','aspect','items'],avatar:['file']
};
const defaults={
  entry:{date:'',body:'',folder:null,files:[],members:[],featured:false},folder:{parent:null},wall:{aspect:'original',items:[]}
};
const captions={name:'名称',date:'日期',body:'正文',folder:'所属目录',files:'附件',members:'关联成员',featured:'精选展示',parent:'上级目录',text:'介绍',file:'原件',album:'所属相册',items:'照片顺序和图注',aspect:'整墙展示比例'};
function demand(ok,message){if(!ok)throw Error(message)}
function object(x){return x&&typeof x==='object'&&!Array.isArray(x)}
function textValue(v,max,required=false){
  demand(typeof v==='string'&&v.length<=max&&(!required||v.trim()),'档案字段为空、过长或格式错误。');return v;
}
function array(v){demand(Array.isArray(v),'档案字段需要列表。');return v}
function distinct(v){demand(new Set(v).size===v.length,'档案方案包含重复引用。');return v}
function referencedFiles(a){
  return new Set([a.avatar,...a.intros.map(i=>i.file),...a.photos.map(p=>p.file),...a.entries.flatMap(e=>e.files)].filter(Boolean));
}
function applyOperations(archive,plan,indices){
  demand(Array.isArray(indices)&&indices.length&&indices.every((n,i)=>Number.isInteger(n)&&n>=0&&n<plan.steps.length&&(!i||indices[i-1]<n)),'请选择有效的方案步骤。');
  const a=structuredClone(archive);
  for(const wall of a.walls)Object.assign(wall,wallLayout(wall));
  const allowed=new Set(plan.refs),files=new Map(a.files.map(f=>[f.id,f])),metadata=new Map(plan.uploads.map(u=>[u.source,u.meta]));
  const aliases=new Map(),used=new Set(),reviews=[],impacts=[];
  const people=new Map(plan.people.map(p=>[p.id,p.name]));
  function lookup(kind,id){
    const key=aliases.get(id)||id;
    const row=a[groups[kind]].find(r=>r.id===key);
    demand(row&&allowed.has(kind+':'+key),'引用的'+labels[kind]+'未选中、已移除或尚未创建。请检查前置步骤。');return row;
  }
  function optional(kind,id){return id===null?null:lookup(kind,id).id}
  for(const index of indices){
    const step=plan.steps[index],{kind,action,data,id}=step,uploads=new Set(),changes=[];
    const collection=groups[kind]&&a[groups[kind]];
    const isNew=action==='create';
    const row=kind==='avatar'?{}:isNew?{id:step.newId,...structuredClone(defaults[kind]||{})}:id===null?null:lookup(kind,id);
    const beforeFiles=referencedFiles(a);
    const beforeRow=structuredClone(kind==='avatar'?a.avatar:row);
    function file(ref,image=false){
      if(ref===null)return null;
      const meta=metadata.get(ref);
      let fid;
      if(meta){
        fid=meta.id;uploads.add(ref);used.add(ref);
        if(!files.has(fid)){files.set(fid,meta);a.files.push(meta)}
      }else{
        demand(typeof ref==='string'&&ref.startsWith('file:')&&plan.fileRefs.includes(ref.slice(5)),'原件超出所选材料范围。');
        fid=ref.slice(5);
      }
      const f=files.get(fid);demand(f&&(!image||['image/jpeg','image/png','image/webp','image/gif'].includes(f.mime)),'请选择有效的图片原件。');return fid;
    }
    function normalize(key,value){
      switch(key){
        case 'name':return textValue(value,255,true).trim();
        case 'date':{
          textValue(value,10);demand(!value||(/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T00:00:00Z').toJSON()?.slice(0,10)===value),'日期格式应为 YYYY-MM-DD。');return value;
        }
        case 'body':case 'text':return textValue(value,1024*1024);
        case 'folder':case 'parent':return optional('folder',value);
        case 'album':return lookup('album',value).id;
        case 'aspect':return checkedWallAspect(value);
        case 'items':{
          const previous=new Map(row.items.map(item=>[item.photo,item.caption]));
          return array(value).map(item=>{
            demand(object(item)&&Object.keys(item).every(k=>k==='photo'||k==='caption'),'照片列表只接受照片和图注，展示比例请设置在整面墙上。');
            const photo=lookup('photo',item.photo).id;
            return {photo,caption:textValue(item.caption??previous.get(photo)??'',2000)};
          });
        }
        case 'members':return distinct(array(value).map(v=>{demand(plan.memberIds.includes(v),'关联成员超出所选档案。');return v}));
        case 'featured':demand(typeof value==='boolean','精选展示标记无效。');return value;
        case 'files':return distinct(array(value).map(v=>{demand(v!==null,'附件引用无效。');return file(v)}));
        case 'file':return file(value,kind==='avatar'||kind==='photo');
        default:throw Error('未知档案字段。');
      }
    }
    function display(key,val){
      if(val==null||val==='')return '（空）';
      switch(key){
        case 'folder':case 'parent':return a.folders.find(r=>r.id===val)?.name||val;
        case 'album':return a.albums.find(r=>r.id===val)?.name||val;
        case 'file':return files.get(val)?.name||val;
        case 'files':return val.map(id=>files.get(id)?.name||id).join('、')||'（无）';
        case 'members':return val.map(id=>people.get(id)||id).join('、')||'（无）';
        case 'items':return val.map(item=>(a.photos.find(r=>r.id===item.photo)?.name||item.photo)+(item.caption?' · '+item.caption:'')).join(' / ')||'（无）';
        case 'aspect':return val==='original'?'原图':val;
        case 'featured':return val?'是':'否';
        default:return String(val);
      }
    }
    let destructive=false,verb={create:'新增',edit:'修改',delete:'删除',default:'设为默认',pin:'首页置顶'}[action];
    if(kind==='avatar'){
      demand(allowed.has('avatar'),'团队头像未选中。');
      const fid=action==='delete'?null:normalize('file',data.file);
      changes.push(display('file',a.avatar)+' → '+display('file',fid));
      destructive=!!a.avatar&&a.avatar!==fid;a.avatar=fid;
    }else if(action==='delete'){
      destructive=true;
      // Never silently remove an unreviewed subtree or a whole album of originals.
      if(kind==='folder')demand(!a.folders.some(r=>r.parent===row.id)&&!a.entries.some(r=>r.folder===row.id),'目录内还有材料，请先列出移动或删除其中内容的步骤。');
      if(kind==='album')demand(!a.photos.some(r=>r.album===row.id),'相册内还有照片，请先列出移动或删除照片的步骤。');
      if(kind==='photo'){
        const walls=a.walls.filter(w=>w.items.some(i=>i.photo===row.id));
        demand(walls.every(w=>allowed.has('wall:'+w.id)),'该照片还被未选择的照片墙使用。请勾选相关照片墙。');
        for(const wall of walls)wall.items=wall.items.filter(i=>i.photo!==row.id);
        if(walls.length)changes.push('同步从照片墙移除：'+walls.map(w=>w.name).join('、'));
      }
      if(kind==='intro'&&a.defaultIntro===row.id){
        const next=a.intros.find(i=>i.id!==row.id);
        if(next)demand(allowed.has('intro:'+next.id),'请同时选择删除后将成为默认介绍的下一份文案。');
        a.defaultIntro=next?.id||null;changes.push('默认介绍变更为：'+(next?.name||'（无）'));
      }
      if(kind==='wall'&&a.homeWall===row.id){a.homeWall=null;changes.push('取消首页置顶');}
      collection.splice(collection.indexOf(row),1);changes.push('删除「'+row.name+'」及仅由此项引用的原件');
    }else if(action==='default'||action==='pin'){
      const key=action==='pin'?'homeWall':'defaultIntro';
      const old=collection.find(r=>r.id===a[key]);
      demand(!old||allowed.has(kind+':'+old.id),'原默认项未选中，请将其一并勾选。');
      const selected=row||(kind==='intro'?collection[0]:null);
      if(selected)demand(allowed.has(kind+':'+selected.id),'请同时选择目标默认项。');
      a[key]=selected?.id||null;
      changes.push((old?.name||'（无）')+' → '+(selected?.name||'（无）'));
    }else{
      for(const [key,value] of Object.entries(data)){
        const normalized=normalize(key,value);
        const before=display(key,row[key]);
        changes.push(captions[key]+'：'+(isNew?'':before+' → ')+display(key,normalized));
        if(!isNew&&(key==='files'||key==='file'||key==='items')&&before!==display(key,normalized))destructive=true;
        row[key]=normalized;
      }
      demand(row.name,'新增档案项需要名称。');
      if(kind==='photo')demand(row.file&&row.album,'新增照片需要图片和相册。');
      if(kind==='intro')demand(typeof row.text==='string','介绍缺少正文。');
      if(isNew){collection.push(row);allowed.add(kind+':'+row.id);aliases.set(id,row.id)}
    }
    const afterFiles=referencedFiles(a);
    const removed=[...beforeFiles].filter(id=>!afterFiles.has(id));
    if(removed.length){destructive=true;changes.push('不再引用的原件：'+removed.map(id=>files.get(id)?.name||id).join('、'))}
    const impact=createHash('sha256').update(JSON.stringify([beforeRow,changes,removed])).digest('hex');
    if(plan.impacts&&plan.impacts[index]!==impact)throw Error('勾选的步骤改变了原预览中的影响范围。请勾选相关前置步骤，或调整要求后重新预览。');
    impacts.push(impact);
    reviews.push({kind,title:verb+labels[kind]+(row?.name?' · '+row.name:''),detail:changes.join('\n'),sources:step.sources,uploads:[...uploads],destructive});
  }
  const normalized=checkedArchive(a,plan.people);
  const kept=new Set(normalized.files.map(f=>f.id));
  return {archive:normalized,reviews,impacts,needed:[...used].filter(s=>kept.has(metadata.get(s).id))};
}
function preparePlan(archive,context,input,operations,people){
  demand(Array.isArray(operations)&&operations.length<=60,'档案修改步骤过多或格式无效。');
  const ids=new Set(),steps=operations.map(op=>{
    demand(object(op),'档案操作格式无效。');
    const {kind,action,id=null,data={},sources=[]}=op;
    demand(Object.hasOwn(labels,kind)&&['create','edit','delete','default','pin'].includes(action),'不支持的档案操作。');
    demand(object(data)&&Object.keys(data).every(k=>fields[kind].includes(k)),'方案包含未知档案字段。');
    demand((action==='create'||action==='edit')?Object.keys(data).length>0:!Object.keys(data).length,'方案的修改字段无效。');
    demand(array(sources).every(ref=>context.allowed.has(ref)),'模型引用了未选择的来源。');
    if(kind==='avatar')demand(id===null&&['edit','delete'].includes(action),'头像只支持设置或移除。');
    else if(action==='create'){
      demand(typeof id==='string'&&/^new:[\w-]{1,80}$/.test(id)&&!ids.has(id),'请为新项目提供不同的临时标识。');ids.add(id);
    }else{
      demand(typeof id==='string'||(id===null&&['pin','default'].includes(action)),'方案缺少档案标识。');
    }
    demand(action!=='default'||kind==='intro','仅介绍可设为默认。');
    demand(action!=='pin'||kind==='wall','仅照片墙可置顶。');
    return {kind,action,id,data,sources:[...new Set(sources)],newId:action==='create'?randomUUID():null};
  });
  const uploads=(input.uploads||[]).map(u=>({source:u.id,meta:{id:randomUUID(),name:u.name,mime:u.mime||'application/octet-stream',size:u.size}}));
  const memberIds=[...new Set(context.context.entries.flatMap(e=>e.members.map(m=>m.id)))];
  const plan={steps,memberIds,refs:[...context.refs],fileRefs:[...context.fileIds],uploads,people:people.map(({id,name})=>({id,name}))};
  const {reviews,impacts}=applyOperations(archive,plan,steps.map((_,i)=>i));
  plan.impacts=impacts;return {plan,reviews};
}
function confirmedArchive(archive,plan,indices,incoming){
  const {archive:next,needed}=applyOperations(archive,plan,indices);
  const supplied=new Map(array(incoming).map(item=>[item.source,item.bytes]));
  const uploads=needed.map(source=>{
    const meta=plan.uploads.find(u=>u.source===source).meta,bytes=supplied.get(source);
    demand(bytes instanceof Uint8Array&&bytes.byteLength===meta.size,'待上传的档案原件已变化，请重新生成方案。');
    return {id:meta.id,bytes};
  });
  return {archive:next,uploads};
}
module.exports={preparePlan,confirmedArchive,labels};

