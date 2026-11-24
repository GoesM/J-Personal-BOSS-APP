'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const os=require('node:os'),path=require('node:path'),fs=require('node:fs');
const {DatabaseSync}=require('node:sqlite');
const {Library,filename}=require('../desktop/library.cjs');

const jpeg=fs.readFileSync(path.join(__dirname,'fixtures','portrait-256.jpg'));
const person={id:'member',name:'成员甲',status:'在队',gender:'女',info:{},skills:[]};
function directory(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'team-avatars-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;
}
function read(lib,state,version){
  return lib.avatars({...state,requests:[{id:person.id,version}]});
}
function save(lib,state,bytes){
  return lib.update('save',{...state,avatarChange:{id:person.id,bytes}});
}

test('avatars stay separate from model JSON and persist with the team after reopening',t=>{
  const dir=directory(t),lib=new Library(dir,true);
  const a=lib.update('create',{...lib.state(),name:'甲'});
  a.model.people.push({...person});a.model.peopleDisplay='avatars';
  const {avatarVersion}=save(lib,a,jpeg);
  assert.match(avatarVersion,/^[0-9a-f]{64}$/);
  const current=lib.state();
  assert.equal(current.model.people[0].avatarVersion,avatarVersion);
  assert.equal(current.model.peopleDisplay,'avatars');
  assert.deepEqual(read(lib,current,avatarVersion),[{id:person.id,version:avatarVersion,dataUrl:'data:image/jpeg;base64,'+jpeg.toString('base64')}]);
  const b=lib.update('create',{...current,name:'乙'});
  b.model.people.push({...person,avatarVersion});
  lib.update('save',b);
  assert.equal(lib.state().model.people[0].avatarVersion,undefined);
  assert.deepEqual(read(lib,b,avatarVersion),[]);assert.throws(()=>read(lib,a,avatarVersion),/切换/);
  const again=lib.update('select',{...lib.state(),id:a.active});
  const raw=lib.db.prepare('SELECT model FROM teams WHERE id=?').get(again.active).model;
  assert.equal(JSON.parse(raw).people[0].avatarVersion,undefined);
  assert.ok(!raw.includes(jpeg.toString('base64')));
  lib.close();
  const reopened=new Library(dir);
  try{
    assert.equal(reopened.state().model.people[0].avatarVersion,avatarVersion);
    assert.deepEqual(read(reopened,reopened.state(),avatarVersion).map(row=>row.id),[person.id]);
    assert.throws(()=>read(reopened,again,avatarVersion),/切换/);
  }finally{reopened.close()}
});

test('avatar replacements and removals follow team revisions, member deletion and team deletion',t=>{
  const lib=new Library(directory(t),true);
  try{
    const a=lib.update('create',{...lib.state(),name:'甲'});a.model.people.push({...person});
    const first=save(lib,a,jpeg).avatarVersion;
    assert.throws(()=>save(lib,a,null),/已更新/);
    // Insert a valid JPEG comment to obtain a distinct image version.
    const other=Buffer.concat([jpeg.subarray(0,2),Buffer.from([0xff,0xfe,0,3,65]),jpeg.subarray(2)]);
    const second=save(lib,lib.state(),other).avatarVersion;
    assert.notEqual(first,second);assert.deepEqual(read(lib,lib.state(),first),[]);
    assert.equal(read(lib,lib.state(),second).length,1);
    assert.equal(save(lib,lib.state(),null).avatarVersion,null);
    assert.equal(lib.state().model.people[0].avatarVersion,undefined);
    save(lib,lib.state(),other);
    const deleted=lib.state();deleted.model.people=[];lib.update('save',deleted);
    assert.deepEqual(read(lib,lib.state(),second),[]);
    const recreated=lib.state();recreated.model.people.push({...person});save(lib,recreated,jpeg);
    lib.update('delete',{...lib.state(),name:'甲'});
    assert.equal(lib.db.prepare('SELECT count(*) AS n FROM member_avatars').get().n,0);
  }finally{lib.close()}
});

test('invalid avatar input rolls back member edits and preserves the last valid portrait',t=>{
  const lib=new Library(directory(t),true);
  try{
    const a=lib.update('create',{...lib.state(),name:'甲'});a.model.people.push({...person});
    const version=save(lib,a,jpeg).avatarVersion;
    const current=lib.state();current.model.people[0].name='待保存姓名';
    const wrongSize=Buffer.from(jpeg);
    wrongSize.writeUInt16BE(1024,wrongSize.indexOf(Buffer.from([0xff,0xc0]))+5);
    for(const data of [undefined,Buffer.from('not a photo'),Buffer.alloc(256*1024+1),wrongSize,jpeg.subarray(0,-1)]){
      assert.throws(()=>save(lib,current,data),/JPEG/);
    }
    assert.throws(()=>lib.update('save',{...current,avatarChange:{id:'missing',bytes:jpeg}}),/当前团队/);
    assert.throws(()=>lib.update('save',{...current,avatarChange:{id:person.id,bytes:jpeg}},()=>{throw Error('解码失败')}),/解码/);
    assert.equal(lib.state().revision,current.revision);
    assert.equal(lib.state().model.people[0].name,person.name);
    assert.equal(read(lib,lib.state(),version).length,1);
    assert.throws(()=>lib.avatars({...current,requests:Array(33).fill({id:person.id,version})}),/32/);
    current.model.peopleDisplay='other';assert.throws(()=>lib.update('save',current));
  }finally{lib.close()}
});

test('upgrading v6 creates an empty portrait store and backs up the original without rewriting team rows',t=>{
  const dir=directory(t),lib=new Library(dir,true);
  const a=lib.update('create',{...lib.state(),name:'甲'});a.model.people.push({...person});lib.update('save',a);
  const original=lib.row(a.active);
  lib.db.exec('DROP TABLE member_avatars; PRAGMA user_version=6');lib.close();
  const upgraded=new Library(dir);
  try{
    assert.deepEqual(upgraded.row(a.active),original);
    assert.equal(upgraded.state().model.people[0].avatarVersion,undefined);
    assert.equal(upgraded.db.prepare('PRAGMA user_version').get().user_version,8);
  }finally{upgraded.close()}
  const backups=fs.readdirSync(dir).filter(name=>name.startsWith(filename+'.v6-'));
  assert.equal(backups.length,1);
  const backup=new DatabaseSync(path.join(dir,backups[0]),{readOnly:true});
  try{assert.equal(backup.prepare('PRAGMA user_version').get().user_version,6)}finally{backup.close()}
});
