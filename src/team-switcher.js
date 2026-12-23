'use strict';

// The disclosure occupies its own space above the scrollable navigation. The
// current team stays pinned, and only its avatar is ever read from this store.
const teamSwitcher=(()=>{
  const mark=name=>'<span class="team-initial" aria-hidden="true">'+h(memberInitial(name).toUpperCase())+'</span>';
  function render(){
    const name=h(teamName());
    return '<div class="team-switch">'+
      '<button type="button" id="team-picker" aria-expanded="false" aria-controls="team-options" aria-label="当前团队 '+name+'，切换团队" title="'+name+' · 切换团队">'+
        (archiveSidebarAvatar()||mark(teamName()))+
        '<span class="team-identity"><span>当前团队</span><strong>'+name+'</strong></span>'+uiIcon('chevron')+
      '</button><div id="team-options" hidden></div></div>';
  }
  function close(restore=false){
    const picker=document.getElementById('team-picker'),panel=document.getElementById('team-options');
    if(!panel||panel.hidden)return;
    picker.setAttribute('aria-expanded','false');
    panel.hidden=true;panel.replaceChildren();
    if(restore)picker.focus({preventScroll:true});
  }
  function filter(panel,term=''){
    const query=term.trim().toLowerCase();
    const teams=session.teams.filter(t=>t.id!==session.active&&t.name.toLowerCase().includes(query));
    const list=panel.querySelector('.team-choices');
    list.innerHTML=teams.map(t=>'<button type="button" data-act="team-select" data-id="'+h(t.id)+'" title="'+h(t.name)+'">'+
        mark(t.name)+'<span>'+h(t.name)+'</span></button>').join('')||
      (query?'<span class="team-no-match" role="status">没有匹配的团队</span>':
      '<button type="button" data-act="team-create">'+uiIcon('add')+'新建团队</button>');
    list.scrollTop=0;
  }
  function open(picker){
    const panel=document.getElementById('team-options');
    panel.innerHTML=(session.teams.length>=5?
      '<input type="search" placeholder="查找团队" autocomplete="off" aria-label="查找其他团队">':'')+
      '<div class="team-choices" role="group" aria-label="切换团队"></div>';
    filter(panel);
    panel.hidden=false;
    picker.setAttribute('aria-expanded','true');
    panel.querySelector('input')?.focus({preventScroll:true});
  }
  document.addEventListener('click',e=>{
    const picker=e.target.closest('#team-picker');
    if(picker){
      if(picker.getAttribute('aria-expanded')==='true')close(true);
      else open(picker);
    }else if(!e.target.closest('#team-options'))close();
    else if(e.target.closest('#team-options button')){
      // Navigation is handled by the existing guarded team actions.
      close();
      if(!e.detail&&!dialog.open)document.getElementById('team-picker')?.focus({preventScroll:true});
    }
  });
  document.addEventListener('input',e=>{
    if(e.target.matches('#team-options input'))filter(e.target.closest('#team-options'),e.target.value);
  });
  document.addEventListener('keydown',e=>{
    if(e.isComposing||!e.target.closest?.('.team-switch'))return;
    const picker=document.getElementById('team-picker'),panel=document.getElementById('team-options');
    if(e.key==='Tab'){
      // Do not reflow on pointer focus before the click on a navigation row.
      setTimeout(()=>{if(!document.activeElement.closest('.team-switch'))close()},0);
      return;
    }
    if(e.key==='Escape'&&!panel.hidden){
      e.preventDefault();e.stopPropagation();close(true);return;
    }
    const input=e.target.matches('input');
    if(e.key==='Enter'&&input){
      e.preventDefault();e.stopPropagation();panel.querySelector('button')?.click();return;
    }
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)||input&&['Home','End'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    if(panel.hidden)open(picker);
    const items=Array.from(panel.querySelectorAll('button')),i=items.indexOf(e.target);
    let next;
    if(e.key==='Home')next=items[0];
    else if(e.key==='End')next=items.at(-1);
    else if(e.key==='ArrowDown')next=items[i+1]||items[0];
    else if(i===0)next=panel.querySelector('input')||picker;
    else next=items[i-1]||items.at(-1);
    next?.focus({preventScroll:true});
    next?.scrollIntoView({block:'nearest'});
  },true);
  return render;
})();
