"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { resolveServerEntry, findAvailablePort } = require("../src/local-server");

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

test("allocates a loopback port", async () => {
  const port = await findAvailablePort();
  assert.ok(Number.isInteger(port));
  assert.ok(port > 0 && port <= 65535);
});
