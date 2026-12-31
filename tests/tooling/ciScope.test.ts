import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STEPS } from "../../tools/agent/check-steps.mjs";
import ts from "typescript";
import { parse } from "yaml";
import { pullRequestSpecs } from "../../tools/ci/pullRequestSpecs.mjs";
import { output } from "../../tools/ci/scope.mjs";
import { JOBS, partsOf, reaches, scopeOf, specsOf, TABLE, WORKFLOW } from "../../tools/ci/scopeOf.mjs";
import { SUITES } from "../../tools/ci/test-verdict.mjs";
import { jobReads } from "../helpers/jobReads.ts";
import { moduleEdges } from "../helpers/moduleEdges.ts";
import { localPath } from "../helpers/specifiers.ts";
import { trackedFiles } from "../helpers/trackedFiles.ts";
import { specFilesIn } from "../../tools/ci/e2e-shard.mjs";

/**
 * tools/ci/scopeOf.mjs's table decides which jobs a change runs, so a file in a folder that skips a job
 * reading it is a job that never sees the change that breaks it.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");
const tracked = trackedFiles(repoRoot);
/** `ls-files --others` lists only what git does not track, so `cli.mjs`'s `changedFiles` is not a lister. */
const ROOT_LISTING =
  /\bls-files\b(?!["'],\s*["']--others)|\btracked(?:Root)?Files\(|\b(?:readdirSync|sourceFiles|walk)\(\s*(?:["']\.\/?["']|repoRoot|REPO_ROOT|ROOT|root|process\.cwd\(\))\s*[,)]/;

/** Every test file that lists the repository from its root, in its own source or in a module it imports. */
function testsListingTheRepo(): string[] {
  return tracked
    .filter((f) => /\.(test|spec)\.m?[jt]sx?$/.test(f))
    .filter((file) => {
      const imported = moduleEdges(file, read(file), { types: true })
        .filter((e) => e.local && e.via === "import")
        .map((e) => localPath(file, e.spec))
        .filter((f): f is string => f !== null && tracked.includes(f));
      return [file, ...imported].some((f) => ROOT_LISTING.test(read(f)));
    });
}

/** The CI jobs whose command's glob loads `file`. */
function jobsRunning(file: string): string[] {
  const scripts = JSON.parse(read("package.json")).scripts;
  return STEPS.flatMap((s) => {
    const glob = /"([^"]+\*[^"]*)"\s*$/.exec(scripts[s.args.at(-1)!] ?? "")?.[1];
    return s.job && glob !== undefined && path.posix.matchesGlob(file, glob) ? [s.job] : [];
  });
}

/** Every way `workflow`'s job conditions part from JOBS: a job gated on scope reads its own key and nothing else. */
function conditionsOffJobs(workflow: string): string[] {
  const jobs = parse(workflow).jobs as Record<string, { needs?: string | string[]; if?: string }>;
  const own = (job: string) => `fromJSON(needs.scope.outputs.jobs)['${job}']`;
  return [
    ...JOBS.filter((job) => jobs[job]?.if !== own(job)).map((job) => `${job}: if: is ${JSON.stringify(jobs[job]?.if)}, not ${own(job)}`),
    ...Object.entries(jobs)
      .filter(([job, j]) => !JOBS.includes(job) && /needs\.scope\.outputs\.jobs/.test(j.if ?? ""))
      .map(([job]) => `${job} reads the scope's jobs, but JOBS has no ${job}`),
    ...Object.entries(jobs)
      .filter(([, j]) => /needs\.scope\.outputs\.(app|harness|scans)\b/.test(j.if ?? ""))
      .map(([job]) => `${job} reads a scope key, not its job's`),
  ];
}

const reads = jobReads(repoRoot, tracked);

/** Read by name only: the file is quoted to a person, never opened. */
const NAMED_ONLY: Record<string, string[]> = { native: ["tests/e2e/seatNameContrast.spec.ts"] };
/** In the image's build context, and opened by no step of it: Swift and Kotlin are native.yml's. */
const NATIVE_SOURCE = /^modules\/[^/]+\/(ios|android)\//;

/** What each job reads that the table says it does not. */
const unseen = (runs: (file: string, job: string) => boolean, of: Record<string, Set<string>> = reads) =>
  Object.entries(of).flatMap(([job, files]) => [...files].filter((f) => !runs(f, job) && !NAMED_ONLY[job]?.includes(f) && !(job === "build" && NATIVE_SOURCE.test(f))).map((f) => `${job} reads ${f}`));

describe("the table holds to what each job reads", () => {
  test("the reading sees each job's files, the ones named by path included", () => {
    const known: Record<string, [number, string[]]> = {
      native: [900, ["components/GameTable.tsx", "tests/native/setup.ts", "tools/suites/native/results-jest-reporter.mjs", "scripts/bench/diagnostics-verdict.mjs", "scripts/metro/minify.js", "config/eslint/guards.cjs"]],
      browser: [900, ["app/index.tsx", "server/app.ts", "migrations/0000_baseline.sql", "scripts/dev/dev-stack.mjs", "tools/suites/browser/await-artifact.mjs", ".maestro/smoke.yaml", "public/index.html", "package.json#test:e2e"]],
      build: [900, ["app/index.tsx", "server/app.ts", "legal/PRIVACY.md", "scripts/build/bundle-budget.mjs", "scripts/health.mjs", "scripts/dev/e2eBuildMark.mjs", ".github/actions/install/action.yml"]],
      lint: [2000, ["config/tsconfig.strictIndexed.json", "tools/ci/typecheck.mjs", "deploy/alerts.yml", "migrations/0000_baseline.sql"]],
    };
    assert.deepEqual(Object.keys(reads).sort(), JOBS.filter((job) => job !== "verify").sort());
    for (const [job, [floor, files]] of Object.entries(known)) {
      const seen = reads[job as keyof typeof reads];
      assert.ok(seen.size >= floor, `${job}: only ${seen.size} files read`);
      assert.deepEqual(files.filter((f) => !seen.has(f)), [], job);
    }
  });

  test("a file a job reads runs that job", () => assert.deepEqual(unseen(reaches), []));

  test("planted: a server helper a native test imports, and a spec's input under docs/, are caught", () => {
    const planted = unseen(reaches, { native: new Set(["server/app.ts"]), browser: new Set(["docs/a.json"]) });
    assert.deepEqual(planted, ["native reads server/app.ts", "browser reads docs/a.json"]);
  });

  test("a file a job reads by name only is still named there", () => {
    for (const [job, files] of Object.entries(NAMED_ONLY)) assert.deepEqual(files.filter((f) => !reads[job as keyof typeof reads].has(f)), []);
  });

  test("every row decides some tracked path, or one ci.yml or Expo names", () => {
    const first = (file: string) => TABLE.findIndex(([pattern]) => path.posix.matchesGlob(file, `${pattern.startsWith("*") ? "**/" : ""}${pattern}${pattern.endsWith("/") ? "**" : ""}`));
    const decided = new Set([...tracked, "app.config.ts", "google-services.json"].map(first));
    assert.deepEqual(TABLE.filter(([pattern], i) => !pattern.includes("#") && !decided.has(i)).map(([pattern]) => pattern), []);
  });

  test("a job word is one ci.yml or native.yml runs, and a named spec exists", () => {
    const specs = specFilesIn();
    for (const [pattern, jobs] of TABLE) {
      for (const word of jobs.split(" ").filter(Boolean)) {
        const [job, asks] = word.split(":");
        assert.ok(["native", "lint", "browser", "build", "compile"].includes(job!), `${pattern}: ${word}`);
        assert.ok(asks === undefined || ["smoke", "server", "itself"].includes(asks) || specs.includes(asks), `${pattern}: ${word}`);
      }
    }
  });
});

describe("change by change", () => {
  const APP = ["native", "lint", "browser", "build"];
  const rows: [string, string[], string[]][] = [
    ["a screen", ["components/GameTable.tsx"], APP],
    ["a path in no row", ["newdir/thing.xyz"], APP],
    ["a new file at the root", ["newtool.config.js"], APP],
    ["a folder that only ends like a row's", ["newdir/docs/x.ts"], APP],
    ["no change", [], APP],
    ["documents", ["docs/agents/RULES.md", "README.md", "CLAUDE.md", "components/CLAUDE.md", ".claude/commands/ticket.md"], []],
    ["a document beside a screen", ["docs/research/a-note.md", "app/index.tsx"], APP],
    ["monitoring, alerts and the runbooks (PR 2495)", ["deploy/alerts.yml", "deploy/alerts.test.yml", "docs/operations/HOSTING.md", "infra/monitoring/coolify-monitoring.mjs", "infra/setup-vm.sh", "tests/tooling/infraScripts.test.ts"], ["lint"]],
    ["the choice of what CI runs (PR 2498)", ["tools/ci/scopeOf.mjs", "tools/ci/scope.mjs", "tools/ci/gate.mjs", "tools/ci/test-verdict.mjs", "tools/ci/full-green.mjs", "tools/ci/pullRequestSpecs.mjs", "tools/ci/e2e-shard.mjs", "tests/tooling/ciScope.test.ts"], ["lint"]],
    ["the server, with its own tests", ["server/app.ts", "tests/server/x.test.ts"], ["lint", "browser", "build"]],
    ["the agents' and a person's own commands", ["scripts/ci.mjs", "scripts/ios-device.mjs", ".githooks/pre-push", "tools/agent/reap.mjs", "eslint.config.js"], ["lint"]],
    ["the image, releases, art and the store build", ["Dockerfile", "tools/release/release.mjs", "scripts/art/bake-card-art.mjs", "scripts/store/ios-store.sh", "deploy/db-roles.sql"], ["lint"]],
    ["the browser run's own tools", ["tools/suites/browser/e2eGlobalTimeout.mjs"], ["lint", "browser"]],
    ["jest's own tools", ["tools/suites/native/native-budget.mjs"], ["native", "lint"]],
    ["one browser spec", ["tests/e2e/cardRects.spec.ts"], ["lint", "browser"]],
    ["one native test", ["tests/native/dealFeel.test.tsx"], ["native", "lint"]],
    ["a page the server serves", ["legal/PRIVACY.md"], ["build"]],
    ["Swift", ["modules/murlan-orientation/ios/MurlanOrientationModule.swift"], []],
    ["another workflow", [".github/workflows/soak.yml"], []],
  ];
  for (const [name, changed, want] of rows) {
    test(`${name} runs ${want.join(", ") || "none of them"}, and verify`, () => {
      assert.deepEqual(JOBS.filter((job) => scopeOf(changed)[job]), JOBS.filter((job) => job === "verify" || want.includes(job)));
    });
  }

  test("the specs a pull request is asked for", () => {
    const asks: [string, string | null][] = [["components/GameTable.tsx", "all"], ["server/app.ts", "server"], ["lib/game/bot.ts", "smoke"], ["tests/e2e/cardRects.spec.ts", "itself"], ["tests/e2e/helpers/bot.ts", "all"], [".maestro/smoke.yaml", "smokeFlowCopy.spec.ts"], ["docs/x.md", null]];
    for (const [file, want] of asks) assert.equal(specsOf(file), want, file);
    assert.deepEqual(pullRequestSpecs(specFilesIn(), [".maestro/smoke.yaml", "docs/x.md"]), ["smokeFlowCopy.spec.ts"]);
  });
});

describe("ci.yml counts by the jobs whose steps moved", () => {
  const text = read(WORKFLOW);
  const moved = (after: string | null, before: string | null = text) => partsOf([WORKFLOW], () => before, () => after);
  const into = (job: string, line: string) => text.replace(new RegExp(`^  ${job}:\n`, "m"), (at) => `${at}${line}\n`);
  const jobsOf = (after: string) => JOBS.filter((job) => scopeOf(moved(after))[job]);

  test("every job has a row, so none is read as new", () => {
    const listed = Object.keys(parse(text).jobs);
    assert.deepEqual(listed.filter((job) => !TABLE.some(([pattern]) => pattern === `${WORKFLOW}#${job}`)), []);
    for (const job of listed) assert.deepEqual(moved(into(job, "    x: 1")), [`${WORKFLOW}#${job}`]);
  });

  test("an edit to a job's own steps runs that job", () => {
    for (const job of ["native", "lint", "browser", "build"]) assert.deepEqual(jobsOf(into(job, "    x: 1")), ["verify", job]);
    assert.deepEqual(jobsOf(into("secrets", "    x: 1")), ["verify", "browser"]);
    assert.deepEqual(jobsOf(into("scope", "    x: 1")), ["verify"]);
  });

  test("a comment runs no job more, and anything that cannot be told apart runs them all", () => {
    assert.deepEqual(moved(into("browser", "    # a word")), [`${WORKFLOW}#comments`]);
    assert.deepEqual(jobsOf(into("browser", "    # a word")), ["verify"]);
    for (const after of [text.replace("contents: read", "contents: write"), text.replace("GITLEAKS_IMAGE:", "OTHER:"), into("lint", "    x: 1").replace("name: CI", "name: C")]) assert.deepEqual(jobsOf(after), [...JOBS]);
    assert.deepEqual(jobsOf(`${text}\n  brand-new:\n    runs-on: x\n`), [...JOBS]);
    assert.deepEqual([moved(null), moved(text, null)], [[WORKFLOW], [WORKFLOW]]);
  });

  test("no job leans on another's text through a YAML anchor", () => assert.doesNotMatch(text, /^\s*(?:[\w-]+:|-)?\s*[&*][\w-]+\s*$/m));
});

describe("package.json counts by the npm scripts that moved", () => {
  const before = { name: "x", scripts: { release: "a", "test:native": "jest", postinstall: "p" }, dependencies: { a: "1" } };
  const jobsAfter = (after: object) => JOBS.filter((job) => scopeOf(partsOf(["package.json"], () => JSON.stringify(before), () => JSON.stringify(after)))[job]);
  test("a script no job runs, one a job runs, and anything else", () => {
    assert.deepEqual(jobsAfter({ ...before, scripts: { ...before.scripts, release: "b", brandNew: "c" } }), ["verify"]);
    assert.deepEqual(jobsAfter({ ...before, scripts: { ...before.scripts, "test:native": "jest --x" } }), ["verify", "native"]);
    for (const after of [{ ...before, scripts: {} }, { ...before, dependencies: { a: "2" } }, { ...before, overrides: {} }, { ...before, scripts: { release: "b" }, name: "y" }, before]) assert.deepEqual(jobsAfter(after), [...JOBS]);
    assert.deepEqual(partsOf(["package.json"], () => "{", () => "{}"), ["package.json"]);
  });
});

test("a test that lists the repository runs on every change", () => {
  const listers = testsListingTheRepo();
  for (const known of ["docReferences", "handBuiltNodeModulesPaths", "licence", "ciScope"]) assert.ok(listers.includes(`tests/tooling/${known}.test.ts`), `${known} is not seen to list the repo`);
  assert.deepEqual(listers.filter((f) => !jobsRunning(f).includes("verify")), []);
});

describe("the verdict's own test is in the suite no change can skip", () => {
  const TEST = "tests/tooling/testVerdict.test.ts";
  test("npm test lists it, and verify runs on a change of any single path, prose included", () => {
    assert.ok(tracked.includes(TEST));
    assert.ok(SUITES.find((s) => s.name === "npm test")!.lists(TEST));
    for (const changed of [["docs/research/a-note.md"], [TEST], ["lib/e2eTrace.ts"]]) assert.ok(scopeOf(changed).verify, changed.join());
  });
});

test("ci.yml's scope step asks scope.mjs", () => {
  const step = /- id: scope\n[\s\S]*?(?=\n\n {2}\S|\n {6}- )/.exec(read(".github/workflows/ci.yml"));
  assert.ok(step, "ci.yml has no `scope` step");
  assert.match(step[0], /node tools\/ci\/scope\.mjs "\$base" \| tee -a "\$GITHUB_OUTPUT"/);
  assert.doesNotMatch(step[0], /grep/, "a second copy of the decision in bash");
  assert.doesNotMatch(step[0], />> "\$GITHUB_OUTPUT"/, "an output written by bash, not by scope.mjs");
});

/** A repository whose change is `files`. */
const changing = (...files: string[]) => Object.assign(() => "", { text: () => "", lines: () => files });

describe("every job the scope gates reads its own key", () => {
  const workflow = read(".github/workflows/ci.yml");

  test("ci.yml's conditions are the table's jobs", () => assert.deepEqual(conditionsOffJobs(workflow), []));

  test("scope.mjs prints every JOBS key, in each of its modes", () => {
    const jobs = (line: string) => JSON.parse(line.slice("jobs=".length));
    const all = jobs(output([]));
    assert.ok(Object.values(all).every((v) => v === true));
    const again = jobs(output(["HEAD", "--browser-only"], changing("app/index.tsx")));
    assert.deepEqual(Object.entries(again).filter(([, runs]) => runs), [["browser", true]]);
    assert.ok(Object.values(jobs(output(["HEAD", "--browser-only"], changing("docs/research/a-note.md")))).every((v) => v === false));
    for (const mode of [all, again, jobs(output(["HEAD"]))]) assert.deepEqual(Object.keys(mode).sort(), [...JOBS].sort());
  });

  test("scope.mjs --native compiles with no base to compare, and not for a change to game code", () => {
    assert.equal(output(["--native", ""]), "native=true");
    assert.equal(output(["--native", "HEAD"], changing("app/index.tsx")), "native=false");
  });

  const plants: [string, (w: string) => string, RegExp][] = [
    ["verify gated on the app alone", (w) => w.replace("fromJSON(needs.scope.outputs.jobs)['verify']", "needs.scope.outputs.app == 'true'"), /^verify: if: is "needs\.scope\.outputs\.app == 'true'"/],
    ["browser reading lint's key", (w) => w.replace("fromJSON(needs.scope.outputs.jobs)['browser']", "fromJSON(needs.scope.outputs.jobs)['lint']"), /^browser: if: is/],
    ["build always running", (w) => w.replace("fromJSON(needs.scope.outputs.jobs)['build']", "always()"), /^build: if: is "always\(\)"/],
    ["a job JOBS does not hold", (w) => w.replace("\n    if: always()\n", "\n    if: fromJSON(needs.scope.outputs.jobs)['ci-gate']\n"), /ci-gate reads the scope's jobs, but JOBS has no ci-gate/],
  ];
  for (const [name, mutate, want] of plants) {
    test(`planted: ${name} is caught`, () => {
      const planted = mutate(workflow);
      assert.notEqual(planted, workflow, "the plant changed nothing");
      assert.ok(conditionsOffJobs(planted).some((p) => want.test(p)), conditionsOffJobs(planted).join("\n"));
    });
  }
});

test("docs/research is outside the typecheck and the lint, as the scope decision assumes", () => {
  const tsconfig = ts.readConfigFile(path.join(repoRoot, "tsconfig.json"), ts.sys.readFile).config;
  assert.ok(tsconfig.exclude.includes("docs" + "/research"));
  assert.match(readFileSync(path.join(repoRoot, "eslint.config.js"), "utf8"), /"docs\/research\/\*\*"/);
});
