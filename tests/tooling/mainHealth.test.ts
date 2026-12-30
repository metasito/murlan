import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  alreadyFiled,
  bodyFor,
  checkMain,
  decideMainHealth,
  MAIN_RED_LABEL,
  RUNS_BACK,
  titleFor,
  WINDOW,
  type FiledIssue,
  type MainRun,
} from "../../tools/ci/mainHealth.ts";
import type { JobRow } from "../../tools/ci/ciVerdict.ts";
import { ciCall, fieldOf, restJobs, restRun, restRuns } from "../helpers/restCi.ts";

const RED: MainRun = {
  databaseId: 34647545165,
  conclusion: "failure",
  status: "completed",
  headSha: "2646def6abc",
  url: "https://github.com/metasito/murlan/actions/runs/34647545165",
};

const GREEN: MainRun = { ...RED, conclusion: "success" };

const JOBS: JobRow[] = [
  { name: "Typecheck and tests", conclusion: "failure", steps: 9 },
  { name: "Build", conclusion: "success", steps: 4 },
  { name: "Browser tests (1)", conclusion: "success", steps: 9 },
];

/**
 * A GitHub that keeps the issues filed against it, so "the same red run twice" is answered by the
 * state a second call would really read rather than by a stub told what to say.
 */
function fakeGh(runs: MainRun[], seed: FiledIssue[] = [], jobsOf: Record<number, JobRow[]> = {}) {
  const issues = [...seed];
  const calls: string[][] = [];
  let next = 900;
  const gh = (args: string[]) => {
    calls.push(args);
    const ci = ciCall(args);
    if (ci?.kind === "runs") return JSON.stringify(restRuns(runs));
    if (ci?.kind === "jobs") return JSON.stringify(restJobs(jobsOf[ci.id!] ?? JOBS));
    if (ci?.kind === "issues") {
      // Newest first, and only the page asked for, as GitHub itself answers.
      const limit = Number(ci.query.get("per_page"));
      const rows = [...issues].reverse().slice(0, limit);
      return JSON.stringify(rows.map((i) => ({ number: i.number, title: i.title, html_url: i.url, state: (i.state ?? "open").toLowerCase() })));
    }
    if (ci?.kind === "create") {
      const number = (next += 1);
      const url = `https://github.com/metasito/murlan/issues/${number}`;
      issues.push({ number, title: String(fieldOf(args, "title")), url, state: "OPEN" });
      return JSON.stringify({ html_url: url });
    }
    if (ci?.kind === "comment") return "{}";
    if (ci?.kind === "edit-issue") {
      const issue = issues.find((i) => i.number === ci.id);
      if (!issue) throw new Error(`no issue ${ci.id}`);
      if (fieldOf(args, "state") === "closed") issue.state = "CLOSED";
      issue.title = fieldOf(args, "title") ?? issue.title;
      return "{}";
    }
    throw new Error(`unexpected gh call: ${args.join(" ")}`);
  };
  const created = () => calls.filter((c) => ciCall(c)?.kind === "create");
  const closed = () => calls.filter((c) => ciCall(c)?.kind === "edit-issue" && fieldOf(c, "state") === "closed");
  return { gh, calls, created, closed, issues };
}

