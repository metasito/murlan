// tools/loop/tests/loopStream.test.ts
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { closePhase, COMMITTING, readLine, reduceSession, scopeEnds, sessionStart, usageOf } from "../loop-stream.mjs";

const read = (e: object): any => readLine(JSON.stringify(e));
const text = (t: string) => ({ type: "text", text: t });
const use = (name: string, input: object = {}) => ({ type: "tool_use", id: "t", name, input });
const assistant = (content: object[], over: object = {}) => ({ type: "assistant", message: { content }, ...over });

test("a scratch write is not the build", () => {
  for (const file of [
    "/repo/.worktrees/agent-1/.dod-1.md", "/tmp/pr-1.md", "C:\\Users\\x\\AppData\\Local\\Temp\\pr.md", "/repo/.loop-logs/pr-1.md",
    "C:\\repo\\.worktrees\\agent-1187\\verdict-1187.md", "/repo/.worktrees/agent-1187/review-1187.md",
  ])
    assert.equal(scopeEnds([{ name: "Write", file }]), false, file);
  for (const file of [
    "/repo/.worktrees/agent-1/tests/native/setup.ts", "/repo/.worktrees/agent-1/.gitignore",
    "/repo/.worktrees/agent-1/.eslintrc.cjs", "/repo/.worktrees/agent-1/components/temp/x.ts",
  ])
    assert.equal(scopeEnds([{ name: "Edit", file }]), true, file);
});

test("COMMITTING is the commit subcommand, after any global options, and no history read", () => {
  for (const command of ["git commit -m x", "git add -- a.ts && git commit -m x", "git -C .worktrees/agent-1 commit -m x", "git -c core.hooksPath=x commit"])
    assert.equal(COMMITTING.test(command), true, command);
  for (const command of ["git diff-tree --no-commit-id -r HEAD", "git log --format='%h commit %s'", "git commit-tree HEAD^{tree}"])
    assert.equal(COMMITTING.test(command), false, command);
});

