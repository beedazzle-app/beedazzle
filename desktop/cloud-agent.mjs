// BeeDazzle AI as an agent of the app, for people without Claude Code or Codex: the same request, tools and
// instructions the command-line agents get, with the loop run here. The model can only call the tools `rpc`
// lists (this job's, the same as the /mcp route's): there is no shell and no file access. The one address it
// talks to is BeeDazzle's own server, and what a tool returns is only ever sent back as that tool's result.
import Anthropic from '../extension/lib/anthropic.mjs';
import { ProviderError, PROVIDERS, providerErrorText, errorAction } from '../extension/providers.js';
import { titleOf, writer } from '../extension/work.js';

export const MESSAGES_PATH = '/v1/ai/anthropic/v1/messages';
const MAX_STEPS = 40, MAX_TOKENS = 32000;
const TOOL_TEXT = 60_000;         // characters of one tool result the model reads
const BODY_LIMIT = 7_500_000;     // the server takes 8 MB
const PICTURE_BYTES = 5_000_000;  // base64, and pixels a side: more is refused by the model
const PICTURE_SIDE = 8000;
const KEEP_PICTURES = 2;
// Seconds to wait before trying a step again, by what went wrong.
const RETRIES = { busy: [2, 8, 20], offline: [1, 4] };
const BUSY = new Set(['upstream_busy', 'upstream_error', 'rate_limited', 'too_many_streams']);
export const CANCELLED = 'Request cancelled.';
// What the working screen shows while the model thinks: short titles of what it is on, and about how much it thought.
const SEEN_BETAS = 'thinking-display-titles-2026-12-01,thinking-token-count-2026-05-13';
// Where that was refused (a server and a model): asked without for as long as the app runs.
const unseen = new Set();
const refusesSeen = problem => problem.status === 400 && /beta|display|titles|thinking-/i.test(problem.message);
const SETTLE = 300; // messages sent quickly, one after the other, go into the same call
const count = v => Number.isFinite(v) && v > 0 ? v : 0;

/** BeeDazzle's server: https, or this computer in development. */
export function serverOf(api) {
  const url = new URL(api);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) throw new Error('BeeDazzle AI needs a secure connection to BeeDazzle’s server.');
  return url.origin;
}
/** A fetch that reaches one address of BeeDazzle's server and follows no redirect, so the sign-in goes nowhere else. */
export function onlyTo(address, fetch) {
  return (input, init = {}) => {
    if (new URL(typeof input === 'string' ? input : input.url ?? input).href !== address) throw new Error('BeeDazzle AI only connects to BeeDazzle’s server.');
    return fetch(address, { ...init, redirect: 'error' });
  };
}

