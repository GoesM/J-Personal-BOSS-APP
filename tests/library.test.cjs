'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Library,filename}=require('../desktop/library.cjs');
function directory(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'leader-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function open(dir){return new Library(dir,true)}
test('team CRUD, scoped revisions, metadata-only listing and persistence',t=>{
  const dir=directory(t), lib=open(dir);
  let a=lib.update('create',{...lib.state(),name:'甲'});
  a.model.people.push({id:'p',name:'成员甲',status:'在队',gender:'女',info:{},skills:[]});
  const revision=lib.update('save',a).revision;
  assert.throws(()=>lib.update('save',a));a.revision=revision;
  const b=lib.update('create',{...a,name:'乙'});
  assert.deepEqual(b.model.people,[]);assert.deepEqual(Object.keys(b.teams[0]).sort(),['id','name']);
  assert.throws(()=>lib.update('save',a));assert.throws(()=>lib.update('rename',{...b,name:'甲'}));
  const renamed=lib.update('rename',{...b,name:'丙'});
  assert.throws(()=>lib.update('delete',{...renamed,name:'乙'}));
  const restored=lib.update('delete',{...renamed,name:'丙'});
  assert.equal(restored.active,a.active);assert.equal(restored.model.people[0].name,'成员甲');
  lib.close();const reopened=new Library(dir);assert.equal(reopened.state().active,a.active);reopened.close();
});
test('separate directories, stale library sessions and malformed models',t=>{
  const dir=directory(t), other=directory(t),lib=open(dir),fresh=open(other);
  const a=lib.update('create',{...lib.state(),name:'同名'});
  const b=fresh.update('create',{...fresh.state(),name:'同名'});
  assert.notEqual(a.active,b.active);assert.throws(()=>fresh.update('save',a));
  a.model.cards.push({id:'bad',name:'bad',person:'missing',skills:[],space:'missing'});
  assert.throws(()=>lib.update('save',a));
  assert.equal(lib.state().model.cards.length,0);
  const copy=new Library(dir);
  assert.throws(()=>copy.update('save',a));
  const secondSession=copy.state();
  lib.update('rename',{...lib.state(),name:'更新后的名称'});
  assert.throws(()=>copy.update('save',secondSession),/已更新/);
  copy.close();fresh.close();lib.close();
});
test('missing or incompatible existing library is never initialized in place',t=>{
  const dir=directory(t);
  assert.throws(()=>new Library(dir));
  const {DatabaseSync}=require('node:sqlite');
  const p=path.join(dir,filename),db=new DatabaseSync(p);
  db.exec('CREATE TABLE retain(value TEXT)');db.close();
  assert.throws(()=>open(dir));
  const checked=new DatabaseSync(p);assert.ok(checked.prepare("SELECT name FROM sqlite_master WHERE name='retain'").get());checked.close();
});
