// A real update of the extension, installed by itself, in a real Chromium: force-installed by policy from an update
// server on this computer, then a newer version put there. Linux, as root (the policy is a file in /etc/opt), with
// Playwright's Chromium:   node test/self-update.e2e.mjs [--real-time]
// The waits are shortened in the copy it packs (2 minutes to 4 seconds, the alarm to a look every second);
// --real-time packs the files as they are and only sees one update through. Nothing leaves this computer: every other
// name fails to resolve, and the proxy is off.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const real = process.argv.includes('--real-time');
const POLICY = '/etc/opt/chrome_for_testing/policies/managed/beedazzle-self-update-test.json';
for (const k of Object.keys(process.env)) if (/proxy/i.test(k)) delete process.env[k];

const started = Date.now();
const step = (t) => console.log(`✔ ${t} (${Math.round((Date.now() - started) / 1000)} s)`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { const v = await Promise.resolve().then(ok).catch(() => null); if (v) return v; await wait(100); }
  throw new Error(`Never happened: ${what}`);
};

// ---------- the update server, the pages and BeeDazzle's server ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beedazzle-self-update-'));
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = path.join(tmp, 'key.pem');
fs.writeFileSync(pem, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
const id = [...crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest().subarray(0, 16)].map((b) => String.fromCharCode(97 + (b >> 4), 97 + (b & 15))).join('');
let live = null, asked = 0, answer = null;
const events = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const url = req.url.split('?')[0], send = (type, text) => { res.writeHead(200, { 'content-type': type }); res.end(text); };
  if (url === '/updates.xml') return send('text/xml', `<?xml version='1.0'?><gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'><app appid='${id}'><updatecheck codebase='${base}/${live}.crx' version='${live}'/></app></gupdate>`);
  if (url.endsWith('.crx')) return send('application/x-chrome-extension', fs.readFileSync(path.join(tmp, url.slice(1))));
  if (url === '/stats/batch/') { events.push(...JSON.parse(body).batch); return send('application/json', '{}'); }
  if (url === '/v1/ai/balance') return send('application/json', JSON.stringify({ available: true, credits: { granted: true, left_usd: 1, grant_usd: 2 }, models: [{ id: 'claude-auto', label: 'Auto', provider: 'anthropic', auto: true }], paid: null }));
  if (url.startsWith('/v1/ai/anthropic/')) {
    asked += 1;
    await new Promise((r) => { answer = r; });
    return send('text/event-stream', [
      ['message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
      ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }], ['content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'The answer.' } }], ['content_block_stop', { index: 0 }],
      ['message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }], ['message_stop', {}],
    ].map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`).join(''));
  }
  if (/^\/(page|other|script)$/.test(url)) return send('text/html', '<!doctype html><title>Page</title><h1>Page</h1><textarea></textarea>');
  res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function pack(version, from = path.join(root, 'extension')) {
  const dir = path.join(tmp, `v${version}`);
  fs.cpSync(from, dir, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...manifest, version, update_url: `${base}/updates.xml` }));
  const file = path.join(dir, 'self-update.js');
  if (!real && fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8'), fast = text.replace('QUIET_MS = 2 * MINUTE', 'QUIET_MS = 4000').replace('chrome.alarms.onAlarm.addListener(look);', 'setInterval(look, 1000);');
    assert.equal(fast.includes('setInterval(look') && fast.includes('QUIET_MS = 4000'), true);
    fs.writeFileSync(file, fast);
  }
  execFileSync(chromium.executablePath(), ['--headless=new', '--no-sandbox', `--user-data-dir=${path.join(tmp, 'pack')}`, `--pack-extension=${dir}`, `--pack-extension-key=${pem}`], { stdio: 'ignore', timeout: 30000 });
  fs.renameSync(`${dir}.crx`, path.join(tmp, `${version}.crx`));
  live = version;
}

let browser;
const worker = () => browser.serviceWorkers().filter((w) => w.url().includes(id)).at(-1);
const inWorker = (fn, arg) => worker().evaluate(fn, arg);
const version = () => inWorker(() => chrome.runtime.getManifest().version);
const local = (o) => inWorker((x) => chrome.storage.local.set(x), o);
const session = (k) => inWorker((x) => chrome.storage.session.get(x), k);
const offer = async (v) => {
  pack(v);
  assert.equal(await inWorker(async () => { const r = await chrome.runtime.requestUpdateCheck(); return r.status ?? r; }), 'update_available');
  await until(async () => (await session('updateReady')).updateReady === v, 'Chrome says that the update is ready');
};
/** Longer than an update needs once everything is quiet. */
const stays = async (v, what) => { await wait(7500); assert.equal(await version(), v, what); };

try {
  fs.mkdirSync(path.dirname(POLICY), { recursive: true });
  fs.writeFileSync(POLICY, JSON.stringify({ ExtensionSettings: { [id]: { installation_mode: 'force_installed', update_url: `${base}/updates.xml`, override_update_url: true } }, DeveloperToolsAvailability: 1 }));
  pack('0.90.1');
  browser = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium', ignoreDefaultArgs: ['--disable-extensions', '--disable-component-extensions-with-background-pages', '--disable-background-networking', '--disable-back-forward-cache'],
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
  });
  await until(async () => (await version()) === '0.90.1', 'the policy installs the first version', 40000);
  step('version 0.90.1 is installed by policy');
  // The page a first install opens.
  const own = () => browser.pages().filter((p) => p.url().startsWith('chrome-extension:'));
  await until(() => own().length, 'the welcome page');
  for (const p of own()) await p.close();
  const css = (color) => ({ id: 'css1', name: 'Color', description: '', matches: ['http://127.0.0.1/*'], css: `h1{color:${color}}`, js: '', enabled: true, createdAt: 1, updatedAt: 1 });
  await local({ analyticsEndpoint: `${base}/stats`, cloudApi: base, brain: 'api', provider: 'beedazzle', accountToken: 'bd_desktop_test', mods: { css1: css('rgb(1, 2, 3)') } });

  const page = await browser.newPage();
  await page.goto(`${base}/page`);
  await page.fill('textarea', 'half typed');
  const color = (p = page) => p.evaluate(() => getComputedStyle(document.querySelector('h1')).color);
  await until(async () => (await color()) === 'rgb(1, 2, 3)', 'the change is on the page');

  if (real) {
    await offer('0.90.2');
    await until(async () => (await version()) === '0.90.2', 'the update installs itself', 240000);
    step('version 0.90.2 installed itself with the waits as they are');
    assert.equal(await page.inputValue('textarea'), 'half typed');
  } else {
    // A page that waits in Chrome's cache for "Back" while the extension is updated.
    const cached = await browser.newPage();
    const back = async (p) => { await p.evaluate(() => { setTimeout(() => history.back(), 50); }); await until(() => p.evaluate(() => location.pathname === '/other' && document.readyState === 'complete'), 'back'); await wait(300); };
    await cached.goto(`${base}/other`);
    await until(async () => (await color(cached)) === 'rgb(1, 2, 3)', 'the change is there');
    await cached.evaluate(() => addEventListener('pageshow', (e) => { if (e.persisted) document.title = 'from the cache'; }));
    await cached.goto(`${base}/script?later`);
    await back(cached);
    const control = await cached.title();
    await cached.goto(`${base}/script?later`);

    const panel = await browser.newPage();
    await panel.goto(`chrome-extension://${id}/quickpanel.html`);
    const box = panel.locator('textarea, [contenteditable="true"]').first();
    await box.fill('half a message');
    await offer('0.90.2');
    await stays('0.90.1', 'the panel is open');
    assert.equal(panel.isClosed(), false);
    assert.equal(await box.evaluate((e) => e.value ?? e.textContent), 'half a message');
    step('a panel with half a message typed stays open');

    // The keybind menu, as the shortcut opens it.
    const openMenu = () => inWorker(async (url) => {
      const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1/page' }).then((t) => (t.length ? t : chrome.tabs.query({}).then((all) => all.filter((x) => x.url === url))));
      const { menuTabs = {} } = await chrome.storage.session.get('menuTabs');
      await chrome.storage.session.set({ menuTabs: { ...menuTabs, [tab.id]: new URL(url).origin } });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['palette.js'] });
    }, `${base}/page`);
    const menus = () => page.evaluate(() => document.querySelectorAll('beedazzle-menu').length);
    await page.bringToFront();
    await openMenu();
    await wait(300);
    await page.keyboard.type('make it blue');
    await panel.close();
    await stays('0.90.1', 'the menu is open');
    assert.equal(await menus(), 1);
    await page.keyboard.press('Enter');
    await until(() => asked === 1, 'what was typed there is sent');
    const log = async () => (await inWorker(() => chrome.storage.local.get('chats'))).chats?.[0]?.log ?? [];
    assert.equal((await log())[0].text, 'make it blue');
    step('the keybind menu with text in it stays, and still sends it');

    await page.keyboard.press('Escape');
    await until(async () => (await menus()) === 0, 'the menu is closed');
    await stays('0.90.1', 'a request is running');
    answer();
    await until(async () => (await log()).some((e) => e.type === 'reply' && e.text === 'The answer.'), 'its answer is in the chat');
    assert.equal(await version(), '0.90.1');
    step('a request ends with its answer in the chat');

    await until(async () => (await version()) === '0.90.2', 'the update installs itself', 30000);
    step('version 0.90.2 installed itself');
    assert.equal(await page.inputValue('textarea'), 'half typed');
    await until(async () => (await session('unread')).unread === 1, 'the number on the icon is back');
    assert.equal(await inWorker(() => chrome.action.getBadgeText({})), '1');
    await until(() => events.find((e) => e.event === 'extension_updated'), 'the update is counted');
    assert.deepEqual((({ self, previous_version }) => ({ self, previous_version }))(events.find((e) => e.event === 'extension_updated').properties), { self: true, previous_version: '0.90.1' });
    step('the typed text, the number on the icon and the count of updates');

    const change = (mod) => local({ mods: mod ? { css1: mod } : {} });
    await change({ ...css('rgb(1, 2, 3)'), enabled: false });
    await until(async () => (await color()) === 'rgb(0, 0, 0)', 'switched off');
    await wait(500);
    assert.equal(await color(), 'rgb(0, 0, 0)', 'and nothing puts it back');
    await change(css('rgb(4, 5, 6)'));
    await until(async () => (await color()) === 'rgb(4, 5, 6)', 'edited');
    await change(null);
    await until(async () => (await color()) === 'rgb(0, 0, 0)', 'deleted');
    step('on the page that stayed open the change is switched off, edited and deleted');
    await openMenu();
    await wait(300);
    assert.equal(await menus(), 1);
    await page.keyboard.type('again');
    await page.keyboard.press('Enter');
    await until(() => asked === 2, 'the menu works there again');
    answer();
    await page.keyboard.press('Escape');
    step('the keybind menu opens and sends there again');

    await change(css('rgb(7, 8, 9)'));
    await back(cached);
    await until(async () => (await color(cached)) === 'rgb(7, 8, 9)', 'a page that comes back with "Back" has the CSS of now');
    step(`"Back" to a page from before the update: ${await cached.title() === 'Page' ? 'loaded again' : 'from the cache'}, with the CSS of now (without an update: ${control === 'Page' ? 'loaded again' : control})`);
    await cached.close();

    // JavaScript of a change runs on an open page: that waits, until the page is gone.
    const settings = await browser.newPage();
    await settings.goto('chrome://extensions/');
    await settings.evaluate((x) => new Promise((r) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r)).then(() => new Promise((r) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: x, userScriptsAccess: true }, r))), id);
    await settings.close();
    await local({ mods: { js1: { ...css('red'), id: 'js1', css: '', js: "document.body.dataset.ran = 'yes'", matches: ['http://localhost/script*'] } } });
    await wait(3500);
    const script = await browser.newPage();
    await script.goto(`${base.replace('127.0.0.1', 'localhost')}/script`);
    await until(() => script.evaluate(() => document.body.dataset.ran), 'the change runs', 5000);
    await script.evaluate(() => history.pushState({}, '', '/elsewhere'));
    await offer('0.90.3');
    await stays('0.90.2', 'JavaScript of a change is on an open page');
    await script.close();
    await until(async () => (await version()) === '0.90.3', 'the next update', 30000);
    step(`a change with JavaScript on an open page holds the next update back, also after the page changed its address; with the page closed 0.90.3 installs itself`);
  }
  console.log('\nThe extension installed its own update.');
} finally {
  await browser?.close().catch(() => {});
  fs.rmSync(POLICY, { force: true });
  server.close();
  server.closeAllConnections();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
