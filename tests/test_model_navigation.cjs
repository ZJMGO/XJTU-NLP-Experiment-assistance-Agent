/* Run shared navigation against real page headers without a browser dependency. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const decode = value => value.replace(/&(?:amp|lt|gt|quot|#39);/g, entity => ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[entity]));
const dataName = key => 'data-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());

// Only DOM mechanics are emulated here; navigation decisions run unchanged.
class Element {
  constructor(tag, ownerDocument) {
    this.tagName = tag.toUpperCase(); this.ownerDocument = ownerDocument;
    this.attributes = new Map(); this.childNodes = []; this.listeners = new Map();
    this.style = {setProperty(){}};
    this.dataset = new Proxy({}, {
      get: (_, key) => this.getAttribute(dataName(key)) ?? undefined,
      set: (_, key, value) => {this.setAttribute(dataName(key), value); return true;},
    });
    this.classList = {
      contains: name => this.className.split(/\s+/).includes(name),
      add: (...names) => {this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...names])].join(' ');},
      remove: (...names) => {this.className = this.className.split(/\s+/).filter(name => !names.includes(name)).join(' ');},
      toggle: (name, force) => {const add = force ?? !this.classList.contains(name); this.classList[add ? 'add' : 'remove'](name); return add;},
    };
  }
  get children() {return this.childNodes.filter(node => node instanceof Element);}
  get firstChild() {return this.childNodes[0] || null;}
  get parentElement() {return this.parentNode || null;}
  get className() {return this.getAttribute('class') || '';}
  set className(value) {this.setAttribute('class', value);}
  get id() {return this.getAttribute('id') || '';}
  set id(value) {this.setAttribute('id', value);}
  get href() {return new URL(this.getAttribute('href') || '', this.ownerDocument.baseURI).href;}
  set href(value) {this.setAttribute('href', value);}
  get src() {return new URL(this.getAttribute('src') || '', this.ownerDocument.baseURI).href;}
  set src(value) {this.setAttribute('src', value);}
  get hidden() {return this.attributes.has('hidden');}
  set hidden(value) {if (value) this.setAttribute('hidden', ''); else this.removeAttribute('hidden');}
  get textContent() {return this.childNodes.map(node => node instanceof Element ? node.textContent : node).join('');}
  set textContent(value) {this.replaceChildren(String(value));}
  set innerHTML(value) {this.replaceChildren(); parseHtml(value, this, this.ownerDocument);}
  setAttribute(name, value) {this.attributes.set(name, String(value));}
  getAttribute(name) {return this.attributes.get(name) ?? null;}
  hasAttribute(name) {return this.attributes.has(name);}
  removeAttribute(name) {this.attributes.delete(name);}
  append(...nodes) {for (const node of nodes) this.insertBefore(node, null);}
  appendChild(node) {this.append(node); return node;}
  prepend(...nodes) {for (const node of [...nodes].reverse()) this.insertBefore(node, this.firstChild);}
  insertBefore(node, target) {
    if (node instanceof Element) {node.remove(); node.parentNode = this;}
    const index = target === null ? this.childNodes.length : this.childNodes.indexOf(target);
    assert.ok(index >= 0, 'insertBefore target belongs to parent'); this.childNodes.splice(index, 0, node); return node;
  }
  replaceChildren(...nodes) {for (const node of [...this.children]) node.remove(); this.childNodes = []; this.append(...nodes);}
  after(node) {const parent = this.parentNode; const next = parent.childNodes[parent.childNodes.indexOf(this) + 1] || null; parent.insertBefore(node, next);}
  remove() {if (this.parentNode) {const parent = this.parentNode; parent.childNodes.splice(parent.childNodes.indexOf(this), 1); this.parentNode = null;}}
  contains(node) {return node === this || this.children.some(child => child.contains(node));}
  matches(selector) {return selector.split(',').some(part => matches(this, part.trim(), this));}
  closest(selector) {return this.matches(selector) ? this : this.parentNode?.closest(selector) || null;}
  querySelector(selector) {return this.querySelectorAll(selector)[0] || null;}
  querySelectorAll(selector) {
    const descendants = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]);
    return descendants.filter(node => selector.split(',').some(part => matches(node, part.trim(), this)));
  }
  getBoundingClientRect() {return {height:120, bottom:120};}
  addEventListener(name, listener) {if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(listener);}
  dispatch(name, event = {}) {for (const listener of this.listeners.get(name) || []) listener({target:this, ...event});}
  focus() {this.ownerDocument.activeElement = this;}
}

function matches(element, selector, scope) {
  const relation = /^(.*?)(\s*>\s*|\s+)([^ >]+)$/.exec(selector);
  if (relation) {
    if (!matches(element, relation[3], scope)) return false;
    if (relation[2].includes('>')) return !!element.parentNode && matches(element.parentNode, relation[1], scope);
    for (let parent = element.parentNode; parent; parent = parent.parentNode) if (matches(parent, relation[1], scope)) return true;
    return false;
  }
  if (selector === ':scope') return element === scope;
  const not = /:not\(([^)]+)\)/.exec(selector);
  if (not) {if (matches(element, not[1], scope)) return false; selector = selector.replace(not[0], '');}
  if (selector.includes(':disabled')) {if (!element.hasAttribute('disabled')) return false; selector = selector.replace(':disabled', '');}
  if (selector.includes(':first-of-type')) {
    if (element.parentNode?.children.find(node => node.tagName === element.tagName) !== element) return false;
    selector = selector.replace(':first-of-type', '');
  }
  const attributes = [...selector.matchAll(/\[([\w-]+)(?:([*^$]?=)["']?([^\]"']*)["']?)?\]/g)];
  selector = selector.replace(/\[[^\]]*\]/g, '');
  for (const [, name, op, value] of attributes) {
    const actual = element.getAttribute(name); if (actual === null) return false;
    if (op === '=' && actual !== value || op === '^=' && !actual.startsWith(value) || op === '$=' && !actual.endsWith(value) || op === '*=' && !actual.includes(value)) return false;
  }
  const tag = /^[\w-]+/.exec(selector)?.[0];
  if (tag && element.tagName !== tag.toUpperCase()) return false;
  const id = /#([\w-]+)/.exec(selector)?.[1];
  if (id && element.id !== id) return false;
  return [...selector.matchAll(/\.([\w-]+)/g)].every(([, name]) => element.classList.contains(name));
}

function parseHtml(source, parent, document) {
  const stack = [parent], voidTags = new Set(['AREA','BASE','BR','COL','EMBED','HR','IMG','INPUT','LINK','META','PARAM','SOURCE','TRACK','WBR']);
  for (const token of source.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('<!--') || token.startsWith('<!')) continue;
    if (token.startsWith('</')) {if (stack.length > 1) stack.pop(); continue;}
    if (token.startsWith('<')) {
      const tag = /^<([\w-]+)/.exec(token)?.[1]; if (!tag) continue;
      const node = new Element(tag, document);
      for (const [, name, quoted, single, plain] of token.slice(tag.length + 1).matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) node.setAttribute(name, decode(quoted ?? single ?? plain ?? ''));
      stack.at(-1).append(node); if (!voidTags.has(node.tagName) && !token.endsWith('/>')) stack.push(node);
    } else stack.at(-1).append(decode(token));
  }
}

function page(url, {signedIn = false} = {}) {
  const location = new URL(url, 'http://127.0.0.1:8000');
  const filename = location.pathname === '/' ? 'index.html' : location.pathname.slice(1);
  const source = fs.readFileSync('web/' + filename, 'utf8');
  const document = new Element('document'); document.ownerDocument = document; document.baseURI = location.href;
  document.documentElement = new Element('html', document); document.append(document.documentElement);
  document.head = new Element('head', document); document.body = new Element('body', document);
  document.documentElement.append(document.head, document.body);
  document.createElement = tag => new Element(tag, document);
  document.getElementById = id => document.querySelector('#' + id);
  parseHtml(source.match(/<header\b[\s\S]*?<\/header>/i)?.[0] || '', document.body, document);
  document.body.append(document.createElement('main'));
  if (signedIn) {
    const session = document.createElement('div'); session.className = 'session-control'; session.textContent = '学生 · 剩余 20 次 · 退出';
    (document.querySelector('header nav') || document.querySelector('header')).append(session);
  }
  const window = {location, addEventListener(){}};
  const context = {window, location, document, URL, URLSearchParams, ResizeObserver:class {observe(){}}, MutationObserver:class {observe(){}}, requestAnimationFrame: callback => callback()};
  vm.createContext(context);
  for (const script of ['model-registry.js','brand-config.js','model-navigation.js','course-map.js']) vm.runInContext(fs.readFileSync('web/' + script, 'utf8'), context, {filename:script});
  return {document, location, header:document.querySelector('header'), window, context};
}

const links = (root, selector) => root.querySelectorAll(selector).map(link => ({label:link.textContent.trim(), href:link.getAttribute('href')}));
const globalLinks = [
  {label:'课程实验',href:'/experiments.html'}, {label:'模型目录',href:'/models.html'}, {label:'实验档案',href:'/portfolio.html'},
];
const models = [
  ['transformer','/','/workbench.html?model=transformer','/transformer-experiment.html'],
  ['rnn','/rnn-explainer.html','/rnn.html','/recurrent-experiment.html'],
  ['lstm','/lstm.html','/workbench.html?model=lstm','/recurrent-experiment.html?model=lstm'],
  ['gru','/gru.html','/workbench.html?model=gru','/recurrent-experiment.html?model=gru'],
  ['ngram','/ngram.html','/experiment.html'],
  ['bpe','/bpe.html','/workbench.html?model=bpe','/bpe-experiment.html'],
  ['embedding','/embedding.html','/workbench.html?model=embedding'],
  ['word2vec','/word2vec.html','/workbench.html?model=word2vec','/word2vec-experiment.html'],
  ['bert','/bert.html','/workbench.html?model=bert','/bert-experiment.html'],
  ['grammar','/grammar.html','/workbench.html?model=grammar'],
  ['hmm','/hmm.html','/applied-experiment.html?model=hmm'],
  ['text-classifier','/text-classifier.html','/applied-experiment.html?model=text-classifier'],
  ['decoder','/decoder.html','/applied-experiment.html?model=decoder'],
  ['pcfg','/pcfg.html','/applied-experiment.html?model=pcfg'],
];

const routeRecords = models.map(([id, explanation, guide, course]) => ({id, explanation, guide, course}));
const {window:registry} = page('/models.html');
const labs = Array.from(registry.YUZHENG_MODEL_LABS);
const labPaths = labs.map(lab => lab.href);
const surfacePages = new Set([...models.flatMap(([, ...routes]) => routes), ...labPaths].map(href => {
  const pathname = new URL(href, 'http://localhost').pathname;
  return pathname === '/' ? 'index.html' : pathname.slice(1);
}));
for (const filename of surfacePages) {
  const source = fs.readFileSync('web/' + filename, 'utf8');
  assert.match(source, /<main\b[^>]*class="[^"]*\bmodel-surface\b/, filename);
  assert.match(source, /href="\/model-surface\.css\?v=\d+"/, filename);
}
function checkMentorEntry(document) {
  const entries = document.querySelectorAll('[data-open-page-mentor]');
  assert.equal(entries.length, 1, document.baseURI);
  assert.equal(entries[0].getAttribute('aria-haspopup'), 'dialog');
  assert.equal(entries[0].getAttribute('aria-controls'), 'page-mentor-dialog');
  assert.equal(entries[0].textContent, 'WhyLab 导师');
  assert.ok(entries[0].closest('.course-picker'));
}
const subjects = Array.from(registry.YUZHENG_MODEL_SUBJECTS);
const coreIds = new Set(routeRecords.map(model => model.id));
assert.equal(labs.length, 19);
assert.equal(new Set(labPaths).size, labs.length);
for (const lab of labs) {
  assert.ok(subjects.some(subject => subject.id === lab.subject));
  assert.ok(lab.related.every(id => coreIds.has(id)));
}
function unwrapped(href) {
  const url = new URL(href, 'http://localhost');
  url.searchParams.delete('return');
  return url.pathname + url.search + url.hash;
}
for (const [id, ...urls] of models) {
  let expectedVersions;
  for (const url of urls) {
    const {header, document} = page(url);
    checkMentorEntry(document);
    assert.deepEqual(links(header, '.model-global-links a'), globalLinks, `${url}: complete global links in stable positions`);
    const subject = subjects.find(group => group.models.includes(id));
    assert.equal(links(document, '.model-location a').at(-1).href, '/models.html#subject-' + subject.id);
    const versions = links(header, 'a[data-model-version-link]');
    if (expectedVersions) assert.deepEqual(versions, expectedVersions, `${id}: explanation, guidance and training retain identical version entries`);
    else expectedVersions = versions;
    assert.equal(header.querySelectorAll('.model-page-links [aria-current="page"]').length, 1, `${url}: current version is unambiguous`);
    assert.equal(header.querySelectorAll('a[href^="#"]').length, 0, `${url}: no duplicate top section anchors`);
    const toggle = document.getElementById('course-picker-toggle'), panel = document.getElementById('course-picker-panel');
    assert.ok(toggle && panel, `${url}: experiment selector restored`);
    assert.equal(document.querySelectorAll('a.course-picker-card').length, routeRecords.length + labs.length, `${url}: all models selectable`);
    assert.equal(panel.hidden, true); toggle.dispatch('click'); assert.equal(panel.hidden, false); document.dispatch('keydown', {key:'Escape'}); assert.equal(panel.hidden, true);
    const selected = document.querySelector('a.course-picker-card[aria-current="page"]');
    assert.equal(Boolean(selected), url === urls[0], `${url}: only the actual landing page is marked current`);
    const destinations = links(document, 'a.course-picker-card').map(link => unwrapped(link.href)).sort();
    const expectedDestinations = routeRecords.map(model => model.explanation).concat(labPaths).sort();
    assert.deepEqual(destinations, expectedDestinations, `${url}: model picker destinations stay the same from every page`);
  }
}

for (const url of ['/models.html','/experiments.html','/portfolio.html','/experiment-pages.html', '/admin.html']) {
  const {header, document} = page(url);
  checkMentorEntry(document);
  assert.deepEqual(links(header, '.model-global-links a'), globalLinks);
  assert.ok(document.getElementById('course-picker-toggle'), `${url}: selector also available from catalogs`);
  assert.deepEqual(
    links(document, 'a.course-picker-card').map(link => link.href).sort(),
    routeRecords.map(model => model.explanation).concat(labPaths).sort(),
    `${url}: catalog selection opens the appropriate explanation or experiment`,
  );
}

for (const lab of labs) {
  const {header,document} = page(lab.href);
  checkMentorEntry(document);
  assert.equal(links(document, '.model-location a').at(-1).href, '/models.html#subject-' + lab.subject);
  for (const {href} of links(header, '.model-page-links a')) {
    assert.ok(fs.readFileSync('web/model-lab.html', 'utf8').includes('id="' + href.slice(1) + '"'));
  }
  assert.deepEqual(links(header, '.model-page-links a').map(link => link.label), ['实验条件','计算结果']);
  assert.deepEqual(links(header, '.model-global-links a'), globalLinks);
  assert.equal(header.querySelector('.model-topbar-brand').getAttribute('href'), '/models.html');
  assert.equal(document.querySelector('a.course-picker-card[aria-current="page"]').getAttribute('href'), lab.href);
  for (const id of lab.related) {
    const route = routeRecords.find(model => model.id === id);
    assert.ok(links(page(route.explanation).header, '.model-related-list a').some(link => link.href === lab.href));
    const origin = route.guide + '#/guide';
    const direct = page(origin);
    const link = links(direct.header, '.model-related-list a').find(item => unwrapped(item.href) === lab.href);
    assert.equal(new URL(link.href, 'http://localhost').searchParams.get('return'), origin);
    const target = page(link.href);
    assert.equal(target.window.WHYLAB_NAVIGATION.returnHref, origin);
    assert.ok(links(target.header, '.model-page-links a').some(a => a.href === origin && a.label === '返回当前实验'));
    const next = target.window.WHYLAB_NAVIGATION.withReturn(route.explanation);
    assert.equal(page(next).window.WHYLAB_NAVIGATION.returnHref, origin);
  }
}
const unrelated = '/model-lab.html?topic=ibm&return=' + encodeURIComponent('/workbench.html?model=lstm');
assert.equal(page(unrelated).window.WHYLAB_NAVIGATION.returnHref, null);

const pickerPage = page('/bert.html');
const pickerToggle = pickerPage.document.getElementById('course-picker-toggle');
const pickerPanel = pickerPage.document.getElementById('course-picker-panel');
pickerToggle.dispatch('click');
const currentCard = pickerPanel.querySelector('a.course-picker-card[aria-current="page"]');
assert.equal(pickerPage.document.activeElement, currentCard, 'opening the picker starts at the current model');
let prevented = false;
currentCard.dispatch('click', {preventDefault(){prevented = true;}});
assert.equal(prevented, true, 'selecting the current model keeps the page in place');
assert.equal(pickerPanel.hidden, true, 'current model selection closes the picker');
assert.equal(pickerPage.document.activeElement, pickerToggle, 'closing the current model returns focus to the visible toggle');
pickerToggle.dispatch('click');
pickerPanel.querySelector('.course-picker-close').dispatch('click');
assert.equal(pickerPage.document.activeElement, pickerToggle, 'close button returns focus to the toggle');
pickerToggle.dispatch('click');
pickerPage.header.querySelector('[data-open-page-mentor]').dispatch('click');
assert.equal(pickerPanel.hidden, true, 'opening the tutor dismisses the experiment selector');
const menu = pickerPage.header.querySelector('.model-menu-toggle');
const picker = pickerToggle.closest('.course-picker');
assert.ok(pickerPage.header.children.indexOf(menu) < pickerPage.header.children.indexOf(picker), 'expanded controls follow the mobile menu in tab order');
menu.dispatch('click');
pickerToggle.dispatch('click');
pickerPage.header.dispatch('keydown', {key:'Escape'});
pickerPage.document.dispatch('keydown', {key:'Escape'});
assert.equal(pickerPanel.hidden, true);
assert.equal(menu.getAttribute('aria-expanded'), 'true', 'Escape closes only the inner picker');
assert.equal(pickerPage.document.activeElement, pickerToggle);
pickerPage.header.dispatch('keydown', {key:'Escape'});
assert.equal(pickerPage.document.activeElement, menu);
assert.equal(menu.getAttribute('aria-expanded'), 'false');
pickerToggle.dispatch('click');
picker.dispatch('focusout', {relatedTarget:currentCard});
assert.equal(pickerPanel.hidden, false);
picker.dispatch('focusout', {relatedTarget:pickerToggle});
assert.equal(pickerPanel.hidden, false, 'moving to the toggle keeps the picker open');
picker.dispatch('focusout', {relatedTarget:pickerPage.header.querySelector('[data-open-page-mentor]')});
assert.equal(pickerPanel.hidden, true, 'tabbing to the adjacent tutor dismisses the panel');
pickerToggle.dispatch('click');
picker.dispatch('focusout', {relatedTarget:menu});
assert.equal(pickerPanel.hidden, true, 'tabbing outside dismisses the non-modal picker');

const returned = page('/bert.html?return=' + encodeURIComponent('/workbench.html?model=bert#/evidence'));
assert.deepEqual(links(returned.header, '.model-global-links a'), globalLinks, 'return context must not remove navigation');
assert.ok(links(returned.header, '.model-page-links a').some(link => link.href === '/workbench.html?model=bert#/evidence'), 'return retains experiment step');
for (const destination of ['https://example.com/workbench.html?model=bert','//example.com/workbench.html','javascript:alert(1)','/admin.html','/workbench.html?model=lstm']) {
  const {header} = page('/bert.html?return=' + encodeURIComponent(destination));
  assert.ok(!links(header, '.model-page-links a').some(link => link.href === destination), 'unsafe or unrelated return path ignored');
}

const appliedReturn = '/applied-experiment.html?model=hmm#/inlab';
const appliedReturned = page('/hmm.html?return=' + encodeURIComponent(appliedReturn));
assert.equal(appliedReturned.window.WHYLAB_NAVIGATION.returnHref, appliedReturn);
assert.equal(page('/pcfg.html?return=' + encodeURIComponent(appliedReturn)).window.WHYLAB_NAVIGATION.returnHref, null);

const transformer = page('/');
assert.deepEqual(links(page('/index.html').header, '.model-page-links a'), links(transformer.header, '.model-page-links a'), 'index alias keeps Transformer navigation');
assert.deepEqual(
  links(transformer.header, 'a[data-model-version-link]').map(link => link.label),
  ['原理讲解', '实验指导', '课程训练'],
  'Transformer exposes only the current explanation, guidance and course training pages',
);
assert.ok(!links(transformer.header, '.model-page-links a').some(link => link.label.includes('旧版')), 'Transformer navigation removes legacy page entries');
const signedIn = page('/workbench.html?model=bert', {signedIn:true});
assert.equal(signedIn.header.querySelectorAll('.session-control').length, 1, 'account control survives normalization');
assert.equal(signedIn.header.querySelector('.session-control').parentElement, signedIn.header, 'account control occupies shared header slot');
const bridge = signedIn.document.getElementById('workbench-model');
assert.ok(bridge && bridge.closest('.workbench-model-picker').hidden, 'native workbench model state remains available without duplicate selection UI');
console.log('Shared navigation preserves model selection, page parity, return context and historical Transformer links.');

async function checkLogout(withLearningState, finalStatus) {
  const {context, header, window} = page('/bert.html');
  const draft = 'nlp-learning:' + encodeURIComponent('学生/01') + ':draft:bert';
  const other = 'nlp-learning:other:draft:bert';
  const drafts = new Map([[draft, '我的草稿'], [other, '其他账号的草稿']]);
  let requests = 0, finishRequest, destination;
  const fetch = async (url, options) => {
    if (url === '/api/auth/me') return {ok:true, json:async () => ({user:{id:'学生/01', username:'学生'}})};
    assert.equal(url, '/api/auth/logout');
    assert.equal(options.method, 'POST');
    requests++;
    return new Promise((resolve, reject) => { finishRequest = status => status
      ? resolve({ok:status === 200, status}) : reject(new Error('offline')); });
  };
  Object.assign(context, {fetch, AbortController, AbortSignal, setTimeout, clearTimeout, localStorage:{
    get length() { return drafts.size; },
    key:index => Array.from(drafts.keys())[index],
    removeItem:key => drafts.delete(key),
  }});
  context.location.replace = href => {destination = href;};
  window.fetch = fetch;
  if (withLearningState) vm.runInContext(fs.readFileSync('web/learning-state.js', 'utf8'), context);
  vm.runInContext(fs.readFileSync('web/session.js', 'utf8'), context);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  const logout = header.querySelector('.session-control button');
  const feedback = header.querySelector('.session-control [role="status"]');
  for (const [index, status] of [503, 0, finalStatus].entries()) {
    logout.dispatch('click');
    logout.dispatch('click');
    assert.equal(requests, index + 1, 'repeated clicks share the pending request');
    assert.equal(drafts.has(draft), true, 'retain the draft pending confirmation');
    finishRequest(status);
    await settle();
    if (index < 2) {
      assert.equal(destination, undefined);
      assert.equal(drafts.has(draft), true);
      assert.match(feedback.textContent, /草稿已保留/);
      assert.notEqual(logout.getAttribute('aria-disabled'), 'true', 'logout can be retried');
    }
  }
  assert.equal(destination, '/login.html');
  assert.equal(drafts.has(draft), false);
  assert.equal(drafts.has(other), true);
}
Promise.all([checkLogout(true, 200), checkLogout(false, 401)]).then(() => {
  console.log('Logout retains account drafts through server and network failures, including retries.');
}).catch(error => {console.error(error); process.exitCode = 1;});
