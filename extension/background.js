// BeeDazzle background worker. It keeps Chrome's user scripts in step with the saved mods, opens
// the side panel and the keybind menu, and carries out what agents ask for. Agents reach it
// through BeeDazzle Cloud (a WebSocket to api.beedazzle.app, the default) or the local MCP
// bridge (development). It runs here so it keeps working with the panel closed.
import { registerAll, editLog, getMods, userScriptsOn, siteOf, startRun, chatFor } from './shared.js';
import { activeTab, editable, execTool, pinnedTool, quoted, browserTool, describeTool, describeResult, modSummary, modsFor, readPage } from './actions.js';
import { PROVIDERS, API_SETTING_KEYS, MODE_SETTING_KEYS, apiSettings, creditsSaid, runChat, providerErrorText, errorAction, startMode, usableModel } from './providers.js';
import { loadBalance } from './credits.js';
import Anthropic from './lib/anthropic.mjs';
import { companionLoop, earlier, companionChat, companionFetch, startApp, appRunning, shareAccount } from './companion.js';
import { track, flushAnalytics, refreshAccount, identify } from './analytics.js';
import { backToMod, installing, startHub } from './hub.js';
import { aiBusy, askAi, forgetGone, isAsk, resumeAi } from './change-ai.js';
import { Inbox } from './inbox.js';
import { clearOldPreviews, startPreview } from './preview.js';
import { beginWork, endWork, workEvent } from './working.js';
import { syncChanges, syncIfStale, syncSoon } from './sync.js';
import { debugging } from './cdp.js';
import { isPackaged } from './featured-mods.js';
import { isRecordRoomRequest, readRecordRoom } from './featured/needle/asset.js';
import { MENU_MESSAGES, fromMenu, fromOwnPage, menuOpened, startPages } from './pages.js';
import { FIRST_TRY_MS, SCRIPTS_MS, comeBack, hold, renewPages, startSelfUpdate, used, using } from './self-update.js';

const VERSION = chrome.runtime.getManifest().version;
// After an update that this extension installed itself: what the reload took from session storage comes back.
const selfUpdated = comeBack().catch(() => false);
selfUpdated.then((yes) => yes && badge());
const LOCAL_BRIDGE = 'http://127.0.0.1:8799';
const BRIDGE_HEADERS = { 'x-beedazzle-panel': '1' };
const DEFAULT_CLOUD = 'https://api.beedazzle.app';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
const syncScripts = () => registerAll().catch((e) => console.warn('BeeDazzle: registering mods failed', e));
chrome.runtime.onInstalled.addListener(syncScripts);
chrome.runtime.onStartup.addListener(syncScripts);

// `mode`: who answers (providers.js startMode).
async function settings() {
  const s = await chrome.storage.local.get([...MODE_SETTING_KEYS, 'cloudApi']);
  return { mode: startMode(s), token: s.cloudToken ?? null, api: (s.cloudApi || DEFAULT_CLOUD).replace(/\/$/, '') };
}

function browserName() {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'unknown';
  const brand = navigator.userAgentData?.brands?.find((b) => !/Not.?A.?Brand|Chromium/i.test(b.brand))?.brand ?? 'Chrome';
  return `${brand} on ${os}`;
}

// ---------- status shown in the panel and the keybind menu ----------

let status = {};
async function setStatus(patch) {
  const next = { ...status, ...patch };
  if (JSON.stringify(next) === JSON.stringify(status)) return;
  status = next;
  await chrome.storage.session.set({ bridgeStatus: status });
  badge();
}

// ---------- the toolbar icon: working, and replies that came with the panel closed ----------
// An open panel holds a port named 'panel'. Requests run here and in the app, not in the panel, so
// closing it stops nothing: the icon shows "…" while a request works, then how many replies came in
// since the panel was last open.
const panels = new Set();
const menus = new Set(); // the keybind menu holds a port named 'menu' while it is open; nothing is said through it
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'menu') {
    menus.add(port);
    port.onDisconnect.addListener(() => menus.delete(port));
  }
  if (port.name !== 'panel') return;
  panels.add(port);
  port.onDisconnect.addListener(() => panels.delete(port));
  chrome.storage.session.set({ unread: 0 }).then(badge, () => {});
  syncIfStale();
});
async function badge() {
  try {
    const { unread = 0 } = await chrome.storage.session.get('unread');
    const working = Array.isArray(status.runs) ? status.runs.length > 0 : !!status.busy;
    const text = unread ? String(Math.min(unread, 99)) : working ? '…' : '';
    await chrome.action.setBadgeText({ text });
    if (!text) return;
    await chrome.action.setBadgeBackgroundColor({ color: '#FFD739' });
    await chrome.action.setBadgeTextColor?.({ color: '#1C1C12' });
  } catch {}
}

// ---------- running agent tools ----------

async function describeWindows() {
  const wins = await chrome.windows.getAll({ populate: true }).catch(() => []);
  return `Chrome windows:\n${wins.map((w) => `- window ${w.id} (${w.type}${w.focused ? ', focused' : ''}): ${w.tabs?.find((t) => t.active)?.url ?? 'no active tab'}`).join('\n') || '- none'}`;
}

async function runCommand(name, input) {
  if (name === 'reply') {
    runFinished(currentRun(), { ok: true });
    await showReply(input.text);
    return { content: 'Shown to the user.' };
  }
  const browser = await browserTool(name, input);
  if (browser) return browser;
  const tab = input.tab_id != null ? await chrome.tabs.get(input.tab_id).catch(() => null) : await activeTab('focused');
  if (!tab) return { content: input.tab_id != null ? `No tab has id ${input.tab_id}. Use list_tabs.` : `No current tab.\n${await describeWindows()}`, isError: true };
  if (!editable(tab)) return { content: `Tab ${tab.id} is "${tab.title}" (${tab.url ?? 'a browser page'}), which extensions can't read or change. Pick another tab (list_tabs) or ask the user to switch.`, isError: true };
  const out = await execTool(name, input, tab);
  return { ...out, meta: { tab_url: tab.url } };
}

// Runs one call, logs it for the panel, and returns { content, isError, image, meta }. `chat`: the chat of
// an API mode request, which may not be the last one started.
const handleCall = (...call) => using(() => carryOut(...call));
async function carryOut(id, name, input = {}, chat, run = runCommand) {
  if (name === 'reply') return runCommand(name, input);
  await editLog((log) => log.push({ id, type: 'tool', tool: name, text: describeTool(name, input), state: 'working' }), chat);
  let outcome;
  try {
    outcome = await Promise.race([
      run(name, input),
      new Promise((_, reject) => setTimeout(() => reject(new Error('it took longer than 40 seconds in the browser')), 40000)),
    ]);
  } catch (e) {
    outcome = { content: `Tool failed: ${e?.message || e}`, isError: true };
    track('error', { type: 'tool', message: name });
  }
  const waits = needsSwitch(chat, outcome);
  outcome = heard(chat, name, outcome);
  runStep(chat ?? currentRun());
  await editLog((log) => {
    const entry = log.find((e) => e.id === id);
    if (!entry) return;
    if (!waits) entry.text = describeResult(name, input, outcome.content, outcome.isError);
    entry.state = waits ? 'waits' : outcome.isError ? 'error' : 'done';
  }, chat);
  return outcome;
}

