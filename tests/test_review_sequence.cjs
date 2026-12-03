'use strict';
const assert = require('node:assert/strict');
const lessons = new Map();
global.window = {WhyLabReview:{register:lesson => lessons.set(lesson.id, lesson)}};
require('../web/review-sequence.js');
delete global.window;

function run(id, edits = {}) {
  const lesson = lessons.get(id);
  const defaults = Object.fromEntries(lesson.controls.map(c => [c.key, String(c.value)]));
  return lesson.compute({...defaults, ...edits});
}
function close(value, reference, epsilon = 0.000001) {
  assert.ok(Number.isFinite(value) && Math.abs(value-reference) <= epsilon, `${value} vs ${reference}`);
}
function metrics(result) { return Object.fromEntries(result.metrics); }

const textbook = metrics(run('ibm'));
close(textbook['指定对齐的联合概率'], 0.2744);
close(textbook['句子翻译概率'], 0.3068);
assert.equal(textbook['最优对齐'], '(1, 2)');
const uniform = metrics(run('ibm', {mode:'uniform'}));
close(uniform['指定对齐的联合概率'], 0.56/9);
close(uniform['句子翻译概率'], 0.1);
assert.equal(metrics(run('ibm',{mode:'swapped'}))['最优对齐'], '(2, 1)');
for (const mode of ['uniform','positional','swapped']) {
  let total = 0;
  for (let first=0; first<3; first++) for (let second=0; second<3; second++) {
    const result = run('ibm',{mode, first:String(first), second:String(second)});
    total += metrics(result)['指定对齐的联合概率'];
  }
  close(total, metrics(run('ibm',{mode}))['句子翻译概率'], 0.000005);
}

const hmm = run('hmm-posterior');
close(metrics(hmm)['前向 P(观测)'], 0.0591);
close(metrics(hmm)['后向 P(观测)'], 0.0591);
close(metrics(hmm)['最优路径联合概率'], 0.036288);
close(hmm.panels[0].rows[1][2], 0.895431);
const repeated = run('hmm-posterior', {sentence:'repeated'});
assert.match(repeated.summary, /V → N → N；整句 Viterbi 回溯得到 V → N → V/);
assert.deepEqual(repeated.panels[0].path.selected, [1,0,0]);
const hmmViews = lessons.get('hmm-posterior').controls.find(c => c.key === 'view').options;
assert.deepEqual(hmmViews.map(([value]) => value), ['posterior','forward','backward','em']);
for (const sentence of ['book','repeated','reversed']) for (let step = 1; step <= 13; step++) {
  const emission = String(step / 20);
  const post = run('hmm-posterior', {sentence, emission});
  assert.equal(metrics(post)['前向 P(观测)'], metrics(post)['后向 P(观测)']);
  const posterior = post.panels[0];
  assert.equal(posterior.path.kind, 'marginals');
  posterior.rows.forEach(([, n, v], i) => {
    close(n+v, 1);
    close([n,v][posterior.path.selected[i]], Math.max(n,v));
  });
  for (const view of ['forward','backward']) {
    const panel = run('hmm-posterior', {sentence, emission, view}).panels[0];
    assert.equal(panel.path, undefined);
    const grid = panel.rows;
    assert.ok(grid.flatMap(row => row.slice(1)).every(n => Number.isFinite(n) && n >= 0 && n <= 1));
  }
  const fit = run('hmm-posterior', {sentence, emission, view:'em'});
  assert.ok(metrics(fit)['一次 EM 后 P(观测)'] >= metrics(post)['前向 P(观测)']);
  for (const table of fit.panels.slice(0,2)) {
    table.rows.forEach(row => close(row.slice(1).reduce((s,v) => s+v, 0), 1, 0.000002));
  }
}

for (const mode of ['independent','memm','crf']) {
  const result = run('crf', {mode});
  const bars = result.panels[1].bars;
  assert.equal(bars.length, 8);
  assert.deepEqual(result.panels[0].path.starts, [0]);
  assert.equal(result.panels[1].barMax, 1);
  close(bars.reduce((s, [,p]) => s+p, 0), 1, 0.000005);
  assert.equal(bars[0][0], result.metrics[0][1]);
  result.panels[0].rows.forEach(([,b,i]) => close(b+i,1));
  // Without a transition feature the three factorizations agree on every path.
  assert.deepEqual(run('crf', {mode,transition:'0'}).panels[1].bars,
    run('crf', {mode:'independent',transition:'0'}).panels[1].bars);
}
assert.notDeepEqual(run('crf').panels[1].bars, run('crf', {mode:'memm'}).panels[1].bars);
assert.deepEqual(run('crf', {mode:'independent',transition:'0'}).panels[1].bars,
  run('crf', {mode:'independent',transition:'3'}).panels[1].bars);
assert.deepEqual(lessons.get('crf').controls.find(c => c.key === 'transition').when.mode, ['memm','crf']);
assert.ok(!run('crf', {mode:'independent'}).panels.some(p => p.title.includes('相邻标签转移')));

const booking = (edits) => metrics(run('dialogue', edits));
assert.equal(booking({})['当前动作'], '询问确认');
assert.equal(booking({mode:'fsa', accuracy:'0.95', cost:'5'})['当前动作'], '询问确认');
assert.equal(booking({mode:'mdp', scenario:'01'})['当前动作'], '出票至上海');
assert.equal(booking({mode:'pomdp', scenario:'01', accuracy:'0.95'})['当前动作'], '出票至上饶');
assert.equal(booking({mode:'pomdp', scenario:'01', accuracy:'0.95'})['此情境实际回报'], -8);
assert.equal(booking({mode:'pomdp', scenario:'11', accuracy:'0.95'})['此情境实际回报'], 10);
const tie = {scenario:'01', accuracy:'0.75', cost:'4.5'};
assert.equal(booking({...tie, mode:'pomdp'})['当前动作'], '出票至上饶');
assert.equal(booking({...tie, mode:'fsa'})['当前动作'], '询问确认');
assert.equal(booking({...tie, mode:'pomdp'})['该动作的期望回报'], booking({...tie, mode:'fsa'})['该动作的期望回报']);
assert.match(run('dialogue', {...tie, mode:'fsa'}).panels[1].note, /按固定流程询问确认/);
assert.match(run('dialogue', {...tie, mode:'pomdp'}).panels[1].note, /并列时直接出票/);
assert.deepEqual(lessons.get('dialogue').controls.find(c => c.key === 'accuracy').when.mode, ['pomdp','fsa']);
assert.ok(booking({mode:'pomdp', scenario:'00',accuracy:'0.8',cost:'5'})['该动作的期望回报'] >
          booking({mode:'fsa', scenario:'00',accuracy:'0.8',cost:'5'})['该动作的期望回报']);
console.log('IBM alignment, HMM forward/backward/EM, CRF normalization and dialogue policies passed.');
