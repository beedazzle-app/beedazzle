// AI inside changes: a change's JavaScript calls `await askAI('name', text)` (shared.js puts it in) and
// the background answers here, from the instruction saved in the change (ai-jobs.mjs), through BeeDazzle's
// server. The page's code picks only which of its own instructions and which text; it gets back a label,
// a short text, or null: leave the page as it is.
//
// - Nothing is sent until the person allowed this change to use AI on its sites, in BeeDazzle's own window
//   (ai-allow.html), which opens once per change. The hub's install window (hub-install.html) shows the same and
//   allows it; a mod installed with one click, without that window, asks here.
// - An answer is kept in this browser (local storage `aiAnswers:<change>`, by a hash of the instruction and
//   the text, never the text), so the same post is asked about once however often the page draws it.
// - Texts asked for at about the same time go together, and each answer goes back as soon as it is there.
import { AI_LIMITS } from './ai-jobs.mjs';
import { loadBalance } from './credits.js';
import { getMods } from './shared.js';
import { hold } from './self-update.js';

const DEFAULT_API = 'https://api.beedazzle.app';
const TOKEN = /^bd_(desktop|browser)_[A-Za-z0-9]+$/;
const J = JSON.stringify;
const KEPT = 3000; // answers kept for a change; the oldest go first
const GATHER_MS = 60; // how long the first text waits for others to go with it
const AT_ONCE = 4; // requests running at the same time
// A change that asks about new words without end (a clock, a counter) would use up the month in an hour.
const PER_MINUTE = 200;
const PER_DAY = 2000;
const answersKey = (id) => `aiAnswers:${id}`;

export const usesAi = (mod) => !!mod?.ai?.length && !!mod.js?.trim();

// ---------- may this change send words from its pages? ----------
// Local storage `aiAllowed`: { <change id>: { matches } } for yes (on those sites), false for "Not now".

const covers = (yes, mod) => !!yes && Array.isArray(yes.matches) && mod.matches.every((m) => yes.matches.includes(m));

/** Whether this account's server offers AI inside changes. Unknown (signed out, offline) counts as yes. */
export async function aiOffered() {
  const balance = await loadBalance().catch(() => null);
  return !balance || !!balance.change_ai;
}

/** 'yes', 'no' (they said not now) or 'ask' (never asked, or the change runs on more sites than they allowed). */
export async function aiState(mod) {
  const { aiAllowed = {} } = await chrome.storage.local.get('aiAllowed');
  const said = aiAllowed[mod.id];
  return said === false ? 'no' : covers(said, mod) ? 'yes' : 'ask';
}

export function setAiAllowed(mod, yes) {
  return navigator.locks.request('beedazzle-ai-allowed', async () => {
    const { aiAllowed = {} } = await chrome.storage.local.get('aiAllowed');
    await chrome.storage.local.set({ aiAllowed: { ...aiAllowed, [mod.id]: yes ? { matches: [...mod.matches] } : false } });
  });
}

/** Asks again the next time it wants AI, unless the person said not now. */
export function forgetAiAllowed(id) {
  return navigator.locks.request('beedazzle-ai-allowed', async () => {
    const { aiAllowed = {} } = await chrome.storage.local.get('aiAllowed');
    if (!aiAllowed[id]) return;
    delete aiAllowed[id];
    await chrome.storage.local.set({ aiAllowed });
    const { aiAsked = [] } = await chrome.storage.session.get('aiAsked');
    await chrome.storage.session.set({ aiAsked: aiAsked.filter((x) => x !== id) });
  });
}

// Opens the window that asks, once per change while the browser is open: on the tab the person is looking at.
let asking = Promise.resolve();
function askPerson(mod, tab) {
  asking = asking.then(() => hold(async () => {
    const { aiAsked = [] } = await chrome.storage.session.get('aiAsked');
    if (aiAsked.includes(mod.id) || !tab?.active) return;
    await chrome.storage.session.set({ aiAsked: [...aiAsked, mod.id] });
    await chrome.windows.create({ type: 'popup', width: 480, height: 740, focused: true, url: `ai-allow.html?change=${encodeURIComponent(mod.id)}` });
  })).catch(() => {});
  return asking;
}

