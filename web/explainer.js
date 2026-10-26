/* Interactive replay of tensors captured from the local PyTorch model. */
(() => {
  const root = document.getElementById('explainer');
  const names = [
    ['输入', '字与 ID'], ['Embedding', '词向量 + 位置'], ['Q / K / V', '线性投影'],
    ['打分', 'Q · K / √d'], ['Mask', '遮挡补齐位'], ['Softmax', '分数变权重'],
    ['加权汇总', '权重 × V'], ['Encoder', '残差与 FFN'], ['分类', '池化与概率']
  ];
  const ex = {trace: null, stage: 4, query: 0, key: 0, head: 0, timer: null};
  const graphTabs = new WeakMap();
  const openedGraphs = new Set();
  function openGraph(text) {
    const tab = window.open(`/graph.html?text=${encodeURIComponent(text)}&play=1`, '_blank');
    if (tab) {graphTabs.set(tab, text);openedGraphs.add(tab)}
    return tab;
  }
  window.openTraceGraph = openGraph;
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.data?.type !== 'graph-ready') return;
    if (graphTabs.has(event.source) && ex.trace) event.source.postMessage({type:'graph-trace', trace:ex.trace}, location.origin);
  });
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = value => Number(value).toFixed(4);
  const validCount = t => t.valid.filter(Boolean).length;
  const cell = () => (ex.trace.masked.attention);
  const tokenName = i => `${ex.trace.tokens[i]} · ${i}`;

  function vector(values, label, shown = 8) {
    if (!values) return '';
    const first = values.slice(0, shown);
    const max = Math.max(.01, ...first.map(x => Math.abs(x)));
    return `<div class="ex-small">${esc(label)} · ${values.length} 维，显示前 ${first.length} 维</div>
      <div class="ex-vector" aria-hidden="true">${first.map(x => `<span class="${x < 0 ? 'neg' : ''}" style="height:${Math.max(5, Math.abs(x) / max * 45)}px" title="${fmt(x)}"></span>`).join('')}</div>
      <div class="ex-vector-values">[${first.map(fmt).join(', ')}${values.length > shown ? ', …' : ''}]</div>
      ${values.length > shown ? `<details class="ex-small"><summary>展开全部 ${values.length} 维数值</summary><div class="ex-vector-values">[${values.map(fmt).join(', ')}]</div></details>` : ''}`;
  }

  function bars(items, max = 1) {
    return items.map(({name, value}) => `<div class="ex-mini"><span title="${esc(name)}">${esc(name)}</span><div class="ex-mini-track"><i class="ex-mini-fill" style="width:${Math.max(0, Math.min(100, value / max * 100))}%"></i></div><strong>${fmt(value)}</strong></div>`).join('');
  }

  function architecture() {
    const t = ex.trace, n = validCount(t);
    const groups = [
      {x: 10, title: '输入与位置', detail: `${n} 有效 + ${t.model.max_length - n} PAD`, shape: `[1, ${t.model.max_length}]`, jump: 0, color: '#63d2d0'},
      {x: 190, title: 'Embedding', detail: '词向量 + 位置向量', shape: `[1, ${t.model.max_length}, ${t.model.dimension}]`, jump: 1, color: '#79a9ff'},
      {x: 370, title: '多头注意力', detail: 'Q/K/V · mask · softmax', shape: `[${t.model.heads}, ${t.model.max_length}, ${t.model.max_length}]`, jump: 2, color: '#c295ff'},
      {x: 550, title: 'Encoder', detail: '残差 · Norm · FFN', shape: `[1, ${t.model.max_length}, ${t.model.dimension}]`, jump: 7, color: '#ffb577'},
      {x: 730, title: '池化与分类', detail: '句向量 → 三类概率', shape: '[1, 3]', jump: 8, color: '#8be0ad'}
    ];
    const active = ex.stage === 0 ? 0 : ex.stage === 1 ? 1 : ex.stage < 7 ? 2 : ex.stage === 7 ? 3 : 4;
    const currentX = groups[active].x + 75;
    return `<div class="ex-architecture"><div class="ex-architecture-title"><strong>本次推理的完整结构</strong><span>点击模块跳转 · 彩色轨迹表示当前观察位置</span></div>
      <div class="ex-architecture-scroll"><svg viewBox="0 0 900 170" role="img" aria-label="输入经过 Embedding、多头注意力、Encoder，最后池化分类">
        <defs><linearGradient id="ex-line"><stop offset="0" stop-color="#63d2d0"/><stop offset="0.5" stop-color="#a787f9"/><stop offset="1" stop-color="#8be0ad"/></linearGradient></defs>
        <path d="M85 88 H805" class="ex-architecture-back"/><path d="M85 88 H${currentX}" class="ex-architecture-progress"/>
        ${groups.map((g,p) => `<g data-jump="${g.jump}" class="ex-architecture-card ${active === p ? 'active' : ''}" style="--ex-color:${g.color}" tabindex="0" role="button" aria-label="查看${g.title}"><rect x="${g.x}" y="28" width="150" height="118" rx="13"/><text x="${g.x + 13}" y="57" class="ex-architecture-label">${g.title}</text><text x="${g.x + 13}" y="84" class="ex-architecture-detail">${g.detail}</text><text x="${g.x + 13}" y="112" class="ex-architecture-shape">${g.shape}</text><circle cx="${g.x + 133}" cy="44" r="4" fill="${g.color}"/></g>`).join('')}
        <circle cx="${currentX}" cy="88" r="6" fill="#fff0a8" class="ex-architecture-marker"><animate attributeName="r" values="5;8;5" dur="1.6s" repeatCount="indefinite"/></circle>
      </svg></div><p>当前标记：<b style="color:#ffe59e">「${esc(t.tokens[ex.query])}」</b>，位置 ${ex.query}。注意力汇总后，各字的信息会混合；末端的标记表示继续观察该位置的表示，并非精确归因。</p></div>`;
  }

  function tracerView() {
    const t = ex.trace, n = validCount(t);
    if (ex.stage < 5 || ex.stage > 6) return '';
    if (n > 12) return `<div class="ex-trace-note">当前有 ${n} 个有效 token。彩色连线演示限定在 12 个以内，以免线条遮住计算；点击「载入短句并播放」可看完整追踪。下方原有热力图仍显示本次完整输入。</div>`;
    const a = t.masked.attention, source = ex.query, h = ex.head, values = a.weights[h].slice(0, n).map(row => row[source]);
    const max = Math.max(.01, ...values), height = Math.max(235, n * 23 + 20), originY = height / 2;
    const lines = values.map((value,p) => {
      const y = 17 + p * 23, opacity = (.18 + .77 * value / max).toFixed(3), width = (1 + 5 * value / max).toFixed(2);
      return `<path d="M185 ${originY} C355 ${originY}, 455 ${y}, 650 ${y}" stroke="#eebc76" stroke-width="${width}" opacity="${opacity}" fill="none" class="ex-trace-line"/><circle cx="650" cy="${y}" r="4" fill="${p === source ? '#ffe29a' : '#6bd4e9'}"/><text x="666" y="${y + 4}" class="ex-trace-label">${esc(t.tokens[p])} · ${fmt(value)}</text>`;
    }).join('');
    return `<div class="ex-trace-view"><div class="ex-trace-heading"><strong>标记字的信息怎样被读取</strong><span>头 ${h + 1} · 每条线显示真实的 weight[查询位置, ${source}]</span></div><div class="ex-trace-scroll"><svg viewBox="0 0 900 ${height}" role="img" aria-label="标记字被其他位置读取的注意力权重"><rect x="22" y="${originY - 23}" width="163" height="46" rx="11" fill="#5e452d" stroke="#f5c581"/><text x="39" y="${originY + 5}" class="ex-trace-source">${esc(t.tokens[source])} · 位置 ${source} 的 V</text>${lines}</svg></div><p>线宽表示注意力权重；该头对每个查询位置使用 <code>weight × V</code> 加权汇总。它说明信息路由，不等于这个字对最终分类的因果贡献。</p></div>`;
  }

  function stageContent() {
    const t = ex.trace, m = t.masked, u = t.unmasked, a = m.attention;
    const i = ex.query, j = ex.key, h = ex.head, n = validCount(t);
    const q = a.q[h][i], k = a.k[h][j], v = a.v[h][j];
    const raw = a.raw_scores[h][i][j], maskedWeight = a.weights[h][i][j], openWeight = u.attention.weights[h][i][j];
    const query = esc(tokenName(i)), key = esc(tokenName(j));
    const description = [
      '先确定模型实际收到的 token、词表编号和有效位置。',
      '词向量与位置向量相加，得到进入 Transformer 的表示。',
      '同一个输入向量分别投影为 Query、Key、Value。',
      '当前字的 Q 与目标字的 K 做点积，再按头维度缩放。',
      '将补齐位置的 key 分数置为极小值，避免它参与汇总。',
      '对当前查询这一整行做 softmax，得到关注各位置的权重。',
      '权重乘对应的 V 并求和；两个头拼接后再线性投影。',
      '经过注意力残差、归一化、前馈网络和第二次残差归一化。',
      '只池化有效 token，线性分类后用 softmax 得到三类概率。'
    ][ex.stage];
    let left = '', right = '';
    if (ex.stage === 0) {
      left = `<h4>真正进入模型的序列</h4><p>当前选中「${query}」：词表 ID 为 <b>${t.ids[i]}</b>，位置为 <b>${i}</b>。</p><span class="ex-formula">原文 → 按字切分 → ID → 补齐到 ${t.model.max_length} 位</span><p>实际输入 ${n} 个有效 token，${t.model.max_length - n} 个 &lt;PAD&gt;。${t.truncated ? '超出长度的后续文字已截断。' : ''}</p>`;
      right = `<h4>观察什么</h4><p>ID 只是查找嵌入矩阵的行号；补齐位 ID 为 0。接下来跟踪同一个位置的数值变化。</p>`;
    } else if (ex.stage === 1) {
      left = `<h4>「${query}」的输入向量</h4><span class="ex-formula">X[${i}] = E[${t.ids[i]}] + P[${i}]</span>${vector(m.token_embedding[i], '词向量 E')}${vector(m.position_embedding[i], '位置向量 P')}`;
      right = `<h4>逐维相加</h4>${vector(m.embedding[i], '合成后的 X')}<p>图中蓝色和橙色表示数值正负，柱高表示绝对值；横轴是向量维度，不是词语顺序。</p>`;
    } else if (ex.stage === 2) {
      left = `<h4>「${query}」发出查询</h4><span class="ex-formula">Q = XWq，K = XWk，V = XWv<br>头 ${h + 1}：维度 ${q.length}</span>${vector(q, 'Q：当前查询字')}${vector(k, `K：目标字「${tokenName(j)}」`)}`;
      right = `<h4>目标位置携带的信息</h4>${vector(v, `V：目标字「${tokenName(j)}」`)}<p>Q、K 决定权重；V 是之后被加权汇总的内容。当前模型有 ${t.model.heads} 个注意力头。</p>`;
    } else if (ex.stage === 3) {
      left = `<h4>一次真实的 Q · K</h4><p>查询「${query}」→ 目标「${key}」，注意力头 ${h + 1}。</p><span class="ex-formula">score[${i}, ${j}] = Q[${i}] · K[${j}] / √${q.length}</span><div class="ex-number">${fmt(raw)}</div><p>点积使用全部 ${q.length} 个维度；上一步的柱状图只显示前 8 维。</p>`;
      right = `<h4>这一行的其他分数</h4>${bars(a.raw_scores[h][i].slice(0, n).map((x, p) => ({name: tokenName(p), value: Math.abs(x)})).sort((x, y) => y.value - x.value).slice(0, 6), Math.max(.01, ...a.raw_scores[h][i].slice(0, n).map(Math.abs)))}<p class="ex-small">柱长表示分数绝对值，正负需看具体数值。</p>`;
    } else if (ex.stage === 4) {
      const pad = !t.valid[j];
      left = `<h4>同一模型，有无 padding mask</h4><p>目标「${key}」${pad ? '是补齐位' : '是有效 token'}。原始分数为 <b>${fmt(raw)}</b>。</p><span class="ex-formula">scores = scores.masked_fill(~valid_key, -1e9)</span><div class="ex-number">${pad ? '−1e9' : fmt(raw)}</div><p>${pad ? '遮挡后该列不能从 softmax 获得有效权重。' : '有效 token 的分数保持不变。请改选一个 <PAD> 来看遮挡。'}</p>`;
      right = `<h4>该格权重对照</h4>${bars([{name:'有 mask', value:maskedWeight}, {name:'无 mask', value:openWeight}], Math.max(.01, maskedWeight, openWeight))}<p>只遮挡 key 列。图中展示的是同一组模型权重和同一条输入的两次前向计算。</p>`;
    } else if (ex.stage === 5) {
      const row = a.weights[h][i];
      const top = row.slice(0, n).map((value, p) => ({name:tokenName(p), value})).sort((x,y) => y.value - x.value).slice(0, 8);
      left = `<h4>「${query}」这一行的权重</h4><span class="ex-formula">weight[${i}, :] = softmax(masked_scores[${i}, :])</span><p>选中目标「${key}」的权重：</p><div class="ex-number">${fmt(maskedWeight)}</div><p>有效位置的权重总和约为 ${fmt(row.reduce((sum,x) => sum + x, 0))}。颜色或权重不能单独证明模型的语义理解。</p>`;
      right = `<h4>权重最高的有效位置</h4>${bars(top, Math.max(.01, ...top.map(x => x.value)))}<p class="ex-small">点击上方任意字，再切换查询位置。</p>`;
    } else if (ex.stage === 6) {
      const weighted = v.map(x => x * maskedWeight);
      left = `<h4>把目标的 V 纳入汇总</h4><span class="ex-formula">context[${i}] = Σⱼ weight[${i}, j] × V[j]</span><p>当前「${key}」的权重 ${fmt(maskedWeight)} 乘它的 V：</p>${vector(weighted, '这一项的贡献')}${vector(a.context[h][i], `头 ${h + 1} 的汇总向量`)}`;
      right = `<h4>多头合并</h4>${vector(a.projected[i], '拼接各头并线性投影后')}<p>左侧只展示一个目标的贡献；汇总向量包含该查询行所有目标的贡献。</p>`;
    } else if (ex.stage === 7) {
      left = `<h4>Transformer Encoder 内部</h4><span class="ex-formula">H₁ = Norm(X + Attention(X))<br>H₂ = Norm(H₁ + FFN(H₁))</span>${vector(m.after_attention[i], '第一次残差与归一化后')}${vector(m.ffn_output[i], 'FFN 输出')}`;
      right = `<h4>「${query}」的新表示</h4>${vector(m.encoder_output[i], 'Encoder 输出 H₂')}<p>模型只有 1 个 Encoder 块；这里的向量来自本次实际推理。</p>`;
    } else {
      const best = m.probabilities.indexOf(Math.max(...m.probabilities));
      left = `<h4>从一整句到分类结果</h4><span class="ex-formula">句向量 = 有效位置的 Encoder 输出均值<br>logits = Linear(句向量)<br>概率 = softmax(logits)</span>${vector(m.pooled, '整句池化向量')}<p>Logits：${m.logits.map(fmt).join(' / ')}</p>`;
      right = `<h4>本次真实预测：${esc(t.labels[best])}</h4>${bars(t.labels.map((name,p) => ({name,value:m.probabilities[p]})))}<p>这是模型预测，不是人工打分；小语料训练的模型可能判断错误。</p>`;
    }
    return `<div class="ex-focus"><div class="ex-panel ex-pulse">${left}</div><div class="ex-panel">${right}</div></div><p class="ex-lead" style="margin-top:12px">${description}</p><div class="ex-progress"><span style="width:${(ex.stage + 1) / names.length * 100}%"></span></div>`;
  }

  function draw() {
    if (!ex.trace) {
      root.innerHTML = '<div class="ex-top"><div><div class="ex-tag">交互式计算回放</div><h3>Transformer 内部怎样处理这条文本？</h3><p class="ex-lead">运行一条文本后，点击字和计算步骤，查看这次模型推理的真实张量。</p></div></div>';
      return;
    }
    const t = ex.trace, n = validCount(t), pad = t.model.max_length - n;
    root.innerHTML = `<div class="ex-top"><div><div class="ex-tag">交互式计算回放 · 本地 PyTorch</div><h3>追踪一个字，在 Transformer 中经历什么</h3><p class="ex-lead">点字选查询位置；选目标字看 Q·K、mask 与 V 汇总。每一步均读取本次推理记录。</p></div><div class="ex-live">● 真实推理数据</div></div>
      <div class="ex-controls"><button data-action="graph" class="ex-demo">当前文本 · 网状图 ↗</button><button data-action="demo" class="ex-demo">固定短句示例 · 新页面</button><button data-action="prev" aria-label="上一步">← 上一步</button><button data-action="play" class="ex-play">${ex.timer ? 'Ⅱ 暂停' : '▶ 播放步骤'}</button><button data-action="next" aria-label="下一步">下一步 →</button><div class="ex-heads"><button data-head="0" class="${ex.head === 0 ? 'active' : ''}">头 1</button><button data-head="1" class="${ex.head === 1 ? 'active' : ''}">头 2</button></div></div>
      ${architecture()}
      <div class="ex-pipeline" aria-label="计算步骤，可横向滚动">${names.map(([title,subtitle],p) => `<button class="ex-stage ${p === ex.stage ? 'active' : p < ex.stage ? 'visited' : ''}" data-stage="${p}" aria-current="${p === ex.stage ? 'step' : 'false'}">${title}<small>${subtitle}</small></button>`).join('')}</div>
      <div class="ex-tokenbar" aria-label="选择查询 token">${t.tokens.slice(0,n).map((name,p) => `<button class="ex-token ${p === ex.query ? 'selected' : ''} ${p === ex.key ? 'key' : ''}" data-query="${p}" title="位置 ${p}，ID ${t.ids[p]}">${esc(name)}</button>`).join('')}${pad ? `<button class="ex-token pad ${ex.key >= n ? 'key' : ''}" data-key="${n}" title="第一个补齐位置">&lt;PAD&gt; × ${pad}</button>` : ''}</div>
      <div class="ex-selectors"><span>金色：标记字／查询位置「${esc(tokenName(ex.query))}」</span><span>· 青框：本步计算的目标位置</span><label for="ex-key">目标：</label><select id="ex-key">${t.tokens.map((name,p) => `<option value="${p}" ${p === ex.key ? 'selected' : ''}>${p}: ${esc(name)}</option>`).join('')}</select></div>
      ${tracerView()}${stageContent()}`;
    const pipeline = root.querySelector('.ex-pipeline');
    const active = pipeline.querySelector('.ex-stage.active');
    pipeline.scrollLeft = ex.stage <= 4 ? 0 : Math.max(0, active.offsetLeft - pipeline.offsetLeft - pipeline.clientWidth / 2 + active.clientWidth / 2);
    if (typeof state !== 'undefined') {
      const linkedNode = ex.stage === 0 ? 'tokens' : ex.stage === 1 ? 'embedding' : ex.stage < 7 ? 'attention' : ex.stage === 7 ? 'encoder' : 'prediction';
      if (state.node !== linkedNode) { state.node = linkedNode; flow(); render(); }
    }
  }

  function pause() { if (ex.timer) { clearInterval(ex.timer); ex.timer = null; } }
  function advance() {
    if (ex.stage < names.length - 1) {
      ex.stage++;
      if (ex.stage === 4) ex.key = Math.min(validCount(ex.trace), ex.trace.tokens.length - 1);
      if (ex.stage === 5) ex.key = ex.query;
    } else pause();
    draw();
  }
  window.explainerLoad = trace => {
    pause(); ex.trace = trace; ex.stage = 4; ex.query = 0; ex.head = 0;
    const n = validCount(trace); ex.key = n < trace.tokens.length ? n : 0;
    for(const tab of openedGraphs){if(tab.closed)openedGraphs.delete(tab);else tab.postMessage({type:'graph-trace',trace},location.origin)}
    draw();
  };
  window.explainerClear = () => { pause(); ex.trace = null; draw(); };
  window.explainerSelect = (query, key) => {
    if (!ex.trace) return;
    ex.query = Math.max(0, Math.min(validCount(ex.trace) - 1, query));
    ex.key = Math.max(0, Math.min(ex.trace.tokens.length - 1, key));
    ex.stage = 5; draw();
  };
  root.addEventListener('click', async event => {
    if (!ex.trace) return;
    const jump = event.target.closest('[data-jump]');
    if (jump && root.contains(jump)) { pause(); ex.stage = +jump.dataset.jump; draw(); return; }
    const btn = event.target.closest('button'); if (!btn || !root.contains(btn)) return;
    if (btn.dataset.action === 'graph') {
      if (!openGraph(ex.trace.text)) document.getElementById('status').textContent = '浏览器阻止了新页面，请允许打开后重试。';
      return;
    }
    if (btn.dataset.action === 'demo') {
      pause();
      const demoText = '外观好看但电池不耐用';
      const tab = openGraph(demoText);
      switchSource('custom'); document.getElementById('custom').value = demoText;
      await run();
      if (ex.trace?.text !== demoText) return;
      if (tab) tab.postMessage({type:'graph-trace', trace:ex.trace}, location.origin);
      ex.query = 7; ex.key = 7; ex.stage = 0; ex.timer = setInterval(advance, 2300); draw();
      if (!tab) document.getElementById('status').textContent = '浏览器阻止了新页面；主页面仍可播放。';
      return;
    }
    if (btn.dataset.stage !== undefined) { pause(); ex.stage = +btn.dataset.stage; }
    else if (btn.dataset.query !== undefined) { ex.query = +btn.dataset.query; if (ex.stage >= 5 && ex.stage <= 6) ex.key = ex.query; }
    else if (btn.dataset.key !== undefined) { ex.key = +btn.dataset.key; }
    else if (btn.dataset.head !== undefined) { ex.head = +btn.dataset.head; if (typeof state !== 'undefined') { state.head = ex.head; if (state.node === 'attention') render(); } }
    else if (btn.dataset.action === 'prev') { pause(); ex.stage = Math.max(0, ex.stage - 1); }
    else if (btn.dataset.action === 'next') { pause(); ex.stage = Math.min(names.length - 1, ex.stage + 1); }
    else if (btn.dataset.action === 'play') {
      if (ex.timer) pause();
      else { if (ex.stage === names.length - 1) ex.stage = 0; ex.timer = setInterval(advance, 1800); }
    }
    draw();
  });
  root.addEventListener('change', event => {
    if (event.target.id === 'ex-key') { ex.key = +event.target.value; draw(); }
  });
  document.addEventListener('click', event => {
    if (!ex.trace) return;
    if (event.target.id === 'head0' || event.target.id === 'head1') { ex.head = event.target.id === 'head0' ? 0 : 1; draw(); }
    if (event.target.matches('[data-row][data-col]')) window.explainerSelect(+event.target.dataset.row, +event.target.dataset.col);
  });
  draw();
})();
