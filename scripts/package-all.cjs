'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {unzipSync}=require('fflate');
const {copyDesktop}=require('./package-desktop.cjs');
const {version,productName}=require('../package.json');
const windowsExe=productName+'.exe';
const root=path.resolve(__dirname,'..'),release=path.join(root,'release');
const names=v=>['win-x64.zip','linux-x64.tar.gz','android.apk'].map(s=>'J-Personal-BOSS-APP-'+v+'-'+s);
const sha=b=>createHash('sha256').update(b).digest('hex');
function digest(file){
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||!stat.size)throw Error('发行物为空或不是常规文件 '+file);
  const hash=createHash('sha256'),fd=fs.openSync(file,'r'),buf=Buffer.alloc(1024*1024);
  try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null)))hash.update(buf.subarray(0,n))}
  finally{fs.closeSync(fd)}
  return hash.digest('hex');
}
function inventory(dir,prefix='',files={}){
  if(!fs.lstatSync(dir).isDirectory())throw Error('解压目录不存在或是链接 '+dir);
  for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
    const file=path.join(dir,entry.name),rel=prefix+entry.name;
    if(entry.isDirectory())inventory(file,rel+'/',files);
    else if(entry.isFile())files[rel]=digest(file);
    else throw Error('发现链接或特殊文件 '+file);
  }
  return files;
}
function verifyWindows(){
  const dir=path.join(release,'windows-'+version);
  const actual=inventory(dir);
  const temp=fs.mkdtempSync(path.join(release,'.verify-'));
  try{
    copyDesktop(temp);
    const source=inventory(temp);
    if(!actual[windowsExe]||Object.keys(source).some(n=>actual[n]!==source[n])||
        Object.keys(actual).some(n=>n.startsWith('resources/app/')&&!source[n]))throw Error('Windows 包与工作区不符');
    const entries=unzipSync(fs.readFileSync(path.join(release,names(version)[0])));
    for(const [entryName,content] of Object.entries(entries)){
      // Windows Compress-Archive can store backslashes even inside a ZIP.
      const key=entryName.replaceAll('\\','/');
      if(key.endsWith('/'))continue;
      if(!Object.hasOwn(actual,key)||actual[key]!==sha(content))throw Error('Windows ZIP 内容不符 '+key);
      delete actual[key];
    }
    if(Object.keys(actual).length)throw Error('Windows 解压目录存在额外文件');
  }finally{fs.rmSync(temp,{force:true,recursive:true})}
  console.log('PASS Windows ZIP / extracted application / sources');
}
function sumText(sums){return Object.entries(sums).map(([n,hash])=>hash+'  '+n+'\n').join('')}
function versionOrder(a,b){
  const x=a.split('.').map(Number),y=b.split('.').map(Number);
  return y[0]-x[0]||y[1]-x[1]||y[2]-x[2];
}
// Only the multi-platform build writes these receipts. Never remove an
// unrecognized package, a user-edited unpacked tree, or a symlink.
function retainPlatforms(folder,current,sums){
  const receipts=path.join(folder,'.verified');
  fs.mkdirSync(receipts,{recursive:true});
  if(!fs.lstatSync(receipts).isDirectory())throw Error('校验目录异常');
  const filename=v=>path.join(receipts,v+'.json');
  const contents=JSON.stringify({sums,linux:inventory(path.join(folder,'linux-'+current))});
  if(fs.existsSync(filename(current))){
    if(fs.readFileSync(filename(current),'utf8')!==contents)throw Error('同一正式版本的发行物发生变化，请升级版本号');
  }else fs.writeFileSync(filename(current),contents,{flag:'wx'});
  const versions=fs.readdirSync(receipts).filter(f=>/^\d+\.\d+\.\d+\.json$/.test(f)).map(f=>f.slice(0,-5)).sort(versionOrder);
  if(versions[0]!==current)throw Error('已有更新的发行版本。');
  const obsolete=[];
  for(const v of versions.slice(2)){
    const {sums,linux}=JSON.parse(fs.readFileSync(filename(v),'utf8'));
    const dir=path.join(folder,'linux-'+v);
    if(fs.existsSync(dir)&&JSON.stringify(inventory(dir))!==JSON.stringify(linux))throw Error('请检查曾被修改的旧 Linux 解压目录 '+dir);
    const files=names(v).slice(1).filter(n=>fs.existsSync(path.join(folder,n)));
    for(const f of files)if(digest(path.join(folder,f))!==sums[f])throw Error('旧发行物已被修改 '+f);
    obsolete.push({dir,files,receipt:filename(v)});
  }
  for(const {dir,files,receipt} of obsolete){
    if(fs.existsSync(dir))fs.rmSync(dir,{recursive:true});
    for(const f of files)fs.unlinkSync(path.join(folder,f));
    fs.unlinkSync(receipt);
  }
}
function run(command,args,env=process.env){
  execFileSync(command,args,{cwd:root,stdio:'inherit',windowsHide:true,env});
}
function script(name,args=[],env){run(process.execPath,['scripts/package-'+name+'.cjs',...args],env)}
function build(verify){
  if(!/^\d+\.\d+\.\d+$/.test(version)||require('../package-lock.json').packages[''].version!==version||
     require('../package-lock.json').version!==version)throw Error('请同步更新 package.json、package-lock.json 版本号。');
  if(!verify&&process.platform!=='win32')throw Error('请在 Windows 构建机上执行三端打包。');
  const [win,,apk]=names(version);
  if(!verify){
    run(process.execPath,['--test','tests/*.test.cjs']);
    if(!fs.existsSync(path.join(release,apk)))script('android');
    if(!fs.existsSync(path.join(release,win)))script('win',[],{...process.env,BOSS_STAGE_ONLY:'1'});
  }
  script('android',['--verify']);
  verifyWindows();
  script('linux',verify?['--verify']:[]);
  const sums=Object.fromEntries(names(version).map(f=>[f,digest(path.join(release,f))]));
  const manifest=path.join(release,'SHA256SUMS.txt'),body=sumText(sums);
  if(verify){
    if(fs.readFileSync(manifest,'utf8')!==body)throw Error('三端校验清单不匹配');
  }else{
    retainPlatforms(release,version,sums);
    const stage=manifest+'.'+process.pid+'.tmp';
    fs.writeFileSync(stage,body,{flag:'wx'});
    fs.renameSync(stage,manifest);
    const powershell=(file,arg)=>run('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,file),arg]);
    powershell('update-release-shortcut.ps1',path.join(release,'windows-'+version,windowsExe));
    powershell('retain-releases.ps1',version);
  }
  console.log('PASS v'+version+' Windows + Linux + Android\n'+body);
}
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length&&args.join(' ')!=='--verify')throw Error('用法：node scripts/package-all.cjs [--verify]');
  build(args.length>0);
}
module.exports={names,inventory,digest,sumText,retainPlatforms,versionOrder};

