(() => {
  const target = document.querySelector('.home-links, .topbar, .model-picker, .guide-top, .models-topbar, .experiments-topbar, .portfolio-top');
  if (!target) return;
  fetch('/api/auth/me').then(response => {
    if (!response.ok) throw Error('登录已失效');
    return response.json();
  }).then(result => {
    const control = document.createElement('div');
    control.className = 'session-control';
    if (result.user.role === 'admin' || result.user.role === 'teacher') {
      const dashboard = document.createElement('a');
      dashboard.href = '/admin.html';
      dashboard.className = 'session-dashboard-link';
      dashboard.textContent = '教师看板';
      dashboard.title = '打开课程学习看板';
      control.append(dashboard);
    }
    const name = document.createElement('span');
    name.textContent = result.user.username;
    const agent = result.agent || {};
    const byok = agent.byok === true || agent.source === 'byok';
    const remaining = result.agent_requests_remaining;
    const quotaLabel = byok ? '个人 key · 不限平台次数' : `今日NLP WhyLab剩余 ${remaining ?? '—'} 次提问`;
    name.title = quotaLabel;
    const quota = document.createElement('small');
    quota.id = 'session-quota';
    quota.textContent = byok ? '个人 key · 不限平台次数' : `剩余 ${remaining ?? '—'} 次`;
    quota.classList.toggle('byok', byok);
    const logout = document.createElement('button');
    logout.type = 'button';
    logout.textContent = '退出';
    logout.addEventListener('click', async () => {
      logout.disabled = true;
      try { await fetch('/api/auth/logout', {method:'POST'}); } finally { location.assign('/login.html') }
    });
    control.append(name, quota, logout);
    const sharedHeader = target.closest('.model-topbar') || document.querySelector('.model-topbar');
    (sharedHeader || target).appendChild(control);
  }).catch(() => location.assign('/login.html'));
  document.addEventListener('nlp-agent-used', () => {
    fetch('/api/auth/me').then(response=>response.json()).then(result=>{
      const quota = document.getElementById('session-quota');
      if (!quota) return;
      const agent = result.agent || {};
      const byok = agent.byok === true || agent.source === 'byok';
      const remaining = result.agent_requests_remaining;
      quota.textContent = byok ? '个人 key · 不限平台次数' : `剩余 ${remaining ?? '—'} 次`;
      quota.classList.toggle('byok', byok);
    }).catch(()=>{});
  });
})();
