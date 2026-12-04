(() => {
  const $ = id => document.getElementById(id);
  let registrationOpen = true;
  function switchTab(tab) {
    const register = tab === 'register';
    $('login-form').hidden = register;
    $('register-form').hidden = !register;
    $('login-tab').classList.toggle('active', !register);
    $('register-tab').classList.toggle('active', register);
    $('login-tab').setAttribute('aria-pressed', String(!register));
    $('register-tab').setAttribute('aria-pressed', String(register));
    $('auth-status').classList.remove('has-error');
    $('auth-status').textContent = '';
  }
  $('login-tab').addEventListener('click', () => switchTab('login'));
  $('register-tab').addEventListener('click', () => {
    if (!registrationOpen) return;
    switchTab('register');
  });
  async function submit(path, form) {
    const button = form.querySelector('.submit');
    button.disabled = true;
    $('auth-status').classList.remove('has-error');
    $('auth-status').textContent = '正在处理…';
    try {
      const payload = Object.fromEntries(new FormData(form));
      const response = await fetch(path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result = await response.json();
      if (!response.ok) throw Error(result.error || '操作失败');
      location.reload();
    } catch (error) {
      $('auth-status').classList.add('has-error');
      $('auth-status').textContent = error.message;
      button.disabled = false;
    }
  }
  $('login-form').addEventListener('submit', event => {event.preventDefault();submit('/api/auth/login',event.currentTarget)});
  $('register-form').addEventListener('submit', event => {event.preventDefault();submit('/api/auth/register',event.currentTarget)});
  fetch('/api/auth/config').then(response=>response.json()).then(config=>{
    registrationOpen = Boolean(config.registration_open);
    $('register-tab').disabled = !registrationOpen;
    $('registration-note').textContent = registrationOpen ? `剩余 ${config.remaining_slots} 个注册名额。` : '注册暂未开放或名额已满，已有账号可直接登录。';
    if (!registrationOpen) $('auth-status').textContent = $('registration-note').textContent;
    if (registrationOpen && config.registered_users === 0) switchTab('register');
  }).catch(()=>{});
})();
