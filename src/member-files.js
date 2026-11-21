'use strict';
// Spreadsheet values stay text, including phone numbers and identifiers.
const MemberFiles=(()=>{
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const local=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
  const direct=(node,name)=>[...node.children].filter(x=>x.localName===name);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  function xml(bytes){
    if(!bytes)throw Error('Office 文档缺少必要部件。');
    const text=decoder.decode(bytes);
    if(/<!DOCTYPE/i.test(text))throw Error('无法读取含外部文档定义的文件。');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(local(doc,'parsererror').length)throw Error('Office XML 格式无效。');
    return doc;
  }
  function unzip(bytes){
    let size=0;return fflate.unzipSync(bytes,{filter:file=>{
      size+=file.originalSize;if(size>64*1024*1024)throw Error('文件解压后超过 64 MB。');return true;
    }});
  }
  function csv(text,sep){
    const rows=[];let row=[],value='',quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++}else quoted=!quoted}
      else if(!quoted&&c===sep){row.push(value);value=''}
      else if(!quoted&&/[\r\n]/.test(c)){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);rows.push(row);row=[];value=''}
      else value+=c;
    }
    if(quoted)throw Error('表格引号未闭合。');
    if(row.length||value)rows.push([...row,value]);return rows;
  }
  function index(ref){let n=0;for(const l of ref.match(/^[A-Z]+/)[0])n=n*26+l.charCodeAt(0)-64;return n-1}
  function letter(col){let v=col+1,s='';while(v){v--;s=String.fromCharCode(65+v%26)+s;v=Math.floor(v/26)}return s}
  function sheetValues(doc,strings){
    return local(doc,'row').map(row=>{
      const cells=[];for(const c of direct(row,'c')){
        const v=local(c,'v')[0]?.textContent||'',type=c.getAttribute('t');
        cells[index(c.getAttribute('r'))]=type==='s'?strings[Number(v)]||'':type==='inlineStr'?local(c,'t').map(n=>n.textContent).join(''):v;
      }
      return {number:Number(row.getAttribute('r')),cells:Array.from(cells,x=>x||'')};
    });
  }
  async function read(file){
    if(!file||file.size>12*1024*1024)throw Error('请选择 12 MB 以内的文件。');
    const bytes=new Uint8Array(await file.arrayBuffer()),ext=file.name.split('.').pop().toLowerCase();
    if(['txt','md','tsv','csv'].includes(ext)){
      const text=decoder.decode(bytes);
      return {ext,text,rows:['csv','tsv'].includes(ext)?csv(text,ext==='csv'?',':'\t'):[]};
    }
    if(!['docx','xlsx'].includes(ext))throw Error('不支持此格式。可粘贴文字，或选择 TXT、MD、CSV、TSV、DOCX、XLSX。');
    const parts=unzip(bytes);
    if(ext==='docx'){
      const doc=xml(parts['word/document.xml']),tables=local(doc,'tbl');
      const sheets=tables.map((table,i)=>({name:'表格 '+(i+1),rows:direct(table,'tr').map((r,j)=>({
        number:j+1,cells:direct(r,'tc').map(cell=>local(cell,'t').map(t=>t.textContent).join(''))
      }))}));
      return {ext,parts,doc,sheets,text:local(doc,'p').map(p=>local(p,'t').map(t=>t.textContent).join('')).join('\n')};
    }
    const book=xml(parts['xl/workbook.xml']),rels=local(xml(parts['xl/_rels/workbook.xml.rels']),'Relationship');
    const strings=parts['xl/sharedStrings.xml']?local(xml(parts['xl/sharedStrings.xml']),'si').map(n=>local(n,'t').map(t=>t.textContent).join('')):[];
    const sheets=local(book,'sheet').map(s=>{
      const rel=rels.find(r=>r.getAttribute('Id')===s.getAttribute('r:id'));
      if(!rel||!rel.getAttribute('Type').endsWith('/worksheet'))return null;
      const key=decodeURIComponent(new URL(rel.getAttribute('Target'),'https://office.invalid/xl/workbook.xml').pathname.slice(1));
      const doc=xml(parts[key]),rows=sheetValues(doc,strings);
      return {key,name:s.getAttribute('name'),doc,rows};
    }).filter(Boolean);
    if(!sheets.length)throw Error('没有可读取的工作表。');
    return {ext,parts,sheets,text:sheets.map(s=>s.name+'\n'+s.rows.filter(r=>r.cells.some(Boolean)).map(r=>r.cells.join('\t')).join('\n')).join('\n')};
  }
  function writeTable(template,sheetIndex,headerRow,headers,mapping,records){
    if(!records.length||!mapping.some(Boolean))throw Error('请选择成员和至少一个输出字段。');
    const values=records.map(p=>mapping.map(id=>id?p[id]||'':''));
    if(template.ext==='docx'){
      const doc=template.doc.cloneNode(true),table=local(doc,'tbl')[sheetIndex];
      const rows=direct(table,'tr'),header=rows[headerRow-1],prototype=rows[headerRow]||header;
      const word=table.namespaceURI;
      const node=name=>doc.createElementNS(word,'w:'+name);
      function resetCell(cell,text){
        const para=direct(cell,'p')[0],run=para&&direct(para,'r')[0];
        const p=node('p'),r=node('r'),t=node('t');
        const pp=para&&direct(para,'pPr')[0],rp=run&&direct(run,'rPr')[0];
        if(pp)p.append(pp.cloneNode(true));if(rp)r.append(rp.cloneNode(true));
        t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
        t.textContent=text;r.append(t);p.append(r);
        for(const child of [...cell.children])if(child.localName!=='tcPr')child.remove();
        cell.append(p);
      }
      values.forEach((vals,i)=>{
        const existing=rows[headerRow+i],row=existing||prototype.cloneNode(true),cells=direct(row,'tc');
        if(cells.length!==headers.length||['vMerge','hMerge','gridSpan','tbl'].some(name=>local(row,name).length))
          throw Error('Word 数据区需要列数一致且无合并单元格的普通表格。');
        if(!existing){
          local(row,'tblHeader').forEach(el=>el.remove());
          for(const cell of cells)resetCell(cell,'');
          table.append(row);
        }
        vals.forEach((value,j)=>{
          if(!mapping[j])return;
          const cell=cells[j];
          if(local(cell,'t').some(t=>t.textContent.trim())||['drawing','fldChar','fldSimple','object'].some(n=>local(cell,n).length))throw Error('Word 模板的数据区已有内容，请使用空白行。');
          resetCell(cell,value);
        });
      });
      return fflate.zipSync({...template.parts,'word/document.xml':new TextEncoder().encode(new XMLSerializer().serializeToString(doc))});
    }
    if(template.ext!=='xlsx'){
      const sep=template.ext==='tsv'?'\t':',';
      const quote=x=>{let v=String(x??'');if(/^[\s]*[=+@-]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"'};
      return new TextEncoder().encode('\uFEFF'+[headers,...values].map(row=>row.map(quote).join(sep)).join('\r\n')+'\r\n');
    }
    const sheet=template.sheets[sheetIndex],doc=sheet.doc.cloneNode(true),data=local(doc,'sheetData')[0];
    const last=headerRow+values.length;
    if(last>1048576)throw Error('输出超过工作表行数上限。');
    const rows=new Map(direct(data,'row').map(r=>[Number(r.getAttribute('r')),r]));
    for(const merge of local(doc,'mergeCell')){
      const [a,b]=merge.getAttribute('ref').split(':');
      if(Number((b||a).match(/\d+/)[0])>headerRow&&Number(a.match(/\d+/)[0])<=last)throw Error('数据区含合并单元格，请使用每人一行的空白模板。');
    }
    const styleRow=rows.get(headerRow+1);
    values.forEach((vals,i)=>{
      const n=headerRow+i+1;let row=rows.get(n);
      if(!row){row=doc.createElementNS(ns,'row');row.setAttribute('r',n);data.insertBefore(row,direct(data,'row').find(r=>Number(r.getAttribute('r'))>n)||null)}
      vals.forEach((value,j)=>{
        if(!mapping[j])return;
        const ref=letter(j)+n;
        let c=direct(row,'c').find(c=>c.getAttribute('r')===ref);
        if(c&&(local(c,'f').length||local(c,'v').some(x=>x.textContent)||local(c,'t').some(x=>x.textContent)))throw Error(ref+' 已有值或公式，请选择空白模板。');
        if(!c){c=doc.createElementNS(ns,'c');c.setAttribute('r',ref);const style=styleRow&&direct(styleRow,'c').find(x=>index(x.getAttribute('r'))===j)?.getAttribute('s');if(style)c.setAttribute('s',style);
          row.insertBefore(c,direct(row,'c').find(x=>index(x.getAttribute('r'))>j)||null)}
        c.replaceChildren();c.setAttribute('t','inlineStr');
        const inline=doc.createElementNS(ns,'is'),t=doc.createElementNS(ns,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=value;inline.append(t);c.append(inline);
      });
    });
    const dimension=local(doc,'dimension')[0];
    if(dimension){const ref=dimension.getAttribute('ref').split(':');const end=ref.at(-1);dimension.setAttribute('ref',ref[0]+':'+letter(Math.max(index(end),headers.length-1))+Math.max(Number(end.match(/\d+/)[0]),last))}
    return fflate.zipSync({...template.parts,[sheet.key]:new TextEncoder().encode(new XMLSerializer().serializeToString(doc))});
  }
  return {read,writeTable};
})();
