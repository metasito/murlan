/**
 * RULES.md 52, run by .github/workflows/target-freeze.yml from the base branch's checkout. The pull
 * request's head is read as git objects. Its copy of this module is evaluated only to read its list,
 * in a Node process under the permission model with read access to a scratch copy and nothing else
 * (listAt), so a head cannot change the list or the verdict that judges it.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { git } from "../loop/cli.mjs";
import { matcher } from "./codeowners.mjs";
import { CHECK as VERDICT } from "./verdict-name.mjs";

export const TARGETS = Object.freeze([
  { pattern: "*.nightly.spec.ts", what: "the pixel specs, with their thresholds" },
  { pattern: "tests/e2e/tiers.mjs", what: "which specs are nightly" },
  { pattern: "tests/e2e/handParity*.spec.ts", what: "the hand's layout specs" },
  { pattern: "tests/e2e/lampSeats.spec.ts", what: "where the light on the seat on move may lie" },
  { pattern: "tests/e2e/look.spec.ts", what: "which pictures hold the approved look, and how they are compared" },
  { pattern: "tests/e2e/lookScreens.spec.ts", what: "which menu, sheet, banner and board pictures hold the approved look" },
  { pattern: "tests/e2e/helpers/lookPicture.ts", what: "how a picture of the approved look is drawn and compared" },
  { pattern: "tests/e2e/helpers/seatLight.ts", what: "the room the light on the seat on move is given" },
  { pattern: "tests/e2e/helpers/seededTables.ts", what: "the seeded tables the specs measure" },
  { pattern: "tests/e2e/helpers/tableStage.ts", what: "how the notice specs read a plate" },
  { pattern: "tests/e2e/helpers/handParity.ts", what: "the hand's tolerances" },
  { pattern: "tools/ci/edgePixels.mjs", what: "the device card edges' pixel thresholds" },
  { pattern: "tests/e2e/helpers/tableTrace.ts", what: "when a spec takes the cloth as painted, and the trace it reads the app through" },
  { pattern: "tests/e2e/helpers/renderCounters.ts", what: "what the speed budgets count as a render" },
  { pattern: "tests/e2e/helpers/virtualClock.ts", what: "the clock the speed budgets are read in" },
  { pattern: "tests/helpers/phoneTable.ts", what: "the table layout and insets the layout specs measure against" },
  { pattern: "tests/e2e/helpers/phones.ts", what: "the viewports every spec is measured at" },
  { pattern: "tests/e2e/helpers/settle.ts", what: "when a spec decides the table has stopped moving" },
  { pattern: "tests/e2e/helpers/safeArea.ts", what: "the insets a spec measures under" },
  { pattern: "tests/e2e/helpers/skiaPerfBudgets.ts", what: "the table's speed budgets" },
  { pattern: "tests/e2e/skiaPerf.spec.ts", what: "the windows, throttle and seed the speed budgets are read in" },
  { pattern: "tests/e2e/tableAtRest.spec.ts", what: "what a settled table may still draw, counted per stepped frame" },
  { pattern: "tools/ci/target-freeze.mjs", what: "this list" },
  { pattern: "tools/ci/codeowners.mjs", what: "how this list's patterns match, here and in the verdict" },
  { pattern: ".github/workflows/target-freeze.yml", what: "the workflow that runs this list" },
  { pattern: "tests/tooling/targetFreeze.test.ts", what: "this list's floor and the workflow's shape" },
  { pattern: ".github/CODEOWNERS", what: "who reviews this list" },
  { pattern: "tools/ci/verdict-check.mjs", what: "the Test verdict check, posted from main over CI's jobs and records" },
  { pattern: "tools/ci/verdict-name.mjs", what: "its name, which the scan for impostors reads" },
  { pattern: ".github/workflows/test-verdict.yml", what: "the workflow that posts the Test verdict" },
  { pattern: "tests/tooling/verdictCheck.test.ts", what: "its job names and the workflow's shape" },
]);

/**
 * Reviewed by OWNER like a target but frozen with nothing (RULES.md 53): what decides whether a
 * test result counts, which a change to the code under test routinely touches beside it.
 */
