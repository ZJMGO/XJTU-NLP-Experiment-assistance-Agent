'use strict';
const assert = require('node:assert/strict');
const lessons = new Map();
global.window = {WhyLabReview:{register:lesson => lessons.set(lesson.id,lesson)}};
require('../web/review-knowledge.js');
delete global.window;

function compute(id, overrides) {
  const lesson = lessons.get(id);
  const defaults = Object.fromEntries(lesson.controls.map(c => [c.key, String(c.value)]));
  return lesson.compute({...defaults,...overrides});
}
function close(a,b,tolerance=0.00002) { assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`); }
const getMetrics = lesson => Object.fromEntries(lesson.metrics);
const knowledge = (mode,overrides={}) => compute('knowledge-models',{mode,...overrides});
const gpt = (mode,overrides={}) => compute('gpt-training',{mode,...overrides});

for (const mode of ['libert','sensebert','knowbert','kepler','ernie','kbert','colake','adapter']) {
  for (const context of ['tech','food','neutral']) {
    const a=knowledge(mode,{context,fact:'0'}), b=knowledge(mode,{context,fact:'1'});
    assert.ok(a.panels.length >= 2);
    // In K-Adapter the selected label is only used by the final loss.
    if (mode === 'adapter') assert.deepEqual(a.panels,b.panels);
    else assert.notDeepEqual(a.panels,b.panels);
    assert.equal(a.metrics[0][1], {tech:'苹果发布新机',food:'苹果切成薄片',neutral:'苹果就在这里'}[context]);
  }
}
for (const mode of ['libert','sensebert','kepler','ernie','adapter']) {
  assert.ok(knowledge(mode,{context:'tech',fact:'0'}).metrics.at(-1)[1] <
            knowledge(mode,{context:'tech',fact:'1'}).metrics.at(-1)[1]);
}
for (const mode of ['sensebert','knowbert','ernie']) {
  close(knowledge(mode).panels[0].bars.reduce((s,x)=>s+x[1],0),1);
}
const kTree=knowledge('kbert').panels[0].rows, coGraph=knowledge('colake').panels[0].rows;
assert.equal(kTree.length,5);
assert.deepEqual(kTree[0].slice(1),[1,1,1,1,1]);
assert.equal(kTree[2][4],0);
assert.equal(coGraph[0][3],0); // Category entity is only reachable via its relation node.
assert.equal(coGraph[1][3],1);
for (const mode of ['kbert','colake']) assert.equal(knowledge(mode,{branch:'remove'}).panels[0].rows.length,3);
const on=knowledge('adapter').panels[0].rows, off=knowledge('adapter',{factual:'off'}).panels[0].rows;
assert.deepEqual(on[0],off[0]);
assert.deepEqual(on[2],off[2]);
assert.notDeepEqual(on[3],off[3]);

assert.equal(getMetrics(gpt('zero'))['示例数'],0);
assert.deepEqual(gpt('few',{count:'0'}).panels[0].bars,gpt('zero').panels[0].bars);
for(const query of ['payment','shipping']) {
  assert.notEqual(getMetrics(gpt('few',{query,labels:'normal'}))['预测标签'],
                  getMetrics(gpt('few',{query,labels:'swap'}))['预测标签']);
}
const reward0=gpt('preference',{step:'0'});
close(getMetrics(reward0)['偏好交叉熵'],Math.log(2));
close(reward0.panels[0].bars[0][1],0.55);
assert.ok(getMetrics(gpt('preference'))['偏好交叉熵'] < getMetrics(reward0)['偏好交叉熵']);
assert.notEqual(getMetrics(gpt('chat',{turn:'provided'}))['策略偏向'],getMetrics(gpt('chat',{turn:'unknown'}))['策略偏向']);
assert.notEqual(getMetrics(gpt('preference',{preference:'reverse'}))['策略偏向'],getMetrics(gpt('preference'))['策略偏向']);
close(getMetrics(gpt('scale',{power:'0'}))['预测损失'],2.2);
close(getMetrics(gpt('scale',{power:'4',smallLoss:'1.85'}))['预测损失'],1.85);
close(getMetrics(gpt('scale',{power:'4',smallLoss:'2.00'}))['预测损失'],2);
assert.ok(getMetrics(gpt('scale',{power:'10'}))['预测损失']>1.5);
assert.equal(getMetrics(gpt('vision',{patches:'all',image:'0'}))['判断'],'横线');
assert.equal(getMetrics(gpt('vision',{patches:'all',image:'1'}))['判断'],'竖线');
assert.equal(getMetrics(gpt('vision',{patches:'center'}))['判断'],'两者并列');
assert.equal(getMetrics(gpt('vision',{patches:'none',hint:'vertical'}))['判断'],'竖线');
console.log('Knowledge mechanisms, contextual demonstrations, preference learning, scaling and multimodal evidence passed.');
