// When each dealt card leaves the pile and lands, against the lantern mockup's `dealRun` (#1262).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEAL_GATE_OFFSET_MS, dealArrivalsMs, dealEndMs, dealLeaveMs } from "../../lib/timeline/dealTimeline.ts";
import { gateMs } from "../../lib/timeline/turnGates.ts";
import { Motion } from "../../lib/tokens.ts";
import { dealSlotOf } from "../../components/table/dealSlots.ts";
import { blankComments, sourcesUnder } from "../helpers/sourceScan.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLACED_BY = new Set(["DEAL_GATE_OFFSET_MS", "deal.offsetMs"]);

/** The offset every `dealEndMs` call outside its own module passes, as `file: argument`. */
function dealEndOffsets(sources: [string, string][]): string[] {
  return sources
    .filter(([file]) => file !== "lib/timeline/dealTimeline.ts")
    .flatMap(([file, src]) => [...blankComments(src).matchAll(/dealEndMs\(([^(),]+),\s*([^()]+?)\)/g)].map((m) => `${file}: ${m[2]!.trim()}`))
    .sort();
}

describe("the deal's schedule", () => {
  for (const players of [2, 3, 4]) {
    test(`${players} players, 13 cards: the viewer's card i leaves at 40 + 42i, slot j's at 40 + 42i + 10 + 10j, each lands 260 ms later`, () => {
      for (let seat = 0; seat < players; seat++) {
        const slot = dealSlotOf(seat, 0, players);
        const lag = slot === null ? 0 : 10 + 10 * slot;
        const leave = Array.from({ length: 13 }, (_, i) => dealLeaveMs(i, slot));
        assert.deepEqual(leave, Array.from({ length: 13 }, (_, i) => 40 + 42 * i + lag), `seat ${seat}`);
        assert.deepEqual(dealArrivalsMs(13, 600, slot), leave.map((ms) => 600 + ms + 260), `seat ${seat}`);
      }
    });
  }

  test("slots run top, left, right whichever seat the viewer holds", () => {
    assert.deepEqual([0, 1, 2, 3].map((seat) => dealSlotOf(seat, 0, 4)), [null, 2, 0, 1]);
    assert.deepEqual([0, 1, 2, 3].map((seat) => dealSlotOf(seat, 2, 4)), [0, 1, null, 2]);
    assert.deepEqual([0, 1].map((seat) => dealSlotOf(seat, 1, 2)), [0, null]);
    assert.deepEqual([0, 1, 2].map((seat) => dealSlotOf(seat, 0, 3)), [null, 2, 0]);
  });

  test("ends 40 + n·42 + 320 after its offset, n the largest hand: 906 ms for 13", () => {
    assert.equal(dealEndMs([13, 13, 13, 13], 0), 906);
    assert.equal(dealEndMs([14, 13, 13, 14], 600), 600 + 40 + 14 * 42 + 320);
    assert.equal(dealEndMs([], 0), 0);
  });

  test("the server's deal gate places the deal the table's entry beat in", () => {
    assert.equal(DEAL_GATE_OFFSET_MS, Motion.duration.reveal);
    assert.equal(gateMs(["deal"], [13, 14, 13, 14], false), dealEndMs([13, 14, 13, 14], DEAL_GATE_OFFSET_MS));
  });

  test("every deal's end is placed by DEAL_GATE_OFFSET_MS or the deal's own offset, never a copy of the step", () => {
    const offsets = dealEndOffsets(sourcesUnder(ROOT, ["app", "components", "context", "lib", "server", "shared"]));
    assert.ok(offsets.length >= 3, `found only ${offsets.join(", ") || "none"}: the turn gates, the exchange's give arming and the table each place one`);
    assert.deepEqual(offsets.filter((o) => !PLACED_BY.has(o.split(": ")[1]!)), []);
  });

  test("probe: a deal end placed by its own copy of the step is caught", () => {
    const planted = dealEndOffsets([["lib/timeline/planted.ts", "const end = dealEndMs(counts, Motion.duration.reveal);"]]);
    assert.deepEqual(planted, ["lib/timeline/planted.ts: Motion.duration.reveal"]);
  });
  test("ends after every seat's last card has landed", () => {
    for (const players of [2, 3, 4]) {
      const counts = Array(players).fill(13);
      const lastLanding = Math.max(...counts.map((n, seat) => dealArrivalsMs(n, 0, dealSlotOf(seat, 0, players)).at(-1)!));
      assert.ok(dealEndMs(counts, 0) >= lastLanding, `${players} players`);
    }
  });
});
