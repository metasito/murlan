import { resolveRoundEnd } from "../../server/game/onlineGameLogic.ts";
import { createDeck } from "../../lib/game/gameEngine.ts";
import { finishedRound, seat } from "../support/game.ts";

/** Seats 0/2 are team A, 1/3 team B; this round's 3/2/1/0 lands both pairs on the final 51. */
export function drawnTeamsMatch() {
  const players = [0, 0, 0, 8].map((n, i) => seat(i, createDeck().slice(0, n), { team: i % 2 ? "B" : "A" }));
  return resolveRoundEnd({
    state: finishedRound(players, ["p0", "p1", "p2", "p3"], { gameMode: "teams" }),
    playerMap: { 0: "a1", 1: "b1", 2: "a2", 3: "b2" },
    cumulativeScores: { a1: 24, b1: 25, a2: 23, b2: 24 },
    matchTarget: 51,
    matchLength: "match",
    gameMode: "teams",
    roundFlags: {},
    abandonedSeats: new Map(),
  });
}
