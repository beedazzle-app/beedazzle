// A whole request at real speed through the real agent loop (cloud-agent.mjs) and its progress, for `preview.mjs --play`:
// the answers of a real run (test/visual/pink-hearts-titles-*-events.json: Haiku 5.5 asked for "Make it pink and girly,
// with little hearts" on Wikipedia), every piece at the moment it came. Nothing leaves this computer.
import fs from 'node:fs';
import { runCloudAgent, addedRequest, cloudRequest, Inbox } from '../../cloud-agent.mjs';
import { PAGE_TOOLS } from '../../browser.mjs';
import { TOOLS, rpc } from '../../core.mjs';
import { RunProgress } from '../../progress.mjs';

export const ASK = 'Make it pink and girly, with little hearts';
const SAID = { pink: 'Wikipedia is pink now, with little hearts in the background and after each title. It stays that way on every article.', blue: 'Wikipedia is blue now instead of pink, and the little hearts are still there. It stays that way on every article.' };
// Blue in place of pink: red and blue change places in every color, and nothing gets longer or shorter.
const toBlue = text => text.replace(/(#|%23)([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b/gi, '$1$4$3$2').replace(/pink/g, 'blue').replace(/Pink/g, 'Blue');
const load = run => {
  const events = JSON.parse(fs.readFileSync(new URL(`../../../test/visual/pink-hearts-titles-${run}-events.json`, import.meta.url)));
  return [...new Set(events.map(e => e.answer))].map(n => events.filter(e => e.answer === n));
};

/** A made-up server that answers with the recording. quiet: no titles or counts; lump: each change all at once. */
export function recorded({ run = 1, quiet = false, lump = false, speed = 1 } = {}) {
  let answers = load(run), n = 0, color = 'pink';
  return async (url, { body, signal } = {}) => {
    // A message sent into the work: from there on it is the other run, in blue.
    if (color === 'pink' && /<request>\\nblue/i.test(body)) { color = 'blue'; answers = load(2); n = 0; }
    const events = answers[n] ?? answers.at(-1), from = answers[n - 1]?.at(-1).at ?? 0, words = SAID[color]; n++;
    const all = events.map(e => e.json ?? '').join(''), json = color === 'blue' ? toBlue(all) : all, title = t => color === 'blue' ? toBlue(t ?? '') : t ?? '';
    const chars = events.reduce((sum, e) => sum + (e.delta === 'text_delta' ? e.chars : 0), 0), bytes = new TextEncoder();
    return new Response(new ReadableStream({ async start(c) {
      let over = false, used = 0, said = 0, waited = '';
      signal?.addEventListener('abort', () => { over = true; try { c.error(signal.reason); } catch {} });
      const send = (type, d = {}) => c.enqueue(bytes.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`)), began = Date.now();
      const delta = (index, type, d) => send('content_block_delta', { index, delta: { type, ...d } });
      for (const e of events) {
        const wait = (e.at - from) / speed - (Date.now() - began);
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        if (over) return;
        const { index } = e;
        if (e.type === 'message_start') send(e.type, { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 9000, output_tokens: 1 } } });
        else if (e.type === 'content_block_start') send(e.type, { index, content_block: e.block === 'thinking' ? { type: 'thinking', thinking: '', signature: '' } : e.block === 'tool_use' ? { type: 'tool_use', id: `t${e.at}`, name: e.tool, input: {} } : { type: 'text', text: '' } });
        else if (e.type === 'content_block_stop') { if (waited) delta(index, 'input_json_delta', { partial_json: waited }); waited = ''; send(e.type, { index }); }
        else if (e.delta === 'thinking_delta') { if (!quiet) delta(index, e.delta, { thinking: title(e.title), estimated_tokens: e.estimated_tokens ?? null }); }
        else if (e.delta === 'signature_delta') delta(index, e.delta, { signature: 's' });
        else if (e.delta === 'input_json_delta') { const piece = json.slice(used, used += (e.json ?? '').length); if (lump) waited += piece; else delta(index, e.delta, { partial_json: piece }); }
        else if (e.delta === 'text_delta') { const was = said; said += e.chars; delta(index, e.delta, { text: words.slice(Math.round(was / chars * words.length), Math.round(said / chars * words.length)) }); }
        else if (e.type === 'message_delta') send(e.type, { delta: { stop_reason: e.stop, stop_sequence: null }, usage: { output_tokens: 1200 } });
        else if (e.type === 'message_stop') send(e.type);
      }
      c.close();
    } }), { headers: { 'content-type': 'text/event-stream' } });
  };
}

/** The run itself, as desktop/companion.mjs starts one. onWork: its state moved; onSteps: a step began or ended. */
export function playRun({ text, page = true, app = '', fetch, onWork, onSteps, onAnswer }) {
  const stop = new AbortController(), inbox = new Inbox(), progress = new RunProgress({ target: { kind: 'browser' }, app, page, working: () => onWork(progress), notify: () => onSteps(progress) });
  const tool = (name, args) => progress.tool(name, async () => { await new Promise(r => setTimeout(r, 120)); return { content: 'Saved.' }; }, args);
  // The recording is the extension's, whose changes say where they apply; the app's go to the page they are for.
  const fits = message => { const { matches, ...args } = message.params?.arguments ?? {}; return matches ? { ...message, params: { ...message.params, arguments: args } } : message; };
  const done = runCloudAgent({ api: 'http://127.0.0.1:9', token: () => 'preview', system: '', content: cloudRequest({ target: { kind: 'browser', key: 'browser:1', origin: 'https://example.com' }, text }), signal: stop.signal, inbox, fetch,
    rpc: message => rpc(fits(message), tool, { tools: page ? PAGE_TOOLS : TOOLS, instructions: '' }),
    onNote: (kind, note) => progress.note(kind, note), onEvent: ev => progress.event(ev), onAnswer: reply => { progress.finish(reply); onAnswer(reply, progress.split(), inbox.ids()); } })
    .then(reply => { progress.finish(reply); return { reply, steps: progress.steps() }; });
  return { progress, done, stop: () => stop.abort(), say: (text, id) => { if (!inbox.add({ id, text, content: addedRequest({ text }) })) return false; progress.event({ type: 'message' }); return true; } };
}
