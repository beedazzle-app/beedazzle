// The card people watch while the AI works: a bee cat that does what the AI does, words that say it, and the change
// filling a honeycomb in its own colors. What it shows comes from work.js; this only draws it.
import { CELLS, PHASES, emptyCells, nextCat, showing, wordsOf } from './work.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
const move = (el, frames, options) => (still.matches ? null : el.animate(frames, options));
const make = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
};
const LEAVE = 120; // a thought's way out, in ms
export const clock = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);
export const catSrc = (cat, n) => `cats/${cat}.svg${n ? `?n=${n}` : ''}`;

// ---------- the honeycomb: two rows of 16 cells, built from the middle outward ----------
const W = 14, R = W / Math.sqrt(3), COLUMNS = CELLS / 2, SVG = 'http://www.w3.org/2000/svg';
const HEXAGON = `M0 ${-R}L${W / 2} ${-R / 2}V${R / 2}L0 ${R}L${-W / 2} ${R / 2}V${-R / 2}Z`;
const PLACES = Array.from({ length: CELLS }, (_, i) => ({ x: (i % COLUMNS) * W + (i < COLUMNS ? 0 : W / 2), y: i < COLUMNS ? 0 : R * 1.5 }))
  .sort((a, b) => Math.abs(a.x - (COLUMNS * W - W / 2) / 2) - Math.abs(b.x - (COLUMNS * W - W / 2) / 2) || a.y - b.y || a.x - b.x);
const POP = [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: .7 }, { transform: 'scale(1)' }];

class Comb {
  constructor() {
    this.el = document.createElementNS(SVG, 'svg');
    this.el.setAttribute('viewBox', `${-W / 2 - 1} ${-R - 1} ${COLUMNS * W + W / 2 + 2} ${R * 3.5 + 2}`);
    this.el.setAttribute('class', 'comb');
    this.el.setAttribute('aria-hidden', 'true');
    this.clear();
  }

  clear() {
    clearTimeout(this.timer);
    this.timer = null;
    this.cells = []; // what is drawn: { box, fill, color, of }; `of`: which rule's color it holds
    this.wanted = { empty: 0, count: 0, colors: [] };
    this.saved = this.finished = false;
    this.el.replaceChildren();
  }

  // `colors`: the last of the `count` that are written. `now`: as it is, without playing (the panel was opened in the middle).
  show({ empty, count, colors }, now) {
    this.wanted = { empty, count, colors };
    if (now) while (this.step(false));
    else if (!this.timer) this.next();
  }

  // One cell at a time, close enough together to overlap.
  next() {
    this.timer = this.step(true) ? setTimeout(() => this.next(), 60) : null;
    if (this.timer) return;
    if (this.finished) this.leave();
    if (this.saved) this.wave();
  }

  step(play) {
    const { empty, count, colors } = this.wanted, filled = Math.min(count, CELLS);
    // What was half written is gone (a message changed it), or another change begins: the comb is empty again.
    for (const [i, cell] of this.cells.entries()) if (cell.color && i >= filled) { cell.fill.style.fill = 'transparent'; cell.color = ''; cell.of = -1; }
    while (this.cells.length > Math.max(empty, filled) && !empty) this.cells.pop().box.remove();
    for (let of = count - filled; of < count; of++) {
      const i = of % CELLS, color = colors[colors.length - count + of];
      const cell = this.cells[i] ?? (i === this.cells.length ? this.add(play) : null);
      if (!cell) break;
      if (cell.of === of && cell.color === color) continue;
      Object.assign(cell, { of, color });
      cell.fill.style.fill = color;
      if (play) move(cell.fill, POP, { duration: 220, easing: 'ease-out' });
      return true;
    }
    if (this.cells.length < Math.max(empty, filled)) return !!this.add(play);
    return false;
  }

  add(play) {
    const box = document.createElementNS(SVG, 'g'), { x, y } = PLACES[this.cells.length];
    box.setAttribute('transform', `translate(${x} ${y})`);
    const [line, fill] = ['line', 'fill'].map((cls) => {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', HEXAGON);
      path.setAttribute('class', cls);
      return path;
    });
    box.append(line, fill);
    this.el.append(box);
    if (play) move(line, POP, { duration: 220, easing: 'ease-out' });
    const cell = { box, fill, color: '', of: -1, x };
    this.cells.push(cell);
    return cell;
  }

