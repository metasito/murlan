// The Claude Code plugins `.claude/settings.json` turns on and the skills `skills-lock.json` pins. The
// repository holds only those references: each clone installs them, with `npm run setup`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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

/** @param {string} root @returns {[string, string][]} each pinned skill with its content hash */
const pinnedSkills = (root) =>
  Object.entries(JSON.parse(readFileSync(path.join(root, "skills-lock.json"), "utf8")).skills).map(([name, pin]) => [name, pin.computedHash]);

/** Which hash of each skill `npm run setup` last installed: nothing in a skill's own files says. */
const stampOf = (root) => path.join(root, ".claude", "skills", ".installed.json");

/** @param {string} root the main checkout */
export function stampSkills(root) {
  writeFileSync(stampOf(root), JSON.stringify(Object.fromEntries(pinnedSkills(root))));
}

/**
 * The pinned skills `root` lacks or holds at another hash. The user's own copy counts whatever its version: it is theirs.
 * @param {string} root the main checkout
 * @param {string} own
 */
export function missingSkills(root, own = path.join(userDir(), "skills")) {
  const stamp = existsSync(stampOf(root)) ? JSON.parse(readFileSync(stampOf(root), "utf8")) : {};
  const has = (place, name) => existsSync(path.join(place, name, "SKILL.md"));
  const pinnedHere = ([name, hash]) => stamp[name] === hash && has(path.join(root, ".claude", "skills"), name);
  return pinnedSkills(root).filter((skill) => !has(own, skill[0]) && !pinnedHere(skill)).map(([name]) => name);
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
