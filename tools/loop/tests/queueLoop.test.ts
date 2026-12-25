// tools/loop/tests/queueLoop.test.ts
//
// The parts `runOnce` and `main` are built from: the spawn, a session's run, the board's lines, the
// shared checkout, the park and the pull request a ticket owns.
import { test, describe, after, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { act, clockAt, closing, header, LAND, note, PLAIN, recap, stepRow, tasksDetail, thought } from "../loop-render.mjs";
import { closePhase, readLine, reduceSession, sessionStart } from "../loop-stream.mjs";
import { ticker } from "../loop-screen.mjs";
import { holdFor } from "../queue-loop.mjs";
import { fakeTracker, ghTracker, pushedPr, repark } from "../tracker.mjs";
import { ROOT } from "../paths.mjs";
import { settle } from "../settle.mjs";
import { contextFor, queueLoopArgs, runTicket } from "../loop-session.mjs";
import { screenEvents, sessionView, ticketFacts } from "../loop-board.mjs";
import { syncCheckout, reinstall, loopSha, workspacePort } from "../workspace.mjs";
import { park } from "../park.mjs";
import { BASH_DEFAULT_TIMEOUT_MS, CHECK_BASH_TIMEOUT_MS, LIMITS, SESSION_POLICY, STALL_MS } from "../limits.mjs";
import { decide } from "../decide.mjs";
import { ticketTally } from "../loop-logs.mjs";

const { CONTEXT_BY_SIZE, CONTEXT_DEFAULT, MODEL_BY_PHASE, TURNS_BY_SIZE, TURNS_DEFAULT } = SESSION_POLICY;

describe("queueLoopArgs", () => {
  const args = queueLoopArgs(956);
  const flag = (name: string, from = args) => {
    const at = from.indexOf(name);
    assert.notEqual(at, -1, `${name} is not passed`);
    return from[at + 1];
  };
  const turns = (size: string | null) => Number(flag("--max-turns", queueLoopArgs(1, size)));
  const settings = () => JSON.parse(readFileSync(flag("--settings"), "utf8"));
  const read = (file: string) => readFileSync(path.join(import.meta.dirname, "../../..", file), "utf8");

  // The supervisor picked a ticket and then spawned a bare `/queue`, so the session picked again:
  // #70 was reported landed with 34 files while the session resumed #955.
  test("runs /queue on its ticket unattended, on the project's settings and never the owner's", () => {
    assert.equal(flag("-p"), "/queue 956");
    assert.equal(flag("--permission-mode"), "auto");
    assert.equal(flag("--output-format"), "stream-json");
    assert.equal(flag("--setting-sources"), "project", "without it the owner's ~/.claude and the checkout's local settings ride in every session");
    assert.match(flag("--settings"), /[\\/]tools[\\/]loop[\\/]loop-settings\.json$/);
    assert.ok(Number(flag("--max-budget-usd")) > 0);
    assert.ok(args.includes("--strict-mcp-config"), "an MCP server could stall an empty run");
    assert.ok(args.includes("--verbose"), "stream-json in print mode is refused without --verbose");
    assert.ok(args.includes("--include-hook-events"), "a guard's firing is otherwise invisible in the stream log");
    assert.ok(args.includes("--exclude-dynamic-system-prompt-sections"), "what varies between processes sits ahead of the cached prefix");
  });

  test("a session declares through a schema with exactly the fields the supervisor reads, every control field stated", () => {
    const text = flag("--json-schema");
    const schema = JSON.parse(text);
    const ended = readLine(JSON.stringify({ type: "result", subtype: "success", structured_output: { ticket: 1 } }));
    assert.deepEqual(Object.keys(schema.properties).sort(), Object.keys((ended as any).declared).sort());
    assert.ok(!text.includes("\n"), "one argument, one line");
    for (const field of ["handoff", "stoodDown"]) assert.ok(schema.required.includes(field), field);
    assert.ok(schema.properties.handoff.enum.includes(null), "no handoff must be sayable");
    assert.equal(schema.properties.stoodDown.type, "boolean");
  });

  test("the plugins a spawn turns off are ones nothing the loop reads asks for", () => {
    const off = Object.entries(settings().enabledPlugins).filter(([, on]) => on === false).map(([k]) => k.split("@")[0]);
    assert.ok(off.length > 0);
    const routes = [...read(".claude/commands/queue.md").matchAll(/runs `\/([a-z-]+)`/g)].map((m) => `.claude/commands/${m[1]}.md`);
    assert.ok(routes.length >= 2, "queue.md's routes were not found");
    for (const file of [".claude/commands/queue.md", ...routes, "docs/agents/RULES.md", "CLAUDE.md"]) {
      for (const name of off) assert.ok(!read(file).includes(`${name}:`), `${file} names a skill of ${name}, which the spawn turns off`);
    }
  });

  test("every plugin queue.md sends a session to is one the spawn turns on", () => {
    const { scripts } = JSON.parse(read("package.json"));
    const refs = [...read(".claude/commands/queue.md").matchAll(/`(([a-z-]+):[a-z-]+)`/g)].filter((m) => !(m[1] in scripts));
    const named = new Set(refs.map((m) => m[2]));
    assert.ok(named.has("mattpocock-skills"), "queue.md's skill references were not found");
    for (const plugin of named) {
      const on = Object.entries(settings().enabledPlugins).filter(([k, v]) => k.startsWith(`${plugin}@`) && v === true);
      assert.equal(on.length, 1, `queue.md names ${plugin}, which loop-settings.json does not turn on`);
    }
  });

  test("each phase is spawned on the model and at the effort planned for it, one with no phase as A", () => {
    const at = (phase: string | null) => [flag("--model", queueLoopArgs(1, "size:S", phase)), flag("--effort", queueLoopArgs(1, "size:S", phase))];
    assert.deepEqual([null, "A", "C", "D", "E", "F"].map(at), [
      ["opus", "medium"], ["opus", "medium"], ["opus", "high"], ["opus", "high"], ["sonnet", "medium"], ["sonnet", "medium"],
    ]);
  });

  test("turns are bounded by size, an unlabelled ticket's too, and reach the size's context ceiling", () => {
    for (const size of ["size:XS", "size:S", "size:M", "size:L", "size:XL"]) {
      assert.ok((TURNS_BY_SIZE as Record<string, number>)[size] > 0, `${size} has no turn bound`);
      assert.equal(turns(size), (TURNS_BY_SIZE as Record<string, number>)[size]);
    }
    assert.ok(turns("size:L") > turns("size:S"));
    assert.equal(turns(null), TURNS_DEFAULT);
    assert.ok(Number.isInteger(TURNS_DEFAULT) && TURNS_DEFAULT > 0);
    // 1.26 turns per k of context above the 34k start: the busiest healthy process at 200k; x1.5 headroom.
    for (const size of Object.keys(CONTEXT_BY_SIZE)) {
      assert.ok(turns(size) >= (1.5 * 1.26 * (contextFor(size) - 34_000)) / 1000, size);
    }
  });
});

describe("syncCheckout", () => {
  test("the reinstall captures npm's output rather than printing it over the board", () => {
    const calls: unknown[][] = [];
    reinstall((...args: unknown[]) => String(calls.push(args)), "/repo");
    assert.deepEqual(calls, [["npm", ["ci", "--no-audit", "--no-fund"], { cwd: "/repo" }]], "no stdio option: sh pipes by default");
  });

  const fake = (answers: Record<string, string>, fails?: string) => {
    const calls: string[][] = [];
    const git = (...args: string[]) => {
      calls.push(args);
      if (fails && args[0] === fails) throw new Error(`fatal: ${fails} refused`);
      const key = args.join(" ");
      for (const [k, v] of Object.entries(answers)) if (key.startsWith(k)) return v;
      return "";
    };
    return { git, calls };
  };
  const clean = { "rev-parse --abbrev-ref": "main", "status --porcelain": "" };
  type Stamp = { lockfile: number; installed: number | null; stored: string; peers: string[]; drifted: boolean };
  /** A sync of a clean main whose install reads as `over`: installed after its lockfile unless told otherwise. */
  const syncing = (over: Partial<Stamp> = {}, { pinned, install = mock.fn((): string => "") }: { pinned?: number; install?: ReturnType<typeof mock.fn> } = {}) => {
    const { lockfile, installed, peers, drifted } = { lockfile: 1, installed: 2, peers: [], drifted: false, ...over };
    const writes: string[] = [];
    const said: string[] = [];
    let stored = over.stored ?? null;
    const stamp = {
      lockfile: () => lockfile,
      installed: () => installed,
      stored: () => stored,
      write: (h: string) => void writes.push((stored = h)),
      peers: () => peers,
      drifted: () => drifted,
    };
    const { git, calls } = fake(clean);
    const sync = () => syncCheckout(git, (m: string) => said.push(m), install as never, { stamp, pinned } as never);
    return { ok: sync(), sync, calls, writes, said, installs: () => install.mock.calls.length };
  };

  test("a clean main fast-forwards, reinstalls nothing and says nothing", () => {
    const { ok, calls, said, installs } = syncing();
    assert.deepEqual([ok, installs(), said], [true, 0, []]);
    assert.ok(calls.some((c) => c[0] === "fetch") && calls.some((c) => c[0] === "merge"));
  });

  test("reinstalls for a newer lockfile, a missing install or drift, unless a peer's worktree is live", () => {
    const cases: [string, Partial<Stamp>, number][] = [
      ["a lockfile newer than the install", { lockfile: 3 }, 1],
      ["no install at all", { lockfile: 3, installed: null }, 1],
      ["a newer lockfile under a live peer", { lockfile: 3, peers: ["agent-999"] }, 0],
      ["a newer lockfile under the pinned ticket's own worktree", { lockfile: 3, peers: ["agent-123"] }, 1],
      ["drift", { drifted: true }, 1],
      ["drift under a live peer", { drifted: true, peers: ["agent-7"] }, 0],
      ["drift already reinstalled for this lockfile", { drifted: true, stored: "1" }, 0],
      ["drift marked for an older lockfile", { lockfile: 3, installed: 4, stored: "1", drifted: true }, 1],
    ];
    for (const [name, over, installs] of cases) {
      const r = syncing(over, { pinned: 123 });
      assert.deepEqual([r.ok, r.installs()], [true, installs], name);
      if (over.peers && !installs) {
        assert.deepEqual(r.writes, [], `${name}: a mark now would skip the retry`);
        assert.match(r.said.join("\n"), new RegExp(over.peers[0]), name);
      }
    }
  });

  test("drift with an unchanged lockfile reinstalls once for that lockfile, then holds", () => {
    const { sync, installs, writes, said } = syncing({ drifted: true });
    assert.deepEqual([sync(), sync()], [true, true]);
    assert.deepEqual([installs(), writes], [1, ["1"]]);
    assert.match(said.join("\n"), /drifted/);
  });

  test("a drift reinstall that fails leaves no mark", () => {
    const install = mock.fn(() => {
      throw new Error("npm ci failed");
    });
    const { ok, writes } = syncing({ drifted: true }, { install });
    assert.deepEqual([ok, writes], [false, []]);
  });

  test("refuses, saying why and touching nothing, a checkout that is not its to move", () => {
    const cases: [string, Record<string, string>, string | undefined, RegExp[], string[]][] = [
      ["an uncommitted protocol edit on main", { ...clean, "status --porcelain": " M tools/loop/queue-loop.mjs\n M .claude/commands/queue.md" }, undefined, [/tools\/loop\/queue-loop\.mjs/, /queue\.md/], ["merge"]],
      ["a foreign branch with its own commits", { ...clean, "rev-parse --abbrev-ref": "fix/loop-rate-limit-wait", "rev-list --count": "2" }, undefined, [/fix\/loop-rate-limit-wait is checked out with 2 commit/], ["checkout", "merge"]],
      ["a detached head", { ...clean, "rev-parse --abbrev-ref": "HEAD" }, undefined, [/detached/], ["checkout", "merge"]],
      ["a fast-forward git refuses", clean, "merge", [/cannot fast-forward main/], ["checkout"]],
    ];
    for (const [name, answers, fails, why, never] of cases) {
      const said: string[] = [];
      const { git, calls } = fake(answers, fails);
      assert.equal(syncCheckout(git, (m: string) => said.push(m)), false, name);
      for (const re of why) assert.match(said.join("\n"), re, name);
      assert.deepEqual(calls.filter((c) => never.includes(c[0])), [], name);
    }
  });

  test("a leftover branch with nothing of its own is repaired, which is what this is for", () => {
    const { git, calls } = fake({ ...clean, "rev-parse --abbrev-ref": "agent/900-old", "rev-list --count": "0" });
    const stamp = { lockfile: () => 1, installed: () => 2, stored: () => null, write: () => {}, peers: () => [], drifted: () => false };
    assert.equal(syncCheckout(git, () => {}, undefined, { stamp } as never), true);
    assert.ok(calls.some((c) => c[0] === "checkout" && c[1] === "main"));
  });
});

// Its own directory, deleted after: `runTicket` appends a real stream to `<dir>/<n>.jsonl`, and the
// fixtures use live ticket numbers — so the suite was appending to the loop's own logs, every run.
const SCRATCH = path.join("tests", ".scratch-loop");

describe("runTicket", () => {
  after(() => rmSync(SCRATCH, { recursive: true, force: true }));

  /** `runSession` with no child: the lines go through the real reducer, then it exits with `status`. */
  const replay = (lines: string[], status: number | "stalled" = 0) => async (_argv: string[], o: any) => {
    let state = sessionStart(o.at, Date.now());
    for (const line of lines) {
      const next = reduceSession(state, line, { now: Date.now(), at: o.at, planned: o.planned });
      state = next.state;
      o.onState(state, next.effects);
    }
    return { status, state: closePhase(state, Date.now()), stderr: "", started: new Date().toISOString(), ms: 0, asleepMs: 0 };
  };
  const phase = (letter: string) =>
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: `PHASE ${letter}` }] } });
  const init = (model: string) => JSON.stringify({ type: "system", subtype: "init", session_id: "s", model });
  const result = (over: object = {}) =>
    JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: false,
      total_cost_usd: 1.82,
      num_turns: 41,
      duration_ms: 1000,
      usage: { cache_creation_input_tokens: 10, cache_read_input_tokens: 20 },
      ...over,
    });
  const RESULT = result();
  const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8").trim().split("\n");

  /** A real ticker over a non-TTY stream: the lines the run would print, with no cursor control. */
  const sink = () => {
    const said: string[] = [];
    const out = { isTTY: false, write: (s: string) => said.push(s.trimEnd()) };
    return { said, screen: ticker(out as never, out as never) };
  };
  const opts = (extra: object = {}) => ({
    number: 953,
    queue: { implement: 1, triage: 0, wayfinder: 0 },
    screen: sink().screen,
    facts: () => ({ title: "Rate limiter factory", url: "u", size: "size:S" }),
    dir: SCRATCH,
    ...extra,
  });
  /** What `runTicket` handed the session it spawned. */
  const handed = async (extra: object = {}) => {
    const seen = { args: [] as string[], env: {} as Record<string, string>, planned: "", log: "" };
    await runTicket((async (args: string[], o: any) => (Object.assign(seen, { args, env: o.env, planned: o.planned, log: o.log }), replay([RESULT])(args, o))) as never, opts(extra));
    return seen;
  };
  /** What a session's lines put on the board. */
  const drawn = async (lines: string[], extra: object = {}, status = 0) => {
    const { said, screen } = sink();
    await runTicket(replay(lines, status), opts({ screen, ...extra }));
    return said.join("\n");
  };

  test("a session's environment: no background work, no owner's memory, nothing it never uses, and its own ticket", async () => {
    const { env } = await handed({ number: 1529 });
    assert.equal(env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS, "1", "without it subagents default to background and the session polls them");
    assert.equal(env.CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS, "1", "the git status would break the cached prefix");
    assert.equal(env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1", "the owner's memory would ride in every prefix and move it on every write");
    for (const off of ["EXPLORE_PLAN_AGENTS", "BUNDLED_SKILLS", "WORKFLOWS", "CRON", "FEEDBACK_SURVEY", "FILE_CHECKPOINTING"]) {
      assert.equal(env[`CLAUDE_CODE_DISABLE_${off}`], "1", off);
    }
    assert.equal(env.CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH, "1");
    // 25000 is the CLI's own default (2.1.296): a cap at or above it caps nothing.
    const read = Number(env.CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS);
    assert.ok(Number.isInteger(read) && read > 0 && read < 25_000, `CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS=${read}`);
    assert.ok(env.LOOP_TURNS, "loop-status's startup hook is silent only where LOOP_TURNS is set");
    assert.equal(env.LOOP_TICKET, "1529");
  });

  test("a Bash call defaults well short of agent:check's ceiling, which stops short of the stall watchdog", async () => {
    const { env } = await handed();
    const [def, max] = [Number(env.BASH_DEFAULT_TIMEOUT_MS), Number(env.BASH_MAX_TIMEOUT_MS)];
    assert.deepEqual([def, max], [BASH_DEFAULT_TIMEOUT_MS, CHECK_BASH_TIMEOUT_MS]);
    assert.ok(def < max && max < STALL_MS, `${def} < ${max} < ${STALL_MS}`);
  });

  test("a session compacts at its size's context ceiling", async () => {
    assert.ok(contextFor("size:M") > contextFor(null), "the two sizes must differ for this to tell them apart");
    assert.deepEqual([contextFor(null), contextFor("size:S")], [CONTEXT_DEFAULT, CONTEXT_DEFAULT]);
    for (const size of [null, "size:M"]) {
      assert.equal((await handed({ size })).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, String(contextFor(size)));
    }
  });

  test("the session is told the phase it resumes at and why; a fresh one is told neither and derives its own", async () => {
    const prior = process.env.LOOP_PHASE;
    const told = async (extra: object) => {
      const { env } = await handed(extra);
      return [env.LOOP_PHASE, env.LOOP_REASON];
    };
    const resumed = await told({ at: "D", reason: "phase E's agent:check was red" });
    process.env.LOOP_PHASE = "C";
    try {
      assert.deepEqual([resumed, await told({}), await told({ at: "A" })], [["D", "phase E's agent:check was red"], [undefined, undefined], [undefined, undefined]]);
    } finally {
      if (prior === undefined) delete process.env.LOOP_PHASE;
      else process.env.LOOP_PHASE = prior;
    }
  });

  test("a session killed before its result still records what its messages billed", async () => {
    const message = (id: string) =>
      JSON.stringify({
        type: "assistant",
        message: {
          id,
          model: "claude-opus-5-5",
          content: [{ type: "text", text: "working" }],
          usage: { input_tokens: 100_000, output_tokens: 10_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 50_000 },
        },
      });
    // One message streamed as two lines, each repeating its usage: it is billed once.
    const lines = [message("m1"), message("m1"), message("m2")];
    const run = await runTicket(replay(lines, 1), opts());
    assert.equal(run.result, null);
    assert.ok(Math.abs(Number(run.estimatedCost) - 2 * (0.5 + 0.25 + 0.5 + 0.3125)) < 1e-9, String(run.estimatedCost));
    const done = await runTicket(replay([...lines, RESULT], 0), opts());
    assert.equal(done.estimatedCost, null, "a reported cost is never second-guessed");
  });

  // The recorded nights: #1156's overload, #1261's expired login, #1466's dropped connection, and
  // #1465's stream that went silent on an `api_retry` until the watchdog killed it.
  test("an outage reaches the supervisor as a hold, whichever way the session met it; an expired login does not", async () => {
    const apiError = (code: string) => JSON.stringify({ type: "assistant", error: code, message: { content: [{ type: "text", text: "API Error: Unable to connect to API" }] } });
    const dropped = result({ is_error: true, api_error_status: null, terminal_reason: "api_error" });
    const cases: [string, string[], number | "stalled", string | null][] = [
      ["529", fixture("api-529.jsonl"), 1, "the API answered 529"],
      ["500", [apiError("server_error"), result({ is_error: true, api_error_status: 500 })], 1, "the API answered 500"],
      ["a dropped connection", [apiError("server_error"), dropped], 1, "the API could not be reached"],
      ["a refused request", [apiError("invalid_request"), dropped], 1, null],
      ["a stall mid-retry", fixture("api-retry-stall.jsonl"), "stalled", "the API could not be reached"],
      ["an expired login", fixture("auth-expired.jsonl"), 1, null],
    ];
    for (const [name, lines, status, held] of cases) {
      const run = await runTicket(replay(lines, status) as never, opts({ at: "D" }));
      assert.equal(run.status, status, name);
      const next: Record<string, any> = decide({
        step: "session",
        route: { n: 42, phase: "D", size: "size:S" },
        run,
        after: null,
        built: true,
        pushed: null,
        issue: null,
        tally: ticketTally(42, []),
        loop: { failures: 0, holds: 0, waits: 0, overloads: 0, pinned: null, heldTicket: null, ticketHolds: 0 },
        limits: LIMITS,
        now: Date.now(),
        asked: false,
        own: null,
      });
      assert.equal(next.kind === "hold" ? next.why : null, held, name);
      if (name === "an expired login") assert.match(String(run.accountError), /^authentication_failed: Failed to authenticate/);
      else assert.equal(run.accountError, null, name);
    }
  });

  test("carries out what the session said: its phases, bill, declaration, refusal and model", async () => {
    const meter = JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1789134000, rateLimitType: "five_hour", unifiedWindows: { five_hour: { utilization: 0.3, resetsAt: 1789134000 } } } });
    const declared = { ticket: 953, branch: "agent/953-x", pr: 1204, phase: "F", handoff: null, stoodDown: false, why: "w" };
    const run = await runTicket(replay([init("claude-opus-5"), phase("A"), phase("F"), meter, result({ structured_output: declared })]), opts());
    assert.deepEqual([run.status, run.phase, Object.keys(run.phases)], [0, "F", ["A", "F"]]);
    assert.deepEqual([run.result?.cost, run.result?.turns, run.result?.cache], [1.82, 41, { created: 10, read: 20 }]);
    assert.deepEqual(run.declared, declared);
    assert.deepEqual([run.blocked, run.blockedUntil], [true, 1789134000000]);
    assert.deepEqual([run.model, run.wrongModel], ["claude-opus-5", null]);
    assert.equal((await runTicket(replay([RESULT]), opts())).model, null);
  });

  // `--model` passes an alias, and ANTHROPIC_DEFAULT_*_MODEL in the inherited or project env remaps it.
  test("the session is judged against the family its phase plans, and a wrong one is said", async () => {
    assert.equal((await handed({ at: "E" })).planned, MODEL_BY_PHASE.E);
    const on = async (model: string) => (await runTicket(replay([init(model), RESULT]) as never, opts({ at: "E" }))).wrongModel;
    assert.match(String(await on("claude-opus-5")), /claude-opus-5.*sonnet/);
    assert.equal(await on("claude-sonnet-5"), null);
  });

  test("the keys act on the branch the claim or the resumed route named", async () => {
    const { screen } = sink();
    const seen: unknown[] = [];
    const context = screen.context;
    screen.context = (next: any) => (seen.push(next.branch), context(next));
    await runTicket(replay([RESULT]), opts({ screen, branch: "agent/953-x" }));
    await runTicket(replay([RESULT]), opts({ screen }));
    assert.deepEqual(seen.filter((b) => b !== undefined), ["agent/953-x", null]);
  });

  // An hour of a healthy session printed nothing under the header: the board's only state was "a
  // phase is open", and the marker it waited for never parsed. The row exists before one arrives.
  test("each phase the session names closes as its own row, and one that named none still leaves a row", async () => {
    const named = await drawn([phase("A"), phase("C"), phase("C"), phase("E"), RESULT]);
    assert.deepEqual(named.match(/✓ {2}(\S+)/g), ["✓  claim", "✓  build", "✓  push"]);
    assert.match(await drawn([RESULT]), /✓ {2}\?/);
    assert.doesNotMatch(await drawn([phase("C"), RESULT], {}, 1), /✓ {2}build/, "a failed session's row is not a finished one");
  });

  test("a resumed phase leaves one row, the finished one, and a fix round is named with its round", async () => {
    const rows = (await drawn([RESULT], { at: "D" })).split("\n").filter((l) => /review/.test(l));
    assert.equal(rows.length, 1, rows.join("\n"));
    assert.doesNotMatch(rows[0], /resumed|↻/);
    assert.match(await drawn([RESULT], { at: "C", fix: true, retryCount: 1 }), /fix 1 of 2/);
  });

  // Four phases printed four header boxes, so one ticket read as four things having happened.
  test("a ticket draws its header once for the run, across its handoffs, and the next ticket its own", async () => {
    const { said, screen } = sink();
    for (const extra of [{}, { at: "D" }, { number: 962 }]) await runTicket(replay([phase("C"), RESULT]), opts({ screen, ...extra }));
    assert.deepEqual(said.join("\n").match(/#\d+ {2}Rate limiter factory/g), ["#953  Rate limiter factory", "#962  Rate limiter factory"]);
  });

  test("the session's stream goes to the log directory, the fallback for what the board omits", async () => {
    const { log } = await handed({ number: 999 });
    const run = await runTicket(replay([RESULT]), opts({ number: 999 }));
    assert.equal(run.log, log);
    // Every fixture here names a live ticket, so a `dir` the callee quietly ignores points a real
    // session's stream at a real night's log.
    assert.equal(path.resolve(run.log), path.resolve(SCRATCH, "999.jsonl"));
  });
});

