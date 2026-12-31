// What each request is doing right now, for the panel (work.js says what that is): kept in session storage under
// `work:<chat>` while the request runs, so a panel that is closed and opened again shows the same. Only the
// background writes it.
import { startWork, workAfter } from './work.js';

const EVERY = 250; // at most four writes a second for each chat
const runs = new Map(); // chat -> { work, wrote, timer }
export const workKey = (chat) => `work:${chat}`;

// One write after the other: a removal must never be overtaken by the write before it.
let tail = Promise.resolve();
const store = (fn) => (tail = tail.then(fn).catch((e) => console.debug('BeeDazzle: work state', e?.message || e)));

// Requests end with the worker that ran them.
store(async () => {
  const old = Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('work:') && !runs.has(k.slice(5)));
  if (old.length) await chrome.storage.session.remove(old);
});

function write(chat, run) {
  clearTimeout(run.timer);
  run.timer = null;
  run.wrote = Date.now();
  store(() => (runs.get(chat) === run ? chrome.storage.session.set({ [workKey(chat)]: run.work }) : null));
}

export const workOf = (chat) => runs.get(chat)?.work ?? null;

/** A request starts in this chat. `phase`: what it does first. */
export function beginWork(chat, phase, started = Date.now()) {
  clearTimeout(runs.get(chat)?.timer);
  const run = { work: startWork(started, phase), wrote: 0, timer: null };
  runs.set(chat, run);
  write(chat, run);
}

/** One more event of it. `now`: shown without waiting for the next write. */
export function workEvent(chat, ev, now = false) {
  const run = runs.get(chat);
  if (!run) return;
  const work = workAfter(run.work, ev, Date.now());
  if (work === run.work) return;
  run.work = work;
  if (now || Date.now() - run.wrote >= EVERY) write(chat, run);
  else run.timer ??= setTimeout(() => runs.get(chat) === run && write(chat, run), run.wrote + EVERY - Date.now());
}

export function endWork(chat) {
  const run = runs.get(chat);
  if (!run) return;
  clearTimeout(run.timer);
  runs.delete(chat);
  store(() => (runs.has(chat) ? null : chrome.storage.session.remove(workKey(chat))));
}
