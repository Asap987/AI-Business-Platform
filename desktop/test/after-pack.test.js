"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { resolveResourcesDirectory } = require("../scripts/after-pack-copy-frontend");

test("macOS Resources path is inside the staged product app bundle", () => {
  const context = {
    electronPlatformName: "darwin",
    appOutDir: "/tmp/kasora/out/mac",
    packager: { appInfo: { productFilename: "KASORA AI" } }
  };
  assert.equal(resolveResourcesDirectory(context), path.join("/tmp/kasora/out/mac", "KASORA AI.app", "Contents", "Resources"));
});

test("Windows resources path is inside win-unpacked", () => {
  const context = { electronPlatformName: "win32", appOutDir: "/tmp/kasora/out/win-unpacked" };
  assert.equal(resolveResourcesDirectory(context), path.join("/tmp/kasora/out/win-unpacked", "resources"));
});
