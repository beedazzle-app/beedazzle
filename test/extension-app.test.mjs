// The extension's side of the BeeDazzle app (extension/companion.js): starting a closed app through
// Chrome's native messaging, and keeping the connection through a missed poll. A fake app on a spare
// port stands in for the real one, which keeps 127.0.0.1:8798.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { signed } from '../desktop/core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// A fake app: `up` says whether it answers; /ext/poll fails `failPolls` times before it answers.
let refuse = false, atAccount = null;
let up = false, failPolls = 0, polls = 0;
// `signs`: the token this app signs its answers with (none: an app from before that). `heard`: the sign-ins it got.
let signs = null; const heard = [];
const server = http.createServer((req, res) => {
  if (!up) return req.socket.destroy();
  if (req.headers.authorization) heard.push(req.headers.authorization);
  const end = res.end.bind(res);
  res.end = (text = '') => { if (signs && req.headers['x-beedazzle-nonce']) res.setHeader('x-beedazzle-proof', signed(signs, ['answer', req.headers['x-beedazzle-nonce'], String(res.statusCode), text])); return end(text); };
  if (req.url === '/ext/account') { atAccount?.(); res.statusCode = refuse ? 401 : 200; return res.end(JSON.stringify({ token: null })); }
  if (req.url === '/health') return res.end(JSON.stringify({ name: 'BeeDazzle' }));
  if (req.url === '/ext/poll') {
    polls += 1;
    if (failPolls > 0) { failPolls -= 1; res.statusCode = 500; return res.end(JSON.stringify({ error: 'busy for a moment' })); }
    return res.end(JSON.stringify({ commands: [], busy: false, runs: [], agentReady: true, agent: 'claude', agents: [] }));
  }
  res.statusCode = 404; res.end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// The extension's scripts, pointed at the fake app.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beedazzle-ext-app-'));
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
fs.cpSync(path.join(root, 'extension', 'featured'), path.join(dir, 'featured'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'extension')).filter((f) => /\.m?js$/.test(f))) {
  fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(root, 'extension', f), 'utf8').replaceAll('127.0.0.1:8798', `127.0.0.1:${port}`));
}

const event = () => ({ addListener() {} });
const store = { local: { brain: 'companion', companionToken: 'token' }, session: {} };
const area = (name) => ({
  get: async (keys) => Object.fromEntries([].concat(keys ?? Object.keys(store[name])).filter((k) => k in store[name]).map((k) => [k, structuredClone(store[name][k])])),
  set: async (o) => Object.assign(store[name], structuredClone(o)),
  remove: async (keys) => { for (const k of [].concat(keys)) delete store[name][k]; },
});
let native = async () => { throw new Error('Specified native messaging host not found.'); };
const asked = [];
globalThis.chrome = {
  runtime: { id: 'a'.repeat(32), onMessage: event(), sendNativeMessage: (host, message) => { asked.push([host, message]); return native(); } },
  storage: { local: area('local'), session: area('session'), onChanged: event() },
  tabs: { onRemoved: event(), onUpdated: event(), query: async () => [], get: async () => ({}) },
  debugger: { onEvent: event(), onDetach: event() },
  userScripts: { getScripts: async () => [] },
};
const { startApp, companionLoop, companionFetch, NATIVE_HOST } = await import(pathToFileURL(path.join(dir, 'companion.js')).href);
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('a running app is left alone', async () => {
  up = true;
  await startApp();
  assert.deepEqual(asked, []);
});

test('a closed app is started through the native host, which exits without answering', async () => {
  up = false;
  native = async () => { setTimeout(() => { up = true; }, 300); throw new Error('Native host has exited.'); };
  await startApp();
  assert.deepEqual(asked, [[NATIVE_HOST, { open: true }]]);
});

test('an app that Chrome can’t start says to open it', async () => {
  up = false;
  native = async () => { throw new Error('Specified native messaging host not found.'); };
  await assert.rejects(startApp(), /Open the BeeDazzle app on this computer/);
});

test('one missed poll doesn’t mark the app closed', async () => {
  up = true; failPolls = 1; polls = 0;
  const statuses = [];
  const loop = companionLoop({ status: async (s) => { statuses.push(s); if (polls >= 3) store.local.brain = 'local'; }, reply: async () => {}, tool: async () => {} });
  await loop;
  store.local.brain = 'companion';
  assert.ok(polls >= 2);
  assert.ok(statuses.length > 0 && statuses.every((s) => s.connected === true), JSON.stringify(statuses));
});

test('an app that signs its answers is the only one listened to, and never gets the token again', async () => {
  up = true; heard.length = 0; delete store.local.companionProves;
  // An app from before: the token goes along, as it did.
  await companionFetch('/ext/account', {});
  assert.deepEqual(heard, ['Bearer token']); assert.equal(store.local.companionProves, undefined);
  signs = 'token';
  await companionFetch('/ext/account', {});
  assert.equal(store.local.companionProves, true);
  heard.length = 0;
  await companionFetch('/ext/account', {});
  assert.match(heard[0], /^BeeDazzle [0-9a-f]{64}$/);
  // Answers without a signature, or with another token's.
  for (signs of [null, 'guess']) {
    await assert.rejects(companionFetch('/ext/poll'), /Something else is answering/);
    assert.equal(store.local.companionToken, 'token');
  }
  assert(heard.every((h) => !h.includes('Bearer')));
  // Its requests are not carried out.
  signs = null; let done = 0;
  const statuses = [];
  await companionLoop({ status: async (s) => { statuses.push(s); }, reply: async () => { done += 1; }, tool: async () => { done += 1; } });
  assert.equal(done, 0); assert(statuses.every((s) => s.connected === false));
  // A refusal that comes back after pairing again is about the old pairing.
  refuse = true; atAccount = () => { store.local.companionToken = 'newer'; };
  await assert.rejects(companionFetch('/ext/account', {}));
  assert.equal(store.local.companionToken, 'newer');
  atAccount = null; store.local.companionToken = 'token'; store.local.companionProves = true;
  // Refused: paired with another browser since. Connecting starts over.
  refuse = true;
  await assert.rejects(companionFetch('/ext/account', {}));
  assert.equal(store.local.companionToken, undefined); assert.equal(store.local.companionProves, undefined);
  refuse = false; store.local.companionToken = 'token';
});