describe("the DoD path, off a fixture gh payload", () => {
  test("a red main files exactly one issue, carrying the run id and the failing step", () => {
    const hub = fakeGh([RED]);
    const health = checkMain({ repo: "metasito/murlan", gh: hub.gh });

    assert.equal(health.state, "filed");
    assert.equal(hub.created().length, 1);
    const [args] = hub.created();
    assert.equal(fieldOf(args, "title"), titleFor(RED.databaseId));
    const body = String(fieldOf(args, "body"));
    assert.match(body, /Typecheck and tests/, "the failing job belongs in the body");
    assert.match(body, new RegExp(String(RED.databaseId)), "so does the run");
    assert.match(body, /2646def6abc/, "and the commit it ran against");
  });

  test("the same red main files once, its issue open or closed since", () => {
    const hub = fakeGh([RED]);
    const check = () => checkMain({ repo: "metasito/murlan", gh: hub.gh });
    const seen = [check(), check()];
    hub.issues[0].state = "CLOSED";
    seen.push(check());

    assert.equal(hub.created().length, 1, "a later call must find the first call's issue");
    assert.deepEqual(seen.map((h) => (h.state === "filed" ? h.runId : h.state)), Array(3).fill(RED.databaseId));
  });

  test("a later red run is told once on the issue still open, and files a new one after that closed", () => {
    const runs = [RED];
    const hub = fakeGh(runs);
    const comments = () => hub.calls.filter((c) => ciCall(c)?.kind === "comment");
    const check = () => checkMain({ repo: "metasito/murlan", gh: hub.gh });
    check();
    const later: MainRun = { ...RED, databaseId: RED.databaseId + 1, url: "https://example.test/later" };
    runs.unshift(later);
    const again = check();
    check();
    assert.equal(hub.created().length, 1, "one ongoing red is one issue, however many nights it lasts");
    assert.equal(comments().length, 1);
    assert.match(String(fieldOf(comments()[0], "body")), /example\.test\/later[\s\S]*Typecheck and tests/);
    assert.equal(hub.issues[0].title, titleFor(later.databaseId));
    assert.deepEqual(again, { state: "filed", runId: later.databaseId, title: titleFor(later.databaseId), why: "Typecheck and tests failed", url: hub.issues[0].url });

    hub.issues[0].state = "CLOSED";
    runs.unshift({ ...RED, databaseId: RED.databaseId + 2 });
    check();
    assert.equal(hub.created().length, 2);
  });

  test("an unreachable gh is an unknown, never a throw", () => {
    const health = checkMain({
      repo: "metasito/murlan",
      gh: () => {
        throw new Error("gh: could not connect\nand a second line");
      },
    });
    assert.equal(health.state, "unknown");
    assert.match(health.why, /could not connect/);
    assert.equal(health.why.includes("\n"), false, "one line, because it lands in a one-line row");
  });

  test("the issue carries the label the duplicate check reads", () => {
    const hub = fakeGh([RED]);
    checkMain({ repo: "metasito/murlan", gh: hub.gh });
    const [args] = hub.created();
    const labels = args.filter((a) => a.startsWith("labels[]=")).map((a) => a.slice("labels[]=".length));
    assert.ok(labels.includes(MAIN_RED_LABEL), `create must carry ${MAIN_RED_LABEL}`);
    assert.ok(labels.includes("ready-for-agent"), "and reach the queue");
    const list = hub.calls.find((c) => ciCall(c)?.kind === "issues") ?? [];
    assert.equal(ciCall(list)?.query.get("labels"), MAIN_RED_LABEL, "the same label, or the dedupe reads the wrong set");
  });
});

describe("a green main closes the main-red issues it filed", () => {
  const REPO = "metasito/murlan";
  const filed = (number: number, runId: number, state = "OPEN"): FiledIssue => ({ number, title: titleFor(runId), state });
  const closedNumbers = (hub: ReturnType<typeof fakeGh>) => hub.closed().map((c) => ciCall(c)?.id);

  test("green closes an open older main-red issue, with a comment naming the green run", () => {
    const hub = fakeGh([GREEN], [filed(5, GREEN.databaseId - 3)]);
    assert.equal(checkMain({ repo: REPO, gh: hub.gh }).state, "green");
    const [args] = hub.closed();
    assert.equal(ciCall(args)?.id, 5);
    assert.ok(args.includes(`repos/${REPO}/issues/5`));
    const comment = hub.calls.find((c) => ciCall(c)?.kind === "comment" && ciCall(c)?.id === 5) ?? [];
    assert.equal(fieldOf(comment, "body"), `main is green again: ci.yml run ${GREEN.databaseId}.`);
    assert.equal(hub.issues[0].state, "CLOSED");
    assert.equal(hub.created().length, 0, "and files nothing");
  });

  test("closes neither a closed issue, nor one naming a newer run, nor one naming none", () => {
    const issues = [
      { number: 3, title: "main is unhappy", state: "OPEN" },
      filed(4, GREEN.databaseId - 9, "CLOSED"),
      filed(5, GREEN.databaseId - 3),
      filed(6, GREEN.databaseId + 1),
    ];
    assert.deepEqual(decideMainHealth(GREEN, JOBS, issues), { state: "green", why: "ci.yml passed", runId: GREEN.databaseId, close: [5] });
  });

  test("unknown closes nothing; the same issue closes once main is really green", () => {
    const runs: MainRun[] = [];
    const hub = fakeGh(runs, [filed(5, GREEN.databaseId - 3)]);
    for (const status of [undefined, "in_progress", "queued"]) {
      runs.splice(0, 1, ...(status ? [{ ...GREEN, status, conclusion: null }] : []));
      assert.equal(checkMain({ repo: REPO, gh: hub.gh }).state, "unknown");
    }
    assert.deepEqual(closedNumbers(hub), []);
    runs[0] = GREEN;
    checkMain({ repo: REPO, gh: hub.gh });
    assert.deepEqual(closedNumbers(hub), [5]);
  });

  test("a gh issue close that throws still returns green, and the next close is still tried", () => {
    const hub = fakeGh([GREEN], [filed(5, GREEN.databaseId - 3), filed(6, GREEN.databaseId - 2)]);
    const gh = (args: string[]) => {
      if (ciCall(args)?.kind === "edit-issue" && ciCall(args)?.id === 6) throw new Error("HTTP 403");
      return hub.gh(args);
    };
    assert.equal(checkMain({ repo: REPO, gh }).state, "green");
    assert.deepEqual(closedNumbers(hub), [5]);
  });
});

