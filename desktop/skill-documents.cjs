'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {fileLimit}=require('./archive-store.cjs');

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const batchLimit=2*fileLimit;
const {safeName,validateDocument}=require('../src/skill-document-format.js');
const viewable=/\.(?:md|markdown|txt|pdf|docx?|xlsx?|pptx?|csv|rtf|od[tps]|png|jpe?g|webp|bmp|gif|tiff?|mp4|mov|webm|mp3|wav|ogg|m4a)$/i;
function checkBytes(doc,bytes){
  if(!(bytes instanceof Uint8Array)||doc.size!==bytes.byteLength||hash(bytes)!==doc.sha256)
    throw Error('「'+doc.name+'」文档大小或内容校验失败，请重新导入。');
}

// Only the team model and the immutable document bytes are part of a sync.
// Local editing filenames may differ across machines, e.g. when another file has the same name.
function initializeDocuments(db){
  db.exec([
    'CREATE TABLE IF NOT EXISTS skill_document_files(team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,'+
      'sha256 TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(team,sha256)) WITHOUT ROWID;',
    'CREATE TABLE IF NOT EXISTS skill_document_folders(team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,'+
      'owner TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(team,owner)) WITHOUT ROWID;',
    'CREATE TABLE IF NOT EXISTS skill_document_recovery(team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,'+
      'sha256 TEXT NOT NULL, name TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(team,sha256)) WITHOUT ROWID;',
    'CREATE TABLE IF NOT EXISTS skill_document_copies(team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,'+
      'id TEXT NOT NULL, owner TEXT NOT NULL, filename TEXT NOT NULL, original TEXT NOT NULL, sha256 TEXT NOT NULL,'+
      'PRIMARY KEY(team,id), UNIQUE(team,owner,filename COLLATE NOCASE)) WITHOUT ROWID;',
    'CREATE TRIGGER IF NOT EXISTS remove_skill_documents AFTER DELETE ON teams BEGIN '+
      'DELETE FROM skill_document_files WHERE team=OLD.id; DELETE FROM skill_document_copies WHERE team=OLD.id; '+
      'DELETE FROM skill_document_folders WHERE team=OLD.id; DELETE FROM skill_document_recovery WHERE team=OLD.id; END;'
  ].join('\n'));
}
function readDocument(lib,id,doc){
  validateDocument(doc);
  const row=lib.db.prepare('SELECT bytes FROM skill_document_files WHERE team=? AND sha256=?').get(lib.active,doc.sha256);
  if(!row)throw Error('当前团队缺少「'+doc.name+'」的文档原件。');
  checkBytes(doc,row.bytes);
  return Buffer.from(row.bytes.buffer,row.bytes.byteOffset,row.bytes.byteLength);
}
function checkedUploads(next,uploads){
  if(!Array.isArray(uploads))throw Error('文档上传列表无效。');
  const incoming=new Map(),ids=new Set();
  let total=0;
  for(const item of uploads){
    const doc=item&&Object.hasOwn(next.skills,item.id)&&next.skills[item.id].document;
    if(!doc||ids.has(item.id))throw Error('文档上传记录缺少对应技能卡或重复。');
    validateDocument(doc);
    if((total+=doc.size)>batchLimit)throw Error('单批文档不能超过 128 MiB。');
    checkBytes(doc,item.bytes);
    incoming.set(doc.sha256,item.bytes);
    ids.add(item.id);
  }
  return incoming;
}
function verifyFirstImport(next,uploads){
  const incoming=checkedUploads(next,uploads);
  for(const {document:doc} of Object.values(next.skills)){
    if(doc&&!incoming.has(doc.sha256))throw Error('当前团队缺少「'+doc.name+'」的文档原件。');
  }
}
function writeDocuments(lib,prior,next,uploads=[]){
  const sync=typeof uploads==='function',incoming=sync?null:checkedUploads(next,uploads);
  const changed=new Set(),retired=new Set(),deleted=new Map(),keep=new Set();
  for(const [id,s] of Object.entries(prior.skills)){
    if(!s.document)continue;
    retired.add(s.document.sha256);
    if(!next.skills[id]?.document){changed.add(id);deleted.set(s.document.sha256,s.document.name)}
  }
  const exists=lib.db.prepare('SELECT length(bytes) AS size FROM skill_document_files WHERE team=? AND sha256=?');
  const insert=lib.db.prepare('INSERT INTO skill_document_files(team,sha256,bytes) VALUES (?,?,?)');
  for(const [id,skill] of Object.entries(next.skills)){
    const doc=skill.document;
    if(!doc)continue;
    validateDocument(doc);
    const old=prior.skills[id],prev=old?.document;
    keep.add(doc.sha256);
    if(!prev||old.parent!==skill.parent||prev.name!==doc.name||prev.sha256!==doc.sha256)changed.add(id);
    const record=exists.get(lib.active,doc.sha256);
    if(record){
      if(record.size!==doc.size)throw Error('文档大小与原件不符。');
    }else{
      const bytes=sync?uploads(id,doc):incoming.get(doc.sha256);
      if(!bytes)throw Error('当前团队缺少「'+doc.name+'」的文档原件。');
      if(sync)checkBytes(doc,bytes);
      else if(doc.size!==bytes.byteLength)throw Error('文档大小与原件不符。');
      insert.run(lib.active,doc.sha256,bytes);
    }
  }
  if(keep.size&&lib.db.prepare('PRAGMA user_version').get().user_version===8){
    if(!lib.preparedDocuments)throw Error('保存技能文档前必须先备份旧版数据库。');
    lib.db.exec('PRAGMA user_version=9');
  }
  for(const key of retired)if(!keep.has(key)){
    // A user may already have removed or edited the working file. On the
    // final unlink keep the confirmed original until recycling has succeeded.
    if(deleted.has(key))lib.db.prepare('INSERT OR IGNORE INTO skill_document_recovery(team,sha256,name,bytes) '+
      'SELECT team,sha256,?,bytes FROM skill_document_files WHERE team=? AND sha256=?').run(deleted.get(key),lib.active,key);
    lib.db.prepare('DELETE FROM skill_document_files WHERE team=? AND sha256=?').run(lib.active,key);
  }
  if(changed.size)lib.pendingDocuments=()=>{
    let failed=false;
    for(const id of changed){
      try{project(lib,next.skills,id)}
      catch{failed=true} // Locked files are retried on the next explicit folder open.
    }
    if(deleted.size)recover(lib);
    if(failed)throw Error('部分技能文档工作副本未能更新。');
  };
}

