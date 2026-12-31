/**
 * The worktrees under `.worktrees/`, and the install they share.
 *
 * Usage: npm run worktrees:prune [-- --dry-run]
 *        npm run worktrees:remove -- <path> [--force] [--dry-run]
 */
import fs from "node:fs";
import path from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { firstLine, gh as ghCli, git as gitAt, WORKTREE_DIR } from "../../scripts/lib/cli.mjs";
import { ghTracker } from "./tracker.mjs";

/**
 * In git's order: the first is always the primary worktree, never a linked one.
 * @returns {{ path: string, branch: string | null, locked: boolean, head: string | null }[]}
 */
export function parseWorktreeList(porcelain) {
  const entries = [];
  let current = null;
  for (const line of porcelain.split("\n")) {
    if (line.startsWith("worktree ")) {
      if (current) entries.push(current);
      current = { path: line.slice("worktree ".length).trim(), branch: null, locked: false, head: null };
    } else if (!current) {
      continue;
    } else if (line.startsWith("HEAD ")) {
      current.head = line.slice("HEAD ".length).trim();
    } else if (line.startsWith("branch refs/heads/")) {
      current.branch = line.slice("branch refs/heads/".length).trim();
    } else if (line === "detached") {
      current.branch = null;
    } else if (line.startsWith("locked")) {
      current.locked = true;
    }
  }
  if (current) entries.push(current);
  return entries;
}

/**
 * The names among these entries that are links rather than real directories. A Windows junction
 * reports as a symbolic link to Node, which is what makes this one test cover both.
 * @param {import("node:fs").Dirent[]} entries
 */
export function reparsePointNames(entries) {
  return entries.filter((e) => e.isSymbolicLink()).map((e) => e.name);
}

/**
 * Removes the links at a worktree's top level, and nothing they point at.
 *
 * `git worktree remove` on Git for Windows before 2.54.0 walks **into** a junction rather than
 * unlinking it, and this repo junctions `node_modules` at the real install; from 2.54.0 it leaves
 * the junction standing in the unregistered directory instead. `rmdir` on a junction detaches it
 * and leaves the target alone, so doing that first makes the remove that follows safe and complete.
 *
 * Failures are swallowed: a link that cannot be detached is a reason to let the caller's remove
 * fail on its own, not to abort the whole sweep.
 */
export function detachLinks(worktreePath) {
  let entries;
  try {
    entries = fs.readdirSync(worktreePath, { withFileTypes: true });
  } catch {
    return [];
  }
  const detached = [];
  for (const name of reparsePointNames(entries)) {
    const link = path.join(worktreePath, name);
    try {
      // A directory link needs `rmdir` and a file link needs `unlink`; neither follows the link.
      fs.rmdirSync(link);
      detached.push(name);
    } catch {
      try {
        fs.unlinkSync(link);
        detached.push(name);
      } catch {
        // Left in place; the caller's own remove will report why.
      }
    }
  }
  return detached;
}

