// Bundled content script: CSS mods work without Chrome's optional User Scripts switch.
// It asks the background for its own page's changes (pages.js): a content script can't read the extension's storage.
// An update of the extension leaves this copy behind on open pages: it stops for good then, and background.js puts the
// new one in (self-update.js).
(() => {
  // Two copies of one extension would undo each other's work without end.
  if (globalThis.__beedazzleCss === true) return;
  globalThis.__beedazzleCss = true;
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
  let mods = null; // not known yet: what is on the page stays until the background has answered
  let scheduled = false, watching = false, since = 0, repairs = 0;
  const observer = new MutationObserver(schedule);
  const watch = () => { if (!watching) { watching = true; observer.observe(document, { childList: true, subtree: true }); } };
  const rest = () => { watching = false; observer.disconnect(); };
  // Whether the extension that put this here is still the one that runs.
  const alive = () => !!chrome.runtime?.id || (rest(), false);
  // Something on the page that changes the same tags back each time (another copy, a script) must not keep it busy.
  function tooOften() {
    if (Date.now() - since > 1000) [since, repairs] = [Date.now(), 0];
    if (++repairs < 100) return;
    rest();
    setTimeout(() => { if (alive()) { watch(); schedule(); } }, 1000);
  }
  function sync() {
    scheduled = false;
    if (!alive() || !mods) return;
    let changed = false;
    const wanted = mods.filter(m => m.css?.trim() &&
      (!m.featuredKey || m.matches[0] === location.origin + '/*') && m.matches.some(p => matches(p, location.href)));
    const ids = new Set(wanted.map(m => m.id));
    for (const el of document.querySelectorAll('style[data-beedazzle]')) if (!ids.has(el.dataset.beedazzle)) { el.remove(); changed = true; }
    for (const mod of wanted) {
      let el = [...document.querySelectorAll('style[data-beedazzle]')].find(el => el.dataset.beedazzle === mod.id);
      if (!el) { el = document.createElement('style'); el.dataset.beedazzle = mod.id; (document.head || document.documentElement)?.append(el); changed = true; }
      if (el.textContent !== mod.css) { el.textContent = mod.css; changed = true; }
    }
    if (changed && watching) tooOften();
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
  watch();
  addEventListener('popstate', schedule);
  addEventListener('pageshow', e => { if (e.persisted && alive()) ask(); }); // back from Chrome's page cache, which hears nothing
})();
