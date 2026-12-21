'use strict';

let archiveMediaScope='', mediaAlbum=null, mediaWall=null, mediaMode='albums', mediaIntro=null;
let mediaEditor=null,wallDraft=null,photoSelection=new Set(),photoAnchor=null,uploadStatus=null;
const archiveImageTypes='image/jpeg,image/png,image/webp,image/gif';
function mediaTeamKey(){return JSON.stringify([session.token,session.active])}
function mediaSelection(){
  if(archiveMediaScope!==mediaTeamKey()){
    archiveMediaScope=mediaTeamKey();mediaAlbum=null;mediaWall=null;mediaIntro=null;mediaMode='albums';
    wallDraft=null;photoSelection.clear();photoAnchor=null;uploadStatus=null;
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
  if(src){
    const img=new Image();img.alt='';
    const figure=node.closest('[data-wall-aspect="original"]');
    if(figure)img.onload=()=>{if(img.naturalHeight)figure.style.setProperty('--wall-ratio',img.naturalWidth/img.naturalHeight)};
    img.src=src;node.replaceChildren(img);
  }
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
const mediaAspects=[['original','原图'],['1:1','方形 1:1'],['4:3','横向 4:3'],['3:4','纵向 3:4'],['16:9','宽幅 16:9'],['9:16','长图 9:16']];
function mediaWallPhotos(photos,wall){
  return wall.items.map(item=>({...item,photo:photos.get(item.photo)})).filter(i=>i.photo);
}
function wallFrame(aspect){
  if(!mediaAspects.some(([value])=>value===aspect))aspect='original';
  const [x,y]=aspect.split(':').map(Number);
  return ' data-wall-aspect="'+aspect+'"'+(y?' style="--wall-ratio:'+x/y+'"':'');
}
function wallFigure({photo,caption},frame,editing=false){
  const selected=editing&&wallDraft.focus===photo.id;
  return '<figure data-wall-photo="'+h(photo.id)+'"'+frame+
    (editing?' draggable="true" class="'+(selected?'current':'')+'"':'')+'>'+
    '<button type="button" class="am-wall-image" data-media="'+(editing?'wall-focus':'view-photo')+'" data-key="'+h(photo.id)+'" aria-label="'+h(photo.name)+'"'+
    (editing?' aria-pressed="'+selected+'"':'')+'>'+mediaThumb(photo.file,photo.name)+'</button><figcaption>'+h(caption||photo.name)+'</figcaption></figure>';
}
function mediaPhotoTiles(items,wall=null){
  if(!items.length)return '<p class="am-empty">'+(wall?'这面照片墙还没有照片。':'把照片拖入上方上传区域，或点击上传。')+'</p>';
  if(wall){
    const frame=wallFrame(wall.aspect);
    return '<div class="am-wall-mosaic">'+items.map(item=>wallFigure(item,frame)).join('')+'</div>';
  }
  return '<div class="am-photo-grid">'+items.map(({photo})=>{
    const picked=photoSelection.has(photo.id),id=h(photo.id);
    return '<figure class="am-album-photo'+(picked?' picked':'')+'"><button class="am-photo-pick" type="button" data-media="pick-photo" data-key="'+id+'" aria-pressed="'+picked+'" aria-label="选择 '+h(photo.name)+'">'+
      mediaThumb(photo.file,photo.name)+'<span class="am-pick-indicator" aria-hidden="true">'+(picked?'✓':'')+'</span></button><figcaption>'+
      mediaAction('view-photo',h(photo.name),photo.id,'am-photo-title')+mediaAction('view-photo','查看',photo.id,'am-photo-view')+'</figcaption></figure>';
  }).join('')+'</div>';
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
    mediaPhotoTiles(mediaWallPhotos(photos,wall),wall)+'</article>').join('');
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
  mediaSelection();
  if(wallDraft)return wallStudio();
  const a=teamArchive(),album=a.albums.find(x=>x.id===mediaAlbum),wall=a.walls.find(x=>x.id===mediaWall);
  const isWall=mediaMode==='walls',active=isWall?wall:album;
  const photosById=isWall?new Map(a.photos.map(p=>[p.id,p])):null;
  const switcher='<div class="am-switch" aria-label="照片展示方式">'+['albums','walls'].map(k=>mediaAction('gallery-mode',
    (k==='albums'?'相册':'照片墙')+' <b>'+(k==='albums'?a.albums.length:a.walls.length)+'</b>',k,k===mediaMode?'selected':'')).join('')+'</div>';
  let content;
  if(active){
    const items=isWall?mediaWallPhotos(photosById,active):a.photos.filter(p=>p.album===active.id).map(photo=>({photo}));
    const tools=isWall?mediaAction('wall-edit','编排照片墙',active.id,'primary')+mediaAction('wall-home',a.homeWall===active.id?'取消置顶':'在首页置顶',active.id):
      mediaAction('album-edit','修改名称',active.id);
    content='<section class="am-panel"><div class="am-back">'+mediaAction('gallery-all','← '+(isWall?'全部照片墙':'全部相册'))+'</div>'+
      '<header class="am-bar"><div><h2>'+h(active.name)+'</h2><small>'+items.length+' 张照片'+(isWall&&a.homeWall===active.id?' · 首页置顶':'')+'</small></div>'+
      '<div class="am-actions">'+tools+mediaAction(isWall?'wall-delete':'album-delete','删除'+(isWall?'照片墙':'相册'),active.id,'am-danger')+'</div></header>'+(isWall?'':albumControls(active,items))+mediaPhotoTiles(items,isWall?active:null)+'</section>';
  }else{
    const cards=(isWall?a.walls:a.albums).map(collection=>{
      const photos=isWall?mediaWallPhotos(photosById,collection).map(i=>i.photo):a.photos.filter(p=>p.album===collection.id);
      const previews=photos.slice(0,isWall?3:1);
      const cover=previews.map(p=>isWall?'<span class="am-cover-frame"'+wallFrame(collection.aspect)+'>'+mediaThumb(p.file,p.name)+'</span>':mediaThumb(p.file,p.name)).join('');
      return mediaAction(isWall?'wall-open':'album-open','<span class="am-cover '+(isWall?'wall':'')+'" data-count="'+previews.length+'">'+
        (cover||'<span class="am-blank-cover">'+uiIcon(isWall?'teams':'folder')+'</span>')+
        '</span><span class="am-collection-label"><strong>'+h(collection.name)+'</strong><small>'+photos.length+' 张照片'+
        (isWall&&a.homeWall===collection.id?' · 首页置顶':'')+'</small></span>',collection.id,'am-collection');
    });
    content='<section class="am-panel"><header class="am-bar"><div><h2>'+(isWall?'照片墙':'团队相册')+'</h2><small>'+
      (isWall?'跨相册选片，按主题编排':'将图片拖到相册封面，即可导入该相册')+'</small></div>'+mediaAction(isWall?'wall-edit':'album-edit',isWall?'＋ 新建照片墙':'＋ 新建相册','','primary')+'</header>'+
      (cards.length?'<div class="am-collections">'+cards.join('')+'</div>':'<p class="am-empty">'+(isWall?'还没有照片墙。创建后可从各相册选取照片。':'还没有相册。先创建一本相册，再上传照片。')+'</p>')+'</section>';
  }
  return '<div class="am-page am-gallery">'+switcher+content+'</div>';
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
function albumControls(album,items){
  const ids=new Set(items.map(x=>x.photo.id));for(const id of photoSelection)if(!ids.has(id))photoSelection.delete(id);
  const count=photoSelection.size,walls=teamArchive().walls;
  const status=uploadStatus?.id===album.id?uploadStatus.text:'';
  return '<button type="button" class="am-upload-zone" data-media="photos-upload" data-album-drop="'+h(album.id)+'" data-key="'+h(album.id)+'"><span>＋ 上传照片</span><small>点击选择或拖入多张图片 · JPG / PNG / WebP / GIF</small></button>'+
    '<p class="am-upload-status" role="status">'+h(status)+'</p>'+(items.length?'<div class="am-selection"><div><strong>已选 '+count+' 张</strong>'+
    mediaAction('photos-all','全选')+(count?mediaAction('photos-clear','清空'):'')+'</div>'+
    (count?'<div><select id="am-add-to-wall" aria-label="目标照片墙"><option value="">新建照片墙</option>'+options(walls.map(w=>[w.id,w.name]),null)+'</select>'+mediaAction('wall-from-selection','编排所选照片','','primary')+'</div>':'<small>点击选片 · Shift 连选</small>')+'</div>':'');
}
function refreshGallery(){
  const body=board.querySelector('.ar-body');if(!body||archiveTab!=='gallery')return;
  const libraryScroll=body.querySelector('.am-library-grid')?.scrollTop||0,top=body.scrollTop;
  body.innerHTML=archiveGalleryView();body.scrollTop=top;
  const library=body.querySelector('.am-library-grid');if(library)library.scrollTop=libraryScroll;
  hydrateArchiveMedia();
}
function editMediaWall(wall,picked=[]){
  if(wallDraft&&wallDraft.id===(wall?.id||null)&&!picked.length){openTeamArchive('gallery');return}
  if(wallDraft?.saving)return;
  if(wallDraft&&wallDraftChanged(wallDraft)&&!window.confirm('放弃当前照片墙草稿，重新编排？'))return;
  const items=structuredClone(wall?.items||[]),exists=new Set(items.map(i=>i.photo));
  for(const photo of picked)if(!exists.has(photo))items.push({photo,caption:''});
  wallDraft={id:wall?.id||null,base:structuredClone(wall||null),name:wall?.name||'',aspect:wall?.aspect||'original',items,team:mediaTeamKey(),focus:picked[0]||items[0]?.photo||null,album:'',saving:false};
  openTeamArchive('gallery');
}
function wallStudio(){
  const a=teamArchive(),d=wallDraft,photos=new Map(a.photos.map(p=>[p.id,p])),selected=new Set(d.items.map(i=>i.photo));
  const missing=d.items.filter(i=>!photos.has(i.photo));
  const choices=a.photos.filter(p=>!d.album||p.album===d.album).map(p=>'<label class="am-library-choice"><input type="checkbox" data-wall-pick="'+h(p.id)+'" '+(selected.has(p.id)?'checked':'')+'>'+
    mediaThumb(p.file,p.name)+'<span>'+h(p.name)+'</span></label>').join('');
  const frame=wallFrame(d.aspect),tiles=mediaWallPhotos(photos,d).map(item=>wallFigure(item,frame,true)).join('');
  const index=d.items.findIndex(i=>i.photo===d.focus),item=d.items[index],active=photos.get(d.focus);
  const inspector=item&&active?'<section class="am-inspector"><strong>'+h(active.name)+'</strong>'+
    '<label class="am-caption">图注<input maxlength="300" data-caption="'+h(active.id)+'" value="'+h(item.caption)+'" placeholder="默认显示照片名称"></label>'+
    '<div class="am-actions"><button type="button" data-media="wall-up" data-key="'+h(active.id)+'" '+(index===0?'disabled':'')+'>前移</button>'+
    '<button type="button" data-media="wall-down" data-key="'+h(active.id)+'" '+(index===d.items.length-1?'disabled':'')+'>后移</button>'+mediaAction('wall-unpick','移出此墙',active.id,'am-danger')+'</div></section>':'';
  return '<div class="am-studio"><header class="am-studio-bar">'+mediaAction('wall-cancel','← 返回')+
    '<label class="am-wall-title">照片墙名称<input id="am-wall-name" maxlength="80" placeholder="为这面墙命名" value="'+h(d.name)+'"></label>'+
    '<label class="am-wall-format">整墙显示比例<select data-wall-ratio>'+options(mediaAspects,d.aspect)+'</select></label>'+mediaAction('wall-save','保存照片墙','','primary')+'</header>'+
    '<div class="am-studio-columns"><aside class="am-library"><h3>相册选片</h3><select data-wall-library aria-label="筛选相册"><option value="">全部相册</option>'+options(a.albums.map(x=>[x.id,x.name]),d.album)+'</select>'+
    '<div class="am-library-grid">'+(choices||'<p class="am-empty">该相册还没有照片。</p>')+'</div></aside>'+
    '<section class="am-preview"><header><div><h3>照片墙预览</h3><small>点击照片编辑图注，拖动调整顺序</small></div><strong>'+d.items.length+' 张</strong></header>'+inspector+
    (missing.length?'<p class="am-error">有 '+missing.length+' 张照片已从相册删除。'+mediaAction('wall-clean','移除失效引用')+'</p>':'')+
    (tiles?'<div class="am-wall-mosaic">'+tiles+'</div>':'<p class="am-empty">从相册勾选照片，即可在这里编排。</p>')+'</section></div></div>';
}
function wallDraftChanged(draft){
  return draft.name!==(draft.base?.name||'')||draft.aspect!==(draft.base?.aspect||'original')||JSON.stringify(draft.items)!==JSON.stringify(draft.base?.items||[]);
}
function unpickWallPhoto(id){
  const d=wallDraft,index=d.items.findIndex(i=>i.photo===id);
  if(index<0)return;
  d.items.splice(index,1);
  if(d.focus===id)d.focus=(d.items[index]||d.items[index-1])?.photo||null;
  refreshGallery();
}
function moveWallPhoto(id,to){
  const items=wallDraft.items,from=items.findIndex(item=>item.photo===id);
  if(from<0||to<0||to>=items.length||from===to)return;
  items.splice(to,0,...items.splice(from,1));wallDraft.focus=id;refreshGallery();
}
async function saveMediaWall(){
  const d=wallDraft;if(!d||d.saving)return;
  if(!d.name.trim()){const input=board.querySelector('#am-wall-name');input.focus();input.setCustomValidity('请填写照片墙名称');input.reportValidity();return}
  if(d.team!==mediaTeamKey())throw Error('团队已切换，请重新打开照片墙。');
  const id=d.id||uid(),scope=identity();
  d.saving=true;
  try{
    await updateMedia(scope,next=>{
      const current=next.walls.find(w=>w.id===id);
      if(d.id&&JSON.stringify(current)!==JSON.stringify(d.base))throw Error('这面墙已在其他位置变更，请返回后重新打开。');
      const photos=new Set(next.photos.map(p=>p.id));
      if(d.items.some(i=>!photos.has(i.photo)))throw Error('选中的照片已被移除，请取消勾选后重试。');
      const wall={id,name:d.name.trim(),aspect:d.aspect,items:structuredClone(d.items)};
      if(current)Object.assign(current,wall);else next.walls.push(wall);
    });
    if(wallDraft===d&&d.team===mediaTeamKey()){wallDraft=null;mediaWall=id;mediaMode='walls';photoSelection.clear();render()}
  }finally{d.saving=false}
}
function openMediaPhoto(photo){
  const a=teamArchive();showMediaEditor('photo',photo.id,photo.name,
    '<div class="am-lightbox">'+mediaThumb(photo.file,photo.name)+'</div>'+
    amNameInput('照片名称',photo.name)+field('所属相册','<select name="album">'+options(a.albums.map(x=>[x.id,x.name]),photo.album)+'</select>')+
    '<div class="am-actions">'+mediaAction('download-file','下载原图',photo.file)+mediaAction('photo-delete','删除照片',photo.id,'am-danger')+'</div>');
}
async function importMediaPhotos(albumId,received){
  const scope=identity(),team=mediaTeamKey(),fromAlbum=mediaAlbum;
  const files=received||await chooseMediaFiles(archiveImageTypes,Boolean(albumId));if(!files.length)return;
  ensureMediaScope(scope);
  if(files.some(f=>!archiveImageTypes.split(',').includes(f.type)))throw Error('照片支持 JPG、PNG、WebP 和 GIF。');
  if(files.reduce((sum,f)=>sum+f.size,0)>128*1024**2||files.some(f=>f.size>64*1024**2))throw Error('单张图片最多 64 MiB，每批最多 128 MiB，请分批导入。');
  const uploads=[],photos=[],metadata=[];
  if(albumId){uploadStatus={id:albumId,text:'正在导入 '+files.length+' 张照片…'};refreshGallery()}
  try{
    for(const file of files){
      const bitmap=await createImageBitmap(file).catch(()=>{throw Error('无法读取图片「'+file.name+'」。')});bitmap.close();
      const {meta,upload}=await archiveUpload(file);uploads.push(upload);metadata.push(meta);
      if(albumId)photos.push({id:uid(),album:albumId,file:meta.id,name:file.name.slice(0,80)});
    }
    await updateMedia(scope,a=>{
      a.files.push(...metadata);
      if(albumId)a.photos.push(...photos);else a.avatar=metadata[0].id;
    },uploads);
    if(team!==mediaTeamKey())return;
    if(albumId){
      if(view==='team-archive'&&archiveTab==='gallery'&&mediaMode==='albums'&&mediaAlbum===fromAlbum&&!wallDraft)mediaAlbum=albumId;
      uploadStatus={id:albumId,text:'已导入 '+files.length+' 张照片'};
    }
    render();
  }catch(err){
    if(team===mediaTeamKey()&&albumId){uploadStatus={id:albumId,text:'导入失败 · '+err.message};refreshGallery()}
    throw err;
  }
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
async function runMediaAction(action,id,event){
  const a=teamArchive(),scope=identity(),intro=a.intros.find(x=>x.id===id),album=a.albums.find(x=>x.id===id),
    wall=a.walls.find(x=>x.id===id),photo=a.photos.find(x=>x.id===id);
  switch(action){
    case 'dialog-close':dialog.close();return;
    case 'gallery-mode':photoSelection.clear();photoAnchor=null;mediaMode=id;mediaWall=null;mediaAlbum=null;openTeamArchive('gallery');return;
    case 'gallery-all':photoSelection.clear();photoAnchor=null;mediaAlbum=null;mediaWall=null;break;
    case 'album-open':photoSelection.clear();photoAnchor=null;mediaAlbum=id;mediaMode='albums';break;
    case 'wall-open':mediaWall=id;mediaMode='walls';openTeamArchive('gallery');return;
    case 'intro-open':mediaIntro=id;break;
    case 'album-edit':showMediaEditor('album',id,album?'修改相册名称':'新建相册',amNameInput('相册名称',album?.name||''));return;
    case 'wall-edit':editMediaWall(wall);return;
    case 'wall-cancel':{
      const d=wallDraft;if(d.saving)return;
      if(wallDraftChanged(d)&&!window.confirm('放弃本次照片墙修改？'))return;
      wallDraft=null;refreshGallery();return;
    }
    case 'wall-save':await saveMediaWall();return;
    case 'wall-clean':{
      const available=new Set(a.photos.map(p=>p.id));wallDraft.items=wallDraft.items.filter(i=>available.has(i.photo));
      if(!available.has(wallDraft.focus))wallDraft.focus=wallDraft.items[0]?.photo||null;refreshGallery();return;
    }
    case 'wall-focus':wallDraft.focus=id;refreshGallery();board.querySelector('[data-wall-photo="'+CSS.escape(id)+'"] button')?.focus({preventScroll:true});return;
    case 'wall-up':case 'wall-down':{
      const index=wallDraft.items.findIndex(i=>i.photo===id);moveWallPhoto(id,index+(action==='wall-up'?-1:1));return;
    }
    case 'wall-unpick':unpickWallPhoto(id);return;
    case 'pick-photo':{
      const ids=a.photos.filter(p=>p.album===mediaAlbum).map(p=>p.id),from=ids.indexOf(photoAnchor),to=ids.indexOf(id);
      if(to<0)return;
      if(event?.shiftKey&&from>=0){for(const key of ids.slice(Math.min(from,to),Math.max(from,to)+1))photoSelection.add(key)}
      else if(photoSelection.has(id))photoSelection.delete(id);else photoSelection.add(id);
      photoAnchor=id;refreshGallery();board.querySelector('.am-photo-pick[data-key="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});return;
    }
    case 'photos-all':photoSelection=new Set(a.photos.filter(p=>p.album===mediaAlbum).map(p=>p.id));refreshGallery();return;
    case 'photos-clear':photoSelection.clear();photoAnchor=null;refreshGallery();return;
    case 'wall-from-selection':{
      const target=board.querySelector('#am-add-to-wall')?.value;
      editMediaWall(a.walls.find(w=>w.id===target),a.photos.filter(p=>p.album===mediaAlbum&&photoSelection.has(p.id)).map(p=>p.id));return;
    }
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
  void runMediaAction(btn.dataset.media,btn.dataset.key,event).catch(err=>fail(err.message)).finally(()=>{if(btn.isConnected)btn.disabled=false});
});
document.addEventListener('input',event=>{
  const input=event.target;if(!wallDraft||!input.closest('.am-studio'))return;
  if(input.id==='am-wall-name'){wallDraft.name=input.value;input.setCustomValidity('');return}
  if(input.hasAttribute('data-caption')){
    const item=wallDraft.items.find(i=>i.photo===input.dataset.caption);if(!item)return;
    item.caption=input.value;
    const figure=board.querySelector('[data-wall-photo="'+CSS.escape(item.photo)+'"] figcaption');
    if(figure)figure.textContent=item.caption||teamArchive().photos.find(p=>p.id===item.photo)?.name;
  }
});
document.addEventListener('change',event=>{
  const input=event.target;if(!wallDraft||!input.closest('.am-studio')||wallDraft.saving)return;
  if(input.hasAttribute('data-wall-library'))wallDraft.album=input.value;
  else if(input.hasAttribute('data-wall-ratio'))wallDraft.aspect=input.value;
  else if(input.hasAttribute('data-wall-pick')){
    const id=input.dataset.wallPick;
    if(!input.checked){unpickWallPhoto(id);return}
    if(!wallDraft.items.some(i=>i.photo===id))wallDraft.items.push({photo:id,caption:''});wallDraft.focus=id;
  }else return;
  const selector=input.hasAttribute('data-wall-pick')?'[data-wall-pick="'+CSS.escape(input.dataset.wallPick)+'"]':
    input.hasAttribute('data-wall-library')?'[data-wall-library]':'[data-wall-ratio]';
  refreshGallery();board.querySelector(selector)?.focus({preventScroll:true});
});
const amWallDrag='application/x-archive-wall-photo',amAlbumDrop='[data-album-drop],[data-media="album-open"]';
board.addEventListener('dragstart',event=>{
  const row=event.target.closest('.am-studio [data-wall-photo]');if(!row||!event.dataTransfer)return;
  event.dataTransfer.setData(amWallDrag,row.dataset.wallPhoto);event.dataTransfer.effectAllowed='move';
});
board.addEventListener('dragover',event=>{
  const types=event.dataTransfer?.types||[];
  const target=types.includes('Files')?event.target.closest(amAlbumDrop):types.includes(amWallDrag)?event.target.closest('.am-studio [data-wall-photo]'):null;
  if(!target)return;
  event.preventDefault();event.dataTransfer.dropEffect=types.includes('Files')?'copy':'move';target.classList.add('am-over');
});
board.addEventListener('dragleave',event=>{
  const target=event.target.closest('.am-over');if(target&&!target.contains(event.relatedTarget))target.classList.remove('am-over');
});
board.addEventListener('drop',event=>{
  const dt=event.dataTransfer;
  const album=event.target.closest(amAlbumDrop),row=event.target.closest('.am-studio [data-wall-photo]');
  if(album&&dt?.files.length){
    event.preventDefault();album.classList.remove('am-over');
    void importMediaPhotos(album.dataset.albumDrop||album.dataset.key,[...dt.files]).catch(err=>fail(err.message));return;
  }
  const id=dt?.getData(amWallDrag);if(!row||!id||!wallDraft)return;
  event.preventDefault();row.classList.remove('am-over');moveWallPhoto(id,wallDraft.items.findIndex(x=>x.photo===row.dataset.wallPhoto));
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
    },draft.staged?[draft.staged.upload]:[]);
    if(mediaEditor!==draft||session.token!==draft.scope.token||session.active!==draft.scope.active)return;
    if(draft.kind==='intro')mediaIntro=id;
    if(draft.kind==='album')mediaAlbum=id;
    dialog.close();render();
  }catch(err){if(form.isConnected)form.querySelector('.am-error').textContent=err.message}
  finally{delete form.dataset.busy;form.querySelector('[type="submit"]').disabled=false}
});
dialog.addEventListener('close',()=>{if(!dialog.open)mediaEditor=null});

