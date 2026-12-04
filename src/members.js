'use strict';
const genderChoices=['男','女','其他','不愿透露'];
const statusChoices=['在队','已离队'];
const memberColumns=()=>[{id:'name',name:'姓名'},{id:'gender',name:'性别'},{id:'status',name:'在队状态'},...model.memberFields,{id:'note',name:'备注'}];
const profileValue=(p,k)=>['name','gender','note','status'].includes(k)?p[k]||'':p.info[k]||'';
function memberBtn(action,label,id='',cls=''){
  return '<button type="button" data-member="'+action+'" data-key="'+h(id)+'" class="'+cls+'">'+label+'</button>';
}
function directory(){
  return '<div class="agent-bar"><div class="agent-symbol">'+uiIcon('sparkle')+'</div><div><strong>成员信息智能体</strong><p>整理成员材料，或用已有档案填写模板。</p></div><div class="tools">'+memberBtn('member-chat','对话','','primary')+memberBtn('import','从材料整理')+memberBtn('export','按模板填表')+'</div></div>'+memberGrid();
}
let panel=null,memberDialogState=null;
function startPanel(type,key=type){
  panel={type,key,scope:identity(),busy:false};
  if(type==='import'||type==='export')panel.onWorkspaceChange=showMemberRevisionChange;
  return panel;
}
function showMemberRevisionChange(){
  const p=panel;
  if(!sameAgentTeam(p)||validPanel(p)||p.notifiedRevision===session.revision)return;
  p.notifiedRevision=session.revision;
  if(p.type==='import'&&p.plan){
    const apply=agentPane.querySelector('[data-member=apply]');
    if(apply)apply.textContent='按最新档案重新核对';
    message('团队资料已更新，请重新整理材料后再确认写入。');
  }else if(p.type==='export'&&p.headers){
    agentPane.querySelector('[data-member=write]').textContent='重新核对填写结果';
    message('团队资料已更新，请核对成员后重新预览。');
  }else message('团队资料已更新，下一步将使用最新档案。');
}
function sameAgentTeam(p){
  return p&&panel===p&&agentPane.open&&p.scope.token===session.token&&p.scope.active===session.active;
}
function validPanel(p){return sameAgentTeam(p)&&p.scope.revision===session.revision}
function pane(title,body,footer=''){
  agentPane.innerHTML='<div class="member-pane">'+body+'<p id="agent-status" role="status"></p>'+
    (footer?'<footer>'+footer+'</footer>':'')+'</div>';
  mountAgentPane(panel,title);
}
function message(text){
  const el=agentPane.querySelector('#agent-status');
  if(el)el.textContent=text;
}
function startMemberDialog(){
  memberDialogState={scope:identity()};
  return memberDialogState;
}
function validMemberDialog(p){
  return p&&memberDialogState===p&&dialog.open&&p.scope.token===session.token&&p.scope.active===session.active&&p.scope.revision===session.revision;
}
function memberDialog(title,body,footer=''){
  dialog.classList.add('member-panel');
  dialog.innerHTML='<div class="member-pane"><header><h2>'+h(title)+'</h2>'+memberBtn('dismiss','关闭')+'</header>'+body+
    '<p id="column-status" role="status"></p>'+(footer?'<footer>'+footer+'</footer>':'')+'</div>';
  if(!dialog.open)dialog.showModal();
}
dialog.addEventListener('close',()=>{
  if(!dialog.open){memberDialogState=null;dialog.classList.remove('member-panel');dialog.replaceChildren()}
});
async function api(op,args){
  const result=await window.leader.agent(op,args);
  if(!result.ok)throw Object.assign(Error(result.error),{code:result.code});
  return result.value;
}
function finishMemberEdit(text,agent=false){
  save();
  if(agent){dismissAgentPane();refreshWorkspaceAfterAgentWrite()}
  else{dialog.close();render()}
  notify(text);
}
function showFields(){
  memberDialog('团队信息栏目','<p>这里创建的选填栏目适用于「'+h(teamName())+'」的所有成员。</p>'+
    '<div class="field-list">'+model.memberFields.map(f=>'<div>'+h(f.name)+'<span>'+memberBtn('field-edit','改名',f.id)+' '+memberBtn('field-delete','删除',f.id)+'</span></div>').join('')+'</div>'+
    field('新栏目名称','<input id="column-name" maxlength="80" placeholder="例如：手机号">'),memberBtn('field-add','添加栏目','','primary'));
}
function editField(id,remove){
  const f=model.memberFields.find(f=>f.id===id);memberDialogState.field=id;
  memberDialog(remove?'删除团队栏目':'修改栏目名称',remove?'<p>删除「'+h(f.name)+'」将同时删除本团队成员在该栏中的值。</p>':
    field('名称','<input maxlength="80" id="column-name" value="'+h(f.name)+'">'),memberBtn(remove?'field-remove':'field-save',remove?'确认删除':'保存'));
}
let profileId=null;
function showProfile(id){
  profileId=id;view='member-profile';if(dialog.open)dialog.close();render();
}
function renderMemberProfile(sidebar,p){
  const tasks=model.cards.filter(c=>c.owners.includes(p.id)),skills=new SkillHierarchy(model);
  const mastered=[...skills.stats].filter(([,s])=>s.members.has(p.id)).map(([id])=>id);
  const exploring=[...skills.stats].filter(([,s])=>s.explorers.has(p.id)).map(([id])=>id);
  const links='<h3>已掌握技能</h3><p>'+ (mastered.map(id=>button('skill-profile',h(model.skills[id].name),id)).join(' ')||'尚未登记技能')+'</p><h3>负责探索的技能</h3><p>'+(exploring.map(id=>button('skill-profile',h(model.skills[id].name),id)).join(' ')||'尚未登记探索任务')+'</p><h3>负责的任务</h3>'+
    (tasks.map(c=>button('jump',h(c.name+' · '+taskStatusText(c)),c.id)).join(' ')||'<p>暂无分工</p>');
  board.innerHTML='<div class="shell">'+sidebar+'<main class="workspace">'+pageHeading(p.name,'个人档案 · '+teamName(),button('people','返回成员表'))+
    '<div class="profile-page"><form id="profile-form">'+memberProfileFields(p)+'<footer>'+button('person-remove','删除成员',p.id,'danger')+'<button class="primary">保存档案</button></footer></form><section class="profile-links">'+links+'</section></div></main></div>';
  const form=board.querySelector('#profile-form'),initial=new FormData(form);
  startPortraitEditor(form,p);
  form.onsubmit=e=>{
    e.preventDefault();e.stopPropagation();if(portraitDraft?.loading)return;
    const values=new FormData(form),name=values.get('name').trim();
    if(!name){form.elements.name.focus();notify('请输入姓名');return}
    const current=model.people.find(person=>person.id===p.id);
    if(!current){notify('该成员已被移除。');return}
    for(const key of ['name','gender','status','note']){
      if(values.get(key)!==initial.get(key))current[key]=key==='name'?name:values.get(key);
    }
    for(const {id} of model.memberFields){
      if(!values.has(id)||values.get(id)===initial.get(id))continue;
      const value=values.get(id).trim();
      if(value)current.info[id]=value;else delete current.info[id];
    }
    save(portraitChange(current.id));form.dataset.changed='';view='people';closePortraitEditor();render();notify('成员档案已保存');
  };
  form.oninput=form.onchange=()=>{form.dataset.changed='yes'};
}
function canLeaveProfile(){
  const form=board.querySelector('#profile-form');return !form||!(form.dataset.changed||portraitDraft?.removed||portraitDraft?.bitmap)||window.confirm('离开个人档案将放弃未保存的修改，继续吗？');
}
document.addEventListener('click',e=>{
  if(view!=='member-profile'||dialog.open||!e.target.closest('[data-act]'))return;
  if(e.target.closest('[data-act="appearance"],[data-act="directory-info"]'))return;
  if(!canLeaveProfile()){e.preventDefault();e.stopImmediatePropagation()}
},true);
document.addEventListener('change',e=>{
  if(e.target.id==='team-picker'&&view==='member-profile'&&!canLeaveProfile()){e.target.value=session.active;e.stopImmediatePropagation()}
},true);
async function settings(host){
  const scope=identity(),s=await api('settings');if(!host.isConnected)return;
  const p={host,saved:s,scope};
  const priceFields=[['input','普通输入'],['cached','缓存命中'],['output','输出']].map(([key,label])=>
    field(label,'<input type="number" min="0" step="any" placeholder="未设置" id="rate-'+key+'" value="'+h(s.rates?.[key])+'">')).join('');
  host.innerHTML='<div class="api-main"><section><h2>服务连接</h2>'+field('API Base URL','<input id="api-base" type="url" spellcheck="false" value="'+h(s.base)+'">')+
    field('API Key','<input id="api-key" type="password" autocomplete="new-password">')+
    '<div class="api-secret"><small>密钥由本机 Windows 账户加密保存。</small><button type="button" data-api-action="forget">清除已存密钥</button></div></section>'+
    '<section><h2>模型</h2><div class="api-model-row">'+field('使用模型','<select id="api-model"></select>')+
    '<button type="button" id="api-refresh">刷新列表</button></div><div id="api-manual" hidden>'+field('模型 ID','<input id="api-model-id" maxlength="160" placeholder="输入服务商提供的模型 ID">')+
    '</div><p class="model-hint" id="model-hint" role="status"></p></section></div>'+
    '<aside class="api-prices"><h2>费用估算</h2><p>USD / 百万 Token</p><div>'+priceFields+'</div><small>留空时，支持的模型采用内置参考价；其他模型只计用量。缓存单价留空时按普通输入计。</small></aside>'+
    '<footer><span role="status" id="api-feedback"></span><button type="button" data-api-action="configure">保存</button><button type="button" data-api-action="connection" class="primary">保存并测试</button></footer>';
  const forget=host.querySelector('[data-api-action=forget]'),feedback=host.querySelector('#api-feedback');
  forget.hidden=!s.hasKey;
  setupModelPicker(p,s);
  host.onclick=async e=>{
    const b=e.target.closest('[data-api-action]');if(!b||p.busy)return;
    p.busy=true;const buttons=host.querySelectorAll('[data-api-action]');buttons.forEach(el=>el.disabled=true);
    feedback.textContent='正在保存…';
    try{
      await configure(p,b.dataset.apiAction);
    }catch(err){if(host.isConnected)feedback.textContent=err.message}
    finally{p.busy=false;if(host.isConnected)buttons.forEach(el=>el.disabled=false)}
  };
}
function setupModelPicker(p,s){
  p.saved=s;
  const base=p.host.querySelector('#api-base'),key=p.host.querySelector('#api-key');
  const select=p.host.querySelector('#api-model'),manual=p.host.querySelector('#api-manual'),custom=p.host.querySelector('#api-model-id');
  const refresh=p.host.querySelector('#api-refresh'),hint=p.host.querySelector('#model-hint');
  let revision=0;
  function sameService(){
    try{return new URL(base.value.trim()).href.replace(/\/+$/,'')===p.saved.base}catch{return false}
  }
  function draw(ids,chosen,manualMode,loaded){
    select.replaceChildren(new Option('请选择模型',''));
    select.options[0].disabled=true;
    for(const id of ids)select.add(new Option(id,id));
    if(chosen&&!ids.includes(chosen)){
      select.add(new Option(chosen+(loaded?'（未在列表中）':''),chosen));
    }
    const entry=new Option('手动填写模型 ID…','');
    entry.dataset.manual='true';
    select.add(entry);
    if(manualMode)entry.selected=true;
    else if(chosen)select.value=chosen;
    else select.selectedIndex=0;
    manual.hidden=!manualMode;
  }
  function reset(){
    ++revision;
    const saved=sameService();
    draw([],saved?p.saved.model:'',false,false);
    custom.value='';
    key.placeholder=saved&&p.saved.hasKey?'已设置，留空沿用':'输入密钥';
    refresh.disabled=false;
    hint.textContent='填写服务地址和密钥后会自动读取模型，也可以手动填写。';
  }
  async function discover(){
    const ticket=++revision;
    if(!key.value.trim()&&!(sameService()&&p.saved.hasKey)){
      hint.textContent='请先输入当前服务的 API Key。';
      return;
    }
    refresh.disabled=true;
    hint.textContent='正在读取模型列表…';
    try{
      const ids=await api('models',{base:base.value.trim(),key:key.value.trim()});
      if(!p.host.isConnected||revision!==ticket)return;
      const manualMode=!manual.hidden;
      const previous=select.value;
      const keep=previous&&(p.saved.hasKey||ids.includes(previous));
      const choice=keep?previous:(ids.length===1?ids[0]:'');
      draw(ids,choice,manualMode,true);
      hint.textContent='查到 '+ids.length+' 个模型。可用「保存并测试」验证模型能否返回 JSON。';
    }catch(err){
      if(p.host.isConnected&&revision===ticket)hint.textContent=err.message+' 可刷新重试，或从下拉菜单选择手动填写。';
    }finally{if(p.host.isConnected&&revision===ticket)refresh.disabled=false}
  }
  select.onchange=()=>{
    manual.hidden=!select.selectedOptions[0]?.dataset.manual;
    if(!manual.hidden){custom.focus()}
  };
  base.oninput=()=>{key.value='';reset()};
  key.oninput=()=>{
    ++revision;
    draw([],select.value,!manual.hidden,false);
    refresh.disabled=false;
    hint.textContent='输入密钥后离开输入框，即可读取模型列表。';
  };
  base.onchange=key.onchange=refresh.onclick=discover;
  reset();
  p.resetPicker=reset;
  if(s.hasKey)void discover();
}
async function configure(p,action){
  const control=p.host.querySelector(p.host.querySelector('#api-manual').hidden?'#api-model':'#api-model-id');
  const args={base:p.host.querySelector('#api-base').value.trim(),model:control.value.trim(),key:p.host.querySelector('#api-key').value.trim()};
  args.rates=Object.fromEntries(['input','cached','output'].map(key=>[key,p.host.querySelector('#rate-'+key).value]));
  const next=await api('configure',action==='forget'?{...p.saved,clear:true}:args);
  if(!p.host.isConnected)return;
  p.saved=next;
  p.host.querySelector('#api-key').value='';
  const feedback=p.host.querySelector('#api-feedback');
  p.host.querySelector('[data-api-action=forget]').hidden=!next.hasKey;
  if(action==='forget'){p.host.querySelector('#api-base').value=next.base;p.resetPicker()}
  if(action==='connection'){feedback.textContent='配置已保存，正在测试连接…';await api('test',p.scope);if(p.host.isConnected)feedback.textContent='连接成功，模型返回了有效 JSON。'}
  else feedback.textContent=action==='forget'?'密钥已清除':'配置已保存';
}
function showImport(previous){
  const p=startPanel('import');
  p.request=previous||{text:'',instructions:'',allowNewFields:true};
  pane('成员信息智能体 · 整理档案',attachmentInput('source-file')+
    field('成员材料','<textarea id="material" rows="6" maxlength="60000" placeholder="粘贴成员资料，或读取文件后核对。">'+h(p.request.text)+'</textarea>')+
    field('你的处理要求','<textarea id="instructions" rows="3" maxlength="8000" placeholder="例如：工号单独建栏，保留前导零。本批次默认加入研发组，材料注明其他组的按原文填。">'+h(p.request.instructions)+'</textarea>')+
    '<label><input id="allow-new" type="checkbox" '+(p.request.allowNewFields?'checked':'')+'> 允许智能体建议新增团队栏目</label>'+
    '<p>发送时会提交文字、附件和团队栏目名。图片及其他文件由支持相应输入的模型读取。</p>',memberBtn('extract','发送并整理','','primary'));
  p.attachments=bindAttachments('source-file');
  agentPane.querySelector('#instructions').onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();agentPane.querySelector('[data-member=extract]').click()}};
}
function importPreview(plan){
  const p=panel;p.plan=plan;
  const cols=[...memberColumns(),...plan.newFields];
  const proposals=plan.newFields.map(f=>'<label class="column-proposal"><input type="checkbox" data-proposal="'+h(f.id)+'" checked><b>'+h(f.name)+'</b>　'+h(f.reason)+'</label>').join('');
  const questions=plan.questions.length?'<h3>待核对</h3><ul>'+plan.questions.map(q=>'<li>'+h(q)+'</li>').join('')+'</ul>':'';
  const body=plan.rows.map(({values:r,sources},i)=>{
    const matches=model.people.filter(p=>p.name===r.name);
    const target=matches.length===1?matches[0].id:matches.length?'skip':'new';
    const targets=[['skip','跳过'],['new','新增成员'],...model.people.map(p=>[p.id,'更新 '+p.name+' · '+p.id.slice(0,6)])];
    return '<details class="candidate" open data-row="'+i+'"><summary>'+h(r.name||'姓名待填写')+'</summary>'+
      field('处理方式','<select class="target">'+options(targets,target)+'</select>')+
      cols.map(f=>{
        const source=sources[f.id];
        const input=f.id==='status'?'<select data-col="status">'+options([['','留空'],...statusChoices.map(s=>[s,s])],r.status||'')+'</select>':f.id==='gender'?'<select data-col="gender">'+options([['','留空'],...genderChoices.map(g=>[g,g])],r.gender||'')+'</select>':
          '<input data-col="'+h(f.id)+'" value="'+h(r[f.id])+'" '+(f.id==='name'?'maxlength="80"':'')+'>';
        const basis=source?'<small class="basis">'+(source.source==='instruction'?'来自你的要求':'来自材料')+(source.ifEmpty?' · 仅补空值':'')+' · '+h(source.quote)+'</small>':'';
        return field(h(f.name),input+basis);
      }).join('')+'<p class="previous"></p></details>';
  }).join('');
  pane('核对整理方案',(proposals?'<h3>建议新增团队栏目</h3>'+proposals:'')+questions+
    field('继续补充要求','<textarea id="import-followup" rows="2" placeholder="例如：上面两位成员的组别都填研发组"></textarea>')+memberBtn('refine-import','按补充要求重新整理')+'<p>'+plan.rows.length+' 位候选成员。可修改字段、跳过成员或取消新增栏目。更新时空白项保留档案原值。</p>'+body,
    memberBtn('revise','调整材料与要求')+((plan.rows.length||proposals)?memberBtn('apply','确认写入当前团队','','primary'):''));
  agentPane.querySelectorAll('.candidate').forEach(previousValues);
}
function previousValues(row){
  const p=model.people.find(p=>p.id===row.querySelector('.target').value);
  const suggestion=panel.plan.rows[Number(row.dataset.row)];
  for(const el of row.querySelectorAll('[data-col]')){
    const id=el.dataset.col;
    if(suggestion.sources[id]?.ifEmpty)el.value=p&&profileValue(p,id)?'':suggestion.values[id];
  }
  row.querySelector('.previous').textContent=p?'当前档案 · '+memberColumns().map(f=>f.name+' '+(profileValue(p,f.id)||'—')).join(' / '):'';
}
function applyRows(){
  const approved=new Set([...agentPane.querySelectorAll('[data-proposal]:checked')].map(el=>el.dataset.proposal));
  const fields=[...model.memberFields,...panel.plan.newFields.filter(f=>approved.has(f.id)).map(({id,name})=>({id,name}))];
  const people=structuredClone(model.people),updated=new Set();let count=0;
  for(const row of agentPane.querySelectorAll('.candidate')){
    const target=row.querySelector('.target').value;if(target==='skip')continue;
    if(target!=='new'&&updated.has(target))throw Error('同一成员有多条更新，请合并修改或跳过重复行。');
    const v=Object.fromEntries([...row.querySelectorAll('[data-col]')].map(el=>[el.dataset.col,el.value.trim()]));
    const p=target==='new'?{id:uid(),status:'在队',skills:[],info:{},note:''}:people.find(p=>p.id===target);
    if(!p)throw Error('目标成员已变更，请重新生成方案。');
    if(v.status)p.status=v.status;if(v.name)p.name=v.name;if(v.gender)p.gender=v.gender;
    if(!p.name||p.name.length>80||!genderChoices.includes(p.gender))throw Error('请补全姓名及性别，或跳过该行。');
    if(v.note)p.note=v.note;
    for(const f of fields)if(v[f.id])p.info[f.id]=v[f.id];
    if(target==='new')people.push(p);else updated.add(target);
    count++;
  }
  if(!count&&!approved.size)throw Error('请选择要写入的成员或新增栏目。');
  model.memberFields=fields;model.people=people;finishMemberEdit('新增 '+approved.size+' 个栏目，写入 '+count+' 条成员记录',true);
}
function showExport(seed={}){
  if(!model.people.length)throw Error('请先为本团队添加成员。');
  const p=startPanel('export');p.initialInstructions=seed.instructions||'';
  pane('按模板填写成员表',attachmentInput('template-file',false)+
    '<p>普通 Word、Excel、CSV、TSV 可回填原格式。图片可在原图上填写，其他模板可识别表头并导出 CSV。</p><div id="template-options"></div>'+
    '<h3>选择成员</h3><div class="person-choices">'+model.people.map(p=>'<label><input type="checkbox" name="selected-person" value="'+h(p.id)+'" '+(seed.ids?.includes(p.id)?'checked':'')+'> '+h(p.name)+' · '+h(p.gender||'待补充')+(model.people.some(other=>other.id!==p.id&&other.name===p.name)?' · '+h(p.note||p.id.slice(0,6)):'')+'</label>').join('')+'</div>',
    memberBtn('mapping','匹配栏目并预览','','primary'));
  const optionsBox=agentPane.querySelector('#template-options');
  let request=0;
  const tray=bindAttachments('template-file',{single:true,onChange:async items=>{
    const ticket=++request, file=items[0];p.templateFile=file;p.file=null;optionsBox.replaceChildren();message('');
    if(!file)return;
    const current=()=>sameAgentTeam(p)&&ticket===request;
    const recognize=()=>{
      optionsBox.innerHTML='<button type="button">发送模板 · 识别表头</button>'+
        (file.type.startsWith('image/')?'<button type="button" class="primary image-layout">按原图填写</button>':'');
      const locate=optionsBox.querySelector('.image-layout');
      if(locate)locate.onclick=async()=>{
        const token=++request;
        const live=()=>sameAgentTeam(p)&&request===token;
        optionsBox.querySelectorAll('button').forEach(b=>b.disabled=true);message('正在识别图片中的填写区域…');
        try{
          const url=await readMaterialImage(file);if(!live())return;
          if(!url)throw Error('当前图片无法解码，可选择识别表头。');
          const fields=await api('image-layout',{...identity(),images:[url]});
          if(!live())return;const template=await ImageForms.read(file,fields);if(!live())return;
          p.file=template;optionsBox.textContent='已定位 '+fields.length+' 个栏目。选择成员后可在预览中调整位置。';message('');
        }catch(err){if(live()){message(err.message);recognize()}}
      };
      optionsBox.firstChild.onclick=async()=>{
        const thisRequest=++request;const current=()=>sameAgentTeam(p)&&request===thisRequest;optionsBox.querySelectorAll('button').forEach(b=>b.disabled=true);message('正在识别表头…');
        try{
          const data=await readMaterials([file]);if(!current())return;
          const headers=await api('headers',{...identity(),text:data.docs.map(d=>d.text).join('\n'),images:data.images,files:data.files});
          if(!current())return;
          p.file={ext:'csv',rows:[headers]};optionsBox.innerHTML=field('核对表头（每行一列，按此顺序导出 CSV）','<textarea id="recognized-headers" rows="4">'+h(headers.join('\n'))+'</textarea>');message('');
        }catch(err){if(current()){message(err.message);optionsBox.querySelectorAll('button').forEach(b=>b.disabled=false)}}
      };
    };
    try{
      if(!/\.(csv|tsv|docx|xlsx)$/i.test(file.name)){recognize();return}
      const parsed=await MemberFiles.read(file);if(!current())return;
      if(parsed.sheets&&!parsed.sheets.length){recognize();return}
      p.file=parsed;
      if(parsed.sheets)optionsBox.innerHTML=field(parsed.ext==='docx'?'Word 表格':'工作表','<select id="template-sheet">'+options(parsed.sheets.map((s,i)=>[String(i),s.name]),'0')+'</select>')+
        field('表头行号','<input id="template-row" type="number" min="1" value="'+(parsed.sheets[0].rows.find(r=>r.cells.some(Boolean))?.number||1)+'">');
    }catch(err){if(current()){message(err.message);recognize()}}
  }});
  if(seed.file)tray.add([seed.file]);
}
function exportSelection(){
  const file=panel.file;if(!file)throw Error('请选择模板。');
  const sheet=Number(agentPane.querySelector('#template-sheet')?.value||0),row=Number(agentPane.querySelector('#template-row')?.value||1);
  const recognized=agentPane.querySelector('#recognized-headers');
  if(recognized)file.rows[0]=recognized.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const headers=file.sheets?file.sheets[sheet].rows.find(r=>r.number===row)?.cells:file.rows[0];
  if(!headers?.some(Boolean)||headers.length>120)throw Error('请选择含有效列名的表头行（最多 120 列）。');
  const ids=[...agentPane.querySelectorAll('[name=selected-person]:checked')].map(el=>el.value);
  if(!ids.length)throw Error('请选择要填写的成员。');
  if(ids.some(id=>!model.people.some(person=>person.id===id)))throw Error('所选成员已变更，请取消选择已移除的成员。');
  return {sheet,row,headers,ids};
}
function drawMapping(){
  const p=panel,cols=memberColumns();
  const fields=p.headers.map((header,i)=>'<div>'+field(h(header||'空标题'),'<select data-map="'+i+'">'+options([['','无来源栏目'],...cols.map(c=>[c.id,c.name])],p.mapping[i])+'</select>')+
    field('缺值时填写','<input data-fallback="'+i+'" value="'+h(p.fallbacks[i])+'">')+(p.overrides[i].length?'<p>点名例外 · '+p.overrides[i].map(o=>h(o.name)+' → '+h(o.value)+(o.mode==='ifEmpty'?'（仅空值）':'')).join(' / ')+'</p>':'')+'</div>').join('');
  pane('核对模板栏目',field('填表要求','<textarea id="export-instructions" maxlength="8000" rows="2" placeholder="例如：单位统一填第一研究室；联系电话缺失时填待补充。">'+h(p.instructions||p.initialInstructions)+'</textarea>')+
    '<div class="mappings">'+fields+'</div><p>智能匹配会发送表头、栏目名称和填表要求。无来源栏目的补充值用于整列，填写结果仅用于本次导出。</p><div class="member-scroll" id="output-preview"></div>'+(p.file.ext==='png'?'<div id="image-form-preview"></div>':''),
    memberBtn('smart-map','按要求智能匹配')+memberBtn('write','另存填写结果','','primary'));
  p.redrawImage=null;outputPreview();
  if(p.file.ext==='png')p.redrawImage=ImageForms.bind(p,agentPane.querySelector('#image-form-preview'));
}
function exportKeys(){return panel.mapping.map((id,i)=>(panel.fallbacks[i]||panel.overrides[i].length)?'output:'+i:id)}
function records(){
  return panel.ids.map(id=>{
    const p=model.people.find(p=>p.id===id),record=Object.fromEntries(memberColumns().map(f=>[f.id,profileValue(p,f.id)]));
    panel.fallbacks.forEach((fallback,i)=>{
      const current=record[panel.mapping[i]]||'',rule=panel.overrides[i].find(o=>o.name===p.name);
      record['output:'+i]=rule&&(rule.mode==='set'||!current)?rule.value:current||fallback;
    });
    return record;
  });
}
function outputPreview(){
  panel.redrawImage?.();
  agentPane.querySelector('#output-preview').innerHTML='<table class="members"><thead><tr>'+panel.headers.map(x=>'<th>'+h(x)+'</th>').join('')+'</tr></thead><tbody>'+records().map(r=>'<tr>'+exportKeys().map(k=>'<td>'+h(r[k]||'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
document.addEventListener('change',async e=>{
  const p=panel;if(!agentPane.contains(e.target)||!validPanel(p))return;
  const el=e.target;
  try{
    if(el.matches('[data-proposal]')){
      for(const input of agentPane.querySelectorAll('[data-col]'))if(input.dataset.col===el.dataset.proposal)input.disabled=!el.checked;
    }else if(el.matches('[data-map]')){p.mapping[el.dataset.map]=el.value;outputPreview()}
    else if(el.matches('[data-fallback]')){p.fallbacks[el.dataset.fallback]=el.value;outputPreview()}
    else if(el.matches('.target'))previousValues(el.closest('.candidate'));
    else if(el.id==='template-sheet')agentPane.querySelector('#template-row').value=p.file.sheets[Number(el.value)].rows.find(r=>r.cells.some(Boolean))?.number||1;
  }catch(err){if(validPanel(p))message(err.message)}
});
async function perform(action,id){
  if(action==='member-chat'){openGraphAssistant(true);return}
  if(action==='dismiss'){dialog.close();return}
  if(action==='fields'){startMemberDialog();showFields();return}
  if(action==='profile'){showProfile(id);return}
  if(action==='import'){if(!resumeAgentPane('import'))showImport();return}
  if(action==='export'){if(!resumeAgentPane('export'))showExport();return}
  if(action.startsWith('field-')){
    const p=memberDialogState;
    if(!validMemberDialog(p))throw Error('团队资料已变更，请重新打开栏目管理。');
    if(action==='field-edit'||action==='field-delete'){editField(id,action==='field-delete');return}
    if(action==='field-remove'){
      model.memberFields=model.memberFields.filter(f=>f.id!==p.field);for(const m of model.people)delete m.info[p.field];finishMemberEdit('栏目已删除');return;
    }
    if(action==='field-add'||action==='field-save'){
      const name=dialog.querySelector('#column-name').value.trim();
      checkColumnName(name,action==='field-save'?p.field:null);
      if(action==='field-add')appendMemberColumn(name);
      else model.memberFields.find(f=>f.id===p.field).name=name;
      finishMemberEdit('团队栏目已保存');
    }
    return;
  }
  const p=panel;if(!sameAgentTeam(p)||p.busy)return;
  if(!validPanel(p)){
    if(action==='apply'){
      showImport(p.request);message('团队资料已更新，请按最新资料重新整理。');return;
    }
    if(p.type==='export'&&action!=='mapping'){
      const instructions=agentPane.querySelector('#export-instructions')?.value||p.instructions||p.initialInstructions;
      showExport({file:p.templateFile,ids:p.ids,instructions});
      message('团队资料已更新，请核对成员后重新预览。');return;
    }
    p.scope=identity();
  }
  if(action==='task-link'){dismissAgentPane();openProjectTask(id);return}
  if(action==='refine-import'){
    const text=agentPane.querySelector('#import-followup').value.trim();if(!text)throw Error('请先填写补充要求。');
    showImport({...p.request,instructions:p.request.instructions+'\n补充：'+text});await perform('extract');return;
  }
  if(action==='revise'){showImport(p.request);return}
  if(action==='apply'){applyRows();return}
  if(action==='mapping'){
    Object.assign(p,exportSelection());p.fallbacks=p.headers.map(()=>'');p.overrides=p.headers.map(()=>[]);p.instructions='';p.mapping=p.headers.map(header=>memberColumns().find(f=>f.name===header.trim())?.id||'');drawMapping();return;
  }
  p.busy=true;
  try{
    if(action==='extract'){
      p.request={text:agentPane.querySelector('#material').value,instructions:agentPane.querySelector('#instructions').value,allowNewFields:agentPane.querySelector('#allow-new').checked};
      if(p.attachments?.items.length){
        message('正在读取材料…');
        const data=await readMaterials([...p.attachments.items]);if(!validPanel(p))return;
        const recognized=data.images.length||data.files.length?await api('transcribe',{...p.scope,images:data.images,files:data.files}):'';
        if(!validPanel(p))return;
        p.request.text=[p.request.text,...data.docs.map(d=>d.file+'\n'+d.text),recognized].filter(Boolean).join('\n');
        agentPane.querySelector('#material').value=p.request.text;p.attachments.clear();
      }
      message('正在生成整理方案…');const plan=await api('extract',{...p.scope,...p.request});
      if(validPanel(p))importPreview(plan);
    }
    const entered=agentPane.querySelector('#export-instructions')?.value;
    if(action==='smart-map'||(action==='write'&&entered!==p.instructions)){
      message('正在按要求匹配模板…');
      const rules=await api('map',{...p.scope,headers:p.headers,instructions:entered});
      if(!validPanel(p))return;
      const names=p.ids.map(id=>model.people.find(m=>m.id===id).name);
      const overrides=rules.map(rule=>(rule.overrides||[]).filter(o=>{
        if(names.filter(n=>n===o.name).length>1)throw Error('所选成员中有同名的「'+o.name+'」，请调整选择后再应用点名规则。');
        return names.includes(o.name);
      }));
      p.instructions=entered;p.mapping=rules.map(r=>r.field);p.fallbacks=rules.map(r=>r.fallback);p.overrides=overrides;
      drawMapping();message('已按要求生成填写预览，请核对后另存。');return;
    }
    if(action==='write'){
      const result=p.file.ext==='png'?await ImageForms.save(p.file,exportKeys(),records()):
        {ext:p.file.ext,bytes:MemberFiles.writeTable(p.file,p.sheet,p.row,p.headers,exportKeys(),records())};
      if(!validPanel(p))return;
      const saved=await api('export',{...p.scope,...result});if(saved&&validPanel(p)){dismissAgentPane();notify('填写结果已保存')}
    }
  }finally{
    p.busy=false;
    if(sameAgentTeam(p)&&!validPanel(p))message('处理期间团队资料已更新，请核对后重新操作。');
  }
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-member]');if(!b)return;
  const before=panel,inEditor=dialog.contains(b),inDock=agentPane.contains(b);
  try{await perform(b.dataset.member,b.dataset.key)}
  catch(err){
    const status=inEditor&&dialog.querySelector('#column-status');
    if(status)status.textContent=err.message;
    else if(inDock&&sameAgentTeam(before))message(err.message);
    else if(!inDock)notify(err.message);
  }
});
