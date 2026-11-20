(() => {
  const readyCount = (window.YUZHENG_MODELS || []).filter(model => model.ready).length;
  const groups = [
    {number:'01', name:'统计语言建模', idea:'先理解计数、条件概率与零概率。', modules:[
      {id:'ngram', name:'N-gram + Add-One', kind:'统计语言模型', description:'查看计数、条件概率、零频与困惑度；切换 Add-One 观察平滑效果。', ready:true, href:'/ngram.html'}
    ]},
    {number:'02', name:'文本切分', idea:'决定文本以什么单位进入模型。', modules:[
      {id:'bpe', name:'BPE', kind:'子词切分方法', description:'逐步合并高频相邻符号，观察子词序列与词表规模。'}
    ]},
    {number:'03', name:'词表示', idea:'让离散词元对应可学习的向量。', modules:[
      {id:'embedding', name:'Embedding', kind:'表示组件', description:'按词表 ID 查向量；当前可在 Transformer 内观察，独立实验待开发。'},
      {id:'word2vec', name:'Word2Vec · CBOW / Skip-gram', kind:'成对训练目标', description:'在同一词级语料和窗口上训练两种目标，对照样本、损失与邻近词。', ready:true, href:'/word2vec.html'}
    ]},
    {number:'04', name:'上下文建模', idea:'比较词元如何利用句子里的其他位置。', modules:[
      {id:'rnn', name:'RNN', kind:'序列模型', description:'逐词元更新隐藏状态，观察前文如何进入当前表示。', ready:true, href:'/rnn.html'},
      {id:'lstm', name:'LSTM', kind:'门控序列模型', description:'逐词元观察遗忘、输入、输出三扇门与细胞状态。', ready:true, href:'/lstm.html'},
      {id:'gru', name:'GRU', kind:'门控序列模型', description:'逐词元比较重置门、更新门与候选隐藏状态。', ready:true, href:'/gru.html'},
      {id:'transformer', name:'Transformer Encoder', kind:'当前完整实验', description:'观察 Q/K/V、Mask、Encoder、分类、代码练习与版本回放。', ready:true, href:'/'},
      {id:'bert', name:'BERT', kind:'预训练模型', description:'查看 WordPiece、输入表示、双向注意力与遮盖词候选概率。'}
    ]},
    {number:'05', name:'词性标注与文本分类', idea:'从词、标签和概率计算预测，再核对路径和类别证据。', modules:[
      {id:'hmm', name:'HMM · 词性标注', kind:'概率序列标注'},
      {id:'text-classifier', name:'TF-IDF · 朴素贝叶斯', kind:'传统文本分类'}
    ]},
    {number:'06', name:'自回归生成与句法分析', idea:'探索逐步生成及不同层次的文法解析。', modules:[
      {id:'decoder', name:'Transformer Decoder', kind:'自回归生成'},
      {id:'grammar', name:'句法文法 · CFG / CSG', kind:'形式文法', description:'对照上下文无关与上下文有关规则，逐步检查字符串的推导证据。', ready:true, href:'/grammar.html'},
      {id:'pcfg', name:'PCFG · CKY', kind:'概率成分句法'}
    ]}
  ];
  const registered = Object.fromEntries((window.YUZHENG_MODELS || []).map(model => [model.id, model]));
  groups.forEach(group => group.modules.forEach(module => {
    const metadata = registered[module.id];
    if (!metadata) return;
    module.ready = metadata.ready;
    module.href = metadata.page;
    module.explanationPage = metadata.explanationPage;
    module.guidePage = metadata.guidePage;
    module.coursePage = metadata.coursePage;
    module.description = metadata.description;
  }));

  function initializeCoursePicker() {
  const toggle = document.getElementById('course-picker-toggle');
  const panel = document.getElementById('course-picker-panel');
  const target = document.getElementById('course-picker-groups');
  if (!toggle || !panel || !target) return;
  if (toggle.dataset.initialized === 'true') return;
  toggle.dataset.initialized = 'true';
  const currentPath = location.pathname === '/index.html' ? '/' : location.pathname;
  const course = ['/experiments.html', '/bpe-experiment.html', '/word2vec-experiment.html', '/recurrent-experiment.html', '/transformer-experiment.html', '/bert-experiment.html'].includes(currentPath);
  const guided = ['/rnn.html', '/experiment.html', '/workbench.html', '/applied-experiment.html'].includes(currentPath);
  const requestedModel = new URLSearchParams(location.search).get('model');
  let currentModel;
  if (currentPath === '/applied-experiment.html') currentModel = window.WHYLAB_NAVIGATION?.model;
  else if (currentPath === '/workbench.html') currentModel = window.WHYLAB_NAVIGATION?.model || 'transformer';
  else if (currentPath === '/rnn-explainer.html') currentModel = 'rnn';
  else if (currentPath === '/experiment.html') currentModel = 'ngram';
  else if (currentPath === '/recurrent-experiment.html') currentModel = ['rnn','lstm','gru'].includes(requestedModel) ? requestedModel : 'rnn';
  else if (currentPath === '/bpe-experiment.html') currentModel = 'bpe';
  else if (currentPath === '/word2vec-experiment.html') currentModel = 'word2vec';
  else if (currentPath === '/transformer-experiment.html') currentModel = 'transformer';
  else if (currentPath === '/bert-experiment.html') currentModel = 'bert';
  else if (currentPath === '/') currentModel = 'transformer';
  else currentModel = (window.YUZHENG_MODELS || []).find(model => model.page === currentPath)?.id;
  const currentLabel = toggle.querySelector('strong');
  if (currentLabel && registered[currentModel]) currentLabel.textContent = registered[currentModel].name;
  toggle.setAttribute('aria-label', `模型与实验选择：${registered[currentModel]?.name || '当前实验'}`);
  const pageForModel = model => {
    if (course) return model.coursePage || model.guidePage || model.page;
    if (guided) return model.guidePage || model.page;
    return model.explanationPage || (model.id === 'rnn' ? '/rnn-explainer.html' : model.href);
  };
  panel.setAttribute('role', 'dialog');
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'course-picker-close';
  dismiss.setAttribute('aria-label', '关闭模型与实验选择');
  dismiss.textContent = '×';
  panel.prepend(dismiss);
  dismiss.addEventListener('click', () => close(true));
  document.querySelectorAll('.course-picker-intro > span').forEach(node => {
    node.textContent = `当前开放 ${readyCount} 项`;
  });
  document.querySelectorAll('.course-picker-intro > p').forEach(node => {
    node.textContent = '按知识关系浏览已开放实验，查看各模型的计算过程与证据。';
  });
  const create = (tag, className, content) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  };

  for (const group of groups) {
    const section = create('section','course-picker-group');
    const heading = create('div','course-picker-group-heading');
    heading.append(create('span','',group.number),create('h3','',group.name));
    section.append(heading,create('p','',group.idea));
    const cards = create('div','course-picker-cards');
    for (const module of group.modules) {
      const isCurrent = module.ready && module.id === currentModel;
      const card = create(module.ready ? 'a' : 'button',
        `course-picker-card ${module.ready ? 'available' : 'unavailable'}${isCurrent ? ' current' : ''}`);
      if (module.ready) {
        card.href = pageForModel(module) || '#interactive-lab';
        if (isCurrent) card.setAttribute('aria-current','page');
        card.addEventListener('click', event => {
          if (isCurrent) event.preventDefault();
          close(isCurrent);
        });
      } else {
        card.type = 'button';
        card.disabled = true;
      }
      const top = create('span','course-picker-card-top');
      top.append(create('strong','',module.name),create('em','',module.ready ? '可运行' : '待开发'));
      card.append(top,create('small','',module.kind),create('span','course-picker-card-desc',module.description));
      if (isCurrent) card.querySelector('em').textContent = '当前页面';
      cards.appendChild(card);
    }
    section.appendChild(cards);
    target.appendChild(section);
  }

  function close(restoreFocus = false) {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded','false');
    if (restoreFocus) toggle.focus();
  }

  // Anchor vertically to the current header, but center within the viewport.
  // A panel centered on a left-aligned picker can extend past the window edge.
  function positionPanel() {
    const bottom = toggle.getBoundingClientRect().bottom;
    panel.style.setProperty('--course-panel-top', `${Math.max(12, Math.round(bottom + 10))}px`);
  }

  const focusFirstCard = () => {
    const first = panel.querySelector('a.course-picker-card, button.course-picker-card:not(:disabled)');
    if (first) first.focus();
  };

  toggle.addEventListener('click', () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    toggle.setAttribute('aria-expanded',String(opening));
    if (opening) {
      positionPanel();
      requestAnimationFrame(focusFirstCard);
    }
  });
  window.addEventListener('resize', () => { if (!panel.hidden) positionPanel(); });
  window.addEventListener('scroll', () => { if (!panel.hidden) positionPanel(); }, {passive:true});
  document.addEventListener('click', event => {
    if (!panel.hidden && !event.target.closest('.course-picker')) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      close(true);
    }
  });
  }
  window.YUZHENG_COURSE_PICKER = { initialize: initializeCoursePicker };
  initializeCoursePicker();
})();
