'use strict';
const assert=require('node:assert/strict');

async function run(win,evaluate){
  const protocol=win.webContents.debugger;
  const frame=()=>evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))');
  async function viewport(width,height){
    await protocol.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await frame();
  }
  const tab=id=>evaluate(`board.querySelector('[data-act="archive-tab"][data-id="${id}"]').click()`);
  const preview=()=>evaluate(`{
    const e=teamArchive().entries[0];
    selectRecordFolder(e.folder||null);openTeamArchive('records');
    board.querySelector('.ar-row[data-ar-id="'+e.id+'"] [data-ar-select]').click();
  }`);
  async function fits(withPreview){
    const metrics=await evaluate(`(()=>{
      const box=sel=>board.querySelector(sel).getBoundingClientRect();
      const main=box('.ar-workspace'),x=box('.ar-explorer'),list=box('.ar-files-pane'),p=box('.ar-preview');
      return {edges:[x.left-main.left,main.right-x.right,innerHeight-x.bottom],width:x.width,
        list:list.width,tree:box('.ar-tree').width,p:p.width,
        follows:x.width>720?Math.abs(p.left-list.right)<2:Math.abs(p.top-list.bottom)<2,
        overflow:document.documentElement.scrollWidth-innerWidth};
    })()`);
    assert.ok(metrics.edges.every(e=>Math.abs(e)<2)&&metrics.overflow<2,JSON.stringify(metrics));
    if(withPreview)assert.ok(metrics.follows&&metrics.p>150&&metrics.list>120,JSON.stringify(metrics));
    else assert.ok(metrics.p===0&&Math.abs(metrics.list+metrics.tree-metrics.width)<2,JSON.stringify(metrics));
    return metrics.width;
  }
  const originalDockWidth=await evaluate('preferredDockWidth');
  protocol.attach();
  try{
    await viewport(2560,1369);
    for(const [id,target] of [['home','.am-hero'],['profile','.am-profile-head'],['gallery','.am-gallery']]){
      await tab(id);
      const gap=await evaluate(`board.querySelector('.ar-workspace').clientWidth-board.querySelector('${target}').getBoundingClientRect().width`);
      assert.ok(gap>=0&&gap<=65,'archive content should fill the wide workbench: '+id+' gap '+gap);
    }
    await evaluate("board.querySelector('[data-media=gallery-mode][data-key=walls]').click();board.querySelector('[data-media=wall-edit]').click()");
    assert.ok(await evaluate(`(()=>{
      const s=board.querySelector('.am-studio').getBoundingClientRect(),p=board.querySelector('.am-preview').getBoundingClientRect();
      return board.querySelector('.ar-workspace').clientWidth-s.width<65&&Math.abs(s.bottom-p.bottom)<2&&innerHeight-s.bottom<32;
    })()`),'wall editor should fill the available workbench');
    await evaluate("board.querySelector('[data-media=wall-cancel]').click()");
    await preview();await fits(true);
    await evaluate("board.querySelector('[data-ar-close]').click()");await fits(false);
    await preview();
    await viewport(1140,750);
    await evaluate("board.querySelector('[data-act=archive-assistant]').click()");
    await frame();
    const initial=await fits(true);
    await evaluate("dockGrip.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}))");
    await frame();const narrow=await fits(true);
    assert.ok(narrow<initial&&narrow<720,'the explorer must follow the resized chat sidebar');
    await viewport(820,600);await fits(true);
  }finally{
    await evaluate(`dismissAgentPane();setDockWidth(${originalDockWidth});localStorage.setItem('boss-agent-width',preferredDockWidth);openTeamArchive('home')`);
    await protocol.sendCommand('Emulation.clearDeviceMetricsOverride');
    protocol.detach();await frame();
  }
}
module.exports={run};
