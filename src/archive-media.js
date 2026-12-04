'use strict';

let archiveMediaScope='', mediaAlbum=null, mediaWall=null, mediaMode='albums', mediaIntro=null;
let mediaEditor=null;
const archiveImageTypes='image/jpeg,image/png,image/webp,image/gif';
function mediaTeamKey(){return JSON.stringify([session.token,session.active])}
function mediaSelection(){
  if(archiveMediaScope!==mediaTeamKey()){
    archiveMediaScope=mediaTeamKey();mediaAlbum=null;mediaWall=null;mediaIntro=null;mediaMode='albums';
  }
}
function mediaAction(action,label,id='',style=''){
  return '<button type="button" data-media="'+action+'" data-key="'+h(id)+'" class="'+style+'">'+label+'</button>';
}
function mediaThumb(id,label='',style=''){
  return '<span class="am-thumb '+style+'" data-archive-thumb="'+h(id)+'" role="img" aria-label="'+h(label||'团队照片')+'"></span>';
}
function mediaAvatar(archive){
  return archive.avatar?mediaThumb(archive.avatar,'团队头像','am-avatar'):'<span class="am-avatar am-initial" aria-hidden="true">'+h(memberInitial(teamName()))+'</span>';
}
function archiveSidebarAvatar(){
  const id=model?.archive?.avatar;
  return id?mediaThumb(id,'团队头像','am-side-avatar'):'';
}

