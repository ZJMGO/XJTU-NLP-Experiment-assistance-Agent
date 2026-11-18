(() => {
  const $ = id => document.getElementById(id);
  const state = {trace:null, index:0, timer:null, targetWord:'', lesson:'objectives', session:null,
    agentEvidence:null, agentHypothesis:'', agentConfigured:false, agentRequest:0, agentBusy:false, runTicket:0, compareTicket:0};
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const wordOf = value => typeof value === 'string' ? value : String(value?.word ?? value?.token ?? value?.text ?? '');
  const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const fmt = value => Number(value).toFixed(4);
  const list = value => Array.isArray(value) ? value : [];
  const stop = () => { if (state.timer) { clearInterval(state.timer); state.timer = null; } };
  const lessons = {
    objectives: {api:'cbow', goal:'核对同一窗口位置如何形成 CBOW 与 Skip-gram 两种方向相反的预测目标。',
      prediction:'当前中心词和周围词会分别构成哪些监督目标？',
      reflection:'引用当前样例中的中心词或上下文，解释两种目标的方向差异。',
      checklist:['CBOW 输入周围上下文并预测中心词。','Skip-gram 以中心词为条件，分别预测窗口内的上下文词。','两者共享位置与窗口，但训练目标方向不同。']},
    loss: {api:'comparison', goal:'观察当前设置下两种目标的损失首末值和变化幅度。',
      prediction:'增加训练轮数后，两种目标的损失会怎样变化？它们的绝对值能直接相比吗？',
      reflection:'用当前某一目标的首末损失支持解释，并说明损失不能证明什么。',
      checklist:['损失来自当前训练设置与小型词级语料。','先比较同一目标的前后变化。','CBOW 与 Skip-gram 的损失尺度不可直接当作模型优劣。']},
    neighbors: {api:'comparison', goal:'检查当前查询词在 CBOW 或 Skip-gram 向量空间中的局部近邻。',
      prediction:'当前查询词的近邻会体现怎样的共现关系？这个列表能否当作词典释义？',
      reflection:'引用一个近邻和它的相似度，并写出小语料带来的限制。',
      checklist:['近邻只在各自模型的向量空间内排序。','相似度反映当前训练样例中的共现结构。','小语料和随机初始化会让近邻不稳定。']},
    window: {api:'comparison', goal:'核对当前窗口大小如何影响上下文数量与两种目标的训练样本数。',
      prediction:'扩大窗口后，当前中心词的上下文数和全局样本数会怎样变化？',
      reflection:'引用当前窗口、样本计数或上下文数量解释你的预测。',
      checklist:['CBOW 每个有效中心位置形成一个目标样本。','Skip-gram 按每个上下文词展开目标样本。','窗口只改变纳入的局部上下文，其他配置应保持不变。']}
  };
  const modelData = (trace, kind) => {
    const model = trace.models?.[kind] || trace[kind] || {};
    return {
      samples: list(model.samples || trace.training_samples?.[kind] || trace[`${kind}_samples`]),
      losses: list(model.losses || trace.loss_history?.[kind] || trace[`${kind}_losses`]),
      neighbors: list(model.nearest_neighbors || trace.nearest_neighbors?.[kind] || trace[`${kind}_nearest_neighbors`])
    };
  };
  const contextOf = sample => list(sample?.context || sample?.context_words || sample?.context_tokens || sample?.contexts).map(wordOf).filter(Boolean);
  function playbackSamples(trace) {
    const aligned = list(trace.aligned_samples);
    if (aligned.length) return aligned;
    return modelData(trace, 'cbow').samples.map(sample => {
      const context = contextOf(sample);
      const center = wordOf(sample?.target ?? sample?.target_word ?? sample?.center);
      return {
        sentence_index: sample?.sentence_index,
        center_index: sample?.center_index,
        center,
        context,
        cbow_target: center,
        skipgram_contexts: context
      };
    });
  }
  function requestBody(windowSize, targetWord = '') {
    const body = {
      window: Number(windowSize),
      epochs: Number($('w2v-epochs').value),
      learning_rate: Number($('w2v-rate').value)
    };
    if (targetWord) body.target_word = targetWord;
    return body;
  }
  async function fetchTrace(windowSize, targetWord = '', settings = requestBody(windowSize, targetWord)) {
    const response = await fetch('/api/word2vec/trace', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(settings)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Word2Vec 训练失败');
    return result;
  }
  function vocabOf(trace) {
    const raw = trace.vocabulary || trace.tokenization?.vocabulary || trace.tokenization?.vocab || [];
    return [...new Set(list(raw).map(wordOf).filter(Boolean))];
  }
  function sentencesOf(trace) {
    const raw = trace.corpus?.sentences || trace.tokenization?.sentences || [];
    return list(raw).map(sentence => Array.isArray(sentence) ? sentence.map(wordOf).filter(Boolean) : String(sentence).trim().split(/\s+/).filter(Boolean)).filter(sentence => sentence.length);
  }
  function fillQueries(trace) {
    const vocabulary = vocabOf(trace);
    const requested = trace.target_word || trace.targetWord || state.targetWord || vocabulary[0] || '';
    state.targetWord = requested;
    ['w2v-cbow-query','w2v-skipgram-query'].forEach(id => {
      const select = $(id);
      const options = vocabulary.length ? vocabulary : requested ? [requested] : [];
      select.innerHTML = options.map(word => `<option value="${esc(word)}">${esc(word)}</option>`).join('');
      select.value = options.includes(requested) ? requested : (options[0] || '');
    });
  }
  function sampleCount(trace, kind, samples) {
    const value = trace.training_sample_count?.[kind] ?? trace.training_samples_count?.[kind];
    return value ?? samples.length;
  }
  function lossValues(values) {
    return values.map(item => typeof item === 'number' ? item : num(item?.loss ?? item?.value ?? item?.mean_loss)).filter(Number.isFinite);
  }
  const currentSample = () => state.trace ? (playbackSamples(state.trace)[state.index] || null) : null;
  const currentWindow = trace => Number(trace?.context_window ?? trace?.window ?? trace?.hyperparameters?.window ?? 2);
  const traceReady = () => Boolean(state.trace && currentSample() && Number($('w2v-window').value) === currentWindow(state.trace)
    && Number($('w2v-epochs').value) === Number(state.trace.epochs ?? state.trace.hyperparameters?.epochs)
    && Number($('w2v-rate').value) === Number(state.trace.learning_rate ?? state.trace.hyperparameters?.learning_rate));
  function clearComparison(message = '条件已变化，请重新运行窗口对照。') {
    state.compareTicket++; $('w2v-compare-results').hidden = true; $('w2v-compare-status').textContent = message;
    $('w2v-compare-run').disabled = !traceReady();
  }
  function cancelPendingRun() {
    state.runTicket++;
    $('w2v-run').disabled = false;
    $('w2v-run').textContent = '训练并对照';
  }
  function invalidateAgent(reason = '当前样例或实验主题已变化，请重新提交预测并读取证据。') {
    state.agentRequest++; state.agentBusy = false; state.session = null; state.agentEvidence = null; state.agentHypothesis = '';
    $('w2v-agent-reflection').value = '';
    $('w2v-agent-save').disabled = true;
    $('w2v-agent-journal-result').textContent = '';
    $('w2v-agent-evidence').textContent = reason;
    $('w2v-agent-journal-status').textContent = state.trace ? '先写下预测，再读取当前训练证据。' : '等待当前语料的训练 trace。';
    syncAgentControls();
  }
  function syncAgentControls() {
    const ready = traceReady();
    $('w2v-agent-inspect').disabled = !ready;
    $('w2v-agent-send').disabled = !ready || !state.agentConfigured || state.agentBusy;
    $('w2v-agent-save').disabled = !ready || !state.agentEvidence || state.agentEvidence.index !== state.index || state.agentEvidence.lesson !== state.lesson || state.agentEvidence.trace !== state.trace;
    $('w2v-compare-run').disabled = !ready;
  }
  function compactEvidence() {
    const trace = state.trace, sample = currentSample();
    if (!traceReady()) return null;
    const cbow = modelData(trace, 'cbow'), skipgram = modelData(trace, 'skipgram');
    const summarizeLoss = values => {
      const data = lossValues(values);
      return data.length ? {first:data[0], last:data[data.length - 1], change:Number((data[data.length - 1] - data[0]).toFixed(6))} : null;
    };
    const window = currentWindow(trace);
    const base = {
      window, epochs:Number(trace.epochs ?? trace.hyperparameters?.epochs ?? $('w2v-epochs').value),
      learning_rate:Number(trace.learning_rate ?? trace.hyperparameters?.learning_rate ?? $('w2v-rate').value),
      sample_index:state.index + 1, visible_sample_count:playbackSamples(trace).length,
      cbow_sample_count:sampleCount(trace, 'cbow', cbow.samples),
      skipgram_sample_count:sampleCount(trace, 'skipgram', skipgram.samples)
    };
    const center = wordOf(sample.center ?? sample.cbow_target);
    const context = list(sample.context).map(wordOf).filter(Boolean).slice(0,8);
    if (state.lesson === 'objectives') return {
      ...base, center, context, cbow_target:wordOf(sample.cbow_target) || center,
      skipgram_targets:list(sample.skipgram_contexts).map(wordOf).filter(Boolean).slice(0,8),
      objective:{cbow:'上下文 → 中心词', skipgram:'中心词 → 每个上下文词'}
    };
    if (state.lesson === 'loss') return {
      ...base, cbow_loss:summarizeLoss(cbow.losses), skipgram_loss:summarizeLoss(skipgram.losses),
      limitation:'分别比较同一目标的训练变化；两种目标的损失量纲不能用于直接排名。'
    };
    if (state.lesson === 'neighbors') {
      const query = state.targetWord || trace.target_word || '';
      const neighbors = data => list(data.neighbors).slice(0,3).map(item => ({word:wordOf(item), similarity:num(item.similarity ?? item.score)}));
      return { ...base, query_word:query, cbow_neighbors:neighbors(cbow), skipgram_neighbors:neighbors(skipgram),
        limitation:'近邻反映当前小语料与训练设置下的向量关系，不是词典释义。' };
    }
    return { ...base, center, context, cbow_loss:summarizeLoss(cbow.losses), skipgram_loss:summarizeLoss(skipgram.losses),
      limitation:'窗口改变局部上下文；小语料结果不能直接推广到一般语言使用。' };
  }
  function evidenceText(evidence) {
    if (!evidence) return '';
    const sample = `中心词「${evidence.center || '—'}」，上下文「${list(evidence.context).join('、') || '无'}」`;
    if (state.lesson === 'neighbors') return `Word2Vec 近邻实验：查询词「${evidence.query_word || '—'}」，窗口 ±${evidence.window}。`;
    if (state.lesson === 'loss') return `Word2Vec 损失轨迹实验，窗口 ±${evidence.window}，${evidence.epochs} 轮。`;
    if (state.lesson === 'window') return `Word2Vec 窗口影响实验，${sample}，当前窗口 ±${evidence.window}。`;
    return `Word2Vec 训练目标样例：${sample}，窗口 ±${evidence.window}。`;
  }
  function renderAgentEvidence(evidence) {
    const row = (label, value) => `<div><b>${esc(label)}</b><strong>${esc(value)}</strong></div>`;
    const loss = item => item ? `${fmt(item.first)} → ${fmt(item.last)} (${item.change > 0 ? '+' : ''}${fmt(item.change)})` : '无损失轨迹';
    let rows = [];
    if (state.lesson === 'objectives') {
      rows = [row('中心词', evidence.center || '—'), row('窗口上下文', list(evidence.context).join(' · ') || '无'),
        row('CBOW 目标', evidence.cbow_target || '—'), row('Skip-gram 目标数', list(evidence.skipgram_targets).length)];
    } else if (state.lesson === 'loss') {
      rows = [row('训练轮数', evidence.epochs), row('CBOW 首轮 → 末轮', loss(evidence.cbow_loss)), row('Skip-gram 首轮 → 末轮', loss(evidence.skipgram_loss)), row('损失比较', '按目标分别观察')];
    } else if (state.lesson === 'neighbors') {
      const format = items => list(items).map(item => `${wordOf(item)} (${fmt(num(item.similarity))})`).join(' · ') || '无近邻';
      rows = [row('查询词', evidence.query_word || '—'), row('CBOW 前三近邻', format(evidence.cbow_neighbors)), row('Skip-gram 前三近邻', format(evidence.skipgram_neighbors))];
    } else {
      rows = [row('当前窗口', `±${evidence.window}`), row('中心词', evidence.center || '—'),
        row('上下文数量', list(evidence.context).length), row('CBOW / Skip-gram 样本', `${evidence.cbow_sample_count} / ${evidence.skipgram_sample_count}`)];
    }
    $('w2v-agent-evidence').innerHTML = `<div class="evidence-metrics">${rows.join('')}</div><p class="evidence-note">取自当前本地 trace；只展示本主题相关的摘要，不上传完整语料或训练轨迹。</p>`;
  }
  async function postAgent(message) {
    const evidence = compactEvidence();
    if (!evidence) throw new Error('当前没有可用的 Word2Vec 训练证据，请重新运行训练。');
    const payload = {
      model:'word2vec', lesson:lessons[state.lesson].api, text:evidenceText(evidence).slice(0,240),
      query_index:state.index, settings:{window:evidence.window, epochs:evidence.epochs, learning_rate:evidence.learning_rate, target_word:state.targetWord},
      evidence, message:String(message).trim(), session_id:state.session
    };
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).byteLength > 7800) throw new Error('本次问题与证据过长，请缩短问题后重试。');
    const response = await fetch('/api/evidence/agent', {method:'POST', headers:{'Content-Type':'application/json'}, body});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'NLP WhyLab Agent 暂时无法回答。');
    return result;
  }
  function agentMessage(role, content) {
    const item = document.createElement('div'); item.className = `agent-message ${role}`;
    const label = document.createElement('small'); label.textContent = role === 'user' ? '你' : 'NLP WhyLab Agent';
    const paragraph = document.createElement('p'); paragraph.textContent = content;
    item.append(label, paragraph); $('w2v-agent-thread').appendChild(item);
    $('w2v-agent-thread').scrollTop = $('w2v-agent-thread').scrollHeight;
  }
  async function sendAgent(message) {
    const question = String(message || '').trim();
    if (!question || !traceReady() || !state.agentConfigured || state.agentBusy) return;
    state.agentBusy = true;
    const ticket = ++state.agentRequest, index = state.index, lesson = state.lesson, trace = state.trace;
    agentMessage('user', question); $('w2v-agent-question').value = '';
    syncAgentControls(); $('w2v-agent-send').disabled = true;
    try {
      const result = await postAgent(question);
      if (ticket !== state.agentRequest || state.index !== index || state.lesson !== lesson || state.trace !== trace) return;
      state.session = result.session_id || state.session;
      agentMessage('assistant', result.reply || 'Agent 未返回文本回复。');
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
    } catch (error) {
      if (ticket === state.agentRequest) agentMessage('assistant', error.message);
    } finally { if (ticket === state.agentRequest) { state.agentBusy = false; syncAgentControls(); } }
  }
  function selectAgentLesson(lesson) {
    if (!lessons[lesson]) return;
    state.lesson = lesson;
    const info = lessons[lesson];
    $('w2v-agent-goal').textContent = info.goal;
    $('w2v-agent-prediction-prompt').textContent = info.prediction;
    $('w2v-agent-reflection-prompt').textContent = info.reflection;
    $('w2v-agent-checklist').replaceChildren(...info.checklist.map(line => {
      const item = document.createElement('li'); item.textContent = line; return item;
    }));
    document.querySelectorAll('[data-w2v-lesson]').forEach(button => {
      const active = button.dataset.w2vLesson === lesson;
      button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
    });
    invalidateAgent('实验主题已切换。提交当前预测后读取对应的局部证据。');
  }
  async function loadAgentStatus() {
    try {
      const response = await fetch('/api/agent/status');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '读取 Agent 状态失败');
      state.agentConfigured = Boolean(result.configured);
      $('w2v-agent-status').textContent = state.agentConfigured ? '模型已接入 · 可提问' : '服务端未接入模型 · 可查看本地证据';
      $('w2v-agent-status').classList.toggle('offline', !state.agentConfigured);
    } catch (error) {
      $('w2v-agent-status').textContent = `Agent 状态不可用 · ${error.message}`;
      $('w2v-agent-status').classList.add('offline');
    }
    syncAgentControls();
  }
  function chartMarkup(values, kind) {
    const losses = lossValues(values);
    if (!losses.length) return '<div class="w2v-chart-empty">训练后显示损失轨迹</div>';
    const width = 560, height = 155, left = 34, right = 14, top = 12, bottom = 25;
    const low = Math.min(...losses), high = Math.max(...losses);
    const span = Math.max(high - low, Math.abs(high) * .08, .0001);
    const points = losses.map((loss, index) => {
      const x = left + (losses.length === 1 ? (width - left - right) / 2 : index * (width - left - right) / (losses.length - 1));
      const y = top + (high - loss) / span * (height - top - bottom);
      return [x, y];
    });
    const polyline = points.map(point => point.map(value => value.toFixed(1)).join(',')).join(' ');
    const circles = points.length <= 22 ? points.map(([x,y], index) => `<circle class="w2v-chart-point" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3"><title>第 ${index+1} 轮 · loss ${fmt(losses[index])}</title></circle>`).join('') : '';
    const final = losses[losses.length - 1];
    return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${kind === 'cbow' ? 'CBOW' : 'Skip-gram'} 损失从 ${fmt(losses[0])} 变化到 ${fmt(final)}"><line class="w2v-chart-grid" x1="${left}" y1="${top}" x2="${width-right}" y2="${top}"/><line class="w2v-chart-grid" x1="${left}" y1="${(height+top-bottom)/2}" x2="${width-right}" y2="${(height+top-bottom)/2}"/><line class="w2v-chart-grid" x1="${left}" y1="${height-bottom}" x2="${width-right}" y2="${height-bottom}"/><polyline class="w2v-chart-line" points="${polyline}"/>${circles}<text class="w2v-chart-label" x="${left}" y="${height-5}">第 1 轮</text><text class="w2v-chart-label" text-anchor="end" x="${width-right}" y="${height-5}">第 ${losses.length} 轮</text><text class="w2v-chart-label" x="2" y="${top+3}">${fmt(high)}</text><text class="w2v-chart-label" x="2" y="${height-bottom}">${fmt(low)}</text></svg>`;
  }
  function renderNeighbors(kind, trace) {
    const data = modelData(trace, kind);
    const rows = data.neighbors.filter(item => wordOf(item)).slice(0,8);
    const box = $(`w2v-${kind}-neighbors`);
    if (!rows.length) { box.innerHTML = '<p>当前词在训练词表外，或没有返回近邻。</p>'; return; }
    const scores = rows.map(item => num(item.similarity ?? item.score));
    box.innerHTML = '<p>余弦相似度 · 固定范围 −1 至 +1，中线为 0</p>' + rows.map((item,index) => {
      const score = scores[index];
      const cosine = Math.max(-1, Math.min(1, score));
      const width = Math.abs(cosine) * 50, left = cosine < 0 ? 50 - width : 50;
      return `<div class="w2v-neighbor-row"><span class="w2v-neighbor-word" title="${esc(wordOf(item))}">${esc(wordOf(item))}</span><span class="w2v-neighbor-track" style="position:relative" role="img" aria-label="余弦相似度 ${fmt(score)}，范围负一至正一"><i style="position:absolute;left:${left.toFixed(1)}%;width:${width.toFixed(1)}%;min-width:0"></i><span aria-hidden="true" style="position:absolute;left:50%;top:0;height:100%;border-left:1px solid #7d9298"></span></span><span class="w2v-neighbor-score">${fmt(score)}</span></div>`;
    }).join('');
  }
  function sampleMarkup(kind, sample) {
    const context = list(sample?.context).map(wordOf).filter(Boolean);
    const center = wordOf(sample?.center ?? sample?.cbow_target);
    if (kind === 'cbow') {
      const target = wordOf(sample?.cbow_target) || center;
      return `<div class="w2v-example-line"><small>上下文输入</small>${context.map(word => `<span class="w2v-example-chip">${esc(word)}</span>`).join('<span class="w2v-example-arrow">+</span>')}<span class="w2v-example-arrow">→</span><span class="w2v-example-chip target">${esc(target || '中心词')}</span></div><div class="w2v-example-line"><small>预测目标</small><span class="w2v-example-chip target">${esc(target || '—')}</span></div>`;
    }
    const targets = list(sample?.skipgram_contexts).map(wordOf).filter(Boolean);
    return `<div class="w2v-example-line"><small>中心词输入</small><span class="w2v-example-chip center">${esc(center || '—')}</span><span class="w2v-example-arrow">→</span><span class="w2v-example-chip target">${targets.length} 个周围词</span></div><div class="w2v-example-line"><small>分别预测的上下文目标</small>${targets.map(word => `<span class="w2v-example-chip target">${esc(word)}</span>`).join('') || '<span class="w2v-example-chip">当前窗口无目标词</span>'}</div>`;
  }
  function renderPlayback() {
    const trace = state.trace;
    if (!trace) return;
    const samples = playbackSamples(trace);
    const total = Math.max(samples.length, 1);
    state.index = Math.min(state.index, total - 1);
    const sample = samples[state.index] || {};
    const center = wordOf(sample.center ?? sample.cbow_target);
    const context = list(sample.context).map(wordOf).filter(Boolean);
    const sentence = sentencesOf(trace)[Number(sample.sentence_index)] || [];
    const centerIndex = Number(sample.center_index);
    const windowSize = trace.context_window ?? trace.window ?? trace.hyperparameters?.window ?? 2;
    let sequence;
    if (Number.isInteger(centerIndex) && sentence.length && Number.isInteger(Number(sample.sentence_index))) {
      const vocabulary = new Set(vocabOf(trace));
      const start = Math.max(0, centerIndex - windowSize);
      const end = Math.min(sentence.length, centerIndex + windowSize + 1);
      sequence = sentence.slice(start, end).map((word, offset) => ({ word, position:start + offset }))
        .filter(token => token.position === centerIndex || vocabulary.has(token.word));
    } else {
      sequence = [...context.map(word => ({word, center:false})), {word:center, center:true}];
    }
    const cbowSample = {...sample, center, cbow_target:wordOf(sample.cbow_target) || center};
    const skipSample = {...sample, center, skipgram_contexts:list(sample.skipgram_contexts).length ? sample.skipgram_contexts : context};
    const appliedIndex = state.index + 1;
    const isLast = state.index >= total - 1;

    $('w2v-step-number').textContent = String(appliedIndex).padStart(2,'0');
    $('w2v-step-total').textContent = `/ ${String(total).padStart(2,'0')}`;
    $('w2v-step-title').textContent = center ? `中心词：${center}` : '当前训练样例';
    $('w2v-step-copy').textContent = `同一窗口 ±${windowSize}：CBOW 从上下文预测中心词，Skip-gram 从中心词预测周围词。`;
    $('w2v-position').max = String(total - 1);
    $('w2v-position').value = String(state.index);
    $('w2v-prev').disabled = state.index === 0;
    $('w2v-next').disabled = isLast;
    $('w2v-play').textContent = state.timer ? 'Ⅱ' : '▶';
    $('w2v-center-word').textContent = center || '等待训练';
    $('w2v-sample-caption').textContent = `词级窗口 ±${windowSize} · 样例 ${appliedIndex}/${total}`;
    let contextOrdinal = 0;
    $('w2v-sequence').innerHTML = center ? sequence.map(token => {
      const isCenter = token.center ?? token.position === centerIndex;
      const label = isCenter ? 'center' : `context ${++contextOrdinal}`;
      return `<span class="w2v-token ${isCenter ? 'center' : 'context'}"><span>${esc(token.word)}</span><small>${label}</small></span>`;
    }).join('') : '<span class="w2v-sequence-empty">当前没有可展示的训练样例。</span>';
    $('w2v-cbow-sample').innerHTML = sampleMarkup('cbow', cbowSample);
    $('w2v-skipgram-sample').innerHTML = sampleMarkup('skipgram', skipSample);
    const hasPosition = Number.isInteger(Number(sample.sentence_index)) && Number.isInteger(Number(sample.center_index));
    const positionLabel = hasPosition ? `${Number(sample.sentence_index) + 1}:${Number(sample.center_index) + 1}` : '当前样例';
    $('w2v-sample-foot').textContent = `语料位置 ${positionLabel} · 相同窗口 ±${windowSize}；Skip-gram 将 ${list(skipSample.skipgram_contexts).length} 个上下文词展开为预测目标。`;
    $('w2v-lesson-sample').textContent = center ? `当前中心词“${center}”，窗口上下文为：${context.join('、') || '无'}。` : '等待训练样例。';
  }
  function render() {
    const trace = state.trace;
    if (!trace) return;
    const cbow = modelData(trace, 'cbow'), skipgram = modelData(trace, 'skipgram');
    const vocabulary = vocabOf(trace);
    const tokenCount = trace.corpus?.token_count ?? trace.corpus?.tokens_count ?? trace.tokenization?.token_count ?? sentencesOf(trace).reduce((sum,sentence)=>sum+sentence.length,0);
    const sentenceCount = trace.corpus?.sentence_count ?? sentencesOf(trace).length;
    const windowSize = trace.context_window ?? trace.window ?? trace.hyperparameters?.window ?? 2;
    const epochs = trace.epochs ?? trace.hyperparameters?.epochs ?? $('w2v-epochs').value;
    const rate = trace.learning_rate ?? trace.hyperparameters?.learning_rate ?? $('w2v-rate').value;
    const cbowCount = sampleCount(trace, 'cbow', cbow.samples);
    const skipCount = sampleCount(trace, 'skipgram', skipgram.samples);

    $('w2v-vocab-size').textContent = vocabulary.length || trace.vocabulary_size || '—';
    $('w2v-corpus-note').textContent = `${sentenceCount} 句 · CCSD 均衡抽样`;
    $('w2v-text').value = sentencesOf(trace).slice(0,8).map(sentence=>sentence.join(' ')).join(' / ');
    $('w2v-token-count').textContent = tokenCount || '—';
    $('w2v-token-note').textContent = `${sentenceCount} 句 · jieba 词级切分`;
    $('w2v-summary-vocab').textContent = vocabulary.length || trace.vocabulary_size || '—';
    $('w2v-vocab-note').textContent = `min_count = ${trace.min_count ?? trace.hyperparameters?.min_count ?? 2}`;
    $('w2v-summary-window').textContent = `±${windowSize}`;
    $('w2v-sample-count').textContent = `${cbowCount} / ${skipCount}`;
    $('w2v-sample-note').textContent = `CBOW / Skip-gram 样本数`;

    const cbowLosses = lossValues(cbow.losses), skipLosses = lossValues(skipgram.losses);
    $('w2v-cbow-chart').innerHTML = chartMarkup(cbowLosses, 'cbow');
    $('w2v-skipgram-chart').innerHTML = chartMarkup(skipLosses, 'skipgram');
    $('w2v-cbow-loss-note').textContent = cbowLosses.length ? `末轮 ${fmt(cbowLosses.at(-1))}` : '等待训练';
    $('w2v-skipgram-loss-note').textContent = skipLosses.length ? `末轮 ${fmt(skipLosses.at(-1))}` : '等待训练';
    renderNeighbors('cbow', trace);
    renderNeighbors('skipgram', trace);
    fillQueries(trace);
    $('w2v-lesson-config').textContent = `±${windowSize} 窗口 · ${epochs} 轮 · 学习率 ${rate}`;
    $('w2v-lesson-corpus').textContent = `CCSD 均衡抽样 · ${sentenceCount} 句 · ${vocabulary.length} 个词`;
    renderPlayback();
    syncAgentControls();
  }
  async function run({windowSize = $('w2v-window').value, targetWord = state.targetWord, button = $('w2v-run')} = {}) {
    const ticket = ++state.runTicket;
    stop();
    invalidateAgent('正在读取新训练 trace；旧实验依据已清除。');
    state.trace = null;
    clearComparison(); syncAgentControls();
    $('w2v-error').hidden = true;
    button.disabled = true;
    if (button === $('w2v-run')) button.textContent = '训练中…';
    try {
      const trace = await fetchTrace(windowSize, targetWord);
      if (ticket !== state.runTicket) return;
      state.trace = trace;
      state.targetWord = trace.target_word || targetWord || '';
      state.index = Math.min(state.index, playbackSamples(trace).length - 1);
      if (state.index < 0) state.index = 0;
      render();
      $('w2v-agent-journal-status').textContent = '训练 trace 已就绪。先提交预测，再读取当前主题证据。';
    } catch (error) {
      if (ticket === state.runTicket) {
        $('w2v-error').hidden = false;
        $('w2v-error').textContent = error.message;
        $('w2v-vocab-size').textContent = '训练失败';
        $('w2v-agent-journal-status').textContent = '训练失败，当前没有可读取的实验依据。';
      }
    } finally {
      if (ticket === state.runTicket) {
        button.disabled = false;
        if (button === $('w2v-run')) button.textContent = '训练并对照';
        syncAgentControls();
      }
    }
  }
  function selectSample(index) {
    if (!state.trace) return;
    const total = Math.max(playbackSamples(state.trace).length, 1);
    const next = Math.max(0, Math.min(total - 1, Number(index) || 0));
    if (next !== state.index) invalidateAgent('训练样例已变化。提交当前预测后读取新的局部证据。');
    state.index = next;
    render();
  }
  function move(delta) {
    if (!state.trace) return;
    stop();
    selectSample(state.index + delta);
  }
  async function compare() {
    if (!traceReady()) return;
    const button = $('w2v-compare-run'), status = $('w2v-compare-status'), results = $('w2v-compare-results');
    const source = state.trace, ticket = ++state.compareTicket;
    button.disabled = true;
    results.hidden = true;
    status.textContent = '正在使用相同 CCSD 语料重新训练…';
    try {
      const windowSize = Number($('w2v-compare-window').value);
      const settings = {window:windowSize, epochs:Number(source.epochs ?? source.hyperparameters?.epochs), learning_rate:Number(source.learning_rate ?? source.hyperparameters?.learning_rate), target_word:state.targetWord};
      const comparison = await fetchTrace(windowSize, state.targetWord, settings);
      if (ticket !== state.compareTicket || state.trace !== source || !traceReady()) return;
      const currentCbow = modelData(source,'cbow'), currentSkip = modelData(source,'skipgram');
      const otherCbow = modelData(comparison,'cbow'), otherSkip = modelData(comparison,'skipgram');
      const last = values => lossValues(values).at(-1);
      const currentWindow = state.trace.context_window ?? state.trace.window ?? $('w2v-window').value;
      results.innerHTML = `<div><small>当前窗口 ±${esc(currentWindow)}</small><strong>CBOW ${fmt(last(currentCbow.losses) ?? 0)} · Skip-gram ${fmt(last(currentSkip.losses) ?? 0)}</strong><span>样本数 ${sampleCount(state.trace,'cbow',currentCbow.samples)} / ${sampleCount(state.trace,'skipgram',currentSkip.samples)}</span></div><div><small>对照窗口 ±${windowSize}</small><strong>CBOW ${fmt(last(otherCbow.losses) ?? 0)} · Skip-gram ${fmt(last(otherSkip.losses) ?? 0)}</strong><span>样本数 ${sampleCount(comparison,'cbow',otherCbow.samples)} / ${sampleCount(comparison,'skipgram',otherSkip.samples)}</span></div><p>CCSD 语料、jieba 分词、训练轮数和学习率保持一致，只调整窗口；两种目标的损失尺度不同，请分别比较各自变化。</p>`;
      results.hidden = false;
      status.textContent = '窗口对照完成。';
    } catch (error) {
      if (ticket === state.compareTicket) status.textContent = error.message;
    } finally {
      if (ticket === state.compareTicket) button.disabled = !traceReady();
    }
  }
  $('w2v-run').addEventListener('click',()=>run({windowSize:$('w2v-window').value}));
  $('w2v-prev').addEventListener('click',()=>move(-1));
  $('w2v-next').addEventListener('click',()=>move(1));
  $('w2v-position').addEventListener('input',event=>{stop();selectSample(Number(event.target.value))});
  $('w2v-play').addEventListener('click',()=>{
    if (!state.trace) return;
    if (state.timer) { stop(); render(); return; }
    const total = Math.max(playbackSamples(state.trace).length, 1);
    if (state.index >= total - 1) { invalidateAgent(); state.index = 0; }
    state.timer = setInterval(()=>{if(state.index>=total-1){stop();render();return}selectSample(state.index + 1)},1050);
    render();
  });
  ['w2v-cbow-query','w2v-skipgram-query'].forEach(id=>$(id).addEventListener('change',event=>{
    if (!event.target.value || event.target.value === state.targetWord) return;
    state.targetWord = event.target.value;
    run({windowSize:$('w2v-window').value,targetWord:state.targetWord});
  }));
  $('w2v-compare-run').addEventListener('click',compare);
  ['w2v-window','w2v-epochs','w2v-rate'].forEach(id => $(id).addEventListener('change', () => { cancelPendingRun(); invalidateAgent('训练设置已修改，请重新训练后读取证据。'); clearComparison(); }));
  $('w2v-compare-window').addEventListener('change', () => clearComparison());
  document.querySelectorAll('[data-w2v-lesson]').forEach(button => button.addEventListener('click', () => selectAgentLesson(button.dataset.w2vLesson)));
  document.querySelectorAll('[data-w2v-agent-prompt]').forEach(button => button.addEventListener('click', () => {
    $('w2v-agent-question').value = button.dataset.w2vAgentPrompt;
    $('w2v-agent-question').focus();
  }));
  $('w2v-agent-hypothesis').addEventListener('input', () => {
    state.agentEvidence = null; $('w2v-agent-save').disabled = true;
    $('w2v-agent-journal-result').textContent = '';
    $('w2v-agent-evidence').textContent = '预测已修改，请重新提交后读取证据。';
    $('w2v-agent-journal-status').textContent = '先预测，再读取当前本地训练证据。';
  });
  $('w2v-agent-inspect').addEventListener('click', () => {
    const hypothesis = $('w2v-agent-hypothesis').value.trim();
    if (hypothesis.length < 8) {
      $('w2v-agent-journal-status').textContent = '请写下至少 8 个字符的预测或待验证问题。';
      $('w2v-agent-hypothesis').focus(); return;
    }
    const evidence = compactEvidence();
    if (!evidence) { $('w2v-agent-journal-status').textContent = '当前训练 trace 尚无有效证据，请重新训练。'; return; }
    state.agentEvidence = {evidence, index:state.index, lesson:state.lesson, trace:state.trace};
    state.agentHypothesis = hypothesis;
    renderAgentEvidence(evidence);
    $('w2v-agent-save').disabled = false;
    $('w2v-agent-journal-status').textContent = '证据已读取。结合具体样例、损失或近邻写下解释。';
  });
  $('w2v-agent-save').addEventListener('click', () => {
    if (!traceReady() || !state.agentEvidence || state.agentEvidence.index !== state.index || state.agentEvidence.lesson !== state.lesson || state.agentEvidence.trace !== state.trace) return;
    const explanation = $('w2v-agent-reflection').value.trim();
    if (explanation.length < 12) {
      $('w2v-agent-journal-result').textContent = '请至少写 12 个字符，并引用一项具体证据。';
      $('w2v-agent-reflection').focus(); return;
    }
    const entries = journalEntries();
    entries.push({time:new Date().toLocaleString('zh-CN'), topic:state.lesson, hypothesis:state.agentHypothesis, evidence:state.agentEvidence.evidence, reflection:explanation});
    try { localStorage.setItem('yuzheng-word2vec-reflections', JSON.stringify(entries.slice(-8))); renderJournal(); $('w2v-agent-journal-result').textContent = '预测、数值证据与解释已保存在本机浏览器。'; }
    catch { $('w2v-agent-journal-result').textContent = '浏览器存储不可用，请复制预测和解释自行保留。'; }
    if (state.agentConfigured) {
      sendAgent(`实验主题：${state.lesson}。我的预测：${state.agentHypothesis}\n观察后的解释：${explanation}\n请指出一项最需要核查的地方，并给出提示，不要替我写完整结论。`);
    } else {
      $('w2v-agent-journal-result').textContent += ' Agent 未接入，本地实验仍可完成。';
    }
  });
  $('w2v-agent-form').addEventListener('submit', event => {
    event.preventDefault(); sendAgent($('w2v-agent-question').value);
  });
  $('w2v-agent-question').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); sendAgent(event.target.value); }
  });
  document.querySelectorAll('[data-w2v-jump]').forEach(button=>button.addEventListener('click',()=>document.getElementById(button.dataset.w2vJump)?.scrollIntoView({behavior:'smooth',block:'start'})));
  function journalEntries() { try { const entries=JSON.parse(localStorage.getItem('yuzheng-word2vec-reflections') || '[]'); return Array.isArray(entries) ? entries : []; } catch { return []; } }
  function renderJournal() {
    const entries=journalEntries();
    $('w2v-agent-saved').innerHTML=entries.length
      ? `<details><summary>已保存反思 · ${entries.length}</summary><div class="w2v-saved-list">${entries.slice().reverse().map(entry=>`<article><small>${esc(entry.time)} · ${esc(entry.topic)}</small><p><b>预测</b> ${esc(entry.hypothesis)}</p><p><b>证据</b> 窗口 ±${esc(entry.evidence?.window)} · ${esc(entry.evidence?.epochs)} 轮</p><p><b>反思</b> ${esc(entry.reflection)}</p></article>`).join('')}</div></details>`
      : '';
  }
  renderJournal(); selectAgentLesson('objectives');
  loadAgentStatus();
  run({windowSize:$('w2v-window').value,targetWord:''});
})();
