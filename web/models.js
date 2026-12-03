(() => {
  const models = window.YUZHENG_MODELS.filter(model => model.ready);
  const labs = window.YUZHENG_MODEL_LABS;
  const byId = new Map(models.map(model => [model.id, model]));
  const list = document.getElementById('models-grid');
  const nav = document.getElementById('model-subjects');
  const query = document.getElementById('model-search');
  const type = document.getElementById('model-type');
  const status = document.getElementById('model-matches');
  const clear = document.getElementById('model-clear');
  const groups = [];

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function normalize(text) {
    return text.normalize('NFKC').toLowerCase().replace(/[\s_‐‑–-]+/g, '');
  }

  function rowFor(entry, subject, isLab) {
    const name = isLab ? entry.title : entry.name;
    const row = element('li', '', 'model-row');
    const link = element('a', '', 'model-card');
    link.dataset.modelId = entry.id;
    link.href = isLab ? entry.href : entry.explanationPage || entry.page;
    const heading = element('h3');
    const arrow = element('span', '→', 'model-title-arrow');
    arrow.setAttribute('aria-hidden', 'true');
    heading.append(name, arrow);
    const identity = element('div', '', 'model-identity');
    identity.append(element('span', isLab ? '交互实验' : '原理讲解', 'model-kind'), heading);
    link.append(identity, element('p', entry.description));
    row.append(link);
    if (!isLab && (entry.coursePage || entry.guidePage)) {
      const label = entry.coursePage ? '课程训练' : '实验指导';
      const shortcut = element('a', label, 'model-shortcut');
      shortcut.href = entry.coursePage || entry.guidePage;
      shortcut.setAttribute('aria-label', name + ' · ' + label);
      row.append(shortcut);
    }
    const text = [name, entry.id, entry.description, subject.title, entry.kind || ''].map(normalize);
    return {row, type: isLab ? 'lab' : 'model', text};
  }

  for (const subject of window.YUZHENG_MODEL_SUBJECTS) {
    const rows = [
      ...subject.models.map(id => byId.get(id)).filter(Boolean).map(model => rowFor(model, subject, false)),
      ...labs.filter(lab => lab.subject === subject.id).map(lab => rowFor(lab, subject, true)),
    ];
    if (!rows.length) continue;
    const section = element('section', '', 'model-subject');
    section.id = 'subject-' + subject.id;
    const heading = element('h2', subject.title);
    heading.id = section.id + '-title';
    section.setAttribute('aria-labelledby', heading.id);
    const items = element('ul');
    items.append(...rows.map(item => item.row));
    section.append(heading, items);
    list.append(section);
    const anchor = element('a', subject.title);
    anchor.href = '#' + section.id;
    const count = element('span', String(rows.length), 'subject-count');
    anchor.append(count);
    const navItem = element('li');
    navItem.append(anchor);
    nav.append(navItem);
    groups.push({rows, section, navItem, count});
  }

  function filter() {
    const words = query.value.trim().split(/\s+/).map(normalize).filter(Boolean);
    let total = 0;
    for (const group of groups) {
      let matches = 0;
      for (const item of group.rows) {
        const visible = (!type.value || item.type === type.value)
          && words.every(word => item.text.some(field => field.includes(word)));
        item.row.hidden = !visible;
        if (visible) matches++;
      }
      group.navItem.hidden = group.section.hidden = matches === 0;
      group.count.textContent = String(matches);
      group.count.setAttribute('aria-label', matches + ' 项');
      total += matches;
    }
    nav.parentElement.hidden = total === 0;
    const filtered = words.length > 0 || Boolean(type.value);
    clear.hidden = !filtered;
    status.textContent = filtered ? (total ? '找到 ' + total + ' 项' : '没有找到匹配项。可更换关键词或清除筛选。') : '';
  }
  query.addEventListener('input', filter);
  type.addEventListener('change', filter);
  clear.addEventListener('click', () => {
    query.value = '';
    type.value = '';
    filter();
    query.focus();
  });
  window.addEventListener('pageshow', filter);
  document.getElementById('models-count').textContent = String(models.length);
  document.getElementById('labs-count').textContent = String(labs.length);
  filter();
})();
