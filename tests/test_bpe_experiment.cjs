const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const word2vec=process.argv.includes('--word2vec');
const source=fs.readFileSync(word2vec?'web/word2vec-experiment.js':'web/bpe-experiment.js','utf8').replaceAll('w2v-course','bpe-course');
const code=source.slice(source.indexOf('  function setBusy('),source.indexOf(word2vec?"  $('bpe-course-content').addEventListener":"  document.querySelectorAll('[data-card]')",source.indexOf('  function setBusy(')));
function setup(){
  const elements=new Map();
  const $=id=>{if(!elements.has(id))elements.set(id,{value:'保留我的解释',hidden:true,disabled:false,scrollIntoView(){}});return elements.get(id)};
  const buttons=[{disabled:false},{disabled:false}];
  const ctx={$,state:{stage:4,hints:{'4':1}},busy:false,hints:Array.from({length:8},()=>['线索一','线索二','线索三']),document:{querySelectorAll:()=>buttons},window:{NLPLearning:{busy(){},focusHeading(){}}},render(){},renderCoachContext(){}};
  vm.createContext(ctx);vm.runInContext(code,ctx);return {ctx,$,buttons};
}
(async()=>{
  const {ctx,$,buttons}=setup();
  ctx.renderHints();assert.equal($('bpe-course-hint-text').textContent,'1. 线索一');
  let release,calls=0;
  ctx.fetch=()=>{calls++;return new Promise(resolve=>{release=resolve})};
  const pending=ctx.requestHint();
  assert.ok(buttons.every(b=>b.disabled));
  await ctx.requestHint();await ctx.send({action:'explain'});
  assert.equal(calls,1,'hint must exclude repeated hints and stage submissions');
  release({ok:true,json:async()=>({stage:4,hints:{'4':2}})});await pending;
  assert.equal(ctx.busy,false);assert.ok(buttons.every(b=>!b.disabled));
  assert.equal($('bpe-course-hint-text').textContent,'1. 线索一\n2. 线索二');
  assert.equal($('student-draft').value,'保留我的解释');
  ctx.fetch=async()=>{throw Error('网络断开')};await ctx.requestHint();
  assert.equal($('bpe-course-error').textContent,'网络断开');assert.equal(ctx.busy,false);
  assert.equal(ctx.state.hints['4'],2);
  ctx.fetch=async()=>({ok:false,json:async()=>({error:'请重新登录'})});await ctx.requestHint();
  assert.equal($('bpe-course-error').textContent,'请重新登录');
  ctx.state.hints['4']=3;ctx.renderHints();assert.equal($('bpe-course-hint').disabled,true);
  ctx.fetch=()=>{throw Error('must not fetch after final hint')};await ctx.requestHint();
  ctx.state.stage=word2vec?9:8;ctx.renderHints();assert.equal($('bpe-course-hint').disabled,true);
  console.log((word2vec?'Word2Vec':'BPE')+' hint restoration, concurrency, failure recovery and completion guards passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
