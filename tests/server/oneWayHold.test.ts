// The server holds the first move of a one-way exchange's loser until the table's ceremony has told it,
// as it holds the opener's after two Jokers: a bot waits it out, a human's AFK window starts after it.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";

import { armTurn } from "../../server/game/gameTurn.ts";
import { afkTimeoutMs, botMoveDelayMs, clearRoomTimers, deadline } from "../../server/game/gameTimers.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import type { GameState } from "../../lib/game/gameEngine.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { aThreePlayed, card, dealtBots, state } from "../support/game.ts";
import { exchangeGiveDelayMs } from "../../lib/timeline/exchangeTimeline.ts";
import { gateMs } from "../../lib/timeline/turnGates.ts";

const ROOM = "one-way-hold-room";
const WINNER = 0;
const LOSER = 1;
const oneWay = { kind: "settled", winnerIdx: WINNER, loserIdx: LOSER, cardFromLoser: card("2", "spades") } as const;
const twoWay = { ...oneWay, cardToLoser: card("5", "hearts") };
const { rt } = recordingRuntime();
let restoreClock = () => {};

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
  restoreClock();
});

/** The loser on move at a table of bots just dealt, `over` aside, with its clock armed. */
function arm(seats: number, over: Partial<GameState>, playerMap: Record<number, string> = {}) {
  const clock = fakeClock();
  restoreClock = installClock(clock);
  const gameState = state({
    players: dealtBots(seats),
    currentTurnIndex: LOSER,
    lastPlayedBy: LOSER,
    startReason: { type: "lost_round", playerIdx: LOSER },
    ...over,
  });
  const game = onlineTable({ roomId: ROOM, gameState, playerMap });
  activeGames.set(ROOM, game);
  armTurn(rt, ROOM);
  const at = deadline("bot", ROOM);
  return { clock, game, botWaits: at! - clock.now(), counts: gameState.players.map((p) => p.hand.length) };
}

describe("a one-way exchange's loser leads once the ceremony has told it", () => {
  for (const seats of [4, 3]) {
    test(`${seats} seats: a bot loser's first move waits the deal, the receive and the beat, then thinks`, () => {
      const { botWaits, counts } = arm(seats, { exchangePhase: oneWay });
      const gates = gateMs(["deal", "oneWay"], counts, false);
      assert.ok(gates > exchangeGiveDelayMs(counts), "longer than a giveback's own wait");
      assert.equal(botWaits, gates + botMoveDelayMs());
    });
  }

  test("a human loser's window runs on its own: the ceremony is inside it, as for two Jokers", () => {
    const { clock, game } = arm(3, { exchangePhase: oneWay }, { [LOSER]: "u1" });
    assert.equal(game.turnDeadlineMs! - clock.now(), gateMs(["opening"], [], false) + afkTimeoutMs());
  });

  test("a round already in play keeps the bot's own delay", () => {
    const played = { playedRanks: aThreePlayed(), lastMove: { seq: 1, kind: "play", seat: LOSER } } as const;
    assert.equal(arm(4, { exchangePhase: oneWay, ...played }).botWaits, botMoveDelayMs());
  });

  test("a two-way exchange's close is not held as a one-way one", () => {
    const { botWaits, counts } = arm(4, { exchangePhase: twoWay });
    assert.ok(botWaits < gateMs(["deal", "oneWay"], counts, false), `${botWaits} ms`);
  });
});
