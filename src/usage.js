'use strict';
let usageRange='24h', usageMetric='tokens', usageData=null, usageError='', usageTicket=0;
const rangeLabels={'24h':'近 24 小时','7d':'近 7 天','30d':'近 30 天'};
const metricLabels={tokens:'Token',usd:'估算费用',calls:'调用次数'};
const operationLabels={'archive-turn':'团队档案智能体','archive-extract':'识别档案材料','member-talk':'成员对话',transcribe:'读取成员材料',headers:'识别模板','image-layout':'定位图片填表区域','graph-turn':'画布梳理',test:'连接测试',extract:'整理档案',map:'模板匹配'};
const money=value=>value===0?'$0':'$'+value.toLocaleString('en-US',{maximumFractionDigits:8});
const measure=(metric,value)=>metric==='usd'?money(value):value.toLocaleString('zh-CN');
function bucketLabel(at){
  const date=new Date(at);
  return usageRange==='24h'?date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}):(date.getMonth()+1)+'/'+date.getDate();
}
async function loadUsage(range){
  usageRange=range;usageData=null;usageError='';
  const ticket=++usageTicket, scope=identity();
  render();
  try {
    const result=await api('usage',{...scope,range});
    if(ticket!==usageTicket || view!=='usage' || scope.token!==session.token || scope.active!==session.active)return;
    usageData=result;
  } catch(err){if(ticket!==usageTicket || view!=='usage')return;usageError=err.message}
  render();
}
function unknown(b,metric){return metric==='usd'?b.unknownCost:metric==='tokens'?b.unknownTokens:0}
function chart(buckets){
  const key=usageMetric,unit=metricLabels[key],left=78,right=882,top=16,bottom=153;
  const known=b=>!b.calls || unknown(b,key)<b.calls;
  const max=Math.max(0,...buckets.filter(known).map(b=>b[key])) || (key==='usd'?0.001:1);
  const x=i=>left+i*(right-left)/(buckets.length-1), y=v=>bottom-v/max*(bottom-top);
  const grid=[1,0.5,0].map(r=>'<line x1="'+left+'" x2="'+right+'" y1="'+y(max*r)+'" y2="'+y(max*r)+'"/><text x="'+(left-9)+'" y="'+(y(max*r)+4)+'" text-anchor="end">'+h(measure(key,max*r))+'</text>').join('');
  let path='',connected=false;
  const marks=buckets.map((b,i)=>{
    if(!known(b)){connected=false;return ''}
    path+=(connected?' L':' M')+x(i)+' '+y(b[key]);connected=true;
    return '<circle cx="'+x(i)+'" cy="'+y(b[key])+'" r="'+(b.calls?3.6:2)+'"/>';
  }).join('');
  const labels=[0,1,2,3,4].map(k=>{const i=Math.round(k*(buckets.length-1)/4);return '<text x="'+x(i)+'" y="178" text-anchor="middle">'+bucketLabel(buckets[i].at)+'</text>'}).join('');
  const targets=buckets.map((b,i)=>'<button type="button" data-bucket="'+i+'" aria-label="'+h(detailText(b))+'"></button>').join('');
  return '<div class="meter-plot"><svg viewBox="0 0 910 190" role="img" aria-label="'+unit+'消耗曲线"><g class="plot-grid">'+grid+labels+'</g><path d="'+path+'" class="plot-line"/><g class="plot-marks">'+marks+'</g></svg><div class="plot-targets">'+targets+'</div></div><div class="plot-detail" role="status">'+h(detailText(buckets.at(-1)))+'</div>';
}
function detailText(b){
  const missing=unknown(b,usageMetric),v=b.calls && missing===b.calls?'未知':measure(usageMetric,b[usageMetric]);
  return bucketLabel(b.at)+' 起　·　'+metricLabels[usageMetric]+' '+v+'　·　'+b.calls+' 次调用'+(missing?'　·　'+missing+' 次缺少数据':'');
}
for(const event of ['pointerover','focusin'])document.addEventListener(event,e=>{
  const target=e.target.closest('[data-bucket]');if(!target || !usageData)return;
  document.querySelector('.plot-detail').textContent=detailText(usageData.buckets[Number(target.dataset.bucket)]);
});
function usageView(){
  const controls=Object.entries(rangeLabels).map(([k,v])=>button('usage-range',v,k,k===usageRange?'selected':'')).join('');
  const bar='<div class="bar"><strong>消耗趋势</strong><div class="segments">'+controls+'</div></div>';
  if(!usageData)return bar+'<div class="quiet">'+h(usageError||'正在读取本地用量…')+'</div>';
  const {buckets,recent}=usageData, sum=k=>buckets.reduce((v,b)=>v+b[k],0),calls=sum('calls');
  const metrics=Object.entries(metricLabels).map(([key,label])=>{
    const missing=sum(key==='usd'?'unknownCost':'unknownTokens'),partial=key!=='calls' && missing>0;
    const value=!calls || (partial && missing===calls)?'—':measure(key,sum(key));
    return button('usage-metric','<span>'+label+'</span><strong>'+value+'</strong><small>'+(partial?missing+' 次缺少'+(key==='usd'?'计价数据':'用量'):(key==='tokens'?'输入与输出合计':key==='usd'?'美元 · 按调用时单价':'含连接测试'))+'</small>',key,'metric-option '+(key===usageMetric?'selected':''));
  }).join('');
  const plot=calls?chart(buckets):'<div class="usage-empty">'+uiIcon('activity')+'<strong>这段时间还没有调用</strong><span>使用成员信息智能体，或在 API 设置中测试一次连接后，这里就会出现记录。</span></div>';
  const rows=recent.map(r=>'<tr><td>'+h(new Date(r.at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}))+'</td><td>'+h(operationLabels[r.operation])+'</td><td>'+h(r.model)+'</td><td>'+(r.total===null?'未知':measure('tokens',r.total))+'</td><td>'+(r.usd===null?'未知':money(r.usd))+'</td></tr>').join('');
  return bar+'<div class="usage-body"><div class="metric-grid">'+metrics+'</div>'+plot+'<p class="usage-note">费用按参考单价估算，未计分时折扣。缺少回执或单价的调用会标记为未知。</p></div>'+
    (rows?'<div class="bar recent"><strong>最近调用</strong></div><div class="member-scroll"><table class="members numeric"><thead><tr><th>本地时间</th><th>操作</th><th>模型</th><th>Token</th><th>估算费用</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'');
}
