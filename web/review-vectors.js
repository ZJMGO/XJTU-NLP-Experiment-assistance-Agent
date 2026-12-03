/* Small deterministic calculations for the review workbench. */
(() => {
  const {register} = window.WhyLabReview;
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const total = values => values.reduce((a, b) => a + b, 0);
  const fixed = (value, digits = 4) => Number(value.toFixed(digits));
  const sigmoid = x => 1 / (1 + Math.exp(-x));
  function softmax(scores) {
    const highest = Math.max(...scores);
    const weights = scores.map(x => Math.exp(x - highest));
    const sum = total(weights);
    return weights.map(x => x / sum);
  }

  const lmTokens = ['i', 'like', 'tea', 'coffee', 'water'];
  const lmEmbedding = [[1, 0], [0, 1], [0.8, 0.5], [0.5, 0.8], [-0.2, 0.4]];
  const lmHidden = [[0.7, -0.5, -0.2, 0.9], [-0.3, 0.8, 0.6, -0.4]];
  const lmOutput = [[-0.4, 0.1], [0.2, 0.6], [1.2, -0.4], [0.4, 0.8], [-0.3, -0.5]];
  const lmShortcut = [[0.1, -0.1, 0, 0], [0, 0.1, 0.1, -0.2], [0.4, 0, 0, 0.5],
    [0, 0.4, 0.3, 0], [-0.2, 0.1, 0, 0.1]];
  const lmContexts = [[0, 1], [1, 0], [2, 1], [1, 2]];
  register({
    id:'nnlm',
    description:'交换两个历史词，追踪拼接词向量、直接连接与下一词概率。',
    controls:[
      {key:'context', label:'历史词（左 → 右）', options:lmContexts.map(([a, b], i) => [String(i), lmTokens[a] + ' ' + lmTokens[b]]), value:'0'},
      {key:'direct', label:'输入到输出的连接', options:[['on','接入直接连接'],['off','仅经隐藏层']], value:'on'},
      {key:'target', label:'真实下一词', options:lmTokens.map(word => [word, word]), value:'tea'}
    ],
    compute({context, direct, target}) {
      const history = lmContexts[Number(context)];
      const inputs = history.flatMap(index => lmEmbedding[index]);
      const hidden = lmHidden.map(row => Math.tanh(dot(row, inputs)));
      const viaHidden = lmOutput.map(row => dot(row, hidden));
      const shortcut = lmShortcut.map(row => direct === 'on' ? dot(row, inputs) : 0);
      const logits = viaHidden.map((x, i) => x + shortcut[i]);
      const probabilities = softmax(logits);
      const selected = probabilities[lmTokens.indexOf(target)];
      const predicted = lmTokens[probabilities.indexOf(Math.max(...probabilities))];
      const parameters = 5 * 2 + 4 * 2 + 2 + 2 * 5 + 5 + (direct === 'on' ? 4 * 5 : 0);
      return {
        summary:`历史为 “${history.map(i => lmTokens[i]).join(' ')}” 时，概率最高的候选是 ${predicted}。本次监督目标为 ${target}，交叉熵取其概率的负自然对数。`,
        metrics:[['P(' + target + ')', fixed(selected)], ['交叉熵', fixed(-Math.log(selected))], ['参数个数', parameters]],
        panels:[
          {title:'下一词概率', barMax:1, bars:lmTokens.map((word, i) => [word, fixed(probabilities[i])]), note:'五个候选使用同一次 softmax，概率之和为 1（显示值经四舍五入）。'},
          {title:'两条路径对输出的贡献', columns:['候选词','隐藏层贡献','直接连接贡献','logit'],
            rows:lmTokens.map((word, i) => [word, fixed(viaHidden[i]), fixed(shortcut[i]), fixed(logits[i])]), heat:true},
          {title:'两个历史词如何进入网络', steps:[
            ...history.map((index, i) => `位置 ${i + 1}：${lmTokens[index]} → [${lmEmbedding[index].join(', ')}]`),
            `按位置拼接 → [${inputs.join(', ')}]；tanh 隐藏层 → [${hidden.map(x => fixed(x)).join(', ')}]。`,
            '固定教学权重；隐藏层和输出层的偏置取零，参数计数包含偏置。移除直接连接会少 4 × 5 个权重。'
          ]}
        ]
      };
    }
  });

  const wordLabels = ['w₁', 'w₂', 'w₃', 'w₄', 'w₅', 'w₆'];
  const frequencies = [6, 10, 40, 5, 30, 4];
  // Output-word vectors and Huffman internal-node vectors are separate parameters.
  const outputWeights = [[Math.log(4), 0], [0.2, 0.5], [0, 0], [0.2, -0.3], [-Math.log(3), 0], [-0.3, 0.1]];
  const branchWeights = [[0.2, -0.1], [-0.2, 0.6], [-Math.log(3), 0], [0, Math.log(1.5)], [Math.log(4), 0]];
  function huffmanPaths() {
    const queue = frequencies.map((count, index) => ({count, index, label:wordLabels[index]}));
    const merges = [];
    let i = 0;
    while (queue.length > 1) {
      queue.sort((a, b) => a.count - b.count || a.index - b.index);
      const [left, right] = queue.splice(0, 2);
      const count = left.count + right.count;
      const label = queue.length ? 'h' + (i + 1) : 'r';
      merges.push(`${left.label} (${left.count}) + ${right.label} (${right.count}) → ${label} (${count})`);
      queue.push({count, index:wordLabels.length + i, label, weights:branchWeights[i], left, right});
      i++;
    }
    const paths = [];
    function visit(node, trail) {
      if (!node.left) { paths[node.index] = trail; return; }
      visit(node.left, [...trail, {node, bit:0}]);
      visit(node.right, [...trail, {node, bit:1}]);
    }
    visit(queue[0], []);
    return {paths, merges};
  }
  const tree = huffmanPaths();
  register({
    id:'word2vec-objectives', title:'Word2Vec 输出层与采样',
    description:'比较全词表归一化、Huffman 路径和正负词对各自优化的量。',
    controls:[
      {key:'objective', label:'输出目标', options:[['tree','层次 softmax'],['negative','负采样'],['full','全词表 softmax']], value:'tree'},
      {key:'output', label:'目标词', options:wordLabels.map((word, i) => [String(i),word]), value:'1'},
      {key:'strength', label:'输入向量第一维', type:'range', min:0, max:2, step:0.25, value:1}
    ],
    compute({objective, output, strength}) {
      const hidden = [Number(strength), 1];
      const selected = Number(output);
      const scores = outputWeights.map(row => dot(row, hidden));
      if (objective === 'negative') {
        // Replay a fixed pair of noise draws. Never use the true target as a negative.
        const negatives = [2, 4, 5, 3].filter(i => i !== selected).slice(0, 2);
        const terms = [selected, ...negatives].map((index, i) => {
          const positive = i === 0;
          const signal = sigmoid(scores[index]);
          return {index, positive, signal, loss:-Math.log(positive ? signal : 1 - signal)};
        });
        const noiseWeights = frequencies.map(f => f ** 0.75);
        const noiseTotal = total(noiseWeights);
        return {
          summary:`对 ${wordLabels[selected]} 使用一个正例，并重放两个噪声词。三个二分类损失相加；各词的“为正例概率”可以同时很高。`,
          metrics:[['二分类项', terms.length], ['损失之和', fixed(total(terms.map(t => t.loss)))], ['输入表示', hidden.join(', ')]],
          panels:[
            {title:'正负词对的损失', columns:['输出词','标签','内积','P(正例)','损失贡献'], heat:true,
              rows:terms.map(t => [wordLabels[t.index], t.positive ? '正例' : '负例', fixed(scores[t.index]), fixed(t.signal), fixed(t.loss)])},
            {title:'噪声分布 Pₙ ∝ 词频⁰·⁷⁵', barMax:1, bars:wordLabels.map((word, i) => [word, fixed(noiseWeights[i] / noiseTotal)]),
              note:'本次固定重放两个负样本。改变输入向量，可逐项核对负例与正例对损失的贡献。'}
          ]
        };
      }
      if (objective === 'full') {
        const p = softmax(scores);
        return {
          summary:`输入 [${hidden.join(', ')}] 与全部六个输出向量计算内积，目标词与其他五词共享同一 softmax 分母。`,
          metrics:[['输出内积数', scores.length], ['目标词概率', fixed(p[selected])], ['负对数似然', fixed(-Math.log(p[selected]))]],
          panels:[
            {title:'词表概率', barMax:1, bars:wordLabels.map((word, i) => [word, fixed(p[i])])},
            {title:'输出词分数', columns:['候选词','内积','指数权重','归一化概率'], heat:true,
              rows:wordLabels.map((word, i) => [word, fixed(scores[i]), fixed(Math.exp(scores[i])), fixed(p[i])])}
          ]
        };
      }
      const paths = tree.paths.map(path => path.map(({node, bit}) => {
        const left = sigmoid(dot(node.weights, hidden));
        return {label:node.label, bit, left, probability:bit === 0 ? left : 1 - left};
      }));
      const selectedPath = paths[selected];
      const probability = path => path.reduce((p, branch) => p * branch.probability, 1);
      const targetProbability = probability(selectedPath);
      return {
        summary:`${wordLabels[selected]} 的编码为 ${selectedPath.map(x => x.bit).join('')}。沿路径相乘：${selectedPath.map(x => fixed(x.probability)).join(' × ')} = ${fixed(targetProbability)}。`,
        metrics:[['路径内积数', selectedPath.length], ['目标词概率', fixed(targetProbability)], ['负对数似然', fixed(-Math.log(targetProbability))]],
        panels:[
          {title:'沿 Huffman 树选择分支', columns:['内部节点','编码位','P(左)','选中分支概率'], heat:true,
            rows:selectedPath.map(x => [x.label, x.bit, fixed(x.left), fixed(x.probability)]), note:'左分支编码为 0，取 σ(h·θ)；右分支编码为 1，取其补数。'},
          {title:'全部叶子的路径概率', barMax:1, bars:wordLabels.map((word, i) => [word, fixed(probability(paths[i]))])},
          {title:'按频数合并最小的两个节点', steps:tree.merges, note:'词频确定路径；分支概率由输入表示和内部节点参数决定。'}
        ]
      };
    }
  });
  const gloveTerms = ['我', '爱', '热', '冰', '茶', '咖啡'];
  const gloveCorpus = ['我 爱 热 茶', '我 爱 热 茶', '我 爱 冰 茶', '我 爱 冰 咖啡', '我 爱 热 咖啡'];
  function cooccurrences(sentences, radius) {
    const matrix = gloveTerms.map(() => gloveTerms.map(() => 0));
    for (const sentence of sentences) {
      const ids = sentence.split(' ').map(word => gloveTerms.indexOf(word));
      ids.forEach((focus, pos) => {
        for (let nearby = Math.max(0, pos - radius); nearby <= Math.min(ids.length - 1, pos + radius); nearby++) {
          if (nearby !== pos) matrix[focus][ids[nearby]] += 1 / Math.abs(nearby - pos);
        }
      });
    }
    return matrix;
  }
  function fitGlove(matrix, epochs) {
    // Separate target and context embeddings, with a fixed nonsymmetric initialization.
    const target = gloveTerms.map((_, i) => [0.18 * Math.sin(i + 1), 0.18 * Math.cos(i + 2)]);
    const context = gloveTerms.map((_, i) => [0.2 * Math.cos(i + 3), 0.2 * Math.sin(2 * i + 1)]);
    const bias = gloveTerms.map(() => 0), contextBias = gloveTerms.map(() => 0);
    const pairs = [];
    matrix.forEach((row, i) => row.forEach((count, j) => {
      if (count > 0) pairs.push({i, j, expected:Math.log(count), weight:Math.min(1, (count / 4) ** 0.75)});
    }));
    const estimate = (i, j) => dot(target[i], context[j]) + bias[i] + contextBias[j];
    const loss = () => total(pairs.map(p => p.weight * (estimate(p.i, p.j) - p.expected) ** 2));
    const initialLoss = loss();
    for (let epoch = 0; epoch < epochs; epoch++) {
      for (const {i, j, expected, weight} of pairs) {
        const step = 0.035 * 2 * weight * (estimate(i, j) - expected);
        for (let k = 0; k < 2; k++) {
          const previous = target[i][k];
          target[i][k] -= step * context[j][k];
          context[j][k] -= step * previous;
        }
        bias[i] -= step;
        contextBias[j] -= step;
      }
    }
    return {initialLoss, finalLoss:loss(), estimate};
  }
  function twoContextSvd(matrix) {
    // Exact 2-column SVD: the major right singular vector diagonalizes X^T X.
    const heat = matrix.map(row => row[2]), ice = matrix.map(row => row[3]);
    const hh = dot(heat, heat), ii = dot(ice, ice), hi = dot(heat, ice);
    const angle = 0.5 * Math.atan2(2 * hi, hh - ii);
    const x = Math.cos(angle), y = Math.sin(angle);
    const scores = heat.map((v, i) => v * x + ice[i] * y);
    return {x, y, scores, singular:Math.sqrt(dot(scores, scores))};
  }
  const glovePairs = [[4, 2], [4, 3], [5, 2], [5, 3]];
  register({
    id:'glove',
    description:'加入“冰茶”例句，观察共现计数、SVD 投影和 GloVe 的加权拟合。',
    controls:[
      {key:'repeat', label:'追加“我 爱 冰 茶”的句数', type:'range', min:0, max:4, step:1, value:0},
      {key:'window', label:'上下文窗口半径', options:[['1','左右各 1 个词'],['2','左右各 2 个词']], value:'1'},
      {key:'epochs', label:'GloVe 训练轮数', type:'range', min:0, max:100, step:5, value:20},
      {key:'pair', label:'检查词对（中心词 / 上下文）', options:glovePairs.map(([i,j], k) => [String(k), gloveTerms[i] + ' / ' + gloveTerms[j]]), value:'0'}
    ],
    compute({repeat, window:radius, epochs, pair}) {
      const sentences = [...gloveCorpus, ...Array(Number(repeat)).fill('我 爱 冰 茶')];
      const matrix = cooccurrences(sentences, Number(radius));
      const trained = fitGlove(matrix, Number(epochs));
      const [i, j] = glovePairs[Number(pair)];
      const count = matrix[i][j], expected = Math.log(count), prediction = trained.estimate(i, j);
      const svd = twoContextSvd(matrix);
      return {
        summary:`${sentences.length} 个短句中，“${gloveTerms[i]} / ${gloveTerms[j]}”的加权共现为 ${fixed(count)}。训练 ${epochs} 轮后，该词对的拟合值为 ${fixed(prediction)}，目标 log X 为 ${fixed(expected)}。`,
        metrics:[['初始加权损失', fixed(trained.initialLoss)], ['当前加权损失', fixed(trained.finalLoss)], ['选中词对的权重', fixed(Math.min(1, (count / 4) ** 0.75))]],
        panels:[
          {title:'全语料词对共现 X', columns:['中心词 / 上下文', ...gloveTerms], heat:true, focusCell:[i, j + 1],
            rows:matrix.map((row,k) => [gloveTerms[k], ...row]), note:'逐句左右滑窗。相距 1 个位置计 1，相距 2 个位置计 0.5；跨句不计。'},
          {title:'GloVe 对数共现拟合', columns:['词对','log X','向量内积＋双偏置','加权平方误差'], heat:true, focusRow:Number(pair),
            rows:glovePairs.map(([a,b]) => {
              const value = matrix[a][b];
              const error = trained.estimate(a,b) - Math.log(value);
              return [gloveTerms[a] + ' / ' + gloveTerms[b], fixed(Math.log(value)), fixed(trained.estimate(a,b)), fixed(Math.min(1,(value/4)**0.75)*error**2)];
            }), note:'两套二维向量从相同初值重训。只优化非零词对，权重为 min(1, (X/4)⁰·⁷⁵)。'},
          {title:'两列共现的秩一 SVD', columns:['中心词','与热共现','与冰共现','第一轴投影'], heat:true, focusRow:i,
            rows:matrix.map((row, k) => [gloveTerms[k], row[2], row[3], fixed(svd.scores[k])]),
            note:`取原矩阵的“热、冰”两列。第一右奇异向量为 [${fixed(svd.x)}, ${fixed(svd.y)}]，最大奇异值为 ${fixed(svd.singular)}。投影只随共现计数改变。`},
          {title:'本次训练语料', steps:[...new Set(sentences)].map(sentence => `${sentence}　× ${sentences.filter(s => s === sentence).length}`)}
        ]
      };
    }
  });

  const classVocab = ['好','坏','电影'], classNames = ['正面','负面'];
  const classTraining = [
    {tokens:[0,0,2], label:0}, {tokens:[0], label:0},
    {tokens:[1,1,2], label:1}, {tokens:[1], label:1}
  ];
  const queries = [[0,0,2], [0,2], [1,1,2], [0,1,2], [2]];
  const displayTokens = tokens => tokens.map(i => classVocab[i]).join(' / ');
  function tokenCounts(tokens, binary = false) {
    const counts = classVocab.map(() => 0);
    for (const i of tokens) counts[i] = binary ? 1 : counts[i] + 1;
    return counts;
  }
  function vectorize(tokens, idf) {
    const values = tokenCounts(tokens).map((count, i) => count * idf[i]);
    const norm = Math.sqrt(dot(values, values));
    return values.map(v => norm > 0 ? v / norm : 0);
  }
  function multinomial(tokens, binary) {
    const sums = classNames.map(() => classVocab.map(() => 0));
    for (const doc of classTraining) {
      tokenCounts(doc.tokens, binary).forEach((n,i) => { sums[doc.label][i] += n; });
    }
    const conditional = sums.map(row => row.map(n => (1 + n) / (total(row) + row.length)));
    const counts = tokenCounts(tokens, binary);
    const logits = conditional.map(row => Math.log(0.5) + total(row.map((p, i) => counts[i] * Math.log(p))));
    return {scores:softmax(logits), conditional, counts};
  }
  function meanClassifier(tokens) {
    // Toy fastText classifier: average learned word vectors, no subword features.
    const embeddings = [[0.1,0.2],[-0.2,0.1],[0,0]];
    const output = [[0.15,0.05],[-0.15,-0.05]];
    function pooled(ids) {
      return [0,1].map(k => total(ids.map(i => embeddings[i][k])) / ids.length);
    }
    for (let epoch = 0; epoch < 60; epoch++) {
      for (const doc of classTraining) {
        const h = pooled(doc.tokens);
        const scores = softmax(output.map(row => dot(row, h)));
        const delta = scores.map((p,y) => p - Number(y === doc.label));
        const dh = [0,1].map(k => total(delta.map((e,y) => e * output[y][k])));
        for (let y = 0; y < output.length; y++) {
          for (let k = 0; k < 2; k++) output[y][k] -= 0.15 * delta[y] * h[k];
        }
        for (const i of doc.tokens) {
          for (let k = 0; k < 2; k++) embeddings[i][k] -= 0.15 * dh[k] / doc.tokens.length;
        }
      }
    }
    const h = pooled(tokens);
    return {scores:softmax(output.map(row => dot(row,h))), pooled:h, embeddings};
  }
  register({
    id:'knn',
    description:'用同一批标注文本，比较邻居投票、词频证据与平均词向量分类。',
    controls:[
      {key:'query', label:'待评分文本', options:queries.map((tokens,i) => [String(i), displayTokens(tokens)]), value:'0'},
      {key:'k', label:'参与投票的近邻数', options:[['1','K = 1'],['3','K = 3']], value:'1'},
      {key:'detail', label:'查看分类证据', options:[['knn','KNN · TF-IDF'],['nb','多项式朴素贝叶斯'],['binary','布尔化多项式 NB'],['fast','简化 fastText']], value:'knn'}
    ],
    compute({query, k, detail}) {
      const tokens = queries[Number(query)];
      const idf = classVocab.map((_, i) => Math.log(classTraining.length / classTraining.filter(doc => doc.tokens.includes(i)).length));
      const vector = vectorize(tokens, idf);
      const neighbors = classTraining.map((doc, i) => ({
        ...doc, i, similarity:dot(vector, vectorize(doc.tokens, idf))
      })).sort((a,b) => b.similarity - a.similarity || a.i - b.i);
      const votes = [0,0], count = Number(k);
      neighbors.slice(0, count).forEach(doc => votes[doc.label]++);
      const last = neighbors[count - 1], next = neighbors[count];
      const tiedAtCutoff = next && last.similarity === next.similarity && last.label !== next.label;
      const cutoffNote = tiedAtCutoff
        ? `第 ${count} 名与下一篇文档的相似度同为 ${fixed(last.similarity)}，标签相反。最后一票按训练文档顺序计入${classNames[last.label]}。`
        : '';
      const nb = multinomial(tokens, false), bin = multinomial(tokens, true), fast = meanClassifier(tokens);
      const result = scores => Math.abs(scores[0] - scores[1]) < 1e-10 ? '平局' : classNames[scores[0] > scores[1] ? 0 : 1];
      const methods = [['KNN 票数',votes],['多项式 NB 后验',nb.scores],['布尔化 NB 后验',bin.scores],['fastText 输出',fast.scores]];
      const detailPanel = detail === 'knn' ?
        {title:'近邻与投票', columns:['按相似度排序','标签','余弦相似度','入选'], heat:true,
          rows:neighbors.map((doc,i) => [displayTokens(doc.tokens), classNames[doc.label], fixed(doc.similarity), i < count ? '计票' : '—']),
          note:'从四篇训练文档估计 IDF = ln(N/df)。以 TF-IDF 归一化向量取余弦，相似度相同按原语料顺序排列。'} :
        detail === 'fast' ?
        {title:'学习到的二维词向量', columns:['词项','分量 1','分量 2','输入词频'], heat:true,
          rows:fast.embeddings.map((row,i) => [classVocab[i], ...row.map(x => fixed(x)), tokenCounts(tokens)[i]]),
          note:`对四篇样本训练 60 轮。输入词向量平均得到 [${fast.pooled.map(x => fixed(x)).join(', ')}]，经线性层、softmax 输出两类概率；此例只用单词特征。`} :
        {title:detail === 'binary' ? '文档内词频截断为 1' : '按词频累积贝叶斯证据', columns:['词项','输入计数','P(词|正面)','P(词|负面)'], heat:true,
          rows:classVocab.map((word, i) => {
            const model = detail === 'binary' ? bin : nb;
            return [word, model.counts[i], ...model.conditional.map(row => fixed(row[i]))];
          }), note:'两类先验各 1/2，按加一平滑估计类内词概率。布尔化模式同时截断每篇训练文档和待评分文本的词频。'};
      return {
        summary:`“${displayTokens(tokens)}”的 KNN 投票为正面 ${votes[0]} 票、负面 ${votes[1]} 票。${cutoffNote}`,
        metrics:[['KNN 标签', result(votes)], ['NB 正面后验', fixed(nb.scores[0])], ['布尔化 NB 正面后验', fixed(bin.scores[0])]],
        panels:[detailPanel, {title:'同一输入的分类结果', columns:['决策依据','正面','负面','预测'],
          rows:methods.map(([method,scores]) => [method, ...scores.map(x => fixed(x)), result(scores)]),
          note:'四篇标注短文用于训练。表中数值是各分类器对当前输入的预测。'}]
      };
    }
  });
  const boundaryExamples = [
    {x:[2,0], y:1}, {x:[1,0], y:1}, {x:[2,1], y:1},
    {x:[0,2], y:-1}, {x:[0,1], y:-1}, {x:[1,2], y:-1}
  ];
  function fitBoundary(examples, lambda, loss) {
    const weights = [0,0];
    let bias = 0;
    // Full-batch descent; for the SVM use the zero subgradient at margin = 1.
    for (let epoch = 0; epoch < 800; epoch++) {
      const gradient = weights.map(w => lambda * w);
      let biasGrad = 0;
      for (const {x,y} of examples) {
        const margin = y * (dot(weights,x) + bias);
        const influence = loss === 'maxent' ? -y * sigmoid(-margin) : (margin < 1 ? -y : 0);
        for (let k = 0; k < 2; k++) gradient[k] += influence * x[k] / examples.length;
        biasGrad += influence / examples.length;
      }
      const rate = 0.3 / Math.sqrt(1 + epoch / 12);
      for (let k = 0; k < 2; k++) weights[k] -= rate * gradient[k];
      bias -= rate * biasGrad;
    }
    const score = features => dot(weights, features) + bias;
    const risk = margin => loss === 'maxent' ? Math.log1p(Math.exp(-margin)) : Math.max(0, 1 - margin);
    const meanLoss = total(examples.map(({x,y}) => risk(y * score(x)))) / examples.length;
    return {weights, bias, score, risk, objective:meanLoss + 0.5 * lambda * dot(weights,weights)};
  }
  register({
    id:'linear-classifiers',
    description:'在相同的情感词计数上训练两种线性分类器，观察概率、间隔和决策边界。',
    controls:[
      {key:'method', label:'决策图上的分类器', options:[['maxent','二分类最大熵'],['svm','线性 SVM']], value:'maxent'},
      {key:'positive', label:'“好”的次数', type:'range', min:0, max:3, step:1, value:2},
      {key:'negative', label:'“坏”的次数', type:'range', min:0, max:3, step:1, value:1},
      {key:'penalty', label:'L2 正则系数 λ', options:[['0.05','0.05'],['0.2','0.2'],['1','1.0']], value:'0.2'},
      {key:'contradiction', label:'训练集', options:[['off','六条短句'],['on','加一条矛盾标注']], value:'off'}
    ],
    compute({method, positive, negative, penalty, contradiction}) {
      const examples = contradiction === 'on' ? [...boundaryExamples, {x:[2,0], y:-1}] : boundaryExamples;
      const maxent = fitBoundary(examples, Number(penalty), 'maxent');
      const svm = fitBoundary(examples, Number(penalty), 'svm');
      const selected = method === 'maxent' ? maxent : svm;
      const x = [Number(positive), Number(negative)], score = selected.score(x);
      const label = score => Math.abs(score) < 1e-6 ? '边界' : score > 0 ? '正面' : '负面';
      const coords = [0,1,2,3];
      const kind = method === 'maxent' ? '对数损失' : '合页损失';
      return {
        summary:`输入有 ${x[0]} 个“好”、${x[1]} 个“坏”。最大熵模型的正面概率为 ${fixed(sigmoid(maxent.score(x)))}；SVM 的有符号分数为 ${fixed(svm.score(x))}，预测为${label(svm.score(x))}。`,
        metrics:[['当前预测', label(score)], ['当前分数 f(x)', fixed(score)], ['训练目标值', fixed(selected.objective)]],
        panels:[
          {title:'决策图 · 有符号分数', columns:['“坏”次数 / “好”次数', ...coords.map(i => '好 × ' + i)],
            rows:coords.map(n => ['坏 × ' + n, ...coords.map(p => fixed(selected.score([p,n])))]), heat:true, focusCell:[x[1],x[0]+1],
            note:`正值判正面，负值判负面，边界为 f(x) = 0。方框标出当前输入（好 × ${x[0]}，坏 × ${x[1]}）。`},
          {title:'相同输入上的两个判决', columns:['分类器','“好”的权重','“坏”的权重','偏置','f(x)','预测'],
            rows:[['MaxEnt', maxent], ['SVM', svm]].map(([name, m]) => [name, ...m.weights.map(v => fixed(v)), fixed(m.bias), fixed(m.score(x)), label(m.score(x))]),
            note:'二分类最大熵通过 sigmoid 将线性分数转为概率；SVM 使用该分数决定类别，默认不产生概率。'},
          {title:'训练样本对损失的贡献', columns:['好 / 坏 计数','标签','有符号间隔 y·f(x)',kind],
            rows:examples.map(({x:features,y}) => {
              const margin = y * selected.score(features);
              return [features.join(' / '), y === 1 ? '正面' : '负面', fixed(margin), fixed(selected.risk(margin))];
            }), heat:true, note:'两者均优化平均样本损失加 λ‖w‖²/2，偏置免正则。每次使用相同初值迭代 800 步；SVM 间隔达到 1 时该样本合页损失为零。'}
        ]
      };
    }
  });
})();
