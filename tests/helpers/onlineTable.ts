import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { freshMemory } from "../../server/game/tableState.ts";

/**
 * A live table for a unit test, with nothing seated and nothing dealt. A test
 * that reaches `gameState` passes one: the default is deliberately absent.
 */
export function onlineTable(
  overrides: Partial<OnlineGameState> & Pick<OnlineGameState, "roomId">
): OnlineGameState {
  return {
    joinCode: "AAAAAA",
    playerMap: {},
    cumulativeScores: {},
    maxPlayers: 4,
    matchTarget: 21,
    matchLength: "match",
    roundsPlayed: 0,
    matchOver: false,
    ladder: null,
    roundFlags: {},
    abandonedSeats: new Map(),
    botSeatsAtStart: new Set(),
    releasedSeats: new Set(),
    vacatedSeats: new Map(),
    weakSeats: new Set(),
    rematchVotes: new Set(),
    endMatchVotes: new Set(),
    dealFirstSeat: 0,
    moveLog: null,
    pendingResults: [],
    seq: 0,
    ...freshMemory(),
    ...overrides,
  } as OnlineGameState;
}
