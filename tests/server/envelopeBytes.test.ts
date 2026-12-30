// What the persisted envelope weighs at each committed move of a four-seat match, so the question
// "does the row grow with the match" has a number, and what a round's writes weigh together: every
// move rewrites the whole envelope, so the cumulative bytes are the write cost an operator pays.
// Recorded in docs/engineering/WEB-PERF.md § Candidates measured first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { packPersistedState, unpackMoveLog, type PersistedEnvelope } from "../../shared/persistedEnvelope.ts";
import { appendReplayMove } from "../../server/game/replayShape.ts";
import { MAX_REPLAY_MOVES, type ReplayMove } from "../../lib/game/replay.ts";
import type { LastMove } from "../../lib/game/gameEngine.ts";
import { mulberry32, simulateMatch } from "../../lib/game/simulate.ts";

const MATCHES = 3;
const bytes = (envelope: PersistedEnvelope) => Buffer.byteLength(JSON.stringify(envelope));

function envelopesOfMatch(seed: number): { moves: PersistedEnvelope[]; rounds: number; cumulativePerRound: number[] } {
  const replay: { moveLog: ReplayMove[] | null; replayOpening?: LastMove } = { moveLog: [] };
  const moves: PersistedEnvelope[] = [];
  const cumulativePerRound: number[] = [];
  let rounds = 0;
  simulateMatch({
    seed,
    players: ["Ardit", "Besa", "Dren", "Era"].map((name) => ({ name, type: "bot" as const })),
    gameMode: "free_for_all",
    length: "match",
    botRng: mulberry32,
    onRoundStart: () => {
      replay.moveLog = [];
      delete replay.replayOpening;
      rounds++;
      cumulativePerRound.push(0);
    },
    onMove: ({ state, seat, move }) => {
      appendReplayMove(replay, seat, move.move.kind === "play" ? move.move.combo : null, state, move.state);
      moves.push(
        packPersistedState(
          move.state,
          {},
          0,
          "ABC123",
          { playerMap: {}, scores: { 0: 0, 1: 0, 2: 0, 3: 0 }, gameMode: "free_for_all", matchLength: "match", matchTarget: 7, maxPlayers: 4, roundsPlayed: rounds - 1, endedByVote: false, matchOver: false, rematchVotes: [], ladder: null },
          { vacatedSeats: [], releasedSeats: [], weakSeats: [], abandonedSeats: [], endMatchVotes: [] },
          { moveLog: replay.moveLog && [...replay.moveLog], replayOpening: replay.replayOpening ?? null },
          [],
          moves.length + 1
        )
      );
      assert.deepEqual(unpackMoveLog(JSON.parse(JSON.stringify(moves.at(-1)!.moveLog))), replay.moveLog, "the stored log reads back changed");
      cumulativePerRound[cumulativePerRound.length - 1]! += bytes(moves.at(-1)!);
    },
  });
  return { moves, rounds, cumulativePerRound };
}

test("sizes the persisted envelope at every move of three seeded matches", () => {
  const matches = Array.from({ length: MATCHES }, (_, i) => envelopesOfMatch(i + 1));
  const sizes = matches.flatMap((m) => m.moves.map(bytes)).sort((a, b) => a - b);
  const logShare = matches.flatMap((m) => m.moves).map((e) => Buffer.byteLength(JSON.stringify([e.moveLog, e.replayOpening])));
  const at = (q: number) => sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * q))]!;
  const first = matches[0]!.moves;
  const cumulative = matches.flatMap((m) => m.cumulativePerRound);
  const report = {
    cumulativePerRoundMean: Math.round(cumulative.reduce((a, b) => a + b, 0) / cumulative.length),
    cumulativePerRoundMax: Math.max(...cumulative),
    matches: MATCHES,
    moves: sizes.length,
    roundsPerMatch: matches.map((m) => m.rounds),
    smallest: sizes[0],
    p50: at(0.5),
    p95: at(0.95),
    largest: sizes.at(-1),
    moveLogBytesMean: Math.round(logShare.reduce((a, b) => a + b, 0) / logShare.length),
    moveLogBytesMax: Math.max(...logShare),
    longestLog: Math.max(...matches.flatMap((m) => m.moves.map((e) => e.moveLog?.moves.length ?? 0))),
    firstMatchFirstAndLastMove: [bytes(first[0]!), bytes(first.at(-1)!)],
  };
  console.log(`[envelope-bytes] ${JSON.stringify(report)}`);
  assert.ok(sizes.length > MATCHES * 20, "a match is dozens of moves");
  // The log is bounded by the round, never the match: it restarts each deal and stops at MAX_REPLAY_MOVES.
  assert.ok(report.longestLog <= MAX_REPLAY_MOVES);
  assert.ok(Math.min(...matches.map((m) => m.rounds)) > 1, "a match is more than one round, or the log restarting is not seen");
  assert.ok(report.longestLog < Math.min(...matches.map((m) => m.moves.length)), "a log as long as a whole match outlived its round");
  // The write budget a round is held to: the full-card envelope wrote a mean of ~572 KB a round
  // (778 KB at its longest) to keep a ~10 KB row, because every move rewrote every card played
  // so far as an object. Card-id-only storage brings that under these bounds with headroom.
  assert.ok(cumulative.length >= MATCHES * 5, "enough rounds for a cumulative mean to mean anything");
  assert.ok(report.cumulativePerRoundMean < 250_000, `a round's writes weigh ${report.cumulativePerRoundMean} bytes on average`);
  assert.ok(report.cumulativePerRoundMax < 330_000, `the longest round's writes weigh ${report.cumulativePerRoundMax} bytes`);
});
