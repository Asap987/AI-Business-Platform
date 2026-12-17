"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { verifyFrontendIntegrity } = require("../src/frontend-integrity");

exports.default = async function afterPack(context) {
  const desktop = path.resolve(__dirname, "..");
  const source = path.join(desktop, "build", "frontend");
  const manifest = path.join(desktop, "assets", "frontend-manifest.json");
  const mac = context.electronPlatformName === "darwin";
  const resources = mac
    ? path.join(context.appOutDir, context.packager.appInfo.productFilename + ".app", "Contents", "Resources")
    : path.join(context.appOutDir, "resources");
  const destination = path.join(resources, "frontend");
  if (!fs.existsSync(source) || !fs.existsSync(manifest)) throw new Error("The packaged Kasora frontend or its integrity manifest is missing before afterPack.");
  fs.mkdirSync(resources, { recursive: true });
  fs.rmSync(destination, { recursive: true, force: true });
  fs.cpSync(source, destination, { recursive: true, force: true, dereference: true });
  verifyFrontendIntegrity(destination, manifest);
  if (!fs.existsSync(path.join(destination, "node_modules", "next", "package.json"))) throw new Error("The installer is missing its Next.js runtime dependency.");
  console.log("Verified standalone frontend resources at " + destination);
};
