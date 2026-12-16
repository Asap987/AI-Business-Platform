"use strict";

const net = require("node:net");
const serverEntry = process.argv[2];
const expectedPort = Number(process.env.PORT);
const expectedHost = process.env.HOSTNAME || "127.0.0.1";

if (!serverEntry || !Number.isInteger(expectedPort)) {
  throw new Error("Kasora's packaged frontend launcher received invalid startup settings.");
}

// Confirm readiness from the child that actually owns the listening socket.
// A separate process already occupying localhost:3000 must never be mistaken
// for the bundled Kasora server.
const originalListen = net.Server.prototype.listen;
let announced = false;
net.Server.prototype.listen = function (...args) {
  this.once("listening", () => {
    if (announced) return;
    const address = this.address();
    if (
      address &&
      typeof address !== "string" &&
      address.port === expectedPort &&
      (address.address === expectedHost || address.address === "::ffff:127.0.0.1")
    ) {
      announced = true;
      if (typeof process.send === "function") {
        process.send({ type: "kasora-frontend-ready", port: address.port, address: expectedHost });
      }
    }
  });
  return originalListen.apply(this, args);
};

require(serverEntry);
