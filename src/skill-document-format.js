'use strict';
const SkillDocumentFormat=(()=>{
  const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
  const reserved=/^(?:con|prn|nul|aux|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(?:\.|$)/i;
  const forbidden=/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/u;
  const special=/^(?:desktop\.ini|autorun\.inf|thumbs\.db)$|\.(?:lnk|url|scf|library-ms|search-ms|settingcontent-ms|website|desktop)$/i;
  function safeName(name){
    return typeof name==='string'&&name.length>0&&name.length<=180&&name===name.trim()&&!name.endsWith('.')&&
      !forbidden.test(name)&&!reserved.test(name)&&!special.test(name)&&name.isWellFormed();
  }
  function validateDocument(doc){
    if(!doc||!safeName(doc.name)||!validHash(doc.sha256)||!Number.isSafeInteger(doc.size)||doc.size<0||doc.size>64*1024*1024||
       Object.keys(doc).some(k=>!['name','sha256','size'].includes(k)))
      throw Error('技能文档信息无效。请使用不含特殊字符的文件名（最多 180 字符），文件不能超过 64 MiB。');
  }
  return {safeName,validateDocument};
})();
if(typeof module!=='undefined')module.exports=SkillDocumentFormat;
