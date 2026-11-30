import { desc, eq } from "drizzle-orm";
import { db, type Database } from "./db.ts";
import { playerReports, users } from "../../shared/schema.ts";
import type { PlayerReportReason } from "../../shared/httpSchemas.ts";

/** Long enough for the owner to act on a report, as long as a bug report is kept; swept by server/game/retention.ts. */
export const PLAYER_REPORT_RETENTION_DAYS = 90;

export interface PlayerReportRow {
  createdAt: Date;
  reporter: string;
  reportedUsername: string;
  /** The reported account has been deleted since; the report stays as evidence. */
  reportedDeleted: boolean;
  reason: PlayerReportReason;
  details: string | null;
}

export async function recordPlayerReport(report: {
  reporterId: string;
  reportedId: string;
  reportedUsername: string;
  reason: PlayerReportReason;
  details?: string;
}): Promise<void> {
  await db().insert(playerReports).values({ ...report, details: report.details || null });
}

/** Newest first, for /admin. */
export async function recentPlayerReports(database: Database, limit: number): Promise<PlayerReportRow[]> {
  const rows = await database
    .select({
      createdAt: playerReports.createdAt,
      reporter: users.username,
      reportedId: playerReports.reportedId,
      reportedUsername: playerReports.reportedUsername,
      reason: playerReports.reason,
      details: playerReports.details,
    })
    .from(playerReports)
    .innerJoin(users, eq(users.id, playerReports.reporterId))
    .orderBy(desc(playerReports.createdAt))
    .limit(limit);
  return rows.map(({ reportedId, ...row }) => ({ ...row, reportedDeleted: reportedId === null }));
}
