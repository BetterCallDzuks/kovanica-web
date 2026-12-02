#!/usr/bin/env node
/**
 * Cross-platform runner for `build:vps` that sets NITRO_PRESET=node-server
 * before invoking `vite build`.
 * Compatible with Windows (cmd/PowerShell) and POSIX (Linux/macOS).
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.NITRO_PRESET = "node-server";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");
const child = spawn(process.execPath, [viteBin, "build"], {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
