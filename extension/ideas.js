// Things to ask for, shown in an empty chat. A site people know has its own; every one of them is a change that
// works without Chrome's Allow User Scripts (CSS alone), so the first one always lands.
const IDEAS = {
  'youtube.com': ['Hide Shorts', 'Hide the comments', 'Make thumbnails black and white'],
  'wikipedia.org': ['Make it dark and cozy', 'Make it pink and girly', 'Bigger text'],
  'reddit.com': ['Make the text bigger', 'Hide the sidebar', 'Make it dark and cozy'],
};
const ANY = ['Make it dark and cozy', 'Make the text bigger', 'Hide the clutter'];
export const ideasFor = (host) => IDEAS[Object.keys(IDEAS).find((d) => host === d || host.endsWith(`.${d}`))] || ANY;
