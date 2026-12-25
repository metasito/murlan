// `npm run setup`: everything a clone needs beyond Node, on any machine, safe to run again. Builtins
// only, since it runs before the install. `npm run toolchain` then reports what is still missing.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installedPlugins, mainCheckout, marketplaces, missingPlugins, missingSkills, wantedPlugins } from "./lib/claudeTools.mjs";
import { runBin } from "./lib/proc.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Ponytail keeps a cost log of every session on the machine unless told not to. */
const CONFIG = { "ponytail@ponytail": ["--config", "ledger=false"] };
/** The first release line that pins a skill to a commit and checks its hash; a floating version could change what "checks" means. */
const SKILLS_CLI = "skills@1.12.2";
const claudeOnly = process.argv.includes("--claude");
process.env.DO_NOT_TRACK ??= "1";

const run = (command, args, stdio = "inherit") => {
  try {
    runBin(command, args, { cwd: root, stdio });
    return true;
  } catch {
    return false;
  }
};

const failed = [];
const step = (command, ...args) => {
  console.log(`\n> ${command} ${args.join(" ")}`);
  if (!run(command, args)) failed.push(`${command} ${args.join(" ")}`);
};

if (!claudeOnly) {
  step("npm", "ci", "--no-audit", "--no-fund");
  step("npx", "playwright", "install", "chromium", "chromium-headless-shell");
}

if (missingSkills(root).length > 0) step("npx", "--yes", SKILLS_CLI, "install", "--frozen-lockfile", "--agent", "claude-code", "--copy");

const plugins = missingPlugins(wantedPlugins(root), installedPlugins(), mainCheckout(root));
if (plugins.length > 0 && run("claude", ["--version"], "ignore")) {
  for (const marketplace of marketplaces(root)) step("claude", "plugin", "marketplace", "add", marketplace);
  for (const plugin of plugins) step("claude", "plugin", "install", plugin, "--scope", "project", ...(CONFIG[plugin] ?? []));
} else if (plugins.length > 0) {
  console.log("\nClaude Code is not on PATH: its plugins are left out. Install it, then `npm run setup -- --claude`.");
}

if (!claudeOnly) run("npm", ["run", "toolchain"]);
if (failed.length > 0) {
  console.error(`\nsetup: these steps failed:\n${failed.map((f) => `  ${f}`).join("\n")}`);
  process.exit(1);
}
