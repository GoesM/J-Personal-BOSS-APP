'use strict';

// Build on x86_64 Linux or from Windows with WSL. The official Electron ZIP
// stays in the normal Electron cache, outside both the repository and release.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {createRequire}=require('node:module');
const {copyDesktop}=require('./package-desktop.cjs');
const pkg=require('../package.json');
const root=path.resolve(__dirname,'..');
const electronRequire=createRequire(require.resolve('electron/package.json'));
const runtime=pkg.devDependencies.electron;
const release=path.join(root,'release');
const folder='linux-'+pkg.version;
const archive='J-Personal-BOSS-APP-'+pkg.version+'-linux-x64.tar.gz';
const checkOnly=process.argv.includes('--check');
const verifyOnly=process.argv.includes('--verify');

async function runtimeZip(){
  if(runtime!==electronRequire('./package.json').version)throw Error('Electron 版本不一致，请先运行 npm ci。');
  const checksums=electronRequire('./checksums.json');
  const input=process.argv.slice(2).find(arg=>!arg.startsWith('--'))||process.env.BOSS_ELECTRON_LINUX_ZIP;
  const zip=input?path.resolve(input):await electronRequire('@electron/get').downloadArtifact({
    version:runtime,artifactName:'electron',platform:'linux',arch:'x64',checksums,
    cacheRoot:process.env.electron_config_cache
  });
  const digest=createHash('sha256');
  for await(const chunk of fs.createReadStream(zip))digest.update(chunk);
  if(digest.digest('hex')!==checksums['electron-v'+runtime+'-linux-x64.zip']){
    throw Error('Electron Linux x64 压缩包校验失败。');
  }
  return zip;
}

async function build(){
  if(!['linux','win32'].includes(process.platform)||process.arch!=='x64')throw Error('Linux 打包需要 x64 Linux 或 Windows + WSL。');
  if(!/^\d+\.\d+\.\d+$/.test(pkg.version))throw Error('无效版本号。');
  if(checkOnly&&verifyOnly)throw Error('试打包和校验现有版本不能同时指定。');
  const target=path.join(release,folder),output=path.join(release,archive);
  const verify=verifyOnly||(!checkOnly&&(fs.existsSync(target)||fs.existsSync(output)));
  if(verify&&(!fs.existsSync(target)||!fs.existsSync(output)))throw Error('该版本 Linux 解压目录或归档缺失。');
  const zip=await runtimeZip();
  fs.mkdirSync(release,{recursive:true});
  const stage=fs.mkdtempSync(path.join(release,'.build-linux-'));
  try{
    const packageDir=path.join(stage,folder);
    await electronRequire('@electron-internal/extract-zip').extract(zip,{dir:packageDir});
    if(fs.readFileSync(path.join(packageDir,'version'),'utf8').trim()!==runtime)throw Error('Electron Linux 版本不一致。');
    fs.unlinkSync(path.join(packageDir,'resources','default_app.asar'));
    fs.renameSync(path.join(packageDir,'electron'),path.join(packageDir,'j-personal-boss-app'));
    // Convert line endings even on Windows checkouts with core.autocrlf.
    const installer=fs.readFileSync(path.join(__dirname,'linux-launcher.sh'),'utf8').replace(/\r\n/g,'\n');
    fs.writeFileSync(path.join(packageDir,'install-launcher.sh'),installer,{mode:0o755});
    copyDesktop(packageDir);
    const args=['scripts/linux-package.py',path.relative(root,stage).split(path.sep).join('/'),pkg.version,verify?'verify':'build'];
    const opts={cwd:root,stdio:'inherit',windowsHide:true,timeout:600000};
    if(process.platform==='win32'){
      // Prefer the tested Ubuntu image if present without changing the user's
      // default WSL distribution. Explicit build settings always take priority.
      const names=execFileSync('wsl.exe',['--list','--quiet'],{windowsHide:true,encoding:'utf16le'}).split(/\r?\n/).map(name=>name.trim());
      const selected=process.env.BOSS_WSL_DISTRO||names.find(name=>name==='Ubuntu-24.04');
      const distro=selected?['-d',selected]:[];
      execFileSync('wsl.exe',[...distro,'--exec','python3',...args],opts);
    }else execFileSync('python3',args,opts);
    if(verify)return;
    if(!fs.statSync(path.join(stage,archive)).size)throw Error('Linux 归档为空。');
    if(checkOnly)return;
    fs.renameSync(packageDir,target);
    try{fs.renameSync(path.join(stage,archive),output)}
    catch(error){fs.renameSync(target,packageDir);throw error}
    console.log(target,output);
  }finally{
    fs.rmSync(stage,{force:true,recursive:true,maxRetries:4,retryDelay:150});
  }
}

build().catch(error=>{console.error(error);process.exitCode=1});
