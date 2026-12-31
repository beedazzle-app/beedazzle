// The worked example every agent gets in AI_GUIDE, run as a change on a page small enough to write down here: just enough
// of a DOM for it. It has to do what the guide promises.   node --test test/change-ai-example.test.mjs
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { AI_EXAMPLE, AI_GUIDE, cleanAi } from '../extension/ai-jobs.mjs';
import { jsCode, undoCode } from '../extension/shared.js';

const settle = () => new Promise((r) => setTimeout(r, 5));
class El {
  constructor(tag, cls = '', text = '') { Object.assign(this, { tag, cls, own: text, kids: [], parent: null, attrs: {}, top: 0 }); }
  get isConnected() { return this === body || !!this.parent?.kids.includes(this) && this.parent.isConnected; }
  get textContent() { return this.own + this.kids.map((k) => k.textContent).join(''); }
  set textContent(t) { this.own = String(t); this.kids = []; changed(); }
  set innerHTML(_) { throw new Error('answers go in as text'); }
  get all() { return this.kids.flatMap((k) => [k, ...k.all]); }
  append(...els) { for (const e of els) { e.parent = this; this.kids.push(e); } changed(); }
  after(e) { e.parent = this.parent; this.parent.kids.splice(this.parent.kids.indexOf(this) + 1, 0, e); changed(); }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); this.parent = null; changed(); }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; }
}
let body; let observers; let watchers; let asked; let answer; let queued;
function changed() {
  if (queued || !observers.size) return;
  queued = true;
  queueMicrotask(() => { queued = false; for (const o of [...observers]) o.fn([]); });
}
const HEIGHT = 900;
const near = (w, el) => el.top < HEIGHT + parseInt(w.margin, 10);
const real = {};
beforeEach(() => {
  observers = new Set(); watchers = new Set(); asked = []; answer = (t) => `Short: ${t}`; queued = false; body = new El('body');
  const fakes = {
    document: { body, createElement: (t) => new El(t), querySelectorAll: (s) => { if (s.startsWith('style')) return []; assert.equal(s, '.review-text'); return body.all.filter((e) => e.cls === 'review-text'); } },
    MutationObserver: class { constructor(fn) { this.fn = fn; } observe(on, how) { assert.ok(on === body && how.childList && how.subtree); observers.add(this); } disconnect() { observers.delete(this); } },
    IntersectionObserver: class {
      constructor(fn, { rootMargin }) { Object.assign(this, { fn, margin: rootMargin, on: new Set() }); watchers.add(this); }
      observe(el) { this.on.add(el); queueMicrotask(() => { if (this.on.has(el) && near(this, el)) this.fn([{ target: el, isIntersecting: true }]); }); }
      unobserve(el) { this.on.delete(el); }
      disconnect() { this.on.clear(); watchers.delete(this); }
    },
    chrome: { runtime: { sendMessage: async (m) => { assert.equal(m.name, 'short'); asked.push(m.text); return { answer: await answer(m.text) }; } } },
  };
  for (const [k, v] of Object.entries(fakes)) { real[k] ??= Object.getOwnPropertyDescriptor(globalThis, k) ?? null; Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
});
afterEach(() => {
  delete globalThis.__beedazzle;
  for (const [k, d] of Object.entries(real)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
});

const mod = { id: 'mod-example', name: 'Short reviews', matches: ['https://shop.example.com/*'], ...AI_EXAMPLE };
const run = async () => { assert.deepEqual(await (0, eval)(jsCode(mod)), { ok: true }); await settle(); };
const undo = () => (0, eval)(undoCode(mod.id));
const review = (text, top = 0) => { const post = new El('article'); const words = new El('div', 'review-text', text); words.top = top; post.append(new El('b', '', 'Name'), words); return post; };
// What a person sees: every text that the example's CSS doesn't hide.
const shown = () => body.all.filter((e) => e.own && !('data-bd-old' in e.attrs)).map((e) => e.own);

test('the guide shows the example whole, and its instructions are good ones', () => {
  for (const part of [AI_EXAMPLE.js, AI_EXAMPLE.css, JSON.stringify(AI_EXAMPLE.ai)]) assert.ok(AI_GUIDE.includes(part));
  assert.deepEqual(cleanAi(AI_EXAMPLE.ai).ai, AI_EXAMPLE.ai.map(({ name, does, instructions, max_words }) => ({ name, does, instructions, max_words })));
  assert.match(AI_EXAMPLE.css, /\[data-bd-old\]\s*\{\s*display:\s*none !important\s*\}/);
});

test('the guide keeps jokes away from what hurts, and has the change say so itself', () => {
  assert.match(AI_GUIDE, /joke leaves death, illness, money trouble and a lost job alone, and its instructions say so/);
});

test('the guide keeps an added line short, and leaves a rewrite the room it needs', () => {
  assert.match(AI_GUIDE, /line you add[^\n]*under 12 words[^\n]*max_words/);
  const room = Number(AI_GUIDE.match(/rewrite may be as long as the text: max_words (\d+)/)[1]);
  assert.equal(cleanAi([{ ...AI_EXAMPLE.ai[0], max_words: room }]).ai[0].max_words, room);
});

test('the guide stays short, and names no model, vendor or price', () => {
  assert.ok(AI_GUIDE.length < 3000, `${AI_GUIDE.length} characters`);
  assert.doesNotMatch(AI_GUIDE, /claude|gpt|haiku|sonnet|luna|openai|anthropic|bedrock|gemini|\$\d|cents?\b/i);
});

test('each text is asked for once and at the same time, and its answer takes its place', async () => {
  body.append(review('one'), review('two'), review('three'));
  let let_go; const gate = new Promise((r) => { let_go = r; });
  answer = async (t) => { await gate; return `<b>${t}</b>`; };
  await run();
  assert.deepEqual(asked, ['one', 'two', 'three'], 'all asked before the first answer, with only their words');
  assert.deepEqual(shown(), ['Name', 'one', 'Name', 'two', 'Name', 'three'], 'nothing changes until an answer comes');
  let_go(); await settle();
  assert.deepEqual(shown(), ['Name', '<b>one</b>', 'Name', '<b>two</b>', 'Name', '<b>three</b>']);
  assert.equal(asked.length, 3);
});

test('null and an answer that never comes leave the page as it was', async () => {
  body.append(review('one'), review('two'));
  answer = (t) => (t === 'one' ? null : new Promise(() => {}));
  await run();
  assert.deepEqual(shown(), ['Name', 'one', 'Name', 'two']);
  assert.equal(body.all.length, 6);
});

test('it asks ahead of the reader, but not for what is far down', async () => {
  body.append(review('here'), review('a screen down', 1800), review('far down', 9000));
  await run();
  assert.deepEqual(asked, ['here', 'a screen down']);
});

test('posts that come later, are drawn again or get other words are handled too', async () => {
  body.append(review('one'));
  await run();
  body.append(review('late'));
  await settle();
  assert.deepEqual(shown(), ['Name', 'Short: one', 'Name', 'Short: late']);
  const post = body.kids[0]; post.kids = []; post.append(...review('one').kids); // the site draws the inside again
  await settle();
  assert.deepEqual(shown().slice(0, 2), ['Name', 'Short: one']);
  post.kids[1].textContent = 'another review'; // the site uses the same element for something else
  await settle();
  assert.deepEqual(shown(), ['Name', 'Short: another review', 'Name', 'Short: late']);
});

test('when the site draws only the words again, the old answer goes before the new one comes', async () => {
  body.append(review('one'), review('two'));
  await run();
  const post = body.kids[0]; const more = new El('div', 'review-text', 'one, and the rest of it');
  post.kids = post.kids.map((k) => (k.cls === 'review-text' ? more : k)); more.parent = post; changed(); // "see more"
  await settle();
  assert.deepEqual(shown(), ['Name', 'Short: one, and the rest of it', 'Name', 'Short: two']);
  undo(); await settle();
  assert.deepEqual(shown(), ['Name', 'one, and the rest of it', 'Name', 'two']);
});

test('it works on the same page once it is allowed, and turning it off brings the page back', async () => {
  body.append(review('one'), review('two'));
  const before = body.all;
  answer = () => null;
  await run();
  answer = (t) => `Short: ${t}`;
  await run();
  assert.deepEqual(shown(), ['Name', 'Short: one', 'Name', 'Short: two']);
  undo(); await settle();
  assert.deepEqual(body.all, before);
  assert.deepEqual(shown(), ['Name', 'one', 'Name', 'two']);
  assert.equal(observers.size + watchers.size, 0);
});

test('an answer that lands after it was turned off changes nothing', async () => {
  body.append(review('one'));
  let land; answer = () => new Promise((r) => { land = r; });
  await run();
  undo(); land('too late'); await settle();
  assert.deepEqual(shown(), ['Name', 'one']);
});
