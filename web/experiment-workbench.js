(() => {
  const cards = ['guide','preview','inlab','acceptance','report'];
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const perplexity = trace => trace?.perplexity == null ? '∞（存在零概率位置）' : Number(trace.perplexity).toFixed(4);
  const runCard = (label, trace) => `<article><small>${esc(label)}</small><b>${trace.zero_probability_steps} 个零概率位置</b><span>本句困惑度：${perplexity(trace)}</span></article>`;
  let lesson = null;
  function showCard() {
    const raw = location.hash.replace(/^#\/?/, '');
    const active = cards.includes(raw) ? raw : 'guide';
    document.querySelectorAll('[data-card]').forEach(button => {
      button.classList.toggle('active', button.dataset.card === active);
      button.setAttribute('aria-current', button.dataset.card === active ? 'page' : 'false');
    });
    document.querySelectorAll('[data-panel]').forEach(panel => {panel.hidden = panel.dataset.panel !== active;});
    window.scrollTo({top:0,behavior:'auto'});
  }
  function renderProgress(state) {
    $('experiment-progress-pill').textContent = state.stage === 8 ? '已完成 · 可回看报告' : state.stage > 0 ? `进行中 · 动手实践第 ${state.stage + 1} / 8 步` : '尚未开始 · 从实验指导进入';
    const checks = [
      [1,'运行前留下可检验的预测'],
      [2,'完成未平滑基线'],
      [3,'只切换平滑，得到第二次运行'],
      [4,'核对未见与已见组合的计数、概率'],
      [5,'写下解释及其局限'],
      [7,'换句预测并运行复验'],
      [8,'完成并保存实验报告'],
    ];
    $('experiment-acceptance').innerHTML = checks.map(([needed, label]) => `<div class="experiment-check ${state.stage >= needed ? 'done' : ''}"><b>${state.stage >= needed ? '✓' : '○'}</b><span>${esc(label)}</span></div>`).join('');
    const evidence = [];
    if (state.baseline?.trace) evidence.push(runCard('原句 · 无平滑', state.baseline.trace));
    if (state.comparison?.trace) evidence.push(runCard('原句 · Add-One', state.comparison.trace));
    if (state.evidence) {
      const pair = (name, item) => `<article><small>${name}</small><b>${esc(item.context.join(''))} → ${esc(item.token)}</b><span>组合计数 ${item.count}；上下文计数 ${item.context_count}<br>概率 ${item.before} → ${item.after}</span></article>`;
      evidence.push(pair('我选的未见组合', state.evidence.unseen), pair('我选的已见组合', state.evidence.seen));
    }
    if (state.transfer?.before && state.transfer?.after) {
      evidence.push(runCard('新句 · 无平滑', state.transfer.before), runCard('新句 · Add-One', state.transfer.after));
    }
    $('experiment-evidence').innerHTML = evidence.length ? evidence.join('') : '<p>运行前先写预测，再到“动手实践”获取第一组数据。</p>';
    const report = $('experiment-report');
    if (state.stage < 8) {
      report.innerHTML = `<div class="experiment-callout">当前完成到动手实践第 ${state.stage + 1} 步。完整报告会在你写完实验记录后出现；此前可在动手实践查看已保存的预测和证据。</div>`;
      return;
    }
    const e = state.evidence, t = state.transfer;
    report.innerHTML = `<div class="experiment-report-record"><b>研究问题：</b>未见组合为何得到零概率，Add-One 改变了什么？\n<b>运行前预测：</b>${esc(state.prediction)}\n<b>固定条件：</b>同一训练语料、输入、Bigram；只改变 Add-One 开关。\n<b>未见组合：</b>${esc(e.unseen.context.join(''))} → ${esc(e.unseen.token)}，计数 ${e.unseen.count} / ${e.unseen.context_count}，概率 ${e.unseen.before} → ${e.unseen.after}。\n<b>已见组合：</b>${esc(e.seen.context.join(''))} → ${esc(e.seen.token)}，计数 ${e.seen.count} / ${e.seen.context_count}，概率 ${e.seen.before} → ${e.seen.after}。\n<b>我的解释：</b>${esc(state.explanation.unseen)} ${esc(state.explanation.seen)}\n<b>结论边界：</b>${esc(state.explanation.limit)}\n<b>迁移文本与预测：</b>${esc(t.text)}；${esc(t.prediction)}\n<b>迁移运行：</b>零概率位置 ${t.before.zero_probability_steps} → ${t.after.zero_probability_steps}；困惑度 ${perplexity(t.before)} → ${perplexity(t.after)}。\n<b>我的实验记录：</b>${esc(state.reflection)}</div><button type="button" class="experiment-secondary" id="experiment-download">下载完整记录 JSON</button>`;
    $('experiment-download').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state,null,2)], {type:'application/json'});
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'ngram-experiment-report.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  document.querySelectorAll('[data-card]').forEach(button => button.addEventListener('click', () => {location.hash = `#/${button.dataset.card}`;}));
  document.querySelectorAll('[data-open-card]').forEach(button => button.addEventListener('click', () => {location.hash = `#/${button.dataset.openCard}`;}));
  document.addEventListener('ngram-lesson-state', event => {lesson = event.detail; renderProgress(lesson);});
  window.addEventListener('hashchange', showCard);
  showCard();
})();
