'use strict';
const ArchiveDocs=(()=>{
  const utf=new TextEncoder(),read=new TextDecoder('utf-8',{fatal:true});
  const extensions=['docx','xlsx','pptx','txt','md'];
  const tokens=/\{\{\s*([^{}\r\n]{1,80}?)\s*\}\}/gu;
  const local=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
  function validField(name){if(['constructor','prototype','__proto__'].includes(name))throw Error('模板包含无效字段名。');return name}
  function scan(text){return [...text.matchAll(tokens)].map(m=>validField(m[1].trim()))}
  function parse(bytes){
    const text=read.decode(bytes);
    if(/<!DOCTYPE/i.test(text))throw Error('无法读取含外部定义的 Office 文件。');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(local(doc,'parsererror').length)throw Error('Office 文件 XML 无效。');
    return doc;
  }
  function zipParts(data){
    let total=0;return fflate.unzipSync(data,{filter:f=>{
      total+=f.originalSize;if(total>64*1024**2)throw Error('模板解压后超过 64 MB。');return true;
    }});
  }
  function paragraphs(ext,doc){
    const parents=ext==='xlsx'?[...local(doc,'si'),...local(doc,'is')]:local(doc,'p');
    return parents.map(p=>local(p,'t').filter(t=>!local(t,'t').length)).filter(parts=>parts.length);
  }
  // Apply from the end so token offsets still correspond to the original XML runs.
  function replaceRuns(runs,values){
    const text=runs.map(r=>r.textContent).join(''),offsets=[];let current=0;
    for(const run of runs){offsets.push(current);current+=run.textContent.length}
    for(const m of [...text.matchAll(tokens)].reverse()){
      const end=m.index+m[0].length,first=offsets.findLastIndex(n=>n<=m.index),last=offsets.findLastIndex(n=>n<end);
      const value=values[m[1].trim()]||'',before=runs[first].textContent.slice(0,m.index-offsets[first]),after=runs[last].textContent.slice(end-offsets[last]);
      runs[first].textContent=before+value+(first===last?after:'');
      runs[first].setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
      if(last!==first){for(let i=first+1;i<last;i++)runs[i].textContent='';runs[last].textContent=after}
    }
  }
  async function template(file){
    const ext=file.name.split('.').pop().toLowerCase();
    if(!extensions.includes(ext)||file.size>12*1024**2)throw Error('模板支持 DOCX、XLSX、PPTX、TXT、MD，每份最多 12 MB。');
    const bytes=new Uint8Array(await file.arrayBuffer()),fieldSet=new Set();
    if(['txt','md'].includes(ext)){
      const text=read.decode(bytes);scan(text).forEach(k=>fieldSet.add(k));
      if(!fieldSet.size)throw Error('请在纯文本模板待填写处加入 {{字段名}}。');
      return {ext,fields:[...fieldSet],name:file.name,fill:(_title,_body,values)=>utf.encode(text.replace(tokens,(_,k)=>values[k.trim()]||''))};
    }
    const supported={docx:/^word\/(document|header\d+|footer\d+)\.xml$/,xlsx:/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/,pptx:/^ppt\/slides\/slide\d+\.xml$/};
    const parts=zipParts(bytes),keys=Object.keys(parts).filter(k=>supported[ext].test(k));
    for(const k of keys){
      for(const runs of paragraphs(ext,parse(parts[k])))scan(runs.map(r=>r.textContent).join('')).forEach(key=>fieldSet.add(key));
    }
    if(fieldSet.size){
      if(fieldSet.size>180)throw Error('模板字段过多，请分批处理。');
      return {ext,name:file.name,fields:[...fieldSet],fill:(_title,_body,values)=>{
        const result={...parts};
        for(const k of keys){
          const doc=parse(parts[k]);for(const runs of paragraphs(ext,doc))replaceRuns(runs,values);
          result[k]=utf.encode(new XMLSerializer().serializeToString(doc));
        }
        return fflate.zipSync(result);
      }};
    }
    if(ext==='xlsx'||ext==='docx'){
      const parsed=await MemberFiles.read(file),choices=[];
      for(const [sheetIndex,sheet] of parsed.sheets.entries()){
        const header=sheet.rows.find(r=>r.cells.filter(v=>v?.trim()).length>=2);
        if(header&&header.cells.every(c=>c.trim())&&new Set(header.cells).size===header.cells.length)
          choices.push({sheetIndex,number:header.number,headers:header.cells,label:sheet.name+' · 第 '+header.number+' 行'});
      }
      if(choices.length){
        const result={ext,name:file.name,fields:[],choices,table:choices[0]};
        result.fill=(_title,body)=>{
          const {headers,sheetIndex,number}=result.table,rows=body.trim().split(/\r?\n/).map(r=>r.split('\t'));
          if(JSON.stringify(rows[0])!==JSON.stringify(headers)||rows.slice(1).some(r=>r.length!==headers.length))
            throw Error('请保留模板表头及列数，每个数据行用制表符分隔。');
          const keys=headers.map((_,i)=>'col'+i),values=rows.slice(1).map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]])));
          return MemberFiles.writeTable(parsed,sheetIndex,number,headers,keys,values);
        };
        return result;
      }
    }
    throw Error('未找到可填写位置。请在模板中用 {{标题}}、{{正文}} 或 {{字段名}} 标记位置，Word、Excel 也支持带有表头的空白表格。');
  }
  async function materials(files){
    // Extract editable PowerPoint text locally. Other Office files use the shared reader.
    const decks=files.filter(f=>/\.pptx$/i.test(f.name)),others=files.filter(f=>!decks.includes(f));
    const imageOriginals=[],result=await readMaterials(others,{maxText:Infinity,maxImages:Infinity,onImage:blob=>imageOriginals.push(blob)});
    for(const file of decks){
      const parts=zipParts(new Uint8Array(await file.arrayBuffer()));
      const slides=Object.keys(parts).filter(k=>/^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
      const text=slides.map((k,i)=>'第 '+(i+1)+' 页\n'+paragraphs('pptx',parse(parts[k])).map(r=>r.map(n=>n.textContent).join('')).join('\n')).join('\n');
      const media=Object.entries(parts).filter(([k])=>/^ppt\/media\/.*\.(jpe?g|png|webp|gif|bmp)$/i.test(k));
      if(!text.trim()&&!media.length)throw Error('没有读取到可用的幻灯片内容。');
      for(const [name,data] of media){
        const blob=new Blob([data]),image=await readMaterialImage(blob);if(!image)throw Error('无法读取幻灯片图片 '+name);
        result.images.push(image);imageOriginals.push(blob);
      }
      result.docs.push({file:file.name,text});
    }
    return {...result,imageOriginals};
  }
  return {template,materials,extensions};
})();
