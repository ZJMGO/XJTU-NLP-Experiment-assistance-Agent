(() => {
  'use strict';
  const {register} = window.WhyLabReview;
  const group = '形态与句法';
  const lexicon = ['cat', 'city', 'fox', 'boy', 'church'];
  const fsa = {edges:new Map()};
  for (const word of lexicon) {
    let node = fsa;
    for (const symbol of [...word, '+N']) {
      if (!node.edges.has(symbol)) node.edges.set(symbol, {edges:new Map()});
      node = node.edges.get(symbol);
    }
    for (const feature of ['+SG','+PL']) node.edges.set(feature, {edges:new Map(), accepted:true});
  }

  function analyzeLexical(lexeme, feature) {
    let node = fsa, prefix = '';
    const rows = [];
    for (const symbol of [...lexeme, '+N', feature]) {
      const next = node.edges.get(symbol);
      rows.push([prefix || '起始', symbol, next ? prefix + symbol : '拒绝']);
      if (!next) return {accepted:false, rows};
      node = next;
      prefix += symbol;
    }
    return {accepted:Boolean(node.accepted), rows};
  }

  function surface(lemma, feature) {
    let state = '起始', output = '';
    const rows = [];
    for (const ch of lemma) {
      const previous = state;
      let emitted = state === '辅音后待定 y' ? 'y' : '';
      const consonant = previous !== '起始' && previous !== '元音';
      if (ch === 'y' && consonant) {
        state = '辅音后待定 y';
      } else {
        emitted += ch;
        if (ch === 's') state = '尾 s';
        else if (ch === 'c') state = '尾 c';
        else if (/[xz]/.test(ch) || (ch === 'h' && ['尾 c','尾 s'].includes(previous))) state = '嘶音尾';
        else state = /[aeiou]/.test(ch) ? '元音' : '其他尾音';
      }
      output += emitted;
      rows.push([previous, ch, emitted || 'ε', state, output || 'ε']);
    }
    let ending;
    if (feature === '+SG') ending = state === '辅音后待定 y' ? 'y' : '';
    else if (state === '辅音后待定 y') ending = 'ies';
    else ending = ['尾 s','嘶音尾'].includes(state) ? 'es' : 's';
    output += ending;
    rows.push([state, feature, ending || 'ε','接受',output]);
    return {output, rows};
  }

  const forms = {
    cats:['cat','+PL'], cities:['city','+PL'], foxes:['fox','+PL'], boys:['boy','+PL'],
    churches:['church','+PL'], citys:['city','+PL'], city:['city','+SG']
  };
  const segments = {
    '研究生命起源':['研究生','研究','生命','命','起源'],
    '乒乓球拍卖完了':['乒乓球拍','乒乓球','拍卖','拍','卖','完','完了','了'],
    '北京大学生':['北京大学','北京','大学生','大学','学生'],
    '研究新词':['研究','新词']
  };
  function longestMatch(text, dictionary, reverse) {
    let cursor = reverse ? text.length : 0;
    const steps = [], words = [];
    while (reverse ? cursor > 0 : cursor < text.length) {
      const matches = dictionary.filter(word => reverse ? text.slice(0, cursor).endsWith(word) : text.startsWith(word, cursor));
      matches.sort((a,b) => b.length - a.length);
      const chosen = matches[0] || text[reverse ? cursor-1 : cursor];
      const boundary = cursor;
      cursor += reverse ? -chosen.length : chosen.length;
      if (reverse) words.unshift(chosen); else words.push(chosen);
      steps.push([boundary, matches.join(' / ') || '无匹配词', chosen, cursor]);
    }
    return {steps, words};
  }

  function morphology({example}) {
    if (Object.hasOwn(segments, example)) {
      const dict = segments[example];
      const forward = longestMatch(example, dict, false), backward = longestMatch(example, dict, true);
      const differs = forward.words.join('|') !== backward.words.join('|');
      return {summary:example + '的前向与后向切分' + (differs ? '不同，词典最长匹配给出了两个可能的边界。' : '一致，两种扫描顺序选出了相同的词边界。'),
        metrics:[['前向词数',forward.words.length],['后向词数',backward.words.length],['边界',differs ? '有分歧' : '一致']],
        panels:[
          {title:'扫描方向与切分',columns:['扫描方向','结果'],rows:[['从左向右',forward.words.join(' / ')],['从右向左',backward.words.join(' / ')]],
            note:'两次计算使用同一本词典。无匹配时前进一个字；边界是否符合句意仍取决于上下文。'},
          {title:'前向最长匹配 FMM',columns:['起始游标','候选词','本步选词','下一游标'],rows:forward.steps},
          {title:'后向最长匹配 BMM',columns:['右端游标','候选词','本步选词','下一游标'],rows:backward.steps},
          {title:'词典',steps:[dict.join('、')]}
        ]};
    }
    const [stem, feature] = forms[example];
    const lexical = analyzeLexical(stem, feature), candidate = surface(stem, feature);
    const analyses = [];
    for (const word of lexicon) {
      for (const number of ['+SG','+PL']) {
        if (analyzeLexical(word,number).accepted && surface(word,number).output === example) analyses.push(word + '+N' + number);
      }
    }
    return {summary: analyses.length ? example + ' 的词法分析为 ' + analyses.join(' 或 ') + '。' :
      '表层词形 ' + example + ' 未被接受。' + stem + ' 的规则复数写作 ' + candidate.output + '。',
      metrics:[['词干',stem],['数',feature === '+PL' ? '复数' : '单数'],['可接受分析',analyses.length]],
      panels:[
        {title:'拼写转导 FST',columns:['原状态','输入','发出','新状态','累计输出'],rows:candidate.rows,
          note:'ε 代表本步没有输出。辅音后的 y 暂存在状态中，等数标记到达后输出 y 或 ies。'},
        {title:'词典识别 FSA',columns:['原前缀','读取符号','新前缀'],rows:lexical.rows,
          note:'词典只接受 5 个词干及名词数标记。通过枚举有限词典并验证生成的表层词形实现逆向分析。'},
        {title:'生成与分析',steps:[stem + '+N' + feature + ' → ' + candidate.output,
          example + ' → ' + (analyses.join(' / ') || '词典内无分析')]}
      ]};
  }
  register({id:'morphology',group,title:'有限状态形态与双向分词',pages:'第 14–20 页',
    description:'跟踪英语词形的双层转换，再观察汉语最长匹配为何随扫描方向改变。',
    controls:[{key:'example',label:'输入词形或汉语短句',value:'cities',options:[
      ...Object.keys(forms).map(word => [word,'英语形态 · ' + word]),...Object.keys(segments).map(word => [word,'汉语切分 · ' + word])]}],
    compute:morphology});

  const round = value => Number(value.toFixed(7));
  const tokens = ['astronomers','saw','stars','with','ears'];
  function parseChart(npPrior) {
    const binary = [
      ['S','NP','VP',1], ['VP','V','NP',0.65], ['VP','VP','PP',0.35],
      ['PP','P','NP',1], ['NP','NP','PP',npPrior]
    ];
    const lexical = [['NP','astronomers',0.4*(1-npPrior)], ['NP','stars',0.4*(1-npPrior)],
      ['NP','ears',0.2*(1-npPrior)], ['V','saw',1], ['P','with',1]];
    const chart = new Map();
    const key = (start,end,symbol) => [start,end,symbol].join('/');
    function add(start,end,symbol,inside,best,backpointer) {
      const id = key(start,end,symbol);
      if (!chart.has(id)) chart.set(id,{start,end,symbol,inside:0,best:0,outside:0,backpointer:null});
      const node = chart.get(id);
      node.inside += inside;
      if (best > node.best) {node.best = best; node.backpointer = backpointer;}
    }
    for (const [i,token] of tokens.entries()) {
      for (const [head,word,prob] of lexical) if (token===word) add(i,i+1,head,prob,prob,token);
    }
    const edges = [];
    for (let width = 2; width <= tokens.length; width++) {
      for (let start = 0; start <= tokens.length-width; start++) {
        const end = start+width;
        for (let split = start+1; split < end; split++) {
          for (const [head,lhs,rhs,p] of binary) {
            const left = chart.get(key(start,split,lhs)), right = chart.get(key(split,end,rhs));
            if (!left || !right) continue;
            const parentKey = key(start,end,head);
            add(start,end,head,p*left.inside*right.inside,p*left.best*right.best,[left,right]);
            edges.push({parent:chart.get(parentKey),left,right,p});
          }
        }
      }
    }
    const root = chart.get(key(0,tokens.length,'S'));
    root.outside = 1;
    for (const {parent,left,right,p} of edges.reverse()) {
      left.outside += parent.outside*p*right.inside;
      right.outside += parent.outside*p*left.inside;
    }
    function tree(node) {
      const children = typeof node.backpointer === 'string' ? node.backpointer : node.backpointer.map(tree).join(' ');
      return '(' + node.symbol + ' ' + children + ')';
    }
    return {chart,root,bestTree:tree(root),key};
  }

  function insideOutside(version) {
    const prior = [0.2,0.35,0.65][version], {chart,root,bestTree,key} = parseChart(prior);
    const posterior = node => node.inside*node.outside/root.inside;
    const np = chart.get(key(2,5,'NP')), baseVp = chart.get(key(1,3,'VP'));
    const nodes = [...chart.values()];
    return {summary:'在“' + tokens.join(' ') + '”的两种附着中，最佳树的联合概率为 ' + round(root.best) + '，句子概率为 ' + round(root.inside) + '。',
      metrics:[['NP 附着规则概率',prior],['句子 inside',round(root.inside)],['最佳树概率',round(root.best)]],
      panels:[
        {title:'给定整句的 PP 附着后验',barMax:1, bars:[['修饰 stars（NP）',round(posterior(np))],['修饰 saw（VP）',round(posterior(baseVp))]],
          note:'对每个候选结构，后验 = inside × outside ÷ 句子概率。两个互斥分析的后验之和为 1。'},
        {title:'动态规划子区间',columns:['跨度与类别','inside 求和','最佳子树','outside','出现后验'],heat:true,
          rows:nodes.map(node => [tokens.slice(node.start,node.end).join(' ') + ' · ' + node.symbol,round(node.inside),round(node.best),round(node.outside),round(posterior(node))])},
        {title:'最高分树与规则',steps:[bestTree, 'VP → VP PP (0.35)；VP → V NP (0.65)。',
          'NP → NP PP (' + prior + ')；剩余概率按 4:4:2 分给 astronomers、stars、ears。'],
          note:'使用与教材例句相配的小型二元文法，各非终结符的规则概率和为 1。并列最佳时展示第一棵。'}
      ]};
  }

  function caseGrammar(version) {
    const cases = [
      {words:['小林','用','钥匙','打开','门'],roles:[['小林','施事','主语'],['钥匙','工具','介词宾语'],['门','受事','宾语']]},
      {words:['门','被','小林','用','钥匙','打开'],roles:[['门','受事','主语'],['小林','施事','被字短语'],['钥匙','工具','介词宾语']]},
      {words:['钥匙','打开','了','门'],roles:[['钥匙','工具','主语'],['门','受事','宾语']]}
    ];
    const entry = cases[version], slots = ['施事','工具','受事'];
    const mapped = new Map(entry.roles.map(([word,slot]) => [slot,word]));
    return {summary:entry.words.join('') + '：“打开”的语义格框架保持不变，词语的语法位置随表达方式改变。',
      metrics:[['谓词','打开'],['表面主语',entry.roles[0][0]],['主语的语义格',entry.roles[0][1]]],
      panels:[
        {title:'谓词的格框架',columns:['语义格','表层填充','是否显式'],rows:slots.map(slot => [slot,mapped.get(slot)||'未表达',mapped.has(slot)?'是':'否'])},
        {title:'同一句中的两种关系',columns:['词语','语义格','句法位置'],rows:entry.roles,
          note:'本组预标注三种句式；隐含施事不会被补写为一个确定的人。'}
      ]};
  }

  function lfg(version) {
    const verb = {gives:['SUBJ','OBJ','OBJθ'], sees:['SUBJ','OBJ'], sleeps:['SUBJ']};
    const examples = [
      ['Alice sees Bob','sees',{SUBJ:'Alice',OBJ:'Bob'}],
      ['Alice gives Bob','gives',{SUBJ:'Alice',OBJ:'Bob'}],
      ['Alice sleeps Bob','sleeps',{SUBJ:'Alice',OBJ:'Bob'}]
    ];
    const [sentence,predicate,functions] = examples[version], required=verb[predicate];
    const missing = required.filter(key => !Object.hasOwn(functions,key));
    const extra = Object.keys(functions).filter(key => !required.includes(key));
    return {summary:sentence + '。当前词汇项指定的谓词论元决定功能结构能否通过完备性与一致性检查。',
      metrics:[['谓词',predicate],['缺少的功能',missing.join('、') || '无'],['多余的论元',extra.join('、') || '无']],
      panels:[
        {title:'功能结构 f-structure',columns:['功能','谓词要求','短语提供'],rows:[...new Set([...required,...Object.keys(functions)])].map(key => [key,required.includes(key)?'必需':'未选择',functions[key]||'缺失'])},
        {title:'从成分到功能',steps:['主语名词短语 → SUBJ；宾语名词短语 → OBJ。','谓词配价：' + predicate + ' ⟨' + required.join(', ') + '⟩',
          missing.length ? '缺少谓词要求的功能：' + missing.join('、') : '所有必需功能齐备。',
          extra.length ? '多出的论元未由词汇项许可：' + extra.join('、') : '所有已给论元均获许可。'],
          note:'教材第 103 页列举 LFG。此处演示预设英语词条的论元映射；gives 的给定词条要求双宾语。'}
      ]};
  }

  function hpsg(version) {
    const examples = [['the cats','pl','sleep','pl'],['the cats','pl','sleeps','sg'],['the cat','sg','sleeps','sg']];
    const [subject,number,verb,required] = examples[version];
    const noun = {CAT:'noun',NUM:number}, constraint = {CAT:'noun',NUM:required};
    const conflicts = Object.keys(constraint).filter(key => noun[key]!==constraint[key]);
    return {summary:subject + ' ' + verb + '。中心语 ' + verb + ' 对主语的选择要求与实际主语逐项统一。',
      metrics:[['主语数',number],['动词所需数',required],['统一',conflicts.length?'冲突':'成功']],
      panels:[
        {title:'合一约束',columns:['特征','主语实际值','动词选择要求','合一结果'],rows:Object.keys(noun).map(key => [key,noun[key],constraint[key],conflicts.includes(key)?'冲突':noun[key]])},
        {title:'中心语驱动短语结构',steps:['动词的 SUBJ 表要求一个名词短语。','尝试与“' + subject + '”的特征结构合一。',
          conflicts.length ? 'NUM 冲突；这条主谓组合失败。' : '匹配成功，消去 SUBJ 表中的这个主语。'],
          note:'教材第 103 页列举 HPSG。示例只检验类别、数和主语配价。'}
      ]};
  }

  function adjunction(version) {
    let vp = ['VP',['V','sings']];
    const operations = ['slowly','quietly'].slice(0,version), trace = [];
    function bracket(node) {return Array.isArray(node) ? '(' + node.map(bracket).join(' ') + ')' : node;}
    for (const adverb of operations) {
      const old = vp;
      vp = ['VP',['Adv',adverb],old];
      trace.push([adverb, 'VP*',bracket(old),bracket(vp)]);
    }
    return {summary:'Alice ' + [...operations].reverse().concat('sings').join(' ') + '。每棵辅助树的根和足节点都是 VP。',
      metrics:[['附加次数',operations.length],['附加位置','VP'],['引入副词',operations.join('、') || '无']],
      panels:[
        {title:'树附加推导',columns:['辅助树锚词','足节点','原子树','替换结果'],rows:trace.length?trace:[['尚未附加','—','(VP (V sings))','(VP (V sings))']]},
        {title:'整树括号表示',steps:[bracket(['S',['NP','Alice'],vp]),
          '在当前 VP 处插入辅助树 (VP (Adv …) VP*)，原 VP 子树放回其足节点。'],note:'教材第 103 页列举 TAG。此处使用一棵初始树和两棵可附加的词汇化辅助树。'}
      ]};
  }

  function ccg(version) {
    const left = (result,argument) => ({result,argument,slash:'\\'});
    const right = (result,argument) => ({result,argument,slash:'/'});
    const vp = left('S','NP'), TV = right(vp,'NP');
    const vocabulary = {Alice:'NP',rice:'NP',eats:TV,sleeps:vp};
    const words = [['Alice','eats','rice'],['Alice','sleeps'],['Alice','eats']][version];
    function name(type) {
      if(typeof type === 'string') return type;
      const result = typeof type.result === 'string' ? type.result : '(' + name(type.result) + ')';
      return result + type.slash + name(type.argument);
    }
    let parts = words.map(word => ({span:word,type:vocabulary[word]}));
    const steps = [];
    while (parts.length > 1) {
      let combined = false;
      for (let i = 0; i < parts.length-1; i++) {
        const a=parts[i], b=parts[i+1];
        let result, rule;
        if (a.type.slash === '/' && name(a.type.argument) === name(b.type)) {result=a.type.result; rule='向前应用 >';}
        else if (b.type.slash === '\\' && name(b.type.argument) === name(a.type)) {result=b.type.result; rule='向后应用 <';}
        else continue;
        steps.push([a.span + ' · ' + name(a.type),b.span + ' · ' + name(b.type),rule,name(result)]);
        parts.splice(i,2,{span:a.span+' '+b.span,type:result});
        combined=true;
        break;
      }
      if (!combined) break;
    }
    const result = parts.map(p=>name(p.type)).join('  ');
    return {summary:words.join(' ') + (result === 'S'?' 最终消去为 S。':' 停在剩余范畴；缺少及物动词右侧的 NP。'),
      metrics:[['词元',words.length],['成功应用',steps.length],['剩余范畴',result]],
      panels:[
        {title:'相邻范畴消去',columns:['左片段','右片段','组合规则','结果范畴'],rows:steps.length?steps:[['Alice · NP','eats · ' + name(TV),'无可用应用','未归约']]},
        {title:'词汇范畴',columns:['词','范畴'],rows:words.map(word=>[word,name(vocabulary[word])]),
          note:'教材第 103 页列举 CCG。此处只演示函数应用，斜线方向决定参数在左侧还是右侧。'}
      ]};
  }

  const families = [
    ['pcfg','PCFG · Inside / Outside',insideOutside],['case','格语法 · 语义角色',caseGrammar],
    ['lfg','LFG · 论元与功能结构',lfg],['hpsg','HPSG · 特征合一',hpsg],
    ['tag','TAG · 辅助树附加',adjunction],['ccg','CCG · 范畴应用',ccg]
  ];
  register({id:'parse-families',group,title:'概率句法与形式文法对照',pages:'第 102–113 页',
    description:'计算歧义树的概率，再从论元、特征、树附加和范畴应用观察不同的句法分析。',
    controls:[{key:'family',label:'分析方法',value:'pcfg',options:families.map(([id,label])=>[id,label])},
      {key:'version',label:'对照条件',value:'0',options:[['0','基准例'],['1','对照例一'],['2','对照例二']]}],
    compute:({family,version}) => families.find(([id]) => id===family)[2](Number(version))});
})();
