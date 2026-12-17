"use strict";
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { verifyFrontendIntegrity } = require("../src/frontend-integrity");

const root = path.resolve(process.argv[2] || path.join(__dirname, "..", "dist"));
const manifest = path.join(__dirname, "..", "assets", "frontend-manifest.json");

function findFrontends(directory, depth = 0, found = []) {
  if (depth > 9) return found;
  let entries;
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return found; }
  if (fs.existsSync(path.join(directory, "server.js")) && fs.existsSync(path.join(directory, "node_modules", "next", "package.json")) && fs.existsSync(path.join(directory, "kasora-next-server-launcher.js"))) {
    found.push(directory);
    return found;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git") findFrontends(path.join(directory, entry.name), depth + 1, found);
  }
  return found;
}
function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address && typeof address === "object" ? address.port : null;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}
function requestLogin(port) {
  return new Promise((resolve, reject) => {
    const request = http.get({ hostname: "127.0.0.1", port, path: "/login", timeout: 3000 }, (response) => {
      response.resume();
      resolve(response.statusCode || 500);
    });
    request.once("timeout", () => request.destroy(new Error("login route request timed out")));
    request.once("error", reject);
  });
}
async function smoke(frontend) {
  verifyFrontendIntegrity(frontend, manifest);
  const port = await reservePort();
  const env = {};
  for (const key of ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "WINDIR", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "LANG", "LC_ALL"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  Object.assign(env, { NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port), NEXT_TELEMETRY_DISABLED: "1" });
  const child = spawn(process.execPath, [path.join(frontend, "server.js")], {
    cwd: frontend, env, stdio: "ignore", windowsHide: true
  });
  let exited = false;
  child.once("exit", () => { exited = true; });
  try {
    const deadline = Date.now() + 30000;
    let status = 0;
    let lastError = null;
    while (Date.now() < deadline && !exited) {
      try {
        status = await requestLogin(port);
        if (status >= 200 && status < 400) break;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    if (exited) throw new Error("The packaged Next.js server exited before /login became available.");
    if (!(status >= 200 && status < 400)) throw new Error("The packaged /login route did not become ready. HTTP " + status + (lastError ? "; " + lastError.message : ""));
    // A real route request can create Next.js runtime cache files. Verify a
    // second time to ensure those writable cache entries do not poison the next
    // app launch, while immutable app files are still checked.
    verifyFrontendIntegrity(frontend, manifest);
    console.log("Packaged frontend launch check passed: /login returned HTTP " + status + " and integrity remained valid after Next.js generated its runtime cache at " + frontend);
  } finally {
    if (!exited) child.kill("SIGTERM");
    await new Promise((resolve) => {
      if (exited) return resolve();
      const timer = setTimeout(resolve, 5000);
      child.once("exit", () => { clearTimeout(timer); resolve(); });
    });
  }
}
(async () => {
  const frontends = findFrontends(root);
  if (!frontends.length) throw new Error("No packaged frontend with server.js, Next.js runtime dependencies and the utility launcher was found under " + root);
  for (const frontend of frontends) await smoke(frontend);
  console.log("Verified " + frontends.length + " packaged frontend resource set(s).");
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
