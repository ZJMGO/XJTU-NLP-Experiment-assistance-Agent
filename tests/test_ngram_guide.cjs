const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('web/ngram-guide.js', 'utf8');
const submit = source.slice(source.indexOf('  async function submit(action)'), source.indexOf("  $('guide-reset').addEventListener"));
function checkArchivedReport() {
  const fields = new Map(), events = {};
  const document = {
    getElementById(id) {
      if (!fields.has(id)) fields.set(id, {innerHTML:'', addEventListener(){}});
      return fields.get(id);
    },
    querySelectorAll(){ return []; },
    addEventListener(event, handler){ events[event] = handler; },
  };
  const window = {addEventListener(){}, matchMedia:()=>({matches:false}), scrollTo(){}};
  vm.runInNewContext(fs.readFileSync('web/experiment-workbench.js', 'utf8'), {document, window, location:{hash:'#/report'}});
  const state = {stage:8, reflection:'喜欢 <旧版> 报告', storage_warning:'旧版归档缺少运行证据。'};
  events['ngram-lesson-state']({detail:state});
  const report = document.getElementById('experiment-report');
  assert.ok(report.innerHTML.includes('喜欢 &lt;旧版&gt; 报告') && report.innerHTML.includes(state.storage_warning));
  assert.equal((fields.get('experiment-acceptance').innerHTML.match(/✓/g)||[]).length, 1);
  state.next_test = {question:'哪组数据合适？',change:'只改平滑',controls:'固定语料',measure:'测量困惑度'};
  events['ngram-lesson-state']({detail:state});
  for (const value of Object.values(state.next_test)) assert.ok(report.innerHTML.includes(value));
}
async function check(action, values, expectedRequests, rejected = false) {
  const fields = new Map(), requests = [];
  let focused, preceding, following;
  const element = id => {
    if (!fields.has(id)) fields.set(id, {
      value: values[id] ?? '', hidden: true,
      after(notice) { following = [id, notice]; },
      before(notice) { preceding = [id, notice]; },
      focus() { focused = id; }, scrollIntoView() {},
    });
    return fields.get(id);
  };
  const submitButton = element('submit');
  const ctx = {busy:false, state:{stage:3}, hintLevel:0, agentSessionId:null, agentIdentity:null,
    $:element, document:{querySelector(){return submitButton;},querySelectorAll(){return [];}},
    dataFor(){return {};},render(){},publish(){},matchMedia(){return {matches:true};},
    fetch:async (url, options) => {
      if (!options) return {ok:true, json:async()=>({stage:3})};
      requests.push(JSON.parse(options.body));
      return rejected ? {ok:false, json:async()=>({error:'概率与本次计数不符'})} : {ok:true, json:async()=>({stage:4})};
    }};
  vm.createContext(ctx);
  vm.runInContext(submit + ';this.submit = submit;', ctx);
  await ctx.submit(action);
  assert.equal(requests.length, expectedRequests, action);
  const notice = element('guide-error');
  if (!expectedRequests) {
    assert.equal(notice.hidden, false);
    assert.deepEqual(following, [focused, notice], 'missing-field prompt follows the focused input');
  }
  if (rejected) {
    assert.deepEqual(preceding, ['submit', notice], 'server rejection appears next to retry');
    assert.equal(focused, 'guide-error');
    for (const [field, value] of Object.entries(values)) assert.equal(element(field).value, value);
  }
}
(async () => {
  checkArchivedReport();
  await check('compare', {'guide-baseline-unseen':'0'}, 1);
  await check('compare', {}, 0);
  await check('evidence', {'guide-unseen':'0','guide-seen':'1','guide-probability':'0.005'}, 1);
  await check('evidence', {'guide-unseen':'4','guide-seen':'0','guide-probability':'0.2'}, 1, true);
  await check('evidence', {'guide-unseen':'0','guide-seen':'1'}, 0);
  await check('evidence', {'guide-probability':'0.005'}, 0);
  await check('finish', {'guide-transfer-index':'0'}, 1);
  await check('finish', {}, 0);
  const start = source.indexOf('  function coachMessage(');
  const end = source.indexOf('  async function coach()', start);
  const ctx = {}; vm.createContext(ctx); vm.runInContext(source.slice(start,end), ctx);
  const message = ctx.coachMessage('为什么？', {unseen:'我的解释', reflection:'我的记录'});
  assert.ok(message.includes('为什么？') && message.includes('我的解释') && message.includes('我的记录'));
  assert.equal(ctx.coachMessage('', {}), '');
  console.log('N-gram submission guards, coach context and archived reports passed.');
})().catch(error => {console.error(error); process.exitCode=1;});
