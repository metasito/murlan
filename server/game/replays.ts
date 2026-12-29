import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../store/db.ts";
import { unpackMoveLog } from "../../shared/persistedEnvelope.ts";
import { roundReplays } from "../../shared/schema.ts";
import { namesOf } from "./userNames.ts";
import type { ReplayDto, ReplaySeat, ReplaySummary } from "../../lib/game/replay.ts";
import type { GameMode } from "../../lib/game/gameEngine.ts";

/** The read is bounded too, so the list never grows with a busy fortnight. */
const MAX_REPLAYS_LISTED = 20;

/** Rows with a seat this user held to the end — the only ones they may read. */
export const ownedBy = (userId: string) =>
  sql`${roundReplays.seats} @> ${JSON.stringify([{ userId }])}::jsonb`;

/**
 * Rows that name this user, which their export and their deletion both cover: theirs, plus any
 * seat they left mid-match, which keeps their name but is not theirs to read.
 */
export const replaysNaming = (userId: string) =>
  sql`(${ownedBy(userId)} OR ${roundReplays.seats} @> ${JSON.stringify([{ vacatedBy: userId }])}::jsonb)`;

/**
 * `seats[].name` is a copy taken when the round ended, so a rename never reaches
 * it and a departed player's own erasure has to. Whoever the seat still names
 * is asked for live; a seat behind no account — a bot, or a deleted one — keeps
 * what was stored.
 */
async function withLiveNames(rows: { seats: ReplaySeat[] }[]): Promise<void> {
  const seats = rows.flatMap((r) => r.seats);
  const live = await namesOf(
    seats.map((s) => s.userId ?? s.vacatedBy).filter((id): id is string => !!id)
  );
  for (const seat of seats) {
    const name = live.get(seat.userId ?? seat.vacatedBy ?? "");
    if (name) seat.name = name;
  }
}

export async function listReplaysForUser(userId: string): Promise<ReplaySummary[]> {
  const rows = await db()
    .select({
      id: roundReplays.id,
      finishedAt: roundReplays.finishedAt,
      gameMode: roundReplays.gameMode,
      seats: roundReplays.seats,
      // The list shows how long the round was, not what was played, so Postgres
      // counts the moves instead of sending twenty logs to be discarded.
      moveCount: sql<number>`jsonb_array_length(${roundReplays.moves}->'moves')`,
    })
    .from(roundReplays)
    .where(ownedBy(userId))
    .orderBy(desc(roundReplays.finishedAt))
    .limit(MAX_REPLAYS_LISTED);

  await withLiveNames(rows);
  return rows.map((r) => ({
    id: r.id,
    finishedAt: r.finishedAt.toISOString(),
    gameMode: r.gameMode as GameMode,
    seats: r.seats,
    playerCount: r.seats.length,
    moveCount: r.moveCount,
  }));
}

/** Only a player who sat at the table may read the log back. */
export async function getReplayForUser(
  id: string,
  userId: string
): Promise<ReplayDto | null> {
  const [row] = await db()
    .select({
      id: roundReplays.id,
      finishedAt: roundReplays.finishedAt,
      gameMode: roundReplays.gameMode,
      seats: roundReplays.seats,
      moves: roundReplays.moves,
      opening: roundReplays.opening,
      finishingOrder: roundReplays.finishingOrder,
    })
    .from(roundReplays)
    .where(and(eq(roundReplays.id, id), ownedBy(userId)))
    .limit(1);
  const moves = row && unpackMoveLog(row.moves);
  if (!moves) return null;
  await withLiveNames([row]);
  return {
    id: row.id,
    finishedAt: row.finishedAt.toISOString(),
    gameMode: row.gameMode as GameMode,
    seats: row.seats,
    moves,
    opening: row.opening,
    finishingOrder: row.finishingOrder,
  };
}