// Fetch only onscreen thumbnails. Keep the cache bound to the active data store and team.
const mediaThumbCache=new Map(), mediaThumbTasks=new Map();
let mediaThumbScope='',mediaThumbObserver=null;
async function loadMediaThumb(node){
  if(!node.isConnected)return;
  const id=node.dataset.archiveThumb,scope=identity(),key=mediaTeamKey(),cacheKey=key+':'+id;
  if(!mediaThumbCache.has(cacheKey)){
    if(!mediaThumbTasks.has(cacheKey))mediaThumbTasks.set(cacheKey,(async()=>{
      try{
        const response=await window.leader.archive('thumbnail',{...scope,id});
        if(!response.ok||key!==mediaTeamKey()||!/^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(response.value))return;
        mediaThumbCache.set(cacheKey,response.value);
        if(mediaThumbCache.size>96)mediaThumbCache.delete(mediaThumbCache.keys().next().value);
      }finally{mediaThumbTasks.delete(cacheKey)}
    })());
    await mediaThumbTasks.get(cacheKey);
  }
  if(!node.isConnected||key!==mediaTeamKey())return;
  const src=mediaThumbCache.get(cacheKey);
  if(src){const img=new Image();img.alt='';img.src=src;node.replaceChildren(img)}
}
function hydrateArchiveMedia(){
  if(mediaThumbScope!==mediaTeamKey()){mediaThumbCache.clear();mediaThumbScope=mediaTeamKey()}
  mediaThumbObserver?.disconnect();
  mediaThumbObserver=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      mediaThumbObserver.unobserve(entry.target);void loadMediaThumb(entry.target).catch(()=>{});
    }
  },{rootMargin:'180px'});
  for(const el of document.querySelectorAll('[data-archive-thumb]'))if(!el.firstElementChild)mediaThumbObserver.observe(el);
}
function mediaIntroText(archive){return archive.intros.find(x=>x.id===archive.defaultIntro)||archive.intros[0]}
function mediaWallPhotos(photos,wall){
  return wall.items.map(item=>({photo:photos.get(item.photo),caption:item.caption})).filter(i=>i.photo);
}
function mediaPhotoTiles(items,wall=false){
  if(!items.length)return '<p class="am-empty">'+(wall?'这面照片墙还没有照片。':'相册中还没有照片。')+'</p>';
  return '<div class="am-photo-grid">'+items.map(({photo,caption})=>'<figure>'+
    mediaAction('view-photo',mediaThumb(photo.file,photo.name),photo.id,'am-photo-open')+
    '<figcaption title="'+h(caption||photo.name)+'">'+h(caption||photo.name)+'</figcaption></figure>').join('')+'</div>';
}
function archiveHomeMedia(){
  mediaSelection();
  const a=teamArchive(),intro=mediaIntroText(a);
  const profile='<section class="am-hero"><div class="am-hero-inner">'+mediaAvatar(a)+'<div><h2>'+h(teamName())+'</h2>'+
    '<span>'+a.albums.length+' 本相册　·　'+a.entries.length+' 条团队履历</span></div></div>'+
    '<div class="am-home-intro">'+(intro?'<p>'+h(intro.text)+'</p>':'<p class="am-subtle">尚未填写团队简介。</p>')+
    '<button type="button" data-act="archive-tab" data-id="profile">编辑团队名片 '+uiIcon('chevron')+'</button></div></section>';
  const pinned=a.walls.find(w=>w.id===a.homeWall);
  const walls=pinned?[pinned,...a.walls.filter(w=>w!==pinned)]:a.walls;
  const photos=new Map(a.photos.map(p=>[p.id,p]));
  const action=walls.length?mediaAction('gallery-mode','管理照片墙','walls'):mediaAction('wall-edit','＋ 新建照片墙');
  const sections=walls.map(wall=>'<article class="am-wall-story" data-wall-id="'+h(wall.id)+'">'+
    '<header><h3>'+mediaAction('wall-open',h(wall.name)+' '+uiIcon('chevron'),wall.id)+'</h3>'+
    '<small>'+wall.items.length+' 张照片'+(wall===pinned?' · 已置顶':'')+'</small></header>'+
    mediaPhotoTiles(mediaWallPhotos(photos,wall),true)+'</article>').join('');
  return profile+'<section class="am-home-wall"><header class="am-bar"><h2>照片墙</h2>'+action+'</header>'+
    (sections||'<p class="am-empty">还没有照片墙。创建后即可从各相册选取照片，在首页展示。</p>')+'</section>';
}
function archiveProfileView(){
  mediaSelection();
  const a=teamArchive(),intro=a.intros.find(x=>x.id===mediaIntro)||mediaIntroText(a);
  const tools='<div class="am-actions">'+mediaAction('avatar-upload',a.avatar?'更换头像':'上传头像','','primary')+
    (a.avatar?mediaAction('download-file','下载原图',a.avatar)+mediaAction('avatar-delete','移除头像','','am-danger'):'')+'</div>';
  const tabs=a.intros.map(x=>mediaAction('intro-open','<strong>'+h(x.name)+'</strong>'+(x.id===a.defaultIntro?'<small>首页</small>':''),x.id,'am-version'+(intro?.id===x.id?' selected':''))).join('');
  const body=intro?'<div class="am-intro-paper"><h3>'+h(intro.name)+'</h3><p>'+h(intro.text)+'</p><div class="am-actions">'+
    mediaAction('intro-edit','编辑',intro.id)+mediaAction('intro-export','下载文案',intro.id)+
    (intro.file?mediaAction('download-file','下载导入原件',intro.file):'')+(a.defaultIntro!==intro.id?mediaAction('intro-default','设为首页简介',intro.id):'')+
    mediaAction('intro-delete','删除',intro.id,'am-danger')+'</div></div>':'<p class="am-empty">创建第一份介绍文案，可以直接撰写，也可以从现有文件导入。</p>';
  return '<div class="am-page"><section class="am-profile-head">'+mediaAvatar(a)+'<div><h2>'+h(teamName())+'</h2><p>团队头像</p></div>'+tools+'</section>'+
    '<section class="am-panel"><header class="am-bar"><h2>团队介绍</h2><div class="am-actions">'+mediaAction('intro-import','导入文件')+
    mediaAction('intro-edit','＋ 新建文案','','primary')+'</div></header><div class="'+(intro?'am-intro-layout':'')+'">'+
    (intro?'<nav class="am-versions" aria-label="介绍文案">'+tabs+'</nav>':'')+body+'</div></section></div>';
}
function archiveGalleryView(){
  mediaSelection();const a=teamArchive(),album=a.albums.find(x=>x.id===mediaAlbum),wall=a.walls.find(x=>x.id===mediaWall);
  const isWall=mediaMode==='walls',active=isWall?wall:album;
  const photosById=isWall?new Map(a.photos.map(p=>[p.id,p])):null;
  const switcher='<div class="am-switch" aria-label="照片展示方式">'+['albums','walls'].map(k=>mediaAction('gallery-mode',
    (k==='albums'?'相册':'照片墙')+' <b>'+(k==='albums'?a.albums.length:a.walls.length)+'</b>',k,k===mediaMode?'selected':'')).join('')+'</div>';
  let content;
  if(active){
    const items=isWall?mediaWallPhotos(photosById,active):a.photos.filter(p=>p.album===active.id).map(photo=>({photo}));
    const tools=isWall?mediaAction('wall-edit','编排照片墙',active.id,'primary')+mediaAction('wall-home',a.homeWall===active.id?'取消置顶':'在首页置顶',active.id):
      mediaAction('photos-upload','＋ 上传照片',active.id,'primary')+mediaAction('album-edit','修改名称',active.id);
    content='<section class="am-panel"><div class="am-back">'+mediaAction('gallery-all','← '+(isWall?'全部照片墙':'全部相册'))+'</div>'+
      '<header class="am-bar"><div><h2>'+h(active.name)+'</h2><small>'+items.length+' 张照片'+(isWall&&a.homeWall===active.id?' · 首页置顶':'')+'</small></div>'+
      '<div class="am-actions">'+tools+mediaAction(isWall?'wall-delete':'album-delete','删除'+(isWall?'照片墙':'相册'),active.id,'am-danger')+'</div></header>'+mediaPhotoTiles(items,isWall)+'</section>';
  }else{
    const cards=(isWall?a.walls:a.albums).map(collection=>{
      const photos=isWall?mediaWallPhotos(photosById,collection).map(i=>i.photo):a.photos.filter(p=>p.album===collection.id);
      const previews=photos.slice(0,isWall?3:1);
      return mediaAction(isWall?'wall-open':'album-open','<span class="am-cover '+(isWall?'wall':'')+'" data-count="'+previews.length+'">'+
        (previews.map(p=>mediaThumb(p.file,p.name)).join('')||'<span class="am-blank-cover">'+uiIcon(isWall?'teams':'folder')+'</span>')+
        '</span><span class="am-collection-label"><strong>'+h(collection.name)+'</strong><small>'+photos.length+' 张照片'+
        (isWall&&a.homeWall===collection.id?' · 首页置顶':'')+'</small></span>',collection.id,'am-collection');
    });
    content='<section class="am-panel"><header class="am-bar"><div><h2>'+(isWall?'照片墙':'团队相册')+'</h2><small>'+
      (isWall?'跨相册选片，按主题编排':'按活动或主题收藏原始照片')+'</small></div>'+mediaAction(isWall?'wall-edit':'album-edit',isWall?'＋ 新建照片墙':'＋ 新建相册','','primary')+'</header>'+
      (cards.length?'<div class="am-collections">'+cards.join('')+'</div>':'<p class="am-empty">'+(isWall?'还没有照片墙。创建后可从各相册选取照片。':'还没有相册。先创建一本相册，再上传照片。')+'</p>')+'</section>';
  }
  return '<div class="am-page">'+switcher+content+'</div>';
}

