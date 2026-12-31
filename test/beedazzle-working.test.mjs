// What people see and can say while the app's agent works: the working state (extension/work.js) from the agent's own
// stream, and messages sent into a run, for BeeDazzle AI in the loop itself and for the whole companion.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rpc, TOOLS } from '../desktop/core.mjs';
import { addedRequest, cloudRequest, Inbox, runCloudAgent } from '../desktop/cloud-agent.mjs';
import { RunProgress } from '../desktop/progress.mjs';
import { PHASES, phaseOf } from '../extension/work.js';
import { startFakeBeeDazzle, FAKE_TOKEN } from './fake-beedazzle.mjs';

const until = async (done, ms = 4000) => { const end = Date.now() + ms; while (!done()) { assert(Date.now() < end, 'It never came: ' + done); await new Promise(r => setTimeout(r, 5)); } };
const COMES_FIRST = 'The user sent this while you were working. Where it differs from what they asked before, this counts:';
const asBlock = text => ({ type: 'text', text: `${COMES_FIRST}\n<request>\n${text}\n</request>` });

async function setup(t, call = async () => ({ content: 'ok' })) {
  const fake = await startFakeBeeDazzle(); t.after(() => fake.close());
  const calls = [], events = [], answers = [], notes = [], inbox = new Inbox();
  const run = (extra = {}) => runCloudAgent({ api: fake.url, token: () => FAKE_TOKEN, system: 'Rules.', content: cloudRequest({ target: { kind: 'native', key: 'notion:demo' }, text: 'Pink' }), inbox,
    rpc: message => rpc(message, async (name, args) => { calls.push(name); return call(name, args); }, { tools: TOOLS, instructions: 'Job rules.' }), wait: async () => {},
    onEvent: e => events.push(e), onAnswer: a => answers.push(a), onNote: (k, v) => notes.push([k, v]), ...extra });
  const say = text => inbox.add({ text, content: addedRequest({ text }) });
  return { fake, run, say, inbox, calls, events, answers, notes, sent: n => fake.requests.at(n).body.messages };
}

test('a message before the answer has begun stops that call only, and the next one has both wishes', async t => {
  const { fake, run, say, events, sent, answers } = await setup(t);
  fake.queue.push({ thinking: 'Planning a pink look.\n', hang: true }, { text: 'Blue it is.' });
  const going = run(); await until(() => events.some(e => e.type === 'thinking'));
  say('Blue instead'); say('And rounder'); // several quickly: one call with all of them
  assert.equal(await going, 'Blue it is.');
  assert.equal(fake.requests.length, 2); await until(() => fake.closed === 1);
  assert.equal(sent(1).length, 1); assert.deepEqual(sent(1)[0].content.slice(0, -2), sent(0)[0].content);
  assert.deepEqual(sent(1)[0].content.slice(-2), [asBlock('Blue instead'), asBlock('And rounder')]);
  assert(events.some(e => e.type === 'again')); assert.deepEqual(answers, []);
});

test('a half-written step is dropped with its call, and never runs', async t => {
  const { fake, run, say, events, calls, sent } = await setup(t);
  let go; fake.queue.push({ text: 'Reading it.', hold: new Promise(r => { go = r; }), tools: [{ name: 'save_mod', input: { name: 'Pink', css: 'a{color:pink}' } }] }, { text: 'Blue.' });
  const going = run(); await until(() => events.some(e => e.type === 'text'));
  say('Blue instead'); await new Promise(r => setTimeout(r, 60)); assert.equal(fake.requests.length, 1); // its words are finished first
  go(); assert.equal(await going, 'Blue.'); assert.deepEqual(calls, []); assert.equal(sent(1).length, 1);
});

test('a step that runs is finished; the message goes behind its result, and what had not started waits', async t => {
  let release; const { fake, run, say, calls, sent } = await setup(t, () => new Promise(r => { release = () => r({ content: 'A page' }); }));
  fake.queue.push({ tools: [{ name: 'get_page' }, { name: 'save_mod', input: { name: 'Pink', css: 'a{}' } }] }, { text: 'Blue.' });
  const going = run(); await until(() => release); say('Blue instead'); release();
  assert.equal(await going, 'Blue.'); assert.deepEqual(calls, ['get_page']);
  const turn = sent(1).at(-1); assert.equal(turn.role, 'user'); assert.deepEqual(turn.content.map(c => c.type), ['tool_result', 'tool_result', 'text']);
  assert.equal(turn.content[0].content[0].text, 'A page'); assert.match(turn.content[1].content[0].text, /^Not done: the user sent a message/); assert.deepEqual(turn.content[2], asBlock('Blue instead'));
});

