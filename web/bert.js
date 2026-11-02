(() => {
  const $ = id => document.getElementById(id);
  const state = {trace:null, request:0, busy:false, query:0, hiddenLayer:12};
  const MAX_SEQUENCE_TOKENS = 48;
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const list = value => Array.isArray(value) ? value : [];
  const fmt = value => Number.isFinite(Number(value)) ? Number(value).toFixed(3) : '—';
  const pct = value => `${(Number(value) * 100).toFixed(2)}%`;
  const color = value => {
    const v = Math.max(-1, Math.min(1, Number(value) || 0));
    const amount = Math.round(45 + Math.abs(v) * 165);
    return v >= 0 ? `rgb(22, ${amount}, 112)` : `rgb(${amount}, 112, 73)`;
  };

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
    if (state.busy) return;
    if (inspect && (!state.trace || inputChanged())) { syncRunStatus(); return; }
    const text = $('bert-text').value;
    const previous = state.trace;
    const request = ++state.request;
    setBusy(true, inspect);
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
      const maxAbs = Math.max(...dims.map(value => Math.abs(Number(value) || 0)), 0.0001);
      return `<tr><th scope="row">${label}</th><td><div class="bert-dim-strip">${dims.map((value,index) => {
        const number = Number(value) || 0;
        const height = Math.max(8, Math.abs(number) / maxAbs * 32);
        return `<span class="bert-dim ${number < 0 ? 'negative' : 'positive'}" title="维度 ${index}: ${fmt(number)}" style="--bar-height:${height}px;--bar-color:${color(number / maxAbs)}"><i></i><small>${fmt(number)}</small></span>`;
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
    const max = Math.max(...predictions.map(item => Number(item.probability) || 0), 0.0001);
    $('bert-predictions').innerHTML = predictions.map((item,index) => {
      const probability = Number(item.probability) || 0;
      return `<div class="bert-prediction-row ${index === 0 ? 'top' : ''}"><b class="bert-rank">${String(index+1).padStart(2,'0')}</b><strong>${esc(item.token ?? '—')}</strong><span class="bert-prediction-track"><i style="width:${Math.max(1, probability/max*100).toFixed(2)}%"></i></span><b class="bert-prediction-score">${pct(probability)}</b><small>ID ${esc(item.id ?? '—')}</small></div>`;
    }).join('');
    const first = predictions[0];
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
    const maxNorm = Math.max(...layerRows.map(row => Number(row.norm) || 0), 0.0001);
    $('bert-hidden-layers').innerHTML = layerRows.map(row => {
      const layer = Number(row.layer);
      const norm = Number(row.norm) || 0;
      const input = layer === 0;
      const active = layer === selected;
      return `<button type="button" class="bert-hidden-row ${active ? 'active' : ''} ${input ? 'input' : ''}" data-hidden-layer="${layer}" aria-pressed="${active}" aria-label="${input ? '输入嵌入' : `第 ${layer} 层`}，向量范数 ${fmt(norm)}"><span>${input ? '输入' : `L${layer}`}</span><i><b style="width:${Math.max(2,norm/maxNorm*100).toFixed(2)}%"></b></i><strong>${fmt(norm)}</strong></button>`;
    }).join('');
    const row = layerRows.find(item => Number(item.layer) === selected) || layerRows[layerRows.length - 1];
    const vector = list(row.vector).slice(0,16);
    const maxAbs = Math.max(...vector.map(value => Math.abs(Number(value) || 0)), 0.0001);
    $('bert-hidden-label').textContent = Number(row.layer) === 0 ? '输入嵌入表示' : `第 ${row.layer} 层表示`;
    $('bert-hidden-dimensions').innerHTML = vector.length ? vector.map((value,index) => {
      const number = Number(value) || 0;
      const height = Math.max(8, Math.abs(number)/maxAbs*54);
      return `<div class="bert-hidden-dim" title="维度 ${index}: ${fmt(number)}"><i style="height:${height}px;background:${color(number/maxAbs)}"></i><small>${index}</small><b>${fmt(number)}</b></div>`;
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
      head.className = `bert-attention-axis ${index === query ? 'active' : ''}`;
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
        cell.className = `bert-attention-cell ${rowIndex === query ? 'query-row' : ''} ${columnIndex === query ? 'query-col' : ''}`;
        cell.style.setProperty('--heat', String(Math.max(0,Math.min(1,value/max))));
        cell.style.backgroundColor = `rgba(34, 133, 114, ${0.08 + Math.min(1,value/max)*0.78})`;
        cell.title = `Query ${rowIndex} ${tokens[rowIndex]} → Key ${columnIndex} ${token}: ${fmt(value)}`;
        cell.setAttribute('aria-label', `${tokens[rowIndex]} 对 ${token} 的注意力 ${fmt(value)}`);
        cell.dataset.bertQuery = String(rowIndex);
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

  $('bert-run').addEventListener('click',() => fetchTrace());
  $('bert-retry').addEventListener('click',() => fetchTrace());
  $('bert-example').addEventListener('click',() => {
    $('bert-text').value = '我今天心情很[MASK]，想出去走走。';
    fetchTrace();
  });
  $('bert-layer').addEventListener('change',() => fetchTrace({inspect:true}));
  $('bert-head').addEventListener('change',() => fetchTrace({inspect:true}));
  $('bert-text').addEventListener('input',syncRunStatus);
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
  });
  $('bert-hidden-layers').addEventListener('click',event => {
    const row = event.target.closest('[data-hidden-layer]');
    if (!row || !state.trace || state.busy) return;
    state.hiddenLayer = Number(row.dataset.hiddenLayer);
    renderLayers(state.trace);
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
  fetchTrace();
})();
