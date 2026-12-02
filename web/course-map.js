(() => {
  const registered = Object.fromEntries((window.YUZHENG_MODELS || []).map(model => [model.id, model]));
  const readyCount = Object.values(registered).filter(model => model.ready).length;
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
    return model.explanationPage || (model.id === 'rnn' ? '/rnn-explainer.html' : model.page);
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
    node.textContent = `${readyCount} 个模型`;
  });
  const create = (tag, className, content) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  };

  for (const {title, models: ids} of window.YUZHENG_MODEL_SUBJECTS) {
    const section = create('section','course-picker-group');
    const heading = create('div','course-picker-group-heading');
    heading.append(create('h3','',title));
    section.append(heading);
    const cards = create('div','course-picker-cards');
    for (const id of ids) {
      const module = registered[id];
      if (!module) continue;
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
      top.append(create('strong','',module.name));
      if (isCurrent || !module.ready) top.append(create('em','',isCurrent ? '当前模型' : '待开放'));
      card.title = module.description;
      card.append(top);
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
