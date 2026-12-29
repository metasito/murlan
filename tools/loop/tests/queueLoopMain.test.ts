// tools/loop/tests/queueLoopMain.test.ts
//
// What `runOnce` and `main` do around a decision: the port calls, their order and the rows written.
// Which action a fact routes to is `decide`'s, and its cases are `decide.test.ts`'s.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { runSettle, settle } from "../settle.mjs";
import { runOnce as realRunOnce, main, realPorts } from "../queue-loop.mjs";
import { fakeTracker, publishForReview } from "../tracker.mjs";
import { LIMITS, RESTART } from "../limits.mjs";
import { park } from "../park.mjs";
import { loopMoved, refreshWorktree, removeLanded, tearDown as removeWorktree, workspacePort } from "../workspace.mjs";
import { fakePorts as io } from "./helpers/fakePorts.ts";
import { portReads, unknownReads } from "./helpers/portReads.ts";
import { afterSession } from "../decide.mjs";
import { readLine } from "../loop-stream.mjs";
import { ledgerLine, ticketTally } from "../loop-logs.mjs";
import { PLAIN } from "../loop-render.mjs";
import { parkAsked } from "../paths.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const { MAX_HANDOFFS, USD_BY_SIZE, WAIT } = LIMITS;

const runOnce = ({ ports, events }: any, ...rest: any[]) => realRunOnce(ports, events, ...rest);

/** What `derive({ ci: true })` reads with ticket 42's worktree standing; its issue's default facts name no labels, so it resumes. */
const standing42 = (over: object = {}) => ({
  onTicket: true,
  ticket: 42,
  branch: "agent/42-x",
  cwd: ".worktrees/agent-42",
  phase: "C",
  fix: false,
  head: "a",
  dirty: false,
  reviewRounds: null,
  ci: null,
  ...over,
});
/** A pushed head CI has not answered for: a G pass. */
const settling42 = () => ({ derive: () => standing42({ phase: "G", ci: { pushed: true, state: "settling", sha: "a" } }) });
/** A pushed head a CI-RED names: a fix round. */
const fixing42 = (head: string) => ({ derive: () => standing42({ fix: true, ci: { pushed: true, state: "red", sha: head } }) });

/** One session's exit; it declares nothing unless told to. */
const exit = (over: object = {}) => ({ status: 0, blocked: false, result: {}, ms: 1, log: "l", phase: "F", declared: null, ...over });
const exits = (over: object = {}) => async () => exit(over);
/** A session that hands `from` on to `to`. */
const handingOff = (from: string, to: string, why: string | null = null) =>
  exits({ result: { cost: 1 }, phase: from, declared: { ticket: 42, phase: from, handoff: to, stoodDown: false, why } });
const overloaded = readFileSync(path.join(import.meta.dirname, "fixtures", "api-529.jsonl"), "utf8").trim().split("\n").map(readLine).find((f: any) => f?.kind === "result") as object;
const failedByApi = exits({ status: 1, result: overloaded, phase: "E" });

const EMPTY = { skill: "handoff", number: 0, title: "queue empty" };
const routed = (number: number) => ({ skill: "implement", number, title: "t", size: "size:S", queue: null });
/** The first call's answer, then `after` for good. */
const once = (first: unknown, after: unknown = EMPTY) => {
  let n = 0;
  return () => (n++ === 0 ? first : after);
};
const redSettle = async () => ({ action: "hand-back", reason: "CI failed at Lint" });
const retryRow = (head: string) => ({ n: 42, outcome: "retry", cost: 1, park_reason: null, head });

/** `main` over the fakes until it ends: its code, all it said on the board, and the run file's closing lines. */
const night = async (over: Record<string, unknown> = {}, { ledger = [], screen = {}, book = {}, ...deps }: { ledger?: any[]; screen?: object; book?: object; tick?: number } = {}) => {
  const notices: string[] = [];
  const closed: string[] = [];
  const { ports, events } = io(over, ledger);
  const code = await main({
    ports,
    events,
    book: {
      totals: { tickets: 0, landed: 0, parked: 0, cost: 0, ms: 0 },
      tickets: [],
      record: () => {},
      close: (_id: string, line: string, recap: string) => closed.push(line, recap),
      ...book,
    },
    screen: {
      say: () => {},
      warn: (m: string) => notices.push(m),
      notice: (_kind: string, m: string) => notices.push(m),
      stop: () => {},
      close: () => {},
      wait: () => ({ woken: Promise.resolve(), say: null }),
      ...screen,
    },
    install: () => {},
    runId: "t",
    ...deps,
  } as never);
  return { code, notices, said: notices.join("\n"), report: closed.join("\n") };
};
/** `main` for one pass: the stop file is there from the second. */
const onePass = () => {
  let passes = 0;
  return () => passes++ > 0;
};

const scratch = (t: { after: (fn: () => void) => void }, tag: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), tag));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

