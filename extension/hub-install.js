// The install window for a mod from the BeeDazzle hub, for the ones hub.js doesn't install on the click
// itself. It shows what the background fetched and checked: who made the mod, where it runs, a warning when
// it runs code, and the code itself, folded away. Everything from the mod is set as text, never as HTML. Install saves exactly what
// is shown; Cancel, Escape or closing the window installs nothing.
import { describeAsk, describeMatch } from './match-words.js';

const $ = (id) => document.getElementById(id);
const req = new URLSearchParams(location.search).get('req') || '';
let request = null;
let busy = false;

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
const ask = (msg) => chrome.runtime.sendMessage({ ...msg, req });

// Characters that reorder the text around them can make code read as something it isn't: they are written out.
const plain = (source) => source.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (c) => `[U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);

function codeBlock(path, source) {
  const lines = plain(source).replace(/\n$/, '').split('\n');
  const fig = el('figure', 'file');
  const cap = el('figcaption');
  cap.append(el('span', 'path', path), el('span', 'count', `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`));
  const box = el('div', 'code');
  box.tabIndex = 0;
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', path);
  const numbers = el('pre', 'n', lines.map((_, i) => i + 1).join('\n'));
  numbers.setAttribute('aria-hidden', 'true');
  box.append(numbers, el('pre', 't', lines.join('\n')));
  fig.append(cap, box);
  return fig;
}

function render(r) {
  document.title = `Install ${r.name}? · BeeDazzle`;
  $('title').textContent = `Install ${r.name}?`;
  $('by').textContent = `by @${r.handle} · version ${r.version}`;
  $('summary').hidden = !r.summary;
  $('summary').textContent = r.summary;
  $('update').hidden = r.previous == null;
  $('update').textContent = r.edited
    ? `You have version ${r.previous}, changed here. This is version ${r.version}: installing it replaces your changes.`
    : r.previous === r.version
      ? `You already have version ${r.version}. Installing it again puts back its original code.`
      : `You have version ${r.previous}. This is version ${r.version}.`;

  const sites = r.matches.map((p) => {
    const { text, wide } = describeMatch(p);
    const li = el('li', wide ? 'wide' : '');
    li.append(wide ? el('strong', '', text) : el('span', '', text), el('code', 'pattern', p));
    return li;
  });
  $('sites').replaceChildren(...sites);

  const runsCode = !!r.js.trim();
  $('warn').hidden = !runsCode;
  $('warn').textContent = `This mod runs code on these sites. It can read and change what you see there, including what you type. Only install it if you trust @${r.handle}.`;

  $('ai').hidden = !r.ai?.length || !runsCode;
  $('asks').replaceChildren(...(r.ai ?? []).map((job) => {
    const li = el('li');
    li.append(el('strong', '', describeAsk(job)), el('span', '', job.instructions));
    return li;
  }));

  const files = [];
  if (r.css.trim()) files.push(codeBlock('style.css', r.css));
  if (runsCode) files.push(codeBlock('script.js', r.js));
  $('files').replaceChildren(...files);

  const meta = [];
  if (r.license) meta.push(el('span', '', `${r.license} license`));
  const page = el('a', '', 'See it on beedazzle.app');
  page.href = r.url;
  page.target = '_blank';
  page.rel = 'noopener';
  meta.push(page);
  $('meta').replaceChildren(...meta.flatMap((n, i) => (i ? [document.createTextNode(' · '), n] : [n])));

  $('details').hidden = false;
  $('install').disabled = false;
  $('cancel').focus();
}

function scriptsNote(on) {
  $('scripts-off').hidden = on !== false || !request?.js.trim();
}

function expired(message) {
  request = null;
  document.title = 'BeeDazzle';
  $('title').textContent = 'Nothing to install';
  $('by').textContent = message || 'This install request has expired. Start again from beedazzle.app.';
  $('details').hidden = true;
  $('install').hidden = true;
  $('cancel').textContent = 'Close';
}

async function closeWindow() {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id != null) return void (await chrome.tabs.remove(tab.id));
  } catch {}
  window.close();
}

async function load() {
  const r = await ask({ type: 'beedazzle-hub-request' }).catch(() => null);
  $('main').removeAttribute('aria-busy');
  if (!r?.ok) return expired(r?.error);
  const first = !request;
  request = r.request;
  if (first) render(request);
  scriptsNote(r.user_scripts);
}

$('install').addEventListener('click', async () => {
  if (!request || busy) return;
  busy = true;
  $('install').disabled = true;
  $('cancel').disabled = true;
  $('status').textContent = 'Installing…';
  const r = await ask({ type: 'beedazzle-hub-decide', install: true }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
  if (r?.ok) {
    $('status').textContent = 'Installed. It runs the next time you open one of these sites.';
    $('install').hidden = true;
    $('cancel').hidden = true;
    setTimeout(closeWindow, 1600);
    return;
  }
  busy = false;
  request = null;
  $('status').textContent = r?.error || 'It couldn’t be installed.';
  $('status').classList.add('bad');
  $('install').hidden = true;
  $('cancel').disabled = false;
  $('cancel').textContent = 'Close';
});

async function cancel() {
  if (busy) return;
  if (request) await ask({ type: 'beedazzle-hub-decide', install: false }).catch(() => {});
  closeWindow();
}
$('cancel').addEventListener('click', cancel);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') cancel();
});
$('scripts').addEventListener('click', () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));

// Asking again every few seconds keeps the background awake while the person reads, and notices
// when Allow User Scripts is switched on.
load().then(() => setInterval(() => request && !busy && load(), 4000));
