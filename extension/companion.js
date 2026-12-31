import { execTool, modsFor, modSummary, activeTab, editable, undoLatest, loaded } from './actions.js';
import { getMods } from './shared.js';
import { track } from './analytics.js';
import { MODE_SETTING_KEYS, startMode } from './providers.js';
import { hold, using } from './self-update.js';
export const COMPANION = 'http://127.0.0.1:8798';
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function signed(token, parts) {
  const utf8 = new TextEncoder(), key = await crypto.subtle.importKey('raw', utf8.encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, utf8.encode(parts.join('\n'))));
}
// This extension and the app show each other that they hold the pairing's token without sending it
// (desktop/core.mjs, RequestSigns): each request is signed, and so is each answer. Once an app has signed one
// (`companionProves`), only signed answers count. An app from before 0.21.1 doesn't sign and gets the token
// itself until it is updated.
export async function companionFetch(route, body) {
  const { companionToken, companionProves } = await chrome.storage.local.get(['companionToken', 'companionProves']);
  const token = route.startsWith('/pair/') ? null : companionToken;
  const method = body === undefined ? 'GET' : 'POST', sent = body === undefined ? '' : JSON.stringify(body);
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16))), time = String(Date.now());
  const authorization = !token ? null : companionProves ? `BeeDazzle ${await signed(token, ['request', method, route, nonce, time, sent])}` : `Bearer ${token}`;
  const response = await fetch(COMPANION + route, {
    method, headers: { 'content-type': 'application/json', 'x-beedazzle': '1', 'x-beedazzle-extension': chrome.runtime.id, 'x-beedazzle-nonce': nonce, 'x-beedazzle-time': time, ...(authorization ? { authorization } : {}) },
    body: body === undefined ? undefined : sent, signal: AbortSignal.timeout(5000), cache: 'no-store',
  });
  const answer = await response.text();
  const proved = !!token && response.headers.get('x-beedazzle-proof') === await signed(token, ['answer', nonce, String(response.status), answer]);
  // Paired again while this was on its way: the answer says nothing about the new pairing.
  const current = !!token && (await chrome.storage.local.get('companionToken')).companionToken === token;
  if (proved && !companionProves && current) await chrome.storage.local.set({ companionProves: true });
  // Paired with another browser since, or an older app put back: connect again.
  if (response.status === 401) { if (current) await chrome.storage.local.remove(['companionToken', 'companionProves']); }
  else if (token && companionProves && !proved) throw new Error('Something else is answering in place of the BeeDazzle app. Restart the BeeDazzle app, then try again.');
  let data = {};
  try { data = JSON.parse(answer) ?? {}; } catch {}
  if (!response.ok) throw new Error(data.error || 'The BeeDazzle app could not connect.');
  return data;
}

// Pairs with the BeeDazzle app on this computer. The app approves the store extension at once; any other
// copy gets a code to allow in the app, which onCode shows. Resolves once the token is saved.
export async function pairWithApp(onCode = () => {}) {
  const pair = await companionFetch('/pair/start', {});
  if (!pair.approved) onCode(pair.code);
  for (let first = true, deadline = Date.now() + 120000; Date.now() < deadline; first = false) {
    if (!pair.approved || !first) await new Promise((r) => setTimeout(r, 1000));
    const result = await companionFetch('/pair/poll', { id: pair.id });
    if (!result.token) continue;
    await chrome.storage.local.remove('companionProves');
    await chrome.storage.local.set({ companionToken: result.token, brain: 'companion' });
    await chrome.runtime.sendMessage({ type: 'beedazzle-kick' }).catch(() => {});
    track('app_paired', { kind: pair.approved ? 'store' : 'code' });
    return;
  }
  throw new Error('The code expired. Click Connect to try again.');
}

