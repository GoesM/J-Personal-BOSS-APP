'use strict';
const iconPaths={
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2.25C12.8 12.1 12 12.5 12 14m0 3h.01',
  book:'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5',
  sync:'M20 8a9 9 0 0 0-15-2L3 9m0-6v6h6m-5 7a9 9 0 0 0 15 2l2-3m0 6v-6h-6',
  file:'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 15h5',
  chain:'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2 M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2',
  chevron:'m9 6 6 6-6 6',
  work:'M3 8h18v12H3z M8 8V5h8v3 M3 12q9 5 18 0 M11 14h2',
  archive:'M3 5h18v4H3z M5 9v11h14V9 M10 13h4',
  restore:'M3 11l4-4 4 4 M7 7v7a4 4 0 0 0 4 4h7',
  check:'m5 12 4 4L19 6',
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
function pageHeading(title,subtitle,actions='',summary=null,progressLabel='项目进度'){
  const name='<h1 title="'+h(title)+'">'+h(title)+'</h1>';
  const meta=subtitle?'<p>'+h(subtitle)+'</p>':'';
  const copy=summary?'<div class="project-title-line">'+name+meta+'</div>'+projectProgress(summary,progressLabel):name+meta;
  return '<header class="page-heading'+(summary?' project-heading':'')+'"><div class="page-heading-copy">'+copy+'</div>'+
    (actions?'<div class="page-actions">'+actions+'</div>':'')+'</header>';
}
const progressOrder=['已完成','推进中','阻塞','未开始'];
// Centre each transition on the true boundary. Narrow bands keep a solid core.
function progressTone(counts){
  const colors=['var(--progress-green)','var(--progress-yellow)','var(--progress-red)','var(--progress-gray)'];
  const bands=counts.map((count,i)=>({count,color:colors[i]})).filter(band=>band.count>0);
  if(!bands.length)return '';
  if(bands.length===1)return bands[0].color;
  const total=bands.reduce((sum,band)=>sum+band.count,0);
  const stops=[];
  let cumulative=0;
  for(let i=0;i<bands.length-1;i++){
    const left=bands[i],right=bands[i+1];
    cumulative+=left.count;
    const boundary=100*cumulative/total;
    const blend=Math.min(10,36*Math.min(left.count,right.count)/total);
    stops.push(left.color+' '+(boundary-blend).toFixed(4)+'%',right.color+' '+(boundary+blend).toFixed(4)+'%');
  }
  return 'linear-gradient(90deg,'+stops.join(',')+')';
}
function progressCardStyle(tone,size){
  const dimensions=size?'width:'+size.width+'px;min-height:'+size.height+'px;':'';
  if(!tone)return dimensions?' style="'+dimensions+'"':'';
  return ' data-progress-card style="'+dimensions+'--card-tone:'+tone+'"';
}
function taskProgressTone(counts){
  return progressTone(progressOrder.map(state=>counts[state]));
}
function skillProgressCounts({leaves,exploringLeaves,gaps}){
  return [leaves-exploringLeaves-gaps,exploringLeaves,gaps];
}
function progressTrack(counts){
  const states=progressOrder;
  const breakdown='末级任务：'+states.map(state=>state+' '+counts[state]+' 项').join('，');
  const segments=states.filter(state=>counts[state]).map(state=>
    '<span class="'+taskStateStyles[state]+'" data-state="'+state+'" style="flex-grow:'+counts[state]+'"></span>').join('');
  return '<span class="project-progress-track task-states" style="--track-tone:'+taskProgressTone(counts)+'" title="'+breakdown+'" role="img" aria-label="'+breakdown+'">'+segments+'</span>';
}
function projectProgress({status,counts,total},progressLabel='项目进度'){
  const label='<span class="project-progress-label">'+h(progressLabel)+'</span>';
  if(!total)return '<div class="project-progress" data-state="empty">'+label+'<span>暂无任务</span></div>';
  return '<div class="project-progress" data-state="'+status+'"><span class="project-progress-caption">'+label+
    '<strong class="project-progress-state '+taskStateStyles[status]+'">'+status+'</strong></span>'+
    '<span class="project-progress-measure">'+progressTrack(counts)+
    '<span class="project-progress-count">已完成 <b>'+counts['已完成']+' / '+total+'</b></span></span></div>';
}
function projectHeading(space,actions){
  const summary=taskGraph.projectSummary(space.id);
  const meta=['任务链',summary.total?summary.cardCount+' 张任务卡':'',space.due?projectKind(space)+'截止 '+space.due:'',space.archivedAt?'已归档':'',summary.status==='已完成'?completionLabel(summary.completedAt):''].filter(Boolean).join(' · ');
  return pageHeading(space.name,meta,actions,summary,'任务链进度');
}
