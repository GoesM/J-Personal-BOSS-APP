'use strict';
let session={teams:[],dir:null,active:null}, management=null, teamQuery='', draftDirty=false;
const identity=()=>({token:session.token,active:session.active,revision:session.revision});
const teamName=()=>session.teams.find(t=>t.id===session.active)?.name||'';
function discardDraft(){
  if(!SkillInspector.canLeave())return false;
  if(teamSyncApplying()){notify('请等待团队同步完成');return false}
  if(draftDirty && dialog.open && dialog.querySelector('form[data-card]') && !window.confirm('离开将放弃卡片中尚未保存的编辑，继续吗？'))return false;
  draftDirty=false;return true;
}
dialog.addEventListener('close',()=>{if(!dialog.open)draftDirty=false});
document.addEventListener('input',e=>{
  if(e.target.closest('form[data-card]'))draftDirty=true;
  if(e.target.id==='team-search'){
    teamQuery=e.target.value;
    document.getElementById('team-list').innerHTML=teamList();
  }
});
function applyState(s,preferred){
  resetTeamSync();
  if(preferred==='team-sync'){mediaThumbCache.clear();archiveMediaScope=''}
  if(dialog.open)dialog.close();
  if(s.active!==session.active||s.token!==session.token){
    SkillInspector.reset();
    dismissAgentPane();assistantSessions.clear();
  }
  resetMemberAvatars();
  archiveTab='home';recordQuery='';recordFolder=null;
  usageTicket++;usageData=null;usageError='';
  treeFolder=null;projectFolder=null;workPerson='';session=s;model=s.model;
  resetTaskCanvas();
  view=s.active?(preferred??'team-archive'):'teams';
  resetSkillCanvas();teamQuery='';popup=null;management=null;draftDirty=false;
  render();
}
function fail(text){window.alert(text)}
function refreshWorkspaceAfterAgentWrite(){
  // Preserve unsaved fields on the left while an assistant finishes on the right.
  if(board.querySelector('#profile-form,.api-page,.member-grid :focus')){
    panel?.onWorkspaceChange?.();
    return;
  }
  render();
}
function save(avatarChange,documentUploads){
  const args={...identity(),model};
  if(documentUploads)args.documentUploads=documentUploads;
  if(avatarChange)args.avatarChange=avatarChange;
  const r=window.leader.update('save',args);
  if(!r.ok){
    const disk=window.leader.state();
    if(disk.ok)applyState(disk.value,SkillReader.isDirty()&&disk.value.active===session.active&&disk.value.token===session.token?'skills':undefined);
    else applyState({dir:null,teams:[],active:null,model:null,error:disk.error});
    fail('保存失败。'+r.error);
    throw Error(r.error);
  }
  session.revision=r.value.revision;
  if(r.value.documentWarning)notify(r.value.documentWarning);
  if(avatarChange){
    const person=model.people.find(p=>p.id===avatarChange.id);
    if(r.value.avatarVersion)person.avatarVersion=r.value.avatarVersion;
    else delete person.avatarVersion;
    forgetMemberAvatar(person.id);
  }
  panel?.onWorkspaceChange?.();
}
function mutate(op,extra,preferred){
  const r=window.leader.update(op,{...identity(),...extra});
  if(!r.ok){fail(r.error);return}
  applyState(r.value,preferred);
}
async function chooseDirectory(){
  if(!discardDraft())return;
  const r=await window.leader.directory();
  if(!r.ok){fail('无法打开该目录。'+r.error);return}
  if(r.value) applyState(r.value);
}
function teamList(){
  const rows=session.teams.filter(t=>t.name.toLocaleLowerCase().includes(teamQuery.toLocaleLowerCase()));
  return rows.map(t=>'<div class="team-row"><b>'+h(t.name)+'</b>'+(t.id===session.active?
    '<div class="tools"><span class="active-tag">当前团队</span>'+button('team-sync','远程同步')+button('team-rename','改名')+button('team-delete','删除','','danger')+'</div>':
    button('team-select','进入团队',t.id))+'</div>').join('')||'<p class="empty">没有匹配的团队。</p>';
}
function manager(){
  return '<div class="bar"><strong>团队列表 · '+session.teams.length+'</strong>'+button('team-create','＋ 新建团队','','primary')+'</div><div class="manage"><input id="team-search" type="search" placeholder="搜索团队名称" aria-label="搜索团队名称" value="'+h(teamQuery)+'"><div id="team-list">'+teamList()+'</div></div>';
}
function renderWorkspace(){
  if(view!=='team-sync')resetTeamSync();
  if(!session.dir){
    board.innerHTML='<main class="startup">'+pageHeading('J人-团队APP','本地团队工作区',helpEntry()+appUpdateButton())+
      '<section><h2>选择数据目录</h2><p>选择一个本地文件夹，存放团队、项目和成员档案。选择已有的数据目录即可继续工作。</p>'+
      (session.error?'<p class="danger">'+h(session.error)+'</p>':'')+button('choose-dir','选择数据目录','','primary')+button('appearance','选择应用图标')+'</section></main>';return;
  }
  const s=current(), people=view==='people',teams=view==='teams',usage=view==='usage',canvas=view==='canvas'||view==='task-canvas',skills=view==='skills';
  const nav=session.active?teamSwitcher()+
    '<nav class="module-nav" aria-label="团队工作区"><section class="nav-group dir-section"><h2>'+navButton('archive-tab','团队档案馆','archive','home',view==='team-archive')+'</h2></section>'+
    '<section class="nav-group"><h2>'+uiIcon('people')+'团队成员</h2><div class="nav-children">'+
    navButton('people','成员信息管理','people','',people||view==='member-profile')+navButton('work','成员工作台','work','',view==='work')+'</div></section>'+
    '<hr class="nav-divider">'+directorySidebar('skill')+'<hr class="nav-divider">'+directorySidebar('project')+
    '<hr class="nav-divider"><section class="nav-group"><h2>'+uiIcon('sparkle')+'智能体</h2><div class="nav-children">'+navButton('agent-settings','API 设置','teams','',view==='agent-settings')+navButton('usage','智能体用量','activity','',usage)+'</div></section></nav>':'';
  const sidebar='<aside class="side"><div class="app-brand-line"><button type="button" class="brand persona-brand" data-act="appearance" title="选择应用图标"><img src="team-icons/'+personas.selected+'.png" alt="">J人-团队APP</button>'+appUpdateButton()+'</div>'+nav+
    '<div class="side-bottom"><div class="side-resources">'+(session.active?navButton('team-sync','远程同步','sync','',view==='team-sync'):'')+helpEntry()+'</div>'+
    navButton('manage-teams','团队管理','teams','',teams)+navButton('directory-info','数据目录','folder')+'</div></aside><div class="side-grip" role="separator" aria-label="调整侧栏宽度" title="拖动调整宽度，双击或按 Home 恢复默认" aria-orientation="vertical" tabindex="0"></div>';
  if(view==='team-sync'){
    board.innerHTML='<div class="shell">'+sidebar+'<main class="workspace team-sync-workspace">'+teamSyncPage()+'</main></div>';return;
  }
  if(view==='team-archive'){
    board.innerHTML='<div class="shell">'+sidebar+'<main class="workspace ar-workspace">'+archiveShell()+'</main></div>';return;
  }
  if(view==='agent-settings'){
    board.innerHTML='<div class="shell">'+sidebar+'<main class="workspace">'+pageHeading('API 设置','团队档案、成员、项目与技能树智能体共用本机配置')+'<div class="api-page" aria-live="polite">正在读取配置…</div></main></div>';
    const host=board.querySelector('.api-page');
    void settings(host).catch(err=>{if(host.isConnected)host.textContent=err.message});return;
  }
  if(view==='member-profile'){
    const person=model.people.find(m=>m.id===profileId);
    if(person){renderMemberProfile(sidebar,person);return}
    view='people';renderWorkspace();return;
  }
  if(view.startsWith('atlas-')||view==='project-board'){
    board.innerHTML='<div class="shell canvas-shell">'+sidebar+'<main class="canvas-workspace">'+(view==='project-board'?projectDirectoryCanvas():atlasView())+'</main></div>';
    if(view==='project-board')layoutProjectDirectory();else restoreAtlasScroll();return;
  }
  if(canvas&&s){
    board.innerHTML='<div class="shell canvas-shell">'+sidebar+'<main class="canvas-workspace">'+taskCanvasView()+'</main></div>';return;
  }
  if(skills){
    board.innerHTML='<div class="shell canvas-shell">'+sidebar+'<main class="canvas-workspace" aria-label="团队技能树">'+skillTreeView()+'</main></div>';
    return;
  }
  const work=view==='work',archives=view==='archives';
  const title=work?'成员工作台':archives?'归档历史':teams?'团队管理':people?'成员信息管理':usage?'智能体用量':s?.name||'项目';
  const subtitle=work||archives?teamName():teams?session.teams.length+' 个团队':people?model.people.length+' 位成员　·　'+model.memberFields.length+' 个自定义栏目':
    usage?'当前团队的模型调用与费用记录':'新建任务链或添加成员档案';
  const actions='';
  const heading=pageHeading(title,subtitle,actions);
  board.innerHTML='<div class="shell">'+sidebar+'<main class="workspace">'+heading+'<section class="'+(work?'work-shell':'sheet')+'">'+
    (work?memberOverview():archives?archiveHistory():teams?manager():people?directory():usage?usageView():'<div class="start-project">'+uiIcon('project')+'<h2>开始第一条任务链</h2><p>在任务链中添加任务卡，用连线表示任务的先后依赖。</p>'+button('space-new','新建任务链','','primary')+'</div>')+'</section></main></div>';
}
const managementLabels={
  'team-create':'新建团队','team-rename':'修改团队名称','team-delete':'删除团队',
  'person-new':'添加成员','person-edit':'编辑成员','person-remove':'删除成员',
  'space-new':'新建任务链','space-edit':'编辑项目','space-remove':'删除项目',
  'directory-info':'本地数据目录'
};
function memberProfileFields(p){
  return portraitEditor(p)+field('姓名','<input name="name" required maxlength="80" value="'+h(p?.name)+'">')+field('性别（必填）','<select name="gender" required>'+options([['','请选择'],...genderChoices.map(g=>[g,g])],p?.gender||'')+'</select>')+
      field('在队状态','<select name="status">'+options(statusChoices.map(v=>[v,v]),p?.status||'在队')+'</select>')+
      model.memberFields.map(f=>field(h(f.name),'<input name="'+h(f.id)+'" value="'+h(p?.info?.[f.id])+'">')).join('')+field('职责 / 备注','<textarea name="note" rows="3">'+h(p?.note)+'</textarea>');
}
function manageDialog(act,id){
  if(view!=='member-profile')closePortraitEditor();
  management={act,id};
  const p=model?.people.find(x=>x.id===id),s=model?.spaces.find(x=>x.id===id);
  const input=(label,value='')=>field(label,'<input name="name" required maxlength="80" value="'+h(value)+'" autofocus>');
  let body='',extra='';
  if(act==='directory-info'){
    body='<p class="location">'+h(session.dir)+'</p><p>此目录中的 J-Team-Leader.sqlite 包含全部团队。切换目录会打开另一份数据库。迁移时请先退出程序，复制整个数据目录，再选择副本。</p>';
    extra=button('choose-dir','选择其他目录','','primary');
    if(window.leader.mobile){
      body='<p>数据保存在本机应用专用目录，卸载前请导出备份。备份包含全部团队和原件，凭据仅保存在当前设备。导入时会创建独立副本。</p>';
      extra=button('android-backup','导出备份')+button('choose-dir','管理数据目录','','primary');
    }
  }else if(act==='team-delete'){
    body='<p>将删除「'+h(teamName())+'」及其所有成员、项目、技能和卡片。其他团队的数据保留。</p>'+input('输入完整团队名称确认');
  }else if(act==='space-remove'){
    body='<p>删除「'+h(s.name)+'」会一并移除其中的子项目、任务链、卡片和连线。</p>'+input('输入完整名称确认');
  }else if(act==='person-remove'){
    body='<p>删除「'+h(p.name)+'」后，将从该成员参与的任务中移除其分工。</p>'+input('输入姓名确认');
  }else if(act.startsWith('team-'))body=input('团队名称',act==='team-rename'?teamName():'');
  else if(act.startsWith('space-')){
    body=input('名称',s?.name)+field((s?projectKind(s):'任务链')+'截止日（选填）','<input type="date" name="due" value="'+h(s?.due)+'">');
    if(s)extra=button('space-remove','删除',s.id,'danger');
  }else{
    body=memberProfileFields(p);
    if(p)extra=button('person-remove','删除',p.id,'danger');
  }
  dialog.innerHTML='<form id="workspace-form"><h2>'+h(s&&['space-edit','space-remove'].includes(act)?(act==='space-edit'?'编辑':'删除')+projectKind(s):managementLabels[act])+'</h2>'+body+
    '<footer>'+extra+button('cancel',act==='directory-info'?'关闭':'取消')+(act==='directory-info'?'':'<button class="primary">确定</button>')+'</footer></form>';
  if(!dialog.open)dialog.showModal();
  if(act==='person-new'||act==='person-edit')startPortraitEditor(dialog.querySelector('form'),p);
}
function submitWorkspace(values){
  const {act,id}=management,name=String(values.get('name')||'').trim();
  let avatarChange;
  if(!name){fail('请输入名称。');return}
  if(act==='team-create'||act==='team-rename'||act==='team-delete'){
    mutate({'team-create':'create','team-rename':'rename','team-delete':'delete'}[act],{name},act==='team-create'?undefined:'teams');return;
  }
  if(act==='person-new'||act==='person-edit'){
    if(portraitDraft?.loading)return;
    const gender=values.get('gender');
    if(!genderChoices.includes(gender)){fail('请选择性别。');return}
    const info=Object.fromEntries(model.memberFields.map(f=>[f.id,values.get(f.id).trim()]).filter(([,v])=>v));
    const data={name,gender,info,status:values.get('status'),note:values.get('note')};
    const memberId=act==='person-new'?uid():id;
    avatarChange=portraitChange(memberId);
    if(act==='person-new')model.people.push({id:memberId,skills:[],...data});
    else Object.assign(model.people.find(p=>p.id===id),data);
  }
  if(act==='person-remove'){
    if(model.people.find(p=>p.id===id).name!==name){fail('姓名不匹配。');return}
    model.people=model.people.filter(p=>p.id!==id);
    for(const row of model.archive?.entries||[])if(row.members)row.members=row.members.filter(member=>member!==id);
    for(const c of model.cards)c.owners=c.owners.filter(owner=>owner!==id);
  }
  if(act==='space-new'){
    const s=makeProjectSpace(name,null,true,values.get('due')||'');enterProject(s.id);
  }
  if(act==='space-edit'){
    const s=model.spaces.find(s=>s.id===id);s.name=name;s.due=values.get('due')||'';
  }
  if(act==='space-remove'){
    if(model.spaces.find(s=>s.id===id).name!==name){fail('名称不匹配。');return}
    deleteProjectSpaces(new Set([id,...projectDirs.descendants(id).map(s=>s.id)]));
    spaceId=null;projectFolder=null;view='atlas-projects';
  }
  save(avatarChange);
  if(act==='person-remove'){forgetMemberAvatar(id);if(view==='member-profile')view='people'}
  dialog.close();management=null;render();
}
function handleWorkspaceClick(act,id){
  if(act==='team-sync'){if(view!==act&&discardDraft()){view=act;render()}return true}
  if(act==='archive-tab'){if(view==='team-archive'||discardDraft())openTeamArchive(id||'home');return true}
  if(act==='archive-assistant'){openArchiveAgent(archiveTab==='records'?recordFolder:null);return true}
  if(act==='person-edit'){showProfile(id);return true}
  if(['agent-settings','archives','work'].includes(act)){if(view!==act&&discardDraft()){view=act;render()}return true}
  if(act==='archive-project'||act==='archive-restore'){
    const project=model.spaces.find(item=>item.id===id);
    if(!project)return true;
    if(act==='archive-project')project.archivedAt=new Date().toISOString();
    else delete project.archivedAt;
    save();
    if(view==='archives'){openProjectEntry(id);return true}
    render();notify(act==='archive-project'?projectKind(project)+'已归档，可在「归档历史」中查看':projectKind(project)+'已移出归档');
    return true;
  }
  if(act==='appearance'){openAppearance();return true}
  if(act==='usage' || act==='usage-range'){
    if(!discardDraft())return true;
    view='usage';loadUsage(act==='usage-range'?id:usageRange);return true;
  }
  if(act==='usage-metric'){usageMetric=id;render();return true}
  if(act==='choose-dir'){chooseDirectory();return true}
  if(act==='manage-teams'){if(discardDraft()){view='teams';teamQuery='';render()}return true}
  if(act==='team-select'){if(discardDraft())mutate('select',{id});return true}
  if(Object.hasOwn(managementLabels,act)){if(discardDraft())manageDialog(act,id);return true}
  return false;
}
document.addEventListener('click',e=>{
  if(teamSyncApplying()&&e.target.closest('.side,#agent-dock,#agent-dock-reopen')){
    e.preventDefault();e.stopImmediatePropagation();notify('请等待团队同步完成');
  }
},true);
const initial=window.leader.state();
applyState(initial.ok?initial.value:{dir:null,teams:[],active:null,model:null,error:initial.error});

