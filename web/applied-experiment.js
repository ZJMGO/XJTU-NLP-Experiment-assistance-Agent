(() => {
  const app = document.getElementById('applied-app');
  const explicitModel = document.body.dataset.appliedModel;
  const model = explicitModel || new URLSearchParams(location.search).get('model');
  const metadata = (window.YUZHENG_MODELS || []).find(item => item.id === model);
  const charts = {...window.WHYLAB_APPLIED_CLASSIFICATION, ...window.WHYLAB_APPLIED_GENERATION};
  const chart = Object.hasOwn(charts, model) ? charts[model] : null;
  const guide = !explicitModel;
  const api = '/api/lesson/' + encodeURIComponent(model);
  let state;
  let busy = false;
  let activeRun;
  const traces = new Map();
  const renders = new Map();

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function link(label, href) {
    const node = el('a', label, 'applied-link');
    node.href = href;
    return node;
  }

  function button(label, handler, className = 'applied-button') {
    const node = el('button', label, className);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }

  function section(title, className = 'applied-panel') {
    const node = el('section', null, className);
    node.append(el('h2', title));
    return node;
  }

  const number = value => typeof value !== 'number' || !Number.isFinite(value) ? '—'
    : value !== 0 && Math.abs(value) < 0.0001 ? value.toExponential(3) : value.toFixed(4);

  function table(headers, rows, caption) {
    const wrapper = el('div', null, 'applied-table-wrap');
    const layout = el('table');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', caption || headers.join(' / '));
    if (caption) layout.append(el('caption', caption));
    const header = layout.createTHead().insertRow();
    for (const label of headers) {
      const cell = el('th', label);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = layout.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      for (const value of row) {
        const cell = tr.insertCell();
        if (value instanceof Node) cell.append(value);
        else cell.textContent = value ?? '—';
      }
    }
    wrapper.append(layout);
    return wrapper;
  }

  function cards(pairs) {
    const list = el('dl', null, 'applied-cards');
    for (const [label, value] of pairs) {
      const item = el('div');
      item.append(el('dt', label), el('dd', value));
      list.append(item);
    }
    return list;
  }

  async function request(url, body) {
    const response = await fetch(url, body === undefined ? {} : {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || '请求未完成，请稍后重试。');
    return data;
  }

  const intro = {
    hmm: ['从发射到回溯', '已知词性时，用发射概率衡量出现某个词的可能性。相邻词性由转移概率连接。Viterbi 为每个当前位置和候选词性保留一条最佳前缀，最后再用回溯指针恢复全句路径。', '先比较两条词性路径，再点击有分歧的词，读该候选的前驱与累计对数分数。'],
    'text-classifier': ['从词袋到类别分数', 'TF-IDF 用训练集文档频次估计词项权重。多项式朴素贝叶斯将类别先验和各词项的加权对数似然相加。归一化可对照类别分数，留出集指标用来观察固定数据划分上的分类表现。', '切换 TF-IDF、类别得分与留出集评估，核对词项权重、混淆矩阵及 Macro-F1。'],
    decoder: ['从因果注意力到下一个词元', '因果掩码阻止一个位置读取右侧位置。模型用末位表示计算下一词元的 logits，解码再按温度和 Top-k 筛选及采样。每生成一个词元，就把它加入下一步的上下文。', '先查掩码矩阵的右上角，再观察筛选前 logits 和实际进入采样的候选。模型参数由固定公式生成，未经过训练。'],
    pcfg: ['从区间表到句法树', '概率上下文无关文法给产生式分配概率。CKY 从短区间开始，在每个切分点合并左右成分。整句候选按规则概率乘积排序，回溯指针给出树的结构。', '在区间表里点击一个成分，再比较两棵树中的 PP 归属。本页使用固定的小型教学文法。'],
  };
  const settingLabels = {
    strategy: '解码方式', alpha: '平滑 α', top_k: 'Top-k', temperature: '温度',
    seed: '随机种子', max_new_tokens: '生成步数', np_attach_probability: 'NP → NP PP 概率',
  };
  const settingValue = value => value === 'greedy' ? '逐步贪心' : value === 'viterbi' ? 'Viterbi' : value;
  const formatSettings = settings => Object.entries(settings)
    .map(([key, value]) => settingLabels[key] + ' ' + settingValue(value)).join(' · ');
  const runLabels = {
    baseline: '基线', comparison: '对照', transfer_baseline: '复验基线', transfer_comparison: '复验对照',
  };
  const stages = ['预测', '基线', '对照', '取证', '解释', '复验预测', '复验', '报告'];
  const actions = ['predict', 'baseline', 'compare', 'evidence', 'explain', 'transfer_predict', 'transfer_run', 'report'];
  const fieldSets = {
    0: [['prediction', '我的运行前预测（可以填写“不确定”）', 400, true]],
    3: [['baseline_value', '基线证据', 32, false], ['comparison_value', '对照证据', 32, false]],
    4: [['explanation', '据此如何解释结果？请写出具体证据。', 600, true]],
    5: [['prediction', '换句后，你预计原来的发现是否还成立？', 400, true]],
    7: [['report', '对比两组实验及复验结果', 1200, true], ['limitations', '结论的适用范围', 600, true]],
  };

  function field(label, node) {
    const wrap = el('label', label, 'applied-field');
    wrap.append(node);
    return wrap;
  }

  function setBusy(form, value) {
    busy = value;
    form.setAttribute('aria-busy', String(value));
    for (const node of form.querySelectorAll('button, input, textarea, select')) node.disabled = value;
  }

  function renderTrace(target, trace, label, preferredIndex = 0) {
    const labels = chart.steps(trace);
    let index = Math.max(0, Math.min(preferredIndex, labels.length - 1));
    const selection = el('select');
    for (const [position, name] of labels.entries()) {
      const option = el('option', name);
      option.value = position;
      selection.append(option);
    }
    const view = el('div', null, 'applied-trace-view');
    const status = el('p', label + ' · ' + trace.text, 'applied-trace-label');
    const before = button('上一步', () => select(index - 1));
    const after = button('下一步', () => select(index + 1));
    const controls = el('div', null, 'applied-trace-controls');
    if (labels.length) controls.append(field('观察位置', selection), before, after);
    function select(position) {
      if (position < 0 || position >= labels.length) return;
      index = position;
      const oldFocus = view.contains(document.activeElement);
      selection.value = position;
      before.disabled = position === 0;
      after.disabled = position >= labels.length - 1;
      view.replaceChildren(...chart.render(trace, index, {el, table, number, cards, select}));
      if (oldFocus) selection.focus();
    }
    selection.addEventListener('change', () => select(Number(selection.value)));
    target.replaceChildren(status, controls, view, el('p', trace.scope, 'applied-muted'));
    if (labels.length) select(index);
  }

  function settingControl(key, value) {
    if (key === 'strategy') {
      const select = el('select');
      for (const choice of ['greedy', 'viterbi']) {
        const option = el('option', settingValue(choice));
        option.value = choice;
        select.append(option);
      }
      select.value = value;
      return select;
    }
    const input = el('input');
    const limits = {
      alpha: [0.05, 5, 0.05], top_k: [1, 31, 1], temperature: [0.1, 2, 0.1],
      seed: [0, 2147483647, 1], max_new_tokens: [1, 8, 1], np_attach_probability: [0.05, 0.95, 0.05],
    };
    input.type = 'number';
    [input.min, input.max, input.step] = limits[key];
    input.value = value;
    input.required = true;
    return input;
  }

  function hero(title, text, action) {
    const node = el('section', null, 'applied-hero');
    node.append(el('p', metadata.name, 'applied-kicker'), el('h1', title), el('p', text), action);
    return node;
  }

  function renderExplanation() {
    const [title, description, prompt] = intro[model];
    document.title = metadata.name + ' · NLP WhyLab';
    const lab = section('自由运行');
    const form = el('form', null, 'applied-form');
    const inputs = el('div', null, 'applied-fields');
    const text = el('input');
    text.value = state.lesson.text;
    text.required = true;
    text.maxLength = 240;
    text.autocomplete = 'off';
    inputs.append(field('输入文本', text));
    const settings = {};
    for (const [key, value] of Object.entries(state.lesson.comparison)) {
      settings[key] = settingControl(key, value);
      inputs.append(field(settingLabels[key], settings[key]));
    }
    const note = el('p', prompt, 'applied-muted');
    const example = button('恢复示例', () => {
      text.value = state.lesson.text;
      for (const [key, value] of Object.entries(state.lesson.comparison)) settings[key].value = value;
      form.dispatchEvent(new Event('input'));
    });
    const submit = el('button', '运行并查看轨迹', 'applied-button is-primary');
    submit.type = 'submit';
    const row = el('div', null, 'applied-actions');
    row.append(submit, example);
    const outcome = el('div', '运行后可查看计算轨迹。', 'applied-outcome');
    const error = el('p', '', 'applied-error');
    error.setAttribute('role', 'alert');
    form.append(inputs, row, error);
    form.addEventListener('input', () => {
      outcome.textContent = '输入或设置已改变，请重新运行。';
      error.textContent = '';
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(form, true);
      outcome.textContent = '正在计算…';
      error.textContent = '';
      try {
        const options = Object.fromEntries(Object.entries(settings).map(([key, control]) =>
          [key, key === 'strategy' ? control.value : Number(control.value)]));
        const result = await request(metadata.api, {text: text.value, settings: options});
        renderTrace(outcome, result, '探索运行');
      } catch (problem) {
        error.textContent = problem.message;
        outcome.textContent = '请检查输入后再运行。';
      } finally {
        setBusy(form, false);
      }
    });
    lab.append(note, form, outcome);
    const previous = new URLSearchParams(location.search).get('return');
    const href = window.WHYLAB_NAVIGATION?.returnHref || metadata.guidePage;
    const explore = hero(title, description, link(previous && href !== metadata.guidePage
      ? '返回当前实验' : '进入实验指导', href));
    const related = {
      hmm: ['/ngram.html', '回看统计语言模型'],
      'text-classifier': ['/', '对照 Transformer 文本分类'],
      decoder: ['/bert.html', '对照 BERT 遮盖词预测'],
      pcfg: ['/grammar.html', '回看 CFG / CSG 产生式'],
    };
    lab.append(link(related[model][1], related[model][0]));
    app.replaceChildren(explore, lab);
  }

  function registerRuns(data, action) {
    const slots = {
      baseline: 'baseline', compare: 'comparison', transfer_run: 'transfer_baseline',
    };
    if (data.trace && slots[action]) {
      activeRun = slots[action];
      traces.set(activeRun, data.trace);
    }
    if (data.comparison_trace) {
      activeRun = 'transfer_comparison';
      traces.set(activeRun, data.comparison_trace);
    }
    const {trace, comparison_trace, ...saved} = data;
    state = saved;
  }

  function renderRuns() {
    const runsPanel = section('查看两次运行的证据');
    const buttons = el('div', null, 'applied-actions');
    const tracePane = el('div', null, 'applied-outcome');
    const status = el('p', '', 'applied-muted');
    status.setAttribute('role', 'status');
    const sources = [
      ['baseline', state.baseline], ['comparison', state.comparison],
      ['transfer_baseline', state.transfer?.baseline], ['transfer_comparison', state.transfer?.comparison],
    ].filter(([, run]) => run);
    if (!sources.length) {
      runsPanel.append(el('p', '完成基线后可在这里选择运行，核对轨迹。', 'applied-muted'));
      return runsPanel;
    }
    const update = async (key, sourceButton) => {
      if (busy) return;
      const sequence = Symbol();
      renders.set(tracePane, sequence);
      activeRun = key;
      for (const node of buttons.querySelectorAll('button')) {
        node.setAttribute('aria-pressed', String(node === sourceButton));
      }
      status.textContent = '';
      if (!traces.has(key)) {
        tracePane.textContent = '正在重放已保存的运行…';
        try {
          const restored = await request(api, {action: 'view', source: key});
          traces.set(key, restored.trace);
        } catch (error) {
          if (renders.get(tracePane) === sequence) {
            status.textContent = error.message;
            tracePane.replaceChildren();
          }
          return;
        }
      }
      if (renders.get(tracePane) !== sequence) return;
      renderTrace(tracePane, traces.get(key), runLabels[key]);
    };
    for (const [key, run] of sources) {
      const control = button(runLabels[key], () => update(key, control));
      control.title = formatSettings(run.settings);
      control.setAttribute('aria-pressed', 'false');
      buttons.append(control);
    }
    runsPanel.append(buttons, status, tracePane);
    const index = Math.max(0, sources.findIndex(([key]) => key === activeRun));
    update(sources[index][0], buttons.children[index]);
    return runsPanel;
  }

  function renderCoach() {
    const coach = section('和 WhyLab 实验导师一起核对');
    const details = el('details');
    details.append(el('summary', '查看当前实验的观察提示'), el('p', state.lesson.hint));
    const form = el('form', null, 'applied-form');
    const question = el('textarea');
    question.rows = 2;
    question.maxLength = 500;
    question.required = true;
    const send = el('button', '请导师给一个线索', 'applied-button');
    send.type = 'submit';
    const reply = el('p');
    reply.setAttribute('role', 'status');
    form.append(field('围绕当前步骤提问', question), send, reply);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!question.value.trim() || send.disabled) return;
      send.disabled = true;
      reply.textContent = '正在读取当前步骤…';
      try {
        const result = await request(api + '/coach', {question: question.value.trim()});
        reply.textContent = (result.source === 'model' ? '实验导师 · ' : '步骤提示 · ') + result.feedback;
        if (result.source === 'model') document.dispatchEvent(new Event('nlp-agent-used'));
      } catch (error) {
        reply.textContent = error.message;
      } finally {
        send.disabled = false;
      }
    });
    coach.append(details, form);
    return coach;
  }

  function renderReport() {
    const report = section('实验报告');
    const items = [
      ['运行前预测', state.prediction],
      ['基线证据', model === 'text-classifier' ? number(state.evidence.baseline_value) : state.evidence.baseline_value],
      ['对照证据', model === 'text-classifier' ? number(state.evidence.comparison_value) : state.evidence.comparison_value],
      ['我的解释', state.explanation], ['复验预测', state.transfer_prediction],
      ['复验记录', state.report], ['结论的适用范围', state.limitations],
    ];
    report.append(cards(items), link('查看实验档案', '/portfolio.html'));
    return report;
  }

  function renderViewTabs(active) {
    const tabs = el('nav', null, 'applied-view-tabs');
    tabs.setAttribute('aria-label', '实验页面');
    for (const [id, label] of [['guide', '实验指导'], ['inlab', '运行证据'], ['report', '实验报告']]) {
      const tab = el('a', label, 'applied-view-tab');
      tab.href = location.pathname + location.search + `#/${id}`;
      if (id === active) {
        tab.setAttribute('aria-current', 'page');
        tab.classList.add('is-active');
      }
      tabs.append(tab);
    }
    return tabs;
  }

  function renderGuide(focus = false) {
    document.title = metadata.name + ' · 实验指导 · NLP WhyLab';
    const {lesson, stage} = state;
    const current = section(stage === 8 ? '实验流程已完成' : state.stage_name);
    const heading = current.querySelector('h2');
    heading.tabIndex = -1;
    const progress = el('ol', null, 'applied-progress');
    for (const [index, name] of stages.entries()) {
      const item = el('li', name);
      if (index === stage) item.setAttribute('aria-current', 'step');
      if (index < stage) item.classList.add('is-done');
      progress.append(item);
    }
    current.prepend(progress);
    const copy = [
      '先读实验条件，再写下可通过对照验证的预测。',
      '运行固定设置的基线，留意本次要核对的证据。',
      '保留同一输入，仅切换指定变量，再运行一次。',
      '在下方分别选择两次运行，填写界面中的实测结果。',
      '把观察到的结果和原因分开写。',
      '先预测换用下列输入后会发生什么。',
      '用原来的两档设置运行另一个输入，检验第一次得到的解释。',
      '回看复验基线与对照，再记录发现和结论边界。',
    ];
    if (stage < 8) {
      current.append(el('p', copy[stage]));
      if (stage === 3) current.append(el('p', lesson.evidence_label, 'applied-kicker'));
      if (stage >= 5) current.append(cards([['复验输入', lesson.transfer_text]]));
      const form = el('form', null, 'applied-form');
      const fields = new Map();
      for (const [key, label, max, multiline] of fieldSets[stage] || []) {
        const input = el(multiline ? 'textarea' : 'input');
        input.required = true;
        input.maxLength = max;
        if (multiline) input.rows = 3;
        fields.set(key, input);
        form.append(field(label, input));
      }
      const submitLabel = {1: '运行基线', 2: '运行对照', 3: '核对证据', 6: '运行两组复验', 7: '保存实验报告'};
      const submit = el('button', submitLabel[stage] || '保存并继续', 'applied-button is-primary');
      submit.type = 'submit';
      const error = el('p', '', 'applied-error');
      error.setAttribute('role', 'alert');
      form.append(submit, error);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy) return;
        setBusy(form, true);
        error.textContent = '';
        try {
          const action = actions[stage];
          const payload = Object.fromEntries([...fields].map(([key, input]) => [key, input.value.trim()]));
          const result = await request(api, {action, ...payload});
          registerRuns(result, action);
          if (['baseline', 'compare', 'transfer_run'].includes(action) && location.hash !== '#/inlab') {
            location.hash = '#/inlab';
            return;
          }
        } catch (problem) {
          error.textContent = problem.message;
          return;
        } finally {
          setBusy(form, false);
        }
        renderGuide(true);
      });
      current.append(form);
    } else {
      current.append(
        el('p', '预测、运行证据、解释和复验记录已保存到当前账号。'),
        link('查看实验报告', location.pathname + location.search + '#/report'));
    }
    const back = location.pathname + location.search + location.hash;
    const explanation = metadata.explanationPage + '?return=' + encodeURIComponent(back);
    const top = hero(lesson.question, lesson.variable, link('打开原理讲解', explanation));
    top.append(cards([
      ['固定输入', lesson.text],
      ['基线', formatSettings(lesson.baseline)],
      ['对照', formatSettings(lesson.comparison)],
    ]));
    const requestedView = location.hash.replace(/^#\//, '') || 'guide';
    const view = ['guide', 'inlab', 'report'].includes(requestedView) ? requestedView : 'guide';
    if (view === 'report' && stage === 8) {
      app.replaceChildren(top, renderViewTabs(view), renderReport());
    } else if (view === 'report') {
      const pending = section('实验报告尚未完成');
      pending.append(el('p', '完成基线、对照、证据核对和迁移复验后，报告会保存在这里。'),
        link('继续当前实验步骤', location.pathname + location.search + '#/guide'));
      app.replaceChildren(top, renderViewTabs(view), pending);
    } else if (view === 'inlab') {
      app.replaceChildren(top, renderViewTabs(view), current, renderRuns(), renderCoach());
    } else {
      app.replaceChildren(top, renderViewTabs(view), current, renderCoach());
    }
    if (focus) heading.focus();
  }

  if (!metadata || !chart) {
    app.replaceChildren(el('h1', '找不到该实验'), link('返回课程实验', '/experiments.html'));
    return;
  }
  request(api).then(data => {
    state = data;
    if (guide) renderGuide();
    else renderExplanation();
  }).catch(error => {
    app.replaceChildren(el('h1', '实验暂时无法载入'), el('p', error.message), link('返回课程实验', '/experiments.html'));
  });
  window.addEventListener('hashchange', () => {
    if (guide && state) renderGuide();
  });
})();
