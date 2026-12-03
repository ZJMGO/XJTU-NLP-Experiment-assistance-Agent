(() => {
  const app = document.getElementById('applied-app');
  const explicitModel = document.body.dataset.appliedModel;
  const model = explicitModel || new URLSearchParams(location.search).get('model');
  const metadata = (window.YUZHENG_MODELS || []).find(item => item.id === model);
  const charts = {...window.WHYLAB_APPLIED_CLASSIFICATION, ...window.WHYLAB_APPLIED_GENERATION};
  const chart = Object.hasOwn(charts, model) ? charts[model] : null;
  const guide = !explicitModel;
  const api = '/api/lesson/' + encodeURIComponent(model);
  let state;
  let guidePath;
  let updatePath;
  let busy = false;
  let activeRun;
  const exploration = {text: '', settings: null, trace: null, focusIndex: 0, history: [], busy: false, requestId: 0};
  const traces = new Map();
  const renders = new Map();

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function link(label, href, className = 'applied-link') {
    const node = el('a', label, className);
    node.href = href;
    return node;
  }

  function button(label, handler, className = 'applied-button') {
    const node = el('button', label, className);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }

  function section(title, className = 'applied-panel') {
    const node = el('section', null, className);
    node.append(el('h2', title));
    return node;
  }

  const number = value => typeof value !== 'number' || !Number.isFinite(value) ? '—'
    : value !== 0 && Math.abs(value) < 0.0001 ? value.toExponential(3) : value.toFixed(4);

  function table(headers, rows, caption) {
    const wrapper = el('div', null, 'applied-table-wrap');
    const layout = el('table');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', caption || headers.join(' / '));
    wrapper.dataset.scrollHint = '可横向滚动查看更多列';
    if (caption) layout.append(el('caption', caption));
    const header = layout.createTHead().insertRow();
    for (const label of headers) {
      const cell = el('th', label);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = layout.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      for (const value of row) {
        const cell = tr.insertCell();
        if (value instanceof Node) cell.append(value);
        else cell.textContent = value ?? '—';
      }
    }
    wrapper.append(layout);
    return wrapper;
  }

  function cards(pairs) {
    const list = el('dl', null, 'applied-cards');
    for (const [label, value] of pairs) {
      const item = el('div');
      item.append(el('dt', label), el('dd', value));
      list.append(item);
    }
    return list;
  }

  async function request(url, body) { return window.NLPLearning.requestJSON(url, body); }

  const intro = {
    hmm: ['从发射到回溯', '已知词性时，用发射概率衡量出现某个词的可能性。相邻词性由转移概率连接。Viterbi 为每个当前位置和候选词性保留一条最佳前缀，最后再用回溯指针恢复全句路径。', '先比较两条词性路径，再点击有分歧的词，读该候选的前驱与累计对数分数。'],
    'text-classifier': ['从词袋到类别分数', 'TF-IDF 用训练集文档频次估计词项权重。多项式朴素贝叶斯将类别先验和各词项的加权对数似然相加。归一化可对照类别分数，留出集指标用来观察固定数据划分上的分类表现。', '切换 TF-IDF、类别得分与留出集评估，核对词项权重、混淆矩阵及 Macro-F1。'],
    decoder: ['从因果注意力到下一个词元', '因果掩码阻止一个位置读取右侧位置。模型用末位表示计算下一词元的 logits，解码再按温度和 Top-k 筛选及采样。每生成一个词元，就把它加入下一步的上下文。', '先查掩码矩阵的右上角，再观察筛选前 logits 和实际进入采样的候选。模型参数由固定公式生成，未经过训练。'],
    pcfg: ['从区间表到句法树', '概率上下文无关文法给产生式分配概率。CKY 从短区间开始，在每个切分点合并左右成分。整句候选按规则概率乘积排序，回溯指针给出树的结构。', '在区间表里点击一个成分，再比较两棵树中的 PP 归属。本页使用固定的小型教学文法。'],
  };
  const theory = {
    hmm: {
      intuition: 'HMM 把不可直接观察的词性看作隐藏状态，把句子中的词看作观测。模型分别估计句首标签、相邻标签转移和标签发射某个词的概率。逐步贪心只保留上一步选中的标签；Viterbi 则为每个当前位置的每个标签保留最佳前缀，因此能比较完整句子的路径。',
      formula: 'δ₁(s) = log P(s | BOS) + log P(w₁ | s)\nδₜ(s) = maxᵣ [δₜ₋₁(r) + log P(s | r) + log P(wₜ | s)]\nψₜ(s) = argmaxᵣ [δₜ₋₁(r) + log P(s | r)]',
      steps: '先检查当前词的发射概率，再看每个候选标签从哪个前驱获得最高累计分数。句末还要加入转移到 EOS 的分数，之后沿 ψ 回溯得到全句路径。对数把概率乘积改成求和，避免长句连乘下溢。',
      limits: '这里的概率来自手工构造的小语料并使用 Add-One 平滑；词元必须以空格分开且属于固定词表。它用于解释动态规划，不代表真实规模词性标注器的精度。',
      prompts: ['为什么贪心会错过全句最优路径？', '回溯指针和累计对数分数分别表示什么？', 'Add-One 平滑改变了哪些概率？'],
    },
    'text-classifier': {
      intuition: '分类器先把文本变成无序的词袋特征。TF-IDF 提高当前文本中重要词的权重，同时用训练文档频次降低常见词的影响。多项式朴素贝叶斯将类别先验与各词特征的对数似然相加，选取得分最高的类别；α 为未见特征提供平滑。',
      formula: 'idf(t) = log((1 + N) / (1 + df(t))) + 1\ntfidf(t,d) = tf(t,d) × idf(t) / ||tfidf(d)||₂\nscore(c,d) = log P(c) + Σₜ xₜ log [(nₜ,c + α)/(Σᵥ nᵥ,c + α|V|)]',
      steps: '先在“TF-IDF 特征”页核对词频、文档频次和归一化权重；然后查看各类别先验与词项对数贡献如何累加；最后用混淆矩阵查看固定留出集上的分类结果。Macro-F1 先分别计算每类 F1，再对类别做等权平均。',
      limits: 'IDF 和类别参数仅由训练集拟合，留出集只用于评估。词袋忽略词序与否定范围；反复依据同一留出集调参会造成测试集泄漏。当前结果只代表固定数据与划分。',
      prompts: ['α 为什么会影响词项概率？', '某个词怎样改变类别得分？', '准确率和 Macro-F1 有什么区别？'],
    },
    decoder: {
      intuition: '自回归 Decoder 在位置 t 只能读取当前位置及其左侧上下文。Q 与 K 的相似度形成注意力分数，Softmax 得到权重后汇总 V。末位隐藏状态给出下一字符的 logits；温度调整分布尖锐程度，Top-k 限定参与抽样的候选集合。生成的字符再加入上下文，进入下一步。',
      formula: 'Attention(Q,K,V) = softmax(QKᵀ / √dₖ + M)V\nMᵢⱼ = 0 (j ≤ i),  −∞ (j > i)\npₜ = softmax(top_k(logitsₜ) / temperature)',
      steps: '先从热图对角线上方确认未来位置被遮挡；选择一个位置查看输入表示、Q/K/V、残差和前馈层；再对照候选 logits、Top-k 过滤结果、抽样值和选中字符。固定随机种子时，设置相同的运行可以复现抽样。',
      limits: '这是单层、单头、字符级的确定性教学模型，参数由固定公式生成且没有训练。它适合观察因果遮罩和采样计算，不适合据此判断语言质量或真实大模型表现。',
      prompts: ['为什么注意力矩阵右上角必须遮住？', '温度和 Top-k 分别改变什么？', '这次生成能说明模型学会语言了吗？'],
    },
    pcfg: {
      intuition: 'PCFG 在 CFG 产生式上附加概率。CKY 将句子切成区间：单词区间由词法规则初始化，更长区间枚举切分点和二元产生式，将左右子树与当前规则组合。最终整句 S 的候选按概率排序；回溯指针恢复对应的句法树。',
      formula: 'V_A(i,j) = max_{A→BC,k} [P(A→BC) × V_B(i,k) × V_C(k,j)]\nlog V_A(i,j) = max_{A→BC,k} [log P(A→BC) + log V_B + log V_C]',
      steps: '先点击 CKY 表中的短区间，查看词法规则；再沿更长区间检查产生式、切分点及左右候选名次；最后对照完整句的两棵候选树。调整 NP → NP PP 概率时，其补规则同步变化，可观察介词短语附着偏好如何改变。',
      limits: '教学文法只覆盖固定英文词表和少量产生式；每个非终结符、区间最多保留两个候选。因此展示的是受限文法中的概率解析，不是通用句法分析，也不等同于自然语言真实歧义概率。',
      prompts: ['CKY 为什么要枚举区间切分点？', 'NP 附着概率怎样影响 PP 的父节点？', '截断保留两个候选会带来什么限制？'],
    },
  };
  const curriculum = {
    hmm: [
      {id:'overview', code:'MODEL VIEW', title:'隐藏状态如何解释可见词语？', body:'HMM 将句子表示为两条同步序列：看得见的词元是观测，词性是隐藏状态。它用“当前词性只依赖前一词性”和“当前词只依赖当前词性”两项假设，把全句联合概率分解为初始、转移和发射概率。这里的独立性是为了构造可计算模型，并非语言本身真的互相独立。', formula:'P(s₁:T, w₁:T) = P(s₁)P(w₁|s₁) ∏ₜ₌₂ᵀ P(sₜ|sₜ₋₁)P(wₜ|sₜ)', tone:'purple', facts:[['输入词元数','tokens'],['候选词性','tags']], observe:'运行后选一个词元，比较它在贪心路径和 Viterbi 路径中的标签。', step:0},
      {id:'probabilities', code:'PARAMETERS', title:'初始、转移与发射概率从哪里来？', body:'有标注语料时，可以分别统计句首词性、相邻词性对和“词性—词语”共现，再按条件归一化。小语料中未见组合会得到零概率；Add-One 平滑给每个可能结果加一个伪计数，避免一条未见事件把整条路径概率压为零。转移目标包含普通词性以及句末 EOS。', formula:'P(s|r) = (count(r,s)+α)/(count(r,*)+α(|S|+1))\nP(w|s) = (count(s,w)+α)/(count(s,*)+α|V|)', tone:'mint', facts:[['标注样例','training_sentences'],['平滑 α','alpha']], observe:'在轨迹细节中展开概率表，核对当前词的发射概率和前一标签到候选标签的转移概率。', step:0},
      {id:'viterbi', code:'DYNAMIC PROGRAMMING', title:'为什么 Viterbi 要保留回溯指针？', body:'逐步贪心在每个位置只留下一个标签，早期局部选择可能堵住后续更好的路径。Viterbi 对每个当前位置和标签分别保留最高分前缀；由于未来只通过当前标签连接，较差的同标签前缀无需继续保存。ψ 记录取得最大值的前驱，供最后恢复路径。', formula:'δₜ(s) = maxᵣ [δₜ₋₁(r)+log P(s|r)+log P(wₜ|s)]\nψₜ(s) = argmaxᵣ [δₜ₋₁(r)+log P(s|r)]', tone:'blue', facts:[['当前词元','current_token'],['累计 Viterbi 分数','current_score']], observe:'沿轨迹表查看每个候选标签的最优前驱；对数分数越大，表示该前缀联合概率越高。', step:0},
      {id:'decode', code:'DECODE & BACKTRACK', title:'最优路径如何从句末恢复？', body:'到达句末后还要计入最后一个标签转移到 EOS 的概率，再选出终点状态。从这个状态沿 ψ 反向走过所有位置，就得到整句最优标签序列。最终比较的是完整路径的总概率，不是每个词元单独最可能的标签。', formula:'s*ₜ = argmaxₛ δ_T(s) + log P(EOS|s)\ns*ₜ₋₁ = ψₜ(s*ₜ)', tone:'purple', facts:[['贪心与 Viterbi','path_difference'],['Viterbi 全句分数','viterbi_score']], observe:'切换到句末位置，查看 EOS 分数和回溯起点，再比较整句两条标签路径。', step:'last'},
      {id:'experiment', code:'EXPERIMENT', title:'设计一次能检验解码差异的实验', body:'先写下你预计贪心和 Viterbi 会在哪个词元分歧，再运行同一句输入。对照时只改变解码策略，记录差异词元和完整路径分数；随后换一句结构不同的句子复验。若两种路径相同，只能说明这次输入没有暴露差异，不能证明贪心总是最优。', formula:'控制：输入与概率表固定\n变量：逐步贪心 ↔ Viterbi\n证据：标签差异、前驱指针、全句对数概率', tone:'mint', facts:[['当前分歧位置数','different_positions'],['本页数据范围','scope']], observe:'进入实验指导，先预测，再运行基线、对照和迁移复验。', step:0},
    ],
    'text-classifier': [
      {id:'representation', code:'FEATURES', title:'文本怎样变成可比较的特征？', body:'词袋把文本表示为词元计数，不保留词序。TF 表示一个词在当前文档中的频次；IDF 根据训练文档频次降低普遍词的影响。两者相乘并做 L2 归一化，形成稀疏向量。当前页面使用字符级词元，因此分词边界与中文词语边界并不相同。', formula:'idf(t) = log((1+N)/(1+df(t))) + 1\nxₜ = tf(t,d) × idf(t) / ||tfidf(d)||₂', tone:'purple', facts:[['输入词元','feature_count'],['训练词表大小','vocabulary'],['词表覆盖率','coverage']], observe:'选择 TF-IDF 特征步骤，核对词频、训练文档频次、IDF 和归一化权重。', step:0},
      {id:'likelihood', code:'NAIVE BAYES', title:'朴素贝叶斯怎样累加词项证据？', body:'多项式朴素贝叶斯依据训练集估计每个类别的先验，以及类别条件下各词项的概率。给定类别后，各词元被视为条件独立，因此整句似然可以分解为词项概率的乘积。实际计算改用对数，将乘法转成加法，并用 α 平滑零计数。', formula:'log P(c|d) ∝ log P(c) + Σₜ xₜ log P(t|c)\nP(t|c) = (nₜ,c+α)/(Σᵥnᵥ,c+α|V|)', tone:'mint', facts:[['类别数','class_count'],['平滑 α','alpha']], observe:'选择类别得分，展开某一类的词元贡献，观察单个词如何改变总分。', step:1},
      {id:'decision', code:'CLASS SCORES', title:'得分、概率与预测各代表什么？', body:'分类器为每个类别计算对数得分，分数最高者成为预测。对这些得分再做 softmax 可得到和为 1 的归一化数值，但朴素贝叶斯的模型假设与特征相关性可能使它不等于校准良好的真实置信度。阅读解释时，应回到先验和具体词项贡献。', formula:'ĉ = argmax_c score(c,d)\np(c|d) = softmax(score₁,…,score_C)', tone:'blue', facts:[['当前预测','prediction'],['前两类概率差','score_margin']], observe:'在类别得分表中比较先验、词项贡献与最终得分，不要只看预测标签。', step:1},
      {id:'evaluation', code:'HELD-OUT EVALUATION', title:'混淆矩阵和 Macro-F1 如何读？', body:'留出集用于检查未参与拟合的样本。混淆矩阵行是真实类别、列是预测类别；精确率回答“预测为某类的样本有多少正确”，召回率回答“该类真实样本找回多少”。Macro-F1 先分别算每类 F1，再等权平均，能避免大类完全主导汇总分数。', formula:'F1_c = 2 × Precision_c × Recall_c /(Precision_c+Recall_c)\nMacro-F1 = (1/C) Σ_c F1_c', tone:'purple', facts:[['留出样本','sample_count'],['准确率','accuracy'],['Macro-F1','macro_f1']], observe:'切到留出集评估，逐行检查错误，再对照每类 F1 与总体 Macro-F1。', step:2},
      {id:'experiment', code:'EXPERIMENT', title:'区分特征变化与评估变化', body:'先固定训练/留出划分和输入，只改变 α 或是否启用 TF-IDF，再记录类别得分、混淆矩阵和 Macro-F1。随后用新输入检查失败样例。重复依据同一留出集挑参数会逐渐把它变成调参数据；一次小语料结果也不足以代表真实部署效果。', formula:'基线：固定训练集、留出集与输入\n对照：一次只改一个特征或平滑设置\n复验：换输入，核对类别错误类型', tone:'mint', facts:[['训练样本','train_count'],['评估划分','split']], observe:'进入实验指导，用预测、基线、对照、证据核对和复验记录一条完整实验。', step:0},
    ],
    decoder: [
      {id:'factorization', code:'AUTOREGRESSIVE MODEL', title:'生成过程为什么按顺序展开？', body:'自回归语言模型把序列联合概率分解为每个位置在左侧上下文条件下的概率。训练时，目标是让当前位置预测下一个词元；生成时则从已有上下文开始，每一步选出一个新词元并追加到上下文，再进行下一步预测。', formula:'P(x₁:T) = ∏ₜ₌₁ᵀ P(xₜ | x₁:t−1)', tone:'purple', facts:[['输入长度','context_length'],['生成长度','generated_length']], observe:'选择任一生成步，核对本步上下文和被选中的下一个字符。', step:0},
      {id:'causal', code:'CAUSAL SELF-ATTENTION', title:'因果遮罩如何禁止读取未来？', body:'每个位置形成查询 Q、键 K、值 V。缩放点积得到查询与键的匹配分数；因果遮罩把 j>i 的未来键分数设为负无穷，因此 softmax 后权重为零。每行只能分配概率给当前位置及左侧位置。', formula:'Attention(Q,K,V)=softmax(QKᵀ/√dₖ + M)V\nMᵢⱼ=0 (j≤i), −∞ (j>i)', tone:'blue', facts:[['可见键数','visible_keys'],['未来遮挡数','masked_keys']], observe:'查看因果注意力矩阵，确认对角线上方的未来位置全部被遮住。', step:0},
      {id:'logits', code:'NEXT-TOKEN SCORES', title:'隐藏状态如何给出下一个字符？', body:'注意力输出经过残差、归一化和前馈变换，最终隐藏状态映射到词表中的一组 logits。logit 是未归一化分数；softmax 后才得到概率。页面提供位置级 Q/K/V 和中间向量，可用于追踪分数来源，但参数为固定教学构造，没有通过语料训练。', formula:'logitsₜ = W_out hₜ + b_out\np(xₜ₊₁|x₁:ₜ) = softmax(logitsₜ)', tone:'mint', facts:[['词表大小','vocabulary'],['当前隐藏位置','last_position']], observe:'展开位置级向量，并对照候选字符的原始 Logit 与概率。', step:0},
      {id:'sampling', code:'DECODING', title:'温度和 Top‑k 如何改变采样？', body:'温度缩放 logits 后再做 softmax：较低温度会放大相对差异，较高温度会让分布更平。Top-k 则只保留分数最高的 k 个候选并重新归一化。采样随机数决定本次选中项；固定种子与配置便于复现同一教学运行。', formula:'pₜ = softmax(logitsₜ / τ)\npₜ^(k) = Normalize(TopK(pₜ,k))', tone:'purple', facts:[['温度','temperature'],['Top-k','top_k'],['选中字元','selected_token']], observe:'对照 Top-k 候选、概率、随机抽样值和实际选中的字符。', step:'last'},
      {id:'experiment', code:'EXPERIMENT', title:'分别检验遮罩与采样设置', body:'先固定随机种子和上下文，改变 Top-k 做对照，再复原设置只调整温度；每次记录候选分布和续写差异。因果遮罩约束的是信息可见范围，温度与 Top-k 改变的是输出选择过程。由于本模型未训练，实验只能说明实现机制，不能证明文本质量或语言能力。', formula:'控制：相同上下文、固定种子\n变量：一次改变温度或 Top-k\n观察：候选分布、所选字符、后续上下文', tone:'mint', facts:[['教学参数','training_status'],['本次生成','generated_text']], observe:'进入实验指导，把对照和复验分开设计，并在报告中明确模型未训练。', step:0},
    ],
    pcfg: [
      {id:'grammar', code:'PROBABILISTIC GRAMMAR', title:'PCFG 比 CFG 多表达了什么？', body:'CFG 用产生式描述哪些结构合法；PCFG 再为每条产生式分配概率，同一左部下规则概率之和为 1。一个句子可能对应多棵合法树，规则概率与子树概率的乘积让解析器能够排序候选，而不是只回答“能否生成”。', formula:'Σ_{A→β} P(A→β) = 1\nP(tree) = ∏_{r∈tree} P(r)', tone:'purple', facts:[['文法规则','rule_count'],['候选解析树','parse_count']], observe:'展开文法概率，比较 NP → NP PP 与对应补规则的概率变化。', step:0},
      {id:'cky', code:'CKY DYNAMIC PROGRAMMING', title:'区间表怎样组合子树？', body:'CKY 从单词区间开始，应用词法规则得到初始成分。随后按跨度递增，枚举每个区间切分点、二元产生式以及左右子区间候选，将它们组合成更大的成分。区间表使子问题可以复用，避免重复枚举完整解析树。', formula:'V_A(i,j)=max_{A→BC,k} P(A→BC)V_B(i,k)V_C(k,j)\nlog V_A = max [log P(rule)+log V_B+log V_C]', tone:'blue', facts:[['句子词数','token_count'],['当前区间','current_span'],['当前候选数','current_candidates']], observe:'在 CKY 表中先选短区间，再选更长区间，比较规则、切分点和回溯指针。', step:0},
      {id:'ambiguity', code:'STRUCTURAL AMBIGUITY', title:'PP 附着为什么会产生不同树？', body:'介词短语可以修饰名词短语，也可以附着到动词短语。同一表层词序因此可能对应不同层级结构。改变 NP → NP PP 的概率时，程序同步调整同一左部的另一条规则，使规则概率仍归一化，再观察最佳树的附着位置是否翻转。', formula:'P(A→BC) × V_B(i,k) × V_C(k,j)\n同一左部规则总概率 = 1', tone:'mint', facts:[['NP 附着概率','np_attach_probability'],['最佳附着','attachment']], observe:'比较候选树中的 NP/VP 附着，并核对其规则概率和整树概率。', step:'last'},
      {id:'tree', code:'BACKPOINTERS & TREES', title:'从回溯指针恢复一棵树', body:'每个区间中的候选记录非终结符、使用规则、切分点和左右子候选名次。整句 S 的最优候选确定后，递归读取这些指针即可恢复括号化句法树。概率用于排序，不应把模型给出的相对分数直接解释为真实语义判断。', formula:'best tree = argmax_tree ∏_{r∈tree} P(r)\nparse tree ← rule + split + child ranks', tone:'purple', facts:[['是否完整解析','accepted'],['最优树概率','best_probability']], observe:'从整句候选向下读回溯信息，核对每个子区间如何组成父节点。', step:'last'},
      {id:'experiment', code:'EXPERIMENT', title:'用控制变量检验解析偏好', body:'先固定句子和其他规则，只调整 NP → NP PP 概率，记录最佳附着、整树概率与 CKY 候选。再把参数恢复并换一句输入复验。教学文法覆盖范围有限，保留候选数量也受限；结果只能说明这个小型 PCFG 在当前规则下的排序。', formula:'控制：句子与其他规则固定\n变量：NP 附着规则概率\n证据：区间候选、树结构、整树概率', tone:'mint', facts:[['当前附着参数','np_attach_probability'],['候选保留上限','candidate_limit']], observe:'打开实验指导，先预测哪棵树会胜出，再做参数对照和迁移复验。', step:0},
    ],
  };
  const settingLabels = {
    strategy: '解码方式', alpha: '平滑 α', top_k: 'Top-k', temperature: '温度',
    seed: '随机种子', max_new_tokens: '生成步数', np_attach_probability: 'NP → NP PP 概率',
  };
  const settingValue = value => value === 'greedy' ? '逐步贪心' : value === 'viterbi' ? 'Viterbi' : value;
  const formatSettings = settings => Object.entries(settings)
    .map(([key, value]) => settingLabels[key] + ' ' + settingValue(value)).join(' · ');
  const runLabels = {
    baseline: '基线', comparison: '对照', transfer_baseline: '复验基线', transfer_comparison: '复验对照',
  };
  const stages = ['预测', '基线', '对照', '取证', '解释', '复验预测', '复验', '报告'];
  const actions = ['predict', 'baseline', 'compare', 'evidence', 'explain', 'transfer_predict', 'transfer_run', 'report'];
  const fieldSets = {
    0: [['prediction', '我的运行前预测（可以填写“不确定”）', 400, true]],
    3: [['baseline_value', '基线证据', 32, false], ['comparison_value', '对照证据', 32, false]],
    4: [['explanation', '据此如何解释结果？请写出具体证据。', 600, true]],
    5: [['prediction', '换句后，你预计原来的发现是否还成立？', 400, true]],
    7: [['report', '对比两组实验及复验结果', 1200, true], ['limitations', '结论的适用范围', 600, true]],
  };

  function field(label, node) {
    const wrap = el('label', label, 'applied-field');
    wrap.append(node);
    return wrap;
  }

  function setBusy(form, value) {
    busy = value;
    form.setAttribute('aria-busy', String(value));
    for (const node of form.querySelectorAll('button, input, textarea, select')) node.disabled = value;
  }

  async function copyText(value) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const fallback = el('textarea');
    fallback.value = value;
    fallback.setAttribute('readonly', '');
    fallback.style.position = 'fixed';
    fallback.style.opacity = '0';
    document.body.append(fallback);
    fallback.select();
    const copied = document.execCommand('copy');
    fallback.remove();
    if (!copied) throw new Error('当前浏览器不支持复制，请手动选择证据。');
  }

  function traceClipboardText(trace, index, label) {
    let detail;
    if (model === 'text-classifier') {
      const classifierEvidence = [
        {features: trace.features, unknown_terms: trace.unknown_terms},
        {prediction: trace.prediction, class_scores: trace.class_scores},
        {evaluation: trace.evaluation},
      ][index];
      detail = classifierEvidence ? JSON.stringify(classifierEvidence, null, 2) : '当前分类器没有对应阶段证据。';
    } else {
      const step = trace.steps?.[index];
      detail = step ? JSON.stringify(step, null, 2) : '当前运行没有逐步轨迹。';
    }
    return [metadata.name, `输入：${trace.text}`, `步骤：${label || index + 1}`, detail,
      trace.scope ? `数据范围：${trace.scope}` : ''].filter(Boolean).join('\n');
  }

  function renderTrace(target, trace, label, preferredIndex = 0, onSelect = () => {}) {
    const labels = chart.steps(trace);
    let index = Math.max(0, Math.min(preferredIndex, labels.length - 1));
    const selection = el('select');
    for (const [position, name] of labels.entries()) {
      const option = el('option', name);
      option.value = position;
      selection.append(option);
    }
    const view = el('div', null, 'applied-trace-view');
    const status = el('p', label + ' · ' + trace.text, 'applied-trace-label');
    const before = button('上一步', () => select(index - 1));
    const after = button('下一步', () => select(index + 1));
    const controls = el('div', null, 'applied-trace-controls');
    if (labels.length) controls.append(field('观察位置', selection), before, after);
    function select(position) {
      if (position < 0 || position >= labels.length) return;
      index = position;
      target._stepIndex = index;
      const oldFocus = view.contains(document.activeElement);
      const oldChartFocus = document.activeElement?.classList.contains('applied-chart-cell');
      const tableScroll = [...view.querySelectorAll('.applied-table-wrap')]
        .map(wrapper => [wrapper.scrollLeft, wrapper.scrollTop]);
      selection.value = position;
      before.disabled = position === 0;
      after.disabled = position >= labels.length - 1;
      view.replaceChildren(...chart.render(trace, index, {el, table, number, cards, select, lesson: state.lesson}));
      [...view.querySelectorAll('.applied-table-wrap')].forEach((wrapper, scrollIndex) => {
        const saved = tableScroll[scrollIndex];
        if (saved) {
          wrapper.scrollLeft = saved[0];
          wrapper.scrollTop = saved[1];
        }
      });
      target._selectStep = select;
      onSelect(index);
      if (oldChartFocus) {
        view.querySelector('.applied-chart-cell.is-active')?.focus({preventScroll:true});
      } else if (oldFocus) {
        (target.closest('.applied-visual-panel') || selection).focus({preventScroll:true});
      }
    }
    selection.addEventListener('change', () => select(Number(selection.value)));
    target.replaceChildren(status, view, el('p', trace.scope, 'applied-muted'));
    target._selectStep = select;
    target._stepLabels = labels;
    target._stepIndex = index;
    target._trace = trace;
    target.prepend(controls);
    if (labels.length) select(index);
  }

  function renderExplorationAgent(prompts) {
    const panel = section('和 WhyLab 实验导师一起理解轨迹');
    panel.classList.add('applied-agent-panel');
    const status = el('p', '正在检查导师状态…', 'applied-agent-status');
    status.setAttribute('role', 'status');
    const layout = el('div', null, 'applied-agent-layout');
    const chat = el('section', null, 'applied-agent-chat');
    chat.setAttribute('aria-label', '实验导师对话');
    const thread = el('div', null, 'applied-agent-thread');
    thread.setAttribute('aria-live', 'polite');
    thread.append(agentMessage('assistant', '先运行一次，再选择你想追问的轨迹步骤。我会结合当前输入、设置和服务端重算的证据解释。'));
    const starters = el('div', null, 'applied-agent-starters');
    starters.setAttribute('role', 'group');
    starters.setAttribute('aria-label', '快捷问题');
    const form = el('form', null, 'applied-agent-form');
    const question = el('textarea');
    question.rows = 2;
    question.maxLength = 500;
    question.placeholder = '围绕当前高亮的轨迹步骤提问';
    question.required = true;
    const submit = el('button', '发送给实验导师', 'applied-button is-primary');
    submit.type = 'submit';
    submit.disabled = true;
    form.append(field('你的问题', question), submit);
    const evidence = el('p', '尚未运行模型。', 'applied-agent-evidence-value');
    const evidenceAside = el('aside', null, 'applied-agent-evidence');
    evidenceAside.append(el('h3', '当前证据'), evidence,
      el('p', '导师依据服务端重算的证据作答。输入内容仅用于当前会话。'));
    for (const prompt of prompts) {
      const starter = button(prompt, () => {
        question.value = prompt;
        form.requestSubmit();
      }, 'applied-agent-prompt');
      starter.disabled = true;
      starters.append(starter);
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      askExplorationAgent(question.value);
    });
    chat.append(starters, thread, form);
    layout.append(chat, evidenceAside);
    const note = el('p', '模型未接入时仍可获得本地步骤提示；接入个人 Key 可使用 AI 导师。平台服务按账号使用每日额度。', 'applied-muted');
    panel.append(status, layout, note);
    panel._agent = {status, thread, question, submit, starters, evidence};
    return panel;
  }

  function agentMessage(role, content) {
    const item = el('div', null, `applied-agent-message ${role}`);
    item.append(el('strong', role === 'user' ? '你' : 'WhyLab 实验导师'), el('p', content));
    return item;
  }

  let explorationPanel;
  let explorationStatus;
  function syncExplorationAgent() {
    if (!explorationPanel) return;
    const ready = Boolean(exploration.trace) && !exploration.busy;
    explorationPanel._agent.question.disabled = !ready;
    explorationPanel._agent.submit.disabled = !ready;
    for (const item of explorationPanel._agent.starters.querySelectorAll('button')) item.disabled = !ready;
  }

  function updateExplorationEvidence() {
    if (!explorationPanel || !exploration.trace) return;
    const trace = exploration.trace;
    let summary;
    if (model === 'hmm') {
      const token = trace.tokens[exploration.focusIndex];
      summary = `词元“${token}” · 贪心 ${trace.greedy_tags.join(' → ')} · Viterbi ${trace.viterbi_tags.join(' → ')}`;
    } else if (model === 'text-classifier') {
      summary = ['TF-IDF 特征', `预测 ${trace.prediction} · ${trace.features.length} 个输入词元`,
        `留出集 Macro-F1 ${number(trace.evaluation.macro_f1)} · ${trace.evaluation.sample_count} 条`][exploration.focusIndex];
    } else if (model === 'decoder') {
      const step = trace.steps[exploration.focusIndex];
      summary = `第 ${step.step} 步 · 上下文“${step.context_tokens.join('')}” · 选中“${step.selected_token}” · Top-k ${step.top_k}`;
    } else {
      const step = trace.steps[exploration.focusIndex];
      summary = `区间 ${step.start}–${step.end} · ${step.tokens.join(' ')} · ${trace.parses[0]?.attachment ? `最佳 PP 附着 ${trace.parses[0].attachment.toUpperCase()}` : '当前未得到完整解析'}`;
    }
    explorationPanel._agent.evidence.textContent = summary;
  }

  function resetExploration(message) {
    exploration.requestId += 1;
    exploration.busy = false;
    exploration.text = '';
    exploration.settings = null;
    exploration.trace = null;
    exploration.focusIndex = 0;
    exploration.history = [];
    if (explorationPanel) {
      explorationPanel._agent.thread.replaceChildren(agentMessage('assistant', message));
      explorationPanel._agent.evidence.textContent = '尚未运行模型。';
      explorationPanel._agent.status.textContent = explorationStatus || '先运行模型，再向导师提问。';
      syncExplorationAgent();
    }
  }

  function resetExplorationConversation(message) {
    exploration.requestId += 1;
    exploration.busy = false;
    exploration.history = [];
    if (explorationPanel) {
      explorationPanel._agent.thread.replaceChildren(agentMessage('assistant', message));
      explorationPanel._agent.status.textContent = explorationStatus
        ? `${explorationStatus} · 上下文已更新` : message;
      syncExplorationAgent();
    }
  }

  async function loadExplorationAgentStatus() {
    if (!explorationPanel) return;
    const status = explorationPanel._agent.status;
    try {
      const data = await request('/api/agent/status');
      explorationStatus = data.source === 'byok'
        ? `个人 Key · ${data.model || '自定义模型'} · 不限平台次数`
        : data.configured ? `课程服务 · ${data.model || '已连接'} · 今日剩余 ${data.remaining ?? '—'} 次`
          : '未接入模型 · 本地规则提示可用';
      status.textContent = explorationStatus;
      status.classList.toggle('is-offline', !data.configured);
    } catch (error) {
      explorationStatus = '导师状态暂不可用 · 本地规则提示仍可用';
      status.textContent = explorationStatus;
      status.classList.add('is-offline');
    }
  }

  window.addEventListener('yuzheng-agent-status', event => {
    const data = event.detail || {};
    explorationStatus = data.source === 'byok'
      ? `个人 Key · ${data.model || '自定义模型'} · 不限平台次数`
      : data.configured ? `课程服务 · ${data.model || '已连接'} · 今日剩余 ${data.remaining ?? '—'} 次`
        : '未接入模型 · 本地规则提示可用';
    if (explorationPanel) {
      explorationPanel._agent.status.textContent = explorationStatus;
      explorationPanel._agent.status.classList.toggle('is-offline', !data.configured);
    }
  });

  async function askExplorationAgent(question) {
    if (!exploration.trace || exploration.busy || !explorationPanel) return;
    const agent = explorationPanel._agent;
    const cleanQuestion = question.trim();
    if (!cleanQuestion) return;
    const requestId = ++exploration.requestId;
    exploration.busy = true;
    syncExplorationAgent();
    agent.thread.append(agentMessage('user', cleanQuestion));
    agent.thread.scrollTop = agent.thread.scrollHeight;
    agent.question.value = '';
    agent.status.textContent = '正在核对当前模型轨迹…';
    try {
      const result = await request(api + '/coach', {
        question: cleanQuestion,
        text: exploration.text,
        settings: exploration.settings,
        focus_index: exploration.focusIndex,
        history: exploration.history.slice(-4).map(turn => ({...turn, content: turn.content.slice(0, 300)})),
      });
      if (requestId !== exploration.requestId) return;
      agent.thread.append(agentMessage('assistant', result.feedback));
      agent.thread.scrollTop = agent.thread.scrollHeight;
      agent.evidence.textContent = formatAgentEvidence(result.evidence);
      exploration.history.push({role: 'user', content: cleanQuestion},
        {role: 'assistant', content: result.feedback});
      exploration.history = exploration.history.slice(-4);
      agent.status.textContent = result.source === 'model'
        ? `${explorationStatus || 'AI 导师已连接'} · 本次回答使用服务端证据`
        : `${explorationStatus || '规则提示'} · 当前回答基于本地实验步骤`;
      if (result.source === 'model') {
        agent.status.classList.remove('is-offline');
        document.dispatchEvent(new Event('nlp-agent-used'));
        loadExplorationAgentStatus();
      }
    } catch (error) {
      if (requestId !== exploration.requestId) return;
      agent.thread.append(agentMessage('assistant', error.message || '本次提问未完成，请重试。'));
      agent.status.textContent = '提问未完成 · 检查连接后可重试';
      agent.status.classList.add('is-offline');
    } finally {
      if (requestId === exploration.requestId) {
        exploration.busy = false;
        syncExplorationAgent();
      }
    }
  }

  function formatAgentEvidence(evidence) {
    if (!evidence) return '服务端已核对本次运行。';
    if (model === 'hmm') return `选中词元“${evidence.focus.token}” · 贪心 ${evidence.greedy_tags.join(' → ')} · Viterbi ${evidence.viterbi_tags.join(' → ')}`;
    if (model === 'text-classifier') {
      if (evidence.evaluation) return `${evidence.focus} · 准确率 ${(evidence.evaluation.accuracy * 100).toFixed(1)}% · Macro-F1 ${(evidence.evaluation.macro_f1 * 100).toFixed(1)}%`;
      if (evidence.class_scores) return `${evidence.focus} · 预测 ${evidence.prediction} · ${evidence.class_scores.map(row => `${row.label} ${(row.probability * 100).toFixed(1)}%`).join(' · ')}`;
      return `${evidence.focus} · 预测 ${evidence.prediction} · ${evidence.features?.length || 0} 项 TF-IDF 特征`;
    }
    if (model === 'decoder') return `第 ${evidence.focus.step} 步 · 上下文“${evidence.focus.context}” · 选中“${evidence.focus.selected_token}”`;
    return `区间 ${evidence.focus.span.join(' ')} · ${evidence.parses[0]?.attachment ? `最佳 PP 附着 ${evidence.parses[0].attachment.toUpperCase()}` : '未得到完整解析'}`;
  }

  function settingControl(key, value) {
    if (key === 'strategy') {
      const select = el('select');
      for (const choice of ['greedy', 'viterbi']) {
        const option = el('option', settingValue(choice));
        option.value = choice;
        select.append(option);
      }
      select.value = value;
      return select;
    }
    const input = el('input');
    const limits = {
      alpha: [0.05, 5, 0.05], top_k: [1, 31, 1], temperature: [0.1, 2, 0.1],
      seed: [0, 2147483647, 1], max_new_tokens: [1, 8, 1], np_attach_probability: [0.05, 0.95, 0.05],
    };
    input.type = 'number';
    [input.min, input.max, input.step] = limits[key];
    input.value = value;
    input.required = true;
    return input;
  }

  function hero(title, text, action) {
    const node = el('section', null, 'applied-hero model-intro');
    const description = el('div');
    description.append(el('h1', title), el('p', text));
    node.append(description, action);
    return node;
  }

  function renderExplanation() {
    const [title, description, prompt] = intro[model];
    const lesson = theory[model];
    const chapters = curriculum[model];
    document.title = metadata.name + ' · NLP WhyLab';
    const workbenchStages = {
      hmm: ['读取词元', '估计发射', '比较前驱', '累积路径', '回溯全句'],
      'text-classifier': ['构造 TF-IDF', '累加类别得分', '评估留出集'],
      decoder: ['读取上下文', '计算因果注意力', '形成 Logits', '筛选并采样'],
      pcfg: ['初始化短区间', '合并子区间', '计算规则概率', '恢复候选树'],
    };
    const explorer = hero(title, description, link('进入实验指导', metadata.guidePage));
    explorer.classList.add('applied-explainer-hero');
    const inputBar = el('form', null, 'applied-input-bar');
    inputBar.setAttribute('aria-label', '调整模型输入与设置');
    const inputHeading = el('div', null, 'applied-input-heading');
    inputHeading.append(el('h2', '输入与运行设置'), el('p', prompt, 'applied-muted'));
    const inputs = el('div', null, 'applied-fields applied-input-fields');
    const text = el('input');
    text.value = state.lesson.text;
    text.required = true;
    text.maxLength = 240;
    text.autocomplete = 'off';
    inputs.append(field('输入文本', text));
    const settings = {};
    for (const [key, value] of Object.entries(state.lesson.comparison)) {
      settings[key] = settingControl(key, value);
      inputs.append(field(settingLabels[key], settings[key]));
    }
    if (Object.keys(settings).length >= 2) inputs.classList.add('is-multi-setting');
    const example = button('恢复示例', () => {
      text.value = state.lesson.text;
      for (const [key, value] of Object.entries(state.lesson.comparison)) settings[key].value = value;
      inputBar.dispatchEvent(new Event('input'));
    }, 'applied-button');
    const submit = el('button', '运行并查看轨迹', 'applied-button is-primary');
    submit.type = 'submit';
    const row = el('div', null, 'applied-actions applied-input-actions');
    row.append(submit, example);
    const error = el('p', '', 'applied-error');
    error.setAttribute('role', 'alert');
    inputBar.append(inputHeading, inputs, row, error);

    const sidebar = el('aside', null, 'applied-workbench-sidebar');
    sidebar.append(el('span', '观察控制台', 'applied-workbench-kicker'));
    const counter = el('div', '00', 'applied-workbench-counter');
    const stepTotal = el('span', ' / ' + String(workbenchStages[model].length).padStart(2, '0'));
    counter.append(stepTotal);
    const stepTitle = el('h2', '等待运行');
    const stepDescription = el('p', '调整上方输入后运行模型，选择左侧步骤查看计算细节。');
    const transport = el('div', null, 'applied-workbench-transport');
    const previous = button('←', () => outcome._selectStep?.(outcome._stepIndex - 1), 'applied-step-arrow');
    previous.setAttribute('aria-label', '上一个计算步骤');
    const next = button('→', () => outcome._selectStep?.(outcome._stepIndex + 1), 'applied-step-arrow');
    next.setAttribute('aria-label', '下一个计算步骤');
    previous.disabled = true;
    next.disabled = true;
    transport.append(previous, next);
    const stepList = el('div', null, 'applied-workbench-steps');
    stepList.setAttribute('role', 'group');
    stepList.setAttribute('aria-label', '模型计算步骤');
    const defaultSteps = workbenchStages[model];
    let activeStepLabels = [];
    function renderStepList(labels = defaultSteps, activeIndex = -1) {
      activeStepLabels = [...labels];
      stepList.replaceChildren();
      labels.forEach((label, index) => {
        const control = button('', () => outcome._selectStep?.(index), 'applied-workbench-step');
        control.append(el('b', String(index + 1).padStart(2, '0')), el('span', label));
        control.setAttribute('aria-pressed', String(index === activeIndex));
        control.disabled = !exploration.trace;
        stepList.append(control);
      });
    }
    renderStepList();
    sidebar.append(counter, stepTitle, stepDescription, transport, stepList,
      el('p', '颜色用于定位输入、候选与当前计算。概率分数只说明模型在本次固定数据和设置下的排序。', 'applied-workbench-note'));

    const visual = el('section', null, 'applied-visual-panel');
    visual.tabIndex = -1;
    visual.setAttribute('aria-label', metadata.name + ' 实时计算过程');
    const visualToolbar = el('div', null, 'applied-visual-toolbar');
    const visualTitle = el('div');
    visualTitle.append(el('span', 'REAL-TIME TRACE', 'applied-workbench-kicker'),
      el('h2', '本次运行的结构与证据'), el('p', '模型输出会在这里展开；选择步骤可联动下面课程中的观测任务。', 'applied-muted'));
    const visualToolbarActions = el('div', null, 'applied-visual-toolbar-actions');
    const copyEvidence = button('复制当前证据', async () => {
      if (!outcome._trace) return;
      copyEvidence.disabled = true;
      try {
        await copyText(traceClipboardText(outcome._trace, outcome._stepIndex || 0,
          outcome._stepLabels?.[outcome._stepIndex || 0]));
        copyStatus.textContent = '已复制当前步骤证据';
      } catch (error) {
        copyStatus.textContent = error.message;
      } finally {
        copyEvidence.disabled = false;
      }
    }, 'applied-button');
    copyEvidence.disabled = true;
    const copyStatus = el('span', '', 'applied-copy-status');
    copyStatus.setAttribute('role', 'status');
    visualToolbarActions.append(copyEvidence, copyStatus);
    visualToolbar.append(visualTitle, visualToolbarActions);
    const outcome = el('div', null, 'applied-trace-slot');
    outcome.setAttribute('aria-live', 'polite');
    outcome.setAttribute('aria-atomic', 'false');
    const empty = el('div', null, 'applied-empty-state');
    empty.append(el('strong', '等待一次真实运行'),
      el('p', '填写输入并点击“运行并查看轨迹”，再选择步骤查看模型证据。'),
      (() => {
        const steps = el('ol', null, 'applied-empty-steps');
        ['确认输入与设置', '运行一次教学模型', '点击步骤查看证据'].forEach(label => steps.append(el('li', label)));
        return steps;
      })());
    outcome.append(empty);
    visual.append(visualToolbar, outcome);
    const workspace = el('section', null, 'applied-workspace');
    workspace.id = 'interactive-lab';
    workspace.append(sidebar, visual);

    function updateWorkbench(index, trace) {
      const labels = outcome._stepLabels || chart.steps(trace);
      const step = trace.steps?.[index];
      const titleText = labels[index] || '模型步骤';
      counter.firstChild.textContent = String(index + 1).padStart(2, '0');
      stepTotal.textContent = ' / ' + String(labels.length).padStart(2, '0');
      stepTitle.textContent = titleText;
      if (model === 'hmm') {
        stepDescription.textContent = `词元“${trace.tokens[index]}”：检查发射、候选前驱与累计对数分数。`;
      } else if (model === 'text-classifier') {
        stepDescription.textContent = ['核对输入特征的词频、文档频次和归一化权重。',
          '比较各类别先验与词元对数贡献的累加结果。', '在固定留出集上查看混淆矩阵和各类 F1。'][index];
      } else if (model === 'decoder') {
        stepDescription.textContent = `第 ${step.step} 步：上下文“${step.context_tokens.join('')}”，选中“${step.selected_token}”。`;
      } else {
        stepDescription.textContent = `区间 [${step.start}, ${step.end}) · ${step.tokens.join(' ')}：查看候选产生式与子区间指针。`;
      }
      if (labels.length !== activeStepLabels.length || labels.some((label, position) => label !== activeStepLabels[position])) {
        renderStepList(labels, index);
      } else {
        for (const [position, control] of [...stepList.children].entries()) {
          control.setAttribute('aria-pressed', String(position === index));
          control.disabled = false;
        }
      }
      previous.disabled = index <= 0;
      next.disabled = index >= labels.length - 1;
      copyEvidence.disabled = false;
      updateLessonFacts(trace, index);
    }

    function clearWorkbench(title, description, message, content) {
      resetExploration(message);
      outcome.replaceChildren(content);
      outcome._selectStep = null;
      outcome._stepLabels = null;
      stepTitle.textContent = title;
      stepDescription.textContent = description;
      counter.firstChild.textContent = '00';
      stepTotal.textContent = ' / ' + String(defaultSteps.length).padStart(2, '0');
      previous.disabled = true;
      next.disabled = true;
      copyEvidence.disabled = true;
      copyStatus.textContent = '';
      renderStepList();
      updateLessonFacts();
    }

    inputBar.addEventListener('input', () => {
      error.textContent = '';
      clearWorkbench('输入已变化', '重新运行后查看新的证据。',
        '输入或设置已变化。重新运行后，导师会读取新的轨迹。', empty.cloneNode(true));
    });
    inputBar.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(inputBar, true);
      error.textContent = '';
      clearWorkbench('正在运行', '等待模型返回本次计算结果。', '本次运行完成后即可提问。',
        el('p', '正在计算本次运行…', 'applied-trace-label'));
      try {
        const options = Object.fromEntries(Object.entries(settings).map(([key, control]) =>
          [key, key === 'strategy' ? control.value : Number(control.value)]));
        const result = await request(metadata.api, {text: text.value, settings: options});
        resetExplorationConversation('新运行已完成。选择轨迹位置后，可以继续向导师提问。');
        exploration.text = text.value;
        exploration.settings = options;
        exploration.trace = result;
        exploration.focusIndex = 0;
        exploration.history = [];
        renderTrace(outcome, result, '探索运行', 0, index => {
          if (index !== exploration.focusIndex) {
            resetExplorationConversation('已切换轨迹位置。请围绕当前选中的证据重新提问。');
          }
          exploration.focusIndex = index;
          updateExplorationEvidence();
          updateWorkbench(index, result);
        });
        syncExplorationAgent();
      } catch (problem) {
        error.textContent = problem.message;
        clearWorkbench('本次运行未完成', '请检查输入与设置后重试。', '运行成功后即可继续提问。',
          el('p', '未获得本次计算结果。', 'applied-muted'));
      } finally {
        setBusy(inputBar, false);
      }
    });
    const agent = renderExplorationAgent(lesson.prompts);
    explorationPanel = agent;
    agent._agent.status.textContent = explorationStatus || '正在检查导师状态…';

    const lessonShell = el('section', null, 'lesson-shell applied-lesson-shell');
    lessonShell.id = 'lesson';
    const lessonHeading = el('header', null, 'lesson-heading');
    lessonHeading.append(el('span', metadata.name.toUpperCase() + ' / MODEL & EXPERIMENT', 'applied-kicker'),
      el('h2', '从原理推导到一次完整实验'),
      el('p', '沿着结构、公式和实时证据逐节学习；每节都可以跳回上方工作台检查当前运行。'));
    const lessonLayout = el('div', null, 'lesson-layout');
    const toc = el('nav', null, 'lesson-toc');
    toc.setAttribute('aria-label', '课程目录');
    toc.append(el('strong', '本节目录'));
    const lessonContent = el('div', null, 'lesson-content');
    chapters.forEach((chapter, index) => {
      const anchor = el('a', String(index + 1).padStart(2, '0') + ' · ' + chapter.title);
      anchor.href = '#' + chapter.id;
      toc.append(anchor);
      const article = el('section', null, 'lesson-section');
      article.id = chapter.id;
      article.append(el('div', String(index + 1).padStart(2, '0') + ' / ' + chapter.code, 'section-number'),
        el('h2', chapter.title), el('p', chapter.body));
      const formula = el('div', null, 'formula-card ' + chapter.tone);
      formula.append(el('span', '核心计算'), el('code', chapter.formula));
      article.append(formula);
      const facts = el('div', null, 'lesson-facts');
      for (const [label, key] of chapter.facts) {
        const fact = el('div');
        fact.dataset.liveFact = key;
        fact.append(el('small', label), el('strong', '等待运行'), el('span', '运行后显示本项', 'applied-fact-hint'));
        facts.append(fact);
      }
      const observe = el('div', null, 'observe-card ' + chapter.tone);
      observe.append(el('b', '动手观察'), el('p', chapter.observe));
      const observeButton = button('到上方看这一步 ↗', () => focusTraceStep(chapter.step), 'applied-button');
      observeButton.dataset.focusStep = String(chapter.step);
      observe.append(observeButton);
      article.append(facts, observe);
      if (index === chapters.length - 1) {
        const linkRow = el('div', null, 'applied-lesson-next');
        linkRow.append(link('按实验路线完成预测、对照与复验 ↗', metadata.guidePage));
        article.append(linkRow);
      }
      lessonContent.append(article);
    });
    const returnLink = el('a', '↑ 返回实时工作台', 'toc-return');
    returnLink.href = '#interactive-lab';
    toc.append(returnLink);
    lessonLayout.append(toc, lessonContent);
    lessonShell.append(lessonHeading, lessonLayout);
    app.replaceChildren(explorer, inputBar, workspace, agent, lessonShell);
    function focusTraceStep(step) {
      workspace.scrollIntoView({behavior:'smooth', block:'start'});
      if (!exploration.trace) {
        stepTitle.textContent = '先运行模型';
        stepDescription.textContent = '完成一次运行后，再从课程章节直接定位到对应计算步骤。';
        text.focus({preventScroll:true});
        return;
      }
      const index = step === 'last' ? outcome._stepLabels.length - 1
        : Math.min(Number(step) || 0, outcome._stepLabels.length - 1);
      outcome._selectStep?.(index);
      visual.focus?.({preventScroll:true});
    }
    function liveFactValues(trace, index) {
      const values = {scope: trace.scope};
      if (model === 'hmm') {
        values.tokens = trace.tokens.length;
        values.tags = trace.tags.length;
        values.training_sentences = trace.training_sentence_count;
        values.alpha = number(exploration.settings?.alpha);
        values.current_token = trace.tokens[index] || '—';
        const selectedTag = trace.viterbi_tags[index];
        const selectedCandidate = trace.steps[index]?.candidates.find(candidate => candidate.tag === selectedTag);
        values.current_score = number(selectedCandidate?.best_path_log_probability);
        values.path_difference = trace.path_difference ? '两条路径不同' : '本次相同';
        values.viterbi_score = number(trace.viterbi_log_probability);
        values.different_positions = trace.tokens.filter((_, position) => trace.greedy_tags[position] !== trace.viterbi_tags[position]).length;
      } else if (model === 'text-classifier') {
        values.feature_count = trace.features.length;
        values.vocabulary = trace.vectorizer.vocabulary_size;
        values.coverage = (trace.vocabulary_coverage * 100).toFixed(1) + '%';
        values.class_count = trace.class_scores.length;
        values.prediction = trace.prediction;
        values.score_margin = (trace.score_margin * 100).toFixed(2) + '%';
        values.sample_count = trace.evaluation.sample_count;
        values.accuracy = (trace.evaluation.accuracy * 100).toFixed(2) + '%';
        values.macro_f1 = (trace.evaluation.macro_f1 * 100).toFixed(2) + '%';
        values.alpha = trace.alpha;
        values.train_count = trace.dataset.train_count;
        values.split = `${trace.dataset.train_count} 训练 / ${trace.dataset.test_count} 留出`;
      } else if (model === 'decoder') {
        const step = trace.steps[index];
        values.context_length = step.context_tokens.length;
        values.generated_length = trace.steps.length;
        values.visible_keys = step.positions.at(-1).index + 1;
        values.masked_keys = step.positions.length - step.positions.at(-1).index - 1;
        values.vocabulary = trace.vocabulary.length;
        values.last_position = step.positions.at(-1).index;
        values.temperature = step.temperature;
        values.top_k = step.top_k;
        values.selected_token = step.selected_token;
        values.training_status = '固定公式生成 · 未训练';
        values.generated_text = trace.generated_text;
      } else {
        const step = trace.steps[index];
        values.rule_count = trace.grammar_rules.length;
        values.parse_count = trace.parses.length;
        values.token_count = trace.tokens.length;
        values.current_span = `[${step.start}, ${step.end})`;
        values.current_candidates = step.entries.length;
        values.np_attach_probability = number(trace.np_attach_probability);
        values.attachment = trace.parses[0]?.attachment?.toUpperCase() || '—';
        values.accepted = trace.accepted ? '已找到整句解析' : '未找到完整解析';
        values.best_probability = trace.parses[0] ? String(trace.parses[0].probability) : '—';
        values.candidate_limit = '每格最多保留 2 个';
      }
      return values;
    }
    function updateLessonFacts(trace, index) {
      const values = trace ? liveFactValues(trace, index) : {};
      for (const item of lessonShell.querySelectorAll('[data-live-fact]')) {
        const value = values[item.dataset.liveFact];
        item.querySelector('strong').textContent = !trace ? '等待运行'
          : value === undefined || value === null || value === '' ? '—' : String(value);
        const hint = item.querySelector('.applied-fact-hint');
        if (hint) hint.hidden = Boolean(trace);
      }
    }
    loadExplorationAgentStatus();
  }

  function registerRuns(data, action) {
    const slots = {
      baseline: 'baseline', compare: 'comparison', transfer_run: 'transfer_baseline',
    };
    if (data.trace && slots[action]) {
      activeRun = slots[action];
      traces.set(activeRun, data.trace);
    }
    if (data.comparison_trace) {
      activeRun = 'transfer_comparison';
      traces.set(activeRun, data.comparison_trace);
    }
    const {trace, comparison_trace, ...saved} = data;
    state = saved;
  }

  function renderRuns() {
    const runsPanel = section('查看两次运行的证据');
    runsPanel.id = '/inlab/runs';
    runsPanel.tabIndex = -1;
    const buttons = el('div', null, 'applied-actions');
    const tracePane = el('div', null, 'applied-outcome');
    const status = el('p', '', 'applied-muted');
    status.setAttribute('role', 'status');
    const copyRun = button('复制当前证据', async () => {
      const trace = tracePane._trace;
      if (!trace) return;
      copyRun.disabled = true;
      try {
        await copyText(traceClipboardText(trace, tracePane._stepIndex || 0,
          tracePane._stepLabels?.[tracePane._stepIndex || 0]));
        status.textContent = '已复制当前运行证据';
      } catch (error) {
        status.textContent = error.message;
      } finally {
        copyRun.disabled = false;
      }
    });
    copyRun.disabled = true;
    const sources = [
      ['baseline', state.baseline], ['comparison', state.comparison],
      ['transfer_baseline', state.transfer?.baseline], ['transfer_comparison', state.transfer?.comparison],
    ].filter(([, run]) => run);
    if (!sources.length) {
      runsPanel.append(el('p', '完成基线后可在这里选择运行，核对轨迹。', 'applied-muted'));
      return runsPanel;
    }
    const update = async (key, sourceButton) => {
      if (busy) return;
      const sequence = Symbol();
      renders.set(tracePane, sequence);
      activeRun = key;
      for (const node of buttons.querySelectorAll('button')) {
        node.setAttribute('aria-pressed', String(node === sourceButton));
      }
      status.textContent = '';
      if (!traces.has(key)) {
        tracePane.textContent = '正在重放已保存的运行…';
        try {
          const restored = await request(api, {action: 'view', source: key});
          traces.set(key, restored.trace);
        } catch (error) {
          if (renders.get(tracePane) === sequence) {
            status.textContent = error.message;
            tracePane.replaceChildren();
            copyRun.disabled = true;
          }
          return;
        }
      }
      if (renders.get(tracePane) !== sequence) return;
      renderTrace(tracePane, traces.get(key), runLabels[key]);
      copyRun.disabled = false;
    };
    for (const [key, run] of sources) {
      const control = button(runLabels[key], () => update(key, control));
      control.title = formatSettings(run.settings);
      control.setAttribute('aria-pressed', 'false');
      buttons.append(control);
    }
    if (state.stage === 3) buttons.append(link('返回填写证据', '#/inlab/evidence', 'applied-button'));
    runsPanel.append(buttons, copyRun, status, tracePane);
    const index = Math.max(0, sources.findIndex(([key]) => key === activeRun));
    update(sources[index][0], buttons.children[index]);
    return runsPanel;
  }

  function renderCoach() {
    const coach = section('和 WhyLab 实验导师一起核对');
    const details = el('details');
    details.append(el('summary', '查看当前实验的观察提示'), el('p', state.lesson.hint));
    const form = el('form', null, 'applied-form');
    const question = el('textarea');
    question.rows = 2;
    question.maxLength = 500;
    question.required = true;
    const send = el('button', '请导师给一个线索', 'applied-button');
    send.type = 'submit';
    const reply = el('p');
    reply.setAttribute('role', 'status');
    form.append(field('围绕当前课程步骤提问', question),
      el('p', '指导页导师依据已保存的课程状态和实验记录作答；若要追问某个实时轨迹，请在原理讲解页运行模型。', 'applied-muted'),
      send, reply);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!question.value.trim() || send.disabled) return;
      send.disabled = true;
      reply.textContent = '正在读取当前课程状态…';
      try {
        const result = await request(api + '/coach', {question: question.value.trim()});
        reply.textContent = (result.source === 'model' ? '实验导师 · ' : '步骤提示 · ') + result.feedback;
        if (result.source === 'model') document.dispatchEvent(new Event('nlp-agent-used'));
      } catch (error) {
        reply.textContent = error.message;
      } finally {
        send.disabled = false;
      }
    });
    coach.append(details, form);
    return coach;
  }

  function renderReport() {
    const report = section('实验报告');
    function evidenceValue(value) {
      if (model === 'text-classifier') return number(value);
      return state.lesson.tag_labels?.[value] ?? value ?? '—';
    }
    const items = [
      ['运行前预测', state.prediction || '—'],
      ['基线证据', evidenceValue(state.evidence?.baseline_value)],
      ['对照证据', evidenceValue(state.evidence?.comparison_value)],
      ['我的解释', state.explanation || '—'], ['复验预测', state.transfer_prediction || '—'],
      ['复验记录', state.report || '—'], ['结论的适用范围', state.limitations || '—'],
    ];
    report.append(cards(items), link('查看实验档案', '/portfolio.html'));
    return report;
  }

  function renderViewTabs(active) {
    const tabs = el('nav', null, 'applied-view-tabs');
    tabs.setAttribute('aria-label', '实验页面');
    for (const [id, label] of [['guide', '实验指导'], ['inlab', '运行证据'], ['report', '实验报告']]) {
      const tab = el('a', label, 'applied-view-tab');
      tab.href = location.pathname + location.search + `#/${id}`;
      if (id === active) {
        tab.setAttribute('aria-current', 'page');
        tab.classList.add('is-active');
      }
      tabs.append(tab);
    }
    return tabs;
  }

  function renderGuide(focus = false, focusViewTab = false) {
    document.title = metadata.name + ' · 实验指导 · NLP WhyLab';
    const {lesson, stage} = state;
    const current = section(stage === 8 ? '实验流程已完成' : state.stage_name);
    current.classList.add('applied-guide-step');
    const heading = current.querySelector('h2');
    heading.tabIndex = -1;
    if (!guidePath) {
      guidePath = el('details', null, 'lesson-path');
      const summary = el('summary', '实验路径');
      summary.append(el('span', null, 'lesson-path-current'));
      guidePath.append(summary, el('ol', null, 'applied-route-list'));
      const resource = el('div', null, 'applied-guide-resource');
      resource.append(el('strong', '开始前先明确实验条件'));
      const guidance = {
        hmm: '两组运行使用同一组固定概率；基线采用逐步贪心，对照采用 Viterbi。比较整句路径和累计分数。',
        'text-classifier': '训练集与留出集保持固定。按本页设置完成基线和对照，报告混淆矩阵与 Macro-F1，不只记录准确率。',
        decoder: '这是未训练的教学模型。固定输入和随机种子，一次只调整温度或 Top-k，并把机制观察与语言质量判断分开。',
        pcfg: '固定句子与其他规则，只改变 NP 附着规则概率。比较候选区间、两棵句法树和对应整树概率。',
      };
      resource.append(el('p', guidance[model]));
      guidePath.append(resource);
      updatePath = window.NLPLearning.coursePath(guidePath, stages);
    }
    updatePath(stage);
    const stepHead = el('div', null, 'applied-step-head');
    stepHead.append(el('span', `阶段 ${Math.min(stage + 1, 8)} / 8 · ${stage === 8 ? '已完成' : '当前任务'}`));
    current.prepend(stepHead);
    const copy = [
      '先读实验条件，再写下可通过对照验证的预测。',
      '运行固定设置的基线，留意本次要核对的证据。',
      '保留同一输入，仅切换指定变量，再运行一次。',
      '分别查看基线与对照的轨迹，再回到这里填写两次运行的实测结果。',
      '把观察到的结果和原因分开写。',
      '先预测换用下列输入后会发生什么。',
      '用原来的两档设置运行另一个输入，检验第一次得到的解释。',
      '回看复验基线与对照，再记录发现和结论边界。',
    ];
    if (stage < 8) {
      current.append(el('p', copy[stage]));
      if (stage === 3) {
        current.id = '/inlab/evidence';
        current.tabIndex = -1;
        const evidencePrompt = el('div', null, 'applied-guide-evidence-link');
        evidencePrompt.append(
          el('p', lesson.evidence_label, 'applied-kicker'),
          link('查看基线与对照轨迹', '#/inlab/runs')
        );
        current.append(evidencePrompt);
      }
      if (stage >= 5) current.append(cards([['复验输入', lesson.transfer_text]]));
      const form = el('form', null, 'applied-form');
      const fields = new Map();
      for (const [key, label, max, multiline] of fieldSets[stage] || []) {
        const input = el(multiline ? 'textarea' : 'input');
        input.name = key;
        input.required = true;
        input.maxLength = max;
        if (multiline) input.rows = 3;
        fields.set(key, input);
        form.append(field(label, input));
      }
      const submitLabel = {1: '运行基线', 2: '运行对照', 3: '核对证据', 6: '运行两组复验', 7: '保存实验报告'};
      const submit = el('button', submitLabel[stage] || '保存并继续', 'applied-button is-primary');
      submit.type = 'submit';
      const error = el('p', '', 'applied-error');
      error.setAttribute('role', 'alert');
      form.append(submit, error);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy) return;
        setBusy(form, true);
        error.textContent = '';
        try {
          const action = actions[stage];
          const payload = Object.fromEntries([...fields].map(([key, input]) => [key, input.value.trim()]));
          const result = await request(api, {action, ...payload});
          registerRuns(result, action);
          if (['baseline', 'compare', 'transfer_run'].includes(action) && location.hash !== '#/inlab') {
            location.hash = '#/inlab';
            return;
          }
        } catch (problem) {
          error.textContent = problem.message;
          return;
        } finally {
          setBusy(form, false);
        }
        renderGuide(true);
      });
      current.append(form);
    } else {
      current.append(
        el('p', '预测、运行证据、解释和复验记录已保存到当前账号。'),
        link('查看实验报告', location.pathname + location.search + '#/report'));
    }
    const back = location.pathname + location.search + location.hash;
    const explanation = metadata.explanationPage + '?return=' + encodeURIComponent(back);
    const top = hero(lesson.question, lesson.variable, link('打开原理讲解', explanation));
    top.classList.add('applied-explainer-hero', 'applied-guide-hero');
    const conditions = el('dl', null, 'applied-conditions');
    const fixed = el('div');
    fixed.append(el('dt', '固定输入'), el('dd', lesson.text));
    const common = Object.entries(lesson.baseline).filter(([key, value]) => lesson.comparison[key] === value);
    if (common.length) fixed.append(el('dd', formatSettings(Object.fromEntries(common)), 'fixed-settings'));
    conditions.append(fixed);
    for (const [label, settings] of [['基线', lesson.baseline], ['对照', lesson.comparison]]) {
      const changed = Object.entries(settings).filter(([key]) => lesson.baseline[key] !== lesson.comparison[key]);
      const group = el('div');
      group.append(el('dt', label), el('dd', formatSettings(Object.fromEntries(changed))));
      conditions.append(group);
    }
    top.append(conditions);
    const route = el('aside', null, 'applied-guide-sidebar');
    route.append(guidePath);
    const workspace = el('div', null, 'applied-guide-workspace');
    const coach = renderCoach();
    coach.classList.add('applied-guide-coach');
    const requestedView = location.hash.split('/')[1] || 'guide';
    const view = ['guide', 'inlab', 'report'].includes(requestedView) ? requestedView : 'guide';
    if (view === 'report' && stage === 8) {
      workspace.append(renderReport());
    } else if (view === 'report') {
      const pending = section('实验报告尚未完成');
      pending.append(el('p', '完成基线、对照、证据核对和迁移复验后，报告会保存在这里。'),
        link('继续当前实验步骤', location.pathname + location.search + '#/guide'));
      workspace.append(pending);
    } else if (view === 'inlab') {
      workspace.append(renderRuns());
    }
    workspace.append(current, coach);
    const layout = el('div', null, 'applied-guide-layout');
    layout.append(route, workspace);
    app.replaceChildren(top, renderViewTabs(view), layout);
    window.NLPLearning.bindDrafts(model, current, stage);
    if (focus) heading.focus({preventScroll: true});
    else if (!focusEvidenceTarget() && focusViewTab) {
      app.querySelector('.applied-view-tab.is-active')?.focus({preventScroll: true});
    }
  }

  function focusEvidenceTarget() {
    const fragment = location.hash.slice(1);
    if (fragment !== '/inlab/runs' && fragment !== '/inlab/evidence') return false;
    const target = document.getElementById(fragment);
    if (!target || !document.getElementById('/inlab/runs')) return false;
    const control = target.querySelector('button[aria-pressed="true"], input:not(:disabled)');
    (control || target).focus({preventScroll: true});
    target.scrollIntoView({block: 'start'});
    return true;
  }

  if (!metadata || !chart) {
    app.replaceChildren(el('h1', '找不到该实验'), link('返回课程实验', '/experiments.html'));
    return;
  }
  function loadPage() {
    app.replaceChildren(el('p', '正在载入实验…', 'applied-loading'));
    request(api).then(data => {
    state = data;
    if (guide) renderGuide();
    else renderExplanation();
    }).catch(error => {
      const retry = button('重新加载', loadPage, 'applied-button is-primary');
      app.replaceChildren(el('h1', '实验暂时无法载入'), el('p', error.message), retry,
        link('返回课程实验', '/experiments.html'));
    });
  }
  loadPage();
  window.addEventListener('hashchange', () => {
    if (guide && state) {
      if (focusEvidenceTarget()) return;
      const focusViewTab = document.activeElement?.classList.contains('applied-view-tab');
      renderGuide(false, focusViewTab);
    }
  });
})();
