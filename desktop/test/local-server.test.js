"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { LOCAL_PORT, resolveServerEntry, getLocalFrontendUrl } = require("../src/local-server");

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
