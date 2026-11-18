(() => {
  const $ = id => document.getElementById(id);
  const mount = $('encoding-mission');
  const aside = mount.closest('.agent-evidence');
  let demo = null;
  let transfer = null;
  let demoPrediction = '';
  let pendingGraph = null;

  mount.innerHTML = `
    <div class="mission-intro"><span>引导实验 01 / 输入编码</span><h4>同一个字换个位置，模型输入会变吗？</h4>
      <p>目标：分清词表 ID、词向量、位置向量和真正送入 Encoder 的输入向量。全程只追踪一个字，不需要先懂整套 Transformer。</p>
      <div class="mission-formula">词表 ID → 查找词向量<br>词向量 ＋ 位置向量 ＝ 输入向量</div>
      <details><summary>这些词是什么意思？</summary><p><b>词表 ID</b> 是查表用的编号；<b>词向量</b> 是从该编号查出的数值；<b>位置向量</b> 表示这个字出现在哪一格。每格的两种向量逐维相加，才进入后续 Encoder。</p></details>
    </div>
    <div class="mission-progress" aria-label="任务进度"><span class="active" data-mission-step="1">1 先猜</span><span data-mission-step="2">2 查证</span><span data-mission-step="3">3 迁移</span><span data-mission-step="4">4 完成</span></div>
    <section class="mission-stage" id="mission-stage-1"><h5>第一步 · 先选一个猜测</h5>
      <p>对照 A「这家<b>店</b>很好」和 B「这家新<b>店</b>很好」。只在「店」前多了一个「新」。「店」的编号与输入向量会怎样？</p>
      <div class="mission-options" role="group" aria-label="预测店字换位置后的变化">
        <label><input type="radio" name="mission-demo-choice" value="id_same_input_change"><span>ID、词向量不变；位置向量和输入向量会变</span></label>
        <label><input type="radio" name="mission-demo-choice" value="all_change"><span>ID 和所有向量都会变</span></label>
        <label><input type="radio" name="mission-demo-choice" value="none_change"><span>ID 和所有向量都不变</span></label>
        <label><input type="radio" name="mission-demo-choice" value="unsure"><span>还不确定，想先看运行结果</span></label>
      </div><button id="mission-demo-run" type="button" class="mission-primary">提交猜测，运行对照</button>
      <p id="mission-demo-status" class="mission-status" role="status"></p>
    </section>
    <section class="mission-stage" id="mission-stage-2" hidden><h5>第二步 · 对着数值解释</h5>
      <div id="mission-demo-evidence"></div><p id="mission-demo-feedback" class="mission-feedback"></p>
      <div class="mission-graph-links"><button type="button" data-mission-graph="first">在结构图看 A 的「店」</button><button type="button" data-mission-graph="second">在结构图看 B 的「店」</button></div>
      <p class="mission-question">现在你认为，哪句话最能解释看到的变化？</p>
      <div class="mission-options" role="group" aria-label="解释输入编码的变化">
        <label><input type="radio" name="mission-reason-choice" value="position"><span>同一个字查同一词表行；位置变了，所以相加后的输入变了</span></label>
        <label><input type="radio" name="mission-reason-choice" value="sentiment"><span>词表 ID 是情感分数，所以插入一个字会改掉它</span></label>
        <label><input type="radio" name="mission-reason-choice" value="classification"><span>因为最终分类不同，输入向量才跟着变化</span></label>
        <label><input type="radio" name="mission-reason-choice" value="unsure"><span>我还不确定，需要提示</span></label>
      </div>
      <label class="mission-write" for="mission-explanation">用自己的话补一句（至少 12 字）</label>
      <textarea id="mission-explanation" rows="2" maxlength="300" placeholder="我看到「店」的 ID ……，词向量距离 ……，但位置向量距离 ……，所以……"></textarea>
      <button id="mission-explain-check" type="button" class="mission-primary">检查我的解释</button>
      <button id="mission-hint" type="button" class="mission-quiet">给我一条提示</button>
      <button id="mission-ask-agent" type="button" class="mission-quiet">让NLP WhyLab Agent 看我的解释</button>
      <p id="mission-explain-status" class="mission-status" role="status"></p>
    </section>
    <section class="mission-stage" id="mission-stage-3" hidden><h5>第三步 · 换一个字再试</h5>
      <p>现在看 A「这家店<b>好</b>」和 B「这家店真<b>好</b>」。「好」后移一格。你认为它的 ID 和输入向量如何变化？</p>
      <div class="mission-options" role="group" aria-label="迁移练习预测">
        <label><input type="radio" name="mission-transfer-choice" value="id_same_input_change"><span>ID 相同，输入向量变化</span></label>
        <label><input type="radio" name="mission-transfer-choice" value="all_change"><span>ID 和输入向量都变化</span></label>
        <label><input type="radio" name="mission-transfer-choice" value="none_change"><span>ID 和输入向量都不变</span></label>
        <label><input type="radio" name="mission-transfer-choice" value="unsure"><span>还不确定，先查看结果</span></label>
      </div><button id="mission-transfer-run" type="button" class="mission-primary">提交预测，运行新例子</button>
      <div id="mission-transfer-evidence"></div><p id="mission-transfer-status" class="mission-status" role="status"></p>
    </section>
    <section class="mission-stage mission-finish" id="mission-stage-4" hidden><span>本页任务完成</span><h5>你已经走完一次完整实验</h5>
      <p>你先预测了结果，读了两次真实运行中的 ID 与向量距离，再把同一个规则用到另一个字上。</p>
      <p><b>带走的问题：</b>如果进入自注意力计算，邻近的字变化后，同一位置的 Encoder 输出还会保持不变吗？</p>
      <button id="mission-next" type="button" class="mission-quiet">下一站：Encoder 表示 →</button>
    </section>`;

  function option(name) {
    return mount.querySelector(`input[name="${name}"]:checked`)?.value || '';
  }

  function showStep(step) {
    mount.querySelectorAll('[data-mission-step]').forEach(item => {
      const number = Number(item.dataset.missionStep);
      item.classList.toggle('active', number === step);
      item.classList.toggle('done', number < step);
    });
  }

  async function requestComparison(phase) {
    const response = await fetch('/api/experiment/encoding/lesson', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({phase})
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '实验没有运行成功');
    return result;
  }

  function metric(parent, label, value) {
    const row = document.createElement('div');
    row.className = 'mission-metric';
    const name = document.createElement('span'); name.textContent = label;
    const number = document.createElement('b'); number.textContent = value;
    row.append(name, number); parent.appendChild(row);
  }

  function renderComparison(container, result) {
    container.replaceChildren();
    const pair = document.createElement('div');
    pair.className = 'mission-pair';
    for (const observation of [result.first, result.second]) {
      const card = document.createElement('div');
      const text = document.createElement('strong'); text.textContent = observation.input.text;
      const detail = document.createElement('small');
      detail.textContent = `「${result.target_token}」位置 ${observation.selection.position_id} · 词表 ID ${observation.selection.token_id}`;
      card.append(text, detail); pair.appendChild(card);
    }
    container.appendChild(pair);
    const metrics = document.createElement('div');
    metrics.className = 'mission-metrics';
    metric(metrics, '两次词表 ID', `${result.first.selection.token_id} → ${result.second.selection.token_id}`);
    metric(metrics, '词向量距离', result.comparison.token_vector_distance.toFixed(4));
    metric(metrics, '位置向量距离', result.comparison.position_vector_distance.toFixed(4));
    metric(metrics, '输入向量距离', result.comparison.input_vector_distance.toFixed(4));
    container.appendChild(metrics);
    const calculation = document.createElement('div');
    calculation.className = 'mission-calculation';
    const heading = document.createElement('b');
    heading.textContent = '自己验算第 1 维';
    calculation.appendChild(heading);
    for (const [label, observation] of [['A',result.first],['B',result.second]]) {
      const line = document.createElement('span');
      line.textContent = `${label}：${observation.vectors.token_sample[0].toFixed(4)} ＋ ${observation.vectors.position_sample[0].toFixed(4)} ≈ ${observation.vectors.combined_sample[0].toFixed(4)}`;
      calculation.appendChild(line);
    }
    container.appendChild(calculation);
    const note = document.createElement('p');
    note.className = 'mission-evidence-note';
    note.textContent = '距离为 0 表示两次向量相同；大于 0 表示至少有一个维度变化。这里比较完整向量，不只看屏幕上的前几维。';
    container.appendChild(note);
  }

  function expectedChoice(result) {
    const stableId = result.comparison.same_token_id;
    const changedInput = result.comparison.input_vector_distance > 0.0001;
    if (stableId && changedInput) return 'id_same_input_change';
    if (!stableId && changedInput) return 'all_change';
    return 'none_change';
  }

  $('mission-demo-run').addEventListener('click', async () => {
    const prediction = option('mission-demo-choice');
    if (!prediction) { $('mission-demo-status').textContent = '先选一个猜测；选“不确定”也可以。'; return }
    demoPrediction = prediction;
    const button = $('mission-demo-run'); button.disabled = true;
    $('mission-demo-status').textContent = '正在用当前账号的模型运行两句话…';
    try {
      demo = await requestComparison('demo');
      renderComparison($('mission-demo-evidence'), demo);
      $('mission-stage-2').hidden = false;
      showStep(2);
      const correct = expectedChoice(demo);
      $('mission-demo-feedback').textContent = prediction === 'unsure'
        ? '先看两次 ID，再看三组距离。哪项为 0？哪项大于 0？'
        : prediction === correct ? '你的预测与这次运行一致。继续解释为什么。'
        : prediction === 'all_change' ? '先核对两次 ID 和词向量距离：插入字发生在目标字前，目标字本身是否变了？'
        : '先核对位置编号，以及位置向量和输入向量的距离。';
      $('mission-demo-status').textContent = '数据已显示。继续完成第二步。';
      window.runGraphInput?.(demo.first.input.text);
      $('mission-stage-2').scrollIntoView({behavior:'smooth',block:'nearest'});
    } catch (error) { $('mission-demo-status').textContent = error.message }
    finally { button.disabled = false }
  });

  $('mission-hint').addEventListener('click', () => {
    if (!demo) { $('mission-explain-status').textContent = '先运行上方两句话。'; return }
    $('mission-explain-status').textContent = `提示：两次「${demo.target_token}」的 ID 都是 ${demo.first.selection.token_id}。再比较“词向量距离”和“位置向量距离”，想想它们由什么决定。`;
  });

  $('mission-ask-agent').addEventListener('click', () => {
    if (!demo) return;
    const ownExplanation = $('mission-explanation').value.trim();
    const predictionText = {id_same_input_change:'ID 和词向量不变，位置向量和输入向量会变',
      all_change:'ID 和所有向量都会变',none_change:'ID 和所有向量都不变',unsure:'还不确定'};
    const question = $('agent-question');
    question.value = `我在输入编码双句实验中预测：${predictionText[demoPrediction] || '还不确定'}。我看到「店」的 ID 为 ${demo.first.selection.token_id}，词向量距离 ${demo.comparison.token_vector_distance}，位置向量距离 ${demo.comparison.position_vector_distance}。我的解释是：${ownExplanation || '我还没有想清楚'}。请读取 demo 双句对照，只指出我最需要核查的一点，给一条提示。`;
    question.focus();
    document.querySelector('.agent-chat').scrollIntoView({behavior:'smooth',block:'nearest'});
  });

  $('mission-explain-check').addEventListener('click', () => {
    if (!demo) return;
    const choice = option('mission-reason-choice');
    const explanation = $('mission-explanation').value.trim();
    if (!choice) { $('mission-explain-status').textContent = '先选择一句解释；不确定时可以点提示。'; return }
    if (choice !== 'position') {
      $('mission-explain-status').textContent = choice === 'sentiment'
        ? '再看两次相同的词表 ID：它是查找行号，不表示情感分数。'
        : choice === 'classification' ? '这里比较的是进入 Encoder 之前的输入；最终分类还没有计算。'
        : '观察词向量距离为 0、位置向量距离大于 0，再试一次。';
      return;
    }
    if (explanation.length < 12) {
      $('mission-explain-status').textContent = '选择正确了。请再用至少 12 个字写下你看到的数值及解释。';
      $('mission-explanation').focus();
      return;
    }
    $('mission-explain-status').textContent = '概念选择正确，自己的解释也已记录在本页。试着把规则用到另一个字。';
    $('mission-stage-3').hidden = false;
    showStep(3);
    $('mission-stage-3').scrollIntoView({behavior:'smooth',block:'nearest'});
  });

  $('mission-transfer-run').addEventListener('click', async () => {
    const prediction = option('mission-transfer-choice');
    if (!prediction) { $('mission-transfer-status').textContent = '先选一个猜测；选“不确定”也可以。'; return }
    const button = $('mission-transfer-run'); button.disabled = true;
    $('mission-transfer-status').textContent = '正在运行新例子…';
    try {
      transfer = await requestComparison('transfer');
      renderComparison($('mission-transfer-evidence'), transfer);
      const correct = expectedChoice(transfer);
      if (prediction === correct) {
        $('mission-transfer-status').textContent = '这次判断与实际数值一致，任务完成。';
        $('mission-stage-4').hidden = false;
        showStep(4);
        $('mission-stage-4').scrollIntoView({behavior:'smooth',block:'nearest'});
      } else {
        $('mission-transfer-status').textContent = '请比较两次 ID 和输入向量距离，再修改上面的选项重试。结果已保留；重试只会重新读取同一模型。';
      }
    } catch (error) { $('mission-transfer-status').textContent = error.message }
    finally { button.disabled = false }
  });

  mount.querySelectorAll('[data-mission-graph]').forEach(button => button.addEventListener('click', () => {
    if (!demo) return;
    const observation = button.dataset.missionGraph === 'first' ? demo.first : demo.second;
    pendingGraph = {text:observation.input.text, position:observation.selection.query_index};
    window.runGraphInput?.(pendingGraph.text);
  }));
  document.addEventListener('nlp-graph-view', event => {
    if (pendingGraph && event.detail.trace.text === pendingGraph.text) {
      window.showGraphEvidence?.({step:1, query_index:pendingGraph.position},pendingGraph.text);
      pendingGraph = null;
    }
  });
  $('mission-next').addEventListener('click', () => document.querySelector('[data-agent-lesson="encoder"]').click());
  document.addEventListener('nlp-agent-lesson', event => {
    const active = event.detail.lesson === 'encoding';
    mount.hidden = !active;
    aside.classList.toggle('mission-mode', active);
  });
  document.addEventListener('nlp-training-complete', () => {
    demo = transfer = null;
    demoPrediction = '';
    pendingGraph = null;
    mount.querySelectorAll('input[type="radio"]').forEach(input => {input.checked = false});
    $('mission-explanation').value = '';
    for (const id of ['mission-stage-2','mission-stage-3','mission-stage-4']) $(id).hidden = true;
    for (const id of ['mission-demo-evidence','mission-transfer-evidence','mission-demo-status',
                      'mission-demo-feedback','mission-explain-status','mission-transfer-status']) $(id).replaceChildren();
    showStep(1);
  });
})();
