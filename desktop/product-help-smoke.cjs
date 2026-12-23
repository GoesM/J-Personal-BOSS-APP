'use strict';
const assert=require('node:assert/strict');

async function run(win){
  const test=fn=>win.webContents.executeJavaScript('('+fn.toString()+')()');
  const size=win.getContentSize();
  try{
    // Exercise all help pages before opening a data directory.
    win.setContentSize(780,560);
    await test(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const result=await test(async()=>{
      const entry=board.querySelector('[data-help-open]');
      entry.focus();entry.click();
      const page=document.getElementById('product-help'),q=s=>page.querySelector(s);
      const key=(el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
      const check=(ok,reason)=>{if(!ok)throw Error(reason)};
      check(page.open&&q('h1').innerText.includes('J人-老板APP'),'missing introduction');
      const keys=Array.from(page.querySelectorAll('nav [data-topic]'),b=>b.dataset.topic);
      for(const id of keys){
        q('nav [data-topic="'+id+'"]').click();
        check(q('.ph-content').scrollWidth<=q('.ph-content').clientWidth,'help page overflow '+id);
        check(q('nav [aria-current]').dataset.topic===id,'wrong topic '+id);
        if(q('[data-demo]')){
          q('[data-demo]').click();
          check(!!q('.ph-red'),'missing change '+id);
          q('[data-demo]').click();
          check(!q('.ph-red'),'reset failed '+id);
        }
      }
      const input=q('input');
      input.value='不存在的示例文字';input.dispatchEvent(new Event('input'));
      check(!!q('[data-clear]'),'missing empty state');
      key(input,'Escape');check(!input.value&&page.open,'search escape should stay in help');
      input.value='DeepSeek';input.dispatchEvent(new Event('input'));
      key(input,'Enter');
      check(q('code').innerText==='https://api.deepseek.com','API setup');
      for(const b of page.querySelectorAll('[data-reference]')){
        check((await window.leader.openHelp(b.dataset.reference)).ok,'invalid resource '+b.dataset.reference);
      }
      check(!(await window.leader.openHelp('unknown')).ok,'unexpected external target');
      key(q('h1'),'Escape');
      check(!page.open&&entry===document.activeElement,'focus not restored');
      key(entry,'F1');
      check(page.open&&q('nav [aria-current]').dataset.topic==='start','first-run F1');
      q('[data-exit]').click();
      return [keys.length,session.dir,session.teams.length];
    });
    assert.deepEqual(result,[9,null,0]);
  }finally{win.setContentSize(...size)}
  console.log('PASS product help: startup, search, examples, references, keyboard and narrow viewport');
}
module.exports={run};
