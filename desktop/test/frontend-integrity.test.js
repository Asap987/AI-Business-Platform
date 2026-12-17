"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFrontendManifest, verifyFrontendIntegrity } = require("../src/frontend-integrity");

test("frontend manifest requires Next runtime, excludes only runtime cache directories, and detects altered application files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kasora-integrity-"));
  const frontend = path.join(root, "frontend");
  fs.mkdirSync(path.join(frontend, "node_modules", "next"), { recursive: true });
  fs.writeFileSync(path.join(frontend, "server.js"), "module.exports=true;");
  fs.writeFileSync(path.join(frontend, "kasora-next-server-launcher.js"), "// launcher");
  fs.writeFileSync(path.join(frontend, "node_modules", "next", "package.json"), "{}");
  const routeCache = path.join(frontend, ".next", "server", "route-cache", "APP_PAGE", "test-hash", "$");
  const fetchCache = path.join(frontend, ".next", "cache", "fetch-cache");
  const immutableServerOutput = path.join(frontend, ".next", "server", "app", "dashboard.html");
  fs.mkdirSync(routeCache, { recursive: true });
  fs.mkdirSync(fetchCache, { recursive: true });
  fs.mkdirSync(path.dirname(immutableServerOutput), { recursive: true });
  fs.writeFileSync(path.join(routeCache, "dashboard.html"), "initial route cache");
  fs.writeFileSync(path.join(routeCache, "dashboard.meta"), "{}");
  fs.writeFileSync(path.join(routeCache, "dashboard.rsc"), "initial rsc");
  fs.writeFileSync(path.join(fetchCache, "fetch-entry"), "initial fetch cache");
  fs.writeFileSync(immutableServerOutput, "build-time app output");
  const manifest = path.join(root, "manifest.json");
  try {
    const generatedManifest = createFrontendManifest(frontend);
    const manifestPaths = generatedManifest.files.map((item) => item.path);
    assert.equal(manifestPaths.some((p) => p.startsWith(".next/server/route-cache/")), false);
    assert.equal(manifestPaths.some((p) => p.startsWith(".next/cache/fetch-cache/")), false);
    assert.equal(manifestPaths.includes(".next/server/app/dashboard.html"), true);
    fs.writeFileSync(manifest, JSON.stringify(generatedManifest));
    assert.equal(verifyFrontendIntegrity(frontend, manifest), true);

    // Next.js creates and updates these runtime caches after the first request.
    fs.writeFileSync(path.join(routeCache, "dashboard.html"), "updated route cache");
    fs.writeFileSync(path.join(routeCache, "dashboard.segments.rsc"), "new route segment");
    fs.mkdirSync(path.join(routeCache, "dashboard.segments"), { recursive: true });
    fs.writeFileSync(path.join(routeCache, "dashboard.segments", "_full.segment.rsc"), "generated segment");
    fs.writeFileSync(path.join(fetchCache, "second-fetch-entry"), "new fetch cache");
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
