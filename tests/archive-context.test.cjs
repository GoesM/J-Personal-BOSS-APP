'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {archiveTurn,extractArchiveMaterial}=require('../desktop/archive-agent.cjs');
const config={base:'https://fixture.invalid',model:'test',key:'unused'};
const empty={folders:[],entries:[],albums:[],photos:[],walls:[],intros:[],files:[]};
const turn={format:'md',mode:'write',refs:[],dialogue:[{role:'user',text:'整理材料'}]};
function mock(call){
  return async (_url,options)=>{
    const body=JSON.parse(options.body),message=body.messages[1].content;
    const payload=JSON.parse(typeof message==='string'?message:message[0].text);
    return call(payload,body);
  };
}
function complete(answer,reason='stop'){
  return Response.json({choices:[{finish_reason:reason,message:{content:JSON.stringify(answer)}}]});
}
function tooLong(){
  return Response.json({error:{code:'context_length_exceeded'}},{status:400});
}
const file={id:'paper',name:'项目报告.pdf',mime:'application/pdf',size:2048};
const row={id:'one',name:'报告',body:'已验收',files:[file.id]};
const archive={...empty,entries:[row,{...row,id:'hidden',name:'未授权名称',files:['secret']}],files:[file,{...file,id:'secret'}]};

test('both modes use the same scoped budgeted search and can read a later segment',async()=>{
  const entries=Array.from({length:220},(_,i)=>({id:'r'+i,name:'成果 '+i,body:'例行验收资料。'.repeat(165),files:[]}));
  entries.at(-1).body+=' 编号 CERT-8927；金额待核。附录另补。';
  const hidden={...row,id:'hidden',name:'绝不能发送的档案',files:[]};
  const source='entry:r219';
  const dialogue=[{role:'user',text:'对外统一用云帆组的署名。'},...Array.from({length:80},(_,i)=>({
    role:'assistant',reply:'早先回复 '+i,document:{title:'旧稿件',body:'这是一份过去的长文稿'.repeat(440)}
  })),{role:'user',text:'请核实 CERT-8927，沿用云帆组署名。'}];
  for(const mode of ['write','maintain']){
    const calls=[];
    await archiveTurn(config,{...empty,entries:[...entries,hidden]},{
      ...turn,mode,dialogue,refs:entries.map(r=>'entry:'+r.id)
    },mock((p,raw)=>{
      const serialized=JSON.stringify(p);assert.ok(Buffer.byteLength(serialized)<=24000);
      assert.ok(!serialized.includes(hidden.name));assert.ok(!serialized.includes('这是一份过去的长文稿'.repeat(40)));
      assert.equal(p.coverage.total.entries,220);assert.ok(p.coverage.partial.includes('entries'));
      calls.push(p);
      if(calls.length===1){
        assert.ok(p.entries.some(x=>x.source===source));assert.equal(p.dialogue.at(-1).text,dialogue.at(-1).text);
        return complete({lookup:{query:'CERT-8927',group:'entries'}});
      }
      if(calls.length===2){
        assert.equal(p.lookupResult.results[0].source,source);assert.match(p.lookupResult.results[0].excerpt,/金额待核/);
        return complete({lookup:{source,offset:800,note:'CERT-8927 出自 entry:r219'}});
      }
      assert.equal(p.lookupResult.offset,800);assert.match(p.lookupResult.text,/CERT-8927/);
      assert.match(p.researchNotes.join(' '),/entry:r219/);assert.ok(raw.max_tokens>0);
      return complete({reply:'已核对。'});
    }));
    assert.equal(calls.length,3);
  }
});

