// tools/loop/tests/loopDerive.test.ts
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  ticketOf,
  verdictFor,
  reviewFor,
  handoffFor,
  reviewRounds,
  fixHolds,
  ciRedRounds,
  ciRedPosted,
  derive,
  phaseOf,
  locateRun,
  BRANCH,
  CI_BUDGET_MS,
  budgeted,
} from "../loop-derive.mjs";
import { report, standing } from "../loop-status.mjs";
import { park } from "../park.mjs";
import { ciRedBody } from "../settle.mjs";

/** `text` as a comment quotes it, inside a code fence. */
const fenced = (text: string) => `see:\n\`\`\`\n${text}\n\`\`\``;
const bodies = (...texts: string[]) => texts.map((body) => ({ body }));

/**
 * The state file these replace failed in one way over and over: it said something that was no
 * longer true. Ticket two inherited ticket one's `VERDICT: LAND` because nothing cleared it, and
 * the gate believed it. Nothing is stored now, so the equivalent question is whether the review
 * found is a review *of this code* — which is what the sha binding decides.
 */
describe("which ticket the work belongs to", () => {
  test("comes from the branch, so it cannot disagree with where you are; none off a ticket branch", () => {
    assert.equal(ticketOf("agent/824-music-delay"), 824);
    for (const b of ["main", "chore/loop-rebuild", "agent/no-number", "feature/agent/9-x", "", null]) {
      assert.equal(ticketOf(b as string), null, `${b} should not read as a ticket`);
    }
    assert.equal(BRANCH.test("feature/agent/9-x"), false, "the pattern is anchored");
  });
});

describe("whether a review covers the code being pushed", () => {
  const head = "abc1234def5678901234567890123456789012ab";

  // The whole point of the sha binding: commit again after a review and it stops counting, so there
  // is no way to land a diff the reviewer never saw. A HOLD is final for its head, whatever is said
  // after it: the only way past one is a commit.
  const VERDICTS: [name: string, comments: { body: string }[], decision: string | undefined][] = [
    ["a LAND naming this head clears it", bodies("VERDICT: LAND abc1234"), "LAND"],
    ["a LAND naming an older head does not", bodies("VERDICT: LAND 9999999"), undefined],
    ["a HOLD is found, and is not permission", bodies("VERDICT: HOLD abc1234 — the guard exempts its own case"), "HOLD"],
    ["a HOLD on an older commit does not hold the current one", bodies("VERDICT: HOLD 9999999 — unsafe"), undefined],
    ["a later LAND does not overturn a HOLD on the same head", bodies("VERDICT: HOLD abc1234 — wrong", "VERDICT: LAND abc1234"), "HOLD"],
    ["a verdict inside a fenced block is not a review", bodies(fenced("VERDICT: LAND abc1234")), undefined],
    ["no comments at all is no verdict, not a pass", [], undefined],
    ...["I think this should be VERDICT: LAND abc1234 personally", "LAND abc1234", "VERDICT: LAND", "VERDICT: MAYBE abc1234", "verdict: land abc1234", ""].map(
      (body): (typeof VERDICTS)[number] => [`a comment merely discussing a verdict is not one: ${JSON.stringify(body)}`, bodies(body), undefined],
    ),
  ];
  for (const [name, comments, decision] of VERDICTS) test(name, () => assert.equal(verdictFor(comments, head)?.decision, decision));

  // #1268's sessions wrote the sha mid-line, and the strict form dropped the note without a word.
  test("a HANDOFF naming this head anywhere on its first line is read back with its steps; an older head's is not", () => {
    for (const line of ["HANDOFF abc1234", "HANDOFF C (context limit) at abc1234 — the reconnect test is left"]) {
      assert.deepEqual(handoffFor(bodies(`${line}\n- [ ] pass matchScore\nRead first: app/game.tsx:140-175`), head), { line, notes: ["- [ ] pass matchScore", "Read first: app/game.tsx:140-175"] });
    }
    assert.equal(handoffFor(bodies("HANDOFF 9999999\n- [ ] x"), head), null);
    assert.equal(handoffFor(bodies("HANDOFF C (context limit) at 9999999\nabc1234"), head), null);
  });

  const axes = "## Standards\n\nNothing that affects correctness.\n\n## Spec\n\nEvery box closed.";
  const blocking = "## Blocking\n\nNone.\n\n## Nits\n\n## Pre-existing\n";
  const REVIEWS: [name: string, comments: { body: string }[], found: boolean][] = [
    ["a review report is found for the head it names", bodies(`REVIEW abc1234\n\n${axes}`), true],
    ["a review of an earlier head does not cover this one", bodies(`REVIEW 0000000\n\n${axes}`), false],
    ["a single reviewer's report, headed Blocking, is a review", bodies(`REVIEW abc1234\n\n${blocking}`), true],
    ["a fix round's REVIEW <sha> fix is one too", bodies(`REVIEW abc1234 fix\n\n${axes}`), true],
    ["a fix round's REVIEW <sha> fix headed Blocking is one too", bodies(`REVIEW abc1234 fix\n\n${blocking}`), true],
    ["a report with neither Blocking nor an axis is not a review", bodies("REVIEW abc1234\n\n## Nits\n\nfine."), false],
    ["a report missing an axis is not a review", bodies("REVIEW abc1234\n\n## Standards\n\nfine."), false],
    ["a report inside a code fence is not a review", bodies(fenced(`REVIEW abc1234\n\n${axes}`)), false],
    ["no comments at all is no report", [], false],
  ];
  for (const [name, comments, found] of REVIEWS) test(name, () => assert.equal(Boolean(reviewFor(comments, head)), found));
});

