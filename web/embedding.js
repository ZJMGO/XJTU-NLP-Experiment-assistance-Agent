(() => {
  const $ = id => document.getElementById(id);
  const journalStorage = window.NLPLearning.storage('embedding-reflections');
  const state = {trace:null, index:0, timer:null, compare:null, lesson:'lookup', session:null,
    agentEvidence:null, agentHypothesis:'', agentConfigured:false, agentRequest:0, agentBusy:false, runTicket:0, compareTicket:0};
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const list = value => Array.isArray(value) ? value : [];
  const finite = value => Number.isFinite(Number(value));
  const fmt = value => finite(value) ? Number(value).toFixed(4) : '—';
  const vectors = (trace, key) => list(trace?.[key]);
  const current = () => state.trace?.tokens?.[state.index] || null;
  const stop = () => { if (state.timer) { clearInterval(state.timer); state.timer = null; } };
  const traceReady = () => Boolean(state.trace && current() && $('em-text').value.trim() === state.trace.text
    && $('em-position-mode').value === state.trace.position_mode
    && (state.trace.position_mode !== 'fixed' || Number($('em-fixed-position').value) === Number(state.trace.positions?.[0])));
  function clearComparison(message = '条件已变化，请重新运行位置对照。') {
    state.compareTicket++; state.compare = null; $('em-compare-results').hidden = true;
    $('em-compare-status').textContent = message; $('em-compare-run').disabled = !traceReady();
  }
  function cancelPendingRun() {
    state.runTicket++;
    $('em-run').disabled = false;
    $('em-run').textContent = '读取真实权重';
  }

  const lessons = {
    lookup: {
      api:'lookup', goal:'核对当前词元如何映射到词表 ID，并从 checkpoint 查得对应的可学习向量行。',
      prediction:'这个词元的 ID 对应什么？如果它出现在别的位置，查出的 E[id] 会改变吗？',
      reflection:'指出当前词元、ID 或向量的一项读数，并说明它能支持什么结论。',
      checklist:['词表 ID 是 Embedding 矩阵的行号。','相同 ID 查到相同的词向量行。','查表本身不包含句子上下文。']
    },
    position: {
      api:'position', goal:'比较词向量 E[id]、位置向量 P[pos] 和输入 x = E + P，确认位置如何进入 Transformer。',
      prediction:'固定词元 ID 后改变位置，E[id]、P[pos] 和 x 分别会怎样变化？',
      reflection:'用一项向量读数支持你的解释，并指出 trace 未覆盖的后续计算。',
      checklist:['固定 token ID 时，查表词向量应保持不变。','位置变化会改变 P[pos]，并逐维影响 x。','x = E + P 仍是 attention 前的输入表示。']
    },
    context: {
      api:'context', goal:'辨析查表得到的静态输入向量与经过注意力交互后的上下文表示。',
      prediction:'当前 E[id] 或 E[id] + P[pos] 是否已读取句中其他词元的信息？',
      reflection:'用当前输入向量证据说明它处在计算图的哪个阶段，以及 trace 没有覆盖什么。',
      checklist:['Embedding 按词元 ID 查出可学习向量行。','加入位置向量仍发生在自注意力之前。','上下文交互由后续 Self-attention 计算。']
    }
  };

  function agentMessage(role, content) {
    const item = document.createElement('div'); item.className = `agent-message ${role}`;
    const label = document.createElement('small'); label.textContent = role === 'user' ? '你' : 'WhyLab 实验导师';
    const paragraph = document.createElement('p'); paragraph.textContent = content;
    item.append(label, paragraph); $('em-agent-thread').appendChild(item);
    $('em-agent-thread').scrollTop = $('em-agent-thread').scrollHeight;
  }

  function invalidateAgent(reason = '当前词元或实验主题已变化，请重新提交预测并读取证据。') {
    state.agentRequest++; state.agentBusy = false; state.session = null; state.agentEvidence = null; state.agentHypothesis = '';
    $('em-agent-reflection').value = '';
    $('em-agent-save').disabled = true;
    $('em-agent-journal-result').textContent = '';
    $('em-agent-evidence').textContent = reason;
    $('em-agent-journal-status').textContent = state.trace ? '先预测，再读取当前词元的真实权重。' : '等待当前文本的真实权重 trace。';
    syncAgentControls();
  }

  function syncAgentControls() {
    const ready = traceReady();
    $('em-agent-inspect').disabled = !ready;
    $('em-agent-send').disabled = !ready || !state.agentConfigured || state.agentBusy;
    $('em-agent-save').disabled = !ready || !state.agentEvidence || state.agentEvidence.index !== state.index || state.agentEvidence.lesson !== state.lesson || state.agentEvidence.trace !== state.trace;
    $('em-compare-run').disabled = !ready;
  }

  function selectedEvidence() {
    const trace = state.trace;
    if (!traceReady()) return null;
    const id = Number(trace.ids?.[state.index]);
    const position = Number(trace.positions?.[state.index] ?? state.index);
    const tokenVector = list(trace.token_vectors?.[state.index]);
    const positionVector = list(trace.position_vectors?.[state.index]);
    const combined = list(trace.combined?.[state.index]);
    const dimensions = Math.min(tokenVector.length, positionVector.length, combined.length);
    if (!Number.isInteger(id) || !dimensions) return null;
    return {
      token:current(), token_id:id, position, dimension:dimensions,
      token_vector:tokenVector.slice(0,8), position_vector:positionVector.slice(0,8),
      combined:combined.slice(0,8), vector_norm:Number(Math.hypot(...combined).toFixed(4)),
      vocab_size:Number(trace.vocab_size) || null, model:trace.model?.name || 'Transformer checkpoint'
    };
  }

  function renderAgentEvidence(evidence) {
    const vector = values => values.map(fmt).join(', ');
    const row = (label, value) => `<div><b>${esc(label)}</b><strong>${esc(value)}</strong></div>`;
    const items = [row('词元', evidence.token), row('词表 ID', evidence.token_id),
      row('序列位置', evidence.position), row('维度', evidence.dimension)];
    if (state.lesson === 'lookup') {
      items.push(row('E[id] 前 8 维', vector(evidence.token_vector)));
      items.push(row('词表大小', evidence.vocab_size ?? '未记录'));
    } else if (state.lesson === 'context') {
      items.push(row('E[id] 前 8 维', vector(evidence.token_vector)));
      items.push(row('P[pos] 前 8 维', vector(evidence.position_vector)));
      items.push(row('attention 前 x = E + P', vector(evidence.combined)));
      items.push(row('证据边界', '当前 trace 未运行 Self-attention'));
    } else {
      items.push(row('E[id] 前 8 维', vector(evidence.token_vector)));
      items.push(row('P[pos] 前 8 维', vector(evidence.position_vector)));
      items.push(row('x = E + P 前 8 维', vector(evidence.combined)));
      items.push(row('输入向量范数', evidence.vector_norm));
    }
    $('em-agent-evidence').innerHTML = `<div class="evidence-metrics">${items.join('')}</div><p class="evidence-note">数值直接取自当前 checkpoint trace；向量最多展示前 8 维。</p>`;
  }

  async function postAgent(message) {
    const evidence = selectedEvidence();
    if (!evidence) throw new Error('当前没有可用的 Embedding trace，请重新读取权重。');
    const payload = {
      model:'embedding', lesson:lessons[state.lesson].api, text:String(state.trace.text || '').slice(0,240),
      query_index:state.index,
      settings:{position_mode:state.trace.position_mode || 'sequence',
        fixed_position:state.trace.position_mode === 'fixed' ? Number(evidence.position) : null},
      evidence, message:String(message).trim(), session_id:state.session
    };
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).byteLength > 7800) throw new Error('本次提问和证据过长，请缩短问题后重试。');
    const response = await fetch('/api/evidence/agent', {method:'POST', headers:{'Content-Type':'application/json'}, body});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'WhyLab 实验导师暂时无法回答。');
    return result;
  }

  async function sendAgent(message) {
    const question = String(message || '').trim();
    if (!question || !traceReady() || !state.agentConfigured || state.agentBusy) return;
    state.agentBusy = true;
    const ticket = ++state.agentRequest, token = current(), index = state.index, lesson = state.lesson;
    agentMessage('user', question);
    $('em-agent-question').value = '';
    syncAgentControls(); $('em-agent-send').disabled = true;
    try {
      const result = await postAgent(question);
      if (ticket !== state.agentRequest || state.index !== index || current() !== token || state.lesson !== lesson) return;
      state.session = result.session_id || state.session;
      agentMessage('assistant', result.reply || '实验导师未返回文本回复。');
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
    } catch (error) {
      if (ticket === state.agentRequest) agentMessage('assistant', error.message);
    } finally { if (ticket === state.agentRequest) { state.agentBusy = false; syncAgentControls(); } }
  }

  function selectAgentLesson(lesson) {
    if (!lessons[lesson]) return;
    state.lesson = lesson;
    const info = lessons[lesson];
    $('em-agent-goal').textContent = info.goal;
    $('em-agent-prediction-prompt').textContent = info.prediction;
    $('em-agent-reflection-prompt').textContent = info.reflection;
    $('em-agent-checklist').replaceChildren(...info.checklist.map(line => {
      const item = document.createElement('li'); item.textContent = line; return item;
    }));
    document.querySelectorAll('[data-em-lesson]').forEach(button => {
      const active = button.dataset.emLesson === lesson;
      button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
    });
    invalidateAgent('实验主题已切换。提交当前预测后读取对应的局部证据。');
  }

  async function loadAgentStatus() {
    try {
      const response = await fetch('/api/agent/status');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '读取实验导师状态失败');
      state.agentConfigured = Boolean(result.configured);
      $('em-agent-status').textContent = state.agentConfigured ? '模型已接入 · 可提问' : '服务端未接入模型 · 可查看本地证据';
      $('em-agent-status').classList.toggle('offline', !state.agentConfigured);
    } catch (error) {
      $('em-agent-status').textContent = `实验导师状态不可用 · ${error.message}`;
      $('em-agent-status').classList.add('offline');
    }
    syncAgentControls();
  }

  function initVector(index) {
    const initialization = state.trace?.initialization;
    if (!initialization?.available) return [];
    return list(initialization.vectors?.[index]);
  }

  function setInitializationStatus(info) {
    const box = $('em-init-status');
    if (info?.available && list(info.vectors).length) {
      box.classList.remove('em-definition-muted');
      box.innerHTML = `<b>训练前参考可用 · seed ${esc(info.seed ?? '—')}</b><span>${esc(info.reason || '由 checkpoint 记录的初始化种子重建；仅作为 token embedding 的训练前参考。')}</span>`;
      return;
    }
    box.classList.add('em-definition-muted');
    box.innerHTML = `<b>训练前参考不可恢复</b><span>${esc(info?.reason || '此 checkpoint 未提供初始化信息；页面只展示可核验的当前参数。')}</span>`;
  }

  function renderInitialization(token, id, learned, initial) {
    const root = $('em-init-transition');
    const available = initial.length === learned.length && learned.length > 0;
    root.hidden = !available;
    if (!available) return;
    const delta = Math.sqrt(initial.reduce((sum, value, i) => sum + (value - learned[i]) ** 2, 0));
    root.innerHTML = `<div class="em-init-title"><strong>token embedding 的训练前后</strong><span>位置向量不属于此初始化对照</span></div><div class="em-init-rows"><div class="em-init-vector"><small>训练前 · E₀[${id}]</small><strong>${esc(token)}</strong><code>${initial.slice(0,6).map(fmt).join('  ')}</code></div><span class="em-init-arrow" aria-hidden="true">→</span><div class="em-init-vector trained"><small>训练后 · E[${id}]</small><strong>${esc(token)}</strong><code>${learned.slice(0,6).map(fmt).join('  ')}</code></div><div class="em-init-delta"><small>向量变化 L₂</small><strong>${fmt(delta)}</strong></div></div>`;
  }

  function renderComparison() {
    const data = state.compare;
    if (!data || !state.trace) return;
    const index = state.index;
    const beforeE = list(state.trace.token_vectors?.[index]);
    const afterE = list(data.trace.token_vectors?.[index]);
    const beforeP = list(state.trace.position_vectors?.[index]);
    const afterP = list(data.trace.position_vectors?.[index]);
    const beforeX = list(state.trace.combined?.[index]);
    const afterX = list(data.trace.combined?.[index]);
    const dim = Math.min(beforeE.length, afterE.length, beforeP.length, afterP.length, beforeX.length, afterX.length);
    const distance = (left, right) => Math.sqrt(left.slice(0, dim).reduce((sum, value, i) => sum + (value - right[i]) ** 2, 0));
    const eDelta = distance(beforeE, afterE), pDelta = distance(beforeP, afterP), xDelta = distance(beforeX, afterX);
    const fromPosition = Number(state.trace.positions?.[index] ?? index);
    const toPosition = Number(data.trace.positions?.[index] ?? data.position);
    const isSameId = Number(state.trace.ids?.[index]) === Number(data.trace.ids?.[index]);
    $('em-compare-results').hidden = false;
    $('em-compare-results').innerHTML = `<div><small>词向量 E[id]</small><strong>${fmt(eDelta)}</strong><span>${isSameId && eDelta < 1e-6 ? 'ID 不变，仍查到同一行' : '核对比较中的词元 ID'}</span></div><div><small>位置向量 P[pos]</small><strong>${fmt(pDelta)}</strong><span>位置 ${fromPosition} → ${toPosition}</span></div><div><small>输入向量 x = E + P</small><strong>${fmt(xDelta)}</strong><span>逐维变化与位置向量变化相对应</span></div><p>两次结果使用同一 checkpoint 和同一文本；距离为 L₂。查看上方逐维表格可以核对各分量的具体变化。</p>`;
  }

  function render() {
    const trace = state.trace, token = current();
    if (!trace || !token) return;
    const tokens = list(trace.tokens), ids = list(trace.ids), positions = list(trace.positions);
    const id = Number(ids[state.index]);
    const pos = Number(positions[state.index] ?? state.index);
    const e = list(trace.token_vectors?.[state.index]);
    const p = list(trace.position_vectors?.[state.index]);
    const x = list(trace.combined?.[state.index]);
    const initial = initVector(state.index);
    const dim = Math.min(e.length, p.length, x.length);
    if (!dim || !Number.isInteger(id)) return;
    const count = tokens.length;
    $('em-step-number').textContent = String(state.index + 1).padStart(2, '0');
    $('em-step-total').textContent = `/ ${String(count).padStart(2, '0')}`;
    $('em-step-title').textContent = `词元「${token}」`;
    $('em-step-copy').textContent = `ID ${id} 对应词向量矩阵第 ${id} 行；当前使用的位置向量为 P[${pos}]。`;
    $('em-position-slider').max = String(Math.max(0, count - 1));
    $('em-position-slider').value = String(state.index);
    $('em-prev').disabled = state.index === 0;
    $('em-next').disabled = state.index >= count - 1;
    $('em-play').textContent = state.timer ? 'Ⅱ' : '▶';
    $('em-token-name').textContent = `${token}  →  ID ${id}  →  E[${id}] + P[${pos}]`;
    $('em-caption').textContent = `checkpoint · ${trace.vocab_size ?? '—'} 个词表项 · ${dim} 维 · ${state.index + 1}/${count}`;
    $('em-token-count').textContent = count;
    $('em-token-note').textContent = `有效词元 · ${trace.truncated ? '输入已按模型长度截断' : '未截断'}`;
    $('em-vocab-size').textContent = trace.vocab_size ?? '—';
    $('em-vector-dim').textContent = dim;
    $('em-dimension').textContent = `${dim} 维`;
    $('em-selected-id').textContent = id;
    $('em-selected-token').textContent = `词元 ${token}`;
    $('em-sequence').innerHTML = tokens.map((item, index) => `<button type="button" class="em-token ${index === state.index ? 'active' : ''} ${Number(ids[index]) === 1 ? 'unknown' : ''}" data-em-index="${index}" aria-pressed="${index === state.index}" title="${esc(item)} · ID ${esc(ids[index])} · 位置 ${esc(positions[index] ?? index)}"><span>${esc(item)}</span><small>ID ${esc(ids[index])} · pos ${esc(positions[index] ?? index)}</small></button>`).join('');
    renderInitialization(token, id, e, initial);
    $('em-vector-flow').innerHTML = `<div class="em-vector-card em-token-vector"><small>词向量 · E[${id}]</small><strong>${esc(token)}</strong><code>${e.slice(0,6).map(fmt).join('  ')}</code><span>词表索引 ${id} · 第 ${id} 行</span></div><div class="em-flow-op">+</div><div class="em-vector-card em-position-vector"><small>位置向量 · P[${pos}]</small><strong>pos ${pos}</strong><code>${p.slice(0,6).map(fmt).join('  ')}</code><span>可学习的位置参数</span></div><div class="em-flow-op">=</div><div class="em-vector-card em-combined-vector"><small>输入向量 · x = E + P</small><strong>${esc(token)} @ ${pos}</strong><code>${x.slice(0,6).map(fmt).join('  ')}</code><span>进入 Transformer Encoder</span></div>`;
    const limit = Math.min(dim, Number($('em-dimension-limit').value) || dim);
    const showInit = initial.length === e.length && initial.length > 0;
    $('em-table-head').innerHTML = showInit
      ? '<tr><th>维度</th><th>初始化 E₀[id]</th><th>训练后 E[id]</th><th>位置 P[pos]</th><th>输入 x = E + P</th></tr>'
      : '<tr><th>维度</th><th>词向量 E[id]</th><th>位置向量 P[pos]</th><th>输入 x = E + P</th></tr>';
    const cells = Array.from({length:limit}, (_, i) => `<tr><td>${i}</td>${showInit ? `<td>${fmt(initial[i])}</td>` : ''}<td>${fmt(e[i])}</td><td>${fmt(p[i])}</td><td>${fmt(x[i])}</td></tr>`).join('');
    $('em-dimension-rows').innerHTML = cells || `<tr><td colspan="${showInit ? 5 : 4}">未返回向量数据</td></tr>`;
    $('em-evidence-title').textContent = `${token} → ID ${id} → E[${id}]`;
    $('em-evidence-copy').textContent = `当前所选词元位于序列位置 ${pos}；核对 E[${id}] 的每一维与 P[${pos}] 相加得到的输入向量。`;
    $('em-evidence-grid').innerHTML = `<div><b>词元</b><strong>${esc(token)}</strong></div><div><b>词表 ID</b><strong>${id}</strong></div><div><b>位置 ID</b><strong>${pos}</strong></div><div><b>输入向量范数</b><strong>${fmt(Math.sqrt(x.reduce((sum, value) => sum + value * value, 0)))}</strong></div>`;
    $('em-lesson-sample').textContent = tokens.join(' · ');
    $('em-lesson-config').textContent = `维度 ${dim} · 词表 ${trace.vocab_size ?? '—'}`;
    $('em-lesson-id').textContent = `${token} → ${id}`;
    $('em-position-evidence').textContent = `E[${id}] 前 ${Math.min(6, dim)} 维：${e.slice(0,6).map(fmt).join(', ')}；P[${pos}]：${p.slice(0,6).map(fmt).join(', ')}。`;
    $('em-compare-position').max = String(Number(trace.model?.max_length ?? 48) - 1);
    if (state.compare) renderComparison();
    syncAgentControls();
  }

  async function fetchTrace(text, mode = $('em-position-mode').value, fixedPosition = Number($('em-fixed-position').value)) {
    const response = await fetch('/api/embedding/trace', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({text, position_mode: mode, fixed_position: fixedPosition})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Embedding 读取失败');
    if (!Array.isArray(result.tokens) || !result.tokens.length || !Array.isArray(result.ids)
      || !Array.isArray(result.token_vectors) || !Array.isArray(result.position_vectors) || !Array.isArray(result.combined)) {
      throw new Error('服务端未返回完整的 Embedding 查表证据。');
    }
    return result;
  }

  async function run(text = $('em-text').value) {
    const ticket = ++state.runTicket;
    stop();
    state.trace = null;
    clearComparison();
    invalidateAgent('正在读取新 trace；旧权重证据已清除。');
    $('em-error').hidden = true;
    $('em-run').disabled = true;
    $('em-run').textContent = '读取中…';
    try {
      const trace = await fetchTrace(text);
      if (ticket !== state.runTicket) return;
      state.trace = trace;
      state.index = 0;
      state.compare = null;
      setInitializationStatus(state.trace.initialization);
      $('em-compare-results').hidden = true;
      $('em-compare-status').textContent = '已就绪。选中一个词元并指定新位置，比较词向量、位置向量和输入向量。';
      $('em-result-note').textContent = `${state.trace.model?.name || '当前账号模型'} · ${state.trace.scope || 'checkpoint 权重'}`;
      render();
      $('em-agent-evidence').textContent = 'trace 已就绪。先写下预测，再读取当前词元的 checkpoint 数值。';
      $('em-agent-journal-status').textContent = 'trace 已就绪。先提交预测，再查看当前词元证据。';
    } catch (error) {
      if (ticket !== state.runTicket) return;
      $('em-error').hidden = false;
      $('em-error').textContent = error.message;
      $('em-agent-evidence').textContent = `trace 读取失败：${error.message}`;
      $('em-agent-journal-status').textContent = '当前没有可用 trace，请修正输入或稍后重试。';
    } finally {
      if (ticket === state.runTicket) { $('em-run').disabled = false; $('em-run').textContent = '读取真实权重'; syncAgentControls(); }
    }
  }

  async function compare() {
    if (!traceReady()) return;
    const button = $('em-compare-run'), status = $('em-compare-status');
    const source = state.trace, index = state.index, ticket = ++state.compareTicket;
    const position = Number($('em-compare-position').value);
    const max = Number(state.trace.model?.max_length ?? 48) - 1;
    if (!Number.isInteger(position) || position < 0 || position > max) {
      status.textContent = `位置需在 0–${max} 之间。`;
      return;
    }
    button.disabled = true;
    $('em-compare-results').hidden = true;
    status.textContent = '正在用同一文本、同一词表与权重重算…';
    try {
      const result = await fetchTrace(source.text, 'fixed', position);
      if (ticket !== state.compareTicket || state.trace !== source || state.index !== index || !traceReady()) return;
      state.compare = {trace: result, position};
      renderComparison();
      status.textContent = `已固定词元「${current()}」及 ID ${state.trace.ids[state.index]}，仅将它的位置改为 ${position}。`;
    } catch (error) {
      if (ticket === state.compareTicket) status.textContent = error.message;
    } finally {
      if (ticket === state.compareTicket) button.disabled = !traceReady();
    }
  }

  function selectIndex(index) {
    if (!state.trace) return;
    stop();
    const nextIndex = Math.max(0, Math.min(state.trace.tokens.length - 1, index));
    if (nextIndex !== state.index) { invalidateAgent('所选词元已变化。提交新预测后读取对应位置的证据。'); clearComparison(); }
    state.index = nextIndex;
    render();
  }

  $('em-run').addEventListener('click', () => run());
  $('em-example').addEventListener('click', () => {
    $('em-text').value = '虽然这家店的外观很好看，但是服务很差。';
    run();
  });
  $('em-position-mode').addEventListener('change', event => {
    cancelPendingRun();
    $('em-fixed-position-wrap').hidden = event.target.value !== 'fixed';
    invalidateAgent('位置模式已修改，请重新读取权重。'); clearComparison();
  });
  ['em-text','em-fixed-position'].forEach(id => $(id).addEventListener('input', () => { cancelPendingRun(); invalidateAgent('输入或位置已修改，请重新读取权重。'); clearComparison(); }));
  $('em-prev').addEventListener('click', () => selectIndex(state.index - 1));
  $('em-next').addEventListener('click', () => selectIndex(state.index + 1));
  $('em-position-slider').addEventListener('input', event => selectIndex(Number(event.target.value)));
  $('em-sequence').addEventListener('click', event => {
    const button = event.target.closest('[data-em-index]');
    if (button) selectIndex(Number(button.dataset.emIndex));
  });
  $('em-play').addEventListener('click', () => {
    if (!state.trace) return;
    if (state.timer) { stop(); render(); return; }
    if (state.index >= state.trace.tokens.length - 1) { invalidateAgent(); clearComparison(); state.index = 0; }
    state.timer = setInterval(() => {
      if (state.index >= state.trace.tokens.length - 1) { stop(); render(); return; }
      invalidateAgent(); clearComparison(); state.index++;
      render();
    }, 800);
    render();
  });
  $('em-dimension-limit').addEventListener('change', render);
  $('em-compare-run').addEventListener('click', compare);
  $('em-compare-position').addEventListener('input', () => clearComparison());
  document.querySelectorAll('[data-em-lesson]').forEach(button => button.addEventListener('click', () => selectAgentLesson(button.dataset.emLesson)));
  document.querySelectorAll('[data-em-agent-prompt]').forEach(button => button.addEventListener('click', () => {
    $('em-agent-question').value = button.dataset.emAgentPrompt;
    $('em-agent-question').focus();
  }));
  $('em-agent-hypothesis').addEventListener('input', () => {
    state.agentEvidence = null; $('em-agent-save').disabled = true;
    $('em-agent-journal-result').textContent = '';
    $('em-agent-evidence').textContent = '预测已修改，请重新提交后读取证据。';
    $('em-agent-journal-status').textContent = '先预测，再读取当前词元的真实权重。';
  });
  $('em-agent-inspect').addEventListener('click', () => {
    const hypothesis = $('em-agent-hypothesis').value.trim();
    if (hypothesis.length < 8) {
      $('em-agent-journal-status').textContent = '请写下至少 8 个字符的预测或待验证问题。';
      $('em-agent-hypothesis').focus(); return;
    }
    const evidence = selectedEvidence();
    if (!evidence) { $('em-agent-journal-status').textContent = '当前 trace 尚无有效向量，请重新读取权重。'; return; }
    state.agentEvidence = {evidence, index:state.index, lesson:state.lesson, trace:state.trace};
    state.agentHypothesis = hypothesis;
    renderAgentEvidence(evidence);
    $('em-agent-save').disabled = false;
    $('em-agent-journal-status').textContent = '证据已读取。结合具体数值解释你的观察。';
  });
  $('em-agent-save').addEventListener('click', () => {
    if (!traceReady() || !state.agentEvidence || state.agentEvidence.index !== state.index || state.agentEvidence.lesson !== state.lesson || state.agentEvidence.trace !== state.trace) return;
    const explanation = $('em-agent-reflection').value.trim();
    if (explanation.length < 12) {
      $('em-agent-journal-result').textContent = '请至少写 12 个字符，并指出一项具体读数。';
      $('em-agent-reflection').focus(); return;
    }
    const entries = journalEntries();
    entries.push({time:new Date().toLocaleString('zh-CN'), topic:state.lesson, text:state.trace.text, hypothesis:state.agentHypothesis, evidence:state.agentEvidence.evidence, reflection:explanation});
    try { if (!journalStorage.set(entries.slice(-8))) throw new Error('storage unavailable'); renderJournal(); $('em-agent-journal-result').textContent = '预测、数值证据与解释已保存在本机，仅当前账号可见。'; }
    catch { $('em-agent-journal-result').textContent = '浏览器存储不可用，请复制预测和解释自行保留。'; }
    if (state.agentConfigured) {
      sendAgent(`实验主题：${state.lesson}。我的预测：${state.agentHypothesis}\n观察后的解释：${explanation}\n请指出一项最需要核查的地方，并给出提示，不要替我写完整结论。`);
    } else {
      $('em-agent-journal-result').textContent += ' 实验导师未接入，本地实验仍可完成。';
    }
  });
  $('em-agent-form').addEventListener('submit', event => {
    event.preventDefault(); sendAgent($('em-agent-question').value);
  });
  $('em-agent-question').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); sendAgent(event.target.value); }
  });
  document.querySelectorAll('[data-em-jump]').forEach(button => button.addEventListener('click', () => {
    document.getElementById(button.dataset.emJump)?.scrollIntoView({behavior:'smooth', block:'start'});
  }));
  window.addEventListener('beforeunload', stop);
  function journalEntries() { const entries=journalStorage.get([]); return Array.isArray(entries) ? entries : []; }
  function renderJournal() {
    const entries=journalEntries();
    $('em-agent-saved').innerHTML=entries.length ? `<details><summary>已保存反思 · ${entries.length}</summary><div class="em-saved-list">${entries.slice().reverse().map(entry => `<article><small>${esc(entry.time)} · ${esc(entry.topic)} · ${esc(entry.text)}</small><p><b>预测</b> ${esc(entry.hypothesis)}</p><p><b>词元证据</b> ${esc(entry.evidence?.token)} · ID ${esc(entry.evidence?.token_id)} · 位置 ${esc(entry.evidence?.position)}</p><p><b>反思</b> ${esc(entry.reflection)}</p></article>`).join('')}</div></details>` : '';
  }
  window.NLPLearning.ready.then(renderJournal);
  selectAgentLesson('lookup');
  loadAgentStatus();
  run();
})();
