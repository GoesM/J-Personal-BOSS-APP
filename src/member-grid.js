'use strict';
const memberCollation=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
let memberRowDraft=null;
function sortKey(){return JSON.stringify(['member-sort',session.dir,session.active])}
function memberOrder(){
  try{
    const sort=JSON.parse(localStorage.getItem(sortKey()));
    return sort&&memberColumns().some(f=>f.id===sort.column)&&['asc','desc'].includes(sort.direction)?sort:null;
  }catch{return null}
}
function orderedPeople(sort){
  if(!sort)return model.people;
  return [...model.people].sort((a,b)=>{
    const left=profileValue(a,sort.column),right=profileValue(b,sort.column);
    if(!left||!right)return Number(!left)-Number(!right);
    return memberCollation.compare(left,right)*(sort.direction==='asc'?1:-1);
  });
}
function checkColumnName(name,except){
  if(!name||name.length>80||['技能树',...memberColumns().filter(f=>f.id!==except).map(f=>f.name)].some(n=>n.toLowerCase()===name.toLowerCase()))throw Error('请输入未使用的栏目名称（1–80 字）。');
}
function appendMemberColumn(name){
  checkColumnName(name);
  const field={id:'f-'+uid(),name};model.memberFields.push(field);return field;
}
function rowDraft(){
  return memberRowDraft?.token===session.token&&memberRowDraft.team===session.active?memberRowDraft:null;
}
function gridCell(person,column,draft){
  const value=profileValue(person,column.id),key=column.id;
  const attrs=' data-cell="'+h(key)+'" aria-label="'+h((draft?'新成员':person.name)+' · '+column.name)+'"';
  let control;
  if(key==='gender'||key==='status'){
    const list=key==='status'?statusChoices:genderChoices;
    control='<select'+attrs+(key==='status'&&!draft?' data-person-status="'+h(person.id)+'"':'')+'>'+
      options([...(key==='gender'&&!value?[['','请选择']]:[]),...list.map(s=>[s,s])],value)+'</select>';
  }else if(key==='note')control='<textarea rows="1"'+attrs+'>'+h(value)+'</textarea>';
  else control='<input type="text"'+attrs+' value="'+h(value)+'"'+(key==='name'?' maxlength="80"':'')+(draft&&key==='name'?' placeholder="输入姓名"':'')+'>';
  return '<td><div class="grid-value">'+(key==='name'&&!draft?memberAvatar(person):'')+control+'</div></td>';
}
function gridLayout(){
  const stored=model.memberGridLayout||{},middle=memberColumns().slice(2).map(c=>c.id);
  const order=[...new Set([...(Array.isArray(stored.order)?stored.order:[]),...middle])].filter(id=>middle.includes(id));
  return {order,hidden:(Array.isArray(stored.hidden)?stored.hidden:[]).filter(id=>id!=='status'&&order.includes(id))};
}
function saveGridLayout(layout,focus){
  const port=board.querySelector('.member-grid').parentElement,{scrollTop,scrollLeft}=port;
  model.memberGridLayout=layout;
  if(layout.hidden.includes(memberOrder()?.column))localStorage.removeItem(sortKey());
  save();render();
  const table=board.querySelector('.member-grid');
  table.parentElement.scrollTo(scrollLeft,scrollTop);
  (table.querySelector('[data-sort="'+CSS.escape(focus)+'"]')||table.querySelector('[data-sort=name]')).focus({preventScroll:true});
}
function moveGridColumn(from,to,after){
  const layout=gridLayout();
  if(from===to||![from,to].every(id=>layout.order.includes(id)&&!layout.hidden.includes(id)))return;
  layout.order.splice(layout.order.indexOf(from),1);
  layout.order.splice(layout.order.indexOf(to)+Number(after),0,from);
  saveGridLayout(layout,from);
}
function openColumnMenu(th,x,y){
  const menu=board.querySelector('#column-menu'),key=th.dataset.column,layout=gridLayout();
  const names=new Map(memberColumns().map(c=>[c.id,c.name])),visible=layout.order.filter(id=>!layout.hidden.includes(id));
  const pos=visible.indexOf(key);
  const item=(act,title,id='')=>'<button type="button" data-option="'+act+'" data-key="'+h(id)+'">'+h(title)+'</button>';
  const moves=(pos>0?item('left','左移一列',visible[pos-1]):'')+(pos>=0&&pos+1<visible.length?item('right','右移一列',visible[pos+1]):'')+
    (pos>=0&&key!=='status'?item('hide','隐藏此列'):'');
  menu.innerHTML='<section class="column-actions"><strong>'+h(names.get(key)||'档案')+'</strong>'+moves+'</section>'+
    '<section><button type="button" data-option="restore" '+(layout.hidden.length?'':'disabled')+'>恢复隐藏列<span>'+layout.hidden.length+'　›</span></button></section>'+
    '<section>'+item('fields','管理信息栏目')+'</section>';
  menu.onclick=e=>{
    const b=e.target.closest('[data-option]');if(!b)return;
    const action=b.dataset.option,id=b.dataset.key;
    menu.hidePopover();
    if(action==='restore'){restoreColumns(key,layout,names);return}
    if(action==='fields'){void perform('fields');return}
    if(action==='left'||action==='right'){moveGridColumn(key,id,action==='right');return}
    layout.hidden.push(key);saveGridLayout(layout,key);
  };
  menu.showPopover();
  menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px';
  menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px';
  menu.querySelector('button:not(:disabled)').focus({preventScroll:true});
}
function restoreColumns(key,layout,names){
  const p=startPanel('restore-columns'),selected=new Set();
  pane('恢复隐藏列','<input type="search" id="column-search" aria-label="搜索隐藏列" placeholder="搜索列名称"><div class="restore-list"></div>',
    memberBtn('dismiss','取消')+'<button type="button" id="restore-selected" class="primary" disabled>恢复所选列</button>');
  const search=dialog.querySelector('#column-search'),list=dialog.querySelector('.restore-list'),apply=dialog.querySelector('#restore-selected');
  function filter(){
    const query=search.value.trim().toLocaleLowerCase();
    list.innerHTML=layout.order.filter(id=>layout.hidden.includes(id)&&names.get(id).toLocaleLowerCase().includes(query)).map(id=>
      '<label><input type="checkbox" value="'+h(id)+'" '+(selected.has(id)?'checked':'')+'> '+h(names.get(id))+'</label>').join('')||'<p>没有匹配的隐藏列</p>';
  }
  list.onchange=e=>{if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value);
    apply.disabled=!selected.size;apply.textContent=selected.size?'恢复所选列（'+selected.size+'）':'恢复所选列'};
  apply.onclick=()=>{if(!selected.size||!validPanel(p))return;
    layout.hidden=layout.hidden.filter(id=>!selected.has(id));dialog.close();panel=null;saveGridLayout(layout,key)};
  search.oninput=filter;filter();search.focus();
}
document.addEventListener('contextmenu',e=>{
  const th=e.target.closest('.member-grid th');if(!th)return;
  e.preventDefault();openColumnMenu(th,e.clientX,e.clientY);
});
document.addEventListener('keydown',e=>{
  const th=e.target.closest?.('.member-grid th');
  if(th&&(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))){
    e.preventDefault();const r=th.getBoundingClientRect();openColumnMenu(th,r.left,r.bottom);
  }
});
let draggedHeader=null;
function clearColumnDrag(){
  draggedHeader=null;
  board.querySelectorAll('.drop-left,.drop-right').forEach(el=>el.classList.remove('drop-left','drop-right'));
}
document.addEventListener('dragstart',e=>{
  const b=e.target.closest('.member-grid [draggable=true]');if(!b)return;
  draggedHeader=b;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',b.textContent);
});
function columnDropTarget(e){
  const th=e.target.closest('.member-grid th');
  if(!draggedHeader?.isConnected||!th?.querySelector('[draggable=true]')||th.dataset.column===draggedHeader.dataset.sort)return;
  const rect=th.getBoundingClientRect();
  return {th,after:e.clientX>rect.left+rect.width/2};
}
document.addEventListener('dragover',e=>{
  if(!draggedHeader)return;
  board.querySelectorAll('.drop-left,.drop-right').forEach(el=>el.classList.remove('drop-left','drop-right'));
  const hit=columnDropTarget(e);if(!hit)return;e.preventDefault();e.dataTransfer.dropEffect='move';
  hit.th.classList.add(hit.after?'drop-right':'drop-left');
});
document.addEventListener('drop',e=>{
  if(!draggedHeader)return;
  const hit=columnDropTarget(e),from=draggedHeader.dataset.sort;clearColumnDrag();
  if(hit){e.preventDefault();moveGridColumn(from,hit.th.dataset.column,hit.after)}
});
document.addEventListener('dragend',clearColumnDrag);
function memberGrid(){
  const layout=gridLayout(),all=new Map(memberColumns().map(c=>[c.id,c]));
  const columns=['name','gender',...layout.order.filter(id=>!layout.hidden.includes(id))].map(id=>all.get(id)),sort=memberOrder(),draft=rowDraft();
  const head=columns.map(c=>{
    const dir=sort?.column===c.id?sort.direction:'';
    return '<th scope="col" data-column="'+h(c.id)+'" aria-sort="'+(dir==='asc'?'ascending':dir==='desc'?'descending':'none')+'"><button type="button" draggable="'+layout.order.includes(c.id)+'" data-sort="'+h(c.id)+'" title="单击排序 · 拖动中间列换位 · 右键管理显示列">'+h(c.name)+'<span aria-hidden="true">'+(dir==='asc'?'↑':dir==='desc'?'↓':'↕')+'</span></button></th>';
  }).join('');
  const rows=orderedPeople(sort).map(p=>'<tr data-grid-id="'+h(p.id)+'">'+columns.map(c=>gridCell(p,c,false)).join('')+'<td class="grid-actions">'+memberBtn('profile','个人档案',p.id)+'</td></tr>').join('');
  const newRow=draft?'<tr class="grid-draft" data-grid-draft>'+columns.map(c=>gridCell(draft.person,c,true)).join('')+
    '<td class="grid-actions"><button type="button" data-grid="save" class="primary">保存</button><button type="button" data-grid="cancel">取消</button></td></tr>':'';
  return '<div class="grid-toolbar"><strong>成员档案 <small>'+model.people.length+' 人</small></strong><div class="tools"><button data-grid="row">＋ 行</button><button data-grid="column">＋ 列</button></div></div>'+
    '<div class="column-entry" hidden><label>新列名称 <input maxlength="80" placeholder="例如：入组日期"></label><button data-grid="column-save" class="primary">添加列</button><button data-grid="column-cancel">取消</button></div>'+
    '<div class="member-scroll"><table class="members member-grid"><thead><tr>'+head+'<th scope="col" tabindex="0" data-column="profile" title="右键恢复隐藏列">档案</th></tr></thead><tbody>'+rows+newRow+'</tbody></table></div>'+
    '<div popover id="column-menu" aria-label="表头操作"></div><div class="grid-foot">'+(draft?'填写姓名和性别后保存新行。':(rows?'单击单元格编辑；拖动表头换位，右键隐藏或恢复列。':'点击「＋ 行」添加第一位成员。'))+button('person-new','完整录入')+'</div>';
}
function setCell(person,key,value){
  if(key==='name'&&!value.trim())throw Error('姓名不能为空。');
  if(key==='gender'&&!genderChoices.includes(value))throw Error('请选择性别。');
  if(key==='status'&&!statusChoices.includes(value))throw Error('请选择在队状态。');
  if(key.startsWith('f-')){if(value)person.info[key]=value;else delete person.info[key]}
  else person[key]=value;
}
function reorderGrid(){
  const tbody=board.querySelector('.member-grid tbody');
  if(!tbody)return;
  const rows=new Map([...tbody.querySelectorAll('[data-grid-id]')].map(row=>[row.dataset.gridId,row]));
  let place=tbody.firstElementChild;
  for(const p of orderedPeople(memberOrder())){
    const row=rows.get(p.id);if(!row)continue;
    if(row!==place)tbody.moveBefore(row,place);
    place=row.nextElementSibling;
  }
}
document.addEventListener('click',e=>{
  const order=e.target.closest('button[data-sort]'),action=e.target.closest('[data-grid]')?.dataset.grid;
  if(view!=='people'||(!order&&!action))return;
  if(order){
    const last=memberOrder(),key=order.dataset.sort,dir=last?.column!==key?'asc':last.direction==='asc'?'desc':null;
    if(dir)localStorage.setItem(sortKey(),JSON.stringify({column:key,direction:dir}));else localStorage.removeItem(sortKey());
    render();board.querySelector('[data-sort="'+CSS.escape(key)+'"]').focus();return;
  }
  const field=board.querySelector('.column-entry'),input=field.querySelector('input');
  if(action==='column'){field.hidden=false;input.focus();return}
  if(action==='column-cancel'){field.hidden=true;input.value='';return}
  if(action==='column-save'){
    try{
      const col=appendMemberColumn(input.value.trim());save();render();
      board.querySelector('[data-sort="'+col.id+'"]').scrollIntoView({block:'nearest',inline:'nearest'});
    }catch(err){notify(err.message);input.focus()}return;
  }
  if(action==='row'){
    if(!rowDraft())memberRowDraft={team:session.active,token:session.token,person:{id:uid(),name:'',gender:'',status:'在队',note:'',skills:[],info:{}}};
    render();board.querySelector('[data-grid-draft] [data-cell=name]').focus();return;
  }
  if(action==='cancel'){memberRowDraft=null;render();return}
  if(action==='save'&&rowDraft()){
    const p=rowDraft().person;p.name=p.name.trim();
    if(!p.name||!genderChoices.includes(p.gender)){
      notify('新成员需要姓名和性别');board.querySelector('[data-grid-draft] [data-cell="'+(p.name?'gender':'name')+'"]').focus();return;
    }
    model.people.push(p);save();memberRowDraft=null;render();notify('已添加成员');return;
  }
});
document.addEventListener('input',e=>{
  if(!e.target.closest('[data-grid-draft]')||!rowDraft())return;
  const key=e.target.dataset.cell;if(!key)return;
  const p=rowDraft().person;
  if(key.startsWith('f-')){if(e.target.value)p.info[key]=e.target.value;else delete p.info[key]}
  else p[key]=e.target.value;
});
document.addEventListener('change',e=>{
  const el=e.target,key=el.dataset.cell,row=el.closest('[data-grid-id]');
  if(!key||!row)return;
  const p=model.people.find(p=>p.id===row.dataset.gridId);if(!p)return;
  const value=key==='name'?el.value.trim():el.value;
  if(value===profileValue(p,key)){el.value=value;return}
  try{setCell(p,key,value);save()}catch(err){el.value=profileValue(p,key);notify(err.message);return}
  el.value=value;
  if(key==='name'){
    const avatar=row.querySelector('.member-avatar');if(avatar){avatar.outerHTML=memberAvatar(p);queueAvatarRefresh()}
    row.querySelectorAll('[data-cell]').forEach(cell=>cell.setAttribute('aria-label',p.name+' · '+memberColumns().find(f=>f.id===cell.dataset.cell).name));
  }
  if(memberOrder()?.column===key)requestAnimationFrame(reorderGrid);
});
document.addEventListener('keydown',e=>{
  const el=e.target;if(e.isComposing||e.keyCode===229||!el.closest?.('.member-grid,.column-entry'))return;
  if(el.closest('.column-entry')&&el.tagName==='INPUT'){
    if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();board.querySelector('[data-grid="'+(e.key==='Enter'?'column-save':'column-cancel')+'"]').click()}return;
  }
  if(!el.dataset.cell)return;
  if(e.key==='Escape'){
    if(el.closest('[data-grid-draft]')){board.querySelector('[data-grid="cancel"]').click();return}
    const person=model.people.find(p=>p.id===el.closest('tr').dataset.gridId);
    el.value=profileValue(person,el.dataset.cell);el.blur();return;
  }
  if(e.key!=='Enter'||e.shiftKey&&el.tagName==='TEXTAREA'||el.tagName==='SELECT')return;
  e.preventDefault();
  if(el.closest('[data-grid-draft]')){board.querySelector('[data-grid="save"]').click();return}
  const next=el.closest('tr')[e.shiftKey?'previousElementSibling':'nextElementSibling'];
  if(next)next.querySelector('[data-cell="'+CSS.escape(el.dataset.cell)+'"]').focus();else el.blur();
});

function highlightGridCell(e){
  const cell=e.target.closest?.('.member-grid td,.member-grid th');
  if(!cell)return;
  const table=cell.closest('table');
  if(cell.classList.contains('grid-current'))return;
  table.querySelectorAll('.grid-axis,.grid-current').forEach(el=>el.classList.remove('grid-axis','grid-current'));
  cell.parentElement.classList.add('grid-axis');
  for(const row of table.rows)row.cells[cell.cellIndex]?.classList.add('grid-axis');
  cell.classList.add('grid-current');
}
document.addEventListener('focusin',highlightGridCell);
document.addEventListener('pointerdown',highlightGridCell);