function chooseMediaFiles(accept,multiple=false){
  return new Promise(resolve=>{
    const input=document.createElement('input');input.type='file';input.accept=accept;input.multiple=multiple;
    input.oncancel=()=>resolve([]);input.onchange=()=>resolve([...input.files]);input.click();
  });
}
function ensureMediaScope(scope){
  if(session.token!==scope.token||session.active!==scope.active||session.revision!==scope.revision)throw Error('团队或档案内容已变更，请重新打开并操作。');
}
async function updateMedia(scope,change,uploads=[]){
  ensureMediaScope(scope);
  const next=structuredClone(teamArchive());change(next);
  await commitTeamArchive(next,uploads,scope);
}
function showMediaEditor(kind,id,title,body,submitLabel='保存'){
  mediaEditor={kind,id,scope:identity()};
  dialog.innerHTML='<form id="archive-media-form"><h2>'+h(title)+'</h2>'+body+'<p class="am-error" role="alert"></p><footer>'+
    mediaAction('dialog-close',submitLabel?'取消':'关闭')+(submitLabel?'<button class="primary" type="submit">'+submitLabel+'</button>':'')+'</footer></form>';
  if(!dialog.open)dialog.showModal();hydrateArchiveMedia();
}
const amNameInput=(name,value)=>field(name,'<input required maxlength="80" name="title" autocomplete="off" value="'+h(value)+'">');
function editMediaIntro(record,staged){
  showMediaEditor('intro',record?.id,record?.id?'编辑介绍文案':'新建介绍文案',amNameInput('版本名称',record?.name||'')+
    field('介绍文案','<textarea required name="body" rows="10">'+h(record?.text||'')+'</textarea>')+
    (staged?'<small>导入原件 · '+h(staged.meta.name)+'</small>':''));
  mediaEditor.staged=staged;
}
function wallArrangement(draft){
  const a=teamArchive(),photos=new Map(a.photos.map(p=>[p.id,p]));
  const items=draft.items.map((item,index)=>{
    const p=photos.get(item.photo);
    return '<div class="am-arrange-item" data-wall-photo="'+h(p.id)+'"><span class="am-drag" draggable="true" title="拖动调整顺序" aria-label="拖动调整顺序">⠿</span>'+
      mediaThumb(p.file,p.name)+'<div><strong>'+h(p.name)+'</strong><input data-caption="'+h(p.id)+'" maxlength="300" aria-label="图注：'+h(p.name)+'" placeholder="添加图注" value="'+h(item.caption)+'"></div>'+
      '<div class="am-order"><button type="button" data-media="wall-up" data-key="'+h(p.id)+'" title="向前移动" '+(index?'':'disabled')+'>↑</button>'+
      '<button type="button" data-media="wall-down" data-key="'+h(p.id)+'" title="向后移动" '+(index===draft.items.length-1?'disabled':'')+'>↓</button>'+
      mediaAction('wall-unpick','移除',p.id)+'</div></div>';
  }).join('');
  const selected=new Set(draft.items.map(i=>i.photo));
  const groups=new Map(a.albums.map(album=>[album.id,[]]));for(const p of a.photos)groups.get(p.album)?.push(p);
  const library=a.albums.filter(album=>groups.get(album.id).length).map(album=>{
    const pictures=groups.get(album.id).map(p=>'<label class="am-choice"><input type="checkbox" data-wall-pick="'+h(p.id)+'" '+
      (selected.has(p.id)?'checked':'')+'>'+mediaThumb(p.file,p.name)+'<span>'+h(p.name)+'</span></label>').join('');
    return '<details data-pick-album="'+h(album.id)+'" '+(draft.openAlbums.has(album.id)?'open':'')+'><summary>'+h(album.name)+' · '+groups.get(album.id).length+'</summary><div class="am-choices">'+pictures+'</div></details>';
  }).join('');
  return '<div class="am-wall-library"><h3>从相册选片</h3>'+(library||'<p class="am-empty">请先在相册中上传照片。</p>')+'</div>'+
    '<div class="am-wall-order"><h3>展示顺序 <small>'+draft.items.length+'</small></h3>'+
    (items||'<p class="am-empty">勾选照片后可拖动排序、填写图注。</p>')+'</div>';
}
function refreshWallArrangement(){
  const host=dialog.querySelector('.am-arrangement');if(!host)return;
  mediaEditor.openAlbums=new Set([...host.querySelectorAll('details[open]')].map(el=>el.dataset.pickAlbum));
  const scroll=[...host.children].map(el=>el.scrollTop);
  host.innerHTML=wallArrangement(mediaEditor);[...host.children].forEach((el,i)=>{el.scrollTop=scroll[i]||0});hydrateArchiveMedia();
}
function editMediaWall(wall){
  showMediaEditor('wall',wall?.id,wall?'编排照片墙':'新建照片墙',amNameInput('照片墙名称',wall?.name||'')+'<div class="am-arrangement"></div>');
  mediaEditor.items=structuredClone(wall?.items||[]);
  mediaEditor.openAlbums=new Set(teamArchive().albums.slice(0,1).map(album=>album.id));
  dialog.querySelector('.am-arrangement').innerHTML=wallArrangement(mediaEditor);hydrateArchiveMedia();
}
function moveWallPhoto(id,to){
  const items=mediaEditor.items,from=items.findIndex(item=>item.photo===id);
  if(from<0||to<0||to>=items.length||from===to)return;
  items.splice(to,0,...items.splice(from,1));refreshWallArrangement();
}
function openMediaPhoto(photo){
  const a=teamArchive();showMediaEditor('photo',photo.id,photo.name,
    '<div class="am-lightbox">'+mediaThumb(photo.file,photo.name)+'</div>'+
    amNameInput('照片名称',photo.name)+field('所属相册','<select name="album">'+options(a.albums.map(x=>[x.id,x.name]),photo.album)+'</select>')+
    '<div class="am-actions">'+mediaAction('download-file','下载原图',photo.file)+mediaAction('photo-delete','删除照片',photo.id,'am-danger')+'</div>');
}
async function importMediaPhotos(albumId){
  const scope=identity(),files=await chooseMediaFiles(archiveImageTypes,Boolean(albumId));if(!files.length)return;
  ensureMediaScope(scope);
  if(files.some(f=>!archiveImageTypes.split(',').includes(f.type)))throw Error('照片支持 JPG、PNG、WebP 和 GIF。');
  if(files.reduce((sum,f)=>sum+f.size,0)>128*1024**2||files.some(f=>f.size>64*1024**2))throw Error('单张图片最多 64 MB，每批最多 128 MB，请分批导入。');
  const uploads=[],photos=[],metadata=[];
  for(const file of files){
    const bitmap=await createImageBitmap(file).catch(()=>{throw Error('无法读取图片「'+file.name+'」。')});bitmap.close();
    const {meta,upload}=await archiveUpload(file);uploads.push(upload);metadata.push(meta);
    if(albumId)photos.push({id:uid(),album:albumId,file:meta.id,name:file.name.slice(0,80)});
  }
  await updateMedia(scope,a=>{
    a.files.push(...metadata);
    if(albumId)a.photos.push(...photos);else a.avatar=metadata[0].id;
  },uploads);render();
}
async function importMediaIntro(){
  const scope=identity(),[file]=await chooseMediaFiles('.docx,.xlsx,.txt,.md,.csv,.tsv');if(!file)return;
  const source=await MemberFiles.read(file),staged=await archiveUpload(file);
  ensureMediaScope(scope);
  editMediaIntro({name:file.name.replace(/\.[^.]+$/,'').slice(0,80)||'团队介绍',text:source.text},staged);
}
function mediaDeletePhotos(a,ids){
  a.photos=a.photos.filter(p=>!ids.has(p.id));
  for(const wall of a.walls)wall.items=wall.items.filter(item=>!ids.has(item.photo));
}
async function runMediaAction(action,id){
  const a=teamArchive(),scope=identity(),intro=a.intros.find(x=>x.id===id),album=a.albums.find(x=>x.id===id),
    wall=a.walls.find(x=>x.id===id),photo=a.photos.find(x=>x.id===id);
  switch(action){
    case 'dialog-close':dialog.close();return;
    case 'gallery-mode':mediaMode=id;mediaWall=null;mediaAlbum=null;openTeamArchive('gallery');return;
    case 'gallery-all':mediaAlbum=null;mediaWall=null;break;
    case 'album-open':mediaAlbum=id;mediaMode='albums';break;
    case 'wall-open':mediaWall=id;mediaMode='walls';openTeamArchive('gallery');return;
    case 'intro-open':mediaIntro=id;break;
    case 'album-edit':showMediaEditor('album',id,album?'修改相册名称':'新建相册',amNameInput('相册名称',album?.name||''));return;
    case 'wall-edit':editMediaWall(wall);return;
    case 'wall-up':case 'wall-down':{
      const index=mediaEditor.items.findIndex(i=>i.photo===id);moveWallPhoto(id,index+(action==='wall-up'?-1:1));return;
    }
    case 'wall-unpick':mediaEditor.items=mediaEditor.items.filter(i=>i.photo!==id);refreshWallArrangement();return;
    case 'wall-home':await updateMedia(scope,next=>{next.homeWall=next.homeWall===id?null:id});break;
    case 'avatar-upload':await importMediaPhotos(null);return;
    case 'photos-upload':await importMediaPhotos(id);return;
    case 'intro-import':await importMediaIntro();return;
    case 'intro-edit':editMediaIntro(intro);return;
    case 'intro-default':await updateMedia(scope,next=>{next.defaultIntro=id});break;
    case 'download-file':await archiveDownload(id);return;
    case 'intro-export':{
      const res=await window.leader.archive('downloadBytes',{...scope,name:intro.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_')+'.txt',bytes:new TextEncoder().encode(intro.text)});
      if(!res.ok)throw Error(res.error);return;
    }
    case 'view-photo':openMediaPhoto(photo);return;
    case 'intro-delete':
      if(!window.confirm('删除介绍文案「'+intro.name+'」及其导入原件？'))return;
      await updateMedia(scope,next=>{next.intros=next.intros.filter(x=>x.id!==id);if(next.defaultIntro===id)next.defaultIntro=next.intros[0]?.id||null});break;
    case 'avatar-delete':
      if(!window.confirm('移除当前团队头像？'))return;
      await updateMedia(scope,next=>{next.avatar=null});break;
    case 'wall-delete':
      if(!window.confirm('删除照片墙「'+wall.name+'」？相册中的原图将保留。'))return;
      await updateMedia(scope,next=>{next.walls=next.walls.filter(x=>x.id!==id);if(next.homeWall===id)next.homeWall=null});mediaWall=null;break;
    case 'album-delete':{
      const ids=new Set(a.photos.filter(p=>p.album===id).map(p=>p.id));
      if(!window.confirm('删除「'+album.name+'」及其中 '+ids.size+' 张原图？引用这些照片的墙也会同步移除展示。'))return;
      await updateMedia(scope,next=>{next.albums=next.albums.filter(x=>x.id!==id);mediaDeletePhotos(next,ids)});mediaAlbum=null;break;
    }
    case 'photo-delete':
      if(!window.confirm('删除「'+photo.name+'」的原图及照片墙中的展示？'))return;
      await updateMedia(scope,next=>mediaDeletePhotos(next,new Set([id])));dialog.close();break;
    default:return;
  }
  render();
}
document.addEventListener('click',event=>{
  const btn=event.target.closest('[data-media]');if(!btn)return;
  btn.disabled=true;
  void runMediaAction(btn.dataset.media,btn.dataset.key).catch(err=>fail(err.message)).finally(()=>{if(btn.isConnected)btn.disabled=false});
});
document.addEventListener('input',event=>{
  const input=event.target.closest('[data-caption]');
  if(input&&mediaEditor?.kind==='wall')mediaEditor.items.find(x=>x.photo===input.dataset.caption).caption=input.value;
});
document.addEventListener('change',event=>{
  const input=event.target.closest('[data-wall-pick]');if(!input||mediaEditor?.kind!=='wall')return;
  const id=input.dataset.wallPick;
  if(input.checked)mediaEditor.items.push({photo:id,caption:''});else mediaEditor.items=mediaEditor.items.filter(i=>i.photo!==id);
  refreshWallArrangement();
});
dialog.addEventListener('dragstart',event=>{
  const drag=event.target.closest('.am-drag');if(!drag||!event.dataTransfer)return;
  event.dataTransfer.setData('application/x-archive-wall-photo',drag.closest('[data-wall-photo]').dataset.wallPhoto);event.dataTransfer.effectAllowed='move';
});
dialog.addEventListener('dragover',event=>{
  if(event.target.closest('[data-wall-photo]')&&event.dataTransfer.types.includes('application/x-archive-wall-photo'))event.preventDefault();
});
dialog.addEventListener('drop',event=>{
  const row=event.target.closest('[data-wall-photo]'),id=event.dataTransfer?.getData('application/x-archive-wall-photo');
  if(!row||!id||mediaEditor?.kind!=='wall')return;
  event.preventDefault();moveWallPhoto(id,mediaEditor.items.findIndex(x=>x.photo===row.dataset.wallPhoto));
});
dialog.addEventListener('submit',async event=>{
  const form=event.target;if(form.id!=='archive-media-form')return;
  event.preventDefault();const draft=mediaEditor;if(form.dataset.busy)return;
  const input=form.elements.title,name=input.value.trim();if(!name){input.focus();return}
  form.dataset.busy='1';form.querySelector('[type="submit"]').disabled=true;
  const id=draft.id||uid(),values=new FormData(form);
  try{
    await updateMedia(draft.scope,next=>{
      if(draft.kind==='photo')Object.assign(next.photos.find(x=>x.id===id),{name,album:values.get('album')});
      if(draft.kind==='intro'){
        const data={id,name,text:values.get('body').trim()};if(!data.text)throw Error('请填写介绍文案。');
        if(draft.staged){data.file=draft.staged.meta.id;next.files.push(draft.staged.meta)}
        const current=next.intros.find(x=>x.id===id);
        if(current)Object.assign(current,data);else next.intros.push(data);
        next.defaultIntro??=id;
      }
      if(draft.kind==='album'){
        const current=next.albums.find(x=>x.id===id);
        if(current)current.name=name;else next.albums.push({id,name});
      }
      if(draft.kind==='wall'){
        const data={id,name,items:structuredClone(draft.items)},current=next.walls.find(x=>x.id===id);
        if(current)Object.assign(current,data);else next.walls.push(data);
      }
    },draft.staged?[draft.staged.upload]:[]);
    if(mediaEditor!==draft||session.token!==draft.scope.token||session.active!==draft.scope.active)return;
    if(draft.kind==='intro')mediaIntro=id;
    if(draft.kind==='wall')mediaWall=id;
    if(draft.kind==='album')mediaAlbum=id;
    dialog.close();render();
  }catch(err){if(form.isConnected)form.querySelector('.am-error').textContent=err.message}
  finally{delete form.dataset.busy;form.querySelector('[type="submit"]').disabled=false}
});
dialog.addEventListener('close',()=>{if(!dialog.open)mediaEditor=null});