// Replies go to the panel's log and to the keybind menu, if it's open where the question came from.
let lastAskTab = null;
// An error (a stopped request, say) is a quiet note rather than a reply. `action`: what the panel offers
// beside it (providers.js errorAction), instead of the addresses in the words. `before`: messages in the log that it
// doesn't answer yet, since they were sent while it was being written.
async function showReply(text, error = false, chat, action, before = []) {
  used();
  await editLog((log) => log.splice(log.findIndex((e) => before.includes(e.id)) >>> 0, 0, { id: `reply-${Date.now()}`, type: error ? 'notice' : 'reply', text: error && text === 'Request cancelled.' ? 'Stopped.' : action === 'add-key' ? creditsSaid(text) : text, ...(action ? { action } : {}) }), chat);
  if (!panels.size) {
    const { unread = 0 } = await chrome.storage.session.get('unread');
    await chrome.storage.session.set({ unread: unread + 1 });
    badge();
  }
  if (lastAskTab != null) chrome.tabs.sendMessage(lastAskTab, { type: 'beedazzle-reply', text }).catch(() => {});
}

// ---------- BeeDazzle Cloud ----------

let ws = null;
let backoff = 1000;
let reconnectTimer = null;

async function cloudConnect() {
  const s = await settings();
  if (s.mode !== 'cloud') {
    ws?.close();
    return;
  }
  if (!s.token) return setStatus({ mode: 'cloud', linked: false, connected: false, agentListening: false });
  if (ws && ws.readyState <= 1) return;
  clearTimeout(reconnectTimer);
  const url = `${s.api.replace(/^http/, 'ws')}/v1/browser`;
  const socket = new WebSocket(url);
  ws = socket;
  socket.onopen = () => {
    socket.send(JSON.stringify({ type: 'hello', token: s.token, version: VERSION, browser_name: browserName(), user_scripts: userScriptsOn() }));
  };
  socket.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    onCloudMessage(socket, msg);
  };
  socket.onclose = async (e) => {
    if (ws === socket) ws = null;
    if (e.code === 4004 || e.code === 4006) {
      // The token was revoked, or the browser was unlinked from the dashboard.
      await chrome.storage.local.remove('cloudToken');
      await setStatus({ mode: 'cloud', linked: false, connected: false, agentListening: false, email: null, notice: e.code === 4006 ? 'This browser was unlinked from your account.' : 'This browser\'s link expired. Link it again.' });
      return;
    }
    await setStatus({ connected: false, agentListening: false });
    reconnectTimer = setTimeout(cloudConnect, backoff);
    backoff = Math.min(backoff * 2, 30000);
  };
  socket.onerror = () => {};
}

async function onCloudMessage(socket, msg) {
  switch (msg.type) {
    case 'ready':
      backoff = 1000;
      await setStatus({ mode: 'cloud', linked: true, connected: true, email: msg.user_email, browserId: msg.browser_id, notice: null });
      if (msg.user_id) identify(msg.user_id).catch(() => {});
      return;
    case 'call': {
      const out = await handleCall(msg.id, msg.tool, msg.input);
      if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'result', id: msg.id, content: out.content, isError: !!out.isError, image: out.image, meta: out.meta }));
      return;
    }
    case 'agent':
      await setStatus({ agentListening: !!msg.listening });
      return;
    case 'ping':
      if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'pong' }));
      return;
    case 'bye':
      return;
  }
}

// "Allow User Scripts" (chrome://extensions, Details) gates saved mods. Chrome doesn't announce the
// switch, so check every few seconds: register the mods as soon as it's on, and tell the server so
// the dashboard's setup checklist and the agent's status tool know.
let scriptsState = null;
function checkScripts() {
  const on = userScriptsOn();
  if (on === scriptsState) return;
  const was = scriptsState;
  scriptsState = on;
  // Also after a restart of this worker, which doesn't know what the switch was before.
  if (on) hold(syncScripts().then(scriptsOn)).catch((e) => console.warn('BeeDazzle: could not carry on', e?.message));
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'state', user_scripts: on }));
}
setInterval(checkScripts, 3000);

// Linking: ask the server for a code, open the approval page, and poll until it's approved.
let linking = false;
async function linkStart() {
  if (linking) return { ok: true };
  const s = await settings();
  const res = await fetch(`${s.api}/v1/device/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ browser_name: browserName() }) });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error ?? `BeeDazzle answered ${res.status}`);
  linking = true;
  await setStatus({ mode: 'cloud', linking: { user_code: d.user_code, verification_uri: d.verification_uri, expires_at: Date.now() + d.expires_in * 1000 }, notice: null });
  chrome.tabs.create({ url: d.verification_uri });
  (async () => {
    try {
      const until = Date.now() + d.expires_in * 1000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, (d.interval ?? 3) * 1000));
        await chrome.storage.session.get('bridgeStatus'); // any extension call keeps the worker awake
        const p = await fetch(`${s.api}/v1/device/poll`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device_code: d.device_code }) }).then((r) => r.json()).catch(() => ({ status: 'pending' }));
        if (p.status === 'pending') continue;
        if (p.status === 'approved') {
          await chrome.storage.local.set({ cloudToken: p.token, brain: 'cloud' });
          await setStatus({ linking: null, linked: true });
          cloudConnect();
        } else {
          await setStatus({ linking: null, notice: p.status === 'denied' ? 'Linking was denied.' : 'The link code expired. Try again.' });
        }
        return;
      }
      await setStatus({ linking: null, notice: 'The link code expired. Try again.' });
    } finally {
      linking = false;
    }
  })();
  return { ok: true, user_code: d.user_code };
}

async function unlink() {
  await chrome.storage.local.remove('cloudToken');
  ws?.close(1000, 'unlinked');
  await setStatus({ mode: 'cloud', linked: false, connected: false, agentListening: false, email: null });
}

// ---------- the BeeDazzle account ----------
// The panel signs in like the desktop app does (device flow, client 'desktop'): that token syncs changes
// (sync.js), dictates and uses BeeDazzle AI. It is kept apart from the browser token above, whatever mode the extension runs in.
// A sign-in under way is kept in session storage (`signIn`), so it goes on after a restart of this worker:
// { code, device, url, interval, until, from, tab, back, then }. `tab` is where the sign-in page is, `back` where
// the person was, and `then` a request they had already typed, sent once they are signed in.
let accountAsking = null; // a code being fetched
let accountPolling = false;
const DESKTOP_TOKEN = /^bd_desktop_[A-Za-z0-9]+$/;
const setAccount = (account) => chrome.storage.session.set({ account });
const signInNow = async () => {
  const { signIn } = await chrome.storage.session.get('signIn');
  return signIn?.until > Date.now() ? signIn : null;
};
const patchSignIn = async (patch) => {
  const signIn = await signInNow();
  if (signIn) await chrome.storage.session.set({ signIn: { ...signIn, ...patch } });
};

// `from`: 'welcome' (its tab goes to the sign-in page and comes back), 'panel', 'advanced settings' or 'palette'.
const accountLink = (o) => (accountAsking ||= linkAccount(o).finally(() => { accountAsking = null; }));
async function linkAccount({ from = 'panel', tab = null, then = null } = {}) {
  const underWay = await signInNow();
  if (underWay) {
    await patchSignIn({ from, ...(then ? { then } : {}) });
    await showSignIn(tab);
    waitForSignIn();
    return { ok: true };
  }
  // Signed in to the BeeDazzle app already? Then that is this sign-in too, with no code to approve.
  await chrome.storage.local.remove('accountSignedOut');
  if (await shareAccount().catch(() => null)) {
    await setAccount({});
    if (then) sendLater(then);
    return { ok: true, shared: true };
  }
  const s = await settings();
  const res = await fetch(`${s.api}/v1/device/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'desktop', name: `BeeDazzle extension in ${browserName()}` }) })
    .catch(() => { throw new Error('Couldn’t reach BeeDazzle. Check your connection and try again.'); });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error ?? `BeeDazzle answered ${res.status}`);
  const until = Date.now() + d.expires_in * 1000;
  await chrome.storage.session.set({ signIn: { code: d.user_code, device: d.device_code, url: d.verification_uri, interval: d.interval ?? 3, until, from, tab: null, back: null, then } });
  await setAccount({ linking: { code: d.user_code, expires_at: until }, notice: null });
  track('sign_in_started', { from });
  await showSignIn(tab);
  waitForSignIn();
  return { ok: true };
}

