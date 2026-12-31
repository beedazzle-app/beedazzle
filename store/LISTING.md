# Chrome Web Store listing

Everything the Chrome Web Store developer dashboard asks for, ready to paste. Images are in
`store/images/` (re-render with `bash store/render.sh`; see Pictures below); the upload is `dist/beedazzle-<version>.zip`
(`node scripts/pack-extension.mjs --store`). That command first checks what the store would refuse (manifest
limits, missing files, the icon, code loaded from elsewhere, and a permission with no row in the table below)
and stops if anything is wrong, so keep this file in step with the manifest.

## Before the first submission

Things only the account owner can do, once:

1. Sign in at https://chrome.google.com/webstore/devconsole with the Google account that will own BeeDazzle,
   turn on 2-Step Verification for it, and pay the one-time US$5 registration fee.
2. In Account: set the publisher name (BeeDazzle), verify the contact email (support@beedazzle.app), and
   declare trader or non-trader status (EU Digital Services Act). A trader's address and phone are shown on
   the listing.
3. Deploy the website so https://beedazzle.app/privacy has the current policy before the reviewer reads it.
4. Make a separate Anthropic API key with a small spend limit for the reviewer (see Test instructions).
   It goes only into the dashboard's test-instructions field, never into this repo. Delete it after review.

Then: Add new item, upload the zip, fill in the tabs below, and Submit for review. A first review with
`debugger`, `userScripts` and all-sites access usually takes days, not hours.

Published 2026-12-15 (0.9.1, public): https://chromewebstore.google.com/detail/beedazzle/jmoopafffmkmfelghfnokdpeinhifgba
(item ID jmoopafffmkmfelghfnokdpeinhifgba). The website, the Linux/Windows app window and the Mac app
link there instead of offering the unpacked zip. People who loaded the unpacked copy get a new extension
ID from the store install: they link the browser and pair the app again, and their saved mods don't move
over by themselves. A new extension version goes out by uploading its `--store` zip in the dashboard.

## Package

Upload `dist/beedazzle-0.15.0.zip`. Name, summary, version and icons come from the manifest.
The name says what BeeDazzle does ("BeeDazzle: change any website with AI") because people search the store and Google
for that, not for "BeeDazzle"; `short_name` keeps it "BeeDazzle" where Chrome has little room.

## Store listing

**Description**

