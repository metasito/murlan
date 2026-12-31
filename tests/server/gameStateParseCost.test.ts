// The client's trust boundary, `gameStateSchema.safeParse`, over the `game:state` frames of seeded four-seat rounds,
// as `OnlineGameContext` runs it on every one: each parses, and what a parse costs is printed, not judged, for
// docs/engineering/WEB-PERF.md § Candidates measured first. Node at full speed, so a phone is a multiple of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { sanitizeStateForPlayer } from "../../server/game/gamePersistence.ts";
import { packCards } from "../../shared/packedCards.ts";
import { gameStateSchema } from "../../shared/protocol.ts";
import { mulberry32, simulateMatch } from "../../lib/game/simulate.ts";

const PLAYER_MAP = { 0: "u-viewer", 1: "u-bot-1", 2: "u-bot-2", 3: "u-bot-3" } as const;

test("every game:state frame of five seeded rounds parses", () => {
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
  assert.ok(frames.length > 100, `only ${frames.length} frames played`);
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
  // Far above a shared runner's noise (p95 has read 116 µs with nothing changed): it catches a parse grown by orders.
  assert.ok(at(0.95) < 2000, `parsing a frame takes ${at(0.95)} µs at p95`);
});
