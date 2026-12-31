// The real background worker (extension/background.js) in a copy of its own, against a fake `chrome` and a fake
// BeeDazzle server whose answers a test writes event by event, for test/working.test.mjs.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (ok, what) => {
  for (let i = 0; i < 400; i++) { const v = await ok(); if (v) return v; await wait(10); }
  throw new Error(`Never happened: ${what}`);
};

/** `local`, `session`: what is stored to begin with; `prepare(page)`: what is on pages. */
export async function harness(local = {}, session = {}, prepare = () => {}) {
  // ---------- the server: each request for an answer waits in `asked` until the test writes it ----------
  const asked = [], app = { on: false, chats: [], commands: [], results: [], cancelled: [], runs: [] };
  const server = http.createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part;
    const body = text.startsWith('{') ? JSON.parse(text) : {}, url = req.url.split('?')[0];
    const json = (data, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (url === '/v1/ai/balance') return json({ available: true, credits: { granted: true, left_usd: 5, grant_usd: 10, spots_left: 9 }, models: ['claude-auto', 'gpt-6.2-sol'].map((id) => ({ id, label: id, provider: id.startsWith('gpt') ? 'openai' : 'anthropic' })), paid: null });
    if (url.startsWith('/v1/ai/anthropic/') || url.startsWith('/v1/ai/openai/')) return void asked.push(answerOf(url.includes('anthropic'), body, res));
    if (app.on && (url === '/health' || url.startsWith('/ext/'))) {
      if (url === '/ext/poll') return json({ commands: app.commands.splice(0), busy: app.runs.length > 0, browserBusy: app.runs.length > 0, runs: app.runs, agentReady: true, agent: 'claude', agents: [{ name: 'claude', label: 'Claude Code', installed: true, ready: true, models: [] }] });
      if (url === '/ext/chat') app.chats.push(body);
      if (url === '/ext/result') app.results.push(body);
      if (url === '/ext/cancel') app.cancelled.push(body.chat);
      return json({ ok: true });
    }
    return url === '/health' ? req.socket.destroy() : json({ error: 'not here' }, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  // One answer, in either format: started(), think(title, tokens), text(words), step(name) then json(piece), and end().
  function answerOf(claude, body, res) {
    let index = -1, open = false, kind = '', begun = false;
    const a = { body, closed: false };
    res.on('close', () => { a.closed = !res.writableEnded; });
    const ev = (type, d = {}) => res.write(claude ? `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n` : `data: ${JSON.stringify({ choices: [d] })}\n\n`);
    const close = () => { if (claude && open) ev('content_block_stop', { index }); open = false; };
    const block = (what, content_block) => { a.started(); if (kind === what && open) return; close(); index++; open = true; kind = what; if (claude) ev('content_block_start', { index, content_block }); };
    return Object.assign(a, {
      started() {
        if (begun) return;
        begun = true;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        if (claude) ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      },
      think(title = '', tokens = null) { block('thinking', { type: 'thinking', thinking: '', signature: '' }); if (claude) ev('content_block_delta', { index, delta: { type: 'thinking_delta', thinking: title && `${title}\n`, estimated_tokens: tokens } }); },
      text(words) { block('text', { type: 'text', text: '' }); ev('content_block_delta', claude ? { index, delta: { type: 'text_delta', text: words } } : { delta: { content: words } }); },
      step(name) { kind = ''; block('tool', { type: 'tool_use', id: `t${index}`, name, input: {} }); if (!claude) ev('', { delta: { tool_calls: [{ index, id: `c${index}`, function: { name, arguments: '' } }] } }); },
      json(piece) { ev('content_block_delta', claude ? { index, delta: { type: 'input_json_delta', partial_json: piece } } : { delta: { tool_calls: [{ index, function: { arguments: piece } }] } }); },
      call(name, input) { a.step(name); a.json(JSON.stringify(input)); a.end(); },
      say(words) { a.text(words); a.end(); },
      end() {
        close();
        const step = kind === 'tool';
        if (claude) { ev('message_delta', { delta: { stop_reason: step ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }); ev('message_stop'); }
        else ev('', { delta: {}, finish_reason: step ? 'tool_calls' : 'stop' });
        res.end();
      },
      fail(status, error) { if (begun) return res.destroy(); res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error })); },
    });
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beedazzle-working-'));
  fs.cpSync(path.join(root, 'extension'), dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(dir, f), 'utf8').replaceAll('http://127.0.0.1:8798', base));

  // ---------- the fake chrome ----------
  const event = () => { const fns = []; return { addListener: (f) => fns.push(f), removeListener() {}, fns }; };
  const store = { local: { cloudApi: base, accountToken: 'bd_desktop_test', analyticsEndpoint: `${base}/analytics`, mods: {}, ...local }, session };
  const onChanged = event(), onMessage = event(), onUpdated = event(), writes = [];
  const area = (name) => ({
    get: async (keys) => Object.fromEntries([].concat(keys ?? Object.keys(store[name])).filter((k) => k in store[name]).map((k) => [k, structuredClone(store[name][k])])),
    set: async (o) => {
      const changes = {};
      for (const [k, v] of Object.entries(o)) { if (JSON.stringify(store[name][k]) === JSON.stringify(v)) continue; changes[k] = { oldValue: store[name][k], newValue: v }; store[name][k] = structuredClone(v); if (k.startsWith('work:')) writes.push({ at: Date.now(), key: k, work: structuredClone(v) }); }
      if (Object.keys(changes).length) for (const f of onChanged.fns) f(changes, name);
    },
    remove: async (keys) => { const changes = {}; for (const k of [].concat(keys)) if (k in store[name]) { changes[k] = { oldValue: store[name][k] }; delete store[name][k]; } if (Object.keys(changes).length) for (const f of onChanged.fns) f(changes, name); },
  });
  const EXT = `chrome-extension://${'a'.repeat(32)}/`;
  // What was put in pages; `gate`: a promise that a save waits for; `sheets`: the CSS that insertCSS left in each document.
  const page = { calls: [], gate: null, sheets: {} };
  prepare(page);
  const docOf = (id) => `${id} ${tabOf(id).loads ?? 0} ${new URL(tabOf(id).url).origin}`; // a new one for each load
  const tabs = [{ id: 1, windowId: 1, active: true, status: 'complete', title: 'News', url: 'https://news.example.com/a' }, { id: 2, windowId: 1, active: false, status: 'complete', title: 'Shop', url: 'https://shop.example.com/' }];
  const tabOf = (id) => { const t = tabs.find((x) => x.id === id); if (!t) throw new Error(`No tab with id: ${id}`); return t; };
  const covers = (p, url) => p === '<all_urls>' || new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace('*://', 'https?://').replace(/\*/g, '.*')}$`).test(url);
  globalThis.chrome = {
    sidePanel: { setPanelBehavior: async () => {} },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    runtime: { id: 'a'.repeat(32), getManifest: () => ({ version: '0.0.1' }), getURL: (p) => EXT + p, onInstalled: event(), onStartup: event(), onConnect: event(), onMessage, onMessageExternal: event(), onUserScriptMessage: event(), getPlatformInfo: async () => ({}), sendMessage: async () => {}, sendNativeMessage: async () => { throw new Error('no app'); } },
    commands: { onCommand: event() },
    debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async () => ({}), onEvent: event(), onDetach: event() },
    storage: { local: area('local'), session: area('session'), onChanged },
    alarms: { create() {}, onAlarm: event() },
    windows: { WINDOW_ID_NONE: -1, onRemoved: event(), getAll: async () => [{ id: 1, type: 'normal', focused: true, tabs }], update: async () => {} },
    tabs: { query: async (q = {}) => tabs.filter((t) => (!q.active || t.active) && (!q.url || [].concat(q.url).some((p) => covers(p, t.url)))), get: async (id) => ({ ...tabOf(id) }), onUpdated, onRemoved: event(), sendMessage: async () => {}, reload: async () => {}, create: async (o) => o, update: async (id, o) => Object.assign(tabOf(id), o), remove: async () => {} },
    scripting: {
      executeScript: async ({ target, func, args }) => {
        page.calls.push({ tab: target.tabId, what: func?.name, args });
        if (func?.name === 'updateCSS' && page.gate) await page.gate;
        if (func?.name === 'originHere') return [{ documentId: docOf(target.tabId), result: new URL(tabOf(target.tabId).url).origin }];
        return [{ result: func?.name === 'pageOutline' ? { url: tabOf(target.tabId).url, title: '', outline: '<body>', truncated: false } : { ok: true } }];
      },
      insertCSS: async ({ target, css }) => {
        if (target.documentIds?.[0] !== docOf(target.tabId)) throw new Error('No document with that id');
        page.calls.push({ tab: target.tabId, what: 'insertCSS', css });
        (page.sheets[target.documentIds[0]] ??= []).push(css);
      },
      removeCSS: async ({ target, css }) => {
        if (target.documentIds?.[0] !== docOf(target.tabId)) throw new Error('No document with that id');
        page.calls.push({ tab: target.tabId, what: 'removeCSS', css });
        const sheets = page.sheets[target.documentIds[0]] ?? [], at = sheets.indexOf(css);
        if (at >= 0) sheets.splice(at, 1);
      },
    },
    userScripts: { getScripts: () => { throw new Error('off'); } },
  };
  if (!globalThis.navigator?.locks) {
    const chains = new Map();
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', locks: { request(name, fn) { const run = (chains.get(name) ?? Promise.resolve()).then(fn); chains.set(name, run.catch(() => {})); return run; } } } });
  }

  const from = { id: chrome.runtime.id, origin: EXT.slice(0, -1), url: `${EXT}quickpanel.html` };
  const send = (msg) => new Promise((resolve) => { for (const f of onMessage.fns) if (f(msg, from, resolve) === true) return; resolve(undefined); });
  const chatOn = (host) => store.local.siteChats?.[host];
  const h = {
    store, asked, app, page, tabs, writes, send, dir, chatOn,
    say: (text, tabId = 1, more = {}) => send({ type: 'beedazzle-chat', text, tabId, ...more }),
    log: (host = 'news.example.com') => store.local.chats?.find((c) => c.id === chatOn(host))?.log ?? [],
    said: (host) => h.log(host).filter((e) => e.type !== 'tool').map((e) => `${e.type}: ${e.text}`),
    work: (host = 'news.example.com') => store.session[`work:${chatOn(host)}`],
    next: (n) => until(() => asked[n - 1], `answer ${n} is asked for`),
    events: () => (store.local.analyticsQueue ?? []).map((e) => ({ event: e.event, ...e.properties })),
    done: (host = 'news.example.com') => until(() => !(store.session.bridgeStatus?.runs ?? []).some((r) => r.chat === chatOn(host)) && !h.work(host), 'the request is over'),
    close: () => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
  await import(pathToFileURL(path.join(dir, 'background.js')).href);
  await until(() => store.session.bridgeStatus?.mode, 'the background is ready');
  return h;
}
