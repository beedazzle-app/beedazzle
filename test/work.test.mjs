// The working screen's data (extension/work.js): a change that is only half written, cut at every character; the
// phases and how long each stays; and what the two model loops tell while a change is being written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PHASES, CATS, CELLS, blocksOf, emptyCells, nextCat, parseSoFar, phaseOf, showing, startWork, titleOf, wordsOf, workAfter, writer, written } from '../extension/work.js';
import { TOOLS } from '../extension/agent.js';
import { runChat } from '../extension/providers.js';
import Anthropic from '../extension/lib/anthropic.mjs';

const CSS = `/* a brace } in { a comment */
:root { --pink: #ffc0cb; --deep: var(--pink); }
body, .red { background: var(--deep) !important; color: rgb(90 20 60 / .9) }
a[title="}"]::after { content: "{ \\" }"; }
.logo { background: url(data:image/svg+xml;utf8,<svg>{}</svg>); border: 1px solid hotpink }
@media (max-width: 600px) { h1 { color: #C71585; } h2 { margin: 0 } }
@import "x.css";
@keyframes beat { 50% { background-color: Gold } }
.card { &:hover { color: teal } }`;
const INPUT = { name: 'Pink “Wikipedia” 💗', description: 'All of it, pink.', matches: ['https://en.wikipedia.org/*'], css: CSS, js: 'x'.repeat(500), n: 12, on: true };

test('a half-written input reads as far as it got, cut anywhere', () => {
  const text = JSON.stringify(INPUT, null, 1).replace('💗', '\\ud83d\\udc97');
  assert.deepEqual(parseSoFar(text), INPUT);
  for (let i = 0; i <= text.length; i++) {
    const got = parseSoFar(text.slice(0, i));
    for (const [k, v] of Object.entries(got ?? {})) {
      if (typeof v === 'string') assert.ok(INPUT[k].startsWith(v), `${i}: ${k}`);
      else if (Array.isArray(v)) assert.ok(v.every((x, n) => INPUT[k][n].startsWith(x)), `${i}: ${k}`);
      else assert.equal(v, INPUT[k], `${i}: ${k}`);
    }
  }
  for (const odd of ['', ' ', '{', '[', '"', 'nonsense', '{"a"}', '{a:1}', '}', '{"a":"\\', '{"a":"\\u00', '{"__proto__":{"x":1}}', '[1,{"b":[']) assert.doesNotThrow(() => written(parseSoFar(odd)), odd);
  assert.equal({}.x, undefined);
});

test('blocks count when they close: comments, strings, addresses and @media', () => {
  const whole = blocksOf(CSS);
  assert.deepEqual(whole.map((b) => b.at), ['', '', '', '', 'media', 'import', 'keyframes', '']);
  assert.equal(whole.map((b) => b.text).join('\n'), CSS);
  for (let i = 0; i <= CSS.length; i++) {
    const part = blocksOf(CSS.slice(0, i));
    assert.deepEqual(part.map((b) => b.text), whole.slice(0, part.length).map((b) => b.text), `cut at ${i}`);
  }
  assert.deepEqual(blocksOf('a{color:red').length, 0);
  assert.equal(blocksOf('/* {} */').length, 0);
});

test('one cell for each finished rule, in its own color, and for JavaScript as it grows', () => {
  const { name, cells } = written(INPUT);
  assert.equal(name, INPUT.name);
  assert.deepEqual(cells, ['#ffc0cb', '#ffc0cb', '#ffd739', 'hotpink', '#C71585', '#ffd739', 'Gold', 'teal', '#b1cff5', '#b1cff5']);
  // Cells only ever get more, and keep their place.
  const text = JSON.stringify(INPUT);
  let before = [];
  for (let i = 0; i <= text.length; i++) {
    const now = written(parseSoFar(text.slice(0, i)));
    assert.deepEqual(now.cells.slice(0, before.length), before, `cut at ${i}`);
    assert.ok(['', INPUT.name].includes(now.name), `cut at ${i}: ${now.name}`);
    before = now.cells;
  }
  assert.deepEqual(before, cells);
  // A color can't be anything but a color.
  assert.deepEqual(written({ css: 'a{color:url(https://x.example/red)} b{color:expression(alert(1))} c{font-family:Tan} d{color:rgb(1,2,3);} e{color:#12}' }).cells, ['#ffd739', '#ffd739', '#ffd739', 'rgb(1,2,3)', '#ffd739']);
  for (const odd of [null, undefined, 7, [], { css: 7, js: null, name: {} }]) assert.deepEqual(written(odd).cells, []);
  assert.equal(written({ css: 'a{}', js: 'x' }).part, 'js');
  assert.equal(written({ js: 'x', css: 'a{}' }).part, 'css');
});

