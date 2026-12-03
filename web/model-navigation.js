/* One navigation contract for model explanations, guided labs and courses. */
(() => {
  const registry = Array.isArray(window.YUZHENG_MODELS) ? window.YUZHENG_MODELS : [];
  const brand = window.WHYLAB_BRAND || {name:'NLP WhyLab'};
  const path = location.pathname === '/index.html' ? '/' : location.pathname;
  const params = new URLSearchParams(location.search);
  const pathOf = href => new URL(href, location.origin).pathname;
  const coursePaths = new Set(registry.filter(item => item.coursePage).map(item => pathOf(item.coursePage)));
  const guidedPaths = new Set([...coursePaths, ...registry.map(item => pathOf(item.guidePage))]);
  function resolveModel(pathname, searchParams) {
    const requested = searchParams.get('model');
    if (pathname === '/workbench.html') return requested ? registry.find(item => item.id === requested)?.id : 'transformer';
    if (pathname === '/recurrent-experiment.html') return ['rnn','lstm','gru'].includes(requested) ? requested : 'rnn';
    if (pathname === '/applied-experiment.html') {
      return registry.find(item => item.id === requested && pathOf(item.guidePage) === pathname)?.id;
    }
    return registry.find(item => [item.explanationPage, item.guidePage, item.coursePage].includes(pathname))?.id;
  }
  const model = resolveModel(path, params);
  const labs = window.YUZHENG_MODEL_LABS;
  const lab = path === '/model-lab.html' && labs.find(item => item.id === params.get('topic'));
  const catalogLabels = {'/admin.html':'教师看板', '/models.html':'模型目录', '/experiments.html':'课程实验', '/portfolio.html':'实验档案', '/experiment-pages.html':'实验任务页'};
  const isCatalog = Object.hasOwn(catalogLabels, path);
  if (!model && !isCatalog && !lab) return;
  const header = document.querySelector('header.model-topbar, header.site-header, header.topbar, header.models-topbar, header.experiments-topbar');
  if (!header) return;
  const metadata = registry.find(item => item.id === model);
  const role = lab ? 'lab' : isCatalog ? 'catalog' : coursePaths.has(path) ? 'course' : guidedPaths.has(path) ? 'guide' : 'explanation';
  const versions = model ? [
    {href:metadata.explanationPage,label:'原理讲解'},
    {href:metadata.guidePage,label:'实验指导'},
    ...(metadata?.coursePage ? [{href:metadata.coursePage,label:'课程训练'}] : []),
  ] : [];
  const relatedLabs = model ? labs.filter(item => item.related.includes(model)) : [];
  function acceptsContext(targetModel, targetLab, courseModel, coursePath) {
    if (targetLab) return targetLab.related.includes(courseModel);
    return targetModel === courseModel || (coursePath === '/recurrent-experiment.html' && ['rnn','lstm','gru'].includes(targetModel));
  }
  let returnHref = null;
  let returnModel = null;
  const requested = params.get('return');
  if (requested && (role === 'explanation' || role === 'lab')) {
    try {
      const destination = new URL(requested, location.origin);
      const originModel = resolveModel(destination.pathname, destination.searchParams);
      if (destination.origin === location.origin && guidedPaths.has(destination.pathname) && originModel &&
          acceptsContext(model, lab, originModel, destination.pathname)) {
        returnModel = originModel;
        returnHref = destination.pathname + destination.search + destination.hash;
      }
    } catch (_) {}
  }
  function withReturn(href) {
    const guided = role === 'guide' || role === 'course';
    if (!guided && !returnHref) return href;
    const target = new URL(href, location.origin);
    if (target.origin !== location.origin) return href;
    const targetLab = target.pathname === '/model-lab.html' && labs.find(item => item.id === target.searchParams.get('topic'));
    const targetModel = registry.find(item => item.explanationPage === target.pathname)?.id;
    if (!targetLab && !targetModel) return href;
    const from = guided ? path + location.search + location.hash : returnHref;
    const coursePath = new URL(from, location.origin).pathname;
    if (!acceptsContext(targetModel, targetLab, guided ? model : returnModel, coursePath)) return href;
    target.searchParams.set('return', from);
    return target.pathname + target.search + target.hash;
  }
  const create = (tag, className, content) => { const node = document.createElement(tag); if (className) node.className = className; if (content !== undefined) node.textContent = content; return node; };
  const makeLink = (item, group) => {
    const link = create('a', group === 'global' ? 'model-global-link' : 'model-version-link', item.label);
    link.href = item.href; link.dataset.modelNavGroup = group;
    if (group === 'version') link.dataset.modelVersionLink = 'true';
    const destination = new URL(item.href, location.origin);
    const active = destination.pathname === path &&
      (!destination.searchParams.has('model') || destination.searchParams.get('model') === model);
    if (active && group !== 'return') { link.setAttribute('aria-current','page'); link.classList.add('model-nav-current'); }
    return link;
  };
  const tools = [...header.querySelectorAll('button[data-theme-toggle], button.agent-settings-trigger')];
  const sessions = [...header.querySelectorAll('.session-control')];
  const bridge = header.querySelector('.workbench-model-picker');
  if (bridge) { bridge.hidden = true; bridge.setAttribute('aria-hidden','true'); }
  const legacyIntro = header.querySelector('.header-copy');
  if (legacyIntro) { legacyIntro.classList.add('legacy-page-intro'); header.after(legacyIntro); }
  const current = versions.find(item => {
    const destination = new URL(item.href, location.origin);
    return destination.pathname === path &&
      (!destination.searchParams.has('model') || destination.searchParams.get('model') === model);
  });
  const pageLabel = lab ? lab.title : isCatalog ? catalogLabels[path] : current?.label || '实验指导';
  const brandDestination = lab || role === 'explanation' || path === '/models.html' ? '/models.html' : '/experiments.html';
  const brandLink = create('a','brand model-topbar-brand'); brandLink.href=brandDestination; brandLink.setAttribute('aria-label',`NLP WhyLab · 返回${brandDestination === '/models.html' ? '模型目录' : '课程实验'}`);
  const mark = create('span','brand-mark'); const logo = create('img'); logo.src='/yuzheng-mark-candidate-02.png?v=2'; logo.alt=''; mark.append(logo);
  const copy = create('span','model-brand-copy',brand.name); copy.append(create('small','',isCatalog || lab ? pageLabel : `${metadata?.name || model} · ${pageLabel}`)); brandLink.append(mark,copy);
  const picker = create('div','course-picker'); const toggle = create('button','course-picker-toggle'); toggle.type='button'; toggle.id='course-picker-toggle'; toggle.setAttribute('aria-haspopup','dialog'); toggle.setAttribute('aria-expanded','false'); toggle.setAttribute('aria-controls','course-picker-panel'); toggle.append(create('span','','实验选择'),create('strong','',lab?.title || metadata?.name || '全部模型'),create('span','','⌄'));
  const panel = create('div','course-picker-panel'); panel.id='course-picker-panel'; panel.hidden=true; panel.setAttribute('aria-labelledby','course-picker-title'); const intro=create('div','course-picker-intro'); const title=create('h2','','选择模型与实验'); title.id='course-picker-title'; intro.append(title,create('span')); const groups=create('div','course-picker-groups'); groups.id='course-picker-groups'; panel.append(intro,groups); picker.append(toggle,panel);
  const mentor = create('button', 'page-mentor-trigger', 'WhyLab 导师');
  mentor.type = 'button';
  mentor.id = 'page-mentor-trigger';
  mentor.setAttribute('aria-controls', 'page-mentor-dialog');
  mentor.dataset.openPageMentor = '';
  mentor.setAttribute('aria-haspopup', 'dialog');
  picker.append(mentor);
  const nav = create('nav','model-topbar-actions model-version-nav'); nav.setAttribute('aria-label','课程与模型页面导航');
  const globals=create('div','model-global-links'); [{href:'/experiments.html',label:'课程实验'},{href:'/models.html',label:'模型目录'},{href:'/portfolio.html',label:'实验档案'}].forEach(item=>globals.append(makeLink(item,'global')));
  const pages = create('div','model-page-links');
  for (const version of versions) pages.append(makeLink(version,'version'));
  if (lab) {
    for (const [label, id] of [['实验条件', 'controls-title'], ['计算结果', 'review-metrics']]) {
      const anchor = create('a', 'model-version-link', label);
      anchor.href = '#' + id;
      pages.append(anchor);
    }
  }
  if (relatedLabs.length) {
    const related = create('details','model-related');
    const summary = create('summary','', '相关实验');
    const list = create('ul','model-related-list');
    for (const item of relatedLabs) {
      const li = create('li');
      const link = create('a','',item.title);
      link.href = withReturn(item.href);
      li.append(link);
      list.append(li);
    }
    related.append(summary,list);
    pages.append(related);
    related.addEventListener('keydown', event => {
      if (event.key === 'Escape' && related.open) {
        event.stopPropagation();
        related.open = false;
        summary.focus();
      }
    });
    document.addEventListener('click', event => {
      if (related.open && !related.contains(event.target)) related.open = false;
    });
    related.addEventListener('focusout', event => {
      if (event.relatedTarget && !related.contains(event.relatedTarget)) related.open = false;
    });
  }
  if (returnHref) {
    const back = makeLink({href:returnHref, label:'返回当前实验'}, 'return');
    back.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const navigation = window.navigation;
      const previous = navigation?.entries()[navigation.currentEntry.index - 1];
      if (previous?.url === back.href) {
        event.preventDefault();
        window.history.back();
      }
    });
    pages.append(back);
  }
  const headerTools=create('div','model-header-tools'); headerTools.append(...tools); nav.append(globals,pages,headerTools);
  header.replaceChildren(brandLink,picker,nav,...sessions,...(bridge ? [bridge] : [])); header.classList.add('model-topbar','shared-navigation'); header.dataset.model=model || ''; header.dataset.pageRole=role; window.WHYLAB_NAVIGATION=Object.freeze({model,lab:lab?.id,role,returnHref,withReturn});
  globals.id='shared-global-navigation'; headerTools.id='shared-navigation-tools';
  const menu=create('button','model-menu-toggle','导航与账号'); menu.type='button';
  menu.setAttribute('aria-controls','shared-global-navigation shared-navigation-tools');
  const setMenu=open=>{header.classList.toggle('is-menu-open',open); menu.setAttribute('aria-expanded',String(open)); menu.setAttribute('aria-label',open?'收起导航与账号':'展开导航与账号');};
  setMenu(false); header.insertBefore(menu, picker);
  menu.addEventListener('click',()=>setMenu(menu.getAttribute('aria-expanded')!=='true'));
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && panel.hidden && menu.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menu.focus();
    }
  });
  const main=document.querySelector('main');
  if(main){if(!main.id)main.id='main-content'; main.setAttribute('tabindex','-1'); const skip=create('a','skip-to-content','跳到主要内容'); skip.href=`#${main.id}`; skip.addEventListener('click',event=>{event.preventDefault();main.focus({preventScroll:true});main.scrollIntoView({block:'start'});}); header.parentNode.insertBefore(skip,header);}
  if (main && (metadata || lab)) {
    const subject = window.YUZHENG_MODEL_SUBJECTS.find(item =>
      lab ? item.id === lab.subject : item.models.includes(model));
    if (subject) {
      const trail = create('nav', 'model-location');
      trail.setAttribute('aria-label', '实验位置');
      const catalog = create('a', '', '模型目录');
      catalog.href = '/models.html';
      const separator = create('span', '', '/');
      separator.setAttribute('aria-hidden', 'true');
      const topic = create('a', '', subject.title);
      topic.href = '/models.html#subject-' + subject.id;
      trail.append(catalog, separator, topic);
      main.parentNode.insertBefore(trail, main);
    }
  }
  if (path === '/workbench.html') document.body.dataset.workbenchModel=model;
  let headerHeight=0; const updateHeaderHeight=()=>{const height=Math.ceil(header.getBoundingClientRect().height); if(height>0&&height!==headerHeight){headerHeight=height; document.documentElement.style.setProperty('--visual-header-height',`${height}px`);}}; updateHeaderHeight(); if(typeof ResizeObserver==='function') new ResizeObserver(updateHeaderHeight).observe(header); else new MutationObserver(updateHeaderHeight).observe(header,{childList:true,subtree:true,characterData:true}); window.addEventListener('resize',updateHeaderHeight,{passive:true});
  const loadStyle=(filename,version,dataName)=>{const existing=document.querySelector(`link[href^="/${filename}"]`);if(existing){if(existing.getAttribute('href')!==`/${filename}?v=${version}`)existing.href=`/${filename}?v=${version}`;return;}const style=document.createElement('link');style.rel='stylesheet';style.href=`/${filename}?v=${version}`;style.dataset[dataName]='true';document.head.append(style);};
  const loadScript=(filename,version,dataName)=>{if(document.querySelector(`script[src^="/${filename}"]`))return;const script=document.createElement('script');script.src=`/${filename}?v=${version}`;script.dataset[dataName]='true';document.body.append(script);};
  loadStyle('course-map.css',5,'coursePickerStyle'); if(window.YUZHENG_COURSE_PICKER) window.YUZHENG_COURSE_PICKER.initialize(); else loadScript('course-map.js',13,'coursePicker'); loadStyle('agent-settings.css',4,'agentSettingsStyle'); loadScript('agent-settings.js',6,'agentSettings');
})();
