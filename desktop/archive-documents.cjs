'use strict';
const fs=require('node:fs'),path=require('node:path');
const {zipSync,unzipSync,strToU8,strFromU8}=require('../node_modules/fflate/umd/index.js');
const rel='http://schemas.openxmlformats.org/package/2006/relationships';
const docRel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const ct='http://schemas.openxmlformats.org/package/2006/content-types';
const xml=s=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function basePackage(main,overrides){
  return {'[Content_Types].xml':strToU8('<Types xmlns="'+ct+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+overrides.map(([part,type])=>'<Override PartName="/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.'+type+'+xml"/>').join('')+'</Types>'),
    '_rels/.rels':strToU8('<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+docRel+'/officeDocument" Target="'+main+'"/></Relationships>')};
}
function word(title,lines){
  function paragraph(value,level){
    const size=level===1?34:level?27:22;
    return '<w:p><w:pPr><w:spacing w:after="'+(level?180:100)+'"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Microsoft YaHei"/><w:sz w:val="'+size+'"/>'+(level?'<w:b/><w:color w:val="493452"/>':'')+'</w:rPr><w:t xml:space="preserve">'+xml(value)+'</w:t></w:r></w:p>';
  }
  const parts=basePackage('word/document.xml',[['word/document.xml','wordprocessingml.document.main']]);
  const body=lines.map(line=>{const h=line.match(/^(#{1,6})\s+(.+)$/);return paragraph(h?h[2]:line,h?2:0)}).join('');
  parts['word/document.xml']=strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+paragraph(title,1)+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>');
  return zipSync(parts);
}
function excel(lines){
  const rows=lines.map(line=>line.split('\t')),cols=Math.max(...rows.map(row=>row.length));
  if(cols>256||rows.some(row=>row.some(v=>v.length>32767)))throw Error('请减少列数或单元格内文字后导出。');
  const main='xl/workbook.xml',sheet='xl/worksheets/sheet1.xml',ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const parts=basePackage(main,[[main,'spreadsheetml.sheet.main'],[sheet,'spreadsheetml.worksheet']]);
  parts[main]=strToU8('<workbook xmlns="'+ns+'" xmlns:r="'+docRel+'"><sheets><sheet name="团队履历" sheetId="1" r:id="rId1"/></sheets></workbook>');
  parts['xl/_rels/workbook.xml.rels']=strToU8('<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+docRel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  const colName=i=>{let name='';while(i){i--;name=String.fromCharCode(65+i%26)+name;i=Math.floor(i/26)}return name};
  const widths=Array.from({length:cols},(_,c)=>Math.min(72,Math.max(14,...rows.map(row=>(row[c]||'').length*1.8+3))));
  parts[sheet]=strToU8('<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>'+widths.map((w,c)=>'<col min="'+(c+1)+'" max="'+(c+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,c)=>'<c r="'+colName(c+1)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>');
  return zipSync(parts);
}
function slides(title,lines){
  const pages=[];let heading=title,rows=[],used=0;
  const add=()=>{if(rows.length){pages.push({heading,rows});rows=[];used=0}};
  for(const line of lines.filter(x=>x.trim())){
    const h=line.match(/^#{1,6}\s+(.+)$/);
    if(h){add();heading=h[1];continue}
    for(const piece of line.match(/.{1,160}/gu)||[]){
      const units=Math.ceil([...piece].reduce((n,c)=>n+(c.codePointAt(0)>255?2:1),0)/84)+.35;
      if(used+units>9)add();
      rows.push(piece);used+=units;
    }
  }
  add();if(!pages.length)pages.push({heading,rows:['']});
  if(pages.length>180)throw Error('幻灯片过多，请分段导出。');
  const p=unzipSync(fs.readFileSync(path.join(__dirname,'archive-slide.pptx')));
  const slide=strFromU8(p['ppt/slides/slide1.xml']),links=p['ppt/slides/_rels/slide1.xml.rels'];
  let pres=strFromU8(p['ppt/presentation.xml']),rels=strFromU8(p['ppt/_rels/presentation.xml.rels']),types=strFromU8(p['[Content_Types].xml']);
  const bodyParagraph=slide.match(/<a:p>(?:(?!<\/a:p>)[\s\S])*?ARCHIVE_BODY[\s\S]*?<\/a:p>/)?.[0];
  if(!bodyParagraph)throw Error('幻灯片母版无效。');
  pages.forEach(({heading,rows},i)=>{
    const n=i+1;
    p['ppt/slides/slide'+n+'.xml']=strToU8(slide.replace(bodyParagraph,()=>rows.map(row=>bodyParagraph.replace('ARCHIVE_BODY',()=>xml(row))).join('')).replace('ARCHIVE_TITLE',()=>xml(heading)));
    if(!i)return;
    p['ppt/slides/_rels/slide'+n+'.xml.rels']=links;
    pres=pres.replace('</p:sldIdLst>','<p:sldId id="'+(1000+n)+'" r:id="archiveSlide'+n+'"/></p:sldIdLst>');
    rels=rels.replace('</Relationships>','<Relationship Id="archiveSlide'+n+'" Type="'+docRel+'/slide" Target="slides/slide'+n+'.xml"/></Relationships>');
    types=types.replace('</Types>','<Override PartName="/ppt/slides/slide'+n+'.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>');
  });
  p['ppt/presentation.xml']=strToU8(pres);p['ppt/_rels/presentation.xml.rels']=strToU8(rels);p['[Content_Types].xml']=strToU8(types);
  return zipSync(p);
}
function compose(ext,title,body){
  if(typeof title!=='string'||!title.trim()||title.length>180||typeof body!=='string'||!body.trim()||body.length>100000)throw Error('请输入有效的文档标题和正文。');
  const lines=body.replace(/\r\n?/g,'\n').split('\n');
  if(lines.length>10000)throw Error('文档行数过多，请分批导出。');
  if(ext==='docx')return word(title,lines);
  if(ext==='xlsx')return excel(lines);
  if(ext==='pptx')return slides(title,lines);
  if(['txt','md'].includes(ext))return strToU8((ext==='md'?'# ':'')+title+'\r\n\r\n'+lines.join('\r\n')+'\r\n');
  throw Error('不支持的导出格式。');
}
module.exports={compose};
