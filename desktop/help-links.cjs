'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');

// Only the main process supplies targets. Never pass renderer strings to the shell.
const links=new Map([
  ['github','https://github.com/GoesM/J-Personal-BOSS-APP'],
  ['api','https://api-docs.deepseek.com/zh-cn/'],
  ['keys','https://platform.deepseek.com/api_keys'],
  ['pricing','https://api-docs.deepseek.com/zh-cn/quick_start/pricing']
]);

function createHelpOpener({shell,packaged,executable}){
  const guide=path.join(packaged?path.dirname(executable):path.join(__dirname,'../docs'),'用户指南.html');
  return async function openHelp(key){
    if(key==='guide'){
      const file=await fs.lstat(guide).catch(()=>null);
      if(!file?.isFile())throw Error('未找到离线用户指南，请重新完整解压应用。');
      const error=await shell.openPath(guide).catch(()=>true);
      if(error)throw Error('无法打开离线用户指南，请使用浏览器打开「用户指南.html」。');
    }else{
      const url=links.get(key);
      if(!url)throw Error('不支持的帮助入口。');
      try{await shell.openExternal(url)}
      catch{throw Error('无法打开浏览器，请检查默认浏览器设置。')}
    }
    return null;
  };
}
module.exports={createHelpOpener,links};
