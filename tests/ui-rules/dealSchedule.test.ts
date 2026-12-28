// When each dealt card leaves the pile and lands.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { DEAL_FLIGHT_MS, DEAL_GATE_OFFSET_MS, dealArrivalsMs, dealEndMs, dealLeaveMs, dealOpensMs } from "../../lib/timeline/dealTimeline.ts";
import { gateMs } from "../../lib/timeline/turnGates.ts";
import { Motion } from "../../lib/tokens.ts";
import { dealSlotOf } from "../../components/table/dealSlots.ts";
import { sourcesUnder } from "../helpers/sourceScan.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLACED_BY = new Set(["DEAL_GATE_OFFSET_MS", "deal.offsetMs", "last.offsetMs"]);

/** The offset every `dealEndMs` call outside its own module passes, as `[file, argument]`. */
function dealEndOffsets(sources: [string, string][]): [string, string][] {
  const found: [string, string][] = [];
  for (const [file, src] of sources) {
    if (file === "lib/timeline/dealTimeline.ts") continue;
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && n.expression.getText() === "dealEndMs") found.push([file, n.arguments[1]?.getText() ?? "(none)"]);
      ts.forEachChild(n, visit);
    };
    visit(ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  }
  return found;
}

const misplaced = (offsets: [string, string][]): string[] => offsets.filter(([, offset]) => !PLACED_BY.has(offset)).map(([file, offset]) => `${file}: ${offset}`);

describe("the deal's schedule", () => {
  const gaps = (rounds: number) => Array.from({ length: rounds - 1 }, (_, i) => dealLeaveMs(i + 1, null, rounds) - dealLeaveMs(i, null, rounds));

  test("the first card waits for the shuffle, and the rounds that follow take the mean step in all", () => {
    for (const rounds of [13, 14]) {
      assert.equal(dealLeaveMs(0, null, rounds), Motion.deal.shuffle);
      assert.ok(Math.abs(dealLeaveMs(rounds - 1, null, rounds) - Motion.deal.shuffle - (rounds - 1) * Motion.stagger.deal) <= 1);
    }
  });

  test("a longer hand is dealt faster, not for longer", () => {
    assert.ok(Math.abs(dealLeaveMs(17, null, 18) - Motion.deal.shuffle - Motion.deal.most) <= 1);
  });

  test("the rhythm quickens to the middle and slows to the end, never by a jump, and never to a rattle", () => {
    for (const rounds of [13, 14, 18]) {
      const g = gaps(rounds);
      const middle = Math.floor(g.length / 2);
      for (let i = 1; i < g.length; i++) {
        if (i < middle) assert.ok(g[i] <= g[i - 1] + 1, `${rounds} rounds, gap ${i}`);
        if (i > middle) assert.ok(g[i] >= g[i - 1] - 1, `${rounds} rounds, gap ${i}`);
        assert.ok(Math.abs(g[i] - g[i - 1]) < g[i] / 4, `${rounds} rounds, gap ${i} jumps from ${g[i - 1]} to ${g[i]}`);
      }
      assert.ok(Math.min(...g) >= 60, `${Math.min(...g)} ms`);
    }
  });

  test("each seat is dealt to in its turn, before the next round begins, and every card glides alike", () => {
    const rounds = 14;
    for (let round = 0; round < rounds - 1; round++) {
      const turn = [null, 0, 1, 2].map((slot) => dealLeaveMs(round, slot, rounds));
      assert.deepEqual([...turn].sort((a, b) => a - b), turn);
      assert.ok(turn[3] < dealLeaveMs(round + 1, null, rounds) + 12, `round ${round}`);
    }
    assert.deepEqual(dealArrivalsMs(13, 600, 1, rounds), Array.from({ length: 13 }, (_, i) => 600 + dealLeaveMs(i, 1, rounds) + DEAL_FLIGHT_MS));
  });

  test("slots run top, left, right whichever seat the viewer holds", () => {
    assert.deepEqual([0, 1, 2, 3].map((seat) => dealSlotOf(seat, 0, 4)), [null, 2, 0, 1]);
    assert.deepEqual([0, 1, 2, 3].map((seat) => dealSlotOf(seat, 2, 4)), [0, 1, null, 2]);
    assert.deepEqual([0, 1].map((seat) => dealSlotOf(seat, 1, 2)), [0, null]);
    assert.deepEqual([0, 1, 2].map((seat) => dealSlotOf(seat, 0, 3)), [null, 2, 0]);
  });

  test("ends once the hand has fanned open, after the last card is down", () => {
    assert.equal(dealEndMs([14, 13, 13, 14], 600), dealOpensMs(14, 600) + Motion.deal.open);
    assert.equal(dealEndMs([], 0), 0);
  });

  test("the server's deal gate places the deal the table's entry beat in", () => {
    assert.equal(DEAL_GATE_OFFSET_MS, Motion.duration.reveal);
    assert.equal(gateMs(["deal"], [13, 14, 13, 14], false), dealEndMs([13, 14, 13, 14], DEAL_GATE_OFFSET_MS));
  });

  test("every deal's end is placed by DEAL_GATE_OFFSET_MS or the deal's own offset, never a copy of the step", () => {
    const offsets = dealEndOffsets(sourcesUnder(ROOT, ["app", "components", "context", "lib", "server", "shared"]));
    assert.ok(offsets.length >= 3, `found only ${offsets.join(", ") || "none"}: the turn gates, the exchange's give arming and the table each place one`);
    assert.deepEqual(misplaced(offsets), []);
  });

  test("probe: a deal end placed by its own copy of the step is caught, whatever its arguments call", () => {
    const planted = `
      const a = dealEndMs(counts, Motion.duration.reveal);
      const b = dealEndMs(players.map(handCountOf), Motion.duration.reveal);
      const c = dealEndMs(counts, motionMs("reveal", reduceMotion));
      const d = dealEndMs(counts, DEAL_GATE_OFFSET_MS);`;
    assert.deepEqual(misplaced(dealEndOffsets([["planted.ts", planted]])), [
      "planted.ts: Motion.duration.reveal",
      "planted.ts: Motion.duration.reveal",
      'planted.ts: motionMs("reveal", reduceMotion)',
    ]);
  });

  test("ends after every seat's last card has landed", () => {
    for (const players of [2, 3, 4]) {
      const counts = Array(players).fill(13);
      const lastLanding = Math.max(...counts.map((n, seat) => dealArrivalsMs(n, 0, dealSlotOf(seat, 0, players), 13).at(-1)!));
      assert.ok(dealOpensMs(13, 0) >= lastLanding, `${players} players`);
    }
  });
});
