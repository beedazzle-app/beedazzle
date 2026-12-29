# Changing native Windows apps

The contract between the parts that change native Windows apps: the engine, the kits and their tests.

## Goal

Any Windows app the person picks, changed while it runs, not only Electron and Chromium apps. Saved changes come back
every time the app starts again. Everything ships inside the BeeDazzle Windows download: no Python, no compiler, no
separate installs, nothing to configure. It is reached the way everything else is: the BeeDazzle window, its built-in
Claude Code / Codex runs, and the local MCP at 127.0.0.1:8798 for any other agent.

Today Windows and Linux only have the DevTools-port engine (host/PLATFORMS.md); an app without Electron or Chromium
lands in "Other apps" and is refused. The Mac already has an in-process engine: desktop/injection.mjs
(`RuntimeInjection`, tools `attach_runtime`, `run_native_code`, `save_runtime_mod`, `undo_runtime_mod`, …) backed by
desktop/native-injection.mjs, which runs desktop/injection/native-host.py on an optional Python Frida. That protocol
(JSON lines: `status`, `modules`, `inspect-module`, `apply`, `reset`, each script with `cleanup`) is what Windows reuses.

## Not doing

- Patching .exe or .dll files on disk, DLL side-loading or proxy DLLs (breaks signatures, updates overwrite it,
  antivirus flags it, and it is the malware technique).
- Weakening anything: no disabling Defender, SmartScreen, UAC, code-integrity or protected-process rules, no
  elevating BeeDazzle to reach elevated apps.
- Games with anti-cheat, system processes, security software, browsers (the extension covers those), BeeDazzle itself.

## The three parts

### 1. Engine

- **Bundled Frida for win-x64** (arm64 if it is cheap), no Python. Pick the lightest route that works in the shipped
  app: frida-node's prebuilt binary loaded by the companion (it runs on the bundled Electron as Node,
  ELECTRON_RUN_AS_NODE=1; check its Node-API/ABI story), or a small helper process. Whatever it is speaks the same
  protocol as native-host.py so `RuntimeInjection` keeps working. Pin versions and SHA-256s in
  scripts/build-windows.mjs the way Electron is pinned; add the licence to THIRD_PARTY_LICENSES.txt; keep the
  download size in mind and say what it adds.
- **Discovery**: an app with `engine: null` reports `runtime: 'native'` plus `framework` (from its loaded modules:
  `qt5`/`qt6`, `wpf`, `winforms`, `xaml` (UWP / WinUI 2 / WinUI 3), `win32`, `java`, `flutter`, `vcl`, `wx`, `gtk`,
  `game`), `arch` (x64 / x86 / arm64) and `elevated`. Other apps become enable-able on Windows once the engine is
  available; the window's note says honestly what works for that framework.
- **Attach without restarting**, verify pid, start time and executable (CIM), match architecture (a 32-bit target
  needs the 32-bit agent or a clear refusal).
- **Reapply on start**: while an app is enabled, BeeDazzle notices it starting (process watcher) and attaches and
  reapplies its saved changes automatically. Crash-loop guard: if the app exits abnormally soon after a change was
  applied, turn the newest change off and say so in its chat.
- **Refuse with a clear message**: elevated targets while BeeDazzle is not elevated; protected processes; system
  processes (csrss, lsass, smss, wininit, winlogon, services, svchost, dwm, fontdrvhost, MsMpEng, SecurityHealth*,
  …); explorer.exe for now; anything with an anti-cheat module, driver or service loaded (EasyAntiCheat, BattlEye,
  Vanguard/vgk, FACEIT, Ricochet, nProtect GameGuard, XIGNCODE, PunkBuster, mhyprot, …); browsers; BeeDazzle.
- **Tools**: the existing runtime tools work on Windows (today they are Mac-only: native-policy.mjs,
  connected.mjs); `discover_app` reports framework and which kits apply; tool descriptions tell the agent to start
  from the kit for that framework.
- Files: desktop/injection.mjs, desktop/native-injection.mjs, desktop/native-policy.mjs, desktop/connected.mjs,
  desktop/windows-native/engine/**, desktop/host/windows.mjs, desktop/host/apps.mjs, scripts/build-windows.mjs,
  scripts/stage-windows-download.mjs, THIRD_PARTY_LICENSES.txt, test/windows-native-engine*.test.mjs.

### 2. Kits

One kit per UI framework in desktop/windows-native/kits/<name>/: a Frida JavaScript module that the engine loads into
every script it runs, so agent code can call `ctx.kit.<name>`, plus a prebuilt helper DLL where one is needed (built
in CI, pinned and hashed, shipped in the bundle). Every kit offers the same shape:

```
detect(modules) -> boolean
tree({ depth, limit }) -> [{ id, type, name, text, bounds, children }]   // at most `limit` nodes, plain JSON
style(spec) -> handle            // applies; handle.remove() undoes; also registered with ctx.onCleanup
act(id, action, value?) -> result
```

Order of work:

1. **win32** (any classic .exe, common controls): window tree (EnumChildWindows: class, text, rect), dark mode
   (DWMWA_USE_IMMERSIVE_DARK_MODE, SetPreferredAppMode / AllowDarkModeForWindow, SetWindowTheme
   "DarkMode_Explorer"), colours (GetSysColor / GetSysColorBrush hooks, WM_CTLCOLOR* through window subclassing),
   fonts (WM_SETFONT, CreateFontIndirectW), hide / move / resize child windows. All UI calls on the owning thread.
2. **qt** (Qt 5 and 6 Widgets): QApplication::setStyleSheet on the GUI thread through Qt's exported symbols, the
   object tree through QObject children; also the `-stylesheet <file>` launch flag as the no-injection fallback.
3. **xaml** (UWP, WinUI 2, WinUI 3, Windows 11 inbox apps): helper DLL using InitializeXamlDiagnosticsEx →
   IVisualTreeService / IXamlDiagnostics for the live tree, setting properties and adding resources. Windhawk and
   Visual Studio's Live Visual Tree work this way; write our own code and check licences before borrowing any.
4. **dotnet** (WPF and WinForms): managed helper loaded into the running CLR (.NET Framework through the CLR hosting
   API, .NET 5+ through hostfxr), giving the visual / logical tree and setting properties, styles and resources on
   the dispatcher thread (the way Snoop does it).
5. **uia** (any app, no injection): UI Automation tree and invoke / toggle / set value, for discovery and for checking
   a change worked.

Files: desktop/windows-native/kits/**, .github/workflows/windows-kits.yml (builds and tests the helper DLLs),
test/windows-kits*.

### 3. Test rig

- **Windows CI**: .github/workflows/windows-native.yml on `windows-latest`, on pushes to `windows-native*` branches
  and by hand. It builds small target apps (Win32 C, WinForms, WPF on .NET 8, Qt 6 Widgets, WinUI 3 if feasible, Java
  Swing), builds the BeeDazzle Windows bundle, starts its companion on a spare port with a temporary data folder,
  and drives the MCP tools end to end: attach, change, check (pixels or UI Automation, with screenshots uploaded as
  artifacts), restart the target and check the change came back, undo and check the original is back, plus the
  refusals (elevated, system process, fake anti-cheat module).

Files: .github/workflows/windows-native.yml, test/windows-native-e2e/**.
