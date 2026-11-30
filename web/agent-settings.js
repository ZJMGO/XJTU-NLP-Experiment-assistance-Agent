/* Shared BYOK provider settings for authenticated model pages. */
(() => {
  const brand = window.WHYLAB_BRAND || {
    name: 'NLP WhyLab',
    assistant: 'WhyLab 实验导师',
  };
  const header = document.querySelector('header.model-topbar, header.site-header, header.topbar, header.models-topbar, header.experiments-topbar');
  const nav = header?.querySelector('.model-topbar-actions, nav');
  if (!header || !nav || document.getElementById('agent-settings-dialog')) return;
  // Some legacy pages load this script after the navigation script; keep one
  // settings trigger even if the page has a custom header action row.
  const trigger = document.createElement('button');
  trigger.type = 'button'; trigger.className = 'agent-settings-trigger';
  trigger.textContent = 'AI 设置'; trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-label', '打开 AI Provider 设置');
  const themeToggle = nav.querySelector('[data-theme-toggle]');
  const actionRow = themeToggle?.parentElement;
  if (actionRow) actionRow.insertBefore(trigger, themeToggle);
  else nav.append(trigger);
  const dialog = document.createElement('dialog');
  dialog.id = 'agent-settings-dialog'; dialog.className = 'agent-settings-dialog';
  dialog.innerHTML = `<form method="dialog" class="agent-settings-card" id="agent-settings-form"><header class="agent-settings-heading"><div><small>AI PROVIDER</small><h2>${brand.assistant} 设置</h2><p>可以使用课程服务，也可以临时携带自己的 OpenAI 兼容密钥。</p></div><button type="button" class="agent-settings-close" data-close aria-label="关闭">×</button></header><div class="agent-settings-status" id="agent-settings-status" role="status">正在读取当前模式…</div><label for="agent-settings-key">API key <span>只在本次提交中使用，不会写入浏览器</span></label><input id="agent-settings-key" type="password" autocomplete="new-password" spellcheck="false" maxlength="512" placeholder="sk-…"><label for="agent-settings-base">Base URL <span>兼容 /v1/chat/completions 的地址</span></label><input id="agent-settings-base" type="url" autocomplete="off" spellcheck="false" maxlength="300" placeholder="https://api.deepseek.com"><label for="agent-settings-model">模型名称</label><input id="agent-settings-model" type="text" autocomplete="off" spellcheck="false" maxlength="128" placeholder="deepseek-chat"><p class="agent-settings-hint">个人 key 不占用课程服务每日次数；清除后恢复课程服务限制。密钥仅保存在当前服务进程内。</p><p class="agent-settings-error" id="agent-settings-error" role="alert" hidden></p><footer><button type="button" class="agent-settings-clear">清除个人 key</button><button type="submit" class="agent-settings-save">保存并使用</button></footer></form>`;
  document.body.append(dialog);
  const $ = id => document.getElementById(id), status = $('agent-settings-status'), error = $('agent-settings-error'), key = $('agent-settings-key'), base = $('agent-settings-base'), model = $('agent-settings-model');
  const showError = message => { error.textContent = message || ''; error.hidden = !message; };
  const apply = data => { const label = data.source === 'byok' ? 'AI 设置 · 个人 key' : data.configured ? 'AI 设置 · 课程服务' : 'AI 设置 · 未接入'; trigger.textContent = label; trigger.title = data.source === 'byok' ? '当前使用个人 key，不计课程每日次数' : data.configured ? `当前使用课程服务，今日剩余 ${data.remaining ?? '—'} 次` : '当前未接入模型，可继续查看本地证据'; trigger.classList.toggle('byok', data.source === 'byok'); trigger.classList.toggle('offline', !data.configured); status.textContent = data.source === 'byok' ? `个人 key · ${data.model || '自定义模型'} · 不计课程每日次数` : data.configured ? `课程服务 · ${data.model || '已配置模型'} · 今日剩余 ${data.remaining ?? '—'} 次` : '未接入模型 · 可继续查看本地证据'; status.classList.toggle('byok', data.source === 'byok'); status.classList.toggle('offline', !data.configured); if (data.base_url && !base.value) base.value = data.base_url; if (data.model && !model.value) model.value = data.model; window.dispatchEvent(new CustomEvent('yuzheng-agent-status', {detail:data})); };
  async function load() { try { const response = await fetch('/api/agent/status', {headers:{Accept:'application/json'}}), data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || `服务返回 ${response.status}`); apply(data); } catch (exception) { status.textContent = '无法读取实验导师状态'; status.classList.add('offline'); showError(exception.message || '请稍后重试。'); } }
  const close = () => typeof dialog.close === 'function' ? dialog.close() : dialog.removeAttribute('open');
  trigger.addEventListener('click', () => { showError(''); if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); key.focus(); load(); });
  dialog.querySelector('[data-close]').addEventListener('click', close); dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  dialog.querySelector('.agent-settings-clear').addEventListener('click', async () => { showError(''); try { const response = await fetch('/api/agent/config', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clear:true})}), data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || '清除失败'); key.value = ''; apply(data); close(); } catch (exception) { showError(exception.message || '清除失败，请重试。'); } });
  $('agent-settings-form').addEventListener('submit', async event => { event.preventDefault(); showError(''); if (!key.value.trim()) { showError('请输入 API key；恢复课程服务请使用“清除个人 key”。'); key.focus(); return; } const save = dialog.querySelector('.agent-settings-save'); save.disabled = true; try { const response = await fetch('/api/agent/config', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({api_key:key.value.trim(),base_url:base.value.trim(),model:model.value.trim()})}), data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || '保存失败，请检查输入。'); key.value = ''; apply(data); close(); } catch (exception) { showError(exception.message || '保存失败，请检查输入。'); } finally { save.disabled = false; } });
  load();
})();
