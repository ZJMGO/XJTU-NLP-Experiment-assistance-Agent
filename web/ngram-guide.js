(() => {
  const $ = id => document.getElementById(id);
  const names = ['运行前预测','运行基线','运行对照','引用两处证据','解释与局限','迁移预测','迁移运行','写实验记录','实验完成'];
  const goals = ['写下一条可检验的预期，并说明准备看什么数据。','运行无平滑模型，找出零频位置。','保持文本与阶数不变，只打开 Add-One。','定位一个未见组合和一个已见组合，用计数核算概率。','区分观察、解释和这次结果的适用范围。','为第二条文本重新写预测。','用相同对照检验预测是否成立。','整理自己的证据、解释与下一步问题。','回看并导出本次实验记录。'];
  const example = '这家店的服务很贴心，菜也很好吃。';
  const backup = '外观好看但是电池不耐用';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let state = null, busy = false, hintLevel = 0;
  const publish = () => document.dispatchEvent(new CustomEvent('ngram-lesson-state', {detail:state}));
  const hints = [
    ['先想“组合计数为 0”时，普通除法的结果；整句概率由各位置相乘。','你准备观察的是组合计数、上下文计数、该位置概率和整句困惑度。','不知道也可以写“不确定”，但请说明准备查哪一个量。'],
    ['先运行固定例句，阶数与语料由指导书锁定。','基线关闭 Add-One；本步只采集结果，不要求解释。','得到基线后，找一个组合计数为 0 且上下文计数大于 0 的位置。'],
    ['第二次只切换 Add-One，输入仍是同一句。','点运行后两次结果都会保留，不会覆盖第一份证据。','若两次词元序列不同，就不能把它们当作受控对照。'],
    ['未见组合要满足 count=0、context count>0；已见组合要满足 count>0。','选择位置时可到模型轨迹页逐位置查看计数。','未见组合的平滑概率是 1/(上下文计数+词表大小)。'],
    ['先分别写你选的未见和已见组合发生了什么。','Add-One 给词表中每个候选加 1，也扩大了分母；不要断言所有已见组合都下降。','一句话的困惑度不能说明模型理解语义，更不能证明泛化能力。'],
    ['换一句话，但保持 Bigram、训练语料和有无平滑这两个对照条件。','推荐备用句已核对没有词表外词元。','先写新预测再运行；选用自由输入时会检查词表覆盖。'],
    ['观察新句的零概率位置数与两次困惑度。','若新句没有零频，仍可看已见组合的概率如何重新分配。','迁移实验是新的一组对照，不能把两条不同文本的困惑度当作单变量比较。'],
    ['实验记录至少包含预测、唯一改变的条件、两处证据和结论边界。','写出原预测哪里被证实，哪里被修正。','这是一条输入上的证据；泛化效果需要独立测试集。'],
    []
  ];
  function summary(trace, label) {
    return `<div><small>${esc(label)}</small><strong>${trace.perplexity === null ? '∞（有零概率）' : Number(trace.perplexity).toFixed(2)}</strong><small>${trace.zero_probability_steps} 个零概率位置 · ${trace.steps.length} 个目标词元</small></div>`;
  }
  function inspectLink(index = 0, text = example, smooth = false) {
    return `/ngram.html?text=${encodeURIComponent(text)}&order=2&smoothing=${smooth ? 1 : 0}&index=${index}`;
  }
  function options(steps) {
    return `<option value="">请选择位置（先到轨迹页查计数）</option>` + steps.map((s, i) =>
      `<option value="${i}">索引 ${i} · ${esc(s.context.join(''))} → ${esc(s.token)}</option>`).join('');
  }
  function renderRail() {
    const stage = state.stage, baseline = state.baseline?.trace, compared = state.comparison?.trace;
    const metric = (name, trace) => `<div class="metric"><b>${trace.perplexity === null ? '∞' : Number(trace.perplexity).toFixed(2)}</b><span>${esc(name)} · 零概率 ${trace.zero_probability_steps} 处</span></div>`;
    $('guide-live-evidence').innerHTML = baseline ? metric('无平滑', baseline) + (compared ? metric('Add-One', compared) : '') : '运行后，这里会保留本次的关键数据。';
    const journal = [];
    if (stage > 0) journal.push(`<div class="journal-item"><b>运行前预测</b>${esc(state.prediction)}</div>`);
    if (stage > 3) journal.push(`<div class="journal-item"><b>已核对证据</b>未见组合 ${state.evidence.unseen.before} → ${state.evidence.unseen.after}<br>已见组合 ${state.evidence.seen.before} → ${state.evidence.seen.after}</div>`);
    if (stage > 4) journal.push(`<div class="journal-item"><b>我的解释</b>${esc(state.explanation.unseen)}<br>${esc(state.explanation.seen)}</div>`);
    if (stage > 5) journal.push(`<div class="journal-item"><b>迁移预测</b>${esc(state.transfer.prediction)}</div>`);
    if (Object.keys(state.hints || {}).length) journal.push(`<div class="journal-item"><b>已查看提示</b>${Object.values(state.hints).reduce((total, count) => total + Number(count), 0)} 条 · 按步骤保留</div>`);
    $('guide-live-journal').innerHTML = journal.join('') || '先留下预测，再运行模型。';
  }
  function inspect(index) {
    const a = state.baseline.trace.steps[index], b = state.comparison.trace.steps[index];
    const box = $('guide-inspector');
    document.querySelectorAll('[data-inspect-index]').forEach(button => button.classList.toggle('active', Number(button.dataset.inspectIndex) === index));
    box.innerHTML = `<b>索引 ${index} · ${esc(a.context.join(''))} → ${esc(a.token)}</b><br>组合计数 ${a.count}，上下文计数 ${a.context_count}<br>无平滑概率 ${a.probability} → Add-One 概率 ${b.probability}<br><button class="secondary" type="button" data-assign="unseen" data-index="${index}">引用为未见组合</button><button class="secondary" type="button" data-assign="seen" data-index="${index}">引用为已见组合</button>`;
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
    $('guide-steps').innerHTML = names.slice(0, 8).map((name, i) => `<li class="${i < stage ? 'done' : i === stage ? 'active' : ''}">${name}</li>`).join('');
    renderRail();
    $('guide-error').hidden = true;
    let html = '';
    if (stage === 0) html = `<h2>先预测，不急着看答案</h2><p>固定例句：<b>${example}</b>。假设其中有一个“前一个字 → 当前字”的组合，在训练语料里从未出现。关闭 Add-One 时，这个位置和整句会怎样？打开后呢？</p><label for="guide-prediction">我的预测和准备查的证据</label><textarea id="guide-prediction" maxlength="400" placeholder="例如：我猜……；我想查看组合计数、上下文计数和困惑度。"></textarea><button class="primary" data-action="predict">保存预测，进入实验</button><p class="guide-footer">可以写“不确定”，但请说出你打算观察哪个量。预测不会因为猜错而扣分。</p>`;
    if (stage === 1) html = `<h2>运行未平滑基线</h2><p>预测已保存。现在运行固定例句，采用 Bigram 并关闭 Add-One。先观察哪些位置的组合计数为 0。</p><div class="guide-note">固定输入：${example}<br>固定阶数：Bigram<br>当前条件：无平滑</div><button class="primary" data-action="baseline">运行基线</button>`;
    if (stage === 2) html = `<h2>只切换一个条件</h2><p>第一轮已经记录。第二轮保持相同输入、训练语料和 Bigram 阶数，仅打开 Add-One。</p><div class="guide-result">${summary(state.baseline.trace,'无平滑 · 基线')}</div><a class="guide-link" href="${inspectLink(0)}">查看基线逐位置轨迹 ↗</a><br><button class="primary" data-action="compare">运行 Add-One 对照</button>`;
    if (stage === 3) {
      const a = state.baseline.trace, b = state.comparison.trace;
      html = `<h2>用两个位置核对变化</h2><p>点选下面的词元，逐个查真实计数。先找“上下文出现过、组合没出现过”的位置，再找一个已见组合。</p><div class="guide-result">${summary(a,'无平滑')}${summary(b,'Add-One')}</div><div id="guide-token-strip" class="guide-token-strip" aria-label="逐位置检查本次文本">${a.steps.map((s,i)=>`<button type="button" data-inspect-index="${i}">${esc(s.token)}<small>${i}</small></button>`).join('')}</div><div id="guide-inspector" class="guide-inspector" hidden></div><div class="guide-evidence"><article><label for="guide-unseen">我找到的未见组合</label><select id="guide-unseen">${options(a.steps)}</select></article><article><label for="guide-seen">我找到的已见组合</label><select id="guide-seen">${options(a.steps)}</select></article></div><p>公式：<code>(count + 1) / (context count + |V|)</code>；本次词表大小 |V| = <b>${a.vocabulary_size}</b>。</p><label for="guide-probability">我算出的未见组合平滑概率（至少保留 6 位小数）</label><input id="guide-probability" type="number" min="0" max="1" step="any" placeholder="例如 0.000233"><a class="guide-link" href="${inspectLink(0)}">进入完整 N-gram 逐位置轨迹 ↗</a><br><button class="primary" data-action="evidence">核对我引用的证据</button>`;
    }
    if (stage === 4) {
      const e = state.evidence;
      html = `<h2>解释证据支持什么</h2><div class="guide-evidence"><article><b>未见组合 · 索引 ${e.unseen_index}</b><code>${esc(e.unseen.context.join(''))} → ${esc(e.unseen.token)}<br>计数 ${e.unseen.count} / ${e.unseen.context_count}<br>概率 ${e.unseen.before} → ${e.unseen.after}</code></article><article><b>已见组合 · 索引 ${e.seen_index}</b><code>${esc(e.seen.context.join(''))} → ${esc(e.seen.token)}<br>计数 ${e.seen.count} / ${e.seen.context_count}<br>概率 ${e.seen.before} → ${e.seen.after}</code></article></div><label for="guide-unseen-explain">未见组合为什么变化？</label><textarea id="guide-unseen-explain" maxlength="500"></textarea><label for="guide-seen-explain">你选的已见组合怎样变化？为什么？</label><textarea id="guide-seen-explain" maxlength="500"></textarea><label for="guide-limit-explain">这一句的困惑度不能证明什么？</label><textarea id="guide-limit-explain" maxlength="500"></textarea><button class="secondary" id="guide-coach" type="button">让实验助教追问我</button><button class="primary" data-action="explain">保存解释，准备换句</button><p id="guide-coach-reply" class="guide-note" hidden></p><p class="guide-footer">模型反馈只作追问，不决定通关；真实数值由程序核对。若模型不可用，仍可用下方分层提示。</p>`;
    }
    if (stage === 5) html = `<h2>换一句，再做预测</h2><p>保持语料、Bigram 和对照方式不变。推荐备用句已核对词表覆盖；也可以输入自己的文本，系统会先检查 OOV。</p><label for="guide-transfer-text">第二条文本</label><textarea id="guide-transfer-text" maxlength="240">${backup}</textarea><label for="guide-transfer-prediction">新预测：会出现零概率位置吗？Add-One 后可能怎样？</label><textarea id="guide-transfer-prediction" maxlength="400"></textarea><button class="primary" data-action="transfer_predict">保存新预测</button>`;
    if (stage === 6) html = `<h2>复验新的预测</h2><p>新文本：<b>${esc(state.transfer.text)}</b></p><div class="guide-note">你的新预测：${esc(state.transfer.prediction)}</div><button class="primary" data-action="transfer_run">运行新句的两组对照</button>`;
    if (stage === 7) {
      const t = state.transfer;
      html = `<h2>完成一页实验记录</h2><div class="guide-result">${summary(t.before,'新句 · 无平滑')}${summary(t.after,'新句 · Add-One')}</div><p>请写出原预测是否被证实、第一句中未见和已见组合的证据、第二句的变化，以及这次实验不能证明什么。</p><div class="guide-note">原预测：${esc(state.prediction)}<br>迁移预测：${esc(t.prediction)}</div><label for="guide-reflection">我的实验记录</label><textarea id="guide-reflection" maxlength="1200" style="min-height:180px" placeholder="问题与预测：……\n唯一改变：……\n第一句证据：……\n换句复验：……\n局限与下一步：……"></textarea><button class="primary" data-action="finish">保存实验记录</button><p class="guide-footer">至少 30 个字；系统会保留原预测，不替你生成结论。</p>`;
    }
    if (stage === 8) {
      const e = state.evidence, t = state.transfer;
      html = `<h2>本节已完成</h2><p>你完成了预测、同句单变量对照、两处证据和换句复验。下面是你自己的实验记录，可以下载留存。</p><div class="guide-record">预测：${esc(state.prediction)}\n唯一变量：Add-One 平滑开关（Bigram、语料和输入固定）\n未见组合：索引 ${e.unseen_index}，${esc(e.unseen.context.join(''))}→${esc(e.unseen.token)}，${e.unseen.before}→${e.unseen.after}\n已见组合：索引 ${e.seen_index}，${esc(e.seen.context.join(''))}→${esc(e.seen.token)}，${e.seen.before}→${e.seen.after}\n我的解释：${esc(state.explanation.unseen)} ${esc(state.explanation.seen)} ${esc(state.explanation.limit)}\n迁移文本：${esc(t.text)}\n迁移预测：${esc(t.prediction)}\n迁移结果：零概率位置 ${t.before.zero_probability_steps}→${t.after.zero_probability_steps}\n实验记录：${esc(state.reflection)}</div><button class="secondary" id="guide-download" type="button">下载实验记录 JSON</button><a class="guide-link" href="/ngram.html">继续自由探索 N-gram ↗</a><p class="guide-footer">本节记录保存在你的账号下。当前反馈是过程核对，开放式解释仍建议由教师或同伴复核。</p>`;
    }
    html += `<div class="guide-hint"><button type="button" id="guide-hint-button">卡住了？逐级查看提示</button><div id="guide-hint-list" class="guide-hint-list"></div></div>`;
    node.innerHTML = html;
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
    if (stage === 3) {
      $('guide-token-strip').addEventListener('click', event => {
        const button = event.target.closest('[data-inspect-index]');
        if (button) inspect(Number(button.dataset.inspectIndex));
      });
      $('guide-inspector').addEventListener('click', event => {
        const button = event.target.closest('[data-assign]');
        if (button) $(button.dataset.assign === 'unseen' ? 'guide-unseen' : 'guide-seen').value = button.dataset.index;
      });
      ['guide-unseen','guide-seen'].forEach(id => $(id).addEventListener('change', event => {
        if (event.target.value !== '') inspect(Number(event.target.value));
      }));
    }
    if (stage === 4) $('guide-coach').addEventListener('click', coach);
    if (stage === 8) $('guide-download').addEventListener('click', () => {
      const file = new Blob([JSON.stringify(state, null, 2)], {type:'application/json'});
      const url = URL.createObjectURL(file); const link = document.createElement('a');
      link.href = url; link.download = 'ngram-experiment-record.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  function dataFor(action) {
    const value = id => $(id)?.value;
    if (action === 'predict') return {prediction:value('guide-prediction')};
    if (action === 'evidence') return {unseen_index:Number(value('guide-unseen')),seen_index:Number(value('guide-seen')),probability:value('guide-probability')};
    if (action === 'explain') return {unseen:value('guide-unseen-explain'),seen:value('guide-seen-explain'),limit:value('guide-limit-explain')};
    if (action === 'transfer_predict') return {text:value('guide-transfer-text'),prediction:value('guide-transfer-prediction')};
    if (action === 'finish') return {reflection:value('guide-reflection')};
    return {};
  }
  async function coach() {
    if (busy) return;
    const button = $('guide-coach'), reply = $('guide-coach-reply');
    busy = true;
    button.disabled = true; reply.hidden = false; reply.textContent = '助教正在阅读你引用的真实证据…';
    try {
      const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 30000);
      let response;
      try { response = await fetch('/api/lesson/ngram/coach', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(dataFor('explain')),signal:controller.signal}); }
      finally { clearTimeout(timeout); }
      const data = await response.json(); if (!response.ok) throw new Error(data.error || '暂时无法获取建议');
      reply.textContent = data.feedback || data.status || '请继续按证据解释。';
    } catch (error) {reply.textContent = error.name === 'AbortError' ? '助教响应较慢。你可以先用分层提示继续，不必等待。' : error.message;}
    finally {button.disabled = false; busy = false;}
  }
  async function submit(action) {
    if (busy) return;
    if (action === 'evidence' && (!$('#guide-unseen').value || !$('#guide-seen').value)) {
      $('guide-error').textContent = '请分别选择一个未见组合和一个已见组合。'; $('guide-error').hidden = false; return;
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
      state = result; hintLevel = 0; render(); publish();
      $('guide-task').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
    } catch (error) { $('guide-error').textContent = error.message; $('guide-error').hidden = false; }
    finally { busy = false; if (activeButton?.isConnected) activeButton.textContent = previousLabel; document.querySelectorAll('#guide-content button, #guide-reset').forEach(b => b.disabled = false); }
  }
  $('guide-reset').addEventListener('click', () => { if (confirm('重新开始会清除本节已有记录。确定吗？')) submit('reset'); });
  fetch('/api/lesson/ngram').then(r => r.json().then(data => {if (!r.ok) throw new Error(data.error); return data;}))
    .then(data => {state = data; render(); publish();})
    .catch(error => {$('guide-content').textContent = error.message;});
})();