// Puts the sign-in page in front of the person: in the welcome page's own tab, else in the tab it already has, else in a new one.
async function showSignIn(tab) {
  const signIn = await signInNow();
  if (!signIn) return;
  if (signIn.from === 'welcome' && tab) {
    await chrome.tabs.update(tab.id, { url: signIn.url });
    return patchSignIn({ tab: tab.id, back: null });
  }
  if (tab && tab.id !== signIn.tab) await patchSignIn({ back: tab.id });
  const there = await signInTab(signIn);
  if (there) return chrome.tabs.update(there.id, { active: true });
  const made = await chrome.tabs.create({ url: signIn.url });
  await patchSignIn({ tab: made?.id ?? null });
}

// The tab the sign-in is in, while it is still on that site.
async function signInTab({ tab, url, code }) {
  const on = (t) => { try { return new URL(t.url).origin === new URL(url).origin; } catch { return false; } };
  const ours = tab == null ? null : await chrome.tabs.get(tab).catch(() => null);
  if (ours && on(ours)) return ours;
  return (await chrome.tabs.query({}).catch(() => [])).find((t) => on(t) && t.url.includes(code)) ?? null;
}

async function waitForSignIn() {
  if (accountPolling) return;
  accountPolling = true;
  try {
    for (let run; (run = await signInNow());) {
      await new Promise((r) => setTimeout(r, run.interval * 1000));
      const s = await settings();
      const p = await fetch(`${s.api}/v1/device/poll`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device_code: run.device }) }).then((r) => r.json()).catch(() => ({ status: 'pending' }));
      const now = await signInNow();
      // Signed out or started again meanwhile.
      if (now?.code !== run.code) continue;
      if (p.status === 'approved' && DESKTOP_TOKEN.test(p.token ?? '')) {
        await chrome.storage.local.set({ accountToken: p.token });
        shareAccount().catch(() => {}); // and the app, if it isn't signed in yet
        await hold(signInOver(now, true));
      } else if (p.status === 'approved') {
        // A server from before dictation sign-ins ignores `client` and links a browser instead. That
        // token can't dictate and isn't kept, so say what happened rather than "expired".
        await signInOver(now, false, 'BeeDazzle linked this browser instead of signing in for dictation. Try again later; unlink the extra browser under Security on beedazzle.app.');
      } else if (p.status === 'denied') await signInOver(now, false, 'Sign-in was denied.');
      else if (p.status === 'expired') await signInOver(now, false, 'The sign-in code expired. Try again.');
    }
    const { signIn } = await chrome.storage.session.get('signIn');
    if (signIn) await signInOver(signIn, false, 'The sign-in code expired. Try again.');
  } finally {
    accountPolling = false;
  }
}

// Back to where the person started: welcome.html, which goes on with a first change, or the site they were on.
async function signInOver(signIn, ok, notice) {
  await chrome.storage.session.remove('signIn');
  await setAccount(ok ? {} : { notice });
  if (ok) track('sign_in_done', { from: signIn.from });
  try {
    const there = await signInTab(signIn);
    if (signIn.from === 'welcome') {
      const url = chrome.runtime.getURL('welcome.html');
      if (there) await chrome.tabs.update(there.id, { url });
      else if (ok) await chrome.tabs.create({ url });
    } else if (ok && signIn.back != null && there?.id === signIn.tab) {
      // Only the tab opened for it is closed, and only when the one before is still there.
      const back = await chrome.tabs.get(signIn.back).catch(() => null);
      if (back) {
        if (there.active) await chrome.tabs.update(back.id, { active: true });
        await chrome.tabs.remove(there.id);
      }
    }
  } catch (e) {
    console.warn('BeeDazzle: could not go back after signing in', e?.message);
  }
  if (ok && signIn.then) sendLater(signIn.then);
}

async function accountSignOut() {
  await chrome.storage.session.remove('signIn');
  await chrome.storage.local.remove('accountToken');
  await chrome.storage.local.set({ accountSignedOut: true });
  await setAccount({});
}

// Sends a request typed before the sign-in, on the site it was typed for.
const sendLater = ({ text, tabId, host, from }) => using(async () => {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab && siteOf(tab.url) === host) await sendForThem(text, tab, from);
});
// A request nobody is waiting on in a page: what went wrong goes in its chat.
const sendForThem = (text, tab, from) => sendChat(text, tab, false, from).catch(async (e) => {
  track('error', { type: 'request', message: e?.message || String(e) });
  await showReply(String(e?.message || e), true, await chatFor(siteOf(tab.url)));
});

// ---------- the first try ----------
// welcome.js sends its tab to a site and leaves what was picked there in session storage (`firstTry`). Once that
// tab has that site, the request goes out as if typed in the panel: once, with or without the panel open.
// (FIRST_TRY_MS: a site may first ask about cookies, or a sign-in of its own.)
async function runFirstTry(tabId) {
  const found = await navigator.locks.request('beedazzle-first-try', async () => {
    const { firstTry } = await chrome.storage.session.get('firstTry');
    if (!firstTry || firstTry.tabId !== tabId) return null;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const late = !(Date.now() - firstTry.at < FIRST_TRY_MS);
    if (tab && !late) {
      if (tab.status !== 'complete' || siteOf(tab.url) !== siteOf(firstTry.url)) return null;
      // A page that didn't load has the site's address too, but can't be read.
      const read = await chrome.scripting.executeScript({ target: { tabId }, func: () => location.protocol }).catch(() => null);
      if (!read) return null;
    }
    await chrome.storage.session.remove('firstTry');
    return tab && !late ? { tab, text: firstTry.text } : null;
  });
  if (found) await sendForThem(found.text, found.tab, 'welcome');
}
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === 'complete') hold(runFirstTry(tabId)).catch(() => {}); });

