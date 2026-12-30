/** The node tests that can see a change; ci.yml's verify and harness jobs run every one (RULES.md 3). */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { localPath } from "../../tests/helpers/specifiers.ts";
import { changedFiles, git } from "./cli.mjs";
import { CODE, RELATED_CHANGES } from "./related-tests.mjs";

export const NODE_TEST = /^(tests\/(?!native\/)|tools\/loop\/tests\/).+\.test\.ts$/;
/** tests/integration needs a Postgres this machine may not have. */
const LEFT_TO_CI = /^tests\/integration\//;
const LISTS_FILES = /\b(?:trackedFiles|readdirSync|globSync|ls-files)\b/;
/** Scans measured past 2 s (2026-12-30): run here only when the change is near them, and always in CI. */
export const SLOW = new Set([
  "apiRequestPath", "cardArt", "checkStrictIndexed", "ciScope", "dbResetGuard", "diagnosticsGate",
  "e2eRunnableImports", "engineExportsImported", "glossaryWords", "handBuiltNodeModulesPaths", "hooksLint", "i18n",
  "importShellGuard", "inFlightScan", "incrementalTypecheck", "lintGuards", "matchStateScan", "mutationRun",
  "oneAudioMock", "parentWatch", "phrasePlaces", "proc", "protocolEvents", "reactCompiler", "refusalCodesTested",
  "relatedTests", "rulesModelIndependence", "shutdownReset", "sourceScan", "specifiers", "tableRects", "testHangs",
  "testVerdict", "timeoutHeadroom", "turnScheduleCallers", "workletCallees", "workletHoisting", "workspace",
]);
const LISTS_THE_REPOSITORY = /\btrackedFiles\(\w*\)|["']ls-files["']\]/;
const EXTENSIONS = ["", ".ts", ".tsx", ".mjs", ".js", "/index.ts", "/index.tsx"];

/**
 * Nearest first: the changed tests, those that name a changed file, those that import a changed module
 * (closest first), then those that list the folder it is in.
 *
 * @param {{ changed: string[], files: string[], source: (file: string) => string }} io
 */
export function nodeTestsFor({ changed, files, source }) {
  const known = new Set(files);
  /** @type {Map<string, string[]>} */
  const importers = new Map();
  /** @type {Map<string, string[]>} */
  const helpers = new Map();
  for (const f of files.filter((f) => CODE.test(f))) {
    for (const { fileName } of ts.preProcessFile(source(f), true, true).importedFiles) {
      const base = localPath(f, fileName, false);
      const to = base === null ? undefined : EXTENSIONS.map((e) => base + e).find((p) => known.has(p));
      if (!to) continue;
      importers.set(to, [...(importers.get(to) ?? []), f]);
      if (to.startsWith("tests/helpers/")) helpers.set(f, [...(helpers.get(f) ?? []), to]);
    }
  }
  const reached = new Set(changed);
  for (const f of reached) for (const by of importers.get(f) ?? []) reached.add(by);

  const tests = files.filter((f) => NODE_TEST.test(f) && !LEFT_TO_CI.test(f));
  const names = (/** @type {string} */ t) => changed.some((f) => source(t).includes(f) || source(t).includes(`"${path.posix.basename(f)}"`));
  const near = [...reached].filter((f) => tests.includes(f));
  const folders = [...new Set(changed.map((f) => f.split("/")[0]))];
  // A scan may list files through a helper, which then names the folders too.
  const lists = (/** @type {string} */ t) => {
    const read = new Set([t]);
    for (const f of read) for (const h of helpers.get(f) ?? []) read.add(h);
    const text = [...read].filter((f) => !f.endsWith("/trackedFiles.ts")).map(source).join("\n");
    return LISTS_FILES.test(text) && folders.some((d) => LISTS_THE_REPOSITORY.test(source(t)) || text.includes(`"${d}"`) || text.includes(`${d}/`));
  };
  return {
    near: [...new Set([...near.filter((f) => changed.includes(f)), ...tests.filter(names), ...near])],
    scans: tests.filter((t) => !SLOW.has(path.posix.basename(t, ".test.ts")) && lists(t)),
  };
}

export const NEAR_CAP = 80;

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const at = git();
  const changed = changedFiles(at, RELATED_CHANGES);
  const files = [...new Set([...at.lines(["ls-files"]), ...changed])].filter((f) => existsSync(f));
  /** @type {Map<string, string>} */
  const read = new Map();
  const source = (/** @type {string} */ f) => read.get(f) ?? (read.set(f, readFileSync(f, "utf8")), /** @type {string} */ (read.get(f)));
  const { near, scans } = nodeTestsFor({ changed, files, source });
  const run = [...new Set([...near.slice(0, NEAR_CAP), ...scans])];
  console.log(`node:related: ${run.length} files (${Math.min(near.length, NEAR_CAP)} of ${near.length} near the change, and ${scans.length} that list its folders); ci.yml runs all of them`);
  if (process.argv.includes("--list")) console.log(run.join("\n"));
  else if (run.length) {
    const args = ["tools/ci/nodeTest.mjs", "--import", "./tests/helpers/fileDeadline.mjs", "--import", "./tools/loop/tests/helpers/clearLoopEnv.mjs", "--test", "--test-concurrency=8", "--test-timeout=120000", "--test-force-exit", "--test-reporter=./tools/ci/results-failures-reporter.mjs", "--test-reporter-destination=stdout", ...run];
    process.exit(spawnSync(process.execPath, args, { stdio: "inherit" }).status ?? 1);
  }
}
