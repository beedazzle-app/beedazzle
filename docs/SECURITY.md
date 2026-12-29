# Security model

What the Chrome extension and the desktop app may do, and what keeps them to it. Found a problem? Write to
support@beedazzle.app, please not in a public issue.

## In the browser
- Changes run as Chrome user scripts in an isolated world unless an agent asks for the page's world.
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

## Mods from the hub in the BeeDazzle app
- Nothing from the hub changes an app without a yes in BeeDazzle's own window. The confirm shows the mod, its author and
  version, the app it changes, every file it installs and, when it runs code, that code can read what the app shows and
  act as the person. Updates use the same confirm with what changes; they are never installed by themselves.
- A `beedazzle://install` link (any web page can open one, after the browser asks) only names a mod and a version. The app
  fetches the code from BeeDazzle's hub, checks it against the version's sha256 (and the link's or the queue entry's
  sha), and installs exactly the files it showed. Links are parsed strictly; at most five mods wait at once.
- The website's "Send to my BeeDazzle app" is a queue entry for the signed-in account, read with the computer's desktop
  token. Desktop tokens can read and settle that queue, count an install and create a draft; they can't publish anything:
  "Share publicly" makes a draft that the person checks and publishes on beedazzle.app while signed in there.
- A mod BeeDazzle takes down from the hub (`removed`) is turned off in the app the next time it checks (every 6 hours).
- Installed mods are ordinary saved changes: they show with a switch, Undo takes them back, and the app on disk is never
  modified. A Windows app's native mod (`native.js`) runs inside that app while it runs, like an agent's native change.
