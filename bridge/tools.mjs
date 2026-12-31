// The browser tools an agent gets, with their JSON Schemas. extension/actions.js runs them. BeeDazzle's
// API offers agents the same list, so a tool added or changed here has to change there too.
import { AI_SCHEMA } from '../extension/ai-jobs.mjs';

const TAB = { type: 'integer', description: 'Tab id from list_tabs. Default: the tab the user is looking at.' };
const BROWSER = { type: 'string', description: 'Browser id from browsers. Default: the most recently active linked browser.' };
const obj = (properties, required = []) => ({ type: 'object', properties: { ...properties, browser_id: BROWSER }, required, additionalProperties: false });

const STEP = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['click', 'dblclick', 'hover', 'type', 'fill', 'press', 'select', 'check', 'uncheck', 'scroll', 'focus', 'wait_for', 'wait'] },
    selector: { type: 'string', description: 'CSS selector. Use text=Some label to match visible text.' },
    text: { type: 'string', description: 'For type/fill: the text. For wait_for with no selector: text to wait for.' },
    key: { type: 'string', description: 'For press: a key such as Enter, Escape, Tab, ArrowDown, or a combination like Control+a.' },
    value: { type: 'string', description: 'For select: the option value or label.' },
    x: { type: 'number' },
    y: { type: 'number', description: 'For scroll: pixels (or use selector to scroll it into view).' },
    timeout_ms: { type: 'integer', description: 'For wait_for/wait. Default 5000, max 20000.' },
  },
  required: ['action'],
  additionalProperties: false,
};