// Never resolve a user-supplied path. Check each component of the app-owned tree,
// including junctions and existing files, before any read, write or shell action.
function stat(file){
  const st=fs.lstatSync(file,{throwIfNoEntry:false});
  if(st?.isSymbolicLink())throw Error('技能资料目录不允许符号链接或目录联接。');
  return st;
}
function directory(base,name){
  if(!safeName(name))throw Error('技能资料目录名称无效。');
  const dir=path.join(base,name);
  let info=stat(dir);
  if(!info){fs.mkdirSync(dir,{mode:0o700});info=stat(dir)}
  if(!info.isDirectory()||path.relative(base,fs.realpathSync.native(dir)).toLowerCase()!==name.toLowerCase())
    throw Error('技能资料目录不在预期位置。');
  return dir;
}
function filePath(folder,name){
  if(!safeName(name))throw Error('技能文档名称无效。');
  const file=path.join(folder,name),info=stat(file);
  if(info&&(!info.isFile()||info.nlink!==1||path.relative(folder,fs.realpathSync.native(file)).toLowerCase()!==name.toLowerCase()))
    throw Error('技能资料中不允许特殊文件或硬链接。');
  return file;
}
function dirLabel(name,key){
  const prefix=Array.from(name.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/gu,'_')).slice(0,24).join('').trim();
  const label=(prefix||'未命名')+'__'+hash(key).slice(0,12);
  return safeName(label)?label:'_'+label;
}
function getFolder(lib,skills,owner){
  const root=directory(lib.dir,'技能资料');
  const lookup=lib.db.prepare('SELECT name FROM skill_document_folders WHERE team=? AND owner=?');
  function part(owner,create){
    const record=lookup.get(lib.active,owner);
    if(record)return record.name;
    const name=create();
    lib.db.prepare('INSERT INTO skill_document_folders VALUES (?,?,?)').run(lib.active,owner,name);
    return name;
  }
  // Stable labels keep a user's manually added material in place after a rename.
  const team=part('$team',()=>dirLabel(lib.row(lib.active).name,lib.active));
  if(!team.endsWith('__'+hash(lib.active).slice(0,12)))throw Error('团队资料路径不匹配。');
  const dir=directory(root,team);
  return directory(dir,part(owner,()=>owner?dirLabel(skills[owner].name,owner):'根目录'));
}
function binDirectory(lib){
  const root=directory(lib.dir,'技能资料');
  return directory(directory(root,'回收站'),randomUUID());
}
function forgetRecovery(lib,key){
  lib.db.prepare('DELETE FROM skill_document_recovery WHERE team=? AND sha256=?').run(lib.active,key);
}
function retire(lib,file,original){
  const dest=path.join(binDirectory(lib),path.basename(file));
  fs.renameSync(file,dest);
  if(original&&lib.db.prepare('SELECT 1 FROM skill_document_recovery WHERE team=? AND sha256=?').get(lib.active,original)
      &&stat(dest).size<=fileLimit&&hash(fs.readFileSync(dest))===original)forgetRecovery(lib,original);
}
function recover(lib){
  const pending=lib.db.prepare('SELECT sha256,name FROM skill_document_recovery WHERE team=?').all(lib.active);
  for(const {sha256,name} of pending){
    const row=lib.db.prepare('SELECT bytes FROM skill_document_recovery WHERE team=? AND sha256=?').get(lib.active,sha256);
    if(!row||hash(row.bytes)!==sha256)throw Error('回收站文档校验失败。');
    fs.writeFileSync(filePath(binDirectory(lib),name),row.bytes,{flag:'wx',mode:0o600});
    forgetRecovery(lib,sha256);
  }
}
function retireTeamDirectory(lib){
  const name=lib.db.prepare('SELECT name FROM skill_document_folders WHERE team=? AND owner=?').get(lib.active,'$team')?.name;
  if(!name||!safeName(name)||!name.endsWith('__'+hash(lib.active).slice(0,12)))return;
  lib.pendingDocuments=()=>{
    const root=directory(lib.dir,'技能资料');
    if(stat(path.join(root,name)))retire(lib,directory(root,name));
  };
}
function copyRecord(lib,id){
  return lib.db.prepare('SELECT * FROM skill_document_copies WHERE team=? AND id=?').get(lib.active,id);
}
function project(lib,skills,id){
  const skill=skills[id],doc=skill?.document,old=copyRecord(lib,id);
  const owner=skill?.parent??'';
  if(old){
    const file=filePath(getFolder(lib,skills,old.owner),old.filename);
    if(fs.existsSync(file)){
      if(doc&&old.owner===owner&&old.original===doc.name){
        // Never regenerate a working copy over changes pending review.
        if(old.sha256===doc.sha256)return file;
        if(stat(file).size===doc.size&&hash(fs.readFileSync(file))===doc.sha256){
          lib.db.prepare('UPDATE skill_document_copies SET sha256=? WHERE team=? AND id=?').run(doc.sha256,lib.active,id);
          return file;
        }
      }
      retire(lib,file,old.sha256);
    }
    lib.db.prepare('DELETE FROM skill_document_copies WHERE team=? AND id=?').run(lib.active,id);
  }
  if(!doc)return null;
  const folder=getFolder(lib,skills,owner);
  const taken=lib.db.prepare('SELECT id FROM skill_document_copies WHERE team=? AND owner=? AND filename=? COLLATE NOCASE');
  const ext=path.extname(doc.name),stem=path.basename(doc.name,ext);
  for(let i=1;i<=10000;i++){
    const suffix=i===1?'':' ('+i+')',name=stem.slice(0,Math.max(0,180-suffix.length-ext.length))+suffix+ext;
    if(taken.get(lib.active,owner,name))continue;
    const file=filePath(folder,name);
    if(fs.existsSync(file)){
      if(stat(file).size!==doc.size||hash(fs.readFileSync(file))!==doc.sha256)continue;
    }else fs.writeFileSync(file,readDocument(lib,id,doc),{flag:'wx',mode:0o600});
    lib.db.prepare('INSERT INTO skill_document_copies VALUES (?,?,?,?,?,?)').run(lib.active,id,owner,name,doc.name,doc.sha256);
    return file;
  }
  throw Error('同名的技能资料过多，请改名后重试。');
}

