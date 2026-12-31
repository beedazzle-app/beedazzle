// The extension installs its own updates. Chrome puts a new version in only while the extension's worker is stopped,
// and ours never stops, so an update would wait for the next browser restart. Once Chrome says that one is ready, this
// looks for a moment when nothing of ours is going on and reloads the extension, which installs it.
//
// A reload closes every page of the extension (with what is typed there), empties session storage, and leaves the
// JavaScript of changes running on open pages where nothing can stop it any more. So: when in doubt, wait. An update that
// never finds its moment goes in at the next restart. `reasonToWait` holds the rules and knows nothing of Chrome;
// background.js says what it keeps in memory. Something new that a reload would lose needs a rule there.
import { getMods } from './shared.js';

const MINUTE = 60 * 1000;
export const QUIET_MS = 2 * MINUTE; // an agent may be between two steps
export const AGENT_QUIET_MS = 10 * MINUTE; // agents over the cloud and the local bridge never say that they are done
export const FIRST_TRY_MS = 5 * MINUTE; // how long a first request waits for its page (background.js, runFirstTry)
export const SCRIPTS_MS = 60 * MINUTE; // how long a request waits for Chrome's Allow User Scripts (background.js)
const EDIT_LOCK = 'beedazzle-mod-edit';
const VERSION = () => chrome.runtime.getManifest().version;

// ---------- what is going on ----------

let running = 0;
let lastUsed = Date.now(); // a worker that has just started doesn't know what went on before it

/** Counts work (a promise, or a function that starts it) that a reload would cut off. Gives back what it gives. */
export async function hold(work) {
  running += 1;
  try {
    return await (typeof work === 'function' ? work() : work);
  } finally {
    running -= 1;
  }
}
/** Something was asked, answered, done by an agent or installed just now. */
export const used = () => { lastUsed = Date.now(); };
/** Both: work that is part of a request. */
export function using(work) {
  used();
  return hold(work).finally(used);
}

// ---------- the rules ----------

const byAgents = (mode) => mode === 'cloud' || mode === 'local';

/** The first reason not to reload now, or null. `f`: memory() and look()'s findings, below. */
export function reasonToWait(f) {
  const { now, session } = f;
  const quiet = now - f.lastUsed;
  if (f.pages || f.panels) return 'a page of the extension is open';
  if (f.menus) return 'the menu is open on a page';
  // The last request of an agent that never answers ends here, for this question only.
  if (f.runs || f.busy || f.opening || f.requests.some((r) => !byAgents(r.key) || now - Math.max(r.started, f.lastUsed) < AGENT_QUIET_MS)) return 'a request is being worked on';
  if (f.sent) return 'a request is on its way, or its answer';
  if (f.running) return 'something is being done';
  if (quiet < (byAgents(f.mode) ? AGENT_QUIET_MS : QUIET_MS)) return 'it was used a moment ago';
  if (f.scripts) return 'a change with JavaScript is on an open page';
  if (f.debugging) return 'the debugger is on a tab';
  if (f.linking || session.signIn?.until > now) return 'someone is signing in';
  if (f.installing) return 'a mod is being installed';
  if (f.asking) return 'a change is asking AI, or its answer is being kept';
  if (session.firstTry && now - session.firstTry.at < FIRST_TRY_MS) return 'a first request waits for its page';
  if (Object.values(session.scriptsWanted ?? {}).some((w) => now - w.at < SCRIPTS_MS)) return 'a request waits for Allow User Scripts';
  if (f.switchShown) return 'Chrome’s switch is being shown';
  if (Object.keys(session).some((k) => k.startsWith('preview:'))) return 'a preview is on a page';
  if (f.locked) return 'something is being saved';
  return null;
}
// Over in a moment, so worth another look before the next alarm (which starts a sync, and a question to the app).
const SHORT = new Set(['something is being done', 'something is being saved']);

// The whole site of a change's pattern: a page can change its address without loading, and what runs there goes on.
const wholeSite = (pattern) => pattern.replace(/^([^:]+:\/\/[^/]*)\/.*$/, '$1/*');

/** Whether a change's JavaScript may be running on an open page. */
async function scriptsOnPages() {
  const patterns = Object.values(await getMods()).filter((m) => m.enabled !== false && m.js?.trim()).flatMap((m) => m.matches ?? []);
  if (!patterns.length) return false;
  return (await chrome.tabs.query({ url: [...new Set(patterns.map(wholeSite))], discarded: false })).length > 0;
}

