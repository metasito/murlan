import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assignShards, matrixOf, MAX_SHARDS, medianTimings, readTimings, shardsFor, specFilesIn, TARGET_RUN_SECONDS, UNMEASURED_SECONDS } from "../../tools/ci/e2e-shard.mjs";
import { pullRequestSpecs, SERVER_SMOKE, SMOKE } from "../../tools/ci/pullRequestSpecs.mjs";
import { NIGHTLY, PERF } from "../e2e/tiers.mjs";
import { moduleEdges } from "../helpers/moduleEdges.ts";
import { localPath } from "../helpers/specifiers.ts";
import { trackedFiles } from "../helpers/trackedFiles.ts";
import { loadWorkflow } from "../helpers/workflow.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const E2E_DIR = path.join(repoRoot, "tests", "e2e");
/** What GitHub documents for the account (docs/research/2026-12-30-delivery-speed.md). */
const JOBS_AT_ONCE = 20;

/** The spec files Playwright itself lists under `config`, relative to tests/e2e. */
function playwrightLists(config: string): string[] {
  const out = execFileSync(
    process.execPath,
    [createRequire(import.meta.url).resolve("@playwright/test/cli"), "test", "--list", "--reporter=json", "-c", path.join(E2E_DIR, config)],
    { cwd: repoRoot, encoding: "utf8", env: { ...process.env, MURLAN_MAIL_SINK: path.join(tmpdir(), "e2e-shard-split-mail.jsonl") } },
  );
  const listing = JSON.parse(out.slice(out.indexOf("{"))) as { suites: { file: string }[]; errors: unknown[] };
  assert.deepEqual(listing.errors, [], `${config} does not load`);
  return listing.suites.map((s) => s.file).sort();
}
const MAIN_RUN = playwrightLists("playwright.config.ts");
const NIGHTLY_RUN = playwrightLists("playwright.parity.config.ts");
const specFiles = () =>
  (readdirSync(E2E_DIR, { recursive: true }) as string[]).map((f) => f.split(path.sep).join("/")).filter((f) => /\.spec\.ts$/.test(f));

describe("every browser spec reaches exactly one shard", () => {
  test("the splitter sees every spec Playwright would run, under a floor", () => {
    assert.ok(MAIN_RUN.length >= 40, `only ${MAIN_RUN.length} specs found`);
    assert.deepEqual(specFilesIn(E2E_DIR), MAIN_RUN);
  });

  test("the matrix names each spec once, by its full path", () => {
    const placed = matrixOf(specFilesIn(E2E_DIR), readTimings()).flatMap((s) => s.specs.split(" "));
    assert.deepEqual(placed.sort(), specFilesIn(E2E_DIR).map((f) => `tests/e2e/${f}`).sort());
  });

  test("a spec in a subdirectory is placed, as Playwright would run it", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "e2e-shard-"));
    try {
      mkdirSync(path.join(dir, "online"));
      for (const f of ["a.spec.ts", "online/b.spec.ts", "online/c.nightly.spec.ts", "webPerf.spec.ts", "helper.ts"]) {
        writeFileSync(path.join(dir, f), "");
      }
      assert.deepEqual(specFilesIn(dir), ["a.spec.ts", "online/b.spec.ts"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a spec nobody has measured is still placed, and assumed slow, not free", () => {
    assert.deepEqual(assignShards(["a.spec.ts"], {}, 1), [{ files: ["a.spec.ts"], seconds: UNMEASURED_SECONDS }]);
  });

  test("every spec runs in exactly one tier: main's, nightly's, or the perf recorder's", () => {
    const all = specFiles();
    assert.ok(NIGHTLY_RUN.length >= 1, "no nightly spec found");
    assert.deepEqual(NIGHTLY_RUN, all.filter((f) => NIGHTLY.test(f)).sort());
    const perf = all.filter((f) => PERF.test(f));
    assert.deepEqual(perf, ["webPerf.spec.ts"]);
    assert.deepEqual([...MAIN_RUN, ...NIGHTLY_RUN, ...perf].sort(), [...all].sort());
  });
});

