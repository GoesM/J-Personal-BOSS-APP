'use strict';

// The reader owns its toolbar, pending render and object URLs. No document HTML,
// PDF actions, OOXML relationships or Markdown URLs are handed to the browser.
const SkillReader=(()=>{
  const MiB=1024**2;
  const images={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',bmp:'image/bmp',avif:'image/avif'};
  const movies={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',m4v:'video/mp4',ogv:'video/ogg'};
  const textFormats=new Set('md markdown txt log csv tsv json js mjs cjs ts tsx jsx py html htm css vue c cpp h hpp rs go java cs kt rb php sql sh bash ps1 xml svg toml yaml yml ini rst tex'.split(' '));
  const ext=doc=>doc.name.split('.').pop().toLowerCase();
  const el=(tag,cls='',text='')=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  function control(text,title,run){
    const btn=el('button','',text);btn.type='button';btn.title=title;btn.setAttribute('aria-label',title);
    btn.addEventListener('click',run);return btn;
  }
  function message(area,text){area.replaceChildren(el('div','sr-notice',text))}
  function fileURL(bytes,type){return URL.createObjectURL(new Blob([bytes],{type}))}
  const local=(node,tag)=>[...node.getElementsByTagNameNS('*',tag)];
  const children=(node,tag)=>[...node.children].filter(c=>c.localName===tag);
  const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const zoomValues=[.25,.4,.5,.65,.8,1,1.25,1.5,1.75,2,2.5,3,4];
  let current=null;
  function isDirty(){return !!current?.dirty}
  function canLeave(){
    if(current?.saving)return false;
    return !isDirty()||window.confirm('还有未保存的更改，确定要放弃吗？');
  }
  function dispose(){
    const old=current;current=null;
    if(!old)return;
    old.remember();
    old.reader.remove();
    for(const clean of old.cleanup)clean();
  }
  function trackURL(ctx,bytes,type){
    const url=fileURL(bytes,type);ctx.cleanup.push(()=>URL.revokeObjectURL(url));return url;
  }
  function zoomTools(ctx,render){
    const {bar,area}=ctx;
    let zoom=ctx.position.zoom??1,timer;
    const fit=control('适应','恢复适应窗口',()=>apply(1));
    const step=dir=>apply(zoomValues[zoomValues.indexOf(zoom)+dir]);
    const minus=control('−','缩小',()=>step(-1)),plus=control('＋','放大',()=>step(1));
    function apply(value){
      if(value==null||ctx!==current)return;
      zoom=ctx.position.zoom=value;
      minus.disabled=zoom===zoomValues[0];plus.disabled=zoom===zoomValues.at(-1);
      fit.textContent=zoom===1?'适应':Math.round(zoom*100)+'%';
      if(area.clientWidth&&area.clientHeight)render(zoom);
    }
    bar.append(minus,fit,plus);
    area.addEventListener('wheel',e=>{
      if(!e.ctrlKey)return;
      e.preventDefault();step(e.deltaY<0?1:-1);
    },{passive:false});
    const observer=new ResizeObserver(()=>{
      clearTimeout(timer);timer=setTimeout(()=>apply(zoom),100);
    });
    observer.observe(area);
    ctx.cleanup.push(()=>{clearTimeout(timer);observer.disconnect()});
    return ()=>apply(zoom);
  }

  function showImage(ctx,bytes,type){
    const {area,bar}=ctx,img=el('img','sr-image');img.alt=ctx.doc.name;
    img.onload=()=>{
      if(ctx!==current)return;
      bar.append(el('span','sr-fill',img.naturalWidth+' × '+img.naturalHeight));
      zoomTools(ctx,z=>{
        const size=Math.min((area.clientWidth-26)/img.naturalWidth,(area.clientHeight-26)/img.naturalHeight,1);
        img.style.width=Math.max(1,Math.round(img.naturalWidth*size*z))+'px';
        ctx.restore();
      })();
    };
    img.onerror=()=>message(area,'图片无法解码，请检查原文件。');
    img.src=trackURL(ctx,bytes,type);area.classList.add('sr-media');area.append(img);
    ctx.cleanup.push(()=>{img.onload=img.onerror=null;img.removeAttribute('src')});
  }
  function showVideo(ctx,bytes,type){
    const {area,bar}=ctx,v=el('video');
    v.controls=true;v.preload='metadata';v.playsInline=true;
    v.onloadedmetadata=()=>{
      if(ctx.position.time>0&&ctx.position.time<v.duration)v.currentTime=ctx.position.time;
    };
    v.ontimeupdate=()=>{ctx.position.time=v.ended?0:v.currentTime};
    v.onerror=()=>message(area,'当前播放器无法解码这段视频，请使用系统播放器打开。');
    bar.hidden=true;area.classList.add('sr-media','sr-video');area.append(v);
    v.src=trackURL(ctx,bytes,type);
    const visibility=new ResizeObserver(()=>{
      if(!area.clientWidth||!area.clientHeight)v.pause();
    });
    visibility.observe(area);
    ctx.cleanup.push(()=>{visibility.disconnect();v.onerror=v.onloadedmetadata=v.ontimeupdate=null;v.pause();v.removeAttribute('src');v.load()});
  }

  // Pass only the two whitelisted, packaged sets of PDF resources through IPC.
  class LocalPdfAssets{
    async fetch({kind,filename}){
      const group=kind==='cMapUrl'?'cmaps':kind==='standardFontDataUrl'?'standard_fonts':'';
      if(!group||!/^[A-Za-z0-9_-]+\.(bcmap|pfb|ttf)$/i.test(filename))throw Error('不支持此 PDF 资源。');
      return window.leader.readerAsset(group,filename);
    }
  }
  let pdfEngine;
  async function loadPdf(bytes){
    // Use a fixed local module worker. The default file:// worker wrapper would
    // require granting blob: script permissions to the whole workspace.
    pdfEngine??=import('../node_modules/pdfjs-dist/build/pdf.mjs').then(pdf=>{
      const port=new Worker(new URL('../node_modules/pdfjs-dist/build/pdf.worker.mjs',document.baseURI),{type:'module'});
      return {pdf,worker:new pdf.PDFWorker({port})};
    });
    const {pdf,worker}=await pdfEngine;
    return pdf.getDocument({data:bytes.slice(),worker,disableWorkerRendering:true,
      enableXfa:false,disableAutoFetch:true,useWasm:false,useWorkerFetch:false,
      BinaryDataFactory:LocalPdfAssets,maxImageSize:32*MiB,canvasMaxAreaInBytes:64*MiB,verbosity:0});
  }
  function pdfCanvas(page,cssWidth){
    const base=page.getViewport({scale:1}),width=Math.min(8000,cssWidth);
    const scale=Math.min(width*(window.devicePixelRatio||1)/base.width,8192/Math.max(base.width,base.height),
      Math.sqrt(10*MiB/(base.width*base.height)));
    if(!Number.isFinite(scale)||scale<=0)throw Error('页面尺寸无效。');
    const viewport=page.getViewport({scale}),canvas=el('canvas','sr-page');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width=width+'px';
    return {canvas,render:page.render({canvas,viewport,annotationMode:0})};
  }
  async function showPdf(ctx,bytes){
    const {area,bar}=ctx;
    message(area,'正在读取 PDF…');
    const task=await loadPdf(bytes);
    if(ctx!==current){task.promise.catch(()=>{});await task.destroy();return}
    let draw,sequence=0,n=1;
    ctx.cleanup.push(()=>{draw?.cancel();task.destroy().catch(()=>{})});
    const pdf=await task.promise;
    if(ctx!==current)return;
    area.classList.add('sr-media');
    const previous=control('‹','上一页',()=>go(n-1)),next=control('›','下一页',()=>go(n+1)),number=el('input');
    number.type='number';number.min='1';number.max=String(pdf.numPages);number.value='1';
    number.setAttribute('aria-label','跳转到页码');
    number.onchange=()=>go(Number(number.value));
    number.onkeydown=e=>{if(e.key==='Enter')number.blur()};
    bar.append(previous,number,el('span','','/ '+pdf.numPages),next,el('span','sr-fill'));
    const render=zoomTools(ctx,async z=>{
      const revision=++sequence;
      draw?.cancel();
      try{
        const page=await pdf.getPage(n);
        if(ctx!==current||sequence!==revision)return;
        const result=pdfCanvas(page,Math.max(100,area.clientWidth-26)*z);
        draw=result.render;await draw.promise;
        if(ctx!==current||sequence!==revision)return;
        result.canvas.setAttribute('aria-label','第 '+n+' 页');
        area.replaceChildren(result.canvas);
        ctx.restore();
      }catch{
        if(ctx===current&&revision===sequence)message(area,'这一页无法渲染，请换页或打开原文件。');
      }
    });
    function go(value,initial=false){
      if(!Number.isInteger(value)||value<1||value>pdf.numPages||(!initial&&value===n)){
        number.value=String(n);return;
      }
      n=ctx.position.page=value;
      previous.disabled=n===1;next.disabled=n===pdf.numPages;number.value=String(n);
      if(!initial){ctx.position.top=ctx.position.left=0;area.scrollTo(0,0)}
      render();
    }
    area.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();go(n+(e.key==='ArrowLeft'?-1:1));
      }
    };
    go(ctx.position.page||1,true);
  }

  function markdown(ctx,target,text,resolveImage){
    const md=window.markdownit({html:false,linkify:false,typographer:false,maxNesting:32});
    md.renderer.rules.link_open=()=>'<span class="sr-link">';
    md.renderer.rules.link_close=()=>'</span>';
    const refs=[];
    md.renderer.rules.image=(tokens,i)=>{
      const token=tokens[i],alt=token.content||'插图';
      const key=refs.push({src:token.attrGet('src'),alt})-1;
      return '<span class="sr-alt" data-ref="'+key+'">'+md.utils.escapeHtml(alt)+'</span>';
    };
    target.innerHTML=md.render(text);
    if(!resolveImage)return;
    // Read only same-skill sibling image names. Never load arbitrary URLs/paths.
    (async()=>{
      let total=0;
      for(const slot of [...target.querySelectorAll('.sr-alt[data-ref]')].slice(0,64)){
        if(ctx!==current||!target.contains(slot))return;
        const {src,alt}=refs[slot.dataset.ref];
        try{
          const name=decodeURIComponent(src).replace(/^\.\//,''),type=images[ext({name})];
          if(!Object.hasOwn(images,ext({name}))||/[\\/:?#\x00-\x1f]/.test(name))continue;
          const data=await resolveImage(name);
          if(ctx!==current||!data?.length||!target.contains(slot))continue;
          total+=data.length;
          if(total>64*MiB)return;
          const img=el('img');img.alt=alt;img.loading='lazy';img.src=trackURL(ctx,data,type);slot.replaceWith(img);
        }catch{/* Missing image: retain its alternative text. */}
      }
    })();
  }
  function showText(ctx,bytes,format,{save,resolveImage}){
    const {bar,area}=ctx;
    const truncated=bytes.length>2*MiB,part=truncated?bytes.subarray(0,2*MiB):bytes;
    let text,utf8=true;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(part,{stream:truncated})}
    catch{utf8=false;text=new TextDecoder('gb18030').decode(part)}
    if(text.includes('\0')){message(area,'此文件包含二进制内容，请用原程序查看。');return}
    const editable=!truncated&&utf8&&['md','markdown','txt'].includes(format)&&typeof save==='function';
    const md=['md','markdown'].includes(format)&&!truncated&&text.length<300000;
    const original=text.replace(/\r\n?/g,'\n');
    const article=el('article','sr-article');
    if(md)markdown(ctx,article,text,resolveImage);
    else article.append(el('pre',['txt','md','markdown'].includes(format)?'sr-plain':'sr-code',text||'暂无内容'));
    area.append(article);
    const caption=el('span','sr-fill',truncated?'仅预览前 2 MiB · 只读':!utf8?'非 UTF-8 · 只读':(md?'Markdown':format.toUpperCase())+' · '+original.length+' 字符');
    bar.append(caption);ctx.restore();
    if(!editable)return;
    const editor=el('textarea','sr-editor');
    editor.setAttribute('aria-label','编辑文档内容');editor.spellcheck=false;
    editor.oninput=()=>{ctx.dirty=editor.value!==original;caption.textContent=ctx.dirty?'尚未保存':'编辑中'};
    function read(){
      ctx.dirty=false;
      caption.textContent=(md?'Markdown':'TXT')+' · '+original.length+' 字符';
      bar.replaceChildren(caption,edit);area.replaceChildren(article);ctx.restore();edit.focus({preventScroll:true});
    }
    const edit=control('编辑','编辑文档',()=>{
      ctx.remember();
      const ratio=area.scrollTop/Math.max(1,area.scrollHeight-area.clientHeight);
      editor.value=original;editor.oninput();bar.replaceChildren(caption,discard,commit);
      area.replaceChildren(editor);editor.focus({preventScroll:true});
      editor.scrollTop=ratio*(editor.scrollHeight-editor.clientHeight);
    });
    ctx.cancelEdit=read;
    const discard=control('取消','取消编辑',()=>{if(canLeave())read()});
    const commit=control('保存','保存更改 (Ctrl+S)',async()=>{
      if(ctx.saving)return;
      if(!ctx.dirty){read();return}
      const bom=bytes[0]===239&&bytes[1]===187&&bytes[2]===191?'\ufeff':'';
      const body=text.includes('\r\n')?editor.value.replace(/\n/g,'\r\n'):editor.value;
      commit.disabled=discard.disabled=editor.readOnly=ctx.saving=true;
      caption.textContent='保存中…';
      const updated=new TextEncoder().encode(bom+body);
      let saved=false;
      try{saved=await save(updated)}
      catch{/* Leave the draft intact so the user can retry. */}
      finally{
        commit.disabled=discard.disabled=editor.readOnly=ctx.saving=false;
        if(saved)ctx.dirty=false;
        if(ctx===current&&saved&&ctx.reader.parentElement){
          mount(ctx.reader.parentElement,{id:ctx.id,doc:ctx.doc,bytes:updated,save,resolveImage,position:ctx.position});
        }else if(ctx===current)caption.textContent='保存未完成，草稿已保留';
      }
    });
    commit.className='primary';
    editor.onkeydown=e=>{
      if(e.isComposing)return;
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();commit.click()}
      else if(e.key==='Escape')discard.click();
    };
    bar.append(edit);
    if(!original)edit.click();
  }

  // Extract the small, passive XML subset used by Office previews. Relationships
  // are resolved only inside the same ZIP. Do not load embedded objects/macros.
  function officeParts(bytes,format){
    const allow={
      docx:/^word\/document\.xml$/,
      xlsx:/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/,
      pptx:/^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/
    };
    let size=0;
    const zip=fflate.unzipSync(bytes,{filter:f=>{
      if(!allow[format].test(f.name))return false;
      size+=f.originalSize;if(size>24*MiB)throw Error('预览内容过多。');
      return true;
    }});
    return key=>{
      if(!Object.hasOwn(zip,key))throw Error('缺少 Office 文档部件。');
      const data=decode(zip[key]);
      if(/<!DOCTYPE|<\?xml-stylesheet/i.test(data))throw Error('不支持外部定义。');
      const xml=new DOMParser().parseFromString(data,'application/xml');
      if(local(xml,'parsererror').length)throw Error('内容损坏。');
      return xml;
    };
  }
  function officeText(node){return local(node,'t').map(n=>n.textContent).join('')}
  function sheetRows(xml,strings){
    const rows=[];let total=0;
    for(const row of local(xml,'row').slice(0,500)){
      const values=[];
      for(const c of children(row,'c').slice(0,64)){
        const letter=c.getAttribute('r')?.match(/^([A-Z]{1,3})\d+$/)?.[1];
        const i=letter?[...letter].reduce((n,a)=>n*26+a.charCodeAt(0)-64,0)-1:values.length;
        if(i>=64)continue;
        const value=local(c,'v')[0]?.textContent||'',type=c.getAttribute('t');
        values[i]=(type==='s'?strings[Number(value)]||'':type==='inlineStr'?officeText(c):value).slice(0,2000);
        total+=values[i].length;
        if(total>1000000)throw Error('表格预览太大。');
      }
      rows.push(values);
    }
    return rows;
  }
  function table(rows){
    const node=el('table'),width=rows.reduce((n,row)=>Math.max(n,row.length),0);
    for(const row of rows){
      const tr=node.insertRow();
      for(let i=0;i<width;i++)tr.insertCell().textContent=row[i]||'';
    }
    return node;
  }
  function showOffice(ctx,bytes,kind){
    const {bar,area}=ctx,part=officeParts(bytes,kind),article=el('article','sr-article');
    area.append(article);bar.append(el('span','sr-fill',kind.toUpperCase()+' · 内容预览'));
    if(kind==='docx'){
      const body=local(part('word/document.xml'),'body')[0];
      for(const block of [...body.children].slice(0,3000)){
        if(block.localName==='p')article.append(el('p','',officeText(block)));
        if(block.localName==='tbl')article.append(table(children(block,'tr').slice(0,500).map(row=>children(row,'tc').slice(0,64).map(officeText))));
      }
      if(body.children.length>3000)article.append(el('p','sr-alt','仅显示前 3000 个段落和表格。'));
      ctx.restore();
      return;
    }
    const excel=kind==='xlsx',dir=excel?'xl/':'ppt/',base=excel?'workbook.xml':'presentation.xml';
    const order=local(part(dir+base),excel?'sheet':'sldId');
    const rels=local(part(dir+'_rels/'+base+'.rels'),'Relationship');
    const targets=new Map(rels.map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
    const items=order.map((o,i)=>({
      name:excel?o.getAttribute('name'):'第 '+(i+1)+' 张幻灯片',
      target:targets.get(o.getAttribute('r:id'))
    })).filter(item=>item.target);
    if(!items.length)throw Error('无内容。');
    const strings=excel&&rels.some(r=>r.getAttribute('Type')?.endsWith('/sharedStrings'))?
      local(part('xl/sharedStrings.xml'),'si').map(officeText):[];
    const select=el('select');select.setAttribute('aria-label',excel?'切换工作表':'切换幻灯片');
    items.forEach((item,i)=>select.append(new Option(item.name,String(i))));
    const prev=control('‹','上一项',()=>show(select.selectedIndex-1)),next=control('›','下一项',()=>show(select.selectedIndex+1));
    bar.append(prev,select,next);
    function show(i,initial=false){
      if(!items[i])return;
      select.selectedIndex=ctx.position.index=i;prev.disabled=!i;next.disabled=i===items.length-1;
      if(!initial)area.scrollTo(0,0);
      try{
        const target=items[i].target;
        const xml=part(target.startsWith('/')?target.slice(1):dir+target);
        article.replaceChildren();
        if(excel){
          article.append(el('small','sr-alt','预览最多 500 行、64 列，每格 2000 字符。'),table(sheetRows(xml,strings)));
        }else{
          const lines=local(xml,'p').slice(0,2000).map(officeText).filter(Boolean);
          lines.forEach((line,j)=>article.append(el(j?'p':'h2','',line)));
          if(!lines.length)message(article,'该页没有可预览的文字。');
        }
      }catch{message(article,'此页无法读取，请打开原文件。')}
    }
    select.onchange=()=>show(select.selectedIndex);show(ctx.position.index||0,true);ctx.restore();
  }

  function mount(host,options){
    dispose();
    const {id,doc,bytes}=options,format=ext(doc);
    const reader=el('div','skill-reader'),bar=el('div','sr-bar'),area=el('div','sr-view');
    area.setAttribute('role','region');area.setAttribute('aria-label',doc.name+' · 文档预览');area.tabIndex=0;
    const position=options.position||{};
    const ctx=current={id,doc,bar,area,reader,position,cleanup:[],dirty:false,saving:false,
      remember(){
        if(!area.clientHeight||area.querySelector('.sr-editor'))return;
        position.top=area.scrollTop;position.left=area.scrollLeft;
      },
      restore(){area.scrollTo(position.left||0,position.top||0)}
    };
    area.addEventListener('scroll',ctx.remember);
    reader.append(bar,area);host.replaceChildren(reader);
    reader.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||e.target.matches('textarea'))e.stopPropagation();
    });
    function fail(error){
      if(ctx!==current)return;
      bar.hidden=true;
      message(area,error?.name==='PasswordException'?'该文档已加密，请打开原文件阅读。':'无法预览此文件，请用系统程序打开原文件。');
    }
    try{
      if(Object.hasOwn(images,format))showImage(ctx,bytes,images[format]);
      else if(Object.hasOwn(movies,format))showVideo(ctx,bytes,movies[format]);
      else if(format==='pdf')showPdf(ctx,bytes).catch(fail);
      else if(textFormats.has(format))showText(ctx,bytes,format,options);
      else if(['docx','xlsx','pptx'].includes(format))showOffice(ctx,bytes,format);
      else fail();
    }catch(error){fail(error)}
  }

  function capture(source,w,h){
    if(!w||!h)return null;
    const canvas=el('canvas'),scale=Math.min(1,400/w,320/h);
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    const g=canvas.getContext('2d');
    g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);
    g.drawImage(source,0,0,canvas.width,canvas.height);
    return {url:canvas.toDataURL('image/jpeg',.8),text:''};
  }
  async function videoPoster(bytes,type){
    const video=el('video'),url=fileURL(bytes,type);
    try{
      video.muted=true;video.preload='auto';
      return await new Promise(resolve=>{
        const finish=()=>{
          clearTimeout(timer);
          try{resolve(capture(video,video.videoWidth,video.videoHeight))}catch{resolve(null)}
        };
        const timer=setTimeout(()=>resolve(null),4000);
        video.onerror=()=>{clearTimeout(timer);resolve(null)};
        video.onloadeddata=()=>{
          if(video.duration>.1){video.onseeked=finish;video.currentTime=Math.min(1,video.duration*.1)}
          else finish();
        };
        video.src=url;
      });
    }finally{
      video.onloadeddata=video.onseeked=video.onerror=null;
      video.removeAttribute('src');video.load();URL.revokeObjectURL(url);
    }
  }
  async function thumbnail(doc,bytes){
    const format=ext(doc);
    try{
      if(textFormats.has(format)){
        const raw=new TextDecoder().decode(bytes.subarray(0,4096));
        return {url:'',text:raw.replace(/^[#>*\x60 -]+/gm,'').replace(/\s+/g,' ').trim().slice(0,96)};
      }
      if(Object.hasOwn(images,format)){
        const image=await createImageBitmap(new Blob([bytes],{type:images[format]}));
        try{return capture(image,image.width,image.height)}finally{image.close()}
      }
      if(Object.hasOwn(movies,format))return await videoPoster(bytes,movies[format]);
      if(format==='pdf'){
        const loader=await loadPdf(bytes);
        try{
          const pdf=await loader.promise,page=await pdf.getPage(1);
          const {canvas,render}=pdfCanvas(page,300);await render.promise;
          return capture(canvas,canvas.width,canvas.height);
        }finally{await loader.destroy()}
      }
    }catch{/* Leave the file-type icon visible when a poster is unavailable. */}
    return null;
  }
  return {mount,canLeave,dispose,thumbnail,isDirty,cancelEdit:()=>current?.cancelEdit?.(),currentId:()=>current?.id||null};
})();