// ---------- Allow User Scripts, when a change needs it ----------
// CSS works without Chrome's switch, so it is asked for only when a change's JavaScript was refused for it. The
// chat then gets one card, and once the switch is on the request is sent again by itself.
const asks = new Map(); // chat -> { text, tab, from, refused }: requests from here that are being worked on
const SCRIPTS_REFUSED = 'Not saved: Chrome’s Allow User Scripts is off, and JavaScript needs it. If CSS alone can do all of what was asked, save that instead. Otherwise stop here and say in one short sentence what the change will do: BeeDazzle shows the user the switch under your answer and sends you this request again once it is on.';
const SCRIPTS_CARD = 'This change needs Allow User Scripts, a switch in Chrome.';
const wantedScripts = async () => (await chrome.storage.session.get('scriptsWanted')).scriptsWanted ?? {};
// Something needs the switch: a request that waits for it, or a saved change that is on (from another computer, say).
const switchNeeded = async () => Object.keys(await wantedScripts()).length > 0 || Object.values(await getMods()).some((m) => m.enabled !== false && !!m.js?.trim());
const changeWanted = (fn) => navigator.locks.request('beedazzle-scripts', async () => {
  const wanted = await wantedScripts();
  if (fn(wanted) === false) return;
  await chrome.storage.session.set({ scriptsWanted: wanted });
  await setStatus({ needScripts: await switchNeeded() });
});

// A save the chat's card explains is a step that waits, not one that failed.
const needsSwitch = (chat, out) => !!out.needScripts && asks.has(chat);
// What a tool call came to, as the agent hears it. A later save that worked (CSS alone) settles it.
function heard(chat, name, out) {
  const { needScripts, ...rest } = out;
  if (name !== 'save_mod') return rest;
  const ask = asks.get(chat);
  if (!ask) {
    // An agent working on its own: the panel only offers the switch.
    if (needScripts) changeWanted((w) => { w[''] = { at: Date.now() }; }).catch(() => {});
    return rest;
  }
  if (needScripts) ask.refused = true;
  else if (!out.isError) ask.refused = false;
  return needScripts ? { ...rest, content: SCRIPTS_REFUSED } : rest;
}

// The request in this chat is over: the card, if the switch is all that is missing.
async function askedFor(chat, ok, ask = asks.get(chat)) {
  if (asks.get(chat) === ask) asks.delete(chat);
  if (!ok || !ask?.refused || userScriptsOn()) return;
  await editLog((log) => log.push({ id: `scripts-${Date.now()}`, type: 'notice', text: SCRIPTS_CARD, action: 'scripts' }), chat);
  await changeWanted((w) => { w[chat] = { text: ask.text, tabId: ask.tab.id, url: ask.tab.url, from: ask.from, at: Date.now() }; });
}
const closeCard = (chat, text) => editLog((log) => {
  for (const e of log) if (e.action === 'scripts') { delete e.action; e.text = text; }
}, chat);
// Something else was asked in that chat meanwhile: that counts now.
async function forgetWanted(chat) {
  if (!(await wantedScripts())[chat]) return;
  await changeWanted((w) => { delete w[chat]; });
  await closeCard(chat, SCRIPTS_CARD);
}

// Without a permission for it, Chrome gives no address for its own pages: a tab with another one went elsewhere.
const onChromePage = (tab) => !tab.url || tab.url.startsWith('chrome:');

