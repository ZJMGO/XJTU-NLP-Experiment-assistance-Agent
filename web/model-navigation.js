/* Shared model navigation for visual pages and guided experiment workbenches. */
(() => {
  const brand = window.WHYLAB_BRAND || {
    name: 'NLP WhyLab',
    assistant: 'WhyLab 实验导师',
  };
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
  const isWorkbench = path === '/workbench.html';
  const model = isWorkbench
    ? (registry.some(item => item.id === requestedModel) ? requestedModel : 'transformer')
    : modelByPath[path];
  const isCatalogPage = path === '/models.html' || path === '/experiments.html';
  if (!model && !isCatalogPage) return;

  const header = document.querySelector('header.model-topbar, header.site-header, header.topbar, header.models-topbar, header.experiments-topbar');
  if (!header) return;
  header.classList.add('model-topbar');
  // Account status, AI settings and wrapping can all change the sticky header
  // after this script runs. Keep sidebars and lesson anchors below its real
  // height instead of guessing a different offset for each viewport.
  let headerHeight = 0;
  const updateHeaderHeight = () => {
    const height = Math.ceil(header.getBoundingClientRect().height);
    if (height > 0 && height !== headerHeight) {
      headerHeight = height;
      document.documentElement.style.setProperty('--visual-header-height', `${height}px`);
    }
  };
  updateHeaderHeight();
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(updateHeaderHeight).observe(header);
  } else {
    new MutationObserver(updateHeaderHeight).observe(header, { childList: true, subtree: true, characterData: true });
  }
  window.addEventListener('resize', updateHeaderHeight, { passive: true });
  // Catalog pages keep their own short, global navigation. They still opt into
  // the shared header grid so the brand, actions, theme and AI settings align
  // with the model pages without inventing a model-version strip.
  if (isCatalogPage) {
    header.querySelector(':scope > a')?.classList.add('model-topbar-brand');
    header.querySelector(':scope > nav')?.classList.add('model-topbar-actions');
    return;
  }

  const metadata = registry.find(item => item.id === model);
  const workbenchHref = `/workbench.html?model=${encodeURIComponent(model)}`;
  const pageHref = metadata?.page || '/models.html';
  const transformerVersions = [
    { href: '/', label: '原理讲解' },
    { href: workbenchHref, label: '实验指导' },
  ];

  // RNN and N-gram have dedicated guided pages. The generic workbench keeps
  // their links for compatibility, but its content redirects to these pages.
  const modelVersions = () => {
    if (model === 'transformer') return transformerVersions;
    if (model === 'rnn') return [
      { href: '/rnn.html', label: '实验指导' },
      { href: '/rnn-explainer.html', label: '原理讲解' },
    ];
    if (model === 'ngram') return [
      { href: '/ngram.html', label: '模型讲解' },
      { href: '/experiment.html', label: '课程实验' },
    ];
    if (isWorkbench) return [
      { href: workbenchHref, label: '新版指导' },
      { href: pageHref, label: '原理讲解' },
    ];
    return [
      { href: pageHref, label: '原理讲解' },
      { href: workbenchHref, label: '新版指导' },
    ];
  };

  // The legacy console has its title block outside the header. Move only the
  // presentation block; the actual console remains untouched below.
  if (path === '/lab.html') {
    const intro = header.querySelector('.header-copy');
    if (intro) {
      intro.classList.add('legacy-page-intro');
      header.after(intro);
    }
    if (!header.querySelector('.model-topbar-brand')) {
      const legacyBrand = document.createElement('a');
      legacyBrand.className = 'model-topbar-brand';
      legacyBrand.href = '/models.html';
      legacyBrand.setAttribute('aria-label', '返回模型实验中心');
      legacyBrand.innerHTML = `<span class="brand-mark"><img src="/yuzheng-mark-candidate-02.png" alt=""></span><span>${brand.name} <small>/ Transformer 旧版实验控制台</small></span>`;
      header.prepend(legacyBrand);
    }
  } else {
    const brand = header.querySelector(':scope > a:first-of-type');
    if (brand) brand.classList.add('model-topbar-brand');
  }

  // session.js may initially append the account control to a legacy nav.
  // Promote it to a grid item so every header gets the same right-hand slot.
  const sessionControl = header.querySelector('.session-control');
  if (sessionControl && sessionControl.parentElement !== header) header.append(sessionControl);

  // Transformer's home page authored its section links in a separate row.
  // Merge the theme control into that row before normalising all links.
  const homeNav = header.querySelector('.home-links');
  const actionNav = header.querySelector('.model-topbar-actions');
  if (path === '/' && homeNav && actionNav && homeNav !== actionNav) {
    while (actionNav.firstChild) homeNav.append(actionNav.firstChild);
    actionNav.remove();
  }
  const directChild = selector => [...header.children].find(node => node.matches(selector));
  let nav = (path === '/' && homeNav) || directChild('.model-topbar-actions, .rnn-lab-nav, .grammar-nav, .model-picker');
  if (!nav) {
    nav = document.createElement('nav');
    nav.setAttribute('aria-label', '模型页面导航');
    header.append(nav);
  }
  nav.classList.add('model-topbar-actions', 'model-version-nav');

  const localAnchors = [...nav.querySelectorAll(':scope > a')]
    .filter(anchor => (anchor.getAttribute('href') || '').startsWith('#'));
  const controls = [...nav.querySelectorAll(':scope > button[data-theme-toggle], :scope > button.agent-settings-trigger')];
  // Remove authored cross-page links, legacy model buttons and labels. Keep
  // hash links and controls; they are rebuilt in a stable order below.
  [...nav.children].forEach(child => {
    if (!localAnchors.includes(child) && !controls.includes(child)) child.remove();
  });

  const makeLink = ({ href, label }, group) => {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    link.className = group === 'global' ? 'model-global-link' : 'model-version-link';
    link.dataset.modelVersionLink = 'true';
    link.dataset.modelNavGroup = group;
    return link;
  };
  const divider = () => {
    const node = document.createElement('i');
    node.className = 'model-nav-divider';
    node.setAttribute('aria-hidden', 'true');
    return node;
  };
  const guidedPaths = new Set(['/experiment.html','/bpe-experiment.html','/word2vec-experiment.html','/recurrent-experiment.html','/transformer-experiment.html','/bert-experiment.html','/rnn.html','/workbench.html']);
  const requestedReturn = params.get('return');
  let returnHref = null;
  if (requestedReturn) {
    try {
      const destination = new URL(requestedReturn, window.location.origin);
      if (destination.origin === window.location.origin && guidedPaths.has(destination.pathname)) {
        returnHref = destination.pathname + destination.search + destination.hash;
      }
    } catch (_) { /* Ignore invalid return destinations. */ }
  }
  const brandLink = header.querySelector(':scope > a.model-topbar-brand');
  if (brandLink && returnHref && !isWorkbench) {
    brandLink.href = returnHref;
    brandLink.setAttribute('aria-label', '返回实验流程');
  } else if (brandLink && (path === '/rnn.html' || path === '/experiment.html' || isWorkbench)) {
    brandLink.href = '/experiments.html';
    brandLink.setAttribute('aria-label', '退出实验，返回课程实验列表');
  }
  if (returnHref || path === '/rnn.html' || path === '/experiment.html' || isWorkbench) {
    localAnchors.forEach(anchor => anchor.remove());
  }
  const insert = node => nav.insertBefore(node, controls[0] || null);
  if (returnHref && !isWorkbench) {
    insert(makeLink({href:returnHref,label:'← 返回实验流程'},'global'));
    insert(makeLink({href:'/experiments.html',label:'退出实验'},'global'));
    nav.setAttribute('aria-label','实验中查看模型');
  } else if (path === '/rnn.html' || path === '/experiment.html' || isWorkbench) {
    const explanation = model === 'rnn' ? '/rnn-explainer.html' : model === 'ngram' ? '/ngram.html' : pageHref;
    insert(makeLink({href:explanation,label:'查看模型讲解'},'global'));
    insert(makeLink({href:'/experiments.html',label:'退出实验'},'global'));
    nav.setAttribute('aria-label','实验流程导航');
  } else {
  const versions = modelVersions();
  const currentHref = isWorkbench
    ? (model === 'rnn' ? '/rnn.html' : model === 'ngram' ? '/experiment.html' : workbenchHref)
    : path;
  const current = versions.find(item => item.href === currentHref) || versions[0];
  const globalLinks = [
    { href: '/models.html', label: '模型中心' },
    { href: '/experiments.html', label: '实验目录' },
    { href: '/portfolio.html', label: '实验档案' },
  ];
  globalLinks.forEach(item => insert(makeLink(item, 'global')));
  insert(divider());
  const currentNode = document.createElement('span');
  currentNode.className = 'model-nav-current';
  currentNode.dataset.modelCurrent = 'true';
  currentNode.textContent = `当前：${current.label}`;
  currentNode.setAttribute('aria-current', 'page');
  insert(currentNode);
  versions.filter(item => item.href !== current.href).forEach(item => insert(makeLink(item, 'version')));
  if (localAnchors.length) {
    insert(divider());
    localAnchors.forEach(anchor => {
      anchor.classList.add('model-local-link');
      anchor.dataset.modelNavGroup = 'local';
      insert(anchor);
    });
  }

  }

  // Keep workbench.js's native select as a hidden state bridge. The model center is the cross-model navigation entry.
  const legacyWorkbenchPicker = header.querySelector('.workbench-model-picker');
  if (legacyWorkbenchPicker && isWorkbench) {
    legacyWorkbenchPicker.hidden = true;
    legacyWorkbenchPicker.setAttribute('aria-hidden', 'true');
  }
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
  if (isWorkbench) document.body.dataset.workbenchModel = model;
})();
