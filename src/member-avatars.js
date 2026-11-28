'use strict';

const avatarCache=new Map();
const pendingAvatars=new Set();
let avatarEpoch=0,avatarRefreshQueued=false;

function memberInitial(name){return Array.from((name||'').trim())[0]||'人'}
function memberAvatar(person){
  const id=person?.id||'',version=person?.avatarVersion||'';
  const cached=version&&avatarCache.get(id+':'+version);
  return '<span class="member-avatar" aria-hidden="true" data-avatar-id="'+h(id)+'"'+
    (version?' data-avatar-version="'+h(version)+'"':'')+'><span class="avatar-initial">'+h(memberInitial(person?.name))+'</span>'+
    (cached?'<img src="'+cached+'" alt="" draggable="false">':'')+'</span>';
}
function resetMemberAvatars(){
  avatarEpoch++;avatarCache.clear();pendingAvatars.clear();closePortraitEditor();
}
function forgetMemberAvatar(id){
  for(const key of avatarCache.keys())if(key.startsWith(id+':'))avatarCache.delete(key);
}
function queueAvatarRefresh(){
  if(avatarRefreshQueued)return;
  avatarRefreshQueued=true;
  queueMicrotask(()=>{avatarRefreshQueued=false;void refreshMemberAvatars()});
}
async function refreshMemberAvatars(){
  const epoch=avatarEpoch,scope=identity(),missing=new Map();
  if(!scope.active)return;
  const targets=()=>document.querySelectorAll('.member-avatar[data-avatar-version]');
  for(const el of targets()){
    const {avatarId:id,avatarVersion:version}=el.dataset,key=id+':'+version;
    if(!el.querySelector('img')&&!pendingAvatars.has(key))missing.set(key,{id,version});
  }
  const requests=[...missing.values()];
  for(const key of missing.keys())pendingAvatars.add(key);
  for(let offset=0;offset<requests.length;offset+=32){
    if(epoch!==avatarEpoch)return;
    const batch=requests.slice(offset,offset+32),received=new Map();
    try{
      const result=await window.leader.avatars({...scope,requests:batch});
      if(epoch!==avatarEpoch)return;
      if(result.ok)for(const {id,version,dataUrl} of result.value){
        const key=id+':'+version;
        if(dataUrl.startsWith('data:image/jpeg;base64,')&&missing.has(key)){
          received.set(key,dataUrl);avatarCache.set(key,dataUrl);
        }
      }
      for(const el of targets()){
        const uri=received.get(el.dataset.avatarId+':'+el.dataset.avatarVersion);
        if(uri&&!el.querySelector('img')){
          const image=new Image();image.alt='';image.draggable=false;image.src=uri;el.append(image);
        }
      }
      while(avatarCache.size>128)avatarCache.delete(avatarCache.keys().next().value);
    }catch{
      // An unavailable portrait leaves the member's initial visible.
    }finally{
      if(epoch===avatarEpoch)for(const {id,version} of batch)pendingAvatars.delete(id+':'+version);
    }
  }
}
new MutationObserver(records=>{
  if(records.some(record=>[...record.addedNodes].some(el=>el.nodeType===1&&
    (el.matches('[data-avatar-version]')||el.querySelector('[data-avatar-version]')))))queueAvatarRefresh();
}).observe(document.body,{childList:true,subtree:true});

