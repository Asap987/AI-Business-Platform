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

    // Finder and AppleDouble files can appear when a macOS app bundle is copied.
    fs.writeFileSync(path.join(frontend, ".DS_Store"), "Finder metadata");
    fs.writeFileSync(path.join(frontend, "._server.js"), "AppleDouble sidecar");
    fs.mkdirSync(path.join(frontend, "__MACOSX"), { recursive: true });
    fs.writeFileSync(path.join(frontend, "__MACOSX", "._server.js"), "AppleDouble metadata folder");
    assert.equal(verifyFrontendIntegrity(frontend, manifest), true);
    fs.rmSync(path.join(frontend, ".DS_Store"));
    fs.rmSync(path.join(frontend, "._server.js"));
    fs.rmSync(path.join(frontend, "__MACOSX"), { recursive: true, force: true });

    fs.writeFileSync(path.join(frontend, "server.js"), "module.exports=false;");
    assert.throws(() => verifyFrontendIntegrity(frontend, manifest), /integrity check/);
    fs.writeFileSync(path.join(frontend, "server.js"), "module.exports=true;");
    fs.writeFileSync(path.join(frontend, "unexpected.js"), "// unexpected");
    assert.throws(() => verifyFrontendIntegrity(frontend, manifest), /do not match.*unexpected: unexpected\.js/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
