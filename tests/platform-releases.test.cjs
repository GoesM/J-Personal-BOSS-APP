'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {names,retainPlatforms,digest,sumText}=require('../scripts/package-all.cjs');
const {versionCode}=require('../scripts/package-android.cjs');
const {assetsFor,notesFor}=require('../scripts/release.cjs');

function fixture(t){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'boss-three-platforms-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const file=name=>path.join(temp,name);
  function write(v){
    const sums={};
    for(const name of names(v)){
      fs.writeFileSync(file(name),'fixture-'+name);
      sums[name]=digest(file(name));
    }
    fs.writeFileSync(file('SHA256SUMS.txt'),sumText(sums));
    const dir=file('linux-'+v);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,'j-personal-boss-app'),'demo');
    return sums;
  }
  return {file,temp,write};
}
test('三端清单使用同一版本，兼容发布脚本，Android versionCode 随版本递增',t=>{
  const {temp,write}=fixture(t);
  const version=require('../package.json').version;
  write(version);
  assert.equal(assetsFor(temp,version).length,4);
  const notes=notesFor(fs.readFileSync(path.join(__dirname,'../docs/CHANGELOG.md'),'utf8'),version);
  assert.equal(notes.tag,'v'+version);
  assert.equal(versionCode('1.4.4'),1004004);
  assert.ok(versionCode('1.4.999')<versionCode('1.5.0'));
  assert.throws(()=>versionCode('1.1000.0'));
});
test('只清理已验收过的本项目旧版，跨两位版本排序，不清理其他安装包',t=>{
  const {file,temp,write}=fixture(t);
  fs.writeFileSync(file('personal.apk'),'owned');
  const versions=['1.4.9','1.4.10','1.4.11'];
  for(const v of versions)retainPlatforms(temp,v,write(v));
  for(const v of versions){
    for(const f of [...names(v).slice(1),'linux-'+v])assert.equal(fs.existsSync(file(f)),v!=='1.4.9');
  }
  assert.ok(fs.existsSync(file('personal.apk')));
});
test('发现用户在旧版中添加文件时中止清理，不移除归档或 APK',t=>{
  const {file,temp,write}=fixture(t);
  for(const v of ['1.1.0','1.2.0'])retainPlatforms(temp,v,write(v));
  const own=file('linux-1.1.0/local.md');
  fs.writeFileSync(own,'keep');
  assert.throws(()=>retainPlatforms(temp,'1.3.0',write('1.3.0')),/修改/);
  assert.equal(fs.readFileSync(own,'utf8'),'keep');
  assert.ok(names('1.1.0').every(n=>fs.existsSync(file(n))));
});

