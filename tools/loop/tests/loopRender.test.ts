// tools/loop/tests/loopRender.test.ts
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  act,
  activity,
  ahead,
  bell,
  capabilities,
  ciLine,
  clockAt,
  closing,
  cols,
  elapsed,
  header,
  help,
  keybar,
  notice,
  phaseRow,
  progress,
  recap,
  reportRow,
  runRecap,
  stepRow,
  stepTitle,
  stream,
  tasksDetail,
  theme,
  thought,
  wrap,
  KEYS,
  LAND,
  MIN_WIDTH,
  PLAIN,
  RECENT,
  SPIN,
  WIDTH,
} from "../loop-render.mjs";
import { ticker } from "../loop-screen.mjs";

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);

/** What a terminal reports. `getColorDepth` is the only signal the renderer reads for colour. */
const term = (over: object = {}) =>
  ({ isTTY: true, getColorDepth: () => 8, columns: WIDTH + 1, ...over }) as never;

const plain = PLAIN();

/** Every escape the renderer can emit: SGR, and an OSC 8 hyperlink's two halves. */
const strip = (s: string) =>
  s.replace(new RegExp(`${ESC}\\]8;;[^${BEL}]*${BEL}`, "g"), "").replace(new RegExp(`${ESC}\\[[0-9;]*[A-Za-z]`, "g"), "");

const rows = (block: string) => block.split("\n");

const ticket = {
  number: 1004,
  title: "Give the turn countdown an accessible announcement",
  size: "size:M",
  url: "https://github.com/metasito/murlan/issues/1004",
  queue: { implement: 9, triage: 0, wayfinder: 0 },
};
const live = {
  said: "Red for the stated reason. Restoring and committing.",
  recent: [
    { name: "Bash", what: "run the loop suite before the review round" },
    { name: "Edit", what: "useTurnCountdown.ts" },
    { name: "Read", what: "RULES.md" },
    { name: "Grep", what: "yourTurn" },
    { name: "Glob", what: "**/*.ts" },
  ],
  ms: 260_000,
  frame: 3,
};
const landed = { outcome: "landed", number: 998, files: 9, turns: 132, ms: 1_424_000, cost: 3.9 };
const reported = { number: 1002, title: "Convert the renderHook-able probes", outcome: "landed", pr: 1023, ms: 3_104_000, cost: 16.76 };

describe("capabilities", () => {
  test("a pipe has no colour and no links; links are offered only where they are known to land", () => {
    const pipe = capabilities({ isTTY: false } as never, {});
    assert.deepEqual([pipe.colour, pipe.links, pipe.width], [false, false, WIDTH]);
    assert.equal(capabilities(term(), {}).links, false);
    assert.equal(capabilities(term(), { WT_SESSION: "x" }).links, true);
    assert.equal(capabilities(term({ getColorDepth: () => 1 }), { WT_SESSION: "x" }).links, false);
    assert.deepEqual([4, 8].map((depth) => capabilities(term({ getColorDepth: () => depth }), {}).c256), [false, true]);
  });

  // A board wider than the window wraps, and a wrapped row puts the next carriage return on the
  // wrong line. The floor under the layout must not itself be a width the terminal does not have.
  test("the board is never wider than the window, and a window too small for the layout says so", () => {
    for (const columns of [2, 20, 40, 80, 400]) {
      const caps = capabilities(term({ columns }), {});
      assert.ok(caps.width < columns, `${columns} columns gave a board of ${caps.width}`);
      assert.equal(caps.tight, columns < MIN_WIDTH + 1, String(columns));
    }
    assert.equal(capabilities(term({ columns: MIN_WIDTH + 1 }), {}).tight, false);
    assert.equal(capabilities(term({ columns: MIN_WIDTH }), {}).tight, true);
  });
});