```
BeeDazzle lets you change any website by asking AI. Say what you want in plain words, like "hide the Shorts shelf" or "make this page dark", and the page changes. It stays that way on every visit until you turn it off. You don't need to know how to code.

Bee the change you want to see.

THINGS YOU CAN ASK FOR
- Hide what you don't want to see, like the Shorts shelf on YouTube
- Make a bright site dark
- Widen a cramped article and make its text bigger
- Add a button or a keyboard shortcut that a site is missing
- Restyle a page with your own colors and fonts
- Find out why a page isn't working

ASK FROM ANY PAGE
Open BeeDazzle from the toolbar and say what you want changed, by typing or dictating. Each site gets its own chat in the BeeDazzle panel, and you see every step the AI takes. Add something or press Stop while it works. Press Ctrl+Shift+K (Cmd+Shift+K on Mac) for a small menu on the page itself.

CHANGES THAT STAY
Each change is a small piece of CSS and/or JavaScript that runs on that site on every visit until you turn it off. Click the site's name at the top of the panel to turn a change off, delete it, or undo the last change. Sign in to BeeDazzle and your changes are in Chrome on all your computers.

PICK THE AI THAT DOES THE WORK
- BeeDazzle AI: sign in and start. Every account gets $2 of free credits, once.
- Claude Code or Codex on your own computer, through the BeeDazzle app
- A model with your own API key
- Another agent, connected through your BeeDazzle account

SHARE AND INSTALL MODS
Publish a mod to beedazzle.app/mods so others can use it, or browse what others made. Every public mod shows its full code and its history, and anyone can suggest a change to it or make their own copy. Install one in a click. If BeeDazzle hasn't reviewed it, you first see the sites it will run on and its code, and nothing is saved until you confirm.

REAL CONTROL, FOR DEBUGGING TOO
Your agent can list and open tabs, read a page as an outline or text, find elements, click and type with real input events, take screenshots (visible area, full page, one element, background tabs), read network requests and console errors, and send DevTools protocol commands. Ask "why does this checkout button do nothing?" and it can actually look.

YOUR AGENT, YOUR COMPUTER
With the BeeDazzle app (macOS, Windows and Linux), requests run in Claude Code or Codex on your own computer, signed in with your own account, and pages go straight from Chrome to the app. The extension can start the app when it's closed.

LOCKED DOWN
- The app works only with the extension it is connected to: the BeeDazzle extension from the Chrome Web Store connects on its own, and any other copy needs a code you approve in the app.
- Agents connect to your BeeDazzle account only with an agent token or connector you approve, each limited to the permissions you choose (read, act, changes, code, network, cookies).
- Everything those agents do is logged with the site it touched and the IP address it came from, and you get an email the first time your account is used from a new IP address.
- Revoke one agent token, unlink one browser, or disconnect everything at once.

HOW IT WORKS
1. Add the extension and sign in.
2. Pick a first change, or open any site and say what you want changed.
3. Some changes need "Allow User Scripts", a switch in Chrome. BeeDazzle shows you where it is when one does.

To use Claude Code or Codex instead, install the BeeDazzle app (beedazzle.app/docs). Switch between them in the panel's model picker. Your own API key and other agents are in Advanced settings.

Privacy: with the app, pages go from Chrome to your own computer and then only to your agent's provider. Signed in to BeeDazzle, the changes you save are kept in your account so your other computers have them. Through your BeeDazzle account, page content passes through our server on its way to the agent you connected and is not stored. With BeeDazzle AI, your conversation and the page content it needs go through our server to Amazon Bedrock, which runs the model and keeps nothing, except what its automatic check flags as abuse, for up to 30 days; we keep the chat's text so you can read it on your dashboard, until you delete it. A change that uses AI by itself, such as one that turns posts into plain English, sends words from its pages to our server and Amazon Bedrock only after you allow it for that change; those words and the answers aren't kept, unless that check flags them. BeeDazzle counts which of its features are used (never what you type or the pages you visit) to make it better; turn off "Share usage analytics" in the panel's menu to stop it. Full policy: https://beedazzle.app/privacy

In the pictures: "Honey bee" and "Ada Lovelace" by Wikipedia contributors (CC BY-SA 4.0) and the photo "The Lone Pollinator" by Tanner Smida (CC BY 4.0), restyled with BeeDazzle; mountain photo by Tobias Bjørkli (Pexels); GOV.UK, Open Government Licence v3.0.
```

- **Category:** Developer Tools
- **Language:** English (United States)
- **Store icon:** `store/images/icon-store.png` (128x128, the bee-cat at 96x96 with transparent padding)
- **Screenshots (1280x800):** `shot-1-ask.png`, `shot-2-work.png`, `shot-3-mods.png`, `shot-4-record.png`, `shot-5-cookie.png`, in this order
- **Small promo tile (440x280):** `tile-small.png`
- **Marquee promo tile (1400x560, optional):** `marquee.png`
- **Official URL / Homepage URL:** https://beedazzle.app
- **Support URL:** https://beedazzle.app/docs
- **Mature content:** No

### Pictures

Everything in `store/shots/` is real. Never put a made-up page, answer, cover or song in its place.

- `wikipedia-before`, `wikipedia-pink`: Wikipedia's "Honey bee", without and with the change BeeDazzle AI wrote for "Make it pink and girly, with little
  hearts" (31 December 2026). `ask` is the panel's own box with those words, and `working` the panel while it made that change: the recorded run replayed by
  `test/visual/quickpanel.html?state=play&run=2`, 400x560 at 3x. The request shown is always the one that was asked for that result.
- `mod-*`: public mods from beedazzle.app/mods running on their real sites, each cropped to what the picture shows. In `mod-cookie-boss` the government's logo
  is covered with the bar's own blue. They are called ready-made, so nobody thinks that one request makes them.
- `cat-*`: stills of BeeDazzle's bee-cat animations.

The store shows screenshots at 640x400: look at a new one at half size before it goes in. When the panel changes, take `ask` and `working` again. "Free to start"
is true only while every new account gets free AI. The description's last line credits what is in the pictures: keep the two in step.

## Privacy practices

**Single purpose**

```
BeeDazzle lets you change and operate the websites you use by asking an AI agent: the agent reads the page you're on, acts on it, and saves lasting per-site CSS and JavaScript changes ("mods") that you can switch on and off.
```

**Permission justifications**