describe("what a pull request runs", () => {
  const all = specFilesIn(E2E_DIR);

  test("every smoke spec exists", () => {
    assert.ok(SMOKE.length >= 10, "the smoke set no longer covers the app");
    assert.deepEqual([...SMOKE, ...SERVER_SMOKE].filter((f) => !all.includes(f)), []);
  });

  test("a change to the server alone runs the specs that play against it, and no layout spec", () => {
    assert.deepEqual(pullRequestSpecs(all, ["server/app.ts", "tests/server/x.test.ts"]), [...SERVER_SMOKE]);
    assert.deepEqual(pullRequestSpecs(all, ["server/app.ts", "lib/game/bot.ts"]), [...SMOKE].sort());
  });

  test("the smoke set for a bot or the runner's tools, and a spec that alone changed by itself", () => {
    assert.deepEqual(pullRequestSpecs(all, ["lib/game/bot.ts", "tests/bots/botCardMemory.test.ts", "tests/e2e/timings.json", "tools/suites/browser/e2eOwner.mjs"]), [...SMOKE].sort());
    assert.deepEqual(pullRequestSpecs(all, ["tests/e2e/cardRects.spec.ts", "docs/adr/README.md"]), ["cardRects.spec.ts"]);
    assert.deepEqual(pullRequestSpecs(all, ["tests/e2e/cardRects.spec.ts", "lib/game/bot.ts"]), [...SMOKE, "cardRects.spec.ts"].sort());
    assert.deepEqual(pullRequestSpecs(all, ["tests/e2e/deleted.spec.ts"]), [...SMOKE].sort());
  });

  test("all of them when it can change what a player sees, a path no rule names included", () => {
    for (const f of ["components/PlayerMenu.tsx", "app/index.tsx", "lib/tokens.ts", "lib/game/scorePill.ts", "context/AppProviders.tsx", "shared/i18n.ts", "locales/en.ts", "assets/fonts/x.ttf", "metro.config.js", "newdir/thing.xyz"]) assert.deepEqual(pullRequestSpecs(all, ["server/app.ts", f]), all, f);
  });

  test("all of them when it touches what they share", () => {
    for (const f of ["tests/e2e/helpers/bot.ts", "tests/e2e/playwright.config.ts", "package-lock.json", "scripts/dev/e2e-server.mjs"]) assert.deepEqual(pullRequestSpecs(all, [f]), all, f);
    const tracked = trackedFiles(repoRoot);
    const helpers = new Set(tracked.filter((f) => /^tests\/e2e\/.*\.ts$/.test(f)).flatMap((f) => moduleEdges(f, readFileSync(path.join(repoRoot, f), "utf8"), { types: false }).filter((e) => e.local).map((e) => localPath(f, e.spec))).filter((f) => f?.startsWith("tests/") && tracked.includes(f)));
    assert.ok(helpers.size >= 4, "the scan finds the helpers the specs import");
    for (const f of helpers) if (!/\.spec\.ts$/.test(f!)) assert.deepEqual(pullRequestSpecs(all, [f!]), all, f!);
  });

  test("it and the jobs beside it start together, inside what GitHub runs at once", () => {
    const shards = shardsFor([...SMOKE], readTimings());
    assert.ok(shards < MAX_SHARDS, `${shards} shards: the smoke set no longer fits the ${TARGET_RUN_SECONDS} s target`);
    const jobs = Object.entries(loadWorkflow("ci.yml").jobs).filter(([id]) => !["browser", "browser-report", "ci-gate"].includes(id));
    const beside = jobs.reduce((n, [, job]) => n + (Array.isArray(job.strategy?.matrix?.shard) ? job.strategy.matrix.shard.length : 1), 0);
    assert.ok(beside >= 8 && beside + shards <= JOBS_AT_ONCE, `${beside} jobs beside ${shards} shards`);
  });
});

describe("the split", () => {
  test("is the same for the same suite, and as wide as the target asks up to the cap", () => {
    assert.deepEqual(matrixOf(MAIN_RUN, readTimings()), matrixOf(MAIN_RUN, readTimings()));
    assert.equal(shardsFor(["a.spec.ts", "b.spec.ts"], { "a.spec.ts": 5, "b.spec.ts": 5 }), 1);
    assert.equal(shardsFor(MAIN_RUN, {}), MAX_SHARDS);
    assert.throws(() => shardsFor([], {}), /no spec to split/);
    assert.throws(() => assignShards([], {}, 0), /positive integer/);
  });

  test("prices a spec at the median of the runs that measured it", () => {
    assert.deepEqual(medianTimings([{ a: 1, b: 4 }, { a: 9 }, { a: 2, b: 6 }]), { a: 2, b: 5 });
  });

  test("the target is the owner's five minutes, as rule 46 states it", () => {
    const rules = readFileSync(path.join(repoRoot, "docs", "agents", "RULES.md"), "utf8");
    const rule = /^46\. \*\*A pull request's CI stays under 5 minutes[^\n]*`TARGET_RUN_SECONDS`[^\n]* is (\d+)\.\*\*/m.exec(rules);
    assert.equal(Number(rule?.[1]), TARGET_RUN_SECONDS);
  });

  test("timings.json describes specs that exist", () => {
    assert.deepEqual(Object.keys(readTimings()).filter((f) => !MAIN_RUN.includes(f)), []);
  });
});
