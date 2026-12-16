"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { LOCAL_PORT, resolveServerEntry, getLocalFrontendUrl, startLocalFrontend } = require("../src/local-server");

async function unusedPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function request(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).once("error", reject);
  });
}

test("resolves the packaged Next standalone server entry", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kasora-frontend-"));
  try {
    const entry = path.join(directory, "server.js");
    fs.writeFileSync(entry, "/* test server */");
    assert.equal(resolveServerEntry(directory), entry);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("rejects a missing packaged frontend instead of silently opening a remote site", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kasora-missing-"));
  try {
    assert.throws(() => resolveServerEntry(directory), /missing server\.js/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("uses the exact localhost origin allowed by the backend CORS and CSRF configuration", () => {
  assert.equal(LOCAL_PORT, 3000);
  assert.equal(getLocalFrontendUrl(), "http://localhost:3000");
  assert.equal(getLocalFrontendUrl(3001), "http://localhost:3001");
  assert.throws(() => getLocalFrontendUrl(0), /port is invalid/);
  assert.throws(() => getLocalFrontendUrl(65536), /port is invalid/);
});

test("starts only the bundled child server and stops it cleanly", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kasora-local-server-"));
  const port = await unusedPort();
  fs.writeFileSync(
    path.join(directory, "server.js"),
    'require("node:http").createServer((_req, res) => { res.statusCode = 200; res.end("kasora-test"); }).listen(Number(process.env.PORT), process.env.HOSTNAME);',
  );
  let server;
  try {
    server = await startLocalFrontend({ frontendDirectory: directory, executablePath: process.execPath, port, timeoutMs: 5000 });
    assert.equal(server.url, "http://localhost:" + port);
    assert.equal(await request("http://127.0.0.1:" + port + "/login"), 200);
  } finally {
    if (server) await server.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
