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

  function updateCard(course, state) {
    const card = document.querySelector(`[data-course="${course.id}"]`);
    const status = document.getElementById(`${course.id}-course-status`);
    const next = document.getElementById(`${course.id}-course-next`);
    if (!card || !status || !next) return;
    if (!state || !Number.isInteger(state.stage)) {
      status.textContent = '进度暂不可用';
      next.textContent = '进入本节后可查看已保存的实验记录。';
      return;
    }
    const stage = Math.max(0, Math.min(state.stage, course.final));
    status.className = stage > 0 ? 'course-status has-progress' : 'course-status';
    card.href = `${course.url}#/${stage === 0 ? 'guide' : stage === course.final ? 'report' : 'inlab'}`;
    if (stage === course.final) {
      status.textContent = '流程已完成 · 待复盘';
      next.textContent = state.next_test ? `下一次想检验：${state.next_test.question}` : '回看实验报告，检查预测、证据与结论边界。';
      return;
    }
    status.textContent = stage === 0 ? '可开始' : `进行中 · 第 ${stage + 1} / ${course.final} 步`;
    const errors = (state.recent_errors || []).filter(item => item.stage === stage);
    const lastError = errors.at(-1);
    const current = stage === 0 ? '' : `下一步：${course.steps[stage]}。`;
    const uncertain = state.prediction === '不确定' && stage > 0 && stage <= Math.ceil(course.final / 2)
      ? '预测时记录了“不确定”；运行后请用证据修正判断。' : '';
    const blocked = lastError ? `当前卡点：${lastError.message} 可在本节请助教针对这条提示追问。` : '';
    next.textContent = [state.storage_warning || '', current, uncertain, blocked].filter(Boolean).join(' ');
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
    summary.textContent = `已读取 ${known.length} / ${visible.length} 节进度：${complete.length} 节流程完成，${active.length} 节正在进行。${unavailable ? `另有 ${unavailable} 节暂时无法读取。` : ''}`;
    if (complete.length === known.length) {
      next.textContent = unavailable ? '已读取的课程都完成了，其余进度暂不可用，请稍后刷新。' : '可回看各节报告与自己提出的下一次实验方案。';
      const last = complete.at(-1).course;
      link.href = document.querySelector(`[data-course="${last.id}"]`).href;
      link.textContent = '回看实验报告 →';
    } else {
      const {course, state} = active[0] || known.find(item => item.state.stage === 0) || known[0];
      const card = document.querySelector(`[data-course="${course.id}"]`);
      const title = card.querySelector?.('h2')?.textContent || course.title;
      link.href = card.href;
      if (active.length > 1) {
        next.textContent = `有 ${active.length} 节正在进行，可从目录选择一节继续。`;
        link.textContent = `继续 ${title} →`;
      } else {
        const action = state.stage > 0 ? course.steps[state.stage] : '先读清研究问题与唯一变量，再记录运行前预测';
        next.textContent = `${title}　${action || '进入本节查看当前任务'}。`;
        link.textContent = state.stage > 0 ? '继续当前任务 →' : '开始第一步 →';
      }
    }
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
    status.className = 'course-status has-progress';
    if (state.stage === 1) {
      status.textContent = '预测已保存 · 等待真实运行';
      next.textContent = state.recent_errors?.at(-1)?.message || '进入本节运行；若环境尚未准备好，预测会保留。';
      return;
    }
    status.textContent = state.stage >= 8 ? '流程已完成 · 待复盘' : `已开始 · 第 ${state.stage + 1} / 8 步`;
    next.textContent = state.stage >= 8 ? '回看两组候选概率及自己的解释。' : `继续：${state.stage_name}。`;
  }).catch(() => {});
})();
