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
  const entryId=await evaluate('teamArchive().entries[0].id');
  const treeEntry='.ar-tree [data-ar-kind="entry"][data-ar-id="'+entryId+'"]';
  const entryVisible=()=>evaluate(`Boolean(board.querySelector('${treeEntry}')?.getClientRects().length)`);
  const toggleFolder=id=>evaluate(`board.querySelector('.ar-tree [data-ar-fold="${id}"]').click()`);
  await action('open-folder');
  if(await evaluate(`board.querySelector('.ar-tree [data-ar-fold="${parent}"]').getAttribute('aria-expanded')==='false'`))await toggleFolder(parent);
  const leafExpanded=await evaluate(`board.querySelector('.ar-tree [data-ar-fold="${child}"]')?.getAttribute('aria-expanded')`);
  assert.ok(['true','false'].includes(leafExpanded),'a folder containing only records can expand');
  if(leafExpanded==='false')await toggleFolder(child);
  assert.equal(await entryVisible(),true,'expanded leaf reveals its record');
  await toggleFolder(child);
  assert.equal(await entryVisible(),false,'collapsing a leaf hides its record');
  await toggleFolder(child);
  await evaluate(`{const item=board.querySelector('${treeEntry}');(item.matches('button')?item:item.querySelector('button')).click()}`);
  assert.deepEqual(await evaluate(`[recordFolder,board.querySelector('.ar-row.is-selected')?.dataset.arId,
    board.querySelector('.ar-preview:not([hidden])')?.dataset.entry,dialog.open]`),[child,entryId,entryId,false],
    'selecting a record in the tree opens its folder and preview');
  await action('open-folder',child);
  assert.ok(await evaluate("board.querySelector('.ar-preview').hidden"));
  await evaluate("board.querySelector('.ar-row [data-ar-select]').click()");
  assert.deepEqual(await evaluate(`(()=>{const pane=board.querySelector('.ar-preview');return [
    !pane.hidden,pane.querySelector('h3').textContent,pane.querySelector('.ar-preview-body').textContent,
    pane.querySelector('summary').textContent,pane.querySelector('[data-record=download]').dataset.id===teamArchive().entries[0].files[0]
  ]})()`),[true,'演示团队获得展览奖','展览成果记录','展览材料.md',true]);
  await evaluate("board.querySelector('.ar-row [data-ar-select]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));board.querySelector('.ar-preview-file summary').click()");
  await waitFor("board.querySelector('[data-ar-text]').textContent==='团队附件正文'");
  assert.ok(await evaluate("!dialog.open&&board.querySelector('.ar-preview-file').open"));
  const layout=await evaluate(`(()=>{const section=board.querySelector('.ar-records'),pane=section.querySelector('.ar-preview');
    const list=section.querySelector('.ar-files-pane'),tree=section.querySelector('.ar-tree');
    const sizes=[section.clientWidth,620,360].map(width=>{
      section.style.maxWidth=width+'px';
      const p=pane.getBoundingClientRect(),l=list.getBoundingClientRect(),t=tree.getBoundingClientRect();
      return section.scrollWidth<=section.clientWidth+1&&p.height>100&&l.height>50&&t.height>0&&
        (section.clientWidth>720?p.left>=l.right-1:p.top>=l.bottom-1);
    });section.style.removeProperty('max-width');return sizes})()`);
  assert.deepEqual(layout,[true,true,true],'preview beside the list on desktop and below on narrower workspaces');
  await evaluate("board.querySelector('.ar-preview [data-record=edit]').click()");
  assert.ok(await evaluate("dialog.open&&dialog.querySelector('#ar-editor').elements.body.value==='展览成果记录'"));
  await evaluate("dialog.querySelector('[data-act=cancel]').click();board.querySelector('.ar-preview [data-ar-close]').click()");
  assert.ok(await evaluate("board.querySelector('.ar-preview').hidden&&document.activeElement.matches('[data-ar-select]')"));
  await action('new');await submit('A 空白履历');
  const otherId=await evaluate("teamArchive().entries.find(r=>r.name==='A 空白履历').id");
  assert.ok(await evaluate("board.querySelector('.ar-preview-body').textContent.includes('尚未填写正文')"));
  for(const date of ['2024','2024-06','2024-06-02']){
    await evaluate(`(async()=>{const archive=structuredClone(teamArchive()),item=archive.entries.find(r=>r.id==='${otherId}');
      item.date='${date}';delete item.members;await commitTeamArchive(archive);render();
      board.querySelector('.ar-preview [data-record=edit]').click()})()`);
    assert.deepEqual(await evaluate("{const d=dialog.querySelector('[name=date]');[d.value,d.type]}"),[date,date.length===10?'date':'text']);
    await submit('A 空白履历',"f.elements.body.value='已核对材料';");
    assert.equal(await evaluate(`teamArchive().entries.find(r=>r.id==='${otherId}').date`),date);
  }
  await evaluate(`{const current=board.querySelector('.ar-row[data-ar-id="${otherId}"]');
    const key=current.previousElementSibling?'ArrowUp':'ArrowDown';
    current.querySelector('button').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))}`);
  assert.equal(await evaluate("board.querySelector('.ar-preview').dataset.entry"),entryId);
  await evaluate(`(async()=>{const original=window.confirm;try{window.confirm=()=>true;
    board.querySelector('.ar-row[data-ar-id="${otherId}"] [data-ar-select]').click();await deleteArchiveItem('entry','${otherId}')
  }finally{window.confirm=original}})()`);
  assert.ok(await evaluate("board.querySelector('.ar-preview').hidden"));
  const drag=async(kind,id,to)=>{
    return evaluate(`(()=>{
      const src=board.querySelector('.ar-explorer [data-ar-kind="${kind}"][data-ar-id="${id}"]');
      const dest=board.querySelector('.ar-tree [data-ar-dest="${to}"]'),dt=new DataTransfer();
      const emit=(el,type)=>{const e=new DragEvent(type,{dataTransfer:dt,bubbles:true,cancelable:true});el.dispatchEvent(e);return e.defaultPrevented};
      emit(src,'dragstart');const accepts=emit(dest,'dragover');emit(dest,'drop');emit(src,'dragend');
      return accepts;
    })()`);
  };
  assert.equal(await drag('folder',parent,child),false,'folder cannot become its descendant');
  assert.equal(await drag('entry',entryId,''),true,'drag the record to the root');
  await waitFor('teamArchive().entries[0].folder===null');
  assert.ok(await evaluate("board.querySelector('.ar-preview').hidden"));
  await action('open-folder');
  assert.equal(await entryVisible(),true,'records moved to the root appear in the tree');
  await evaluate("board.querySelector('.ar-row[data-ar-kind=entry]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:160,clientY:260}));board.querySelector('[data-ar-command=move]').click()");
  assert.ok(await evaluate("!dialog.querySelector('.ar-move-tree').textContent.includes('演示团队获得展览奖')"),'move destinations show folders only');
  await evaluate(`dialog.querySelector('[data-ar-pick="${parent}"]').click();dialog.querySelector('#ar-organize').requestSubmit()`);
  await waitFor('!dialog.open');assert.equal(await evaluate('teamArchive().entries[0].folder'),parent);
  const treeChild='.ar-tree [data-ar-kind="folder"][data-ar-id="'+child+'"]';
  const visibleChildren=()=>evaluate(`['${treeChild}','${treeEntry}'].map(s=>!!board.querySelector(s)?.getClientRects().length)`);
  assert.deepEqual(await visibleChildren(),[true,true],'expanded directory shows both its subfolder and its record');
  await toggleFolder(parent);assert.deepEqual(await visibleChildren(),[false,false]);
  await toggleFolder(parent);assert.deepEqual(await visibleChildren(),[true,true]);
  await action('open-folder');await evaluate("{const search=board.querySelector('#ar-search');search.value='展览材料.md';search.dispatchEvent(new Event('input',{bubbles:true}))}");
  assert.ok(await evaluate("board.querySelector('#ar-rows').textContent.includes('演示团队获得展览奖')"));
  await evaluate("{board.querySelector('#ar-rows [data-ar-select]').dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true}));const form=dialog.querySelector('#ar-organize');form.elements.name.value='演示团队展览获奖';form.requestSubmit()}");
  await waitFor('!dialog.open');assert.equal(await evaluate('teamArchive().entries[0].name'),'演示团队展览获奖');
  await evaluate("board.querySelector('[data-act=archive-tab][data-id=home]').click()");
  await evaluate("board.querySelector('.ar-featured [data-record=preview]').click()");
  assert.equal(await evaluate("board.querySelector('.ar-preview').dataset.entry"),entryId);
  assert.equal(await evaluate("recordFolder"),parent);
  await evaluate("board.querySelector('[data-act=archive-tab][data-id=home]').click()");
  await evaluate("board.querySelector('[data-act=archive-assistant]').click()");
  assert.ok(await evaluate("agentPane.open&&!document.querySelector(':modal')&&!!agentPane.querySelector('#archive-agent-input')"));
  const before=await evaluate('window.leader.state().value.revision');
  // Drive extraction, planning and confirmation through IPC using a temporary smoke profile.
  const previousFetch=globalThis.fetch;
  let writing=false,original;
  const requiredName='展览材料.md';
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
      if(selected.filename===inputs[1].name&&extractionCalls.length===2)throw Error('fixture network interruption');
      return answer({facts:[inputs.find(f=>f.name===selected.filename)?.fact||'团队展览材料'],uncertainties:[]});
    }
    plans.push(selected);planPrompts.push(messages[0].content);
    if(plans.length===1)return answer({},'length');
    if(writing&&!selected.materials.some(m=>m.id===original)){
      assert.ok(selected.allowOriginalLookup);return answer({needOriginals:[original]});
    }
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
    await waitFor("!agentPane.querySelector('#archive-send').disabled&&agentPane.querySelector('#agent-status').textContent.includes('连接中断')");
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
    await evaluate("board.querySelector('.ar-featured [data-record=preview]').click();board.querySelector('.ar-preview [data-record=edit]').click()");
    assert.ok(await evaluate("dialog.matches(':modal')&&!!dialog.querySelector('#ar-editor')&&agentPane.open"));
    await evaluate("dialog.querySelector('[data-act=cancel]').click()");
    await waitFor("!dialog.open");
    await evaluate("board.querySelector('[data-act=archive-tab][data-id=home]').click()");
    await evaluate("document.querySelector('#agent-dock-hide').click()");
    assert.ok(await evaluate("!document.querySelector('#agent-dock').getClientRects().length&&!!document.querySelector('#agent-dock-reopen').getClientRects().length"));
    await evaluate("document.querySelector('#agent-dock-reopen').click()");
    assert.equal(await evaluate("document.querySelector('#agent-dock').getBoundingClientRect().width"),width);
    assert.equal(await evaluate("agentPane.querySelector('#archive-agent-input').value"),instruction);
    assert.equal(await evaluate("agentPane.querySelectorAll('.attachment-chip').length"),inputs.length);
    assert.deepEqual(extractionCalls.map(c=>c.filename),inputs.map(f=>f.name));
    assert.equal(plans.length,0);
    await evaluate("agentPane.querySelector('#archive-send').click()");
    await waitFor("!!agentPane.querySelector('#archive-apply')");
    assert.deepEqual(extractionCalls.map(c=>c.filename),[inputs[0].name,inputs[1].name,inputs[1].name]);
    assert.equal(plans.length,2);
    assert.doesNotMatch(planPrompts[0],/上次输出/);assert.match(planPrompts[1],/上次输出/);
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
    original='file:'+snapshot.model.archive.files.find(f=>f.name===requiredName).id;writing=true;
    await evaluate(`{board.querySelector('[data-act=archive-assistant]').click();
      const mode=agentPane.querySelector('#archive-mode'); mode.value='write'; mode.dispatchEvent(new Event('change'));
      agentPane.querySelector('#archive-format').value='xlsx';agentPane.querySelector('#archive-agent-input').value='列出成果';agentPane.querySelector('#archive-send').click()}`);
    await waitFor("!!agentPane.querySelector('#archive-export')");
    assert.ok(await evaluate("!agentPane.querySelector('#archive-apply')"));
    await evaluate("agentPane.querySelector('#archive-export').click()");
    await waitFor("agentPane.querySelector('#agent-status').textContent.includes('已导出')");
    const after=await evaluate('window.leader.state().value');
    assert.equal(after.revision,snapshot.revision);assert.deepEqual(after.model.archive,snapshot.model.archive);
    assert.equal(plans.length,4);assert.ok(plans.at(-1).albums.some(row=>row.name==='智能体资料归类'));
    assert.equal(extractionCalls.filter(c=>c.filename===requiredName).length,1);
    assert.ok(plans.at(-1).materials.some(m=>m.id===original&&m.text.includes('团队展览材料')));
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