  /** Nothing more is written: once the last cells are filled, the empty ones at both ends go, so that the comb is full. */
  finish() {
    this.finished = true;
    if (!this.timer) this.leave();
  }

  leave() {
    const empty = this.cells.filter((c) => !c.color).reverse();
    this.cells = this.cells.filter((c) => c.color);
    this.wanted.empty = 0;
    for (const [i, { box }] of empty.entries()) {
      const gone = move(box.firstChild, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 220, delay: i * 30, easing: 'ease-in', fill: 'forwards' });
      if (gone) gone.onfinish = () => box.remove(); else box.remove();
    }
  }

  save() {
    this.saved = true;
    if (!this.timer) this.wave();
  }

  wave() {
    this.saved = false;
    for (const { box, x } of this.cells) for (const path of box.children) move(path, [{ transform: 'none' }, { transform: 'translateY(-4px)' }, { transform: 'none' }], { duration: 340, delay: x * 1.6, easing: 'ease-in-out' });
  }
}

// ---------- the card ----------

export class WorkCard {
  // `steps(list)` fills the list of steps when it is opened; `folded` is called once the card is gone.
  constructor(root, { steps, folded = () => {} }) {
    Object.assign(this, { root, steps, folded, shown: null, work: null, ending: null, open: false });
    this.pictures = [make('img'), make('img')];
    for (const img of this.pictures) img.alt = '';
    this.cat = make('div', 'work-cat');
    this.cat.setAttribute('aria-hidden', 'true');
    this.cat.append(...this.pictures);
    this.words = make('p', 'work-words');
    this.words.setAttribute('role', 'status');
    this.title = make('div', 'work-title');
    this.title.setAttribute('aria-hidden', 'true'); // it changes every few seconds: too much to be read out
    this.comb = new Comb();
    this.count = make('button', 'work-steps');
    this.count.type = 'button';
    this.count.setAttribute('aria-expanded', 'false');
    this.count.addEventListener('click', () => { this.count.setAttribute('aria-expanded', String(this.list.hidden)); this.list.hidden = !this.list.hidden; this.drawSteps(); });
    this.time = make('span', 'work-time');
    this.list = make('div', 'work-list tools');
    this.list.hidden = true;
    const say = make('div', 'work-say');
    say.append(this.words, this.title);
    const main = make('div', 'work-main');
    main.append(this.cat, say, this.comb.el);
    root.replaceChildren(this.count, this.time, main, this.list);
    // Nobody sees the panel: its cat stands still (work-card.css), and no other is loaded until somebody does.
    const seen = () => { root.classList.toggle('unseen', document.hidden); if (this.shown) this.draw(); };
    document.addEventListener('visibilitychange', seen);
    seen();
  }

  /**
   * What to show now, called again and again while a request runs. `work`: its state (work.js); `words`: something
   * else to say than its phase; `steps`: how many; `fresh`: the request has only just begun, so nothing is caught up on.
   */
  show({ work, words = '', steps = 0, now = Date.now() }) {
    const first = !this.open;
    if (first) {
      this.reset();
      this.open = true;
      this.root.hidden = false;
    }
    if (this.work && work.started !== this.work.started) this.again(); // another request
    const before = this.work;
    this.work = work;
    this.said = words;
    if (!this.ending) {
      if (before && work.said > before.said) this.want('message', now);
      else this.want(work.phase, now);
    }
    this.comb.show({ empty: emptyCells(work.thought), count: work.count, colors: work.cells }, first);
    if (before && work.saves > before.saves) this.comb.save();
    this.draw(now);
    this.time.textContent = clock(Math.max(0, Math.round((now - work.started) / 1000)));
    this.count.hidden = !steps;
    const label = `${steps} step${steps === 1 ? '' : 's'}`;
    if (this.count.textContent !== label) this.count.textContent = label;
    this.drawSteps();
  }

  drawSteps() {
    if (!this.list.hidden) this.steps(this.list);
  }

  want(phase, now) {
    this.shown = showing(this.shown, { phase, part: this.work?.part, again: phase === 'message' }, now);
  }

  /** You pressed Stop: seen at once, whatever is still going on. */
  stop(now = Date.now()) {
    if (!this.open || this.ending) return;
    this.want('stopped', now);
    this.ending = { until: now + PHASES.stopped.once };
    this.draw(now);
  }

  /** Stop didn't work after all. */
  goOn() { this.ending = null; }

