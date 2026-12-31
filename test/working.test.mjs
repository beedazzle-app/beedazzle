// The working screen, from the real background worker (extension/background.js, working.js) while a fake server
// writes its answers event by event: what a panel finds in session storage at each moment.
import assert from 'node:assert/strict';
import { harness, until, wait } from './working-harness.mjs';

const MOD = { name: 'Pink news', matches: ['https://news.example.com/*'], css: 'body{background:pink}\nh1{color:hotpink}' };
let failures = 0;
const check = async (name, fn) => {
  try { await fn(); console.log(`✔ ${name}`); } catch (e) { failures++; console.log(`✘ ${name}\n  ${e?.stack || e}`); }
};

const h = await harness({ provider: 'beedazzle' });

await check('each moment of a request is there to see, and gone when it ends', async () => {
  await h.say('make it pink');
  const a = await h.next(1);
  assert.equal(h.work().phase, 'reading');
  a.think();
  await until(() => h.work().phase === 'thinking', 'thinking');
  a.think('Choosing a soft pink.', 250);
  await until(() => h.work().title === 'Choosing a soft pink' && h.work().thought === 250, 'the title and the count');
  a.step('save_mod');
  a.json('{"name":"Pink news","matches":["https://news.example.com/*"],"css":"body{background:pink}');
  await until(() => h.work().phase === 'making' && h.work().count === 1, 'one rule');
  assert.deepEqual([h.work().name, h.work().cells], ['Pink news', ['pink']]);
  a.json('\\nh1{color:hotpink}"}');
  let go;
  h.page.gate = new Promise((r) => { go = r; });
  a.end();
  await until(() => h.log().some((e) => e.type === 'tool' && e.state === 'working'), 'it is being saved');
  assert.equal(h.log().at(-1).tool, 'save_mod');
  await until(() => h.work().steps === 1 && h.work().count === 2, 'both rules');
  h.page.gate = null;
  go();
  const b = await h.next(2);
  await until(() => h.work().saves === 1 && h.work().phase === 'thinking', 'saved');
  b.text('It is ');
  await until(() => h.work().answer === 'It is ' && h.work().phase === 'writing', 'the answer so far');
  b.text('pink.');
  h.writes.length = 0;
  b.end();
  await h.done();
  assert.ok(h.writes.some((w) => JSON.stringify(w).includes('"ok":true')), 'it says that it is done, before it goes');
  assert.deepEqual(h.said(), ['user: make it pink', 'reply: It is pink.']);
  assert.equal(Object.values(h.store.local.mods)[0].css, MOD.css);
});

await check('written at most four times a second', async () => {
  h.writes.length = 0;
  h.asked.length = 0;
  await h.say('and longer');
  const a = await h.next(1);
  for (let i = 0; i < 60; i++) { a.text(`word ${i} `); await wait(15); }
  a.end();
  await h.done();
  const at = h.writes.map((w) => w.at), span = at.at(-1) - at[0];
  assert.ok(at.length <= span / 250 + 3, `${at.length} writes in ${span} ms`);
  assert.ok(at.length >= 3);
  assert.match(h.said().at(-1), /^reply: word 0 .*word 59$/);
});

await check('two chats at once, each with its own', async () => {
  h.asked.length = 0;
  await h.say('one');
  const a = await h.next(1);
  await h.say('two', 2);
  const b = await h.next(2);
  a.text('First');
  b.step('query_page');
  b.json('{"selector":"h1"}');
  await until(() => h.work().phase === 'writing' && h.work('shop.example.com')?.phase === 'searching', 'both');
  assert.equal(h.work().answer, 'First');
  a.end();
  await h.done();
  assert.equal(h.work('shop.example.com').phase, 'searching');
  b.end();
  (await h.next(3)).say('Second');
  await h.done('shop.example.com');
  assert.deepEqual([h.said().at(-1), h.said('shop.example.com').at(-1)], ['reply: First', 'reply: Second']);
  const done = h.events().filter((e) => e.event === 'request_finished').slice(-2);
  assert.deepEqual(done.map((e) => [e.ok, e.steps]), [[true, 0], [true, 1]]);
});

await check('an error leaves nothing behind', async () => {
  h.asked.length = 0;
  await h.say('three');
  (await h.next(1)).fail(400, { type: 'invalid_request_error', message: 'no' });
  await h.done();
  assert.equal(h.log().at(-1).type, 'reply');
});

