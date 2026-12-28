'use strict';
const {Buffer}=require('buffer/');
const path=require('path-browserify');
const native=window.BossNative, pending=new Map();
let seq=0;

// Large attachments travel separately from JSON. A WebView callback only
// carries the numeric request ID, never a path, credential or document.
function store(bytes){
  const id=String(++seq);
  const b=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  native.start(id,b.length);
  for(let i=0;i<b.length;i+=196608)native.append(id,b.subarray(i,i+196608).toString('base64'));
  return {blobId:id};
}
function parse(json){
  const r=JSON.parse(json,(key,item)=>{
    if(item&&typeof item==='object'&&typeof item.blobId==='string'&&typeof item.size==='number'){
      const bytes=Buffer.alloc(item.size);
      try{
        for(let i=0;i<bytes.length;i+=196608)bytes.set(Buffer.from(native.chunk(item.blobId,i),'base64'),i);
      }finally{native.release(item.blobId)}
      return bytes;
    }
    return item;
  });
  if(!r.ok)throw Object.assign(Error(r.error),{code:r.code});
  return r.value;
}
const call=(op,data={})=>parse(native.call(op,JSON.stringify(data)));
function invoke(op,args={}){
  return new Promise((resolve,reject)=>{
    const id=String(++seq);
    pending.set(id,{resolve,reject});
    try{native.enqueue(id,op,JSON.stringify(args))}
    catch(e){pending.delete(id);reject(e)}
  });
}
window.bossReady=id=>{
  const item=pending.get(id);
  if(!item)return;
  pending.delete(id);
  try{item.resolve(parse(native.take(id)))}catch(e){item.reject(e)}
};
const blob=data=>store(typeof data==='string'?Buffer.from(data):data);
const stat=name=>{
  const v=call('stat',{name});
  return !v?undefined:{...v,nlink:1,isFile:()=>!v.dir,isDirectory:()=>v.dir,isSymbolicLink:()=>false};
};
function needStat(name){
  const value=stat(name);
  if(!value)throw Object.assign(Error('文件未找到'),{code:'ENOENT'});
  return value;
}
const realpathSync=name=>{needStat(name);return path.resolve('/',name)};
realpathSync.native=realpathSync;
const fs={
  realpathSync,existsSync:name=>!!stat(name),
  lstatSync:(name,opts)=>opts?.throwIfNoEntry===false?stat(name):needStat(name),
  mkdirSync:(name,opts)=>call('mkdir',{name,recursive:!!opts?.recursive}),
  mkdtempSync(prefix){const name=prefix+crypto.randomUUID();this.mkdirSync(name);return name},
  renameSync:(name,to)=>call('move',{name,to}),
  rmSync:(name,opts)=>call('rm',{name,recursive:!!opts?.recursive,force:!!opts?.force}),
  readFileSync(name,encoding){
    const b=name==='/assets/desktop/archive-slide.pptx'?call('asset',{name:'desktop/archive-slide.pptx'}):call('read',{name});
    return encoding==='utf8'||encoding?.encoding==='utf8'?b.toString('utf8'):b;
  },
  readdirSync(name,opts){
    const files=call('list',{name});
    return opts?.withFileTypes?files.map(f=>({...stat(path.join(name,f)),name:f})):files;
  },
  writeFileSync:(name,data,opts)=>call('write',{name,data:blob(data),exclusive:opts?.flag==='wx'})
};
fs.promises={
  readFile:async(...a)=>fs.readFileSync(...a),writeFile:async(...a)=>fs.writeFileSync(...a),
  mkdir:async(...a)=>fs.mkdirSync(...a),unlink:async n=>fs.rmSync(n),
  rm:async(...a)=>fs.rmSync(...a),rmdir:async n=>fs.rmSync(n),stat:async n=>needStat(n),
  lstat:async n=>needStat(n),readdir:async n=>fs.readdirSync(n),
  readlink:async()=>{throw Error('不支持链接')},symlink:async()=>{throw Error('不支持链接')}
};
class DatabaseSync{
  constructor(file){this.id=call('open',{file})}
  close(){call('close',{id:this.id})}
  exec(sql){
    // Schema DDL can contain triggers with embedded semicolons.
    for(const q of sql.trim().split(/;\s*(?=CREATE |PRAGMA |BEGIN IMMEDIATE|COMMIT)/i)){
      const stmt=q.trim().replace(/;$/,'');
      if(stmt)this.prepare(stmt).run();
    }
  }
  prepare(sql){
    const run=(params,query)=>call('db',{id:this.id,query,sql,params:params.map(v=>v instanceof Uint8Array?blob(v):v)});
    const all=(...p)=>run(p,true);
    return {all,iterate:all,get:(...p)=>all(...p)[0],run:(...p)=>run(p,false)};
  }
}
const safeStorage={
  isEncryptionAvailable:()=>true,
  encryptString:text=>call('seal',{text}),
  decryptString:data=>call('unseal',{data:blob(data)})
};
function createHash(name){
  if(name!=='sha256')throw Error('仅支持 SHA-256');
  const chunks=[];
  return {
    update(data){chunks.push(Buffer.from(data));return this},
    digest(format){return call('digest',{data:blob(chunks.length===1?chunks[0]:Buffer.concat(chunks))}).toString(format)}
  };
}
async function request(url,opts={}){
  const {method='GET',headers={},body,proxy='system',signal}=opts;
  if(signal?.aborted)throw signal.reason;
  const work=invoke('send',{url,method,headers,proxy,body:body==null?null:blob(body)});
  let abort;
  try{
    const {status,headers,bytes}=await (signal?Promise.race([work,new Promise((_,reject)=>{
      abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});
    })]):work);
    return {status,headers,bytes,ok:status>=200&&status<300,json:async()=>JSON.parse(bytes.toString('utf8'))};
  }finally{if(abort)signal.removeEventListener('abort',abort)}
}
module.exports={...fs,fs,call,invoke,blob,request,DatabaseSync,safeStorage,createHash,randomUUID:()=>crypto.randomUUID(),
  tmpdir:()=>'/tmp',isDeepStrictEqual:require('fast-deep-equal/es6')};

