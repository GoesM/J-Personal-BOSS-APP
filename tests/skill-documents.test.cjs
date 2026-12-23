'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {Library,validate}=require('../desktop/library.cjs');
const {documentAction,writeDocuments,readDocument}=require('../desktop/skill-documents.cjs');
const {safeName}=require('../src/skill-document-format.js');
const {SkillHierarchy}=require('../src/skill-hierarchy.js');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sample=Buffer.from('技能学习资料');
const meta=(bytes=sample,name='入门.md')=>({name,size:bytes.length,sha256:hash(bytes)});
const skill=(name,parent=null)=>({name,note:'',x:0,y:0,parent});
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'boss-docs-test-'));
  const lib=new Library(dir,true);
  t.after(()=>{lib.close();fs.rmSync(dir,{recursive:true,force:true})});
  const state=lib.update('create',{...lib.state(),name:'测试团队'});
  state.model.skills={topic:skill('技能一'),doc:{...skill('课程资料','topic'),document:meta()}};
  const save=(input,documentUploads)=>lib.update('save',{...input,documentUploads});
  const shell={opened:[],openPath(file){this.opened.push(file);return ''},showItemInFolder(file){this.opened.push(file)}};
  const action=(op,id,s=lib.state())=>documentAction(lib,op,{...s,id},shell);
  const init=()=>save(state,[{id:'doc',bytes:sample}]);
  return {lib,dir,state,save,action,shell,init};
}
test('documents are leaves, participate in coverage, and have portable metadata',t=>{
  const {state,save,lib}=fixture(t);
  state.model.people.push({id:'person',name:'测试成员',gender:'其他',status:'在队',info:{},skills:['doc'],exploring:[]});
  state.model.skills.another=skill('另一门','topic');
  validate(state.model);
  const stats=new SkillHierarchy(state.model).stats.get('topic');
  assert.equal(stats.leaves,2);
  assert.equal(stats.gaps,1);
  assert.equal(stats.members.size,1);
  state.model.skills.another.parent='doc';
  assert.throws(()=>save(state),/文档技能卡/);
  state.model.skills.another.parent='topic';
  const doc=state.model.skills.doc;
  for(const bad of [{name:'../恶意'},{name:'a/b'},{sha256:'abc'},{size:-1},{size:64*1024*1024+1},{path:'C:\\test'}]){
    doc.document={...meta(),...bad};
    assert.throws(()=>validate(state.model),/文档信息/);
  }
  for(const name of ['NUL.txt','CONIN$.txt','con .abc','a.','a:stream','a\\b','x.lnk','foo.scf','a.pdf\u202egnp','NUL','desktop.ini','COM¹.docx','x'.repeat(181)])
    assert.equal(safeName(name),false,name);
  assert.equal(lib.state().revision,1);
});
test('files round trip, cannot cross teams, and disappear with their team',async t=>{
  const {lib,dir,state,init,save,action,shell}=fixture(t);
  init();
  assert.deepEqual(await action('read','doc'),sample);
  assert.equal(fs.existsSync(path.join(dir,'技能资料')),true);
  const reopened=new Library(dir);
  try{assert.deepEqual(await documentAction(reopened,'read',{...reopened.state(),id:'doc'}),sample)}
  finally{reopened.close()}
  await action('show','doc');
  const target=shell.opened.at(-1);
  assert.equal(path.basename(target),'入门.md');
  assert.deepEqual(fs.readFileSync(target),sample);
  const current=lib.state();
  const other=lib.update('create',{...current,name:'测试乙组'});
  await assert.rejects(action('read','doc',current),/切换/);
  await assert.rejects(action('read','doc'),/找不到/);
  assert.throws(()=>readDocument(lib,'doc',meta()),/缺少/);
  other.model.skills=state.model.skills;
  assert.throws(()=>save(other),/缺少/);
  assert.deepEqual(await action('changes',null),[]);
  lib.update('select',{...other,id:current.active});
  const parentFolder=path.dirname(target);
  lib.update('delete',{...lib.state(),name:'测试团队'});
  assert.equal(lib.db.prepare('SELECT COUNT(*) AS n FROM skill_document_files').get().n,0);
  assert.equal(fs.existsSync(parentFolder),false);
  assert.equal(fs.existsSync(path.join(dir,'技能资料','回收站')),true);
});
test('uploads verify hashes and references and are committed atomically',async t=>{
  const {lib,dir,init,state,save,action}=fixture(t);
  assert.throws(()=>save(state),/缺少/);
  assert.throws(()=>save(state,[{id:'doc',bytes:Buffer.alloc(sample.length)}]),/校验/);
  assert.throws(()=>save(state,[{id:'topic',bytes:sample}]),/对应技能/);
  assert.equal(fs.readdirSync(dir).some(f=>f.endsWith('.bak')),false);
  lib.prepareDocuments(state.model);
  assert.throws(()=>lib.transact(()=>{
    writeDocuments(lib,lib.state().model,state.model,()=>sample);
    throw Error('模拟中止');
  }),/模拟中止/);
  assert.equal(fs.existsSync(path.join(dir,'技能资料')),false);
  assert.equal(lib.db.prepare('PRAGMA user_version').get().user_version,8);
  assert.equal(lib.db.prepare('SELECT count(*) AS n FROM skill_document_files').get().n,0);
  init();
  await assert.rejects(action('read','doc',state),/更新/);
  const next=lib.state();
  next.model.skills.clone={...next.model.skills.doc,name:'副本'};
  save(next);
  assert.equal(lib.db.prepare('SELECT count(*) AS n FROM skill_document_files').get().n,1);
  assert.deepEqual(await action('read','clone'),sample);
});
test('first document protects the old v8 database with a WAL-aware backup, only once',t=>{
  const {lib,dir,state,init,save}=fixture(t);
  lib.db.exec('PRAGMA journal_mode=WAL;PRAGMA wal_autocheckpoint=0');
  lib.db.prepare('UPDATE teams SET name=? WHERE id=?').run('提交在日志中的改名',state.active);
  init();
  assert.equal(lib.db.prepare('PRAGMA user_version').get().user_version,9);
  save(lib.state());
  const backups=fs.readdirSync(dir).filter(f=>f.endsWith('.bak'));
  assert.equal(backups.length,1);
  const db=new DatabaseSync(path.join(dir,backups[0]),{readOnly:true});
  try{
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,8);
    assert.equal(db.prepare('SELECT name FROM teams').get().name,'提交在日志中的改名');
    assert.equal(db.prepare('SELECT count(*) AS n FROM skill_document_files').get().n,0);
  }finally{db.close()}
});
test('working copies are editable, importable, movable, and isolated from their copies',async t=>{
  const {init,save,lib,shell,action,dir}=fixture(t);
  init();
  const next=lib.state();
  next.model.skills.clone={...next.model.skills.doc,name:'学习副本'};
  save(next);
  await action('open','doc');
  await action('show','clone');
  await action('folder','topic');
  const [file,copy,folder]=shell.opened;
  assert.equal(path.dirname(file),folder);assert.notEqual(file,copy);
  const edited=Buffer.from('修改');
  fs.writeFileSync(file,edited);
  fs.writeFileSync(path.join(folder,'附录.txt'),'');
  fs.writeFileSync(path.join(folder,'~$编辑器.tmp'),'临时');
  await action('folder','topic');
  assert.deepEqual(fs.readFileSync(file),edited);
  const pending=await action('changes','topic');
  assert.equal(pending.length,2);
  assert.deepEqual(pending.find(p=>p.id==='doc'),{id:'doc',name:'入门.md',bytes:edited});
  assert.deepEqual(await action('read','doc'),sample);
  const update=lib.state();
  update.model.skills.doc.document=meta(edited);
  update.model.skills.extra={...skill('附录','topic'),document:meta(Buffer.alloc(0),'附录.txt')};
  save(update,pending.map(item=>({id:item.id||'extra',bytes:item.bytes})));
  assert.deepEqual(await action('changes','topic'),[]);
  assert.deepEqual(await action('read','doc'),edited);
  assert.deepEqual(await action('read','clone'),sample);
  const move=lib.state();
  delete move.model.skills.clone;
  move.model.skills.doc.parent=null;
  save(move);
  await action('show','doc');
  assert.notEqual(path.dirname(shell.opened.at(-1)),folder);
  assert.deepEqual(fs.readFileSync(shell.opened.at(-1)),edited);
  assert.equal(fs.existsSync(copy),false);
  assert.equal(fs.existsSync(path.join(dir,'技能资料','回收站')),true);
  fs.unlinkSync(shell.opened.at(-1));
  assert.deepEqual(await action('changes',null),[]);
  await action('show','doc');
  assert.deepEqual(fs.readFileSync(shell.opened.at(-1)),edited);
});
test('deleting a final reference recycles both the original and any unconfirmed external edits',async t=>{
  const {lib,init,save,action,shell,dir}=fixture(t);
  init();
  await action('show','doc');
  fs.writeFileSync(shell.opened[0],'另一份编辑');
  const next=lib.state();
  delete next.model.skills.doc;
  save(next);
  const bin=path.join(dir,'技能资料','回收站');
  const recovered=fs.readdirSync(bin).map(key=>fs.readFileSync(path.join(bin,key,'入门.md'),'utf8'));
  assert.deepEqual(recovered.sort(),[sample.toString(),'另一份编辑'].sort());
  assert.equal(lib.db.prepare('SELECT count(*) AS n FROM skill_document_recovery').get().n,0);
  const missing=lib.state();
  missing.model.skills.other={...skill('副本','topic'),document:meta()};
  save(missing,[{id:'other',bytes:sample}]);
  await action('show','other');
  fs.unlinkSync(shell.opened.at(-1));
  const end=lib.state();delete end.model.skills.other;save(end);
  assert.equal(fs.readdirSync(bin).length,3);
});
test('a unique external rename retains the existing skill and its title',async t=>{
  const {lib,init,save,action,shell}=fixture(t);
  init();
  await action('show','doc');
  const prior=shell.opened[0],file=path.join(path.dirname(prior),'新名字.md');
  fs.renameSync(prior,file);
  const [change]=await action('changes','topic');
  assert.deepEqual(change,{id:'doc',name:'新名字.md',bytes:sample});
  const next=lib.state();
  next.model.skills.doc.document=meta(change.bytes,change.name);
  save(next,[change]);
  assert.equal(lib.state().model.skills.doc.name,'课程资料');
  assert.deepEqual(await action('changes','topic'),[]);
  await action('show','doc');
  assert.equal(shell.opened.at(-1),file);
});
test('unsafe documents cannot launch; neither linked files nor redirected directories are used',async t=>{
  const {lib,state,init,shell,action,dir}=fixture(t);
  state.model.skills.doc.document.name='工具.cmd';
  init();
  await assert.rejects(action('open','doc'),/不支持/);
  await action('show','doc');
  const file=shell.opened[0];
  // Some Windows test containers prohibit creating links even in their own
  // temp folder. Exercise the same guard with a simulated stat in that case.
  const stat=fs.lstatSync;
  let mocked;
  try{fs.linkSync(file,path.join(dir,'hardlink'))}
  catch(err){
    if(err.code!=='EPERM')throw err;
    mocked=t.mock.method(fs,'lstatSync',(name,...args)=>name===file?Object.assign(stat(name),{nlink:2}):stat(name,...args));
  }
  await assert.rejects(action('show','doc'),/硬链接/);
  if(mocked)mocked.mock.restore();
  else fs.unlinkSync(path.join(dir,'hardlink'));
  const folder=path.dirname(file),target=path.join(dir,'other');
  fs.mkdirSync(target);
  fs.renameSync(folder,path.join(dir,'old'));
  try{fs.symlinkSync(target,folder,process.platform==='win32'?'junction':'dir')}
  catch(err){
    if(err.code!=='EPERM')throw err;
    t.mock.method(fs,'lstatSync',(name,...args)=>name===folder?{isSymbolicLink:()=>true}:stat(name,...args));
  }
  await assert.rejects(action('folder','topic'),/联接/);
  await assert.rejects(action('changes','topic'),/联接/);
  await assert.rejects(action('show','doc'),/联接/);
  assert.deepEqual(await action('read','doc'),sample);
  assert.deepEqual(fs.readdirSync(target),[]);
  assert.equal(lib.active,state.active);
});
