'use strict';
function taskSearchControl(){
  return '<div class="task-search canvas-search"><input type="search" aria-label="查找本任务链的任务" placeholder="查找任务" autocomplete="off" aria-controls="task-results">'+
    '<div id="task-results" class="task-search-results canvas-results" hidden></div></div>';
}
function searchProjectTasks(input){
  const results=input.nextElementSibling,query=input.value.trim().toLocaleLowerCase();
  results.hidden=!query;
  if(!query){results.replaceChildren();return}
  const matches=localCards().filter(c=>c.name.toLocaleLowerCase().includes(query));
  results.innerHTML=matches.map(c=>{
    const path=[c.name];let parent=taskGraph.get(c.id).parent;
    while(parent){path.unshift(findCard(parent).name);parent=taskGraph.get(parent).parent}
    return '<button type="button" data-task-result="'+h(c.id)+'">'+h(path.join(' / '))+'</button>';
  }).join('')||'<small>没有匹配的任务</small>';
  results.scrollTop=0;
}
document.addEventListener('input',e=>{if(e.target.matches('.task-search input'))searchProjectTasks(e.target)});
for(const type of ['focusin','pointerdown'])document.addEventListener(type,e=>{
  const toggle=document.querySelector('.canvas-more-toggle[aria-expanded="true"]');
  if(toggle&&!toggle.parentElement.contains(e.target))toggle.ariaExpanded='false';
  const box=document.querySelector('.canvas-search');if(!box)return;
  if(!box.contains(e.target))box.lastElementChild.hidden=true;
  else if(type==='focusin'&&e.target===box.firstElementChild){
    if(e.target.id==='skill-search')showSkillResults(true);
    else searchProjectTasks(e.target);
  }
});
document.addEventListener('click',e=>{
  const result=e.target.closest('[data-task-result]');if(!result)return;
  if(taskLinkStart)pickTaskPort(result.dataset.taskResult);
  else openProjectTask(result.dataset.taskResult);
});
document.addEventListener('keydown',e=>{
  const box=e.target.closest?.('.canvas-search');if(!box||e.isComposing||e.keyCode===229)return;
  const input=box.firstElementChild,results=input.nextElementSibling,first=results.querySelector('button');
  if(e.key==='Escape'&&box.classList.contains('task-search')){
    e.preventDefault();e.stopImmediatePropagation();input.focus();input.value='';searchProjectTasks(input);
  }else if(first&&!results.hidden&&e.key==='Enter'&&e.target===input&&box.classList.contains('task-search')){e.preventDefault();first.click()}
  else if(first&&!results.hidden&&e.key==='ArrowDown'){e.preventDefault();(e.target.nextElementSibling?.matches('button')?e.target.nextElementSibling:first).focus()}
  else if(first&&e.key==='ArrowUp'&&e.target!==input){e.preventDefault();(e.target.previousElementSibling||input).focus()}
},true);
