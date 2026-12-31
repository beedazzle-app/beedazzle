// What BeeDazzle can do in the browser: read and act on tabs, save/apply/switch off mods, and
// debug pages. Used by the side panel (Claude API mode, the mod list) and by the background
// worker (agents over the cloud or the local bridge), so nothing here touches the panel's DOM.
import { getMods, putMods, newModId, registerAll, runInTab, updateCSS, jsCode, stuckCode, undoCode, userScriptsOn } from './shared.js';
import { pageOutline, pageText, queryPage, findText } from './page-tools.js';
import { act, captureTab, consoleLog, networkLog, send as cdpSend } from './cdp.js';
import { track } from './analytics.js';
import { cleanAi } from './ai-jobs.mjs';
import { aiOffered, aiState, usesAi } from './change-ai.js';
import { hold } from './self-update.js';
import { forTab, gardenUpdate, isPackaged, packagedChange, sameChange, sameSite } from './featured-mods.js';

const J = JSON.stringify;
// Usage analytics: which kind of change on which site (its domain), never its code.
const changed = (event, mod, props = {}) => track(event, { domain: mod?.matches?.[0], ...props });
// The first change anyone saves here is counted once. (`mods`: with it in; someone who had changes before isn't new.)
async function firstSaved(mod, mods) {
  const { firstChange, modHistory = [] } = await chrome.storage.local.get(['firstChange', 'modHistory']);
  if (firstChange) return;
  await chrome.storage.local.set({ firstChange: Date.now() });
  if (Object.keys(mods).length === 1 && modHistory.length <= 1) changed('first_change_saved', mod, { kind: kindOf(mod) });
}
const kindOf = (mod) => [mod.css?.trim() && 'css', mod.js?.trim() && 'js'].filter(Boolean).join('+');
export const OUTLINE_CHARS = 40000;

// The panel asks for its own window's tab. The background worker passes 'focused' for the tab the
// user is looking at in their browser windows. It reads the full window list rather than Chrome's
// "last focused window", which can be an empty window another app or extension opened.
export async function activeTab(where = { currentWindow: true }) {
  if (where === 'focused') {
    const wins = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
    const candidates = wins.map((w) => ({ w, tab: w.tabs?.find((t) => t.active) })).filter((c) => c.tab);
    const byRecent = (a, b) => (b.tab.lastAccessed ?? 0) - (a.tab.lastAccessed ?? 0);
    return (candidates.find((c) => c.w.focused) ?? candidates.sort(byRecent)[0])?.tab;
  }
  const [tab] = await chrome.tabs.query({ active: true, ...where });
  return tab;
}

export function editable(tab) {
  let url;
  try {
    url = new URL(tab?.url);
  } catch {
    return false;
  }
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) return false;
  return url.hostname !== 'chromewebstore.google.com' && !(url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'));
}

export async function appliesTo(mod, tab) {
  try {
    return (await chrome.tabs.query({ url: mod.matches })).some((t) => t.id === tab.id);
  } catch {
    return false;
  }
}

export async function modsFor(tab) {
  const mods = Object.values(await getMods());
  const hits = await Promise.all(mods.map((m) => appliesTo(m, tab)));
  return mods.filter((_, i) => hits[i]).sort((a, b) => a.createdAt - b.createdAt);
}

export const modSummary = (m) => ({ id: m.id, name: m.name, description: m.description ?? '', matches: m.matches, enabled: m.enabled !== false, css: m.css, js: m.js, ...(m.ai ? { ai: m.ai } : {}) });

export async function applyNow(mod, tab) {
  const errors = [];
  if (userScriptsOn()) await runInTab(tab.id, undoCode(mod.id));
  const origin = mod.featuredKey ? new URL(mod.matches[0]).origin : null;
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: updateCSS, args: [mod.id, mod.css || '', origin] }); }
  catch (e) { errors.push(`CSS: ${e.message}`); }
  if (mod.js.trim()) {
    const r = await runInTab(tab.id, jsCode(mod));
    if (!r.ok) errors.push(`JS: ${r.error}`);
  }
  return errors;
}

