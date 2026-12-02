(() => {
  const withReturn = window.WHYLAB_NAVIGATION?.withReturn;
  if (!withReturn) return;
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
