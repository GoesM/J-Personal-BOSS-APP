'use strict';
const assert=require('node:assert/strict');

async function run(evaluate,waitFor){
  const select=(action,id)=>'[data-media="'+action+'"]'+(id!==undefined?'[data-key="'+id+'"]':'');
  const clickSelector=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  const click=(action,id)=>clickSelector(select(action,id));
  const tab=id=>clickSelector('[data-act="archive-tab"][data-id="'+id+'"]');
  const submit=async(title,body)=>{
    await evaluate(`{
      const f=dialog.querySelector('#archive-media-form');
      f.elements.title.value=${JSON.stringify(title)};
      if(f.elements.body)f.elements.body.value=${JSON.stringify(body||'')};
      f.requestSubmit();
    }`);
    await waitFor('!dialog.open');
  };
  // Browser file choosers are native dialogs. Pass real Files through the renderer's
  // change event while exercising decoding, SQLite writes, downloads and thumbnails.
  const upload=(action,id,name,content)=>evaluate(`(async()=>{
    let file;
    if(${Boolean(content)})file=new File([${JSON.stringify(content||'')}],${JSON.stringify(name)},{type:'text/plain'});
    else {
      const canvas=document.createElement('canvas');canvas.width=36;canvas.height=24;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#568265';ctx.fillRect(0,0,36,24);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      file=new File([blob],${JSON.stringify(name)},{type:'image/png'});
    }
    const original=HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click=function(){
      const transfer=new DataTransfer();transfer.items.add(file);this.files=transfer.files;
      this.dispatchEvent(new Event('change'));
    };
    try{document.querySelector(${JSON.stringify(select(action,id))}).click()}
    finally{HTMLInputElement.prototype.click=original}
  })()`);
  await tab('home');await tab('profile');
  await upload('avatar-upload',undefined,'测试头像.png');
  await waitFor("!!model.archive.avatar&&!!board.querySelector('.am-profile-head .am-avatar img')?.naturalWidth");
  await upload('intro-import',undefined,'团队概览.txt','导入的团队简介');
  await waitFor("dialog.open&&!!dialog.querySelector('#archive-media-form textarea')");
  assert.equal(await evaluate("dialog.querySelector('textarea').value.trim()"),'导入的团队简介');
  await submit('团队概览','编辑后的团队简介');
  const intro=await evaluate("model.archive.intros.find(i=>i.name==='团队概览')");
  assert.ok(intro.file);assert.equal(await evaluate("model.archive.defaultIntro"),intro.id);
  assert.equal(await evaluate(`(async()=>new TextDecoder().decode(await archiveRead(${JSON.stringify(intro.file)})))()`),'导入的团队简介');
  await click('download-file',intro.file);
  await tab('gallery');await click('gallery-mode','albums');
  const photos=[];
  for(const title of ['年度会议','团队活动']){
    await click('album-edit','');await submit(title);
    const album=await evaluate(`model.archive.albums.find(a=>a.name===${JSON.stringify(title)}).id`);
    await upload('photos-upload',album,title+'.png');
    await waitFor(`model.archive.photos.some(p=>p.album===${JSON.stringify(album)})`);
    photos.push(await evaluate(`model.archive.photos.find(p=>p.album===${JSON.stringify(album)})`));
    await click('gallery-all');
  }
  await click('gallery-mode','walls');await click('wall-edit','');
  for(const photo of photos)await clickSelector('[data-wall-pick="'+photo.id+'"]');
  await click('wall-up',photos[1].id);
  await evaluate(`{
    const input=dialog.querySelector('[data-caption="${photos[1].id}"]');
    input.value='年度精选';input.dispatchEvent(new Event('input',{bubbles:true}));
  }`);
  await submit('跨相册精选');
  const wall=await evaluate("model.archive.walls.find(w=>w.name==='跨相册精选')");
  assert.deepEqual(wall.items.map(i=>i.photo),[photos[1].id,photos[0].id]);
  await click('gallery-all');await click('wall-edit','');
  await clickSelector('[data-wall-pick="'+photos[0].id+'"]');await submit('团队日常');
  const second=await evaluate("model.archive.walls.find(w=>w.name==='团队日常')");
  const homeWallIds=()=>evaluate("Array.from(board.querySelectorAll('.am-home-wall [data-wall-id]'),el=>el.dataset.wallId)");
  assert.equal(await evaluate("model.archive.homeWall"),null);
  await tab('home');
  assert.deepEqual(await homeWallIds(),[wall.id,second.id]);
  assert.deepEqual(await evaluate(`Array.from(board.querySelectorAll('[data-wall-id="${wall.id}"] figcaption'),el=>el.textContent)`),['年度精选',photos[0].name]);
  assert.ok(await evaluate("board.querySelector('.am-home-intro').textContent.includes('编辑后的团队简介')"));
  await click('wall-open',second.id);await click('wall-home',second.id);
  await waitFor(`model.archive.homeWall===${JSON.stringify(second.id)}`);
  await tab('home');assert.deepEqual(await homeWallIds(),[second.id,wall.id]);
  await click('wall-open',second.id);await click('wall-home',second.id);await waitFor('model.archive.homeWall===null');
  await tab('home');assert.deepEqual(await homeWallIds(),[wall.id,second.id]);
  await click('wall-open',wall.id);await click('wall-edit',wall.id);await click('wall-unpick',photos[1].id);await submit(wall.name);
  const restored=await evaluate('window.leader.state().value.model.archive');
  assert.deepEqual(restored.walls.find(w=>w.id===wall.id).items.map(i=>i.photo),[photos[0].id]);
  assert.ok(restored.photos.some(p=>p.id===photos[1].id&&p.album===photos[1].album));
  assert.deepEqual(await evaluate(`(async()=>Array.from((await archiveRead(${JSON.stringify(photos[1].file)})).slice(0,8)))()`),[137,80,78,71,13,10,26,10]);
}
module.exports={run};
