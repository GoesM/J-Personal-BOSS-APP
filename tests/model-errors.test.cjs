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
