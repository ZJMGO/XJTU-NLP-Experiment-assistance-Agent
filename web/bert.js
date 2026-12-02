(() => {
  const $ = id => document.getElementById(id);
  const state = {trace:null, request:0, busy:false, query:0, hiddenLayer:12,
    experiment:null, experimentRequest:0, experimentBusy:false, agentConfigured:false,
    agentBusy:false, agentSession:null, agentRequest:0};
  const MAX_SEQUENCE_TOKENS = 48;
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const list = value => Array.isArray(value) ? value : [];
  const fmt = value => Number.isFinite(Number(value)) ? Number(value).toFixed(3) : '—';
  const pct = value => `${(Number(value) * 100).toFixed(2)}%`;
  function signedBar(number, maxAbs) {
    const percent = Math.abs(number) / maxAbs * 50;
    return `<span aria-hidden="true" class="bert-signed-plot"><i class="${number < 0 ? 'negative' : 'positive'}" style="height:${percent}%"></i></span>`;
  }

  function initSelectors() {
    $('bert-layer').innerHTML = Array.from({length:12}, (_,index) => `<option value="${index + 1}"${index === 11 ? ' selected' : ''}>第 ${index + 1} 层</option>`).join('');
    $('bert-head').innerHTML = Array.from({length:12}, (_,index) => `<option value="${index}"${index === 0 ? ' selected' : ''}>头 ${index + 1}</option>`).join('');
    $('bert-layer-stack').innerHTML = Array.from({length:12}, (_,index) => `<span data-layer-stack="${index + 1}" title="第 ${index + 1} 层">${index + 1}</span>`).join('');
  }

  function inputChanged() {
    return Boolean(state.trace && $('bert-text').value !== state.trace.text);
  }

  function syncRunStatus() {
    const dirty = inputChanged();
    $('bert-layer').disabled = state.busy || dirty || !state.trace;
    $('bert-head').disabled = state.busy || dirty || !state.trace;
    $('bert-query-token').disabled = state.busy || !state.trace;
    syncExperimentControls();
    if (state.busy) return;
    const status = $('bert-run-status');
    status.dataset.status = dirty ? 'edited' : 'ready';
    if (dirty) {
      status.textContent = '输入已修改。下方仍是上次运行的结果；点击“运行 BERT”更新后，再切换层与注意力头。';
    } else if (state.trace) {
      status.textContent = `${list(state.trace.tokens).length} 个词元 · CPU 推理完成。切换层与注意力头只改变观察视角，候选词始终来自第 12 层。`;
    } else {
      status.textContent = '等待有效输入。只运行短文本的 CPU 前向推理，不进行训练。';
    }
  }

  function syncExperimentControls() {
    const hasTrace = Boolean(state.trace && !inputChanged());
    const hasComparison = Boolean(state.experiment && state.experiment.source === state.trace && !inputChanged());
    const locked = state.busy || state.experimentBusy;
    $('bert-run').disabled = locked;
    $('bert-example').disabled = locked;
    $('bert-retry').disabled = locked;
    $('bert-text').disabled = locked;
    $('bert-layer').disabled = locked || !hasTrace;
    $('bert-head').disabled = locked || !hasTrace;
    $('bert-query-token').disabled = locked || !hasTrace;
    $('bert-experiment-run').disabled = state.busy || state.experimentBusy || !hasTrace;
    $('bert-experiment-text').disabled = locked;
    $('bert-experiment-hypothesis').disabled = locked;
    $('bert-experiment-run').textContent = state.experimentBusy ? '正在运行对照…' : '提交预测并运行对照';
    $('bert-experiment-reflection').disabled = locked || !hasComparison;
    $('bert-experiment-save').disabled = locked || !hasComparison;
    $('bert-agent-question').disabled = locked || state.agentBusy || !hasComparison || !state.agentConfigured;
    $('bert-agent-send').disabled = locked || state.agentBusy || !hasComparison || !state.agentConfigured;
    $('bert-agent-send').textContent = state.agentBusy ? '实验导师思考中…' : '发送给实验导师';
    document.querySelectorAll('[data-bert-prompt]').forEach(button => {
      button.disabled = locked || state.agentBusy || !hasComparison || !state.agentConfigured;
    });
  }

  function resetExperiment(message = '运行后，这里会并列显示 A / B 的候选概率与变化。') {
    state.experimentRequest++;
    state.experimentBusy = false;
    state.experiment = null;
    state.agentSession = null;
    state.agentRequest++;
    state.agentBusy = false;
    $('bert-experiment-result').innerHTML = `<div class="bert-empty">${esc(message)}</div>`;
    $('bert-experiment-status').textContent = state.trace && !inputChanged()
      ? '写下预测，再提交一条上下文对照。'
      : '等待上方 BERT 推理完成。';
    $('bert-agent-thread').replaceChildren();
    addAgentMessage('assistant', '先完成上方的预测与上下文对照，再围绕两次运行的候选分布、词元切分或注意力读数提问。');
    $('bert-agent-question').value = '';
    if (state.agentConfigured) $('bert-agent-status').textContent = '模型已接入 · 完成新的 A / B 对照后可提问';
    $('bert-experiment-reflection').value = '';
    $('bert-experiment-reflection-status').textContent = '';
    syncExperimentControls();
  }

  function setBusy(busy, inspecting = false) {
    state.busy = busy;
    $('bert-run').disabled = busy;
    $('bert-example').disabled = busy;
    $('bert-text').disabled = busy;
    $('bert-retry').disabled = busy;
    $('bert-run').textContent = busy ? (inspecting ? '读取中…' : '正在推理…') : '运行 BERT';
    document.body.classList.toggle('bert-busy', busy);
    document.querySelector('main').setAttribute('aria-busy', String(busy));
    if (busy) {
      $('bert-error').hidden = true;
      $('bert-run-status').dataset.status = 'loading';
      $('bert-run-status').textContent = inspecting
        ? '正在读取同一输入的注意力切片；遮盖候选仍由完整的 12 层计算得到。'
        : '正在用 CPU 读取模型并计算前向轨迹；首次加载需要稍等。';
      if (!inspecting) {
        $('bert-result-token').textContent = '计算中…';
        $('bert-result-note').textContent = '加载模型并计算前向轨迹';
      }
    }
    syncRunStatus();
  }

  function showError(message) {
    state.trace = null;
    $('bert-error').hidden = false;
    $('bert-error-message').textContent = message;
    $('bert-result-token').textContent = '运行失败';
    $('bert-result-note').textContent = '请检查输入或服务端模型状态';
    $('bert-tokens').innerHTML = `<div class="bert-empty">${esc(message)}</div>`;
    $('bert-token-count').textContent = '—';
    $('bert-token-note').textContent = `分词后最多 ${MAX_SEQUENCE_TOKENS} 个词元（含边界符）`;
    $('bert-mask-index').textContent = '—';
    $('bert-layer-note').textContent = '—';
    $('bert-head-note').textContent = '等待运行';
    $('bert-top-token').textContent = '—';
    $('bert-top-probability').textContent = '等待遮盖预测';
    $('bert-tokenizer-note').textContent = '模型未返回本次输入的词元；修正后可重新运行。';
    $('bert-query-token').innerHTML = '<option>等待运行</option>';
    $('bert-query-token').disabled = true;
    $('bert-embedding-components').innerHTML = '<tr><td colspan="2">等待模型运行</td></tr>';
    $('bert-predictions').innerHTML = '<div class="bert-empty">无法读取遮盖预测。</div>';
    $('bert-prediction-note').textContent = '请修正输入或检查服务端模型状态，然后重试。';
    $('bert-hidden-layers').innerHTML = '<div class="bert-empty">等待各层隐藏状态。</div>';
    $('bert-hidden-dimensions').innerHTML = '<div class="bert-empty">选择层查看表示维度</div>';
    $('bert-attention').innerHTML = '<div class="bert-empty">无法读取注意力矩阵。</div>';
    $('bert-attention-meta').textContent = '注意力数据不可用';
    $('bert-attention-readout').textContent = '重新运行成功后，可查看所选查询行的权重分布。';
    $('bert-lesson-token-count').textContent = '等待运行';
    $('bert-lesson-mask').textContent = '等待遮盖位置';
    $('bert-lesson-embedding').textContent = '运行成功后显示遮盖位置的输入向量。';
    $('bert-lesson-attention').textContent = '运行成功后可切换查询行，比较注意力分布。';
    $('bert-lesson-prediction').textContent = '等待预测';
    $('bert-lesson-confidence').textContent = '等待概率';
    document.querySelectorAll('[data-layer-stack]').forEach(node => node.classList.remove('selected'));
    $('bert-experiment-a').textContent = '等待 BERT 成功运行';
    resetExperiment('A 未成功运行，暂时无法建立上下文对照。');
  }

  function validateInput(text) {
    const count = (text.match(/\[MASK\]/g) || []).length;
    if (count !== 1) throw new Error('请在输入中保留且只保留一个 [MASK]。');
    if (!text.trim()) throw new Error('请输入一段包含 [MASK] 的文本。');
    if ([...text].length > 240) throw new Error('输入最多 240 个字符，请缩短文本后重试。');
  }

  function readableError(error, response) {
    if (response?.redirected && response.url.includes('/login.html')) {
      return '登录状态已失效，请先重新登录，然后返回本页重试。';
    }
    const message = String(error?.message || 'BERT 推理失败');
    if (/最多\s*48\s*个\s*token/i.test(message) || /序列.{0,8}(过长|超过)/.test(message)) {
      return `Tokenizer 切分后超过 ${MAX_SEQUENCE_TOKENS} 个词元（含 [CLS]、[SEP]）。请缩短输入后重试。`;
    }
    if (error instanceof TypeError) {
      return '无法连接到实验服务。请确认服务仍在运行，再点击“重试”。';
    }
    if (error instanceof SyntaxError) {
      return '实验服务返回了无法读取的响应。请确认服务已启动并完成登录，然后重试。';
    }
    if (/请先登录/.test(message)) return '登录状态已失效，请先重新登录，然后返回本页重试。';
    return message;
  }

  async function fetchTrace({inspect = false} = {}) {
    if (state.busy || state.experimentBusy) return;
    if (inspect && (!state.trace || inputChanged())) { syncRunStatus(); return; }
    const text = $('bert-text').value;
    const previous = state.trace;
    const request = ++state.request;
    setBusy(true, inspect);
    resetExperiment('正在更新 A，旧对照已清除。');
    $('bert-experiment-status').textContent = 'A 正在更新，成功后可提交新的上下文对照。';
    let response = null;
    try {
      validateInput(text);
      response = await fetch('/api/bert/trace', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({text, layer:Number($('bert-layer').value), head:Number($('bert-head').value)})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'BERT 推理失败');
      if (request !== state.request) return;
      if (list(result.tokens).length > MAX_SEQUENCE_TOKENS) {
        throw new Error(`服务返回的序列超过 ${MAX_SEQUENCE_TOKENS} 个词元，请缩短输入后重试。`);
      }
      state.trace = result;
      if (previous?.text !== result.text) {
        state.query = Number.isInteger(result.mask_index) ? result.mask_index : 0;
      }
      if (previous?.text !== result.text || previous?.selected_layer !== result.selected_layer) {
        state.hiddenLayer = Number.isInteger(result.selected_layer) ? result.selected_layer : 12;
      }
      render(result);
      $('bert-experiment-a').textContent = result.text;
      resetExperiment('A 已更新。先写下预测，再改写 B 中的上下文并运行对照。');
    } catch (error) {
      if (request === state.request) showError(readableError(error, response));
    } finally {
      if (request === state.request) setBusy(false);
    }
  }

  function renderTokens(trace) {
    const tokens = list(trace.tokens);
    const ids = list(trace.ids);
    const maskIndex = Number(trace.mask_index);
    const querySelect = $('bert-query-token');
    if (!tokens.length) {
      $('bert-tokens').innerHTML = '<div class="bert-empty">模型没有返回词元；请缩短输入后重试。</div>';
      querySelect.disabled = true;
      return;
    }
    $('bert-tokens').innerHTML = tokens.map((token,index) => {
      const special = /^\[(CLS|SEP|PAD|MASK|UNK)\]$/i.test(token);
      const classes = ['bert-token', special ? 'special' : '', index === maskIndex ? 'masked' : '', index === state.query ? 'query' : ''].filter(Boolean).join(' ');
      return `<button type="button" class="${classes}" data-bert-token="${index}" aria-pressed="${index === state.query}" aria-label="位置 ${index}，词元 ${esc(token)}，ID ${esc(ids[index] ?? '—')}"><strong>${esc(token)}</strong><small>${esc(ids[index] ?? '—')}</small></button>`;
    }).join('');
    querySelect.innerHTML = tokens.map((token,index) => `<option value="${index}">${index} · ${esc(token)}</option>`).join('');
    querySelect.value = String(state.query);
    querySelect.disabled = tokens.length < 2;
    $('bert-token-count').textContent = tokens.length;
    $('bert-token-note').textContent = trace.truncated ? '输入已按模型长度上限截断' : `${list(trace.attention_mask).filter(Boolean).length || tokens.length} 个有效位置 / ${MAX_SEQUENCE_TOKENS}`;
    $('bert-mask-index').textContent = `${maskIndex} · ${tokens[maskIndex] || '[MASK]'}`;
    $('bert-lesson-token-count').textContent = `${tokens.length} 个模型词元（含边界符）`;
    $('bert-lesson-mask').textContent = `遮盖位置 ${maskIndex}`;
  }

  function renderEmbedding(trace) {
    const embedding = trace.embedding || {};
    const inputState = list(trace.hidden_by_layer).find(row => Number(row.layer) === 0);
    const rows = [
      ['词元向量', embedding.word],
      ['位置向量', embedding.position],
      ['句段向量', embedding.token_type],
      ['归一化前相加', embedding.combined],
      ['Encoder 输入', inputState?.vector]
    ];
    $('bert-embedding-components').innerHTML = rows.map(([label,values]) => {
      const dims = list(values).slice(0,16);
      if (!dims.length) return `<tr><th>${label}</th><td><span class="bert-vector-empty">服务未返回该向量</span></td></tr>`;
      const maxAbs = Math.max(0, ...dims.map(value => Math.abs(Number(value) || 0))) || 1;
      return `<tr><th scope="row">${label}</th><td><div class="bert-dim-strip">${dims.map((value,index) => {
        const number = Number(value) || 0;
        return `<span class="bert-dim" title="维度 ${index}: ${fmt(number)}">${signedBar(number, maxAbs)}<small>${fmt(number)}</small></span>`;
      }).join('')}</div></td></tr>`;
    }).join('');
    $('bert-lesson-embedding').textContent = `遮盖位置 ${trace.mask_index}：三类向量逐维相加后经 LayerNorm，形成“Encoder 输入”（hidden_states[0]）。推理模式下 Dropout 关闭。`;
  }

  function renderPredictions(trace) {
    const predictions = list(trace.masked_predictions).slice(0,8);
    if (!predictions.length) {
      $('bert-predictions').innerHTML = '<div class="bert-empty">服务未返回候选词分布。</div>';
      $('bert-top-token').textContent = '—';
      $('bert-result-token').textContent = '[MASK]';
      $('bert-result-note').textContent = '缺少遮盖预测结果';
      return;
    }
    $('bert-predictions').innerHTML = predictions.map((item,index) => {
      const probability = Number(item.probability) || 0;
      return `<div class="bert-prediction-row ${index === 0 ? 'top' : ''}"><b class="bert-rank">${String(index+1).padStart(2,'0')}</b><strong>${esc(item.token ?? '—')}</strong><span class="bert-prediction-track"><i style="width:${Math.max(0, Math.min(1, probability)) * 100}%"></i></span><b class="bert-prediction-score">${pct(probability)}</b><small>ID ${esc(item.id ?? '—')}</small></div>`;
    }).join('');
    const first = predictions[0];
    $('bert-prediction-note').textContent = '条形满宽对应 100% 的预测概率。';
    $('bert-top-token').textContent = String(first.token ?? '—');
    $('bert-top-probability').textContent = pct(first.probability);
    $('bert-result-token').textContent = String(first.token ?? '[MASK]');
    $('bert-result-note').textContent = `top-1 候选 · ${pct(first.probability)}`;
    $('bert-lesson-prediction').textContent = `${first.token} · ID ${first.id ?? '—'}`;
    $('bert-lesson-confidence').textContent = pct(first.probability);
  }

  function renderLayers(trace) {
    const values = list(trace.hidden_by_layer);
    if (!values.length) {
      $('bert-hidden-layers').innerHTML = '<div class="bert-empty">服务未返回逐层隐藏状态。</div>';
      $('bert-hidden-dimensions').innerHTML = '<div class="bert-empty">缺少层表示数值。</div>';
      return;
    }
    const layerRows = [...values].sort((a,b) => Number(a.layer) - Number(b.layer));
    const selected = layerRows.some(row => Number(row.layer) === state.hiddenLayer) ? state.hiddenLayer : Number(layerRows[layerRows.length - 1].layer);
    state.hiddenLayer = selected;
    const maxNorm = Math.max(0, ...layerRows.map(row => Number(row.norm) || 0)) || 1;
    $('bert-hidden-layers').innerHTML = layerRows.map(row => {
      const layer = Number(row.layer);
      const norm = Number(row.norm) || 0;
      const input = layer === 0;
      const active = layer === selected;
      return `<button type="button" class="bert-hidden-row ${active ? 'active' : ''} ${input ? 'input' : ''}" data-hidden-layer="${layer}" aria-pressed="${active}" aria-label="${input ? '输入嵌入' : `第 ${layer} 层`}，向量范数 ${fmt(norm)}"><span>${input ? '输入' : `L${layer}`}</span><i><b style="width:${Math.max(0, norm) / maxNorm * 100}%"></b></i><strong>${fmt(norm)}</strong></button>`;
    }).join('');
    const row = layerRows.find(item => Number(item.layer) === selected) || layerRows[layerRows.length - 1];
    const vector = list(row.vector).slice(0,16);
    const maxAbs = Math.max(0, ...vector.map(value => Math.abs(Number(value) || 0))) || 1;
    $('bert-hidden-label').textContent = Number(row.layer) === 0 ? '输入嵌入表示' : `第 ${row.layer} 层表示`;
    $('bert-hidden-dimensions').innerHTML = vector.length ? vector.map((value,index) => {
      const number = Number(value) || 0;
      return `<div class="bert-hidden-dim" title="维度 ${index}: ${fmt(number)}">${signedBar(number, maxAbs)}<small>${index}</small><b>${fmt(number)}</b></div>`;
    }).join('') : '<div class="bert-empty">该层没有返回可显示的向量。</div>';
  }

  function renderAttention(trace) {
    const matrix = list(trace.attention);
    const tokens = list(trace.tokens);
    if (!matrix.length || !tokens.length) {
      $('bert-attention').innerHTML = '<div class="bert-empty">服务未返回注意力矩阵。</div>';
      $('bert-attention-meta').textContent = '注意力数据不可用';
      return;
    }
    const query = Math.max(0,Math.min(tokens.length - 1,state.query));
    state.query = query;
    $('bert-query-token').value = String(query);
    $('bert-attention-meta').textContent = `第 ${trace.selected_layer} 层 · 头 ${Number(trace.selected_head)+1} · ${tokens.length} × ${tokens.length}`;
    $('bert-layer-note').textContent = `第 ${trace.selected_layer} 层`;
    $('bert-head-note').textContent = `头 ${Number(trace.selected_head)+1} · 12 头中的单头切片`;
    $('bert-lesson-attention').textContent = `当前第 ${trace.selected_layer} 层、头 ${Number(trace.selected_head)+1}；选中查询行后，观察它对左右上下文的权重分布。`;
    document.querySelectorAll('[data-layer-stack]').forEach(node => node.classList.toggle('selected', Number(node.dataset.layerStack) === Number(trace.selected_layer)));
    const cells = matrix.map(row => list(row));
    const flat = cells.flat().map(value => Number(value) || 0);
    const max = Math.max(...flat, 0.0001);
    const grid = document.createElement('div');
    grid.className = 'bert-attention-grid';
    grid.style.setProperty('--token-count', String(tokens.length));
    const corner = document.createElement('span');
    corner.className = 'bert-attention-corner';
    corner.textContent = 'Q ↓ / K →';
    grid.append(corner);
    tokens.forEach((token,index) => {
      const head = document.createElement('span');
      head.className = 'bert-attention-axis bert-column-label';
      head.textContent = token;
      head.title = `Key ${index} · ${token}`;
      grid.append(head);
    });
    cells.forEach((row,rowIndex) => {
      const label = document.createElement('button');
      label.type = 'button';
      label.className = `bert-attention-axis bert-row-label ${rowIndex === query ? 'active' : ''}`;
      label.textContent = tokens[rowIndex];
      label.title = `选择查询位置 ${rowIndex} · ${tokens[rowIndex]}`;
      label.setAttribute('aria-pressed', String(rowIndex === query));
      label.dataset.bertQuery = String(rowIndex);
      grid.append(label);
      tokens.forEach((token,columnIndex) => {
        const value = Number(row[columnIndex]) || 0;
        const cell = document.createElement('button');
        cell.type = 'button';
        const heat = Math.max(0, Math.min(1, value / max));
        cell.className = `bert-attention-cell ${rowIndex === query ? 'query-row' : ''}`;
        cell.style.setProperty('--heat', `${heat * 100}%`);
        cell.title = `Query ${rowIndex} ${tokens[rowIndex]} → Key ${columnIndex} ${token}: ${fmt(value)}`;
        cell.setAttribute('aria-label', `${tokens[rowIndex]} 对 ${token} 的注意力 ${fmt(value)}`);
        cell.dataset.bertQuery = String(rowIndex);
        cell.dataset.bertKey = String(columnIndex);
        cell.textContent = value.toFixed(2);
        grid.append(cell);
      });
    });
    const wrap = $('bert-attention');
    wrap.replaceChildren(grid);
    const selectedRow = cells[query] || [];
    const ranked = selectedRow.map((value,index) => ({token:tokens[index],index,value:Number(value)||0})).sort((a,b) => b.value-a.value).slice(0,4);
    $('bert-attention-readout').textContent = `查询位置 ${query}「${tokens[query]}」当前最关注：${ranked.map(item => `${item.token} ${fmt(item.value)}`).join(' · ')}。这是单层单头的注意力读数，不是最终预测归因。`;
  }

  function render(trace) {
    renderTokens(trace);
    renderEmbedding(trace);
    renderPredictions(trace);
    renderLayers(trace);
    renderAttention(trace);
    $('bert-tokenizer-note').textContent = `${trace.model?.checkpoint || 'google-bert/bert-base-chinese'} · 词元 ID 是词表索引，不代表大小或语义顺序。`;
  }

  function addAgentMessage(role, content) {
    const item = document.createElement('div');
    item.className = `bert-agent-message ${role}`;
    const label = document.createElement('small');
    label.textContent = role === 'user' ? '你' : 'WhyLab 实验导师';
    const body = document.createElement('div');
    String(content).split(/\n+/).filter(Boolean).forEach(line => {
      const paragraph = document.createElement('p');
      paragraph.textContent = line;
      body.appendChild(paragraph);
    });
    item.append(label, body);
    const thread = $('bert-agent-thread');
    thread.appendChild(item);
    thread.scrollTop = thread.scrollHeight;
  }

  function attentionSummary(trace) {
    const query = Number(trace.mask_index);
    return list(trace.attention?.[query]).map((value, index) => ({
      index, token:list(trace.tokens)[index], weight:Number(value) || 0
    })).sort((a, b) => b.weight - a.weight).slice(0, 4);
  }

  function compactTrace(trace) {
    return {
      text:trace.text, token_count:list(trace.tokens).length, mask_index:trace.mask_index,
      selected_layer:trace.selected_layer, selected_head:trace.selected_head,
      predictions:list(trace.masked_predictions).slice(0, 4).map(item => ({
        token:item.token, id:item.id, probability:Number(Number(item.probability).toFixed(6))
      })),
      mask_attention:attentionSummary(trace).map(item => ({
        ...item, weight:Number(item.weight.toFixed(6))
      }))
    };
  }

  function renderExperiment() {
    const experiment = state.experiment;
    if (!experiment) return;
    const first = experiment.source;
    const second = experiment.comparison;
    const candidates = list(first.masked_predictions).slice(0, 4);
    const requested = list(second.candidate_probabilities);
    const precisePercent = value => {
      const percent = Number(value) * 100;
      return `${percent > 0 && percent < 0.0001 ? percent.toExponential(2) : percent.toFixed(4)}%`;
    };
    const delta = (a, b) => {
      const difference = (b - a) * 100;
      const shown = difference !== 0 && Math.abs(difference) < 0.0001
        ? difference.toExponential(2) : difference.toFixed(4);
      return `${difference >= 0 ? '+' : ''}${shown} 个百分点`;
    };
    const rows = candidates.map(candidate => {
      const b = requested.find(item => item.id === candidate.id);
      return `<tr><th scope="row">${esc(candidate.token)}</th><td>${precisePercent(candidate.probability)}</td><td>${b ? precisePercent(b.probability) : '未取得概率'}</td><td>${b ? delta(Number(candidate.probability), Number(b.probability)) : '请重新运行对照'}</td></tr>`;
    }).join('');
    const summary = (trace, name) => {
      const top = list(trace.masked_predictions)[0];
      const attended = attentionSummary(trace).slice(0, 3).map(item => `${item.token} ${fmt(item.weight)}`).join(' · ');
      return `<div class="bert-experiment-summary"><div class="bert-live-strip"><span>${name} · top-1</span><strong>${esc(top?.token ?? '—')}</strong><span>${top ? pct(top.probability) : '无候选'}</span></div><p>${esc(trace.text)}</p><small>${list(trace.tokens).length} 个词元 · [MASK] 位于 ${esc(trace.mask_index)} · 该行较高注意力：${esc(attended || '未返回')}</small></div>`;
    };
    $('bert-experiment-result').innerHTML = `<div class="bert-experiment-prediction"><small>已提交的预测</small><p>${esc(experiment.hypothesis)}</p></div>${summary(first, 'A')}${summary(second, 'B')}<div class="bert-experiment-table"><table class="bert-vector-table"><caption>固定 A 的前四个候选，读取它们在 B 词表分布中的准确概率</caption><thead><tr><th scope="col">候选词</th><th scope="col">A 概率</th><th scope="col">B 概率</th><th scope="col">B − A</th></tr></thead><tbody>${rows}</tbody></table></div><p class="bert-experiment-boundary">左侧上下文、[MASK] 位置和 WordPiece 词元总数保持一致；右侧上下文改变。同一第 ${esc(first.selected_layer)} 层、头 ${Number(first.selected_head) + 1} 的切片用于注意力观察；MLM 候选始终来自完整 12 层。A 的候选即使掉出 B 的 top-k，仍读取其准确概率；注意力不表示因果贡献。</p>`;
  }

  async function runExperiment() {
    if (state.busy || state.experimentBusy || !state.trace || inputChanged()) return;
    const hypothesis = $('bert-experiment-hypothesis').value.trim();
    const text = $('bert-experiment-text').value.trim();
    if (hypothesis.length < 8) {
      $('bert-experiment-status').textContent = '先写下至少 8 个字符的预测或待验证问题，再运行对照。';
      $('bert-experiment-hypothesis').focus();
      return;
    }
    try { validateInput(text); } catch (error) {
      $('bert-experiment-status').textContent = error.message;
      $('bert-experiment-text').focus();
      return;
    }
    if (text === state.trace.text.trim()) {
      $('bert-experiment-status').textContent = 'A 与 B 相同。请只改变一处上下文，再比较候选分布。';
      $('bert-experiment-text').focus();
      return;
    }
    const source = state.trace;
    if (text.split('[MASK]')[0] !== source.text.split('[MASK]')[0]) {
      $('bert-experiment-status').textContent = '本次只改右侧上下文；请保留 A 的左侧文本与 [MASK] 位置。';
      $('bert-experiment-text').focus();
      return;
    }
    resetExperiment('预测已提交，正在用相同层和头读取 B 的前向轨迹…');
    const ticket = ++state.experimentRequest;
    state.experimentBusy = true;
    $('bert-experiment-status').textContent = '正在运行 B；保持模型权重与观察层、头不变。';
    syncExperimentControls();
    let response = null;
    try {
      response = await fetch('/api/bert/trace', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({text, layer:Number(source.selected_layer), head:Number(source.selected_head),
          candidate_ids:list(source.masked_predictions).slice(0,4).map(item=>item.id)})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'BERT 对照推理失败');
      if (ticket !== state.experimentRequest || source !== state.trace || inputChanged()) return;
      if (list(result.tokens).length > MAX_SEQUENCE_TOKENS || !list(result.masked_predictions).length) {
        throw new Error('对照未返回有效的词元与候选分布，请缩短 B 的输入后重试。');
      }
      if (result.mask_index !== source.mask_index || list(result.tokens).length !== list(source.tokens).length) {
        throw new Error('B 的 WordPiece 总长度或 [MASK] 索引与 A 不同；请改写等长右侧上下文后重新运行。');
      }
      if (list(result.candidate_probabilities).length !== Math.min(4,list(source.masked_predictions).length)) {
        throw new Error('未取得 A 的固定候选在 B 中的准确概率；请重新运行对照。');
      }
      state.experiment = {source, comparison:result, hypothesis, reflection:''};
      renderExperiment();
      $('bert-experiment-status').textContent = 'A / B 对照已完成。核对同一候选的概率差，再记录解释。';
      $('bert-agent-thread').replaceChildren();
      addAgentMessage('assistant', '这次对照已就绪。先核对 A / B 中同一个候选的概率与 [MASK] 位置，再问我一个具体的证据问题。');
    } catch (error) {
      if (ticket === state.experimentRequest) {
        const message = readableError(error, response);
        $('bert-experiment-status').textContent = message;
        $('bert-experiment-result').innerHTML = `<div class="bert-empty">${esc(message)}</div>`;
      }
    } finally {
      if (ticket === state.experimentRequest) {
        state.experimentBusy = false;
        syncExperimentControls();
      }
    }
  }

  async function loadAgentStatus() {
    try {
      const response = await fetch('/api/agent/status');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '读取实验导师状态失败');
      state.agentConfigured = Boolean(result.configured && result.models?.bert);
      $('bert-agent-status').textContent = state.agentConfigured
        ? '模型已接入 · 完成 A / B 对照后可围绕证据追问'
        : 'WhyLab 实验导师未接入 · 仍可完成本地对照与解释记录';
      $('bert-agent-status').classList.toggle('offline', !state.agentConfigured);
    } catch (error) {
      state.agentConfigured = false;
      $('bert-agent-status').textContent = `实验导师状态不可用 · ${readableError(error)}`;
      $('bert-agent-status').classList.add('offline');
    }
    syncExperimentControls();
  }

  async function sendAgent(message) {
    const question = String(message || '').trim();
    const experiment = state.experiment;
    if (!question || !experiment || experiment.source !== state.trace || inputChanged()
        || !state.agentConfigured || state.agentBusy || state.busy || state.experimentBusy) return;
    const source = experiment.source;
    const comparison = experiment.comparison;
    const payload = {
      model:'bert', lesson:'prediction', text:source.text,
      query_index:Number(source.mask_index),
      comparison_text:comparison.text, comparison_query_index:Number(comparison.mask_index),
      settings:{layer:Number(source.selected_layer), head:Number(source.selected_head)},
      evidence:{hypothesis:experiment.hypothesis.slice(0, 180), current:compactTrace(source), comparison:compactTrace(comparison)},
      message:question, session_id:state.agentSession
    };
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).byteLength > 7800) {
      $('bert-agent-status').textContent = '问题与证据超过请求大小，请缩短提问后重试。';
      return;
    }
    const ticket = ++state.agentRequest;
    state.agentBusy = true;
    addAgentMessage('user', question);
    $('bert-agent-question').value = '';
    $('bert-agent-status').textContent = 'WhyLab 实验导师正在核对两次运行的证据…';
    syncExperimentControls();
    let response = null;
    try {
      response = await fetch('/api/evidence/agent', {method:'POST', headers:{'Content-Type':'application/json'}, body});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'WhyLab 实验导师暂时无法回答。');
      if (ticket !== state.agentRequest || experiment !== state.experiment || source !== state.trace) return;
      state.agentSession = result.session_id || null;
      addAgentMessage('assistant', result.reply || '实验导师未返回文本回复。');
      $('bert-agent-status').textContent = '模型已接入 · 可继续核对本次 A / B 对照';
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
    } catch (error) {
      if (ticket === state.agentRequest) {
        const message = readableError(error, response);
        addAgentMessage('assistant', message);
        $('bert-agent-status').textContent = '本次提问未完成，可保留实验记录后重试。';
      }
    } finally {
      if (ticket === state.agentRequest) {
        state.agentBusy = false;
        syncExperimentControls();
      }
    }
  }

  $('bert-run').addEventListener('click',() => fetchTrace());
  $('bert-retry').addEventListener('click',() => fetchTrace());
  $('bert-example').addEventListener('click',() => {
    $('bert-text').value = '我今天心情很[MASK]，想出去走走。';
    fetchTrace();
  });
  $('bert-layer').addEventListener('change',() => fetchTrace({inspect:true}));
  $('bert-head').addEventListener('change',() => fetchTrace({inspect:true}));
  $('bert-text').addEventListener('input',syncRunStatus);
  $('bert-text').addEventListener('input',() => {
    if (state.experiment || state.experimentBusy || state.agentBusy) {
      resetExperiment('当前 A 已变更，旧对照不再与主页面输入对应。');
      $('bert-experiment-status').textContent = 'A 输入已修改；先运行 BERT 更新 A，再提交新的对照。';
      $('bert-agent-thread').replaceChildren();
      addAgentMessage('assistant', 'A 输入已修改。运行新的 BERT 轨迹后，再创建并讨论一组新的对照。');
    }
  });
  ['bert-experiment-text', 'bert-experiment-hypothesis'].forEach(id => $(id).addEventListener('input', () => {
    if (!state.experiment && !state.experimentBusy && !state.agentBusy) return;
    resetExperiment('B 的输入或预测已修改，请重新提交后读取对照证据。');
    $('bert-experiment-status').textContent = '当前草稿与上次对照不同，请重新运行以对应本次预测。';
  }));
  $('bert-experiment-run').addEventListener('click', runExperiment);
  $('bert-experiment-save').addEventListener('click', () => {
    if (!state.experiment || state.experiment.source !== state.trace || inputChanged()) return;
    const reflection = $('bert-experiment-reflection').value.trim();
    if (reflection.length < 12) {
      $('bert-experiment-reflection-status').textContent = '请写下至少 12 个字符，并引用一项具体候选概率或注意力数值。';
      $('bert-experiment-reflection').focus();
      return;
    }
    state.experiment.reflection = reflection;
    const title = document.createElement('strong');
    title.textContent = '解释已记录在本页';
    const paragraph = document.createElement('p');
    paragraph.textContent = reflection;
    const note = document.createElement('small');
    note.textContent = '这份记录对应当前 A / B 和已提交的预测；刷新页面或重新运行后会清除。';
    $('bert-experiment-reflection-status').replaceChildren(title, paragraph, note);
  });
  $('bert-experiment-reflection').addEventListener('input', () => {
    if (!state.experiment?.reflection) return;
    state.experiment.reflection = '';
    $('bert-experiment-reflection-status').textContent = '解释已修改，请再次点击记录以保存当前文字。';
  });
  $('bert-agent-form').addEventListener('submit', event => {
    event.preventDefault();
    sendAgent($('bert-agent-question').value);
  });
  document.querySelectorAll('[data-bert-prompt]').forEach(button => button.addEventListener('click', () => {
    $('bert-agent-question').value = button.dataset.bertPrompt;
    $('bert-agent-question').focus();
  }));
  $('bert-agent-question').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      sendAgent($('bert-agent-question').value);
    }
  });
  $('bert-query-token').addEventListener('change',event => {
    state.query = Number(event.target.value);
    if (state.trace && !state.busy) { renderTokens(state.trace); renderAttention(state.trace); }
  });
  $('bert-tokens').addEventListener('click',event => {
    const button = event.target.closest('[data-bert-token]');
    if (!button || !state.trace || state.busy) return;
    state.query = Number(button.dataset.bertToken);
    $('bert-query-token').value = String(state.query);
    renderTokens(state.trace);
    renderAttention(state.trace);
    jumpTo('bert-attention-panel', 'nearest');
  });
  $('bert-attention').addEventListener('click',event => {
    const cell = event.target.closest('[data-bert-query]');
    if (!cell || !state.trace || state.busy) return;
    state.query = Number(cell.dataset.bertQuery);
    renderTokens(state.trace);
    renderAttention(state.trace);
    const selected = cell.hasAttribute('data-bert-key')
      ? `[data-bert-query="${state.query}"][data-bert-key="${cell.dataset.bertKey}"]`
      : `.bert-row-label[data-bert-query="${state.query}"]`;
    $('bert-attention').querySelector(selected)?.focus({preventScroll:true});
  });
  $('bert-hidden-layers').addEventListener('click',event => {
    const row = event.target.closest('[data-hidden-layer]');
    if (!row || !state.trace || state.busy) return;
    state.hiddenLayer = Number(row.dataset.hiddenLayer);
    renderLayers(state.trace);
    $('bert-hidden-layers').querySelector(`[data-hidden-layer="${state.hiddenLayer}"]`)?.focus({preventScroll:true});
  });
  function jumpTo(id, block = 'center') {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    $(id)?.scrollIntoView({behavior:reducedMotion ? 'auto' : 'smooth',block});
  }
  document.querySelectorAll('[data-bert-jump]').forEach(button => button.addEventListener('click',() => jumpTo(button.dataset.bertJump)));
  $('bert-text').addEventListener('keydown',event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); fetchTrace(); }
  });
  initSelectors();
  loadAgentStatus();
  fetchTrace();
})();
