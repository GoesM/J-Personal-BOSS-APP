'use strict';
const iconState=window.leader.appearance();
const personas=iconState.ok?iconState.value:{selected:'INTJ',types:[]};
function openAppearance(){
  dialog.innerHTML='<h2>应用图标</h2><div class="persona-grid">'+personas.types.map(type=>
    '<button type="button" data-persona="'+type+'" aria-pressed="'+(personas.selected===type)+'"><img src="team-icons/'+type+'.png" alt=""><span>'+type+'</span></button>').join('')+
    '</div><p class="persona-source">团队形象来自「J人形象设计」，人物素材来自 16Personalities / NERIS Analytics Limited。</p><footer>'+button('cancel','关闭')+'</footer>';
  if(!dialog.open)dialog.showModal();
}
document.addEventListener('click',e=>{
  const option=e.target.closest('[data-persona]');if(!option)return;
  const result=window.leader.setAppearance(option.dataset.persona);
  if(!result.ok){fail(result.error);return}
  personas.selected=result.value.selected;dialog.close();render();
  notify(result.value.missed?'应用图标已更新，部分快捷方式未能写入':'已应用 '+personas.selected+' 团队形象');
});
