// The side panel: one conversation with your agent about the site in the current tab, a composer with
// a model picker (a local model through the app, or a cloud one; how long it thinks) and dictation, and
// the site's saved changes behind the site name at the top.
import { activeTab, editable, modsFor, deleteMod, undoLatest } from './actions.js';
import { availableChanges, forTab } from './featured-mods.js';
import { bindSwitch, renderFeatured } from './featured-panel.js';
import { companionFetch, pairWithApp } from './companion.js';
import { userScriptsOn, openChat, forgetChat } from './shared.js';
import { Dictation } from './dictate.js';
import { renderMarkdown } from './markdown.js';
import { track, analyticsOn, setAnalytics } from './analytics.js';
import { PROVIDERS, API_SETTING_KEYS, MODE_SETTING_KEYS, apiSettings, beedazzleModels, usableModel, addKeyUrl, planUrl, startMode } from './providers.js';
import { ideasFor } from './ideas.js';
import { aiAnswersText, loadBalance, creditsText, outOfCredits, plansOn, usedUpText } from './credits.js';
import { WorkCard, catSrc } from './work-card.js';
import { phaseOf, startWork } from './work.js';
import { aiState, setAiAllowed, usesAi } from './change-ai.js';

const $ = (id) => document.getElementById(id);
const DEFAULT_API = 'https://api.beedazzle.app';
// The app sends each agent's models, the model picked for it and the thinking level (resolved there,
// so High unless another was picked). An older app sends neither: each agent is then one row.
const AGENT_LABELS = { claude: 'Claude Code', codex: 'Codex' };
const ICON = {
  check: '<svg viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7"/></svg>',
  cross: '<svg viewBox="0 0 16 16"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg>',
  waits: '<svg viewBox="0 0 16 16"><path d="M4.5 8h7"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg>',
  laptop: '<svg class="place" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="7" rx="1.2"/><path d="M1.5 12.8h13"/></svg>',
  cloud: '<svg class="place" viewBox="0 0 16 16"><path d="M4.6 12.5h6.6a2.8 2.8 0 0 0 .5-5.55 3.9 3.9 0 0 0-7.5-.85A3.25 3.25 0 0 0 4.6 12.5Z"/></svg>',
  share: '<svg viewBox="0 0 16 16"><path d="M8 10V2.5M5 5.5l3-3 3 3"/><path d="M3 9v4h10V9"/></svg>',
};

let current = null; // the active tab
let status = {}; // the background's connection status
let account = {}; // sign-in in progress, from the background
let signedIn = false;
let paired = false; // paired with the BeeDazzle app (it may be closed right now)
let log = []; // the shown chat's entries
let chats = []; // kept chats, newest first (shared.js)
let chatId = ''; // the chat this site shows
let run = { chat: '', started: 0 }; // the chat the last request was sent from, and when
let ai = {}; // API mode's provider, model and sign-in (providers.js apiSettings)
let balance = null; // BeeDazzle's AI credits (credits.js)
let appAgents = {}; // the app's agents as last reported (background.js), for when it's closed or not in use
let linked = false; // this browser is linked to the account, for agents that connect through it
const ui = { open: new Set(), busySince: 0, pairCode: null, connecting: false, opening: false, dictation: null, waitingForMic: false, micAfterSignIn: false, pick: null, tab: 'local', drawn: '', jump: false, sending: false, scripts: userScriptsOn(), openedScripts: false, waiting: '', stopping: '' };

const hostOf = (tab) => (editable(tab) && /^https?:/.test(tab?.url) ? new URL(tab.url).hostname.replace(/^www\./, '') : null);
const site = () => hostOf(current) || '';
// The request working in a chat: the app runs each chat's on its own. (An older app reports one
// request at a time, as busy.)
const runOf = (id) => (Array.isArray(status.runs) ? status.runs.find((r) => r.chat === id) : status.busy && status.browserBusy !== false && run.chat === id ? { chat: id, started: run.started } : null);
// What each request is doing (background.js, working.js): it is there for as long as the request runs. The background's
// list of requests can say a moment longer that one runs: what ended counts.
const works = {}, ended = {}; // chat -> its state; chat -> { at, ok }
const working = (id) => !!works[id] || (!!runOf(id) && !((runOf(id).started || 0) <= ended[id]?.at));
const workingHere = () => !!chatId && working(chatId);
// API mode with BeeDazzle's own AI, which the BeeDazzle sign-in pays for.
const beeAI = () => status.mode === 'api' && ai.provider === 'beedazzle';
const showError = (e) => { $('error').textContent = e ? String(e.message || e) : ''; };
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

async function refresh() {
  current = await activeTab();
  const [session, local] = await Promise.all([
    chrome.storage.session.get(['bridgeStatus', 'account', 'runChat', 'runStarted', 'syncState']),
    chrome.storage.local.get(['accountToken', 'chats', 'siteChats', 'appAgents', ...MODE_SETTING_KEYS, ...API_SETTING_KEYS]),
  ]);
  ai = apiSettings(local);
  // A model picked just now counts at once: the background catches up in a moment.
  status = { ...session.bridgeStatus, mode: startMode(local) };
  appAgents = local.appAgents || {};
  linked = !!local.cloudToken;
  applyPick();
  chats = Array.isArray(local.chats) ? local.chats : [];
  chatId = local.siteChats?.[site()] || '';
  log = chats.find((c) => c.id === chatId)?.log || [];
  run = { chat: session.runChat || '', started: session.runStarted || 0 };
  account = session.account || {};
  signedIn = !!local.accountToken;
  paired = !!local.companionToken;
  renderSync(signedIn || !!local.cloudToken, session.syncState || {});
  // A message that waited for the sign-in: the background sends it now, so it leaves the box.
  if (signedIn && ui.waiting) {
    if ($('prompt').value.trim() === ui.waiting) { $('prompt').value = ''; grow(); }
    ui.waiting = '';
  }
  // The mic asked to sign in first: once the sign-in lands, it carries on into dictation.
  if (signedIn && ui.micAfterSignIn) { ui.micAfterSignIn = false; toggleMic().catch(showError); }
  if (status.busy && !ui.busySince) ui.busySince = Date.now();
  if (!status.busy) ui.busySince = 0;
  if (status.connected) ui.pairCode = null;
  // The credits come from the server once a minute at most (credits.js), and after each request.
  if (beeAI()) showBalance();
  renderHeader();
  renderThread();
  renderChats();
  renderDock();
  if (!$('site-menu').hidden) await renderMods();
}

const showBalance = () => ai.token && loadBalance().then((b) => { if (JSON.stringify(b) !== JSON.stringify(balance)) { balance = b; renderDock(); renderThread(); } }).catch(() => {});

// ---------- header ----------