describe("readLine", () => {
  test("a line that is not JSON, and a message that says nothing it reads, are null rather than a throw", () => {
    for (const line of ["not json at all", "", JSON.stringify(assistant([text("hi")]))]) assert.equal(readLine(line), null, line);
  });

  test("an assistant line the CLI marks with an error is an api_error fact, not dropped", () => {
    const said = "Failed to authenticate: OAuth session expired and could not be refreshed";
    assert.deepEqual(read(assistant([text(said)], { error: "authentication_failed" })), { kind: "api_error", code: "authentication_failed", text: said });
  });

  test("reads the session id, version and model off system/init", () => {
    const init = { type: "system", subtype: "init", session_id: "abc-123", claude_code_version: "2.1.251", model: "claude-sonnet-5", plugins: [{ name: "ponytail", source: "ponytail@ponytail" }] };
    assert.deepEqual(read(init), { kind: "init", sessionId: "abc-123", version: "2.1.251", model: "claude-sonnet-5", plugins: ["ponytail@ponytail"] });
  });

  // Captured from a real run's `.loop-logs/962.jsonl`, not invented: the shape is the claim.
  test("reads a rate limit event, where only `rejected` is work refused", () => {
    const meter = (status: string) => ({
      type: "rate_limit_event",
      rate_limit_info: { status, resetsAt: 1789134000, rateLimitType: "five_hour", unifiedWindows: { five_hour: { utilization: 0.28, resetsAt: 1789134000 } } },
    });
    const allowed = {
      kind: "rate_limit",
      status: "allowed",
      blocked: false,
      warning: false,
      resetsAt: 1789134000,
      resetsAtMs: 1789134000000,
      window: "five_hour",
      used: 0.28,
      errorCode: null,
    };
    assert.deepEqual(read(meter("allowed")), allowed);
    assert.deepEqual(read(meter("allowed_warning")), { ...allowed, status: "allowed_warning", warning: true });
    assert.deepEqual(read(meter("rejected")), { ...allowed, status: "rejected", blocked: true });
    assert.equal(read({ type: "rate_limit_event" }).blocked, false);
  });

  test("a window it has no entry for falls back to the event's own reset, already in milliseconds or not", () => {
    const at = (resetsAt: number) => read({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt, rateLimitType: "seven_day_opus", unifiedWindows: {} } });
    assert.equal(at(1789134000).resetsAtMs, 1789134000000);
    assert.equal(at(1789134000000).resetsAtMs, 1789134000000);
  });

  test("reads every tool_use block out of one message, its input whole and its subagent parent kept", () => {
    const content = [{ type: "thinking", thinking: "..." }, use("Bash", { command: "git commit -m x" }), use("Read", { file_path: "a.ts" })];
    assert.deepEqual(read({ type: "assistant", parent_tool_use_id: "toolu_parent", message: { id: "msg_1", content } }), {
      kind: "assistant",
      id: "msg_1",
      letter: null,
      text: "",
      calls: [
        { name: "Bash", command: "git commit -m x", input: { command: "git commit -m x" }, parent: "toolu_parent" },
        { name: "Read", command: "", input: { file_path: "a.ts" }, parent: "toolu_parent" },
      ],
    });
  });

  test("reads the whole final result event, and one missing usage and cost as zeroes", () => {
    const models = { "claude-opus-5": { costUSD: 1.6 }, "claude-sonnet-5": { costUSD: 0.22 } };
    const result = {
      type: "result",
      subtype: "success",
      is_error: false,
      total_cost_usd: 1.82,
      num_turns: 41,
      duration_ms: 1_420_000,
      terminal_reason: null,
      modelUsage: models,
      subagent_stats: { spawned: 3, failed: 0 },
      usage: { cache_creation_input_tokens: 26069, cache_read_input_tokens: 15320 },
    };
    const fact = {
      kind: "result",
      origin: null,
      isError: false,
      subtype: "success",
      terminalReason: null,
      apiStatus: null,
      cost: 1.82,
      turns: 41,
      durationMs: 1_420_000,
      models,
      subagents: { spawned: 3, failed: 0 },
      cache: { created: 26069, read: 15320 },
      declared: null,
    };
    assert.deepEqual(read(result), fact);
    assert.deepEqual(read({ type: "result", subtype: "error_max_turns", is_error: true }), {
      ...fact, isError: true, subtype: "error_max_turns", cost: 0, turns: 0, durationMs: 0, models: {}, subagents: null, cache: { created: 0, read: 0 },
    });
  });
});

// The session is the only thing that knows what phase it is in. The marker and that phase's first
// command must be able to share a turn: in print mode a turn of text alone ends the session.
describe("a PHASE line from the session", () => {
  test("is a line of its own, bare or fenced, wherever the message puts it", () => {
    const cases: [string, string | null][] = [
      ["PHASE D", "D"],
      ["  PHASE E\n", "E"],
      ["Worktree is ready.\nPHASE B", "B"],
      ["Worktree ready, claim confirmed.\n\n`PHASE B`", "B"],
      ["now in PHASE D of six", null],
      ["`PHASE E` is next", null],
      ["PHASE Z", null],
    ];
    for (const [said, letter] of cases) assert.equal(read(assistant([text(said)]))?.letter ?? null, letter, said);
  });

  test("shares its message with that phase's first command, its prose kept, and wins over an echo", () => {
    const fact = read(assistant([text("PHASE C\nStarting the build."), use("Bash", { command: 'echo "PHASE D"' })]));
    assert.deepEqual([fact.letter, fact.text, fact.calls.length], ["C", "PHASE C\nStarting the build.", 1]);
  });

  test("is a fact echoed as a statement of its own, and never text a command only writes", () => {
    const cases: [string, string | null][] = [
      ['echo "PHASE B" && cat docs/agents/RULES.md', "B"],
      ["cd /c/x/.worktrees/agent-1 && echo PHASE C && sed -n 1,9p a.ts", "C"],
      ["ls; echo PHASE C", "C"],
      ["ls || echo PHASE C", "C"],
      ['wc -c <<<"EOF"; echo PHASE C', "C"],
      ["git add -- a.ts && git commit -m 'x; y' ;  echo 'PHASE F'", "F"],
      ['x=$((1<<2))\necho "PHASE D"', "D"],
      ['grep -n "PHASE C" .claude/commands/queue.md', null],
      ['echo "PHASE C of six" && ls', null],
      ['gh issue comment 5 --body "done && echo PHASE E"', null],
      ["cat > t.sh <<'EOF'\necho PHASE E\nEOF", null],
      ["cat > t.sh <<EOF && ls\necho PHASE E\nEOF\nls", null],
      ['git commit -m "docs\necho PHASE E\n"', null],
      ['python -c "x; echo PHASE C"', null],
      ["gh pr create --body \"$(cat <<'EOF'\nThe \"marker line\necho \"PHASE E\" && x\nEOF\n)\"", null],
    ];
    for (const [command, letter] of cases) assert.equal(read(assistant([use("Bash", { command })])).letter, letter, command);
    const echo = use("Bash", { command: 'echo "PHASE C" && ls' });
    assert.equal(read(assistant([echo], { parent_tool_use_id: "toolu_sub" })).letter, null, "a subagent's echo is not the session's");
  });
});

