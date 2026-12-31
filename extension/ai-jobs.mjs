// What a change may ask AI to do while it runs. A change (mod) can carry up to five instructions in `ai`:
//   { name: 'verdict', does: 'write', instructions: 'Say what this post means in one dry line.', max_words: 12 }
//   { name: 'kind', does: 'sort', instructions: 'What is this post doing?', labels: ['bragging', 'hiring', 'other'] }
// and its JavaScript calls `await askAI('verdict', text)`. The page's code sends only the text: the
// instructions come from the saved change, so nobody can use it as a chatbot from a page.
//
// This file is the same, byte for byte, in the BeeDazzle extension (extension/ai-jobs.mjs) and in the API.
export const AI_LIMITS = { jobs: 5, instructions: 1500, labels: 20, label: 40, words: 60, defaultWords: 30, text: 3000, texts: 10 };

const NAME = /^[a-z][A-Za-z0-9_]{0,30}$/;
const FIELDS = new Set(['name', 'does', 'instructions', 'labels', 'max_words']);
const oneLine = (v) => v.replace(/\s+/g, ' ').trim();

/**
 * Checks a change's `ai` list. → { ai } with only the known fields in a fixed order (null when there are
 * none), or { ai: null, error } with what is wrong, for the agent or the author.
 */
export function cleanAi(list) {
  const no = (error) => ({ ai: null, error });
  if (list == null) return { ai: null };
  if (!Array.isArray(list)) return no('ai must be a list of instructions.');
  if (!list.length) return { ai: null };
  if (list.length > AI_LIMITS.jobs) return no(`A change can have up to ${AI_LIMITS.jobs} AI instructions.`);
  const out = [];
  for (const job of list) {
    if (!job || typeof job !== 'object' || Array.isArray(job)) return no('Each AI instruction is an object with name, does and instructions.');
    const extra = Object.keys(job).find((k) => !FIELDS.has(k));
    if (extra) return no(`"${extra.slice(0, 40)}" isn't part of an AI instruction. Use name, does, instructions, labels (sort) or max_words (write).`);
    if (typeof job.name !== 'string' || !NAME.test(job.name)) return no('An AI instruction\'s name starts with a small letter and has only letters, numbers and _ (up to 31).');
    if (out.some((j) => j.name === job.name)) return no(`Two AI instructions are named "${job.name}".`);
    if (job.does !== 'sort' && job.does !== 'write') return no(`"${job.name}" must say does: "sort" (pick a label) or "write" (write a short text).`);
    const instructions = typeof job.instructions === 'string' ? job.instructions.trim() : '';
    if (!instructions) return no(`"${job.name}" has no instructions.`);
    if (instructions.length > AI_LIMITS.instructions) return no(`"${job.name}" has ${instructions.length} characters of instructions; the most is ${AI_LIMITS.instructions}.`);
    if (job.does === 'sort') {
      if (job.max_words != null) return no(`"${job.name}" sorts, so it takes labels, not max_words.`);
      if (!Array.isArray(job.labels) || !job.labels.every((l) => typeof l === 'string')) return no(`"${job.name}" sorts, so it needs labels: a list of the answers it can give.`);
      const labels = job.labels.map(oneLine);
      if (labels.length < 2 || labels.length > AI_LIMITS.labels) return no(`"${job.name}" needs 2 to ${AI_LIMITS.labels} labels.`);
      if (labels.some((l) => !l || l.length > AI_LIMITS.label)) return no(`Each label of "${job.name}" is 1 to ${AI_LIMITS.label} characters.`);
      if (new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) return no(`"${job.name}" has the same label twice.`);
      out.push({ name: job.name, does: 'sort', instructions, labels });
    } else {
      if (job.labels != null) return no(`"${job.name}" writes, so it takes max_words, not labels.`);
      const words = job.max_words ?? AI_LIMITS.defaultWords;
      if (!Number.isInteger(words) || words < 1 || words > AI_LIMITS.words) return no(`max_words of "${job.name}" is a whole number from 1 to ${AI_LIMITS.words}.`);
      out.push({ name: job.name, does: 'write', instructions, max_words: words });
    }
  }
  return { ai: out };
}

