(() => {
  const withReturn = window.WHYLAB_NAVIGATION?.withReturn;
  if (!withReturn) return;
  // A task opens an existing course. Keep its brief within reach while using that course.
  const current = new URL(location.href);
  const model = window.WHYLAB_NAVIGATION.model;
  const course = ['rnn', 'lstm', 'gru'].includes(model) ? 'recurrent' : model;
  const definition = window.YUZHENG_MODELS?.find(item => item.id === model);
  const hasCourse = definition && (definition.coursePage || definition.guidePage.includes('experiment.html'));
  const pageId = current.searchParams.get('page');
  const navigation = document.querySelector(pageId ? '.model-page-links' : '.model-header-tools');
  if (navigation && hasCourse) {
    const link = document.createElement('a');
    link.className = 'model-version-link';
    if (pageId) {
      link.href = '/experiment-pages.html?id=' + encodeURIComponent(pageId);
      link.textContent = '返回任务页';
    } else {
      link.href = '/experiment-pages.html?new=1&course=' + encodeURIComponent(course);
      link.textContent = '用此实验建页';
    }
    navigation.append(link);
  }

  function updateLink(link) {
    if (!link || link.hasAttribute('download')) return;
    const destination = withReturn(link.href);
    if (new URL(destination, location.href).href !== link.href) link.href = destination;
  }

  const updateLinks = () => document.querySelectorAll('a[href]').forEach(updateLink);
  updateLinks();
  window.addEventListener('hashchange', updateLinks);
  window.addEventListener('pageshow', updateLinks);
  // Links inserted by a running experiment also need a useful copied or new-tab URL.
  const updateTarget = event => updateLink(event.target.closest('a[href]'));
  for (const event of ['focusin', 'pointerdown', 'contextmenu', 'click']) {
    document.addEventListener(event, updateTarget, true);
  }
})();
