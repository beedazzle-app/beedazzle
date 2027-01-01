# BeeDazzle: the desktop app and the Chrome extension

Change any website or desktop app by asking. This public repo holds the BeeDazzle app (`desktop/`) and the Chrome
extension (`extension/`). The website, dashboard and API server behind https://beedazzle.app are in a private repo:
never put server code, deploy scripts, server addresses or anything from it here.

A Chrome extension (MV3) saves per-site CSS/JS "mods" as `chrome.userScripts` and gives AI agents control of the browser.
Agents reach it through BeeDazzle's API (https://api.beedazzle.app/mcp; the extension holds a WebSocket to it) or through
the app on the same computer. Names: `bd_` token prefixes, `beedazzle-*` runtime messages.

## Layout
- `extension/`: background.js (connection to the cloud or the local bridge, runs agent tools,
  keybind menu), self-update.js (installs an update of the extension that Chrome has ready, by reloading it, only while nothing of ours is going on: whatever a new feature
  keeps in memory or in session storage, and a reload would lose, needs a rule there and a line in test/self-update.test.mjs; work in progress is counted with its `hold` and `using`; test/self-update.e2e.mjs has a real Chromium update an installed copy, as root on Linux), pages.js (what content scripts may ask of it: storage is closed to them, so css-runtime.js gets its page's CSS here), sync.js (keeps the same changes in every browser signed in to the account), actions.js (tab, page and mod operations),
  cdp.js (DevTools protocol: real input, screenshots, network/console capture), page-tools.js (functions injected into pages; each must be
  self-contained), palette.js (the Ctrl+Shift+K menu), quickpanel.* (the side panel: one chat about the current site, a model picker with Local models (the
  app's Claude Code/Codex) and Cloud ones (BeeDazzle AI, an own key), the site's changes behind the site name, and dictation through dictate.js; mic.html asks
  for the microphone once, since the side panel can't), sidepanel.* (the older full panel, now "Advanced settings"),
  work.js (what the AI is doing, as data for the working screen: phases, words, cats, how far a half-written change has got; the app has the same file
  byte for byte), working.js (keeps that for each request in session storage, `work:<chat>`), work-card.* (the card in the panel that draws it: the cat,
  the words and the honeycomb; test/visual/quickpanel.html?state=play plays a recorded request through the real code), cats/ (its bee cats, built from the website's web/cats),
  preview.js (a change's finished CSS rules on the page while it is still being written, API mode, under the checks of a save),
  inbox.js (messages sent into a request while it runs: which moment of the loops in agent.js and providers.js takes them),
  agent.js (the prompt, tools and Claude loop for API mode), providers.js (API mode with the user's own key: Anthropic,
  and OpenAI, Google Gemini and OpenRouter through one Chat Completions loop; and "BeeDazzle", BeeDazzle AI on the
  account's free credits, signed in with the panel's token, the default for anyone without the app, a key or a linked agent: `startMode`; on free credits the server's `models` list holds Auto alone, `usableModel`),
  welcome.* (the page a new install opens: sign in, then pick a first change, which background.js `runFirstTry` sends once the site has loaded; ideas.js has the panel's), connect-app.* (the checklist
  for Claude Code or Codex through the app),   credits.js (the credits left, from GET /v1/ai/balance, for the panel and Advanced settings), shared.js (mod storage and
  user-script registration), change-ai.js (AI inside changes: a change's JavaScript calls `await askAI(name, text)`, answered from the instructions saved
  in its `ai` through the API, after the person allowed it in ai-allow.html; answers are remembered by hash), ai-jobs.mjs (the shape of those
  instructions and the advice to agents, with a worked example that test/change-ai-example.test.mjs runs; the API has the same file byte for byte, so change both), analytics.js (usage analytics, docs/ANALYTICS.md: a fetch batcher to beedazzle.app/ph that pages hand
  their events to the background through; "Share usage analytics" in the panel's bee menu and Advanced settings; a
  development copy never sends). The panel offers "Use BeeDazzle AI" while the app isn't ready. A sign-in goes back to where it began, and a request typed before it is sent after it.
  A first install from a mod's page goes back to that page instead (hub.js `backToMod`), and that page can show Chrome's switch (`beedazzle-scripts-show`).
  Chrome's Allow User Scripts is asked for only when a save was refused for it (`needScripts`): one card in the chat, and the request goes out again once it is on. test/onboarding.test.mjs has all of this. The mod hub is hub.js + hub-install.*: beedazzle.app asks to install a mod through
  `externally_connectable`, the extension fetches that exact version and checks its sha. One real click there installs the newest version of a mod BeeDazzle
  made or approved (`justClicked`: looked for in the page from the extension's own world); anything else is asked about in its own window; hourly
  update checks offer new versions and turn off mods BeeDazzle took down; "Share publicly" hands a draft to the website.
  The panel and the menu wear the site's look (white, black type, honey yellow #FFD739, a serif for headings)
  and follow the system light/dark setting; the menu's glow is honey. store/art.html (the Chrome Web Store images,
  `bash store/render.sh`) is louder: one strong color a picture, black outlines and a bee-cat.
- `extension/featured/`: the six built-in mods (Record room, Liftoff, Next up, Garden, Pollinate, Last light), shipped in the
  extension and the app (featured-mods.js, desktop/featured.mjs); docs/SHOWCASE.md has the details. Record room's script is
  built: edit script.js, space.js or the shaders, then `node scripts/build-record-room.mjs`. Its 3D data (record-room.bin) is
  also served by the website under /mod-sets/ by its SHA-256, so old copies keep working.
- `desktop/`: the BeeDazzle app. `companion.mjs` and the other `*.mjs`
  are shared by every OS (local MCP on 127.0.0.1:8798, extension pairing, Codex/Claude Code runs (agents.mjs), BeeDazzle AI's own loop (cloud-agent.mjs: only the job's MCP tools, only BeeDazzle's
  server, the sign-in never leaves the companion, messages sent while it works go in through its Inbox; test/beedazzle-agent.test.mjs, test/beedazzle-working.test.mjs), the working card's
  state (progress.mjs; extension/work.js, work-card.js and cats/ draw it here as in the panel; PLATFORMS.md, "The working card"), installed Discord/Notion
  over CDP with listener ownership checks in cdp.mjs, listeners.mjs and listeners-windows.mjs; native-host.mjs registers the Chrome
  native messaging host that lets the paired extension start the app); `*.swift` is the Mac shell, whose main window shows the same
  page as Linux and Windows: `desktop/host/mac-host.mjs` runs `Shell` between the Swift app and the companion (desktop/MAC-WINDOW.md). On Linux and
  Windows the shell is `desktop/host/host.mjs` (Node: starts the companion, answers its host requests through
  `linux.mjs`/`windows.mjs`, and serves its window as a local page in `host/ui/`, opened as a Chrome/Edge app window).
  host/PLATFORMS.md is the adapter contract. Linux and Windows also have the floating bee (host/sidebee.mjs: one bee above
  other windows wherever it is dragged, its spot remembered per screen setup in bee.json, its box for the last app in front
  from the adapter's `watchForeground`; sidebee-electron.mjs draws the bee and the box, which is the window's page at `/box`)
  and update themselves (host/updater.mjs checks beedazzle.app/download/<os>-release.json, downloads and checks the SHA-256, then
  runs the installer the bundle carries in installer/, which quits the app, keeps one backup and restarts it).
  test/update-linux.e2e.mjs and .github/workflows/update-windows.yml update a real installed copy twice. Native Windows apps (not Electron) are changed while they run by
  `desktop/windows-native/`: engine/ (the pinned Frida 17 that build-windows.mjs bundles, attached from a helper process;
  pe.mjs/policy.mjs read an app and refuse system, security, elevated, anti-cheat and game apps, with desktop/games.mjs)
  and kits/ (win32, qt, xaml, dotnet, uia: how each UI framework is restyled). Each folder's README is its contract.
  .github/workflows/windows-native.yml drives real BeeDazzle.exe against fixture apps on windows-latest.
  Data folder: desktop/paths.mjs. Usage analytics:
  desktop/analytics.mjs (docs/ANALYTICS.md), one per process for the companion and the Linux/Windows shell, sharing analytics.json and
  never sending from a source checkout, a test run or CI. Never force-quit an app: SIGTERM or
  `taskkill` without /F only. Builds: `npm run build:macos|build:linux|build:windows`, then `scripts/stage-<os>-download.mjs`
  (into dist/download);
  Linux and Windows bundle the pinned official Electron 45.6.1 (zip and binary SHA-256s in the build scripts, cached in
  dist/cache) with resources/app/main.mjs importing host.mjs: Linux's `beedazzle` is Electron's binary, unchanged, behind the
  `BeeDazzle` sh launcher (adds --no-sandbox only where Chromium's sandbox can't start); Windows' BeeDazzle.exe is electron.exe
  with our icon and version info set by resedit (pinned devDependency, so `npm ci` first). Anything that runs the bundled
  binary as Node needs ELECTRON_RUN_AS_NODE=1. `scripts/smoke-desktop.mjs <app>` checks an installed copy (on Linux under
  xvfb-run when there is no display). Linux/Windows run on the same companion version (`scripts/companion-version.mjs` reads it from companion.mjs).
  The mod hub's desktop half: desktop/hub.mjs (companion, every OS: a saved change as hub files, a confirmed hub version
  saved as a change, which change came from or went to the hub, in state.hub) and desktop/host/hub.mjs (the Linux/Windows
  window: the install queue, `beedazzle://install?…` links, the confirm pinned to a version and its sha, skipped for a click on beedazzle.app or Update when BeeDazzle made or approved the version, authors' updates,
  "Share publicly" drafts, "Browse mods for <app>"). The installers register `beedazzle://` for the user; the link reaches
  the running copy through Electron's second instance or ui-server's /api/link. test/hub-apps.test.mjs uses a fake hub.
- `installers/`: install-macos.sh, install-linux.sh and install-windows.ps1. beedazzle.app serves them, and the Linux and Windows
  bundles carry theirs for updates, byte for byte the same file.
- `bridge/`: a local MCP bridge for offline development (`npm run bridge`). bridge/tools.mjs is the list of browser tools;
  the API offers the same list, and a test in the private repo compares the two.
- `scripts/pack-extension.mjs`: zips extension/ for a development download. `--store` writes the Chrome
  Web Store upload (dist/beedazzle-<version>.zip) after checking what the store would refuse; store/LISTING.md holds every
  answer the store dashboard asks for, and a new permission or version needs its row/zip name there or the store pack stops.
- `scripts/publish-extension.mjs` sends that zip to the Chrome Web Store through its API: .github/workflows/publish-extension.yml
  runs it on every push to main that touches extension/, and it uploads and submits for review only when the manifest
  version is one the store hasn't seen, so a release is a version bump.
- Icons: `bash scripts/render-icons.sh` renders the bee-cat icons (toolbar, side panel, setup page, app) from
  desktop/assets/CatBee.png. Given a folder, it also writes the website's brand images there.

## Working on it
- Any text people read uses the words in docs/WORDS.md: one name for each thing. A saved CSS/JS change is a "change" (never
  "mod" on screen; `mods` stays in code and the API), the desktop program is "the BeeDazzle app".
- `npm test` runs everything here: the app's tests, and the extension against the local bridge and a fake `chrome`. Run it after any
  change. The end-to-end tests of the extension against the real API server are in the private repo: run them too when a
  change touches a tool, the relay's messages, sync, sign-in or the mod hub.
- New agent tool: add it to bridge/tools.mjs, implement it in extension/actions.js (`execTool` for page tools, `browserTool`
  otherwise) and give it chat labels in `LABELS`. The API server needs the same entry.
- `npm run build` re-bundles the Claude SDK into extension/lib/anthropic.mjs after an SDK upgrade.
- After changing extension files the user reloads their development copy in chrome://extensions. Everyone else gets the
  extension from the Chrome Web Store: a change reaches them only after its `--store` zip is uploaded and passes review.
- Every push to main builds and tests the three apps and puts their downloads in the `main-build` release, which the
  website's deploy takes. Merging here doesn't change what beedazzle.app serves until that deploy runs.
- A release that people can notice also gets an entry on beedazzle.app/changelog, "What's new". It is written in the
  website's repo, whose CLAUDE.md says how; an extension version shows there once the Chrome Web Store has published it.
- Keep personal data out of the repo: no real emails, names, addresses or page content in code, tests,
  fixtures or screenshots (use example.com and documentation IP ranges).
