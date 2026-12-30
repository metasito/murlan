// What the client's trust boundary costs per `game:state` frame: `gameStateSchema.safeParse` over the frames of
// seeded four-seat rounds, as `OnlineGameContext` runs it on every one. Node at full speed, so a phone is a
// multiple of it. Recorded in docs/engineering/WEB-PERF.md § Candidates measured first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { sanitizeStateForPlayer } from "../../server/game/gamePersistence.ts";
import { packCards } from "../../shared/packedCards.ts";
import { gameStateSchema } from "../../shared/protocol.ts";
import { mulberry32, simulateMatch } from "../../lib/game/simulate.ts";

// About 7x the p95 measured on this machine (12 to 15 us): a parse that slows past it is no longer noise.
const CEILING_US = 100;
const PLAYER_MAP = { 0: "u-viewer", 1: "u-bot-1", 2: "u-bot-2", 3: "u-bot-3" } as const;

test("times the schema parse of every game:state frame of five seeded rounds", () => {
  const frames: unknown[] = [];
  for (let seed = 1; seed <= 5; seed++) {
    let seq = 0;
    simulateMatch({
      seed,
      players: ["Ardit", "Besa", "Dren", "Era"].map((name, seat) => ({ name, type: seat === 0 ? ("human" as const) : ("bot" as const) })),
      gameMode: "free_for_all",
      length: "single",
      botRng: mulberry32,
      onTransition: (_prev, next) => {
        frames.push(JSON.parse(JSON.stringify(packCards({ ...sanitizeStateForPlayer(next, PLAYER_MAP[0], PLAYER_MAP, 0), roomId: "r", epoch: 1, seq: ++seq }))));
      },
    });
  }
  for (const f of frames) assert.ok(gameStateSchema.safeParse(f).success, "a frame the server sends must parse");
  for (let warm = 0; warm < 3; warm++) for (const f of frames) gameStateSchema.safeParse(f);
  const micros: number[] = [];
  for (const f of frames) {
    const start = performance.now();
    gameStateSchema.safeParse(f);
    micros.push((performance.now() - start) * 1000);
  }
  micros.sort((a, b) => a - b);
  const at = (q: number) => +micros[Math.min(micros.length - 1, Math.floor(micros.length * q))]!.toFixed(1);
  console.log(`[game-state-parse] ${JSON.stringify({ frames: micros.length, p50Us: at(0.5), p95Us: at(0.95), maxUs: at(1) })}`);
  assert.ok(at(0.95) < CEILING_US, `p95 parse of ${at(0.95)} us`);
});
