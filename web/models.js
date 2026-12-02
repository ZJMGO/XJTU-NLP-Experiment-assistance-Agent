(() => {
  const models = (window.YUZHENG_MODELS || []).filter(model => model.ready);
  const list = document.getElementById('models-grid');
  const nav = document.getElementById('model-subjects');
  if (!list || !nav) return;

  const subjects = window.YUZHENG_MODEL_SUBJECTS;
  const byId = new Map(models.map(model => [model.id, model]));

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  for (const subject of subjects) {
    const entries = subject.models.map(id => byId.get(id)).filter(Boolean);
    for (const lab of window.YUZHENG_MODEL_LABS.filter(lab => lab.subject === subject.id)) {
      entries.push({id:lab.id, name:lab.title, explanationPage:lab.href, description:lab.description});
    }
    if (!entries.length) continue;
    const section = element('section');
    section.className = 'model-subject';
    section.id = 'subject-' + subject.id;
    const heading = element('h2', subject.title);
    heading.id = section.id + '-title';
    section.setAttribute('aria-labelledby', heading.id);
    section.append(heading);
    const items = element('ul');
    for (const model of entries) {
      const link = element('a');
      link.className = 'model-card';
      link.dataset.modelId = model.id;
      link.href = model.explanationPage || model.page;
      const arrow = element('span', '→');
      arrow.className = 'catalog-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      link.append(element('h3', model.name), element('p', model.description), arrow);
      const item = element('li');
      item.append(link);
      items.append(item);
    }
    section.append(items);
    list.append(section);
    const anchor = element('a', subject.title);
    anchor.href = '#' + section.id;
    const item = element('li');
    item.append(anchor);
    nav.append(item);
  }
  document.getElementById('models-count').textContent = String(models.length);
  document.getElementById('labs-count').textContent = String(window.YUZHENG_MODEL_LABS.length);
})();
