/* Mechanism-level examples. All weights and parameters here are classroom fixtures. */
(() => {
  'use strict';
  const {register} = window.WhyLabReview;
  const group = '预训练与知识';
  const r = number => Number(number.toFixed(5));
  const dot = (a,b) => a.reduce((total,x,i) => total + x*b[i],0);
  const logistic = x => 1 / (1 + Math.exp(-x));
  function softmax(logits) {
    const max = Math.max(...logits);
    const weights = logits.map(x => Math.exp(x - max));
    const sum = weights.reduce((a,b) => a+b,0);
    return weights.map(x => x / sum);
  }
  const best = values => values.indexOf(Math.max(...values));
  const candidates = ['苹果公司','苹果水果'];
  const types = ['组织','食物'];
  const category = ['科技公司','水果'];
  const entityVectors = [[1,0],[0,1]];
  const sentences = {
    tech:{words:['苹果','发布','新机'], feature:[0.9,0.1]},
    food:{words:['苹果','切成','薄片'], feature:[0.15,0.85]},
    neutral:{words:['苹果','就在','这里'], feature:[0.5,0.5]},
  };
  const variants = [
    ['libert','LIBERT · 词汇关系'], ['sensebert','SenseBERT · 语义大类'],
    ['knowbert','KnowBERT · 实体链接'], ['kepler','KEPLER · 三元组距离'],
    ['ernie','ERNIE · 实体预测'], ['kbert','K-BERT · 知识可见性'],
    ['colake','CoLAKE · 词和实体图'], ['adapter','K-Adapter · 独立适配器'],
  ];
  const kpNames = Object.fromEntries(variants);
  const vectorPanel = (name, vectors) => ({
    title:name, columns:['表示', '科技维', '饮食维'],
    rows:vectors.map(([label,values]) => [label,...values.map(r)]), heat:true,
  });
  const barPanel = (title, labels, values, barMax) => ({title, barMax, bars:labels.map((label,i) => [label,r(values[i])])});
  const distPanel = (title, labels, probs) => barPanel(title, labels, probs, 1);
  function knowledgeExample(values) {
    const example = sentences[values.context];
    const k = Number(values.fact), other = 1-k;
    const backbone = example.feature, entity = entityVectors[k];
    const head = '苹果', fact = `${head} → 类别 → ${category[k]}`;
    const metrics = [['输入句',example.words.join('')],['待核对知识',category[k]]];
    let summary, panels;
    const logits = entityVectors.map(e => 3*dot(backbone,e));
    const entityProbs = softmax(logits);
    switch (values.mode) {
      case 'libert': {
        // A binary lexical constraint head, with a second pair as a counterexample.
        const probs = logits.map(score => logistic(2*score-3));
        const loss = -Math.log(probs[k]) - Math.log(1-probs[other]);
        summary = '将“苹果”和候选上位词组成两组词对。选中的配对作正例，另一组作负例，逐对计算二分类损失。';
        metrics.push(['两对平均损失', r(loss/2)]);
        panels = [distPanel('两组词对分别成立的概率', category.map(x => `苹果 / ${x}`), probs),
          {title:'词汇约束监督', columns:['词对','训练标签','二元交叉熵'], rows:category.map((c,i) =>
            [`苹果 / ${c}`,i===k?'有词汇关系':'对照负例',r(-Math.log(i===k ? probs[i] : 1-probs[i]))])}];
        break;
      }
      case 'sensebert': {
        const loss = -Math.log(entityProbs[k]);
        summary = '从被遮盖位置的上下文预测语义大类。把同一词形分别放进产品发布和食物准备的句子，比较目标类型的损失。';
        metrics.push(['语义大类损失',r(loss)]);
        panels = [distPanel('教学语义类型分布',types,entityProbs),
          {title:'遮盖位置的监督', steps:[`[MASK] ${example.words.slice(1).join(' ')}`, '词形目标是“苹果”。',`候选知识给出的类标签为“${types[k]}”，其交叉熵为 ${r(loss)}。`]}];
        break;
      }
      case 'knowbert': {
        const fused = backbone.map((x,i) => x+entityProbs[i]);
        summary = '先按上下文对同名的两个实体打分，再用链接后验对实体向量加权。选择候选实体，可以检查它给融合表示带来的贡献。';
        metrics.push(['所选实体链接概率',r(entityProbs[k])]);
        panels = [distPanel('同名实体的链接后验',candidates,entityProbs),
          vectorPanel('实体信息融合',[
            ['上下文表示',backbone], [`${candidates[k]}的贡献`,entity.map(x => x*entityProbs[k])],
            ['候选贡献之和',entityProbs], ['上下文 + 实体信息',fused],
          ])];
        break;
      }
      case 'kepler': {
        const relation = [0.2,0.1];
        const projected = backbone.map((x,i) => x+relation[i]);
        const tails = [[1.2,0.1],[0.2,1.1]];
        const distances = tails.map(tail => tail.reduce((sum,v,i) => sum + Math.abs(projected[i]-v),0));
        const margin = 1;
        const loss = -Math.log(logistic(margin-distances[k]))-Math.log(logistic(distances[other]-margin));
        metrics.push(['正负三元组损失',r(loss)]);
        summary = '用句子特征近似实体描述编码，加入“类别”关系向量。比较真实尾实体与替换尾实体的距离，距离越短，三元组得分越高。';
        panels = [barPanel('描述向量 + 关系 到两个尾实体的 L1 距离',category,distances),
          vectorPanel('三元组的平移计算',[['头实体描述',backbone],['关系向量',relation],['头实体 + 关系',projected],
            [`所选尾实体 · ${category[k]}`,tails[k]]]),
          {title:'训练目标',steps:['将词元遮盖预测和知识嵌入作为联合训练目标。','这里计算知识项，正例拉近、替换尾实体的负例推远；间隔 γ = 1。']}];
        break;
      }
      case 'ernie': {
        // Deliberately simulate a corrupted input entity; predict the original using context.
        const noisy = entityVectors[other];
        const recovered = softmax(logits.map((s,i) => s + 0.4*noisy[i]));
        summary = '按知识增强 ERNIE 的实体去噪思路，将标注实体替换成另一个候选，再结合词上下文恢复原实体。原实体标签决定训练损失。';
        metrics.push(['恢复原实体的损失',r(-Math.log(recovered[k]))]);
        panels = [distPanel('去噪后的候选实体分布',candidates,recovered),
          vectorPanel('词与实体两路输入',[['词上下文',backbone],[`受扰实体 · ${candidates[other]}`, noisy]]),
          {title:'实体恢复目标',steps:[`干净标签是“${candidates[k]}”，受扰实体是“${candidates[other]}”。`,
            `上下文投票与受扰实体提示合并后，最高分候选为“${candidates[best(recovered)]}”。`]}];
        break;
      }
      case 'kbert':
      case 'colake': {
        const isTree = values.mode === 'kbert';
        // Node order follows the injected sentence tree, with the two context words at the end.
        const withFact = values.branch === 'include';
        const nodes = withFact ? [head,'类别',category[k],...example.words.slice(1)] : example.words;
        const edges = withFact ? [[0,1],[1,2],[0,3],[0,4],[3,4]] : [[0,1],[0,2],[1,2]];
        if (withFact && isTree) edges.push([0,2]);
        const mask = nodes.map((_,i) => nodes.map((__,j) => Number(i === j || edges.some(([a,b]) =>
          (a === i && b === j) || (a === j && b === i)))));
        const strength = entityVectors[k].map((x,i) => x*backbone[i]);
        const neighbors = nodes.filter((_,j) => mask[0][j] && j !== 0);
        summary = isTree ?
          '在“苹果”后插入关系和尾实体。可见矩阵限定每个输入位置能直接读取的词；原句后两个词在本层看不到知识分支。' :
          '把句中的词和实体三元组组织成一个小图。词间相连，实体通过关系节点传播，查看“苹果”在一次邻接聚合中能收到哪些消息。';
        metrics.push([isTree?'知识分支':'三元组',withFact ? fact : '已移除']);
        panels = [{title:isTree?'分支可见矩阵':'词与知识图的邻接矩阵',
          note:isTree?'1 表示当前位置可以直接关注该列；插入分支后，原句中的相对顺序保持。':'1 包含自环。这个无向教学图用两条边表示一个关系，完整模型可使用多种节点与关系。',
          columns:['位置',...nodes], rows:nodes.map((n,i) => [n,...mask[i]]), heat:true},
          {title:isTree?'输入顺序与软位置':'一步消息传递',
            steps:!withFact ? [nodes.join(' · '),'移除三元组后只保留原句的三个词节点。'] : isTree?[nodes.join(' · '),'原句软位置为 0、1、2；“类别”与其尾实体在分支上使用 1、2。',
              `当前分支加入了“${category[k]}”。`]:
              [`节点“苹果”的直接邻居为 ${neighbors.join('、')}。`,`从“${category[k]}”到“苹果”经关系节点需要两跳。`,
                `当前知识类型与上下文的特征吻合度为 ${r(sumVector(strength))}。`]}];
        break;
      }
      case 'adapter': {
        const factual = backbone.map((x,i) => values.factual === 'on' ? 0.7*x-0.2*backbone[1-i] : 0);
        const syntax = [0.2*backbone[0], 0.2*backbone[1]];
        const fused = backbone.map((x,i) => x+factual[i]+syntax[i]);
        const probs = softmax(fused.map(x => 2*x));
        summary = '两个适配器分别从冻结的主干读出特征。关掉事实分支只改变融合表示；改变待核对的知识标签可以比较该标签的预测损失。';
        metrics.push(['所选类型的预测损失',r(-Math.log(probs[k]))]);
        panels = [vectorPanel('独立适配器及其融合',[['冻结主干',backbone],['事实适配器',factual],['语言适配器',syntax],['融合表示',fused]]),
          distPanel('融合后类型分布',types,probs)];
        break;
      }
    }
    panels.push({title:'算例范围', steps:[`本页演示 ${kpNames[values.mode]} 的机制。两维特征、两个候选和计算权重均为教学设定。`]});
    return {summary,metrics,panels};
  }
  function sumVector(values) { return values.reduce((sum,x) => sum+x,0); }
  register({id:'knowledge-models',group,title:'知识增强预训练',pages:'第 90–91 页',
    description:'同一个“苹果”可以指向公司或水果。切换知识注入方法，检查外部知识在哪个环节改变结果。',
    controls:[
      {key:'mode',label:'模型机制',value:'kbert',options:variants},
      {key:'context',label:'含“苹果”的句子',value:'tech',options:[['tech','苹果发布新机'],['food','苹果切成薄片'],['neutral','苹果就在这里']]},
      {key:'branch',label:'图中的知识三元组',value:'include',options:[['include','插入三元组'],['remove','仅保留原句']],when:{mode:['kbert','colake']}},
      {key:'factual',label:'事实适配器',value:'on',options:[['on','启用事实分支'],['off','关闭事实分支']],when:{mode:['adapter']}},
      {key:'fact',label:'选择或检验一条知识',value:'0',options:[['0','苹果 → 科技公司'],['1','苹果 → 水果']]},
    ],compute:knowledgeExample,
  });
  const gpModes = [
    ['zero','GPT-2 · 零样本'],['few','GPT-3 · 上下文示例'],['preference','InstructGPT · 偏好学习'],
    ['chat','ChatGPT · 多轮对话'],['scale','GPT-4 · 规模外推'],['vision','GPT-4V · 图文输入'],
  ];
  const contextModes = ['zero','few'], rewardModes = ['preference','chat'];
  function promptedPolicy(values) {
    const payment = values.query === 'payment';
    const feature = payment ? [1,0] : [0,1];
    const labelNames = ['A','B'];
    const examples = [
      {text:'支付被拒',feature:[1,0],label:0}, {text:'快递到哪儿了',feature:[0,1],label:1},
    ];
    const count = values.mode === 'zero' ? 0 : Number(values.count);
    const support = [0,0];
    const sampleRows = examples.slice(0,count).map(e => {
      const label = values.labels === 'swap' ? 1-e.label : e.label;
      const evidence = 2.4*dot(feature,e.feature);
      support[label] += evidence;
      return [e.text, labelNames[label], r(evidence)];
    });
    // Two fixed projection rows and a similarity vote approximate a next-label readout.
    const prior = [dot(feature,[0.55,0.10]),dot(feature,[0.10,0.55])];
    const probs = softmax(prior.map((score,k) => score + support[k]));
    const panels = [distPanel('下一标签词元的概率',labelNames,probs),
      {title:'当前提示',steps:[...sampleRows.map(([txt,lbl]) => `${txt} → ${lbl}`),
        `${payment ? '银行卡扣款失败':'我的包裹还没到'} → ?`]},
      {title:'标签分数的来源',columns:['标签','固定读出分数','示例贡献','合计'],
        rows:labelNames.map((label,k) => [label,r(prior[k]),r(support[k]),r(prior[k]+support[k])])}];
    return {summary:`固定权重读出候选 A、B 的分数。提示含 ${count} 条示例，当前预测为 ${labelNames[best(probs)]}。此玩具读出器用相似度加票展示上下文效应。`,
      metrics:[['示例数',count],['预测标签',labelNames[best(probs)]],['参数更新次数',0]],panels};
  }
  function preferenceStep(values) {
    const chat = values.mode === 'chat';
    const hasOrder = chat && values.turn === 'provided';
    const responses = ['请提供订单号，我帮你查询。','我会用已有订单号查询进度。'];
    const chosen = values.preference === 'reverse' ? Number(!hasOrder) : Number(hasOrder);
    const features = hasOrder ? [-1,1] : [1,-1];
    const step = Number(values.step);
    const policy = hasOrder ? [0.45,0.55] : [0.55,0.45];
    // Pairwise logistic preference loss on r(y)=w*f(context,y), starting at w=0.
    const featureGap = features[chosen] - features[1-chosen];
    const weight = step * 0.5 * featureGap;
    const rewards = features.map(f => f*weight);
    const odds = logistic(rewards[chosen]-rewards[1-chosen]);
    // Closed-form finite-action KL-regularized policy with KL coefficient 1.
    const aligned = softmax(policy.map((p,i) => Math.log(p)+rewards[i]));
    const messages = chat ? [
      '用户：我想查退款进度。', '助手：请提供订单号。',
      hasOrder ? '用户：订单号是 DEMO-007。' : '用户：我还没有提供订单号。',
    ] : ['指令：用户还没有提供订单号，请回复这次退款查询。'];
    return {summary:`偏好样本选择回答 ${chosen+1}。从零初始化的奖励头进行一步梯度更新后，偏好概率为 ${r(odds)}。用两项候选上的 KL 正则最优分布演示策略如何随奖励移动。`,
      metrics:[['奖励头权重',r(weight)], ['偏好交叉熵',r(-Math.log(odds))], ['策略偏向',`回答 ${best(aligned)+1}`]],
      panels:[distPanel('偏好更新后的回答概率',['回答 1','回答 2'],aligned),
        {title:chat ? '角色与历史消息' : '指令输入', steps:messages},
        {title:'候选、奖励与参考策略',columns:['候选回答','标注偏好','参考概率','奖励','新概率'],
          rows:responses.map((resp,i) => [resp, chosen===i?'优先':'次选',r(policy[i]),r(rewards[i]),r(aligned[i])])},
        {title:'更新依据',steps:['候选内容来自固定教学样本。初始两回答的奖励为 0。',
          '用两个回答的奖励差计算成对偏好损失，随后按参考概率 × exp(奖励) 归一化。完整 RLHF 训练还需语言模型采样与策略优化。']}],
    };
  }
  function scaling(values) {
    const floor = 1.5, first = 2.2;
    const second = Number(values.smallLoss);
    const exponent = Math.log((first-floor)/(second-floor)) / Math.log(16);
    const predict = compute => floor + (first-floor)*compute**(-exponent);
    const budget = 2**Number(values.power);
    return {
      summary:`由 C = 1 和 C = 16 两个观测点拟合出指数 b = ${r(exponent)}。在所选算力 ${budget} 下，公式给出的损失为 ${r(predict(budget))}。`,
      metrics:[['算力倍数 C',budget],['拟合指数 b',r(exponent)],['预测损失',r(predict(budget))]],
      panels:[barPanel('玩具数据的计算规模与预测损失',[1,4,16,64,256,1024].map(n => `C = ${n}`),[1,4,16,64,256,1024].map(predict)),
        {title:'用于拟合的两个观测点',columns:['算力 C','给定损失','可约损失'],rows:[[1,first,r(first-floor)],[16,second,r(second-floor)]]},
        {title:'外推假设',steps:['固定不可约损失 1.5，采用 L(C) = 1.5 + a × C⁻ᵇ。','这组自造数据用于观察规模规律。外推范围内规律是否持续需要额外实测。']}],
    };
  }
  const prototypes = [
    [[0,0,0],[1,1,1],[0,0,0]], [[0,1,0],[0,1,0],[0,1,0]],
  ];
  function multimodal(values) {
    const index = Number(values.image);
    const input = prototypes[index];
    const masked = values.patches === 'center';
    const missing = values.patches === 'none';
    const visible = (i,j) => !missing && (!masked || (i===1 && j===1));
    const scores = prototypes.map(matrix => -sumVector(matrix.flatMap((row,i) =>
      row.map((x,j) => visible(i,j) ? Math.abs(x-input[i][j]) : 0))));
    const hints = {neutral:[0,0], horizontal:[1.2,0], vertical:[0,1.2]};
    const text = hints[values.hint];
    const probs = softmax(scores.map((score,i) => score+text[i]));
    const names = ['横线','竖线'];
    const prediction = probs[0]===probs[1] ? '两者并列' : names[best(probs)];
    return {summary:`对 3 × 3 小图中可见的图块逐格匹配，再加上文字提示的分数。当前判断为“${prediction}”。只保留中心时，两种图案的可见部分相同。`,
      metrics:[['可见图块数',missing?0:masked?1:9], ['文字提示', {neutral:'仅提问',horizontal:'倾向横线',vertical:'倾向竖线'}[values.hint]],['判断',prediction]],
      panels:[{title:'图像输入',note:'1 为笔画，0 为空白，横线“—”表示该格被遮挡。',
        columns:['图块','左','中','右'],rows:input.map((row,i) => [`第 ${i+1} 行`,...row.map((x,j) => visible(i,j)?x:'—')]), heat:true},
        distPanel('图文证据合并后的分类概率',names,probs),
        {title:'教学读出器的输入贡献',columns:['候选','图像匹配分','文字提示分'],rows:names.map((name,i) => [name,scores[i],text[i]])}],
    };
  }
  register({id:'gpt-training',group,title:'GPT 系列 · 提示、偏好与多模态',pages:'第 85–96 页',
    description:'用小型可计算案例查看提示、偏好标注、规模外推和图像证据怎样改变结果。全部参数来自教学设定。',
    controls:[
      {key:'mode',label:'课程机制',value:'few',options:gpModes},
      {key:'query',label:'待预测意图',value:'payment',options:[['payment','银行卡扣款失败'],['shipping','我的包裹还没到']],when:{mode:contextModes}},
      {key:'count',label:'上下文示例数',value:'2',options:[['0','零条'],['1','一条'],['2','两条']],when:{mode:['few']}},
      {key:'labels',label:'示例标签约定',value:'normal',options:[['normal','支付 A / 物流 B'],['swap','支付 B / 物流 A']],when:{mode:['few']}},
      {key:'turn',label:'最近一轮用户消息',value:'provided',options:[['provided','已提供订单号'],['unknown','尚未提供订单号']],when:{mode:['chat']}},
      {key:'preference',label:'人工偏好',value:'helpful',options:[['helpful','选择符合上下文的回答'],['reverse','反转两条回答的排序']],when:{mode:rewardModes}},
      {key:'step',label:'奖励模型学习率',type:'range',min:0,max:2,step:0.1,value:1,when:{mode:rewardModes}},
      {key:'smallLoss',label:'算力为 16 时的观测损失',value:'1.85',options:[['1.85','1.85'],['1.92','1.92'],['2.00','2.00']],when:{mode:['scale']}},
      {key:'power',label:'算力 C 的 log₂ 值',type:'range',min:0,max:10,step:1,value:6,when:{mode:['scale']}},
      {key:'image',label:'输入小图',value:'0',options:[['0','横线'],['1','竖线']],when:{mode:['vision']}},
      {key:'patches',label:'保留的图块',value:'all',options:[['all','全部九格'],['center','仅中心'],['none','无图像']],when:{mode:['vision']}},
      {key:'hint',label:'文字输入',value:'neutral',options:[['neutral','这是什么线？'],['horizontal','提示说这是横线'],['vertical','提示说这是竖线']],when:{mode:['vision']}},
    ],
    compute(values) {
      if (contextModes.includes(values.mode)) return promptedPolicy(values);
      if (rewardModes.includes(values.mode)) return preferenceStep(values);
      if (values.mode === 'scale') return scaling(values);
      return multimodal(values);
    },
  });
})();
