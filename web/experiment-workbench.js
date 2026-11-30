(() => {
  const cards = ['guide','preview','inlab','acceptance','report'];
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const perplexity = trace => trace?.perplexity == null ? '∞（存在零概率位置）' : Number(trace.perplexity).toFixed(4);
  const runCard = (label, trace) => `<article><small>${esc(label)}</small><b>${trace.zero_probability_steps} 个零概率位置</b><span>本句困惑度：${perplexity(trace)}</span></article>`;
  function reportLines(state) {
    const rows = [];
    function add(label, value) {
      if (value != null && value !== '') rows.push(`<b>${label}：</b>${esc(value)}`);
    }
    function addObservation(label, item, index) {
      if (Array.isArray(item?.context)) {
        add(label, `索引 ${index}，${item.context.join('')} → ${item.token}，计数 ${item.count} / ${item.context_count}，概率 ${item.before} → ${item.after}。`);
      }
    }
    add('记录说明', state.storage_warning);
    add('研究问题', '未见组合为何得到零概率，Add-One 改变了什么？');
    add('运行前预测', state.prediction);
    add('实验条件', '固定语料、输入和 Bigram 阶数，只切换 Add-One。');
    addObservation('未见组合', state.evidence?.unseen, state.evidence?.unseen_index);
    addObservation('已见组合', state.evidence?.seen, state.evidence?.seen_index);
    add('我的解释', [state.explanation?.unseen, state.explanation?.seen].filter(Boolean).join(' '));
    add('结论边界', state.explanation?.limit);
    const transfer = state.transfer;
    add('迁移文本', transfer?.text);
    add('迁移预测', transfer?.prediction);
    if (transfer?.before && transfer.after) {
      add('迁移运行', `零概率位置 ${transfer.before.zero_probability_steps} → ${transfer.after.zero_probability_steps}，困惑度 ${perplexity(transfer.before)} → ${perplexity(transfer.after)}。`);
    }
    addObservation('迁移位置证据', state.transfer_observation, state.transfer_observation?.index);
    add('我的实验记录', state.reflection);
    add('下一次问题', state.next_test?.question);
    add('唯一改动', state.next_test?.change);
    add('固定条件', state.next_test?.controls);
    add('观察或评价量', state.next_test?.measure);
    return rows.join('\n');
  }
  window.NLPNgramReport = reportLines;
  let lesson = null;
  function showCard() {
    const raw = location.hash.replace(/^#\/?/, '');
    const active = cards.includes(raw) ? raw : 'guide';
    document.querySelectorAll('[data-card]').forEach(button => {
      button.classList.toggle('active', button.dataset.card === active);
      button.setAttribute('aria-current', button.dataset.card === active ? 'page' : 'false');
    });
    document.querySelectorAll('[data-panel]').forEach(panel => {panel.hidden = panel.dataset.panel !== active;});
    if (window.matchMedia('(max-width: 760px)').matches) {
      document.querySelector(`[data-card="${active}"]`)?.scrollIntoView({block:'nearest',inline:'center'});
    }
    window.scrollTo({top:0,behavior:'auto'});
  }
  function renderProgress(state) {
    $('experiment-progress-pill').textContent = state.stage === 8 ? '已完成 · 可回看报告' : state.stage > 0 ? `进行中 · 动手实践第 ${state.stage + 1} / 8 步` : '尚未开始 · 从实验指导进入';
    const observed = state.evidence?.unseen || state.baseline_observation;
    const textSample = state.transfer?.text && state.stage >= 6 ? state.transfer.text : state.text;
    const flow = [
      ['输入', textSample ? `${textSample.slice(0, 10)}${textSample.length > 10 ? '…' : ''}` : '等待运行文本'],
      ['计数', observed ? `${observed.context.join('')} → ${observed.token} · ${observed.count}/${observed.context_count}` : state.baseline ? '基线已运行，待定位位置' : '等待逐位置计数'],
      ['概率', state.evidence ? `${state.evidence.unseen.before} → ${state.evidence.unseen.after}` : state.comparison ? '两组概率已就绪' : '等待有无平滑对照'],
      ['解释', state.stage === 8 ? '结论与复验已记录' : state.explanation ? '解释已写，继续复验' : '待用证据说明原因'],
    ];
    const currentFlow = state.stage < 2 ? 0 : state.stage === 2 ? 1 : state.stage === 3 ? 2 : 3;
    $('experiment-dataflow').innerHTML = flow.map(([name, value], index) => `<div class="experiment-flow-node ${state.stage === 8 || index < currentFlow ? 'is-done' : index === currentFlow ? 'is-current' : ''}" ${index === currentFlow && state.stage < 8 ? 'aria-current="step"' : ''}><small>0${index + 1} · ${name}</small><strong>${esc(value)}</strong></div>`).join('');
    const nextTitles = ['保存运行前预测','运行无平滑基线','找出基线中的零频位置并运行 Add-One','核对未见与已见组合的计数、概率','解释结果及局限','写下换句预测','运行第二条文本的对照','完成实验记录'];
    $('experiment-next-action').innerHTML = state.stage < 8
      ? `<div><b>当前待完成：动手实践第 ${state.stage + 1} 步</b><span>${nextTitles[state.stage]}。下面的流程清单只显示进度，操作请到“动手实践”完成。</span></div><button type="button" class="experiment-primary" data-open-card="inlab">继续第 ${state.stage + 1} 步 →</button>`
      : '<div><b>本节流程已完成</b><span>请用下方数值回看自己的解释；完整记录可在“实验报告”下载。</span></div><button type="button" class="experiment-secondary" data-open-card="report">查看实验报告 →</button>';
    const checks = [
      [state.prediction,'运行前留下可检验的预测'],
      [state.baseline?.trace,'完成未平滑基线'],
      [state.comparison?.trace,'只切换平滑，得到第二次运行'],
      [state.evidence?.unseen && state.evidence?.seen,'核对未见与已见组合的计数、概率'],
      [state.explanation?.limit,'写下解释及其局限'],
      [state.transfer?.prediction && state.transfer?.after,'换句预测并运行复验'],
      [state.reflection,'完成并保存实验报告'],
    ];
    $('experiment-acceptance').innerHTML = checks.map(([saved, label]) => `<div class="experiment-check ${saved ? 'done' : ''}"><b>${saved ? '✓' : '○'}</b><span>${esc(label)}</span></div>`).join('');
    const evidence = [];
    if (state.baseline?.trace) evidence.push(runCard('原句 · 无平滑', state.baseline.trace));
    if (state.comparison?.trace) evidence.push(runCard('原句 · Add-One', state.comparison.trace));
    if (state.evidence?.unseen && state.evidence?.seen) {
      const pair = (name, item) => `<article><small>${name}</small><b>${esc(item.context.join(''))} → ${esc(item.token)}</b><span>组合计数 ${item.count}；上下文计数 ${item.context_count}<br>概率 ${item.before} → ${item.after}</span></article>`;
      evidence.push(pair('我选的未见组合', state.evidence.unseen), pair('我选的已见组合', state.evidence.seen));
    }
    if (state.transfer?.before && state.transfer?.after) {
      evidence.push(runCard('新句 · 无平滑', state.transfer.before), runCard('新句 · Add-One', state.transfer.after));
    }
    if (state.transfer_observation) {
      const o = state.transfer_observation;
      evidence.push(`<article><small>我引用的新句位置 · 索引 ${o.index}</small><b>${esc(o.context.join(''))} → ${esc(o.token)}</b><span>组合计数 ${o.count}；上下文计数 ${o.context_count}<br>概率 ${o.before} → ${o.after}</span></article>`);
    }
    const emptyEvidence = state.stage === 8 ? '这份归档未保留逐次运行证据。' : '运行前先写预测，再到“动手实践”获取第一组数据。';
    $('experiment-evidence').innerHTML = evidence.length ? evidence.join('') : `<p>${emptyEvidence}</p>`;
    const report = $('experiment-report');
    if (state.stage < 8) {
      report.innerHTML = `<div class="experiment-callout">当前完成到动手实践第 ${state.stage + 1} 步。完整报告会在你写完实验记录后出现；此前可在动手实践查看已保存的预测和证据。</div>`;
      return;
    }
    report.innerHTML = `<div class="experiment-report-record">${reportLines(state)}</div><button type="button" class="experiment-secondary" id="experiment-download">下载完整记录 JSON</button>`;
    $('experiment-download').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state,null,2)], {type:'application/json'});
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'ngram-experiment-report.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  document.querySelectorAll('[data-card]').forEach(button => button.addEventListener('click', () => {location.hash = `#/${button.dataset.card}`;}));
  document.querySelectorAll('[data-open-card]').forEach(button => button.addEventListener('click', () => {location.hash = `#/${button.dataset.openCard}`;}));
  $('experiment-next-action').addEventListener('click', event => {
    const button = event.target.closest('[data-open-card]');
    if (button) location.hash = `#/${button.dataset.openCard}`;
  });
  const preparation = $('prep-check');
  $('prep-check-button').addEventListener('click', () => {
    const questions = [...preparation.querySelectorAll('fieldset')];
    const selections = questions.map(question => question.querySelector('input:checked'));
    const feedback = $('prep-check-feedback');
    if (selections.some(value => !value)) {
      feedback.textContent = '还有题目没选。请先回答三个问题，再看反馈。';
      return;
    }
    const wrong = questions.flatMap((question, index) => {
      const correct = selections[index].value === question.dataset.correct;
      question.classList.toggle('needs-review', !correct);
      return correct ? [] : [index + 1];
    });
    const reminders = ['本节按单个汉字切分。','条件概率的分母是上下文计数。','唯一变量是 Add-One 开关。'];
    feedback.textContent = wrong.length
      ? `第 ${wrong.join('、')} 题需要回看：${wrong.map(index => reminders[index - 1]).join(' ')}`
      : '准备好了。接下来先写预测，运行前不要查看答案；实验进度从预测开始保存。';
  });
  document.addEventListener('ngram-lesson-state', event => {lesson = event.detail; renderProgress(lesson);});
  window.addEventListener('hashchange', showCard);
  showCard();
})();