| Permission | Justification |
|---|---|
| userScripts | ```Saved mods are user scripts: the user writes them, asks their own AI agent to write them, or installs them from the public mod library on beedazzle.app, where every mod's full code is public. Clicking Install there is enough for mods that BeeDazzle made or reviewed; for any other mod the extension's own window first shows the sites it runs on and its full code. Each runs only on its own sites, and the user can turn it off. chrome.userScripts registers each enabled mod for its site and runs one-off scripts the user's agent sends (run_js) in the isolated USER_SCRIPT world. This is the extension's core feature.``` |
| scripting | ```Injects the extension's own packaged functions into the tab the user's agent is working on, to read the page as an outline or text, find elements by their text, and show the Ctrl+Shift+K menu on the current page. On beedazzle.app, a packaged function also checks that a click on Install was really made by the user.``` |
| storage | ```Stores the user's mods, per-site chats, the extension's settings, the token that pairs this browser with the user's BeeDazzle app or links it to their BeeDazzle account, and, if the user chooses that mode, their own API keys for Anthropic, OpenAI, Google or OpenRouter. All in chrome.storage on the user's device; each key is sent only to its own provider. While the user is signed in to their BeeDazzle account, their mods are also synced through it to the other browsers they are signed in on.``` |
| sidePanel | ```The chat with the agent and the list of mods for the current site are shown in Chrome's side panel.``` |
| alarms | ```A 30-second alarm wakes the service worker so its connection to the user's agent (the BeeDazzle app on their computer, or BeeDazzle Cloud) stays open, and requests keep working while the side panel is closed.``` |
| debugger | ```Attached to a tab only when the user's agent asks for something that needs the DevTools protocol: real mouse and keyboard input events (many sites ignore synthetic events), screenshots of background tabs, full pages or single elements, and reading the page's network requests and console errors to debug it. It detaches after a minute without requests, and Chrome shows its debugging banner while attached.``` |
| cookies | ```Lets the user's agent see which cookies Chrome sends to a site (names, domain, expiry and flags; values only when explicitly requested) to debug sign-in and session problems. Through BeeDazzle Cloud, only agent tokens the user granted the "Read cookies" permission can use it.``` |
| nativeMessaging | ```Used for one thing: starting the user's BeeDazzle desktop app when it is closed and the user sends a request or clicks Open in the side panel. The BeeDazzle app registers the native host (app.beedazzle.open) itself when the user pairs it with this extension, and allows only that extension. The host starts the app and exits: it reads nothing the extension sends and returns nothing.``` |
| Host permission (<all_urls>) | ```The user can ask to change or operate any website they use, so mods and agent actions have to work on whatever site the user picks. A small packaged content script applies the user's saved CSS mods on the sites they were saved for; it reads only the extension's own storage and sends nothing. Everything else runs on a page only when the user or their agent acts on it. The same access lets the extension reach the user's BeeDazzle app on 127.0.0.1, and BeeDazzle's own server at beedazzle.app.``` |