describe("decideMainHealth", () => {
  const none: FiledIssue[] = [];

  test("a green run with the browser suite skipped, or no job at all, is unknown; one its pull request's jobs skipped is green", () => {
    const run = (browser: string): JobRow[] => [{ name: "Browser tests (1)", conclusion: browser, steps: 4 }, { name: "Lint", conclusion: "skipped", steps: 0 }];
    assert.equal(decideMainHealth(GREEN, run("skipped"), none).state, "unknown");
    assert.equal(decideMainHealth(GREEN, [], none).state, "unknown");
    assert.equal(decideMainHealth(GREEN, run("success"), none).state, "green");
  });

  test("a cancelled run, or a runner that ran no step, is not main being broken", () => {
    const jobs: JobRow[] = [{ name: "Typecheck and tests", conclusion: "failure", steps: 0 }];
    assert.equal(decideMainHealth({ ...RED, conclusion: "cancelled" }, [], none).state, "unknown", "ci.yml cancels its own in-progress runs on every push");
    assert.equal(decideMainHealth(RED, jobs, none).state, "unknown");
  });

  test("a CI gate red with no other job red is main being broken, and files naming the gate", () => {
    const jobs: JobRow[] = [
      { name: "Typecheck and tests", conclusion: "success", steps: 9 },
      { name: "CI gate", conclusion: "failure", steps: 3 },
    ];
    const health = decideMainHealth(RED, jobs, none);
    assert.equal(health.state, "file");
    assert.match(health.why, /CI gate/);
  });

  test("a timed-out run and a startup failure are main being broken", () => {
    const timedOut: JobRow[] = [{ name: "Typecheck and tests", conclusion: "cancelled", steps: 13, timedOut: true }];
    assert.equal(decideMainHealth({ ...RED, conclusion: "timed_out" }, timedOut, none).state, "file");
    assert.equal(decideMainHealth({ ...RED, conclusion: "startup_failure" }, [], none).state, "file");
  });
});