function renderHeader() {
  const host = hostOf(current);
  $('host').textContent = host || 'No website';
  $('menu-host').textContent = host || 'this page';
  const suggestions = forTab(current);
  $('site-offer').hidden = !suggestions.length;
  $('offer-name').textContent = suggestions.length ? 'Explore ' + suggestions.map(s => s.name).join(' and ') : '';
  const icon = host && current.favIconUrl;
  $('favicon').hidden = !icon;
  if (icon && $('favicon').src !== icon) $('favicon').src = icon;
  $('me-state').textContent = signedIn ? 'Signed in to BeeDazzle' : 'Not signed in';
  $('sign').textContent = signedIn ? 'Sign out' : 'Sign in';
  renderLink();
}

// Under the site name: what the agent works through. With the app (the usual way) that is whether the
// BeeDazzle app is connected; a paired app that is closed can be opened from here, and is opened on its
// own when a message is sent. With a cloud model picked (or, in Advanced settings, the local bridge) it
// says that instead.
const ELSEWHERE = { cloud: 'your BeeDazzle account', local: 'the local bridge' };
function renderLink() {
  const mode = status.mode || 'companion';
  const companion = mode === 'companion';
  let text = '', state = 'off', open = false;
  if (companion && status.opening) [text, state] = ['Opening the BeeDazzle app…', 'busy'];
  else if (companion && status.connected) [text, state] = ['Connected to the BeeDazzle app', 'on'];
  else if (companion && paired) [text, open] = ['The BeeDazzle app is closed', true];
  else if (companion) text = 'Not connected to the BeeDazzle app';
  else if (ELSEWHERE[mode]) [text, state] = [`${status.connected ? 'Connected to' : 'Not connected to'} ${ELSEWHERE[mode]}`, status.connected ? 'on' : 'off'];
  else if (beeAI()) text = '';
  else if (mode === 'api') [text, state] = status.connected ? [`Using your ${PROVIDERS[ai.provider].name} API key`, 'on'] : ['No API key yet', 'off'];
  $('link').hidden = !text;
  $('link').dataset.state = state;
  $('link-text').textContent = text;
  $('open-app').hidden = !open;
  $('open-app').disabled = ui.opening;
}

// Whether this site's changes are on the account, and so in its other browsers (sync.js).
function renderSync(has, { error, skipped }) {
  const ask = (text) => {
    const button = el('button', 'quiet', text);
    button.type = 'button';
    button.addEventListener('click', () => { closeMenus(); chrome.runtime.sendMessage({ type: 'beedazzle-account-link' }).catch(showError); });
    return button;
  };
  const line = !has ? [ask('Sign in'), ' to have your changes on all your computers.']
    : error === 'signin' ? ['Your sign-in ended. ', ask('Sign in'), ' to keep syncing.']
      : error ? ['Couldn’t sync just now. BeeDazzle keeps trying.']
        : [skipped ? `Synced, except ${skipped} ${skipped === 1 ? 'change that is' : 'changes that are'} too big.` : 'Synced to your account.'];
  $('sync').replaceChildren(...line);
}

// Mods from the hub (hub.js) say where they came from, and what the hub last said about them. The
// list asks the background for a fresh check at most every 5 minutes.
let hubAsked = 0;
function hubLine(source, st) {
  const line = el('div', 'hub');
  const link = (text, url) => {
    const a = el('a', '', text);
    if (/^https?:/.test(url || '')) Object.assign(a, { href: url, target: '_blank', rel: 'noopener' });
    return a;
  };
  line.append(link(`From @${source.handle} · version ${source.version}${source.edited ? ', changed here' : ''}`, source.url));
  if (source.removed) {
    const why = typeof source.removed === 'string' ? `: ${source.removed.replace(/[.\s]+$/, '')}` : '';
    line.append(el('p', 'bad', `BeeDazzle took this mod down${why}. It’s turned off.`));
  } else if (st?.head > source.version) {
    const note = el('p', 'new', `Version ${st.head} is out · `);
    note.append(link('See what changed', `${st.url || source.url}/history`));
    line.append(note);
  }
  return line;
}

// A change that asks AI by itself (change-ai.js): whether it may, with the switch for it, and a word when
// the account's answers are used up.
function aiLine(mod, state) {
  const line = el('div', 'hub');
  const set = el('button', 'plain', state === 'yes' ? 'Stop' : 'Allow');
  set.type = 'button';
  set.setAttribute('aria-label', state === 'yes' ? `Stop “${mod.name}” using AI` : `Allow AI for “${mod.name}”`);
  set.addEventListener('click', async () => {
    if (state === 'yes') await setAiAllowed(mod, false).then(refresh).catch(showError);
    // The window says what is sent and where; it keeps the answer.
    else chrome.windows.create({ type: 'popup', width: 480, height: 740, focused: true, url: `ai-allow.html?change=${encodeURIComponent(mod.id)}` }).catch(showError);
  });
  line.append(state === 'yes' ? 'Uses AI · ' : 'Wants to use AI · ', set);
  if (state === 'yes') loadBalance().then((b) => { if (b?.change_ai?.left === 0) line.append(el('p', 'new', aiAnswersText(b))); }).catch(() => {});
  return line;
}

let modsRender = 0;
async function renderMods() {
  const ticket = ++modsRender, tab = current;
  const rows = [];
  const mods = editable(tab) ? await modsFor(tab) : [];
  const { hubStatus = {} } = await chrome.storage.local.get('hubStatus');
  const { installed, available } = await availableChanges(tab, mods);
  const ai = new Map(await Promise.all(mods.filter(usesAi).map(async (m) => [m.id, await aiState(m)])));
  if (ticket !== modsRender || tab !== current) return;
  if (mods.some((m) => m.source) && Date.now() - hubAsked > 5 * 60e3) {
    hubAsked = Date.now();
    chrome.runtime.sendMessage({ type: 'beedazzle-hub-check' }).catch(() => {});
  }
  for (const mod of mods) {
    const row = el('div', 'mod');
    if (installed.has(mod.id)) row.dataset.featured = installed.get(mod.id);
    const toggle = el('input', 'switch');
    toggle.type = 'checkbox';
    bindSwitch(toggle, mod, tab, refresh);
    toggle.setAttribute('aria-label', `Turn “${mod.name}” on or off`);
    const remove = el('button', 'remove');
    remove.type = 'button';
    remove.title = 'Delete';
    remove.setAttribute('aria-label', `Delete “${mod.name}”`);
    remove.innerHTML = ICON.cross;
    remove.addEventListener('click', () => deleteMod(mod.id).then(refresh).catch(showError));
    row.append(toggle, el('span', 'name', mod.name));
    // Your own changes can go on the hub: a draft opens on beedazzle.app to review and publish.
    if (!mod.source && !mod.featuredKey && !installed.has(mod.id)) {
      const share = el('button', 'share');
      share.type = 'button';
      share.title = 'Share publicly';
      share.setAttribute('aria-label', `Share “${mod.name}” publicly`);
      share.innerHTML = ICON.share;
      share.addEventListener('click', async () => {
        share.disabled = true;
        showError('');
        const r = await chrome.runtime.sendMessage({ type: 'beedazzle-hub-share', id: mod.id }).catch((e) => ({ error: e.message }));
        if (!r?.ok) showError(r?.error || 'Couldn’t share it.');
        share.disabled = false;
      });
      row.append(share);
    }
    row.append(remove);
    rows.push(row);
    if (mod.source) rows.push(hubLine(mod.source, hubStatus[mod.source.repo_id]));
    if (ai.has(mod.id) && mod.enabled !== false) rows.push(aiLine(mod, ai.get(mod.id)));
  }
  if (!rows.length && !available.length) rows.push(el('p', 'none', 'No changes yet.'));
  $('mods').replaceChildren(...rows);
  renderFeatured(tab, available, refresh);
  $('undo').disabled = !editable(current);
}

