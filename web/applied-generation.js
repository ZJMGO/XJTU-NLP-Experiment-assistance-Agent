(() => {
  function decoderSteps(trace) {
    return trace.steps.map(step => `第 ${step.step} 步 · ${step.selected_token}`);
  }

  function decoderHeatmap(step, ui) {
    const {el, number, table} = ui;
    const headings = ['查询位置 → 键位置', ...step.positions.map(item => `${item.index} · ${item.token}`)];
    const rows = step.positions.map(query => [
      `${query.index} · ${query.token}`,
      ...query.attention_weights.map((weight, keyIndex) => {
        const masked = query.attention_scores[keyIndex] === null;
        const label = masked ? '遮挡，权重为 0' : `注意力权重 ${number(weight)}`;
        const cell = el('span', masked ? '遮挡' : number(weight),
          `applied-heat-cell${masked ? ' is-masked' : ''}`);
        cell.style.setProperty('--attention-weight', String(weight));
        cell.setAttribute('aria-label', `${query.index} 位置查询 ${step.positions[keyIndex].index} 位置：${label}`);
        cell.title = `${label}。掩码前分数 ${number(query.raw_attention_scores[keyIndex])}`;
        return cell;
      }),
    ]);
    return table(headings, rows, '因果注意力权重（位置从 0 开始）');
  }

  function decoderPositionDetails(step, ui) {
    const {el, number, cards, table} = ui;
    const section = el('section');
    const label = el('label', '查询位置', 'applied-position-field');
    const select = el('select');
    for (const position of step.positions) {
      const option = el('option', `${position.index} · ${position.token}${position.unknown ? '（未知字）' : ''}`);
      option.value = String(position.index);
      select.append(option);
    }
    label.append(select);
    const detail = el('div');
    select.value = String(step.positions.at(-1)?.index ?? 0);
    function showPosition() {
      const position = step.positions.find(item => item.index === Number(select.value));
      if (!position) {
        detail.replaceChildren(el('p', '当前步骤没有可用的位置级向量。', 'applied-note'));
        return;
      }
      const positionOffset = step.positions.indexOf(position);
      const vectorRows = [
        ['输入表示', position.input],
        ['Q · 查询', position.query],
        ['K · 键', position.key],
        ['V · 值', position.value],
        ['加权上下文', position.context],
        ['注意力投影', position.attention_output],
        ['第一次残差', position.residual],
        ['前馈输出', position.feed_forward],
        ['最终隐藏状态', position.hidden],
      ];
      const vectors = table(['向量', '各维数值'], vectorRows.map(([name, values]) => [
        name, el('code', values.map(value => number(value)).join(' · ')),
      ]), `位置 ${position.index} 的向量`);
      detail.replaceChildren(cards([
        ['可见键数', positionOffset + 1],
        ['未来键数', step.positions.length - positionOffset - 1],
      ]), vectors);
    }
    select.addEventListener('change', showPosition);
    showPosition();
    section.append(label, detail);
    return section;
  }

  function decoderRender(trace, index, ui) {
    const {el, number, table, cards} = ui;
    const step = trace.steps[index];
    if (!step) return [el('p', '当前步骤没有可用的生成轨迹。', 'applied-note')];
    const candidateRows = step.candidate_tokens.map(token => {
      const tokenId = trace.vocabulary.indexOf(token);
      const probability = Number.isFinite(step.next_token_probabilities[tokenId])
        ? step.next_token_probabilities[tokenId] : 0;
      const value = el('span', null, 'applied-probability');
      const bar = el('meter');
      bar.min = 0;
      bar.max = 1;
      bar.value = probability;
      bar.setAttribute('aria-label', `${token} 的采样概率`);
      value.append(bar, el('span', `${number(probability * 100)}%`));
      return [token, number(step.next_token_logits[tokenId]), value, tokenId === step.selected_token_id ? '本步选中' : '候选'];
    });
    const details = el('details', null, 'applied-detail');
    details.append(el('summary', '查看位置级 Q / K / V 与残差'), decoderPositionDetails(step, ui));
    return [
      cards([
        ['当前上下文', step.context_tokens.join('')],
        ['本步选中', step.selected_token],
        ['完整续写', trace.generated_text],
        ['未来遮挡', '键位置大于查询位置'],
      ]),
      decoderHeatmap(step, ui),
      details,
      table(['候选字符', '原始 Logit', '采样概率', '结果'], candidateRows, '下一字符的 Top-k 采样分布'),
      el('p', `温度 ${step.temperature}，Top-k ${step.top_k}，本步随机抽样值 ${number(step.sampling_draw)}。候选以外的概率为 0。`, 'applied-note'),
      el('p', trace.training_status, 'applied-note'),
    ];
  }

  function spanLabel(start, end) {
    return `[${start}, ${end})`;
  }

  function ckySteps(trace) {
    return trace.steps.map(step => `${spanLabel(step.start, step.end)} · ${step.tokens.join(' ')}`);
  }

  function ckyChart(trace, index, ui) {
    const {el, table} = ui;
    const headings = ['左边界 ↓ / 右边界 →', ...trace.tokens.map((_, end) => String(end + 1))];
    const coordinates = new Map(trace.steps.map((step, stepIndex) => [
      spanLabel(step.start, step.end), {step, stepIndex},
    ]));
    const rows = trace.tokens.map((token, start) => [
      `${start} · ${token}`,
      ...trace.tokens.map((_, column) => {
        const interval = spanLabel(start, column + 1);
        const record = coordinates.get(interval);
        if (!record) return '—';
        const {step, stepIndex} = record;
        const symbols = [...new Set(step.entries.map(entry => entry.symbol))];
        const active = stepIndex === index;
        const button = el('button', symbols.join(' · ') || '∅',
          `applied-chart-cell${active ? ' is-active' : ''}`);
        button.type = 'button';
        button.setAttribute('aria-pressed', String(active));
        button.setAttribute('aria-label', `${interval} ${step.tokens.join(' ')}，${symbols.join('、') || '没有候选'}${active ? '，当前步骤' : ''}`);
        button.title = `${interval} · ${step.tokens.join(' ')} · ${symbols.join('、') || '没有候选'}`;
        button.addEventListener('click', () => ui.select(stepIndex));
        return button;
      }),
    ]);
    return table(headings, rows, 'CKY 区间图（区间索引从 0 开始）。选择单元格查看候选与回溯指针');
  }

  function ckyProbability(value) {
    return value > 0 && value < 0.001 ? value.toExponential(4) : Number(value.toPrecision(5)).toString();
  }

  function treeNode(node, ui) {
    const {el} = ui;
    const item = el('li');
    const label = el('span', node.token ? `${node.symbol} · ${node.token}` : node.symbol,
      `applied-tree-node${['np-attach', 'vp-attach'].includes(node.rule_id) ? ' is-attachment' : ''}`);
    label.title = `${spanLabel(node.start, node.end)} · ${node.rule_id}`;
    item.append(label);
    if (node.children?.length) {
      const children = el('ul');
      for (const child of node.children) children.append(treeNode(child, ui));
      item.append(children);
    }
    return item;
  }

  function ckyParses(parses, ui) {
    const {el} = ui;
    if (!parses.length) return el('p', '当前运行没有保留完整候选树。', 'applied-note');
    const grid = el('div', null, 'applied-tree-grid');
    for (const parse of parses) {
      const figure = el('figure', null, 'applied-tree');
      const attachment = parse.attachment ? ` · PP 附着到 ${parse.attachment.toUpperCase()}` : '';
      const tree = el('ul');
      tree.append(treeNode(parse.tree, ui));
      const details = el('details');
      details.append(el('summary', '括号表示'), el('code', parse.bracketed));
      figure.append(
        el('figcaption', `候选 ${parse.rank}${attachment} · 概率 ${ckyProbability(parse.probability)}`),
        tree,
        details,
      );
      grid.append(figure);
    }
    return grid;
  }

  function ckyRender(trace, index, ui) {
    const {el, table, cards} = ui;
    const step = trace.steps[index];
    const rules = new Map(trace.grammar_rules.map(rule => [rule.id, rule]));
    const candidates = step.entries.map(entry => {
      const rule = rules.get(entry.rule_id);
      const pointer = entry.split === null ? '词法规则' :
        `${spanLabel(step.start, entry.split)} #${entry.left_rank} · ${spanLabel(entry.split, step.end)} #${entry.right_rank}`;
      return [entry.symbol, entry.rank, `${rule.lhs} → ${rule.rhs.join(' ')}`,
        ckyProbability(rule.probability), ckyProbability(entry.probability), pointer];
    });
    const span = spanLabel(step.start, step.end);
    const grammar = el('details', null, 'applied-detail');
    grammar.append(el('summary', '查看本次文法和规则概率'),
      table(['产生式', '概率'], trace.grammar_rules.map(rule => [
        `${rule.lhs} → ${rule.rhs.join(' ')}`, ckyProbability(rule.probability),
      ]), '同一左部的规则概率总和为 1'));
    return [
      cards([
        ['整句', trace.accepted ? '找到完整句法树' : '没有完整句法树'],
        ['最优附着', trace.parses[0]?.attachment?.toUpperCase() ?? '—'],
        ['NP → NP PP 概率', ckyProbability(trace.np_attach_probability)],
        ['保留整句候选', trace.parses.length],
      ]),
      ckyChart(trace, index, ui),
      candidates.length ? table(['非终结符', '名次', '规则', '规则概率', '子树概率', '回溯指针'], candidates,
        `区间 ${span} · ${step.tokens.join(' ')}`) : el('p', `区间 ${span} 没有可用规则或子树组合。`, 'applied-note'),
      trace.accepted ? ckyParses(trace.parses, ui) : el('p', trace.reason, 'applied-note'),
      grammar,
    ];
  }

  window.WHYLAB_APPLIED_GENERATION = {
    decoder: {steps: decoderSteps, render: decoderRender},
    pcfg: {steps: ckySteps, render: ckyRender},
  };
})();
