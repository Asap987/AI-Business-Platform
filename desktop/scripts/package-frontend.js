"use strict";

const fs = require("node:fs");
const path = require("node:path");

const desktopDirectory = path.resolve(__dirname, "..");
const repositoryDirectory = path.resolve(desktopDirectory, "..");
const frontendDirectory = path.join(repositoryDirectory, "frontend");
const standaloneDirectory = path.join(frontendDirectory, ".next", "standalone");
const outputDirectory = path.join(desktopDirectory, "build", "frontend");

function copyDirectory(source, destination) {
  if (!fs.existsSync(source)) return;
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true, force: true });
}

if (!fs.existsSync(path.join(standaloneDirectory, "server.js"))) {
  throw new Error("Next.js standalone output is missing. Run npm ci and npm run build in frontend first.");
}

fs.rmSync(outputDirectory, { recursive: true, force: true });
copyDirectory(standaloneDirectory, outputDirectory);
copyDirectory(
  path.join(frontendDirectory, ".next", "static"),
  path.join(outputDirectory, ".next", "static"),
);
copyDirectory(
  path.join(frontendDirectory, "public"),
  path.join(outputDirectory, "public"),
);

console.log("Packaged standalone Kasora frontend at " + outputDirectory);
