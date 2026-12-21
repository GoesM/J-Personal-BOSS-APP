'use strict';

// The workspace replaces #app on navigation. Keep the notification and its state outside it.
const appUpdateButton=(()=>{
  const host=document.getElementById('app-updates');
  const api=window.leader;
  if(!host||!api?.appVersion||typeof api.appUpdates!=='function')return ()=>'';

  const version='v'+api.appVersion;
  let available='',request=0,busy=false,dismissTimer;
  const label=()=>available?'有新版 '+available+'，点击检查更新':'检查更新';
  function button(){
    const title=h(label());
    return '<button type="button" class="app-version-button'+(available?' has-update':'')+'" data-update-action="check" aria-controls="app-updates" aria-label="'+title+'" title="'+title+'">'+h(version)+'</button>';
  }
  function updateBadge(value){
    available=value.available?'v'+value.latest:'';
    const badge=document.querySelector('.app-version-button');
    if(!badge)return;
    badge.classList.toggle('has-update',!!available);
    badge.title=label();
    badge.setAttribute('aria-label',label());
  }

  function show(state,message='',latest=''){
    clearTimeout(dismissTimer);
    const titles={checking:'正在检查更新',available:'发现新版本',current:'暂无可用更新',error:'检查更新失败'};
    const isNew=state==='available';
    const icon=state==='current'?uiIcon('check'):isNew?uiIcon('sparkle'):state==='error'?'!':uiIcon('sync');
    const actions=isNew?
      '<button type="button" data-update-action="later" title="24 小时内不再提醒此版本">稍后提醒</button>'+
      '<button type="button" class="primary" data-update-action="open" title="在浏览器中打开 GitHub 发布页">查看新版 ↗</button>':
      state==='error'?'<button type="button" data-update-action="check">重新检查</button>':'';
    host.innerHTML='<section class="app-update-notice" data-state="'+state+'" aria-label="应用更新">'+
      '<div role="status"><strong><span aria-hidden="true">'+icon+'</span>'+titles[state]+'</strong>'+
      '<p>当前 '+h(version)+(isNew?' <span aria-hidden="true">→</span> 最新 <b>'+h(available)+'</b>':'')+'</p>'+
      (state==='current'?'<div class="app-update-release">'+(latest?'GitHub 正式版 v'+h(latest):'GitHub 暂无正式版')+'</div>':'')+
      (message?'<p class="app-update-message">'+h(message)+'</p>':'')+'</div>'+
      '<button type="button" data-update-action="close" aria-label="关闭更新提示" title="关闭（Esc）">×</button>'+
      (actions?'<footer>'+actions+'</footer>':'')+'</section>';
  }
  function close(){
    clearTimeout(dismissTimer);
    if(host.contains(document.activeElement))document.querySelector('.app-version-button')?.focus({preventScroll:true});
    host.replaceChildren();
  }
  async function run(op){
    if(op==='auto'&&(busy||host.childElementCount))return;
    if(busy&&op!=='check')return;
    if(op==='check'&&host.querySelector('[data-state="checking"]'))return;
    const id=++request;
    busy=true;
    if(op==='check')show('checking');
    if(op==='open'||op==='later')host.querySelectorAll('footer button').forEach(el=>{el.disabled=true});
    let result;
    try{result=await api.appUpdates(op)}catch{/* A disconnected bridge has no user-facing error. */}
    if(id!==request)return;
    busy=false;
    if(!result?.ok){
      if(op==='auto'||!host.childElementCount)return;
      const message=result?.error||'暂时无法完成操作，请重试。';
      show(op==='check'?'error':'available',message);
      return;
    }
    if(op==='open'||op==='later'){close();return}
    const info=result.value;
    updateBadge(info);
    if(op==='auto'){
      if(info.available&&info.remind){
        show('available');
        // Leave the badge visible without indefinitely covering team navigation.
        dismissTimer=setTimeout(()=>{
          if(!busy&&!host.matches(':hover,:focus-within'))close();
        },15000);
      }
    }else if(host.childElementCount){
      show(info.available?'available':'current','',info.latest);
    }
  }

  document.addEventListener('click',e=>{
    const action=e.target.closest('[data-update-action]')?.dataset.updateAction;
    if(action==='close')close();
    else if(['check','open','later'].includes(action))void run(action);
    else if(host.childElementCount&&!host.contains(e.target))close();
  });
  window.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||!host.childElementCount)return;
    if(e.target.closest?.('input,select,textarea,[contenteditable],dialog'))return;
    e.preventDefault();
    e.stopPropagation();
    close();
  },true);
  async function autoCheck(){
    await run('auto');
    setTimeout(autoCheck,24*60*60*1000);
  }
  void autoCheck();
  return button;
})();
