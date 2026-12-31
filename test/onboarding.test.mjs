// Somebody new, without an app, a key or an agent (extension/background.js): signing in, the request that waited
// for it, the first try from welcome.html, Allow User Scripts when a change needs it, and what free credits run on.
// The real background against a fake `chrome`, with a fake BeeDazzle server and app on a spare port.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const step = (t) => console.log(`✔ ${t}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what) => {
  for (let i = 0; i < 160; i++) { const v = await ok(); if (v) return v; await wait(50); }
  throw new Error(`Never happened: ${what}`);
};

// ---------- the fake BeeDazzle server, and the fake app ----------
const AUTO = { id: 'claude-auto', label: 'Auto', provider: 'anthropic', auto: true };
const SITE = 'https://beedazzle.app';
const server = { codes: 0, answer: 'pending', models: [AUTO], asked: [], turns: [], app: false, appChats: [], appCommands: [], appResults: [] };
const events = (blocks, stop) => [
  ['message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
  ...blocks.flatMap((b, index) => [
    ['content_block_start', { index, content_block: b.type === 'text' ? { type: 'text', text: '' } : { type: 'tool_use', id: `t${Math.random()}`, name: b.name, input: {} } }],
    ['content_block_delta', { index, delta: b.type === 'text' ? { type: 'text_delta', text: b.text } : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }],
    ['content_block_stop', { index }],
  ]),
  ['message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }],
  ['message_stop', {}],
].map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`).join('');
const http1 = http.createServer(async (req, res) => {
  let text = '';
  for await (const part of req) text += part;
  const body = text.startsWith('{') ? JSON.parse(text) : {}, url = req.url.split('?')[0];
  const json = (data, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (url === '/v1/device/start') {
    server.answer = 'pending';
    const code = `CODE-${++server.codes}`;
    return json({ user_code: code, device_code: `dev-${code}`, verification_uri: `${SITE}/link?code=${code}`, expires_in: 600, interval: 0.05 });
  }
  if (url === '/v1/device/poll') return json(server.answer === 'approved' ? { status: 'approved', token: 'bd_desktop_test' } : { status: server.answer });
  if (url === '/v1/ai/balance') return json({ available: true, credits: { granted: true, left_usd: 1.5, grant_usd: 2, spots_left: 1000000 }, models: server.models, paid: null });
  if (url.startsWith('/v1/ai/anthropic/')) {
    server.asked.push({ body, token: req.headers.authorization || req.headers['x-api-key'] });
    const turn = server.turns.shift() ?? { text: 'Done.' };
    if (turn.status) return json({ type: 'error', error: turn.error }, turn.status);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    return res.end(turn.tool ? events([{ type: 'tool_use', name: turn.tool, input: turn.input }], 'tool_use') : events([{ type: 'text', text: turn.text }], 'end_turn'));
  }
  if (url === '/health' || url.startsWith('/ext/')) {
    if (!server.app) return req.socket.destroy();
    if (url === '/ext/poll') return json({ commands: server.appCommands.splice(0), busy: false, browserBusy: false, runs: [], agentReady: true, agent: 'claude', agents: [{ name: 'claude', label: 'Claude Code', installed: true, ready: true, models: [] }] });
    if (url === '/ext/chat') server.appChats.push(body);
    if (url === '/ext/result') server.appResults.push(body);
    return json({ ok: true, name: 'BeeDazzle' });
  }
  return json({ error: 'not here' }, 404);
});
await new Promise((r) => http1.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${http1.address().port}`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beedazzle-onboarding-'));
fs.cpSync(path.join(root, 'extension'), dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(dir, f), 'utf8').replaceAll('http://127.0.0.1:8798', base));

// ---------- the fake chrome: tabs that can be opened, moved and closed ----------
const event = () => { const fns = []; return { addListener: (f) => fns.push(f), removeListener() {}, fns }; };
const store = { local: { cloudApi: base, analyticsEndpoint: `${base}/analytics`, mods: {} }, session: {} };
const reloaded = [], focused = [], onInstalled = event();
const onChanged = event(), onMessage = event(), onExternal = event(), onUpdated = event();
const area = (name) => ({
  get: async (keys) => Object.fromEntries([].concat(keys ?? Object.keys(store[name])).filter((k) => k in store[name]).map((k) => [k, structuredClone(store[name][k])])),
  set: async (o) => {
    const changes = {};
    for (const [k, v] of Object.entries(o)) { if (JSON.stringify(store[name][k]) === JSON.stringify(v)) continue; changes[k] = { oldValue: store[name][k], newValue: v }; store[name][k] = structuredClone(v); }
    if (Object.keys(changes).length) for (const f of onChanged.fns) f(changes, name);
  },
  remove: async (keys) => { const changes = {}; for (const k of [].concat(keys)) if (k in store[name]) { changes[k] = { oldValue: store[name][k] }; delete store[name][k]; } if (Object.keys(changes).length) for (const f of onChanged.fns) f(changes, name); },
});
const EXT = `chrome-extension://${'a'.repeat(32)}/`;
let tabs = [], ids = 10, scripts = false, readable = true, clicked = true;
const tabOf = (id) => { const t = tabs.find((x) => x.id === id); if (!t) throw new Error(`No tab with id: ${id}`); return t; };
const activate = (t) => { for (const x of tabs) x.active = x === t; };
const newTab = (url, props = {}) => { const t = { id: ++ids, windowId: 1, active: false, status: 'complete', title: '', url, ...props }; tabs.push(t); if (props.active !== false) activate(t); return t; };
const loaded = (id, url) => { const t = tabOf(id); if (url) t.url = url; t.status = 'complete'; for (const f of onUpdated.fns) f(id, { status: 'complete' }, t); };
globalThis.chrome = {
  sidePanel: { setPanelBehavior: async () => {}, open: async () => {} },
  action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
  runtime: { id: 'a'.repeat(32), getManifest: () => ({ version: '0.0.1' }), getURL: (p) => EXT + p, onInstalled, onStartup: event(), onConnect: event(), onMessage, onMessageExternal: onExternal, onUserScriptMessage: event(), getPlatformInfo: async () => ({}), sendMessage: async () => {}, sendNativeMessage: async () => { throw new Error('no app'); } },
  commands: { onCommand: event() },
  debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async () => ({}), onEvent: event(), onDetach: event() },
  storage: { local: area('local'), session: area('session'), onChanged },
  alarms: { create() {}, onAlarm: event() },
  windows: { WINDOW_ID_NONE: -1, onRemoved: event(), getLastFocused: async () => ({ id: 1, type: 'normal' }), update: async (id) => { focused.push(id); return { id }; }, getAll: async () => [{ id: 1, type: 'normal', focused: true, tabs }] },
  tabs: {
    query: async (q = {}) => tabs.filter((t) => (!q.active || t.active) && (!q.url || (typeof q.url === 'string' && t.url.startsWith(q.url.replace(/\*$/, ''))))), get: async (id) => ({ ...tabOf(id) }), onUpdated, onRemoved: event(), sendMessage: async () => {}, reload: async (id) => { tabOf(id); reloaded.push(id); },
    create: async ({ url, windowId = 1 }) => ({ ...newTab(url, { windowId }) }),
    update: async (id, o) => { const t = tabOf(id); if (o.url) Object.assign(t, { url: o.url, status: 'loading' }); if (o.active) activate(t); return { ...t }; },
    remove: async (id) => { tabOf(id); tabs = tabs.filter((t) => t.id !== id); },
  },
  scripting: { executeScript: async ({ target, func }) => { if (target.documentIds) return [{ result: clicked }]; if (!readable) throw new Error('Cannot access contents'); return [{ result: func?.name === 'pageOutline' ? { url: tabOf(target.tabId).url, title: '', outline: '<body>', truncated: false } : { ok: true } }]; } },
  userScripts: { getScripts: () => { if (!scripts) throw new Error('off'); return Promise.resolve([]); }, register: async () => {}, unregister: async () => {}, configureWorld: async () => {}, execute: async () => [{ result: { ok: true } }] },
};
if (!globalThis.navigator?.locks) {
  const chains = new Map();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', locks: { request(name, fn) { const run = (chains.get(name) ?? Promise.resolve()).then(fn); chains.set(name, run.catch(() => {})); return run; } } } });
}

