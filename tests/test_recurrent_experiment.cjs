const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('web/recurrent-experiment.js', 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function run() {
  const fields = new Map();
  function field(id) {
    if (!fields.has(id)) fields.set(id, {
      style: {}, value: '', innerHTML: '', hidden: false,
      get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); },
      addEventListener(type, handler) { this[type] = handler; },
      scrollIntoView() {},
    });
    return fields.get(id);
  }
  let saved = {
    stage: 2, hints: {'2': 1}, rnn: {model: 'rnn', tokens_before: ['甲'], tokens_after: ['乙'],
      hidden_deltas: [0.25], changed_index: 0},
  };
  let releasesHint, hintRequests = 0;
  const submissions = [];
  const learning = {
    bindDrafts() {}, busy() {}, focusHeading() {},
    async requestJSON(url, payload) {
      assert.equal(url, '/api/lesson/recurrent');
      if (!payload) return structuredClone(saved);
      if (payload.action === 'hint') {
        hintRequests++;
        await new Promise(resolve => { releasesHint = resolve; });
        saved.hints['2']++;
        return structuredClone(saved);
      }
      const wire = JSON.parse(JSON.stringify(payload));
      submissions.push(wire);
      if (wire.first_index === null) throw Error('首个改变位置须为非负整数');
      saved = {...saved, stage: 3};
      throw Error('响应中断');
    },
  };
  vm.runInNewContext(source, {
    window: {NLPLearning: learning, addEventListener() {}, scrollTo() {}},
    document: {getElementById: field, querySelectorAll: () => []}, location: {hash: '#/inlab'},
  });
  await tick();
  const hint = field('rec-course-hint'), hints = field('rec-course-hint-text');
  const task = field('rec-course-content');
  const submitEvidence = () => task.click({target: {closest: () => ({dataset: {action: 'rnn_evidence'}})}});
  assert.match(hints.innerHTML, /先看橙色/);
  field('rec-rnn-last').value = '0.25';
  hint.click();
  assert.ok(hint.disabled && field('rec-course-reset').disabled);
  hint.click();
  submitEvidence();
  assert.equal(hintRequests, 1);
  assert.deepEqual(submissions, []);
  releasesHint();
  await tick();
  assert.match(hints.innerHTML, /再看最后一行/);
  assert.equal(hint.disabled, false);

  submitEvidence();
  await tick();
  assert.equal(submissions[0].first_index, null);
  assert.equal(submissions[0].last_delta, 0.25);
  assert.equal(saved.stage, 2);
  assert.match(field('rec-course-error').textContent, /首个改变位置/);

  field('rec-first-index').value = '0';
  submitEvidence();
  await tick();
  assert.equal(submissions[1].first_index, 0);
  assert.match(task.innerHTML, /data-action="run_gated"/);
  assert.equal(field('rec-course-error').hidden, true);
}

run().then(() => console.log('Recurrent evidence, hint restoration and interrupted submissions passed.'))
  .catch(error => { console.error(error); process.exitCode = 1; });