describe("a run that ran no suite says nothing about main", () => {
  const REPO = "metasito/murlan";
  const at = (n: number, over: Partial<MainRun> = {}): MainRun => ({ ...GREEN, databaseId: GREEN.databaseId + n, event: "push", ...over });
  const nightly = (n: number, conclusion: string): MainRun => at(n, { conclusion, event: "schedule" });
  const SKIPPED: JobRow[] = [
    { name: "Does this change need the suite?", conclusion: "success", steps: 9 },
    { name: "Lint", conclusion: "success", steps: 9 },
    { name: "Browser tests", conclusion: "skipped", steps: 0 },
    { name: "CI gate", conclusion: "success", steps: 4 },
  ];
  const suite = (lint: string): JobRow[] => [
    { name: "Lint", conclusion: lint, steps: 9 },
    { name: "Browser tests (1)", conclusion: "success", steps: 9 },
  ];

  test("a skipped merge after a red nightly leaves main red, and closes nothing", () => {
    const open = [{ number: 5, title: titleFor(GREEN.databaseId - 3), state: "OPEN" }];
    const hub = fakeGh([at(2), at(1), nightly(0, "failure")], open, { [at(2).databaseId]: SKIPPED, [at(1).databaseId]: SKIPPED, [GREEN.databaseId]: suite("failure") });
    const health = checkMain({ repo: REPO, gh: hub.gh });
    assert.equal(health.state, "filed");
    assert.match(health.why, /Lint/);
    assert.equal(hub.closed().length, 0);
  });

  test("a cancelled or still-running newest run does not hide the red under it", () => {
    const runs = [at(2, { status: "in_progress", conclusion: null }), at(1, { conclusion: "cancelled" }), nightly(0, "failure")];
    const hub = fakeGh(runs, [], { [at(1).databaseId]: [], [GREEN.databaseId]: suite("failure") });
    assert.equal(checkMain({ repo: REPO, gh: hub.gh }).state, "filed");
  });

  test("a run that ran the suite green closes, over skipped merges after it", () => {
    const open = [{ number: 5, title: titleFor(GREEN.databaseId - 3), state: "OPEN" }];
    const hub = fakeGh([at(1), nightly(0, "success"), nightly(-3, "failure")], open, {
      [at(1).databaseId]: SKIPPED,
      [GREEN.databaseId]: suite("success"),
      [at(-3).databaseId]: suite("failure"),
    });
    assert.deepEqual([checkMain({ repo: REPO, gh: hub.gh }).state, hub.closed().length], ["green", 1]);
  });
});

test("alreadyFiled matches the whole run id in the title, whatever else the title says", () => {
  const issues: FiledIssue[] = [{ number: 1, title: `[bug] ${titleFor(77)} — still red` }];
  assert.ok(alreadyFiled(77, issues));
  assert.equal(alreadyFiled(7, issues), undefined, "a prefix of the id is a different run");
  assert.equal(alreadyFiled(770, issues), undefined);
});

describe("what is asked of GitHub", () => {
  test("the run read is pinned to ci.yml on main", () => {
    const hub = fakeGh([RED]);
    checkMain({ repo: "metasito/murlan", gh: hub.gh });
    const runs = hub.calls.find((c) => ciCall(c)?.kind === "runs") ?? [];
    assert.match(String(runs.at(-1)), /actions\/workflows\/ci\.yml\/runs\?/, "another workflow's green would read as main's");
    assert.equal(ciCall(runs)?.query.get("branch"), "main");
    assert.equal(ciCall(runs)?.query.get("per_page"), String(RUNS_BACK));
    const run = restRun(RED);
    assert.ok(run.html_url && run.status && run.id, "the url, status and id the module reads all come from the REST run");
  });

  test("the dedupe window is a list, never a search", () => {
    const hub = fakeGh([RED]);
    checkMain({ repo: "metasito/murlan", gh: hub.gh });
    assert.ok(!hub.calls.some((c) => c.some((a) => a.includes("search/"))), "search trails its own writes by minutes");
    const list = hub.calls.find((c) => ciCall(c)?.kind === "issues") ?? [];
    assert.equal(Number(ciCall(list)?.query.get("per_page")), WINDOW);
    assert.equal(ciCall(list)?.query.get("state"), "all", "a closed issue still means this run was reported");
  });
});

test("a pull request from a fork's own main is not main's run", () => {
  const hub = fakeGh([{ ...RED, databaseId: RED.databaseId + 1, event: "pull_request" }, { ...GREEN, event: "push" }]);
  assert.equal(checkMain({ repo: "metasito/murlan", gh: hub.gh }).state, "green");
  assert.equal(hub.created().length, 0);
});

test("the body says what is missing rather than printing undefined", () => {
  const body = bodyFor({ state: "file", runId: 5, title: titleFor(5), why: "x" }, undefined);
  assert.equal(body.includes("undefined"), false);
  assert.match(body, /id 5/);
});
