(() => {
  const appliedSteps = ['写下运行前预测','运行固定条件的基线','只改变本节变量运行对照',
    '从两次轨迹中核对证据','解释结果与原因','写下换句前的预测','运行同条件的换句对照','保存实验结论与局限'];
  const appliedCourses = [
    ['hmm', 'HMM / Viterbi'],
    ['text-classifier', 'TF-IDF / 朴素贝叶斯'],
    ['decoder', '因果 Decoder / Top-k'],
    ['pcfg', 'PCFG / CKY'],
  ].map(([id, title]) => ({id, title, url:`/applied-experiment.html?model=${id}`, final:appliedSteps.length, steps:appliedSteps}));
  const courses = [
    {id:'ngram', title:'N-gram / Add-One', url:'/experiment.html', final:8,
      steps:['写下未见组合的预测','运行无平滑基线','只切换 Add-One 运行对照','引用未见与已见组合的计数和概率','解释概率变化与结论边界','换句前重新预测','运行新句两组对照','引用新句证据，写实验记录']},
    {id:'bpe', title:'BPE', url:'/bpe-experiment.html', final:8,
      steps:['预测多学规则对本句的影响','运行两条规则的基线','只改变规则上限运行对照','引用命中与跳过的规则证据','解释长度变化和局限','换句前重新预测','运行新句对照','引用新句规则，写实验记录']},
    {id:'word2vec', title:'Word2Vec', url:'/word2vec-experiment.html', final:9,
      steps:['预测窗口扩大后的样本变化','运行窗口 ±1 的基线','核对中心词、ID 与上下文','只扩大窗口运行 ±2 对照','引用局部新增词和全语料样本数','解释 CBOW 与 Skip-gram 样本单位','预测窗口 ±3 的结果','运行窗口 ±3 复验','写实验记录，设计下一次验证']},
    {id:'recurrent', title:'RNN / LSTM / GRU', url:'/recurrent-experiment.html', final:10,
      steps:['预测改首字后的状态变化','运行 RNN 同权重句对','引用首变位置与末位置距离','运行 LSTM 与 GRU 同权重句对','引用细胞状态与门值','解释递推现象和比较边界','预测改第 4 个字的结果','用原权重复验新句对','核对迁移对照的位置与数值','写实验记录，设计下一次验证']},
    {id:'transformer', title:'Transformer Padding Mask', url:'/transformer-experiment.html', final:9,
      steps:['预测关闭 padding mask 的影响','运行同权重同句对照','核对 PAD 列权重与预测类别','补全核心 Mask 条件','解释现象与结论边界','换句前重新预测','原权重复验第二句','核对第二句的真实数值','写实验记录，设计下一次验证']},
    ...appliedCourses,
  ];

  function nextAction(course, state) {
    if (course.id === 'transformer' && state.stage === 8) {
      if (!state.boundary_prediction) return '先预测输入中没有 PAD 时的结果';
      if (!state.boundary) return '运行没有 PAD 的负对照';
      if (!state.boundary_evidence) return '核对无 PAD 时的注意力与类别概率';
    }
    return course.steps[state.stage];
  }

  function latest(items) {
    return items.reduce((current, item) =>
      (item.state.updated_at || 0) > (current.state.updated_at || 0) ? item : current);
  }

  function updateCard(course, state) {
    const card = document.querySelector(`[data-course="${course.id}"]`);
    const status = document.getElementById(`${course.id}-course-status`);
    const next = document.getElementById(`${course.id}-course-next`);
    if (!card || !status || !next) return;
    if (!state || !Number.isInteger(state.stage)) {
      status.className = 'course-status needs-attention';
      status.textContent = '进度暂不可用';
      next.textContent = '进入本节后可查看已保存的实验记录。';
      return;
    }
    const stage = Math.max(0, Math.min(state.stage, course.final));
    status.className = stage > 0 ? 'course-status has-progress' : 'course-status';
    card.href = `${course.url}#/${stage === 0 ? 'guide' : stage === course.final ? 'report' : 'inlab'}`;
    if (stage === course.final) {
      status.className = 'course-status is-complete';
      status.textContent = '已完成 · 查看报告';
      const followup = state.next_test?.question ? `下次检验：${state.next_test.question}` : '';
      next.textContent = [state.storage_warning, followup].filter(Boolean).join('\n');
      if (state.storage_warning) next.className = 'course-next needs-attention';
      return;
    }
    status.textContent = stage === 0 ? '可开始' : `进行中 · 第 ${stage + 1} / ${course.final} 步`;
    const errors = (state.recent_errors || []).filter(item => item.stage === stage);
    const lastError = errors.at(-1);
    const current = stage === 0 ? '' : `下一步：${nextAction(course, state)}。`;
    const uncertain = state.prediction === '不确定' && stage > 0 && stage <= Math.ceil(course.final / 2)
      ? '预测时选了“不确定”，可用本次读数修正判断。' : '';
    const blocked = lastError ? `上次核对：${lastError.message}` : '';
    next.textContent = [current, uncertain, blocked, state.storage_warning].filter(Boolean).join('\n');
    if (lastError || state.storage_warning) next.className = 'course-next needs-attention';
  }

  // Task pages link to the existing labs and have no separate completion count.
  async function showTaskPages() {
    const section = document.getElementById('course-task-pages');
    const response = await fetch('/api/experiment-pages');
    if (!response.ok) return;
    const {pages} = await response.json();
    if (!Array.isArray(pages)) return;
    const list = document.getElementById('course-task-links');
    const items = pages.slice(0, 4).map(page => {
      const item = document.createElement('li');
      const scope = document.createElement('span');
      scope.textContent = page.scope === 'class' ? '班级' : '个人';
      const link = document.createElement('a');
      link.href = '/experiment-pages.html?id=' + encodeURIComponent(page.id);
      link.textContent = page.title;
      item.append(scope, link);
      return item;
    });
    list.replaceChildren(...items);
    section.hidden = pages.length === 0;
    document.getElementById('course-task-all').hidden = pages.length <= items.length;
  }
  showTaskPages().catch(() => {});
  window.addEventListener('pageshow', event => {
    if (event.persisted) showTaskPages().catch(() => {});
  });

  const lessonStates = Promise.allSettled(courses.map(async course => {
    const response = await fetch(`/api/lesson/${course.id}`);
    if (!response.ok) throw new Error(`读取 ${course.id} 进度失败`);
    return response.json();
  }));

  Promise.all([lessonStates, window.WHYLAB_COURSE_CATALOG?.ready]).then(([results, hiddenIds]) => {
    const hidden = new Set(hiddenIds);
    const visible = [];
    courses.forEach((course, index) => {
      const result = results[index];
      const state = result.status === 'fulfilled' ? result.value : null;
      updateCard(course, state);
      if (!hidden.has(course.id)) visible.push({course, state});
    });
    document.getElementById('course-total').textContent = String(visible.length);
    document.getElementById('course-preview-note').hidden = hidden.has('bert');
    const summary = document.getElementById('learning-route-summary');
    const next = document.getElementById('learning-route-next');
    const link = document.getElementById('learning-route-link');
    if (!visible.length) {
      summary.textContent = '当前目录没有正式实验。可在“编辑课程目录”中查看已移除的课程。';
      link.hidden = true;
      return;
    }
    const known = visible.filter(({state}) => Number.isInteger(state?.stage));
    if (!known.length) {
      summary.textContent = '暂时无法读取实验进度，请检查登录状态或稍后刷新。';
      link.hidden = true;
      return;
    }
    const complete = known.filter(({course, state}) => state.stage === course.final);
    const active = known.filter(({course, state}) => state.stage > 0 && state.stage < course.final);
    const unavailable = visible.length - known.length;
    summary.textContent = `已读取 ${known.length} / ${visible.length} 节进度：${complete.length} 节流程完成，${active.length} 节正在进行，${known.length - complete.length - active.length} 节未开始。${unavailable ? `另有 ${unavailable} 节暂时无法读取。` : ''}`;
    summary.className = 'course-progress-description';
    document.getElementById('course-complete').textContent = String(complete.length);
    document.getElementById('course-active').textContent = String(active.length);
    document.getElementById('course-new').textContent = String(known.length - complete.length - active.length);
    document.getElementById('course-counts').hidden = false;
    document.getElementById('course-counts-note').textContent = unavailable ? `另有 ${unavailable} 节进度暂时无法读取。` : '';
    const finished = complete.length === known.length;
    // For untimed archive records keep the original course ordering as fallback.
    let selection;
    if (finished) selection = latest([...complete].reverse());
    else if (active.length) selection = latest(active);
    else selection = known.find(item => item.state.stage === 0);
    if (!selection) return;
    const {course, state} = selection;
    const card = document.querySelector(`[data-course="${course.id}"]`);
    const title = card.querySelector?.('h2')?.textContent || course.title;
    document.getElementById('learning-route-course').textContent = title;
    next.textContent = finished ? '回看预测、对照结果和复验计划。' : nextAction(course, state) + '。';
    link.textContent = finished ? '回看实验报告 →' : state.stage > 0 ? '继续当前任务 →' : '开始第一步 →';
    link.href = card.href;
    link.hidden = false;
  });

  fetch('/api/lesson/bert').then(async response => {
    if (!response.ok) return null;
    return response.json();
  }).then(state => {
    if (!state || !Number.isInteger(state.stage)) return;
    const status = document.getElementById('bert-preview-status');
    const next = document.getElementById('bert-preview-next');
    const card = document.querySelector('[data-preview-course="bert"]');
    if (!card || !status || !next) return;
    card.href = '/bert-experiment.html#/' + (state.stage === 0 ? 'guide' : state.stage >= 8 ? 'report' : 'inlab');
    if (state.stage === 0) return;
    status.className = state.stage >= 8 ? 'course-status is-complete' : 'course-status has-progress';
    if (state.stage === 1) {
      status.textContent = '预测已保存 · 待运行';
      const error = state.recent_errors?.at(-1)?.message;
      next.textContent = error || '进入本节即可运行右侧上下文对照。';
      if (error) next.className = 'course-next needs-attention';
      return;
    }
    status.textContent = state.stage >= 8 ? '已完成 · 查看报告' : `已开始 · 第 ${state.stage + 1} / 8 步`;
    next.textContent = state.stage >= 8 ? '回看两组候选概率及自己的解释。' : `继续：${state.stage_name}。`;
  }).catch(() => {});
})();
