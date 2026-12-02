(() => {
  const $ = id => document.getElementById(id);
  const demoText = '外观好看但电池不耐用';
  const params = new URLSearchParams(location.search);
  let currentText = params.get('text') || document.body.dataset.defaultText || (document.body.classList.contains('graph-standalone') ? demoText : '');
  let requestSerial = 0;
  let autoplay = params.get('play') === '1';
  const steps = [
    ['输入', '模型先把中文按字切分，并查词表得到整数 ID。补齐位会占据固定序列长度。'],
    ['Embedding', '每个字的词向量加上位置向量，得到进入 Transformer 的表示。'],
    ['Q / K / V', '每个位置的表示分别投影为查询 Q、键 K 和携带内容的 V。'],
    ['打分与 Mask', 'Q 与 K 计算缩放分数；padding mask 将补齐列置为极小值。'],
    ['注意力汇总', '每个查询位置用 softmax 权重加权读取所有 V，形成新的上下文向量。'],
    ['Encoder', '注意力输出经过残差、归一化、FFN 和第二次残差归一化。'],
    ['池化与分类', '只池化有效位置，线性层和 softmax 给出三类情感概率。']
  ];
  const app = {trace:null,step:0,tag:0,query:0,head:0,masked:true,timer:null,snapshot:false,mode:params.get('mode')==='focus'?'focus':'all',speed:1,layout:[],centeredStep:-1};
  const palette = ['#e17761','#25a6aa','#8268d8','#d79a2f','#618cda','#cc74a7','#4baf75','#af75d1','#d57949','#3a9aa2','#a48637','#7092cb','#b46a91','#68a66d','#ab7a51','#5d81a7'];
  const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = value => Number(value).toFixed(4);
  const count = () => app.trace.valid.filter(Boolean).length;
  const branch = () => app.masked ? app.trace.masked : app.trace.unmasked;
  const token = index => `${app.trace.tokens[index]} · ${index}`;
  const vec = (items, size=8) => `[${items.slice(0,size).map(fmt).join(', ')}${items.length>size?', …':''}]`;
  const rowSpacing = () => Math.max(30,400/Math.max(1,count()-1));
  const rowY = index => count()===1?335:142+index*rowSpacing();
  const lastY = () => rowY(count()-1);
  const centerY = () => count()===1?335:(142+lastY())/2;
  const plotHeight = () => Math.max(660,lastY()+116);
  const classY = index => centerY()+(index-1)*92;
  const mixedY = index => rowY(app.layout[index] ?? index);
  const color = index => count()<=16?palette[index]:`hsl(${Math.round(index*137.508)%360} 58% 48%)`;
  const norm = values => Math.sqrt(values.reduce((sum,value)=>sum+value*value,0));
  const shape = values => values.join('×');
  function shuffleLayout(n){const positions=Array.from({length:n},(_,i)=>i);for(let i=n-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[positions[i],positions[j]]=[positions[j],positions[i]]}app.layout=positions}

  function stop(){if(app.timer){clearInterval(app.timer);app.timer=null}}
  function startTimer(){app.timer=setInterval(()=>{if(app.step<steps.length-1)app.step++;else stop();render()},2400/app.speed)}
  function play(){if(!app.trace)return;if(app.timer){stop();render();return}if(app.step===steps.length-1)app.step=0;startTimer();render()}
  function error(message){$('error').hidden=false;$('error').textContent=message;stop()}
  function setTrace(trace,fromSnapshot=false){
    if(!trace || !Array.isArray(trace.tokens) || !trace.masked?.attention?.weights) return error('模型没有返回可用的计算轨迹。');
    const keepLayout=app.trace?.text===trace.text&&app.layout.length===trace.valid.filter(Boolean).length;
    if(keepLayout&&fromSnapshot){app.trace=trace;app.snapshot=true;render();return}
    app.trace=trace;app.snapshot=fromSnapshot;app.step=autoplay?0:Math.max(0,Math.min(steps.length-1,Number(params.get('step'))||0));app.head=0;app.masked=true;app.centeredStep=-1;
    $('graph-input').value=trace.text;
    const n=count();app.tag=Math.max(0,trace.tokens.slice(0,n).indexOf('不'));app.query=app.tag;
    if(!keepLayout)shuffleLayout(n);
    $('error').hidden=true;
    render();if(autoplay && !app.timer)play();
  }

  function paths(){
    const t=app.trace,n=count(),a=branch().attention,w=a.weights[app.head];
    const focus=app.step;
    const visibleSources=n>16&&app.mode==='all'?w.map(row=>new Set(Array.from({length:n},(_,i)=>i).sort((x,y)=>row[y]-row[x]).slice(0,4))):null;
    let lines='';
    for(let i=0;i<n;i++){
      const visible=app.mode==='all'||i===app.tag||i===app.query;
      const ribbonOpacity=focus===1&&visible?.17:.035;
      lines+=`<path class="edge" d="M92 ${rowY(i)} C158 ${rowY(i)},216 ${rowY(i)},280 ${rowY(i)}" stroke="#8999b7" stroke-width="11" opacity="${ribbonOpacity}"/>`;
      lines+=`<path class="edge ${focus===1&&visible?'running':''}" d="M92 ${rowY(i)} C158 ${rowY(i)},216 ${rowY(i)},280 ${rowY(i)}" stroke="#485064" stroke-width="${visible?2.1:1}" opacity="${focus===1?(visible?.68:.11):.12}"/>`;
      [475,505,535].forEach((x,k)=>{const hue=['#28a6ad','#e7a34b','#e7a34b'][k],strength=norm(a[['q','k','v'][k]][app.head][i]),roleVisible=app.mode==='all'||i===(k===0?app.query:app.tag);lines+=`<path class="edge" d="M304 ${rowY(i)} C367 ${rowY(i)+(k-1)*11},414 ${rowY(i)+(k-1)*11},${x} ${rowY(i)}" stroke="${hue}" stroke-width="${Math.max(5,Math.min(13,3+strength/2)).toFixed(1)}" opacity="${focus===2&&roleVisible?.19:.025}"/>`;lines+=`<path class="edge ${focus===2&&roleVisible?'running':''}" d="M304 ${rowY(i)} L${x} ${rowY(i)}" stroke="${hue}" stroke-width="${roleVisible?2:1}" opacity="${focus===2?(roleVisible?.68:.11):.12}"/>`});
    }
    for(let source=0;source<n;source++)for(let query=0;query<n;query++){
      if(visibleSources&&!visibleSources[query].has(source))continue;
      const value=w[query][source],active=focus===3||focus===4;
      const selected=source===app.tag&&query===app.query;
      const bright=app.mode==='all'||selected;
      const edgeColor=app.mode==='all'?color(query):selected?'#e7a34b':'#70a6c2';
      const opacity=active?(app.mode==='focus'?(selected?.88:.025):Math.max(.12,Math.min(.72,value*2.1))):.025;
      lines+=`<path class="edge attn ${active&&bright?'running':''}" d="M540 ${rowY(source)} C620 ${rowY(source)},670 ${mixedY(query)},740 ${mixedY(query)}" style="stroke:${edgeColor}" stroke-width="${(app.mode==='focus'&&selected?Math.max(3.5,0.65+value*7):0.65+value*(bright?7:2)).toFixed(2)}" opacity="${opacity.toFixed(3)}"><title>查询「${esc(t.tokens[query])}」读取「${esc(t.tokens[source])}」：权重 ${fmt(value)}</title></path>`;
    }
    for(let i=0;i<n;i++){
      const visible=app.mode==='all'||i===app.query;
      lines+=`<path class="edge ${focus===5&&visible?'running':''}" d="M765 ${mixedY(i)} L960 ${mixedY(i)}" stroke="${color(i)}" stroke-width="${visible?2.4:1}" opacity="${focus>=5?(visible?.76:.1):.12}"/>`;
      lines+=`<path class="edge ${focus===6&&visible?'running':''}" d="M986 ${mixedY(i)} C1070 ${mixedY(i)},1090 ${centerY()},1150 ${centerY()}" stroke="${color(i)}" stroke-width="${visible?2:1}" opacity="${focus===6?(visible?.53:.08):.1}"/>`;
    }
    for(let k=0;k<3;k++)lines+=`<path class="edge ${focus===6?'running':''}" d="M1175 ${centerY()} C1250 ${centerY()},1270 ${classY(k)},1340 ${classY(k)}" stroke="${['#5fb883','#7792cc','#d78291'][k]}" stroke-width="${Math.max(1,branch().probabilities[k]*9).toFixed(2)}" opacity="${focus===6?.78:.1}"/>`;
    return lines;
  }

  function lanes(){
    const lanes=[
      [18,166,'输入字','token / ID',0], [220,174,'Embedding','词向量 + 位置',1],
      [420,188,'Q / K / V','三路线性投影',2], [645,208,'Self-attention','分数 → 权重 → V',3],
      [892,178,'Encoder','残差 · Norm · FFN',5], [1092,168,'句向量','有效位置池化',6],
      [1295,218,'分类','线性层 + softmax',6]
    ];
    const p=app.trace.parameters||{};
    const stat=(key,label)=>p[key]?`${label} ${shape(p[key].shape)} · |W| ${fmt(p[key].mean_abs)}`:'参数摘要待更新';
    const notes=[
      [`${count()} token · ${app.trace.model.max_length-count()} PAD`,'字/ID 非训练参数'],
      [stat('token_embedding','E'),stat('position_embedding','P')],
      [stat('qkv','Wqkv'),`每头 ${app.trace.model.dimension/app.trace.model.heads} 维`],
      [stat('attention_out','Wo'),'线宽 = 本次注意力权重'],
      [stat('ffn_in','W1'),stat('ffn_out','W2')],
      ['有效位置求平均','无可训练权重'],
      [stat('classifier','W'),`bias ${app.trace.classifier_bias?.map(fmt).join('/')||'待更新'}`]
    ];
    return lanes.map(([x,width,title,subtitle,step],index)=>`<g class="lane"><rect class="lane-back ${app.step===step||(step===3&&app.step===4)?'active':''}" x="${x}" y="84" width="${width}" height="${plotHeight()-154}" rx="21"/><text class="lane-title" x="${x+15}" y="47">${title}</text><text class="lane-subtitle" x="${x+15}" y="66">${subtitle}</text>${app.mode==='focus'?`<text class="param-note" x="${x+10}" y="104">${esc(notes[index][0])}</text><text class="param-note" x="${x+10}" y="119">${esc(notes[index][1])}</text>`:''}</g>`).join('');
  }

  function nodes(){
    const t=app.trace,n=count(),data=branch(),best=data.probabilities.indexOf(Math.max(...data.probabilities));
    let out='';
    for(let i=0;i<n;i++){
      const label=esc(t.tokens[i]);
      const source=app.mode==='focus'&&i===app.tag,query=app.mode==='focus'&&i===app.query;
      const faded=app.mode==='focus'&&!source&&!query;
      out+=`<g class="network-node input-node ${faded?'dim':''} ${source?'tagged':''} ${query?'query':''}" data-tag="${i}" tabindex="0" role="button" aria-label="追踪${label}，位置${i}"><circle cx="80" cy="${rowY(i)}" r="13"/><text x="80" y="${rowY(i)+5}" text-anchor="middle">${label}</text><title>${label}，ID ${t.ids[i]}，位置 ${i}${query?'；查询位置':''}${source?'；被读取位置':''}</title></g>`;
      out+=`<g class="network-node embedding-node ${faded?'dim':''} ${source?'tagged':''} ${query?'query':''}" data-tag="${i}"><circle cx="292" cy="${rowY(i)}" r="10"/><title>Embedding 位置 ${i}，向量范数 ${fmt(norm(data.embedding[i]))}</title></g>`;
      for(let p=0;p<3;p++){const selected=app.mode==='all'||i===(p===0?app.query:app.tag),fill=app.step>=2?(app.mode==='focus'&&selected?(p===0?'#28a6ad':'#e7a34b'):['#8a6bd3','#28a6ad','#dba352'][p]):'#aeb5c1';out+=`<circle class="small-node ${app.mode==='focus'&&!selected?'dim':''}" cx="${475+p*30}" cy="${rowY(i)}" r="6" style="fill:${fill}"><title>${['Q','K','V'][p]}，位置 ${i}，范数 ${fmt(norm(data.attention[['q','k','v'][p]][app.head][i]))}</title></circle>`}
      out+=`<g class="network-node mixed-node ${app.step>=4?'colored':''} ${app.mode==='focus'&&i!==app.query?'dim':''} ${app.mode==='focus'&&i===app.query?'query':''}" style="--token-color:${color(i)}" data-query="${i}" tabindex="0" role="button" aria-label="查看${label}作为查询的输出"><circle cx="752" cy="${mixedY(i)}" r="12"/><text x="752" y="${mixedY(i)+5}" text-anchor="middle">${label}</text><title>位置 ${i}；随机打散仅为布局。注意力汇总向量范数 ${fmt(norm(data.attention.context[app.head][i]))}</title></g>`;
      out+=`<g class="network-node mixed-node ${app.step>=5?'colored':''} ${app.mode==='focus'&&i!==app.query?'dim':''}" style="--token-color:${color(i)}" data-query="${i}"><circle cx="973" cy="${mixedY(i)}" r="10"/><title>Encoder 位置 ${i}，输出范数 ${fmt(norm(data.encoder_output[i]))}</title></g>`;
    }
    const pad=t.model.max_length-n;
    if(pad)out+=`<g opacity=".72"><rect x="28" y="${plotHeight()-95}" width="120" height="27" rx="12" fill="#e9edf3"/><text x="88" y="${plotHeight()-77}" text-anchor="middle" class="node-count">&lt;PAD&gt; × ${pad}</text></g>`;
    out+=`<circle class="pool-node" cx="1163" cy="${centerY()}" r="17"/><text x="1163" y="${centerY()+5}" text-anchor="middle" font-size="12" fill="#438765">Σ/n</text>`;
    t.labels.forEach((label,k)=>{const cy=classY(k);out+=`<g><circle class="class-node ${app.step===6&&k===best?'best':''}" cx="1355" cy="${cy}" r="18"/><text class="class-label" x="1390" y="${cy-2}">${esc(label)}</text><text class="class-percent" x="1390" y="${cy+19}">${app.step===6?(data.probabilities[k]*100).toFixed(1)+'%':'待展示'}</text></g>`});
    return out;
  }

  function movingDot(){
    if(app.step===0)return '';
    if(app.mode==='focus'&&app.step===2)return [app.query,app.tag,app.tag].map((i,k)=>`<circle class="motion-dot" r="5" style="fill:${k===0?'#28a6ad':'#e7a34b'}"><animateMotion path="M292 ${rowY(i)} L${475+k*30} ${rowY(i)}" dur="${(1.9/app.speed).toFixed(2)}s" repeatCount="indefinite"/></circle>`).join('');
    const indices=app.mode==='all'?Array.from({length:count()},(_,i)=>i):app.step===1?[...new Set([app.query,app.tag])]:[app.query];
    const weights=branch().attention.weights[app.head];
    return indices.map((i,number)=>{
      let path='',dotColor=app.step===1&&app.mode==='focus'?(i===app.tag?'#e7a34b':'#28a6ad'):app.step>=3?color(i):'#313849';
      if(app.step===1)path=`M80 ${rowY(i)} C158 ${rowY(i)},216 ${rowY(i)},292 ${rowY(i)}`;
      if(app.step===2){path=`M292 ${rowY(i)} L535 ${rowY(i)}`;dotColor='#8a6bd3'}
      if(app.step===3||app.step===4){
        const source=app.mode==='focus'?app.tag:weights[i].slice(0,count()).indexOf(Math.max(...weights[i].slice(0,count())));
        path=`M540 ${rowY(source)} C620 ${rowY(source)},670 ${mixedY(i)},752 ${mixedY(i)}`;
      }
      if(app.step===5)path=`M752 ${mixedY(i)} L973 ${mixedY(i)}`;
      if(app.step===6)path=`M973 ${mixedY(i)} C1070 ${mixedY(i)},1090 ${centerY()},1163 ${centerY()}`;
      return `<circle class="motion-dot" r="${app.mode==='all'?3.5:5}" style="fill:${dotColor}"><animateMotion path="${path}" dur="${(1.9/app.speed).toFixed(2)}s" begin="${(number*.07/app.speed).toFixed(2)}s" repeatCount="indefinite"/></circle>`;
    }).join('');
  }

  function focusValues(){
    if(app.mode!=='focus')return '';
    const t=app.trace,rec=branch(),a=rec.attention,h=app.head,i=app.query,j=app.tag;
    const values=[
      [30,`ID ${t.ids[j]} · 位 ${j}`],
      [231,`‖X‖ ${fmt(norm(rec.embedding[j]))}`],
      [426,`‖Q‖ ${fmt(norm(a.q[h][i]))}`],
      [649,`w[${i},${j}] ${fmt(a.weights[h][i][j])}`],
      [897,`‖H‖ ${fmt(norm(rec.encoder_output[i]))}`],
      [1097,`‖句向量‖ ${fmt(norm(rec.pooled))}`],
      [1302,`最大概率 ${(Math.max(...rec.probabilities)*100).toFixed(1)}%`]
    ];
    return values.map(([x,label])=>`<g class="focus-value"><text x="${x}" y="${plotHeight()-33}">${esc(label)}</text></g>`).join('');
  }

  function inspector(){
    const t=app.trace,n=count(),rec=branch(),a=rec.attention,i=app.query,j=app.tag,h=app.head;
    if(app.mode==='all'){
      $('inspector').innerHTML=`<h3>${steps[app.step][0]} · 全体词元</h3><p>${steps[app.step][1]}</p><div class="fact-row"><div class="fact"><small>同时推进</small><strong>${n} 个位置</strong></div><div class="fact"><small>注意力头</small><strong>${h+1} / ${t.model.heads}</strong></div><div class="fact"><small>模型参数总数</small><strong>${t.model.total_parameters?.toLocaleString()||'—'}</strong></div></div><p>各色圆点代表注意力混合后的不同输出位置；彩色连线宽度来自本次运行的权重。切到「单个词元」可查看每个模块旁的权重摘要和选中位置的运算数值。</p>`;
      return;
    }
    const score=a.raw_scores[h][i][j],weight=a.weights[h][i][j],weighted=a.v[h][j].map(v=>v*weight);
    const names=[esc(token(j)),esc(token(i))];
    const facts=(items)=>`<div class="fact-row">${items.map(([label,value])=>`<div class="fact"><small>${label}</small><strong>${value}</strong></div>`).join('')}</div>`;
    let main='';
    if(app.step===0)main=`<h3>标记字「${names[0]}」</h3><p>当前模型按汉字切分。词表 ID 是查找 Embedding 的行号，不是情感分数。</p>${facts([['词表 ID',t.ids[j]],['有效 token',n],['补齐位置',t.model.max_length-n]])}<pre>原文 → token → ID → 固定长度 ${t.model.max_length}</pre>`;
    if(app.step===1)main=`<h3>从 ID 到向量</h3><p>位置 ${j} 的词向量与位置向量逐维相加。</p><pre>X[${j}] = E[${t.ids[j]}] + P[${j}]</pre><div class="vector">E = ${vec(rec.token_embedding[j])}<br>P = ${vec(rec.position_embedding[j])}<br>X = ${vec(rec.embedding[j])}</div>`;
    if(app.step===2)main=`<h3>同一位置分成 Q、K、V</h3><p>Q 用来查询，K 用来匹配，V 携带被汇总的数值。下方展示头 ${h+1} 的前 8 维。</p><pre>Q = XWq，K = XWk，V = XWv</pre><div class="vector">Q[${i}] = ${vec(a.q[h][i])}<br>K[${j}] = ${vec(a.k[h][j])}<br>V[${j}] = ${vec(a.v[h][j])}</div>`;
    if(app.step===3)main=`<h3>「${names[1]}」读取「${names[0]}」</h3><p>两向量点积并按头维度缩放。当前源是有效字；切换有无 mask 可观察整行 softmax 分母如何变化。</p><pre>score[${i},${j}] = Q[${i}] · K[${j}] / √${a.q[h][i].length}</pre>${facts([['原始分数',fmt(score)],['该格权重',fmt(weight)],['使用 mask',app.masked?'是':'否']])}`;
    if(app.step===4)main=`<h3>标记字如何进入输出</h3><p>金色连线代表源位置 ${j} 被各个查询位置读取的权重。当前查询「${names[1]}」读取它的权重为 ${fmt(weight)}。</p><pre>context[${i}] = Σⱼ weight[${i},j] × V[j]</pre><div class="vector">weight × V[${j}] = ${vec(weighted)}<br>该头汇总向量 = ${vec(a.context[h][i])}</div><p>这是信息路由与本次向量运算，不能单独解释最终分类的因果原因。</p>`;
    if(app.step===5)main=`<h3>位置 ${i} 的表示继续变化</h3><p>多个头拼接并投影后，进入残差、LayerNorm 和 FFN。</p><pre>H₁ = Norm(X + Attention(X))<br>H₂ = Norm(H₁ + FFN(H₁))</pre><div class="vector">注意力后 = ${vec(rec.after_attention[i])}<br>FFN 输出 = ${vec(rec.ffn_output[i])}<br>Encoder 输出 = ${vec(rec.encoder_output[i])}</div><p>此处的颜色标示同一位置；信息已经混合，不再代表一个原始字的独立份额。</p>`;
    if(app.step===6){const best=rec.probabilities.indexOf(Math.max(...rec.probabilities));main=`<h3>整句被判为「${esc(t.labels[best])}」</h3><p>只对 ${n} 个有效位置取平均，得到句向量；线性分类层输出 logits，再经 softmax 转为概率。</p><pre>句向量 = mean(有效位置的 Encoder 输出)<br>概率 = softmax(Linear(句向量))</pre><div class="vector">句向量 = ${vec(rec.pooled)}<br>logits = [${rec.logits.map(fmt).join(', ')}]</div>${t.labels.map((name,k)=>`<div class="prob"><span>${esc(name)}</span><div class="prob-track"><i style="width:${rec.probabilities[k]*100}%"></i></div><b>${(rec.probabilities[k]*100).toFixed(1)}%</b></div>`).join('')}`}
    const keysByStep=[[],['token_embedding','position_embedding'],['qkv'],['qkv'],['attention_out'],['norm1','ffn_in','ffn_out','norm2'],['classifier']];
    const p=t.parameters||{};
    const learned=keysByStep[app.step].filter(key=>p[key]).map(key=>`<div class="weight-row"><b>${key}</b> ${shape(p[key].shape)} · ${p[key].count} 参数 · |W|均值 ${fmt(p[key].mean_abs)}<br><span>权重样本 [${p[key].sample.map(fmt).join(', ')}]</span></div>`).join('');
    $('inspector').innerHTML=main+(learned?`<div class="learned-weights"><h4>训练后固定的层权重</h4>${learned}<p>这些权重属于当前训练检查点。上方 Q/K/V、注意力与输出向量是这句话运行时计算出的值。</p></div>`:'');
  }

  function weightButton(i, j, value, compact) {
    const selected = app.mode === 'focus' && i === app.query && j === app.tag;
    const label = `查询 ${i}「${esc(app.trace.tokens[i])}」读取 ${j}「${esc(app.trace.tokens[j])}」，权重 ${fmt(value)}`;
    const attr = compact ? 'data-mini' : 'data-cell';
    const start = app.mode === 'focus' && app.tag < count() ? selected : i === 0 && j === 0;
    const tab = compact || start ? 0 : -1;
    return `<button type="button" class="weight-cell ${compact ? 'mini-cell' : 'matrix-cell'} ${selected ? 'selected' : ''}" ${attr}="${i},${j}" tabindex="${tab}" aria-pressed="${selected}" aria-label="${label}" title="${label}" style="--weight:${Math.max(0, Math.min(1, value)) * 100}%">${value.toFixed(2)}</button>`;
  }

  function matrix(){
    const t=app.trace,n=count(),weights=branch().attention.weights[app.head],indices=Array.from({length:n},(_,i)=>i);
    const previous = $('matrix').querySelector('.matrix-wrap');
    const scroll = [previous?.scrollLeft || 0, previous?.scrollTop || 0];
    const headings = indices.map(i => `<th scope="col">${esc(t.tokens[i])}</th>`).join('');
    const rows = indices.map(i => {
      const cells = indices.map(j => `<td>${weightButton(i, j, weights[i][j], false)}</td>`).join('');
      return `<tr><th scope="row">${esc(t.tokens[i])}</th>${cells}</tr>`;
    }).join('');
    $('matrix').innerHTML = `<p>行是查询位置，列是被读取的位置。色阶固定为 0 到 1。方向键移动，回车选中。</p><div class="matrix-wrap"><table class="matrix"><thead><tr><th>Q ↓ / K →</th>${headings}</tr></thead><tbody>${rows}</tbody></table></div><p class="matrix-note">共 ${n} 个有效字。${app.masked?'补齐列已遮挡，权重约为 0。':'无 mask 时，未画出的补齐位仍参与 softmax，因此可见列权重不一定加和为 1。'}</p>`;
    $('matrix').querySelector('.matrix-wrap').scrollTo(...scroll);
  }

  function miniMatrix(){
    const panel=$('attention-floating');
    if(app.step!==3&&app.step!==4){panel.hidden=true;return}
    panel.hidden=false;
    const n=count(),size=Math.min(6,n),rowStart=Math.max(0,Math.min(n-size,app.query-Math.floor(size/2))),colStart=Math.max(0,Math.min(n-size,app.tag-Math.floor(size/2)));
    const rows=Array.from({length:size},(_,i)=>rowStart+i),cols=Array.from({length:size},(_,i)=>colStart+i),weights=branch().attention.weights[app.head];
    $('floating-head').textContent=`头 ${app.head+1}`;
    let html=`<div class="mini-grid" style="grid-template-columns:repeat(${size+1},1fr)"><span></span>${cols.map(i=>`<span class="mini-label" title="被读取位置 ${i}">${esc(app.trace.tokens[i])}</span>`).join('')}`;
    for (const i of rows) {
      html += `<span class="mini-label" title="查询位置 ${i}">${esc(app.trace.tokens[i])}</span>`;
      html += cols.map(j => weightButton(i, j, weights[i][j], true)).join('');
    }
    $('attention-mini').innerHTML=html+'</div>';
    $('attention-mini-caption').textContent=app.mode==='focus'?`青色查询「${app.trace.tokens[app.query]}」(${app.query}) 读取金色「${app.trace.tokens[app.tag]}」(${app.tag})，权重 ${fmt(weights[app.query][app.tag])}。行是查询，列是被读取。`:'行是查询，列是被读取。点击格子查看计算。';
  }
  function revealEvidence(){
    const drawer=$('evidence-drawer');
    if(drawer)drawer.open=true;
  }

  function render(){
    if(!app.trace)return;
    const t=app.trace,rec=branch(),best=rec.probabilities.indexOf(Math.max(...rec.probabilities));
    $('source-text').textContent=t.text;
    $('input-hint').textContent=(t.truncated?`原文有 ${t.original_tokens} 个词元；模型只读取前 ${t.model.max_length} 个。`:`本次展示 ${count()} 个有效词元；可修改后重新运行。`)+(window.opener?' 主实验再次运行时，此页会同步更新。':'');
    $('result-chip').textContent=app.step===6?`预测：${t.labels[best]} · ${(rec.probabilities[best]*100).toFixed(1)}%`:'播放至分类查看结果';
    $('step-number').textContent=String(app.step+1).padStart(2,'0');
    $('step-title').textContent=steps[app.step][0];$('step-description').textContent=steps[app.step][1];
    $('play').textContent=app.timer?'Ⅱ 暂停':'▶ 播放';$('head').value=String(app.head);$('mask').value=app.masked?'masked':'unmasked';
    $('mode-all').classList.toggle('active',app.mode==='all');$('mode-focus').classList.toggle('active',app.mode==='focus');
    $('speed-value').textContent=`${app.speed}×`;$('speed').value=String(app.speed);
    $('step-list').innerHTML=steps.map(([name],index)=>`<button data-step="${index}" class="${index===app.step?'active':''}"><b>${index+1}</b>${name}</button>`).join('');
    const deck=$('flow-deck-stages');
    if(deck){
      $('flow-deck-count').textContent=`${String(app.step+1).padStart(2,'0')} / ${String(steps.length).padStart(2,'0')}`;
      $('flow-deck-title').textContent=steps[app.step][0];
      $('flow-deck-description').textContent=steps[app.step][1];
      $('flow-deck-play').textContent=app.timer?'Ⅱ 暂停':'▶ 播放';
      $('flow-deck-play').setAttribute('aria-label',app.timer?'暂停数据流':'播放数据流');
      $('flow-deck-prev').disabled=app.step===0;
      $('flow-deck-next').disabled=app.step===steps.length-1;
      deck.innerHTML=steps.map(([name],index)=>`<button type="button" data-flow-step="${index}" class="${index===app.step?'active':index<app.step?'done':''}" ${index===app.step?'aria-current="step"':''}><span class="flow-stage-dot">${index<app.step?'✓':index+1}</span><span>${esc(name)}</span></button>`).join('');
    }
    $('network-subtitle').textContent=`${count()} 个有效 token · ${app.mode==='all'?'全部推进':'单个词元'}${count()>16&&app.mode==='all'?' · 每查询 Top 4 连线':''} · ${app.speed}× · 头 ${app.head+1}`;
    $('network-caption').textContent=app.mode==='all'?`所有 ${count()} 个有效词元同时经过各阶段。${count()>16?'为保持可读，每个查询只画权重最高的 4 条连线；下方矩阵保留全部权重。':''}Self-attention 的随机排布和颜色只是视觉标记，不代表情感类别。点击任意输入字可追踪它。`:`青色 Q 来自查询「${t.tokens[app.query]}」(${app.query})，金色 K/V 来自被读取的「${t.tokens[app.tag]}」(${app.tag})；高亮连线对应所选格 w[${app.query},${app.tag}]。颜色仅标记位置。`;
    $('network').setAttribute('viewBox',`0 0 1540 ${plotHeight()}`);
    $('network').style.setProperty('--flow-duration',`${1.7/app.speed}s`);
    $('network').innerHTML=lanes()+paths()+nodes()+focusValues()+movingDot();inspector();matrix();miniMatrix();
    if(app.centeredStep!==app.step){
      const scroll=document.querySelector('.network-scroll');
      const centers=[80,292,490,720,720,973,1350];
      const x=centers[app.step]*$('network').getBoundingClientRect().width/1540;
      scroll.scrollTo({left:Math.max(0,x-scroll.clientWidth*.42),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      app.centeredStep=app.step;
    }
    document.dispatchEvent(new CustomEvent('nlp-graph-view',{detail:{trace:t,query:app.query,tag:app.tag,head:app.head,masked:app.masked}}));
  }

  $('play').onclick=play;$('previous').onclick=()=>{stop();app.step=Math.max(0,app.step-1);render()};$('next').onclick=()=>{stop();app.step=Math.min(steps.length-1,app.step+1);render()};
  if($('flow-deck-stages')){
    $('flow-deck-play').onclick=play;
    $('flow-deck-prev').onclick=()=>$('previous').click();
    $('flow-deck-next').onclick=()=>$('next').click();
    $('flow-deck-stages').onclick=event=>{const button=event.target.closest('[data-flow-step]');if(button){stop();app.step=Number(button.dataset.flowStep);render()}};
  }
  $('mode-all').onclick=()=>{app.mode='all';render()};$('mode-focus').onclick=()=>{app.mode='focus';render()};
  $('speed').oninput=event=>{app.speed=+event.target.value;if(app.timer){stop();startTimer()}render()};
  $('step-list').onclick=event=>{const button=event.target.closest('[data-step]');if(button){stop();app.step=+button.dataset.step;render()}};
  $('head').onchange=event=>{app.head=+event.target.value;render()};$('mask').onchange=event=>{app.masked=event.target.value==='masked';render()};
  $('network').onclick=event=>{const tag=event.target.closest('[data-tag]'),query=event.target.closest('[data-query]');if(tag){app.mode='focus';app.tag=+tag.dataset.tag;app.query=app.tag;render();revealEvidence()}else if(query){app.mode='focus';app.query=+query.dataset.query;render();revealEvidence()}};
  $('network').onkeydown=event=>{if(event.key!=='Enter'&&event.key!==' ')return;const target=event.target.closest('[data-tag],[data-query]');if(target){event.preventDefault();target.dispatchEvent(new MouseEvent('click',{bubbles:true}))}};
  function selectWeight(event) {
    const cell = event.target.closest('[data-cell], [data-mini]');
    if (!cell) return;
    const attr = cell.hasAttribute('data-mini') ? 'data-mini' : 'data-cell';
    const coord = cell.getAttribute(attr);
    [app.query, app.tag] = coord.split(',').map(Number);
    app.mode = 'focus';
    app.step = 4;
    stop();
    render();
    revealEvidence();
    event.currentTarget.querySelector(`[${attr}="${coord}"]`)?.focus({preventScroll:true});
  }
  $('matrix').onclick = selectWeight;
  $('attention-mini').onclick = selectWeight;
  $('matrix').onkeydown = event => {
    const delta = {ArrowLeft:[0,-1], ArrowRight:[0,1], ArrowUp:[-1,0], ArrowDown:[1,0]}[event.key];
    const cell = event.target.closest('[data-cell]');
    if (!delta || !cell) return;
    event.preventDefault();
    const [i,j] = cell.dataset.cell.split(',').map(Number);
    const next = $('matrix').querySelector(`[data-cell="${i+delta[0]},${j+delta[1]}"]`);
    if (next) {
      cell.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    }
  };
  window.showGraphEvidence=(ref,text)=>{
    if(!app.trace||app.trace.text!==text||!ref||!Number.isInteger(ref.step)||ref.step<0||ref.step>=steps.length)return false;
    stop();app.step=ref.step;
    if(Number.isInteger(ref.head_index)&&ref.head_index>=0&&ref.head_index<app.trace.model.heads)app.head=ref.head_index;
    if(Number.isInteger(ref.query_index)&&ref.query_index>=0&&ref.query_index<count()){app.query=ref.query_index;app.mode='focus'}
    if(Number.isInteger(ref.key_index)&&ref.key_index>=0&&ref.key_index<app.trace.model.max_length)app.tag=ref.key_index;
    app.masked=true;render();revealEvidence();$('interactive-lab')?.scrollIntoView({behavior:'smooth',block:'start'});
    return true;
  };
  function runInput(text){
    if(!text.trim())return error('请输入要演示的中文文本。');
    stop();app.trace=null;app.snapshot=false;currentText=text;autoplay=true;
    params.set('text',text);params.set('play','1');params.delete('step');
    history.replaceState(null,'',`${location.pathname}?${params}`);
    $('error').hidden=true;$('source-text').textContent=text;$('result-chip').textContent='正在运行模型…';
    $('network').innerHTML='';$('run-graph').disabled=true;
    load(text);
  }
  window.runGraphInput=runInput;
  $('run-graph').onclick=()=>runInput($('graph-input').value);
  $('use-example').onclick=()=>{const text=demoText;$('graph-input').value=text;runInput(text)};
  $('graph-input').onkeydown=event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();runInput(event.target.value)}};
  window.addEventListener('message',event=>{
    if(event.source!==window.opener||event.origin!==location.origin||event.data?.type!=='graph-trace'||!event.data.trace?.text)return;
    const trace=event.data.trace;
    if(trace.text!==currentText){stop();requestSerial++;$('run-graph').disabled=false;currentText=trace.text;params.set('text',currentText);params.set('play','1');params.delete('step');history.replaceState(null,'',`${location.pathname}?${params}`);autoplay=true;app.snapshot=false}
    setTrace(trace,true);
  });
  async function load(text){const request=++requestSerial;try{const response=await fetch('/api/trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});const result=await response.json();if(request!==requestSerial||text!==currentText)return;if(!response.ok)throw Error(result.error||'模型运行失败');if(!app.snapshot)setTrace(result)}catch(exc){if(request===requestSerial&&text===currentText)error(exc.message)}finally{if(request===requestSerial)$('run-graph').disabled=false}}
  $('graph-input').value=currentText;
  if(currentText){if(window.opener)window.opener.postMessage({type:'graph-ready',text:currentText},location.origin);load(currentText)}
  else{$('source-text').textContent='请在上方输入文本';$('result-chip').textContent='等待运行';$('step-title').textContent='等待文本';$('step-description').textContent='输入一段中文评论后，点击“运行并展示”。'}
})();