const from = (page, tab) => ({ id: chrome.runtime.id, origin: EXT.slice(0, -1), url: EXT + page, ...(tab ? { tab } : {}) });
const send = (msg, sender = from('quickpanel.html')) => new Promise((resolve) => { for (const f of onMessage.fns) if (f(msg, sender, resolve) === true) return; resolve(undefined); });
const external = (msg, origin = SITE) => new Promise((resolve) => { for (const f of onExternal.fns) if (f(msg, { url: `${origin}/link`, origin, tab: { id: 1 } }, resolve) === true) return; resolve(undefined); });
const logOf = (host) => store.local.chats?.find((c) => c.id === store.local.siteChats?.[host])?.log ?? [];
const said = (host) => logOf(host).map((e) => `${e.type}: ${e.text}`);
const requests = () => server.asked.map((a) => /<request>\\n(.*?)\\n<\/request>/.exec(JSON.stringify(a.body.messages))?.[1]);
const CSS = { name: 'Quiet', description: 'x', matches: ['https://news.example.com/*'], css: 'aside{display:none}', js: '' };
const JS = { ...CSS, name: 'Loud', css: '', js: 'document.title = "x"' };

let failed = false;
try {
  const news = newTab('https://news.example.com/');
  await import(pathToFileURL(path.join(dir, 'background.js')).href);
  await until(() => store.session.bridgeStatus?.mode === 'api', 'somebody new starts on BeeDazzle AI');
  assert.equal(store.session.bridgeStatus.connected, false);
  step('somebody new starts on BeeDazzle AI, not signed in');

  // Typed before signing in: the sign-in comes first and the request follows by itself.
  const r = await send({ type: 'beedazzle-chat', text: 'hide the sidebar', tabId: news.id });
  assert.deepEqual(r, { ok: true, signIn: true });
  const code = store.session.account.linking.code;
  const signIn = tabs.find((t) => t.url.includes(code));
  assert.ok(signIn?.active, 'the sign-in page is in front');
  assert.equal(server.asked.length, 0);

  // The page asks whose code it has.
  assert.deepEqual(await external({ type: 'beedazzle-signin-check', code }), { ok: true, mine: true });
  assert.deepEqual(await external({ type: 'beedazzle-signin-check', code: 'EVIL-CODE' }), { ok: true, mine: false });
  for (const odd of [undefined, '', null, 7, [code], { code }]) assert.deepEqual(await external({ type: 'beedazzle-signin-check', code: odd }), { ok: true, mine: false });
  for (const other of ['https://example.com', 'https://beedazzle.app.example.com', 'http://beedazzle.app']) assert.equal(await external({ type: 'beedazzle-signin-check', code }, other), undefined, other);
  const { account } = store.session;
  store.session.account = { linking: { code, expires_at: Date.now() - 1 } };
  assert.deepEqual(await external({ type: 'beedazzle-signin-check', code }), { ok: true, mine: false });
  store.session.account = account;
  step('the website learns whether a code is this extension’s own, and nothing else');

  // Asked again before it is done: the same code and tab.
  await send({ type: 'beedazzle-account-link' });
  assert.deepEqual([server.codes, tabs.length], [1, 2]);

  server.turns = [{ tool: 'save_mod', input: CSS }, { text: 'The sidebar is gone.' }];
  server.answer = 'approved';
  await until(() => said('news.example.com').includes('reply: The sidebar is gone.'), 'the waiting request runs');
  assert.deepEqual(tabs.map((t) => [t.id, t.active]), [[news.id, true]], 'the sign-in tab closes and the site is back');
  assert.deepEqual([requests()[0], requests().length], ['hide the sidebar', 2]);
  assert.equal(said('news.example.com').filter((x) => x === 'user: hide the sidebar').length, 1);
  assert.equal(server.asked[0].body.model, 'claude-auto');
  assert.equal(Object.values(store.local.mods)[0].name, 'Quiet');
  assert.deepEqual(await external({ type: 'beedazzle-signin-check', code }), { ok: true, mine: false });
  step('a request typed before signing in is sent once signed in, back on its site');

  // From welcome.html: the same tab goes to the sign-in and comes back.
  await send({ type: 'beedazzle-account-signout' });
  const welcome = newTab(`${EXT}welcome.html`);
  await send({ type: 'beedazzle-account-link' }, from('welcome.html', welcome));
  assert.match(tabOf(welcome.id).url, /\/link\?code=CODE-2/);
  assert.equal(tabs.length, 2);
  server.answer = 'approved';
  await until(() => tabOf(welcome.id).url === `${EXT}welcome.html`, 'back on welcome.html');
  assert.equal(store.local.accountToken, 'bd_desktop_test');
  step('a sign-in from the welcome page comes back to it');

  // A denied one says so there, and leaves nothing waiting.
  await send({ type: 'beedazzle-account-signout' });
  await send({ type: 'beedazzle-account-link' }, from('welcome.html', welcome));
  server.answer = 'denied';
  await until(() => store.session.account?.notice === 'Sign-in was denied.' && tabOf(welcome.id).url === `${EXT}welcome.html`, 'a denied sign-in');
  assert.equal(store.session.signIn, undefined);
  await chrome.storage.local.set({ accountToken: 'bd_desktop_test' });

  // The first try: once, when that tab has that site.
  server.asked = [];
  const pick = (text, url, at = Date.now()) => chrome.storage.session.set({ firstTry: { tabId: welcome.id, text, url, at } });
  await pick('Make it wider', 'https://wiki.example.org/bees');
  loaded(news.id);
  loaded(welcome.id, 'https://consent.example.net/');
  readable = false;
  loaded(welcome.id, 'https://wiki.example.org/bees'); // an error page: the site's address, but nothing to read
  await wait(150);
  assert.equal(server.asked.length, 0, 'not before the site is there');
  readable = true;
  loaded(welcome.id);
  loaded(welcome.id);
  await until(() => said('wiki.example.org').includes('reply: Done.'), 'the first try is answered');
  loaded(welcome.id);
  await wait(150);
  assert.deepEqual([requests(), store.session.firstTry], [['Make it wider'], undefined]);
  await pick('Too late', 'https://wiki.example.org/bees', Date.now() - 3600e3);
  loaded(welcome.id);
  await wait(150);
  assert.deepEqual([requests(), store.session.firstTry], [['Make it wider'], undefined]);
  step('the first try is sent once, when its site has loaded, with the panel closed');

  // JavaScript with the switch off: one card, and the request again once it is on.
  server.asked = [];
  server.turns = [{ tool: 'save_mod', input: JS }, { text: 'It needs the switch.' }];
  await send({ type: 'beedazzle-chat', text: 'make it loud', tabId: news.id });
  const card = () => logOf('news.example.com').filter((e) => e.action === 'scripts');
  await until(() => card().length === 1 && store.session.bridgeStatus.needScripts, 'the card');
  assert.match(JSON.stringify(server.asked[1].body.messages), /Not saved/);
  assert.equal(logOf('news.example.com').findLast((e) => e.type === 'tool').state, 'waits', 'not shown as failed');
  await send({ type: 'beedazzle-show-scripts' });
  const details = tabs.find((t) => t.url.startsWith('chrome://extensions'));
  assert.ok(details.active);
  await send({ type: 'beedazzle-show-scripts' });
  assert.equal(tabs.filter((t) => t.url.startsWith('chrome:')).length, 1, 'the same tab again');
  server.turns = [{ tool: 'save_mod', input: JS }, { text: 'Loud now.' }];
  scripts = true;
  send({ type: 'beedazzle-kick' });
  send({ type: 'beedazzle-kick' });
  await until(() => said('news.example.com').at(-1) === 'reply: Loud now.', 'it carries on by itself');
  await wait(100);
  assert.deepEqual([requests().filter((x) => x === 'make it loud').length, server.asked.length], [4, 4]);
  assert.deepEqual([card().length, tabs.some((t) => t.url.startsWith('chrome:')), tabOf(news.id).active], [0, false, true]);
  assert.ok(Object.values(store.local.mods).some((m) => m.name === 'Loud'));
  step('Allow User Scripts is asked for by the change that needs it, which then carries on');

  // "Show me the switch" on a mod's page: the same switch, and back to that page.
  const MOD = `${SITE}/mods/maya/calm`, switches = () => tabs.filter((t) => t.url.startsWith('chrome:'));
  const show = (tab, props = {}) => new Promise((resolve) => {
    const sender = { id: undefined, origin: SITE, url: tab.url, tab: { ...tab }, frameId: 0, documentId: `doc-${tab.id}`, ...props };
    if (!onExternal.fns.map((f) => f({ type: 'beedazzle-scripts-show' }, sender, resolve)).includes(true)) resolve(undefined);
  });
  scripts = false;
  await wait(1100); // the background sees that it is off
  await send({ type: 'beedazzle-kick' });
  const mod = newTab(MOD, { windowId: 2 });
  assert.equal((await new Promise((resolve) => onExternal.fns.forEach((f) => f({ type: 'beedazzle-hub-hello' }, { origin: SITE, url: MOD }, resolve)))).scripts_show, true);
  clicked = false;
  assert.equal((await show(mod)).ok, false, 'no click');
  clicked = true;
  assert.equal((await show(mod, { frameId: 4 })).ok, false, 'in a frame');
  assert.equal((await show(mod, { documentId: undefined })).ok, false);
  assert.equal((await show(mod, { tab: undefined })).ok, false);
  for (const origin of ['https://example.com', 'https://beedazzle.app.example.com', 'http://beedazzle.app', 'null']) assert.equal(await show(mod, { origin }), undefined, origin);
  assert.equal(switches().length, 0, 'nothing opened for any of these');
  assert.deepEqual(await Promise.all([show(mod), show(mod), show(mod)]), [{ ok: true }, { ok: true }, { ok: true }]);
  assert.deepEqual(switches().map((t) => [t.active, t.windowId]), [[true, 2]], 'one tab, in the page’s own window');
  const asked = server.asked.length;
  scripts = true; // with no panel open, nothing tells the background
  await until(() => !switches().length && tabOf(mod.id).active, 'back on the mod’s page');
  assert.deepEqual([server.asked.length, store.session.scriptsTab, store.session.scriptsBack], [asked, undefined, undefined]);
  // On already: nothing to show.
  assert.deepEqual(await show(mod), { ok: true });
  assert.equal(switches().length, 0);
  // The person closes it: nobody is taken anywhere later on.
  scripts = false;
  await send({ type: 'beedazzle-kick' });
  await show(mod);
  await chrome.tabs.remove(switches()[0].id);
  activate(tabOf(news.id));
  await until(() => !store.session.scriptsBack, 'closed: not now');
  scripts = true;
  await send({ type: 'beedazzle-kick' });
  await wait(100);
  assert.ok(tabOf(news.id).active);
  // It went to another page, or the mod's page did: neither is touched.
  scripts = false;
  await send({ type: 'beedazzle-kick' });
  await show(mod);
  const moved = switches()[0];
  moved.url = 'https://example.org/';
  await show(mod);
  assert.deepEqual([switches().length, tabOf(moved.id).url], [1, 'https://example.org/'], 'a new one');
  tabOf(mod.id).url = 'https://example.org/';
  scripts = true;
  await until(() => !store.session.scriptsBack, 'the switch is seen');
  await wait(100);
  assert.equal(tabOf(mod.id).active, false);
  tabs = tabs.filter((t) => t.id === news.id);
  activate(tabOf(news.id));
  step('beedazzle.app can show the switch after a real click, and the person is back on the mod’s page once it is on');

  // The first install: back to the mod's page, else welcome.html.
  const minutes = (n) => ({ lastAccessed: Date.now() - n * 60000, active: false });
  const installed = async (open, reason = 'install') => {
    const before = [...tabs];
    reloaded.length = focused.length = 0;
    const made = open.map(([url, props]) => newTab(url, props));
    onInstalled.fns.forEach((f) => f({ reason, previousVersion: '0.0.0' }));
    await wait(60);
    const front = tabs.find((t) => t.active), welcomes = tabs.filter((t) => t.url === `${EXT}welcome.html`).length;
    tabs = before;
    activate(tabOf(news.id));
    return [welcomes, reloaded.map((id) => made.findIndex((t) => t.id === id)), made.indexOf(front), [...focused]];
  };
  const store2 = ['https://chromewebstore.google.com/detail/beedazzle/x', { lastAccessed: Date.now() }];
  assert.deepEqual(await installed([[MOD, minutes(2)], store2]), [0, [0], 0, [1]], 'its page, loaded again once and in front');
  assert.deepEqual(await installed([[MOD, minutes(9)], [`${SITE}/mods/maya/other/?ref=x#code`, minutes(3)], store2]), [0, [1], 1, [1]], 'the one used last');
  assert.deepEqual(await installed([[MOD, { ...minutes(2), windowId: 7 }], store2]), [0, [0], 0, [7]], 'in another window');
  assert.deepEqual(await installed([[MOD, minutes(31)]]), [1, [], -1, []], 'too long ago');
  for (const url of [`${SITE}/mods`, `${SITE}/mods/new`, `${SITE}/mods/new?mod=x`, `${SITE}/mods/new/x`, `${SITE}/mods/maya`, `${SITE}/mods/maya/calm/history`, `${SITE}/mods/maya/%2e%2e`, `${SITE}/mods/../dashboard/x`, `${SITE}/dashboard/mods/maya/calm`,
    'http://beedazzle.app/mods/maya/calm', 'https://beedazzle.app:8443/mods/maya/calm', 'https://beedazzle.app.example.com/mods/maya/calm', 'https://beedazzle.app@example.com/mods/maya/calm', 'https://www.beedazzle.app/mods/maya/calm', 'https://example.com/https://beedazzle.app/mods/maya/calm'])
    assert.deepEqual(await installed([[url, minutes(1)]]), [1, [], -1, []], url);
  assert.deepEqual(await installed([[MOD, { active: false }]]), [1, [], -1, []], 'nobody knows when it was used');
  assert.deepEqual(await installed([[MOD, minutes(1)]], 'update'), [0, [], -1, []], 'an update touches nothing');
  const { reload } = chrome.tabs;
  chrome.tabs.reload = async () => { throw new Error('No tab with that id'); };
  assert.equal((await installed([[MOD, minutes(1)]]))[0], 1, 'closed meanwhile');
  chrome.tabs.reload = reload;
  step('a first install goes back to the mod’s page somebody came from, loaded again once');

  // CSS alone never asks, and neither does JavaScript that a CSS save replaced.
  scripts = false;
  server.turns = [{ tool: 'save_mod', input: { ...JS, name: 'Third' } }, { tool: 'save_mod', input: { ...CSS, name: 'Third' } }, { text: 'Done with CSS.' }];
  await send({ type: 'beedazzle-chat', text: 'third', tabId: news.id });
  await until(() => said('news.example.com').at(-1) === 'reply: Done with CSS.', 'CSS instead');
  await wait(100);
  assert.equal(card().length, 0);
  // “Loud” is saved and on, so the switch is still needed; once it is off, nothing needs it.
  assert.equal(store.session.bridgeStatus.needScripts, true);
  await chrome.storage.local.set({ mods: Object.fromEntries(Object.entries(store.local.mods).filter(([, m]) => !m.js)) });
  await until(() => !store.session.bridgeStatus.needScripts, 'nothing needs the switch');
  // Something else asked meanwhile: the old request isn't sent again.
  server.turns = [{ tool: 'save_mod', input: { ...JS, name: 'Fourth' } }, { text: 'Needs it.' }];
  await send({ type: 'beedazzle-chat', text: 'fourth', tabId: news.id });
  await until(() => card().length === 1, 'the card again');
  await send({ type: 'beedazzle-chat', text: 'never mind', tabId: news.id });
  await until(() => requests().at(-1) === 'never mind' && said('news.example.com').at(-1) === 'reply: Done.', 'the next request');
  const count = server.asked.length;
  scripts = true;
  send({ type: 'beedazzle-kick' });
  await wait(200);
  assert.deepEqual([server.asked.length, card().length], [count, 0]);
  step('CSS never asks for it, and a request that was replaced isn’t sent again');

  // Free credits: a model picked earlier is Auto, and stays saved for when it can be used.
  const opus = { beedazzle: 'claude-opus-5-5' };
  await chrome.storage.local.set({ provider: 'beedazzle', models: opus });
  await send({ type: 'beedazzle-chat', text: 'five', tabId: news.id });
  await until(() => requests().at(-1) === 'five', 'five');
  assert.equal(server.asked.at(-1).body.model, 'claude-auto');
  assert.deepEqual(store.local.models, opus);
  await until(() => !store.session.bridgeStatus.runs?.length, 'five is done');
  server.models = [AUTO, { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'anthropic' }];
  store.session.aiBalance.at = 0;
  await send({ type: 'beedazzle-chat', text: 'six', tabId: news.id });
  await until(() => requests().at(-1) === 'six', 'six');
  assert.equal(server.asked.at(-1).body.model, 'claude-opus-5-5');
  step('free credits run on Auto, and the model picked earlier is back with a plan');

  // Used up: the server's first sentence, with the ways on under it.
  await until(() => !store.session.bridgeStatus.runs?.length, 'six is done');
  server.turns = [{ status: 402, error: { type: 'out_of_credits', message: 'Your credits are used up. Pick a plan at https://example.com/plan, or add your own key.' } }];
  await send({ type: 'beedazzle-chat', text: 'seven', tabId: news.id });
  const last = await until(() => logOf('news.example.com').find((e) => e.action === 'add-key'), 'used up');
  assert.equal(last.text, 'Your credits are used up.');
  step('used-up credits say so in one sentence');

  // The first saved change is counted once, and nothing on the way says what was asked or where it was typed.
  const queue = store.local.analyticsQueue ?? [], times = (name) => queue.filter((e) => e.event === name).length;
  assert.deepEqual([times('first_change_saved'), times('sign_in_started'), times('sign_in_done')], [1, 3, 2], queue.map((e) => e.event).join());
  assert.doesNotMatch(JSON.stringify(queue), /sidebar|make it|CODE-|bd_desktop_test|\/bees/);

  // With the app: the same card, and the app gets the request again.
  server.app = true;
  scripts = false;
  await chrome.storage.local.set({ companionToken: 'token', brain: 'companion' });
  await until(() => store.session.bridgeStatus.mode === 'companion' && store.session.bridgeStatus.agentListening, 'the app answers');
  await send({ type: 'beedazzle-chat', text: 'eight', tabId: news.id });
  const chat = server.appChats[0].chat;
  server.appCommands.push({ kind: 'tool', id: 'c1', name: 'save_mod', input: { name: 'Eight', description: 'x', js: 'x()' }, target: { kind: 'browser', tabId: news.id, origin: 'https://news.example.com', memory: `chat:${chat}` } });
  await until(() => server.appResults.length, 'the app’s save');
  assert.match(server.appResults[0].result.content, /^Not saved/);
  assert.equal('needScripts' in server.appResults[0].result, false);
  server.appCommands.push({ kind: 'reply', text: 'Needs the switch.', chat });
  await until(() => card().length === 1, 'the card with the app');
  scripts = true;
  send({ type: 'beedazzle-kick' });
  await until(() => server.appChats.length === 2, 'the app carries on');
  assert.match(server.appChats[1].text, /Allow User Scripts is on now\. Carry on with this: eight/);
  assert.equal(said('news.example.com').filter((x) => x === 'user: eight').length, 1);
  step('with the app it works the same');
  console.log('all passed');
} catch (e) {
  failed = true;
  console.error('FAILED:', e?.stack || e, said('news.example.com'));
} finally {
  http1.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0); // the background's loops would otherwise keep running
