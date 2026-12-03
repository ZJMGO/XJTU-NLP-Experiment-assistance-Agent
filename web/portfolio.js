(() => {
  const links = {ngram:'/experiment.html', bpe:'/bpe-experiment.html',
    word2vec:'/word2vec-experiment.html', recurrent:'/recurrent-experiment.html',
    transformer:'/transformer-experiment.html', bert:'/bert-experiment.html',
    ...Object.fromEntries(['hmm', 'text-classifier', 'decoder', 'pcfg']
      .map(id => [id, `/applied-experiment.html?model=${id}`]))};
  const groups = [
    {key: 'in-progress', title: '进行中'},
    {key: 'complete', title: '已完成'},
    {key: 'not-started', title: '未开始'},
    {key: 'unavailable', title: '暂不可读'}
  ];
  const explanationLabels = {
    unseen: '未见组合解释', seen: '已见组合解释', observation: '观察结果', reason: '原因',
    sample_change: '样本变化', training_unit: '训练目标单位', mechanism: '机制解释',
    attention: '注意力变化解释', prediction: '分类变化解释', limit: '结论边界'
  };
  let portfolio = null;
  const $ = id => document.getElementById(id);
  const element = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = String(value);
    return node;
  };
  function addField(list, title, value) {
    if (value == null || value === '') return;
    list.append(element('dt', '', title), element('dd', '', value));
  }
  function groupOf(item) {
    if (!item.available) return 'unavailable';
    if (item.flow_complete) return 'complete';
    return item.stage > 0 ? 'in-progress' : 'not-started';
  }

  function addFields(section, rows) {
    const list = element('dl');
    for (const [label, value] of rows) addField(list, label, value);
    if (list.childElementCount) section.append(list);
    return list.childElementCount > 0;
  }

  function showEvidence(card, item) {
    const student = item.student || {};
    const readings = item.verified || [];
    const grid = element('div', 'portfolio-grid');
    const predictions = element('section', 'portfolio-section');
    predictions.append(element('h4', '', '我的预测'));
    const hasPredictions = addFields(predictions, [
      ['运行前', student.prediction], ['换句或换条件前', student.transfer_prediction],
      ['无 PAD 负对照', student.boundary_prediction]
    ]);
    if (!hasPredictions) predictions.append(element('p', 'portfolio-empty', '没有已保存的预测。'));

    const verified = element('section', 'portfolio-section verified');
    verified.append(element('h4', '', '程序核对的读数'));
    const measurements = element('dl');
    for (const row of readings) {
      const value = String(row.value ?? '未记录');
      // Applied experiments append the source run IDs after the measured value.
      const source = value.match(/（运行 [^）]+）$/);
      const result = element('dd', '', source ? value.slice(0, source.index) : value);
      if (source) result.append(element('small', 'portfolio-run-source', source[0]));
      measurements.append(element('dt', '', row.label), result);
    }
    verified.append(readings.length ? measurements : element('p', 'portfolio-empty', '没有已保存的运行读数。'));

    const interpretation = element('section', 'portfolio-section');
    interpretation.append(element('h4', '', '我的解释与结论'));
    const explanation = student.explanation;
    const notes = typeof explanation === 'string' ? [['证据解释', explanation]]
      : Object.entries(explanation || {}).map(([key, value]) => [explanationLabels[key] || key, value]);
    notes.push(['实验总结', student.reflection], ['结论局限', student.limitations]);
    const hasExplanation = addFields(interpretation, notes);

    const plan = element('section', 'portfolio-section');
    plan.append(element('h4', '', '我的下一次实验'));
    const next = student.next_test || {};
    const hasPlan = addFields(plan, [
      ['研究问题', next.question], ['只改变', next.change], ['保持不变', next.controls], ['观察指标', next.measure]
    ]);

    if (!item.stage && !hasPredictions && !readings.length && !hasExplanation && !hasPlan) return;
    grid.append(predictions, verified);
    if (hasExplanation) grid.append(interpretation);
    if (hasPlan) grid.append(plan);
    card.append(grid);
  }

  function addLesson(item) {
    const card = element('article', 'portfolio-card');
    const head = element('div', 'portfolio-card-head');
    const title = element('div');
    title.append(element('h3', '', item.title));
    if (item.available && !item.flow_complete && item.stage > 0) {
      title.append(element('p', '', [`第 ${item.stage + 1} / ${item.final_stage} 步`, item.stage_name].filter(Boolean).join(' · ')));
    }
    head.append(title);
    card.append(head);
    if (!item.available) {
      card.append(element('p', 'portfolio-error', item.error || '本节记录暂时无法读取，请联系课程管理员。'));
      return card;
    }
    const link = element('a', 'portfolio-lesson-link', item.flow_complete ? '查看报告' : item.stage ? '继续实验' : '进入实验');
    link.href = `${links[item.id]}#/${item.flow_complete ? 'report' : item.stage ? 'inlab' : 'guide'}`;
    link.setAttribute('aria-label', `${link.textContent} · ${item.title}`);
    head.append(link);
    if (item.storage_warning) card.append(element('p', 'portfolio-error', item.storage_warning));
    if (item.current_step_error) card.append(element('p', 'portfolio-error', `程序提示：${item.current_step_error}`));
    if (item.next_step && !item.flow_complete) {
      const nextStep = element('p', 'portfolio-next');
      nextStep.append(element('strong', '', item.stage ? '接下来' : '第一步'), document.createTextNode(item.next_step.instruction));
      card.append(nextStep);
    }
    showEvidence(card, item);
    return card;
  }

  function renderPortfolio(data) {
    const index = $('portfolio-index');
    const lessons = $('portfolio-lessons');
    index.replaceChildren();
    lessons.replaceChildren();
    const formal = data.lessons.filter(item => item.kind !== 'preview');
    const preview = data.lessons.filter(item => item.kind === 'preview');
    const allGroups = groups.map(group => ({...group, records: formal.filter(item => groupOf(item) === group.key)}));
    if (preview.length) allGroups.push({key: 'preview', title: '预览实验', records: preview});
    for (const {key, title, records} of allGroups) {
      if (!records.length && key === 'unavailable') continue;
      const entry = element(records.length ? 'a' : 'span', 'portfolio-index-entry');
      entry.append(element('strong', '', records.length), element('span', '', title));
      index.append(entry);
      if (!records.length) continue;
      const section = element('section', 'portfolio-group');
      section.id = `records-${key}`;
      entry.href = '#' + section.id;
      entry.setAttribute('aria-label', `${title}，${records.length} 节`);
      const name = element('h2', '', title);
      section.tabIndex = -1;
      name.id = section.id + '-heading';
      section.setAttribute('aria-labelledby', name.id);
      section.append(name);
      for (const record of records) {
        const card = addLesson(record);
        if (key === 'preview') {
          const status = groups.find(group => group.key === groupOf(record)).title;
          card.querySelector('.portfolio-card-head > div').prepend(element('p', 'preview-state', status));
        }
        section.append(card);
      }
      lessons.append(section);
    }
    index.hidden = !data.lessons.length;
  }

  function hasStudentText(value) {
    if (typeof value === 'string') return value.trim().length > 0;
    return value !== null && typeof value === 'object' && Object.values(value).some(hasStudentText);
  }

  function isUntouched(item) {
    return item.available && item.stage === 0 && !item.flow_complete &&
      !item.current_step_error && !item.storage_warning && !item.verified?.length &&
      !hasStudentText(item.student);
  }

  async function loadPortfolio() {
    const status = $('portfolio-status');
    const retry = $('portfolio-retry');
    retry.hidden = true;
    status.textContent = '正在读取本账号的实验档案…';
    try {
      const response = await fetch('/api/lesson/portfolio');
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        throw Error(problem.error || '实验档案暂时无法读取。');
      }
      const data = await response.json();
      renderPortfolio(data);
      portfolio = data;
      const progress = data.formal_progress;
      if (!data.lessons.length) {
        status.textContent = '当前账号暂无课程实验档案。';
      } else if (data.lessons.every(isUntouched)) {
        status.textContent = '还没有保存的实验记录。任选一节写下预测，之后可在这里对照运行结果。';
      } else {
        status.textContent = `正式实验共 ${progress.total} 节，已完成 ${progress.completed} 节。`;
      }
      $('portfolio-print').disabled = false;
      $('portfolio-download').disabled = false;
    } catch (error) {
      status.textContent = error instanceof TypeError ? '连接失败，请检查网络后重试。' : error.message;
      retry.hidden = false;
    }
  }
  $('portfolio-retry').addEventListener('click', loadPortfolio);
  loadPortfolio();
  $('portfolio-print').addEventListener('click', () => window.print());
  $('portfolio-download').addEventListener('click', () => {
    if (!portfolio) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(portfolio, null, 2)], {type:'application/json'}));
    const link = document.createElement('a');
    link.href = url; link.download = 'nlp-experiment-portfolio.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