// conhost renders italic as inverse video, which turns a de-emphasised row into the loudest one.
test("no italic anywhere", () => {
  const t = theme(capabilities(term()));
  for (const role of ["bright", "text", "muted", "faint", "accent", "good", "warn", "bad"]) {
    assert.doesNotMatch(t.paint(role, "x"), /\[3m/);
  }
});

test("a colour is the terminal's own depth of escape, a role nobody named is still painted, and a pipe gets none", () => {
  const at = (depth: number) => theme(capabilities(term({ getColorDepth: () => depth }), {}));
  assert.equal(at(4).paint("bright", "x"), `${ESC}[97mx${ESC}[0m`);
  assert.equal(at(8).paint("bright", "x"), `${ESC}[38;5;255mx${ESC}[0m`);
  assert.equal(at(4).paint("nobody", "x"), at(4).paint("text", "x"));
  assert.equal(at(8).paint("bright", ""), "");
  assert.equal(plain.paint("bad", "x"), "x");
});

test("cols counts code points, and emoji as the two cells they take", () => {
  assert.deepEqual(["abc", "😀", "日本"].map(cols), [3, 2, 4]);
});

test("wrap lets nothing past the room, one long word included, and keeps every short word", () => {
  const lines = wrap(`${"x".repeat(90)} and some words after it`, 20);
  assert.deepEqual(lines, [`${"x".repeat(19)}…`, "and some words after", "it"]);
});

test("elapsed gains an hour's column at the hour, and never a minus sign", () => {
  assert.deepEqual([12_000, 3_600_000, 5_425_000, -5_000].map(elapsed), ["0:12", "1:00:00", "1:30:25", "0:00"]);
});

test("clockAt is a time and a distance, whichever unit it is given, and says when it has none", () => {
  const at = 1_789_134_000;
  assert.match(clockAt(at, at * 1000 - 25 * 60_000), /, in 25m$/);
  assert.match(clockAt(at, at * 1000 - 95 * 60_000), /, in 1h35$/);
  assert.doesNotMatch(clockAt(at, at * 1000), /in /);
  assert.equal(clockAt(at, at * 1000), clockAt(at * 1000, at * 1000));
  assert.equal(clockAt(0), "an unknown time");
});

test("act names a call by what identifies it, and is a string for a tool it does not know", () => {
  const cases: [string, object | undefined, string][] = [
    ["Bash", { command: "npm run loop:test", description: "run the loop suite" }, "run the loop suite"],
    ["Bash", { command: "git status\ngit log" }, "git status"],
    ["Edit", { file_path: "C:\\w\\murlan\\lib\\theme.ts" }, "theme.ts"],
    ["Grep", { pattern: "a11ySecondsLeft" }, "a11ySecondsLeft"],
    ["Agent", { subagent_type: "reviewer" }, "reviewer"],
    ["Frobnicate", undefined, ""],
  ];
  for (const [name, input, want] of cases) assert.equal(act({ name, input } as never), want, name);
});

test("thought is the last line said, its markdown taken off, and null when nothing was", () => {
  assert.equal(thought("Read the ticket.\n**Spec axis** — round `2`"), "Spec axis — round 2");
  assert.equal(thought("- restoring the file"), "restoring the file");
  for (const nothing of ["", "\n\n  \n", undefined]) assert.equal(thought(nothing), null);
});

describe("the step row", () => {
  test("ticks what is behind the current phase and nothing ahead of it", () => {
    assert.match(progress({ letter: "D" }, plain), /✓claim {2}✓scope {2}✓build {2}▸ review {2}push {2}close {2}merge/);
    assert.match(progress({ letter: "D", ticketMs: 300_000 }, plain), /ticket 5:00$/);
    const unnamed = progress({ letter: "?" }, plain);
    assert.match(unnamed, /starting/);
    assert.doesNotMatch(unnamed, /[✓▸]/);
  });

  test("a window too narrow for every phase still names the current one and its place", () => {
    const t = theme(capabilities(term({ columns: 47 }), {}));
    const line = strip(progress({ letter: "D", ticketMs: 1000, round: { n: 2, of: 4 } }, t));
    assert.match(line, /▸ review 2 {2}4 of 7/);
    assert.ok(cols(line) <= t.width);
  });

  test("a finished phase carries its state, its name, its detail and its clock", () => {
    const cases: [object, RegExp][] = [
      [{ letter: "C", detail: "8 files", ms: 92_000 }, /✓ {2}build.*8 files.*1:32$/],
      [{ letter: "C", ms: 1, state: "failed" }, /✗ {2}build/],
      [{ letter: "D", ms: 1, state: "resumed" }, /↻ {2}review/],
      [{ letter: "A", ms: 0, state: "resumed" }, /↻ {2}start/],
      [{ letter: LAND, ms: 0 }, /merge/],
      [{ letter: LAND, ms: 0, state: "resumed" }, /↻ {2}settle/],
      [{ letter: "C", ms: 0, round: { n: 1, of: 2, fix: true } }, /fix 1 of 2/],
      [{ letter: "D", ms: 1000, round: { n: 3, of: 4 } }, /review 3 /],
      [{ letter: "?", ms: 1_000 }, /✓ {2}\?/],
    ];
    for (const [row, want] of cases) assert.match(strip(phaseRow(row as never, plain)), want, JSON.stringify(row));
  });
});

describe("activity", () => {
  test("the session's own sentence leads, with no more calls under it than there is room for", () => {
    const out = rows(activity(live, plain));
    assert.match(out[0], /Restoring and committing\..*4:20$/);
    assert.match(out[1], /Bash/);
    assert.equal(out.length, 1 + RECENT);
  });

  test("with nothing said it falls back to the newest call, never to a blank row", () => {
    assert.match(rows(activity({ ...live, said: null }, plain))[0], /Bash · run the loop suite/);
    assert.match(rows(activity({ said: null, recent: [], ms: 0, frame: 0 }, plain))[0], /working/);
  });

  test("the spinner turns with the frame, and a negative frame is still a frame", () => {
    const at = (frame: number) => activity({ ...live, frame }, plain)[3];
    assert.notEqual(at(0), at(1));
    assert.ok(SPIN.includes(at(-1)));
  });
});

describe("header", () => {
  test("a resumed ticket says resumed rather than showing a depth of zero", () => {
    const out = header({ ...ticket, queue: null }, plain);
    assert.match(out, /#1004/);
    assert.match(out, /resumed/);
    assert.doesNotMatch(out, /0 in queue/);
  });

  test("the number is the link, so the URL costs no row of its own", () => {
    const linked = theme(capabilities(term(), { WT_SESSION: "x" }));
    assert.match(header(ticket, linked), /\]8;;https:\/\/github\.com/);
    assert.doesNotMatch(strip(header(ticket, linked)), /https:\/\//);
  });

  test("a long title is cut and the tag sheds, rather than carrying the box past its own width", () => {
    for (let columns = 12; columns <= 60; columns++) {
      const t = theme(capabilities(term({ columns }), {}));
      for (const queue of [ticket.queue, null]) {
        const out = rows(strip(header({ ...ticket, title: "x".repeat(400), queue }, t)));
        assert.equal(out.length, 2, `${columns} columns gave ${out.length} rows`);
        for (const r of out) assert.ok(cols(r) <= t.width, `${cols(r)} cells in ${t.width} at ${columns}`);
      }
    }
  });
});

test("ahead says what is left to land from the medians, guesses none it lacks, and nothing at the merge", () => {
  const typical = { A: 60_000, B: 120_000, C: 600_000, D: 360_000, E: 60_000, F: 60_000, G: 480_000 };
  const [next, land] = ahead("C", typical, plain);
  assert.match(next, /review · ~6m/);
  assert.match(land, /~16m after build/);
  assert.doesNotMatch(ahead("C", { D: 360_000 }, plain)[1], /~/);
  assert.deepEqual([ahead("G", typical, plain), ahead("?", typical, plain)], [[], []]);
});

describe("runRecap", () => {
  const run = {
    startedAt: new Date(2026, 8, 20, 21, 40).getTime(),
    now: new Date(2026, 8, 21, 8, 44).getTime(),
    totals: { tickets: 3, landed: 2, parked: 1, cost: 40.5, ms: 0 },
    tickets: [
      { number: 1095, outcome: "landed" },
      { number: 1096, outcome: "parked", why: "review HOLD twice" },
      { number: 1214, outcome: "closed", why: "closed as done" },
    ],
    ciMs: 2 * 3_600_000,
    waitMs: 3_600_000,
  };
  const said = (over: object = {}) => runRecap({ ...run, ...over }, plain).join("\n");

  test("what needs the owner comes first, then where the time went", () => {
    const out = said();
    assert.match(out, /21:40 → 08:44 · 11:04:00/);
    assert.match(out, /needs you\n.*#1096\s+review HOLD twice/);
    assert.doesNotMatch(out, /#1095|#1214/, "a landed or closed ticket is not something that needs you");
    assert.match(out, /working 8:04:00 · CI 2:00:00 · waiting 1:00:00/);
    assert.doesNotMatch(said({ tickets: [] }), /needs you/);
  });

  test("the file's copy keeps UTC, the clock its title is written in", () => {
    assert.match(said({ startedAt: Date.UTC(2026, 8, 20, 21, 40), now: Date.UTC(2026, 8, 21, 8, 44), utc: true }), /21:40 → 08:44/);
  });

  test("a warning is said when its fact calls for one, and never from a fact nobody read", () => {
    const headroom = [
      { size: "size:S", most: 170, cap: 320, short: true },
      { size: "size:M", most: 90, cap: 505, short: false },
    ];
    assert.match(said({ headroom }), /size:S busiest 170, cap 320/);
    assert.doesNotMatch(said({ headroom }), /size:M/);
    assert.match(said({ launch: 0 }), /no open Launch tickets/);
    assert.match(said({ tickets: [], parity: { number: 1544, since: "2026-10-12T11:40:08Z" } }), /needs you\n.*2026-10-12 \(#1544\)/);
    for (const unread of [null, undefined]) assert.doesNotMatch(said({ launch: unread, parity: unread }), /Launch|parity|turn cap/);
    assert.doesNotMatch(said({ launch: 4 }), /Launch/);
  });
});

describe("keybar", () => {
  // Every letter the bar offers is pressed here, against the real handler, and has to do something.
  test("offers nothing the ticker does not bind", async () => {
    const dir = mkdtempSync(join(tmpdir(), "keybar-"));
    try {
      for (const [k, word] of KEYS) {
        const wrote: string[] = [];
        const out = { isTTY: true, columns: WIDTH + 1, rows: 40, getColorDepth: () => 1, write: (s: string) => wrote.push(s) };
        const tick = ticker(out as never, out as never, () => wrote.push("opened"), () => wrote.push("copied"), dir);
        tick.context({ number: 7, url: "https://x", log: "x.jsonl", branch: "agent/7-x", pr: "https://x/pr/1", session: "s" });
        tick.board({ recap: () => ["the run"] });
        if (k === "r") tick.start("C");
        else tick.wait("a hold", Date.now() + 60_000).woken.then(() => wrote.push("woken"));
        const before = wrote.length;
        tick.key(k);
        await Promise.resolve();
        const after = wrote.length;
        tick.stop();
        assert.ok(after > before, `"${word}" is offered on ${k}, which does nothing`);
        assert.ok(strip(help(plain).join("\n")).includes(`   ${k}  `), `${k} missing from help`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a key with nothing to act on is not offered, and a toggle, a pending answer or a stop is shown", () => {
    assert.match(keybar({ expanded: true }, plain), /e collapse/);
    assert.match(keybar({ expanded: false }, plain), /e expand/);
    const bare = keybar({}, plain);
    for (const word of ["park", "check now", "pr", "issue", "session", "copy"]) {
      assert.doesNotMatch(bare, new RegExp(`\\b${word}\\b`), `"${word}" offered with nothing to act on`);
    }
    assert.match(keybar({ offers: { pr: "u", waiting: {} } }, plain), /check now.*pr/);
    assert.match(keybar({ parking: "confirm" }, plain), /park this ticket\?.*y confirms/);
    assert.match(keybar({ stopping: true }, plain), /stopping after this/);
  });

  test("keys are dropped from the right rather than cut in half", () => {
    const narrow = theme(capabilities(term({ columns: 41 })));
    const line = strip(keybar({ stopping: true }, narrow));
    assert.ok(cols(line) <= narrow.width, `${cols(line)} cells in ${narrow.width}`);
    assert.doesNotMatch(line, /sto$|expan$/);
  });
});

test("the event stream takes the newest, and a take of zero still leaves a readable block", () => {
  const feed = [
    ...Array.from({ length: 40 }, (_, i) => ({ kind: "call" as const, name: "Bash", what: `step ${i}` })),
    { kind: "said" as const, text: "Worktree ready." },
  ];
  const out = stream(feed, { ms: 0, frame: 0, letter: "C" }, plain, 5);
  assert.match(out, /step 39/);
  assert.match(out, /Worktree ready/);
  assert.doesNotMatch(out, /step 30/);
  assert.ok(rows(stream(feed, { ms: 0, frame: 0, letter: "C" }, plain, 0)).length >= 3);
});

test("the running agents are counted, the one that moved last named, and none is nothing to say", () => {
  assert.equal(tasksDetail([]), null);
  assert.equal(tasksDetail([{ what: "Spec axis", tool: null }, { what: "Standards", tool: null }]), "2 agents · Standards");
  assert.match(tasksDetail([{ what: null, tool: "Agent" }])!, /^1 agent · /);
});

test("the queue recap shows both readings of a depth that moved, and an empty queue as empty", () => {
  const totals = { tickets: 3, landed: 2, parked: 1, ms: 3_600_000, cost: 51.05 };
  const out = recap(totals, { implement: 9, triage: 1, wayfinder: 0 }, { implement: 7, triage: 1, wayfinder: 0 }, plain);
  assert.match(out, /9→7 to implement/);
  assert.match(out, /1 to triage/);
  assert.match(recap(totals, { implement: 1, triage: 0, wayfinder: 0 }, { implement: 0, triage: 0, wayfinder: 0 }, plain), /queue\s+empty/);
});

describe("a ticket's closing line", () => {
  test("a landing carries its shape, an unread file count said as unknown and never as zero", () => {
    assert.match(closing(landed, plain), /#998.*23:44 · \$3\.90 · 132 turns · 9 files/s);
    assert.match(closing({ ...landed, files: null }, plain), /files unknown/);
    assert.doesNotMatch(closing({ ...landed, outcome: "closed", why: "closed as done" }, plain), /closed as done/);
  });

  test("a park carries its reason and its log, and an outcome with no glyph still prints a row", () => {
    const out = closing({ outcome: "parked", number: 1003, ms: 1, cost: 0, why: "needs device pixels", log: ".loop-logs/park.md" }, plain);
    assert.match(out, /parked.*needs device pixels.*\.loop-logs\/park\.md/s);
    assert.match(closing({ outcome: "surprised", number: 1, ms: 0, cost: 0, why: "x" }, plain), /#1/);
  });

  test("the report's row is one line, and a park's reason goes under it with no word cut", () => {
    assert.equal(rows(reportRow(reported, plain)).length, 1);
    assert.match(reportRow(reported, plain), /PR #1023.*51:44 {3}\$16\.76$/);
    const why = "the reviewer held it twice and this one needs device pixels rather than argument";
    const said = reportRow({ ...reported, outcome: "parked", pr: null, why }, plain).split(/\s+/);
    for (const word of why.split(" ")) assert.ok(said.includes(word), `"${word}" was dropped`);
  });
});

test("a notice wraps under its row instead of being cut, and keeps its own line breaks", () => {
  const out = notice("checkout", `package-lock.json differs from the last install, but agent-1085 is live — not reinstalling:\n M CLAUDE.md`, plain);
  assert.doesNotMatch(out, /…/);
  assert.match(out.replace(/\s+/g, " "), /not reinstalling: M CLAUDE\.md/);
  assert.match(rows(out).at(-1)!, /M CLAUDE\.md/);
  assert.match(rows(out)[0], /^ {3}! {2}checkout .*[^\d]$/, "a row with nothing to time shows no clock");
});

test("the title names the ticket, its step and its time", () => {
  assert.equal(stepTitle({ number: 7, letter: "C", ticketMs: 65_000 }), "#7 ▸ build · 1:05");
  assert.equal(stepTitle({ number: 7, letter: "C", waitMs: 60_000 }), "#7 ▸ waiting · 1:00 left");
});

test("a CI line names the first red job over whatever is still running", () => {
  const at = (running: string | null, failed: string | null) => ciLine(9, { done: 3, total: 5, running, failed });
  assert.deepEqual([at("e2e", null), at("e2e", "lint"), at(null, null)].map((l) => l.split(" · ").at(-1)), ["e2e running", "lint failed", "queued"]);
});

test("the bell rings at a terminal and nowhere else, and a closed pipe is not worth an exception", () => {
  let rung = 0;
  bell({ isTTY: true, write: () => (rung += 1) } as never);
  bell({ isTTY: false, write: () => (rung += 1) } as never);
  bell(undefined as never);
  assert.equal(rung, 1);
  const broken = () => {
    throw new Error("EPIPE");
  };
  assert.doesNotThrow(() => bell({ isTTY: true, write: broken } as never));
});

// A row one cell too wide wraps, and a wrapped row puts the next carriage return on the wrong line,
// which takes the whole redraw with it.
describe("every block fits the width it was given", () => {
  const typical = { B: 120_000, C: 600_000, D: 360_000, E: 60_000, F: 60_000, G: 480_000 };
  const feed = [{ kind: "call" as const, name: "Agent", what: "Standards review of the diff" }];

  for (const [name, caps] of [
    ["a pipe", capabilities({ isTTY: false } as never, {})],
    ["256 colours", capabilities(term(), {})],
    ["the narrowest board", capabilities(term({ columns: MIN_WIDTH + 1 }), {})],
    ["links", capabilities(term(), { WT_SESSION: "x" })],
  ] as const) {
    test(name, () => {
      const t = theme(caps);
      const blocks = [
        header(ticket, t),
        phaseRow({ letter: "B", detail: "8 files · blocker #891 merged", ms: 92_000 }, t),
        progress({ letter: "C" }, t),
        ...ahead("A", typical, t),
        activity(live, t),
        activity({ ...live, said: ciLine(1162, { done: 11, total: 14, running: "Browser tests (shard 3 of 4)", failed: null }) }, t),
        stream(feed, { ms: 1, frame: 0, letter: "D" }, t),
        keybar({ expanded: true, stopping: true }, t),
        keybar({ parking: "confirm" }, t),
        help(t).join("\n"),
        stepRow({ label: "waiting", detail: "usage resets 14:00 · 1:12:04 left", state: "skipped" }, t),
        notice("checkout", `${"x".repeat(90)} and some words after it`, t),
        closing(landed, t),
        reportRow(reported, t),
      ];
      for (const line of blocks.flatMap((block) => rows(strip(block)))) {
        assert.ok(cols(line) <= t.width, `${cols(line)} cells in ${t.width}: ${JSON.stringify(line)}`);
      }
      if (!caps.colour) assert.ok(!blocks.join("\n").includes(ESC), "an escape reached a non-terminal");
    });
  }
});