// Puts a change that was just installed, or came from another computer, on the pages that are open. It never
// reloads a page, which could lose what is being typed into it: what the JavaScript running there can't undo
// goes at the next load, and until then its new version isn't started beside it.
export const showOnOpenPages = (before, after) => hold(() => showOn(before, after));
async function showOn(before, after) {
  const on = after && after.enabled !== false;
  const was = before && before.enabled !== false;
  if (on && was && before.css === after.css && before.js === after.js && J(before.ai ?? null) === J(after.ai ?? null) && J(before.matches) === J(after.matches)) return;
  const tabsOf = (m) => chrome.tabs.query({ url: m.matches, discarded: false }).catch(() => []);
  const ran = was && before.js?.trim() && userScriptsOn();
  const now = on ? await tabsOf(after) : [];
  if (ran) for (const t of await tabsOf(before)) if (!now.some((x) => x.id === t.id)) await runInTab(t.id, undoCode(before.id));
  // All at once: a change's JavaScript may wait on its page for as long as it likes.
  await Promise.all(now.map(async (t) => {
    const stuck = ran && (await runInTab(t.id, stuckCode(before.id))).stuck;
    await applyNow(stuck ? { ...after, js: '' } : after, t);
  }));
}

// All packaged changes register cleanup. Stop them in place so switching off
// Record room leaves Spotify playing. For other scripts, keep the reload.
export async function takeOff(mod) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: mod.matches });
  } catch {}
  const clean = mod.featuredKey && mod.js.trim() && userScriptsOn() && await isPackaged(mod, mod.featuredKey);
  for (const t of tabs) {
    if (clean && (await runInTab(t.id, undoCode(mod.id))).ok) continue;
    if (mod.js.trim()) chrome.tabs.reload(t.id);
    else await chrome.scripting.executeScript({ target: { tabId: t.id }, func: updateCSS, args: [mod.id, ''] }).catch(() => {});
  }
}

// What a save of an existing change leaves out stays as it was; only "" takes code away, and what the code asked of AI with it.
// `kept`: the code that was left out and is still there.
const CODE = { css: 'CSS', js: 'JavaScript' };
function fillIn(input, old) {
  if (!old) return { input, kept: [] };
  const gone = typeof input.js === 'string' && !input.js.trim() && input.ai == null;
  return {
    input: { ...input, css: input.css ?? old.css, js: input.js ?? old.js, ...(gone ? { ai: [] } : {}) },
    kept: Object.keys(CODE).filter((k) => input[k] == null && old[k]?.trim()),
  };
}
const keptNote = (kept) => (kept.length ? { kept: `Kept its ${kept.map((k) => CODE[k]).join(' and ')}, which you left out. Send ${kept.map((k) => `${k}: ""`).join(' or ')} to remove it.` } : {});

export async function saveMod(input, tab, options) {
  return navigator.locks.request('beedazzle-mod-edit', () => saveModLocked(input, tab, null, options));
}

// ---------- requests answered by a cloud model with the page in its prompt (background.js, API mode) ----------
// Such a request works on the site the person asked about and nothing else: the tab must still be there, only that page's changes can be edited or
// deleted, and a change that runs code, or loads something, on other sites too is saved switched off, for the person to turn on.

