/* Small, fully enumerated teaching examples for interactive model experiments. */
(() => {
  'use strict';
  const {register} = window.WhyLabReview;
  const sum = numbers => numbers.reduce((total, value) => total + value, 0);
  const product = numbers => numbers.reduce((total, value) => total * value, 1);
  const bestIndex = numbers => numbers.indexOf(Math.max(...numbers));
  // Forward and backward recursions may reach the same half-unit from opposite sides.
  const rounded = number => Math.round((number + Number.EPSILON) * 1e6) / 1e6;
  const normalize = numbers => {
    const total = sum(numbers);
    return numbers.map(value => value / total);
  };
  function matrix(title, note, rowLabels, columns, values) {
    const rows = values.map((row, index) => [rowLabels[index], ...row.map(rounded)]);
    return {title, note, columns, rows, heat:true};
  }

  // Model 1/2 condition on the target sentence and the observed source length.
  const source = ['我', '吃'], target = ['NULL', 'I', 'eat'];
  const alignments = target.map((word, index) => [String(index), `${index} · ${word}`]);
  const alignmentPriors = {
    uniform:[[1/3, 1/3, 1/3], [1/3, 1/3, 1/3]],
    positional:[[0.1, 0.7, 0.2], [0.1, 0.2, 0.7]],
    swapped:[[0.1, 0.05, 0.85], [0.1, 0.85, 0.05]],
  };
  register({
    id:'ibm',
    description:'在“我 吃”和“I eat”之间选择两条连线，检查这组对齐占整句概率的多少。',
    controls:[
      {key:'mode', label:'对齐先验', value:'positional', options:[
        ['positional','Model 2 · 偏向同序'], ['uniform','Model 1 · 均匀先验'], ['swapped','Model 2 · 偏向换序'],
      ]},
      {key:'first', label:'“我”对齐到', value:'1', options:alignments},
      {key:'second', label:'“吃”对齐到', value:'2', options:alignments},
      {key:'lexicon', label:'词翻译概率 t(我 | I)', type:'range', min:0.05, max:0.9, step:0.05, value:0.8},
    ],
    compute(values) {
      const prior = alignmentPriors[values.mode];
      const lexical = [[0.1, Number(values.lexicon), 0.1], [0.1, 0.1, 0.7]];
      const scores = lexical.map((row, j) => row.map((prob, i) => prob * prior[j][i]));
      const alignment = [Number(values.first), Number(values.second)];
      const joint = product(scores.map((row, j) => row[alignment[j]]));
      const sentence = product(scores.map(sum));
      const best = scores.map(bestIndex);
      const columns = ['源词', ...target];
      return {
        summary:`选中“我 → ${target[alignment[0]]}、吃 → ${target[alignment[1]]}”。在 9 种词对齐中，这组的后验概率是 ${rounded(joint / sentence)}。`,
        metrics:[['指定对齐的联合概率',rounded(joint)], ['句子翻译概率',rounded(sentence)], ['最优对齐',`(${best.join(', ')})`]],
        panels:[
          {...matrix('词对得分', '点选每个源词对应的一格可改变连线。格内得分为 q × t，两个选中得分的乘积是指定对齐的联合概率。', source, columns, scores),
            cellControls:[{key:'first',options:['0','1','2']},{key:'second',options:['0','1','2']}]},
          matrix('位置先验 q(i | j, l, m)', '每个源词在 NULL、I 和 eat 三个目标位置上的先验之和为 1。', source, columns, prior),
          matrix('词翻译概率 t(f | e)', '列对应给定的英语词。这里只列出两个汉语词，其余概率留给其他词。', source, columns, lexical),
        ],
      };
    },
  });

  const tags = ['N', 'V'], words = ['学生','爱','学习'];
  const observations = {book:[0,1,2], repeated:[1,2,2], reversed:[2,1,0]};
  function hmmPass(tokens, initial, transition, emission) {
    const alpha = [initial.map((prob, k) => prob * emission[k][tokens[0]])];
    const delta = [alpha[0].slice()], backpointers = [];
    for (let t = 1; t < tokens.length; t++) {
      const forwardRow = [], bestRow = [], previous = [];
      for (let k = 0; k < tags.length; k++) {
        const obs = emission[k][tokens[t]];
        const arrivals = alpha[t-1].map((weight, i) => weight * transition[i][k] * obs);
        const paths = delta[t-1].map((weight, i) => weight * transition[i][k] * obs);
        forwardRow.push(sum(arrivals));
        previous.push(bestIndex(paths));
        bestRow.push(Math.max(...paths));
      }
      alpha.push(forwardRow);
      delta.push(bestRow);
      backpointers.push(previous);
    }
    const beta = Array(tokens.length);
    beta[tokens.length-1] = tags.map(() => 1);
    for (let t = tokens.length-2; t >= 0; t--) {
      beta[t] = transition.map(row => sum(row.map((prob, k) => prob * emission[k][tokens[t+1]] * beta[t+1][k])));
    }
    const likelihood = sum(alpha.at(-1));
    const gamma = alpha.map((row, t) => row.map((prob, k) => prob * beta[t][k] / likelihood));
    const path = [bestIndex(delta.at(-1))];
    for (let t = backpointers.length-1; t >= 0; t--) path.unshift(backpointers[t][path[0]]);
    return {alpha, beta, delta, gamma, path, backpointers, likelihood};
  }
  function emStep(tokens, transition, emission, pass) {
    const counts = transition.map(row => row.map(() => 0));
    for (let t = 0; t < tokens.length-1; t++) {
      counts.forEach((row, i) => row.forEach((_, k) => {
        const arrival = pass.alpha[t][i] * transition[i][k] * emission[k][tokens[t+1]];
        row[k] += arrival * pass.beta[t+1][k] / pass.likelihood;
      }));
    }
    const updatedTransition = counts.map(normalize);
    const updatedEmission = tags.map((_, k) => {
      const observed = words.map(() => 0);
      tokens.forEach((word, t) => { observed[word] += pass.gamma[t][k]; });
      return normalize(observed);
    });
    const initial = pass.gamma[0];
    const updated = hmmPass(tokens, initial, updatedTransition, updatedEmission);
    return {initial, updatedTransition, updatedEmission, likelihood:updated.likelihood};
  }
  register({
    id:'hmm-posterior',
    description:'沿同一张词性格观察所有路径之和、最优路径和各位置后验。可用一次 EM 更新检查参数学习。',
    controls:[
      {key:'view', label:'观察量', value:'posterior', options:[
        ['posterior','状态后验 γ'], ['forward','前向 α'], ['backward','后向 β'], ['viterbi','Viterbi δ 与回溯'], ['em','一次 Baum–Welch 更新'],
      ]},
      {key:'sentence', label:'观测序列', value:'book', options:[
        ['book','学生 / 爱 / 学习'], ['repeated','爱 / 学习 / 学习'], ['reversed','学习 / 爱 / 学生'],
      ]},
      {key:'emission', label:'动词发射“爱”的概率', type:'range', min:0.05, max:0.65, step:0.05, value:0.6},
    ],
    compute(values) {
      const tokens = observations[values.sentence];
      const initial = [0.8, 0.2], transition = [[0.4,0.6],[0.7,0.3]];
      const prob = Number(values.emission);
      const emission = [[0.6,0.1,0.3],[0.7-prob,prob,0.3]];
      const pass = hmmPass(tokens, initial, transition, emission);
      const backwardTotal = sum(pass.alpha[0].map((weight, k) => weight * pass.beta[0][k]));
      const marginals = pass.gamma.map(bestIndex);
      const pathName = path => path.map(k => tags[k]).join(' → ');
      const pos = tokens.map((word, t) => `${t+1} · ${words[word]}`);
      const stateCols = ['观测位置', 'N 名词性成分','V 动词'];
      const metrics = [['前向 P(观测)',rounded(pass.likelihood)], ['后向 P(观测)',rounded(backwardTotal)],
        ['最优路径联合概率',rounded(Math.max(...pass.delta.at(-1)))]];
      const views = {
        posterior:['给定整句的状态后验 γ', 'γ = α × β / P(观测)。每一行的后验之和为 1。', pass.gamma],
        forward:['前向概率 α', '从上往下读。每个位置汇总不同前驱的概率，再乘当前位置的发射概率。', pass.alpha],
        backward:['后向概率 β', '从下往上读。末行从 1 开始，每一步使用下一位置的发射概率。', pass.beta],
        viterbi:['最佳前缀的联合概率 δ', '每个格子只保留最大到达概率，从末行最大值沿指针回溯。', pass.delta],
      };
      let summary = `逐位置选后验最大值得到 ${pathName(marginals)}；整句 Viterbi 回溯得到 ${pathName(pass.path)}。`;
      const panels = [];
      if (values.view === 'em') {
        const fit = emStep(tokens, transition, emission, pass);
        summary = `用这一条序列的期望计数更新一次，P(观测) 从 ${rounded(pass.likelihood)} 变为 ${rounded(fit.likelihood)}。单句中缺失的词会得到零计数。`;
        panels.push(matrix('更新后的转移概率', '按各前驱状态归一化相邻状态对的期望计数。', tags, ['出发状态', ...tags], fit.updatedTransition));
        panels.push(matrix('更新后的发射概率', '按状态汇总每个词的后验计数，再逐行归一化。', tags, ['状态', ...words], fit.updatedEmission));
        metrics[2] = ['一次 EM 后 P(观测)',rounded(fit.likelihood)];
        panels.push({title:'更新后的初始概率', barMax:1, bars:tags.map((tag, i) => [tag,rounded(fit.initial[i])])});
      } else {
        const [title, note, rows] = views[values.view];
        const panel = matrix(title, note, pos, stateCols, rows);
        if (values.view === 'posterior') {
          panel.path = {positions:pos, states:tags, selected:marginals, kind:'marginals'};
        } else if (values.view === 'viterbi') {
          panel.path = {positions:pos, states:tags, selected:pass.path};
        }
        panels.push(panel);
        if (values.view === 'viterbi') {
          panels.push({title:'最佳前驱指针', columns:stateCols, rows:pos.map((token, t) =>
            [token, ...(t === 0 ? ['开始','开始'] : pass.backpointers[t-1].map(k => tags[k]))])});
        }
      }
      panels.push(matrix('初始转移与发射参数', '首位 P(N) = 0.8，P(V) = 0.2。每行前两列为转移概率，后三列为各词的发射概率。', tags,
        ['状态', '到 N','到 V', ...words], transition.map((row,k) => [...row, ...emission[k]])));
      return {summary, metrics, panels};
    },
  });
  // With the first character fixed at B, eight paths exhaust this four-character lattice.
  const chars = ['研','究','生','命'];
  const boundary = ['B','I'];
  const pathTypes = Array.from({length:8}, (_, i) => [0, (i >> 2) & 1, (i >> 1) & 1, i & 1]);
  function segments(path) {
    return chars.map((word,t) => (t > 0 && path[t] === 0 ? ' / ' : '') + word).join('');
  }
  function sequenceLabeling(mode, startScore, strength) {
    const local = [[0,0],[-1.0,1.4],[startScore,0.4],[0.85,0.1]];
    const transition = [[0, strength], [strength/2, -strength]];
    const paths = pathTypes.map(path => {
      let score = 0;
      for (let t = 1; t < path.length; t++) {
        const prev = path[t-1];
        const logits = local[t].map((value,k) => value + (mode === 'independent' ? 0 : transition[prev][k]));
        score += logits[path[t]];
        if (mode !== 'crf') score -= Math.log(sum(logits.map(Math.exp)));
      }
      return {path, weight:Math.exp(score)};
    });
    const normalizer = sum(paths.map(p => p.weight));
    paths.forEach(p => { p.probability = p.weight / normalizer; });
    paths.sort((a,b) => b.probability - a.probability);
    const marginals = chars.map((_,t) => boundary.map((_,k) =>
      sum(paths.filter(p => p.path[t] === k).map(p => p.probability))));
    return {paths, normalizer, local, transition, marginals};
  }
  register({
    id:'crf',
    description:'用“研究生命”的字符分数和标签转移分数，对比独立分类、MEMM 与线性链 CRF 的路径概率。',
    controls:[
      {key:'mode', label:'归一化方式', value:'crf', options:[
        ['crf','线性链 CRF · 整句'], ['memm','MEMM · 给定前一标签'], ['independent','独立 softmax · 单位置'],
      ]},
      {key:'begin', label:'“生”作词首的局部分数', type:'range', min:-2, max:2, step:0.1, value:0.5},
      {key:'transition', label:'转移特征权重', type:'range', min:0, max:3, step:0.25, value:1, when:{mode:['memm','crf']}},
    ],
    compute(values) {
      const model = sequenceLabeling(values.mode, Number(values.begin), Number(values.transition));
      const best = model.paths[0];
      const explanation = {
        crf:'对每条路径将字符分数和转移分数相加，再用所有路径的指数权重之和归一化。',
        memm:'在每个位置给定前一标签后做 softmax，随后沿路径连乘条件概率。',
        independent:'每个位置单独做 softmax，随后沿路径连乘。此模式只用字符分数。',
      };
      const metrics = [['最优切分',segments(best.path)], ['整条路径后验',rounded(best.probability)],
        values.mode === 'crf' ? ['句级配分函数 Z',rounded(model.normalizer)] : ['所有路径概率之和',rounded(model.normalizer)]];
      return {
        summary:`${explanation[values.mode]} 词“生”成为词首的边缘概率为 ${rounded(model.marginals[2][0])}。`,
        metrics,
        panels:[
          {...matrix('各字的边界概率', '本例用 B 表示一个词的起点，I 表示接在前字后面；首字固定为 B。各格汇总具有该标签的整句路径概率。', chars,
            ['字','B 词首','I 延续'], model.marginals),
            path:{positions:chars, states:boundary, selected:best.path, starts:[0]}},
          {title:'全部八种切分', note:'每个横条对应一条完整标签路径。', barMax:1, bars:model.paths.map(p => [segments(p.path), rounded(p.probability)])},
          {title:'字符局部分数', note:'教学特征给出各位置的两项线性打分。首字固定为 B，从第二个位置开始打分。', columns:['位置','B','I'],
            rows:chars.slice(1).map((word,t) => [word,...model.local[t+1]])},
          ...(values.mode === 'independent' ? [] : [{title:'相邻标签转移分数', note:'行是前一标签，列是当前标签。正值提高对应路径的原始得分。',
            columns:['前一标签', ...boundary], rows:boundary.map((tag,i) => [tag,...model.transition[i]])}]),
        ],
      };
    },
  });

  const cities = ['上海','上饶'];
  register({
    id:'dialogue',
    description:'系统听到目的地后，是直接出票，还是再问一句？调整识别可靠度和确认成本，比较三种策略。',
    controls:[
      {key:'mode', label:'对话策略', value:'pomdp', options:[
        ['pomdp','POMDP · 更新信念'], ['mdp','MDP · 目的地可观测'], ['fsa','FSA · 固定确认流程'],
      ]},
      {key:'scenario', label:'真实需求 / 识别结果', value:'01', options:[
        ['00','上海 / 上海'], ['01','上海 / 上饶'], ['10','上饶 / 上海'], ['11','上饶 / 上饶'],
      ]},
      {key:'accuracy', label:'识别正确的概率', type:'range', min:0.5, max:0.95, step:0.05, value:0.8, when:{mode:['pomdp','fsa']}},
      {key:'cost', label:'多问一轮的成本', type:'range', min:0, max:5, step:0.25, value:2},
    ],
    compute(values) {
      const actual = Number(values.scenario[0]), heard = Number(values.scenario[1]);
      const accuracy = Number(values.accuracy), cost = Number(values.cost);
      const likelihood = cities.map((_,i) => i === heard ? accuracy : 1-accuracy);
      const posterior = normalize(likelihood.map(p => 0.5*p));
      const observable = values.mode === 'mdp';
      const belief = observable ? cities.map((_,i) => Number(i === actual)) : posterior;
      const actions = ['出票至上海','出票至上饶','询问确认'];
      const actionValues = [18*belief[0]-8, 18*belief[1]-8, 10-cost];
      const chosen = values.mode === 'fsa' ? 2 : bestIndex(actionValues);
      const information = {
        pomdp:'先验两城各 0.5。本轮只根据识别结果更新信念，再比较三个动作的期望回报。',
        mdp:'系统直接观测真实目的地，用已知状态评价动作；识别误差不影响此策略。',
        fsa:'流程规定收到目的地后先确认，再按用户答复出票。概率表用于解释误识别风险。',
      };
      const steps = [`用户需求是去${cities[actual]}，识别器报告${cities[heard]}。`];
      if (chosen === 2) {
        steps.push(`系统询问“您想去${cities[heard]}吗？”并支付 ${cost} 点成本。`, `确认回合给出真实目的地${cities[actual]}，随后出票，回合结束。`);
      } else {
        steps.push(`系统选择${actions[chosen]}，回合结束。`);
      }
      const realized = chosen === 2 ? 10-cost : chosen === actual ? 10 : -8;
      const basis = observable ? '可观测目的地' : values.mode === 'fsa' ? '识别结果对应的目的地概率' : '听到目的地后的信念';
      const actionRule = values.mode === 'fsa'
        ? 'FSA 按固定流程询问确认。表中列出三个动作的回报供比较。'
        : '系统选择期望回报最高的动作，出票与询问并列时直接出票。';
      return {
        summary:`${information[values.mode]} 本次策略选择“${actions[chosen]}”。`,
        metrics:[['当前动作',actions[chosen]], ['该动作的期望回报',rounded(actionValues[chosen])], ['此情境实际回报',rounded(realized)]],
        panels:[
          {title:basis, note:observable ? '真实目的地完全可观测，其状态概率为 1。' : `识别结果为“${cities[heard]}”。按先验乘观测似然，再归一化。`,
            barMax:1, bars:cities.map((city,i) => [city,rounded(belief[i])])},
          {title:'一次确认后可结束的动作价值', note:'出票正确 +10，错误 −8。询问后按真实目的地出票，回报为 10 减去确认成本。' + actionRule,
            columns:['动作','真实上海','真实上饶','期望回报'], rows:[
              [actions[0],10,-8,rounded(actionValues[0])], [actions[1],-8,10,rounded(actionValues[1])], [actions[2],10-cost,10-cost,rounded(actionValues[2])],
            ]},
          {title:'本轮状态与动作', steps},
        ],
      };
    },
  });
})();
