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
import { REJOIN_LIMIT, REJOIN_RETRY_DELAYS_MS, rejoinEnds } from "../../shared/rejoin.ts";

const SOCKET_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "server", "socket");

test("a refusal the table gave is sent as its rendered payload, with the roomId", () => {
  assert.deepEqual(rejoinFailure("SEAT_RELEASED", "R1"), { ...payload("SEAT_RELEASED"), roomId: "R1" });
  assert.deepEqual(rejoinFailure("NO_LIVE_GAME", "R1"), { ...payload("GAME_NOT_FOUND"), roomId: "R1" });
});

test("a code the table has no reason for is a server error, and a roomId that is not a string is dropped", () => {
  assert.deepEqual(rejoinFailure("constructor", 42), { ...payload("SERVER_ERROR"), roomId: undefined });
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
  assert.deepEqual(rejoinFailure("TABLE_UNREACHABLE", "R1"), { ...payload("TABLE_UNREACHABLE"), roomId: "R1" });
  assert.deepEqual(rejoinFailure("UNKNOWN_ACTION", "R1"), { ...payload("TABLE_UNREACHABLE"), roomId: "R1" });
  assert.deepEqual(rejoinFailure("RATE_LIMITED", "R1"), { ...payload("RATE_LIMITED"), roomId: "R1" });
});

test("only the table's verdicts end a rejoin", () => {
  for (const c of ["UNAUTHORIZED", "SEAT_RELEASED", "GAME_NOT_FOUND", "GAME_NO_LONGER_VALID", "INVALID_PAYLOAD"]) assert.equal(rejoinEnds(c), true, c);
  for (const c of ["TABLE_UNREACHABLE", "RATE_LIMITED", "SERVER_ERROR", "SOMETHING_NEW", undefined]) assert.equal(rejoinEnds(c), false, String(c));
});

test("the retry schedule has a floor, never speeds up, and fits the limit and the grace", () => {
  const d = REJOIN_RETRY_DELAYS_MS;
  assert.ok(d.length > 0);
  assert.ok(d.every((ms) => ms >= 2_000));
  assert.ok(d.every((ms, i) => i === 0 || ms >= d[i - 1]!));
  assert.ok(1 + d.length <= REJOIN_LIMIT.limit / 2);
  const total = d.reduce((a, b) => a + b, 0);
  assert.ok(total <= REJOIN_LIMIT.windowMs);
  assert.ok(total <= disconnectGraceMs()); // env unset: the shipped default
});
