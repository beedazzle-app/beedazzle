#!/usr/bin/env node
// The Linux/Windows window on demo data, for designing it in a browser: no companion, no agent,
// nothing on this computer is read or changed. `npm run dev:window`, then open http://127.0.0.1:8797/start.
//   --port N     listen on N (default 8797)
//   --pair       start with a Chrome pairing request showing
//   --empty      a first run: no agent signed in, no changes yet
//   --ai S       a new person signed in to BeeDazzle AI: free, low, plan, or refused: credits, today, signed-out
//   --update S   the version badge: current, available, waiting, downloading, installing, failed, updated
//   --bee APP    the floating bee's box (/box, also /start?box) is for APP (default discord); `--bee list` shows its list
//                of open apps and websites (`--bee docked`: the same, as on Wayland)
//   --work S     one state of the working card: thinking, reading, searching, making, making:js, trying, looking, writing,
//                message, stopped, done, or needs-you; --agent claude, --name TEXT, --since SECONDS and --steps N change it
//   --play       a whole recorded request at real speed through the real agent loop, on the Websites row; with
//                --run 2 (the other recording), --quiet (no titles or counts), --lump (all of the writing at once),
//                --say TEXT (sent after 8 s; "blue instead" has an answer of its own), --speed N. Stop it in the window
//   --hub KIND   a mod from the hub waiting for a yes: install, update or problem
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createUiServer } from '../ui-server.mjs';
import { MockShell } from './mock-shell.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]) || 8797;

const bee = args.includes('--bee') ? args[args.indexOf('--bee') + 1] || 'discord' : 'discord';
const update = args.includes('--update') ? args[args.indexOf('--update') + 1] || 'current' : 'current';
const hub = args.includes('--hub') ? args[args.indexOf('--hub') + 1] || 'install' : '';
const ai = args.includes('--ai') ? args[args.indexOf('--ai') + 1] || 'free' : '';
const value = (name, or) => args.includes(name) ? args[args.indexOf(name) + 1] : or;
const work = value('--work', ''), play = args.includes('--play') ? { run: Number(value('--run', 1)), quiet: args.includes('--quiet'), lump: args.includes('--lump'), say: value('--say', ''), speed: Number(value('--speed', 1)) } : null;
const shell = new MockShell({ ai: ai || (play || work && value('--agent', 'beedazzle') === 'beedazzle' ? 'free' : ''), pairing: args.includes('--pair'), empty: args.includes('--empty'), bee, update, hub });
const ui = createUiServer({
  shell, uiDir: path.join(here, '..', 'ui'),
  assets: { icon: path.join(repo, 'desktop/assets/BeeDazzle.png'), beeCat: path.join(repo, 'extension/icons/cat-bee.png') },
  entry: '/start',
});
// The recorded request begins, and what plays once follows, when a window is there.
if (work || play) {
  const subscribe = shell.subscribe.bind(shell); let first = true;
  shell.subscribe = write => {
    if (first) { first = false; setTimeout(() => shell.show(play ? { play } : { work, agent: value('--agent', 'beedazzle'), app: value('--app', 'discord'), name: value('--name', undefined), since: Number(value('--since', 14)), steps: Number(value('--steps', 3)) }), 100); }
    return subscribe(write);
  };
}
await ui.listen(port);
console.log(`BeeDazzle window preview: http://127.0.0.1:${ui.port}/start (demo data; use 127.0.0.1, not localhost)`);