test('input overflow shrinks both input and output reserve automatically; only length errors retry',async()=>{
  const entries=Array.from({length:200},(_,i)=>({id:'e'+i,name:'材料'+i,body:'说明 '.repeat(250),files:[]}));
  const input={...turn,mode:'maintain',refs:entries.map(r=>'entry:'+r.id)};
  const sizes=[],outputs=[];
  const result=await archiveTurn(config,{...empty,entries},input,mock((p,b)=>{
    sizes.push(Buffer.byteLength(JSON.stringify(p)));outputs.push(b.max_tokens);
    return sizes.length<=2?tooLong():complete({reply:'已核实'});
  }));
  assert.equal(result.reply,'已核实');
  assert.ok(sizes[0]>sizes[1]&&sizes[1]>sizes[2]);assert.ok(outputs[0]>outputs[1]&&outputs[1]>outputs[2]);
  let calls=0;
  await assert.rejects(archiveTurn(config,empty,turn,mock(()=>{calls++;return complete({},'content_filter')})),/过滤/);
  assert.equal(calls,1);
  let attempts=0;
  await assert.rejects(archiveTurn(config,empty,turn,mock(()=>{attempts++;return tooLong()})),/自动压缩/);
  assert.equal(attempts,3);
  calls=0;
  await archiveTurn(config,empty,turn,mock((_p,body)=>{
    if(++calls===1)return complete({},'length');
    assert.match(body.messages[0].content,/精简表述/);
    return complete({reply:'已精简。'});
  }));
  assert.equal(calls,2);
});

test('originals are obtained only from authorized sources and requested without side effects',async()=>{
  for(const mode of ['maintain','write']){
    const input={...turn,mode,refs:['entry:one'],allowOriginalLookup:true};
    const result=await archiveTurn(config,archive,input,mock(()=>complete({
      needOriginals:['file:paper','file:paper'],operations:[{kind:'entry',action:'delete',id:'one'}],
      document:{title:'未审阅原件',body:'不可先输出'}
    })));
    assert.deepEqual(result,{reply:'',operations:[],document:null,needOriginals:['paper']});
    await assert.rejects(archiveTurn(config,archive,input,mock(()=>complete({needOriginals:['file:secret']}))),/已选档案范围/);
    await assert.rejects(archiveTurn(config,archive,input,mock(()=>complete({lookup:{source:'file:secret'}}))),/可检索范围/);
    for(const overrides of [{allowOriginalLookup:false},{unavailableOriginals:['paper']},{originals:['paper']}]){
      let reads=0;
      const output=await archiveTurn(config,archive,{...input,...overrides},mock(p=>{
        if(overrides.unavailableOriginals)assert.deepEqual(p.unavailableOriginals,['file:paper']);
        if(++reads===1)return complete({needOriginals:['file:paper']});
        return complete({reply:'根据当前资料可以确认验收情况。'});
      }));
      assert.equal(reads,2);assert.ok(!output.needOriginals);
    }
  }
});

test('maintenance can draft alongside a review; writing strips mutations and ordinary Q&A creates neither',async()=>{
  const input={...turn,refs:['entry:one']};
  const answer={reply:'已拟好。',document:{title:'简介',body:'已验收',sources:['entry:one']},
    operations:[{kind:'entry',action:'edit',id:'one',data:{body:'审核通过'},sources:['entry:one']}]};
  for(const mode of ['write','maintain']){
    const result=await archiveTurn(config,archive,{...input,mode},mock(()=>complete(answer)));
    assert.equal(result.document.body,'已验收');assert.equal(!!result.proposal,mode==='maintain');
    const chat=await archiveTurn(config,archive,{...input,mode},mock(()=>complete({reply:'已验收'})));
    assert.deepEqual(chat,{reply:'已验收',operations:[],document:null});
  }
  assert.equal(archive.entries[0].body,'已验收');
});

test('read-only extraction splits an oversize piece and covers all of its bytes',async()=>{
  const data='原件 proof-ID 4927\n'.repeat(170),parts=[];
  let calls=0;
  const digest=await extractArchiveMaterial(config,{mode:'write',material:{id:'upload:d',name:'原件.txt',text:data}},
    mock(p=>{
      calls++;
      if(p.text.length>900)return tooLong();
      parts.push(p.text);
      return complete({facts:['第 '+parts.length+' 段'],uncertainties:[]});
    }));
  assert.ok(calls>parts.length);assert.equal(parts.join(''),data);assert.match(digest.text,/第 4 段/);
});

