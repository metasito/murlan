// tests/tooling/loadStats.test.ts — the load harness cannot be aimed carelessly,
// and its report cannot pass on no samples.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOAD_CAPS,
  errorRate,
  gateVerdict,
  parseLoadArgs,
  percentile,
  planLine,
  summarizeLatencies,
  type LoadReport,
} from "../soak/loadStats.ts";

const ok = (argv: string[]) => {
  const parsed = parseLoadArgs(argv);
  assert.ok(parsed.ok, parsed.ok ? "" : parsed.error);
  return parsed.options;
};
const refused = (argv: string[]) => {
  const parsed = parseLoadArgs(argv);
  assert.equal(parsed.ok, false, JSON.stringify(argv));
  return parsed.ok ? "" : parsed.error;
};

test("caps refuse what a flag asks beyond them", () => {
  assert.match(refused(["--url", "http://127.0.0.1:5000", "--sockets", String(LOAD_CAPS.sockets + 4)]), /cap/);
  assert.match(refused(["--url", "http://127.0.0.1:5000", "--duration-sec", "601"]), /cap/);
  assert.match(refused(["--url", "http://127.0.0.1:5000", "--ramp-per-sec", "101"]), /cap/);
  assert.match(refused(["--url", "http://127.0.0.1:5000", "--sockets", "42"]), /multiple of 4/);
});

test("a non-local target needs its hostname typed back; localhost does not", () => {
  assert.match(refused(["--url", "https://staging.example.test"]), /--staging-confirm staging\.example\.test/);
  assert.match(refused(["--url", "https://staging.example.test", "--staging-confirm", "prod.example.test"]), /staging-confirm/);
  assert.equal(ok(["--url", "https://staging.example.test", "--staging-confirm", "staging.example.test"]).url, "https://staging.example.test");
  assert.equal(ok(["--url", "http://127.0.0.1:5000/"]).url, "http://127.0.0.1:5000");
  assert.match(refused(["--url", "https://user:pw@127.0.0.1:5000"]), /credentials/);
});

test("dry-run needs no url and opens nothing; a real run does", () => {
  assert.equal(ok(["--dry-run", "--sockets", "500"]).dryRun, true);
  assert.match(refused(["--sockets", "500"]), /--url is required/);
  assert.match(planLine(ok(["--dry-run", "--sockets", "500"])), /500 sockets = 125 tables/);
});

test("percentiles are nearest-rank and null on no samples", () => {
  const samples = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(samples, 50), 50);
  assert.equal(percentile(samples, 95), 95);
  assert.equal(percentile(samples, 99), 99);
  assert.equal(percentile([], 99), null);
  assert.deepEqual(summarizeLatencies([]), { count: 0, p50: null, p95: null, p99: null, max: null });
});

const report = (over: Partial<LoadReport>): LoadReport => ({
  socketsRequested: 40,
  socketsConnected: 40,
  tablesRequested: 10,
  tablesStarted: 10,
  tablesPlaying: 10,
  tablesWithMoves: 10,
  roundsCompleted: 12,
  movesAcked: 10_000,
  errors: {},
  ackMs: summarizeLatencies([10, 20, 30]),
  connectMs: summarizeLatencies([50]),
  ...over,
});

test("gates fail on an empty run, a slow p99 and a dirty error rate — and pass a clean one", () => {
  assert.equal(gateVerdict(report({})).ok, true);
  assert.match(gateVerdict(report({ movesAcked: 0, ackMs: summarizeLatencies([]) })).failures.join(), /nothing was measured/);
  assert.match(gateVerdict(report({ socketsConnected: 39 })).failures.join(), /39\/40/);
  assert.match(gateVerdict(report({ ackMs: summarizeLatencies([300]) })).failures.join(), /p99 300\.0ms/);
  const dirty = report({ movesAcked: 100, errors: { "ack-timeout": 1 } });
  assert.ok(errorRate(dirty) > 0.001);
  assert.match(gateVerdict(dirty).failures.join(), /error rate/);
});

test("production is refused even with its hostname typed back", () => {
  assert.match(
    refused(["--url", "https://prod.example.test", "--staging-confirm", "prod.example.test"]),
    /refuses production outright/
  );
  assert.match(refused(["--url", "https://live.example.test", "--staging-confirm", "live.example.test"]), /production/);
});

test("gates fail when tables never actually play, stall, or never finish a round", () => {
  assert.match(gateVerdict(report({ tablesPlaying: 9 })).failures.join(), /9\/10 tables actually playing/);
  assert.match(gateVerdict(report({ tablesWithMoves: 7 })).failures.join(), /7\/10 playing tables acked a move/);
  assert.match(gateVerdict(report({ roundsCompleted: 0 })).failures.join(), /no round completed/);
});

test("a timed-out operation fails the gate in its own right, not diluted by volume", () => {
  const oneTimeout = report({ movesAcked: 1_000_000, errors: { "ack-timeout": 1 } });
  assert.ok(errorRate(oneTimeout) < 0.001, "the error rate alone would pass this run");
  assert.match(gateVerdict(oneTimeout).failures.join(), /1 operation\(s\) timed out/);
  assert.match(gateVerdict(report({ errors: { "state-unanswered": 4 } })).failures.join(), /4 operation/);
  assert.match(gateVerdict(report({ errors: { "ramp-deadline": 8 } })).failures.join(), /8 operation/);
});

test("a mid-run disconnect fails the gate in its own right, not diluted by volume", () => {
  // Planted: one seat dropped in a run that acked a million moves. The
  // error rate passes it; the gate must not — the seat the server dropped is load
  // the instance did not hold, and reconnection is off, so it never
  // came back.
  const oneDrop = report({ movesAcked: 1_000_000, errors: { "socket-disconnected": 1 } });
  assert.ok(errorRate(oneDrop) < 0.001, "the error rate alone would pass this run");
  const verdict = gateVerdict(oneDrop);
  assert.equal(verdict.ok, false);
  assert.match(verdict.failures.join(), /1 socket\(s\) disconnected mid-run/);
  assert.match(
    gateVerdict(report({ errors: { "socket-disconnected": 40 } })).failures.join(),
    /40 socket\(s\) disconnected mid-run/
  );
});
