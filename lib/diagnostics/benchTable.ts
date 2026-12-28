import { startRound, type GameState } from "@/lib/game/gameEngine";
import { offlineBotMove } from "@/lib/game/autoMove";
import { mulberry32 } from "@/lib/game/simulate";
import type { BenchContext } from "./bench";
import { diag } from "./index";

export function benchTable(): GameState {
  return startRound(
    [
      { name: "You", type: "human" },
      { name: "A", type: "bot" },
      { name: "B", type: "bot" },
      { name: "C", type: "bot" },
    ],
    "free_for_all"
  );
}

export function botTable(): GameState {
  return startRound(["A", "B", "C", "D"].map((name) => ({ name, type: "bot" as const })), "free_for_all");
}

export async function driveBots(
  ctx: BenchContext,
  state: GameState,
  stepMs: number,
  onStep?: (s: GameState) => void,
  stop: () => boolean = () => false
): Promise<GameState> {
  await ctx.showTable(state);
  while (!state.roundOver && !stop()) {
    const next = offlineBotMove(state)?.state;
    if (!next) break;
    state = next;
    onStep?.(state);
    await ctx.showTable(state);
    await ctx.sleep(stepMs);
  }
  return state;
}

/** Every deal and bot choice from one stream, so two builds' runs show the same games. */
export function seedRandomness(seed: number): () => void {
  const next = mulberry32(seed);
  const random = Math.random;
  const c = globalThis.crypto as { getRandomValues?: (array: Uint32Array) => Uint32Array } | undefined;
  const values = c?.getRandomValues;
  Math.random = next;
  if (c) {
    c.getRandomValues = (array) => {
      for (let i = 0; i < array.length; i++) array[i] = Math.floor(next() * 0x100000000);
      return array;
    };
  }
  return () => {
    Math.random = random;
    if (c) c.getRandomValues = values;
  };
}

/** One end of a moment, in the record and as a mark a browser's trace is cut by. */
export function momentRow(name: string, round: number, phase: "start" | "end"): void {
  diag({ k: "moment", t: performance.now(), name, round, phase, wall: Date.now() });
  (globalThis.performance as { mark?: (label: string) => void }).mark?.(`moment ${phase} ${name}`);
}
