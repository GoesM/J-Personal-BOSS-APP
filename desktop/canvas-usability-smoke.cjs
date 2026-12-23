'use strict';
const assert=require('node:assert/strict');

// Run between the empty-library checks, before creating the main smoke team.
// The fixture exists only in the renderer. No team is saved or removed on disk.
function checkCanvas(narrow){
  const original=session,keys=[];
  const check=(ok,message)=>{if(!ok)throw Error(view+' / '+innerWidth+'px / '+message)};
  const key=key=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  try{
    const active=uid(),cards=Array.from({length:36},(_,i)=>({
      id:'c'+i,space:'p',status:'未开始',owners:[],name:'样例'+i+(i===3?'长名称'.repeat(20):'')
    }));
    const fixture={people:[],cards,skillEdges:[],taskEdges:[],skillFolders:[],
      skills:Object.fromEntries(cards.map((card,i)=>['s'+i,{name:card.name,x:i*240,y:20}])),
      spaces:[{id:'p',name:'画布测试',main:'m',chainOnly:true}],
      chains:[{id:'m',space:'p',parent:null,order:cards.map(card=>card.id)}]};
    applyState({...original,active,teams:[{id:active,name:'画布验收'}],model:fixture},'skills');
    if(narrow)showAgentDock();
    for(const kind of ['skill','task']){
      if(kind==='task'){enterProject('p');render()}
      keys.push(canvasKey(kind));
      const header=board.querySelector('.page-heading'),bounds=header.getBoundingClientRect();
      const surface=board.querySelector('.tc-surface,.skill-surface'),height=surface.clientHeight;
      const input=header.querySelector('.canvas-search input'),results=input.nextElementSibling;
      const more=header.querySelector('.canvas-more-toggle'),mode=header.querySelector('#canvas-people-mode');
      const inBounds=el=>{
        const rect=el.getBoundingClientRect();
        return rect.width&&rect.left>=bounds.left-1&&rect.right<=bounds.right+1&&rect.bottom<=innerHeight;
      };
      check(height>innerHeight/2&&inBounds(input)&&inBounds(header.querySelector('.primary')),'画布和常用工具应可见');
      check(!!more.offsetWidth===narrow&&!!mode.offsetWidth!==narrow,'次要操作未随宽度收放');
      if(narrow){
        more.focus();more.click();
        check(inBounds(mode)&&more.ariaExpanded==='true','更多菜单未正常展开');
        key('Escape');
        check(!mode.offsetWidth&&more.ariaExpanded==='false'&&document.activeElement===more,'Esc 未收起更多菜单');
      }
      input.focus();input.value='样例';input.dispatchEvent(new Event('input',{bubbles:true}));
      check(results.childElementCount===cards.length&&inBounds(results),'搜索结果缺失或溢出');
      check(results.scrollHeight>results.clientHeight&&results.scrollWidth<=results.clientWidth&&
        height===surface.clientHeight,'长列表应纵向滚动并保持画布高度');
      const rect=results.getBoundingClientRect();
      check(results.contains(document.elementFromPoint(rect.left+12,rect.top+12)),'搜索结果被遮挡');
      key('ArrowDown');key('ArrowDown');
      check(document.activeElement===results.children[1],'方向键未选中第二项');
      key('ArrowUp');key('ArrowUp');
      check(document.activeElement===input,'方向键未回到输入框');
      surface.focus();check(results.hidden,'离开搜索框未收起结果');
      input.focus();check(!results.hidden,'重新聚焦未显示已有结果');
      key('Escape');
      check(!board.querySelector('.canvas-search input').value&&board.querySelector('.canvas-results').hidden,'Esc 未清空搜索');
    }
  }catch(error){return error.stack}
  finally{
    dismissAgentPane();applyState(original);
    for(const key of keys)for(const name of [key,key+'null']){
      viewWrites.delete(name);localStorage.removeItem(name);
    }
  }
}

async function run(win){
  const protocol=win.webContents.debugger;
  const js=code=>win.webContents.executeJavaScript(code);
  // A hidden window may only deliver one animation frame per second.
  const viewport=async(width,height)=>{
    for(let i=0;i<100;i++){
      if(await js('innerWidth==='+width+'&&innerHeight==='+height))return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.fail('Canvas viewport did not settle at '+width+'×'+height+', actual '+await js('[innerWidth,innerHeight]'));
  };
  const empty='Boolean(session.dir&&!session.active&&!session.teams.length&&agentDock.hidden&&!dialog.open)';
  assert.ok(await js(empty),'Canvas checks require an empty team library');
  const original=await js('[innerWidth,innerHeight]');
  protocol.attach();
  try{
    await protocol.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    for(const [width,height,narrow] of [[780,560,true],[1280,560,true],[1350,800,false],[1720,800,false]]){
      await protocol.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await viewport(width,height);
      const error=await js('('+checkCanvas.toString()+')('+narrow+')');
      assert.ok(!error,error);
    }
  }finally{
    try{
      await protocol.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:false});
      await protocol.sendCommand('Emulation.clearDeviceMetricsOverride');
    }finally{protocol.detach()}
    await viewport(...original);
    await js('sizeAgentDock()');
  }
  assert.ok(await js(empty),'Canvas checks must restore the empty team library');
  console.log('PASS canvas usability: responsive controls, bounded results, focus, keyboard navigation');
}
module.exports={run};
