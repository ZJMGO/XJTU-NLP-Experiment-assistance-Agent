(() => {
  const $ = id => document.getElementById(id);
  const tasks = {
    embedding: {
      label:'① 输入表示', goal:'把词向量和位置向量合成输入表示',
      why:'ID 只用于查表。真正进入 Encoder 的是两组同维向量逐元素相加后的结果。',
      given:'token_vectors、position_vectors，形状都为 [批次, 词元数, 隐藏维度]。',
      target:'embedding：相同形状；每个位置都包含词的信息和位置信息。',
      template:'embedding = ______', tip:'只写等号右侧的张量表达式。',
      observe:'在结构图选中同一个字，核对词向量、位置向量和相加后的前几维。',
      step:'1', jump:'到结构图看 Embedding ↗', lesson:'encoding'
    },
    attention: {
      label:'② 注意力分数', goal:'算出缩放后的 QKᵀ 分数',
      why:'每个查询位置要与所有 key 位置比较。最后两维做矩阵乘法，并按每头维度缩放。',
      given:'q、k 的形状为 [批次, 头数, 词元数, head_dim]；head_dim 是一个整数。',
      target:'scores 的形状为 [批次, 头数, 查询位置, 被读取位置]。',
      template:'scores = ______', tip:'可使用 @、transpose(-2, -1) 和 head_dim ** 0.5。',
      observe:'选中一个查询位置，先看 Q、K，再看它在分数矩阵中的一整行。',
      step:'2', jump:'到结构图看注意力分数 ↗', lesson:'padding'
    },
    mask: {
      label:'③ Padding Mask', goal:'要让 PAD 列的注意力分数变得极小',
      why:'遮住补齐位置，避免它们参与有效文字的注意力读取。',
      given:'scores 形状为 [批次, 头数, 查询位置, key 位置]；padding_mask 形状为 [批次, 词元数]，True 表示有效字。',
      target:'布尔条件形状为 [批次, 1, 1, key 位置]；只有 PAD 列为 True。',
      template:'scores = scores.masked_fill(______, -1e9)', tip:'只填写 masked_fill 的第一个参数。',
      observe:'对照同一句子有无 Mask 时 PAD 列的注意力权重。',
      step:'3', jump:'到结构图看 Mask ↗', lesson:'padding'
    },
    encoder: {
      label:'④ Encoder 残差', goal:'完成注意力后的残差与归一化',
      why:'注意力输出不能独自取代输入；先做残差相加，再通过 LayerNorm。',
      given:'embedding、attention_out 的形状都是 [批次, 词元数, 隐藏维度]；norm1 是已建立的 LayerNorm。',
      target:'after_attention 形状不变；数值等于归一化后的残差和。',
      template:'after_attention = ______', tip:'可调用 norm1(...)，只写等号右侧。',
      observe:'固定一个字，比较输入向量与注意力后的表示变化。',
      step:'5', jump:'到结构图看 Encoder ↗', lesson:'encoder'
    },
    pooling: {
      label:'⑤ 分类前汇总', goal:'只对有效词元求句向量平均',
      why:'分类器输入的是整句表示。PAD 位置不应参与平均，否则补齐数量会改变句向量。',
      given:'hidden 形状为 [批次, 词元数, 隐藏维度]；valid 形状为 [批次, 词元数]，1 表示有效字。',
      target:'pooled 形状为 [批次, 隐藏维度]；分子是有效位置向量之和，分母是有效词元数。',
      template:'pooled = ______', tip:'可使用 unsqueeze(-1)、sum(dim=1)、clamp(min=1)。',
      observe:'看 Encoder 的逐位置输出如何汇总为分类器输入的句向量。',
      step:'6', jump:'到结构图看分类输出 ↗', lesson:'encoder'
    }
  };
  const drafts = {};
  let selected = 'mask';
  let latest = null;
  let serial = 0;
  let traceRequest = 0;
  let graphSelection = null;

  document.addEventListener('nlp-graph-view', event => {
    const next = {text:event.detail.trace.text, query_index:event.detail.query,
      head_index:event.detail.head};
    if (!graphSelection || next.text !== graphSelection.text || next.query_index !== graphSelection.query_index ||
        next.head_index !== graphSelection.head_index) {
      traceRequest += 1;
      $('practice-trace-result').hidden = true;
      graphSelection = next;
      $('practice-run-real').disabled = !latest || (!latest.correct && latest.error_kind !== 'value');
    }
  });

  function choose(module) {
    if (!tasks[module]) return;
    drafts[selected] = $('lesson-answer').value;
    selected = module;
    latest = null;
    serial += 1;
    traceRequest += 1;
    const task = tasks[module];
    $('practice-module-label').textContent = task.label;
    $('practice-goal').textContent = task.goal;
    $('practice-why').textContent = task.why;
    $('practice-given').textContent = task.given;
    $('practice-target').textContent = task.target;
    $('practice-template').textContent = task.template;
    $('practice-tip').textContent = task.tip;
    $('practice-observe-text').textContent = task.observe;
    $('practice-jump').dataset.showStep = task.step;
    $('practice-jump').textContent = task.jump;
    $('lesson-answer').value = drafts[module] || '';
    $('practice-status').textContent = '写完表达式再检查。';
    $('practice-result').hidden = true;
    $('practice-analysis').hidden = true;
    $('practice-trace-result').hidden = true;
    $('practice-run-real').disabled = true;
    document.querySelectorAll('[data-practice-module]').forEach(button => {
      const active = button.dataset.practiceModule === module;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function render(result) {
    latest = result;
    $('practice-run-real').disabled = !result.correct && result.error_kind !== 'value';
    const panel = $('practice-result');
    panel.hidden = false;
    panel.classList.toggle('success', result.correct);
    panel.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = result.correct ? '检查通过' : '这一步还需要调整';
    const message = document.createElement('p');
    message.textContent = result.message;
    const diagnostic = document.createElement('p');
    diagnostic.textContent = result.diagnostic;
    panel.append(title, message, diagnostic);
    if (result.evidence?.length) {
      const cases = document.createElement('small');
      cases.textContent = result.evidence.map(row => `第 ${row.case} 组：形状 ${JSON.stringify(row.shape)}，数值匹配`).join('；');
      panel.appendChild(cases);
    }
    const analysis = $('practice-analysis');
    analysis.hidden = result.correct || result.error_kind === 'empty';
    if (!analysis.hidden) {
      $('practice-diagnosis').textContent = `先检查：${result.hint}`;
      $('practice-ai-feedback').textContent = result.error_kind === 'length'
        ? '先缩短表达式，再提交检查。' : '正在读取 WhyLab 实验导师的补充建议…';
      const terms = $('practice-search-terms');
      terms.replaceChildren();
      for (const phrase of result.search_terms) {
        const item = document.createElement('span');
        item.textContent = phrase;
        terms.appendChild(item);
      }
    }
  }

  document.querySelectorAll('[data-practice-module]').forEach(button => {
    button.addEventListener('click', () => choose(button.dataset.practiceModule));
  });
  $('lesson-answer').addEventListener('input', () => {
    serial += 1;
    traceRequest += 1;
    latest = null;
    $('practice-result').hidden = true;
    $('practice-analysis').hidden = true;
    $('practice-trace-result').hidden = true;
    $('practice-run-real').disabled = true;
    $('practice-status').textContent = '答案已修改，请重新检查。';
  });

  async function fetchExplanation(module, expression, requestId) {
    try {
      const response = await fetch('/api/practice/explain', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({module,expression})
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '模型建议暂不可用');
      if (requestId !== serial) return;
      $('practice-ai-feedback').textContent = result.ai_feedback
        ? `WhyLab 实验导师建议：${result.ai_feedback.replace(/[*`#]/g,'').trim()}`
        : result.ai_status || '模型未返回补充建议，请先按程序诊断继续。';
    } catch (error) {
      if (requestId === serial) $('practice-ai-feedback').textContent = `补充建议暂不可用：${error.message}。程序判题结果仍有效。`;
    }
  }

  function item(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function renderRealTrace(data) {
    const target = $('practice-trace-result');
    target.replaceChildren();
    target.hidden = false;
    target.appendChild(item('h4','',`本次文本：${data.text}`));
    target.appendChild(item('p','practice-trace-scope',data.scope));
    const facts = item('div','practice-trace-facts');
    const stageText = data.module === 'mask'
      ? `${data.stage.changed_positions} 处遮挡条件不同（参考 ${data.stage.reference_masked}，你的 ${data.stage.student_masked}）`
      : `平均绝对变化 ${data.stage.mean_abs_delta.toFixed(5)} · 位置 ${JSON.stringify(data.stage.sample_index)}：${data.stage.reference_sample} → ${data.stage.student_sample}`;
    for (const [label,value] of [['所选模块输出',stageText],
                                 ['注意力最大变化',String(data.attention.max_abs_delta)],
                                 ['句向量距离',String(data.pooled_l2_delta)],
                                 ['最终类别',`${data.baseline.label} → ${data.student.label}`]]) {
      const card = item('div'); card.append(item('small','',label),item('strong','',value)); facts.appendChild(card);
    }
    target.appendChild(facts);
    const prediction = item('div','practice-trace-probabilities');
    prediction.appendChild(item('h5','','三类概率：参考计算 → 我的表达式'));
    for (const [index,label] of ['正向','中性','负向'].entries()) {
      const row = item('div','practice-probability-row');
      row.append(item('span','',label), item('strong','',
        `${(data.baseline.probabilities[index] * 100).toFixed(1)}% → ${(data.student.probabilities[index] * 100).toFixed(1)}%`));
      prediction.appendChild(row);
    }
    target.appendChild(prediction);
    const attention = item('div','practice-trace-attention');
    attention.appendChild(item('h5','',`注意力头 ${data.attention.head_index + 1} · 查询「${data.attention.query_token}」读取了谁`));
    if (data.attention.max_abs_delta < 0.0001) {
      attention.appendChild(item('p','','两次注意力几乎相同；若模块位于注意力之后，变化会出现在后续句向量和预测中。'));
    } else {
      attention.appendChild(item('p','','按任一版本权重选出最多 8 个位置。紫色是参考计算，青色是你的表达式。'));
      const positions = data.tokens.map((_,index) => index)
        .sort((a,b) => Math.max(data.attention.baseline_weights[b],data.attention.student_weights[b]) -
                         Math.max(data.attention.baseline_weights[a],data.attention.student_weights[a]))
        .slice(0,8).sort((a,b) => a - b);
      for (const index of positions) {
        const row = item('div','practice-attention-row');
        row.appendChild(item('span','',`${index} · ${data.tokens[index]}`));
        for (const [kind,value] of [['reference',data.attention.baseline_weights[index]],
                                    ['student',data.attention.student_weights[index]]]) {
          const bar = item('div',`practice-attention-bar ${kind}`);
          const fill = item('i'); fill.style.width = `${Math.max(0, Math.min(100, value * 100))}%`;
          bar.appendChild(fill); row.appendChild(bar);
          row.appendChild(item('small','',Number(value).toFixed(4)));
        }
        attention.appendChild(row);
      }
      attention.appendChild(item('p','',`PAD 列总权重：${data.attention.baseline_pad_mass.toFixed(4)} → ${data.attention.student_pad_mass.toFixed(4)}。`));
    }
    target.appendChild(attention);
    target.appendChild(item('p','practice-trace-scope',data.label_changed
      ? '这次最终类别也改变了；仍需区分本次观察与对所有文本的结论。'
      : '类别没有改变；请继续看概率、注意力或句向量是否变化。'));
    if (data.truncated) target.appendChild(item('p','practice-trace-scope','这条文本超过 48 个词元；本次模型只读取了前 48 个。'));
  }

  $('practice-run-real').addEventListener('click', async () => {
    if (!latest || !graphSelection) {
      const target = $('practice-trace-result');
      target.hidden = false;
      target.textContent = '请先运行上方的一条文本，再把表达式用于本次模型。';
      return;
    }
    const requestId = ++traceRequest;
    const module = selected;
    const expression = drafts[module];
    const selection = {...graphSelection};
    const target = $('practice-trace-result');
    target.hidden = false;
    target.textContent = '正在用当前账号模型对同一句文本进行两次前向计算…';
    $('practice-run-real').disabled = true;
    try {
      const response = await fetch('/api/practice/trace', {method:'POST',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({module,expression,...selection})});
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '真实文本对照失败');
      if (requestId === traceRequest) renderRealTrace(result);
    } catch (error) {
      if (requestId === traceRequest) target.textContent = error.message;
    } finally {
      if (requestId === traceRequest) $('practice-run-real').disabled = false;
    }
  });

  $('lesson-check').addEventListener('click', async () => {
    const module = selected;
    const expression = $('lesson-answer').value;
    drafts[module] = expression;
    const requestId = ++serial;
    $('lesson-check').disabled = true;
    $('practice-status').textContent = '正在用两组固定张量检查…';
    $('practice-result').hidden = true;
    $('practice-analysis').hidden = true;
    try {
      const response = await fetch('/api/practice/check', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({module,expression})
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '检查失败');
      if (requestId !== serial) return;
      render(result);
      $('practice-status').textContent = result.correct ? '已通过，可以对照结构图观察。' : '程序诊断和下一步建议已显示。';
      if (!result.correct && !['empty','length'].includes(result.error_kind)) {
        fetchExplanation(module, expression, requestId);
      }
    } catch (error) {
      if (requestId === serial) $('practice-status').textContent = error.message;
    } finally { $('lesson-check').disabled = false; }
  });

  $('practice-ask-agent').addEventListener('click', () => {
    if (!latest || latest.correct) return;
    const task = tasks[selected];
    const question = `07 代码练习模块 ${selected}。${latest.next_question} 我的表达式：${drafts[selected] || ''}。程序提示：${latest.diagnostic}。请用 check_code_exercise 核对后，先给我一条排查线索，不要直接给完整答案。`;
    document.dispatchEvent(new CustomEvent('nlp-practice-ask-agent',
      {detail:{lesson:task.lesson, question:question.slice(0, 1000)}}));
  });

  choose('mask');
})();
