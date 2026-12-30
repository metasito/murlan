// tests/tooling/botSeats.test.ts — two seats driven at once (`driveSeats`). The waiting seat's
// table holds still for as long as the acting seat searches, so its stall clock must not run
// then; and a table nobody is acting on must still read as stalled.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { choosing, comboSizesToTry, isStalled, newSeatActivity } from "../e2e/helpers/bot.ts";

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

test("a seat that polls without acting leaves the shared clock running", async () => {
  const seats = newSeatActivity(0);
  for (let i = 0; i < 3; i++) await choosing(seats, async () => false, (gave) => gave);
  assert.equal(seats.busy, 0);
  assert.equal(isStalled(STALL_MS + 1, 0, STALL_MS, seats), true);
});

test("a seat that acted restarts the shared clock from the end of its choice", async () => {
  const seats = newSeatActivity(0);
  const before = Date.now();
  await choosing(seats, async () => "passed", (action) => action !== null);
  assert.ok(seats.idleSince >= before);
});

// Every reference to the one-seat driver, or to its held-clock form, anywhere under tests/e2e, pinned exactly: bot.ts holds its
// definition and `driveSeats`' own call; each other file drives one seat (an import and a call).
const ONE_SEAT_REFERENCES: Record<string, number> = {
  "helpers/bot.ts": 2,
  "helpers/heldGame.ts": 3,
  "helpers/motionPath.ts": 1,
  "helpers/offlineRound.ts": 3,
  "iconGlyphs.spec.ts": 2,
  "leftTable.spec.ts": 2,
  "offlineMatch.spec.ts": 2,
  "online.spec.ts": 2,
  "resultActions.spec.ts": 2,
  "resultCutout.spec.ts": 2,
  "tapTargets.spec.ts": 2,
  "tapTargetsOnlineRound.spec.ts": 2,
  "tapTargetsVotes.spec.ts": 2,
  "webPerf.spec.ts": 5,
};

function oneSeatReferences(dir: string): Record<string, number> {
  const found: Record<string, number> = {};
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const file = path.join(entry.parentPath, entry.name);
    const n = fs.readFileSync(file, "utf8").match(/\bdrive(?:GameToCompletion|HeldGame)\b/g)?.length ?? 0;
    if (n > 0) found[path.relative(dir, file).split(path.sep).join("/")] = n;
  }
  return found;
}

test("no seat is driven alone except the pinned single-seat callers; two seats go through driveSeats", () => {
  assert.deepEqual(oneSeatReferences(path.join(import.meta.dirname, "../e2e")), ONE_SEAT_REFERENCES);
});

describe("which combinations a reply tries after the singles", () => {
  const reply = (play: string) => `È il tuo turno. Luan ha giocato ${play}. Luan ha 9 carte in mano. Hai 9 carte in mano.`;

  test("against a single only a bomb can follow (docs/product/GAME-RULES.md §5)", () => {
    assert.deepEqual(comboSizesToTry(reply("2 di Cuori")), [4]);
  });

  test("against a pair, a pair or a bomb", () => {
    assert.deepEqual(comboSizesToTry(reply("coppia di Donna")), [2, 4]);
  });

  test("a lead may open with any shape", () => {
    assert.deepEqual(comboSizesToTry("È il tuo turno. Nessuna carta sul tavolo. Hai 9 carte in mano."), [2, 3, 4]);
  });
});
