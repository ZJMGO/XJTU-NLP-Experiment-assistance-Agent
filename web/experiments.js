(() => {
  const modelPages = ['/bpe.html', '/word2vec.html', '/rnn.html', '/', '/bert.html'];
  document.querySelectorAll('.experiment-entry.planned').forEach((card, index) => {
    const link = document.createElement('a');
    link.className = 'model-resource-link';
    link.href = modelPages[index];
    link.textContent = '进入已开放的模型工作台 ↗';
    card.querySelector('.entry-tags').after(link);
  });
  fetch('/api/lesson/ngram').then(response => response.ok ? response.json() : null).then(state => {
    if (!state) return;
    const status = document.getElementById('ngram-course-status');
    if (!status) return;
    status.textContent = state.stage === 8 ? '已完成 · 可回看' : state.stage > 0 ? `进行中 · 第 ${state.stage + 1} 步` : '可开始';
  }).catch(() => {});
})();
