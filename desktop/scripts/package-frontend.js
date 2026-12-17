"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createFrontendManifest } = require("../src/frontend-integrity");

const desktop = path.resolve(__dirname, "..");
const frontend = path.resolve(desktop, "..", "frontend");
const standalone = path.join(frontend, ".next", "standalone");
const output = path.join(desktop, "build", "frontend");
const manifestPath = path.join(desktop, "assets", "frontend-manifest.json");

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  throw new Error("Next.js standalone output is missing. Run npm ci and npm run build in frontend first.");
}
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.cpSync(standalone, output, { recursive: true, force: true, dereference: true });

for (const pair of [
  [path.join(frontend, ".next", "static"), path.join(output, ".next", "static")],
  [path.join(frontend, "public"), path.join(output, "public")]
]) {
  if (fs.existsSync(pair[0])) {
    fs.mkdirSync(path.dirname(pair[1]), { recursive: true });
    fs.cpSync(pair[0], pair[1], { recursive: true, force: true, dereference: true });
  }
}
// utilityProcess.fork needs a real filesystem entry point; bundle it beside the
// standalone server instead of trying to launch a script from app.asar.
fs.copyFileSync(path.join(desktop, "src", "next-server-launcher.js"), path.join(output, "kasora-next-server-launcher.js"));
const manifest = createFrontendManifest(output);
fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
console.log("Packaged standalone Kasora frontend (" + manifest.files.length + " files) at " + output);
