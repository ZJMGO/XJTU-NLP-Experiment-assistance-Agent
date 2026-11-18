(() => {
  const $ = id => document.getElementById(id);
  const app = {
    grammar: 'cfg', trace: null, index: 0, serial: 0, comparing: false,
    lesson: 'cfg-derivation', configured: false, sessionId: null,
    evidence: null, hypothesis: '',
  };
  const LESSONS = {
    'cfg-derivation': {
      goal: '核对每步如何替换一个非终结符，并与目标字符串逐位对应。',
      prompt: '在当前 CFG 下，输入串能否由 S 推导？哪条规则负责继续配对、哪条规则负责结束？',
      checklist: ['每一步是否只替换一个 S？', 'a 与 b 是否数量相等且顺序成段？', '最后是否使用 S → ε？'],
    },
    'csg-context': {
      goal: '观察上下文规则怎样在局部条件成立时同步生成三组终结符。',
      prompt: '当前 CSG 规则左部包含了哪些上下文？请先预测输入的三组计数是否一致。',
      checklist: ['CB → BC 是否只交换相邻的 C 与 B？', 'aB、bB、bC、cC 在何处匹配？', 'a、b、c 是否各出现 n 次？'],
    },
    comparison: {
      goal: '固定同一输入，只改变示例文法；将判断限制在本页明确列出的语言。',
      prompt: '同一串在 CFG 与 CSG 示例中的成员判断是否相同？你会用什么计数或推导作证？',
      checklist: ['是否保持输入完全相同？', '两个示例语言各自要求什么计数？', '有限样例能说明什么，又不能证明什么？'],
    },
  };
  const GRAMMARS = {
    cfg: {
      title: 'CFG 产生式', label: 'A → α',
      explain: '每一步只替换一个非终结符；替换不受相邻符号限制。',
      note: '示例语言为 aⁿbⁿ（n ≥ 0）。这只描述本页列出的 CFG，不代表所有上下文无关语言。',
    },
    csg: {
      title: 'CSG 产生式', label: '|RHS| ≥ |LHS|',
      explain: '本页使用非收缩规则：右部长度不小于左部；左部可由多个相邻符号组成。',
      note: '这里按非收缩 Type-1 形式展示：规则右部长度不短于左部。示例语言限于 1 ≤ n ≤ 4。',
    },
  };
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const show = (id, value) => { const node = $(id); if (node) node.textContent = value; };
  const emptyMark = '<span class="grammar-epsilon">ε</span>';
  const formHTML = value => value === '' ? emptyMark : esc(value);

  async function request(url, body) {
    const response = await fetch(url, body ? {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body),
    } : {});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '请求失败，请稍后重试。');
    return result;
  }

  function invalidate(message = '输入或文法已改变，请重新运行。') {
    app.serial += 1;
    app.trace = null;
    app.evidence = null;
    app.sessionId = null;
    $('grammar-error').hidden = true;
    $('grammar-compare').disabled = true;
    $('grammar-comparison').hidden = true;
    $('grammar-inspect').disabled = true;
    $('grammar-save').disabled = true;
    $('grammar-run').disabled = false;
    $('grammar-run').removeAttribute('aria-busy');
    $('grammar-run').textContent = '运行分析';
    show('grammar-result', '等待运行');
    show('grammar-counts', 'a — · b — · c —');
    show('grammar-step-count', '—');
    show('grammar-trace-badge', '等待运行');
    show('grammar-step-label', '— / —');
    show('grammar-current-form', 'S');
    show('grammar-current-rule', message);
    $('grammar-step-list').innerHTML = '<div class="grammar-empty">提交预测并运行后，这里会显示从起始符号到输入串的逐步推导。</div>';
    $('grammar-prev').disabled = true;
    $('grammar-next').disabled = true;
    show('grammar-agent-evidence', '运行后可读取文法、输入计数与当前推导步骤。');
    show('grammar-journal-status', '先运行文法，再提交预测。');
    show('grammar-reflection-status', '');
    $('grammar-agent-send').disabled = !app.configured || !app.trace;
    document.querySelector('.grammar-result-strip').classList.remove('has-result', 'prediction-correct', 'prediction-wrong');
  }

  function renderRules() {
    const config = GRAMMARS[app.grammar];
    show('grammar-rules-title', config.title);
    show('grammar-rule-class', config.label);
    show('grammar-rules-explain', config.explain);
    show('grammar-rule-note', config.note);
    show('grammar-input-note', app.grammar === 'cfg'
      ? '仅使用小写 a、b、c；最多 16 个符号。清空输入可测试 CFG 的 ε 规则。'
      : '仅使用小写 a、b、c；本页 CSG 推导演示 n ≤ 4（最多 12 个有效符号）。');
    const rules = app.grammar === 'cfg'
      ? [['S', 'aSb'], ['S', 'ε']]
      : [['S', 'aSBC'], ['S', 'aBC'], ['CB', 'BC'], ['aB', 'ab'], ['bB', 'bb'], ['bC', 'bc'], ['cC', 'cc']];
    $('grammar-production-list').innerHTML = rules.map(([lhs, rhs]) => `<li><code>${esc(lhs)} → ${rhs === 'ε' ? emptyMark : esc(rhs)}</code></li>`).join('');
    document.querySelectorAll('[data-grammar]').forEach(button => {
      const selected = button.dataset.grammar === app.grammar;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  function selectedStep() { return app.trace?.steps?.[app.index] || null; }

  function renderStep() {
    const steps = app.trace?.steps || [];
    const step = selectedStep();
    $('grammar-step-list').innerHTML = steps.map((item, index) => {
      const label = item.evidence_only ? '成员检查' : `第 ${index + 1} 步`;
      const detail = item.evidence_only ? item.reason : `${item.rule}  ·  位置 ${item.position + 1}`;
      return `<button type="button" class="grammar-step ${index === app.index ? 'active' : ''} ${item.evidence_only ? 'evidence-only' : ''}" data-step-index="${index}" aria-current="${index === app.index ? 'step' : 'false'}"><span>${label}</span><strong>${formHTML(item.form)}</strong><small>${esc(detail || '')}</small></button>`;
    }).join('');
    $('grammar-step-list').querySelectorAll('[data-step-index]').forEach(button => button.addEventListener('click', () => selectStep(Number(button.dataset.stepIndex))));
    show('grammar-step-label', steps.length ? `${app.index + 1} / ${steps.length}` : '— / —');
    $('grammar-prev').disabled = !steps.length || app.index === 0;
    $('grammar-next').disabled = !steps.length || app.index >= steps.length - 1;
    if (!step) return;
    show('grammar-current-form', step.form === '' ? 'ε（空串）' : step.form);
    if (step.evidence_only) {
      show('grammar-current-rule', `没有可展示的产生式推导。${step.reason}`);
    } else {
      const before = step.before === '' ? 'ε' : step.before;
      const after = step.after === '' ? 'ε' : step.after;
      show('grammar-current-rule', `${before}  ⇒  ${after}　|　${step.rule}（位置 ${step.position + 1}）`);
    }
  }

  function selectStep(index) {
    if (!app.trace || index === app.index) return;
    app.serial += 1;
    app.index = index;
    app.evidence = null;
    app.sessionId = null;
    $('grammar-save').disabled = true;
    $('grammar-agent-evidence').textContent = '推导步骤已改变，请重新提交预测以读取对应证据。';
    renderStep();
  }

  function renderTrace(trace, prediction) {
    app.trace = trace;
    app.index = 0;
    const accepted = trace.accepted;
    const resultText = accepted ? '属于该示例语言' : '不属于该示例语言';
    const matches = prediction === (accepted ? 'yes' : 'no');
    show('grammar-result', `${resultText} · ${matches ? '预测正确' : '预测待修正'}`);
    show('grammar-counts', `a ${trace.counts.a} · b ${trace.counts.b} · c ${trace.counts.c}`);
    show('grammar-step-count', trace.steps.length ? `${trace.steps.length} 个状态` : '无推导轨迹');
    show('grammar-trace-badge', accepted ? `${trace.steps.length} 条产生式` : '计数 / 结构证据');
    const strip = document.querySelector('.grammar-result-strip');
    strip.classList.add('has-result');
    strip.classList.toggle('prediction-correct', matches);
    strip.classList.toggle('prediction-wrong', !matches);
    $('grammar-step-list').classList.toggle('is-rejected', !accepted);
    renderStep();
    $('grammar-compare').disabled = false;
    $('grammar-inspect').disabled = $('grammar-hypothesis').value.trim().length < 8;
    $('grammar-agent-send').disabled = !app.configured || !app.trace;
    $('grammar-save').disabled = !app.evidence || $('grammar-reflection').value.trim().length < 12;
    show('grammar-live-cfg', app.grammar === 'cfg' ? resultText : '等待 CFG 运行');
    show('grammar-live-csg', app.grammar === 'csg' ? resultText : '等待 CSG 运行');
    $('grammar-inspect').textContent = '提交预测，读取证据';
    $('grammar-journal-status').textContent = '请写下判断和准备核对的证据。';
    $('grammar-reflection-status').textContent = '';
    restoreReflection();
  }

  async function run() {
    const text = $('grammar-text').value;
    const prediction = $('grammar-prediction').value;
    if (!prediction) {
      $('grammar-error').hidden = false;
      $('grammar-error').textContent = '请先选择“属于”或“不属于”的预测。';
      $('grammar-prediction').focus();
      return;
    }
    invalidate('正在计算本次示例文法…');
    const requestId = ++app.serial;
    $('grammar-run').disabled = true;
    $('grammar-run').setAttribute('aria-busy', 'true');
    $('grammar-run').textContent = '分析中…';
    try {
      const trace = await request('/api/grammar/trace', {grammar:app.grammar, text});
      if (requestId !== app.serial) return;
      renderTrace(trace, prediction);
      $('grammar-error').hidden = true;
    } catch (error) {
      if (requestId === app.serial) {
        $('grammar-error').hidden = false;
        $('grammar-error').textContent = error.message;
        show('grammar-current-rule', '修正输入后重新运行。');
      }
    } finally {
      if (requestId === app.serial) {
        $('grammar-run').disabled = false;
        $('grammar-run').removeAttribute('aria-busy');
        $('grammar-run').textContent = '运行分析';
      }
    }
  }

  function renderComparison(first, second) {
    const section = $('grammar-comparison');
    section.replaceChildren();
    const heading = document.createElement('div');
    heading.className = 'grammar-comparison-heading';
    const title = document.createElement('h2');
    title.textContent = `固定输入「${first.text || 'ε'}」的文法对照`;
    const close = document.createElement('button');
    close.type = 'button'; close.setAttribute('aria-label', '关闭文法对照'); close.textContent = '收起';
    close.addEventListener('click', () => { section.hidden = true; });
    heading.append(title, close);
    const row = document.createElement('div'); row.className = 'grammar-comparison-row';
    [first, second].forEach(trace => {
      const item = document.createElement('article');
      const label = document.createElement('small'); label.textContent = trace.grammar === 'cfg' ? '上下文无关 CFG' : '上下文有关 CSG';
      const answer = document.createElement('strong'); answer.textContent = trace.accepted ? '属于该示例语言' : '不属于该示例语言';
      const facts = document.createElement('p');
      facts.textContent = `a ${trace.counts.a} · b ${trace.counts.b} · c ${trace.counts.c}；${trace.accepted ? `${trace.steps.length} 条实际产生式应用` : trace.reason}`;
      item.append(label, answer, facts); row.appendChild(item);
    });
    section.append(heading, row);
    section.hidden = false;
    section.scrollIntoView({behavior:'smooth', block:'nearest'});
  }

  async function compare() {
    if (!app.trace || app.comparing) return;
    const button = $('grammar-compare');
    app.comparing = true; button.disabled = true; button.textContent = '复查中…';
    try {
      const other = app.grammar === 'cfg' ? 'csg' : 'cfg';
      const currentTrace = app.trace;
      const trace = await request('/api/grammar/trace', {grammar:other, text:currentTrace.text});
      if (app.trace !== currentTrace) return;
      renderComparison(currentTrace, trace);
    } catch (error) {
      $('grammar-error').hidden = false; $('grammar-error').textContent = error.message;
    } finally { app.comparing = false; button.disabled = !app.trace; button.textContent = '用另一类文法复查'; }
  }

  function evidenceSnapshot() {
    const step = selectedStep();
    return {
      model:'grammar', lesson:app.lesson, text:app.trace.text,
      query_index:app.index, settings:{grammar:app.grammar},
      evidence:{grammar:app.grammar, accepted:app.trace.accepted,
        counts:app.trace.counts, selected_step:step, derivation:app.trace.derivation},
    };
  }

  function renderEvidence(data) {
    const target = $('grammar-agent-evidence');
    target.replaceChildren();
    const status = document.createElement('div'); status.className = `grammar-evidence-status ${data.accepted ? 'accepted' : 'rejected'}`;
    status.textContent = `${data.grammar === 'cfg' ? 'CFG' : 'CSG'} · ${data.accepted ? '属于示例语言' : '不属于示例语言'} · a ${data.counts.a} / b ${data.counts.b} / c ${data.counts.c}`;
    const step = data.selected_step;
    const detail = document.createElement('p'); detail.className = 'grammar-evidence-detail';
    detail.textContent = step.evidence_only
      ? `输入串「${data.text || 'ε'}」没有对应的产生式推导。${step.reason}`
      : `选中第 ${data.step_index + 1} 步：${step.before || 'ε'} ⇒ ${step.after || 'ε'}，应用 ${step.rule}。`;
    const scope = document.createElement('small'); scope.className = 'grammar-evidence-scope'; scope.textContent = data.scope;
    target.append(status, detail, scope);
    if (data.comparison) {
      const pair = document.createElement('p'); pair.className = 'grammar-evidence-detail';
      pair.textContent = `服务端同串复查：CFG ${data.comparison.cfg.accepted ? '属于' : '不属于'}；CSG ${data.comparison.csg.accepted ? '属于' : '不属于'}。`;
      target.appendChild(pair);
    }
    app.evidence = data;
    $('grammar-save').disabled = $('grammar-reflection').value.trim().length < 12;
    $('grammar-journal-status').textContent = '证据已由服务端重新计算。请用它解释预测。';
  }

  async function inspect() {
    if (!app.trace) return;
    const guess = $('grammar-hypothesis').value.trim();
    if (guess.length < 8) {
      show('grammar-journal-status', '请写下一句判断，或说明准备核对的问题。');
      $('grammar-hypothesis').focus(); return;
    }
    app.hypothesis = guess;
    const button = $('grammar-inspect'); button.disabled = true;
    show('grammar-journal-status', '预测已记录，正在重新计算服务端证据…');
    const snapshot = evidenceSnapshot();
    const traceRef = app.trace;
    try {
      const result = await request('/api/grammar/evidence', {
        grammar:app.grammar, lesson:app.lesson, text:app.trace.text, query_index:app.index,
      });
      if (app.trace !== traceRef || app.trace.text !== snapshot.text || app.grammar !== snapshot.settings.grammar
          || app.lesson !== snapshot.lesson || app.index !== snapshot.query_index) return;
      renderEvidence(result);
    } catch (error) {
      show('grammar-journal-status', error.message);
    } finally { button.disabled = !app.trace || $('grammar-hypothesis').value.trim().length < 8; }
  }

  function message(role, content) {
    const node = document.createElement('div'); node.className = `agent-message ${role}`;
    const label = document.createElement('small'); label.textContent = role === 'user' ? '你' : 'NLP WhyLab Agent';
    const text = document.createElement('p'); text.textContent = content;
    node.append(label, text); $('grammar-agent-thread').appendChild(node);
    $('grammar-agent-thread').scrollTop = $('grammar-agent-thread').scrollHeight;
  }

  async function ask(question) {
    if (!app.trace || !app.configured || !question.trim()) return;
    const snapshot = evidenceSnapshot();
    const requestId = ++app.serial;
    $('grammar-agent-send').disabled = true;
    message('user', question.trim());
    try {
      const result = await request('/api/evidence/agent', {...snapshot, message:question.trim(), session_id:app.sessionId});
      if (requestId !== app.serial || !app.trace || app.trace.text !== snapshot.text) return;
      app.sessionId = result.session_id;
      message('assistant', result.reply);
      document.dispatchEvent(new CustomEvent('nlp-agent-used'));
    } catch (error) { if (requestId === app.serial) message('assistant', error.message); }
    finally { $('grammar-agent-send').disabled = !app.configured || !app.trace; }
  }

  function storageKey() { return `grammar-reflection:${app.grammar}:${app.lesson}:${app.trace?.text || ''}`; }
  function restoreReflection() {
    if (!app.trace) return;
    $('grammar-hypothesis').value = '';
    $('grammar-reflection').value = '';
    try {
      const record = JSON.parse(localStorage.getItem(storageKey()) || 'null');
      if (record) {
        $('grammar-hypothesis').value = record.hypothesis || '';
        $('grammar-reflection').value = record.reflection || '';
        app.hypothesis = record.hypothesis || '';
      } else {
        app.hypothesis = '';
      }
    } catch { /* Ignore an unavailable or malformed local reflection. */ }
    $('grammar-inspect').disabled = $('grammar-hypothesis').value.trim().length < 8;
  }

  function selectLesson(lesson) {
    if (!LESSONS[lesson]) return;
    app.serial += 1;
    app.lesson = lesson; app.sessionId = null; app.evidence = null;
    const requiredGrammar = {'cfg-derivation':'cfg', 'csg-context':'csg'}[lesson];
    if (requiredGrammar && requiredGrammar !== app.grammar) {
      app.grammar = requiredGrammar;
      renderRules(); invalidate('课程主题已切换，请重新运行。');
    }
    document.querySelectorAll('[data-grammar-lesson]').forEach(button => {
      const selected = button.dataset.grammarLesson === lesson;
      button.classList.toggle('active', selected); button.setAttribute('aria-pressed', String(selected));
    });
    show('grammar-agent-goal', LESSONS[lesson].goal);
    show('grammar-prediction-prompt', LESSONS[lesson].prompt);
    $('grammar-checklist').innerHTML = LESSONS[lesson].checklist.map(item => `<li>${esc(item)}</li>`).join('');
    $('grammar-agent-evidence').textContent = app.trace ? '主题已切换，请重新提交预测以读取对应证据。' : '运行后可读取文法、输入计数与当前推导步骤。';
    $('grammar-save').disabled = true;
    if (app.trace) restoreReflection();
  }

  function setGrammar(grammar) {
    if (grammar === app.grammar) return;
    app.grammar = grammar;
    renderRules(); invalidate();
    if (app.lesson === 'cfg-derivation' || app.lesson === 'csg-context') {
      selectLesson(grammar === 'cfg' ? 'cfg-derivation' : 'csg-context');
    }
  }

  document.querySelectorAll('[data-grammar]').forEach(button => button.addEventListener('click', () => setGrammar(button.dataset.grammar)));
  $('grammar-run').addEventListener('click', run);
  $('grammar-compare').addEventListener('click', compare);
  $('grammar-prev').addEventListener('click', () => { if (app.index > 0) selectStep(app.index - 1); });
  $('grammar-next').addEventListener('click', () => { if (app.index + 1 < app.trace.steps.length) selectStep(app.index + 1); });
  $('grammar-text').addEventListener('input', () => invalidate());
  $('grammar-prediction').addEventListener('change', () => { $('grammar-error').hidden = true; });
  $('grammar-example').addEventListener('click', () => { $('grammar-text').value = app.grammar === 'cfg' ? 'aabb' : 'aabbcc'; invalidate(); });
  document.querySelectorAll('[data-grammar-example]').forEach(button => button.addEventListener('click', () => {
    $('grammar-text').value = button.dataset.grammarExample; $('grammar-lab').scrollIntoView({behavior:'smooth'}); invalidate();
  }));
  $('grammar-hypothesis').addEventListener('input', () => { $('grammar-inspect').disabled = !app.trace || $('grammar-hypothesis').value.trim().length < 8; });
  $('grammar-reflection').addEventListener('input', () => { $('grammar-save').disabled = !app.evidence || $('grammar-reflection').value.trim().length < 12; });
  $('grammar-inspect').addEventListener('click', inspect);
  $('grammar-save').addEventListener('click', () => {
    if (!app.trace || !app.evidence) return;
    const reflection = $('grammar-reflection').value.trim();
    if (reflection.length < 12) { show('grammar-reflection-status', '请结合一项计数或推导证据，写出至少一句解释。'); return; }
    const hypothesis = $('grammar-hypothesis').value.trim();
    app.hypothesis = hypothesis;
    try { localStorage.setItem(storageKey(), JSON.stringify({hypothesis, reflection})); }
    catch { /* The experiment remains usable if local storage is disabled. */ }
    show('grammar-reflection-status', '预测与解释已保存在当前浏览器。');
    show('grammar-saved', `已记录 ${app.grammar.toUpperCase()} · ${app.trace.text || 'ε'} · ${new Date().toLocaleString()}`);
    if (app.configured) {
      ask(`我的预测是：${hypothesis}。我的解释是：${reflection}。请指出最需要核查的一项证据，并提出一个下一步问题，不要替我写完整结论。`);
    }
  });
  $('grammar-agent-form').addEventListener('submit', event => { event.preventDefault(); const field = $('grammar-agent-question'); const value = field.value; field.value = ''; ask(value); });
  document.querySelectorAll('[data-grammar-prompt]').forEach(button => button.addEventListener('click', () => { $('grammar-agent-question').value = button.dataset.grammarPrompt; $('grammar-agent-question').focus(); }));
  document.querySelectorAll('[data-grammar-lesson]').forEach(button => button.addEventListener('click', () => selectLesson(button.dataset.grammarLesson)));

  renderRules();
  selectLesson(app.lesson);
  request('/api/agent/status').then(status => {
    app.configured = Boolean(status.configured);
    show('grammar-agent-status', app.configured ? '模型已接入 · 可提问' : '服务端模型未接入 · 可查看证据');
    $('grammar-agent-status').classList.toggle('offline', !app.configured);
    $('grammar-agent-send').disabled = !app.configured || !app.trace;
    $('grammar-save').textContent = app.configured ? '记录解释并请NLP WhyLab点评' : '记录我的解释';
  }).catch(error => { show('grammar-agent-status', `状态读取失败：${error.message}`); $('grammar-agent-status').classList.add('offline'); });
})();
