// The Claude Code plugins `.claude/settings.json` turns on and the skills `skills-lock.json` pins. The
// repository holds only those references: each clone installs them, with `npm run setup`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const userDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");

/** The checkout tools are installed in: a worktree of it uses that one's. */
export function mainCheckout(root) {
  try {
    return path.dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim());
  } catch {
    return root;
  }
}

/**
 * The pinned skills found neither in the checkout nor among the user's own.
 * @param {string} root
 * @param {string[]} places
 */
export function missingSkills(root, places = [path.join(mainCheckout(root), ".claude", "skills"), path.join(userDir(), "skills")]) {
  const { skills } = JSON.parse(readFileSync(path.join(root, "skills-lock.json"), "utf8"));
  return Object.keys(skills).filter((name) => !places.some((place) => existsSync(path.join(place, name, "SKILL.md"))));
}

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
  const file = path.join(userDir(), "plugins", "installed_plugins.json");
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    if (err?.code === "ENOENT") return {};
    throw err;
  }
}