// BeeDazzle's Details page in chrome://extensions, where the switch is. `back`: the page on beedazzle.app that asked,
// to come back to; without one it is the page of the request that waits.
async function showScripts(back = null) {
  if (userScriptsOn()) return checkScripts();
  await navigator.locks.request('beedazzle-scripts-tab', async () => {
    const { scriptsTab } = await chrome.storage.session.get('scriptsTab');
    let tab = scriptsTab == null ? null : await chrome.tabs.get(scriptsTab).catch(() => null);
    if (tab && onChromePage(tab)) await chrome.tabs.update(tab.id, { active: true });
    else tab = null;
    if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    else tab = await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}`, ...(back ? { windowId: back.windowId } : {}) });
    await chrome.storage.session.set({ scriptsTab: tab.id, scriptsBack: back && { tabId: back.id, url: back.url } });
  });
  watchSwitch();
}

// While that tab is open, look every second, so that turning it on is noticed at once with the panel closed too. (Asking
// for the tab also keeps this worker awake; one that was stopped all the same looks when the alarm starts it.)
let watching = false;
async function watchSwitch() {
  if (watching) return;
  watching = true;
  try {
    for (const end = Date.now() + 10 * 60 * 1000; Date.now() < end && !userScriptsOn();) {
      const { scriptsTab } = await chrome.storage.session.get('scriptsTab');
      if (scriptsTab == null) return;
      if (!(await chrome.tabs.get(scriptsTab).catch(() => null))) return void (await chrome.storage.session.remove(['scriptsTab', 'scriptsBack'])); // closed: not now
      await new Promise((r) => setTimeout(r, 1000));
    }
    checkScripts();
  } finally {
    watching = false;
  }
}

// The switch is on (within SCRIPTS_MS): back to the page, and the requests that waited for it carry on.
async function scriptsOn() {
  const { scriptsTab, scriptsBack } = await chrome.storage.session.get(['scriptsTab', 'scriptsBack']);
  if (!scriptsBack && !Object.keys(await wantedScripts()).length) return;
  let waited = {};
  await changeWanted((w) => { waited = { ...w }; for (const k of Object.keys(w)) delete w[k]; });
  await chrome.storage.session.remove(['scriptsTab', 'scriptsBack']);
  const chats = Object.entries(waited).filter(([chat]) => chat).sort(([, a], [, b]) => b.at - a.at);
  const page = async (w) => {
    const tab = await chrome.tabs.get(w.tabId).catch(() => null);
    return tab && siteOf(tab.url) === siteOf(w.url) ? tab : null;
  };
  const back = scriptsBack ? await page(scriptsBack) : chats.length ? await page(chats[0][1]) : null;
  if (scriptsTab != null && back) {
    const details = await chrome.tabs.get(scriptsTab).catch(() => null);
    if (details && onChromePage(details)) {
      if (details.active) {
        await chrome.tabs.update(back.id, { active: true });
        if (back.windowId !== details.windowId) await chrome.windows.update(back.windowId, { focused: true }).catch(() => {});
      }
      await chrome.tabs.remove(scriptsTab).catch(() => {});
    }
  }
  for (const [chat, w] of chats) {
    await closeCard(chat, 'Allow User Scripts is on.');
    const tab = await page(w);
    if (tab && !asks.has(chat) && Date.now() - w.at < SCRIPTS_MS) await askAgain(chat, w, tab);
  }
}

async function askAgain(chat, { text, from }, tab) {
  const { mode } = await settings();
  try {
    if (mode === 'api') return void apiStart(text, tab, chat, from);
    if (mode === 'companion') await appAsk(text, tab, chat, from, `Allow User Scripts is on now. Carry on with this: ${text}`);
  } catch (e) {
    await showReply(String(e?.message || e), true, chat);
  }
}

// ---------- the local MCP bridge (development) ----------

let polling = false;
async function localLoop() {
  if (polling) return;
  polling = true;
  try {
    while ((await settings()).mode === 'local') {
      let reply;
      try {
        const res = await fetch(`${LOCAL_BRIDGE}/ext/poll`, { cache: 'no-store', headers: BRIDGE_HEADERS });
        if (!res.ok) throw new Error(`bridge answered ${res.status}`);
        reply = await res.json();
      } catch {
        if ((await settings()).mode === 'local') await setStatus({ mode: 'local', connected: false, agentListening: false });
        return;
      }
      // Another mode was picked while this poll waited: its status is the one that counts now.
      if ((await settings()).mode !== 'local') return;
      await setStatus({ mode: 'local', connected: true, agentListening: !!reply.agentListening });
      for (const cmd of reply.commands ?? []) {
        (async () => {
          if (cmd.kind === 'reload') return chrome.runtime.reload();
          const out = cmd.kind === 'reply' ? await runCommand('reply', { text: cmd.text }) : await handleCall(cmd.id, cmd.name, cmd.input);
          await fetch(`${LOCAL_BRIDGE}/ext/result`, { method: 'POST', headers: BRIDGE_HEADERS, body: JSON.stringify({ id: cmd.id, content: out.content, isError: !!out.isError, image: out.image }) }).catch(() => {});
        })().catch((e) => console.error('BeeDazzle: command failed', e));
      }
    }
  } finally {
    polling = false;
  }
}

// ---------- usage analytics (analytics.js, docs/ANALYTICS.md) ----------
// A request is counted when it is sent and again when its answer comes, under its chat (with the app
// and in API mode) or its mode; never what was asked or answered. The app adds its own count of steps and tokens.
const runs = new Map();
const currentRun = () => status.mode || 'companion';
function runStarted(key, props) {
  track('request_sent', props);
  runs.set(key, { ...props, started: Date.now(), steps: 0 });
}
function runStep(key) {
  const run = runs.get(key);
  if (run) run.steps += 1;
}
function runFinished(key, { ok, stopped = false, stats } = {}) {
  const run = runs.get(key);
  if (!run) return;
  runs.delete(key);
  const { started, steps, ...props } = run;
  track('request_finished', { ...props, ok, stopped: !!(stopped || stats?.stopped), seconds: stats?.seconds ?? (Date.now() - started) / 1000, steps: stats?.steps ?? steps, tokens: stats?.tokens, cost_usd: stats?.cost_usd });
}

// ---------- messages typed by the user (panel or keybind menu) ----------

// `interrupt`: the panel sent this while the agent works on its chat's request. BeeDazzle AI and an own key get it at
// once, in the middle of their work (inbox.js); an agent in the app stops first.
// `from`: where it was typed (the panel, Advanced settings or the keybind menu), for analytics.
const sendChat = (...message) => using(() => send(...message));
async function send(text, tab, interrupt = false, from = 'panel') {
  const mods = (await modsFor(tab)).map(modSummary);
  const { pageErrors = [] } = await chrome.storage.session.get('pageErrors');
  await chrome.storage.session.set({ pageErrors: [] });
  const errors = pageErrors.map((e) => `${e.modName} on ${e.url}: ${e.message}`);
  const host = siteOf(tab.url);
  const s = await settings();
  // With the app, each site's chat runs on its own, beside the others; a message sent into a chat that
  // is working stops it first. A closed app is started first.
  if (s.mode === 'companion') {
    if (!status.connected) await openApp();
    const chat = await chatFor(host), was = interrupt ? asks.get(chat)?.text : '', entry = userEntry(text, host, interrupt);
    apiRuns.get(chat)?.next.push(entry.id);
    await forgetWanted(chat);
    await editLog((log) => log.push(entry), chat);
    lastAskTab = tab.id;
    if (interrupt) await stopRun(chat, true).catch((e) => { replacing.delete(chat); throw e; });
    const said = was ? `This came while you were busy with “${was}”: carry on with that, and where this differs, this counts.\n\n${text}` : text;
    return appAsk(was ? `${was}\n\n${text}` : text, tab, chat, from, said, interrupt).finally(() => replacing.delete(chat));
  }
  // BeeDazzle AI needs only the sign-in: that comes first, and then the request goes out by itself.
  if (s.mode === 'api') {
    const { provider, key } = apiSettings(await chrome.storage.local.get(API_SETTING_KEYS));
    if (provider === 'beedazzle' && !key) {
      await accountLink({ from, tab, then: { text, tabId: tab.id, host, from } });
      return { ok: true, signIn: true };
    }
  }
  const chat = await startRun(host);
  if (s.mode === 'api' && apiRuns.has(chat)) return apiAdd(text, tab, chat, from, host);
  if (interrupt) await stopRun(chat);
  await forgetWanted(chat);
  await editLog((log) => log.push(userEntry(text, host)));
  lastAskTab = tab.id;
  if (s.mode === 'cloud') {
    if (!ws || ws.readyState !== 1) throw new Error(status.linked ? 'Not connected to BeeDazzle right now. It reconnects on its own; try again in a moment.' : 'Link this browser to your BeeDazzle account in Advanced settings first.');
    ws.send(JSON.stringify({ type: 'chat', text, url: tab.url, title: tab.title, mods, errors }));
    runStarted('cloud', { via: 'cloud', from, attachments: 0 });
    return { ok: true, agentListening: !!status.agentListening };
  }
  if (s.mode === 'local') {
    const res = await fetch(`${LOCAL_BRIDGE}/ext/chat`, { method: 'POST', headers: BRIDGE_HEADERS, body: JSON.stringify({ text, url: tab.url, title: tab.title, mods, errors }) });
    if (!res.ok) throw new Error('The local bridge is not running (npm run bridge).');
    runStarted('local', { via: 'local', from, attachments: 0 });
    return { ok: true, agentListening: !!(await res.json()).agentListening };
  }
  apiStart(text, tab, chat, from);
  return { ok: true, agentListening: true };
}

// What someone wrote, for a chat's log. `joined`: while the request before it was still being worked on.
let entries = 0;
const userEntry = (text, host, joined = false) => ({ id: `user-${Date.now()}-${++entries}`, type: 'user', text, ...(host ? { host } : {}), ...(joined ? { joined: true } : {}) });

// A message for a request that runs here: it goes straight in. One that comes just as the request ends isn't lost: it
// waits for that and becomes a request of its own.
async function apiAdd(text, tab, chat, from, host) {
  const entry = userEntry(text, host, true), run = apiRuns.get(chat);
  let joined = join(run, entry, chat);
  await forgetWanted(chat);
  await editLog((log) => log.push(entry), chat);
  lastAskTab = tab.id;
  for (let last = run; !joined && last; last = apiRuns.get(chat)) {
    await last.over;
    if (apiRuns.has(chat)) joined = join(apiRuns.get(chat), entry, chat);
  }
  if (!joined) apiStart(text, tab, chat, from);
  return { ok: true, agentListening: true };
}
function join(run, { id, text }, chat) {
  if (run.stop.signal.aborted || !run.inbox.add(text)) {
    run.next.push(id);
    return false;
  }
  run.later.push(id);
  run.ask.text += `\n\n${text}`;
  const counted = runs.get(chat);
  if (counted) counted.added = (counted.added ?? 0) + 1;
  workEvent(chat, { type: 'message' }, true);
  return true;
}

// A request to the app, which answers in its chat (startCompanion). `said`: the words it gets, when they aren't the person's own.
async function appAsk(text, tab, chat, from, said = text, interrupted = false) {
  asks.set(chat, { text, tab, from });
  const a = (status.agents || []).find((x) => x.name === status.agent);
  if (!appWork.has(chat)) beginWork(chat, 'thinking');
  appWork.set(chat, Date.now() + 10000);
  const sent = await companionChat(said, tab, chat).catch((e) => { asks.delete(chat); endAppWork(chat); throw e; });
  runStarted(chat, { via: 'app', from, agent: status.agent, model: a?.model || a?.models?.[0]?.id, effort: a?.effort, attachments: 0, interrupted });
  return sent;
}

function apiStart(text, tab, chat, from) {
  const ask = { text, tab, from };
  asks.set(chat, ask);
  // `later`: the messages in the log that it hasn't got yet; `next`: those it never gets, since it is ending; `reply`:
  // the answer as far as it is written.
  const run = { stop: new AbortController(), started: Date.now(), inbox: new Inbox(), ask, later: [], next: [], reply: '' };
  apiRuns.set(chat, run);
  run.over = using(apiAsk(text, tab, chat, from, run).then(() => { run.inbox.end(); return askedFor(chat, true, ask); }, async (e) => {
    const waited = run.inbox.end(), stopped = run.stop.signal.aborted;
    askedFor(chat, false, ask);
    runFinished(chat, { ok: false, stopped });
    // A message still waited when it went wrong: once more, with all that was said.
    if (waited.length && !stopped) return void apiStart(ask.text, tab, chat, from);
    if (stopped || e?.name === 'AbortError' || e instanceof Anthropic.APIUserAbortError) {
      if (run.reply.trim()) await showReply(run.reply.trim(), false, chat, undefined, [...run.later, ...run.next]);
      return showReply('Request cancelled.', true, chat, undefined, run.next);
    }
    track('error', { type: 'provider', message: providerErrorText(e) ?? 'API error' });
    const action = errorAction(e);
    return showReply(providerErrorText(e) ?? `API error: ${e?.message || e}`, !!action, chat, action);
  }));
}

// Starts the BeeDazzle app (paired with this browser) and waits until it reports in with its agents.
let opening = null;
function openApp() {
  opening ||= (async () => {
    // Already running (the worker had just woken): only the poll needs starting.
    if (!(await appRunning())) await setStatus({ opening: true });
    try {
      await startApp();
      startCompanion();
      const until = async (ok, tries) => { for (let i = 0; i < tries && !ok(); i++) await new Promise((r) => setTimeout(r, 500)); };
      await until(() => status.connected, 40);
      if (!status.connected) throw new Error('The BeeDazzle app started but hasn’t connected yet. Try again in a moment.');
      // A freshly started app looks for Claude Code and Codex before it takes requests.
      await until(() => status.agentListening, 16);
    } finally {
      opening = null;
      await setStatus({ opening: false });
    }
  })();
  return opening;
}

// What a tool call was given, in a few lines: its code, selector, text, address or steps.
function toolDetail(input = {}) {
  const steps = Array.isArray(input.steps) ? input.steps.map((st) => [st?.action, st?.selector || st?.text || st?.key].filter(Boolean).join(' ')).join('\n') : '';
  return String([input.css, input.js].filter(Boolean).join('\n\n') || input.code || input.selector || input.text || input.url || steps || '').slice(0, 800);
}

// Stops the request the agent is working on and waits until it has: the note that it stopped lands
// in its chat before the next message does. The request may be another model's than the one picked now.
// `replace`: a message takes its place, so the card stays and nothing says that it stopped.
const replacing = new Set();
async function stopRun(chat, replace = false) {
  const run = (status.runs || []).find((r) => r.chat === chat);
  if (!run) return;
  if (replace && run.via !== 'api') {
    replacing.add(chat);
    workEvent(chat, { type: 'message' }, true);
  }
  if (run.via === 'api') apiRuns.get(chat)?.stop.abort();
  else await companionFetch('/ext/cancel', { chat });
  for (let i = 0; i < 75 && (status.runs || []).some((r) => r.chat === chat); i++) await new Promise((r) => setTimeout(r, 200));
  await new Promise((r) => setTimeout(r, 300));
}

// API mode from the panel and the keybind menu: one self-contained turn with the chosen provider. While it
// works, its chat shows as a run (as the app's do), which the panel can stop.
const apiRuns = new Map(); // chat -> { stop, started, … } (apiStart)
// Picking another model stops nothing, so requests here and in the app can run side by side: the panel gets
// both, with who runs each. (undefined: an app from before chats ran on their own.)
let appRuns = [];
const allRuns = () => (appRuns || apiRuns.size ? [...(appRuns || []).map((r) => ({ ...r, via: 'app' })), ...[...apiRuns].map(([chat, r]) => ({ chat, started: r.started, via: 'api' }))] : undefined);
const showRuns = () => setStatus({ runs: allRuns() });
async function apiAsk(text, tab, chat, from, run) {
  try {
    await apiWork(text, tab, chat, from, run);
  } finally {
    // An answer that came without the model (no key, say) takes no messages either.
    if (apiRuns.get(chat) === run) apiRuns.delete(chat);
    await showRuns();
    if (!apiRuns.has(chat)) endWork(chat);
  }
}
async function apiWork(text, tab, chat, from, run) {
  const { provider, key, model: chosen, api } = apiSettings(await chrome.storage.local.get(API_SETTING_KEYS));
  if (!key) return provider === 'beedazzle' ? showReply('Sign in to BeeDazzle first.', true, chat, 'sign-in') : showReply(`Add your ${PROVIDERS[provider].name} API key in Advanced settings first.`, false, chat);
  beginWork(chat, 'reading', run.started);
  await showRuns();
  try {
    // A model picked earlier may need more than free credits: then it's Auto (usableModel).
    const model = provider === 'beedazzle' && chosen !== PROVIDERS.beedazzle.fallbackModel ? usableModel(await loadBalance().catch(() => null), chosen) : chosen;
    run.stop.signal.throwIfAborted();
    await apiTurn(text, tab, chat, { provider, key, model, api, from, run });
  } finally {
    // What it cost: the panels show the credits left.
    if (provider === 'beedazzle') loadBalance({ force: true }).catch(() => {});
  }
}

async function apiTurn(text, tab, chat, { provider, key, model, api, from, run }) {
  let tokens = 0;
  runStarted(chat, { via: 'api', from, agent: provider, model, attachments: 0 });
  const mods = (await modsFor(tab)).map(modSummary);
  let page;
  try {
    page = await readPage(tab);
  } catch (e) {
    page = `<page url=${JSON.stringify(tab.url)}>(could not read it: ${e.message})</page>`;
  }
  // Each request is one turn of its own: what was asked and answered before goes along, whoever answered.
  const { chats = [] } = await chrome.storage.local.get('chats');
  const before = earlier(chats.find((c) => c.id === chat)?.log || []);
  const messages = [{ role: 'user', content: `${page}${before.length ? `\n\n<earlier_in_this_chat>\n${before.map((p) => quoted(JSON.stringify(p))).join('\n')}\n</earlier_in_this_chat>` : ''}\n\n<saved_mods_for_this_page>\n${mods.map((m) => quoted(JSON.stringify(m))).join('\n') || 'none'}\n</saved_mods_for_this_page>\n\n<request>\n${text}\n</request>` }];
  const preview = startPreview(chat, tab);
  await runChat({
    provider,
    Anthropic,
    apiKey: key,
    model,
    api,
    messages,
    inbox: run.inbox,
    signal: run.stop.signal,
    execTool: (name, input) => handleCall(`api-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name, input, chat, (n, i) => pinnedTool(n, i, tab)),
    onEvent: (ev) => {
      workEvent(chat, ev);
      preview.event(ev);
      if (ev.type === 'text') run.reply += ev.delta;
      if (ev.type === 'tool' || ev.type === 'writing' || ev.type === 'again') run.reply = '';
      // An answer is whole and the request goes on with a message: it goes in the chat, before that message.
      if (ev.type === 'answered') {
        if (run.reply.trim()) showReply(run.reply.trim(), false, chat, undefined, [...run.later, ...run.next]);
        run.reply = '';
      }
      if (ev.type === 'heard') run.later.splice(0, ev.count);
      if (ev.type === 'usage') tokens += ev.tokens;
    },
  }).finally(() => preview.end());
  runFinished(chat, { ok: true, stats: tokens ? { tokens } : undefined });
  const reply = run.reply.trim();
  run.reply = '';
  if (!reply) return;
  await showReply(reply, false, chat, undefined, run.next);
  if (!asks.get(chat)?.refused) workEvent(chat, { type: 'done' }, true); // else it waits for Chrome's switch
}

