// How a chat with BeeDazzle AI reads in the window: plain words, no money and no machinery (the Usage page has
// the costs). Claude Code's and Codex's chats keep their costs, tool names and code. No DOM here, so
// test/beedazzle-window.test.mjs can check it.
export const isBeeDazzleAI = handoff => handoff?.agent === 'BeeDazzle AI';

/** A step of its work with only what people read: what it did, how long it took, whether it worked, and its pictures. */
export const plainStep = ({ what, note, ok, ms, at, shots }) => ({ what, note, ok, ms, at, shots, ...(ok === false && !note ? { failed: true } : {}) });

/** What the agents' own work in a chat would have cost: BeeDazzle AI's requests aren't part of it. */
export const agentUsage = messages => messages.filter(m => m.role === 'work' && m.usage?.tokens && !m.usage.credits && !isBeeDazzleAI(m.handoff)).map(m => m.usage);

/**
 * The buttons under a request it refused, the main one first. Used-up credits: the plans while they are on sale, then
 * a key of their own. Today's limit ('own-key'): only the key, since no plan lifts it.
 */
export function offersFor(action, { signedIn = false, plans = false } = {}) {
  const key = { text: 'Add your own key', command: 'open-add-key' };
  if (action === 'sign-in') return signedIn ? [] : [{ text: 'Sign in', command: 'account-link' }];
  if (action === 'add-key') return plans ? [{ text: 'See plans', command: 'open-plans' }, key] : [key];
  return action === 'own-key' ? [key] : [];
}

/** The credits beside the text box: only when they run low or are gone, and not right under a refusal that says so. */
export const creditsNote = (credits, lastAction) => credits?.low || (credits?.out && lastAction !== 'add-key') ? credits.text : '';