// ---------- messages sent into the work ----------
const LINE = 'The user sent this while you were working.';
// The last turn as the model gets it, in both formats: its words, and whether a step's result comes first.
const lastTurn = (a) => {
  const { messages } = a.body, last = messages.at(-1);
  const words = typeof last.content === 'string' ? last.content : last.content.map((b) => b.text ?? '').join('\n');
  return { role: last.role, words, afterResult: Array.isArray(last.content) ? last.content[0].type === 'tool_result' : messages.at(-2)?.role === 'tool', turns: messages.length };
};
for (const [format, model] of [['Claude', 'claude-auto'], ['Chat Completions', 'gpt-6.2-sol']]) {
  const fresh = async () => {
    h.asked.length = 0;
    await chrome.storage.local.set({ mods: {}, chats: [], beedazzleModel: model, models: { beedazzle: model } });
  };

  await check(`${format}: a message before anything is answered stops that call alone, and is asked with it`, async () => {
    await fresh();
    await h.say('make it pink');
    const a = await h.next(1);
    a.step('save_mod');
    a.json('{"name":"Pink","matches":["https://news.example.com/*"],"css":"body{background:pink}h1{');
    await until(() => h.work().count === 1, 'half of it is written');
    await h.say('blue instead');
    const b = await h.next(2);
    await until(() => a.closed, 'the first call is stopped');
    const turn = lastTurn(b);
    assert.equal(turn.role, 'user');
    assert.ok(turn.words.indexOf('make it pink') < turn.words.indexOf(LINE) && turn.words.trimEnd().endsWith('<request>\nblue instead\n</request>'), turn.words);
    assert.deepEqual([h.work().said, h.work().count, h.work().phase], [1, 0, 'thinking']);
    assert.deepEqual(h.store.local.mods, {});
    b.say('Blue it is.');
    await h.done();
    assert.deepEqual(h.said(), ['user: make it pink', 'user: blue instead', 'reply: Blue it is.']);
    const done = h.events().filter((e) => e.event === 'request_finished').at(-1);
    assert.deepEqual([done.ok, done.added, done.steps], [true, 1, 0]);
    assert.ok(!JSON.stringify(h.events()).includes('blue instead'), 'never the words');
  });

  await check(`${format}: a step that runs is finished, and the message goes behind its result`, async () => {
    await fresh();
    await h.say('make it pink');
    let go;
    h.page.gate = new Promise((r) => { go = r; });
    (await h.next(1)).call('save_mod', MOD);
    await until(() => h.log().at(-1)?.state === 'working', 'it is being saved');
    await h.say('and rounder');
    await wait(50);
    assert.equal(h.asked.length, 1);
    h.page.gate = null;
    go();
    const b = await h.next(2), turn = lastTurn(b);
    assert.ok(turn.afterResult && turn.words.includes(LINE) && turn.words.includes('and rounder'), JSON.stringify(turn));
    assert.equal(Object.keys(h.store.local.mods).length, 1);
    b.say('Pink and round.');
    await h.done();
    assert.equal(h.said().at(-1), 'reply: Pink and round.');
  });

  await check(`${format}: an answer that has begun is finished and shown, then the message is the next turn`, async () => {
    await fresh();
    await h.say('make it pink');
    const a = await h.next(1);
    a.text('It is ');
    await until(() => h.work().answer, 'the answer begins');
    await h.say('and bigger');
    await wait(50);
    assert.ok(!a.closed);
    a.text('pink.');
    a.end();
    const b = await h.next(2), turn = lastTurn(b);
    assert.deepEqual([b.body.messages.at(-2).role, turn.role, turn.afterResult], ['assistant', 'user', false]);
    assert.ok(turn.words.includes('and bigger') && !turn.words.includes('make it pink'));
    await until(() => h.said().length === 3, 'the first answer is in the chat');
    assert.deepEqual(h.said(), ['user: make it pink', 'reply: It is pink.', 'user: and bigger']);
    assert.equal(h.work().phase, 'thinking');
    b.say('Bigger too.');
    await h.done();
    assert.deepEqual(h.said().slice(2), ['user: and bigger', 'reply: Bigger too.']);
  });

  await check(`${format}: words before a step weren't the answer, so the message needn't wait for the step`, async () => {
    await fresh();
    await h.say('make it pink');
    const a = await h.next(1);
    a.text('Let me see.');
    await until(() => h.work().answer, 'the words are there');
    await h.say('no, blue');
    await wait(30);
    assert.ok(!a.closed);
    a.step('query_page');
    a.json('{"sel');
    const b = await h.next(2);
    await until(() => a.closed, 'stopped');
    b.say('Blue.');
    await h.done();
    assert.deepEqual(h.said(), ['user: make it pink', 'user: no, blue', 'reply: Blue.']);
  });

  await check(`${format}: a message at the very end is never lost`, async () => {
    // At each of these moments, from the answer's last piece to well after the request is over.
    for (const ms of [0, 1, 2, 3, 5, 8, 12, 20]) {
      await fresh();
      await h.say('make it pink');
      const a = await h.next(1);
      a.text('Pink.');
      await until(() => h.work()?.answer, 'the answer');
      a.end();
      await wait(ms);
      await h.say('one more');
      const b = await h.next(2);
      assert.equal(JSON.stringify(b.body.messages).split('one more').length, 2, `once, ${ms} ms after`);
      b.say('Also done.');
      await h.done();
      await until(() => h.said().length === 4, `both answers, ${ms} ms after`);
      assert.deepEqual(h.said(), ['user: make it pink', 'reply: Pink.', 'user: one more', 'reply: Also done.'], `${ms} ms after`);
    }
  });

  await check(`${format}: several quick messages make one new call`, async () => {
    await fresh();
    await h.say('make it pink');
    const a = await h.next(1);
    a.think('Choosing a pink.');
    for (const text of ['blue', 'no, green', 'and bigger']) { h.say(text); await wait(20); }
    const b = await h.next(2);
    await wait(300);
    assert.equal(h.asked.length, 2);
    const { words } = lastTurn(b);
    assert.ok(words.indexOf('\nblue\n') < words.indexOf('\nno, green\n') && words.indexOf('\nno, green\n') < words.indexOf('\nand bigger\n') && words.includes('\nblue\n'), words);
    b.say('Green.');
    await h.done();
    assert.equal(h.said().length, 5);
    // What was said in the middle is remembered as part of that request.
    await h.say('thanks');
    const c = await h.next(3);
    assert.match(JSON.stringify(c.body.messages), /make it pink.{2,8}n.{2,8}nblue.*and bigger.*Green\./);
    c.say('Sure.');
    await h.done();
  });

  await check(`${format}: when it goes wrong with a message waiting, all of it is asked again`, async () => {
    await fresh();
    await h.say('make it pink');
    const a = await h.next(1);
    a.text('It ');
    await until(() => h.work().answer, 'the answer begins');
    await h.say('and bigger');
    a.fail();
    const b = await h.next(2), turn = lastTurn(b);
    assert.ok(turn.words.includes('make it pink') && turn.words.includes('and bigger'));
    b.say('Both.');
    await h.done();
    assert.deepEqual(h.said(), ['user: make it pink', 'user: and bigger', 'reply: Both.']);
  });

  await check(`${format}: Stop ends it, with what is waiting and what is written`, async () => {
    await fresh();
    await h.say('make it pink');
    const a = await h.next(1);
    a.text('It is pi');
    await until(() => h.work().answer, 'the answer begins');
    await h.say('and bigger');
    h.send({ type: 'beedazzle-stop', chat: h.chatOn('news.example.com') });
    await h.done();
    await until(() => h.said().at(-1) === 'notice: Stopped.', 'it says so');
    assert.deepEqual(h.said(), ['user: make it pink', 'reply: It is pi', 'user: and bigger', 'notice: Stopped.']);
    assert.ok(a.closed);
    await wait(350);
    assert.equal(h.asked.length, 1);
    assert.deepEqual(h.events().filter((e) => e.event === 'request_finished').map((e) => [e.ok, e.stopped]).at(-1), [false, true]);
    // What is asked right after a Stop gets a request of its own.
    await h.say('make it green');
    const b = await h.next(2);
    h.send({ type: 'beedazzle-stop', chat: h.chatOn('news.example.com') });
    await h.say('make it red');
    const c = await h.next(3);
    await until(() => b.closed, 'stopped');
    c.say('Red.');
    await h.done();
    assert.equal(h.said().at(-1), 'reply: Red.');
  });
}

