/* On-demand conversations use the current teaching view and stay on this page. */
(() => {
  if (document.getElementById('page-mentor-dialog')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'page-mentor-dialog';
  dialog.className = 'page-mentor-dialog';
  dialog.setAttribute('aria-labelledby', 'page-mentor-heading');
  dialog.innerHTML = [
    '<div class="page-mentor-content">',
    '<div class="page-mentor-head"><div><h2 id="page-mentor-heading">WhyLab 导师</h2>',
    '<p id="page-mentor-page"></p></div><button type="button" class="page-mentor-close" aria-label="关闭导师" autofocus>×</button></div>',
    '<div class="page-mentor-body"><details class="page-mentor-evidence"><summary>本页观察依据</summary><p></p></details>',
    '<div class="page-mentor-start"><p>想从哪里开始？</p>',
    '<div class="page-mentor-prompts"><button type="button">我应该先观察什么？</button>',
    '<button type="button">如何判断我的解释有没有依据？</button></div></div>',
    '<div class="page-mentor-messages" role="log" aria-label="导师对话" aria-live="polite" aria-relevant="additions"></div></div>',
    '<form class="page-mentor-form"><label for="page-mentor-question">你的问题</label>',
    '<textarea id="page-mentor-question" rows="2" maxlength="1000" placeholder="可以问本页的概念、操作或实验结果"></textarea>',
    '<p class="page-mentor-error" role="alert" hidden></p>',
    '<div class="page-mentor-actions"><span class="page-mentor-status" role="status"></span>',
    '<button type="button" class="page-mentor-settings">AI 设置</button>',
    '<button type="submit" class="page-mentor-send" disabled>发送</button></div></form></div>',
  ].join('');
  document.body.append(dialog);

  const find = selector => dialog.querySelector(selector);
  const question = find('textarea');
  const form = find('form');
  const send = find('.page-mentor-send');
  const status = find('.page-mentor-status');
  const settings = find('.page-mentor-settings');
  const error = find('.page-mentor-error');
  const messages = find('.page-mentor-messages');
  const scrollArea = find('.page-mentor-body');
  const evidence = find('.page-mentor-evidence');
  const prompts = [...dialog.querySelectorAll('.page-mentor-prompts button')];
  const pagePrompts = {
    '/admin.html': ['怎样找到需要跟进的学生？', '怎样查看一个学生最近提交的实验？'],
    '/experiment-pages.html': ['怎样新建任务并关联课程实验？', '怎样修改我的任务说明？'],
    '/models.html': ['我想了解词向量，可以从哪个模型开始？', '怎样从原理讲解进入对应实验？'],
    '/experiments.html': ['第一次做课程实验，可以从哪里开始？', '选定实验后，怎样找到对应的操作步骤？'],
    '/portfolio.html': ['怎样查看我已经完成的实验？', '怎样找到之前保存的实验报告？'],
  };
  const history = [];
  let provider = null;
  let pending = false;
  let failedQuestion = '';
  let opener;
  let statusVersion = 0;

  function updateContext() {
    const context = window.WhyLabMentorContext.read();
    find('#page-mentor-page').textContent = context.title;
    evidence.querySelector('p').textContent = context.evidence || '当前页还没有可引用的实验读数。';
    return context;
  }

  function unavailable() {
    return provider && (!provider.configured || (provider.source !== 'byok' && provider.remaining === 0));
  }
  function refresh() {
    send.disabled = pending || unavailable() || !question.value.trim();
    send.textContent = pending ? '发送中…' : failedQuestion && question.value.trim() === failedQuestion ? '重试' : '发送';
    question.readOnly = pending;
    for (const prompt of prompts) prompt.disabled = pending;
    settings.hidden = !document.querySelector('.agent-settings-trigger');
    status.className = !pending && unavailable() ? 'page-mentor-status needs-attention' : 'page-mentor-status';
    if (pending) status.textContent = '导师正在回复…';
    else if (!provider) status.textContent = '';
    else if (!provider.configured) status.textContent = '未接入模型，可在 AI 设置中连接';
    else if (provider.source === 'byok') status.textContent = '个人模型已接入';
    else if (provider.remaining === 0) status.textContent = '课程服务今日次数已用完';
    else status.textContent = Number.isInteger(provider.remaining) ? '课程服务 · 今日剩余 ' + provider.remaining + ' 次' : '课程服务已接入';
  }
  function applyStatus(data) {
    const wasUnavailable = unavailable();
    provider = data;
    if (unavailable() && !wasUnavailable) {
      evidence.open = true;
      scrollArea.scrollTop = 0;
    }
    refresh();
  }
  async function loadStatus() {
    const version = ++statusVersion;
    try {
      const response = await fetch('/api/agent/status', {headers: {Accept: 'application/json'}});
      if (!response.ok) return;
      const data = await response.json();
      if (version === statusVersion) applyStatus(data);
    } catch (_) { /* Sending a question will surface connection failures. */ }
  }
  window.addEventListener('yuzheng-agent-status', event => {
    statusVersion++;
    applyStatus(event.detail);
  });

  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('[data-open-page-mentor]');
    if (!trigger || dialog.open) return;
    opener = trigger;
    const suggestions = pagePrompts[location.pathname];
    if (suggestions) prompts.forEach((prompt, index) => { prompt.textContent = suggestions[index]; });
    updateContext();
    dialog.showModal();
    refresh();
    loadStatus();
  });
  find('.page-mentor-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => opener?.focus({preventScroll: true}));
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  settings.addEventListener('click', () => {
    const setup = document.querySelector('.agent-settings-trigger');
    if (!setup) return;
    setup.click();
    document.querySelector('#agent-settings-dialog')?.addEventListener('close', () => {
      settings.focus();
      loadStatus();
    }, {once: true});
  });
  for (const prompt of prompts) {
    prompt.addEventListener('click', () => {
      question.value = prompt.textContent;
      question.focus();
      refresh();
    });
  }
  question.addEventListener('input', refresh);
  question.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault();
      if (!send.disabled) form.requestSubmit();
    }
  });

  function addMessage(label, text) {
    const item = document.createElement('div');
    item.className = 'page-mentor-message';
    const who = document.createElement('strong');
    who.textContent = label;
    const body = document.createElement('p');
    body.textContent = text;
    item.append(who, body);
    messages.append(item);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = question.value.trim();
    if (!message || send.disabled || pending) return;
    pending = true;
    failedQuestion = '';
    error.hidden = true;
    refresh();
    try {
      const context = updateContext();
      const response = await fetch('/api/page-mentor', {
        method: 'POST', headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify({...context, message, history}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 429 || response.status === 503) loadStatus();
        throw new Error(result.error || '服务暂时不可用，请重试。');
      }
      if (typeof result.reply !== 'string' || !result.reply.trim()) throw new Error('没有收到回复，请重试。');
      history.push({role: 'user', content: message}, {role: 'assistant', content: Array.from(result.reply).slice(0, 1500).join('')});
      if (history.length > 6) history.splice(0, 2);
      find('.page-mentor-start').hidden = true;
      addMessage('你', message);
      addMessage('WhyLab 导师', result.reply);
      question.value = '';
      scrollArea.scrollTop = scrollArea.scrollHeight;
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
      loadStatus();
    } catch (failure) {
      failedQuestion = message;
      error.textContent = failure instanceof TypeError ? '连接失败，请检查网络后重试。' : failure.message || '发送失败，请重试。';
      error.hidden = false;
    } finally {
      pending = false;
      refresh();
    }
  });
})();
