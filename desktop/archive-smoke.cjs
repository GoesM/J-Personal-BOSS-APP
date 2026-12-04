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
  assert.ok(await evaluate("agentPane.open&&!document.querySelector(':modal')&&!!agentPane.querySelector('#archive-agent-input')"));
  const before=await evaluate('window.leader.state().value.revision');
  // Drive extraction, planning and confirmation through IPC using a temporary smoke profile.
  const previousFetch=globalThis.fetch;
  let writing=false;
  const inputs=[
    {name:'成果通知.txt',raw:'材料正文甲，附活动流程',fact:'获评展览奖'},
    {name:'归档清单.txt',raw:'材料正文乙，附登记清单',fact:'登记号 A-031'}
  ];
  const instruction='根据两份附件创建一条履历，并新建智能体资料归类相册';
  const createAlbum={kind:'album',action:'create',id:'new:showcase',data:{name:'智能体资料归类'},sources:[]};
  const extractionCalls=[],plans=[],planPrompts=[];
  const answer=(value,reason='stop')=>({ok:true,json:async()=>({usage:{total_tokens:15},choices:[{finish_reason:reason,message:{content:JSON.stringify(value)}}]})});
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'https://archive-smoke.invalid/v1/chat/completions');
    const messages=JSON.parse(options.body).messages;
    const selected=JSON.parse(messages.at(-1).content);
    if(selected.filename){
      extractionCalls.push(selected);
      if(selected.filename===inputs[1].name&&extractionCalls.length===2)return answer({},'length');
      return answer({facts:[inputs.find(f=>f.name===selected.filename).fact],uncertainties:[]});
    }
    plans.push(selected);planPrompts.push(messages[0].content);
    if(plans.length===1)return answer({},'length');
    if(writing)return answer({reply:'请核对文档。',operations:[{...createAlbum,id:'new:ignored',data:{name:'写作时应当被忽略'}}],document:{title:'展览清单',body:'事项\t成果\n展览\t入选',fields:{},sources:[selected.entries[0].source]}});
    const sources=selected.materials.map(m=>m.id);
    const entry={kind:'entry',action:'create',id:'new:award',data:{name:'展览登记',body:'获评展览奖，登记号 A-031',files:sources},sources};
    return answer({reply:'拟归档展览成果并建立相册。',operations:[entry,createAlbum]});
  };
  try{
    await evaluate("api('configure',{base:'https://archive-smoke.invalid/v1',model:'fixture',key:'offline-fixture'})");
    await evaluate(`{const files=new DataTransfer(),picker=agentPane.querySelector('#archive-materials');
      for(const {name,raw} of ${JSON.stringify(inputs)})files.items.add(new File([raw],name,{type:'text/plain'}));
      picker.files=files.files;picker.dispatchEvent(new Event('change',{bubbles:true}));
      agentPane.querySelector('#archive-agent-input').value=${JSON.stringify(instruction)};agentPane.querySelector('#archive-send').click()}`);
    await waitFor("!agentPane.querySelector('#archive-send').disabled&&agentPane.querySelector('#agent-status').textContent.includes('length')");
    assert.ok(await evaluate("agentPane.querySelector('.archive-batch-progress').textContent.includes('1 / 2')"));
    assert.equal(await evaluate("agentPane.querySelector('#archive-agent-input').value"),instruction);
    assert.equal(await evaluate("agentPane.querySelectorAll('.attachment-chip').length"),inputs.length);
    assert.equal(await evaluate("!!agentPane.querySelector('#archive-apply')"),false);
    assert.equal(await evaluate('window.leader.state().value.revision'),before);
    const resizedWidth=await evaluate(`(()=>{
      const dock=document.querySelector('#agent-dock'),grip=document.querySelector('#agent-dock-grip');
      const left=board.getBoundingClientRect(),right=dock.getBoundingClientRect();
      if(left.width<=0||right.width<=0||left.right>right.left+1||document.querySelector(':modal'))throw Error('Expected side-by-side workspace and assistant');
      grip.focus();grip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
      return dock.getBoundingClientRect().width-right.width;
    })()`);
    assert.ok(resizedWidth>0,'Keyboard widens the right chat pane');
    const width=await evaluate("document.querySelector('#agent-dock').getBoundingClientRect().width");
    await evaluate("board.querySelector('.ar-featured [data-record=edit]').click()");
    assert.ok(await evaluate("dialog.matches(':modal')&&!!dialog.querySelector('#ar-editor')&&agentPane.open"));
    await evaluate("dialog.querySelector('[data-act=cancel]').click()");
    await waitFor("!dialog.open");
    await evaluate("document.querySelector('#agent-dock-hide').click()");
    assert.ok(await evaluate("!document.querySelector('#agent-dock').getClientRects().length&&!!document.querySelector('#agent-dock-reopen').getClientRects().length"));
    await evaluate("document.querySelector('#agent-dock-reopen').click()");
    assert.equal(await evaluate("document.querySelector('#agent-dock').getBoundingClientRect().width"),width);
    assert.equal(await evaluate("agentPane.querySelector('#archive-agent-input').value"),instruction);
    assert.equal(await evaluate("agentPane.querySelectorAll('.attachment-chip').length"),inputs.length);
    assert.deepEqual(extractionCalls.map(c=>c.filename),inputs.map(f=>f.name));
    assert.equal(plans.length,0);
    await evaluate("agentPane.querySelector('#archive-send').click()");
    await waitFor("!agentPane.querySelector('#archive-send').disabled&&agentPane.querySelector('#archive-send').textContent==='精简汇总'");
    assert.ok(await evaluate("agentPane.querySelector('.archive-batch-progress').textContent.includes('2 / 2')"));
    assert.equal(await evaluate("agentPane.querySelector('#archive-agent-input').value"),instruction);
    assert.equal(await evaluate("agentPane.querySelectorAll('.attachment-chip').length"),inputs.length);
    assert.equal(await evaluate("!!agentPane.querySelector('#archive-apply')"),false);
    assert.equal(await evaluate('window.leader.state().value.revision'),before);
    assert.equal(plans.length,1);
    await evaluate("agentPane.querySelector('#archive-send').click()");
    await waitFor("!!agentPane.querySelector('#archive-apply')");
    assert.deepEqual(extractionCalls.map(c=>c.filename),[inputs[0].name,inputs[1].name,inputs[1].name]);
    assert.equal(plans.length,2);
    assert.doesNotMatch(planPrompts[0],/精简汇总/);assert.match(planPrompts[1],/精简汇总/);
    const plan=plans[1];assert.deepEqual(plan.materials,plans[0].materials);
    assert.ok(plan.entries.some(row=>row.name==='演示团队展览获奖'));
    for(const f of inputs){
      const m=plan.materials.find(m=>m.name===f.name);
      assert.ok(m.text.includes(f.fact));assert.deepEqual(m.images,[]);assert.deepEqual(m.files,[]);
      assert.ok(!JSON.stringify(plan).includes(f.raw));
    }
    assert.equal(await evaluate("agentPane.querySelectorAll('#archive-apply').length"),1);
    assert.deepEqual(await evaluate("Array.from(agentPane.querySelectorAll('.archive-review-group h3'),el=>el.textContent.trim()).sort()"),['团队履历','相册与照片']);
    assert.equal(await evaluate("agentPane.querySelectorAll('[data-change]:checked').length"),2);
    assert.equal(await evaluate('window.leader.state().value.revision'),before);
    await evaluate("agentPane.querySelector('#archive-apply').click()");
    await waitFor('window.leader.state().value.revision>'+before);
    assert.ok(await evaluate("window.leader.state().value.model.archive.albums.some(a=>a.name==='智能体资料归类')"));
    const snapshot=await evaluate("window.leader.state().value");
    assert.equal(snapshot.revision,before+1);
    const saved=await evaluate(`(async()=>{const row=teamArchive().entries.find(e=>e.name==='展览登记');
      return Promise.all(row.files.map(async id=>new TextDecoder().decode(await archiveRead(id))))})()`);
    assert.deepEqual(saved,inputs.map(f=>f.raw));
    writing=true;
    await evaluate(`{board.querySelector('[data-act=archive-assistant]').click();
      const mode=agentPane.querySelector('#archive-mode'); mode.value='write'; mode.dispatchEvent(new Event('change'));
      agentPane.querySelector('#archive-format').value='xlsx';agentPane.querySelector('#archive-agent-input').value='列出成果';agentPane.querySelector('#archive-send').click()}`);
    await waitFor("!!agentPane.querySelector('#archive-export')");
    assert.ok(await evaluate("!agentPane.querySelector('#archive-apply')"));
    await evaluate("agentPane.querySelector('#archive-export').click()");
    await waitFor("agentPane.querySelector('#agent-status').textContent.includes('已导出')");
    const after=await evaluate('window.leader.state().value');
    assert.equal(after.revision,snapshot.revision);assert.deepEqual(after.model.archive,snapshot.model.archive);
    assert.equal(plans.length,3);assert.ok(plans[2].albums.some(row=>row.name==='智能体资料归类'));
    const fs=require('node:fs'),path=require('node:path');
    const zip=require('../node_modules/fflate/umd/index.js').unzipSync(fs.readFileSync(path.join(after.dir,'展览清单.xlsx')));
    assert.ok(new TextDecoder().decode(zip['xl/worksheets/sheet1.xml']).includes('入选'));
  }finally{
    globalThis.fetch=previousFetch;
    await evaluate("api('configure',{base:'https://api.deepseek.com',model:'deepseek-flash',clear:true})");
    await evaluate("document.querySelector('#agent-dock-hide').click()");
  }

}
module.exports={run};
