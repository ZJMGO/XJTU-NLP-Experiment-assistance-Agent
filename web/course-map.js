(() => {
  const groups = [
    {number:'01', name:'统计语言建模', idea:'先理解计数、条件概率与零概率。', modules:[
      {name:'N-gram', kind:'语言模型', description:'给定前面的词元，估计下一个词元的概率。'},
      {name:'Add-One 平滑', kind:'估计方法', description:'处理未见过的 N-gram，观察概率和困惑度怎样变化。'}
    ]},
    {number:'02', name:'文本切分', idea:'决定文本以什么单位进入模型。', modules:[
      {name:'BPE', kind:'子词切分方法', description:'逐步合并高频相邻符号，观察词表与序列长度。'}
    ]},
    {number:'03', name:'词表示', idea:'让离散词元对应可学习的向量。', modules:[
      {name:'Embedding', kind:'表示组件', description:'按词表 ID 查向量；当前可在 Transformer 内观察，独立实验待开发。'},
      {name:'Word2Vec · CBOW', kind:'训练目标', description:'用窗口中的上下文预测中心词，观察样本与词向量。'},
      {name:'Word2Vec · Skip-gram', kind:'训练目标', description:'用中心词预测窗口中的邻词，与 CBOW 做对照。'}
    ]},
    {number:'04', name:'上下文建模', idea:'比较词元如何利用句子里的其他位置。', modules:[
      {name:'RNN', kind:'序列模型', description:'逐词元更新隐藏状态，观察前文如何进入当前表示。', ready:true, href:'/rnn.html'},
      {name:'LSTM', kind:'门控序列模型', description:'观察门控与长距离信息保留。'},
      {name:'Transformer Encoder', kind:'当前完整实验', description:'观察 Q/K/V、Mask、Encoder、分类、代码练习与版本回放。', ready:true},
      {name:'BERT', kind:'预训练模型', description:'预训练模型的输入与微调实验，独立模块待接入。'}
    ]}
  ];

  const toggle = document.getElementById('course-picker-toggle');
  const panel = document.getElementById('course-picker-panel');
  const target = document.getElementById('course-picker-groups');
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
      const card = create(module.ready ? 'a' : 'button',
        `course-picker-card ${module.ready ? 'available' : 'unavailable'}`);
      if (module.ready) {
        card.href = module.href || '#interactive-lab';
        card.setAttribute('aria-current','page');
        card.addEventListener('click', () => close());
      } else {
        card.type = 'button';
        card.disabled = true;
      }
      const top = create('span','course-picker-card-top');
      top.append(create('strong','',module.name),create('em','',module.ready ? '可运行' : '待开发'));
      card.append(top,create('small','',module.kind),create('span','course-picker-card-desc',module.description));
      cards.appendChild(card);
    }
    section.appendChild(cards);
    target.appendChild(section);
  }

  function close() {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }

  toggle.addEventListener('click', () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    toggle.setAttribute('aria-expanded',String(opening));
  });
  document.addEventListener('click', event => {
    if (!panel.hidden && !event.target.closest('.course-picker')) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      close();
      toggle.focus();
    }
  });
})();
