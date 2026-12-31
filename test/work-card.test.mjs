// The working screen's card (extension/work-card.js) on a small fake page: which cats it loads and when, that they stand
// still while nobody sees the panel, and that one thought is gone before the next one can be read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startWork } from '../extension/work.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
class El {
  constructor(tag) {
    Object.assign(this, { tag, children: [], attributes: {}, style: {}, dataset: {}, parent: null, moves: [], hidden: false, text: '' });
    const names = () => new Set((this.className ?? '').split(' ').filter(Boolean)), put = (s) => { this.className = [...s].join(' '); };
    this.classList = {
      contains: (c) => names().has(c), add: (c) => put(names().add(c)), remove: (c) => { const s = names(); s.delete(c); put(s); },
      toggle: (c, on) => (on ? this.classList.add(c) : this.classList.remove(c)),
    };
  }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  set textContent(t) { this.text = String(t); }
  get firstChild() { return this.children[0]; }
  append(...els) { for (const e of els) { e.parent = this; this.children.push(e); } }
  replaceChildren(...els) { this.children = []; this.append(...els); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  setAttribute(k, v) { this.attributes[k] = v; if (k === 'src') loads.push(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  removeAttribute(k) { delete this.attributes[k]; }
  addEventListener() {}
  getAnimations() { return []; }
  decode() { return Promise.resolve(); }
  animate(frames, options) { const a = { frames, options, cancel() {} }; this.moves.push(a); return a; }
}
let loads = [], images = [], reduced = false;
const heard = [];
globalThis.matchMedia = () => ({ get matches() { return reduced; } });
globalThis.getComputedStyle = () => ({ opacity: '1' });
globalThis.document = { hidden: false, createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), addEventListener: (type, f) => type === 'visibilitychange' && heard.push(f) };
globalThis.Image = class { set src(v) { this.at = v; loads.push(v); images.push(this); } };
const see = (seen) => { document.hidden = !seen; for (const f of heard) f(); };
const { WorkCard } = await import('../extension/work-card.js');

const card = () => { see(true); loads = []; images = []; reduced = false; const root = new El('section'); return Object.assign(new WorkCard(root, { steps() {} }), { root }); };
const thinking = (more = {}) => ({ ...startWork(0, 'thinking'), ...more });
const shownCat = (c) => c.pictures.filter((i) => i.classList.contains('on')).map((i) => i.getAttribute('src'));
const held = (c) => [...c.pictures.map((i) => i.getAttribute('src')), c.ready?.at].filter(Boolean).sort();

test('only the cat on screen and the next one are loaded', async () => {
  const c = card();
  assert.deepEqual(loads, [], 'nothing while there is no card');
  c.show({ work: thinking(), now: 0 });
  assert.deepEqual(loads, ['cats/work-thinking.svg']);
  await wait(230);
  assert.deepEqual(held(c), ['cats/work-building.svg', 'cats/work-thinking.svg']);
  c.show({ work: thinking(), now: 9900 });
  assert.deepEqual(shownCat(c), ['cats/work-thinking.svg'], 'ten seconds each');
  c.show({ work: thinking(), now: 10000 });
  await wait(230);
  assert.deepEqual(shownCat(c), ['cats/work-building.svg']);
  assert.deepEqual(held(c), ['cats/work-building.svg', 'cats/work-ideas.svg'], 'the old one is let go');
  assert.equal(new Set(loads).size, 3);
  c.end(true, 12000);
  await wait(230);
  assert.deepEqual([shownCat(c).length, held(c).length, c.ready], [1, 1, null], 'nothing comes after Done');
  c.hide();
  assert.deepEqual(held(c), []);
});

test('while nobody sees the panel its cat stands still and no other is loaded', async () => {
  const c = card();
  c.show({ work: thinking(), now: 0 });
  await wait(230);
  see(false);
  assert.ok(c.root.classList.contains('unseen'));
  loads = [];
  for (let t = 10000; t <= 30000; t += 5000) c.show({ work: thinking(), now: t });
  await wait(230);
  assert.deepEqual(loads, []);
  see(true);
  await wait(230);
  assert.ok(!c.root.classList.contains('unseen'));
  assert.deepEqual([shownCat(c), loads], [['cats/work-coffee.svg'], ['cats/work-coffee.svg', 'cats/work-thinking.svg']], 'straight to the one of now');
  see(false);
  const late = card.call(null);
  document.hidden = true;
  late.show({ work: thinking(), now: 0 });
  assert.deepEqual(loads, [], 'a card that begins unseen loads nothing either');
  see(true);
  assert.deepEqual(shownCat(late), ['cats/work-thinking.svg']);
  c.hide(); late.hide();
});

test('a thought is gone before the next one comes', () => {
  const c = card();
  c.show({ work: thinking({ title: 'Choosing a pink' }), now: 0 });
  c.show({ work: thinking({ title: 'Drawing a heart' }), now: 3000 });
  const [old, next] = c.title.children, [out] = old.moves, [into] = next.moves;
  assert.deepEqual([old.textContent, out.frames.at(-1).opacity, out.options.duration], ['Choosing a pink', 0, 120]);
  assert.ok(into.options.delay >= out.options.duration, 'not before the old one is gone');
  assert.deepEqual([into.frames[0].opacity, into.options.fill], [0, 'backwards'], 'and unseen until then');
  // Another one straight after: the first still goes its way, once.
  c.show({ work: thinking({ title: 'Placing the hearts' }), now: 3050 });
  assert.deepEqual([old.moves.length, next.moves.length, c.title.children.at(-1).moves[0].options.delay], [1, 2, 120]);
  out.onfinish(); next.moves[1].onfinish();
  assert.deepEqual(c.title.children.map((p) => p.textContent), ['Placing the hearts']);
  c.hide();
});

test('reduced motion: one thought takes the other’s place at once', () => {
  const c = card();
  reduced = true;
  c.show({ work: thinking({ title: 'Choosing a pink' }), now: 0 });
  c.show({ work: thinking({ title: 'Drawing a heart' }), now: 3000 });
  assert.deepEqual(c.title.children.map((p) => [p.textContent, p.moves.length]), [['Drawing a heart', 0]]);
  c.hide();
});
