(() => {
  const $ = id => document.getElementById(id);
  const pct = value => `${(value * 100).toFixed(1)}%`;
  let latestTrace = null;

  async function request(path, payload) {
    const response = await fetch(path, {
      method: payload ? 'POST' : 'GET',
      headers: {'Content-Type': 'application/json'},
      body: payload ? JSON.stringify(payload) : undefined
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '请求失败');
    return result;
  }

  function renderTraining(rows) {
    const target = $('lesson-training-results');
    if (!rows?.length) {target.textContent = '还没有训练记录。'; return}
    const last = rows.at(-1);
    target.innerHTML = `<div class="training-summary"><div><small>训练准确率</small><strong>${pct(last.train_accuracy)}</strong></div><div><small>验证准确率</small><strong>${pct(last.valid_accuracy)}</strong></div><div><small>验证 Macro-F1</small><strong>${pct(last.macro_f1)}</strong></div><div><small>Q/K/V 梯度范数</small><strong>${Number(last.attention_gradient_norm).toFixed(3)}</strong></div></div>
      <div class="heat-wrap"><table class="training-table"><thead><tr><th>轮次</th><th>损失</th><th>训练准确率</th><th>验证准确率</th><th>Macro-F1</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${row.epoch}</td><td>${Number(row.train_loss).toFixed(3)}</td><td>${pct(row.train_accuracy)}</td><td>${pct(row.valid_accuracy)}</td><td>${pct(row.macro_f1)}</td></tr>`).join('')}</tbody></table></div>
      <p class="experiment-status">末轮混淆矩阵：行是真实类别，列是预测类别（正向／中性／负向）。${last.confusion.map(row=>`[${row.join('，')}]`).join(' ')}</p>`;
  }

  document.addEventListener('nlp-graph-view', event => {
    const {trace, query, tag, head, masked} = event.detail;
    latestTrace = trace;
    const n = trace.valid.filter(Boolean).length;
    const rec = masked ? trace.masked : trace.unmasked;
    const weights = rec.attention.weights[head];
    const best = rec.probabilities.indexOf(Math.max(...rec.probabilities));
    $('lesson-text').textContent = trace.text;
    $('lesson-model').textContent = `${trace.model.layers} 层 · ${trace.model.heads} 头 · ${trace.model.dimension} 维`;
    $('fact-token-count').textContent = `${n} / ${trace.model.max_length}`;
    $('fact-first-token').textContent = `${trace.tokens[0]} / ${trace.ids[0]}`;
    $('fact-pad-count').textContent = String(trace.model.max_length - n);
    $('fact-heads').textContent = String(trace.model.heads);
    $('fact-head-dim').textContent = String(trace.model.dimension / trace.model.heads);
    $('fact-attention').textContent = `${weights[query][tag].toFixed(4)} · 头 ${head+1}`;
    $('fact-hidden-dim').textContent = String(trace.model.dimension);
    $('fact-ffn-dim').textContent = String(trace.model.ffn_dimension);
    $('fact-label').textContent = trace.labels[best];
    ['fact-positive','fact-neutral','fact-negative'].forEach((id,index)=>$(id).textContent=pct(rec.probabilities[index]));
  });

  document.querySelectorAll('[data-show-step]').forEach(button => {
    button.addEventListener('click', () => {
      const step = document.querySelector(`#step-list [data-step="${button.dataset.showStep}"]`);
      step?.click();
      $('interactive-lab').scrollIntoView({behavior:'smooth',block:'start'});
    });
  });

  const exampleSelector = $('example-selector');
  exampleSelector.addEventListener('change', event => {
    if (!event.target.value) return;
    $('graph-input').value = event.target.value;
    $('run-graph').click();
  });

  $('lesson-train').addEventListener('click', async () => {
    const button = $('lesson-train'), status = $('lesson-train-status');
    button.disabled = true;
    status.classList.remove('error');
    status.textContent = '正在服务端训练当前账号的模型；完成后会更新指标并重跑上方文本…';
    try {
      const result = await request('/api/train', {
        epochs: Number($('lesson-epochs').value),
        batch_size: Number($('lesson-batch').value),
        learning_rate: Number($('lesson-lr').value),
        init_seed: Number($('lesson-seed').value)
      });
      renderTraining(result.history);
      document.dispatchEvent(new CustomEvent('nlp-training-history', {detail:{experiments:result.experiments}}));
      status.textContent = '训练完成。以下是新模型的结果；上方文本正在重新推理。';
      document.dispatchEvent(new CustomEvent('nlp-training-complete'));
      if (latestTrace) {
        $('graph-input').value = latestTrace.text;
        $('run-graph').click();
      }
    } catch (error) {
      status.classList.add('error');
      status.textContent = error.message;
    } finally {button.disabled = false}
  });

  request('/api/meta').then(meta => {
    for (const row of meta.examples || []) {
      const option = document.createElement('option');
      option.value = row.text;
      option.textContent = row.title;
      exampleSelector.appendChild(option);
    }
    renderTraining(meta.history);
    document.dispatchEvent(new CustomEvent('nlp-training-history', {detail:{experiments:meta.experiments}}));
    $('lesson-train-status').textContent = '以下是当前模型的训练记录。';
  }).catch(error => {$('lesson-train-status').textContent = error.message});
})();
