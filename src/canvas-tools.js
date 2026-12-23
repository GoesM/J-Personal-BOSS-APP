'use strict';

const wireSelector='.tc-wires g[data-act],.skill-wires g[data-act]';
function clearCanvasWire(){
  const old=board.querySelector('.wire-selected');
  if(old){old.classList.remove('wire-selected');old.setAttribute('aria-pressed','false')}
}
function selectCanvasWire(kind,index){
  const action=kind==='task'?'tc-wire':'skill-wire';
  const el=board.querySelector('[data-act="'+action+'"][data-id="'+CSS.escape(String(index))+'"]');
  if(!el)return;
  clearCanvasWire();pickCardElement(null);
  el.focus({preventScroll:true});el.classList.add('wire-selected');el.setAttribute('aria-pressed','true');
}
function deleteCanvasWire(el){
  const edges=el.dataset.act==='tc-wire'?model.taskEdges:model.skillEdges;
  const at=Number(el.dataset.id);
  if(!board.contains(el)||!edges[at])return;
  edges.splice(at,1);save();render();board.querySelector('.tc-surface,.skill-surface')?.focus({preventScroll:true});
  notify('已删除连线');
}
document.addEventListener('dblclick',e=>{
  const wire=e.target.closest('[data-act="skill-wire"]');if(wire)editEdge(Number(wire.dataset.id));
});

