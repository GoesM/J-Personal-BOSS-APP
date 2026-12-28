'use strict';
// Skill details and the assistant share one resizable rail. The inactive pane stays
// mounted, so switching tabs does not cancel a conversation or reset a reader.
const SkillInspector=(()=>{
  const root=document.createElement('section');
  root.id='skill-inspector';root.setAttribute('aria-label','技能详情与文档');
  agentDock.append(root);
  const tab=document.createElement('button'),resume=document.createElement('button');
  tab.textContent='技能详情';tab.id='skill-inspector-tab';tab.hidden=true;
  tab.addEventListener('click',()=>open(currentId));
  agentDock.querySelector('.agent-dock-head').insertBefore(tab,dockHeading);
  resume.id='skill-inspector-resume';resume.hidden=true;
  resume.addEventListener('click',()=>open(currentId));
  document.body.append(resume);
  let currentId=null,stamp='',ticket=0,scanId=0,queued=false;
  const thumbCache=new Map(),lists=new Map(),positions=new Map();
  // Keep only view state in memory. A team change clears both maps.
  function rememberList(){
    const scroll=root.querySelector('.sd-scroll');
    if(currentId&&scroll)lists.set(currentId,{top:scroll.scrollTop,query:scroll.querySelector('.sd-filter')?.value||''});
  }
  const active=()=>agentDock.classList.contains('skill-mode');
  const size=n=>n<1024?n+' B':n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
  function type(doc){
    const ext=doc.name.split('.').pop().toLowerCase();
    if(/^(png|webp|jpe?g|bmp|gif)$/.test(ext))return ['image','图片'];
    if(/^(mp4|mov|webm|m4v|ogv)$/.test(ext))return ['video','视频'];
    if(/^(docx?|rtf)$/.test(ext))return ['word','W'];
    if(/^(xlsx?|csv)$/.test(ext))return ['excel','X'];
    if(/^(pptx?)$/.test(ext))return ['slide','P'];
    if(/^(md|markdown|txt)$/.test(ext))return ['text',ext==='txt'?'TXT':'MD'];
    return ext==='pdf'?['pdf','PDF']:['other','文件'];
  }
  function fileMark(doc){
    if(!doc)return '';
    const [kind,label]=type(doc);
    return '<span class="sd-format sd-'+kind+'">'+label+'</span>';
  }
  function preview(id,s,expanded){
    if(!s.document){
      const n=skillIndex.children.get(id).filter(k=>model.skills[k].document).length;
      return n?'<span class="sd-count">'+uiIcon('file')+' '+n+' 份文档</span>':'';
    }
    const doc=s.document,[kind]=type(doc);
    if(!['image','video','pdf','text'].includes(kind))return '<span class="sd-count">'+size(doc.size)+'</span>';
    return '<div class="skill-file-preview sd-'+kind+(expanded?' sd-enlarged':'')+'" data-preview="'+h(id)+'">'+
      '<span>'+uiIcon('file')+' '+size(doc.size)+'</span></div>';
  }
  const thumbnails=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      thumbnails.unobserve(entry.target);
      if(entry.target.isConnected)thumbQueue.push(entry.target);
    }
    pump();
  });
  let thumbQueue=[],running=0;
  function pump(){
    while(running<2&&thumbQueue.length){
      const el=thumbQueue.shift();
      if(!el.isConnected)continue;
      running++;
      fillThumbnail(el).catch(()=>{}).finally(()=>{running--;pump()});
    }
  }
  async function fillThumbnail(el){
    const id=el.dataset.preview,doc=model.skills[id]?.document;
    if(!doc)return;
    const key=doc.sha256+type(doc)[0];
    if(!thumbCache.has(key)){
      const bytes=await SkillDocuments.request('read',id);
      if(!el.isConnected)return;
      const data=await SkillReader.thumbnail(doc,bytes);
      if(!el.isConnected)return;
      if(thumbCache.size>=50)thumbCache.delete(thumbCache.keys().next().value);
      thumbCache.set(key,data);
    }
    const result=thumbCache.get(key);
    if(result?.url){
      const img=document.createElement('img');img.alt='';img.src=result.url;img.draggable=false;
      el.replaceChildren(img);
    }else if(result?.text)el.textContent=result.text;
  }
  function canLeave(){
    if(!SkillReader.isDirty())return true;
    if(!SkillReader.canLeave())return false;
    // A native picker or another confirmation may still cancel navigation.
    SkillReader.cancelEdit();return true;
  }
  function maximize(flag){
    document.body.classList.toggle('skill-reading',!!flag);
    board.inert=!!flag;
    const btn=root.querySelector('[data-sd=max]');
    if(btn){btn.title=flag?'还原侧栏':'最大化阅读';btn.textContent=flag?'↙':'⛶';btn.setAttribute('aria-label',btn.title)}
  }
  function suspend(){
    rememberList();
    maximize(false);agentDock.classList.remove('skill-mode');
    tab.hidden=!currentId;resume.hidden=true;
    tab.textContent=SkillReader.isDirty()?'继续编辑':model?.skills[currentId]?.document?'继续阅读':'技能详情';
  }
  function hide(){
    if(!active())return;
    suspend();
    agentDock.hidden=true;document.body.classList.remove('agent-dock-open');
    resume.hidden=!currentId;
    resume.innerHTML=uiIcon('file')+tab.textContent;
    dockReopen.hidden=true;
    resume.focus({preventScroll:true});
  }
  function reset(){
    ticket++;scanId++;currentId=null;stamp='';
    SkillReader.dispose();root.replaceChildren();
    if(active())hide();
    tab.hidden=resume.hidden=true;
    if(mountedAgent&&agentDock.hidden)dockReopen.hidden=false;
    thumbnails.disconnect();thumbQueue=[];thumbCache.clear();positions.clear();lists.clear();
  }
  function open(id,full=false){
    if(!id||view!=='skills'||!Object.hasOwn(model.skills,id))return;
    if(id!==currentId&&!canLeave())return;
    const resumeReader=id===currentId&&!active();
    if(id!==currentId){
      if(active())rememberList();
      SkillReader.dispose();
      currentId=id;stamp='';
    }
    selectedSkill=id;
    agentDock.hidden=false;dockReopen.hidden=tab.hidden=resume.hidden=true;
    sizeAgentDock();agentDock.classList.add('skill-mode');document.body.classList.add('agent-dock-open');
    const el=board.querySelector('[data-vertex="'+CSS.escape(id)+'"]');
    if(el)pickCardElement(el);else pickCardElement(null);
    update();
    maximize(full);
    if(full)root.querySelector('[data-sd=max]')?.focus({preventScroll:true});
    else if(resumeReader)(root.querySelector('.sr-editor')||root.querySelector('.sr-view,.sd-filter')||root.querySelector('[data-sd=max]'))?.focus({preventScroll:true});
  }
  function refresh(){
    if(view!=='skills'||!model?.skills[currentId]){
      if(currentId)reset();
    }else update();
    thumbnails.disconnect();thumbQueue=[];
    if(view==='skills')for(const el of board.querySelectorAll('[data-preview]'))thumbnails.observe(el);
  }
  function action(key,label,title='',cls=''){
    if(window.leader.mobile){
      if(['check','folder','show','import-dir'].includes(key))return '';
      if(key==='open')label='导出原文件';
    }
    return '<button type="button" class="'+cls+'" data-sd="'+key+'"'+(title?' aria-label="'+h(title)+'" title="'+h(title)+'"':'')+'>'+label+'</button>';
  }
  const addButton=()=>action('canvas-add',uiIcon('file')+' 文档 ▾','新建或导入文档','sd-add');
  function roleRows(id){
    const stat=skillIndex.stats.get(id);
    return skillRoles.map(r=>{
      const list=model.people.filter(p=>stat[r.set].has(p.id));
      const tags=list.map(p=>{
        const count=stat.counts[r.field].get(p.id),left=p.status!=='在队';
        return '<span class="sd-person'+(left?' sd-away':'')+'">'+memberAvatar(p)+h(p.name)+
          (left?' · 离队':'')+(stat.leaves>1?'<small>'+count+'/'+stat.leaves+'</small>':'')+'</span>';
      }).join('');
      return '<div class="sd-role"><span>'+r.label+'人</span><div>'+(tags||'<small>待分配</small>')+
        action(r.field,stat[r.uniform]?'＋':'查看',stat[r.uniform]?'修改'+r.label+'人':'名单不一致，请在子卡上修改','sd-people')+'</div></div>';
    }).join('');
  }
  function item(id){
    const s=model.skills[id],stat=skillIndex.stats.get(id),doc=s.document;
    return '<div class="sd-item"><button data-sd-target="'+h(id)+'" title="'+h(doc?.name||s.name)+'">'+
      (doc?fileMark(doc):uiIcon('folder'))+'<span class="sd-filename">'+h(s.name)+'</span><small>'+
      (doc?size(doc.size):skillIndex.children.get(id).length+' 项')+'</small><i class="sd-dot '+stat.state+'" title="'+skillStateLabels[stat.state]+'"></i></button>'+
      '<button data-sd-menu="'+h(id)+'" aria-label="管理'+h(s.name)+'" title="管理">···</button></div>';
  }
  function list(id){
    const kids=skillIndex.children.get(id),docs=kids.filter(k=>model.skills[k].document);
    const children=kids.filter(k=>!model.skills[k].document);
    return '<div class="sd-section"><div class="sd-line"><h3>技能文档 <small>'+docs.length+'</small></h3>'+
      action('folder',uiIcon('folder'),'在资源管理器中打开资料目录')+
      action('check',uiIcon('sync'),'检查外部变化')+action('add','＋ 添加','','primary')+'</div>'+
      (kids.length>4?'<input type="search" class="sd-filter" placeholder="查找文档或子技能" aria-label="查找文档或子技能">':'')+
      (docs.map(item).join('')||'<button data-sd="import" class="sd-empty">'+uiIcon('file')+' 选择文件或拖到这里</button>')+
      (children.length?'<h3>子技能 <small>'+children.length+'</small></h3>'+children.map(item).join(''):'')+
      '<small class="sd-none" hidden>没有匹配的文档或技能</small></div>';
  }
  function update(){
    const id=currentId,s=model.skills[id],doc=s?.document;
    if(!s||(!active()&&stamp))return;
    const key=JSON.stringify([session.token,session.active,session.revision,id,s.name]);
    if(stamp===key||SkillReader.isDirty()&&doc)return;
    if(stamp&&active())rememberList();
    stamp=key;
    const stat=skillIndex.stats.get(id),parent=s.parent;
    const path=skillPath(id).slice(0,-1).map(k=>model.skills[k].name);
    const title=doc?'文档阅读':'技能详情';
    const tools='<div class="sd-line sd-tabs"><strong>'+uiIcon(doc?'file':'domain')+title+'</strong>'+
      action('agent',uiIcon('sparkle')+' 智能体','切换到智能体','sd-agent')+
      action('max','⛶','最大化阅读')+action('hide','×','收起侧栏')+'</div>';
    const meta='<div class="sd-intro"><div class="sd-line sd-path">'+
      (parent?action('back','← '+h(path.at(-1)),'返回上级技能「'+path.at(-1)+'」'):'<span>团队技能树</span>')+
      '<span class="sd-state '+stat.state+'">'+skillStateLabels[stat.state]+'</span>'+action('more','···','管理当前技能')+'</div>'+
      '<div class="sd-line sd-heading">'+fileMark(doc)+'<h2>'+h(s.name)+'</h2>'+action('edit',doc?'属性':'编辑','编辑标题和备注')+'</div>'+
      (doc?'<small class="sd-original">'+(s.name!==doc.name?h(doc.name)+' · ':'')+size(doc.size)+'</small>':'')+
      (s.note?'<p class="sd-note">'+h(s.note)+'</p>':'')+
      (stat.leaves>1?'<small>已掌握 '+(stat.leaves-stat.gaps-stat.exploringLeaves)+' / '+stat.leaves+' 项 · 探索中 '+stat.exploringLeaves+' 项 · 空缺 '+stat.gaps+' 项</small>':'')+
      (doc?'<details class="sd-roster"><summary>掌握人 '+stat.members.size+'　探索人 '+stat.explorers.size+'</summary>'+roleRows(id)+'</details>':roleRows(id))+
      '<div class="sd-changes" hidden></div></div>';
    // Moving cards or changing a roster must not reset a PDF page or restart a video.
    const host=root.querySelector('#skill-reader');
    if(doc&&SkillReader.currentId()===id&&host?.dataset.hash===doc.sha256){
      const intro=root.querySelector('.sd-intro'),expanded=intro.querySelector('details')?.open;
      intro.outerHTML=meta;
      root.querySelector('.sd-roster').open=!!expanded;
      queueAvatarRefresh();
      return;
    }
    const request=++ticket;
    SkillReader.dispose();
    root.innerHTML=tools+(doc?meta+'<div id="skill-reader" data-hash="'+doc.sha256+'" aria-label="文档内容">正在读取文档…</div>'+
      '<footer class="sd-line">'+action('show',uiIcon('folder')+' 定位文件','在资源管理器中显示')+action('check',uiIcon('sync'),'检查外部变化')+
      action('open','打开原文件 ↗','','primary')+'</footer>':
      '<div class="sd-scroll">'+meta+list(id)+'</div>');
    maximize(document.body.classList.contains('skill-reading'));
    if(!doc&&lists.has(id)){
      const {top,query}=lists.get(id),filter=root.querySelector('.sd-filter');
      if(filter&&query){filter.value=query;filter.dispatchEvent(new Event('input',{bubbles:true}))}
      root.querySelector('.sd-scroll').scrollTop=top;
    }
    queueAvatarRefresh();
    if(doc)loadReader(id,doc,request);
    if(active())void scan(false);
  }
  async function loadReader(id,doc,request){
    const el=root.querySelector('#skill-reader');
    try{
      const bytes=await SkillDocuments.request('read',id);
      if(request!==ticket)return;
      const resolveImage=async name=>{
        if(request!==ticket)return null;
        const target=skillIndex.children.get(model.skills[id].parent??null).find(k=>
          model.skills[k].document?.name===name&&(model.skills[k].directory??null)===(model.skills[id].directory??null));
        return target?SkillDocuments.request('read',target):null;
      };
      if(positions.get(id)?.hash!==doc.sha256)positions.set(id,{hash:doc.sha256});
      const position=positions.get(id);
      await SkillReader.mount(el,{id,doc,bytes,position,resolveImage,save:async data=>{
        if(request!==ticket)return false;
        try{
          const ok=await SkillDocuments.edit(id,data,position.hash);
          if(ok&&request===ticket){
            el.dataset.hash=position.hash=model.skills[id].document.sha256;
            setTimeout(()=>{if(request===ticket)update()},0);
          }
          return ok;
        }
        catch(err){fail(err.message);return false}
      }});
    }catch(err){if(request===ticket)el.textContent=err.message}
  }

  function folderOf(id){
    return id&&model.skills[id]?.document?model.skills[id].parent??null:id;
  }
  async function scan(review,owner=folderOf(currentId)){
    const seq=++scanId;
    try{
      const check=SkillDocuments.snapshot(),rows=await SkillDocuments.request('changes',owner);
      if(seq!==scanId)return;
      const area=root.querySelector('.sd-changes');
      if(area){
        area.hidden=!rows.length;
        area.innerHTML=rows.length?action('check','发现 '+rows.length+' 项外部变化，点击核对'):'';
      }
      if(!review)return;
      if(!rows.length){notify('未发现新增或修改的文件');return}
      const html=rows.map(({id,name,bytes},i)=>'<label class="roster-row"><input type="checkbox" name="pick" value="'+i+'" checked><span>'+
        (id?'更新':'新增')+' · '+h(name)+'　'+size(bytes.byteLength)+'</span></label>').join('');
      form('核对外部文件','<p>仅将勾选的文件写入技能树，已在外部移除的文件不会自动删除。</p><div class="skill-roster">'+html+'</div>',
        data=>{check();const picked=data.getAll('pick').map(i=>rows[i]);return SkillDocuments.importRows(owner,picked)},'确认写入');
    }catch(err){if(review)fail(err.message)}
  }
  function form(title,body,submit,confirm='保存'){
    dialog.innerHTML='<form class="sd-form"><h2>'+title+'</h2>'+body+
      '<footer>'+button('cancel','取消')+'<button type="submit" class="primary">'+confirm+'</button></footer></form>';
    const f=dialog.querySelector('form');
    f.onsubmit=async e=>{
      e.preventDefault();e.stopPropagation();
      const data=new FormData(f);
      f.querySelector('[type=submit]').disabled=true;
      try{await submit(data);if(f.isConnected)dialog.close()}
      catch(err){fail(err.message)}
      finally{f.querySelector('[type=submit]').disabled=false}
    };
    dialog.showModal();
  }
  function create(parent,point){
    const check=SkillDocuments.snapshot();
    form('新建文档',field('文档名称','<input name="name" autofocus required maxlength="76" placeholder="例如　入门学习指南">')+
      field('格式','<select name="ext"><option value="md">Markdown (.md)</option><option value="txt">纯文本 (.txt)</option></select>')+
      field('内容','<textarea name="body" rows="9" placeholder="可先创建空白文档，稍后在右栏编写"></textarea>'),
      data=>{
        check();
        const base=data.get('name').trim().replace(/\.(md|txt)$/i,'');
        if(!base)throw Error('请填写文档名称。');
        return SkillDocuments.importRows(parent,[{name:base+'.'+data.get('ext'),bytes:new TextEncoder().encode(data.get('body'))}],{point});
      },'创建');
  }
  function renameFile(id){
    const check=SkillDocuments.snapshot(),s=model.skills[id],old=s.document.name;
    form('重命名文件',field('文件名','<input required autofocus name="name" maxlength="180" value="'+h(old)+'">')+
      '<p>保留原扩展名。若卡片标题与原文件名一致，标题也会更新。</p>',data=>{
        const name=data.get('name').trim();
        check();
        if(!SkillDocumentFormat.safeName(name))throw Error('请使用有效的文件名。');
        const ext=v=>v.match(/\.[^.]+$/)?.[0].toLowerCase()||'';
        if(ext(old)!==ext(name))throw Error('不能修改文件扩展名。');
        if(name===old)return;
        if(s.name===old&&name.length<=80&&!skillNameError(name,id))s.name=name;
        s.document={...s.document,name};save();render();
      });
  }
  function menu(anchor,id,kind,event){
    closeCanvasMenu();
    const s=model.skills[id],node=document.createElement('div');
    node.className='canvas-menu sd-menu';
    if(kind==='add'){
      node.innerHTML=action('create','新建文档')+action('import','导入文件…')+action('import-dir','导入文件夹…')+
        (anchor.closest('#skill-inspector')?'':action('folder','在资源管理器中打开')+action('check','检查外部变化'));
    }else{
      const here=active()&&currentId===id;
      node.innerHTML=(here?'':action('inspect',s.document?'阅读文档':'查看技能详情'))+
        (s.document?(here?'':action('open','打开原文件')+action('show','在资源管理器中显示'))+
          action('rename-file','重命名文件')+action('replace','替换文件…')+action('unbind','转为普通技能'):
          (skillIndex.children.get(id).length?'':action('replace','转为文档卡…'))+(here?'':action('import','导入文件…')+action('folder','打开资料目录')))+
        (here?'':action('edit','编辑标题与备注'))+action('move','调整归属')+action('remove','删除卡片','','danger');
    }
    node.dataset.owner=id||'';
    const r=anchor.getBoundingClientRect();
    canvasMenu=node;document.body.append(node);
    node.style.left=Math.max(5,Math.min(event?.clientX??r.left,innerWidth-node.offsetWidth-5))+'px';
    node.style.top=Math.max(5,Math.min(event?.clientY??r.bottom,innerHeight-node.offsetHeight-5))+'px';
    node.querySelector('button').focus({preventScroll:true});
  }
  async function invoke(cmd,el,id){
    const s=model.skills[id];
    switch(cmd){
      case 'canvas-add':return menu(el,skillLevel,'add');
      case 'add':return menu(el,id,'add');
      case 'more':return menu(el,id,'item');
      case 'inspect':return open(id);
      case 'max':return maximize(!document.body.classList.contains('skill-reading'));
      case 'hide':return hide();
      case 'back':return open(s.parent);
      case 'agent':
        if(mountedAgent)resumeAgentPane(mountedAgent.key);
        else openGraphAssistant();
        return;
      case 'edit':return editSkill(id);
      case 'remove':return handleSkillClick('skill-remove',id);
      case 'move':return handleSkillClick('skill-move',id);
      case 'skills':case 'exploring':return handleSkillClick('skill-quick-'+cmd,id);
      case 'check':return scan(true,folderOf(id));
      case 'show':case 'folder':case 'open':return SkillDocuments.request(cmd,id);
      case 'import':return SkillDocuments.choose(id,'files');
      case 'import-dir':return SkillDocuments.choose(id,'folder');
      case 'create':return create(id);
      case 'replace':return SkillDocuments.choose(s.parent??null,'files',{replace:id});
      case 'rename-file':return renameFile(id);
      case 'unbind':
        if(window.confirm('转为普通技能后，原文件将作为子卡承接掌握人和探索人。继续吗？')&&canLeave())SkillDocuments.convertToSkill(id);
        return;
    }
  }
  // Deletion can also start from a canvas keyboard shortcut. Prompt only when
  // the user submits the dialog, so cancelling the dialog never loses an edit.
  dialog.addEventListener('submit',e=>{
    if(e.target.id!=='skill-delete'||!currentId)return;
    const id=e.target.elements.namedItem('skillId').value;
    if(skillIndex.subtree(id).includes(currentId)&&!canLeave()){
      e.preventDefault();e.stopPropagation();dialog.close();
    }
  });
  root.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||e.defaultPrevented)return;
    if(e.target.matches('.sd-filter')&&e.target.value){
      e.preventDefault();e.target.value='';e.target.dispatchEvent(new Event('input',{bubbles:true}));
    }else if(document.body.classList.contains('skill-reading')){
      e.preventDefault();maximize(false);
    }
  });
  root.addEventListener('input',e=>{
    if(!e.target.matches('.sd-filter'))return;
    const query=e.target.value.trim().toLocaleLowerCase();
    let visible=0;
    for(const item of root.querySelectorAll('.sd-item')){
      const s=model.skills[item.querySelector('[data-sd-target]').dataset.sdTarget];
      item.hidden=!(s.name+' '+(s.document?.name||'')).toLocaleLowerCase().includes(query);
      if(!item.hidden)visible++;
    }
    root.querySelector('.sd-none').hidden=!!visible;
  });
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-sd],[data-sd-menu],[data-sd-target]');
    if(el){
      if(el.dataset.sdTarget)return open(el.dataset.sdTarget);
      if(el.dataset.sdMenu)return menu(el,el.dataset.sdMenu,'item');
      const owner=el.closest('.sd-menu')?.dataset.owner;
      if(owner!==undefined)closeCanvasMenu();
      invoke(el.dataset.sd,el,owner===undefined?currentId:owner||null).catch(err=>fail(err.message));
      return;
    }
    if(view!=='skills'||e.ctrlKey||e.target.closest('button,input,textarea,details,[data-act],.frame-children>.skill-wires'))return;
    const card=e.target.closest('[data-vertex]');
    if(!card)return;
    if(source)connectSkills(source,card.dataset.vertex);
    else open(card.dataset.vertex);
  });
  document.addEventListener('contextmenu',e=>{
    if(view!=='skills'||dialog.open||e.target.closest('textarea,input'))return;
    const el=e.target.closest('[data-vertex],[data-sd-target]');
    if(!el)return;
    e.preventDefault();e.stopPropagation();
    menu(el,el.dataset.vertex??el.dataset.sdTarget,'item',e);
  },true);
  window.addEventListener('focus',()=>{
    if(queued||!active()||view!=='skills'||dialog.open)return;
    queued=true;
    setTimeout(()=>{queued=false;if(active()&&view==='skills'&&!dialog.open)void scan(false)},400);
  });
  window.addEventListener('beforeunload',e=>{if(!canLeave()){e.preventDefault();e.returnValue=false}});
  return {open,current:()=>currentId,create,refresh,reset,canLeave,suspend,hide,addButton,fileMark,preview,size};
})();
