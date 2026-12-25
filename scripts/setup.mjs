// `npm run setup`: everything a clone needs beyond Node, on any machine, safe to run again. Builtins
// only, since it runs before the install. `npm run toolchain` then reports what is still missing.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { marketplaces, wantedPlugins } from "./lib/claudePlugins.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Ponytail keeps a cost log of every session on the machine unless told not to. */
const CONFIG = { "ponytail@ponytail": ["--config", "ledger=false"] };
const pluginsOnly = process.argv.includes("--plugins");

/** npm, npx and claude are `.cmd` shims on Windows, which only a shell starts; every argument here is a constant or a checked plugin id. */
const run = (command, ...args) => {
  console.log(`\n> ${command} ${args.join(" ")}`);
  return spawnSync(command, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" }).status === 0;
};

const failed = [];
const step = (command, ...args) => run(command, ...args) || failed.push(`${command} ${args.join(" ")}`);

if (!pluginsOnly) {
  step("npm", "ci", "--no-audit", "--no-fund");
  step("npx", "playwright", "install", "chromium", "chromium-headless-shell");
}

if (spawnSync("claude", ["--version"], { stdio: "ignore", shell: process.platform === "win32" }).status === 0) {
  for (const marketplace of marketplaces(root)) step("claude", "plugin", "marketplace", "add", marketplace);
  for (const plugin of wantedPlugins(root)) step("claude", "plugin", "install", plugin, "--scope", "project", ...(CONFIG[plugin] ?? []));
} else {
  console.log("\nClaude Code is not on PATH: its plugins are left out. Install it, then `npm run setup -- --plugins`.");
}

if (!pluginsOnly) run("npm", "run", "toolchain");
if (failed.length > 0) {
  console.error(`\nsetup: these steps failed:\n${failed.map((f) => `  ${f}`).join("\n")}`);
  process.exit(1);
}
