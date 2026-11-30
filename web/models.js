(() => {
  const models = (window.YUZHENG_MODELS || []).filter(model => model.ready);
  const target = document.getElementById('models-grid');
  const count = document.getElementById('models-count');
  if (!target) return;
  const categories = {transformer:'注意力与上下文建模',rnn:'序列建模',lstm:'门控序列建模',gru:'门控序列建模',ngram:'统计语言建模',bpe:'文本切分',embedding:'输入表示',word2vec:'词向量学习',bert:'预训练语言模型',grammar:'形式语言与句法'};
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  target.innerHTML = models.map(model => `<a class="model-card" data-model-id="${esc(model.id)}" href="${esc(model.explanationPage || model.page)}"><span class="model-card-mark">${esc(model.mark)}</span><span><h2>${esc(model.name)}</h2><p>${esc(categories[model.id] || model.kind)} · ${esc(model.description)}</p></span><em>${esc(model.action)}</em></a>`).join('');
  if (count) count.textContent = String(models.length);
})();
