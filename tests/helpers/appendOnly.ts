import { execFileSync } from "node:child_process";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

/**
 * `file` as origin/main's tip records it. Undefined only outside CI, where a clone may not hold
 * origin/main; in CI that throws, because a check skipped where it counts reports green by not
 * looking. ci.yml's test job fetches origin/main for it.
 */
export function atMain(file: string): unknown {
  const git = (args: string[]) => execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    return JSON.parse(git(["show", `origin/main:${file}`]));
  } catch (e) {
    if (process.env.CI) throw new Error(`could not read ${file} at origin/main: ${(e as Error).message}`);
    return undefined;
  }
}

/** Every entry main records that `now` drops or rewrites: a version once recorded keeps its hash. */
export function rewritten(main: Record<string, string>, now: Record<string, string>): string[] {
  return Object.entries(main)
    .filter(([version, hash]) => now[version] !== hash)
    .map(([version, hash]) => `${version}: was ${hash}, now ${now[version] ?? "missing"}`);
}

/**
 * Whether main's record predates a reset of the version: it records a version above the current
 * one, which only a deliberate restart at a lower version (the app never shipped, so its stored
 * documents start again at 1) produces. The record then starts over too, and the append-only
 * checks below resume from the reset record once it is what main holds.
 */
export function predatesReset(main: Record<string, string>, version: number): boolean {
  return Object.keys(main).some((recorded) => Number(recorded) > version);
}

/**
 * What the record should hold at `version`: main's history and this version's hash, and nothing
 * else. An entry only `branch` wrote never shipped, so it is not history: it comes back in
 * `dropped`. A hash main already records for `version` is never replaced: the shape changed under
 * a shipped version, and only a bump says so. A record that predates a version reset
 * (`predatesReset`) is not history either: the record restarts at `version`, and what the branch
 * still carried of the old record comes back in `dropped`.
 */
export function withEntry(
  main: Record<string, string>,
  branch: Record<string, string>,
  version: number,
  hash: string
): { record: Record<string, string>; dropped: string[] } | { refused: string } {
  const at = String(version);
  if (predatesReset(main, version)) {
    return { record: { [at]: hash }, dropped: Object.keys(branch).filter((v) => v !== at) };
  }
  if (main[at] !== undefined && main[at] !== hash) return { refused: `origin/main already records ${main[at]} for version ${at}` };
  const dropped = Object.keys(branch).filter((v) => v !== at && main[v] === undefined);
  return { record: { ...main, [at]: hash }, dropped };
}
