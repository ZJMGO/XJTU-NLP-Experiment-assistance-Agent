(() => {
  const model = document.body.dataset.sequenceModel;
  const root = document.querySelector('.sequence-agent-shell');
  if (!root || !['lstm', 'gru'].includes(model)) return;

  const $ = selector => root.querySelector(selector);
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const fmt = (value, digits = 3) => finite(value) ? value.toFixed(digits) : '—';
  const pct = value => finite(value) ? `${(value * 100).toFixed(1)}%` : '—';
  const vector = (step, key) => Array.isArray(step?.[key]) ? step[key] : [];
  const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : NaN;
  const norm = values => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  const sum = (values, index) => values.length > index ? values[index] : NaN;
  const isLSTM = model === 'lstm';
  const tokenName = isLSTM ? 'LSTM' : 'GRU';
  const lessons = isLSTM ? {
    encoding: {
      goal: '核对当前词元如何映射为词表 ID 与 24 维词向量。',
      prediction: '这个词元的 ID 表示什么？相同词元在不同位置会查到不同向量吗？',
      checklist: ['ID 是词表行号，不是情感分数。', 'Embedding 查表得到当前输入向量；门控计算还会读取前一状态。', '未知词映射到 <UNK>；超长输入会按模型长度截断。'],
    },
    memory: {
      goal: '核对遗忘、写入与输出门如何参与当前细胞记忆和隐藏状态更新。',
      prediction: '当前时间步会怎样组合旧细胞状态与候选内容？输出门又控制什么？',
      checklist: ['细胞状态按维度更新：cₜ = fₜ ⊙ cₜ₋₁ + iₜ ⊙ c̃ₜ。', '隐藏状态由输出门和细胞状态产生：hₜ = oₜ ⊙ tanh(cₜ)。', '门值是内部计算量；单个时间步不能证明某个词对分类有因果作用。'],
    },
    classification: {
      goal: '区分当前观察位置与最后一个有效词元的分类读出位置。',
      prediction: '整句分类读取当前选中状态，还是最后一个有效词元状态？',
      checklist: ['读出位置是有效词元数减一，位置索引从 0 开始。', 'PAD 不参与整句读出；被截断的原文后缀也不在本次模型输入中。', '类别概率描述当前输入和权重的输出，不能单独归因于某个词。'],
    },
  } : {
    encoding: {
      goal: '核对当前词元如何映射为词表 ID 与 24 维词向量。',
      prediction: '这个词元的 ID 表示什么？相同词元在不同位置会查到不同向量吗？',
      checklist: ['ID 是词表行号，不是情感分数。', 'Embedding 查表得到当前输入向量；后续门控在同一输入上计算。', '未知词映射到 <UNK>；超长输入会按模型长度截断。'],
    },
    gates: {
      goal: '核对重置门如何参与候选状态，以及更新门如何混合新旧隐藏状态。',
      prediction: '当前更新门偏高时，新状态会更接近候选状态还是前一隐藏状态？',
      checklist: ['候选状态使用重置门筛选前一状态的信息。', '本实现的混合式为 hₜ = (1 − zₜ) ⊙ h̃ₜ + zₜ ⊙ hₜ₋₁。', '门值均值是向量摘要；均值不能代替逐维关系，也不是词语重要性。'],
    },
    classification: {
      goal: '区分当前观察位置与最后一个有效词元的分类读出位置。',
      prediction: '整句分类读取当前选中状态，还是最后一个有效词元状态？',
      checklist: ['读出位置是有效词元数减一，位置索引从 0 开始。', 'PAD 不参与整句读出；被截断的原文后缀也不在本次模型输入中。', '类别概率描述当前输入和权重的输出，不能单独归因于某个词。'],
    },
  };

  const state = {
    trace: null, query: -1, key: '', lesson: isLSTM ? 'memory' : 'gates',
    configured: false, session: null, request: 0, inspection: 0,
    sending: false, inspected: false,
  };

  function appendMessage(role, content) {
    const item = document.createElement('div');
    item.className = `agent-message ${role}`;
    const label = document.createElement('small');
    label.textContent = role === 'user' ? '你' : 'NLP WhyLab Agent';
    const body = document.createElement('div');
    body.className = 'agent-message-body';
    String(content).split(/\n+/).filter(Boolean).forEach(line => {
      const paragraph = document.createElement('p');
      paragraph.textContent = line;
      body.appendChild(paragraph);
    });
    item.append(label, body);
    $('[data-sequence-thread]').appendChild(item);
    const thread = $('[data-sequence-thread]');
    thread.scrollTop = thread.scrollHeight;
  }

  function setControls() {
    $('[data-sequence-inspect]').disabled = !state.trace || state.sending;
    $('[data-sequence-send]').disabled = !state.trace || !state.configured || state.sending;
    $('[data-sequence-save]').disabled = !state.inspected;
  }

  function clearEvidence(message, clearInputs = true) {
    state.inspected = false;
    state.inspection++;
    $('[data-sequence-evidence]').textContent = message;
    $('[data-sequence-journal-status]').textContent = state.trace
      ? '先写预测，再读取当前运行的实验依据。'
      : '运行一段文本并选择词元后，再提交预测。';
    $('[data-sequence-reflection-status]').textContent = '';
    if (clearInputs) {
      $('[data-sequence-hypothesis]').value = '';
      $('[data-sequence-reflection]').value = '';
    }
    setControls();
  }

  function resetConversation(message) {
    state.request++;
    state.sending = false;
    state.session = null;
    const question = $('[data-sequence-question]');
    if (question) question.value = '';
    const thread = $('[data-sequence-thread]');
    thread.replaceChildren();
    appendMessage('assistant', message);
    setControls();
  }

  function selectLesson(key) {
    if (!lessons[key]) return;
    state.lesson = key;
    const info = lessons[key];
    $('[data-sequence-goal]').textContent = info.goal;
    $('[data-sequence-prediction]').textContent = info.prediction;
    $('[data-sequence-checklist]').replaceChildren(...info.checklist.map(text => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
    root.querySelectorAll('[data-sequence-lesson]').forEach(button => {
      const active = button.dataset.sequenceLesson === key;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    clearEvidence('实验主题已切换。请针对新主题重新预测并读取证据。');
    resetConversation(`已切换到「${key === 'encoding' ? '输入编码' : key === 'classification' ? '句末分类' : isLSTM ? '细胞记忆' : '门控状态'}」。请围绕本次 ${tokenName} 运行提问。`);
  }

  function metric(label, value, note = '') {
    return `<div class="rnn-metric"><small>${escapeHTML(label)}</small><strong>${escapeHTML(value)}</strong>${note ? `<span>${escapeHTML(note)}</span>` : ''}</div>`;
  }

  function metrics(rows) {
    return `<div class="rnn-metric-grid">${rows.map(row => metric(...row)).join('')}</div>`;
  }

  function probabilityMarkup(trace) {
    return `<div class="rnn-probability-list">${trace.labels.map((label, index) => {
      const value = trace.probabilities[index];
      return `<div><span>${escapeHTML(label)}</span><meter min="0" max="1" value="${Math.max(0, Math.min(1, Number(value) || 0))}" aria-label="${escapeHTML(label)}概率">${pct(value)}</meter><b>${pct(value)}</b></div>`;
    }).join('')}</div>`;
  }

  function vectorDetails(step) {
    const rows = isLSTM
      ? [['输入 xₜ', 'embedding'], ['遗忘门 fₜ', 'forget_gate'], ['输入门 iₜ', 'input_gate'], ['候选细胞 c̃ₜ', 'candidate_cell'], ['输出门 oₜ', 'output_gate'], ['细胞状态 cₜ', 'cell'], ['隐藏状态 hₜ', 'hidden']]
      : [['输入 xₜ', 'embedding'], ['重置门 rₜ', 'reset_gate'], ['更新门 zₜ', 'update_gate'], ['候选状态 h̃ₜ', 'candidate_hidden'], ['前一状态 hₜ₋₁', 'previous_hidden'], ['隐藏状态 hₜ', 'hidden']];
    const columns = Math.min(6, ...rows.map(([, key]) => vector(step, key).length));
    return `<details class="rnn-vector-details"><summary>展开向量证据 · 前 ${columns} 维</summary><div class="rnn-table-wrap"><table><thead><tr><th scope="col">分量</th>${Array.from({length: columns}, (_, i) => `<th scope="col">${i}</th>`).join('')}</tr></thead><tbody>${rows.map(([label, key]) => `<tr><th scope="row">${escapeHTML(label)}</th>${vector(step, key).slice(0, columns).map(value => `<td>${fmt(value, 4)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
  }

  function renderLocalEvidence() {
    const trace = state.trace;
    const index = state.query;
    const step = trace?.steps?.[index];
    if (!step) return;
    const lastIndex = trace.steps.length - 1;
    const labelIndex = trace.probabilities.indexOf(Math.max(...trace.probabilities));
    const prediction = `${trace.labels[labelIndex]} · ${pct(trace.probabilities[labelIndex])}`;
    const rows = [];
    if (state.lesson === 'encoding') {
      rows.push(['当前词元', step.token], ['词表 ID', String(step.token_id)], ['输入维度', String(vector(step, 'embedding').length)], ['输入向量范数', fmt(norm(vector(step, 'embedding')))], ['词表外词元', String(trace.unknown_tokens)]);
    } else if (state.lesson === 'classification') {
      rows.push(['整句预测', prediction], ['分类读出位置', `${lastIndex} · ${trace.steps[lastIndex].token}`], ['当前观察位置', `${index} · ${step.token}`], ['当前就是读出位置', index === lastIndex ? '是' : '否']);
    } else if (isLSTM) {
      const forget = vector(step, 'forget_gate');
      const input = vector(step, 'input_gate');
      const output = vector(step, 'output_gate');
      rows.push(['遗忘门均值', fmt(mean(forget))], ['输入门均值', fmt(mean(input))], ['输出门均值', fmt(mean(output))], ['旧细胞状态范数', fmt(norm(vector(step, 'previous_cell')))], ['当前细胞状态范数', fmt(norm(vector(step, 'cell')))]);
    } else {
      const reset = vector(step, 'reset_gate');
      const update = vector(step, 'update_gate');
      rows.push(['重置门均值', fmt(mean(reset))], ['更新门均值', fmt(mean(update))], ['旧状态范数', fmt(norm(vector(step, 'previous_hidden')))], ['候选状态范数', fmt(norm(vector(step, 'candidate_hidden')))], ['当前状态范数', fmt(norm(vector(step, 'hidden')))]);
    }
    let equation = '';
    if (state.lesson === 'memory' && isLSTM) {
      const f = vector(step, 'forget_gate'), i = vector(step, 'input_gate'), c = vector(step, 'candidate_cell');
      const previous = vector(step, 'previous_cell'), cell = vector(step, 'cell');
      const o = vector(step, 'output_gate'), hidden = vector(step, 'hidden');
      equation = `第 0 维：${fmt(f[0], 4)} × ${fmt(previous[0], 4)} + ${fmt(i[0], 4)} × ${fmt(c[0], 4)} ≈ ${fmt(cell[0], 4)}；o₀ × tanh(c₀) ≈ ${fmt(hidden[0], 4)}`;
    } else if (state.lesson === 'gates' && !isLSTM) {
      const z = vector(step, 'update_gate'), candidate = vector(step, 'candidate_hidden');
      const previous = vector(step, 'previous_hidden'), hidden = vector(step, 'hidden');
      equation = `第 0 维：(1 − ${fmt(z[0], 4)}) × ${fmt(candidate[0], 4)} + ${fmt(z[0], 4)} × ${fmt(previous[0], 4)} ≈ ${fmt(hidden[0], 4)}`;
    }
    const caveat = trace.truncated ? `原文共 ${trace.original_tokens} 个词元，本次只处理前 ${trace.steps.length} 个。` : `本次包含 ${trace.steps.length} 个有效词元。`;
    $('[data-sequence-evidence]').innerHTML = `<p class="evidence-input">位置 ${index}「${escapeHTML(step.token)}」 · ID ${step.token_id}</p>${metrics(rows)}${equation ? `<div class="evidence-vectors">${escapeHTML(equation)}</div>` : ''}${vectorDetails(step)}${state.lesson === 'classification' ? probabilityMarkup(trace) : ''}<p class="evidence-note">${escapeHTML(caveat)}这些数值来自当前 ${tokenName} 前向轨迹；内部状态不等同于词元的因果贡献。</p>`;
  }

  function compactEvidence() {
    const trace = state.trace;
    const step = trace.steps[state.query];
    const gates = isLSTM
      ? {forget: mean(vector(step, 'forget_gate')), input: mean(vector(step, 'input_gate')), output: mean(vector(step, 'output_gate'))}
      : {reset: mean(vector(step, 'reset_gate')), update: mean(vector(step, 'update_gate'))};
    return {
      model: tokenName,
      selection: {token: step.token, token_id: step.token_id, query_index: state.query, valid_tokens: trace.steps.length},
      gates,
      state_norms: isLSTM
        ? {previous_cell: norm(vector(step, 'previous_cell')), cell: norm(vector(step, 'cell')), hidden: norm(vector(step, 'hidden'))}
        : {previous_hidden: norm(vector(step, 'previous_hidden')), candidate_hidden: norm(vector(step, 'candidate_hidden')), hidden: norm(vector(step, 'hidden'))},
      prediction: {labels: trace.labels, probabilities: trace.probabilities, readout_index: trace.steps.length - 1},
      truncated: Boolean(trace.truncated),
    };
  }

  function updateView(detail) {
    const trace = detail?.trace;
    const index = Number(detail?.query);
    if (!trace?.steps?.length || !Number.isInteger(index) || !trace.steps[index]) return;
    const key = JSON.stringify([trace.text, trace.probabilities, trace.steps.length, index]);
    const changed = state.key !== key;
    const runChanged = state.trace && (state.trace.text !== trace.text || state.trace.probabilities.join(',') !== trace.probabilities.join(','));
    const selectionChanged = state.query !== index;
    state.trace = trace;
    state.query = index;
    state.key = key;
    if (changed) clearEvidence(selectionChanged ? '当前词元已变化。请针对这个位置重新写预测并读取证据。' : '已切换到新的前向运行，请重新读取当前证据。');
    root.dataset.sequenceTraceReady = 'true';
    if (changed || runChanged) resetConversation('当前观察位置或输入已变化。接下来的对话将围绕这次运行展开。');
    setControls();
  }

  function invalidate(message) {
    state.trace = null;
    state.query = -1;
    state.key = '';
    state.session = null;
    state.request++;
    state.sending = false;
    delete root.dataset.sequenceTraceReady;
    clearEvidence(message);
    resetConversation('正在运行新的文本；旧输入的对话和证据已清除。');
  }

  async function loadStatus() {
    try {
      const response = await fetch('/api/agent/status');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '读取 Agent 状态失败');
      const modelInfo = result.models?.[model];
      state.configured = Boolean(result.configured && modelInfo);
      const status = $('[data-sequence-agent-status]');
      status.textContent = state.configured ? '模型已接入 · 可围绕证据追问' : '对话 Agent 未配置 · 本地证据可用';
      status.classList.toggle('offline', !state.configured);
    } catch (error) {
      const status = $('[data-sequence-agent-status]');
      status.textContent = `Agent 状态不可用 · ${error.message}`;
      status.classList.add('offline');
    }
    setControls();
  }

  async function askAgent(message) {
    const question = String(message || '').trim();
    if (!question || !state.trace || !state.configured || state.sending) return;
    const ticket = ++state.request;
    const key = state.key;
    state.sending = true;
    appendMessage('user', question);
    $('[data-sequence-question]').value = '';
    setControls();
    try {
      const response = await fetch('/api/evidence/agent', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          model, lesson: state.lesson, text: state.trace.text, query_index: state.query,
          settings: {}, message: question, session_id: state.session, evidence: compactEvidence(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'NLP WhyLab Agent 暂时无法回答。');
      if (ticket !== state.request || key !== state.key) return;
      state.session = result.session_id || null;
      appendMessage('assistant', result.reply || 'Agent 未返回文本回复。');
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
    } catch (error) {
      if (ticket === state.request) appendMessage('assistant', error.message);
    } finally {
      if (ticket === state.request) {
        state.sending = false;
        setControls();
      }
    }
  }

  root.querySelectorAll('[data-sequence-lesson]').forEach(button => button.addEventListener('click', () => selectLesson(button.dataset.sequenceLesson)));
  root.querySelectorAll('[data-sequence-prompt]').forEach(button => button.addEventListener('click', () => {
    $('[data-sequence-question]').value = button.dataset.sequencePrompt;
    $('[data-sequence-question]').focus();
  }));
  $('[data-sequence-form]').addEventListener('submit', event => {
    event.preventDefault();
    askAgent($('[data-sequence-question]').value);
  });
  $('[data-sequence-hypothesis]').addEventListener('input', () => {
    state.inspected = false;
    $('[data-sequence-evidence]').textContent = '预测已修改，请重新提交后读取证据。';
    $('[data-sequence-journal-status]').textContent = '预测和观察需要对应；修改预测后请重新检查。';
    $('[data-sequence-reflection-status]').textContent = '';
    setControls();
  });
  $('[data-sequence-inspect]').addEventListener('click', () => {
    if (!state.trace) return;
    if ($('[data-sequence-hypothesis]').value.trim().length < 8) {
      $('[data-sequence-journal-status]').textContent = '先写下至少 8 个字符的预测或待验证问题。';
      $('[data-sequence-hypothesis]').focus();
      return;
    }
    const ticket = ++state.inspection;
    const observedKey = state.key;
    const lesson = state.lesson;
    $('[data-sequence-journal-status]').textContent = `预测已记录，正在整理当前 ${tokenName} 轨迹中的数值…`;
    renderLocalEvidence();
    if (ticket !== state.inspection || observedKey !== state.key || lesson !== state.lesson) return;
    state.inspected = true;
    $('[data-sequence-journal-status]').textContent = '证据已读取。对照数值后，写下解释与观察边界。';
    setControls();
  });
  $('[data-sequence-save]').addEventListener('click', () => {
    if (!state.inspected) return;
    const reflection = $('[data-sequence-reflection]').value.trim();
    if (reflection.length < 12) {
      $('[data-sequence-reflection-status]').textContent = '请写下至少 12 个字符，并引用一处具体数值。';
      return;
    }
    $('[data-sequence-reflection-status]').textContent = '预测、当前运行证据和解释已记录在本页。';
  });

  document.addEventListener('nlp-sequence-run-start', () => invalidate(`正在运行新的 ${tokenName} 输入；旧证据已清除。`));
  document.addEventListener('nlp-sequence-view', event => updateView(event.detail));
  root.querySelectorAll('textarea').forEach(area => area.addEventListener('focus', () => window.pauseSequenceDemo?.()));
  selectLesson(state.lesson);
  loadStatus();
})();
