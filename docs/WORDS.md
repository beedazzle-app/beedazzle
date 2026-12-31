# Words

One name for each thing, in plain words, on every surface: the website and dashboard, the extension's panel,
Advanced settings, the Ctrl+Shift+K menu and setup pages (`extension/`), the BeeDazzle app's window (`desktop/host/ui/`,
the Mac app), the emails and the activity log and the docs. The dashboard's words are the reference: when a
surface disagrees with it, the surface changes.

This is about what people read. Code, the API, storage keys, tool names and analytics events keep their own names
(`mods`, `mod_saved`, `companion`, `pair`).

| The thing | Say | Don't say | Where |
| --- | --- | --- | --- |
| The product | BeeDazzle | Bee Dazzle, beedazzle, BD | everywhere |
| A saved CSS/JavaScript edit to a site | a **change** ("2 changes", "Your changes") | mod (outside the hub, next row), tweak, customization, userscript, style, script, patch | dashboard Sites, panel, menu, app, emails, activity |
| A change shared publicly on beedazzle.app/mods | a **mod** (the mod hub: "Search mods", "Share publicly", "Install"); once installed it is one of your changes again, deleted with Delete | repo, package, plugin | the hub pages, its install window, Sites' "Share publicly" |
| What a change is made of | **CSS** and **JavaScript** (tags: CSS, JS) | style, script, stylesheet | Sites, Advanced settings, panel |
| Switching a change | **Turn on** / **Turn off**; its state is **On** / **Off** | enable, disable, pause, activate | everywhere |
| Getting rid of a change or a chat | **Delete** ("Delete “Dark mode”?") | Remove, trash, discard | panel, Advanced settings, app, activity ("Deleted a change") |
| Going back one step | **Undo** ("Undo last change") | revert, roll back, restore | panel, app, menu |
| The Chrome extension | **the BeeDazzle extension**, or **the extension** | the plugin, the add-on, BeeDazzle in Chrome | everywhere |
| The extension's name in the Chrome Web Store and Chrome's own lists | **BeeDazzle: change any website with AI** | a second slogan, a list of sites or products | `extension/manifest.json`, the store page |
| The extension's chat | **the panel** (the BeeDazzle panel) | side panel, sidebar, quick panel, popup | extension, dashboard, docs |
| The extension's older full panel | **Advanced settings** | settings panel, side panel, options | panel's bee menu, setup page, dashboard Setup |
| Ctrl+Shift+K | **the menu** ("press Ctrl+Shift+K") | palette, command palette, keybind menu | docs, setup page |
| The desktop program | **the BeeDazzle app** | companion, the host, desktop app, the daemon, BeeDazzle Desktop | everywhere |
| Signing in to beedazzle.app | your **BeeDazzle account**; **Sign in** / **Sign out** | BeeDazzle Cloud, the cloud, log in, log out, login | everywhere |
| A Chrome profile with the extension tied to the account | a **browser**; **Link this browser** / **Unlink**; "linked" | pair, register, attach, connect (for this) | Security's Browsers, Advanced settings, emails, activity |
| The extension and the BeeDazzle app talking on one computer | **Connect** ("Connect", "BeeDazzle app connected", "Chrome wants to connect") | pair, paired, link (for this) | panel, setup page, app |
| Saying yes to a code another surface shows | **Approve** ("Approve 1234 in the BeeDazzle app", "Approve 1234 on beedazzle.app"); the other button is **Deny**, or **Not now** where nothing is refused for good | Allow (code), Allow Chrome, Allow this browser, Confirm, Accept | link page, app's Connect dialog, panel, setup page |
| Claude Code, Codex, ChatGPT, Cursor... acting through BeeDazzle | an **agent** ("Connect an agent", "your agent") | assistant, bot, AI client, MCP client (outside setup steps) | everywhere |
| What an agent signs in with | an **agent token** (**Revoke**) or a **connector** (**Disconnect**) | API token, key (for these), app password | Connect, Security, emails |
| Everything at once | **Disconnect everything** | panic, kill switch, revoke all | Security, emails |
| Where the model that answers runs | **Local** (Claude Code or Codex, through the BeeDazzle app) or **Cloud** (BeeDazzle AI, your own key); with BeeDazzle AI alone there is nothing to choose, so neither word shows | on-device, remote, hosted, provider, mode | the panel's model picker |
| What answers when nobody chose anything: said first, before agents and keys | **BeeDazzle AI** | BeeDazzle Cloud AI, hosted AI, our model | panel, Advanced settings, the app, dashboard Usage |
| BeeDazzle choosing the model for each request | **Auto** ("Auto picks Haiku for most changes and Sonnet for harder ones") | router, routing, smart mode, classifier | the panel's model picker, Advanced settings, the app's Settings, Usage, /pricing |
| The ways past free credits, in this order | **See plans** (**More models** in the model picker), then **Add your own key** (**Use your own key** in the picker); the plans only while they are on sale | Upgrade, Unlock, Go Pro | panel, Advanced settings, app |
| What the AI is doing right now, on the working screen's card | one of the lines in `extension/work.js` (`PHASES`): **Thinking**, **Reading the page** (in the app: **Reading Discord**), **Making “Dark mode”**, **Done**… | the tool's or model's name, tokens, code, selectors | panel, app |
| Speaking up while the AI works | the box says **Add something or change your mind**, the card answers **Got it**; **Stop** (always with the word) ends the work, the chat says “Stopped.” | interrupt, steer, abort, cancel, queue | panel, app |
| What the AI did on the way to an answer | **steps** ("3 steps") | tool calls, actions, operations | panel, app |
| A sign-in that waits in another tab | **Finish signing in**; **Reopen** brings the tab back | pending, awaiting approval | panel, menu, welcome page |
| What BeeDazzle AI spends | **credits** ("$2 of free credits", "credits left") | balance, tokens (for money), quota | Usage, panel, Advanced settings |
| AI a change uses by itself while a page is open | the change **uses AI**; **Allow** / **Not now**, later **Stop**; what a plan includes is **AI answers** ("10,000 AI answers for your changes every month") | AI calls, tokens, requests, inference, allowance, quota | the window that asks, panel, hub install window, /pricing, Plan, Usage |
| A person's own Anthropic/OpenAI key | **your own key** (an **API key** where the provider calls it that); **Add** / **Remove** | secret, token | Usage `#keys`, Advanced settings |
| Where credits and requests are shown | **Usage** | Billing, Credits page, Spend | dashboard nav, panel, Advanced settings |
| What someone pays for | a **plan**: **Free**, **Pay as you go**, **Plus**, **Pro**; **Choose Plus**, **Change plan**, **Cancel plan** | subscription, tier, membership, upgrade package | /pricing, Plan, emails, Terms |
| The three kinds of credits, spent in this order | **free credits**, **monthly credits** (a plan's, each month), **prepaid credits** (bought in packs: **Buy credits**, "Buy $10 of credits") | allowance, quota, balance, top-up, wallet | /pricing, Plan, Usage, AI refusals |
| Where the plan is shown and changed | **Plan** (the dashboard page), **Pricing** (the public page) | Billing, Subscription, Account | dashboard nav, landing nav, Terms |
| Voice input | **dictation** / **dictate** ("Dictate with your voice") | speech, voice typing, transcription | panel, app, Security |
| The app or the panel signed in to the account | a **sign-in**; **Sign out** | dictation sign-in, link, unlink, device (for these) | Security's Signed in on your computers, emails, link page |
| Changes reaching every browser signed in to the account | **sync** ("Synced to your account", "Your changes sync") | back up, upload, cloud save | panel, Security, privacy policy |
| A dashboard sign-in | a **session**; **Sign out** | login, device | Security's Sessions |
| A Linux machine BeeDazzle runs for a person's agents | a **server** ("Your servers"); **Start** / **Stop** / **Delete**; states **Starting**, **Running**, **Stopping**, **Stopped**, **Failed** | container, instance, task, VM, sandbox, box | dashboard Servers, emails, docs |
| A server that sleeps when idle and keeps its files | **Kept** ("Sleeps when idle, keeps its files") | persistent, keep | Servers |
| A server deleted when the agent is done | **Temporary** ("Deleted when your agent is done") | ephemeral, disposable | Servers |
| What a server's running time is counted in | **server hours** ("37.5 of 100 server hours") | compute, credits, minutes | Servers, plans |
| A server's address | its **web address**; **Take offline** | URL, endpoint, route, domain | Servers |
| What opens a shell on a server | an **SSH key** (**New SSH key**, **Revoke**) | credential, keypair, token | Servers |
| Where requests come from | an **IP address**; **Mark as known**, "known" / "unknown" | IP, address, trusted, untrusted | Security `#ips`, emails |
| Chrome's own switch, asked for only when a change needs it | **Allow User Scripts** (Chrome's words, keep the capitals); **Show me the switch** | user scripts permission, developer mode | everywhere |
| The browser in general | **Chrome** (BeeDazzle runs in Chrome); "browser" only for a linked one, above | Chromium | everywhere |
| A conversation | a **chat** ("New chat", "Recent chats", "Delete chat") | thread, conversation, session | panel, app |
| Asking | **Ask for a change**, "Describe a change", "What do you want to change?" | prompt, query, command | panel, app, menu |
| The dashboard's pages | **Home, Setup, Sites, Activity, Security, Connect, Settings, Usage, Plan** | Overview, Account, Billing | everywhere a link names them |
| The page that says what came out and when | **What's new** (its address is /changelog) | Changelog, release notes, changes | the website's footer, Setup |
| Usage analytics | **Share usage analytics** | telemetry, tracking, metrics | Settings, panel's bee menu, Advanced settings, app Settings |

Style: short sentences, no jargon a non-programmer would trip on, sentence case for buttons and titles, curly quotes
around names (“Dark mode”), "Sign in" as the verb and "sign-in" as the noun.
