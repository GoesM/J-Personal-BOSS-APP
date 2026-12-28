'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function copyDesktop(packageDir){
  fs.copyFileSync(path.join(root,'docs','用户指南.html'),path.join(packageDir,'用户指南.html'));
  const appDir=path.join(packageDir,'resources','app');
  fs.mkdirSync(appDir,{recursive:true});
  for(const folder of ['src','desktop','src/team-icons']){
    const dest=path.join(appDir,folder);
    fs.mkdirSync(dest,{recursive:true});
    for(const file of fs.readdirSync(path.join(root,folder),{withFileTypes:true})){
      if(file.isFile()&&!/^mobile\.(css|js)$/.test(file.name))fs.copyFileSync(path.join(root,folder,file.name),path.join(dest,file.name));
    }
  }
  fs.copyFileSync(path.join(root,'package.json'),path.join(appDir,'package.json'));
  const lib=path.join(appDir,'node_modules','fflate');
  fs.mkdirSync(path.join(lib,'umd'),{recursive:true});
  for(const file of ['umd/index.js','LICENSE'])
    fs.copyFileSync(path.join(root,'node_modules','fflate',file),path.join(lib,file));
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
}
module.exports={copyDesktop};
