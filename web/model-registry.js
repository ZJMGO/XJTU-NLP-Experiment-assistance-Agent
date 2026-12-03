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
  {id: 'translation', title: '机器翻译', models: []},
  {id: 'dialogue', title: '对话与决策', models: []},
];
const groupedModelIds = new Set(modelSubjects.flatMap(subject => subject.models));
const otherModels = window.YUZHENG_MODELS.filter(model => !groupedModelIds.has(model.id));
if (otherModels.length) modelSubjects.push({id:'other', title:'其他模型', models:otherModels.map(model => model.id)});
window.YUZHENG_MODEL_SUBJECTS = Object.freeze(modelSubjects);

// Model labs are linked from the subject directory and from related explanations.
window.YUZHENG_MODEL_LABS = Object.freeze([
  {id:"tokenizers", subject:"words", title:"WordPiece 与 Unigram 子词切分", related:["bpe", "bert"], description:"固定语料，比较最长匹配和按子词概率选择的切分路径。"},
  {id:"morphology", subject:"words", title:"有限状态形态分析与双向分词", related:["bpe", "grammar"], description:"追踪英语词形变化，并比较中文正向与逆向最大匹配。"},
  {id:"word2vec-objectives", subject:"words", title:"层次 Softmax 与负采样", related:["word2vec"], description:"比较全词表 Softmax、层次 Softmax 和负采样的训练目标。"},
  {id:"glove", subject:"words", title:"GloVe 与共现矩阵", related:["embedding", "word2vec"], description:"改变共现次数，比较矩阵分解和 GloVe 向量。"},
  {id:"ngram-context", subject:"sequence", title:"跳词、词类与主题条件模型", related:["ngram"], description:"改变上下文的取法，观察下一个词的概率。"},
  {id:"nnlm", subject:"sequence", title:"Bengio 前馈神经语言模型", related:["embedding", "ngram"], description:"交换历史词顺序，查看词向量拼接和下一词预测。"},
  {id:"recurrent-lm", subject:"sequence", title:"循环语言模型与 ELMo", related:["rnn", "lstm", "gru"], description:"比较 RNN 语言模型、双向 LSTM 与 ELMo 的上下文表示。"},
  {id:"pretraining", subject:"attention", title:"预训练架构与目标", related:["bert", "decoder", "transformer"], description:"比较掩码预测、因果续写、前缀续写和去噪重建。"},
  {id:"knowledge-models", subject:"attention", title:"知识增强预训练", related:["bert"], description:"切换知识注入方式，观察同一个词如何指向不同实体。"},
  {id:"gpt-training", subject:"attention", title:"GPT 的提示、偏好与多模态学习", related:["decoder", "transformer"], description:"在小型算例中观察提示、偏好标注与图像证据的作用。"},
  {id:"hmm-posterior", subject:"analysis", title:"HMM 后验与 Baum–Welch", related:["hmm"], description:"用前向与后向概率求状态后验，再重估转移和发射概率。"},
  {id:"crf", subject:"analysis", title:"线性链 CRF 与分词路径", related:["hmm"], description:"比较独立分类、MEMM 和 CRF 对整句分词路径的打分。"},
  {id:"contextual-crf", subject:"analysis", title:"BiLSTM-CRF 与 BERT 式编码器-CRF", related:["lstm", "bert", "hmm"], description:"固定 CRF 输出层，比较两种上下文编码器的标签证据。"},
  {id:"knn", subject:"analysis", title:"KNN 与 fastText 文本分类", related:["text-classifier"], description:"比较近邻投票和平均词向量，用朴素贝叶斯的词频证据作参照。"},
  {id:"linear-classifiers", subject:"analysis", title:"最大熵与线性 SVM", related:["text-classifier"], description:"用同一样本比较概率、分类间隔与决策边界。"},
  {id:"parse-families", subject:"analysis", title:"Inside / Outside 与句法形式体系", related:["pcfg", "grammar"], description:"比较歧义树的概率、论元结构、特征与范畴组合。"},
  {id:"ibm", subject:"translation", title:"IBM Model 1 / 2 词对齐", related:[], description:"改变原文和译文之间的连线，观察指定对齐和整句翻译的概率。"},
  {id:"translation-channel", subject:"translation", title:"噪声信道与短语翻译", related:["ngram"], description:"对同一候选译文分开查看翻译概率与目标语言模型的得分。"},
  {id:"dialogue", subject:"dialogue", title:"FSA、MDP 与 POMDP 对话策略", related:["hmm"], description:"调整识别可信度和确认成本，让订票系统选择下一步动作。"},
].map(lab => Object.freeze({...lab, href:'/model-lab.html?topic=' + lab.id})));
