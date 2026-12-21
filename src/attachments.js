'use strict';
function attachmentInput(id,multiple=true){
  return '<div class="attachment-tray"><label class="attachment-pick"><span>＋ 添加附件</span><small>可拖入文件或粘贴截图</small><input type="file" id="'+id+'" '+(multiple?'multiple':'')+'></label><div class="attachment-list"></div></div>';
}
function bindAttachments(id,{single=false,initial=[],onChange=()=>{},limits=()=>({count:8,megabytes:24})}={}){
  const fileInput=agentPane.querySelector('#'+id),tray=fileInput.closest('.attachment-tray'),items=[...initial],list=tray.querySelector('.attachment-list');
  function paint(){
    list.replaceChildren();
    items.forEach((file,i)=>{
      const b=document.createElement('button');b.type='button';b.className='attachment-chip';b.title='移除 '+file.name;b.textContent=file.name+' ×';
      b.onclick=()=>{if(panel?.busy)return;items.splice(i,1);paint();onChange(items)};list.append(b);
    });
  }
  function add(files){
    if(panel?.busy||!files.length)return;
    const next=single?[files[0]]:[...items,...files];
    const {count,megabytes}=limits();
    if(next.length>count||next.some(f=>f.size>12*1024**2)||next.reduce((sum,f)=>sum+f.size,0)>megabytes*1024**2){
      message('每次最多 '+count+' 个附件，每个最多 12 MiB，合计最多 '+megabytes+' MiB。');return;
    }
    items.splice(0,items.length,...next);paint();onChange(items);
  }
  fileInput.onchange=()=>{add([...fileInput.files]);fileInput.value=''};
  const area=tray.closest('.member-pane');
  area.addEventListener('paste',e=>{if(e.clipboardData?.files.length){e.preventDefault();add([...e.clipboardData.files])}});
  area.ondragover=e=>{e.preventDefault();tray.classList.add('dragging')};area.ondragleave=()=>tray.classList.remove('dragging');
  area.ondrop=e=>{e.preventDefault();tray.classList.remove('dragging');add([...e.dataTransfer.files])};
  paint();return {items,add,clear(){items.length=0;paint()}};
}
async function readMaterials(items,{maxText=85000,maxImages=8,onImage}={}){
  const docs=[],images=[],files=[];
  for(const f of items){
    if(/\.(txt|md|csv|tsv|xlsx|docx)$/i.test(f.name)){
      let parsed;
      try{parsed=await MemberFiles.read(f)}catch(err){if(!/\.(xlsx|docx)$/i.test(f.name))throw err}
      if(parsed?.text.trim())docs.push({file:f.name,text:parsed.text});
      const media=Object.entries(parsed?.parts||{}).filter(([name])=>/^(word|xl)\/media\//.test(name)&&/\.(png|jpe?g|webp|gif|bmp)$/i.test(name));
      for(const [name,bytes] of media){
        if(images.length>=maxImages)throw Error('材料内含超过 8 张图片，请拆分文档后发送。');
        const ext=name.split('.').pop().toLowerCase(),part=new Blob([bytes],{type:'image/'+(ext==='jpg'?'jpeg':ext)});
        const url=await readMaterialImage(part);
        if(!url)throw Error('无法读取文档中的图片 '+name+'，请单独添加该图片。');
        images.push(url);onImage?.(part);
      }
      if(parsed?.text.trim()||media.length)continue;
    }
    if(/\.(json|xml|yaml|yml|log|html|rtf)$/i.test(f.name)||f.type.startsWith('text/')){docs.push({file:f.name,text:await f.text()});continue}
    if(f.type.startsWith('image/')){
      const url=await readMaterialImage(f);
      if(url){images.push(url);onImage?.(f);continue}
    }
    const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('无法读取 '+f.name));r.readAsDataURL(f)});
    files.push({filename:f.name,file_data:data});
  }
  if(docs.reduce((n,d)=>n+d.text.length,0)>maxText)throw Error('提取的文字超过 85000 字，请分批处理。');
  return {docs,images,files};
}

async function readMaterialImage(file){
  let bitmap;try{bitmap=await createImageBitmap(file)}catch{return null}
  try{
    const scale=Math.min(1,2000/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',.91);
  }finally{bitmap.close()}
}
