(() => {
  'use strict';
  const {register} = window.WhyLabReview;
  // Only the final prediction in each annotated prefix is counted. Head, topic and
  // coarse class are supplied to isolate the effect of the conditioning context.
  const examples = [
    ['球队','今天','赢球','体育','球队'], ['球队','又','赢球','体育','球队'],
    ['球员','今天','训练','体育','球员'], ['球队','今天','训练','体育','球队'],
    ['球员','又','训练','体育','球员'], ['昨天','也','赢球','体育','球队'],
    ['股票','今天','上涨','财经','股票'], ['基金','今天','下跌','财经','基金'],
    ['基金','又','上涨','财经','基金'], ['股票','又','下跌','财经','股票'],
    ['指数','今天','上涨','财经','指数'], ['指数','也','下跌','财经','指数']
  ];
  const words = ['赢球','训练','上涨','下跌'];
  const category = word => {
    if (['今天','又','也'].includes(word)) return '修饰语';
    return ['赢球','训练'].includes(word) ? '运动事件' : '行情变动';
  };
  const contexts = [
    ['球队','今天','体育','球队'], ['基金','今天','财经','基金'],
    ['球队','又','体育','球队'], ['股票','又','财经','股票'],
    ['昨天','也','体育','球队']
  ];
  const methods = [['adjacent','相邻二元'],['skip','隔一词二元'],['topic','主题条件二元'],
    ['class','类别二元'],['syntax','给定句法中心词']];
  function keyFor(row, mode) {
    const [earlier, previous,, subject, head] = row;
    switch (mode) {
      case 'skip': return earlier;
      case 'class': return category(previous);
      case 'topic': return subject + ' / ' + previous;
      case 'syntax': return head;
      default: return previous;
    }
  }
  register({
    id:'ngram-context', group:'语言建模', title:'N-gram 的条件历史', pages:'第 50–60 页',
    description:'用同一批续词记录比较相邻词、跳词、词类、主题和句法条件怎样改变下一词分布。',
    controls:[
      {key:'method',label:'条件模型',options:methods,value:'adjacent'},
      {key:'example',label:'待续写的词串',options:contexts.map(([a,b],i) => [String(i),(i === 4 ? '球队 ' : '')+a+' '+b+' …']),value:'0'},
      {key:'alpha',label:'加法平滑 α',type:'range',min:0,max:2,step:0.25,value:1}
    ],
    compute({method,example,alpha}) {
      const [first,previous,subject,head] = contexts[Number(example)];
      const history = keyFor([first,previous,null,subject,head],method);
      const matched = examples.filter(row => keyFor(row,method) === history);
      const smooth = Number(alpha);
      const count = (data,word) => data.filter(row => row[2] === word).length;
      function probability(word) {
        if (method !== 'class') return (count(matched,word) + smooth) / (matched.length + smooth * words.length);
        const cls = category(word);
        const inClass = examples.filter(row => category(row[2]) === cls);
        const following = matched.filter(row => category(row[2]) === cls).length;
        const classSize = words.filter(item => category(item) === cls).length;
        return (following + smooth) / (matched.length + smooth * 2) *
          (count(inClass,word) + smooth) / (inClass.length + smooth * classSize);
      }
      const bars = words.map(word => [word,Number(probability(word).toFixed(5))]);
      const top = Math.max(...bars.map(([,p]) => p));
      const leaders = bars.filter(([,p]) => p === top).map(([word]) => word);
      const details = {
        class:'先估计下一事件类别，再乘以该类别生成具体词的条件概率。',
        syntax:'以事先标注的句法中心词分组。“球队 昨天 也 …”保留非相邻的“球队”，展示给定结构的条件模型。',
        topic:'以主题和相邻词共同分组。这里的体育、财经标签由语料给定。',
        skip:'仅以倒数第二个词分组，跳过相邻词。',
        adjacent:'仅以待预测位置的前一个词分组。'
      };
      return {
        metrics:[['当前条件',history],['匹配记录',matched.length+' / '+examples.length],['最高概率的词',leaders.join('、')]],
        summary:'输入“'+(example === '4' ? '球队 ' : '')+first+' '+previous+'”，当前模型按“'+history+'”汇总记录。'+leaders.join('、')+' 的预测概率最高，为 '+top+'。改变条件模型可观察哪些训练记录仍参与估计。',
        panels:[
          {title:'下一词条件概率',barMax:1, bars,note:details[method]},
          {title:'参与计数的标注样本',columns:['历史词','相邻词','下一词','主题','给定中心词'],rows:matched,
           note:'固定 12 条末词预测记录。这里只估计所列的条件分布，句法条件以给定中心词近似。'}
        ]
      };
    }
  });
})();
(() => {
  'use strict';
  const {register} = window.WhyLabReview;
  const examples = [['black','tea'],['red','tea'],['green','tea'],['tea','black']];
  const training = [[examples[0],5],[examples[1],1],[examples[2],4],[examples[3],1]];
  const lexicon = {black:{红:0.23,绿:0.02,茶:0.01},red:{红:0.82,绿:0.02,茶:0.01},
    green:{红:0.04,绿:0.85,茶:0.01},tea:{红:0.01,绿:0.01,茶:0.94}};
  const phraseTable = [{'红茶':0.89,'绿茶':0.03},{'红茶':0.35,'绿茶':0.02},
    {'红茶':0.06,'绿茶':0.86},{'红茶':0.05,'绿茶':0.01}];
  function languageModel(words) {
    const vocabulary = new Set([...examples.flat(),'</s>']);
    let p = 1, previous = '<s>';
    for (const next of [...words,'</s>']) {
      let pair = 0, total = 0;
      for (const [tokens,count] of training) {
        const sentence = ['<s>',...tokens,'</s>'];
        for (let i=1;i<sentence.length;i++) {
          if (sentence[i-1] === previous) {
            total += count;
            if (sentence[i] === next) pair += count;
          }
        }
      }
      p *= (pair+1)/(total+vocabulary.size);
      previous = next;
    }
    return p;
  }
  const round = value => Number(value.toFixed(6));
  register({
    id:'translation-channel',group:'翻译与序列',title:'噪声信道与短语翻译',pages:'第 123–129 页',
    description:'翻译“红茶”时，词典更喜欢 red tea 还是 black tea？拆开对照词对、短语和英语词序的打分。',
    controls:[
      {key:'source',label:'源短语',options:[['红茶','红茶'],['绿茶','绿茶']],value:'红茶'},
      {key:'channel',label:'翻译单位',options:[['phrase','整段短语'],['word','逐词、单调对齐']],value:'phrase'},
      {key:'lm',label:'目标语言模型',options:[['on','计入英语二元概率'],['off','候选等先验']],value:'on'}
    ],
    compute({source,channel,lm}) {
      const scores = examples.map((words,i) => {
        const translation = channel === 'phrase' ? phraseTable[i][source] :
          lexicon[words[0]][source[0]] * lexicon[words[1]][source[1]];
        const prior = lm === 'on' ? languageModel(words) : 1/examples.length;
        return {name:words.join(' '), translation, prior, score:prior * translation};
      });
      const sum = scores.reduce((total, row) => total+row.score,0);
      const sorted = scores.slice().sort((a,b) => b.score-a.score);
      return {
        summary:'按当前的翻译单位与英语先验，“'+sorted[0].name+'”在所列候选中排名第一。切换至逐词对齐可检验词义组合对“红茶”的影响。',
        metrics:[['源短语',source],['最高分译文',sorted[0].name],['候选内后验',round(sorted[0].score/sum)]],
        panels:[
          {title:'译文候选内的归一化得分',barMax:1, bars:sorted.map(row => [row.name,round(row.score/sum)]),
            note:'只在这四个候选之间归一化。比较两种翻译单位时使用各自的教学概率表。'},
          {title:'噪声信道分解',columns:['候选 e','英语先验 P(e)','翻译 P(f | e)','乘积'],rows:scores.map(row => [row.name,round(row.prior),round(row.translation),round(row.score)])},
          {title:channel === 'word' ? '逐词发射概率' : '短语翻译概率',heat:true,
            columns:channel === 'word' ? ['英文词','红','绿','茶'] : ['英文短语','红茶','绿茶'],
            rows:channel === 'word' ? Object.entries(lexicon).map(([word,probs]) => [word,probs.红,probs.绿,probs.茶]) :
              phraseTable.map((probs,i) => [examples[i].join(' '),probs.红茶,probs.绿茶]),
            note:'每行给定一个英语条件，只列与本题有关的汉语项；剩余概率属于其他词或短语。'},
          {title:'估计英语先验的小语料',columns:['英文词串','频数'],rows:training.map(([words,count]) => [words.join(' '),count]),
            note:'英语模型按句首、两个词和句尾计算二元条件概率，使用加一平滑。'}
        ]
      };
    }
  });
})();