// One dictation sign-in for the app and this extension: send ours if we have one, keep the app's if we
// don't (the app's /ext/account). After "Sign out" here we don't take the app's back until the next Sign in.
const DESKTOP_TOKEN = /^bd_desktop_[A-Za-z0-9]+$/;
export async function shareAccount() {
  const { companionToken, accountToken, accountSignedOut } = await chrome.storage.local.get(['companionToken', 'accountToken', 'accountSignedOut']);
  if (!companionToken) return null;
  const ours = DESKTOP_TOKEN.test(accountToken ?? '') ? accountToken : null;
  const r = await companionFetch('/ext/account', ours ? { token: ours } : {});
  if (ours) return ours;
  if (accountSignedOut || !DESKTOP_TOKEN.test(r?.token ?? '')) return null;
  await chrome.storage.local.set({ accountToken: r.token });
  return r.token;
}

// Every call is pinned to the exact tab and origin selected when the user sent the request.
export async function scopedBrowserCall(command) {
  const { name, input = {}, target } = command;
  if (!target || target.kind !== 'browser') throw new Error('Invalid target.');
  const tab = await chrome.tabs.get(target.tabId);
  if (!editable(tab) || new URL(tab.url).origin !== target.origin) throw new Error('The selected tab navigated to another site. Send a new request there.');
  const allowed = ['get_page', 'query_page', 'find', 'screenshot', 'act', 'run_js', 'reload_tab', 'navigate', 'console_log', 'network_log', 'list_mods', 'save_mod', 'toggle_mod', 'delete_mod', 'undo'];
  if (!allowed.includes(name)) throw new Error('This tool isn’t available through the BeeDazzle app.');
  if ('tab_id' in input || 'matches' in input || 'all' in input) throw new Error('The target is fixed by the user.');
  if (name === 'undo') return undoLatest(tab);
  // Other pages of the same site only: the request stays pinned to it.
  if (name === 'navigate') {
    let url;
    try { url = new URL(input.url, tab.url); } catch { throw new Error('Give a URL on this site.'); }
    if (url.origin !== target.origin) throw new Error(`Stay on ${target.origin}: this request is pinned to it.`);
    const done = loaded(tab.id);
    await chrome.tabs.update(tab.id, { url: url.href });
    const after = await done;
    return { content: JSON.stringify({ url: after?.url ?? url.href, title: after?.title ?? '' }) };
  }
  const site = new URL(target.origin);
  const matches = [`${site.protocol}//${site.hostname}/*`];
  if (input.id) {
    const mod = (await getMods())[input.id];
    if (!mod || mod.matches.length !== 1 || mod.matches[0] !== matches[0]) throw new Error('This change belongs to a different site.');
  }
  if (name === 'list_mods') return { content: JSON.stringify((await modsFor(tab)).filter(m => m.matches.length === 1 && m.matches[0] === matches[0]).map(modSummary)) };
  return execTool(name, { ...input, ...(name === 'save_mod' ? { matches } : {}) }, tab);
}

export async function currentBrowserTarget() {
  const tab = await activeTab('focused');
  if (!editable(tab) || !/^https?:/.test(tab.url)) throw new Error('Open a regular website, not Chrome settings or the Web Store.');
  return { content: JSON.stringify({ protocol: 'beedazzle-browser-1', tab_id: tab.id, url: tab.url, title: tab.title, ai: true }) };
}

// Whether the BeeDazzle app answers on this computer (asking needs no pairing).
export async function appRunning() {
  try { return (await fetch(COMPANION + '/health', { headers: { 'x-beedazzle': '1' }, signal: AbortSignal.timeout(1500), cache: 'no-store' })).ok; } catch { return false; }
}

// Starts the app through the script it registered with Chrome for this extension when they were paired
// (desktop/native-host.mjs), then waits until it answers. The script exits without answering, which
// Chrome reports as an error; only a missing or refused script means the app can't be started.
export const NATIVE_HOST = 'app.beedazzle.open';
export async function startApp() {
  if (await appRunning()) return;
  try {
    await Promise.race([chrome.runtime.sendNativeMessage(NATIVE_HOST, { open: true }), new Promise((r) => setTimeout(r, 4000))]);
  } catch (e) {
    if (!chrome.runtime.sendNativeMessage || /not found|forbidden/i.test(e?.message || '')) throw new Error('Open the BeeDazzle app on this computer. (Chrome can start it once the app is updated and opened once.)');
  }
  for (const until = Date.now() + 30000; Date.now() < until;) {
    await new Promise((r) => setTimeout(r, 700));
    await chrome.storage.session.get('bridgeStatus'); // any extension call keeps the worker awake
    if (await appRunning()) return;
  }
  throw new Error('The BeeDazzle app didn’t start. Open it from your apps menu.');
}

