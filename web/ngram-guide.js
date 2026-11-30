(() => {
  const fetch = (...args) => window.NLPLearning.fetch(...args);
  const $ = id => document.getElementById(id);
  const names = ['运行前预测','运行基线','运行对照','引用两处证据','解释与局限','迁移预测','迁移运行','写实验记录','实验完成'];
  const goals = ['写下一条可检验的预期，并说明准备看什么数据。','运行无平滑模型，找出零频位置。','保持文本与阶数不变，只打开 Add-One。','定位一个未见组合和一个已见组合，用计数核算概率。','区分观察、解释和这次结果的适用范围。','为第二条文本重新写预测。','用相同对照检验预测是否成立。','整理自己的证据、解释与下一步问题。','回看并导出本次实验记录。'];
  const stageSupport = [
    ['防止看过结果后倒推理由，留下可以被证据推翻的原判断。','写出无平滑和 Add-One 两种条件下的预期；不确定也可以。','先说准备看组合计数、位置概率或困惑度中的哪一项。','有一条预测和一项拟查证据，就保存并继续。'],
    ['先建立没有平滑时的参照，之后才知道第二次改变了什么。','运行固定句子的 Bigram，无平滑。','运行后看零概率位置数量，再去逐位置轨迹找组合计数。','基线记录出现后，进入只切换平滑的对照。'],
    ['先确认基线确有要解释的零频现象，再只改一个条件做对照。','逐个检查基线位置，选出组合计数为 0、上下文计数大于 0 的位置；然后打开 Add-One。','点击词元看组合计数和上下文计数；有疑问可进入完整轨迹页。','程序核对所选位置后，才会保存第二次运行。'],
    ['“平滑有效”要靠具体计数与公式支撑。','分别选一个未见组合和一个已见组合，亲自算未见组合的平滑概率。','未见组合须满足组合计数为 0、上下文计数大于 0；再看词表大小。','两个位置和计算值经程序核对后进入解释。'],
    ['观察到变化之后，还要说明为什么变化以及证据的边界。','分别解释未见、已见组合；另写一条单句困惑度不能证明的事。','引用你刚选的计数和前后概率，注意分母也改变了。','三段解释由你写；实验导师可追问，但不会替你给结论。'],
    ['新输入可能挑战原判断，先预测才能把它当成复验。','换一条文本并写下新的预期；也可使用推荐例句。','文本须在当前训练词表内；Bigram 和平滑对照方式保持不变。','新预测保存后才运行第二条文本。'],
    ['检查原解释换一句是否仍能描述观察结果。','对新句运行无平滑和 Add-One 两种条件。','比较新句内部的两次结果，不把不同句子的困惑度直接当单变量对照。','保存两次新句运行后，整理实验记录。'],
    ['把两组实验写成别人能复核的证据链。','先从新句选择一处具体位置，再写下原预测、唯一变量、两处原句计数、迁移结果和局限。','新句的位置要有组合计数和前后概率；区分“这次看到的数值”与“所有新文本都会如此”的推断。','选好新句证据并写完记录后，可到验收页检查和导出。'],
    ['回看哪些判断被证实，哪些还需要新实验。','打开验收与报告栏，检查自己引用的证据。','目前程序只核对过程和数值；开放解释仍需人工复核。','完成后可继续探索模型，或设计下一条反例。']
  ];
  const conceptAnchors = ['ngram-overview','ngram-probability','ngram-smoothing-lesson','ngram-probability','ngram-perplexity-lesson','ngram-experiment','ngram-experiment','ngram-perplexity-lesson','ngram-overview'];
  const example = '这家店的服务很贴心，菜也很好吃。';
  const backup = '外观好看但是电池不耐用';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let state = null, busy = false, hintLevel = 0;
  let agentSessionId = null, agentIdentity = null;
  const publish = () => document.dispatchEvent(new CustomEvent('ngram-lesson-state', {detail:state}));
  const hints = [
    ['先想“组合计数为 0”时，普通除法的结果；整句概率由各位置相乘。','你准备观察的是组合计数、上下文计数、该位置概率和整句困惑度。','不知道也可以写“不确定”，但请说明准备查哪一个量。'],
    ['先运行固定例句，阶数与语料由指导书锁定。','基线关闭 Add-One；本步只采集结果，不要求解释。','得到基线后，找一个组合计数为 0 且上下文计数大于 0 的位置。'],
    ['先从基线轨迹选出一处零频：组合计数为 0、上下文计数大于 0。','第二次只切换 Add-One，输入仍是同一句；两次结果都会保留。','如果上下文计数也是 0，这是未见上下文，不是本步要找的组合零频。'],
    ['未见组合要满足 count=0、context count>0；已见组合要满足 count>0。','选择位置时可到模型轨迹页逐位置查看计数。','未见组合的平滑概率是 1/(上下文计数+词表大小)。'],
    ['先分别写你选的未见和已见组合发生了什么。','Add-One 给词表中每个候选加 1，也扩大了分母；不要断言所有已见组合都下降。','一句话的困惑度不能说明模型理解语义，更不能证明泛化能力。'],
    ['换一句话，但保持 Bigram、训练语料和有无平滑这两个对照条件。','推荐备用句已核对没有词表外词元。','先写新预测再运行；选用自由输入时会检查词表覆盖。'],
    ['观察新句的零概率位置数与两次困惑度。','若新句没有零频，仍可看已见组合的概率如何重新分配。','迁移实验是新的一组对照，不能把两条不同文本的困惑度当作单变量比较。'],
    ['先从新句选一个位置作迁移证据，再写实验记录。','记录至少包含预测、唯一改变的条件、原句两处证据、新句一处证据和结论边界。','这仍是少量输入上的观察；泛化效果需要独立测试集。'],
    []
  ];
  function summary(trace, label) {
    return `<div><small>${esc(label)}</small><strong>${trace.perplexity === null ? '∞（有零概率）' : Number(trace.perplexity).toFixed(2)}</strong><small>${trace.zero_probability_steps} 个零概率位置 · ${trace.steps.length} 个目标词元</small></div>`;
  }
  function predictionReview() {
    const seen = state.evidence.seen;
    const direction = seen.after > seen.before ? '上升' : seen.after < seen.before ? '下降' : '不变';
    return `<div class="guide-note"><b>你运行前的预测</b><p>${esc(state.prediction)}</p><p>先指出其中哪一项被支持、哪一项需要修改；如果当时不确定，现在能用哪处计数作判断？</p></div>
      <div class="guide-result">${summary(state.baseline.trace, '同一句 · 无平滑')}${summary(state.comparison.trace, '同一句 · Add-One')}</div>
      <p>下面概率的方向均为“无平滑 → Add-One”。本次词表大小 |V| = <b>${state.baseline.trace.vocabulary_size}</b>，计数写为“组合计数 / 上下文计数”。</p>
      <details class="guide-note"><summary>思考挑战：给每个候选加 1，为什么不代表每个概率都变大？</summary><p>你选中的已见组合概率${direction}。把它的计数代入 c/n 与 (c+1)/(n+|V|)，比较分子和分母的变化。同一上下文下所有候选的概率总和应是多少？请用这处实际读数检验你的解释，避免推断所有已见组合都下降。</p></details>`;
  }
  function agentLesson(stage) {
    if (stage <= 1) return 'context';
    if (stage <= 4) return 'smoothing';
    return 'prediction';
  }
  function agentTrace(stage) {
    if (stage >= 5) return state.transfer?.after || state.transfer?.before || null;
    if (stage >= 2 && state.comparison?.trace) return state.comparison.trace;
    if (state.baseline?.trace) return state.baseline.trace;
    return null;
  }
  function agentEvidence(stage) {
    const compactTrace = trace => trace ? {
      text: trace.text, smoothing: trace.smoothing, order: trace.order,
      vocabulary_size: trace.vocabulary_size,
      zero_probability_steps: trace.zero_probability_steps,
      perplexity: trace.perplexity,
      selected_step: trace.steps?.[0] || null,
    } : null;
    return {
      lesson_stage: stage,
      prediction: state.prediction || null,
      baseline_observation: state.baseline_observation || null,
      verified_evidence: state.evidence || null,
      baseline_summary: compactTrace(state.baseline?.trace),
      comparison_summary: compactTrace(state.comparison?.trace),
      transfer_prediction: state.transfer?.prediction || null,
      transfer_observation: state.transfer_observation || null,
    };
  }
  function agentRequestContext() {
    const stage = state.stage;
    const lesson = agentLesson(stage);
    const text = state.transfer?.text || state.text || example;
    const trace = agentTrace(stage);
    const candidate = state.transfer_observation?.index ?? state.evidence?.unseen_index
      ?? state.baseline_observation?.index ?? 0;
    const queryIndex = Math.max(0, Math.min(candidate, Math.max(0, (trace?.steps?.length || 1) - 1)));
    const smoothing = trace ? Boolean(trace.smoothing) : stage >= 7;
    const identity = `${stage}:${lesson}:${text}:${smoothing}:${queryIndex}`;
    if (identity !== agentIdentity) {
      agentIdentity = identity;
      agentSessionId = null;
    }
    return {stage, lesson, text, queryIndex, settings: {order: 2, smoothing}, identity};
  }
  function inspectLink(index = 0, text = example, smooth = false) {
    return `/ngram.html?text=${encodeURIComponent(text)}&order=2&smoothing=${smooth ? 1 : 0}&index=${index}`;
  }
  function options(steps) {
    return `<option value="">请选择位置（可先点击上方词元查计数）</option>` + steps.map((s, i) =>
      `<option value="${i}">索引 ${i} · ${esc(s.context.join(''))} → ${esc(s.token)}</option>`).join('');
  }
  function renderRail() {
    const stage = state.stage, baseline = state.baseline?.trace, compared = state.comparison?.trace;
    const metric = (name, trace) => `<div class="metric"><b>${trace.perplexity === null ? '∞' : Number(trace.perplexity).toFixed(2)}</b><span>${esc(name)} · 零概率 ${trace.zero_probability_steps} 处</span></div>`;
    $('guide-live-evidence').innerHTML = baseline ? metric('无平滑', baseline) + (compared ? metric('Add-One', compared) : '') : '运行后，这里会保留本次的关键数据。';
    const journal = [];
    if (stage > 0) journal.push(`<div class="journal-item"><b>运行前预测</b>${esc(state.prediction)}</div>`);
    if (state.baseline_observation) {
      const o = state.baseline_observation;
      journal.push(`<div class="journal-item"><b>基线找到的组合零频</b>索引 ${o.index} · ${esc(o.context.join(''))} → ${esc(o.token)}<br>组合计数 ${o.count}，上下文计数 ${o.context_count}</div>`);
    }
    if (stage > 3) journal.push(`<div class="journal-item"><b>已核对证据</b>未见组合 ${state.evidence.unseen.before} → ${state.evidence.unseen.after}<br>已见组合 ${state.evidence.seen.before} → ${state.evidence.seen.after}</div>`);
    if (stage > 4) journal.push(`<div class="journal-item"><b>我的解释</b>${esc(state.explanation.unseen)}<br>${esc(state.explanation.seen)}</div>`);
    if (stage > 5) journal.push(`<div class="journal-item"><b>迁移预测</b>${esc(state.transfer.prediction)}</div>`);
    if (Object.keys(state.hints || {}).length) journal.push(`<div class="journal-item"><b>已查看提示</b>${Object.values(state.hints).reduce((total, count) => total + Number(count), 0)} 条 · 按步骤保留</div>`);
    $('guide-live-journal').innerHTML = journal.join('') || '先留下预测，再运行模型。';
  }
  function inspect(index) {
    const a = state.baseline.trace.steps[index], b = state.comparison?.trace.steps[index];
    const box = $('guide-inspector');
    const kind = a.context_count === 0 ? 'unseen-context' : a.count === 0 ? 'zero' : 'seen';
    const kindLabel = kind === 'unseen-context' ? '上下文未见' : kind === 'zero' ? '组合零频' : '已见组合';
    box.dataset.kind = kind;
    document.querySelectorAll('[data-inspect-index]').forEach(button => button.classList.toggle('active', Number(button.dataset.inspectIndex) === index));
    const detail = b ? `无平滑概率 ${a.probability} → Add-One 概率 ${b.probability}` : `基线概率 ${a.probability}；${a.count === 0 && a.context_count > 0 ? '这是本步要找的组合零频' : a.context_count === 0 ? '上下文也未见过，请再找一处' : '这是已见组合，请再找一处'}`;
    const actions = b ? `<button class="secondary" type="button" data-assign="unseen" data-index="${index}">引用为未见组合</button><button class="secondary" type="button" data-assign="seen" data-index="${index}">引用为已见组合</button>` : `<button class="secondary" type="button" data-assign="baseline" data-index="${index}">选为基线零频证据</button>`;
    box.innerHTML = `<span class="guide-evidence-type">${kindLabel}</span><b>索引 ${index} · ${esc(a.context.join(''))} → ${esc(a.token)}</b><br>组合计数 ${a.count}，上下文计数 ${a.context_count}<br>${detail}<br>${actions}`;
    box.hidden = false;
  }
  function inspectTransfer(index) {
    const before = state.transfer.before.steps[index], after = state.transfer.after.steps[index];
    const box = $('guide-transfer-inspector');
    const kind = before.context_count === 0 ? 'unseen-context' : before.count === 0 ? 'zero' : 'seen';
    const kindLabel = kind === 'unseen-context' ? '上下文未见' : kind === 'zero' ? '组合零频' : '已见组合';
    box.dataset.kind = kind;
    document.querySelectorAll('[data-transfer-index]').forEach(button => button.classList.toggle('active', Number(button.dataset.transferIndex) === index));
    box.innerHTML = `<span class="guide-evidence-type">${kindLabel}</span><b>索引 ${index} · ${esc(before.context.join(''))} → ${esc(before.token)}</b><br>组合计数 ${before.count}，上下文计数 ${before.context_count}<br>无平滑概率 ${before.probability} → Add-One 概率 ${after.probability}<br><button class="secondary" type="button" data-select-transfer="${index}">引用此位置作为复验证据</button>`;
    box.hidden = false;
  }
  function addHint(stage, level) {
    const card = document.createElement('div'); card.className = 'guide-hint-card';
    const title = document.createElement('b'); title.textContent = ['第 1 级 · 观察线索','第 2 级 · 概念线索','第 3 级 · 操作示范'][level];
    const body = document.createElement('span'); body.textContent = hints[stage][level];
    card.append(title, body); $('guide-hint-list').append(card);
  }
  function render() {
    if (!state) return;
    const stage = state.stage, node = $('guide-content');
    $('guide-stage-label').textContent = `第 ${Math.min(stage + 1, 8)} / 8 步 · ${names[stage]}`;
    $('guide-progress-bar').style.width = `${Math.min(stage, 8) * 12.5}%`;
    $('guide-stage-goal').textContent = `本步目标：${goals[stage]}`;
    const [why, doNext, lookAt, done] = stageSupport[stage];
    $('guide-stage-support').innerHTML = `<b>这一步怎么做</b><dl><div><dt>为什么</dt><dd>${why}</dd></div><div><dt>现在做</dt><dd>${doNext}</dd></div><div><dt>看哪里</dt><dd>${lookAt}</dd></div><div><dt>何时继续</dt><dd>${done}</dd></div></dl><a href="#/preview">回实验预习 ↗</a><a href="/ngram.html#${conceptAnchors[stage]}">查看对应模型知识点 ↗</a>`;
    $('guide-steps').innerHTML = names.slice(0, 8).map((name, i) => `<li ${i === stage ? 'aria-current="step"' : ''} class="${i < stage ? 'done' : i === stage ? 'active' : ''}">${name}</li>`).join('');
    renderRail();
    $('guide-error').hidden = true;
    let html = '';
    if (stage === 0) html = `<h2>先预测，不急着看答案</h2><p>固定例句：<b>${example}</b>。假设其中有一个“前一个字 → 当前字”的组合，在训练语料里从未出现。关闭 Add-One 时，这个位置和整句会怎样？打开后呢？</p><label for="guide-prediction">我的预测和准备查的证据</label><textarea id="guide-prediction" maxlength="400" placeholder="例如：我猜……；我想查看组合计数、上下文计数和困惑度。"></textarea><button class="primary" data-action="predict">保存预测，进入实验</button><button class="secondary" type="button" data-uncertain-target="guide-prediction">我还不确定</button><p class="guide-footer">不确定也可以先记录；进入实验后按提示选一项计数观察。预测不会因为猜错而扣分。</p>`;
    if (stage === 1) html = `<h2>运行未平滑基线</h2><p>预测已保存。现在运行固定例句，采用 Bigram 并关闭 Add-One。先观察哪些位置的组合计数为 0。</p><div class="guide-note">固定输入：${example}<br>固定阶数：Bigram<br>当前条件：无平滑</div><button class="primary" data-action="baseline">运行基线</button>`;
    if (stage === 2) {
      const a = state.baseline.trace;
      html = `<h2>先找零频，再运行对照</h2><p>基线已记录。点下面的词元查看真实计数，先找出一处“上下文出现过、组合没出现过”的位置。第二轮保持输入、语料和 Bigram 阶数不变，只打开 Add-One。</p><div class="guide-result">${summary(a,'无平滑 · 基线')}</div><div id="guide-token-strip" class="guide-token-strip" aria-label="逐位置检查基线文本">${a.steps.map((s,i)=>`<button type="button" data-inspect-index="${i}">${esc(s.token)}<small>${i}</small></button>`).join('')}</div><div id="guide-inspector" class="guide-inspector" hidden></div><label for="guide-baseline-unseen">我在基线中找到的组合零频位置</label><select id="guide-baseline-unseen">${options(a.steps)}</select><a class="guide-link" href="${inspectLink(0)}">查看完整基线轨迹 ↗</a><br><button class="primary" data-action="compare">核对位置并运行 Add-One 对照</button>`;
    }
    if (stage === 3) {
      const a = state.baseline.trace, b = state.comparison.trace;
      html = `<h2>用两个位置核对变化</h2><p>你刚从基线找到了索引 ${state.baseline_observation?.index ?? '—'} 的组合零频。现在点选词元，比较该位置的前后概率，再另找一个已见组合。选择不同的未见组合作证据也可以。</p><div class="guide-result">${summary(a,'无平滑')}${summary(b,'Add-One')}</div><div id="guide-token-strip" class="guide-token-strip" aria-label="逐位置检查本次文本">${a.steps.map((s,i)=>`<button type="button" data-inspect-index="${i}">${esc(s.token)}<small>${i}</small></button>`).join('')}</div><div id="guide-inspector" class="guide-inspector" hidden></div><div class="guide-evidence"><article><label for="guide-unseen">我找到的未见组合</label><select id="guide-unseen">${options(a.steps)}</select></article><article><label for="guide-seen">我找到的已见组合</label><select id="guide-seen">${options(a.steps)}</select></article></div><p>公式：<code>(count + 1) / (context count + |V|)</code>；本次词表大小 |V| = <b>${a.vocabulary_size}</b>。</p><label for="guide-probability">我算出的未见组合平滑概率（至少保留 6 位小数）</label><input id="guide-probability" type="number" min="0" max="1" step="any" placeholder="例如 0.000233"><a class="guide-link" href="${inspectLink(0)}">进入完整 N-gram 逐位置轨迹 ↗</a><br><button class="primary" data-action="evidence">核对我引用的证据</button>`;
      html = html.replace('<label for="guide-probability">', '<div id="guide-probability-context" class="guide-note">先选未见组合，页面会列出要代入的计数；你再自行计算概率。</div><label for="guide-probability">');
    }
    if (stage === 4) {
      const e = state.evidence;
      html = `<h2>回看预测，解释证据支持什么</h2>${predictionReview()}<div class="guide-evidence"><article><b>未见组合 · 索引 ${e.unseen_index}</b><code>${esc(e.unseen.context.join(''))} → ${esc(e.unseen.token)}<br>计数 ${e.unseen.count} / ${e.unseen.context_count}<br>概率 ${e.unseen.before} → ${e.unseen.after}</code></article><article><b>已见组合 · 索引 ${e.seen_index}</b><code>${esc(e.seen.context.join(''))} → ${esc(e.seen.token)}<br>计数 ${e.seen.count} / ${e.seen.context_count}<br>概率 ${e.seen.before} → ${e.seen.after}</code></article></div><label for="guide-unseen-explain">原预测需要修正吗？用未见组合的计数解释位置概率和整句概率的变化。</label><textarea id="guide-unseen-explain" maxlength="500"></textarea><label for="guide-seen-explain">已见组合的读数支持什么？结合分子与分母说明原因。</label><textarea id="guide-seen-explain" maxlength="500"></textarea><label for="guide-limit-explain">若要声称新文本上表现更好，还需要哪些独立数据和固定条件？本次结果为什么不够？</label><textarea id="guide-limit-explain" maxlength="500"></textarea><button class="secondary" id="guide-coach" type="button">让实验导师追问我</button><button class="primary" data-action="explain">保存解释，准备换句</button><p id="guide-coach-reply" class="guide-note" hidden></p><p class="guide-footer">模型反馈只作追问，不决定通关；真实数值由程序核对。若模型不可用，仍可用下方分层提示。</p>`;
      html = html.replace('<button class="secondary" id="guide-coach" type="button">让实验导师追问我</button>', '')
        .replace('<p id="guide-coach-reply" class="guide-note" hidden></p>', '');
    }
    if (stage === 5) html = `<h2>换一句，再做预测</h2><p>保持语料、Bigram 和对照方式不变。推荐备用句已核对词表覆盖；也可以输入自己的文本，系统会先检查 OOV。</p><label for="guide-transfer-text">第二条文本</label><textarea id="guide-transfer-text" maxlength="240">${backup}</textarea><label for="guide-transfer-prediction">新预测：会出现零概率位置吗？Add-One 后可能怎样？</label><textarea id="guide-transfer-prediction" maxlength="400"></textarea><button class="primary" data-action="transfer_predict">保存新预测</button><button class="secondary" type="button" data-uncertain-target="guide-transfer-prediction">我还不确定</button>`;
    if (stage === 6) html = `<h2>复验新的预测</h2><p>新文本：<b>${esc(state.transfer.text)}</b></p><div class="guide-note">你的新预测：${esc(state.transfer.prediction)}</div><button class="primary" data-action="transfer_run">运行新句的两组对照</button>`;
    if (stage === 7) {
      const t = state.transfer;
      html = `<h2>完成一页实验记录</h2><div class="guide-result">${summary(t.before,'新句 · 无平滑')}${summary(t.after,'新句 · Add-One')}</div><p>请写出原预测是否被证实、第一句中未见和已见组合的证据、第二句的变化，以及这次实验不能证明什么。</p><div class="guide-note">原预测：${esc(state.prediction)}<br>迁移预测：${esc(t.prediction)}</div><label for="guide-reflection">我的实验记录</label><textarea id="guide-reflection" maxlength="1200" style="min-height:180px" placeholder="问题与预测：……\n唯一改变：……\n第一句证据：……\n换句复验：……\n局限与下一步：……"></textarea><button class="primary" data-action="finish">保存实验记录</button><p class="guide-footer">至少 30 个字；系统会保留原预测，不替你生成结论。</p>`;
      const transferEvidence = `<h3>先为新句选一处可复核的证据</h3><p>点选新句中的目标词元，观察同一个位置在有无平滑时的计数与概率。记录中至少引用这一处真实位置，再写结论。</p><div class="guide-token-strip" id="guide-transfer-strip" aria-label="逐位置检查迁移文本">${t.before.steps.map((step,i)=>`<button type="button" data-transfer-index="${i}">${esc(step.token)}<small>${i}</small></button>`).join('')}</div><div id="guide-transfer-inspector" class="guide-inspector" hidden></div><label for="guide-transfer-index">我引用的新句位置</label><select id="guide-transfer-index">${options(t.before.steps)}</select>`;
      html = html.replace('<label for="guide-reflection">', transferEvidence + '<label for="guide-reflection">');
      const nextPlan = `<section class="guide-next-plan"><h3>下一次实验由你设计</h3><p>本节只在两句上检验了零频和平滑。若想判断新文本上的效果，怎样提出一个能用独立数据验证的问题？</p><label for="guide-next-question">要检验的问题</label><textarea id="guide-next-question" maxlength="300" placeholder="例如：Add-One 在未见组合较多的新文本上是否改善评价量？"></textarea><label for="guide-next-change">下一次只改变什么</label><textarea id="guide-next-change" maxlength="300" placeholder="写清一个变量和两档设置。"></textarea><label for="guide-next-controls">哪些条件必须固定</label><textarea id="guide-next-controls" maxlength="300" placeholder="考虑语料、词表、Bigram 阶数与评价文本。"></textarea><label for="guide-next-measure">读取哪项独立证据</label><textarea id="guide-next-measure" maxlength="300" placeholder="写清验证文本和指标，避免只看本节同一句的结果。"></textarea></section>`;
      html = html.replace('<button class="primary" data-action="finish">保存实验记录</button>', nextPlan + '<button class="primary" data-action="finish">保存记录与下一次实验计划</button>');
    }
    if (stage === 8) {
      const e = state.evidence, t = state.transfer;
      const o = state.transfer_observation;
      html = `<h2>本节已完成</h2><p>你完成了预测、同句单变量对照、两处证据和换句复验。下面是你自己的实验记录，可以下载留存。</p><div class="guide-record">预测：${esc(state.prediction)}\n唯一变量：Add-One 平滑开关（Bigram、语料和输入固定）\n未见组合：索引 ${e.unseen_index}，${esc(e.unseen.context.join(''))}→${esc(e.unseen.token)}，${e.unseen.before}→${e.unseen.after}\n已见组合：索引 ${e.seen_index}，${esc(e.seen.context.join(''))}→${esc(e.seen.token)}，${e.seen.before}→${e.seen.after}\n我的解释：${esc(state.explanation.unseen)} ${esc(state.explanation.seen)} ${esc(state.explanation.limit)}\n迁移文本：${esc(t.text)}\n迁移预测：${esc(t.prediction)}\n迁移结果：零概率位置 ${t.before.zero_probability_steps}→${t.after.zero_probability_steps}${o ? `\n迁移位置：索引 ${o.index}，${esc(o.context.join(''))}→${esc(o.token)}，计数 ${o.count}/${o.context_count}，概率 ${o.before}→${o.after}` : ''}\n实验记录：${esc(state.reflection)}</div><button class="secondary" id="guide-download" type="button">下载实验记录 JSON</button><a class="guide-link" href="/ngram.html">继续自由探索 N-gram ↗</a><p class="guide-footer">本节记录保存在你的账号下。当前反馈是过程核对，开放式解释仍建议由教师或同伴复核。</p>`;
    }
    if (stage === 8 && state.next_test) {
      const oldRecord = '实验记录：' + esc(state.reflection) + '</div>';
      const plan = state.next_test;
      html = html.replace(oldRecord, `实验记录：${esc(state.reflection)}\n下一次问题：${esc(plan.question)}\n唯一改动：${esc(plan.change)}\n固定条件：${esc(plan.controls)}\n观察或评价量：${esc(plan.measure)}</div>`);
    }
    if (stage < 8) {
      const errors = (state.recent_errors || []).filter(item => item.stage === stage);
      const previous = (state.coach_history || []).filter(item => item.stage === stage).at(-1);
      html += `<section class="guide-coach-panel guide-agent-panel"><div class="guide-agent-heading"><div><small>EVIDENCE COACH</small><h3>WhyLab 实验导师 · 结合当前证据追问</h3></div><span id="guide-agent-status" role="status">等待首次提问</span></div><p>写下你卡在哪里、尝试了什么；实验导师会读取服务端重新计算的当前 N-gram 证据，先指出观察，再给一个可验证的下一步。浏览器里的快照只作为上下文，不会覆盖真实数值。</p><p id="guide-coach-context">${errors.length ? `本步骤已记录 ${errors.length} 类程序提示，最近一次：${esc(errors[errors.length - 1].message)}` : '当前步骤还没有程序核对错误；也可以主动提出问题。'}</p>${previous ? `<p class="guide-coach-previous"><b>上次追问：</b>${esc(previous.feedback)}</p>` : ''}<div class="guide-agent-starters" aria-label="快捷提问"><button type="button" data-agent-prompt="我应该先观察哪一个真实计数？请带我核对证据。">先看哪项证据</button><button type="button" data-agent-prompt="这个概率变化支持什么？还不能说明什么？">解释证据边界</button><button type="button" data-agent-prompt="请给我一个可以马上完成的小复验。">设计下一步复验</button></div><label for="guide-coach-question">我的问题或对上次追问的回答（选填；其他步骤须填写）</label><textarea id="guide-coach-question" maxlength="1000" placeholder="例如：我选了这个位置，却不明白为什么分母变大；我刚才算出了……"></textarea><button class="secondary" id="guide-coach" type="button">请实验导师结合本次实验追问</button><p id="guide-coach-reply" class="guide-coach-reply" role="status" aria-live="polite" hidden></p><small>数值由服务端核对；实验导师只提供追问与巩固，不自动判定文字解释正确。</small></section>`;
    }
    html += `<div class="guide-hint"><button type="button" id="guide-hint-button">卡住了？逐级查看提示</button><div id="guide-hint-list" class="guide-hint-list"></div></div>`;
    node.innerHTML = html;
    window.NLPLearning.bindDrafts('ngram', node, stage);
    hintLevel = Math.min((hints[stage] || []).length, Number(state.hints?.[String(stage)] || 0));
    for (let level = 0; level < hintLevel; level++) addHint(stage, level);
    if (hintLevel >= (hints[stage] || []).length) $('guide-hint-button').disabled = true;
    $('guide-hint-button').addEventListener('click', async () => {
      const list = hints[stage] || [], button = $('guide-hint-button');
      if (busy || hintLevel >= list.length) return;
      busy = true;
      button.disabled = true;
      try {
        const response = await fetch('/api/lesson/ngram', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'hint'})});
        const updated = await response.json(); if (!response.ok) throw new Error(updated.error || '提示暂时无法保存');
        state = updated;
        publish();
        const next = Math.min(list.length, Number(updated.hints?.[String(stage)] || 0));
        while (hintLevel < next) {addHint(stage, hintLevel); hintLevel++;}
      } catch (error) {$('guide-error').textContent = error.message; $('guide-error').hidden = false;}
      finally {busy = false; button.disabled = hintLevel >= list.length;}
    });
    node.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => submit(button.dataset.action)));
    node.querySelectorAll('[data-uncertain-target]').forEach(button => button.addEventListener('click', () => {
      const field = document.getElementById(button.dataset.uncertainTarget);
      if (field) {field.value = '不确定'; field.dispatchEvent(new Event('input', {bubbles:true})); field.focus();}
    }));
    if (stage === 2 || stage === 3) {
      $('guide-token-strip').addEventListener('click', event => {
        const button = event.target.closest('[data-inspect-index]');
        if (button) inspect(Number(button.dataset.inspectIndex));
      });
      $('guide-inspector').addEventListener('click', event => {
        const button = event.target.closest('[data-assign]');
        if (button) {
          const select = $({baseline:'guide-baseline-unseen',unseen:'guide-unseen',seen:'guide-seen'}[button.dataset.assign]);
          select.value = button.dataset.index;
          select.dispatchEvent(new Event('change'));
        }
      });
      (stage === 2 ? ['guide-baseline-unseen'] : ['guide-unseen','guide-seen']).forEach(id => $(id).addEventListener('change', event => {
        if (event.target.value !== '') inspect(Number(event.target.value));
      }));
      if (stage === 3) {
        const prior = state.baseline_observation?.index;
        if (Number.isInteger(prior)) { $('guide-unseen').value = String(prior); inspect(prior); }
        const updateFormula = () => {
          const selected = $('guide-unseen').value;
          const step = selected === '' ? null : state.baseline.trace.steps[Number(selected)];
          $('guide-probability-context').textContent = step
            ? `当前未见组合：${step.context.join('')} → ${step.token}。代入 (组合计数 + 1) / (上下文计数 + 词表大小) = (${step.count} + 1) / (${step.context_count} + ${state.baseline.trace.vocabulary_size})。请自行算出小数填入下框。`
            : '先选未见组合，页面会列出要代入的计数；你再自行计算概率。';
        };
        $('guide-unseen').addEventListener('change', updateFormula);
        updateFormula();
      }
    }
    if (stage < 8) {
      $('guide-coach').addEventListener('click', coach);
      node.querySelectorAll('[data-agent-prompt]').forEach(button => button.addEventListener('click', () => {
        const question = $('guide-coach-question');
        question.value = button.dataset.agentPrompt || '';
        question.focus();
      }));
      loadAgentStatus();
    }
    if (stage === 7) {
      $('guide-transfer-strip').addEventListener('click', event => {
        const button = event.target.closest('[data-transfer-index]');
        if (button) inspectTransfer(Number(button.dataset.transferIndex));
      });
      $('guide-transfer-inspector').addEventListener('click', event => {
        const button = event.target.closest('[data-select-transfer]');
        if (button) $('guide-transfer-index').value = button.dataset.selectTransfer;
      });
      $('guide-transfer-index').addEventListener('change', event => {
        if (event.target.value !== '') inspectTransfer(Number(event.target.value));
      });
    }
    if (stage === 8) $('guide-download').addEventListener('click', () => {
      const file = new Blob([JSON.stringify(state, null, 2)], {type:'application/json'});
      const url = URL.createObjectURL(file); const link = document.createElement('a');
      link.href = url; link.download = 'ngram-experiment-record.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  function dataFor(action) {
    const value = id => $(id)?.value;
    if (action === 'predict') return {prediction:value('guide-prediction')};
    if (action === 'compare') return {baseline_index:Number(value('guide-baseline-unseen'))};
    if (action === 'evidence') return {unseen_index:Number(value('guide-unseen')),seen_index:Number(value('guide-seen')),probability:value('guide-probability')};
    if (action === 'explain') return {unseen:value('guide-unseen-explain'),seen:value('guide-seen-explain'),limit:value('guide-limit-explain')};
    if (action === 'transfer_predict') return {text:value('guide-transfer-text'),prediction:value('guide-transfer-prediction')};
    if (action === 'finish') return {reflection:value('guide-reflection'),transfer_index:Number(value('guide-transfer-index')),next_question:value('guide-next-question'),next_change:value('guide-next-change'),next_controls:value('guide-next-controls'),next_measure:value('guide-next-measure')};
    return {};
  }
  async function loadAgentStatus() {
    const status = $('guide-agent-status');
    if (!status || status.dataset.loaded) return;
    status.dataset.loaded = '1';
    try {
      const response = await fetch('/api/agent/status');
      const data = await response.json();
      if (!response.ok || !data.configured) throw new Error('offline');
      status.textContent = `${data.model || 'DeepSeek'} · 已连接`;
      status.classList.remove('offline');
    } catch (_) {
      status.textContent = '模型待配置';
      status.classList.add('offline');
    }
  }
  function studentDraft() {
    const actions = {0:'predict', 2:'compare', 3:'evidence', 4:'explain', 5:'transfer_predict', 7:'finish'};
    const action = actions[state.stage];
    if (!action) return {};
    return Object.fromEntries(Object.entries(dataFor(action)).filter(([, value]) =>
      typeof value === 'string' && value.trim()));
  }
  function coachMessage(question, draft) {
    const labels = {prediction:'我的预测', probability:'我计算的概率', unseen:'未见组合的解释',
      seen:'已见组合的解释', limit:'结论边界', text:'复验文本', reflection:'实验记录草稿',
      next_question:'下一次问题', next_change:'唯一改动', next_controls:'固定条件', next_measure:'评价证据'};
    const notes = Object.entries(draft).map(([key, value]) => `${labels[key] || key}：${value}`);
    return [question ? `我的问题：${question}` : '', ...notes].filter(Boolean).join('\n');
  }
  async function coach() {
    if (busy) return;
    const button = $('guide-coach'), reply = $('guide-coach-reply'), status = $('guide-agent-status');
    const question = $('guide-coach-question').value.trim();
    const draft = studentDraft();
    if (!question && !Object.values(draft).some(value => typeof value === 'string' && value.trim())) {
      reply.hidden = false; reply.textContent = '请先写下你卡住的问题，或在本步骤填写预测、解释或实验记录草稿。';
      $('guide-coach-question').focus(); return;
    }
    const context = agentRequestContext();
    busy = true;
    button.disabled = true; reply.hidden = false; reply.textContent = 'WhyLab 实验导师正在重新核对当前证据…';
    if (status) status.textContent = '正在核对';
    try {
      const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 30000);
      let response;
      const body = {
        model: 'ngram', lesson: context.lesson, text: context.text,
        query_index: context.queryIndex, settings: context.settings,
        evidence: {...agentEvidence(context.stage), student_draft: draft}, message: coachMessage(question, draft),
      };
      if (agentSessionId) body.session_id = agentSessionId;
      try {
        response = await fetch('/api/evidence/agent', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
      } finally { clearTimeout(timeout); }
      const data = await response.json(); if (!response.ok) throw new Error(data.error || '暂时无法获取实验导师建议');
      agentSessionId = data.session_id || null;
      reply.textContent = data.reply || '请继续按证据解释。';
      if (status) { status.textContent = '已连接 · 本轮证据已更新'; status.classList.remove('offline'); }
    } catch (error) {
      reply.textContent = error.name === 'AbortError' ? '实验导师响应较慢。你可以先用分层提示继续，不必等待。' : error.message;
      if (status) { status.textContent = '本轮请求未完成'; status.classList.add('offline'); }
    } finally {button.disabled = false; busy = false;}
  }
  async function submit(action) {
    if (busy) return;
    const showError = (message, field) => {
      $('guide-error').textContent = message; $('guide-error').hidden = false;
      (field || $('guide-error')).scrollIntoView({behavior:'smooth',block:'center'});
      field?.focus();
    };
    if (action === 'compare' && !$('guide-baseline-unseen').value) {
      showError('请先查看基线计数，选出一处组合计数为 0、上下文计数大于 0 的位置。', $('guide-baseline-unseen')); return;
    }
    if (action === 'evidence' && (!$('guide-unseen').value || !$('guide-seen').value)) {
      showError('请分别选择一个未见组合和一个已见组合。', !$('guide-unseen').value ? $('guide-unseen') : $('guide-seen')); return;
    }
    if (action === 'evidence' && !$('guide-probability').value.trim()) {
      showError('还差一步：请按上方代入式算出小数，填写未见组合的 Add-One 概率。', $('guide-probability')); return;
    }
    if (action === 'finish' && !$('guide-transfer-index').value) {
      showError('请先在新句中选择一处具体位置，作为复验证据。', $('guide-transfer-index')); return;
    }
    const body = {action, ...dataFor(action)};
    busy = true; $('guide-error').hidden = true;
    const activeButton = document.querySelector(`#guide-content [data-action="${action}"]`);
    const previousLabel = activeButton?.textContent;
    if (activeButton) activeButton.textContent = '正在保存并进入下一步…';
    document.querySelectorAll('#guide-content button, #guide-reset').forEach(b => b.disabled = true);
    try {
      const response = await fetch('/api/lesson/ngram', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const result = await response.json(); if (!response.ok) throw new Error(result.error || '保存失败');
      state = result; hintLevel = 0; agentSessionId = null; agentIdentity = null; render(); publish();
      $('guide-task').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
    } catch (error) {
      showError(error.message);
      try {
        const response = await fetch('/api/lesson/ngram');
        if (response.ok) {
          const saved = await response.json();
          if (saved.stage === state.stage) {
            state = saved;
            const errors = (saved.recent_errors || []).filter(item => item.stage === saved.stage);
            const context = $('guide-coach-context');
            if (context && errors.length) {
              const latest = errors.at(-1);
              const attempted = Object.values(latest.attempted_positions || {})[0];
              const location = attempted ? `你选的索引 ${attempted.index}（${attempted.context.join('')} → ${attempted.token}）组合计数 ${attempted.count}、上下文计数 ${attempted.context_count}。` : '';
              context.textContent = `本步骤已记录 ${errors.length} 类程序提示，最近一次：${latest.message}。${location}你可以把疑问发给下方实验导师。`;
            }
            publish();
          }
        }
      } catch (_) { /* Keep the original error visible if progress cannot be refreshed. */ }
    }
    finally { busy = false; if (activeButton?.isConnected) activeButton.textContent = previousLabel; document.querySelectorAll('#guide-content button, #guide-reset').forEach(b => b.disabled = false); }
  }
  $('guide-reset').addEventListener('click', () => { if (confirm('重新开始会清除本节已有记录。确定吗？')) submit('reset'); });
  fetch('/api/lesson/ngram').then(r => r.json().then(data => {if (!r.ok) throw new Error(data.error); return data;}))
    .then(data => {state = data; render(); publish();})
    .catch(error => window.NLPLearning.loadError($('guide-content'), error, () => location.reload()));
})();
