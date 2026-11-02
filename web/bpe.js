(() => {
  const $ = id => document.getElementById(id);
  const app = {trace:null, index:0, timer:null};
  const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const stop = () => { if (app.timer) { clearInterval(app.timer); app.timer = null; } };
  const tokenText = value => Array.isArray(value) ? value.join(' · ') : String(value ?? '');
  function currentStep() { return app.trace?.steps?.[app.index] || null; }
  function render() {
    const trace = app.trace; const step = currentStep(); if (!trace || !step) return;
    const total = trace.steps.length;
    const final = app.index === total - 1;
    $('bpe-step-number').textContent = String(app.index + 1).padStart(2,'0');
    $('bpe-step-total').textContent = `/ ${String(total).padStart(2,'0')}`;
    $('bpe-step-title').textContent = step.pair ? `合并 ${tokenText(step.pair)}` : '初始序列';
    $('bpe-step-copy').textContent = final ? '这是本次允许的最后一步；最终序列会用于长度和词表对照。' : '当前 pair 被替换成一个新子词，继续向后查看下一次统计。';
    $('bpe-position').value = String(app.index); $('bpe-prev').disabled = app.index === 0; $('bpe-next').disabled = final; $('bpe-play').textContent = app.timer ? 'Ⅱ 暂停' : '▶ 播放';
    const mergedToken = step.merged_token || (step.pair ? tokenText(step.pair) : '');
    $('bpe-token-name').textContent = step.pair ? `${tokenText(step.pair)} → ${mergedToken}` : '字符级初始序列';
    $('bpe-caption').textContent = `${trace.merges ?? trace.requested_merges ?? total} 步上限 · 当前 ${app.index + 1}/${total}`;
    const sequence = step.tokens || step.after_tokens || trace.tokens || [];
    $('bpe-sequence').innerHTML = sequence.map((token,i) => `<button type="button" class="bpe-token ${i === step.focus_index ? 'active' : ''} ${step.merged_token === token ? 'new' : ''}" data-bpe-token="${i}"><span>${esc(token)}</span><small>${i}</small></button>`).join('');
    const before = step.before_tokens || step.previous_tokens || step.tokens_before || (!step.pair ? sequence : []); const after = step.after_tokens || sequence;
    $('bpe-merge-flow').innerHTML = `<div class="bpe-flow-card"><small>合并前</small><strong>${esc(tokenText(before))}</strong><span>${before.length || '—'} 个位置</span></div><div class="bpe-flow-arrow">→</div><div class="bpe-flow-card bpe-flow-pair"><small>选择的 pair</small><strong>${esc(tokenText(step.pair || []))}</strong><span>频率 ${step.frequency ?? step.count ?? '—'}</span></div><div class="bpe-flow-card bpe-flow-new"><small>合并后</small><strong>${esc(tokenText(after))}</strong><span>${after.length || '—'} 个位置</span></div>`;
    const applied = Array.isArray(trace.applied_merges) ? trace.applied_merges : [];
    $('bpe-merge-table').innerHTML = applied.map((merge,i) => `<tr><td>${i+1}</td><td>${esc(tokenText(merge.pair || merge[0]))}</td><td>${merge.frequency ?? merge.count ?? '—'}</td><td>${esc(merge.merged_token || merge.merged || tokenText(merge.pair || ''))}</td></tr>`).join('');
    $('bpe-initial-count').textContent = trace.initial_sequence_length ?? trace.initial_length ?? trace.initial_tokens?.length ?? '—'; $('bpe-initial-note').textContent = tokenText(trace.initial_tokens || []);
    $('bpe-merge-count').textContent = applied.length; $('bpe-vocab-size').textContent = trace.vocabulary_size ?? '—';
    const initial = Number(trace.initial_sequence_length || trace.initial_length || trace.initial_tokens?.length || 0); const finalLength = Number(trace.final_sequence_length || trace.final_length || trace.tokens?.length || sequence.length || 0);
    $('bpe-final-count').textContent = finalLength || '—'; $('bpe-result-note').textContent = initial ? `由 ${initial} 个基础符号压缩` : '当前运行结果'; $('bpe-compression').textContent = initial ? `${(finalLength / initial * 100).toFixed(1)}%` : '—';
    $('bpe-evidence-title').textContent = step.pair ? `${tokenText(step.pair)} → ${mergedToken}` : '初始序列'; $('bpe-evidence-copy').textContent = step.pair ? '把当前 pair 的频率、序列变化和新词元放在一起核对。' : '这是字符级起点，还没有发生合并。';
    $('bpe-evidence-grid').innerHTML = `<div><b>Pair</b><strong>${esc(tokenText(step.pair || []))}</strong></div><div><b>频率</b><strong>${step.frequency ?? step.count ?? '—'}</strong></div><div><b>合并前长度</b><strong>${before.length || '—'}</strong></div><div><b>合并后长度</b><strong>${after.length || '—'}</strong></div>`;
    const candidates = step.candidates || trace.initial_pairs || trace.pairs || [];
    $('bpe-pairs').innerHTML = candidates.slice(0,8).map(item => { const pair = item.pair || item[0] || []; const count = Number(item.frequency ?? item.count ?? item[1] ?? 0); const selected = tokenText(pair) === tokenText(step.pair || []); return `<div class="bpe-pair-row ${selected ? 'selected' : ''}"><span>${esc(tokenText(pair))}</span><div><i style="width:${Math.max(3,Math.min(100,count * 10))}%"></i></div><b>${count}</b></div>`; }).join('');
    $('lesson-bpe-config').textContent = `${applied.length} 次实际合并 · ${trace.vocabulary_size ?? '—'} 个符号`;
    $('lesson-bpe-evidence').textContent = step.pair ? `第 ${app.index + 1} 步选择 ${tokenText(step.pair)}，频率 ${step.frequency ?? step.count ?? '—'}，合并为 ${mergedToken}。` : '选择上方任一合并步骤，比较候选 pair 与最终选择。';
    $('lesson-bpe-initial').textContent = trace.initial_sequence_length ?? trace.initial_length ?? trace.initial_tokens?.length ?? '—'; $('lesson-bpe-final').textContent = trace.final_sequence_length ?? trace.final_length ?? trace.tokens?.length ?? '—'; $('lesson-bpe-vocab').textContent = trace.vocabulary_size ?? '—';
  }
  async function run(text, merges) {
    stop(); if (!text.trim()) { $('bpe-error').hidden = false; $('bpe-error').textContent = '请输入一段文本'; return; }
    $('bpe-error').hidden = true; $('bpe-run').disabled = true;
    try { const response = await fetch('/api/bpe/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,merges:Number(merges)})}); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'BPE 运行失败'); app.trace = result; app.index = 0; $('bpe-position').max = String(Math.max(0,result.steps.length - 1)); render(); } catch (error) { $('bpe-error').hidden = false; $('bpe-error').textContent = error.message; $('bpe-final-count').textContent = '运行失败'; } finally { $('bpe-run').disabled = false; }
  }
  $('bpe-run').addEventListener('click',()=>run($('bpe-text').value,$('bpe-merges').value)); $('bpe-example').addEventListener('click',()=>{ $('bpe-text').value='自然语言 自然语言 处理 处理 很有趣'; run($('bpe-text').value,$('bpe-merges').value); });
  $('bpe-prev').addEventListener('click',()=>{ if (!app.trace) return; stop(); app.index=Math.max(0,app.index-1); render(); }); $('bpe-next').addEventListener('click',()=>{ if (!app.trace) return; stop(); app.index=Math.min(app.trace.steps.length-1,app.index+1); render(); }); $('bpe-position').addEventListener('input',event=>{ if (!app.trace) return; stop(); app.index=Number(event.target.value); render(); });
  $('bpe-play').addEventListener('click',()=>{ if (!app.trace) return; if (app.timer) { stop(); render(); return; } if (app.index >= app.trace.steps.length - 1) app.index = 0; app.timer=setInterval(()=>{ if (app.index >= app.trace.steps.length - 1) { stop(); render(); return; } app.index++; render(); },1000); render(); });
  $('bpe-compare-run').addEventListener('click',async()=>{ if (!app.trace) return; const button=$('bpe-compare-run'),status=$('bpe-compare-status'),results=$('bpe-compare-results'); button.disabled=true; status.textContent='正在用相同输入运行对照…'; results.hidden=true; try { const response=await fetch('/api/bpe/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:app.trace.text || $('bpe-text').value,merges:Number($('bpe-compare-merges').value)})}); const compare=await response.json(); if(!response.ok) throw new Error(compare.error || '对照失败'); const currentApplied=Array.isArray(app.trace.applied_merges)?app.trace.applied_merges:[]; const compareApplied=Array.isArray(compare.applied_merges)?compare.applied_merges:[]; results.innerHTML=`<div><small>当前配置</small><strong>${currentApplied.length} 次合并</strong><b>最终 ${app.trace.final_sequence_length ?? app.trace.final_length ?? app.trace.tokens?.length ?? '—'} 个词元</b><span>词表 ${app.trace.vocabulary_size ?? '—'}</span></div><div><small>对照配置</small><strong>${compareApplied.length} 次合并</strong><b>最终 ${compare.final_sequence_length ?? compare.final_length ?? compare.tokens?.length ?? '—'} 个词元</b><span>词表 ${compare.vocabulary_size ?? '—'}</span></div><p>输入文本、固定训练语料和合并规则保持一致；本次只改变允许的合并步数。</p>`; results.hidden=false; status.textContent='对照完成。'; } catch(error) { status.textContent=error.message; } finally { button.disabled=false; } });
  document.querySelectorAll('[data-bpe-jump]').forEach(button=>button.addEventListener('click',()=>document.getElementById(button.dataset.bpeJump)?.scrollIntoView({behavior:'smooth',block:'start'})));
  run($('bpe-text').value,$('bpe-merges').value);
})();
