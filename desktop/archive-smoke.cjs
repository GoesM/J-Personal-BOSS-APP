'use strict';
const assert=require('node:assert/strict');

async function run(evaluate,waitFor){
  const action=(name,id='')=>evaluate('board.querySelector('+JSON.stringify('[data-record="'+name+'"]'+(id?'[data-id="'+id+'"]':''))+').click()');
  async function submit(name,extra=''){
    await evaluate(`{const f=dialog.querySelector('#ar-editor');f.elements.name.value=${JSON.stringify(name)};${extra} f.requestSubmit()}`);
    await waitFor('!dialog.open');
  }
  await evaluate("board.querySelector('[data-act=archive-tab]').click(); board.querySelector('[data-act=archive-tab][data-id=records]').click()");
  await action('folder-new');await submit('研究成果');
  const parent=await evaluate('teamArchive().folders[0].id');
  await action('open-folder',parent);await action('folder-new');await submit('年度成果');
  const child=await evaluate('teamArchive().folders[1].id');
  await action('open-folder',child);await action('new');
  await submit('演示团队获得展览奖',`const dt=new DataTransfer();dt.items.add(new File(['团队附件正文'],'展览材料.md',{type:'text/markdown'}));f.elements.files.files=dt.files;
    f.elements.body.value='展览成果记录';f.elements.featured.checked=true;`);
  const stored=await evaluate(`(async()=>{const r=teamArchive().entries[0];return {name:r.name,path:archivePath(r.folder).map(f=>f.name),
    file:new TextDecoder().decode(await archiveRead(r.files[0])),downloaded:await archiveDownload(r.files[0])}})()`);
  assert.deepEqual(stored,{name:'演示团队获得展览奖',path:['研究成果','年度成果'],file:'团队附件正文',downloaded:true});
  await action('open-folder');await evaluate("{const search=board.querySelector('#ar-search');search.value='展览材料.md';search.dispatchEvent(new Event('input',{bubbles:true}))}");
  assert.ok(await evaluate("board.querySelector('#ar-rows').textContent.includes('演示团队获得展览奖')"));
  await action('edit');await submit('演示团队展览获奖',`f.elements.parent.value=${JSON.stringify(parent)};`);
  await evaluate("board.querySelector('[data-act=archive-tab][data-id=home]').click()");
  assert.ok(await evaluate("!!board.querySelector('.ar-featured [data-record=edit]')"));
  await evaluate("board.querySelector('[data-act=archive-assistant]').click()");
  assert.ok(await evaluate("dialog.open&&dialog.innerText.includes('档案')"));
  const before=await evaluate('window.leader.state().value.revision');
  // Exercise both IPC routes against a deterministic transport in the temporary smoke profile.
  const previousFetch=globalThis.fetch;
  let writing=false;
  const createAlbum={kind:'album',action:'create',id:'new:showcase',data:{name:'智能体资料归类'},sources:[]};
  let calls=0;
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'https://archive-smoke.invalid/v1/chat/completions');
    calls++;
    const prompt=JSON.parse(options.body).messages.at(-1).content;
    const selected=JSON.parse(prompt);
    assert.ok(selected.entries.some(row=>row.name==='演示团队展览获奖'));
    if(writing)assert.ok(selected.albums.some(row=>row.name==='智能体资料归类'));
    const result=writing?{reply:'请核对文档。',operations:[{...createAlbum,id:'new:ignored',data:{name:'写作时应当被忽略'}}],document:{title:'展览清单',body:'事项\t成果\n展览\t入选',fields:{},sources:[selected.entries[0].source]}}:
      {reply:'拟新建相册。',operations:[createAlbum],document:null};
    return {ok:true,json:async()=>({usage:{total_tokens:15},choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]})};
  };
  try{
    await evaluate("api('configure',{base:'https://archive-smoke.invalid/v1',model:'fixture',key:'offline-fixture'})");
    await evaluate("dialog.querySelector('#archive-agent-input').value='新建一个名为智能体资料归类的相册';dialog.querySelector('#archive-send').click()");
    await waitFor("!!dialog.querySelector('#archive-apply')");
    assert.equal(await evaluate('window.leader.state().value.revision'),before);
    await evaluate("dialog.querySelector('#archive-apply').click()");
    await waitFor("!dialog.open");
    assert.ok(await evaluate("window.leader.state().value.model.archive.albums.some(a=>a.name==='智能体资料归类')"));
    const snapshot=await evaluate("window.leader.state().value");
    writing=true;
    await evaluate(`{board.querySelector('[data-act=archive-assistant]').click();
      const mode=dialog.querySelector('#archive-mode'); mode.value='write'; mode.dispatchEvent(new Event('change'));
      dialog.querySelector('#archive-format').value='xlsx';dialog.querySelector('#archive-agent-input').value='列出成果';dialog.querySelector('#archive-send').click()}`);
    await waitFor("!!dialog.querySelector('#archive-export')");
    assert.ok(await evaluate("!dialog.querySelector('#archive-apply')"));
    await evaluate("dialog.querySelector('#archive-export').click()");
    await waitFor("dialog.querySelector('#agent-status').textContent.includes('已导出')");
    const after=await evaluate('window.leader.state().value');
    assert.equal(after.revision,snapshot.revision);assert.deepEqual(after.model.archive,snapshot.model.archive);
    assert.equal(calls,2);
    const fs=require('node:fs'),path=require('node:path');
    const zip=require('../node_modules/fflate/umd/index.js').unzipSync(fs.readFileSync(path.join(after.dir,'展览清单.xlsx')));
    assert.ok(new TextDecoder().decode(zip['xl/worksheets/sheet1.xml']).includes('入选'));
  }finally{
    globalThis.fetch=previousFetch;
    await evaluate("api('configure',{base:'https://api.deepseek.com',model:'deepseek-flash',clear:true})");
    await evaluate('dialog.close()');
  }

}
module.exports={run};