/** [] both when the directory is empty and when it does not exist at all. */
export function listWorktreeDirNames(worktreesDir) {
  try {
    return fs
      .readdirSync(worktreesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

/**
 * `.worktrees/` directory names `git worktree list` registers no path for: `git worktree remove`
 * unregisters before it deletes, and on Windows the delete can lose to a file handle a just-exited
 * process still holds, leaving the registration gone and the directory behind.
 */
export function findOrphanedWorktreeDirs(dirNames, registeredPaths) {
  const key = (name) => (process.platform === "win32" ? name.toLowerCase() : name);
  const registered = new Set(registeredPaths.map((p) => key(path.basename(p))));
  return dirNames.filter((name) => !registered.has(key(name)));
}

/** `native`, not the JS walk: only it expands a Windows 8.3 name like `RUNNER~1` into the long one git reports. */
function canonical(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

const folded = (p) => (process.platform === "win32" ? canonical(p).toLowerCase() : canonical(p));
const samePath = (a, b) => folded(a) === folded(b);
const isAtOrUnder = (child, parent) => {
  const [c, p] = [folded(child), folded(parent)];
  return c === p || c.startsWith(p + path.sep);
};

/** Includes untracked files. */
const dirty = (git, worktreePath) => git(["-C", worktreePath, "status", "--porcelain"]).trim().length > 0;

/**
 * Removes one named worktree, links detached first, so that tearing a worktree down has a command
 * that cannot follow the install junction out of the tree.
 *
 * Refuses when the path is not a linked worktree of this repository, when the caller is standing
 * inside it, when another worktree is inside it, when it is locked, or when it holds work that is not committed. `force` waives the
 * last two and nothing else: the detaching is unconditional, because it protects a directory the
 * caller never named, and the cwd refusal is unconditional because a caller standing in the
 * worktree is the one process that will stop the directory being deleted.
 *
 * @returns {{ removed: boolean, would?: boolean, why: string, detached?: string[] }}
 */
export function removeWorktree(target, { force = false, dryRun = false, git = /** @type {(args: string[]) => string} */ (gitAt(process.cwd())) } = {}) {
  const linked = parseWorktreeList(git(["worktree", "list", "--porcelain"])).slice(1);
  const match = linked.find((entry) => samePath(entry.path, target));
  if (!match) return { removed: false, why: `${target} is not a linked worktree of this repository.` };
  if (isAtOrUnder(process.cwd(), match.path)) {
    return { removed: false, why: `${match.path} is the worktree this command is running in; run it from the main checkout.` };
  }
  // Git ignores `.worktrees/`, so the outer one reads clean whatever the inner one holds.
  const inner = linked.find((entry) => entry !== match && isAtOrUnder(entry.path, match.path));
  if (inner) return { removed: false, why: `the worktree ${inner.path} is inside ${match.path}; remove that one first.` };
  if (!force && match.locked) return { removed: false, why: `${match.path} is locked; pass --force to remove it anyway.` };
  if (!force && fs.existsSync(match.path)) {
    let unsaved;
    try {
      unsaved = dirty(git, match.path);
    } catch (err) {
      return { removed: false, why: `${match.path} could not be read, so it is kept: ${firstLine(err)}` };
    }
    if (unsaved) return { removed: false, why: `${match.path} has uncommitted changes; commit them, or pass --force to remove it anyway.` };
  }
  if (dryRun) return { removed: false, would: true, why: `(dry run - would detach the links in ${match.path} and remove it)` };
  const detached = detachLinks(match.path);
  try {
    // Twice, deliberately: one `--force` does not override a lock, and stopping there would leave
    // a locked worktree whose links this call has already detached.
    git(["worktree", "remove", ...(force ? ["--force", "--force"] : []), match.path]);
  } catch (err) {
    // git unregisters before it deletes, so a failed delete leaves the worktree gone and the
    // directory behind. A `git worktree list` that itself fails counts as still registered, so the
    // caller keeps the error that actually describes what went wrong.
    let unregistered = false;
    try {
      unregistered = !parseWorktreeList(git(["worktree", "list", "--porcelain"]))
        .slice(1)
        .some((entry) => samePath(entry.path, match.path));
    } catch {
      unregistered = false;
    }
    if (!unregistered) return { removed: false, why: firstLine(err), detached };
    return {
      removed: true,
      detached,
      why:
        `unregistered ${match.path}, but its directory could not be deleted — a process is ` +
        `holding it open, most often a shell whose working directory it is. The worktree is ` +
        `gone from git and the branch is free; the empty directory goes when that process exits.`,
    };
  }
  return { removed: true, detached, why: `removed ${match.path}` };
}

/**
 * Why one worktree stays, or null to remove it. Only one that stands at the last commit of a merged or
 * closed pull request goes: a branch name is used again, and anything else may be somebody's work in
 * progress. The branch itself survives.
 */
function keptBecause(entry, git, tracker) {
  if (entry.locked) return "locked";
  if (dirty(git, entry.path)) return "uncommitted changes";
  // A peer mid-rebase reads detached, and a commit only this HEAD reaches goes with the reflog.
  if (entry.branch === null) return "detached HEAD: a rebase in progress, or commits only it reaches";
  const [pr] = tracker.prsFor({ branch: entry.branch }, { timeout: 30_000 });
  if (!pr) return "no pull request";
  if (pr.state === "OPEN") return "its pull request is open";
  return pr.headRefOid === entry.head ? null : "it is not at its finished pull request's last commit";
}

/** What is left once git has unregistered a worktree and deleted its files: links, an install, or nothing. */
const isShell = (dir) => fs.readdirSync(dir, { withFileTypes: true }).every((e) => e.isSymbolicLink() || e.name === "node_modules");

/**
 * Removes the finished worktrees under `.worktrees/`, then the empty shells there git has no
 * registration for. Never forced. Returns one line for each it looked at. No `git worktree prune`:
 * after the checkout is moved, it would unregister every worktree and lose their detached commits.
 */
export function sweep({ dryRun = false, git = /** @type {(args: string[]) => string} */ (gitAt(process.cwd())), gh = ghCli } = {}) {
  const entries = parseWorktreeList(git(["worktree", "list", "--porcelain"]));
  const dir = path.join(entries[0]?.path ?? process.cwd(), WORKTREE_DIR);
  const tracker = ghTracker(gh);
  const verb = dryRun ? "would remove" : "removed";
  const said = [];
  for (const entry of entries.slice(1)) {
    if (!samePath(path.dirname(entry.path), dir) || isAtOrUnder(process.cwd(), entry.path)) continue;
    const name = path.basename(entry.path);
    try {
      if (!fs.existsSync(entry.path)) {
        said.push(`${name}: kept in git's list, its directory is gone; \`git worktree prune\` forgets it`);
        continue;
      }
      const kept = keptBecause(entry, git, tracker);
      const out = kept ? { removed: false, why: kept } : removeWorktree(entry.path, { git, dryRun });
      said.push(out.removed || out.would ? `${name}: ${verb}, its pull request is finished` : `${name}: kept, ${out.why}`);
    } catch (err) {
      said.push(`${name}: kept, ${firstLine(err)}`);
    }
  }

  const registered = parseWorktreeList(git(["worktree", "list", "--porcelain"])).map((e) => e.path);
  for (const name of findOrphanedWorktreeDirs(listWorktreeDirNames(dir), registered)) {
    try {
      const orphan = path.join(dir, name);
      if (!isShell(orphan)) {
        said.push(`${name}: kept, git has no registration for it and it holds files`);
        continue;
      }
      if (!dryRun) {
        detachLinks(orphan);
        fs.rmSync(orphan, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
      said.push(`${name}: ${verb}, git has no registration for it`);
    } catch (err) {
      said.push(`${name}: could not be removed, ${err.message}`);
    }
  }
  return said;
}

/**
 * A dependency absent from the lockfile's `packages` map — a transitive-only entry, or a shape
 * this doesn't recognize — is not this function's call to make, so it is skipped rather than
 * guessed at. See `docs/agents/traps.md` for why this check exists.
 */
export function lockDrift(packageJson, packageLock, installedVersions) {
  const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };
  const drift = [];
  for (const name of Object.keys(deps)) {
    const locked = packageLock.packages?.[`node_modules/${name}`]?.version;
    if (!locked) continue;
    const installed = installedVersions[name];
    if (installed !== locked) drift.push({ name, installed: installed ?? "missing", locked });
  }
  return drift;
}

/**
 * Deliberately not `require.resolve`: Node's resolver rejects a bare `${name}/package.json`
 * for any dependency whose own `exports` map omits it (helmet, drizzle-orm, ...), and has no
 * entry point at all to resolve for a types-only package (`@types/express`, ...) — both are
 * real dependencies of this repo, so that route drops real installs as "missing" rather than
 * reading them. `no-hand-built-install-path` in config/eslint/guards.cjs exempts this file for it.
 */
function installedVersion(root, name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "node_modules", name, "package.json"), "utf8")).version;
  } catch {
    return undefined;
  }
}

export function checkLockDrift(root) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const packageLock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  if (!packageLock.packages) {
    throw new Error(`${root}/package-lock.json has no "packages" map — cannot check for drift`);
  }
  const installed = Object.create(null);
  for (const name of Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies })) {
    installed[name] = installedVersion(root, name);
  }
  return lockDrift(packageJson, packageLock, installed);
}

const CLI = {
  sweep(args) {
    console.log(sweep({ dryRun: args.includes("--dry-run") }).join("\n") || "worktrees: nothing to sweep");
    return 0;
  },
  remove(args) {
    // The first non-flag argument, so `remove --force <path>` reads the same as `remove <path> --force`.
    const target = args.find((a) => !a.startsWith("--"));
    if (!target) {
      console.error("usage: npm run worktrees:remove -- <path> [--force] [--dry-run]");
      return 1;
    }
    const out = removeWorktree(target, { force: args.includes("--force"), dryRun: args.includes("--dry-run") });
    for (const name of out.detached ?? []) console.log(`detached ${name} (a link, not its target)`);
    const ok = out.removed || out.would === true;
    (ok ? console.log : console.error)(out.why);
    return ok ? 0 : 1;
  },
};

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (!CLI[command]) {
    console.error("usage: node tools/agent/worktrees.mjs sweep [--dry-run] | remove <path> [--force] [--dry-run]");
    process.exit(1);
  }
  process.exitCode = CLI[command](args);
}