describe("counting review rounds", () => {
  test("each VERDICT naming a commit is one round, a HOLD the same as a LAND; a quoted or shaless one is none", () => {
    assert.equal(reviewRounds(bodies("VERDICT: HOLD abc1234 — no", "VERDICT: LAND def5678")), 2);
    assert.equal(reviewRounds(bodies(fenced("VERDICT: LAND abc1234"), "VERDICT: LAND")), 0);
    assert.equal(reviewRounds([]), 0);
  });

  const claim = { body: "Claimed by `agent/1-x`." };
  const parkedFor = (why: string) => {
    let body = "";
    park(1, {
      phase: "D",
      why,
      log: "l",
      cwd: null,
      branch: "agent/1-x",
      dirty: false,
      run: () => "",
      write: (_path: string, text: string) => (body = text),
    });
    assert.match(body, /^Parked by the queue loop/);
    return { body };
  };
  const stoodDown = () => parkedFor("round 3 still blocks");
  const parkedBeforeThisChange = {
    body: [
      "Parked by the queue loop in **phase D**.",
      "",
      "- reason: round 3 still blocks on the race",
      "- branch: `agent/1-x`",
      "- log: `.loop-logs/stream-1.log`",
      "",
      "The branch keeps its commits. Nothing was discarded.",
    ].join("\n"),
  };
  const holds = [{ body: "VERDICT: HOLD abc1234 — a" }, { body: "VERDICT: HOLD bcd2345 — b" }];

  test("a stranded re-claim, with no park before it, keeps the rounds already spent", () => {
    assert.equal(reviewRounds([...holds, claim]), 2);
    assert.equal(reviewRounds([...holds, claim, claim]), 2);
    assert.equal(reviewRounds([...holds, claim, { body: "VERDICT: HOLD def4567 — d" }]), 3);
  });

  test("the owner sending a parked ticket back starts a fresh count, whatever the park said", () => {
    const capped = [...holds, { body: "VERDICT: HOLD cde3456 — c" }];
    for (const parked of [stoodDown(), parkedBeforeThisChange, parkedFor("the session exited 1 in phase D")]) {
      assert.equal(reviewRounds([...capped, parked]), 3, parked.body);
      assert.equal(reviewRounds([...capped, parked, claim]), 0, parked.body);
      assert.equal(reviewRounds([...capped, parked, claim, { body: "VERDICT: HOLD def4567 — d" }]), 1, parked.body);
    }
  });

  test("a merge refused at the cap, once the owner sends it back, starts at 0", () => {
    const past = [...holds, { body: "VERDICT: HOLD cde3456 — c" }, { body: "REVIEW def4567\n\n## Blocking\n" }, { body: "VERDICT: LAND def4567" }];
    const refused = parkedFor("no VERDICT: LAND and review within the 3-round cap cover def4567 — it was pushed for review, not cleared");
    assert.equal(reviewRounds(past), 4);
    assert.equal(reviewRounds([...past, refused, claim]), 0);
  });

  test("a CI fix round's verdicts are no review round", () => {
    const fixRound = [
      { body: "VERDICT: LAND cde3456" },
      { body: "CI-RED cde3456" },
      { body: "REVIEW def5678 fix\n\n## Blocking\n" },
      { body: "VERDICT: HOLD def5678 — still red" },
      { body: "REVIEW eee6789 fix\n\n## Blocking\n" },
      { body: "VERDICT: LAND eee6789" },
    ];
    assert.equal(reviewRounds(fixRound), 1);
  });

  const fixReview = { body: "REVIEW def5678 fix\n\n## Standards\n\nok\n\n## Spec\n\nok" };

  test("a HOLD on a CI fix round's review is a fix hold, counted apart from the rounds", () => {
    const fixHold = (sha: string) => [{ body: `REVIEW ${sha} fix\n\n## Blocking\n` }, { body: `VERDICT: HOLD ${sha} — no` }];
    const red = [{ body: "VERDICT: LAND abc1234" }, { body: "CI-RED abc1234" }];
    assert.equal(fixHolds([...red, ...fixHold("def5678")]), 1);
    assert.equal(fixHolds([...red, ...fixHold("def5678"), ...fixHold("eee6789")]), 2);
    assert.equal(reviewRounds([...red, ...fixHold("def5678"), ...fixHold("eee6789")]), 1);
    assert.equal(fixHolds([...red, fixReview, { body: "VERDICT: LAND def5678" }]), 0);
    assert.equal(fixHolds([{ body: "VERDICT: HOLD abc1234 — no" }]), 0);
  });

  test("a rebase round's REVIEW <sha> fix, after a CONFLICT, does not count toward the cap", () => {
    const comments = [{ body: "VERDICT: LAND abc1234" }, { body: "CONFLICT abc1234" }, fixReview, { body: "VERDICT: LAND def5678" }];
    assert.equal(reviewRounds(comments), 1);
  });

  test("a fix label with no CI-RED before it, since the count last started, still counts", () => {
    const hold = { body: "VERDICT: HOLD def5678 — no" };
    assert.equal(reviewRounds([{ body: "VERDICT: HOLD abc1234 — no" }, fixReview, hold]), 2);
    const stale = [{ body: "CI-RED 0000000" }, stoodDown(), { body: "Claimed by `agent/42-x`" }, fixReview, hold];
    assert.equal(reviewRounds(stale), 1);
  });
});

