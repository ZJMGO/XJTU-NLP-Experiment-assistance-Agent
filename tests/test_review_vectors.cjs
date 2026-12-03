/* Recompute the PDF's hand-calculation examples through the actual review cards. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const specs = new Map();
const library = fs.readFileSync(path.join(__dirname, '../web/review-vectors.js'), 'utf8');
vm.runInNewContext(library, {window:{WhyLabReview:{register:spec => specs.set(spec.id, spec)}}});

function run(id, changes = {}) {
  const spec = specs.get(id);
  const defaults = Object.fromEntries(spec.controls.map(control => [control.key, String(control.value)]));
  // Convert arrays and records from the browser VM into the test's realm.
  return JSON.parse(JSON.stringify(spec.compute({...defaults, ...changes})));
}
function near(actual, expected, tolerance = 0.0001) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${expected}, got ${actual}`);
}
function metric(result, key) {
  return result.metrics.find(([name]) => name === key)[1];
}
assert.equal(specs.size, 5);

const lm = run('nnlm'), indirect = run('nnlm', {direct:'off'});
const prediction = lm.panels[0].bars.map(([, p]) => p);
near(prediction.reduce((a,b) => a + b, 0), 1, 0.0003);
near(metric(lm, '交叉熵'), -Math.log(metric(lm, 'P(tea)')));
assert.equal(metric(lm, '参数个数') - metric(indirect, '参数个数'), 20);
assert.notDeepEqual(lm.panels[0].bars, run('nnlm', {context:'1'}).panels[0].bars);
assert.deepEqual(lm.panels[0].bars, run('nnlm', {target:'water'}).panels[0].bars);
assert.ok(indirect.panels[1].rows.every(row => row[2] === 0));

const tree = run('word2vec-objectives');
assert.deepEqual(tree.panels[0].rows.map(row => row[1]), [1, 0, 0]);
near(metric(tree, '目标词概率'), 0.2 * 0.6 * 0.25);
near(metric(tree, '负对数似然'), -Math.log(0.03));
near(tree.panels[1].bars.reduce((sum, [, p]) => sum + p, 0), 1, 0.0003);
assert.equal(run('word2vec-objectives', {output:'2'}).panels[0].rows.length, 1);
const negative = run('word2vec-objectives', {objective:'negative', output:'0'});
near(metric(negative, '损失之和'), -Math.log(0.8 * 0.5 * 0.75));
assert.deepEqual(negative.panels[0].rows.map(row => row[0]), ['w₁', 'w₃', 'w₅']);
const flat = run('word2vec-objectives', {objective:'full'});
near(flat.panels[0].bars.reduce((sum,[,p]) => sum + p, 0), 1, 0.0003);

const initial = run('glove', {epochs:'0'});
assert.equal(metric(initial, '初始加权损失'), metric(initial, '当前加权损失'));
const learned = run('glove', {epochs:'100'});
assert.ok(metric(learned, '当前加权损失') < metric(initial, '当前加权损失') * 0.1);
assert.deepEqual(learned, run('glove', {epochs:'100'}));
const matrix = learned.panels[0].rows.map(row => row.slice(1));
assert.equal(matrix[4][2], 2);
assert.equal(matrix[4][3], 1);
for (let i = 0; i < matrix.length; i++) for (let j = 0; j < matrix.length; j++) {
  assert.equal(matrix[i][j], matrix[j][i]);
}
assert.equal(run('glove', {repeat:'3'}).panels[0].rows[4][4], 4);
for (const pair of ['0','1','2','3']) {
  const [counts, fits, projection] = run('glove', {pair}).panels;
  const [row, column] = counts.focusCell;
  const term = counts.rows[row][0];
  assert.equal(fits.rows[fits.focusRow][0], term + ' / ' + counts.columns[column]);
  assert.equal(projection.rows[projection.focusRow][0], term);
}
const projection = learned.panels[2].rows;
const hh = projection.reduce((sum,row) => sum + row[1] ** 2, 0);
const ii = projection.reduce((sum,row) => sum + row[2] ** 2, 0);
const hi = projection.reduce((sum,row) => sum + row[1] * row[2], 0);
const lambda = (hh + ii + Math.hypot(hh - ii, 2 * hi)) / 2;
near(projection.reduce((sum,row) => sum + row[3] ** 2, 0), lambda, 0.002);

const positive = run('knn'), negativeText = run('knn', {query:'2'});
near(metric(positive, 'NB 正面后验'), 16 / 17);
near(metric(positive, '布尔化 NB 正面后验'), 3 / 4);
near(metric(negativeText, 'NB 正面后验'), 1 / 17);
assert.equal(positive.panels[0].rows[0][2], 1);
assert.equal(run('knn', {k:'3'}).panels[0].rows.filter(row => row[3] === '计票').length, 3);
assert.ok(positive.panels[1].rows[3][1] > 0.5);
assert.ok(negativeText.panels[1].rows[3][1] < 0.5);
assert.ok(run('knn', {detail:'fast'}).panels[0].title.includes('词向量'));
for (const query of ['3','4']) for (const k of ['1','3']) {
  const result = run('knn', {query,k});
  const rows = result.panels[0].rows;
  assert.equal(rows[Number(k)-1][2], rows[Number(k)][2]);
  assert.notEqual(rows[Number(k)-1][1], rows[Number(k)][1]);
  assert.match(result.summary, /最后一票按训练文档顺序计入正面/);
}
assert.doesNotMatch(positive.summary, /最后一票/);
const maxent = run('linear-classifiers'), svm = run('linear-classifiers', {method:'svm'});
const margin = svm.panels[2].rows[0][2];
near(svm.panels[2].rows[0][3], Math.max(0, 1 - margin));
near(maxent.panels[2].rows[0][3], Math.log1p(Math.exp(-maxent.panels[2].rows[0][2])));
assert.equal(metric(maxent, '当前预测'), '正面');
assert.equal(metric(svm, '当前预测'), '正面');
assert.equal(metric(run('linear-classifiers', {positive:'1', negative:'2'}), '当前预测'), '负面');
assert.equal(metric(run('linear-classifiers', {positive:'1', negative:'1'}), '当前预测'), '边界');
assert.ok(metric(run('linear-classifiers', {penalty:'1'}), '当前分数 f(x)') < metric(maxent, '当前分数 f(x)'));
assert.ok(metric(run('linear-classifiers', {contradiction:'on'}), '当前分数 f(x)') < metric(maxent, '当前分数 f(x)'));
assert.notDeepEqual(maxent.panels[0].rows, svm.panels[0].rows);
for (const method of ['maxent','svm']) for (const positive of ['0','2','3']) for (const negative of ['0','1','3']) {
  const model = run('linear-classifiers', {method, positive, negative});
  const grid = model.panels[0], [row, col] = grid.focusCell;
  assert.equal(grid.rows[row][0], '坏 × ' + negative);
  assert.equal(grid.columns[col], '好 × ' + positive);
  assert.equal(grid.rows[row][col], metric(model, '当前分数 f(x)'));
}
console.log('NNLM paths, Huffman and negative-sampling losses, GloVe/SVD, KNN/NB/fastText and MaxEnt/SVM comparisons passed.');
