"use strict";

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const { spawn } = require("node:child_process");

function resolveServerEntry(frontendDirectory) {
  const entry = path.resolve(frontendDirectory, "server.js");
  if (!fs.existsSync(entry) || !fs.statSync(entry).isFile()) {
    throw new Error("The packaged Kasora frontend is missing server.js. Rebuild the desktop package.");
  }
  return entry;
}

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a local Kasora port."));
        return;
      }
      const { port } = address;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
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
  const executablePath = options.executablePath || process.execPath;
  const parentEnv = options.env || process.env;
  const timeoutMs = options.timeoutMs || 30000;
  const port = await findAvailablePort();
  const url = "http://127.0.0.1:" + port;

  const child = spawn(executablePath, [serverEntry], {
    cwd: frontendDirectory,
    env: {
      ...parentEnv,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: "ignore",
    windowsHide: true,
  });

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearInterval(interval);
        clearTimeout(timeout);
        child.removeListener("error", onError);
        child.removeListener("exit", onExit);
        error ? reject(error) : resolve();
      };
      const onError = (error) => finish(new Error("Could not start the bundled Kasora frontend: " + error.message));
      const onExit = (code, signal) => finish(new Error("The bundled Kasora frontend stopped before it became ready (code " + code + ", signal " + signal + ")."));
      child.once("error", onError);
      child.once("exit", onExit);
      const timeout = setTimeout(() => finish(new Error("The bundled Kasora frontend did not become ready within " + timeoutMs + "ms.")), timeoutMs);
      const interval = setInterval(async () => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        if (await probe(url + "/login")) finish();
      }, 250);
    });
  } catch (error) {
    child.kill();
    throw error;
  }

  return {
    url,
    stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    },
  };
}

module.exports = { resolveServerEntry, findAvailablePort, startLocalFrontend };
