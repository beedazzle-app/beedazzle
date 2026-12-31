// The extension installs its own updates (extension/self-update.js): only while nothing of it is in use.
// First the rules on their own, then the real background against a fake `chrome`: each thing that a reload would lose
// is really started, holds the update back, and lets it through once it is over.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const step = (t) => console.log(`✔ ${t}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what) => {
  for (let i = 0; i < 200; i++) { const v = await ok(); if (v) return v; await wait(20); }
  throw new Error(`Never happened: ${what}`);
};
const MINUTE = 60_000;
// The time moves only when a test says so (and with the real one).
const realNow = Date.now.bind(Date);
let ahead = 0;
Date.now = () => realNow() + ahead;
const later = (minutes) => { ahead += minutes * MINUTE; };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beedazzle-self-update-'));
fs.cpSync(path.join(root, 'extension'), dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
const file = path.join(dir, 'self-update.js'), source = fs.readFileSync(file, 'utf8');
// A reload that is only counted doesn't end the worker, and nobody waits that long for a second look here.
const quick = source.replace('setTimeout(r, 5000)', 'setTimeout(r, 30)').replace('setTimeout(r, 1500)', 'setTimeout(r, 15)');
assert.notEqual(quick, source);
fs.writeFileSync(file, quick);

// ---------- the fake chrome ----------
const event = () => { const fns = []; return { addListener: (f) => fns.push(f), removeListener: (f) => fns.splice(fns.indexOf(f) >>> 0, 1), fns, fire: (...a) => fns.map((f) => f(...a)) }; };
const store = { local: { brain: 'api', provider: 'anthropic', apiKeys: { anthropic: 'test' }, analyticsEndpoint: 'https://stats.example.com', mods: {}, hubCheckedAt: 1 }, session: {} };
// What an extension that has just updated itself finds.
store.local.selfUpdate = { from: '0.0.1', to: '0.0.2', at: Date.now(), session: { unread: 3, aiAsked: ['mod-ai'], runChat: 'chat-1', runStarted: 5 } };
const onChanged = event();
const area = (name) => ({
  get: async (keys) => Object.fromEntries([].concat(keys ?? Object.keys(store[name])).filter((k) => k in store[name]).map((k) => [k, structuredClone(store[name][k])])),
  set: async (o) => {
    const changes = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { oldValue: store[name][k], newValue: v }]));
    Object.assign(store[name], structuredClone(o));
    onChanged.fire(changes, name);
  },
  remove: async (keys) => { for (const k of [].concat(keys)) delete store[name][k]; },
});
const ID = 'a'.repeat(32), EXT = `chrome-extension://${ID}/`;
const ev = Object.fromEntries(['installed', 'connect', 'message', 'external', 'script', 'update', 'alarm', 'updated'].map((k) => [k, event()]));
let tabs = [], contexts = [], reloads = 0, badge = '', askedFor = 0, onLook = null, pageAnswers = null;
const injected = [];
const covers = (pattern, url) => pattern === '<all_urls>' || new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(url);
globalThis.chrome = {
  sidePanel: { setPanelBehavior: async () => {}, open: async () => {} },
  action: { setBadgeText: async ({ text }) => { badge = text; }, setBadgeBackgroundColor: async () => {} },
  runtime: {
    id: ID, getManifest: () => ({ version: '0.0.2' }), getURL: (p) => EXT + p, reload: () => { reloads += 1; },
    getContexts: async () => { askedFor += 1; onLook?.(askedFor); return [{ contextType: 'BACKGROUND' }, ...contexts]; },
    onInstalled: ev.installed, onStartup: event(), onConnect: ev.connect, onMessage: ev.message, onMessageExternal: ev.external, onUserScriptMessage: ev.script, onUpdateAvailable: ev.update,
  },
  commands: { onCommand: event() },
  debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async () => ({}), onEvent: event(), onDetach: event() },
  storage: { local: area('local'), session: area('session'), onChanged },
  alarms: { create() {}, get: async () => ({}), onAlarm: ev.alarm },
  windows: { getAll: async () => [{ id: 1, focused: true, tabs }], create: async () => ({ id: 9 }), update: async () => {}, remove: async () => {}, onRemoved: event(), WINDOW_ID_NONE: -1 },
  tabs: {
    query: async ({ url, discarded, active } = {}) => tabs.filter((t) => (!url || [].concat(url).some((p) => covers(p, t.url))) && (discarded === undefined || !!t.discarded === discarded) && (!active || t.active)),
    get: async (id) => { const t = tabs.find((x) => x.id === id); if (!t) throw new Error('No tab'); return t; },
    create: async ({ url }) => { const t = { id: 90 + tabs.length, windowId: 1, url, status: 'complete' }; tabs.push(t); return t; },
    update: async () => {}, reload: async () => {}, remove: async (id) => { tabs = tabs.filter((t) => t.id !== id); }, sendMessage: async () => {}, onUpdated: ev.updated, onRemoved: event(),
  },
  scripting: { executeScript: async (o) => { injected.push(o); return [{ result: o.files ? null : pageAnswers ? await pageAnswers(o) : { url: 'https://www.example.com/', title: '', outline: '' } }]; }, insertCSS: async () => {}, removeCSS: async () => {} },
  userScripts: { getScripts: async () => [], register: async () => {}, unregister: async () => {}, configureWorld: async () => {}, execute: async () => [{ result: { ok: true } }] },
};
let socket = null;
globalThis.WebSocket = class { constructor() { socket = this; this.readyState = 1; this.sent = []; } send(m) { this.sent.push(JSON.parse(m)); } close() { this.readyState = 3; } };