**Are you using remote code?** Yes. (The dashboard didn't ask this on 30 December 2026. The answer is kept in case it does again.)

```
All of the extension's own logic is packaged; nothing remote runs in its service worker or pages (usage analytics are plain requests from packaged code). Mods and one-off scripts are user scripts that the user writes or asks their own AI agent to write (Claude Code or Codex through the BeeDazzle app on their computer, an agent connected to their BeeDazzle account, BeeDazzle's own AI, or a model they call with their own API key), or that the user installs from the public mod library on beedazzle.app, where every mod's full code is public: with one click for mods that BeeDazzle made or reviewed, and for any other mod after the extension's own confirmation window has shown them the sites it runs on and its full code; they run only through the chrome.userScripts API (USER_SCRIPT world) on the sites the user chose. When the user's agent asks for it, DevTools protocol commands are sent through the chrome.debugger API. Both are the documented exceptions in the Manifest V3 remote code policy.
```

**Data usage: what the extension collects** (tick these)

- Personally identifiable information (the account email address)
- Authentication information (the browser link and app pairing tokens; the user's own AI provider API keys if they choose that mode; cookie names/values the agent reads on request)
- Personal communications (page content the user asks the agent to read can include messages; requests the user types or dictates, including the microphone audio while dictating)
- Location (IP addresses in the activity log and security alerts)
- Web history (URLs and titles of open tabs the agent lists; site domains in the activity log and, for changes saved, in usage analytics)
- User activity (network requests the agent reads when debugging; usage analytics: which BeeDazzle features are used and when, such as the panel opening, requests sent and how long they took, changes saved and switched, settings changed, by name only)
- Website content (page text, outlines and screenshots the agent reads, which stay in the text of BeeDazzle AI chats, without the pictures, until the user deletes them; text from pages, such as posts, that a change the user allowed to use AI sends to BeeDazzle's server for an answer, not stored; the CSS and JavaScript of the user's own changes, synced to their account while signed in)

Leave unticked: Health information, Financial and payment information.

Usage analytics (docs/ANALYTICS.md): an anonymous install id, linked to the BeeDazzle account id once the extension is
signed in, with the events above, the extension's version, the operating system and the browser's name, and the domain
of a site where a change is saved. They go to beedazzle.app/ph, which hands them to PostHog, the service that stores them
for us. They never include prompts or replies, page addresses, titles or content, API keys, tokens or email addresses. On by
default; "Share usage analytics" in the panel's bee menu and in Advanced settings turns them off (and so does the account's
own switch on the website), and a copy loaded unpacked never sends them. The "Web history" tick above covers the domain.

**Limited Use** (the wording for the dashboard's data-use answers and the privacy policy; https://beedazzle.app/privacy
must say the same):

```
BeeDazzle's use of information received through the extension adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. We use it only to provide and improve BeeDazzle's single purpose: to carry out what the user asks their agent to do, to keep their account and devices secure, and, unless the user turns off "Share usage analytics", to count which features are used and where requests fail so we can fix and improve them. Usage analytics never include prompts, page addresses, titles, page content, keys or email addresses. We don't sell user data, don't use it for advertising, creditworthiness or lending, don't use it to train AI models, and transfer it only to the services that run BeeDazzle for us (hosting, email, dictation, the AI models of BeeDazzle AI through Amazon Bedrock and, for usage analytics, PostHog), as the privacy policy lists, or when the law requires it. No person reads it except with the user's permission, for security, or as the law requires.
```

**Certifications** (all three are true; see the privacy policy):

- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://beedazzle.app/privacy

## Distribution

- Payments: Free
- Visibility: Public (or Unlisted for a first release that only people with the link can find)
- Regions: All regions

## Test instructions (for the reviewer)

Paste the reviewer's Anthropic key where it says so, in the dashboard only.

```
BeeDazzle's own AI answers requests. It needs a free BeeDazzle account: sign in with a one-time code sent to any email address.

1. Install the extension. A page opens: click "Sign in to start" and sign in. The page comes back and asks "What bugs you online?".
2. Click "Make it pink and girly". Wikipedia opens with the BeeDazzle panel beside it, and turns pink. It stays pink after a reload; click "en.wikipedia.org" at the top of the panel to turn the change off or delete it.
3. Open https://example.com, click BeeDazzle in the toolbar, type "make the heading red" and send it.
4. For a change that needs JavaScript, ask "add a button that scrolls to the top". The chat shows "Show me the switch": click it and switch on "Allow User Scripts" on the page that opens (Chrome requires it for extensions that run user scripts). BeeDazzle goes back to the site and carries on.
5. On any page, press Ctrl+Shift+K (Cmd+Shift+K on Mac) for the in-page menu, which lists that site's changes and takes requests too.

Without an account, the extension works with an API key: in the panel, open the bee menu at the top right > Advanced settings, click the sliders button, choose "BeeDazzle AI, or your own API key" under "Who answers", set Provider to Anthropic, paste the test key below, click Save, then "Back to the panel".

Test API key (Anthropic, for this review only): <KEY>

With the BeeDazzle app instead: install it from https://beedazzle.app/docs#install and sign in to Claude Code or Codex on that computer; the extension then connects to the app by itself. Dictation (the microphone button) uses the same BeeDazzle account.
```

## New versions

Pushing to main with a new version in extension/manifest.json (and its zip name under Package above) sends it:
.github/workflows/publish-extension.yml runs the tests, uploads the `--store` zip and submits it for review through the
Chrome Web Store API. A listing, image or permission-text change still goes through the dashboard (the API can't edit the
listing). Keep brand names in the description to the two agents the app runs (Claude Code, Codex): a list of other
products got 0.10.0 rejected as keyword spam ("Yellow Argon"). If a version is still
in review, cancel it in the dashboard before sending the next one. `gh workflow run publish-extension.yml -f mode=status`
shows what the store has.
