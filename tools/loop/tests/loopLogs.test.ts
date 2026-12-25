// tools/loop/tests/loopLogs.test.ts
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  ARTEFACTS,
  ledgerLine,
  errorOf,
  handoffIn,
  holdRound,
  killedStarts,
  ledger,
  parkReasonOf,
  STDERR_CAP,
  prunable,
  RETAIN_MS,
  prune,
  readLedger,
  sessionRow,
  tallyOf,
  ticketTally,
  pendingReparks,
  typicalMs,
  windowCost,
  withSpawnPhase,
} from "../loop-logs.mjs";
import { ledgerFixture } from "./helpers/ledgerFixture.ts";

const golden = {
  rows: ledgerFixture("ledger-golden.jsonl"),
  main: JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", "ledger-golden.main.json"), "utf8")),
};

const RESULT = {
  kind: "result",
  isError: false,
  subtype: "success",
  terminalReason: null,
  cost: 1.82,
  turns: 41,
  durationMs: 1_420_000,
  models: { "claude-opus-5": { costUSD: 1.6 }, "claude-sonnet-5": { costUSD: 0.22 } },
  subagents: { spawned: 3, failed: 0 },
  cache: { created: 26069, read: 15320 },
};

const session = (over: object = {}) => ({
  number: 953,
  size: "size:S",
  outcome: "landed",
  pr: 1204,
  phases: { A: 12, C: 407 },
  result: RESULT,
  merged: true,
  reviewRounds: 2,
  startedAt: "2026-09-10T22:14:03Z",
  ms: 2_143_000,
  version: "2.1.251",
  ...over,
});

/** A disk held in memory, by file name. */
const memory = () => {
  const files = new Map<string, string>();
  const at = (f: string) => files.get(path.basename(f)) ?? "";
  return {
    files,
    io: {
      append: (f: string, t: string) => files.set(path.basename(f), at(f) + t),
      mkdir: () => {},
      exists: (f: string) => files.has(path.basename(f)),
      write: (f: string, t: string) => files.set(path.basename(f), t),
      read: at,
    },
  };
};

const scratch = (tag: string) => {
  let dir = "";
  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), tag));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));
  return (name: string) => path.join(dir, name);
};

describe("artefact names", () => {
  test("every builder's own output matches its own name pattern, and no other artefact's", () => {
    for (const [kind, a] of Object.entries(ARTEFACTS)) {
      const name = path.basename(a.path(7));
      const claimed = Object.entries(ARTEFACTS).filter(([, b]) => b.name.test(name)).map(([other]) => other);
      assert.deepEqual(claimed, [kind], name);
    }
  });

  test("the record is never prunable; a stream log, a note and something nobody named are", () => {
    for (const kept of ["tickets.jsonl", "run-2026-09-13-04-12.md"]) assert.equal(prunable(kept), false, kept);
    for (const swept of ["999.jsonl", "park-999.md", "ios-1158"]) assert.equal(prunable(swept), true, swept);
  });
});

describe("prune", () => {
  const day = 24 * 60 * 60_000;
  const file = scratch("loop-logs-prune-");

  test("sweeps past fourteen days, keeps the record at any age, and ages a directory by its newest file", () => {
    const now = Date.now();
    const age = (rel: string, days: number) => {
      const t = new Date(now - days * day);
      utimesSync(file(rel), t, t);
    };
    const at = (rel: string, days: number) => {
      mkdirSync(path.dirname(file(rel)), { recursive: true });
      writeFileSync(file(rel), "x");
      age(rel, days);
    };
    at("999.jsonl", 15);
    at("998.jsonl", 13);
    at("dod-999.md", 15);
    at("tickets.jsonl", 400);
    at("run-2026-01-01-00-00.md", 400);
    at("old-device/a/b.log", 20);
    at("live-device/a/old.log", 20);
    at("live-device/new.log", 1);
    for (const d of ["old-device/a", "old-device", "live-device/a", "live-device"]) age(d, 20);
    assert.deepEqual(prune(now, undefined, file("")).sort(), ["999.jsonl", "dod-999.md", "old-device"]);
    assert.deepEqual(readdirSync(file("")).sort(), ["998.jsonl", "live-device", "run-2026-01-01-00-00.md", "tickets.jsonl"]);
    assert.deepEqual(prune(0, undefined, file("absent")), []);
  });

  test("an entry that vanishes or is locked mid-walk is skipped, and the rest still sweep", () => {
    const fs = {
      existsSync: () => true,
      readdirSync: () => ["gone", "old.log"],
      lstatSync: (p: string) => {
        if (p.endsWith("gone")) throw new Error("ENOENT");
        return { isDirectory: () => false, mtimeMs: 0 };
      },
      rmSync: () => {},
    };
    assert.deepEqual(prune(RETAIN_MS + 1, fs as never, "d"), ["old.log"]);
  });
});

