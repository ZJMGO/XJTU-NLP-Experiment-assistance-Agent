const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('web/ngram-guide.js', 'utf8');
const submit = source.slice(source.indexOf('  async function submit(action)'), source.indexOf("  $('guide-reset').addEventListener"));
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
  console.log('N-gram submission guards and coach context passed (9 scenarios).');
})().catch(error => {console.error(error); process.exitCode=1;});
