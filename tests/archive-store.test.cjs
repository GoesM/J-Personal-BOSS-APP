'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Library}=require('../desktop/library.cjs');
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'boss-archive-')),lib=new Library(dir,true);
  t.after(()=>{lib.close();fs.rmSync(dir,{recursive:true,force:true})});
  const state=lib.update('create',{...lib.state(),name:'测试甲组'});
  return {lib,state,dir};
}
const text=Buffer.from('科研简历','utf8');
function material(state){
  const a=state.model.archive;
  a.folders.push({id:'awards',name:'获奖',parent:null},{id:'year',name:'年度',parent:'awards'});
  a.entries.push({id:'first',name:'团队获奖',body:'说明',date:'2026-01',files:['proof'],folder:'year'});
  a.files.push({id:'proof',name:'通知.txt',mime:'text/plain',size:text.length});
  return a;
}
test('archive persists bytes and nested entries in the selected database and isolates teams and revisions',t=>{
  const {lib,state,dir}=setup(t);
  const a=material(state);
  const save=lib.saveArchive({...state,archive:a,uploads:[{id:'proof',bytes:text}]});
  assert.equal(save.revision,2);
  assert.throws(()=>lib.saveArchive({...state,archive:a}),/更新/);
  const reopened=new Library(dir);
  try{
    const fresh=reopened.state();
    assert.deepEqual(fresh.model.archive,a);
    assert.deepEqual(Buffer.from(reopened.readArchiveFile({...fresh,id:'proof'}).bytes),text);
  }finally{reopened.close()}
  const first=lib.state(),second=lib.update('create',{...first,name:'测试乙组'});
  assert.equal(second.model.archive.files.length,0);
  assert.throws(()=>lib.readArchiveFile({...first,id:'proof'}),/切换/);
  assert.throws(()=>lib.readArchiveFile({...second,id:'proof'}),/找不到/);
  assert.throws(()=>lib.saveArchive({...second,archive:a}),/原件/);
  const restored=lib.update('select',{...second,id:first.active});
  // An older client can save ordinary team data without understanding the archive schema.
  delete restored.model.archive;lib.update('save',restored);
  assert.deepEqual(lib.state().model.archive,a);
  lib.update('delete',{...lib.state(),name:'测试甲组'});
  assert.equal(lib.db.prepare('SELECT COUNT(*) AS n FROM team_archive_files').get().n,0);
  assert.equal(lib.db.prepare('SELECT COUNT(*) AS n FROM team_archive').get().n,0);
});
test('failed archive writes roll back bytes and revision; cycles and missing references are rejected',t=>{
  const {lib,state}=setup(t),a=material(state);
  a.files.push({id:'missing',name:'第二份.txt',size:0,mime:'text/plain'});a.entries[0].files.push('missing');
  assert.throws(()=>lib.saveArchive({...state,archive:a,uploads:[{id:'proof',bytes:text}]}),/原件/);
  assert.equal(lib.state().revision,state.revision);
  assert.equal(lib.db.prepare('SELECT COUNT(*) AS n FROM team_archive_files').get().n,0);
  a.folders[0].parent='year';
  assert.throws(()=>lib.saveArchive({...state,archive:a}),/循环/);
  a.folders[0].parent=null;a.entries[0].folder='unknown';
  assert.throws(()=>lib.saveArchive({...state,archive:a}),/目录/);
});
test('an original shared by the team avatar, two albums, a wall and a résumé entry survives until its last reference is removed',t=>{
  const {lib,state}=setup(t);
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');
  let a=state.model.archive;
  a.avatar='file';a.files=[{id:'file',name:'相片.gif',mime:'image/gif',size:gif.length}];
  a.albums=[{id:'one',name:'甲'},{id:'two',name:'乙'}];
  a.photos=a.albums.map((album,i)=>({id:'photo'+i,name:'影像',album:album.id,file:'file'}));
  a.walls=[{id:'wall',name:'年度',items:[{photo:'photo1',caption:'合影'}]}];a.homeWall='wall';
  a.entries=[{id:'entry',folder:null,name:'履历',files:['file'],body:'团队活动'}];
  let {revision}=lib.saveArchive({...state,archive:a,uploads:[{id:'file',bytes:gif}]});
  assert.ok(lib.archiveThumbnail({...state,id:'file'}).startsWith('data:image/gif;base64,'));
  a.walls[0].aspect='1:0';
  assert.throws(()=>lib.saveArchive({...state,archive:a,revision}),/展示比例/);
  assert.equal(lib.state().revision,revision);
  a.walls[0].aspect='3:4';
  ({revision}=lib.saveArchive({...state,archive:a,revision}));
  a.walls[0].items=[];a.photos=[];a.albums=[];a.avatar=null;
  ({revision}=lib.saveArchive({...state,archive:a,revision}));
  assert.deepEqual(Buffer.from(lib.readArchiveFile({...state,id:'file'}).bytes),gif);
  a.entries=[];
  const cleaned=lib.saveArchive({...state,archive:a,revision});
  assert.deepEqual(cleaned.archive.files,[]);
  assert.throws(()=>lib.readArchiveFile({...state,id:'file'}),/找不到/);
});

test('legacy wall layouts migrate on read and persist as one aspect per wall on save',t=>{
  const {lib,state}=setup(t),archive=state.model.archive;
  const gif=Buffer.from('GIF89a');
  archive.files=[{id:'gif',name:'照片.gif',mime:'image/gif',size:gif.length}];
  archive.albums=[{id:'album',name:'展览'}];
  archive.photos=['one','two'].map(id=>({id,name:id,album:'album',file:'gif'}));
  const seed=lib.saveArchive({...state,archive,uploads:[{id:'gif',bytes:gif}]});
  const items=[{photo:'two',caption:'展览'},{photo:'one',caption:'合影'}];
  const portrait=items.map(item=>({...item,aspect:'3:4'}));
  archive.walls=[
    {id:'uniform',name:'证书墙',items:portrait},
    {id:'mixed',name:'活动墙',items:[portrait[0],items[1]]},
    {id:'original',name:'旧版本',items},
    {id:'override',name:'横幅',aspect:'16:9',items:portrait},
    {id:'empty',name:'空墙',items:[]}
  ];
  archive.homeWall='uniform';
  lib.db.prepare('UPDATE team_archive SET metadata=? WHERE team=?').run(JSON.stringify(archive),state.active);
  const fresh=lib.state();
  const canonical=fresh.model.archive.walls;
  assert.deepEqual(canonical.map(w=>w.aspect),['3:4','original','original','16:9','original']);
  for(const wall of canonical.slice(0,4))assert.deepEqual(wall.items,items);
  assert.equal(fresh.model.archive.homeWall,'uniform');
  assert.equal(fresh.revision,seed.revision);
  const snapshot=()=>JSON.parse(lib.db.prepare('SELECT metadata FROM team_archive WHERE team=?').get(state.active).metadata);
  assert.equal(snapshot().walls[0].items[0].aspect,'3:4');
  lib.saveArchive({...fresh,archive:fresh.model.archive});
  assert.deepEqual(snapshot().walls,canonical);
  assert.deepEqual(lib.state().model.archive.walls,canonical);
  assert.deepEqual(Buffer.from(lib.readArchiveFile({...fresh,id:'gif'}).bytes),gif);
});
