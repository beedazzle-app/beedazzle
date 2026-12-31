// A change's CSS on the page while it is still being written (API mode): each finished rule, as soon as it is there. Only
// on the tab the request was asked on, only where the same change could be saved and would apply (actions.js mayPreview,
// the checks of a save itself), without anything that loads something (previewRules), and never any JavaScript. It goes
// once the saved change is on the page, and when the request stops, fails or begins again.
import { mayPreview, previewRules } from './actions.js';
import { written } from './work.js';

const EVERY = 400; // at most this often
const keyOf = (chat) => `preview:${chat}`;
const originHere = () => location.origin; // runs in the page
const live = new Set(); // chats with a preview of this worker

const takeAway = ({ tabId, documentId, css }) => Promise.all(css.map((text) => chrome.scripting.removeCSS({ target: { tabId, documentIds: [documentId] }, css: text }).catch(() => {}))); // gone with its page

// What an earlier worker left on a page when it was stopped.
export async function clearOldPreviews() {
  for (const [key, old] of Object.entries(await chrome.storage.session.get(null))) {
    if (!key.startsWith('preview:') || live.has(key.slice(8))) continue;
    for (const put of old) await takeAway(put);
    await chrome.storage.session.remove(key);
  }
}

/** One request's preview: `event` gets all the loop reports (agent.js onEvent), `end` when it is over. */
export function startPreview(chat, target) {
  let changes = []; // those being written or saved: { rules, seen, put: { tabId, documentId, css } }, in their order
  let shown = -Infinity, timer = null, over = false;
  let tail = Promise.resolve(); // one thing after the other, so nothing is put on a page after it was taken away
  const queue = (fn) => (tail = tail.then(fn).catch((e) => console.debug('BeeDazzle: preview', e?.message || e)));
  live.add(chat);

  const note = () => {
    const put = changes.map((c) => c.put).filter((p) => p?.css.length);
    return put.length ? chrome.storage.session.set({ [keyOf(chat)]: put }) : chrome.storage.session.remove(keyOf(chat));
  };

  async function show(change) {
    if (over || !changes.includes(change) || change.rules.length <= (change.put?.count ?? 0) || !(await mayPreview(change.input, target))) return;
    // The page as it is right now: CSS for this document can't end up on the one after it.
    const [page] = await chrome.scripting.executeScript({ target: { tabId: target.id }, func: originHere });
    if (page?.result !== new URL(target.url).origin || !page.documentId) return;
    if (change.put?.documentId !== page.documentId) change.put = { tabId: target.id, documentId: page.documentId, css: [], count: 0 };
    const { put } = change, rules = change.rules.slice(put.count);
    if (!rules.length) return;
    const css = rules.join('\n');
    put.css.push(css);
    put.count = change.rules.length;
    await note(); // first, so that a worker that stops here can still take it away
    if (over || !changes.includes(change)) return;
    await chrome.scripting.insertCSS({ target: { tabId: put.tabId, documentIds: [put.documentId] }, css });
  }

  function write(input) {
    const { css, matches } = written(input);
    let change = changes.at(-1);
    // Another one begins: the last one is whole, and waits to be saved.
    if (!change || css.length < change.seen.length || change.seen.some((text, i) => css[i] !== text)) changes.push(change = { put: null });
    Object.assign(change, { input, seen: css, rules: previewRules(css) });
    if (!matches || change.rules.length <= (change.put?.count ?? 0) || timer) return;
    timer = setTimeout(() => {
      timer = null;
      shown = Date.now();
      for (const c of [...changes]) queue(() => show(c));
    }, Math.max(0, shown + EVERY - Date.now()));
  }

  const remove = (gone) => {
    changes = changes.filter((c) => !gone.includes(c));
    return queue(async () => {
      for (const { put } of gone) if (put?.css.length) await takeAway(put);
      await note();
    });
  };

  return {
    event(ev) {
      if (over) return;
      if (ev.type === 'writing' && ev.name === 'save_mod') write(ev.input);
      // Saved, so the real one is on the page; or refused, so it won't be.
      else if (ev.type === 'tool_result' && ev.name === 'save_mod') remove(changes.slice(0, 1));
      else if (['again', 'began', 'answered'].includes(ev.type) && changes.length) remove(changes);
    },
    end() {
      if (over) return tail;
      over = true;
      clearTimeout(timer);
      return remove(changes).then(() => { live.delete(chat); });
    },
  };
}