/** Forgets what was allowed and answered for changes that are gone. */
export function forgetGone(before = {}, after = {}) {
  const gone = Object.keys(before).filter((id) => !after[id]);
  if (!gone.length) return Promise.resolve();
  return navigator.locks.request('beedazzle-ai-allowed', async () => {
    const { aiAllowed = {} } = await chrome.storage.local.get('aiAllowed');
    for (const id of gone) {
      delete aiAllowed[id];
      kept.delete(id);
    }
    await chrome.storage.local.set({ aiAllowed });
    await chrome.storage.local.remove(gone.map(answersKey));
  });
}

// ---------- answers kept in this browser ----------

const kept = new Map(); // change id -> Promise<Map(hash -> answer)>
const answersOf = (id) => {
  if (!kept.has(id)) kept.set(id, chrome.storage.local.get(answersKey(id)).then((s) => new Map(Object.entries(s[answersKey(id)] ?? {}))));
  return kept.get(id);
};
const saving = new Map();
function keepAnswer(id, hash, answer) {
  return answersOf(id).then((map) => {
    map.set(hash, answer);
    while (map.size > KEPT) map.delete(map.keys().next().value);
    if (saving.has(id)) return;
    saving.set(id, setTimeout(() => hold(async () => {
      saving.delete(id);
      // Deleted meanwhile: nothing of it stays.
      if ((await getMods())[id]) await chrome.storage.local.set({ [answersKey(id)]: Object.fromEntries(map) }).catch(() => {});
    }), 500));
  });
}

async function hashOf(job, text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(J([job.does, job.instructions, job.labels ?? null, job.max_words ?? null, text])));
  return btoa(String.fromCharCode(...new Uint8Array(digest).subarray(0, 15)));
}

// ---------- asking BeeDazzle's server ----------

const queues = new Map(); // change and instruction -> { id, job, items: [{ text, resolve }], timer }
const waiting = new Map(); // change and hash -> Promise of the answer, so the same text is asked once
let running = 0;
const ready = []; // batches waiting for a request to end
let paused = { until: 0, why: null }; // after a refusal: nobody is asked again for a while

/** Whether a text is being asked about, or an answer waits to be kept. */
export const aiBusy = () => waiting.size > 0 || saving.size > 0;

/** After signing in, or a new plan: look again at once. */
export const resumeAi = () => (paused = { until: 0, why: null });

function enqueue(id, job, text) {
  const key = J([id, job]);
  const q = queues.get(key) ?? { id, job, items: [], timer: null };
  queues.set(key, q);
  return new Promise((resolve) => {
    q.items.push({ text, resolve });
    if (q.items.length >= AI_LIMITS.texts) flush(key);
    else q.timer ??= setTimeout(() => flush(key), GATHER_MS);
  });
}
function flush(key) {
  const q = queues.get(key);
  if (!q) return;
  clearTimeout(q.timer);
  queues.delete(key);
  ready.push(q);
  next();
}
function next() {
  while (running < AT_ONCE && ready.length) {
    running++;
    send(ready.shift()).finally(() => {
      running--;
      next();
    });
  }
}

const tokenOf = ({ accountToken, cloudToken }) => [accountToken, cloudToken].find((t) => TOKEN.test(t ?? '')) ?? null;
export const aiSignedIn = async () => !!tokenOf(await chrome.storage.local.get(['accountToken', 'cloudToken']));

// Refusals that will be the same for a while, and how long to leave the server alone.
const PAUSES = { allowance_used: 300_000, daily_limit: 600_000, not_on: 600_000, unauthorized: 60_000, rate_limited: 20_000, too_many_requests: 3000 };
const pause = (code) => (paused = { until: Date.now() + (PAUSES[code] ?? 10_000), why: code });

