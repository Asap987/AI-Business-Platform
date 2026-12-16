"use strict";

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");

const LOCAL_PORT = 3000;
const LOCAL_HOST = "127.0.0.1";
const SAFE_ENV_KEYS = [
  "PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "WINDIR",
  "APPDATA", "LOCALAPPDATA", "USERPROFILE", "LANG", "LC_ALL",
];

function resolveServerEntry(frontendDirectory) {
  const entry = path.resolve(frontendDirectory, "server.js");
  if (!fs.existsSync(entry) || !fs.statSync(entry).isFile()) {
    throw new Error("The packaged Kasora frontend is missing server.js. Rebuild the desktop package.");
  }
  return entry;
}

function getLocalFrontendUrl(port = LOCAL_PORT) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("The local Kasora port is invalid.");
  }
  return "http://localhost:" + port;
}

function probe(url) {
  return new Promise((resolve) => {
    const request = http.get(url, (response) => {
      response.resume();
      resolve(response.statusCode >= 200 && response.statusCode < 400);
    });
    request.setTimeout(1000, () => request.destroy());
    request.once("error", () => resolve(false));
  });
}

async function startLocalFrontend(options = {}) {
  const frontendDirectory = path.resolve(options.frontendDirectory || "");
  const serverEntry = resolveServerEntry(frontendDirectory);
  const launcherEntry = path.join(__dirname, "next-server-launcher.js");
  const executablePath = options.executablePath || process.execPath;
  const parentEnv = options.env || process.env;
  const timeoutMs = options.timeoutMs || 30000;
  const port = options.port || LOCAL_PORT;
  const url = getLocalFrontendUrl(port);
  const childEnv = {};
  for (const key of SAFE_ENV_KEYS) {
    if (parentEnv[key] !== undefined) childEnv[key] = parentEnv[key];
  }
  Object.assign(childEnv, {
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    HOSTNAME: LOCAL_HOST,
    PORT: String(port),
    NEXT_TELEMETRY_DISABLED: "1",
  });

  const child = spawn(executablePath, [launcherEntry, serverEntry], {
    cwd: frontendDirectory,
    env: childEnv,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    windowsHide: true,
  });

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        child.removeListener("error", onError);
        child.removeListener("exit", onExit);
        child.removeListener("message", onMessage);
        error ? reject(error) : resolve();
      };
      const onError = (error) => finish(new Error("Could not start the bundled Kasora frontend: " + error.message));
      const onExit = (code, signal) => finish(new Error("The bundled Kasora frontend stopped before it became ready (code " + code + ", signal " + signal + "). Port " + port + " may already be in use."));
      const onMessage = async (message) => {
        if (!message || message.type !== "kasora-frontend-ready" || message.port !== port || message.address !== LOCAL_HOST) return;
        if (await probe("http://" + LOCAL_HOST + ":" + port + "/login")) finish();
        else finish(new Error("The bundled Kasora frontend reported ready but did not answer its health check."));
      };
      child.once("error", onError);
      child.once("exit", onExit);
      child.on("message", onMessage);
      const timeout = setTimeout(() => finish(new Error("The bundled Kasora frontend did not become ready within " + timeoutMs + "ms.")), timeoutMs);
    });
  } catch (error) {
    child.kill();
    throw error;
  }

  return {
    url,
    stop() {
      if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
      return new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        timer.unref();
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill();
      });
    },
  };
}

module.exports = { LOCAL_PORT, resolveServerEntry, getLocalFrontendUrl, startLocalFrontend };
