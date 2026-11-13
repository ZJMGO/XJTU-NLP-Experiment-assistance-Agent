window.YUZHENG_MODELS = Object.freeze([
  {id:'transformer', name:'Transformer Encoder', kind:'注意力模型', page:'/', api:'/api/trace', ready:true, mark:'T', description:'完整课程工作台：Embedding、Q/K/V、Mask、Encoder、训练与 Agent。', action:'主实验'},
  {id:'rnn', name:'RNN', kind:'序列模型', page:'/rnn.html', api:'/api/rnn/trace', ready:true, mark:'R', description:'从环境检查到语序对照、状态取证、解释与归档；原理页提供自由探索。', action:'开始实验'},
  {id:'lstm', name:'LSTM', kind:'门控序列模型', page:'/lstm.html', api:'/api/lstm/trace', ready:true, mark:'L', description:'观察遗忘门、输入门、输出门和细胞状态。', action:'查看实验'},
  {id:'gru', name:'GRU', kind:'门控序列模型', page:'/gru.html', api:'/api/gru/trace', ready:true, mark:'G', description:'比较重置门、更新门、候选状态与最终隐藏状态。', action:'查看实验'},
  {id:'ngram', name:'N-gram + Add-One', kind:'统计语言模型', page:'/ngram.html', api:'/api/ngram/trace', ready:true, mark:'N', description:'查看上下文计数、条件概率、零频和困惑度。', action:'统计实验'},
  {id:'bpe', name:'BPE', kind:'子词切分方法', page:'/bpe.html', api:'/api/bpe/trace', ready:true, mark:'B', description:'逐步合并高频相邻符号，观察子词序列和词表规模。', action:'切分实验'},
  {id:'embedding', name:'Embedding', kind:'输入表示组件', page:'/embedding.html', api:'/api/embedding/trace', ready:true, mark:'E', description:'从当前账号 Transformer checkpoint 查词表 ID、真实向量行与位置相加。', action:'表示实验'},
  {id:'word2vec', name:'Word2Vec · CBOW / Skip-gram', kind:'词向量训练目标', page:'/word2vec.html', api:'/api/word2vec/trace', ready:true, mark:'W', description:'在同一词级语料和窗口上训练 CBOW 与 Skip-gram，对照样本、损失和邻近词。', action:'词向量实验'},
  {id:'bert', name:'BERT · Masked Language Model', kind:'预训练双向 Encoder', page:'/bert.html', api:'/api/bert/trace', ready:true, mark:'B', description:'追踪中文 BERT 的 WordPiece、输入表示、双向注意力与遮盖词预测。', action:'遮盖预测实验'},
  {id:'grammar', name:'句法文法 · CFG / CSG', kind:'形式语言与句法分析', page:'/grammar.html', api:'/api/grammar/trace', ready:true, mark:'G', description:'逐步查看上下文无关与上下文有关文法的产生式、推导和语言边界。', action:'句法实验'},
]);
