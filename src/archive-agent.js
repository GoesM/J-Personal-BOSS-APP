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
  pane('团队档案智能体','<div class="graph-chat canvas-chat archive-chat"><div class="chat-session"><div class="chat-context"><div><strong>'+h(teamName())+'</strong><small>'+h(folderId?labels.get('folder:'+folderId):'全部团队档案')+'</small></div></div><button type="button" id="archive-chat-new" title="开始新对话">＋ 新对话</button></div>'+
    '<div class="archive-chat-controls"><div class="archive-mode-switch" role="group" aria-label="档案权限"><button type="button" data-mode="maintain">维护档案</button><button type="button" data-mode="write">只读撰写</button></div><select id="archive-mode" aria-label="档案权限" hidden><option value="maintain">维护档案</option><option value="write">只读撰写</option></select></div>'+
    '<details class="archive-source-picker"><summary>查档范围</summary><div class="archive-scope-options"><label><input id="archive-auto-original" type="checkbox" checked> 允许按需读取所选档案的原件</label><small>与本次问题有关的文字、图片或文件会发送给已配置的模型。</small></div>'+
    '<div class="archive-picker-tools"><input type="search" id="archive-sources-search" aria-label="查找档案材料" placeholder="查找档案"><button type="button" data-sel="all">全选</button><button type="button" data-sel="none">清空</button></div><div class="archive-pick-groups">'+choices+'</div><small class="archive-no-matches" hidden>没有匹配的材料</small></details>'+
    '<div class="archive-welcome"><span class="archive-welcome-icon" aria-hidden="true">'+uiIcon('sparkle')+'</span><h3>想从档案里找些什么？</h3><p>可以查资料、整理附件，或把团队经历写成文档。</p><div class="archive-starters"><button type="button" data-starter="帮我梳理最近的团队成果，并列出资料来源。">梳理近期成果 <span>↗</span></button><button type="button" data-starter="根据团队介绍和履历，起草一份对外合作简介。">起草团队简介 <span>↗</span></button></div></div>'+
    '<div class="graph-log" aria-live="polite"></div><div class="graph-review archive-review" hidden><section class="archive-changes"></section><section class="archive-draft"></section></div>'+
    '<div class="chat-compose"><textarea id="archive-agent-input" rows="2" aria-label="给档案智能体的消息"></textarea>'+attachmentInput('archive-materials')+
    '<div class="archive-batch-progress" role="status" aria-live="polite" hidden><span></span><progress aria-label="材料识别进度"></progress></div>'+
    '<div class="tools chat-submit"><details class="archive-export-settings"><summary>文档设置</summary><div class="archive-agent-options"><label>格式 <select id="archive-format"><option value="docx">Word (.docx)</option><option value="xlsx">Excel (.xlsx)</option><option value="pptx">PowerPoint (.pptx)</option><option value="md">Markdown (.md)</option><option value="txt">纯文本 (.txt)</option></select></label><label class="archive-template-pick">选择模板<input id="archive-template" type="file" accept=".docx,.xlsx,.pptx,.md,.txt"></label><div id="archive-template-info"></div></div></details><button id="archive-send" type="button" class="primary" title="Enter 发送，Shift+Enter 换行">发送</button></div></div>'+
    '<small class="chat-disclosure" id="archive-mode-hint"></small></div>');
  const q=selector=>agentPane.querySelector(selector),all=selector=>[...agentPane.querySelectorAll(selector)];
  const active=()=>sameAgentTeam(p);
  const log=q('.graph-log'),review=q('.graph-review'),mode=q('#archive-mode'),format=q('#archive-format'),input=q('#archive-agent-input');
  const batchProgress=q('.archive-batch-progress'),sendButton=q('#archive-send'),extracted=new Map(),readProgress=new Map();
  const materialLimits=()=>({count:32,megabytes:96});
  let previousAttachments=[],extractionPrompt=null;
  const tray=bindAttachments('archive-materials',{limits:materialLimits,onChange:items=>{
    clearReread();
    const removed=previousAttachments.filter(file=>!items.includes(file));
    if(removed.length){
      for(const file of removed){const id=uploadIds.get(file);extracted.delete(id);readProgress.delete(id)}
      resetSourceContext();
    }else clearReview();
    clearBatchStatus();
    previousAttachments=[...items];
  }}),uploadIds=new WeakMap();
  let history=[],template=null,version=0;
  const changes=q('.archive-changes'),draft=q('.archive-draft');
  function clearReread(){q('[data-reread-materials]')?.remove()}
  function clearReview(){review.hidden=true;changes.onchange=null;changes.replaceChildren();draft.replaceChildren()}
  function clearBatchStatus(){
    batchProgress.hidden=true;sendButton.textContent='发送';message('');
  }
  function showBatchStatus(done,count,text){
    batchProgress.hidden=false;batchProgress.querySelector('span').textContent=text;
    const progress=batchProgress.querySelector('progress');progress.max=count;progress.value=done;
  }
  function line(who,value,consulted=[]){
    q('.archive-welcome').hidden=true;
    const row=document.createElement('article'),name=document.createElement('b');
    row.dataset.speaker=who==='你'?'user':'assistant';name.textContent=who;row.append(name);
    const appendInline=(element,text)=>{
      for(const bit of text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)){
        const strong=bit.startsWith('**')&&bit.endsWith('**'),code=bit.startsWith('`')&&bit.endsWith('`');
        if(!strong&&!code){element.append(document.createTextNode(bit));continue}
        const label=document.createElement(strong?'strong':'code');
        label.textContent=bit.slice(strong?2:1,strong?-2:-1);element.append(label);
      }
    };
    if(who==='档案智能体'){
      let list=null;
      for(const text of String(value).split(/\r?\n/)){
        const item=text.match(/^\s*(?:([-*•])|(\d+)[.)、])\s+(.+)/);
        if(item){
          const tag=item[1]?'UL':'OL';
          if(list?.tagName!==tag){list=document.createElement(tag);if(item[2])list.start=Number(item[2]);row.append(list)}
          const li=document.createElement('li');appendInline(li,item[3]);list.append(li);continue;
        }
        list=null;if(!text.trim())continue;
        const heading=text.match(/^#{1,6}\s+(.+)/);
        const block=document.createElement(heading?'h4':'div');appendInline(block,heading?heading[1]:text);row.append(block);
      }
      if(consulted.length){
        const trace=document.createElement('details'),summary=document.createElement('summary');
        summary.textContent='本轮查阅的材料 · '+consulted.length;trace.append(summary);
        for(const source of consulted){const info=document.createElement('div');info.textContent=source.name+(source.incomplete?' · 部分内容待核对':'');trace.append(info)}
        row.append(trace);
      }
    }else{
      const block=document.createElement('div');block.textContent=value;row.append(block);
    }
    log.append(row);scrollAgentConversation(log);return row;
  }
  function resetSourceContext(){
    // Avoid carrying a previous set of sources into a newly scoped request.
    if(history.length)line('系统','查档范围已更新，后续回复将使用当前所选材料。');
    history=[];clearReview();clearReread();
  }
  function updatePurpose(){
    const writing=mode.value==='write';
    for(const button of all('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===mode.value));
    q('#archive-mode-hint').textContent=writing?'只读撰写 · 可查阅档案并导出文档':'维护档案 · 修改会先展示方案，确认后写入';
    input.placeholder=writing?'描述你想查找的资料或撰写的文档…':'询问团队档案，或描述想整理的材料…';
  }
  mode.onchange=()=>{changes.replaceChildren();changes.onchange=null;review.hidden=!draft.childElementCount;clearBatchStatus();updatePurpose();input.focus()};
  for(const button of all('[data-mode]'))button.onclick=()=>{if(mode.value!==button.dataset.mode){mode.value=button.dataset.mode;mode.onchange()}};
  for(const button of all('[data-starter]'))button.onclick=()=>{input.value=button.dataset.starter;input.focus()};
  updatePurpose();
  const refreshPicker=()=>{
    for(const row of all('.archive-choice')){
      const enabled=row.querySelector('[data-archive-ref]').checked;
      for(const el of row.querySelectorAll('[data-original]')){el.disabled=p.busy||!enabled;if(!enabled)el.checked=false}
    }
    const count=all('[data-archive-ref]:checked').length,binaries=new Set(all('[data-original]:checked').map(el=>el.dataset.original));
    q('.archive-source-picker summary').textContent='查档范围 · '+count+' 项'+(binaries.size?' · '+binaries.size+' 份原件':'');
    for(const g of all('.archive-pick-group')){
      const visible=[...g.querySelectorAll('.archive-choice:not([hidden]) [data-archive-ref]')];
      g.querySelector('header button').textContent=visible.length&&visible.every(el=>el.checked)?'取消本组':'全选本组';
    }
  };
  function sourcesChanged(){
    resetSourceContext();refreshPicker();clearBatchStatus();
    const allowedOriginals=new Set(all('[data-original]:checked').map(el=>'file:'+el.dataset.original));
    for(const cache of [extracted,readProgress]){
      for(const id of cache.keys())if(id.startsWith('file:')&&!allowedOriginals.has(id))cache.delete(id);
    }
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
  q('.archive-source-picker').onchange=e=>{if(e.target.matches('#archive-auto-original,[data-original],[data-archive-ref]'))sourcesChanged()};refreshPicker();
  q('#archive-chat-new').onclick=()=>{if(!p.busy)openArchiveAgent(folderId&&teamArchive().folders.some(f=>f.id===folderId)?folderId:null,true)};
  p.onWorkspaceChange=(includeCreated=false)=>{
    if(!active()||p.scope.revision===session.revision)return;
    p.scope=identity();clearReread();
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
      extracted.clear();readProgress.clear();filterPicker();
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
    for(const el of all('[data-mode],[data-starter],#archive-mode,#archive-auto-original,.archive-agent-options select,.archive-agent-options input,#archive-template-info button,#archive-template-info select,[data-sel],[data-select-group],[data-archive-ref],[data-original],#archive-chat-new,#archive-send,#archive-materials'))el.disabled=on;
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
  async function send(reread=null){
    if(p.busy)return;
    p.onWorkspaceChange();
    if(folderId&&!currentArchive.folders.some(f=>f.id===folderId)){message('该履历目录已移除，点击「新对话」可从档案馆重新选材。');return}
    const selected=all('[data-archive-ref]:checked').map(el=>el.dataset.archiveRef);
    const originals=new Set(all('[data-original]:checked').map(el=>el.dataset.original));
    const allowedFiles=new Set(all('.archive-choice').filter(row=>row.querySelector('[data-archive-ref]').checked)
      .flatMap(row=>[...row.querySelectorAll('[data-original]')].map(el=>el.dataset.original)));
    if(reread){
      if(reread.revision!==session.revision)return;
      for(const id of reread.originals)if(allowedFiles.has(id)&&q('#archive-auto-original').checked)originals.add(id);
    }
    const text=reread?.instructions??input.value.trim(),scope={...p.scope},purpose=mode.value;
    if(!text&&!tray.items.length&&!originals.size)return;
    const instructions=text||(purpose==='write'?'请根据所选材料起草文档。':'请整理所提供的档案材料。');
    const external=tray.items.map(file=>{
      if(!uploadIds.has(file))uploadIds.set(file,'upload:'+uid());
      return {id:uploadIds.get(file),file,name:file.name};
    });
    const uploads=external.map(({id,name,file})=>({id,name,mime:file.type||'application/octet-stream',size:file.size}));
    const retained=new Map(external.map(item=>[item.id,item.file])),currentTemplate=template,ext=format.value;
    const stored=id=>({id:'file:'+id,name:files.get(id).name,original:id});
    const sources=[...external,...[...originals].map(stored)],materials=[],unavailable=new Set();
    const userLine=reread?line('系统','重新查阅未完成的材料。'):line('你',[instructions,...external.map(f=>f.name)].join('\n'));
    let reading=null,totalBytes=sources.reduce((n,s)=>n+(s.file||files.get(s.original)).size,0);
    const {count,megabytes}=materialLimits();
    const current=()=>active()&&scope.revision===session.revision;
    function checkCurrent(){if(!current())throw Error('团队档案已更新，请重新发送。')}
    async function recognize(source,automatic){
      reading=source;labels.set(source.id,source.name);
      if(extracted.has(source.id)){materials.push(extracted.get(source.id));reading=null;return true}
      if(!readProgress.has(source.id))readProgress.set(source.id,new Map());
      const cache=readProgress.get(source.id);
      showBatchStatus(materials.length,sources.length,'正在查阅 '+(materials.length+1)+' / '+sources.length+' · '+source.name);
      let part;
      try{part=await readSource(source,scope)}catch(err){if(!automatic)throw err;return false}
      checkCurrent();
      const content=part.docs.map(d=>d.text).join('\n'),sections=[];
      // Keep each IPC payload bounded; split text on a line boundary when possible.
      for(let start=0;start<content.length;){
        let end=Math.min(content.length,start+72000);
        if(end<content.length){
          const newline=content.lastIndexOf('\n',end-1);
          if(newline>start+36000)end=newline+1;
          else if(/[\uD800-\uDBFF]/.test(content[end-1]))end--;
        }
        sections.push(content.slice(start,end));start=end;
      }
      const parts=Math.max(1,sections.length,Math.ceil(part.images.length/8),part.files.length),summaries=[];
      let incomplete=false;
      async function extract(text,images,native,canTileImages,imageRegion){
        checkCurrent();
        const material={id:source.id,name:source.name,text,images:images.map((_,j)=>j+1),files:native.map((_,j)=>j+1)};
        const result=await api('archive-extract',{...scope,mode:purpose,refs:selected,originals:[...originals],uploads,
          material,images,files:native,instructions,canTileImages,imageRegion});
        checkCurrent();return result;
      }
      for(let i=0;i<parts;i++){
        const images=part.images.slice(i*8,i*8+8),native=part.files.slice(i,i+1);
        const key='part:'+i;
        const result=cache.get(key)||await extract(sections[i]||'',images,native,images.length>0);
        if(!result.incomplete)cache.set(key,result);
        if(result.text)summaries.push(result.text);
        incomplete||=result.incomplete===true;
        for(const index of new Set(result.tileImages||[])){
          if(!Number.isInteger(index)||index<1||index>images.length)throw Error('分区读取请求的图像索引无效。');
          const imageNumber=i*8+index;
          const recovered=await ArchiveImageReader.read({blob:part.imageOriginals[imageNumber-1],imageNumber,cache,
            readRegion:(image,region,canSplit)=>extract('',[image],[],canSplit,region),
            onProgress:number=>{checkCurrent();showBatchStatus(materials.length,sources.length,'正在分区查阅「'+source.name+'」 · 图 '+imageNumber+' · 第 '+number+' 个区域')}});
          checkCurrent();if(recovered.text)summaries.push(recovered.text);
          incomplete||=recovered.incomplete;
        }
      }
      const digest={id:source.id,name:source.name,text:[...new Set(summaries)].join('\n\n'),images:[],files:[],...(incomplete?{incomplete:true}:{})};
      if(!incomplete){extracted.set(source.id,digest);readProgress.delete(source.id)}
      materials.push(digest);reading=null;return true;
    }
    clearReview();clearBatchStatus();busy(true);
    try{
      checkCurrent();
      if(totalBytes>megabytes*1024**2||sources.length>count)throw Error('每轮最多提交 '+count+' 份材料，合计 '+megabytes+' MiB。');
      if(sources.some(s=>(s.file||files.get(s.original)).size>12*1024**2))throw Error('单份材料最多 12 MiB。');
      // Digests are task-specific. A retry reuses successful files, while a new question can seek different facts.
      if(instructions!==extractionPrompt){extracted.clear();readProgress.clear();extractionPrompt=instructions}
      for(const source of sources)await recognize(source,false);
      const turn={role:'user',text:instructions};
      if(currentTemplate?.table)turn.tableInstruction='正文使用 TSV 表格，第一行原样保留下列表头：'+currentTemplate.table.headers.join('\t');
      const priorHistory=reread?.history??history,dialogue=[...priorHistory,turn];
      let result;
      for(let round=0;round<=2;round++){
        reading=null;checkCurrent();
        showBatchStatus(materials.length,Math.max(1,sources.length),materials.length?'已查阅 '+materials.length+' 份材料，正在整理答复…':'正在检索团队档案…');
        const allowOriginalLookup=round<2&&q('#archive-auto-original').checked;
        result=await api('archive-turn',{...scope,mode:purpose,folder:folderId,refs:selected,originals:[...originals],
          unavailableOriginals:[...unavailable],allowOriginalLookup,uploads,format:ext,fields:currentTemplate?.fields||[],dialogue,materials});
        checkCurrent();if(!result.needOriginals?.length)break;
        if(!allowOriginalLookup)throw Error('查档请求已超出本轮范围。');
        for(const id of new Set(result.needOriginals)){
          if(!allowedFiles.has(id)||originals.has(id)||unavailable.has(id))throw Error('请求的原件超出本轮可读取范围。');
          const meta=files.get(id);
          if(!meta||meta.size>12*1024**2||sources.length>=count||totalBytes+meta.size>megabytes*1024**2){unavailable.add(id);continue}
          const source=stored(id);sources.push(source);originals.add(id);totalBytes+=meta.size;
          try{
            if(await recognize(source,true))continue;
          }catch(err){
            if(!['attachment_rejected','context_length'].includes(err.code))throw err;
          }
          checkCurrent();unavailable.add(id);originals.delete(id);
        }
      }
      if(!reread)input.value='';clearBatchStatus();clearReread();
      history=[...dialogue,{role:'assistant',reply:result.reply,document:result.document,
        operations:result.operations?.map(({title})=>({title}))}];
      const response=line('档案智能体',result.reply,materials),partial=materials.filter(material=>material.incomplete);
      if(partial.length){
        const note=document.createElement('div');note.className='archive-incomplete';
        note.textContent='待核对的材料：'+partial.map(m=>m.name).join('、')+'。本轮仅供查阅和起草。';
        const retry=document.createElement('button');retry.type='button';retry.dataset.rereadMaterials='';retry.textContent='重读未完成的材料';
        retry.onclick=()=>send({revision:scope.revision,instructions,originals:[...originals],history:priorHistory});
        note.append(document.createElement('br'),retry);response.append(note);scrollAgentConversation(log);
      }else if(purpose==='maintain'&&result.plan&&result.operations?.length)showChanges(result,retained,scope);
      if(result.document)showDraft(result.document,ext,currentTemplate,scope);
    }catch(err){
      if(!active())return;
      userLine.remove();q('.archive-welcome').hidden=!!log.children.length;
      if(sources.length){
        const done=sources.filter(s=>extracted.has(s.id)).length;
        showBatchStatus(done,sources.length,'已查阅 '+done+' / '+sources.length+' 份材料');
      }else batchProgress.hidden=true;
      sendButton.textContent='重试';
      message(reading&&!err.message.includes(reading.name)?'「'+reading.name+'」'+err.message:err.message);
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
    review.hidden=false;changes.innerHTML='<strong>待确认的档案修改</strong>'+[...groups].map(([name,rows])=>
      '<section class="archive-review-group"><h3>'+h(name)+'</h3>'+rows.join('')+'</section>').join('')+
      '<button type="button" class="primary" id="archive-apply">确认写入</button>';
    const apply=q('#archive-apply');
    function updateCount(){
      const count=all('[data-change]:checked').length;
      apply.textContent='确认写入选中修改（'+count+'）';apply.disabled=!count||p.busy;
    }
    changes.onchange=updateCount;updateCount();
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
          changes.replaceChildren();changes.onchange=null;review.hidden=!draft.childElementCount;
          p.onWorkspaceChange(session.revision===updated.revision);
          history.push({role:'assistant',reply:'用户已确认并写入以下修改：'+indices.map(i=>operations[i].title).join('、')});
          line('档案智能体','已写入 '+indices.length+' 项档案修改。');message('');
        }
        refreshWorkspaceAfterAgentWrite();notify('已完成 '+indices.length+' 项档案修改');
      }catch(err){if(active())message(err.message)}finally{if(active()){busy(false);updateCount()}}
    };
  }
  function showDraft(d,ext,tmpl,scope){
    const fields=tmpl?.fields||[],needsBody=!fields.length;
    review.hidden=false;draft.innerHTML='<strong>文档草稿 · '+ext.toUpperCase()+'</strong>'+field('文件标题','<input id="archive-doc-title" maxlength="120" value="'+h(d.title)+'">')+
      (needsBody?field(tmpl?.table||ext==='xlsx'?'表格内容（制表符分列）':'正文','<textarea id="archive-doc-body" rows="9">'+h(d.body)+'</textarea>'):'')+
      fields.map((k,i)=>field(h(k),'<textarea data-value="'+i+'" rows="2">'+h(d.fields[k]||'')+'</textarea>')).join('')+'<small>'+h(refs(d.sources))+'</small><div class="tools"><button type="button" id="archive-export" class="primary">导出 '+ext.toUpperCase()+'</button></div>';
    draft.oninput=()=>{
      d.title=q('#archive-doc-title').value;
      if(needsBody)d.body=q('#archive-doc-body').value;
      for(const [i,key] of fields.entries())d.fields[key]=q('[data-value="'+i+'"]').value;
    };
    q('#archive-export').onclick=async()=>{
      if(p.busy||!active())return;busy(true);
      try{
        const title=q('#archive-doc-title').value.trim(),body=q('#archive-doc-body')?.value||'';
        if(!title||(!tmpl&&!body.trim()))throw Error('请填写标题和正文。');
        const values=Object.fromEntries(fields.map((k,i)=>[k,q('[data-value="'+i+'"]').value]));
        const bytes=tmpl?tmpl.fill(title,body,values):await api('archive-compose',{...identity(),format:ext,title,body});
        if(!active())return;
        const stem=title.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'').slice(0,100)||'团队档案';
        const saved=await window.leader.archive('downloadBytes',{...identity(),name:stem+'.'+ext,bytes});
        if(!saved.ok)throw Error(saved.error);if(active()&&saved.value)message('文档已导出。');
      }catch(err){if(active())message(err.message)}finally{if(active())busy(false)}
    };
  }
  sendButton.onclick=()=>send();input.oninput=clearBatchStatus;
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey){e.preventDefault();void send()}};input.focus();
}
