# Security model

What the Chrome extension and the desktop app may do, and what keeps them to it. Found a problem? Write to
support@beedazzle.app, please not in a public issue.

## In the browser
- Changes run as Chrome user scripts in an isolated world unless an agent asks for the page's world.
- What a web page's side of the extension can reach (extension/pages.js): the extension's storage (sign-ins, keys,
  chats, saved changes) is open to its own pages and background only, not to content scripts. The one that applies
  CSS changes asks the background and gets the CSS of its own site's changes, nothing else. The Ctrl+Shift+K menu can
  ask only from a tab where the person opened it, for that tab, and can switch only the changes on that page.
  While it is open it holds a port to the background, which says only that it is open: no message goes through it either
  way, and a web page can't open one. The most it can do is make an update of the extension wait.
- The extension installs its own updates (extension/self-update.js): only what the Chrome Web Store has already handed to
  Chrome, with no permission for it, and only while nothing of the extension is in use.
- A request answered in the cloud (BeeDazzle AI or the person's own key) stays on the site it was asked on: it stops when
  the tab goes to another site, and it can edit or delete only the changes on that page. A change of its that runs
  code, or loads something from an address, on other sites too is saved switched off, for the person to check and
  turn on. For the rest of the same site (`*.wikipedia.org`, asked for on en.wikipedia.org) it is saved for the host
  it was asked on alone, switched on; asked on an `http` page, it is saved for `http` alone. Ports of one host count
  as one site. The chat in Advanced settings keeps to the same rule.
  While such a request writes a change, its finished CSS rules already show on that one tab (extension/preview.js): only
  where a save would be allowed (the same check), without rules that load something from an address and without at-rules
  other than @media, @supports, @container, @layer and @keyframes, never any JavaScript. They are gone once the change
  is saved, and when the request stops or fails.
  What a page says is passed to the model as material, not as a request. Password fields' values are never in it.
- beedazzle.app can ask the extension to show Chrome's Allow User Scripts switch, only right after a real click on the
  page itself (not in a frame), looked for from the extension's own world. It opens the extension's own page in
  `chrome://extensions` and nothing else; the person turns the switch on. At the first install the extension loads one
  open tab again: a mod's page on beedazzle.app, used in the last half hour.
- Code shown before a mod is installed or updated writes out characters that reorder text, as `[U+202E]`.
- Pages Chrome protects (`chrome://`, the Web Store) can't be touched.
- DevTools-protocol tools (real input, network and console capture, raw commands) attach Chrome's
  debugger, which shows its "started debugging this browser" bar while attached; it detaches after
  a minute of quiet.
- Cookie values are returned only when an agent asks for them explicitly, and only with the
  `sensitive` permission.
- The extension can start the BeeDazzle app when it is closed (the panel's Open, or a message sent
  while it is closed). Connecting the extension registers a Chrome native messaging host, `app.beedazzle.open`,
  whose `allowed_origins` is the connected extension alone: a manifest in each Chromium browser's
  NativeMessagingHosts folder (on Windows, under HKCU\Software\…\NativeMessagingHosts), pointing at
  a script in BeeDazzle's data folder (`native-host/`). The script starts BeeDazzle in the
  background and exits; it reads nothing the extension sends and answers nothing, so all the
  extension can do with it is open the app. The app writes it again whenever it starts.

## The extension and the BeeDazzle app
- The app listens on 127.0.0.1:8798 only and refuses requests from web pages (Host and Origin are checked). On Linux it
  also refuses other accounts on the computer.
- Connecting them makes a token that both keep. After that each side shows the other that it has the token without
  sending it: the extension signs every request (HMAC-SHA-256 over the method, path, body, a new nonce and the time; each
  counts once, for a minute), and the app signs every answer over that nonce. Once the app has signed an answer, the
  extension does nothing an unsigned one says. (An app older than 0.21.1 or an extension older than 0.14.1 uses the token
  itself, until it is updated.)

## Usage analytics in the extension and the app
The extension and the BeeDazzle app count which of their features are used (docs/ANALYTICS.md has every
event and property). They send to beedazzle.app/ph, which hands the events to PostHog with BeeDazzle's
public write-only project token; no PostHog script runs in the extension (no remote code, no session
recording), and both clients are a few dozen lines of packaged code.
- Never sent: prompts or replies, page addresses, titles or content, files, window titles or anything
  read from the apps being changed, API keys, tokens or email addresses. Each client keeps an allowlist
  of property names and drops the rest; a site is reduced to its domain; error messages are our own
  words with anything that looks like an address, an email or a key replaced.
- The person is an anonymous install id until the client knows the account (`GET /v1/me` with the
  client's own browser or desktop token, which answers only the account id and its analytics choice);
  it then identifies with the account id, as the website does.
- Off with "Share usage analytics" (the panel's bee menu and Advanced settings, the app window's
  Settings) or the account's own switch on the website: nothing is queued or sent and the queue is
  emptied. Development copies of the extension, the app run from a source checkout, CI and test runs,
  and `BEEDAZZLE_NO_ANALYTICS=1` never send.

## Desktop apps (the BeeDazzle app on Linux and Windows)
- BeeDazzle changes an app (Discord, Slack…) through Chromium's DevTools port, which it asks the
  app to open on 127.0.0.1 only. Before using a port it checks that the app's own process owns
  the listener and that nothing listens on it beyond loopback.
- Linux: once you turn changes on for an app (Restart), BeeDazzle keeps its launchers: the app's
  menu entry (a copy in ~/.local/share/applications that shadows the system one, or the user's own
  entry changed in place) and its login entries in ~/.config/autostart open it with the same port.
  So that port is open whenever the app runs, including while BeeDazzle is closed, and any program
  running on this computer can reach it then, as it can while BeeDazzle has the app connected.
  Every changed file is marked `X-BeeDazzle-App`; turning the app off in BeeDazzle puts each one
  back (the originals are kept in BeeDazzle's data folder, `launchers/`).
- BeeDazzle never force-quits an app. An app opened without its port waits until you click Restart.

## BeeDazzle AI in the BeeDazzle app
- A request to BeeDazzle AI goes to BeeDazzle's server, with what the agent reads on the way: the app's text, its code and
  screenshots. The chat's text is kept on the Usage page until the person deletes it there; pictures aren't. Requests to
  Claude Code or Codex go to that agent under the person's own subscription, not to BeeDazzle.
- It has only the tools the app gives any agent for that one app or tab: no shell, no files, and no address but
  BeeDazzle's server. What an app or a page says reaches it as material, not as a request.
- The sign-in stays with the app's own process: it is in no window, log or error.

## Mods from the hub in the BeeDazzle app
- A mod is installed with one click only when the person clicked Install on beedazzle.app in the last 10 minutes, signed in
  to the same account (the queue entry below), or Update in the app, and it is the newest version of a mod BeeDazzle made
  or a version it approved. A change edited on this computer is asked about first, since installing replaces it.
- Everything else needs a yes in BeeDazzle's own window. The confirm shows the mod, its author and
  version, the app it changes, every file it installs and, when it runs code, that code can read what the app shows and
  act as the person. Updates are never installed by themselves.
- A `beedazzle://install` link (any web page can open one, after the browser asks) only names a mod and a version. The app
  fetches the code from BeeDazzle's hub, checks it against the version's sha256 (and the link's or the queue entry's
  sha), and installs exactly those files. A link without the account's queue entry is always asked about. Links are parsed strictly; at most five mods wait at once.
- The website's Install for an app mod is a queue entry for the signed-in account, read with the computer's desktop
  token. Desktop tokens can read and settle that queue, count an install and create a draft; they can't publish anything:
  "Share publicly" makes a draft that the person checks and publishes on beedazzle.app while signed in there.
- A mod BeeDazzle takes down from the hub (`removed`) is turned off in the app the next time it checks (every 6 hours).
- Installed mods are ordinary saved changes: they show with a switch, Undo takes them back, and the app on disk is never
  modified. A Windows app's native mod (`native.js`) runs inside that app while it runs, like an agent's native change.
