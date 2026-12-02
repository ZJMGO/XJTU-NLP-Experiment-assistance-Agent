(() => {
  const lessonUrl = '/api/lesson/recurrent';
  const learning = window.NLPLearning;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const cards = ['guide','preview','inlab','acceptance','report'];
  const names = ['运行前预测','运行 RNN 对照','引用 RNN 状态证据','运行门控模型','引用细胞与门值','解释传播与局限','迁移预测','迁移运行','核对新位置','实验记录','已完成'];
  const goals = [
    '在运行前预测：只改首字时，哪个位置的隐藏状态最先变化？后缀会怎样？',
    '固定 RNN 权重，分别运行两句等长文本。',
    '引用首个不同的词元位置，以及最后一个位置的隐藏状态距离。',
    '用各自固定权重运行 LSTM 和 GRU 的同一句对照。',
    '引用 LSTM 的细胞状态与 GRU 的更新门证据。',
    '解释状态为何能沿序列变化，并限制跨模型推论。',
    '把改动移到位置 3；运行前预测前三个位置与后续位置的状态。',
    '在三份课程固定权重内分别运行新的一组等长文本。',
    '核对变化首次出现的位置与 RNN 末位置状态距离。',
    '写下两组对照共同支持什么、不能证明什么。',
    '回看、导出实验记录。'
  ];
  const support = [
    ['留下一份能被这次数据修正的判断。','写首个变化位置及后续是否受影响。','比较相同模型内两句逐位置状态。','预测保存后再运行。'],
    ['两句必须共用同一份权重。','运行固定 RNN 的主对照。','看 token、ID 与隐藏状态距离。','程序保存两句轨迹后继续。'],
    ['用位置和数值说清现象。','填写首个不同位置和最后一处距离。','只读 RNN 卡片；距离是两个状态的差。','两项经程序核对后继续。'],
    ['观察门控模型各自的前向过程。','运行固定 LSTM 和 GRU。','看 LSTM 细胞状态、GRU 更新门。','两个模型各自的对照都保存后继续。'],
    ['门值与状态不是同一个张量。','从改动位置引用两种不同量。','LSTM 细胞状态距离和 GRU 更新门距离。','数值经程序核对后继续。'],
    ['结论应由本模型内对照支持。','写观察、递推机制与边界。','后续状态是否改变、前缀是否相同。','个人解释保存后继续。'],
    ['换位置能检验前面的解释。','先预测改第 4 个字时的状态。','前三个字保持相同。','新预测保存后才能运行。'],
    ['仍需保持各模型自身权重不变。','运行三模型的新对照。','检查模型权重标识与原对照相同。','三份新轨迹就绪后继续。'],
    ['从首个不同位置而不是最终分类取证。','填写首次变化位置与 RNN 末位置距离。','对照三模型前缀是否全为 0。','位置与数值核对后写记录。'],
    ['写能复核且有边界的结论。','概括两组位置证据和限制。','引用位置 0 与位置 3 的对照。','记录保存后完成本节。'],
    ['可回看自己的完整证据链。','到验收和报告栏下载记录。','不同模型的距离不能直接排序。','本节完成。']
  ];
  const hints = [
    ['先找两句哪一个字不同。','RNN 的当前状态依赖当前输入与上一状态。','若第 0 个字改变，后续相同字仍可能产生不同状态。'],
    ['两句是等长的。','模型与权重由课程实验固定。','运行后看每行的 token 与隐藏状态距离。'],
    ['先看橙色标记的改变位置。','再看最后一行的距离。','不要把距离读成参数权重。'],
    ['LSTM、GRU 各自与自身权重对照。','不能用 RNN 的数值当作门控模型的基线。','继续读细胞状态与更新门。'],
    ['LSTM 卡片显示细胞状态。','GRU 卡片显示更新门。','两项都取改动位置的数值，保留三位小数。'],
    ['先说哪几个位置的状态变了。','再用递推关系解释后缀为何可能受影响。','跨模型独立权重的距离大小不能证明架构优劣。'],
    ['新句只把“很”改成“挺”。','前三个字不变，逐位置递推从同一初始状态开始。','预测前缀与改动位置后各有什么现象。'],
    ['新对照不换 checkpoint。','程序会检查三份权重标识。','查看前三行距离和第 4、5 行。'],
    ['数一数改变位置前有几行。','三模型各自前缀距离应为 0。','RNN 最后一行距离是本次真实数值。'],
    ['引用主对照首字改变后的后缀状态。','引用迁移对照前三个位置一致的证据。','不把状态距离大小当成语义或性能指标。']
  ];
  let state=null,busy=false;
  function pair(run){return `<div class="rec-pair">${run.tokens_before.map((token,index)=>`<span class="${index===run.changed_index?'changed':''}">${esc(token)}</span>`).join('')}<small>对照句：${run.tokens_after.map((token,index)=>index===run.changed_index?`【${esc(token)}】`:esc(token)).join('')}；仅改位置 ${run.changed_index}</small></div>`}
  function traceCard(run,title){
    const max=Math.max(...run.hidden_deltas,0.0001);
    const extras=run.model==='lstm'?`<div class="rec-trace-extra"><b>LSTM 细胞状态距离</b>：${run.cell_deltas.map((value,i)=>`位置 ${i}：${value}`).join(' · ')}<br><b>改动位置输入门距离</b>：${run.input_gate_deltas[run.changed_index]}</div>`:run.model==='gru'?`<div class="rec-trace-extra"><b>GRU 更新门距离</b>：${run.update_gate_deltas.map((value,i)=>`位置 ${i}：${value}`).join(' · ')}<br><b>改动位置重置门距离</b>：${run.reset_gate_deltas[run.changed_index]}</div>`:'';
    return `<article class="rec-trace-card" data-model="${run.model}"><h3>${esc(title)} · ${run.model.toUpperCase()}</h3><p>固定权重 ${esc(run.checkpoint)} · 标识 ${esc(run.checkpoint_digest)} · 隐藏维度 ${run.hidden_dim}</p>${pair(run)}${run.hidden_deltas.map((value,index)=>`<div class="rec-trace-row ${index===run.changed_index?'changed':''}"><span>位置 ${index} · ${esc(run.tokens_before[index])}</span><div class="rec-trace-track"><i style="width:${Math.round(value/max*100)}%"></i></div><strong>${value.toFixed(4)}</strong></div>`).join('')}${extras}<p class="rec-trace-foot">条长只按这张卡内的最大距离缩放；跨模型条长不可比较。</p></article>`;
  }
  function showCard(){const name=location.hash.replace(/^#\/?/,'');const active=cards.includes(name)?name:'guide';document.querySelectorAll('[data-card]').forEach(button=>{button.classList.toggle('active',button.dataset.card===active);button.setAttribute('aria-current',button.dataset.card===active?'page':'false')});document.querySelectorAll('[data-panel]').forEach(panel=>{panel.hidden=panel.dataset.panel!==active});window.scrollTo({top:0,behavior:'auto'})}
  function task(){const s=state.stage,r=state.rnn,l=state.lstm,g=state.gru,t=state.transfer;
    if(s===0)return `<div class="bpe-course-run"><b>主对照文本</b><p>这家店很好 / 那家店很好。只改位置 0；后面四个字相同。</p></div><label>我的运行前预测<textarea id="rec-prediction" rows="5" placeholder="例如：我预计位置 0 首先不同；后续输入字相同，但隐藏状态可能继续不同。我会查每一行的状态距离。"></textarea></label><button class="experiment-primary" data-action="predict">保存预测，运行基线 →</button><button type="button" class="experiment-secondary" data-uncertain-target="rec-prediction">我还不确定</button>`;
    if(s===1)return `<div class="bpe-course-run"><b>课程固定 RNN checkpoint</b><p>程序会以同一模型、同一词表分别运行两句，并记录每个位置的隐藏状态。</p></div><button class="experiment-primary" data-action="run_rnn">运行 RNN 两句对照 →</button>`;
    if(s===2)return `${traceCard(r,'主对照')}<div class="bpe-course-fields"><label>最早不同的词元位置（从 0 开始）<input id="rec-first-index" type="number" min="0" max="4"></label><label>RNN 最后一处隐藏状态距离<input id="rec-rnn-last" type="number" min="0" step="0.0001"></label></div><button class="experiment-primary" data-action="rnn_evidence">核对 RNN 证据 →</button>`;
    if(s===3)return `${traceCard(r,'已核对的 RNN')}<div class="bpe-course-run"><b>继续观察门控模型</b><p>LSTM 和 GRU 使用各自的一份课程固定权重；每个模型内部仍是同一句 A/B 对照。</p></div><button class="experiment-primary" data-action="run_gated">运行 LSTM 与 GRU →</button>`;
    if(s===4)return `${traceCard(l,'主对照')}${traceCard(g,'主对照')}<div class="bpe-course-fields"><label>LSTM 改动位置的细胞状态距离<input id="rec-cell-delta" type="number" min="0" step="0.0001"></label><label>GRU 改动位置的更新门距离<input id="rec-update-delta" type="number" min="0" step="0.0001"></label></div><button class="experiment-primary" data-action="gate_evidence">核对门控证据 →</button>`;
    if(s===5)return `${traceCard(r,'RNN')}${traceCard(l,'LSTM')}${traceCard(g,'GRU')}<p class="bpe-course-muted">三张卡各自缩放，不能根据条长排序模型。请只解释每个模型内部“改一个字”带来的现象。</p><div class="bpe-course-fields stacked"><label>我观察到哪些位置变化？<textarea id="rec-observation" rows="3"></textarea></label><label>为什么后续相同字仍可能有不同状态？<textarea id="rec-mechanism" rows="3"></textarea></label><label>这三份独立权重不能证明什么？<textarea id="rec-limit" rows="3"></textarea></label></div><button class="experiment-primary" data-action="explain">保存解释，准备复验 →</button>`;
    if(s===6)return `<div class="bpe-course-run"><b>迁移对照</b><p>这家店很好 / 这家店挺好。只改位置 3；前三个字与顺序不变。</p></div><label>运行前的迁移预测<textarea id="rec-transfer-prediction" rows="4" placeholder="例如：我预测位置 0–2 的状态相同，位置 3 首先不同，位置 4 也可能不同；我会查逐位置距离。"></textarea></label><button class="experiment-primary" data-action="transfer_predict">保存预测 →</button><button type="button" class="experiment-secondary" data-uncertain-target="rec-transfer-prediction">我还不确定</button>`;
    if(s===7)return `<div class="bpe-course-run"><b>同三份 checkpoint，再换一个位置</b><p>程序会核对 RNN、LSTM、GRU 的权重标识没有变化，然后运行新的一组 A/B 句子。</p></div><button class="experiment-primary" data-action="transfer_run">运行新位置对照 →</button>`;
    if(s===8)return `${traceCard(t.rnn,'迁移对照')}${traceCard(t.lstm,'迁移对照')}${traceCard(t.gru,'迁移对照')}<div class="bpe-course-fields"><label>三个模型状态首次变化的位置<input id="rec-transfer-first" type="number" min="0" max="4"></label><label>迁移对照 RNN 末位置距离<input id="rec-transfer-rnn-last" type="number" min="0" step="0.0001"></label></div><button class="experiment-primary" data-action="transfer_evidence">核对迁移证据 →</button>`;
    if(s===9)return `<div class="bpe-course-pair-results"><article class="bpe-course-result"><small>主对照 · 改首字</small><strong>首个变化位置 ${r.changed_index}</strong><span>RNN 末位置距离 ${r.hidden_deltas.at(-1).toFixed(4)}</span></article><article class="bpe-course-result"><small>迁移对照 · 改第 4 个字</small><strong>首个变化位置 ${t.rnn.changed_index}</strong><span>RNN 前三处距离 ${t.rnn.hidden_deltas.slice(0,3).join('、')}</span></article></div><label>实验记录（至少 40 字）<textarea id="rec-reflection" rows="6" placeholder="我先预测……；同一 RNN 内只改首字时……，换到位置 3 时……；LSTM 的细胞状态和 GRU 的更新门……。这些证据说明……，但不能比较三种架构的优劣。"></textarea></label><div class="experiment-callout"><b>下一次实验由你设计</b><p>本节只比较了两个改动位置与三份固定权重。若要检验前文影响能传播多远，该怎样安排多组距离而不混用模型权重？</p></div><div class="bpe-course-fields stacked"><label>要检验的研究问题<textarea id="rec-next-question" rows="2" placeholder="例如：改动与末位置相隔更远时，状态差异如何变化？"></textarea></label><label>下一次只改变什么<textarea id="rec-next-change" rows="2" placeholder="说明要改变的位置或间距，以及至少两档设置。"></textarea></label><label>哪些条件必须保持一致<textarea id="rec-next-controls" rows="2" placeholder="考虑同一模型、checkpoint、词表、句长和后续输入。"></textarea></label><label>读取哪一项可比的证据<textarea id="rec-next-measure" rows="2" placeholder="写清同一模型中要读的位置、状态量与比较方式。"></textarea></label></div><button class="experiment-primary" data-action="finish">保存记录与下一次实验计划 →</button>`;
    return `<div class="experiment-callout">本节已完成。到“验收与反思”回看两组状态轨迹，到“实验报告”导出完整记录。</div><button class="experiment-primary" data-open-card="report">查看实验报告 →</button>`;
  }
  function coachPanel(){if(state.stage>=10)return '';const errors=(state.recent_errors||[]).filter(item=>item.stage===state.stage),previous=(state.coach_history||[]).filter(item=>item.stage===state.stage).at(-1);return `<section class="guide-coach-panel"><h3>WhyLab 实验导师 · 依据本次运行追问</h3><p>写出你读到的状态变化或卡住的位置。实验导师会参考同一模型的真实数值和最近的核对错误，引导你复验。</p><p id="rec-coach-context">${errors.length?`最近的程序提示：${esc(errors.at(-1).message)}`:'尚无核对错误；你也可以主动提出问题。'}</p>${previous?`<p class="guide-coach-previous">上次追问：${esc(previous.feedback)}</p>`:''}<label>我的问题或对追问的回答<textarea id="rec-coach-question" rows="3" maxlength="500" placeholder="例如：后面字没变，为什么状态距离还不为零？"></textarea></label><button type="button" class="experiment-secondary" data-coach="recurrent">请实验导师结合本次实验追问</button><p id="rec-coach-reply" class="guide-coach-reply" role="status" aria-live="polite" hidden></p><small>实验导师提示思路；数值由程序核对，文字结论由学生自己写。</small></section>`}
  function planSummary(){const p=state.next_test;if(!p)return '';return `\n<b>下一次研究问题：</b>${esc(p.question)}\n<b>唯一改动：</b>${esc(p.change)}\n<b>固定条件：</b>${esc(p.controls)}\n<b>观察或评价量：</b>${esc(p.measure)}`}
  function render(){if(!state)return;const s=state.stage,r=state.rnn,l=state.lstm,g=state.gru,t=state.transfer;
    $('rec-course-progress').textContent=s===10?'已完成 · 可回看报告':s===0?'尚未开始 · 先写预测':`进行中 · 第 ${s+1} / 10 步`;
    $('rec-course-stage').textContent=`第 ${Math.min(s+1,10)} / 10 步 · ${names[s]}`;$('rec-course-progress-bar').style.width=`${s*10}%`;$('rec-course-goal').textContent=goals[s];
    const [why,now,look,done]=support[s];$('rec-course-support').innerHTML=`<b>这一步怎么做</b><dl><div><dt>为什么</dt><dd>${why}</dd></div><div><dt>现在做</dt><dd>${now}</dd></div><div><dt>看哪里</dt><dd>${look}</dd></div><div><dt>何时继续</dt><dd>${done}</dd></div></dl>`;
    $('rec-course-content').innerHTML=task()+coachPanel();window.NLPLearning.bindDrafts('recurrent',$('rec-course-content'),state.stage);
    $('rec-course-rail-evidence').innerHTML=[r,l,g].filter(Boolean).map(run=>`<p>${run.model.toUpperCase()}：首变位置 ${run.changed_index}，末位置距离 ${run.hidden_deltas.at(-1).toFixed(4)}</p>`).join('')||'运行后显示每个模型的状态变化。';
    const flow=[['预测',state.prediction?'已保存':'待记录'],['RNN',r?`末位置 ${r.hidden_deltas.at(-1).toFixed(4)}`:'待运行'],['门控',l&&g?'LSTM 与 GRU 已运行':'待运行'],['复验',t?`首变位置 ${t.rnn.changed_index}`:'待运行']];const current=s<2?0:s<4?1:s<7?2:3;
    $('rec-course-flow').innerHTML=flow.map(([label,value],index)=>`<div class="experiment-flow-node ${s===10||index<current?'is-done':index===current?'is-current':''}"><small>0${index+1} · ${label}</small><strong>${esc(value)}</strong></div>`).join('');
    const checks=[['运行前保存预测',1],['引用 RNN 逐位置状态',3],['引用 LSTM 细胞状态和 GRU 门值',5],['说明递推与跨模型边界',6],['换位置先预测再运行',8],['核对迁移首变位置和末状态',9],['写个人实验记录',10]];
    $('rec-course-review').innerHTML=`<div class="bpe-course-checklist">${checks.map(([name,step])=>`<div class="${s>=step?'done':''}"><b>${s>=step?'✓':'○'}</b>${name}</div>`).join('')}</div>${[r,l,g].filter(Boolean).map(run=>traceCard(run,'改首字')).join('')}${t?Object.values(t).map(run=>traceCard(run,'改第 4 个字')).join(''):''}<p class="bpe-course-muted">距离来自两个状态向量的欧氏距离；不同模型的权重和状态空间各异，跨模型数值不可用于排名。</p>`;
    $('rec-course-report').innerHTML=s<10?`<div class="experiment-callout">当前进行到第 ${s+1} 步。已运行的证据可到“验收与反思”回看；完成记录后生成报告。</div>`:`<div class="bpe-course-report"><b>研究问题：</b>改动前文，后续隐藏状态怎样变化？\n<b>原预测：</b>${esc(state.prediction)}\n<b>主对照：</b>这家店很好 / 那家店很好；只改位置 0。\n<b>RNN 距离：</b>${r.hidden_deltas.join('、')}；末位置 ${state.rnn_evidence.last_delta}。\n<b>LSTM 细胞状态距离：</b>${l.cell_deltas.join('、')}；改动位置 ${state.gate_evidence.lstm_cell_delta}。\n<b>GRU 更新门距离：</b>${g.update_gate_deltas.join('、')}；改动位置 ${state.gate_evidence.gru_update_delta}。\n<b>我的解释：</b>${esc(state.explanation.observation)} ${esc(state.explanation.mechanism)}\n<b>结论边界：</b>${esc(state.explanation.limit)}\n<b>迁移预测：</b>${esc(state.transfer_prediction)}\n<b>迁移对照：</b>这家店很好 / 这家店挺好；只改位置 3。\n<b>迁移 RNN 距离：</b>${t.rnn.hidden_deltas.join('、')}；末位置 ${state.transfer_evidence.rnn_last_delta}。\n<b>我的记录：</b>${esc(state.reflection)}${planSummary()}</div><button class="experiment-secondary" id="rec-course-download">下载完整记录 JSON</button>`;
    $('rec-course-error').hidden = true;
    renderHints();
    updateControls();
  }
  function renderHints() {
    const available = hints[state?.stage] || [];
    const count = state?.hints?.[state.stage] || 0;
    $('rec-course-hint-text').innerHTML = available.slice(0, count)
      .map((hint, i) => `${i + 1}. ${esc(hint)}`).join('<br>');
  }

  function updateControls() {
    const remainingHints = (hints[state?.stage]?.length || 0) - (state?.hints?.[state.stage] || 0);
    $('rec-course-hint').disabled = busy || remainingHints <= 0;
    $('rec-course-reset').disabled = busy || !state;
  }

  function setBusy(value) {
    busy = value;
    learning.busy($('rec-course-content'), value);
    updateControls();
  }

  function showSaved(saved, reset = false) {
    const changedStage = saved.stage !== state.stage;
    state = saved;
    if (changedStage || reset) {
      render();
      learning.focusHeading($('rec-course-content'));
      return;
    }
    // Keep the current inputs when a hint or a rejected answer updates only the record.
    renderHints();
    const last = (state.recent_errors || []).filter(item => item.stage === state.stage).at(-1);
    const context = $('rec-coach-context');
    if (context && last) context.textContent = `最近的程序提示：${last.message}`;
  }

  async function send(payload) {
    if (busy || !state) return;
    const previous = state;
    const error = $('rec-course-error');
    error.hidden = true;
    setBusy(true);
    try {
      const saved = await learning.requestJSON(lessonUrl, payload);
      showSaved(saved, payload.action === 'reset');
    } catch (exc) {
      error.textContent = exc.message;
      error.hidden = false;
      try {
        const saved = await learning.requestJSON(lessonUrl);
        const hintSaved = payload.action === 'hint' &&
          (saved.hints?.[saved.stage] || 0) > (previous.hints?.[previous.stage] || 0);
        if (saved.stage !== previous.stage || hintSaved) error.hidden = true;
        showSaved(saved);
      } catch {
        learning.requestError(error, exc, () => location.reload());
      }
      if (!error.hidden) error.scrollIntoView({block: 'nearest'});
    } finally {
      setBusy(false);
    }
  }

  async function coach() {
    if (busy || !state) return;
    const question = $('rec-coach-question').value.trim();
    let draft = {};
    if (state.stage === 5) {
      draft = {observation: $('rec-observation').value, mechanism: $('rec-mechanism').value, limit: $('rec-limit').value};
    } else if (state.stage === 9) {
      draft = {next_question: $('rec-next-question').value, next_change: $('rec-next-change').value,
        next_controls: $('rec-next-controls').value, next_measure: $('rec-next-measure').value};
    }
    const reply = $('rec-coach-reply');
    reply.hidden = false;
    if (!question && !Object.values(draft).some(value => value.trim())) {
      reply.textContent = '请写下具体疑问，或先填写一段解释草稿。';
      return;
    }
    setBusy(true);
    reply.textContent = '正在查看本次实验记录…';
    try {
      const result = await learning.requestJSON(`${lessonUrl}/coach`, {question, ...draft});
      reply.textContent = [result.feedback, result.status].filter(Boolean).join('\n');
    } catch (error) {
      reply.textContent = error.message;
    } finally {
      setBusy(false);
    }
  }

  document.querySelectorAll('[data-card]').forEach(button=>button.addEventListener('click',()=>{location.hash=`#/${button.dataset.card}`}));
  document.querySelectorAll('[data-open-card]').forEach(button=>button.addEventListener('click',()=>{location.hash=`#/${button.dataset.openCard}`}));
  $('rec-course-content').addEventListener('click', event => {
    const button = event.target.closest('[data-action],[data-open-card],[data-uncertain-target],[data-coach]');
    if (!button || busy || !state) return;
    if (button.dataset.openCard) { location.hash = `#/${button.dataset.openCard}`; return; }
    if (button.dataset.coach) { coach(); return; }
    if (button.dataset.uncertainTarget) {
      const field = $(button.dataset.uncertainTarget);
      field.value = '不确定';
      field.dispatchEvent(new Event('input', {bubbles: true}));
      field.focus();
      return;
    }
    const action = button.dataset.action;
    let payload = {action};
    if (action === 'predict') payload.prediction = $('rec-prediction').value;
    if (action === 'rnn_evidence') payload = {action, first_index: $('rec-first-index').valueAsNumber,
      last_delta: $('rec-rnn-last').valueAsNumber};
    if (action === 'gate_evidence') payload = {action, cell_delta: $('rec-cell-delta').valueAsNumber,
      update_delta: $('rec-update-delta').valueAsNumber};
    if (action === 'explain') payload = {action, observation: $('rec-observation').value,
      mechanism: $('rec-mechanism').value, limit: $('rec-limit').value};
    if (action === 'transfer_predict') payload.prediction = $('rec-transfer-prediction').value;
    if (action === 'transfer_evidence') payload = {action, first_index: $('rec-transfer-first').valueAsNumber,
      rnn_last_delta: $('rec-transfer-rnn-last').valueAsNumber};
    if (action === 'finish') payload = {action, reflection: $('rec-reflection').value,
      next_question: $('rec-next-question').value, next_change: $('rec-next-change').value,
      next_controls: $('rec-next-controls').value, next_measure: $('rec-next-measure').value};
    send(payload);
  });
  $('rec-course-reset').addEventListener('click', () => {
    if (!busy && state && confirm('重新开始会清除本节已保存的预测和证据。确定继续吗？')) send({action: 'reset'});
  });
  $('rec-course-hint').addEventListener('click', () => {
    if (!$('rec-course-hint').disabled) send({action: 'hint'});
  });
  $('rec-prep-button').addEventListener('click',()=>{const questions=[...$('rec-prep-check').querySelectorAll('fieldset')],selected=questions.map(q=>q.querySelector('input:checked')),feedback=$('rec-prep-feedback');if(selected.some(x=>!x)){feedback.textContent='请先回答三个问题，再看反馈。';return}const wrong=questions.flatMap((q,i)=>{const correct=selected[i].value===q.dataset.correct;q.classList.toggle('needs-review',!correct);return correct?[]:[i+1]});const notes=['对照必须使用同一模型的同一份权重。','改动位置前，输入前缀和递推状态相同。','跨模型距离大小不能直接判定优劣。'];feedback.textContent=wrong.length?`第 ${wrong.join('、')} 题需要回看：${wrong.map(i=>notes[i-1]).join(' ')}`:'准备好了。先写预测，再运行主对照。'});
  $('rec-course-report').addEventListener('click',event=>{if(event.target.id!=='rec-course-download')return;const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='recurrent-course-experiment.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
  window.addEventListener('hashchange', showCard);
  showCard();
  updateControls();
  learning.requestJSON(lessonUrl).then(saved => {
    state = saved;
    render();
  }).catch(error => learning.loadError($('rec-course-content'), error, () => location.reload()));
})();
