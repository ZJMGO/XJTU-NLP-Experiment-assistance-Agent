/* Shared model and version navigation for visual and guided experiment pages. */
(() => {
  const path = window.location.pathname === '/index.html' ? '/' : window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const registry = Array.isArray(window.YUZHENG_MODELS) ? window.YUZHENG_MODELS : [];
  const modelByPath = {
    '/': 'transformer', '/graph.html': 'transformer', '/lab.html': 'transformer',
    '/rnn.html': 'rnn', '/rnn-explainer.html': 'rnn', '/lstm.html': 'lstm',
    '/gru.html': 'gru', '/ngram.html': 'ngram', '/experiment.html': 'ngram',
    '/bpe.html': 'bpe', '/embedding.html': 'embedding', '/word2vec.html': 'word2vec',
    '/bert.html': 'bert', '/grammar.html': 'grammar'
  };
  const requestedModel = params.get('model');
  const model = path === '/workbench.html'
    ? (registry.some(item => item.id === requestedModel) ? requestedModel : 'transformer')
    : modelByPath[path];
  if (!model) return;

  const transformerLinks = {
    '/': [
      { href: '/graph.html', label: '旧版可视化' },
      { href: '/lab.html', label: '旧版实验控制台' },
      { href: '/workbench.html?model=transformer', label: '新版实验指导' }
    ],
    '/graph.html': [
      { href: '/', label: '当前 Transformer 页面' },
      { href: '/lab.html', label: '旧版实验控制台' },
      { href: '/workbench.html?model=transformer', label: '新版实验指导' }
    ],
    '/lab.html': [
      { href: '/', label: '当前 Transformer 页面' },
      { href: '/graph.html', label: '旧版可视化' },
      { href: '/workbench.html?model=transformer', label: '新版实验指导' }
    ],
    '/workbench.html': [
      { href: '/', label: '当前 Transformer 页面' },
      { href: '/graph.html', label: '旧版可视化' },
      { href: '/lab.html', label: '旧版实验控制台' }
    ]
  };
  const pageLinks = {
    '/rnn.html': [{ href: '/rnn-explainer.html', label: 'RNN 原理讲解' }],
    '/rnn-explainer.html': [{ href: '/rnn.html', label: 'RNN 实验指导' }],
    '/ngram.html': [{ href: '/experiment.html', label: 'N-gram 课程实验' }],
    '/experiment.html': [{ href: '/ngram.html', label: 'N-gram 模型讲解' }]
  };

  const header = document.querySelector('header.model-topbar, header.site-header, header.topbar');
  if (!header) return;
  header.classList.add('model-topbar');
  if (path === '/lab.html') {
    const intro = header.querySelector('.header-copy');
    if (intro) {
      intro.classList.add('legacy-page-intro');
      header.after(intro);
    }
    const brand = document.createElement('a');
    brand.className = 'model-topbar-brand';
    brand.href = '/models.html';
    brand.innerHTML = '<span class="brand-mark"><img src="/yuzheng-mark-candidate-02.png" alt=""></span><span>欲证 <small>/ Transformer 旧版实验控制台</small></span>';
    header.prepend(brand);
  } else {
    const brand = header.querySelector(':scope > a:first-of-type');
    if (brand) brand.classList.add('model-topbar-brand');
  }
  if (path === '/workbench.html') header.querySelector('.workbench-brand')?.classList.add('model-topbar-brand');

  // The Transformer home page already has a general-purpose link row. Merge
  // its theme control into that row before adding version links, so the
  // header has one coherent navigation strip instead of overlapping grids.
  const homeNav = header.querySelector('.home-links');
  const actionNav = header.querySelector('.model-topbar-actions');
  if (path === '/' && homeNav && actionNav && homeNav !== actionNav) {
    while (actionNav.firstChild) homeNav.append(actionNav.firstChild);
    actionNav.remove();
  }
  let nav = (path === '/' && homeNav)
    || header.querySelector('.model-topbar-actions, .rnn-lab-nav, .grammar-nav, .model-picker, nav');
  if (!nav) {
    nav = document.createElement('nav');
    nav.setAttribute('aria-label', '模型页面导航');
    header.append(nav);
  }
  nav.classList.add('model-topbar-actions', 'model-version-nav');

  const makeLink = ({ href, label }) => {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    link.className = 'model-version-link';
    link.dataset.modelVersionLink = 'true';
    return link;
  };

  const hasDedicatedGuidance = ['/rnn.html', '/rnn-explainer.html', '/ngram.html', '/experiment.html'].includes(path);
  const links = model === 'transformer'
    ? (transformerLinks[path] || transformerLinks['/workbench.html'])
    : (path === '/workbench.html'
      ? [{
          href: model === 'rnn' ? '/rnn-explainer.html' : (registry.find(item => item.id === model)?.page || '/models.html'),
          label: '模型原理讲解'
        }]
      : [...(pageLinks[path] || []), ...(hasDedicatedGuidance ? [] : [{
          href: `/workbench.html?model=${encodeURIComponent(model)}`,
          label: '新版实验指导'
        }])]);
  // Normalize links that were authored by an individual page before adding
  // missing entries. This keeps old pages reachable while giving every
  // version link the same label, class and focus treatment.
  const desiredByHref = new Map(links.map(link => [link.href, link]));
  const existing = new Set();
  for (const anchor of nav.querySelectorAll('a')) {
    const href = anchor.getAttribute('href');
    const desired = desiredByHref.get(href);
    if (!desired) continue;
    anchor.classList.add('model-version-link');
    anchor.dataset.modelVersionLink = 'true';
    anchor.textContent = desired.label;
    existing.add(href);
  }
  for (const link of links) {
    if (existing.has(link.href) || existing.has(link.href.replace(window.location.origin, ''))) continue;
    const node = makeLink(link);
    const theme = nav.querySelector('[data-theme-toggle]');
    nav.insertBefore(node, theme || null);
  }

  // The workbench controller still reads #workbench-model, so keep its native
  // select as an internal state bridge while exposing the shared course map as
  // the only visible model selector.
  const legacyWorkbenchPicker = header.querySelector('.workbench-model-picker');
  if (legacyWorkbenchPicker && path === '/workbench.html') {
    legacyWorkbenchPicker.hidden = true;
    legacyWorkbenchPicker.setAttribute('aria-hidden', 'true');
  }
  if (!header.querySelector('.course-picker')) {
    const slot = document.createElement('div');
    slot.className = 'course-picker';
    slot.dataset.modelSelector = 'true';
    slot.innerHTML = '<button id="course-picker-toggle" class="course-picker-toggle" type="button" aria-expanded="false" aria-controls="course-picker-panel"><span>模型与实验选择</span><strong></strong><span aria-hidden="true">⌄</span></button><div id="course-picker-panel" class="course-picker-panel" aria-label="NLP 课程实验地图" hidden><div class="course-picker-intro"><div><small>COURSE EXPERIMENT MAP</small><h2>从统计方法到上下文模型</h2></div><span></span><p></p></div><div id="course-picker-groups" class="course-picker-groups"></div></div>';
    slot.querySelector('strong').textContent = registry.find(item => item.id === model)?.name || model;
    header.insertBefore(slot, nav);
  }
  if (!document.querySelector('link[href^="/course-map.css"]')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/course-map.css?v=3';
    document.head.append(style);
  }
  if (window.YUZHENG_COURSE_PICKER) {
    window.YUZHENG_COURSE_PICKER.initialize();
  } else {
    let script = document.querySelector('script[data-shared-course-picker]');
    if (!script) {
      script = document.createElement('script');
      script.src = '/course-map.js?v=6';
      script.dataset.sharedCoursePicker = 'true';
      document.body.append(script);
    }
  }

  // Keep provider credentials in the authenticated server session. The shared
  // panel never writes the key to browser storage and is available on every
  // model page that uses this navigation bridge.
  if (!document.querySelector('link[data-agent-settings-style]')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/agent-settings.css?v=1';
    style.dataset.agentSettingsStyle = 'true';
    document.head.append(style);
  }
  if (!document.querySelector('script[data-agent-settings]')) {
    const script = document.createElement('script');
    script.src = '/agent-settings.js?v=1';
    script.dataset.agentSettings = 'true';
    document.body.append(script);
  }

  if (path === '/workbench.html') {
    const picker = header.querySelector('#workbench-model');
    if (picker) picker.dataset.modelSelector = 'true';
  }

  if (path === '/workbench.html') document.body.dataset.workbenchModel = model;
})();
