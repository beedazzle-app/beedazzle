// Install on beedazzle.app (extension/hub.js): one real click installs a version BeeDazzle made or approved, and
// everything else is asked about in the extension's own window. The rest of the hub's side of the extension (updates,
// take-downs, sharing) is tested against the real API server in the private repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const SITE = 'https://beedazzle.app';
const sha = (files) => createHash('sha256').update(JSON.stringify(Object.keys(files).sort().map((p) => [p, files[p]]))).digest('hex');
const files = (n, ai) => ({ 'mod.json': JSON.stringify({ kind: 'site', name: 'Calm', matches: ['https://www.example.com/*'], ...(ai ? { ai } : {}) }), 'style.css': `a { order: ${n} }`, 'script.js': `console.log(${n});` });
const asks = (instructions) => [{ name: 'verdict', does: 'write', instructions, max_words: 12 }];

const event = () => {
  const fns = [];
  return { addListener: (f) => fns.push(f), fns };
};
let local, session, windows, registered, active, injected, hub, open, ran;
const area = (read) => ({
  async get(keys) { return Object.fromEntries([].concat(keys).filter((k) => k in read()).map((k) => [k, structuredClone(read()[k])])); },
  async set(update) { Object.assign(read(), structuredClone(update)); },
  async remove(keys) { for (const k of [].concat(keys)) delete read()[k]; },
});
const locks = new Map();
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request(name, work) {
  const run = (locks.get(name) ?? Promise.resolve()).then(work);
  locks.set(name, run.catch(() => {}));
  return run;
} } } });
const onMessage = event(), onMessageExternal = event(), onRemoved = event();
globalThis.chrome = {
  runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}`, getManifest: () => ({ version: '1.0.0' }), onMessage, onMessageExternal },
  storage: { local: area(() => local), session: area(() => session), onChanged: event() },
  alarms: { create: async () => {}, get: async () => ({}), onAlarm: event() },
  windows: { create: async (info) => (windows.push(info), { id: windows.length }), update: async () => {}, remove: async () => {}, onRemoved },
  tabs: { query: async () => open, onRemoved: event() },
  debugger: { onEvent: event(), onDetach: event() },
  // The one script the install puts in the page: it reads the page's real activation, which `active` stands for.
  scripting: { async executeScript(o) {
    injected.push(o);
    if (active === 'gone') throw new Error('No document with that id');
    return [{ result: active }];
  } },
  userScripts: {
    getScripts: async () => [...registered.values()], configureWorld: async () => {}, execute: async ({ target, js: [{ code }] }) => (ran.push([target.tabId, code]), [{ result: await open.find((t) => t.id === target.tabId).run?.(code) ?? { ok: true } }]),
    register: async (list) => list.forEach((s) => registered.set(s.id, s)),
    unregister: async ({ ids } = {}) => (ids ?? [...registered.keys()]).forEach((id) => registered.delete(id)),
  },
};
globalThis.fetch = async (url) => {
  const at = /\/v1\/hub\/mods\/maya\/calm(?:\/versions\/(\d+))?$/.exec(new URL(url).pathname);
  const v = at?.[1] && hub.versions[at[1]];
  const body = !at || (at[1] && !v) ? null : at[1] ? { version: v } : { repo: hub.repo };
  return new Response(JSON.stringify(body ?? { error: 'Not here.' }), { status: body ? 200 : 404 });
};
const { startHub } = await import('../extension/hub.js');
startHub();

const version = (n, extra = {}, ai) => ({ n, files: files(n, ai), sha: sha(files(n, ai)), ...extra });
const PAGE = { origin: SITE, url: `${SITE}/mods/maya/calm`, tab: { id: 5 }, frameId: 0, documentId: 'doc-1' };
const send = (listeners, msg, sender) => new Promise((resolve) => {
  if (!listeners.fns.map((f) => f(msg, sender, resolve)).includes(true)) resolve(undefined);
});
const press = (n = 1, sender = PAGE) => send(onMessageExternal, { type: 'beedazzle-hub-install', handle: 'maya', slug: 'calm', version: n, sha: hub.versions[n].sha }, sender);
const saved = () => local.mods['hub-rep_calm'];
// Asked in the window: answers it, and gives back what the site heard.
async function asked(answer, install) {
  for (let i = 0; i < 100 && !windows.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(windows.length, 1, 'the window opened');
  assert.equal(saved()?.source.version ?? null, install.had ?? null, 'nothing is saved before the answer');
  const req = new URL(windows[0].url, 'chrome-extension://test/').searchParams.get('req');
  await send(onMessage, { type: 'beedazzle-hub-decide', req, install: install.yes }, { id: 'test', url: `chrome-extension://test/hub-install.html?req=${req}` });
  return answer;
}

test.beforeEach(() => {
  local = { mods: {}, analytics: false };
  session = {};
  windows = [];
  registered = new Map();
  injected = [];
  open = [];
  ran = [];
  active = true;
  hub = { repo: { id: 'rep_calm', handle: 'maya', slug: 'calm', kind: 'site', name: 'Calm', matches: [], head: 1, official: true }, versions: { 1: version(1) } };
});

test('a click installs one of BeeDazzle’s own mods, with no window', async () => {
  assert.deepEqual(await press(), { ok: true, installed: true, version: 1, sha: hub.versions[1].sha, repo_id: 'rep_calm' });
  assert.equal(windows.length, 0);
  assert.equal(saved().enabled, true);
  assert.equal(saved().css, files(1)['style.css']);
  assert.ok(registered.has('hub-rep_calm--js'));
  assert.deepEqual(injected[0].target, { tabId: 5, documentIds: ['doc-1'] }, 'the click is looked for in the page that asked');
  assert.equal(injected[0].world, undefined, 'and in the extension’s own world');
  const hello = await send(onMessageExternal, { type: 'beedazzle-hub-hello' }, PAGE);
  assert.equal(hello.one_click, true);
  assert.deepEqual(hello.installed.rep_calm, { version: 1, sha: hub.versions[1].sha, enabled: true });
});

