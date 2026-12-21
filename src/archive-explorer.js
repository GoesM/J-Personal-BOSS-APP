'use strict';

let recordExplorer=null,recordDrag=null;
const recordCollator=new Intl.Collator('zh-CN',{numeric:true});
function explorerState(){
  if(!recordExplorer||!archiveScopeMatches(recordExplorer.scope)){
    recordExplorer={scope:identity(),expanded:new Set(),selected:null};
    recordDrag=null;
  }
  return recordExplorer;
}
function recordIndex(){
  return new DirectoryIndex(teamArchive().folders.map(f=>({...f,directory:f.parent})));
}
function findArchiveItem(kind,id,a=teamArchive()){
  return (kind==='folder'?a.folders:a.entries).find(item=>item.id===id);
}
function markArchiveSelection(kind,id){
  explorerState().selected=id?{kind,id}:null;
}
function selectRecordFolder(id){
  recordFolder=id;recordQuery='';markArchiveSelection(null,null);
  for(const f of archivePath(id))explorerState().expanded.add(f.id);
}
function recordReference(kind,id){
  return ' data-ar-kind="'+kind+'" data-ar-id="'+h(id)+'"';
}
function recordDestination(id){return ' data-ar-dest="'+h(id||'')+'"'}
function recordAction(label,action,id,extra=''){
  return '<button type="button" data-record="'+action+'" data-id="'+h(id||'')+'" '+extra+'>'+label+'</button>';
}
function folderTree(index,expanded,chosen,picker=false,excluded=null){
  const entriesByFolder=new Map(),selected=picker?null:explorerState().selected;
  if(!picker){
    for(const entry of teamArchive().entries){
      const parent=entry.folder??null;
      if(!entriesByFolder.has(parent))entriesByFolder.set(parent,[]);
      entriesByFolder.get(parent).push(entry);
    }
  }
  const blocked=id=>!!excluded&&excluded.has(id);
  const treeNode=(id,name,depth,hasChildren)=>{
    const isRoot=id===null,active=chosen===id,disabled=blocked(id),open=isRoot||expanded.has(id);
    const fold=(!isRoot&&hasChildren)?'<button type="button" class="ar-twisty" data-ar-fold="'+h(id)+'" aria-expanded="'+open+'" aria-label="'+(open?'收起':'展开')+h(name)+'">'+uiIcon('chevron')+'</button>':'<span class="ar-twisty-slot"></span>';
    const control=picker?' data-ar-pick="'+h(id||'')+'"':' data-record="open-folder" data-id="'+h(id||'')+'"';
    const drag=(!isRoot&&!picker)?' draggable="true"':'';
    const attr=picker?'':recordReference(isRoot?'root':'folder',id||'')+recordDestination(id);
    return '<div class="ar-tree-node'+(active?' is-current':'')+'" style="--depth:'+Math.min(depth,12)+'"'+attr+drag+'>'+fold+
      '<button type="button" class="ar-tree-label"'+control+(disabled?' disabled':'')+(active?' aria-current="true"':'')+
      ' title="'+h(name)+'">'+uiIcon(isRoot?'archive':'folder')+'<span>'+h(name)+'</span></button></div>';
  };
  const html=[treeNode(null,'全部履历',0,true)],queue=[];
  const reverseName=(a,b)=>recordCollator.compare(b.name,a.name);
  const add=(parent,depth)=>{
    for(const entry of (entriesByFolder.get(parent)||[]).sort(reverseName))queue.push({kind:'entry',item:entry,depth});
    for(const folder of [...index.children.get(parent)].sort(reverseName))queue.push({kind:'folder',item:folder,depth});
  };
  add(null,picker?0:1);
  while(queue.length){
    const {kind,item,depth}=queue.pop();
    if(kind==='entry'){
      const active=selected?.kind==='entry'&&selected.id===item.id;
      html.push('<div class="ar-tree-node'+(active?' is-selected':'')+'" style="--depth:'+Math.min(depth,12)+'" draggable="true"'+recordReference('entry',item.id)+'>'+
        '<span class="ar-twisty-slot"></span><button type="button" class="ar-tree-label" data-record="preview" data-id="'+h(item.id)+'" aria-pressed="'+active+'" title="'+h(item.name)+'">'+
        uiIcon('file')+'<span>'+h(item.name)+'</span></button></div>');
      continue;
    }
    const hasChildren=index.children.get(item.id).length>0||entriesByFolder.has(item.id);
    html.push(treeNode(item.id,item.name,depth,hasChildren));
    if(expanded.has(item.id)&&!blocked(item.id)&&hasChildren)add(item.id,depth+1);
  }
  return html.join('');
}
function archiveRecordRows(){
  const a=teamArchive(),state=explorerState(),term=recordQuery.trim().toLocaleLowerCase(),maps=new Map(a.files.map(f=>[f.id,f.name]));
  const nodes=new Map(a.folders.map(f=>[f.id,f])),paths=new Map();
  const pathOf=id=>{
    if(!id)return '全部履历';
    if(!paths.has(id))paths.set(id,archivePath(id,nodes).map(v=>v.name).join(' / '));
    return paths.get(id);
  };
  const matches=parts=>parts.join(' ').toLocaleLowerCase().includes(term);
  const dirs=a.folders.filter(f=>term?matches([f.name,pathOf(f.parent)]):(f.parent??null)===recordFolder);
  const entries=a.entries.filter(r=>term?matches([r.name,r.date,r.body,pathOf(r.folder),...r.files.map(id=>maps.get(id))]):(r.folder??null)===recordFolder);
  if(state.selected&&!(state.selected.kind==='entry'?entries:dirs).some(row=>row.id===state.selected.id))state.selected=null;
  function row(item,kind){
    const folder=kind==='folder',selected=state.selected?.kind===kind&&state.selected?.id===item.id;
    const meta=folder?'文件夹':item.files.length?item.files.length+' 份附件':'履历';
    return '<div class="ar-row'+(selected?' is-selected':'')+'" draggable="true"'+recordReference(kind,item.id)+(folder?recordDestination(item.id):'')+'>'+
      '<button type="button" class="ar-row-name" data-ar-select aria-pressed="'+selected+'" title="'+h(item.name)+'">'+uiIcon(folder?'folder':'file')+
      '<span><strong>'+h(item.name)+'</strong>'+(term?'<small>'+h(pathOf(folder?item.parent:item.folder))+'</small>':'')+'</span></button>'+
      '<small class="ar-meta">'+h(meta)+'</small><small class="ar-date">'+h(folder?'':item.date||'')+'</small>'+
      '<button type="button" class="ar-more" data-ar-more title="更多操作" aria-label="'+h(item.name)+'的操作" aria-haspopup="menu">⋯</button></div>';
  }
  const byName=(a,b)=>recordCollator.compare(a.name,b.name);
  return dirs.sort(byName).map(f=>row(f,'folder')).join('')+entries.sort(byName).map(r=>row(r,'entry')).join('')||
    '<p class="ar-blank">'+(term?'没有匹配的目录或履历':'此目录为空')+'</p>';
}
function selectedArchiveEntry(){
  const selected=explorerState().selected;
  return selected?.kind==='entry'?findArchiveItem('entry',selected.id):null;
}
function recordPreviewContent(entry){
  const members=new Map(model.people.map(p=>[p.id,p.name])),files=new Map(teamArchive().files.map(f=>[f.id,f]));
  const names=(entry.members||[]).map(id=>members.get(id)).filter(Boolean);
  const material=file=>{
    const image=archiveImageTypes.split(',').includes(file.mime);
    const plain=/\.(?:txt|md)$/i.test(file.name)||['text/plain','text/markdown'].includes(file.mime);
    const label=uiIcon('file')+'<span>'+h(file.name)+'</span>';
    const display=image||plain?'<details class="ar-preview-file"><summary>'+label+'</summary>'+
      (image?mediaThumb(file.id,file.name,'ar-preview-image'):'<pre data-ar-text="'+h(file.id)+'"></pre>')+'</details>':
      '<span class="ar-preview-filename">'+label+'</span>';
    return '<li>'+display+archiveControls('download','下载',file.id)+'</li>';
  };
  return '<header class="ar-preview-tools"><span>'+uiIcon('file')+' 履历预览</span><button type="button" data-ar-close aria-label="关闭履历预览" title="关闭预览（Esc）">×</button></header>'+
    '<div class="ar-preview-scroll"><h3>'+h(entry.name)+'</h3>'+
    (entry.date?'<p class="ar-preview-date">'+uiIcon('calendar')+'<time>'+h(entry.date)+'</time></p>':'')+
    (names.length?'<p class="ar-preview-people">'+uiIcon('people')+'<span aria-label="关联成员">'+h(names.join('、'))+'</span></p>':'')+
    '<div class="ar-preview-body">'+(entry.body?h(entry.body):'<span>尚未填写正文</span>')+'</div>'+
    (entry.files.length?'<section class="ar-preview-files"><h4>原始材料 <small>'+entry.files.length+'</small></h4><ul>'+
      entry.files.map(id=>files.get(id)).filter(Boolean).map(material).join('')+'</ul></section>':'')+'</div>'+
    '<footer>'+archiveControls('edit','编辑履历',entry.id)+'</footer>';
}
function archiveRecordView(){
  const state=explorerState(),index=recordIndex();
  if(recordFolder&&!index.nodes.has(recordFolder))selectRecordFolder(null);
  const path=index.path(recordFolder);
  const crumbs=[{id:null,name:'全部履历'},...path].map(f=>recordAction(h(f.name),'open-folder',f.id,recordDestination(f.id))).join('<span>›</span>');
  const rows=archiveRecordRows(),entry=selectedArchiveEntry();
  return '<section class="ar-records"><header class="ar-section-head"><h2>团队履历</h2><div class="ar-actions">'+archiveControls('folder-new',uiIcon('folder')+' 新建目录')+
    archiveControls('new',uiIcon('add')+' 添加履历','','primary')+'</div></header><div class="ar-explorer">'+
    '<nav class="ar-tree" aria-label="履历目录树">'+folderTree(index,state.expanded,recordFolder)+'</nav>'+
    '<section class="ar-files-pane"><header class="ar-location"><nav class="ar-path" aria-label="当前位置">'+crumbs+'</nav>'+
    '<input id="ar-search" type="search" aria-label="搜索全部目录、履历和附件" placeholder="搜索履历或附件" value="'+h(recordQuery)+'"></header>'+
    '<div class="ar-col-head" aria-hidden="true"><span>名称</span><span>类型 / 附件</span><span>日期</span><span></span></div>'+
    '<div id="ar-rows" aria-label="履历列表"'+recordDestination(recordFolder)+'>'+rows+'</div></section>'+
    '<aside class="ar-preview" aria-label="履历预览"'+(entry?' data-entry="'+h(entry.id)+'"':' hidden')+'>'+(entry?recordPreviewContent(entry):'')+'</aside>'+
    '<div id="ar-context" popover="auto" role="menu" aria-label="履历操作"></div></div></section>';
}
function highlightArchiveItem(kind,id){
  markArchiveSelection(kind,id);
  for(const el of board.querySelectorAll('.ar-row,.ar-tree-node[data-ar-kind=entry]')){
    const selected=el.dataset.arKind===kind&&el.dataset.arId===id;
    el.classList.toggle('is-selected',selected);el.querySelector('[data-ar-select],.ar-tree-label').setAttribute('aria-pressed',selected);
  }
  const pane=board.querySelector('.ar-preview'),entry=selectedArchiveEntry();
  if(!pane||pane.dataset.entry===(entry?.id||'')||(!entry&&pane.hidden))return;
  pane.hidden=!entry;pane.dataset.entry=entry?.id||'';
  pane.innerHTML=entry?recordPreviewContent(entry):'';
  if(entry?.files.length)hydrateArchiveMedia();
}
function revealArchiveEntry(id,tree){
  const entry=findArchiveItem('entry',id);
  if(!entry)return;
  const folder=entry.folder??null,treeScroll=tree?.scrollTop??0;
  if(tree&&recordFolder===folder&&!recordQuery){
    highlightArchiveItem('entry',id);
  }else{
    selectRecordFolder(folder);markArchiveSelection('entry',id);openTeamArchive('records');
    if(tree)board.querySelector('.ar-tree').scrollTop=treeScroll;
  }
  const row=board.querySelector('.ar-row.is-selected [data-ar-select]');
  row?.scrollIntoView({block:'nearest',container:'nearest'});
  const control=tree?board.querySelector('.ar-tree-node.is-selected .ar-tree-label'):row;
  control?.focus({preventScroll:true});
}
function archiveOpen(kind,id){
  if(kind==='folder'||kind==='root')openRecordFolder(id||null);
  else if(kind==='entry')highlightArchiveItem(kind,id);
}
function openRecordFolder(id,tree){
  const scroll=tree?.scrollTop??0;
  selectRecordFolder(id);openTeamArchive('records');
  if(tree){
    const nav=board.querySelector('.ar-tree');
    nav.scrollTop=scroll;
    nav.querySelector('.is-current .ar-tree-label')?.focus({preventScroll:true});
  }
}
function showRecordMenu(kind,id,x,y){
  const menu=board.querySelector('#ar-context');
  if(!menu)return;
  const item=kind==='entry'||kind==='folder',container=kind==='folder'||kind==='root'||kind==='blank';
  const action=(cmd,label,style='')=>'<button type="button" role="menuitem" data-ar-command="'+cmd+'" class="'+style+'">'+label+'</button>';
  const groups=[];
  if(item)groups.push((kind==='entry'?action('edit','编辑履历'):action('open','打开目录'))+action('rename','重命名')+action('move','移动到…'));
  if(container)groups.push(action('mkdir','新建目录')+action('create','添加履历'));
  if(item)groups.push(action('delete','删除','danger'));
  menu.dataset.arKind=kind;menu.dataset.arId=id||'';
  menu.innerHTML=groups.join('<hr>');if(!menu.matches(':popover-open'))menu.showPopover();
  const box=menu.getBoundingClientRect();
  menu.style.left=Math.max(4,Math.min(x,innerWidth-box.width-5))+'px';
  menu.style.top=Math.max(4,Math.min(y,innerHeight-box.height-5))+'px';
  menu.querySelector('button').focus({preventScroll:true});
}
async function moveArchiveItem(kind,id,to,scope){
  if(!archiveScopeMatches(scope)||scope.revision!==session.revision)throw Error('档案已变化，请重新选择。');
  const next=structuredClone(teamArchive()),item=findArchiveItem(kind,id,next);
  if(!item||(to&&!next.folders.some(f=>f.id===to)))throw Error('目录或履历已被移除。');
  const folder=kind==='folder',field=folder?'parent':'folder';
  if((item[field]??null)===to)return;
  if(folder&&archivePath(to).some(f=>f.id===id))throw Error('不能将目录移到自身或其子目录。');
  item[field]=to;
  await commitTeamArchive(next,[],scope);
  for(const f of archivePath(to))explorerState().expanded.add(f.id);
  render();notify('「'+item.name+'」已移到「'+(archivePath(to).at(-1)?.name||'全部履历')+'」');
}
function recordChangeDialog(kind,id,moving){
  const item=findArchiveItem(kind,id);
  if(!item)return;
  const scope=identity(),index=recordIndex(),folder=kind==='folder',origin=(folder?item.parent:item.folder)||null;
  const blocked=new Set(folder?[id,...index.descendants(id).map(f=>f.id)]:[]);
  const expanded=new Set(index.path(origin).map(f=>f.id));
  let target=origin;
  dialog.innerHTML='<form id="ar-organize"><h2>'+(moving?'移动到':'重命名')+'</h2>'+
    (moving?'<p class="ar-move-source">'+h(item.name)+'</p><div class="ar-move-tree"></div>':field('名称','<input name="name" maxlength="255" required value="'+h(item.name)+'">'))+
    '<footer>'+button('cancel','取消')+'<button type="submit" class="primary">'+(moving?'移动':'保存')+'</button></footer></form>';
  const form=dialog.querySelector('form'),ok=form.querySelector('[type=submit]');
  const paint=()=>{
    form.querySelector('.ar-move-tree').innerHTML=folderTree(index,expanded,target,true,blocked);
    ok.disabled=target===origin;
  };
  if(moving){
    paint();
    form.onclick=e=>{
      const toggle=e.target.closest('[data-ar-fold]'),pick=e.target.closest('[data-ar-pick]');
      if(toggle){const key=toggle.dataset.arFold;if(expanded.has(key))expanded.delete(key);else expanded.add(key);paint();form.querySelector('[data-ar-fold="'+key+'"]')?.focus()}
      if(pick){target=pick.dataset.arPick||null;paint();form.querySelector('[data-ar-pick="'+(target||'')+'"]')?.focus()}
    };
  }
  dialog.showModal();
  if(!moving){form.elements.name.focus();form.elements.name.select()}
  form.onsubmit=async e=>{
    e.preventDefault();if(ok.disabled)return;ok.disabled=true;
    try{
      if(moving)await moveArchiveItem(kind,id,target,scope);
      else{
        const name=form.elements.name.value.trim();
        if(!name){form.elements.name.focus();return}
        const next=structuredClone(teamArchive()),selected=findArchiveItem(kind,id,next);
        if(!selected)throw Error('该项目已移除。');
        selected.name=name;await commitTeamArchive(next,[],scope);render();notify('已重命名');
      }
      if(form.isConnected)dialog.close();
    }catch(error){fail(error.message)}finally{ok.disabled=false}
  };
}
async function deleteArchiveItem(kind,id){
  const scope=identity(),a=teamArchive(),item=findArchiveItem(kind,id,a);
  if(!item)return;
  const folder=kind==='folder',deleted=new Set(folder?[id,...recordIndex().descendants(id).map(v=>v.id)]:[]);
  const count=folder?a.entries.filter(r=>deleted.has(r.folder)).length:1;
  const message=folder?'删除目录「'+item.name+'」？其中 '+(deleted.size-1)+' 个子目录、'+count+' 条履历将一并删除。':'删除履历「'+item.name+'」？';
  if(!confirm(message+' 仅由这些履历引用的附件也将删除。'))return;
  const next=structuredClone(a);
  next.folders=next.folders.filter(f=>!deleted.has(f.id));
  next.entries=folder?next.entries.filter(r=>!deleted.has(r.folder)):next.entries.filter(r=>r.id!==id);
  await commitTeamArchive(next,[],scope);
  if(deleted.has(recordFolder))selectRecordFolder(item.parent||null);
  markArchiveSelection(null,null);if(dialog.open)dialog.close();render();notify('已删除');
}
function dispatchRecordCommand(cmd,kind,id){
  if(cmd==='open')return archiveOpen(kind,id);
  if(cmd==='edit'&&kind==='entry')return archiveEdit('entry',id);
  if(cmd==='move'||cmd==='rename')return recordChangeDialog(kind,id,cmd==='move');
  if(cmd==='delete')return deleteArchiveItem(kind,id).catch(e=>fail(e.message));
  if(cmd==='mkdir'||cmd==='create')archiveEdit(cmd==='mkdir'?'folder':'entry',null,kind==='blank'?recordFolder:id||null);
}
function showRecordMenuFor(el,x,y){
  const {arKind:kind,arId:id}=el?.dataset||{};
  const tree=el?.closest('.ar-tree');
  if(tree&&kind==='entry')revealArchiveEntry(id,tree);
  else if(kind&&kind!=='root')highlightArchiveItem(kind,id);
  showRecordMenu(kind||'blank',id,x,y);
}
function closeRecordPreview(){
  const selected=board.querySelector('.ar-row.is-selected [data-ar-select]');
  highlightArchiveItem(null,null);selected?.focus({preventScroll:true});
}
document.addEventListener('toggle',async e=>{
  const detail=e.target;
  if(!detail.matches?.('.ar-preview-file[open]'))return;
  const text=detail.querySelector('[data-ar-text]');
  if(!text||text.childNodes.length)return;
  text.textContent='正在读取…';
  try{
    const bytes=await archiveRead(text.dataset.arText),limit=65536;
    text.textContent=new TextDecoder().decode(bytes.subarray(0,limit),{stream:bytes.length>limit})+
      (bytes.length>limit?'\n…（完整内容可下载查看）':'')||'此文件为空';
  }catch(error){text.textContent=error.message}
},true);
document.addEventListener('contextmenu',e=>{
  if(!e.target.closest('.ar-tree,#ar-rows'))return;
  e.preventDefault();showRecordMenuFor(e.target.closest('[data-ar-kind]'),e.clientX,e.clientY);
});
document.addEventListener('click',e=>{
  const target=e.target,menu=target.closest('#ar-context');
  if(menu){
    const cmd=target.closest('[data-ar-command]')?.dataset.arCommand;
    if(cmd){menu.hidePopover();dispatchRecordCommand(cmd,menu.dataset.arKind,menu.dataset.arId)}
    return;
  }
  if(!target.closest('.ar-explorer'))return;
  if(target.closest('[data-ar-close]')){closeRecordPreview();return}
  const row=target.closest('.ar-row'),toggle=target.closest('[data-ar-fold]');
  if(toggle){
    const id=toggle.dataset.arFold,expanded=explorerState().expanded;
    if(expanded.has(id))expanded.delete(id);else expanded.add(id);
    const nav=toggle.closest('nav');nav.innerHTML=folderTree(recordIndex(),expanded,recordFolder);
    nav.querySelector('[data-ar-fold="'+id+'"]')?.focus({preventScroll:true});return;
  }
  if(!row)return;
  highlightArchiveItem(row.dataset.arKind,row.dataset.arId);
  if(target.closest('[data-ar-more]')){const box=target.closest('button').getBoundingClientRect();showRecordMenuFor(row,box.left,box.bottom)}
});
document.addEventListener('dblclick',e=>{
  const row=e.target.closest('.ar-row');
  if(row&&!e.target.closest('[data-ar-more]'))archiveOpen(row.dataset.arKind,row.dataset.arId);
});
document.addEventListener('input',e=>{
  if(e.target.id!=='ar-search')return;
  recordQuery=e.target.value;highlightArchiveItem(null,null);board.querySelector('#ar-rows').innerHTML=archiveRecordRows();
});
document.addEventListener('keydown',e=>{
  if(e.isComposing||!e.target.closest?.('.ar-explorer')||dialog.open)return;
  const menu=e.target.closest('#ar-context');
  if(menu){
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      const items=[...menu.querySelectorAll('button')],i=items.indexOf(e.target);
      items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();e.preventDefault();
    }
    return;
  }
  if(e.target.matches('input,textarea'))return;
  if(e.key==='Escape'&&board.querySelector('.ar-preview:not([hidden])')){
    closeRecordPreview();e.preventDefault();e.stopPropagation();return;
  }
  const row=e.target.closest('[data-ar-kind]');if(!row)return;
  const {arKind:kind,arId:id}=row.dataset;
  if(e.target.matches('.ar-tree-label')&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
    const next=e.key==='ArrowDown'?row.nextElementSibling:row.previousElementSibling;
    next?.querySelector('.ar-tree-label')?.focus();
  }else if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){const b=row.getBoundingClientRect();showRecordMenuFor(row,b.left+16,b.bottom)}
  else if(e.key==='F2'&&id)recordChangeDialog(kind,id,false);
  else if(e.key==='Delete'&&id)dispatchRecordCommand('delete',kind,id);
  else if(e.key==='Enter'&&e.target.matches('[data-ar-select]'))archiveOpen(kind,id);
  else if((e.key==='ArrowDown'||e.key==='ArrowUp')&&row.matches('.ar-row')){
    const next=e.key==='ArrowDown'?row.nextElementSibling:row.previousElementSibling;
    if(next?.matches('.ar-row')){highlightArchiveItem(next.dataset.arKind,next.dataset.arId);next.querySelector('[data-ar-select]').focus()}
  }else return;
  e.preventDefault();e.stopPropagation();
});
const archiveDragType='application/x-boss-archive-record';
function dropDestination(e){
  const target=e.target.closest('[data-ar-dest]');
  if(!recordDrag||!target||!archiveScopeMatches(recordDrag.scope)||recordDrag.scope.revision!==session.revision||
      !e.dataTransfer.types.includes(archiveDragType)||e.target.closest('.ar-row[data-ar-kind=entry]'))return null;
  const id=target.dataset.arDest||null;
  if(recordDrag.origin===id||recordDrag.blocked.has(id))return null;
  return target;
}
function clearArchiveDrop(){board.querySelector('.ar-drag-target')?.classList.remove('ar-drag-target')}
document.addEventListener('dragstart',e=>{
  const row=e.target.closest('.ar-explorer [draggable=true]');
  if(!row)return;
  const {arKind:kind,arId:id}=row.dataset,item=findArchiveItem(kind,id);
  if(!item)return;
  const folder=kind==='folder';
  recordDrag={kind,id,scope:identity(),origin:(folder?item.parent:item.folder)??null,blocked:new Set(folder?[id,...recordIndex().descendants(id).map(f=>f.id)]:[])};
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData(archiveDragType,id);
});
document.addEventListener('dragover',e=>{
  if(!recordDrag)return;
  const target=dropDestination(e);clearArchiveDrop();
  if(target){e.preventDefault();e.dataTransfer.dropEffect='move';target.classList.add('ar-drag-target')}
});
document.addEventListener('dragleave',e=>{
  const target=e.target.closest?.('.ar-drag-target');if(target&&!target.contains(e.relatedTarget))clearArchiveDrop();
});
document.addEventListener('drop',async e=>{
  if(!recordDrag)return;
  const target=dropDestination(e),drag=recordDrag;
  recordDrag=null;clearArchiveDrop();if(!target)return;
  e.preventDefault();
  try{await moveArchiveItem(drag.kind,drag.id,target.dataset.arDest||null,drag.scope)}catch(error){fail(error.message)}
});
document.addEventListener('dragend',()=>{recordDrag=null;clearArchiveDrop()});
