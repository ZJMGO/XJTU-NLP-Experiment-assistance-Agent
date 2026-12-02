// Page roles are shared by the header, experiment picker and model catalog.
const modelPageRoutes = {
  transformer: {explanationPage:'/', guidePage:'/workbench.html?model=transformer', coursePage:'/transformer-experiment.html'},
  rnn: {explanationPage:'/rnn-explainer.html', guidePage:'/rnn.html', coursePage:'/recurrent-experiment.html'},
  lstm: {explanationPage:'/lstm.html', guidePage:'/workbench.html?model=lstm', coursePage:'/recurrent-experiment.html?model=lstm'},
  gru: {explanationPage:'/gru.html', guidePage:'/workbench.html?model=gru', coursePage:'/recurrent-experiment.html?model=gru'},
  ngram: {explanationPage:'/ngram.html', guidePage:'/experiment.html'},
  bpe: {explanationPage:'/bpe.html', guidePage:'/workbench.html?model=bpe', coursePage:'/bpe-experiment.html'},
  embedding: {explanationPage:'/embedding.html', guidePage:'/workbench.html?model=embedding'},
  word2vec: {explanationPage:'/word2vec.html', guidePage:'/workbench.html?model=word2vec', coursePage:'/word2vec-experiment.html'},
  bert: {explanationPage:'/bert.html', guidePage:'/workbench.html?model=bert', coursePage:'/bert-experiment.html'},
  grammar: {explanationPage:'/grammar.html', guidePage:'/workbench.html?model=grammar'},
  'hmm': {explanationPage:'/hmm.html', guidePage:'/applied-experiment.html?model=hmm'},
  'text-classifier': {explanationPage:'/text-classifier.html', guidePage:'/applied-experiment.html?model=text-classifier'},
  'decoder': {explanationPage:'/decoder.html', guidePage:'/applied-experiment.html?model=decoder'},
  'pcfg': {explanationPage:'/pcfg.html', guidePage:'/applied-experiment.html?model=pcfg'},
};
window.YUZHENG_MODELS = Object.freeze([
  {id:'transformer', name:'Transformer Encoder', kind:'注意力模型', page:'/', api:'/api/trace', ready:true, mark:'T', description:'沿输入表示、Q/K/V、注意力和 Encoder 追踪中文分类；训练对照与代码练习另有课程指导。', action:'主实验'},
  {id:'rnn', name:'RNN', kind:'序列模型', page:'/rnn.html', api:'/api/rnn/trace', ready:true, mark:'R', description:'逐位置更新隐藏状态；交换语序后比较状态与句末预测，并记录真实证据。', action:'开始实验'},
  {id:'lstm', name:'LSTM', kind:'门控序列模型', page:'/lstm.html', api:'/api/lstm/trace', ready:true, mark:'L', description:'观察输入门、遗忘门、输出门怎样更新细胞状态，并核对最终分类。', action:'查看实验'},
  {id:'gru', name:'GRU', kind:'门控序列模型', page:'/gru.html', api:'/api/gru/trace', ready:true, mark:'G', description:'比较重置门与更新门的数值，追踪候选状态如何形成下一步隐藏状态。', action:'查看实验'},
  {id:'ngram', name:'N-gram + Add-One', kind:'统计语言模型', page:'/ngram.html', api:'/api/ngram/trace', ready:true, mark:'N', description:'用真实计数计算条件概率；切换 Add-One，解释零概率与困惑度的变化。', action:'统计实验'},
  {id:'bpe', name:'BPE', kind:'子词切分方法', page:'/bpe.html', api:'/api/bpe/trace', ready:true, mark:'B', description:'从训练语料学习合并规则，再看哪些规则命中输入、改变了子词切分。', action:'切分实验'},
  {id:'embedding', name:'Embedding', kind:'输入表示组件', page:'/embedding.html', api:'/api/embedding/trace', ready:true, mark:'E', description:'对照词元 ID、词向量和位置向量，观察相加后送入 Encoder 的表示。', action:'表示实验'},
  {id:'word2vec', name:'Word2Vec · CBOW / Skip-gram', kind:'词向量训练目标', page:'/word2vec.html', api:'/api/word2vec/trace', ready:true, mark:'W', description:'固定语料和窗口，对照 CBOW 与 Skip-gram 的训练样本、损失及词向量近邻。', action:'词向量实验'},
  {id:'bert', name:'BERT · Masked Language Model', kind:'预训练双向 Encoder', page:'/bert.html', api:'/api/bert/trace', ready:true, mark:'B', description:'追踪 WordPiece 和双向上下文表示，比较 [MASK] 位置的候选词概率。', action:'遮盖预测实验'},
  {id:'grammar', name:'句法文法 · CFG / CSG', kind:'形式语言与句法分析', page:'/grammar.html', api:'/api/grammar/trace', ready:true, mark:'G', description:'沿产生式逐步推导字符串，比较 CFG 与 CSG 示例能表达的语言。', action:'句法实验'},
  {id:'hmm', name:'HMM · 词性标注', kind:'概率序列标注', page:'/hmm.html', api:'/api/hmm/trace', ready:true, mark:'H', description:'比较逐步贪心和 Viterbi，用发射、转移和回溯指针解释词性路径。', action:'查看实验'},
  {id:'text-classifier', name:'TF-IDF · 朴素贝叶斯', kind:'传统文本分类', page:'/text-classifier.html', api:'/api/text-classifier/trace', ready:true, mark:'NB', description:'追踪词项权重、类别得分和平滑对固定留出集的影响。', action:'查看实验'},
  {id:'decoder', name:'Transformer Decoder', kind:'自回归生成', page:'/decoder.html', api:'/api/decoder/trace', ready:true, mark:'D', description:'观察因果掩码、下一词元分布和 Top-k 采样。', action:'查看实验'},
  {id:'pcfg', name:'PCFG · CKY', kind:'概率成分句法', page:'/pcfg.html', api:'/api/pcfg/trace', ready:true, mark:'P', description:'检查 CKY 区间表和候选解析树，比较 PP 的归属。', action:'查看实验'},
].map(model => Object.freeze({...model, ...modelPageRoutes[model.id]})));

const modelSubjects = [
  {id: 'words', title: '分词与词表示', models: ['bpe', 'embedding', 'word2vec']},
  {id: 'sequence', title: '语言与序列建模', models: ['ngram', 'rnn', 'lstm', 'gru']},
  {id: 'attention', title: '注意力与预训练', models: ['transformer', 'bert', 'decoder']},
  {id: 'analysis', title: '标注、分类与句法', models: ['hmm', 'text-classifier', 'grammar', 'pcfg']},
];
const groupedModelIds = new Set(modelSubjects.flatMap(subject => subject.models));
const otherModels = window.YUZHENG_MODELS.filter(model => !groupedModelIds.has(model.id));
if (otherModels.length) modelSubjects.push({id:'other', title:'其他模型', models:otherModels.map(model => model.id)});
window.YUZHENG_MODEL_SUBJECTS = Object.freeze(modelSubjects);