export const BROWSER_TOOLS = [
  // ---- chat ----
  { name: 'reply', scope: 'read', description: 'Show a message from you in the user\'s BeeDazzle chat.', inputSchema: obj({ text: { type: 'string' } }, ['text']) },

  // ---- tabs ----
  { name: 'list_tabs', scope: 'read', description: 'Every open tab in every window (id, title, URL, active) and which one the user is looking at.', inputSchema: obj({}) },
  { name: 'open_tab', scope: 'act', description: 'Open a URL in a new tab.', inputSchema: obj({ url: { type: 'string' }, active: { type: 'boolean', description: 'Default true.' } }, ['url']) },
  { name: 'navigate', scope: 'act', description: 'Load a URL in a tab, or go back/forward. Waits for the page to load.', inputSchema: obj({ url: { type: 'string', description: 'A URL, or "back" / "forward".' }, tab_id: TAB }, ['url']) },
  { name: 'activate_tab', scope: 'act', description: 'Switch to a tab and bring its window to the front.', inputSchema: obj({ tab_id: TAB }, ['tab_id']) },
  { name: 'close_tab', scope: 'act', description: 'Close a tab.', inputSchema: obj({ tab_id: TAB }, ['tab_id']) },
  { name: 'reload_tab', scope: 'act', description: 'Reload a tab and wait for it to load.', inputSchema: obj({ tab_id: TAB, bypass_cache: { type: 'boolean' } }) },

  // ---- reading ----
  { name: 'get_page', scope: 'read', description: 'Read a tab: mode "outline" (default) is a compact DOM with selector-friendly attributes; "text" is the visible text. Scope it with selector. Output is capped at max_chars (default 40000).', inputSchema: obj({ tab_id: TAB, mode: { type: 'string', enum: ['outline', 'text'] }, selector: { type: 'string' }, max_chars: { type: 'integer', minimum: 1000, maximum: 200000 } }) },
  { name: 'query_page', scope: 'read', description: 'outerHTML of elements matching a CSS selector (each cut at 3000 characters) and the match count.', inputSchema: obj({ selector: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 }, tab_id: TAB }, ['selector']) },
  { name: 'find', scope: 'read', description: 'Find visible elements containing some text; returns a unique CSS selector, tag, text and position for each. Fastest way to target "the Subscribe button".', inputSchema: obj({ text: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 }, tab_id: TAB }, ['text']) },
  { name: 'screenshot', scope: 'read', description: 'A JPEG of a tab as the user sees it. full_page captures the whole scrollable page; selector crops to one element; scale shrinks it (default 1, max 1). Background tabs are captured without switching to them.', inputSchema: obj({ tab_id: TAB, full_page: { type: 'boolean' }, selector: { type: 'string' }, scale: { type: 'number', minimum: 0.2, maximum: 1 }, quality: { type: 'integer', minimum: 30, maximum: 95 } }) },

  // ---- acting ----
  { name: 'act', scope: 'act', description: 'Interact with a page through real input events: a list of steps (click, type, fill, press, select, check, scroll, hover, wait_for…) run in order; stops at the first failure and reports which step failed. Returns the URL and title after.', inputSchema: obj({ steps: { type: 'array', minItems: 1, maxItems: 50, items: STEP }, tab_id: TAB }, ['steps']) },
  { name: 'run_js', scope: 'code', description: 'Run JavaScript in a tab and get back what it returns, as JSON (cut at 100000 characters). The code is the body of an async function: use return; await works. world "main" sees the page\'s own variables; the default isolated world sees only the DOM.', inputSchema: obj({ code: { type: 'string' }, world: { type: 'string', enum: ['isolated', 'main'] }, tab_id: TAB }, ['code']) },

  // ---- mods ----
  { name: 'list_mods', scope: 'read', description: 'Saved changes with their code: those that apply to a tab, or every change with all: true.', inputSchema: obj({ all: { type: 'boolean' }, tab_id: TAB }) },
  { name: 'save_mod', scope: 'mods', description: 'Create or revise a change (CSS and/or JS that runs on every matching page until removed) and apply it to the tab now. Reports any error it threw. Pass id to revise. description is a one-line summary the user sees on their dashboard.', inputSchema: obj({ id: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' }, matches: { type: 'array', items: { type: 'string' }, description: 'Chrome match patterns for the whole site, e.g. ["https://www.youtube.com/*"]. One page only when the user means just that page.' }, css: { type: 'string' }, js: { type: 'string', description: 'Body of an async function; onCleanup(fn) registers undo steps.' }, ai: AI_SCHEMA, tab_id: TAB }, ['name', 'matches']) },
  { name: 'toggle_mod', scope: 'mods', description: 'Turn a change on or off without deleting it.', inputSchema: obj({ id: { type: 'string' }, enabled: { type: 'boolean' } }, ['id', 'enabled']) },
  { name: 'delete_mod', scope: 'mods', description: 'Delete a change and undo it on open tabs.', inputSchema: obj({ id: { type: 'string' } }, ['id']) },

  // ---- debugging ----
  { name: 'network_log', scope: 'network', description: 'Network requests of a tab (URL, method, status, type, size, timing, and with include_headers the headers). Capture starts on the first call (Chrome shows a "debugging" bar while it runs); reload or interact, then call again. Filter by url substring or status. Use cdp Network.getResponseBody for a body.', inputSchema: obj({ tab_id: TAB, filter: { type: 'string' }, status_min: { type: 'integer' }, limit: { type: 'integer', minimum: 1, maximum: 500 }, include_headers: { type: 'boolean' }, clear: { type: 'boolean' }, stop: { type: 'boolean' } }) },
  { name: 'console_log', scope: 'network', description: 'Console messages and uncaught exceptions of a tab, with source locations. Capture starts on the first call, like network_log.', inputSchema: obj({ tab_id: TAB, level: { type: 'string', enum: ['all', 'error', 'warning', 'info', 'log', 'debug'] }, limit: { type: 'integer', minimum: 1, maximum: 500 }, clear: { type: 'boolean' } }) },
  { name: 'cdp', scope: 'code', description: 'Send a raw Chrome DevTools Protocol command to a tab (e.g. Network.getResponseBody, Performance.getMetrics, Emulation.setDeviceMetricsOverride, DOM.getDocument) and get its result.', inputSchema: obj({ method: { type: 'string' }, params: { type: 'object' }, tab_id: TAB }, ['method']) },
  { name: 'cookies', scope: 'sensitive', description: 'Cookies Chrome would send to a URL (name, domain, path, expiry, flags; values only with include_values).', inputSchema: obj({ url: { type: 'string' }, include_values: { type: 'boolean' } }, ['url']) },
];

// Checks arguments against the subset of JSON Schema the tool definitions use.
export function validate(schema, value, path = 'arguments') {
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return `${path} must be an object`;
    for (const k of schema.required ?? []) if (value[k] === undefined) return `${path}.${k} is required`;
    for (const [k, v] of Object.entries(value)) {
      const sub = schema.properties?.[k];
      if (!sub) {
        if (schema.additionalProperties === false) return `${path}.${k} is not a known parameter`;
        continue;
      }
      if (v === undefined || v === null) continue;
      const err = validate(sub, v, `${path}.${k}`);
      if (err) return err;
    }
    return null;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return `${path} must be an array`;
    if (schema.minItems && value.length < schema.minItems) return `${path} needs at least ${schema.minItems} item(s)`;
    if (schema.maxItems && value.length > schema.maxItems) return `${path} has more than ${schema.maxItems} items`;
    if (schema.items) for (let i = 0; i < value.length; i++) { const e = validate(schema.items, value[i], `${path}[${i}]`); if (e) return e; }
    return null;
  }
  if (schema.type === 'string' && typeof value !== 'string') return `${path} must be a string`;
  if (schema.type === 'boolean' && typeof value !== 'boolean') return `${path} must be true or false`;
  if (schema.type === 'integer' && !Number.isInteger(value)) return `${path} must be an integer`;
  if (schema.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) return `${path} must be a number`;
  if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of ${schema.enum.join(', ')}`;
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) return `${path} must be at least ${schema.minimum}`;
  if (typeof value === 'number' && schema.maximum !== undefined && value > schema.maximum) return `${path} must be at most ${schema.maximum}`;
  return null;
}
