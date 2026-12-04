(() => {
  let theme;
  try { theme = localStorage.getItem('quotes-theme'); } catch (_) { /* Storage is optional. */ }
  document.documentElement.dataset.theme = theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
})();
