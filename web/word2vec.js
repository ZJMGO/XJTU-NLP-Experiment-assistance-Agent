(() => {
  const $ = id => document.getElementById(id);
  const state = {trace:null, index:0, timer:null, targetWord:''};
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const wordOf = value => typeof value === 'string' ? value : String(value?.word ?? value?.token ?? value?.text ?? '');
  const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const fmt = value => Number(value).toFixed(4);
  const list = value => Array.isArray(value) ? value : [];
  const stop = () => { if (state.timer) { clearInterval(state.timer); state.timer = null; } };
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
  async function fetchTrace(windowSize, targetWord = '') {
    const response = await fetch('/api/word2vec/trace', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(requestBody(windowSize, targetWord))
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
    const min = Math.min(...scores), max = Math.max(...scores), range = max - min;
    box.innerHTML = rows.map((item,index) => {
      const score = scores[index];
      const width = range ? 34 + (score - min) / range * 66 : 78;
      return `<div class="w2v-neighbor-row"><span class="w2v-neighbor-word" title="${esc(wordOf(item))}">${esc(wordOf(item))}</span><span class="w2v-neighbor-track"><i style="width:${width.toFixed(1)}%"></i></span><span class="w2v-neighbor-score">${fmt(score)}</span></div>`;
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
  }
  async function run({windowSize = $('w2v-window').value, targetWord = state.targetWord, button = $('w2v-run')} = {}) {
    stop();
    $('w2v-error').hidden = true;
    button.disabled = true;
    if (button === $('w2v-run')) button.textContent = '训练中…';
    try {
      const trace = await fetchTrace(windowSize, targetWord);
      state.trace = trace;
      state.targetWord = trace.target_word || targetWord || '';
      state.index = Math.min(state.index, playbackSamples(trace).length - 1);
      if (state.index < 0) state.index = 0;
      render();
    } catch (error) {
      $('w2v-error').hidden = false;
      $('w2v-error').textContent = error.message;
      $('w2v-vocab-size').textContent = '训练失败';
    } finally {
      button.disabled = false;
      if (button === $('w2v-run')) button.textContent = '训练并对照';
    }
  }
  function move(delta) {
    if (!state.trace) return;
    stop();
    const total = Math.max(playbackSamples(state.trace).length, 1);
    state.index = Math.max(0, Math.min(total - 1, state.index + delta));
    render();
  }
  async function compare() {
    if (!state.trace) return;
    const button = $('w2v-compare-run'), status = $('w2v-compare-status'), results = $('w2v-compare-results');
    button.disabled = true;
    results.hidden = true;
    status.textContent = '正在使用相同 CCSD 语料重新训练…';
    try {
      const windowSize = Number($('w2v-compare-window').value);
      const comparison = await fetchTrace(windowSize, state.targetWord);
      const currentCbow = modelData(state.trace,'cbow'), currentSkip = modelData(state.trace,'skipgram');
      const otherCbow = modelData(comparison,'cbow'), otherSkip = modelData(comparison,'skipgram');
      const last = values => lossValues(values).at(-1);
      const currentWindow = state.trace.context_window ?? state.trace.window ?? $('w2v-window').value;
      results.innerHTML = `<div><small>当前窗口 ±${esc(currentWindow)}</small><strong>CBOW ${fmt(last(currentCbow.losses) ?? 0)} · Skip-gram ${fmt(last(currentSkip.losses) ?? 0)}</strong><span>样本数 ${sampleCount(state.trace,'cbow',currentCbow.samples)} / ${sampleCount(state.trace,'skipgram',currentSkip.samples)}</span></div><div><small>对照窗口 ±${windowSize}</small><strong>CBOW ${fmt(last(otherCbow.losses) ?? 0)} · Skip-gram ${fmt(last(otherSkip.losses) ?? 0)}</strong><span>样本数 ${sampleCount(comparison,'cbow',otherCbow.samples)} / ${sampleCount(comparison,'skipgram',otherSkip.samples)}</span></div><p>CCSD 语料、jieba 分词、训练轮数和学习率保持一致，只调整窗口；两种目标的损失尺度不同，请分别比较各自变化。</p>`;
      results.hidden = false;
      status.textContent = '窗口对照完成。';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }
  $('w2v-run').addEventListener('click',()=>run({windowSize:$('w2v-window').value}));
  $('w2v-prev').addEventListener('click',()=>move(-1));
  $('w2v-next').addEventListener('click',()=>move(1));
  $('w2v-position').addEventListener('input',event=>{stop();state.index=Number(event.target.value);render()});
  $('w2v-play').addEventListener('click',()=>{
    if (!state.trace) return;
    if (state.timer) { stop(); render(); return; }
    const total = Math.max(playbackSamples(state.trace).length, 1);
    if (state.index >= total - 1) state.index = 0;
    state.timer = setInterval(()=>{if(state.index>=total-1){stop();render();return}state.index++;render()},1050);
    render();
  });
  ['w2v-cbow-query','w2v-skipgram-query'].forEach(id=>$(id).addEventListener('change',event=>{
    if (!event.target.value || event.target.value === state.targetWord) return;
    state.targetWord = event.target.value;
    run({windowSize:$('w2v-window').value,targetWord:state.targetWord});
  }));
  $('w2v-compare-run').addEventListener('click',compare);
  document.querySelectorAll('[data-w2v-jump]').forEach(button=>button.addEventListener('click',()=>document.getElementById(button.dataset.w2vJump)?.scrollIntoView({behavior:'smooth',block:'start'})));
  run({windowSize:$('w2v-window').value,targetWord:''});
})();
