'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {normalizeRemote}=require('./team-remote.cjs');
const {proxySettings}=require('./team-proxy.cjs');
const {digest}=require('./team-snapshot.cjs');
const {requireCredentialStore}=require('./credential-store.cjs');

// The baseline must commit with the local changes. Credentials live outside
// the library and are bound to a directory, team, repository and account.
function initialize(db){
  db.exec(`CREATE TABLE IF NOT EXISTS team_sync (
    team TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    url TEXT NOT NULL, branch TEXT NOT NULL, settings TEXT NOT NULL, baseline TEXT,
    UNIQUE(url,branch));
    CREATE TRIGGER IF NOT EXISTS remove_team_sync AFTER DELETE ON teams BEGIN
      DELETE FROM team_sync WHERE team=OLD.id;
    END;`);
}
function binding(lib){
  const row=lib.db.prepare('SELECT * FROM team_sync WHERE team=?').get(lib.active);
  if(!row)return null;
  const config=JSON.parse(row.settings);
  return {...config,...normalizeRemote({...row,username:config.username}),baseline:row.baseline?JSON.parse(row.baseline):null};
}
function writeBinding(lib,config){
  const {url,branch,baseline,...rest}=config;
  lib.db.prepare(`INSERT INTO team_sync(team,url,branch,settings,baseline) VALUES(?,?,?,?,?)
    ON CONFLICT(team) DO UPDATE SET url=excluded.url,branch=excluded.branch,settings=excluded.settings,baseline=excluded.baseline`)
    .run(lib.active,url,branch,JSON.stringify({...rest,stamp:randomUUID()}),baseline?JSON.stringify(baseline):null);
}
function settings(profile,safeStorage){
  const directory=path.join(profile,'team-credentials');
  function key(lib,config){
    return digest(JSON.stringify([lib.dir,lib.active,config.url,config.username,config.credential]));
  }
  function secretFile(lib,config){
    return config?.credential?path.join(directory,key(lib,config)+'.bin'):null;
  }
  function forget(file){
    if(file)fs.rmSync(file,{force:true});
  }
  function describe(lib){
    const cfg=binding(lib),file=secretFile(lib,cfg);
    return {bound:!!cfg,url:cfg?.url||'',branch:cfg?.branch||'boss-team',username:cfg?.username||'',
      ...(cfg?proxySettings(cfg):{proxyMode:'system',proxyUrl:''}),
      lastSync:cfg?.lastSync||'',pending:!!cfg?.pending,hasToken:!!file&&fs.existsSync(file),
      attemptedAt:cfg?.pending?cfg.attemptedAt||'':'',pushError:cfg?.pending?cfg.pushError||'':''};
  }
  function credentials(lib,cfg){
    const file=secretFile(lib,cfg);
    if(!file||!fs.existsSync(file))return '';
    try{
      const secret=JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
      if(secret.key===key(lib,cfg))return secret.token;
    }catch{}
    throw Error('无法解密本机凭据，请重新填写访问令牌。');
  }
  // Testing and saving must use the same address and credential rules, but
  // testing an unsaved form must never replace a token or the sync baseline.
  function draft(prior,args){
    const remote=normalizeRemote(args),token=args.accessToken??'';
    if(typeof token!=='string'||token.length>4096||/[\x00-\x20\x7f]/.test(token))throw Error('访问令牌格式无效。');
    if(token&&!remote.url.startsWith('https:'))throw Error('本地裸仓库不需要访问令牌。');
    const same=prior?.url===remote.url;
    const cfg={...(same&&prior.branch===remote.branch?prior:{}),...remote,
      ...proxySettings({...args,url:remote.url}),
      credential:same&&prior.username===remote.username&&!args.clearToken?prior.credential:null};
    return {cfg,token};
  }
  function change(lib,args,unbind){
    let previous,created,kept;
    try{
      lib.transact(()=>{
        lib.scope(args,true);
        const prior=binding(lib);
        previous=secretFile(lib,prior);
        if(unbind){
          lib.db.prepare('DELETE FROM team_sync WHERE team=?').run(lib.active);
          return;
        }
        const {cfg,token}=draft(prior,args);
        if(lib.db.prepare('SELECT team FROM team_sync WHERE url=? AND branch=? AND team<>?').get(cfg.url,cfg.branch,lib.active))
          throw Error('已有其他团队绑定该仓库的此分支，请换一个分支。');
        if(token){
          requireCredentialStore(safeStorage);
          cfg.credential=randomUUID();
          const encrypted=safeStorage.encryptString(JSON.stringify({key:key(lib,cfg),token}));
          fs.mkdirSync(directory,{recursive:true});
          created=secretFile(lib,cfg);
          fs.writeFileSync(created,encrypted,{flag:'wx',mode:0o600});
        }
        kept=secretFile(lib,cfg);
        writeBinding(lib,cfg);
      });
    }catch(e){forget(created);throw e}
    if(previous!==kept)forget(previous);
    return describe(lib);
  }
  return {describe,credentials,draft,change,forget,secretFile};
}
module.exports={initialize,binding,writeBinding,settings};
