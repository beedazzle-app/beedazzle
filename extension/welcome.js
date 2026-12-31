// The page Chrome opens when BeeDazzle is installed: sign in, then pick a first change. BeeDazzle AI does it,
// so nothing else is needed. People with Claude Code or Codex go on to connect-app.html, by themselves when the
// BeeDazzle app is already running.
import { track } from './analytics.js';
import { appRunning } from './companion.js';

const $ = (id) => document.getElementById(id);
const here = chrome.tabs.getCurrent();
let tab = null;
here.then((t) => { tab = t; });

let seen = '';
async function render() {
  const [{ accountToken, cloudToken }, { account = {} }] = await Promise.all([chrome.storage.local.get(['accountToken', 'cloudToken']), chrome.storage.session.get('account')]);
  const ready = !!(accountToken || cloudToken), waiting = !ready && !!account.linking;
  $('ready').hidden = !ready;
  $('waiting').hidden = !waiting;
  $('start').hidden = ready || waiting;
  $('error').textContent = ready ? '' : account.notice || '';
  // Chrome keeps a new extension's icon behind the puzzle piece until it is pinned.
  $('puzzle').hidden = (await chrome.action.getUserSettings().catch(() => null))?.isOnToolbar !== false;
  const view = ready ? 'ready' : waiting ? '' : 'start';
  if (view && view !== seen) track('welcome_seen', { view: (seen = view) });
}

async function signIn() {
  $('error').textContent = '';
  const r = await chrome.runtime.sendMessage({ type: 'beedazzle-account-link' }).catch((e) => ({ ok: false, error: e.message }));
  if (r?.ok === false) $('error').textContent = r.error;
}
$('sign-in').addEventListener('click', signIn);
$('again').addEventListener('click', signIn);

// The panel opens only from the click itself, so that comes first. Then this tab goes to the site, and the
// background sends what was picked once it is there (runFirstTry).
for (const b of document.querySelectorAll('.try')) {
  b.addEventListener('click', async () => {
    if (tab) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    const { id } = tab ?? (await here), { url } = b.dataset;
    track('first_try_picked', { domain: new URL(url).hostname });
    await chrome.storage.session.set({ firstTry: { tabId: id, text: b.querySelector('b').textContent, url, at: Date.now() } });
    chrome.tabs.update(id, { url });
  });
}

async function start() {
  const { accountToken, cloudToken } = await chrome.storage.local.get(['accountToken', 'cloudToken']);
  if (!accountToken && !cloudToken && (await appRunning())) return location.replace('connect-app.html');
  chrome.storage.onChanged.addListener(() => render().catch(() => {}));
  chrome.action.onUserSettingsChanged?.addListener(() => render().catch(() => {}));
  await render();
}
start().catch(() => {});