  /** The request is over: `ok` when it did what was asked. The card says so and folds away. */
  end(ok, now = Date.now()) {
    if (!this.open) return;
    this.over = true;
    if (!this.ending) {
      if (ok) { this.want('done', now); this.comb.finish(); }
      this.ending = { until: ok ? now + PHASES.done.once : now };
    }
    this.draw(now);
    this.tick(now);
  }

  /** Another request begins in the same place, before the card has gone. */
  again() {
    for (const a of this.root.getAnimations()) a.cancel();
    this.root.classList.remove('folding');
    this.comb.clear();
    // What the last one ended with doesn't stay a moment longer.
    Object.assign(this, { ending: null, over: false, folding: null, work: null, shown: this.shown && { ...this.shown, since: 0, partSince: 0 } });
  }

  /** Keeps time while the card is there and its request is over. */
  tick(now = Date.now()) {
    if (this.over && !this.folding && now >= this.ending.until) this.fold();
  }

  async fold() {
    const { root } = this, id = (this.folding = {}), style = getComputedStyle(root), height = `${root.offsetHeight}px`;
    root.classList.add('folding');
    await move(root, [{ height, marginTop: style.marginTop, opacity: 1 }, { height: '0px', marginTop: '0px', opacity: 0 }], { duration: 260, easing: 'ease-in-out', fill: 'forwards' })?.finished.catch(() => {});
    if (this.folding !== id) return;
    this.hide();
    this.folded();
  }

  /** Gone, at once. */
  hide() {
    this.root.hidden = true;
    this.reset();
  }

  reset() {
    Object.assign(this, { shown: null, work: null, ending: null, over: false, folding: null, open: false, drawn: null, pictured: null, ready: null });
    clearTimeout(this.clearing);
    for (const a of this.root.getAnimations()) a.cancel();
    this.root.classList.remove('folding');
    this.comb.clear();
    this.words.replaceChildren();
    this.title.replaceChildren();
    this.list.hidden = true;
    this.count.setAttribute('aria-expanded', 'false');
    for (const img of this.pictures) { img.removeAttribute('src'); img.classList.remove('on'); }
  }

  draw() {
    const { shown, drawn, work } = this, first = !drawn;
    const p = PHASES[shown.phase], words = (!p.once && this.said) || wordsOf(shown.phase, work.name), title = shown.phase === 'thinking' && !this.said ? work.title : '';
    if (this.pictured !== shown.n && !document.hidden) this.picture(catSrc(shown.cat, p.once ? shown.n : 0), this.pictured == null);
    if (first) this.root.classList.add('at-once');
    this.root.dataset.block = p.block;
    if (first) { this.root.offsetWidth; this.root.classList.remove('at-once'); }
    if (drawn?.words !== words) {
      const line = make('span', 'shimmer', words);
      line.title = words;
      this.words.replaceChildren(line);
      if (!first) move(this.words, [{ transform: 'translateY(6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' });
    }
    if ((drawn?.title ?? '') !== title) {
      // The old one goes first, then the new one comes: never two to read on top of each other.
      const olds = [...this.title.children];
      for (const old of olds) {
        if (old.leaving) continue;
        old.leaving = true;
        const gone = move(old, [{ opacity: getComputedStyle(old).opacity }, { opacity: 0 }], { duration: LEAVE, fill: 'forwards' });
        if (gone) gone.onfinish = () => old.remove(); else old.remove();
      }
      if (title) {
        const line = make('p', '', title);
        this.title.append(line);
        if (!first) move(line, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: olds.length ? LEAVE : 0, fill: 'backwards' });
      }
    }
    this.drawn = { words, title };
  }

  // Two pictures on top of each other: the new one fades in once it is there, and the old one is let go. Besides the one
  // on screen only the next is loaded, since each is a big file.
  picture(src, first) {
    this.pictured = this.shown.n;
    clearTimeout(this.clearing);
    const [on, off] = this.pictures[0].classList.contains('on') ? this.pictures : [...this.pictures].reverse();
    const swap = () => { if (off.getAttribute('src') !== src) return; off.classList.add('on'); on.classList.remove('on'); this.clearing = setTimeout(() => { on.removeAttribute('src'); this.prepare(); }, 200); };
    off.setAttribute('src', src);
    if (first) swap();
    else off.decode().then(swap, swap);
  }

  prepare() {
    const cat = this.shown && nextCat(this.shown);
    this.ready = cat ? Object.assign(new Image(), { src: catSrc(cat) }) : null;
  }
}
