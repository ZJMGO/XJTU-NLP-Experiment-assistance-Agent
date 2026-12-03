const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'experiments.js'), 'utf8');
const courseIds = ['ngram', 'bpe', 'word2vec', 'recurrent', 'transformer', 'hmm', 'text-classifier', 'decoder', 'pcfg'];

async function render(states, hiddenCourses = []) {
  const cards = Object.fromEntries([...courseIds, 'bert'].map(id => [id, {href: ''}]));
  const elements = {};
  const document = {
    querySelectorAll: () => [],
    querySelector: selector => cards[selector.match(/data-(?:preview-)?course="([^"]+)"/)?.[1]] || null,
    getElementById: id => elements[id] ||= {textContent: '', href: '', hidden: true},
  };
  const fetch = async url => ({ok: true, json: async () => states[url.split('/').at(-1)]});
  vm.runInNewContext(source, {document, fetch, Promise, window:{addEventListener(){}, WHYLAB_COURSE_CATALOG: {ready: Promise.resolve(hiddenCourses)}}});
  await new Promise(resolve => setImmediate(resolve));
  return {cards, elements};
}

(async () => {
  const partial = await render({
    ngram: {stage: 3, prediction: '不确定', recent_errors: [{stage: 3, message: '请核对上下文计数'}]},
    bpe: {stage: 0},
    word2vec: {stage: 9, next_test: {question: '语义近邻是否改善？'}},
    recurrent: {stage: 0},
    transformer: {stage: 0},
    hmm: {stage: 0},
    'text-classifier': {stage: 0},
    decoder: {stage: 0},
    pcfg: {stage: 0},
  });
  assert.equal(partial.cards.ngram.href, '/experiment.html#/inlab');
  assert.match(partial.elements['ngram-course-next'].textContent, /请核对上下文计数/);
  assert.match(partial.elements['ngram-course-next'].textContent, /不确定/);
  assert.match(partial.elements['word2vec-course-next'].textContent, /语义近邻是否改善/);
  assert.match(partial.elements['learning-route-summary'].textContent, /已读取 9 \/ 9 节进度：1 节流程完成/);
  assert.equal(partial.elements['learning-route-link'].href, '/experiment.html#/inlab');
  assert.equal(partial.cards.hmm.href, '/applied-experiment.html?model=hmm#/guide');

  const completedStages = {ngram: {stage: 8}, bpe: {stage: 8}, word2vec: {stage: 9}, recurrent: {stage: 10}, transformer: {stage: 9},
    hmm: {stage: 8}, 'text-classifier': {stage: 8}, decoder: {stage: 8}, pcfg: {stage: 8}};
  const active = await render({...completedStages, decoder: {stage: 3, prediction: '不确定'}});
  assert.equal(active.elements['learning-route-link'].href, '/applied-experiment.html?model=decoder#/inlab');
  assert.match(active.elements['decoder-course-next'].textContent, /核对证据/);
  const done = await render({...completedStages, bert: {stage: 1}});
  assert.match(done.elements['learning-route-summary'].textContent, /已读取 9 \/ 9 节进度：9 节流程完成/);
  assert.equal(done.elements['learning-route-link'].href, '/applied-experiment.html?model=pcfg#/report');
  assert.match(done.elements['bert-preview-status'].textContent, /预测已保存/);
  assert.equal(done.cards.bert.href, '/bert-experiment.html#/inlab');
  const filtered = await render({...completedStages, ngram:{stage:3}, bpe:{stage:2}}, ['ngram', 'pcfg']);
  assert.match(filtered.elements['learning-route-summary'].textContent, /7 \/ 7/);
  assert.equal(filtered.elements['learning-route-link'].href, '/bpe-experiment.html#/inlab');
  const filteredReports = await render(completedStages, ['pcfg']);
  assert.equal(filteredReports.elements['learning-route-link'].href, '/applied-experiment.html?model=decoder#/report');
  const empty = await render(completedStages, courseIds);
  assert.equal(empty.elements['learning-route-link'].hidden, true);
  assert.match(empty.elements['learning-route-summary'].textContent, /当前目录没有正式实验/);
  const previewDone = await render({bert:{stage:8}});
  assert.equal(previewDone.cards.bert.href, '/bert-experiment.html#/report');
  console.log('experiment overview scenarios passed');
})().catch(error => {console.error(error); process.exitCode = 1});
