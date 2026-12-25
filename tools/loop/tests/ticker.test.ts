// tools/loop/tests/ticker.test.ts
import { test, describe, type TestContext } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ticker } from "../loop-screen.mjs";

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const ERASE = `${ESC}[2K`;
/** The redraw interval, as queue-loop.mjs sets it. */
const REDRAW_MS = 120;
const HIDE = `${ESC}[?25l`;
const SHOW = `${ESC}[?25h`;

const fake = (isTTY = true, columns: number | undefined = 80, rows = 40) => {
  const wrote: string[] = [];
  return { isTTY, columns, rows, getColorDepth: () => 8, write: (s: string) => Boolean(wrote.push(s)), wrote };
};
const all = (out: { wrote: string[] }) => out.wrote.join("");
/** Everything a terminal would not show: CSI and OSC sequences, and the carriage returns. */
const visible = (s: string) =>
  s
    .replace(new RegExp(`${ESC}\\]8;;[^${BEL}]*${BEL}`, "g"), "")
    .replace(new RegExp(`${ESC}\\[[0-9;?]*[a-zA-Z]`, "g"), "")
    .replace(/\r/g, "");
const last = (out: { wrote: string[] }) => visible(out.wrote.at(-1) ?? "");

/** How many rows a write moves the cursor down: one per separator, none for the trailing `\r`. */
const down = (s: string) => (s.match(/\r\n/g) ?? []).length;
const up = (s: string) =>
  [...s.matchAll(new RegExp(`${ESC}\\[([0-9]+)A`, "g"))].reduce((n, m) => n + Number(m[1]), 0);