// ---------- the conversation ----------

// The steps of the request that runs, which the card has: those since what was asked, and since each message sent into it.
function cardSteps() {
  if (!card.open || !card.work) return [];
  let asks = card.work.said + 1;
  const from = log.findLastIndex((e) => e.type === 'user' && !--asks);
  return log.slice(from + 1).filter((e) => e.type === 'tool');
}

// Tool calls between two messages fold into one row, like a trace.
function groups() {
  const items = [], inCard = new Set(cardSteps());
  for (const e of log) {
    if (inCard.has(e)) continue;
    if (e.type === 'tool') {
      const last = items.at(-1);
      if (last?.type === 'tools') last.entries.push(e);
      else items.push({ type: 'tools', id: e.id, entries: [e] });
    } else items.push(e);
  }
  return items;
}

function toolGroup(g) {
  const box = el('div', 'tools');
  const running = g.entries.findLast((e) => e.state === 'working');
  const failed = g.entries.filter((e) => e.state === 'error').length;
  const open = ui.open.has(g.id);
  const head = el('button');
  head.type = 'button';
  head.setAttribute('aria-expanded', String(open));
  head.innerHTML = running ? '<span class="spin"></span>' : ICON.chev;
  const n = g.entries.length;
  head.append(el('span', 'text', running ? running.text : `${n} step${n === 1 ? '' : 's'}`));
  if (failed) head.append(el('span', 'failed', `· ${failed} failed`));
  head.addEventListener('click', () => { pinned = false; ui.open.has(g.id) ? ui.open.delete(g.id) : ui.open.add(g.id); renderThread(true); });
  box.append(head);
  if (open) box.append(stepList(g.entries));
  return box;
}

function stepList(entries) {
  const list = el('ul');
  for (const e of entries) {
    const li = el('li', e.state || 'done');
    // A step with something to show (what it was given, why it failed) opens to show it.
    const more = e.error || e.detail, key = `tool:${e.id}`, shown = ui.open.has(key);
    const row = el(more ? 'button' : 'div', 'step');
    if (more) {
      row.type = 'button';
      row.setAttribute('aria-expanded', String(shown));
      row.addEventListener('click', () => { ui.open.has(key) ? ui.open.delete(key) : ui.open.add(key); renderThread(true); card.drawSteps(); });
    }
    if (e.state === 'working') row.append(el('span', 'spin'));
    else row.insertAdjacentHTML('beforeend', e.state === 'error' ? ICON.cross : e.state === 'waits' ? ICON.waits : ICON.check);
    row.append(el('span', null, e.text));
    li.append(row);
    if (more && shown) {
      if (e.error) li.append(el('p', 'step-error', e.error));
      if (e.detail) li.append(el('pre', 'step-detail', e.detail));
    }
    list.append(li);
  }
  return list;
}

function renderThread(force = false) {
  const key = JSON.stringify([chatId, log, [...ui.open], plansOn(balance), cardSteps().length]);
  const thread = $('thread');
  if (!force && key === ui.drawn) return renderWorking();
  ui.drawn = key;
  const nodes = [];
  for (const item of groups()) {
    if (item.type === 'tools') { nodes.push(toolGroup(item)); continue; }
    const kind = item.type === 'user' ? 'user' : item.type === 'reply' ? 'reply' : 'notice';
    const msg = el('div', `msg ${kind}${item.action ? ' alert' : ''}`, kind === 'reply' ? null : item.text);
    if (kind === 'reply') msg.append(renderMarkdown(item.text));
    if (item.action) {
      const ask = el('div', 'ask', item.text), cat = el('img', 'cat');
      cat.src = catSrc('work-needs-you');
      cat.alt = '';
      ask.append(...offers(item.action));
      msg.classList.add('asks');
      msg.replaceChildren(cat, ask);
    }
    msg.dataset.at = kind === 'user' ? /^user-(\d+)/.exec(item.id)?.[1] ?? '' : '';
    nodes.push(msg);
  }
  $('log').replaceChildren(...nodes);
  renderWorking();
  toEnd();
}

// Stays at the end of the conversation while it grows, if that is where the person is.
let pinned = true;
$('thread').addEventListener('scroll', () => { const t = $('thread'); pinned = t.scrollHeight - t.scrollTop - t.clientHeight < 48; });
function toEnd() {
  if (pinned || ui.jump) $('thread').scrollTo({ top: $('thread').scrollHeight, behavior: 'instant' });
  ui.jump = false;
}
new ResizeObserver(toEnd).observe($('log'));
new ResizeObserver(toEnd).observe($('thread'));

// The answer as it is written, where it will be: before what was sent since it began. (Read out once it is whole.)
const live = el('div', 'msg reply');
live.setAttribute('aria-live', 'off');
function renderAnswer() {
  const { answer = '', answerAt = 0 } = works[chatId] ?? {}, text = answer.trim();
  if (!text || log.slice(-4).some((e) => e.type === 'reply' && e.text === text)) return void live.remove();
  if (live.dataset.text !== text) { live.replaceChildren(renderMarkdown(text)); live.dataset.text = text; }
  const next = [...$('log').children].find((m) => m !== live && +m.dataset.at > answerAt) ?? null;
  if (!live.isConnected || live.nextElementSibling !== next) $('log').insertBefore(live, next);
}

// What a note offers (providers.js errorAction). Credits used up: a plan while those are on, then a key of their own.
const offers = (action, cls) => (action === 'add-key' && plansOn(balance) ? [el('div', 'offers')].map((box) => (box.append(offer('plan', cls), offer('add-key', 'go')), box)) : [offer(action, cls)]);
function offer(action, cls = 'small') {
  if (action === 'sign-in') {
    const button = el('button', cls, 'Sign in');
    button.type = 'button';
    button.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'beedazzle-account-link' }).catch(showError));
    return button;
  }
  // Chrome's Allow User Scripts, asked for by the change that needs it; the request goes on once it is on.
  if (action === 'scripts') {
    const button = el('button', cls, 'Show me the switch');
    button.type = 'button';
    button.addEventListener('click', showScripts);
    return button;
  }
  const plan = action === 'plan';
  const link = el('a', cls, plan ? 'See plans' : 'Add your own key');
  link.href = plan ? planUrl(ai.api) : addKeyUrl(ai.api);
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.addEventListener('click', () => track(plan ? 'see_plans_clicked' : 'add_own_key_clicked', { from: 'panel' }));
  return link;
}

// ---------- kept chats ----------

const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

