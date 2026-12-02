'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const topics = new Map();
vm.runInNewContext(fs.readFileSync('web/review-methods.js','utf8'), {window:{WhyLabReview:{register:t => topics.set(t.id,t)}}});
const topic = topics.get('ngram-context');
for (const [method] of topic.controls[0].options) {
  for (const [example] of topic.controls[1].options) {
    for (const alpha of ['0','0.25','2']) {
      const result = topic.compute({method,example,alpha});
      const scores = result.panels[0].bars.map(([,value]) => value);
      assert.ok(scores.every(p => p >= 0 && p <= 1));
      assert.ok(Math.abs(scores.reduce((a,b) => a+b,0)-1) < 3e-5);
    }
  }
}
const output = (method,example) => Object.fromEntries(topic.compute({method,example,alpha:'0'}).panels[0].bars);
assert.deepEqual(output('adjacent','0'),output('adjacent','1'));
assert.ok(output('topic','1')['上涨'] > output('topic','0')['上涨']);
assert.notDeepEqual(output('skip','4'),output('syntax','4'));
console.log('Review context models normalize over the same vocabulary and use their selected histories.');

const channel = topics.get('translation-channel');
for (const source of ['红茶','绿茶']) for (const unit of ['word','phrase']) for (const lm of ['on','off']) {
  const data = channel.compute({source,channel:unit,lm});
  const probabilities = data.panels[0].bars.map(([,p]) => p);
  assert.ok(Math.abs(probabilities.reduce((a,b) => a+b,0)-1) < 3e-6);
}
const best = unit => channel.compute({source:'红茶',channel:unit,lm:'off'}).metrics[1][1];
assert.equal(best('word'),'red tea');
assert.equal(best('phrase'),'black tea');
