(() => {
  'use strict';

  const percent = value => (value * 100).toFixed(2) + '%';

  function hmmPath(trace, index, ui, tagLabel) {
    const wrapper = ui.el('div', '', 'applied-paths');
    for (const [strategy, label] of [['greedy', '局部贪心'], ['viterbi', 'Viterbi 回溯']]) {
      const tags = trace[strategy + '_tags'];
      const row = ui.el('div', '', 'applied-path-row');
      const tokenRow = ui.el('div', '', 'applied-path-tokens');
      row.append(ui.el('strong', strategy === trace.strategy ? label + '（本次运行）' : label));
      trace.tokens.forEach((token, position) => {
        const differs = trace.greedy_tags[position] !== trace.viterbi_tags[position];
        const chip = ui.el('button', '', 'applied-token');
        chip.type = 'button';
        chip.setAttribute('aria-label', `选择第 ${position + 1} 个词元“${token}”`);
        chip.title = '点击查看该词元的候选分数';
        chip.addEventListener('click', () => ui.select(position));
        if (differs) chip.classList.add('is-different');
        if (position === index) chip.classList.add('is-selected');
        chip.append(ui.el('b', token), ui.el('small', tagLabel(tags[position])));
        tokenRow.append(chip);
      });
      row.append(tokenRow);
      wrapper.append(row);
    }
    return wrapper;
  }

  function hmmParameters(trace, step, ui, tagLabel) {
    const details = ui.el('details');
    details.append(
      ui.el('summary', '查看所用概率表'),
      ui.el('p', '初始、转移和发射概率均由固定标注样例计数，并使用 Add-One 平滑。'),
      ui.table(['句首标签', '初始概率'], trace.tags.map(tag =>
        [tagLabel(tag), percent(trace.initial_probabilities[tag])]), '初始概率'),
      ui.table(['前一标签', ...trace.tags.map(tagLabel), '句末'], trace.tags.map(previous => [
        tagLabel(previous),
        ...[...trace.tags, '<EOS>'].map(next => percent(trace.transition_probabilities[previous][next])),
      ]), '转移概率'),
      ui.table(['候选标签', '发射概率'], trace.tags.map(tag => [
        tagLabel(tag), percent(trace.emission_probabilities[tag][step.token]),
      ]), '当前词元“' + step.token + '”的发射概率')
    );
    return details;
  }

  function renderHMM(trace, index, ui) {
    const tagLabel = tag => tag ? (ui.lesson.tag_labels?.[tag] || tag) : '句首';
    const step = trace.steps[index];
    const isFirst = index === 0;
    const rows = step.candidates.map(candidate => [
      tagLabel(candidate.tag),
      percent(candidate.emission_probability),
      tagLabel(candidate.best_previous_tag),
      ui.number(candidate.best_path_log_probability),
      ui.number(step.greedy_scores[candidate.tag]),
    ]);
    const output = [
      ui.cards([
        ['标注样例', trace.training_sentence_count + ' 条'],
        ['全句路径', trace.path_difference ? '两种方法的标签不同' : '两种方法的标签相同'],
        ['Viterbi 全句对数概率', ui.number(trace.viterbi_log_probability)],
      ]),
      hmmPath(trace, index, ui, tagLabel),
      ui.el('p', '选中词元“' + step.token + '”时，逐个查看候选词性、最优前驱与累计得分。'),
      ui.table(['当前标签', '发射概率', '最优前驱', '最佳前缀对数概率', '贪心本步对数分数'],
        rows, '第 ' + (index + 1) + ' 个词元'),
    ];
    if (isFirst) {
      output.push(ui.el('p', '句首分数由初始概率与发射概率的自然对数相加得到。'));
    } else {
      output.push(
        ui.el('p', '每格是前缀分数、转移对数概率与发射对数概率之和。每行加粗处是该当前标签保存的回溯指针。'),
        ui.table(['当前标签 / 前一标签', ...trace.tags.map(tagLabel)], step.candidates.map(candidate => [
          tagLabel(candidate.tag),
          ...trace.tags.map(previous => {
            const score = ui.number(candidate.predecessor_scores[previous]);
            return previous === candidate.best_previous_tag ? ui.el('strong', score) : score;
          }),
        ]), '从各个前驱到当前词性的累计对数分数')
      );
    }
    if (step.final_scores_including_eos) {
      output.push(ui.table(['终点标签', '计入句末转移的对数分数', '从此回溯'],
        trace.tags.map(tag => [
          tagLabel(tag),
          ui.number(step.final_scores_including_eos[tag]),
          tag === step.selected_final_tag ? '选中' : '—',
        ]), '全句结束后选取回溯起点'));
    }
    output.push(hmmParameters(trace, step, ui, tagLabel));
    return output;
  }

  function classifierFeatures(trace, ui) {
    const {dataset, vectorizer, features, unknown_terms: unknownTerms} = trace;
    const panels = [
      ui.cards([
        ['训练样本', dataset.train_count + ' 条'],
        ['训练词表', vectorizer.vocabulary_size + ' 项'],
        ['输入词元覆盖率', percent(trace.vocabulary_coverage)],
      ]),
      ui.el('p', vectorizer.tokenization + ' IDF 仅从训练集统计。TF × IDF 除以本条输入向量的 L2 范数，得到送入分类模型的权重。'),
      ui.table(['词元', '输入词频', '训练文档频次', 'IDF', 'TF × IDF', '归一化权重'], features.map(term => [
        term.token, term.term_frequency, term.document_frequency, ui.number(term.idf),
        ui.number(term.unnormalized_tfidf), ui.number(term.tfidf),
      ]), '本条输入的字符级 TF-IDF'),
    ];
    if (unknownTerms.length) {
      panels.push(ui.el('p', '已跳过训练词表外的词元 ' + unknownTerms.join('、') + '。'));
    }
    return panels;
  }

  function classifierScores(trace, ui) {
    const panels = [
      ui.cards([['当前预测', trace.prediction], ['平滑 α', String(trace.alpha)],
        ['概率前两名差距', percent(trace.score_margin)]]),
      ui.el('p', '类别对数得分等于对数先验加上所有词元的对数贡献。对类别得分做 softmax 后，可得到总和为 1 的归一化概率。'),
      ui.table(['类别', '训练条数', '类别先验', '对数先验', '对数得分', '归一化概率'],
        trace.class_scores.map(row => [
          row.label, row.document_count, percent(row.prior), ui.number(row.log_prior),
          ui.number(row.log_score), percent(row.probability),
        ]), '本条输入的分类结果'),
    ];
    for (const row of trace.class_scores) {
      const details = ui.el('details');
      details.append(
        ui.el('summary', '查看“' + row.label + '”的词元贡献'),
        ui.el('p', '分子是该词元的训练权重加 α，分母是该类的训练权重总和加 α × 词表大小。该类平滑前的训练权重总和为 '
          + ui.number(row.class_feature_total) + '。'),
        ui.table(['词元', '输入 TF-IDF', '该类训练权重和', '特征对数概率', '对数贡献'],
          row.top_contributions.map(term => [
            term.token, ui.number(term.tfidf), ui.number(term.class_feature_sum),
            ui.number(term.feature_log_probability), ui.number(term.log_contribution),
          ]), '词元贡献是输入权重乘以特征对数概率')
      );
      if (row.omitted_terms) {
        details.append(ui.el('p', '表中省略了 ' + row.omitted_terms + ' 项。对数总分仍使用全部词元贡献。'));
      }
      panels.push(details);
    }
    return panels;
  }

  function classifierEvaluation(trace, ui) {
    const {evaluation, dataset} = trace;
    const labels = evaluation.labels;
    const classCount = labels.length;
    return [
      ui.cards([
        ['固定留出集', evaluation.sample_count + ' 条'],
        ['准确率', percent(evaluation.accuracy)],
        ['Macro-F1', percent(evaluation.macro_f1)],
      ]),
      ui.el('p', '按类别以 80/20 分层划分，固定种子 ' + dataset.split_seed + '。'
        + ' 混淆矩阵的每行是真实类别，每列是预测类别。'),
      ui.table(['真实 / 预测', ...labels], evaluation.confusion_matrix.map((row, goldIndex) => [
        labels[goldIndex],
        ...row.map((count, predictionIndex) => goldIndex === predictionIndex
          ? ui.el('strong', String(count)) : String(count)),
      ]), '留出集混淆矩阵（对角线为正确分类）'),
      ui.table(['类别', '精确率', '召回率', 'F1', '真实条数'], evaluation.per_class.map(row => [
        row.label, percent(row.precision), percent(row.recall), percent(row.f1), row.support,
      ]), 'Macro-F1 为 ' + classCount + ' 类 F1 的算术平均'),
      ui.el('p', evaluation.warning),
    ];
  }

  const classifierTabs = [
    ['TF-IDF 特征', classifierFeatures],
    ['类别得分', classifierScores],
    ['留出集评估', classifierEvaluation],
  ];

  window.WHYLAB_APPLIED_CLASSIFICATION = {
    hmm: {
      steps: trace => trace.tokens.map((token, index) => (index + 1) + ' ' + token),
      render: renderHMM,
    },
    'text-classifier': {
      steps: () => classifierTabs.map(([label]) => label),
      render: (trace, index, ui) => classifierTabs[index][1](trace, ui),
    },
  };
})();