/** A board on a fake terminal and a mocked clock, over a run directory of its own. */
const board = (t: TestContext, out = fake()) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"] });
  const err = fake(out.isTTY);
  const dir = mkdtempSync(join(tmpdir(), "ticker-"));
  const opened: string[] = [];
  const copied: string[] = [];
  const tick = ticker(out as never, err as never, (x: string) => opened.push(x), (x: string) => copied.push(x), dir);
  t.after(() => {
    tick.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  return { out, err, dir, tick, opened, copied, on: (file: string) => existsSync(join(dir, file)) };
};

describe("ticker", () => {
  test("a phase opens as a block and closes as one finished row, in the state the caller gives it", (t) => {
    const { out, tick } = board(t);
    tick.start("C");
    assert.match(visible(all(out)), /build/, "the open phase is on screen");
    tick.close();
    assert.match(visible(all(out)), /✓ {2}build/);
    tick.start("D");
    tick.close("failed");
    assert.match(visible(all(out)), /✗ {2}review/);
    assert.ok(!all(out).includes(BEL), "a board with no ticket on it wrote a title");
  });

  // `[2K` clears the whole row the cursor sits on, so a row written and then erased is a row that
  // was never on screen; and an erase in a write of its own is a blank a person sees as flicker.
  test("every row is erased before its text, in the same write", (t) => {
    const { out, tick } = board(t);
    tick.start("C");
    tick.said("building");
    t.mock.timers.tick(1_200);
    for (const chunk of out.wrote) {
      if (chunk.includes(ERASE)) assert.ok(chunk.length > ERASE.length, `erase alone: ${JSON.stringify(chunk)}`);
      for (const row of chunk.split("\r\n")) {
        const text = visible(row.slice(0, Math.max(0, row.indexOf(ERASE)))).trim();
        assert.equal(text, "", `text written before its own erase: ${JSON.stringify(row)}`);
      }
    }
  });

  // Raw mode turns off the translation that would otherwise supply the carriage return, and
  // without it every row starts one indent further right than the last.
  test("every newline has its carriage return, whichever way the line reached the terminal", (t) => {
    const { out, err, tick } = board(t);
    tick.start("C");
    tick.say("picking");
    tick.said("building");
    tick.warn("a warning");
    tick.close();
    for (const chunk of [...out.wrote, ...err.wrote]) {
      assert.ok(!chunk.replaceAll("\r\n", "").includes("\n"), `a bare newline in ${JSON.stringify(chunk)}`);
    }
  });

  // `[<n>A` counts rows. A frame that ends lower than it began walks down the screen one row a
  // frame until the whole terminal is phase lines.
  test("a frame moves the cursor down only by what the block grew", (t) => {
    const { out, tick } = board(t);
    tick.start("C");
    const first = down(out.wrote.at(-1) ?? "");
    out.wrote.length = 0;
    for (let i = 0; i < 20; i += 1) {
      t.mock.timers.tick(140);
      tick.call("Bash", `step ${i}`);
    }
    const drift = out.wrote.reduce((n, chunk) => n + down(chunk) - up(chunk), 0);
    assert.equal(drift, down(out.wrote.at(-1) ?? "") - first, "the block walked down the screen a row at a time");
  });

  // A block that scrolls the terminal as it is drawn moves its own origin out from under the
  // next frame, and every frame after it erases the wrong rows.
  test("the block never grows taller than the window, collapsed or expanded", (t) => {
    t.mock.timers.enable({ apis: ["setInterval", "Date"] });
    for (const rows of [6, 9, 12, 40]) {
      for (const expand of [false, true]) {
        const out = fake(true, 80, rows);
        const tick = ticker(out as never);
        tick.start("C");
        if (expand) tick.key("e");
        for (let i = 0; i < 60; i += 1) tick.call("Bash", `step ${i}`);
        tick.said("a sentence the session wrote");
        assert.ok(down(out.wrote.at(-1) ?? "") < rows, `${expand ? "expanded" : "collapsed"} block filled a ${rows}-row window`);
      }
    }
  });

  // Every row is budgeted to land at exactly the board's width, so a board wider than the window
  // wraps every row it draws and the cursor arithmetic never recovers. Below the width the layout
  // needs, there is no block to draw — only the append-only stream.
  test("a window too narrow to lay a row out in gets no block at all", (t) => {
    const { out, tick } = board(t, fake(true, 24));
    tick.start("C");
    tick.said("building");
    t.mock.timers.tick(1_000);
    tick.close();
    assert.ok(!all(out).includes(ERASE), "a 24-column window was drawn into");
    assert.equal(up(all(out)), 0, "the cursor was walked back up a window with no block in it");
    assert.match(visible(all(out)), /✓ {2}build/, "and the permanent record is still printed");
  });

  // Eight identical repaints a second is eight chances to tear, and the block only moves when the
  // spinner turns or a second ticks.
  test("a redraw with nothing to change writes nothing", (t) => {
    const { out, tick } = board(t);
    tick.start("C");
    // Said twice, not skipped twice: an empty string returns before `draw()` is even reached.
    tick.said("building");
    const after = out.wrote.length;
    tick.said("building");
    tick.key("z");
    assert.equal(out.wrote.length, after, "an unchanged block must not be repainted");
    t.mock.timers.tick(REDRAW_MS - 1);
    assert.equal(out.wrote.length, after, "a sub-frame tick repainted an identical block");
    t.mock.timers.tick(REDRAW_MS);
    assert.ok(out.wrote.length > after, "the spinner stopped turning");
  });

  // An interval that outlives the run holds the event loop open, and a cursor left hidden outlives it too.
  test("closing or stopping ends the redraw and gives the cursor back, and stopping twice is safe", (t) => {
    const { out, tick } = board(t);
    const quiet = (how: string) => {
      assert.ok(all(out).lastIndexOf(SHOW) > all(out).lastIndexOf(HIDE), `${how} left the cursor hidden`);
      const after = out.wrote.length;
      t.mock.timers.tick(5_000);
      assert.equal(out.wrote.length, after, `${how} left the redraw running`);
    };
    tick.start("C");
    assert.ok(all(out).includes(HIDE), "the spinner must not blink a cursor at its own tail");
    tick.close();
    quiet("close");
    tick.start("D");
    tick.stop();
    quiet("stop");
    const after = out.wrote.length;
    tick.stop();
    tick.close();
    assert.equal(out.wrote.length, after);
  });

  test("a line printed while a phase is open takes the block down in its own write, and the block comes back under it", (t) => {
    const { out, tick } = board(t);
    tick.start("C");
    tick.say("something happened");
    const said = out.wrote.find((w) => w.includes("something happened")) ?? "";
    assert.ok(said.includes(ERASE) && said.indexOf("something happened") > said.lastIndexOf(ERASE), JSON.stringify(said));
    assert.match(visible(all(out)).split("something happened\n")[1] ?? "", /build/);
  });

  // The child's stderr is the highest-volume writer there is. It goes to stderr, so the erase has
  // to go out on the stream that owns the rows.
  test("a warning erases the block and goes to stderr, ending its line whether or not it said to", (t) => {
    const { out, err, tick } = board(t);
    tick.start("C");
    out.wrote.length = 0;
    tick.warn("a warning");
    assert.ok(!all(out).includes("a warning"), "a warning must not reach stdout");
    assert.ok(all(out).includes(ERASE), "warn() must take the block down before printing");
    assert.match(last(out), /build/, "and redraw it after");
    tick.warn("already has one\n");
    assert.equal(all(err), "a warning\r\nalready has one\r\n");
  });

  // Two intervals drawing two different phases into one block reads as the spinner flipping phases.
  test("starting a phase closes the one before it, and leaves only its own timer drawing", (t) => {
    const { out, tick } = board(t);
    tick.start("C");
    tick.start("D");
    assert.match(visible(all(out)), /✓ {2}build/);
    out.wrote.length = 0;
    t.mock.timers.tick(1_200);
    const drawn = visible(all(out));
    assert.ok(drawn.includes("review"), "the open phase must still be drawing");
    assert.doesNotMatch(drawn, /build {2}[0-9]/, "the closed phase's timer is still running");
  });

  // Piped to a file or a CI log, cursor control is line noise.
  test("not a terminal means no cursor control at all", (t) => {
    const { out, err, tick } = board(t, fake(false));
    tick.start("C");
    tick.call("Bash", "git push");
    t.mock.timers.tick(5_000);
    tick.say("hello");
    tick.warn("a warning");
    tick.close();
    assert.doesNotMatch(all(out) + all(err), new RegExp(`[${ESC}\r]`));
    assert.match(all(out), /hello\n/);
    assert.match(all(out), /✓ {2}build/);
    assert.equal(all(err), "a warning\n");
  });

  // A row wider than the terminal wraps, and a carriage return then lands at the start of the last
  // visual row — the erase misses every row above it and the screen fills with fragments.
  test("no row exceeds the terminal's width, even one resized mid-run, and the clock is never what is cut", (t) => {
    t.mock.timers.enable({ apis: ["setInterval", "Date"] });
    const fits = (chunks: string[], columns: number) => {
      for (const row of chunks.flatMap((chunk) => visible(chunk).split("\n"))) {
        assert.ok([...row].length < columns, `wrote ${[...row].length} columns into a ${columns}-column terminal`);
      }
    };
    for (const columns of [44, 60, 80, 200]) {
      const out = fake(true, columns);
      const tick = ticker(out as never);
      tick.start("C");
      tick.said("x".repeat(300));
      tick.call("Bash", "y".repeat(300));
      t.mock.timers.tick(252_000);
      fits(out.wrote, columns);
      assert.match(last(out), /4:12/);
      out.columns = 42;
      t.mock.timers.tick(140);
      fits(out.wrote.slice(-1), 42);
      assert.ok(tick.theme.width < 42, "the painter kept the width the terminal used to have");
      tick.stop();
    }
    const unsized = fake(true, undefined);
    ticker(unsized as never).start("C");
    assert.ok(unsized.wrote.length > 0, "a terminal that reports no width is assumed to be wide enough");
  });
});

describe("keys", () => {
  test("e swaps the summary for the stream, and back", (t) => {
    const { out, tick } = board(t);
    tick.start("C");
    tick.call("Bash", "run the loop suite");
    assert.doesNotMatch(last(out), /events/);
    tick.key("e");
    assert.match(last(out), /events/, "e did not expand anything");
    tick.key("e");
    assert.doesNotMatch(last(out), /events/, "e did not collapse again");
  });

  // The key and the shell have to agree, and a stop asked for here has to survive this process
  // dying before it acts on it — which is exactly what the file is for.
  test("s writes the stop file and says so, and pressing it again takes it back", (t) => {
    const { out, tick, on } = board(t);
    tick.start("C");
    tick.key("s");
    assert.ok(on(".loop-stop"), "s did not ask for a stop");
    assert.match(last(out), /stopping after this/);
    tick.key("s");
    assert.ok(!on(".loop-stop"), "s did not take the stop back");
  });

  test("a stop file already on disk is reported as pending, not offered afresh", (t) => {
    const { out, dir, tick } = board(t);
    writeFileSync(join(dir, ".loop-stop"), "by hand\n");
    tick.context({});
    tick.start("C");
    assert.match(last(out), /stopping after this/);
  });

  // The loop reads the stop with `existsSync`, so the disk is the only thing that decides. A
  // directory where the file should be: both the write and the removal fail, and it is still a stop.
  test("s reports the disk, not the press", (t) => {
    const { out, dir, tick, on } = board(t);
    mkdirSync(join(dir, ".loop-stop"));
    tick.start("C");
    tick.key("s");
    tick.key("s");
    assert.ok(on(".loop-stop"), "the fixture stopped being a stop");
    assert.match(last(out), /stopping after this/, "the bar took the stop back while the loop will still stop");
  });

  test("k asks first, and only y parks", (t) => {
    const { out, dir, tick, on } = board(t);
    tick.context({ number: 1142 });
    tick.start("C");
    tick.key("k");
    assert.match(last(out), /park this ticket\?/);
    tick.key("e");
    assert.ok(!on(".loop-park"), "a stray key parked the ticket");
    tick.key("k");
    tick.key("y");
    assert.equal(readFileSync(join(dir, ".loop-park"), "utf8").trim(), "1142");
    assert.match(last(out), /parking after this/);
    tick.key("k");
    assert.ok(!on(".loop-park"), "k did not take the park back");
  });

  test("o, l, t and c act on what the ticket was given, and on nothing before it was named", (t) => {
    const { out, tick, opened, copied } = board(t);
    tick.start("C");
    tick.key("oltc");
    assert.deepEqual([opened, copied], [[], []]);
    tick.context({ number: 7, url: "https://x/1004", log: "l.jsonl", branch: "agent/7-x" });
    tick.set({ session: "abc" });
    // One chunk, four presses: raw flowing mode delivers whatever arrived in one read.
    tick.key("oltc");
    assert.deepEqual(opened, ["https://x/1004", "l.jsonl"]);
    assert.deepEqual(copied, ["claude --resume abc --fork-session", "agent/7-x\nl.jsonl"]);
    assert.match(visible(all(out)), /copied/);
  });

  test("a ticket's pull request stays on p across its next session, and not onto the next ticket", (t) => {
    const { tick, opened } = board(t);
    tick.start("C");
    tick.context({ number: 7 });
    tick.set({ pr: "https://x/pull/9" });
    tick.context({ number: 7 });
    tick.key("p");
    tick.context({ number: 8 });
    tick.key("p");
    assert.deepEqual(opened, ["https://x/pull/9"]);
  });

  test("w ends a wait early, and the wait counts down in the title", async (t) => {
    const { out, tick } = board(t);
    tick.context({ number: 7 });
    const { woken } = tick.wait("usage resets 14:00", Date.now() + 60 * 60_000);
    assert.match(all(out), new RegExp(`${ESC}\\]0;#7 ▸ waiting · [^${BEL}]*left`));
    let done = false;
    woken.then(() => (done = true));
    tick.key("w");
    await Promise.resolve();
    assert.ok(done, "w did not wake the wait");
    tick.stop();
    assert.ok(all(out).includes(`${ESC}]0;${BEL}`), "the title was not cleared");
  });

  test("a wait says what runs next and shows the run so far, and one taller than the window keeps its key bar", (t) => {
    const { out, tick } = board(t, fake(true, 80, 24));
    tick.context({ number: 7 });
    tick.board({ recap: () => Array.from({ length: 30 }, (_, i) => `recap row ${i}`) });
    tick.wait("usage resets 14:00", Date.now() + 60_000, "#7 resumes from its worktree");
    tick.key("r");
    const frame = last(out);
    for (const shown of [/waiting/, /then\s+#7 resumes from its worktree/, /recap row 0/, /check now/]) assert.match(frame, shown);
    assert.doesNotMatch(frame, /\br run\b/, "r offered over a countdown it would hide");
  });

  test("r swaps the board for the run's recap and back, and the step row has what comes next", (t) => {
    const { out, tick } = board(t);
    tick.board({ recap: () => ["run so far"], typical: { D: 360_000 } });
    tick.start("C");
    assert.match(last(out), /next\s+review/);
    assert.doesNotMatch(last(out), /run so far/);
    tick.key("r");
    assert.match(last(out), /run so far/);
    tick.key("r");
    assert.match(last(out), /next\s+review/);
  });

  // `process.kill(process.pid, "SIGINT")` does not raise a signal on win32 — libuv terminates
  // the process outright, so neither the SIGINT handler nor the exit handler runs, the ticket
  // keeps its in-progress label and the session stays attached to the worktree.
  test("^C anywhere in a chunk runs the handlers a real signal would", (t) => {
    const { tick } = board(t);
    let caught = 0;
    const onInt = () => {
      caught += 1;
    };
    process.on("SIGINT", onInt);
    try {
      tick.start("C");
      tick.key(`x${String.fromCharCode(3)}`);
      assert.equal(caught, 1, "the interrupt did not reach the process's own handlers");
    } finally {
      process.off("SIGINT", onInt);
    }
  });
});

test("a key whose opener is missing does not take the run down with it", () => {
  const screen = new URL("../loop-screen.mjs", import.meta.url).href;
  const script = `const { openExternally } = await import(${JSON.stringify(screen)}); openExternally("https://example.com"); setTimeout(() => {}, 300);`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, PATH: "" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