test('an answer that has begun is finished and shown, and the message is the next turn of the same run', async t => {
  const { fake, run, say, events, answers, sent } = await setup(t);
  let go; fake.queue.push({ text: 'It is pink.', hold: new Promise(r => { go = r; }) }, { text: 'Now blue.' });
  const going = run(); await until(() => events.some(e => e.type === 'text')); say('Blue instead'); go();
  assert.equal(await going, 'Now blue.'); assert.deepEqual(answers, ['It is pink.']); assert.equal(fake.closed, 0);
  assert.deepEqual(sent(1).map(m => m.role), ['user', 'assistant', 'user']); assert.deepEqual(sent(1).at(-1).content, [asBlock('Blue instead')]);
  assert(events.some(e => e.type === 'answered'));
});

test('a message as the run ends is in it, or told that it is not', async t => {
  const { fake, run, say, inbox } = await setup(t);
  // At every moment around the end, a message is either answered in the run or refused by it.
  for (const delay of [0, 0, 1, 1, 2, 3, 4, 6, 8, 12]) {
    const box = new Inbox(), before = fake.requests.length; fake.queue.push({ text: 'Pink.' });
    const going = run({ inbox: box }); await until(() => fake.requests.length > before); await new Promise(r => setTimeout(r, delay));
    const taken = box.add({ text: 'Blue', content: addedRequest({ text: 'Blue' }) }); await going;
    assert.equal(JSON.stringify(fake.requests.at(-1).body.messages).includes('Blue'), taken, `after ${delay} ms`); assert.equal(box.waiting, false); fake.queue.length = 0;
  }
  fake.queue.push({ text: 'Pink.' }); await run(); assert.equal(say('Late'), false); assert.equal(inbox.waiting, false);
});

test('steps count again from a message, one while it waits for a busy server is heard at once, and Stop still stops', async t => {
  let n = 0; const { fake, run, say, calls, inbox } = await setup(t, async () => { if (++n === 3) say('More'); return { content: 'ok' }; });
  for (let i = 0; i < 5; i++) fake.queue.push({ tools: [{ name: 'get_page' }] });
  assert.equal(await run({ maxSteps: 3 }), 'Done.'); assert.equal(calls.length, 5);
  const other = await setup(t); other.fake.queue.push({ status: 429, type: 'upstream_busy' }, { text: 'Blue.' });
  let waiting = false; const going = other.run({ wait: () => { waiting = true; return new Promise(() => {}); } }); await until(() => waiting); other.say('Blue'); assert.equal(await going, 'Blue.');
  const third = await setup(t), stop = new AbortController(); third.fake.queue.push({ hang: true }); const stopped = third.run({ signal: stop.signal }); stopped.catch(() => {});
  await until(() => third.fake.requests.length === 1); third.say('Blue'); stop.abort(); await assert.rejects(stopped, /Request cancelled/); assert.equal(third.fake.requests.length, 1); assert.equal(inbox.waiting, false);
});

test('where titles are refused it asks without them, says nothing about it, and stays that way', async t => {
  const { fake, run, notes, events } = await setup(t);
  fake.queue.push({ status: 400, type: 'invalid_request_error', message: 'Unexpected value(s) `thinking-display-titles-2026-12-01` for the `anthropic-beta` header' }, { thinking: 'I look first.', text: 'Pink.' }, { text: 'Again.' });
  assert.equal(await run(), 'Pink.'); assert.equal(await run({ inbox: new Inbox() }), 'Again.');
  assert.deepEqual(fake.requests.map(r => r.body.thinking.display), ['titles', 'summarized', 'summarized']); assert.deepEqual(fake.requests.map(r => !!r.headers['anthropic-beta']), [true, false, false]);
  assert.deepEqual(notes[0], ['think', 'I look first.']); assert(!events.some(e => e.type === 'thinking'));
  const { messages, model, system, tools, max_tokens, output_config } = fake.requests[0].body, second = fake.requests[1].body;
  assert.deepEqual({ messages, model, system, tools, max_tokens, output_config }, { messages: second.messages, model: second.model, system: second.system, tools: second.tools, max_tokens: second.max_tokens, output_config: second.output_config });
});

