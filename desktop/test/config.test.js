"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { normalizeBackendUrl, readDesktopConfig } = require("../src/config");

test("packaged backend endpoints require HTTPS and an origin-only URL", () => {
  assert.equal(normalizeBackendUrl("https://api.kasora.example/"), "https://api.kasora.example");
  for (const value of ["http://api.example", "https://user:pass@api.example", "https://api.example/v1", "https://api.example?x=1"]) {
    assert.throws(() => normalizeBackendUrl(value, { packaged: true }));
  }
});
test("packaged configuration ignores environment overrides", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kasora-config-"));
  const resources = path.join(root, "resources");
  fs.mkdirSync(resources);
  fs.writeFileSync(path.join(resources, "app-config.json"), JSON.stringify({ backendUrl: "https://api.kasora.example" }));
  try {
    const config = readDesktopConfig({ packaged: true, resourcesPath: resources, env: { KASORA_BACKEND_URL: "https://attacker.example" } });
    assert.equal(config.backendUrl, "https://api.kasora.example");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test("plain HTTP backend is allowed only for development loopback", () => {
  assert.equal(normalizeBackendUrl("http://127.0.0.1:8000", { allowInsecureLocalhost: true }), "http://127.0.0.1:8000");
  assert.throws(() => normalizeBackendUrl("http://example.com", { allowInsecureLocalhost: true }));
});
