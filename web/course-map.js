(() => {
  const registered = Object.fromEntries((window.YUZHENG_MODELS || []).map(model => [model.id, model]));
  const readyCount = Object.values(registered).filter(model => model.ready).length;
  function initializeCoursePicker() {
    const toggle = document.getElementById('course-picker-toggle');
    const panel = document.getElementById('course-picker-panel');
    const target = document.getElementById('course-picker-groups');
    if (!toggle || !panel || !target || !window.WHYLAB_NAVIGATION) return;
    if (toggle.dataset.initialized === 'true') return;
    toggle.dataset.initialized = 'true';
    const navigation = window.WHYLAB_NAVIGATION;
    const currentModel = navigation.model;
    const currentLab = window.YUZHENG_MODEL_LABS.find(lab => lab.id === navigation.lab);
    const currentName = currentLab?.title || registered[currentModel]?.name;
    toggle.setAttribute('aria-label', '选择模型与实验，' + (currentName || '全部模型'));
    toggle.title = toggle.getAttribute('aria-label');
    panel.setAttribute('role', 'dialog');
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'course-picker-close';
    dismiss.setAttribute('aria-label', '关闭模型与实验选择');
    dismiss.textContent = '×';
    panel.prepend(dismiss);
    dismiss.addEventListener('click', () => close(true));
    document.querySelectorAll('.course-picker-intro > span').forEach(node => {
      node.textContent = `${readyCount} 个讲解 · ${window.YUZHENG_MODEL_LABS.length} 个实验`;
    });
    const create = (tag, className, content) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (content !== undefined) node.textContent = content;
      return node;
    };

    for (const subject of window.YUZHENG_MODEL_SUBJECTS) {
      const section = create('section','course-picker-group');
      const heading = create('div','course-picker-group-heading');
      heading.append(create('h3','',subject.title));
      section.append(heading);
      const cards = create('div','course-picker-cards');
      const entries = subject.models.map(id => registered[id]).filter(Boolean).map(model => ({
        title:model.name, description:model.description, href:model.explanationPage, ready:model.ready,
        current:model.id === currentModel && navigation.role === 'explanation',
      }));
      for (const lab of window.YUZHENG_MODEL_LABS.filter(item => item.subject === subject.id)) {
        entries.push({title:lab.title, description:lab.description, href:lab.href, ready:true, current:lab.id === currentLab?.id});
      }
      for (const entry of entries) {
        const isCurrent = entry.current;
        const card = create(entry.ready ? 'a' : 'button',
          `course-picker-card ${entry.ready ? 'available' : 'unavailable'}${isCurrent ? ' current' : ''}`);
        if (entry.ready) {
          card.href = navigation.withReturn(entry.href);
          card.dataset.targetHref = entry.href;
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
        top.append(create('strong','',entry.title));
        if (isCurrent || !entry.ready) top.append(create('em','',isCurrent ? '当前位置' : '待开放'));
        card.title = entry.description;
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

    function revealFocusedCard() {
      const focused = document.activeElement;
      if (panel.hidden || !target.contains(focused)) return;
      const card = focused.getBoundingClientRect();
      const list = target.getBoundingClientRect();
      if (card.top < list.top || card.bottom > list.bottom) {
        target.scrollTop += (card.top + card.bottom - list.top - list.bottom) / 2;
      }
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(revealFocusedCard).observe(target);

    const focusSelection = () => {
      if (panel.hidden) return;
      const selected = panel.querySelector('[aria-current="page"]') || panel.querySelector('a.course-picker-card');
      (selected || dismiss).focus({preventScroll: true});
      revealFocusedCard();
    };

    toggle.addEventListener('click', () => {
      const opening = panel.hidden;
      panel.hidden = !opening;
      toggle.setAttribute('aria-expanded',String(opening));
      if (opening) {
        for (const link of target.querySelectorAll('a.course-picker-card')) {
          link.href = navigation.withReturn(link.dataset.targetHref);
        }
        positionPanel();
        focusSelection();
      }
    });
    window.addEventListener('resize', () => { if (!panel.hidden) positionPanel(); });
    window.addEventListener('scroll', () => { if (!panel.hidden) positionPanel(); }, {passive:true});
    const picker = toggle.closest('.course-picker');
    picker.querySelector('[data-open-page-mentor]')?.addEventListener('click', () => close());
    picker.addEventListener('focusout', event => {
      const next = event.relatedTarget;
      if (!panel.hidden && next && next !== toggle && !panel.contains(next)) close();
    });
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
