(() => {
  const modelId = document.body.dataset.sequenceModel;
  const root = document.getElementById('sequence-lesson');
  if (!root || !modelId) return;

  const lessons = {
    rnn: {
      name: 'RNN', title: '信息如何沿着序列传下去？',
      subtitle: '从输入向量到递归状态，再到整句分类。沿用上方这次真实运行的计算轨迹。',
      formula: 'hₜ = tanh(Wₓxₜ + Wₕhₜ₋₁ + b)\nŷ = softmax(Wᵧhₙ + bᵧ)',
      explanation: '每个位置读取当前词元向量 xₜ 和上一步隐藏状态 hₜ₋₁。所有时间步共享同一组循环参数，最后一个有效状态进入分类器。单一状态需要同时携带较早与较新的信息，长序列中早期信息可能逐步变弱。',
      stages: [['输入', 'Embedding 得到 xₜ'], ['递归更新', '共享参数与 hₜ₋₁'], ['句末状态', '取最后一个有效 hₙ'], ['分类', '线性层与 softmax']],
      probe: '比较句末“好”与“差”带来的输出变化。RNN 只能从左到右传递状态；这组短句仅检查当前 checkpoint 对输入改动的响应。',
      formulaNote: '本页是单层 tanh RNN；每一步的数值可在上方时间展开图与隐藏状态热图中核对。',
      trainCommand: 'python -m lab.rnn_train', exampleA: '这家店的菜品很好。', exampleB: '这家店的菜品很差。',
    },
    lstm: {
      name: 'LSTM', title: '细胞状态怎样保留或更新信息？',
      subtitle: '把遗忘、写入和输出放到同一条记忆轨迹里，观察当前词元如何改变状态。',
      formula: 'cₜ = fₜ ⊙ cₜ₋₁ + iₜ ⊙ c̃ₜ\nhₜ = oₜ ⊙ tanh(cₜ)',
      explanation: '细胞状态 cₜ 是一条沿序列传递的记忆通道。遗忘门 fₜ 按维度筛选旧记忆，输入门 iₜ 控制候选内容 c̃ₜ 的写入量，输出门 oₜ 再决定当前隐藏状态 hₜ 暴露多少细胞内容。门值是内部计算量，不是词元对预测的因果贡献。',
      stages: [['读入', 'Embedding 得到 xₜ'], ['筛选旧记忆', '遗忘门 fₜ'], ['写入新记忆', '输入门与候选值'], ['输出状态', 'oₜ ⊙ tanh(cₜ)']],
      probe: '句子只在末尾情感词上不同。先预测这个变化会怎样影响三类概率，再查看同一 LSTM checkpoint 的两次真实前向结果。',
      formulaNote: '上方可以逐词元查看门值、细胞状态 cₜ 和隐藏状态 hₜ；切换位置可沿记忆通道追踪。',
      trainCommand: 'python -m lab.lstm_train', exampleA: '这家店的菜品很好。', exampleB: '这家店的菜品很差。',
    },
    gru: {
      name: 'GRU', title: '两扇门如何合成新的隐藏状态？',
      subtitle: '重置门参与候选状态计算，更新门控制旧状态与候选值的混合。',
      formula: 'h̃ₜ = tanh(Wₓxₜ + rₜ ⊙ Wₕhₜ₋₁)\nhₜ = (1 − zₜ) ⊙ h̃ₜ + zₜ ⊙ hₜ₋₁',
      explanation: '重置门 rₜ 控制候选状态读取多少旧信息；更新门 zₜ 按维度平衡候选状态和前一隐藏状态。与 LSTM 相比，GRU 没有独立的细胞状态，参数路径更紧凑，但两者的门值和预测分数不能直接用来判定谁更优。',
      stages: [['输入', 'Embedding 得到 xₜ'], ['重置', '筛选旧状态'], ['生成候选', '得到 h̃ₜ'], ['更新', '混合为 hₜ']],
      probe: '先写下对照预测，再检查情感词替换后模型输出的变化。一次两条句子的结果只描述当前权重与当前输入。',
      formulaNote: '门值是 24 维向量；上方将其摘要为均值和数值条，同时保留当前词元的向量证据。',
      trainCommand: 'python -m lab.gru_train', exampleA: '这家店的菜品很好。', exampleB: '这家店的菜品很差。',
    },
  };
  const lesson = lessons[modelId];
  if (!lesson) return;
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const id = suffix => `${modelId}-${suffix}`;
  const anchors = [['overview', '模型计算'], ['probe', '输入对照'], ['training', '训练记录']];
  root.innerHTML = `
    <header class="sequence-lesson-heading">
      <div><div class="sequence-lesson-eyebrow">READ · PROBE · REVIEW</div><h2>${lesson.title}</h2><p>${lesson.subtitle}</p></div>
      <span class="sequence-model-mark">${lesson.name}</span>
    </header>
    <nav class="sequence-lesson-nav" aria-label="课程讲解目录">${anchors.map(([key,label],i)=>`<a href="#${id(key)}"><b>0${i+1}</b>${label}</a>`).join('')}<a class="sequence-return" href="#sequence-model-visual">↑ 返回模型图</a></nav>
    <section class="sequence-lesson-section" id="${id('overview')}">
      <div class="sequence-section-title"><span>01 / MODEL</span><h3>${lesson.name} 的一次前向计算</h3></div>
      <p class="sequence-lesson-copy">${lesson.explanation}</p>
      <div class="sequence-formula-row"><pre>${esc(lesson.formula)}</pre><p>${lesson.formulaNote}</p></div>
      <div class="sequence-stages">${lesson.stages.map(([title,copy],i)=>`<article><small>0${i+1}</small><strong>${title}</strong><span>${copy}</span></article>`).join('')}</div>
      <p class="sequence-caution">隐藏状态、细胞状态和门控值描述本次前向计算；它们本身不能证明某个字导致了分类结果。</p>
    </section>
    <section class="sequence-lesson-section" id="${id('probe')}">
      <div class="sequence-section-title"><span>02 / CONTROLLED INPUT</span><h3>先预测，再看两次运行</h3></div>
      <p class="sequence-lesson-copy">${lesson.probe} 在提交前写下你预期的变化；模型会分别处理 A、B 两条文本。</p>
      <div class="sequence-probe-grid">
        <label>文本 A<textarea id="${id('text-a')}" maxlength="240">${lesson.exampleA}</textarea></label>
        <label>文本 B<textarea id="${id('text-b')}" maxlength="240">${lesson.exampleB}</textarea></label>
      </div>
      <label class="sequence-hypothesis" for="${id('hypothesis')}">我的预测<textarea id="${id('hypothesis')}" maxlength="500" rows="2" placeholder="先写下你预计哪类概率会变化，以及理由。"></textarea></label>
      <div class="sequence-probe-actions"><button id="${id('compare')}" type="button">提交预测并运行对照</button><span id="${id('probe-status')}" role="status">提交后会调用本模型的真实前向 trace。</span></div>
      <div id="${id('probe-result')}" class="sequence-probe-result" aria-live="polite"></div>
      <label class="sequence-reflection" for="${id('reflection')}">对照后解释<textarea id="${id('reflection')}" maxlength="700" rows="3" placeholder="实际看到……；这支持/不支持我的预测，因为……"></textarea></label>
      <small class="sequence-local-note">预测与解释只留在当前浏览器页面，不会写入训练记录。</small>
    </section>
    <section class="sequence-lesson-section" id="${id('training')}">
      <div class="sequence-section-title"><span>03 / TRAINING</span><h3>这份模型权重怎样训练？</h3></div>
      <p class="sequence-lesson-copy">下面读取当前 checkpoint 保存的逐轮记录。页面只展示记录，不会在浏览器中启动训练。</p>
      <div id="${id('training-status')}" class="sequence-training-status" role="status">读取 checkpoint 训练记录中…</div>
      <div id="${id('training-content')}"></div>
      <div class="sequence-command"><div><b>离线重训命令</b><span>在项目根目录的终端运行；脚本会更新对应的共享 checkpoint 文件。</span></div><code>${lesson.trainCommand}</code><a href="/source/${modelId}_train.py">查看 ${modelId}_train.py 源码 ↗</a></div>
      <p class="sequence-training-note">固定设置：CCSD 三分类数据，每类随机划分 640 条训练、160 条验证；共 1,920 / 480 条。AdamW，交叉熵，学习率 0.003，batch size 32，最多 48 个词元，初始化种子 2026。离线重训后请重启本地服务，让已载入内存的推理模型切换到新权重；本页历史记录会直接读取 checkpoint 文件。训练损失反映优化目标，验证准确率反映留出数据上的分类表现，两者量纲不同，不能直接比较，也不应把一次运行当作模型优劣的结论。</p>
    </section>`;

  const labels = ['正向', '中性', '负向'];
  const pct = value => `${(Number(value) * 100).toFixed(1)}%`;
  function renderPrediction(result) {
    const probabilities = result.probabilities || [];
    const predictedIndex = probabilities.indexOf(Math.max(...probabilities));
    return `<div class="sequence-prediction"><strong>${esc(result.labels?.[predictedIndex] || labels[predictedIndex] || '未知')}</strong><span>${pct(probabilities[predictedIndex] || 0)}</span></div>
      <div class="sequence-probability-list">${(result.labels || labels).map((label,index)=>`<div><span>${esc(label)}</span><div><i style="width:${Math.max(0,Math.min(100,Number(probabilities[index]||0)*100)).toFixed(1)}%"></i></div><b>${pct(probabilities[index]||0)}</b></div>`).join('')}</div>`;
  }
  root.querySelector(`#${id('compare')}`).addEventListener('click', async () => {
    const status = root.querySelector(`#${id('probe-status')}`);
    const resultNode = root.querySelector(`#${id('probe-result')}`);
    const hypothesis = root.querySelector(`#${id('hypothesis')}`).value.trim();
    const textA = root.querySelector(`#${id('text-a')}`).value.trim();
    const textB = root.querySelector(`#${id('text-b')}`).value.trim();
    if (!hypothesis) { status.textContent = '先写下预测，再运行对照。'; return; }
    if (!textA || !textB) { status.textContent = '请填写两条待比较的文本。'; return; }
    const button = root.querySelector(`#${id('compare')}`);
    button.disabled = true;
    status.textContent = '正在运行两次真实前向推理…';
    resultNode.replaceChildren();
    try {
      const endpoint = `/api/${modelId}/trace`;
      const run = async text => {
        const response = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({text})});
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '模型运行失败');
        return data;
      };
      const [a,b] = await Promise.all([run(textA),run(textB)]);
      const deltas = (a.labels || labels).map((label,index)=>({label, value:(b.probabilities[index]||0)-(a.probabilities[index]||0)}));
      resultNode.innerHTML = `<div class="sequence-pair-results"><article><small>输入 A · ${a.steps.length} 个词元</small><p>${esc(a.text)}</p>${renderPrediction(a)}</article><article><small>输入 B · ${b.steps.length} 个词元</small><p>${esc(b.text)}</p>${renderPrediction(b)}</article></div>
        <div class="sequence-deltas"><b>概率变化 · B − A</b>${deltas.map(item=>`<span>${esc(item.label)} <strong>${item.value>=0?'+':''}${(item.value*100).toFixed(1)} 个百分点</strong></span>`).join('')}</div>
        <p class="sequence-result-caveat">这是当前模型对两条输入的输出差异。两句存在多个字符变化时，不能把差异归因于单个词。</p>`;
      status.textContent = '完成。对照下方概率变化，并写下你的解释。';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  async function loadTraining() {
    const status = root.querySelector(`#${id('training-status')}`);
    const target = root.querySelector(`#${id('training-content')}`);
    try {
      const response = await fetch(`/api/${modelId}/training-history`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '无法读取训练记录');
      const rows = data.history || [];
      const config = data.checkpoint || {};
      const recipe = data.recipe || {};
      if (!rows.length) throw new Error('当前 checkpoint 中没有逐轮训练记录。');
      const chart = (key, label, color, format) => {
        const values = rows.map(row => Number(row[key]));
        const min = Math.min(...values), max = Math.max(...values);
        const span = Math.max(max - min, Math.abs(max) * 0.08, 0.01);
        const x = index => 44 + index * (512 / Math.max(rows.length - 1, 1));
        const y = value => 117 - ((value - min) / span) * 80;
        return `<article class="sequence-chart-wrap"><strong>${label}</strong><svg viewBox="0 0 600 150" role="img" aria-label="${label}逐轮变化，纵轴 ${format(max)} 至 ${format(min)}"><line x1="42" y1="117" x2="564" y2="117"/><line x1="42" y1="30" x2="42" y2="117"/><polyline style="stroke:${color}" points="${rows.map((row,index)=>`${x(index)},${y(Number(row[key]))}`).join(' ')}"/>${rows.map((row,index)=>`<circle style="fill:${color}" cx="${x(index)}" cy="${y(Number(row[key]))}" r="3.5"><title>第 ${row.epoch} 轮：${format(Number(row[key]))}</title></circle><text x="${x(index)}" y="137" text-anchor="middle">${row.epoch}</text>`).join('')}<text x="40" y="20">${format(max)}</text><text x="40" y="130">${format(min)}</text></svg><small>纵轴独立缩放 · 横轴为轮次</small></article>`;
      };
      target.innerHTML = `<div class="sequence-training-facts"><div><small>Checkpoint 记录轮数</small><strong>${config.epochs}</strong></div><div><small>Checkpoint 隐藏维度</small><strong>${config.hidden_dim}</strong></div><div><small>Checkpoint 初始化种子</small><strong>${config.seed}</strong></div><div><small>训练 / 验证样本 · 脚本设定</small><strong>${recipe.train_rows} / ${recipe.valid_rows}</strong></div><div><small>优化器 / 学习率 · 脚本设定</small><strong>${recipe.optimizer} · ${Number(recipe.learning_rate).toFixed(3)}</strong></div><div><small>Batch size · 脚本设定</small><strong>${recipe.batch_size}</strong></div><div><small>损失函数 · 脚本设定</small><strong>${recipe.loss}</strong></div><div><small>最大词元 · 脚本设定</small><strong>${recipe.max_tokens}</strong></div></div>
        <div class="sequence-chart-grid">${chart('train_loss','训练损失','#d9873e',value=>Number(value).toFixed(3))}${chart('valid_accuracy','验证准确率','#347d80',value=>pct(value))}</div>
        <div class="sequence-table-wrap"><table><thead><tr><th>轮次</th><th>训练损失</th><th>验证准确率</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${row.epoch}</td><td>${Number(row.train_loss).toFixed(4)}</td><td>${pct(row.valid_accuracy)}</td></tr>`).join('')}</tbody></table></div>
        <p class="sequence-checkpoint-note">以上是当前 checkpoint 的历史记录。页面推理继续使用当前权重；表格不是由刚才的输入对照重新训练得到。</p>`;
      status.textContent = `当前模型 checkpoint 的真实训练曲线 · ${rows.length} 轮；其余设置来自重训脚本`;
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('is-error');
    }
  }
  loadTraining();
})();