describe("sessionRow", () => {
  test("a row is its session's facts, and what nobody measured is null, never zero", () => {
    assert.deepEqual(sessionRow(session()), {
      // The literal, not the module's own constant: bump it here when a field changes what it holds.
      schema: 10,
      n: 953,
      size: "size:S",
      outcome: "landed",
      park_reason: null,
      pr: 1204,
      phases: { A: 12, C: 407 },
      cost: 1.82,
      cost_estimated: false,
      turns: 41,
      ms: 2_143_000,
      asleep_ms: null,
      model: null,
      models: { "claude-opus-5": 1.6, "claude-sonnet-5": 0.22 },
      subagents: { spawned: 3, failed: 0 },
      cache: { created: 26069, read: 15320 },
      merged: true,
      review_rounds: 2,
      claude_version: "2.1.251",
      started: "2026-09-10T22:14:03Z",
      head: null,
      run_id: null,
      loop_sha: null,
      handoff: null,
      error: null,
      park_failed: null,
    });
    assert.equal(sessionRow(session({ reviewRounds: null })).review_rounds, null);
  });

  test("a session with no result still has a row, its estimated cost marked as one", () => {
    const killed = sessionRow(session({ result: null }));
    assert.deepEqual([killed.cost, killed.turns, killed.models, killed.cache], [0, 0, {}, { created: 0, read: 0 }]);
    const estimated = sessionRow(session({ result: null, estimatedCost: 3.5 }));
    assert.deepEqual([estimated.cost, estimated.cost_estimated], [3.5, true]);
  });
});

