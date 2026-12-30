import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

/**
 * `file` as the tip of origin's `branch` records it. Undefined only outside CI, where a clone may
 * not hold it; in CI that throws, because a check skipped where it counts reports green by not
 * looking. ci.yml's test job fetches main and the release branches for it.
 */
function atTip(branch: string, file: string): unknown {
  const git = (args: string[]) => execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    return JSON.parse(git(["show", `origin/${branch}:${file}`]));
  } catch (e) {
    if (process.env.CI) throw new Error(`could not read ${file} at origin/${branch}: ${(e as Error).message}`);
    return undefined;
  }
}
export const atMain = (file: string): unknown => atTip("main", file);

/** The branch a CI run's change lands on: a release branch does not hold what main recorded after the cut. */
export function landsOn(env: Record<string, string | undefined>): string {
  const branch = env.GITHUB_BASE_REF || env.GITHUB_REF_NAME || "";
  return branch.startsWith("release/") ? branch : "main";
}

/** The launch switch (docs/operations/HOSTING.md § Before launch). */
export const LAUNCHED: boolean = JSON.parse(readFileSync(path.join(repoRoot, "deploy/runtime.json"), "utf8")).launched;

/** `file` as released clients and databases hold it: nothing before launch. */
export const shippedAt = (file: string): unknown => (LAUNCHED ? atTip(landsOn(process.env), file) : undefined);

/**
 * Every entry `base` records that `now` drops or rewrites: a version once recorded keeps its hash.
 * A version `now` shares with `main` is main's too, so a release branch cannot give it a second meaning.
 */
export function rewritten(base: Record<string, string>, now: Record<string, string>, main: Record<string, string> = {}): string[] {
  const shared = Object.fromEntries(Object.entries(main).filter(([version]) => version in now));
  return Object.entries({ ...shared, ...base })
    .filter(([version, hash]) => now[version] !== hash)
    .map(([version, hash]) => `${version}: was ${hash}, now ${now[version] ?? "missing"}`);
}

/**
 * What the record should hold at `version`: main's history up to it and this version's hash, and
 * nothing else (a release branch has no later one). An entry only `branch` wrote never shipped, so it is not history: it comes back in
 * `dropped`. A hash main already records for `version` is never replaced: the shape changed under
 * a shipped version, and only a bump says so.
 */
export function withEntry(
  main: Record<string, string>,
  branch: Record<string, string>,
  version: number,
  hash: string
): { record: Record<string, string>; dropped: string[] } | { refused: string } {
  const at = String(version);
  if (main[at] !== undefined && main[at] !== hash) return { refused: `origin/main already records ${main[at]} for version ${at}` };
  const dropped = Object.keys(branch).filter((v) => v !== at && main[v] === undefined);
  const history = Object.fromEntries(Object.entries(main).filter(([v]) => Number(v) < version));
  return { record: { ...history, [at]: hash }, dropped };
}
