// Bundled content script: CSS mods work without Chrome's optional User Scripts switch.
// It asks the background for its own page's changes (pages.js): a content script can't read the extension's storage.
(() => {
  const matches = (pattern, href) => {
    try {
      const u = new URL(href);
      if (pattern === '<all_urls>') return ['http:', 'https:', 'file:', 'ftp:'].includes(u.protocol);
      const m = pattern.match(/^(\*|https?|file|ftp):\/\/([^/]*)(\/.*)$/);
      if (!m) return false;
      const [, scheme, host, path] = m;
      if (scheme === '*' ? !['http:', 'https:'].includes(u.protocol) : u.protocol !== scheme + ':') return false;
      if (host !== '*' && host !== u.hostname && !(host.startsWith('*.') && (u.hostname === host.slice(2) || u.hostname.endsWith('.' + host.slice(2))))) return false;
      return new RegExp('^' + path.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(u.pathname + u.search);
    } catch { return false; }
  };
  let mods = [], scheduled = false;
  function sync() {
    scheduled = false;
    const wanted = mods.filter(m => m.css?.trim() &&
      (!m.featuredKey || m.matches[0] === location.origin + '/*') && m.matches.some(p => matches(p, location.href)));
    const ids = new Set(wanted.map(m => m.id));
    for (const el of document.querySelectorAll('style[data-beedazzle]')) if (!ids.has(el.dataset.beedazzle)) el.remove();
    for (const mod of wanted) {
      let el = [...document.querySelectorAll('style[data-beedazzle]')].find(el => el.dataset.beedazzle === mod.id);
      if (!el) { el = document.createElement('style'); el.dataset.beedazzle = mod.id; (document.head || document.documentElement)?.append(el); }
      if (el.textContent !== mod.css) el.textContent = mod.css;
    }
  }
  function schedule() { if (!scheduled) { scheduled = true; queueMicrotask(sync); } }
  function take(r) { if (Array.isArray(r?.mods)) { mods = r.mods; schedule(); } }
  // The background may be starting (it sleeps when idle): one that doesn't answer is asked again.
  async function ask(tries = 4) {
    for (let i = 0; i < tries; i++) {
      try {
        const r = await chrome.runtime.sendMessage({ type: 'beedazzle-css' });
        if (r) return take(r);
      } catch { if (!chrome.runtime?.id) return; } // the extension was updated or removed
      await new Promise(r => setTimeout(r, 150 * 2 ** i));
    }
  }
  chrome.runtime.onMessage.addListener(msg => { if (msg?.type === 'beedazzle-css') take(msg); });
  ask();
  new MutationObserver(schedule).observe(document, { childList: true, subtree: true });
  addEventListener('popstate', schedule);
  addEventListener('pageshow', e => { if (e.persisted) ask(); }); // back from Chrome's page cache, which hears nothing
})();
