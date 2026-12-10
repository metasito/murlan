// Bundled by esbuild into a blank page (tests/e2e/webPerf.spec.ts `bot-move-4x`), so it runs at the page's throttled CPU.
import { mulberry32, simulateMatch } from "../../../lib/game/simulate.ts";
import { autoMoveForSeat } from "../../../lib/game/autoMove.ts";

/** Milliseconds each move of `rounds` seeded four-bot rounds took, timed around the call both tables make. */
export function timeBotMoves(rounds: number): number[] {
  const ms: number[] = [];
  for (let seed = 1; seed <= rounds; seed++)
    simulateMatch({
      seed,
      players: ["A", "B", "C", "D"].map((name) => ({ name, type: "bot" as const })),
      gameMode: "free_for_all",
      length: "single",
      botRng: mulberry32,
      move: (state, seat, botRng) => {
        const from = performance.now();
        const move = autoMoveForSeat(state, seat, "bot", botRng);
        ms.push(performance.now() - from);
        return move;
      },
    });
  return ms;
}