let portraitDraft=null;
function portraitEditor(person){
  return '<section class="portrait-editor" aria-label="成员头像" data-photo="'+(person?.avatarVersion?'saved':'default')+'">'+
    '<div class="portrait-preview">'+memberAvatar(person)+'<canvas width="256" height="256" tabindex="0" hidden aria-label="头像取景，拖动或按方向键调整位置"></canvas></div>'+
    '<div class="portrait-fields"><strong>成员头像</strong><div class="portrait-actions">'+
    '<button type="button" data-portrait-action="choose">'+(person?.avatarVersion?'更换照片':'选择照片')+'</button>'+
    '<button type="button" data-portrait-action="remove" '+(person?.avatarVersion?'':'hidden')+'>移除照片</button></div>'+
    '<input type="file" id="portrait-file" accept="image/jpeg,image/png,image/webp" hidden>'+
    '<span class="portrait-spec">JPG、PNG 或 WebP，最大 10 MB。保存为 256 × 256 像素方形头像。</span></div>'+
    '<label class="portrait-crop" hidden>取景缩放<input type="range" name="portraitZoom" min="1" max="3" step="0.05" value="1"><small>拖动照片或按方向键调整位置</small></label>'+
    '<span class="portrait-status" role="status"></span></section>';
}
function closePortraitEditor(){
  portraitDraft?.bitmap?.close();portraitDraft=null;
}
dialog.addEventListener('close',()=>{if(!dialog.open&&!portraitDraft?.box.closest('#profile-form'))closePortraitEditor()});
function drawPortrait(draft){
  const {canvas,bitmap}=draft,size=canvas.width;
  const scale=size/Math.min(bitmap.width,bitmap.height)*Number(draft.zoom.value);
  const width=bitmap.width*scale,height=bitmap.height*scale;
  draft.x=Math.max((size-width)/2,Math.min((width-size)/2,draft.x));
  draft.y=Math.max((size-height)/2,Math.min((height-size)/2,draft.y));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,size,size);
  ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,(size-width)/2+draft.x,(size-height)/2+draft.y,width,height);
}
function updatePortraitPreview(draft){
  const {box,canvas,bitmap}=draft;
  const saved=draft.person?.avatarVersion&&!draft.removed;
  box.dataset.photo=bitmap?'draft':saved?'saved':'default';
  canvas.hidden=!bitmap;box.querySelector('.portrait-crop').hidden=!bitmap;
  const fallback=box.querySelector('.member-avatar');
  fallback.hidden=Boolean(bitmap);
  if(!bitmap&&!saved&&fallback.dataset.avatarVersion){
    fallback.removeAttribute('data-avatar-version');fallback.querySelector('img')?.remove();
  }
  box.querySelector('[data-portrait-action=choose]').textContent=bitmap||saved?'更换照片':'选择照片';
  box.querySelector('[data-portrait-action=remove]').hidden=!bitmap&&!saved;
  if(bitmap)drawPortrait(draft);
}
async function selectPortrait(draft,file){
  const serial=++draft.serial;
  const current=()=>portraitDraft===draft&&draft.serial===serial&&draft.box.isConnected;
  const submit=draft.box.closest('form').querySelector('footer button.primary');
  draft.loading=true;submit.disabled=true;draft.status.textContent='正在读取照片…';
  try{
    if(!file.size||file.size>10*1024*1024)throw Error('请选择不超过 10 MB 的照片。');
    const head=new Uint8Array(await file.slice(0,12).arrayBuffer()),tag=String.fromCharCode(...head);
    if(!(head[0]===255&&head[1]===216&&head[2]===255)&&!tag.startsWith('\x89PNG\r\n\x1a\n')&&
      !(tag.startsWith('RIFF')&&tag.slice(8)==='WEBP'))throw Error('请选择 JPG、PNG 或 WebP 格式的照片。');
    const bitmap=await createImageBitmap(file);
    if(!current()){bitmap.close();return}
    draft.bitmap?.close();draft.bitmap=bitmap;draft.removed=false;
    draft.x=0;draft.y=0;draft.zoom.value='1';updatePortraitPreview(draft);draft.status.textContent='';
  }catch(err){
    if(current())draft.status.textContent=err instanceof DOMException?'无法读取这张照片，请重新选择。':err.message;
  }finally{
    if(current()){draft.loading=false;submit.disabled=false}
  }
}
function startPortraitEditor(form,person){
  closePortraitEditor();
  const box=form.querySelector('.portrait-editor'),canvas=box.querySelector('canvas');
  const draft={box,canvas,person,bitmap:null,x:0,y:0,serial:0,loading:false,removed:false,
    status:box.querySelector('.portrait-status'),zoom:box.querySelector('[name=portraitZoom]')};
  portraitDraft=draft;
  const file=box.querySelector('#portrait-file');
  box.querySelector('[data-portrait-action=choose]').onclick=()=>file.click();
  file.onchange=()=>{const chosen=file.files[0];file.value='';if(chosen)void selectPortrait(draft,chosen)};
  box.querySelector('[data-portrait-action=remove]').onclick=()=>{
    draft.serial++;draft.loading=false;form.querySelector('footer button.primary').disabled=false;
    draft.bitmap?.close();draft.bitmap=null;draft.removed=true;draft.status.textContent='';updatePortraitPreview(draft);
  };
  form.elements.name.addEventListener('input',()=>{box.querySelector('.avatar-initial').textContent=memberInitial(form.elements.name.value)});
  draft.zoom.oninput=()=>{if(draft.bitmap)drawPortrait(draft)};
  let drag=null;
  canvas.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary||!draft.bitmap)return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId||!draft.bitmap)return;
    const rect=canvas.getBoundingClientRect();
    draft.x+=(e.clientX-drag.x)*canvas.width/rect.width;draft.y+=(e.clientY-drag.y)*canvas.height/rect.height;
    drag.x=e.clientX;drag.y=e.clientY;drawPortrait(draft);
  };
  canvas.onlostpointercapture=()=>{drag=null};
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!delta||!draft.bitmap)return;
    e.preventDefault();const step=e.shiftKey?16:4;draft.x+=delta[0]*step;draft.y+=delta[1]*step;drawPortrait(draft);
  };
}
function portraitChange(id){
  const draft=portraitDraft;
  if(!draft)return;
  if(draft.bitmap){
    const jpeg=atob(draft.canvas.toDataURL('image/jpeg',.9).split(',')[1]);
    return {id,bytes:Uint8Array.from(jpeg,c=>c.charCodeAt(0))};
  }
  if(draft.removed&&draft.person?.avatarVersion)return {id,bytes:null};
}
