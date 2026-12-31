<p align="center">
  <a href="https://beedazzle.app"><img src="docs/screenshots/beedazzle.webp" width="100%" alt="BeeDazzle. Change any website just by asking. Wikipedia's page about the honey bee, half as it is and half in pink with little hearts."></a>
</p>

<h3 align="center">
  <a href="https://chromewebstore.google.com/detail/beedazzle/jmoopafffmkmfelghfnokdpeinhifgba">Add to Chrome</a> &nbsp;·&nbsp;
  <a href="https://beedazzle.app/docs">Get the app</a> &nbsp;·&nbsp;
  <a href="https://beedazzle.app/mods">Mods</a> &nbsp;·&nbsp;
  <a href="https://beedazzle.app/changelog">What's new</a> &nbsp;·&nbsp;
  <a href="https://www.youtube.com/watch?v=13FRU7EFRRs">Film</a>
</h3>

<p align="center">Say what you want changed, in your own words. It stays that way until you turn it off.</p>

<p align="center">
  <img src="docs/screenshots/bee-cat-at-work.webp" width="410" alt="The BeeDazzle panel on Wikipedia: asked for “Make it pink and girly, with little hearts”, the bee-cat is making it.">
  <a href="https://beedazzle.app/mods"><img src="docs/screenshots/ready-made-mods.webp" width="410" alt="Six ready-made mods: Last light on Google Calendar, Illuminated on Wikipedia, Hours, not pounds on Amazon, Hive on 2048, Shorts break-up on YouTube and Whales on Canvas."></a>
  <img src="docs/screenshots/record-room.webp" width="410" alt="Record room: a Spotify playlist as a record shop you can walk around in.">
  <img src="docs/screenshots/desktop-apps.webp" width="410" alt="Terribly sorry in Visual Studio Code: an error that says “A ‘string’ in a number’s chair. Awkward.”">
</p>

## Start

**Websites:** [add BeeDazzle to Chrome](https://chromewebstore.google.com/detail/beedazzle/jmoopafffmkmfelghfnokdpeinhifgba), sign in and ask. It's free to start.

**Desktop apps:** [download the app](https://beedazzle.app/docs), or install it from a terminal:

| Computer | Command |
|---|---|
| macOS 13+, Apple Silicon | `curl -fsSL https://beedazzle.app/install-macos.sh \| bash -s -- --allow-unnotarized` |
| Windows 10 or 11, x64 (PowerShell) | `irm https://beedazzle.app/install-windows.ps1 \| iex` |
| Linux, x64 | `curl -fsSL https://beedazzle.app/install-linux.sh \| bash` |

Your computer may warn you: the Mac app isn't notarized yet, and the Windows app isn't signed.

## Ask

- **On a website:** click the bee in Chrome, or press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd> on a Mac).
- **In an app:** pick it in the BeeDazzle window, or click the floating bee.

**Undo** goes back one step, and every change has its own switch. Sign in on another computer and your website changes are there too.

| What it changes | macOS | Windows | Linux |
|---|:-:|:-:|:-:|
| Websites | Chrome, [Safari](desktop/README.md#safari-and-chrome) | Chrome | Chrome |
| Discord, Slack, VS Code, Obsidian, Spotify and other apps built on web technology | ✓ | ✓ | ✓ |
| Native apps, like Notepad and Calculator | Built-in controls only | ✓ | – |

## Use your own agent

BeeDazzle has its own AI. It also works with:

- **Claude Code or Codex** on your computer, through the app
- **Gemini CLI, Cursor, Claude, ChatGPT** or any agent that speaks MCP, at `https://api.beedazzle.app/mcp`
- **Your own key** from Anthropic, OpenAI, Google or OpenRouter

## Mods

A change is a little CSS or JavaScript, saved for one site or app. Share one and it's a mod: on [beedazzle.app/mods](https://beedazzle.app/mods) you can read its code, install it, remix it or suggest something better. [Six come built in](docs/SHOWCASE.md).

## Develop

This repo is the Chrome extension and the desktop app. You need Node 24.

```sh
npm install
npm test             # the app and the extension
npm run dev:window   # the app's window on demo data
```

For the extension, open `chrome://extensions`, turn on Developer mode and load the `extension/` folder.

```
 BeeDazzle AI, Claude Code or Codex ──▶ BeeDazzle app ──▶ your desktop apps
                                             │
                                             └──▶ Chrome extension ──▶ your tabs

 Any other agent ──▶ api.beedazzle.app ──▶ Chrome extension ──▶ your tabs
```

| Folder | What's in it |
|---|---|
| `extension/` | The Chrome extension |
| `desktop/` | The app: shared code, the Windows and Linux shell (`host/`), the Mac app (`*.swift`) |
| `installers/` | The install scripts above, which the app also updates itself with |
| `bridge/` | A local bridge from your agent to the extension, for development |
| `scripts/`, `store/`, `test/` | Builds, the Chrome Web Store listing, tests |

[Builds and releases](docs/DEVELOPMENT.md) · [Security](docs/SECURITY.md) · [Analytics, and how to turn them off](docs/ANALYTICS.md) · [Mac app](desktop/README.md) · [Windows and Linux app](desktop/host/PLATFORMS.md) · [Connecting an agent](desktop/CONNECTING.md)

## License

[MIT](LICENSE) for the code. The BeeDazzle name, logo and bee-cats aren't included, and photos, fonts and other files from third parties keep their own terms.

In the pictures: “Honey bee” and “Ada Lovelace” by Wikipedia contributors ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)) and “The Lone Pollinator” by Tanner Smida ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), restyled with BeeDazzle. Mountain photo by Tobias Bjørkli (Pexels).
