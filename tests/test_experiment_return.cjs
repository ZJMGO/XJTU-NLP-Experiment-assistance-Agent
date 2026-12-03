const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const origin = 'http://127.0.0.1:8000';
const location = new URL('/experiment.html#/inlab', origin);
const documentEvents = {}, windowEvents = {};
const link = {
  target: new URL('/ngram.html?text=声音#ngram-probability', origin).href,
  changes: 0, hasAttribute: () => false,
  get href() { return this.target; },
  set href(value) { this.target = new URL(value, origin).href; this.changes++; }
};
const document = {
  querySelector: () => null,
  querySelectorAll: () => [link],
  addEventListener(type, handler) { documentEvents[type] = handler; }
};
const window = {
  WHYLAB_NAVIGATION: {
    // Destination selection is covered by test_model_navigation.cjs.
    withReturn(href) {
      const url = new URL(href);
      url.searchParams.set('return', location.pathname + location.hash);
      return url.pathname + url.search + url.hash;
    }
  },
  addEventListener(type, handler) { windowEvents[type] = handler; }
};
vm.runInNewContext(fs.readFileSync('web/experiment-return.js','utf8'), {document,window,location,URL});
const read = () => new URL(link.href);
assert.equal(read().searchParams.get('return'), '/experiment.html#/inlab');
assert.equal(read().searchParams.get('text'), '声音');
assert.equal(read().hash, '#ngram-probability');
location.hash = '#/report';
windowEvents.hashchange();
assert.equal(read().searchParams.get('return'), '/experiment.html#/report');
link.href = '/bpe.html';
documentEvents.contextmenu({target:{closest:()=>link}});
assert.equal(read().pathname, '/bpe.html');
assert.equal(read().searchParams.get('return'), '/experiment.html#/report');
const changes = link.changes;
documentEvents.pointerdown({target:{closest:()=>link}});
windowEvents.pageshow();
assert.equal(link.changes, changes, 'an up-to-date URL is left untouched');
// The same navigation script also runs on free workbenches that have no course.
function taskLink(model, url) {
  const location = new URL(url, origin);
  let added = null;
  const document = {
    querySelector: () => ({append(anchor) {added = anchor;}}),
    querySelectorAll: () => [], createElement: () => ({}), addEventListener() {},
  };
  const window = {WHYLAB_NAVIGATION:{model,withReturn:href=>href},addEventListener() {}};
  const context = {location, document, window, URL};
  vm.runInNewContext(fs.readFileSync('web/model-registry.js','utf8'), context);
  vm.runInNewContext(fs.readFileSync('web/experiment-return.js','utf8'), context);
  return added?.href;
}
assert.equal(taskLink('ngram', '/experiment.html?page=abc123#/report'), '/experiment-pages.html?id=abc123');
assert.equal(taskLink('gru', '/recurrent-experiment.html?model=gru'), '/experiment-pages.html?new=1&course=recurrent');
assert.equal(taskLink('hmm', '/applied-experiment.html?model=hmm'), '/experiment-pages.html?new=1&course=hmm');
assert.equal(taskLink('embedding', '/workbench.html?model=embedding'), undefined);
console.log('Experiment links follow the active view for clicks, context menus, copied URLs and history returns.');
