(() => {
  const $ = id => document.getElementById(id);
  const app = { trace: null, index: 0, timer: null, serial: 0, loading: false };
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = value => Number(value).toFixed(3);
  const norm = values => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  const setText = (id, value) => { const node = $(id); if (node) node.textContent = value; };
  const q = (value, fallback = '—') => Number.isFinite(Number(value)) ? fmt(value) : fallback;

  function marker(id, color) { return `<marker id="${id}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="${color}"/></marker>`; }
  function heatColor(value, maxAbs = 1) { const ratio = Math.min(1, Math.abs(Number(value)) / Math.max(maxAbs, 0.001)); const strength = Math.min(0.95, 0.16 + ratio * 0.78); return Number(value) >= 0 ? `rgba(36,140,136,${strength.toFixed(2)})` : `rgba(217,135,62,${strength.toFixed(2)})`; }

  function probabilityBars(trace, x, y, width) {
    const barWidth = width - 77;
    const bestIndex = trace.probabilities.indexOf(Math.max(...trace.probabilities));
    return trace.labels.map((label, index) => {
      const probability = trace.probabilities[index] || 0;
      const bar = Math.max(2, barWidth * probability);
      const predicted = index === bestIndex;
      return `<g class="rnn-prob-row ${predicted ? 'is-predicted' : ''}" transform="translate(${x} ${y + index * 26})"><text class="rnn-prob-label" x="0" y="11">${esc(label)}</text><rect class="rnn-prob-track" x="33" y="2" width="${barWidth}" height="10" rx="5"/><rect class="rnn-prob-fill" x="33" y="2" width="${bar.toFixed(1)}" height="10" rx="5"/><text class="rnn-prob-value" x="${width - 40}" y="11">${(probability * 100).toFixed(1)}%</text><title>${esc(label)}：概率 ${(probability * 100).toFixed(1)}%</title></g>`;
    }).join('');
  }

  function renderStatus(message, className = 'rnn-empty-label') {
    const svg = $('rnn-diagram');
    if (!svg) return;
    svg.setAttribute('viewBox', '0 0 960 520');
    svg.setAttribute('width', '960');
    svg.setAttribute('height', '520');
    svg.style.width = '100%';
    svg.style.height = '520px';
    svg.setAttribute('aria-label', message);
    svg.innerHTML = `<text x="480" y="250" text-anchor="middle" class="${className}">${esc(message)}</text>`;
  }

  function renderDiagram() {
    const trace = app.trace;
    const svg = $('rnn-diagram');
    if (!trace || !svg) return;
    const steps = trace.steps || [];
    if (!steps.length) { svg.setAttribute('viewBox', '0 0 960 520'); svg.innerHTML = '<text x="480" y="260" text-anchor="middle" class="rnn-empty-label">运行一段文本以展开计算图</text>'; return; }
    const shownDims = Math.min(16, trace.hidden_dim || steps[0].hidden.length);
    // Keep the selected metrics card in a dedicated top rail. Anchoring it to
    // the selected column keeps the card discoverable on narrow viewports.
    const col = 148, left = 60, top = 150, heatTop = 470, heatRow = 18;
    // Reserve a right-hand rail for the sentence classifier so the final state
    // never collides with the output probability bars on longer sequences.
    const cellW = 124, chartWidth = Math.max(920, left + steps.length * col + 240);
    const selected = steps[app.index] || steps[0], lastIndex = steps.length - 1;
    const selectedInputNorm = norm(selected.embedding), selectedInputLinearNorm = norm(selected.input_linear), selectedStateLinearNorm = norm(selected.state_linear), selectedCandidateNorm = norm(selected.candidate_hidden);
    const selectedDelta = norm(selected.hidden.map((value, index) => value - selected.previous_hidden[index]));
    const bestIndex = trace.probabilities.indexOf(Math.max(...trace.probabilities));
    const annotationX = Math.min(Math.max(left, left + app.index * col - 80), chartWidth - 365), chainY = top + 62, stateY = top + 151, outputY = top + 227, heatX = left + 2;
    const maxAbs = Math.max(0.001, ...steps.flatMap(step => step.hidden.slice(0, shownDims).map(value => Math.abs(Number(value)))));
    let out = `<defs>${marker('rnn-arrow', '#8a98ab')}${marker('rnn-arrow-active', '#248c88')}${marker('rnn-arrow-output', '#6285cf')}</defs>`;
    out += `<rect class="rnn-flow-surface" x="0" y="0" width="${chartWidth}" height="${heatTop + shownDims * heatRow + 84}" rx="0"/>`;
    out += `<text class="rnn-flow-kicker" x="${left}" y="125">时间展开的递归计算图</text><text class="rnn-flow-formula" x="${left}" y="146">hₜ = tanh(Wₓxₜ + Wₕhₜ₋₁ + b)</text>`;
    out += `<g class="rnn-parameter-loop"><path d="M${left + 22} 50 C${left + 22} 37 ${left + steps.length * col - 36} 37 ${left + steps.length * col - 36} 50"/><text x="${left + steps.length * col / 2 - 8}" y="119">Wₓ、Wₕ、b 在每个时间步共享</text></g>`;
    out += `<g class="rnn-selection-note"><rect x="${annotationX}" y="7" width="350" height="98" rx="9"/><text class="rnn-selection-title" x="${annotationX + 13}" y="26">选中 t=${app.index} · ${esc(selected.token)} · ID ${selected.token_id}</text><text class="rnn-selection-metric" x="${annotationX + 13}" y="45">‖xₜ‖ ${q(selectedInputNorm)}　‖Wₓxₜ+bₓ‖ ${q(selectedInputLinearNorm)}</text><text class="rnn-selection-metric" x="${annotationX + 13}" y="62">‖Wₕhₜ₋₁+bₕ‖ ${q(selectedStateLinearNorm)}　‖h̃ₜ‖ ${q(selectedCandidateNorm)}</text><text class="rnn-selection-metric" x="${annotationX + 13}" y="79">Δh ${q(selectedDelta)}　‖hₜ‖ ${q(norm(selected.hidden))}</text><text class="rnn-selection-metric" x="${annotationX + 13}" y="96">预测 ${esc(trace.labels[bestIndex])} ${(trace.probabilities[bestIndex] * 100).toFixed(1)}%</text></g>`;
    out += `<g class="rnn-initial-state"><rect x="4" y="${stateY + 7}" width="46" height="38" rx="8"/><text x="27" y="${stateY + 30}">h₀=0</text><title>初始隐藏状态 h₀ = 0</title><path class="rnn-flow-link memory-link" d="M50 ${stateY + 26} L${left - 3} ${stateY + 26}"/></g>`;
    steps.forEach((step, index) => {
      const x = left + index * col, active = index === app.index, token = esc(step.token), hiddenNorm = q(norm(step.hidden)), prevNorm = q(norm(step.previous_hidden));
      const inputNorm = q(norm(step.embedding)), inputLinearNorm = q(norm(step.input_linear)), stateLinearNorm = q(norm(step.state_linear)), candidateNorm = q(norm(step.candidate_hidden));
      out += `<g class="rnn-time-column ${active ? 'is-selected' : ''}" data-rnn-index="${index}" tabindex="0" role="button" aria-label="时间步 ${index}，词元 ${token}"><rect class="rnn-column-hit" x="${x - 8}" y="${top + 6}" width="${cellW + 16}" height="271" rx="12"/><text class="rnn-time-label" x="${x + cellW / 2}" y="${top + 22}">t=${index}</text>`;
      out += `<rect class="rnn-token-node" x="${x}" y="${chainY}" width="${cellW}" height="42" rx="10"/><text class="rnn-token-node-title" x="${x + cellW / 2}" y="${chainY + 18}">${token}</text><text class="rnn-token-node-sub" x="${x + cellW / 2}" y="${chainY + 33}">xₜ · ID ${step.token_id}</text>`;
      out += `<path class="rnn-flow-link input-link" d="M${x + cellW / 2} ${chainY + 42} L${x + cellW / 2} ${stateY - 8}"/><rect class="rnn-state-node-compact" x="${x}" y="${stateY}" width="${cellW}" height="52" rx="10"/><text class="rnn-state-title" x="${x + cellW / 2}" y="${stateY + 20}">hₜ</text><text class="rnn-state-sub" x="${x + cellW / 2}" y="${stateY + 37}">‖hₜ‖ ${hiddenNorm}</text>`;
      if (index === lastIndex) {
        out += `<path class="rnn-flow-link state-link" d="M${x + cellW / 2} ${stateY + 52} L${x + cellW / 2} ${outputY - 7}"/><rect class="rnn-output-node-compact" x="${x + 10}" y="${outputY}" width="${cellW - 20}" height="34" rx="8"/><text class="rnn-output-text" x="${x + cellW / 2}" y="${outputY + 21}">句末表示 h_T</text>`;
      } else {
        out += `<text class="rnn-state-sub" x="${x + cellW / 2}" y="${outputY + 21}">隐藏态传向下一步</text>`;
      }
      if (index < lastIndex) { const nextX = left + (index + 1) * col, showLabel = index === 0 || (index + 1) % 4 === 0; out += `<path class="rnn-flow-link memory-link" d="M${x + cellW} ${stateY + 26} C${x + cellW + 28} ${stateY + 26} ${nextX - 28} ${stateY + 26} ${nextX} ${stateY + 26}"><title>循环传递：hₜ → hₜ₊₁；‖Wₕhₜ+bₕ‖ ${stateLinearNorm}</title></path>${showLabel ? `<text class="rnn-edge-label" x="${x + col / 2}" y="${stateY - 9}">hₜ → hₜ₊₁</text>` : ''}`; }
      out += `<title>时间步 ${index}：${token}；‖xₜ‖ ${inputNorm}；输入项 ${inputLinearNorm}；循环项 ${stateLinearNorm}；候选状态 ${candidateNorm}；前状态范数 ${prevNorm}；当前状态范数 ${hiddenNorm}</title></g>`;
    });
    const finalX = left + lastIndex * col, classX = Math.min(chartWidth - 170, finalX + cellW + 18);
    out += `<path class="rnn-flow-link output-link" d="M${finalX + cellW / 2} ${outputY + 34} C${finalX + cellW / 2} ${outputY + 62} ${classX + 30} ${outputY + 62} ${classX + 30} ${outputY + 51}"/><g class="rnn-classifier-node"><rect x="${classX}" y="${outputY + 50}" width="150" height="${trace.labels.length * 26 + 50}" rx="11"/><text class="rnn-class-title" x="${classX + 14}" y="${outputY + 73}">句子分类 · softmax</text><text class="rnn-logits" x="${classX + 14}" y="${outputY + 91}">z = ${trace.logits.map(fmt).join(' · ')}</text>${probabilityBars(trace, classX + 14, outputY + 98, 128)}<title>预测 ${esc(trace.labels[bestIndex])} ${(trace.probabilities[bestIndex] * 100).toFixed(1)}%；logits ${trace.logits.map(fmt).join('，')}；概率 ${trace.probabilities.map(value => `${(value * 100).toFixed(1)}%`).join('，')}</title></g>`;
    out += `<line class="rnn-section-rule" x1="${left}" y1="${heatTop - 44}" x2="${chartWidth - 24}" y2="${heatTop - 44}"/><text class="rnn-heat-title" x="${heatX}" y="${heatTop - 18}">隐藏状态轨迹　hₜ[d]</text><text class="rnn-heat-note" x="${heatX + 165}" y="${heatTop - 18}">悬停单元格查看精确值 · 点击列同步上方时间步</text>`;
    out += `<g class="rnn-heat-axis"><text x="${heatX - 10}" y="${heatTop + 12}" text-anchor="end">维度</text>${steps.map((step, index) => `<text x="${heatX + index * col + cellW / 2}" y="${heatTop - 3}">t${index}</text>`).join('')}</g>`;
    for (let dim = 0; dim < shownDims; dim += 1) {
      const y = heatTop + dim * heatRow;
      out += `<text class="rnn-heat-dim" x="${heatX - 10}" y="${y + 13}" text-anchor="end">d${dim}</text>`;
      steps.forEach((step, index) => { const value = Number(step.hidden[dim] || 0), x = heatX + index * col + 16; out += `<g class="rnn-heat-cell-wrap ${index === app.index ? 'is-selected' : ''}" data-rnn-index="${index}" tabindex="0" role="button" aria-label="时间步 ${index} 隐藏维度 ${dim} 值 ${fmt(value)}"><rect class="rnn-heat-cell" x="${x}" y="${y}" width="${cellW - 32}" height="${heatRow - 3}" rx="3" style="fill:${heatColor(value, maxAbs)}"/><title>t=${index}, hₜ[${dim}] = ${fmt(value)}；色阶范围 −${fmt(maxAbs)} 至 +${fmt(maxAbs)}</title></g>`; });
    }
    out += `<g class="rnn-heat-legend"><rect class="rnn-heat-scale-negative" x="${heatX}" y="${heatTop + shownDims * heatRow + 14}" width="10" height="10" rx="2"/><text x="${heatX + 16}" y="${heatTop + shownDims * heatRow + 23}">−${fmt(maxAbs)}</text><rect class="rnn-heat-scale-zero" x="${heatX + 65}" y="${heatTop + shownDims * heatRow + 14}" width="10" height="10" rx="2"/><text x="${heatX + 81}" y="${heatTop + shownDims * heatRow + 23}">0</text><rect class="rnn-heat-scale-positive" x="${heatX + 105}" y="${heatTop + shownDims * heatRow + 14}" width="10" height="10" rx="2"/><text x="${heatX + 121}" y="${heatTop + shownDims * heatRow + 23}">+${fmt(maxAbs)}</text><text x="${heatX + 185}" y="${heatTop + shownDims * heatRow + 23}">前 ${shownDims}/${trace.hidden_dim} 维 · 统一色阶</text></g>`;
    const height = heatTop + shownDims * heatRow + 50;
    svg.setAttribute('viewBox', `0 0 ${chartWidth} ${height}`);
    svg.setAttribute('width', String(chartWidth));
    svg.setAttribute('height', String(height));
    svg.style.width = `${chartWidth}px`;
    svg.style.height = `${height}px`;
    svg.setAttribute('aria-label', `RNN 时间展开计算图，当前选中时间步 ${app.index}`); svg.innerHTML = out;
  }

  function render() {
    if (!app.trace) return;
    const trace = app.trace;
    if (!trace.steps?.length) return;
    const selected = trace.steps[app.index], last = app.index === trace.steps.length - 1;
    setText('rnn-caption', `${trace.steps.length} 个时间步 · 点击列或热图查看状态 · 当前 ${app.index + 1}/${trace.steps.length}`);
    setText('rnn-step-number', String(app.index + 1).padStart(2, '0'));
    setText('rnn-step-total', `/ ${String(trace.steps.length).padStart(2, '0')}`);
    setText('rnn-step-title', `${selected.token} · 位置 ${selected.index}`);
    setText('rnn-token-name', `${selected.token} · ID ${selected.token_id} · ${app.index + 1}/${trace.steps.length}`);
    setText('rnn-step-copy', last ? '这是最后一个有效词元；当前隐藏状态将用于整句分类。' : '当前词元向量与前一隐藏状态共同计算新状态，并传递到下一个位置。');
    const slider = $('rnn-token');
    if (slider) { slider.max = String(trace.steps.length - 1); slider.value = String(app.index); }
    const prev = $('rnn-prev'), next = $('rnn-next'), play = $('rnn-play');
    if (prev) prev.disabled = app.index === 0;
    if (next) next.disabled = last;
    if (play) play.textContent = app.timer ? 'Ⅱ 暂停' : '▶ 播放';
    setText('rnn-valid-tokens', trace.steps.length);
    setText('rnn-token-note', trace.truncated ? `原文 ${trace.original_tokens} 个，已截断` : '未截断');
    setText('rnn-hidden-dim', trace.hidden_dim);
    setText('rnn-state-norm', norm(selected.hidden).toFixed(3));
    setText('rnn-state-note', `位置 ${app.index} · ${selected.token}`);
    setText('rnn-unknown-tokens', trace.unknown_tokens);
    const prediction = trace.probabilities.indexOf(Math.max(...trace.probabilities));
    setText('rnn-result', `${trace.labels[prediction]} · ${(trace.probabilities[prediction] * 100).toFixed(1)}%`);
    setText('rnn-source', trace.text);
    renderDiagram();
    document.dispatchEvent(new CustomEvent('nlp-rnn-view', {detail: {trace, query: app.index}}));
  }

  async function run(text) {
    const requestId = ++app.serial;
    stop();
    app.trace = null;
    app.loading = true;
    setText('rnn-result', '等待本次运行');
    setText('rnn-source', text);
    document.dispatchEvent(new CustomEvent('nlp-rnn-run-start'));
    if (!text.trim()) {
      const message = '请输入包含汉字的中文文本';
      if ($('rnn-error')) { $('rnn-error').hidden = false; $('rnn-error').textContent = message; }
      setText('rnn-caption', '等待输入');
      renderStatus(message, 'rnn-error-label');
      app.loading = false;
      setText('rnn-result', '输入无效');
      return;
    }
    const runButton = $('rnn-run');
    if ($('rnn-error')) $('rnn-error').hidden = true;
    if (runButton) { runButton.disabled = true; runButton.setAttribute('aria-busy', 'true'); runButton.textContent = '运行中…'; }
    setText('rnn-caption', '正在生成 RNN trace…');
    renderStatus('正在生成 RNN trace…', 'rnn-loading-label');
    try {
      const response = await fetch('/api/rnn/trace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      const result = await response.json();
      if (requestId !== app.serial) return;
      if (!response.ok) throw new Error(result.error || '模型运行失败');
      app.trace = result; app.index = 0; app.loading = false; render();
      return result;
    } catch (error) {
      if (requestId !== app.serial) return;
      if ($('rnn-error')) { $('rnn-error').hidden = false; $('rnn-error').textContent = error.message; }
      setText('rnn-result', '本次运行失败');
      setText('rnn-caption', '运行失败'); renderStatus(error.message, 'rnn-error-label');
    } finally {
      if (requestId === app.serial) {
        app.loading = false;
        if (runButton) { runButton.disabled = false; runButton.removeAttribute('aria-busy'); runButton.textContent = '运行 RNN'; }
      }
    }
  }
  function stop() { if (app.timer) { clearInterval(app.timer); app.timer = null; } }
  function selectIndex(index, restoreFocus = false) {
    if (!app.trace?.steps?.length) return;
    stop();
    app.index = Math.max(0, Math.min(app.trace.steps.length - 1, index));
    render();
    if (restoreFocus) {
      const target = $('rnn-diagram')?.querySelector(`[data-rnn-index="${app.index}"]`);
      target?.focus({ preventScroll: true });
    }
  }
  function setHover(index, active) {
    const svg = $('rnn-diagram');
    if (!svg) return;
    svg.querySelectorAll('.rnn-time-column,.rnn-heat-cell-wrap').forEach(node => node.classList.toggle('is-hovered', active && Number(node.dataset.rnnIndex) === index));
  }
  $('rnn-run')?.addEventListener('click', () => run($('rnn-text').value)); $('rnn-example')?.addEventListener('click', () => { $('rnn-text').value = '虽然外观很好看，但是电池不耐用。'; run($('rnn-text').value); });
  $('rnn-prev')?.addEventListener('click', () => selectIndex(app.index - 1));
  $('rnn-next')?.addEventListener('click', () => selectIndex(app.index + 1));
  $('rnn-token')?.addEventListener('input', event => selectIndex(Number(event.target.value)));
  $('rnn-play')?.addEventListener('click', () => {
    if (!app.trace) return;
    if (app.timer) { stop(); render(); return; }
    if (app.index === app.trace.steps.length - 1) app.index = 0;
    app.timer = setInterval(() => {
      if (app.index >= app.trace.steps.length - 1) { stop(); render(); return; }
      app.index += 1; render();
    }, 1150);
    render();
  });
  $('rnn-diagram')?.addEventListener('click', event => { const node = event.target.closest('[data-rnn-index]'); if (!node) return; selectIndex(Number(node.dataset.rnnIndex)); });
  $('rnn-diagram')?.addEventListener('pointerover', event => { const node = event.target.closest('[data-rnn-index]'); if (node) setHover(Number(node.dataset.rnnIndex), true); });
  $('rnn-diagram')?.addEventListener('pointerout', event => { const node = event.target.closest('[data-rnn-index]'); if (!node || (event.relatedTarget && node.contains(event.relatedTarget))) return; setHover(Number(node.dataset.rnnIndex), false); });
  $('rnn-diagram')?.addEventListener('keydown', event => { const node = event.target.closest('[data-rnn-index]'); if (!node) return; const index = Number(node.dataset.rnnIndex); if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); selectIndex(index + (event.key === 'ArrowRight' ? 1 : -1), true); } else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); selectIndex(event.key === 'End' ? app.trace.steps.length - 1 : 0, true); } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectIndex(index); } });
  $('rnn-text')?.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run($('rnn-text').value); } });
  window.getRNNView = () => ({trace: app.trace, query: app.index, loading: app.loading});
  window.showRNNToken = (index, expectedText, expectedRun) => {
    if (!app.trace || (expectedText !== undefined && expectedText !== app.trace.text) ||
        (expectedRun !== undefined && expectedRun !== app.trace.model_run)) return false;
    selectIndex(index);
    return true;
  };
  window.pauseRNN = () => { stop(); if (app.trace) render(); };
  window.runRNNText = text => { $('rnn-text').value = text; return run(text); };
  if (document.body.dataset.autoRun !== 'false') {
    run($('rnn-text')?.value || '虽然外观很好看，但是电池不耐用。');
  } else {
    renderStatus('完成实验准备后，选择文本开始真实 RNN 推理。');
  }
})();
