(() => {
  const { dataset } = document.documentElement;
  if (dataset.view === 'home' && location.search.startsWith('?source=')) dataset.view = 'loading';
  let theme;
  try { theme = localStorage.getItem('appearance'); } catch {}
  // Use the browser appearance even when the synchronous hint is unavailable.
  dataset.dark = String(theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches));
})();
