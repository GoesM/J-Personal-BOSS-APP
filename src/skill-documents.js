'use strict';
// A document participates in the same hierarchy and role sets as every other leaf.
// Only its immutable file descriptor is stored in the model sent to the canvas.
const SkillDocuments=(()=>{
  const limit=64*1024*1024;
  function snapshot(){
    const {active,token,revision}=identity(),directory=treeFolder;
    return ()=>{
      if(session.active!==active||session.token!==token||session.revision!==revision||view!=='skills'||treeFolder!==directory)
        throw Error('当前团队或技能已变化，请重新操作。');
    };
  }
  async function request(op,id){
    const check=snapshot();
    const reply=await window.leader.skillDocuments(op,{...identity(),id});
    check();
    if(!reply.ok)throw Error(reply.error);
    return reply.value;
  }
  async function describe(name,bytes){
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    const sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
    const doc={name,size:bytes.byteLength,sha256};
    SkillDocumentFormat.validateDocument(doc);
    return doc;
  }
  function safeTitle(name){
    return name.slice(0,80).toWellFormed().trim()||'未命名';
  }
  function unique(name,parent){
    const taken=new Set(Object.values(model.skills).filter(s=>(s.parent??null)===parent&&(parent||(s.directory??null)===treeFolder)).map(s=>s.name));
    let title=safeTitle(name);
    for(let i=2;taken.has(title);i++)title=safeTitle(name.slice(0,70)+' ('+i+')');
    return title;
  }
  function transferRoles(from,to){
    for(const p of model.people)for(const {field} of skillRoles){
      if(p[field]?.includes(from))p[field]=p[field].map(k=>k===from?to:k);
    }
  }
  function append(parent,name,doc,point){
    const id=uid();
    model.skills[id]={name:unique(name,parent),note:'',parent,directory:parent?null:treeFolder,
      ...(point||nextSkillPosition(parent)),...(doc?{document:doc}:{})};
    return id;
  }
  function convertToSkill(id){
    const skill=model.skills[id],doc=skill.document;
    if(!doc)return;
    delete skill.document;
    const child=append(id,doc.name,doc);
    transferRoles(id,child);
    save();render();SkillInspector.open(id);
    notify('已保留原卡和连线，文档及人员名单已移到子卡。');
  }
  async function edit(id,bytes,expected){
    const check=snapshot(),old=model.skills[id]?.document;
    if(!old||old.sha256!==expected)throw Error('文档已更改，请重新打开。');
    const doc=await describe(old.name,bytes);check();
    if(doc.sha256!==old.sha256){
      model.skills[id].document=doc;
      save(null,[{id,bytes}]);render();
    }
    notify('文档已保存');return true;
  }
  async function importRows(parent,rows,options={}){
    if(!rows.length)throw Error('没有可以导入的文件。');
    const {replace=null,point=null}=options;
    if(parent&&(!model.skills[parent]||model.skills[parent].document))throw Error('文档不能包含子项。请先转为普通技能。');
    if(replace&&(!model.skills[replace]||skillIndex.children.get(replace).length||rows.length!==1))
      throw Error('仅可将末级技能绑定到一个文件。');
    const check=snapshot();
    let total=0;
    for(const row of rows){
      const length=row.bytes?.byteLength??row.file.size;
      if(!SkillDocumentFormat.safeName(row.name))throw Error('文件名不受支持，请先改名或移除该文件：'+row.name);
      if(length>limit)throw Error('「'+row.name+'」超过单个文档 64 MiB 上限。');
      if((total+=length)>2*limit)throw Error('本批文档超过 128 MiB，请分批导入。');
      if(row.id&&(!model.skills[row.id]?.document||(model.skills[row.id].parent??null)!==parent))throw Error('文档位置已有变化，请重新检查。');
    }
    const firstLeaf=parent&&!replace&&!skillIndex.children.get(parent).length;
    if(firstLeaf&&model.people.some(p=>skillRoles.some(r=>p[r.field]?.includes(parent)))&&
      !window.confirm('「'+model.skills[parent].name+'」将按子项汇总。第一张文档卡「'+rows[0].name+'」承接原掌握人和探索人，其他新文档暂不分配。继续吗？'))return;
    if(replace&&model.skills[replace].document&&!window.confirm('替换此卡的文档？卡片标题、人员和连线将保留。'))return;
    if(!SkillInspector.canLeave())return;
    // Finish all asynchronous reads and validation before changing any live model object.
    for(const row of rows){
      row.bytes??=new Uint8Array(await row.file.arrayBuffer());
      row.doc=await describe(row.name,row.bytes);check();
    }
    const folders=new Map(),uploads=[];
    let initial=point;
    for(const row of rows){
      let id=row.id||replace;
      if(id)model.skills[id].document=row.doc;
      else{
        let owner=parent,path='';
        for(const folder of row.folders||[]){
          path+='/'+folder;
          if(!folders.has(path)){folders.set(path,append(owner,folder,null,initial));initial=null}
          owner=folders.get(path);
        }
        id=append(owner,row.name,row.doc,initial);initial=null;
      }
      uploads.push({id,bytes:row.bytes});
    }
    if(firstLeaf)transferRoles(parent,uploads[0].id);
    if(replace&&skillLevel===replace)navigateLevel(model.skills[replace].parent);
    source=null;
    save(null,uploads);render();
    const dest=uploads.length===1?uploads[0].id:parent;
    if(dest)SkillInspector.open(dest);
    if(!parent)focusSkill(uploads[0].id);
    notify((replace?'已绑定文档':rows.length+' 份技能文档已保存'));
  }
  async function fromFiles(parent,files,options={}){
    const rows=Array.from(files,file=>({file,name:file.name,folders:(file.webkitRelativePath||'').split('/').slice(0,-1)}));
    await importRows(parent,rows,options);
  }
  function choose(parent,mode,options={}){
    const input=document.createElement('input'),check=snapshot();
    input.type='file';input.multiple=!options.replace;
    if(mode==='folder')input.webkitdirectory=true;
    input.onchange=async()=>{
      try{check();if(input.files.length)await fromFiles(parent,input.files,options)}
      catch(err){fail(err.message)}
    };
    input.click();
  }
  async function readDrop(entries){
    const rows=[];
    async function visit(entry,folders){
      if(entry.isFile){
        const file=await new Promise((ok,err)=>entry.file(ok,err));
        rows.push({file,name:file.name,folders});return;
      }
      const reader=entry.createReader();
      for(;;){
        const group=await new Promise((ok,err)=>reader.readEntries(ok,err));
        if(!group.length)break;
        for(const child of group)await visit(child,[...folders,entry.name]);
      }
    }
    for(const entry of entries)await visit(entry,[]);
    return rows;
  }
  let highlight=null;
  function clearHighlight(){highlight?.classList.remove('document-drop');highlight=null}
  for(const type of ['dragover','drop'])document.addEventListener(type,async e=>{
    if(view!=='skills'||dialog.open||!e.dataTransfer.types.includes('Files'))return;
    const target=e.target.closest('[data-vertex],.skill-surface,#skill-inspector');
    if(!target)return;
    e.preventDefault();e.stopImmediatePropagation();
    const parent=target.dataset.vertex??(target.id==='skill-inspector'?SkillInspector.current():skillLevel);
    clearHighlight();
    if(model.skills[parent]?.document){
      e.dataTransfer.dropEffect='none';
      if(type==='drop')notify('文档不能包含子项，请拖到普通技能或画布空白处。');
      return;
    }
    if(type==='dragover'){e.dataTransfer.dropEffect='copy';highlight=target;target.classList.add('document-drop');return}
    try{
      const check=snapshot(),entries=Array.from(e.dataTransfer.items,item=>item.webkitGetAsEntry?.()).filter(Boolean);
      const opts={};
      if(target.matches('.skill-surface')){
        const box=target.querySelector('.skill-network').getBoundingClientRect();
        opts.point={x:Math.round((e.clientX-box.left)/skillZoom),y:Math.round((e.clientY-box.top)/skillZoom)};
      }
      if(entries.length){
        const rows=await readDrop(entries);check();await importRows(parent,rows,opts);
      }else await fromFiles(parent,e.dataTransfer.files,opts);
    }catch(err){fail(err.message)}
  },true);
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget||!highlight?.contains(e.relatedTarget))clearHighlight()});
  document.addEventListener('drop',clearHighlight);
  return {request,edit,importRows,fromFiles,choose,convertToSkill,snapshot};
})();
