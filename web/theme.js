(() => {
  const storageKey = 'nlp-theme';
  const root = document.documentElement;
  let savedTheme = null;
  try { savedTheme = localStorage.getItem(storageKey); } catch (_) {}
  const initialTheme = savedTheme === 'dark' || savedTheme === 'light'
    ? savedTheme
    : (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    root.dataset.theme = theme;
    document.querySelectorAll('[data-theme-toggle]').forEach(button => {
      button.setAttribute('aria-pressed', String(isDark));
      button.setAttribute('aria-label', isDark ? '切换到白天模式' : '切换到黑夜模式');
      const label = button.querySelector('.theme-toggle-label');
      if (label) label.textContent = isDark ? '白天模式' : '黑夜模式';
      const icon = button.querySelector('.theme-toggle-icon');
      if (icon) icon.textContent = isDark ? '☀' : '☾';
    });
  }

  applyTheme(initialTheme);
  window.addEventListener('DOMContentLoaded', () => {
    applyTheme(root.dataset.theme || initialTheme);
    document.querySelectorAll('[data-theme-toggle]').forEach(button => {
      button.addEventListener('click', () => {
        const nextTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem(storageKey, nextTheme); } catch (_) {}
        applyTheme(nextTheme);
      });
    });
  });
})();