function chatRow(chat, removable) {
  const row = el('div', `chat${chat.id === chatId ? ' on' : ''}`);
  const open = el('button', 'open');
  open.type = 'button';
  open.append(el('span', 'title', chat.title), el('span', 'meta', [chat.host, working(chat.id) ? 'working…' : ago(chat.at)].filter(Boolean).join(' · ')));
  open.addEventListener('click', () => {
    closeMenus();
    showError('');
    ui.open.clear();
    ui.jump = true;
    openChat(site(), chat.id).catch(showError);
  });
  row.append(open);
  if (removable) {
    const remove = el('button', 'remove');
    remove.type = 'button';
    remove.title = 'Delete';
    remove.setAttribute('aria-label', `Delete “${chat.title}”`);
    remove.innerHTML = ICON.cross;
    remove.addEventListener('click', () => forgetChat(chat.id).catch(showError));
    row.append(remove);
  }
  return row;
}

function renderChats() {
  $('history-menu').replaceChildren(el('p', 'menu-title', 'Chats'), ...(chats.length ? chats.map((c) => chatRow(c, true)) : [el('p', 'none', 'No chats yet.')]));
  const others = chats.filter((c) => c.id !== chatId), host = site();
  const recent = [...others.filter((c) => c.host === host), ...others.filter((c) => c.host !== host)].slice(0, 4);
  $('recent').hidden = !recent.length;
  $('recent-list').replaceChildren(...recent.map((c) => chatRow(c, false)));
}

// With nothing asked yet, BeeDazzle AI has a few things to ask for on this site. One click asks. (People who
// use the app, a key of their own or a linked agent have the chat they know.) On Chrome's page with the switch
// a change waits for, it says which one.
let ideasDrawn = '';
const switchOpen = () => ui.openedScripts && !!status.needScripts && !ui.scripts && !site();
function renderIdeas() {
  const host = site(), bee = beeAI(), signingIn = !signedIn && !!account.linking, list = host && bee && !signingIn ? ideasFor(host) : [];
  const title = switchOpen() ? 'Turn on Allow User Scripts' : !bee || signingIn ? '' : host ? 'What do you want to change?' : 'Open a website to change it';
  const key = JSON.stringify([title, list]);
  if (key === ideasDrawn) return;
  ideasDrawn = key;
  $('ask-title').hidden = !title;
  $('ask-title').textContent = title;
  $('ideas').replaceChildren(...list.map((text) => {
    const b = el('button', 'idea', text);
    b.type = 'button';
    b.addEventListener('click', () => { $('prompt').value = text; grow(); send().catch(showError); });
    return b;
  }));
}

// The card while a request runs. Its clock counts from when the request was sent, so closing and reopening the panel keeps it.
const card = new WorkCard($('work'), {
  steps: (list) => { const at = list.scrollTop; list.replaceChildren(stepList(cardSteps())); list.scrollTop = at; },
  folded: () => { renderThread(true); renderDock(); },
});
new ResizeObserver(toEnd).observe($('work'));
let cardChat = '';
function renderWorking() {
  const here = workingHere();
  // A message waiting for the app to open shows that, until the app takes it.
  const opening = !here && ui.sending && !!status.opening;
  if (card.open && cardChat !== chatId) card.hide(); // another chat: its own card, or none, and nothing plays
  if (here || opening) {
    if (card.over) card.again(); // it began while the last one was still saying goodbye
    const opened = !card.open;
    cardChat = chatId;
    const step = log.findLast((e) => e.type === 'tool' && e.state === 'working');
    const work = works[chatId] ?? { ...startWork(runOf(chatId)?.started || card.work?.started || Date.now(), 'thinking'), ...(step ? phaseOf(step.tool) : {}) };
    card.show({ work, words: opening ? 'Opening the BeeDazzle app' : '', steps: cardSteps().length });
    if (opened) return renderThread(true); // its steps move into it
  } else if (card.open && !card.over) card.end(!!ended[chatId]?.ok);
  else card.tick();
  renderAnswer();
  $('empty').hidden = $('log').childElementCount > 0 || card.open;
  renderIdeas();
}
setInterval(() => { if (card.open || status.opening) renderWorking(); }, 250);

// ---------- setup, notes and the composer ----------

// Why a mode other than the app can't take a message yet.
function notReady(mode) {
  // BeeDazzle's AI only needs the sign-in, which the setup row offers.
  if (mode === 'api') return beeAI() ? '' : 'Add your API key in Advanced settings.';
  if (mode === 'local') return 'Start the local bridge (npm run bridge).';
  if (!status.linked) return 'Link this browser to your BeeDazzle account in Advanced settings.';
  return status.connected ? 'Waiting for your agent to connect to BeeDazzle.' : status.notice || 'Reconnecting to your BeeDazzle account…';
}

function renderDock() {
  const host = hostOf(current);
  const mode = status.mode || 'companion';
  const companion = mode === 'companion';
  const app = companion && !!status.connected;
  // A paired app that is closed is started when a message is sent, so it needs no setup row.
  const canOpen = companion && paired;
  // The app needs an agent signed in on the computer; the other modes say when they're ready
  // (own key: the chosen provider has a key; Cloud and the bridge: an agent is listening).
  const ready = beeAI() || (companion ? (app ? !!status.agentListening : canOpen) : !!status.connected && !!status.agentListening);
  ui.scripts = userScriptsOn();
  // BeeDazzle's AI needs the BeeDazzle sign-in (or this browser's Cloud link). Without an app to use (or
  // an agent signed in on it), it is offered as the way in that needs no subscription or key.
  const signInForAI = beeAI() && !ai.token && !!account.linking;
  const offerAI = companion && !ready;
  // The app row is the app's setup; every mode needs User Scripts for JavaScript mods. With the app the
  // account is only for dictation, so its row shows while a sign-in the mic started is waiting for approval.
  // Chrome's switch is asked for when a change needs it, not before.
  // The chat it was asked in has a card with the way there.
  const needScripts = !ui.scripts && !!status.needScripts && !switchOpen() && !log.some((e) => e.action === 'scripts');
  $('setup').hidden = !needScripts && (!companion || app || canOpen) && !account.linking && !signInForAI && !offerAI;
  $('row-scripts').hidden = !needScripts;
  $('row-bee').hidden = !offerAI;
  $('row-account').hidden = !signInForAI && (!companion || signedIn || !account.linking);
  $('row-app').hidden = !companion;
  $('row-account').classList.toggle('done', signedIn);
  // The website knows a sign-in from this extension by itself; the code is for when it has to ask.
  $('account-label').replaceChildren(...(signedIn ? ['Signed in'] : account.linking ? ['Finish signing in ', el('span', 'code', account.linking.code)] : ['BeeDazzle account']));
  $('sign-in').textContent = account.linking ? 'Reopen' : 'Sign in';
  $('row-app').classList.toggle('done', app || canOpen);
  const label = $('app-label');
  label.firstChild.textContent = app ? 'BeeDazzle app connected ' : canOpen ? 'BeeDazzle app closed ' : ui.pairCode ? `Approve ${ui.pairCode} in the BeeDazzle app ` : 'BeeDazzle app ';
  label.querySelector('a').hidden = !!ui.pairCode;
  $('connect').disabled = ui.connecting;
  // Chrome runs a mod's JavaScript only with this switch on; CSS works without it.
  $('row-scripts').classList.toggle('done', ui.scripts);
  $('scripts-label').textContent = ui.scripts ? 'User Scripts allowed' : ui.openedScripts ? 'Turn on Allow User Scripts in the tab that opened' : 'Allow User Scripts';
  $('scripts').textContent = ui.openedScripts ? 'Reopen' : 'Turn on';

  const here = workingHere();
  // BeeDazzle's free credits for this model are gone: a key of their own, added on the dashboard, carries
  // on. (Not again right under the chat's own note saying so.)
  const usedUp = beeAI() && !!ai.token && outOfCredits(balance, beeModel()) && !['add-key', 'own-key'].includes(log.at(-1)?.action);
  const hint = account.notice || (app && !status.agentListening ? status.notice || 'Sign in to Claude Code or Codex on this computer.' : !companion && !ready ? notReady(mode) : '')
    || (usedUp ? usedUpText(balance) : '');
  $('hint').replaceChildren(hint, ...(usedUp && !account.notice ? [' ', ...(plansOn(balance) ? [offer('plan', 'go'), ' '] : []), offer('add-key', 'go')] : []));
  $('hint').hidden = !hint;

  $('prompt').placeholder = here ? 'Add something or change your mind' : host ? 'What do you want to change?' : 'Open a website to change it';
  $('stop').hidden = !here || ui.stopping === chatId;
  $('send').disabled = ui.sending || !host || !$('prompt').value.trim() || !ready;

  renderPicker();
  if (!$('agent-menu').hidden) renderModels();
}

