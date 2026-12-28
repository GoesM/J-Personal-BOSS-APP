'use strict';

function helpEntry(){
  return '<button type="button" data-help-open aria-label="产品与帮助" aria-haspopup="dialog" title="产品与帮助 · 按 F1 查看当前页面的用法">'+uiIcon('help')+'<span>产品与帮助</span></button>';
}

// The help page occupies the window while the workspace (including editors)
// stays mounted underneath. The two examples never access the team store.
(()=>{
  const link=(key,label)=>'<button type="button" data-reference="'+key+'">'+label+' <span aria-hidden="true">↗</span></button>';
  const shortcut=(key,label)=>'<button type="button" data-topic="'+key+'">'+label+uiIcon('chevron')+'</button>';
  const apiURL='https://api.deepseek.com';
  const topics={
    intro:{name:'产品介绍',icon:'sparkle',tags:'J人-团队APP J人 GoesM INFJ 产品定位 天文社 观星夜'},
    start:{name:'第一次使用',icon:'teams',title:'建立第一个团队',tags:'新手 入门 新建团队 开始 团队管理 切换',
      lead:'先用一个小目标试一遍。办一场观星夜，只要知道谁能帮忙、今晚要做什么，就可以开始了。',
      steps:[
        ['选一个数据目录','首次打开时点「选择数据目录」。新团队可以选一个空文件夹，已有团队请直接选择原数据目录。'],
        ['新建团队并录入成员','点「＋ 新建团队」，例如“星桥天文社”。进入「成员信息管理」，点「＋ 行」，填姓名、性别后保存。'],
        ['记下一项技能','在「团队技能树」点「＋ 技能」，填入“望远镜架设”。在卡片上登记谁掌握了它，谁正在学。'],
        ['安排第一项任务','点「项目 → ＋ 任务链」，新建“校园观星夜”。进入任务链，点「＋ 新建任务」，把“确认场地”分给一位成员。']
      ],tip:'管理多个团队时，点左上角的团队名称切换。各团队的成员、卡片和档案分开保存。只有一个团队时也可以在这里新建另一个。',related:['people','skills','tasks']},
    skills:{name:'技能树与文档',icon:'domain',title:'谁能教？还有哪项技能没人接手？',tags:'技能卡 技能点 文档 学习 掌握 传承 缺人 空缺 资料 子技能树 PDF Markdown TXT 文件夹 连线',
      lead:'用子技能树给领域分组，用技能卡记录具体本领。父子层级表示“包含什么”，连线可以说明学习顺序或其他关联。',
      steps:[
        ['拆开一个技能','在「团队技能树」点「＋ 技能」。在编辑画布上点卡片的 ⛶ 聚焦，再用「＋ 新建子技能」拆成几项。拖动连线端口到另一张卡，可标注两者的关系。'],
        ['分清掌握和探索','点击卡上的人员区域，或单击卡片后在右栏点掌握人、探索人旁的「＋」。父卡的分数表示这个人覆盖的分项。名单不一致时，到子卡上修改。'],
        ['把教程放到能找到的地方','把文件或文件夹拖到普通技能卡上，或右键画布新建 Markdown、TXT。每份文档都是一张末级技能卡，占一份进度，不能再放子项。'],
        ['阅读或修订','单击文档卡在右栏阅读。UTF-8 编码且不超过 2 MiB 的 Markdown、TXT 可直接编辑并用 Ctrl+S 保存。在资源管理器中修改工作副本后，点「检查外部变化」核对。']
      ],demo:true,tip:'父卡的绿色、黄色和红色面积按末级技能数量计算。绿色表示有在队掌握人，黄色表示仅有人在探索，红色表示两者都没有。',related:['people','tips']},
    tasks:{name:'项目与任务链',icon:'chain',title:'下一步该做什么？进度卡在哪儿？',tags:'项目 任务卡 子项目 项目进度 DDL 截止时间 依赖 冲突 阻塞 前置 归档 负责人',
      lead:'子项目像文件夹，任务链像里面的文件。一条链负责一个具体目标，每张任务卡写一件可分工、能验收的事。',
      steps:[
        ['建一条任务链','在「项目」点「＋ 任务链」，输入“校园观星夜”。点侧栏中的链名进入画布。要集中管理多场活动，可把任务链拖进子项目。'],
        ['定分工和先后关系','点「＋ 新建任务」。点击负责人可选多人，截止日可留空。拖动前置任务的连线端口到下一项，互不依赖的任务可以并行。'],
        ['记录推进与阻塞','点击卡片状态，在未开始、推进中、阻塞和已完成之间切换。前置任务未完成时只能选未开始。遇到阻塞要写下原因，便于其他人帮忙。'],
        ['读进度并归档','进度条按末级任务汇总。改动依赖后，按冲突提示检查状态。活动结束后可在侧栏右键任务链归档，之后仍可从「归档历史」打开或恢复。']
      ],demo:true,tip:'红色有两种含义。已阻塞的任务需要解决卡点，已具备开工条件却没有在队负责人的任务需要安排人。',related:['people','tips']},
    people:{name:'成员与工作台',icon:'people',title:'看一个人的分工与交接',tags:'姓名 性别 在队 离队 照片 头像 档案 成员信息管理 成员工作台 排序 隐藏列 个人 工时',
      lead:'成员信息管理用来维护资料，成员工作台从技能树和任务链汇总每个人的工作，无需再填一份周报。',
      steps:[
        ['补充团队需要的栏目','点「成员信息管理 → ＋ 列」，例如“加入日期”。单击单元格即可编辑。点击表头排序，拖动可移动的表头换位，右键可隐藏或恢复栏目。'],
        ['从成员名下找工作','在「成员工作台」按头像或姓名选人。展开目录查看正在推进的任务和探索的技能，切换时间范围查看已完成事项。'],
        ['离队时留下记录','在成员表把「在队状态」改为「已离队」。历史资料和分工仍保留。回到技能树核对新出现的空缺，再检查需要重新安排负责人的任务。']
      ],tip:'工作台会随当前任务分工、完成时间和技能记录更新。改过负责人后，历史汇总也会改变。',related:['skills','tasks','agent']},
    archive:{name:'团队档案馆',icon:'archive',title:'把一场活动留给下一届',tags:'档案首页 团队名片 介绍 相册 照片墙 团队履历 证书 成果 附件 只读撰写',
      lead:'团队名片介绍你们是谁，履历保留做过的事和原件，照片墙展示值得记住的时刻。',
      steps:[
        ['更新团队名片','进入「团队档案馆 → 团队名片」，设置团队头像，维护对外介绍文案。'],
        ['把成果整理成一条履历','在「团队履历」新建目录“社团活动”，再点「添加履历」。写清日期、参与人和成果，附上活动方案。勾选「首页展示」即可加入精选履历。'],
        ['布置照片墙','在「相册与照片墙」新建相册，拖入照片。为一面墙选片、调整顺序并统一显示比例，再回档案首页查看。'],
        ['需要介绍材料时','打开「档案智能体」，选择「只读撰写」。可以试着说“请根据校园观星夜的履历写一段招新介绍，不确定的数字留空。”']
      ],tip:'成果材料放在团队履历，可复用的操作教程放在技能树。例如，活动总结属于履历，望远镜调平指南属于技能文档。',related:['skills','agent']},
    agent:{name:'智能体与 API',icon:'sparkle',title:'第一次连接智能体',tags:'DeepSeek 大模型 密钥 API Key Base URL Token 费用 充值 文档 填表 智能体用量 模型列表',
      lead:'日常管理无需 API。要让智能体读材料、填表或起草方案，先连接自己的模型服务。以下用 DeepSeek 举例。',
      steps:[
        ['申请 API Key','登录 DeepSeek 开放平台，创建密钥并妥善保存。查看账户可用余额和计费规则，按需充值。'],
        ['填写服务地址和密钥','在左侧「智能体 → API 设置」确认 API Base URL 为下方地址，再将密钥粘贴到 API Key 栏。不要把密钥放在对话或团队文档里。'],
        ['选模型并验证','移开密钥输入焦点，或点「刷新列表」，选择模型后点「保存并测试」。若服务不提供列表，可以手动填入服务商提供的模型 ID。测试也可能产生费用。'],
        ['先用虚构材料试一次','在「档案智能体」中选择「维护档案」可预览修改方案，确认后写入。「只读撰写」可查阅档案、导出文档，不会修改档案。成员、项目与技能树也各有智能体入口。']
      ],tip:'发送前请核对材料范围。相关信息和附件会发给所配置的服务，图片与文件支持取决于模型。团队共用本机配置，「智能体用量」按团队统计，费用以服务商账单为准。',related:['archive','people']},
    data:{name:'备份与远程同步',icon:'sync',title:'换电脑时，怎样带走资料？',tags:'本地 数据目录 迁移 备份 Git GitHub 多设备 远程同步 代理 proxy 冲突 token 版本 更新 升级',
      lead:'完整搬家时复制数据目录。只想在两台电脑之间交换一个团队的改动，可以选择远程同步。',
      steps:[
        ['备份全部团队','在「数据目录」确认路径，退出应用，再复制整个文件夹。在新电脑启动应用，选择复制好的目录。请把数据与程序放在不同目录。'],
        ['按团队绑定 Git 仓库','桌面端需安装 Git，安卓版已内置 Git。选好团队，在「远程同步」绑定专用的私有数据仓库，填写分支和访问凭据，测试连接后保存。'],
        ['看过差异再推送','点「与远程仓库同步」先拉取。对照本地和远端内容，逐项处理冲突，最后点「确认合并并推送」。'],
        ['更新应用','点侧栏应用名旁的版本号检查更新。备份后退出应用，解压新版到单独的文件夹。首次同步技能文档前，请先为所有设备升级到支持文档的版本。']
      ],tip:'成员资料（包括隐藏列）、技能文档和档案原件都会进入数据仓库的 Git 历史。请勿把团队资料推送到本应用的公开源码仓库。',related:['start','agent']},
    tips:{name:'画布与常用操作',icon:'project',title:'常用操作速查',tags:'键盘 快捷键 快速编辑 缩放 全览 复位 Ctrl 复制 粘贴 剪切 删除 多选 连线 搜索 MBTI 图标 个性化',
      lead:'拖动空白处平移，滚轮缩放。画布上找不到卡片时，先试「视图复位」。',
      steps:[
        ['展开、聚焦与返回','点 ⊞ 原位展开，点 − 收起。点 ⛶ 只看这一支，点击上方路径返回。单击技能卡在右栏查看详情，双击技能标题可改名。'],
        ['一次整理多张卡片','按住 Ctrl 并单击多张卡。Ctrl+C 复制，Ctrl+X 剪切，Ctrl+V 粘贴。选中单张卡或一条连线后可按 Delete 删除。'],
        ['腾出阅读空间','拖动左右分隔线调整宽度，双击左侧分隔线恢复默认。窄窗口时工具会收到「更多」里。文档最大化后，按 Esc 可回到右栏。'],
        ['换个 MBTI 形象','在工作区点击左上角应用图标，或在初始页点「选择应用图标」，从 16 种形象中选择喜欢的一款。形象不会改变团队资料和权限。']
      ],tip:'按 F1 查看当前模块的帮助。按 Ctrl+F 在帮助里搜索，Esc 清空搜索或返回应用。',related:['skills','tasks']}
  };

  const page=document.createElement('dialog');
  page.id='product-help';
  page.setAttribute('aria-label','产品与帮助');
  page.innerHTML='<div class="ph-rail">'+
    '<button type="button" data-exit><span aria-hidden="true">←</span> 返回应用 <kbd>Esc</kbd></button>'+
    '<h2>产品与帮助</h2><label class="ph-search">'+uiIcon('search')+
    '<input type="search" aria-label="搜索帮助" placeholder="搜索帮助" autocomplete="off" maxlength="80"></label>'+
    '<nav aria-label="帮助主题"></nav><footer>'+link('guide','离线用户指南')+link('github','GitHub 主页')+'</footer></div>'+
    '<div class="ph-content" tabindex="-1"></div><div class="ph-message" role="status" hidden></div>';
  document.body.append(page);
  const nav=page.querySelector('nav'),search=page.querySelector('input'),main=page.querySelector('.ph-content');
  const message=page.querySelector('.ph-message');
  let current='intro',timer;
  const fold=text=>text.toLowerCase().replace(/\s+/g,'');
  function navigation(){
    const query=fold(search.value);
    const visible=Object.keys(topics).filter(key=>{
      const t=topics[key];
      return fold([t.name,t.tags,t.title,t.lead,...(t.steps||[]).flat(),t.tip].join(' ')).includes(query);
    });
    nav.innerHTML=visible.map(key=>{
      const t=topics[key];
      const heading=!query&&key==='skills'?'<small>团队工作</small>':!query&&key==='agent'?'<small>配置与技巧</small>':'';
      return heading+'<button type="button" data-topic="'+key+'"'+(current===key?' aria-current="page"':'')+'>'+uiIcon(t.icon)+t.name+'</button>';
    }).join('')||'<p>找不到相关主题</p><button type="button" data-clear>清空搜索</button>';
  }
  function intro(){
    const stories=[
      ['skills','找人带新手','谁能教望远镜架设？','陈舟掌握了脚架调平，小满还在学目镜对焦。点开技能树，看看夜景摄影有没有人接手。'],
      ['tasks','看进度','活动为什么还不能开始？','8 项任务已完成 4 项。沿任务链找到红色卡片，发现两台望远镜的联调还在等备用目镜。'],
      ['people','看分工','林夏这周忙什么？','在成员工作台里，把林夏负责的讲解彩排和正在探索的星图讲解放到一起看。'],
      ['archive','留档交接','下届社长从哪里接着做？','把活动方案、成果和照片整理进档案馆。下次招新时，可以请智能体根据履历起草介绍。']
    ];
    return '<section class="ph-hero"><span>GoesM 的 J 人系列　 /　 v'+h(window.leader.appVersion)+'</span>'+
      '<h1>J人-团队APP</h1><p>为课题组、校园社团等小团队设计。<br>看清分工和进度，留住团队经验。</p>'+
      shortcut('start','从第一个团队开始')+'</section>'+
      '<div class="ph-inner"><div class="ph-section-title"><h2>一场校园观星夜，怎么分工？</h2><span>星桥天文社 · 示例</span></div>'+
      '<div class="ph-stories">'+stories.map(([key,label,q,answer])=>
        '<button type="button" data-topic="'+key+'"><span>'+uiIcon(topics[key].icon)+label+'</span>'+
        '<strong>'+q+'</strong><span class="ph-copy">'+answer+'</span>'+uiIcon('chevron')+'</button>').join('')+'</div>'+
      '<div class="ph-sign"><span>作者 GoesM 是 INFJ。点击应用左上角的图标，选一个喜欢的 MBTI 形象。</span>'+
      shortcut('tips','查看常用操作')+'</div></div>';
  }
  function demo(key,changed=false){
    const skill=key==='skills';
    const states=skill?
      [['脚架调平.md','green','已掌握 · 陈舟'],['目镜对焦.md','gold','探索中 · 小满']]:
      [['场地申请','gold','推进中'],['发布报名通知','gray','未开始 · 等待前置']];
    if(changed){
      if(skill)states[0]=['脚架调平.md','red','空缺 · 无在队人员'];
      else{states[0]=['场地申请','green','已完成'];states[1]=['发布报名通知','red','未开始 · 待分配']}
    }
    const text=skill?(changed?'陈舟的历史记录仍在。现在没有在队成员负责脚架调平，需要安排交接。':'两项里有一项已掌握。假如唯一掌握脚架调平的人离队，会怎样？'):
      (changed?'场地已获批，可以发通知了。下一项无人负责，红色提示你安排人。':'场地还没批下来，发布通知只能是未开始。');
    return '<div class="ph-demo-heading"><b>试一试</b><span>示例不会更改团队数据</span>'+
      '<button type="button" data-demo="'+key+'" aria-pressed="'+changed+'">'+(changed?'重置示例':skill?'将陈舟设为离队':'完成场地申请')+'</button></div>'+
      '<div class="ph-states">'+states.map(([name,tone,sub])=>'<span class="ph-'+tone+'"><strong>'+name+'</strong>'+sub+'</span>').join(skill?'<i>＋</i>':'<i>→</i>')+
      '</div><p aria-live="polite">'+text+'</p>';
  }
  function extra(key,i){
    if(key!=='agent')return '';
    if(i===0)return '<div class="ph-links">'+link('api','官方接入指南')+link('keys','申请 API Key')+link('pricing','模型与计费')+'</div>';
    if(i===1)return '<code>'+apiURL+'</code> <button type="button" data-copy>复制地址</button>';
    return '';
  }
  function article(key){
    const t=topics[key];
    return '<article class="ph-inner"><header><span>'+uiIcon(t.icon)+t.name+'</span><h1>'+t.title+'</h1><p>'+t.lead+'</p></header>'+
      (t.demo?'<section class="ph-demo">'+demo(key)+'</section>':'')+
      '<ol>'+t.steps.map(([name,body],i)=>'<li><h3>'+name+'</h3><p>'+body+'</p>'+extra(key,i)+'</li>').join('')+'</ol>'+
      '<aside>'+t.tip+'</aside><div class="ph-links"><span>继续了解</span>'+
      t.related.map(k=>shortcut(k,topics[k].name)).join('')+'</div></article>';
  }
  function show(key){
    current=key;
    search.value='';navigation();
    main.innerHTML=key==='intro'?intro():article(key);
    main.scrollTop=0;
    main.querySelector('h1').tabIndex=-1;
    main.querySelector('h1').focus({preventScroll:true});
    nav.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  }
  function context(){
    if(!session.active)return 'start';
    if(!agentDock.hidden&&!agentDock.classList.contains('skill-mode'))return 'agent';
    return ({'team-archive':'archive',people:'people','member-profile':'people',work:'people',
      skills:'skills','atlas-skills':'skills','task-canvas':'tasks','project-board':'tasks','atlas-projects':'tasks',archives:'tasks',
      'agent-settings':'agent',usage:'agent','team-sync':'data',teams:'start'})[view]||'intro';
  }
  function open(key){
    if(page.open)return;
    message.hidden=true;
    page.showModal();show(key);
  }
  function feedback(text){
    clearTimeout(timer);message.textContent=text;message.hidden=false;
    timer=setTimeout(()=>{message.hidden=true},4000);
  }
  function clearSearch(){
    search.value='';navigation();search.focus();
  }
  page.addEventListener('click',async e=>{
    e.stopPropagation();
    const b=e.target.closest('button');if(!b)return;
    const {topic,reference,demo:key}=b.dataset;
    if(b.hasAttribute('data-exit'))page.close();
    else if(b.hasAttribute('data-clear'))clearSearch();
    else if(topic)show(topic);
    else if(key){
      const area=b.closest('.ph-demo');
      area.innerHTML=demo(key,b.getAttribute('aria-pressed')!=='true');
      area.querySelector('button').focus({preventScroll:true});
    }else if(reference){
      try{
        const result=await window.leader.openHelp(reference);
        if(!result.ok)feedback(result.error);
      }catch{feedback('暂时无法打开，请检查本机的浏览器设置。')}
    }else if(b.hasAttribute('data-copy')){
      try{await navigator.clipboard.writeText(apiURL);feedback('已复制 API 地址')}
      catch{feedback('请选中地址后按 Ctrl+C 复制。')}
    }
  });
  search.addEventListener('input',()=>{navigation();nav.scrollTop=0});
  page.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'){
      e.preventDefault();
      if(search.value)clearSearch();else page.close();
    }else if(e.ctrlKey&&e.key.toLowerCase()==='f'){
      e.preventDefault();search.focus();search.select();
    }else if(e.target===search&&e.key==='Enter'){
      e.preventDefault();nav.querySelector('[data-topic]')?.click();
    }else if((nav.contains(e.target)||e.target===search)&&['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();
      const choices=[search,...nav.querySelectorAll('button')],i=choices.indexOf(e.target);
      choices[(i+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length].focus();
    }
  });
  document.addEventListener('click',e=>{if(e.target.closest('[data-help-open]'))open('intro')});
  window.addEventListener('keydown',e=>{
    if(e.key!=='F1'||e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat){if(page.open)page.close();else open(context())}
  },true);
})();