function changes(lib,skills,owner){
  const assigned=new Map();
  for(const row of lib.db.prepare('SELECT * FROM skill_document_copies WHERE team=? AND owner=?').all(lib.active,owner)){
    assigned.set(row.filename.toLowerCase(),row);
  }
  const part=lib.db.prepare('SELECT 1 FROM skill_document_folders WHERE team=? AND owner=?').get(lib.active,owner);
  if(!part)return [];
  const folder=getFolder(lib,skills,owner),result=[],missing=new Map();
  // A unique unchanged file at a new name can retain the original skill,
  // including the people assigned to it. Never infer a deletion or guess
  // between several candidates with the same content.
  for(const record of assigned.values()){
    const skill=skills[record.id];
    if(!skill?.document||record.sha256!==skill.document.sha256||(skill.parent??'')!==owner)continue;
    if(!stat(filePath(folder,record.filename)))missing.set(record.sha256,missing.has(record.sha256)?null:record.id);
  }
  const renamed=new Map();
  let total=0;
  for(const file of fs.readdirSync(folder,{withFileTypes:true})){
    const name=file.name;
    if(!file.isFile()||!safeName(name)||name.startsWith('~$')||/\.tmp$/i.test(name))continue;
    const record=assigned.get(name.toLowerCase()),doc=record&&skills[record.id]?.document;
    // An editor may still hold a retired file open. It must not reappear as a new document.
    if(record&&(!doc||record.sha256!==doc.sha256||(skills[record.id].parent??'')!==owner))continue;
    const target=filePath(folder,name);
    if(stat(target).size>fileLimit)throw Error('「'+name+'」超过 64 MiB，请先移出该目录。');
    const bytes=fs.readFileSync(target);
    const digest=hash(bytes);
    if(doc&&digest===doc.sha256)continue;
    if((total+=bytes.length)>batchLimit)throw Error('单批外部变更不能超过 128 MiB，请分批放入资料目录。');
    const change={id:record?.id??null,name:doc?.name??name,bytes};
    if(!record&&missing.get(digest))renamed.set(digest,renamed.has(digest)?null:change);
    result.push(change);
  }
  for(const [key,row] of renamed)if(row)row.id=missing.get(key);
  return result;
}
async function documentAction(lib,op,args,shell){
  lib.scope(args,true);
  const {skills}=JSON.parse(lib.row(lib.active).model);
  const id=args.id??null,skill=id!==null&&typeof id==='string'&&Object.hasOwn(skills,id)?skills[id]:null;
  if(id!==null&&!skill)throw Error('当前团队中找不到该技能。');
  if(op==='folder'||op==='changes'){
    if(skill?.document)throw Error('请从上级技能打开资料目录。');
    const owner=id??'';
    if(op==='changes')return changes(lib,skills,owner);
    const folder=getFolder(lib,skills,owner);
    recover(lib);
    const ids=new Set(lib.db.prepare('SELECT id FROM skill_document_copies WHERE team=? AND owner=?').all(lib.active,owner).map(row=>row.id));
    for(const [key,s] of Object.entries(skills))if(s.document&&(s.parent??'')===owner)ids.add(key);
    for(const key of ids)project(lib,skills,key);
    if(await shell.openPath(folder))throw Error('无法打开技能资料目录。');
    return true;
  }
  if(!skill?.document)throw Error('此技能没有关联文档。');
  if(op==='read')return readDocument(lib,id,skill.document);
  if(!['open','show'].includes(op))throw Error('未知的技能资料操作。');
  if(op==='open'&&!viewable.test(skill.document.name))
    throw Error('该类型不支持直接启动，请在资源管理器中定位文件。');
  const file=project(lib,skills,id);
  if(op==='show')shell.showItemInFolder(file);
  else if(!viewable.test(path.basename(file)))throw Error('该工作副本不支持直接启动。');
  else if(await shell.openPath(file))throw Error('未能打开文档，请检查文件关联或在资源管理器中定位。');
  return true;
}
module.exports={initializeDocuments,validateDocument,verifyFirstImport,readDocument,writeDocuments,retireTeamDirectory,documentAction};
