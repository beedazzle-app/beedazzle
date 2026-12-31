// The native Like control owns the action. No account data or network access.
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const live = new Map();
const golds = ['#ffbf27', '#ffd247', '#ffae31', '#ffdb65'];
// Match the launch film on the first Like. Advance the sequence on
// subsequent Likes, without replacing or sampling the website's random stream.
let seed = 513;
const rand = (lo, hi) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return lo + (seed / 4294967296) * (hi - lo);
};
// The film accelerates lift-off and gives the last wing beats a little more
// time. Each entry gives screen milliseconds per 100 ms of the source flight.
const timing = [0, 89.61, 181.72, 276.28, 373.17, 472.25, 573.29, 676.02, 780.1, 885.15, 990.76, 1096.48];
function screenTime(ms) {
  const i = Math.min(timing.length - 2, Math.floor(ms / 100));
  return timing[i] + (timing[i + 1] - timing[i]) * (ms / 100 - i);
}
const ns = 'http://www.w3.org/2000/svg';
function draw(parent, tag, attributes) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}
function bee(parent, scale, side, i, wingbeats = 4) {
  // A small woodcut silhouette. The thorax banks separately from the flight path.
  const icon = draw(parent, 'svg', { viewBox: '-14 -14 28 28', width: scale, height: scale, fill: 'none' });
  icon.style.overflow = 'visible';
  const ink = '#241c26',
    cream = '#fff8dd';
  const pen = { stroke: ink, 'stroke-width': 1.25, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  const g = draw(icon, 'g', { transform: 'scale(' + side + ' 1)' });
  draw(g, 'path', { d: 'M-7 2l-5 2 4 1M4-2Q5-8 9-7M6 0Q9-5 12-4', ...pen });
  const wing = draw(g, 'g', {});
  draw(wing, 'path', { d: 'M0 0C-4-1-12-8-8-10C-3-13 2-5 0 0Z', fill: '#c9f2ff', ...pen });
  draw(wing, 'path', { d: 'M0-1C0-5 1-12 5-10C9-8 5-3 0-1Z', fill: '#f2fcff', ...pen });
  wing.style.transformBox = 'fill-box';
  wing.style.transformOrigin = '50% 94%';
  const stroke = rand(33, 52),
    phase = i * 11;
  const wingFrame = (ms) => {
    const fold = 1 - Math.abs(1 - (((ms + phase) / stroke) % 2));
    return {
      offset: screenTime(ms) / screenTime(1000),
      transform: 'scaleY(' + (1 - 0.7 * fold) + ') skewX(' + -14 * fold + 'deg)',
    };
  };
  const beats = [wingFrame(0)];
  for (let ms = stroke - (phase % stroke); ms < 1000; ms += stroke) beats.push(wingFrame(ms));
  beats.push(wingFrame(1000));
  wing.animate(beats, { duration: screenTime(1000), iterations: wingbeats });
  draw(g, 'path', { d: 'M-9 3C-9-3-2-5 4-3C10-2 10 5 5 7C1 9-7 8-9 3Z', fill: golds[i % 4], ...pen });
  draw(g, 'path', {
    d: 'M-6.4-1.6Q-8 3-4 6.9L-1 7.6Q-5.3 2-3.6-3ZM-.8-3.3Q-2 3 2.3 7.7L4.7 7Q.6 3 1.7-3.4Z',
    fill: ink,
  });
  draw(g, 'circle', { cx: 5.4, cy: 1.1, r: 1.24, fill: ink });
  draw(g, 'circle', { cx: 5.7, cy: 0.7, r: 0.38, fill: cream });
  draw(g, 'path', { d: 'M3.9 4h1.5', stroke: '#ee7943', 'stroke-width': 1.1, 'stroke-linecap': 'round' });
}
// X has two pages, and may show either. The old one names its parts with data-testid. The new one, seen on
// 31 December 2026, has none: a post is [role="article"] round an article without a role, and the heart is a
// button that says whether it is pressed. Every target below has the old answer and the new one.
const like = '[data-testid="like"], [data-engagement-action="like"] button:not([aria-pressed="true"])';
const liked = '[data-testid="unlike"], [data-engagement-action="unlike"] button, [data-engagement-action="like"] button[aria-pressed="true"]';
const post = '[data-testid="tweet"], [role="article"], article:not([role="none"])';
const row = '[role="group"], ' + post;
const RAIL = 'header, [role="banner"], [data-app-frame-nav]';
const POST_BUTTON = 'header [data-testid="SideNav_NewTweet_Button"], header a[href="/compose/post"], [role="banner"] a[href="/compose/post"], [data-app-frame-nav] a[href="/compose/post"]';
/** What somebody wrote, and what they are called: old page, new page. Quoted posts inside count too. */
const WORDS = '[data-testid="tweetText"], [dir="auto"] > span[id]';
const NAME = '[data-testid="User-Name"] a, [data-testid="User-Name"] b, a [dir="auto"]';
/** The parts of a post that X's new page itself lists as its name, time, words and so on. They leave out a quoted post. Without that list: every part that could be one, in the page's order. */
const parts = (article) => {
  const ids = (article.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
  if (ids.length) return ids.map((id) => document.getElementById(id)).filter((e) => e && article.contains(e));
  return [...article.querySelectorAll('a[href*="/status/"]:not([aria-hidden="true"]), [dir="auto"] > span[id]')].filter((e) => !e.parentElement.closest(WORDS));
};
const wordsOf = (article) => article.querySelector('[data-testid="tweetText"]') ?? parts(article).find((e) => e.matches(WORDS) && !e.closest('a, button')) ?? null;
/** The new page has the name and the @handle side by side in one part. A line such as “somebody reposted” has no handle. */
const nameOf = (article) => article.querySelector('[data-testid="User-Name"] a, [data-testid="User-Name"] b') ?? (parts(article).find((e) => e.querySelector('a [dir="auto"]') && e.querySelector('a [dir="ltr"]')) ?? article).querySelector('a [dir="auto"]');
/** The link with the post's time. The new page has no <time>: there it is the one part that is itself a link to the post. */
const timeOf = (article) => article.querySelector('a[href*="/status/"] time')?.closest('a') ?? (article.matches('[data-testid]') ? [] : parts(article)).find((e) => e.matches('a[href*="/status/"]') && e.textContent.trim()) ?? null;
function available(button) {
  return (
    button?.isConnected &&
    button.matches(like) &&
    !button.closest(':disabled, [aria-disabled="true"], [inert], [data-testid="unlike"], [data-engagement-action="unlike"]') &&
    button.getAttribute('aria-pressed') !== 'true'
  );
}
// X's hit target includes the count. Centre on the painted heart even when
// the button uses a CSS sprite or contains a hidden accessibility icon.
function heartRect(button) {
  const bounds = button.getBoundingClientRect();
  if (!bounds.width || !bounds.height || getComputedStyle(button).visibility === 'hidden') return;
  for (const node of button.querySelectorAll('svg, [role="img"], canvas')) {
    const rect = node.getBoundingClientRect();
    if (rect.width >= 8 && rect.height >= 8 && getComputedStyle(node).visibility !== 'hidden') return rect;
  }
  for (let n = button.firstElementChild; n; n = n.firstElementChild) {
    if (n.textContent.trim() || n.matches('[data-testid="app-text-transition-container"]')) continue;
    const rect = n.getBoundingClientRect();
    if (rect.width >= 10 && rect.height >= 10 && Math.abs(rect.width - rect.height) <= 6) return rect;
  }
  return bounds;
}
function startPoint(button) {
  const r = heartRect(button);
  if (!r) return;
  const x = r.x + r.width / 2,
    y = r.y + r.height / 2;
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return;
  const anchor = button.closest(row) || button;
  const box = anchor.getBoundingClientRect();
  return { x, y, anchor, offsetX: x - box.x, offsetY: y - box.y };
}
function remove(layer) {
  if (!live.delete(layer)) return;
  layer.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
  layer.remove();
}
// Follow the action row when the feed is scrolled, including inside a drawer.
// Nothing runs between gestures. The compositor handles the flight itself.
let scrollFrame = 0;
function align() {
  if (scrollFrame || !live.size) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    for (const [layer, { anchor, offsetX, offsetY }] of live) {
      if (!anchor.isConnected) {
        remove(layer);
        continue;
      }
      const box = anchor.getBoundingClientRect();
      layer.style.left = box.x + offsetX + 'px';
      layer.style.top = box.y + offsetY + 'px';
    }
  });
}
function burst(origin, home) {
  if (motion.matches || !origin) return;
  if (live.size >= 5) remove(live.keys().next().value);
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.setAttribute('data-bd-pollinate', '');
  layer.inert = true;
  const narrow = innerWidth < 520;
  const zoom = narrow ? 1 : 1.17;
  home &&= comb.target(home);
  layer.style.cssText =
    'all:initial;display:block;pointer-events:none;position:fixed;z-index:2147483645;width:0;height:0;isolation:isolate;overflow:visible;left:' +
    origin.x +
    'px;top:' +
    origin.y +
    'px;transform:scale(' +
    zoom +
    ')';
  const ring = document.createElement('i');
  ring.style.cssText =
    'position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;border:1.4px solid #ffb329';
  layer.append(ring);
  ring.animate(
    [
      { transform: 'scale(.42)', opacity: 1 },
      { transform: 'scale(2.1)', opacity: 0 },
    ],
    { duration: screenTime(345), easing: 'ease-out', fill: 'forwards' },
  );
  const count = narrow ? 8 : 11;
  const radius = Math.min(151, innerWidth * 0.245, innerHeight * 0.31);
  // Near a viewport edge, bend the fan inward instead of clipping the leads.
  const tuck = (value, limit, reach) =>
    Math.max(0, reach - value / zoom) - Math.max(0, reach - (limit - value) / zoom);
  const tuckX = tuck(origin.x, innerWidth, radius * 1.14);
  const tuckY = tuck(origin.y, innerHeight, radius * 1.04);
  const spin = rand(-0.18, 0.18);
  // Three nearer bees clear the action row first. Every flight has its own
  // takeoff, excursion and landing. Parametric curves keep the velocity continuous.
  const smooth = (v) => {
    v = Math.min(1, Math.max(0, v));
    return v * v * (3 - 2 * v);
  };
  for (let i = 0; i < count * 2; i++) {
    const full = i < count;
    const lead = full && (count === 11 ? [2, 6, 10] : [2, 5, 7]).includes(i);
    // Clear the Like count in the tighter mobile layout.
    const theta =
      spin + (narrow ? 0.58 : 0) + ((i + (full ? 0.12 : 0.57) + rand(-0.19, 0.19)) * Math.PI * 2) / count;
    const length = radius * (lead ? rand(0.97, 1.1) : full ? rand(0.62, 0.9) : rand(0.32, 0.76));
    const dx = Math.cos(theta) * length,
      dy = Math.sin(theta) * length * 0.84;
    // Drawn larger than they fly, so the small pen strokes stay crisp when the page is zoomed in.
    const density = full ? 3 : 1;
    const size =
      density * (lead ? (count === 11 ? rand(38, 45) : rand(26, 31)) : full ? rand(19, 27) : rand(3, 6));
    const part = document.createElement('div');
    part.style.cssText =
      'position:absolute;pointer-events:none;display:grid;place-items:center;' +
      'left:' +
      -size / 2 +
      'px;top:' +
      -size / 2 +
      'px;width:' +
      size +
      'px;height:' +
      size +
      'px';
    if (lead) part.style.zIndex = '2';
    if (full) bee(part, size, Math.sign(dx) || 1, i);
    else
      part.style.cssText +=
        ';border-radius:55% 8%;background:' + ['#ffe1a1', '#ffb745', '#fbe8ba', '#f68878'][i % 4];
    layer.append(part);
    const curl = rand(-0.16, 0.16);
    const drift = rand(-19, 19);
    const climb = full ? rand(18, 46) : rand(-15, -4);
    const phase = rand(0, Math.PI * 2);
    const pitch = Math.sin(theta) * 25 * (Math.sign(dx) || 1);
    const rotate = rand(-180, 180);
    const duration = lead ? rand(916, 974) : full ? rand(738, 889) : rand(352, 595);
    const delay = lead ? 0 : full ? rand(5, 67) : rand(0, 27);
    const onset = screenTime(delay);
    const flight = screenTime(duration + delay) - onset;
    const fade = full ? rand(0.55, 0.71) : 0.38;
    // Web Animations runs the sampled path on the compositor. No per-frame JS.
    const steps = Math.ceil(duration * (full ? 0.06 : 0.035));
    const path = Array.from({ length: steps + 1 }, (_, j) => {
      const t = j / steps;
      const travel = 1 - (1 - t) ** (lead ? 3.5 : 3);
      const arc = Math.sin(Math.PI * t) * curl;
      const glide = smooth(t / 0.49);
      const x = (dx + tuckX) * travel - dy * arc + drift * t * t;
      const y = (dy + tuckY) * travel + dx * arc - climb * t * t + glide * Math.sin(phase + t * 8.4) * 5.8;
      const angle = full ? pitch * (1 - t) + Math.sin(t * 8 + phase) * 12 : rotate + 420 * t;
      const exit = full && home ? 0 : smooth((t - fade) / (1 - fade));
      const scale =
        (0.12 + 0.88 * (1 - (1 - Math.min(1, t / 0.34)) ** 2.4) + 0.12 * Math.sin(t * 12) * Math.exp(-2 * t)) *
        (1 - 0.49 * exit);
      return {
        offset: (screenTime(delay + duration * t) - onset) / flight,
        opacity: smooth(t / 0.07) * (1 - exit),
        transform:
          'translate3d(' +
          x.toFixed(2) +
          'px,' +
          y.toFixed(2) +
          'px,0) rotate(' +
          angle.toFixed(2) +
          'deg) scale(' +
          (scale / density).toFixed(4) +
          ')',
      };
    });
    const out = part.animate(path, { duration: flight, delay: onset, fill: 'both' });
    if (full && home) out.onfinish = () => fly(part, size, home, { density, side: Math.sign(dx) || 1, scale: 0.88 * zoom });
  }
  // Insert the completed SVGs once so the native action row only pays for one layout.
  document.documentElement.append(layer);
  live.set(layer, origin);
  const clock = layer.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 1010 });
  clock.onfinish = () => remove(layer);
}
// ---- the comb ---------------------------------------------------------------------------------------------
// It hangs under the Post button and has one cell of honey for each Like. A cell is a link back to the post.
// Only this browser knows about it: the last 400 posts, by address, author and first words.
const KEY = 'bd-pollinate';
const busy = new Set();
const hex = (r) => Array.from({ length: 6 }, (_, k) => [Math.sin((k * Math.PI) / 3) * r, -Math.cos((k * Math.PI) / 3) * r]);
const outline = (r) => 'M' + hex(r).map((q) => q.map((v) => v.toFixed(2)).join(' ')).join('L') + 'Z';
/** Cells in the order bees build them: from the middle of the top, down and outwards, so it always hangs like a comb. */
function slots(cols, count) {
  const out = [];
  for (let row = 0; row < 90; row++) for (let k = 0; k < cols - (row % 2); k++) {
    const dx = k - (cols - 1 - (row % 2)) / 2;
    out.push({ dx, row, cost: row + Math.abs(dx) * 1.15 + (dx > 0 ? 0.02 : 0) });
  }
  return out.sort((a, b) => a.cost - b.cost).slice(0, count);
}
let soon = 0, peeked = 0;
// Not put off by further changes: on a busy page the quiet moment may never come.
const settle = () => { soon ||= setTimeout(() => { soon = 0; comb.draw() }, 200) };
/** The menu fills in late, and grows or shrinks with the window. The comb hangs from wherever the button is then. */
let measured = '';
const sizes = new ResizeObserver((list) => { const now = list.map((e) => Math.round(e.contentRect.width) + 'x' + Math.round(e.contentRect.height)).join(); if (now === measured) return; measured = now; if (comb.posts.length && comb.button) settle() });
const comb = {
  posts: [], box: null, svg: null, cells: new Map(), waiting: new Set(), button: null,
  load() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v)) this.posts = v.filter((q) => q === null || typeof q?.u === 'string') } catch { /* storage is off: it lasts until you leave */ } },
  save() { try { this.posts.some(Boolean) ? localStorage.setItem(KEY, JSON.stringify(this.posts)) : localStorage.removeItem(KEY) } catch { /* the same */ } },
  /** The biggest cells that fit in this space. Up to 41 cells they are the size they have in the film; after that, or in a low window, there are more to a row. */
  fit(widths, h, n) {
    let best = null;
    for (const w of widths) for (let cols = 5; cols < 34; cols += 2) {
      const r = w / (cols * Math.sqrt(3)); if (r > 15.3 || (best && r <= best.r + 0.01)) continue;
      const list = slots(cols, n + 3); if ((Math.max(...list.map((c) => c.row)) * 1.5 + 2.4) * r < h) best = { w, cols, r, list };
    }
    return best;
  },
  /** Takes some px off every row of X's menu, so that there is room under the Post button. 0 puts them back. */
  squeeze(px) {
    const root = document.documentElement; this.px = px;
    if (px) { root.style.setProperty('--bd-comb-room', -px + 'px'); root.setAttribute('data-bd-comb-room', '') } else { root.removeAttribute('data-bd-comb-room'); root.style.removeProperty('--bd-comb-room'); if (!root.getAttribute('style')) root.removeAttribute('style') }
  },
  /** Where the comb hangs: under the Post button. In a low window the rows of the menu move a little closer together for it. Nothing on a phone. */
  room(n) {
    if (!this.button?.isConnected) this.button = document.querySelector(POST_BUTTON);
    const button = this.button, nav = button?.closest(RAIL); if (!nav || !button.getBoundingClientRect().width) { this.squeeze(0); return null }
    const menu = nav.querySelector('nav');
    if (this.watched !== button || this.menu !== menu) { this.watched = button; this.menu = menu; sizes.disconnect(); for (const e of [button, nav, menu]) if (e) sizes.observe(e) }
    const account = nav.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]') ?? [...nav.querySelectorAll('button[aria-haspopup="menu"]')].filter((b) => !b.closest('nav')).at(-1), rows = [...nav.querySelectorAll('nav a, nav button')].filter((a) => a.getBoundingClientRect().width), moved = [...rows, button];
    for (const a of this.slides.splice(0)) a.cancel();
    const was = moved.map((e) => e.getBoundingClientRect().top), before = this.px;
    const space = () => { const b = button.getBoundingClientRect(), me = account?.getBoundingClientRect(), floor = me?.height && me.top > b.top ? me.top : innerHeight - 76; return { b, h: floor - b.bottom } };
    this.squeeze(0); const { b, h: free } = space(), wide = b.width > 120, widths = wide ? [132, 170, 210].filter((w) => w === 132 || w < b.width) : [Math.min(78, nav.getBoundingClientRect().width - 6)];
    // 12 px above it and 16 below, as in the film; in a low window a little less.
    const hang = (free) => { const above = free > 190 ? 12 : 9, h = free - above - (free > 190 ? 16 : 7); return { above, h } };
    // Room for 41 from the start, so that the menu moves once and not at every like.
    const enough = wide ? 11 : 8.9, later = Math.max(n, 41); let got = null;
    // The new page's rows are 48 px where the old one's were 58: the pictures in them never come closer than 34.
    const spare = rows.length > 2 ? rows[0].getBoundingClientRect().height - 34 : 0;
    for (const px of [0, 4, 8, 12, 16, 20].filter((v) => !v || v <= spare)) {
      if (px) this.squeeze(px); const { b, h: free } = space(), { above, h } = hang(free);
      if (b.top < 0 || h < 38) continue; const then = this.fit(widths, h, later), now = this.fit(widths, h, n);
      // Rows only move for bigger cells: under a narrow button the width may be what stops them.
      if (then && now && then.r >= (n > 41 ? 3 : 3.4) && (!got || then.r > got.then + 0.05)) { got = { x: b.left + b.width / 2, y: b.bottom + above, h, px, then: then.r, ...now }; if (then.r >= enough) break }
    }
    this.squeeze(got ? got.px : 0);
    if (got && got.px !== before && (this.svg || this.liking) && !motion.matches) this.settle(moved, was); // the menu glides, and only once
    return got ?? this.beside(b, nav, rows, n);
  },
  slides: [], px: 0, liking: false,
  settle(moved, was) { moved.forEach((e, i) => { const by = was[i] - e.getBoundingClientRect().top; if (Math.abs(by) > 0.5) this.slides.push(e.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3,.1,.2,1)' })) }) },
  /** A window so low that nothing else works: the strip beside the menu's words, or the empty page at its left. */
  beside(b, nav, links, n) {
    if (!links.length) return null; const column = document.querySelector('[data-testid="primaryColumn"], main, [data-page-header]')?.getBoundingClientRect(), edge = Math.min(nav.getBoundingClientRect().right, column?.width ? column.left : Infinity) - 10;
    const right = (a) => Math.max(...[...a.querySelectorAll('svg, span')].filter((e) => !e.childElementCount || e.localName === 'svg').map((e) => { const range = document.createRange(); range.selectNodeContents(e); return Math.max(e.localName === 'svg' ? e.getBoundingClientRect().right : 0, range.getBoundingClientRect().right) }), 0);
    const from = Math.max(...links.map(right)) + 10, strip = edge - from, tall = Math.min(b.top, innerHeight - 76) - 24, side = nav.getBoundingClientRect().left - 20; let w = 0, x = 0;
    if (from > 10 && strip >= 44) { w = Math.min(strip, 132); x = from + strip / 2 } else if (side >= 78) { w = Math.min(side, 132); x = side - w / 2 + 6 }
    if (!w || tall < 120) return null; let got = null; for (let cols = w < 100 ? 3 : 5; cols < 26 && !got; cols += 2) { const r = w / (cols * Math.sqrt(3)), list = slots(cols, n + 3); if ((Math.max(...list.map((c) => c.row)) * 1.5 + 2.4) * r < tall) got = { x, y: 0, w, h: tall, cols, r, list } } return got;
  },
  layout() {
    const q = this.room(Math.max(1, this.posts.length)); if (!q) { this.box?.remove(); this.box = null; return false }
    Object.assign(this, { r: q.r, list: q.list, at: q, half: Math.min(q.cols > 9 ? q.cols * 0.42 : 3.2, q.cols * 0.8) });
    if (!this.box) { this.box = document.createElement('div'); this.box.className = 'bd-comb'; this.box.setAttribute('role', 'navigation'); this.box.setAttribute('aria-label', 'Posts you liked') }
    this.box.style.left = q.x + 'px'; this.box.style.top = q.y + 'px';
    if (!this.box.isConnected) document.body.append(this.box); this.cover();
    return true;
  },
  /** X's own menus and windows open over the comb, not under it. Another extension's empty, see-through one doesn't count: something has to be painted there. */
  cover(again = 2) {
    if (!this.box || !this.at) return; const { x, y, w, h } = this.at, near = (q) => q.left < x + w / 2 && q.right > x - w / 2 && q.top < y + h && q.bottom > y, inside = (q) => q.left < innerWidth && q.right > 0 && q.top < innerHeight && q.bottom > 0;
    const paints = (n) => { const c = getComputedStyle(n); return n.matches('img, svg, video, canvas, iframe') || c.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$|\/ 0\)$/.test(c.backgroundColor) || [...n.childNodes].some((t) => t.nodeType === 3 && t.data.trim()) };
    const over = [...document.querySelectorAll('[role="dialog"], [role="menu"], [data-testid="HoverCard"]')].some((e) => { const at = e.getAttribute('aria-modal') === 'true' ? inside : near; return [e, ...e.querySelectorAll('*')].some((n) => { const q = n.getBoundingClientRect(); return q.width > 1 && q.height > 1 && at(q) && paints(n) && n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) }) });
    this.box.style.visibility = over ? 'hidden' : '';
    // A window may fade in or out without the page changing: look again a moment later, and as long as one is open.
    clearTimeout(this.later); if (over || again) this.later = setTimeout(() => this.cover(over ? 2 : again - 1), 400);
  },
  spot(i) { const c = this.list?.[i]; return c && { x: c.dx * this.r * Math.sqrt(3), y: (c.row * 1.5 + 1.35) * this.r } },
  /** Where on the screen the bees should go for this post. */
  target(post) { const c = this.spot(this.posts.indexOf(post)); return this.box && c ? { x: this.at.x + c.x, y: this.at.y + c.y, r: this.r, post } : null },
  draw() {
    this.cells.clear(); this.box?.replaceChildren(); this.svg = null;
    if (!this.posts.some(Boolean)) this.squeeze(0); if (!this.posts.some(Boolean) || !this.layout()) { this.box?.remove(); this.box = null; return }
    const { r, at } = this, svg = document.createElementNS(ns, 'svg'), H = (Math.max(...this.list.map((c) => c.row)) * 1.5 + 3.2) * r; this.svg = svg;
    for (const [k, v] of Object.entries({ width: at.w + 12, height: H, viewBox: [-at.w / 2 - 6, 0, at.w + 12, H].join(' ') })) svg.setAttribute(k, v);
    const defs = draw(svg, 'defs', {}), grad = (id, tag, at, stops) => { const g = draw(defs, tag, { id, ...at }); for (const [o, c] of stops) draw(g, 'stop', { offset: o, 'stop-color': c }) };
    grad('bd-comb-wax', 'linearGradient', { x1: 0, y1: 0, x2: 0.5, y2: 1 }, [[0, '#f8d587'], [0.5, '#e2a93f'], [1, '#b97722']]);
    grad('bd-comb-deep', 'radialGradient', { cx: 0.5, cy: 0.62, r: 0.62 }, [[0, '#6b3c0c'], [0.7, '#8f5714'], [1, '#b87a26']]);
    grad('bd-comb-honey', 'radialGradient', { cx: 0.38, cy: 0.28, r: 0.9 }, [[0, '#ffe88a'], [0.3, '#ffbf2a'], [0.72, '#ee8d0c'], [1, '#b95c05']]);
    draw(draw(defs, 'clipPath', { id: 'bd-comb-cell' }), 'path', { d: outline(r * 0.82) });
    const n = this.posts.length, back = draw(svg, 'g', { fill: '#a9681b', stroke: '#a9681b', 'stroke-width': r * 0.42, 'stroke-linejoin': 'round' }), front = draw(svg, 'g', {});
    draw(back, 'path', { d: `M${-r * this.half} ${r * 0.1}Q0 ${-r * 0.5} ${r * this.half} ${r * 0.1}L${r * 1.6} ${r * 1.2}H${-r * 1.6}Z` });
    this.list.forEach((c, i) => {
      const { x, y } = this.spot(i), move = `translate(${x.toFixed(2)} ${y.toFixed(2)})`, q = this.posts[i]; draw(back, 'path', { d: outline(r), transform: move });
      const g = draw(front, q ? 'a' : 'g', { transform: move, class: 'bd-cell' });
      draw(g, 'path', { d: outline(r * 0.98), fill: 'url(#bd-comb-wax)' }); draw(g, 'path', { d: outline(r * 0.82), fill: 'url(#bd-comb-deep)' });
      if (i >= n) g.setAttribute('opacity', [0.9, 0.7, 0.45][i - n] ?? 0.45);
      if (!q) return;
      const pot = draw(draw(g, 'g', { 'clip-path': 'url(#bd-comb-cell)' }), 'g', {}); draw(pot, 'path', { d: outline(r * 0.86), fill: 'url(#bd-comb-honey)' });
      draw(pot, 'path', { d: `M${-r * 0.5} ${-r * 0.18}Q${-r * 0.42} ${-r * 0.52} ${-r * 0.02} ${-r * 0.6}`, fill: 'none', stroke: '#fffbe0', 'stroke-width': r * 0.17, 'stroke-linecap': 'round', opacity: 0.95 }); draw(pot, 'ellipse', { cx: r * 0.28, cy: r * 0.42, rx: r * 0.26, ry: r * 0.11, fill: '#ffd873', opacity: 0.55, transform: `rotate(-24 ${r * 0.28} ${r * 0.42})` });
      if (this.waiting.has(q)) pot.style.transform = `translateY(${2 * r}px)`;
      g.setAttribute('href', q.u); g.setAttribute('aria-label', `You liked: ${q.n}. ${q.t}`); draw(g, 'path', { d: outline(r * 0.9), class: 'bd-ring', fill: 'none' });
      g.addEventListener('click', (e) => back_to(e, q)); for (const [on, f] of [['pointerenter', () => this.say(q, i)], ['focus', () => this.say(q, i)], ['pointerleave', () => this.say()], ['blur', () => this.say()]]) g.addEventListener(on, f);
      this.cells.set(q, { g, pot });
    });
    this.box.append(svg);
  },
  /** Point at a cell, and it says which post it was. */
  say(q, i) {
    this.label?.remove(); this.label = null; if (!q || !this.box) return;
    const b = this.label = document.createElement('div'), c = this.spot(i), name = document.createElement('b'), words = document.createElement('span'); b.className = 'bd-comb-label'; b.setAttribute('aria-hidden', 'true'); name.textContent = q.n; words.textContent = q.t; b.append(name, words); b.style.left = this.at.w / 2 + 10 + 'px'; b.style.top = c.y + 'px'; this.box.append(b);
  },
  add(article) {
    const q = about(article); if (!q) return null; const b = article.getBoundingClientRect(); seen.set(q.u, { path: location.pathname, y: scrollY + b.top, h: b.height });
    const old = this.posts.findIndex((v) => v?.u === q.u); if (old >= 0) return this.posts[old];
    const hole = this.posts.indexOf(null); if (hole >= 0) this.posts[hole] = q; else this.posts.push(q);
    if (this.posts.length > 400) this.posts.splice(0, this.posts.length - 400);
    if (!motion.matches) this.waiting.add(q); this.save(); this.liking = true; this.draw(); this.liking = false;
    if (!motion.matches) { if (this.posts.length === 1) this.svg?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 700, fill: 'backwards' }); setTimeout(() => this.fill(q), 4200) } // the honey comes even if the bees were called away
    setTimeout(() => { if (article.isConnected && about(article)?.u === q.u && article.querySelector(like) && !article.querySelector(liked)) this.drop(q) }, 1500); // X said no
    return q;
  },
  fill(q) { if (!this.waiting.delete(q)) return; const c = this.cells.get(q); if (!c) return; c.pot.style.transform = ''; if (!motion.matches) c.pot.animate([{ transform: `translateY(${2 * this.r}px)` }, { transform: `translateY(${-0.12 * this.r}px)`, offset: 0.7 }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.3,.1,.3,1)' }) },
  drop(q) {
    const i = this.posts.indexOf(q); if (i < 0) return; this.posts[i] = null; while (this.posts.length && !this.posts.at(-1)) this.posts.pop(); this.waiting.delete(q); this.save(); this.say();
    const c = this.cells.get(q), end = () => { busy.delete(end); if (!this.posts.includes(q)) this.draw() }; if (!c || motion.matches) return end();
    busy.add(end); c.pot.animate([{ transform: 'none' }, { transform: `translateY(${2 * this.r}px)` }], { duration: 700, easing: 'ease-in', fill: 'forwards' }).onfinish = end;
  },
};
/** A post's address, who wrote it, and how it starts. */
function about(article) {
  const time = timeOf(article), link = time ?? article.querySelector('a[href*="/status/"]'), u = link?.getAttribute('href')?.match(/^(?:https:\/\/(?:x|twitter)\.com)?(\/[^/?#]+\/status\/\d+)/)?.[1] ?? (article.tabIndex < 0 || !time ? location.pathname.match(/^\/[^/?#]+\/status\/\d+/)?.[0] : null); if (!u) return null;
  const words = wordsOf(article)?.textContent.trim() ?? '', name = nameOf(article)?.textContent.trim() || u.split('/')[1];
  return { u, n: name.slice(0, 40), t: words.length > 70 ? words.slice(0, 68).replace(/[\s,.;:]*\S*$/, '') + '…' : words };
}
const ADS = new Set(['Ad', 'Promoted', 'Anzeige', 'Gesponsert', 'Sponsorisé', 'Promocionado', 'Anuncio', 'Sponsorizzato', 'Uitgelicht', 'プロモーション', '广告']);
/** X writes “Ad” beside the name: a word of its own, never part of what somebody posted. Its counting pixel is another sign, and so is a post without a time among posts that have one. */
const advert = (article) => [...article.querySelectorAll('span, em, div, a')].some((e) => !e.childElementCount && ADS.has(e.textContent.trim()) && !e.closest(WORDS + ', ' + NAME)) ||
  !!(article.closest('[data-testid="cellInnerDiv"]') ?? article).querySelector('[data-testid$="-impression-pixel"]') ||
  (!timeOf(article) && !/\/status\/\d+/.test(location.pathname) && [...document.querySelectorAll(post)].some((a) => a !== article && timeOf(a)));
/** Where each post was on its page when you liked it. X takes posts away once they are far off, and gives them back when you are near. */
const seen = new Map();
const find = (q) => [...document.querySelectorAll('article a[href*="/status/"]')].find((a) => a.getAttribute('href').endsWith(q.u))?.closest(post);
/** Back to the post: down or up the page if it is there, or was. Otherwise the cell is a link, and opens it. */
function back_to(e, q) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  const article = find(q), was = seen.get(q.u); if (!article && was?.path !== location.pathname) return;
  e.preventDefault(); const b = article?.getBoundingClientRect() ?? { top: was.y - scrollY, height: was.h }, from = scrollY, t0 = performance.now(), aim = (b) => Math.max(0, scrollY + b.top - (innerHeight - Math.min(b.height, innerHeight * 0.7)) / 2), to = aim(b);
  let raf = 0, last = null, tries = 0; const stop = () => { cancelAnimationFrame(raf); clearTimeout(tries); busy.delete(stop) }; busy.add(stop);
  const glow = (article) => { const g = document.createElement('div'), end = () => { busy.delete(end); g.remove() }, q = article.getBoundingClientRect(); g.className = 'bd-comb-glow'; g.setAttribute('aria-hidden', 'true'); Object.assign(g.style, { left: q.left + scrollX + 'px', top: q.top + scrollY + 'px', width: q.width + 'px', height: q.height + 'px' }); document.body.append(g); busy.add(end); g.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 2200 }).onfinish = end };
  const there = (n = 0) => { const a = find(q); if (a) { stop(); if (!article) scrollTo(0, aim(a.getBoundingClientRect())); return glow(a) } if (n > 20) { stop(); return location.assign(q.u) } tries = setTimeout(() => there(n + 1), 100) };
  if (motion.matches) { scrollTo(0, to); return there() }
  const span = Math.min(1100, 380 + Math.abs(to - from) * 0.25);
  const step = (now) => { if (last !== null && Math.abs(scrollY - last) > 3 && article) return stop(); const k = Math.min(1, (now - t0) / span); scrollTo(0, from + (to - from) * (1 - (1 - k) ** 3)); last = scrollY; if (k < 1) raf = requestAnimationFrame(step); else there() }; raf = requestAnimationFrame(step);
}

// ---- bees with somewhere to be --------------------------------------------------------------------------------
const air = document.createElement('div'); air.setAttribute('aria-hidden', 'true'); air.className = 'bd-comb-air';
/** One bee flies home from where it is now, lands on its cell, walks about on it, and goes in. */
function fly(part, size, home, { density = 1, side = 1, scale = 1 } = {}) {
  const b = part.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2; if (!b.width) return part.remove();
  if (!air.isConnected) document.documentElement.append(air); part.getAnimations().forEach((a) => a.cancel()); air.append(part); part.style.zIndex = '';
  const dx = home.x - x, dy = home.y - y, far = Math.hypot(dx, dy) || 1, bow = rand(-0.3, 0.3) * far, phase = rand(0, 6.28), want = (Math.sign(dx) || 1) * side, last = Math.min(1, (home.r * 1.5) / (size / density)), land = 0.74, frames = [];
  for (let j = 0; j <= 34; j++) { const t = j / 34, k = Math.min(1, t / land), e = k * k * (3 - 2 * k), up = Math.sin(Math.PI * e), w = Math.max(0, (t - land) / (1 - land)), px = x + dx * e - (dy / far) * bow * up + Math.sin(phase + t * 21) * 7 * (1 - e) + (w ? Math.sin(phase + w * 7) * home.r * 0.55 * (1 - w) : 0), py = y + dy * e + (dx / far) * bow * up + Math.cos(phase + t * 17) * 8 * (1 - e) + (w ? Math.cos(phase + w * 5) * home.r * 0.5 * (1 - w) : 0), z = (scale + (last - scale) * e) * (w > 0.75 ? 1 - (w - 0.75) * 3 : 1) / density, at = (turn) => ({ offset: t, transform: `translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0) rotate(${(Math.sin(phase + t * 13) * (w ? 40 : 9)).toFixed(1)}deg) scale(${(z * turn).toFixed(4)},${z.toFixed(4)})` }); /* she turns round at once: never edge on, like paper */ if (j === 3) frames.push(at(1)); frames.push(at(j < 3 ? 1 : want)) }
  const end = () => { busy.delete(end); part.remove() }; busy.add(end); const span = 780 + far * 0.55 + rand(0, 420), a = part.animate(frames, { duration: span, fill: 'both' }); a.onfinish = end; setTimeout(() => comb.fill(home.post), span * land);
}
function oneBee(size, side) { const part = document.createElement('div'); part.style.cssText = `position:absolute;left:${-size / 2}px;top:${-size / 2}px;width:${size}px;height:${size}px`; bee(part, size, side, 1, Infinity); if (!air.isConnected) document.documentElement.append(air); air.append(part); return part }
/** She comes out, looks at the advert, and goes back in. */
function peek(o) {
  if (!o || motion.matches) return; const part = oneBee(34, 1), end = () => { busy.delete(end); part.remove() }, at = (dx, dy, z, r = 0, f = 1) => ({ transform: `translate(${o.x + dx}px,${o.y + dy}px) rotate(${r}deg) scale(${z * f},${z})` }); busy.add(end);
  part.animate([{ ...at(0, 0, 0), offset: 0 }, { ...at(6, -34, 1, -8), offset: 0.16 }, { ...at(12, -38, 1, 4), offset: 0.3 }, { ...at(10, -35, 1, 4), offset: 0.42 }, { ...at(9, -36, 1, 0, 0.5), offset: 0.445 }, { ...at(9, -36, 1, 0, -0.5), offset: 0.445 }, { ...at(8, -37, 1, -4, -1), offset: 0.47 }, { ...at(-4, -35, 1, 6, -1), offset: 0.62 }, { ...at(-2, -38, 1, 0, -1), offset: 0.72 }, { ...at(0, -36, 1, 0, -0.5), offset: 0.745 }, { ...at(0, -36, 1, 0, 0.5), offset: 0.745 }, { ...at(2, -34, 1, 0, 1), offset: 0.77 }, { ...at(0, -20, 0.8, 24), offset: 0.9 }, { ...at(0, 0, 0, 40), offset: 1 }], { duration: 2300, delay: 750, fill: 'both', easing: 'ease-in-out' }).onfinish = end;
}
/** A Like taken back: the honey goes, and one bee keeps the pointer company for a while. She would like to know why. */
let asking = null;
function regret(button, e, o = startPoint(button), article = button.closest(post)) {
  const u = article && about(article)?.u, q = u && comb.posts.find((v) => v?.u === u), home = q && comb.target(q); if (q) comb.drop(q); if (!o || motion.matches || (article && advert(article))) return;
  asking?.(); const part = oneBee(40, 1), t0 = performance.now(); let raf = 0, x = o.x, y = o.y, vx = 60, vy = -160, before = t0, mx = e.clientX || o.x, my = e.clientY || o.y, face = 1;
  const move = (v) => { mx = v.clientX; my = v.clientY }, end = () => { cancelAnimationFrame(raf); removeEventListener('pointermove', move, true); busy.delete(leave); if (asking === leave) asking = null }, leave = () => { end(); part.remove() }; asking = leave; busy.add(leave); addEventListener('pointermove', move, { capture: true, passive: true });
  const step = (now) => { const t = (now - t0) / 1000, dt = Math.min(0.033, (now - before) / 1000); before = now;
    // she stays at arm's length, comes in close every now and then, and always looks at you
    const near = 0.5 + 0.5 * Math.sin(t * 2.1 - 1), tx = Math.min(innerWidth - 30, mx + 74 - 30 * near), ty = Math.max(30, my - 46 + 22 * near + Math.sin(t * 6.3) * 6); vx += ((tx - x) * 46 - vx * 8.5) * dt; vy += ((ty - y) * 46 - vy * 8.5) * dt; x += vx * dt; y += vy * dt; face += ((x > mx ? -1 : 1) - face) * Math.min(1, dt * 9);
    part.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(Math.sin(t * 9) * 5 + Math.max(-14, Math.min(14, vy * 0.03)) * face).toFixed(1)}deg) scale(${((face < 0 ? -1 : 1) * Math.max(0.5, Math.abs(face)) * Math.min(1, t * 5)).toFixed(3)},${Math.min(1, t * 5).toFixed(3)})`;
    if (t > 7.5) { end(); return home ? fly(part, 40, home) : part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: 'forwards' }).finished.then(() => part.remove(), () => part.remove()) } raf = requestAnimationFrame(step) }; raf = requestAnimationFrame(step);
}

let pending;
function cancelShortcut() {
  if (!pending) return;
  pending.observer.disconnect();
  clearTimeout(pending.timeout);
  pending = null;
}
function click(e) {
  if (e.button !== 0 || e.defaultPrevented) return;
  const button = e.composedPath().find((node) => node instanceof Element && node.matches(like + ', ' + liked));
  if (!button) return;
  if (button.matches(liked)) return regret(button, e);
  if (!available(button)) return;
  cancelShortcut();
  release(button, startPoint(button));
}
/** What a Like does. An advert gets no bees and no honey: one of them has a look, and goes back in. */
function release(button, origin, article = button.closest(post)) {
  if (article && advert(article)) return peek(origin);
  const slot = article && comb.add(article);
  burst(origin, slot);
  if (slot && motion.matches) comb.fill(slot);
}
// Enter, Space and taps already dispatch a click. X's L shortcut can update
// the focused row directly. Watch just that row and only for this keystroke.
function shortcut(e) {
  if (pending && e.isTrusted && !e.repeat) cancelShortcut();
  if (
    !e.isTrusted ||
    e.repeat ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    e.defaultPrevented ||
    e.key.toLowerCase() !== 'l' ||
    !(e.target instanceof Element) ||
    e.target.isContentEditable ||
    e.target.closest('input, textarea, select, [role="textbox"]')
  )
    return;
  const article = e.target.closest(post);
  if (!article) return;
  const mine = (q) => [...article.querySelectorAll(q)].find((node) => node.closest(post) === article);
  const back = mine(liked), button = back ?? mine(like);
  if (!button || (!back && !available(button))) return;
  const point = startPoint(button);
  if (!point) return;
  const controls = button.closest('[role="group"]');
  const group = controls && article.contains(controls) ? controls : article;
  const observer = new MutationObserver(() => {
    if (!article.isConnected) return cancelShortcut();
    if (!mine(back ? like : liked)) return;
    cancelShortcut();
    if (back) regret(back, {}, point, article);
    else release(button, point, article);
  });
  observer.observe(group, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-testid', 'data-engagement-action', 'aria-pressed'],
  });
  pending = { observer, timeout: setTimeout(cancelShortcut, 650) };
}
function clear() {
  cancelShortcut();
  cancelAnimationFrame(scrollFrame);
  scrollFrame = 0;
  for (const layer of live.keys()) remove(layer);
  for (const end of [...busy]) end();
}
document.addEventListener('click', click, { capture: true, passive: true });
document.addEventListener('keydown', shortcut, { capture: true, passive: true });
document.addEventListener('scroll', align, { capture: true, passive: true });
document.addEventListener('visibilitychange', clear);
window.addEventListener('resize', clear);
window.addEventListener('pagehide', clear);
motion.addEventListener('change', clear);

const frame = new MutationObserver(() => {
  if ((!comb.button?.isConnected || comb.menu?.isConnected === false) && comb.posts.length) settle();
  if (comb.box && !peeked) peeked = requestAnimationFrame(() => { peeked = 0; comb.cover() });
});
/** X's menu can scroll by itself in a very low window, and the comb goes with its button. */
const scrolled = (e) => { if (comb.box && e.target instanceof Element && e.target.contains(comb.button)) settle() };
document.addEventListener('scroll', scrolled, { capture: true, passive: true });
window.addEventListener('resize', settle);
frame.observe(document.body, { childList: true, subtree: true });
comb.load();
comb.draw();
onCleanup(() => {
  document.removeEventListener('click', click, true);
  document.removeEventListener('keydown', shortcut, true);
  document.removeEventListener('scroll', align, true);
  document.removeEventListener('visibilitychange', clear);
  window.removeEventListener('resize', clear);
  window.removeEventListener('pagehide', clear);
  motion.removeEventListener('change', clear);
  window.removeEventListener('resize', settle);
  clearTimeout(soon); soon = 0;
  document.removeEventListener('scroll', scrolled, true);
  cancelAnimationFrame(peeked); clearTimeout(comb.later);
  frame.disconnect();
  sizes.disconnect();
  for (const a of comb.slides) a.cancel();
  comb.squeeze(0);
  clear();
  comb.box?.remove();
  comb.box = null;
  air.remove();
});