/** `ai` in the save_mod tool, for the agents that build changes. */
export const AI_SCHEMA = {
  type: 'array',
  maxItems: AI_LIMITS.jobs,
  description: 'AI the change uses while it runs, to judge or rewrite words on the page (posts, comments, headlines). js calls await askAI(name, text). Leave out when revising to keep what the change has; [] removes it.',
  items: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'What js calls it, e.g. "verdict".' },
      does: { type: 'string', enum: ['sort', 'write'], description: 'sort: answer with one of labels. write: answer with a short text.' },
      instructions: { type: 'string', description: 'What to do with one text, with examples, and when to leave it as it is. Up to 1500 characters.' },
      labels: { type: 'array', items: { type: 'string' }, maxItems: AI_LIMITS.labels, description: 'For sort: 2 to 20 answers, with one for everything else.' },
      max_words: { type: 'integer', minimum: 1, maximum: AI_LIMITS.words, description: 'For write: the longest answer. Default 30.' },
    },
    required: ['name', 'does', 'instructions'],
    additionalProperties: false,
  },
};

/** A whole change that uses AI, shown to the agents in AI_GUIDE. test/change-ai-example.test.mjs runs it. */
export const AI_EXAMPLE = {
  ai: [{ name: 'short', does: 'write', max_words: 15, instructions: 'Say what this review found in one plain line. "Day two. Snapped. NEVER again!!" -> It broke on the second day. Leave it as it is if already short.' }],
  css: '[data-bd-old] { display: none !important }',
  js: `const all = new Map();
const io = new IntersectionObserver((list) => list.forEach((e) => {
  if (e.isIntersecting) { io.unobserve(e.target); ask(e.target); }
}), { rootMargin: '1500px' });
async function ask(el) {
  const it = all.get(el);
  const answer = await askAI('short', it.text);
  if (!answer || all.get(el) !== it) return;
  const line = document.createElement('p');
  line.textContent = answer;
  el.after(line);
  el.setAttribute('data-bd-old', '');
  it.undo = () => { line.remove(); el.removeAttribute('data-bd-old'); };
}
function scan() {
  all.forEach((it, el) => { if (!el.isConnected) { it.undo?.(); all.delete(el); } });
  for (const el of document.querySelectorAll('.review-text')) {
    const text = el.textContent.trim();
    if (!text || all.get(el)?.text === text) continue;
    all.get(el)?.undo?.();
    all.set(el, { text });
    io.unobserve(el);
    io.observe(el);
  }
}
const mo = new MutationObserver(scan);
mo.observe(document.body, { childList: true, subtree: true });
scan();
onCleanup(() => { mo.disconnect(); io.disconnect(); all.forEach((it) => it.undo?.()); all.clear(); });`,
};

/** How to use it well, for the agents that build changes. */
export const AI_GUIDE = `AI inside a change: for requests that need the page's words understood. People don't say "AI" but "hide the drama" or "make the comments nicer". Give save_mod \`ai\` and call askAI from js.
- Hide, label or highlight by meaning, topic or tone: sort, with a label for the rest.
- Rewrite, translate, explain, make nicer or funnier: write. "Only rewrite the rude ones" is both, sort first.
- What CSS, a number or a named word settles ("over 100 points", "mentions Bitcoin") takes no ai: instant and free.
How:
- await askAI(name, text) gives the label, the new text or null (not allowed yet, used up, nothing to say). Until then, and on null, the page stays as it was: no spinner, empty label or gap.
- Send only a post's own words, one post a call, never private messages, passwords or payment details.
- Never await askAI in a loop: posts would wait in line.
- Keep track by the words' element, not a mark on the post: sites redraw posts, and the change runs again once allowed.
- Instructions say when to "leave it as it is": that gives null, not a word like NONE.
- A line you add, or a joke instead of a post, stays under 12 words, like its examples and max_words. A joke leaves death, illness, money trouble and a lost job alone, and its instructions say so. A rewrite may be as long as the text: max_words 60.
- A voice (funny, kind) needs where it comes from ("the dull detail they left out"), five or more examples of a text and its answer, and a bad one with why.
- In your reply, say to press Allow in BeeDazzle's window: nothing happens before.
A whole one (to hide or label, mark the post, add no line):
ai: ${JSON.stringify(AI_EXAMPLE.ai)}
css: ${AI_EXAMPLE.css}
js:
${AI_EXAMPLE.js}`;
