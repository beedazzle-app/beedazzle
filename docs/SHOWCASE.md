# Built-in mods

## Use the main BeeDazzle extension

Open Spotify’s Liked Songs or a playlist at [open.spotify.com](https://open.spotify.com/). In the BeeDazzle side panel, open the site menu and choose **Record room → Add**. The button appears in the playlist’s action bar. Each change has a separate switch. **Delete** removes it and **Undo last change** restores the previous state.

For a local Chrome build, unzip BeeDazzle-Chrome.zip. At `chrome://extensions`, enable Developer mode and choose **Load unpacked**. Select the extracted **beedazzle** folder containing manifest.json. Open **Details → Allow User Scripts** for changes that use JavaScript. The CSS-only Discord theme works without that setting. Use one copy of a given mod at a time.

## Use the desktop app

In **Your changes → Built-in mods**, choose **Desktop**. Set up the app if prompted, then add **Record room** to Spotify, **Liftoff** to Discord or **Next up** to Linear. The tabs and buttons reflect what this computer supports. The desktop changes require the app’s web frontend to be available and enabled in BeeDazzle. When a supported app is closed, the change can be saved for the next launch. The ordinary change switches, removal and Undo still apply.

For the local Linux build, extract the archive and run **BeeDazzle/BeeDazzle**. Quit an older copy first so that it does not take over the new window.

With **Chrome** selected, open the matching site in the active tab of the paired browser, then choose the change. The companion sends the packaged change to the existing extension. Wrong sites are refused. If necessary, use **Connect** in the extension and approve the code in the desktop app. Chrome and desktop saves are independent. Disabling one leaves the other as you set it.

The six site changes and three desktop versions share the same source files. They require no prompt, sign-in to the marketplace or AI credits. The site may still require its own account. No featured mod adds posts to your timeline, submits a follow confirmation or records your music.

## The changes

Their source is `extension/featured/`; `extension/featured/index.mjs` is the catalog the extension and the app share.

| Change | Try it | Scope |
| --- | --- | --- |
| Pollinate | Like a post on X. Eleven bees come out of the heart, eight on small screens, and fill a cell of the honeycomb under the Post button. Press a cell to go back to that post. | No extra click, network request or sound. The last 400 Likes stay in this browser. Taking a Like back empties its cell. An advert gets one bee and no honey. Reduced motion fills the cell without the flight. |
| Garden | Brush the ivy to scatter petals or startle a perched bird. Wind, butterflies and pollen stay in the margins, clear of video players. Reduced motion keeps the artwork still. Click **Show regions** to check up to four visible authors in one X tab, or **Stop** to cancel. Garden first tries About inside the page, which X blocks for signed-in visitors. | Only X’s English “Account based in” field supplies a region. Some accounts omit it. Follow and Unfollow use X’s real controls and confirmation flow. |
| Liftoff | Open Discord in Chrome. | A local rocket launch photograph across the server rail, channels, conversation and members. The theme changes only the current client. No Nitro subscription or bot. |
| Last light | Drag a timed event in Calendar Day or Week view. Escape cancels in Calendar. | Mountain photo, dark glass cards, a swaying drag preview and quarter-hour guide. Reduced motion skips sway. Calendar owns the real drop, validation, invitations and Undo. The estimate can differ around daylight saving time. All-day events, touch and resize handles stay native. |
| Next up | In Linear, open an issue list, deselect anything to skip and spin. | Equal odds for checked, rendered issue links. The winning link opens the original issue. No assignment or status changes. |
| Record room | From Spotify’s Liked Songs or a playlist, choose Record room. Walk with WASD, arrows or the on-screen controls, drag to look, pick a record and press Play. | Next crate scrolls the playlist to load more. The room uses real loaded covers and the native player. A stale or recycled row cannot play a different song. Escape leaves. |

The visual changes run locally and can be switched off independently. A real Like, Follow or other account action persists after switching off a theme. They operate on each site's rendered interface. Virtualized lists expose a subset of the data, and layout changes can require selector updates. The regular BeeDazzle extension uses its existing User Scripts permission for JS entries. Liftoff is CSS-only. The browser kit and desktop Discord entry use the same image.

## Gold & honey

Use a separate installation of **Minecraft Java Edition 26.1.2** with the official Minecraft Launcher. You need your own game. The add-on contains no game files, credentials or mod loader. It is a small, game-specific startup add-on. It cannot attach to an already running process.

1. Put `BeeDazzle-26.1.2.jar` somewhere permanent. The launcher option is `-javaagent:` joined to the absolute path of that JAR. Avoid equals signs in the path. Use a simple path without spaces if the launcher rejects quotes.
2. Go to **Java Edition → Installations → New installation**. Select **release 26.1.2**. Under **More options**, append a space and the option to the existing JVM arguments. Keep the existing arguments. Save, select it and press Play.
3. Open a copy of a private single-player world. Press **F8** (or Fn+F8). Toggle Gold touch and Bee arrows. The world keeps these choices through restarts. They are independent per save path, seed and dimension.
4. Walk onto a block, make side contact or tap a block in reach with an empty main hand. Fire ordinary, tipped or spectral arrows. Both block and entity impacts produce twelve temporary, harmless bees. They leave after about 3.3 seconds at normal speed. At most three swarms are active at once. Existing arrows and projectiles from other sources are ignored.
5. To undo, select **Restore original blocks**. It stops gold touch and restores tracked positions still made of gold. Visit distant chunks to finish. Revisit other dimensions separately. Keep this installation until restoration is complete. To remove the add-on, use another installation or remove just its JVM option before moving the JAR.

Gold changes the actual world. Keep a backup. A mined block or later edit may be impossible to reconstruct, and manually placing gold at a recorded position looks the same as the original change. The undo journal holds up to 4,096 positions per dimension. Inventory blocks, fluids, unbreakable and technical blocks, and many non-solid shapes are excluded. Slabs, stairs, paths, carpets and farmland require clearance. Switching off Gold touch alone leaves existing gold in place. The integration stops in multiplayer or when the world is open to LAN. Bedrock, other game versions and third-party mod loaders are outside the tested configuration.

## Desktop controls

The app integration needs the shared desktop host in this checkout. Existing released copies can lack this adapter. Start the corresponding desktop build from this checkout. On Linux or Windows, the development entry point is `node desktop/host/host.mjs`. A second launch opens the already running copy, so verify which build is open. macOS uses the same shell through MacShell. In a connected private world, **Your changes → Minecraft: Java Edition** offers Apply, two live switches and Restore blocks.

The default game directory is `%APPDATA%\.minecraft` on Windows, `~/.minecraft` on Linux and `~/Library/Application Support/minecraft` on macOS. If the launcher installation has a custom game directory, set `BEEDAZZLE_MINECRAFT_HOME` to that directory when starting the desktop host. This is separate from the library directory used at compile time.

A fresh status file in `beedazzle/active.json` links the game and desktop. It contains a world hash, a time, counters and switch state. It expires after 4.5 seconds without an update. Settings and the undo journal live under `beedazzle/worlds/<hash>`. Keep that folder with the game directory. Moving a save changes its identity. The desktop writes only fixed options, without loading a world, reading a launcher account, opening debug ports or loading executable marketplace content.