// ---------- the keybind menu ----------

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'open-palette') return;
  const tab = await activeTab('focused');
  if (!editable(tab)) return;
  try {
    await using(async () => {
      await menuOpened(tab);
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['palette.js'] });
    });
  } catch (e) {
    console.warn('BeeDazzle: could not open the menu here', e?.message);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (fromOwnPage(sender)) return onRequest(msg, sender, reply, false);
  // From a web page only the menu may ask, where the person opened it (pages.js).
  if (!MENU_MESSAGES.has(msg?.type)) return false;
  // At once: Chrome opens the panel only while the click that asked for it counts.
  if (msg.type === 'beedazzle-open-panel') return sender?.tab ? onRequest(msg, sender, reply, true) : false;
  fromMenu(sender).then((ok) => {
    if (!ok) reply({ ok: false, error: 'Open the BeeDazzle menu again.' });
    else if (!onRequest(msg, sender, reply, true)) reply();
  }, () => reply({ ok: false }));
  return true;
});

// `menu`: from the keybind menu, which speaks for its own tab only.
function onRequest(msg, sender, reply, menu) {
  const tabFor = async () => (menu ? sender.tab : msg.tabId != null ? chrome.tabs.get(msg.tabId) : activeTab('focused'));
  const answer = (p) => {
    hold(p).then((v) => reply(v ?? { ok: true }), (e) => reply({ ok: false, error: String(e?.message || e) }));
    return true;
  };
  switch (msg?.type) {
    case 'beedazzle-kick':
      cloudConnect();
      localLoop();
      startCompanion();
      checkScripts();
      return false;
    case 'beedazzle-link':
      return answer(linkStart());
    case 'beedazzle-unlink':
      return answer(unlink());
    case 'beedazzle-account-link':
      return answer((async () => {
        const page = sender?.url?.startsWith(chrome.runtime.getURL('')) ? new URL(sender.url).pathname : '';
        if (page === '/welcome.html' && sender.tab) return accountLink({ from: 'welcome', tab: sender.tab });
        return accountLink({ from: page === '/sidepanel.html' ? 'advanced settings' : 'panel', tab: await activeTab('focused') });
      })());
    case 'beedazzle-show-scripts':
      return answer(showScripts());
    case 'beedazzle-account-signout':
      return answer(accountSignOut());
    case 'beedazzle-chat':
      return answer(tabFor().then((tab) => sendChat(String(msg.text ?? '').slice(0, 8000), tab, msg.interrupt === true, menu ? 'palette' : msg.from === 'advanced settings' ? msg.from : 'panel')).catch((e) => {
        track('error', { type: 'request', message: e?.message || String(e) });
        throw e;
      }));
    case 'beedazzle-stop':
      apiRuns.get(msg.chat)?.stop.abort();
      return false;
    case 'beedazzle-track':
      if (/^[a-z][a-z_]{2,40}$/.test(msg.event ?? '')) track(msg.event, msg.props);
      return false;
    case 'beedazzle-palette-state':
      return answer((async () => {
        const tab = await tabFor();
        const s = await settings();
        return { mode: s.mode, status, mods: (await modsFor(tab)).map((m) => ({ id: m.id, name: m.name, description: m.description ?? '', enabled: m.enabled !== false })) };
      })());
    case 'beedazzle-toggle-mod':
      return answer(tabFor().then(async (tab) => {
        if (menu && !(await modsFor(tab)).some((m) => m.id === msg.id)) throw new Error('This change isn’t on this site any more.');
        await browserTool('toggle_mod', { id: msg.id, enabled: !!msg.enabled });
        return { ok: true, tab: tab.id };
      }));
    case 'beedazzle-open-app':
      // `start`: only start it (to pair); otherwise also wait for it to connect.
      return answer(msg.start ? startApp() : openApp());
    case 'beedazzle-open-panel':
      // The menu's click counts for this turn only: a wait before open(), even for a promise that is ready, and Chrome refuses.
      return answer(menu ? chrome.sidePanel.open({ windowId: sender.tab.windowId }) : tabFor().then((tab) => chrome.sidePanel.open({ windowId: tab.windowId })));
  }
  return false;
}

