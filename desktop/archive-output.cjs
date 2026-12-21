'use strict';

const pagePrompt=' 现在用小页交付完整结果。每次只给一页完整 JSON：{page:当前页码,totalOperations:整份方案的总步骤数,next:下一页接续位置或null,reply:"本页新增答复",operations:[本页新增的完整步骤],document:null或{title,body:"本页新增正文",fields:{字段:"新增值"},sources:[]}}。按 outputPage.number、cursor 和已收内容末尾继续，文本按原样拼接，请自带所需换行。保留全部事实、来源和步骤依赖，跨页引用已建立的 new:id。可将一个很长的步骤拆开：先给此步骤及长字段开头，下一页用 append:{step:上页最后一步序号（从1起）,field:"body/text/files/items/members 中的一项",value:该字段新增文字或数组} 补足，补齐后再给后续步骤。每页遵守 targetChars 篇幅，next 用简短、具体且不重复的接续点。整份结果完整时设 next:null。只读或无修改时 totalOperations 为 0。';
const maxPages=30;
const pagedError=()=>Object.assign(Error('模型未能返回完整的分段结果，本轮材料已保留。可以重试，或在 API 设置中切换模型。'),{code:'archive_output_incomplete'});
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function check(value){if(!value)throw pagedError()}

async function collectOutputPages(request,{readOnly,templateFields,allowed}){
  let reply='',document=null,totalOperations=null,cursor=null;
  const operations=[],cursors=new Set();
  for(let number=1;number<=maxPages;number++){
    const last=operations.at(-1);
    const progress={number,cursor,steps:operations.length,totalOperations,
      lastStep:last?{id:last.id,kind:last.kind,action:last.action}:null,
      // A continuation only needs a short suffix and stable creation IDs.
      created:operations.filter(op=>op.action==='create').map(op=>op.id),
      replyEnd:reply.slice(-100),documentTitle:document?.title,bodyEnd:document?.body.slice(-160)};
    let page;
    for(const targetChars of [1400,450,150]){
      try{
        const result=await request({...progress,targetChars},pagePrompt);
        if(result.page===number&&Number.isInteger(result.totalOperations)&&
          (result.next===null||(typeof result.next==='string'&&result.next.trim()&&result.next.length<=200))){
          page=result;break;
        }
      }catch(err){
        if(!['output_length','invalid_output'].includes(err.code))throw err;
      }
    }
    if(!page)throw pagedError();
    check(typeof (page.reply??'')==='string');
    reply+=page.reply??'';check(reply.length<=12000);
    if(!readOnly){
      if(totalOperations===null)totalOperations=page.totalOperations;
      check(totalOperations===page.totalOperations&&totalOperations>=0&&totalOperations<=60);
      if(page.append!=null){
        const {step,field,value}=page.append;
        check(last&&step===operations.length&&['body','text','items','files','members'].includes(field));
        const prior=last.data?.[field];
        if(typeof prior==='string'&&typeof value==='string')last.data[field]=prior+value;
        else{check(Array.isArray(prior)&&Array.isArray(value));last.data[field]=prior.concat(value)}
      }
      check(Array.isArray(page.operations??[])&&(page.operations??[]).every(object));
      operations.push(...(page.operations??[]));
      check(operations.length<=totalOperations);
    }
    if(page.document!=null){
      const part=page.document;
      check(object(part)&&typeof (part.body??'')==='string');
      if(!document){
        check(typeof part.title==='string'&&part.title.trim()&&part.title.length<=120);
        document={title:part.title,body:'',fields:Object.create(null),sources:[]};
      }else check(part.title==null||part.title===document.title);
      document.body+=part.body??'';check(document.body.length<=60000);
      const refs=part.sources??[];
      if(!Array.isArray(refs)||refs.some(id=>!allowed.has(id)))throw Error('模型引用了未选择的来源，请重新生成。');
      document.sources=[...new Set([...document.sources,...refs])];
      check(object(part.fields??{}));
      for(const [key,value] of Object.entries(part.fields??{})){
        check(templateFields.includes(key)&&typeof value==='string');
        document.fields[key]=(document.fields[key]||'')+value;check(document.fields[key].length<=30000);
      }
    }
    if(page.next===null){
      check((readOnly||operations.length===totalOperations)&&reply.trim());
      return {reply,document,operations};
    }
    cursor=page.next.trim();check(!cursors.has(cursor));cursors.add(cursor);
  }
  throw pagedError();
}

module.exports={collectOutputPages};