await check('fifteen steps count again from a message', async () => {
  h.asked.length = 0;
  await chrome.storage.local.set({ chats: [] });
  await h.say('make it pink');
  for (let i = 1; i <= 14; i++) (await h.next(i)).call('query_page', { selector: `h${i}` });
  const last = await h.next(15);
  await h.say('and bigger');
  const next = await h.next(16);
  await until(() => last.closed, 'stopped');
  next.call('query_page', { selector: 'p' });
  for (let i = 17; i <= 30; i++) (await h.next(i)).call('query_page', { selector: `h${i}` });
  await h.done();
  await wait(50);
  assert.equal(h.asked.length, 30);
});

await check('two chats at once: a message goes to its own', async () => {
  h.asked.length = 0;
  await chrome.storage.local.set({ chats: [] });
  await h.say('one');
  const a = await h.next(1);
  await h.say('two', 2);
  const b = await h.next(2);
  await h.say('more for two', 2);
  const c = await h.next(3);
  await until(() => b.closed, 'the second is asked again');
  assert.ok(!a.closed && lastTurn(c).words.includes('more for two'));
  assert.deepEqual([h.work().said, h.work('shop.example.com').said], [0, 1]);
  a.say('One.');
  c.say('Two.');
  await h.done();
  await h.done('shop.example.com');
  assert.deepEqual([h.said().at(-1), h.said('shop.example.com').at(-1)], ['reply: One.', 'reply: Two.']);
});

