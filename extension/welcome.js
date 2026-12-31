// The page Chrome opens when BeeDazzle is installed: sign in, then pick a first change. BeeDazzle AI does it,
// so nothing else is needed. People with Claude Code or Codex go on to connect-app.html.
import { track } from './analytics.js';

const $ = (id) => document.getElementById(id);

async function render() {
  const [{ accountToken, cloudToken }, { account = {} }] = await Promise.all([chrome.storage.local.get(['accountToken', 'cloudToken']), chrome.storage.session.get('account')]);
  const ready = !!(accountToken || cloudToken), waiting = !ready && !!account.linking;
  $('ready').hidden = !ready;
  $('waiting').hidden = !waiting;
  $('start').hidden = ready || waiting;
  $('error').textContent = ready ? '' : account.notice || '';
}

async function signIn() {
  $('error').textContent = '';
  const r = await chrome.runtime.sendMessage({ type: 'beedazzle-account-link' }).catch((e) => ({ ok: false, error: e.message }));
  if (r?.ok === false) $('error').textContent = r.error;
}
$('sign-in').addEventListener('click', signIn);
$('again').addEventListener('click', signIn);

// The panel can only open from a click, so it opens first; then this tab goes to the site and the request is sent.
for (const b of document.querySelectorAll('.try')) {
  b.addEventListener('click', async () => {
    const tab = await chrome.tabs.getCurrent();
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    await chrome.storage.session.set({ firstTry: { tabId: tab.id, text: b.querySelector('b').textContent } });
    chrome.tabs.update(tab.id, { url: b.dataset.url });
  });
}

chrome.storage.onChanged.addListener(() => render().catch(() => {}));
render().catch(() => {});
track('panel_opened', { view: 'setup' });
