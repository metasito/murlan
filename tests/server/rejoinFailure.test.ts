// tests/server/rejoinFailure.test.ts — what `game:rejoin_failed` carries, without a database:
// the { code, message } a client renders, and the roomId its stale-reply guard matches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rejoinFailure } from "../../server/socket/rejoinFailure.ts";
import { payload } from "../../server/shared/payload.ts";
import { disconnectGraceMs } from "../../server/game/gameTimers.ts";
import { DISCONNECT_GRACE_MS, REJOIN_LIMIT, notAnAnswer, rejoinEnds, rejoinRetryIn, resendIntent } from "../../shared/rejoin.ts";
import { INTENT_ACK_TIMEOUT_MS } from "../../lib/sendIntent.ts";
import { rejoinRun } from "../support/rejoinRun.ts";

const SOCKET_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "server", "socket");

test("a refusal the table gave is sent as its rendered payload, with the roomId", () => {
  const graceMs = disconnectGraceMs();
  assert.deepEqual(rejoinFailure("SEAT_RELEASED", "R1"), { ...payload("SEAT_RELEASED"), roomId: "R1", graceMs });
  assert.deepEqual(rejoinFailure("NO_LIVE_GAME", "R1"), { ...payload("GAME_NOT_FOUND"), roomId: "R1", graceMs });
});

test("a code the table has no reason for is a server error, and a roomId that is not a string is dropped", () => {
  assert.deepEqual(rejoinFailure("constructor", 42), { ...payload("SERVER_ERROR"), roomId: undefined, graceMs: disconnectGraceMs() });
});

test("every refusal carries the grace this process holds a seat for after its player drops", () => {
  const codes = ["TABLE_UNREACHABLE", "UNKNOWN_ACTION", "RATE_LIMITED", "UNAUTHORIZED", "SEAT_RELEASED", "SEATED_ELSEWHERE", "NO_LIVE_GAME", "GAME_NO_LONGER_VALID", "INVALID_PAYLOAD", "SERVER_ERROR", "constructor"];
  const prior = process.env.MURLAN_DISCONNECT_GRACE_MS;
  try {
    process.env.MURLAN_DISCONNECT_GRACE_MS = "1234";
    for (const c of codes) assert.equal(rejoinFailure(c, "R1").graceMs, 1234, c);
    delete process.env.MURLAN_DISCONNECT_GRACE_MS;
    for (const c of codes) assert.equal(rejoinFailure(c, "R1").graceMs, DISCONNECT_GRACE_MS, c);
  } finally {
    if (prior === undefined) delete process.env.MURLAN_DISCONNECT_GRACE_MS;
    else process.env.MURLAN_DISCONNECT_GRACE_MS = prior;
  }
});

