"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const { createGatewayServer } = require("../src/gateway");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}
function close(server) {
  return new Promise((resolve) => {
    if (!server.listening) return resolve();
    server.close(() => resolve());
  });
}
function request(port, pathname, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: "127.0.0.1", port, path: pathname, method: options.method || "GET",
      headers: Object.assign({ host: "localhost:" + port }, options.headers || {})
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.once("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

test("runtime config is non-cacheable and makes the desktop API same-origin", async () => {
  const gateway = createGatewayServer({ listenPort: 0 });
  const info = await gateway.listen();
  try {
    const response = await request(info.port, "/kasora-runtime-config.js");
    assert.equal(response.status, 200);
    assert.match(response.headers["cache-control"], /no-store/);
    assert.match(response.body, /"apiBaseUrl":""/);
    assert.match(response.body, /"desktop":true/);
  } finally { await gateway.close(); }
});

test("API proxy preserves Origin and session cookie and relays Set-Cookie", async () => {
  let observed;
  const backend = http.createServer((req, res) => {
    observed = { origin: req.headers.origin, cookie: req.headers.cookie, path: req.url };
    res.writeHead(200, { "Set-Cookie": "session=rotated; HttpOnly; Secure; SameSite=Lax; Path=/" });
    res.end("{\\"ok\\":true}");
  });
  const backendPort = await listen(backend);
  const gateway = createGatewayServer({ backendUrl: "http://127.0.0.1:" + backendPort, listenPort: 0 });
  const info = await gateway.listen();
  try {
    const response = await request(info.port, "/api/v1/auth/login", {
      method: "POST", headers: { origin: info.origin, cookie: "session=prior", "content-type": "application/json" }, body: "{}"
    });
    assert.equal(response.status, 200);
    assert.match(response.headers["set-cookie"].join(";"), /HttpOnly/);
    assert.deepEqual(observed, { origin: info.origin, cookie: "session=prior", path: "/api/v1/auth/login" });
  } finally { await gateway.close(); await close(backend); }
});

test("gateway rejects foreign Origin and malformed proxy targets before contacting backend", async () => {
  let backendHit = false;
  const backend = http.createServer((_req, res) => { backendHit = true; res.end("unexpected"); });
  const backendPort = await listen(backend);
  const gateway = createGatewayServer({ backendUrl: "http://127.0.0.1:" + backendPort, listenPort: 0 });
  const info = await gateway.listen();
  try {
    assert.equal((await request(info.port, "/api/v1/auth/logout", { method: "POST", headers: { origin: "https://attacker.example" } })).status, 403);
    assert.equal((await request(info.port, "//attacker.example/api/v1/auth/me")).status, 400);
    assert.equal(backendHit, false);
  } finally { await gateway.close(); await close(backend); }
});

test("backend not configured leaves local interface gateway available and returns a safe API error", async () => {
  const gateway = createGatewayServer({ listenPort: 0 });
  const info = await gateway.listen();
  try {
    const response = await request(info.port, "/api/v1/auth/me");
    assert.equal(response.status, 503);
    assert.equal(JSON.parse(response.body).code, "backend_not_configured");
  } finally { await gateway.close(); }
});

test("voice WebSocket forwards cookie and Origin to the backend", async () => {
  let observed;
  let backendSocket = null;
  const backend = http.createServer();
  backend.on("upgrade", (req, socket) => {
    backendSocket = socket;
    observed = { origin: req.headers.origin, cookie: req.headers.cookie };
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\nWS-READY");
  });
  const backendPort = await listen(backend);
  const gateway = createGatewayServer({ backendUrl: "http://127.0.0.1:" + backendPort, listenPort: 0 });
  const info = await gateway.listen();
  try {
    const received = await new Promise((resolve, reject) => {
      const client = net.connect(info.port, "127.0.0.1");
      let data = "";
      const timer = setTimeout(() => { client.destroy(); reject(new Error("WebSocket gateway timed out")); }, 3000);
      client.on("data", (chunk) => {
        data += chunk.toString("utf8");
        if (data.includes("WS-READY")) { clearTimeout(timer); resolve(data); client.destroy(); }
      });
      client.once("error", (error) => { clearTimeout(timer); reject(error); });
      client.once("connect", () => client.write([
        "GET /api/v1/voice/test-call HTTP/1.1", "Host: localhost:" + info.port,
        "Origin: " + info.origin, "Connection: Upgrade", "Upgrade: websocket",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13",
        "Cookie: session=voice-session", "", ""
      ].join("\r\n")));
    });
    assert.match(received, /101 Switching Protocols/);
    assert.deepEqual(observed, { origin: info.origin, cookie: "session=voice-session" });
  } finally { await gateway.close(); if (backendSocket) backendSocket.destroy(); await close(backend); }
});

test("voice WebSocket refuses foreign Origin before contacting backend", async () => {
  let backendHit = false;
  const backend = http.createServer();
  backend.on("upgrade", (_req, socket) => { backendHit = true; socket.destroy(); });
  const backendPort = await listen(backend);
  const gateway = createGatewayServer({ backendUrl: "http://127.0.0.1:" + backendPort, listenPort: 0 });
  const info = await gateway.listen();
  try {
    const response = await new Promise((resolve, reject) => {
      const client = net.connect(info.port, "127.0.0.1");
      let data = "";
      const timer = setTimeout(() => { client.destroy(); reject(new Error("rejected WebSocket did not finish")); }, 2000);
      client.on("data", (chunk) => {
        data += chunk.toString("utf8");
        if (data.includes("403")) { clearTimeout(timer); resolve(data); client.destroy(); }
      });
      client.once("error", (error) => { clearTimeout(timer); reject(error); });
      client.once("connect", () => client.write([
        "GET /api/v1/voice/test-call HTTP/1.1", "Host: localhost:" + info.port,
        "Origin: https://attacker.example", "Connection: Upgrade", "Upgrade: websocket",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13", "", ""
      ].join("\r\n")));
    });
    assert.match(response, /403/);
    assert.equal(backendHit, false);
  } finally { await gateway.close(); await close(backend); }
});
