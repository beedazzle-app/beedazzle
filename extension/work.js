// The working screen as data: what the AI is doing, in the words, cat and color people see, and how far the
// change it writes has got. No chrome.* and no DOM: the panel, the background and the BeeDazzle app's window
// use this same file, and test/work.test.mjs runs it in Node.

/** Everything the card can show. `cat`: a picture in cats/; `block`: the card's color; `once`: plays once, for as long as the story in
 *  its picture takes (in ms), so that the confetti has flown and the flag is out before the card goes. */
export const PHASES = {
  thinking: { cat: 'work-thinking', words: 'Thinking', block: 'lilac' },
  reading: { cat: 'work-reading', words: 'Reading the page', block: 'sky' },
  searching: { cat: 'work-searching', words: 'Looking closer', block: 'leaf' },
  making: { cat: 'work-painting', words: 'Making your change', block: 'rose' },
  trying: { cat: 'work-computer', words: 'Trying it out', block: 'dusk' },
  looking: { cat: 'work-camera', words: 'Checking how it looks', block: 'sky' },
  writing: { cat: 'work-writing', words: 'Writing back', block: 'honey' },
  message: { cat: 'work-message', words: 'Got it', block: 'honey', once: 4900 },
  stopped: { cat: 'work-stopped', words: 'Stopped', block: 'stone', once: 4700 },
  done: { cat: 'work-done', words: 'Done', block: 'leaf', once: 6200 },
};
const COFFEE = 'work-coffee';
const THINKERS = ['work-thinking', 'work-building', 'work-ideas', COFFEE]; // thinking takes the longest: one after the other
export const CATS = [...new Set([...Object.values(PHASES).map((p) => p.cat), ...THINKERS, 'work-needs-you'])];

const TOOLS = {
  get_page: 'reading', list_mods: 'reading', console_log: 'reading', network_log: 'reading',
  query_page: 'searching', find: 'searching', save_mod: 'making', screenshot: 'looking',
};
/** The phase a step belongs to; for save_mod with the half of the change that is being written. */
export function phaseOf(tool, input) {
  const phase = Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : 'trying';
  return { phase, ...(phase === 'making' ? { part: input && Object.keys(input).at(-1) === 'js' ? 'js' : 'css' } : {}) };
}
export const wordsOf = (phase, name) => (phase === 'making' && name ? `Making “${name}”` : PHASES[phase].words);

// A title of what the model is thinking about, as people may read it: nothing that looks like code or speaks of it.
const CODE = /[{}<>#;=()[\]_/\\`]|(?:^|\s)\.\w|\b(?:selectors?|dom|json|css|tools?|schemas?)\b/i;
/** The title in a line of thinking, without its full stop, or '' for one to leave out. */
export function titleOf(line) {
  // “the heart-pattern CSS for the page”: the same without the word.
  const text = String(line ?? '').replace(/\bCSS (?=[a-z])/g, '').replace(/\s+/g, ' ').trim().replace(/^[a-z]/, (c) => c.toUpperCase());
  return text.length > 160 || CODE.test(text) ? '' : text.replace(/\.+$/, '');
}

// ---------- reading what is only half there ----------

/** The value in JSON that may stop anywhere. A string that isn't finished counts as far as it got; a key, number or word that isn't is left out. */
export function parseSoFar(text) {
  let i = 0;
  const NONE = Symbol('nothing yet');
  const space = () => { while (i < text.length && ' \t\r\n'.includes(text[i])) i++; };
  // `whole`: whether its closing quote was there.
  function string() {
    let out = '', from = ++i;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === '"') return { value: out + text.slice(from, i++), whole: true };
      if (c !== '\\') continue;
      out += text.slice(from, i);
      const size = text[i + 1] === 'u' ? 6 : 2;
      if (i + size > text.length) { from = i = text.length; break; }
      try { out += JSON.parse(`"${text.slice(i, i + size)}"`); } catch {}
      i += size - 1;
      from = i + 1;
    }
    // Half of a character that takes two (an emoji) waits for the other half.
    return { value: (out + text.slice(from)).replace(/[\ud800-\udbff]$/, ''), whole: false };
  }
  function value() {
    space();
    const c = text[i];
    if (c === undefined) return NONE;
    if (c === '"') return string().value;
    if (c === '{') {
      const out = {};
      for (i++; ;) {
        space();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return out; }
        if (text[i] !== '"') { i = text.length; return out; }
        const key = string();
        space();
        if (!key.whole || text[i] !== ':') { i = text.length; return out; }
        i++;
        const v = value();
        if (v === NONE) return out;
        Object.defineProperty(out, key.value, { value: v, enumerable: true, configurable: true, writable: true });
      }
    }
    if (c === '[') {
      const out = [];
      for (i++; ;) {
        space();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return out; }
        const v = value();
        if (v === NONE) return out;
        out.push(v);
      }
    }
    const word = /[^\s,\]}]*/y;
    word.lastIndex = i;
    const [found] = word.exec(text);
    i += found.length;
    if (i >= text.length || !found) { i = text.length; return NONE; } // more of it may come
    try { return JSON.parse(found); } catch { return NONE; }
  }
  const v = value();
  return v === NONE ? undefined : v;
}