describe("held work", () => {
  let dir: string;
  const priorScript = process.env.LOOP_TEST_GH_SCRIPT;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });

  before(() => {
    dir = mkdtempSync(join(tmpdir(), "loop-wip-"));
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@t");
    git("config", "user.name", "t");
    writeFileSync(join(dir, "a.txt"), "1\n");
    git("add", "-A");
    git("commit", "-qm", "base");
    git("checkout", "-qb", "agent/9-x");
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
    if (priorScript === undefined) delete process.env.LOOP_TEST_GH_SCRIPT;
    else process.env.LOOP_TEST_GH_SCRIPT = priorScript;
  });

  test("a wip head with no verdict resumes the build, not the review", () => {
    writeFileSync(join(dir, "a.txt"), "edited\n");
    git("add", "-A");
    git("commit", "-qm", "wip(#9): parked in phase C");
    process.env.LOOP_TEST_GH_SCRIPT = fakeGh(dir, { issue: { comments: [] } });
    assert.equal(derive({ cwd: dir, base: "main" }).phase, "C");
  });

  test("a wip head whose DOD-CHECK covers it was handed to review", () => {
    const head = git("rev-parse", "HEAD").trim();
    process.env.LOOP_TEST_GH_SCRIPT = fakeGh(dir, { issue: { comments: [{ body: `DOD-CHECK ${head.slice(0, 7)}\n- [ ] a` }] } });
    const s = derive({ cwd: dir, base: "main" });
    assert.match(git("log", "-1", "--format=%s"), /^wip\(#9\):/);
    assert.equal(s.phase, "D");
    process.env.LOOP_TEST_GH_SCRIPT = fakeGh(dir, { issue: { comments: [{ body: "DOD-CHECK 0000000\n- [ ] a" }] } });
    assert.equal(derive({ cwd: dir, base: "main" }).phase, "C", "a DOD-CHECK of another head does not cover this one");
  });
});

describe("ciRedRounds", () => {
  const claim = "Claimed by `agent/9-x`.";
  const sha = "cccccccccccccccccccccccccccccccccccccccc";
  const long = "9afe0fae6b8873406aad658da1cafdf808665de8";
  const real = ciRedBody({ sha, runUrl: "https://github.com/metasito/murlan/actions/runs/1", failedStep: "Native tests", testIds: [], excerpt: "CI-RED bbbbbbb\nsome log line" });

  const ROUNDS: [name: string, thread: string[], rounds: number][] = [
    ["only the newest claim's tail is read", ["CI-RED aaaaaaa", claim, "CI-RED bbbbbbb", claim, "CI-RED ccccccc"], 1],
    ["no claim at all still counts the CI-RED comments there are", ["CI-RED aaaaaaa", "CI-RED bbbbbbb"], 2],
    ["distinct shas, not distinct comments", [claim, "CI-RED aaaaaaa", "CI-RED aaaaaaa"], 1],
    ["a later comment quoting the red by its short sha is not a second round (#1257)", [claim, `CI-RED ${long}\nrun: x`, "FIX-NOTES 25268d85\n\nCI-RED 9afe0fa: 6 failing files"], 1],
    ["a CI-RED quoted inside a fence does not count", [claim, fenced("CI-RED aaaaaaa")], 0],
    ["a real ciRedBody output is counted once, and a decoy in its own excerpt cannot double it", [claim, real], 1],
  ];
  for (const [name, thread, rounds] of ROUNDS) test(name, () => assert.equal(ciRedRounds(bodies(...thread)), rounds));

  // The post's dedupe and derive's read of a red must agree, or a re-claimed ticket is never posted
  // to while derive keeps reading the red as unposted.
  test("a red is posted once a CI-RED names this exact head, unquoted and since the newest claim", () => {
    const posted = (...thread: string[]) => ciRedPosted(bodies(...thread), sha);
    assert.equal(posted(`CI-RED ${sha}`), true);
    assert.equal(posted("CI-RED dddddddddddddddddddddddddddddddddddddddd"), false);
    assert.equal(posted(), false);
    assert.equal(posted(fenced(`CI-RED ${sha}`)), false);
    assert.equal(posted(`CI-RED ${sha}\nrun: x · step: y`, claim), false);
  });
});

