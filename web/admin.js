(() => {
  const $ = id => document.getElementById(id);
  const state = {overview: null, students: [], selected: null, busy: false};
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const first = (object, keys, fallback = null) => {
    for (const key of keys) {
      const value = key.split('.').reduce((current, part) => current?.[part], object);
      if (value !== undefined && value !== null) return value;
    }
    return fallback;
  };
  const dateText = value => {
    if (!value) return '暂无记录';
    const numeric = typeof value === 'number' || /^\d+$/.test(String(value)) ? Number(value) : NaN;
    const date = new Date(Number.isFinite(numeric) && numeric < 100000000000 ? numeric * 1000 : value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'}).format(date);
  };
  const dateValue = value => {
    if (!value) return null;
    const numeric = typeof value === 'number' || /^\d+$/.test(String(value)) ? Number(value) : NaN;
    const date = new Date(Number.isFinite(numeric) && numeric < 100000000000 ? numeric * 1000 : value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const relativeStatus = student => {
    const raw = String(first(student, ['status','activity_status'], '')).toLowerCase();
    if (['attention','at_risk','risk','blocked','需要关注'].includes(raw)) return 'attention';
    if (['inactive','idle','无活动'].includes(raw)) return 'inactive';
    const last = dateValue(first(student, ['last_active','last_activity','updated_at'], 0));
    if (last && Date.now() - last.getTime() > 14 * 86400000) return 'inactive';
    return 'active';
  };
  const statusLabel = status => ({active:'近期活跃', attention:'需要关注', inactive:'近期无活动'}[status] || '近期活跃');
  const progressValues = student => {
    const progress = first(student, ['progress','completion'], {}) || {};
    const completed = number(first(student, ['completed','completed_experiments','progress.completed','completion.completed'], first(progress, ['completed','done'], 0)));
    const total = Math.max(completed, number(first(student, ['total','total_experiments','progress.total','completion.total'], first(progress, ['total','available'], 0))));
    return {completed, total, ratio: total ? Math.min(100, completed / total * 100) : 0};
  };
  const normalizeStudents = value => {
    const rows = Array.isArray(value) ? value : (value?.students || value?.items || value?.users || []);
    return rows.map((student, index) => ({...student, id: String(student.id ?? student.user_id ?? student.username ?? index), username: String(student.username ?? student.name ?? student.user ?? `学生 ${index + 1}`)}));
  };
  const metricValue = (object, keys, fallback = 0) => number(first(object, keys, fallback));

  function setAlert(message, visible = true) {
    const alert = $('admin-alert');
    alert.hidden = !visible;
    alert.innerHTML = visible ? message : '';
  }
  function explainError(error, response, endpoint) {
    const status = response?.status;
    if (status === 401) return '当前会话已失效。<a href="/login.html">重新登录</a>后再打开教师看板。';
    if (status === 403) return '当前账号没有教师看板权限。请使用课程管理员分配的教师账号。';
    if (status === 404) return `服务端尚未提供 <code>${esc(endpoint)}</code>，看板页面已经就绪，等待管理员部署接口。`;
    if (status === 429) return '看板请求过于频繁，请稍后再重新读取。';
    return `读取教师看板失败：${esc(error?.message || `服务返回 ${status || '未知错误'}`)}。`;
  }
  async function request(endpoint) {
    const response = await fetch(endpoint, {headers:{Accept:'application/json'}, credentials:'same-origin'});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(data.error || `服务返回 ${response.status}`); error.response = response; throw error; }
    return data;
  }
  function renderMetrics(data) {
    const source = data?.metrics || data?.overview || data || {};
    const metrics = [
      ['学生人数', metricValue(source, ['students','student_count','users']) , '已注册账号'],
      ['近期活跃', metricValue(source, ['active_last_7_days','active_today','active_students','students_active']) , '最近 7 天登录过'],
      ['已完成实验', metricValue(source, ['completed_experiments','experiments_completed','completed']) , '服务端记录'],
      ['训练记录', metricValue(source, ['runs','experiment_runs','total_runs']) , 'Transformer 与 RNN 账号训练版本'],
      ['需要关注', metricValue(source, ['attention','at_risk','students_attention','blocked']) , '超过 14 天未登录'],
    ];
    $('admin-metrics').innerHTML = metrics.map(([label, value, detail], index) => `<article class="admin-metric ${index === 4 && value ? 'attention' : ''}"><small>${label}</small><strong>${value}</strong><p>${detail}</p></article>`).join('');
    const scope = first(data, ['scope','period','range'], '当前课程账号');
    $('overview-scope').textContent = String(scope) + (data.unavailable_records ? `；${data.unavailable_records} 项记录暂不可用，统计可能不完整。` : '');
  }
  function renderActivity(data) {
    const activity = first(data, ['recent_activity','activity','timeline'], []) || [];
    if (!Array.isArray(activity) || !activity.length) { $('admin-activity').innerHTML = '<div class="admin-placeholder">暂无最近活动。</div>'; return; }
    $('admin-activity').innerHTML = activity.slice(0, 8).map(item => {
      const who = first(item, ['username','student','user','name'], '学生');
      const rawAction = first(item, ['message','action','event','title'], '完成一次实验记录');
      const action = ({register:'注册课程账号', login:'登录课程平台', logout:'退出课程平台', agent_request:'使用 WhyLab 实验导师'})[rawAction] || rawAction;
      const model = first(item, ['model_name','model','experiment'], '');
      return `<div class="activity-item"><i class="activity-dot" aria-hidden="true"></i><div><strong>${esc(who)}${model ? ` · ${esc(model)}` : ''}</strong><p>${esc(action)}</p></div><time>${esc(dateText(first(item, ['created_at','occurred_at','timestamp','at','updated_at'], null)))}</time></div>`;
    }).join('');
  }
  function renderModels(data) {
    const rows = first(data, ['model_breakdown','models','experiment_breakdown'], []) || [];
    const normalized = Array.isArray(rows) ? rows.map(item => ({label:String(first(item, ['name','model_name','model'], item.label ?? '未命名')), value:number(first(item, ['count','runs','value'], 0))})) : Object.entries(rows).map(([label, value]) => ({label, value:number(value)}));
    const max = Math.max(...normalized.map(item => item.value), 1);
    $('admin-models').innerHTML = normalized.length ? normalized.slice(0, 10).map(item => `<div class="model-bar-row"><span>${esc(item.label)}</span><i><b style="width:${Math.max(0, Math.min(100, item.value / max * 100))}%"></b></i><strong>${item.value}</strong></div>`).join('') : '<div class="admin-placeholder">暂无模型统计。</div>';
  }
  function renderStudents() {
    const search = $('student-search').value.trim().toLowerCase();
    const filter = $('student-filter').value;
    const visible = state.students.filter(student => {
      const status = relativeStatus(student);
      return (!search || student.username.toLowerCase().includes(search)) && (filter === 'all' || status === filter);
    });
    $('student-count').textContent = `${visible.length} / ${state.students.length} 人`;
    $('student-rows').innerHTML = visible.length ? visible.map(student => {
      const progress = progressValues(student), status = relativeStatus(student), last = first(student, ['last_active','last_activity','updated_at'], null);
      return `<tr><td><span class="student-name">${esc(student.username)}<small>${esc(first(student, ['id','user_id'], ''))}</small></span></td><td><div class="student-progress"><div><span>${progress.completed} / ${progress.total || '—'} 个实验</span><span>${progress.total ? `${Math.round(progress.ratio)}%` : '—'}</span></div><i><b style="width:${progress.ratio}%"></b></i></div></td><td>${esc(dateText(last))}</td><td><span class="status-pill ${status}">${statusLabel(status)}</span></td><td><button class="student-open" type="button" data-student-id="${esc(student.id)}">查看详情 ↗</button></td></tr>`;
    }).join('') : '<tr><td colspan="5" class="admin-placeholder">没有符合当前筛选条件的学生。</td></tr>';
    document.querySelectorAll('.student-open').forEach(button => button.addEventListener('click', () => loadDetail(button.dataset.studentId)));
  }
  function renderUnavailable() {
    $('admin-metrics').innerHTML = '<div class="admin-placeholder">概况接口暂时不可用。</div>';
    $('admin-activity').innerHTML = '<div class="admin-placeholder">暂时无法读取最近活动。</div>';
    $('admin-models').innerHTML = '<div class="admin-placeholder">暂时无法读取模型统计。</div>';
    $('overview-scope').textContent = '—';
  }
  function renderDetail(data, fallback) {
    const student = data?.student || data?.user || data || fallback || {};
    const progress = progressValues(student), runs = first(data, ['recent_runs','runs','experiments'], []) || [], modelProgress = first(data, ['progress_by_model','models','progress'], []) || [];
    const modelRows = Array.isArray(modelProgress) ? modelProgress : Object.entries(modelProgress).map(([label, value]) => ({name:label, ...value}));
    $('detail-title').textContent = `${student.username || fallback?.username || '学生'} · 详情`;
    $('detail-content').innerHTML = `<div class="admin-detail-grid"><div class="detail-card"><small>实验进度</small><strong>${progress.completed} / ${progress.total || '—'}</strong><p>${progress.total ? `${Math.round(progress.ratio)}% 已完成` : '接口未提供总实验数'}</p></div><div class="detail-card"><small>最近活动</small><strong>${esc(dateText(first(student, ['last_active','last_activity','updated_at'], null)))}</strong><p>服务端记录时间</p></div><div class="detail-card"><small>当前状态</small><strong>${statusLabel(relativeStatus(student))}</strong><p>只读状态，不替代教师评价</p></div><div class="detail-card"><small>账号标识</small><strong>${esc(student.id || fallback?.id || '—')}</strong><p>仅用于读取详情</p></div></div><div class="detail-columns"><section class="detail-list"><h3>按模型进度</h3>${modelRows.length ? modelRows.slice(0, 12).map(item => { const itemProgress=progressValues(item); return `<div class="progress-line"><div><strong>${esc(first(item, ['name','model_name','model'], '未命名模型'))}</strong><small>${item.available === false ? '记录暂不可用，请联系管理员恢复' : itemProgress.total ? `${itemProgress.completed} / ${itemProgress.total} 个实验` : esc(first(item, ['status','detail'], '暂无细分进度'))}</small></div><span>${item.available === false ? '暂不可用' : itemProgress.total ? `${Math.round(itemProgress.ratio)}%` : '—'}</span></div>`; }).join('') : '<div class="admin-placeholder">暂无按模型拆分的进度。</div>'}</section><section class="detail-list"><h3>最近运行</h3>${Array.isArray(runs) && runs.length ? runs.slice(0, 12).map(run => `<div class="run-line"><div><strong>${esc(first(run, ['model_name','model','experiment'], '实验运行'))}</strong><small>${esc(first(run, ['status','summary','result'], '已记录'))}</small></div><span>${esc(dateText(first(run, ['created_at','timestamp','at'], null)))}</span></div>`).join('') : '<div class="admin-placeholder">暂无最近运行。</div>'}</section></div>`;
    $('student-detail').hidden = false;
    $('student-detail').scrollIntoView({behavior:'smooth', block:'start'});
  }
  async function loadDetail(id) {
    const fallback = state.students.find(student => String(student.id) === String(id));
    if (!fallback) return;
    $('detail-content').innerHTML = '<div class="admin-placeholder">正在读取学生详情…</div>';
    $('student-detail').hidden = false;
    try { const data = await request(`/api/admin/students/${encodeURIComponent(id)}`); renderDetail(data, fallback); }
    catch (error) { setAlert(explainError(error, error.response, `/api/admin/students/${id}`)); $('detail-content').innerHTML = '<div class="admin-placeholder">暂时无法读取该学生详情。</div>'; }
  }
  async function loadDashboard() {
    if (state.busy) return;
    state.busy = true; $('admin-refresh').disabled = true; setAlert('', false); $('admin-access').textContent = '正在读取教师数据…'; $('admin-access').className = 'admin-access'; $('admin-data-status').textContent = '正在读取看板数据…';
    try {
      const results = await Promise.allSettled([request('/api/admin/overview'), request('/api/admin/students?size=200')]);
      const overviewResult = results[0], studentsResult = results[1];
      const overview = overviewResult.status === 'fulfilled' ? overviewResult.value : null;
      const students = studentsResult.status === 'fulfilled' ? studentsResult.value : null;
      state.overview = overview;
      state.students = students ? normalizeStudents(students) : [];
      if (overview) {
        renderMetrics(overview); renderActivity(overview); renderModels(overview);
      } else {
        renderUnavailable();
      }
      renderStudents();
      const failures = results.filter(result => result.status === 'rejected');
      if (!failures.length) {
        const role = first(overview, ['role','viewer_role'], 'teacher'); $('admin-access').textContent = role === 'teacher' ? '教师只读视图 · 已授权' : `只读视图 · ${role}`; $('admin-access').className = 'admin-access ready'; $('admin-data-status').textContent = '看板数据已更新'; $('admin-updated').textContent = `更新于 ${dateText(first(overview, ['generated_at','updated_at'], new Date().toISOString()))}`;
      } else {
        const messages = failures.map(result => {
          const index = results.indexOf(result), error = result.reason;
          const endpoint = index === 0 ? '/api/admin/overview' : '/api/admin/students?size=200';
          return explainError(error, error.response, endpoint);
        });
        setAlert(messages.join('<br>'));
        const firstError = failures[0].reason;
        $('admin-access').textContent = firstError.response?.status === 403 ? '教师权限不足' : firstError.response?.status === 401 ? '需要重新登录' : '看板部分不可用'; $('admin-access').className = 'admin-access denied'; $('admin-data-status').textContent = overview || students ? '看板部分数据已更新' : '未能读取看板数据';
      }
    } catch (error) {
      setAlert(explainError(error, error.response, '/api/admin/*')); $('admin-access').textContent = '看板暂不可用'; $('admin-access').className = 'admin-access denied'; $('admin-data-status').textContent = '未能读取看板数据';
    } finally { state.busy = false; $('admin-refresh').disabled = false; }
  }
  $('admin-refresh').addEventListener('click', loadDashboard);
  $('student-search').addEventListener('input', renderStudents);
  $('student-filter').addEventListener('change', renderStudents);
  $('detail-close').addEventListener('click', () => {
    $('student-detail').hidden = true;
    document.querySelector('.admin-students-section')?.scrollIntoView({behavior:'smooth', block:'start'});
  });
  loadDashboard();
})();