test('every step has a phase, and every phase words, a cat and a color', () => {
  assert.deepEqual(TOOLS.map((t) => phaseOf(t.name).phase), ['searching', 'making', 'trying']);
  for (const [tool, phase] of [['get_page', 'reading'], ['network_log', 'reading'], ['find', 'searching'], ['screenshot', 'looking'], ['run_js', 'trying'], ['act', 'trying'], ['constructor', 'trying'], [undefined, 'trying']]) assert.equal(phaseOf(tool).phase, phase);
  for (const p of Object.values(PHASES)) assert.ok(p.words && CATS.includes(p.cat) && p.block);
  assert.equal(CATS.length, 14);
  assert.equal(wordsOf('making', ''), 'Making your change');
  assert.equal(wordsOf('making', 'Pink'), 'Making “Pink”');
  assert.equal(wordsOf('trying', 'Pink'), 'Trying it out');
});

test('a phase stays a second and a half, the newest wins, and what plays once comes at once', () => {
  let s = showing(null, { phase: 'reading' }, 0);
  assert.deepEqual([s.phase, s.cat, s.block], ['reading', 'work-reading', 'sky']);
  assert.equal(showing(s, { phase: 'searching' }, 100), s);
  assert.equal(showing(s, { phase: 'thinking' }, 1499), s);
  s = showing(s, { phase: 'thinking' }, 1500);
  assert.equal(s.phase, 'thinking');
  s = showing(s, { phase: 'message' }, 1600);
  assert.equal(s.phase, 'message');
  // It reads the message and nods before the next thing is shown.
  assert.equal(showing(s, { phase: 'thinking' }, 6400), s);
  const again = showing(s, { phase: 'message', again: true }, 2000);
  assert.deepEqual([again.cat, again.n], ['work-message', s.n + 1]);
  assert.equal(showing(s, { phase: 'stopped' }, 1700).phase, 'stopped');
  s = showing(s, { phase: 'thinking' }, 6500);
  assert.equal(s.phase, 'thinking');
  // JavaScript has the computer; the words and the time are still those of the same phase.
  s = showing(s, { phase: 'making', part: 'css' }, 9000);
  assert.equal(showing(s, { phase: 'making', part: 'js' }, 9500), s);
  s = showing(s, { phase: 'making', part: 'js' }, 10600);
  assert.deepEqual([s.cat, s.since], ['work-computer', 9000]);
});

test('thinking goes round its four cats; anything else for long has a coffee now and then', () => {
  const run = (phase, until) => {
    let s = null;
    const cats = [];
    for (let t = 0; t < until; t += 250) {
      const was = s?.cat;
      s = showing(s, { phase }, t);
      assert.equal(s.phase, phase);
      if (s.cat !== was) cats.push([t / 1000, s.cat.slice(5)]);
    }
    return cats;
  };
  assert.deepEqual(run('thinking', 42000), [[0, 'thinking'], [10, 'building'], [20, 'ideas'], [30, 'coffee'], [40, 'thinking']]);
  assert.deepEqual(run('trying', 60000), [[0, 'computer'], [12, 'coffee'], [22, 'computer'], [32, 'coffee'], [42, 'computer'], [52, 'coffee']]);
});

test('the cat to have ready is the one that comes next', () => {
  let s = null;
  for (let t = 0; t <= 60000; t += 250) {
    const was = s;
    s = showing(s, { phase: 'thinking' }, t);
    if (was && was.cat !== s.cat) assert.equal(s.cat, nextCat(was));
  }
  assert.deepEqual(['reading', 'making', 'message'].map((phase) => nextCat({ phase, cat: PHASES[phase].cat })), Array(3).fill('work-thinking'));
  assert.deepEqual(['done', 'stopped'].map((phase) => nextCat({ phase })), ['', '']);
});

