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
      ['注册学生', data.students, '人', '当前课程的学生账号'],
      ['近 7 天登录', data.active_last_7_days, '人', '按登录时间统计'],
      ['正式课程已完成', data.completed_experiments, '项', `进行中 ${number(data.in_progress_experiments)} 项`],
      ['账号训练版本', data.runs, '个', 'Transformer 与 RNN'],
      ['需跟进学生', data.attention, '人', '步骤提示、记录异常或近期无活动'],
    ];
    const canFilter = data.attention > 0 && state.students;
    $('admin-metrics').innerHTML = metrics.map(([label, value, unit, detail], index) => {
      const followup = index === metrics.length - 1;
      return `<article class="admin-metric${followup && value ? ' attention' : ''}">
        <small>${label}</small><strong>${number(value)}<span>${unit}</span></strong>
        ${followup && canFilter ? '<button type="button" id="followup-list" aria-controls="student-rows">查看跟进名单 →</button>' : `<p>${esc(detail)}</p>`}
      </article>`;
    }).join('');
    if (canFilter) $('followup-list').addEventListener('click', () => {
      $('student-search').value = '';
      $('student-filter').value = 'followup';
      renderStudents();
      $('students-title').focus({preventScroll:true});
      $('students-title').scrollIntoView({block:'start'});
    });
    const scope = ['正式课程按学生累计，BERT 预览另计'];
    if (data.sampled_students < data.students) scope.push(`课程与训练统计覆盖前 ${number(data.sampled_students)} 人`);
    if (data.unavailable_records) scope.push(`${number(data.unavailable_records)} 项记录不可读`);
    $('overview-scope').textContent = scope.join(' · ');
    const activity = rows(data.recent_activity).slice(0, 8);
    const actions = {register:'注册课程账号', login:'登录课程平台', logout:'退出课程平台', agent_request:'使用课程服务的实验导师'};
    $('admin-activity').innerHTML = activity.length ? activity.map(item => `<div class="activity-item"><i class="activity-dot" aria-hidden="true"></i><div><strong>${esc(item.username || '学生')}</strong><p>${esc(actions[item.event] || '账号活动')}</p></div><time>${esc(dateText(item.occurred_at))}</time></div>`).join('') : '<p class="admin-placeholder">暂无账号活动记录。</p>';
    const models = rows(data.model_breakdown).slice(0, 9).sort((a, b) => number(b.count) - number(a.count));
    const cohort = number(data.sampled_students ?? data.students);
    $('admin-models').innerHTML = models.length ? models.map(item => {
      const count = number(item.count);
      return `<div class="model-bar-row"><span>${esc(item.model)}</span><i aria-hidden="true"><b style="width:${cohort ? Math.min(100, count / cohort * 100) : 0}%"></b></i><strong>${count} 人</strong></div>`;
    }).join('') : '<p class="admin-placeholder">尚无正式课程完成记录。</p>';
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
    const visible = state.students.filter(student => {
      const matchesStatus = filter === 'all' || student.activity_status === filter ||
        (filter === 'followup' && ['attention', 'inactive'].includes(student.activity_status));
      return matchesStatus && String(student.username).toLowerCase().includes(search);
    });
    if (state.selected !== null && !visible.some(student => String(student.id) === state.selected)) clearDetail();
    $('student-count').textContent = `${visible.length} / ${state.students.length} 人`;
    $('student-rows').innerHTML = visible.length ? visible.map(student => {
      const progress = progressValues(student), status = student.activity_status;
      const reasons = [];
      if (student.current_error_courses) reasons.push(`${number(student.current_error_courses)} 门课有步骤提示`);
      if (progress.unavailable) reasons.push(`${number(progress.unavailable)} 门正式课不可读`);
      if (student.recovery_warnings) reasons.push(`${number(student.recovery_warnings)} 门课有存储提示`);
      if (status === 'inactive' && !student.last_active) reasons.push('尚无登录或课程保存时间');
      else if (student.attention_reason && (status === 'inactive' || !reasons.length)) reasons.push(student.attention_reason);
      const lastLearning = student.last_learning_at ? dateText(student.last_learning_at) : '尚无课程保存时间';
      return `<tr>
        <td><span class="student-name">${esc(student.username)}${student.status === 'disabled' ? '<small>账号已停用</small>' : ''}</span></td>
        <td><span class="student-field-label" aria-hidden="true">正式课程进度</span>
          <div class="student-progress"><div><span>${progress.completed} / ${progress.total || '—'} 项已完成</span><span>${Math.round(progress.ratio)}%</span></div>
            <i aria-hidden="true"><b style="width:${progress.ratio}%"></b></i>
            <small>进行中 ${number(progress.in_progress)} · 未开始 ${number(progress.not_started)}</small></div></td>
        <td><span class="student-field-label" aria-hidden="true">最近课程记录</span>
          <span class="student-time">${esc(lastLearning)}${student.last_learning_at ? `<small>${esc(student.last_learning_label)}</small>` : ''}
            <small>最近登录：${esc(dateText(student.last_login_at))}</small></span></td>
        <td><span class="status-pill ${esc(status || 'inactive')}">${statusLabel(status)}</span>
          ${reasons.length ? `<small class="student-attention">${esc(reasons.join(' · '))}</small>` : ''}</td>
        <td><button class="student-open" type="button" aria-label="查看 ${esc(student.username)} 的学习详情" aria-controls="student-detail" data-student-id="${esc(student.id)}">查看详情</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="5" class="admin-placeholder">${state.students.length ? '没有符合筛选条件的学生。可清空账号名或切换为全部学生。' : '还没有学生账号。学生注册后会出现在这里。'}</td></tr>`;
    document.querySelectorAll('.student-open').forEach(button => button.addEventListener('click', () => loadDetail(button.dataset.studentId)));
  }
  function description(items, valueKey = 'text') {
    return `<dl class="lesson-description">${rows(items).map(item => `<div><dt>${esc(item.label)}</dt><dd>${esc(item[valueKey])}</dd></div>`).join('')}</dl>`;
  }
  function hasLessonIssue(lesson) {
    return Boolean(lesson.current_step_error || lesson.status === 'unavailable' || lesson.storage_warning);
  }
  function ngramCheckRows(checks) {
    const items = [];
    if (checks.baseline_index != null) items.push({label:'第 3 步 · 基线零频位置', value:`索引 ${checks.baseline_index}`});
    if (checks.unseen_index != null) items.push({label:'第 4 步 · 未见组合', value:`索引 ${checks.unseen_index}`});
    if (checks.seen_index != null) items.push({label:'第 4 步 · 已见组合', value:`索引 ${checks.seen_index}`});
    if (checks.probability != null) items.push({label:'第 4 步 · 学生填写的 Add-One 概率', value:checks.probability});
    if (checks.transfer_index != null) items.push({label:'第 8 步 · 换句复验位置', value:`索引 ${checks.transfer_index}`});
    return items;
  }
  function matchesLesson(lesson, filter) {
    switch (filter) {
      case 'all': return true;
      case 'review': return hasLessonIssue(lesson);
      case 'verified': return lesson.ngram_checks ? ngramCheckRows(lesson.ngram_checks).length > 0 : lesson.evidence_submitted === true;
      case 'written': return rows(lesson.student_text).length > 0;
      case 'plan': return rows(lesson.next_test).length > 0;
      case 'preview': return lesson.kind === 'preview';
      default: return lesson.kind === 'formal' && lesson.status === filter;
    }
  }
  function renderCourse(lesson, open) {
    const saved = lesson.saved_time || {};
    const step = !lesson.available ? '待恢复后读取步骤' : lesson.flow_complete ? '流程已归档'
      : `第 ${number(lesson.stage) + 1} / ${number(lesson.final_stage)} 步 · ${lesson.stage_name || '步骤未记录'}`;
    const currentHint = lesson.current_step_error;
    const errors = rows(lesson.recent_errors).filter(item => !(item.current && item.message === currentHint));
    const coaching = rows(lesson.coach_history);
    const notes = [lesson.error, lesson.storage_warning].filter(Boolean);
    const summary = [];
    const checks = lesson.ngram_checks;
    const checkRows = checks ? ngramCheckRows(checks) : [];
    if (currentHint && !checks?.needs_retry) summary.push('当前步骤有提示');
    if (checks) {
      if (checks.baseline_index != null) summary.push('基线零频位置已核对');
      if (checks.probability != null) summary.push('第 4 步概率已核对');
      else if (lesson.stage === 3) summary.push(checks.needs_retry ? '第 4 步取证待更正' : '第 4 步组合与概率待核对');
      else if (lesson.stage > 3) summary.push('未保存第 4 步概率核对值');
    } else if (lesson.evidence_submitted) {
      summary.push('有学生核对记录');
    }
    if (rows(lesson.student_text).length) summary.push('有学生自述');
    if (rows(lesson.next_test).length) summary.push('有复验计划');
    return `<details class="teacher-lesson ${esc(lesson.status)}" data-lesson-id="${esc(lesson.id)}" ${open ? 'open' : ''}>
      <summary>
        <span class="teacher-lesson-title"><b>${esc(lesson.title)}</b><small>${esc(step)}${lesson.kind === 'preview' ? ' · 指导预览' : ''}</small>
          ${summary.length ? `<small class="teacher-lesson-contents">${summary.join(' · ')}</small>` : ''}</span>
        <span class="teacher-lesson-meta"><span class="status-pill ${lesson.status === 'unavailable' ? 'attention' : lesson.status === 'not_started' ? 'inactive' : ''}">${lessonLabel(lesson.status)}</span>
          ${saved.at ? `<small>${saved.basis === 'file_modified' ? '旧记录修改于' : '保存于'} ${esc(dateText(saved.at))}</small>` : ''}</span>
      </summary>
      <div class="teacher-lesson-body">
        ${notes.map(note => `<p class="teacher-record-warning">${esc(note)}</p>`).join('')}
        ${currentHint ? `<p class="teacher-record-warning"><b>当前步骤提示</b>${esc(currentHint)}</p>` : ''}
        ${lesson.available ? `
          <div class="teacher-evidence-grid">
            <section>
              ${checks ? `<h4>学生核对记录</h4>${checkRows.length ? description(checkRows, 'value') : '<p class="admin-placeholder">尚无已保存的核对项目。</p>'}` : ''}
              <h4>${checks ? '程序读数<small>来自已保存的运行轨迹</small>' : '程序证据'}</h4>
              ${rows(lesson.verified).length ? description(lesson.verified, 'value') : '<p class="admin-placeholder">尚无已保存的程序读数。</p>'}</section>
            <section><h4>学生自述<small>预测、解释与反思</small></h4>
              ${rows(lesson.student_text).length ? description(lesson.student_text) : '<p class="admin-placeholder">尚无已提交的学生自述。</p>'}</section>
          </div>
          <section class="teacher-next"><h4>下一步与复验计划</h4>
            <p><strong>${esc(lesson.next_step?.title || '当前步骤')}</strong> · ${esc(lesson.next_step?.instruction || '暂无下一步记录。')}</p>
            ${rows(lesson.next_test).length ? description(lesson.next_test) : '<p class="admin-placeholder">尚无已保存的复验计划。</p>'}
          </section>
          ${errors.length || coaching.length ? `<section class="teacher-learning-signals"><h4>最近保存的提示与导师对话</h4>
            ${errors.map(item => `<div class="teacher-signal error"><strong>${item.current ? '当前步骤提示' : item.stage != null ? `第 ${item.stage + 1} 步提示` : '历史步骤提示'}</strong><p>${esc(item.message)}</p></div>`).join('')}
            ${coaching.map(item => `<div class="teacher-signal"><strong>${item.stage != null ? `第 ${item.stage + 1} 步 · ` : ''}实验导师对话</strong>${item.student_text ? `<p><b>学生：</b>${esc(item.student_text)}</p>` : ''}${item.feedback ? `<p><b>导师：</b>${esc(item.feedback)}</p>` : ''}</div>`).join('')}
          </section>` : ''}
        ` : '<p class="admin-placeholder">恢复记录后可重新读取。</p>'}
      </div>
    </details>`;
  }
  function renderLessons() {
    const lessons = rows(state.detail?.learning?.lessons);
    const visible = lessons.filter(item => matchesLesson(item, $('detail-lesson-filter').value));
    const firstOpen = visible.find(hasLessonIssue) || visible.find(item => item.status === 'in_progress') || visible.find(item => item.status === 'completed');
    $('detail-lessons').innerHTML = visible.length ? visible.map(lesson => renderCourse(lesson, lesson === firstOpen)).join('') : '<p class="admin-placeholder">当前筛选下没有课程记录。</p>';
    $('detail-lesson-count').textContent = `${visible.length} 门`;
  }
  function renderDetail(data, previousFilter) {
    const student = data.student || {}, progress = progressValues(student), learning = data.learning || {}, latest = learning.latest_learning || {}, usage = student.agent_usage || {};
    state.detail = data;
    $('detail-title').textContent = `${student.username || '学生'} · 学习详情`;
    const runs = rows(data.recent_runs), lessons = rows(learning.lessons);
    const options = [
      ['all', '全部课程'], ['review', '有步骤提示或记录异常'], ['verified', '有学生核对记录'], ['written', '有学生自述'],
      ['plan', '有复验计划'], ['in_progress', '正式课程 · 进行中'], ['completed', '正式课程 · 已完成'],
      ['not_started', '正式课程 · 未开始'], ['unavailable', '正式课程 · 不可读'], ['preview', 'BERT 指导预览'],
    ];
    const recentCourses = latest.at ? lessons.filter(item => item.saved_time?.at === latest.at).map(item => item.title) : [];
    $('detail-content').innerHTML = `<div class="admin-detail-grid">
      <div class="student-summary"><small>正式课程已完成</small><strong class="detail-reading">${progress.completed}<span> / ${progress.total || '—'} 项</span></strong>
        <p>进行中 ${number(progress.in_progress)} · 未开始 ${number(progress.not_started)}${progress.unavailable ? ` · 异常 ${number(progress.unavailable)}` : ''}</p></div>
      <div class="student-summary"><small>最近课程记录</small><strong>${esc(recentCourses.join('、') || (latest.at ? dateText(latest.at) : '暂无课程记录'))}</strong>
        <p>${recentCourses.length ? `${esc(dateText(latest.at))}<br>` : ''}${esc(latest.label || '尚无课程保存时间')}</p></div>
      <div class="student-summary"><small>今日平台导师调用</small><strong class="detail-reading">${number(usage.requests_today)}<span> 次</span></strong>
        <p>近 ${number(usage.days) || 30} 天共 ${number(usage.requests)} 次，仅计课程服务调用。</p></div>
      <div class="student-summary"><small>账号状态</small><strong>${student.status === 'disabled' ? '已停用' : '正常'}</strong>
        <p>注册：${esc(dateText(student.created_at))}<br>最近登录：${esc(dateText(student.last_login_at))}</p></div>
    </div>
    <section class="teacher-course-section" aria-labelledby="detail-courses-title">
      <div class="teacher-course-heading"><div><h3 id="detail-courses-title">各课记录</h3>
        <small>展开课程可查阅已保存的读数与学生解释。</small></div>
        <label>筛选课程<select id="detail-lesson-filter">${options.map(([value, label]) => `<option value="${value}">${label}（${lessons.filter(lesson => matchesLesson(lesson, value)).length}）</option>`).join('')}</select></label>
        <span id="detail-lesson-count" role="status"></span></div>
      <div id="detail-lessons"></div>
    </section>
    <section class="detail-list teacher-training"><div class="admin-panel-heading"><h3>账号训练版本</h3>
      <small>共 ${number(data.training_run_count)} 条，最多展示 20 条</small></div>
      ${rows(data.unavailable_models).length ? `<p class="teacher-record-warning">${rows(data.unavailable_models).map(esc).join('、')} 训练记录暂不可读。</p>` : ''}
      ${runs.length ? runs.map(run => `<div class="run-line"><div><strong>${esc(run.model_name)}</strong><small>${esc(run.summary || '训练完成')}</small></div><span>${esc(dateText(run.created_at))}</span></div>`).join('') : '<p class="admin-placeholder">尚无账号训练版本。</p>'}
    </section>
    <p class="teacher-detail-note">${esc(learning.note || '课程详情尚不可读，请重新读取。')}</p>`;
    if (previousFilter) {
      $('detail-lesson-filter').value = previousFilter;
    } else if (['attention', 'followup'].includes($('student-filter').value) && lessons.some(hasLessonIssue)) {
      $('detail-lesson-filter').value = 'review';
    }
    $('detail-lesson-filter').addEventListener('change', renderLessons);
    renderLessons();
  }
  async function loadDetail(id, moveFocus = true) {
    const student = state.students?.find(item => String(item.id) === id);
    if (!student) return;
    const previousFilter = !moveFocus && state.selected === id && state.detail ? $('detail-lesson-filter').value : null;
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
      if (requestId === state.detailRequest && state.selected === id) renderDetail(data, previousFilter);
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
      state.students = students ? rows(students.students) : null;
      if (overview) renderOverview(overview);
      else clearOverview();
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