describe("runOnce", () => {
  // Releasing the claim beside each teardown call let an exit path take one without the other, and
  // one did. A worktree left behind is a run derive() resumes on every iteration after.
  test("a landing settles before the pass returns, then releases the claim and removes the worktree", async () => {
    const order: unknown[] = [];
    const rows: string[] = [];
    const watched = (over: object = {}) =>
      io({
        record: (row: { outcome: string }) => rows.push(row.outcome),
        spawn: async () => (order.push("spawn"), exit()),
        settle: async () => (order.push("settle"), { action: "already-merged", reason: "merged" }),
        release: (n: number) => order.push(["release", n]),
        remove: (...args: unknown[]) => order.push(["remove", ...args]),
        ...over,
      });
    const torn = [["release", 42], ["remove", ".worktrees/agent-42", 42]];
    const landed = await runOnce(watched());
    assert.deepEqual([landed.outcome, landed.ticket], ["landed", 42]);
    assert.deepEqual(order.splice(0), ["spawn", "settle", ...torn]);

    const already = await runOnce(watched({ pushedPr: () => ({ number: 984, state: "MERGED", head: "agent/42-x" }) }));
    assert.equal(already.outcome, "landed");
    assert.deepEqual(order.splice(0), ["spawn", ...torn], "there is nothing left to settle");

    const closed = await runOnce(
      watched({
        spawn: exits({ declared: { ticket: 42, branch: "agent/42-x", pr: null, phase: "F", stoodDown: false, why: null } }),
        pushedPr: () => null,
        standing: () => ({ ...io().ports.workspace.standing(), commits: 0 }),
        issueState: () => ({ state: "CLOSED", stateReason: "COMPLETED" }),
        park: () => order.push("park"),
      }),
    );
    assert.equal(closed.outcome, "closed");
    assert.deepEqual(order, torn);
    assert.deepEqual(rows, ["pushed", "landed", "landed", "closed"], "every ending is a ledger row");
  });

  // #1001, exactly: an exit that tears the worktree down without calling park leaves `in-progress`
  // on the issue, and the picker skips those for good.
  test("whatever leaves the ticket the owner's parks it with its worktree, and rings; nothing else rings", async () => {
    const cases: [string, object, RegExp][] = [
      ["a settle only a person can move", { settle: async () => ({ action: "owner", reason: "update-branch did not settle" }) }, /did not settle/],
      ["a settle action nothing recognises", { settle: async () => ({ action: "something-new", reason: "?" }) }, /\?/],
      ["a session that pushed nothing", { pushedPr: () => null }, /pushed no pull request/],
    ];
    for (const [name, over, why] of cases) {
      const parked: [number, string | null][] = [];
      let rings = 0;
      const r = await runOnce(io({ ...over, park: (n: number, c: { cwd: string | null }) => parked.push([n, c.cwd]), bell: () => (rings += 1) }));
      assert.equal(r.outcome, "parked", name);
      assert.deepEqual([parked, rings], [[[42, ".worktrees/agent-42"]], 1], name);
      assert.match(String(r.why), why, name);
    }
    for (const over of [{}, { settle: redSettle }]) {
      await runOnce(io({ ...over, bell: () => assert.fail("a bell nobody has to answer") }));
    }
  });

  // The case that cost $36.38 and froze #891 for good. With no worktree left to read, derive()
  // finds nothing — which is not the same as the session having done nothing.
  test("a torn-down worktree with a pull request open is settled, not parked", async () => {
    const r = await runOnce(io({ standing: () => null, park: () => assert.fail("released the claim on a branch about to merge") }));
    assert.equal(r.outcome, "landed");
  });

  test("a red verdict hands the ticket back in its worktree, its rows naming the head CI judged", async () => {
    const rows: any[] = [];
    const r = await runOnce(
      io({
        pushedPr: () => ({ number: 984, state: "OPEN", head: "agent/42-x", sha: "before" }),
        settle: async () => ({ ...(await redSettle()), head: "judged" }),
        record: (x: unknown) => rows.push(x),
        remove: () => assert.fail("the next round works in that worktree"),
        park: () => assert.fail("a red is the next session's, not a person's"),
      }),
    );
    assert.deepEqual([r.outcome, r.ticket, r.cwd, (r as { sha?: string }).sha], ["retry", 42, ".worktrees/agent-42", "judged"]);
    assert.ok(r.run, "main records the park when the rounds run out, and needs the session's cost");
    assert.deepEqual(rows.map((x) => [x.outcome, x.head, x.run.result?.cost ?? 0, x.merged ?? false]), [["pushed", "before", 1, false], ["retry", "judged", 0, false]]);
  });

  test("a red whose CI-RED could not be posted is held: no park, the worktree kept, and no round spent until it is posted", async () => {
    const rows: any[] = [];
    const r = await runOnce(
      io({
        settle: async () => ({ action: "hold", reason: "CI-RED could not be posted", head: "abc" }),
        park: () => assert.fail("parked"),
        record: (x: unknown) => rows.push(x),
        remove: () => assert.fail("torn down"),
      }),
    );
    assert.deepEqual([r.outcome, r.ticket], ["hold", 42]);
    assert.match(String(r.why), /could not be posted/);
    // A row, so its settle time is billed; a hold, so the settle that posts it counts the round once.
    assert.deepEqual(rows.map((x) => [x.outcome, x.head]), [["pushed", null], ["hold", "abc"]]);
  });

  test("nothing is picked past a pre-flight that says no, each in its own words", async () => {
    const cases: [object, string, RegExp][] = [
      [{ stopFile: () => true }, "stop", /\.loop-stop/],
      [{ syncCheckout: () => false }, "stop", /not usable/],
      [{ loopMoved: () => "abc1234" }, "restart", /abc1234/],
      [{ housekeeping: () => ({ verdict: "hold", why: "node_modules has drifted", rows: [] }) }, "hold", /^node_modules has drifted$/],
      [{ housekeeping: () => ({ verdict: "stop", why: "1 not made by the loop", rows: [] }) }, "stop", /1 not made by the loop/],
    ];
    for (const [over, outcome, why] of cases) {
      const r = await runOnce(io({ ...over, pick: () => assert.fail("picked") }));
      assert.equal(r.outcome, outcome, String(why));
      assert.match(String(r.why), why);
    }
  });

  test("housekeeping is asked about the pinned ticket, and waited for before the pick", async () => {
    const order: unknown[] = [];
    const housekeeping = async (pinned: unknown) => (await Promise.resolve(), order.push(["pre", pinned]), { verdict: "ok", rows: [] });
    const pick = () => (order.push("pick"), routed(42));
    await runOnce(io({ housekeeping, pick }));
    await runOnce(io({ housekeeping, pick }), 42);
    assert.deepEqual(order, [["pre", null], "pick", ["pre", 42]]);
  });

  // Each read is a gh or git call: a pass makes no more of them than its answer needs.
  test("a pick reads the standing run once, then only the issue or picker its answer needs", async () => {
    const reads = async (over: Record<string, unknown>, pinned: number | null = null) => {
      const order: string[] = [];
      const fake = io(over);
      const { derive, facts, pick } = { ...fake.ports.workspace, ...fake.ports.tracker };
      await runOnce(
        io({
          ...over,
          derive: () => (order.push("derive"), derive()),
          facts: (n: number) => (order.push(`facts ${n}`), facts(n)),
          pick: () => (order.push("pick"), pick()),
          spawn: async () => (order.push("spawn"), exit()),
        }),
        pinned,
      );
      return order.slice(0, order.indexOf("spawn"));
    };
    const ours = { title: "t", size: "size:S", reviewRounds: null, labels: ["in-progress"] };
    assert.deepEqual(await reads({}), ["derive", "pick"]);
    assert.deepEqual(await reads({ derive: () => standing42(), facts: () => ours }), ["derive", "facts 42"]);
    assert.deepEqual(await reads({ derive: () => standing42(), facts: () => ({ ...ours, labels: ["ready-for-human"] }) }), ["derive", "facts 42", "pick"]);
    assert.deepEqual(await reads({ facts: () => ours }, 42), ["derive", "facts 42"]);
    assert.deepEqual(await reads({ facts: () => ({ ...ours, labels: ["deferred"] }) }, 42), ["derive", "facts 42", "pick"]);
  });

  test("a pinned ticket is spawned on the branch its claim would have cut", async () => {
    const spawned: unknown[] = [];
    await runOnce(
      io({
        facts: () => ({ title: "Fix the card fan!", size: "size:S", reviewRounds: null }),
        spawn: async (s: { number: number; branch: string }) => (spawned.push([s.number, s.branch]), exit()),
      }),
      42,
    );
    assert.deepEqual(spawned, [[42, "agent/42-fix-the-card-fan"]]);
  });

  // The standing worktree is what keeps a held ticket's uncommitted work: a park commits it before
  // the removal, the sweep never forces, and a landed tree's leftovers go to a patch first.
  test("a refused session's dirty worktree is left standing as it is, and its reset is handed on", async () => {
    const r = await runOnce(
      io({
        spawn: exits({ status: 1, blocked: true, blockedUntil: 1789000000000 }),
        pushedPr: () => null,
        standing: () => ({ ...io().ports.workspace.standing(), changed: ["a.ts"], dirty: true, phase: "C" }),
        remove: () => assert.fail("torn down"),
        park: () => assert.fail("a refusal is the account's, not the ticket's"),
      }),
    );
    assert.deepEqual([r.outcome, r.until], ["refused", 1789000000000]);
  });

  test("an expired login stops the run on a halted row, and does not park the ticket it met", async () => {
    const ledger: any[] = [];
    const r = await runOnce(
      io({ spawn: exits({ status: 1, accountError: "authentication_failed: login" }), pushedPr: () => null, park: () => assert.fail("parked") }, ledger),
    );
    assert.deepEqual([r.outcome, ledger.map((x) => x.outcome)], ["stop", ["halted"]]);
    assert.match(String(r.why), /log in/);
  });

  test("a G route announces itself, then settles without spawning", async () => {
    const rows: any[] = [];
    const order: unknown[] = [];
    const r = await runOnce(
      io({
        ...settling42(),
        facts: () => ({ title: "Rate limiter factory", size: "size:S", reviewRounds: null }),
        spawn: async () => assert.fail("spawned"),
        announce: (t: { number: number; title: string }, spentMs: number) => order.push(`announce #${t.number} ${t.title} ${spentMs}`),
        settle: async () => (order.push("settle"), { action: "already-merged", reason: "merged" }),
        pushedPr: (_b: unknown, _n: unknown, _d: unknown, since: number) => (since === 0 ? { number: 984, state: "OPEN", head: "agent/42-x" } : null),
        record: (x: unknown) => rows.push(x),
        remove: (cwd: string | null) => order.push(cwd),
      }),
    );
    assert.equal(r.outcome, "landed");
    assert.deepEqual(order, ["announce #42 Rate limiter factory 0", "settle", ".worktrees/agent-42"]);
    assert.deepEqual(rows.map((x) => [x.outcome, x.run.result, x.run.declared]), [["landed", null, null]]);
  });

  test("a D handoff is published only once its build has passed; without that it is recorded as C's", async () => {
    const pass = async (over: object) => {
      const ledger: any[] = [];
      const said: string[] = [];
      const calls: unknown[] = [];
      const r = await runOnce(
        io({ spawn: handingOff("C", "D"), publish: (...a: unknown[]) => calls.push(["publish", ...a]), log: (m: string) => said.push(m), ...over }, ledger),
      );
      return { at: [r.outcome, r.phase, ticketTally(42, ledger).lastHandoff], calls, said: said.join("\n") };
    };
    const checked: unknown[] = [];
    const refused = await pass({ buildPassed: (cwd: string) => (checked.push(cwd), false) });
    assert.deepEqual([refused.at, refused.calls, checked], [["handoff", "C", "C"], [], [".worktrees/agent-42"]]);
    assert.match(refused.said, /no local pass/);
    const passed = await pass({});
    assert.deepEqual([passed.at, passed.calls], [["handoff", "D", "D"], [["publish", 42, "agent/42-x", ".worktrees/agent-42"]]]);
  });

  test("a handoff's reason reaches the next session at the phase it named, and no other", async () => {
    const next = async (ledger: any[], phase: string) => {
      let seen: unknown;
      await runOnce(io({ derive: () => standing42(), spawn: async (s: { reason?: string | null }) => ((seen = s.reason), handingOff(phase, "F")()) }, ledger), 42, phase);
      return seen ?? null;
    };
    const cases: [() => Promise<object>, boolean, string, RegExp | null][] = [
      [handingOff("C", "D"), false, "C", /no local pass or no full DOD-CHECK on HEAD/],
      [handingOff("E", "C"), true, "C", /phase E's agent:check was red/],
      [handingOff("D", "D", "round 1 HOLD: model the Modal root"), true, "D", /^round 1 HOLD: model the Modal root$/],
      [handingOff("D", "D", "round 1 HOLD: model the Modal root"), true, "E", null],
      [handingOff("C", "D"), true, "D", null],
    ];
    for (const [spawn, passes, phase, reason] of cases) {
      const ledger: any[] = [];
      await runOnce(io({ spawn, buildPassed: () => passes }, ledger));
      const got = await next(ledger, phase);
      if (reason) assert.match(String(got), reason);
      else assert.equal(got, null);
    }
  });

  test("a red's next pass refreshes the worktree, then spawns C with the fix and the rounds already spent", async () => {
    const order: unknown[] = [];
    await runOnce(
      io(
        {
          ...fixing42("h2"),
          refreshWorktree: (cwd: string, branch: string) => order.push(["refresh", cwd, branch]),
          spawn: async (r: { phase: string; fix: boolean; retryCount: number }) => (order.push([r.phase, r.fix, r.retryCount]), exit()),
        },
        [retryRow("h1")],
      ),
      42,
    );
    assert.deepEqual(order, [["refresh", ".worktrees/agent-42", "agent/42-x"], ["C", true, 2]]);
  });

  test("an ff failure before a fix parks on git's own words, and spawns nothing", async () => {
    const parked: string[] = [];
    const stderr = "fatal: Not possible to fast-forward, aborting.\nhint: x";
    await runOnce(
      io({
        ...fixing42("h9"),
        refreshWorktree: () => {
          throw Object.assign(new Error("Command failed: git merge"), { stderr });
        },
        spawn: async () => assert.fail("spawned"),
        park: (_n: number, c: { why: string }) => parked.push(c.why),
      }),
    );
    assert.equal(parked.length, 1);
    assert.match(parked[0], /Not possible to fast-forward, aborting\.$/);
  });

  test("a row names the route's title and size, and the review rounds this ticket's own derive read, else the tracker's", async () => {
    const standing = io().ports.workspace.standing();
    const facts = (n: number) => ({ title: "t", size: "size:S", reviewRounds: n === 42 ? 1 : 7 });
    const cases: [object | null, number][] = [[{ ...standing, reviewRounds: 2 }, 2], [{ ...standing, ticket: 99, reviewRounds: 5 }, 1], [null, 1], [standing, 1]];
    for (const [read, rounds] of cases) {
      const rows: any[] = [];
      await runOnce(io({ standing: () => read, facts, record: (x: unknown) => rows.push(x) }));
      assert.deepEqual(rows.map((x) => [x.outcome, x.title, x.size, x.reviewRounds]), [["pushed", "t", "size:S", rounds], ["landed", "t", "size:S", rounds]]);
    }
  });

  describe("a closed ticket whose worktree still stands", () => {
    const pass = async (then: object, over: object, ...pinned: unknown[]) => {
      const calls: unknown[] = [];
      const standings: object[] = [standing42({ ticket: 7, branch: "agent/7-x", cwd: "w7" }), then];
      const r = await runOnce(
        io({
          derive: () => standings.shift(),
          facts: (n: number) => (n === 7 ? { title: "t", size: null, labels: ["in-progress"], reviewRounds: 1, state: "CLOSED" } : io().ports.tracker.facts()),
          pick: () => (calls.push("pick"), routed(42)),
          remove: (cwd: string | null, n: number) => calls.push(["remove", cwd, n]),
          picked: (n: unknown) => calls.push(["picked", n]),
          spawn: async (s: { number: number; phase: string }) => (calls.push(["spawn", s.number, s.phase]), handingOff("C", "C")()),
          ...over,
        }),
        ...pinned,
      );
      return { calls, outcome: r.outcome };
    };
    const off = { onTicket: false, phase: "A" };
    const torn = [["picked", 7], ["remove", "w7", 7]];

    test("is torn down and the queue picked again, with no spawn on it", async () => {
      const { calls } = await pass(off, {}, 7, "C");
      assert.deepEqual(calls.slice(0, 4), [...torn, "pick", ["picked", 42]]);
      assert.deepEqual((calls[4] as unknown[]).slice(0, 2), ["spawn", 42]);
    });

    test("leaves no ticket claimed when the re-pick finds none, not the closed one it tore down", async () => {
      const { calls, outcome } = await pass(off, { pick: () => EMPTY });
      assert.deepEqual([outcome, calls], ["stop", [...torn, ["picked", null]]]);
    });

    test("keeps another ticket's pin, and its phase, on the re-pick", async () => {
      const { calls } = await pass(standing42({ ticket: 99, branch: "agent/99-x" }), {}, 99, "D");
      assert.deepEqual(calls, [...torn, ["picked", 99], ["spawn", 99, "D"]]);
    });
  });

  test("a red round nobody recorded is written down before the fix round; a recorded one is not", async () => {
    const after = async (rows: any[], head: string) => {
      await runOnce(io({ ...fixing42(head), spawn: exits() }, rows), 42);
      return rows.map((x) => [x.outcome, x.head, x.cost]);
    };
    const landed = [["pushed", null, 0], ["landed", null, 0]];
    assert.deepEqual(await after([retryRow("h1")], "h2"), [["retry", "h1", 1], ["retry", "h2", 0], ...landed]);
    assert.deepEqual(await after([retryRow("h1")], "h1"), [["retry", "h1", 1], ...landed]);
  });

  test("an unrecorded red that reaches the cap parks before the refresh, on one parked row", async () => {
    const ledger: any[] = [retryRow("h1"), retryRow("h2")];
    const whys: string[] = [];
    await runOnce(
      io(
        {
          ...fixing42("h3"),
          refreshWorktree: () => assert.fail("refreshed"),
          spawn: async () => assert.fail("spawned"),
          park: (_n: number, c: { why: string }) => whys.push(c.why),
        },
        ledger,
      ),
      42,
    );
    assert.match(whys.join(), /^3 CI rounds/);
    assert.equal(ledger.filter((x) => x.outcome === "parked").length, 1);
  });

  test("a CI-RED already posted for the unrecorded head counts that round once, not twice", async () => {
    const pass = async (rows: any[], ciRounds: number, red: boolean) => {
      let spawned: number | null = null;
      const r = await runOnce(
        io(
          {
            ...fixing42("h2"),
            facts: () => ({ title: "t", size: "size:S", reviewRounds: null, ciRounds }),
            spawn: async (s: { retryCount: number }) => ((spawned = s.retryCount), exit()),
            ...(red && { settle: redSettle }),
          },
          [...rows],
        ),
        42,
      );
      return [r.outcome, spawned];
    };
    for (const [rows, ciRounds] of [[[retryRow("h1")], 2], [[], 2], [[retryRow("h1")], 1]] as const) {
      assert.deepEqual(await pass([...rows], ciRounds, false), ["landed", 2]);
      assert.deepEqual(await pass([...rows], ciRounds, true), ["parked", 2]);
    }
    assert.deepEqual(await pass([], 3, false), ["parked", null]);
  });

  // The session's own derive reads a red only from CI-RED. From the settle that could not post,
  // through every pass, to the fix round: the session spawns onto exactly one CI-RED for its head
  // and one round spent.
  test("a red whose CI-RED a settle could not post reaches its fix round with exactly one posted", async () => {
    const comments: string[] = [];
    const spawned: object[] = [];
    const held = standing42({ cwd: "w", phase: "G", ci: { pushed: true, pr: 5, state: "settling", sha: "h1" } });
    const posted = standing42({ cwd: "w", fix: true, ci: { pushed: true, pr: 5, state: "red", step: "Test", sha: "h1" } });
    let settles = 0;
    const fake = io({
      derive: () => (comments.length ? posted : held),
      facts: () => ({ title: "t", url: "", size: null, labels: ["in-progress"], reviewRounds: 1, ciRounds: 0 }),
      pushedPr: () => ({ number: 5, state: "OPEN", head: "agent/42-x", sha: "h1" }),
      settle: async () => {
        if (settles++ === 0) return { action: "hold", reason: "CI-RED for h1 could not be posted", head: "h1" };
        comments.push("CI-RED h1");
        return { action: "hand-back", reason: "CI failed at Test", head: "h1" };
      },
      spawn: async (s: { fix: boolean; retryCount: number }) => (spawned.push({ fix: s.fix, retryCount: s.retryCount, comments: [...comments] }), exit()),
    });
    let loop: any = undefined;
    for (let i = 0; i < 4 && spawned.length === 0; i++) loop = (await runOnce(fake, loop?.pinned ?? null, null, loop)).loop;
    assert.deepEqual(spawned, [{ fix: true, retryCount: 1, comments: ["CI-RED h1"] }]);
  });

  test("#1602: a conflict posts CONFLICT on the head and hands the ticket back once; the second, or one the tracker would not take, parks", async () => {
    const ledger: any[] = [];
    const posted: [number, string][] = [];
    const whys: string[] = [];
    const conflicted = (rows: any[], conflict: (n: number, head: string) => boolean) =>
      runOnce(
        io(
          {
            settle: async () => ({ action: "rebase", reason: "the branch conflicts with main", head: "abc1234" }),
            conflict,
            park: (_n: number, c: { why: string }) => whys.push(c.why),
          },
          rows,
        ),
      );
    const post = (n: number, head: string) => Boolean(posted.push([n, head]));
    const first = await conflicted(ledger, post);
    assert.deepEqual([first.outcome, (first.loop as { pinned: number | null }).pinned], ["rebase", 42]);
    assert.deepEqual(ledger.map((x) => x.outcome), ["pushed", "rebase"]);
    assert.equal((await conflicted(ledger, post)).outcome, "parked");
    assert.deepEqual(posted, [[42, "abc1234"]], "no second CONFLICT, no second round");
    assert.equal((await conflicted([], () => false)).outcome, "parked");
    assert.deepEqual(whys, [
      "the branch conflicts with main again after its one rebase round",
      "the branch conflicts with main, and its CONFLICT comment could not be posted",
    ]);
  });

  test("a red on an armed pull request is disarmed before its CI-RED is posted", async () => {
    const calls: string[][] = [];
    const red = {
      pr: { state: "OPEN", mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", headRefOid: "a", armed: true },
      ci: { pass: false, runId: 35661862241, head: "a", attempt: 1, failedStep: "Typecheck and tests", testIds: ["x.test.ts › y"], output: "✖ y", reason: "CI failed at Typecheck and tests" },
      progress: { done: 1, total: 1, running: null, failed: "Typecheck and tests" },
    };
    const run = (_file: string, args: string[]) => (calls.push(args), args[0] === "api" && !args.includes("-X") && /\/comments/.test(String(args.at(-1))) ? "[[]]" : "");
    const r = await runOnce(
      io({
        ...settling42(),
        spawn: async () => assert.fail("spawned"),
        settle: (p: any) => runSettle(p, () => {}, 0, 60_000, { run, stateOf: () => red, write: () => {}, mkdir: () => {}, mainFailures: () => null }),
      }),
    );
    assert.equal(r.outcome, "retry");
    const disarm = calls.findIndex((a) => a.includes("--disable-auto"));
    const posted = calls.findIndex((a) => a.includes("POST") && a.some((x) => /\/issues\/\d+\/comments$/.test(x)));
    assert.ok(disarm !== -1 && disarm < posted, JSON.stringify(calls));
  });

  test("a dirtied shared checkout is named, not fatal", async () => {
    const said: string[] = [];
    const r = await runOnce(io({ sharedCheckoutDirty: () => " M scripts/x.mjs", log: (m: string) => said.push(m) }));
    assert.equal(r.outcome, "landed", "naming it must not strand a pushed pull request");
    assert.match(said.join("\n"), /scripts\/x\.mjs/);
  });

  // The land is the longest stretch of a ticket and the session that built it has already exited.
  test("the session is in the ledger once, before CI is waited on, and the land's row has its own clock", async () => {
    const spend = (ledger: any[]) => ledger.reduce((a, x) => a + x.cost, 0);
    const killed: any[] = [];
    await assert.rejects(runOnce(io({ settle: () => Promise.reject(new Error("killed")) }, killed)), /killed/);
    assert.equal(ticketTally(42, killed).spend, 1);
    assert.equal((await runOnce(io(settling42(), killed))).outcome, "landed");
    assert.equal(spend(killed), 1, "the restarted G pass adds nothing");

    for (const action of ["already-merged", "hand-back", "owner"]) {
      const ledger: any[] = [];
      await runOnce(io({ settle: async () => ({ action, reason: "r" }) }, ledger));
      const t = ticketTally(42, ledger);
      assert.deepEqual([spend(ledger), t.handoffsThisRound, t.lastHandoff, t.retries], [1, 0, null, action === "hand-back" ? 1 : 0], action);
    }

    const rows: any[] = [];
    const settle = async () => (await new Promise((r) => setTimeout(r, 30)), { action: "already-merged", reason: "merged" });
    await runOnce(io({ settle, record: (x: unknown) => rows.push(x) }));
    assert.equal(rows[0].run.ms, 1000);
    assert.ok(rows[1].run.ms >= 25, `the land's row has no clock of its own: ${rows[1].run.ms}ms`);
  });
});

describe("what the pass asks git and the tracker for", () => {
  test("loopMoved answers a diff, not an error", () => {
    const fail = (status: number) => (...a: string[]) => {
      if (a[0] === "diff") throw Object.assign(new Error("x"), { status });
      return "abc1234\n";
    };
    assert.equal(loopMoved("s", fail(1)), "abc1234");
    assert.equal(loopMoved("s", fail(128)), null);
    assert.equal(loopMoved(null, fail(1)), null);
  });

  test("refreshWorktree fetches the branch and fast-forwards onto it, each bounded", () => {
    const calls: unknown[] = [];
    refreshWorktree("w", "agent/42-x", (file: string, args: string[], o?: { timeout?: number }) => {
      assert.ok(Number(o?.timeout) > 0, `unbounded: ${args.join(" ")}`);
      return String(calls.push([file, ...args]));
    });
    assert.deepEqual(calls, [
      ["git", "-C", "w", "fetch", "--quiet", "origin", "agent/42-x"],
      ["git", "-C", "w", "merge", "--ff-only", "origin/agent/42-x"],
    ]);
  });

  test("publishForReview pushes, then opens it ready only when no pull request is open", () => {
    for (const open of [[], [{ number: 7, state: "OPEN", headRefName: "agent/42-x", headRefOid: "h", mergedAt: null }]]) {
      const calls: string[][] = [];
      const timeouts: unknown[] = [];
      const fake = fakeTracker({}, { prs: open });
      const created: { head: string; title: string; body?: string }[] = [];
      const tracker = {
        ...fake,
        openPrFor: (branch: string, o?: { timeout?: number }) => (timeouts.push(o?.timeout), fake.openPrFor(branch)),
        createPr: (pr: { head: string; title: string; body?: string }, o?: { timeout?: number }) => (timeouts.push(o?.timeout), created.push(pr), fake.createPr(pr)),
      };
      const url = publishForReview(42, "agent/42-x", "w", "the title", (file: string, args: string[], o?: { timeout?: number }) => {
        calls.push([file, ...args]);
        timeouts.push(o?.timeout);
        return "";
      }, tracker);
      assert.ok(timeouts.every((t) => typeof t === "number" && t > 0));
      assert.deepEqual(calls, [["git", "-C", "w", "push", "--no-verify", "--quiet", "-u", "origin", "agent/42-x"]]);
      if (open.length) {
        assert.deepEqual([created, url], [[], "https://github.com/metasito/murlan/pull/7"]);
        continue;
      }
      assert.match(String(created[0].body), /^Closes #42\n/);
      assert.deepEqual([created[0].head, created[0].title], ["agent/42-x", "the title"]);
    }
  });

  test("a parked ticket's worktree is removed in-process, by the shared checkout's git", () => {
    const removed: string[] = [];
    park(42, { phase: "E", why: "x", log: "l", cwd: "w", branch: "b", dirty: false, run: () => "", write: () => {}, remove: (cwd: string) => void removed.push(cwd) });
    assert.deepEqual(removed, ["w"]);
    const asked: string[][] = [];
    const git = (args: string[]) => {
      asked.push(args);
      return "worktree /main\nHEAD a\nbranch refs/heads/main\n\n";
    };
    assert.throws(() => removeWorktree("w", { git }), /w is not a linked worktree of this repository/);
    assert.deepEqual(asked, [["worktree", "list", "--porcelain"]]);
  });
});

describe("removing a landed ticket's worktree", () => {
  const landedRun = (dirty: string, { failWrite = false, unmerged = false } = {}) => {
    const calls: [string, string[], { cwd?: string; encoding?: string } | undefined][] = [];
    const written: string[] = [];
    const said: string[] = [];
    removeLanded(".worktrees/agent-42", 42, {
      remove: (cwd: string, opts?: { force?: boolean }) => void calls.push(["removeWorktree", opts?.force ? [cwd, "--force"] : [cwd], undefined]),
      run: (file: string, args: string[], opts?: { cwd?: string; encoding?: string }) => {
        calls.push([file, args, opts]);
        if (args.includes("--porcelain")) return dirty;
        if (args.includes("--show-current")) return "agent/42-x\n";
        if (unmerged && args[1] === "-d") throw new Error("error: the branch 'agent/42-x' is not fully merged");
        return args.includes("--binary") ? Buffer.from("PATCH") : "";
      },
      write: (file: string, body: Buffer) => {
        if (failWrite) throw new Error("EACCES");
        written.push(`${file}=${body}`);
      },
      say: (m: string) => said.push(m),
    } as never);
    /** What it took away, in order: the worktree, then the branch. */
    const gone = calls.filter(([file, args]) => file === "removeWorktree" || (args[0] === "branch" && args[1] === "-d"));
    return { calls, written, said: said.join("\n"), gone };
  };

  test("a clean one goes without --force, then its branch, from the shared checkout", () => {
    const { gone, written } = landedRun("");
    assert.deepEqual(gone.map(([, a]) => a), [[".worktrees/agent-42"], ["branch", "-d", "agent/42-x"]]);
    assert.equal(path.resolve(gone[1][2]?.cwd ?? ""), ROOT);
    assert.deepEqual(written, []);
  });

  test("a branch -d refuses is said, and the land still returns", () => {
    const { said } = landedRun("", { unmerged: true });
    assert.match(said, /agent\/42-x was kept — error: the branch 'agent\/42-x' is not fully merged/);
  });

  test("one with leftovers is saved as a binary patch, then force-removed", () => {
    const { calls, written, said, gone } = landedRun("?? stray.png\n");
    assert.ok(calls.some(([, a]) => a.join(" ") === "-C .worktrees/agent-42 add -A"));
    const diff = calls.find(([, a]) => a.includes("--binary"));
    assert.deepEqual(diff?.[1], ["-C", ".worktrees/agent-42", "diff", "--cached", "--binary", "HEAD"]);
    assert.equal(diff?.[2]?.encoding, "buffer");
    assert.equal(written.length, 1);
    assert.match(written[0], /leftover-42\.patch=PATCH$/);
    assert.match(said, /leftover-42\.patch/);
    assert.deepEqual(gone[0][1], [".worktrees/agent-42", "--force"]);
  });

  test("a leftover patch that cannot be written keeps the worktree and its branch", () => {
    const { gone, said } = landedRun("?? stray.png\n", { failWrite: true });
    assert.deepEqual(gone, []);
    assert.match(said, /EACCES/);
  });
});

describe("afterSession", () => {
  const derived = { ticket: 42, branch: "agent/42-x", cwd: ".worktrees/agent-42", dirty: true, changed: ["a.ts"], phase: "E", commits: 0 };
  const of = (declared: unknown, phase: string | null, derive: unknown) => afterSession({ declared, phase } as never, derive as never)!;

  // Phase F's teardown removes the worktree, so derive() has nothing left to read. Everything the
  // supervisor needs the session already knew at the moment it finished.
  test("either source alone answers, and neither is nothing", () => {
    assert.equal(of(null, null, null), null);
    const said = of({ ticket: 42, branch: "agent/42-x", pr: 9, phase: "F" }, "F", null);
    assert.deepEqual([said.ticket, said.branch, said.cwd, said.commits], [42, "agent/42-x", null, null], "no worktree read is not a count of zero commits");
    const read = of(null, null, derived);
    assert.deepEqual([read.ticket, read.cwd, read.dirty, read.commits], [42, ".worktrees/agent-42", true, 0]);
  });

  // derive computes a phase from commit count and verdict, so it never answers A, B or F: a park
  // comment saying "phase E" of a session that died in B contradicts the reason printed next to it.
  test("the phase is the session's own, and what changed is git's", () => {
    assert.equal(of({ ticket: 42, phase: "B" }, "F", derived).phase, "B");
    assert.equal(of(null, "B", derived).phase, "B");
    assert.equal(of(null, null, derived).phase, "E");
    assert.deepEqual(of({ ticket: 42, branch: "agent/42-x" }, "F", derived).changed, ["a.ts"]);
  });
});

describe("main", () => {
  test("three tickets in a row that do not land stop the night", async () => {
    let calls = 0;
    const { code } = await night({ pick: () => routed(++calls), spawn: exits({ status: 1, phase: "C" }), pushedPr: () => null, standing: () => null });
    assert.deepEqual([code, calls], [1, 3], "three, not two and not four");
  });

  test("a landing clears the breaker, so a bad ticket between good ones is not fatal", async () => {
    let n = 0;
    const lands = () => n % 2 === 0;
    const { code } = await night({
      pick: () => (++n > 7 ? EMPTY : routed(n)),
      spawn: async () => exit({ status: lands() ? 0 : 1, phase: "C" }),
      pushedPr: () => (lands() ? { number: 9, state: "MERGED", head: "agent/1-x" } : null),
      standing: () => null,
    });
    assert.deepEqual([code, n], [0, 8], "alternating park and land never reaches three in a row");
  });

  test("boot names the session the last supervisor died with, its start in the log's own zone", async () => {
    const killed = { n: 1094, phase: "D", started: "2026-09-21T08:05:45Z", ms: 12 * 60_000, trailing: true };
    const { said } = await night({ stopFile: () => true, killed: () => killed });
    assert.match(said, /#1094's phase D session from 08:05Z was killed after 12 min/);
  });

  test("a stop and a restart each end the run with their own code, and the run file says which", async () => {
    const pick = () => assert.fail("picked");
    const stopped = await night({ stopFile: () => true, pick });
    assert.equal(stopped.code, 0);
    assert.match(stopped.report, /stopped: \.loop-stop/);
    const moved = await night({ loopMoved: () => "abc1234", pick });
    assert.equal(moved.code, RESTART);
    assert.match(moved.report, /restarting: tools\/loop moved/);
  });

  // The phase reaching the picker is what a handoff is for: without it the next process asks
  // derive(), which can only ever answer C, D, E or ?, and restarts at a phase it already ran.
  test("a handoff starts the next process at the phase the session named", async () => {
    const at: (string | null)[] = [];
    await night({
      pick: () => routed(42),
      derive: () => (at.length ? standing42() : { onTicket: false, phase: "A" }),
      spawn: async (route: { resuming: boolean; phase: string }) => {
        at.push(route.resuming ? route.phase : null);
        return at.length === 1 ? handingOff("C", "D")() : exit({ phase: "C" });
      },
      pushedPr: () => null,
      standing: () => null,
    });
    assert.deepEqual(at.slice(0, 2), [null, "D"]);
  });

  describe("the supervisor's own lines reach io.journal, not only the screen", () => {
    const journaled = async (journal: (line: string) => void) => {
      let settled = false;
      const said: string[] = [];
      const { code, notices } = await night(
        {
          stopFile: () => settled,
          killed: () => ({ n: 7, phase: "D", started: "2026-09-21T08:05:45Z", ms: 0, trailing: true }),
          settle: (pending: any, board: any) => {
            settled = true;
            return settle(pending, board, {
              watch: async (_p: unknown, log: (m: string) => void) => (log("auto-merge armed at abc1234"), { action: "already-merged" }),
            });
          },
          journal,
        },
        { screen: { start: () => {}, set: () => {}, said: (m: string) => said.push(m) } },
      );
      return { code, said, notices };
    };

    test("each with its timestamp and, once a ticket is picked, its number", async () => {
      const kept: string[] = [];
      const { notices } = await journaled((line) => kept.push(line));
      assert.ok(notices.length > 0 && notices.every((m) => kept.some((line) => line.endsWith(`killed: ${m}\n`))), `${notices}\n${kept.join("")}`);
      const line = kept.join("").split("\n").find((l) => l.endsWith(" #42 auto-merge armed at abc1234"));
      assert.ok(line && !Number.isNaN(Date.parse(line.split(" ")[0])), kept.join(""));
    });

    test("a journal that throws costs the line, never the loop", async () => {
      const { code, said } = await journaled(() => {
        throw new Error("EBUSY: resource busy or locked");
      });
      assert.equal(code, 0);
      assert.ok(said.includes("auto-merge armed at abc1234"));
    });
  });

  test("a row main writes names its ticket as the tracker does: a repark, and the park after a throw", async () => {
    const rows: any[] = [];
    let picks = 0;
    await night({
      facts: (n: number) => ({ title: `issue ${n}`, size: "size:M", reviewRounds: null }),
      record: (x: unknown) => rows.push(x),
      rows: () => (picks ? [] : [{ n: 41, outcome: "parked", park_failed: ["label"] }]),
      pick: () => (picks++ === 0 ? routed(43) : EMPTY),
      standing: () => {
        throw new Error("git worktree list failed");
      },
    });
    assert.deepEqual(rows.map((x) => [x.number, x.outcome, x.title, x.size]), [
      [41, "reparked", "issue 41", "size:M"],
      [43, "parked", "issue 43", "size:M"],
    ]);
  });

  test("each park the ledger's tally asks for writes exactly one parked row, saying which", async () => {
    const throws = () => {
      throw new Error("index.lock");
    };
    const red = (sha: string) => ({ pushedPr: () => ({ number: 984, state: "OPEN", head: "agent/42-x", sha }), settle: redSettle });
    const costing = (cost: number) => async () => ({ ...(await handingOff("C", "D")()), result: { cost } });
    const handoffRow = { n: 42, outcome: "handoff", cost: 0, handoff: { phase: "D" }, head: null };
    const cases: [Record<string, unknown>, object[], RegExp][] = [
      [{ spawn: costing(USD_BY_SIZE["size:S"]) }, [], /over this ticket's ceiling/],
      [{ spawn: costing(0) }, Array(MAX_HANDOFFS - 1).fill(handoffRow), /phase handoffs on one ticket/],
      [red("aaa111"), [retryRow("aaa111")], /pushed no commit/],
      [red("h3"), [retryRow("h1"), retryRow("h2")], /3 CI rounds/],
      [{ sharedCheckoutDirty: throws }, [], /index\.lock/],
    ];
    for (const [over, seed, why] of cases) {
      const ledger: any[] = [...seed];
      await night({ pick: once(routed(42)), ...over }, { ledger });
      const parked = ledger.filter((r) => r.outcome === "parked");
      assert.equal(parked.length, 1, String(why));
      assert.match(parked[0].park_reason, why);
    }
  });
});

/**
 * Every decision `runOnce` reaches goes through `park`, so no ticket loses its claim — but a throw
 * reaches no decision at all. `io.sharedCheckoutDirty` is a bare `git status` on the *shared*
 * index, which a peer's worktree can hold, and it runs after the session has already added
 * `in-progress`. Left on, that label makes the ticket permanently unpickable (#1001's mechanism).
 */
describe("a throw mid-iteration", () => {
  const throws = (message: string) => () => {
    throw new Error(message);
  };
  const thrown = async (over: object) => {
    const parked: [number, string | null][] = [];
    let picked = 0;
    const r = await night({ pick: () => routed(4200 + ++picked), park: (n: number, c: { cwd: string | null }) => parked.push([n, c.cwd]), ...over });
    return { ...r, parked };
  };

  test("releases the claim on the ticket it was holding, even when the worktree cannot be read either", async () => {
    for (const over of [
      { sharedCheckoutDirty: throws("fatal: Unable to create '.git/index.lock': File exists.") },
      { spawn: async () => throws("the session could not start")(), standing: throws("git worktree list failed") },
    ]) {
      const { code, parked } = await thrown(over);
      assert.equal(code, 1, "the breaker still ends the night");
      assert.deepEqual(parked.map(([n]) => n), [4201, 4202, 4203], "a claimed ticket was left claimed");
    }
  });

  test("parks a resumed run with its worktree, and nothing before anything is claimed", async () => {
    const resumed = await thrown({ derive: once(standing42(), { onTicket: false }), pick: () => EMPTY, sharedCheckoutDirty: throws("index.lock") });
    assert.deepEqual(resumed.parked, [[42, ".worktrees/agent-42"]]);
    assert.deepEqual((await thrown({ housekeeping: throws("housekeeping blew up") })).parked, []);
  });

  test("a park that itself throws is reported, not raised", async () => {
    const { code, said } = await thrown({ spawn: async () => throws("the session could not start")(), park: throws("gh is unreachable") });
    assert.equal(code, 1);
    assert.match(said, /#4201 is still claimed/, "a ticket nobody can release must be named");
  });
});

describe("the run recap", () => {
  test("counts a wait still running as waiting, not working", async (t) => {
    t.mock.timers.enable({ apis: ["Date"] });
    let recap = (_t: unknown): string[] => [];
    let shown = "";
    const screen = {
      board: (f: { recap?: typeof recap }) => void (f.recap && (recap = f.recap)),
      wait: () => {
        t.mock.timers.tick(3_600_000);
        shown = recap(PLAIN()).join("\n");
        return { woken: Promise.resolve(), say: null };
      },
    };
    await night({ stopFile: onePass(), housekeeping: () => ({ verdict: "hold", why: "drift", rows: [] }) }, { screen });
    assert.match(shown, /working 0:00 · CI 0:00 · waiting 1:00:00/);
  });

  // Only `Date` is mocked: main's own tick stays real, as it does across a standby.
  test("books a standby as asleep, not working", async (t) => {
    t.mock.timers.enable({ apis: ["Date"] });
    const TICK = 10;
    const spawn = async () => {
      t.mock.timers.setTime(Date.now() + 2 * 3_600_000 + TICK);
      await new Promise((r) => setTimeout(r, 5 * TICK));
      return exit();
    };
    const { report } = await night({ stopFile: onePass(), spawn }, { tick: TICK });
    assert.match(report, /working 0:00 · CI 0:00 · waiting 0:00\n.*asleep 2:00:00/);
  });

  test("carries the picker's empty Launch, a size short of turn headroom, and a red parity read once per pass", async () => {
    let reads = 0;
    const pick = (launch: number) => () => ({ ...routed(42), queue: { implement: 1, triage: 0, wayfinder: 0, launch } });
    const parity = () => (reads++, { number: 1544, since: "2026-10-12T11:40:08Z" });
    const rows = [{ n: 1, size: "size:S", turns: 300, outcome: "handoff" }];
    const { report } = await night({ stopFile: onePass(), pick: pick(0), parity }, { book: { rows } });
    assert.match(report, /no open Launch tickets/);
    assert.match(report, /turn cap under 2× the busiest process: size:S busiest 300/);
    assert.match(report, /parity nightly red since 2026-10-12 \(#1544\)/);
    assert.equal(reads, 2, "one a pass, the pass that stops included");
    assert.doesNotMatch((await night({ stopFile: onePass(), pick: pick(2) })).report, /Launch|parity|turn cap/);
  });
});

describe("a ticket held on a CI-RED the tracker will not take", () => {
  // The literal, not the module's constant: ten passes outlast a short GitHub outage, and a test
  // reading the value it pins moves with it.
  const TICKET_HOLDS = 10;
  const heldNight = async (stopAfter: number, { preflights = 0, screen = {} } = {}) => {
    const parked: { n: number; why: string }[] = [];
    let passes = 0;
    let checks = 0;
    const r = await night(
      {
        // Counted at the sync, not the stop read: the hold reads `.loop-stop` too.
        stopFile: () => passes >= stopAfter,
        syncCheckout: () => (passes++, true),
        housekeeping: () => (checks++ < preflights ? { verdict: "hold", why: "drift", rows: [] } : { verdict: "ok", rows: [] }),
        ...settling42(),
        settle: async () => ({ action: "hold", reason: "CI-RED for h1 could not be posted", head: "h1" }),
        park: (n: number, c: { why: string }) => parked.push({ n, why: c.why }),
      },
      { screen },
    );
    return { ...r, parked };
  };

  test("is said as that ticket's hold and why, not a pre-flight's words", async () => {
    const waits: unknown[] = [];
    const { said } = await heldNight(1, { screen: { wait: (...a: unknown[]) => (waits.push(...a), { woken: Promise.resolve(), say: null }) } });
    const all = [said, ...waits.map(String)].join("\n");
    assert.match(all, /#42/);
    assert.match(all, /could not be posted/);
    assert.doesNotMatch(all, /pre-flight/);
  });

  test("is parked for the owner at its own bound of holds, not before, and the loop carries on", async () => {
    assert.deepEqual((await heldNight(TICKET_HOLDS)).parked, []);
    const past = await heldNight(TICKET_HOLDS + 2);
    assert.notEqual(past.code, 1, past.said);
    assert.deepEqual(past.parked.map((p) => p.n), [42]);
    assert.match(past.parked[0].why, /could not be posted/);
    assert.deepEqual((await heldNight(TICKET_HOLDS + 1, { preflights: 3 })).parked, [], "pre-flight holds spend nothing of it");
  });
});

describe("a park asked from the board", () => {
  /** The board's request as the real port reads and clears it, in a run directory where it names `n`. */
  const asked = (t: Parameters<typeof scratch>[0], n: number) => {
    const dir = scratch(t, "park-");
    const file = path.join(dir, ".loop-park");
    writeFileSync(file, `${n}\n`);
    const { parkAsked: read, clearParkAsk } = workspacePort({ root: dir, git: () => "", events: {} as never });
    return { ports: { parkAsked: read, clearParkAsk }, pending: () => existsSync(file) };
  };

  test("parks the ticket once its session exits, its edits kept, and forgets the request", async (t) => {
    const { ports, pending } = asked(t, 42);
    const parked: object[] = [];
    const resumed: boolean[] = [];
    await night({
      ...ports,
      pick: () => (resumed.length >= 2 ? EMPTY : routed(42)),
      spawn: async (route: { resuming: boolean }) => (resumed.push(route.resuming), resumed.length === 1 ? handingOff("C", "D")() : exit()),
      park: (_n: number, { why, cwd, dirty }: { why: string; cwd: string | null; dirty: boolean }) => parked.push({ why, cwd, dirty }),
      pushedPr: () => null,
      standing: () => ({ ...io().ports.workspace.standing(), dirty: true, phase: "D" }),
    });
    assert.deepEqual(parked[0], { why: "parked by owner", cwd: ".worktrees/agent-42", dirty: true });
    assert.deepEqual(resumed, [false, false], "a parked ticket is not pinned for the next pass");
    assert.equal(pending(), false);
  });

  test("a red CI round parks in the phase git reports, with its worktree", async (t) => {
    const parked: object[] = [];
    await night({
      ...asked(t, 42).ports,
      settle: redSettle,
      park: (_n: number, { why, phase, cwd }: { why: string; phase: string; cwd: string | null }) => parked.push({ why, phase, cwd }),
    });
    assert.deepEqual(parked[0], { why: "parked by owner", phase: "E", cwd: ".worktrees/agent-42" });
  });

  test("a ticket that lands before the park can act says the request was dropped", async (t) => {
    const { ports, pending } = asked(t, 42);
    const { said } = await night({ ...ports, pick: once(routed(42)) });
    assert.match(said, /^#42 landed before the park could act/m);
    assert.equal(pending(), false);
  });

  test("a request naming another ticket parks nothing", () => {
    assert.equal(parkAsked(41, () => "41\n"), true);
    assert.equal(parkAsked(42, () => "41\n"), false);
    assert.equal(parkAsked(null, () => "41\n"), false);
    // The reader says which checkout's file; without one there is no answer, not a "no".
    assert.throws(() => (parkAsked as (n: number) => boolean)(41), /reader/);
  });
});

describe("a session the API failed", () => {
  test("in phase E, with a pull request open, E is spawned again from its worktree, and no handoff is counted", async () => {
    let picked = 0;
    const phases: string[] = [];
    const ledger: any[] = [];
    await night(
      {
        stopFile: () => phases.length >= 2,
        pick: () => (picked++, { ...routed(42), phase: "E" }),
        derive: () => (phases.length ? standing42({ phase: "E" }) : { onTicket: false, phase: "A" }),
        spawn: async (route: { phase: string }) => (phases.push(route.phase), failedByApi()),
        settle: async () => assert.fail("settled a head its session never finished with"),
      },
      { ledger },
    );
    assert.deepEqual([phases, picked], [["E", "E"], 1]);
    assert.deepEqual(ledger.map((r) => r.outcome), ["overloaded", "overloaded"]);
    assert.equal(ticketTally(42, ledger).handoffsThisRound, 0);
  });

  test(`${WAIT.TRIES} in a row end the run and say why; a served session in between resets the count`, async () => {
    let spawns = 0;
    const pick = () => routed(42);
    const failed = await night({ spawn: async () => (spawns++, failedByApi()), pick, pushedPr: () => null });
    assert.deepEqual([failed.code, spawns], [1, WAIT.TRIES]);
    assert.match(failed.notices[0], new RegExp(`^#42 paused: the API answered 529 — trying again at .+ \\(1 of ${WAIT.TRIES}\\)$`));
    assert.equal(failed.notices.at(-1), `the API answered 529, ${WAIT.TRIES} sessions in a row`);
    assert.doesNotMatch(failed.said, /usage/);

    spawns = 0;
    const served = WAIT.TRIES - 1;
    const reset = await night({
      stopFile: () => spawns >= 2 * served + 1,
      pick,
      pushedPr: () => null,
      spawn: async () => (spawns++ === served ? handingOff("C", "C")() : failedByApi()),
    });
    assert.equal(reset.code, 0);
  });
});

// #1465's park ran 30 s after a wake with no network: the ledger said parked, the issue kept its
// claim, and nothing ever tried again (F6).
test("a park that never reached the tracker is applied again at the next pass, once, and a restart does not repeat it", async () => {
  const ledger: any[] = [];
  const reparked: [number, string[]][] = [];
  const over = {
    pick: once(routed(42)),
    spawn: exits({ status: 1, result: null, phase: "C" }),
    pushedPr: () => null,
    park: () => ({ ok: false, failed: ["label"] }),
    repark: (n: number, steps: string[]) => (reparked.push([n, steps]), { failed: [], why: null }),
  };
  await night(over, { ledger });
  assert.deepEqual(ledger.map((r) => [r.outcome, r.park_failed]), [["parked", ["label"]], ["reparked", null]]);
  await night(over, { ledger });
  assert.deepEqual(reparked, [[42, ["label"]]], "a park the tracker received is not applied again");
});

const quiet = () => {};
const realOnes = (options?: object) =>
  realPorts({ totals: {}, start: quiet } as never, {} as never, { log: quiet, step: quiet, header: quiet } as never, options as never) as Record<string, Record<string, any>>;

describe("the port contract", () => {
  // A fake short of a member drives `runOnce` through a path the real port cannot take, and a
  // fake with one the real port lacks tests a member nothing calls.
  test("each fake carries exactly the members its real port does", () => {
    const real = realOnes();
    const { ports: fake } = io();
    for (const name of ["tracker", "workspace", "session", "ledger"] as const) {
      assert.deepEqual(Object.keys(fake[name]).sort(), Object.keys(real[name]).sort(), name);
    }
  });

  // From the source, so a move that drops a member the pass reads goes red here, not on a night.
  const SCANNED = ["runOnce", "main", "pickReads", "preflight", "parkAndRecord"];
  const source = readFileSync(path.join(ROOT, "tools/loop/queue-loop.mjs"), "utf8");

  test("every port member runOnce and main read is on the real ports, and none goes unread", () => {
    const reads = portReads(source, SCANNED);
    assert.ok(reads.size >= 25 && reads.has("workspace.standing") && reads.has("ledger.journal"), [...reads].join(" "));
    const real = realOnes();
    assert.deepEqual(unknownReads(reads, real), [], "read but not on realPorts");
    const unread = Object.entries(real).flatMap(([port, members]) => Object.keys(members).map((m) => `${port}.${m}`)).filter((m) => !reads.has(m));
    assert.deepEqual(unread, [], "on realPorts but read by nothing");
  });

  test("a member the pass reads and no port carries is caught", () => {
    const planted = source.replace("const derived = workspace.standing();", "const derived = workspace.standingNow();");
    assert.notEqual(planted, source, "the plant site moved");
    assert.deepEqual(unknownReads(portReads(planted, SCANNED), realOnes()), ["workspace.standingNow"]);
  });

  test("every port reads and writes under the root it is given, not the cwd", async (t) => {
    const root = scratch(t, "ports-root-");
    const logs = path.join(root, ".loop-logs");
    assert.notEqual(path.resolve(process.cwd()), root);
    mkdirSync(logs);
    writeFileSync(path.join(logs, "tickets.jsonl"), ledgerLine({ schema: 9, n: 7, outcome: "landed", started: "2026-10-01T00:00:00.000Z" }));
    const issues = fakeTracker({ 9: { labels: ["in-progress"] } });
    const { tracker, ledger, session } = realOnes({ root, issues, claimTicket: () => ({ won: false, why: "taken" }) });
    assert.deepEqual(ledger.rows().map((r: { n: number }) => r.n), [7]);
    ledger.journal("a line\n");
    assert.ok(existsSync(path.join(logs, "supervisor.log")), "journal");
    assert.equal(tracker.conflict(9, "abc1234"), true);
    assert.ok(existsSync(path.join(logs, "conflict-9.md")), "CONFLICT note");
    tracker.park(9, { phase: "C", why: "w", log: "l", cwd: null, branch: "b", dirty: false });
    assert.ok(existsSync(path.join(logs, "park-9.md")), "park note");
    assert.deepEqual(tracker.repark(9, ["comment"]), { failed: [], why: null }, "the re-park finds its note under the root");
    assert.deepEqual(issues.held(9).comments, [path.join(logs, "conflict-9.md"), path.join(logs, "park-9.md"), path.join(logs, "park-9.md")]);
    const stood = await session.spawn({ number: 42, title: "t", size: null, queue: null, resuming: false });
    assert.equal(stood.log, path.join(logs, "42.jsonl"));
  });
});

describe("the real session port claims in-process", () => {
  const spawnWith = async (claimTicket: (n: number, title: string) => unknown, over: object = {}) => {
    const steps: { label: string; detail: string; state?: string }[] = [];
    const spawned: (string | null)[] = [];
    const asked: [number, string][] = [];
    const events = { log: quiet, step: (row: (typeof steps)[number]) => steps.push(row), header: quiet };
    const { session } = realPorts({ totals: {}, start: quiet } as never, {} as never, events as never, {
      claimTicket: (n: number, title: string) => (asked.push([n, title]), claimTicket(n, title)),
      ticket: async (_run: unknown, opts: { branch: string | null }) => (spawned.push(opts.branch), { status: 0, declared: null }),
    } as never);
    const run = await session.spawn({ number: 42, title: "the title", size: "size:S", queue: null, resuming: false, ...over });
    return { run, steps, spawned, asked };
  };

  test("a won claim spawns the session on the branch it cut, and says so", async () => {
    const { steps, spawned, asked } = await spawnWith(() => ({ branch: "agent/42-the-title", cwd: "w", won: true, why: null }));
    assert.deepEqual([asked, spawned], [[[42, "the title"]], ["agent/42-the-title"]]);
    assert.deepEqual(steps, [{ label: "claim", detail: "won · agent/42-the-title", ms: null }]);
  });

  test("a claim lost or thrown spawns nothing and stands down with its own reason, never a stack", async () => {
    const stderr = "Preparing worktree\nfatal: 'agent/42-the-title' is already used\n";
    const cases: [() => unknown, string][] = [
      [() => ({ branch: "agent/42-the-title", cwd: "w", won: false, why: "w is already standing" }), "w is already standing"],
      [() => { throw Object.assign(new Error("Command failed: git worktree add"), { stderr }); }, "fatal: 'agent/42-the-title' is already used"],
    ];
    for (const [claim, why] of cases) {
      const { run, steps, spawned } = await spawnWith(claim);
      assert.deepEqual(spawned, []);
      assert.deepEqual(steps, [{ label: "claim", detail: why, ms: null, state: "failed" }]);
      assert.deepEqual([run.declared.stoodDown, run.declared.why, run.declared.branch], [true, why, null]);
    }
  });

  test("a resume claims nothing and keeps the route's branch", async () => {
    const { spawned } = await spawnWith(() => assert.fail("claimed"), { resuming: true, branch: "agent/42-kept", phase: "D" });
    assert.deepEqual(spawned, ["agent/42-kept"]);
  });
});

describe("queue-loop.mjs --check", () => {
  test("prints the pick through the real ports and writes nothing to the tracker", (t) => {
    const dir = scratch(t, "loop-check-");
    const calls = path.join(dir, "calls.txt");
    const stub = path.join(dir, "gh.mjs");
    const issue = { number: 77, title: "a ticket", author_association: "OWNER", labels: [{ name: "ready-for-agent" }, { name: "size:S" }], milestone: null };
    const answers = JSON.stringify({ calls, issues: [[issue]] });
    const script = [
      'import { appendFileSync } from "node:fs";',
      "const m = " + answers + ";",
      "const a = process.argv.slice(2);",
      'appendFileSync(m.calls, a.join(" ") + "\\n");',
      'process.stdout.write(JSON.stringify(a.at(-1).includes("/issues?") ? m.issues : [[]]));',
    ];
    writeFileSync(stub, script.join("\n"));
    // A checkout with no ticket's worktree: outside any repository the standing read cannot list
    // worktrees, and the pick stops before the picker is asked.
    spawnSync("git", ["init", "-q"], { cwd: dir });
    const r = spawnSync(process.execPath, [path.join(ROOT, "tools/loop/queue-loop.mjs"), "--check"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, LOOP_TEST_GH_SCRIPT: stub },
    });
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split("\n");
    assert.deepEqual(lines.map((l) => l.split("\t")[0]), ["standing", "picked", "PICK"], "the reads decide asked for, in its order");
    assert.equal(JSON.parse(lines[0].split("\t")[1]).onTicket, false);
    const pick = JSON.parse(lines.at(-1)!.replace(/^PICK\t/, ""));
    assert.deepEqual([pick.kind, pick.route.skill, pick.route.number, pick.route.size], ["go", "implement", 77, "size:S"]);
    const asked = readFileSync(calls, "utf8").trim().split("\n");
    assert.ok(asked.length > 0 && asked.every((l) => l.startsWith("api ") && !/\s-X\s/.test(l)), asked.join("\n"));
  });

  // Run from one directory and rooted at another: only realPorts' rooted workspace reads the root.
  test("reads its standing through realPorts' workspace, at the root it is given", (t) => {
    const root = scratch(t, "loop-check-root-");
    const elsewhere = scratch(t, "loop-check-cwd-");
    spawnSync("git", ["init", "-q", "-b", "check-root"], { cwd: root });
    spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base"], { cwd: root });
    const stub = path.join(elsewhere, "gh.mjs");
    writeFileSync(stub, 'process.stdout.write(JSON.stringify([[]]));');
    const loop = pathToFileURL(path.join(ROOT, "tools/loop/queue-loop.mjs")).href;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(loop)}); m.check({ root: ${JSON.stringify(root)} });`], {
      cwd: elsewhere,
      encoding: "utf8",
      env: { ...process.env, LOOP_TEST_GH_SCRIPT: stub },
    });
    assert.equal(r.status, 0, r.stderr);
    const standing = JSON.parse(r.stdout.split("\n")[0].replace(/^standing\t/, ""));
    assert.equal(standing.branch, "check-root");
    assert.deepEqual(standing, JSON.parse(JSON.stringify(realOnes({ root }).workspace.derive())));
  });
});