test('the working state follows the stream: titles, counts, the change as it is written, and never the sign-in', async t => {
  const { fake, run } = await setup(t), seen = [];
  const progress = new RunProgress({ target: {}, app: 'Discord', working: () => seen.push(progress.work) });
  assert.equal(progress.work.phase, 'thinking');
  const input = { name: 'Pink Discord', css: '/* } */ a{color:#ffc0cb}\nb{margin:0}\nc{color:red}' };
  fake.queue.push({ thinking: `Outlining the pink look.\n`, tokens: 250, tools: [{ name: 'save_mod', input }] }, { thinking: `Key ${FAKE_TOKEN}\n`, text: `It is pink. ${FAKE_TOKEN}` });
  const reply = await run({ onEvent: e => progress.event(e), rpc: message => rpc(message, (name, args) => progress.tool(name, async () => ({ content: 'Saved.' }), args), { tools: TOOLS, instructions: '' }) });
  assert.equal(reply, 'It is pink. [redacted]'); assert(!JSON.stringify(seen).includes(FAKE_TOKEN));
  assert(seen.some(w => w.phase === 'thinking' && w.title === 'Outlining the pink look' && w.thought === 250));
  const made = seen.findLast(w => w.phase === 'making'); assert.deepEqual([made.name, made.cells], ['Pink Discord', ['#ffc0cb', '#ffd739', 'red']]);
  assert.deepEqual([progress.work.phase, progress.work.saves, progress.work.answer], ['writing', 1, 'It is pink. [redacted]']);
});

test('every tool of the app has the phase it is like, and a runtime change is code', async () => {
  const phase = async (name, input) => { const p = new RunProgress({ target: {} }); let at; await p.tool(name, async () => { at = p.work; return {}; }, input); return [at.phase, at.part]; };
  const groups = { reading: ['get_page', 'list_mods', 'console_log', 'network_log', 'inspect_app', 'get_mapping', 'read_mapping', 'get_panel'], searching: ['query_page', 'find', 'discover_app', 'runtime_status', 'list_attachments', 'read_attachment', 'list_apps', 'list_windows', 'list_runtime_classes', 'inspect_runtime_class', 'verify_mapping'],
    making: ['save_mod', 'save_image_background', 'save_surface', 'save_panel', 'save_runtime_mod'], looking: ['screenshot', 'screenshot_app', 'inspect_panel', 'inspect_surface'], trying: ['run_js', 'act', 'run_runtime_code', 'perform_action', 'set_value', 'delete_mod', 'something_new'] };
  for (const [want, names] of Object.entries(groups)) for (const name of names) assert.equal((await phase(name, {}))[0], want, name);
  assert.deepEqual(await phase('save_runtime_mod', { name: 'X', code: 'x()' }), ['making', 'js']);
  for (const p of Object.keys(PHASES)) assert(PHASES[p].cat); assert(phaseOf('get_page'));
});

// ---- the whole companion ----
async function companion(t, agent = '') {
  const fake = await startFakeBeeDazzle(); t.after(() => fake.close());
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bd-work-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const probe = net.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); const port = probe.address().port; await new Promise(r => probe.close(r));
  const bin = path.join(dir, 'bin'), home = path.join(dir, 'home'), data = path.join(dir, 'data'); for (const d of [bin, home, data]) await fs.mkdir(d);
  await fs.writeFile(path.join(data, 'account.json'), JSON.stringify({ token: FAKE_TOKEN }), { mode: 0o600 });
  if (agent) await fs.writeFile(path.join(bin, 'claude'), agent.replace('#!node', `#!${process.execPath}`), { mode: 0o755 });
  let output = '', hold = null; const messages = [];
  const child = spawn(process.execPath, [fileURLToPath(new URL('../desktop/companion.mjs', import.meta.url))], { env: { PATH: bin, HOME: home, BEEDAZZLE_DATA_DIR: data, BEEDAZZLE_PORT: String(port), BEEDAZZLE_API: fake.url, BEEDAZZLE_ANALYTICS: '0', LOG: path.join(dir, 'log') }, stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => child.kill()); child.stderr.on('data', d => { output += d; });
  const send = m => child.stdin.write(JSON.stringify(m) + '\n');
  readline.createInterface({ input: child.stdout }).on('line', line => {
    const m = JSON.parse(line); messages.push(m);
    if (m.type === 'host') send({ type: 'host-result', id: m.id, result: m.name === 'inventory' ? { apps: [] } : { ok: true } });
    if (m.type === 'native') { const answer = () => send({ type: 'native-result', id: m.id, result: { content: 'A calm document' } }); if (hold) hold(answer); else answer(); }
  });
  const of = type => messages.filter(m => m.type === type);
  await until(() => messages.some(m => m.type === 'status' && m.agents?.find(a => a.name === (agent ? 'claude' : 'beedazzle'))?.ready), 15000);
  return { fake, messages, of, send, dir, output: () => output, holdNext: fn => { hold = fn; },
    ask: (text, extra = {}) => send({ type: 'ask', target: 'notion:demo', text, agent: agent ? 'claude' : 'beedazzle', from: 'window', chat: 'one', history: [], ...extra }) };
}

