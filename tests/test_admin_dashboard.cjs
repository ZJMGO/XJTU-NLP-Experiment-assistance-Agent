/* Check real render paths, safe student text, empty states and recoverable errors. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('web/admin.js', 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function page(fetcher) {
  const elements = new Map();
  let studentButtons = [];
  class Element {
    constructor(id) { this.id = id; this.value = id.includes('filter') ? 'all' : ''; this.dataset = {}; this.events = {}; this.hidden = false; }
    set innerHTML(value) {
      this.html = value;
      for (const [, id] of value.matchAll(/id="([^"]+)"/g)) elements.set(id, new Element(id));
      if (this.id === 'student-rows') studentButtons = [...value.matchAll(/data-student-id="([^"]+)"/g)].map(([, id]) => {
        const button = new Element('student-open'); button.dataset.studentId = id; return button;
      });
    }
    get innerHTML() { return this.html || ''; }
    addEventListener(name, handler) { this.events[name] = handler; }
    async trigger(name) { return this.events[name]?.(); }
    scrollIntoView() {}
    focus() { this.focused = true; }
  }
  const get = id => { if (!elements.has(id)) elements.set(id, new Element(id)); return elements.get(id); };
  const document = {getElementById:get, querySelectorAll:selector => selector === '.student-open' ? studentButtons : [], querySelector:() => null};
  const requests = [];
  const fetch = async endpoint => { requests.push(endpoint); return fetcher(endpoint); };
  vm.runInNewContext(source, {document, fetch, Intl, Date, Number, String, Array, Promise, Math, encodeURIComponent});
  return {get, requests, buttons:() => studentButtons};
}
const ok = data => ({ok:true, json:async () => data});
const student = {id:'student-one', username:'student', status:'active', activity_status:'attention',
  progress:{total:9, completed:1, in_progress:1, not_started:6, unavailable:1}};
const detail = {student, learning:{latest_learning:{at:null, label:'尚无课程保存时间'},
  lessons:[{id:'ngram', title:'N-gram', kind:'formal', stage:4, final_stage:8, stage_name:'解释', status:'in_progress', available:true,
    verified:[{label:'真实运行', value:'0 → 1'}], evidence_submitted:true,
    ngram_checks:{baseline_index:0, unseen_index:2, seen_index:1, probability:0.000233},
    student_text:[{label:'预测', text:'<img src=x onerror=alert(1)>'}], next_test:[],
    next_step:{title:'解释', instruction:'请引用自己的计数。'}, recent_errors:[], coach_history:[]},
    {id:'bpe', title:'BPE', kind:'formal', stage:0, final_stage:8, status:'unavailable', available:false, error:'原记录已保留。'},
    {id:'bert', title:'BERT', kind:'preview', stage:0, final_stage:8, status:'not_started', available:true}]},
  recent_runs:[], training_run_count:0};

(async () => {
  let failDetail = false;
  const dashboard = page(async endpoint => endpoint.includes('/students/student-one')
    ? failDetail ? {ok:false, status:503, json:async () => ({error:'暂不可读'})} : ok(detail)
    : endpoint.includes('/students?') ? ok({students:[student], total:1})
    : ok({students:1, role:'teacher', completed_experiments:1, in_progress_experiments:1}));
  await settle(); await settle();
  assert.match(dashboard.get('student-rows').innerHTML, /1 \/ 9 项已完成/);
  assert.match(dashboard.get('student-rows').innerHTML, /需要关注/);
  await dashboard.buttons()[0].trigger('click');
  assert.match(dashboard.get('detail-lessons').innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(dashboard.get('detail-lessons').innerHTML, /<img src=x/);
  assert.match(dashboard.get('detail-lessons').innerHTML, /第 4 步概率已核对/);
  assert.match(dashboard.get('detail-lessons').innerHTML, /学生填写的 Add-One 概率<\/dt><dd>0.000233/);
  assert.match(dashboard.get('detail-lessons').innerHTML, /程序读数<small>来自已保存的运行轨迹/);
  assert.match(dashboard.get('detail-content').innerHTML, /尚无账号训练版本/);
  dashboard.get('detail-lesson-filter').value = 'unavailable';
  await dashboard.get('detail-lesson-filter').trigger('change');
  assert.match(dashboard.get('detail-lessons').innerHTML, /data-lesson-id="bpe"/);
  assert.doesNotMatch(dashboard.get('detail-lessons').innerHTML, /data-lesson-id="ngram"/);
  dashboard.get('detail-lesson-filter').value = 'completed';
  await dashboard.get('detail-lesson-filter').trigger('change');
  assert.match(dashboard.get('detail-lessons').innerHTML, /当前筛选下没有课程记录/);
  failDetail = true;
  await dashboard.buttons()[0].trigger('click');
  assert.match(dashboard.get('detail-content').innerHTML, /重新读取该学生/);
  failDetail = false;
  await dashboard.get('detail-retry').trigger('click');
  assert.equal(dashboard.get('detail-title').focused, true);
  dashboard.get('student-search').value = 'nobody';
  await dashboard.get('student-search').trigger('input');
  assert.match(dashboard.get('student-rows').innerHTML, /没有符合筛选条件/);
  assert.equal(dashboard.get('student-detail').hidden, true);
  assert.equal(dashboard.get('detail-content').innerHTML, '');

  const active = {...student, id:'active', activity_status:'active'};
  const inactive = {...student, id:'inactive', activity_status:'inactive', progress:{total:9}};
  const lessonWithHint = {...detail.learning.lessons[0], stage:3, stage_name:'取证',
    ngram_checks:{baseline_index:0, needs_retry:true}, current_step_error:'请核对第 <2> 行。'};
  const nextLearning = {...detail.learning, lessons:[lessonWithHint, ...detail.learning.lessons.slice(1)]};
  const followup = page(async endpoint => endpoint.includes('/students?')
    ? ok({students:[active, student, inactive], total:3})
    : endpoint.endsWith('/student-one') ? ok({...detail, learning:nextLearning})
    : ok({students:3, attention:2, sampled_students:3, model_breakdown:[{model:'N-gram', count:1}]}));
  await settle();
  assert.match(followup.get('admin-models').innerHTML, /width:33\.33/);
  followup.get('student-search').value = 'prior filter';
  await followup.get('followup-list').trigger('click');
  assert.equal(followup.get('student-filter').value, 'followup');
  assert.equal(followup.get('student-search').value, '');
  assert.deepEqual(followup.buttons().map(button => button.dataset.studentId), ['student-one','inactive']);
  await followup.buttons()[0].trigger('click');
  const filter = followup.get('detail-lesson-filter');
  assert.equal(filter.value, 'review');
  assert.match(followup.get('detail-lessons').innerHTML, /请核对第 &lt;2&gt; 行/);
  assert.match(followup.get('detail-lessons').innerHTML, /基线零频位置已核对 · 第 4 步取证待更正/);
  assert.match(followup.get('detail-lessons').innerHTML, /第 3 步 · 基线零频位置<\/dt><dd>索引 0/);
  assert.doesNotMatch(followup.get('detail-lessons').innerHTML, /第 4 步概率已核对|学生填写的 Add-One 概率/);
  assert.doesNotMatch(followup.get('detail-lessons').innerHTML, /data-lesson-id="bert"/);
  for (const key of ['verified','written']) {
    filter.value = key;
    await filter.trigger('change');
    assert.match(followup.get('detail-lessons').innerHTML, /data-lesson-id="ngram"/);
    assert.doesNotMatch(followup.get('detail-lessons').innerHTML, /data-lesson-id="bpe"/);
  }
  filter.value = 'plan';
  await filter.trigger('change');
  assert.match(followup.get('detail-lessons').innerHTML, /当前筛选下没有课程记录/);
  await followup.get('admin-refresh').trigger('click');
  assert.equal(followup.get('detail-lesson-filter').value, 'plan');

  const other = {...student, id:'student-two', username:'同学乙'};
  let roster = [student, other];
  let resolvePending;
  let denyRoster = false;
  const selection = page(async endpoint => {
    if (endpoint.includes('/students?')) {
      return denyRoster ? {ok:false, status:403, json:async () => ({})} : ok({students:roster, total:roster.length});
    }
    if (endpoint.endsWith('/student-two')) return new Promise(resolve => { resolvePending = resolve; });
    if (endpoint.endsWith('/student-one')) return ok(detail);
    return ok({role:'teacher'});
  });
  await settle();
  await selection.buttons()[0].trigger('click');
  const pending = selection.buttons()[1].trigger('click');
  assert.equal(selection.get('detail-title').textContent, '同学乙 · 学习详情');
  assert.equal(selection.get('detail-title').focused, true);
  resolvePending({ok:false, status:503, json:async () => ({})});
  await pending;
  assert.match(selection.get('detail-content').innerHTML, /重新读取该学生/);
  await selection.get('detail-close').trigger('click');
  assert.equal(selection.buttons()[1].focused, true);

  const late = selection.buttons()[1].trigger('click');
  roster = [student];
  await selection.get('admin-refresh').trigger('click');
  resolvePending(ok({...detail, student:other}));
  await late;
  assert.equal(selection.get('student-detail').hidden, true);
  assert.equal(selection.get('detail-content').innerHTML, '');

  await selection.buttons()[0].trigger('click');
  denyRoster = true;
  await selection.get('admin-refresh').trigger('click');
  assert.equal(selection.get('student-detail').hidden, true);
  assert.equal(selection.get('detail-content').innerHTML, '');
  assert.match(selection.get('admin-alert').innerHTML, /没有教师看板权限/);

  const forbidden = status => ({ok:false, status, json:async () => ({})});
  for (const status of [401, 403]) {
    let rosterResponse = Promise.resolve(ok({students:[student, other]}));
    let finishOldDetail;
    let denyDetail = false;
    const guarded = page(async endpoint => {
      if (endpoint.includes('/students?')) return rosterResponse;
      if (endpoint.endsWith('/student-two')) return new Promise(resolve => { finishOldDetail = resolve; });
      if (endpoint.endsWith('/student-one')) return denyDetail ? forbidden(status) : ok(detail);
      return ok({role:'teacher', recent_activity:[{username:'活动中的学生'}], model_breakdown:[{model:'已用模型', count:1}]});
    });
    await settle();
    const staleDetail = guarded.buttons()[1].trigger('click');
    await guarded.buttons()[0].trigger('click');
    finishOldDetail(forbidden(status));
    await staleDetail;
    assert.equal(guarded.get('detail-title').textContent, 'student · 学习详情');
    assert.equal(guarded.buttons().length, 2);
    assert.match(guarded.get('admin-activity').innerHTML, /活动中的学生/);
    let finishRefresh;
    rosterResponse = new Promise(resolve => { finishRefresh = resolve; });
    const oldRefresh = guarded.get('admin-refresh').trigger('click');
    denyDetail = true;
    await guarded.buttons()[0].trigger('click');
    assert.equal(guarded.get('student-detail').hidden, true);
    assert.equal(guarded.get('detail-content').innerHTML, '');
    assert.equal(guarded.buttons().length, 0);
    assert.doesNotMatch(guarded.get('admin-activity').innerHTML, /活动中的学生/);
    assert.doesNotMatch(guarded.get('admin-models').innerHTML, /已用模型/);
    assert.doesNotMatch(guarded.get('admin-metrics').innerHTML, /正式课程已完成/);
    finishRefresh(ok({students:[student, other]}));
    await oldRefresh;
    assert.equal(guarded.buttons().length, 0);
    assert.match(guarded.get('admin-alert').innerHTML, status === 401 ? /会话已失效/ : /没有教师看板权限/);

    rosterResponse = Promise.resolve(ok({students:[student]}));
    await guarded.get('admin-refresh').trigger('click');
    assert.equal(guarded.buttons().length, 1);
    assert.equal(guarded.get('admin-alert').hidden, true);
  }
  const denied = page(async () => ({ok:false, status:403, json:async () => ({error:'forbidden'})}));
  await settle(); await settle();
  assert.match(denied.get('admin-alert').innerHTML, /没有教师看板权限/);
  assert.equal(denied.get('admin-refresh').disabled, false);
  assert.match(denied.get('admin-metrics').innerHTML, /概况暂不可读/);
  console.log('Teacher detail, formal counts, safe text, filtering, empty states, retry and role denial passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
