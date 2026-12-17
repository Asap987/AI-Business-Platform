"use strict";
const fs = require("node:fs");
const path = require("node:path");
const DESKTOP_ORIGIN = "http://localhost:3000";
const DEFAULT_API_PREFIX = "/api/v1";
function normalizeBackendUrl(raw, options = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  let url;
  try { url = new URL(String(raw).trim()); }
  catch { throw new Error("The Kasora backend address is not a valid URL."); }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) {
    throw new Error("The Kasora backend address must be an origin only, without credentials, path, query or fragment.");
  }
  const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]).has(url.hostname);
  const localDevelopment = options.allowInsecureLocalhost === true && options.packaged !== true && url.protocol === "http:" && loopback;
  if (url.protocol !== "https:" && !localDevelopment) {
    throw new Error("The Kasora backend address must use HTTPS. HTTP is allowed only for a local development backend.");
  }
  return url.origin;
}
function readJsonConfig(file) {
  if (!file) return {};
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
function readDesktopConfig(options = {}) {
  const packaged = options.packaged === true;
  const resourcesPath = options.resourcesPath || "";
  const desktopDirectory = options.desktopDirectory || path.resolve(__dirname, "..");
  const configPath = packaged ? (resourcesPath ? path.join(resourcesPath, "app-config.json") : "") : path.join(desktopDirectory, "app-config.json");
  const fileConfig = readJsonConfig(configPath);
  const env = options.env || process.env;
  const rawBackendUrl = packaged ? fileConfig.backendUrl : (env.KASORA_BACKEND_URL || fileConfig.backendUrl);
  const backendUrl = normalizeBackendUrl(rawBackendUrl, { packaged, allowInsecureLocalhost: !packaged });
  return Object.freeze({ backendUrl, appOrigin: DESKTOP_ORIGIN, apiPrefix: DEFAULT_API_PREFIX });
}
module.exports = { DESKTOP_ORIGIN, DEFAULT_API_PREFIX, normalizeBackendUrl, readDesktopConfig };
