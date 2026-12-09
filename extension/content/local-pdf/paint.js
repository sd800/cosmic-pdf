(() => {
  // Chrome creates this wrapper before the MIME handler page exists. Give it
  // a canvas only while the reader frame is loading.
  if (!/\.pdf$/i.test(location.pathname)) return;
  const modeKey = Symbol.for('cosmic-pdf.local-paint-mode');
  const mode = globalThis[modeKey];
  delete globalThis[modeKey];

  function paintWrapper() {
    const body = document.body;
    if (!body || body.shadowRoot) return false;
    const frame = chrome.dom?.openOrClosedShadowRoot(body)?.querySelector('iframe[type="application/pdf"][internalid]');
    if (!frame) return false;
    const sheet = new CSSStyleSheet();
    const dark = 'body{background-color:#121416!important}';
    const light = 'body{background-color:#e8eaed!important}';
    sheet.replaceSync(mode === 'dark' ? dark : mode === 'light' ? light : light + '@media(prefers-color-scheme:dark){' + dark + '}');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const releaseKey = Symbol.for('cosmic-pdf.release-local-paint');
    const release = () => {
      clearTimeout(fallback);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(candidate => candidate !== sheet);
      delete globalThis[releaseKey];
    };
    // Our authenticated MIME handler takes ownership before removing this
    // provisional color. Other handlers never claim it.
    const fallback = setTimeout(release, 5000);
    globalThis[releaseKey] = release;
    return true;
  }

  if (paintWrapper() || document.readyState !== 'loading') return;
  const observer = new MutationObserver(() => { if (paintWrapper()) finish(); });
  function finish() {
    observer.disconnect();
    document.removeEventListener('DOMContentLoaded', onParsed);
  }
  function onParsed() { finish(); paintWrapper(); }
  document.addEventListener('DOMContentLoaded', onParsed, {once:true});
  observer.observe(document, {childList:true, subtree:true});
})();
