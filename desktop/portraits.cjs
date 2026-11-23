'use strict';
const {createHash}=require('node:crypto');

const avatarTable=`CREATE TABLE IF NOT EXISTS member_avatars(
  team TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  person TEXT NOT NULL,
  version TEXT NOT NULL,
  jpeg BLOB NOT NULL,
  PRIMARY KEY(team,person)
) WITHOUT ROWID`;

// Check the JPEG frame before handing it to Electron's image decoder.
function avatarBytes(bytes){
  const invalid=()=>Error('头像须为 256 × 256 像素、256 KiB 以内的 JPEG 图片。');
  if(!(bytes instanceof Uint8Array)||bytes.length<12||bytes.length>256*1024)throw invalid();
  const jpeg=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(jpeg.readUInt16BE(0)!==0xffd8||jpeg.readUInt16BE(jpeg.length-2)!==0xffd9)throw invalid();
  let frame=false;
  for(let pos=2;pos+4<jpeg.length;){
    if(jpeg[pos++]!==0xff)throw invalid();
    while(jpeg[pos]===0xff)pos++;
    if(pos+3>jpeg.length)throw invalid();
    const marker=jpeg[pos++],length=jpeg.readUInt16BE(pos);
    if(length<2||pos+length>jpeg.length-2)throw invalid();
    if([0xc0,0xc1,0xc2].includes(marker)){
      if(frame||length<8||jpeg.readUInt16BE(pos+3)!==256||jpeg.readUInt16BE(pos+5)!==256)throw invalid();
      frame=true;
    }
    if(marker===0xda){
      if(!frame||length<6||pos+length>=jpeg.length-2)throw invalid();
      return jpeg;
    }
    pos+=length;
  }
  throw invalid();
}
function savePortraits(db,team,previous,people,change,verifyImage){
  const ids=new Set(people.map(p=>p.id));
  const remove=db.prepare('DELETE FROM member_avatars WHERE team=? AND person=?');
  for(const person of previous)if(!ids.has(person.id))remove.run(team,person.id);
  if(change===undefined)return {};
  if(!change||!ids.has(change.id))throw Error('头像必须属于当前团队的成员。');
  if(change.bytes===null){
    remove.run(team,change.id);
    return {avatarVersion:null};
  }
  const jpeg=avatarBytes(change.bytes);
  if(verifyImage)verifyImage(jpeg);
  const version=createHash('sha256').update(jpeg).digest('hex');
  db.prepare('INSERT INTO member_avatars(team,person,version,jpeg) VALUES (?,?,?,?) '+
    'ON CONFLICT(team,person) DO UPDATE SET version=excluded.version,jpeg=excluded.jpeg').run(team,change.id,version,jpeg);
  return {avatarVersion:version};
}
function attachPortraitVersions(db,team,people){
  const versions=new Map(db.prepare('SELECT person,version FROM member_avatars WHERE team=?').all(team).map(row=>[row.person,row.version]));
  for(const person of people){
    if(versions.has(person.id))person.avatarVersion=versions.get(person.id);
  }
}
function readPortraits(db,team,requests){
  if(!Array.isArray(requests)||requests.length>32)throw Error('每次最多读取 32 个成员头像。');
  const get=db.prepare('SELECT jpeg FROM member_avatars WHERE team=? AND person=? AND version=?');
  const result=[];
  for(const request of requests){
    if(!request||typeof request.id!=='string'||typeof request.version!=='string'||!/^[0-9a-f]{64}$/.test(request.version))
      throw Error('头像标识无效。');
    const row=get.get(team,request.id,request.version);
    if(row)result.push({id:request.id,version:request.version,dataUrl:'data:image/jpeg;base64,'+Buffer.from(row.jpeg).toString('base64')});
  }
  return result;
}
module.exports={avatarTable,savePortraits,attachPortraitVersions,readPortraits};
