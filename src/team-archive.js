'use strict';

function teamArchive(){
  return model?.archive??{avatar:null,intros:[],defaultIntro:null,albums:[],photos:[],walls:[],homeWall:null,folders:[],entries:[],files:[]};
}
function archiveScopeMatches(scope){
  return scope.token===session.token&&scope.active===session.active;
}
async function archiveUpload(file){
  if(!file||file.size>64*1024*1024)throw Error('每份原始材料最大为 64 MiB。');
  const id=uid();
  return {meta:{id,name:file.name,mime:file.type||'application/octet-stream',size:file.size},upload:{id,bytes:new Uint8Array(await file.arrayBuffer())}};
}
async function commitTeamArchive(archive,uploads=[],scope=identity()){
  if(!archiveScopeMatches(scope)||scope.revision!==session.revision)throw Error('档案已变动，请重新打开后再保存。');
  const result=await window.leader.archive('save',{...scope,archive,uploads});
  if(!archiveScopeMatches(scope))throw Error('已切换团队。');
  if(!result.ok)throw Error(result.error);
  // A different action may already have refreshed the model while IPC was pending.
  if(session.revision<=result.value.revision){
    model.archive=result.value.archive;session.revision=result.value.revision;
  }
}
async function archiveRead(id,scope=identity()){
  const result=await window.leader.archive('read',{...scope,id});
  if(!archiveScopeMatches(scope))throw Error('已切换团队。');
  if(!result.ok)throw Error(result.error);
  return result.value;
}
async function archiveDownload(id){
  const result=await window.leader.archive('download',{...identity(),id});
  if(!result.ok)throw Error(result.error);
  return result.value;
}

const archiveTabs={home:'档案首页',profile:'团队名片',records:'团队履历',gallery:'相册与照片墙'};
let archiveTab='home',recordFolder=null,recordQuery='';
function openTeamArchive(tab='home'){
  if(!Object.hasOwn(archiveTabs,tab))return;
  archiveTab=tab;view='team-archive';render();
}
function archivePath(id,lookup=new Map(teamArchive().folders.map(f=>[f.id,f]))){
  const path=[];
  for(let folder=lookup.get(id);folder;folder=lookup.get(folder.parent))path.push(folder);
  return path.reverse();
}
function archiveControls(act,text,id='',style=''){
  return '<button type="button" data-record="'+act+'" data-id="'+h(id)+'" class="'+style+'">'+text+'</button>';
}
function recordTile(row,path=''){
  return archiveControls('edit','<span class="ar-symbol">'+uiIcon('file')+'</span><span class="ar-tile-copy"><strong>'+h(row.name)+'</strong><small>'+h([row.date,path,row.files.length?row.files.length+' 份附件':''].filter(Boolean).join(' · ')||'履历条目')+'</small></span>'+uiIcon('chevron'),row.id,'ar-tile');
}
function archiveRecordRows(){
  const a=teamArchive(),query=recordQuery.trim().toLocaleLowerCase();
  const files=new Map(a.files.map(f=>[f.id,f.name]));
  const dirs=query?[]:a.folders.filter(f=>f.parent===recordFolder);
  const folders=new Map(a.folders.map(f=>[f.id,f])),paths=new Map();
  function folderPath(id){
    if(!query||!id)return '';
    if(!paths.has(id))paths.set(id,archivePath(id,folders).map(f=>f.name).join(' / '));
    return paths.get(id);
  }
  const rows=a.entries.filter(r=>query?[r.name,r.date,r.body,folderPath(r.folder),...r.files.map(id=>files.get(id))].join(' ').toLocaleLowerCase().includes(query):r.folder===recordFolder);
  return dirs.map(f=>archiveControls('open-folder','<span class="ar-symbol folder">'+uiIcon('folder')+'</span><span class="ar-tile-copy"><strong>'+h(f.name)+'</strong><small>目录</small></span>'+uiIcon('chevron'),f.id,'ar-tile')).join('')+
    rows.map(r=>recordTile(r,folderPath(r.folder))).join('')||'<p class="ar-empty">'+(query?'没有找到匹配的履历。':'当前目录还没有材料。可新建下级目录，或添加第一条团队履历。')+'</p>';
}
function archiveRecordView(){
  const path=archivePath(recordFolder);
  return '<section class="ar-records"><header class="ar-section-head"><div><h2>履历资料库</h2><nav class="ar-path" aria-label="履历目录">'+
    [archiveControls('open-folder','全部履历'),...path.map(f=>archiveControls('open-folder',h(f.name),f.id))].join(' <span>›</span> ')+
    '</nav></div><div class="ar-actions">'+(recordFolder?archiveControls('folder-edit','编辑目录',recordFolder):'')+archiveControls('folder-new','＋ 子目录')+archiveControls('new','＋ 履历','','primary')+
    '</div></header><input id="ar-search" type="search" aria-label="搜索全部团队履历" placeholder="搜索全部履历、目录路径或附件名" value="'+h(recordQuery)+'"><div id="ar-rows" class="ar-list">'+archiveRecordRows()+'</div></section>';
}
function archiveShell(){
  const rows=teamArchive().entries.filter(r=>r.featured);
  const section=archiveTab==='profile'?archiveProfileView():archiveTab==='gallery'?archiveGalleryView():archiveTab==='records'?archiveRecordView():
    archiveHomeMedia()+'<section class="ar-featured"><header class="ar-section-head"><h2>精选履历</h2>'+button('archive-tab','全部履历 ›','records')+'</header><div class="ar-list">'+
    (rows.map(r=>recordTile(r,archivePath(r.folder).map(f=>f.name).join(' / '))).join('')||'<p class="ar-empty">在履历中勾选「首页展示」，即可在这里陈列团队成果。</p>')+'</div></section>';
  return pageHeading('团队档案馆',teamName(),button('archive-assistant',uiIcon('sparkle')+' 档案智能体','','canvas-agent-entry'))+
    '<nav class="ar-tabs" aria-label="档案分区">'+Object.entries(archiveTabs).map(([key,name])=>'<button type="button" data-act="archive-tab" data-id="'+key+'" '+(key===archiveTab?'aria-current="page"':'')+'>'+name+'</button>').join('')+'</nav><div class="ar-body">'+section+'</div>';
}

