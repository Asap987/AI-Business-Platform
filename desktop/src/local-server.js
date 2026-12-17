"use strict";
const fs = require("node:fs");
const net = require("node:net");
const http = require("node:http");
const path = require("node:path");
const { createGatewayServer } = require("./gateway");
const LOCAL_PORT = 3000;
const LOCAL_HOST = "127.0.0.1";
const APP_HOSTNAME = "localhost";
const SAFE_ENV_KEYS = ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "WINDIR", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "LANG", "LC_ALL"];

function resolveServerEntry(directory) {
  const entry = path.resolve(directory, "server.js");
  if (!fs.existsSync(entry) || !fs.statSync(entry).isFile()) throw new Error("The packaged Kasora frontend is missing server.js. Rebuild the desktop package.");
  if (!fs.existsSync(path.join(directory, "node_modules", "next", "package.json"))) throw new Error("The packaged Kasora frontend is missing its Next.js runtime dependencies. Rebuild the desktop package.");
  return entry;
}
function resolveLauncherEntry(directory) {
  const entry = path.resolve(directory, "kasora-next-server-launcher.js");
  if (!fs.existsSync(entry) || !fs.statSync(entry).isFile()) throw new Error("The packaged Kasora utility-process launcher is missing from the application resources. Rebuild the desktop package.");
  return entry;
}
function getLocalFrontendUrl(port = LOCAL_PORT) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("The local Kasora port is invalid.");
  return "http://" + APP_HOSTNAME + ":" + port;
}
function reservePort(host = LOCAL_HOST) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not reserve an internal Kasora frontend port.")));
        return;
      }
      const port = address.port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}
