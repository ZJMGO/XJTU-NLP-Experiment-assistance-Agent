/* Small independent checks of segmentation, state direction and target visibility. */
const assert = require('node:assert/strict');
const models = new Map();
global.window = {WhyLabReview:{register:model => models.set(model.id, model)}};
require('../web/review-architectures.js');

function compute(id, overrides = {}) {
  const model = models.get(id);
  const defaults = Object.fromEntries(model.controls.map(control => [control.key, String(control.value)]));
  return model.compute({...defaults, ...overrides});
}
const metric = (result, label) => Object.fromEntries(result.metrics)[label];
const close = (actual, expected, tolerance = 0.00002) => assert.ok(Math.abs(actual - expected) <= tolerance, String(actual) + ' vs ' + expected);

const tokenizerMethods = models.get('tokenizers').controls.find(control => control.key === 'algorithm');
assert.deepEqual(tokenizerMethods.options.map(([value]) => value), ['wordpiece', 'unigram']);
assert.equal(tokenizerMethods.value, 'wordpiece');
const wp = compute('tokenizers', {algorithm:'wordpiece', rounds:'0'});
assert.equal(wp.panels[0].rows[0][0], '计 + ##算');
assert.ok(wp.panels[0].rows.every((row,i,arr) => i === 0 || row[2] <= arr[i-1][2]));
assert.match(compute('tokenizers',{algorithm:'wordpiece',rounds:'1'}).summary,/计算 \/ ##语/);
const uni = compute('tokenizers',{algorithm:'unigram',rounds:'0'});
const trimmed = compute('tokenizers',{algorithm:'unigram',rounds:'1'});
assert.equal(metric(trimmed,'词表大小'),metric(uni,'词表大小')-1);
close(metric(trimmed,'训练负对数似然'),uni.panels[0].rows[0][1]);
assert.match(trimmed.panels[1].steps[3], new RegExp(uni.panels[0].rows[0][0]));
assert.match(uni.summary,/计算 \/ 语音学/);
const pathP = Number(uni.panels[1].steps[1].split('：')[1]);
const marginal = Number(uni.panels[1].steps[2].split('：')[1]);
assert.ok(marginal >= pathP && pathP > 0 && marginal < 1);

for (const variant of ['rnn','lstm','peephole']) {
  const fruit = compute('recurrent-lm',{variant,example:'fruit',position:'3'});
  const product = compute('recurrent-lm',{variant,example:'product',position:'3'});
  assert.deepEqual(fruit.panels[0].bars,product.panels[0].bars);
  close(fruit.panels[0].bars.reduce((total, [,p]) => total+p,0),1,0.00006);
  const target = fruit.panels[0].bars.find(([word]) => word === '长在');
  close(target[1], metric(fruit,'目标词概率'));
  close(Math.exp(-metric(fruit,'交叉熵 −ln p')),target[1]);
}
const base = compute('recurrent-lm',{variant:'lstm'}).panels[1].rows;
const peephole = compute('recurrent-lm',{variant:'peephole'}).panels[1].rows;
assert.equal(base[0][1],peephole[0][1]); // initial cell is zero
assert.notEqual(base[0][3],peephole[0][3]); // output gate reads updated cell
assert.notEqual(base[1][2],peephole[1][2]);
for (const variant of ['bilstm','elmo']) {
  const result = compute('recurrent-lm',{variant,position:'3'});
  const [first,second] = result.panels.at(-1).rows;
  assert.equal(first[1],second[1]);
  assert.equal(first[2],second[2]);
  assert.notEqual(first[3],second[3]);
}
const mixed = compute('recurrent-lm',{variant:'elmo',position:'3'}).panels[1].rows;
for (const column of [1,2]) close(mixed[3][column],mixed.slice(0,3).reduce((acc,row) => acc+row[column]*row[3],0));

const mask = m => m.panels[0].rows.map(row => row.slice(1));
assert.ok(mask(compute('pretraining',{architecture:'bert'})).flat().every(cell=>cell===1));
const gpt = mask(compute('pretraining',{architecture:'gpt'}));
gpt.forEach((row,i) => row.forEach((value,j) => assert.equal(value,Number(j<=i))));
const prefixResult = compute('pretraining',{architecture:'prefix',focus:'2'});
assert.equal(prefixResult.panels[0].focusRow,1);
const prefix = mask(prefixResult);
assert.deepEqual(prefix[0],[1,1,0,0,0]);
assert.deepEqual(prefix[1],[1,1,0,0,0]);
assert.deepEqual(prefix[2],[1,1,1,0,0]);
for (const [architecture,expected] of [['bart',6],['t5',5]]) {
  const result = compute('pretraining',{architecture,focus:'2'});
  assert.equal(metric(result,'编码器输入词元'),4);
  assert.equal(metric(result,'生成目标词元'),expected);
  assert.equal(mask(result).length,expected);
  assert.ok(mask(result).flat().every(cell => cell === 1));
  assert.equal(result.panels[2].rows[0].slice(1).reduce((a,b) => a+b),1);
  const target=result.panels[1].steps[3];
  if (architecture==='t5') assert.equal(target,'训练目标：<extra_id_0> · 小雨 · 落在 · <extra_id_1> · [EOS]');
  else assert.equal(target,'训练目标：春天 · 小雨 · 落在 · 嫩绿 · 树叶 · [EOS]');
}
console.log('Tokenizer training/segmentation, recurrence/ELMo and architecture mask/target checks passed.');

// Compare dynamic programming to an exhaustive independent calculation over 3^5 label sequences.
for (const encoder of ['bilstm','tiny-bert']) {
  for (const strength of ['0','1','3']) {
    const result=compute('contextual-crf',{encoder,strength}), actual=Object.fromEntries(result.metrics);
    const emissions=result.panels[1].rows.map(row=>row.slice(1,4));
    const transitions=result.panels[2].rows.map(row=>row.slice(1).map(v=>v==='禁止'?-Infinity:v));
    const paths=[];
    function enumerate(path,score) {
      const t=path.length;
      if(t===emissions.length) {paths.push({path,score}); return;}
      for(let label=0;label<3;label++) {
        const extra=t ? transitions[path.at(-1)][label] : label===2 ? -Infinity : 0;
        if(Number.isFinite(extra)) enumerate([...path,label],score+extra+emissions[t][label]);
      }
    }
    enumerate([],0);
    const z=paths.reduce((s,p)=>s+Math.exp(p.score),0), best=Math.max(...paths.map(p=>p.score));
    close(actual['句级 log Z'],Math.log(z),0.00004);
    close(actual['最优路径得分'],best,0.00004);
    const labels=result.panels[0].rows.map(row=>['O','B','I'].indexOf(row[4]));
    const lattice=result.panels[0].path;
    assert.deepEqual(lattice.selected,labels);
    assert.deepEqual(lattice.starts,[0,1]);
    assert.deepEqual(lattice.transitions,transitions.map(row=>row.map(Number.isFinite)));
    const decoded=paths.find(p=>p.path.every((k,i)=>k===labels[i]));
    assert.ok(decoded);
    close(decoded.score,best,0.00004);
    result.panels[0].rows.forEach((row,t)=>{
      for(let j=0;j<3;j++) {
        close(row[1+j],paths.filter(p=>p.path[t]===j).reduce((s,p)=>s+Math.exp(p.score),0)/z,0.00004);
      }
    });
    if(encoder==='tiny-bert') result.panels[3].rows.forEach(row=>close(row.slice(1).reduce((a,b)=>a+b,0),1,0.00004));
    const alternate=compute('contextual-crf',{encoder,strength,example:'product'});
    assert.notDeepEqual(alternate.panels[1].rows[2].slice(1,4),emissions[2]);
  }
}
console.log('Context encoders and shared CRF sequences/marginals match brute-force inference.');