/**
 * The finished blocks at the top of a sheet that may stop anywhere: { text, at (an at-rule's name, or ''), body }.
 * Braces in strings, comments and addresses don't count, and an @media is finished when it closes.
 */
export function blocksOf(css) {
  const blocks = [];
  let depth = 0, start = 0, open = -1;
  const end = (to, body) => {
    const text = css.slice(start, to).trim();
    start = to;
    if (text) blocks.push({ text, at: /^@([\w-]+)/.exec(text.replace(/^(?:\s|\/\*[^]*?\*\/)+/, ''))?.[1].toLowerCase() ?? '', body });
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '\\') i++;
    else if (c === '/' && css[i + 1] === '*') {
      const to = css.indexOf('*/', i + 2);
      if (to < 0) break;
      i = to + 1;
    } else if (c === '"' || c === "'") {
      for (i++; i < css.length && css[i] !== c && css[i] !== '\n'; i++) if (css[i] === '\\') i++;
    } else if (c === '(' && /(?:^|[^\w-])url$/i.test(css.slice(Math.max(0, i - 4), i)) && !/^\s*["']/.test(css.slice(i + 1, i + 40))) {
      for (i++; i < css.length && css[i] !== ')'; i++) if (css[i] === '\\') i++;
    } else if (c === '{') {
      if (!depth++) open = i + 1;
    } else if (c === '}' && depth) {
      if (!--depth) end(i + 1, css.slice(open, i));
    } else if (c === ';' && !depth) end(i + 1, '');
  }
  return blocks;
}

