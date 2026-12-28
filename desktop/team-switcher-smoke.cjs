'use strict';
const assert=require('node:assert/strict');
async function run(win,capture=async()=>{}){
  const test=fn=>win.webContents.executeJavaScript('('+fn.toString()+')()');
  const size=win.getContentSize(),width=await test(()=>localStorage.getItem('boss-sidebar'));
  assert.equal(await test(()=>session.teams.length),0);
  const layout=()=>test(()=>{
    const side=board.querySelector('.side'),rect=s=>side.querySelector(s).getBoundingClientRect();
    const menu=rect('.team-switch'),nav=rect('.module-nav'),home=rect('[data-act=archive-tab]'),footer=rect('.side-bottom');
    // The update dot extends a few pixels past the button by design. Check
    // the actual controls for clipping and overlap, not the dot's overflow.
    const brand=side.querySelector('.persona-brand'),header=rect('.app-brand-line');
    const title=brand.getBoundingClientRect(),version=rect('.app-version-button');
    if(brand.innerText.trim()!==document.title||brand.scrollWidth>brand.clientWidth+1||
       Math.max(title.right,version.right)>header.right+1||
       (title.right>version.left&&title.bottom>version.top))throw Error('应用名称或版本按钮显示不完整');
    return [menu.bottom<=nav.top,home.top>=menu.bottom,home.bottom<=nav.bottom,
      nav.bottom<=footer.top,footer.bottom<=innerHeight,side.scrollWidth<=side.clientWidth,
      side.querySelector('.team-switch').scrollWidth<=side.querySelector('.team-switch').clientWidth];
  });
  try{
    await test(()=>{sizeSidebar(268);mutate('create',{name:'北辰实验室'})});
    assert.equal(await test(()=>{
      const btn=document.getElementById('team-picker');btn.click();
      const create=document.querySelector('#team-options [data-act=team-create]');
      btn.click();mutate('create',{name:'航海'});return !!create;
    }),true);
    await capture('closed');
    await test(()=>document.getElementById('team-picker').click());
    assert.deepEqual(await layout(),Array(7).fill(true));
    await capture('open');
    assert.deepEqual(await test(()=>{
      const btn=document.getElementById('team-picker');
      btn.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
      const item=document.activeElement;
      item.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      return [item.dataset.act,document.activeElement===btn,btn.getAttribute('aria-expanded'),teamName()];
    }),['team-select',true,'false','航海']);
    win.setContentSize(780,560);
    await test(()=>{
      for(const name of ['工程设计','海洋观测','应用组','演示工作区','海洋科学与技术联合研究中心 · Team-Research-Long-Name'])mutate('create',{name});
      sizeSidebar(134);document.getElementById('team-picker').click();
    });
    assert.deepEqual(await layout(),Array(7).fill(true));
    await capture('narrow');
    assert.ok(await test(()=>{
      const box=s=>board.querySelector(s).getBoundingClientRect();
      return box('.side [data-act=team-sync]').right<=box('.side [data-help-open]').left;
    }));
    assert.ok(await test(()=>Array.from(board.querySelectorAll('.module-nav h2 .nav-item, .side [data-act=people]'))
      .every(b=>b.scrollWidth<=b.clientWidth&&b.querySelector('span').getClientRects().length===1&&b.offsetHeight<=34)));
    assert.deepEqual(await test(()=>{
      const input=document.querySelector('#team-options input');
      input.value='测试不存在';input.dispatchEvent(new Event('input',{bubbles:true}));
      const empty=!!board.querySelector('.team-no-match');
      input.value='北辰';input.dispatchEvent(new Event('input',{bubbles:true}));
      const n=board.querySelectorAll('#team-options [data-act=team-select]').length;
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      return [empty,n,teamName(),view,document.getElementById('team-options').hidden];
    }),[true,1,'北辰实验室','team-archive',true]);
    assert.deepEqual(await test(()=>{
      document.getElementById('team-picker').click();
      document.querySelector('.side [data-act=people]').click();
      const grip=board.querySelector('.side-grip');
      grip.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
      return [view,document.getElementById('team-options').hidden,localStorage.getItem('boss-sidebar')];
    }),['people',true,null]);
    await test(()=>{for(const t of [...session.teams])mutate('delete',{name:teamName()})});
    assert.equal(await test(()=>session.teams.length),0);
  }finally{
    win.setContentSize(...size);
    await win.webContents.executeJavaScript(width?'sizeSidebar('+Number(width)+')':'resetSidebarWidth()');
  }
  console.log('PASS team navigation: in-flow list, narrow layout, filter, keyboard, switching and width reset');
}
module.exports={run};
