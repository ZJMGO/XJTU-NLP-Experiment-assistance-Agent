/* Read the current teaching view when the user sends a question. */
(() => {
  const sitePages = {
    '/models.html': ['模型目录', '可以输入模型名、主题或观察量，按原理讲解或交互实验筛选，也可按主题浏览。选中模型名称可打开讲解，旁边的链接进入相应课程训练或实验指导。'],
    '/experiments.html': ['课程实验', '可从“我的进度”继续实验，也可根据各节的对照条件和记录项选择课程。打开“编辑课程目录”可调整课程的展示标题、说明和显示状态，然后保存设置。'],
    '/experiment-pages.html': ['实验任务页', '选择“新建任务页”或“编辑任务页”，填写任务标题和说明、选择关联实验和可见范围，再保存。学生可创建个人任务页，教师还可创建全班可见的任务页。阅读时选择“打开实验”。'],
    '/portfolio.html': ['实验档案', '选择档案顶部的进度数量，定位进行中或已完成的实验。每节分别列出已保存的预测、程序读数、解释和复验计划，可继续实验、回看报告、打印或下载 JSON。'],
    '/admin.html': ['教师工作台', '查看班级概况和课程流程完成分布。从“查看跟进名单”定位需要关注的学生，也可按账号查找。在学生详情按当前问题、数值核验或已保存文字筛选课程，展开课程即可查看具体记录。'],
  };

  const clean = (value, max = 400) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  function textAt(selector, root = document) {
    const node = root.querySelector(selector);
    return node && !node.closest('[hidden]') ? clean(node.textContent) : '';
  }
  const visible = (selector, root = document) =>
    [...root.querySelectorAll(selector)].filter(node => !node.closest('[hidden]'));
  const isReading = value => value && !/^(?:[—–-]+$|等待|正在|加载|载入|尚无|未运行|运行后|先写预测|播放至|(?:模型)?运行中)/.test(value);

  function settingValue(field) {
    if (field.tagName === 'SELECT') return clean(field.selectedOptions[0]?.textContent);
    if (field.type === 'checkbox') return field.checked ? '开启' : '关闭';
    return ['range', 'number'].includes(field.type) ? clean(field.value) : '';
  }

  function addModelSettings(lines) {
    const fields = {
      head: '注意力头', mask: '填充遮罩', 'bert-layer': '注意力层', 'bert-head': '注意力头',
      'bert-query-token': '查询词元', 'bpe-merges': '训练规则上限', 'bpe-position': '观察位置',
      'ngram-order': 'N-gram 阶数', 'ngram-smoothing': 'Add-One 平滑', 'ngram-position': '观察位置',
      'em-position-mode': '位置编码方式', 'em-fixed-position': '固定位置', 'em-dimension-limit': '展示维度',
      'em-position-slider': '观察位置', 'w2v-window': '上下文窗口', 'w2v-epochs': '训练轮数',
      'w2v-rate': '学习率', 'w2v-position': '中心词位置', 'rnn-token': '时间步',
      'lstm-token': '时间步', 'gru-token': '时间步',
    };
    for (const field of document.querySelectorAll('main select, main input')) {
      if (!Object.hasOwn(fields, field.id) || field.disabled || field.closest('[hidden]')) continue;
      const value = settingValue(field);
      if (value) lines.push(fields[field.id] + '：' + value);
    }
    const grammar = textAt('[data-grammar][aria-pressed="true"]');
    if (grammar) lines.push('文法：' + grammar);
    for (const field of visible('.applied-input-fields select, .applied-input-fields input[type="number"]')) {
      const name = clean(field.closest('label')?.firstChild?.textContent);
      const value = settingValue(field);
      if (name && value) lines.push(name + '：' + value);
    }
  }

  function labEvidence(lines) {
    for (const label of visible('#review-controls .review-field')) {
      const field = label.querySelector('select, input[type="range"]');
      if (!field) continue;
      const name = clean(label.querySelector('span')?.firstChild?.textContent);
      const value = clean(field.selectedOptions ? field.selectedOptions[0]?.textContent : field.value);
      if (name && value) lines.push(name + '：' + value);
    }
    for (const item of visible('#review-metrics > div')) {
      const name = textAt('dt', item);
      const value = textAt('dd', item);
      if (name && value) lines.push(name + '：' + value);
    }
    lines.push(textAt('#review-summary'));
    const panel = /^#review-panel-\d+$/.test(location.hash) && document.getElementById(location.hash.slice(1));
    if (panel && !panel.closest('[hidden]')) {
      lines.push('当前计算环节：' + textAt('h2', panel), textAt('.review-note', panel));
    }
  }

  function addReadings(lines, selector, labelSelector, valueSelector, root = document) {
    for (const card of visible(selector, root).slice(0, 16)) {
      const name = textAt(labelSelector, card);
      const value = textAt(valueSelector, card);
      if (name && isReading(value)) lines.push(name + '：' + value);
    }
  }

  function explanationEvidence(lines) {
    const settings = [];
    addModelSettings(settings);
    if (settings.length) lines.push('界面当前设置（修改后可能尚未运行）：' + settings.join('；'));
    if (document.querySelector('.applied-trace-slot')) {
      if (!document.querySelector('.applied-trace-slot .applied-trace-view')) {
        lines.push('当前还没有可用的运行轨迹。');
        return;
      }
      lines.push(textAt('.applied-workbench-sidebar h2'), textAt('.applied-workbench-sidebar > p'));
      addReadings(lines, '.lesson-facts [data-live-fact]:not([data-live-fact="generated_text"])', 'small', 'strong');
      return;
    }
    const readings = [];
    const step = textAt('#step-title, #rnn-step-title, #lstm-step-title, #gru-step-title, #bpe-step-title, #ngram-step-title, #w2v-step-title, #em-step-title');
    if (isReading(step)) {
      readings.push('观察步骤：' + step);
      const description = textAt('#step-description, #rnn-step-copy, #lstm-step-copy, #gru-step-copy, #bpe-step-copy, #ngram-step-copy, #w2v-step-copy, #em-step-copy');
      if (isReading(description)) readings.push(description);
    }
    addReadings(readings, '.rnn-result, .bpe-result, .ngram-result, .w2v-result, .em-result, .bert-result', 'small', 'strong');
    addReadings(readings, '.lesson-facts > div, .bpe-summary article, .ngram-summary article, .w2v-summary article, .em-summary article, .bert-summary article, .rnn-signal-strip article', 'small', 'strong');
    const labels = {'result-chip': '分类输出', 'bert-top-probability': '首位概率'};
    if (document.querySelector('.grammar-result-strip.has-result')) Object.assign(labels, {
      'grammar-result': '识别结果', 'grammar-counts': '字符计数', 'grammar-current-form': '当前句型',
      'grammar-current-rule': '推导规则', 'grammar-step-count': '当前推导步',
    });
    for (const [id, name] of Object.entries(labels)) {
      const value = textAt('#' + id);
      if (isReading(value) && !value.includes('—')) readings.push(name + '：' + value);
    }
    if (readings.length) lines.push('页面最近展示的观察步骤和结果', ...readings);
  }

  function lessonEvidence(lines) {
    const steps = [
      '#step-title', '#step-why', '#question-title', '#question-lead', '[id$="-course-stage"]',
      '[id$="-course-goal"]', '#guide-stage-goal', 'button[data-card][aria-current="page"]',
      '#rnn-lab-progress [aria-current="step"]', '.applied-guide-sidebar [aria-current="step"]',
      '.applied-view-tab.is-active', '.applied-guide-resource > p', '.work-step.active',
      '#variable-condition', '#fixed-condition', '#evidence-condition', '#rnn-lab-delta',
      '#rnn-lab-selected-evidence', '#rnn-lab-reflection-evidence',
    ];
    for (const selector of steps) lines.push(textAt(selector));

    for (const field of visible('#setup-form select, #setup-form input[type="number"]')) {
      const name = clean(field.labels?.[0]?.textContent);
      const value = settingValue(field);
      if (name && value) lines.push('当前设置 · ' + name + '：' + value);
    }
    addReadings(lines, '.applied-guide-hero .applied-cards > div, .applied-trace-view .applied-cards > div', 'dt', 'dd');
    const traceStep = document.querySelector('.applied-guide-workspace .applied-trace-controls select');
    if (traceStep) lines.push('观察位置：' + settingValue(traceStep));
    for (const card of visible('.rnn-lab-run-card')) {
      lines.push(textAt('header > span', card), textAt('h3', card));
      addReadings(lines, '.rnn-lab-bar', 'span', 'b', card);
    }

    // Only rendered outputs belong in the prompt. Reports, prediction fields and editor text stay local.
    for (const group of visible('#evidence .task')) {
      lines.push(textAt('h3', group), textAt('.candidate > strong', group));
      addReadings(lines, '.metric', 'small', 'b', group);
    }
    addReadings(lines, '#guide-live-evidence .metric', 'span', 'b');
    addReadings(lines, '#evidence-cards .evidence-card', 'small', 'strong');
    for (const node of visible('[id$="-course-rail-evidence"] > p')) {
      const value = clean(node.textContent);
      if (isReading(value)) lines.push(value);
    }
  }

  function read() {
    const path = location.pathname;
    const fixed = sitePages[path];
    if (fixed) return {page: path, title: fixed[0], evidence: fixed[1]};

    const nav = window.WHYLAB_NAVIGATION || {};
    const lab = (window.YUZHENG_MODEL_LABS || []).find(item => item.id === nav.lab);
    const model = (window.YUZHENG_MODELS || []).find(item => item.id === nav.model);
    const roleNames = {explanation: '原理讲解', lab: '专题实验', guide: '实验指导', course: '课程训练'};
    const params = new URLSearchParams();
    if (lab) params.set('topic', lab.id);
    if (model && ['/workbench.html', '/recurrent-experiment.html', '/applied-experiment.html'].includes(path)) {
      params.set('model', model.id);
    }
    const page = path + (params.size ? '?' + params : '');
    const heading = textAt('#topic-title, .model-intro h1, .applied-explainer-hero h1, main h1');
    const title = clean((isReading(heading) && heading) || lab?.title || model?.name || document.title, 180);
    const lines = [];
    if (model) lines.push(model.name + ' · ' + (roleNames[nav.role] || '模型实验'));
    lines.push(textAt('#topic-description, .model-intro h1 + p') || lab?.description || model?.description);
    if (lab) labEvidence(lines);
    else if (nav.role === 'explanation') explanationEvidence(lines);
    else if (nav.role === 'guide' || nav.role === 'course') lessonEvidence(lines);
    return {page, title, evidence: lines.filter(Boolean).join('\n').slice(0, 3200)};
  }

  window.WhyLabMentorContext = Object.freeze({read});
})();
