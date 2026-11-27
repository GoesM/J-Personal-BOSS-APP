'use strict';
const genderChoices=['男','女','其他','不愿透露'];
const statusChoices=['在队','已离队'];
const memberColumns=()=>[{id:'name',name:'姓名'},{id:'gender',name:'性别'},{id:'status',name:'在队状态'},...model.memberFields,{id:'note',name:'备注'}];
const profileValue=(p,k)=>['name','gender','note','status'].includes(k)?p[k]||'':p.info[k]||'';
function memberBtn(action,label,id='',cls=''){
  return '<button type="button" data-member="'+action+'" data-key="'+h(id)+'" class="'+cls+'">'+label+'</button>';
}
function directory(){
  const columns=memberColumns();
  const head=columns.map(f=>'<th>'+h(f.name)+'</th>').join('');
  const rows=model.people.map(p=>'<tr>'+columns.map(f=>'<td>'+(f.id==='name'?memberAvatar(p):'')+(f.id==='status'?'<select class="member-state '+(p.status==='已离队'?'left':'')+'" data-person-status="'+h(p.id)+'" aria-label="'+h(p.name)+'的在队状态">'+options(statusChoices.map(v=>[v,v]),p.status)+'</select>':h(profileValue(p,f.id)||(f.id==='gender'?'待补充':'—')))+'</td>').join('')+
    '<td>'+memberBtn('profile','查看',p.id)+' '+button('person-edit','编辑',p.id)+'</td></tr>').join('');
  return '<div class="bar"><strong>成员档案 · '+model.people.length+'</strong><div class="tools">'+memberBtn('fields','团队栏目')+memberBtn('settings','API 设置')+button('person-new','＋ 添加成员','','primary')+'</div></div>'+
    '<div class="agent-bar"><div class="agent-symbol">'+uiIcon('sparkle')+'</div><div><strong>成员信息智能体</strong><p>整理成员材料，或用已有档案填写模板。</p></div><div class="tools">'+memberBtn('import','从材料整理')+memberBtn('export','按模板填表')+'</div></div>'+
    '<div class="member-scroll"><table class="members"><thead><tr>'+head+'<th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    (!rows?'<p class="manage">可以手动添加成员，或让成员信息智能体按要求整理材料。</p>':'');
}
let panel=null;
function startPanel(type){
  panel={type,scope:identity(),busy:false};
  return panel;
}
function validPanel(p){return panel===p&&dialog.open&&p.scope.token===session.token&&p.scope.active===session.active&&p.scope.revision===session.revision}
function pane(title,body,footer='',person=null){
  dialog.classList.add('member-panel');
  const heading='<h2>'+h(title)+'</h2>';
  dialog.innerHTML='<div class="member-pane"><header>'+(person?'<div class="member-profile-title">'+memberAvatar(person)+heading+'</div>':heading)+memberBtn('dismiss','关闭')+'</header>'+body+
    '<p id="agent-status" role="status"></p>'+(footer?'<footer>'+footer+'</footer>':'')+'</div>';
  if(!dialog.open)dialog.showModal();
}
dialog.addEventListener('close',()=>{if(!dialog.open){panel=null;dialog.classList.remove('member-panel');dialog.replaceChildren()}});
function message(text){const el=dialog.querySelector('#agent-status');if(el)el.textContent=text}
async function api(op,args){const r=await window.leader.agent(op,args);if(!r.ok)throw Error(r.error);return r.value}
function finish(text){save();dialog.close();panel=null;render();notify(text)}
function showFields(){
  pane('团队信息栏目','<p>这里创建的选填栏目适用于「'+h(teamName())+'」的所有成员。</p>'+
    '<div class="field-list">'+model.memberFields.map(f=>'<div>'+h(f.name)+'<span>'+memberBtn('field-edit','改名',f.id)+' '+memberBtn('field-delete','删除',f.id)+'</span></div>').join('')+'</div>'+
    field('新栏目名称','<input id="column-name" maxlength="80" placeholder="例如：手机号">'),memberBtn('field-add','添加栏目','','primary'));
}
function editField(id,remove){
  const f=model.memberFields.find(f=>f.id===id);panel.field=id;
  pane(remove?'删除团队栏目':'修改栏目名称',remove?'<p>删除「'+h(f.name)+'」将同时删除本团队成员在该栏中的值。</p>':
    field('名称','<input maxlength="80" id="column-name" value="'+h(f.name)+'">'),memberBtn(remove?'field-remove':'field-save',remove?'确认删除':'保存'));
}
function showProfile(id){
  const p=model.people.find(p=>p.id===id),tasks=model.cards.filter(c=>c.owners.includes(id));
  const skills=new SkillHierarchy(model);
  const mastered=[...skills.stats].filter(([,s])=>s.members.has(p.id)).map(([id])=>id);
  const exploring=[...skills.stats].filter(([,s])=>s.explorers.has(p.id)).map(([id])=>id);
  pane(p.name,'<dl class="profile-values">'+memberColumns().map(f=>'<dt>'+h(f.name)+'</dt><dd>'+h(profileValue(p,f.id)||(f.id==='gender'?'待补充':'—'))+'</dd>').join('')+'</dl><h3>已掌握技能</h3><p>'+ (mastered.map(id=>button('skill-profile',h(model.skills[id].name),id)).join(' ')||'尚未登记技能')+'</p><h3>负责探索的技能</h3><p>'+(exploring.map(id=>button('skill-profile',h(model.skills[id].name),id)).join(' ')||'尚未登记探索任务')+'</p><h3>负责的任务</h3>'+
    (tasks.map(c=>memberBtn('task-link',h(c.name+' · '+taskStatusText(c)),c.id)).join(' ')||'<p>暂无分工</p>'),'',p);
}
async function settings(){
  const p=startPanel('settings');pane('大模型 API 设置','正在读取本机配置…');
  const s=await api('settings');if(!validPanel(p))return;
  pane('大模型 API 设置','<p>支持 DeepSeek 及兼容 Chat Completions、JSON 输出的 HTTPS 服务。密钥使用当前 Windows 账户加密保存在本机。</p>'+
    field('API Base URL','<input id="api-base" value="'+h(s.base)+'">')+
    field('API Key','<input type="password" autocomplete="new-password" id="api-key" placeholder="'+(s.hasKey?'已设置，留空沿用':'输入密钥')+'">')+
    '<div class="api-model-row">'+field('模型','<select id="api-model"></select>')+'<button type="button" id="api-refresh">刷新列表</button></div>'+
    '<div id="api-manual" hidden>'+field('模型 ID','<input id="api-model-id" maxlength="160" placeholder="输入服务商提供的模型 ID">')+'</div><p class="model-hint" id="model-hint" role="status"></p>'+
    '<details class="rate-settings" '+(s.rates?'open':'')+'><summary>费用估算单价 · USD / 百万 Token</summary><p>留空时，DeepSeek 官方 Flash、V4 Pro 使用内置峰时参考价。其他服务可填写自己的报价。缓存单价留空时按普通输入计。</p><div class="rate-grid">'+
    [['input','普通输入'],['cached','缓存命中'],['output','输出']].map(([key,label])=>field(label,'<input type="number" min="0" step="any" id="rate-'+key+'" value="'+h(s.rates?.[key])+'">')).join('')+'</div></details>',
    (s.hasKey?memberBtn('forget','清除密钥'):'')+memberBtn('configure','保存')+memberBtn('connection','保存并测试','','primary'));
  setupModelPicker(p,s);
}
function setupModelPicker(p,s){
  p.saved=s;
  const base=dialog.querySelector('#api-base'),key=dialog.querySelector('#api-key');
  const select=dialog.querySelector('#api-model'),manual=dialog.querySelector('#api-manual'),custom=dialog.querySelector('#api-model-id');
  const refresh=dialog.querySelector('#api-refresh'),hint=dialog.querySelector('#model-hint');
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
      if(!validPanel(p)||revision!==ticket)return;
      const manualMode=!manual.hidden;
      const previous=select.value;
      const keep=previous&&(p.saved.hasKey||ids.includes(previous));
      const choice=keep?previous:(ids.length===1?ids[0]:'');
      draw(ids,choice,manualMode,true);
      hint.textContent='查到 '+ids.length+' 个模型。可用「保存并测试」验证模型能否返回 JSON。';
    }catch(err){
      if(validPanel(p)&&revision===ticket)hint.textContent=err.message+' 可刷新重试，或从下拉菜单选择手动填写。';
    }finally{if(validPanel(p)&&revision===ticket)refresh.disabled=false}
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
  if(s.hasKey)void discover();
}
async function configure(action){
  const p=panel;
  const control=dialog.querySelector(dialog.querySelector('#api-manual').hidden?'#api-model':'#api-model-id');
  const args={base:dialog.querySelector('#api-base').value.trim(),model:control.value.trim(),key:dialog.querySelector('#api-key').value.trim()};
  args.rates=Object.fromEntries(['input','cached','output'].map(key=>[key,dialog.querySelector('#rate-'+key).value]));
  const next=await api('configure',action==='forget'?{...p.saved,clear:true}:args);
  if(!validPanel(p))return;
  p.saved=next;
  dialog.querySelector('#api-key').value='';
  if(action==='connection'){message('正在连接模型服务…');await api('test',p.scope);if(validPanel(p))message('连接成功，模型返回了有效 JSON。')}
  else{dialog.close();notify(action==='forget'?'密钥已清除':'API 设置已保存')}
}
function showImport(previous){
  const p=startPanel('import');
  p.request=previous||{text:'',instructions:'',allowNewFields:true};
  pane('成员信息智能体 · 整理档案',field('读取本地材料（可选）','<input type="file" id="source-file" accept=".txt,.md,.csv,.tsv,.docx,.xlsx">')+
    field('成员材料','<textarea id="material" rows="6" maxlength="60000" placeholder="粘贴成员资料，或读取文件后核对。">'+h(p.request.text)+'</textarea>')+
    field('你的处理要求','<textarea id="instructions" rows="3" maxlength="8000" placeholder="例如：工号单独建栏，保留前导零。本批次默认加入研发组，材料注明其他组的按原文填。">'+h(p.request.instructions)+'</textarea>')+
    '<label><input id="allow-new" type="checkbox" '+(p.request.allowNewFields?'checked':'')+'> 允许智能体建议新增团队栏目</label>'+
    '<p>生成方案时，将提交这两栏内容和当前团队的栏目名称。</p>',memberBtn('extract','生成整理方案','','primary'));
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
    '<p>'+plan.rows.length+' 位候选成员。可修改字段、跳过成员或取消新增栏目。更新时空白项保留档案原值。</p>'+body,
    memberBtn('revise','调整材料与要求')+((plan.rows.length||proposals)?memberBtn('apply','确认写入当前团队','','primary'):''));
  dialog.querySelectorAll('.candidate').forEach(previousValues);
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
  const approved=new Set([...dialog.querySelectorAll('[data-proposal]:checked')].map(el=>el.dataset.proposal));
  const fields=[...model.memberFields,...panel.plan.newFields.filter(f=>approved.has(f.id)).map(({id,name})=>({id,name}))];
  const people=structuredClone(model.people),updated=new Set();let count=0;
  for(const row of dialog.querySelectorAll('.candidate')){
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
  model.memberFields=fields;model.people=people;finish('新增 '+approved.size+' 个栏目，写入 '+count+' 条成员记录');
}
function showExport(){
  if(!model.people.length)throw Error('请先为本团队添加成员。');
  startPanel('export');
  pane('按模板填写成员表',field('选择模板','<input type="file" id="template-file" accept=".xlsx,.docx,.csv,.tsv">')+
    '<p>支持每人一行的 Excel、Word 空白表格及 UTF-8 CSV / TSV 表头模板。可指定工作表或 Word 表格及表头行。</p><div id="template-options"></div>'+
    '<h3>选择成员</h3><div class="person-choices">'+model.people.map(p=>'<label><input type="checkbox" name="selected-person" value="'+h(p.id)+'"> '+h(p.name)+' · '+h(p.gender||'待补充')+(model.people.some(other=>other.id!==p.id&&other.name===p.name)?' · '+h(p.note||p.id.slice(0,6)):'')+'</label>').join('')+'</div>',
    memberBtn('mapping','匹配栏目并预览','','primary'));
}
function exportSelection(){
  const file=panel.file;if(!file)throw Error('请选择模板。');
  const sheet=Number(dialog.querySelector('#template-sheet')?.value||0),row=Number(dialog.querySelector('#template-row')?.value||1);
  const headers=file.sheets?file.sheets[sheet].rows.find(r=>r.number===row)?.cells:file.rows[0];
  if(!headers?.some(Boolean)||headers.length>120)throw Error('请选择含有效列名的表头行（最多 120 列）。');
  const ids=[...dialog.querySelectorAll('[name=selected-person]:checked')].map(el=>el.value);
  if(!ids.length)throw Error('请选择要填写的成员。');
  return {sheet,row,headers,ids};
}
function drawMapping(){
  const p=panel,cols=memberColumns();
  const fields=p.headers.map((header,i)=>'<div>'+field(h(header||'空标题'),'<select data-map="'+i+'">'+options([['','无来源栏目'],...cols.map(c=>[c.id,c.name])],p.mapping[i])+'</select>')+
    field('缺值时填写','<input data-fallback="'+i+'" value="'+h(p.fallbacks[i])+'">')+(p.overrides[i].length?'<p>点名例外 · '+p.overrides[i].map(o=>h(o.name)+' → '+h(o.value)+(o.mode==='ifEmpty'?'（仅空值）':'')).join(' / ')+'</p>':'')+'</div>').join('');
  pane('核对模板栏目',field('填表要求','<textarea id="export-instructions" maxlength="8000" rows="2" placeholder="例如：单位统一填第一研究室；联系电话缺失时填待补充。">'+h(p.instructions)+'</textarea>')+
    '<div class="mappings">'+fields+'</div><p>智能匹配会发送表头、栏目名称和填表要求。无来源栏目的补充值用于整列，填写结果仅用于本次导出。</p><div class="member-scroll" id="output-preview"></div>',
    memberBtn('smart-map','按要求智能匹配')+memberBtn('write','另存填写结果','','primary'));
  outputPreview();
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
  dialog.querySelector('#output-preview').innerHTML='<table class="members"><thead><tr>'+panel.headers.map(x=>'<th>'+h(x)+'</th>').join('')+'</tr></thead><tbody>'+records().map(r=>'<tr>'+exportKeys().map(k=>'<td>'+h(r[k]||'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
document.addEventListener('change',async e=>{
  if(e.target.matches('[data-person-status]')){
    const p=model.people.find(person=>person.id===e.target.dataset.personStatus);
    if(p&&statusChoices.includes(e.target.value)){p.status=e.target.value;save();render();notify('在队状态已更新')}
    return;
  }
  const p=panel;if(!p||!validPanel(p))return;
  const el=e.target;
  try{
    if(el.id==='source-file'||el.id==='template-file'){
      const file=el.files[0];if(!file)return;
      if(el.id==='template-file'){p.file=null;dialog.querySelector('#template-options').replaceChildren()}
      const parsed=await MemberFiles.read(file);if(!validPanel(p)||el.files[0]!==file)return;
      if(el.id==='source-file'){dialog.querySelector('#material').value=parsed.text;message('已读取 '+parsed.text.length+' 字。')}
      else{
        if(!['csv','tsv','xlsx','docx'].includes(parsed.ext))throw Error('请选择 CSV、TSV、DOCX 或 XLSX 模板。');
        if(parsed.sheets&&!parsed.sheets.length)throw Error('文档中没有表格。');
        p.file=parsed;
        if(parsed.sheets)dialog.querySelector('#template-options').innerHTML=field(parsed.ext==='docx'?'Word 表格':'工作表','<select id="template-sheet">'+options(parsed.sheets.map((s,i)=>[String(i),s.name]),'0')+'</select>')+
          field('表头行号','<input id="template-row" type="number" min="1" value="'+(parsed.sheets[0].rows.find(r=>r.cells.some(Boolean))?.number||1)+'">');message('');
      }
    }else if(el.matches('[data-proposal]')){
      for(const input of dialog.querySelectorAll('[data-col]'))if(input.dataset.col===el.dataset.proposal)input.disabled=!el.checked;
    }else if(el.matches('[data-map]')){p.mapping[el.dataset.map]=el.value;outputPreview()}
    else if(el.matches('[data-fallback]')){p.fallbacks[el.dataset.fallback]=el.value;outputPreview()}
    else if(el.matches('.target'))previousValues(el.closest('.candidate'));
    else if(el.id==='template-sheet')dialog.querySelector('#template-row').value=p.file.sheets[Number(el.value)].rows.find(r=>r.cells.some(Boolean))?.number||1;
  }catch(err){if(validPanel(p))message(err.message)}
});
async function perform(action,id){
  if(action==='dismiss'){dialog.close();panel=null;return}
  if(action==='fields'){startPanel(action);showFields();return}
  if(action==='profile'){startPanel(action);showProfile(id);return}
  if(action==='settings'){await settings();return}
  if(action==='import'){showImport();return}
  if(action==='export'){showExport();return}
  const p=panel;if(!p||!validPanel(p)||p.busy)return;
  if(action==='task-link'){dialog.close();panel=null;openProjectTask(id);return}
  if(action==='field-edit'||action==='field-delete'){editField(id,action==='field-delete');return}
  if(action==='field-remove'){
    model.memberFields=model.memberFields.filter(f=>f.id!==p.field);for(const m of model.people)delete m.info[p.field];finish('栏目已删除');return;
  }
  if(action==='field-add'||action==='field-save'){
    const name=dialog.querySelector('#column-name').value.trim();
    if(!name||name.length>80||[...memberColumns().filter(f=>action==='field-add'||f.id!==p.field).map(f=>f.name),'技能树'].some(v=>v.toLowerCase()===name.toLowerCase()))throw Error('请输入未使用的栏目名称。');
    if(action==='field-add')model.memberFields.push({id:'f-'+uid(),name});
    else model.memberFields.find(f=>f.id===p.field).name=name;
    finish('团队栏目已保存');return;
  }
  if(action==='revise'){showImport(p.request);return}
  if(action==='apply'){applyRows();return}
  if(action==='mapping'){
    Object.assign(p,exportSelection());p.fallbacks=p.headers.map(()=>'');p.overrides=p.headers.map(()=>[]);p.instructions='';p.mapping=p.headers.map(header=>memberColumns().find(f=>f.name===header.trim())?.id||'');drawMapping();return;
  }
  p.busy=true;
  try{
    if(['configure','connection','forget'].includes(action)){await configure(action);return}
    if(action==='extract'){
      p.request={text:dialog.querySelector('#material').value,instructions:dialog.querySelector('#instructions').value,allowNewFields:dialog.querySelector('#allow-new').checked};
      message('正在生成整理方案…');const plan=await api('extract',{...p.scope,...p.request});
      if(validPanel(p))importPreview(plan);
    }
    const entered=dialog.querySelector('#export-instructions')?.value;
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
      const bytes=MemberFiles.writeTable(p.file,p.sheet,p.row,p.headers,exportKeys(),records());
      const saved=await api('export',{...p.scope,ext:p.file.ext,bytes});if(saved&&validPanel(p)){dialog.close();notify('填写结果已保存')}
    }
  }finally{p.busy=false}
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-member]');if(!b)return;
  const before=panel;
  try{await perform(b.dataset.member,b.dataset.key)}
  catch(err){if(dialog.open&&(!before||before===panel))message(err.message);else if(!before)notify(err.message)}
});
