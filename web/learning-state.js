/* Account-scoped text drafts and request feedback shared by learning pages. */
(() => {
  const prefix = 'nlp-learning:';
  let userId = null;
  const nativeFetch = window.fetch.bind(window);
  const bindings = new WeakMap();
  const stages = new Map();
  const legacy = key => key === 'yuzheng-embedding-reflections' || key.startsWith('yuzheng-guided-report:');
  function removeWhere(predicate) {
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key && predicate(key)) localStorage.removeItem(key); } } catch { /* Storage may be disabled. */ }
  }
  removeWhere(legacy);
  async function timedFetch(url, options = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timeout = setTimeout(abort, options.timeoutMs || 120000);
    const {timeoutMs, ...requestOptions} = options;
    if (options.signal?.aborted) abort();
    options.signal?.addEventListener('abort', abort, {once: true});
    try {
      const response = await nativeFetch(url, {...requestOptions, signal: controller.signal});
      if (response.ok && requestOptions.method === 'POST') {
        try { if (JSON.parse(requestOptions.body).action === 'reset') clearCourse(String(url).split('/').at(-1)); } catch { /* Other request bodies do not contain lesson actions. */ }
      }
      if (String(url).startsWith('/api/lesson/') && typeof response.clone === 'function') {
        const data = await response.clone().json().catch(() => null);
        showWarning(data);
      }
      return response;
    }
    catch (error) {
      if (controller.signal.aborted) throw new Error('请求超时或已取消。已提交的操作可能仍在完成，请先重新读取进度，再决定是否重试。');
      throw new Error(error.message || '连接失败，请检查网络后重试。');
    } finally { clearTimeout(timeout); options.signal?.removeEventListener('abort', abort); }
  }
  const ready = timedFetch('/api/auth/me', {timeoutMs: 15000}).then(async response => {
    if (!response.ok) return {status: response.status};
    const result = await response.json();
    userId = result.user?.id ? String(result.user.id) : null;
    return result;
  }).catch(() => null);
  const keyFor = scope => userId ? `${prefix}${encodeURIComponent(userId)}:${scope}` : null;
  const storage = scope => ({
    get(fallback = null) { try { const key = keyFor(scope); return key ? JSON.parse(localStorage.getItem(key) || 'null') ?? fallback : fallback; } catch { return fallback; } },
    set(value) { try { const key = keyFor(scope); if (!key) return false; localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
    clear() { try { const key = keyFor(scope); if (key) localStorage.removeItem(key); } catch { /* Storage may be disabled. */ } },
  });
  function clearCourse(scope) {
    const key = keyFor(`draft:${scope}:`);
    if (key) removeWhere(item => item.startsWith(key));
    stages.delete(scope);
  }
  function showWarning(data) {
    if (typeof data?.storage_warning !== 'string' || !data.storage_warning) return;
    const display = () => {
      const main = document.querySelector('main');
      if (!main) return;
      let note = document.getElementById('learning-storage-warning');
      if (!note) { note = document.createElement('p'); note.id = 'learning-storage-warning'; note.className = 'learning-status'; note.setAttribute('role', 'alert'); main.before(note); }
      note.textContent = data.storage_warning;
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', display, {once:true});
    else display();
  }
  function fields(root) {
    // Numeric evidence and selections are deliberately re-read from the current trace.
    return [...root.querySelectorAll('textarea, input:not([type]), input[type="text"], input[type="search"]')]
      .filter(input => (input.name || input.id) && !input.disabled && !input.closest('[data-no-draft]'));
  }
  function bindDrafts(scope, root, stage, task = '') {
    if (!root) return;
    const draftKey = `draft:${scope}:${stage}:${task}`;
    const previous = stages.get(scope);
    if (previous && previous.key !== draftKey) {
      if (stage < previous.stage) clearCourse(scope);
      else storage(previous.key).clear();
    }
    stages.set(scope, {stage, key: draftKey});
    const binding = {scope, stage, dirty: false};
    bindings.set(root, binding);
    const show = message => {
      let note = root.querySelector('[data-learning-draft-status]');
      if (!note) { note = document.createElement('p'); note.dataset.learningDraftStatus = ''; note.className = 'learning-status'; note.setAttribute('role', 'status'); root.append(note); }
      note.textContent = message;
    };
    const save = () => {
      if (bindings.get(root) !== binding) return;
      binding.dirty = true;
      const values = Object.fromEntries(fields(root).map(input => [input.name || input.id, input.value]));
      const saved = storage(draftKey).set(values);
      show(saved ? '文字草稿已保存在本机，仅当前账号可见；仍需提交才能保存实验进度。' : '文字暂未保存到本机，请提交当前步骤或自行复制保留。');
    };
    // Each render can reuse a container; remove old listeners before rebinding.
    if (root.learningDraftSave) { root.removeEventListener('input', root.learningDraftSave); root.removeEventListener('change', root.learningDraftSave); }
    root.learningDraftSave = save;
    root.addEventListener('input', save);
    root.addEventListener('change', save);
    ready.then(() => {
      if (bindings.get(root) !== binding || !root.isConnected) return;
      if (binding.dirty) { save(); return; }
      const values = storage(draftKey).get({});
      let restored = false;
      for (const input of fields(root)) {
        const value = values[input.name || input.id];
        if (typeof value === 'string') { input.value = value.slice(0, input.maxLength > 0 ? input.maxLength : 12000); restored = true; }
      }
      if (restored) show('已恢复当前账号的文字草稿；数值证据请依据本次运行重新核对。');
    });
  }
  async function requestJSON(url, data) {
    const response = await timedFetch(url, data === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
    const value = await response.json().catch(() => { throw new Error('服务返回内容无法读取，请重新读取进度后重试。'); });
    if (!response.ok) throw new Error(value.error || '请求未完成，请稍后重试。');
    showWarning(value);
    return value;
  }
  function busy(root, value, status) {
    if (!root) return;
    root.setAttribute('aria-busy', String(value));
    if (!status) {
      status = root.querySelector('[data-learning-request-status]');
      if (value && !status) { status = document.createElement('p'); status.className = 'learning-status'; status.dataset.learningRequestStatus = ''; status.setAttribute('role', 'status'); root.append(status); }
      if (status && !value) status.textContent = '';
    }
    root.querySelectorAll('button, input, textarea, select').forEach(control => {
      if (value) { if (!('learningWasDisabled' in control.dataset)) control.dataset.learningWasDisabled = String(control.disabled); control.disabled = true; }
      else if ('learningWasDisabled' in control.dataset) { control.disabled = control.dataset.learningWasDisabled === 'true'; delete control.dataset.learningWasDisabled; }
    });
    if (status && value) status.textContent = '正在提交并核对本次实验，请稍候…';
  }
  function coursePath(details, steps) {
    const compact = window.matchMedia('(max-width: 900px)');
    const fit = () => { details.open = !compact.matches; };
    fit();
    compact.addEventListener('change', fit);
    const list = details.querySelector('ol');
    const caption = details.querySelector('.lesson-path-current');
    return stage => {
      caption.textContent = stage === steps.length ? '已完成' : `第 ${stage + 1} 步 · ${steps[stage]}`;
      list.replaceChildren(...steps.map((title, index) => {
        const row = document.createElement('li');
        row.textContent = `${String(index + 1).padStart(2, '0')} · ${title}`;
        if (index < stage) row.className = 'done';
        if (index === stage) {
          row.className = 'active';
          row.setAttribute('aria-current', 'step');
        }
        return row;
      }));
    };
  }
  function focusHeading(root) { const heading = root?.querySelector('h2, h3'); if (heading) { heading.tabIndex = -1; heading.focus({preventScroll: true}); } }
  function loadError(root, error, retry) {
    if (!root) return;
    const message = document.createElement('p'); message.setAttribute('role', 'alert'); message.textContent = error.message;
    const button = document.createElement('button'); button.type = 'button'; button.textContent = '重新读取进度'; button.addEventListener('click', () => {button.disabled = true; retry();});
    root.replaceChildren(message, button);
  }
  function requestError(root, error, reload) {
    if (!root) return;
    const message = document.createElement('span'); message.textContent = error.message;
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '重新读取进度';
    retry.addEventListener('click', () => {retry.disabled = true; reload();});
    root.replaceChildren(message, document.createTextNode(' '), retry);
  }
  function clearLocalAccount() {
    const accountPrefix = keyFor('');
    removeWhere(key => legacy(key) || Boolean(accountPrefix && key.startsWith(accountPrefix)));
  }
  window.NLPLearning = {ready, storage, bindDrafts, clearCourse, clearLocalAccount, fetch: timedFetch, requestJSON, showWarning, busy, coursePath, focusHeading, loadError, requestError};
})();