/** Messages sent into a run while it works. `add` is false once the run has given its last answer. */
export class Inbox {
  #items = []; #open = true; #heard = null;
  /** Which messages wait: the `id` each came with. */
  ids() { return this.#items.map(x => x.id); }
  get waiting() { return this.#items.length > 0; }
  /** item: { content: blocks for the model, ... } */
  add(item) { if (!this.#open) return false; this.#items.push(item); this.#heard?.(); return true; }
  take() { return this.#items.splice(0); }
  /** Ends it, unless a message has come in the meantime. */
  close() { if (this.waiting) return false; this.#open = false; return true; }
  /** Calls `fn` when a message comes, at once if one waits already; null: no longer. */
  listen(fn) { this.#heard = fn; if (fn && this.waiting) fn(); }
}
/** A message sent while the model works, for the model. */
export function addedRequest({ text, files = [], images = [] }) {
  return [...images.map(i => picture(i.data.toString('base64'), i.mime)), { type: 'text', text: [
    // The extension's words (its inbox.js).
    files.length ? `Attached files: ${quoted(files)}` : '',
    `The user sent this while you were working. Where it differs from what they asked before, this counts:\n<request>\n${text}\n</request>`].filter(Boolean).join('\n\n') }];
}

// Settles as soon as Stop is pressed, whatever `work` is still doing.
function untilStopped(work, signal) {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error(CANCELLED));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    Promise.resolve(work).then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
const sleep = ms => new Promise(r => { setTimeout(r, ms).unref?.(); });

/** The pixel size of a PNG or JPEG from its first bytes; null when it can't be read. */
export function pictureSize(base64) {
  const b = Buffer.from(base64.slice(0, 200_000), 'base64');
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
function picture(data, mime) {
  const size = pictureSize(data);
  if (data.length > PICTURE_BYTES || size && Math.max(size.width, size.height) > PICTURE_SIDE) return { type: 'text', text: 'This picture is too large to look at. Capture a smaller part, such as the visible window.' };
  return { type: 'image', source: { type: 'base64', media_type: mime, data } };
}
// An MCP tool result as the model's.
function resultContent(content) {
  const blocks = [];
  for (const c of Array.isArray(content) ? content : []) {
    if (c?.type === 'image' && typeof c.data === 'string' && /^image\/(png|jpeg|webp|gif)$/.test(c.mimeType || '')) blocks.push(picture(c.data, c.mimeType));
    else if (c?.type === 'text' && typeof c.text === 'string' && c.text.trim()) blocks.push({ type: 'text', text: c.text.length > TOOL_TEXT ? `${c.text.slice(0, TOOL_TEXT)}\n[Cut here: ${c.text.length - TOOL_TEXT} more characters. Ask for a smaller part.]` : c.text });
  }
  return blocks.length ? blocks : [{ type: 'text', text: 'Done.' }];
}

// Thinking is tied to the conversation exactly as it was, so it goes when anything before it changes.
export function withoutThinking(messages) {
  return messages.map(m => m.role !== 'assistant' || !Array.isArray(m.content) ? m : { ...m, content: m.content.filter(b => !['thinking', 'redacted_thinking'].includes(b.type)) }).filter(m => m.content.length);
}
/** The conversation, within the server's size limit: past it, all but the newest pictures become a line of text. */
export function fitted(messages, limit = BODY_LIMIT) {
  if (JSON.stringify(messages).length <= limit) return messages;
  let kept = 0;
  const older = blocks => blocks.toReversed().map(b => b.type === 'tool_result' && Array.isArray(b.content) ? { ...b, content: older(b.content) }
    : b.type === 'image' && ++kept > KEEP_PICTURES ? { type: 'text', text: '[An earlier picture, no longer shown.]' } : b).toReversed();
  return withoutThinking(messages.toReversed().map(m => Array.isArray(m.content) ? { ...m, content: older(m.content) } : m).toReversed());
}

/** What one answer cost in dollars, from the server's price list; null when its model isn't on it. */
export function costOf(usage, model, models) {
  const price = (models || []).find(m => m.price && String(model || '').includes(m.id))?.price;
  if (!price) return null;
  return (count(usage?.input_tokens) * price.input + count(usage?.output_tokens) * price.output + count(usage?.cache_read_input_tokens) * price.cache_read + count(usage?.cache_creation_input_tokens) * price.cache_write) / 1e6;
}

// Used-up credits without the address that follows: the window has the buttons beneath.
const usedUp = text => /^[^.!?]*\b(used up|no free credits)\b[^.!?]*[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
// The SDK's error as the extension's, which has the words for what BeeDazzle's server refuses.
function refusal(e) {
  const status = e.status ?? (e instanceof Anthropic.APIConnectionError ? 0 : { unauthorized: 401, out_of_credits: 402, no_credits: 402 }[e.type] ?? 500);
  return new ProviderError(PROVIDERS.beedazzle.name, status, e.apiMessage || 'BeeDazzle AI isn’t available right now.', e.type || null);
}

/**
 * One request, from the person's words to the reply.
 *   api, token(): BeeDazzle's server, and the sign-in, asked for at every step so signing out ends the run
 *   system, content: the instructions, and the first message (text, or blocks with the person's pictures)
 *   rpc(message): this job's MCP server, in process
 *   prices(): the server's models with their prices, once known
 *   onEvent(event): what it does, as extension/work.js reads it: 'began', 'thinking', 'writing', 'text', 'again', 'answered'
 *   inbox: messages sent while it works. One that comes before the answer has begun stops that call only, and the next
 *     one has it; otherwise it goes behind the running step's result, or behind the answer (onAnswer) as the next turn.
 * An error carries `action`, what the window can offer beside it: 'sign-in', 'add-key' (credits used up) or
 * 'own-key' (today's limit, which no plan lifts).
 */
export async function runCloudAgent({ api, token, model = 'claude-auto', system, content, rpc, chat, signal, prices = () => [], onProgress = () => {}, onNote = () => {}, onUsage = () => {}, onEvent = () => {}, onAnswer = () => {}, inbox = new Inbox(), fetch = globalThis.fetch, wait = sleep, maxSteps = MAX_STEPS, bodyLimit = BODY_LIMIT }) {
  const server = serverOf(api), secrets = new Set();
  const clean = text => [...secrets].reduce((t, s) => t.replaceAll(s, '[redacted]'), String(text ?? ''));
  const told = (e, action) => Object.assign(new Error(clean(e)), { action });
  let calls = 0;
  const mcp = async (method, params) => (await rpc({ jsonrpc: '2.0', id: ++calls, method, ...(params ? { params } : {}) }))?.result ?? { content: [{ type: 'text', text: 'This tool is not available.' }], isError: true };
  if (signal?.aborted) throw new Error(CANCELLED);
  const { instructions } = await mcp('initialize', { protocolVersion: '2025-11-25' });
  const { tools: listed } = await mcp('tools/list');
  const tools = listed.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema, eager_input_streaming: true }));
  let messages = [{ role: 'user', content: typeof content === 'string' ? [{ type: 'text', text: content }] : content }];
  const where = `${server} ${model}`;
  let tokens = 0, usd = 0, stripped = false;

  // `answering`: told when its answer to the person begins, and again when that turns into a step.
  const answer = async (signal, answering) => {
    const key = token();
    if (!key) throw told(providerErrorText(new ProviderError(PROVIDERS.beedazzle.name, 401, '', 'unauthorized')), 'sign-in');
    secrets.add(key);
    // Every setting is given, so none of the computer's own Anthropic settings apply.
    const client = new Anthropic({ baseURL: server + '/v1/ai/anthropic', apiKey: null, authToken: key, maxRetries: 0, logLevel: 'off', fetch: onlyTo(server + MESSAGES_PATH, fetch) });
    const seen = !unseen.has(where), steps = new Map();
    const stream = client.messages.stream({
      model, max_tokens: MAX_TOKENS, thinking: { type: 'adaptive', display: seen ? 'titles' : 'summarized' },
      output_config: { effort: model === 'claude-haiku-5-5' ? 'high' : 'medium' },
      cache_control: { type: 'ephemeral' }, system: [system, instructions].filter(Boolean).join('\n\n'), tools, messages,
    }, { signal, headers: { ...(chat ? { 'x-beedazzle-chat': chat } : {}), ...(seen ? { 'anthropic-beta': SEEN_BETAS } : {}) } });
    // The pieces as they come: the SDK's own reading of a step leaves out a text until it is finished, and a change's CSS is one text.
    stream.on('streamEvent', ev => {
      if (signal.aborted) return;
      const { index, delta } = ev;
      if (ev.type === 'content_block_start') {
        onEvent({ type: 'began' });
        if (ev.content_block.type === 'tool_use') { answering(false); steps.set(index, writer(ev.content_block.name, onEvent)); }
      } else if (ev.type === 'content_block_stop') steps.get(index)?.end();
      else if (delta?.type === 'input_json_delta') steps.get(index)?.add(delta.partial_json);
      else if (delta?.type === 'text_delta' && delta.text) { answering(true); onEvent({ type: 'text', delta: clean(delta.text) }); }
      else if (delta?.type === 'thinking_delta' && seen) {
        const title = String(delta.thinking ?? '').split('\n').map(titleOf).findLast(Boolean), thought = delta.estimated_tokens;
        if (title || thought > 0) onEvent({ type: 'thinking', ...(title ? { title: clean(title) } : {}), ...(thought > 0 ? { tokens: thought } : {}) });
      }
    });
    return { message: await stream.finalMessage(), seen };
  };
  // The same, stopped by a message that comes before it has begun to answer.
  const call = async () => {
    const own = new AbortController(), stop = () => own.abort();
    let answers = false;
    signal?.addEventListener('abort', stop, { once: true });
    inbox.listen(() => { if (!answers) stop(); });
    try { return await untilStopped(answer(own.signal, on => { answers = on; if (!on && inbox.waiting) stop(); }), own.signal); }
    finally { inbox.listen(null); signal?.removeEventListener('abort', stop); }
  };
  // One step's answer, or null when a message came first. No tool has run for it yet, so it can be asked for again.
  const step = async () => {
    messages = fitted(messages, bodyLimit);
    for (let busy = 0, offline = 0, unread = 0; ;) {
      let seconds;
      try { return await call(); }
      catch (e) {
        if (signal?.aborted) throw new Error(CANCELLED);
        if (inbox.waiting) return null;
        if (e.action) throw e;
        if (!(e instanceof Anthropic.APIError)) {
          // A tool's input that could not be read as JSON.
          if (e instanceof Anthropic.AnthropicError && unread++ < 2) continue;
          throw told(e.message);
        }
        const problem = refusal(e);
        if (!unseen.has(where) && refusesSeen(problem)) { unseen.add(where); continue; }
        if (problem.status === 400 && !stripped && /thinking/i.test(problem.message)) { stripped = true; messages = withoutThinking(messages); continue; }
        if (BUSY.has(problem.code)) seconds = RETRIES.busy[busy++];
        else if (problem.status === 0) seconds = RETRIES.offline[offline++];
        if (!seconds) { const action = problem.code === 'daily_limit' ? 'own-key' : errorAction(problem); throw told(action === 'add-key' ? usedUp(providerErrorText(problem)) : providerErrorText(problem), action); }
      }
      onProgress('BeeDazzle AI is busy; trying again');
      await untilStopped(Promise.race([wait(seconds * 1000), new Promise(heard => inbox.listen(heard))]), signal);
      inbox.listen(null);
      if (inbox.waiting) return null;
    }
  };
  // What was sent meanwhile goes to the model at the end of the conversation: in the last turn when that is the person's.
  const hear = async () => {
    await untilStopped(sleep(SETTLE), signal);
    const content = inbox.take().flatMap(item => item.content), last = messages.at(-1);
    messages = last.role === 'user' ? [...messages.slice(0, -1), { ...last, content: [...last.content, ...content] }] : [...messages, { role: 'user', content }];
  };

  onProgress('Waiting for BeeDazzle AI');
  for (let n = 0; n < maxSteps || inbox.waiting; n++) {
    if (inbox.waiting) { await hear(); n = 0; }
    const got = await step();
    if (!got) { onEvent({ type: 'again' }); continue; }
    const { message, seen } = got;
    const u = message.usage, cost = costOf(u, message.model, prices());
    tokens += count(u?.input_tokens) + count(u?.output_tokens) + count(u?.cache_creation_input_tokens) + count(u?.cache_read_input_tokens);
    usd = cost === null || usd === null ? null : usd + cost;
    onUsage({ tokens, ...(usd === null ? {} : { usd }) });
    const said = message.content.filter(b => b.type === 'text').map(b => b.text).join('\n\n').trim();
    if (message.stop_reason === 'refusal') throw told('BeeDazzle AI declined this request.');
    for (const block of message.content) {
      if (block.type === 'thinking' && !seen && block.thinking?.trim()) onNote('think', clean(block.thinking));
      if (block.type === 'text' && block.text.trim()) onNote('say', clean(block.text));
    }
    const uses = message.content.filter(b => b.type === 'tool_use');
    if (message.stop_reason === 'max_tokens' && uses.length) throw told('BeeDazzle AI ran out of room while writing a change. Try asking for something smaller.');
    if (message.content.length) messages.push({ role: 'assistant', content: message.content });
    if (message.stop_reason === 'pause_turn') continue;
    if (message.stop_reason !== 'tool_use' || !uses.length) {
      const reply = message.stop_reason === 'max_tokens' ? `${said}\n\nThe reply was cut short. Ask again to continue.` : said;
      const words = clean(reply).trim().slice(0, 18000) || 'The agent finished without a reply. Check the saved changes.';
      if (inbox.close()) return words;
      onAnswer(words);
      onEvent({ type: 'answered' });
      continue;
    }
    const results = [];
    for (const use of uses) {
      if (signal?.aborted) throw new Error(CANCELLED);
      // A step that hasn't started waits for what the message says.
      if (inbox.waiting) { results.push({ type: 'tool_result', tool_use_id: use.id, content: [{ type: 'text', text: 'Not done: the user sent a message first.' }] }); continue; }
      const result = await untilStopped(mcp('tools/call', { name: use.name, arguments: use.input }), signal);
      results.push({ type: 'tool_result', tool_use_id: use.id, content: resultContent(result.content), ...(result.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: 'user', content: results });
  }
  return 'Stopped after too many steps. Ask again to continue.';
}

// The request, as BeeDazzle's server and the model read it. A page's address and title, an earlier reply or an
// app's name can't close the part they are quoted in or write a <request> of their own: `<` goes as \u003c.
const quoted = value => JSON.stringify(value ?? null).replaceAll('<', '\\u003c');
export function cloudRequest({ target, history = [], instructions = '', context = null, text, files = [], images = [] }) {
  const page = target.kind === 'browser' ? `<page url=${quoted(target.origin)} title=${quoted(target.title || '')}>\n</page>` : '';
  const words = [
    `Target: ${quoted(target)}`, instructions, context ? quoted(context) : '', files.length ? `Attached files: ${quoted(files)}` : '', page,
    history.length ? `<earlier_in_this_chat>\n${history.map(quoted).join('\n')}\n</earlier_in_this_chat>` : '',
    `<request>\n${text}\n</request>`,
  ].filter(Boolean).join('\n\n');
  return [...images.map(i => picture(i.data.toString('base64'), i.mime)), { type: 'text', text: words }];
}
