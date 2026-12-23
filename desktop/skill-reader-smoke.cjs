'use strict';
const assert=require('node:assert/strict');
const {compose}=require('./archive-documents.cjs');

async function run(win){
  const evaluate=code=>win.webContents.executeJavaScript(code);
  const test=fn=>evaluate('('+fn.toString()+')()');
  const mount=async ext=>{
    const bytes=compose(ext,'文档测试','示例正文\t预览\n第二行');
    return evaluate("SkillReader.mount(document.getElementById('test-reader'),{id:'test',doc:{name:'示例."+ext+"'},bytes:Uint8Array.from(atob('"+Buffer.from(bytes).toString('base64')+"'),c=>c.charCodeAt(0))});document.querySelector('#test-reader .sr-view').textContent");
  };
  try{
    await test(()=>{
      const host=document.createElement('div');
      host.id='test-reader';host.style.cssText='position:fixed;right:0;top:0;width:414px;height:550px;background:white;z-index:80';
      document.body.append(host);
    });
    for(const ext of ['docx','xlsx','pptx'])assert.match(await mount(ext),/示例正文/,ext+' preview');
    const draft=await test(async()=>{
      const host=document.getElementById('test-reader'),doc={name:'文档.md'};
      const bytes=new TextEncoder().encode('\uFEFF# 技能笔记\r\n\r\n<script>1</script> ![离线](https://example.invalid/x) [远端](https://example.invalid/)\r\n');
      let saved;
      SkillReader.mount(host,{id:'md',doc,bytes,save:async data=>{saved=data;return true}});
      const heading=host.querySelector('h1')?.textContent;
      const live=!!host.querySelector('a,img,script,iframe,object');
      host.querySelector('button').click();
      const editor=host.querySelector('textarea');editor.value='更新\n正文';editor.dispatchEvent(new Event('input'));
      const dirty=SkillReader.isDirty();
      editor.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}));
      await Promise.resolve();
      return [heading,live,dirty,SkillReader.isDirty(),new TextDecoder('utf-8',{ignoreBOM:true}).decode(saved)];
    });
    assert.deepEqual(draft,['技能笔记',false,true,false,'\uFEFF更新\r\n正文']);
    const failed=await test(async()=>{
      const host=document.getElementById('test-reader');
      const saved=host.querySelector('p')?.textContent;
      SkillReader.mount(host,{id:'txt',doc:{name:'空白.txt'},bytes:new Uint8Array(),save:async()=>false});
      const editor=host.querySelector('textarea');editor.value='保留的草稿';editor.dispatchEvent(new Event('input'));
      host.querySelector('button.primary').click();await Promise.resolve();
      const retry=SkillReader.isDirty()&&editor.value==='保留的草稿';
      SkillReader.dispose();
      SkillReader.mount(host,{id:'none',doc:{name:'其他格式.unknown'},bytes:new Uint8Array()});
      return [saved,retry,host.querySelector('.sr-notice')?.textContent.includes('原文件')];
    });
    assert.deepEqual(failed,['更新\n正文',true,true]);
    const png=await test(async()=>{
      const host=document.getElementById('test-reader'),doc={name:'示例.png'},canvas=document.createElement('canvas');
      canvas.width=200;canvas.height=120;canvas.getContext('2d').fillRect(1,1,50,50);
      const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
      SkillReader.mount(host,{id:'png',doc,bytes});
      await host.querySelector('img').decode();
      const poster=await SkillReader.thumbnail(doc,bytes);
      host.querySelector('button:last-child').click();
      return [poster.url.startsWith('data:image/jpeg'),host.querySelector('img').style.width];
    });
    assert.deepEqual(png,[true,'250px']);
    const pdf=await win.webContents.printToPDF({printBackground:true});
    assert.ok(pdf.length>500);
    await evaluate("window.readerTestPdf=Uint8Array.from(atob('"+pdf.toString('base64')+"'),c=>c.charCodeAt(0));true");
    const pdfResult=await test(async()=>{
      const c=await window.leader.readerAsset('cmaps','UniGB-UTF16-H.bcmap');
      const f=await window.leader.readerAsset('standard_fonts','LiberationSans-Regular.ttf');
      if(!c?.length||!f?.length)throw Error('PDF 字体资源缺失。');
      const host=document.getElementById('test-reader'),doc={name:'示例.pdf'},bytes=window.readerTestPdf;
      SkillReader.mount(host,{id:'pdf',doc,bytes});
      const deadline=Date.now()+9000;
      while(!host.querySelector('.sr-page')){
        if(Date.now()>deadline)throw Error('PDF rendering failed: '+host.textContent.slice(0,120));
        await new Promise(res=>setTimeout(res,50));
      }
      const poster=await SkillReader.thumbnail(doc,bytes);
      return [host.querySelector('.sr-page').width>20,poster?.url.startsWith('data:image/jpeg')];
    });
    assert.deepEqual(pdfResult,[true,true]);
    console.log('PASS skill reader: Office, Markdown, save, image zoom, local PDF worker and thumbnails');
  }finally{
    await test(()=>{SkillReader.dispose();document.getElementById('test-reader')?.remove();delete window.readerTestPdf});
  }
}
module.exports={run};