describe("screenEvents", () => {
  /** A screen that keeps what it was told, in the order it was told it. */
  const recording = () => {
    const theme = PLAIN();
    const told: unknown[][] = [];
    const headed = new Set<number>();
    const screen = {
      theme,
      say: (s: string) => told.push(["say", s]),
      notice: (label: string, text: string) => told.push(["notice", label, text]),
      context: (c: object) => told.push(["context", c]),
      set: (f: object) => told.push(["set", f]),
      needsHeader: (n: number) => !headed.has(n) && Boolean(headed.add(n)),
    };
    return { theme, told, events: screenEvents(screen as never) };
  };
  const ticket = { number: 953, title: "Rate limiter factory", size: "size:S", url: "u", queue: { implement: 3, triage: 1, wayfinder: 0 } };

  test("a ticket's header is drawn once, whether its session or its G route announces it, whose spend goes to the keys", () => {
    const { theme, told, events } = recording();
    events.header(ticket);
    events.header(ticket);
    events.announce(ticket, 90_000);
    events.announce({ ...ticket, number: 954 }, 95_000);
    assert.deepEqual(told, [
      ["say", header(ticket, theme)],
      ["context", { spentMs: 90_000 }],
      ["say", header({ ...ticket, number: 954 }, theme)],
      ["context", { spentMs: 95_000 }],
    ]);
  });

  test("each event is its line: a recap, a step with its note, a notice under its label, a publish", () => {
    const { theme, told, events } = recording();
    const totals = { landed: 1, parked: 0, cost: 12 };
    const after = { implement: 2, triage: 1, wayfinder: 0 };
    events.recap(totals, ticket.queue, after);
    events.step({ label: "claim", detail: "won · agent/953-x", ms: null });
    events.step({ label: "drift", detail: "reinstalled", ms: 2000, note: "npm ci\n  added 3" });
    events.step({ label: "parity", detail: "", note: "  " });
    events.log("main moved");
    events.log("is still standing", "worktree");
    events.published(1204);
    assert.deepEqual(told, [
      ["say", recap(totals, ticket.queue, after, theme)],
      ["say", stepRow({ label: "claim", detail: "won · agent/953-x", ms: null }, theme)],
      ["say", `${stepRow({ label: "drift", detail: "reinstalled", ms: 2000 as never }, theme)}\n${note("npm ci\n  added 3", theme)}`],
      ["say", stepRow({ label: "parity", detail: "" }, theme)],
      ["notice", "loop", "main moved"],
      ["notice", "worktree", "is still standing"],
      ["set", { pr: 1204 }],
    ]);
  });

  test("a recorded row's closing line, a landing as merged; the rows the next line says draw none", () => {
    const { theme, told, events } = recording();
    const bill = { ms: 60_000, cost: 3.5, turns: 40 };
    const run = { log: ".loop-logs/953.jsonl" };
    events.recorded({ number: 953, outcome: "landed", files: 4, why: "merged", run }, bill);
    events.recorded({ number: 953, outcome: "parked", why: "the cap", run }, bill);
    for (const outcome of ["handoff", "retry", "pushed", "reparked", "armed"]) events.recorded({ number: 953, outcome, run }, bill);
    assert.deepEqual(told, [
      ["say", closing({ outcome: "merged", number: 953, files: 4, ...bill, why: "merged", log: undefined }, theme)],
      ["say", closing({ outcome: "parked", number: 953, files: 0, ...bill, why: "the cap", log: run.log }, theme)],
    ]);
  });

  test("the bell rings the terminal's bell, and only on a terminal", (t) => {
    const { events } = recording();
    const wrote: string[] = [];
    t.mock.method(process.stderr, "write", (s: string) => (wrote.push(s), true));
    const tty = Object.getOwnPropertyDescriptor(process.stderr, "isTTY");
    try {
      for (const value of [false, true]) {
        Object.defineProperty(process.stderr, "isTTY", { value, configurable: true });
        events.bell();
      }
    } finally {
      if (tty) Object.defineProperty(process.stderr, "isTTY", tty);
      else delete (process.stderr as any).isTTY;
    }
    assert.deepEqual(wrote, ["\x07"]);
  });
});

