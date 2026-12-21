'use strict';
const {DirectoryIndex}=require('../src/directory-index.js');

const fileLimit=64*1024*1024, batchLimit=2*fileLimit;
const photoTypes=new Set(['image/jpeg','image/png','image/gif','image/webp']);
const wallAspects=new Set(['original','1:1','4:3','3:4','16:9','9:16']);
const emptyArchive=()=>({avatar:null,intros:[],defaultIntro:null,albums:[],photos:[],walls:[],homeWall:null,folders:[],entries:[],files:[]});

function initializeArchive(db){
  db.exec(`CREATE TABLE IF NOT EXISTS team_archive (
    team TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE, metadata TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS team_archive_files (
    team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, id TEXT NOT NULL, name TEXT NOT NULL,
    mime TEXT NOT NULL, bytes BLOB NOT NULL, thumb BLOB, PRIMARY KEY(team,id)) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS remove_team_archive AFTER DELETE ON teams BEGIN
      DELETE FROM team_archive WHERE team=OLD.id;
      DELETE FROM team_archive_files WHERE team=OLD.id;
    END;`);
}
function readArchive(db,team){
  const row=db.prepare('SELECT metadata FROM team_archive WHERE team=?').get(team);
  if(!row)return emptyArchive();
  const archive=JSON.parse(row.metadata);
  for(const wall of archive.walls)Object.assign(wall,wallLayout(wall));
  return archive;
}
function requireValue(ok,message){if(!ok)throw Error(message)}
function checkedWallAspect(aspect){
  requireValue(wallAspects.has(aspect),'照片墙展示比例无效。');
  return aspect;
}
function wallLayout(wall){
  requireValue(Array.isArray(wall.items),'照片墙内容无效。');
  let aspect=wall.aspect;
  if(aspect===undefined){
    // The previous format stored an optional crop on each item. A missing crop
    // meant original. Only an identical setting across the wall can be retained.
    const ratios=new Set(wall.items.map(item=>checkedWallAspect(item?.aspect??'original')));
    aspect=ratios.size===1?ratios.values().next().value:'original';
  }
  return {aspect:checkedWallAspect(aspect),items:wall.items.map(({aspect,...item})=>item)};
}
function identifier(id){return typeof id==='string'&&/^[\w-]{1,128}$/.test(id)}
function textField(text,max){return typeof text==='string'&&text.length<=max}
function fileName(name){
  return textField(name,255)&&name.trim()&&name!=='.'&&name!=='..'&&!/[\\/:*?"<>|\x00-\x1f]/.test(name);
}
function index(rows,label){
  requireValue(Array.isArray(rows),label+'列表无效。');
  const map=new Map();
  for(const row of rows){
    requireValue(row&&identifier(row.id)&&!map.has(row.id),label+'标识缺失或重复。');
    requireValue(textField(row.name,255)&&row.name.trim(),label+'名称须为 1 至 255 个字符。');
    map.set(row.id,row);
  }
  return map;
}
function checkedArchive(input,people){
  requireValue(input&&typeof input==='object'&&!Array.isArray(input),'团队档案无效。');
  const a=structuredClone(input);
  const files=index(a.files,'附件'),intros=index(a.intros,'介绍'),albums=index(a.albums,'相册'),
    photos=index(a.photos,'照片'),walls=index(a.walls,'照片墙'),folders=index(a.folders,'履历目录');
  const entries=index(a.entries,'履历'),used=new Set();
  function useFile(id,image=false){
    const f=files.get(id);
    requireValue(f,'档案引用了缺失的附件。');
    requireValue(!image||photoTypes.has(f.mime),'头像和照片支持 JPEG、PNG、WebP 或 GIF。');
    used.add(id);
  }
  for(const f of files.values()){
    requireValue(fileName(f.name)&&textField(f.mime,160)&&Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=fileLimit,'附件信息无效或超过 64 MiB。');
  }
  if(a.avatar!=null)useFile(a.avatar,true);
  requireValue(a.defaultIntro==null||intros.has(a.defaultIntro),'默认介绍不存在。');
  for(const intro of intros.values()){
    requireValue(textField(intro.text,1024*1024),'介绍文案超过 1 Mi 字符或格式无效。');
    if(intro.file!=null)useFile(intro.file);
  }
  for(const photo of photos.values()){
    requireValue(albums.has(photo.album),'照片必须归属本团队的相册。');
    useFile(photo.file,true);
  }
  requireValue(a.homeWall==null||walls.has(a.homeWall),'首页照片墙不存在。');
  for(const wall of walls.values()){
    requireValue(Array.isArray(wall.items),'照片墙内容无效。');
    const included=new Set();
    for(const item of wall.items){
      requireValue(item&&photos.has(item.photo)&&!included.has(item.photo)&&textField(item.caption??'',2000),'照片墙引用或图注无效，请检查重复或已删除的照片。');
      included.add(item.photo);
    }
    Object.assign(wall,wallLayout(wall));
  }
  new DirectoryIndex(a.folders.map(f=>({id:f.id,directory:f.parent})));
  const members=new Set(people.map(p=>p.id));
  for(const entry of entries.values()){
    requireValue(entry.folder==null||folders.has(entry.folder),'履历所属目录不存在。');
    requireValue(textField(entry.body,1024*1024)&&textField(entry.date??'',80),'履历正文或日期无效。');
    requireValue(Array.isArray(entry.files)&&new Set(entry.files).size===entry.files.length,'履历附件列表缺失或重复。');
    for(const id of entry.files)useFile(id);
    requireValue(entry.featured===undefined||typeof entry.featured==='boolean','履历展示标记无效。');
    if(entry.members!==undefined){
      requireValue(Array.isArray(entry.members)&&entry.members.every(identifier),'履历成员列表无效。');
      entry.members=[...new Set(entry.members.filter(id=>members.has(id)))];
    }
  }
  a.files=a.files.filter(f=>used.has(f.id));
  return a;
}
function imageMime(bytes){
  const b=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(b.length>=8&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  if(['GIF87a','GIF89a'].includes(b.toString('ascii',0,6)))return 'image/gif';
  if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
  return null;
}
// Caller owns the transaction, including the team's optimistic revision check.
function writeArchive(db,team,input,uploads,people,thumbnail,readSyncedFile){
  const archive=checkedArchive(input,people);
  requireValue(Array.isArray(uploads),'新增附件列表无效。');
  const existing=new Map(db.prepare('SELECT id,name,mime,length(bytes) AS size FROM team_archive_files WHERE team=?').all(team).map(f=>[f.id,f]));
  const incoming=new Map();
  let total=0;
  for(const upload of uploads){
    requireValue(upload&&identifier(upload.id)&&!incoming.has(upload.id)&&!existing.has(upload.id)&&upload.bytes instanceof Uint8Array,'附件上传重复或内容无效。');
    total+=upload.bytes.byteLength;
    requireValue(upload.bytes.byteLength<=fileLimit&&total<=batchLimit,'单个附件最多 64 MiB，每次上传最多 128 MiB。');
    incoming.set(upload.id,upload.bytes);
  }
  const put=db.prepare('INSERT INTO team_archive_files(team,id,name,mime,bytes,thumb) VALUES(?,?,?,?,?,?)');
  for(const f of archive.files){
    if(existing.has(f.id)){
      const prior=existing.get(f.id);
      requireValue(prior.name===f.name&&prior.mime===f.mime&&prior.size===f.size,'附件已变更，请重新上传。');
      existing.delete(f.id);
    }else{
      const bytes=readSyncedFile?readSyncedFile(f.id):incoming.get(f.id);
      requireValue(bytes&&bytes.byteLength===f.size,'请提供当前团队的附件原件。');
      let thumb=null;
      if(photoTypes.has(f.mime)){
        requireValue(imageMime(bytes)===f.mime,'图片格式与文件内容不符。');
        if(thumbnail)thumb=thumbnail(bytes);
      }
      put.run(team,f.id,f.name,f.mime,bytes,thumb);
      incoming.delete(f.id);
    }
  }
  requireValue(!incoming.size,'有附件尚未关联到档案。');
  const del=db.prepare('DELETE FROM team_archive_files WHERE team=? AND id=?');
  for(const id of existing.keys())del.run(team,id);
  db.prepare('INSERT INTO team_archive(team,metadata) VALUES(?,?) ON CONFLICT(team) DO UPDATE SET metadata=excluded.metadata').run(team,JSON.stringify(archive));
  return archive;
}
function clearMemberReferences(db,team,removed){
  if(!removed.size)return;
  const a=readArchive(db,team);
  let updated=false;
  for(const e of a.entries)if(e.members?.some(id=>removed.has(id))){
    e.members=e.members.filter(id=>!removed.has(id));updated=true;
  }
  if(updated)db.prepare('UPDATE team_archive SET metadata=? WHERE team=?').run(JSON.stringify(a),team);
}
function readFile(db,team,id){
  requireValue(identifier(id),'附件标识无效。');
  const row=db.prepare('SELECT id,name,mime,length(bytes) AS size,bytes FROM team_archive_files WHERE team=? AND id=?').get(team,id);
  requireValue(row,'当前团队中找不到该附件。');return row;
}
function readFileInfo(db,team,id){
  requireValue(identifier(id),'附件标识无效。');
  const row=db.prepare('SELECT id,name,mime,length(bytes) AS size FROM team_archive_files WHERE team=? AND id=?').get(team,id);
  requireValue(row,'当前团队中找不到该附件。');return row;
}
function readThumbnail(db,team,id){
  requireValue(identifier(id),'图片标识无效。');
  const row=db.prepare('SELECT mime,thumb FROM team_archive_files WHERE team=? AND id=?').get(team,id);
  requireValue(row&&photoTypes.has(row.mime),'当前团队中找不到该图片。');
  if(row.thumb)return 'data:image/png;base64,'+Buffer.from(row.thumb).toString('base64');
  const file=readFile(db,team,id);
  return 'data:'+row.mime+';base64,'+Buffer.from(file.bytes).toString('base64');
}
module.exports={checkedArchive,initializeArchive,readArchive,writeArchive,clearMemberReferences,readFile,readFileInfo,readThumbnail,fileName,fileLimit,wallLayout,checkedWallAspect};
