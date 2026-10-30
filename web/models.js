(() => {
  const models = (window.YUZHENG_MODELS || []).filter(model => model.ready);
  const target = document.getElementById('models-grid');
  const count = document.getElementById('models-count');
  if (!target) return;
  const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  target.innerHTML = models.map(model => `<a class="model-card" data-model-id="${esc(model.id)}" href="${esc(model.page)}"><span class="model-card-mark">${esc(model.mark)}</span><span><h2>${esc(model.name)}</h2><p>${esc(model.description)}</p></span><em>${esc(model.action)}</em></a>`).join('');
  if (count) count.textContent = String(models.length);
})();
