(() => {
  const $ = id => document.getElementById(id);
  const stageNames = ['检查环境', '提出预测', '运行对照', '读取证据', '解释结果', '换例复验', '归档'];
  const state = { environment: null, lesson: null, viewStage: 0, busy: false, traceReady: false, previewReport: null };
  const agentState = { configured: false, sessionId: null, current: null, lesson: 'recurrence', requestId: 0, busy: false };
  const setText = (id, value) => { const node = $(id); if (node) node.textContent = value ?? ''; };
  const setStatus = (message, error = false) => {
    const node = $('rnn-lab-status');
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('error', error);
  };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const percent = value => `${(Number(value || 0) * 100).toFixed(1)}%`;

  function setAgentStatus(message, offline = false) {
    const node = $('rnn-lab-agent-status');
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('offline', offline);
  }

  function renderAgentMessage(role, content) {
    const thread = $('rnn-lab-agent-thread');
    if (!thread) return;
    const item = document.createElement('div');
    item.className = `rnn-lab-agent-message ${role}`;
    const caption = document.createElement('small');
    caption.textContent = role === 'user' ? '你' : 'NLP WhyLab Agent';
    const body = document.createElement('p');
    body.textContent = String(content || '');
    item.append(caption, body);
    thread.appendChild(item);
    thread.scrollTop = thread.scrollHeight;
  }

  function resetAgentSession(message = '已切换实验上下文。请重新选择时间步，再提交问题。') {
    agentState.sessionId = null;
    agentState.requestId += 1;
    agentState.current = null;
    const thread = $('rnn-lab-agent-thread');
    if (thread) {
      thread.replaceChildren();
      renderAgentMessage('assistant', message);
    }
    const question = $('rnn-lab-agent-question');
    if (question) question.value = '';
    const context = $('rnn-lab-agent-context');
    if (context) context.textContent = '尚未选择时间步';
    const note = $('rnn-lab-agent-context-note');
    if (note) note.textContent = '进入“可视化取证”并选择一个有效词元后，问题会自动带上对应的真实轨迹。';
    updateAgentControls();
  }

  function updateAgentControls() {
    const question = $('rnn-lab-agent-question');
    const send = $('rnn-lab-agent-send');
    const ready = Boolean(agentState.configured && agentState.current && !agentState.busy);
    if (question) question.disabled = !agentState.configured || !agentState.current || agentState.busy;
    if (send) send.disabled = !ready;
  }

  async function loadAgentStatus() {
    try {
      const result = await request('/api/agent/status');
      agentState.configured = Boolean(result.configured);
      if (agentState.configured) setAgentStatus(`已连接 · ${result.model || '模型服务'}`);
      else setAgentStatus('未接入模型 · 可继续本地取证', true);
    } catch (error) {
      agentState.configured = false;
      setAgentStatus('状态检查失败 · 可继续本地取证', true);
    }
    updateAgentControls();
  }

  async function sendAgent(message) {
    const text = String(message || '').trim();
    const current = agentState.current;
    if (!text || !current || !agentState.configured || agentState.busy) return;
    const requestId = ++agentState.requestId;
    agentState.busy = true;
    updateAgentControls();
    renderAgentMessage('user', text);
    const question = $('rnn-lab-agent-question');
    if (question) question.value = '';
    setAgentStatus('正在读取当前 RNN 证据…');
    try {
      const result = await request('/api/rnn/agent', {
        message: text, text: current.text, query_index: current.query_index,
        lesson: agentState.lesson, session_id: agentState.sessionId,
      });
      if (requestId !== agentState.requestId) return;
      agentState.sessionId = result.session_id || null;
      renderAgentMessage('assistant', result.reply || '模型没有返回可展示的回答。');
      setAgentStatus(`已连接 · ${result.evidence?.length ? '证据已更新' : '等待下一问'}`);
    } catch (error) {
      if (requestId !== agentState.requestId) return;
      renderAgentMessage('assistant', error.message || '本次未取得模型回答，请稍后重试。');
      if (/版本|重新运行|重新载入/.test(error.message || '')) agentState.sessionId = null;
      setAgentStatus('本次问答未完成 · 可检查后重试', true);
    } finally {
      if (requestId === agentState.requestId) {
        agentState.busy = false;
        updateAgentControls();
      }
    }
  }

  async function request(path, payload) {
    const response = await fetch(path, payload ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    } : {});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `请求失败（${response.status}）`);
    return result;
  }

  function setBusy(value) {
    state.busy = value;
    document.querySelectorAll('.rnn-lab-stage button').forEach(button => {
      if (value) {
        button.dataset.wasDisabled = String(button.disabled);
        button.disabled = true;
      } else {
        button.disabled = button.dataset.wasDisabled === 'true';
        delete button.dataset.wasDisabled;
      }
    });
  }

  async function act(action, values = {}) {
    setBusy(true);
    try {
      const result = await request('/api/rnn/lesson', { action, ...values });
      state.lesson = result.lesson || result;
      return result;
    } finally {
      setBusy(false);
    }
  }

  function environmentItems(environment) {
    const items = [
      ['Python', environment.python?.version || '未检测', environment.python?.ready, '运行实验的平台服务端'],
      ['PyTorch', environment.torch?.version || '未检测', environment.torch?.ready, '用于本次推理与训练'],
      ['教学语料', environment.dataset?.name || 'CCSD 中文口语情感数据集', environment.dataset?.ready, environment.dataset?.rows ? `${environment.dataset.rows} 条数据` : environment.dataset?.path],
      ['初始权重', environment.checkpoint?.path || 'RNN 模型权重', environment.checkpoint?.ready, '可在 CPU 上加载'],
      ['推理探测', environment.inference_ready ? `训练版本 ${environment.current_run ?? 0}` : '暂不可运行', environment.inference_ready, environment.inference_error || '服务端真实前向探测'],
    ];
    $('rnn-lab-environment').innerHTML = items.map(([name, value, ready, detail]) =>
      `<div class="rnn-environment-item ${ready ? '' : 'missing'}"><span class="rnn-environment-mark" aria-hidden="true">${ready ? '✓' : '!'}</span><strong>${escapeHtml(name)} · ${ready ? '就绪' : '待处理'}</strong><span>${escapeHtml(value)} · ${escapeHtml(detail || '')}</span></div>`).join('');
    const setup = $('rnn-lab-setup');
    if (environment.inference_ready) {
      setup.hidden = true;
      $('rnn-lab-prepare').disabled = false;
      setText('rnn-lab-prepare-note', '环境检查通过。');
    } else {
      setup.hidden = false;
      setup.replaceChildren();
      const intro = document.createElement('div');
      intro.textContent = '当前运行实验的平台缺少必要材料。请由课程维护者在服务端项目目录执行：';
      setup.append(intro);
      const code = document.createElement('code');
      code.textContent = environment.install_command || '检查数据文件与 artifacts/chinese_rnn.pt 权重。';
      setup.append(code);
      $('rnn-lab-prepare').disabled = true;
      setText('rnn-lab-prepare-note', '材料准备完成后刷新本页。');
    }
  }

  function predictionLabel(run) {
    return run?.label || '未运行';
  }

  function renderRunCard(title, run) {
    if (!run) return '';
    const probabilities = Array.isArray(run.probabilities) ? run.probabilities : Object.values(run.probabilities || {});
    const labels = run.labels || ['正向', '中性', '负向'];
    return `<article class="rnn-lab-run-card"><header><span>${escapeHtml(title)}</span><span>版本 ${escapeHtml(run.run?.id ?? run.model_run ?? '—')}</span></header><h3>${escapeHtml(predictionLabel(run))}</h3><p>${escapeHtml(run.text || '')}</p><div class="rnn-lab-bars">${probabilities.map((value, index) => `<div class="rnn-lab-bar"><span>${escapeHtml(labels[index] || `类别 ${index + 1}`)}</span><span class="rnn-lab-bar-track"><i style="width:${Math.max(0, Math.min(100, Number(value) * 100))}%"></i></span><b>${percent(value)}</b></div>`).join('')}</div><p>${escapeHtml(run.length ?? run.tokens?.length ?? '—')} 个有效词元 · 未知 ${escapeHtml(run.unknown_tokens ?? 0)} · ${run.truncated ? '输入已截断' : '未截断'}</p></article>`;
  }

  function renderRecord(lesson) {
    const record = lesson.record;
    if (!record) return;
    $('rnn-lab-runs').innerHTML = renderRunCard('文本 A · 服务在前', record.run_a) + renderRunCard('文本 B · 菜品在前', record.run_b);
    const delta = record.comparison?.probability_delta_b_minus_a || [];
    $('rnn-lab-delta').textContent = `B − A 概率变化：${delta.map((value, index) => `${['正向', '中性', '负向'][index] || `类别 ${index + 1}`} ${value > 0 ? '+' : ''}${(value * 100).toFixed(1)} 个百分点`).join(' · ')}。${record.comparison?.prediction_changed ? '类别判断发生变化。' : '类别判断未变。'}`;
    setText('rnn-lab-run-version', `固定权重版本 ${record.conditions?.run ?? '—'} · 同一版本重算`);
  }

  function renderEvidenceSummary(lesson) {
    const record = lesson.record;
    const evidence = lesson.evidence;
    if (!record) return;
    $('rnn-lab-reflection-evidence').innerHTML = [
      `<div><b>A/B 类别：</b>${escapeHtml(record.run_a?.label)} / ${escapeHtml(record.run_b?.label)}</div>`,
      `<div><b>选中证据：</b>文本 A 的第 ${Number(evidence?.query_index ?? 0) + 1} 个时间步「${escapeHtml(evidence?.token || '—')}」，权重版本 ${escapeHtml(evidence?.run_id ?? record.conditions?.run)}</div>`,
      `<div><b>A 概率：</b>${(record.run_a?.probabilities || []).map((value, index) => `${['正向', '中性', '负向'][index]} ${percent(value)}`).join(' · ')}</div>`,
      `<div><b>B 概率：</b>${(record.run_b?.probabilities || []).map((value, index) => `${['正向', '中性', '负向'][index]} ${percent(value)}`).join(' · ')}</div>`,
    ].join('');
  }

  function reportRows(lesson) {
    const report = lesson.report || {};
    const record = report.record || lesson.record || {};
    const transfer = report.transfer || lesson.transfer || {};
    const evidence = report.evidence || lesson.evidence || {};
    const rows = [
      ['实验问题', report.question || '交换分句顺序后，当前 RNN 的句末状态和类别概率如何变化？'],
      ['固定条件', `模型版本 ${report.conditions?.run ?? lesson.conditions?.run ?? '—'} · ${report.conditions?.model || lesson.conditions?.model || '单层 RNN · tanh'} · 同一词表与数据划分`],
      ['运行前预测', report.hypothesis?.text || lesson.hypothesis?.text],
      ['对照输入', `A：${record.text_a || '—'}\nB：${record.text_b || '—'}`],
      ['实际结果', `A：${record.run_a?.label || '—'}（${(record.run_a?.probabilities || []).map(percent).join(' / ')}）\nB：${record.run_b?.label || '—'}（${(record.run_b?.probabilities || []).map(percent).join(' / ')}）`],
      ['取证位置', `文本 A · 第 ${Number(evidence.query_index ?? 0) + 1} 个时间步 · ${evidence.token || '—'} · 权重版本 ${evidence.run_id ?? report.conditions?.run ?? '—'}`],
      ['我的解释', report.reflection?.reflection || lesson.reflection?.reflection],
      ['结论边界', report.reflection?.limitation || lesson.reflection?.limitation],
      ['复验预测', report.transfer?.prediction || lesson.transfer?.prediction || '—'],
      ['迁移复验', transfer.text ? `${transfer.text} → ${transfer.run?.label || '已运行'}（${(transfer.run?.probabilities || []).map(percent).join(' / ')}）` : '—'],
    ];
    $('rnn-lab-report').innerHTML = rows.map(([label, value]) => `<div class="rnn-lab-report-row"><small>${escapeHtml(label)}</small><span>${escapeHtml(value || '—')}</span></div>`).join('');
  }

  function stageFor(lesson) {
    return Math.max(0, Math.min(6, Number(lesson?.stage || 0)));
  }

  function renderProgress(stage) {
    document.querySelectorAll('#rnn-lab-progress [data-stage]').forEach(item => {
      const index = stageNames.findIndex((_, current) => item.dataset.stage === ['prepare', 'predict', 'record', 'evidence', 'reflect', 'transfer', 'archive'][current]);
      item.classList.toggle('active', index === stage);
      item.classList.toggle('done', index >= 0 && index < stage);
      if (index === stage) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    setText('rnn-lab-current-step', stageNames[stage]);
    const saved = $('rnn-lab-saved-state');
    if (saved) saved.textContent = state.lesson?.stage === 7 ? '已归档' : state.lesson?.stage ? `已完成 ${Math.min(state.lesson.stage, 7)} / 7 步` : '尚未开始';
    const time = state.lesson?.archived_at || state.lesson?.prepared_at;
    setText('rnn-lab-saved-time', time ? new Date(time * 1000).toLocaleString() : '登录账号后保存在本课程记录中');
  }

  function render() {
    const lesson = state.lesson || { stage: 0 };
    const stage = state.viewStage;
    renderProgress(stage);
    document.querySelectorAll('[data-stage-panel]').forEach(panel => { panel.hidden = panel.dataset.stagePanel !== ['prepare', 'predict', 'record', 'evidence', 'reflect', 'transfer', 'archive'][stage]; });
    if (lesson.record) renderRecord(lesson);
    if (lesson.evidence) renderEvidenceSummary(lesson);
    if (state.previewReport) reportRows({ report: state.previewReport });
    else if (lesson.report || lesson.record) reportRows(lesson);
    const completed = lesson.stage === 7 || Boolean(state.previewReport);
    $('rnn-lab-archive').hidden = completed;
    $('rnn-lab-reset').hidden = !completed || Boolean(state.previewReport);
    $('rnn-lab-abandon').hidden = completed || !lesson.stage;
    $('rnn-lab-run-record').hidden = lesson.stage > 2;
    $('rnn-lab-go-evidence').hidden = lesson.stage < 3 || lesson.stage > 3;
    if (state.previewReport) {
      setStatus('正在查看历史归档记录。');
    } else if (completed) {
      setStatus('本次实验已归档。记录保存在当前账号下，可以回看或开始新的实验。');
      $('rnn-lab-archive-status').textContent = '报告已保存';
    }
    if (lesson.transfer) {
      $('rnn-lab-transfer-result').innerHTML = renderRunCard('迁移复验 · 固定权重版本', lesson.transfer.run);
    }
    renderHistory(lesson.reports || []);
  }

  async function loadTraceForEvidence() {
    const text = state.lesson?.record?.text_a;
    if (!text || typeof window.runRNNText !== 'function') throw new Error('RNN 可视化尚未准备完成');
    const result = await window.runRNNText(text);
    if (!result?.steps?.length) throw new Error('未能生成可视化轨迹，请稍后重试');
    const expected = state.lesson?.conditions?.run;
    if (Number(result.model_run) !== Number(expected)) {
      state.traceReady = false;
      const error = new Error(`当前 RNN 权重已切换到版本 ${result.model_run}，而本实验固定在版本 ${expected}。请重新开始实验，避免混用版本。`);
      error.versionMismatch = true;
      throw error;
    }
    state.traceReady = true;
    $('rnn-lab-retry-evidence').hidden = true;
    $('rnn-lab-save-evidence').disabled = false;
    $('rnn-lab-evidence-text').textContent = `文本 A · ${text}`;
    $('rnn-lab-evidence-version').textContent = `固定版本 ${expected}`;
    setText('rnn-lab-evidence-status', '轨迹与实验权重版本一致。选择一个时间步记录证据。');
    return result;
  }

  function onRnnView(event) {
    const { trace, query } = event.detail || {};
    if (!trace?.steps?.length || state.viewStage !== 3) return;
    const step = trace.steps[query];
    const evidence = $('rnn-lab-selected-evidence');
    if (!step || !evidence) return;
    evidence.querySelector('p').textContent = `t=${query}「${step.token}」 · ‖xₜ‖ ${vectorNorm(step.embedding)} · ‖hₜ₋₁‖ ${vectorNorm(step.previous_hidden)} · ‖hₜ‖ ${vectorNorm(step.hidden)}。点击“记录这处证据”后，服务端会按固定版本重新读取这些数值。`;
    renderVectorEvidence({ embedding: step.embedding, previous_hidden: step.previous_hidden,
      input_linear: step.input_linear, state_linear: step.state_linear, hidden: step.hidden });
    $('rnn-lab-save-evidence').disabled = !state.traceReady;
    const text = state.lesson?.record?.text_a || trace.text;
    const previous = agentState.current;
    if (previous && previous.text !== text) resetAgentSession('已切换到新的 RNN 输入。请围绕当前文本重新选择时间步。');
    agentState.current = { text, query_index: query };
    const context = $('rnn-lab-agent-context');
    if (context) context.textContent = `文本 A · 第 ${query + 1} 个时间步「${step.token}」`;
    const note = $('rnn-lab-agent-context-note');
    if (note) note.textContent = `固定权重版本 ${state.lesson?.conditions?.run ?? trace.model_run ?? '—'} · 当前问题会带上输入、前状态和新状态的真实读数。`;
    updateAgentControls();
  }

  function renderVectorEvidence(vectors) {
    const labels = { embedding: '输入 xₜ', previous_hidden: '前一状态 hₜ₋₁',
      input_linear: '输入线性项', state_linear: '循环线性项', hidden: '新状态 hₜ' };
    $('rnn-lab-vector-readout').innerHTML = `<div class="rnn-lab-vector-grid">${Object.entries(labels).map(([key, label]) => {
      const values = vectors[key] || [];
      const shown = values.slice(0, 6).map(value => Number(value).toFixed(3)).join(', ');
      return `<div><b>${label}</b><code>[${shown}${values.length > 6 ? ', …' : ''}] · ‖·‖ ${vectorNorm(values)}</code></div>`;
    }).join('')}</div>`;
  }

  function vectorNorm(values = []) {
    return Math.sqrt(values.reduce((sum, value) => sum + Number(value) * Number(value), 0)).toFixed(3);
  }

  function renderHistory(reports) {
    const host = $('rnn-lab-history-items');
    if (!host) return;
    setText('rnn-lab-history-count', reports.length);
    if (!reports.length) {
      host.innerHTML = '<div class="rnn-lab-history-item"><span>完成并归档后，报告会显示在这里。</span></div>';
      return;
    }
    host.innerHTML = [...reports].reverse().map((report, index) => {
      const record = report.record || {};
      const archived = report.archived_at ? new Date(report.archived_at * 1000).toLocaleString() : `历史记录 ${reports.length - index}`;
      return `<article class="rnn-lab-history-item"><strong>${escapeHtml(report.title || 'RNN 语序与递归状态实验')}</strong><span>${escapeHtml(archived)} · 版本 ${escapeHtml(report.conditions?.run ?? '—')}</span><span>A：${escapeHtml(record.run_a?.label || '—')} · B：${escapeHtml(record.run_b?.label || '—')}</span><button type="button" data-report-index="${reports.length - index - 1}">查看归档记录</button></article>`;
    }).join('');
  }

  $('rnn-lab-agent-form')?.addEventListener('submit', event => {
    event.preventDefault();
    sendAgent($('rnn-lab-agent-question')?.value || '');
  });

  $('rnn-lab-agent-question')?.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      sendAgent(event.target.value);
    }
  });

  document.querySelectorAll('[data-rnn-agent-prompt]').forEach(button => button.addEventListener('click', () => {
    agentState.lesson = button.dataset.rnnAgentLesson || 'recurrence';
    const question = $('rnn-lab-agent-question');
    if (question) {
      question.value = button.dataset.rnnAgentPrompt || '';
      question.focus();
    }
    document.querySelectorAll('[data-rnn-agent-lesson]').forEach(item => item.classList.toggle('active', item === button));
  }));

  $('rnn-lab-prepare')?.addEventListener('click', async () => {
    try {
      await act('prepare'); state.viewStage = 1; render(); setStatus('环境已确认，先写下你的预测。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-save-prediction')?.addEventListener('click', async () => {
    try {
      await act('predict', { hypothesis: $('rnn-lab-hypothesis').value, reason: $('rnn-lab-reason').value });
      state.viewStage = 2; render(); setStatus('预测已保存。确认 A/B 输入后运行固定版本对照。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-run-record')?.addEventListener('click', async () => {
    try {
      const result = await act('record', { text_a: $('rnn-lab-text-a').value, text_b: $('rnn-lab-text-b').value });
      renderRecord(result.lesson);
      resetAgentSession('A/B 输入已更新。进入可视化取证并选择时间步后，再向我提问。');
      render();
      setStatus('A/B 已由服务端按同一权重版本重算。请比较输出，再选择一处状态证据。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-go-evidence')?.addEventListener('click', async () => {
    state.viewStage = 3; render();
    setStatus('正在为文本 A 载入本次实验对应的 RNN 轨迹…');
    try { await loadTraceForEvidence(); setStatus('选择一个时间步查看并记录真实状态更新。'); }
    catch (error) {
      $('rnn-lab-retry-evidence').hidden = false;
      setStatus(error.message, true); setText('rnn-lab-evidence-status', error.message);
    }
  });

  $('rnn-lab-retry-evidence')?.addEventListener('click', async () => {
    $('rnn-lab-retry-evidence').hidden = true;
    setStatus('正在重新载入本次实验的 RNN 轨迹…');
    try { await loadTraceForEvidence(); setStatus('选择一个时间步查看并记录真实状态更新。'); }
    catch (error) {
      $('rnn-lab-retry-evidence').hidden = false;
      setStatus(error.message, true); setText('rnn-lab-evidence-status', error.message);
    }
  });

  $('rnn-lab-save-evidence')?.addEventListener('click', async () => {
    try {
      const selected = window.getRNNView?.();
      if (!selected?.trace?.steps?.length || !state.traceReady) throw new Error('请先加载与实验版本一致的轨迹');
      const result = await act('evidence', { query_index: selected.query });
      state.lesson = result.lesson;
      if (result.evidence?.vectors) renderVectorEvidence(result.evidence.vectors);
      state.viewStage = 4; render(); setStatus('证据已按固定权重版本保存。现在结合 A/B 数值解释观察。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-save-reflection')?.addEventListener('click', async () => {
    try {
      await act('reflect', { reflection: $('rnn-lab-reflection').value, limitation: $('rnn-lab-limitation').value });
      state.viewStage = 5; render(); setStatus('分析已保存。换一条输入并在复验前写下预测。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-run-transfer')?.addEventListener('click', async () => {
    try {
      const result = await act('transfer', { text: $('rnn-lab-transfer-text').value, prediction: $('rnn-lab-transfer-prediction').value });
      $('rnn-lab-transfer-result').innerHTML = renderRunCard('迁移复验 · 固定权重版本', result.saved_run?.run || result.run);
      state.viewStage = 6; render(); setStatus('复验运行与预测已保存。查看摘要后归档本次实验。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-archive')?.addEventListener('click', async () => {
    try {
      await act('archive'); state.viewStage = 6; render();
      setStatus('实验报告已保存到当前账号。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-reset')?.addEventListener('click', async () => {
    try {
      const result = await act('reset');
      state.lesson = result.lesson || result; state.viewStage = 0; state.traceReady = false;
      state.previewReport = null;
      resetAgentSession('已开始新的 RNN 实验。完成取证后，可以继续向我提问。');
      render(); setStatus('已开始新的 RNN 实验。历史归档记录会保留。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-abandon')?.addEventListener('click', async () => {
    if (!window.confirm('重新开始会清除尚未归档的本次进度，历史报告会保留。继续吗？')) return;
    try {
      const result = await act('reset');
      state.lesson = result.lesson || result; state.viewStage = 0; state.traceReady = false;
      state.previewReport = null;
      resetAgentSession('已开始新的 RNN 实验。完成取证后，可以继续向我提问。');
      render(); setStatus('已开始新的 RNN 实验。历史归档记录会保留。');
    } catch (error) { setStatus(error.message, true); }
  });

  $('rnn-lab-history-items')?.addEventListener('click', event => {
    const button = event.target.closest('[data-report-index]');
    if (!button) return;
    state.previewReport = state.lesson?.reports?.[Number(button.dataset.reportIndex)] || null;
    if (!state.previewReport) return;
    state.viewStage = 6;
    $('archive-title').textContent = '已归档实验记录';
    render();
    $('rnn-lab-archive').hidden = true;
    $('rnn-lab-reset').hidden = true;
    setStatus('正在查看历史归档记录。');
  });

  document.addEventListener('nlp-rnn-view', onRnnView);

  async function init() {
    loadAgentStatus();
    try {
      const result = await request('/api/rnn/lesson');
      state.environment = result.environment || {};
      state.lesson = result.lesson || { stage: 0 };
      environmentItems(state.environment);
      const stage = stageFor(state.lesson);
      state.viewStage = Math.min(stage, 6);
      if (state.lesson.hypothesis) {
        $('rnn-lab-hypothesis').value = state.lesson.hypothesis.text || '';
        $('rnn-lab-reason').value = state.lesson.hypothesis.reason || '';
      }
      if (state.lesson.record) {
        $('rnn-lab-text-a').value = state.lesson.record.text_a;
        $('rnn-lab-text-b').value = state.lesson.record.text_b;
      }
      if (state.lesson.evidence) $('rnn-token').value = String(state.lesson.evidence.query_index);
      if (state.lesson.reflection) {
        $('rnn-lab-reflection').value = state.lesson.reflection.reflection || '';
        $('rnn-lab-limitation').value = state.lesson.reflection.limitation || '';
      }
      if (state.lesson.transfer) {
        $('rnn-lab-transfer-text').value = state.lesson.transfer.text || '';
        $('rnn-lab-transfer-result').innerHTML = renderRunCard('迁移复验 · 固定权重版本', state.lesson.transfer.run);
      }
      const savedTransferPrediction = state.lesson.transfer?.prediction || state.lesson.report?.transfer?.prediction;
      if (savedTransferPrediction) $('rnn-lab-transfer-prediction').value = savedTransferPrediction;
      render();
      if (state.lesson.stage === 3) {
        try { await loadTraceForEvidence(); }
        catch (error) {
          $('rnn-lab-retry-evidence').hidden = false;
          setText('rnn-lab-evidence-status', error.message);
          setStatus(error.message, true);
        }
      }
      setStatus(state.lesson.stage === 7 ? '本次实验已经归档。' : '实验进度已恢复，可从当前步骤继续。');
    } catch (error) {
      setStatus(error.message, true);
      if (/登录/.test(error.message)) setText('rnn-lab-prepare-note', '请先登录，再保存本次实验进度。');
    }
  }
  init();
})();