test('the companion takes a message into BeeDazzle AI’s running work, and one that comes too late starts its own', { timeout: 60000 }, async t => {
  const c = await companion(t);
  let go; c.fake.queue.push({ text: 'It is pink.', hold: new Promise(r => { go = r; }) }, { text: 'Now blue.' });
  c.ask('Pink'); await until(() => c.of('work').some(m => m.work.answer)); c.ask('Blue instead', { into: true, message: 'm2' });
  await until(() => c.of('work').some(m => m.work.said === 1)); go();
  await until(() => c.of('reply').length); const [answer] = c.of('answer');
  assert.deepEqual([answer.text, answer.chat, answer.before, answer.target], ['It is pink.', 'one', ['m2'], 'notion:demo']); assert.deepEqual(c.of('reply').map(r => [r.text, r.error]), [['Now blue.', false]]);
  assert.equal(c.fake.requests.length, 2); assert.equal(c.of('error').length, 0);
  // Nothing runs any more: a request like any other, which the shell hears of first.
  c.fake.queue.push({ text: 'Rounder.' }); c.ask('Rounder', { into: true, message: 'm3' }); await until(() => c.of('reply').length === 2);
  assert.deepEqual(c.of('fresh'), [{ type: 'fresh', target: 'notion:demo', chat: 'one' }]); assert.equal(c.of('reply')[1].text, 'Rounder.');
  // Two chats at once: a message goes into its own chat's work only.
  c.fake.queue.push({ hang: true }, { text: 'Other done.' }); c.ask('Hang'); await until(() => c.fake.requests.length === 4); c.ask('Other', { chat: 'two', into: true, message: 'o1' });
  await until(() => c.of('reply').length === 3); assert.equal(c.of('reply')[2].text, 'Other done.'); assert(!JSON.stringify(c.fake.requests[4].body.messages).includes('Hang')); assert.equal(c.of('status').at(-1).busy, true);
  // Stop: nothing that was sent goes on.
  c.ask('Blue', { into: true, message: 'm4' }); c.send({ type: 'cancel', target: 'notion:demo' }); await until(() => c.of('reply').some(r => r.error)); await new Promise(r => setTimeout(r, 500));
  assert.equal(c.of('reply').at(-1).text, 'Request cancelled.'); assert.equal(c.of('status').at(-1).busy, false); assert(!c.output().includes(FAKE_TOKEN));
});

// Claude Code in place of the real one: writes down what it was asked, and works until it is stopped the first time.
const CLAUDE = `#!node
const fs = require('fs'), args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.1.300 (Claude Code)'); process.exit(); }
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' })); process.exit(); }
let text = ''; process.stdin.on('data', d => { text += d; }).on('end', () => {
  const asked = text + args.join(' '); fs.appendFileSync(process.env.LOG, JSON.stringify(asked) + '\\n');
  if (asked.includes('User request: Pink')) return setInterval(() => {}, 1000);
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Blue now.', usage: { input_tokens: 5, output_tokens: 5 } }));
});
`;
test('Claude Code is stopped and asked again, with what it was busy with, and no word of a stop', { timeout: 60000 }, async t => {
  const c = await companion(t, CLAUDE), log = async () => (await fs.readFile(path.join(c.dir, 'log'), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  c.ask('Pink'); for (let i = 0; i < 400 && !(await log()).length; i++) await new Promise(r => setTimeout(r, 25));
  assert.equal((await log()).length, 1, c.output() + JSON.stringify(c.messages.slice(-3)));
  const started = c.of('status').at(-1).runs[0].started; c.ask('Blue instead', { into: true, message: 'm2' });
  await until(() => c.of('reply').length, 15000);
  assert.deepEqual(c.of('reply').map(r => [r.text, r.error]), [['Blue now.', false]]); assert(c.of('work').some(m => m.work.said === 1));
  const second = (await log())[1]; assert(second.includes('User request: Blue instead')); assert(second.includes('You were working on this when the user sent the next message') && second.includes('Pink'));
  assert.equal(c.of('status').findLast(s => s.runs?.length).runs[0].started, started); // its clock goes on
});
