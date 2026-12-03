(() => {
  const $ = id => document.getElementById(id);
  const state = {students: null, selected: null, detail: null, dashboardRequest: null, detailRequest: 0};
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const number = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  const rows = value => Array.isArray(value) ? value : [];
  const dateText = value => {
    if (!value) return '未记录时间';
    const numeric = typeof value === 'number' || /^\d+$/.test(String(value)) ? Number(value) : NaN;
    const date = new Date(Number.isFinite(numeric) && numeric < 100000000000 ? numeric * 1000 : value);
    return Number.isNaN(date.getTime()) ? '未记录时间' : new Intl.DateTimeFormat('zh-CN', {
      timeZone:'Asia/Shanghai', year:'numeric', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'
    }).format(date);
  };
  const statusLabel = status => ({active:'近期活跃', attention:'需要关注', inactive:'近期无活动'}[status] || '暂无活动记录');
  const lessonLabel = status => ({completed:'已完成流程', in_progress:'进行中', not_started:'未开始', unavailable:'记录不可用'}[status] || '状态未记录');
  const progressValues = student => {
    const progress = student.progress || {};
    const completed = number(progress.completed), total = Math.max(completed, number(progress.total));
    return {...progress, completed, total, ratio:total ? Math.min(100, completed / total * 100) : 0};
  };
  function setAlert(message) {
    $('admin-alert').hidden = !message;
    $('admin-alert').innerHTML = message || '';
  }
  function explainError(error) {
    if (error.status === 401) return '当前会话已失效。<a href="/login.html?next=%2Fadmin.html">重新登录并返回教师看板</a>。';
    if (error.status === 403) return '当前账号没有教师看板权限，请使用课程管理员分配的教师账号。';
    return `读取失败：${esc(error.message || '请稍后重新读取')}。`;
  }
  async function request(endpoint) {
    const response = await fetch(endpoint, {headers:{Accept:'application/json'}, credentials:'same-origin'});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(data.error || `服务返回 ${response.status}`); error.status = response.status; throw error; }
    return data;
  }
  const accessDenied = error => error.status === 401 || error.status === 403;
  async function readPanel(endpoint) {
    try { return {data:await request(endpoint)}; }
    catch (error) {
      if (accessDenied(error)) throw error;
      return {error};
    }
  }
  function clearOverview() {
    $('admin-metrics').innerHTML = '<p class="admin-placeholder">概况暂不可读，请重新读取。</p>';
    $('admin-activity').innerHTML = $('admin-models').innerHTML = '<p class="admin-placeholder">当前统计不可用。</p>';
    $('overview-scope').textContent = '—';
  }
  function renderOverview(data) {
    const metrics = [
      ['学生人数', data.students, '已注册学生，不含教师'],
      ['近 7 天登录', data.active_last_7_days, '账号登录记录'],
      ['正式课程已完成', data.completed_experiments, `${number(data.in_progress_experiments)} 项进行中 · BERT 预览另计`],
      ['账号训练版本', data.runs, 'Transformer 与 RNN'],
      ['需要关注', data.attention, '当前卡点、记录异常或长期无活动'],
    ];
    $('admin-metrics').innerHTML = metrics.map(([label, value, detail], index) => `<article class="admin-metric ${index === 4 && value ? 'attention' : ''}"><small>${label}</small><strong>${number(value)}</strong><p>${esc(detail)}</p></article>`).join('');
    $('overview-scope').textContent = (data.scope || '当前课程账号') + (data.unavailable_records ? `；${number(data.unavailable_records)} 项记录不可读，统计可能不完整。` : '');
    const activity = rows(data.recent_activity).slice(0, 8);
    const actions = {register:'注册课程账号', login:'登录课程平台', logout:'退出课程平台', agent_request:'使用课程服务的实验导师'};
    $('admin-activity').innerHTML = activity.length ? activity.map(item => `<div class="activity-item"><i class="activity-dot" aria-hidden="true"></i><div><strong>${esc(item.username || '学生')}</strong><p>${esc(actions[item.event] || '账号活动')}</p></div><time>${esc(dateText(item.occurred_at))}</time></div>`).join('') : '<p class="admin-placeholder">暂无账号活动记录。</p>';
    const models = rows(data.model_breakdown).slice(0, 9), max = Math.max(...models.map(item => number(item.count)), 1);
    $('admin-models').innerHTML = models.length ? models.map(item => `<div class="model-bar-row"><span>${esc(item.model)}</span><i><b style="width:${number(item.count) / max * 100}%"></b></i><strong>${number(item.count)}</strong></div>`).join('') : '<p class="admin-placeholder">尚无正式课程完成记录。</p>';
  }
  function clearDetail() {
    state.selected = null;
    state.detail = null;
    state.detailRequest++;
    $('student-detail').hidden = true;
    $('detail-title').textContent = '学生详情';
    $('detail-content').innerHTML = '';
  }
  function renderStudents() {
    if (!state.students) {
      if (state.selected !== null) clearDetail();
      $('student-count').textContent = '—';
      $('student-rows').innerHTML = '<tr><td colspan="5" class="admin-placeholder">学生名单暂不可读。</td></tr>';
      return;
    }
    const search = $('student-search').value.trim().toLowerCase(), filter = $('student-filter').value;
    const visible = state.students.filter(student => (!search || String(student.username).toLowerCase().includes(search)) &&
      (filter === 'all' || student.activity_status === filter));
    if (state.selected !== null && !visible.some(student => String(student.id) === state.selected)) clearDetail();
    $('student-count').textContent = `${visible.length} / ${state.students.length} 人`;
    $('student-rows').innerHTML = visible.length ? visible.map(student => {
      const progress = progressValues(student), status = student.activity_status;
      return `<tr><td><span class="student-name">${esc(student.username)}<small>${student.status === 'disabled' ? '账号已停用' : '课程学生'}</small></span></td><td><span class="student-field-label" aria-hidden="true">正式课程进度</span><div class="student-progress"><div><span>${progress.completed} / ${progress.total || '—'} 项已完成</span><span>${Math.round(progress.ratio)}%</span></div><i><b style="width:${progress.ratio}%"></b></i><small>进行中 ${number(progress.in_progress)} · 未开始 ${number(progress.not_started)}${progress.unavailable ? ` · 异常 ${number(progress.unavailable)}` : ''}</small></div></td><td><span class="student-field-label" aria-hidden="true">最近课程记录</span><span class="student-time">${esc(dateText(student.last_learning_at))}<small>${esc(student.last_learning_label || '尚无课程保存时间')}</small><small>最近登录：${esc(dateText(student.last_login_at))}</small></span></td><td><span class="status-pill ${esc(status || 'inactive')}" title="${esc(student.attention_reason || '')}">${statusLabel(status)}</span>${student.attention_reason ? `<small class="student-attention">${esc(student.attention_reason)}</small>` : ''}</td><td><button class="student-open" type="button" aria-label="查看 ${esc(student.username)} 的学习详情" aria-controls="student-detail" data-student-id="${esc(student.id)}">查看详情 ↗</button></td></tr>`;
    }).join('') : '<tr><td colspan="5" class="admin-placeholder">没有符合筛选条件的学生；可清空账号名或切换为全部。</td></tr>';
    document.querySelectorAll('.student-open').forEach(button => button.addEventListener('click', () => loadDetail(button.dataset.studentId)));
  }
  function description(items, valueKey = 'text') {
    return `<dl class="lesson-description">${rows(items).map(item => `<div><dt>${esc(item.label)}</dt><dd>${esc(item[valueKey])}</dd></div>`).join('')}</dl>`;
  }
  function renderCourse(lesson, open) {
    const saved = lesson.saved_time || {}, step = !lesson.available ? '待恢复后读取当前步骤' : lesson.flow_complete ? '流程已归档' : `第 ${number(lesson.stage) + 1} / ${number(lesson.final_stage)} 步 · ${lesson.stage_name || '步骤未记录'}`;
    const errors = rows(lesson.recent_errors), coaching = rows(lesson.coach_history);
    return `<details class="teacher-lesson ${esc(lesson.status)}" data-lesson-id="${esc(lesson.id)}" ${open ? 'open' : ''}><summary><span class="teacher-lesson-title"><b>${esc(lesson.title)}</b><small>${esc(step)}${lesson.kind === 'preview' ? ' · 指导预览' : ''}</small></span><span class="teacher-lesson-meta"><span class="status-pill ${lesson.status === 'unavailable' ? 'attention' : lesson.status === 'not_started' ? 'inactive' : ''}">${lessonLabel(lesson.status)}</span><small>${esc(dateText(saved.at))}</small></span></summary><div class="teacher-lesson-body">${lesson.error || lesson.storage_warning ? `<p class="teacher-record-warning" role="note">${esc(lesson.error || lesson.storage_warning)}</p>` : ''}${lesson.available ? `<p class="lesson-saved-time">${esc(saved.label || '尚无课程保存时间')}；本节流程完成不等于解释已获教师评价。</p><div class="teacher-evidence-grid"><section><h4>程序证据 <small>${lesson.evidence_submitted ? '已提交数值核验' : '尚无学生取证提交'}</small></h4>${rows(lesson.verified).length ? description(lesson.verified, 'value') : '<p class="admin-placeholder">尚未保存程序证据；不会根据文字报告补造数值。</p>'}</section><section><h4>学生自述 <small>保存原意，待教师判断</small></h4>${rows(lesson.student_text).length ? description(lesson.student_text) : '<p class="admin-placeholder">尚无已提交的预测、解释或反思。浏览器本机草稿不在此视图中。</p>'}</section></div><section class="teacher-next"><h4>下一步与复验计划</h4><p><strong>${esc(lesson.next_step?.title || '当前步骤')}</strong> · ${esc(lesson.next_step?.instruction || '暂无下一步记录。')}</p>${rows(lesson.next_test).length ? description(lesson.next_test) : '<p class="admin-placeholder">尚未提交下一次实验计划；该课程未要求的字段也不作补全。</p>'}</section>${errors.length || coaching.length ? `<section class="teacher-learning-signals"><h4>最近保存的卡点与求助</h4><p class="lesson-saved-time">按保存顺序显示最近内容；旧记录未保存逐条发生时间。</p>${errors.map(item => `<div class="teacher-signal error"><strong>${item.current ? '当前步骤提示' : `历史步骤 ${(item.stage ?? -1) + 1} 提示`}</strong><p>${esc(item.message)}</p></div>`).join('')}${coaching.map(item => `<div class="teacher-signal"><strong>步骤 ${(item.stage ?? -1) + 1} · 实验导师对话</strong>${item.student_text ? `<p><b>学生：</b>${esc(item.student_text)}</p>` : ''}${item.feedback ? `<p><b>导师：</b>${esc(item.feedback)}</p>` : ''}</div>`).join('')}</section>` : '<p class="lesson-saved-time">本节没有保存的错误或导师对话；这不代表学生没有遇到困难。</p>'}` : '<p class="admin-placeholder">原记录已保留；恢复后可重新读取。其他课程仍可查看。</p>'}</div></details>`;
  }
  function renderLessons() {
    const lessons = rows(state.detail?.learning?.lessons), filter = $('detail-lesson-filter').value;
    const visible = lessons.filter(item => filter === 'all' || (filter === 'preview' ? item.kind === 'preview' : item.kind === 'formal' && item.status === filter));
    const firstOpen = visible.find(item => item.status === 'in_progress' || item.status === 'unavailable') || visible.find(item => item.status === 'completed');
    $('detail-lessons').innerHTML = visible.length ? visible.map(lesson => renderCourse(lesson, lesson === firstOpen)).join('') : '<p class="admin-placeholder">当前筛选下没有课程记录。</p>';
    $('detail-lesson-count').textContent = `${visible.length} 项`;
  }
  function renderDetail(data) {
    const student = data.student || {}, progress = progressValues(student), learning = data.learning || {}, latest = learning.latest_learning || {}, usage = student.agent_usage || {};
    state.detail = data;
    $('detail-title').textContent = `${student.username || '学生'} · 学习详情`;
    const runs = rows(data.recent_runs);
    $('detail-content').innerHTML = `<div class="admin-detail-grid"><div class="detail-card"><small>正式课程已完成</small><strong>${progress.completed} / ${progress.total || '—'}</strong><p>进行中 ${number(progress.in_progress)} · 未开始 ${number(progress.not_started)} · 异常 ${number(progress.unavailable)}</p></div><div class="detail-card"><small>最近课程记录</small><strong>${esc(dateText(latest.at))}</strong><p>${esc(latest.label || '尚无课程保存时间')}</p></div><div class="detail-card"><small>今日平台导师调用</small><strong>${number(usage.requests_today)} 次</strong><p>近 ${number(usage.days) || 30} 天共 ${number(usage.requests)} 次；不含个人 key 调用。</p></div><div class="detail-card"><small>账号状态</small><strong>${student.status === 'disabled' ? '已停用' : '正常'}</strong><p>注册：${esc(dateText(student.created_at))}<br>最近登录：${esc(dateText(student.last_login_at))}</p></div></div><p class="teacher-detail-note">${esc(learning.note || '服务端尚未提供课程详情，请更新服务后重新读取。')}</p><section class="teacher-course-section" aria-labelledby="detail-courses-title"><div class="teacher-course-heading"><div><h3 id="detail-courses-title">各课记录</h3><small>展开查看程序证据、学生自述与卡点；BERT 预览单列。</small></div><label>筛选课程<select id="detail-lesson-filter"><option value="all">全部课程</option><option value="in_progress">正式课程 · 进行中</option><option value="completed">正式课程 · 已完成</option><option value="not_started">正式课程 · 未开始</option><option value="unavailable">正式课程 · 记录异常</option><option value="preview">BERT 指导预览</option></select></label><span id="detail-lesson-count"></span></div><div id="detail-lessons"></div></section><section class="detail-list teacher-training"><div class="admin-panel-heading"><h3>账号训练版本</h3><small>共 ${number(data.training_run_count)} 条，最多展示 20 条</small></div>${rows(data.unavailable_models).length ? `<p class="teacher-record-warning">${rows(data.unavailable_models).map(esc).join('、')} 训练记录暂不可读，其他记录仍可查看。</p>` : ''}${runs.length ? runs.map(run => `<div class="run-line"><div><strong>${esc(run.model_name)}</strong><small>${esc(run.summary || '训练完成')}</small></div><span>${esc(dateText(run.created_at))}</span></div>`).join('') : '<p class="admin-placeholder">尚无账号训练版本。查看看板不会自动创建或训练模型。</p>'}</section>`;
    $('detail-lesson-filter').addEventListener('change', renderLessons);
    renderLessons();
  }
  async function loadDetail(id, moveFocus = true) {
    const student = state.students?.find(item => String(item.id) === id);
    if (!student) return;
    state.selected = id;
    state.detail = null;
    const requestId = ++state.detailRequest;
    $('detail-title').textContent = `${student.username || '学生'} · 学习详情`;
    $('detail-content').innerHTML = '<p class="admin-placeholder" role="status">正在读取课程证据与学生记录…</p>';
    $('student-detail').hidden = false;
    if (moveFocus) {
      $('detail-title').focus({preventScroll:true});
      $('student-detail').scrollIntoView({block:'start'});
    }
    try {
      const data = await request(`/api/admin/students/${encodeURIComponent(id)}`);
      if (requestId === state.detailRequest && state.selected === id) renderDetail(data);
    } catch (error) {
      if (requestId !== state.detailRequest) return;
      if (accessDenied(error)) { clearDashboardAccess(error); return; }
      $('detail-content').innerHTML = `<p class="admin-alert" role="alert">${explainError(error)}</p><button type="button" class="admin-back" id="detail-retry">重新读取该学生</button>`;
      $('detail-retry').addEventListener('click', () => loadDetail(id));
    }
  }
  function clearDashboardAccess(error) {
    state.dashboardRequest = null;
    state.students = null;
    $('student-search').value = '';
    clearOverview();
    renderStudents();
    setAlert(explainError(error));
    $('admin-access').textContent = error.status === 401 ? '需要重新登录' : '教师权限不足';
    $('admin-access').className = 'admin-access denied';
    $('admin-data-status').textContent = '无法读取教师数据';
    $('admin-updated').textContent = '—';
    $('admin-refresh').disabled = false;
  }
  async function loadDashboard() {
    if (state.dashboardRequest) return;
    const refresh = Symbol();
    state.dashboardRequest = refresh;
    $('admin-refresh').disabled = true; setAlert('');
    $('admin-access').textContent = '正在读取教师数据…'; $('admin-access').className = 'admin-access';
    $('admin-data-status').textContent = '正在读取看板数据…';
    try {
      const [overviewResult, studentsResult] = await Promise.all([readPanel('/api/admin/overview'), readPanel('/api/admin/students?size=500')]);
      if (state.dashboardRequest !== refresh) return;
      const overview = overviewResult.data, students = studentsResult.data;
      const failures = [overviewResult.error, studentsResult.error].filter(Boolean);
      if (overview) renderOverview(overview);
      else clearOverview();
      state.students = students ? rows(students.students) : null;
      renderStudents();
      if (failures.length) {
        setAlert(failures.map(explainError).join('<br>'));
        $('admin-access').textContent = '看板部分不可用';
        $('admin-access').className = 'admin-access denied';
        $('admin-data-status').textContent = '部分数据未能读取';
      } else {
        $('admin-access').textContent = overview.role === 'admin' ? '管理员 · 只读视图' : '教师 · 只读视图';
        $('admin-access').className = 'admin-access ready';
        $('admin-data-status').textContent = '课程记录已更新';
        $('admin-updated').textContent = `更新于 ${dateText(overview.generated_at || Date.now())}（北京时间）${students.total > state.students.length ? ' · 当前展示前 500 名学生' : ''}`;
      }
      if (state.selected && students) await loadDetail(state.selected, false);
    } catch (error) {
      if (state.dashboardRequest !== refresh) return;
      if (accessDenied(error)) clearDashboardAccess(error);
      else setAlert(explainError(error));
    } finally {
      if (state.dashboardRequest === refresh) {
        state.dashboardRequest = null;
        $('admin-refresh').disabled = false;
      }
    }
  }
  $('admin-refresh').addEventListener('click', loadDashboard);
  $('student-search').addEventListener('input', renderStudents);
  $('student-filter').addEventListener('change', renderStudents);
  $('detail-close').addEventListener('click', () => {
    const opener = Array.from(document.querySelectorAll('.student-open')).find(button => button.dataset.studentId === state.selected);
    clearDetail();
    (opener || $('student-search')).focus();
  });
  loadDashboard();
})();