// ---------- the model picker ----------
// Two lists behind one button. Local: Claude Code and Codex on this computer, through the app. Cloud:
// BeeDazzle AI with the account's credits, then the person's own API keys and the agents connected to
// their account, when they have any. Picking a model is all it takes to switch between them.

const onApp = () => status.mode === 'companion';
// The app's agents: as it says now, or as it last said when it's closed or a cloud model is in use. None
// until this Chrome is connected to the app.
const known = () => (onApp() && status.agents?.length ? status : appAgents);
function agentList() {
  const info = known().agents || [];
  if (!paired || !info.length) return [];
  const names = [...new Set([...Object.keys(AGENT_LABELS), ...info.map((a) => a.name)])];
  return names.map((name) => {
    const a = info.find((x) => x.name === name) || { name };
    return { ...a, label: a.label || AGENT_LABELS[name] || name };
  });
}
const modelOf = (a) => a?.models?.find((m) => m.id === (a.model ?? '')) || a?.models?.[0];
// The thinking levels the local model in use offers, and which one is picked.
function thinking() {
  const a = onApp() ? agentList().find((x) => x.name === known().agent) : null;
  const levels = (a?.ready && modelOf(a)?.efforts) || [];
  return { a, levels, at: levels.findIndex((l) => l.id === a?.effort) };
}
const beeModel = () => usableModel(balance, ai.models.beedazzle);
// Free credits run on Auto alone: the server's list then holds nothing else (and a newcomer starts on them).
const autoOnly = () => (ai.token ? balance?.models?.length === 1 : onlyBee());
// BeeDazzle AI is all there is: no app, key of their own or linked agent to switch to.
const onlyBee = () => beeAI() && !paired && !linked && !agentList().length && !Object.values(ai.keys).some(Boolean);
const labelOf = (id) => beedazzleModels(balance).find((m) => m.id === id)?.label || id;

// The model in use: where it runs, its name, and a quiet word after it (the thinking level, or the credits left).
function inUse() {
  if (onApp()) {
    const { a, levels, at } = thinking();
    const m = modelOf(a);
    return { place: 'local', name: m?.label || a?.label || 'Choose a model', from: a?.label, extra: levels[at]?.label, said: at >= 0 ? `Thinking: ${levels[at].label}` : '' };
  }
  if (status.mode === 'local') return { place: 'local', name: 'Your agent', from: 'Local bridge' };
  if (status.mode === 'cloud') return { place: 'cloud', name: 'Your agent', from: 'BeeDazzle account' };
  // The credits show when they run low; Usage and the picker's list always have them.
  const low = balance?.credits?.granted && balance.credits.left_usd > 0 && balance.credits.left_usd < 1;
  const extra = beeAI() ? (ai.token && low ? creditsText(balance, beeModel()) : '') : 'your own key';
  return { place: 'cloud', name: labelOf(beeAI() ? beeModel() : ai.model), from: beeAI() ? 'BeeDazzle AI' : PROVIDERS[ai.provider].name, extra, said: extra };
}
// The button: where the model runs, its name and the quiet word ("Opus 5.5 · High"), wrapping rather than cut off.
function renderPicker() {
  const { place, name, from, extra, said } = inUse();
  $('agent-place').innerHTML = place === 'cloud' ? ICON.cloud : ICON.laptop;
  $('agent-name').replaceChildren(el('span', 'model', name), ...(extra ? [el('span', 'level', `·\u00a0${extra}`)] : []));
  $('agent').setAttribute('aria-label', `${place === 'cloud' ? 'Cloud' : 'Local'} model: ${[from, name].filter(Boolean).join(', ')}${said ? `. ${said}` : ''}`);
  $('agent').title = [place === 'cloud' ? 'Cloud' : 'Local', from, name, said].filter(Boolean).join(' · ');
}

// One group of the list: a title with a quiet note, then a row for each choice.
// choice: { key, label, note, on (in use), off (can't be picked), pick }
function group(title, note, choices) {
  const head = el('p', 'group');
  head.setAttribute('role', 'presentation');
  head.append(el('span', null, title));
  if (note) head.append(el('span', 'state', note));
  return [head, ...choices.map((c) => {
    const row = el('button', 'item model');
    row.type = 'button';
    row.disabled = !!c.off;
    row.tabIndex = -1;
    row.dataset.key = c.key;
    row.setAttribute('role', 'menuitemradio');
    row.setAttribute('aria-checked', String(!!c.on));
    row.append(el('span', 'name', c.label), ...(c.note ? [el('span', 'state', c.note)] : []));
    row.insertAdjacentHTML('beforeend', ICON.check.replace('<svg', '<svg class="check" aria-hidden="true"'));
    row.addEventListener('click', () => { closeMenus(); $('prompt').focus(); c.pick(); });
    return row;
  })];
}