test('truncated final output resumes with complete numbered pages, including step dependencies and draft fields',async()=>{
  const input={...turn,mode:'maintain',refs:['entry:one'],fields:['简介']},calls=[];
  const result=await archiveTurn(config,archive,input,mock((p,raw)=>{
    calls.push({page:p.outputPage,max:raw.max_tokens});
    if(!p.outputPage||calls.length===3)return complete({reply:'丢弃截断内容'},'length');
    const {number,cursor,created}=p.outputPage;
    if(number===1){
      assert.equal(p.outputPage.targetChars,450);
      return complete({page:1,totalOperations:2,next:'续写履历部分',reply:'已核对。',
        operations:[{kind:'folder',action:'create',id:'new:f',data:{name:'年度履历'}}],
        document:{title:'汇报',body:'第一段\n',fields:{简介:'本年度'},sources:['entry:one']}});
    }
    if(number===2){
      assert.deepEqual(created,['new:f']);
      assert.equal(cursor,'续写履历部分');
      if(calls.length===5)return tooLong();
      if(calls.length===6)return complete({operations:[{kind:'wall',action:'delete',id:'discarded'}]},'length');
      assert.equal(p.outputPage.targetChars,450);
      return complete({page:2,totalOperations:2,next:'补最后一句',reply:'',
        operations:[{kind:'entry',action:'create',id:'new:e',data:{name:'年度成果',body:'上篇',folder:'new:f'}}],
        document:{body:'第二段',fields:{简介:'成果'},sources:['entry:one']}});
    }
    assert.deepEqual(created,['new:f','new:e']);assert.equal(cursor,'补最后一句');
    return complete({page:3,totalOperations:2,next:null,append:{step:2,field:'body',value:'及下篇'}});
  }));
  assert.ok(calls[1].max>calls[0].max);assert.equal(result.reply,'已核对。');
  assert.deepEqual(result.document,{title:'汇报',body:'第一段\n第二段',fields:{简介:'本年度成果'},sources:['entry:one']});
  assert.equal(result.proposal.steps[1].data.body,'上篇及下篇');
  assert.equal(result.proposal.steps[1].data.folder,'new:f');assert.equal(result.operations.length,2);
});

test('paged output with a missing step, repeated cursor, or consistently truncated small pages never yields a partial plan',async()=>{
  const input={...turn,mode:'maintain'};
  for(const fault of ['missing','repeated','truncated','filter']){
    let calls=0;
    await assert.rejects(archiveTurn(config,empty,input,mock(p=>{
      calls++;
      if(!p.outputPage||fault==='truncated')return complete({},'length');
      if(fault==='filter')return complete({},'content_filter');
      return complete({page:p.outputPage.number,totalOperations:1,next:fault==='missing'?null:'同一点',reply:'局部结果'});
    })),{code:fault==='filter'?'content_filter':'archive_output_incomplete'});
    assert.ok(calls>=3&&calls<=5);
  }
});

test('paged writing enforces read-only and validates document sources at each page',async()=>{
  for(const source of ['entry:one','entry:hidden']){
    const pending=archiveTurn(config,archive,{...turn,refs:['entry:one']},mock(p=>{
      if(!p.outputPage)return complete({},'length');
      return complete({page:1,totalOperations:1,next:null,reply:'请核对草稿',
        operations:[{kind:'entry',action:'delete',id:'one'}],document:{title:'草稿',body:'一页',sources:[source]}});
    }));
    if(source==='entry:hidden')await assert.rejects(pending,/未选择的来源/);
    else {const result=await pending;assert.deepEqual(result.operations,[]);assert.ok(!result.proposal)}
  }
});

test('partially read material is identified to the model and puts a server-side hold on writes',async()=>{
  const input={...turn,mode:'maintain',refs:[],uploads:[{id:'upload:f',name:'样图.png'}],
    materials:[{id:'upload:f',name:'样图.png',text:'待核对事实',incomplete:true}]};
  const output=await archiveTurn(config,empty,input,mock((p,b)=>{
    assert.ok(p.materials[0].incomplete);assert.match(b.messages[0].content,/尚未完整识别/);
    return complete({reply:'已整理。',operations:[{kind:'album',action:'create',id:'new:a',data:{name:'成果'}}],
      document:{title:'核对稿',body:'尚待核对',sources:['upload:f']}});
  }));
  assert.equal(output.proposal,undefined);assert.deepEqual(output.operations,[]);
  assert.match(output.reply,/样图.png/);assert.match(output.reply,/已暂停档案写入/);
  assert.equal(output.document.title,'核对稿');
});
