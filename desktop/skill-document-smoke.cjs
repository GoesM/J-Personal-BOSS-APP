'use strict';
const assert=require('node:assert/strict');
async function run(win,capture=async()=>{}){
  const js=code=>win.webContents.executeJavaScript(code);
  const test=fn=>js('('+fn.toString()+')()');
  const wait=fn=>js('(async()=>{const test='+fn.toString()+';for(let i=0;i<150;i++){if(test())return;await new Promise(r=>setTimeout(r,30))}throw Error("未就绪 "+test.toString())})()');
  assert.equal(await test(()=>session.teams.length),0);
  await test(async()=>{
    mutate('create',{name:'文档验收团队'},'skills');
    model.skills.root={name:'机器人技术',parent:null,x:52,y:42,note:'汇集入门资料、操作笔记与演示文件。'};
    model.skills.drive={name:'运动控制',parent:null,x:408,y:65,note:''};
    model.skillEdges=[{from:'root',to:'drive',label:'进阶'}];
    model.people=[{name:'林晓',id:'p1',gender:'男',note:'',info:{},status:'在队',skills:[],exploring:[]}];
    save();render();
    const bytes=new TextEncoder();
    await SkillDocuments.importRows('root',[
      {name:'ROS 基础知识.md',bytes:bytes.encode('# ROS 基础知识\n\n## 开始之前\n\n先熟悉三个基本概念。\n\n- 节点\n- 消息\n- 话题\n\n> 结合示意图练习，记录自己的观察。')},
      {name:'学习清单.txt',bytes:bytes.encode('第一讲 · 常用概念')},
      {name:'示例.md',folders:['参考资料'],bytes:bytes.encode('学习笔记')}]);
    const [one,two]=skillIndex.children.get('root');
    skillIndex.assign(one,model.people[0],true,'skills');
    skillIndex.assign(two,model.people[0],true,'exploring');
    save();render();SkillInspector.hide();
    board.querySelector('[data-vertex=root] .skill-face').click();
  });
  assert.deepEqual(await test(()=>{
    const st=skillIndex.stats.get('root');
    return [st.leaves,st.gaps,st.exploringLeaves,st.members.size,expandedSkills.has('root'),agentDock.hidden];
  }),[3,1,1,1,false,false]);
  await capture('details');
  await test(()=>document.querySelector('#skill-inspector [data-sd-target]').click());
  await wait(()=>document.querySelector('#skill-reader .sr-article h1'));
  await capture('reading');
  const switched=await test(()=>{
    document.querySelector('[data-sd=agent]').click();
    const chat=agentPane.querySelector('#graph-input');
    chat.value='切换前的草稿';chat.dispatchEvent(new Event('input'));
    document.querySelector('#skill-inspector-tab').click();
    const reading=agentDock.classList.contains('skill-mode');
    document.querySelector('[data-sd=agent]').click();
    const restored=agentPane.querySelector('#graph-input').value;
    document.querySelector('#skill-inspector-tab').click();
    return [reading,restored];
  });
  assert.deepEqual(switched,[true,'切换前的草稿']);
  await test(()=>{
    document.querySelector('[data-sd=max]').click();
    document.querySelector('#skill-reader .sr-bar button').click();
    const input=document.querySelector('.sr-editor');input.value='# 修订内容';input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'F1',bubbles:true,cancelable:true}));
    const help=document.getElementById('product-help');
    if(!help.open||help.querySelector('nav [aria-current]').dataset.topic!=='skills')throw Error('技能文档帮助主题错误');
    help.querySelector('[data-exit]').click();
    if(!input.isConnected||input.value!=='# 修订内容'||!SkillReader.isDirty())throw Error('打开帮助后草稿丢失');
    const confirm=window.confirm;
    try{
      window.confirm=()=>false;SkillInspector.open('drive');
      if(!input.isConnected||!SkillReader.isDirty())throw Error('草稿意外丢失');
      for(const act of ['archive-tab','agent-settings','work','archives','atlas-projects','atlas-skills','branch-enter']){
        board.querySelector('.side [data-act="'+act+'"]').click();
        if(view!=='skills'||!input.isConnected||input.value!=='# 修订内容'||!SkillReader.isDirty())throw Error('取消导航后草稿丢失 '+act);
      }
      document.querySelector('[data-sd=more]').click();
      document.querySelector('.sd-menu [data-sd=remove]').click();
      dialog.querySelector('#skill-delete').requestSubmit();
      if(!input.isConnected||!SkillReader.isDirty()||dialog.open)throw Error('拒绝删除后未返回原草稿');
      document.querySelector('[data-sd=hide]').click();
      document.querySelector('#skill-inspector-resume').click();
      if(input.value!=='# 修订内容'||!input.isConnected)throw Error('收起侧栏后草稿丢失');
    }finally{window.confirm=confirm}
    document.querySelector('#skill-reader .sr-bar .primary').click();
  });
  await wait(()=>!SkillReader.isDirty()&&document.querySelector('#skill-reader h1')?.textContent==='修订内容');
  assert.equal(await test(async()=>new TextDecoder().decode(await SkillDocuments.request('read',SkillInspector.current()))),'# 修订内容');
  await test(()=>{
    document.querySelector('[data-sd=back]').click();
    board.querySelector('[data-vertex=root] [data-act=skill-open]').click();
    scaleSkillCanvas('skill-fit');
  });
  await wait(()=>document.querySelector('.skill-file-preview')?.textContent.includes('修订内容'));
  await capture('canvas');
  assert.deepEqual(await test(async()=>{
    const id=skillIndex.children.get('root')[0];
    pickCardElement(board.querySelector('[data-vertex="'+id+'"]'));
    copyCanvasCard('skill',id);pasteCanvasCard('skill',id);
    const copy=cardClipboard.lastPasted;
    await SkillDocuments.edit(copy,new TextEncoder().encode('副本'),model.skills[id].document.sha256);
    const original=new TextDecoder().decode(await SkillDocuments.request('read',id));
    const blocked=(()=>{try{moveSkills(['drive'],id);return false}catch{return true}})();
    SkillDocuments.convertToSkill(id);
    const child=skillIndex.children.get(id)[0],person=model.people[0];
    return [original,blocked,!model.skills[id].document,!!model.skills[child].document,person.skills.includes(child),person.skills.includes(copy)];
  }),['# 修订内容',true,true,true,true,true]);
  await test(async()=>{
    await SkillDocuments.importRows(null,[{name:'操作.txt',bytes:new TextEncoder().encode('团队练习')}],{replace:'drive'});
    board.querySelector('[data-vertex=drive] [data-act=skill-enter]').click();
  });
  await wait(()=>document.body.classList.contains('skill-reading')&&document.querySelector('#skill-reader .sr-plain'));
  assert.deepEqual(await test(()=>{
    document.querySelector('[data-sd=hide]').click();
    const hidden=agentDock.hidden;
    document.querySelector('#skill-inspector-resume').click();
    return [hidden,agentDock.hidden,skillLevel,model.skillEdges.length];
  }),[true,false,null,1]);
  await test(()=>{
    document.querySelector('.sd-add').click();
    document.querySelector('.sd-menu [data-sd=create]').click();
    const form=dialog.querySelector('.sd-form');
    form.elements.namedItem('name').value='新建样例';
    form.elements.namedItem('body').value='# 右栏验收';
    form.requestSubmit();
  });
  await wait(()=>!dialog.open&&document.querySelector('#skill-reader h1')?.textContent==='右栏验收');
  await test(()=>{
    document.querySelector('[data-sd=more]').click();
    document.querySelector('.sd-menu [data-sd=remove]').click();
    dialog.querySelector('#skill-delete').requestSubmit();
  });
  assert.equal(await test(()=>Object.values(model.skills).some(s=>s.name==='新建样例.md')),false);
  await test(async()=>{
    const bytes=new TextEncoder();
    await SkillDocuments.importRows('root',Array.from({length:6},(_,i)=>({
      name:'长文档'+i+'.txt',bytes:bytes.encode(('测试段落 '+i+'\n').repeat(180))
    })));
    const filter=document.querySelector('.sd-filter');
    filter.value='长文档3';filter.dispatchEvent(new Event('input',{bubbles:true}));
    const visible=[...document.querySelectorAll('.sd-item')].filter(item=>item.offsetHeight);
    if(visible.length!==1)throw Error('搜索未隐藏无关条目');
    visible[0].querySelector('[data-sd-target]').click();
  });
  await wait(()=>document.querySelector('#skill-reader .sr-plain'));
  await test(()=>{
    const area=document.querySelector('#skill-reader .sr-view');area.scrollTop=420;
    document.querySelector('[data-sd=back]').click();
    if(document.querySelector('.sd-filter').value!=='长文档3')throw Error('返回列表时搜索词丢失');
    document.querySelector('.sd-item:not([hidden]) [data-sd-target]').click();
  });
  await wait(()=>document.querySelector('#skill-reader .sr-view')?.scrollTop===420);
  for(const marker of ['第一次保存','第二次保存']){
    await js(`(()=>{
      document.querySelector('#skill-reader .sr-bar button').click();
      const input=document.querySelector('.sr-editor');
      input.value+='\\n'+${JSON.stringify(marker)};input.dispatchEvent(new Event('input'));
      document.querySelector('#skill-reader .sr-bar .primary').click();
    })()`);
    await wait(()=>!SkillReader.isDirty()&&document.querySelector('#skill-reader .sr-plain'));
    assert.ok((await test(async()=>new TextDecoder().decode(await SkillDocuments.request('read',SkillInspector.current())))).endsWith(marker));
    assert.equal(await test(()=>document.querySelector('#skill-reader .sr-view').scrollTop),420);
  }
  assert.deepEqual(await test(()=>{
    const max=document.querySelector('[data-sd=max]');max.click();
    max.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    return [agentDock.hidden,document.body.classList.contains('skill-reading'),board.inert];
  }),[false,false,false]);
  await test(()=>mutate('delete',{name:'文档验收团队'}));
  console.log('PASS skill documents: hierarchy, assignments, reading, editing, copy, conversions, restore');
}
module.exports={run};
