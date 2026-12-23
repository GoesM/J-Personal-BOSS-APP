'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const pkg=require('../package.json');
const supersedes=process.argv[3];
if(supersedes&&!/^--supersedes=\d+\.\d+\.\d+$/.test(supersedes))throw Error('Invalid superseded version');
const dist=process.argv[2]?path.resolve(process.argv[2]):path.dirname(require('electron'));
if(fs.readFileSync(path.join(dist,'version'),'utf8').trim()!==pkg.devDependencies.electron)throw Error('Electron runtime version mismatch');
const release=path.join(root,'release');
const target=path.join(release,'windows-'+pkg.version);
const zip=path.join(release,'J-Personal-BOSS-APP-'+pkg.version+'-win-x64.zip');
if(fs.existsSync(target)||fs.existsSync(zip))throw Error('该版本发行物已存在，请使用新版本号或先移出旧包。');
const stage=fs.mkdtempSync(path.join(release,'.build-'));
const packageDir=path.join(stage,'win-unpacked');
fs.cpSync(dist,packageDir,{recursive:true,filter:source=>path.basename(source)!=='default_app.asar'});
fs.renameSync(path.join(packageDir,'electron.exe'),path.join(packageDir,'小老板APP.exe'));
fs.copyFileSync(path.join(root,'docs','用户指南.html'),path.join(packageDir,'用户指南.html'));
const appDir=path.join(packageDir,'resources','app');
fs.mkdirSync(appDir,{recursive:true});
for(const folder of ['src','desktop','src/team-icons']){
  const dest=path.join(appDir,folder);
  fs.mkdirSync(dest,{recursive:true});
  for(const file of fs.readdirSync(path.join(root,folder),{withFileTypes:true})){
    if(file.isFile())fs.copyFileSync(path.join(root,folder,file.name),path.join(dest,file.name));
  }
}
fs.copyFileSync(path.join(root,'package.json'),path.join(appDir,'package.json'));
const lib=path.join(appDir,'node_modules','fflate');
fs.mkdirSync(path.join(lib,'umd'),{recursive:true});
for(const file of ['umd/index.js','LICENSE'])
  fs.copyFileSync(path.join(root,'node_modules','fflate',file),path.join(lib,file));
const archive=path.join(stage,'app.zip');
// Reader assets are bundled locally. Never load a viewer or fonts from a CDN.
const readerFiles=['markdown-it/dist/browser/markdown-it.umd.min.js','markdown-it/LICENSE',
  'pdfjs-dist/build/pdf.mjs','pdfjs-dist/build/pdf.worker.mjs','pdfjs-dist/LICENSE'];
for(const folder of ['pdfjs-dist/cmaps','pdfjs-dist/standard_fonts']){
  for(const entry of fs.readdirSync(path.join(root,'node_modules',folder),{withFileTypes:true})){
    if(entry.isFile())readerFiles.push(path.join(folder,entry.name));
  }
}
for(const file of readerFiles){
  const output=path.join(appDir,'node_modules',file);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.copyFileSync(path.join(root,'node_modules',file),output);
}
execFileSync(path.join(packageDir,'小老板APP.exe'),['--smoke-test'],{stdio:'inherit',windowsHide:true,timeout:360000});
execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'archive.ps1'),packageDir,archive],{stdio:'inherit'});
fs.renameSync(packageDir,target);
fs.renameSync(archive,zip);
fs.rmdirSync(stage);
execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'update-release-shortcut.ps1'),path.join(target,'小老板APP.exe')],{stdio:'inherit'});
console.log(target,zip);
execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'retain-releases.ps1'),pkg.version,...(supersedes?['-Supersedes',supersedes.slice('--supersedes='.length)]:[])],{stdio:'inherit'});
