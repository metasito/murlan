import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";

import { armTurn, armTurnIfIdle } from "../../server/game/gameTurn.ts";
import { dealRound } from "../../server/game/dealRound.ts";
import { fromEnvelope, toEnvelope } from "../../server/game/tableState.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { botMoveDelayMs, clearRoomTimers, deadline } from "../../server/game/gameTimers.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { startRound, type GameState } from "../../lib/game/gameEngine.ts";
import { aThreePlayed, dealtBots, state } from "../support/game.ts";
import { dealEndMs } from "../../lib/timeline/dealTimeline.ts";
import { Motion } from "../../lib/tokens.ts";

let restoreClock = () => {};

const ROOM = "bot-waits-for-deal-room";
const { rt } = recordingRuntime();

/** Arms a table of bots, freshly dealt unless `over` says otherwise, and answers how long its opener waits. */
function openerWait(seats: number, over: Partial<GameState> = {}) {
  const clock = fakeClock();
  restoreClock = installClock(clock);
  const gameState = state({ players: dealtBots(seats), startReason: { type: "start_card", playerIdx: 0 }, ...over });
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, gameState }));
  armTurn(rt, ROOM);
  return { waits: deadline("bot", ROOM)! - clock.now(), counts: gameState.players.map((p) => p.hand.length) };
}

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
  restoreClock();
});

describe("a vacant opener waits out the deal (#1726)", () => {
  for (const seats of [4, 2]) {
    test(`${seats} bots, no exchange: the first play lands at dealEndMs, then the think`, () => {
      const { waits, counts } = openerWait(seats);
      const floor = dealEndMs(counts, Motion.duration.reveal);
      assert.ok(floor > botMoveDelayMs(), "the deal outlasts the bot's think delay");
      assert.equal(waits, floor + botMoveDelayMs());
    });
  }

  test("a round already in play keeps the bot's own delay", () => {
    const inPlay = { playedRanks: aThreePlayed(), lastMove: { seq: 1, kind: "play", seat: 3 } } as const;
    assert.equal(openerWait(4, inPlay).waits, botMoveDelayMs());
  });
});

for (const intoDealMs of [1_000, 60_000]) {
  test(`a restart ${intoDealMs} ms into the deal re-arms the bot for what is left of it, then the think`, async () => {
    const clock = fakeClock();
    restoreClock = installClock(clock);
    const rows: unknown[] = [];
    const { rt: dealing, writes } = recordingRuntime({
      writers: { persistGameState: async (_roomId, game) => void rows.push(JSON.parse(JSON.stringify(toEnvelope(game)))) },
    });
    const seats = [0, 1, 2, 3].map((i) => ({ name: `B${i}`, type: "bot" as const, id: `player_${i}` }));
    const game = onlineTable({ roomId: ROOM, gameState: startRound(seats, "free_for_all") });
    activeGames.set(ROOM, game);
    await dealRound(dealing, game, startRound(seats, "free_for_all"));
    assert.equal(writes("persistGameState").length, 1, "the deal is written once, and the stamp rides that write");
    const floor = dealEndMs(
      game.gameState.players.map((p) => p.hand.length),
      Motion.duration.reveal
    );

    clearRoomTimers(ROOM);
    activeGames.delete(ROOM);
    clock.advance(intoDealMs);
    const restored = fromEnvelope({ roomId: ROOM, gameState: rows.at(-1) });
    assert.ok(restored.ok);
    activeGames.set(ROOM, restored.game);
    armTurnIfIdle(rt, ROOM);

    assert.equal(deadline("bot", ROOM)! - clock.now(), Math.max(0, floor - intoDealMs) + botMoveDelayMs());
  });
}
