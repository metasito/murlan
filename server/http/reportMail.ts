import { mailedWithinTheHour, markReportMailed } from "../store/playerReports.ts";
import { userStore } from "../store/userStore.ts";
import { publicOrigin } from "./cors.ts";
import { sendMail } from "./mail.ts";

/**
 * Mails every administrator with a verified address about a report, unless one about the same
 * player went out within the hour. English only, like /admin.
 * shortcut: two reports in the seconds a send takes both mail; claim the hour first if that ever floods.
 */
export async function mailReportToAdmins(
  reportId: string,
  report: { reportedId: string; reportedUsername: string; reason: string; details?: string }
): Promise<void> {
  if (await mailedWithinTheHour(report.reportedId)) return;
  const text = [
    `${report.reportedUsername} was reported: ${report.reason}.`,
    report.details && `The reporter's words:\n${report.details}`,
    `Suspend the account or reset its name at ${publicOrigin() ?? ""}/admin.\nMore reports about this player within the hour send no other email.`,
  ].filter(Boolean).join("\n\n");
  const admins = await userStore.adminMailboxes();
  const sent = await Promise.all(
    admins.map(({ id, email }) => sendMail(email, `Player reported: ${report.reportedUsername}`, text, id))
  );
  if (sent.includes(true)) await markReportMailed(reportId);
}
