(() => {
  const target = document.querySelector('.home-links, .topbar, .model-picker, .guide-top');
  if (!target) return;
  fetch('/api/auth/me').then(response => {
    if (!response.ok) throw Error('登录已失效');
    return response.json();
  }).then(result => {
    const control = document.createElement('div');
    control.className = 'session-control';
    const name = document.createElement('span');
    name.textContent = result.user.username;
    name.title = `今日欲证剩余 ${result.agent_requests_remaining} 次提问`;
    const quota = document.createElement('small');
    quota.id = 'session-quota';
    quota.textContent = `${result.agent_requests_remaining} 次`;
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
      if (quota) quota.textContent = `${result.agent_requests_remaining} 次`;
    }).catch(()=>{});
  });
})();
