const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('web/learning-state.js', 'utf8');
class Store {
  constructor() { this.data = new Map(); }
  get length() { return this.data.size; }
  key(i) { return [...this.data.keys()][i]; }
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { this.data.set(key, value); }
  removeItem(key) { this.data.delete(key); }
}
function page(user, localStorage, fetcher, document) {
  const context = {localStorage, AbortController, setTimeout, clearTimeout,
    window: {fetch: fetcher || (async () => ({ok: true, json: async () => ({user: {id: user}})}))},
    document: document || {createElement: () => ({dataset: {}, setAttribute() {}})}};
  vm.runInNewContext(source, context);
  return context.window.NLPLearning;
}
function form() {
  const text = {id: 'prediction', value: '', maxLength: 500, disabled: false, closest() {return null;}};
  const listeners = new Map();
  const notes = [];
  return {text, listeners, notes, isConnected: true,
    querySelector(selector) {return notes.find(n => selector.includes('learning-draft') ? 'learningDraftStatus' in n.dataset : 'learningRequestStatus' in n.dataset) || null;},
    querySelectorAll(selector) {return selector.startsWith('textarea') ? [text] : [text];},
    addEventListener(event, callback) {listeners.set(event, callback);},
    removeEventListener(event) {listeners.delete(event);},
    append(node) {notes.push(node);}, setAttribute() {}};
}
(async () => {
  const store = new Store();
  store.setItem('yuzheng-guided-report:bert', '{"prediction":"legacy private text"}');
  const alice = page('alice', store); await alice.ready;
  assert.equal(store.getItem('yuzheng-guided-report:bert'), null, 'unowned legacy text must not be assigned to the next user');
  alice.storage('workbench:bert').set({prediction: 'Alice only'});
  const bob = page('bob', store); await bob.ready;
  assert.equal(bob.storage('workbench:bert').get(), null, 'another account cannot read a draft');
  assert.equal(alice.storage('workbench:bert').get().prediction, 'Alice only');
  const current = form(); alice.bindDrafts('bert', current, 0, 'predict'); await Promise.resolve();
  current.text.value = 'My unsubmitted prediction'; current.listeners.get('input')();
  const reload = form(); alice.bindDrafts('bert', reload, 0, 'predict'); await Promise.resolve();
  assert.equal(reload.text.value, 'My unsubmitted prediction', 'refresh restores same-step text');
  const next = form(); alice.bindDrafts('bert', next, 1, 'run'); await Promise.resolve();
  assert.equal(next.text.value, '', 'a later task does not inherit old text');
  assert.equal(alice.storage('draft:bert:0:predict').get(), null, 'submitted-step drafts are removed');
  next.text.disabled = false; next.text.dataset = {};
  alice.busy(next, true); alice.busy(next, true); alice.busy(next, false);
  assert.equal(next.text.disabled, false, 'repeated busy updates preserve the original enabled state');
  bob.storage('embedding-reflections').set(['Bob only']);
  alice.clearLocalAccount();
  assert.equal(alice.storage('workbench:bert').get(), null);
  assert.equal(bob.storage('embedding-reflections').get()[0], 'Bob only', 'logout clears only the departing account');
  let release;
  const delayed = page('alice', store, () => new Promise(resolve => {release = resolve;}));
  const early = form(); delayed.bindDrafts('ngram', early, 0);
  early.text.value = 'Typed before identity loaded'; early.listeners.get('input')();
  release({ok: true, json: async () => ({user: {id: 'alice'}})}); await delayed.ready; await Promise.resolve();
  assert.equal(delayed.storage('draft:ngram:0:').get().prediction, 'Typed before identity loaded');
  const unavailable = page(null, new Store(), async () => ({ok: false})); await unavailable.ready;
  assert.equal(unavailable.storage('draft').set({private: 'text'}), false, 'anonymous drafts are never stored');
  const notices = [];
  const warningPage = page('alice', store, null, {readyState: 'complete',
    querySelector: () => ({before: note => notices.push(note)}),
    getElementById: id => notices.find(note => note.id === id),
    createElement: () => ({setAttribute() {}})});
  await warningPage.ready;
  warningPage.showWarning({storage_warning: '本节记录已恢复，请重新核对当前步骤。'});
  warningPage.showWarning({storage_warning: '本节记录已恢复，请重新核对当前步骤。'});
  assert.equal(notices.length, 1, 'recovery notices survive page content rendering without duplicate banners');
  assert.equal(notices[0].textContent, '本节记录已恢复，请重新核对当前步骤。');
  const timeout = page('alice', new Store(), (url, options) => url === '/api/auth/me'
    ? Promise.resolve({ok: true, json: async () => ({user: {id: 'alice'}})})
    : new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Error('aborted')))));
  await timeout.ready;
  await assert.rejects(timeout.fetch('/slow', {timeoutMs: 5}), /先重新读取进度/);
  console.log('Account isolation, draft restoration, step invalidation, logout cleanup, busy recovery and timeout feedback passed.');
})().catch(error => {console.error(error); process.exitCode = 1;});
