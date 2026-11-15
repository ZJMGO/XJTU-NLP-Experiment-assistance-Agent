(() => {
  const $ = id => document.getElementById(id);
  const app = {trace:null, index:0, timer:null, serial:0};
  const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = value => Number(value).toFixed(3);
  const norm = values => Math.sqrt(values.reduce((sum,value)=>sum+value*value,0));
  const shortVector = values => `[${values.slice(0,6).map(fmt).join(', ')}${values.length>6?', …':''}]`;
  const arr = (step, name, fallback=[]) => Array.isArray(step[name]) ? step[name] : fallback;
  function stop(){if(app.timer){clearInterval(app.timer);app.timer=null}}
  const mean = values => values.length ? values.reduce((a,b)=>a+b,0)/values.length : 0;
  function gateRows(step){
    return [['遗忘门 fₜ','forget_gate','#8b6bb1'],['输入门 iₜ','input_gate','#d9873e'],['输出门 oₜ','output_gate','#248c88']].map(([label,key,color])=>{
      const values=arr(step,key),average=mean(values);
      return `<div class="lstm-gate-row"><b>${label}</b><div class="lstm-gate-track" role="img" aria-label="${label}均值 ${fmt(average)}，${values.length} 个维度，范围 0 至 1" title="${values.length} 个维度的门值均值；0 为关闭，1 为保留"><i style="width:${Math.max(0,Math.min(1,average))*100}%;background:${color}"></i></div><code>${fmt(average)}</code></div>`;
    }).join('')
  }
  function diagramMarkup(step,last,hiddenDim){
    return `
      <title>LSTM 当前词元的门控更新</title>
      <desc>当前输入与旧隐藏态共同决定三扇门和候选细胞；旧细胞态经过遗忘与写入，得到新细胞态，再由输出门产生隐藏态。只有句末隐藏态用于分类。</desc>
      <defs><marker id="rnn-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#8191a8"/></marker></defs>
      <text x="95" y="23" text-anchor="middle" class="rnn-plot-label">当前时间步的输入</text>
      <path d="M170 65 H182 Q194 65 194 53 V36 Q194 24 206 24 H550 Q562 24 562 36 V129" class="rnn-link lstm-cell-link"/>
      <rect x="20" y="38" width="150" height="54" rx="10" class="rnn-node lstm-cell-node"/>
      <text x="95" y="61" text-anchor="middle" class="rnn-node-title">旧记忆 cₜ₋₁</text>
      <text x="95" y="79" text-anchor="middle" class="rnn-node-sub">‖cₜ₋₁‖ ${fmt(norm(arr(step,'previous_cell')))}</text>
      <rect x="20" y="168" width="150" height="54" rx="10" class="rnn-node lstm-input-node"/>
      <text x="95" y="191" text-anchor="middle" class="rnn-node-title">输入 xₜ</text>
      <text x="95" y="209" text-anchor="middle" class="rnn-node-sub">${esc(step.token)} · embedding</text>
      <rect x="20" y="298" width="150" height="54" rx="10" class="rnn-node lstm-output-node"/>
      <text x="95" y="321" text-anchor="middle" class="rnn-node-title">旧隐藏态 hₜ₋₁</text>
      <text x="95" y="339" text-anchor="middle" class="rnn-node-sub">‖hₜ₋₁‖ ${fmt(norm(arr(step,'previous_hidden')))}</text>
      <text x="95" y="261" text-anchor="middle" class="rnn-plot-caption">共同决定门值和候选内容</text>
      <path d="M170 195 H194 M170 325 H194 M194 84 V336" class="rnn-link" style="marker-end:none"/>
      <path d="M194 84 H228 M194 168 H228 M194 252 H228 M194 336 H228" class="rnn-link"/>
      <rect x="228" y="52" width="150" height="64" rx="12" class="rnn-node lstm-forget-node"/>
      <text x="303" y="77" text-anchor="middle" class="rnn-node-title">遗忘门 fₜ</text>
      <text x="303" y="99" text-anchor="middle" class="rnn-node-sub">σ · 均值 ${fmt(mean(arr(step,'forget_gate')))}</text>
      <rect x="228" y="136" width="150" height="64" rx="12" class="rnn-node lstm-input-node"/>
      <text x="303" y="161" text-anchor="middle" class="rnn-node-title">输入门 iₜ</text>
      <text x="303" y="183" text-anchor="middle" class="rnn-node-sub">σ · 均值 ${fmt(mean(arr(step,'input_gate')))}</text>
      <rect x="228" y="220" width="150" height="64" rx="12" class="rnn-node lstm-input-node"/>
      <text x="303" y="245" text-anchor="middle" class="rnn-node-title">候选细胞 c̃ₜ</text>
      <text x="303" y="267" text-anchor="middle" class="rnn-node-sub">tanh · ‖c̃ₜ‖ ${fmt(norm(arr(step,'candidate_cell')))}</text>
      <rect x="228" y="304" width="150" height="64" rx="12" class="rnn-node lstm-output-node"/>
      <text x="303" y="329" text-anchor="middle" class="rnn-node-title">输出门 oₜ</text>
      <text x="303" y="351" text-anchor="middle" class="rnn-node-sub">σ · 均值 ${fmt(mean(arr(step,'output_gate')))}</text>
      <path d="M378 84 C418 84 418 154 460 154" class="rnn-link lstm-forget-link"/>
      <path d="M378 168 C416 168 421 186 460 186" class="rnn-link lstm-input-link"/>
      <path d="M378 252 C416 252 419 218 460 218" class="rnn-link lstm-cell-link"/>
      <rect x="460" y="129" width="205" height="112" rx="14" class="rnn-node lstm-cell-node"/>
      <text x="562" y="157" text-anchor="middle" class="rnn-node-title">逐维更新细胞</text>
      <text x="562" y="181" text-anchor="middle" class="rnn-node-sub">cₜ = fₜ⊙cₜ₋₁ + iₜ⊙c̃ₜ</text>
      <text x="562" y="211" text-anchor="middle" class="rnn-node-sub">‖cₜ‖ ${fmt(norm(arr(step,'cell')))}</text>
      <path d="M665 185 L716 185" class="rnn-link lstm-cell-link"/>
      <rect x="716" y="149" width="128" height="72" rx="13" class="rnn-node lstm-forget-node"/>
      <text x="780" y="177" text-anchor="middle" class="rnn-node-title">压缩细胞态</text>
      <text x="780" y="199" text-anchor="middle" class="rnn-node-sub">tanh(cₜ)</text>
      <path d="M844 185 L886 185" class="rnn-link lstm-cell-link"/>
      <path d="M378 336 C633 390 734 310 886 210" class="rnn-link lstm-output-link"/>
      <rect x="886" y="149" width="140" height="72" rx="13" class="rnn-node lstm-output-node"/>
      <text x="956" y="177" text-anchor="middle" class="rnn-node-title">门控输出 hₜ</text>
      <text x="956" y="199" text-anchor="middle" class="rnn-node-sub">oₜ⊙tanh(cₜ)</text>
      <path d="M1026 185 L1094 185" class="rnn-link lstm-output-link"/>
      <text x="1068" y="170" text-anchor="middle" class="rnn-node-sub">${last?'句末分类':'下一步'}</text>
      <text x="40" y="400" class="rnn-plot-caption">cₜ 与 hₜ 都传向下一时间步；只有句末隐藏态 h_T 进入分类器。</text>
      <text x="40" y="420" class="rnn-plot-caption">状态为 ${hiddenDim} 维向量 · 图中门值展示均值，‖·‖ 表示向量范数 · 各维数据见下方。</text>`;
  }
  function render(){
    if(!app.trace)return;
    const t=app.trace,s=t.steps[app.index],last=app.index===t.steps.length-1;
    const candidate=arr(s,'candidate_cell');
    $('lstm-step-number').textContent=String(app.index+1).padStart(2,'0');$('lstm-step-total').textContent=`/ ${String(t.steps.length).padStart(2,'0')}`;
    $('lstm-step-title').textContent=`${s.token} · 位置 ${s.index}`;$('lstm-token-name').textContent=`${s.token} · ID ${s.token_id} · ${app.index+1}/${t.steps.length}`;
    $('lstm-step-copy').textContent=last?'这是最后一个有效词元；当前隐藏状态将用于整句分类。':'三扇门读取当前输入和上一状态，更新细胞记忆后产生新的隐藏状态。';
    $('lstm-token').value=String(app.index);$('lstm-prev').disabled=app.index===0;$('lstm-next').disabled=last;$('lstm-play').textContent=app.timer?'Ⅱ 暂停':'▶ 播放';
    $('lstm-caption').textContent=`${t.steps.length} 个有效词元 · ${t.truncated?`原文共 ${t.original_tokens} 个，已按模型长度截断`:'逐位置更新细胞记忆'} · 当前 ${app.index+1}/${t.steps.length}`;
    $('lstm-valid-tokens').textContent=t.steps.length;$('lstm-token-note').textContent=t.truncated?`原文 ${t.original_tokens} 个，已截断`:'未截断';$('lstm-hidden-dim').textContent=t.hidden_dim;$('lstm-state-norm').textContent=norm(arr(s,'cell')).toFixed(3);$('lstm-state-note').textContent=`位置 ${app.index} · ${s.token}`;$('lstm-unknown-tokens').textContent=t.unknown_tokens;
    $('lstm-diagram').innerHTML=diagramMarkup(s,last,t.hidden_dim);
    $('lstm-sequence').innerHTML=t.steps.map((item,index)=>`<button type="button" data-lstm-index="${index}" class="rnn-token ${index===app.index?'active':''} ${index<app.index?'visited':''}" aria-label="选择词元 ${esc(item.token)}，位置 ${index}"><span>${esc(item.token)}</span><small>${index}</small></button>`).join('');
    $('lstm-evidence-title').textContent=`位置 ${app.index} · ${s.token}`;$('lstm-evidence-copy').textContent=last?'句末隐藏状态进入分类器。':'细胞状态会继续流向下一个词元，保存更长距离的信息。';
    $('lstm-gates').innerHTML=gateRows(s);
    $('lstm-vectors').innerHTML=`<div class="rnn-vector-row"><b>词元向量 xₜ</b><code>${shortVector(arr(s,'embedding'))}</code></div><div class="rnn-vector-row"><b>候选细胞 c̃ₜ</b><code>${shortVector(candidate)}</code></div><div class="rnn-vector-row"><b>细胞状态 cₜ</b><code>${shortVector(arr(s,'cell'))}</code></div><div class="rnn-vector-row"><b>隐藏状态 hₜ</b><code>${shortVector(arr(s,'hidden'))}</code></div><div class="rnn-state-strip lstm-cell-strip">${arr(s,'cell').map((v,index)=>`<span title="c[${index}] = ${fmt(v)}" style="--state-alpha:${Math.min(.92,.15+Math.abs(v)*.55).toFixed(2)}">${fmt(v)}</span>`).join('')}</div>`;
    $('lstm-probabilities').innerHTML=t.labels.map((label,index)=>`<div class="rnn-probability"><span>${esc(label)}</span><div><i style="width:${(t.probabilities[index]*100).toFixed(1)}%"></i></div><b>${(t.probabilities[index]*100).toFixed(1)}%</b></div>`).join('');
    $('lstm-model-facts').innerHTML=`<span>${t.hidden_dim} 维隐藏状态</span><span>${t.parameter_count.toLocaleString()} 个参数</span><span>${t.unknown_tokens} 个未知词元</span>`;
    $('lstm-result').textContent=`${t.labels[t.probabilities.indexOf(Math.max(...t.probabilities))]} · ${(Math.max(...t.probabilities)*100).toFixed(1)}%`;$('lstm-source').textContent=t.text;
    document.dispatchEvent(new CustomEvent('nlp-sequence-view',{detail:{trace:t,query:app.index}}));
  }
  function revealEvidence(){const panel=document.querySelector('.rnn-evidence-more');if(panel)panel.open=true}
  function move(delta){if(!app.trace)return;stop();app.index=Math.max(0,Math.min(app.trace.steps.length-1,app.index+delta));revealEvidence();render()}
  async function run(text){const serial=++app.serial;stop();app.trace=null;app.index=0;$('lstm-sequence').replaceChildren();$('lstm-diagram').replaceChildren();$('lstm-token').max='0';$('lstm-token').value='0';$('lstm-prev').disabled=true;$('lstm-next').disabled=true;$('lstm-play').disabled=true;$('lstm-result').textContent='等待新运行';$('lstm-source').textContent='';document.dispatchEvent(new CustomEvent('nlp-sequence-run-start'));if(!text.trim()){$('lstm-error').hidden=false;$('lstm-error').textContent='请输入包含汉字的中文文本';$('lstm-result').textContent='等待输入';$('lstm-run').disabled=false;return}$('lstm-error').hidden=true;$('lstm-run').disabled=true;$('lstm-result').textContent='正在运行模型…';try{const response=await fetch('/api/lstm/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});const result=await response.json();if(serial!==app.serial)return;if(!response.ok)throw new Error(result.error||'模型运行失败');app.trace=result;app.index=0;$('lstm-token').max=String(result.steps.length-1);$('lstm-play').disabled=false;render()}catch(error){if(serial!==app.serial)return;$('lstm-error').hidden=false;$('lstm-error').textContent=error.message;$('lstm-result').textContent='运行失败'}finally{if(serial===app.serial)$('lstm-run').disabled=false}}
  $('lstm-run').addEventListener('click',()=>run($('lstm-text').value));$('lstm-example').addEventListener('click',()=>{$('lstm-text').value='开头看起来很惊艳，使用一段时间后才发现续航并不理想。';run($('lstm-text').value)});
  $('lstm-prev').addEventListener('click',()=>move(-1));$('lstm-next').addEventListener('click',()=>move(1));$('lstm-token').addEventListener('input',event=>{stop();app.index=Number(event.target.value);revealEvidence();render()});
  $('lstm-play').addEventListener('click',()=>{if(!app.trace)return;if(app.timer){stop();render();return}if(app.index===app.trace.steps.length-1)app.index=0;app.timer=setInterval(()=>{if(app.index>=app.trace.steps.length-1){stop();render();return}app.index++;render()},1150);render()});
  $('lstm-sequence').addEventListener('click',event=>{const button=event.target.closest('[data-lstm-index]');if(button){stop();app.index=Number(button.dataset.lstmIndex);revealEvidence();render()}});
  $('lstm-text').addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();run($('lstm-text').value)}});
  window.pauseSequenceDemo=stop;
  run($('lstm-text').value);
})();
