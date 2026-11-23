'use strict';
const iconPaths={
  people:'M3 20v-2a5 5 0 0 1 5-5h1a5 5 0 0 1 5 5v2 M11 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 5a3 3 0 0 1 0 6 M17 14a5 5 0 0 1 4 5',
  activity:'M3 19V5 M3 19h18 M6 14l4-5 4 3 6-7',
  project:'M3 8h6v6H3z M15 4h6v5h-6z M15 15h6v5h-6z M9 11h3V6h3 M12 11v6h3',
  domain:'M7 11l8-5 M7 13l8 5 M18 8v8 M7 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M21 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  teams:'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
  folder:'M3 7V5h7l2 3h9v11H3V7z',add:'M12 5v14 M5 12h14',
  sparkle:'M12 3l2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3z',
  person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 8 0 0 1 16 0v2',
  calendar:'M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18'
};
function uiIcon(name){return '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+iconPaths[name]+'"/></svg>'}
function navButton(act,label,icon,id,selected){
  return button(act,uiIcon(icon)+'<span>'+h(label)+'</span>',id||'','nav-item'+(selected?' active':''));
}
function brandMark(){return '<span class="brandmark" aria-hidden="true"><i></i><i></i><i></i></span>'}
function pageHeading(title,subtitle,actions=''){
  return '<header class="page-heading"><div class="page-heading-copy"><h1 title="'+h(title)+'">'+h(title)+'</h1>'+
    (subtitle?'<p>'+h(subtitle)+'</p>':'')+'</div>'+
    (actions?'<div class="page-actions">'+actions+'</div>':'')+'</header>';
}
function projectSubtitle(space){
  const cards=localCards(),leaves=cards.filter(card=>!taskGraph.get(card.id).children.length);
  const done=leaves.filter(card=>taskGraph.get(card.id).status==='已完成').length;
  return [cards.length+' 张任务卡',leaves.length?'已完成 '+done+' / '+leaves.length+' 项末级任务':'',space.due?'截止 '+space.due:''].filter(Boolean).join('　·　');
}
