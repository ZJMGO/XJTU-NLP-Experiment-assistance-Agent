(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const models = window.YUZHENG_MODELS || [];
  const modelMap = new Map(models.map(model => [model.id, model]));
  const guided = {
    transformer: {
      title: '单个词语变化后，Transformer 的分类概率怎样变化？', kind: 'TRANSFORMER ENCODER',
      question: '固定当前账号的 checkpoint 和推理流程，只更换一句评论中的一个词。观察模型输出是否变化，并区分“预测变化”与“变化原因”的证据。',
      fixed: '同一账号权重、词元规则、注意力观察头与分类头', variable: '输入文本中的一个词语', evidence: '有效词元、三类概率及有 / 无 mask 的查询注意力行',
      task: '请让两句文本只相差一个词或短语，再比较各自的实际概率。',
      fields: [
        {id:'text', label:'评论文本', type:'text', a:'外观好看但电池不耐用', b:'外观难看但电池不耐用', hint:'两句只更换一个表达；每句最多 48 个汉字。'},
        {id:'head', label:'固定注意力观察头', type:'select', shared:true, a:0, options:[[0,'头 0'],[1,'头 1']], hint:'两侧查看同一个头；只选择已有 trace 的切片，不改变模型计算。'},
        {id:'contrast', label:'对照方式', type:'info', text:'服务端对每句话都会返回有 / 无 key padding mask 的真实注意力与分类概率；池化始终排除 PAD。'},
      ], api:'/api/trace', oldPage:'/', oldLabel:'打开当前 Transformer 结构讲解'
    },
    bpe: {
      title: '增加合并规则会怎样改变一段文本的切分？', kind: 'BPE SUBWORD TOKENIZATION',
      question: '固定训练语料与输入文本，只增加 BPE 学到的合并次数。追踪哪些高频相邻符号被合并，以及输入序列长度如何变化。',
      fixed: 'CCSD 教学语料、输入文本与合并算法', variable: '学习合并次数：4 → 12', evidence: '切分 token、实际合并数、输入序列长度',
      task: '观察 BPE 的规则来自固定训练语料；某个字符序列在输入中出现，不代表它的语义被模型理解。',
      fields: [
        {id:'text', label:'固定输入文本', type:'text', shared:true, a:'这家酒店的服务很好', hint:'规则来自项目内的中文教学语料；可以观察实际发生的合并。'},
        {id:'merges', label:'学习合并次数', type:'number', a:4, b:12, min:0, max:24, hint:'两侧输入完全相同，只改变学习到的合并规则数量。'},
      ], api:'/api/bpe/trace', oldPage:'/bpe.html', oldLabel:'打开 BPE 原理讲解'
    },
    embedding: {
      title: '同一个词元放在不同位置时，输入向量改变了什么？', kind: 'TOKEN + POSITION EMBEDDING',
      question: '使用同一账号 checkpoint 和同一句文本。A 按正常序列位置查表；B 将词元放到同一个固定位置。对照词向量、位置向量和两者相加的结果。',
      fixed: '同一输入文本、词元 ID 与账号 checkpoint', variable: '位置编码方式：序列位置 → 固定位置', evidence: '词向量、位置向量、相加向量与首 token 逐维数值',
      task: '固定位置模式只用于隔离位置向量的作用；它不是一个正常的句子编码方式。',
      fields: [
        {id:'text', label:'固定输入文本', type:'text', shared:true, a:'外观好看但电池不耐用', hint:'同一个控件会用于 A / B，固定词元内容与 ID。'},
        {id:'position_mode', label:'位置查表方式', type:'select', a:'sequence', b:'fixed', options:[['sequence','按序列位置'],['fixed','所有词元固定位置']], hint:'B 侧将使用下面指定的固定位置。'},
        {id:'fixed_position', label:'固定位置编号', type:'number', shared:true, a:1, min:0, max:47, hint:'固定位置使用 1，便于比较首个词元的位置向量。'},
      ], api:'/api/embedding/trace', oldPage:'/embedding.html', oldLabel:'打开 Embedding 原理讲解'
    },
    word2vec: {
      title: '上下文窗口变大后，CBOW 与 Skip-gram 样本如何变化？', kind: 'WORD2VEC TRAINING OBJECTIVES',
      question: '固定同一份小型中文教学语料、训练轮数和学习率，只改变上下文窗口。查看两种训练目标实际生成的样本、损失轨迹与目标词近邻。',
      fixed: '分层抽样的 CCSD 小语料、训练轮数、学习率与向量维度', variable: '上下文窗口：1 → 3', evidence: 'CBOW / Skip-gram 样本数、损失首末值、目标词近邻',
      task: '这是可复现的教学小样本训练，不是大型预训练结果；随机初始化导致近邻存在波动。',
      fields: [
        {id:'window', label:'上下文窗口', type:'number', a:1, b:3, min:1, max:4, hint:'窗口越大，单个中心词可关联的上下文词越多。'},
        {id:'epochs', label:'固定训练轮数', type:'number', shared:true, a:12, min:1, max:40, hint:'固定轮数，防止同时改变两个实验条件。'},
        {id:'learning_rate', label:'固定学习率', type:'number', shared:true, a:0.08, min:0.01, max:0.5, step:0.001, hint:'两侧使用同一个学习率；教学后端允许 0.01–0.5。'},
      ], api:'/api/word2vec/trace', oldPage:'/word2vec.html', oldLabel:'打开 Word2Vec 原理讲解'
    },
    bert: {
      title: 'BERT 不同层的注意力切片展示什么？', kind: 'BERT MASKED LANGUAGE MODEL',
      question: '固定带有一个 [MASK] 的句子和注意力头，只切换所查看的 Encoder 层。比较被遮盖位置的注意力分布；同时核对候选词预测保持一致，因为层/头设置只选择可视化切片。',
      fixed: '预训练 checkpoint、输入文本、[MASK] 位置、注意力头', variable: '注意力观察层：第 1 层 → 第 12 层', evidence: 'WordPiece 序列、[MASK] 位置、Top-5 预测及该层注意力行',
      task: '注意力切片是观察值，不能单独证明模型使用了哪条因果路径。运行首次请求时可能需要加载预训练权重。',
      fields: [
        {id:'text', label:'固定带遮盖的文本', type:'text', shared:true, a:'这家酒店的服务很[MASK]。', hint:'必须恰好一个 [MASK]；分词后最多 48 个词元（含 [CLS]、[SEP]）。'},
        {id:'layer', label:'注意力观察层', type:'number', a:1, b:12, min:1, max:12, hint:'只切换被展示的注意力矩阵，不重新定义预测任务。'},
        {id:'head', label:'固定注意力头', type:'number', shared:true, a:0, min:0, max:11, hint:'注意力头编号从 0 开始，BERT-base-Chinese 有 12 个头。'},
      ], api:'/api/bert/trace', oldPage:'/bert.html', oldLabel:'打开 BERT 原理讲解'
    },
    grammar: {
      title: 'CFG 与 CSG 对 aⁿbⁿcⁿ 串的判断有何差异？', kind: 'FORMAL GRAMMAR · CFG / CSG',
      question: '固定输入串 aabbcc，只切换示例文法。查看 CFG 与 CSG 是否接受该串，以及产生式逐步推导轨迹。',
      fixed: '输入串 aabbcc、字母表与服务端示例产生式', variable: '文法类型：CFG → CSG', evidence: '接受/拒绝结果、a/b/c 计数、推导规则与中间句型',
      task: '本实验用的是明确列出的教学文法与有限示例语言。程序返回的成员判断只对这些规则成立，不代表通用句法分析器。',
      fields: [
        {id:'text', label:'固定输入串', type:'text', shared:true, a:'aabbcc', hint:'仅允许 a、b、c；输入长度受服务端演示规则限制。'},
        {id:'grammar', label:'示例文法', type:'select', a:'cfg', b:'csg', options:[['cfg','CFG · aⁿbⁿ'],['csg','CSG · aⁿbⁿcⁿ']], hint:'输入不变，只切换产生式系统。'},
      ], api:'/api/grammar/trace', oldPage:'/grammar.html', oldLabel:'打开 CFG / CSG 原理讲解'
    },
    rnn: {redirect:'/rnn.html', label:'RNN', detail:'RNN 已有专用的完整指导：环境检查、顺序对照、状态取证、解释和实验归档。'},
    lstm: {
      title:'交换分句顺序后，LSTM 的细胞记忆如何变化？',kind:'LONG SHORT-TERM MEMORY',
      question:'固定同一模型权重，比较两条只交换分句顺序的评论。追踪输入门、遗忘门、输出门和细胞状态，并核对句末分类概率。',
      fixed:'同一 LSTM 权重与字符级词元规则',variable:'分句顺序',evidence:'分类概率、每步门值与细胞状态',
      task:'对照文本应尽量只交换分句顺序；门值是计算状态证据，不能单独证明词语的因果贡献。',
      fields:[{id:'text',label:'文本 A · 服务在前',type:'text',a:'服务很好，但是菜品很差。',b:'菜品很差，但是服务很好。',hint:'两条文本含相同分句，仅交换先后顺序。'}],
      api:'/api/lstm/trace',oldPage:'/lstm.html',oldLabel:'打开 LSTM 原理与自由探索'
    },
    gru: {
      title:'交换分句顺序后，GRU 更新门如何保留前文？',kind:'GATED RECURRENT UNIT',
      question:'固定同一模型权重，比较两条只交换分句顺序的评论。追踪重置门、更新门、候选状态和最终隐藏状态。',
      fixed:'同一 GRU 权重与字符级词元规则',variable:'分句顺序',evidence:'分类概率、每步重置门/更新门与隐藏状态',
      task:'对照文本应尽量只交换分句顺序；门值描述本次计算，不能单独证明某个分句导致预测。',
      fields:[{id:'text',label:'文本 A · 服务在前',type:'text',a:'服务很好，但是菜品很差。',b:'菜品很差，但是服务很好。',hint:'两条文本含相同分句，仅交换先后顺序。'}],
      api:'/api/gru/trace',oldPage:'/gru.html',oldLabel:'打开 GRU 原理与自由探索'
    },
    ngram: {redirect:'/experiment.html', label:'N-gram + Add-One', detail:'N-gram 已有完整课程实验，包含准备、运行、取证、复验和实验报告。'},
  };
  const modelId = params.get('model') || 'transformer';
  // Preserve old bookmarks after the four applied models gained dedicated guides.
  if (['hmm', 'text-classifier', 'decoder', 'pcfg'].includes(modelId)) {
    location.replace(`/applied-experiment.html?${params.toString()}${location.hash}`);
    return;
  }
  const model = modelMap.get(modelId);
  const config = guided[modelId];
  if (!model || !config) {
    $('model-title').textContent = '未找到此模型的实验指导';
    $('model-description').textContent = '请从模型目录选择一个已开放的实验。';
    return;
  }

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const state = {step:'prepare', traces:null, transfer:null, busy:false, environment:null, evidenceSaved:false, preparedSignature:null, traceSignature:null, evidenceSignature:null, reflectionSignature:null, transferSignature:null, transferReflectionSignature:null, agentConfigured:false, agentBusy:false, agentSession:null};
  const draftStorage = window.NLPLearning.storage(`workbench:${modelId}`);
  function initPicker() {
    const picker = $('workbench-model');
    picker.innerHTML = models.filter(item => item.ready).map(item => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');
    picker.value = modelId;
    picker.addEventListener('change', () => location.assign(guided[picker.value]?.redirect || modelMap.get(picker.value)?.guidePage || `/workbench.html?model=${encodeURIComponent(picker.value)}`));
  }
  const resourceNotes = {
    transformer:'当前账号 Transformer checkpoint；CPU 可完成一次小输入推理。', bpe:'固定 CCSD 教学语料上的规则统计，不需要下载模型。', embedding:'复用当前账号 Transformer checkpoint 的词表和向量表。', word2vec:'固定 CCSD 小语料的 CPU 教学训练，运行时间随轮数增加。', bert:'BERT-base-Chinese 预训练权重；首次运行可能下载，CPU 推理较慢。', grammar:'项目内有限教学文法，按规则进行推导，不需要模型权重。', lstm:'项目内 chinese_lstm.pt 小型 checkpoint，CPU 推理。', gru:'项目内 chinese_gru.pt 小型 checkpoint，CPU 推理。'
  };
  async function checkEnvironment() {
    const status = $('environment-status'), detail = $('environment-detail');
    if (!status) return;
    status.textContent='检查服务…'; status.className='checking';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/auth/me', {headers:{Accept:'application/json'}, signal:controller.signal});
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(response.status === 401 ? '当前未登录；仍可查看页面，但运行实验需要有效会话。' : `服务返回 ${response.status}`);
      const user = data.user || data;
      status.textContent = user.username ? `已连接 · ${user.username}` : '服务已连接';
      detail.textContent = '服务和会话可用；模型权重、语料和 checkpoint 会在真实运行时逐项确认。';
      status.className='ready'; state.environment={ok:true,user:user.username || null,checked_at:new Date().toISOString()};
    } catch (error) { const message=error.name==='AbortError'?'服务检查超时，请确认实验服务已启动。':error.message; status.textContent='需要检查服务'; detail.textContent=message; status.className='error'; state.environment={ok:false,error:message,checked_at:new Date().toISOString()}; }
    finally { clearTimeout(timeout); }
  }
  function renderInputs() {
    $('setup-form').innerHTML = config.fields.map(field => {
      if (field.type === 'info') return `<div class="setup-field setup-field-info"><label>${esc(field.label)}</label><small>${esc(field.text)}</small></div>`;
      const build = (side, initial) => {
        const id = `${field.id}-${side}`;
        const control = field.type === 'select'
          ? `<select id="${id}">${field.options.map(([value,label]) => `<option value="${esc(value)}" ${value === initial ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`
          : `<input id="${id}" type="${field.type}" value="${esc(initial)}" ${field.min != null ? `min="${field.min}"` : ''} ${field.max != null ? `max="${field.max}"` : ''} ${field.step != null ? `step="${field.step}"` : ''} ${field.type === 'text' ? 'maxlength="240"' : ''}>`;
        return `<div class="setup-field"><label for="${id}">${esc(side === 'shared' ? '固定条件 · ' : side === 'a' ? '条件 A · ' : '条件 B · ')}${esc(field.label)}</label>${control}${side !== 'b' ? `<small>${esc(field.hint || '')}</small>` : '<small>除标为固定的变量外，尽量只改变一个条件。</small>'}</div>`;
      };
      return field.shared
        ? build('shared', field.a).replace('class="setup-field"', 'class="setup-field setup-field-shared"')
        : build('a', field.a) + build('b', field.b);
    }).join('');
    $('setup-note').textContent = config.task;
  }
  function valueOf(field, side) {
    const element = $(`${field.id}-${field.shared ? 'shared' : side}`);
    if (field.type === 'number') return Number(element.value);
    return element.value;
  }
  function payloadFor(side) {
    const payload = {};
    for (const field of config.fields) {
      if (field.type === 'info') continue;
      const key = field.id === 'text' ? 'text' : field.id;
      payload[key] = valueOf(field, side);
    }
    if (modelId === 'embedding' && payload.position_mode === 'fixed') payload.fixed_position = payload.fixed_position ?? 1;
    return payload;
  }
  function validate(payloadA, payloadB) {
    for (const field of config.fields) {
      if (field.type === 'text' && (!payloadA[field.id] || !payloadA[field.id].trim() || !payloadB[field.id] || !payloadB[field.id].trim())) return `${field.label}不能为空。`;
      if (field.type === 'number' && [payloadA[field.id], payloadB[field.id]].some(value => !Number.isFinite(value) || value < field.min || value > field.max)) return `${field.label}超出允许范围。`;
      if (field.type === 'number' && !Number.isInteger(payloadA[field.id]) && field.id !== 'learning_rate') return `${field.label}必须是整数。`;
      if (field.type === 'number' && !Number.isInteger(payloadB[field.id]) && field.id !== 'learning_rate') return `${field.label}必须是整数。`;
    }
    const differing = config.fields.filter(field=>!field.shared && field.type !== 'info' && payloadA[field.id] !== payloadB[field.id]);
    if (!differing.length) return '请让 A / B 的实验变量不同，才能进行对照。';
    if (modelId === 'bert' && [payloadA.text,payloadB.text].some(text=>(text.match(/\[MASK\]/g)||[]).length !== 1)) return 'BERT 的每条文本必须恰好包含一个 [MASK]。';
    if (modelId === 'grammar' && [payloadA.text,payloadB.text].some(text=>!/^[abc]+$/.test(text))) return '教学文法的输入只能包含 a、b、c，且不能为空。';
    if (['lstm','gru'].includes(modelId) && [...payloadA.text].sort().join('') !== [...payloadB.text].sort().join('')) return '顺序对照应保留相同字符，只交换分句顺序，请勿同时改变内容。';
    return null;
  }
  const lessonNotes = {
    transformer:{formula:'Encoder 将词元与位置表示转换为上下文状态，分类头输出三类概率。Key padding mask 遮挡 PAD 的 key 列；池化始终排除 PAD，注意力权重不是分类的因果归因。',prompt:'记录查询词元索引与头编号，引用 A / B 的同一类别概率、某个 key 的有 / 无 mask 权重及 PAD 注意力总和。无 PAD 时请说明这一限制。',transfer:['屏幕清晰但电池不耐用','屏幕模糊但电池不耐用']},
    bpe:{formula:'BPE 每轮统计训练序列中的相邻符号对，合并最高频对；学到的规则再依次应用到输入。合并不等于理解词义。',prompt:'写出至少一条实际合并规则、应用前后的 token 或序列长度；如果没有应用合并，也记录这个结果。',transfer:['这家酒店的环境很好']},
    embedding:{formula:'输入表示 xᵢ = TokenEmbedding(tokenᵢ) + PositionEmbedding(positionᵢ)。固定词元后，改变位置只改变第二项。',prompt:'选择一个词元，引用同一维的词向量、位置向量和相加值，说明 A / B 哪项相同、哪项变化。',transfer:['屏幕清晰但是电池很差']},
    word2vec:{formula:'CBOW：上下文 → 中心词；Skip-gram：中心词 → 上下文。窗口决定训练样本，损失是当前小语料训练目标，不是通用语义质量。',prompt:'引用窗口、CBOW / Skip-gram 样本数、至少一条对齐样本，以及损失轨迹中的具体数值。',transfer:[]},
    bert:{formula:'Masked LM 用双向上下文预测 [MASK]。层 / 头参数只选择注意力切片，并不改变模型或重新定义预测。',prompt:'引用 [MASK] 的索引、A / B 的层和头、一个注意力权重，并核对两侧 Top-5 候选是否一致。',transfer:['这家酒店的环境很[MASK]。']},
    grammar:{formula:'CFG 的产生式左部是单个非终结符；本例生成 aⁿbⁿ。CSG 教学规则包含相邻符号替换，用于展示 aⁿbⁿcⁿ。',prompt:'引用两种文法的接受 / 拒绝结果和 a、b、c 计数；接受时至少指出一条产生式及前后句型。',transfer:['aabb']},
    lstm:{formula:'cₜ = fₜ ⊙ cₜ₋₁ + iₜ ⊙ gₜ；hₜ = oₜ ⊙ tanh(cₜ)。门值在 0–1 之间，细胞状态保留累积信息。',prompt:'选择具体时间步，引用一个门值、细胞状态及句末概率；说明该位置的输入和前文。',transfer:['环境很好，但是价格很高。','价格很高，但是环境很好。']},
    gru:{formula:'hₜ = (1 − zₜ) ⊙ h̃ₜ + zₜ ⊙ hₜ₋₁。本实现中 zₜ 越接近 1，保留前一隐藏状态的比例越大。',prompt:'选择具体时间步，引用重置门、更新门或隐藏状态的数值，并结合输入顺序对照。',transfer:['环境很好，但是价格很高。','价格很高，但是环境很好。']}
  };
  function writeDraft() {
    const draft={inputs:{},fields:{},preparedSignature:state.preparedSignature};
    for(const field of config.fields || []) if(field.type!=='info') for(const side of field.shared?['shared']:['a','b']) {const id=`${field.id}-${side}`;if($(id))draft.inputs[id]=$(id).value;}
    for(const id of ['prediction','evidence-note','reflection','limitation','transfer-prediction','transfer-reflection','transfer-text-a','transfer-text-b','transfer-text-shared','transfer-target']) if($(id))draft.fields[id]=$(id).value;
    draftStorage.set(draft);
  }
  function readDraft() {
    try {
      const saved=draftStorage.get();
      if (!saved) return;
      const fields=saved.fields || {};
      state.transferDraft=Object.fromEntries(Object.entries(fields).filter(([id])=>/^transfer-(?:text-(?:a|b|shared)|target)$/.test(id)));
      for(const [id,value] of Object.entries(saved.inputs || {})) if($(id))$(id).value=value;
      if(fields.prediction != null)$('prediction').value=fields.prediction;
      if (saved.preparedSignature === signature()) state.preparedSignature = saved.preparedSignature;
      // Trace-dependent notes are deliberately not restored: the trace is never persisted.
      for(const id of ['evidence-note','reflection','limitation','transfer-prediction','transfer-reflection']) if($(id))$(id).value='';
    } catch { /* An invalid or unavailable draft must not block experiments. */ }
  }
  function notice(message) {$('workflow-message').hidden=!message;$('workflow-message').textContent=message||'';}
  function invalidateTransfer(){state.transfer=null;state.transferSignature=null;state.transferReflectionSignature=null;$('transfer-result').hidden=true;$('completion-card').hidden=true;$('transfer-reflection').value='';$('report-status').textContent='';$('report-preview').textContent='实验条件或记录已变化，请重新完成复验后归档。';}
  function clearInterpretation(){
    state.evidenceSaved=false;state.evidenceSignature=null;state.reflectionSignature=null;
    $('evidence-note').value='';$('reflection').value='';$('limitation').value='';
    resetWorkbenchAgent('当前实验证据已失效，请重新运行后提问。');
    invalidateTransfer();
  }
  function invalidateMain() {
    state.traces=null;state.traceSignature=null;clearInterpretation();state.preparedSignature=null;
    $('evidence-cards').innerHTML='<div class="empty-evidence">条件或预测已更新，请重新运行 A / B 获取对应证据。</div>';
    $('raw-trace-json').textContent='当前条件尚无 trace';$('transfer-result').hidden=true;$('completion-card').hidden=true;
    $('resource-status').textContent='当前条件需要重新运行确认。';$('run-status').textContent='条件已变更 · 待运行';
    document.querySelector('.status-dot').className='status-dot';
  }
  function tokensHTML(tokens) {
    return `<div class="token-flow">${(tokens || []).slice(0,24).map(token => `<span>${esc(token)}</span>`).join('')}${(tokens || []).length > 24 ? `<small>… ${tokens.length} 个</small>` : ''}</div>`;
  }
  function metricCard(label, value, detail='') {
    return `<article class="evidence-card"><small>${esc(label)}</small><strong>${esc(value)}</strong><p>${esc(detail)}</p></article>`;
  }
  function barsHTML(items, labelKey, valueKey, fixedScale) {
    const max = Math.max(...items.map(item => Number(item[valueKey]) || 0), 0.000001);
    const scale = Number.isFinite(fixedScale) && fixedScale > 0 ? fixedScale : (max <= 1 ? 1 : max);
    return `<div class="metric-bars">${items.map(item => `<div class="metric-bar-row"><span title="${esc(item[labelKey])}">${esc(item[labelKey])}</span><i><b style="width:${Math.max(0,Math.min(100,Number(item[valueKey]) / scale * 100))}%"></b></i><strong>${Number(item[valueKey]).toFixed(4)}</strong></div>`).join('')}</div>`;
  }
  function word2vecLossRange(...traces) {
    const values=traces.flatMap(trace=>Object.values(trace?.loss_history || {}).flat()).map(Number).filter(Number.isFinite);
    return {min:0,max:Math.max(0,...values) || 1};
  }
  function lossHTML(values,name,axis) {
    const data=(values || []).map(Number).filter(Number.isFinite);
    if(!data.length)return '';
    const min=axis?.min ?? Math.min(...data),max=axis?.max ?? Math.max(...data),range=max-min||1;
    const points=data.map((value,index)=>`${8+index/Math.max(1,data.length-1)*264},${62-(value-min)/range*48}`).join(' ');
    return `<div class="loss-series"><b>${esc(name)}</b><svg viewBox="0 0 280 76" role="img" aria-label="${esc(name)} ${data.length} 轮损失，从 ${data[0].toFixed(4)} 到 ${data.at(-1).toFixed(4)}，纵轴 ${min.toFixed(4)} 至 ${max.toFixed(4)}"><line x1="8" y1="64" x2="272" y2="64" stroke="currentColor" opacity=".15"/><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="2"/>${data.length===1?`<circle cx="8" cy="${62-(data[0]-min)/range*48}" r="2" fill="currentColor"/>`:''}</svg><span>第 1 轮 ${data[0].toFixed(4)} → 第 ${data.length} 轮 ${data.at(-1).toFixed(4)}</span><small>纵轴区间 ${min.toFixed(4)}–${max.toFixed(4)}；${axis?'本次 A/B 与两种训练目标共用此刻度；':''}完整逐轮数据见 JSON</small></div>`;
  }
  function transformerValidPositions(trace) {
    const tokens=trace?.tokens || [];
    return tokens.flatMap((token,index)=>{
      const valid=Array.isArray(trace.valid) ? Boolean(trace.valid[index]) : (Number.isFinite(trace.input?.valid_length) ? index<trace.input.valid_length : token!=='<PAD>');
      return valid ? [index] : [];
    });
  }
  function transformerCommonPositions(traceA,traceB) {
    const b=new Set(transformerValidPositions(traceB));
    return transformerValidPositions(traceA).filter(index=>b.has(index));
  }
  function transformerAttentionHTML(trace,position,head) {
    const masked=trace.masked?.attention?.weights?.[head]?.[position],unmasked=trace.unmasked?.attention?.weights?.[head]?.[position];
    if(!Array.isArray(masked) || !Array.isArray(unmasked) || !masked.length || masked.length!==unmasked.length || masked.length!==trace.tokens?.length || ![...masked,...unmasked].every(Number.isFinite))return '<p class="visual-caption">本次 trace 未包含所选头完整的有 / 无 mask 注意力行；请查看已有类别概率及 JSON。</p>';
    const valid=new Set(transformerValidPositions(trace)),effective=[],padding=[];
    trace.tokens.forEach((token,index)=>(valid.has(index)?effective:padding).push(index));
    const compare=indices=>indices.map(index=>`<div><p class="visual-caption">key ${index} · ${esc(trace.tokens[index])} · ${valid.has(index)?'有效词元':'PAD'}</p>${barsHTML([{label:'有 mask',value:masked[index]},{label:'无 mask',value:unmasked[index]}],'label','value',1)}</div>`).join('');
    const padMass=[{label:'有 mask',value:padding.reduce((sum,index)=>sum+masked[index],0)},{label:'无 mask',value:padding.reduce((sum,index)=>sum+unmasked[index],0)}];
    return `<p class="visual-caption">查询位置 ${position}「${esc(trace.tokens[position])}」· 头 ${head}（索引从 0 开始）。所有条形固定按 0–1 显示；数值来自本次前向计算。</p>${compare(effective)}${padding.length?`<p class="visual-caption">${padding.length} 个 PAD key 的注意力总和（逐项四舍五入后求和）</p>${barsHTML(padMass,'label','value',1)}<details class="raw-trace"><summary>展开各 PAD key 的权重</summary>${compare(padding)}</details>`:'<p class="visual-caption">本输入没有 PAD key，不能据此声称观察到了 padding 遮挡效果。</p>'}<p class="visual-caption">mask 只遮挡 PAD 的 key 列；两条分支的分类池化始终排除 PAD。注意力权重不是最终分类的因果归因。</p>`;
  }
  function selectedPositionHTML(traceA,traceB) {
    const count=Math.min(traceA.tokens?.length || 0,traceB.tokens?.length || 0),positions=modelId==='transformer'?transformerCommonPositions(traceA,traceB):Array.from({length:count},(_,index)=>index);
    if(!positions.length)return '';
    return `<div class="trace-selector"><label for="evidence-position">${modelId==='transformer'?'有效查询位置':'观察位置'}</label><select id="evidence-position">${positions.map(index=>`<option value="${index}" ${index===Number(state.position||0)?'selected':''}>${index} · A「${esc(traceA.tokens[index])}」 / B「${esc(traceB.tokens[index])}」</option>`).join('')}</select><span>${modelId==='transformer'?'只列 A/B 均有效的位置；':''}选定位置与证据说明会写入报告</span></div>`;
  }
  function bpeProcessHTML(trace, limit=8) {
    // Applied-rule summaries contain counts; only steps contain input snapshots.
    const steps=(trace.steps || []).filter(step=>Array.isArray(step.pair));
    const initial=trace.initial_tokens || trace.steps?.[0]?.tokens || [];
    const process=steps.slice(0,limit).map(step=>`<div><small>学习规则 #${esc(step.rank)} · 训练频次 ${esc(step.training_count)} · 输入相邻频次 ${esc(step.input_count)} · 实际替换 ${esc(step.replacement_count)} 次</small><strong>${esc(step.pair.join(' + '))} → ${esc(step.merged_token)}</strong><span>合并前：${esc((step.tokens_before || []).join(' · '))}</span><span>合并后：${esc((step.tokens || []).join(' · '))}</span></div>`).join('');
    return `<p class="visual-caption">初始序列</p>${tokensHTML(initial)}<div class="derivation-flow">${process || '<p class="visual-caption">本输入没有应用合并；学到的规则可能没有在此输入中命中。</p>'}</div><p class="visual-caption">最终切分</p>${tokensHTML(trace.tokens)}<p class="visual-caption">学习上限 ${esc(trace.merges)} 条，实际学到 ${trace.learned_merges?.length || 0} 条，本输入应用 ${steps.length} 条；相邻频次包含重叠位置，实际替换按不重叠位置进行。${steps.length>limit?`这里只展开前 ${limit} 条；`:''}完整规则和中间序列见 JSON。</p>`;
  }
  function grammarProcessHTML(trace, limit=Infinity) {
    const form=value=>esc(value === '' ? 'ε' : value ?? '—');
    const counts=trace.counts || {};
    // Rejected traces carry a membership check, not a failed derivation.
    if (!trace.accepted) {
      const evidence=(trace.steps || []).find(step=>step.evidence_only);
      return `<div class="derivation-flow"><div><small>待判断的输入串</small><strong>${form(trace.text)}</strong><span>计数 a:${esc(counts.a)} · b:${esc(counts.b)} · c:${esc(counts.c)}</span></div><div><small>成员判断 · 拒绝</small><span>${esc(trace.reason || evidence?.reason || '该输入不属于当前示例语言。')}</span></div></div><p class="visual-caption">服务端返回的是成员检查证据；本次没有接受该输入的产生式推导。</p>`;
    }
    const steps=(trace.steps || []).filter(step=>!step.evidence_only && step.rule);
    const process=steps.slice(0,limit).map((step,index)=>`<div><small>第 ${index+1} 步 · ${esc(step.rule)} · 替换位置 ${esc(step.position)}（从 0 开始）</small><span>替换前</span><strong>${form(step.before)}</strong><span>应用产生式后</span><strong>${form(step.after ?? step.form)}</strong></div>`).join('<i aria-hidden="true">↓</i>');
    return `<div class="derivation-flow">${process}</div><p class="visual-caption">${steps.length>limit?`这里只展开前 ${limit} 步；完整推导见 JSON。`:'从起始符号逐步应用服务端产生式，最后得到输入串。'} ε 表示空串。只展示有限教学文法的推导。</p>`;
  }
  function recurrentProcessHTML(step) {
    const value=key=>Number(step?.[key]?.[0]);
    const required=modelId==='lstm'
      ? ['forget_gate','previous_cell','input_gate','candidate_cell','cell','output_gate','hidden']
      : ['update_gate','previous_hidden','candidate_hidden','hidden'];
    if(!required.every(key=>Number.isFinite(value(key))))return '';
    const f=key=>value(key).toFixed(4);
    const equation=modelId==='lstm'
      ? `cₜ[0] = ${f('forget_gate')} × ${f('previous_cell')} + ${f('input_gate')} × ${f('candidate_cell')} ≈ ${f('cell')}；hₜ[0] = ${f('output_gate')} × tanh(${f('cell')}) ≈ ${f('hidden')}`
      : `hₜ[0] = (1 − ${f('update_gate')}) × ${f('candidate_hidden')} + ${f('update_gate')} × ${f('previous_hidden')} ≈ ${f('hidden')}`;
    const detail=modelId==='lstm'
      ? '遗忘门保留旧细胞状态，输入门写入候选内容，输出门决定如何读出新的细胞状态。'
      : '本实现中更新门 z 越接近 1，保留上一隐藏状态的比例越大；重置门参与服务端的候选状态计算。';
    return `<p class="sample-equation"><b>维度 0 的更新</b><br>${esc(equation)}</p><p class="visual-caption">${detail} 等式使用 trace 中四位小数近似；完整向量见 JSON。</p>`;
  }
  function renderModelView(traceA, traceB) {
    const cards = [], visuals = [];
    if (modelId === 'transformer') {
      const positions=transformerCommonPositions(traceA,traceB),head=Number(state.traces?.payloadA?.head || 0);
      if(!positions.includes(Number(state.position||0)))state.position=positions[0] ?? 0;
      for (const [label, trace] of [['A',traceA],['B',traceB]]) {
        const result = trace.masked || {};
        cards.push(metricCard(`条件 ${label} · 预测`, trace.output?.prediction || '已运行', `有效词元 ${trace.input?.valid_length ?? (trace.tokens||[]).filter(token => token !== '<PAD>').length}`));
        const unmaskedIndex=(trace.unmasked?.probabilities || []).indexOf(Math.max(...(trace.unmasked?.probabilities || [])));
        cards.push(metricCard(`条件 ${label} · 有/无 mask`, `${trace.output?.prediction ?? '—'} / ${trace.labels?.[unmaskedIndex] ?? '—'}`, '两次分类都来自同一权重；这不是因果解释。'));
        const validPositions=transformerValidPositions(trace);
        const probs = (result.probabilities || []).map((value,index) => ({label:trace.labels?.[index] ?? `类别 ${index}`, value:Number(value)}));
        const unmaskedProbs=(trace.unmasked?.probabilities || []).map((value,index)=>({label:trace.labels?.[index] ?? `类别 ${index}`,value:Number(value)}));
        visuals.push(`<section class="trace-visual"><h3>条件 ${label} · 输入、概率与注意力</h3><p class="visual-caption">有效输入词元</p>${tokensHTML(validPositions.map(index=>trace.tokens[index]))}<p class="visual-caption">有效 ${validPositions.length} 个，PAD ${(trace.tokens?.length||0)-validPositions.length} 个；下方注意力对照单独列出 PAD key。</p>${probs.length?`<p class="visual-caption">类别概率 · 有 key padding mask</p>${barsHTML(probs,'label','value',1)}`:''}${unmaskedProbs.length?`<p class="visual-caption">类别概率 · 无 key padding mask</p>${barsHTML(unmaskedProbs,'label','value',1)}`:''}<p class="visual-caption">查询注意力行</p>${transformerAttentionHTML(trace,Number(state.position||0),head)}</section>`);
      }
      const delta = (traceA.masked?.probabilities || []).map((value,index) => ({label:traceA.labels?.[index] || `类别 ${index}`, value:Math.abs(Number(value) - Number(traceB.masked?.probabilities?.[index] || 0))}));
      if (delta.length) visuals.push(`<section class="trace-visual"><h3>A / B 概率绝对差</h3>${barsHTML(delta,'label','value')}</section>`);
    } else if (modelId === 'bpe') {
      for (const [label, trace] of [['A',traceA],['B',traceB]]) {
        cards.push(metricCard(`条件 ${label} · 序列长度`, `${trace.initial_sequence_length} → ${trace.final_sequence_length}`, `学到 ${trace.learned_merges?.length || 0} 条规则；本输入应用 ${trace.applied_merges?.length || 0} 条`));
        cards.push(metricCard(`条件 ${label} · 训练词表`, trace.vocabulary_size, `输入覆盖 ${trace.unknown_input_symbols?.length ? '有未知符号' : '无未知符号'}`));
        visuals.push(`<section class="trace-visual"><h3>条件 ${label} · 切分与实际合并</h3>${bpeProcessHTML(trace)}</section>`);
      }
    } else if (modelId === 'embedding') {
      for (const [label, trace] of [['A',traceA],['B',traceB]]) {
        const position=Number(state.position||0);
        cards.push(metricCard(`条件 ${label} · 查表方式`, trace.position_mode, `词表 ${trace.vocab_size} 项；向量维度 ${trace.model?.dimension}`));
        cards.push(metricCard(`条件 ${label} · 所选词元`, `${trace.tokens?.[position]} · ID ${trace.ids?.[position]}`, `位置查表编号 ${trace.positions?.[position]}；未知词元 ${trace.unknown_tokens ?? 0} 个`));
        const rows = [['词向量',trace.token_vectors?.[position]],['位置向量',trace.position_vectors?.[position]],['相加结果',trace.combined?.[position]]];
        visuals.push(`<section class="trace-visual"><h3>条件 ${label} · 位置 ${position} 的向量片段</h3>${rows.map(([name,row]) => `<div class="vector-row"><b>${name}</b>${(row || []).slice(0,8).map((value,index) => `<span title="维度 ${index}: ${value}">${Number(value).toFixed(3)}</span>`).join('')}</div>`).join('')}<p class="visual-caption">列为相同的维度 0–7；完整向量见 JSON。验证每列「词向量 + 位置向量 = 相加结果」。</p></section>`);
      }
    } else if (modelId === 'word2vec') {
      const lossAxis=word2vecLossRange(traceA,traceB);
      for (const [label, trace] of [['A',traceA],['B',traceB]]) {
        cards.push(metricCard(`条件 ${label} · 样本数`, `CBOW ${trace.training_sample_count.cbow} · Skip-gram ${trace.training_sample_count.skipgram}`, `窗口 ${trace.window}；词表 ${trace.vocabulary_size} 项；目标词 ${trace.target_word}`));
        visuals.push(`<section class="trace-visual"><h3>条件 ${label} · 真实逐轮损失</h3>${Object.entries(trace.loss_history || {}).map(([name,values])=>lossHTML(values,name,lossAxis)).join('')}<p class="visual-caption">四条曲线共用从 0 开始的纵轴。损失是每轮样本平均负对数似然；窗口与目标不同，低损失本身不能说明语义向量更好。</p><p class="visual-caption">最近邻：${esc(Object.entries(trace.nearest_neighbors || {}).map(([objective,words]) => `${objective}: ${words.slice(0,3).map(item => item.word).join('、')}`).join('；'))}</p></section>`);
        const sample = trace.aligned_samples?.[0];
        if (sample) visuals.push(`<section class="trace-visual"><h3>条件 ${label} · 对齐训练样本</h3><p class="sample-equation"><b>CBOW</b> [${esc(sample.context.join(' · '))}] → ${esc(sample.cbow_target)}</p><p class="sample-equation"><b>Skip-gram</b> ${esc(sample.center)} → [${esc(sample.skipgram_contexts.join(' · '))}]</p></section>`);
      }
    } else if (modelId === 'bert') {
      for (const [label, trace] of [['A',traceA],['B',traceB]]) {
        cards.push(metricCard(`条件 ${label} · [MASK]`, `索引 ${trace.mask_index}`, `第 ${trace.selected_layer} 层 · 注意力头 ${trace.selected_head}`));
        cards.push(metricCard(`条件 ${label} · Top-1`, `${trace.masked_predictions[0]?.token ?? '—'} · ${trace.masked_predictions[0]?.probability ?? '—'}`, `checkpoint ${trace.model.checkpoint}`));
        visuals.push(`<section class="trace-visual"><h3>条件 ${label} · WordPiece</h3>${tokensHTML(trace.tokens)}</section>`);
        visuals.push(`<section class="trace-visual"><h3>遮盖词候选</h3>${barsHTML(trace.masked_predictions.slice(0,5).map(item=>({label:item.token,value:Number(item.probability)})),'label','value')}<p class="visual-caption">所选层 ${trace.selected_layer} 注意力（[MASK] 查询行）</p>${barsHTML(trace.tokens.map((token,index)=>({label:token,value:Number(trace.attention?.[trace.mask_index]?.[index] || 0)})),'label','value')}</section>`);
      }
    } else if (modelId === 'grammar') {
      for (const [label, trace] of [['A',traceA],['B',traceB]]) {
        cards.push(metricCard(`条件 ${label} · ${trace.name}`, trace.accepted ? '接受' : '拒绝', `语言 ${trace.language}；计数 a:${trace.counts.a} · b:${trace.counts.b} · c:${trace.counts.c}`));
        visuals.push(`<section class="trace-visual"><h3>条件 ${label} · ${trace.accepted?'推导过程':'拒绝证据'}</h3>${grammarProcessHTML(trace)}</section>`);
      }
    } else if (modelId === 'lstm' || modelId === 'gru') {
      const gates = modelId === 'lstm'
        ? [['上一细胞','previous_cell'],['遗忘门','forget_gate'],['输入门','input_gate'],['候选细胞','candidate_cell'],['新细胞','cell'],['输出门','output_gate'],['隐藏状态','hidden']]
        : [['上一隐藏态','previous_hidden'],['重置门','reset_gate'],['更新门','update_gate'],['候选状态','candidate_hidden'],['新隐藏态','hidden']];
      for (const [label, trace] of [['A',traceA],['B',traceB]]) {
        const prediction = trace.output?.prediction || trace.labels?.[trace.probabilities?.indexOf(Math.max(...(trace.probabilities || [])))] || '已运行';
        cards.push(metricCard(`条件 ${label} · 句末分类`, prediction, `有效词元 ${trace.input?.valid_length ?? trace.tokens?.length ?? trace.steps?.length ?? 0}；隐藏维度 ${trace.hidden_dim ?? '—'}`));
        const last = trace.steps?.at(-1);
        if (last) cards.push(metricCard(`条件 ${label} · 最后一步`, trace.tokens?.at(-1) || last.token || '—', `最后隐藏状态范数 ${Math.sqrt((last.hidden || []).reduce((sum,value)=>sum+Number(value)**2,0)).toFixed(3)}；分类头读取此状态得到句末预测。`));
        const rows = gates.map(([name,key]) => {
          const step = trace.steps?.[Number(state.position||0)] || {};
          const values = step[key] || [];
          const isGate=key.endsWith('_gate');
          return `<div class="gate-row"><b>${name}</b><div>${values.slice(0,12).map((value,index)=>`<i title="维度 ${index}: ${value}" style="--gate-value:${Math.max(0,Math.min(1,isGate?Number(value):Math.abs(Number(value))))};--gate-color:${!isGate&&value<0?'#856ac2':'#319e91'}">${Number(value).toFixed(2)}</i>`).join('')}</div><small>${isGate?'门值 0–1':'状态 · 正绿负紫'}</small></div>`;
        }).join('');
        const selected=trace.steps?.[Number(state.position||0)];
        visuals.push(`<section class="trace-visual"><h3>条件 ${label} · 时间步 ${Number(state.position||0)}「${esc(selected?.token || trace.tokens?.[Number(state.position||0)])}」</h3><p class="visual-caption">句末分类概率</p>${barsHTML((trace.labels || []).map((name,index)=>({label:name,value:Number(trace.probabilities?.[index] || 0)})),'label','value')}<div class="gate-rows">${rows}</div>${recurrentProcessHTML(selected)}<p class="visual-caption">门 / 状态为所选时间步的前 12 维，概率始终来自句末分类。门值范围为 0–1；状态正绿负紫，颜色强度在绝对值 1 处饱和，实际值显示在格内；细胞状态不限定在 −1–1。</p></section>`);
      }
    }
    $('evidence-cards').innerHTML = (['transformer','embedding','lstm','gru'].includes(modelId) ? selectedPositionHTML(traceA,traceB):'')+cards.join('');
    $('evidence-cards').insertAdjacentHTML('beforeend', `<div class="trace-visual-grid">${visuals.join('')}</div>`);
    $('evidence-position')?.addEventListener('change',event=>{state.position=Number(event.target.value);clearInterpretation();renderModelView(traceA,traceB);syncWorkbenchAgentControls();notice('观察位置已改变，原证据与解释已清除，请重新记录。');});
  }
  function settingsSummary(side) {
    return config.fields.filter(field=>field.type!=='info').map(field=>`${field.label}: ${valueOf(field,side)}`).join(' · ');
  }
  function signature(payloadA=payloadFor('a'), payloadB=payloadFor('b')) { return JSON.stringify({a:payloadA,b:payloadB}); }
  function evidenceKey(){return state.traceSignature ? `${state.traceSignature}|position:${Number(state.position||0)}` : null;}
  function setBusy(lock) {
    document.querySelectorAll('.work-panel input,.work-panel select,.work-panel textarea,.work-panel button,.work-step,#work-step-toggle').forEach(element=>{element.disabled=lock;});
  }
  async function postTrace(payload, signal) {
    const response=await fetch(config.api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error || `模型服务返回 ${response.status}`);
    return data;
  }
  async function run() {
    if (state.busy) return;
    const payloadA=payloadFor('a'), payloadB=payloadFor('b'), validation=validate(payloadA,payloadB);
    if(validation){$('run-error').hidden=false;$('run-error').textContent=validation;return;}
    if(!$('prediction').value.trim()){$('run-error').hidden=false;$('run-error').textContent='请先写下运行前预测。';return;}
    if(state.preparedSignature!==signature(payloadA,payloadB)){invalidateMain();$('run-error').hidden=false;$('run-error').textContent='请返回环境与条件步骤，确认这次 A / B 的实验条件。';return;}
    const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),modelId==='bert'?120000:60000);
    state.busy=true;state.traces=null;state.traceSignature=null;clearInterpretation();state.position=0;setBusy(true);$('evidence-cards').innerHTML='<div class="empty-evidence">正在重新运行；旧 trace 已失效。</div>';$('raw-trace-json').textContent='等待本次运行';
    $('run-error').hidden=true;$('resource-status').textContent='正在确认本次运行所需的资源…';$('run-status').textContent='正在依次运行条件 A / B';document.querySelector('.status-dot').className='status-dot busy';
    try{
      const prediction=$('prediction').value.trim(), traceA=await postTrace(payloadA,controller.signal), traceB=await postTrace(payloadB,controller.signal);
      state.traces={a:traceA,b:traceB,payloadA,payloadB,prediction,created_at:new Date().toISOString()};state.traceSignature=signature(payloadA,payloadB);
      $('raw-trace-json').textContent=JSON.stringify({a:traceA,b:traceB},null,2);$('resource-status').textContent='真实 A / B 运行成功；资源和接口已确认。';
      $('run-status').textContent='两组 trace 已就绪';document.querySelector('.status-dot').className='status-dot ready';
      renderModelView(traceA,traceB);renderTransferForm(true);syncWorkbenchAgentControls();setStep('evidence');
    }catch(error){state.traces=null;state.traceSignature=null;clearInterpretation();$('run-error').hidden=false;$('run-error').textContent=error.name==='AbortError'?'运行超时，请检查服务和模型资源后重试。首次加载 BERT 权重可能需要更长时间，服务完成下载后可再次运行。':error.message;$('resource-status').textContent='本次运行未完成，资源状态尚未确认。';$('evidence-cards').innerHTML='<div class="empty-evidence">本次运行未成功，没有可用于结论的 A / B 证据。</div>';$('raw-trace-json').textContent='本次运行未成功，尚无完整 A / B trace';$('run-status').textContent='运行失败';document.querySelector('.status-dot').className='status-dot';}
    finally{clearTimeout(timeout);state.busy=false;setBusy(false);}
  }
  function transferTextValues(){
    const notes=lessonNotes[modelId]?.transfer||[];
    if(notes.length>1)return {a:$('transfer-text-a')?.value.trim()??notes[0],b:$('transfer-text-b')?.value.trim()??notes[1]};
    const value=$('transfer-text-shared')?.value.trim()??notes[0]??'';return {a:value,b:value};
  }
  function renderTransferForm(force=false){
    if(!state.traces)return;
    if(!force&&$('transfer-form').dataset.ready==='true')return;
    $('transfer-form').dataset.ready='true';
    const notes=lessonNotes[modelId]?.transfer||[];
    if(modelId==='word2vec'){
      const vocabulary=state.traces.a.vocabulary||[];const current=state.traces.payloadA.target_word||state.traces.a.target_word;const choice=vocabulary.find(word=>word!==current)||vocabulary[0]||'';
      $('transfer-form').innerHTML=`<div class="setup-field setup-field-shared"><label for="transfer-target">复验目标词</label><select id="transfer-target">${vocabulary.map(word=>`<option value="${esc(word)}" ${word===choice?'selected':''}>${esc(word)}</option>`).join('')}</select><small>窗口、轮数和学习率沿用主实验，仅换一个词查看训练目标与近邻。</small></div>`;restoreTransferDraft();return;
    }
    const textField=config.fields.find(field=>field.id==='text');
    if(!textField){$('transfer-form').innerHTML='<p class="field-hint">本模型没有额外复验输入。</p>';return;}
    if(notes.length>1){$('transfer-form').innerHTML=notes.slice(0,2).map((value,index)=>`<div class="setup-field"><label for="transfer-text-${index?'b':'a'}">复验条件 ${index?'B':'A'} · ${esc(textField.label)}</label><input id="transfer-text-${index?'b':'a'}" type="text" maxlength="240" value="${esc(value)}"><small>只更换输入例子，主实验的其余变量保持不变。</small></div>`).join('');}
    else $('transfer-form').innerHTML=`<div class="setup-field setup-field-shared"><label for="transfer-text-shared">复验输入</label><input id="transfer-text-shared" type="text" maxlength="240" value="${esc(notes[0]||'')}"><small>两侧使用同一复验输入，保留主实验的 A / B 对照变量。</small></div>`;
    restoreTransferDraft();
  }
  function restoreTransferDraft(){for(const [id,value] of Object.entries(state.transferDraft||{}))if($(id))$(id).value=value;state.transferDraft=null;}
  function transferPayloads(){
    if(!state.traces)return null;
    const payloadA=JSON.parse(JSON.stringify(state.traces.payloadA)),payloadB=JSON.parse(JSON.stringify(state.traces.payloadB));
    if(modelId==='word2vec'){const target=$('transfer-target')?.value;if(!target)return null;payloadA.target_word=target;payloadB.target_word=target;}
    else if(config.fields.some(field=>field.id==='text')){const values=transferTextValues();payloadA.text=values.a;payloadB.text=values.b;}
    return {payloadA,payloadB};
  }
  async function runTransfer(){
    if(state.busy||!state.traces)return;
    const values=transferPayloads(),prediction=$('transfer-prediction').value.trim();
    if(!values){$('transfer-error').hidden=false;$('transfer-error').textContent='请先选择复验输入。';return;}
    if(!prediction){$('transfer-error').hidden=false;$('transfer-error').textContent='请先写下复验预测。';$('transfer-prediction').focus();return;}
    const validation=validate(values.payloadA,values.payloadB);if(validation&&modelId!=='word2vec'){$('transfer-error').hidden=false;$('transfer-error').textContent=validation;return;}
    if(modelId==='word2vec'){
      const target=values.payloadA.target_word,vocabulary=state.traces.a.vocabulary||[],original=state.traces.payloadA.target_word||state.traces.a.target_word;
      if(!vocabulary.includes(target)||target===original){$('transfer-error').hidden=false;$('transfer-error').textContent='请选择词表中另一个目标词，再检验窗口变化的影响。';return;}
    }else if(values.payloadA.text===state.traces.payloadA.text&&values.payloadB.text===state.traces.payloadB.text){$('transfer-error').hidden=false;$('transfer-error').textContent='复验需要换一个输入例子，请勿直接重复主实验文本。';return;}
    state.busy=true;invalidateTransfer();setBusy(true);$('transfer-error').hidden=true;$('run-transfer').textContent='正在运行复验…';
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),modelId==='bert'?120000:60000);
    try{const a=await postTrace(values.payloadA,controller.signal),b=await postTrace(values.payloadB,controller.signal);state.transfer={a,b,payloadA:values.payloadA,payloadB:values.payloadB,prediction,created_at:new Date().toISOString()};state.transferSignature=`${state.traceSignature}|${signature(values.payloadA,values.payloadB)}|position:${Number(state.position||0)}`;state.transferReflectionSignature=null;renderTransferResult();$('run-transfer').textContent='复验已运行，可重新运行';}
    catch(error){state.transfer=null;$('transfer-error').hidden=false;$('transfer-error').textContent=error.name==='AbortError'?'复验超时，请稍后重试。':error.message;$('run-transfer').textContent='运行新例子的 A / B ↗';}
    finally{clearTimeout(timeout);state.busy=false;setBusy(false);}
  }
  function traceHeadline(trace){
    if(modelId==='grammar')return `${trace.name||trace.language||'文法'}：${trace.accepted?'接受':'拒绝'}`;
    if(modelId==='bpe')return `序列 ${trace.initial_sequence_length??'—'} → ${trace.final_sequence_length??'—'}`;
    if(modelId==='word2vec')return `窗口 ${trace.window??'—'} · 目标词 ${trace.target_word||'—'}`;
    return trace.output?.prediction||trace.prediction||'已运行';
  }
  function renderTransferResult(){
    if(!state.transfer)return;
    const t=state.transfer,lossAxis=modelId==='word2vec'?word2vecLossRange(t.a,t.b):null;$('transfer-result').hidden=false;$('transfer-result').innerHTML=`<strong>复验 A / B 已完成</strong><div class="transfer-evidence-grid">${[['A',t.a],['B',t.b]].map(([label,trace])=>`<section class="trace-visual"><h3>条件 ${label} · ${esc(traceHeadline(trace))}</h3>${transferEvidenceHTML(trace,lossAxis)}</section>`).join('')}</div><details class="raw-trace"><summary>检查完整复验 trace</summary><pre>${esc(JSON.stringify({a:t.a,b:t.b},null,2))}</pre></details><small>以上数据来自本次复验。请对照主实验中的同类证据，解释预测是否成立；完整 trace 会随报告下载。</small>`;
  }
  function transferEvidenceHTML(trace,lossAxis){
    if(modelId==='bpe')return `${bpeProcessHTML(trace,5)}`;
    if(modelId==='transformer'){
      const head=Number(state.transfer?.payloadA?.head || 0),position=actualEvidencePosition(trace);
      const masked=(trace.masked?.probabilities||[]).map((value,index)=>({label:trace.labels?.[index]||`类别 ${index}`,value:Number(value)}));
      const unmasked=(trace.unmasked?.probabilities||[]).map((value,index)=>({label:trace.labels?.[index]||`类别 ${index}`,value:Number(value)}));
      return `<p class="visual-caption">复验概率按固定 0–1 刻度比较</p>${masked.length?`<p class="visual-caption">有 key padding mask</p>${barsHTML(masked,'label','value',1)}`:''}${unmasked.length?`<p class="visual-caption">无 key padding mask</p>${barsHTML(unmasked,'label','value',1)}`:''}<p class="visual-caption">查询位置 ${position} · 头 ${head}</p>${transformerAttentionHTML(trace,position,head)}`;
    }
    if(modelId==='embedding'){
      const position=Math.min(Number(state.position||0),Math.max(0,(trace.tokens?.length||1)-1));
      return `<p class="visual-caption">位置 ${position}「${esc(trace.tokens?.[position])}」· 位置编号 ${esc(trace.positions?.[position])}</p>${[['词向量',trace.token_vectors?.[position]],['位置向量',trace.position_vectors?.[position]],['相加结果',trace.combined?.[position]]].map(([name,row])=>`<div class="vector-row"><b>${name}</b>${(row||[]).slice(0,8).map(value=>`<span>${Number(value).toFixed(3)}</span>`).join('')}</div>`).join('')}`;
    }
    if(modelId==='word2vec'){
      const neighbors=Object.entries(trace.nearest_neighbors||{}).map(([name,words])=>`${name}: ${words.slice(0,3).map(item=>`${item.word} (${Number(item.similarity??item.score??0).toFixed(3)})`).join('、')}`).join('；');
      return `<p class="visual-caption">CBOW ${esc(trace.training_sample_count?.cbow)} / Skip-gram ${esc(trace.training_sample_count?.skipgram)} 个样本；复验 A / B 与两种目标共用从 0 开始的纵轴。</p>${Object.entries(trace.loss_history||{}).map(([name,values])=>lossHTML(values,name,lossAxis)).join('')}<p class="visual-caption">损失是每轮样本平均负对数似然；目标与上下文数据不同，低损失本身不能说明语义向量更好。</p><p class="visual-caption">近邻：${esc(neighbors)}</p>`;
    }
    if(modelId==='bert')return `<p class="visual-caption">[MASK] 索引 ${esc(trace.mask_index)} · 第 ${esc(trace.selected_layer)} 层 / 头 ${esc(trace.selected_head)}</p>${barsHTML((trace.masked_predictions||[]).slice(0,5).map(item=>({label:item.token,value:Number(item.probability)})),'label','value')}<p class="visual-caption">[MASK] 查询行注意力</p>${barsHTML((trace.tokens||[]).map((token,index)=>({label:token,value:Number(trace.attention?.[trace.mask_index]?.[index]||0)})),'label','value')}`;
    if(modelId==='grammar')return grammarProcessHTML(trace,5);
    const probabilities=trace.masked?.probabilities||trace.output?.probabilities||trace.probabilities||[],labels=trace.labels||trace.output?.labels||[];
    let html=barsHTML(probabilities.map((value,index)=>({label:labels[index]||`类别 ${index}`,value:Number(value)})),'label','value');
    if(['lstm','gru'].includes(modelId)){
      const position=Math.min(Number(state.position||0),Math.max(0,(trace.steps?.length||1)-1)),step=trace.steps?.[position],key=modelId==='lstm'?'cell':'hidden';
      html+=`<p class="visual-caption">时间步 ${position}「${esc(step?.token||trace.tokens?.[position])}」· ${modelId==='lstm'?'细胞':'隐藏'}状态前 6 维 [${(step?.[key]||[]).slice(0,6).map(value=>Number(value).toFixed(3)).join(', ')}]。概率来自句末分类。</p>`;
    }
    return html;
  }
  function canEnter(step){
    if(step==='prepare')return true;
    if(step==='question')return state.environment?.ok && state.preparedSignature===signature();
    if(step==='run')return state.environment?.ok && state.preparedSignature===signature()&&Boolean($('prediction').value.trim());
    if(step==='evidence')return Boolean(state.traces);
    if(step==='reflect')return Boolean(state.traces&&state.evidenceSaved&&state.evidenceSignature===evidenceKey());
    if(step==='transfer')return Boolean(state.traces&&state.evidenceSaved&&state.evidenceSignature===evidenceKey()&&state.reflectionSignature===evidenceKey()&&$('reflection').value.trim()&&$('limitation').value.trim());
    if(step==='archive')return Boolean(state.traces&&state.evidenceSaved&&state.evidenceSignature===evidenceKey()&&state.reflectionSignature===evidenceKey()&&$('reflection').value.trim()&&$('limitation').value.trim()&&state.transfer&&state.transferSignature&&state.transferReflectionSignature===state.transferSignature&&$('transfer-reflection').value.trim());
    return false;
  }
  function goTo(step, fromPath = false){
    if(!canEnter(step)){
      const messages={question:'请先确认环境与 A / B 条件，再进入预测。',run:state.preparedSignature!==signature()?'实验条件尚未确认，请返回环境与条件步骤。':'请先写下运行前预测。',evidence:'请先完成 A / B 真实运行。',reflect:'请先保存一条可复核的证据。',transfer:'请先完成证据、解释和边界记录。',archive:!state.traces?'先到第 3 步完成 A / B 运行。':!state.evidenceSaved||state.evidenceSignature!==evidenceKey()?'先到第 4 步引用一条真实证据。':state.reflectionSignature!==evidenceKey()||!$('reflection').value.trim()||!$('limitation').value.trim()?'先到第 5 步写下解释和结论边界。':!state.transfer?'先到第 6 步换例复验。':'请在第 6 步填写复验解释，点击“复验已解释，整理报告”。'};
      const message = messages[step] || '请先完成前一步。';
      if (fromPath) {
        notice('');
        const help = $('work-step-help');
        help.hidden = false;
        help.textContent = message;
      } else {
        notice(message);
      }
      return;
    }
    setStep(step);
  }
  const steps = ['prepare','question','run','evidence','reflect','transfer','archive'];
  function restoreStep() {
    const requested = location.hash.replace(/^#\/?/, '');
    if (!requested || requested === state.step) return;
    if (steps.includes(requested) && canEnter(requested)) {
      setStep(requested);
      return;
    }
    // A full load restores inputs and predictions. A trace only survives a history return.
    const fallback = [...steps.slice(0, Math.max(0, steps.indexOf(requested)))].reverse().find(canEnter) || 'prepare';
    history.replaceState(history.state, '', location.pathname + location.search + '#/' + fallback);
    setStep(fallback);
    if (steps.includes(requested)) goTo(requested);
  }
  function setStep(step, updateURL = true){
    state.step=step;notice('');$('work-step-help').hidden=true;
    if (updateURL && location.hash !== '#/' + step) location.hash = '#/' + step;
    const toggle = $('work-step-toggle');
    if (toggle.offsetWidth && $('work-step-list').contains(document.activeElement)) toggle.focus({preventScroll: true});
    toggle.setAttribute('aria-expanded', 'false');
    $('work-step-count').textContent = `第 ${steps.indexOf(step) + 1} / ${steps.length} 步`;
    document.querySelectorAll('.work-step').forEach(button => {
      const current = button.dataset.panel === step;
      button.classList.toggle('active', current);
      if (current) {
        button.setAttribute('aria-current', 'step');
        $('work-step-name').textContent = button.querySelector('strong').textContent;
      } else {
        button.removeAttribute('aria-current');
      }
    });
    document.querySelectorAll('.work-panel').forEach(panel=>{const active=panel.dataset.panelView===step;panel.hidden=!active;panel.classList.toggle('active',active);});
    if(step==='run'){
      const a=payloadFor('a'),b=payloadFor('b');$('run-input-summary').textContent=a.text?`${a.text}  /  ${b.text}`:'固定教学语料';$('run-settings-summary').textContent=`A：${settingsSummary('a')}；B：${settingsSummary('b')}`;$('run-api-summary').textContent=config.api;$('run-model').textContent='运行 A / B，获取真实 trace ↗';
    }
    if(step==='evidence'&&state.traces){$('evidence-prompt').textContent=lessonNotes[modelId]?.prompt||'';syncWorkbenchAgentControls();}
    if(step==='reflect'&&state.traces){$('knowledge-note').textContent=lessonNotes[modelId]?.formula||'';}
    if(step==='transfer'&&state.traces){$('transfer-lead').textContent=`${lessonNotes[modelId]?.formula||''} 保留主实验条件，只换一个例子进行复验。`;renderTransferForm();}
    if(step==='archive'&&state.transfer)renderArchive();
    if (updateURL) window.scrollTo({top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
  }
  function actualEvidencePosition(trace){
    if(modelId==='transformer'){
      const comparison=trace===state.transfer?.a?state.transfer.b:trace===state.transfer?.b?state.transfer.a:trace===state.traces?.a?state.traces.b:trace===state.traces?.b?state.traces.a:null;
      const positions=comparison?transformerCommonPositions(trace,comparison):transformerValidPositions(trace),requested=Number(state.position||0);
      return positions.includes(requested)?requested:(positions.filter(index=>index<=requested).at(-1)??positions[0]??0);
    }
    const length=modelId==='word2vec' ? (trace?.aligned_samples?.length || 1) : (modelId==='embedding' ? (trace?.tokens?.length || 1) : (trace?.steps?.length || trace?.tokens?.length || 1));
    return Math.min(Number(state.position || 0), Math.max(0, length - 1));
  }
  const workbenchAgentLessons = {bpe:'merges', embedding:'position', word2vec:'comparison', bert:'attention', grammar:'comparison', lstm:'memory', gru:'gates'};
  function compactAgentTrace(trace, index){
    if(!trace || typeof trace !== 'object') return {};
    const base={headline:traceHeadline(trace), scope:trace.scope || null, position:index};
    if(modelId==='transformer'){
      const head=Number(state.traces?.payloadA?.head || 0);
      return {...base,query_token:trace.tokens?.[index],selected_head:head,valid:trace.valid,labels:trace.labels,masked_probabilities:trace.masked?.probabilities,unmasked_probabilities:trace.unmasked?.probabilities,masked_query_attention:trace.masked?.attention?.weights?.[head]?.[index],unmasked_query_attention:trace.unmasked?.attention?.weights?.[head]?.[index]};
    }
    if(modelId==='bpe') return {...base, tokens:trace.tokens, merges:trace.merges, initial_sequence_length:trace.initial_sequence_length, final_sequence_length:trace.final_sequence_length, selected_step:trace.steps?.[index] || null};
    if(modelId==='embedding') return {...base, token:trace.tokens?.[index], token_id:trace.ids?.[index], position:trace.positions?.[index], position_mode:trace.position_mode, token_vector:trace.token_vectors?.[index]?.slice(0,6), position_vector:trace.position_vectors?.[index]?.slice(0,6), combined_vector:trace.combined?.[index]?.slice(0,6)};
    if(modelId==='word2vec') return {...base, window:trace.window, epochs:trace.epochs, learning_rate:trace.learning_rate, target_word:trace.target_word, training_sample_count:trace.training_sample_count, selected_sample:trace.aligned_samples?.[index], loss_summary:Object.fromEntries(Object.entries(trace.loss_history || {}).map(([key, values])=>[key,{first:values?.[0],last:values?.at?.(-1)}])), nearest_neighbors:Object.fromEntries(Object.entries(trace.nearest_neighbors || {}).map(([key, values])=>[key,(values || []).slice(0,3)]))};
    if(modelId==='bert') return {...base, tokens:trace.tokens, mask_index:trace.mask_index, selected_layer:trace.selected_layer, selected_head:trace.selected_head, predictions:(trace.masked_predictions || []).slice(0,3), query_attention:(trace.attention?.[trace.mask_index] || []).slice(0,12)};
    if(modelId==='grammar') return {...base, name:trace.name, language:trace.language, accepted:trace.accepted, counts:trace.counts, selected_step:trace.steps?.[index] || null, reason:trace.reason};
    if(['lstm','gru'].includes(modelId)){const step=trace.steps?.[index] || {};return {...base, token:step.token || trace.tokens?.[index], probabilities:trace.probabilities, labels:trace.labels, selected_step:Object.fromEntries(Object.entries(step).filter(([key])=>['token','token_id','previous_hidden','previous_cell','hidden','cell','input_gate','forget_gate','candidate_cell','output_gate','reset_gate','update_gate','candidate_hidden'].includes(key)).map(([key,value])=>[key,Array.isArray(value)?value.slice(0,8):value]))};}
    const probabilities=trace.masked?.probabilities || trace.output?.probabilities || trace.probabilities || [];
    return {...base, tokens:trace.tokens?.slice(0,24), valid_length:trace.input?.valid_length, labels:trace.labels || trace.output?.labels, probabilities, masked_probabilities:trace.masked?.probabilities, unmasked_probabilities:trace.unmasked?.probabilities};
  }
  function agentSettings(payload){
    const allowed={bpe:['merges'],embedding:['position_mode','fixed_position'],word2vec:['window','epochs','learning_rate','target_word'],bert:['layer','head'],grammar:['grammar'],lstm:[],gru:[]}[modelId] || [];
    return Object.fromEntries(allowed.filter(key=>payload[key] !== undefined).map(key=>[key,payload[key]]));
  }
  function workbenchAgentMessage(role, content){
    const thread=$('workbench-agent-thread');if(!thread)return;
    const item=document.createElement('div');item.className=`workbench-agent-message ${role}`;const label=document.createElement('small');label.textContent=role==='user'?'你':'WhyLab 实验导师';const paragraph=document.createElement('p');paragraph.textContent=String(content || '');item.append(label,paragraph);thread.append(item);thread.scrollTop=thread.scrollHeight;
  }
  function setWorkbenchAgentStatus(message, offline=false){const status=$('workbench-agent-status');if(status){status.textContent=message;status.classList.toggle('offline',offline);}}
  function resetWorkbenchAgent(reason){state.agentSession=null;state.agentBusy=false;const thread=$('workbench-agent-thread');if(thread)thread.innerHTML='<div class="workbench-agent-message assistant"><small>WhyLab 实验导师</small><p>'+esc(reason || '运行后，可以围绕当前证据提问。')+'</p></div>';syncWorkbenchAgentControls();}
  function syncWorkbenchAgentControls(){const ready=Boolean(state.traces)&&Boolean(state.agentConfigured)&&!state.agentBusy;const send=$('workbench-agent-send');if(send)send.disabled=!ready;document.querySelectorAll('[data-workbench-agent-prompt]').forEach(button=>{button.disabled=!state.traces||state.agentBusy;});}
  async function loadWorkbenchAgentStatus(){
    try{const response=await fetch('/api/agent/status',{headers:{Accept:'application/json'}}),data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error || `服务返回 ${response.status}`);state.agentConfigured=Boolean(data.configured);const modelLabel=data.model?` · ${data.model}`:'';setWorkbenchAgentStatus(state.agentConfigured?`模型已接入${modelLabel} · 可提问`:'服务端未接入模型 · 可查看本地证据',!state.agentConfigured);}
    catch(error){state.agentConfigured=false;setWorkbenchAgentStatus(`实验导师状态不可用 · ${error.message}`,true);}syncWorkbenchAgentControls();
  }
  async function sendWorkbenchAgent(message){
    const question=String(message || '').trim();if(!question || !state.traces || state.agentBusy || !state.agentConfigured)return;
    const position=actualEvidencePosition(state.traces.a), payloadA=state.traces.payloadA || {}, payloadB=state.traces.payloadB || {};
    const endpoint=modelId==='transformer'?'/api/agent':'/api/evidence/agent';
    const payload=modelId==='transformer'
      ? {message:question,text:payloadA.text || '',query_index:position,head_index:Number(payloadA.head || 0),lesson:'padding',session_id:state.agentSession}
      : {model:modelId,lesson:workbenchAgentLessons[modelId],text:payloadA.text || payloadA.target_word || '教学样例',query_index:position,settings:agentSettings(payloadA),evidence:{main:compactAgentTrace(state.traces.a,position),comparison:compactAgentTrace(state.traces.b,position),prediction:state.traces.prediction || ''},message:question,session_id:state.agentSession};
    state.agentBusy=true;workbenchAgentMessage('user',question);$('workbench-agent-question').value='';syncWorkbenchAgentControls();setWorkbenchAgentStatus('正在核对服务端证据…');
    try{const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error || `实验导师服务返回 ${response.status}`);state.agentSession=data.session_id || state.agentSession;workbenchAgentMessage('assistant',data.reply || '实验导师未返回文本回复。');setWorkbenchAgentStatus('模型已接入 · 可继续追问');document.dispatchEvent(new CustomEvent('nlp-agent-used'));}
    catch(error){workbenchAgentMessage('assistant',error.message || '本次未取得模型回复。');setWorkbenchAgentStatus('本次请求失败 · 可重试',true);}
    finally{state.agentBusy=false;syncWorkbenchAgentControls();}
  }
  function buildReport(){
    return {schema_version:1,model:modelId,model_name:model.name,question:config.title,environment:state.environment,resource:resourceNotes[modelId],prediction:state.traces?.prediction||$('prediction').value.trim(),conditions:state.traces?{a:state.traces.payloadA,b:state.traces.payloadB}:null,evidence_position:state.traces?actualEvidencePosition(state.traces.a):0,evidence:$('evidence-note').value.trim(),reflection:$('reflection').value.trim(),limitation:$('limitation').value.trim(),main_run_at:state.traces?.created_at||null,transfer:state.transfer?{prediction:state.transfer.prediction,conditions:{a:state.transfer.payloadA,b:state.transfer.payloadB},evidence_position:actualEvidencePosition(state.transfer.a),reflection:$('transfer-reflection').value.trim(),scope:{task:config.task,a:state.transfer.a.scope||null,b:state.transfer.b.scope||null},run_at:state.transfer.created_at,trace:{a:state.transfer.a,b:state.transfer.b}}:null,scope:{task:config.task,a:state.traces?.a.scope||null,b:state.traces?.b.scope||null},created_at:new Date().toISOString(),trace:state.traces?{a:state.traces.a,b:state.traces.b}:null};
  }
  function renderArchive(){const report=buildReport();$('archive-summary').innerHTML=`<div><span>主实验</span><strong>${esc(model.name)}</strong><small>A / B trace 已保存，证据：${esc($('evidence-note').value.trim().slice(0,80)||'已运行')}</small></div><div><span>复验</span><strong>${state.transfer?'已完成':'尚未完成'}</strong><small>${state.transfer?esc($('transfer-reflection').value.trim().slice(0,100)):'先返回复验步骤运行新例子。'}</small></div>`;$('report-preview').textContent=JSON.stringify(report,null,2);}
  function renderPage(){
    document.title=`${model.name} · 实验工作台 · NLP WhyLab`;$('model-kind').textContent=config.kind;$('model-title').textContent=config.title;$('model-description').textContent=config.question;$('question-title').textContent=config.title;$('question-lead').textContent=config.question;$('fixed-condition').textContent=config.fixed;$('variable-condition').textContent=config.variable;$('evidence-condition').textContent=config.evidence;$('prediction-hint').textContent=config.task;$('knowledge-note').textContent=lessonNotes[modelId]?.formula||'';$('evidence-prompt').textContent=lessonNotes[modelId]?.prompt||'';$('resource-title').textContent=config.kind;$('resource-detail').textContent=resourceNotes[modelId]||'';$('old-page-link').innerHTML=`原理讲解 / 自由探索<a href="${esc(config.oldPage)}">${esc(config.oldLabel)} ↗</a>`;$('completion-old-link').href=config.oldPage;$('completion-old-link').textContent=`${config.oldLabel} ↗`;initPicker();renderInputs();readDraft();
    setStep('prepare', false);
    checkEnvironment().then(restoreStep);
    window.addEventListener('hashchange', restoreStep);
  }
  function bindStepNavigation() {
    const toggle = $('work-step-toggle');
    const list = $('work-step-list');
    toggle.addEventListener('click', () => {
      toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') === 'false'));
      $('work-step-help').hidden = true;
    });
    for (const button of list.querySelectorAll('.work-step')) {
      button.addEventListener('click', () => goTo(button.dataset.panel, true));
    }
    toggle.closest('aside').addEventListener('keydown', event => {
      if (event.key === 'Escape' && toggle.offsetWidth && toggle.getAttribute('aria-expanded') === 'true') {
        toggle.setAttribute('aria-expanded', 'false');
        $('work-step-help').hidden = true;
        toggle.focus();
      }
    });
  }
  function bindDraftEvents(){
    $('setup-form').addEventListener('input',()=>{writeDraft();invalidateMain();});$('setup-form').addEventListener('change',()=>{writeDraft();invalidateMain();});
    $('prediction').addEventListener('input',()=>{writeDraft();if(state.traces)invalidateMain();});$('evidence-note').addEventListener('input',()=>{writeDraft();state.evidenceSaved=false;state.evidenceSignature=null;invalidateTransfer();});
    $('reflection').addEventListener('input',()=>{writeDraft();state.reflectionSignature=null;invalidateTransfer();});$('limitation').addEventListener('input',()=>{writeDraft();state.reflectionSignature=null;invalidateTransfer();});
    $('transfer-form').addEventListener('input',()=>{writeDraft();invalidateTransfer();});$('transfer-form').addEventListener('change',()=>{writeDraft();invalidateTransfer();});$('transfer-prediction').addEventListener('input',()=>{writeDraft();invalidateTransfer();});$('transfer-reflection').addEventListener('input',()=>{writeDraft();state.transferReflectionSignature=null;$('completion-card').hidden=true;$('report-status').textContent='';if(state.step==='archive')renderArchive();});
  }
  function saveReport(){
    if(!state.traces||!state.evidenceSaved){$('report-status').textContent='请先完成主实验并保存证据。';return;}
    if(!$('reflection').value.trim()||!$('limitation').value.trim()){$('report-status').textContent='请补充解释和结论边界。';return;}
    if(!state.transfer||!$('transfer-reflection').value.trim()){$('report-status').textContent='请完成换例复验并写下修正后的解释。';return;}
    const report=buildReport();writeDraft();
    const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=`${modelId}-experiment-report.json`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('report-status').textContent='实验报告已下载；其中包含主实验和换例复验的真实 trace。';$('completion-card').hidden=false;renderArchive();
  }
  if (config.redirect) {
    params.delete('model');
    const query = params.toString();
    location.replace(config.redirect + (query ? '?' + query : '') + location.hash);
    return;
  }
  window.NLPLearning.ready.then(() => { renderPage();bindDraftEvents();bindStepNavigation();document.querySelectorAll('[data-next]').forEach(button=>button.addEventListener('click',()=>{const next=button.dataset.next;if(next==='question'){const validation=validate(payloadFor('a'),payloadFor('b'));if(validation){notice(validation);return;}if(!state.environment?.ok){notice('请先确认服务与登录会话可用，再开始本次实验。');return;}state.preparedSignature=signature();writeDraft();}if(next==='reflect'){if(!state.traces){notice('请先运行主实验。');return;}if(!$('evidence-note').value.trim()){notice('请先写下一条可复核的证据。');$('evidence-note').focus();return;}state.evidenceSaved=true;state.evidenceSignature=evidenceKey();}if(next==='transfer'&&!$('reflection').value.trim()){$('reflection').focus();notice('请先写下解释。');return;}if(next==='transfer'&&!$('limitation').value.trim()){$('limitation').focus();notice('请补充这次实验的边界。');return;}if(next==='transfer'){state.reflectionSignature=evidenceKey();}if(next==='archive'&&(!state.transfer||!$('transfer-reflection').value.trim())){notice('请先完成并解释换例复验。');return;}if(next==='archive'){state.transferReflectionSignature=state.transferSignature;}goTo(next);}));document.querySelectorAll('[data-prev]').forEach(button=>button.addEventListener('click',()=>setStep(button.dataset.panel || button.dataset.prev)));$('run-model').addEventListener('click',run);$('run-transfer').addEventListener('click',runTransfer);$('save-report').addEventListener('click',saveReport);$('check-environment').addEventListener('click',checkEnvironment);
  $('workbench-agent-form')?.addEventListener('submit',event=>{event.preventDefault();sendWorkbenchAgent($('workbench-agent-question').value);});
  document.querySelectorAll('[data-workbench-agent-prompt]').forEach(button=>button.addEventListener('click',()=>{if(button.disabled)return;$('workbench-agent-question').value=button.dataset.workbenchAgentPrompt || '';$('workbench-agent-question').focus();}));
  loadWorkbenchAgentStatus();syncWorkbenchAgentControls(); });
})();
