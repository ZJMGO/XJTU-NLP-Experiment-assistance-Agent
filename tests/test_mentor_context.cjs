const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const collector = fs.readFileSync('web/mentor-context.js', 'utf8');
const registry = fs.readFileSync('web/model-registry.js', 'utf8');

function element(textContent = '', others = {}) {
  const selectors = {};
  return {
    textContent, selectors,
    querySelectorAll(selector) {
      if (selectors[selector]) return selectors[selector];
      return selector.split(', ').flatMap(key => selectors[key] || []);
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    closest(selector) { return selector === '[hidden]' && this.hidden ? this : null; },
    ...others,
  };
}

function setup(url, nav = {}) {
  const document = element('', {title: '备用页面标题'});
  const window = {WHYLAB_NAVIGATION: nav};
  const location = new URL(url, 'http://localhost');
  const globals = vm.createContext({window, document, location, URLSearchParams});
  vm.runInContext(registry, globals);
  vm.runInContext(collector, globals);
  return {document, read: window.WhyLabMentorContext.read};
}

function metric(label, value, key = 'small', val = 'strong') {
  const card = element();
  card.selectors[key] = [element(label)];
  card.selectors[val] = [element(value)];
  return card;
}

{
  const {document, read} = setup('/model-lab.html?topic=glove&return=private', {role: 'lab', lab: 'glove'});
  document.selectors['#topic-title'] = [element('GloVe 共现统计')];
  const slider = element('', {type: 'range', value: '1'});
  const field = element();
  field.selectors.span = [element('', {firstChild: element('窗口半径')})];
  field.selectors['input[type="range"]'] = [slider];
  const hiddenField = element('', {hidden: true, querySelector() { throw Error('隐藏参数被读取'); }});
  document.selectors['#review-controls .review-field'] = [field, hiddenField];
  const result = metric('共现次数', '4', 'dt', 'dd');
  document.selectors['#review-metrics > div'] = [result];
  const first = read();
  assert.equal(first.page, '/model-lab.html?topic=glove');
  assert.equal(first.title, 'GloVe 共现统计');
  assert.match(first.evidence, /窗口半径：1\n共现次数：4/);
  slider.value = '3';
  result.selectors.dd[0].textContent = '12';
  assert.match(read().evidence, /窗口半径：3\n共现次数：12/);
}

{
  const {document, read} = setup('/word2vec.html', {role: 'explanation', model: 'word2vec'});
  const field = element('', {id: 'w2v-window', tagName: 'SELECT', selectedOptions: [element('±1')]});
  const privateInput = element('', {id: 'w2v-text', value: '私人草稿', type: 'text'});
  document.selectors['main select, main input'] = [field, privateInput];
  document.selectors['#w2v-step-title'] = [element('生成训练对')];
  document.selectors['#result-chip'] = [element('播放至分类查看结果')];
  document.selectors['.w2v-summary article'] = [metric('训练样本', '88'), metric('词表', '运行中…')];
  assert.match(read().evidence, /上下文窗口：±1/);
  field.selectedOptions = [element('±2')];
  const {evidence} = read();
  assert.match(evidence, /修改后可能尚未运行/);
  assert.match(evidence, /上下文窗口：±2/);
  assert.match(evidence, /观察步骤：生成训练对/);
  assert.match(evidence, /训练样本：88/);
  assert.doesNotMatch(evidence, /私人草稿|运行中|播放至分类/);
}

{
  const {document, read} = setup('/decoder.html', {role: 'explanation', model: 'decoder'});
  const label = element('', {firstChild: element('温度')});
  const field = element('', {type: 'number', value: '0.7', closest(s) { return s === 'label' ? label : null; }});
  document.selectors['.applied-input-fields input[type="number"]'] = [field];
  document.selectors['.applied-trace-slot'] = [element()];
  assert.match(read().evidence, /温度：0.7/);
  assert.match(read().evidence, /还没有可用的运行轨迹/);
  document.selectors['.applied-trace-slot .applied-trace-view'] = [element()];
  document.selectors['.applied-workbench-sidebar h2'] = [element('第 2 步')];
  document.selectors['.lesson-facts [data-live-fact]:not([data-live-fact="generated_text"])'] = [metric('实际 Top-k', '3')];
  assert.match(read().evidence, /第 2 步\n实际 Top-k：3/);
  delete document.selectors['.applied-trace-slot .applied-trace-view'];
  field.value = '1.5';
  assert.match(read().evidence, /温度：1.5/);
  assert.doesNotMatch(read().evidence, /实际 Top-k|第 2 步/);
}

{
  const {document, read} = setup('/workbench.html?model=bpe&task=private#/evidence', {role: 'guide', model: 'bpe'});
  document.selectors['.work-step.active'] = [element('读取 A / B 的证据')];
  document.selectors['#evidence-cards .evidence-card'] = [metric('条件 A · 词元数', '5')];
  document.selectors['#reflection'] = [element('私人反思')];
  const {page, evidence} = read();
  assert.equal(page, '/workbench.html?model=bpe');
  assert.match(evidence, /读取 A \/ B 的证据/);
  assert.match(evidence, /条件 A · 词元数：5/);
  assert.doesNotMatch(evidence, /私人反思/);
}

for (const path of ['/admin.html', '/experiment-pages.html', '/portfolio.html', '/models.html', '/experiments.html']) {
  const {document, read} = setup(path + '?task=私人任务&return=secret');
  document.querySelector = document.querySelectorAll = () => { throw Error('该页面不应读取 DOM'); };
  const result = read();
  assert.equal(result.page, path);
  assert.ok(result.evidence && result.title);
  assert.doesNotMatch(JSON.stringify(result), /私人任务|secret/);
}

{
  const {document, read} = setup('/model-lab.html?topic=glove', {role: 'lab', lab: 'glove'});
  document.selectors['#topic-title'] = [element('长'.repeat(1000))];
  document.selectors['#review-metrics > div'] = Array.from({length: 20}, (_, i) =>
    metric('指标 ' + i, '数'.repeat(300), 'dt', 'dd'));
  assert.equal(read().title.length, 180);
  assert.equal(read().evidence.length, 3200);
}

console.log('WhyLab mentor page context passed');
