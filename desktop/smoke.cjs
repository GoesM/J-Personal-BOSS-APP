'use strict';
const assert=require('node:assert/strict');
async function run(win,seedUsage){
  const evaluate=async code=>{
    if(process.env.LEADER_SMOKE_TRACE)console.log(code.trim().slice(0,95));
    try{return await win.webContents.executeJavaScript(code)}
    catch(err){
      const page=await win.webContents.executeJavaScript('document.body.innerText.slice(0,600)');
      throw Error(code+'\n'+page+'\n'+err.message);
    }
  };
  assert.equal(await evaluate('document.title'),'J人-团队APP');
  const click=(act,id)=>evaluate(`document.querySelector('[data-act="${act}"]${id?'[data-id="'+id+'"]':''}').click()`);
  const expectHeading=async title=>{
    const titles=await evaluate("Array.from(board.querySelectorAll('main header.page-heading h1'),el=>el.textContent)");
    assert.deepEqual(titles,[title]);
  };
  const expectArchiveHome=async()=>{
    await expectHeading('团队档案馆');
    assert.equal(await evaluate("board.querySelector('.ar-tabs [aria-current=page]')?.dataset.id"),'home');
  };
  async function expectExpandedHeader(group,parts){
    const result=await evaluate(`(()=>{
      const frame=board.querySelector(${JSON.stringify(group)});
      const original=frame.style.width;
      try{
        return [350,1050].every(width=>{
          frame.style.width=width+'px';
          const rect=frame.getBoundingClientRect(),zoom=rect.width/frame.offsetWidth;
          const header=frame.firstElementChild;
          const controls=header.querySelector('.frame-actions').getBoundingClientRect();
          const fits=part=>{
            const box=frame.querySelector(':scope > '+part).getBoundingClientRect();
            return Math.abs(box.left-rect.left)/zoom<16 && Math.abs(rect.right-box.right)/zoom<16;
          };
          return ${JSON.stringify(parts)}.every(fits) && Math.abs(rect.right-controls.right)/zoom<16;
        });
      }finally{frame.style.width=original}
    })()`);
    assert.ok(result,group+' should span narrow and wide inline frames');
  }
  const expectTaskCanvas=async title=>{
    await expectHeading(title);
    assert.equal(await evaluate("board.querySelector('.project-progress-label').textContent"),'任务链进度');
    assert.ok(await evaluate("!!board.querySelector('.tc-surface')&&!board.querySelector('[data-act=tc-start],[data-act=tc-list],[data-act=tc-links],.tc-surface [data-act=new]')"),
      'Projects open directly on the canvas with one creation toolbar and no relationship list');
  };
  const headingFits=()=>evaluate(`(()=>{
    const header=board.querySelector('header.page-heading');
    const boxes=selector=>[...header.querySelectorAll(selector)].map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
    const text=boxes('h1,.project-progress'),controls=boxes('button,input,select');
    return [...text,...controls].every(r=>r.left>=0&&r.right<=innerWidth+1)
      &&text.every(line=>controls.every(r=>r.left>=line.right-1||r.right<=line.left+1||r.top>=line.bottom-1||r.bottom<=line.top+1));
  })()`);
  const expectProjectProgress=async(state,counts={})=>{
    const progress=await evaluate(`(()=>{
      const header=board.querySelector('header.page-heading .project-progress');
      const track=header.querySelector('.project-progress-track[role=img]');
      const widths=Object.fromEntries([...(track?.querySelectorAll('[data-state]')||[])].map(part=>[
        part.dataset.state,part.getBoundingClientRect().width
      ]));
      return {state:header.dataset.state,copy:header.innerText,
        count:header.querySelector('.project-progress-count')?.innerText,widths};
    })()`);
    assert.equal(progress.state,state);
    const entries=Object.entries(counts),total=entries.reduce((sum,[,n])=>sum+n,0);
    assert.deepEqual(Object.keys(progress.widths).sort(),entries.map(([name])=>name).sort());
    if(!total){assert.ok(progress.copy.includes('暂无任务'));return}
    assert.deepEqual(progress.count.match(/\d+/g).map(Number),[counts['已完成']||0,total]);
    const width=Object.values(progress.widths).reduce((sum,part)=>sum+part,0);
    assert.ok(width>0,'Project progress strip should be visible');
    for(const [name,n] of entries){
      assert.ok(Math.abs(progress.widths[name]-width*n/total)<2,'Unexpected project progress width for '+name);
    }
  };
  const waitFor=condition=>evaluate(`(async()=>{
    const deadline=performance.now()+6000;
    while(!(${condition})){
      if(performance.now()>deadline)throw Error('Timed out waiting for '+${JSON.stringify(condition)});
      await new Promise(resolve=>setTimeout(resolve,25));
    }
  })()`);
  const openProfile=id=>evaluate(`board.querySelector('[data-member=profile][data-key="${id}"]').click()`);
  async function uploadPortrait(color){
    await evaluate(`(async()=>{
      const canvas=document.createElement('canvas');canvas.width=440;canvas.height=330;
      const g=canvas.getContext('2d');g.fillStyle=${JSON.stringify(color)};g.fillRect(0,0,440,330);
      g.fillStyle='#f9dbb5';g.beginPath();g.arc(220,130,64,0,Math.PI*2);g.fill();
      g.fillStyle='#3b495b';g.beginPath();g.ellipse(220,335,118,115,0,0,Math.PI*2);g.fill();
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const transfer=new DataTransfer();transfer.items.add(new File([blob],'测试头像.png',{type:'image/png'}));
      const input=document.querySelector('#portrait-file');input.files=transfer.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await waitFor("document.querySelector('.portrait-editor')?.dataset.photo==='draft'");
  }
  const setPeopleMode=mode=>evaluate(`{
    const control=board.querySelector('#canvas-people-mode');control.value=${JSON.stringify(mode)};
    control.dispatchEvent(new Event('change',{bubbles:true}));
  }`);
  const photoLoaded=scope=>waitFor(`Array.from(document.querySelectorAll(${JSON.stringify(scope+' .member-avatar img')})).some(img=>img.complete&&img.naturalWidth===256&&img.naturalHeight===256)`);
  const submit=(name,extras={})=>evaluate(`{
    const f=document.querySelector('#profile-form')||dialog.querySelector('form');
    for(const [key,val] of Object.entries(${JSON.stringify({name,...extras})})) f.elements.namedItem(key).value=val;
    f.requestSubmit();
  }`);
  await evaluate("window.alert=message=>{throw Error('Unexpected dialog: '+message)};window.smokeErrors=[];window.addEventListener('error',e=>smokeErrors.push(e.error?.stack||e.message))");
  await expectHeading('J人-团队APP');
  await waitFor("document.querySelector('#app-updates [data-state=available]')");
  assert.equal(await evaluate("board.querySelector('.app-version-button.has-update').textContent"),'v'+require('../package.json').version);
  assert.match(await evaluate("document.querySelector('#app-updates').textContent"),/99\.1\.0/);
  await evaluate("document.querySelector('[data-update-action=later]').click()");
  await waitFor("!document.querySelector('#app-updates').childElementCount");
  assert.equal(await evaluate("(async()=>(await window.leader.appUpdates('auto')).value.remind)()"),false);
  await require('./product-help-smoke.cjs').run(win);
  await click('choose-dir');
  for(let i=0;i<100 && !(await evaluate('Boolean(session.dir)'));i++)await new Promise(r=>setTimeout(r,50));
  assert.ok(await evaluate('session.dir'));
  await expectHeading('团队管理');
  await evaluate("board.querySelector('.side .app-version-button.has-update').click()");
  await waitFor("document.querySelector('#app-updates [data-state=available]')");
  assert.ok(await evaluate("document.getElementById('app-updates').getBoundingClientRect().left>=board.querySelector('.side').getBoundingClientRect().right"));
  await evaluate("document.querySelector('[data-update-action=open]').click()");
  await waitFor("!document.querySelector('#app-updates').childElementCount");
  console.log('PASS app updates: startup, snooze, sidebar badge, manual check, release action');
  await require('./team-switcher-smoke.cjs').run(win);
  await require('./canvas-usability-smoke.cjs').run(win);
  await require('./skill-reader-smoke.cjs').run(win);
  await require('./skill-document-smoke.cjs').run(win);
  await click('team-create');await submit('验收甲');
  await expectArchiveHome();
  const first=await evaluate('session.active');
  await require('./team-sync-smoke.cjs').run(evaluate,waitFor);
  await require('./archive-smoke.cjs').run(evaluate,waitFor);
  const lengthCalls=await require('./archive-length-smoke.cjs').run(evaluate,waitFor);
  await require('./archive-media-smoke.cjs').run(evaluate,waitFor);
  await require('./archive-layout-smoke.cjs').run(win,evaluate);
  await require('./card-color-smoke.cjs').run(evaluate);
  await click('people');await expectHeading('成员信息管理');
  const picker=await evaluate(`(async()=>{
    const original=api;
    const saved={base:'https://example.invalid/v1',model:'legacy',hasKey:true,rates:null};
    let respond,configured;
    api=async(op,args)=>{
      if(op==='settings')return saved;
      if(op==='models')return new Promise(resolve=>{respond=resolve});
      if(op==='configure'){configured=args;return {...saved,model:args.model}}
      throw Error('Unexpected operation '+op);
    };
    try{
      board.querySelector('[data-act=people]').click();board.querySelector('[data-act=agent-settings]').click();await new Promise(r=>setTimeout(r,0));if(dialog.open||view!=='agent-settings')throw Error('Expected API settings page');
      respond(['chat-a','chat-b']);await new Promise(resolve=>setTimeout(resolve,0));
      const select=board.querySelector('#api-model');
      const legacy=select.selectedOptions[0].textContent;
      select.value='chat-b';
      board.querySelector('[data-api-action=configure]').click();await new Promise(r=>setTimeout(r,0));
      const selected=configured.model;
      board.querySelector('[data-act=people]').click();board.querySelector('[data-act=agent-settings]').click();await new Promise(r=>setTimeout(r,0));if(dialog.open||view!=='agent-settings')throw Error('Expected API settings page');
      const stale=respond;
      const nextBase=board.querySelector('#api-base');
      nextBase.value='https://other.invalid';nextBase.dispatchEvent(new Event('input'));
      stale(['wrong-service']);await new Promise(resolve=>setTimeout(resolve,0));
      const next=board.querySelector('#api-model');
      const staleIgnored=![...next.options].some(o=>o.value==='wrong-service');
      next.selectedIndex=next.options.length-1;next.dispatchEvent(new Event('change'));
      board.querySelector('#api-model-id').value='custom-chat';
      board.querySelector('[data-api-action=configure]').click();await new Promise(r=>setTimeout(r,0));
      return {legacy,selected,staleIgnored,custom:configured.model};
    }finally{api=original;board.querySelector('[data-act=people]').click()}
  })()`);
  assert.deepEqual(picker,{legacy:'legacy（未在列表中）',selected:'chat-b',staleIgnored:true,custom:'custom-chat'});
  await click('person-new');
  await submit('成员甲');
  assert.equal(await evaluate("dialog.open && model.people.length===0"),true);
  await uploadPortrait('#a9b5b2');await submit('成员甲',{gender:'女'});await waitFor('!dialog.open');
  const portraitOwner=await evaluate('model.people[0].id'),initialPhoto=await evaluate('model.people[0].avatarVersion');
  assert.match(initialPhoto,/^[a-f0-9]{64}$/);await photoLoaded('.members');
  await openProfile(portraitOwner);await uploadPortrait('#ddab9e');await evaluate("window.confirm=()=>true;true");await click('people');
  assert.equal(await evaluate('window.leader.state().value.model.people[0].avatarVersion'),initialPhoto);
  await openProfile(portraitOwner);
  await evaluate("board.querySelector('[data-portrait-action=remove]').click();board.querySelector('#profile-form').requestSubmit()");
  await waitFor('!dialog.open');assert.ok(!(await evaluate('model.people[0].avatarVersion')));
  assert.equal(await evaluate("board.querySelector('.members .member-avatar').textContent.trim()"),'成');
  await openProfile(portraitOwner);await uploadPortrait('#a5b8a7');
  await evaluate("board.querySelector('#profile-form').requestSubmit()");await waitFor('!dialog.open');await photoLoaded('.members');
  await click('usage');
  await evaluate("loadUsage('24h')");
  await expectHeading('智能体用量');
  const archiveCalls=await evaluate("usageData.recent.map(r=>r.operation)");
  assert.equal(archiveCalls.length,6);
  assert.deepEqual([...new Set(archiveCalls)].sort(),['archive-extract','archive-turn']);
  assert.equal(await evaluate('usageData.buckets.reduce((n,b)=>n+b.calls,0)'),10+lengthCalls);
  assert.ok(await evaluate("board.textContent.includes('团队档案智能体')&&board.textContent.includes('识别档案材料')"));
  seedUsage();
  await evaluate("loadUsage('7d')");
  assert.equal(await evaluate('usageData.buckets.length'),7);
  await click('usage-metric','usd');
  assert.ok(await evaluate("Boolean(board.querySelector('.plot-line')) && board.textContent.includes('模板匹配')"));
  await click('usage-metric','tokens');
  await click('people');
  await evaluate("perform('fields');document.querySelector('#column-name').value='编号';perform('field-add')");
  const column=await evaluate('model.memberFields[0].id');
  const reviewed=await evaluate(`(()=>{
    showImport();
    const id=${JSON.stringify(column)};
    const plan={newFields:[{id:'f-group',name:'组别',reason:'按要求统一分组'},{id:'f-ignore',name:'不建此栏',reason:''}],questions:[],
      rows:[{values:{name:'成员甲',[id]:'00127','f-group':'甲组','f-ignore':'示例'},sources:{'f-group':{source:'instruction',ifEmpty:true,quote:'缺省填甲组'}}}]};
    importPreview(plan);
    const checkbox=agentPane.querySelector('[data-proposal="f-ignore"]');checkbox.click();
    if(model.memberFields.length!==1||!agentPane.querySelector('[data-col="f-ignore"]').disabled)return false;
    applyRows();if(model.memberFields.length!==2||model.people[0].info['f-group']!=='甲组')return false;
    showImport();importPreview({...plan,newFields:[],rows:[{values:{name:'成员甲','f-group':'乙组'},sources:{'f-group':{source:'instruction',ifEmpty:true,quote:'缺省填乙组'}}}]});
    if(agentPane.querySelector('[data-col="f-group"]').value!=='')return false;
    applyRows();return model.people[0].info['f-group']==='甲组';
  })()`);
  assert.equal(reviewed,true);
  assert.equal(await evaluate('model.people[0].info[model.memberFields[0].id]'),'00127');
  await evaluate("perform('fields');perform('field-edit',model.memberFields[0].id);document.querySelector('#column-name').value='学号';perform('field-save')");
  assert.equal(await evaluate("model.people[0].info[model.memberFields[0].id]==='00127' && model.memberFields[0].name==='学号'"),true);
  const roundTrip=await evaluate(`(async()=>{
    const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const xmls={
      'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="名单" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>编号</t></is></c></row><row r="3"><c r="A3" s="1"/></row></sheetData></worksheet>'
    };
    const bytes=fflate.zipSync(Object.fromEntries(Object.entries(xmls).map(([k,v])=>[k,new TextEncoder().encode(v)])));
    const template=await MemberFiles.read(new File([bytes],'样表.xlsx'));
    const result=MemberFiles.writeTable(template,0,2,['编号'],['id'],[{id:'00127'}]);
    const filled=await MemberFiles.read(new File([result],'结果.xlsx'));
    return filled.sheets[0].rows[1].cells[0]==='00127'&&filled.sheets[0].doc.querySelector('[r=A3]').getAttribute('s')==='1';
  })()`);
  assert.equal(roundTrip,true);
  const exported=await evaluate(`(async()=>{
    const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>学号</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
    const bytes=fflate.zipSync({'word/document.xml':new TextEncoder().encode(xml)});
    showExport();
    const transfer=new DataTransfer();
    transfer.items.add(new File([bytes],'名单.docx'));
    const input=agentPane.querySelector('#template-file');input.files=transfer.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
    for(let i=0;i<100&&!panel.file;i++)await new Promise(r=>setTimeout(r,10));
    agentPane.querySelector('[name=selected-person]').checked=true;
    await perform('mapping');
    if(!agentPane.querySelector('#output-preview').textContent.includes('00127'))return false;
    panel.fallbacks[0]='通用值';panel.overrides[0]=[{name:'成员甲',value:'个别值',mode:'ifEmpty'}];
    if(records()[0][exportKeys()[0]]!=='00127')return false;
    panel.overrides[0][0].mode='set';if(records()[0][exportKeys()[0]]!=='个别值')return false;
    panel.fallbacks[0]='';panel.overrides[0]=[];
    const file=MemberFiles.writeTable(panel.file,0,1,panel.headers,panel.mapping,records());
    const parsed=await MemberFiles.read(new File([file],'结果.docx'));
    if(parsed.sheets[0].rows[1].cells[0]!=='00127')return false;
    await perform('write');
    return !agentPane.open;
  })()`);
  assert.equal(exported,true);
  assert.ok(require('node:fs').existsSync(require('node:path').join(await evaluate('session.dir'),'filled.docx')));
  await click('people');await click('person-new');await submit('成员乙',{gender:'男'});
  assert.ok(await evaluate(`(()=>{
    const snapshot=structuredClone(model),key=sortKey();
    const action=id=>board.querySelector('[data-grid="'+id+'"]').click();
    const emit=(el,value,kind)=>{el.value=value;el.dispatchEvent(new Event(kind,{bubbles:true}))};
    try{
      action('column');board.querySelector('.column-entry input').value='工位';action('column-save');
      const field=model.memberFields.at(-1).id;
      action('row');action('save');if(model.people.length!==2)return false;
      const draft=board.querySelector('[data-grid-draft]');
      emit(draft.querySelector('[data-cell=name]'),'成员丙','input');emit(draft.querySelector('[data-cell=gender]'),'女','input');
      emit(draft.querySelector('[data-cell="'+field+'"]'),'10','input');action('save');
      if(window.leader.state().value.model.people.at(-1).info[field]!=='10')return false;
      const first=board.querySelector('[data-grid-id]'),p=model.people[0];
      emit(first.querySelector('[data-cell="'+field+'"]'),'002','change');
      emit(first.querySelector('[data-cell=name]'),'','change');if(p.name!=='成员甲')return false;
      emit(first.querySelector('[data-cell=note]'),'排班备注','change');
      const sort=()=>board.querySelector('[data-sort="'+field+'"]').click();
      sort();const ids=()=>Array.from(board.querySelectorAll('[data-grid-id]'),r=>r.dataset.gridId);
      if(ids()[0]!==p.id||ids().at(-1)!==model.people[1].id)return false;
      sort();if(ids()[0]!==model.people[2].id)return false;
      const stored=window.leader.state().value.model.people;
      return stored[0].id===p.id&&stored[0].info[field]==='002'&&stored[0].note==='排班备注';
    }finally{localStorage.removeItem(key);memberRowDraft=null;model=snapshot;save();render()}
  })()`),'editable directory, required values, team columns, natural sorting, durable rows');
  assert.ok(await evaluate(`(async()=>{
    const snapshot=structuredClone(model);
    try{
      for(let i=0;i<16;i++)appendMemberColumn('测试栏'+i);
      for(let i=0;i<32;i++)model.people.push({...structuredClone(model.people[0]),id:uid(),name:'测试'+i});
      save();render();
      const menu=key=>board.querySelector('th[data-column="'+key+'"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:100,clientY:100}));
      const choose=(action,id)=>board.querySelector('#column-menu [data-option="'+action+'"]'+(id?'[data-key="'+id+'"]':'')).click();
      menu('note');choose('hide');const extra=model.memberFields.at(-1).id;
      menu(extra);choose('hide');menu('name');
      if(board.querySelector('#column-menu').textContent.includes('备注'))throw Error('Hidden names leaked into the first menu');
      choose('restore');
      const search=dialog.querySelector('#column-search');
      const filter=v=>{search.value=v;search.dispatchEvent(new Event('input'))};
      filter('备注');dialog.querySelector('.restore-list input').click();
      filter(model.memberFields.at(-1).name);dialog.querySelector('.restore-list input').click();
      dialog.querySelector('#restore-selected').click();
      if(model.memberGridLayout.hidden.length)throw Error('Batch restore did not preserve search selections');
      menu('note');choose('hide');
      const source=board.querySelector('[data-sort=status]'),target=source.closest('th').nextElementSibling;
      const dt=new DataTransfer(),x=target.getBoundingClientRect().right-1;
      source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));
      target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,clientX:x,dataTransfer:dt}));
      target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,clientX:x,dataTransfer:dt}));
      const table=board.querySelector('.member-grid'),port=table.parentElement;
      const cols=[...table.querySelectorAll('[data-sort]')].map(el=>el.dataset.sort);
      if(cols.includes('note')||cols[0]!=='name'||cols[1]!=='gender'||cols.indexOf('status')!==3||!window.leader.state().value.model.memberGridLayout.hidden.includes('note'))throw Error('columns '+cols.join(','));
      const cell=table.rows[1].cells[2];cell.querySelector('input').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
      if(!cell.classList.contains('grid-current')||!table.rows[2].cells[2].classList.contains('grid-axis'))throw Error('missing focus highlight');
      const rect=()=>[table.rows[0].getBoundingClientRect().top,table.rows[1].cells[0].getBoundingClientRect().left,table.rows[1].cells[cols.length].getBoundingClientRect().right];
      const first=rect();const head=table.rows[0].cells[0].getBoundingClientRect().top;
      port.scrollLeft=450;port.scrollTop=170;
      await new Promise(r=>requestAnimationFrame(r));
      const after=rect();
      if(!(port.scrollLeft>0&&port.scrollTop>0&&Math.abs(table.rows[0].cells[0].getBoundingClientRect().top-head)<2&&Math.abs(first[1]-after[1])<2&&Math.abs(first[2]-after[2])<2))throw Error('sticky geometry '+JSON.stringify({scroll:[port.scrollLeft,port.scrollTop],head,top:table.rows[0].cells[0].getBoundingClientRect().top,first,after,client:[port.clientWidth,port.clientHeight],size:[port.scrollWidth,port.scrollHeight]}));
      return true;
    }finally{model=snapshot;save();render()}
  })()`),'wide directory pins header, name and profile; team column preferences and cell highlight');
  await click('dir-p-menu');await evaluate("canvasMenu.querySelector('[data-act=dir-p-chain]').click()");await submit('项目甲',{due:'2026-12-30'});
  await expectTaskCanvas('项目甲');
  await expectProjectProgress('empty');
  const main=await evaluate('current().main');
  async function createTask(action,id,name,status='未开始',assign=false){
    await click(action,id);
    await evaluate(`{
      const f=dialog.querySelector('#dialogform');
      f.elements.name.value=${JSON.stringify(name)};
      f.elements.status.value=${JSON.stringify(status)};
      f.elements.status.dispatchEvent(new Event('change',{bubbles:true}));
      if(${assign})f.querySelector('[name=owner]').checked=true;
      f.requestSubmit()
    }`);
    assert.equal(await evaluate('dialog.open'),false,'Creating a task should take one submission');
    return evaluate('localCards().find(c=>c.name==='+JSON.stringify(name)+').id');
  }
  const tcFace=id=>'[data-task="'+id+'"] .tc-face';
  async function expandTask(id,on=true){
    const selector='[data-act=tc-toggle][data-id="'+id+'"]';
    if(await evaluate('board.querySelector('+JSON.stringify(selector)+').getAttribute("aria-expanded")')!==String(on))
      await click('tc-toggle',id);
    assert.equal(await evaluate('board.querySelector('+JSON.stringify(selector)+').getAttribute("aria-expanded")'),String(on));
  }
  await click('appearance');
  assert.equal(await evaluate("dialog.querySelectorAll('[data-persona]').length"),16);
  await evaluate("dialog.querySelector('[data-persona=ENFP]').click()");
  assert.equal(await evaluate("window.leader.appearance().value.selected"),'ENFP');
  async function rightClickNew(selector){
    await evaluate("(()=>{const surface=board.querySelector("+JSON.stringify(selector)+"),r=surface.getBoundingClientRect();surface.dispatchEvent(new MouseEvent('contextmenu',{clientX:r.left+112,clientY:r.top+88,bubbles:true,cancelable:true}));document.querySelector('.canvas-menu [value=create]').click()})()");
  }
  await rightClickNew('.tc-surface');
  await evaluate("const fp=dialog.querySelector('form'),rp=fp.querySelector('.roster-picker');if(rp.open)throw Error('名单应默认收起');const heading=rp.querySelector('summary');for(const dy of [100,-100,100]){heading.dispatchEvent(new WheelEvent('wheel',{deltaY:dy,bubbles:true,cancelable:true}));if(rp.open!==(dy>0))throw Error('滚轮收展失败')}const query=rp.querySelector('[type=search]');query.value='成员甲';query.dispatchEvent(new Event('input',{bubbles:true}));rp.querySelector('.roster-row:not([hidden]) input').click();query.value='成员乙';query.dispatchEvent(new Event('input',{bubbles:true}));rp.querySelector('.roster-row:not([hidden]) input').click();fp.elements.name.value='右键测试';fp.requestSubmit()");
  assert.equal(await evaluate("localCards()[0].owners.length"),2);
  const placed=await evaluate("localCards()[0].canvasPosition");assert.ok(Math.abs(placed.x-88)<=1&&Math.abs(placed.y-64)<=1);
  const rightId=await evaluate('localCards()[0].id');await click('tc-name',rightId);
  await evaluate("const rename=board.querySelector('.tc-rename');rename.value='已改名';rename.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  assert.equal(await evaluate('window.leader.state().value.model.cards[0].name'),'已改名');
  await shortcut(tcFace(rightId),'Delete');await evaluate("dialog.querySelector('#dialogform').requestSubmit()");
  const workTask=await createTask('new',main,'任务甲','推进中',true);
  const peopleIds=await evaluate('model.people.map(p=>p.id)');
  const workStatus=async status=>{
    await click('tc-status',workTask);
    await evaluate("(()=>{const f=dialog.querySelector('#quick-progress');f.elements.status.value="+JSON.stringify(status)+";f.elements.status.dispatchEvent(new Event('change',{bubbles:true}));f.requestSubmit()})()");
  };
  await workStatus('已完成');
  const stamp=await evaluate('findCard('+JSON.stringify(workTask)+').completedAt');assert.ok(Date.parse(stamp));
  const archId=await evaluate('spaceId');
  await click('archive-project',archId);await expectTaskCanvas('项目甲');
  assert.equal(await evaluate("board.querySelectorAll('.side [data-act=space]').length"),0);
  await click('archive-restore',archId);assert.equal(await evaluate("board.querySelectorAll('.side [data-act=space]').length"),1);
  await click('archive-project',archId);await click('archives');await expectHeading('归档历史');
  await click('work');await expectHeading('成员工作台');
  const workSelector='[data-act=jump][data-id="'+workTask+'"]';
  assert.ok(await evaluate('board.querySelector('+JSON.stringify(workSelector)+').closest(".work-tree").textContent.includes("归档")'));
  await click('jump',workTask);await click('tc-status',workTask);
  await evaluate("(()=>{const f=dialog.querySelector('#quick-progress'),d=new Date();d.setDate(d.getDate()-45);f.elements.completedAt.value=localMinutes(d);f.requestSubmit()})()");
  await click('work');assert.equal(await evaluate('!!board.querySelector('+JSON.stringify(workSelector)+')'),false);
  await evaluate("board.querySelector('[data-work-period=custom]').click();const span=board.querySelector('#work-range');span.value=1;span.dispatchEvent(new Event('change',{bubbles:true}));board.querySelector('[data-work-period=year]').click()");
  assert.ok(await evaluate('!!board.querySelector('+JSON.stringify(workSelector)+')'));
  const backdated=await evaluate('findCard('+JSON.stringify(workTask)+').completedAt');
  await click('jump',workTask);await click('tc-owner',workTask);
  await evaluate("dialog.querySelectorAll('[name=owner]').forEach((el,i)=>el.checked=i===1);dialog.querySelector('form').requestSubmit()");
  await click('work');assert.equal(await evaluate('!!board.querySelector('+JSON.stringify(workSelector)+')'),false);
  await evaluate("board.querySelector('#work-person').click()");
  await photoLoaded('#work-roster');
  assert.equal(await evaluate("board.querySelectorAll('#work-roster [data-work-member] .member-avatar').length"),peopleIds.length);
  await evaluate("board.querySelectorAll('[data-work-member]')[1].click()");
  assert.ok(await evaluate('!!board.querySelector('+JSON.stringify(workSelector)+')'));
  assert.equal(await evaluate('findCard('+JSON.stringify(workTask)+').completedAt'),backdated);
  await click('archives');await click('archive-restore',await evaluate('spaceId'));await workStatus('推进中');
  assert.equal(await evaluate('findCard('+JSON.stringify(workTask)+').completedAt'),undefined);
  await click('tc-owner',workTask);await evaluate("dialog.querySelectorAll('[name=owner]').forEach((el,i)=>el.checked=i===0);dialog.querySelector('form').requestSubmit()");
  await expandTask(workTask,false);
  await click('edit-due',workTask);
  await evaluate("dialog.querySelector('#due-form input').value='2027-03-12';dialog.querySelector('#due-form').requestSubmit()");
  assert.equal(await evaluate('findCard('+JSON.stringify(workTask)+').due'),'2027-03-12');
  await click('atlas-projects');
  assert.ok(await evaluate("!!board.querySelector('.atlas-chains .atlas-graph')"));
  await click('graph-chat');assert.ok(await evaluate("agentPane.open&&!!agentPane.querySelector('#graph-files')"));
  const attachmentRoundtrip=await evaluate(`(async()=>{
    const orig=api,scope=identity(),members=model.people.length;
    const form=document.createElement('canvas');form.width=480;form.height=240;
    const ctx=form.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,480,240);ctx.fillStyle='black';ctx.fillText('姓名',12,20);
    const file=new File([await new Promise(resolve=>form.toBlob(resolve,'image/png'))],'模板.png',{type:'image/png'});
    let received=false,releaseReply,signalRequest;
    const requestStarted=new Promise(resolve=>{signalRequest=resolve});
    const replyGate=new Promise(resolve=>{releaseReply=resolve});
    try{
      api=async(op,args)=>{if(op!=='graph-turn')return orig(op,args);received=args.images.length===1&&args.files.length===0;signalRequest();await replyGate;return {reply:'请补充负责人',ops:[],notes:[],plan:null}};
      const sendFile=(el)=>{const t=new DataTransfer();t.items.add(file);el.files=t.files;el.dispatchEvent(new Event('change',{bubbles:true}))};
      sendFile(agentPane.querySelector('#graph-files'));agentPane.querySelector('#graph-input').value='读图';
      const pending=agentPane.querySelector('#graph-send').onclick();
      await Promise.race([requestStarted,pending]);
      document.querySelector('#agent-dock-hide').click();
      const entry=board.querySelector('[data-act=graph-chat]');entry.focus();
      releaseReply();await pending;
      if(!received||document.activeElement!==entry||document.querySelector('#agent-dock').getClientRects().length)return false;
      document.querySelector('#agent-dock-reopen').click();
      if(!agentPane.querySelector('.graph-log').textContent.includes('请补充负责人'))return false;
      openGraphAssistant();if(!agentPane.querySelector('.graph-log').textContent.includes('请补充负责人'))return false;
      agentPane.querySelector('#chat-new').click();if(agentPane.querySelector('.graph-log').textContent)return false;
      showExport();
      api=async(op,args)=>op==='headers'?['姓名','组别']:orig(op,args);
      sendFile(agentPane.querySelector('#template-file'));await agentPane.querySelector('#template-options button').onclick();
      agentPane.querySelector('[name=selected-person]').checked=true;await perform('mapping');
      if(panel.file.ext!=='csv'||panel.headers.join(',')!=='姓名,组别')return false;
      showExport();api=async(op,args)=>op==='image-layout'?[{name:'姓名',x:4,y:10,w:500,h:100}]:orig(op,args);
      sendFile(agentPane.querySelector('#template-file'));await agentPane.querySelector('.image-layout').onclick();
      agentPane.querySelector('[name=selected-person]').checked=true;await perform('mapping');
      if(!agentPane.querySelector('.form-image')||panel.file.ext!=='png')return false;
      const canvas=agentPane.querySelector('.form-image');
      canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
      if(panel.file.fields[0].x!==5)return false;
      const result=await ImageForms.save(panel.file,exportKeys(),records());
      const batch=await ImageForms.save(panel.file,['name'],[{name:'人数一'},{name:'人数二'}]);
      return result.ext==='png'&&result.bytes[0]===137&&batch.ext==='zip'&&Object.keys(fflate.unzipSync(batch.bytes)).length===2&&members===model.people.length&&scope.revision===session.revision;
    }finally{api=orig}
  })()`);
  assert.ok(attachmentRoundtrip,'multimodal chat and template review');
  await evaluate("document.querySelector('#agent-dock-hide').click()");
  await click('plain-projects');
  const boardChain=await evaluate("board.querySelector('[data-board-entry]').dataset.boardEntry");
  await click('board-toggle',boardChain);
  assert.ok(await evaluate("!!board.querySelector('.directory-port .atlas-task-world [data-task]')"));
  await click('atlas-skills');await click('plain-skills');await expectHeading('团队技能树');await rightClickNew('.skill-surface');await submit('项目评审',{note:'评估里程碑与交付质量'});
  const skill=await evaluate('Object.keys(model.skills)[0]'),person=await evaluate('model.people[0].id');
  assert.ok(await evaluate("board.querySelector('.skill-vertex.vacant').textContent.includes('掌握 · 待分配')"));

  const canvasExtent=await evaluate(`(()=>{
    const r=board.querySelector('.skill-surface').getBoundingClientRect(),side=board.querySelector('.side').getBoundingClientRect();
    return [r.left-side.right,r.right-innerWidth,r.bottom-innerHeight];
  })()`);
  assert.ok(canvasExtent.every(gap=>Math.abs(gap)<2),'Canvas edge gaps '+JSON.stringify(canvasExtent));
  await click('skill-open',skill);await click('skill-quick-exploring',skill);
  await evaluate("dialog.querySelector('[data-owner]').click()");
  assert.ok(await evaluate("board.querySelector('.skill-vertex.exploring [data-role=exploring]').textContent.includes('成员甲')"));
  await evaluate("dialog.querySelector('[data-owner]').click()");
  await click('skill-role','skills');
  await evaluate("dialog.querySelector('[data-owner]').click()");
  await click('cancel');
  assert.equal(await evaluate("board.querySelectorAll('.vacant').length"),0);
  assert.equal(await evaluate("board.querySelector('#canvas-people-mode').value"),'compact');
  assert.ok(await evaluate(`(()=>{
    const row=board.querySelector('.skill-vertex [data-role=skills]');
    const icon=row.querySelector('svg').getBoundingClientRect(),label=row.querySelector('.canvas-person-names').getBoundingClientRect();
    return icon.width>0&&icon.right<=label.left+1&&Math.abs(icon.top+icon.height/2-label.top-label.height/2)<2;
  })()`),'Compact skill personnel icon sits beside the names');
  await setPeopleMode('avatars');await photoLoaded('.skill-vertex');
  assert.equal(await evaluate("board.querySelectorAll('.skill-vertex [data-role=skills] .canvas-person-chip').length"),1);
  await click('space',await evaluate('model.spaces[0].id'));await photoLoaded('.tc-person');
  assert.equal(await evaluate("board.querySelector('#canvas-people-mode').value"),'avatars');
  const toggleSelector='.tc-node .frame-actions [data-act=tc-toggle]';
  assert.equal(await evaluate(`board.querySelector('${toggleSelector}').textContent.trim()`),'⊞');
  await evaluate(`board.querySelector('${toggleSelector}').click()`);
  assert.equal(await evaluate(`board.querySelector('${toggleSelector}').textContent.trim()`),'−');
  await setPeopleMode('compact');
  assert.equal(await evaluate("board.querySelector('[data-act=tc-toggle]').getAttribute('aria-expanded')"),'true');
  assert.equal(await evaluate("!!board.querySelector('.tc-person .member-avatar')"),false);
  await evaluate(`board.querySelector('${toggleSelector}').click()`);
  await setPeopleMode('avatars');
  await click('people');await openProfile(person);await submit('成员甲',{status:'已离队'});
  await click('atlas-skills');await click('plain-skills');
  assert.ok(await evaluate("board.querySelector('.vacant .skill-face').title.includes('掌握者均已离队')"));
  await click('people');
  assert.ok(await evaluate(`(()=>{
    const el=board.querySelector('[data-person-status]'),before=getComputedStyle(el).backgroundColor;
    const row=el.closest('tr');if(getComputedStyle(row.cells[0]).backgroundColor!=='rgb(240, 241, 243)'||getComputedStyle(row.cells[row.cells.length-1]).backgroundColor!=='rgb(240, 241, 243)')throw Error('Departed row must be gray including pinned cells');
    if(el.value!=='已离队'||before!=='rgb(251, 231, 234)')return false;
    el.focus();el.value='在队';el.dispatchEvent(new Event('change',{bubbles:true}));
    return getComputedStyle(el).backgroundColor==='rgb(225, 243, 232)'&&model.people[0].status==='在队';
  })()`),'membership colors change with the saved status');
  await click('atlas-skills');await click('plain-skills');
  assert.equal(await evaluate("board.querySelectorAll('.vacant').length"),0);
  await click('skill-add');await submit('报告写作');
  const otherSkill=await evaluate('Object.keys(model.skills)[1]');
  const point=selector=>evaluate(`(()=>{const r=board.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  win.webContents.setBackgroundThrottling(false);
  const waitFrame=()=>evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
  async function gesture(start,end,dwell=false){
    for(const [type,p] of [['mouseMove',start],['mouseDown',start],['mouseMove',end],['mouseUp',end]]){
      if(type==='mouseUp'&&dwell===true){
        await evaluate("new Promise(resolve=>setTimeout(resolve,700))");
        assert.ok(await evaluate("!!board.querySelector('.drop-ready')&&!!document.querySelector('.skill-drop-hint.ready')"));
      }
      win.webContents.sendInputEvent({type,...p,button:'left',clickCount:1,...(type==='mouseMove'&&p===end?{modifiers:['leftButtonDown']}:{})});
      if(!(dwell==='quick'&&type==='mouseMove'&&p===end))await waitFrame();
    }
  }
  async function clickDrawnEdge(selector){
    const wirePoint=await evaluate(`(()=>{
      const edge=board.querySelector(${JSON.stringify(selector)}), hit=edge.querySelector('.tc-edge-hit,.edge-hit');
      for(const fraction of [.5,.35,.65,.2,.8,.1,.9]){
        const p=hit.getPointAtLength(hit.getTotalLength()*fraction).matrixTransform(hit.getScreenCTM());
        const x=Math.round(p.x),y=Math.round(p.y);
        if(edge.contains(document.elementFromPoint(x,y)))return {x,y};
      }
      return null;
    })()`);
    assert.ok(wirePoint,'A visible part of '+selector+' must accept a pointer');
    await gesture(wirePoint,wirePoint);
  }
  await evaluate('selectedSkill=null');
  const face=id=>'[data-vertex="'+id+'"] .skill-face';
  async function expectWholeCanvasReset(kind){
    const result=await evaluate(`(()=>{
      const skill=${kind==='skill'},world=board.querySelector(skill?'.skill-network':'.tc-world');
      const roots=world.querySelectorAll(skill?':scope > [data-vertex]':':scope > .tc-lane > .tc-row > [data-task]');
      if(roots.length<2)throw Error('Reset fixture requires two groups');
      const oldSelected=selectedSkill,oldCamera=skill?{x:cameraX,y:cameraY,zoom:skillZoom}:{...taskCamera};
      const open=skill?expandedSkills:taskOpen,openBefore=[...open],revision=session.revision;
      const left=roots[0],right=roots[roots.length-1];
      left.style.left='-1550px';left.style.top='-180px';right.style.left='1800px';right.style.top='620px';
      if(skill){selectedSkill=right.dataset.vertex;drawSkillLines();cameraX=9800;cameraY=-3200;skillZoom=.02;applyCamera()}
      else{drawTaskEdges(world);taskCamera={x:-7500,y:4200,zoom:4};applyTaskCamera()}
      const button=board.querySelector(skill?'[data-act=skill-reset]':'[data-act=tc-reset]');
      button.click();
      const camera=()=>skill?{x:cameraX,y:cameraY,zoom:skillZoom}:{...taskCamera};
      const first=camera(),frame=world.parentElement.getBoundingClientRect();
      const content=world.querySelectorAll(skill?'[data-vertex],g[data-act=skill-wire]':'[data-task],.tc-lane-name,g[data-act=tc-wire]');
      const rects=Array.from(content,el=>el.getBoundingClientRect());
      const x1=Math.min(...rects.map(r=>r.left))-frame.left,x2=frame.right-Math.max(...rects.map(r=>r.right));
      const y1=Math.min(...rects.map(r=>r.top))-frame.top,y2=frame.bottom-Math.max(...rects.map(r=>r.bottom));
      button.click();
      const stored=readCanvasView(skill?'skill':'task',skill?skillLevel:taskLevel);
      const valid=first.zoom<1&&Math.min(x1,x2,y1,y2)>1&&Math.abs(x1-x2)<1&&Math.abs(y1-y2)<1&&
        JSON.stringify(camera())===JSON.stringify(first)&&stored.camera.zoom===first.zoom&&
        JSON.stringify([...open])===JSON.stringify(openBefore)&&revision===session.revision;
      if(skill){selectedSkill=oldSelected;({x:cameraX,y:cameraY,zoom:skillZoom}=oldCamera)}else taskCamera=oldCamera;
      render();return {valid,first,margins:[x1,x2,y1,y2]};
    })()`);
    assert.ok(result.valid,JSON.stringify(result));
  }
  if(await evaluate('expandedSkills.has('+JSON.stringify(skill)+')'))await click('skill-open',skill);
  await click('skill-reset');
  async function doubleTitle(id){
    const pos=await point(face(id));
    for(const clickCount of [1,2])for(const type of ['mouseDown','mouseUp'])
      win.webContents.sendInputEvent({type,...pos,button:'left',clickCount});
    await waitFor("document.activeElement.matches('.skill-rename')");
  }
  const originalSkillName=await evaluate('model.skills['+JSON.stringify(skill)+'].name');
  await doubleTitle(skill);
  assert.ok(await evaluate("document.activeElement.selectionStart===0&&document.activeElement.selectionEnd===document.activeElement.value.length"));
  await evaluate("document.activeElement.value='报告写作'");
  await shortcut('.skill-rename','Enter');
  assert.ok(await evaluate("document.activeElement.matches('.skill-rename')&&!document.activeElement.validity.valid"));
  await evaluate("document.activeElement.value=' 技能改名验证 ';document.activeElement.dispatchEvent(new Event('input'));document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))");
  await shortcut('.skill-rename','Enter');
  assert.equal(await evaluate('window.leader.state().value.model.skills['+JSON.stringify(skill)+'].name'),'技能改名验证');
  assert.equal(await evaluate('expandedSkills.has('+JSON.stringify(skill)+')'),false);
  await doubleTitle(skill);
  await evaluate("document.activeElement.value='取消的名称'");
  await shortcut('.skill-rename','Escape');
  assert.equal(await evaluate('model.skills['+JSON.stringify(skill)+'].name'),'技能改名验证');
  await click('skill-open',skill);
  await doubleTitle(skill);
  await evaluate('document.activeElement.value='+JSON.stringify(originalSkillName));
  const searchPoint=await point('#skill-search');
  await gesture(searchPoint,searchPoint);
  assert.equal(await evaluate('window.leader.state().value.model.skills['+JSON.stringify(skill)+'].name'),originalSkillName);
  assert.equal(await evaluate('expandedSkills.has('+JSON.stringify(skill)+')'),true);
  await click('skill-open',skill);
  const grip=await point('[data-vertex="'+skill+'"] .skill-resize');
  await gesture(grip,{x:grip.x+28,y:grip.y+18});
  const savedSize=await evaluate('window.leader.state().value.model.skills['+JSON.stringify(skill)+'].cardSize');
  assert.equal(savedSize.width,263);assert.ok(savedSize.height>=80);
  await click('skill-open',skill);await click('skill-open',skill);
  assert.equal(await evaluate('board.querySelector('+JSON.stringify('[data-vertex="'+skill+'"]')+').offsetWidth'),263);
  await evaluate('cameraX=-12000;cameraY=6800;skillZoom=0.006;applyCamera()');
  await click('skill-reset');assert.equal(await evaluate('skillZoom'),1);
  await click('skill-size',skill);await click('skill-default-size',skill);
  assert.equal(await evaluate('model.skills['+JSON.stringify(skill)+'].cardSize'),undefined);
  const pos=await point(face(skill)),oldX=await evaluate(`model.skills[${JSON.stringify(skill)}].x`);
  await gesture(pos,{x:pos.x+38,y:pos.y+20});
  assert.equal(await evaluate(`model.skills[${JSON.stringify(skill)}].x`),oldX+38);
  assert.equal(await evaluate('selectedSkill'),null);
  const tap=await point(face(skill));await gesture(tap,tap);
  await waitFor('selectedSkill==='+JSON.stringify(skill));
  assert.equal(await evaluate('selectedSkill'),skill);
  assert.ok(await evaluate("!agentDock.hidden && !expandedSkills.has(selectedSkill)"));
  await evaluate("SkillInspector.hide()");
  await click('skill-plus');assert.equal(await evaluate('skillZoom'),1.15);
  await click('skill-minus');
  await click('skill-port',skill);await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  assert.equal(await evaluate('source'),null);
  await click('skill-fit');
  const port=await point('[data-vertex="'+skill+'"] .skill-port'),target=await point(face(otherSkill));
  const beforeWire=await evaluate('[...expandedSkills]');
  await gesture(port,target);
  assert.deepEqual(await evaluate('[...expandedSkills]'),beforeWire);
  assert.equal(await evaluate('model.skillEdges.length'),1);
  await clickDrawnEdge('.skill-wires [data-act=skill-wire]');
  assert.ok(await evaluate("!!board.querySelector('.skill-wires .wire-selected')&&!dialog.open"));
  await shortcut('.skill-wires .wire-selected','Delete');assert.equal(await evaluate('model.skillEdges.length'),0);
  await click('skill-port',skill);await click('skill-open',otherSkill);
  assert.deepEqual(await evaluate('[...expandedSkills]'),beforeWire);
  await evaluate("board.querySelector('[data-act=skill-wire]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  assert.equal(await evaluate("dialog.querySelector('form')?.id"),'skill-edge');
  await evaluate("dialog.querySelector('[name=label]').value='包含';dialog.querySelector('form').requestSubmit()");
  assert.equal(await evaluate("board.querySelector('.skill-wires text').textContent"),'包含');
  await expectWholeCanvasReset('skill');
  const project=await evaluate('model.spaces[0].id'),task=await evaluate('model.cards[0].id');
  await click('space',project);await expectTaskCanvas('项目甲');
  await expandTask(task,false);
  const taskGripSelector='[data-task="'+task+'"] .tc-resize';
  const taskGrip=await point(taskGripSelector);
  const measured=()=>evaluate(`(()=>{const el=board.querySelector('[data-task="${task}"]');return {width:el.offsetWidth,height:el.offsetHeight}})()`);
  const collapsedSize=await measured();
  await gesture(taskGrip,{x:taskGrip.x+38,y:taskGrip.y+27});
  const storedSize=()=>evaluate('window.leader.state().value.model.cards.find(c=>c.id==='+JSON.stringify(task)+').cardSize');
  const enlarged=await storedSize();
  assert.deepEqual(enlarged,{width:collapsedSize.width+38,height:collapsedSize.height+27});
  const startResize=await point(taskGripSelector),stopResize={x:startResize.x+22,y:startResize.y+19};
  win.webContents.sendInputEvent({type:'mouseDown',...startResize,button:'left',clickCount:1});await waitFrame();
  win.webContents.sendInputEvent({type:'mouseMove',...stopResize,modifiers:['leftButtonDown']});await waitFrame();
  assert.ok((await measured()).width>enlarged.width,'Resize preview follows pointer before release');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await waitFrame();
  win.webContents.sendInputEvent({type:'mouseUp',...stopResize,button:'left',clickCount:1});await waitFrame();
  assert.deepEqual(await measured(),enlarged);assert.deepEqual(await storedSize(),enlarged);
  await expandTask(task);await expandTask(task,false);assert.deepEqual(await measured(),enlarged);
  await click('tc-size',task);
  await evaluate("const sizeForm=dialog.querySelector('#tc-size-form');sizeForm.elements.width.value='300';sizeForm.elements.height.value='156';sizeForm.requestSubmit()");
  assert.deepEqual(await storedSize(),{width:300,height:156});
  await click('tc-size',task);await click('tc-size-reset',task);assert.equal(await storedSize(),undefined);
  assert.deepEqual(await measured(),collapsedSize);
  await expandTask(task);
  await click('tc-plus');const taskView=await evaluate('JSON.stringify(taskCamera)');
  await click('people');await click('space',project);
  assert.equal(await evaluate('JSON.stringify(taskCamera)'),taskView);
  await click('tc-focus',task);await click('tc-back');assert.equal(await evaluate('JSON.stringify(taskCamera)'),taskView);
  await click('tc-owner',task);await evaluate("dialog.querySelector('input[name=owner]:checked').click();dialog.querySelector('form').requestSubmit()");
  assert.ok(await evaluate("taskGraph.get(model.cards[0].id).needsOwner"));
  await click('tc-owner',task);await evaluate("dialog.querySelectorAll('input[name=owner]').forEach(el=>el.checked=true);dialog.querySelector('form').requestSubmit()");
  assert.deepEqual(await evaluate('model.cards[0].owners.slice().sort()'),await evaluate('model.people.map(p=>p.id).sort()'));
  await click('tc-status',task);
  assert.equal(await evaluate("dialog.querySelector('#quick-progress select').value"),'推进中');
  await evaluate("const quick=dialog.querySelector('#quick-progress');quick.elements.status.value='阻塞';quick.elements.status.dispatchEvent(new Event('change',{bubbles:true}));quick.requestSubmit()");
  assert.ok(await evaluate("dialog.open&&quick.elements.block.required"));
  await evaluate("quick.elements.block.value='缺少验收反馈';quick.requestSubmit()");
  assert.equal(await evaluate("model.cards[0].block"),'缺少验收反馈');
  await click('tc-status',task);await evaluate("const again=dialog.querySelector('#quick-progress');again.elements.status.value='推进中';again.elements.status.dispatchEvent(new Event('change',{bubbles:true}));again.requestSubmit()");
  await click('tc-edit',task);
  assert.equal(await evaluate("!!dialog.querySelector('form[data-card] [name=skill]')"),false);
  await evaluate("dialog.querySelector('form[data-card]').requestSubmit()");assert.equal(await evaluate('dialog.open'),false);
  await expectProjectProgress('推进中',{'推进中':1});

  // A new card stays independent. Explicitly make it a predecessor of an already running task.
  await click('tc-reset');
  await expandTask(task,false);
  const predecessor=await createTask('new',main,'前置任务');await expandTask(predecessor,false);
  await click('tc-reset');
  assert.equal(await evaluate('model.taskEdges.length'),0);
  const original=await point(tcFace(predecessor));await gesture(original,{x:original.x+15,y:original.y+35});
  assert.ok(await evaluate('Number.isFinite(model.cards[1].canvasPosition.y)'));
  await gesture(await point('[data-task="'+predecessor+'"] .tc-port'),await point(tcFace(task)));
  assert.ok(await evaluate("!dialog.open&&model.taskEdges[0].from===model.cards[1].id&&model.taskEdges[0].to===model.cards[0].id"));
  assert.equal(await evaluate('model.cards[0].status'),'推进中');
  assert.ok(await evaluate("board.querySelector('.task-conflicts').textContent.includes('前置任务')"));
  await click('task-fix',task);
  const setStatus=status=>evaluate(`{
    const f=dialog.querySelector('form[data-card]');f.elements.status.value=${JSON.stringify(status)};
    f.elements.status.dispatchEvent(new Event('change',{bubbles:true}));f.requestSubmit()
  }`);
  await setStatus('未开始');
  await click('tc-owner',task);await evaluate("dialog.querySelectorAll('input[name=owner]').forEach(el=>el.checked=false);dialog.querySelector('form').requestSubmit()");
  assert.ok(await evaluate("!taskGraph.conflicts.length&&!taskGraph.get(model.cards[0].id).needsOwner"));
  await click('tc-edit',task);
  assert.ok(await evaluate("dialog.querySelector('option[value=已完成]').disabled || dialog.querySelector('select[name=status]').disabled"));
  await click('cancel');await expandTask(predecessor);await click('tc-edit',predecessor);await setStatus('阻塞');
  assert.ok(await evaluate("dialog.open && dialog.querySelector('[name=block]').required"));
  await evaluate("dialog.querySelector('[name=block]').value='等待反馈';dialog.querySelector('form').requestSubmit()");
  await expectProjectProgress('阻塞',{'未开始':1,'阻塞':1});
  await click('tc-edit',predecessor);await setStatus('已完成');
  assert.ok(await evaluate("!taskGraph.get(model.cards[1].id).needsOwner && !taskGraph.get(model.cards[0].id).waiting.length"));
  assert.ok(await evaluate('taskGraph.get(model.cards[0].id).needsOwner'));
  await click('tc-owner',task);await evaluate("dialog.querySelectorAll('input[name=owner]').forEach(el=>el.checked=true);dialog.querySelector('form').requestSubmit()");
  await click('tc-edit',task);await setStatus('推进中');
  await click('tc-port',task);await click('tc-port',predecessor);
  assert.ok(await evaluate("!dialog.open && document.querySelector('#msg').textContent.includes('循环')"));
  await clickDrawnEdge('.tc-wires .dependency');
  assert.ok(await evaluate("!!board.querySelector('.tc-wires .wire-selected')&&!board.querySelector('.tc-wires text')&&!dialog.open"));
  assert.equal(await evaluate('model.taskEdges.length'),1);
  await evaluate("const input=board.querySelector('.task-search input');input.value='任务甲';input.dispatchEvent(new Event('input',{bubbles:true}));board.querySelector('[data-task-result]').click()");
  assert.equal(await evaluate("document.activeElement.closest('[data-task]').dataset.task"),task);
  await click('tc-focus',task);
  await expectProjectProgress('推进中',{'已完成':1,'推进中':1});
  await click('dir-p-menu');await evaluate("canvasMenu.querySelector('[data-act=dir-p-chain]').click()");await submit('项目乙');await expectTaskCanvas('项目乙');
  assert.equal(await evaluate("board.querySelectorAll('.tc-node').length"),0);
  await expectProjectProgress('empty');
  // A parent stops contributing its own status when it gains a child.
  const otherMain=await evaluate('current().main');
  const parentTask=await createTask('new',otherMain,'交付物','已完成');
  await expectProjectProgress('已完成',{'已完成':1});
  await expandTask(parentTask);
  const childTask=await createTask('child',parentTask,'子项检查','推进中');
  await expandTask(parentTask,false);
  assert.equal(await evaluate('board.querySelector('+JSON.stringify(tcFace(childTask))+')===null'),true);
  await expandTask(parentTask);
  await expectExpandedHeader('.tc-group',['.tc-heading','.task-progress','.tc-details']);
  const standalone=await createTask('new',otherMain,'独立任务');
  await expandTask(parentTask);
  await click('tc-focus',childTask);
  await expectProjectProgress('推进中',{'推进中':1,'未开始':1});
  await click('tc-edit',childTask);await setStatus('已完成');
  await expectProjectProgress('推进中',{'已完成':1,'未开始':1});
  await click('tc-path',parentTask);
  assert.equal(await evaluate('taskLevel'),parentTask);
  await click('tc-path');assert.equal(await evaluate('taskLevel'),null);
  await expectProjectProgress('推进中',{'已完成':1,'未开始':1});
  async function shortcut(selector,key,ctrlKey=false){
    await evaluate(`{const el=board.querySelector(${JSON.stringify(selector)});el.focus({preventScroll:true});el.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:${JSON.stringify(key)},ctrlKey:${ctrlKey}}))}`);
  }
  await shortcut(tcFace(parentTask),'c',true);
  await expectWholeCanvasReset('task');
  assert.equal(await evaluate('cardClipboard?.root'),parentTask,await evaluate("JSON.stringify([document.activeElement.outerHTML.slice(0,200),getSelection().toString(),pickedCard,!!taskPan,!!skillGesture,dialog.open])"));
  await shortcut(tcFace(parentTask),'v',true);
  const copiedTask=await evaluate('pickedCard.id');
  assert.notEqual(copiedTask,parentTask);
  assert.deepEqual(await evaluate('taskGraph.get(pickedCard.id).counts'),{'已完成':1,'未开始':0,'阻塞':0,'推进中':0});
  await shortcut(tcFace(copiedTask),'Delete');await evaluate("dialog.querySelector('#dialogform').requestSubmit()");
  assert.equal(await evaluate('localCards().length'),3);
  await expandTask(parentTask,false);
  await click('tc-port',standalone);
  await evaluate(`{const input=board.querySelector('.task-search input');input.value='子项检查';input.dispatchEvent(new Event('input',{bubbles:true}));board.querySelector('[data-task-result="${childTask}"]').click()}`);
  assert.deepEqual(await evaluate("model.taskEdges.slice(-1).map(e=>[e.from,e.to])[0]"),[standalone,childTask]);
  await clickDrawnEdge('.tc-wires [data-projected=true]');
  await shortcut('.tc-wires .wire-selected','Delete');
  assert.ok(await evaluate("!model.taskEdges.some(e=>e.from==="+JSON.stringify(standalone)+")"));
  await expandTask(parentTask);
  await click('child',parentTask);
  await evaluate("const fNewBranch=dialog.querySelector('#dialogform');fNewBranch.elements.name.value='并行检查';fNewBranch.elements.status.value='阻塞';fNewBranch.elements.status.dispatchEvent(new Event('change',{bubbles:true}));fNewBranch.elements.block.value='等待联签';fNewBranch.elements.branch.value='$new';fNewBranch.elements.branch.dispatchEvent(new Event('change',{bubbles:true}));fNewBranch.elements.branchName.value='并行验证';fNewBranch.requestSubmit()");
  const extra=await evaluate("localCards().find(c=>c.name==='并行检查').id");
  assert.equal(await evaluate('locationOf('+JSON.stringify(extra)+').name'),'并行验证');
  async function taskMenu(action,id){
    await click('tc-edit',id);
    await evaluate("dialog.querySelector('.task-edit-more summary').click()");
    await click(action,id);
  }
  async function moveExtra(destination,before=''){
    await expandTask(extra);await taskMenu('move',extra);
    await evaluate(`{const f=dialog.querySelector('#dialogform');f.elements.dest.value=${JSON.stringify(destination)};f.elements.dest.dispatchEvent(new Event('change',{bubbles:true}));f.elements.before.value=${JSON.stringify(before)};f.requestSubmit()}`);
  }
  await moveExtra('@'+standalone);
  assert.equal(await evaluate('locationOf('+JSON.stringify(extra)+').parent'),standalone);
  assert.equal(await evaluate('taskGraph.get('+JSON.stringify(standalone)+').status'),'阻塞');
  await moveExtra(otherMain,standalone);
  assert.ok(await evaluate(`current().main===locationOf('${extra}').id&&findChain(current().main).order.indexOf('${standalone}')===findChain(current().main).order.indexOf('${extra}')+1`));
  assert.deepEqual(await evaluate(`{const c=findCard('${standalone}');[c.status,c.block,taskGraph.get(c.id).children.length]}`),['阻塞','等待联签',0]);
  await moveExtra(otherMain,parentTask);
  assert.equal(await evaluate('findChain(current().main).order[0]'),extra);
  await click('tc-focus',extra);await taskMenu('remove',extra);
  await evaluate("dialog.querySelector('#dialogform').requestSubmit()");
  assert.equal(await evaluate('taskLevel'),null);
  assert.equal(await evaluate('localCards().some(c=>c.id==='+JSON.stringify(extra)+')'),false);
  await click('people');
  await evaluate(`board.querySelector('[data-member=profile][data-key="${person}"]').click()`);
  await evaluate(`board.querySelector('.profile-links [data-act=jump][data-id="${task}"]').click()`);
  await expectTaskCanvas('项目甲');
  assert.ok(await evaluate(`board.querySelector('[data-task="${task}"] [data-act=tc-toggle]').getAttribute('aria-expanded')==='true'&&!dialog.open`));
  await click('atlas-skills');await click('plain-skills');
  await evaluate("const search=board.querySelector('#skill-search');search.value='报告';search.dispatchEvent(new Event('input',{bubbles:true}))");
  assert.equal(await evaluate("board.querySelectorAll('[data-act=skill-find]').length"),1);
  const beforeSearch=await evaluate('[...expandedSkills]');
  await click('skill-find',otherSkill);
  assert.deepEqual(await evaluate('[...expandedSkills]'),beforeSearch,'search must not expand cards');
  assert.equal(await evaluate('SkillInspector.current()'),otherSkill);
  await evaluate("document.querySelector('#skill-inspector [data-sd=more]').click();document.querySelector('.sd-menu [data-sd=remove]').click()");
  await evaluate("dialog.querySelector('form').requestSubmit()");
  assert.equal(await evaluate('model.skillEdges.length'),0);
  if(!await evaluate('expandedSkills.has('+JSON.stringify(skill)+')'))await click('skill-open',skill);
  const zoomCheck=await evaluate(`(()=>{
    const surface=board.querySelector('.skill-surface'),box=surface.getBoundingClientRect(),x=175,y=125;
    const wheel=new WheelEvent('wheel',{clientX:box.left+x,clientY:box.top+y,deltaY:-230,bubbles:true,cancelable:true});
    const anchor=wheel.clientX-box.left,world=(anchor-cameraX)/skillZoom;
    surface.dispatchEvent(wheel);
    return {level:skillLevel,zoom:skillZoom,error:Math.abs(cameraX+world*skillZoom-anchor)};
  })()`);
  assert.ok(zoomCheck.level===null&&zoomCheck.zoom>1&&zoomCheck.error<0.001,JSON.stringify(zoomCheck));
  const rootView=await evaluate('[cameraX,cameraY,skillZoom]');
  await click('skill-enter',skill);
  assert.equal(await evaluate('skillLevel'),skill);
  await click('people');await click('branch-enter',skill);assert.equal(await evaluate('skillLevel'),skill);
  await click('skill-add');await submit('需求验收');
  const firstChild=await evaluate('selectedSkill');
  assert.ok(await evaluate('model.people[0].skills.includes(selectedSkill)&&!model.people[0].skills.includes(skillLevel)'));
  await click('skill-add');await submit('质量复核');
  const secondChild=await evaluate('selectedSkill');
  await click('skill-level');
  assert.deepEqual(await evaluate('[cameraX,cameraY,skillZoom]'),rootView);
  const vertex=id=>'[data-vertex="'+id+'"]';
  const xy=id=>evaluate(`(()=>{const el=board.querySelector(${JSON.stringify(vertex(id))});return [el.offsetLeft,el.offsetTop]})()`);
  assert.equal(await evaluate("board.querySelectorAll('.frame-children > [data-vertex]').length"),2);
  await click('skill-members',skill);
  assert.ok(await evaluate("dialog.querySelector('[data-owner]').disabled"));
  await click('cancel');
  const oldPos=await xy(secondChild),rev=await evaluate('session.revision');
  await click('skill-open',firstChild);
  assert.notDeepEqual(await xy(secondChild),oldPos,'sibling should temporarily yield');
  const openedView=await evaluate('[cameraX,cameraY,skillZoom]');
  await click('skill-enter',firstChild);
  await click('skill-back');
  assert.equal(await evaluate('skillLevel'),null,'nested focus returns to originating canvas');
  assert.deepEqual(await evaluate('[cameraX,cameraY,skillZoom]'),openedView);
  assert.ok(await evaluate("expandedSkills.size===2"));
  await click('skill-open',firstChild);
  assert.deepEqual(await xy(secondChild),oldPos);
  assert.equal(await evaluate('session.revision'),rev,'view changes must not save layout');
  await click('skill-open',secondChild);await click('skill-members',secondChild);
  await evaluate("dialog.querySelector('[data-owner]').click()");await click('cancel');
  await click('skill-enter',firstChild);await click('skill-add');await submit('验证用例');
  await click('skill-back');await click('skill-open',firstChild);
  assert.equal(await evaluate("board.querySelectorAll('.frame-children .frame-children > [data-vertex]').length"),1);
  assert.ok(await evaluate("board.querySelectorAll('.unfolded').length>=3"));
  await expectExpandedHeader('.skill-group',['.frame-head','.frame-detail']);
  await shortcut(face(skill),'c',true);await shortcut(face(skill),'v',true);
  const copiedSkill=await evaluate('pickedCard.id');
  assert.notEqual(copiedSkill,skill);assert.equal(await evaluate('skillIndex.subtree(pickedCard.id).length'),4);
  await shortcut('#skill-search','Delete');assert.equal(await evaluate('dialog.open'),false);
  await shortcut(face(copiedSkill),'Delete');await evaluate("dialog.querySelector('#skill-delete').requestSubmit()");
  await evaluate('focusSkill('+JSON.stringify(skill)+')');
  const grandchild=await evaluate('skillIndex.children.get('+JSON.stringify(firstChild)+')[0]');
  await click('skill-port',grandchild);await click('skill-open',secondChild);
  assert.equal(await evaluate("board.querySelectorAll('.cross-wires .relation').length"),1);
  await click('skill-members',skill);
  assert.equal(await evaluate("dialog.querySelector('[data-owner]').disabled"),false);
  await evaluate("dialog.querySelector('[data-owner]').click()");
  assert.equal(await evaluate('model.people[0].skills.length'),0);
  await evaluate("dialog.querySelector('[data-owner]').click()");
  assert.equal(await evaluate('model.people[0].skills.length'),2);await click('cancel');
  await click('people');await openProfile(person);await submit('成员甲',{status:'已离队'});
  await click('atlas-skills');await click('plain-skills');await click('skill-members',skill);
  assert.ok(await evaluate("!board.querySelector('.skill-surface').textContent.includes('成员甲')&&dialog.textContent.includes('已离队 · 1 人掌握')"));
  await click('cancel');await click('skill-enter',skill);
  if(!await evaluate('expandedSkills.has('+JSON.stringify(secondChild)+')'))await click('skill-open',secondChild);
  await click('skill-move',secondChild);
  assert.ok(await evaluate("!!dialog.querySelector('.skill-folders')&&!dialog.querySelector('select')"));
  await evaluate(`dialog.querySelector('[data-folder-toggle]').click();dialog.querySelector('[data-folder-toggle]').click();
    dialog.querySelector('[data-folder-pick=""]').click();dialog.querySelector('form').requestSubmit()`);
  assert.equal(await evaluate('skillLevel'),null);
  assert.equal(await evaluate('model.skills[selectedSkill].parent'),null);
  // Exercise directory gestures on an isolated forest in the temporary smoke database.
  const beforeTransfers=await evaluate('structuredClone(model)');
  await evaluate(`model.skills={root:{name:'综合',note:'',x:0,y:0},branch:{parent:'root',name:'分支',x:0,y:0},
    a:{parent:'branch',name:'甲项',x:0,y:0},b:{parent:'branch',name:'乙项',x:300,y:0},c:{parent:'root',name:'丙项',x:600,y:0}};
    model.skillEdges=[];model.people=[{id:'p',name:'甲',status:'在队',skills:['a','b']},{id:'q',name:'乙',status:'在队',skills:['a'],exploring:['c']},
      {id:'r',name:'离队成员',status:'已离队',skills:['c']}];expandedSkills.clear();render()`);
  const rootCard='[data-vertex="root"]';
  const coverage=id=>rootCard+' [data-person="'+id+'"][data-field="skills"]';
  assert.ok(await evaluate(`board.querySelector('${rootCard}').matches('.exploring')&&board.querySelector('.team-coverage').textContent.includes('2/3')&&
    !board.querySelector('.holders').textContent.includes('离队成员')&&!(board.querySelector('.holders').textContent.includes('完整掌握'))`));
  await evaluate(`board.querySelector('${coverage('p')} small').click()`);
  assert.deepEqual(await evaluate("Array.from(dialog.querySelectorAll('li'),el=>el.textContent)"),['分支 › 甲项','分支 › 乙项']);
  await click('cancel');
  await evaluate("board.querySelector('[data-person=q][data-field=exploring]').click()");
  assert.deepEqual(await evaluate("Array.from(dialog.querySelectorAll('li'),el=>el.textContent)"),['丙项']);
  await click('cancel');
  await evaluate("model.people[0].skills.push('c');model.peopleDisplay='avatars';render()");
  assert.ok(await evaluate(`board.querySelector('${rootCard}').matches('.mastered')&&board.querySelector('${coverage('p')}').closest('.coverage-row').textContent.includes('完整掌握')&&
    !!board.querySelector('${coverage('p')} .member-avatar')&&board.querySelector('${coverage('q')}').closest('.coverage-row').textContent.includes('分项掌握')`));
  await evaluate('model='+JSON.stringify(beforeTransfers));
  await evaluate(`model.skills={one:{note:'',name:'甲',x:24,y:24},two:{note:'',name:'乙',x:305,y:24},folder:{note:'',name:'目录',x:24,y:220},leaf:{note:'',name:'子项',parent:'one',x:24,y:24}};
    model.skillEdges=[{from:'one',to:'two',label:'关联'}];for(const p of model.people){p.skills=[];p.exploring=[]}
    model.people[0].skills=['leaf'];model.people[0].exploring=['folder'];
    expandedSkills.clear();cameraX=0;cameraY=0;skillZoom=1;render()`);
  const fromPoint=await point(face('two')),folderPoint=await point(face('folder'));
  await gesture(fromPoint,folderPoint,'quick');
  assert.equal(await evaluate("model.skills.two.parent??null"),null);
  await evaluate("Object.assign(model.skills.two,{x:305,y:24});render()");
  await gesture(await point(face('two')),await point(face('folder')),true);
  assert.equal(await evaluate('model.skills.two.parent'),'folder');
  assert.ok(await evaluate("skillIndex.stats.get('folder').explorers.has(model.people[0].id)"));
  for(const id of ['one','folder']){
    const pos=await point(face(id));
    for(const type of ['mouseMove','mouseDown','mouseUp']){
      win.webContents.sendInputEvent({type,...pos,button:'left',clickCount:1,modifiers:['control']});await waitFrame();
    }
  }
  assert.deepEqual(await evaluate('[...pickedCards]'),['one','folder']);
  assert.equal(await evaluate('expandedSkills.size'),0);
  await shortcut('.skill-surface','c',true);await shortcut('.skill-surface','v',true);
  assert.equal(await evaluate('Object.keys(model.skills).length'),10);
  assert.equal(await evaluate('model.skillEdges.length'),2);
  await shortcut(face('one'),'x',true);
  await click('skill-open','one');
  await shortcut(face('leaf'),'v',true);
  assert.ok(await evaluate("!!cardClipboard.cut&&model.skills.one.parent==null"));
  await shortcut(face('folder'),'v',true);
  assert.ok(await evaluate("model.skills.one.parent==='folder'&&!cardClipboard&&model.skillEdges.some(e=>e.from==='one'&&e.to==='two')"));
  await click('skill-enter','folder');await click('skill-fit');
  for(const id of ['one','two']){
    const pos=await point(face(id));
    for(const type of ['mouseDown','mouseUp']){
      win.webContents.sendInputEvent({type,...pos,button:'left',clickCount:1,modifiers:['control']});await waitFrame();
    }
  }
  await shortcut('.skill-surface','x',true);
  assert.deepEqual(await evaluate('cardClipboard.roots'),['one','two']);
  await click('skill-back');await evaluate("pickCardElement(null)");
  await shortcut('.skill-surface','v',true);
  assert.ok(await evaluate("model.skills.one.parent===null&&model.skills.two.parent===null&&!cardClipboard&&model.skillEdges.some(e=>e.from==='one'&&e.to==='two')"));
  await evaluate('model='+JSON.stringify(beforeTransfers)+';expandedSkills.clear();save();render()');
  await click('people');
  await evaluate("board.querySelector('[data-member=member-chat]').click();agentPane.querySelector('#graph-input').value='仅属于甲团队的草稿';agentPane.querySelector('#graph-input').dispatchEvent(new Event('input'));document.querySelector('#agent-dock-hide').click()");
  await click('manage-teams');await expectHeading('团队管理');await click('team-create');await submit('验收乙');
  assert.ok(await evaluate("!agentPane.querySelector('#graph-input')&&!agentPane.textContent.includes('仅属于甲团队的草稿')"));
  await click('people');
  assert.equal(await evaluate('model.people.length+model.cards.length+model.spaces.length'),0);
  assert.equal(await evaluate('teamArchive().entries.length+teamArchive().photos.length+teamArchive().intros.length'),0);
  await click('usage');await evaluate("loadUsage('30d')");
  assert.equal(await evaluate('usageData.recent.length'),0);
  assert.ok(await evaluate("board.textContent.includes('这段时间还没有调用')"));
  await click('people');
  assert.equal(await evaluate('model.memberFields.length'),0);
  assert.ok(!(await evaluate("board.textContent.includes('成员甲')")));
  await click('atlas-skills');await click('plain-skills');assert.equal(await evaluate("board.querySelector('#canvas-people-mode').value"),'compact');
  assert.equal(await evaluate('Object.keys(model.skills).length'),0);await click('skill-add');await submit('技能乙');
  await click('manage-teams');await click('team-rename');await submit('团队乙');
  const second=await evaluate('session.active');
  await click('team-select',first);
  await expectArchiveHome();
  await click('space',project);
  await expectTaskCanvas('项目甲');
  await expectProjectProgress('推进中',{'已完成':1,'推进中':1});
  assert.equal(await evaluate('model.spaces.length'),2);
  assert.equal(await evaluate('model.cards[0].status'),'推进中');
  assert.equal(await evaluate('model.taskEdges.length'),1);
  assert.ok(!(await evaluate("board.textContent.includes('知识卡乙')")));
  await click('manage-teams');await click('team-select',second);await click('manage-teams');
  await click('team-delete');await submit('团队乙');
  assert.equal(await evaluate('session.teams.length'),1);
  assert.equal(await evaluate('session.active'),first);
  await evaluate('chooseDirectory()');
  assert.equal(await evaluate('session.teams.length'),0);
  await click('team-create');await submit('另一个目录的团队');
  await evaluate('chooseDirectory()');
  assert.equal(await evaluate('session.active'),first);
  assert.equal(await evaluate('model.cards[0].name'),'任务甲');
  await expectArchiveHome();
  await click('space',project);
  await expectTaskCanvas('项目甲');
  await photoLoaded('.tc-person');
  assert.equal(await evaluate("board.querySelector('#canvas-people-mode').value"),'avatars');
  const normalSize=win.getContentSize();
  win.setContentSize(805,700);await waitFrame();
  assert.ok(await headingFits(),'Narrow project header and progress strip');
  await expectProjectProgress('推进中',{'已完成':1,'推进中':1});
  win.setContentSize(...normalSize);await waitFrame();
  // Exercise folder operations through the same menu, forms and navigation used in the sidebar.
  const directoryBaseline=await evaluate('structuredClone(model)');
  const directorySubmit=name=>evaluate(`{const f=dialog.querySelector('#directory-form');f.elements.name.value=${JSON.stringify(name)};f.requestSubmit()}`);
  const sidebarMenu=(kind,id)=>evaluate(`board.querySelector('[data-dir-kind="${kind}"][data-dir-id="${id}"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:30,clientY:120}))`);
  await click('atlas-skills');await click('dir-s-new');await directorySubmit('技能目录甲');
  const dirA=await evaluate('treeFolder');
  await click('dir-s-new',dirA);await directorySubmit('技能目录乙');const dirB=await evaluate('treeFolder');
  await click('branch-new',dirB);await submit('目录内技能');
  const filedSkill=await evaluate("Object.keys(model.skills).find(k=>model.skills[k].name==='目录内技能')");
  assert.equal(await evaluate('model.skills['+JSON.stringify(filedSkill)+'].directory'),dirB);
  assert.equal(await evaluate("board.querySelectorAll('.skill-network > [data-vertex]').length"),1);
  await sidebarMenu('s',filedSkill);await click('dir-s-move',filedSkill);
  await evaluate(`{const f=dialog.querySelector('#directory-form');f.elements.dest.value=${JSON.stringify(dirA)};f.requestSubmit()}`);
  assert.equal(await evaluate('model.skills['+JSON.stringify(filedSkill)+'].directory'),dirA);
  // Drive Chromium's sidebar drag handlers with the same DataTransfer across the gesture.
  const dragSidebar=async(dest,finish='drop',hover=false,kind='s',sourceId=filedSkill,targetKind=kind)=>{
    return evaluate(`(async()=>{
      const row=(k,id)=>board.querySelector('[data-dir-kind="'+k+'"][data-dir-id="'+id+'"]');
      const source=row(${JSON.stringify(kind)},${JSON.stringify(sourceId)}),target=row(${JSON.stringify(targetKind)},${JSON.stringify(dest)}),transfer=new DataTransfer();
      const send=(el,type)=>el.dispatchEvent(new DragEvent(type,{dataTransfer:transfer,bubbles:true,cancelable:true}));
      if(!source.draggable)throw Error('Skill row must be draggable');
      send(source,'dragstart');const accepted=!send(target,'dragover');
      if(${hover}){
        await new Promise(r=>setTimeout(r,650));
        if(target.querySelector('.dir-toggle').getAttribute('aria-expanded')!=='true')throw Error('Folder did not expand');
      }
      if(${JSON.stringify(finish)}==='drop')send(target,'drop');
      send(source,'dragend');
      const m=window.leader.state().value.model,id=${JSON.stringify(sourceId)};
      const moved=${kind==='s'}?m.skills[id]:m.spaces.find(s=>s.id===id);
      return {accepted,dest:moved.directory??null,
        clean:!board.querySelector('.dir-drop-target,.dir-drag-source')};
    })()`);
  };
  if(await evaluate(`dirExpanded('s',${JSON.stringify(dirB)})`))await click('dir-s-toggle',dirB);
  assert.deepEqual(await dragSidebar(dirB,'cancel',true),{accepted:true,dest:dirA,clean:true});
  assert.deepEqual(await dragSidebar(dirB),{accepted:true,dest:dirB,clean:true});
  assert.deepEqual(await dragSidebar(dirB),{accepted:false,dest:dirB,clean:true});
  assert.deepEqual(await dragSidebar(''),{accepted:true,dest:null,clean:true});
  assert.deepEqual(await dragSidebar(dirA),{accepted:true,dest:dirA,clean:true});
  await click('dir-s-toggle',dirA);
  assert.equal(await evaluate(`!!board.querySelector('.side [data-dir-id="${filedSkill}"]')`),false);
  await click('dir-s-toggle',dirA);
  await click('dir-s-open',dirA);await expectHeading('技能目录甲');
  assert.ok(await evaluate("!!board.querySelector('.forest-roots path')"));
  await evaluate(`{const old=current();delete old.chainOnly;delete old.grouped;save();applyState(window.leader.state().value)}`);
  await click('space',project);await expectTaskCanvas('项目甲');
  assert.equal(await evaluate(`board.querySelector('[data-dir-id="${project}"]').dataset.dirType`),'chain');
  await sidebarMenu('p',project);
  assert.ok(await evaluate("!canvasMenu.querySelector('[data-act=dir-p-new]')"));
  await evaluate("closeCanvasMenu()");await sidebarMenu('p','');
  await evaluate("canvasMenu.querySelector('[data-act=dir-p-new]').click()");
  assert.equal(await evaluate("dialog.querySelector('h2').textContent"),'新建子项目');
  await directorySubmit('子项目甲');
  const sub=await evaluate('projectFolder');
  await click('dir-p-chain',sub);await directorySubmit('验收链');
  const chainSpace=await evaluate('spaceId');await expectTaskCanvas('验收链');
  await click('dir-p-edit',chainSpace);await directorySubmit('验收链改名');
  await expectTaskCanvas('验收链改名');
  assert.equal(await evaluate(`projectDirs.nodes.get(${JSON.stringify(sub)}).name`),'子项目甲');
  await click('dir-p-edit',chainSpace);await directorySubmit('验收链');
  await createTask('new',await evaluate('current().main'),'子目录测试任务');
  await click('space',sub);await expectHeading('子项目甲');
  assert.ok(await evaluate("!!board.querySelector('.atlas-chains')"));
  await sidebarMenu('p',project);await click('dir-p-move',project);
  await evaluate(`{const f=dialog.querySelector('#directory-form');f.elements.dest.value=${JSON.stringify(sub)};f.requestSubmit()}`);
  await click('dir-p-menu',sub);await click('dir-p-new',sub);await directorySubmit('内层项目');
  const inner=await evaluate('projectFolder');
  const dragProject=(id,dest,finish='drop',hover=false)=>dragSidebar(dest,finish,hover,'p',id);
  assert.deepEqual(await dragProject(sub,inner),{accepted:false,dest:null,clean:true});
  assert.deepEqual(await dragProject(sub,sub),{accepted:false,dest:null,clean:true});
  assert.deepEqual(await dragSidebar(dirA,'drop',false,'p',project,'s'),{accepted:false,dest:sub,clean:true});
  if(await evaluate(`dirExpanded('p',${JSON.stringify(inner)})`))await click('dir-p-toggle',inner);
  assert.deepEqual(await dragProject(project,inner,'cancel',true),{accepted:true,dest:sub,clean:true});
  assert.deepEqual(await dragProject(project,inner),{accepted:true,dest:inner,clean:true});
  assert.deepEqual(await dragProject(inner,''),{accepted:true,dest:null,clean:true});
  assert.deepEqual(await dragProject(inner,sub),{accepted:true,dest:sub,clean:true});
  assert.deepEqual(await dragProject(project,inner),{accepted:false,dest:inner,clean:true});
  await click('space',sub);await expectHeading('子项目甲');
  await click('space',project);await expectTaskCanvas('项目甲');
  assert.ok(await evaluate(`folderProgress.get(${JSON.stringify(sub)}).total===1+taskGraph.projectSummary(${JSON.stringify(project)}).total&&
    window.leader.state().value.model.spaces.find(s=>s.id===${JSON.stringify(chainSpace)}).directory===${JSON.stringify(sub)}`));
  assert.deepEqual(await dragProject(project,''),{accepted:true,dest:null,clean:true});
  assert.equal(await evaluate(`window.leader.state().value.model.spaces.find(s=>s.id===${JSON.stringify(project)}).directory`),null);
  await sidebarMenu('s',dirA);await click('dir-s-delete',dirA);await directorySubmit('技能目录甲');
  assert.ok(await evaluate('!model.skills['+JSON.stringify(filedSkill)+']'));
  await evaluate('model='+JSON.stringify(directoryBaseline)+';treeFolder=null;projectFolder=null;enterProject('+JSON.stringify(project)+');save();render()');
  if(process.env.LEADER_PREVIEW_DIR){
    win.setContentSize(1350,1000);
    await evaluate("clearTimeout(messageTimer);document.getElementById('msg').textContent=''");
    const capture=async name=>{
      await evaluate('document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))');
      const image=await win.webContents.capturePage();
      require('node:fs').writeFileSync(require('node:path').join(process.env.LEADER_PREVIEW_DIR,name+'.png'),image.toPNG());
    };
    await evaluate(`(()=>{
      session.teams[0].name='BIOS 课题组';
      current().name='国网 Agent 项目';
      const photographed=model.people[0];
      model.people=[{id:photographed.id,avatarVersion:photographed.avatarVersion,name:'林予',gender:'女',info:{}},{id:'b',name:'陈嘉',gender:'男',info:{}},{id:'c',name:'许宁',gender:'女',info:{}}];
      model.skills.arch={name:'架构设计',note:'',x:24,y:194};
      model.people.forEach((p,i)=>{p.skills=i===0?['arch']:[];p.status=i===1?'已离队':'在队'});
      const names=['立项申报','项目推进','结题验收','架构设计','模块开发','集成验收','输入接口','分析模块','结果校验'];
      const status=['已完成','未开始','未开始','已完成','未开始','未开始','已完成','阻塞','推进中'];
      const a=photographed.id,owners=[[a],[a,'c'],[],[a],['c'],[],[a,'c'],[a],[a,'c']];
      model.cards=names.map((name,i)=>({id:'c'+i,space:spaceId,name,status:status[i],owners:owners[i],note:'',due:i===2?'2026-12-30':'',block:i===7?'等待接口确认':''}));
      for(const i of [0,3])model.cards[i].completedAt=new Date(Date.now()-(i===0?12:3)*86400000).toISOString();
      model.taskEdges=[{from:'c0',to:'c1',kind:'dependency',label:''},{from:'c1',to:'c2',kind:'dependency',label:''},{from:'c3',to:'c4',kind:'dependency',label:'接口交付'}];
      const main=current().main;
      model.chains=[...model.spaces.filter(s=>s.id!==spaceId).map(s=>({id:s.main,name:'主任务链',parent:null,space:s.id,order:[]})),{id:main,name:'主任务链',space:spaceId,parent:null,order:['c0','c1','c2']},
        {id:'delivery',name:'研发交付',space:spaceId,parent:'c1',order:['c3','c4','c5']},
        {id:'modules',name:'模块实现',space:spaceId,parent:'c4',order:['c6','c7','c8']}];
      render();
    })()`);
    await click('space',project);await expectTaskCanvas('国网 Agent 项目');
    await expectProjectProgress('阻塞',{'已完成':3,'未开始':2,'阻塞':1,'推进中':1});
    assert.deepEqual(await evaluate("Array.from(board.querySelectorAll('.nav-item.active .project-progress-track > span'),s=>s.dataset.state)"),['已完成','推进中','阻塞','未开始']);
    assert.deepEqual(await evaluate("Array.from(board.querySelectorAll('[data-task=c1] > .task-progress > span'),s=>s.classList[0])"),['done','done','active','blocked','pending']);
    await capture('项目任务画布');
    await evaluate("model.peopleDisplay='compact';render()");await capture('任务负责人-简练');
    await evaluate("model.peopleDisplay='avatars';render()");await photoLoaded('.tc-person');await capture('任务负责人-头像');
    await expandTask('c1');await expandTask('c4');
    await capture('项目任务链');
    await click('tc-focus','c1');
    assert.deepEqual(await evaluate("taskGraph.get('c4').counts"),{'未开始':0,'推进中':1,'阻塞':1,'已完成':1});
    await capture('项目聚焦');
    await click('people');await capture('成员信息管理');
    await openProfile(await evaluate('model.people[0].id'));await capture('个人档案');await click('people');
    await evaluate("board.querySelector('th[data-column=note]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:540,clientY:290}))");await capture('表头菜单');await evaluate("board.querySelector('#column-menu').hidePopover()");
    await click('agent-settings');await waitFor("!!board.querySelector('#api-base')");await capture('智能体API设置');
    await click('usage');await evaluate("loadUsage('7d')");
    await capture('智能体用量');
    await evaluate(`(()=>{
      model.skills={research:{name:'需求分析',note:'提炼问题、范围与验收标准',x:28,y:125},
        arch:{name:'架构设计',note:'定义模块边界与接口',x:326,y:30},
        review:{name:'项目评审',note:'评估里程碑与交付质量',x:326,y:350},
        test:{name:'集成验证',note:'覆盖关键链路与接口',x:624,y:125}};
      model.skillEdges=[{from:'research',to:'arch',label:'前置'},{from:'research',to:'review',label:''},{from:'arch',to:'test',label:''}];
      model.skills.design={name:'接口设计',parent:'arch',note:'定义输入与输出',x:0,y:0};
      model.skills.integration={name:'集成设计',parent:'arch',note:'梳理组件依赖',x:226,y:80};
      model.skills.contract={name:'接口契约',parent:'design',note:'',x:0,y:0};
      model.skillEdges.push({from:'design',to:'integration',label:'前置'});
      model.people[0].exploring=['review','integration'];model.people[0].skills=['research','contract'];model.people[1].skills=['integration'];model.people[2].skills=['research','test'];
      view='skills';render();
    })()`);
    await click('work');await evaluate("workPerson=model.people[0].id;render()");
    assert.ok(await evaluate("!!board.querySelector('[data-act=skill-profile][data-id=review]')"));
    await evaluate("const tree=board.querySelector('.assignment .work-tree');tree.querySelector('[data-work-folder]').click()");
    assert.ok(await evaluate("tree.querySelector('[data-act=jump]').closest('.work-tree-row').hidden"));
    await evaluate("tree.querySelector('[data-work-folder]').click()");
    assert.ok(await evaluate("!tree.querySelector('[data-act=jump]').closest('.work-tree-row').hidden"));
    assert.equal(await evaluate("board.querySelector('[data-id=integration][data-act=skill-profile]').closest('.work-tree-row').dataset.depth"),'1');
    await capture('成员工作台');
    await evaluate("board.querySelector('#work-person').click()");await photoLoaded('#work-roster');await capture('工作台成员选择');
    await evaluate("board.querySelector('#work-roster').hidePopover()");await click('atlas-skills');await click('plain-skills');
    await click('skill-open','arch');
    await click('skill-fit');
    await capture('团队技能树');
    await click('skill-open','design');await click('skill-fit');await capture('嵌套技能框');
    await click('atlas-skills');
    assert.ok(await evaluate(`(()=>{const tier=id=>Number(board.querySelector('[data-skill-pin="'+id+'"]').dataset.tier);
      return tier('research')<tier('arch')&&tier('arch')===tier('review')&&tier('arch')<tier('test')&&board.querySelectorAll('.forest-links .skill-flow').length===3})()`));
    await capture('技能树超级可视化');
    await click('graph-chat');await evaluate("agentPane.querySelector('[data-suggest]').click()");
    assert.ok(await evaluate("agentPane.querySelector('#graph-input').value.includes('技能')"));
    await capture('技能树智能体');await evaluate("document.querySelector('#agent-dock-hide').click()");
    await click('atlas-projects');await capture('项目超级可视化');
    await click('plain-projects');await capture('项目总览编辑画布');
    await click('atlas-skills');await click('plain-skills');
    win.setContentSize(805,700);await waitFrame();
    await click('skill-fit');
    assert.ok(await headingFits(),'Narrow skill header');
    assert.ok(await evaluate(`(()=>{
      const viewport=board.querySelector('.skill-board').getBoundingClientRect();
      return [...board.querySelectorAll('[data-vertex]')].every(el=>{
        const r=el.getBoundingClientRect();
        return r.left>=viewport.left-1&&r.right<=viewport.right+1&&r.bottom<=viewport.bottom+1
      })
    })()`));
    await click('space',project);await expectTaskCanvas('国网 Agent 项目');
    assert.ok(await headingFits(),'Narrow project header');
  }
  assert.deepEqual(await evaluate('window.smokeErrors'),[],'Renderer raised an uncaught error');
  await click('space',project);
  assert.ok(await evaluate("!!board.querySelector('.tc-surface')"));
  await click('graph-chat');
  const beforeReloadWidth=await evaluate("document.querySelector('#agent-dock').getBoundingClientRect().width");
  assert.ok(beforeReloadWidth>0);
  await evaluate("document.querySelector('#agent-dock-hide').click()");
  const loaded=require('node:events').once(win.webContents,'did-finish-load');
  win.webContents.reload();
  await loaded;
  await expectArchiveHome();
  await evaluate("board.querySelector('[data-act=archive-assistant]').click()");
  assert.equal(await evaluate("document.querySelector('#agent-dock').getBoundingClientRect().width"),beforeReloadWidth);
  assert.equal(await evaluate('session.active'),first);
}
module.exports={run};

