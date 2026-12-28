'use strict';
// Android adds this script after the shared workspace. Keep a single instance
// of each desktop control, including the live navigation and draft editors.
(()=>{
  if(!document.documentElement.classList.contains('mobile'))return;
  const narrow=matchMedia('(max-width:959px)'),phone=matchMedia('(max-width:640px)');
  const app=document.getElementById('app');
  const scrim=document.createElement('button');
  scrim.className='m-scrim';scrim.type='button';scrim.setAttribute('aria-label','关闭导航');
  document.body.append(scrim);
  const drawerOpen=()=>document.body.classList.contains('m-drawer');
  function drawer(open,focus=false){
    const side=app.querySelector('.side'),toggle=app.querySelector('.m-menu');
    open=!!(open&&narrow.matches&&side);
    document.body.classList.toggle('m-drawer',open);
    toggle?.setAttribute('aria-expanded',String(open));
    const main=app.querySelector('.shell>main');
    if(main)main.inert=open;
    if(focus)(open?side.querySelector('#team-picker,.nav-item'):toggle)?.focus({preventScroll:true});
  }
  narrow.addEventListener('change',()=>drawer(false));
  scrim.addEventListener('click',()=>drawer(false,true));
  function showTree(open){
    const records=app.querySelector('.ar-records');
    records?.classList.toggle('m-folders',open);
    records?.querySelector('.m-browse')?.setAttribute('aria-expanded',String(open));
  }
  // Rendering replaces #app children on navigation. Observe only that boundary,
  // never mutations within the canvases or the agent's conversation.
  function decorate(){
    const heading=app.querySelector('.shell .page-heading'),side=app.querySelector('.side');
    if(!heading||!side){drawer(false);return}
    if(heading.querySelector('.m-menu'))return;
    side.id='mobile-drawer';
    const toggle=document.createElement('button');
    toggle.type='button';toggle.className='m-menu';
    toggle.setAttribute('aria-controls',side.id);toggle.setAttribute('aria-label','打开导航');
    toggle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>';
    toggle.addEventListener('click',()=>drawer(true,true));
    heading.prepend(toggle);drawer(drawerOpen());
    const records=app.querySelector('.ar-records .ar-section-head');
    if(records){
      const tree=document.createElement('button');
      tree.type='button';tree.className='m-browse';tree.setAttribute('aria-expanded','false');
      tree.innerHTML=uiIcon('folder')+' 目录';
      tree.addEventListener('click',()=>showTree(tree.getAttribute('aria-expanded')!=='true'));
      records.prepend(tree);
      const crumbs=app.querySelector('.ar-path');
      if(crumbs)crumbs.scrollLeft=crumbs.scrollWidth;
    }
    const foot=app.querySelector('.grid-foot');
    if(foot&&app.querySelector('[data-grid-id]')&&!app.querySelector('[data-grid-draft]'))
      foot.firstChild.textContent='轻触单元格编辑，长按表头管理栏目。';
    const hint=app.querySelector('.canvas-hint');
    if(hint){
      const text=[...hint.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.includes('滚轮'));
      if(text)text.textContent=' · 双指缩放 · 长按操作';
      else hint.append(' · 长按操作');
    }
    // Compress secondary labels without removing the original accessible text.
    const labels={'skill-reset':'复位','tc-reset':'复位','board-fit':'复位','skill-add':'＋ 技能',new:'＋ 任务',child:'＋ 子任务'};
    for(const button of heading.querySelectorAll('.page-actions>button[data-act]')){
      const short=labels[button.dataset.act];
      if(!short)continue;
      button.setAttribute('aria-label',button.textContent);
      button.textContent=short;
    }
    const search=heading.querySelector('#skill-search');
    if(search)search.placeholder='搜索';
    const bar=heading.querySelector('.page-actions');
    if(heading.closest('.canvas-workspace')&&bar&&!bar.querySelector('.canvas-search')){
      // Keep the creation, mode switch and fit commands in view. Use the same
      // overflow control as the editor instead of clipping a long desktop rail.
      const children=[...bar.children];
      const layout=()=>{
        bar.replaceChildren(...children);
        bar.classList.toggle('m-summary',narrow.matches);
        if(!narrow.matches)return;
        bar.insertAdjacentHTML('beforeend',canvasMoreTools(''));
        const extra=bar.querySelector('#canvas-more-tools');
        const scale=document.createElement('div');
        scale.className='scale-tools';
        for(const child of children){
          if(child.matches('.primary,[data-act=plain-projects],[data-act=plain-skills],[data-act=dir-p-open],[data-act=atlas-fit],[data-act=board-fit]'))continue;
          if(child.matches('[data-act=atlas-out],[data-act=atlas-in],[data-act=board-minus],[data-act=board-plus],output'))scale.append(child);
          else extra.append(child);
        }
        extra.prepend(scale);
      };
      layout();narrow.onchange=layout;
    }else narrow.onchange=null;
    // On a phone, keep zoom controls reachable even without two-finger input.
    const scale=heading.querySelector('.scale-tools'),more=heading.querySelector('#canvas-more-tools');
    if(scale&&more){
      const home=scale.parentElement,after=scale.nextSibling;
      const place=()=>phone.matches?more.prepend(scale):home.insertBefore(scale,after);
      place();
      phone.onchange=place;
    }else phone.onchange=null;
  }
  new MutationObserver(decorate).observe(app,{childList:true});
  decorate();
  // WebView keeps the old camera on rotation. Fit once after the new header
  // has settled. Height-only changes from the virtual keyboard must not zoom.
  let previousWidth=innerWidth,previousLandscape=innerWidth>innerHeight;
  window.addEventListener('resize',()=>{
    if(Math.abs(innerWidth-previousWidth)<70)return;
    previousWidth=innerWidth;
    if(previousLandscape===(innerWidth>innerHeight))return;
    previousLandscape=!previousLandscape;
    requestAnimationFrame(()=>{
      app.querySelector('.canvas-workspace [data-act=skill-reset],.canvas-workspace [data-act=tc-reset],.canvas-workspace [data-act=board-fit],.canvas-workspace [data-act=atlas-fit]')?.click();
    });
  });
  document.addEventListener('click',event=>{
    const el=event.target;
    if(drawerOpen()&&el.closest('.side,.dir-menu')&&el.closest('button')&&
      !el.closest('.dir-toggle,#team-picker,#team-options input'))drawer(false);
    if(!phone.matches)return;
    if(el.closest('.ar-tree-label'))showTree(false);
    // The desktop file list selects a folder on the first click. On a phone
    // the overflow button owns folder actions, so a tap can enter directly.
    const folder=el.closest('.ar-row[data-ar-kind=folder]');
    if(folder&&el.closest('[data-ar-select]')){
      event.preventDefault();event.stopImmediatePropagation();openRecordFolder(folder.dataset.arId);
    }
  },true);

  window.mobileBack=()=>{
    const popover=CSS.supports('selector(:popover-open)')&&document.querySelector('[popover]:popover-open');
    if(popover){popover.hidePopover();return true}
    const modal=document.querySelector('dialog[open]:not(#agent-pane)');
    if(modal){
      if(modal.matches('#editor')&&modal.querySelector('form[data-card]')&&!discardDraft())return true;
      if(modal.dispatchEvent(new Event('cancel',{cancelable:true})))modal.close();
      return true;
    }
    if(canvasMenu){closeCanvasMenu();return true}
    if(multi){endSelection();return true}
    const teamPicker=app.querySelector('#team-picker[aria-expanded=true]');
    if(teamPicker){teamPicker.click();return true}
    if(drawerOpen()){drawer(false,true);return true}
    const close=document.querySelector('#app-updates [data-update-action=close]');
    if(close){close.click();return true}
    if(document.body.classList.contains('agent-dock-open')){hideAgentPane();return true}
    const tools=app.querySelector('.canvas-more-toggle[aria-expanded=true]');
    if(tools){tools.click();return true}
    if(app.querySelector('.m-folders')){showTree(false);return true}
    const preview=app.querySelector('.ar-preview:not([hidden]) [data-ar-close]');
    if(preview){preview.click();return true}
    if(teamSyncApplying()){notify('请等待团队同步完成');return true}
    const back=app.querySelector('[data-act=skill-stop],[data-act=tc-link-stop]')||
      app.querySelector('[data-act=skill-back],[data-act=tc-back],.page-actions>[data-act=people]');
    if(back){back.click();return true}
    return false;
  };

  // Convert one stationary touch into the same commands as a desktop secondary
  // click. WebView versions disagree about native contextmenu on buttons.
  const surfaceSelector='.skill-surface,.tc-surface,.directory-port,.atlas-port';
  const holdSelector='.member-grid th,.ar-tree,#ar-rows,[data-dir-kind],[data-sd-target],.skill-surface,.tc-surface,.directory-port';
  // Both touch and keyboard commands use the shared selection sets and clipboard.
  // Keep task cards and their containing chains in separate selection modes.
  let multi=null;
  function shortcut(el,key){
    el.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true,bubbles:true,cancelable:true}));
    if(key==='x'&&cardClipboard?.cut)notify('已剪切 '+cardClipboard.roots.length+' 项。长按目标卡或画布空白处粘贴。');
  }
  function choose(el,toggle=false){
    if(el?.matches('[data-board-entry]')){
      if(!toggle)entrySelection.clear();
      const id=el.dataset.boardEntry;
      if(!entrySelection.delete(id))entrySelection.add(id);
      paintDirectorySelection();
    }else pickCardElement(el,toggle);
    if(multi){
      const count=multi.directory?entrySelection.size:pickedCards.size;
      multi.bar.querySelector('output').textContent='已选 '+count+' 项';
      for(const btn of multi.bar.querySelectorAll('[data-key]'))btn.disabled=!count;
    }
  }
  function endSelection(){
    const {bar,directory}=multi;multi=null;bar.remove();
    if(directory){entrySelection.clear();paintDirectorySelection()}
    else pickCardElement(null);
  }
  function startSelection(el){
    const bar=document.createElement('div');
    bar.className='m-selection';bar.setAttribute('role','group');bar.setAttribute('aria-label','多选操作');
    bar.innerHTML='<output></output><button data-key="c">复制</button><button data-key="x">剪切</button><button>取消</button>';
    multi={bar,directory:el.matches('[data-board-entry]'),surface:el.closest(surfaceSelector)};
    bar.addEventListener('click',e=>{
      if(!e.target.matches('button'))return;
      const selected=multi.surface.querySelector('.canvas-picked');
      if(selected&&e.target.dataset.key)shortcut(selected,e.target.dataset.key);
      endSelection();
    });
    document.body.append(bar);choose(el);
  }
  function wireMenu(wire){
    closeCanvasMenu();
    const menu=document.createElement('div');
    menu.className='canvas-menu';menu.setAttribute('aria-label','连线操作');
    if(wire.dataset.act==='skill-wire')menu.innerHTML='<button value="edit">编辑连线</button>';
    menu.insertAdjacentHTML('beforeend','<button value="delete" class="danger">删除连线</button>');
    menu.addEventListener('click',e=>{
      closeCanvasMenu();
      if(!wire.isConnected)return;
      if(e.target.value==='edit')editEdge(Number(wire.dataset.id));
      if(e.target.value==='delete'&&confirm('要删除这条连线吗？'))deleteCanvasWire(wire);
    });
    document.body.append(menu);canvasMenu=menu;
  }
  function longMenu(el,x,y){
    const wire=el.closest(wireSelector),task=el.closest('[data-task]'),skill=el.closest('[data-vertex]');
    if(wire)wireMenu(wire);
    else if(task){
      closeCanvasMenu();
      const menu=document.createElement('div'),id=task.dataset.task;
      menu.className='canvas-menu';menu.setAttribute('aria-label','任务操作');
      menu.innerHTML=button('tc-edit','编辑任务',id)+button('child','新建子任务',id)+button('remove','删除任务',id,'danger');
      menu.addEventListener('click',closeCanvasMenu);
      document.body.append(menu);canvasMenu=menu;
    }else el.dispatchEvent(new MouseEvent('contextmenu',{clientX:x,clientY:y,bubbles:true,cancelable:true}));
    const menu=canvasMenu;
    if(!menu)return;
    // The Android picker imports files. The desktop folder scan has no SAF equivalent here.
    menu.querySelector('button[value=folder]')?.remove();
    const card=task||skill,entry=!card&&el.closest('[data-board-entry]'),item=card||entry;
    const sameTeam=cardClipboard?.team===teamCanvasKey();
    const paste=sameTeam&&(cardClipboard.directory?
      cardClipboard.kind==='s'&&!item&&!skillLevel&&el.closest('.skill-surface'):entry?
      cardClipboard.kind===(view==='skills'?'skill':'task')&&(view==='skills'||entry.dataset.folder==='0'):
      cardClipboard.kind===canvasKind()&&el.closest('.skill-surface,.tc-surface'));
    if(!wire&&(item||paste)){
      const tools=document.createElement('div');
      tools.className='m-card-tools';
      function command(text,key){
        const b=document.createElement('button');
        b.type='button';b.textContent=text;
        b.addEventListener('click',e=>{
          e.stopPropagation();closeCanvasMenu();
          if(!key)return startSelection(item);
          choose(item);shortcut(item||el,key);
        });
        tools.append(b);
      }
      if(item){command('复制','c');command('剪切','x');command('多选')}
      if(paste)command('粘贴','v');
      menu.append(tools);
    }
    menu.style.left=Math.max(6,Math.min(x,innerWidth-menu.offsetWidth-6))+'px';
    menu.style.top=Math.max(6,Math.min(y,innerHeight-menu.offsetHeight-6))+'px';
  }
  let hold,pendingMenu,suppress=false,pinch=null;
  const points=new Map();
  const stopHold=()=>{clearTimeout(hold?.timer);hold=null};
  const consume=event=>{event.preventDefault();event.stopImmediatePropagation()};
  window.addEventListener('contextmenu',event=>{
    if(event.isTrusted&&(hold||pinch||suppress)&&event.target.closest(holdSelector))consume(event);
  },true);
  window.addEventListener('click',event=>{
    if(suppress&&event.isTrusted&&event.detail){consume(event);suppress=false}
  },true);
  function cancelSingle(p){
    // Stop a pending card drag without recording a new position or a link.
    document.dispatchEvent(new PointerEvent('pointercancel',{pointerId:p.id,pointerType:'touch',bubbles:true}));
    if(p.surface?.matches('.atlas-port'))p.surface.onpointermove=null;
  }
  function measure(){
    const [a,b]=points.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  function moveView(surface,prev,next){
    if(!surface)return;
    const r=surface.getBoundingClientRect(),x=next.x-r.left,y=next.y-r.top,factor=next.d/prev.d;
    const dx=next.x-prev.x,dy=next.y-prev.y;
    if(surface.matches('.skill-surface')){
      cameraX+=dx;cameraY+=dy;zoomAt(skillZoom*factor,x,y);
    }else if(surface.matches('.tc-surface')){
      taskCamera.x+=dx;taskCamera.y+=dy;zoomTask(factor,x,y);
    }else if(surface.matches('.directory-port')){
      const c=directoryCamera();c.x+=dx;c.y+=dy;zoomDirectory(factor,x,y);
    }else{
      atlasZoom(factor,x-dx,y-dy);surface.scrollBy(-dx,-dy);
    }
  }
  window.addEventListener('pointerdown',e=>{
    if(e.target.closest('.m-selection,.m-card-tools')){e.stopImmediatePropagation();return}
    if(e.pointerType!=='touch')return;
    stopHold();pendingMenu?.target.classList.remove('m-pressed');pendingMenu=null;suppress=false;
    const target=e.target,surface=target.closest(surfaceSelector);
    if(pinch||!e.isPrimary){
      if(!points.size)return;
      consume(e);
      if(pinch)return;
      const first=points.values().next().value;
      if(!surface||first.surface!==surface)return;
      cancelSingle(first);
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});pinch=measure();suppress=true;
      return;
    }
    const p={id:e.pointerId,x:e.clientX,y:e.clientY,surface};
    if(surface)points.set(e.pointerId,p);
    if(multi){
      if(surface===multi.surface){
        consume(e);suppress=true;
        p.pick=target.closest(multi.directory?'[data-board-entry]':cardSelector);
        p.start={x:p.x,y:p.y,d:1};
        return;
      }
      endSelection();
    }
    if(!target.closest(holdSelector)||target.closest('input,textarea,select,[contenteditable],.tc-resize,.skill-resize,.skill-port,.tc-port,.dir-toggle'))return;
    hold={...p,timer:setTimeout(()=>{
      stopHold();
      if(!target.isConnected)return;
      cancelSingle(p);suppress=true;
      // Showing a popover before pointerup immediately light-dismisses it on
      // Chromium. Wait until the compatibility mouse events have completed.
      pendingMenu={id:p.id,target,x:p.x,y:p.y};
      target.classList.add('m-pressed');
    },480)};
  },true);
  window.addEventListener('pointermove',e=>{
    if(e.pointerType!=='touch')return;
    if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>7)stopHold();
    const point=points.get(e.pointerId);
    if(!point)return;
    if(point.start&&!pinch){
      const next={x:e.clientX,y:e.clientY,d:1};
      if(!point.drag&&Math.hypot(next.x-point.start.x,next.y-point.start.y)<7)return;
      point.drag=true;point.pick=null;
      moveView(point.surface,point.start,next);point.start=next;
    }
    point.x=e.clientX;point.y=e.clientY;
    if(pinch){
      consume(e);
      if(points.size===2){
        const next=measure();
        moveView(app.querySelector(surfaceSelector),pinch,next);pinch=next;
      }
    }
  },true);
  function finish(e){
    if(e.pointerType!=='touch'||!e.isTrusted)return;
    stopHold();
    const p=points.get(e.pointerId);points.delete(e.pointerId);
    if(multi&&p&&!pinch){
      consume(e);suppress=true;
      if(e.type==='pointerup'&&p.pick)choose(p.pick,true);
    }
    if(pendingMenu?.id===e.pointerId){
      const {target,x,y}=pendingMenu;pendingMenu=null;
      target.classList.remove('m-pressed');
      if(e.type==='pointerup')requestAnimationFrame(()=>{if(target.isConnected)longMenu(target,x,y)});
    }
    if(pinch){consume(e);suppress=true;if(!points.size)pinch=null}
  }
  window.addEventListener('pointerup',finish,true);
  window.addEventListener('pointercancel',finish,true);
  window.addEventListener('blur',()=>{
    stopHold();pendingMenu?.target.classList.remove('m-pressed');pendingMenu=null;pinch=null;points.clear();suppress=false;
  });
})();
