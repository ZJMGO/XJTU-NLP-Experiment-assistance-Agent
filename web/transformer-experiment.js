(() => {
  const names=['运行前预测','运行同句对照','引用注意力与预测证据','补全核心 Mask 条件','解释现象与边界','换句前预测','运行第二句对照','核对迁移证据','实验记录与下一次计划','已完成'];
  const why=[
    '先把预期写下来，运行后才有机会发现自己对 mask 的误解。可以写“不确定”，但要说准备观察什么。',
    '本步骤用同一份模型权重、同一句中文，只切换 PAD 键列是否遮挡。查询位置和注意力头均固定为 0。',
    '把注意力变化和分类变化分开核对：前者有直接数值，后者要看预测类别与概率。概率差按“有 mask 减无 mask”计算，写 0–1 尺度的小数。',
    '把刚刚看到的遮挡操作映射到 PyTorch 张量形状；程序会用固定张量检查表达式。',
    '用实测数字解释现象，再指出这一次前向对照的结论边界。文字由学生自己判断和修改。',
    '在看第二句运行结果前，先预测 PAD 个数和结果变化方向。',
    '换一个长度不同的句子，保持原 checkpoint、查询位置、头和有无 mask 两种条件。',
    '重新核对第二句自己的 PAD 起点与权重，不要直接沿用第一句。',
    '最后增加一组无 PAD 的负对照：同一句、同权重、同查询头，再切换 mask。确认遮挡条件不存在时是否仍有差异，然后写报告。',
    '这节的操作与记录已保存。请复查自己的解释是否由数字支持，下一次方案能否独立检验。'];
  const hints=[
    ['先把“PAD 列权重”与“最终预测”分成两项猜测。','PAD 列是注意力矩阵中被读取的位置，类别来自后续整套计算。','如果不确定，也可以如实写下自己准备读哪一行、哪一列和哪个类别。'],
    ['本步骤只改一个开关：是否遮挡 PAD 键列。','请确认输入句、checkpoint、查询位置 0 和头 0 都固定。','运行后在“原句证据”中分别读输入、attention 和 prediction。'],
    ['先找第一个 PAD；索引从 0 开始。','PAD 列总权重是同一查询行上所有 PAD 键权重之和；类别要去预测区域单独看。','概率差取有 mask 的概率减无 mask 的概率，保留小数而非百分号。'],
    ['先对齐 scores 和 padding_mask 的四个轴。','scores 是 [批次, 头, 查询, 键]；padding_mask 是 [批次, 键]。','在 padding_mask 的头轴和查询轴插入维度，再写出“无效位置”的布尔判断。'],
    ['解释先引用实测，再说机制，最后写边界。','注意力权重为零直接对应遮挡；分类类别和概率要分别引用预测表。','一份权重、两条句子的前向对照无法证明训练效果或泛化，也不能单独证明某个注意力位置导致分类。'],
    ['这次换句的目的，是检验原先观察能否在另一长度重现。','第二句更短；先数有效字，预测首个 PAD 索引。','再预测 PAD 权重会怎样，并将“分类是否改变”保留为需要实测的问题。'],
    ['沿用第一句的 checkpoint，不需要重新训练。','如果训练导致权重变了，系统会阻止这一步。','运行后第二句的数值会单独显示，不能把原句读数抄进来。'],
    ['先检查第二句自己的 PAD 起点。','读同一查询行、头 0 的 PAD 列总权重，再看类别和概率。','概率差仍是有 mask 减无 mask；若类别没变，也要核对概率差。'],
    ['先区分“无 PAD 的负对照”和自然评论的迁移复验。','重复文本恰好填满 48 个位置，先核对 PAD 数量，再看有效键与概率表。','没有 PAD 键时遮挡条件不会命中；此处应核对最强有效键和各类最大概率差，并在结论中说明这只是计算边界。']];
  const hintText=(stage,count)=>count?`线索 ${count}/3：${hints[stage][Math.min(count,3)-1]}`:'';
  const $=id=>document.getElementById(id), safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let state=null,busy=false;
  const field=(key,label,placeholder='',type='text')=>`<label class="field">${label}<input name="${key}" type="${type}" ${type==='number'?`step="any" ${key.includes('probability')?'':'min="0"'}`:''} placeholder="${safe(placeholder)}" required></label>`;
  const area=(key,label,placeholder='')=>`<label class="field">${label}<textarea name="${key}" placeholder="${safe(placeholder)}" required></textarea></label>`;
  const bool=(key,label)=>`<label class="field">${label}<select name="${key}" required><option value="">请选择</option><option value="false">未改变</option><option value="true">改变</option></select></label>`;
  const form=(title,body,button,action)=>`<form data-action="${action}" class="task"><h3>${title}</h3>${body}<button type="submit">${button}</button></form>`;
  const fmt=n=>Number(n).toFixed(4);
  const probabilityRows=p=>Object.keys(p.masked.probabilities).map(label=>{
    const mask=p.masked.probabilities[label], noMask=p.unmasked.probabilities[label];
    return `<tr><th>${safe(label)}</th><td>${fmt(mask)}</td><td>${fmt(noMask)}</td><td>${fmt(mask-noMask)}</td></tr>`;
  }).join('');
  function runView(wrapper,title){
    if(!wrapper)return '';
    const r=wrapper.result,a=r.attention,p=r.prediction,i=r.input;
    return `<section class="task"><h3>${title} · 程序实测</h3><p>文本：${safe(i.text)} · 查询字：${safe(r.selection.query_token)}（索引 ${r.selection.query_index}）· 头 ${r.selection.head_index} · 权重版本 ${safe(wrapper.checkpoint_digest)}</p><div class="data">
      <div class="metric"><small>有效 / PAD</small><b>${i.valid_token_count} / ${i.pad_token_count}</b></div>
      <div class="metric"><small>首个 PAD 索引</small><b>${i.first_pad_index===null?'无':i.first_pad_index}</b></div>
      <div class="metric"><small>头 0 的最强有效键位置</small><b>${a.masked.top_valid_keys[0]?.index??'—'}</b></div>
      <div class="metric"><small>有 mask：PAD 列总权重</small><b>${fmt(a.masked.pad_attention_mass)}</b></div>
      <div class="metric"><small>无 mask：PAD 列总权重</small><b>${fmt(a.unmasked.pad_attention_mass)}</b></div>
      <div class="metric"><small>预测类别</small><b>${safe(p.masked.label)} → ${safe(p.unmasked.label)}</b></div>
      <div class="metric"><small>类别是否改变</small><b>${p.label_changed?'改变':'未改变'}</b></div></div>
      <div class="prob-table"><table><caption>本次输入的三类预测概率（0–1 小数）</caption><thead><tr><th>类别</th><th>有 mask</th><th>无 mask</th><th>有减无</th></tr></thead><tbody>${probabilityRows(p)}</tbody></table></div>
      <p class="note">注意力数值来自同一查询行、同一头的 PAD 键列；概率来自整个分类模型。两者都是真实运行结果，但不能仅凭这组对照断言某个注意力位置是分类变化的唯一原因。</p></section>`;
  }
  function explanationReview() {
    const evidence = state.main_evidence;
    const original = '<p><b>你运行前写的是</b>　' + safe(state.prediction) + '</p>';
    if (!evidence) return original + '<p>回看原句证据，分别比较 PAD 列和分类概率。</p>';
    const labels = state.main.result.prediction;
    const question = evidence.label_changed
      ? '这次分类发生了变化。如果换一句话，你需要看哪项输出才能判断类别是否也变了？'
      : '这次预测类别相同。如果有人说“两次模型输出完全相同”，你会查概率表里的哪一项？';
    return original + '<p><b>你已核对的原句证据</b>（有 mask → 无 mask）</p><ul>'
      + '<li>同一查询行的 PAD 列总权重　' + fmt(evidence.masked_mass) + ' → ' + fmt(evidence.unmasked_mass) + '</li>'
      + '<li>预测类别　' + safe(labels.masked.label) + ' → ' + safe(labels.unmasked.label) + '</li>'
      + '<li>' + safe(evidence.probability_class) + '类概率　'
      + fmt(labels.masked.probabilities[evidence.probability_class]) + ' → '
      + fmt(labels.unmasked.probabilities[evidence.probability_class]) + '</li></ul>'
      + '<p><b>对照原预测想一想</b>　' + question + '</p>';
  }
  function formFor(stage){switch(stage){
    case 0:return form('先写预测','<p>固定文本“这家店的服务很贴心，菜也很好吃。”。如果只关闭 padding mask，PAD 列的权重和分类结果会怎样？你打算观察哪个量？</p>'+area('prediction','我的预测与观察计划','可以写“不确定”，并写准备比较什么'),'保存预测','predict');
    case 1:return form('运行一次同句对照','<p>系统对同一 checkpoint 执行有 mask 与无 mask 两次前向。只改变 PAD 键列遮挡。</p>','运行并保存原句对照','run');
    case 2:return form('先自己读数，再核对','<p>看输入长度、PAD 起点与两种条件的 PAD 列总权重。类别变化需要独立核查；概率差填小数，例如 0.1234。</p><div class="row">'+field('valid_count','有效词元数','','number')+field('first_pad','首个 PAD 索引','','number')+field('pad_count','PAD 数量','','number')+field('masked_mass','有 mask：PAD 列总权重','保留至少三位小数','number')+field('unmasked_mass','无 mask：PAD 列总权重','保留至少三位小数','number')+bool('label_changed','预测类别是否改变？')+field('probability_delta',`${safe(state.main.result.prediction.masked.label)}类概率差：有减无`,'0–1 尺度，可为负数','number')+'</div>','核对七项证据','evidence');
    case 3:return form('补全真正起作用的条件','<p>已知 <code>scores</code> 形状是 [批次, 头, 查询位置, 键位置]；<code>padding_mask</code> 形状是 [批次, 键位置]，True 表示有效词元。填入 <code>scores.masked_fill(____, -1e9)</code> 的第一个参数。</p>'+field('expression','布尔遮挡条件','例如利用 None 扩展维度'),'用固定张量检查','code');
    case 4:return form('回看原预测，解释哪一步发生了变化',explanationReview()+area('attention','开关 mask 时，哪一列受到了什么操作？用读数解释。')+area('prediction','本次分类读数支持或修正了你的哪项预测？')+area('limit','如果要判断 mask 是否提高分类准确率，还需要哪些带标签的数据和对照？'),'保存自己的解释','explain');
    case 5:return form('换句前先预测','<p>下一句是“这家店很好”。保持同一模型权重和查询头。预测首个 PAD 在哪里、PAD 列权重与类别会怎样。</p>'+area('prediction','迁移预测与理由'),'保存预测','transfer_predict');
    case 6:return form('运行新句对照','<p>仍使用原权重；如果你中途训练过，系统会阻止跨权重比较。</p>','运行第二句','transfer_run');
    case 7:return form('核对迁移证据','<p>概率差填有 mask 减无 mask 的小数，可为负数。</p><div class="row">'+field('transfer_first_pad','新句首个 PAD 索引','','number')+field('transfer_unmasked_mass','新句无 mask：PAD 列总权重','','number')+bool('transfer_label_changed','新句预测类别是否改变？')+field('transfer_probability_delta',`${safe(state.transfer.result.prediction.masked.label)}类概率差：有减无`,'0–1 尺度，可为负数','number')+'</div>','核对第二句证据','transfer_evidence');
    case 8:
      if(!state.boundary_prediction)return form('先预测：输入恰好没有 PAD 时呢？','<p>第三条输入把已知的 16 字示例重复三遍，恰好填满 48 个词元。它是人为构造的负对照。预测只切换 mask 时，注意力与类别概率会怎样？</p>'+area('prediction','我的负对照预测与理由'),'保存负对照预测','boundary_predict');
      if(!state.boundary)return form('运行无 PAD 负对照','<p>继续使用前两次的同一份权重和头 0，运行有无 mask 两次前向。</p>','运行负对照','boundary_run');
      if(!state.boundary_evidence)return form('核对负对照证据','<p>矩阵仍可对有效键分配注意力；此处没有 PAD 键。读取有 mask 的最强有效键位置，并比较两次所有类别概率。</p><div class="row">'+field('boundary_valid_count','有效词元数','','number')+field('boundary_top_key','有 mask：最强有效键索引','','number')+field('boundary_max_delta','各类概率差的最大绝对值','0–1 小数','number')+bool('boundary_label_changed','类别是否改变？')+'</div>','核对负对照','boundary_evidence');
      return form('写结论并设计下一次实验','<p>请同时引用短句有 PAD 的对照和第三句无 PAD 的负对照。说明这能验证哪一步计算，仍不能证明什么。</p>'+area('reflection','我的实验记录：原句、换句、无 PAD 负对照的数值与结论边界')+area('next_question','下一次要检验的研究问题')+area('next_change','下一次只改变哪一个条件？')+area('next_controls','需要固定什么？')+area('next_measure','用什么数值或独立数据评价？'),'保存实验报告','finish');
    default:return `<section class="task report"><h3>学生自己的记录</h3><p><b>原句预测：</b>${safe(state.prediction)}</p><p><b>注意力变化解释：</b>${safe(state.explanation?.attention)}</p><p><b>分类变化解释：</b>${safe(state.explanation?.prediction)}</p><p><b>结论边界：</b>${safe(state.explanation?.limit)}</p><p><b>迁移预测：</b>${safe(state.transfer_prediction)}</p>${state.boundary_prediction?`<p><b>负对照预测：</b>${safe(state.boundary_prediction)}</p>`:''}<p><b>实验结论：</b>${safe(state.reflection)}</p><h3>下一次实验计划</h3><p><b>问题：</b>${safe(state.next_test?.question)}</p><p><b>唯一改动：</b>${safe(state.next_test?.change)}</p><p><b>固定条件：</b>${safe(state.next_test?.controls)}</p><p><b>评价量：</b>${safe(state.next_test?.measure)}</p><p class="note">${state.boundary?'上方三组':'上方两组'}数字由程序生成；本区文字由学生写下。${state.boundary?'':'这是旧版实验记录，重新开始本节可补做无 PAD 负对照。'}完成流程不代表解释已通过科学性评审。</p></section>`;
  }}
  function render(){if(!state)return;const s=state.stage;
    $('path').innerHTML=names.map((n,i)=>`<li ${i===s?'aria-current="step"':''} class="${i<s?'done':i===s?'active':''}">${i===9?'完成':String(i+1).padStart(2,'0')} · ${n}</li>`).join('');
    $('step-count').textContent=s===9?'实验报告':`第 ${s+1} / 9 步`;$('step-title').textContent=names[s];$('step-why').textContent=why[s];
    $('controls').innerHTML=formFor(s);window.NLPLearning.bindDrafts('transformer',document.querySelector('.workspace'),s,$('controls').querySelector('form')?.dataset.action||'report');
    $('evidence').innerHTML=(s>=2?runView(state.main,'原句证据'):'')+(s>=7?runView(state.transfer,'第二句证据'):'')+(s>=8?runView(state.boundary,'无 PAD 负对照'):'');
    $('hint').hidden=s===9;$('hint-text').textContent=hintText(s,state.hints?.[s]||0);
    $('status').textContent='';
  }
  async function request(path,data){return window.NLPLearning.requestJSON(path,data)}
  async function load(){state=await request('/api/lesson/transformer');render();}
  function loadPage(){load().catch(error=>window.NLPLearning.loadError($('controls'),error,loadPage));}
  async function perform(payload, after){
    if(busy)return;busy=true;
    const workspace=document.querySelector('.workspace');
    window.NLPLearning.busy(workspace,true,$('status'));
    try{
      state=await request('/api/lesson/transformer',payload);
      if(payload.action==='reset')window.NLPLearning.clearCourse('transformer');
      if(after)after();else{render();window.NLPLearning.focusHeading(workspace);}
    }catch(error){window.NLPLearning.requestError($('status'),error,loadPage);}
    finally{busy=false;window.NLPLearning.busy(workspace,false);}
  }
  $('controls').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    const payload={action:event.target.dataset.action};
    new FormData(event.target).forEach((value,key)=>{payload[key]=value});
    for(const key of ['valid_count','first_pad','pad_count','transfer_first_pad','boundary_valid_count','boundary_top_key'])if(key in payload)payload[key]=Number(payload[key]);
    for(const key of ['masked_mass','unmasked_mass','probability_delta','transfer_unmasked_mass','transfer_probability_delta','boundary_max_delta'])if(key in payload)payload[key]=Number(payload[key]);
    for(const key of ['label_changed','transfer_label_changed','boundary_label_changed'])if(key in payload)payload[key]=payload[key]==='true';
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
    try{const answer=await request('/api/lesson/transformer/coach',payload);$('feedback').textContent=answer.feedback+(answer.status?`\n${answer.status}`:'');}
    catch(error){$('feedback').textContent=error.message;}
    finally{busy=false;window.NLPLearning.busy(document.querySelector('.workspace'),false);}
  });
  loadPage();
})();
