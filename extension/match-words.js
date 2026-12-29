// What the install window (hub-install.js) and the AI window (ai-allow.js) say about a change, in plain words.

// A match pattern in plain words; `wide` when it covers every website.
export function describeMatch(pattern) {
  if (pattern === '<all_urls>') return { text: 'every website', wide: true };
  const m = /^(\*|https?|file|ftp):\/\/([^/]*)(\/.*)$/.exec(pattern);
  if (!m) return { text: pattern };
  const [, scheme, host, path] = m;
  if (scheme === 'file') return { text: 'files you open from this computer', wide: true };
  if (host === '*') return { text: 'every website', wide: true };
  const sub = host.startsWith('*.');
  const where = sub ? `${host.slice(2)} and its subdomains` : host;
  const stem = path.slice(0, -1);
  let text;
  if (path === '/*') text = `every page on ${where}`;
  else if (path.endsWith('*') && !stem.includes('*')) text = `pages on ${where} starting with ${stem}`;
  else if (!path.includes('*')) text = `only ${host}${path}`;
  else text = `pages on ${where} like ${path}`;
  if (scheme === 'http') text += ' (unencrypted http only)';
  return { text };
}

/** One of a change's AI instructions (ai-jobs.mjs): what comes back from it. */
export const describeAsk = (job) => (job.does === 'sort' ? `Pick one: ${job.labels.join(', ')}` : `Write up to ${job.max_words} ${job.max_words === 1 ? 'word' : 'words'}`);
