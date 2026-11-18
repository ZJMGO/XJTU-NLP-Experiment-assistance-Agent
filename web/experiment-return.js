(() => {
  const modelPages = new Set(['/', '/ngram.html', '/bpe.html', '/word2vec.html', '/embedding.html', '/rnn-explainer.html', '/lstm.html', '/gru.html', '/bert.html', '/graph.html', '/grammar.html', '/lab.html']);
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0) return;
    const destination = new URL(link.href, location.href);
    if (destination.origin !== location.origin || !modelPages.has(destination.pathname)) return;
    destination.searchParams.set('return', location.pathname + location.search + location.hash);
    link.href = destination.pathname + destination.search + destination.hash;
  }, true);
})();
