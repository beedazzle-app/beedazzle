// What a web page's side of the extension (its content scripts) may ask of the background: only what it needs.
// - storage (sign-ins, API keys, chats, every site's changes) is for the extension's own pages and the
//   background alone: startPages() closes it to content scripts;
// - css-runtime.js gets its CSS from here, and only the changes that can apply to its own page;
// - the keybind menu's messages count only from a tab the person opened the menu in, on the site it was
//   opened on, and only for that tab.
import { getMods } from './shared.js';

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** One of the extension's own pages (panel, setup, install window…), not a content script in a web page. */
export function fromOwnPage(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const own = `chrome-extension://${chrome.runtime.id}`;
  return sender.origin ? sender.origin === own : String(sender.url ?? '').startsWith(`${own}/`);
}

// ---------- the keybind menu ----------

export const MENU_MESSAGES = new Set(['beedazzle-chat', 'beedazzle-palette-state', 'beedazzle-toggle-mod', 'beedazzle-open-panel', 'beedazzle-track']);

const menuTabs = async () => (await chrome.storage.session.get('menuTabs')).menuTabs ?? {};
const changeMenuTabs = (fn) => navigator.locks.request('beedazzle-menu-tabs', async () => {
  const tabs = await menuTabs();
  if (fn(tabs) !== false) await chrome.storage.session.set({ menuTabs: tabs });
});
/** The person pressed the shortcut on this tab (before the menu is put there, so its first message counts). */
export const menuOpened = (tab) => changeMenuTabs((tabs) => {
  tabs[tab.id] = originOf(tab.url);
});
const menuTabClosed = (tabId) => changeMenuTabs((tabs) => tabId in tabs && delete tabs[tabId]);
/** Whether a message comes from the menu in a tab where the person opened it. */
export async function fromMenu(sender) {
  if (sender?.id !== chrome.runtime.id || !sender.tab || (sender.frameId ?? 0) !== 0) return false;
  const origin = originOf(sender.url ?? sender.tab.url);
  return !!origin && (await menuTabs())[sender.tab.id] === origin;
}

// ---------- the CSS of the changes on a page ----------

// Whether a match pattern can cover some page of this address's site. css-runtime.js checks the rest (the path),
// which can change while the page stays open.
export function coversSite(pattern, url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (pattern === '<all_urls>') return ['http:', 'https:', 'file:', 'ftp:'].includes(u.protocol);
  const m = /^(\*|https?|file|ftp):\/\/([^/]*)\//.exec(pattern);
  if (!m) return false;
  const [, scheme, host] = m;
  if (scheme === '*' ? !['http:', 'https:'].includes(u.protocol) : u.protocol !== `${scheme}:`) return false;
  return host === '*' || host === u.hostname || (host.startsWith('*.') && (u.hostname === host.slice(2) || u.hostname.endsWith(host.slice(1))));
}

const cssFor = (mods, url) => Object.values(mods)
  .filter((m) => m.enabled !== false && m.css?.trim() && m.matches?.some((p) => coversSite(p, url)))
  .map((m) => ({ id: m.id, css: m.css, matches: m.matches, ...(m.featuredKey ? { featuredKey: m.featuredKey } : {}) }));

// Changes were saved, switched or deleted: open pages get theirs again.
async function tellPages(before = {}, after = {}) {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const tab of tabs) {
    if (tab.discarded || !/^(https?|file):/.test(tab.url ?? '')) continue;
    const mods = cssFor(after, tab.url);
    if (JSON.stringify(mods) === JSON.stringify(cssFor(before, tab.url))) continue;
    chrome.tabs.sendMessage(tab.id, { type: 'beedazzle-css', mods }, { frameId: 0 })?.catch?.(() => {});
  }
}

export function startPages() {
  // Without this, content scripts can read both areas. Said at every start, so it never depends on an earlier one.
  for (const area of [chrome.storage.local, chrome.storage.sync]) area?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch?.(() => {});
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type !== 'beedazzle-css' || sender?.id !== chrome.runtime.id || !sender.tab) return false;
    getMods().then((mods) => reply({ mods: cssFor(mods, sender.url ?? '') }), () => reply(null));
    return true;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.mods) tellPages(changes.mods.oldValue, changes.mods.newValue).catch(() => {});
  });
  chrome.tabs.onRemoved?.addListener((tabId) => menuTabClosed(tabId).catch(() => {}));
}
