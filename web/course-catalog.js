(() => {
  const $ = id => document.getElementById(id);
  const panel = $('catalog-settings');
  const opener = document.querySelector('a[href="#catalog-settings"]');
  const endpoint = '/api/course-catalog';
  const entries = new Map();
  for (const card of document.querySelectorAll('a[data-course], a[data-preview-course]')) {
    const id = card.dataset.course || card.dataset.previewCourse;
    const heading = card.querySelector('h2');
    const description = card.querySelector('.course-copy > p');
    const name = card.querySelector('.course-meta span').textContent;
    const option = new Option(name, id);
    entries.set(id, {card, heading, description, name, option, title: heading.textContent, body: description.textContent});
    $('settings-course').add(option);
  }

  let settings = null;
  let selected = null;
  let scope = 'personal';
  let baseline = '';
  let saving = false;
  let stale = false;
  function values() {
    return {title: $('settings-title').value, body: $('settings-body').value, hidden: $('settings-hidden').checked};
  }
  function dirty() {
    return settings && baseline && JSON.stringify(values()) !== baseline;
  }
  function discard() {
    return !dirty() || window.confirm('放弃这次尚未保存的目录修改？');
  }
  function openPanel(focus) {
    panel.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    if (focus) $('settings-heading').focus();
  }
  function closePanel() {
    panel.hidden = true;
    opener.setAttribute('aria-expanded', 'false');
  }
  opener.setAttribute('aria-controls', 'catalog-settings');
  opener.setAttribute('aria-expanded', 'false');
  opener.addEventListener('click', () => openPanel(true));
  window.addEventListener('hashchange', () => {
    if (location.hash === '#catalog-settings') openPanel(true);
    else closePanel();
  });
  $('settings-close').addEventListener('click', () => {
    history.replaceState(null, '', location.pathname + location.search);
    closePanel();
    opener.focus();
  });
  if (location.hash === '#catalog-settings') openPanel(true);

  function fillEditor() {
    selected = $('settings-course').value;
    scope = $('settings-scope').value;
    const entry = entries.get(selected);
    const shared = settings.class_settings[selected] || {};
    const layer = settings[scope + '_settings'][selected] || {};
    const personal = scope === 'personal';
    $('settings-title').placeholder = (personal && shared.title) || entry.title;
    $('settings-body').placeholder = (personal && shared.body) || entry.body;
    $('settings-title').value = layer.title || '';
    $('settings-body').value = layer.body || '';
    $('settings-hidden').checked = !!layer.hidden;
    $('settings-scope-note').textContent = personal ? '此处的更改仅用于你的目录。' : '班级目录供本站所有登录账号使用。';
    $('settings-inheritance').textContent = personal && shared.hidden
      ? '教师已从班级目录移除此课程。班级恢复后，你可以在个人目录中显示它。'
      : '标题或说明留空时，沿用' + (personal ? '班级目录或课程原有的内容。' : '课程原有的内容。');
    baseline = JSON.stringify(values());
    stale = false;
    $('settings-save').disabled = false;
    $('settings-reset').disabled = false;
    $('settings-status').textContent = '';
    $('settings-retry').hidden = true;
  }
  for (const control of [$('settings-course'), $('settings-scope')]) {
    control.addEventListener('change', () => {
      if (discard()) fillEditor();
      else {
        $('settings-course').value = selected;
        $('settings-scope').value = scope;
      }
    });
  }

  async function request(payload) {
    const response = await fetch(endpoint, payload ? {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload),
    } : {cache: 'no-store'});
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || '目录设置暂时无法读取。');
      error.status = response.status;
      throw error;
    }
    return data;
  }
  async function load() {
    try {
      settings = await request();
      if (settings.can_manage_class) $('settings-scope').add(new Option('班级目录', 'class'));
      const hiddenIds = [];
      for (const [id, entry] of entries) {
        const shared = settings.class_settings[id] || {};
        const mine = settings.personal_settings[id] || {};
        entry.heading.textContent = mine.title || shared.title || entry.title;
        entry.description.textContent = mine.body || shared.body || entry.body;
        entry.card.hidden = !!(shared.hidden || mine.hidden);
        if (entry.card.hidden) {
          hiddenIds.push(id);
          entry.option.textContent = entry.name + '（已移除）';
        }
      }
      $('settings-fields').disabled = false;
      fillEditor();
      return hiddenIds;
    } catch {
      settings = null;
      $('settings-fields').disabled = true;
      $('settings-status').textContent = '暂时无法读取目录设置。请检查登录状态或稍后重试。';
      $('settings-retry').hidden = false;
      return [];
    }
  }
  async function save(reset) {
    if (saving || stale || !settings) return;
    const changes = reset ? {title: '', body: '', hidden: false} : values();
    if (Array.from(changes.title.trim()).length > 80 || Array.from(changes.body.trim()).length > 4000) {
      $('settings-status').textContent = '标题最多 80 个字符，目录说明最多 4000 个字符。';
      return;
    }
    const version = settings[scope + '_settings'][selected]?.version || 0;
    if (reset && !window.confirm('恢复这门课在' + (scope === 'class' ? '班级' : '个人') + '目录中的默认设置？')) return;
    saving = true;
    $('settings-fields').disabled = true;
    $('settings-status').textContent = '正在保存…';
    try {
      await request({...changes, course: selected, scope, version});
      baseline = '';
      history.replaceState(null, '', location.pathname + location.search);
      location.reload();
    } catch (error) {
      $('settings-fields').disabled = false;
      stale = error.status === 409;
      $('settings-save').disabled = $('settings-reset').disabled = stale;
      $('settings-status').textContent = stale ? '此设置刚被更新。你的输入已保留，可复制后重新读取最新设置。'
        : error.status ? error.message : '连接失败。你的输入已保留，请重试。';
      $('settings-retry').hidden = !stale;
    } finally {
      saving = false;
    }
  }
  $('settings-form').addEventListener('submit', event => { event.preventDefault(); save(false); });
  $('settings-reset').addEventListener('click', () => save(true));
  $('settings-retry').addEventListener('click', () => {
    if (discard()) location.reload();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && !dirty()) location.reload();
  });
  window.WHYLAB_COURSE_CATALOG = {ready: load()};
})();