describe("ledger", () => {
  const run = { result: RESULT, ms: 2_143_000, phases: { C: 407 }, started: "2026-09-10T22:14:03Z", version: "2.1.251", log: "l" };
  const rec = (over: object = {}) => ({ number: 953, title: "x", size: "size:S", outcome: "landed", pr: 1204, merged: true, run, ...over });

  test("one session is one row on disk that reads back whole, however its reason is wrapped", () => {
    const { io, files } = memory();
    const { entry } = ledger(io).record(rec({ outcome: "parked", merged: false, why: "line one\nline two" }), "2026-09-13-04-12");
    assert.equal(entry.run_id, "2026-09-13-04-12");
    const { mac: _mac, ...read } = JSON.parse(files.get("tickets.jsonl")!);
    assert.equal(files.get("tickets.jsonl")!.trimEnd().split("\n").length, 1);
    assert.deepEqual(read, entry);
  });

  test("what the next session reads off a row is what the ledger was handed", () => {
    const handoff = { phase: "C", why: "context", said: "resume at the plan" };
    const { entry } = ledger(memory().io).record(
      rec({ reviewRounds: 2, head: "judged", handoff, parkFailed: ["comment"], run: { ...run, model: "m", asleepMs: 60, stderr: "died" } }),
      "r",
    );
    const { head, handoff: kept, park_failed, review_rounds, model, asleep_ms, error } = entry;
    assert.deepEqual([head, kept, park_failed, review_rounds, model, asleep_ms], ["judged", handoff, ["comment"], 2, "m", 60]);
    assert.deepEqual(error, { status: null, reason: "success", stderr: "died" });
  });

  test("the totals count tickets, not sessions, and every session's money", () => {
    const cases: [string[], { tickets: number; landed: number; parked: number }][] = [
      [["landed"], { tickets: 1, landed: 1, parked: 0 }],
      [["closed"], { tickets: 1, landed: 1, parked: 0 }],
      [["parked"], { tickets: 1, landed: 0, parked: 1 }],
      [["retry", "landed"], { tickets: 1, landed: 1, parked: 0 }],
      [["refused", "handoff", "pushed", "armed", "halted", "reparked"], { tickets: 0, landed: 0, parked: 0 }],
    ];
    for (const [outcomes, want] of cases) {
      const book = ledger(memory().io);
      for (const outcome of outcomes) book.record(rec({ outcome }), "r");
      const { cost, ms: _ms, ...counts } = book.totals;
      assert.deepEqual(counts, want, outcomes.join());
      assert.ok(Math.abs(cost - outcomes.length * 1.82) < 1e-9, `${outcomes}: ${cost}`);
      assert.equal(book.tickets.length, want.tickets);
    }
  });

  test("the report gets its heading once, a plain-text row per session, and the recap under the title", () => {
    const { io, files } = memory();
    const book = ledger({ ...io, loopSha: "abcdef1234" });
    book.record(rec({ title: "first" }), "2026-09-13-04-12");
    book.record(rec({ title: "second" }), "2026-09-13-04-12");
    book.close("2026-09-13-04-12", "1 ticket", "run   21:40 → 08:44");
    const text = files.get("run-2026-09-13-04-12.md")!;
    assert.match(text, /^# queue-loop 2026-09-13 04:12 · loop abcdef1\n\nrun {3}21:40 → 08:44\n\n.*#953 first.*\n.*#953 second.*\n\n1 ticket\n$/);
    assert.ok(!text.includes("\u001B"), "the report file is plain text");
  });

  test("a run that recorded nothing keeps the file the total alone wrote", () => {
    const { io, files } = memory();
    ledger(io).close("r", "0 tickets", "run   21:40 → 21:41");
    assert.equal(files.get("run-r.md"), "\n0 tickets\n");
  });

  test("a landing's bill is the ticket's whole window, a settle's the push it closes, from rows already on file", () => {
    const { io } = memory();
    const earlier = ledger(io);
    earlier.record(rec({ outcome: "handoff" }), "r");
    earlier.record(rec({ outcome: "pushed" }), "r");
    const book = ledger(io);
    const settle = { result: null, ms: 60_000, phases: {}, log: "l" };
    assert.deepEqual(book.record(rec({ outcome: "retry", run: settle }), "r").bill, { ms: 60_000, turns: 0, cost: 1.82 });
    assert.deepEqual(book.record(rec({ outcome: "landed", run: settle }), "r").bill, { ms: 2 * 2_143_000 + 2 * 60_000, turns: 82, cost: 3.64 });
    assert.deepEqual(book.record(rec({ outcome: "parked" }), "r").bill, { ms: 2_143_000, turns: 41, cost: 1.82 });
  });
});

test("typicalMs is a median per step, the merge step from the settle rows", () => {
  const typical = typicalMs([
    { outcome: "handoff", phases: { B: 100, C: 500 }, ms: 1 },
    { outcome: "handoff", phases: { C: 300 }, ms: 1 },
    { outcome: "handoff", phases: { C: 900 }, ms: 1 },
    { outcome: "landed", phases: {}, ms: 480_000 },
    { outcome: "landed", phases: {}, ms: 3_104_948, turns: 132, cost: 16.76 },
    { outcome: "landed", phases: { F: 20 }, ms: 9 },
  ]);
  assert.deepEqual(typical, { B: 100_000, C: 500_000, G: 480_000, F: 20_000 });
});

test("pendingReparks owes the tracker's steps of a ticket's last park, and nothing once a reparked row clears them", () => {
  const parked = (n: number, park_failed: string[] | null) => ({ n, outcome: "parked", park_failed });
  assert.deepEqual(pendingReparks([parked(1, ["label", "worktree"]), parked(2, null)]), [{ n: 1, steps: ["label"] }]);
  const partly = { n: 1, outcome: "reparked", park_failed: ["comment"] };
  assert.deepEqual(pendingReparks([parked(1, ["label", "comment"]), partly]), [{ n: 1, steps: ["comment"] }]);
  assert.deepEqual(pendingReparks([parked(1, ["label"]), { n: 1, outcome: "reparked", park_failed: null }]), []);
  assert.deepEqual(pendingReparks([parked(1, ["label"]), { n: 1, outcome: "handoff" }]), [], "a ticket the owner sent back has moved on");
});

describe("a ticket's tally", () => {
  const row = (over: object) => ({ n: 1, cost: 0, ...over });
  const toPhase = (phase: string, over: object = {}) => row({ outcome: "handoff", handoff: { phase }, ...over });
  const EMPTY = {
    sessions: 0,
    spend: 0,
    ms: 0,
    turns: 0,
    processes: 0,
    fixSpend: 0,
    holds: 0,
    handoffsThisRound: 0,
    lastHandoff: null,
    handoffWhy: null,
    lastRedHead: null,
    retries: 0,
    rebases: 0,
    undeclared: 0,
  };

  test("no row of its own is an empty tally", () => {
    assert.deepEqual(ticketTally(1, []), EMPTY);
    assert.deepEqual(ticketTally(1, [row({ n: 2, outcome: "retry", cost: 5 })]), EMPTY);
  });

  const cases: [string, object[], Partial<typeof EMPTY> | Record<string, unknown>][] = [
    ["a handoff is the row's own field: a park reason's prose is none", [row({ outcome: "handoff", park_reason: "phase D next — x" })], { handoffsThisRound: 1, lastHandoff: null, handoffWhy: null }],
    ["a start row is a spawn, not a session", [toPhase("D"), row({ outcome: "started", phase: "D" })], { sessions: 1, handoffsThisRound: 1, lastHandoff: "D" }],
    ["a retry restarts the handoff streak and names the red head", [toPhase("D"), toPhase("D"), row({ outcome: "retry", head: "a" }), toPhase("D")], { sessions: 4, handoffsThisRound: 1, lastHandoff: "D", lastRedHead: "a", retries: 1 }],
    ["a retry clears the phase and the reason the last handoff named, and a row with no head names none", [row({ outcome: "handoff", handoff: { phase: "E", why: "w" } }), row({ outcome: "retry" })], { lastHandoff: null, handoffWhy: null, lastRedHead: null }],
    ["a rebase is counted, and clears the handed phase so the CONFLICT routes the next pass", [toPhase("E"), row({ outcome: "rebase", head: "a" })], { rebases: 1, lastHandoff: null, handoffsThisRound: 0 }],
    ["time, turns and spend add up every session of the window", [row({ outcome: "handoff", ms: 100, turns: 10, cost: 1 }), row({ outcome: "retry", ms: 50, turns: 0 }), row({ outcome: "refused", ms: 20, turns: 3, cost: 0.5 })], { ms: 170, turns: 13, spend: 1.5, processes: 2 }],
    ["a push and its settle row are one session", [row({ outcome: "pushed", cost: 2 }), row({ outcome: "retry" })], { sessions: 1, spend: 2 }],
    ["an armed row an older ledger wrote is no session", [row({ outcome: "pushed" }), row({ outcome: "armed", head: "h1" })], { sessions: 0 }],
    ["a session that never declared counts until its window closes", [row({ outcome: "undeclared" }), toPhase("C")], { undeclared: 1 }],
    ["a CI fix round is fix spend, by following a retry", [row({ outcome: "pushed", cost: 4, turns: 20 }), row({ outcome: "retry", turns: 0 }), row({ outcome: "pushed", cost: 1.5, turns: 9 })], { fixSpend: 1.5 }],
    ...["landed", "parked", "closed", "reparked"].map((outcome): [string, object[], object] => [
      `a ${outcome} row starts the next tally from zero`,
      [row({ outcome: "retry", head: "x", cost: 9, ms: 9, turns: 9 }), row({ outcome: "undeclared" }), row({ outcome })],
      EMPTY,
    ]),
  ];
  for (const [name, rows, want] of cases) {
    test(name, () => {
      const got: Record<string, unknown> = ticketTally(1, rows as never);
      for (const [key, value] of Object.entries(want)) assert.deepEqual(got[key], value, key);
    });
  }

  test("a handoff's reason is the supervisor's, else what the session declared", () => {
    assert.deepEqual(handoffIn({ handoff: { phase: "D", why: null, said: "round 1 HOLD" } }), { phase: "D", why: "round 1 HOLD" });
    assert.deepEqual(handoffIn({ handoff: { phase: "C", why: "no local pass", said: "x" } }), { phase: "C", why: "no local pass" });
  });

  test("a HOLD round is a review handing back to C or D, by its own field, and its spend is fix spend", () => {
    const proc = (phase: string, to: string, cost: number) => ({ schema: 9, n: 1, turns: 10, ms: 0, phases: { [phase]: 60 }, cost, outcome: "handoff", handoff: { phase: to } });
    const t = tallyOf([proc("C", "D", 5), proc("D", "C", 2), proc("C", "D", 3), proc("D", "D", 4), proc("D", "E", 1)]);
    assert.deepEqual([t.fixSpend, t.spend, t.holds], [6, 15, 2]);
    assert.equal(holdRound({ ...proc("D", "C", 1), handoff: undefined, park_reason: "phase C next — HOLD on abc" }), false);
  });

  // Schema 8 wrote the tracker's own count beside the rows; schema 9 counts the rows instead.
  test("on the recorded v8 rows, the HOLD rounds counted from rows are the tracker's count", () => {
    const v8 = golden.rows.filter((r) => r.schema === 8);
    const tickets = [...new Set(v8.filter((r) => typeof r.review_holds_total === "number").map((r) => r.n))];
    assert.ok(tickets.length >= 5);
    for (const n of tickets) {
      const mine = v8.filter((r) => r.n === n);
      assert.equal(tallyOf(withSpawnPhase(mine)).holds, Math.max(...mine.map((r) => r.review_holds_total ?? 0)), `#${n}`);
    }
  });

  test("every prefix of a recorded ledger of schema 3 to 8 tallies as it was recorded to", () => {
    const rows = golden.rows.filter((r) => r.outcome !== "started");
    assert.equal(rows.length, golden.main.tallies.length);
    rows.forEach((r, i) => {
      const t = ticketTally(r.n, rows.slice(0, i + 1));
      assert.deepEqual([r.n, t.spend, t.retries, t.handoffsThisRound, t.lastRedHead, t.lastHandoff], golden.main.tallies[i], `row ${i + 1}`);
    });
  });
});

test("withSpawnPhase gives a process the phase its own run's start row named, past a supervisor row in between", () => {
  const start = (phase: string, over: object = {}) => ({ schema: 8, n: 1, outcome: "started", phase, run_id: "r", ...over });
  const row = (over: object) => ({ schema: 8, n: 1, run_id: "r", turns: 20, cost: 1, phases: { B: 60 }, ...over });
  const at = (rows: object[]) => withSpawnPhase(rows as never).map((r) => r.at);
  assert.deepEqual(at([start("A"), row({ outcome: "handoff" })]), ["A"]);
  assert.deepEqual(at([start("D"), row({ outcome: "retry", turns: 0, phases: {} }), row({ outcome: "pushed" })]), [undefined, "D"]);
  assert.deepEqual(at([start("A", { run_id: "other" }), row({ outcome: "pushed" })]), [undefined]);
});

test("windowCost adds the push a settle row closes, past an armed row, and nothing to any other", () => {
  const pushed = { n: 1, outcome: "pushed", cost: 4 };
  assert.equal(windowCost({ n: 1, outcome: "landed", own: 0.5 }, [pushed, { n: 1, outcome: "armed", cost: 0 }]), 4.5);
  assert.equal(windowCost({ n: 1, outcome: "retry", own: 0 }, [pushed, { n: 2, outcome: "landed", cost: 9 }]), 4);
  assert.equal(windowCost({ n: 1, outcome: "landed", own: 2 }, [pushed, { n: 1, outcome: "retry", cost: 0 }]), 2);
  assert.equal(windowCost({ n: 1, outcome: "pushed", own: 3 }, [pushed]), 3);
  assert.equal(windowCost({ n: 1, outcome: "parked", own: 1 }, []), 1);
});

describe("readLedger", () => {
  const file = scratch("read-ledger-");

  test("a missing or empty file is no rows, and a line it cannot parse is skipped", () => {
    assert.deepEqual(readLedger(file("nope.jsonl")), []);
    writeFileSync(file("empty.jsonl"), "");
    assert.deepEqual(readLedger(file("empty.jsonl")), []);
    writeFileSync(file("tickets.jsonl"), `${ledgerLine({ n: 1 })}not json\n\n${ledgerLine({ n: 2 })}`);
    assert.deepEqual(readLedger(file("tickets.jsonl")), [{ n: 1 }, { n: 2 }]);
  });

  test("a row the supervisor did not sign is not evidence, whether forged, edited or unsigned", () => {
    const genuine = JSON.parse(ledgerLine({ n: 1, outcome: "landed" }));
    const lines = [{ n: 2, outcome: "landed" }, { ...genuine, outcome: "parked" }, { ...genuine, mac: "0".repeat(64) }, genuine];
    writeFileSync(file("forged.jsonl"), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
    assert.deepEqual(readLedger(file("forged.jsonl")), [{ n: 1, outcome: "landed" }]);
  });

  test("start rows are left out unless asked for", () => {
    writeFileSync(file("starts.jsonl"), ledgerLine({ n: 1, outcome: "started" }) + ledgerLine({ n: 1, outcome: "landed" }));
    assert.deepEqual(readLedger(file("starts.jsonl")).map((r) => r.outcome), ["landed"]);
    assert.equal(readLedger(file("starts.jsonl"), { starts: true }).length, 2);
  });
});

describe("a session's error", () => {
  test("a clean exit has none; one carries the API status, the reason and the stderr's capped tail", () => {
    assert.equal(errorOf({ result: { isError: false }, stderr: "  " }), null);
    assert.equal(errorOf({ result: { isError: false }, stderr: "a warning" })!.stderr, "a warning");
    assert.ok(errorOf({ result: { isError: true }, stderr: "" }));
    const e = errorOf({ result: { isError: true, apiStatus: 529, terminalReason: "api_error" }, stderr: `${"x".repeat(STDERR_CAP)}END` })!;
    assert.deepEqual([e.status, e.reason, e.stderr!.length], [529, "api_error", STDERR_CAP]);
    assert.ok(e.stderr!.endsWith("END"));
  });

  test("goes into a park's reason, and a row that is no park carries none", () => {
    const e = { status: null, reason: "error_during_execution", stderr: "spawn EPERM" };
    assert.equal(parkReasonOf("parked", "exited 1", e), "exited 1 — error_during_execution · spawn EPERM");
    assert.equal(parkReasonOf("parked", undefined), null);
    for (const outcome of ["landed", "closed", "retry", "pushed"]) assert.equal(parkReasonOf(outcome, "CI next", e), null, outcome);
    assert.equal(parkReasonOf("handoff", "phase D next", e), "phase D next");
  });
});

describe("start rows", () => {
  const book = () => {
    const { io, files } = memory();
    return { b: ledger({ ...io, loopSha: "abcdef1234" }), rows: () => files.get("tickets.jsonl")!.trimEnd().split("\n").map((l) => JSON.parse(l)) };
  };

  test("a spawn with no row after it reads as killed at the next boot, with its elapsed time", () => {
    const { b, rows } = book();
    b.start(1094, "D", "r1");
    const earlier = rows().map((r) => ({ ...r, started: "2026-09-21T08:05:45.000Z" }));
    const [killed] = killedStarts(earlier, (s: any) => Date.parse(s.started) + 60_000);
    assert.deepEqual([killed.n, killed.phase, killed.ms, killed.trailing, killed.loop_sha], [1094, "D", 60_000, true, "abcdef1234"]);
  });

  test("a normal exit is exactly one end row, and nothing killed", () => {
    const { b, rows } = book();
    b.start(1094, "D", "r1");
    b.record({ number: 1094, title: "t", outcome: "landed", run: { result: RESULT, ms: 1, phases: {} } }, "r1");
    assert.deepEqual(rows().map((r) => [r.outcome, r.loop_sha]), [["started", "abcdef1234"], ["landed", "abcdef1234"]]);
    assert.deepEqual(killedStarts(rows()), []);
  });

  test("a restarted run's row for the ticket does not answer the start it never ran", () => {
    const at = (m: number) => new Date(Date.UTC(2026, 8, 21, 8, m)).toISOString();
    const rows = [
      { outcome: "started", n: 7, run_id: "r1", started: at(0) },
      { outcome: "retry", n: 7, run_id: "r2", started: at(30) },
      { outcome: "started", n: 7, run_id: "r2", started: at(31) },
      { outcome: "handoff", n: 7, run_id: "r2", started: at(31) },
    ];
    assert.deepEqual(killedStarts(rows).map((k) => [k.n, k.ms, k.trailing]), [[7, 31 * 60_000, false]]);
    const spoke = (s: any, until: number) => Math.min(Date.parse(s.started) + 5 * 60_000, until);
    assert.equal(killedStarts(rows, spoke)[0].ms, 5 * 60_000, "the restart bounds the session, it does not time it");
  });
});