// ---------- the network: nothing answers but what a test puts here ----------
const answers = {};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const sentEvents = [];
globalThis.fetch = async (url, init) => {
  const { pathname, host } = new URL(typeof url === 'string' ? url : url.url);
  if (host === 'stats.example.com') { sentEvents.push(...JSON.parse(init.body).batch); return json({}); }
  const hit = Object.keys(answers).find((k) => pathname.startsWith(k));
  if (!hit) throw new TypeError('fetch failed');
  return answers[hit](init);
};
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };

const { reasonToWait } = await import(pathToFileURL(file));

// ---------- the rules, one at a time ----------
{
  const now = 1e9, quiet = { now, lastUsed: now - 3 * MINUTE, mode: 'companion', runs: 0, busy: false, opening: false, requests: [], sent: 0, running: 0, pages: 0, panels: 0, menus: 0, session: {} };
  assert.equal(reasonToWait(quiet), null, 'nothing going on');
  const holds = {
    pages: 1, panels: 1, menus: 1, runs: 1, busy: true, opening: true, sent: 1, running: 1, scripts: true, debugging: true, linking: true, installing: true, asking: true, switchShown: true, locked: true,
    lastUsed: now - 1.9 * MINUTE, requests: [{ key: 'chat-1', started: 0 }],
  };
  const reasons = Object.entries(holds).map(([k, v]) => { const r = reasonToWait({ ...quiet, [k]: v }); assert.ok(r, `${k} holds it back`); return r; });
  assert.ok(new Set(reasons).size >= 13);
  for (const [name, on, over] of [
    ['signIn', { until: now + 1 }, { until: now - 1 }],
    ['firstTry', { at: now - 4 * MINUTE }, { at: now - 6 * MINUTE }],
    ['scriptsWanted', { 'chat-1': { at: now - 59 * MINUTE } }, { 'chat-1': { at: now - 61 * MINUTE } }],
  ]) {
    assert.ok(reasonToWait({ ...quiet, session: { [name]: on } }), `${name} holds it back`);
    assert.equal(reasonToWait({ ...quiet, session: { [name]: over } }), null, `${name}, once it is over`);
  }
  assert.ok(reasonToWait({ ...quiet, session: { 'preview:chat-1': [] } }));
  for (const mode of ['cloud', 'local']) {
    assert.ok(reasonToWait({ ...quiet, mode, lastUsed: now - 9 * MINUTE }), `${mode}: an agent never says that it is done`);
    const request = { requests: [{ key: mode, started: now - 60 * MINUTE }] };
    assert.ok(reasonToWait({ ...quiet, ...request, lastUsed: now - 9 * MINUTE }));
    assert.equal(reasonToWait({ ...quiet, ...request, mode, lastUsed: now - 11 * MINUTE }), null, `${mode}: a reply that never came`);
  }
  step('each rule alone holds an update back, and those with a time let go after it');
}

