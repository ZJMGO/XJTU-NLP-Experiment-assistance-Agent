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
async function check(action, values, expectedRequests) {
  const fields = new Map();
  const requests = [];
  const element = id => {
    if (id.startsWith('#')) return null;
    if (!fields.has(id)) fields.set(id, {value: values[id] ?? '', hidden:true, focus(){}, scrollIntoView(){}});
    return fields.get(id);
  };
  const ctx = {busy:false, state:{stage:3}, hintLevel:0, agentSessionId:null, agentIdentity:null,
    $:element, document:{querySelector(){return null;},querySelectorAll(){return [];}},
    dataFor(){return {};},render(){},publish(){},matchMedia(){return {matches:true};},
    fetch:async (url, options) => {requests.push(JSON.parse(options.body));return {ok:true,json:async()=>({stage:4})};}};
  vm.createContext(ctx);
  vm.runInContext(submit + ';this.submit = submit;', ctx);
  await ctx.submit(action);
  assert.equal(requests.length, expectedRequests, action);
  if (!expectedRequests) assert.equal(element('guide-error').hidden, false);
}
(async () => {
  checkArchivedReport();
  await check('compare', {'guide-baseline-unseen':'0'}, 1);
  await check('compare', {}, 0);
  await check('evidence', {'guide-unseen':'0','guide-seen':'1','guide-probability':'0.005'}, 1);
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
