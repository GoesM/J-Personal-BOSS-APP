'use strict';

// Keep the review scoped to the team and the exact local revision that was pulled.
const teamSyncPanel=(()=>{
  let active=null;
  const iconPaths={
    sync:'M20 11a8 8 0 0 0-14-4L3 10m0-6v6h6m-5 3a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
    local:'M3 4h18v13H3z M8 21h8 M12 17v4',
    remote:'M6 18h12a4 4 0 0 0 .6-8A7 7 0 0 0 5 9a4.6 4.6 0 0 0 1 9Z',
    network:'M3 12h18 M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M12 3c-5 5-5 13 0 18 5-5 5-13 0-18Z',
    branch:'M6 3v13 M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z M17 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z M6 16c1-7 11 0 11-8',
    lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 15v2',
    search:'M18 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0 M16 15l5 6',
    alert:'M12 3L2 20h20z M12 9v4m0 3v.1',
    edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1z M14 6l4 4',
    back:'m15 6-6 6 6 6'
  };
  const icon=name=>iconPaths[name]?'<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+iconPaths[name]+'"/></svg>':uiIcon(name);
  const btn=(action,body,cls='',attrs='')=>'<button type="button" data-sync="'+action+'" class="'+cls+'" '+attrs+'>'+body+'</button>';
  const labels={local:'本地',remote:'远端',both:'双方',conflict:'冲突',merge:'逐项合并'};
  const proxyModes={system:'跟随系统',direct:'直接连接',manual:'手动代理'};
  const types={edit:'修改',add:'新增',delete:'删除'};
  const matches=s=>s===active&&s.scope.token===session.token&&s.scope.active===session.active;
  const live=s=>matches(s)&&s.host?.isConnected;
  const query=(s,sel)=>s.host.querySelector(sel);
  async function request(s,op,payload={}){
    const r=await window.leader.teamSync(op,{...s.scope,...payload});
    if(!r.ok)throw new Error(r.error||'操作失败，请重试。');
    return r.value;
  }
  function reset(){
    const prev=active;
    active=null;
    stopProgress(prev);
    if(prev&&(prev.testTicket||prev.plan||prev.busy==='pull')&&prev.busy!=='apply'){
      void request(prev,'cancel',{planId:prev.plan?.planId}).catch(()=>{});
    }
  }
  function page(){
    if(!active||!matches(active)||active.scope.revision!==session.revision){
      reset();
      active={scope:identity(),config:null,plan:null,error:'',busy:'',edit:false};
    }
    const s=active;
    queueMicrotask(()=>{
      const host=document.getElementById('team-sync');
      if(!host||!matches(s)||s.host===host)return;
      s.host=host;
      host.addEventListener('click',e=>{
        const target=e.target.closest('button[data-sync]');
        if(target&&target.type!=='submit'&&!target.disabled)action(s,target);
      });
      host.addEventListener('submit',e=>{
        e.preventDefault();e.stopPropagation();
        if(e.target.id==='sync-config'&&!s.busy)void saveConfig(s,e.target);
      });
      host.addEventListener('input',e=>{
        if(e.target.id==='sync-search'){
          s.search=e.target.value;refreshReview(s);
        }else if(e.target.id==='sync-consent'){
          s.consent=e.target.checked;
          query(s,'[data-sync=apply]').disabled=!canApply(s);
        }else if(e.target.form?.id==='sync-config')editConfig(s,e.target.form);
      });
      host.addEventListener('change',e=>{
        if(e.target.matches('#sync-config select'))editConfig(s,e.target.form);
      });
      if(!s.config&&!s.busy)void load(s);
      else paint(s);
    });
    return '<div id="team-sync">'+pageHeading('远程同步',teamName(),'<div class="ts-steps"></div>')+
      '<div class="ts-body" role="region" aria-label="当前团队远程同步"></div></div>';
  }
  function steps(s){
    const stopped=s.config?.pending&&!s.busy&&!s.plan&&!s.edit;
    const at=stopped||s.busy==='apply'?2:s.plan?1:s.result&&!s.config?.pending?3:0;
    return ['拉取远端','审阅改动','推送'].map((title,i)=>
      '<span class="'+(i<at?'done':i===at?stopped?'stopped':'now':'')+'"'+(i===at?' aria-current="step"':'')+'><b>'+
      (i<at?icon('check'):stopped&&i===2?'!':i+1)+'</b>'+title+'</span>').join('<i></i>');
  }
  function notice(message,level='warn',actions=''){
    if(!message)return '';
    return '<div class="ts-notice '+level+'" role="'+(level==='error'?'alert':'status')+'">'+
      icon(level==='success'?'check':'alert')+'<p>'+h(message)+'</p>'+actions+'</div>';
  }
  function paint(s){
    if(!live(s))return;
    query(s,'.ts-steps').innerHTML=steps(s);
    const body=query(s,'.ts-body');
    body.classList.toggle('ts-reviewing',!!s.plan&&!s.busy);
    if(s.busy==='apply'){
      body.innerHTML='<div class="ts-center"><section class="ts-transfer">'+
        '<div class="ts-transfer-title"><i class="ts-spinner"></i><h2 role="status"></h2></div>'+
        '<progress max="100" aria-label="当前步骤进度"></progress>'+
        '<div class="ts-transfer-detail"><strong></strong><time role="timer"></time></div>'+
        '<p>合并已开始，完成前请保持应用开启。</p></section></div>';
      renderProgress(s);
    }else if(s.busy==='get'||s.busy==='pull'||s.busy==='cancel'){
      const text={get:'读取本机配置',pull:'正在拉取并比对团队数据',cancel:'正在取消同步'};
      body.innerHTML='<div class="ts-center" role="status"><div class="ts-spinner"></div><h2>'+text[s.busy]+'…</h2>'+
        (s.busy==='pull'?'<p>拉取期间不会改动本地数据。</p>'+btn('cancel','取消同步'):'')+'</div>';
    }else if(!s.config){
      body.innerHTML=notice(s.error,'error',btn('reload','重试'));
    }else if(!s.config.bound||s.edit){
      body.innerHTML=configForm(s);
      updateAuth(query(s,'form'),s.config);
    }else if(s.plan){
      body.innerHTML=review(s);
      refreshReview(s);
    }else{
      body.innerHTML=home(s);
    }
  }
  async function load(s){
    s.busy='get';paint(s);
    try{s.config=await request(s,'get');s.error=''}
    catch(err){s.error=err.message}
    s.busy='';paint(s);
  }

  // A stored credential is never read back into the renderer.
  function configForm(s){
    const c=s.config;
    return '<div class="ts-setup"><form id="sync-config" autocomplete="off"><div class="ts-heading">'+
      '<h2>'+icon('branch')+(c.bound?'编辑仓库':'绑定 Git 仓库')+'</h2>'+(c.bound?btn('unbind','解除绑定','danger'):'')+'</div>'+
      '<label>仓库地址<input name="url" required spellcheck="false" placeholder="https://git.example.org/team/archive.git" value="'+h(c.url)+'">'+
      '<small>'+(window.leader.mobile?'已内置 Git。请填写 HTTPS 克隆地址，令牌单独填写。':'请先在本机安装 Git。填写 HTTPS 克隆地址或本机裸仓库的绝对路径，请勿在地址中包含令牌。')+'</small></label>'+
      '<div class="ts-route"><label>同步分支<input name="branch" required spellcheck="false" value="'+h(c.branch||'boss-team')+'"></label>'+
      '<label>网络代理<select name="proxyMode">'+Object.entries(proxyModes).map(([key,label])=>
        '<option value="'+key+'"'+(c.proxyMode===key?' selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
      '<label>代理地址<input name="proxyUrl" required spellcheck="false" placeholder="http://127.0.0.1:7890" value="'+h(c.proxyUrl)+'">'+
      '<small>支持 HTTP、'+(window.leader.mobile?'':'HTTPS、')+'SOCKS5、SOCKS5H，也可直接填写主机名和端口。请勿包含账号或密码。</small></label></div>'+
      '<div class="ts-auth"><h3>'+icon('lock')+'仓库凭据</h3><label>用户名<input name="username" spellcheck="false" placeholder="Git 用户名" value="'+h(c.username)+'"></label>'+
      '<label>访问令牌（Token）<input name="accessToken" type="password" autocomplete="new-password" spellcheck="false"></label>'+
      (c.hasToken?'<label class="ts-checkbox"><input type="checkbox" name="clearToken">清除本机已保存的令牌</label>':'')+
      '<small class="ts-auth-note"></small></div>'+
      '<div class="ts-form-error">'+notice(s.error,'error')+'</div><div class="ts-test-result"></div>'+
      '<div class="ts-form-actions">'+btn('test',icon('network')+'测试连接','','title="检查仓库和分支，HTTPS 同时预检推送连接。不会保存或写入远端。"')+
      (c.bound?btn('close','取消'):'')+'<button class="primary" data-sync="save" type="submit">'+(c.bound?'保存修改':'保存绑定')+'</button></div></form>'+
      '<aside class="ts-guide"><h3>同步范围</h3><p>仅同步当前团队「'+h(teamName())+'」的成员、技能树、项目、任务链和团队档案，包括技能文档、照片、头像与档案附件原件。</p>'+
      '<p>其他团队、智能体密钥及仓库凭据留在本机。</p>'+
      '<h3>建议使用自己控制的私有仓库</h3><p>Git 历史会保留已提交的资料，即使后来删除，仓库读者仍可查看。请为每个团队使用独立分支，并确认访问权限。</p>'+
      '<h3>保存后如何同步？</h3><p>保存绑定后，点击「与远程仓库同步」。先拉取对比，逐项检查改动、处理冲突，确认后才会写入和推送。</p></aside></div>';
  }
  function updateAuth(form,c){
    const f=form.elements,url=f.url.value.trim();
    const path=/^(?:[a-z]:[\\/]|[\\/])/i.test(url);
    const keep=c.hasToken&&url===c.url&&f.username.value.trim()===c.username;
    form.querySelector('.ts-auth').hidden=path;
    f.proxyMode.disabled=path;
    f.proxyMode.closest('label').hidden=path;
    f.proxyUrl.disabled=path||f.proxyMode.value!=='manual';
    f.proxyUrl.closest('label').hidden=f.proxyUrl.disabled;
    if(f.clearToken){
      f.clearToken.closest('label').hidden=!keep;
      if(!keep)f.clearToken.checked=false;
    }
    f.username.disabled=path;
    f.accessToken.disabled=path||!!f.clearToken?.checked;
    f.accessToken.placeholder=keep?'已加密保存，留空沿用原令牌':'请输入有读写权限的令牌';
    form.querySelector('.ts-auth-note').textContent=c.hasToken&&!keep?
      '地址或用户名已变化，原令牌不会沿用。':'令牌由本机系统加密保存。请只授予该仓库的读写权限。';
  }
  function stopTesting(s){
    if(!s.testTicket)return;
    s.testTicket=null;
    void request(s,'cancel').catch(()=>{});
  }
  function editConfig(s,form){
    stopTesting(s);s.error='';
    form.querySelector('.ts-form-error').replaceChildren();
    form.querySelector('.ts-test-result').replaceChildren();
    form.querySelector('[data-sync=test]').disabled=false;
    updateAuth(form,s.config);
  }
  function configPayload(form){
    const f=form.elements;
    return {url:f.url.value.trim(),branch:f.branch.value.trim(),username:f.username.disabled?'':f.username.value.trim(),
      proxyMode:f.proxyMode.disabled?'direct':f.proxyMode.value,proxyUrl:f.proxyUrl.disabled?'':f.proxyUrl.value.trim(),
      accessToken:f.accessToken.disabled?'':f.accessToken.value.trim(),clearToken:!!f.clearToken?.checked};
  }
  async function testConnection(s,button){
    const form=button.form;
    editConfig(s,form);
    if(!form.reportValidity())return;
    const ticket=s.testTicket=Symbol();
    const status=form.querySelector('.ts-test-result');
    button.disabled=true;
    status.innerHTML='<div class="ts-testing" role="status"><i class="ts-spinner"></i>正在检查仓库连接与分支…</div>';
    let result;
    try{
      const {via,branchExists,pushCheck,pushError}=await request(s,'test',configPayload(form));
      const read=(via==='proxy'?'通过代理':'直接连接')+' · 仓库可读，'+(branchExists?'分支已存在。':'分支尚未创建。');
      if(pushCheck==='failed'){
        result=notice(read+'推送预检失败。'+(pushError||'请核对令牌的仓库写入权限。'),'warn');
      }else result=notice(read+(pushCheck==='ok'?'推送预检通过，未实际写入。':'未验证推送权限。'),'success');
    }catch(err){result=notice(err.message,'error')}
    if(!live(s)||s.testTicket!==ticket||!button.isConnected)return;
    s.testTicket=null;status.innerHTML=result;button.disabled=false;
  }
  async function saveConfig(s,form){
    editConfig(s,form);
    s.busy='save';form.inert=true;s.error='';
    try{
      s.config=await request(s,'save',configPayload(form));
      form.elements.accessToken.value='';s.edit=false;s.busy='';s.result=null;
      if(live(s)){paint(s);notify('已保存当前团队的仓库绑定')}
    }catch(err){
      s.busy='';s.error=err.message;form.inert=false;
      if(form.isConnected)form.querySelector('.ts-form-error').innerHTML=notice(s.error,'error');
    }
  }
  async function unbind(s,button){
    if(!window.confirm('解除「'+teamName()+'」的仓库绑定并清除本机凭据？本地团队数据与远端仓库都会保留。'))return;
    stopTesting(s);s.busy='unbind';button.form.inert=true;
    try{
      s.config=await request(s,'unbind');s.error='';s.edit=false;s.result=null;
      if(live(s))notify('已解除绑定');
    }catch(err){s.error=err.message}
    s.busy='';paint(s);
  }

  function syncTime(value){
    return value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('zh-CN',{hour12:false}):'';
  }
  function retryReason(s){
    return s.config.pushError||s.result?.warning||'上次推送失败或中断，未记录详细原因。';
  }
  function repoInfo(s){
    const c=s.config,p=s.plan;
    const label=c.pending?'推送未完成':p?.initial?'远端尚无团队数据':p?.joining?'首次接入':c.lastSync?'上次同步 '+syncTime(c.lastSync):'尚未同步';
    const route=/^https:/i.test(c.url)?'<span class="ts-network" title="'+h(c.proxyUrl||'网络代理')+'">'+icon('network')+h(proxyModes[c.proxyMode||'system'])+'</span>':'';
    return '<div class="ts-repo">'+icon('branch')+'<div class="ts-repo-id"><strong title="'+h(c.url)+'">'+h(c.url)+'</strong>'+
      '<span title="'+h(c.branch)+'">'+h(c.branch)+'</span>'+route+'</div>'+
      (c.pending?'<span class="ts-pending">'+icon('alert')+label+'</span>':'<small>'+h(label)+'</small>')+
      (p?btn('cancel','取消同步'):s.error?'':btn('edit',icon('edit')+'编辑绑定'))+'</div>';
  }
  function home(s){
    const c=s.config;
    const top=repoInfo(s)+notice(s.error,'error',btn('edit',icon('edit')+'编辑连接'))+notice(s.result?.documentWarning);
    const diagram='<div class="ts-link" aria-hidden="true"><i>'+icon('local')+'</i><b>'+icon(c.pending?'alert':'sync')+'</b><i>'+icon('remote')+'</i></div>';
    if(c.pending)return top+'<div class="ts-center ts-retry">'+diagram+'<h2>推送未完成</h2>'+
      '<p>数据已保存在本地。上次同步已停止，不会自动重试。</p>'+
      '<div class="ts-retry-cause" role="alert"><div><strong>上次推送</strong><time>'+h(syncTime(c.attemptedAt))+'</time></div>'+
      '<p>'+h(retryReason(s))+'</p></div>'+
      '<div class="ts-retry-actions">'+(/^https:/i.test(c.url)?btn('diagnose',icon('network')+'检查连接与权限'):'')+
      btn('pull',icon('sync')+'重新拉取并重试','primary')+'</div>'+
      '<small>将先拉取远端最新版本，待你审阅并确认后再推送。</small></div>';
    return top+'<div class="ts-center">'+diagram+'<h2>'+(s.result?'同步完成':'同步当前团队')+'</h2>'+
      '<p>'+(s.result?'团队数据已与远端同步。'+(s.result.head?'版本 '+h(s.result.head.slice(0,8)):''):
        '同步成员、技能、项目、技能文档和档案原件。拉取后可以先审阅，确认前不会写入本地或远端。')+'</p>'+
      btn('pull',icon('sync')+'与远程仓库同步','primary')+'</div>';
  }

  function review(s){
    const p=s.plan;
    return repoInfo(s)+'<div class="ts-banner"></div>'+
      (p.changes.length?'<div class="ts-split"><section class="ts-browser" aria-label="改动列表">'+
        '<div class="ts-search">'+icon('search')+'<input id="sync-search" type="search" placeholder="搜索条目或字段" aria-label="搜索条目或字段" value="'+h(s.search)+'"></div>'+
        '<div class="ts-filters"></div><div class="ts-list"></div><div class="ts-bulk"></div></section>'+
        '<section class="ts-detail" aria-label="对比改动"></section></div>':
        '<div class="ts-center">'+icon('check')+'<h2>本地与远端没有差异</h2><p>确认后将记录这次同步。</p></div>')+
      '<footer class="ts-footer"></footer>';
  }
  function reviewBanner(s){
    const p=s.plan;
    let intro='';
    if(p.initial)intro='首次推送将把当前团队和附件原件写入此分支。请确认这是你控制的私有仓库。';
    else if(p.joining)intro='首次接入远端团队「'+(p.remoteName||'未命名')+'」，没有共同版本。请先核对双方的团队和改动。';
    if(p.documentUpgrade&&s.strategy!=='remote')intro+=' 本次同步包含技能文档原件，推送后其他设备需升级到支持文档卡的版本再同步。';
    const retry=s.error?btn('reconnect','编辑连接')+btn('repull','重新拉取'):'';
    const strategies=s.allowStrategy?'<div class="ts-strategies"><strong>合并方式</strong>'+
      ['merge','local','remote'].map(side=>btn('strategy',side==='merge'?'逐项合并':'整份采用'+labels[side],'',
        'data-side="'+side+'" aria-pressed="'+(s.strategy===side)+'"')).join('')+'</div>':'';
    const pending=s.config.pending?notice(['上次推送未完成',syncTime(s.config.attemptedAt),retryReason(s)].filter(Boolean).join(' · ')):'';
    return notice(s.error,'error',retry)+notice(s.validationError,'error')+pending+notice(intro)+strategies;
  }
  const choice=(s,item)=>s.strategy==='merge'?s.choices[item.id]:s.strategy;
  function status(s,item){
    const side=choice(s,item);
    if(s.strategy!=='merge')return '整份采用'+labels[side];
    if(side==='duplicate')return '保留两份';
    if(item.side==='conflict')return side?'已选'+labels[side]:'待处理';
    return {both:'自动合并',local:'推送本地',remote:'接收远端'}[item.side];
  }
  function row(s,item){
    const tone=item.side==='conflict'&&!choice(s,item)?'warn':item.side;
    return btn('row','<strong>'+h(item.title)+'</strong><span class="ts-tag '+tone+'">'+status(s,item)+'</span>'+
      '<small>'+h(types[item.type])+' · '+h(item.field)+'</small>','ts-row',
      'data-id="'+h(item.id)+'" title="'+h(item.title+' · '+item.field)+'" aria-current="'+(s.selected===item.id)+'"');
  }
  function changesList(s,items){
    const groups=new Map();
    for(const item of items){
      if(!groups.has(item.group))groups.set(item.group,[]);
      groups.get(item.group).push(item);
    }
    return Array.from(groups,([name,rows])=>'<h3>'+h(name)+'<span>'+rows.length+'</span></h3>'+
      rows.map(item=>row(s,item)).join('')).join('')||'<p class="ts-empty">没有符合条件的改动</p>';
  }
  function filters(s){
    const counts={all:s.plan.changes.length};
    for(const item of s.plan.changes)counts[item.side]=(counts[item.side]||0)+1;
    return ['all','conflict','local','remote','both'].filter(key=>counts[key]).map(key=>
      btn('filter',(labels[key]||'全部')+' '+counts[key],'','data-filter="'+key+'" aria-pressed="'+(s.filter===key)+'"')).join('');
  }
  // Highlight the changed span while keeping both full values selectable.
  function diff(base,value){
    if(!base||base===value||!value)return h(value);
    const a=Array.from(base),b=Array.from(value);
    let i=0,j=0;
    while(i<a.length&&i<b.length&&a[i]===b[i])i++;
    while(j<a.length-i&&j<b.length-i&&a.at(-j-1)===b.at(-j-1))j++;
    if(i+j===0||i+j===b.length)return h(value);
    return h(b.slice(0,i).join(''))+'<mark>'+h(b.slice(i,b.length-j).join(''))+'</mark>'+h(b.slice(b.length-j).join(''));
  }
  function compareCard(s,item,side){
    const selected=choice(s,item),manual=item.side==='conflict'&&s.strategy==='merge';
    const chosen=selected===side||(!selected&&item.side===side);
    const value=item[side];
    const tag=chosen?'采用此版本':!s.plan.joining&&item.base===value?'未修改':'';
    const control=manual?btn('choose',(chosen?icon('check')+'已采用':'采用')+labels[side],'','data-side="'+side+'" aria-pressed="'+chosen+'"'):
      tag?'<small>'+tag+'</small>':'';
    const preview=item.images?.[side]?'<div class="ts-preview" aria-live="polite">'+
      btn('preview','预览图片','','data-id="'+h(item.id)+'" data-side="'+side+'"')+'<small></small></div>':'';
    return '<div class="ts-version '+side+(chosen?' chosen':'')+'"><h3>'+icon(side)+labels[side]+control+'</h3>'+
      '<div class="ts-value">'+(s.plan.joining?h(value):diff(item.base,value))+'</div>'+preview+'</div>';
  }
  async function previewImage(s,button){
    const {id,side}=button.dataset;
    const note=button.nextElementSibling;
    button.disabled=true;button.textContent='正在读取…';note.textContent='';
    try{
      const url=await request(s,'preview',{planId:s.plan.planId,id,side});
      if(!live(s)||!button.isConnected)return;
      const img=new Image();
      img.alt=labels[side]+'图片预览';
      img.src=url;
      await img.decode();
      if(live(s)&&button.isConnected)button.parentElement.replaceChildren(img);
    }catch{
      if(!live(s)||!button.isConnected)return;
      note.textContent='暂时无法显示这张图片，可稍后重试。';
      button.disabled=false;button.textContent='重新预览';
    }
  }
  function details(s,items,item){
    if(!item)return '<div class="ts-center"><h3>没有匹配的条目</h3>'+btn('clear','清除筛选')+'</div>';
    const index=items.indexOf(item);
    const selected=choice(s,item);
    const manual=item.side==='conflict'&&s.strategy==='merge';
    const hint=selected==='duplicate'?'原卡保留本地文件，另建一张远端文档卡。':
      manual&&!selected?'这个字段在两端有不同改动，请选择要保留的版本。':
      selected?'本次将采用'+labels[selected]+'版本。':
      {local:'确认后，这项本地改动将推送到远端。',remote:'确认后，这项远端改动将写入本地。',both:'两端改动可以自动合并。'}[item.side];
    return '<div class="ts-detail-head"><span>'+h(item.group)+' / '+h(types[item.type])+'</span><div>'+
      btn('prev',icon('back'),'','aria-label="上一项" '+(!index?'disabled':''))+
      '<span>'+(index+1)+' / '+items.length+'</span>'+btn('forward',icon('chevron'),'','aria-label="下一项" '+(index===items.length-1?'disabled':''))+'</div></div>'+
      '<div class="ts-detail-scroll"><h2>'+h(item.title)+'</h2>'+
      '<div class="ts-field"><strong>'+h(item.field)+'</strong><span class="ts-tag '+(manual&&!selected?'warn':'')+'">'+status(s,item)+'</span></div>'+
      '<p>'+hint+'</p>'+
      (!s.plan.joining&&!s.plan.initial&&item.type!=='add'?'<div class="ts-base"><strong>共同版本</strong><div class="ts-value">'+h(item.base)+'</div></div>':'')+
      '<div class="ts-pair">'+compareCard(s,item,'local')+compareCard(s,item,'remote')+'</div>'+
      (manual&&item.canDuplicate?'<div class="ts-document-copy">'+
        btn('choose',(selected==='duplicate'?icon('check'):'')+'保留两份','','data-side="duplicate" aria-pressed="'+(selected==='duplicate')+'"')+
        '<small>远端副本另计一项技能，沿用远端掌握人和探索人，不复制连线。</small></div>':'')+
      (s.strategy==='merge'&&item.side==='both'&&item.merged?'<div class="ts-base merged"><strong>合并结果</strong><div class="ts-value">'+h(item.merged)+'</div></div>':'')+
      (manual&&selected?btn('undo','撤销本项选择','ts-undo'):'')+'</div>';
  }
  function visible(s){
    const needle=s.search.trim().toLocaleLowerCase();
    return s.plan.changes.filter(c=>(s.filter==='all'||s.filter===c.side)&&
      (!needle||[c.title,c.field,c.group,...(c.group==='技能文档'?[c.base,c.local,c.remote]:[])].some(v=>v?.toLocaleLowerCase().includes(needle))));
  }
  const pending=(s,items)=>items.filter(c=>c.side==='conflict'&&!choice(s,c));
  const needsConsent=s=>s.plan.joining||s.strategy!=='merge';
  const canApply=s=>!s.busy&&!s.checking&&!s.unresolved&&!s.error&&!s.validationError&&(!needsConsent(s)||s.consent);
  function footer(s){
    const p=s.plan,total=p.changes.filter(c=>c.side==='conflict').length;
    const count=total-s.unresolved;
    const progress=total&&s.strategy==='merge'?'<div class="ts-progress"><strong>已处理冲突 '+count+' / '+total+'</strong>'+
      '<progress value="'+count+'" max="'+total+'"></progress></div>':'<strong>'+p.changes.length+' 项改动</strong>';
    const consent=s.strategy==='merge'?'我确认将本地「'+teamName()+'」与远端「'+p.remoteName+'」的资料合并':
      '我确认整份采用'+labels[s.strategy]+'，覆盖'+(s.strategy==='local'?'远端「'+p.remoteName+'」':'本地「'+teamName()+'」')+'，舍弃另一方的独有内容';
    const confirm=needsConsent(s)?'<label class="ts-checkbox"><input id="sync-consent" type="checkbox" '+(s.consent?'checked':'')+'>'+h(consent)+'</label>':'';
    return '<div class="ts-summary" role="status">'+progress+(s.checking?'正在校验…':s.unresolved?
      btn('next','下一处冲突'+icon('chevron')):s.error||s.validationError?'请检查同步方案':'<span>'+icon('check')+'可同步</span>')+'</div>'+
      confirm+btn('apply',p.changes.length?'确认合并并推送':'确认同步','primary',canApply(s)?'':'disabled');
  }
  function refreshStatus(s){
    query(s,'.ts-banner').innerHTML=reviewBanner(s);
    query(s,'.ts-footer').innerHTML=footer(s);
  }
  function refreshReview(s){
    if(!live(s)||!s.plan||s.busy)return;
    if(s.plan.changes.length){
      const items=visible(s),selected=items.find(i=>i.id===s.selected)||items[0];
      s.selected=selected?.id;
      query(s,'.ts-filters').innerHTML=filters(s);
      const list=query(s,'.ts-list'),before=list.scrollTop;
      list.innerHTML=changesList(s,items);
      list.scrollTop=before;
      const current=list.querySelector('[aria-current=true]');
      if(current){
        const r=current.getBoundingClientRect(),box=list.getBoundingClientRect();
        if(r.top<box.top||r.bottom>box.bottom)list.scrollTop+=r.top-box.top-(box.height-r.height)/2;
      }
      const n=pending(s,items).length;
      query(s,'.ts-bulk').innerHTML=n>1?'<span>批量处理列表中剩余 '+n+' 处冲突</span>'+
        btn('batch','都选本地','','data-side="local"')+btn('batch','都选远端','','data-side="remote"'):'';
      query(s,'.ts-detail').innerHTML=details(s,items,selected);
    }
    refreshStatus(s);
  }

  async function pull(s){
    const ticket=s.pullTicket=Symbol();
    s.busy='pull';s.error='';s.result=null;paint(s);
    try{
      const plan=await request(s,'pull');
      if(!matches(s)||s.pullTicket!==ticket)return;
      const first=plan.changes.find(c=>c.side==='conflict')||plan.changes[0];
      Object.assign(s,{plan,selected:first?.id,filter:'all',search:'',choices:Object.create(null),strategy:'merge',
        consent:false,checking:false,validationError:plan.validationError,unresolved:plan.unresolved,
        allowStrategy:!!(plan.joining||plan.validationError)});
    }catch(err){
      if(!matches(s)||s.pullTicket!==ticket)return;
      s.error=err.message;
    }
    s.busy='';paint(s);
  }
  async function cancel(s,retry=false){
    s.pullTicket=null;s.busy='cancel';s.error='';paint(s);
    try{await request(s,'cancel',{planId:s.plan?.planId})}
    catch(err){s.error=err.message}
    s.busy='';s.plan=null;
    if(retry&&!s.error&&live(s))void pull(s);
    else paint(s);
  }
  const decisions=s=>({planId:s.plan.planId,choices:{...s.choices},strategy:s.strategy});
  async function check(s){
    // Rapid changes can leave several checks in flight. Only the newest one is relevant.
    const ticket=s.ticket=Symbol(),plan=s.plan;
    s.unresolved=pending(s,plan.changes).length;
    s.consent=false;s.error='';s.validationError='';
    if(s.unresolved){s.checking=false;refreshReview(s);return}
    s.checking=true;refreshReview(s);
    try{
      const result=await request(s,'check',decisions(s));
      if(ticket!==s.ticket)return;
      s.unresolved=result.unresolved;s.validationError=result.validationError;
      if(result.validationError)s.allowStrategy=true;
    }catch(err){if(ticket===s.ticket)s.error=err.message}
    if(ticket!==s.ticket||plan!==s.plan||s.busy)return;
    s.checking=false;
    if(live(s))refreshStatus(s);
  }
  const stages={
    prepare:'正在准备同步文件',access:'正在检查推送权限',save:'正在保存本地数据',pack:'正在打包文件',
    upload:'正在推送到远端',verify:'正在核对远端版本'
  };
  function stopProgress(s){
    const run=s?.transfer;
    if(!run)return;
    s.transfer=null;
    clearInterval(run.timer);
    run.unsubscribe?.();
  }
  function renderProgress(s){
    if(!live(s)){stopProgress(s);return}
    const box=query(s,'.ts-transfer');
    if(!s.transfer||!box)return;
    const {started,event:{stage,done,total,percent}}=s.transfer;
    const elapsed=Math.floor((performance.now()-started)/1000);
    const digits=n=>String(n).padStart(2,'0');
    box.querySelector('time').textContent='已用时 '+digits(Math.floor(elapsed/60))+':'+digits(elapsed%60);
    const title=box.querySelector('h2');
    if(title.textContent!==stages[stage])title.textContent=stages[stage];
    const count=stage!=='verify'&&Number.isInteger(total)&&total>0&&Number.isInteger(done)&&done>=0;
    const ratio=Number.isFinite(percent)?percent:count?100*done/total:null;
    const meter=box.querySelector('progress'),detail=box.querySelector('strong');
    if(ratio===null||(!count&&ratio===0)){
      meter.removeAttribute('value');
      detail.textContent=stage==='upload'?'正在连接远端…':stage==='verify'?'正在确认推送结果…':'正在处理…';
    }else{
      meter.value=Math.min(100,Math.max(0,ratio));
      const unit=stage==='upload'?'Git 对象':'文件';
      detail.textContent=(count?unit+' '+done+' / '+total+' · ':'')+Math.floor(meter.value)+'%';
    }
  }
  function watchProgress(s){
    const run=s.transfer={started:performance.now(),event:{stage:'prepare'}};
    run.timer=setInterval(()=>renderProgress(s),1000);
    run.unsubscribe=window.leader.onTeamSyncProgress?.(event=>{
      if(s.transfer!==run||event?.planId!==s.plan?.planId||!Object.hasOwn(stages,event.stage))return;
      run.event=event;
      renderProgress(s);
    });
  }
  async function apply(s){
    if(!canApply(s))return;
    s.busy='apply';
    try{
      watchProgress(s);paint(s);
      const result=await request(s,'apply',decisions(s));
      if(!matches(s))return;
      s.plan=null;
      applyState(result.state,'team-sync');
      if(active){
        active.busy='';active.config=result.config;
        active.result={head:result.head,warning:result.warning,documentWarning:result.documentWarning};
      }
      notify(result.config.pending?'本地已保存，推送未完成':'团队同步完成');
    }catch(err){
      s.busy='';s.error=err.message;paint(s);
    }finally{stopProgress(s)}
  }
  function action(s,target){
    if(!live(s))return;
    const {sync:op,side,id,filter}=target.dataset;
    if(s.busy&&!(s.busy==='pull'&&op==='cancel'))return;
    if(op==='reload')return void load(s);
    if(op==='test')return void testConnection(s,target);
    if(op==='diagnose'){
      s.edit=true;s.error='';paint(s);
      return void testConnection(s,query(s,'[data-sync=test]'));
    }
    if(op==='reconnect'){
      s.edit=true;return void cancel(s);
    }
    if(op==='edit'||op==='close'){
      stopTesting(s);s.error='';s.edit=op==='edit';paint(s);return;
    }
    if(op==='unbind')return void unbind(s,target);
    if(op==='pull')return void pull(s);
    if(op==='cancel'||op==='repull')return void cancel(s,op==='repull');
    if(!s.plan)return;
    if(op==='apply')return void apply(s);
    if(op==='preview')return void previewImage(s,target);
    if(op==='row')s.selected=id;
    if(op==='filter')s.filter=filter;
    if(op==='prev'||op==='forward'){
      const items=visible(s),i=items.findIndex(row=>row.id===s.selected);
      s.selected=items[i+(op==='forward'?1:-1)]?.id;
    }
    if(op==='next'||op==='clear'){
      if(op==='next'){
        const items=s.plan.changes;
        const i=items.findIndex(row=>row.id===s.selected);
        s.selected=(pending(s,items.slice(i+1))[0]||pending(s,items)[0])?.id;
      }
      s.filter='all';s.search='';query(s,'#sync-search').value='';
    }
    if(op==='choose'||op==='batch'||op==='undo'||op==='strategy'){
      if(op==='choose')s.choices[s.selected]=side;
      if(op==='undo')delete s.choices[s.selected];
      if(op==='strategy')s.strategy=side;
      if(op==='batch'){
        const items=pending(s,visible(s));
        if(!window.confirm('当前列表中 '+items.length+' 处未处理冲突都采用'+labels[side]+'版本？已有选择会保留，推送前仍可逐项修改。'))return;
        for(const item of items)s.choices[item.id]=side;
      }
      return void check(s);
    }
    refreshReview(s);
  }
  return {page,reset,applying:()=>active?.busy==='apply'};
})();
function teamSyncPage(){return teamSyncPanel.page()}
function resetTeamSync(){teamSyncPanel.reset()}
function teamSyncApplying(){return teamSyncPanel.applying()}