function localModels() {
  const list = agentList();
  const groups = list.map((a) => group(a.label, a.ready ? '' : a.installed ? 'Not signed in' : 'Not installed',
    (a.models?.length ? a.models : [null]).map((m) => ({
      key: `model:${a.name}:${m?.id ?? ''}`,
      label: m ? m.label : a.label,
      on: onApp() && a.name === known().agent && (!m || m.id === modelOf(a)?.id),
      off: !a.ready,
      pick: () => choose(a.name, m ? { model: m.id } : {}),
    }))));
  // Nothing known yet: the app has to connect, or (an update) to be open once.
  if (!list.length) groups.push(group('Claude Code and Codex', '', [{ key: 'app', label: paired ? 'Open the BeeDazzle app' : 'Connect the BeeDazzle app', pick: useApp }]));
  if (status.mode === 'local') groups.push(group('Your agents', '', [{ key: 'bridge', label: 'Through the local bridge', on: true, pick: () => {} }]));
  return groups.flat();
}

function cloudModels() {
  const bee = beeModel();
  const out = balance?.available === false;
  const groups = [group('BeeDazzle AI', ai.token ? creditsText(balance, '') : 'Sign in to use', beedazzleModels(balance).filter((m) => ai.token || !autoOnly() || m.auto).map((m) => ({
    key: `bee:${m.id}`, label: m.label, note: m.via === 'own_key' ? 'Your own key' : m.auto ? 'Picks for you' : '', on: beeAI() && m.id === bee, off: out && m.via !== 'own_key', pick: () => useCloud('beedazzle', m.id),
  })))];
  const keys = Object.keys(PROVIDERS).filter((p) => p !== 'beedazzle' && ai.keys[p]);
  if (keys.length) {
    groups.push(group('Your own key', '', keys.map((p) => ({
      key: `key:${p}`, label: labelOf(ai.models[p] || PROVIDERS[p].fallbackModel), note: PROVIDERS[p].name, on: status.mode === 'api' && ai.provider === p, pick: () => useCloud(p),
    }))));
  }
  if (linked || status.mode === 'cloud') groups.push(group('Your agents', '', [{ key: 'account', label: 'Through your BeeDazzle account', on: status.mode === 'cloud', pick: () => useMode('cloud') }]));
  return groups.flat();
}

// The menu: Local or Cloud, the chosen one's models, then (Local) the model's thinking levels as a meter,
// each level named under its segment. One click picks a model or a level.
let pickerDrawn = '';
function renderModels(force = false) {
  const key = JSON.stringify([ui.tab, status.mode, known(), ai, balance, paired, linked]);
  if (!force && key === pickerDrawn) return;
  pickerDrawn = key;
  const menu = $('agent-menu');
  const focused = menu.contains(document.activeElement) ? document.activeElement.dataset.key : null;

  const tabs = el('div', 'tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Where the model runs');
  for (const [id, label, icon] of [['local', 'Local', ICON.laptop], ['cloud', 'Cloud', ICON.cloud]]) {
    const tab = el('button', 'tab');
    tab.type = 'button';
    tab.id = `tab-${id}`;
    tab.dataset.key = `tab:${id}`;
    tab.tabIndex = ui.tab === id ? 0 : -1;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(ui.tab === id));
    tab.setAttribute('aria-controls', 'models');
    tab.innerHTML = icon;
    tab.append(label);
    tab.addEventListener('click', () => { ui.tab = id; renderModels(); });
    tabs.append(tab);
  }

  const models = el('div', 'models');
  models.id = 'models';
  models.setAttribute('role', 'menu');
  models.setAttribute('aria-label', ui.tab === 'cloud' ? 'Cloud models' : 'Local models');
  models.append(...(ui.tab === 'cloud' ? cloudModels() : localModels()));
  // One stop for Tab: the checked model, else the first one that can be picked.
  const rows = [...models.querySelectorAll('.item:not(:disabled)')];
  const stop = rows.find((r) => r.getAttribute('aria-checked') === 'true') || rows[0];
  if (stop) stop.tabIndex = 0;

  // With BeeDazzle AI alone there is nothing local to pick, so no tabs: a quiet row leads to an agent of their own.
  // On free credits two more lead to other models: a key of their own, and the plans while those are on.
  const simple = onlyBee(), ways = [];
  if (simple) ways.push(['Use Claude Code or Codex', 'connect-app.html']);
  if (ui.tab === 'cloud' && autoOnly()) {
    if (!Object.values(ai.keys).some(Boolean)) ways.push(['Use your own key', addKeyUrl(ai.api), 'add_own_key_clicked']);
    if (plansOn(balance)) ways.push(['More models', planUrl(ai.api), 'see_plans_clicked']);
  }
  ways.forEach(([label, href, event], i) => {
    const way = el('a', `item own${i ? '' : ' first'}`, label);
    way.href = href;
    way.target = '_blank';
    way.tabIndex = -1;
    way.setAttribute('role', 'menuitem');
    if (event) way.addEventListener('click', () => track(event, { from: 'panel' }));
    models.append(way);
  });
  const parts = simple ? [models] : [tabs, models];
  const { a, levels, at } = thinking();
  if (ui.tab === 'local' && levels.length) {
    const box = el('div', 'thinking');
    const title = el('p', 'group', 'Thinking');
    title.id = 'thinking-title';
    const meter = el('div', 'meter');
    meter.setAttribute('role', 'radiogroup');
    meter.setAttribute('aria-labelledby', 'thinking-title');
    meter.style.setProperty('--n', levels.length);
    levels.forEach((l, i) => {
      const seg = el('button', `seg${i <= at ? ' on' : ''}${i === at ? ' at' : ''}`);
      seg.type = 'button';
      seg.tabIndex = i === Math.max(0, at) ? 0 : -1;
      seg.dataset.key = `level:${l.id}`;
      seg.setAttribute('role', 'radio');
      seg.setAttribute('aria-checked', String(i === at));
      seg.append(el('i'), el('span', null, l.label));
      seg.addEventListener('click', () => { closeMenus(); $('prompt').focus(); choose(a.name, { effort: l.id }); });
      meter.append(seg);
    });
    box.append(title, meter);
    parts.push(box);
  }
  menu.replaceChildren(...parts);
  if (focused) menu.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

// A local model or thinking level on its way to the app, shown as picked until the app has it.
function applyPick() {
  if (!ui.pick || !onApp()) return;
  const { name, patch } = ui.pick, from = known();
  status = { ...status, agent: name, agents: (from.agents || []).map((x) => (x.name === name ? { ...x, ...patch } : x)) };
}

// A local model: switches to the app if a cloud model was in use, starts the app if it's closed, then
// tells it. The app keeps the choice (and settles the level for the new model).
async function choose(name, patch) {
  showError('');
  track('setting_changed', { setting: 'effort' in patch ? 'thinking' : 'model' in patch ? 'model' : 'agent' });
  const ready = onApp() && status.connected;
  const pick = (ui.pick = { name, patch });
  if (!onApp()) status = { ...status, mode: 'companion' };
  applyPick();
  renderLink();
  renderDock();
  try {
    if (!ready) {
      await chrome.storage.local.set({ brain: 'companion' });
      await openApp();
      if (ui.pick !== pick) return;
    }
    const r = await companionFetch('/ext/agent', { name, ...patch });
    if (ui.pick !== pick) return;
    if ('model' in r) pick.patch = { model: r.model, effort: r.effort };
    applyPick();
    renderDock();
  } catch (e) {
    if (ui.pick === pick) showError(e);
  } finally {
    if (ui.pick === pick) ui.pick = null;
  }
}