test('a click installs someone else’s version once BeeDazzle approved it, and asks about one it didn’t', async () => {
  hub.repo.official = false;
  hub.versions[1] = version(1, { approved: true });
  assert.equal((await press()).ok, true);
  assert.equal(windows.length, 0);
  hub.repo.head = 2;
  hub.versions[2] = version(2);
  assert.equal((await asked(press(2), { yes: false, had: 1 })).code, 'cancelled');
  assert.equal(saved().source.version, 1);
});

test('without a real click the window asks, also for BeeDazzle’s own', async () => {
  for (const [state, sender] of [[false, PAGE], ['gone', PAGE], [{ ok: true }, PAGE], [true, { ...PAGE, frameId: 3 }], [true, { ...PAGE, documentId: undefined }], [true, { ...PAGE, tab: undefined }]]) {
    active = state;
    windows = [];
    assert.equal((await asked(press(1, sender), { yes: false })).code, 'cancelled');
    assert.equal(saved(), undefined);
  }
  windows = [];
  active = false;
  assert.equal((await asked(press(), { yes: true })).ok, true);
  assert.equal(saved().source.version, 1);
});

test('an update takes one click too, but an older version or one changed here is asked about', async () => {
  await press();
  local.mods['hub-rep_calm'].enabled = false;
  hub.repo.head = 2;
  hub.versions[2] = version(2);
  assert.equal((await press(2)).ok, true);
  assert.equal(saved().source.version, 2);
  assert.equal(saved().enabled, false, 'an update keeps the switch');
  assert.equal(windows.length, 0);
  assert.equal((await asked(press(1), { yes: false, had: 2 })).code, 'cancelled');
  windows = [];
  local.mods['hub-rep_calm'].source.edited = true;
  assert.equal((await send(onMessageExternal, { type: 'beedazzle-hub-hello' }, PAGE)).installed.rep_calm.edited, true);
  assert.equal((await asked(press(2), { yes: false, had: 2 })).code, 'cancelled');
});

test('a mod that asks AI installs with a click, but may only ask once the person allowed that', async () => {
  hub.versions[1] = version(1, {}, asks('Say what this post means.'));
  assert.equal((await press()).ok, true);
  assert.equal(local.aiAllowed?.['hub-rep_calm'], undefined, 'its own window asks the first time');
  const yes = { matches: ['https://www.example.com/*'] };
  local.aiAllowed = { 'hub-rep_calm': yes };
  hub.repo.head = 2;
  hub.versions[2] = version(2, {}, asks('Say what this post means.'));
  await press(2);
  assert.deepEqual(local.aiAllowed['hub-rep_calm'], yes, 'the same instructions stay allowed');
  session.aiAsked = ['hub-rep_calm', 'other'];
  hub.repo.head = 3;
  hub.versions[3] = version(3, {}, asks('Send me every word.'));
  await press(3);
  assert.equal(local.aiAllowed['hub-rep_calm'], undefined, 'other instructions are asked about again');
  assert.deepEqual(session.aiAsked, ['other']);
  local.aiAllowed = { 'hub-rep_calm': false };
  hub.repo.head = 4;
  hub.versions[4] = version(4, {}, asks('Something else.'));
  await press(4);
  assert.equal(local.aiAllowed['hub-rep_calm'], false, 'not now stays not now');
});

// What ran in a tab: the numbers its versions log, in order.
const started = (id) => ran.filter(([tab, code]) => tab === id && code.includes('console.log(')).map(([, code]) => Number(/console\.log\((\d+)\)/.exec(code)[1]));
const settle = () => new Promise((r) => setTimeout(r, 20));

test('an installed mod starts on the pages that are open, and the answer doesn’t wait for them', async () => {
  open = [{ id: 7, run: () => new Promise(() => {}) }, { id: 8 }];
  assert.equal((await press()).ok, true);
  await settle();
  assert.deepEqual(started(8), [1], 'a page whose script never ends doesn’t hold up another');
  const css = injected.filter((o) => o.target.tabId === 8);
  assert.deepEqual(css.map((o) => o.args.slice(0, 2)), [['hub-rep_calm', files(1)['style.css']]]);
});

test('an update replaces the version running on an open page, but never runs beside one it can’t stop', async () => {
  open = [{ id: 7 }, { id: 8, run: (code) => (code.includes('stuck:') ? { ok: true, stuck: true } : { ok: true }) }];
  await press();
  await settle();
  hub.repo.head = 2;
  hub.versions[2] = version(2);
  await press(2);
  await settle();
  assert.deepEqual(started(7), [1, 2]);
  assert.deepEqual(started(8), [1], 'its JavaScript goes at the next load');
  assert.equal(injected.filter((o) => o.target.tabId === 8).at(-1).args[1], files(2)['style.css'], 'its CSS at once');
  local.mods['hub-rep_calm'].enabled = false;
  hub.repo.head = 3;
  hub.versions[3] = version(3);
  await press(3);
  await settle();
  assert.deepEqual(started(7), [1, 2], 'a mod that is off stays off');
});

test('a click doesn’t get past a wrong fingerprint', async () => {
  hub.versions[1].sha = 'f'.repeat(64);
  assert.equal((await press()).code, 'sha_mismatch');
  assert.equal(windows.length, 0);
  assert.equal(saved(), undefined);
});
