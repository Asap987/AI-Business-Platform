"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
// macOS may add Finder metadata / AppleDouble sidecars when an app bundle is
// copied between filesystems. They are not application payload and must not
// make an otherwise intact frontend fail its manifest check.
function isMacMetadata(name) {
  return name === ".DS_Store" || name.startsWith("._") || name === "__MACOSX";
}
// Next.js writes response and fetch cache entries while serving requests. These
// are runtime data, not executable application payload, so they live outside
// the immutable file manifest. Every other file remains covered by SHA-256.
const RUNTIME_CACHE_DIRECTORIES = new Set([
  ".next/server/route-cache",
  ".next/cache/fetch-cache",
]);
function collectFiles(root, relative = "") {
  const entries = fs.readdirSync(path.join(root, relative), { withFileTypes: true })
    .filter((entry) => !isMacMetadata(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const child = relative ? path.join(relative, entry.name) : entry.name;
    if (entry.isSymbolicLink()) throw new Error("The packaged frontend contains an unexpected symbolic link: " + child);
    if (entry.isDirectory()) {
      const normalized = child.split(path.sep).join("/");
      if (RUNTIME_CACHE_DIRECTORIES.has(normalized)) continue;
      files.push(...collectFiles(root, child));
    }
    else if (entry.isFile()) files.push(child.split(path.sep).join("/"));
    else throw new Error("The packaged frontend contains an unsupported filesystem entry: " + child);
  }
  return files;
}
function createFrontendManifest(frontendDirectory) {
  const root = path.resolve(frontendDirectory);
  if (!fs.statSync(root).isDirectory()) throw new Error("The standalone frontend directory is missing.");
  const files = collectFiles(root);
  if (!files.includes("server.js") || !files.includes("node_modules/next/package.json") || !files.includes("kasora-next-server-launcher.js")) throw new Error("The standalone frontend is incomplete: server.js, its Next.js runtime or the utility-process launcher is missing.");
  return { version: 1, files: files.map((relative) => {
    const bytes = fs.readFileSync(path.join(root, relative));
    return { path: relative, size: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
  }) };
}
function verifyFrontendIntegrity(frontendDirectory, manifestPath) {
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")); }
  catch { throw new Error("The packaged Kasora frontend integrity manifest is missing or unreadable."); }
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.files)) throw new Error("The packaged Kasora frontend integrity manifest has an unsupported format.");
  const root = path.resolve(frontendDirectory);
  const actual = collectFiles(root);
  const expected = new Map();
  for (const item of manifest.files) {
    if (!item || typeof item.path !== "string" || path.isAbsolute(item.path) || item.path.split(/[\\/]/).includes("..") || !/^[a-f0-9]{64}$/.test(item.sha256) || !Number.isInteger(item.size) || expected.has(item.path)) {
      throw new Error("The packaged Kasora frontend integrity manifest contains an invalid entry.");
    }
    expected.set(item.path, item);
  }
  const actualSet = new Set(actual);
  const missing = [...expected.keys()].filter((file) => !actualSet.has(file));
  const unexpected = actual.filter((file) => !expected.has(file));
  if (missing.length || unexpected.length) {
    const describe = (label, paths) => paths.length
      ? label + ": " + paths.slice(0, 8).join(", ") + (paths.length > 8 ? ", …" : "")
      : "";
    const details = [describe("missing", missing), describe("unexpected", unexpected)].filter(Boolean).join("; ");
    throw new Error(
      "The packaged Kasora frontend files do not match the application manifest" +
      (details ? " (" + details + ")" : "") +
      ". Reinstall Kasora."
    );
  }
  for (const relative of actual) {
    const item = expected.get(relative);
    const bytes = fs.readFileSync(path.join(root, relative));
    const digest = crypto.createHash("sha256").update(bytes).digest("hex");
    if (bytes.length !== item.size || digest !== item.sha256) throw new Error("The packaged Kasora frontend failed its integrity check (" + relative + "). Reinstall Kasora.");
  }
  return true;
}
module.exports = { createFrontendManifest, verifyFrontendIntegrity, RUNTIME_CACHE_DIRECTORIES };
