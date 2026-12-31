# Builds, releases and tools

## Run it from source

```sh
npm install
npm test                       # the app and the extension
npm run dev:window             # the app's window on demo data: http://127.0.0.1:8797/start
node desktop/host/host.mjs     # the Linux or Windows app itself
npm run bridge                 # a local MCP bridge to the extension, on 127.0.0.1:8799
```

A running BeeDazzle app owns `127.0.0.1:8798`. The tests use a spare port and a temporary data folder,
so they are safe to run beside it.

For the extension, open `chrome://extensions`, turn on Developer mode and load the `extension/` folder.

`node test/visual/capture.mjs` photographs the menu and the app's window on demo data into `dist/look` (start
`dev:window` first).

The README's pictures (`docs/screenshots`) have the look of the Chrome Web Store's, which `store/LISTING.md` describes.
Everything in them is real: real sites and apps, with the change's own code running. Never put a made-up page or demo
data in their place. `desktop-apps` is Visual Studio Code with the mod Terribly sorry, and its row in app 0.22.0's
window. When the panel changes, take `bee-cat-at-work` again. The README's last line credits what is in them.

## Build the app

```sh
npm run build:macos     # on a Mac with Swift tools: dist/BeeDazzle.app and the zip
npm run build:linux     # on any OS: dist/BeeDazzle-linux-x64.tar.gz
npm run build:windows   # on any OS: dist/BeeDazzle-windows-x64.zip
```

The Mac app bundles Node.js 22.13.1; Linux and Windows bundle Electron 45.6.1. Both are checked against
pinned SHA-256 values.

`node scripts/stage-<os>-download.mjs` checks a build and copies it with its release manifest to
`dist/download`. `node scripts/smoke-desktop.mjs <app>` starts an installed Linux or Windows copy,
checks it and quits it (under `xvfb-run` without a display).

The installers check the download's SHA-256 against the release manifest, install for one user only, keep
the previous copy as a backup and never force-quit anything.

## CI and releases

| Workflow | When | What |
|---|---|---|
| Companion preview (`companion-preview.yml`) | Pushes to `main`, and pull requests that touch more than docs | Builds, installs and tests the app on macOS, Linux and Windows. On `main` it then replaces the downloads in the [`main-build`](https://github.com/beedazzle-app/beedazzle/releases/tag/main-build) release |
| Publish extension (`publish-extension.yml`) | Pushes to `main` that touch `extension/` | Sends a new extension version to the Chrome Web Store for review |
| The Windows and Mac window workflows | Their own branches, or by hand | Deeper tests on real machines |

- An app release is a new version in `desktop/companion.mjs`. beedazzle.app serves the `main-build` downloads from its
  next deploy, and installed copies update themselves from there.
- An extension release is a new version in `extension/manifest.json` and its zip name in `store/LISTING.md`.
- Either one also gets an entry on [What's new](https://beedazzle.app/changelog): what people can do now, in a sentence or two.

`main-build` holds the three downloads, their release manifests and `build.json`, which names the commit they were built
from. It is what the website's deploy takes; people install from beedazzle.app.

See [MACOS-DISTRIBUTION.md](MACOS-DISTRIBUTION.md) for signing and notarizing the Mac app.

## Tools agents get

| | |
|---|---|
| Chat | `wait_for_message`, `reply` |
| Tabs | `list_tabs`, `open_tab`, `navigate`, `activate_tab`, `close_tab`, `reload_tab` |
| Reading | `get_page`, `query_page`, `find`, `screenshot` |
| Acting | `act` (click, type, press, scroll…), `run_js` |
| Changes | `list_mods`, `save_mod`, `toggle_mod`, `delete_mod` |
| Debugging | `network_log`, `console_log`, `cdp`, `cookies` |

`bridge/tools.mjs` has their schemas and `extension/actions.js` runs them. The app has its own tools for desktop apps:
see [CONNECTING.md](../desktop/CONNECTING.md).
