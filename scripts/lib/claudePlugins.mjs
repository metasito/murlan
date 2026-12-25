// The Claude Code plugins `.claude/settings.json` turns on. Committing one does not install it: each
// clone does, with `npm run setup`.
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const settings = (root) => JSON.parse(readFileSync(path.join(root, ".claude", "settings.json"), "utf8"));

/** The marketplaces those plugins come from, as `claude plugin marketplace add` takes them. */
export function marketplaces(root) {
  return ["anthropics/claude-plugins-official", ...Object.values(settings(root).extraKnownMarketplaces ?? {}).map((m) => m.source.repo)];
}

/** @param {string} root @returns {string[]} */
export function wantedPlugins(root) {
  const { enabledPlugins } = settings(root);
  const wanted = Object.entries(enabledPlugins).filter(([, on]) => on === true).map(([id]) => id);
  const odd = wanted.filter((id) => !/^[\w-]+@[\w-]+$/.test(id));
  if (odd.length > 0) throw new Error(`.claude/settings.json names a plugin that is not <name>@<marketplace>: ${odd.join(", ")}`);
  return wanted;
}

/**
 * The wanted plugins this machine has not installed for itself or for a checkout of this repository.
 * @param {string[]} wanted
 * @param {{ plugins?: Record<string, { scope: string, projectPath?: string }[]> }} installed
 * @param {string} root
 */
export function missingPlugins(wanted, installed, root) {
  const here = (entry) => entry.scope === "user" || (entry.projectPath !== undefined && path.resolve(entry.projectPath) === path.resolve(root));
  return wanted.filter((id) => !(installed.plugins?.[id] ?? []).some(here));
}

/** What Claude Code records as installed here; nothing, when it has never run. */
export function installedPlugins() {
  const file = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "plugins", "installed_plugins.json");
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    if (err?.code === "ENOENT") return {};
    throw err;
  }
}
