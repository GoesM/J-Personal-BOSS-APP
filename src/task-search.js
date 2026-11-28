'use strict';
function taskSearchControl(){
  return '<div class="task-search"><input type="search" aria-label="查找本任务链的任务" placeholder="查找任务" autocomplete="off">'+
    '<div class="task-search-results" hidden></div></div>';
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
}
document.addEventListener('input',e=>{if(e.target.matches('.task-search input'))searchProjectTasks(e.target)});
document.addEventListener('focusin',e=>{
  const box=document.querySelector('.task-search');if(!box)return;
  if(e.target===box.firstElementChild)searchProjectTasks(e.target);
  else if(!box.contains(e.target))box.lastElementChild.hidden=true;
});
document.addEventListener('pointerdown',e=>{
  const box=document.querySelector('.task-search');if(box&&!box.contains(e.target))box.lastElementChild.hidden=true;
});
document.addEventListener('click',e=>{
  const result=e.target.closest('[data-task-result]');if(!result)return;
  if(taskLinkStart)pickTaskPort(result.dataset.taskResult);
  else openProjectTask(result.dataset.taskResult);
});
document.addEventListener('keydown',e=>{
  const box=e.target.closest?.('.task-search');if(!box)return;
  const input=box.firstElementChild,results=input.nextElementSibling,first=results.querySelector('button');
  if(e.key==='Escape'){
    e.preventDefault();e.stopImmediatePropagation();input.focus();input.value='';searchProjectTasks(input);
  }else if(first&&!results.hidden&&e.key==='Enter'&&e.target===input){e.preventDefault();first.click()}
  else if(first&&!results.hidden&&e.key==='ArrowDown'){e.preventDefault();(e.target.nextElementSibling?.matches('button')?e.target.nextElementSibling:first).focus()}
  else if(first&&e.key==='ArrowUp'&&e.target!==input){e.preventDefault();(e.target.previousElementSibling||input).focus()}
},true);