// Runs in the background worker, not the panel: requests keep going with the panel closed. A missed
// poll (the app busy for a moment) is tried again within seconds; after a few in a row the app counts
// as closed and the keepalive alarm looks again every 30 seconds. With another model picked, it carries on
// only until the app's own requests are done.
let polling = false;
const working = (data) => data.browserBusy !== false && (Array.isArray(data.runs) ? data.runs.length > 0 : !!data.busy);
export async function companionLoop({ status, reply, tool, before }) {
  if (polling) return;
  polling = true;
  let missed = 0, shared = false, left = 0;
  try {
    while (true) {
      const s = await chrome.storage.local.get(MODE_SETTING_KEYS);
      if (startMode(s) !== 'companion' && !left) return;
      if (!s.companionToken) { await status({ mode: 'companion', connected: false, agentListening: false, notice: 'Open the BeeDazzle app on this computer, then click Connect.' }); return; }
      try {
        // The app hands its commands over with this answer, so from here until they are done nothing may cut in.
        await hold(async () => {
          const data = await companionFetch('/ext/poll');
          missed = 0;
          left = working(data) ? 2 : Math.max(0, left - 1); // once more after the last one, for its answer
          if (!shared) { shared = true; shareAccount().catch(() => {}); }
          await status({ mode: 'companion', linked: true, connected: true, agentListening: data.agentReady, busy: data.busy, browserBusy: data.browserBusy, runs: Array.isArray(data.runs) ? data.runs.filter((r) => r?.chat).map((r) => ({ chat: r.chat, started: r.started })) : undefined, agent: data.agent, agents: data.agents || [], notice: data.agentReady ? null : 'Sign in to Claude Code or Codex on this computer, then check again in the BeeDazzle app.' });
          for (const c of data.commands || []) await using(async () => {
            if (c.kind === 'reply') return void (await reply(c.text, !!c.error, c.chat, c.stats));
            let result;
            if (c.name !== '__current_tab') before?.(c);
            try { result = await (c.name === '__current_tab' ? currentBrowserTarget() : scopedBrowserCall(c)); } catch (e) { result = { content: e.message, isError: true }; }
            if (c.name !== '__current_tab') result = (await tool(c, result)) ?? result;
            await companionFetch('/ext/result', { id: c.id, result });
          });
        });
      } catch (e) {
        missed += 1;
        if (missed >= 2) await status({ mode: 'companion', connected: false, agentListening: false, notice: e.message });
        if (missed >= 4) return;
        await new Promise((r) => setTimeout(r, 1000 * missed));
        continue;
      }
      await new Promise(r => setTimeout(r, 1000));
    }
  } finally { polling = false; }
}
/** A chat's last few requests with their answers, for a model that starts in the middle of it. */
export function earlier(log) {
  const pairs = [];
  for (const e of log) {
    // A message sent into a request that was still being worked on belongs to it.
    if (e.type === 'user' && e.joined && pairs.length && !pairs.at(-1).reply) pairs.at(-1).request += `\n\n${e.text}`;
    else if (e.type === 'user') pairs.push({ request: e.text, reply: '' });
    else if (e.type === 'reply' && pairs.length && !pairs.at(-1).reply) pairs.at(-1).reply = e.text;
  }
  pairs.pop(); // the request being sent now
  return pairs.filter((p) => p.reply).slice(-4).map((p) => ({ request: p.request.slice(0, 2000), reply: p.reply.slice(0, 4000) }));
}
export async function companionChat(text, tab, chat) {
  tab ||= await activeTab('focused');
  if (!editable(tab)) throw new Error('Open a website first.');
  // The chat's id and its earlier requests and replies: the app remembers each chat apart, and a chat
  // opened again after the app restarted still has what was said.
  const { chats = [] } = await chrome.storage.local.get('chats');
  await companionFetch('/ext/chat', { text, tab_id: tab.id, url: tab.url, title: tab.title, chat, earlier: earlier(chats.find((c) => c.id === chat)?.log || []) });
  return { ok: true, agentListening: true };
}
