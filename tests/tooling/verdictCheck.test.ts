import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { CHECK, JOB_NAMES, needsOf, resultOf, run, TESTED_PREFIX } from "../../tools/ci/verdict-check.mjs";
import { NON_TEST_JOBS, SUITES } from "../../tools/ci/test-verdict.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const WORKFLOW = ".github/workflows/test-verdict.yml";
const workflowText = fs.readFileSync(path.join(root, WORKFLOW), "utf8");
const workflow = parse(workflowText);
const ciJobs = parse(fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")).jobs as Record<string, { name?: string; needs?: string[] }>;
const job = Object.values(workflow.jobs)[0] as { name: string; if: string; steps: { uses?: string; with?: Record<string, unknown>; run?: string; env?: Record<string, string> }[] };

const NAMES: Record<string, string> = JOB_NAMES;
/** A run's jobs as the API lists them, every need run once and green. */
const green = () =>
  Object.entries(NAMES).flatMap(([id, name]) =>
    (name.includes("${{") ? [1, 2] : [0]).map((n) => ({ name: n ? name.replace(/\$\{\{ matrix\.shard \}\}/, String(n)).replace(/\$\{\{ strategy\.job-total \}\}/, "2") : name, status: "completed", conclusion: id.endsWith("-build") ? "skipped" : "success" })),
  );

describe("CI's jobs, named as main's ci.yml names them", () => {
  test("JOB_NAMES is CI gate's needs, each with its ci.yml name, and the verdict knows every one", () => {
    const known = [...Object.keys(NAMES), "timing-budget"].sort(); // the job about to leave ci.yml
    assert.deepEqual(known, [...ciJobs["ci-gate"]!.needs!].sort());
    for (const [id, name] of Object.entries(NAMES)) assert.equal(name, ciJobs[id]!.name, id);
    assert.deepEqual(known, [...new Set([...SUITES.flatMap((s) => s.jobs), ...NON_TEST_JOBS])].sort());
  });

  test("a matrix folds as needs does, a skipped one is matched expanded, bare or not, and a job of the head's own is ignored", () => {
    const { needs, problems } = needsOf([...green(), { name: "Test verdict", status: "completed", conclusion: "success" }]);
    assert.deepEqual(problems, []);
    assert.deepEqual(needs.verify, { result: "success" });
    assert.deepEqual(needs["ios-build"], { result: "skipped" });
    assert.equal(needs["browser-report"]!.result, "success");
    for (const name of ["Browser tests", "Browser tests ${{ matrix.shard }}/${{ strategy.job-total }}"]) {
      const jobs = green().filter((j) => !j.name.startsWith("Browser tests "));
      assert.deepEqual(needsOf([...jobs, { name, status: "completed", conclusion: "skipped" }]).needs.browser, { result: "skipped" }, name);
    }
  });

  test("a red, a cancelled or an unfinished shard, and a need CI never ran, are each reported", () => {
    assert.equal(resultOf(["success", "failure"]), "failure");
    assert.equal(resultOf(["success", "cancelled"]), "cancelled");
    assert.equal(resultOf(["success", "timed_out"]), "failure");
    assert.equal(resultOf(["skipped", "skipped"]), "skipped");
    const jobs = green().filter((j) => j.name !== "Lint");
    jobs[0] = { ...jobs[0]!, status: "in_progress", conclusion: null as unknown as string };
    const { problems } = needsOf(jobs);
    assert.ok(problems.some((p) => /has not completed \(in_progress\)/.test(p)), problems.join("\n"));
    assert.ok(problems.some((p) => /ran no job named "Lint" \(lint\)/.test(p)), problems.join("\n"));
  });
});

describe("the workflow runs main's judge on CI's own record, and of the head's only its objects", () => {
  test("it runs when CI completes, posts only for a pull request's run, and its job is not named the check", () => {
    assert.deepEqual(workflow.on, { workflow_run: { workflows: ["CI"], types: ["completed"] } });
    assert.equal(job.if, "github.event.workflow_run.event == 'pull_request'");
    assert.notEqual(job.name, CHECK);
  });

  test("no workflow has a job named as the check, whose own result would stand in for the verdict", () => {
    const dir = path.join(root, ".github/workflows");
    const named = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).flatMap((f) =>
      Object.entries(parse(fs.readFileSync(path.join(dir, f), "utf8")).jobs as Record<string, { name?: string }>).map(([id, j]) => ({ at: `${f} ${id}`, name: j.name ?? id })),
    );
    assert.ok(named.some((j) => j.name === job.name), "the scan reads the workflows");
    assert.deepEqual(named.filter((j) => j.name === CHECK).map((j) => j.at), []);
  });

  test("its token reads, and writes checks only; it holds no secret, cache or install", () => {
    assert.deepEqual(workflow.permissions, { actions: "read", checks: "write", contents: "read", issues: "read", "pull-requests": "read" });
    assert.doesNotMatch(workflowText, /secrets\.|actions\/cache|\.github\/actions\/install|\bnpm\b|\bnpx\b/);
  });

  test("the checkout is main's, pinned as ci.yml pins it, one commit of the judge's files, with no credential", () => {
    const ci = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
    const uses = job.steps.filter((s) => s.uses);
    assert.deepEqual(uses.map((s) => s.uses!.split("@")[0]), ["actions/checkout", "actions/setup-node"]);
    for (const s of uses) assert.ok(ci.includes(`uses: ${s.uses}`), `${s.uses} is not ci.yml's pin`);
    const { "sparse-checkout": sparse, ...rest } = uses[0]!.with as Record<string, unknown>;
    assert.deepEqual(rest, { "fetch-depth": 1, "persist-credentials": false, "sparse-checkout-cone-mode": false });
    const patterns = String(sparse).split("\n").filter(Boolean);
    const inSparse = (f: string) => patterns.some((p) => (p.endsWith("/") ? `/${f}`.startsWith(p) : `/${f}` === p));
    assert.ok(inSparse(".node-version"));
    const tracked = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).stdout.split("\0").filter(Boolean);
    const checkout = fs.mkdtempSync(path.join(os.tmpdir(), "verdict-sparse-"));
    try {
      for (const f of tracked.filter(inSparse)) {
        fs.mkdirSync(path.join(checkout, path.dirname(f)), { recursive: true });
        fs.copyFileSync(path.join(root, f), path.join(checkout, f));
      }
      const loaded = spawnSync(process.execPath, ["--input-type=module", "-e", 'await import("./tools/ci/verdict-check.mjs");'], { cwd: checkout, encoding: "utf8" });
      assert.equal(loaded.status, 0, `the script does not load from the sparse checkout:\n${loaded.stderr}`);
    } finally {
      fs.rmSync(checkout, { recursive: true, force: true });
    }
  });

  test("its one run is main's script, with no field of the event in the shell", () => {
    const runs = job.steps.filter((s) => s.run);
    assert.equal(runs.length, 1);
    assert.equal(runs[0]!.run, "node tools/ci/verdict-check.mjs");
    assert.deepEqual(runs[0]!.env, { GH_TOKEN: "${{ github.token }}" });
  });
});

