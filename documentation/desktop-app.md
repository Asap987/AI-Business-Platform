# KASORA AI desktop application

## Current scope

The desktop installer contains the Next.js standalone frontend. The desktop application can render its interface without a deployed website or a separately running development server. This is a **packaged UI shell**, not a complete offline product: login, account/session checks, business records, AI, voice calls, telephony, integrations and cloud synchronization still require the configured Kasora backend and an internet connection.

No local customer-record database, offline write queue or background synchronization is included in this phase.

## Runtime architecture

The Electron main process starts an Electron-managed \`utilityProcess\` for the bundled Next.js server. That server binds to IPv4 loopback (\`127.0.0.1\)) on a dynamically reserved internal port. The desktop window uses the stable origin \`http://localhost:3000\`; a local gateway bound only to \`127.0.0.1:3000\` forwards page requests to the internal Next.js server and API requests to the configured backend.

The internal port is selected at runtime, not assumed to belong to Kasora. The utility process reports readiness over Electron's parent-process message channel only after its own server socket is listening. The main process then requests the \`/login\` route before opening the window. A different process occupying port 3000 causes startup to fail; it is never treated as the Kasora server.

Chromium maps the \`localhost\` host to IPv4 loopback for the packaged desktop process so that the window and gateway use the same local address. The gateway validates the Host header and rejects foreign Origin headers. It does not expose a public network listener.

## Backend connectivity and authentication

Desktop API calls use same-origin paths, for example \`/api/v1/auth/me\`. The gateway forwards the original request method, path, query, session cookie and \`Origin: http://localhost:3000\` to the configured backend. Backend \`Set-Cookie\` responses are relayed to the local origin. This keeps the browser's API request same-origin; it does not relax the backend's cookie, CORS or CSRF policies.

The existing backend cookie settings remain \`HttpOnly\`, \`Secure\` in production and \`SameSite=Lax\`. The gateway does not read, store or create a session token. It only relays the cookie that the browser sends. The backend remains responsible for authentication, permissions and tenant isolation.

The voice test WebSocket at \`/api/v1/voice/test-call\` is proxied through the same gateway. The gateway forwards its exact local Origin and session cookie to the backend. Other WebSocket paths are refused.

Set \`backendUrl\` in \`desktop/app-config.json\` to the **HTTPS origin** of the deployed Kasora API before making a customer build. Example: \`https://api.example.com\`. Do not include \`/api/v1\`, a path, credentials, a query or a fragment. Installed builds use only this endpoint embedded in \`resources/app-config.json\`; an environment variable cannot redirect a customer's authenticated desktop session. For local development only, \`KASORA_BACKEND_URL=http://127.0.0.1:8000\` is accepted.

The deployed backend must deliberately include the exact desktop origin \`http://localhost:3000\` in its CORS and CSRF Origin allowlists. The repository development default includes this origin. Production deployments must configure it explicitly; do not use wildcard origins or disable CSRF checks. With no endpoint configured, the interface still opens but API operations return a clear backend-not-configured response.

## Packaging and integrity checks

The frontend packaging script copies Next.js standalone output, static assets and public files, including \`node_modules/next\`, into \`desktop/build/frontend\`. It creates a SHA-256 manifest for every packaged frontend file. The electron-builder \`afterPack\` hook copies the complete frontend into the platform's application Resources folder and verifies it there. The manifest is included inside the application archive and is checked again at application startup. Missing, added or changed frontend files cause startup to fail closed.

A second CI check searches the built installer output for the packaged standalone runtime, verifies it against the manifest, starts the actual packaged Next.js server from its Resources folder, and requests \`/login\`. This verifies that the installed frontend runtime is present and runnable; it is not a full graphical Electron launch test.

## Process lifecycle and Electron security

- The Next.js server runs in Electron's \`utilityProcess\`, not through \`ELECTRON_RUN_AS_NODE\`.
- The utility process receives an allowlisted environment; API keys and unrelated environment variables are not inherited.
- Startup waits for an IPC readiness message and a successful \`/login\` health probe.
- An unexpected frontend exit takes the window to a local recovery page. Its Restart button starts a fresh managed process and reloads the app only after the new health check passes.
- Normal application quit awaits gateway and utility-process shutdown.
- The \`RunAsNode\`, \`NODE_OPTIONS\` and Node inspector environment/CLI fuses are disabled. Embedded ASAR integrity validation is enabled. The external frontend Resources folder is verified against the manifest, so the app is not restricted by the incompatible only-load-from-ASAR fuse.
- The page has no Node or Electron API exposure: context isolation, sandboxing, disabled Node integration and the empty preload remain enabled.
- Navigation and popups remain restricted to the application origin. The microphone is the only requested media permission.


## Desktop icon shape

The Windows ICO and macOS ICNS are generated from the official `frontend/public/kasora-logo.png` artwork. The generator preserves the supplied navy hub-and-nodes symbol and cream background, adds an antialiased 22.5% rounded-square mask with transparent outer corners, and verifies the corner transparency and opaque centre after writing both icon formats. The in-app mark uses a matching 23% CSS radius. The logo artwork itself is not redrawn or stretched.

## Build

\`\`\`bash
cd frontend
npm ci
npm run build

cd ../desktop
npm ci
npm test
npm run prepare:frontend
npm run dist:mac       # Intel and Apple silicon DMGs
npm run dist:win       # Windows x64 installer
npm run verify:packaged
\`\`\`

For a manual GitHub Actions installer build, the optional \`backend_url\` input accepts an HTTPS API origin. Leave it blank for a UI-only validation build. The workflow does not publish releases.

## Monterey compatibility

The desktop project uses Electron 43.10.0 as a temporary bridge for macOS Monterey 12. Electron 43 is a short-lived compatibility line, not a long-term support commitment. Node.js >=22.12.0 is required for desktop development and packaging.

A GitHub-hosted macOS build is not proof of runtime compatibility on the Intel Mac running macOS Monterey 12.7.4. The owner must install and manually test the Intel DMG before this PR can be considered release-ready.

Official references:
- [Electron utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
- [Electron parentPort](https://www.electronjs.org/docs/latest/api/parent-port)
- [Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)
- [electron-builder build hooks](https://www.electron.build/docs/features/hooks/)
- [Electron 43.10.0 release](https://releases.electronjs.org/release/v43.10.0)

## Remaining owner-side checks

1. Install the latest Intel DMG on macOS Monterey 12.7.4 and launch it without the source repository or a separate frontend server.
2. Configure a deployment whose CORS and CSRF allowlists explicitly contain \`http://localhost:3000\`; sign in and verify that the session persists and logout clears it.
3. Start a voice test call and verify microphone permission plus the WebSocket session.
4. Quit with Cmd+Q and confirm the local frontend utility process stops.
5. Force-quit and relaunch; confirm no orphaned process blocks startup.
6. Occupy port 3000 with a harmless test listener; Kasora must refuse to load it.
7. Turn off Wi-Fi; the interface should still render, while backend-dependent actions clearly report unavailable.
8. Restore connectivity and confirm backend requests work again.

Unsigned installer artifacts are for development validation only. Code signing, notarization, automatic updates and customer release are separate work and require explicit owner approval.