function archiveFolderOptions(selected,excluded){
  const a=teamArchive(),index=new DirectoryIndex(a.folders.map(f=>({...f,directory:f.parent})));
  const descendants=excluded?new Set([excluded,...index.descendants(excluded).map(f=>f.id)]):new Set();
  return options([['','全部履历'],...index.descendants(null).filter(f=>!descendants.has(f.id)).map(f=>[f.id,index.path(f.id).map(p=>p.name).join(' / ')])],selected||'');
}
function archiveEdit(kind,id){
  const folder=kind==='folder',a=teamArchive(),item=(folder?a.folders:a.entries).find(r=>r.id===id);
  const input=(name,value,max,required='')=>'<input name="'+name+'" maxlength="'+max+'" value="'+h(value)+'" '+required+'>';
  const attachments=(item?.files||[]).map(id=>a.files.find(f=>f.id===id)).filter(Boolean);
  const members=new Set(item?.members||[]);
  const personFields=model.people.map(p=>'<label><input type="checkbox" name="member" value="'+h(p.id)+'" '+(members.has(p.id)?'checked':'')+'>'+h(p.name)+'</label>').join('');
  const where=item?(folder?item.parent:item.folder):recordFolder;
  const body=field('名称',input('name',item?.name,80,'required autofocus'))+
    field('所属目录','<select name="parent">'+archiveFolderOptions(where,folder?id:null)+'</select>')+
    (folder?'':field('日期（选填）','<input type="date" name="date" value="'+h(item?.date)+'">')+field('履历正文','<textarea name="body" rows="6">'+h(item?.body)+'</textarea>')+
    (personFields?'<details class="ar-members"><summary>关联成员</summary><div>'+personFields+'</div></details>':'')+
    '<fieldset class="ar-files"><legend>原始材料</legend>'+attachments.map(f=>'<div>'+archiveControls('download',h(f.name),f.id)+'<label><input type="checkbox" name="detach" value="'+h(f.id)+'">移除</label></div>').join('')+
    '<input type="file" name="files" multiple aria-label="添加原始材料"></fieldset><label class="ar-check"><input name="featured" type="checkbox" '+(item?.featured?'checked':'')+'>在档案首页展示</label>');
  dialog.innerHTML='<form id="ar-editor"><h2>'+(item?'编辑':'新建')+(folder?'履历目录':'团队履历')+'</h2>'+body+'<footer>'+(item?archiveControls('remove','删除',id,'danger'):'')+
    button('cancel','取消')+'<button class="primary">保存</button></footer></form>';
  if(!dialog.open)dialog.showModal();
  const form=dialog.querySelector('form'),scope=identity();
  form.onsubmit=async event=>{
    event.preventDefault();if(form.dataset.busy)return;
    const values=new FormData(form),parent=values.get('parent')||null,name=values.get('name').trim();
    if(!name){form.elements.name.focus();return}
    const next=structuredClone(teamArchive()),list=folder?next.folders:next.entries,uploads=[];
    const row=item?list.find(r=>r.id===id):{id:uid()};
    form.dataset.busy='1';form.querySelector('footer').inert=true;
    try{
      Object.assign(row,{name});
      if(folder)row.parent=parent;
      else{
        const selected=[...form.elements.files.files];
        if(selected.reduce((total,f)=>total+f.size,0)>128*1024*1024)throw Error('单次上传总量最大为 128 MiB。');
        const additions=await Promise.all(selected.map(archiveUpload));
        const removed=new Set(values.getAll('detach'));
        Object.assign(row,{date:values.get('date'),folder:parent,body:values.get('body').trim(),members:values.getAll('member'),featured:values.has('featured'),
          files:[...(item?.files||[]).filter(id=>!removed.has(id)),...additions.map(x=>x.meta.id)]});
        next.files.push(...additions.map(x=>x.meta));uploads.push(...additions.map(x=>x.upload));
      }
      if(!item)list.push(row);
      if(!form.isConnected||!dialog.open)return;
      await commitTeamArchive(next,uploads,scope);
      if(form.isConnected){dialog.close();render();notify('已保存')}
    }catch(error){fail(error.message)}finally{delete form.dataset.busy;form.querySelector('footer').inert=false}
  };
}
async function removeArchiveRecord(id){
  const a=teamArchive(),folder=a.folders.find(f=>f.id===id),row=folder||a.entries.find(r=>r.id===id);
  if(!row)return;
  if(folder&&(a.folders.some(f=>f.parent===id)||a.entries.some(e=>e.folder===id))){notify('请先移动或删除目录中的内容。');return}
  if(!confirm('删除「'+row.name+'」'+(folder?'？':'及其独占附件？')))return;
  const next=structuredClone(a);
  if(folder)next.folders=next.folders.filter(f=>f.id!==id);else next.entries=next.entries.filter(e=>e.id!==id);
  await commitTeamArchive(next);
  if(folder&&recordFolder===id)recordFolder=folder.parent;
  dialog.close();render();notify('已删除');
}
document.addEventListener('click',async event=>{
  const el=event.target.closest('[data-record]');if(!el)return;
  const {record:action,id}=el.dataset;
  try{
    if(action==='open-folder'){recordFolder=id||null;recordQuery='';openTeamArchive('records')}
    if(action==='folder-edit'||action==='folder-new')archiveEdit('folder',id);
    if(action==='edit'||action==='new')archiveEdit('entry',id);
    if(action==='remove')await removeArchiveRecord(id);
    if(action==='download')await archiveDownload(id);
  }catch(error){fail(error.message)}
});
document.addEventListener('input',event=>{
  if(event.target.id==='ar-search'){recordQuery=event.target.value;document.getElementById('ar-rows').innerHTML=archiveRecordRows()}
});