describe("the session's closing declaration", () => {
  const declared = (structured_output: unknown) => read({ type: "result", subtype: "success", structured_output }).declared;
  const nothing = { ticket: null, branch: null, pr: null, phase: null, handoff: null, stoodDown: false, why: null };

  test("is the result's structured_output whole, a field it leaves out or cannot read being null", () => {
    const full = { ticket: 891, branch: "agent/891-x", pr: 1003, phase: "D", handoff: "D", stoodDown: false, why: "round 1 HOLD" };
    assert.deepEqual(declared(full), full);
    assert.deepEqual(declared({ ticket: 42, stoodDown: true, why: "lost" }), { ...nothing, ticket: 42, stoodDown: true, why: "lost" });
    assert.deepEqual(declared({ ticket: 7, phase: "G", handoff: "done" }), { ...nothing, ticket: 7, phase: "G" });
  });

  test("a result without an object for structured_output, or with nothing in it, declares nothing", () => {
    for (const out of [undefined, null, "{}", 7, [], {}]) assert.equal(declared(out), null, JSON.stringify(out));
  });

  test("an assistant message's text is never a declaration", () => {
    assert.equal(read(assistant([text('{"ticket":7,"pr":9}'), use("Bash", { command: "git status" })])).declared, undefined);
  });
});

// Captured from real runs' .loop-logs/999.jsonl and .loop-logs/1001.jsonl — a foreground subagent
// is the one caller of readLine() that never emits an `assistant` fact, so this is the only sign
// of life during the phase it runs in.
describe("a task fact", () => {
  const task = (subtype: string, over: object) => read({ type: "system", subtype, task_id: "a1", ...over });
  const bare = { kind: "task", id: "a1", of: null, what: null, agent: null, brief: null, tool: null, status: null, background: false, tokens: 0, toolUses: 0, ms: 0 };
  const failure = "Agent terminated early due to an API error: You've hit your session limit";

  // `task_updated` is not shaped like the others: it carries only a `patch`, whose status or error
  // is the subagent's closing word, and mid-run it says no more than that the task was backgrounded.
  const cases: [string, string, object, object][] = [
    ["a dispatch opens with its type and its brief's first line", "task_started", { tool_use_id: "toolu_1", description: "Recon issue 999", subagent_type: "loop-review", is_backgrounded: false, prompt: "BRIEF review #42 origin/main\n\nRead the change." }, { event: "started", of: "toolu_1", what: "Recon issue 999", agent: "loop-review", brief: "BRIEF review #42 origin/main" }],
    ["progress is the current step and the running usage", "task_progress", { description: "Reading a.ts", usage: { total_tokens: 30855, tool_uses: 1, duration_ms: 3803 }, last_tool_name: "Read" }, { event: "progress", what: "Reading a.ts", tool: "Read", tokens: 30855, toolUses: 1, ms: 3803 }],
    ["a notification closes a shell task, its summary as what", "task_notification", { status: "failed", summary: failure }, { event: "notification", what: failure, status: "failed" }],
    ["an update's closing status is nested under its patch", "task_updated", { patch: { status: "completed", end_time: 1 } }, { event: "updated", status: "completed" }],
    ["a failed update's error is what", "task_updated", { patch: { status: "failed", error: failure } }, { event: "updated", status: "failed", what: failure }],
    ["a mid-run update has no status", "task_updated", { patch: { is_backgrounded: true } }, { event: "updated", background: true }],
  ];
  for (const [name, subtype, event, want] of cases) {
    test(name, () => assert.deepEqual(task(subtype, event), { ...bare, ...want }));
  }

  test("one missing its task_id is not a fact, rather than one with a broken key", () => {
    assert.equal(read({ type: "system", subtype: "task_progress", description: "x" }), null);
  });
});