test("the rejoin failure is emitted from one place, through rejoinFailure()", () => {
  const sites = ["socket.ts", "socketRooms.ts", "socketGameplay.ts", "rejoinFailure.ts"]
    .flatMap((f) => readFileSync(path.join(SOCKET_DIR, f), "utf8").split("\n"))
    .filter((line) => line.includes('"game:rejoin_failed"'));
  assert.equal(sites.length, 1, "a second emit is a second contract");
  assert.match(sites[0]!, /rejoinFailure\(/, `the emit does not send what rejoinFailure() builds: ${sites[0]!.trim()}`);
});

test("both rejoin registrations take their limit from REJOIN_LIMIT", () => {
  for (const [file, event] of [["socketGameplay.ts", "game:rejoin"], ["socketRooms.ts", "room:rejoin"]] as const) {
    const source = readFileSync(path.join(SOCKET_DIR, file), "utf8");
    const start = source.indexOf(`"${event}"`);
    assert.ok(start >= 0, `${file} no longer registers ${event}`);
    const block = source.slice(start, source.indexOf("onEvent(", start));
    assert.match(block, /REJOIN_LIMIT/, `${event} carries its own limit`);
  }
});

test("a table that could not be asked is sent as itself, never as a verdict", () => {
  const graceMs = disconnectGraceMs();
  assert.deepEqual(rejoinFailure("TABLE_UNREACHABLE", "R1"), { ...payload("TABLE_UNREACHABLE"), roomId: "R1", graceMs });
  assert.deepEqual(rejoinFailure("UNKNOWN_ACTION", "R1"), { ...payload("TABLE_UNREACHABLE"), roomId: "R1", graceMs });
  assert.deepEqual(rejoinFailure("RATE_LIMITED", "R1"), { ...payload("RATE_LIMITED"), roomId: "R1", graceMs });
});

test("only the table's verdicts end a rejoin", () => {
  for (const c of ["UNAUTHORIZED", "SEAT_RELEASED", "SEATED_ELSEWHERE", "GAME_NOT_FOUND", "GAME_NO_LONGER_VALID", "INVALID_PAYLOAD"]) assert.equal(rejoinEnds(c), true, c);
  for (const c of ["TABLE_UNREACHABLE", "RATE_LIMITED", "SERVER_ERROR", "SOMETHING_NEW", undefined]) assert.equal(rejoinEnds(c), false, String(c));
});

test("the server's grace is the length the client's run is bounded by", () => {
  assert.equal(disconnectGraceMs(), DISCONNECT_GRACE_MS); // env unset: the shipped default
});

test("a refusal nobody listed is retried by a rejoin and is the answer to any other ask", () => {
  for (const c of ["SOMETHING_NEW", "constructor"]) {
    assert.equal(rejoinEnds(c), false, c);
    assert.equal(notAnAnswer(c), false, c);
  }
  for (const c of ["NOT_AT_A_TABLE", "TABLE_UNREACHABLE", "UNKNOWN_ACTION", "RATE_LIMITED", "SERVER_ERROR"]) assert.equal(notAnAnswer(c), true, c);
});

test("an intent is resent only on a refusal that proves nothing was applied", () => {
  for (const c of ["NOT_AT_A_TABLE", "TABLE_UNREACHABLE", "UNKNOWN_ACTION"]) assert.equal(resendIntent(c), true, c);
  for (const c of ["RATE_LIMITED", "SERVER_ERROR", "SOMETHING_NEW", "ROOM_NOT_FOUND", undefined]) assert.equal(resendIntent(c), false, String(c));
});

test("a run has a floor, never speeds up, fits the limit, and its last answer lands within a grace of its start", () => {
  for (const answerMs of [0, INTENT_ACK_TIMEOUT_MS]) {
    const d = rejoinRun(answerMs);
    assert.ok(d.length > 0);
    assert.ok(d.every((ms) => ms >= 2_000));
    assert.ok(d.every((ms, i) => i === 0 || ms >= d[i - 1]!));
    assert.ok(1 + d.length <= REJOIN_LIMIT.limit / 2);
    const lastAnswered = d.reduce((a, b) => a + b, 0) + (d.length + 1) * answerMs;
    assert.ok(lastAnswered <= DISCONNECT_GRACE_MS, `${answerMs} ms answers: the run lasts longer than the grace`);
  }
});

test("a run asks no later than the grace allows for the answer", () => {
  const grace = DISCONNECT_GRACE_MS;
  assert.equal(rejoinRetryIn(0, grace - 2_000 - INTENT_ACK_TIMEOUT_MS, INTENT_ACK_TIMEOUT_MS, grace), 2_000);
  assert.equal(rejoinRetryIn(0, grace - 2_000 - INTENT_ACK_TIMEOUT_MS + 1, INTENT_ACK_TIMEOUT_MS, grace), undefined);
  assert.equal(rejoinRetryIn(99, 0, 0, grace), rejoinRetryIn(3, 0, 0, grace));
  assert.equal(rejoinRetryIn(0, 0, 0, 1_999), undefined);
});
