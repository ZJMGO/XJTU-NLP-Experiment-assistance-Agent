const assert = require('node:assert/strict');
const models = new Map();
global.window = {WhyLabReview:{register:model => models.set(model.id,model)}};
require('../web/review-grammar.js');
const morphology = example => models.get('morphology').compute({example});
const parse = (family,version) => models.get('parse-families').compute({family,version:String(version)});
const metrics = result => Object.fromEntries(result.metrics);
const near = (actual,expected) => assert.ok(Math.abs(actual-expected)<0.0000002, actual + ' vs ' + expected);

for (const word of ['cats','cities','foxes','boys','churches','city']) {
  const result=morphology(word);
  assert.equal(metrics(result)['可接受分析'],1);
  assert.equal(result.panels[0].rows.at(-1).at(-1),word);
}
const wrong=morphology('citys');
assert.equal(metrics(wrong)['可接受分析'],0);
assert.equal(wrong.panels[0].rows.at(-1).at(-1),'cities');
assert.equal(morphology('cities').panels[0].rows[3][2],'ε');
const ambiguous=morphology('研究生命起源').panels[0].rows;
assert.deepEqual(ambiguous,[['从左向右','研究生 / 命 / 起源'],['从右向左','研究 / 生命 / 起源']]);
assert.equal(metrics(morphology('研究新词'))['边界'],'一致');

for (const [version,p] of [0.2,0.35,0.65].entries()) {
  const result=parse('pcfg',version), m=metrics(result);
  // Two parses differ only in the PP attachment rule; all lexical factors coincide.
  const base=0.65*0.4*0.4*0.2*(1-p)**3;
  near(m['句子 inside'],base*(p+0.35));
  near(m['最佳树概率'],base*Math.max(p,0.35));
  const [noun,verb]=result.panels[0].bars;
  near(noun[1],p/(p+0.35)); near(verb[1],0.35/(p+0.35)); near(noun[1]+verb[1],1);
  const root=result.panels[1].rows.find(row=>row[0] === 'astronomers saw stars with ears · S');
  near(root[3],1); near(root[4],1);
}
assert.equal(metrics(parse('case',0))['主语的语义格'],'施事');
assert.equal(metrics(parse('case',1))['主语的语义格'],'受事');
assert.equal(metrics(parse('case',2))['主语的语义格'],'工具');
assert.equal(metrics(parse('lfg',1))['缺少的功能'],'OBJθ');
assert.equal(metrics(parse('lfg',2))['多余的论元'],'OBJ');
assert.equal(metrics(parse('hpsg',1))['统一'],'冲突');
assert.equal(metrics(parse('hpsg',2))['统一'],'成功');
assert.ok(parse('tag',2).panels[0].rows[1][3].includes('(VP (Adv quietly) (VP (Adv slowly) (VP (V sings))))'));
assert.equal(metrics(parse('ccg',0))['剩余范畴'],'S');
assert.equal(metrics(parse('ccg',1))['成功应用'],1);
assert.equal(metrics(parse('ccg',2))['成功应用'],0);
console.log('FSA/FST morphology, directional matching, inside–outside posteriors and formal grammar contrasts passed.');
