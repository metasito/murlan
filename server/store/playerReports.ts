import { desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type Database } from "./db.ts";
import { playerReports, users } from "../../shared/schema.ts";
import type { PlayerReportReason } from "../../shared/httpSchemas.ts";

/** Long enough for the owner to act on a report, as long as a bug report is kept; swept by server/game/retention.ts. */
export const PLAYER_REPORT_RETENTION_DAYS = 90;

export interface PlayerReportRow {
  createdAt: Date;
  reporter: string;
  reportedUsername: string;
  /** The reported account as it is now; null once deleted, when the report stays as evidence. */
  reported: { id: string; username: string; suspendedAt: Date | null; isAdmin: boolean } | null;
  reason: PlayerReportReason;
  details: string | null;
}

/** Resolves to the report's id. */
export async function recordPlayerReport(report: {
  reporterId: string;
  reportedId: string;
  reportedUsername: string;
  reason: PlayerReportReason;
  details?: string;
}): Promise<string> {
  const [row] = await db()
    .insert(playerReports)
    .values({ ...report, details: report.details || null })
    .returning({ id: playerReports.id });
  return row!.id;
}

/** Whether the same player was reported in the hour before this report. Only earlier ones count, so of two at once the first still tells the owner. */
export async function followsRecentReport(reportId: string): Promise<boolean> {
  const { rows } = await db().execute<{ follows: boolean }>(sql`
    SELECT EXISTS (
      SELECT FROM ${playerReports} AS mine
      JOIN ${playerReports} AS earlier ON earlier.reported_id = mine.reported_id
      WHERE mine.id = ${reportId}
        AND (earlier.created_at, earlier.id) < (mine.created_at, mine.id)
        AND earlier.created_at > mine.created_at - interval '1 hour'
    ) AS follows`);
  return rows[0]!.follows;
}

/** Newest first, for /admin. */
export async function recentPlayerReports(database: Database, limit: number): Promise<PlayerReportRow[]> {
  const reported = alias(users, "reported");
  return database
    .select({
      createdAt: playerReports.createdAt,
      reporter: users.username,
      reportedUsername: playerReports.reportedUsername,
      reported: { id: reported.id, username: reported.username, suspendedAt: reported.suspendedAt, isAdmin: reported.isAdmin },
      reason: playerReports.reason,
      details: playerReports.details,
    })
    .from(playerReports)
    .innerJoin(users, eq(users.id, playerReports.reporterId))
    .leftJoin(reported, eq(reported.id, playerReports.reportedId))
    .orderBy(desc(playerReports.createdAt))
    .limit(limit);
}