describe("a CI run judged over scratch histories", () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "verdict-check-"));
  after(() => fs.rmSync(work, { recursive: true, force: true }));
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const sh = (dir: string, ...args: string[]) => {
    const r = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const listed = Array.from({ length: SUITES[0]!.floor }, (_, i) => `tests/a/t${i}.test.ts`);
  const added = `tests/a/t${listed.length}.test.ts`;
  const notes = ["docs", "notes.md"].join("/");

  const later = `tests/a/t${listed.length + 1}.test.ts`;
  type Recorded = "merge" | "head" | "stranger" | "forged" | "offBase" | "none";

  /**
   * A head branched with a docs change; its base branch, `release`, then gains a test, and CI
   * tests the head merged onto it, so its records hold the added test. While it runs, `release`
   * gains another (when `moved`) and `main` moves on with code.
   */
  function histories(moved: boolean) {
    const origin = fs.mkdtempSync(path.join(work, "origin-"));
    const write = (file: string, text: string) => (fs.mkdirSync(path.dirname(path.join(origin, file)), { recursive: true }), fs.writeFileSync(path.join(origin, file), text));
    const commit = (m: string) => (sh(origin, "add", "-A"), sh(origin, "commit", "-q", "-m", m), sh(origin, "rev-parse", "HEAD"));
    sh(origin, "init", "-q", "-b", "main");
    sh(origin, "config", "uploadpack.allowFilter", "true");
    sh(origin, "config", "uploadpack.allowAnySHA1InWant", "true");
    for (const f of listed) write(f, "");
    commit("base");
    sh(origin, "branch", "release");
    sh(origin, "checkout", "-q", "-b", "head");
    write(notes, "x");
    const head = commit("head");
    sh(origin, "checkout", "-q", "release");
    write(added, "");
    commit("release gains a test");
    const mergeOnto = (onto: string, other: string, ref: string) => {
      sh(origin, "checkout", "-q", "--detach", onto);
      sh(origin, "merge", "-q", "--no-ff", "-m", ref, other);
      const sha = sh(origin, "rev-parse", "HEAD");
      sh(origin, "update-ref", `refs/${ref}`, sha);
      return sha;
    };
    const stranger = (sh(origin, "checkout", "-q", "--detach", "main"), write("docs/stranger.md", "x"), commit("stranger"));
    const merge = mergeOnto("release", head, "pull/7/merge");
    const strange = mergeOnto("release", stranger, "stranger");
    const forged = sh(origin, "commit-tree", `${strange}^{tree}`, "-p", `${merge}^1`, "-p", head, "-m", "forged");
    sh(origin, "update-ref", "refs/forged", forged);
    const shas: Record<Exclude<Recorded, "none">, string> = { merge, head, stranger: strange, forged, offBase: "" };
    sh(origin, "checkout", "-q", "main");
    write(["lib", "code.ts"].join("/"), "1");
    commit("main moves");
    shas.offBase = mergeOnto("main", head, "off-base");
    sh(origin, "checkout", "-q", "release");
    if (moved) {
      write(later, "");
      commit("release gains a test CI never ran");
    }
    const base = sh(origin, "rev-parse", "release");
    sh(origin, "checkout", "-q", "main");
    return { head, base, shas, origin: pathToFileURL(origin).href };
  }

  type Judged = { event?: string; workflowId?: number; jobs?: ReturnType<typeof green>; failed?: boolean; conclusion?: string; open?: { number: number; sha?: string }[]; headOwner?: string | null; newer?: boolean; ciLookup?: () => string; moved?: boolean; recorded?: Recorded };
  function judge({ event = "pull_request", workflowId = 77, jobs = green(), failed = false, conclusion = "success", open = [{ number: 7 }], headOwner = "f", newer = false, ciLookup = () => "77\n", moved = true, recorded = "merge" }: Judged = {}) {
    const { head, base, shas, origin } = histories(moved);
    const tested = recorded === "none" ? "" : shas[recorded];
    const eventPath = path.join(work, `event-${path.basename(origin)}.json`);
    const pr = { number: 7, head: { sha: head }, base: { ref: "release", sha: base } };
    fs.writeFileSync(eventPath, JSON.stringify({ workflow_run: { id: 5, run_attempt: 1, head_sha: head, head_branch: "head", head_repository: headOwner && { owner: { login: headOwner } }, event, conclusion, workflow_id: workflowId, html_url: "https://example.invalid/run/5", pull_requests: [pr] } }));
    const records = [{ type: "run", runner: "node", filters: [] }, ...[...listed, added].map((file, i) => ({ type: "test", file, title: "t", status: failed && i === 0 ? "failed" : "passed" })), { type: "end", ok: !failed }];
    const posted: Record<string, any>[] = [];
    const asked: string[] = [];
    const gh = (args: string[]) => {
      if (args[0] === "api" && args[1] === "-X") return (posted.push(JSON.parse(fs.readFileSync(args[args.indexOf("--input") + 1]!, "utf8"))), "{}");
      asked.push(args[1]!);
      if (args[1]!.endsWith("/actions/workflows/ci.yml")) return ciLookup();
      if (args[1]!.endsWith("/runs/5/jobs?filter=latest&per_page=100")) return jobs.map((j) => JSON.stringify(j)).join("\n");
      if (args[1]!.includes("/runs/5/artifacts")) return args.at(-1)!.includes(TESTED_PREFIX) ? (tested ? `${TESTED_PREFIX}${tested}\n` : "") : "test-results-verify-1-1\n";
      if (args[1]!.startsWith("repos/o/r/actions/workflows/ci.yml/runs?head_sha=")) return newer ? "5\n6\n" : "5\n";
      if (args[1] === "repos/o/r/pulls?state=open&per_page=100&head=f%3Ahead") return open.map((p) => `${JSON.stringify({ number: p.number, head: { sha: p.sha ?? head }, base: { ref: "release" } })}\n`).join("");
      if (args[0] === "run" && args[1] === "download") {
        const dir = path.join(args[args.indexOf("--dir") + 1]!, "test-results-verify-1-1");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "node-1.jsonl"), records.map((r) => JSON.stringify(r)).join("\n"));
        return "";
      }
      throw new Error(`unexpected gh ${args.join(" ")}`);
    };
    const said: string[] = [];
    const code = run({ GITHUB_REPOSITORY: "o/r", GITHUB_EVENT_PATH: eventPath, ORIGIN: origin }, { gh, log: (l) => void said.push(l) });
    return { code, posted, asked, said: said.join("\n"), head, tested };
  }

  /** A docs-only change: the suites its scope skips are skipped, and verify ran. */
  const docsRun = () =>
    green().map((j) => (/^(Loop harness|Native tests|Browser tests |Lint$|Build and boot$)/.test(j.name) ? { ...j, conclusion: "skipped" } : j));

  test("a green run posts a green check on the head, judged at the merge CI recorded, though the base moved since", () => {
    for (const moved of [true, false]) {
      const r = judge({ jobs: docsRun(), moved });
      assert.equal(r.code, 0, r.said);
      assert.equal(r.posted.length, 1, r.said);
      assert.deepEqual([r.posted[0]!.name, r.posted[0]!.head_sha, r.posted[0]!.status, r.posted[0]!.conclusion], [CHECK, r.head, "completed", "success"], r.said);
      assert.match(r.posted[0]!.output.summary, new RegExp(`judged at ${r.tested}, the commit it tested`));
    }
  });

  test("a pull request that closed, or whose head moved, gets nothing posted, though the event still lists it", () => {
    for (const open of [[], [{ number: 7, sha: "0".repeat(40) }]]) {
      const r = judge({ jobs: docsRun(), failed: true, open });
      assert.equal(r.code, 0, r.said);
      assert.deepEqual(r.posted, [], r.said);
    }
  });

  test("a head that is two open pull requests', or that names no branch to look one up by, posts red", () => {
    for (const [over, why] of [
      [{ open: [{ number: 7 }, { number: 8 }] }, /2 open pull requests have head/],
      [{ headOwner: null }, /names no head branch/],
    ] as const) {
      const r = judge({ jobs: docsRun(), ...over, open: "open" in over ? [...over.open] : undefined });
      assert.equal(r.posted[0]!.conclusion, "failure", r.said);
      assert.match(r.posted[0]!.output.text, why);
    }
  });

  test("a recorded commit that is no merge of the head onto the base branch, or none, posts red", () => {
    for (const [recorded, why] of [
      ["head", /is not the head \S+ merged onto a base/],
      ["stranger", /is not the head \S+ merged onto a base/],
      ["forged", /tree is not the merge of its parents/],
      ["offBase", /which release never held/],
      ["none", /recorded no tested commit/],
    ] as const) {
      const r = judge({ jobs: docsRun(), recorded });
      assert.equal(r.posted[0]!.conclusion, "failure", `${recorded}: ${r.said}`);
      assert.match(r.posted[0]!.output.text, why, recorded);
    }
  });

  test("ci.yml records the commit each pull request's run tests, under the name the judge reads", () => {
    type Upload = { id?: string; uses?: string; if?: string; with?: Record<string, unknown> };
    const ciJobs = parse(fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")).jobs as Record<string, { steps?: Upload[] }>;
    const recording = Object.entries(ciJobs).flatMap(([id, j]) => (j.steps ?? []).filter((s) => String(s.with?.name ?? "").startsWith(TESTED_PREFIX)).map((s) => ({ job: id, ...s })));
    assert.deepEqual(recording.map((s) => s.job), ["scope", "scope"], "both tested-commit uploads sit in the scope job, which every run has");
    for (const s of recording) {
      assert.match(String(s.uses), /^actions\/upload-artifact@/);
      assert.equal(s.with!.name, `${TESTED_PREFIX}\${{ github.sha }}`);
    }
    assert.equal(recording[0]!.if, "${{ github.event_name == 'pull_request' }}");
    assert.equal(recording[1]!.if, `\${{ !cancelled() && steps.${recording[0]!.id}.outcome == 'failure' }}`);
  });

  test("a failed test, or a need CI did not run, posts a red check naming it", () => {
    const failed = judge({ jobs: docsRun(), failed: true });
    assert.equal(failed.posted[0]!.conclusion, "failure");
    assert.match(failed.posted[0]!.output.text, /t0\.test\.ts › t failed/);
    const missing = judge({ jobs: docsRun().filter((j) => j.name !== "Secret scan") });
    assert.equal(missing.posted[0]!.conclusion, "failure");
    assert.match(missing.posted[0]!.output.text, /ran no job named "Secret scan"/);
  });

  test("a run of a workflow that only calls itself CI posts nothing, and neither does a run not of a pull request", () => {
    const spoof = judge({ workflowId: 78 });
    assert.equal(spoof.code, 1);
    assert.deepEqual(spoof.posted, []);
    const push = judge({ event: "push" });
    assert.equal(push.code, 0);
    assert.deepEqual(push.posted, []);
  });

  test("a lookup that fails posts red rather than leaving the check pending", () => {
    const r = judge({ ciLookup: () => { throw new Error("HTTP 502"); } });
    assert.equal(r.posted[0]!.conclusion, "failure", r.said);
    assert.match(r.posted[0]!.output.text, /HTTP 502/);
  });

  test("a cancelled run a newer one replaced posts nothing; one nothing replaced posts red", () => {
    const cancelled = () => docsRun().map((j) => (j.name === "Secret scan" ? { ...j, conclusion: "cancelled" } : j));
    const replaced = judge({ conclusion: "cancelled", jobs: cancelled(), newer: true });
    assert.equal(replaced.code, 0, replaced.said);
    assert.deepEqual(replaced.posted, [], replaced.said);
    const r = judge({ conclusion: "cancelled", jobs: cancelled() });
    assert.equal(r.posted[0]!.conclusion, "failure", r.said);
  });
});
