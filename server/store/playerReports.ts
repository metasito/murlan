import { db } from "./db.ts";
import { playerReports } from "../../shared/schema.ts";
import type { PlayerReportReason } from "../../shared/httpSchemas.ts";

/** Long enough for the owner to act on a report, as long as a bug report is kept; swept by server/game/retention.ts. */
export const PLAYER_REPORT_RETENTION_DAYS = 90;

export async function recordPlayerReport(report: {
  reporterId: string;
  reportedId: string;
  reportedUsername: string;
  reason: PlayerReportReason;
  details?: string;
}): Promise<void> {
  await db().insert(playerReports).values({ ...report, details: report.details || null });
}
