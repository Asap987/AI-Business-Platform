"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { resolveServerEntry, resolveLauncherEntry, getLocalFrontendUrl, startLocalFrontend } = require("../src/local-server");

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kasora-frontend-"));
  fs.mkdirSync(path.join(dir, "node_modules", "next"), { recursive: true });
  fs.writeFileSync(path.join(dir, "server.js"), "// fixture");
  fs.writeFileSync(path.join(dir, "kasora-next-server-launcher.js"), "// utility launcher fixture");
  fs.writeFileSync(path.join(dir, "node_modules", "next", "package.json"), "{}");
  return dir;
}
function utility(ready = true, earlyExit = false) {
  const children = [];
  const calls = [];
  return {
    children, calls,
    fork(modulePath, args, options) {
      calls.push({ modulePath, args, options });
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.kill = () => {
        if (!child.__kasoraExited) setImmediate(() => child.emit("exit", 0));
        return true;
      };
      children.push(child);
      if (earlyExit) setImmediate(() => { child.stderr.write("Error: Cannot find module next"); child.emit("exit", 1); });
      else if (ready) setImmediate(() => child.emit("message", { type: "kasora-next-ready", port: Number(options.env.PORT), address: "127.0.0.1" }));
      return child;
    }
  };
}
function gatewayFactory() {
  const instances = [];
  return {
    instances,
    create(options) {
      let internalPort = options.frontendPort;
      const instance = {
        options,
        async listen() { return { url: "http://localhost:3000/", origin: "http://localhost:3000", port: 3000 }; },
        setFrontendPort(value) { internalPort = value; },
        async close() { instance.closed = true; },
        get frontendPort() { return internalPort; }
      };
      instances.push(instance);
      return instance;
    }
  };
}

test("requires standalone server and the installed Next runtime dependency", () => {
  const dir = fixture();
  try {
    assert.equal(resolveServerEntry(dir), path.join(dir, "server.js"));
    assert.equal(resolveLauncherEntry(dir), path.join(dir, "kasora-next-server-launcher.js"));
    fs.rmSync(path.join(dir, "node_modules"), { recursive: true, force: true });
    assert.throws(() => resolveServerEntry(dir), /runtime dependencies/);
    fs.mkdirSync(path.join(dir, "node_modules", "next"), { recursive: true });
    fs.rmSync(path.join(dir, "kasora-next-server-launcher.js"));
    assert.throws(() => resolveLauncherEntry(dir), /utility-process launcher/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test("keeps the fixed public app origin for backend Origin checks", () => {
  assert.equal(getLocalFrontendUrl(), "http://localhost:3000");
  assert.throws(() => getLocalFrontendUrl(0), /port is invalid/);
});
test("utility process gets a minimal environment and clean shutdown is awaited", async () => {
  const dir = fixture();
  const child = utility();
  const gateway = gatewayFactory();
  try {
    const server = await startLocalFrontend({
      frontendDirectory: dir, utilityProcess: child,
      createGatewayServer: gateway.create.bind(gateway), probeFrontend: async () => {},
      env: { PATH: "/usr/bin", OPENAI_API_KEY: "must-not-leak", ELECTRON_RUN_AS_NODE: "1" }
    });
    assert.equal(server.url, "http://localhost:3000/");
    assert.equal(child.calls[0].options.env.OPENAI_API_KEY, undefined);
    assert.equal(child.calls[0].options.env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(child.calls[0].options.env.HOSTNAME, "127.0.0.1");
    await server.stop();
    assert.equal(gateway.instances[0].closed, true);
    assert.equal(child.children[0].__kasoraExited, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test("restart replaces the managed process after the prior process exits", async () => {
  const dir = fixture();
  const child = utility();
  const gateway = gatewayFactory();
  try {
    const server = await startLocalFrontend({ frontendDirectory: dir, utilityProcess: child, createGatewayServer: gateway.create.bind(gateway), probeFrontend: async () => {} });
    await server.restart();
    assert.equal(child.children.length, 2);
    assert.equal(child.children[0].__kasoraExited, true);
    await server.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test("startup fails closed if the utility process never reports readiness", async () => {
  const dir = fixture();
  const child = utility(false);
  const gateway = gatewayFactory();
  try {
    await assert.rejects(startLocalFrontend({
      frontendDirectory: dir, utilityProcess: child,
      createGatewayServer: gateway.create.bind(gateway), probeFrontend: async () => {}, timeoutMs: 20
    }), /did not start within/);
    assert.equal(child.children[0].__kasoraExited, true);
    assert.equal(gateway.instances.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("startup errors include bounded utility-process diagnostics", async () => {
  const dir = fixture();
  const child = utility(false, true);
  const gateway = gatewayFactory();
  try {
    await assert.rejects(startLocalFrontend({
      frontendDirectory: dir, utilityProcess: child,
      createGatewayServer: gateway.create.bind(gateway), probeFrontend: async () => {}, timeoutMs: 1000
    }), /Cannot find module next/);
    assert.equal(gateway.instances.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
