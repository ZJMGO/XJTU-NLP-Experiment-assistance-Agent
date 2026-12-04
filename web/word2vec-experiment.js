(() => {
  const fetch = (...args) => window.NLPLearning.fetch(...args);
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const cards = ['guide','preview','inlab','acceptance','report'];
  const names = ['运行前预测','运行 ±1 基线','核对训练目标','运行 ±2 对照','引用样本证据','解释与边界','预测 ±3','运行 ±3','写实验记录','已完成'];
  const goals = [
    '在运行前预测窗口变大后，固定中心位置和全语料样本数可能怎样变化。',
    '固定词级语料、4 轮训练与学习率 0.1，运行窗口 ±1。',
    '在同一位置区分 CBOW 的一个目标与 Skip-gram 的多个目标。',
    '只改变窗口半径为 ±2，运行第二次训练。',
    '引用这个中心位置新增的上下文词，以及全语料样本数。',
    '分开解释样本单位、窗口变化和本实验不能证明的结论。',
    '在运行前预测窗口 ±3 下是否还会加入新上下文。',
    '固定其他条件，运行窗口 ±3 做迁移复验。',
    '引用 ±3 新增的一个上下文词，写出完整实验记录。',
    '回看并导出自己的实验记录。'
  ];
  const support = [
    ['保留可被数据修正的原判断。','写窗口变大时上下文与样本数的预期。','看固定中心位置和全语料两种尺度。','保存预测后才能运行。'],
    ['取得一份可追溯的基线。','运行固定的 ±1 训练。','看中心词、有效上下文与样本总数。','基线记录保存后继续。'],
    ['同一位置可产生不同数量的训练目标。','核对中心词和有效上下文数。','CBOW 一个中心位置一条；Skip-gram 每个上下文词一条。','两项数值经程序核对后继续。'],
    ['受控对照只改变一个因素。','运行 ±2 训练。','检查语料、轮数、词表是否仍相同。','第二次记录保存后继续。'],
    ['把局部样本与全局计数连起来。','选新增上下文词并填写两种样本总数。','比较同一位置在 ±1 与 ±2 下的词列表。','位置与全局计数均核对后继续。'],
    ['避免从样本数直接推断模型优劣。','解释位置变化、样本单位和结论边界。','引用同一中心词以及全语料计数。','写自己的解释后再做迁移。'],
    ['换一个窗口仍先预测。','预测 ±3 是否纳入新词，以及样本数方向。','句边界和低频过滤可能限制增量。','先保存预测再运行。'],
    ['用第三档窗口检查前面的解释。','运行 ±3。','继续盯住同一中心位置与样本总数。','训练完成后写报告。'],
    ['具体位置比笼统结论更可复核。','引用 ±3 新增词，写下观察与局限。','对照三次运行的中心词、上下文和总数。','证据与文字都保存后完成。'],
    ['把预测与修正后的判断带走。','查看验收页并下载记录。','报告保留程序数值与个人解释。','本节完成。']
  ];
  const hints = [
    ['先说“可能增加”还是“一定增加”。','句首句尾有多少邻居？','区分一个中心位置与全语料样本总数。'],
    ['训练条件由本节固定。','等待返回样本数与中心位置。','基线窗口为 ±1。'],
    ['先找高亮的中心词。','数数保留在训练词表中的上下文词。','同一位置 CBOW 为一条，Skip-gram 的目标数等于有效上下文数。'],
    ['不要同时改轮数或学习率。','当前唯一变量是窗口半径。','比较两次训练的词表大小是否相同。'],
    ['对照同一中心词的两行上下文。','新增词可以来自左侧或右侧。','全语料 CBOW 与 Skip-gram 样本数须分别读取。'],
    ['先引用局部上下文数，再引用全局计数。','一个中心位置的 CBOW 与 Skip-gram 样本单位不同。','两种目标的训练损失不能直接比较优劣。'],
    ['回到固定中心词所在句子。','±3 在 ±2 之外还可能覆盖哪些词？','预测不必猜精确数字，但要说明准备核对的量。'],
    ['第三次仍用相同语料与训练设置。','检查新加入的上下文词。','注意低频词过滤后，窗口增加未必处处增加有效词。'],
    ['选一条 ±3 相比 ±2 新增的词。','同时引用三档窗口的样本数。','结论限于本语料、本分词和本训练设置。']
  ];
  let state = null, busy = false;
  const sample = run => run?.aligned_samples?.find(item => item.sentence_index === state.preview.sentence_index && item.center_index === state.preview.center_index);
  function sentencePreview(){
    const p=state.preview,start=Math.max(0,p.center_index-5),end=Math.min(p.sentence.length,p.center_index+6);
    return `<div class="w2v-course-sentence">${p.sentence.slice(start,end).map((word,index)=>`<span class="${start+index===p.center_index?'center':''}">${esc(word)}</span>`).join('')}</div><p class="bpe-course-muted">训练语料中的第 ${p.sentence_index+1} 句 · 中心位置 ${p.center_index}；橙色为固定中心词。低频词不会进入训练词表。</p>`;
  }
  function sampleCard(title,run){
    const item=sample(run),contexts=item.context;
    return `<article class="bpe-course-result"><small>${esc(title)} · 窗口 ±${run.window}</small><strong>中心词 ${esc(item.center)}</strong><span>词表 ID ${run.vocabulary.indexOf(item.center)} → ${run.vector_size} 维向量 · 有效上下文 ${contexts.length} 个</span><div class="bpe-course-tokens">${contexts.map(word=>`<span class="bpe-course-token">${esc(word)}</span>`).join('')}</div><div class="w2v-course-sample"><article><b>CBOW</b><small>${contexts.length} 个上下文 → 预测 ${esc(item.center)}</small></article><article><b>Skip-gram</b><small>${esc(item.center)} → 分别预测 ${contexts.length} 个上下文词</small></article></div></article>`;
  }
  function runCounts(run){const counts=run.training_sample_count,loss=run.loss_history;return `<div class="w2v-course-counts"><div><small>语料句数</small><strong>${run.sentence_count}</strong></div><div><small>CBOW 样本</small><strong>${counts.cbow}</strong></div><div><small>Skip-gram 样本</small><strong>${counts.skipgram}</strong></div></div><p class="bpe-course-muted">词表 ${run.vocabulary_size} 项 · 两种目标各训练 ${run.epochs} 轮。</p><details class="bpe-course-steps"><summary>查看本次训练损失记录</summary><p>CBOW：首轮 ${loss.cbow[0]} → 第 ${run.epochs} 轮 ${loss.cbow.at(-1)}<br>Skip-gram：首轮 ${loss.skipgram[0]} → 第 ${run.epochs} 轮 ${loss.skipgram.at(-1)}</p><p>请只在同一种目标内部阅读其训练变化；两种目标的损失值不能直接横向排名。</p></details>`}
  function options(words){return `<option value="">选择一个词</option>${[...new Set(words)].map(word=>`<option value="${esc(word)}">${esc(word)}</option>`).join('')}`}
  function showCard(){const name=location.hash.replace(/^#\/?/,'');const active=cards.includes(name)?name:'guide';document.querySelectorAll('[data-card]').forEach(button=>{button.classList.toggle('active',button.dataset.card===active);button.setAttribute('aria-current',button.dataset.card===active?'page':'false')});document.querySelectorAll('[data-panel]').forEach(panel=>{panel.hidden=panel.dataset.panel!==active});window.scrollTo({top:0,behavior:'auto'})}
  function task(){const s=state.stage,b=state.baseline,c=state.comparison,t=state.transfer;
    if(s===0)return `${sentencePreview()}<label>我预测窗口扩大后会怎样<textarea id="w2v-course-prediction" rows="5" placeholder="例如：同一中心词可能纳入更多有效上下文；我会核对三档窗口的词列表和两种目标的总样本数。"></textarea></label><button class="experiment-primary" data-action="predict">保存预测，进入基线 →</button><button type="button" class="experiment-secondary" data-uncertain-target="w2v-course-prediction">我还不确定</button>`;
    if(s===1)return `${sentencePreview()}<div class="bpe-course-run"><b>第一次训练</b><p>窗口 ±1 · 4 轮 · 学习率 0.1；语料和词表固定。</p></div><button class="experiment-primary" data-action="baseline">运行 ±1 基线 →</button>`;
    if(s===2)return `${sampleCard('基线样本',b)}${runCounts(b)}<div class="bpe-course-fields"><label>这个位置的中心词<input id="w2v-course-center" placeholder="请输入橙色中心词"></label><label>中心词的词表 ID<input id="w2v-course-center-id" type="number" min="0" placeholder="填整数"></label><label>有效上下文词数<input id="w2v-course-context-count" type="number" min="0" placeholder="填整数"></label></div><p class="bpe-course-muted">ID 只是查向量表的编号。想一想：这个位置的 CBOW 样本有几条？Skip-gram 要为几个上下文词各建一条目标？</p><button class="experiment-primary" data-action="baseline_evidence">核对训练目标 →</button>`;
    if(s===3)return `${sampleCard('基线样本',b)}<div class="bpe-course-run"><b>第二次训练只改一项</b><p>窗口半径由 ±1 改为 ±2；同一语料、词表、轮数和学习率。</p></div><button class="experiment-primary" data-action="compare">运行 ±2 对照 →</button>`;
    if(s===4)return `<div class="bpe-course-pair-results">${sampleCard('基线',b)}${sampleCard('对照',c)}</div><h3>从同一位置取证</h3><p class="bpe-course-muted">下面两组总数都来自 ±2 的整份语料；局部词元和全局总数是不同尺度的证据。</p>${runCounts(c)}<div class="bpe-course-fields"><label>相比 ±1 新增的一个有效上下文词<select id="w2v-course-added">${options(sample(c).context)}</select></label><label>±2 全语料 CBOW 样本数<input id="w2v-course-cbow-count" type="number" min="0"></label><label>±2 全语料 Skip-gram 样本数<input id="w2v-course-skipgram-count" type="number" min="0"></label></div><button class="experiment-primary" data-action="compare_evidence">核对局部与全局证据 →</button>`;
    if(s===5)return `<div class="bpe-course-pair-results">${sampleCard('窗口 ±1',b)}${sampleCard('窗口 ±2',c)}</div>${runCounts(b)}${runCounts(c)}<p class="bpe-course-muted">你选出的新增词：${esc(state.comparison_evidence.added_word)}。请把“发生了什么、为什么样本数不同、不能推出什么”分开写。</p><div class="bpe-course-fields stacked"><label>同一中心位置有什么变化？<textarea id="w2v-course-change" rows="3"></textarea></label><label>CBOW 与 Skip-gram 的样本单位分别是什么？<textarea id="w2v-course-unit" rows="3"></textarea></label><label>这次不能证明哪种模型更好？为什么？<textarea id="w2v-course-limit" rows="3"></textarea></label></div><button class="experiment-primary" data-action="explain">保存解释，准备复验 →</button>`;
    if(s===6)return `${sentencePreview()}<p>现在再扩大到 ±3。先预测同一中心位置会不会多出有效上下文；全语料两种样本数会怎样变化？</p><label>迁移预测<textarea id="w2v-course-transfer-prediction" rows="4"></textarea></label><button class="experiment-primary" data-action="transfer_predict">保存预测 →</button><button type="button" class="experiment-secondary" data-uncertain-target="w2v-course-transfer-prediction">我还不确定</button>`;
    if(s===7)return `<div class="bpe-course-run"><b>第三次训练</b><p>窗口 ±3，其他条件仍然固定。运行后仍观察同一中心位置。</p></div><button class="experiment-primary" data-action="transfer_run">运行 ±3 复验 →</button>`;
    if(s===8)return `<div class="bpe-course-pair-results">${sampleCard('窗口 ±2',c)}${sampleCard('窗口 ±3',t)}</div>${runCounts(t)}<div class="bpe-course-fields stacked"><label>相比 ±2 新增的一个有效上下文词<select id="w2v-course-transfer-word">${options(sample(t).context)}</select></label><label>实验记录（至少 40 字）<textarea id="w2v-course-reflection" rows="6" placeholder="先前我预计……；在同一中心位置，窗口从 ±1 到 ±2 到 ±3 时……；全语料 CBOW 与 Skip-gram 样本数分别……；这支持……，但不能证明……。"></textarea></label></div><div class="experiment-callout"><b>下一次实验由你设计</b><p>这次只检验了窗口与训练样本。若想进一步判断词向量的语义质量，下一步要怎样得到独立证据？先提出可检验的问题，再设计只改变一个条件的方案。</p></div><div class="bpe-course-fields stacked"><label>要检验的研究问题<textarea id="w2v-next-question" rows="2" placeholder="例如：窗口变化是否影响保留词上的语义近邻？"></textarea></label><label>下一次只改变什么<textarea id="w2v-next-change" rows="2" placeholder="写清一个可操作的变量和两档取值。"></textarea></label><label>哪些条件必须保持一致<textarea id="w2v-next-controls" rows="2" placeholder="考虑语料、词表、训练目标、轮数、种子等。"></textarea></label><label>用什么独立观察量或评价量判断<textarea id="w2v-next-measure" rows="2" placeholder="不要只写本节的训练样本数；说明新的评估证据从哪里来。"></textarea></label></div><button class="experiment-primary" data-action="finish">保存记录与下一次实验计划 →</button>`;
    return `<div class="experiment-callout">本节已完成。到“核对与反思”回看三次运行，再到“实验报告”下载记录。</div><button class="experiment-primary" data-open-card="report">查看实验报告 →</button>`;
  }
  function coachPanel(){if(state.stage>=9)return '';const errors=(state.recent_errors||[]).filter(item=>item.stage===state.stage),previous=(state.coach_history||[]).filter(item=>item.stage===state.stage).at(-1);return `<section class="guide-coach-panel"><h3>WhyLab 实验导师 · 依据本次运行追问</h3><p>说说你卡在哪一步，或先填写上面的解释草稿。实验导师结合当前步骤、真实样本数和最近的核对错误给一条可执行的线索。</p><p id="w2v-coach-context">${errors.length?`最近的程序提示：${esc(errors.at(-1).message)}`:'尚无核对错误；你也可以主动提出问题。'}</p>${previous?`<p class="guide-coach-previous">上次追问：${esc(previous.feedback)}</p>`:''}<label>我的问题或对追问的回答<textarea id="w2v-coach-question" rows="3" maxlength="500" placeholder="例如：为什么这个位置只多一个词，但总样本数变化更多？"></textarea></label><button type="button" class="experiment-secondary" data-coach="word2vec">请实验导师结合本次实验追问</button><p id="w2v-coach-reply" class="guide-coach-reply" role="status" aria-live="polite" hidden></p><small>实验导师提示思路；数值由程序核对，文字结论由学生自己写。</small></section>`}
  function planSummary(){const p=state.next_test;if(!p)return '';return `\n<b>下一次研究问题：</b>${esc(p.question)}\n<b>唯一改动：</b>${esc(p.change)}\n<b>固定条件：</b>${esc(p.controls)}\n<b>观察或评价量：</b>${esc(p.measure)}`}
  function render(){if(!state)return;const s=state.stage,b=state.baseline,c=state.comparison,t=state.transfer;
    $('w2v-course-progress').textContent=s===9?'已完成 · 可回看报告':s===0?'尚未开始 · 先写预测':`进行中 · 第 ${s+1} / 9 步`;
    $('w2v-course-stage').textContent=`第 ${Math.min(s+1,9)} / 9 步 · ${names[s]}`;
    $('w2v-course-progress-bar').style.width=`${s*100/9}%`;
    $('w2v-course-goal').textContent=goals[s];const [why,now,look,done]=support[s];
    $('w2v-course-support').innerHTML=`<b>这一步怎么做</b><dl><div><dt>为什么</dt><dd>${why}</dd></div><div><dt>现在做</dt><dd>${now}</dd></div><div><dt>看哪里</dt><dd>${look}</dd></div><div><dt>何时继续</dt><dd>${done}</dd></div></dl>`;
    $('w2v-course-content').innerHTML=task()+coachPanel();window.NLPLearning.bindDrafts('word2vec',$('w2v-course-content'),state.stage);$('w2v-course-position').textContent=`第 ${state.preview.sentence_index+1} 句 · ${state.preview.center}（词位置 ${state.preview.center_index}）`;
    $('w2v-course-rail-evidence').innerHTML=[b,c,t].map(run=>run?`<p>±${run.window}：CBOW ${run.training_sample_count.cbow} / Skip-gram ${run.training_sample_count.skipgram}</p>`:'').join('')||'运行后显示真实样本数。';
    const flow=[['预测',state.prediction?'已保存判断':'待记录'],['基线',b?`±1 · ${b.training_sample_count.cbow}/${b.training_sample_count.skipgram}`:'待运行'],['对照',c?`±2 · ${c.training_sample_count.cbow}/${c.training_sample_count.skipgram}`:'待运行'],['复验',t?`±3 · ${t.training_sample_count.cbow}/${t.training_sample_count.skipgram}`:'待运行']];const current=s<2?0:s<4?1:s<7?2:3;
    $('w2v-course-flow').innerHTML=flow.map(([label,value],index)=>`<div class="experiment-flow-node ${s===9||index<current?'is-done':index===current?'is-current':''}"><small>0${index+1} · ${label}</small><strong>${esc(value)}</strong></div>`).join('');
    const checks=[['运行前预测',1],['核对 ±1 的中心词与上下文',3],['引用 ±2 新增词及样本总数',5],['解释目标单位和结论边界',6],['先预测再运行 ±3',8],['引用迁移证据并记录',9]];
    $('w2v-course-review').innerHTML=`<div class="bpe-course-checklist">${checks.map(([label,stage])=>`<div class="${s>=stage?'done':''}"><b>${s>=stage?'✓':'○'}</b>${label}</div>`).join('')}</div>${[b,c,t].filter(Boolean).map(run=>`<h3>窗口 ±${run.window}</h3>${sampleCard('同一中心位置',run)}${runCounts(run)}`).join('')}<p class="bpe-course-muted">同一语料、词表、轮数、学习率下的计数差异可以归因于窗口变化；它不能直接证明词向量语义质量或两种训练目标的优劣。</p>`;
    $('w2v-course-report').innerHTML=s<9?`<div class="experiment-callout">当前到第 ${s+1} 步；完成后生成报告。已运行的数据可以先到“核对与反思”回看。</div>`:`<div class="bpe-course-report"><b>研究问题：</b>窗口变大，训练样本怎样变化？\n<b>原预测：</b>${esc(state.prediction)}\n<b>固定条件：</b>相同语料、词表、4 轮、学习率 0.1；唯一变量为窗口 ±1 / ±2 / ±3。\n<b>中心词：</b>${esc(state.preview.center)}；位置 ${state.preview.center_index}。\n<b>三个窗口的有效上下文：</b>±1 ${esc(sample(b).context.join('、'))}；±2 ${esc(sample(c).context.join('、'))}；±3 ${esc(sample(t).context.join('、'))}。\n<b>全语料 CBOW / Skip-gram 样本数：</b>±1 ${b.training_sample_count.cbow} / ${b.training_sample_count.skipgram}；±2 ${c.training_sample_count.cbow} / ${c.training_sample_count.skipgram}；±3 ${t.training_sample_count.cbow} / ${t.training_sample_count.skipgram}。\n<b>±2 新增词：</b>${esc(state.comparison_evidence.added_word)}。\n<b>我的解释：</b>${esc(state.explanation.sample_change)} ${esc(state.explanation.training_unit)}\n<b>结论边界：</b>${esc(state.explanation.limit)}\n<b>迁移预测：</b>${esc(state.transfer_prediction)}\n<b>±3 新增词：</b>${esc(state.transfer_evidence.added_word)}。\n<b>我的记录：</b>${esc(state.reflection)}${planSummary()}</div><button class="experiment-secondary" id="w2v-course-download">下载完整记录 JSON</button>`;
    renderHints();$('w2v-course-error').hidden=true;
  }
  function setBusy(value){
    busy=value;
    window.NLPLearning.busy($('w2v-course-content'),value);
    document.querySelectorAll('#w2v-course-content [data-action], #w2v-course-reset, #w2v-course-content [data-coach]').forEach(button=>{button.disabled=value});
    $('w2v-course-hint').disabled=value||state?.stage>=9||Number(state?.hints?.[String(state?.stage)]||0)>=(hints[state?.stage]||[]).length;
  }
  function renderHints(){
    const available=hints[state.stage]||[];
    const count=Math.min(available.length,Number(state.hints?.[String(state.stage)]||0));
    $('w2v-course-hint-text').textContent=available.slice(0,count).map((text,index)=>`${index+1}. ${text}`).join('\n');
    setBusy(busy);
  }
  async function requestHint(){
    if(busy||!state||state.stage>=9)return;
    const available=hints[state.stage]||[];
    if(Number(state.hints?.[String(state.stage)]||0)>=available.length)return;
    setBusy(true);
    const error=$('w2v-course-error');error.hidden=true;
    try{
      const response=await fetch('/api/lesson/word2vec',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'hint'})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'提示暂时无法读取，请重试。');
      state=result;renderHints();
    }catch(exc){error.textContent=exc.message;error.hidden=false;}
    finally{setBusy(false)}
  }
  async function send(payload){if(busy)return;setBusy(true);const error=$('w2v-course-error');error.hidden=true;try{const response=await fetch('/api/lesson/word2vec',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw Error(result.error||'保存失败');state=result;render();window.NLPLearning.focusHeading($('w2v-course-content'))}catch(exc){error.textContent=exc.message;error.hidden=false;error.scrollIntoView({block:'nearest'});try{const saved=await fetch('/api/lesson/word2vec');if(saved.ok){state=await saved.json();const context=$('w2v-coach-context'),last=(state.recent_errors||[]).filter(item=>item.stage===state.stage).at(-1);if(context&&last)context.textContent=`最近的程序提示：${last.message}`}}catch{}}finally{setBusy(false)}}
  async function coach(){if(busy||!state||state.stage>=9)return;const question=$('w2v-coach-question').value.trim(),draft=state.stage===5?{sample_change:$('w2v-course-change').value,training_unit:$('w2v-course-unit').value,limit:$('w2v-course-limit').value}:state.stage===8?{next_question:$('w2v-next-question').value,next_change:$('w2v-next-change').value,next_controls:$('w2v-next-controls').value,next_measure:$('w2v-next-measure').value}:{};const reply=$('w2v-coach-reply');reply.hidden=false;if(!question&&!Object.values(draft).some(value=>value.trim())){reply.textContent='请写下具体疑问，或先填写一段解释草稿。';return}setBusy(true);reply.textContent='正在查看本次实验记录…';try{const response=await fetch('/api/lesson/word2vec/coach',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,...draft})});const data=await response.json();if(!response.ok)throw Error(data.error||'暂时无法取得反馈');reply.textContent=data.feedback+(data.status?'\n'+data.status:'');const saved=await fetch('/api/lesson/word2vec');if(saved.ok)state=await saved.json()}catch(error){reply.textContent=error.message}finally{setBusy(false)}}
  $('w2v-course-content').addEventListener('click',event=>{const button=event.target.closest('[data-uncertain-target],[data-coach]');if(!button)return;if(button.dataset.uncertainTarget){const field=$(button.dataset.uncertainTarget);if(field){field.value='不确定';field.dispatchEvent(new Event('input',{bubbles:true}));field.focus()}}else coach()});
  document.querySelectorAll('[data-card]').forEach(button=>button.addEventListener('click',()=>{location.hash=`#/${button.dataset.card}`}));
  document.querySelectorAll('[data-open-card]').forEach(button=>button.addEventListener('click',()=>{location.hash=`#/${button.dataset.openCard}`}));
  $('w2v-course-content').addEventListener('click',event=>{const button=event.target.closest('[data-action],[data-open-card]');if(!button)return;if(button.dataset.openCard){location.hash=`#/${button.dataset.openCard}`;return}const action=button.dataset.action;let payload={action};if(action==='predict')payload.prediction=$('w2v-course-prediction').value;if(action==='baseline_evidence')payload={action,center:$('w2v-course-center').value,center_id:Number($('w2v-course-center-id').value),context_count:Number($('w2v-course-context-count').value)};if(action==='compare_evidence')payload={action,added_word:$('w2v-course-added').value,cbow_count:Number($('w2v-course-cbow-count').value),skipgram_count:Number($('w2v-course-skipgram-count').value)};if(action==='explain')payload={action,sample_change:$('w2v-course-change').value,training_unit:$('w2v-course-unit').value,limit:$('w2v-course-limit').value};if(action==='transfer_predict')payload.prediction=$('w2v-course-transfer-prediction').value;if(action==='finish')payload={action,transfer_word:$('w2v-course-transfer-word').value,reflection:$('w2v-course-reflection').value,next_question:$('w2v-next-question').value,next_change:$('w2v-next-change').value,next_controls:$('w2v-next-controls').value,next_measure:$('w2v-next-measure').value};send(payload)});
  $('w2v-course-reset').addEventListener('click',()=>{if(confirm('重新开始会清除本节已保存的预测和证据。确定继续吗？'))send({action:'reset'})});
  $('w2v-course-hint').addEventListener('click',requestHint);
  $('w2v-prep-button').addEventListener('click',()=>{const questions=[...$('w2v-prep-check').querySelectorAll('fieldset')],selected=questions.map(q=>q.querySelector('input:checked')),feedback=$('w2v-prep-feedback');if(selected.some(x=>!x)){feedback.textContent='请先回答三个问题，再看反馈。';return}const wrong=questions.flatMap((q,i)=>{const correct=selected[i].value===q.dataset.correct;q.classList.toggle('needs-review',!correct);return correct?[]:[i+1]});const notes=['CBOW 用上下文预测中心词。','Skip-gram 对每个有效上下文词各建一条样本。','受控对照只改变窗口半径。'];feedback.textContent=wrong.length?`第 ${wrong.join('、')} 题需要回看：${wrong.map(i=>notes[i-1]).join(' ')}`:'准备好了。接下来先预测，再运行。'});
  $('w2v-course-report').addEventListener('click',event=>{if(event.target.id!=='w2v-course-download')return;const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='word2vec-course-experiment.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
  window.addEventListener('hashchange',showCard);showCard();fetch('/api/lesson/word2vec').then(response=>response.json().then(data=>{if(!response.ok)throw Error(data.error||'读取进度失败');return data})).then(data=>{state=data;render()}).catch(error=>window.NLPLearning.loadError($('w2v-course-content'),error,()=>location.reload()));
})();
