'use strict';
const ArchiveImageReader=(()=>{
  const maxDepth=3;
  function halves(rect){
    // Prefer horizontal bands for tables, keeping columns from the same row together.
    const horizontal=rect.height>=40&&(rect.width<rect.height*4||rect.width<320);
    if(!horizontal&&rect.width<40)return [];
    const axis=horizontal?'y':'x',size=horizontal?'height':'width',first=Math.floor(rect[size]/2);
    return [{...rect,[size]:first},{...rect,[axis]:rect[axis]+first,[size]:rect[size]-first}];
  }
  function region(core,bitmap,depth){
    // Include a little of the adjoining cell or text line, using original pixel coordinates.
    const mx=Math.min(40,Math.floor(core.width*.08)),my=Math.min(40,Math.floor(core.height*.08));
    const x=Math.max(0,core.x-mx),y=Math.max(0,core.y-my);
    return {x,y,width:Math.min(bitmap.width,core.x+core.width+mx)-x,
      height:Math.min(bitmap.height,core.y+core.height+my)-y,fullWidth:bitmap.width,fullHeight:bitmap.height,depth};
  }
  function crop(bitmap,r){
    const scale=Math.min(1,2000/Math.max(r.width,r.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(r.width*scale));canvas.height=Math.max(1,Math.round(r.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,r.x,r.y,r.width,r.height,0,0,canvas.width,canvas.height);
    const png=canvas.toDataURL('image/png');
    return png.length<5e6?png:canvas.toDataURL('image/jpeg',.9);
  }
  async function read({blob,imageNumber,cache,readRegion,onProgress,decode=createImageBitmap,encode=crop}){
    let bitmap;
    try{bitmap=await decode(blob)}catch{return {text:'未完整识别：无法从原件解码第 '+imageNumber+' 张图。',incomplete:true}}
    const summaries=[],missing=[];
    let regionCalls=0;
    async function visit(core,depth,path){
      const key='image:'+imageNumber+'/'+path,r=region(core,bitmap,depth);
      const children=depth<maxDepth?halves(core):[];
      let result=cache.get(key);
      if(!result){
        onProgress(++regionCalls);
        result=await readRegion(encode(bitmap,r),r,children.length>0);
        // Cache completed evidence and requests for smaller regions. Retrying
        // visits only unfinished leaves. Cropped image bytes never enter the cache.
        if(!result.incomplete)cache.set(key,result);
      }
      if(result.text?.trim())summaries.push(result.text.trim());
      if(result.incomplete)missing.push(path);
      if(!result.tileImages?.length)return;
      if(!children.length){missing.push(path);return}
      for(const [i,child] of children.entries())await visit(child,depth+1,path+'.'+(i+1));
    }
    try{
      const children=halves({x:0,y:0,width:bitmap.width,height:bitmap.height});
      if(!children.length)missing.push('全图');
      for(const [i,child] of children.entries())await visit(child,1,String(i+1));
    }finally{bitmap.close()}
    if(missing.length)summaries.push('未完整识别：第 '+imageNumber+' 张图仍有待核对区域（'+[...new Set(missing)].join('、')+'）。');
    return {text:[...new Set(summaries)].join('\n\n'),incomplete:missing.length>0};
  }
  return {read};
})();
if(typeof module!=='undefined')module.exports=ArchiveImageReader;