// ---------- the real background ----------
await import(pathToFileURL(path.join(dir, 'background.js')));
await until(() => badge === '3', 'the number on the icon is back');
assert.deepEqual([store.session.unread, store.session.aiAsked, store.session.runChat, store.local.selfUpdate], [3, ['mod-ai'], 'chat-1', undefined]);
tabs = [{ id: 1, windowId: 1, active: true, status: 'complete', url: 'https://www.example.com/a' }, { id: 2, windowId: 1, url: 'https://other.example.com/', discarded: true }, { id: 3, windowId: 1, url: 'chrome://settings/' }];
ev.installed.fire({ reason: 'update', previousVersion: '0.0.1' });
await until(() => injected.some((o) => o.files?.[0] === 'css-runtime.js'), 'pages get the new css-runtime.js');
assert.deepEqual(injected.filter((o) => o.files).map((o) => o.target), [{ tabId: 1 }], 'only pages that are open, main frame only');
await until(() => store.local.analyticsQueue?.some((e) => e.event === 'extension_updated') || sentEvents.some((e) => e.event === 'extension_updated'), 'the update is counted');
assert.equal([...(store.local.analyticsQueue ?? []), ...sentEvents].find((e) => e.event === 'extension_updated').properties.self, true);
step('after an update of its own: the number on the icon, who was asked about AI, the chat, css-runtime.js on open pages, and `self` in the count');

const alarm = () => ev.alarm.fire({ name: 'beedazzle-keepalive' });
const settle = () => wait(160);
/** Nothing reloads while this is so; once it is over (and time has passed) the next alarm does it, once. */
async function holdsBack(what, begin, end = async () => {}, { still = 0, after = 3 } = {}) {
  const before = reloads;
  await begin();
  later(still);
  alarm();
  await settle();
  assert.equal(reloads, before, `${what}: no reload`);
  assert.equal(store.local.selfUpdate, undefined, `${what}: nothing is noted for a next version`);
  await end();
  await wait(40);
  later(after);
  alarm();
  await until(() => reloads === before + 1, `${what} is over: the update goes in`);
  await settle();
  assert.equal(reloads, before + 1, `${what}: once`);
  delete store.local.selfUpdate; // the fake one goes on with this worker
}

later(3);
alarm();
await settle();
assert.equal(reloads, 0, 'no update, no reload');
ev.update.fire({ version: '0.0.3' });
await until(() => reloads === 1, 'the update goes in');
assert.deepEqual({ ...store.local.selfUpdate, at: 0 }, { from: '0.0.2', to: '0.0.3', at: 0, session: { unread: 3, aiAsked: ['mod-ai'], runChat: 'chat-1', runStarted: 5 } });
await settle();
assert.equal(reloads, 1, 'once');
delete store.local.selfUpdate;
step('with everything quiet an update that is ready goes in at once, once');

await holdsBack('an open panel', () => { contexts = [{ contextType: 'SIDE_PANEL' }]; }, () => { contexts = []; });
await holdsBack('a page of ours that Chrome put to sleep', () => { tabs.push({ id: 4, url: `${EXT}welcome.html`, discarded: true }); }, () => { tabs.pop(); });
const port = (name) => { const p = { name, onDisconnect: event() }; ev.connect.fire(p); return p; };
for (const name of ['panel', 'menu']) { let p; await holdsBack(`the ${name}'s port`, () => { p = port(name); }, () => p.onDisconnect.fire()); }
step('a page of the extension, the panel and the keybind menu hold it back');

