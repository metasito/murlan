import { followsRecentReport } from "../store/playerReports.ts";
import { userStore } from "../store/userStore.ts";
import { publicOrigin } from "./cors.ts";
import { sendMail } from "./mail.ts";

/** Mails every administrator with a verified address about a report, unless one in the hour before it already did. English only, like /admin. */
export async function mailReportToAdmins(
  reportId: string,
  report: { reportedUsername: string; reason: string; details?: string }
): Promise<void> {
  if (await followsRecentReport(reportId)) return;
  const text = [
    `${report.reportedUsername} was reported: ${report.reason}.`,
    report.details && `The reporter's words:\n${report.details}`,
    `Suspend the account or reset its name at ${publicOrigin() ?? ""}/admin.\nMore reports about this player within the hour send no other email.`,
  ].filter(Boolean).join("\n\n");
  const admins = await userStore.adminMailboxes();
  await Promise.all(admins.map(({ id, email }) => sendMail(email, `Player reported: ${report.reportedUsername}`, text, id)));
}
