(() => {
  const $ = id => document.getElementById(id);
  const parameterNames = {epochs:'训练轮数', batch_size:'Batch size', learning_rate:'学习率', init_seed:'初始化种子'};
  const metricNames = {train_loss:'训练损失', train_accuracy:'训练准确率',
    valid_accuracy:'验证准确率', macro_f1:'验证 Macro-F1'};
  const descriptions = {
    epochs:'轮数决定训练集被完整遍历几次。观察训练指标与验证指标是否一起变化。',
    batch_size:'Batch size 决定每次更新使用多少条文本；这份训练集每轮约有 1920 条。',
    learning_rate:'学习率传给 AdamW，影响参数更新的幅度。数值变大并不保证验证表现更好。',
    init_seed:'初始化种子改变起始权重；数据划分保持不变。固定其它设置、只换种子，可检查结论对初始化是否敏感。'
  };
  let experiments = [];
  let comparison = null;
  let lockedPlan = null;
  let lastReplay = null;
  let requestNumber = 0;
  let replayRequest = 0;
  let coachRequest = 0;
  let graphSelection = null;

  document.addEventListener('nlp-graph-view', event => {
    const next = {text:event.detail.trace.text, query_index:event.detail.query,
      head_index:event.detail.head, query_token:event.detail.trace.tokens[event.detail.query]};
    if (!graphSelection || next.text !== graphSelection.text || next.query_index !== graphSelection.query_index ||
        next.head_index !== graphSelection.head_index) {
      replayRequest += 1;
      $('replay-evidence').hidden = true;
      lastReplay = null;
      graphSelection = next;
      updateReplayState();
    }
  });

  const pythonKeywords = new Set(['for','in','from','import','as','if','else','return','with','class','def','True','False','None']);
  const pythonBuiltins = new Set(['range','len','int','float','str','list','dict']);
  const pythonClasses = new Set(['AutoTokenizer','AutoModelForSequenceClassification','TrainingArguments','Trainer','CrossEntropyLoss','AdamW']);
  const pythonParameters = new Set(['epochs','batch_size','learning_rate','head_dim','num_labels','num_train_epochs',
    'per_device_train_batch_size','eval_strategy','train_dataset','eval_dataset','output_dir','processing_class']);

  function colorPython(source) {
    const fragment = document.createDocumentFragment();
    const tokens = source.match(/#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|[A-Za-z_]\w*|\s+|[^\s]/g) || [];
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];
      if (/^\s+$/.test(token)) { fragment.appendChild(document.createTextNode(token)); continue; }
      const next = tokens.slice(index + 1).find(item => !/^\s+$/.test(item));
      let kind = '';
      if (token.startsWith('#')) kind = 'comment';
      else if (token.startsWith('"') || token.startsWith("'")) kind = 'string';
      else if (/^\d/.test(token)) kind = 'number';
      else if (pythonKeywords.has(token)) kind = 'keyword';
      else if (pythonBuiltins.has(token)) kind = 'builtin';
      else if (pythonClasses.has(token)) kind = 'class';
      else if (pythonParameters.has(token)) kind = 'parameter';
      else if (next === '(' && /^[A-Za-z_]\w*$/.test(token)) kind = 'function';
      else if (/^[A-Za-z_]\w*$/.test(token)) kind = 'variable';
      else if (/^[=+*/@.,():-]$/.test(token)) kind = 'operator';
      if (!kind) { fragment.appendChild(document.createTextNode(token)); continue; }
      const span = document.createElement('span');
      span.className = `syntax-${kind}`;
      span.textContent = token;
      fragment.appendChild(span);
    }
    return fragment;
  }

  document.querySelectorAll('#code-map .source-line code').forEach(code => {
    code.replaceChildren(colorPython(code.textContent));
  });

  function showParameter(name) {
    document.querySelectorAll('[data-focus-param],[data-code-param]').forEach(item => {
      item.classList.toggle('active', item.dataset.focusParam === name || item.dataset.codeParam === name);
    });
    $('code-sync-explain').textContent = descriptions[name];
  }

  function syncValues(name = 'learning_rate') {
    const epochs = Number($('lesson-epochs').value);
    const batch = Number($('lesson-batch').value);
    const lr = Number($('lesson-lr').value);
    const seed = Number($('lesson-seed').value);
    $('sync-epochs').textContent = `${epochs} 轮`;
    $('sync-batch').textContent = `${batch} 条/批`;
    $('sync-lr').textContent = String(lr);
    $('sync-seed').textContent = String(seed);
    $('code-current-values').textContent = `${epochs} 轮 · ${batch} 条/批 · 学习率 ${lr} · 初始化种子 ${seed}`;
    showParameter(name);
  }

  for (const [id, parameter] of [['lesson-epochs','epochs'],['lesson-batch','batch_size'],['lesson-lr','learning_rate'],['lesson-seed','init_seed']]) {
    $(id).addEventListener('change', () => syncValues(parameter));
    $(id).addEventListener('focus', () => showParameter(parameter));
  }
  document.querySelectorAll('[data-focus-param]').forEach(button => button.addEventListener('click', () => showParameter(button.dataset.focusParam)));
  syncValues();

  for (const [name, buttonId, panelId] of [['actual','code-tab-actual','code-panel-actual'],
                                            ['engineering','code-tab-engineering','code-panel-engineering']]) {
    $(buttonId).addEventListener('click', () => {
      for (const [other, otherButton, otherPanel] of [['actual','code-tab-actual','code-panel-actual'],
                                                     ['engineering','code-tab-engineering','code-panel-engineering']]) {
        const active = other === name;
        $(otherButton).classList.toggle('active', active);
        $(otherButton).setAttribute('aria-selected', String(active));
        $(otherPanel).hidden = !active;
      }
    });
  }

  function element(tag, className, content) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (content !== undefined) item.textContent = content;
    return item;
  }

  function selectedRuns() {
    return [$('compare-run-a').value,$('compare-run-b').value]
      .map(value => experiments.find(run => String(run.run) === value));
  }

  function updateReplayState() {
    const [a,b] = selectedRuns();
    const locked = comparison && a && b && comparison.a.run === a.run && comparison.b.run === b.run;
    const ready = locked && a.replay_available && b.replay_available && graphSelection;
    $('replay-load').disabled = !ready;
    $('replay-status').textContent = !a || !b ? '至少需要两个训练版本。'
      : !locked ? '先写下假设并锁定 A/B 对照，再回放这两版权重。'
      : !a.replay_available || !b.replay_available ? '所选旧版本缺少独立权重；可查看历史指标，或选择新保存的版本。'
      : !graphSelection ? '请先运行上方文本，确定查询位置。'
      : `当前文本「${graphSelection.text}」· 查询「${graphSelection.query_token}」· 头 ${graphSelection.head_index + 1}。`;
  }

  function fillRuns(items) {
    requestNumber += 1;
    replayRequest += 1;
    coachRequest += 1;
    experiments = Array.isArray(items) ? items : [];
    comparison = null;
    lockedPlan = null;
    lastReplay = null;
    $('compare-evidence').replaceChildren();
    $('compare-exercise').hidden = true;
    $('compare-check').disabled = false;
    $('compare-reset-plan').hidden = true;
    for (const id of ['compare-hypothesis','compare-prediction','compare-falsifier']) $(id).readOnly = false;
    $('replay-evidence').hidden = true;
    const a = $('compare-run-a'), b = $('compare-run-b');
    for (const select of [a,b]) {
      select.replaceChildren();
      for (const run of experiments) {
        const option = document.createElement('option');
        option.value = String(run.run);
        option.textContent = `#${run.run} · ${run.epochs} 轮 · batch ${run.batch_size} · lr ${run.learning_rate} · 种子 ${run.init_seed ?? 2026}`;
        select.appendChild(option);
      }
    }
    const enough = experiments.length >= 2;
    $('compare-load').disabled = !enough;
    a.disabled = b.disabled = !enough;
    if (enough) {
      a.value = String(experiments[experiments.length - 2].run);
      b.value = String(experiments[experiments.length - 1].run);
      $('compare-status').textContent = '已选最近两个版本。确认它们改了哪些参数，再点击“读取对照”。';
    } else {
      $('compare-status').textContent = `当前账号有 ${experiments.length} 次自建训练版本；至少需要两次。初始模型不计入对照。`;
    }
    updateReplayState();
  }
  document.addEventListener('nlp-training-history', event => fillRuns(event.detail.experiments));
  for (const id of ['compare-run-a','compare-run-b']) {
    $(id).addEventListener('change', () => {
      requestNumber += 1;
      replayRequest += 1;
      coachRequest += 1;
      comparison = null;
      lockedPlan = null;
      lastReplay = null;
      $('compare-evidence').replaceChildren();
      $('compare-exercise').hidden = true;
      $('compare-check').disabled = false;
      $('compare-reset-plan').hidden = true;
      for (const field of ['compare-hypothesis','compare-prediction','compare-falsifier']) $(field).readOnly = false;
      $('replay-evidence').hidden = true;
      $('compare-status').textContent = '版本已改变，点击“读取对照”获取对应数值。';
      updateReplayState();
    });
  }

  function renderReplay(data) {
    lastReplay = data;
    const target = $('replay-evidence');
    target.replaceChildren(); target.hidden = false;
    target.appendChild(element('h5','',`同一句话 · 查询「${data.query_token}」· 头 ${data.head_index + 1}`));
    const facts = element('div','replay-facts');
    for (const [label,value] of [['输入向量距离',data.embedding_l2_delta],
                                 ['Encoder 输出距离',data.encoder_l2_delta],
                                 ['注意力最大差',data.attention_max_abs_delta],
                                 ['预测类别',`${data.a.label} → ${data.b.label}`]]) {
      const card = element('div'); card.append(element('small','',label),element('strong','',String(value)));
      facts.appendChild(card);
    }
    target.appendChild(facts);
    const table = element('table','comparison-table');
    const head = element('tr');
    for (const value of ['类别概率',`A · #${data.a.run}`,`B · #${data.b.run}`,'B − A']) head.appendChild(element('th','',value));
    table.appendChild(head);
    ['正向','中性','负向'].forEach((label,index) => {
      const row = element('tr');
      row.append(element('th','',label),element('td','',percent(data.a.probabilities[index])),
        element('td','',percent(data.b.probabilities[index])),
        element('td','',signed(data.probability_delta_b_minus_a[index],true)));
      table.appendChild(row);
    });
    const wrap = element('div','comparison-table-wrap'); wrap.appendChild(table); target.appendChild(wrap);
    const attention = element('div','replay-attention');
    attention.appendChild(element('h5','','所选字读取的注意力：紫色 A，青色 B'));
    const positions = data.tokens.map((_,index) => index)
      .sort((a,b) => Math.max(data.a.attention_weights[b],data.b.attention_weights[b]) -
                       Math.max(data.a.attention_weights[a],data.b.attention_weights[a]))
      .slice(0,8).sort((a,b) => a-b);
    for (const index of positions) {
      const row = element('div','replay-attention-row');
      row.appendChild(element('span','',`${index} · ${data.tokens[index]}`));
      for (const [kind,value] of [['a',data.a.attention_weights[index]],['b',data.b.attention_weights[index]]]) {
        const bar = element('div',`replay-attention-bar ${kind}`);
        const fill = element('i'); fill.style.width = `${Math.max(0,Math.min(100,value * 100))}%`;
        bar.appendChild(fill); row.append(bar,element('small','',Number(value).toFixed(4)));
      }
      attention.appendChild(row);
    }
    target.appendChild(attention);
    target.appendChild(element('p','experiment-status',
      `PAD 列总注意力：${data.a.pad_attention_mass.toFixed(4)} → ${data.b.pad_attention_mass.toFixed(4)}。${data.scope}`));
    if (data.truncated) target.appendChild(element('p','experiment-status','输入超过 48 个词元，本次只比较前 48 个。'));
  }

  $('replay-load').addEventListener('click', async () => {
    const [a,b] = selectedRuns();
    if (!a || !b || !graphSelection) return;
    const selection = {...graphSelection};
    const currentRequest = ++replayRequest;
    $('replay-load').disabled = true;
    $('replay-status').textContent = '正在分别加载两版权重并运行同一句文本…';
    try {
      const response = await fetch('/api/experiment/training/replay', {
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({run_a:a.run,run_b:b.run,text:selection.text,
          query_index:selection.query_index,head_index:selection.head_index})
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '版本回放失败');
      if (currentRequest !== replayRequest) return;
      renderReplay(result);
      $('replay-status').textContent = `已回放版本 #${a.run} 和 #${b.run}。`;
    } catch (error) {
      if (currentRequest === replayRequest) $('replay-status').textContent = error.message;
    } finally { if (currentRequest === replayRequest) $('replay-load').disabled = false; }
  });

  $('compare-probe-run').addEventListener('click', () => {
    const value = $('compare-probe-text').value.trim();
    if (!value) { $('replay-status').textContent = '先写一条你想检验的文本。'; return; }
    if (!window.runGraphInput) { $('replay-status').textContent = '上方结构图尚未准备好，请刷新后再试。'; return; }
    lastReplay = null;
    $('replay-evidence').hidden = true;
    window.runGraphInput(value);
    $('interactive-lab').scrollIntoView({behavior:'smooth',block:'start'});
    $('replay-status').textContent = '已送到上方模型。待运行完成后回到这里，点击 A/B 权重回放。';
  });

  function percent(value) { return `${(value * 100).toFixed(1)}%` }
  function signed(value, isPercent) {
    const number = isPercent ? value * 100 : value;
    return `${number > 0 ? '+' : ''}${number.toFixed(isPercent ? 1 : 4)}${isPercent ? ' 个百分点' : ''}`;
  }

  function lineChart(data) {
    if (!Array.isArray(data.a.history) || !Array.isArray(data.b.history) ||
        !data.a.history.length || !data.b.history.length) return null;
    const width = 560, height = 180, left = 42, right = 16, top = 15, bottom = 28;
    const count = Math.max(data.a.history.length, data.b.history.length);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '两次训练逐轮验证 Macro-F1 曲线；紫色为版本 A，青色为版本 B');
    for (const tick of [0, 0.5, 1]) {
      const y = top + (1 - tick) * (height - top - bottom);
      const grid = document.createElementNS(ns, 'line');
      for (const [key,value] of Object.entries({x1:left,y1:y,x2:width-right,y2:y,stroke:'#e2e9f2'})) grid.setAttribute(key,String(value));
      svg.appendChild(grid);
      const label = document.createElementNS(ns, 'text');
      label.setAttribute('x','4'); label.setAttribute('y',String(y + 4));
      label.setAttribute('fill','#8796aa'); label.setAttribute('font-size','11');
      label.textContent = `${tick * 100}%`; svg.appendChild(label);
    }
    for (const [run, color] of [[data.a,'#7c61cf'],[data.b,'#38a5b1']]) {
      const points = run.history.map((row,index) => {
        const x = left + index * (width - left - right) / Math.max(1, count - 1);
        const y = top + (1 - Number(row.macro_f1)) * (height - top - bottom);
        return `${x},${y}`;
      }).join(' ');
      const polyline = document.createElementNS(ns, 'polyline');
      polyline.setAttribute('points', points); polyline.setAttribute('fill','none');
      polyline.setAttribute('stroke',color); polyline.setAttribute('stroke-width','3');
      svg.appendChild(polyline);
    }
    return svg;
  }

  function renderComparison(data) {
    const target = $('compare-evidence');
    target.replaceChildren();
    const changed = data.changed_parameters.map(name => parameterNames[name]).join('、');
    target.appendChild(element('p', data.controlled ? 'comparison-good' : 'comparison-warning',
      `实际参数差异：${data.changed_parameters.length} 项${changed ? `（${changed}）` : ''}。先核对这是否符合你锁定的假设；指标变化尚不能直接当作因果结论。`));
    const table = element('table','comparison-table');
    const header = element('tr');
    for (const label of ['指标','版本 A','版本 B','B − A']) header.appendChild(element('th','',label));
    table.appendChild(header);
    for (const [name,label] of Object.entries(metricNames)) {
      const row = element('tr');
      const isPercent = name !== 'train_loss';
      row.appendChild(element('th','',label));
      row.appendChild(element('td','',isPercent ? percent(data.a.final[name]) : data.a.final[name].toFixed(4)));
      row.appendChild(element('td','',isPercent ? percent(data.b.final[name]) : data.b.final[name].toFixed(4)));
      row.appendChild(element('td','',signed(data.delta_b_minus_a[name],isPercent)));
      table.appendChild(row);
    }
    const wrap = element('div','comparison-table-wrap'); wrap.appendChild(table); target.appendChild(wrap);
    const gapA = data.a.final.train_accuracy - data.a.final.valid_accuracy;
    const gapB = data.b.final.train_accuracy - data.b.final.valid_accuracy;
    target.appendChild(element('p','comparison-diagnostic',
      `训练−验证准确率差距：A ${(gapA*100).toFixed(1)}、B ${(gapB*100).toFixed(1)} 个百分点。它提示你检查泛化变化，但一次差距不能单独证明过拟合。`));
    if (Array.isArray(data.a.class_diagnostics) && Array.isArray(data.b.class_diagnostics)) {
      target.appendChild(element('h4','comparison-subtitle','各类别验证 F1：平均值背后发生了什么？'));
      const classes = element('table','comparison-table');
      const classHead = element('tr');
      for (const label of ['类别','样本数 A / B','F1 · A','F1 · B','B − A']) classHead.appendChild(element('th','',label));
      classes.appendChild(classHead);
      ['正向','中性','负向'].forEach((label,index) => {
        const a = data.a.class_diagnostics[index], b = data.b.class_diagnostics[index];
        const row = element('tr');
        for (const value of [label,`${a.support} / ${b.support}`,percent(a.f1),percent(b.f1),signed(b.f1-a.f1,true)]) row.appendChild(element('td','',value));
        classes.appendChild(row);
      });
      const classWrap = element('div','comparison-table-wrap'); classWrap.appendChild(classes); target.appendChild(classWrap);
      target.appendChild(element('p','comparison-diagnostic','Macro-F1 是各类 F1 的平均值。找出变化最大的类别，再到训练记录里的混淆矩阵核对错误方向。'));
    } else {
      target.appendChild(element('p','comparison-diagnostic','旧训练版本没有保存混淆矩阵，暂不能计算各类别 F1；可以重新训练一版补齐证据。'));
    }
    if (data.repeats) {
      const repeats = data.repeats;
      target.appendChild(element('h4','comparison-subtitle','相同设置在不同初始化种子下稳定吗？'));
      const repeatTable = element('table','comparison-table');
      const repeatHead = element('tr');
      for (const label of ['参数设置','不同种子数','验证 Macro-F1 均值','最低–最高']) repeatHead.appendChild(element('th','',label));
      repeatTable.appendChild(repeatHead);
      for (const [label,group] of [['A',repeats.a],['B',repeats.b]]) {
        const row = element('tr');
        for (const value of [label,String(group.count),percent(group.mean_macro_f1),
          `${percent(group.min_macro_f1)}–${percent(group.max_macro_f1)}`]) row.appendChild(element('td','',value));
        repeatTable.appendChild(row);
      }
      const repeatWrap = element('div','comparison-table-wrap'); repeatWrap.appendChild(repeatTable); target.appendChild(repeatWrap);
      const repeatNote = repeats.same_setting
        ? 'A/B 的轮数、Batch size 和学习率相同。这是在检查起始权重造成的波动，不能把某个种子称为“更好的参数”。'
        : repeats.paired_seeds.length >= 2
          ? `已有 ${repeats.paired_seeds.length} 对相同种子的比较；B−A 的配对 Macro-F1 变化：${repeats.paired_seeds.map((seed,index)=>`${seed}: ${signed(repeats.paired_deltas_b_minus_a[index],true)}`).join('；')}。平均变化 ${signed(repeats.mean_paired_delta,true)}。检查各对的方向是否一致。`
          : `目前只有 ${repeats.paired_seeds.length} 对相同初始化种子的比较。若要检验参数效果，可在 A/B 两种设置下分别用 2026、2027、2028 重复训练。`;
      target.appendChild(element('p','comparison-diagnostic',repeatNote));
    }
    const chart = lineChart(data);
    if (chart) {
      const figure = element('figure','comparison-chart');
      figure.appendChild(chart);
      figure.appendChild(element('figcaption','',`逐轮验证 Macro-F1：紫色 A（#${data.a.run}），青色 B（#${data.b.run}）。`));
      target.appendChild(figure);
    } else {
      target.appendChild(element('p','experiment-status','至少一个旧版本只保存了末轮指标；完整逐轮曲线需使用新训练版本。'));
    }
    target.appendChild(element('p','experiment-status',data.scope));
    $('compare-exercise').hidden = false;
    for (const id of ['compare-observation','compare-alternative','compare-next-test']) $(id).value = '';
    $('compare-feedback').textContent = '';
  }

  $('compare-load').addEventListener('click', async () => {
    const runA = Number($('compare-run-a').value), runB = Number($('compare-run-b').value);
    if (runA === runB) { $('compare-status').textContent = '请选择两个不同的版本。'; return }
    const plan = {hypothesis:$('compare-hypothesis').value.trim(),prediction:$('compare-prediction').value.trim(),
      falsifier:$('compare-falsifier').value.trim()};
    if (Object.values(plan).some(value => value.length < 8)) {
      $('compare-status').textContent = '先写下可检验的假设、预期证据和会推翻假设的结果；每项至少 8 个字。';
      $('compare-hypothesis').focus();
      return;
    }
    const currentRequest = ++requestNumber;
    coachRequest += 1;
    const button = $('compare-load'); button.disabled = true;
    $('compare-status').textContent = '已记录你的预测，正在读取当前账号的两次真实训练记录…';
    try {
      const response = await fetch('/api/experiment/training/compare', {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({run_a:runA,run_b:runB})
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '对照读取失败');
      if (currentRequest !== requestNumber) return;
      comparison = result;
      lockedPlan = plan;
      lastReplay = null;
      for (const id of ['compare-hypothesis','compare-prediction','compare-falsifier']) $(id).readOnly = true;
      $('compare-reset-plan').hidden = false;
      renderComparison(result);
      updateReplayState();
      $('compare-status').textContent = `已锁定预测并比较版本 #${runA} 与 #${runB}。请找一处支持证据和一处可能反驳它的证据。`;
    } catch (error) {
      if (currentRequest === requestNumber) $('compare-status').textContent = error.message;
    } finally {button.disabled = experiments.length < 2}
  });

  $('compare-reset-plan').addEventListener('click', () => {
    requestNumber += 1;
    coachRequest += 1;
    comparison = null;
    lockedPlan = null;
    lastReplay = null;
    $('compare-evidence').replaceChildren();
    $('compare-exercise').hidden = true;
    $('compare-check').disabled = false;
    $('replay-evidence').hidden = true;
    $('compare-reset-plan').hidden = true;
    for (const id of ['compare-hypothesis','compare-prediction','compare-falsifier']) $(id).readOnly = false;
    updateReplayState();
    $('compare-status').textContent = '预测已解锁。调整假设后，再读取一次对照。';
  });

  $('compare-check').addEventListener('click', async () => {
    if (!comparison || !lockedPlan) return;
    const reflection = {observation:$('compare-observation').value.trim(),
      alternative:$('compare-alternative').value.trim(),next_test:$('compare-next-test').value.trim()};
    const feedback = $('compare-feedback');
    if (Object.values(reflection).some(value => value.length < 8)) {
      feedback.textContent = '先写完你的结果解释、替代解释和下一次实验。NLP WhyLab会针对你的具体说法追问。';
      return;
    }
    const request = ++coachRequest;
    const button = $('compare-check'); button.disabled = true;
    feedback.textContent = 'NLP WhyLab Agent 正在核对两版真实记录，并寻找你解释中最需要验证的一点…';
    try {
      const payload = {run_a:comparison.a.run,run_b:comparison.b.run,plan:lockedPlan,reflection};
      if (lastReplay && lastReplay.a.run === comparison.a.run && lastReplay.b.run === comparison.b.run) {
        payload.probe_text = lastReplay.text;
        payload.query_index = lastReplay.query_index;
        payload.head_index = lastReplay.head_index;
      }
      const response = await fetch('/api/experiment/training/coach', {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'NLP WhyLab暂时无法分析这组实验');
      if (request !== coachRequest) return;
      feedback.textContent = `NLP WhyLab Agent 的追问：${result.feedback}${result.probe_status === '已核对单句回放' ? '\n已结合这次单句 A/B 回放。' : ''}`;
    } catch (error) {
      if (request !== coachRequest) return;
      const gapA = comparison.a.final.train_accuracy - comparison.a.final.valid_accuracy;
      const gapB = comparison.b.final.train_accuracy - comparison.b.final.valid_accuracy;
      feedback.textContent = `${error.message}\n仍可继续检查：两版训练−验证准确率差距分别为 ${(gapA*100).toFixed(1)} 和 ${(gapB*100).toFixed(1)} 个百分点；你的下一次实验能排除哪一种替代解释？`;
    } finally { if (request === coachRequest) button.disabled = false; }
  });
})();
