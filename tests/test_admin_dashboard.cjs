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
  assert.match(dashboard.get('detail-lessons').innerHTML, /已提交数值核验/);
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

  const denied = page(async () => ({ok:false, status:403, json:async () => ({error:'forbidden'})}));
  await settle(); await settle();
  assert.match(denied.get('admin-alert').innerHTML, /没有教师看板权限/);
  assert.equal(denied.get('admin-refresh').disabled, false);
  assert.match(denied.get('admin-metrics').innerHTML, /概况暂不可读/);
  console.log('Teacher detail, formal counts, safe text, filtering, empty states, retry and role denial passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
