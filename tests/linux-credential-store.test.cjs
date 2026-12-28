'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Library}=require('../desktop/library.cjs');
const {settingsFile}=require('../desktop/member-agent.cjs');
const {settings}=require('../desktop/team-sync-settings.cjs');
const {requireCredentialStore}=require('../desktop/credential-store.cjs');

test('Linux 无密钥环时拒绝保存模型密钥和 Git 令牌，本地团队可照常使用',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'boss-no-keyring-'));
  const lib=new Library(dir,true);
  t.after(()=>{lib.close();fs.rmSync(dir,{recursive:true,force:true})});
  lib.update('create',{...lib.state(),name:'示例团队'});
  const fallback={
    isEncryptionAvailable:()=>true,
    getSelectedStorageBackend:()=>'basic_text',
    encryptString:()=>assert.fail('不应调用未受保护的密钥存储')
  };
  const file=path.join(dir,'member-api.json');
  const agent=settingsFile(file,fallback);
  const remote=settings(dir,fallback);
  assert.throws(()=>agent.set({base:'https://example.invalid',model:'test',key:'fixture'}),/加密服务不可用/);
  assert.equal(fs.existsSync(file),false);
  const args={...lib.state(),url:'https://example.invalid/team.git',accessToken:'fixture'};
  assert.throws(()=>remote.change(lib,args),/加密服务不可用/);
  assert.equal(remote.describe(lib).bound,false);
  assert.equal(fs.existsSync(path.join(dir,'team-credentials')),false);
  assert.equal(lib.state().teams.length,1);
});

test('桌面密钥环和采用系统安全存储的其他平台均可保存凭据',()=>{
  for(const backend of ['gnome_libsecret','kwallet6']){
    requireCredentialStore({isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>backend});
  }
  requireCredentialStore({isEncryptionAvailable:()=>true});
  assert.throws(()=>requireCredentialStore({isEncryptionAvailable:()=>false}),/加密服务不可用/);
});
