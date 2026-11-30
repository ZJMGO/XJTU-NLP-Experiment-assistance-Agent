(() => {
  const names=['运行前预测','运行右侧上下文对照','核对同一候选的概率','解释机制与边界','新句对照前预测','运行新句对照','核对迁移证据','实验报告与下一次计划','已完成'];
  const why=[
    '先猜测只改右侧上下文时，同一个候选在 [MASK] 处的概率会怎样；可以记录“不确定”。',
    '同一预训练模型运行两条等长文本，保留左侧、[MASK] 索引及观察设置。实际 WordPiece 切分由程序验证。',
    '固定 A 的首位候选 ID，分别读 A 与 B 的概率。B 的 top-1 可能换词，不能把两个不同候选的概率直接相减。',
    '分开写观察、可能的上下文机制与结论边界。注意力分配不是候选概率变化的因果证明。',
    '换一组右侧上下文，先预测新 A 的同一候选在新 B 中的变化。',
    '保持相同 checkpoint、层与头运行迁移对照；新 A 将重新决定本组固定候选。',
    '引用新 A 的候选 ID 和它在新 A、新 B 中的两个准确概率。',
    '把预测、两组概率与局限写成自己的实验记录，并设计下一个只有一个改动的验证。',
    '报告已保存。请检查数值是否都指向同一个候选，并说明还需什么独立证据。'];
  const hints=[
    ['先写你打算比较哪个候选。','固定一个候选才有可比较的 A/B 概率。','不知道趋势可以写“不确定”，但要说明准备查词表 ID 和概率。'],
    ['本次对照改变的是右侧上下文。','左侧文字、[MASK] 位置和 WordPiece 总数必须一致。','若运行提示缺少依赖，由管理员准备 BERT 环境；预测会保留。'],
    ['先看 A 的首位候选词和 ID。','在 B 的“同一候选概率”中找该 ID，即使它不在 B 的 top-k。','概率差是 B 减 A，使用 0–1 小数；[CLS]、[SEP] 也计入词元数。'],
    ['先写实际概率和变化方向。','再说明双向 Encoder 可以读取右侧上下文，但不能从某个头的注意力直接推出因果。','最后注明这只是固定预训练权重下的两句前向，不是微调准确率或泛化结论。'],
    ['迁移任务重新选新 A 的候选。','先预测同一候选在新 B 的变化，不沿用第一组的候选。','新句的词元切分和掩码位置也需要重新核对。'],
    ['保持 checkpoint、层 6 和头 0。','新 A 与新 B 只改变右侧上下文。','如果依赖缺失，运行失败不会推进进度或生成虚构结果。'],
    ['先读新 A 的候选 ID。','对照同一 ID 在新 B 的概率，别把两次 top-1 当成同词。','保留至少四位小数，数值来自本次真实运行。'],
    ['报告要引用两组同词概率。','下一次计划写唯一改动、固定条件、独立评价量。','小样例不能证明模型对所有文本都利用右侧上下文，也不能证明分类或微调效果。']];
  const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let state=null,busy=false;
  const field=(name,label,type='text')=>`<label class="field">${label}<input name="${name}" type="${type}" ${type==='number'?'step="any" min="0"':''} required></label>`;
  const area=(name,label,placeholder='')=>`<label class="field">${label}<textarea name="${name}" maxlength="700" placeholder="${esc(placeholder)}" required></textarea></label>`;
  const form=(title,body,button,action)=>`<form class="task" data-action="${action}"><h3>${title}</h3>${body}<button type="submit">${button}</button></form>`;
  const number=n=>Number(n).toFixed(6);
  const tokenRow=(tokens,index)=>`<div class="wordpiece">${tokens.map((token,i)=>`<span class="${i===index?'mask':''}">${esc(token)}</span>`).join('')}</div>`;
  function runView(run,title){if(!run)return '';const c=run.candidate;
    return `<section class="task"><h3>${title} · 真实预训练权重</h3><p><b>A：</b>${esc(run.text_a)}</p>${tokenRow(run.tokens_a,run.mask_index)}<p><b>B：</b>${esc(run.text_b)}</p>${tokenRow(run.tokens_b,run.mask_index)}<p class="research-note">checkpoint：${esc(run.checkpoint)} · 第 ${run.layer} 层 / 头 ${run.head} · [MASK] 索引 ${run.mask_index} · 两句均 ${run.token_count} 个 WordPiece 词元</p><div class="candidate"><strong>固定 A 的候选 ${esc(c.token)}（ID ${c.id}）</strong><div class="data"><div class="metric"><small>A 中概率</small><b>${number(c.probability_a)}</b></div><div class="metric"><small>B 中同词概率</small><b>${number(c.probability_b)}</b></div><div class="metric"><small>B 减 A</small><b>${number(c.delta_b_minus_a)}</b></div></div></div><p>本组 top-1：A 为 ${esc(run.top_a)}，B 为 ${esc(run.top_b)}。[MASK] 行分给右侧位置的注意力质量：A ${Number(run.right_attention_mass_a).toFixed(4)}，B ${Number(run.right_attention_mass_b).toFixed(4)}。</p><p class="note">注意力质量只描述第 ${run.layer} 层、头 ${run.head} 的分配；候选概率来自完整 MLM 预测头，不能直接把这一个头当作因果解释。</p></section>`;
  }
  function formFor(stage){switch(stage){
    case 0:return form('先预测，暂不看结果','<p>A：“我今天心情很[MASK]，想出去走走。”；B：“我今天心情很[MASK]，收到好消息。”只改右侧上下文。你预期固定 A 的候选在 B 中概率会怎样？</p>'+area('prediction','我的预测或待验证问题'),'保存预测','predict');
    case 1:return form('运行第一组对照','<p>程序先读取 A 的首位候选，再用同一 checkpoint 运行 B，并从完整词表中读取该候选的概率。依赖未就绪时会保留当前进度。</p>','运行 BERT 对照','run');
    case 2:return form('从同一候选取证','<p>注意 [CLS] 和 [SEP] 占位置。概率填写 0–1 小数，而非百分数。</p><div class="row">'+field('mask_index','[MASK] 的词元索引','number')+field('token_count','含特殊词元的总长度','number')+field('candidate_id','固定 A 的候选 ID','number')+field('probability_a','候选在 A 中的概率','number')+field('probability_b','同一候选在 B 中的概率','number')+'</div>','核对五项证据','evidence');
    case 3:return form('用证据解释',area('observation','观察：同一候选的 A/B 概率与变化方向')+area('mechanism','机制：为什么右侧词元可能影响 [MASK] 的表示？')+area('limit','边界：这组结果不能证明什么？'),'保存自己的解释','explain');
    case 4:return form('迁移前先预测','<p>新 A：“这道菜味道很[MASK]，我想再来一次。”；新 B：“这道菜味道很[MASK]，我想马上离开。”先预测新 A 的首位候选在新 B 中的概率变化。</p>'+area('prediction','我的迁移预测'),'保存迁移预测','transfer_predict');
    case 5:return form('运行第二组对照','<p>新一组句子仍固定左侧、掩码位置和 WordPiece 总长度；候选从新 A 重新选定。</p>','运行新句对照','transfer_run');
    case 6:return form('核对第二组证据','<div class="row">'+field('candidate_id','新 A 的首位候选 ID','number')+field('probability_a','新 A 中该词概率','number')+field('probability_b','新 B 中同词概率','number')+'</div>','核对迁移证据','transfer_evidence');
    case 7:return form('写实验记录和下一次计划',area('reflection','我的实验记录：预测、两组同词概率、解释与局限')+area('next_question','下一次研究问题')+area('next_change','下一次唯一改动')+area('next_controls','下一次固定条件')+area('next_measure','下一次观察或评价量'),'保存实验报告','finish');
    default:return `<section class="task"><h3>学生自己的实验记录</h3><p><b>原预测：</b>${esc(state.prediction)}</p><p><b>观察：</b>${esc(state.explanation?.observation)}</p><p><b>机制：</b>${esc(state.explanation?.mechanism)}</p><p><b>局限：</b>${esc(state.explanation?.limit)}</p><p><b>迁移预测：</b>${esc(state.transfer_prediction)}</p><p><b>总结：</b>${esc(state.reflection)}</p><p><b>下一次计划：</b>${esc(state.next_test?.question)}；唯一改动：${esc(state.next_test?.change)}；固定：${esc(state.next_test?.controls)}；观察：${esc(state.next_test?.measure)}</p><p class="note">流程完成只表示证据与文字已保存；开放式解释仍需人工或进一步实验证实。</p></section>`;
  }}
  function hintText(stage,count){return count?`线索 ${count}/3：${hints[stage][Math.min(count,3)-1]}`:''}
  function render(){if(!state)return;const s=state.stage;
    $('path').innerHTML=names.map((name,i)=>`<li ${i===s?'aria-current="step"':''} class="${i<s?'done':i===s?'active':''}">${i===8?'完成':String(i+1).padStart(2,'0')} · ${name}</li>`).join('');
    $('step-count').textContent=s===8?'实验报告':`第 ${s+1} / 8 步`;$('step-title').textContent=names[s];$('step-why').textContent=why[s];$('controls').innerHTML=formFor(s);window.NLPLearning.bindDrafts('bert',document.querySelector('.workspace'),s,$('controls').querySelector('form')?.dataset.action||'report');
    $('evidence').innerHTML=(s>=2?runView(state.main,'第一组证据'):'')+(s>=6?runView(state.transfer,'第二组证据'):'');
    $('hint').hidden=s===8;$('hint-text').textContent=hintText(s,state.hints?.[s]||0);$('status').textContent='';
  }
  async function request(path,data){return window.NLPLearning.requestJSON(path,data)}
  async function load(){state=await request('/api/lesson/bert');render();}
  function loadPage(){load().catch(error=>window.NLPLearning.loadError($('controls'),error,loadPage));}
  async function perform(payload, after){
    if(busy)return;busy=true;
    const workspace=document.querySelector('.workspace');
    window.NLPLearning.busy(workspace,true,$('status'));
    try{
      state=await request('/api/lesson/bert',payload);
      if(payload.action==='reset')window.NLPLearning.clearCourse('bert');
      if(after)after();else{render();window.NLPLearning.focusHeading(workspace);}
    }catch(error){window.NLPLearning.requestError($('status'),error,loadPage);}
    finally{busy=false;window.NLPLearning.busy(workspace,false);}
  }
  $('controls').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    const payload={action:event.target.dataset.action};
    new FormData(event.target).forEach((value,key)=>{payload[key]=value});
    for(const key of ['mask_index','token_count','candidate_id','probability_a','probability_b'])if(key in payload)payload[key]=Number(payload[key]);
    await perform(payload);
  });
  $('hint').addEventListener('click',()=>perform({action:'hint'},()=>{$('hint-text').textContent=hintText(state.stage,state.hints?.[state.stage]||0);$('status').textContent='线索已更新，文字草稿已保留。';}));
  $('reset').addEventListener('click',()=>{if(!busy&&confirm('重新开始将覆盖本节已保存的进度与报告，确定继续？'))perform({action:'reset'});});
  $('ask').addEventListener('click',async()=>{
    if(busy)return;
    const payload={question:$('question').value.trim()};
    const form=$('controls').querySelector('form');
    if(form)new FormData(form).forEach((value,key)=>{if(typeof value==='string'&&value.trim())payload[key]=value.trim()});
    if(!payload.question&&!Object.entries(payload).some(([key,value])=>key!=='question'&&value)){$('feedback').textContent='请先写下具体疑问或解释草稿。';return;}
    busy=true;window.NLPLearning.busy(document.querySelector('.workspace'),true);
    $('feedback').textContent='正在依据本次实验记录查找线索…';
    try{const answer=await request('/api/lesson/bert/coach',payload);$('feedback').textContent=answer.feedback+(answer.status?`\n${answer.status}`:'');}
    catch(error){$('feedback').textContent=error.message;}
    finally{busy=false;window.NLPLearning.busy(document.querySelector('.workspace'),false);}
  });
  loadPage();
})();
