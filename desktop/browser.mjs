import { AI_GUIDE, AI_SCHEMA } from '../extension/ai-jobs.mjs';
import { TOOLS, validateTool } from './core.mjs';

// The pinned tab's tools besides reading it and saving changes: the same ones the cloud agent has,
// except that the tab is always the one the user asked about.
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const STEP = obj({
  action: { type: 'string', enum: ['click', 'dblclick', 'hover', 'type', 'fill', 'press', 'select', 'check', 'uncheck', 'scroll', 'focus', 'wait_for', 'wait'] },
  selector: { type: 'string', description: 'CSS selector. Use text=Some label to match visible text.' },
  text: { type: 'string', description: 'For type/fill: the text. For wait_for with no selector: text to wait for.' },
  key: { type: 'string', description: 'For press: a key such as Enter, Escape, Tab, ArrowDown, or a combination like Control+a.' },
  value: { type: 'string', description: 'For select: the option value or label.' },
  x: { type: 'number' },
  y: { type: 'number', description: 'For scroll: pixels (or use selector to scroll it into view).' },
  timeout_ms: { type: 'integer', minimum: 0, maximum: 20000, description: 'For wait_for/wait. Default 5000.' },
}, ['action']);
export const BROWSER_TOOLS = [
  { name: 'screenshot', description: 'A JPEG of the page as the user sees it. Take one after a change to check how it looks. full_page captures the whole scrollable page; selector crops to one element; scale shrinks it.', inputSchema: obj({ full_page: { type: 'boolean' }, selector: { type: 'string' }, scale: { type: 'number', minimum: 0.2, maximum: 1 }, quality: { type: 'integer', minimum: 30, maximum: 95 } }) },
  { name: 'find', description: 'Find visible elements containing some text; returns a unique CSS selector, tag, text and position for each.', inputSchema: obj({ text: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, ['text']) },
  { name: 'act', description: 'Interact with the page through real input events: a list of steps (click, type, fill, press, select, check, scroll, hover, wait_for…) run in order; stops at the first failure. Use it to open menus or states a change should cover, not to submit forms, send messages or buy anything.', inputSchema: obj({ steps: { type: 'array', minItems: 1, maxItems: 50, items: STEP } }, ['steps']) },
  { name: 'run_js', description: 'Run JavaScript in the page and get back what it returns, as JSON. The code is the body of an async function: use return; await works. world "main" sees the page\'s own variables; the default isolated world sees only the DOM. Use it to inspect or try something; save lasting changes with save_mod.', inputSchema: obj({ code: { type: 'string' }, world: { type: 'string', enum: ['isolated', 'main'] } }, ['code']) },
  { name: 'reload_tab', description: 'Reload the page and wait for it to load, to check that saved changes apply on a fresh load.', inputSchema: obj({ bypass_cache: { type: 'boolean' } }) },
  { name: 'navigate', description: 'Load another page of the same site in this tab and wait for it, to check a change there.', inputSchema: obj({ url: { type: 'string', description: 'A URL on the same site.' } }, ['url']) },
  { name: 'console_log', description: 'Console messages and uncaught exceptions of the page, with source locations. Capture starts on the first call (Chrome shows a "debugging" bar); reload or interact, then call again.', inputSchema: obj({ level: { type: 'string', enum: ['all', 'error', 'warning', 'info', 'log', 'debug'] }, limit: { type: 'integer', minimum: 1, maximum: 500 }, clear: { type: 'boolean' } }) },
  { name: 'network_log', description: 'Network requests of the page (URL, method, status, type, size, timing). Capture starts on the first call, like console_log.', inputSchema: obj({ filter: { type: 'string' }, status_min: { type: 'integer', minimum: 0, maximum: 999 }, limit: { type: 'integer', minimum: 1, maximum: 500 }, include_headers: { type: 'boolean' }, clear: { type: 'boolean' }, stop: { type: 'boolean' } }) },
];
// A website's changes can ask AI while they run; the extension runs them, so apps' changes can't yet.
export const PAGE_TOOLS = [...TOOLS.map((t) => (t.name !== 'save_mod' ? t : {
  ...t, description: `${t.description} The one exception: askAI(name, text) in js, for the instructions in ai.`,
  inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, ai: AI_SCHEMA } },
})), ...BROWSER_TOOLS];
// Tools that wait on the page (input steps, loads) get longer than the relay's usual answer time.
const SLOW = new Set(['act', 'reload_tab', 'navigate', 'screenshot']);

