(() => {
  const { dataset } = document.documentElement;
  if (dataset.view === 'home' && location.search.startsWith('?source=')) dataset.view = 'loading';
  const media = matchMedia('(prefers-color-scheme: dark)');
  const setAppearance = theme => {
    dataset.dark = String(theme === 'dark' || (theme !== 'light' && media.matches));
  };
  if (dataset.awaitAppearance !== undefined) {
    // MIME hosts are embedded by Chrome. A synchronized hint from Settings
    // may not be available in this document's storage partition.
    const pending = chrome.storage.local.get('settings').then(result => result.settings, () => undefined);
    globalThis[Symbol.for('cosmic-pdf.mime-initial-settings')] = pending;
    void pending.then(settings => {
      setAppearance(settings?.appearance);
      delete dataset.awaitAppearance;
    });
    return;
  }
  let theme;
  try { theme = localStorage.getItem('appearance'); } catch {}
  setAppearance(theme);
})();
