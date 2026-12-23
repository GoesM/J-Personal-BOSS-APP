'use strict';

function canvasPeopleMode(){
  return model.peopleDisplay==='avatars'?'avatars':'compact';
}

function canvasPeopleControl(){
  const choices=[['compact','简练'],['avatars','头像＋姓名']];
  return '<label class="canvas-people-control"><span>人员</span><select id="canvas-people-mode" aria-label="人员显示模式">'+
    options(choices,canvasPeopleMode())+'</select></label>';
}

function canvasPeople(people,emptyLabel,role){
  const mode=canvasPeopleMode();
  const roleAttribute=role?' data-role="'+role.field+'"':'';
  const roleLabel=role?'<span class="canvas-role-label">'+role.label+'</span>':'';
  const name=person=>person.name+(person.status==='已离队'?'（已离队）':'');
  let body;
  if(!people.length){
    body=uiIcon('person')+'<span>'+h(emptyLabel)+'</span>';
  }else if(mode==='compact'){
    const shown=role?people.slice(0,3):people;
    const more=shown.length<people.length?' 等 '+people.length+' 人':'';
    body=uiIcon('person')+roleLabel+'<span class="canvas-person-names" title="'+h(people.map(name).join('、'))+'">'+
      h(shown.map(name).join('、')+more)+'</span>';
  }else{
    body=roleLabel+'<span class="canvas-person-list">'+people.map(person=>
      '<span class="canvas-person-chip" data-person-id="'+h(person.id)+'">'+memberAvatar(person)+
      '<span class="canvas-person-name">'+h(name(person))+'</span></span>').join('')+'</span>';
  }
  return '<span class="canvas-people" data-mode="'+mode+'"'+roleAttribute+'>'+body+'</span>';
}

function canvasFrameActions(id,name,expanded,kind){
  const task=kind==='task',toggle=task?'tc-toggle':'skill-open',focus=task?'tc-focus':'skill-enter';
  const label=expanded?'收起为卡片':'原位展开',focusLabel=task?'聚焦此任务':model.skills[id]?.document?'最大化阅读':'聚焦此技能';
  return '<span class="frame-actions"><button type="button" class="frame-control" data-act="'+toggle+'" data-id="'+h(id)+
    '" aria-expanded="'+expanded+'" aria-label="'+h(label+'：'+name)+'" title="'+label+'">'+(expanded?'−':'⊞')+'</button>'+
    '<button type="button" class="frame-control" data-act="'+focus+'" data-id="'+h(id)+'" aria-label="'+h(focusLabel+'：'+name)+
    '" title="'+focusLabel+'">⛶</button></span>';
}

document.addEventListener('change',e=>{
  if(e.target.id!=='canvas-people-mode')return;
  const mode=e.target.value;
  if(!['compact','avatars'].includes(mode)||mode===canvasPeopleMode())return;
  const details=board.querySelector('.tc-focus-info,.focus-info')?.open;
  model.peopleDisplay=mode;
  save();render();
  const restored=board.querySelector('.tc-focus-info,.focus-info');
  if(restored)restored.open=details;
  board.querySelector('#canvas-people-mode')?.focus({preventScroll:true});
});