export const JUDGES = Object.freeze([
  { pattern: "tools/ci/test-verdict.mjs", what: "the verdict over every runner's results" },
  { pattern: "tools/ci/quarantine.json", what: "the skips the verdict excuses" },
  { pattern: "tools/ci/results-*.mjs", what: "the runners' results reporters" },
  { pattern: "tools/ci/gate.mjs", what: "the needs CI gate requires" },
  { pattern: "tools/ci/scope*.mjs", what: "which suites a change runs" },
  { pattern: "tests/tooling/testVerdict.test.ts", what: "the plants the verdict reds on" },
  { pattern: ".github/workflows/ci.yml", what: "the jobs, their uploads and the gate that reads them" },
  { pattern: ".github/actions/upload/action.yml", what: "how the jobs upload what the gate reads" },
  { pattern: "tests/tooling/ciGate.test.ts", what: "the plants CI gate and its uploads are held to" },
  { pattern: "tests/tooling/e2eBudget.test.ts", what: "the browser job's budget steps and uploads" },
  { pattern: "tests/tooling/e2eShardSplit.test.ts", what: "the browser shards and their timings upload" },
  { pattern: "tests/tooling/nativeBudget.test.ts", what: "the native job's budget steps and uploads" },
  { pattern: "tests/tooling/regen.test.ts", what: "the upload the regenerated pictures come from" },
  { pattern: "tests/tooling/testReportComplete.test.ts", what: "what the node runs' reporters print of a failure" },
  { pattern: "tests/tooling/timingsCommit.test.ts", what: "the report the weekly timings are read from" },
  { pattern: "package.json", what: "the node runs' reporters, results among them" },
  { pattern: "scripts/nodeTest.mjs", what: "the launcher the node runs and their reporters go through" },
  { pattern: "jest.config.js", what: "the native run's reporters, results among them" },
  { pattern: "tests/e2e/playwright*.config.ts", what: "the browser runs' reporters and their forbidOnly" },
  { pattern: "tools/ci/e2e-budget.mjs", what: "a reporter the browser runs' results pass through" },
  { pattern: "tools/ci/native-budget.mjs", what: "a reporter the native run's results pass through" },
  { pattern: "tools/ci/preflightMemory.mjs", what: "the native and browser runs' globalSetup" },
  { pattern: "tools/ci/e2eGlobalTimeout.mjs", what: "imported by the browser runs' config" },
  { pattern: "tests/e2e/helpers/voteDeadline.ts", what: "imported by the browser runs' config" },
  { pattern: "tests/helpers/fileDeadline.mjs", what: "imported into every node test process" },
  { pattern: "tests/helpers/timeoutHeadroomReporter.mjs", what: "a reporter the node runs' results pass through" },
  { pattern: "tests/helpers/timeoutHeadroom.mjs", what: "imported by a node runs' reporter" },
  { pattern: "tests/helpers/filesRunReporter.mjs", what: "a reporter the node runs' results pass through" },
  { pattern: "tests/helpers/exitGuard.mjs", what: "imported by a node runs' reporter" },
  { pattern: "tools/loop/tests/helpers/clearLoopEnv.mjs", what: "imported into every harness test process" },
  { pattern: "tools/loop/session-env.mjs", what: "imported by the node runs' launcher" },
  { pattern: "tools/loop/limits.mjs", what: "imported by the browser runs' config" },
  { pattern: "scripts/lib/entry.mjs", what: "imported by the node runs' launcher" },
  { pattern: "scripts/lib/proc.mjs", what: "imported by the node runs' launcher" },
  { pattern: "tests/native/harness/timeoutHeadroomEnvironment.mjs", what: "the native run's testEnvironment" },
  { pattern: "tests/native/setup.ts", what: "the native run's setupFilesAfterEnv" },
  { pattern: "tests/native/harness/assetRegistry.ts", what: "a module the native run's moduleNameMapper maps to" },
  { pattern: "tests/native/fabricIntProps.ts", what: "imported by the native run's setup" },
  { pattern: "tests/native/helpers/frames.ts", what: "imported by the native run's setup" },
  { pattern: "tests/native/harness/env.ts", what: "imported by the native run's setup" },
  { pattern: "tests/native/mocks/*", what: "the module mocks the native run's setup installs" },
  { pattern: "tests/helpers/processWorlds.ts", what: "the process worlds the runners' process-tree tests run in" },
  { pattern: "tests/tooling/proc.test.ts", what: "the plants the runners' process-tree ending is held to" },
  { pattern: "tests/tooling/testHangs.test.ts", what: "the plants the runners' stall and exit guards are held to" },
  { pattern: "tests/e2e/look.spec.ts-snapshots/", what: "the approved look, re-recorded by the change that moves it" },
  { pattern: "tests/e2e/lookScreens.spec.ts-snapshots/", what: "the approved menus, sheets, banners and boards, re-recorded by the change that moves them" },  { pattern: "tests/e2e/fixtures/", what: "the reference formulas the unit tests read" },
  { pattern: "tests/helpers/lanternFixture.ts", what: "how the unit tests read them" },
  { pattern: "tests/helpers/clothDepartures.ts", what: "where the app's cloth departs from them" },
  { pattern: "tests/e2e/seatNameContrast.spec.ts", what: "the seat names' contrast floors" },
  { pattern: "tests/tooling/litFloor.test.ts", what: "the floor held equal to its ruling" },
  { pattern: "docs/GAME-RULES.md", what: "the rules of play" },
  { pattern: "docs/GAME-DECISIONS.md", what: "the rulings the floors are held to" },
]);

