(() => {
  const fetch = (...args) => window.NLPLearning.fetch(...args);
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const cards = ['guide','preview','inlab','acceptance','report'];
  const names = ['运行前预测','运行基线','运行对照','引用规则证据','解释与局限','迁移预测','迁移运行','写实验记录','实验完成'];
  const goals = [
    '在看结果前预测：增加规则上限后，本句是否一定会变短？准备检查哪个量？',
    '用原句运行只学习 2 条规则的基线，检查初始长度与实际命中。',
    '保持同一句和语料，学习 6 条规则，比较新增规则及最终长度。',
    '从新增规则中分别引用一条命中输入、一条未命中的规则。',
    '解释为什么两条规则效果不同，以及长度变化不能证明什么。',
    '换一句文本，在运行前预测新增规则是否仍然命中。',
    '对新句再次运行 2 条与 6 条规则的对照。',
    '从新句引用一条具体规则，写下结论和局限。',
    '回看并导出自己的完整实验记录。'
  ];
  const support = [
    ['留下能够被本次数据修正的原判断。','写下长度预期与准备观察的规则或次数。','先看训练频次、输入命中、最终长度中的哪一项。','保存预测后才运行基线。'],
    ['先知道 2 条规则对这句话实际做了什么。','运行固定原句的 2 条规则版本。','同时看已学规则数和真正命中的规则数。','基线记录出现后才能运行对照。'],
    ['只改变规则上限，才能解释新增规则的作用。','对同一句运行 6 条规则。','找编号 3–6 的规则；它们在基线中尚未学习。','两版长度和规则列表都保存后继续。'],
    ['训练频次高不等于在当前输入中一定出现。','选一条新增且命中的规则，以及一条新增但跳过的规则。','核对训练频次、输入命中和实际替换三列。','两个编号经程序核对后继续。'],
    ['记录观察与原因，并限制结论的范围。','分开写长度变化、规则命中原因和结论边界。','引用刚才两条规则与两版长度。','写完自己的解释后再换句。'],
    ['换句是一组新实验，仍应先作预测。','可使用推荐句，也可输入 2–80 字的新句。','想一想新句是否含原句新增规则的 pair。','预测保存后运行新句。'],
    ['检验“规则更多就一定更短”在新输入上是否成立。','固定新句，再运行 2 条与 6 条规则。','比较新增规则在新句的命中和长度。','两次新句结果就绪后写报告。'],
    ['一个具体规则比笼统说“有变化”更可核对。','选新句中的一条规则，写自己的最终记录。','同时引用原句和新句的结果，注明适用范围。','编号和文字记录保存后完成本节。'],
    ['把证据链带走，检查自己的预测如何变化。','到验收和报告栏回看、下载。','报告包含程序记录的数值与学生自己的解释。','可以进入下一节实验或自由探索。']
  ];
  const hints = [
    ['先不要猜具体长度，写“可能缩短”还是“一定缩短”。','规则是否学到，与它是否出现在本句，是两个问题。','准备观察第 3–6 条规则的输入命中和最终长度。'],
    ['已学规则数与输入命中规则数可能不同。','在表中找训练频次高、但本句输入命中为 0 的规则。','基线是规则上限 2，输入与语料由指导书固定。'],
    ['比较时不要修改输入文本。','新增规则是训练顺序 3–6；先看哪些被跳过。','只有实际替换发生时，该规则才使当前序列缩短。'],
    ['先查看第 3–6 条规则的“输入命中”列。','命中的规则还要核对“实际替换”是否大于 0。','未命中规则在当前输入相邻次数为 0。'],
    ['先引用两个最终长度，再说发生了什么。','训练频次决定规则学习；输入命中决定该句是否应用。','更短的切分不等于语义更好，也不等于下游任务更准确。'],
    ['想找一条没有新增 pair 的文本做反例。','推荐句与原句不同，先检查它是否包含“买的”“，但”。','不确定也可写下想观察的具体规则编号。'],
    ['比较的是同一新句内部的两次运行。','看新增规则是否在新句中命中。','两句之间长度不同，不是只改规则上限的受控对照。'],
    ['先从新句选一条规则，哪怕它被跳过。','至少写原预测、原句证据、新句证据和局限。','一两句的切分结果不能证明所有文本的效果。']
  ];
  let state = null, busy = false;
  const tokenList = trace => trace?.tokens?.map(token => `<span class="bpe-course-token">${esc(token)}</span>`).join('') || '';
  const ruleRows = (trace, select=false) => {
    const applied = new Map((trace?.applied_merges || []).map(item => [item.rank,item]));
    return `<div class="bpe-course-table-wrap"><table class="bpe-course-table"><thead><tr><th>顺序</th><th>规则</th><th>训练频次</th><th>输入命中</th><th>实际替换</th><th>状态</th></tr></thead><tbody>${(trace?.learned_merges || []).map(item => {const hit=applied.get(item.rank);return `<tr class="${hit?'hit':'skip'}"><td>#${item.rank}</td><td>${esc(item.pair.join(' + '))}</td><td>${item.training_count}</td><td>${hit?.input_count ?? 0}</td><td>${hit?.replacement_count ?? 0}</td><td>${hit?'合并':'跳过'}</td></tr>`}).join('')}</tbody></table></div>${select?'<p class="bpe-course-muted">下方选编号时，须依据这张表判断命中与跳过。</p>':''}`;
  };
  const resultCard = (title, trace) => `<article class="bpe-course-result"><small>${esc(title)} · 已学 ${trace.learned_merges.length} 条规则</small><strong>${trace.initial_sequence_length} → ${trace.final_sequence_length} 个词元</strong><span>输入命中 ${trace.applied_merges.length} 条 · 跳过 ${trace.skipped_merges.length} 条 · 词表 ${trace.vocabulary_size} 项</span><div class="bpe-course-tokens">${tokenList(trace)}</div>${trace.unknown_input_symbols.length?`<p class="bpe-course-muted">训练词表未见初始符号：${esc(trace.unknown_input_symbols.join('、'))}。本演示仍按字符回放规则，不能据此推断实际 tokenizer 的未知词处理。</p>`:''}<details class="bpe-course-steps"><summary>查看逐规则合并轨迹</summary>${trace.steps.slice(1).map(step=>`<div><b>#${step.rank} ${esc(step.pair.join(' + '))}</b><span>命中 ${step.input_count} · 替换 ${step.replacement_count}</span><div class="bpe-course-tokens">${tokenList(step)}</div></div>`).join('')||'<p>本句没有应用任何已学规则；请查看规则表的“跳过”项。</p>'}</details></article>`;
  const options = rules => `<option value="">选择规则编号</option>${rules.map(item => `<option value="${item.rank}">#${item.rank} · ${esc(item.pair.join(' + '))}</option>`).join('')}`;
  function showCard(){
    const name=location.hash.replace(/^#\/?/,'');const active=cards.includes(name)?name:'guide';
    document.querySelectorAll('[data-card]').forEach(button=>{button.classList.toggle('active',button.dataset.card===active);button.setAttribute('aria-current',button.dataset.card===active?'page':'false')});
    document.querySelectorAll('[data-panel]').forEach(panel=>{panel.hidden=panel.dataset.panel!==active});
    if(window.matchMedia('(max-width: 760px)').matches)document.querySelector(`[data-card="${active}"]`)?.scrollIntoView({block:'nearest',inline:'center'});
    window.scrollTo({top:0,behavior:'auto'});
  }
  function stageContent(){
    const s=state.stage;
    if(s===0)return `<label for="bpe-course-answer">我的运行前预测</label><textarea id="bpe-course-answer" rows="5" placeholder="例如：我预测新增规则可能使句子变短；我会检查第 3–6 条规则的输入命中与实际替换。"></textarea><button type="button" class="experiment-primary" data-action="predict">保存预测，进入基线 →</button><button type="button" class="experiment-secondary" data-uncertain-target="bpe-course-answer">我还不确定</button>`;
    if(s===1)return `<div class="bpe-course-run"><b>固定输入</b><p>我买的，但是很好。</p><p>训练语料固定，规则上限为 <strong>2 条</strong>。</p></div><button type="button" class="experiment-primary" data-action="baseline">运行基线 →</button>`;
    if(s===2)return `${resultCard('原句基线',state.baseline)}<h3>基线实际学了什么？</h3>${ruleRows(state.baseline)}<div class="bpe-course-run"><b>接下来唯一改变</b><p>规则上限从 2 条调为 6 条；原句、语料和合并算法保持不变。</p></div><button type="button" class="experiment-primary" data-action="compare">运行 6 条规则对照 →</button>`;
    if(s===3){const more=state.comparison.learned_merges.filter(item=>item.rank>2);return `<div class="bpe-course-pair-results">${resultCard('原句基线',state.baseline)}${resultCard('原句对照',state.comparison)}</div><h3>第 3–6 条规则如何作用于原句？</h3>${ruleRows(state.comparison,true)}<div class="bpe-course-fields"><label>新增且命中输入的规则<select id="bpe-course-hit">${options(more)}</select></label><label>新增但未命中的规则<select id="bpe-course-skip">${options(more)}</select></label></div><button type="button" class="experiment-primary" data-action="evidence">核对两条规则 →</button>`}
    if(s===4){const e=state.evidence;return `<div class="bpe-course-pair-results"><article class="bpe-course-result"><small>命中规则 #${e.hit.rank}</small><strong>${esc(e.hit.pair.join(' + '))}</strong><span>训练频次 ${e.hit.training_count} · 本句命中 ${e.hit.input_count} · 替换 ${e.hit.replacement_count}</span></article><article class="bpe-course-result"><small>跳过规则 #${e.skipped.rank}</small><strong>${esc(e.skipped.pair.join(' + '))}</strong><span>训练频次 ${e.skipped.training_count} · 本句命中 0 · 替换 0</span></article></div><p class="bpe-course-muted">原句长度：${e.baseline_length} → ${e.comparison_length}。请把观察、原因和结论边界分开写。</p><div class="bpe-course-fields stacked"><label>我观察到的长度和规则变化<textarea id="bpe-course-observation" rows="3"></textarea></label><label>为什么一条命中、一条跳过？<textarea id="bpe-course-reason" rows="3"></textarea></label><label>这次不能证明什么？<textarea id="bpe-course-limit" rows="3"></textarea></label></div><button type="button" class="experiment-primary" data-action="explain">保存解释，换句复验 →</button>`}
    if(s===5)return `<p>推荐迁移句没有原句中“买的”“，但”这两组相邻符号。你也可以输入另一句，并说明预计第 3–6 条规则是否还会缩短它。</p><div class="bpe-course-fields stacked"><label>迁移文本<textarea id="bpe-course-transfer-text" rows="2" maxlength="80">外观好看但电池不耐用</textarea></label><label>运行前的迁移预测<textarea id="bpe-course-transfer-prediction" rows="3" placeholder="例如：我预测两版长度可能相同；我会检查第 4 条规则是否在新句中命中。"></textarea></label></div><button type="button" class="experiment-primary" data-action="transfer_predict">保存迁移预测 →</button><button type="button" class="experiment-secondary" data-uncertain-target="bpe-course-transfer-prediction">我还不确定</button>`;
    if(s===6)return `<div class="bpe-course-run"><b>新的一组受控对照</b><p>${esc(state.transfer.text)}</p><p>仍固定文本和语料，仅比较 2 条与 6 条规则。</p></div><button type="button" class="experiment-primary" data-action="transfer_run">运行新句对照 →</button>`;
    if(s===7)return `<div class="bpe-course-pair-results">${resultCard('新句基线',state.transfer.baseline)}${resultCard('新句对照',state.transfer.comparison)}</div><h3>为新句选一条可复核的规则</h3>${ruleRows(state.transfer.comparison)}<div class="bpe-course-fields stacked"><label>我引用的规则<select id="bpe-course-transfer-rank">${options(state.transfer.comparison.learned_merges)}</select></label><label>实验记录（至少 40 字）<textarea id="bpe-course-reflection" rows="6" placeholder="我先预测……。原句只改规则上限，长度由……变成……；第……条命中，而第……条跳过。新句中第……条……。因此本次结果支持……，但不能证明……。"></textarea></label></div><button type="button" class="experiment-primary" data-action="finish">保存实验记录 →</button>`;
    return `<div class="experiment-callout">本节已完成。到“核对与反思”回看证据，到“实验报告”下载完整记录。</div><button type="button" class="experiment-primary" data-open-card="report">查看实验报告 →</button>`;
  }
  function nextPlanFields(){return `<div class="experiment-callout"><b>下一次实验由你设计</b><p>这次只观察了两句的切分长度。若要知道切分更短是否有利于真实任务，需要什么独立证据？</p></div><div class="bpe-course-fields stacked"><label>下一次要检验的问题<textarea id="bpe-next-question" rows="2" maxlength="300" placeholder="例如：规则上限变化是否改善固定下游任务的效果？"></textarea></label><label>只改变哪个条件<textarea id="bpe-next-change" rows="2" maxlength="300" placeholder="写清一个变量和两档设置。"></textarea></label><label>哪些条件保持一致<textarea id="bpe-next-controls" rows="2" maxlength="300" placeholder="考虑训练语料、测试集、模型结构与训练设置。"></textarea></label><label>读取什么独立评价量<textarea id="bpe-next-measure" rows="2" maxlength="300" placeholder="不要只写分词长度；说明评价来自什么任务或数据。"></textarea></label></div>`}
  function planSummary(){const p=state.next_test;if(!p)return '';return `\n<b>下一次研究问题：</b>${esc(p.question)}\n<b>唯一改动：</b>${esc(p.change)}\n<b>固定条件：</b>${esc(p.controls)}\n<b>观察或评价量：</b>${esc(p.measure)}`}
  function render(){
    if(!state)return;const s=state.stage;
    $('bpe-course-progress').textContent=s===8?'已完成 · 可回看报告':s===0?'尚未开始 · 先写预测':`进行中 · 动手实践第 ${s+1} / 8 步`;
    $('bpe-course-stage').textContent=`第 ${Math.min(s+1,8)} / 8 步 · ${names[s]}`;
    $('bpe-course-progress-bar').style.width=`${s*12.5}%`;
    $('bpe-course-goal').textContent=goals[s];
    const [why,doNext,look,done]=support[s];
    $('bpe-course-support').innerHTML=`<b>这一步怎么做</b><dl><div><dt>为什么</dt><dd>${why}</dd></div><div><dt>现在做</dt><dd>${doNext}</dd></div><div><dt>看哪里</dt><dd>${look}</dd></div><div><dt>何时继续</dt><dd>${done}</dd></div></dl>`;
    const content=stageContent();
    $('bpe-course-content').innerHTML=s===7?content.replace('<button type="button" class="experiment-primary" data-action="finish">保存实验记录 →</button>',nextPlanFields()+'<button type="button" class="experiment-primary" data-action="finish">保存记录与下一次实验计划 →</button>'):content;
    $('bpe-course-prediction').textContent=state.prediction||'先保存运行前预测。';
    const b=state.baseline,c=state.comparison,t=state.transfer;
    $('bpe-course-rail-evidence').innerHTML=b?`<p>原句 2 条：${b.initial_sequence_length} → ${b.final_sequence_length}</p>${c?`<p>原句 6 条：${c.initial_sequence_length} → ${c.final_sequence_length}</p>`:''}${t?.comparison?`<p>新句 2 / 6 条：${t.baseline.final_sequence_length} / ${t.comparison.final_sequence_length}</p>`:''}`:'运行后显示真实长度和规则。';
    const flow=[['预测',state.prediction?'已保存运行前判断':'待记录'],['对照',c?`${b.final_sequence_length} → ${c.final_sequence_length} 词元`:b?'基线已完成':'待运行'],['取证',state.evidence?`#${state.evidence.hit.rank} 命中 · #${state.evidence.skipped.rank} 跳过`:'待引用规则'],['复验',t?.comparison?`${t.baseline.final_sequence_length} / ${t.comparison.final_sequence_length} 词元`:'待换句']];
    const current=s<2?0:s<3?1:s<5?2:3;
    $('bpe-course-flow').innerHTML=flow.map(([label,value],index)=>`<div class="experiment-flow-node ${s===8||index<current?'is-done':index===current?'is-current':''}"><small>0${index+1} · ${label}</small><strong>${esc(value)}</strong></div>`).join('');
    $('bpe-course-review').innerHTML=`<div class="bpe-course-checklist">${['运行前保存预测','原句完成 2 / 6 条对照','引用命中与跳过两条新增规则','说明长度变化的边界','换句先预测再运行','引用新句规则并写记录'].map((label,index)=>`<div class="${s>=[1,3,4,5,7,8][index]?'done':''}"><b>${s>=[1,3,4,5,7,8][index]?'✓':'○'}</b>${label}</div>`).join('')}</div>${state.evidence?`<div class="bpe-course-pair-results">${resultCard('原句基线',b)}${resultCard('原句对照',c)}</div>`:''}${t?.comparison?`<div class="bpe-course-pair-results">${resultCard('新句基线',t.baseline)}${resultCard('新句对照',t.comparison)}</div>`:''}<p class="bpe-course-muted">检查：原句只改规则上限；换句是另一组对照。长度变化不等于语义或下游任务质量变化。</p>`;
    $('bpe-course-report').innerHTML=s<8?`<div class="experiment-callout">当前进行到第 ${s+1} 步。完成记录后生成报告；此时可先去“核对与反思”回看已保存证据。</div>`:`<div class="bpe-course-report"><b>研究问题：</b>多学几条规则，输入一定更短吗？\n<b>原预测：</b>${esc(state.prediction)}\n<b>唯一变量：</b>同一语料、同一原句，规则上限 2 → 6。\n<b>原句长度：</b>${b.final_sequence_length} → ${c.final_sequence_length}。\n<b>命中规则：</b>#${state.evidence.hit.rank} ${esc(state.evidence.hit.pair.join('+'))}，训练频次 ${state.evidence.hit.training_count}，输入命中 ${state.evidence.hit.input_count}，实际替换 ${state.evidence.hit.replacement_count}。\n<b>跳过规则：</b>#${state.evidence.skipped.rank} ${esc(state.evidence.skipped.pair.join('+'))}，训练频次 ${state.evidence.skipped.training_count}，输入命中 0。\n<b>我的解释：</b>${esc(state.explanation.observation)} ${esc(state.explanation.reason)}\n<b>结论边界：</b>${esc(state.explanation.limit)}\n<b>迁移预测：</b>${esc(t.prediction)}\n<b>新句：</b>${esc(t.text)}；长度 ${t.baseline.final_sequence_length} → ${t.comparison.final_sequence_length}。\n<b>新句规则：</b>#${state.transfer_evidence.rank} ${esc(state.transfer_evidence.pair.join('+'))}，${state.transfer_evidence.status}，实际替换 ${state.transfer_evidence.replacement_count}。\n<b>我的记录：</b>${esc(state.reflection)}${planSummary()}</div><button type="button" class="experiment-secondary" id="bpe-course-download">下载完整记录 JSON</button>`;
    renderCoachContext();
    renderHints();$('bpe-course-error').hidden=true;
    $('bpe-course-coach-reply').hidden=true;
    $('bpe-course-coach-question').value='';window.NLPLearning.bindDrafts('bpe',$('bpe-course-content'),state.stage);
  }
  function renderCoachContext(){
    if(!state)return;
    const errors=(state.recent_errors||[]).filter(item=>item.stage===state.stage);
    const previous=(state.coach_history||[]).filter(item=>item.stage===state.stage).at(-1);
    $('bpe-course-coach').hidden=state.stage>=8;
    $('bpe-course-coach-context').textContent=errors.length?`当前步骤已有 ${errors.length} 类程序提示；最近一次：${errors.at(-1).message}`:'当前步骤还没有程序核对错误；也可以主动提出问题。';
    $('bpe-course-coach-previous').hidden=!previous;
    $('bpe-course-coach-previous').textContent=previous?`上次追问：${previous.feedback}`:'';
  }
  function setBusy(value){
    busy=value;
    window.NLPLearning.busy($('bpe-course-content'),value);
    document.querySelectorAll('#bpe-course-content [data-action], #bpe-course-reset, #bpe-course-coach-button').forEach(button=>{button.disabled=value});
    $('bpe-course-hint').disabled=value||state?.stage>=8||Number(state?.hints?.[String(state?.stage)]||0)>=(hints[state?.stage]||[]).length;
  }
  function renderHints(){
    const available=hints[state.stage]||[];
    const count=Math.min(available.length,Number(state.hints?.[String(state.stage)]||0));
    $('bpe-course-hint-text').textContent=available.slice(0,count).map((text,index)=>`${index+1}. ${text}`).join('\n');
    setBusy(busy);
  }
  async function requestHint(){
    if(busy||!state||state.stage>=8)return;
    const available=hints[state.stage]||[];
    if(Number(state.hints?.[String(state.stage)]||0)>=available.length)return;
    setBusy(true);
    const error=$('bpe-course-error');error.hidden=true;
    try{
      const response=await fetch('/api/lesson/bpe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'hint'})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'提示暂时无法读取，请重试。');
      state=result;renderHints();
    }catch(exc){error.textContent=exc.message;error.hidden=false;}
    finally{setBusy(false)}
  }
  async function send(payload){
    if(busy)return;setBusy(true);const error=$('bpe-course-error');error.hidden=true;
    try{const response=await fetch('/api/lesson/bpe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw Error(result.error||'保存失败');state=result;render();window.NLPLearning.focusHeading($('bpe-course-content'))}
    catch(exc){error.textContent=exc.message;error.hidden=false;error.scrollIntoView({block:'nearest'});try{const response=await fetch('/api/lesson/bpe');if(response.ok){state=await response.json();renderCoachContext()}}catch{}}
    finally{setBusy(false)}
  }
  document.querySelectorAll('[data-card]').forEach(button=>button.addEventListener('click',()=>{location.hash=`#/${button.dataset.card}`}));
  document.querySelectorAll('[data-open-card]').forEach(button=>button.addEventListener('click',()=>{location.hash=`#/${button.dataset.openCard}`}));
  $('bpe-course-content').addEventListener('click',event=>{
    const button=event.target.closest('[data-action],[data-open-card],[data-uncertain-target]');if(!button)return;
    if(button.dataset.uncertainTarget){const field=$(button.dataset.uncertainTarget);if(field){field.value='不确定';field.dispatchEvent(new Event('input',{bubbles:true}));field.focus()}return}
    if(button.dataset.openCard){location.hash=`#/${button.dataset.openCard}`;return}
    const action=button.dataset.action;let payload={action};
    if(action==='predict')payload.prediction=$('bpe-course-answer').value;
    if(action==='evidence')payload={action,hit_rank:Number($('bpe-course-hit').value),skip_rank:Number($('bpe-course-skip').value)};
    if(action==='explain')payload={action,observation:$('bpe-course-observation').value,reason:$('bpe-course-reason').value,limit:$('bpe-course-limit').value};
    if(action==='transfer_predict')payload={action,text:$('bpe-course-transfer-text').value,prediction:$('bpe-course-transfer-prediction').value};
    if(action==='finish')payload={action,transfer_rank:Number($('bpe-course-transfer-rank').value),reflection:$('bpe-course-reflection').value,next_question:$('bpe-next-question').value,next_change:$('bpe-next-change').value,next_controls:$('bpe-next-controls').value,next_measure:$('bpe-next-measure').value};
    send(payload);
  });
  $('bpe-course-reset').addEventListener('click',()=>{if(confirm('重新开始会清除本节已保存的预测和证据。确定继续吗？'))send({action:'reset'})});
  $('bpe-course-hint').addEventListener('click',requestHint);
  $('bpe-prep-check-button').addEventListener('click',()=>{
    const questions=[...$('bpe-prep-check').querySelectorAll('fieldset')];
    const selected=questions.map(question=>question.querySelector('input:checked'));
    const feedback=$('bpe-prep-check-feedback');
    if(selected.some(value=>!value)){feedback.textContent='还有题目没选。先回答三个问题，再检查准备情况。';return}
    const wrong=questions.flatMap((question,index)=>{const correct=selected[index].value===question.dataset.correct;question.classList.toggle('needs-review',!correct);return correct?[]:[index+1]});
    const reminders=['规则由训练语料的统计顺序学到。','输入命中为 0 表示当前句回放到此规则时没有对应相邻符号。','原句对照只改规则上限。'];
    feedback.textContent=wrong.length?`第 ${wrong.join('、')} 题需要回看：${wrong.map(index=>reminders[index-1]).join(' ')}`:'准备好了。先写下可检验的预测，再运行基线。';
  });
  $('bpe-course-coach-button').addEventListener('click',async()=>{
    if(busy||!state||state.stage>=8)return;
    const question=$('bpe-course-coach-question').value.trim();
    const draft=state.stage===4?{observation:$('bpe-course-observation')?.value||'',reason:$('bpe-course-reason')?.value||'',limit:$('bpe-course-limit')?.value||''}:state.stage===7?{next_question:$('bpe-next-question').value,next_change:$('bpe-next-change').value,next_controls:$('bpe-next-controls').value,next_measure:$('bpe-next-measure').value}:{};
    const reply=$('bpe-course-coach-reply');
    if(!question&&!Object.values(draft).some(value=>value.trim())){reply.hidden=false;reply.textContent='请写下你卡住的具体问题，或先填写一段解释草稿。';return}
    setBusy(true);reply.hidden=false;reply.textContent='正在结合当前实验记录整理追问…';
    try{const response=await fetch('/api/lesson/bpe/coach',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,...draft})});const result=await response.json();if(!response.ok)throw Error(result.error||'暂时无法取得反馈');reply.textContent=`${result.feedback}${result.status?'\n'+result.status:''}`;const saved=await fetch('/api/lesson/bpe');if(saved.ok){state=await saved.json();renderCoachContext()}}
    catch(error){reply.textContent=error.message}finally{setBusy(false)}
  });
  $('bpe-course-report').addEventListener('click',event=>{if(event.target.id!=='bpe-course-download')return;const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='bpe-course-experiment.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
  window.addEventListener('hashchange',showCard);showCard();
  fetch('/api/lesson/bpe').then(response=>response.json().then(data=>{if(!response.ok)throw Error(data.error||'读取进度失败');return data})).then(data=>{state=data;render()}).catch(error=>window.NLPLearning.loadError($('bpe-course-content'),error,()=>location.reload()));
})();