test("sessionView draws each effect as its line: the session, a phase with its round, what was said, a call, subagents, a refusal", () => {
  const theme = PLAIN();
  const told: unknown[][] = [];
  const keep = (name: string) => (...args: unknown[]) => told.push([name, ...args]);
  const screen = { theme, say: keep("say"), said: keep("said"), call: keep("call"), start: keep("start"), set: keep("set") };
  const draw = sessionView(screen as never, { number: 962, round: (p: string) => (p === "D" ? { n: 2, of: 3 } : null) });
  const call = { name: "Read", input: { file_path: "a.ts" } };
  const tasks = [{ id: "a", what: "Review #962", tool: null }];
  draw({}, [
    { kind: "session", id: "s1" },
    { kind: "start", letter: "D" },
    { kind: "said", text: "PHASE D\nreviewing" },
    { kind: "call", call },
    { kind: "tasks", tasks },
    { kind: "tasks", tasks: [] },
    { kind: "refused", window: "five_hour", resetsAt: 1789134000 },
  ]);
  const why = `the five_hour limit is spent — resets ${clockAt(1789134000)}`;
  assert.deepEqual(told, [
    ["set", { session: "s1" }],
    ["start", "D", { n: 2, of: 3 }],
    ["said", thought("PHASE D\nreviewing")],
    ["call", "Read", act(call)],
    ["said", tasksDetail(tasks)],
    ["say", closing({ outcome: "rate_limited", number: 962, why, ms: 0, cost: 0 }, theme)],
  ]);
});

