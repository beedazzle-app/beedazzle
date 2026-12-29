// The window that asks before a change sends words from its pages to BeeDazzle AI (opened by change-ai.js
// the first time a change calls askAI, or from the panel). It shows what is saved in this browser: the
// change's sites and its AI instructions, set as text, never as HTML. Allow keeps the yes and runs the
// change again on the pages that are open; Not now keeps the no, and the panel can still allow it later.
import { applyNow } from './actions.js';
import { aiSignedIn, setAiAllowed, usesAi } from './change-ai.js';
import { aiAnswersText, loadBalance } from './credits.js';
import { describeAsk, describeMatch } from './match-words.js';
import { getMods } from './shared.js';

const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get('change') || '';
let mod = null;
let signedIn = false;

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

function render() {
  document.title = `Let “${mod.name}” use AI? · BeeDazzle`;
  $('title').textContent = `Let “${mod.name}” use AI?`;
  $('by').textContent = mod.source?.handle ? `One of your changes, from @${mod.source.handle}` : 'One of your changes';
  $('sites').replaceChildren(...mod.matches.map((p) => {
    const { text, wide } = describeMatch(p);
    const li = el('li', wide ? 'wide' : '');
    li.append(wide ? el('strong', '', text) : el('span', '', text), el('code', 'pattern', p));
    return li;
  }));
  $('asks').replaceChildren(...mod.ai.map((job) => {
    const li = el('li');
    li.append(el('strong', '', describeAsk(job)), el('span', '', job.instructions));
    return li;
  }));
  $('details').hidden = false;
  $('yes').disabled = false;
}

async function showLeft() {
  signedIn = await aiSignedIn();
  $('yes').textContent = signedIn ? 'Allow' : 'Sign in and allow';
  const balance = signedIn ? await loadBalance({ force: true }).catch(() => null) : null;
  const text = signedIn ? (balance && !balance.change_ai ? 'AI for changes isn’t turned on at BeeDazzle yet. Once it is, this change can use it.' : aiAnswersText(balance)) : 'This needs your BeeDazzle account: plans include AI answers for your changes, and without one you get some free to try.';
  $('left').hidden = !text;
  $('left').textContent = text;
}

function gone() {
  $('title').textContent = 'Nothing to allow';
  $('by').textContent = 'This change was deleted, or doesn’t use AI any more.';
  $('yes').hidden = true;
  $('no').textContent = 'Close';
}

async function closeWindow() {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id != null) return void (await chrome.tabs.remove(tab.id));
  } catch {}
  window.close();
}

$('yes').addEventListener('click', async () => {
  $('yes').disabled = $('no').disabled = true;
  try {
    // What is saved now, in case it changed while this window was open: then look at it again first.
    const now = (await getMods())[id];
    if (!usesAi(now)) return gone();
    if (JSON.stringify([now.matches, now.ai]) !== JSON.stringify([mod.matches, mod.ai])) {
      mod = now;
      render();
      $('status').textContent = 'This change was just edited. Check it again.';
      return;
    }
    await setAiAllowed(mod, true);
    if (!signedIn) {
      const r = await chrome.runtime.sendMessage({ type: 'beedazzle-account-link' });
      if (r?.ok === false) throw new Error(r.error || 'Couldn’t start signing in. Use Sign in in the BeeDazzle panel.');
    }
    if (mod.enabled !== false) for (const tab of await chrome.tabs.query({ url: mod.matches, discarded: false })) await applyNow(mod, tab).catch(() => {});
    await closeWindow();
  } catch (e) {
    $('status').className = 'status bad';
    $('status').textContent = String(e?.message || e);
  } finally {
    $('yes').disabled = $('no').disabled = false;
  }
});
$('no').addEventListener('click', async () => {
  if (mod) await setAiAllowed(mod, false).catch(() => {});
  closeWindow();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeWindow();
});

mod = (await getMods())[id] ?? null;
if (!usesAi(mod)) {
  mod = null;
  gone();
} else {
  render();
  $('no').focus();
  showLeft();
}
