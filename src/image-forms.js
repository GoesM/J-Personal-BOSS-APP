'use strict';
const ImageForms=(()=>{
  async function read(file,fields){
    const bitmap=await createImageBitmap(file);
    try{
      const canvas=document.createElement('canvas'),scale=Math.min(1,3200/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      return {ext:'png',rows:[fields.map(f=>f.name)],fields,source:canvas};
    }finally{bitmap.close()}
  }
  function paint(canvas,template,values,selected=-1){
    const {source,fields}=template,ctx=canvas.getContext('2d');
    canvas.width=source.width;canvas.height=source.height;ctx.drawImage(source,0,0);
    const sx=canvas.width/1000,sy=canvas.height/1000;
    fields.forEach((field,i)=>{
      const x=field.x*sx,y=field.y*sy,w=field.w*sx,h=field.h*sy;
      if(i===selected){
        ctx.fillStyle='rgba(107,72,194,.14)';ctx.fillRect(x,y,w,h);
        ctx.strokeStyle='#754cca';ctx.lineWidth=Math.max(1,canvas.width/600);ctx.strokeRect(x,y,w,h);
      }
      const padding=Math.min(w*.04,h*.12);
      ctx.fillStyle='#171622';ctx.textBaseline='middle';
      ctx.font=Math.max(1,Math.floor(h*.66))+'px "Microsoft YaHei",sans-serif';
      ctx.fillText(String(values[i]??''),x+padding,y+h/2,Math.max(1,w-2*padding));
    });
  }
  function bind(panel,host){
    host.innerHTML='<div class="form-image-controls">'+field('预览成员','<select class="image-person">'+options(panel.ids.map(id=>[id,model.people.find(p=>p.id===id).name]),panel.ids[0])+'</select>')+
      field('调整填写位置','<select class="image-field">'+options(panel.headers.map((name,i)=>[String(i),name]),'0')+'</select>')+
      '</div><p>在模板上拖出所选栏目的填写区域。方向键可微调位置，按住 Shift 可调整框的大小。</p><canvas class="form-image" tabindex="0" aria-label="图片填表预览与位置调整"></canvas>';
    const canvas=host.querySelector('canvas'),who=host.querySelector('.image-person'),which=host.querySelector('.image-field');
    const fieldAt=()=>panel.file.fields[Number(which.value)];
    function redraw(){
      if(!validPanel(panel))return;
      const record=records()[panel.ids.indexOf(who.value)];
      paint(canvas,panel.file,exportKeys().map(k=>record?.[k]||''),Number(which.value));
    }
    function point(e){
      const r=canvas.getBoundingClientRect(),at=(n,max)=>Math.max(0,Math.min(1000,Math.round(n*1000/max)));
      return {x:at(e.clientX-r.left,r.width),y:at(e.clientY-r.top,r.height)};
    }
    let origin=null;
    canvas.onpointerdown=e=>{if(e.button!==0)return;origin=point(e);canvas.setPointerCapture(e.pointerId);canvas.focus()};
    canvas.onpointermove=e=>{
      if(!origin)return;const end=point(e),w=Math.abs(end.x-origin.x),h=Math.abs(end.y-origin.y);
      if(w>3&&h>3){Object.assign(fieldAt(),{x:Math.min(origin.x,end.x),y:Math.min(origin.y,end.y),w,h});redraw()}
    };
    canvas.onpointerup=canvas.onpointercancel=()=>{origin=null};
    canvas.onkeydown=e=>{
      const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;
      e.preventDefault();e.stopPropagation();const f=fieldAt(),bound=(v,min,max)=>Math.max(min,Math.min(max,v));
      if(e.shiftKey){f.w=bound(f.w+d[0],1,1000-f.x);f.h=bound(f.h+d[1],1,1000-f.y)}
      else{f.x=bound(f.x+d[0],0,1000-f.w);f.y=bound(f.y+d[1],0,1000-f.h)}
      redraw();
    };
    who.onchange=which.onchange=redraw;redraw();return redraw;
  }
  async function save(template,keys,rows){
    const canvas=document.createElement('canvas'),files={};let total=0;
    for(const [i,record] of rows.entries()){
      paint(canvas,template,keys.map(k=>record[k]));
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error('无法生成填写后的图片。');
      total+=blob.size;if(total>31*1024*1024)throw Error('图片结果较大，请分批勾选成员。');
      const bytes=new Uint8Array(await blob.arrayBuffer());
      if(rows.length===1)return {ext:'png',bytes};
      const name=String(record.name||'成员').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,60);
      files[String(i+1).padStart(3,'0')+'-'+name+'.png']=bytes;
    }
    return {ext:'zip',bytes:fflate.zipSync(files,{level:0})};
  }
  return {read,bind,save};
})();