describe("repark", () => {
  const noted = () => true;

  test("applies the owed label while the issue is open and still claimed", () => {
    const tracker = fakeTracker({ 42: { labels: ["in-progress", "ready-for-agent"] } });
    assert.deepEqual(repark(42, ["label"], tracker, noted).failed, []);
    assert.deepEqual(tracker.held(42).labels, ["ready-for-human"]);
  });

  test("undoes nothing the owner did since: a requeued or closed issue closes the debt untouched", () => {
    for (const [state, labels] of [["OPEN", ["ready-for-agent"]], ["CLOSED", ["in-progress"]]] as const) {
      const tracker = fakeTracker({ 42: { state, labels: [...labels] } });
      const r = repark(42, ["label", "comment"], tracker, noted);
      assert.deepEqual(tracker.held(42), { state, labels: [...labels], comments: [] }, `${state} ${labels}`);
      assert.deepEqual(r.failed, []);
      assert.match(String(r.why), /owner already acted/);
    }
  });

  test("a park note the pruner removed closes the comment's debt instead of failing every pass", () => {
    const tracker = fakeTracker({ 42: { labels: ["ready-for-human"] } });
    const r = repark(42, ["comment"], tracker, () => false);
    assert.deepEqual([tracker.held(42).comments, r.failed], [[], []]);
    assert.match(String(r.why), /park note .* pruned/);
  });

  test("a tracker it cannot read leaves every step owed", () => {
    const tracker = fakeTracker({ 42: { labels: ["in-progress"] } }, { fail: ["issue"] });
    assert.deepEqual(repark(42, ["label"], tracker, noted).failed, ["label"]);
    assert.deepEqual(tracker.held(42).labels, ["in-progress"]);
  });
});

