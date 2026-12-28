'use strict';
const fs=require('node:fs'),path=require('node:path');

// v1.4.4 used the original Leader profile when present, otherwise the then
// current product name. Reuse it in place, including encrypted preferences.
function selectProfile(appData,current){
  const previous=['J人团队 Leader','小老板APP'].map(name=>path.join(appData,name));
  const configured=[current,...previous].find(dir=>fs.existsSync(path.join(dir,'location.json')));
  if(configured)return configured;
  // An empty directory created by Electron is not evidence of a configured app.
  if(fs.existsSync(path.join(current,'appearance.json')))return current;
  return previous.find(dir=>fs.statSync(dir,{throwIfNoEntry:false})?.isDirectory())||current;
}
module.exports={selectProfile};
