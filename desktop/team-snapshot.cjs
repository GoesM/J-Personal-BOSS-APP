'use strict';
const {createHash}=require('node:crypto');
const {isDeepStrictEqual:equal}=require('node:util');
const {validate}=require('./library.cjs');
const {savePortraits}=require('./portraits.cjs');
const {checkedArchive,writeArchive,readFile}=require('./archive-store.cjs');

const manifest='.boss-team/team.json',manifestLimit=32*1024*1024;
const hasDocuments=team=>Object.values(team.model.skills).some(skill=>skill.document);
// Pre-document clients only understand v1 and must refuse a manifest whose
// files they cannot round-trip. Existing teams without documents stay on v1.
const snapshotFormat=team=>hasDocuments(team)?'boss-team/v2':'boss-team/v1';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const blobPath=hash=>'.boss-team/files/'+hash;
const validHash=hash=>typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash);
function checkTree(value,depth=0){
  if(!value||typeof value!=='object')return;
  if(depth>40)throw Error('远端数据嵌套过深。');
  for(const [key,child] of Object.entries(value)){
    if(['__proto__','constructor','prototype'].includes(key)||(key==='id'&&Object.hasOwn(Object.prototype,child)))
      throw Error('数据包含不支持的属性或标识。');
    checkTree(child,depth+1);
  }
}
function checkTeam(team){
  checkTree(team);
  const {name,model,archive,portraits}=team;
  if(typeof name!=='string'||!name.trim()||name!==name.trim()||name.length>80)throw Error('团队名称无效。');
  if(!portraits||typeof portraits!=='object'||Array.isArray(portraits)||Object.hasOwn(model,'archive'))
    throw Error('团队快照格式无效。');
  validate(model);
  const people=new Set(model.people.map(p=>p.id));
  for(const [id,hash] of Object.entries(portraits)){
    if(!people.has(id)||!validHash(hash))throw Error('成员头像缺少对应成员或文件标识无效。');
  }
  if(model.people.some(p=>Object.hasOwn(p,'avatarVersion'))||archive.files.some(file=>!validHash(file.sha256)))
    throw Error('附件或头像的文件标识无效。');
  // Normal saves can remove orphan links. A sync must never silently drop them.
  if(!equal(checkedArchive(archive,model.people),archive))
    throw Error('履历引用了已删除的成员，或存在未关联的档案附件。');
}
function decodeSnapshot(bytes){
  if(bytes===null)return null;
  let data;
  try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
  catch{throw Error('无法读取远端团队清单，请检查文件格式。')}
  if(!['boss-team/v1','boss-team/v2'].includes(data?.format)||typeof data.teamId!=='string'||!/^[\w-]{1,128}$/.test(data.teamId)||!data.team)
    throw Error('该分支的团队数据版本或标识不受支持。');
  checkTeam(data.team);
  if(data.format==='boss-team/v1'&&hasDocuments(data.team))throw Error('含技能文档的团队清单须使用新版格式。');
  return data;
}
function encodeSnapshot(teamId,team){
  const format=snapshotFormat(team);
  const bytes=Buffer.from(JSON.stringify({format,teamId,team},null,2)+'\n');
  if(bytes.length>manifestLimit)throw Error('团队清单超过 32 MiB，无法同步。');
  return bytes;
}
function readSnapshot(lib){
  const {active,teams,model:{archive,...model}}=lib.state(),portraits={};
  for(const p of model.people){
    if(p.avatarVersion)portraits[p.id]=p.avatarVersion;
    delete p.avatarVersion;
  }
  for(const f of archive.files)f.sha256=digest(readFile(lib.db,active,f.id).bytes);
  const team={name:teams.find(t=>t.id===active).name,model,archive,portraits};
  checkTeam(team);
  return team;
}
function blobs(team){
  const result=new Map();
  if(team){
    for(const f of team.archive.files)result.set(f.sha256,{file:f.id,size:f.size,name:f.name});
    for(const [skillId,{document}] of Object.entries(team.model.skills)){
      if(!document)continue;
      const {name,size,sha256}=document;
      if(result.has(sha256)&&result.get(sha256).size!==size)throw Error('技能文档与同一原件的大小记录不一致。');
      result.set(sha256,{skillId,document,name,size});
    }
    for(const [person,hash] of Object.entries(team.portraits))result.set(hash,{person,name:'成员头像'});
  }
  return result;
}
function localBytes(lib,ref,hash){
  const data=ref.document?require('./skill-documents.cjs').readDocument(lib,ref.skillId,ref.document)
    :ref.person?lib.db.prepare('SELECT jpeg FROM member_avatars WHERE team=? AND person=?').get(lib.active,ref.person)?.jpeg
    :readFile(lib.db,lib.active,ref.file).bytes;
  if(!data||digest(data)!==hash)throw Error('本地文件已变化，请重新同步。');
  return Buffer.from(data.buffer,data.byteOffset,data.byteLength);
}
// Inside the same SQLite transaction as the revision check and sync baseline.
function installSnapshot(lib,prior,next,readBytes,{thumbnail,verifyImage}){
  const db=lib.db,team=lib.active,{name,model,archive,portraits}=next;
  if(hasDocuments(prior)||hasDocuments(next)){
    require('./skill-documents.cjs').writeDocuments(lib,prior.model,model,(_id,doc)=>readBytes(doc.sha256));
  }
  const previous=new Map(prior.archive.files.map(f=>[f.id,f]));
  const byId=new Map(archive.files.map(f=>[f.id,f.sha256]));
  const remove=db.prepare('DELETE FROM team_archive_files WHERE team=? AND id=?');
  for(const file of archive.files)if(!equal(previous.get(file.id),file))remove.run(team,file.id);
  const metadata={...archive,files:archive.files.map(({sha256,...f})=>f)};
  writeArchive(db,team,metadata,[],model.people,thumbnail,id=>readBytes(byId.get(id)));
  savePortraits(db,team,prior.model.people,model.people);
  for(const {id} of model.people){
    const hash=portraits[id];
    if(prior.portraits[id]!==hash)
      savePortraits(db,team,[],model.people,{id,bytes:hash?readBytes(hash):null},verifyImage);
  }
  db.prepare('UPDATE teams SET name=?,model=?,revision=revision+1 WHERE id=?').run(name,JSON.stringify(model),team);
}
module.exports={manifest,manifestLimit,digest,blobPath,blobs,localBytes,readSnapshot,decodeSnapshot,encodeSnapshot,checkTeam,installSnapshot,hasDocuments};