// Those patterns, for the host in the tab alone; null when one is for another site. A wide one (`*.wikipedia.org` on
// en.wikipedia.org) becomes the host's own, and other hosts under it (m.example.com on www.example.com) are left out.
// Only the exact host counts: nothing here can tell example.com, one site, from github.io, a different one per name.
function hereOnly(matches, url) {
  const { protocol, hostname, port } = new URL(url), base = hostname.replace(/^www\./, '');
  if (protocol === 'file:') return matches.every((p) => p === url.split(/[?#]/)[0] && !p.includes('*')) ? matches : null;
  const kept = new Set();
  for (const p of matches) {
    const m = /^(\*|https?):\/\/(\*\.)?(\[[^\]]*\]|[^/*:]+)(:\d+)?(\/.*)$/i.exec(String(p).trim());
    if (!m) return null;
    const [, scheme, wide, name, at = '', path] = m, host = name.toLowerCase();
    if (host === hostname || (wide && hostname.endsWith(`.${host}`))) {
      if (at && at !== `:${port}`) return null;
      // A page that came over http, which others on the network can write, gets nothing for https.
      kept.add(`${wide || protocol === 'http:' ? protocol.slice(0, -1) : scheme.toLowerCase()}://${hostname}${at}${path}`);
    } else if (host !== base && !host.endsWith(`.${base}`)) return null;
  }
  return kept.size ? [...kept] : null;
}
// CSS that can call another server (a picture or a sheet from an address), however it is spelled. A picture written into
// the CSS itself (data:) or one in the page (#) doesn't; image-set can list several, so it always counts.
const spelledOut = (css) => String(css ?? '').replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|\s)?|([^]))/gi, (_, hex, char) => {
  const code = parseInt(hex, 16), c = char ?? (code <= 0x10ffff ? String.fromCodePoint(code) : '');
  return /^[\w-]$/.test(c) ? c : '\\';
});
const callsOut = (css) => /@import|image-set\(|(?:url|src)\((?![ \t\r\n\f]*["']?[ \t]*(?:data:|#))/i.test(spelledOut(css));

// What such a request may do here: { refused } or { tab, args, off }, with a change's `matches` cut to what it may have;
// `off`: it is only saved switched off.
async function pinned(name, input, target) {
  const refused = (content) => ({ refused: { content, isError: true } });
  const tab = await chrome.tabs.get(target.id).catch(() => null);
  if (!editable(tab) || new URL(tab.url).origin !== new URL(target.url).origin) return refused('The tab has gone to another site since the request. Tell the user, and stop.');
  const { tab_id, ...sent } = input;
  const old = sent.id != null && ['save_mod', 'delete_mod'].includes(name) ? (await modsFor(tab)).find((m) => m.id === sent.id) : null;
  if (old === undefined) return refused(`No change on this page has id "${sent.id}".`);
  if (name !== 'save_mod') return { tab, args: sent, off: false };
  // The whole change is checked, with the code it keeps.
  const { input: args, kept: stays } = fillIn(sent, old);
  // A look that loads nothing goes wherever it was asked for. Code, or CSS that loads something, is for this host.
  const kept = Array.isArray(args.matches) && (args.js?.trim() || callsOut(args.css)) ? hereOnly(args.matches, tab.url) : args.matches;
  if (kept) args.matches = kept;
  return { tab, args, off: !kept, stays };
}

export async function pinnedTool(name, input, target) {
  const { refused, tab, args, off, stays } = await pinned(name, input, target);
  if (refused) return refused;
  if (name !== 'save_mod') return execTool(name, args, tab);
  const saved = await saveMod(args, tab, { off, stays });
  if (saved.isError || String(args.matches) === String(input.matches)) return saved;
  return { ...saved, content: J({ ...JSON.parse(saved.content), savedFor: args.matches }) };
}

// Whether a change that is still being written may show on its page already (preview.js): where it could be saved,
// switched on, and would apply.
export async function mayPreview(input, target) {
  if (!Array.isArray(input.matches) || !input.matches.length) return false;
  const { refused, tab, args, off } = await pinned('save_mod', input, target);
  return !refused && !off && appliesTo(args, tab);
}
// The rules of it that may: nothing that calls another server, and no at-rule but these, inside another one either.
const SHOWN = new Set(['media', 'supports', 'container', 'layer', 'keyframes']);
export const previewRules = (blocks) => {
  const rules = blocks.filter((b) => !callsOut(b) && [...spelledOut(b).matchAll(/@([\w-]*)/g)].every(([, at]) => SHOWN.has(at.toLowerCase())));
  return callsOut(rules.join('\n')) ? [] : rules;
};

// Invoked only by the two extension panels. The key selects packaged assets,
// never caller-supplied paths, match patterns, or code. Loading may take long
// enough for the user to switch tabs, so re-check inside the shared edit lock.
export async function addFeatured(key, tab, updateId) {
  const item = forTab(tab).find((entry) => entry.key === key);
  if (!item) throw new Error('This change is unavailable on this site.');
  const input = await packagedChange(key);
  const result = await navigator.locks.request('beedazzle-mod-edit', async () => {
    if (!updateId) return saveModLocked(input, tab, key);
    // Re-read under the edit lock. Another window might have edited this
    // copy, changed its switch or installed a second copy since rendering.
    if (await gardenUpdate(key, Object.values(await getMods()), input) !== updateId)
      throw new Error('The saved copy changed. Reopen the site menu to check it.');
    return saveModLocked({ ...input, id: updateId }, tab, key);
  });
  if (result.isError) {
    let reason = result.content;
    try { reason = JSON.parse(reason).errors?.join(' ') || reason; } catch {}
    throw new Error(reason);
  }
  return JSON.parse(result.content);
}
async function remember(before, after) {
  const { modHistory = [] } = await chrome.storage.local.get('modHistory');
  await chrome.storage.local.set({ modHistory: [...modHistory, { before, after }].slice(-30) });
}
// `stays`: the code pinned() filled in already, for the answer.
async function saveModLocked(sent, tab, addedKey, { off = false, stays = [] } = {}) {
  const mods = await getMods();
  const existing = sent.id ? mods[sent.id] : null;
  if (sent.id && !existing) return { content: `No saved mod has id "${sent.id}". Leave out id to create a new mod.`, isError: true };
  const { input, kept } = fillIn(sent, existing);
  const note = keptNote([...stays, ...kept]);
  if (!input.name?.trim() || !Array.isArray(input.matches) || !input.matches.length) return { content: 'A name and at least one site match are required.', isError: true };
  // The desktop's existing save_mod command sends the first-party source
  // without a key. Keep the same provenance and avoid double installation.
  let key = addedKey || (existing?.featuredKey && sameSite(existing, input) ? existing.featuredKey : null);
  if (!key && !existing) {
    const item = forTab(tab).find((entry) => entry.name === input.name && input.matches[0] === 'https://' + entry.host + '/*');
    if (item && await isPackaged(input, item.key)) key = item.key;
  }
  if (key && !existing) {
    const saved = Object.values(mods).find((m) => (m.featuredKey === key && sameSite(m, input)) || sameChange(m, input));
    if (saved) {
      if (saved.source?.removed || saved.enabled === false || !sameChange(saved, input))
        return { isError: true, content: 'A saved copy already exists. Check its switch or edits in your site menu.' };
      return { content: J({ id: saved.id, saved: true, alreadyInstalled: true, ranOnCurrentTab: false }) };
    }
    if (Object.values(mods).some((m) => sameSite(m, input) && m.name === input.name))
      return { isError: true, content: 'A different change already has this name. Rename or remove that copy first.' };
  }
  if (input.js?.trim() && !userScriptsOn()) return { content: 'Turn on Allow User Scripts in Chrome → Extensions → BeeDazzle → Details to save JavaScript. CSS works without it.', isError: true, needScripts: true };
  // Left out on a revision: the change keeps its AI instructions. An empty list takes them away.
  const { ai, error: aiError } = cleanAi(input.ai === undefined || input.ai === null ? existing?.ai : input.ai);
  if (aiError) return { content: aiError, isError: true };
  if (ai && !/\baskAI\s*\(/.test(input.js ?? '')) return { content: 'ai is set but js never calls askAI(name, text). Call it, or pass ai: [] to take the AI out.', isError: true };
  if (!ai && /\bawait\s+askAI\s*\(/.test(input.js ?? '')) return { content: 'js calls askAI, so say in ai what it asks: [{ name, does: "sort" or "write", instructions, ... }].', isError: true };
  const now = Date.now();
  const mod = {
    id: existing?.id ?? newModId(),
    name: input.name.trim(),
    description: String(input.description ?? existing?.description ?? '').trim().slice(0, 300),
    matches: input.matches.map((m) => m.trim()),
    css: input.css ?? '',
    js: input.js ?? '',
    ...(ai ? { ai } : {}),
    enabled: !off,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...(key ? { featuredKey: key } : {}),
    // A mod from the hub (hub.js) stays someone else's, now changed here.
    ...(existing?.source ? { source: { ...existing.source, edited: true } } : {}),
  };
  if (existing?.source?.removed) return { content: 'BeeDazzle took this mod down from the hub, so it stays off. Remove it, or save your change as a new mod (leave out id).', isError: true };
  if (!mod.css.trim() && !mod.js.trim()) return { content: 'Give css, js, or both.', isError: true };
  let here;
  try {
    here = (await chrome.tabs.query({ url: mod.matches })).some((t) => t.id === tab?.id);
  } catch (e) {
    return { content: `Invalid match pattern: ${e?.message || e}`, isError: true };
  }
  if (off) {
    mods[mod.id] = mod;
    await putMods(mods);
    await registerAll();
    if (existing && existing.enabled !== false) await takeOff(existing);
    await remember(existing, mod);
    changed('mod_saved', mod, { kind: kindOf(mod), new: !existing });
    await firstSaved(mod, mods);
    return { content: J({ id: mod.id, saved: true, on: false, ranOnCurrentTab: false, ...note, note: 'Saved, switched off: it runs code on other sites than this one, so the user turns it on. Tell them to check it and press its switch in the BeeDazzle panel, or save it for this site only.' }) };
  }
  if (addedKey && (!here || !isCurrentSite(await activeTab(), tab, addedKey)))
    return { isError: true, content: 'The selected tab changed. Open the site menu and try again.' };
  mods[mod.id] = mod;
  await putMods(mods);
  const registerErrors = await registerAll();
  if (registerErrors.length && mod.js.trim()) {
    if (existing) mods[mod.id] = existing; else delete mods[mod.id];
    await putMods(mods); await registerAll();
    return { content: `Change was not saved: ${registerErrors.join('; ')}`, isError: true };
  }
  if (!here) {
    await remember(existing, mod);
    changed('mod_saved', mod, { kind: kindOf(mod), new: !existing });
    await firstSaved(mod, mods);
    return { content: J({ id: mod.id, saved: true, ranOnCurrentTab: false, ...note, note: 'The tab does not match these patterns, so nothing changed on it yet.' }) };
  }
  const errors = await applyNow(mod, tab);
  if (errors.length) {
    if (existing) mods[mod.id] = existing; else delete mods[mod.id];
    await putMods(mods); await registerAll();
    if (existing?.enabled !== false && existing) await applyNow(existing, tab); else await takeOff(mod);
    return { content: J({ saved: false, rolledBack: true, errors }), isError: true };
  }
  await remember(existing, mod);
  changed('mod_saved', mod, { kind: kindOf(mod), new: !existing });
  await firstSaved(mod, mods);
  return { content: J({ id: mod.id, saved: true, ranOnCurrentTab: true, errors: [], ...note, ...(await aiNote(mod)) }) };
}

// What the agent should know about a change that uses AI: until the person allows it, askAI answers null.
async function aiNote(mod) {
  if (!usesAi(mod)) return {};
  if (!(await aiOffered())) return { ai: 'AI inside changes isn\'t turned on at BeeDazzle yet, so askAI answers null and the page stays as it is.' };
  if ((await aiState(mod)) === 'yes') return {};
  return { ai: 'Not allowed yet, so askAI answers null and the page stays as it is. BeeDazzle asks the user in a window of its own the first time the change asks; tell them to press Allow there (or on the change in the BeeDazzle panel). The change then runs again by itself.' };
}

function isCurrentSite(active, tab, key) {
  return active?.id === tab.id && forTab(active).some((item) => item.key === key);
}

export async function undoLatest(tab) {
  return navigator.locks.request('beedazzle-mod-edit', async () => {
    const { modHistory = [] } = await chrome.storage.local.get('modHistory');
    let index = -1;
    for (let i = modHistory.length - 1; i >= 0; i--) if (await appliesTo(modHistory[i].after || modHistory[i].before, tab)) { index = i; break; }
    if (index < 0) return { content: 'No changes to undo on this site.', isError: true };
    const { before, after } = modHistory[index];
    const mods = await getMods();
    if (before) mods[before.id] = before; else delete mods[after.id];
    await putMods(mods); await registerAll();
    if (after) await takeOff(after);
    if (before?.enabled !== false && before) await applyNow(before, tab);
    modHistory.splice(index, 1); await chrome.storage.local.set({ modHistory });
    changed('mod_undone', after || before);
    return { content: 'Undid the last change on this site.' };
  });
}

export async function deleteMod(id) {
  return navigator.locks.request('beedazzle-mod-edit', () => deleteModLocked(id));
}
async function deleteModLocked(id) {
  const mods = await getMods();
  const mod = mods[id];
  if (!mod) return { content: `No saved mod has id "${id}".`, isError: true };
  delete mods[id];
  await putMods(mods);
  await registerAll();
  await takeOff(mod);
  await remember(mod, null);
  changed('mod_deleted', mod);
  return { content: J({ deleted: id, name: mod.name }) };
}

export async function setEnabled(id, enabled, tab) {
  return navigator.locks.request('beedazzle-mod-edit', async () => {
    const mods = await getMods(), before = mods[id];
    if (!before) return null;
    if (enabled && before.source?.removed) throw new Error('BeeDazzle took this mod down from the hub, so it stays off. You can delete it.');
    if (enabled && before.js?.trim() && !userScriptsOn()) throw new Error('Turn on Allow User Scripts first: this change uses JavaScript.');
    const mod = { ...before, enabled, updatedAt: Date.now() };
    mods[id] = mod; await putMods(mods);
    const registrationErrors = await registerAll();
    const errors = mod.js?.trim() ? registrationErrors : [];
    if (enabled && tab && await appliesTo(mod, tab)) errors.push(...await applyNow(mod, tab));
    if (enabled && errors.length) {
      mods[id] = before; await putMods(mods); await registerAll(); await takeOff(mod);
      throw new Error(errors.join('; '));
    }
    if (!enabled) await takeOff(mod);
    await remember(before, mod);
    changed('mod_toggled', mod, { on: enabled });
    return mod;
  });
}

const inPage = async (tab, func, ...args) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;

// A page can't close the <page> it is quoted in, or write a <request> of its own.
export const quoted = (text) => String(text ?? '').replace(/<(?=\/?(?:page|request|earlier_in_this_chat|saved_mods_for_this_page|errors_since_last_message)\b)/gi, '&lt;');

export async function readPage(tab, { mode = 'outline', selector, max_chars: max = OUTLINE_CHARS } = {}) {
  if (mode === 'text') {
    const p = await inPage(tab, pageText, max, selector ?? null);
    if (!p) throw new Error('The page did not answer (it may be loading or navigating).');
    if (p.error) throw new Error(p.error);
    return `<page url=${J(p.url)} title=${quoted(J(p.title))}>\n${quoted(p.text)}${p.truncated ? `\n(cut at ${max} characters)` : ''}\n</page>`;
  }
  const p = await inPage(tab, pageOutline, max, selector ?? null);
  if (!p) throw new Error('The page did not answer (it may be loading or navigating).');
  if (p.error) throw new Error(p.error);
  const cut = p.truncated ? `\n(outline cut at ${max.toLocaleString()} characters; scope it with selector, or use query_page / find)` : '';
  return `<page url=${J(p.url)} title=${quoted(J(p.title))}>\n${quoted(p.outline)}${cut}\n</page>`;
}

// Waits for a tab to finish loading (or gives up after `ms`).
export function loaded(tabId, ms = 15000) {
  return new Promise((resolve) => {
    const done = () => {
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      chrome.tabs.get(tabId).then(resolve, () => resolve(null));
    };
    const listener = (id, info) => id === tabId && info.status === 'complete' && done();
    const timer = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// Page tools: the ones that act on one tab.
export async function execTool(name, input, tab) {
  switch (name) {
    case 'delete_mod': return deleteMod(input.id);
    case 'toggle_mod': {
      const mod = await setEnabled(input.id, input.enabled, tab);
      return mod ? { content: J({ id: mod.id, enabled: mod.enabled }) } : { content: 'Mod not found.', isError: true };
    }
    case 'get_page':
      try {
        return { content: await readPage(tab, input) };
      } catch (e) {
        return { content: e.message, isError: true };
      }
    case 'query_page': {
      const result = (await inPage(tab, queryPage, input.selector, input.limit ?? 5)) ?? { error: 'The page did not answer (it may be loading or navigating).' };
      return { content: J(result), isError: !!result.error };
    }
    case 'find': {
      const result = (await inPage(tab, findText, input.text, input.limit ?? 10)) ?? { error: 'The page did not answer.' };
      return { content: J(result), isError: !!result.error };
    }
    case 'screenshot': {
      const data = await captureTab(tab, input);
      return { content: `Screenshot of ${tab.title} (${tab.url})${input.full_page ? ', full page' : ''}`, image: { mimeType: 'image/jpeg', data } };
    }
    case 'act':
      return act(tab, input.steps);
    case 'run_js':
      return runJs(tab, input.code, input.world);
    case 'reload_tab':
      await chrome.tabs.reload(tab.id, { bypassCache: !!input.bypass_cache });
      await loaded(tab.id);
      return { content: J({ reloaded: tab.id }) };
    case 'network_log':
      return networkLog(tab.id, input);
    case 'console_log':
      return consoleLog(tab.id, input);
    case 'cdp': {
      const result = await cdpSend(tab.id, input.method, input.params ?? {});
      let text = J(result ?? {});
      if (text.length > 200000) text = text.slice(0, 200000) + '…(cut)';
      return { content: text };
    }
    case 'save_mod':
      return saveMod(input, tab);
    case 'list_mods': {
      const mods = input.all ? Object.values(await getMods()) : await modsFor(tab);
      return { content: J(mods.map(modSummary)) };
    }
  }
  return { content: `Unknown tool ${name}`, isError: true };
}

// ---------- whole-browser tools ----------

const tabSummary = (t) => ({ id: t.id, windowId: t.windowId, active: t.active, title: t.title, url: t.url ?? t.pendingUrl, lastAccessed: t.lastAccessed ? new Date(t.lastAccessed).toISOString() : undefined });

// Tools that don't need a page. Return null for names they don't handle.
export async function browserTool(name, input) {
  switch (name) {
    case 'list_tabs': {
      const wins = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
      const current = await activeTab('focused');
      return {
        content: J({
          currentTabId: current?.id ?? null,
          windows: wins.map((w) => ({ id: w.id, focused: w.focused, state: w.state, tabs: (w.tabs ?? []).map(tabSummary) })),
        }),
      };
    }
    case 'open_tab': {
      const tab = await chrome.tabs.create({ url: input.url, active: input.active !== false });
      return { content: J(tabSummary((await loaded(tab.id)) ?? tab)) };
    }
    case 'navigate': {
      const target = input.tab_id ?? (await activeTab('focused'))?.id;
      if (target == null) return { content: 'No tab to navigate.', isError: true };
      const wait = loaded(target);
      if (input.url === 'back') await chrome.tabs.goBack(target);
      else if (input.url === 'forward') await chrome.tabs.goForward(target);
      else await chrome.tabs.update(target, { url: input.url });
      return { content: J(tabSummary((await wait) ?? { id: target })) };
    }
    case 'activate_tab': {
      const tab = await chrome.tabs.update(input.tab_id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return { content: J(tabSummary(tab)) };
    }
    case 'close_tab':
      await chrome.tabs.remove(input.tab_id);
      return { content: J({ closed: input.tab_id }) };
    case 'delete_mod':
      return deleteMod(input.id);
    case 'toggle_mod': {
      const tab = await activeTab('focused');
      const mod = await setEnabled(input.id, input.enabled, tab);
      return mod ? { content: J({ id: mod.id, name: mod.name, enabled: mod.enabled }) } : { content: `No saved mod has id "${input.id}".`, isError: true };
    }
    case 'cookies': {
      const list = await chrome.cookies.getAll({ url: input.url });
      return {
        content: J(list.map((c) => ({
          name: c.name, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
          expires: c.expirationDate ? new Date(c.expirationDate * 1000).toISOString() : 'session', ...(input.include_values ? { value: c.value } : {}),
        }))),
      };
    }
  }
  return null;
}

// Runs JavaScript in a tab and returns what it returns (as JSON). `code` is the body of an
// async function. world 'main' sees the page's own JS; the default isolated world sees the DOM only.
export async function runJs(tab, code, world) {
  const wrapped = `(async () => {\n${code}\n})().then(
  (v) => { try { return { ok: true, value: v === undefined ? null : JSON.parse(JSON.stringify(v)) }; } catch { return { ok: true, value: String(v) }; } },
  (e) => ({ ok: false, error: String((e && e.stack) || e) }))`;
  const r = await runInTab(tab.id, wrapped, world === 'main' ? 'MAIN' : 'USER_SCRIPT');
  if (!r.ok) return { content: r.error ?? 'The script failed.', isError: true };
  let text = J(r.value ?? null);
  if (text.length > 100000) text = text.slice(0, 100000) + `…(cut at 100,000 of ${text.length} characters)`;
  return { content: text };
}

// ---------- short descriptions of tool calls for the chat ----------

const LABELS = {
  query_page: (i) => [`Looking at ${i.selector}`, `Looked at ${i.selector}`],
  find: (i) => [`Finding “${i.text}”`, `Found “${i.text}”`],
  get_page: () => ['Reading the page', 'Read the page'],
  list_mods: () => ['Checking saved changes', 'Checked saved changes'],
  list_tabs: () => ['Looking at your tabs', 'Looked at your tabs'],
  open_tab: (i) => [`Opening ${i.url}`, `Opened ${i.url}`],
  navigate: (i) => [`Going to ${i.url}`, `Went to ${i.url}`],
  activate_tab: () => ['Switching tabs', 'Switched tabs'],
  close_tab: () => ['Closing a tab', 'Closed a tab'],
  reload_tab: () => ['Reloading the page', 'Reloaded the page'],
  run_js: () => ['Running JavaScript on the page', 'Ran JavaScript on the page'],
  screenshot: () => ['Taking a screenshot', 'Took a screenshot'],
  act: (i) => [`Doing ${i.steps?.length ?? 0} step${i.steps?.length === 1 ? '' : 's'} on the page`, `Did ${i.steps?.length ?? 0} step${i.steps?.length === 1 ? '' : 's'} on the page`],
  network_log: () => ['Reading network requests', 'Read network requests'],
  console_log: () => ['Reading the console', 'Read the console'],
  cdp: (i) => [`Running ${i.method}`, `Ran ${i.method}`],
  cookies: () => ['Reading cookies', 'Read cookies'],
  toggle_mod: (i) => [i.enabled ? 'Turning a change on' : 'Turning a change off', i.enabled ? 'Turned a change on' : 'Turned a change off'],
  delete_mod: () => ['Deleting a change', 'Deleted a change'],
};

export function describeTool(name, input) {
  if (name === 'save_mod') return `Applying “${input.name}”`;
  return (LABELS[name]?.(input) ?? [name])[0];
}

export function describeResult(name, input, content, isError) {
  let data = {};
  try {
    data = JSON.parse(content);
  } catch {}
  if (name === 'save_mod') {
    if (!isError && data.on === false) return `Saved “${input.name}”, switched off: it runs on other sites too. Turn it on when you have checked it.`;
    if (!isError) return data.ranOnCurrentTab === false ? `Saved “${input.name}” (doesn't apply to this page)` : `Applied “${input.name}”`;
    const why = data.errors?.[0] ?? content;
    return `“${input.name}” hit an error: ${String(why).split('\n')[0]}`;
  }
  if (isError) return `${describeTool(name, input)} failed: ${String(data.error ?? content).split('\n')[0].slice(0, 160)}`;
  if (name === 'query_page' || name === 'find') return `${LABELS[name](input)[1]} (${data.count ?? 0})`;
  if (name === 'list_mods') return `Checked saved changes (${Array.isArray(data) ? data.length : 0})`;
  if (name === 'delete_mod') return `Deleted “${data.name ?? 'change'}”`;
  return (LABELS[name]?.(input) ?? [name, name])[1];
}

