/* Deterministic, small-scale computations for the course review workbench. */
(() => {
  'use strict';
  const {register} = window.WhyLabReview;
  const round = number => Number(number.toFixed(5));
  const sum = values => values.reduce((total, value) => total + value, 0);
  const add = (map, key, count) => map.set(key, (map.get(key) || 0) + count);
  const compareText = (left, right) => left < right ? -1 : left > right ? 1 : 0;
  const group = '切分与架构';
  const corpus = [['语言学', 6], ['语言', 10], ['语音学', 3], ['语音', 5], ['语义', 2], ['计算语言学', 3], ['计算', 4]];
  const specimens = ['计算语音学', '语言学', '语音学', '计算语言学'];
  const maxRounds = 6;

  function symbols(word, wordpiece) {
    return Array.from(word, (char, i) => wordpiece && i ? '##' + char : char);
  }

  function merge(tokens, left, right, joined) {
    const result = [];
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i] === left && tokens[i + 1] === right) {
        result.push(joined);
        i++;
      } else {
        result.push(tokens[i]);
      }
    }
    return result;
  }

  function tokenLikelihood(lines) {
    const counts = new Map();
    for (const [tokens, weight] of lines) {
      tokens.forEach(token => add(counts, token, weight));
    }
    const total = sum([...counts.values()]);
    return sum([...counts.values()].map(count => count * Math.log(count / total)));
  }

  function mergeTraining(wordpiece) {
    let lines = corpus.map(([word, count]) => [symbols(word, wordpiece), count]);
    const vocabulary = new Set(lines.flatMap(([tokens]) => tokens));
    const states = [];
    const rules = [];
    for (let step = 0; step <= maxRounds; step++) {
      const pairs = new Map();
      for (const [tokens, count] of lines) {
        for (let i = 0; i < tokens.length - 1; i++) {
          add(pairs, tokens[i] + ' ' + tokens[i + 1], count);
        }
      }
      const baseline = tokenLikelihood(lines);
      const candidates = [...pairs].map(([key, frequency]) => {
        const [left, right] = key.split(' ');
        const joined = left + right.replace(/^##/, '');
        const next = lines.map(([tokens, count]) => [merge(tokens, left, right, joined), count]);
        const gain = tokenLikelihood(next) - baseline;
        return {key, left, right, joined, frequency, gain, next};
      });
      const score = item => wordpiece ? item.gain : item.frequency;
      candidates.sort((a, b) => score(b) - score(a) || compareText(a.key, b.key));
      states.push({vocabulary:new Set(vocabulary), rules:[...rules], candidates});
      const best = candidates[0];
      if (!best || (wordpiece && best.gain <= 0)) break;
      rules.push(best);
      vocabulary.add(best.joined);
      lines = best.next;
    }
    return states;
  }

  function longestWordPiece(word, vocabulary) {
    const result = [];
    for (let start = 0; start < word.length;) {
      let end = word.length;
      let piece;
      while (end > start) {
        piece = (start ? '##' : '') + word.slice(start, end);
        if (vocabulary.has(piece)) break;
        end--;
      }
      if (end === start) return ['[UNK]'];
      result.push(piece);
      start = end;
    }
    return result;
  }

  // The corpus uses BMP Chinese characters. Each word is a separate sequence.
  function segmentPaths(word, probabilities) {
    const forward = Array(word.length + 1).fill(0), backward = Array(word.length + 1).fill(0);
    const best = Array(word.length + 1).fill(0), previous = Array(word.length + 1).fill('');
    forward[0] = best[0] = backward[word.length] = 1;
    for (let end = 1; end <= word.length; end++) {
      for (let start = 0; start < end; start++) {
        const piece = word.slice(start, end), p = probabilities.get(piece) || 0;
        forward[end] += forward[start] * p;
        if (best[start] * p > best[end]) {
          best[end] = best[start] * p;
          previous[end] = piece;
        }
      }
    }
    for (let start = word.length - 1; start >= 0; start--) {
      for (let end = start + 1; end <= word.length; end++) {
        backward[start] += (probabilities.get(word.slice(start, end)) || 0) * backward[end];
      }
    }
    const pieces = [];
    for (let end = word.length; end > 0 && previous[end];) {
      pieces.unshift(previous[end]);
      end -= previous[end].length;
    }
    return {forward, backward, total:forward[word.length], best:best[word.length], pieces};
  }

  function normalize(weights) {
    const total = sum([...weights.values()]);
    return new Map([...weights].map(([token, value]) => [token, value / total]));
  }

  function fitUnigram(weights) {
    let probabilities = normalize(weights);
    // Small positive pseudocounts keep all base characters available for new words.
    for (let iteration = 0; iteration < 8; iteration++) {
      const expected = new Map([...weights.keys()].map(key => [key, 0.05]));
      for (const [word, count] of corpus) {
        const {forward, backward, total} = segmentPaths(word, probabilities);
        for (let i = 0; i < word.length; i++) {
          for (let j = i + 1; j <= word.length; j++) {
            const token = word.slice(i, j);
            if (expected.has(token)) {
              add(expected, token, count * forward[i] * probabilities.get(token) * backward[j] / total);
            }
          }
        }
      }
      probabilities = normalize(expected);
    }
    const loss = -sum(corpus.map(([word, count]) => count * Math.log(segmentPaths(word, probabilities).total)));
    return {probabilities, loss};
  }

  function unigramTraining() {
    const counts = new Map();
    for (const [word, count] of corpus) {
      for (let i = 0; i < word.length; i++) {
        for (let end = i + 1; end <= Math.min(word.length, i + 3); end++) add(counts, word.slice(i, end), count);
      }
    }
    let current = fitUnigram(counts);
    const states = [], removed = [];
    for (let step = 0; step <= maxRounds; step++) {
      const candidates = [];
      for (const token of current.probabilities.keys()) {
        if (token.length === 1) continue;
        const weights = new Map(current.probabilities);
        weights.delete(token);
        const fitted = fitUnigram(weights);
        candidates.push({token, delta:fitted.loss - current.loss, fitted});
      }
      candidates.sort((a, b) => a.delta - b.delta || compareText(a.token, b.token));
      states.push({...current, candidates, removed:[...removed]});
      if (!candidates.length) break;
      removed.push(candidates[0].token);
      current = candidates[0].fitted;
    }
    return states;
  }

  const training = new Map();
  function tokenization({algorithm, rounds, sample}) {
    if (!training.has(algorithm)) training.set(algorithm, algorithm === 'unigram' ? unigramTraining() : mergeTraining(algorithm === 'wordpiece'));
    const history = training.get(algorithm);
    const n = Math.min(Number(rounds), history.length - 1);
    const state = history[n];
    const common = {title:'训练语料与词频', bars:corpus};
    if (algorithm === 'unigram') {
      const path = segmentPaths(sample, state.probabilities);
      return {
        summary:sample + ' → ' + path.pieces.join(' / ') + '。按各子词概率的乘积选择最优切分。',
        metrics:[['已删除', n], ['词表大小', state.probabilities.size], ['训练负对数似然', round(state.loss)]],
        panels:[
          {title:'下一轮删词的代价', columns:['候选子词','删除后的损失','损失变化'], heat:true,
            rows:state.candidates.map(c => [c.token, round(c.fitted.loss), round(c.delta)]),
            note:'保护单字。每个候选移除后在同一语料重估概率，选择损失变化最小的一项。'},
          {title:'最佳路径与其他切分', steps:['最佳切分：' + path.pieces.join(' / '),
            '最佳路径乘积：' + path.best.toPrecision(5), '所有切分概率之和：' + path.total.toPrecision(5),
            '已删子词：' + (state.removed.join('、') || '尚未裁剪')],
            note:'从长度不超过 3 的子串开始，用 8 轮 EM 与 0.05 伪计数估计子词概率。'}, common]
      };
    }
    const wp = algorithm === 'wordpiece';
    const pieces = wp ? longestWordPiece(sample, state.vocabulary) : state.rules.reduce((tokens, r) => merge(tokens, r.left, r.right, r.joined), symbols(sample, false));
    return {
      summary:sample + ' → ' + pieces.join(' / ') + '。' + (wp ? '编码使用词表从左至右最长匹配，## 标出词中位置。' : '编码按训练时记录的合并顺序执行。'),
      metrics:[['已合并', n], ['词表大小', state.vocabulary.size], ['输出词元', pieces.length]],
      panels:[
        {title:wp ? '候选合并的似然增益' : '候选合并的出现次数',columns:['相邻对','出现次数','对数似然增益'],heat:true,
          rows:state.candidates.map(c => [c.left + ' + ' + c.right, c.frequency, round(c.gain)]),
          note:wp ? '逐对试合并，用重估的一元符号频率计算语料对数似然增益。首项优先，同分按符号排序。' : '只统计词内相邻对，按训练词频加权。同分按符号排序。'},
        {title:'合并记录', steps:state.rules.length ? state.rules.map(c => c.left + ' + ' + c.right + ' → ' + c.joined) : ['初始词表由字符组成。']}, common]
    };
  }
  register({id:'tokenizers',group,title:'子词词表与切分',pages:'第 21–23 页',
    description:'同一训练语料下，合并高频对、提高似然或删除冗余词元会得到怎样的切分？',
    controls:[
      {key:'algorithm',label:'学习算法',value:'bpe',options:[['bpe','BPE'],['wordpiece','WordPiece'],['unigram','Unigram']]},
      {key:'rounds',label:'词表更新轮数',type:'range',min:0,max:maxRounds,step:1,value:2},
      {key:'sample',label:'待切分词',value:specimens[0],options:specimens.map(word => [word,word])}
    ], compute:tokenization});

  const sentences = {fruit:['我','看','苹果','长在','树上'], product:['我','看','苹果','发布','手机']};
  const embeddings = {'我':0.35,'看':-0.45,'苹果':0.8,'长在':-0.9,'树上':0.6,'发布':0.95,'手机':-0.65};
  const outputTokens = [...Object.keys(embeddings), '[EOS]'];
  const sigmoid = x => 1 / (1 + Math.exp(-x));

  function recurrentChain(inputs, variant, reverse = false, level = 1) {
    let h = 0, c = 0;
    const states = Array(inputs.length);
    for (let t = 0; t < inputs.length; t++) {
      const index = reverse ? inputs.length - 1 - t : t;
      const x = inputs[index], wh = reverse ? 0.56 : 0.7, wx = level === 2 ? 1.3 : 0.95;
      if (variant === 'rnn') {
        h = Math.tanh(wx * x + wh * h + 0.04);
        states[index] = {h};
      } else {
        const peephole = variant === 'peephole';
        const i = sigmoid(0.8 * x + 0.3 * h + (peephole ? 0.65 * c : 0));
        const f = sigmoid(0.4 - 0.2 * x + 0.5 * h + (peephole ? -0.25 * c : 0));
        const candidate = Math.tanh(wx * x + wh * h + 0.04);
        c = f * c + i * candidate;
        const o = sigmoid(0.5 * x - 0.15 * h + (peephole ? 0.5 * c : 0));
        h = o * Math.tanh(c);
        states[index] = {h, c, i, f, o};
      }
    }
    return states;
  }

  function representation(tokens, variant) {
    const inputs = tokens.map(token => embeddings[token]);
    const forward = recurrentChain(inputs, variant);
    if (variant !== 'bilstm' && variant !== 'elmo') return {forward};
    const backward = recurrentChain(inputs, variant, true);
    if (variant === 'bilstm') return {forward, backward};
    const secondForward = recurrentChain(forward.map(s => s.h), variant, false, 2);
    const secondBackward = recurrentChain(backward.map(s => s.h), variant, true, 2);
    const mixed = inputs.map((x, i) => [0.2*x + 0.3*forward[i].h + 0.5*secondForward[i].h,
      0.2*x + 0.3*backward[i].h + 0.5*secondBackward[i].h]);
    return {forward, backward, secondForward, secondBackward, mixed};
  }

  function recurrent({variant, example, position}) {
    const tokens = sentences[example], other = example === 'fruit' ? 'product' : 'fruit';
    const index = Number(position) - 1, token = tokens[index];
    const {forward, backward, secondForward, secondBackward, mixed} = representation(tokens, variant);
    if (backward) {
      const alternate = representation(sentences[other], variant);
      const vec = mixed ? mixed[index] : [forward[index].h, backward[index].h];
      const alt = mixed ? alternate.mixed[index] : [alternate.forward[index].h, alternate.backward[index].h];
      const panels = [{title:'双向状态按输入位置对齐',columns:['词元','前向 h →','反向 h ←'],heat:true,
        rows:tokens.map((word,i) => [word, round(forward[i].h), round(backward[i].h)]),
        note:'前向链从句首递推，反向链从句尾递推。比较两句的“苹果”可单独观察右侧上下文的影响。'}];
      if (mixed) panels.push({title:'当前词的层间混合',columns:['表示','前向分量','反向分量','混合权重'],
        rows:[['输入词向量', embeddings[token], embeddings[token], 0.2],['第一层', round(forward[index].h), round(backward[index].h), 0.3],
          ['第二层', round(secondForward[index].h), round(secondBackward[index].h), 0.5], ['加权结果', round(vec[0]), round(vec[1]), '—']],
        note:'ELMo 式机制演示：两条独立的两层标量 LSTM 使用固定参数，层混合权重固定；真实 ELMo 使用预训练双向语言模型和任务学习的混合权重。'});
      panels.push({title:'两个语境的同位置表示',columns:['语境','该位置词元','前向分量','反向分量'],
        rows:[[tokens.join(' '),token,...vec.map(round)],[sentences[other].join(' '),sentences[other][index],...alt.map(round)]]});
      return {summary:'当前词“' + token + '”的向量由左右两个方向组成。双向结果依赖后文，适合整句标注与上下文表示。',
        metrics:[['位置', position], ['前向分量',round(vec[0])], ['反向分量',round(vec[1])]], panels};
    }
    const logits = outputTokens.map((_,i) => (i % 2 ? -1.1 : 0.85) * (1 + i / 5) * forward[index].h + 0.05 * (i - 2));
    const max = Math.max(...logits), scores = logits.map(value => Math.exp(value - max)), z = sum(scores);
    const probs = scores.map(value => value / z);
    const target = tokens[index + 1] || '[EOS]', targetP = probs[outputTokens.indexOf(target)];
    const statePanel = variant === 'rnn'
      ? {title:'逐词隐藏状态', columns:['读入','词向量 x','隐藏 h'], rows:tokens.map((word,i) => [word,embeddings[word],round(forward[i].h)]), heat:true}
      : {title:'逐词门值与记忆', columns:['读入','输入门 i','遗忘门 f','输出门 o','记忆 c','隐藏 h'],heat:true,
        rows:tokens.map((word,i) => [word,...['i','f','o','c','h'].map(key => round(forward[i][key]))]),
        note:variant === 'peephole' ? '输入门和遗忘门读取上一步记忆，输出门读取本步记忆。' : '三个门使用本步输入及上一步隐藏状态。'};
    return {summary:'读到“' + token + '”时，用当前隐藏状态预测下一个词“' + target + '”。下表使用固定教学权重。',
      metrics:[['位置',position], ['目标词概率',round(targetP)], ['交叉熵 −ln p',round(-Math.log(targetP))]],
      panels:[{title:'当前位置的下一词分布',barMax:1, bars:outputTokens.map((word,i) => [word,round(probs[i])]),note:'分布只使用当前及之前的词元；在句尾用 [EOS] 作为真实目标。'},statePanel]};
  }
  register({id:'recurrent-lm',group,title:'循环语言模型与双向表示',pages:'第 48、73–80 页',
    description:'追踪前缀如何预测下一词，再比较同一词在完整句子里的双向表示。',
    controls:[
      {key:'variant',label:'网络',value:'rnn',options:[['rnn','RNN 语言模型'],['lstm','LSTM 语言模型'],['peephole','Peephole LSTM'],['bilstm','双向 LSTM'],['elmo','ELMo 式层间混合']]},
      {key:'example',label:'输入语境',value:'fruit',options:Object.entries(sentences).map(([id,words]) => [id, words.join(' ')])},
      {key:'position',label:'观察位置',type:'range',min:1,max:5,step:1,value:3}
    ],compute:recurrent});

  const examples = {weather:['春天','小雨','落在','嫩绿','树叶'],travel:['今天','高铁','驶过','南方','小城']};
  function maskPanel(title, queries, keys, visible, note, focusRow) {
    return {title,columns:['查询 ↓ / 键 →', ...keys],heat:true,note,focusRow,
      rows:queries.map((query,i) => [query,...keys.map((_,j) => Number(visible(i,j)))])};
  }

  function pretraining({architecture, sentence, focus}) {
    const original = examples[sentence], index = Number(focus) - 1;
    const quote = tokens => tokens.join(' · ');
    if (architecture === 'bart' || architecture === 't5') {
      const t5 = architecture === 't5', mask = t5 ? '<extra_id_0>' : '[MASK]';
      const encoder = [...original.slice(0,index), mask, ...original.slice(index+2)];
      const removed = original.slice(index,index+2);
      const target = t5 ? [mask,...removed,'<extra_id_1>','[EOS]'] : [...original,'[EOS]'];
      const decoder = ['[起始]', ...target.slice(0,-1)];
      return {summary:'遮盖“' + removed.join(' ') + '”。' + (t5 ? 'T5 按哨兵顺序生成被删除的片段。' : 'BART 在解码端重建完整原句。'),
        metrics:[['编码器输入词元',encoder.length],['生成目标词元',target.length],['遮盖长度',removed.length]],
        panels:[
          maskPanel('交叉注意力可见性',decoder,encoder,() => true,'每一个解码位置都可以读取整段加噪的编码输入。1 表示允许访问；权重大小需由具体模型计算。'),
          {title:'去噪输入与监督目标',steps:['原句：' + quote(original),'编码器输入：' + quote(encoder),
            '解码器输入（右移）：' + quote(decoder),'训练目标：' + quote(target)],
            note:'词元和起始符号用于演示训练目标，此处没有调用预训练权重。'},
          maskPanel('解码器自注意力可见性',decoder,decoder,(i,j) => j<=i,'右移后的位置只能看到当前和左侧解码输入。')
        ]};
    }
    const bert = architecture === 'bert', prefix = architecture === 'prefix';
    const sequence = [...original];
    if (bert) sequence[index] = '[MASK]';
    const prefixLength = index + 1;
    const visible = (i,j) => bert || j <= i || (prefix && i < prefixLength && j < prefixLength);
    const target = bert ? [original[index]] : original.slice(prefix ? prefixLength : 1).concat('[EOS]');
    return {summary:bert ? '在 [MASK] 位置预测“' + original[index] + '”，左右两侧都提供上下文。' :
      prefix ? '前 ' + prefixLength + ' 个词互相可见；续写部分从“' + original[prefixLength] + '”开始逐词预测。' :
        '读入“' + original[index] + '”时预测下一词“' + original[index + 1] + '”，只允许访问左侧及当前输入。',
      metrics:[['观察词元',sequence[index]],['该行可见键数',sequence.filter((_,j) => visible(index,j)).length],['监督位置数',target.length]],
      panels:[
        maskPanel('自注意力可见性',sequence,sequence,visible,'纵轴为查询词，横轴为被读取的词。带标记的行是当前观察位置，1 表示允许访问，0 表示屏蔽。',index),
        {title:'模型输入与训练目标',steps:['输入词元：' + quote(sequence), '监督目标：' + quote(target),
          bert ? '损失只取被遮盖位置。' : prefix ? '前缀提供条件；只在续写词及结束符位置计算预测损失。' : '语言模型把标签左移一位，用每个位置预测下一个词。'],
          note:'这里对比代表性掩码与目标；BERT 的真实词元概率可在模型中心的 BERT 实验中查看。'}
      ]};
  }
  register({id:'pretraining',group,title:'预训练架构与目标',pages:'第 83–89、96–99 页',
    description:'用同一句话比较掩码预测、因果续写、前缀续写与两种去噪重建。',
    controls:[
      {key:'architecture',label:'模型或注意力模式',value:'bert',options:[['bert','BERT · 遮盖预测'],['gpt','GPT · 因果续写'],['prefix','Prefix · 前缀续写'],['bart','BART · 整句恢复'],['t5','T5 · 片段恢复']]},
      {key:'sentence',label:'输入序列',value:'weather',options:Object.entries(examples).map(([id,words]) => [id, words.join(' ')])},
      {key:'focus',label:'观察位置 / 遮盖起点',type:'range',min:1,max:4,step:1,value:2}
    ],compute:pretraining});

  const tagNames = ['O','B','I'];
  const crfTransitions = [[0.4,0.25,-Infinity],[0.05,-0.45,0.8],[0.15,-0.2,0.5]];
  const tagWeights = [[-1.4,-0.85],[1.25,-0.5],[0.45,1.1]];
  const tagBias = [0.12,0.02,-0.08];
  const dot = (a,b) => sum(a.map((x,i)=>x*b[i]));
  function softmax(scores) {
    const peak = Math.max(...scores), numerators = scores.map(s=>Math.exp(s-peak));
    const total = sum(numerators);
    return numerators.map(n=>n/total);
  }
  function layerNorm(x) {
    const mean = sum(x)/x.length, scale = Math.sqrt(sum(x.map(v=>(v-mean)**2))/x.length + 1e-5);
    return x.map(v=>(v-mean)/scale);
  }

  function tinyEncoder(tokens) {
    // Four channels, one bidirectional attention head, residuals and pointwise FFN.
    const xs = tokens.map((token,i) => {
      const x = embeddings[token];
      return [x+0.15*Math.sin(i), x*x+0.12*Math.cos(i), -0.75*x+0.04*i, Math.sin(2*x)-0.1*i];
    });
    const queries = xs.map(([a,b,c,d])=>[a+0.3*b,c-0.4*d]);
    const keys = xs.map(([a,b,c,d])=>[a-0.2*d,0.5*b+c]);
    const values = xs.map(([a,b,c,d])=>[a-0.2*b,b+0.6*c,0.4*a+d,d-0.7*c]);
    const attention = queries.map(q=>softmax(keys.map(k=>dot(q,k)/Math.sqrt(2))));
    const hidden = xs.map((x,i)=>{
      const state = layerNorm(x.map((v,k)=>v+sum(attention[i].map((p,j)=>p*values[j][k]))));
      const intermediates = state.map((v,k)=>v+0.35*state[(k+1)%4]);
      const activated = intermediates.map(v=>0.5*v*(1+Math.tanh(Math.sqrt(2/Math.PI)*(v+0.044715*v**3))));
      return layerNorm(state.map((v,k)=>v+0.5*activated[(k+1)%4]-0.25*activated[k]));
    });
    return {attention,features:hidden.map(h=>[(h[0]-h[2])/3,(h[1]-h[3])/3])};
  }

  function decodeTags(emissions, strength) {
    const n=emissions.length;
    // I cannot begin a span or immediately follow O at any slider setting.
    const trans=crfTransitions.map(row=>row.map(s=>Number.isFinite(s)?strength*s:-Infinity));
    function logsum(scores) {
      const max=Math.max(...scores);
      return max===-Infinity ? max : max+Math.log(sum(scores.map(x=>Math.exp(x-max))));
    }
    const forward=[emissions[0].map((v,j)=>j===2?-Infinity:v)], best=[[...forward[0]]], pointers=[];
    for (let t=1;t<n;t++) {
      const alpha=[], delta=[], prev=[];
      for (let j=0;j<tagNames.length;j++) {
        const candidates=best[t-1].map((v,k)=>v+trans[k][j]);
        const high=Math.max(...candidates);
        delta.push(emissions[t][j]+high);
        prev.push(candidates.indexOf(high));
        alpha.push(emissions[t][j]+logsum(forward[t-1].map((v,k)=>v+trans[k][j])));
      }
      forward.push(alpha); best.push(delta); pointers.push(prev);
    }
    const backward=Array(n);
    backward[n-1]=tagNames.map(()=>0);
    for (let t=n-2;t>=0;t--) {
      backward[t]=tagNames.map((_,k)=>logsum(trans[k].map((v,j)=>v+emissions[t+1][j]+backward[t+1][j])));
    }
    const logZ=logsum(forward[n-1]), bestScore=Math.max(...best[n-1]);
    const path=Array(n);
    path[n-1]=best[n-1].indexOf(bestScore);
    for (let t=n-2;t>=0;t--) path[t]=pointers[t][path[t+1]];
    return {path,logZ,bestScore,trans,marginals:forward.map((row,t)=>row.map((v,j)=>Math.exp(v+backward[t][j]-logZ)))};
  }

  function contextualTagging({encoder,example,strength}) {
    const words=sentences[example];
    let features, encoderPanel;
    if (encoder==='bilstm') {
      const {forward,backward}=representation(words,'bilstm');
      features=words.map((_,i)=>[forward[i].h,backward[i].h]);
      encoderPanel={title:'双向 LSTM 的上下文特征',columns:['词元','前向隐藏','反向隐藏'],heat:true,
        rows:words.map((word,i)=>[word,...features[i].map(round)]),note:'两条递归链分别读取左右上下文，拼接后进入相同的线性发射层。'};
    } else {
      const result=tinyEncoder(words);
      features=result.features;
      encoderPanel={title:'微型双向编码器的自注意力',columns:['查询 ↓ / 键 →',...words],heat:true,
        rows:words.map((word,i)=>[word,...result.attention[i].map(round)]),
        note:'固定四维表示与单个双向注意力头，含位置输入、残差、层归一化和前馈变换；使用教学权重。'};
    }
    const emissions=features.map(x=>tagWeights.map((w,k)=>dot(w,x)+tagBias[k]));
    const result=decodeTags(emissions, Number(strength));
    const independent=emissions.map(row=>tagNames[row.indexOf(Math.max(...row))]);
    return {summary:words.join(' ') + ' 的最佳整句标签为 ' + result.path.map(k=>tagNames[k]).join(' · ') +
      '。两个编码器共用同一组发射层参数、BIO 约束和转移参数；输出用于比较计算机制。',
      metrics:[['句级 log Z',round(result.logZ)],['最优路径得分',round(result.bestScore)],['路径后验',round(Math.exp(result.bestScore-result.logZ))]],
      panels:[
        {title:'给定整句时的位置标签后验',columns:['词元','P(O)','P(B)','P(I)','最佳路径标签'],heat:true,
          rows:words.map((word,i)=>[word,...result.marginals[i].map(round),tagNames[result.path[i]]]),
          path:{positions:words, states:tagNames, selected:result.path, starts:[0,1],
            transitions:result.trans.map(row => row.map(Number.isFinite))},
          note:'O 为实体外，B 为开始，I 为延续。前向–后向计算每个位置的边缘概率；末列由 Viterbi 整句回溯。'},
        {title:'上下文特征进入发射层',columns:['词元','O 得分','B 得分','I 得分','局部最高'],heat:true,
          rows:words.map((word,i)=>[word,...emissions[i].map(round),independent[i]]),
          note:'发射得分由线性映射得到。局部最高分独立选择，未使用转移偏好。'},
        {title:'缩放后的标签转移分数',columns:['前标签 ↓ / 后标签 →',...tagNames],heat:true,
          rows:tagNames.map((name,i)=>[name,...result.trans[i].map(v=>Number.isFinite(v)?round(v):'禁止')]),
          note:'句首或 O 后不能直接接 I。强度为 0 时仅保留硬约束。'},encoderPanel
      ]};
  }
  register({id:'contextual-crf',group,title:'BiLSTM-CRF 与 BERT 式编码器-CRF',pages:'第 20–21 页',
    description:'在同一 CRF 头前切换双向递归或自注意力编码器，观察发射、标签转移与整句解码。',
    controls:[{key:'encoder',label:'上下文编码器',value:'bilstm',options:[['bilstm','BiLSTM'],['tiny-bert','BERT 式微型编码器（教学权重）']]},
      {key:'example',label:'输入语境',value:'fruit',options:Object.entries(sentences).map(([id,words])=>[id,words.join(' ')])},
      {key:'strength',label:'转移偏好强度',type:'range',min:0,max:3,step:0.25,value:1}],compute:contextualTagging});
})();