function renameTaskInline(id){
  const c=findCard(id),btn=board.querySelector('[data-act="tc-name"][data-id="'+CSS.escape(id)+'"]');
  if(!c||!btn)return;
  const input=document.createElement('input');
  input.className='tc-rename';input.maxLength=80;input.value=c.name;input.setAttribute('aria-label','任务名称');
  btn.replaceWith(input);input.focus({preventScroll:true});input.select();
  let finished=false;
  function finish(commit,focus){
    if(finished||!input.isConnected)return;
    const name=input.value.trim();
    if(commit&&!name&&focus){input.setCustomValidity('请输入任务名称');input.reportValidity();return}
    finished=true;
    if(commit&&name&&name!==c.name){
      c.name=name;save();btn.querySelector('strong').textContent=name;btn.setAttribute('aria-label','修改任务名称：'+name);
    }
    input.replaceWith(btn);
    if(!focus){const world=btn.closest('.tc-world');if(world){layoutTaskCards(world);drawTaskEdges(world,view==='project-board'?directoryCamera().zoom:taskCamera.zoom)}}
    if(focus){render();board.querySelector('[data-act="tc-name"][data-id="'+CSS.escape(id)+'"]')?.focus({preventScroll:true})}
  }
  input.addEventListener('input',()=>input.setCustomValidity(''));
  input.addEventListener('blur',()=>finish(true,false),{once:true});
  input.addEventListener('keydown',e=>{
    if(e.isComposing||!['Enter','Escape'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();finish(e.key==='Enter',true);
  });
}

function rosterPicker(title,fieldName,people,selected){
  const names=new Map();
  for(const p of people)names.set(p.name,(names.get(p.name)||0)+1);
  const rows=people.map(p=>{
    const label=p.name+(names.get(p.name)>1?' · '+p.id.slice(0,6):'');
    return '<label class="roster-row"><input type="checkbox" name="'+fieldName+'" value="'+h(p.id)+'" '+(selected.has(p.id)?'checked':'')+'><span>'+h(label)+'</span>'+statusTag(p)+'</label>';
  }).join('');
  const chosen=people.filter(p=>selected.has(p.id)).map(p=>p.name);
  return '<details class="roster-picker"><summary title="点击收展，或向下滚动展开、向上滚动收起">'+h(title)+'<small>'+h(pickerSummary(chosen))+'</small></summary>'+
    '<input type="search" aria-label="搜索'+h(title)+'" placeholder="搜索成员姓名"><div class="picker-options">'+rows+
    '<small class="picker-empty" '+(people.length?'hidden':'')+'>'+(people.length?'没有匹配的成员':'暂无可选成员')+'</small></div></details>';
}
document.addEventListener('wheel',e=>{
  const summary=e.target.closest('.roster-picker>summary');if(!summary||!e.deltaY)return;
  const picker=summary.parentElement,open=e.deltaY>0;
  if(picker.open!==open){e.preventDefault();picker.open=open}
},{passive:false});
function pickerSummary(names){return names.length?names.slice(0,2).join('、')+(names.length>2?' 等 '+names.length+' 人':''):'选择成员'}
document.addEventListener('input',e=>{
  const picker=e.target.closest('.roster-picker');
  if(!picker||e.target.type!=='search')return;
  let visible=0;
  for(const row of picker.querySelectorAll('.roster-row')){
    row.hidden=!row.textContent.toLocaleLowerCase().includes(e.target.value.trim().toLocaleLowerCase());if(!row.hidden)visible++;
  }
  picker.querySelector('.picker-empty').hidden=visible>0;
});
document.addEventListener('change',e=>{
  const picker=e.target.closest('.roster-picker');
  if(!picker||e.target.type!=='checkbox')return;
  const names=[...picker.querySelectorAll('input:checked')].map(input=>input.nextElementSibling.textContent);
  picker.querySelector('summary small').textContent=pickerSummary(names);
});

let canvasMenu=null;
function closeCanvasMenu(){canvasMenu?.remove();canvasMenu=null}
function formCanvasPoint(form,chain){
  if(!form.dataset.point)return null;
  const point=JSON.parse(form.dataset.point);
  if(chain){
    const world=board.querySelector('.tc-world').getBoundingClientRect();
    const row=board.querySelector('[data-chain="'+CSS.escape(chain.id)+'"]>.tc-row')?.getBoundingClientRect();
    if(row){point.x-=(row.left-world.left)/taskCamera.zoom;point.y-=(row.top-world.top)/taskCamera.zoom}
  }
  return {x:Math.round(point.x),y:Math.round(point.y)};
}
document.addEventListener('contextmenu',e=>{
  closeCanvasMenu();
  const surface=e.target.closest('.tc-surface,.skill-surface');
  if(!surface||e.target.closest(cardSelector+',button,[data-act],input')||dialog.open)return;
  e.preventDefault();
  const skill=canvasKind()==='skill',world=surface.querySelector(skill?'.skill-network':'.tc-world').getBoundingClientRect();
  const zoom=skill?skillZoom:taskCamera.zoom,point={x:(e.clientX-world.left)/zoom,y:(e.clientY-world.top)/zoom};
  clearCanvasWire();pickCardElement(null);
  const menu=document.createElement('div');menu.className='canvas-menu';menu.setAttribute('role','group');menu.setAttribute('aria-label','画布操作');
  menu.innerHTML='<button type="button" value="create">＋ 新建'+(skill?'技能':'任务')+'卡</button>'+
    (skill?'<button value="write">新建文档</button><button value="files">导入文件</button><button value="folder">导入文件夹</button>':'')+
    '<button type="button" value="reset">视图复位</button>';
  document.body.append(menu);canvasMenu=menu;
  menu.style.left=Math.max(0,Math.min(innerWidth-menu.offsetWidth-3,e.clientX))+'px';
  menu.style.top=Math.max(0,Math.min(innerHeight-menu.offsetHeight-3,e.clientY))+'px';
  menu.firstElementChild.focus({preventScroll:true});
  menu.addEventListener('click',event=>{
    const command=event.target.closest('button')?.value;if(!command)return;
    closeCanvasMenu();
    if(command==='reset'){if(skill)scaleSkillCanvas('skill-reset');else handleTaskCanvas('tc-reset');return}
    if(skill&&command!=='create'){
      if(command==='write')SkillInspector.create(skillLevel,point);
      else SkillDocuments.choose(skillLevel,command,{point});
      return;
    }
    if(skill){if(source){source=null;render()}editSkill('')}
    else{if(taskLinkStart){taskLinkStart=null;render()}openDialog(taskLevel?'child':'new',taskLevel||current().main)}
    dialog.querySelector('form').dataset.point=JSON.stringify(point);
  });
});
document.addEventListener('pointerdown',e=>{if(canvasMenu&&!canvasMenu.contains(e.target))closeCanvasMenu()},true);
document.addEventListener('focusin',e=>{if(canvasMenu&&!canvasMenu.contains(e.target))closeCanvasMenu()});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&canvasMenu){e.preventDefault();e.stopImmediatePropagation();closeCanvasMenu();board.querySelector('.tc-surface,.skill-surface')?.focus()}
},true);
window.addEventListener('resize',closeCanvasMenu);
