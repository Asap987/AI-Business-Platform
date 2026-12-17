"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFrontendManifest, verifyFrontendIntegrity } = require("../src/frontend-integrity");

test("frontend manifest requires Next runtime and detects added or altered files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kasora-integrity-"));
  const frontend = path.join(root, "frontend");
  fs.mkdirSync(path.join(frontend, "node_modules", "next"), { recursive: true });
  fs.writeFileSync(path.join(frontend, "server.js"), "module.exports=true;");
  fs.writeFileSync(path.join(frontend, "kasora-next-server-launcher.js"), "// launcher");
  fs.writeFileSync(path.join(frontend, "node_modules", "next", "package.json"), "{}");
  const manifest = path.join(root, "manifest.json");
  try {
    fs.writeFileSync(manifest, JSON.stringify(createFrontendManifest(frontend)));
    assert.equal(verifyFrontendIntegrity(frontend, manifest), true);
    fs.writeFileSync(path.join(frontend, "server.js"), "module.exports=false;");
    assert.throws(() => verifyFrontendIntegrity(frontend, manifest), /integrity check/);
    fs.writeFileSync(path.join(frontend, "server.js"), "module.exports=true;");
    fs.writeFileSync(path.join(frontend, "unexpected.js"), "// unexpected");
    assert.throws(() => verifyFrontendIntegrity(frontend, manifest), /do not match/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
