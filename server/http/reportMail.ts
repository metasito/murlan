import { mailedWithinTheHour, markReportMailed } from "../store/playerReports.ts";
import { userStore } from "../store/userStore.ts";
import { publicOrigin } from "./cors.ts";
import { sendMail } from "./mail.ts";

/** Mails every administrator with a verified address. Resolves to whether it reached any. */
export async function mailAdmins(subject: string, text: string): Promise<boolean> {
  const admins = await userStore.adminMailboxes();
  const sent = await Promise.all(admins.map(({ id, email }) => sendMail(email, subject, text, id)));
  return sent.includes(true);
}

/**
 * Mails every administrator with a verified address that a report is waiting, unless one about the
 * same player went out within the hour. It names nobody and quotes nothing: a mailbox keeps what an
 * account's deletion erases here. English only, like /admin.
 * shortcut: two reports in the seconds a send takes both mail; claim the hour first if that ever floods.
 */
export async function mailReportToAdmins(reportId: string, reportedId: string): Promise<void> {
  if (await mailedWithinTheHour(reportedId)) return;
  const text =
    `A player report is waiting at ${publicOrigin() ?? ""}/admin.\n\n` +
    `More reports about the same player within the hour send no other email.`;
  if (await mailAdmins("A player report is waiting", text)) await markReportMailed(reportId);
}
