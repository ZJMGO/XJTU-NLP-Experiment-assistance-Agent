const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

test('导师每次发送读取当前实验，失败重试只继承成功的对话', async () => {
  const nodes = new Map();
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', append() {}, querySelector: node,
      addEventListener(type, handler) { this[type] = handler; },
    });
    return nodes.get(selector);
  }
  const dialog = Object.assign(node('dialog'), {
    setAttribute() {}, querySelectorAll() { return []; }, showModal() { this.open = true; },
  });
  const document = Object.assign(node('document'), {
    body: node('body'), dispatchEvent() {}, getElementById() { return null; },
    createElement(tag) { return tag === 'dialog' ? dialog : {append() {}}; },
  });
  const page = '/model-lab.html?topic=glove';
  let evidence = '共现次数为 2';
  const context = { read: () => ({page, title: 'GloVe', evidence}) };
  const requests = [];
  async function fetch(url, options) {
    if (url === '/api/agent/status') return {ok: true, json: async () => ({configured: true})};
    assert.equal(url, '/api/page-mentor');
    assert.equal(options.method, 'POST');
    requests.push(JSON.parse(options.body));
    if (requests.length === 1) return {ok: false, status: 503, json: async () => ({error: '暂时离线'})};
    return {ok: true, json: async () => ({reply: '检查共现矩阵', source: 'model'})};
  }
  runInNewContext(readFileSync('web/page-mentor.js', 'utf8'), {
    document, window: {WhyLabMentorContext: context, addEventListener() {}},
    location: {pathname: '/model-lab.html'}, fetch, CustomEvent: class {},
  });
  document.click({target: {closest: selector => selector === '[data-open-page-mentor]' && {}}});
  assert.equal(dialog.open, true);
  assert.equal(requests.length, 0);

  const question = node('textarea');
  const submit = () => node('form').submit({preventDefault() {}});
  evidence = '共现次数为 5';
  question.value = '为什么变了？';
  question.input();
  await submit();
  assert.equal(requests[0].evidence, evidence);
  assert.equal(node('.page-mentor-send').textContent, '重试');
  assert.equal(question.value, '为什么变了？');

  evidence = '共现次数为 7';
  await submit();
  assert.deepEqual(requests[1], {page, title: 'GloVe', evidence, message: '为什么变了？', history: []});
  question.value = '该看哪一项？';
  question.input();
  await submit();
  assert.deepEqual(requests[2].history, [
    {role: 'user', content: '为什么变了？'}, {role: 'assistant', content: '检查共现矩阵'},
  ]);
});
