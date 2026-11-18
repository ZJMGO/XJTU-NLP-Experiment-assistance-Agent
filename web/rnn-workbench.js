(() => {
  const $ = id => document.getElementById(id);
  if (!$('rnn-lesson')) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const num = (value, places = 3) => finite(value) ? Number(value).toFixed(places) : '未记录';
  const pct = value => finite(value) ? `${(Number(value) * 100).toFixed(1)}%` : '未记录';
  const norm = values => Math.hypot(...values);
  const text = (id, value) => { if ($(id)) $(id).textContent = value; };
  const versionName = run => Number(run) === 0 ? '初始版本 · 0' : `训练版本 · ${run}`;
  const state = {view:null, key:'', lesson:'recurrence', session:null, configured:false, chat:0, inspect:0,
    chatting:false, training:false, comparing:false, meta:null, evidence:null, exercise:'recurrence', exerciseTicket:0, generation:0};
  const lessons = {
    encoding: {goal:'核对当前词元、词表 ID 和查出的 24 维词向量。',
      prediction:'这个词元的 ID 表示什么？相同 ID 在不同位置，查出的词向量会变化吗？',
      reflection:'用当前词元、ID 或向量的一处数值支持你的解释。',
      checklist:['ID 是词表行号，不是情感分数。','本模型只有词向量查表，不加入位置向量。','未知词映射到 <UNK>；检查当前输入是否发生截断。']},
    recurrence: {goal:'跟踪同一时间步的两条线性路径，验证 tanh 更新。',
      prediction:'前一隐藏状态和当前输入将怎样组合？新状态会等于前一状态吗？',
      reflection:'选一个维度，用输入项、状态项和 tanh 后数值说明你的判断。',
      checklist:['第一个时间步的前一隐藏状态为零。','两条线性项各自包含偏置，先相加再做 tanh。','范数与距离描述数值变化，不能单独证明某个字导致分类。']},
    classification: {goal:'区分当前观察位置和真正参与整句分类的最后有效状态。',
      prediction:'分类器读取当前状态，还是最后一个有效词元的状态？后面的 PAD 会参与吗？',
      reflection:'核对读出位置和三类概率，再解释最后有效状态的作用。',
      checklist:['索引从 0 开始：读出位置是有效长度减一。','图中的前缀读出只用于观察；页面结论来自完整句子的最后有效状态。','较高概率不等于对某个词的因果解释。']},
  };

  async function request(path, payload) {
    const response = await fetch(path, payload === undefined ? undefined : {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '请求失败，请重试。');
    return result;
  }
  const metricGrid = rows => `<div class="rnn-metric-grid">${rows.map(([label,value,note='']) =>
    `<div class="rnn-metric"><small>${esc(label)}</small><strong>${esc(value)}</strong>${note ? `<span>${esc(note)}</span>` : ''}</div>`).join('')}</div>`;
  function probabilities(labels, values) {
    return `<div class="rnn-probability-list">${labels.map((label,i) => `<div><span>${esc(label)}</span><meter min="0" max="1" value="${Math.max(0,Math.min(1,Number(values[i]) || 0))}" aria-label="${esc(label)}概率">${pct(values[i])}</meter><b>${pct(values[i])}</b></div>`).join('')}</div>`;
  }
  function outcome(result, title) {
    const labels = result.labels || state.meta?.labels || ['正向','中性','负向'];
    const values = result.probabilities;
    const best = values.indexOf(Math.max(...values));
    return `<article class="rnn-outcome-card"><small>${esc(title)}</small>${result.text ? `<p>${esc(result.text)}</p>` : ''}<h4>${esc(labels[best])} · ${pct(values[best])}</h4>${probabilities(labels,values)}${result.unknown_tokens ? `<p class="rnn-note">词表外词元：${result.unknown_tokens}</p>` : ''}</article>`;
  }
  function message(role, content) {
    const node = document.createElement('div'); node.className = `agent-message ${role}`;
    const label = document.createElement('small'); label.textContent = role === 'user' ? '你' : 'NLP WhyLab Agent';
    const body = document.createElement('div'); body.className = 'agent-message-body';
    for (const line of String(content).split(/\n+/).filter(Boolean)) {
      const p = document.createElement('p'); p.textContent = line; body.appendChild(p);
    }
    node.append(label,body); $('agent-thread').appendChild(node);
    $('agent-thread').scrollTop = $('agent-thread').scrollHeight;
  }
  function syncControls() {
    $('agent-send').disabled = !state.configured || !state.view || state.chatting || state.training;
    $('agent-inspect').disabled = !state.view || state.training;
    $('rnn-train').disabled = state.training || state.comparing;
    $('rnn-compare').disabled = state.training || state.comparing;
    $('rnn-version-compare').disabled = state.training || state.comparing || (state.meta?.experiments.length || 0) < 2;
  }
  function resetEvidence(reason, clearWriting = false) {
    state.evidence = null; state.inspect++; state.chat++; state.chatting = false; state.session = null;
    $('agent-save-reflection').disabled = true;
    text('agent-evidence-body', reason); text('agent-journal-status','先预测，再读取当前运行的实验依据。');
    text('agent-journal-result','');
    if (clearWriting) { $('agent-hypothesis').value = ''; $('agent-reflection').value = ''; }
  }
  function selectLesson(lesson) {
    state.lesson = lesson;
    const info = lessons[lesson];
    text('agent-lesson-goal',info.goal); text('agent-hypothesis-prompt',info.prediction);
    text('agent-reflection-prompt',info.reflection);
    $('agent-checklist').replaceChildren(...info.checklist.map(line => {const li = document.createElement('li');li.textContent=line;return li;}));
    document.querySelectorAll('[data-rnn-lesson]').forEach(button => {
      const active = button.dataset.rnnLesson === lesson;
      button.classList.toggle('active',active); button.setAttribute('aria-pressed',String(active));
    });
    resetEvidence('围绕当前词元写下预测，再查看真实数值。',true); syncControls();
  }

  function updateView(detail) {
    if (!detail?.trace?.steps?.length || state.training) return;
    const {trace,query} = detail;
    const key = JSON.stringify([trace.text,trace.model_run,query]);
    const previous = state.view;
    if (state.key !== key) resetEvidence('观察位置或模型版本已变化，请为当前词元重新读取证据。');
    if (previous && (previous.trace.text !== trace.text || previous.trace.model_run !== trace.model_run)) {
      state.generation++; $('agent-thread').replaceChildren();
      message('assistant','已切换输入或权重。接下来读取的证据将来自这次 RNN 运行。');
    }
    state.view = detail; state.key = key;
    const step = trace.steps[query];
    text('rnn-live-text',trace.text); text('rnn-live-token',step.token); text('rnn-live-id',step.token_id);
    text('rnn-live-position',`${query} / ${trace.steps.length - 1}`); text('rnn-live-hidden',num(norm(step.hidden)));
    text('rnn-live-input-norm',num(norm(step.input_linear))); text('rnn-live-state-norm',num(norm(step.state_linear)));
    text('rnn-live-update',num(norm(step.hidden.map((value,i) => value - step.previous_hidden[i]))));
    text('rnn-live-formula',`第 0 维：tanh(${num(step.input_linear[0],4)} + ${num(step.state_linear[0],4)}) ≈ ${num(step.hidden[0],4)}`);
    $('rnn-live-probabilities').innerHTML = probabilities(trace.labels,trace.probabilities);
    text('rnn-model-version',`${versionName(trace.model_run)} · ${trace.steps.length} 个有效词元${trace.truncated ? ` · 原文 ${trace.original_tokens} 个，已截断` : ''}`);
    syncControls();
  }
  document.addEventListener('nlp-rnn-view',event => updateView(event.detail));
  document.addEventListener('nlp-rnn-run-start',() => {
    state.view = null; state.key = ''; state.generation++;
    resetEvidence('正在切换运行；旧输入的证据已清除。');
    for (const id of ['rnn-live-text','rnn-live-token','rnn-live-id','rnn-live-position','rnn-live-hidden','rnn-live-input-norm','rnn-live-state-norm','rnn-live-update','rnn-live-formula']) text(id,'等待新运行');
    text('rnn-live-probabilities','等待新运行'); text('rnn-model-version','等待新运行'); syncControls();
  });
  function jump(index, snapshot = state.view) {
    if (!snapshot || !window.showRNNToken?.(index,snapshot.trace.text,snapshot.trace.model_run)) return;
    $('sequence-model-visual').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'});
  }
  document.querySelectorAll('[data-rnn-jump]').forEach(button => button.addEventListener('click',() => {
    if (state.view) jump(button.dataset.rnnJump === 'last' ? state.view.trace.steps.length - 1 : state.view.query);
  }));
  document.querySelectorAll('[data-rnn-lesson]').forEach(button => button.addEventListener('click',() => selectLesson(button.dataset.rnnLesson)));
  document.querySelectorAll('[data-rnn-prompt]').forEach(button => button.addEventListener('click',() => {
    $('agent-question').value=button.dataset.rnnPrompt; $('agent-question').focus();
  }));
  for (const id of ['agent-hypothesis','agent-question','agent-reflection']) $(id).addEventListener('focus',() => window.pauseRNN?.());

  function renderEvidence(data) {
    if (data.experiment === 'rnn_input_comparison') {
      $('agent-evidence-body').innerHTML = metricGrid([
        ['比较位置',data.first.selection.query_index],['相同词元 ID',data.comparison.same_token_id ? '是' : '否'],
        ['词向量距离',num(data.comparison.embedding_distance)],['隐藏状态距离',num(data.comparison.hidden_distance)]]) + `<p class="evidence-note">${esc(data.scope)}</p>`;
      return;
    }
    if (data.model === 'rnn' && data.history) {
      const last = data.history.at(-1) || {};
      $('agent-evidence-body').innerHTML = metricGrid([['当前权重',versionName(data.current_run)],['训练轮数',data.checkpoint.epochs],['验证准确率',pct(last.valid_accuracy)],['验证 Macro-F1',pct(last.macro_f1)]]) + '<p class="evidence-note">训练记录来自已保存权重，读取不会启动新训练。</p>';
      return;
    }
    if (data.experiment !== 'rnn_recurrence') return;
    const s=data.selection,v=data.vectors;
    const rows = state.lesson === 'encoding' ? [['当前词元',s.query_token],['词表 ID',s.token_id],['词向量维度',v.embedding.length],['词表外词元',data.input.unknown_token_count]] :
      state.lesson === 'classification' ? [['整句预测',data.prediction.label],['实际读出位置',data.prediction.readout_index],['当前观察位置',s.query_index],['当前就是读出位置',s.is_classifier_readout ? '是' : '否']] :
      [['输入项范数',num(norm(v.input_linear))],['状态项范数',num(norm(v.state_linear))],['新状态范数',num(v.hidden_norm)],['相邻状态距离',num(v.hidden_update_distance)]];
    const vectorRows = [['词向量 xₜ',v.embedding],['前一状态 hₜ₋₁',v.previous_hidden],['输入线性项',v.input_linear],['状态线性项',v.state_linear],['新状态 hₜ',v.hidden]];
    $('agent-evidence-body').innerHTML = `<p class="evidence-input">${esc(versionName(data.run.id))} · 位置 ${s.query_index}「${esc(s.query_token)}」</p>${metricGrid(rows)}
      <div class="evidence-vectors">第 0 维：tanh(${num(v.input_linear[0],4)} + ${num(v.state_linear[0],4)}) ≈ ${num(v.hidden[0],4)}<br>与前向状态最大舍入差：${num(v.reconstruction_max_abs_error,4)}</div>
      <details class="rnn-vector-details"><summary>展开向量证据 · 前 6 / ${v.dimension} 维</summary><div class="rnn-table-wrap"><table><thead><tr><th scope="col">分量</th>${Array.from({length:6},(_,i)=>`<th scope="col">${i}</th>`).join('')}</tr></thead><tbody>${vectorRows.map(([label,values])=>`<tr><th scope="row">${label}</th>${values.slice(0,6).map(value=>`<td>${num(value,4)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
      ${state.lesson === 'classification' ? probabilities(Object.keys(data.prediction.probabilities),Object.values(data.prediction.probabilities)) : ''}
      <p class="evidence-note">${esc(data.scope)}${data.input.truncated ? ' 原输入超过 48 个词元，本次已截断。' : ''}</p><button type="button" class="rnn-evidence-jump">定位这个时间步 ↗</button>`;
    const snapshot=state.view;
    $('agent-evidence-body').querySelector('.rnn-evidence-jump').addEventListener('click',()=>jump(s.query_index,snapshot));
  }
  $('agent-inspect').addEventListener('click',async()=>{
    if (!state.view) return;
    if ($('agent-hypothesis').value.trim().length<8) {text('agent-journal-status','先写下至少 8 个字符的预测或待验证问题。');$('agent-hypothesis').focus();return;}
    const snapshot=state.view,key=state.key,lesson=state.lesson,hypothesis=$('agent-hypothesis').value.trim(),ticket=++state.inspect;
    $('agent-inspect').disabled=true; text('agent-journal-status','预测已记录，正在读取真实 RNN 轨迹…');
    try {
      const data=await request('/api/rnn/evidence',{text:snapshot.trace.text,query_index:snapshot.query,lesson});
      if (ticket!==state.inspect || key!==state.key || lesson!==state.lesson) return;
      if (data.run.id!==snapshot.trace.model_run) throw Error('模型版本已更新，请先重新运行上方文本。');
      state.evidence={data,key,hypothesis}; renderEvidence(data);
      $('agent-save-reflection').disabled=false; text('agent-journal-status','证据已读取。结合具体数值解释你的观察。');
    } catch(error) {if(ticket===state.inspect) {text('agent-evidence-body',error.message);text('agent-journal-status','本次未取得证据，可重试。');}}
    finally {if(ticket===state.inspect) syncControls();}
  });
  $('agent-hypothesis').addEventListener('input',()=>{
    state.evidence=null; state.inspect++;
    $('agent-save-reflection').disabled=true;
    text('agent-evidence-body','预测已修改，请重新提交后读取证据。');
    text('agent-journal-status','先预测，再读取当前运行的实验依据。');
    text('agent-journal-result',''); syncControls();
  });
  async function send(question) {
    question=question.trim();
    if(!question || !state.view || !state.configured || state.chatting) return;
    const key=state.key,snapshot=state.view,lesson=state.lesson,ticket=++state.chat;
    state.chatting=true; syncControls(); message('user',question); $('agent-question').value='';
    try {
      const result=await request('/api/rnn/agent',{text:snapshot.trace.text,query_index:snapshot.query,lesson,message:question,session_id:state.session});
      if(ticket!==state.chat || key!==state.key) return;
      const initial=result.evidence?.find(item=>item.result?.experiment==='rnn_recurrence')?.result;
      if(initial && initial.run.id!==snapshot.trace.model_run) throw Error('模型版本已变化，请重新运行后继续。');
      state.session=result.session_id; message('assistant',result.reply);
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
      // Keep the student's revealed experiment stable; chat evidence is labelled separately.
      if(!state.evidence && result.evidence?.length) renderEvidence(result.evidence.at(-1).result);
    } catch(error) {if(ticket===state.chat) message('assistant',error.message);}
    finally {if(ticket===state.chat) {state.chatting=false;syncControls();}}
  }
  $('agent-form').addEventListener('submit',event=>{event.preventDefault();send($('agent-question').value);});
  $('agent-question').addEventListener('keydown',event=>{if(event.key==='Enter' && (event.ctrlKey || event.metaKey)) {event.preventDefault();send(event.target.value);}});
  $('agent-save-reflection').addEventListener('click',()=>{
    if(!state.evidence || state.evidence.key!==state.key) return;
    const explanation=$('agent-reflection').value.trim();
    if(explanation.length<12) {text('agent-journal-result','请写下至少 12 个字符，并指出一处具体数值。');return;}
    text('agent-journal-result','预测和解释已记录在当前页面。');
    if(state.configured) send(`实验主题：${state.lesson}。我的预测：${state.evidence.hypothesis}\n观察后的解释：${explanation}\n请指出最需要核查的一点，给一个提示。`);
  });

  async function compareInputs() {
    const hypothesis=$('rnn-hypothesis').value.trim(),a=$('rnn-text-a').value.trim(),b=$('rnn-text-b').value.trim();
    if(hypothesis.length<8 || !a || !b) {text('rnn-probe-status','请填写两条中文文本，并先写下至少 8 个字符的预测。');return;}
    state.comparing=true; syncControls(); const generation=state.generation;
    text('rnn-probe-status','正在同一版本上运行两条文本…'); $('rnn-probe-result').replaceChildren();
    for(const id of ['rnn-text-a','rnn-text-b','rnn-hypothesis']) $(id).disabled=true;
    try {
      const [first,second]=await Promise.all([request('/api/rnn/trace',{text:a}),request('/api/rnn/trace',{text:b})]);
      if(first.model_run!==second.model_run || state.training) throw Error('对照期间权重发生变化，请重试。');
      const delta=first.labels.map((label,i)=>`${label} ${((second.probabilities[i]-first.probabilities[i])*100).toFixed(1)} 个百分点`).join('；');
      $('rnn-probe-result').innerHTML=`<p class="rnn-note">${esc(versionName(first.model_run))} · 运行前预测：${esc(hypothesis)}</p><div class="rnn-result-grid">${outcome(first,`输入 A · ${first.steps.length} 个有效词元`)}${outcome(second,`输入 B · ${second.steps.length} 个有效词元`)}</div><p class="rnn-note">概率变化 B − A：${esc(delta)}</p><p class="rnn-note">${first.truncated||second.truncated?'至少一条输入被截断到 48 个词元。':''}不同长度的句末状态对应不同时间步；多处文本变化不能归因于单个词。${generation!==state.generation?'上方观察文本已改变，本结果仍对应这里列出的 A / B 文本。':''}</p>`;
      text('rnn-probe-status','完成。核对三类概率，再写下自己的解释。');
    } catch(error) {text('rnn-probe-status',error.message);}
    finally {state.comparing=false;for(const id of ['rnn-text-a','rnn-text-b','rnn-hypothesis']) $(id).disabled=false;syncControls();}
  }
  $('rnn-compare').addEventListener('click',compareInputs);
  for(const id of ['rnn-text-a','rnn-text-b','rnn-hypothesis']) $(id).addEventListener('input',()=>{ $('rnn-probe-result').replaceChildren();text('rnn-probe-status','输入或预测已修改，请重新运行对照。');});

  function chart(rows,key,title,asPercent) {
    const values=rows.map(row=>row[key]).filter(finite).map(Number);
    if(!values.length) return `<article class="rnn-chart"><h4>${title}</h4><p>当前版本未记录此项。</p></article>`;
    const ceiling=asPercent ? 1 : Math.max(...values)*1.1 || 1;
    const x=i=>48+(rows.length===1?236:i*472/(rows.length-1));
    const y=value=>145-112*Number(value)/ceiling;
    const format=asPercent?pct:num;
    return `<article class="rnn-chart"><h4>${title}</h4><svg viewBox="0 0 560 185" role="img" aria-label="${title}逐轮变化；横轴轮次，纵轴 0 至 ${format(ceiling)}"><line x1="48" y1="145" x2="528" y2="145"/><line x1="48" y1="28" x2="48" y2="145"/><text x="4" y="35">${format(ceiling)}</text><text x="24" y="148">0</text><polyline points="${rows.map((row,i)=>`${x(i)},${y(row[key])}`).join(' ')}"/>${rows.map((row,i)=>`<circle cx="${x(i)}" cy="${y(row[key])}" r="4"><title>第 ${row.epoch} 轮：${format(row[key])}</title></circle><text x="${x(i)}" y="165" text-anchor="middle">${row.epoch}</text>`).join('')}</svg><small>横轴：轮次；${asPercent?'纵轴：0–100%':'纵轴：训练损失，独立缩放'}</small></article>`;
  }
  function renderTraining(meta) {
    state.meta=meta;
    const rows=meta.history,last=rows.at(-1)||{},run=meta.experiments.find(item=>item.run===meta.current_run);
    $('rnn-training-content').innerHTML=`${metricGrid([['当前权重',versionName(meta.current_run)],['训练准确率',pct(last.train_accuracy)],['验证准确率',pct(last.valid_accuracy)],['验证 Macro-F1',pct(last.macro_f1)]])}<p class="rnn-note">${run.epochs} 轮 · Batch ${run.batch_size} · 学习率 ${run.learning_rate} · 初始化种子 ${run.init_seed} · 24 维隐藏状态</p><div class="rnn-chart-grid">${chart(rows,'train_loss','训练损失',false)}${chart(rows,'valid_accuracy','验证准确率',true)}</div><div class="rnn-table-wrap"><table><caption>当前权重的逐轮真实训练记录</caption><thead><tr><th scope="col">轮次</th><th scope="col">训练损失</th><th scope="col">训练准确率</th><th scope="col">验证准确率</th><th scope="col">验证 Macro-F1</th></tr></thead><tbody>${rows.map(row=>`<tr><th scope="row">${row.epoch}</th><td>${num(row.train_loss,4)}</td><td>${pct(row.train_accuracy)}</td><td>${pct(row.valid_accuracy)}</td><td>${pct(row.macro_f1)}</td></tr>`).join('')}</tbody></table></div>${last.confusion ? `<div class="rnn-table-wrap"><table><caption>末轮验证混淆矩阵 · 行：真实类别；列：预测类别</caption><thead><tr><th scope="col">真实 / 预测</th>${meta.labels.map(label=>`<th scope="col">${esc(label)}</th>`).join('')}</tr></thead><tbody>${last.confusion.map((row,i)=>`<tr><th scope="row">${esc(meta.labels[i])}</th>${row.map(value=>`<td>${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}<p class="rnn-note">${meta.current_run===0?'初始权重未保存训练准确率，显示为“未记录”；其余指标来自 checkpoint，Macro-F1 由已保存混淆矩阵计算。':'这次训练从头初始化，使用固定的 1,920 / 480 条训练与验证划分；保存后上图和 Agent 自动使用当前账号的新权重。'}</p>`;
    const ordered=[...meta.experiments].sort((a,b)=>a.run-b.run);
    for(const id of ['rnn-run-a','rnn-run-b']) {
      $(id).replaceChildren(...ordered.map(record=>{const option=document.createElement('option');option.value=record.run;option.textContent=`${versionName(record.run)} · ${record.epochs}轮 / lr ${record.learning_rate}`;return option;}));
      $(id).disabled=ordered.length<2;
    }
    $('rnn-run-a').value=String(ordered[Math.max(0,ordered.length-2)].run); $('rnn-run-b').value=String(ordered.at(-1).run);
    text('rnn-version-status',ordered.length<2?'完成一次训练后，可将新版本与初始版本作真实对照。':`已有 ${ordered.length} 个可回放版本；选择两版，只改变一个训练条件。`);
    syncControls();
  }
  async function loadMeta() {
    const generation=state.generation;
    try {const meta=await request('/api/rnn/meta'); if(state.training || generation!==state.generation && state.meta) return; renderTraining(meta);text('rnn-training-status','已读取当前账号 RNN 权重的真实训练记录。');}
    catch(error) {text('rnn-training-status',`训练记录读取失败：${error.message}。可刷新页面重试。`);}
  }
  $('rnn-train').addEventListener('click',async()=>{
    if(state.training || state.comparing) return;
    const source=$('rnn-text').value;
    window.pauseRNN?.(); state.training=true; state.view=null; state.key=''; state.generation++;
    resetEvidence('正在训练 RNN。完成后将重新运行文本，旧权重的证据已清除。');
    $('rnn-probe-result').replaceChildren(); $('rnn-version-results').replaceChildren();
    const ids=['rnn-epochs','rnn-batch','rnn-lr','rnn-seed','rnn-run','rnn-example','rnn-text'];
    const payload={epochs:Number($('rnn-epochs').value),batch_size:Number($('rnn-batch').value),learning_rate:Number($('rnn-lr').value),init_seed:Number($('rnn-seed').value)};
    ids.forEach(id=>$(id).disabled=true); syncControls();
    const started=Date.now();
    const tick=()=>text('rnn-training-status',`CPU 正在训练 ${payload.epochs} 轮 · 已用 ${Math.floor((Date.now()-started)/1000)} 秒；完成后保存本账号的新版本。`);
    tick(); const timer=setInterval(tick,1000);
    let status='';
    try {const result=await request('/api/rnn/train',payload);renderTraining(result);status=`训练完成，已保存${versionName(result.current_run)}。上图正在读取新权重。`;}
    catch(error) {status=`训练未完成：${error.message}。已保存权重保持可用。`;}
    finally {
      clearInterval(timer); state.training=false;ids.forEach(id=>$(id).disabled=false);syncControls();text('rnn-training-status',status);
      await window.runRNNText?.(source);
      if(state.view) text('rnn-training-status',status.replace('上图正在读取新权重。','上图与证据实验已使用新权重。'));
    }
  });
  const paramNames={epochs:'训练轮数',learning_rate:'学习率',batch_size:'Batch size',init_seed:'初始化种子'};
  $('rnn-version-compare').addEventListener('click',async()=>{
    if($('rnn-version-hypothesis').value.trim().length<8) {text('rnn-version-status','先写下至少 8 个字符的假设，再读取版本对照。');return;}
    const a=Number($('rnn-run-a').value),b=Number($('rnn-run-b').value),hypothesis=$('rnn-version-hypothesis').value.trim();
    const replayText=state.view?.trace.text;
    state.comparing=true;syncControls();text('rnn-version-status','正在读取两版权重的真实指标与同句回放…');
    for(const id of ['rnn-run-a','rnn-run-b','rnn-version-hypothesis']) $(id).disabled=true;
    $('rnn-version-results').replaceChildren();
    try {
      const data=await request('/api/rnn/compare',{run_a:a,run_b:b,text:replayText});
      const rows=data.metrics.map(item=>`<tr><th scope="row">${esc(item.label)}</th><td>${item.key==='train_loss'?num(item.a,4):pct(item.a)}</td><td>${item.key==='train_loss'?num(item.b,4):pct(item.b)}</td><td>${finite(item.delta)?(item.key==='train_loss'?`${Number(item.delta)>0?'+':''}${num(item.delta,4)}`:`${item.delta>0?'+':''}${(item.delta*100).toFixed(1)} 个百分点`):'未记录'}</td></tr>`).join('');
      $('rnn-version-results').innerHTML=`<p class="rnn-note">运行前假设：${esc(hypothesis)}</p><div class="rnn-table-wrap"><table><caption>训练版本 ${a} 与 ${b} · 指标差为 B − A</caption><thead><tr><th scope="col">指标</th><th scope="col">版本 A · ${a}</th><th scope="col">版本 B · ${b}</th><th scope="col">差值</th></tr></thead><tbody>${rows}</tbody></table></div><p class="rnn-note">改变的参数：${data.changed_parameters.map(key=>`${paramNames[key]} ${data.a[key]} → ${data.b[key]}`).map(esc).join('；')||'无；可用于同设置的重复实验'}。${data.changed_parameters.length>1?'存在多个变量变化，不能把差异归因于单一参数。':''}</p>${data.replay?`<p class="rnn-note">同句回放：「${esc(data.replay.text)}」${data.replay.truncated?' · 已截断到 48 个词元':''}</p><div class="rnn-result-grid">${outcome(data.replay.a,`版本 A · ${a}`)}${outcome(data.replay.b,`版本 B · ${b}`)}</div><p class="rnn-note">句末隐藏状态的 L2 距离：${num(data.replay.final_hidden_l2_delta,4)}；回放不改变当前使用的权重。</p>`:''}<p class="rnn-note">${esc(data.scope)}</p>`;
      text('rnn-version-status','对照完成。先核对改变了哪些参数，再判断证据是否支持假设。');
    } catch(error) {text('rnn-version-status',error.message);}
    finally {state.comparing=false;for(const id of ['rnn-run-a','rnn-run-b','rnn-version-hypothesis']) $(id).disabled=false;syncControls();}
  });
  for(const id of ['rnn-run-a','rnn-run-b','rnn-version-hypothesis']) $(id).addEventListener('input',()=>{$('rnn-version-results').replaceChildren();text('rnn-version-status','条件已改变，请重新读取对照。');});

  const exercises={
    input:{title:'01 · 输入的线性路径',copy:'将当前词向量映射到隐藏维度，并加入输入偏置。',given:'x：[batch, embedding]；w_ih：[hidden, embedding]；b_ih：[hidden]。',line:'input_linear = ______'},
    recurrence:{title:'02 · 递归状态更新',copy:'输入项和状态项都已包含各自偏置。先相加，再应用 tanh。',given:'input_linear、state_linear：[batch, hidden]。可使用 torch.tanh(...) 或张量 .tanh()。',line:'hidden = ______'},
    readout:{title:'03 · 最后有效状态',copy:'为每条输入选择最后一个有效时间步，排除序列尾部的 PAD。',given:'states：[batch, time, hidden]；lengths：[batch]；batch_indices：[0, 1, …]。',line:'last = ______'},
  };
  function selectExercise(module) {
    state.exercise=module;state.exerciseTicket++;
    const item=exercises[module];
    text('rnn-practice-title',item.title);text('rnn-practice-copy',item.copy);text('rnn-practice-given',item.given);text('rnn-practice-line',item.line);
    $('rnn-practice-answer').value=''; text('rnn-practice-result','填写一个表达式，用两组固定张量检查形状与数值。');
    document.querySelectorAll('[data-rnn-exercise]').forEach(button=>{const active=button.dataset.rnnExercise===module;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
  }
  document.querySelectorAll('[data-rnn-exercise]').forEach(button=>button.addEventListener('click',()=>selectExercise(button.dataset.rnnExercise)));
  $('rnn-practice-check').addEventListener('click',async()=>{
    const module=state.exercise,expression=$('rnn-practice-answer').value,ticket=++state.exerciseTicket;
    $('rnn-practice-check').disabled=true;
    try {
      const result=await request('/api/rnn/practice/check',{module,expression});
      if(ticket!==state.exerciseTicket) return;
      $('rnn-practice-result').innerHTML=`<div class="${result.correct?'rnn-success':'rnn-error-note'}">${esc(result.message)}</div><p class="rnn-note">${esc(result.hint)}</p>${result.evidence.length?`<p class="rnn-note">已核对：${result.evidence.map(item=>`第 ${item.case} 组 [${item.shape.join(' × ')}]`).join('；')}</p>`:''}`;
    } catch(error) {if(ticket===state.exerciseTicket) text('rnn-practice-result',error.message);}
    finally {$('rnn-practice-check').disabled=false;}
  });
  $('rnn-practice-answer').addEventListener('input',()=>{state.exerciseTicket++;text('rnn-practice-result','答案已修改，请重新检查。');});
  selectLesson('recurrence');selectExercise('recurrence');
  const initial=window.getRNNView?.();if(initial?.trace) updateView(initial);
  loadMeta();
  request('/api/agent/status').then(status=>{
    state.configured=Boolean(status.configured);
    text('agent-status',state.configured?'模型已接入 · RNN 实验指导':'对话模型未配置 · 本地证据实验可用');
    $('agent-status').classList.toggle('offline',!state.configured);syncControls();
  }).catch(error=>{text('agent-status',`对话状态读取失败：${error.message}`);syncControls();});
})();
