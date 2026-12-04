'use strict';
const assistantSessions=new Map();
function openGraphAssistant(member=false,fresh=false,contextScope=null){
  const area=contextScope?.area??(view==='skills'||view==='atlas-skills'?'skill':'task'),skill=area==='skill';
  const root=contextScope?contextScope.root:skill?(view==='skills'?skillLevel:null):(view==='task-canvas'?spaceId:null);
  const focus=contextScope?contextScope.focus:(!skill&&view==='task-canvas'?taskLevel:null);
  const paneKey=member?'member-chat':JSON.stringify(['graph',area,root,focus]);
  if(!fresh&&resumeAgentPane(paneKey))return;
  const title=member?'成员信息智能体':focus?(findCard(focus)?.name||'原任务已移除'):skill?(root?(model.skills[root]?.name||'原技能已移除'):'团队技能树'):(root?(projectDirs.path(root).map(p=>p.name).join(' › ')||'原任务链已移除'):'项目总览');
  const p=startPanel(member?'member-chat':'graph',paneKey);
  const key=JSON.stringify([p.scope.token,p.scope.active,paneKey]);
  const chat=(!fresh&&assistantSessions.get(key))||{history:[],images:[],files:[],originals:[],lines:[],review:null,draft:'',queued:[]};
  assistantSessions.delete(key);assistantSessions.set(key,chat);
  if(assistantSessions.size>4)assistantSessions.delete(assistantSessions.keys().next().value);
  const originals=chat.originals;
  p.pending=null;
  const role=skill?'技能树智能体':'项目智能体';
  const suggestions=skill?[
    ['梳理技能路径','请梳理当前技能的先后关系，指出哪些可以并行学习。'],
    ['查看人员空缺','哪些技能缺少在队掌握人或探索人？'],
    ['从材料建卡','我想根据材料整理技能卡和连线，请先和我核对方案。']
  ]:[
    ['梳理任务链','请梳理当前任务链的先后关系和并行分工。'],
    ['查找阻塞','哪些任务受前置依赖影响，哪些已经可以开始但还没有负责人？'],
    ['从材料拆任务','我想从材料中拆出任务、负责人和依赖，请先和我核对方案。']
  ];
  const starters=!member?'<div class="graph-start"><strong>'+(skill?'梳理技能路径与团队覆盖情况':'梳理任务依赖与分工')+'</strong><div>'+suggestions.map(([name],i)=>'<button type="button" data-suggest="'+i+'">'+h(name)+'</button>').join('')+'</div></div>':'';
  const context='<div class="chat-context"><span class="agent-symbol">'+uiIcon('sparkle')+'</span><div><strong>'+h(member?teamName():title)+'</strong><small>'+h(member?'成员信息':teamName())+'</small></div></div>';
  pane(member?title:role,'<div class="graph-chat'+(member?'':' canvas-chat')+'"><div class="chat-session">'+context+'<button type="button" id="chat-new">新对话</button></div>'+starters+
    '<div class="graph-log" aria-live="polite"></div><div class="graph-review" hidden></div><div class="chat-compose">'+
    '<textarea id="graph-input" rows="3" placeholder="'+(member?'输入整理或填表要求，或先讨论你有哪些材料…':skill?'描述想梳理的技能、人员或学习顺序…':'描述项目目标、已有分工或遇到的问题…')+'"></textarea>'+
    attachmentInput('graph-files')+
    '<div class="tools chat-submit"><small>Enter 发送 · Shift+Enter 换行</small><button type="button" id="graph-send" class="primary">发送</button></div></div>'+
    '<small class="chat-disclosure">发送时会提交会话和附件，以及'+(member?'团队栏目和成员姓名':'当前范围的卡片与成员姓名')+'。图片和原始文件需模型服务支持。</small></div>');
  const active=()=>sameAgentTeam(p);
  const q=id=>agentPane.querySelector(id),input=q('#graph-input'),log=q('.graph-log'),review=q('.graph-review');
  const tray=bindAttachments('graph-files',{initial:chat.queued,onChange:items=>{chat.queued=[...items]}}),attachments=tray.items;
  function line(label,body){
    const node=document.createElement('p');node.dataset.speaker=label==='你'?'user':'assistant';const heading=document.createElement('b');heading.textContent=label+'　';node.append(heading,document.createTextNode(body));log.append(node);scrollAgentConversation(log);return node;
  }
  function remember(label,body){chat.lines.push([label,body]);return line(label,body)}
  for(const [label,body] of chat.lines)line(label,body);
  const startersBox=q('.graph-start');
  if(startersBox){
    startersBox.hidden=chat.lines.length>0;
    startersBox.onclick=e=>{
      const chosen=e.target.closest('[data-suggest]');if(!chosen||p.busy)return;
      input.value=suggestions[Number(chosen.dataset.suggest)][1];input.dispatchEvent(new Event('input'));input.focus();
    };
  }
  input.value=chat.draft;
  q('#chat-new').onclick=()=>{if(!p.busy)openGraphAssistant(member,true,{area,root,focus})};
  p.onWorkspaceChange=()=>{
    if(!active()||p.scope.revision===session.revision)return;
    p.scope=identity();
    if(!review.hidden){
      chat.review=null;p.pending=null;review.hidden=true;review.replaceChildren();
      message('团队资料已更新，请再次发送要求以核对最新方案。');
    }
  };
  async function send(){
    if(p.busy||(!input.value.trim()&&!attachments.length))return;
    chat.review=null;p.pending=null;review.hidden=true;review.replaceChildren();p.busy=true;q('#graph-send').disabled=true;
    const text=input.value.trim(),sent=[...attachments];
    const posted=[text,...sent.map(f=>f.name)].filter(Boolean).join(' · ');
    if(startersBox)startersBox.hidden=true;
    const node=line('你',posted);
    input.value='';input.style.height='';input.readOnly=true;
    message('正在读取材料…');
    try{
      p.onWorkspaceChange();const scope={...p.scope};
      if(member&&[...originals,...sent].reduce((n,f)=>n+f.size,0)>48*1024*1024)throw Error('本次对话材料较多，请开启新对话后分批处理。');
      const {docs,images,files:native}=await readMaterials(sent);
      if(!active())return;
      if(images.length+chat.images.length>8)throw Error('每个会话最多八张图片，请点「新对话」后分批发送。');
      const user={role:'user',text,documents:docs,attachments:sent.map(f=>f.name),imageNumbers:images.map((_,i)=>chat.images.length+i+1),fileNumbers:native.map((_,i)=>chat.files.length+i+1)};
      const dialogue=[...chat.history,user],allImages=[...chat.images,...images];
      message(member?'正在整理成员信息…':'正在梳理当前画布…');
      const result=await api(member?'member-talk':'graph-turn',{...scope,area,root,focus,dialogue,images:allImages,files:[...chat.files,...native]});
      if(!active())return;
      if(scope.revision!==session.revision)throw Error('回复期间团队资料已更新，请重新发送。');
      if(member)originals.push(...attachments);
      chat.images=allImages;chat.files.push(...native);chat.history=[...dialogue,{role:'assistant',reply:result.reply,ops:result.ops,intent:result.intent,instructions:result.instructions,ids:result.ids}];p.pending=result.plan;
      chat.lines.push(['你',posted]);remember('智能体',result.reply);chat.draft='';
      input.value='';tray.clear();chat.queued=[];message('');
      chat.review={result,revision:scope.revision};drawReview(result);
    }catch(err){if(active()){node.remove();if(startersBox)startersBox.hidden=chat.lines.length>0;input.value=text;message(err.message)}}finally{p.busy=false;if(active()){q('#graph-send').disabled=false;input.readOnly=false}}
  }
  function drawReview(result){
      p.pending=result.plan;
      if(member&&result.intent==='import'){
        review.hidden=false;review.innerHTML='<strong>整理材料</strong><p>'+h(result.instructions)+'</p><button type="button">核对材料并生成方案</button>';
        review.querySelector('button').onclick=()=>showImport({text:result.material,instructions:result.instructions,allowNewFields:true});
      }
      if(member&&result.intent==='export'&&!model.people.length)message('当前团队还没有成员，请先建立档案。');
      if(member&&result.intent==='export'&&model.people.length){
        review.hidden=false;review.innerHTML='<strong>填写成员表</strong><p>'+h(result.instructions)+'</p>'+
          (originals.length?field('选择本次使用的模板','<select>'+originals.map((f,i)=>'<option value="'+i+'">'+h(f.name)+'</option>').join('')+'</select>'):'')+
          '<button type="button">核对模板和成员</button>';
        review.querySelector('button').onclick=()=>showExport({file:originals[Number(review.querySelector('select')?.value||0)],ids:result.ids,instructions:result.instructions});
      }
      if(result.plan){
        review.hidden=false;review.innerHTML='<div class="review-title">'+uiIcon('check')+'<strong>待确认的修改</strong></div><ul>'+result.notes.map(n=>'<li class="'+(/^\s/.test(n)?'review-field':'review-action')+'">'+h(n.trim())+'</li>').join('')+'</ul><div class="tools"><button type="button" id="graph-refine">补充要求</button><button type="button" id="graph-apply" class="primary">确认并写入画布</button></div>';
        q('#graph-refine').onclick=()=>input.focus();
        q('#graph-apply').onclick=async()=>{
          if(!p.pending||p.busy)return;p.busy=true;
          try{
            const scope={...p.scope};
            if(chat.review?.revision!==session.revision)throw Error('团队资料已变更。');
            await api('graph-apply',{...scope,plan:p.pending});
            if(!archiveScopeMatches(scope))return;
            const state=window.leader.state();
            if(!state.ok)throw Error(state.error);
            session=state.value;model=session.model;
            if(skillLevel&&!model.skills[skillLevel])skillLevel=null;
            if(view==='task-canvas')reconcileTaskNavigation();
            chat.review=null;chat.history.push({role:'user',text:'上份方案已确认并写入，请以最新画布为准'});
            if(active()){
              p.scope=identity();review.hidden=true;p.pending=null;
              remember('画布','已保存修改。');message('');
            }
            refreshWorkspaceAfterAgentWrite();
          }catch(err){if(active()){p.pending=null;chat.review=null;review.hidden=true;message(err.message+' 请发送要求重新生成方案。')}}finally{p.busy=false}
        };
      }
  }
  if(chat.review?.revision===p.scope.revision)drawReview(chat.review.result);
  else if(chat.review){chat.review=null;message('团队数据已更新，可继续对话以生成最新方案。')}
  input.focus();q('#graph-send').onclick=send;
  input.oninput=()=>{chat.draft=input.value;input.style.height='auto';input.style.height=Math.min(160,input.scrollHeight+3)+'px'};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();void send()}};
}
