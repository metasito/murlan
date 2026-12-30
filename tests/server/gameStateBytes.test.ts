// The size of every `game:state` frame one viewer of a four-seat round is sent: each state the round
// commits, projected and packed for that viewer by the server's own `sanitizeStateForPlayer` and `packCards`, framed as
// socket.io sends an emit with an ack. Recorded in docs/engineering/WEB-PERF.md § Settled by a number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sanitizeStateForPlayer } from "../../server/game/gamePersistence.ts";
import { packCards } from "../../shared/packedCards.ts";
import { mulberry32, simulateMatch } from "../../lib/game/simulate.ts";

const ROUNDS = 20;
const PLAYER_MAP = { 0: "u-viewer", 1: "u-bot-1", 2: "u-bot-2", 3: "u-bot-3" } as const;

function framesOfRound(seed: number): number[] {
  const roomId = randomUUID();
  const sizes: number[] = [];
  let seq = 0;
  simulateMatch({
    seed,
    players: ["Ardit", "Besa", "Dren", "Era"].map((name, seat) => ({ name, type: seat === 0 ? ("human" as const) : ("bot" as const) })),
    gameMode: "free_for_all",
    length: "single",
    botRng: mulberry32,
    onTransition: (_prev, next) => {
      const state = packCards({ ...sanitizeStateForPlayer(next, PLAYER_MAP[0], PLAYER_MAP, Date.now() + 30_000), roomId, epoch: 1, seq: ++seq });
      sizes.push(Buffer.byteLength(`42${seq}["game:state",${JSON.stringify(state)}]`));
    },
  });
  return sizes;
}

test("sizes every game:state frame of twenty seeded four-seat rounds", () => {
  const rounds = Array.from({ length: ROUNDS }, (_, i) => framesOfRound(i + 1));
  const all = rounds.flat().sort((a, b) => a - b);
  const at = (q: number) => all[Math.min(all.length - 1, Math.floor(all.length * q))]!;
  const report = {
    rounds: ROUNDS,
    frames: all.length,
    framesPerRound: { smallest: Math.min(...rounds.map((r) => r.length)), largest: Math.max(...rounds.map((r) => r.length)) },
    smallest: all[0],
    p50: at(0.5),
    mean: Math.round(all.reduce((a, b) => a + b, 0) / all.length),
    p95: at(0.95),
    largest: all.at(-1),
    bytesPerRound: Math.round(all.reduce((a, b) => a + b, 0) / ROUNDS),
  };
  console.log(`[game-state-bytes] ${JSON.stringify(report)}`);
  // A four-seat round is dozens of moves, each one state: a handful of frames is a sample, not a round.
  for (const [i, frames] of rounds.entries()) assert.ok(frames.length > 20, `round ${i + 1} committed only ${frames.length} states`);
  assert.ok(all[0]! > 500, `a frame of ${all[0]} bytes carries no table`);
});