// CSS's own color names, as far as a rule's first color goes.
const NAMES = new Set('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(' '));
const HONEY = '#ffd739', SKY = '#b1cff5';
const COLORED = /^--|color|background|border|outline|shadow|fill|stroke|decoration|filter|image/i;
const COLOR = /var\(\s*(--[\w-]+)|#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([\w\s.,%/+-]*\)|(?<![\w-])[a-z]+(?![\w(-])/gi;

// The first color a finished rule sets, or ''. `vars`: the colors named so far (--pink), which it adds to.
function colorOf(body, vars) {
  const plain = body.replace(/\/\*[^]*?\*\//g, ' ').replace(/"(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*'|url\([^)]*\)/gi, ' ');
  let first = '';
  for (const [, prop, value] of plain.matchAll(/([\w-]+)\s*:([^;{}]+)(?=[;}]|$)/g)) {
    if (!COLORED.test(prop)) continue;
    let color = '';
    for (const [found, name] of value.matchAll(COLOR)) {
      color = name ? vars.get(name) ?? '' : /^[a-z]+$/i.test(found) && !NAMES.has(found.toLowerCase()) ? '' : found;
      if (color) break;
    }
    if (!color) continue;
    if (prop.startsWith('--')) vars.set(prop, color);
    first ||= color;
  }
  return first;
}

const GROUPS = new Set(['media', 'supports', 'container', 'layer', 'scope', 'starting-style', 'document']);
function cellsOf(blocks, vars) {
  return blocks.flatMap((b) => {
    if (GROUPS.has(b.at)) return cellsOf(blocksOf(b.body), vars);
    return b.text.endsWith('}') ? [colorOf(b.body, vars) || HONEY] : []; // an @import or @layer line is no rule
  });
}

const JS_CELL = 240; // characters of JavaScript in one cell
const THOUGHT_CELL = 100; // estimated tokens of thinking in one empty cell
/**
 * How far a change has got, from a save_mod input that may stop anywhere: { name, css: finished blocks, cells: one
 * color for each finished rule and each 240 characters of JavaScript, part: what is being written now }.
 */
export function written(input) {
  const given = input && typeof input === 'object' ? input : {}, keys = Object.keys(given);
  const css = typeof given.css === 'string' ? blocksOf(given.css) : [];
  const cells = (key) => (key === 'css' ? cellsOf(css, new Map())
    : key === 'js' && typeof given.js === 'string' ? Array(Math.floor(given.js.length / JS_CELL)).fill(SKY) : []);
  return {
    // The name is whole once something follows it.
    name: typeof given.name === 'string' && keys.at(-1) !== 'name' ? given.name.trim().slice(0, 200) : '',
    css: css.map((b) => b.text),
    matches: Array.isArray(given.matches) && keys.at(-1) !== 'matches' ? given.matches : null, // once they are whole
    cells: keys.flatMap(cells), // in the order they were written, so that a cell keeps its place
    part: phaseOf('save_mod', given).part,
  };
}

/** Tells about a step while the model writes it, at most four times a second: `add` its pieces, then `end`. */
export function writer(name, onEvent, now = Date.now) {
  let text = '', told = -Infinity, waiting = false;
  const tell = () => {
    told = now();
    waiting = false;
    onEvent({ type: 'writing', name, input: parseSoFar(text) ?? {} });
  };
  return {
    add(piece) {
      if (!piece) return;
      text += piece;
      waiting = true;
      if (now() - told >= 250) tell();
    },
    end() { if (waiting) tell(); },
  };
}

// ---------- a request, from its first moment to its last ----------

export const CELLS = 32; // how many the comb has room for; after that the oldest are painted over
/** The comb's cells that thinking has built, still empty: one for each 100 estimated tokens. */
export const emptyCells = (tokens) => Math.min(CELLS, Math.floor(tokens / THOUGHT_CELL));

/**
 * What is kept of a request while it runs (session storage, `work:<chat>`). `cells`: the last of the `count` that are
 * written; `thought`: estimated tokens of thinking; `said`: messages sent into it; `saves`: changes saved.
 */
export const startWork = (now, phase = 'reading') => ({ phase, part: 'css', name: '', title: '', thought: 0, cells: [], count: 0, steps: 0, answer: '', answerAt: 0, said: 0, saves: 0, started: now });

/** That, after one more event (agent.js onEvent, or a step of an agent in the app). */
export function workAfter(w, ev, now) {
  switch (ev.type) {
    case 'began': // the model's first sign of life
      return w.phase === 'reading' ? { ...w, phase: 'thinking' } : w;
    case 'thinking': {
      const title = titleOf(ev.title) || w.title, thought = w.thought + (ev.tokens > 0 ? ev.tokens : 0);
      return title === w.title && thought === w.thought ? w : { ...w, title, thought };
    }
    case 'writing': {
      const at = { ...w, ...phaseOf(ev.name, ev.input), answer: '', answerAt: 0 };
      if (ev.name !== 'save_mod') return at;
      const { name, cells, part } = written(ev.input);
      return { ...at, name, part, cells: cells.slice(-CELLS), count: cells.length };
    }
    case 'tool':
      return { ...w, ...phaseOf(ev.name, ev.input), ...(ev.name === 'save_mod' && ev.input?.name ? { name: String(ev.input.name).trim().slice(0, 200) } : {}), steps: w.steps + 1, answer: '', answerAt: 0 };
    case 'tool_result':
      return { ...w, phase: 'thinking', title: '', saves: w.saves + (ev.name === 'save_mod' && !ev.isError ? 1 : 0) };
    case 'text':
      return { ...w, phase: 'writing', answer: w.answer + ev.delta, answerAt: w.answerAt || now };
    case 'answered': // it is in the chat now, and the request goes on with a message
      return { ...w, phase: 'thinking', title: '', answer: '', answerAt: 0 };
    case 'done': // it did what was asked
      return { ...w, ok: true };
    case 'message':
      return { ...w, said: w.said + 1 };
    case 'again': // what was half written is gone: a message changed it
      return { ...w, phase: 'thinking', title: '', name: '', cells: [], count: 0, answer: '', answerAt: 0 };
    default:
      return w;
  }
}

// ---------- what is on screen, and for how long ----------

const LEAST = 1500; // a phase stays at least this long, also when the steps go faster
const TURN = 10000; // thinking: this long for each of its cats
const LONG = 12000, LONG_FOR = 10000, LONG_EVERY = 20000; // another phase for long: a coffee now and then, down to the last drop

/**
 * What to show now. `shown`: what this gave the last time (null at first); `want`: { phase, part }, which may be a
 * phase that plays once. Gives { phase, part, cat, block, since, n }: `n` goes up each time a cat starts anew.
 */
export function showing(shown, want, now) {
  const next = PHASES[want.phase], was = shown && PHASES[shown.phase];
  const part = want.phase === 'making' ? want.part ?? 'css' : '';
  const same = shown?.phase === want.phase && shown.part === part;
  const held = shown && now - (shown.partSince ?? shown.since) < (was.once ?? LEAST);
  let s = shown;
  if (!shown || (!same && (next.once || !held)) || (same && next.once && want.again)) {
    const newPart = shown?.phase === want.phase && !next.once;
    s = { phase: want.phase, part, block: next.block, since: newPart ? shown.since : now, partSince: now, n: shown?.n ?? 0, cat: shown?.cat ?? '' };
  }
  const p = PHASES[s.phase], late = now - s.since - LONG;
  const cat = s.phase === 'thinking' ? THINKERS[Math.floor((now - s.since) / TURN) % THINKERS.length] : !p.once && late >= 0 && late % LONG_EVERY < LONG_FOR ? COFFEE : s.phase === 'making' && s.part === 'js' ? 'work-computer' : p.cat;
  return s === shown && cat === shown.cat ? shown : { ...s, cat, n: s.n + 1 };
}

/** The cat that most likely comes after the one on screen, to have it ready; '' after an ending. */
export function nextCat({ phase, cat }) {
  if (phase === 'done' || phase === 'stopped') return '';
  if (phase === 'thinking') return THINKERS[(THINKERS.indexOf(cat) + 1) % THINKERS.length];
  return 'work-thinking';
}
