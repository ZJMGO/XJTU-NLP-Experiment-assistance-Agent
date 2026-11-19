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
].map(model => Object.freeze({...model, ...modelPageRoutes[model.id]})));
