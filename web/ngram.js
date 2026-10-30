(() => {
  const $ = id => document.getElementById(id);
  const app = {trace:null, index:0, timer:null};
  const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pct = value => `${(Number(value) * 100).toFixed(2)}%`;
  const fmt = value => Number(value).toFixed(4);
  function stop(){if(app.timer){clearInterval(app.timer);app.timer=null}}
  function render(){
    if(!app.trace)return;
    const t=app.trace,s=t.steps[app.index],last=app.index===t.steps.length-1;
    $('ngram-step-number').textContent=String(app.index+1).padStart(2,'0');$('ngram-step-total').textContent=`/ ${String(t.steps.length).padStart(2,'0')}`;
    $('ngram-step-title').textContent=`${s.token === '<EOS>' ? '句末' : s.token} · 位置 ${s.index}`;
    $('ngram-step-copy').textContent=last?'这是句末 <EOS>；当前概率也会计入困惑度。':'模型用当前上下文估计下一个词元的概率，再把它移入下一位置的上下文。';
    $('ngram-position').value=String(app.index);$('ngram-prev').disabled=app.index===0;$('ngram-next').disabled=last;$('ngram-play').textContent=app.timer?'Ⅱ 暂停':'▶ 播放';
    $('ngram-token-name').textContent=`${s.token} · ${app.index+1}/${t.steps.length}`;$('ngram-caption').textContent=`${t.order}-gram · ${t.smoothing_label} · 当前 ${app.index+1}/${t.steps.length}`;
    $('ngram-token-count').textContent=t.tokens.length;$('ngram-token-note').textContent=t.tokens.join(' · ');$('ngram-sentence-count').textContent=t.training_sentences;$('ngram-vocab-size').textContent=t.vocabulary_size;$('ngram-smoothing-note').textContent=t.smoothing_label;$('ngram-zero-count').textContent=t.zero_probability_steps;
    $('ngram-perplexity').textContent=t.perplexity===null?'∞':t.perplexity.toFixed(2);$('ngram-result-note').textContent=t.perplexity===null?'未平滑且出现零概率':'基于当前序列和句末 <EOS>';
    $('ngram-sequence').innerHTML=t.steps.map((item,index)=>`<button type="button" data-ngram-index="${index}" class="ngram-token ${index===app.index?'active':''} ${item.count===0?'unseen':''}" aria-label="选择位置 ${index} 的词元 ${esc(item.token)}"><span>${esc(item.token)}</span><small>${index}</small></button>`).join('');
    const probabilityWidth=Math.max(3,Math.min(100,s.probability*100));
    $('ngram-flow').innerHTML=`<div class="ngram-flow-context"><small>上下文</small><strong>${s.context.length?s.context.map(esc).join(' · '):'（无条件）'}</strong><span>context count = ${s.context_count}</span></div><div class="ngram-flow-arrow">→</div><div class="ngram-flow-target"><small>目标词元</small><strong>${esc(s.token)}</strong><span>${s.count?'已见组合':'未见组合'}</span></div><div class="ngram-flow-prob"><small>当前概率</small><strong>${pct(s.probability)}</strong><div><i style="width:${probabilityWidth}%"></i></div></div>`;
    $('ngram-count-table').innerHTML=t.top_counts.map(row=>`<tr><td>${row.ngram.map(esc).join(' · ')}</td><td>${row.count}</td></tr>`).join('');
    $('ngram-evidence-title').textContent=`${s.ngram.map(esc).join(' · ')} 的概率`;$('ngram-evidence-copy').textContent=s.count===0?'训练语料没有见过这个组合；Add-One 让它仍有可计算的概率。':'训练语料见过这个组合；可以把组合计数与上下文总计数相除。';
    $('ngram-evidence-grid').innerHTML=`<div><b>N-gram count</b><strong>${s.count}</strong></div><div><b>Context count</b><strong>${s.context_count}</strong></div><div><b>未平滑概率</b><strong>${pct(s.raw_probability)}</strong></div><div><b>当前概率</b><strong>${pct(s.probability)}</strong></div><div><b>Surprisal</b><strong>${s.surprisal_bits===null?'∞':`${fmt(s.surprisal_bits)} bits`}</strong></div>`;
    $('ngram-candidates').innerHTML=s.top_predictions.map(item=>`<div class="ngram-candidate ${item.token===s.token?'selected':''}"><span>${esc(item.token)}</span><div><i style="width:${Math.max(2,Math.min(100,item.probability*100))}%"></i></div><b>${pct(item.probability)}</b><small>count ${item.count}</small></div>`).join('');
  }
  function move(delta){if(!app.trace)return;stop();app.index=Math.max(0,Math.min(app.trace.steps.length-1,app.index+delta));render()}
  async function run(text){stop();if(!text.trim()){$('ngram-error').hidden=false;$('ngram-error').textContent='请输入一段文本';return}$('ngram-error').hidden=true;$('ngram-run').disabled=true;$('ngram-perplexity').textContent='正在统计…';try{const response=await fetch('/api/ngram/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,order:Number($('ngram-order').value),smoothing:$('ngram-smoothing').checked})});const result=await response.json();if(!response.ok)throw new Error(result.error||'统计失败');app.trace=result;app.index=0;$('ngram-position').max=String(result.steps.length-1);render()}catch(error){$('ngram-error').hidden=false;$('ngram-error').textContent=error.message;$('ngram-perplexity').textContent='运行失败'}finally{$('ngram-run').disabled=false}}
  $('ngram-run').addEventListener('click',()=>run($('ngram-text').value));$('ngram-example').addEventListener('click',()=>{$('ngram-text').value='虽然外观很好看，但是电池不耐用。';run($('ngram-text').value)});
  $('ngram-prev').addEventListener('click',()=>move(-1));$('ngram-next').addEventListener('click',()=>move(1));$('ngram-position').addEventListener('input',event=>{stop();app.index=Number(event.target.value);render()});
  $('ngram-play').addEventListener('click',()=>{if(!app.trace)return;if(app.timer){stop();render();return}if(app.index===app.trace.steps.length-1)app.index=0;app.timer=setInterval(()=>{if(app.index>=app.trace.steps.length-1){stop();render();return}app.index++;render()},1000);render()});
  $('ngram-sequence').addEventListener('click',event=>{const button=event.target.closest('[data-ngram-index]');if(button){stop();app.index=Number(button.dataset.ngramIndex);render()}});
  $('ngram-text').addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();run($('ngram-text').value)}});
  run($('ngram-text').value);
})();