test("usageOf is an assistant message's four token counts by its id, and nothing for any other line", () => {
  const usage = { input_tokens: 3, output_tokens: 4, cache_read_input_tokens: 5, cache_creation_input_tokens: 6 };
  const of = (e: object) => usageOf(JSON.stringify(e));
  const message = (m: object) => of({ type: "assistant", message: m });
  assert.deepEqual(message({ id: "m1", model: "claude-opus-5-5", usage, content: [] }), {
    id: "m1", model: "claude-opus-5-5", input: 3, output: 4, cacheRead: 5, cacheCreated: 6,
  });
  assert.equal(message({ id: "m2", model: "<synthetic>", usage }), null);
  assert.equal(message({ id: "m3", content: [] }), null);
  assert.equal(of({ type: "result", usage }), null);
});

describe("reduceSession", () => {
  const phase = (letter: string) => assistant([text(`PHASE ${letter}`)]);
  const result = (over: object = {}) => ({ type: "result", subtype: "success", is_error: false, total_cost_usd: 1.82, num_turns: 41, ...over });
  const meter = (status: string) => ({ type: "rate_limit_event", rate_limit_info: { status, resetsAt: 1789134000, rateLimitType: "five_hour" } });
  const init = (model: string) => ({ type: "system", subtype: "init", session_id: "s1", model });

  /** Each line a second after the last, from a session spawned into `at`. */
  const fold = (lines: object[], { at = null as string | null, planned = "opus" } = {}) => {
    let state = sessionStart(at, 0);
    const effects: any[] = [];
    lines.forEach((line, i) => {
      const next = reduceSession(state, JSON.stringify(line), { now: (i + 1) * 1000, at, planned });
      state = next.state;
      effects.push(...next.effects);
    });
    return { state, effects };
  };
  const kinds = (effects: any[]) => effects.map((e) => e.kind);

  test("folds without touching the state it was handed", () => {
    const before = sessionStart(null, 0);
    const copy = structuredClone(before);
    const billed = assistant([], { message: { id: "m1", model: "claude-opus-5", usage: { input_tokens: 1 }, content: [] } });
    for (const line of [phase("C"), billed]) reduceSession(before, JSON.stringify(line), { now: 5000, planned: "opus" });
    assert.deepEqual(before, copy);
  });

  test("times each phase from the clock it is handed, the first from the spawn, one said twice as one", () => {
    const { state, effects } = fold([phase("A"), phase("C"), phase("C"), phase("F")]);
    assert.deepEqual(closePhase(state, 10_000).phases, { A: 2, C: 2, F: 6 });
    assert.deepEqual(effects.filter((e) => e.kind === "start").map((e) => e.letter), ["A", "C", "F"]);
    assert.deepEqual(kinds(fold([phase("D")], { at: "D" }).effects), ["said"], "a resumed phase's own marker opens nothing");
  });

  test("a build that never says PHASE C is C from its first edit, not from a read", () => {
    const scout = assistant([text("PHASE B"), use("Agent")]);
    const look = assistant([use("Bash", { command: "gh issue view 1" })]);
    assert.equal(fold([scout, look]).state.phase, "B");
    assert.equal(fold([scout, look, assistant([use("Edit")])]).state.phase, "C");
  });

  test("a message says its text, then its calls, in order", () => {
    const { effects } = fold([assistant([text("PHASE C\nreading"), use("Read", { file_path: "a.ts" })])]);
    assert.deepEqual(kinds(effects), ["start", "said", "call"]);
    assert.equal(effects[1].text, "PHASE C\nreading");
  });

  test("bills a message once, however many lines repeat its usage", () => {
    const billed = (id: string) => ({ type: "assistant", message: { id, model: "claude-opus-5-5", content: [text("w")], usage: { input_tokens: 1 } } });
    assert.deepEqual([...fold([billed("m1"), billed("m1"), billed("m2")]).state.usage.keys()], ["m1", "m2"]);
  });

  // A background task's wake-up is a turn too, with a result of its own carrying an `origin`.
  test("the session's own result and declaration are kept; a background task's wake-up is not", () => {
    const declared = result({ structured_output: { ticket: 953, phase: "C", handoff: "C", why: "two tests left" } });
    const wake = result({ num_turns: 1, total_cost_usd: 0, origin: { kind: "task-notification" } });
    const { state } = fold([declared, wake]);
    assert.equal(state.result.turns, 41);
    assert.equal(state.declared.why, "two tests left");
  });

  test("a refusal is held in milliseconds and said once; a recovery clears it, and a warning is nothing", () => {
    const refused = fold([meter("rejected"), meter("rejected")]);
    assert.deepEqual([refused.state.blocked, refused.state.blockedUntil], [true, 1789134000000]);
    assert.deepEqual(refused.effects, [{ kind: "refused", window: "five_hour", resetsAt: 1789134000 }]);
    const recovered = fold([meter("rejected"), meter("allowed")]).state;
    assert.deepEqual([recovered.blocked, recovered.blockedUntil], [false, 0]);
    const healthy = fold([meter("allowed"), meter("allowed_warning")]);
    assert.deepEqual([healthy.state.blocked, healthy.effects], [false, []]);
  });

  test("the init line names the session and its model; another family than planned asks for a kill", () => {
    const fine = fold([init("claude-sonnet-5")], { at: "E", planned: "sonnet" });
    assert.deepEqual(fine.effects, [{ kind: "session", id: "s1" }]);
    assert.deepEqual([fine.state.model, fine.state.wrongModel], ["claude-sonnet-5", null]);
    const wrong = fold([init("claude-opus-5"), init("claude-opus-5")], { at: "E", planned: "sonnet" });
    assert.equal(kinds(wrong.effects).filter((k) => k === "kill").length, 1);
    assert.match(String(wrong.state.wrongModel), /claude-opus-5, but phase E runs on sonnet/);
    assert.deepEqual(kinds(fold([init("some-future-model")], { planned: "sonnet" }).effects), ["session"]);
  });

  test("an api_error is said; only an account code is an account error, and the first one stays", () => {
    const error = (code: string, said: string) => assistant([text(said)], { error: code });
    const { state, effects } = fold([error("authentication_failed", "login"), error("billing_error", "card"), error("overloaded", "busy")]);
    assert.deepEqual([state.accountError, state.apiErrorCode], ["authentication_failed: login", "overloaded"]);
    assert.deepEqual(effects.map((e) => e.text), ["login", "card", "busy"]);
    assert.equal(fold([error("server_error", "x")]).state.accountError, null);
  });

  test("a task fact says the subagents still running, least recently heard first", () => {
    const task = (subtype: string, id: string, over: object = {}) => ({ type: "system", subtype, task_id: id, description: id, ...over });
    const { state, effects } = fold([
      task("task_started", "a"),
      task("task_started", "b"),
      task("task_progress", "a"),
      task("task_updated", "b", { patch: { is_backgrounded: true } }),
      task("task_notification", "b"),
    ]);
    assert.deepEqual([...state.tasks.keys()], ["a"]);
    assert.deepEqual(effects.slice(-3).map((e) => e.tasks.map((t: any) => t.id)), [["b", "a"], ["a", "b"], ["a"]]);
    assert.equal(fold([task("task_started", "a"), task("task_updated", "a", { patch: { status: "completed" } })]).state.tasks.size, 0);
  });

  test("records the kind of the last fact, which tells a retry stall from a silent one", () => {
    assert.equal(fold([phase("C"), { type: "system", subtype: "api_retry", attempt: 1 }]).state.lastFact, "api_retry");
  });
});
