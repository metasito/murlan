import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { freshMemory } from "../../server/game/tableState.ts";
import { startRound } from "../../lib/game/gameEngine.ts";
import { midRound, seated } from "../support/game.ts";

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

/** Ana, account `ana`, dealt a first round against a seat with nobody in it. */
export const dealtTable = (roomId: string, overrides: Partial<OnlineGameState> = {}): OnlineGameState => {
  const seats = ["Ana", "B1"].map((name, i) => ({ name, type: "human" as const, id: `player_${i}` }));
  return onlineTable({ roomId, playerMap: { 0: "ana" }, gameState: startRound(seats, "free_for_all"), ...overrides });
};

/** Alice, Carl and Dee playing on beside the bot that has Drita's seat, 1, which is hers to reclaim. */
export function tableDritaLeft(
  overrides: Partial<OnlineGameState> & Pick<OnlineGameState, "roomId">
): OnlineGameState {
  const players = seated("Alice", "Drita", "Carl", "Dee");
  players[1]!.type = "bot";
  return onlineTable({
    gameState: midRound({ players }),
    playerMap: { 0: "alice", 2: "carl", 3: "dee" },
    vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    ...overrides,
  });
}
