(() => {
  const lessons = [
    {endpoint:'/api/lesson/ngram', statusId:'ngram-course-status', completeStage:8},
    {endpoint:'/api/rnn/lesson', statusId:'rnn-course-status', completeStage:7},
  ];
  lessons.forEach(lesson => {
    fetch(lesson.endpoint).then(response => response.ok ? response.json() : null).then(result => {
      if (!result) return;
      const state = result.lesson || result;
      const status = document.getElementById(lesson.statusId);
      if (!status || !Number.isInteger(state.stage)) return;
      status.textContent = state.stage >= lesson.completeStage ? '已完成 · 可回看'
        : state.stage > 0 ? `进行中 · 第 ${state.stage + 1} 步` : '可开始';
    }).catch(() => {});
  });
})();