test('titles: plain words only, without the full stop', () => {
  assert.equal(titleOf('Choosing a soft pink for the page.\n'), 'Choosing a soft pink for the page');
  assert.equal(titleOf(' Reading what’s there… '), 'Reading what’s there…');
  for (const no of ['', '\n', null, 'Checking the #content part', 'Using .mw-body', 'Writing a { color } rule', 'Picking selectors', 'Reading the DOM', 'Calling the save_mod tool', 'Making JSON', 'Checking the selectors for the content area.', 'Finishing the CSS', 'Changing the tool schemas', 'a/b', 'x'.repeat(161)]) assert.equal(titleOf(no), '', String(no));
  // “CSS” goes, the thought stays.
  assert.equal(titleOf('Writing the heart-pattern CSS for the page background.\n'), 'Writing the heart-pattern for the page background');
  assert.equal(titleOf('CSS colors for the links'), 'Colors for the links');
  for (const yes of ['Writing pink overrides for the page', 'Drafting the heart-pattern tile for the page background']) assert.equal(titleOf(`${yes}.`), yes);
  assert.equal(titleOf('Stooling around in the kingdom'), 'Stooling around in the kingdom');
  let w = startWork(0);
  w = workAfter(w, { type: 'thinking', title: 'Choosing colors.', tokens: 150 }, 1);
  w = workAfter(w, { type: 'thinking', title: 'Fixing #id', tokens: null }, 1);
  assert.deepEqual([w.title, w.thought, emptyCells(w.thought)], ['Choosing colors', 150, 1]);
  assert.equal(workAfter(w, { type: 'thinking' }, 1), w);
  assert.deepEqual([emptyCells(0), emptyCells(99), emptyCells(1000), emptyCells(1e6)], [0, 0, 10, CELLS]);
});

test('a request from start to end', () => {
  let w = startWork(5);
  const go = (...evs) => { for (const ev of evs) w = workAfter(w, ev, 9); return w; };
  assert.equal(go({ type: 'usage', tokens: 1 }).phase, 'reading');
  assert.equal(go({ type: 'began' }).phase, 'thinking');
  assert.equal(go({ type: 'text', delta: 'Let me ' }, { type: 'text', delta: 'look.' }).answer, 'Let me look.');
  assert.deepEqual([w.phase, w.answerAt], ['writing', 9]);
  assert.deepEqual([go({ type: 'writing', name: 'query_page', input: {} }).phase, w.answer], ['searching', '']);
  assert.equal(go({ type: 'tool', name: 'query_page', input: { selector: 'a' } }, { type: 'tool_result', name: 'query_page' }, { type: 'began' }).phase, 'thinking');
  go({ type: 'writing', name: 'save_mod', input: { name: 'Pink', css: 'a{color:red}'.repeat(40) } });
  assert.deepEqual([w.phase, w.name, w.count, w.cells.length], ['making', 'Pink', 40, CELLS]);
  assert.equal(go({ type: 'thinking', title: 'Choosing a soft pink.', tokens: 1 }, { type: 'tool', name: 'query_page', input: {} }, { type: 'tool_result', name: 'query_page' }).title, '', 'the old thought is over');
  go({ type: 'tool', name: 'save_mod', input: { name: 'Pink' } }, { type: 'tool_result', name: 'save_mod', isError: false });
  assert.deepEqual([w.steps, w.saves, w.count], [3, 1, 40]);
  go({ type: 'message' }, { type: 'again' });
  assert.deepEqual([w.said, w.count, w.name, w.started], [1, 0, '', 5]);
  // A model that doesn't stream has no comb, but its step has a name.
  const quiet = workAfter(startWork(0), { type: 'tool', name: 'save_mod', input: { name: 'Pink', css: 'a{}' } }, 1);
  assert.deepEqual([quiet.phase, quiet.name, quiet.count], ['making', 'Pink', 0]);
});

test('at most four times a second, and the last piece always counts', () => {
  let t = 0;
  const told = [];
  const w = writer('save_mod', (ev) => told.push(ev.input), () => t);
  for (const c of '{"name":"Pink","css":"a{}"}') { w.add(c); t += 20; }
  w.end();
  w.end();
  assert.equal(told.length, 3);
  assert.deepEqual(told.at(-1), { name: 'Pink', css: 'a{}' });
});