export const CODE = Object.freeze(["app/", "components/", "lib/"]);

export const OWNER = "@rotonmeta";

export const WORKFLOW = ".github/workflows/target-freeze.yml";
const SANDBOXED_NODE = 25;
const SELF = "tools/ci/target-freeze.mjs";
export const CHECK = "Target freeze";

export { matcher };

const targetMatchers = TARGETS.map((t) => matcher(t.pattern));
const codeMatcher = (/** @type {string} */ dir) => (/** @type {string} */ file) => file.startsWith(dir) && !file.endsWith(".md");
const codeMatchers = CODE.map(codeMatcher);

/** @param {string} file */
export const isTarget = (file) => targetMatchers.some((m) => m(file));
/** @param {string} file */
export const isCode = (file) => codeMatchers.some((m) => m(file));

/**
 * @param {string[]} changed
 * @returns {{ ok: boolean, why: string, targets: string[], code: string[] }}
 */
export function freezeVerdict(changed) {
  const targets = changed.filter(isTarget);
  const code = changed.filter(isCode);
  if (targets.length && code.length) {
    const list = (/** @type {string[]} */ fs) => fs.map((f) => `  ${f}`).join("\n");
    return {
      ok: false,
      why: `this change moves the targets and the code they judge together (RULES.md 52).\nTargets:\n${list(targets)}\nCode:\n${list(code)}\nLand the target change as its own pull request, touching nothing under ${CODE.join(", ")}.`,
      targets,
      code,
    };
  }
  const why = targets.length ? `targets only (${targets.length} files)` : changed.length ? "no target touched" : "no file changed";
  return { ok: true, why, targets, code };
}

/** Renames off, so a target moved out of its path still counts as touched where it was. */
export function changedSince(base, head, at = git()) {
  return at.text(["diff", "--name-only", "--no-renames", "-z", `${base}...${head}`]).split("\0").filter(Boolean);
}

/**
 * Each pattern of the list must still name a file in the tree, or the list has stopped looking at it.
 * @param {string[]} tracked
 * @param {{ targets: string[], code: string[] }} list
 */
export function unmatched(tracked, list = { targets: TARGETS.map((t) => t.pattern), code: [...CODE] }) {
  const seen = (/** @type {(file: string) => boolean} */ m) => tracked.some(m);
  return [...list.targets.filter((p) => !seen(matcher(p))), ...list.code.filter((d) => !seen(codeMatcher(d)))];
}

