"use strict";
const path = require("node:path");
const fs = require("node:fs");
const { app, BrowserWindow, Menu, shell, session, dialog, utilityProcess } = require("electron");
const { resolveAppOrigin, allowNavigation, allowExternalOpen, allowPermission } = require("./security");
const { loadWindowState, saveWindowState } = require("./state");
const { startLocalFrontend } = require("./local-server");
const { readDesktopConfig } = require("./config");
const { verifyFrontendIntegrity } = require("./frontend-integrity");

const PARTITION = "persist:kasora";
let win = null;
let origin = null;
let appUrl = null;
let testBuild = false;
let localFrontend = null;
let quitCleanup = null;
let quitting = false;

// Keep Chromium localhost resolution on the same IPv4 loopback address used by the gateway.
if (app.isPackaged) app.commandLine.appendSwitch("host-resolver-rules", "MAP localhost 127.0.0.1");

function readConfig() {
  if (process.env.KASORA_APP_URL) return { appUrl: process.env.KASORA_APP_URL, testBuild: false };
  const candidates = [path.join(process.resourcesPath || "", "app-config.json"), path.join(__dirname, "..", "app-config.json")];
  for (const file of candidates) {
    try {
      const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
      if (cfg.appUrl) return { appUrl: cfg.appUrl, testBuild: cfg.testBuild === true };
    } catch {
      /* try the next place */
    }
  }
  return { appUrl: "http://localhost:3000", testBuild: false };
}

function createWindow() {
  const stateFile = path.join(app.getPath("userData"), "window-state.json");
  const state = loadWindowState(stateFile);
  win = new BrowserWindow({
    width: state.width, height: state.height, minWidth: 900, minHeight: 600, show: false, backgroundColor: "#0f172a", title: testBuild ? "KASORA AI - TEST BUILD (not for customers)" : "KASORA AI",
    webPreferences: {
      partition: PARTITION, preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, webviewTag: false, devTools: !app.isPackaged,
    },
  });
  if (state.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());
  win.on("page-title-updated", (e) => e.preventDefault());

  const persist = () => {
    if (!win || win.isDestroyed()) return;
    const b = win.getNormalBounds();
    saveWindowState(stateFile, { width: b.width, height: b.height, maximized: win.isMaximized() });
  };
  win.on("close", persist);

  win.webContents.on("did-fail-load", (_e, code, description, _failedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    win.loadFile(path.join(__dirname, "offline.html"), { query: { reason: description + " (" + code + ")" } });
  });
  load();
}

function load() {
  if (win && !win.isDestroyed()) win.loadURL(appUrl);
}

function showLocalError(reason) {
  if (!win || win.isDestroyed()) return;
  return win.loadFile(path.join(__dirname, "offline.html"), { query: { reason: String(reason || "The local interface is unavailable.") } });
}

async function retryLocalFrontend() {
  if (!localFrontend) return load();
  try {
    await localFrontend.restart();
    load();
  } catch (error) {
    await showLocalError(error && error.message ? error.message : "The local interface could not restart.");
  }
}

function guardContents(contents) {
  contents.on("will-navigate", (event, url) => {
    if (url === "kasora-retry://now") { event.preventDefault(); void retryLocalFrontend(); return; }
    if (!allowNavigation(url, origin)) {
      event.preventDefault();
      if (allowExternalOpen(url)) shell.openExternal(url);
    }
  });
  contents.on("will-redirect", (event, url) => { if (!allowNavigation(url, origin) && !url.startsWith("file:")) event.preventDefault(); });
  contents.setWindowOpenHandler(({ url }) => {
    if (allowNavigation(url, origin)) return { action: "allow" };
    if (allowExternalOpen(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

function lockDownSession() {
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => callback(allowPermission(permission, details.requestingUrl || wc.getURL(), origin, details)));
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => allowPermission(permission, requestingOrigin, origin, { mediaTypes: details.mediaType === "audio" ? ["audio"] : [] }));
  ses.setCertificateVerifyProc((_request, callback) => callback(-3));
  ses.setDevicePermissionHandler(() => false);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    try {
      if (app.isPackaged) {
        const desktopConfig = readDesktopConfig({ packaged: true, resourcesPath: process.resourcesPath });
        const frontendDirectory = path.join(process.resourcesPath, "frontend");
        const manifestPath = path.join(__dirname, "..", "assets", "frontend-manifest.json");
        verifyFrontendIntegrity(frontendDirectory, manifestPath);
        localFrontend = await startLocalFrontend({
          frontendDirectory,
          backendUrl: desktopConfig.backendUrl,
          packaged: true,
          utilityProcess,
          onUnexpectedExit: (code, diagnostic) => { void showLocalError("The bundled interface stopped unexpectedly (exit " + code + "). Restart the local interface to continue." + (diagnostic ? "\n\n" + diagnostic : "")); }
        });
        origin = new URL(localFrontend.url).origin;
        testBuild = false;
      } else {
        const cfg = readConfig();
        testBuild = cfg.testBuild;
        origin = resolveAppOrigin(cfg.appUrl, { packaged: false, testBuild });
      }
      appUrl = origin + "/";
    } catch (err) {
      dialog.showErrorBox("KASORA AI can't start", err.message + "\n\nRebuild or reinstall the application, then try again.");
      app.quit();
      return;
    }

    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
      { role: "editMenu" },
      { label: "View", submenu: [{ role: "reload" }, { role: "togglefullscreen" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }] },
      { role: "windowMenu" },
    ]));
    app.on("web-contents-created", (_event, contents) => guardContents(contents));
    lockDownSession();
    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on("before-quit", (event) => {
    if (quitting || !localFrontend) return;
    event.preventDefault();
    if (!quitCleanup) {
      quitCleanup = localFrontend.stop()
        .catch((error) => { dialog.showErrorBox("KASORA AI shutdown", error.message || "The local interface did not stop cleanly."); })
        .finally(() => { quitting = true; app.quit(); });
    }
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