// Both loops, with the change arriving in small pieces and in one lump.
const mod = { name: 'Pink', matches: ['https://example.com/*'], css: 'a{color:red}\nb{font-weight:700;letter-spacing:0;text-align:left;color:pink}' };
const pieces = JSON.stringify(mod).match(/[^]{1,3}/g);
const sse = (list) => new Response(new ReadableStream({
  async start(c) {
    for (const x of list) { c.enqueue(new TextEncoder().encode(x)); await new Promise((r) => setTimeout(r, 40)); }
    c.close();
  },
}), { headers: { 'content-type': 'text/event-stream' } });
const claude = (parts) => {
  const ev = (type, d = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`;
  const start = ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  if (!parts) return [start, ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }), ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Pink now.' } }), ev('content_block_stop', { index: 0 }), ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }), ev('message_stop')];
  return [start, ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 't1', name: 'save_mod', input: {} } }), ...parts.map((p) => ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: p } })), ev('content_block_stop', { index: 0 }), ev('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 1 } }), ev('message_stop')];
};
const gpt = (parts) => {
  const ev = (delta, finish_reason = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
  if (!parts) return [ev({ content: 'Pink now.' }), ev({}, 'stop')];
  return [ev({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'save_mod', arguments: '' } }] }), ...parts.map((p) => ev({ tool_calls: [{ index: 0, function: { arguments: p } }] })), ev({}, 'tool_calls')];
};
for (const [provider, model, reply] of [['anthropic', 'claude-haiku-5-5', claude], ['openai', 'gpt-5', gpt]]) {
  for (const [how, parts] of [['bit by bit', pieces], ['in one lump', [JSON.stringify(mod)]]]) {
    test(`${provider}: a change that is written ${how}`, async () => {
      let round = 0;
      const events = [], ran = [], from = performance.now();
      await runChat({
        provider, Anthropic, apiKey: 'k', model, messages: [{ role: 'user', content: 'pink' }], fetch: async () => sse(reply(round++ ? null : parts)),
        execTool: async (name, input) => { ran.push(input); return { content: '{}' }; }, onEvent: (ev) => events.push(ev),
      });
      const most = Math.floor((performance.now() - from) / 250) + 2; // four times a second, the first and the last: a slow computer takes longer
      assert.deepEqual(ran, [mod]);
      const kinds = events.map((e) => e.type).filter((t) => t !== 'usage'), writing = events.filter((e) => e.type === 'writing');
      assert.equal(kinds[0], 'began');
      assert.deepEqual(written(writing.at(-1).input).cells, ['red', 'pink']);
      assert.ok(how === 'in one lump' ? writing.length === 1 : writing.length >= 2 && writing.length <= most, `${writing.length} times, at most ${most}`);
      if (how === 'bit by bit') assert.ok(writing.some((e) => written(e.input).cells.length === 1), 'one rule, before the other');
      assert.ok(kinds.lastIndexOf('writing') < kinds.indexOf('tool'));
      assert.equal(kinds.at(-1), 'text');
    });
  }
}

test('titles and counts are asked of Claude, and where they are refused it goes on without, for good', async () => {
  const ev = (type, d = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`;
  const [start, ...rest] = claude(null);
  const thinks = (...deltas) => [start, ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }), ...deltas.map((d) => ev('content_block_delta', { index: 0, delta: { type: 'thinking_delta', ...d } })), ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 's' } }), ev('content_block_stop', { index: 0 }), ...rest.map((x) => x.replace('"index":0', '"index":1'))];
  const ask = async (model, answer) => {
    const asked = [], events = [], messages = [{ role: 'user', content: 'x' }];
    const error = await runChat({ provider: 'anthropic', Anthropic, apiKey: 'k', model, messages, execTool: async () => ({ content: '' }), onEvent: (e) => events.push(e),
      fetch: async (url, init) => { const body = JSON.parse(init.body); asked.push({ display: body.thinking.display, betas: new Headers(init.headers).get('anthropic-beta') ?? '' }); return answer(body); } }).then(() => null, (e) => e);
    return { asked, events, messages, error };
  };
  const seen = await ask('claude-opus-5-5', () => sse(thinks({ thinking: '' }, { thinking: 'Choosing colors.\n', estimated_tokens: 150 }, { thinking: '', estimated_tokens: null }, { thinking: '', estimated_tokens: 50 }, { thinking: 'Reading #content.\n' })));
  assert.equal(seen.error, null);
  assert.equal(seen.asked[0].display, 'titles');
  assert.match(seen.asked[0].betas, /thinking-display-titles-2026-12-01.*thinking-token-count-2026-05-13.*server-side-fallback/);
  assert.deepEqual(seen.events.filter((e) => e.type === 'thinking'), [{ type: 'thinking', title: 'Choosing colors', tokens: 150 }, { type: 'thinking', tokens: 50 }]);
  assert.equal(seen.messages[1].content[0].thinking, 'Choosing colors.\nReading #content.\n', 'the block goes back as it came');

  const refuse = (body) => (body.thinking.display ? new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'thinking.display: titles is not supported' } }), { status: 400, headers: { 'content-type': 'application/json' } }) : sse(claude(null)));
  const first = await ask('claude-sonnet-5-5', refuse), second = await ask('claude-sonnet-5-5', refuse);
  assert.deepEqual([first.error, first.asked.map((a) => a.display), second.asked.map((a) => a.display)], [null, ['titles', undefined], [undefined]]);
  assert.doesNotMatch(first.asked[1].betas, /thinking-/);
  assert.ok(first.events.some((e) => e.type === 'text'));
  // Any other refusal is still an error.
  const other = await ask('claude-sonnet-5-6', () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long' } }), { status: 400, headers: { 'content-type': 'application/json' } }));
  assert.deepEqual([other.error?.status, other.asked.length], [400, 1]);
});