// One batch. Every item gets { answer } or { answer: null, why }.
async function send({ id, job, items }) {
  const left = new Set(items.keys());
  const done = (i, out) => {
    if (left.delete(i)) items[i].resolve(out);
  };
  let why = 'failed';
  try {
    if (paused.until > Date.now()) {
      why = paused.why;
      return;
    }
    const s = await chrome.storage.local.get(['accountToken', 'cloudToken', 'cloudApi']);
    const token = tokenOf(s);
    if (!token) {
      why = 'signed_out';
      return;
    }
    const res = await fetch(`${(s.cloudApi || DEFAULT_API).replace(/\/$/, '')}/v1/ai/ask`, {
      method: 'POST', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(28_000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: J({ change: id, job, texts: items.map((x) => x.text) }),
    });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      why = e.code || 'failed';
      pause(why);
      return;
    }
    // One JSON line per answer, as each is ready.
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let rest = ''; ;) {
      const { value, done: end } = await reader.read();
      const lines = (rest + (value ?? '')).split('\n');
      rest = end ? '' : lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const m = JSON.parse(line);
        if (m.error) {
          if (m.error === 'allowance_used') pause(m.error);
          done(m.i, { answer: null, why: m.error });
        } else if (Number.isInteger(m.i)) done(m.i, { answer: typeof m.answer === 'string' ? m.answer : null, kept: true });
      }
      if (end) break;
    }
  } catch {
    // Offline, or the answer was cut off: what is left stays as it is on the page.
  } finally {
    for (const i of [...left]) done(i, { answer: null, why });
  }
}

// How much each change asked lately (also in session storage, so it outlives the worker).
let counts = null;
async function mayAsk(id) {
  counts ??= chrome.storage.session.get('aiCounts').then((s) => s.aiCounts ?? {});
  const all = await counts;
  const now = Date.now();
  const day = new Date(now).toDateString();
  const c = (all[id] = all[id]?.day === day ? all[id] : { day, n: 0, since: now, burst: 0 });
  if (now - c.since > 60_000) Object.assign(c, { since: now, burst: 0 });
  if (c.n >= PER_DAY || c.burst >= PER_MINUTE) return false;
  c.n++;
  c.burst++;
  chrome.storage.session.set({ aiCounts: all }).catch(() => {});
  return true;
}

/** Whether a page's message is a change calling askAI. */
export const isAsk = (msg) => msg?.beedazzle === 'ask-ai' && typeof msg.change === 'string' && typeof msg.name === 'string';

/** Answers it: { answer } with answer null when the page should stay as it is, and `why`. */
export async function askAi(msg, sender) {
  const none = (why) => ({ answer: null, why });
  const mod = (await getMods())[msg.change];
  if (!mod || mod.enabled === false || !usesAi(mod)) return none('off');
  const job = mod.ai.find((j) => j.name === msg.name);
  if (!job) return none('no_such_instruction');
  // Only from a page the change runs on.
  const tabs = await chrome.tabs.query({ url: mod.matches }).catch(() => []);
  if (!tabs.some((t) => t.id === sender?.tab?.id)) return none('off');
  const text = String(msg.text ?? '').trim().slice(0, AI_LIMITS.text);
  if (!text) return none('no_text');
  const allowed = await aiState(mod);
  if (allowed !== 'yes') {
    if (!(await aiOffered())) return none('not_on');
    if (allowed === 'ask') askPerson(mod, sender.tab);
    return none('not_allowed');
  }
  const hash = await hashOf(job, text);
  const answers = await answersOf(mod.id);
  if (answers.has(hash)) return { answer: answers.get(hash) };
  const key = `${mod.id} ${hash}`;
  if (!waiting.has(key)) {
    waiting.set(key, (async () => {
      if (answers.has(hash)) return { answer: answers.get(hash) }; // came while this one was looking
      if (paused.until > Date.now()) return none(paused.why);
      if (!(await mayAsk(mod.id))) return none('too_many');
      const out = await enqueue(mod.id, job, text);
      if (out.kept) await keepAnswer(mod.id, hash, out.answer);
      return out.kept ? { answer: out.answer } : out;
    })().finally(() => waiting.delete(key)));
  }
  return waiting.get(key);
}
