export const PLAYER_REPORT_REASONS = ["offensive_username", "cheating", "harassment", "other"] as const;
export type PlayerReportReason = (typeof PLAYER_REPORT_REASONS)[number];

export const PLAYER_REPORT_DETAILS_MAX = 500;
