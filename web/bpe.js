(() => {
  const $ = id => document.getElementById(id);
  const app = {trace:null, index:0, timer:null, lesson:'merges', session:null, agentConfigured:false, agentEvidence:null, hypothesis:'', agentRequest:0, agentBusy:false, runTicket:0, compareTicket:0};
  const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const stop = () => { if (app.timer) { clearInterval(app.timer); app.timer = null; } };
  function cancelPendingRun() { app.runTicket++; $('bpe-run').disabled = false; }
  const tokenText = value => Array.isArray(value) ? value.join(' · ') : String(value ?? '');
  const traceReady = () => Boolean(app.trace && currentStep() && $('bpe-text').value === app.trace.text
    && Number($('bpe-merges').value) === Number(app.trace.merges));
  function clearComparison(message='条件已变化，请重新运行规则数量对照。') {
    app.compareTicket++; $('bpe-compare-results').hidden=true; $('bpe-compare-status').textContent=message;
    $('bpe-compare-run').disabled=!traceReady();
  }
  const mergedText = step => step?.merged_token || (Array.isArray(step?.pair) ? step.pair.join('') : '');
  const tokenChips = (tokens, highlighted, kind) => tokens.map((value,index) => `<span class="bpe-flow-token ${highlighted.has(index) ? kind : value.length > 1 ? 'existing' : ''}" title="位置 ${index}">${esc(value)}<small>${index}</small></span>`).join('');
  const agentLessons = {
    merges:{goal:'解释为什么训练语料中的高频 pair 会被依次选为合并规则。',prediction:'当前规则会命中输入吗？训练频次与替换次数是否相同？',reflection:'指出一项支持或修正预测的训练频次、规则顺序或输入命中读数。',checklist:['训练频次决定规则学习顺序。','当前输入的命中次数可能与训练频次不同。','重复 pair 的重叠命中会使实际替换数更少。']},
    segmentation:{goal:'追踪一条已学规则如何作用于当前输入，并解释它对序列长度和词表的影响。',prediction:'这条规则会让当前序列缩短几个位置？未命中规则会改变输入吗？',reflection:'引用合并前后的词元数或实际替换数，并说明 BPE 结果不能证明什么。',checklist:['规则按训练顺序回放，不按当前输入频次重排。','只有命中规则才会缩短当前输入。','词表规模与当前输入实际使用的符号数不同。']}
  };
  function agentMessage(role, content) {
    const item=document.createElement('div'); item.className=`agent-message ${role}`;
    const label=document.createElement('small'); label.textContent=role==='user'?'你':'NLP WhyLab Agent';
    const paragraph=document.createElement('p'); paragraph.textContent=content; item.append(label,paragraph); $('bpe-agent-thread').append(item); $('bpe-agent-thread').scrollTop=$('bpe-agent-thread').scrollHeight;
  }
  function syncAgentControls() {
    const ready=traceReady();
    $('bpe-agent-inspect').disabled=!ready;
    $('bpe-agent-send').disabled=!ready || !app.agentConfigured || app.agentBusy;
    $('bpe-agent-save').disabled=!ready || !app.agentEvidence || app.agentEvidence.index!==app.index || app.agentEvidence.lesson!==app.lesson;
    $('bpe-compare-run').disabled=!ready;
  }
  function invalidateAgent(reason='当前文本、规则或合并步骤已变化，请重新提交预测并读取证据。') {
    app.agentRequest++; app.agentBusy=false; app.session=null; app.agentEvidence=null; app.hypothesis='';
    $('bpe-agent-save').disabled=true; $('bpe-agent-journal-result').textContent='';
    $('bpe-agent-evidence').textContent=reason;
    $('bpe-agent-journal-status').textContent=app.trace?'先提交预测，再读取当前规则的本地 trace。':'等待 BPE 轨迹。';
    syncAgentControls();
  }
  function selectedEvidence() {
    const trace=app.trace,step=currentStep(); if(!trace||!step)return null;
    const before=step.tokens_before||trace.steps[app.index-1]?.tokens||trace.initial_tokens||[], after=step.tokens||trace.tokens||[];
    return {step_index:app.index,rank:step.rank??null,pair:step.pair||null,merged_token:mergedText(step)||null,
      training_count:step.training_count??null,input_count:step.input_count??null,replacement_count:step.replacement_count??0,
      tokens_before:before.slice(0,60),tokens_after:after.slice(0,60),length_before:before.length,length_after:after.length,
      merges_limit:trace.merges,learned_count:trace.learned_merges?.length??0,applied_count:trace.applied_merges?.length??0,
      skipped_count:trace.skipped_merges?.length??0,vocabulary_size:trace.vocabulary_size??null,
      input_vocabulary_size:trace.input_vocabulary_size??null,scope:trace.scope};
  }
  function renderAgentEvidence(evidence) {
    const rows=[['规则顺序',evidence.rank?`#${evidence.rank}`:'初始序列'],['Pair',evidence.pair?tokenText(evidence.pair):'—'],
      ['训练频次',evidence.training_count??'—'],['输入命中',evidence.input_count??'—'],['实际替换',evidence.replacement_count],
      ['序列长度',`${evidence.length_before} → ${evidence.length_after}`],['训练词表',evidence.vocabulary_size??'—']];
    $('bpe-agent-evidence').innerHTML=`<div class="agent-evidence-metrics">${rows.map(([name,value])=>`<div><b>${esc(name)}</b><strong>${esc(value)}</strong></div>`).join('')}</div><p class="evidence-note">所选 BPE 轨迹由固定训练语料生成；规则顺序和输入实际替换分别记录。</p>`;
  }
  function journalEntries(){try{return JSON.parse(localStorage.getItem('yuzheng-bpe-reflections')||'[]')}catch{return []}}
  function renderJournal(){
    const root=$('bpe-agent-saved'),entries=journalEntries();
    root.innerHTML=entries.length?`<details><summary>已保存反思 · ${entries.length}</summary><div class="bpe-saved-list">${entries.slice().reverse().map(entry=>`<article><small>${esc(entry.time)} · ${esc(entry.lesson_label)} · ${esc(entry.text.slice(0,48))}</small><p><b>预测</b> ${esc(entry.hypothesis)}</p><p><b>证据</b> ${esc(entry.evidence)}</p><p><b>反思</b> ${esc(entry.reflection)}</p></article>`).join('')}</div></details>`:'';
  }
  async function postAgent(message) {
    const evidence=selectedEvidence(); if(!evidence)throw new Error('当前没有可用的 BPE 轨迹，请重新运行实验。');
    const payload={model:'bpe',lesson:app.lesson,text:String(app.trace.text||'').slice(0,240),query_index:app.index,
      settings:{merges:Number(app.trace.merges)},evidence,message:String(message).trim(),session_id:app.session};
    const body=JSON.stringify(payload); if(new TextEncoder().encode(body).byteLength>7800)throw new Error('证据过长，请缩短问题后重试。');
    const response=await fetch('/api/evidence/agent',{method:'POST',headers:{'Content-Type':'application/json'},body}); const result=await response.json();
    if(!response.ok)throw new Error(result.error||'NLP WhyLab Agent 暂时无法回答。'); return result;
  }
  async function sendAgent(message) {
    const question=String(message||'').trim(); if(!question||!traceReady()||!app.agentConfigured||app.agentBusy)return;
    app.agentBusy=true;
    const ticket=++app.agentRequest,index=app.index,lesson=app.lesson,trace=app.trace; agentMessage('user',question); $('bpe-agent-question').value=''; syncAgentControls();
    try{const result=await postAgent(question);if(ticket!==app.agentRequest||app.index!==index||app.lesson!==lesson||app.trace!==trace||!traceReady())return;app.session=result.session_id||app.session;agentMessage('assistant',result.reply||'Agent 未返回文本回复。');document.dispatchEvent(new CustomEvent('nlp-agent-used'));}
    catch(error){if(ticket===app.agentRequest)agentMessage('assistant',error.message)}finally{if(ticket===app.agentRequest){app.agentBusy=false;syncAgentControls()}}
  }
  function selectAgentLesson(lesson) {
    if(!agentLessons[lesson])return; app.lesson=lesson; const info=agentLessons[lesson];
    $('bpe-agent-goal').textContent=info.goal; $('bpe-agent-prediction-prompt').textContent=info.prediction; $('bpe-agent-reflection-prompt').textContent=info.reflection;
    $('bpe-agent-checklist').replaceChildren(...info.checklist.map(line=>{const item=document.createElement('li');item.textContent=line;return item}));
    document.querySelectorAll('[data-bpe-lesson]').forEach(button=>{const active=button.dataset.bpeLesson===lesson;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))});
    invalidateAgent('实验主题已切换。提交新的预测后读取对应证据。');
  }
  async function loadAgentStatus() {
    try{const response=await fetch('/api/agent/status');const result=await response.json();if(!response.ok)throw new Error(result.error||'读取 Agent 状态失败');app.agentConfigured=Boolean(result.configured);$('bpe-agent-status').textContent=app.agentConfigured?'模型已接入 · 可提问':'服务端未接入模型 · 可查看本地证据';$('bpe-agent-status').classList.toggle('offline',!app.agentConfigured)}
    catch(error){$('bpe-agent-status').textContent=`Agent 状态不可用 · ${error.message}`;$('bpe-agent-status').classList.add('offline')}
    syncAgentControls();
  }
  function saveReflection() {
    const hypothesis=$('bpe-agent-hypothesis').value.trim(),reflection=$('bpe-agent-reflection').value.trim();
    if(!app.agentEvidence||app.agentEvidence.index!==app.index||app.agentEvidence.lesson!==app.lesson){$('bpe-agent-journal-result').textContent='请先提交预测并读取当前步骤证据。';return}
    if(hypothesis.length<8){$('bpe-agent-journal-result').textContent='请至少写 8 个字符的预测。';$('bpe-agent-hypothesis').focus();return}
    if(reflection.length<12){$('bpe-agent-journal-result').textContent='请至少写 12 个字符，并引用一项具体读数。';$('bpe-agent-reflection').focus();return}
    const evidence=app.agentEvidence.snapshot; const entries=journalEntries(); entries.push({time:new Date().toLocaleString('zh-CN'),lesson:app.lesson,lesson_label:app.lesson==='merges'?'规则学习':'输入切分',text:app.trace.text,hypothesis,evidence:`${evidence.pair?tokenText(evidence.pair):'初始序列'}；训练频次 ${evidence.training_count??'—'}，输入命中 ${evidence.input_count??'—'}，实际替换 ${evidence.replacement_count}；长度 ${evidence.length_before}→${evidence.length_after}`,reflection});
    try{localStorage.setItem('yuzheng-bpe-reflections',JSON.stringify(entries.slice(-8)))}catch{}
    renderJournal(); $('bpe-agent-journal-result').textContent='预测、证据与解释已保存在本机浏览器。';
    if(app.agentConfigured)sendAgent(`实验主题：${app.lesson==='merges'?'规则学习':'输入切分'}。我的预测：${hypothesis}\n本地证据：${JSON.stringify(evidence)}\n观察后的解释：${reflection}\n请指出一项最需要核查的地方，并给出提示，不要替我写完整结论。`);
  }
  function currentStep() { return app.trace?.steps?.[app.index] || null; }
  function render() {
    const trace = app.trace; const step = currentStep(); if (!trace || !step) return;
    const total = trace.steps.length;
    const final = app.index === total - 1;
    const applied = Array.isArray(trace.applied_merges) ? trace.applied_merges : [];
    const learned = Array.isArray(trace.learned_merges) ? trace.learned_merges : [];
    const skipped = Array.isArray(trace.skipped_merges) ? trace.skipped_merges : [];
    const noMergeCopy = Number(trace.merges) === 0 ? '合并规则上限为 0，本次保留基础符号序列。' : learned.length ? '已学习的规则均未命中这段输入；本次保留基础符号序列。' : '训练语料未产生可用的合并规则，本次保留基础符号序列。';
    $('bpe-step-number').textContent = String(app.index).padStart(2,'0');
    $('bpe-step-total').textContent = `/ ${String(Math.max(0,total - 1)).padStart(2,'0')}`;
    $('bpe-step-title').textContent = step.pair ? `合并 ${tokenText(step.pair)} → ${mergedText(step)}` : '初始序列';
    $('bpe-step-copy').textContent = !step.pair
      ? (final ? noMergeCopy : '这是切分起点。接下来按训练规则的顺序回放，只展示命中当前输入的合并。')
      : `应用训练顺序第 ${step.rank} 条规则：训练频次 ${step.training_count ?? '—'}，输入相邻命中 ${step.input_count ?? step.count ?? '—'} 次，实际替换 ${step.replacement_count ?? '—'} 次。${final ? '当前输入的回放已完成。' : ''}`;
    $('bpe-position').value = String(app.index); $('bpe-prev').disabled = app.index === 0; $('bpe-next').disabled = final; $('bpe-play').textContent = app.timer ? 'Ⅱ 暂停' : '▶ 播放';
    $('bpe-play').disabled = total <= 1;
    const mergedToken = mergedText(step);
    $('bpe-token-name').textContent = step.pair ? `${tokenText(step.pair)} → ${mergedToken}` : '字符级初始序列';
    $('bpe-caption').textContent = `已学 ${learned.length} 条规则 · 输入命中 ${applied.length} 条 · ${step.pair ? `训练顺序 #${step.rank}` : '初始状态'}`;
    const sequence = step.tokens || step.after_tokens || trace.tokens || [];
    const created = new Set(step.merge_positions_after || []);
    $('bpe-sequence').innerHTML = sequence.map((token,i) => `<span class="bpe-token ${created.has(i) ? 'new' : token.length > 1 ? 'existing' : ''}"><span>${esc(token)}</span><small>位置 ${i}</small></span>`).join('');
    const before = step.before_tokens || step.previous_tokens || step.tokens_before || (step.pair ? trace.steps[app.index - 1]?.tokens || [] : sequence); const after = step.after_tokens || sequence;
    const sourcePositions = new Set((step.merge_positions_before || []).flatMap(index => [index,index+1]));
    $('bpe-merge-flow').innerHTML = `<div class="bpe-flow-card"><small>${step.pair ? '合并前 · 橙色是待合并位置' : '基础符号'}</small><div class="bpe-flow-tokens">${tokenChips(before,sourcePositions,'pair')}</div><span>${before.length} 个位置</span></div><div class="bpe-flow-arrow">→</div><div class="bpe-flow-card bpe-flow-pair"><small>${step.pair ? `训练规则 #${step.rank}` : '等待应用规则'}</small><strong>${step.pair ? esc(tokenText(step.pair)) : '尚未合并'}</strong><span>${step.pair ? `输入命中 ${step.input_count ?? step.count} 次 · 替换 ${step.replacement_count} 次` : '规则顺序由训练语料决定'}</span></div><div class="bpe-flow-arrow">→</div><div class="bpe-flow-card bpe-flow-new"><small>${step.pair ? '合并后 · 青色是本步新位置' : '当前序列'}</small><div class="bpe-flow-tokens">${tokenChips(after,created,'created')}</div><span>${after.length} 个位置</span></div>`;
    const appliedByRank = new Map(applied.map(item => [item.rank,item]));
    const mergeRows = learned.map(item => {const hit=appliedByRank.get(item.rank);return `<tr class="${hit ? 'bpe-rule-hit' : 'bpe-rule-skip'} ${step.rank===item.rank?'selected':''}"><td>${hit ? `<button type="button" data-bpe-rank="${item.rank}" aria-label="查看第 ${item.rank} 条规则的合并">#${item.rank} ↗</button>` : `#${item.rank}`}</td><td>${esc(tokenText(item.pair))}</td><td>${item.training_count ?? item.count ?? '—'}</td><td>${hit?.input_count ?? 0}</td><td>${hit?.replacement_count ?? 0}</td><td><span class="bpe-rule-badge ${hit?'hit':'skip'}">${hit?`合并为 ${esc(mergedText(item))}`:'未命中 · 跳过'}</span></td></tr>`}).join('');
    $('bpe-merge-table').innerHTML = mergeRows || `<tr><td colspan="6">${esc(noMergeCopy)}可加载命中示例查看合并。</td></tr>`;
    $('bpe-initial-count').textContent = trace.initial_sequence_length ?? trace.initial_length ?? trace.initial_tokens?.length ?? '—'; $('bpe-initial-note').textContent = tokenText(trace.initial_tokens || []);
    $('bpe-merge-count').textContent = applied.length; $('bpe-vocab-size').textContent = trace.vocabulary_size ?? '—';
    $('bpe-merge-note').textContent = `已学 ${learned.length} 条规则 · 未命中 ${skipped.length} 条`;
    const unknown = trace.unknown_input_symbols || [];
    $('bpe-vocab-note').textContent = unknown.length ? `输入有 ${unknown.length} 种训练词表外基础符号；演示保留原字符` : '输入基础符号均在训练词表中';
    const initial = Number(trace.initial_sequence_length || trace.initial_length || trace.initial_tokens?.length || 0); const finalLength = Number(trace.final_sequence_length || trace.final_length || trace.tokens?.length || sequence.length || 0);
    $('bpe-final-count').textContent = finalLength || '—'; $('bpe-result-note').textContent = initial ? `基础符号 ${initial} → 最终 ${finalLength} 个位置` : '当前运行结果'; $('bpe-compression').textContent = initial ? `${(finalLength / initial * 100).toFixed(1)}%` : '—';
    $('bpe-evidence-title').textContent = step.pair ? `${tokenText(step.pair)} → ${mergedToken}` : '初始序列'; $('bpe-evidence-copy').textContent = step.pair ? `训练频次决定规则的学习顺序；输入命中是本次回放前的相邻次数。重叠命中会使实际替换数更少。长度 ${before.length} → ${after.length}。` : '这是基础符号起点，尚未应用规则；右侧是从固定训练语料学到的规则。';
    $('bpe-evidence-grid').innerHTML = `<div><b>训练顺序</b><strong>${step.pair ? `#${step.rank}` : '—'}</strong></div><div><b>训练频次</b><strong>${step.training_count ?? '—'}</strong></div><div><b>输入命中</b><strong>${step.input_count ?? '—'}</strong></div><div><b>实际替换</b><strong>${step.replacement_count ?? 0}</strong></div>`;
    const maxTrainingCount = Math.max(1,...learned.map(item => Number(item.training_count ?? item.count ?? 0)));
    $('bpe-pairs').innerHTML = learned.slice(0,10).map(item => { const count = Number(item.training_count ?? item.count ?? 0); const selected = item.rank === step.rank; const hit=appliedByRank.has(item.rank); return `<div class="bpe-pair-row ${selected ? 'selected' : ''}"><span>#${item.rank} ${esc(tokenText(item.pair))} <em>${hit?'命中':'跳过'}</em></span><div><i style="width:${Math.max(3,count / maxTrainingCount * 100)}%"></i></div><b>${count}</b></div>`; }).join('') || '<p>规则上限为 0，尚未学习合并规则。</p>';
    $('lesson-bpe-config').textContent = `已学 ${learned.length} 条规则 · 输入命中 ${applied.length} 条`;
    $('lesson-bpe-evidence').textContent = step.pair ? `训练规则 #${step.rank}：${tokenText(step.pair)}，训练频次 ${step.training_count}；输入命中 ${step.input_count} 次，替换 ${step.replacement_count} 次。` : '初始状态没有选中 pair。右侧列出规则学习顺序及训练频次；输入不重新决定规则顺序。';
    $('lesson-bpe-initial').textContent = trace.initial_sequence_length ?? trace.initial_length ?? trace.initial_tokens?.length ?? '—'; $('lesson-bpe-final').textContent = trace.final_sequence_length ?? trace.final_length ?? trace.tokens?.length ?? '—'; $('lesson-bpe-vocab').textContent = trace.vocabulary_size ?? '—';
    syncAgentControls();
  }
  async function run(text, merges) {
    const ticket=++app.runTicket;
    stop(); clearComparison(); invalidateAgent('正在读取新 trace；之前提交的证据已清除。'); app.trace=null; syncAgentControls(); if (!text.trim()) { $('bpe-error').hidden = false; $('bpe-error').textContent = '请输入一段文本'; return; }
    $('bpe-error').hidden = true; $('bpe-run').disabled = true;
    try { const response = await fetch('/api/bpe/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,merges:Number(merges)})}); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'BPE 运行失败'); if(ticket!==app.runTicket)return; app.trace = result; app.index = 0; $('bpe-position').max = String(Math.max(0,result.steps.length - 1)); clearComparison('选择规则上限后运行，结果将与上方当前配置并排比较。'); render(); $('bpe-agent-journal-status').textContent='trace 已就绪。先提交预测，再查看当前规则证据。'; } catch (error) { if(ticket!==app.runTicket)return; $('bpe-error').hidden = false; $('bpe-error').textContent = error.message; $('bpe-final-count').textContent = '运行失败'; } finally { if(ticket===app.runTicket){$('bpe-run').disabled = false;syncAgentControls()} }
  }
  $('bpe-run').addEventListener('click',()=>run($('bpe-text').value,$('bpe-merges').value)); $('bpe-example').addEventListener('click',()=>{ $('bpe-text').value='我买的，我买的，但是有点贵。'; run($('bpe-text').value,$('bpe-merges').value); });
  $('bpe-prev').addEventListener('click',()=>{ if (!app.trace) return; stop(); const next=Math.max(0,app.index-1);if(next!==app.index)invalidateAgent();app.index=next; render(); }); $('bpe-next').addEventListener('click',()=>{ if (!app.trace) return; stop(); const next=Math.min(app.trace.steps.length-1,app.index+1);if(next!==app.index)invalidateAgent();app.index=next; render(); }); $('bpe-position').addEventListener('input',event=>{ if (!app.trace) return; stop(); const next=Number(event.target.value);if(next!==app.index)invalidateAgent();app.index=next; render(); });
  $('bpe-merge-table').addEventListener('click',event=>{const button=event.target.closest('[data-bpe-rank]');if(!button||!app.trace)return;const next=app.trace.steps.findIndex(item=>item.rank===Number(button.dataset.bpeRank));if(next<0)return;stop();if(next!==app.index)invalidateAgent();app.index=next;render();document.getElementById('bpe-sequence').scrollIntoView({behavior:'smooth',block:'center'})});
  $('bpe-play').addEventListener('click',()=>{ if (!app.trace) return; if (app.timer) { stop(); render(); return; } if (app.index >= app.trace.steps.length - 1) { invalidateAgent(); app.index = 0; } app.timer=setInterval(()=>{ if (app.index >= app.trace.steps.length - 1) { stop(); render(); return; } invalidateAgent(); app.index++; render(); },1000); render(); });
  $('bpe-compare-run').addEventListener('click',async()=>{
    if (!traceReady()) return;
    const current = app.trace, button = $('bpe-compare-run'), status = $('bpe-compare-status'), results = $('bpe-compare-results');
    const ticket=++app.compareTicket, compareMerges=Number($('bpe-compare-merges').value);
    button.disabled = true; status.textContent = '正在固定语料和输入，比较另一规则上限…'; results.hidden = true;
    try {
      const response = await fetch('/api/bpe/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:current.text,merges:compareMerges})});
      const compare = await response.json();
      if (!response.ok) throw new Error(compare.error || '对照失败');
      if(ticket!==app.compareTicket||app.trace!==current||!traceReady()||Number($('bpe-compare-merges').value)!==compareMerges)return;
      const column = (label, trace) => `<div><small>${label} · 规则上限 ${trace.merges}</small><strong>已学 ${trace.learned_merges?.length ?? 0} 条 · 输入命中 ${trace.applied_merges?.length ?? 0} 条</strong><b>最终 ${trace.final_sequence_length} 个词元</b><span>训练词表 ${trace.vocabulary_size} 项 · 输入实际使用 ${trace.input_vocabulary_size} 种符号</span></div>`;
      results.innerHTML = `${column('当前配置',current)}${column('对照配置',compare)}<p>训练语料、输入文本、学习算法和并列处理顺序保持一致；本次只改变规则数量上限。训练词表累计所有基础符号和已学子词，输入长度仅在新规则命中时变化。</p>`;
      results.hidden = false; status.textContent = '对照完成。';
    } catch (error) { if(ticket===app.compareTicket)status.textContent = error.message; }
    finally { if(ticket===app.compareTicket)button.disabled = !traceReady(); }
  });
  document.querySelectorAll('[data-bpe-jump]').forEach(button=>button.addEventListener('click',()=>document.getElementById(button.dataset.bpeJump)?.scrollIntoView({behavior:'smooth',block:'start'})));
  document.querySelectorAll('[data-bpe-lesson]').forEach(button=>button.addEventListener('click',()=>selectAgentLesson(button.dataset.bpeLesson)));
  document.querySelectorAll('[data-bpe-agent-prompt]').forEach(button=>button.addEventListener('click',()=>{$('bpe-agent-question').value=button.dataset.bpeAgentPrompt;$('bpe-agent-question').focus()}));
  $('bpe-agent-hypothesis').addEventListener('input',()=>{app.agentEvidence=null;$('bpe-agent-save').disabled=true;$('bpe-agent-journal-result').textContent='';$('bpe-agent-evidence').textContent='预测已修改，请重新提交后读取证据。';$('bpe-agent-journal-status').textContent='先预测，再读取当前规则的本地统计。'});
  $('bpe-agent-inspect').addEventListener('click',()=>{const hypothesis=$('bpe-agent-hypothesis').value.trim();if(hypothesis.length<8){$('bpe-agent-journal-status').textContent='请写下至少 8 个字符的预测或待验证问题。';$('bpe-agent-hypothesis').focus();return}const snapshot=selectedEvidence();if(!snapshot){$('bpe-agent-journal-status').textContent='当前 trace 尚无可用证据，请重新运行。';return}app.agentEvidence={snapshot,index:app.index,lesson:app.lesson};app.hypothesis=hypothesis;renderAgentEvidence(snapshot);$('bpe-agent-save').disabled=false;$('bpe-agent-journal-status').textContent='本地证据已读取。结合具体数值解释你的预测。'});
  $('bpe-agent-save').addEventListener('click',saveReflection);
  $('bpe-agent-form').addEventListener('submit',event=>{event.preventDefault();sendAgent($('bpe-agent-question').value)});
  $('bpe-agent-question').addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();sendAgent(event.target.value)}});
  $('bpe-text').addEventListener('input',()=>{cancelPendingRun();invalidateAgent('输入文本已修改，重新运行后再读取证据。');clearComparison()});
  $('bpe-merges').addEventListener('change',()=>{cancelPendingRun();invalidateAgent('训练规则上限已修改，重新运行后再读取证据。');clearComparison()});
  $('bpe-compare-merges').addEventListener('change',()=>clearComparison());
  window.addEventListener('beforeunload',stop);
  renderJournal();selectAgentLesson('merges');loadAgentStatus();
  run($('bpe-text').value,$('bpe-merges').value);
})();
