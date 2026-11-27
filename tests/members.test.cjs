'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {Library,filename,emptyTeam}=require('../desktop/library.cjs');
const {prepare,settingsFile}=require('../desktop/member-agent.cjs');

test('v1 archives retain people, skills and notes, allow old gaps, and require gender on new members',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-migrate-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const db=new DatabaseSync(path.join(dir,filename));
  db.exec("PRAGMA application_id=1247030340;PRAGMA user_version=1;CREATE TABLE teams(id TEXT PRIMARY KEY,name TEXT,revision INTEGER,model TEXT);CREATE TABLE library_settings(key TEXT PRIMARY KEY,value TEXT)");
  const old=emptyTeam();old.skills={qa:'质量验证'};old.edges=[];delete old.skillEdges;delete old.memberFields;old.people.push({id:'p',name:'旧成员',skills:['qa'],note:'原备注'});
  db.prepare('INSERT INTO teams VALUES (?,?,?,?)').run('team','测试',1,JSON.stringify(old));db.close();
  const lib=new Library(dir);
  try{
    const s=lib.state(),p=s.model.people[0];assert.deepEqual(p,{...old.people[0],status:'在队',gender:'',info:{}});
    const backup=fs.readdirSync(dir).find(f=>f.endsWith('.bak'));assert.ok(backup);
    const copy=new DatabaseSync(path.join(dir,backup));assert.equal(copy.prepare('PRAGMA user_version').get().user_version,1);copy.close();
    s.model.memberFields.push({id:'f-phone',name:'手机号'});
    p.info['f-phone']='001';s.revision=lib.update('save',s).revision;
    s.model.people.push({...p,id:'new'});assert.throws(()=>lib.update('save',s),/性别/);
    s.model.people.pop();p.gender='女';s.revision=lib.update('save',s).revision;
    p.gender='';assert.throws(()=>lib.update('save',s),/性别/);
  }finally{lib.close()}
});
test('member planner validates sources, reuses columns and respects the new-column policy',async()=>{
  const m=emptyTeam();m.people.push({name:'不应发出'});m.memberFields=[{id:'f-code',name:'学号'}];
  const config={base:'https://example.invalid',model:'test',key:'fixture'};
  const instructions='组别缺失填甲组';
  const cell=(field,value,source,quote,mode='set')=>({field,value,source,quote,mode});
  const send=async(_url,opts)=>{
    assert.ok(!opts.body.includes('不应发出'));
    const payload=JSON.parse(JSON.parse(opts.body).messages[1].content);
    assert.equal(payload.instructions,instructions);
    const result=payload.headers?{mapping:[{field:'f-code',fallback:''},{field:null,fallback:'甲组'}]}:{
      newFields:[{name:'学号'},{name:'组别',reason:'按要求补全分组'},{name:'技能树'}],questions:[],
      rows:[{cells:[cell('姓名','成员甲','material','成员甲'),cell('学号','001','material','001'),
        cell('组别','甲组','instruction',instructions,'ifEmpty'),cell('备注','无依据','instruction','材料和要求中没有这句话')]}]
    };
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]})};
  };
  const input={text:'成员甲，学号001',instructions};
  const plan=await prepare(config,m,'extract',input,send);
  assert.equal(plan.newFields.length,1);
  const group=plan.newFields[0].id;
  assert.deepEqual(plan.rows[0].values,{name:'成员甲','f-code':'001',[group]:'甲组'});
  assert.deepEqual(plan.rows[0].sources[group],{source:'instruction',quote:instructions,ifEmpty:true});
  assert.ok(plan.questions.length);
  const fixed=await prepare(config,m,'extract',{...input,allowNewFields:false},send);
  assert.deepEqual(fixed.newFields,[]);assert.deepEqual(fixed.rows[0].values,{name:'成员甲','f-code':'001'});
  assert.deepEqual(await prepare(config,m,'map',{headers:['学生号','组别'],instructions},send),[{field:'f-code',fallback:''},{field:'',fallback:'甲组'}]);
});
test('settings redact secrets and prevent silent reuse on a different endpoint',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-settings-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'member-api.json');
  const api=settingsFile(file,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
  const config={base:'https://example.invalid',model:'m',key:'demo-credential'};
  assert.equal(api.set(config).hasKey,true);
  assert.ok(!fs.readFileSync(file,'utf8').includes(config.key));assert.equal(api.credentials().key,config.key);
  assert.throws(()=>api.set({base:'https://another.invalid',model:'m'}));assert.throws(()=>api.set({...config,base:'http://example.invalid'}));
  assert.equal(api.set({...config,clear:true}).hasKey,false);
});

test('model discovery binds saved keys to the exact base and leaves configuration untouched',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-models-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const api=settingsFile(path.join(dir,'api.json'),{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
  const base='https://catalog.invalid/v1';
  api.set({base,model:'legacy',key:'stored'});
  const calls=[];
  const send=async(url,opts)=>{
    calls.push([url,opts.method,opts.headers.Authorization,opts.redirect]);
    return Response.json({data:[{id:'b'},{id:'a'},{id:'a'},null,{id:5}]});
  };
  assert.deepEqual(await api.models({base:base+'/'},send),['a','b']);
  for(const other of ['https://other.invalid/v1','https://catalog.invalid/v2','http://catalog.invalid/v1']){
    await assert.rejects(api.models({base:other},send));
  }
  await api.models({base:'https://other.invalid',key:'draft'},send);
  assert.deepEqual(calls,[[base+'/models','GET','Bearer stored','error'],['https://other.invalid/models','GET','Bearer draft','error']]);
  assert.equal(api.credentials().key,'stored');
  assert.equal(api.get().model,'legacy');
  for(const [response,error] of [[new Response(null,{status:401}),/权限/],[new Response(null,{status:404}),/未提供/],[Response.json({}),/格式/],[Response.json({data:[]}),/没有查到/]]){
    await assert.rejects(api.models({base},async()=>response),error);
  }
});