// Everything that has to be asked for. What throws here means that nobody knows: no reload.
async function findings() {
  const session = await chrome.storage.session.get(null);
  const scripts = await scriptsOnPages();
  const switchShown = session.scriptsTab != null && !!(await chrome.tabs.get(session.scriptsTab).catch(() => null));
  const { held = [], pending = [] } = await navigator.locks.query();
  const others = [...held.filter((l) => l.name !== EDIT_LOCK), ...pending].filter((l) => l.name.startsWith('beedazzle-'));
  // Chrome closes a page of the extension that it put to sleep too, and that one has no context.
  const own = chrome.runtime.getURL('');
  const tabs = (await chrome.tabs.query({})).filter((t) => [t.url, t.pendingUrl].some((u) => u?.startsWith(own)));
  const contexts = (await chrome.runtime.getContexts({})).filter((c) => c.contextType !== 'BACKGROUND');
  return { session, scripts, switchShown, locked: others.length > 0, pages: tabs.length + contexts.length };
}

// ---------- the update ----------

let memory = () => ({});
const reason = (found) => {
  const now = Date.now();
  return reasonToWait({ ...memory(now), ...found, now, running, lastUsed });
};

// With the lock of every save held: nothing is being saved, and nothing starts.
async function reloadIfQuiet(to) {
  const first = reason(await findings());
  if (first) return first;
  return navigator.locks.request(EDIT_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return 'something is being saved';
    // What the next version is told (comeBack). Written before the last look, so that nothing comes after that one.
    const { unread = 0, aiAsked = [], runChat, runStarted } = await chrome.storage.session.get(['unread', 'aiAsked', 'runChat', 'runStarted']);
    await chrome.storage.local.set({ selfUpdate: { from: VERSION(), to, at: Date.now(), session: { unread, aiAsked, ...(runChat ? { runChat, runStarted } : {}) } } });
    let why = 'nobody knows';
    try {
      const found = await findings();
      why = reason(found); // no await between this and the reload
      if (!why) chrome.runtime.reload();
    } finally {
      if (why) await chrome.storage.local.remove('selfUpdate');
    }
    // This worker ends within moments; until then nothing is saved.
    if (!why) await new Promise((r) => setTimeout(r, 5000));
    return why;
  });
}

let looking = false;
async function look() {
  if (looking) return;
  looking = true;
  try {
    const { updateReady } = await chrome.storage.session.get('updateReady');
    if (!updateReady) return;
    // A reload that didn't bring this version isn't tried again.
    if ((await chrome.storage.local.get('selfUpdateFailed')).selfUpdateFailed === updateReady) return;
    for (let i = 0; i < 4; i++) {
      const why = await reloadIfQuiet(updateReady);
      if (!SHORT.has(why)) return;
      await new Promise((r) => setTimeout(r, 1500));
    }
  } catch (e) {
    console.debug('BeeDazzle: update', e?.message || e);
  } finally {
    looking = false;
  }
}

/** `inMemory(now)`: what background.js keeps, as `reasonToWait` reads it. Looks at once, then with the 30-second alarm. */
export function startSelfUpdate(inMemory) {
  memory = inMemory;
  // Chrome says it once for each version, so it is kept.
  chrome.runtime.onUpdateAvailable?.addListener(({ version }) => {
    chrome.storage.session.set({ updateReady: version }).then(look, () => {});
  });
  chrome.alarms.onAlarm.addListener(look);
}

// ---------- after it ----------

/** The first thing a new worker does: gives back what the reload took. True when the extension updated itself. */
export async function comeBack() {
  const { selfUpdate: was } = await chrome.storage.local.get('selfUpdate');
  if (!was) return false;
  const came = was.from !== VERSION();
  await chrome.storage.local.remove(came ? ['selfUpdate', 'selfUpdateFailed'] : 'selfUpdate');
  if (!came) await chrome.storage.local.set({ selfUpdateFailed: was.to });
  // Not into another run of the browser.
  if (Date.now() - was.at < 5 * MINUTE) {
    const { unread = 0, aiAsked = [], runChat } = await chrome.storage.session.get(['unread', 'aiAsked', 'runChat']);
    const { unread: before = 0, aiAsked: asked = [], ...run } = was.session ?? {};
    await chrome.storage.session.set({ unread: unread + before, aiAsked: [...new Set([...asked, ...aiAsked])], ...(runChat ? {} : run) });
  }
  return came;
}

/** Puts the new css-runtime.js on the pages that are open: the one the last version left there has stopped. */
export async function renewPages() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file:///*'], discarded: false });
  await Promise.all(tabs.map((t) => chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['css-runtime.js'] }).catch(() => {})));
}
