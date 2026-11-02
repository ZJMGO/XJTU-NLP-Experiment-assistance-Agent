(() => {
  const $ = id => document.getElementById(id);
  const state = {trace:null, index:0, timer:null, compare:null};
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const list = value => Array.isArray(value) ? value : [];
  const finite = value => Number.isFinite(Number(value));
  const fmt = value => finite(value) ? Number(value).toFixed(4) : '—';
  const vectors = (trace, key) => list(trace?.[key]);
  const current = () => state.trace?.tokens?.[state.index] || null;
  const stop = () => { if (state.timer) { clearInterval(state.timer); state.timer = null; } };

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
    stop();
    $('em-error').hidden = true;
    $('em-run').disabled = true;
    $('em-run').textContent = '读取中…';
    try {
      state.trace = await fetchTrace(text);
      state.index = 0;
      state.compare = null;
      setInitializationStatus(state.trace.initialization);
      $('em-compare-results').hidden = true;
      $('em-compare-status').textContent = '已就绪。选中一个词元并指定新位置，比较词向量、位置向量和输入向量。';
      $('em-result-note').textContent = `${state.trace.model?.name || '当前账号模型'} · ${state.trace.scope || 'checkpoint 权重'}`;
      render();
    } catch (error) {
      $('em-error').hidden = false;
      $('em-error').textContent = error.message;
    } finally {
      $('em-run').disabled = false;
      $('em-run').textContent = '读取真实权重';
    }
  }

  async function compare() {
    if (!state.trace) return;
    const button = $('em-compare-run'), status = $('em-compare-status');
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
      const result = await fetchTrace(state.trace.text, 'fixed', position);
      state.compare = {trace: result, position};
      renderComparison();
      status.textContent = `已固定词元「${current()}」及 ID ${state.trace.ids[state.index]}，仅将它的位置改为 ${position}。`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  function selectIndex(index) {
    if (!state.trace) return;
    stop();
    state.index = Math.max(0, Math.min(state.trace.tokens.length - 1, index));
    render();
  }

  $('em-run').addEventListener('click', () => run());
  $('em-example').addEventListener('click', () => {
    $('em-text').value = '虽然这家店的外观很好看，但是服务很差。';
    run();
  });
  $('em-position-mode').addEventListener('change', event => {
    $('em-fixed-position-wrap').hidden = event.target.value !== 'fixed';
  });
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
    if (state.index >= state.trace.tokens.length - 1) state.index = 0;
    state.timer = setInterval(() => {
      if (state.index >= state.trace.tokens.length - 1) { stop(); render(); return; }
      state.index++;
      render();
    }, 800);
    render();
  });
  $('em-dimension-limit').addEventListener('change', render);
  $('em-compare-run').addEventListener('click', compare);
  document.querySelectorAll('[data-em-jump]').forEach(button => button.addEventListener('click', () => {
    document.getElementById(button.dataset.emJump)?.scrollIntoView({behavior:'smooth', block:'start'});
  }));
  window.addEventListener('beforeunload', stop);
  run();
})();
