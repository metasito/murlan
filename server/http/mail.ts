import { appendFile } from "node:fs/promises";
import { logger } from "../shared/logger.ts";
import { trackStep } from "../shared/usage.ts";
import { testOnlyEnv } from "./testOnlyEnv.ts";
import { OUTBOUND_TIMEOUT_MS } from "./outbound.ts";

/** Since this process started — reset by every restart, like the rest of memory. */
const counts = { attempted: 0, succeeded: 0, failed: 0 };

export interface MailHealth {
  configured: boolean;
  attempted: number;
  succeeded: number;
  failed: number;
}

/** For /admin — see server/http/admin.ts's "Mail health" panel. */
export function mailHealth(): MailHealth {
  return { configured: Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM_ADDRESS), ...counts };
}

/**
 * Resend's name for a refusal, and whether it is of the player's address: a malformed sender of ours has the same name,
 * and only the message says which. The message is read and never handed on, since it can quote the address.
 */
async function refusalOf(res: Response): Promise<{ reason: string; ofRecipient: boolean }> {
  const body = (await res.json().catch(() => null)) as { name?: unknown; message?: unknown } | null;
  const reason = typeof body?.name === "string" && /^[a-z_]{1,60}$/.test(body.name) ? body.name : "unnamed";
  return { reason, ofRecipient: res.status === 422 && reason === "validation_error" && /^Invalid `to`/.test(String(body?.message)) };
}

/**
 * One outbound email, sent via Resend's HTTP API through Node's built-in
 * `fetch` — no SDK dependency, per
 * docs/adr/0007-account-recovery-email-verification-and-password-reset.md, Box 3.
 * Every caller goes through this one function, so a vendor swap or removal
 * touches this file alone. Credentials live in the host's secret store, read
 * at call time (not module scope) so a test process can set them per-run.
 *
 * Never throws: a provider outage must not become a caller's problem to
 * handle specially. Returns whether the send is believed to have gone out.
 *
 * A `warn`/`error` log line alone is not an observer — #875 found the mail
 * secrets unset in the deployment and nobody had noticed. Every failure is
 * also counted for `/admin`, by day and reason (`trackStep`) and since boot
 * (`mailHealth`); see `checkMailConfigOnBoot` below for the once-at-startup half.
 *
 * No failure line names `to`: an address in the log stream outlives the account
 * that owned it, because nothing sweeps or deletes a log. `userId` is what a
 * failed send is diagnosed from instead — which account, and how many distinct
 * ones an outage hit — and it is what a deletion request can already reach.
 */
export async function sendMail(
  to: string,
  subject: string,
  text: string,
  userId: string
): Promise<boolean> {
  counts.attempted += 1;

  // #893: an e2e run cannot get a raw token any other way — only its hash is
  // stored, and the real send goes to Resend. This writes the credential itself
  // to a file on the server's own host, which is why it is test-only.
  const sink = testOnlyEnv("MURLAN_MAIL_SINK");
  if (sink) {
    try {
      await appendFile(sink, `${JSON.stringify({ to, subject, text })}\n`);
      counts.succeeded += 1;
      return true;
    } catch (err) {
      logger.error({ err, userId }, "sendMail: failed to write to the mail sink");
      counts.failed += 1;
      return false;
    }
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM_ADDRESS;
  if (!apiKey || !from) {
    logger.warn({ userId }, "sendMail: RESEND_API_KEY/MAIL_FROM_ADDRESS not set, skipping send");
    trackStep("mail.sendFailed.unconfigured", userId);
    counts.failed += 1;
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, text }),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    });
    if (!res.ok) {
      const { reason, ofRecipient } = await refusalOf(res);
      if (ofRecipient) {
        logger.warn({ status: res.status, reason, userId }, "sendMail: provider refused the player's address");
        trackStep("mail.sendFailed.recipient", userId);
      } else {
        // In the message, so that each reason is a row of its own in /admin's errors.
        logger.error({ status: res.status, userId }, `sendMail: provider rejected the send: ${reason}`);
        trackStep("mail.sendFailed.rejected", userId);
      }
      counts.failed += 1;
      return false;
    }
    counts.succeeded += 1;
    return true;
  } catch (err) {
    logger.error({ err, userId }, "sendMail: send failed");
    trackStep("mail.sendFailed.network_error", userId);
    counts.failed += 1;
    return false;
  }
}

/**
 * Once, at boot, at `error` level, naming what is missing — not per-request,
 * buried in request logs. Does not refuse to boot: taking production down
 * because recovery mail is unconfigured would trade an inert feature for an
 * outage.
 */
export function checkMailConfigOnBoot(): void {
  const missing = [
    !process.env.RESEND_API_KEY && "RESEND_API_KEY",
    !process.env.MAIL_FROM_ADDRESS && "MAIL_FROM_ADDRESS",
  ].filter((v): v is string => v !== false);
  if (missing.length > 0) {
    logger.error(
      { missing },
      "Mail is not configured — verification and password-reset mail will silently no-op"
    );
  }
}
