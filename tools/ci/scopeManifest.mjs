/**
 * What a change actually touches: `node tools/ci/scopeManifest.mjs <base> [head]` prints the areas
 * its files fall in, riskiest first, so a pull request body claiming an area does not change can be
 * read against the diff. An identity field of app.json moving without a record under docs/adr/ in
 * the same change fails: that decision is ADR-0026's to make, not a config edit's. The target-freeze
 * workflow runs the base branch's copy against the fetched head, so the head cannot edit its judge;
 * the scope job's copy is the same lines earlier, for the summary.
 * It runs before any `npm ci`, so it imports only `node:` modules and repository files that do the same.
 */
import { execFileSync } from "node:child_process";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";

/** In the order a reviewer should read them: what can break production before what can break a picture. */
const AREAS = [
  ["identity/platform config (app.json)", (f) => f === "app.json" || f === "eas.json" || f.startsWith("plugins/") || f.startsWith("modules/")],
  ["server/", (f) => f.startsWith("server/")],
  ["shared/", (f) => f.startsWith("shared/")],
  ["lib/game/", (f) => f.startsWith("lib/game/")],
  ["workflows", (f) => f.startsWith(".github/workflows/")],
  ["dependencies", (f) => f === "package.json" || f === "package-lock.json" || f.startsWith("patches/")],
  ["locales", (f) => f.startsWith("locales/")],
  ["assets", (f) => f.startsWith("assets/") || f.startsWith("public/")],
  ["app/", (f) => f.startsWith("app/")],
  ["components/", (f) => f.startsWith("components/")],
  ["context/", (f) => f.startsWith("context/")],
  ["lib/", (f) => f.startsWith("lib/") && !f.startsWith("lib/game/")],
  ["tests/", (f) => f.startsWith("tests/")],
  ["tools/", (f) => f.startsWith("tools/") || f.startsWith("scripts/")],
  ["docs/", (f) => f.startsWith("docs/") || f.endsWith(".md")],
  ["everything else (root config, deploy/, tooling dirs)", () => true],
];

/** The areas `files` fall in. Refuses an empty change: a manifest of nothing has not looked. */
export function areasOf(files) {
  if (files.length === 0) throw new Error("nothing changed — the manifest would not look at anything");
  const named = AREAS.slice(0, -1);
  const areas = named.filter(([, holds]) => files.some(holds)).map(([name]) => name);
  if (files.some((f) => !named.some(([, holds]) => holds(f)))) areas.push(AREAS.at(-1)[0]);
  return areas;
}

const IDENTITY = [
  ["orientation", (expo) => expo.orientation],
  ["ios.bundleIdentifier", (expo) => expo.ios?.bundleIdentifier],
  ["ios.supportsTablet", (expo) => expo.ios?.supportsTablet],
  ["android.package", (expo) => expo.android?.package],
];

/** Which of app.json's identity fields moved between two of its texts. */
export function identityMoved(before, after) {
  const read = (text) => {
    try {
      return JSON.parse(text).expo;
    } catch {
      throw new Error("app.json does not parse — its identity fields cannot be read");
    }
  };
  const [was, now] = [read(before), read(after)];
  return IDENTITY.filter(([, of]) => of(was) !== of(now)).map(([name]) => name);
}

const git = (args) => execFileSync("git", args, { encoding: "utf8" });

const existsAt = (run, ref, file) => {
  try {
    run(["cat-file", "-e", `${ref}:${file}`]);
    return true;
  } catch {
    return false;
  }
};

/** The summary lines for the change from `base` to `head`, and whether it may land as it stands. */
export function manifest(base, head = "HEAD", run = git, { allowEmpty = false } = {}) {
  const files = run(["diff", "--name-only", `${base}...${head}`]).split("\n").filter(Boolean);
  if (files.length === 0 && allowEmpty) return { lines: ["Areas touched: none (no file changed)"], ok: true };
  const lines = [`Areas touched: ${areasOf(files).join(", ")}`];
  let ok = true;
  if (files.includes("app.json")) {
    const fork = run(["merge-base", base, head]).trim();
    const moved = identityMoved(run(["show", `${fork}:app.json`]), run(["show", `${head}:app.json`]));
    if (moved.length > 0) {
      lines.push(`Identity fields moved: ${moved.join(", ")}`);
      const recorded = files.some((f) => /^docs\/adr\/\d{4}-.*\.md$/.test(f) && existsAt(run, head, f));
      if (!recorded) {
        lines.push("No record under docs/adr/ in this change: an identity decision is recorded there (ADR-0026) before it lands.");
        ok = false;
      }
    }
  }
  return { lines, ok };
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const args = process.argv.slice(2).filter((a) => a !== "--allow-empty");
  const [base, head] = args;
  if (!base) {
    console.error("usage: node tools/ci/scopeManifest.mjs <base> [head] [--allow-empty]");
    process.exit(2);
  }
  const { lines, ok } = manifest(base, head, git, { allowEmpty: process.argv.includes("--allow-empty") });
  for (const line of lines) console.log(line);
  if (!ok) process.exit(1);
}
