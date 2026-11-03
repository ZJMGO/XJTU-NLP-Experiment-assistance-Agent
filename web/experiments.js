(() => {
  fetch('/api/lesson/ngram').then(response => response.ok ? response.json() : null).then(state => {
    if (!state) return;
    const status = document.getElementById('ngram-course-status');
    if (!status) return;
    status.textContent = state.stage === 8 ? '已完成 · 可回看' : state.stage > 0 ? `进行中 · 第 ${state.stage + 1} 步` : '可开始';
  }).catch(() => {});
})();
