(() => {
  const $ = id => document.getElementById(id);
  const app = {trace:null, index:0, timer:null};
  const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const stop = () => { if (app.timer) { clearInterval(app.timer); app.timer = null; } };
  const tokenText = value => Array.isArray(value) ? value.join(' · ') : String(value ?? '');
  const mergedText = step => step?.merged_token || (Array.isArray(step?.pair) ? step.pair.join('') : '');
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
    $('bpe-sequence').innerHTML = sequence.map((token,i) => `<span class="bpe-token ${step.merged_token === token ? 'new' : ''}"><span>${esc(token)}</span><small>位置 ${i}</small></span>`).join('');
    const before = step.before_tokens || step.previous_tokens || step.tokens_before || (!step.pair ? sequence : []); const after = step.after_tokens || sequence;
    $('bpe-merge-flow').innerHTML = `<div class="bpe-flow-card"><small>${step.pair ? '合并前' : '基础符号'}</small><strong>${esc(tokenText(before))}</strong><span>${before.length} 个位置</span></div><div class="bpe-flow-arrow">→</div><div class="bpe-flow-card bpe-flow-pair"><small>${step.pair ? `训练规则 #${step.rank}` : '等待应用规则'}</small><strong>${step.pair ? esc(tokenText(step.pair)) : '尚未合并'}</strong><span>${step.pair ? `输入命中 ${step.input_count ?? step.count} 次 · 替换 ${step.replacement_count} 次` : '规则顺序由训练语料决定'}</span></div><div class="bpe-flow-card bpe-flow-new"><small>${step.pair ? '合并后' : '当前序列'}</small><strong>${esc(tokenText(after))}</strong><span>${after.length} 个位置</span></div>`;
    const mergeRows = applied.map(merge => `<tr><td>#${merge.rank}</td><td>${esc(tokenText(merge.pair))}</td><td>${merge.training_count ?? merge.count ?? '—'}</td><td>${merge.input_count ?? '—'}</td><td>${merge.replacement_count ?? '—'}</td><td>${esc(mergedText(merge))}</td></tr>`).join('');
    $('bpe-merge-table').innerHTML = mergeRows || `<tr><td colspan="6">${esc(noMergeCopy)}可加载命中示例查看合并。</td></tr>`;
    $('bpe-initial-count').textContent = trace.initial_sequence_length ?? trace.initial_length ?? trace.initial_tokens?.length ?? '—'; $('bpe-initial-note').textContent = tokenText(trace.initial_tokens || []);
    $('bpe-merge-count').textContent = applied.length; $('bpe-vocab-size').textContent = trace.vocabulary_size ?? '—';
    $('bpe-merge-note').textContent = `已学 ${learned.length} 条规则 · 未命中 ${skipped.length} 条`;
    const initial = Number(trace.initial_sequence_length || trace.initial_length || trace.initial_tokens?.length || 0); const finalLength = Number(trace.final_sequence_length || trace.final_length || trace.tokens?.length || sequence.length || 0);
    $('bpe-final-count').textContent = finalLength || '—'; $('bpe-result-note').textContent = initial ? `基础符号 ${initial} → 最终 ${finalLength} 个位置` : '当前运行结果'; $('bpe-compression').textContent = initial ? `${(finalLength / initial * 100).toFixed(1)}%` : '—';
    $('bpe-evidence-title').textContent = step.pair ? `${tokenText(step.pair)} → ${mergedToken}` : '初始序列'; $('bpe-evidence-copy').textContent = step.pair ? `训练频次决定规则的学习顺序；输入命中是本次回放前的相邻次数。重叠命中会使实际替换数更少。长度 ${before.length} → ${after.length}。` : '这是基础符号起点，尚未应用规则；右侧是从固定训练语料学到的规则。';
    $('bpe-evidence-grid').innerHTML = `<div><b>训练顺序</b><strong>${step.pair ? `#${step.rank}` : '—'}</strong></div><div><b>训练频次</b><strong>${step.training_count ?? '—'}</strong></div><div><b>输入命中</b><strong>${step.input_count ?? '—'}</strong></div><div><b>实际替换</b><strong>${step.replacement_count ?? 0}</strong></div>`;
    const maxTrainingCount = Math.max(1,...learned.map(item => Number(item.training_count ?? item.count ?? 0)));
    $('bpe-pairs').innerHTML = learned.slice(0,10).map(item => { const count = Number(item.training_count ?? item.count ?? 0); const selected = item.rank === step.rank; return `<div class="bpe-pair-row ${selected ? 'selected' : ''}"><span>#${item.rank} ${esc(tokenText(item.pair))}</span><div><i style="width:${Math.max(3,count / maxTrainingCount * 100)}%"></i></div><b>${count}</b></div>`; }).join('') || '<p>规则上限为 0，尚未学习合并规则。</p>';
    $('lesson-bpe-config').textContent = `已学 ${learned.length} 条规则 · 输入命中 ${applied.length} 条`;
    $('lesson-bpe-evidence').textContent = step.pair ? `训练规则 #${step.rank}：${tokenText(step.pair)}，训练频次 ${step.training_count}；输入命中 ${step.input_count} 次，替换 ${step.replacement_count} 次。` : '初始状态没有选中 pair。右侧列出规则学习顺序及训练频次；输入不重新决定规则顺序。';
    $('lesson-bpe-initial').textContent = trace.initial_sequence_length ?? trace.initial_length ?? trace.initial_tokens?.length ?? '—'; $('lesson-bpe-final').textContent = trace.final_sequence_length ?? trace.final_length ?? trace.tokens?.length ?? '—'; $('lesson-bpe-vocab').textContent = trace.vocabulary_size ?? '—';
  }
  async function run(text, merges) {
    stop(); if (!text.trim()) { $('bpe-error').hidden = false; $('bpe-error').textContent = '请输入一段文本'; return; }
    $('bpe-error').hidden = true; $('bpe-run').disabled = true;
    try { const response = await fetch('/api/bpe/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,merges:Number(merges)})}); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'BPE 运行失败'); app.trace = result; app.index = 0; $('bpe-position').max = String(Math.max(0,result.steps.length - 1)); $('bpe-compare-results').hidden = true; $('bpe-compare-status').textContent = '选择规则上限后运行，结果将与上方当前配置并排比较。'; render(); } catch (error) { $('bpe-error').hidden = false; $('bpe-error').textContent = error.message; $('bpe-final-count').textContent = '运行失败'; } finally { $('bpe-run').disabled = false; }
  }
  $('bpe-run').addEventListener('click',()=>run($('bpe-text').value,$('bpe-merges').value)); $('bpe-example').addEventListener('click',()=>{ $('bpe-text').value='我买的，我买的，但是有点贵。'; run($('bpe-text').value,$('bpe-merges').value); });
  $('bpe-prev').addEventListener('click',()=>{ if (!app.trace) return; stop(); app.index=Math.max(0,app.index-1); render(); }); $('bpe-next').addEventListener('click',()=>{ if (!app.trace) return; stop(); app.index=Math.min(app.trace.steps.length-1,app.index+1); render(); }); $('bpe-position').addEventListener('input',event=>{ if (!app.trace) return; stop(); app.index=Number(event.target.value); render(); });
  $('bpe-play').addEventListener('click',()=>{ if (!app.trace) return; if (app.timer) { stop(); render(); return; } if (app.index >= app.trace.steps.length - 1) app.index = 0; app.timer=setInterval(()=>{ if (app.index >= app.trace.steps.length - 1) { stop(); render(); return; } app.index++; render(); },1000); render(); });
  $('bpe-compare-run').addEventListener('click',async()=>{
    if (!app.trace) return;
    const current = app.trace, button = $('bpe-compare-run'), status = $('bpe-compare-status'), results = $('bpe-compare-results');
    button.disabled = true; status.textContent = '正在固定语料和输入，比较另一规则上限…'; results.hidden = true;
    try {
      const response = await fetch('/api/bpe/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:current.text,merges:Number($('bpe-compare-merges').value)})});
      const compare = await response.json();
      if (!response.ok) throw new Error(compare.error || '对照失败');
      const column = (label, trace) => `<div><small>${label} · 规则上限 ${trace.merges}</small><strong>已学 ${trace.learned_merges?.length ?? 0} 条 · 输入命中 ${trace.applied_merges?.length ?? 0} 条</strong><b>最终 ${trace.final_sequence_length} 个词元</b><span>训练词表 ${trace.vocabulary_size} 项 · 输入实际使用 ${trace.input_vocabulary_size} 种符号</span></div>`;
      results.innerHTML = `${column('当前配置',current)}${column('对照配置',compare)}<p>训练语料、输入文本、学习算法和并列处理顺序保持一致；本次只改变规则数量上限。训练词表累计所有基础符号和已学子词，输入长度仅在新规则命中时变化。</p>`;
      results.hidden = false; status.textContent = '对照完成。';
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });
  document.querySelectorAll('[data-bpe-jump]').forEach(button=>button.addEventListener('click',()=>document.getElementById(button.dataset.bpeJump)?.scrollIntoView({behavior:'smooth',block:'start'})));
  run($('bpe-text').value,$('bpe-merges').value);
})();
