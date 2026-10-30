window.YUZHENG_MODELS = Object.freeze([
  {id:'transformer', name:'Transformer Encoder', kind:'注意力模型', page:'/', api:'/api/trace', ready:true, mark:'T', description:'完整课程工作台：Embedding、Q/K/V、Mask、Encoder、训练与 Agent。', action:'主实验'},
  {id:'rnn', name:'RNN', kind:'序列模型', page:'/rnn.html', api:'/api/rnn/trace', ready:true, mark:'R', description:'逐词元追踪输入向量、前一状态和新隐藏状态。', action:'查看实验'},
  {id:'lstm', name:'LSTM', kind:'门控序列模型', page:'/lstm.html', api:'/api/lstm/trace', ready:true, mark:'L', description:'观察遗忘门、输入门、输出门和细胞状态。', action:'查看实验'},
  {id:'gru', name:'GRU', kind:'门控序列模型', page:'/gru.html', api:'/api/gru/trace', ready:true, mark:'G', description:'比较重置门、更新门、候选状态与最终隐藏状态。', action:'查看实验'},
  {id:'ngram', name:'N-gram + Add-One', kind:'统计语言模型', page:'/ngram.html', api:'/api/ngram/trace', ready:true, mark:'N', description:'查看上下文计数、条件概率、零频和困惑度。', action:'统计实验'},
]);