/**
 * The list as head's own copy of this module holds it, evaluated by Node's permission model with
 * read access to a scratch copy of the module's imports and nothing else, never from the checkout.
 * @param {string} head
 * @param {ReturnType<typeof git>} at
 * @returns {{ targets: string[], code: string[] }}
 */
export function listAt(head, at, node = process.versions.node) {
  const major = Number(node.split(".")[0]);
  if (major < SANDBOXED_NODE) throw new Error(`Node ${node} does not deny the network under --permission; evaluating head's list needs Node ${SANDBOXED_NODE} or later`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "target-freeze-head-"));
  try {
    const seen = new Set();
    const queue = [SELF];
    while (queue.length) {
      const file = /** @type {string} */ (queue.pop());
      if (seen.has(file)) continue;
      seen.add(file);
      const text = at.text(["show", `${head}:${file}`]);
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
      for (const [, spec] of text.matchAll(/(?:from|import)\s*["'](\.[^"']+)["']/g)) queue.push(path.posix.join(path.posix.dirname(file), spec));
    }
    const reader = path.join(dir, "read-list.mjs");
    fs.writeFileSync(reader, `const { TARGETS, CODE } = await import(${JSON.stringify(pathToFileURL(path.join(dir, SELF)).href)});\nprocess.stdout.write(JSON.stringify({ targets: TARGETS.map((t) => t.pattern), code: [...CODE] }));\n`);
    const r = spawnSync(process.execPath, ["--permission", `--allow-fs-read=${fs.realpathSync(dir)}`, reader], { encoding: "utf8", env: {}, timeout: 20000 });
    if (r.status !== 0) throw new Error(`${head}'s ${SELF} did not evaluate to a list: ${String(r.stderr).split("\n").find((l) => /Error/.test(l)) ?? r.status}`);
    return JSON.parse(r.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Each check the ruleset requires by name, and the one workflow that may report it. */
export const VERDICT_WORKFLOW = ".github/workflows/test-verdict.yml";
export const POSTERS = Object.freeze({ [CHECK]: WORKFLOW, [VERDICT]: VERDICT_WORKFLOW });
const literal = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The workflows that name something a check in POSTERS but are not its poster: a check run of
 * theirs answers the ruleset's requirement as the real one does.
 * @param {{ path: string, text: string }[]} workflows
 */
export function impostors(workflows) {
  const named = Object.entries(POSTERS).map(([check, home]) => ({ home, re: new RegExp(`^[ \\t-]*name:[ \\t]*(["']?)${literal(check)}\\1[ \\t]*(#.*)?$`, "im") }));
  return workflows.filter((w) => named.some((n) => w.path !== n.home && n.re.test(w.text))).map((w) => w.path);
}

/** The verdict's poster runs main's copy only on `workflow_run`; on any other trigger it runs the head's. */
const VERDICT_ON = Object.freeze(["  workflow_run:", "    workflows: [CI]", "    types: [completed]"]);
const TOP_KEY = /^(name|run-name|permissions|concurrency|env|defaults|jobs):( |$)/;

/**
 * VERDICT_WORKFLOW among `workflows` when it may run on anything but CI's `workflow_run`. It reads
 * lines: every top-level line must be a plain key, `on:` exactly once and its block exactly
 * VERDICT_ON, so a form the scan cannot read is refused rather than passed.
 * @param {{ path: string, text: string }[]} workflows
 */
export function retriggered(workflows) {
  return workflows
    .filter((w) => w.path === VERDICT_WORKFLOW)
    .filter((w) => {
      const lines = w.text
        .split(/\r?\n/)
        .map((l) => l.replace(/(^|[ \t]+)#.*$/, "").trimEnd())
        .filter(Boolean);
      const at = lines.indexOf("on:");
      const top = lines.filter((l) => /^\S/.test(l));
      const next = lines.findIndex((l, i) => i > at && /^\S/.test(l));
      const block = lines.slice(at + 1, next === -1 ? lines.length : next);
      const ok = top.filter((l) => l === "on:").length === 1 && top.every((l) => l === "on:" || TOP_KEY.test(l)) && block.join("\n") === VERDICT_ON.join("\n");
      return !ok;
    })
    .map((w) => w.path);
}

export function codeowners() {
  const owned = [...TARGETS, ...JUDGES];
  const width = Math.max(...owned.map((t) => t.pattern.length + 1));
  return [
    "# Generated from TARGETS and JUDGES in tools/ci/target-freeze.mjs (RULES.md 52, 53); tests/tooling/targetFreeze.test.ts holds them equal.",
    ...owned.map((t) => `${(t.pattern.includes("/") ? `/${t.pattern}` : t.pattern).padEnd(width)} ${OWNER}`),
    "",
  ].join("\n");
}

/**
 * @param {string | undefined} base
 * @param {string | undefined} head
 * @param {ReturnType<typeof git>} at
 * @param {(line: string) => void} log
 * @param {string} node
 */
export function run(base, head, at = git(), log = console.log, node = process.versions.node) {
  if (!base || !head) {
    log("::error::target-freeze needs the base and head commits to diff.");
    return 1;
  }
  let changed;
  try {
    const commit = (/** @type {string} */ ref) => at.text(["rev-parse", "--verify", `${ref}^{commit}`]);
    if (commit(base) === commit(head)) {
      log(`::error::${base} is the commit under judgement, so there is no change set to judge.`);
      return 1;
    }
    const missing = unmatched(at.text(["ls-tree", "-r", "-z", "--name-only", base]).split("\0").filter(Boolean));
    if (missing.length) {
      log(`::error::these patterns name no file in ${base}, so the freeze no longer sees them: ${missing.join(", ")}`);
      return 1;
    }
    if (!at.text(["ls-tree", "-z", "--name-only", head, "--", SELF]).includes(SELF)) {
      log(`::error::${head} has no ${SELF}, so no list would judge the pull requests after it.`);
      return 1;
    }
    const headFiles = at.text(["ls-tree", "-r", "-z", "--name-only", head]).split("\0").filter(Boolean);
    let headList;
    try {
      headList = listAt(head, at, node);
    } catch (err) {
      log(`::error::could not evaluate ${head}'s target list: ${String(err?.message ?? err).split("\n")[0]}`);
      return 1;
    }
    const emptied = unmatched(headFiles, headList);
    if (emptied.length) {
      log(`::error::these patterns name no file in ${head} but its list still holds them, so every later pull request would be refused: ${emptied.join(", ")}`);
      return 1;
    }
    changed = changedSince(base, head, at);
    const workflows = at
      .text(["ls-tree", "-z", "--name-only", head, "--", ".github/workflows/"])
      .split("\0")
      .filter((f) => /\.ya?ml$/.test(f))
      .map((f) => ({ path: f, text: at.text(["show", `${head}:${f}`]) }));
    const spoofs = impostors(workflows);
    if (spoofs.length) {
      log(`::error::${spoofs.join(", ")} ${spoofs.length === 1 ? "names" : "name"} a job or step ${Object.keys(POSTERS).join(" or ")} outside its poster: a job so named reports a check that would stand in for the real one, and a step so named is refused because the scan cannot tell it from a job (RULES.md 52).`);
      return 1;
    }
    const loose = retriggered(workflows);
    if (loose.length) {
      log(`::error::${loose.join(", ")} may run on a trigger other than CI's workflow_run, where GitHub runs the head's copy and its ${VERDICT} check would be the head's own (RULES.md 53).`);
      return 1;
    }
  } catch (err) {
    log(`::error::could not read ${base} or ${head}, or they share no merge base, so nothing was judged: ${String(err?.message ?? err).split("\n")[0]}`);
    return 1;
  }
  const verdict = freezeVerdict(changed);
  log(verdict.ok ? verdict.why : `::error::${verdict.why}`);
  return verdict.ok ? 0 : 1;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  process.exitCode = run(process.argv[2], process.argv[3]);
}
