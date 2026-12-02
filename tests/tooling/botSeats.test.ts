// tests/tooling/botSeats.test.ts — two seats driven at once (`driveSeats`). The waiting seat's
// table holds still for as long as the acting seat searches, so its stall clock must not run
// then; and a table nobody is acting on must still read as stalled.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { comboSizesToTry, isStalled, newSeatActivity } from "../e2e/helpers/bot.ts";

const STALL_MS = 15_000;

describe("the stall clock across seats", () => {
  test("a table nobody is acting on stalls once it has held still past the limit", () => {
    const seats = newSeatActivity(0);
    assert.equal(isStalled(STALL_MS, 0, STALL_MS, seats), false);
    assert.equal(isStalled(STALL_MS + 1, 0, STALL_MS, seats), true);
  });

  test("while another seat is searching its hand, the waiting seat is not stalled", () => {
    const seats = newSeatActivity(0);
    seats.busy = 1;
    assert.equal(isStalled(60_000, 0, STALL_MS, seats), false);
  });

  test("once the search ends the clock runs from its end, not from the last table change", () => {
    const seats = newSeatActivity(0);
    seats.idleSince = 40_000;
    assert.equal(isStalled(40_000 + STALL_MS, 0, STALL_MS, seats), false);
    assert.equal(isStalled(40_000 + STALL_MS + 1, 0, STALL_MS, seats), true);
  });

  test("one seat alone keeps the clock it always had", () => {
    assert.equal(isStalled(STALL_MS + 1, 0, STALL_MS), true);
  });
});

test("no spec drives two seats on two stall clocks", () => {
  const dir = path.join(import.meta.dirname, "../e2e");
  const apart = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".spec.ts") && /Promise\.all\([^;]*driveGameToCompletion/s.test(fs.readFileSync(path.join(dir, f), "utf8")));
  assert.deepEqual(apart, [], "drive the seats together with driveSeats");
});

describe("which combinations a reply tries after the singles", () => {
  const reply = (play: string) => `È il tuo turno. Luan ha giocato ${play}. Luan ha 9 carte in mano. Hai 9 carte in mano.`;

  test("against a single only a bomb can follow (docs/GAME-RULES.md §5)", () => {
    assert.deepEqual(comboSizesToTry(reply("2 di Cuori")), [4]);
  });

  test("against a pair, a pair or a bomb", () => {
    assert.deepEqual(comboSizesToTry(reply("coppia di Donna")), [2, 4]);
  });

  test("a lead may open with any shape", () => {
    assert.deepEqual(comboSizesToTry("È il tuo turno. Nessuna carta sul tavolo. Hai 9 carte in mano."), [2, 3, 4]);
  });
});