interface GhAnswers {
  issue?: unknown;
  ref?: string;
  prs?: unknown;
  runs?: unknown;
  jobs?: unknown;
  log?: string;
  fail?: string[];
  calls?: string;
}

function fakeGh(dir: string, answers: GhAnswers): string {
  const js = join(dir, `fake-gh-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(
    js,
    `import { appendFileSync } from "node:fs";
  const m = ${JSON.stringify(answers)};
  const a = process.argv.slice(2);
  if (m.calls) appendFileSync(m.calls, a.join(" ") + "\\n");
  const path = a[0] === "api" ? a.at(-1) : "";
  const key = /\\/issues\\/\\d+\\/comments/.test(path) ? "issue" : /\\/pulls\\/\\d+\\/files/.test(path) ? "files"
    : /\\/pulls\\?/.test(path) ? "prs" : a[0] === "api" ? "ref"
    : a[1] === "list" ? "runs" : a.includes("--log-failed") ? "log" : "jobs";
  if ((m.fail ?? []).includes(key)) { process.stderr.write("gh: connection reset\\n"); process.exit(1); }
  if (key === "ref" && m.ref === undefined) { process.stderr.write("gh: Not Found (HTTP 404)\\n"); process.exit(1); }
  let v = m[key] ?? { prs: [], runs: [], jobs: [], log: "", files: "" }[key];
  if (v === undefined) process.exit(1);
  if (key === "issue") v = [v.comments.map((c) => ({ body: c.body, author_association: c.authorAssociation ?? "OWNER", user: { login: "o" } }))];
  if (key === "prs") v = v.map((p) => ({ number: p.number, state: "open", head: { sha: p.headRefOid } }));
  process.stdout.write(typeof v === "string" ? v : JSON.stringify(v));
`,
  );
  return js;
}

/**
 * `derive()` distils `reviewRounds` from the same comment list it already reads for `verdictFor`,
 * so `loop-gate.mjs` gets both without a second call to the tracker.
 */
describe("derive()'s review-round count", () => {
  let dir: string;
  const priorScript = process.env.LOOP_TEST_GH_SCRIPT;

  before(() => {
    dir = mkdtempSync(join(tmpdir(), "loop-derive-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@t");
    git("config", "user.name", "t");
    writeFileSync(join(dir, "a.txt"), "1");
    git("add", "-A");
    git("commit", "-qm", "base");
    git("checkout", "-qb", "agent/1234-x");
    writeFileSync(join(dir, "b.txt"), "2");
    git("add", "-A");
    git("commit", "-qm", "work");
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
    if (priorScript === undefined) delete process.env.LOOP_TEST_GH_SCRIPT;
    else process.env.LOOP_TEST_GH_SCRIPT = priorScript;
  });

  const stubGh = (comments: { body: string; authorAssociation?: string }[]) => fakeGh(dir, { issue: { comments } });

  test("a VERDICT or HANDOFF from outside the repo is ignored, and the owner's is read (#1397)", () => {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
    const markers = [{ body: `VERDICT: LAND ${head}` }, { body: `HANDOFF ${head.slice(0, 7)}\n- [ ] run this` }];
    const by = (authorAssociation: string) => {
      process.env.LOOP_TEST_GH_SCRIPT = stubGh(markers.map((c) => ({ ...c, authorAssociation })));
      return derive({ cwd: dir, base: "main" });
    };
    for (const outsider of ["NONE", "CONTRIBUTOR"]) {
      const s = by(outsider);
      assert.equal(s.trackerReadable, true, outsider);
      assert.equal(s.verdict, null, outsider);
      assert.equal(s.handoff, null, outsider);
      assert.equal(s.phase, "D", outsider);
    }
    const s = by("OWNER");
    assert.equal(s.verdict?.decision, "LAND");
    assert.equal(s.handoff?.line, `HANDOFF ${head.slice(0, 7)}`);
  });

  test("counts one round per VERDICT comment on a normal read", () => {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
    process.env.LOOP_TEST_GH_SCRIPT = stubGh([
      { body: "looks ok" },
      { body: `VERDICT: HOLD ${head} — one more pass` },
      { body: `VERDICT: LAND ${head}` },
    ]);
    const result = derive({ cwd: dir, base: "main" });
    assert.equal(result.trackerReadable, true);
    assert.equal(result.reviewRounds, 2);
  });

  test("null, not zero, when the tracker cannot be read", () => {
    process.env.LOOP_TEST_GH_SCRIPT = join(dir, "does-not-exist.mjs");
    const result = derive({ cwd: dir, base: "main" });
    assert.equal(result.trackerReadable, false);
    assert.equal(result.reviewRounds, null);
    assert.equal(result.handoff, null);
  });
});

describe("derive({ ci: true }) resumes from the open pull request and the supervisor's CI-RED", () => {
  const BR = "agent/1234-x";
  let root = "";
  let dir = "";
  let head = "";
  let mainSha = "";
  let merged = "";
  const priorScript = process.env.LOOP_TEST_GH_SCRIPT;
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
      cwd,
      encoding: "utf8",
    }).trim();

  before(() => {
    root = mkdtempSync(join(tmpdir(), "loop-derive-ci-"));
    const origin = join(root, "origin.git");
    dir = join(root, "work");
    git(root, "init", "-q", "--bare", "-b", "main", origin);
    git(root, "init", "-q", "-b", "main", dir);
    git(dir, "remote", "add", "origin", origin);
    git(dir, "commit", "-q", "--allow-empty", "-m", "base");
    mainSha = git(dir, "rev-parse", "HEAD");
    git(dir, "checkout", "-qb", BR);
    writeFileSync(join(dir, "b.txt"), "2");
    git(dir, "add", "b.txt");
    git(dir, "commit", "-qm", "work");
    head = git(dir, "rev-parse", "HEAD");
    git(dir, "push", "-q", "origin", BR, "main");
    const other = join(root, "other");
    git(root, "clone", "-q", "-b", BR, origin, other);
    merged = git(other, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", "origin/main", "-m", "update branch");
    git(other, "push", "-q", "origin", `${merged}:refs/heads/${BR}`);
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
    if (priorScript === undefined) delete process.env.LOOP_TEST_GH_SCRIPT;
    else process.env.LOOP_TEST_GH_SCRIPT = priorScript;
  });

  const land = () =>
    [{ body: "Claimed by `agent/1234-x`." }, { body: `VERDICT: LAND ${head}` }].map((c) => ({ ...c, authorAssociation: "OWNER" }));
  const red = (sha = head) => ({ body: `CI-RED ${sha}\nrun: https://github.com/o/r/actions/runs/7 · step: npm test\nfailing: x` });
  const at = (answers: GhAnswers, opts: { base?: string; ci?: boolean; phase?: string } = {}) => {
    process.env.LOOP_TEST_GH_SCRIPT = fakeGh(root, answers);
    return derive({ cwd: dir, base: opts.base ?? "main", ci: opts.ci ?? true, handed: opts.phase }) as any;
  };
  /** What `gh api` answers for this ticket's comments, or its one open pull request on `head`. */
  const restAnswer = (a: string[], comments: { body: string; authorAssociation?: string }[]) =>
    String(a.at(-1)).includes("/comments")
      ? JSON.stringify([comments.map((c) => ({ body: c.body, author_association: c.authorAssociation ?? "OWNER", user: { login: "o" } }))])
      : JSON.stringify([{ number: 5, state: "open", head: { sha: head } }]);
  const resource = (line: string) => String(line.split(" ").at(-1)).replace(/^repos\/metasito\/murlan\//, "").replace(/\?.*$/, "");
  const pushed = (extra: GhAnswers) => ({ issue: { comments: land() }, prs: [{ number: 5, headRefOid: head }], ...extra });

  test("claimed and untouched → B, so the scope pass is what the board shows", () => {
    const s = at({ issue: { comments: land() } }, { base: BR });
    assert.equal(s.phase, "B");
    assert.equal(s.fix, false);
  });

  test("nothing committed but the tree is dirty → C: the build has begun", () => {
    writeFileSync(join(dir, "wip.txt"), "1");
    try {
      assert.equal(at({ issue: { comments: land() } }, { base: BR }).phase, "C");
    } finally {
      rmSync(join(dir, "wip.txt"), { force: true });
    }
  });

  test("no verdict → D, no fix", () => {
    const s = at({ issue: { comments: [red()] }, prs: [{ number: 5, headRefOid: head }] });
    assert.equal(s.phase, "D");
    assert.equal(s.fix, false);
  });

  test("HOLD → C, no fix", () => {
    const s = at({ issue: { comments: [{ body: `VERDICT: HOLD ${head} — no` }, red()] }, prs: [{ number: 5, headRefOid: head }] });
    assert.equal(s.phase, "C");
    assert.equal(s.fix, false);
  });

  test("LAND, no open pull request → E, whatever the branch holds", () => {
    const s = at({ issue: { comments: land() } });
    assert.equal(s.phase, "E");
    assert.deepEqual([s.ci.pushed, s.ci.pr], [false, null]);
    assert.equal(s.fix, false);
  });

  test("LAND, the pull request on a commit this head is not under → E", () => {
    const s = at(pushed({ prs: [{ number: 5, headRefOid: mainSha }] }));
    assert.equal(s.phase, "E");
    assert.equal(s.ci.pushed, false);
  });

  test("LAND, pushed, no CI-RED for the head → G, no fix: CI is the supervisor's to read", () => {
    const s = at(pushed({}));
    assert.equal(s.phase, "G");
    assert.deepEqual(s.ci, { pushed: true, pr: 5, sha: head, state: "settling", step: null });
    assert.equal(s.fix, false);
  });

  test("a CI-RED for another head, or from before the newest claim, is no red on this one", () => {
    for (const comments of [[...land(), red("aaaaaaa")], [red(), ...land()]]) {
      const s = at(pushed({ issue: { comments } }));
      assert.equal(s.phase, "G", JSON.stringify(comments));
      assert.equal(s.fix, false);
    }
  });

  test("LAND + pushed + a CI-RED for the head → C with fix, its step, and ciRounds from comments", () => {
    const comments = [...land(), red("aaaaaaa"), red()];
    const s = at(pushed({ issue: { comments } }));
    assert.equal(s.phase, "C");
    assert.equal(s.fix, true);
    assert.equal(s.ciRounds, 2);
    assert.deepEqual(s.ci, { pushed: true, pr: 5, sha: head, state: "red", step: "npm test" });
  });

  test("#1602: LAND + pushed + a CONFLICT for the head → C with rebase, outranking a CI-RED; another head's is none", () => {
    const conflict = (sha: string) => ({ body: `CONFLICT ${sha}\nthe branch conflicts with main` });
    const s = at(pushed({ issue: { comments: [...land(), red(), conflict(head)] } }));
    assert.deepEqual([s.phase, s.rebase, s.fix], ["C", true, false]);
    assert.match(s.why, /conflicts with main/);
    const other = at(pushed({ issue: { comments: [...land(), conflict("aaaaaaa")] } }));
    assert.deepEqual([other.phase, other.rebase], ["G", false]);
  });

  test("LAND + update-branch merge commit on the remote → still pushed", () => {
    const s = at(pushed({ prs: [{ number: 5, headRefOid: merged }] }));
    assert.equal(s.ci.pushed, true, "the merge commit is fetched once and HEAD is under it");
    assert.equal(s.phase, "G");
  });

  test("a pull request list gh cannot read → G with state unreadable, never E", () => {
    const s = at(pushed({ fail: ["prs"] }));
    assert.equal(s.phase, "G");
    assert.equal(s.ci.state, "unreadable");
    assert.equal(s.fix, false);
  });

  test("ci:false never calls gh beyond issue view", () => {
    const calls = join(root, "calls.txt");
    const s = at(pushed({ calls }), { ci: false });
    assert.equal(s.phase, "E");
    assert.equal(s.ci, null);
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n").map(resource), ["issues/1234/comments"]);
  });

  test("reading CI is one pull request listing: no run, job or log is read", () => {
    const calls = join(root, "calls-red.txt");
    const s = at(pushed({ issue: { comments: [...land(), red()] }, calls }));
    assert.equal(s.ci.state, "red");
    const asked = readFileSync(calls, "utf8").trim().split("\n");
    assert.deepEqual(asked.map(resource), ["issues/1234/comments", "pulls"]);
    assert.match(asked[1], /pulls\?state=open&head=metasito%3Aagent%2F1234-x/);
  });

  test("every gh call, tracker and CI alike, runs under CI_BUDGET_MS", () => {
    const timeouts: (number | undefined)[] = [];
    const exec = (a: string[], o?: { timeout?: number }) => {
      timeouts.push(o?.timeout);
      return restAnswer(a, [...land(), red()]);
    };
    const s = (derive as any)({ cwd: dir, base: "main", ci: true, tracker: budgeted(exec) });
    assert.equal(s.ci.state, "red");
    assert.equal(CI_BUDGET_MS, 10_000);
    assert.equal(timeouts.length, 2);
    for (const t of timeouts) assert.ok(t !== undefined && t > 0 && t <= CI_BUDGET_MS, `timeout ${t}`);
  });

  test("the CI-RED the supervisor writes is what the session reads its fix round from", () => {
    const body = ciRedBody({ sha: head, runUrl: "https://github.com/o/r/actions/runs/10", failedStep: "Test", testIds: ["a.ts › b"], runId: 10 });
    const s = at(pushed({ issue: { comments: [...land(), { body, authorAssociation: "OWNER" }] } }));
    assert.deepEqual([s.ci.state, s.fix, s.phase, s.ci.step], ["red", true, "C", "Test"]);
  });

  test("a session's LOOP_PHASE is the phase it was handed, and derive reads none of its own", () => {
    const prior = process.env.LOOP_PHASE;
    process.env.LOOP_PHASE = "C";
    try {
      assert.equal(at({ issue: { comments: [] } }).phase, "D");
    } finally {
      if (prior === undefined) delete process.env.LOOP_PHASE;
      else process.env.LOOP_PHASE = prior;
    }
    assert.equal(standing({ LOOP_PHASE: "C" }, (o: any) => at({ issue: { comments: [] } }, { phase: o.handed ?? undefined })).phase, "C");
  });
});

/**
 * The compaction brief was guarded by nothing: an audit replaced `report` with a function
 * returning "" and the whole suite stayed green, while the one requirement it exists for — telling
 * a session that has just lost its memory that a run is live — silently stopped working.
 */
describe("the compaction brief", () => {
  test("says nothing when no run is live", () => {
    assert.equal(report({ onTicket: false, phase: "A", why: "not on an agent branch" }), "");
  });

  const live = {
    onTicket: true,
    ticket: 621,
    branch: "agent/621-fix",
    cwd: "/repo/.worktrees/agent-621",
    base: "origin/main",
    head: "abcdef1",
    commits: 2,
    changed: ["a.ts"],
    dirty: false,
    verdict: { decision: "LAND", line: "VERDICT: LAND abcdef1" },
  };

  test("names the ticket, the worktree and the phase to resume at, and an in-progress slice only on a dirty tree", () => {
    const out = report({ ...live, verdict: null, phase: "D", why: "no review of abcdef1 on the issue" });
    for (const said of [/#621/, /agent-621/, /D — Review/]) assert.match(out, said);
    assert.doesNotMatch(out, /uncommitted/i);
    assert.match(report({ ...live, dirty: true, verdict: null, phase: "C", why: "x" }), /uncommitted changes/i);
  });

  test("a pushed head waiting on CI resumes at the settle phase", () => {
    const out = report({ ...live, phase: "G", fix: false, ci: { pushed: true, pr: 3, state: "pending" }, why: "x" });
    assert.match(out, /G — Settle\. Pushed and waiting for CI; declare \{"phase":"G"\} and exit, the supervisor lands it\./);
  });

  test("a red pushed head resumes at a numbered fix round naming the failed step", () => {
    const ci = { pushed: true, pr: 3, state: "red", step: "npm test" };
    const out = report({ ...live, phase: "C", fix: true, ciRounds: 2, ci, why: "x" });
    assert.match(out, /C \(fix round 2\) — CI failed at npm test; read the CI-RED comment, fix, hand off to D\./);
  });

  test("a handed phase with no resume text of its own still names it", () => {
    assert.match(report({ ...live, phase: "B", why: "x" }), /resume at {2}B\b/);
  });

  // A detached worktree used to read as "no run at all", so a conflicted rebase looked like an idle
  // session and the ticket would have been started over.
  test("a stuck run is reported as stuck, not as no run", () => {
    const out = report({ onTicket: true, ticket: 9, phase: "?", why: "detached HEAD" });
    assert.match(out, /#9/);
    assert.match(out, /stuck/i);
  });

  // Two live agent/* worktrees is `onTicket: false` (derive can't say which is the run), but it is
  // not the same as no run being live — the "says nothing" case above must stay narrower than this.
  test("an ambiguous scan is reported, not silenced as no run", () => {
    const out = report({
      onTicket: false,
      phase: "A",
      why: "2 live agent/* worktrees under .worktrees/ (agent/1-a, agent/2-b) — cannot tell which one this run is",
      ambiguous: true,
    });
    assert.notEqual(out, "");
    assert.match(out, /agent\/1-a/);
  });
});

/**
 * `locateRun` is what `loop-status.mjs` and the `SessionStart` hook print, and what decides
 * whether a run is live at all. Both of its failure modes are silent: an answer that names the
 * wrong tree, and an answer that names none.
 */
describe("locateRun", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
      { cwd, encoding: "utf8" },
    ).trim();

  const made: string[] = [];
  const newRepo = (tag: string) => {
    const dir = mkdtempSync(join(tmpdir(), `locate-run-${tag}-`));
    made.push(dir);
    git(dir, "init", "-q", "-b", "main");
    git(dir, "commit", "-q", "--allow-empty", "-m", "root");
    return dir;
  };

  /**
   * A ticket worktree under `.worktrees/`, and a second worktree that is neither on a ticket
   * branch nor under `.worktrees/` — a conflicted rebase, a probe tree, a worktree on main. That
   * second tree is the case: derived from it with `--show-toplevel`, the home to scan is its own
   * `.worktrees/`, which does not exist.
   */
  let repo = "";
  let probe = "";
  let ticketTree = "";

  before(() => {
    repo = newRepo("repo");
    ticketTree = join(repo, ".worktrees", "agent-42");
    probe = join(repo, "probe");
    git(repo, "worktree", "add", "-q", "-b", "agent/42-a-thing", ticketTree, "HEAD");
    git(repo, "worktree", "add", "-q", "-b", "probe", probe, "HEAD");
  });

  after(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });

  test("finds the live run from a worktree that is not on a ticket branch", () => {
    const at = locateRun(probe);
    assert.equal(at.ticket, 42, "the scan must reach the checkout's .worktrees, not the probe's");
    assert.equal(at.branch, "agent/42-a-thing");
    assert.equal(resolve(at.cwd), resolve(ticketTree));
  });

  /** `git worktree list` answers for the repository, so a stray tree would otherwise be adopted. */
  test("an agent branch outside .worktrees/ is not this session's run", () => {
    const stray = join(repo, "stray");
    git(repo, "worktree", "add", "-q", "-b", "agent/9999-elsewhere", stray, "HEAD");
    try {
      assert.equal(locateRun(probe).ticket, 42, "the stray is not under a .worktrees/, so it is not a run");
    } finally {
      git(repo, "worktree", "remove", "--force", stray);
      git(repo, "branch", "-qD", "agent/9999-elsewhere");
    }
  });

  test("standing on the ticket branch needs no scan at all", () => {
    const at = locateRun(ticketTree);
    assert.equal(at.ticket, 42);
    assert.equal(at.cwd, ticketTree);
  });

  test("a worktree given explicitly is answered about itself, and named", () => {
    const at = locateRun(undefined, probe);
    assert.equal(at.ticket, null);
    assert.equal(at.cwd, probe);
  });

  test("a checkout with no ticket worktree reports itself, not nothing", () => {
    const at = locateRun(newRepo("bare"));
    assert.equal(at.ticket, null);
    assert.ok(existsSync(at.cwd));
  });

  test("outside a repository, answers rather than throwing", () => {
    const nowhere = mkdtempSync(join(tmpdir(), "locate-run-nogit-"));
    made.push(nowhere);
    const at = locateRun(nowhere);
    assert.equal(at.ticket, null);
    assert.equal(at.cwd, nowhere);
  });

  test("a worktree list git cannot give is not read as no run", () => {
    const nowhere = mkdtempSync(join(tmpdir(), "locate-run-nolist-"));
    made.push(nowhere);
    assert.equal(locateRun(nowhere).phase, "?");
    const brief = report(derive({ cwd: nowhere }));
    assert.match(brief, /could not determine the run: .+; do not pick a ticket until resolved/);
  });

  /**
   * In a child process, and in a repository with nothing live in it: the only way to ask
   * `locateRun()` about a directory is to stand in it, and asked from this suite's own checkout
   * the answer comes from whichever ticket worktree happens to exist today.
   */
  test("asked about nothing in particular, still names a real directory", () => {
    const bare = newRepo("cwd");
    const module = pathToFileURL(join(import.meta.dirname, "..", "loop-derive.mjs")).href;
    const out = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { locateRun } from ${JSON.stringify(module)};
         process.stdout.write(JSON.stringify(locateRun()));`,
      ],
      { cwd: bare, encoding: "utf8" },
    );
    const at = JSON.parse(out);
    assert.equal(at.ticket, null, "the fixture has no live run, so this is the no-run answer");
    assert.equal(typeof at.cwd, "string", "an answer naming no tree is the defect");
    assert.equal(resolve(at.cwd), resolve(bare));
  });
});

describe("phaseOf judges readRun's facts alone", () => {
  const H = "abcdef1234567890abcdef1234567890abcdef12";
  const land = [{ body: `VERDICT: LAND ${H}` }];
  const ticket = (over: object = {}) => ({
    kind: "ticket", ticket: 7, branch: "agent/7-x", cwd: "w", base: "main", head: H, headSubject: "feat: x",
    commits: 1, changed: ["a.ts"], dirty: false, comments: land, ci: null, ...over,
  });
  const pr = (over: object = {}) => ({ pushed: true, pr: 9, sha: H, state: "settling", step: null, ...over });
  const rows: [string, object, string | null, Record<string, unknown>][] = [
    ["a scan that could not list worktrees", { kind: "unknown", ticket: null, branch: "main", why: "cannot list" }, null, { onTicket: false, phase: "?", ambiguous: true }],
    ["a detached ticket worktree", { kind: "unknown", ticket: 7, branch: null, cwd: "w", why: "detached" }, "C", { onTicket: true, ticket: 7, phase: "?" }],
    ["no run", { kind: "none", branch: "main", why: "not on an agent branch", ambiguous: false }, "C", { onTicket: false, phase: "A" }],
    ["claimed and untouched", ticket({ commits: 0, changed: [], comments: [] }), null, { phase: "B" }],
    ["no review", ticket({ comments: [] }), null, { phase: "D", reviewRounds: 0 }],
    ["an unreadable tracker", ticket({ comments: null }), null, { phase: "D", trackerReadable: false, reviewRounds: null, fixHolds: null, ciRounds: null }],
    ["LAND, not read for CI", ticket(), null, { phase: "E", fix: false }],
    ["LAND, pushed and settling", ticket({ ci: pr() }), null, { phase: "G", fix: false }],
    ["LAND, pushed and red", ticket({ ci: pr({ state: "red", step: "Lint" }) }), null, { phase: "C", fix: true }],
    ["LAND, CI unreadable", ticket({ ci: pr({ pushed: false, pr: null, state: "unreadable" }) }), null, { phase: "G" }],
    ["a handed phase wins", ticket({ ci: pr({ state: "red" }) }), "D", { phase: "D", fix: true }],
    ["only a phase letter is handed", ticket({ comments: [] }), "Z", { phase: "D" }],
  ];
  for (const [name, facts, handed, want] of rows) {
    test(name, () => {
      const got: Record<string, unknown> = phaseOf(facts as never, handed);
      for (const [key, value] of Object.entries(want)) assert.deepEqual(got[key], value, key);
    });
  }
});