describe("park", () => {
  // Named for the shape rather than the case: the real link is the install junction, and a test
  // joining its literal name trips tests/tooling/handBuiltNodeModulesPaths.test.ts.
  const LINK = "linked-install";
  /** One park: its result, the body it wrote, and its calls in order. `status` is `git status --porcelain`'s answer at the re-read before the commit. */
  const parking = (n: number, over: object = {}, { throwOn = "", status = " M a.ts" } = {}) => {
    const calls: string[] = [];
    const written: { path: string; body: string }[] = [];
    const run = (file: string, args: string[]) => {
      calls.push([file, ...args].join(" "));
      if (throwOn && args.includes(throwOn)) throw new Error(`${file} refused ${throwOn}`);
      if (file === "gh" && !args.includes("-X")) return JSON.stringify({ labels: [{ name: "in-progress" }] });
      return args.includes("--porcelain") ? status : "";
    };
    const out = park(n, {
      phase: "C",
      why: "stalled",
      log: "x.jsonl",
      cwd: `.worktrees/agent-${n}`,
      branch: `agent/${n}-x`,
      dirty: false,
      run,
      write: (at: string, body: string) => void written.push({ path: at, body }),
      remove: (cwd: string) => void calls.push(`removeWorktree ${cwd}`),
      ...over,
    } as never);
    return { out, calls, written, commits: calls.filter((c) => / commit /.test(c)).length };
  };

  test("commits the worktree's own dirty tree before removing it, and keeps the branch the next run resumes from", () => {
    const { calls, commits } = parking(953, { dirty: true });
    const removed = calls.indexOf("removeWorktree .worktrees/agent-953");
    assert.equal(commits, 1);
    assert.ok(removed > calls.findIndex((c) => / commit /.test(c)), calls.join("\n"));
    assert.equal(calls.some((c) => c.includes("branch -d")), false);
  });

  // `dirty` comes from a derive() up to twenty seconds old, so a session that committed in that
  // window leaves `git add -A` nothing to stage — and `git commit` then exits 1.
  test("a tree that went clean since the derive is not given an empty commit", () => {
    assert.equal(parking(953, { dirty: true }, { status: "" }).commits, 0);
  });

  test("takes ready-for-agent off as well as in-progress, and puts the note it wrote on the issue", () => {
    const tracker = fakeTracker({ 42: { labels: ["in-progress", "ready-for-agent", "size:S"] } });
    const { written } = parking(42, { tracker, cwd: null });
    assert.deepEqual(tracker.held(42).labels, ["ready-for-human", "size:S"]);
    assert.deepEqual(tracker.held(42).comments, [written[0].path]);
  });

  // Nothing injected for the removal: the default is what the supervisor runs.
  test("by default removes the worktree through tearDown, which detaches the install link before git removes it", () => {
    const base = mkdtempSync(path.join(tmpdir(), "park-default-"));
    const tree = path.join(base, "agent-953");
    const install = path.join(base, "install");
    mkdirSync(tree);
    mkdirSync(install);
    writeFileSync(path.join(install, "kept"), "");
    symlinkSync(install, path.join(tree, LINK), "junction");
    // git 2.54's remove walks into a junction rather than unlinking it; this one does the same.
    const removeFollowingLinks = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const at = path.join(dir, e.name);
        if (e.isSymbolicLink()) removeFollowingLinks(realpathSync(at));
        else if (e.isDirectory()) removeFollowingLinks(at);
        else rmSync(at);
      }
    };
    const calls: { args: string[]; cwd?: string; linked: boolean }[] = [];
    const run = (file: string, args: string[], o: { cwd?: string } = {}) => {
      if (file !== "git") return "";
      calls.push({ args, cwd: o.cwd, linked: existsSync(path.join(tree, LINK)) });
      if (args.join(" ") === "worktree list --porcelain") return `worktree /main\nHEAD a\nbranch refs/heads/main\n\nworktree ${tree}\nHEAD b\nbranch refs/heads/agent/953-x\n\n`;
      if (args[0] === "worktree" && args[1] === "remove") removeFollowingLinks(tree);
      return "";
    };
    try {
      const out = park(953, { phase: "C", why: "stalled", log: "x.jsonl", cwd: tree, branch: "agent/953-x", dirty: false, run, tracker: fakeTracker(), write: () => {} });
      assert.deepEqual(out, { ok: true, failed: [] });
      const removal = calls.find((c) => c.args[0] === "worktree" && c.args[1] === "remove");
      assert.deepEqual(removal && [removal.args, path.resolve(removal.cwd ?? ""), removal.linked], [["worktree", "remove", tree], ROOT, false], JSON.stringify(calls));
      assert.ok(existsSync(path.join(install, "kept")), "the removal followed the install link");
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test("the note names the phase, the reason, the branch, the log and the error the session died of", () => {
    const { written } = parking(953, { error: { status: 529, reason: "api_error", stderr: "boom\nOverloaded" } });
    for (const said of [/phase C/, /stalled/, /agent\/953-x/, /x\.jsonl/, /- error: API 529 · api_error · Overloaded/, /```\nboom\nOverloaded\n```/]) {
      assert.match(written[0].body, said);
    }
  });

  // park is reached from the stop-file drain as well as from a bad session, so a throw here turned
  // an orderly stop into an unhandled rejection and lost whatever the run still held.
  test("a failing step is reported, not thrown, and the steps after it still run", () => {
    assert.deepEqual(parking(42, { dirty: true }, { throwOn: "commit" }).out, { ok: false, failed: ["commit"] });
    const tracker = fakeTracker({ 42: { labels: ["in-progress"] } }, { fail: ["comment"] });
    assert.deepEqual(parking(42, { tracker, cwd: null }).out.failed, ["comment"]);
    assert.deepEqual(tracker.held(42), { state: "OPEN", labels: ["ready-for-human"], comments: [] });
  });
});

describe("holdFor", () => {
  test("waits the time out, saying nothing when nobody is watching", async () => {
    assert.equal(await holdFor(30, () => false, 5, null, 10), "waited");
  });

  // Reading .loop-stop must not delete it: the next run, and a scheduled restart, must see it too.
  test(".loop-stop on disk ends the wait and is still there afterwards", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "loop-stop-"));
    try {
      writeFileSync(path.join(dir, ".loop-stop"), "");
      const { stopFile } = workspacePort({ root: dir, git: () => "", events: {} as never });
      assert.equal(await holdFor(60_000, stopFile, 5), "stopped");
      assert.equal(existsSync(path.join(dir, ".loop-stop")), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The hold is the one stretch of the run that prints nothing, and for up to twelve hours. A
  // silent terminal reads exactly like a dead one.
  test("a long hold says it is still there, and says when it is back", async () => {
    const said: string[] = [];
    await holdFor(300, () => false, 5, (m: string) => said.push(m), 20);
    assert.ok(said.length >= 3, `expected several heartbeats, saw ${said.length}`);
    assert.match(said[0], /still waiting — back at \d/);
  });
});

// What this function returns reaches `gh pr merge --auto --merge`, unattended. Every
// path through it therefore checks the head ref, including the one that trusts the number the
// session declared — a number a model wrote into a line of text.
describe("pushedPr only ever answers with this ticket's own pull request", () => {
  const prs = (rows: object[]) => fakeTracker({}, { prs: rows as never });
  const open = {
    number: 984,
    state: "OPEN",
    headRefName: "agent/42-x",
    headRefOid: "5bb5dcf22b863994fc138ab773976e9539d78539",
    mergedAt: null,
  };

  test("the branch's own pull request is taken, with the file count only the pull request itself carries", () => {
    assert.deepEqual(pushedPr("agent/42-x", 42, null, 0, prs([{ ...open, changedFiles: 3 }])), {
      number: 984,
      state: "OPEN",
      head: "agent/42-x",
      sha: "5bb5dcf22b863994fc138ab773976e9539d78539",
      changedFiles: 3,
    });
    const listed = { ...prs([open]), pr: () => { throw new Error("HTTP 502"); } };
    assert.equal(pushedPr("agent/42-x", 42, null, 0, listed)?.changedFiles, null, "a count the tracker would not give is unknown, not none");
  });

  test("a pull request on another branch is not this ticket's, whatever the tracker returned", () => {
    const other = { number: 990, state: "OPEN", headRefName: "agent/77-y", headRefOid: null, mergedAt: null };
    const anyRow = { ...prs([]), prsFor: () => [other] };
    assert.equal(pushedPr("agent/42-x", 42, null, 0, anyRow), null);
    assert.equal(pushedPr(null, 42, null, 0, anyRow), null);
  });

  test("a declared number is checked against the head ref like everything else", () => {
    const peer = { number: 1003, state: "OPEN", headRefName: "agent/891-rescue", mergedAt: null };
    assert.equal(pushedPr("agent/42-x", 42, 1003, 0, prs([peer])), null, "a transposed number reached a peer's pull request");
    const mine = { number: 1003, state: "OPEN", headRefName: "agent/42-x", mergedAt: null };
    assert.equal(pushedPr("agent/42-x", 42, 1003, 0, { ...prs([mine]), prsFor: () => [] })?.number, 1003);
  });

  // A ticket re-opened and re-queued still has its old agent/<n>-… pull request on the tracker.
  // Read as a landing it releases the claim on a session that pushed nothing at all.
  test("a merge older than this session is not this session's landing", () => {
    const started = Date.UTC(2026, 8, 13, 9, 0);
    const merged = (at: number) => prs([{ number: 900, state: "MERGED", headRefName: "agent/42-x", mergedAt: new Date(at).toISOString() }]);
    assert.equal(pushedPr("agent/42-x", 42, null, started, merged(started - 86_400_000)), null);
    assert.equal(pushedPr("agent/42-x", 42, null, started, merged(started + 60_000))?.state, "MERGED");
  });

  test("a tracker failing is not a pull request", () => {
    const down = fakeTracker({}, { fail: ["prsFor", "pr"] });
    assert.equal(pushedPr("agent/42-x", 42, 1003, 0, down), null);
  });
});

/**
 * The stretch after the session exits, which is the longest part of a ticket and the part the
 * board used to show nothing for: `close` ticked green and a twenty-minute CI wait read as a hang.
 */
describe("the land phase", () => {
  const landing = async (watch: (p: unknown, log: (m: string) => void) => Promise<object>) => {
    const rows: string[] = [];
    const screen = {
      start: (letter: string) => rows.push(`start ${letter}`),
      set: () => {},
      said: (text: string) => rows.push(`said ${text}`),
      keep: (text: string) => rows.push(`kept ${text}`),
      close: (state: string, detail: string) => rows.push(`close ${state} ${detail}`),
    };
    const out: any = await settle({ ticket: 42, pr: 1049, branch: "agent/42-a-thing" }, screen as never, { watch } as never).catch((threw: Error) => ({ threw }));
    return { rows, out };
  };

  test("opens before the wait saying what on, passes on what the wait says, and closes green on a merge", async () => {
    const { rows } = await landing(async (_p, log) => (log("main moved — updating the branch"), { action: "already-merged" }));
    assert.equal(rows[0], `start ${LAND}`);
    assert.match(rows[1], /waiting for ci\.yml on agent\/42-a-thing/);
    assert.ok(rows.includes("said main moved — updating the branch") && rows.includes("kept main moved — updating the branch"), rows.join("\n"));
    assert.equal(rows.at(-1), "close done #1049 merged");
  });

  test("anything else closes it red with its reason, a wait that throws too rather than spinning forever", async () => {
    const owner = await landing(async () => ({ action: "owner", reason: "CI did not settle in 40m" }));
    assert.deepEqual([owner.rows.at(-1), owner.out.action], ["close failed CI did not settle in 40m", "owner"], "the caller still decides; this only renders");
    const threw = await landing(async () => {
      throw new Error("gh: rate limited\nsecond line");
    });
    assert.equal(threw.rows.at(-1), "close failed gh: rate limited");
    assert.match(String(threw.out.threw), /rate limited/);
  });
});

test("loopSha is the supervisor's HEAD, and null rather than a crash when git cannot say", () => {
  assert.equal(loopSha(() => "abc123\n"), "abc123");
  assert.equal(
    loopSha(() => {
      throw new Error("not a git repository");
    }),
    null,
  );
});

function tsLoadedBy(url: string): string[] {
  const probe =
    "const seen = []; require('node:module').registerHooks({ load(u, c, next) { if (u.endsWith('.ts')) seen.push(u); return next(u, c); } });" +
    `import(${JSON.stringify(url)}).then(() => { console.log(JSON.stringify(seen)); process.exit(0); });`;
  return JSON.parse(execFileSync(process.execPath, ["-e", probe], { encoding: "utf8" }));
}

test("importing the supervisor strips no TypeScript, so an exit right after it cannot abort node", () => {
  assert.deepEqual(tsLoadedBy(pathToFileURL(path.join(import.meta.dirname, "..", "queue-loop.mjs")).href), []);
});

describe("ticketFacts", () => {
  test("its tracker read is bounded, and a timeout is the failed-read shape rather than a throw", () => {
    const seen: any[] = [];
    const timedOut = (_args: string[], o: object) => {
      seen.push(o);
      throw Object.assign(new Error("spawnSync gh ETIMEDOUT"), { code: "ETIMEDOUT" });
    };
    const facts = ticketFacts(7, ghTracker(timedOut as never));
    assert.equal(seen[0].timeout, 30_000);
    assert.equal(facts.reviewRounds, null);
    assert.equal(facts.title, "ticket #7");
  });

  test("a VERDICT or CI-RED from outside the repo counts no round (#1397)", () => {
    const sha = "a".repeat(40);
    const markers = [{ body: `VERDICT: HOLD ${sha} — no` }, { body: `CI-RED ${sha}` }];
    const read = (authorAssociation: string) => fakeTracker({ 7: { title: "t", comments: markers.map((c) => ({ ...c, authorAssociation })) } });
    const outside = ticketFacts(7, read("NONE"));
    assert.equal(outside.title, "t");
    assert.deepEqual([outside.reviewRounds, outside.ciRounds], [0, 0]);
    const own = ticketFacts(7, read("COLLABORATOR"));
    assert.deepEqual([own.reviewRounds, own.ciRounds], [1, 1]);
  });
});