await check('the app’s agents: the phase is the step that runs', async () => {
  h.app.on = true;
  await chrome.storage.local.set({ brain: 'companion', companionToken: 'x' });
  await until(() => h.store.session.bridgeStatus.mode === 'companion' && h.store.session.bridgeStatus.connected, 'connected');
  await h.say('from the app');
  const chat = h.chatOn('news.example.com');
  assert.equal(h.work().phase, 'thinking');
  h.app.runs = [{ chat, started: Date.now() }];
  h.writes.length = 0;
  h.app.commands.push({ kind: 'call', id: 'c1', name: 'query_page', input: { selector: 'h1' }, target: { kind: 'browser', tabId: 1, origin: 'https://news.example.com', memory: `chat:${chat}` } });
  await until(() => h.app.results.length, 'the step ran');
  await until(() => h.work().phase === 'thinking', 'and is over');
  assert.ok(h.writes.some((w) => w.work.phase === 'searching' && w.work.steps === 1), 'its phase was there');
  assert.equal(h.log().at(-1).tool, 'query_page');
  h.app.runs = [];
  h.app.commands.push({ kind: 'reply', text: 'Done.', chat });
  await h.done();
  await until(() => h.said().at(-1) === 'reply: Done.', 'answered');
});

await check('the app’s agents: a message stops the request and takes its place, and the card stays', async () => {
  const chat = h.chatOn('news.example.com');
  await chrome.storage.local.set({ chats: [] });
  h.app.chats.length = h.app.cancelled.length = 0;
  await h.say('make it pink');
  h.app.runs = [{ chat, started: Date.now() }];
  await until(() => h.store.session.bridgeStatus.runs?.some((r) => r.chat === chat), 'it runs');
  h.writes.length = 0;
  const sent = h.say('blue instead', 1, { interrupt: true });
  await until(() => h.app.cancelled.length, 'the first one is stopped');
  assert.equal(h.work().said, 1);
  assert.equal(h.said().at(-1), 'user: blue instead');
  h.app.runs = [];
  h.app.commands.push({ kind: 'reply', text: 'Request cancelled.', error: true, chat });
  assert.equal((await sent).ok, true);
  assert.deepEqual(h.said(), ['user: make it pink', 'user: blue instead'], 'no “Stopped.” line');
  assert.equal(h.app.chats.at(-1).text, 'This came while you were busy with “make it pink”: carry on with that, and where this differs, this counts.\n\nblue instead');
  assert.ok(h.work(), 'the card is still there');
  h.app.commands.push({ kind: 'reply', text: 'Blue.', chat });
  await h.done();
  assert.equal(h.said().at(-1), 'reply: Blue.');
});

h.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
