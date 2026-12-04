'use strict';
function archiveSourceGroups(archive,folderId){
  const files=new Map(archive.files.map(f=>[f.id,f])),albums=new Map(archive.albums.map(a=>[a.id,a.name]));
  const folders=new Map(archive.folders.map(f=>[f.id,f]));
  const folderPath=id=>{
    const path=[];for(let f=folders.get(id);f;f=folders.get(f.parent))path.unshift(f);
    return path;
  };
  const source=(ref,label,detail='',originals=[],selected=true)=>({ref,label,detail,selected,
    originals:originals.map(id=>files.get(id)).filter(Boolean)});
  const group=(label,items)=>({label,items});
  // A folder launch scopes the initial selection. Other sections remain available in the picker.
  return [
    group('团队名片',[
      source('avatar','团队头像',archive.avatar?'已设置':'尚未设置',archive.avatar?[archive.avatar]:[],!folderId),
      ...archive.intros.map(i=>source('intro:'+i.id,i.name,i.id===archive.defaultIntro?'默认介绍':'介绍文案',i.file?[i.file]:[],!folderId))
    ]),
    group('相册',archive.albums.map(a=>source('album:'+a.id,a.name,'相册',[],!folderId))),
    group('照片',archive.photos.map(p=>source('photo:'+p.id,p.name,albums.get(p.album)||'', [p.file],!folderId))),
    group('照片墙',archive.walls.map(w=>source('wall:'+w.id,w.name,w.items.length+' 张照片'+(w.id===archive.homeWall?' · 首页置顶':''),[],!folderId))),
    group('履历目录',archive.folders.map(f=>{
      const path=folderPath(f.id);
      return source('folder:'+f.id,f.name,path.slice(0,-1).map(p=>p.name).join(' / '),[],!folderId||path.some(p=>p.id===folderId));
    })),
    group('团队履历',archive.entries.map(e=>{
      const path=folderPath(e.folder);
      return source('entry:'+e.id,e.name,path.map(p=>p.name).join(' / ')||'履历根目录',e.files,!folderId||path.some(p=>p.id===folderId));
    }))
  ];
}
function archivePickerGroups(groups){
  return groups.filter(g=>g.items.length).map((g,i)=>'<section class="archive-pick-group"><header><strong>'+g.label+'</strong>'+
    '<button type="button" data-select-group="'+i+'">全选本组</button></header>'+g.items.map(item=>
      '<div class="archive-choice"><label><input type="checkbox" data-archive-ref="'+h(item.ref)+'" '+(item.selected?'checked':'')+'> '+h(item.label)+'</label>'+
      '<small>'+h(item.detail)+'</small>'+item.originals.map(f=>'<label class="archive-original"><input type="checkbox" data-original="'+h(f.id)+'"> 读取原件 · '+h(f.name)+'</label>').join('')+'</div>').join('')+'</section>').join('');
}
function openArchiveAgent(folderId=null,fresh=false){
  const key=JSON.stringify(['archive',folderId]);
  if(!fresh&&resumeAgentPane(key))return;
  const p=startPanel('archive-agent',key),files=new Map(),labels=new Map();
  let currentArchive=teamArchive();
  function loadSources(){
    const groups=archiveSourceGroups(currentArchive,folderId);
    labels.clear();files.clear();
    for(const item of groups.flatMap(g=>g.items))labels.set(item.ref,item.detail?item.label+' · '+item.detail:item.label);
    for(const f of currentArchive.files){files.set(f.id,f);labels.set('file:'+f.id,f.name)}
    return archivePickerGroups(groups);
  }
  const choices=loadSources();
  pane('团队档案智能体','<div class="graph-chat canvas-chat"><div class="chat-session"><div class="chat-context"><span class="agent-symbol">'+uiIcon('sparkle')+'</span><div><strong>'+h(teamName())+'</strong><small>'+h(folderId?labels.get('folder:'+folderId):'全部团队档案')+'</small></div></div><button type="button" id="archive-chat-new">新对话</button></div>'+
    '<div class="archive-agent-options"><label>用途 <select id="archive-mode"><option value="maintain">维护团队档案</option><option value="write">撰写团队文档</option></select></label><span id="archive-output-options" hidden><label>导出为 <select id="archive-format"><option value="docx">Word (.docx)</option><option value="xlsx">Excel (.xlsx)</option><option value="pptx">PowerPoint (.pptx)</option><option value="md">Markdown (.md)</option><option value="txt">纯文本 (.txt)</option></select></label> <label class="archive-template-pick">选择模板<input id="archive-template" type="file" accept=".docx,.xlsx,.pptx,.md,.txt"></label></span></div>'+
    '<p class="archive-mode-hint" id="archive-mode-hint"></p><div id="archive-template-info"></div><details class="archive-source-picker"><summary>选择档案材料</summary>'+
    '<div class="archive-picker-tools"><input type="search" id="archive-sources-search" aria-label="查找档案材料" placeholder="查找名称、目录或原件">'+
    '<button type="button" data-sel="all">全选</button><button type="button" data-sel="none">清空</button></div><div class="archive-pick-groups">'+choices+'</div><small class="archive-no-matches" hidden>没有匹配的材料</small></details>'+
    '<div class="graph-log" aria-live="polite"></div><div class="graph-review archive-review" hidden></div><div class="chat-compose"><textarea id="archive-agent-input" rows="3" placeholder="添加材料，或描述想整理的成果和归档要求…"></textarea>'+
    attachmentInput('archive-materials')+'<div class="archive-batch-progress" role="status" aria-live="polite" hidden><span></span><progress aria-label="已识别材料"></progress></div><div class="tools chat-submit"><small>Enter 发送 · Shift+Enter 换行</small><button id="archive-send" type="button" class="primary">发送</button></div></div>'+
    '<small class="chat-disclosure">发送所选档案的文字和关联信息、勾选的原件、当前会话及附件。模板在本地填写。</small></div>');
  const q=selector=>agentPane.querySelector(selector),all=selector=>[...agentPane.querySelectorAll(selector)];
  const active=()=>sameAgentTeam(p);
  const log=q('.graph-log'),review=q('.graph-review'),mode=q('#archive-mode'),format=q('#archive-format'),input=q('#archive-agent-input');
  const batchProgress=q('.archive-batch-progress'),sendButton=q('#archive-send'),extracted=new Map();
  const materialLimits=()=>mode.value==='maintain'?{count:32,megabytes:96}:{count:8,megabytes:24};
  let previousAttachments=[],extractionPrompt=null,retryCompact=false;
  const tray=bindAttachments('archive-materials',{limits:materialLimits,onChange:items=>{
    const removed=previousAttachments.filter(file=>!items.includes(file));
    if(removed.length){
      for(const file of removed)extracted.delete(uploadIds.get(file));
      resetSourceContext();
    }else clearReview();
    clearBatchStatus();
    previousAttachments=[...items];
  }}),uploadIds=new WeakMap();
  let history=[],template=null,version=0;
  function clearReview(){review.hidden=true;review.onchange=null;review.replaceChildren()}
  function clearBatchStatus(){
    retryCompact=false;batchProgress.hidden=true;sendButton.textContent='发送';message('');
  }
  function showBatchStatus(done,count,text){
    batchProgress.hidden=false;batchProgress.querySelector('span').textContent=text;
    const progress=batchProgress.querySelector('progress');progress.max=count;progress.value=done;
  }
  function line(who,value){
    const row=document.createElement('p'),name=document.createElement('b');row.dataset.speaker=who==='你'?'user':'assistant';
    name.textContent=who+'　';row.append(name,document.createTextNode(value));log.append(row);scrollAgentConversation(log);return row;
  }
  function resetSourceContext(){
    // Avoid carrying a previous set of sources into a newly scoped request.
    if(history.length)line('系统','选材或用途已变更，后续回复以当前选材和新消息为准。');
    history=[];clearReview();
  }
  function updatePurpose(){
    const writing=mode.value==='write';
    q('#archive-output-options').hidden=!writing;q('#archive-template-info').hidden=!writing;
    q('#archive-mode-hint').textContent=writing?'只读档案 · 可编辑草稿并另存文档。':'可读写档案 · 先预览修改方案，勾选确认后写入。';
    input.placeholder=writing?'例如：用选中的简介和成果撰写一页合作说明…':'例如：将活动照片收入相册，并根据通知更新团队介绍…';
  }
  mode.onchange=()=>{resetSourceContext();extracted.clear();clearBatchStatus();tray.clear();previousAttachments=[];updatePurpose();input.focus()};
  updatePurpose();
  const refreshPicker=()=>{
    for(const row of all('.archive-choice')){
      const enabled=row.querySelector('[data-archive-ref]').checked;
      for(const el of row.querySelectorAll('[data-original]')){el.disabled=p.busy||!enabled;if(!enabled)el.checked=false}
    }
    const count=all('[data-archive-ref]:checked').length,binaries=new Set(all('[data-original]:checked').map(el=>el.dataset.original));
    q('.archive-source-picker summary').textContent='选材 · '+count+' 项档案'+(binaries.size?' · '+binaries.size+' 份原件':'');
    for(const g of all('.archive-pick-group')){
      const visible=[...g.querySelectorAll('.archive-choice:not([hidden]) [data-archive-ref]')];
      g.querySelector('header button').textContent=visible.length&&visible.every(el=>el.checked)?'取消本组':'全选本组';
    }
  };
  function sourcesChanged(){
    resetSourceContext();refreshPicker();clearBatchStatus();
    const allowedOriginals=new Set(all('[data-original]:checked').map(el=>'file:'+el.dataset.original));
    for(const id of extracted.keys())if(id.startsWith('file:')&&!allowedOriginals.has(id))extracted.delete(id);
  }
  const setIncluded=(nodes,value)=>{for(const cb of nodes)cb.checked=value;sourcesChanged()};
  for(const el of all('[data-sel]'))el.onclick=()=>setIncluded(all('[data-archive-ref]'),el.dataset.sel==='all');
  q('.archive-pick-groups').onclick=e=>{
    const btn=e.target.closest('[data-select-group]');if(!btn)return;
    const rows=[...btn.closest('section').querySelectorAll('.archive-choice:not([hidden]) [data-archive-ref]')];
    setIncluded(rows,!rows.every(el=>el.checked));
  };
  function filterPicker(){
    const term=q('#archive-sources-search').value.trim().toLocaleLowerCase();
    for(const row of all('.archive-choice'))row.hidden=!row.textContent.toLocaleLowerCase().includes(term);
    for(const group of all('.archive-pick-group'))group.hidden=!group.querySelector('.archive-choice:not([hidden])');
    q('.archive-no-matches').hidden=!!q('.archive-pick-group:not([hidden])');refreshPicker();
  }
  q('#archive-sources-search').oninput=filterPicker;
  q('.archive-source-picker').onchange=e=>{if(e.target.matches('[data-original],[data-archive-ref]'))sourcesChanged()};refreshPicker();
  q('#archive-chat-new').onclick=()=>{if(!p.busy)openArchiveAgent(folderId&&teamArchive().folders.some(f=>f.id===folderId)?folderId:null,true)};
  p.onWorkspaceChange=(includeCreated=false)=>{
    if(!active()||p.scope.revision===session.revision)return;
    p.scope=identity();
    const archive=teamArchive(),hadPlan=!!q('#archive-apply');
    if(currentArchive!==archive){
      currentArchive=archive;
      const selected=new Set(all('[data-archive-ref]:checked').map(el=>el.dataset.archiveRef));
      const known=new Set(all('[data-archive-ref]').map(el=>el.dataset.archiveRef));
      const originals=new Set(all('[data-original]:checked').map(el=>el.dataset.original));
      q('.archive-pick-groups').innerHTML=loadSources();
      for(const el of all('[data-archive-ref]'))el.checked=selected.has(el.dataset.archiveRef)||(includeCreated===true&&!known.has(el.dataset.archiveRef)&&el.defaultChecked);
      for(const el of all('[data-original]'))el.checked=originals.has(el.dataset.original);
      // Re-evaluate selections against the current archive before the next model call.
      if(includeCreated!==true||[...selected].some(ref=>!labels.has(ref)))history=[];
      extracted.clear();filterPicker();
      if(p.busy)busy(true);
      if(folderId)q('.chat-context small').textContent=labels.get('folder:'+folderId)||'原目录已移除';
    }
    if(hadPlan){clearReview();message('团队资料已更新，请再次发送要求以核对最新方案。')}
  };
  function displayTemplate(){
    const box=q('#archive-template-info');box.replaceChildren();format.disabled=!!template;
    if(!template)return;
    format.value=template.ext;
    const title=document.createElement('span');title.textContent=template.name+' · '+(template.choices?'按表头填表':template.fields.length+' 个模板字段');box.append(title);
    if(template.choices){
      const select=document.createElement('select');for(const [i,c] of template.choices.entries())select.add(new Option(c.label,i));
      select.onchange=()=>{template.table=template.choices[Number(select.value)];clearReview()};box.append(select);
    }
    const remove=document.createElement('button');remove.type='button';remove.textContent='移除模板';remove.onclick=()=>{version++;template=null;displayTemplate();clearReview()};box.append(remove);
  }
  q('#archive-template').onchange=async e=>{
    const f=e.target.files[0],request=++version;e.target.value='';if(!f)return;
    try{
      const parsed=await ArchiveDocs.template(f);if(!active()||request!==version)return;
      template=parsed;clearReview();displayTemplate();message('');
    }catch(err){if(active()&&request===version)message(err.message)}
  };
  format.onchange=clearReview;
  function busy(on){
    p.busy=on;
    for(const el of all('.archive-agent-options select,.archive-agent-options input,#archive-template-info button,#archive-template-info select,[data-sel],[data-select-group],[data-archive-ref],[data-original],#archive-chat-new,#archive-send,#archive-materials'))el.disabled=on;
    input.readOnly=on;
    const apply=q('#archive-apply');
    if(apply)apply.disabled=on||!q('[data-change]:checked');
    if(!on){format.disabled=!!template;refreshPicker()}
  }
  const refs=list=>list?.length?'来源：'+list.map(id=>labels.get(id)||id).join('、'):'来源：本次说明';
  async function readSource(source,scope){
    let file=source.file;
    if(!file){
      const bytes=await archiveRead(source.original,scope);
      file=new File([bytes],source.name,{type:files.get(source.original).mime});
    }
    return ArchiveDocs.materials([file]);
  }
  async function send(){
    if(p.busy)return;
    p.onWorkspaceChange();
    if(folderId&&!currentArchive.folders.some(f=>f.id===folderId)){message('该履历目录已移除，点击「新对话」可从档案馆重新选材。');return}
    const selected=all('[data-archive-ref]:checked').map(c=>c.dataset.archiveRef),originals=[...new Set(all('[data-original]:checked').map(c=>c.dataset.original))];
    const text=input.value.trim(),scope={...p.scope},writing=mode.value==='write';
    if(!text&&!tray.items.length&&!originals.length)return;
    const instructions=text||(writing?'请根据所选材料起草文档。':'请整理所提供的档案材料。');
    const userLine=line('你',[text,...tray.items.map(f=>f.name)].filter(Boolean).join(' · ')||instructions);
    const external=tray.items.map(file=>{if(!uploadIds.has(file))uploadIds.set(file,'upload:'+uid());return {id:uploadIds.get(file),file,name:file.name}});
    const retained=new Map(external.map(item=>[item.id,item.file])),currentTemplate=writing?template:null;
    const uploads=external.map(({id,name,file})=>({id,name,mime:file.type||'application/octet-stream',size:file.size}));
    const ext=format.value;
    const sources=[...external,...originals.map(id=>({id:'file:'+id,name:files.get(id).name,original:id}))];
    const batch=!writing&&(sources.length>1||(sources.length===1&&instructions===extractionPrompt&&extracted.has(sources[0].id)));
    const compactPlan=batch&&retryCompact;
    let reading=null,reachedPlan=false;
    clearReview();clearBatchStatus();busy(true);
    try{
      if(!validPanel(p))throw Error('团队档案已变更，请重新发送要求。');
      if(instructions!==extractionPrompt){extracted.clear();extractionPrompt=instructions}
      const total=originals.reduce((s,id)=>s+files.get(id).size,0)+external.reduce((s,x)=>s+x.file.size,0);
      const {count,megabytes}=materialLimits();
      if(total>megabytes*1024**2||sources.length>count)throw Error('每轮最多提交 '+count+' 份材料，合计 '+megabytes+' MiB，请减少勾选的原件或附件。');
      const oversized=originals.map(id=>files.get(id)).find(f=>f.size>12*1024**2);
      if(oversized)throw Error(oversized.name+' 超过单份 12 MiB，请改用摘录。');
      const images=[],native=[],materials=[];
      for(const [i,s] of sources.entries()){
        labels.set(s.id,s.name);
        if(batch&&extracted.has(s.id)){materials.push(extracted.get(s.id));continue}
        reading=s;
        if(batch)showBatchStatus(materials.length,sources.length,'正在识别 '+(i+1)+' / '+sources.length+' · '+s.name);
        else message('正在读取「'+s.name+'」…');
        const part=await readSource(s,scope);if(!active())return;
        const material={id:s.id,name:s.name,text:part.docs.map(d=>d.text).join('\n'),
          images:part.images.map((_,j)=>images.length+j+1),files:part.files.map((_,j)=>native.length+j+1)};
        if(batch){
          const recognized=await api('archive-extract',{...scope,mode:'maintain',refs:selected,originals,uploads,
            material,images:part.images,files:part.files,instructions});
          if(!active())return;
          extracted.set(s.id,recognized);materials.push(recognized);
        }else{
          images.push(...part.images);native.push(...part.files);materials.push(material);
        }
      }
      reading=null;reachedPlan=true;
      const turn={role:'user',text:instructions};
      if(currentTemplate?.table)turn.tableInstruction='输出正文请使用 TSV 表格，第一行原样保留以下表头，后面是数据，每行列数完全一致：'+currentTemplate.table.headers.join('\t');
      const dialogue=[...history,turn];
      if(batch)showBatchStatus(sources.length,sources.length,'已识别 '+sources.length+' 份材料，正在'+(compactPlan?'精简汇总':'汇总修改方案')+'…');
      else message('正在生成'+(writing?'文档草稿':'档案修改方案')+'…');
      const result=await api('archive-turn',{...scope,mode:mode.value,folder:folderId,refs:selected,originals,
        uploads,format:ext,fields:currentTemplate?.fields||[],dialogue,materials,images,files:native,compactPlan});
      if(!active())return;
      if(scope.revision!==session.revision)throw Error('回复期间团队资料已更新，请重新发送。');
      input.value='';clearBatchStatus();
      // Keep the review text in the conversation, without echoing the apply token.
      history=[...dialogue,{role:'assistant',reply:result.reply,...(writing?{document:result.document}:{operations:result.operations})}];
      line('档案智能体',result.reply);message('');
      if(!writing&&result.plan&&result.operations?.length)showChanges(result,retained,scope);
      if(writing&&result.document)showDraft(result.document,ext,currentTemplate,scope);
    }catch(err){
      if(!active())return;
      userLine.remove();
      if(batch&&(reading||reachedPlan)){
        const done=sources.filter(s=>extracted.has(s.id)).length;
        const detail=reachedPlan?'汇总未完成':'识别未完成';
        showBatchStatus(done,sources.length,detail+' · 已识别 '+done+' / '+sources.length+' 份材料');
        retryCompact=reachedPlan&&err.code==='output_length';
        sendButton.textContent=retryCompact?'精简汇总':reachedPlan?'重新汇总':'继续识别';
      }
      const name=reading?.name||(!batch&&sources.length===1?sources[0].name:null);
      const detail=name&&!err.message.includes(name)?'「'+name+'」'+err.message:err.message;
      message(detail+(retryCompact?' 点击「精简汇总」将复用已识别的材料，用更简短的描述重新生成方案。':''));
    }finally{if(active())busy(false)}
  }
  function showChanges(result,retained,scope){
    const {plan,operations}=result;
    const categories={folder:'团队履历',entry:'团队履历',album:'相册与照片',photo:'相册与照片',wall:'照片墙',intro:'团队名片',avatar:'团队名片'};
    const groups=new Map();
    for(const [i,op] of operations.entries()){
      const name=categories[op.kind];
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push('<details open class="archive-proposal'+(op.destructive?' is-destructive':'')+'"><summary><label><input type="checkbox" data-change="'+i+'" '+(op.destructive?'':'checked')+'> '+
        h(op.title)+'</label></summary><p>'+h(op.detail)+'</p><small>'+h(refs(op.sources))+'</small></details>');
    }
    review.hidden=false;review.innerHTML='<strong>待确认的档案修改</strong>'+[...groups].map(([name,rows])=>
      '<section class="archive-review-group"><h3>'+h(name)+'</h3>'+rows.join('')+'</section>').join('')+
      '<button type="button" class="primary" id="archive-apply">确认写入</button>';
    const apply=q('#archive-apply');
    function updateCount(){
      const count=all('[data-change]:checked').length;
      apply.textContent='确认写入选中修改（'+count+'）';apply.disabled=!count||p.busy;
    }
    review.onchange=updateCount;updateCount();
    apply.onclick=async()=>{
      if(p.busy||mode.value!=='maintain'||!active())return;
      const indices=all('[data-change]:checked').map(el=>Number(el.dataset.change)).sort((a,b)=>a-b);
      if(!indices.length)return;
      busy(true);apply.disabled=true;
      try{
        if(scope.revision!==session.revision)throw Error('团队档案已变更，请重新生成方案。');
        const uploads=[];
        for(const source of new Set(indices.flatMap(i=>operations[i].uploads))){
          const file=retained.get(source);
          if(!file)throw Error('待归档的附件已移除，请重新添加后生成方案。');
          uploads.push({source,bytes:new Uint8Array(await file.arrayBuffer())});
        }
        if(!active()||mode.value!=='maintain')return;
        const updated=await api('archive-apply',{...scope,mode:'maintain',plan,indices,uploads});
        if(!archiveScopeMatches(scope))return;
        if(session.revision<=updated.revision){model.archive=updated.archive;session.revision=updated.revision}
        if(active()){
          clearReview();p.onWorkspaceChange(session.revision===updated.revision);
          history.push({role:'assistant',reply:'用户已确认并写入以下修改：'+indices.map(i=>operations[i].title).join('、')});
          line('档案智能体','已写入 '+indices.length+' 项档案修改。');message('');
        }
        refreshWorkspaceAfterAgentWrite();notify('已完成 '+indices.length+' 项档案修改');
      }catch(err){if(active())message(err.message)}finally{if(active()){busy(false);updateCount()}}
    };
  }
  function showDraft(d,ext,tmpl,scope){
    const fields=tmpl?.fields||[],needsBody=!fields.length;
    review.hidden=false;review.innerHTML='<strong>文档草稿 · '+ext.toUpperCase()+'</strong>'+field('文件标题','<input id="archive-doc-title" maxlength="120" value="'+h(d.title)+'">')+
      (needsBody?field(tmpl?.table||ext==='xlsx'?'表格内容（制表符分列）':'正文','<textarea id="archive-doc-body" rows="9">'+h(d.body)+'</textarea>'):'')+
      fields.map((k,i)=>field(h(k),'<textarea data-value="'+i+'" rows="2">'+h(d.fields[k]||'')+'</textarea>')).join('')+'<small>'+h(refs(d.sources))+'</small><div class="tools"><button type="button" id="archive-export" class="primary">导出 '+ext.toUpperCase()+'</button></div>';
    q('#archive-export').onclick=async()=>{
      if(p.busy||mode.value!=='write'||!active())return;busy(true);
      try{
        const title=q('#archive-doc-title').value.trim(),body=q('#archive-doc-body')?.value||'';
        if(!title||(!tmpl&&!body.trim()))throw Error('请填写标题和正文。');
        const values=Object.fromEntries(fields.map((k,i)=>[k,q('[data-value="'+i+'"]').value]));
        const bytes=tmpl?tmpl.fill(title,body,values):await api('archive-compose',{...identity(),format:ext,title,body});
        if(!active())return;
        const stem=title.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'').slice(0,100)||'团队档案';
        const saved=await window.leader.archive('downloadBytes',{...scope,name:stem+'.'+ext,bytes});
        if(!saved.ok)throw Error(saved.error);if(active()&&saved.value)message('文档已导出。');
      }catch(err){if(active())message(err.message)}finally{if(active())busy(false)}
    };
  }
  sendButton.onclick=send;input.oninput=clearBatchStatus;
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey){e.preventDefault();void send()}};input.focus();
}
