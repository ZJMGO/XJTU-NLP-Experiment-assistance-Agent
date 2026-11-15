const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'experiments.js'), 'utf8');

async function render(states) {
  const cards = Object.fromEntries(['ngram', 'bpe', 'word2vec', 'recurrent', 'transformer']
    .map(id => [id, {href: ''}]));
  const elements = {};
  const document = {
    querySelectorAll: () => [],
    querySelector: selector => cards[selector.match(/data-course="([^"]+)"/)?.[1]] || null,
    getElementById: id => elements[id] ||= {textContent: '', href: '', hidden: true},
  };
  const fetch = async url => ({ok: true, json: async () => states[url.split('/').at(-1)]});
  vm.runInNewContext(source, {document, fetch, Promise});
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
  });
  assert.equal(partial.cards.ngram.href, '/experiment.html#/inlab');
  assert.match(partial.elements['ngram-course-next'].textContent, /请核对上下文计数/);
  assert.match(partial.elements['ngram-course-next'].textContent, /不确定/);
  assert.match(partial.elements['word2vec-course-next'].textContent, /语义近邻是否改善/);
  assert.match(partial.elements['learning-route-summary'].textContent, /已读取 5 \/ 5 节进度：1 节流程完成/);
  assert.equal(partial.elements['learning-route-link'].href, '/experiment.html#/inlab');

  const done = await render({ngram: {stage: 8}, bpe: {stage: 8}, word2vec: {stage: 9}, recurrent: {stage: 10}, transformer: {stage: 9}});
  assert.match(done.elements['learning-route-summary'].textContent, /已读取 5 \/ 5 节进度：5 节流程完成/);
  assert.equal(done.elements['learning-route-link'].href, '/transformer-experiment.html#/report');
  console.log('experiment overview scenarios passed');
})().catch(error => {console.error(error); process.exitCode = 1});
