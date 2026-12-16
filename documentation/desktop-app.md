# KASORA AI desktop app (Windows and macOS) — status

Folder: `desktop/`. Added 2026-11-27. It is a **thin, locked-down window around the web app** (Electron), not a second copy of the product.

## Design decisions
- The web app and the backend stay the single source of truth: accounts, permissions, tenant isolation, the privacy gate and every provider key remain **server-side**. The desktop app holds no API keys, no database, no business data except the browser-style sign-in cookie kept in its own storage.
- Updates to the product reach desktop users immediately because the window loads the deployed web app. The installer only changes when the shell itself changes.
- Sign-in cookies live in a separate persistent store (`persist:kasora`). The backend must therefore allow the app's origin exactly as it does for the browser (cookies, CORS/Origin checks). Nothing was changed in the backend for this.

## macOS Monterey compatibility (temporary bridge, updated 2026-12-16)

- The desktop shell is pinned to **Electron 43.10.0**, the newest stable release on the Electron 43 maintenance line as of 2026-12-16. Electron 44 and later require macOS 13 (Ventura) or later; Electron 43 is the final major line that can run on macOS 12 (Monterey).
- This is a **temporary compatibility bridge**. Electron 43 is scheduled to reach end of support on **2027-01-05**. Do not treat this version as a long-term supported customer desktop platform. Before that date, move the development/packaging environment to macOS 13 or later and adopt a currently supported Electron major, or establish another supported platform plan.
- Desktop development and packaging require **Node.js >=22.12.0**. The `engines` field in `desktop/package.json` records this requirement. The repository's desktop CI and installer workflow already use Node.js 22, which satisfies it when the selected 22.x patch is 22.12.0 or later.
- Node.js 22 x64 is available for Intel Macs and its release builds support macOS 11 or later. The standalone Node version used to install/build the shell is separate from the Node runtime embedded inside Electron.
- The macOS packaging workflow uses a GitHub-hosted macOS runner; that is **not proof of runtime compatibility on macOS 12.7.4**. The packaged Intel build still needs to be installed and launched on the owner's actual Monterey Mac, with sign-in, microphone permission, navigation, offline handling and window state checked.
- Official references: [Electron 43.10.0 release](https://releases.electronjs.org/release/v43.10.0), [Electron breaking changes](https://www.electronjs.org/docs/latest/breaking-changes/), and [Electron release schedule](https://releases.electronjs.org/schedule).

## Security rules (all in `desktop/src/security.js`, unit-tested, and checked in a real Electron window under a virtual display)
- Packaged builds load **https only**; `http` is accepted only for `localhost` in development; no user name or password in the address.
- The page gets no Node, no `require`, no Electron objects (context isolation, sandbox, empty preload).
- Navigation and popups are limited to the app's own origin, in **every** window (a gap found and fixed during testing: popups first escaped the guard). Other sites open in the normal browser, `https` only. `file:`, `smb:`, `ms-msdt:` and similar links are refused.
- Permissions: only the **microphone**, only for the app's own pages (test calls). Camera, location, notifications, clipboard, devices are refused. Verified: microphone granted; camera, location and notifications denied.
- Bad certificates are never accepted. Developer tools are off in packaged builds. One window instance at a time. No telemetry, no auto-updater.
- If the app cannot be reached, a local offline page with "Try again" is shown.

## Installers (added 2026-12-01)
- **Windows** (x64, `.exe` NSIS) and **macOS** (Intel and Apple silicon, `.dmg`) are built by the GitHub Actions workflow *Desktop installers*, because macOS installers can only be built on a Mac and Windows installers need Windows tooling that is not available in Claude's Linux workspace (a local attempt failed at the Windows step and its output was discarded).
- With no address given, the workflow makes **TEST builds**: the window title says "TEST BUILD (not for customers)" and the app opens `http://localhost:3000`, so you can try it on one computer with the web app running locally. Only localhost http is accepted in a test build; every other address must be https.
- With an https address (run it by hand from the Actions tab and fill in `app_url`) it makes a customer build for that address.
- The workflow runs automatically on pushes to `feature/frontend-shell-and-voice-foundation` that change `desktop/` (or this workflow), and on pull requests targeting `feature/frontend-shell-and-voice-foundation` or `chatgpt/ci-quality-gates` when desktop files change. It can also be run by hand. Download the `.exe` / `.dmg` from the run's **Artifacts**. Pull-request builds are for validation only; nothing is published or released.
- Unsigned: Windows SmartScreen shows "unknown publisher" (More info > Run anyway); on macOS right-click the app > Open, or allow it in System Settings > Privacy & Security. Do not give unsigned installers to customers.
- Claude could not start or watch the run itself (its GitHub CLI token is invalid), so whether the first run succeeds is **unknown** until you look at the Actions tab.

## Build and run
```
cd desktop
npm ci
KASORA_APP_URL=http://localhost:3000 npm start     # development, against the local web app
npm test                                          # 6 unit tests, no display needed
```
Installers: set `appUrl` in `desktop/app-config.json` (https only) or use the manual GitHub Actions workflow **Desktop installers** (`.github/workflows/desktop.yml`), which builds `.exe` (Windows, NSIS) and `.dmg` (macOS) as downloadable artifacts. Nothing is published automatically.

## Verified, and not verified
- Previous verification was performed on Linux with Electron 45.5.0. The Electron 43.10.0 pin must pass a fresh clean install, the 6 unit tests and packaging checks before it is considered verified.
- **Not verified:** actual Windows and macOS installers (the workflow has not been seen to run), installing/opening on either OS, the real KASORA web app's sign-in inside the shell (cookie/Origin behaviour on a real deployed domain), microphone on those systems.
- A single-sign-on or payment page on another domain would be blocked in the window (it opens in the browser instead). None exists today.

## Needs the owner
1. A deployed https address for the web app and API (same site, or cookies configured for cross-site use).
2. **Code signing**: a Windows certificate and an Apple Developer ID plus notarisation. Without them Windows shows "unknown publisher" and macOS blocks the app. Certificates are personal purchases/accounts, so Claude has not touched them.
3. An app icon (`desktop/assets/`, `icon.ico` / `icon.icns` / 1024 px PNG). The default Electron icon is used until then.
4. A decision on automatic updates (needs signing and a place to host releases).

## Not done on purpose
- Staff softphone or calling inside the desktop app: separate work, and real telephony still needs the provider approval steps in `telephony-telnyx.md`.
- Mac App Store / Microsoft Store packaging.
