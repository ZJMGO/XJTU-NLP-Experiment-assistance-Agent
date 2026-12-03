(() => {
  const findTarget = () => document.querySelector('header.model-topbar, .rnn-topbar, .home-links, .topbar, .model-picker, .guide-top, .models-topbar, .experiments-topbar, .portfolio-top');
  if (!findTarget() && document.readyState !== 'loading') return;
  const account = window.NLPLearning?.ready || fetch('/api/auth/me').then(response => {
    return response.ok ? response.json() : {status: response.status};
  });
  account.catch(() => null).then(async result => {
    if (result?.status === 401) {
      const destination = location.pathname + location.search + location.hash;
      location.replace('/login.html?' + new URLSearchParams({next: destination}));
      return;
    }
    if (!result?.user) return;
    if (!findTarget() && document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}));
    // Navigation can replace the legacy children while authentication is pending.
    // Select the current header after identity resolves, rather than a removed nav.
    const target = findTarget();
    if (!target) return;
    const sharedHeader = target.closest('.model-topbar') || document.querySelector('header.model-topbar');
    const container = sharedHeader || target;
    if (container.querySelector('.session-control')) return;
    const control = document.createElement('div');
    control.className = 'session-control';
    if (location.pathname !== '/admin.html' && (result.user.role === 'admin' || result.user.role === 'teacher')) {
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
    const quotaLabel = byok ? '个人 key · 不限平台次数' : `今日 WhyLab 剩余 ${remaining ?? '—'} 次提问`;
    name.title = quotaLabel;
    const quota = document.createElement('small');
    quota.id = 'session-quota';
    quota.textContent = byok ? '个人 key · 不限平台次数' : `剩余 ${remaining ?? '—'} 次`;
    quota.classList.toggle('byok', byok);
    const logout = document.createElement('button');
    logout.type = 'button';
    logout.textContent = '退出';
    const logoutStatus = document.createElement('small');
    logoutStatus.className = 'session-logout-status';
    logoutStatus.setAttribute('role', 'status');
    logout.addEventListener('click', async () => {
      if (logout.getAttribute('aria-disabled') === 'true') return;
      logout.setAttribute('aria-disabled', 'true');
      logout.textContent = '正在退出…';
      logoutStatus.textContent = '';
      try {
        const response = await fetch('/api/auth/logout', {method:'POST', signal:AbortSignal.timeout(15000)});
        if (!response.ok && response.status !== 401) throw new Error();
      } catch {
        logout.removeAttribute('aria-disabled');
        logout.textContent = '重试退出';
        logoutStatus.textContent = '未能确认退出，草稿已保留。';
        return;
      }
      if (window.NLPLearning) window.NLPLearning.clearLocalAccount();
      else try {
        const prefix = `nlp-learning:${encodeURIComponent(result.user.id)}:`;
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key && (key.startsWith(prefix) || key.startsWith('yuzheng-guided-report:') || key === 'yuzheng-embedding-reflections')) localStorage.removeItem(key);
        }
      } catch { /* Storage may be disabled. */ }
      location.replace('/login.html');
    });
    control.append(name, quota, logout, logoutStatus);
    container.appendChild(control);
  });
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
