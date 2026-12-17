"use strict";
const http = require("node:http");
const https = require("node:https");
const { normalizeBackendUrl } = require("./config");
const LOOPBACK = "127.0.0.1";
const API_PREFIX = "/api/v1";
const RUNTIME_CONFIG_PATH = "/kasora-runtime-config.js";
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "host"]);
const REQUEST_HEADERS = new Set(["accept", "accept-language", "accept-encoding", "cache-control", "content-type", "content-length", "cookie", "origin", "referer", "user-agent", "authorization", "x-business-id", "if-match", "if-none-match", "if-modified-since", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site"]);
const WS_HEADERS = new Set(["accept", "cookie", "origin", "user-agent", "sec-websocket-key", "sec-websocket-version", "sec-websocket-protocol", "sec-websocket-extensions"]);
function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": String(body.length), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}
function copyRequestHeaders(source, host, websocket = false) {
  const allow = websocket ? WS_HEADERS : REQUEST_HEADERS;
  const output = {};
  for (const [name, value] of Object.entries(source)) {
    const key = name.toLowerCase();
    if (!HOP.has(key) && allow.has(key) && value !== undefined) output[key] = value;
  }
  output.host = host;
  if (websocket) { output.connection = "Upgrade"; output.upgrade = "websocket"; }
  return output;
}
function copyResponseHeaders(source, noStore = false) {
  const output = {};
  for (const [name, value] of Object.entries(source)) {
    if (!HOP.has(name.toLowerCase()) && value !== undefined) output[name] = value;
  }
  if (noStore) output["cache-control"] = "no-store";
  output["x-content-type-options"] = "nosniff";
  return output;
}
function socketError(socket, status, message) {
  if (socket.destroyed || socket.writableEnded) return;
  const body = Buffer.from(message);
  socket.end("HTTP/1.1 " + status + " " + (http.STATUS_CODES[status] || "Error") + "\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + body.length + "\r\n\r\n" + body.toString("utf8"));
}
function createGatewayServer(options = {}) {
  const listenHost = options.listenHost || LOOPBACK;
  const listenPort = options.listenPort === undefined ? 3000 : options.listenPort;
  const appHostname = options.appHostname || "localhost";
  const apiPrefix = options.apiPrefix || API_PREFIX;
  let appOrigin = options.appOrigin || ("http://" + appHostname + ":" + listenPort);
  let frontendPort = options.frontendPort || null;
  let backendUrl = normalizeBackendUrl(options.backendUrl, { packaged: options.packaged === true, allowInsecureLocalhost: options.packaged !== true });
  function isApi(pathname) { return pathname === apiPrefix || pathname.startsWith(apiPrefix + "/"); }
  function originAllowed(req, required) {
    const origin = req.headers.origin;
    return required ? origin === appOrigin : (origin === undefined || origin === appOrigin);
  }
  function proxy(req, res, targetOrigin, apiRequest = false, preserveHost = false) {
    const target = new URL(req.url, targetOrigin);
    const transport = target.protocol === "https:" ? https : http;
    const upstream = transport.request({
      protocol: target.protocol, hostname: target.hostname, port: target.port || undefined,
      method: req.method, path: target.pathname + target.search,
      headers: copyRequestHeaders(req.headers, preserveHost ? req.headers.host : target.host)
    }, (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, copyResponseHeaders(upstreamRes.headers, apiRequest));
      upstreamRes.pipe(res);
    });
    upstream.setTimeout(30000, () => upstream.destroy(new Error("upstream timeout")));
    upstream.on("error", () => {
      if (res.headersSent) return res.destroy();
      sendJson(res, apiRequest ? 502 : 503, {
        code: apiRequest ? "backend_unreachable" : "frontend_unavailable",
        detail: apiRequest ? "Kasora could not reach its configured backend. Check your connection and try again." : "Kasora's local interface is temporarily unavailable. Restart the interface and try again."
      });
    });
    req.once("aborted", () => upstream.destroy());
    res.once("close", () => { if (!res.writableFinished) upstream.destroy(); });
    req.pipe(upstream);
  }
  const server = http.createServer((req, res) => {
    const expectedHost = new URL(appOrigin).host.toLowerCase();
    if (String(req.headers.host || "").toLowerCase() !== expectedHost) return sendJson(res, 421, { code: "invalid_host", detail: "This local Kasora address is not valid." });
    const requestTarget = String(req.url || "/");
    if (!requestTarget.startsWith("/") || requestTarget.startsWith("//") || requestTarget.includes("\\")) return sendJson(res, 400, { code: "invalid_request", detail: "The request URL is invalid." });
    if (!METHODS.has(req.method)) {
      res.setHeader("Allow", "GET, HEAD, POST, PUT, PATCH, DELETE");
      return sendJson(res, 405, { code: "method_not_allowed", detail: "Method not allowed." });
    }
    if (!originAllowed(req, false)) return sendJson(res, 403, { code: "origin_not_allowed", detail: "Request origin not allowed." });
    const url = new URL(requestTarget, appOrigin);
    if (url.pathname === RUNTIME_CONFIG_PATH) {
      if (req.method !== "GET") return sendJson(res, 405, { code: "method_not_allowed", detail: "Method not allowed." });
      const runtime = { desktop: true, apiBaseUrl: "", apiPrefix, apiTimeoutMs: 15000 };
      const body = Buffer.from("window.__KASORA_RUNTIME_CONFIG__ = Object.freeze(" + JSON.stringify(runtime) + ");");
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Content-Length": String(body.length), "Cache-Control": "no-store, max-age=0", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff" });
      return res.end(body);
    }
    if (isApi(url.pathname)) {
      if (!originAllowed(req, UNSAFE.has(req.method))) return sendJson(res, 403, { code: "origin_not_allowed", detail: "Request origin not allowed." });
      if (!backendUrl) return sendJson(res, 503, { code: "backend_not_configured", detail: "The Kasora backend has not been configured for this installation yet." });
      return proxy(req, res, new URL(backendUrl), true, false);
    }
    if (UNSAFE.has(req.method) && !originAllowed(req, true)) return sendJson(res, 403, { code: "origin_not_allowed", detail: "Request origin not allowed." });
    if (!frontendPort) return sendJson(res, 503, { code: "frontend_unavailable", detail: "Kasora's local interface is starting. Retry shortly." });
    return proxy(req, res, new URL("http://" + LOOPBACK + ":" + frontendPort), false, true);
  });
  const sockets = new Set();
  server.on("connection", (socket) => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); });
  server.on("upgrade", (req, socket, head) => {
    if (String(req.headers.host || "").toLowerCase() !== new URL(appOrigin).host.toLowerCase()) return socketError(socket, 421, "This local Kasora address is not valid.");
    const requestTarget = String(req.url || "/");
    if (!requestTarget.startsWith("/") || requestTarget.startsWith("//") || requestTarget.includes("\\")) return socketError(socket, 400, "Invalid WebSocket request URL.");
    const url = new URL(requestTarget, appOrigin);
    if (url.pathname !== apiPrefix + "/voice/test-call") return socketError(socket, 404, "WebSocket endpoint not found.");
    if (!originAllowed(req, true)) return socketError(socket, 403, "Request origin not allowed.");
    if (!backendUrl) return socketError(socket, 503, "The Kasora backend has not been configured for this installation yet.");
    const target = new URL(url.pathname + url.search, backendUrl);
    const transport = target.protocol === "https:" ? https : http;
    let settled = false;
    const upstream = transport.request({
      protocol: target.protocol, hostname: target.hostname, port: target.port || undefined,
      method: "GET", path: target.pathname + target.search,
      headers: copyRequestHeaders(req.headers, target.host, true)
    });
    const fail = (status, message) => { if (settled) return; settled = true; socketError(socket, status, message); };
    upstream.on("upgrade", (response, upstreamSocket, upstreamHead) => {
      if (settled) return upstreamSocket.destroy();
      settled = true;
      sockets.add(upstreamSocket);
      upstreamSocket.once("close", () => sockets.delete(upstreamSocket));
      let headers = "";
      const raw = response.rawHeaders || [];
      for (let i = 0; i < raw.length; i += 2) headers += raw[i] + ": " + raw[i + 1] + "\r\n";
      socket.write("HTTP/1.1 " + (response.statusCode || 101) + " " + (response.statusMessage || "Switching Protocols") + "\r\n" + headers + "\r\n");
      if (upstreamHead.length) socket.write(upstreamHead);
      if (head.length) upstreamSocket.write(head);
      socket.pipe(upstreamSocket); upstreamSocket.pipe(socket);
      socket.once("error", () => upstreamSocket.destroy()); upstreamSocket.once("error", () => socket.destroy());
      socket.once("close", () => upstreamSocket.destroy()); upstreamSocket.once("close", () => socket.destroy());
    });
    upstream.on("response", (response) => { response.resume(); fail(response.statusCode || 502, "The voice connection could not be established."); });
    upstream.on("error", () => fail(502, "Kasora could not reach its configured voice service."));
    socket.once("close", () => upstream.destroy());
    upstream.end();
  });
  return {
    server,
    setFrontendPort(value) { frontendPort = Number.isInteger(value) && value > 0 && value <= 65535 ? value : null; },
    listen() {
      return new Promise((resolve, reject) => {
        const onError = (error) => { server.removeListener("listening", onListening); reject(error); };
        const onListening = () => {
          server.removeListener("error", onError);
          const address = server.address();
          const port = address && typeof address === "object" ? address.port : listenPort;
          appOrigin = "http://" + appHostname + ":" + port;
          resolve({ url: appOrigin + "/", origin: appOrigin, port, host: listenHost });
        };
        server.once("error", onError); server.once("listening", onListening); server.listen(listenPort, listenHost);
      });
    },
    close() {
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
      return new Promise((resolve, reject) => {
        if (!server.listening) return resolve();
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  };
}
module.exports = { createGatewayServer, API_PREFIX, RUNTIME_CONFIG_PATH };