const own = { id: ID, url: `${EXT}quickpanel.html`, origin: EXT.slice(0, -1) };
const say = (msg, sender = own, on = ev.message) => new Promise((r) => { on.fire(msg, sender, r); });
{
  let g = gate();
  answers['/v1/messages'] = async () => { await g.p; return json({ type: 'error', error: { type: 'invalid_request_error', message: 'no' } }, 400); };
  let sent;
  await holdsBack('a request here', async () => { sent = await say({ type: 'beedazzle-chat', text: 'hide it', tabId: 1 }); await until(() => store.session.bridgeStatus?.runs?.length, 'the request runs'); }, async () => { g.open(); await until(() => !store.session.bridgeStatus.runs.length, 'it is over'); }, { still: 15 });
  assert.equal(sent.ok, true);
  assert.ok(store.local.chats[0].log.some((e) => /no/.test(e.text) && e.type !== 'user'), 'what it came to is in the chat');
  // A moment after it: nothing runs, but somebody is here.
  g = gate(); g.open();
  await holdsBack('a request that has just ended', async () => { await say({ type: 'beedazzle-chat', text: 'hide it', tabId: 1 }); await until(() => !store.session.bridgeStatus.runs.length, 'over'); await wait(60); }, undefined, { still: 1.5 });
  step('a request that runs here, and two minutes after it');
}
{
  const js = (on, matches = ['https://www.example.com/a*']) => { store.local.mods = { m: { id: 'm', name: 'm', matches, css: '', js: '1', enabled: on, createdAt: 1, updatedAt: 1 } }; };
  await holdsBack('a change with JavaScript on an open page', () => js(true), () => js(false));
  await holdsBack('the same after the page changed its address', () => { js(true); tabs[0].url = 'https://www.example.com/b'; }, () => { tabs[0].url = 'https://elsewhere.example.com/'; });
  await holdsBack('nobody knows which pages are open', () => { js(true, ['https://www.example.com/*']); chrome.tabs.was = chrome.tabs.query; chrome.tabs.query = async () => { throw new Error('no'); }; }, () => { chrome.tabs.query = chrome.tabs.was; js(true, ['https://other.example.com/*']); });
  store.local.mods = {};
  tabs[0].url = 'https://www.example.com/a';
  step('a change with JavaScript on an open page holds it back; switched off, on another site or on a page that sleeps it doesn’t');
}
{
  const set = (o) => async () => { Object.assign(store.session, o()); };
  const drop = (k) => () => { delete store.session[k]; };
  await holdsBack('a first request waiting for its page', set(() => ({ firstTry: { tabId: 77, text: 'x', url: 'https://www.example.com/', at: Date.now() } })), drop('firstTry'));
  await holdsBack('a request waiting for Allow User Scripts', set(() => ({ scriptsWanted: { 'chat-1': { text: 'x', at: Date.now() } } })), drop('scriptsWanted'), { still: 50 });
  await holdsBack('Chrome’s switch in a tab', set(() => ({ scriptsTab: 3 })), drop('scriptsTab'));
  await holdsBack('a preview on a page', set(() => ({ 'preview:chat-1': [] })), drop('preview:chat-1'));
  for (const lock of ['beedazzle-mod-edit', 'beedazzle-log']) {
    const g = gate();
    await holdsBack(`a save (${lock})`, () => { navigator.locks.request(lock, () => g.p); }, () => g.open());
  }
  step('0.15.0’s first request, the switch, a preview and a save hold it back');
}
{
  let state = 'pending';
  answers['/v1/device/start'] = async () => json({ user_code: 'C', device_code: 'd', verification_uri: 'https://beedazzle.app/link?code=C', expires_in: 3600, interval: 0.02 });
  answers['/v1/device/poll'] = async () => json({ status: state });
  const over = async () => { state = 'denied'; await wait(120); state = 'pending'; tabs = tabs.slice(0, 3); };
  await holdsBack('signing in', () => say({ type: 'beedazzle-account-link' }), over);
  await holdsBack('linking', () => say({ type: 'beedazzle-link' }), over);
  delete answers['/v1/device/start'];
}
{
  const g = gate();
  answers['/v1/hub/'] = async () => { await g.p; return json({ error: 'gone' }, 404); };
  let heard;
  await holdsBack('an install from the website', () => { heard = say({ type: 'beedazzle-hub-install', handle: 'demo', slug: 'demo', version: 1 }, { id: 'x', origin: 'https://beedazzle.app', url: 'https://beedazzle.app/mods/demo/demo' }, ev.external); }, () => g.open());
  assert.equal((await heard).code, 'not_found');
  delete answers['/v1/hub/'];
  step('signing in, linking and an install hold it back');
}
{
  // The change that asks is on a page that sleeps by the time of the look, so only the question itself counts.
  const g = gate();
  store.local.accountToken = 'bd_desktop_test';
  answers['/v1/ai/ask'] = async () => { await g.p; return new Response('{"i":0,"answer":"yes"}\n'); };
  const matches = ['https://www.example.com/*'];
  store.local.mods = { q: { id: 'q', name: 'q', matches, css: '', js: 'askAI', ai: [{ name: 'n', does: 'write', instructions: 'x', max_words: 5 }], enabled: true, createdAt: 1, updatedAt: 1 } };
  store.local.aiAllowed = { q: { matches } };
  let reply;
  await holdsBack('a change asking AI', async () => { reply = say({ beedazzle: 'ask-ai', change: 'q', name: 'n', text: 't' }, { id: ID, url: tabs[0].url, tab: tabs[0] }, ev.script); await wait(100); tabs[0].discarded = true; }, async () => { g.open(); assert.equal((await reply).answer, 'yes'); await until(() => store.local['aiAnswers:q'], 'the answer is kept'); });
  tabs[0].discarded = false;
  store.local.mods = {};
  delete store.local.accountToken;
  step('a change that asks AI, until its answer is kept');
}
{
  // The app: a tool call it handed over, its own run, and its answer.
  const g = gate();
  let poll = { commands: [], busy: false, runs: [], agentReady: true, agents: [] };
  answers['/ext/poll'] = async () => { const p = poll; poll = { ...poll, commands: [] }; return json(p); };
  answers['/ext/result'] = async () => json({});
  answers['/health'] = async () => json({});
  store.local.brain = 'companion'; store.local.companionToken = 't';
  onChanged.fire({ brain: {} }, 'local');
  await until(() => store.session.bridgeStatus.connected && store.session.bridgeStatus.mode === 'companion', 'the app is connected');
  const command = { id: 'c1', name: 'get_page', input: {}, target: { kind: 'browser', tabId: 1, origin: 'https://www.example.com' } };
  await holdsBack('a tool call from the app', async () => { pageAnswers = () => g.p; poll.commands = [command]; await until(() => !poll.commands.length, 'taken'); await wait(50); }, () => { pageAnswers = null; g.open({ url: '', title: '', outline: '' }); }, { still: 15 });
  await holdsBack('a request in the app', async () => { poll.busy = true; poll.runs = [{ chat: 'chat-9', started: 1 }]; await until(() => store.session.bridgeStatus.runs?.length, 'it runs'); }, async () => { poll.busy = false; poll.runs = []; await until(() => !store.session.bridgeStatus.runs.length, 'over'); await wait(3100); }, { still: 15 });
  step('a tool call and a request of the app hold it back');
}
{
  store.local.brain = 'cloud'; store.local.cloudToken = 'bd_browser_test';
  onChanged.fire({ brain: {} }, 'local');
  await until(() => socket, 'connected');
  const hear = (m) => socket.onmessage({ data: JSON.stringify(m) });
  hear({ type: 'ready' });
  await until(() => store.session.bridgeStatus.mode === 'cloud' && store.session.bridgeStatus.connected, 'cloud');
  await holdsBack('an agent over the cloud between two steps', async () => { hear({ type: 'call', id: '1', tool: 'list_tabs', input: {} }); await until(() => socket.sent.some((m) => m.type === 'result'), 'answered'); }, undefined, { still: 9, after: 2 });
  await holdsBack('a request to one that hasn’t answered', async () => { assert.equal((await say({ type: 'beedazzle-chat', text: 'x', tabId: 1 })).ok, true); }, undefined, { still: 9, after: 2 });
  await holdsBack('the debugger with a capture on', async () => { hear({ type: 'call', id: '2', tool: 'network_log', input: { tab_id: 1 } }); await until(() => socket.sent.some((m) => m.id === '2'), 'on'); }, undefined, { still: 25, after: 10 });
  step('agents over the cloud: ten minutes after their last step, and half an hour after they last looked at a capture');
}
{
  const first = askedFor;
  let p;
  onLook = (n) => { if (n === first + 2) p = port('menu'); };
  await holdsBack('something that begins between the look and the reload', () => {}, () => { onLook = null; assert.ok(p, 'it began at the last look'); p.onDisconnect.fire(); });
  step('what begins between the check and the reload holds it back, and the next alarm tries again');

  store.local.selfUpdateFailed = '0.0.3';
  const before = reloads;
  later(20);
  alarm();
  await settle();
  assert.equal(reloads, before);
  ev.update.fire({ version: '0.0.4' });
  await until(() => reloads === before + 1, 'the one after it');
  step('a version that a reload didn’t bring isn’t tried again, the next one is');
}
{
  // css-runtime.js: until it has heard which CSS there is it takes nothing away, and it stops with its extension.
  const styles = [];
  let mutation, told, off = false, ask = gate();
  const el = () => ({ dataset: {}, textContent: '', remove() { styles.splice(styles.indexOf(this), 1); } });
  const document = { documentElement: { append: (e) => styles.push(e) }, querySelectorAll: () => [...styles], createElement: el };
  const runtime = { id: 'x', sendMessage: () => ask.p, onMessage: { addListener: (f) => { told = f; } } };
  const context = vm.createContext({ document, URL, Date, location: { href: 'https://www.example.com/' }, queueMicrotask, addEventListener() {}, setTimeout: () => {}, MutationObserver: class { constructor(f) { mutation = f; } observe() { off = false; } disconnect() { off = true; } }, chrome: { runtime } });
  const old = Object.assign(el(), { dataset: { beedazzle: 'a' }, textContent: 'h1{color:red}' });
  styles.push(old);
  const code = fs.readFileSync(path.join(root, 'extension/css-runtime.js'), 'utf8');
  vm.runInContext(code, context);
  mutation(); await wait(5);
  assert.equal(styles.length, 1, 'what the last version put there stays until the answer');
  ask.open({ mods: [{ id: 'a', css: 'h1{color:blue}', matches: ['https://www.example.com/*'] }] }); await wait(5);
  assert.equal(styles[0].textContent, 'h1{color:blue}');
  const one = mutation;
  vm.runInContext(code, context);
  assert.equal(mutation, one, 'a second copy does nothing');
  // Somebody who changes the same tag back each time.
  for (let i = 0; i < 150 && !off; i++) { styles.length = 0; mutation(); await null; await null; }
  assert.equal(off, true, 'it rests');
  told({ type: 'beedazzle-css', mods: [{ id: 'a', css: 'h1{color:blue}', matches: ['https://www.example.com/*'] }] }); await wait(5);
  delete runtime.id;
  styles.length = 0;
  mutation(); await wait(5);
  assert.equal(styles.length, 0, 'its extension is gone: nothing is put back');
  step('css-runtime.js waits for its answer, runs once, rests when it is fought, and stops with its extension');
}
console.log('\nThe extension installs its own updates only while nobody is using it.');
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
