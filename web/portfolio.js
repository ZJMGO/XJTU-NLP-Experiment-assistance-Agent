(() => {
  const links = {ngram:'/experiment.html', bpe:'/bpe-experiment.html',
    word2vec:'/word2vec-experiment.html', recurrent:'/recurrent-experiment.html',
    transformer:'/transformer-experiment.html', bert:'/bert-experiment.html',
    ...Object.fromEntries(['hmm', 'text-classifier', 'decoder', 'pcfg']
      .map(id => [id, `/applied-experiment.html?model=${id}`]))};
  const labels = {prediction:'运行前预测', transfer_prediction:'迁移预测',
    boundary_prediction:'无 PAD 负对照预测', reflection:'我的实验记录', limitations:'结论边界'};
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
  function addLesson(item) {
    const card = element('article', 'portfolio-card');
    const head = element('div', 'portfolio-card-head');
    const title = element('div');
    title.append(element('h2', '', item.title), element('p', '', item.available === false ? '本节记录暂不可用，其他课程仍可查看。' : `当前步骤：${item.stage_name || '未开始'} · ${Math.min(item.stage, item.final_stage)} / ${item.final_stage}`));
    head.append(title, element('span', `portfolio-badge${item.flow_complete ? ' done' : ''}`, item.available === false ? '需要恢复记录' : item.flow_complete ? '流程已完成 · 待复盘' : '进行中 / 可开始'));
    card.append(head);
    if (item.available === false) {
      card.append(element('p', 'portfolio-error', item.error || '请联系课程管理员恢复记录；刷新不会覆盖已有文件。'));
      return card;
    }
    if (item.storage_warning) card.append(element('p', 'portfolio-error', item.storage_warning));
    if (item.next_step) {
      const guidance = element('section', `portfolio-next${item.next_step.basis === 'program_error' ? ' has-error' : ''}`);
      guidance.append(element('h3', '', item.next_step.title));
      if (item.current_step_error) guidance.append(element('p', 'portfolio-next-error', `程序提示：${item.current_step_error}`));
      guidance.append(element('p', '', item.next_step.instruction));
      card.append(guidance);
    }
    const grid = element('div', 'portfolio-grid');
    const verified = element('section', 'portfolio-section verified');
    verified.append(element('h3', '', '程序核对的运行证据'));
    if (item.verified.length) {
      const list = element('dl');
      item.verified.forEach(row => addField(list, row.label, row.value));
      verified.append(list);
    } else verified.append(element('p', 'portfolio-empty', '尚未产生可核对的实验数值。'));
    const student = element('section', 'portfolio-section');
    student.append(element('h3', '', '学生自己的判断与下一步'));
    const list = element('dl');
    Object.entries(labels).forEach(([key, label]) => addField(list, label, item.student[key]));
    if (typeof item.student.explanation === 'string') {
      addField(list, '证据解释', item.student.explanation);
    } else if (item.student.explanation) {
      Object.entries(item.student.explanation).forEach(([key, value]) =>
        addField(list, {unseen:'未见组合解释',seen:'已见组合解释',observation:'观察',reason:'原因',
                        sample_change:'样本变化',training_unit:'训练目标单位',mechanism:'机制',
                        attention:'注意力变化解释',prediction:'分类变化解释',limit:'结论边界'}[key] || key, value));
    }
    const plan = item.student.next_test;
    if (plan) {
      addField(list, '下一次研究问题', plan.question);
      addField(list, '下一次唯一改动', plan.change);
      addField(list, '下一次固定条件', plan.controls);
      addField(list, '下一次观察或评价量', plan.measure);
    }
    if (list.children.length) student.append(list);
    else student.append(element('p', 'portfolio-empty', '还没有保存预测或解释。请回到本节先完成运行前预测。'));
    grid.append(verified, student);
    card.append(grid);
    const foot = element('div', 'portfolio-card-foot');
    const link = element('a', '', item.flow_complete ? '回看本节报告 →' : '继续本节实验 →');
    link.href = `${links[item.id]}#/${item.flow_complete ? 'report' : item.stage ? 'inlab' : 'guide'}`;
    foot.append(link); card.append(foot);
    return card;
  }
  fetch('/api/lesson/portfolio').then(async response => {
    const data = await response.json();
    if (!response.ok) throw Error(data.error || '暂时无法读取实验档案');
    return data;
  }).then(data => {
    portfolio = data;
    $('portfolio-status').textContent = `本账号已完成 ${data.completed_flows} / ${data.lessons.length} 节实验流程。${data.unavailable_lessons?.length ? `其中 ${data.unavailable_lessons.length} 节记录暂不可用，完成统计可能不完整。` : ''}${data.note}`;
    const root = $('portfolio-lessons');
    data.lessons.forEach(item => root.append(addLesson(item)));
  }).catch(error => {$('portfolio-status').textContent = error.message});
  $('portfolio-print').addEventListener('click', () => window.print());
  $('portfolio-download').addEventListener('click', () => {
    if (!portfolio) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(portfolio, null, 2)], {type:'application/json'}));
    const link = document.createElement('a');
    link.href = url; link.download = 'nlp-experiment-portfolio.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
