'use strict';
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {TaskGraph,TASK_STATES}=require('../src/task-graph.js');
const {avatarTable,savePortraits,attachPortraitVersions,readPortraits}=require('./portraits.cjs');
const archiveStore=require('./archive-store.cjs');
const documents=require('./skill-documents.cjs');

const filename = 'J-Team-Leader.sqlite';
function emptyTeam() {
  return {spaces:[],people:[],memberFields:[],chains:[],cards:[],taskEdges:[],skills:{},skillEdges:[]};
}
function cleanName(value) {
  if(typeof value!=='string'||!value.trim()||value.trim().length>80) throw Error('名称须为 1–80 个字符。');
  return value.trim();
}
function validate(model) {
  function check(ok){if(!ok)throw Error('团队数据结构或关联不完整。')}
  function validTime(value){
    return typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
  }
  function checkCardSize(size){
    if(size===undefined)return;
    check(size&&Number.isInteger(size.width)&&size.width>=180&&size.width<=900&&
      Number.isInteger(size.height)&&size.height>=64&&size.height<=640);
  }
  function byId(rows){
    check(Array.isArray(rows));
    const result=new Map();
    for(const row of rows){check(row && typeof row.id==='string' && /^[\w-]+$/.test(row.id) && !result.has(row.id));cleanName(row.name);result.set(row.id,row)}
    return result;
  }
  function checkBoardLayout(item){
    const p=item.boardLayout;
    if(p===undefined)return;
    check(p&&typeof p==='object'&&[p.x,p.y].every(v=>v===undefined||Number.isFinite(v)));
    check(p.width===undefined||(Number.isInteger(p.width)&&p.width>=180&&p.width<=900));
    check(p.height===undefined||(Number.isInteger(p.height)&&p.height>=90&&p.height<=640));
  }
  const spaces=byId(model.spaces), people=byId(model.people), cards=byId(model.cards), chains=byId(model.chains);
  check(model.peopleDisplay===undefined||['compact','avatars'].includes(model.peopleDisplay));
  const fields=byId(model.memberFields),names=new Set(['姓名','性别','备注','技能树','在队状态']);
  for(const f of fields.values()){
    const name=cleanName(f.name).toLocaleLowerCase();
    check(/^f-[\w-]+$/.test(f.id)&&!names.has(name));names.add(name);
  }
  check(model.skills && typeof model.skills==='object' && !Array.isArray(model.skills));
  for(const [id,skill] of Object.entries(model.skills)){
    check(/^[\w-]+$/.test(id)&&skill&&typeof skill.note==='string');
    if(skill.document!==undefined)documents.validateDocument(skill.document);
    if(skill.parent!=null&&model.skills[skill.parent]?.document)throw Error('文档技能卡不能包含子技能，请先转换为普通技能。');
    checkCardSize(skill.cardSize);
    cleanName(skill.name);check([skill.x,skill.y].every(v=>Number.isFinite(v)));
  }
  const {DirectoryIndex}=require('../src/directory-index.js');
  const folders=new DirectoryIndex(model.skillFolders??[]);new DirectoryIndex(model.spaces);
  for(const folder of folders.nodes.values()){checkBoardLayout(folder);cleanName(folder.name);check(!Object.hasOwn(model.skills,folder.id))}
  for(const skill of Object.values(model.skills))if(skill.directory!=null)check(folders.nodes.has(skill.directory)&&!skill.parent);
  for(const s of model.spaces){
    checkBoardLayout(s);check(s.chainOnly===undefined||typeof s.chainOnly==='boolean');check(s.grouped===undefined||typeof s.grouped==='boolean');
    if(s.chainOnly)check(!s.grouped);
  }
  check(Array.isArray(model.skillEdges));
  const pairs=new Set();
  for(const e of model.skillEdges){
    check(e&&Object.hasOwn(model.skills,e.from)&&Object.hasOwn(model.skills,e.to)&&e.from!==e.to&&typeof e.label==='string'&&e.label.length<=80);
    const key=JSON.stringify([e.from,e.to]);check(!pairs.has(key));pairs.add(key);
  }
  const validSkills=ids=>Array.isArray(ids)&&ids.every(id=>Object.hasOwn(model.skills,id));
  for(const p of people.values()){
    check(['在队','已离队'].includes(p.status));
    check((p.exploring===undefined||validSkills(p.exploring))&&validSkills(p.skills)&&['','男','女','其他','不愿透露'].includes(p.gender));
    check(p.info&&typeof p.info==='object'&&!Array.isArray(p.info));
    for(const [id,value] of Object.entries(p.info))check(fields.has(id)&&typeof value==='string');
  }
  const {SkillHierarchy}=require('../src/skill-hierarchy.js');
  new SkillHierarchy(model);
  for(const c of cards.values()){
    check(spaces.has(c.space)&&Array.isArray(c.owners)&&new Set(c.owners).size===c.owners.length&&c.owners.every(id=>people.has(id)));
    check(TASK_STATES.includes(c.status)&&typeof c.block==='string');
    if(c.status==='阻塞'&&!c.block.trim())throw Error('请填写「'+c.name+'」的阻塞原因。');
    if(c.status!=='阻塞'&&c.block)throw Error('只有阻塞任务可以填写阻塞原因。');
    check(c.completedAt===undefined||(c.status==='已完成'&&validTime(c.completedAt)));
    checkCardSize(c.cardSize);
    if(c.canvasPosition!==undefined)check(c.canvasPosition&&Number.isFinite(c.canvasPosition.x)&&Number.isFinite(c.canvasPosition.y));
  }
  for(const s of spaces.values()){
    check(s.type==='project');check(s.archivedAt===undefined||validTime(s.archivedAt));
    if(s.type==='project')check(chains.get(s.main)?.space===s.id&&chains.get(s.main).parent===null);
  }
  for(const ch of chains.values()){
    const s=spaces.get(ch.space);
    check(s?.type==='project' && (ch.parent===null?s.main===ch.id:cards.get(ch.parent)?.space===s.id) && Array.isArray(ch.order));
    for(const id of ch.order)check(cards.get(id)?.space===ch.space);
  }
  return new TaskGraph(model);
}
// Older versions could put a canvas and a directory in one space. Keep the canvas
// ID (task ownership, layout and deep links), and give its directory a stable ID.
function separateLegacyProjectFolders(team){
  const parents=new Set(team.spaces.map(s=>s.directory).filter(Boolean));
  const occupied=new Set([...team.spaces,...team.chains].map(item=>item.id));
  const chains=new Map(team.chains.map(ch=>[ch.id,ch]));
  const withTasks=new Set(team.cards.map(c=>c.space));
  const folders=new Map();
  function unused(base){
    let id=base;
    for(let suffix=2;occupied.has(id);suffix++)id=base+'-'+suffix;
    occupied.add(id);return id;
  }
  for(const s of team.spaces){
    if(s.chainOnly||(!s.grouped&&!parents.has(s.id)))continue;
    if(s.grouped&&!s.keepMain&&!withTasks.has(s.id))continue;
    const folder={...s,id:unused('folder-'+s.id),main:unused('folder-main-'+s.main),grouped:true,chainOnly:false};
    delete folder.keepMain;
    const main=chains.get(s.main);
    if(main.name!=='主任务链')s.name=main.name;
    s.chainOnly=true;
    delete s.grouped;delete s.keepMain;delete s.archivedAt;
    folders.set(s.id,folder);
    team.chains.push({id:folder.main,space:folder.id,name:'主任务链',parent:null,order:[]});
  }
  if(!folders.size)return;
  team.spaces=team.spaces.flatMap(s=>{
    const folder=folders.get(s.id),parent=folders.get(s.directory);
    if(!folder){if(parent)s.directory=parent.id;return [s]}
    if(parent)folder.directory=parent.id;
    s.directory=folder.id;
    return [folder,s];
  });
}
class Library {
  constructor(directory, create=false) {
    this.dir=fs.realpathSync(directory);
    const file=path.join(this.dir,filename);
    const existing=fs.existsSync(file);
    if(!existing&&!create)throw Error('找不到原数据文件。请重新连接正确的数据目录。');
    this.db=new DatabaseSync(file);
    try {
      this.db.exec('PRAGMA busy_timeout=3000');
      if(!existing){
        this.db.exec(`BEGIN IMMEDIATE;
          CREATE TABLE teams(id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, revision INTEGER NOT NULL, model TEXT NOT NULL);
          CREATE TABLE library_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
          PRAGMA application_id=1247030340;
          ${avatarTable};
          PRAGMA user_version=8;
          COMMIT;`);
      }
      if(this.db.prepare('PRAGMA application_id').get().application_id!==1247030340)throw Error('此文件的数据格式不受当前版本支持。');
      const version=this.db.prepare('PRAGMA user_version').get().user_version;
      if([1,2,3,4,5,6,7].includes(version))this.upgrade(file,version);
      else if(version!==8&&version!==9)throw Error('此文件的数据格式不受当前版本支持。');
      this.token=randomUUID();
      require('./usage.cjs').initializeUsage(this.db);
      archiveStore.initializeArchive(this.db);
      documents.initializeDocuments(this.db);
      require('./team-sync-settings.cjs').initialize(this.db);
      const last=this.db.prepare("SELECT value FROM library_settings WHERE key='active'").get()?.value;
      this.active=this.list().find(t=>t.id===last)?.id || this.list()[0]?.id || null;
      this.state();
    } catch(e){this.close();throw e}
  }
  close(){this.db.close()}
  upgrade(file,version){
    this.db.prepare('VACUUM INTO ?').run(file+'.v'+version+'-'+randomUUID()+'.bak');
    this.transact(()=>{
      const current=this.db.prepare('PRAGMA user_version').get().user_version;
      if(current>=8)return;
      if(current<6)this.upgradeTasks(current);
      if(current>=6){
        for(const row of this.db.prepare('SELECT id,model FROM teams').all()){
          const team=JSON.parse(row.model),edges=team.taskEdges.filter(edge=>edge.kind!=='related');
          if(edges.length===team.taskEdges.length)continue;
          team.taskEdges=edges;validate(team);
          this.db.prepare('UPDATE teams SET model=?,revision=revision+1 WHERE id=?').run(JSON.stringify(team),row.id);
        }
      }
      this.db.exec(avatarTable);
      this.db.exec('PRAGMA user_version=8');
    });
  }
  upgradeTasks(version){
    const {migrateTeam}=require('./skill-migration.cjs');
    for(const row of this.db.prepare('SELECT id,model FROM teams').all()){
      const prior=JSON.parse(row.model);
      const m=version>=3?prior:migrateTeam(prior,version);
      if(version<4)for(const skill of Object.values(m.skills))skill.parent=null;
      // Old chain order only describes layout. A dependency requires a user-created edge.
      m.taskEdges=[];
      for(const c of m.cards){
        if(!Number.isFinite(c.progress)||c.progress<0||c.progress>100)throw Error('旧任务「'+c.name+'」的进度无效，无法迁移。');
        c.owners=c.person?[c.person]:[];
        c.block=(c.block||'').trim();
        c.status=c.block?'阻塞':c.progress===100?'已完成':c.progress>0?'推进中':'未开始';
        c.note??='';c.due??='';
        delete c.person;delete c.progress;delete c.skills;
      }
      validate(m);
      this.db.prepare('UPDATE teams SET model=?,revision=revision+1 WHERE id=?').run(JSON.stringify(m),row.id);
    }
  }
  list(){return this.db.prepare('SELECT id,name FROM teams ORDER BY rowid').all()}
  row(id){const row=this.db.prepare('SELECT * FROM teams WHERE id=?').get(id);if(!row)throw Error('团队不存在，请重新打开团队列表。');return row}
  state(){
    const teams=this.list();
    if(!teams.some(t=>t.id===this.active))this.active=teams[0]?.id||null;
    const row=this.active?this.row(this.active):null;
    const model=row?JSON.parse(row.model):null;
    if(model){
      validate(model);
      separateLegacyProjectFolders(model);
      attachPortraitVersions(this.db,this.active,model.people);
      model.archive=archiveStore.readArchive(this.db,this.active);
    }
    return {dir:this.dir,teams,active:this.active,token:this.token,revision:row?.revision||0,model};
  }
  avatars(args){
    this.scope(args);
    if(!this.active)throw Error('请先选择团队。');
    return readPortraits(this.db,this.active,args.requests);
  }
  saveArchive(args,thumbnail){
    return this.transact(()=>{
      this.scope(args,true);
      const team=this.row(this.active),people=JSON.parse(team.model).people;
      const archive=archiveStore.writeArchive(this.db,team.id,args.archive,args.uploads??[],people,thumbnail);
      this.db.prepare('UPDATE teams SET revision=revision+1 WHERE id=?').run(team.id);
      return {revision:team.revision+1,archive};
    });
  }
  readArchiveFile(args){
    this.scope(args);return archiveStore.readFile(this.db,this.active,args.id);
  }
  archiveFileInfo(args){
    this.scope(args);return archiveStore.readFileInfo(this.db,this.active,args.id);
  }
  archiveThumbnail(args){
    this.scope(args);return archiveStore.readThumbnail(this.db,this.active,args.id);
  }
  scope(args,write=false){
    if(args.token!==this.token||args.active!==this.active)throw Error('数据目录或当前团队已切换，请刷新后重试。');
    if(write&&this.row(this.active).revision!==args.revision)throw Error('磁盘上的数据已更新，请重新载入。');
  }
  remember(id){
    this.db.prepare("INSERT OR REPLACE INTO library_settings VALUES ('active',?)").run(id||'');
    this.active=id;
  }
  prepareDocuments(model,uploads){
    if(!Object.values(model?.skills??{}).some(s=>s?.document)||this.db.prepare('PRAGMA user_version').get().user_version!==8)return;
    validate(model);
    if(uploads!==undefined)documents.verifyFirstImport(model,uploads);
    // VACUUM INTO includes committed WAL pages. Do not make a v8 library
    // incompatible with old clients until its first document actually commits.
    const backup=path.join(this.dir,filename+'.v8-'+randomUUID()+'.bak');
    this.db.prepare('VACUUM INTO ?').run(backup);
    this.preparedDocuments=true;
  }
  transact(fn){
    const original=this.active;
    this.db.exec('BEGIN IMMEDIATE');
    let result;
    try{result=fn();this.db.exec('COMMIT')}
    catch(e){this.pendingDocuments=null;this.db.exec('ROLLBACK');this.active=original;throw e}
    finally{this.preparedDocuments=false}
    // A working copy on disk must never get ahead of the committed team.
    if(this.pendingDocuments){
      const flush=this.pendingDocuments;this.pendingDocuments=null;
      try{flush()}catch{
        // Opening a document folder retries the projection. Its original is already safe in SQLite.
        if(result&&typeof result==='object')result.documentWarning='资料已保存，部分工作文件未更新，请检查目录权限或关闭占用它的程序后重新打开资料目录。';
      }
    }
    return result;
  }
  update(op,args,verifyImage){
    if(op==='save'){
      this.scope(args,true);
      this.prepareDocuments(args.model,args.documentUploads??[]);
    }
    return this.transact(()=>{
      this.scope(args,op==='save'||op==='rename'||op==='delete');
      if(op==='save'){
        const graph=validate(args.model);
        const prior=JSON.parse(this.row(this.active).model);
        const previous=graph.conflicts.length?new TaskGraph(prior):null;
        for(const id of graph.conflicts){
          const card=graph.cards.get(id),node=graph.get(id);
          // A link or hierarchy edit may introduce a conflict without a state change.
          // Keep the old state and allow unrelated edits while the user resolves it.
          if(!node.children.length && card.status!==previous.get(id)?.status){
            const waiting=node.waiting.map(key=>graph.cards.get(key).name).join('、');
            throw Error('「'+card.name+'」尚待「'+waiting+'」完成，目前只能设为未开始。');
          }
        }
        const genderPending=new Set(prior.people.filter(p=>p.gender==='').map(p=>p.id));
        if(args.model.people.some(p=>!p.gender&&!genderPending.has(p.id)))throw Error('请填写成员性别。');
        const portrait=savePortraits(this.db,this.active,prior.people,args.model.people,args.avatarChange,verifyImage);
        // Avatar versions are derived from the BLOB table and never written from a renderer snapshot.
        const people=args.model.people.map(({avatarVersion,...person})=>person);
        const {archive,...teamModel}=args.model;
        documents.writeDocuments(this,prior,teamModel,args.documentUploads);
        const kept=new Set(people.map(p=>p.id));
        archiveStore.clearMemberReferences(this.db,this.active,new Set(prior.people.filter(p=>!kept.has(p.id)).map(p=>p.id)));
        this.db.prepare('UPDATE teams SET model=?,revision=revision+1 WHERE id=?').run(JSON.stringify({...teamModel,people}),this.active);
        return {revision:args.revision+1,...portrait};
      }
      if(op==='create'||op==='rename'){
        const name=cleanName(args.name);
        if(this.list().some(t=>(op==='create'||t.id!==this.active)&&t.name.toLowerCase()===name.toLowerCase()))throw Error('团队名称已存在。');
        if(op==='create'){
          const id=randomUUID();
          this.db.prepare('INSERT INTO teams VALUES (?,?,1,?)').run(id,name,JSON.stringify(emptyTeam()));this.remember(id);
        }else this.db.prepare('UPDATE teams SET name=?,revision=revision+1 WHERE id=?').run(name,this.active);
      }else if(op==='select'){this.row(args.id);this.remember(args.id)}
      else if(op==='delete'){
        if(args.name!==this.row(this.active).name)throw Error('请输入当前团队的完整名称。');
        documents.retireTeamDirectory(this);
        this.db.prepare('DELETE FROM teams WHERE id=?').run(this.active);
        this.remember(this.list()[0]?.id||null);
      }else throw Error('未知操作。');
      return this.state();
    });
  }
}
module.exports={Library,filename,emptyTeam,validate,separateLegacyProjectFolders};

