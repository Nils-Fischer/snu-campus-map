/// <reference types="node" />

// Runs an Expo agent CLI command, with Expo telemetry off unless EXPO_NO_TELEMETRY is set. Every
// Expo script goes through here, because a package script cannot set an environment variable under
// `vp run`. The agent CLI wraps the Expo CLI with plans, machine-readable output, and checks;
// commands it does not wrap go to `expo`.
//
//   vp exec node --experimental-strip-types ./scripts/expo.ts dev --ios
//
// Commands that serve or reach Metro run on this checkout's own port. Every Expo project defaults
// to port 8081, so two projects running at once collide. The port comes from a hash of this app's
// path instead: the same checkout always gets the same port. Set METRO_PORT to override.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

/** 10000–29999: above the ports dev servers usually take, below the macOS ephemeral range. */
const FIRST_PORT = 10_000;
const PORT_COUNT = 20_000;

/** The commands that start Metro or connect to it. */
const METRO_COMMANDS = new Set(["dev", "run:android", "run:ios", "smoke", "start"]);

const appRoot = fileURLToPath(new URL("..", import.meta.url));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function metroPort(): number {
  const override = process.env.METRO_PORT;
  if (override === undefined || override === "") {
    const digest = createHash("sha256").update(appRoot).digest();
    return FIRST_PORT + (digest.readUInt32BE(0) % PORT_COUNT);
  }
  const port = Number(override);
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    fail(`METRO_PORT is not a port: ${override}`);
  return port;
}

const expoArgs = process.argv.slice(2);
const command = expoArgs[0];
if (command === undefined) fail("Usage: expo.ts <agent-cli command> [args...]");

process.env.EXPO_NO_TELEMETRY ??= "1";
process.env.EXPO_NO_DOTENV = "1";

const portArgs: string[] = [];
if (METRO_COMMANDS.has(command)) {
  const port = metroPort();
  console.log(`Metro port: ${port}`);
  portArgs.push("--port", String(port));
}

const result = spawnSync("vp", ["exec", "expo-agent-cli", ...expoArgs, ...portArgs], {
  cwd: appRoot,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
