"use strict";
const net = require("node:net");
const serverEntry = process.argv[2];
const expectedPort = Number(process.env.PORT);
const expectedHost = process.env.HOSTNAME || "127.0.0.1";
if (!serverEntry || !Number.isInteger(expectedPort) || expectedPort < 1 || expectedPort > 65535) throw new Error("Kasora's packaged frontend launcher received invalid startup settings.");
if (!process.parentPort || typeof process.parentPort.postMessage !== "function") throw new Error("Kasora's frontend server must run inside an Electron utility process.");
const originalListen = net.Server.prototype.listen;
let announced = false;
net.Server.prototype.listen = function (...args) {
  this.once("listening", () => {
    if (announced) return;
    const address = this.address();
    if (address && typeof address !== "string" && address.port === expectedPort && address.address === expectedHost) {
      announced = true;
      process.parentPort.postMessage({ type: "kasora-next-ready", port: address.port, address: expectedHost });
    }
  });
  return originalListen.apply(this, args);
};
require(serverEntry);
