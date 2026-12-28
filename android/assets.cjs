'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const {execFileSync}=require('node:child_process');
function buildAssets(out){
  function copy(name,to=name){
    const dest=path.join(out,to);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.copyFileSync(path.join(root,name),dest);
  }
  for(const name of fs.readdirSync(path.join(root,'src'))){
    if(/\.(css|svg|js)$/.test(name))copy('src/'+name);
  }
  for(const name of fs.readdirSync(path.join(root,'src/team-icons')))if(name.endsWith('.png'))copy('src/team-icons/'+name);
  for(const name of ['fflate/umd/index.js','fflate/LICENSE','markdown-it/dist/browser/markdown-it.umd.min.js','markdown-it/LICENSE','pdfjs-dist/LICENSE']){
    copy('node_modules/'+name);
  }
  for(const dir of ['cmaps','standard_fonts']){
    for(const name of fs.readdirSync(path.join(root,'node_modules/pdfjs-dist',dir)))copy('node_modules/pdfjs-dist/'+dir+'/'+name);
  }
  for(const name of ['pdf','pdf.worker'])copy('node_modules/pdfjs-dist/legacy/build/'+name+'.min.mjs','node_modules/pdfjs-dist/build/'+name+'.mjs');
  copy('desktop/archive-slide.pptx');
  copy('docs/用户指南.html','guide.html');
  const help=path.join(out,'src/product-help.js');
  fs.writeFileSync(help,require('./help.cjs')(fs.readFileSync(help,'utf8')));
  const page=fs.readFileSync(path.join(root,'src/index.html'),'utf8')
    .replace('<html lang="zh-CN">','<html lang="zh-CN" class="mobile">')
    .replace('</head>','<link rel="stylesheet" href="mobile.css"></head>')
    .replace('<script src="design.js">','<script src="android.js"></script><script src="design.js">')
    .replace('</body>','<script src="mobile.js"></script></body>');
  fs.writeFileSync(path.join(out,'src/index.html'),page);
  execFileSync(process.execPath,[__filename,out],{cwd:root,windowsHide:true,stdio:'inherit'});
}
if(require.main===module){
  const out=process.argv[2];
  const names=fs.readdirSync(path.join(root,'src/team-icons')).filter(s=>/^[EI][NS][FT][JP]\.png$/.test(s)).map(s=>s.slice(0,4));
  require('esbuild').build({
    entryPoints:['android/app.cjs'],platform:'browser',target:'chrome110',format:'iife',bundle:true,minify:true,
    outfile:path.join(out,'src/android.js'),legalComments:'eof',inject:['./android/globals.mjs'],
    define:{ICON_NAMES:JSON.stringify(names),__dirname:JSON.stringify('/assets/desktop')},
    alias:{'node:path':'path-browserify'},
    plugins:[{name:'android-host',setup(build){
      build.onResolve({filter:/^node:(crypto|sqlite|fs|fs\/promises|os|util)$/},()=>({path:path.join(__dirname,'runtime.cjs')}));
      build.onResolve({filter:/^\.\/team-git\.cjs$/},()=>({path:path.join(__dirname,'git.cjs')}));
    }}]
  }).catch(()=>{process.exitCode=1});
}
module.exports=buildAssets;