async function useMode(brain, rest = {}) {
  showError('');
  ui.pick = null;
  await chrome.storage.local.set({ ...rest, brain });
}

// A cloud model: BeeDazzle AI's `model` (signing in first when needed), or the one kept for an own key.
// The keys kept for other providers stay.
async function useCloud(provider, model) {
  track('setting_changed', { setting: 'model' });
  if (status.mode !== 'api' || ai.provider !== provider) track('ai_provider_chosen', { provider });
  try {
    const { models = {} } = await chrome.storage.local.get('models');
    await useMode('api', { provider, ...(model ? { models: { ...models, [provider]: model } } : {}) });
    if (provider !== 'beedazzle' || ai.token) return;
    const r = await chrome.runtime.sendMessage({ type: 'beedazzle-account-link' });
    if (r?.ok === false) throw new Error(r.error);
  } catch (e) { showError(e); }
}

// No local model is known yet: the app's setup rows take over, and it opens (or Connect is pressed).
async function useApp() {
  await useMode('companion');
  $(paired ? 'open-app' : 'connect').click();
}

// Opens upward from the composer: as tall as the room above it allows, the list scrolling inside.
function fitPicker() {
  $('agent-menu').style.maxHeight = `${Math.max(160, Math.floor($('agent').getBoundingClientRect().top) - 14)}px`;
}
addEventListener('resize', () => { if (!$('agent-menu').hidden) fitPicker(); });

$('agent').addEventListener('keydown', (e) => {
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && $('agent-menu').hidden) { e.preventDefault(); $('agent').click(); }
});
$('agent-menu').addEventListener('keydown', (e) => {
  const menu = $('agent-menu');
  if (e.target.closest('.tabs')) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      ui.tab = ui.tab === 'local' ? 'cloud' : 'local';
      renderModels();
      $(`tab-${ui.tab}`).focus();
    } else if (e.key === 'ArrowDown') { e.preventDefault(); menu.querySelector('.models [tabindex="0"]')?.focus(); }
  } else if (e.target.closest('.models')) {
    const items = [...menu.querySelectorAll('.models .item:not(:disabled)')];
    const i = items.indexOf(e.target);
    const go = (n) => items[(n + items.length) % items.length]?.focus();
    const moves = { ArrowDown: () => go(i + 1), ArrowUp: () => go(i - 1), Home: () => go(0), End: () => go(-1) };
    if (moves[e.key]) { e.preventDefault(); moves[e.key](); }
  } else if (e.target.closest('.meter')) {
    // Arrows move the level at once, like any radio group, and keep the menu open.
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const { a, levels, at } = thinking();
    const next = levels[Math.min(levels.length - 1, Math.max(0, at + step))];
    if (next && next.id !== levels[at]?.id) {
      menu.querySelector(`[data-key="${CSS.escape(`level:${next.id}`)}"]`)?.focus();
      choose(a.name, { effort: next.id });
    }
  }
});

function grow() {
  const box = $('prompt');
  box.style.height = 'auto';
  box.style.height = `${Math.min(box.scrollHeight, 220)}px`;
}

// ---------- menus ----------

const MENUS = [['site', 'site-menu'], ['history', 'history-menu'], ['me', 'me-menu'], ['agent', 'agent-menu']];
$('site-offer').addEventListener('click', (event) => {
  event.stopPropagation();
  $('site').focus();
  if ($('site-menu').hidden) $('site').click();
});
function closeMenus(except) {
  for (const [button, menu] of MENUS) {
    if (button === except) continue;
    $(menu).hidden = true;
    $(button).setAttribute('aria-expanded', 'false');
  }
}
for (const [button, menu] of MENUS) {
  $(button).addEventListener('click', async (e) => {
    e.stopPropagation();
    const opening = $(menu).hidden;
    closeMenus(button);
    if (opening) {
      if (menu === 'site-menu') await renderMods().catch(showError);
      if (menu === 'agent-menu') { ui.tab = inUse().place; renderModels(true); showBalance(); }
    }
    $(menu).hidden = !opening;
    $(button).setAttribute('aria-expanded', String(opening));
    if (opening && menu === 'agent-menu') {
      fitPicker();
      $(menu).querySelector('.models [tabindex="0"]')?.focus();
    }
  });
  $(menu).addEventListener('click', (e) => e.stopPropagation());
  // Tabbing out of a menu closes it.
  $(menu).parentElement.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && !$(menu).hidden) closeMenus();
  });
}
document.addEventListener('click', () => closeMenus());
// Escape closes the open menu, and puts the focus back on its button when it was in the menu.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = MENUS.find(([, menu]) => !$(menu).hidden);
  // Nothing open and nothing typed: it stops the work.
  if (!open && !e.isComposing && !ui.dictation && !$('prompt').value.trim()) return void stopHere().catch(showError);
  if (!open) return;
  const inside = $(open[1]).contains(document.activeElement);
  closeMenus();
  if (inside) $(open[0]).focus();
});

// ---------- actions ----------

async function signInOrOut() {
  showError('');
  const r = await chrome.runtime.sendMessage({ type: signedIn ? 'beedazzle-account-signout' : 'beedazzle-account-link' });
  if (r?.ok === false) throw new Error(r.error);
}
$('sign').addEventListener('click', () => { closeMenus(); signInOrOut().catch(showError); });
$('sign-in').addEventListener('click', () => signInOrOut().catch(showError));

async function openApp(start = false) {
  const r = await chrome.runtime.sendMessage({ type: 'beedazzle-open-app', start });
  if (r?.ok === false) throw new Error(r.error);
}
$('open-app').addEventListener('click', async () => {
  if (ui.opening) return;
  ui.opening = true;
  showError('');
  renderLink();
  try { await openApp(); } catch (e) { showError(e); } finally { ui.opening = false; renderLink(); }
});

$('connect').addEventListener('click', async () => {
  if (ui.connecting) return;
  ui.connecting = true;
  showError('');
  renderDock();
  try {
    // Pairing needs the app running: start it if Chrome can (an up-to-date app can, even before pairing).
    await openApp(true).catch(() => {});
    await pairWithApp((code) => { ui.pairCode = code; renderDock(); });
  } catch (e) {
    showError(e instanceof TypeError ? 'Open the BeeDazzle app first, then click Connect.' : e);
    track('error', { type: 'pairing', message: e instanceof TypeError ? 'app not running' : e?.message });
  } finally {
    ui.connecting = false;
    ui.pairCode = null;
    renderDock();
  }
});

// Opens BeeDazzle's Details page in chrome://extensions, where the switch is.
function showScripts() {
  ui.openedScripts = true;
  chrome.runtime.sendMessage({ type: 'beedazzle-show-scripts' }).catch(showError);
  renderDock();
}
$('scripts').addEventListener('click', showScripts);
// BeeDazzle's own AI, offered while there is no app to use; the model picker switches back.
$('use-bee').addEventListener('click', () => { track('use_beedazzle_ai_clicked'); useCloud('beedazzle'); });