// Send one fixed, data-only 3D asset to the opt-in Spotify user script.
// An extension-relative URL never comes from a request or website.
chrome.runtime.onUserScriptMessage?.addListener((msg, sender, reply) => {
  if (msg?.beedazzle === 'error') {
    recordError(msg, sender).catch(() => {});
    return;
  }
  if (isAsk(msg)) {
    askAi(msg, sender).then((r) => {
      // A name that isn't one of the change's instructions is a mistake in its code: the agent hears of it.
      if (r.why === 'no_such_instruction') recordError({ mod: msg.change, url: sender.url, message: `askAI: no AI instruction is named "${msg.name.slice(0, 40)}".` }, sender).catch(() => {});
      reply(r);
    }, () => reply({ answer: null, why: 'failed' }));
    return true;
  }
  if (!isRecordRoomRequest(msg, sender)) return;
  (async () => {
    const mods = Object.values(await getMods());
    const active = mods.filter(m => m.enabled !== false && m.name === 'Record room' &&
      m.matches?.length === 1 && m.matches[0] === 'https://open.spotify.com/*');
    if (!(await Promise.all(active.map(m => isPackaged(m, 'needle')))).some(Boolean)) return null;
    return readRecordRoom();
  })().then(reply, () => reply(null));
  return true;
});

// Errors that mods throw on page loads, kept for the next message to the agent.
async function recordError(msg, sender) {
  const mod = (await getMods())[msg.mod];
  const { pageErrors = [] } = await chrome.storage.session.get('pageErrors');
  pageErrors.push({ modName: mod?.name ?? String(msg.mod).slice(0, 80), url: String(msg.url ?? sender.url ?? '').slice(0, 1000), message: String(msg.message).slice(0, 1000) });
  await chrome.storage.session.set({ pageErrors: pageErrors.slice(-20) });
}

