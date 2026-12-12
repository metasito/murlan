// PROTOTYPE: the seeded round plays the same whatever the bots draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { actingSeat, applyMove } from "../../../lib/game/gameEngine.ts";
import { offlineBotMove } from "../../../lib/game/autoMove.ts";
import { mulberry32 } from "../../../lib/game/simulate.ts";
import { offlineSave } from "../helpers/offlineSeed.ts";
import { HOLDING, VIEWER_PLAYS } from "./script.ts";

function playOut(random: () => number): string[] {
  let state = offlineSave({ seats: 4, holding: HOLDING }).gameState;
  const log: string[] = [];
  let next = 0;
  for (let i = 0; i < 60 && !state.roundOver; i++) {
    const seat = actingSeat(state);
    if (seat === 0) {
      const cardIds = VIEWER_PLAYS[next++]!;
      const r = applyMove(state, 0, { kind: "play", cardIds });
      if (!r.ok) throw new Error(`viewer ${cardIds.join("+")}: ${r.code}`);
      log.push(`0:${cardIds.join("+")}`);
      state = r.state;
    } else {
      const bot = offlineBotMove(state, random)!;
      const m = bot.move as { kind: string; combo?: { cards: { id: string }[] } };
      log.push(`${seat}:${m.combo ? m.combo.cards.map((c) => c.id).join("+") : m.kind}`);
      state = bot.state;
    }
  }
  assert.ok(state.roundOver, `round not over: ${log.join(" ")}`);
  return log;
}

test("the seeded round", () => {
  const draws = [() => 0, () => 0.99999, () => 0.5, ...Array.from({ length: 8 }, (_, i) => mulberry32(i + 1))];
  const logs = draws.map((d) => playOut(d).join(" "));
  console.log(logs[0]);
  assert.equal(new Set(logs).size, 1, logs.join("\n"));
});
