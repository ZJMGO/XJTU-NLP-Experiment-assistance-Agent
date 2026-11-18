(() => {
  const $ = id => document.getElementById(id);
  const pct = value => `${(Number(value) * 100).toFixed(1)}%`;
  let current = null;
  let sessionId = null;
  let configured = false;
  let serial = 0;
  let hypothesis = '';
  let experimentEvidence = null;
  let lesson = 'padding';
  const LESSONS = {
    encoding: {
      goal:'追踪原文如何变成词元、词表 ID 和带位置的向量。',
      prediction:'选中位置会被切成什么词元？它的 ID 代表什么？加入位置向量后，数值会怎样变化？',
      reflection:'对照词元、ID 和前三组向量数值：哪项是查找行号，哪项是真正送入模型的表示？',
      inspect:'提交预测，查看编码',
      waiting:'运行上方文本后，预测分词与 ID，再读取实际编码结果。',
      checklist:['词元是否按你预想切开？未知词是否映射到 1？','词表 ID 是编号还是向量数值？','前 6 维能否逐项验证词向量加位置向量？'],
      prompts:[['解释词表 ID','这个位置的词表 ID 是什么意思？请结合本次实际分词和向量数值引导我。'],['比较两种向量','这个位置的词向量与位置向量如何组成最终输入？请结合本次数值说明。']],
      endpoint:'/api/experiment/encoding', tool:'inspect_encoding'
    },
    padding: {
      goal:'观察有无 mask 时 PAD 注意力与预测的变化。',
      prediction:'如果去掉 padding mask，你预计 PAD 列的注意力和最终分类会怎样？',
      reflection:'你的预测与结果一致吗？请指出一处具体数值，并解释它说明了什么。',
      inspect:'提交预测，查看对照',
      waiting:'运行上方文本后，写下预测并查看同一模型有无 mask 的真实结果。',
      checklist:['当前文本有多少个 PAD？','有无 mask 时 PAD 总注意力差多少？','分类类别是否真的改变？若没有，概率如何变？'],
      prompts:[['分析 mask 对照','这句话去掉 padding mask 后，PAD 列的注意力和预测发生了什么？先引导我观察，不要直接给完整结论。'],['给一个代码提示','我不知道 padding mask 的代码该怎么写，请先给我一个提示。']],
      endpoint:'/api/experiment/padding', tool:'compare_padding'
    },
    encoder: {
      goal:'比较同一位置经过注意力、FFN 后的向量变化。',
      prediction:'选中词元经过注意力与 FFN 后，向量会保持原样吗？你预计哪些数值会变化？',
      reflection:'指出至少一组前后向量或范数的数值变化；它能说明什么，又不能证明什么？',
      inspect:'提交预测，查看表示',
      waiting:'运行上方文本后，预测表示变化，再读取实际 Encoder 输出。',
      checklist:['输入、注意力后、FFN 输出的范数各是多少？','输入到 Encoder 输出的距离是否为 0？','这些数值能否单独证明某个字导致分类？'],
      prompts:[['追踪表示变化','选中词元从 Embedding 到 Encoder 输出发生了什么数值变化？请结合本次运行讲解。'],['解释 FFN','FFN 输出怎样进入最终表示？请给我一个基于本次向量的观察提示。']],
      endpoint:'/api/experiment/encoder', tool:'inspect_encoder'
    }
  };

  function resetJournal() {
    hypothesis = '';
    experimentEvidence = null;
    $('agent-hypothesis').value = '';
    $('agent-reflection').value = '';
    $('agent-journal-status').textContent = '先预测，再看这次运行的实验依据。';
    $('agent-journal-result').textContent = '';
    $('agent-save-reflection').disabled = true;
  }

  function selectLesson(next) {
    if (!LESSONS[next]) return;
    lesson = next;
    sessionId = null;
    serial++;
    resetJournal();
    const config = LESSONS[lesson];
    $('agent-lesson-goal').textContent = config.goal;
    $('agent-hypothesis-prompt').textContent = config.prediction;
    $('agent-reflection-prompt').textContent = config.reflection;
    $('agent-inspect').textContent = config.inspect;
    $('agent-evidence-body').textContent = config.waiting;
    const checklist = $('agent-checklist');
    checklist.replaceChildren();
    for (const question of config.checklist) {
      const item = document.createElement('li');
      item.textContent = question;
      checklist.appendChild(item);
    }
    document.querySelectorAll('[data-agent-lesson]').forEach(button => {
      const active = button.dataset.agentLesson === lesson;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('[data-agent-prompt]').forEach((button, index) => {
      button.textContent = config.prompts[index][0];
      button.dataset.agentPrompt = config.prompts[index][1];
    });
    $('agent-thread').replaceChildren();
    message('assistant', lesson === 'encoding'
      ? '输入编码有一节完整的引导任务。直接从右侧第一步开始；看完数值后，也可以让我只提示你最需要核查的一点。'
      : `当前主题：${document.querySelector('[data-agent-lesson].active').textContent}。先选中上方一个词元，写下预测，再查看本次运行的数值。`);
    document.dispatchEvent(new CustomEvent('nlp-agent-lesson', {detail:{lesson}}));
  }

  async function request(path, payload) {
    const response = await fetch(path, payload ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)} : undefined);
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '请求失败');
    return result;
  }

  function appendInline(container, source) {
    const pattern = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|`([^`\n]+)`/g;
    let start = 0;
    for (const match of source.matchAll(pattern)) {
      container.appendChild(document.createTextNode(source.slice(start, match.index)));
      const node = document.createElement(match[1] ? 'strong' : match[2] ? 'em' : 'code');
      node.textContent = match[1] || match[2] || match[3];
      container.appendChild(node);
      start = match.index + match[0].length;
    }
    container.appendChild(document.createTextNode(source.slice(start)));
  }

  function renderMessage(container, content) {
    const lines = content.trim().split(/\n+/);
    for (const line of lines) {
      const item = document.createElement('p');
      appendInline(item, line.replace(/^\s{0,3}(?:#{1,3}\s+|[-*]\s+|\d+[.)]\s+)/, ''));
      container.appendChild(item);
    }
  }

  function message(role, content) {
    const item = document.createElement('div');
    item.className = `agent-message ${role}`;
    const caption = document.createElement('small');
    caption.textContent = role === 'user' ? '你' : 'NLP WhyLab Agent';
    const body = document.createElement('div');
    body.className = 'agent-message-body';
    renderMessage(body, content);
    item.append(caption, body);
    $('agent-thread').appendChild(item);
    $('agent-thread').scrollTop = $('agent-thread').scrollHeight;
  }

  function metricGrid(target, rows) {
    const metrics = document.createElement('div');
    metrics.className = 'evidence-metrics';
    for (const [label, value] of rows) {
      const cell = document.createElement('div');
      const small = document.createElement('small'); small.textContent = label;
      const strong = document.createElement('strong'); strong.textContent = value;
      cell.append(small, strong); metrics.appendChild(cell);
    }
    target.appendChild(metrics);
  }

  function jumpLinks(target, refs, text) {
    const links = document.createElement('div'); links.className = 'evidence-jumps';
    for (const [label, ref] of refs) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = `${label} ↗`;
      button.disabled = !current || current.text !== text;
      button.addEventListener('click', () => window.showGraphEvidence?.(ref, text));
      links.appendChild(button);
    }
    target.appendChild(links);
  }

  function evidenceNote(target, content) {
    const note = document.createElement('p');
    note.className = 'evidence-note';
    note.textContent = content;
    target.appendChild(note);
  }

  function renderEvidence(item, text) {
    const target = $('agent-evidence-body');
    target.replaceChildren();
    if (item.tool === 'check_mask_expression') {
      const note = document.createElement('div');
      note.className = `evidence-check${item.result.correct ? '' : ' error'}`;
      note.textContent = `程序检查：${item.result.message}`;
      target.appendChild(note);
      return;
    }
    const data = item.result;
    if (data.experiment === 'input_encoding') {
      const title = document.createElement('div');
      title.className = 'evidence-input';
      title.textContent = `「${data.input.text}」 · 选中位置 ${data.selection.query_index}`;
      target.appendChild(title);
      const tokens = document.createElement('div');
      tokens.className = 'evidence-tokens';
      for (const entry of data.tokens) {
        const chip = document.createElement('span');
        chip.className = `evidence-token${entry.index === data.selection.query_index ? ' selected' : ''}${entry.known ? '' : ' unknown'}`;
        chip.textContent = `${entry.token} · ${entry.id}`;
        chip.title = `位置 ${entry.index}，词表 ID ${entry.id}${entry.known ? '' : '，未登录词'}`;
        tokens.appendChild(chip);
      }
      target.appendChild(tokens);
      metricGrid(target, [['选中词元', data.selection.query_token], ['词表 ID', String(data.selection.token_id)],
        ['位置编号', String(data.selection.position_id)], ['未登录词 / 有效词元', `${data.input.unknown_token_count} / ${data.input.valid_token_count}`]]);
      const vectors = document.createElement('div');
      vectors.className = 'evidence-vectors';
      vectors.textContent = `前 6 维数值（总维度 ${data.vectors.dimension}）\n词向量：${data.vectors.token_sample.join('，')}\n位置向量：${data.vectors.position_sample.join('，')}\n相加后：${data.vectors.combined_sample.join('，')}`;
      target.appendChild(vectors);
      evidenceNote(target, `词表 ID 是查找行号，不是情感分数。${data.input.truncated ? `原文有 ${data.input.original_token_count} 个词元，超过长度限制，已截断。` : `补齐了 ${data.input.pad_token_count} 个 PAD 位置。`}`);
      jumpLinks(target, [['定位分词', data.evidence_refs.tokenization], ['定位向量相加', data.evidence_refs.embedding]], text);
      return;
    }
    if (data.experiment === 'encoder_representation') {
      const title = document.createElement('div');
      title.className = 'evidence-input';
      title.textContent = `「${data.input.text}」 · 观察「${data.selection.query_token}」（位置 ${data.selection.query_index}）`;
      target.appendChild(title);
      metricGrid(target, [['输入向量范数', data.vectors.embedding_norm.toFixed(4)],
        ['注意力后范数', data.vectors.after_attention_norm.toFixed(4)],
        ['FFN 输出范数', data.vectors.ffn_norm.toFixed(4)],
        ['Encoder 输出范数', data.vectors.encoder_norm.toFixed(4)],
        ['输入到输出的距离', data.vectors.embedding_to_encoder_distance.toFixed(4)],
        ['本次预测类别', data.prediction.label]]);
      const vectors = document.createElement('div');
      vectors.className = 'evidence-vectors';
      vectors.textContent = `前 6 维数值（总维度 ${data.vectors.dimension}）\n输入向量：${data.vectors.embedding_sample.join('，')}\n注意力后：${data.vectors.after_attention_sample.join('，')}\nFFN 输出：${data.vectors.ffn_sample.join('，')}\nEncoder 输出：${data.vectors.encoder_sample.join('，')}`;
      target.appendChild(vectors);
      evidenceNote(target, '范数和距离显示这次前向推理的数值变化；不能仅凭它们判断这个字对分类的因果贡献。');
      jumpLinks(target, [['定位输入向量', data.evidence_refs.embedding], ['定位 Encoder', data.evidence_refs.encoder], ['定位预测', data.evidence_refs.prediction]], text);
      return;
    }
    if (data.experiment !== 'padding_mask_comparison') return;
    const title = document.createElement('div');
    title.className = 'evidence-input';
    title.textContent = `「${data.input.text}」 · 查询 ${data.selection.query_token}（位置 ${data.selection.query_index}）· 头 ${data.selection.head_index + 1}`;
    target.appendChild(title);
    const metrics = document.createElement('div');
    metrics.className = 'evidence-metrics';
    const rows = [
      ['PAD 数量', `${data.input.pad_token_count} / ${data.model.max_length}`],
      ['有 mask 时 PAD 总权重', data.attention.masked.pad_attention_mass.toFixed(4)],
      ['无 mask 时 PAD 总权重', data.attention.unmasked.pad_attention_mass.toFixed(4)],
      ['预测类别', `${data.prediction.masked.label} → ${data.prediction.unmasked.label}`],
    ];
    for (const [label, value] of rows) {
      const cell = document.createElement('div');
      const small = document.createElement('small'); small.textContent = label;
      const strong = document.createElement('strong'); strong.textContent = value;
      cell.append(small, strong); metrics.appendChild(cell);
    }
    target.appendChild(metrics);
    const detail = document.createElement('p');
    detail.className = 'evidence-note';
    const probs = data.prediction.probability_delta_masked_minus_unmasked;
    detail.textContent = data.input.pad_token_count
      ? `预测${data.prediction.label_changed ? '改变了类别' : '类别未变'}。概率差（有 mask 减去无 mask）：${Object.entries(probs).map(([label,value])=>`${label} ${pct(value)}`).join('，')}。注意力权重不能单独证明分类原因。`
      : '这句话占满 48 个位置，没有 PAD；可换一条较短文本观察遮挡效果。';
    target.appendChild(detail);
    const links = document.createElement('div'); links.className = 'evidence-jumps';
    for (const [label, ref] of [['定位 Mask',data.evidence_refs.mask],['定位注意力',data.evidence_refs.attention],['定位预测',data.evidence_refs.prediction]]) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = `${label} ↗`;
      button.disabled = !current || current.text !== text;
      button.addEventListener('click', () => window.showGraphEvidence?.(ref, text));
      links.appendChild(button);
    }
    target.appendChild(links);
  }

  document.addEventListener('nlp-graph-view', event => {
    const {trace, query, head} = event.detail;
    if (current && current.text !== trace.text) {
      sessionId = null;
      serial++;
      resetJournal();
      $('agent-thread').replaceChildren();
      message('assistant', '已切换输入文本。围绕这次运行继续提问，我会重新读取对应的实验数据。');
      $('agent-evidence-body').textContent = LESSONS[lesson].waiting;
    }
    current = {text:trace.text, query_index:query, head_index:head};
    $('agent-inspect').disabled = false;
    $('agent-send').disabled = !configured;
  });

  document.addEventListener('nlp-training-complete', () => {
    sessionId = null;
    serial++;
    current = null;
    resetJournal();
    $('agent-inspect').disabled = true;
    $('agent-send').disabled = true;
    $('agent-thread').replaceChildren();
    message('assistant', '模型刚完成重新训练。请围绕新权重下的结果重新提问。');
    $('agent-evidence-body').textContent = `旧权重的证据已清除。${LESSONS[lesson].waiting}`;
  });

  $('agent-inspect').addEventListener('click', async () => {
    if (!current) return;
    const guess = $('agent-hypothesis').value.trim();
    if (guess.length < 8) {
      $('agent-journal-status').textContent = '先写下至少一句预测，或写出你准备验证的问题。';
      $('agent-hypothesis').focus();
      return;
    }
    hypothesis = guess;
    const snapshot = {...current};
    const button = $('agent-inspect'); button.disabled = true;
    $('agent-journal-status').textContent = '预测已记录，正在读取本次运行的数据…';
    $('agent-evidence-body').textContent = '正在读取当前账号模型的真实计算结果…';
    try {
      const selectedLesson = lesson;
      const result = await request(LESSONS[selectedLesson].endpoint, snapshot);
      if (current?.text === snapshot.text && lesson === selectedLesson) {
        experimentEvidence = result;
        renderEvidence({tool:LESSONS[selectedLesson].tool,result}, snapshot.text);
        $('agent-save-reflection').disabled = false;
        $('agent-journal-status').textContent = '数据已读取。请根据上方数值写下自己的解释。';
      }
    } catch (error) { $('agent-evidence-body').textContent = error.message; $('agent-journal-status').textContent = '实验未运行成功，可修改后重试。' }
    finally { button.disabled = !current }
  });

  $('agent-save-reflection').addEventListener('click', () => {
    const explanation = $('agent-reflection').value.trim();
    if (!experimentEvidence || !current || experimentEvidence.input.text !== current.text) return;
    if (explanation.length < 12) {
      $('agent-journal-result').textContent = '请指出至少一处观察到的数值，并写出你自己的解释。';
      $('agent-reflection').focus();
      return;
    }
    $('agent-journal-result').textContent = '本轮预测与解释已记录。你可以修改后再次提交。';
    if (configured) send(`当前实验主题：${lesson}。这是我在看结果前的预测：${hypothesis}\n这是我根据实验数据写的解释：${explanation}\n请先指出我解释中最需要核查的一点，给我一个提示，不要替我写完整实验结论。`);
    else $('agent-journal-result').textContent += ' 服务端接入模型后，可让NLP WhyLab Agent 针对你的解释给反馈。';
  });

  async function send(text) {
    if (!text.trim() || !current || !configured) return;
    const snapshot = {...current}, requestId = ++serial;
    message('user', text.trim());
    $('agent-question').value = '';
    $('agent-send').disabled = true;
    try {
      const result = await request('/api/agent', {...snapshot, lesson, message:text.trim(), session_id:sessionId});
      if (serial !== requestId || current?.text !== snapshot.text) return;
      sessionId = result.session_id;
      message('assistant', result.reply);
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
      if (result.evidence?.length) renderEvidence(result.evidence.at(-1), snapshot.text);
    } catch (error) {
      if (serial === requestId) message('assistant', error.message);
    } finally { $('agent-send').disabled = !configured || !current }
  }

  $('agent-form').addEventListener('submit', event => {event.preventDefault(); send($('agent-question').value)});
  $('agent-question').addEventListener('keydown', event => {if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {event.preventDefault();send(event.target.value)}});
  document.querySelectorAll('[data-agent-prompt]').forEach(button => button.addEventListener('click', () => {
    $('agent-question').value = button.dataset.agentPrompt;
    $('agent-question').focus();
  }));
  document.querySelectorAll('[data-agent-lesson]').forEach(button => button.addEventListener('click', () => selectLesson(button.dataset.agentLesson)));
  document.addEventListener('nlp-practice-ask-agent', event => {
    const targetLesson = event.detail?.lesson;
    if (LESSONS[targetLesson]) selectLesson(targetLesson);
    $('agent-question').value = String(event.detail?.question || '').slice(0, 1000);
    $('agent').scrollIntoView({behavior:'smooth', block:'start'});
    $('agent-question').focus({preventScroll:true});
  });
  selectLesson('padding');

  request('/api/agent/status').then(status => {
    configured = Boolean(status.configured);
    $('agent-save-reflection').textContent = configured ? '记录解释并请NLP WhyLab点评' : '记录我的解释';
    $('agent-status').textContent = configured ? '模型已接入 · 可提问' : '服务端尚未接入模型 · 可先查看实验依据';
    $('agent-status').classList.toggle('offline', !configured);
    $('agent-send').disabled = !configured || !current;
  }).catch(error => {
    $('agent-status').textContent = `状态读取失败：${error.message}`;
    $('agent-status').classList.add('offline');
    $('agent-send').disabled = true;
  });
})();
