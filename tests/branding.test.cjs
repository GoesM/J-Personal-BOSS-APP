'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const test=require('node:test');
const {selectProfile}=require('../desktop/profile.cjs');
const {productName}=require('../package.json');

test('product, app title, Android label, Linux launcher and offline guide agree',()=>{
  const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  assert.equal(productName,'J人-团队APP');
  assert.ok(read('src/index.html').includes('<title>'+productName+'</title>'));
  assert.ok(read('android/AndroidManifest.xml').includes('android:label="'+productName+'"'));
  assert.ok(read('scripts/linux-launcher.sh').split(/\r?\n/).includes('Name='+productName));
  for(const file of ['src/product-help.js','src/workspace.js','docs/用户指南.html']){
    assert.ok(read(file).includes(productName),file);
    assert.doesNotMatch(read(file),/小老板|J人-老板/);
  }
});

test('desktop upgrades keep the configured team and session profile in place',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'team-app-profile-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const current=path.join(base,productName),former=path.join(base,'小老板APP'),first=path.join(base,'J人团队 Leader');
  const profile=()=>selectProfile(base,current);
  assert.equal(profile(),current);
  fs.mkdirSync(current);
  fs.mkdirSync(former);
  assert.equal(profile(),former);
  fs.writeFileSync(path.join(former,'location.json'),'{}');
  fs.mkdirSync(first);
  assert.equal(profile(),former);
  fs.writeFileSync(path.join(first,'location.json'),'{}');
  assert.equal(profile(),first);
  fs.writeFileSync(path.join(current,'location.json'),'{}');
  assert.equal(profile(),current);
});