function captureChildOutput(child) {
  child.__kasoraOutputTail = "";
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream || typeof stream.on !== "function") continue;
    stream.on("data", (chunk) => {
      child.__kasoraOutputTail = (child.__kasoraOutputTail + Buffer.from(chunk).toString("utf8")).slice(-4096);
    });
  }
}
function childDiagnostic(child) {
  const raw = String(child && child.__kasoraOutputTail || "");
  if (!raw.trim()) return "";
  const safe = raw
    .replace(/\x1b\[[0-9;]*m/g, "")
    .replace(/(authorization|cookie|access[_-]?token|refresh[_-]?token|password|secret|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .trim()
    .slice(-1200);
  return safe ? "\nDiagnostic output (last 1,200 characters):\n" + safe : "";
}
function waitForUtilityReady(child, expectedPort, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.removeListener("message", onMessage);
      child.removeListener("exit", onExit);
      child.removeListener("error", onError);
      error ? reject(error) : resolve();
    };
    const onMessage = (message) => {
      if (!message || message.type !== "kasora-next-ready") return;
      if (message.port !== expectedPort || message.address !== LOCAL_HOST) {
        finish(new Error("The bundled Kasora frontend reported an unexpected listening address."));
        return;
      }
      finish();
    };
    const onExit = (code) => {
      child.__kasoraExited = true;
      finish(new Error("The bundled Kasora frontend stopped before startup completed (exit " + code + ")." + childDiagnostic(child)));
    };
    const onError = () => finish(new Error("The bundled Kasora frontend utility process could not start." + childDiagnostic(child)));
    child.on("message", onMessage);
    child.once("exit", onExit);
    child.once("error", onError);
    const timer = setTimeout(() => finish(new Error("The bundled Kasora frontend did not start within the allowed time." + childDiagnostic(child))), timeoutMs);
  });
}
function waitForExit(child, timeoutMs = 5000) {
  if (!child || child.__kasoraExited) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.removeListener("exit", finish);
      child.__kasoraExited = true;
      resolve(true);
    };
    child.once("exit", finish);
    const timer = setTimeout(() => {
      if (settled) return;
      child.removeListener("exit", finish);
      resolve(false);
    }, timeoutMs);
    try { child.kill(); } catch { finish(); }
  });
}
function probeFrontend(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    let lastError = null;
    const attempt = () => {
      if (Date.now() >= deadline) return reject(new Error(lastError ? "The bundled Kasora login route did not become healthy: " + lastError.message : "The bundled Kasora login route did not become healthy."));
      const request = http.get("http://" + LOCAL_HOST + ":" + port + "/login", (response) => {
        const status = response.statusCode || 500;
        response.resume();
        if (status >= 200 && status < 400) return resolve();
        lastError = new Error("The login route returned HTTP " + status + ".");
        setTimeout(attempt, 150);
      });
      request.setTimeout(1000, () => request.destroy(new Error("frontend probe timeout")));
      request.once("error", (error) => { lastError = error; setTimeout(attempt, 150); });
    };
    attempt();
  });
}
async function startLocalFrontend(options = {}) {
  const frontendDirectory = path.resolve(options.frontendDirectory || "");
  const serverEntry = resolveServerEntry(frontendDirectory);
  const launcherEntry = options.launcherEntry || resolveLauncherEntry(frontendDirectory);
  const parentEnv = options.env || process.env;
  const timeoutMs = options.timeoutMs || 30000;
  const port = options.port === undefined ? LOCAL_PORT : options.port;
  const utilityProcess = options.utilityProcess || require("electron").utilityProcess;
  const makeGateway = options.createGatewayServer || createGatewayServer;
  const checkFrontend = options.probeFrontend || probeFrontend;
  if (!utilityProcess || typeof utilityProcess.fork !== "function") throw new Error("This Electron build does not provide utilityProcess support.");

  let currentChild = null;
  let currentPort = null;
  let stopping = false;
  let restarting = false;
  let restartPromise = null;
  let gateway = null;

  async function launchFrontend() {
    const internalPort = await reservePort(LOCAL_HOST);
    const childEnv = {};
    for (const key of SAFE_ENV_KEYS) if (parentEnv[key] !== undefined) childEnv[key] = parentEnv[key];
    Object.assign(childEnv, { NODE_ENV: "production", HOSTNAME: LOCAL_HOST, PORT: String(internalPort), NEXT_TELEMETRY_DISABLED: "1" });
    const child = utilityProcess.fork(launcherEntry, [serverEntry], {
      cwd: frontendDirectory, env: childEnv, stdio: "pipe", serviceName: "Kasora bundled frontend"
    });
    captureChildOutput(child);
    child.once("exit", (code) => {
      child.__kasoraExited = true;
      if (currentChild !== child) return;
      currentChild = null;
      currentPort = null;
      if (gateway) gateway.setFrontendPort(null);
      if (!stopping && !restarting && typeof options.onUnexpectedExit === "function") options.onUnexpectedExit(code, childDiagnostic(child));
    });
    try {
      await waitForUtilityReady(child, internalPort, timeoutMs);
      await checkFrontend(internalPort);
      if (child.__kasoraExited) throw new Error("The bundled Kasora frontend stopped during its health check." + childDiagnostic(child));
    } catch (error) {
      const stopped = await waitForExit(child, 3000);
      if (!stopped) throw new Error(error.message + " The frontend utility process did not stop cleanly.");
      throw error;
    }
    currentChild = child;
    currentPort = internalPort;
    if (gateway) gateway.setFrontendPort(internalPort);
  }

  await launchFrontend();
  try {
    gateway = makeGateway({
      backendUrl: options.backendUrl || null, packaged: options.packaged === true,
      frontendHost: LOCAL_HOST, frontendPort: currentPort,
      listenHost: LOCAL_HOST, listenPort: port, appHostname: APP_HOSTNAME
    });
    const listening = await gateway.listen();
    return {
      url: listening.url,
      origin: listening.origin || listening.url.replace(/\/$/, ""),
      async restart() {
        if (stopping) throw new Error("The Kasora desktop application is shutting down.");
        if (restartPromise) return restartPromise;
        restarting = true;
        restartPromise = (async () => {
          const previous = currentChild;
          currentChild = null;
          currentPort = null;
          gateway.setFrontendPort(null);
          const stopped = await waitForExit(previous);
          if (!stopped) throw new Error("Kasora could not stop the previous frontend process safely. Close and reopen the application.");
          await launchFrontend();
        })();
        try { await restartPromise; }
        finally { restarting = false; restartPromise = null; }
      },
      async stop() {
        if (stopping) return;
        stopping = true;
        await gateway.close();
        const child = currentChild;
        currentChild = null;
        currentPort = null;
        const stopped = await waitForExit(child);
        if (!stopped) throw new Error("Kasora's local frontend process did not stop cleanly.");
      }
    };
  } catch (error) {
    stopping = true;
    const stopped = await waitForExit(currentChild);
    if (!stopped) throw new Error(error.message + " The frontend utility process did not stop cleanly.");
    throw error;
  }
}
module.exports = { LOCAL_PORT, LOCAL_HOST, resolveServerEntry, resolveLauncherEntry, getLocalFrontendUrl, reservePort, captureChildOutput, childDiagnostic, waitForUtilityReady, waitForExit, probeFrontend, startLocalFrontend };
