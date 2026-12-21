'use strict';

// UTF-8 byte budgets deliberately overestimate most text tokenizers. Providers can
// still use smaller windows or count media differently; callers retry at lower tiers.
const budgets=[24000,10000,3200];
const sourceGroups=['folders','entries','intros','albums','photos','walls','uploads','materials'];
const bytes=value=>Buffer.byteLength(JSON.stringify(value),'utf8');

function excerptStart(text,max,at){
  return Math.max(0,Math.min(text.length-max,at-Math.floor(max/4)));
}
function excerpt(text,max,at=0){
  if(text.length<=max)return text;
  const start=excerptStart(text,max,at);
  return (start?'…':'')+text.slice(start,start+max)+(start+max<text.length?'…':'');
}
function ends(text,max){
  if(text.length<=max)return text;
  const half=Math.floor(max/2);
  return text.slice(0,half)+' … '+text.slice(-half);
}
function queryTerms(query){
  const text=query.toLowerCase();
  const words=text.match(/[a-z0-9][a-z0-9._:-]{1,80}/g)||[];
  const han=text.match(/[\p{Script=Han}]+/gu)||[];
  for(const word of han){
    if(word.length<32)words.push(word);
    for(let i=0;i+1<word.length;i++)words.push(word.slice(i,i+2));
  }
  return [...new Set(words)].filter(Boolean).slice(0,90);
}
function ranked(records,query){
  const terms=queryTerms(query);
  return records.map((r,i)=>{
    let score=0,hit=0,best=0;
    for(const term of terms){
      const pos=r.search.indexOf(term);
      if(pos<0)continue;
      const weight=Math.min(30,term.length)*(r.title.includes(term)?4:1);
      score+=weight;
      if(weight>best){hit=pos;best=weight}
    }
    return {r,score,hit,i};
  }).sort((a,b)=>b.score-a.score||a.i-b.i);
}
function dialogueRow(turn){
  // Only retain fields that form the conversation. Renderer metadata, plans,
  // API tokens, and original binary attachments never belong to model history.
  const row={role:turn.role==='assistant'?'assistant':'user'};
  for(const key of ['text','reply','tableInstruction'])if(typeof turn[key]==='string')row[key]=turn[key];
  if(Array.isArray(turn.operations))row.operations=turn.operations.map(o=>({title:o.title,detail:o.detail,sources:o.sources}));
  if(turn.document)row.document={title:turn.document.title,body:turn.document.body,sources:turn.document.sources,fields:turn.document.fields};
  return row;
}
function createWorkspace(context){
  const records=[],bySource=new Map(),counts={};
  function add(group,source,row,title){
    const raw=JSON.stringify(row),record={group,source,row,raw,bytes:Buffer.byteLength(raw,'utf8'),
      search:raw.toLowerCase(),title:String(title||'').slice(0,240).toLowerCase()};
    records.push(record);
    // A read material supersedes its file metadata in a source lookup.
    bySource.set(source,record);
    counts[group]=(counts[group]||0)+1;
    return record;
  }
  const files=new Map();
  function addFile(file){if(file?.source)files.set(file.source,file)}
  addFile(context.avatar);
  for(const row of context.entries)for(const file of row.files)addFile(file);
  for(const row of [...context.intros,...context.photos])addFile(row.file);
  const read=new Set(context.originals),unavailable=new Set(context.unavailableOriginals);
  for(const row of files.values())add('files',row.source,{...row,binaryStatus:unavailable.has(row.source)?'unavailable':read.has(row.source)?'selected':'unread'},row.name);
  if(context.avatar)add('avatar','avatar',context.avatar,context.avatar.name);
  for(const group of sourceGroups){
    for(const row of context[group])add(group,row.source||row.id,row,row.name);
  }
  const turns=context.dialogue.map((turn,i)=>add('dialogue','turn:'+(i+1),dialogueRow(turn),turn.text||turn.reply));
  if(context.templateFields.length)add('template','template:fields',context.templateFields,'模板字段');
  const latest=turns.at(-1);
  const request=[latest.row.text,latest.row.tableInstruction].filter(Boolean).join(' ');
  const query=request.length>1400?request.slice(0,900)+' '+request.slice(-500):request;
  const important=ranked(records.filter(r=>sourceGroups.includes(r.group)),query);
  const history=turns.slice(0,-1);
  const older=ranked(history.slice(0,-4),query).filter(x=>x.score>0);
  return {context,records,bySource,counts,important,turns,older,latest,query};
}
function view(record,maxChars,hit=0){
  if(record.bytes<=maxChars*2)return record.row;
  const {id,name,role}=record.row;
  return {source:record.source,...(id?{id}:{}),...(name?{name:excerpt(name,80)}:{}),...(role?{role}:{}),
    ...(record.group==='materials'&&record.row.incomplete?{incomplete:true}:{}),
    excerpt:excerpt(record.raw,maxChars,hit),offset:excerptStart(record.raw,maxChars,hit),partial:true,length:record.raw.length};
}
function pageLookup(workspace,lookup,maxBytes){
  if(!lookup||typeof lookup!=='object')throw Error('档案检索请求无效。');
  const offset=lookup.offset??0;
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('档案检索位置无效。');
  if(typeof lookup.source==='string'){
    const record=workspace.bySource.get(lookup.source);
    if(!record)throw Error('读取目标超出本轮可检索范围。');
    const start=Math.min(record.raw.length,offset);
    let page=record.raw.slice(start,start+Math.floor(maxBytes/4));
    while(page.length&&bytes(page)>maxBytes-220)page=page.slice(0,Math.floor(page.length*0.8));
    const end=start+page.length;
    return {source:record.source,offset:start,total:record.raw.length,text:page,next:end<record.raw.length?end:null};
  }
  const query=typeof lookup.query==='string'?lookup.query.slice(0,300):'';
  const group=lookup.group||'';
  if(group&&!Object.hasOwn(workspace.counts,group)&&!sourceGroups.includes(group)&&!['files','dialogue','avatar','template'].includes(group))
    throw Error('档案检索类别无效。');
  const items=ranked(workspace.records.filter(r=>group?r.group===group:r.group!=='dialogue'),query);
  const matches=queryTerms(query).length?items.filter(x=>x.score>0):items;
  const result={query:excerpt(query,Math.min(300,Math.floor(maxBytes/18))),group,offset,total:matches.length,results:[],next:null};
  let used=bytes(result)+20;
  for(const item of matches.slice(offset,offset+15)){
    const width=Math.max(60,Math.min(230,Math.floor(maxBytes/10)));
    const value={group:item.r.group,source:item.r.source,name:excerpt(String(item.r.row.name||''),80),
      offset:excerptStart(item.r.raw,width,item.hit),excerpt:excerpt(item.r.raw,width,item.hit)};
    const added=bytes(value)+1;
    if(used+added>maxBytes)break;
    result.results.push(value);used+=added;
  }
  const end=offset+result.results.length;
  result.next=end<matches.length?end:null;
  return result;
}
function project(workspace,tier,lookup=null,notes=[]){
  const limit=budgets[tier],c=workspace.context;
  const payload={currentFolder:c.currentFolder,format:c.format,mode:c.mode,coverage:{total:workspace.counts,shown:{},partial:[]},
    originals:[],unavailableOriginals:[],allowOriginalLookup:c.allowOriginalLookup,templateFields:[],dialogue:[]};
  for(const group of sourceGroups)payload[group]=[];
  let used=0;
  const fit=(group,value,cap)=>{
    const list=payload[group];
    const added=bytes(value)+(list.length?1:0);
    if(used+added>cap)return false;
    list.push(value);
    used+=added;
    return true;
  };
  const compact=Math.floor(limit/18);
  const latest=workspace.latest;
  let lastRow=view(latest,Math.min(1800,compact));
  if(lastRow.partial&&typeof latest.row.text==='string'){
    // Preserve both ends of long current requests; turn:N exposes all of it.
    lastRow={role:latest.row.role,source:latest.source,partial:true,text:ends(latest.row.text,compact)};
    if(latest.row.tableInstruction)lastRow.tableInstruction=ends(latest.row.tableInstruction,Math.floor(compact/2));
  }
  payload.dialogue.push(lastRow);
  if(lookup)payload.lookupResult=pageLookup(workspace,lookup,Math.floor(limit*0.29));
  if(notes.length)payload.researchNotes=notes.slice(-3).map(text=>excerpt(text,Math.min(200,Math.floor(limit/80))));
  if(c.avatar!==undefined)payload.avatar=c.avatar&&view(workspace.bySource.get('avatar'),100);
  const history=workspace.turns.slice(0,-1),older=history.slice(0,-4);
  const anchors=older.length?[older[0],older.at(-1)]:[];
  const old=[...history.slice(-4).reverse().map(r=>({r,hit:0})),...workspace.older,...anchors.map(r=>({r,hit:0}))];
  used=bytes(payload);
  const historyCap=used+limit*.14;
  const showed=new Set();
  for(const {r,hit} of old){
    if(showed.has(r.source))continue;
    if(!fit('dialogue',{...view(r,Math.min(220,Math.floor(limit/70)),hit),source:r.source},historyCap))continue;
    showed.add(r.source);
  }
  payload.dialogue=[...payload.dialogue.slice(1).sort((a,b)=>Number(a.source.slice(5))-Number(b.source.slice(5))),lastRow];
  for(const group of ['originals','unavailableOriginals','templateFields']){
    used=bytes(payload);
    const cap=Math.min(limit*.8,used+limit*.06);
    for(const value of c[group]||[])if(!fit(group,value,cap))break;
    if(payload[group].length<(c[group]||[]).length)payload.coverage.partial.push(group);
  }
  used=bytes(payload);
  const available=limit-used-400;
  const perRecord=Math.max(100,Math.min(2200,Math.floor(available/8)));
  // Prefer sources whose text matches the current question. Give freshly read
  // material its own share so an uninformative filename does not hide evidence.
  const summaries=workspace.important.filter(x=>x.r.group==='materials');
  const selected=new Set();
  const summaryCap=used+Math.max(0,available*.45);
  for(const [candidates,cap] of [[summaries,summaryCap],[workspace.important,limit-300]]){
    for(const x of candidates){
      if(cap-used<25)break;
      if(selected.has(x.r))continue;
      if(!fit(x.r.group,view(x.r,perRecord,x.hit),cap))continue;
      selected.add(x.r);
    }
  }
  for(const group of [...sourceGroups,'dialogue']){
    payload.coverage.shown[group]=payload[group].length;
    if(payload[group].some(v=>v.partial)||payload[group].length<(workspace.counts[group]||0))payload.coverage.partial.push(group);
  }
  return payload;
}
module.exports={budgets,createWorkspace,project,excerpt};
