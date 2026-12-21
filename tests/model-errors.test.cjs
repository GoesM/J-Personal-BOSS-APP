'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {complete}=require('../desktop/member-agent.cjs');

const config={base:'https://example.invalid',model:'mock-model',key:'secret-key'};
const usage={completion_tokens:8,prompt_tokens:3};
const reply=choice=>Response.json({choices:[choice],usage});

test('different incomplete replies identify the cause and account for the call once',async()=>{
  const cases=[
    [{finish_reason:'length'},'output_length',/长度上限/],
    [{finish_reason:'content_filter'},'content_filter',/过滤规则/],
    [{finish_reason:'stop',message:{refusal:'private material'}},'refusal',/拒绝/],
    [{message:{content:'{}'}},'missing_finish_reason',/未返回结束标记/],
    [{finish_reason:'tool_calls'},'unexpected_finish_reason',/tool_calls/],
    [{finish_reason:'stop',message:{content:'private material'}},'invalid_output',/JSON 对象/]
  ];
  for(const [choice,code,expected] of cases){
    const calls=[];
    await assert.rejects(complete({...config,recordUsage:u=>calls.push(u)},'prompt',{},async()=>reply(choice)),err=>{
      assert.equal(err.code,code);assert.match(err.message,expected);assert.match(err.message,/mock-model/);
      assert.doesNotMatch(err.message,/private material|secret-key/);return true;
    });
    assert.deepEqual(calls,[usage]);
  }
});

test('HTTP attachment errors list filenames while withholding provider message and file contents',async()=>{
  const file={filename:'证书.pdf',file_data:'data:application/pdf;base64,QUJD'};
  const send=async()=>Response.json({error:{message:'private material and secret-key'}},{status:415});
  await assert.rejects(complete(config,'prompt',{},send,[],[file],{attachmentNames:['合照.png','证书.pdf']}),err=>{
    assert.equal(err.code,'attachment_rejected');assert.match(err.message,/415/);
    assert.match(err.message,/合照\.png/);assert.match(err.message,/证书\.pdf/);
    assert.doesNotMatch(err.message,/private material|secret-key|QUJD/);return true;
  });
  const filtered=async()=>Response.json({error:{code:'content_policy_violation'}},{status:400});
  await assert.rejects(complete(config,'prompt',{},filtered,[],[file]),{code:'content_filter'});
});

test('transport, wire-format and valid replies are distinguished without replaying the request',async()=>{
  const cases=[
    [async()=>{throw new TypeError('private material')},'network'],
    [async()=>{throw new DOMException('private material','TimeoutError')},'timeout'],
    [async()=>new Response('private material',{status:200}),'invalid_response']
  ];
  for(const [provider,code] of cases){
    let calls=0;
    const send=(...args)=>{calls++;return provider(...args)};
    await assert.rejects(complete(config,'prompt',{},send),err=>err.code===code&&!err.message.includes('private material'));
    assert.equal(calls,1);
  }
  const send=async()=>reply({finish_reason:'stop',message:{content:'{"ok":true}'}});
  assert.deepEqual(await complete(config,'prompt',{},send),{ok:true});
});
test('per-call output allowance reaches the service and common context errors remain private',async()=>{
  const send=async(_,request)=>{
    assert.equal(JSON.parse(request.body).max_tokens,540);
    return Response.json({error:{message:"This model's maximum context length is 4096. private material"}},{status:400});
  };
  await assert.rejects(complete(config,'prompt',{},send,[],[],{maxTokens:540}),e=>e.code==='context_length'&&!e.message.includes('private material'));
});

test('a model output ceiling is negotiated once without replaying unrelated failures',async()=>{
  const cfg={...config},sent=[];
  const provider=async(_,wire)=>{
    sent.push(JSON.parse(wire.body).max_tokens);
    if(sent.length===1)return Response.json({error:{param:'max_tokens',message:'The valid range of max_tokens is [1, 2048].'}},{status:400});
    return reply({finish_reason:'stop',message:{content:'{"ok":true}'}});
  };
  await complete(cfg,'p',{},provider,[],[],{maxTokens:8192});
  await complete(cfg,'p',{},provider,[],[],{maxTokens:4096});
  assert.deepEqual(sent,[8192,2048,2048]);
  const reject=async()=>Response.json({error:{param:'max_tokens',message:'max_tokens is too high: private material'}},{status:422});
  await assert.rejects(complete({...config},'p',{},reject),e=>e.code==='output_budget'&&!e.message.includes('private material'));
  const context=async()=>Response.json({error:{param:'max_tokens',message:'Maximum context length exceeded, including max_tokens; maximum is 2048.'}},{status:400});
  await assert.rejects(complete({...config},'p',{},context),{code:'context_length'});
});
