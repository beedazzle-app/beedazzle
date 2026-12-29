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
  description: 'AI the change uses by itself while it runs, for judging or rewriting words on the page (posts, comments, headlines) when CSS or a word list can\'t. js then calls await askAI(name, text). Leave out when revising to keep what the change has; [] removes it.',
  items: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'What js calls it, e.g. "verdict".' },
      does: { type: 'string', enum: ['sort', 'write'], description: 'sort: answer with one of labels. write: answer with a short text.' },
      instructions: { type: 'string', description: 'What to do with one piece of text, with two or three examples, and when to leave it as it is. Up to 1500 characters.' },
      labels: { type: 'array', items: { type: 'string' }, maxItems: AI_LIMITS.labels, description: 'For sort: 2 to 20 answers, with one for everything else.' },
      max_words: { type: 'integer', minimum: 1, maximum: AI_LIMITS.words, description: 'For write: the longest answer. Default 30.' },
    },
    required: ['name', 'does', 'instructions'],
    additionalProperties: false,
  },
};

/** How to use it well, for the agents that build changes. */
export const AI_GUIDE = `AI inside a change: when it must understand words on the page (spot bragging posts, turn a post into one plain line), give save_mod \`ai\` and call it from js. For anything CSS, selectors or a short word list can do, don't: that is instant and free.
- const answer = await askAI('name', text) gives a label (sort) or a short plain text (write), or null. On null leave the page as it is: the user hasn't allowed it, isn't signed in, their month's answers are used up, or there was nothing to say. It never throws.
- A line with a voice (funny, blunt, kind) comes from its instructions: say where the line comes from ("the dull detail they left out"), give five or more examples of a text and its answer, and one bad answer with why it is bad.
- One call per piece of text, only the words needed (up to 3000 characters), never whole pages, private messages, passwords or payment details. Same text, same answer: repeats are free, so calling again after the site re-renders is fine.
- An answer takes a second or two. Ask before the text is read, with an IntersectionObserver whose rootMargin is about 1500px, keep the original on screen until the answer lands, and swap it without moving the page.
- Mark what you handled, keep the original for onCleanup, and put answers in with textContent, never innerHTML.
- The user is asked once, in a BeeDazzle window, before the first text is sent; tell them so in your reply.`;