// ---------- wiring ----------

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.mods) syncSoon();
  if (area === 'local' && changes.mods) switchNeeded().then((needScripts) => needScripts !== !!status.needScripts && setStatus({ needScripts })).catch(() => {});
  if (area === 'local' && changes.mods) forgetGone(changes.mods.oldValue, changes.mods.newValue).catch(() => {});
  if (area === 'local' && (changes.accountToken || changes.cloudToken || changes.cloudApi)) resumeAi();
  if (area === 'local' && (changes.accountToken || changes.cloudToken || changes.cloudApi)) syncSoon(0);
  if (area === 'local' && (changes.accountToken || changes.cloudToken)) refreshAccount().catch(() => {});
  if (area === 'local' && (changes.brain || changes.companionToken || changes.cloudToken || changes.cloudApi)) start();
  else if (area === 'local' && (changes.provider || changes.apiKeys || changes.apiKey || changes.accountToken)) settings().then(async (s) => s.mode === 'api' && setStatus(await apiReady()));
});

// What the app reports. Its agents are kept for the panel's picker, which offers them whatever answers now
// and before the app is open. While another model is picked, only the requests it still runs count.
let keptAgents = '';
async function appStatus({ runs, ...patch }) {
  appRuns = patch.connected ? runs : [];
  showAppWork();
  if (patch.agents?.length) {
    const appAgents = { agent: patch.agent, agents: patch.agents }, json = JSON.stringify(appAgents);
    if (json !== keptAgents) { keptAgents = json; await chrome.storage.local.set({ appAgents }); }
  }
  const { mode } = await settings();
  await setStatus({ ...(mode === 'companion' ? patch : {}), runs: allRuns() });
}

// The app's requests get their working screen from here too: from the moment they are sent, or once the app says they run.
const appWork = new Map(); // chat -> until when it may be missing from the app's list, since it was only just sent
function showAppWork() {
  if (!appRuns) return; // an older app doesn't list them: its answer ends one
  const now = Date.now(), listed = new Set(appRuns.map((r) => r.chat));
  for (const r of appRuns) {
    if (!appWork.has(r.chat) && !apiRuns.has(r.chat)) beginWork(r.chat, 'thinking', r.started);
    appWork.set(r.chat, 0);
  }
  // Off the list: its answer comes right behind, and ends it.
  for (const [chat, until] of appWork) {
    if (listed.has(chat)) continue;
    const due = until || now + 3000;
    appWork.set(chat, due);
    setTimeout(() => { if (appWork.get(chat) === due) endAppWork(chat); }, due - now);
  }
}
function endAppWork(chat) {
  if (appWork.delete(chat) && !apiRuns.has(chat)) endWork(chat);
}

function startCompanion() {
  // Each tool call goes to its request's chat, with what it was given and, if it failed, why.
  const reply = async (text, error, chat, stats) => {
    // Stopped for a message that takes its place: the card goes on with that.
    if (error && text === 'Request cancelled.' && replacing.has(chat)) return runFinished(chat, { ok: false, stopped: true, stats });
    runFinished(chat, { ok: !error, stopped: text === 'Request cancelled.', stats });
    await showReply(text, error, chat);
    if (!error && !asks.get(chat)?.refused) workEvent(chat, { type: 'done' }, true);
    endAppWork(chat);
    await askedFor(chat, !error);
  };
  const tool = async (c, result) => {
    const chat = String(c.target?.memory || '').replace(/^chat:/, '');
    const waits = needsSwitch(chat, result), r = heard(chat, c.name, result);
    runStep(chat);
    workEvent(chat, { type: 'tool_result', name: c.name, isError: !!r.isError });
    await editLog((log) => log.push({
      id: c.id, type: 'tool', tool: c.name, text: describeTool(c.name, c.input), state: waits ? 'waits' : r.isError ? 'error' : 'done',
      ...(toolDetail(c.input) ? { detail: toolDetail(c.input) } : {}), ...(r.isError && !waits ? { error: String(r.content ?? '').slice(0, 400) } : {}),
    }), chat || undefined);
    return r;
  };
  const before = (c) => workEvent(String(c.target?.memory || '').replace(/^chat:/, ''), { type: 'tool', name: c.name, input: c.input }, true);
  return companionLoop({ status: appStatus, reply, tool, before });
}

async function start() {
  flushAnalytics();
  syncChanges();
  refreshAccount().catch(() => {});
  checkScripts();
  waitForSignIn();
  const s = await settings();
  // Something else was picked to answer: what is known about the last one goes at once. (The app says
  // right away whether it's running; the others report in by themselves.)
  const changed = !!status.mode && status.mode !== s.mode;
  const ready = s.mode === 'api' ? await apiReady() : changed && s.mode === 'companion' ? await appReady() : {};
  if ((await settings()).mode !== s.mode) return; // picked again meanwhile, which starts this again
  await setStatus({ mode: s.mode, linked: !!s.token, needScripts: await switchNeeded(), ...(changed ? { connected: false, agentListening: false, busy: false, notice: null, runs: allRuns() } : {}), ...ready });
  if (s.mode === 'cloud') return cloudConnect();
  ws?.close(1000, 'mode changed');
  if (s.mode === 'companion') startCompanion();
  else if (s.mode === 'local') localLoop();
}

async function appReady() {
  const { companionToken, appAgents } = await chrome.storage.local.get(['companionToken', 'appAgents']);
  const connected = !!companionToken && (await appRunning());
  return { ...appAgents, connected, agentListening: connected && !!appAgents?.agents?.some((a) => a.ready) };
}

// Own-key mode is ready once the chosen provider has a key (BeeDazzle's AI: once signed in); the panel
// says which provider it uses.
async function apiReady() {
  const { provider, key } = apiSettings(await chrome.storage.local.get(API_SETTING_KEYS));
  return { connected: !!key, agentListening: !!key, provider: PROVIDERS[provider].name };
}

chrome.alarms.create('beedazzle-keepalive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.windows.onFocusChanged?.addListener((id) => { if (id !== chrome.windows.WINDOW_ID_NONE) syncIfStale(); });
chrome.runtime.onInstalled.addListener(start);
// First install: back to the mod's page somebody came from, or welcome.html, to sign in and pick a first change.
chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  if (reason === 'update') renewPages().catch(() => {});
  if (reason === 'update' && previousVersion !== VERSION) track('extension_updated', { reason, previous_version: previousVersion, self: await selfUpdated });
  if (reason !== 'install') return;
  track('extension_installed', { reason });
  if (!(await backToMod())) chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});
// The mod hub (hub.js): installs asked for by beedazzle.app, update checks, "Share publicly". Started
// last, so its message listener comes after the one above.
startHub({ showScripts });
clearOldPreviews().catch(() => {});
// What pages get: their changes' CSS, and nothing else of what is stored (pages.js).
startPages();
// Its own updates, when nothing below is going on (self-update.js has the rules).
startSelfUpdate((now) => ({
  mode: status.mode,
  panels: panels.size, menus: menus.size,
  runs: allRuns()?.length ?? 0, busy: !!status.busy, opening: !!opening,
  requests: [...runs].map(([key, r]) => ({ key, started: r.started })),
  sent: asks.size + appWork.size + replacing.size,
  linking: linking || !!accountAsking,
  installing: installing(), asking: aiBusy(), debugging: debugging(now),
}));
start();

