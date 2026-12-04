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
function openArchiveAgent(folderId=null){
  const p=startPanel('archive-agent'),archive=teamArchive(),files=new Map(archive.files.map(f=>[f.id,f]));
  const groups=archiveSourceGroups(archive,folderId),items=groups.flatMap(g=>g.items);
  const labels=new Map(items.map(item=>[item.ref,item.detail?item.label+' · '+item.detail:item.label]));
  for(const f of archive.files)labels.set('file:'+f.id,f.name);
  const choices=groups.filter(g=>g.items.length).map((g,i)=>'<section class="archive-pick-group"><header><strong>'+g.label+'</strong>'+
    '<button type="button" data-select-group="'+i+'">全选本组</button></header>'+g.items.map(item=>
      '<div class="archive-choice"><label><input type="checkbox" data-archive-ref="'+h(item.ref)+'" '+(item.selected?'checked':'')+'> '+h(item.label)+'</label>'+
      '<small>'+h(item.detail)+'</small>'+item.originals.map(f=>'<label class="archive-original"><input type="checkbox" data-original="'+h(f.id)+'"> 读取原件 · '+h(f.name)+'</label>').join('')+'</div>').join('')+'</section>').join('');
  pane('团队档案智能体','<div class="graph-chat canvas-chat"><div class="chat-session"><div class="chat-context"><span class="agent-symbol">'+uiIcon('sparkle')+'</span><div><strong>'+h(teamName())+'</strong><small>'+h(folderId?labels.get('folder:'+folderId):'全部团队档案')+'</small></div></div><button type="button" id="archive-chat-new">新对话</button></div>'+
    '<div class="archive-agent-options"><label>用途 <select id="archive-mode"><option value="maintain">维护团队档案</option><option value="write">撰写团队文档</option></select></label><span id="archive-output-options" hidden><label>导出为 <select id="archive-format"><option value="docx">Word (.docx)</option><option value="xlsx">Excel (.xlsx)</option><option value="pptx">PowerPoint (.pptx)</option><option value="md">Markdown (.md)</option><option value="txt">纯文本 (.txt)</option></select></label> <label class="archive-template-pick">选择模板<input id="archive-template" type="file" accept=".docx,.xlsx,.pptx,.md,.txt"></label></span></div>'+
    '<p class="archive-mode-hint" id="archive-mode-hint"></p><div id="archive-template-info"></div><details class="archive-source-picker"><summary>选择档案材料</summary>'+
    '<div class="archive-picker-tools"><input type="search" id="archive-sources-search" aria-label="查找档案材料" placeholder="查找名称、目录或原件">'+
    '<button type="button" data-sel="all">全选</button><button type="button" data-sel="none">清空</button></div>'+choices+'<small class="archive-no-matches" hidden>没有匹配的材料</small></details>'+
    '<div class="graph-log" aria-live="polite"></div><div class="graph-review archive-review" hidden></div><div class="chat-compose"><textarea id="archive-agent-input" rows="3" placeholder="添加材料，或描述想整理的成果和归档要求…"></textarea>'+
    attachmentInput('archive-materials')+'<div class="tools chat-submit"><small>Enter 发送 · Shift+Enter 换行</small><button id="archive-send" type="button" class="primary">发送</button></div></div>'+
    '<small class="chat-disclosure">发送所选档案的文字和关联信息、勾选的原件、当前会话及附件。模板在本地填写。</small></div>');
  const q=selector=>dialog.querySelector(selector),all=selector=>[...dialog.querySelectorAll(selector)];
  const active=()=>panel===p&&dialog.open&&session.token===p.scope.token&&session.active===p.scope.active;
  const log=q('.graph-log'),review=q('.graph-review'),mode=q('#archive-mode'),format=q('#archive-format'),input=q('#archive-agent-input');
  let previousAttachments=[];
  const tray=bindAttachments('archive-materials',{onChange:items=>{
    if(previousAttachments.some(file=>!items.includes(file)))resetSourceContext();
    else clearReview();
    previousAttachments=[...items];
  }}),uploadIds=new WeakMap();
  let history=[],template=null,version=0;
  function clearReview(){review.hidden=true;review.onchange=null;review.replaceChildren()}
  function line(who,value){
    const row=document.createElement('p'),name=document.createElement('b');row.dataset.speaker=who==='你'?'user':'assistant';
    name.textContent=who+'　';row.append(name,document.createTextNode(value));log.append(row);log.scrollTop=log.scrollHeight;return row;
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
  mode.onchange=()=>{resetSourceContext();tray.clear();updatePurpose();input.focus()};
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
  const setIncluded=(nodes,value)=>{for(const cb of nodes)cb.checked=value;resetSourceContext();refreshPicker()};
  for(const el of all('[data-sel]'))el.onclick=()=>setIncluded(all('[data-archive-ref]'),el.dataset.sel==='all');
  for(const btn of all('[data-select-group]'))btn.onclick=()=>{
    const rows=[...btn.closest('section').querySelectorAll('.archive-choice:not([hidden]) [data-archive-ref]')];
    setIncluded(rows,!rows.every(el=>el.checked));
  };
  q('#archive-sources-search').oninput=e=>{
    const term=e.target.value.trim().toLocaleLowerCase();
    for(const row of all('.archive-choice'))row.hidden=!row.textContent.toLocaleLowerCase().includes(term);
    for(const group of all('.archive-pick-group'))group.hidden=!group.querySelector('.archive-choice:not([hidden])');
    q('.archive-no-matches').hidden=!!q('.archive-pick-group:not([hidden])');refreshPicker();
  };
  q('.archive-source-picker').onchange=e=>{if(e.target.matches('[data-original],[data-archive-ref]')){resetSourceContext();refreshPicker()}};refreshPicker();
  q('#archive-chat-new').onclick=()=>{if(!p.busy)openArchiveAgent(folderId)};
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
  async function send(){
    if(p.busy||(!input.value.trim()&&!tray.items.length))return;
    const text=input.value.trim(),scope={...p.scope},userLine=line('你',[text,...tray.items.map(f=>f.name)].filter(Boolean).join(' · '));
    const selected=all('[data-archive-ref]:checked').map(c=>c.dataset.archiveRef),originals=[...new Set(all('[data-original]:checked').map(c=>c.dataset.original))];
    const external=tray.items.map(file=>{if(!uploadIds.has(file))uploadIds.set(file,'upload:'+uid());return {id:uploadIds.get(file),file,name:file.name}});
    const retained=new Map(external.map(item=>[item.id,item.file])),currentTemplate=mode.value==='write'?template:null;
    const ext=format.value;
    clearReview();busy(true);message('正在读取所选材料…');
    try{
      const total=originals.reduce((s,id)=>s+files.get(id).size,0)+external.reduce((s,x)=>s+x.file.size,0);
      if(total>24*1024**2||originals.length+external.length>8)throw Error('每轮最多提交 8 份材料，合计 24 MB；请减少勾选的原件或附件。');
      const sources=[...external];
      for(const id of originals){
        const f=files.get(id);
        if(f.size>12*1024**2)throw Error(f.name+' 超过单份 12 MB，请改用摘录。');
        const bytes=await archiveRead(id,scope);if(!active())return;
        sources.push({id:'file:'+id,name:f.name,file:new File([bytes],f.name,{type:f.mime})});
      }
      const images=[],native=[],materials=[];
      for(const s of sources){
        labels.set(s.id,s.name);
        const part=await ArchiveDocs.materials([s.file]);if(!active())return;
        const imageStart=images.length,fileStart=native.length;images.push(...part.images);native.push(...part.files);
        materials.push({id:s.id,name:s.name,text:part.docs.map(d=>d.text).join('\n'),images:part.images.map((_,i)=>imageStart+i+1),files:part.files.map((_,i)=>fileStart+i+1)});
      }
      const turn={role:'user',text:text||(mode.value==='write'?'请根据所选材料起草文档。':'请整理所提供的档案材料。')};
      if(currentTemplate?.table)turn.tableInstruction='输出正文请使用 TSV 表格，第一行原样保留以下表头，后面是数据，每行列数完全一致：'+currentTemplate.table.headers.join('\t');
      const dialogue=[...history,turn];message('正在生成'+(mode.value==='write'?'文档草稿':'档案修改方案')+'…');
      const result=await api('archive-turn',{...scope,mode:mode.value,folder:folderId,refs:selected,originals,
        uploads:external.map(({id,name,file})=>({id,name,mime:file.type||'application/octet-stream',size:file.size})),format:ext,fields:currentTemplate?.fields||[],dialogue,materials,images,files:native});
      if(!active())return;
      input.value='';
      const writing=mode.value==='write';
      // Keep the review text in the conversation, without echoing the apply token.
      history=[...dialogue,{role:'assistant',reply:result.reply,...(writing?{document:result.document}:{operations:result.operations})}];
      line('档案智能体',result.reply);message('');
      if(!writing&&result.plan&&result.operations?.length)showChanges(result,retained,scope);
      if(writing&&result.document)showDraft(result.document,ext,currentTemplate,scope);
    }catch(err){if(active()){userLine.remove();message(err.message)}}finally{if(active()){busy(false);input.focus()}}
  }
  function showChanges(result,retained,scope){
    const {plan,operations}=result;
    review.hidden=false;review.innerHTML='<strong>待确认的档案修改</strong>'+operations.map((op,i)=>
      '<details open class="archive-proposal'+(op.destructive?' is-destructive':'')+'"><summary><label><input type="checkbox" data-change="'+i+'" '+(op.destructive?'':'checked')+'> '+
      h(op.title)+'</label></summary><p>'+h(op.detail)+'</p><small>'+h(refs(op.sources))+'</small></details>').join('')+
      '<button type="button" class="primary" id="archive-apply">确认写入</button>';
    const apply=q('#archive-apply');
    function updateCount(){
      const count=all('[data-change]:checked').length;
      apply.textContent='确认写入选中修改（'+count+'）';apply.disabled=!count||p.busy;
    }
    review.onchange=updateCount;updateCount();
    apply.onclick=async()=>{
      if(p.busy||mode.value!=='maintain'||!active())return;
      const indices=all('[data-change]:checked').map(el=>Number(el.dataset.change));
      if(!indices.length)return;
      busy(true);apply.disabled=true;
      try{
        if(!validPanel(p))throw Error('团队档案已变更，请重新生成方案。');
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
        if(active())dialog.close();
        render();notify('已完成 '+indices.length+' 项档案修改');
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
        const bytes=tmpl?tmpl.fill(title,body,values):await api('archive-compose',{...scope,format:ext,title,body});
        if(!active())return;
        const stem=title.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'').slice(0,100)||'团队档案';
        const saved=await window.leader.archive('downloadBytes',{...scope,name:stem+'.'+ext,bytes});
        if(!saved.ok)throw Error(saved.error);if(active()&&saved.value)message('文档已导出。');
      }catch(err){if(active())message(err.message)}finally{if(active())busy(false)}
    };
  }
  q('#archive-send').onclick=send;input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey){e.preventDefault();void send()}};input.focus();
}
