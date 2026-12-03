(() => {
  const $ = id => document.getElementById(id);
  const root = '/experiment-pages.html';
  const endpoint = '/api/experiment-pages';
  const params = new URLSearchParams(location.search);
  const scopes = {personal: '个人任务页', class: '班级任务页'};
  const registry = new Map(window.YUZHENG_MODELS.map(model => [model.id, model]));
  const courses = new Map();
  for (const id of ['ngram', 'bpe', 'word2vec', 'recurrent', 'transformer', 'bert', 'hmm', 'text-classifier', 'decoder', 'pcfg']) {
    const model = registry.get(id === 'recurrent' ? 'rnn' : id);
    const label = id === 'recurrent' ? 'RNN / LSTM / GRU' : model.name + (id === 'bert' ? '（预览）' : '');
    courses.set(id, {label, href: (model.coursePage || model.guidePage) + '#/guide'});
    $('page-course').add(new Option(label, id));
  }
  let selected = null;
  let editing = false;
  let busy = false;
  let stale = false;
  let initialValues = '';
  let canManageClass = false;

  function pageUrl(id, edit = false) {
    const query = new URLSearchParams({id});
    if (edit) query.set('edit', '1');
    return root + '?' + query;
  }

  function element(tag, value, className) {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  }

  function setHeading(title, detail) {
    $('page-heading').textContent = title;
    $('heading-detail').textContent = detail;
    document.title = title + ' · NLP WhyLab';
  }

  function setStatus(message) {
    $('status').textContent = message;
  }

  function showError(message, href, action) {
    $('error-text').textContent = message;
    $('error').hidden = false;
    $('error-action').hidden = !href;
    if (href) {
      $('error-action').href = href;
      $('error-action').textContent = action;
    }
  }

  async function request(payload) {
    const options = {cache: 'no-store', credentials: 'same-origin', headers: {Accept: 'application/json'}};
    if (payload) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }
    let response;
    try {
      response = await fetch(endpoint, options);
    } catch {
      throw new Error('连接失败，请检查网络后重试。');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || '请求失败，请重试。');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function renderList(pages) {
    setHeading('实验任务页', '在现有课程实验上布置任务，或给自己留一道练习。');
    $('index-link').setAttribute('aria-current', 'page');
    $('index-actions').hidden = false;
    const groups = $('page-groups');
    for (const scope of ['class', 'personal']) {
      const section = document.createElement('section');
      section.className = 'task-section';
      const heading = element('h2', scopes[scope]);
      const matching = pages.filter(page => page.scope === scope);
      section.append(heading);
      if (matching.length) {
        const list = document.createElement('ul');
        list.className = 'task-list';
        for (const page of matching) {
          const link = document.createElement('a');
          link.href = pageUrl(page.id);
          const name = document.createElement('span');
          name.append(element('span', page.title, 'task-title'), element('small', courses.get(page.course)?.label || '课程实验'));
          const arrow = element('span', '→', 'task-arrow');
          arrow.setAttribute('aria-hidden', 'true');
          link.append(name, arrow);
          const entry = document.createElement('li');
          entry.append(link);
          list.append(entry);
        }
        section.append(list);
      } else {
        section.append(element('p', scope === 'class' ? '教师发布的任务会出现在这里。' : '还没有个人任务页。', 'task-empty'));
      }
      groups.append(section);
    }
    groups.hidden = false;
  }

  function renderReader(page) {
    setHeading(page.title, scopes[page.scope]);
    const course = courses.get(page.course);
    $('task-body').textContent = page.body;
    $('course-heading').textContent = course?.label || '关联实验暂不可用';
    if (course) {
      const target = new URL(course.href, location.origin);
      target.searchParams.set('page', page.id);
      $('run-course').href = target.pathname + target.search + target.hash;
    } else {
      $('run-course').hidden = true;
    }
    if (page.scope === 'class') {
      $('copy-page').href = root + '?' + new URLSearchParams({new: '1', copy: page.id});
      $('copy-page').hidden = false;
    }
    $('edit-page').hidden = $('delete-page').hidden = !page.editable;
    $('edit-page').href = pageUrl(page.id, true);
    $('page-reader').hidden = false;
  }

  function formValues() {
    return {title: $('page-title').value, course: $('page-course').value, scope: $('page-scope').value, body: $('page-body').value};
  }

  function scopeHelp() {
    $('scope-help').textContent = $('page-scope').value === 'class'
      ? '所有已登录的课程账号都可阅读，教师可编辑。' : '个人页只对当前账号可见。';
  }

  function renderForm(page, source = null) {
    editing = true;
    setHeading(page ? '编辑任务页' : '新建任务页', '选择要运行的实验，再写下这次的具体任务。');
    const initialPage = page || source;
    if (source) setHeading('复制为个人任务页', '保存后，这份练习会出现在你的个人任务页中。');
    $('page-title').value = initialPage?.title || '';
    $('page-body').value = initialPage?.body || '';
    const course = initialPage?.course || params.get('course');
    $('page-course').value = courses.has(course) ? course : 'ngram';
    if (canManageClass && !source) $('page-scope').add(new Option('全班可见', 'class'));
    $('page-scope').value = page?.scope || (!source && canManageClass && params.get('scope') === 'class' ? 'class' : 'personal');
    $('page-scope').disabled = Boolean(page || source) || !canManageClass;
    if (initialPage) $('cancel-edit').href = pageUrl(initialPage.id);
    scopeHelp();
    initialValues = JSON.stringify(formValues());
    $('page-form').hidden = false;
  }

  function leave(url) {
    editing = false;
    location.replace(url);
  }

  function setBusy(value) {
    busy = value;
    $('fields').disabled = value;
    $('save-page').disabled = value || stale;
    $('save-copy').disabled = value;
    $('delete-page').disabled = value;
    $('save-page').textContent = value ? '正在保存…' : '保存任务页';
  }

  function signInLink() {
    return '/login.html?' + new URLSearchParams({next: location.pathname + location.search});
  }

  async function save(copy = false) {
    if (busy || (stale && !copy) || !$('page-form').reportValidity()) return;
    const values = formValues();
    values.title = values.title.trim();
    values.body = values.body.trim();
    if (!values.title || !values.body) {
      $('form-error').textContent = '请填写任务标题和任务说明。';
      $('form-error').hidden = false;
      $(values.title ? 'page-body' : 'page-title').focus();
      return;
    }
    if (Array.from(values.title).length > 80 || Array.from(values.body).length > 4000) {
      $('form-error').textContent = '任务标题最多 80 个字符，说明最多 4,000 个字符。';
      $('form-error').hidden = false;
      $(Array.from(values.title).length > 80 ? 'page-title' : 'page-body').focus();
      return;
    }
    if (copy) values.scope = 'personal';
    const update = selected && !copy;
    const payload = update
      ? {...values, action: 'update', id: selected.id, version: selected.version}
      : {...values, action: 'create'};
    setBusy(true);
    $('form-error').hidden = true;
    try {
      const data = await request(payload);
      leave(pageUrl(data.page.id));
    } catch (error) {
      if (update && [403, 404, 409].includes(error.status)) {
        stale = true;
        $('conflict-actions').hidden = false;
        $('latest-page').hidden = error.status !== 409;
        $('latest-page').href = pageUrl(selected.id);
        $('form-error').textContent = error.status === 409
          ? '这页刚被更新。你的输入仍保留，可查看最新版本或另存个人副本。'
          : '原页面已删除或编辑权限已改变。你可以把当前内容另存为个人任务页。';
      } else if (error.status === 401) {
        $('form-error').replaceChildren('登录已过期。');
        const login = element('a', '在新标签页登录后回到这里重试', 'task-text-link');
        login.href = signInLink();
        login.target = '_blank';
        login.rel = 'noopener';
        $('form-error').append(login);
      } else {
        $('form-error').textContent = error.message;
      }
      $('form-error').hidden = false;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || !selected?.editable) return;
    const impact = selected.scope === 'class' ? '所有课程账号将无法再查看这个班级任务页。' : '';
    if (!window.confirm('删除“' + selected.title + '”？' + impact + '已保存的课程实验记录会保留。')) return;
    setBusy(true);
    $('error').hidden = true;
    try {
      await request({action: 'delete', id: selected.id, version: selected.version});
      leave(root);
    } catch (error) {
      if (error.status === 409) {
        showError('页面已被更新，请查看最新内容后再决定是否删除。', pageUrl(selected.id), '读取最新内容');
      } else if ([403, 404].includes(error.status)) {
        showError('页面已删除或权限已改变。', root, '返回任务列表');
      } else if (error.status === 401) {
        showError('登录已过期。', signInLink(), '重新登录');
      } else {
        showError(error.message);
      }
    } finally {
      setBusy(false);
    }
  }

  window.addEventListener('beforeunload', event => {
    if (editing && JSON.stringify(formValues()) !== initialValues) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  $('page-scope').addEventListener('change', scopeHelp);
  $('page-form').addEventListener('submit', event => { event.preventDefault(); save(); });
  $('save-copy').addEventListener('click', () => save(true));
  $('delete-page').addEventListener('click', remove);

  async function start() {
    try {
      const data = await request();
      if (!Array.isArray(data.pages)) throw new Error('未能读取任务列表。');
      canManageClass = data.can_manage_class === true;
      const id = params.get('id');
      setStatus('');
      if (id !== null) {
        selected = data.pages.find(page => page.id === id);
        if (!selected) {
          setHeading('无法打开任务页', '');
          showError('该任务页已删除，或仅对其他账号可见。', root, '返回任务列表');
        } else if (params.get('edit') === '1' && selected.editable) {
          renderForm(selected);
        } else {
          renderReader(selected);
        }
      } else if (params.get('new') === '1') {
        const copyId = params.get('copy');
        const source = data.pages.find(page => page.id === copyId && page.scope === 'class');
        if (copyId && !source) {
          setHeading('无法复制任务页', '');
          showError('未找到可复制的班级任务，可能已被删除。', root, '返回任务列表');
        } else {
          renderForm(null, source);
        }
      } else {
        renderList(data.pages);
      }
    } catch (error) {
      setStatus('');
      if (error.status === 401) showError('请登录后查看任务页。', signInLink(), '登录');
      else showError(error.message, location.href, '重新读取');
    }
  }

  window.addEventListener('pageshow', event => {
    if (event.persisted && !editing) location.reload();
  });
  start();
})();