// The switch has no event: look every couple of seconds while it's off.
setInterval(() => {
  if (userScriptsOn() === ui.scripts) return;
  renderDock();
  chrome.runtime.sendMessage({ type: 'beedazzle-kick' }).catch(() => {}); // what waited for it carries on
}, 2000);

$('new-chat').addEventListener('click', () => {
  showError('');
  ui.open.clear();
  openChat(site()).catch(showError);
});

$('undo').addEventListener('click', () => undoLatest(current).then((r) => { if (r.isError) throw new Error(r.content); return refresh(); }).catch(showError));

// Sent while the AI works on this chat: it gets this in the middle of its work (background.js sendChat).
async function send() {
  const text = $('prompt').value.trim();
  if (!text || ui.sending) return;
  if (ui.dictation) { ui.dictation.h.onText = null; ui.dictation.stop(); }
  showError('');
  ui.sending = true;
  ui.jump = true;
  $('prompt').value = '';
  grow();
  renderDock();
  try {
    const r = await chrome.runtime.sendMessage({ type: 'beedazzle-chat', text, tabId: current.id, interrupt: workingHere() });
    if (!r?.ok) throw new Error(r?.error || 'The request didn’t start.');
    // BeeDazzle AI signs in first; the message stays in the box until it is sent.
    if (r.signIn && !signedIn) { ui.waiting = text; $('prompt').value = text; grow(); }
  } catch (e) {
    if (!$('prompt').value.trim()) { $('prompt').value = text; grow(); }
    throw e;
  } finally {
    ui.sending = false;
    renderDock();
  }
}
$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!$('send').disabled) send().catch(showError);
});
// The card says at once that it stopped; the app stops its own requests, a cloud model's run in the background.
async function stopHere() {
  if (!workingHere() || ui.stopping === chatId) return;
  const chat = (ui.stopping = chatId);
  card.stop();
  renderDock();
  $('prompt').focus();
  try {
    if ((runOf(chat)?.via || status.mode) === 'api') await chrome.runtime.sendMessage({ type: 'beedazzle-stop', chat });
    else await companionFetch('/ext/cancel', { chat });
    for (let i = 0; i < 50 && working(chat); i++) await new Promise((r) => setTimeout(r, 100));
    if (working(chat) && chat === chatId) card.goOn();
  } catch (e) {
    if (chat === chatId) card.goOn();
    throw e;
  } finally {
    ui.stopping = '';
    renderDock();
  }
}
$('stop').addEventListener('click', () => stopHere().catch(showError));
$('prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!$('send').disabled && $('prompt').value.trim()) send().catch(showError);
  }
});
$('prompt').addEventListener('input', () => { grow(); renderDock(); });

// ---------- dictation ----------

function setLevel(level) {
  const bars = $('mic').querySelectorAll('.bars i');
  [0.55, 1, 0.8, 0.45].forEach((k, i) => { bars[i].style.height = `${4 + Math.round(level * 12 * k * (0.8 + Math.random() * 0.4))}px`; });
}

async function toggleMic() {
  if (ui.dictation) return ui.dictation.stop();
  showError('');
  if (!signedIn) { ui.micAfterSignIn = true; return signInOrOut().catch((e) => { ui.micAfterSignIn = false; throw e; }); }
  const permission = await navigator.permissions.query({ name: 'microphone' }).catch(() => null);
  if (permission && permission.state !== 'granted') {
    // The side panel can't show Chrome's prompt: a tab asks once, then dictation starts here.
    ui.waitingForMic = true;
    permission.onchange = () => {
      if (permission.state !== 'granted' || !ui.waitingForMic) return;
      ui.waitingForMic = false;
      toggleMic().catch(showError);
    };
    await chrome.tabs.create({ url: chrome.runtime.getURL('mic.html') });
    return;
  }
  const { accountToken, cloudApi } = await chrome.storage.local.get(['accountToken', 'cloudApi']);
  const before = $('prompt').value.replace(/\s+$/, '');
  let listening = 0;
  const dictation = (ui.dictation = new Dictation({
    onText: (words) => {
      $('prompt').value = before + (before && words ? ' ' : '') + words;
      grow();
      renderDock();
    },
    onLevel: setLevel,
    onError: showError,
    onState: (state) => {
      if (state === 'listening') listening = Date.now();
      if (state === 'idle' && listening) { track('dictation_used', { seconds: (Date.now() - listening) / 1000, language: 'multi' }); listening = 0; }
      $('mic').dataset.state = state;
      $('mic').title = state === 'idle' ? 'Dictate' : 'Stop dictating';
      if (state === 'idle' && ui.dictation === dictation) {
        ui.dictation = null;
        $('prompt').focus();
      }
    },
  }));
  try {
    await dictation.start((cloudApi || DEFAULT_API).replace(/\/$/, ''), accountToken);
  } catch (e) {
    track('error', { type: 'dictation', message: e.code || 'failed to start' });
    if (e.code === 'unauthorized') await chrome.runtime.sendMessage({ type: 'beedazzle-account-signout' });
    throw e;
  }
}
$('mic').addEventListener('click', () => toggleMic().catch(showError));

// ---------- wiring ----------

// The analytics queue (analytics.js) changes often and shows nothing here.
// Nor is all of it read again when only a request's state moved on, up to four times a second.
function takeWork(changes) {
  let here = false;
  for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
    const chat = key.startsWith('work:') && key.slice(5);
    if (!chat) continue;
    if (newValue) works[chat] = newValue;
    else { delete works[chat]; ended[chat] = { at: Date.now(), ok: !!oldValue?.ok }; }
    here ||= chat === chatId;
  }
  if (here) { renderWorking(); renderDock(); }
}
chrome.storage.session.get(null).then((all) => {
  for (const [key, work] of Object.entries(all)) if (key.startsWith('work:')) works[key.slice(5)] ??= work;
  renderThread(true);
}).catch(showError);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session') takeWork(changes);
  if (Object.keys(changes).some((k) => !/^(analytics|aiAnswers|aiCounts|aiAsked|work:|preview:)/.test(k))) refresh().catch(showError);
});
chrome.tabs.onActivated.addListener(() => refresh().catch(showError));
chrome.tabs.onUpdated.addListener((id, info) => { if (id === current?.id && (info.url || info.status === 'complete' || info.favIconUrl)) refresh().catch(showError); });
chrome.runtime.sendMessage({ type: 'beedazzle-kick' }).catch(() => {});
// Tells the background the panel is open (it clears the reply count on the toolbar icon), and again
// after the background restarts.
(function present() {
  try { chrome.runtime.connect({ name: 'panel' }).onDisconnect.addListener(() => setTimeout(present, 1000)); } catch {}
})();
refresh().then(() => { ui.jump = true; toEnd(); $('prompt').focus(); }).catch(showError);
analyticsOn().then((on) => { $('analytics').checked = on; });
$('analytics').addEventListener('change', () => setAnalytics($('analytics').checked).catch(showError));
track('panel_opened', { view: 'chat' });