export const CHROME_APP = 'mac:com.google.Chrome';
export const SAFARI_APPS = new Set(['mac:com.apple.Safari', 'mac:com.apple.SafariTechnologyPreview']);
export function browserSetupURL(app = CHROME_APP) {
  return `https://beedazzle.app/?browser=${SAFARI_APPS.has(app) ? 'safari' : 'chrome'}#extension`;
}
export class BrowserSetupError extends Error {
  constructor(app = CHROME_APP, message = 'Connect the BeeDazzle extension first.') {
    super(`${message} Open ${browserSetupURL(app)} for setup.`);
    this.code = 'browser_setup_required'; this.app = app; this.setupURL = browserSetupURL(app);
  }
}
export function requireBrowserExtension(app, { allowChrome = false } = {}) {
  if (SAFARI_APPS.has(app)) throw new BrowserSetupError(app, 'Safari needs the Mac app. Select Safari in BeeDazzle to style the active tab.');
  if (app === CHROME_APP && !allowChrome) throw new BrowserSetupError(app, 'Choose the Chrome window in BeeDazzle or use the optional Chrome extension.');
}
export const BROWSER_INSTRUCTIONS = 'This request targets the existing Chrome web page through the paired extension. Render changes inside that page using save_mod CSS/JavaScript and preserve its existing controls. Do not open a separate window, popup, companion panel or replacement app unless the user explicitly requests one. Use get_page/query_page/find to inspect, and take a screenshot after a change to see how it looks before you answer. The tab and origin are pinned; do not redirect the task to another tab. Chrome settings and Web Store pages cannot be modified. JavaScript may require Allow User Scripts in the extension settings. ' + AI_GUIDE;
export class BrowserBridge {
  constructor(relay, connected) { this.relay = relay; this.connected = connected; }
  async resolve(app = CHROME_APP) {
    requireBrowserExtension(app, { allowChrome: true });
    if (app !== CHROME_APP) throw new Error('Unsupported browser target.');
    if (!this.connected()) throw new BrowserSetupError(app);
    const result = await this.relay.call('__current_tab', {}, null, 10000);
    if (result.isError) throw new Error(`Chrome could not select a page: ${result.content}. Update the BeeDazzle extension (chrome://extensions, then Update) and keep a website open.`);
    let page; try { page = JSON.parse(result.content); } catch { throw new Error('Update the BeeDazzle extension, then try again.'); }
    const url = new URL(page.url);
    if (page.protocol !== 'beedazzle-browser-1' || !Number.isInteger(page.tab_id) || page.tab_id < 0 || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Open a regular website in Chrome and reload the updated BeeDazzle extension.');
    return { kind: 'browser', key: `browser:${page.tab_id}:${url.origin}`, displayKey: CHROME_APP, tabId: page.tab_id, origin: url.origin, title: String(page.title || url.hostname).slice(0, 200) };
  }
  // An extension older than 0.14.0 would save a change without its AI, and the change's code would fail.
  async knowsAi() {
    const now = await this.relay.call('__current_tab', {}, null, 10000);
    if (now.isError) return true; // no website in front to ask about: it answers for itself
    try { return JSON.parse(now.content).ai === true; } catch { return false; }
  }
  async invoke(target, name, input) {
    if (!this.connected()) throw new Error('The BeeDazzle extension disconnected. Connect it again to continue on the same page.');
    if (name === 'discover_app') return { content: JSON.stringify({ app: CHROME_APP, name: 'Chrome', runtime: 'browser', title: target.title, origin: target.origin, engines: { dom: { connected: true, via: 'paired extension' }, panel: { available: false } }, tools: [...PAGE_TOOLS.map(t => t.name), 'undo'], instructions: BROWSER_INSTRUCTIONS }) };
    if (name === 'undo') return this.relay.call('undo', {}, target);
    validateTool(name, input, PAGE_TOOLS);
    if (name === 'save_mod' && input.ai?.length && !(await this.knowsAi())) return { content: 'Not saved: the BeeDazzle extension in this Chrome is older than AI inside changes. Chrome updates it by itself within a few hours of a release; the user can update it now with Update in chrome://extensions (Developer mode on). Until then, save the change without ai and without askAI.', isError: true };
    return this.relay.call(name, input, target, SLOW.has(name) ? 120000 : undefined);
  }
}
