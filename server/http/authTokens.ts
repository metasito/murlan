import { now } from "./clock.ts";
import { randomBytes, createHash } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db, transaction, type Database, type Tx } from "../store/db.ts";
import { randomCode } from "../store/codes.ts";
import { lockUsers } from "../store/userLock.ts";
import { uniqueViolation, userStore } from "../store/userStore.ts";
import { authTokens } from "../../shared/schema.ts";
import { MAILED_CODE_LENGTH } from "../../shared/mailedCode.ts";
import type { AuthTokenPurpose, User } from "../../shared/schema.ts";

/**
 * Single-use credentials — see the `authTokens` table doc in shared/schema.ts.
 * Read by plain HTTP routes only; never by the socket handshake.
 */

// Long enough to fetch the mail without feeling rushed.
export const EMAIL_VERIFY_CODE_TTL_MS = 15 * 60 * 1000;
export const PASSWORD_RESET_CODE_TTL_MS = 30 * 60 * 1000;
// Long enough for a browser to open the link the app just handed it.
export const ACCOUNT_EXPORT_LINK_TTL_MS = 5 * 60 * 1000;
export const ADMIN_ENTRY_LINK_TTL_MS = 15 * 60 * 1000;

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

// Salted by email rather than userId, so redemption resolves the account
// from the matched row's own `user_id` instead of a separate, ambiguous
// email→account lookup (#900 review) — see shared/schema.ts's table doc.
function codeHashInput(email: string, purpose: AuthTokenPurpose, code: string): string {
  return `${email.trim().toLowerCase()}:${purpose}:${code}`;
}

async function insertCredential(executor: Database | Tx, params: {
  userId: string;
  purpose: AuthTokenPurpose;
  tokenHash: string;
  ttlMs: number;
}): Promise<void> {
  const { userId, purpose, tokenHash, ttlMs } = params;
  await executor.insert(authTokens).values({
    userId,
    purpose,
    tokenHash,
    expiresAt: new Date(now() + ttlMs),
  });
}

/**
 * Shared atomic claim behind both redeem shapes below: single-use via the
 * `used_at IS NULL AND expires_at > <server clock>` guard inside the same UPDATE, so
 * two near-simultaneous redemptions cannot both succeed.
 */
async function claimCredential(params: {
  tokenHash: string;
  purpose: AuthTokenPurpose;
  userId?: string;
}): Promise<string | null> {
  const { tokenHash, purpose, userId } = params;
  const ownerGuard = userId === undefined ? sql`` : sql`AND user_id = ${userId}`;
  const result = await db().execute<{ user_id: string }>(sql`
    UPDATE auth_tokens
    SET used_at = now()
    WHERE token_hash = ${tokenHash}
      AND purpose = ${purpose}
      AND used_at IS NULL
      AND ${gt(authTokens.expiresAt, new Date(now()))}
      ${ownerGuard}
    RETURNING user_id
  `);
  return result.rows[0]?.user_id ?? null;
}

/** Mints a raw token, stores only its hash, and returns the raw value to hand to the user. */
export async function mintAuthToken(
  userId: string,
  purpose: AuthTokenPurpose,
  ttlMs: number
): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await insertCredential(db(), { userId, purpose, tokenHash: hashToken(raw), ttlMs });
  return raw;
}

/**
 * Redeems a token. Returns the token's userId, or null if it is unknown,
 * already used, expired or minted for a different purpose. With a `holderId`
 * only that account's own token redeems, and another's stays unspent.
 */
export async function redeemAuthToken(rawToken: string, purpose: AuthTokenPurpose, holderId?: string): Promise<string | null> {
  return claimCredential({ tokenHash: hashToken(rawToken), purpose, userId: holderId });
}

/**
 * Mints a `MAILED_CODE_LENGTH` code for `email`, stores only its salted hash, and
 * returns the raw code to send.
 *
 * At most one unused row per user and purpose may exist, whichever mint runs
 * last: a second live code is the address-takeover window #900's review
 * flagged. The delete and the insert run under the user's row lock, so two
 * concurrent mints cannot each delete before the other inserts.
 *
 * A collision on `auth_tokens_token_hash_uq` retries with a fresh code rather than failing the mint outright.
 * `first` runs in the same transaction, under the lock; what it throws calls the mint off.
 */
export async function replaceAuthCode(params: {
  userId: string;
  email: string;
  purpose: AuthTokenPurpose;
  ttlMs: number;
}, first?: (tx: Tx) => Promise<string>): Promise<string> {
  const { userId, email, purpose, ttlMs } = params;
  for (let attempt = 0; ; attempt++) {
    const code = randomCode(MAILED_CODE_LENGTH);
    try {
      await transaction(async (tx) => {
        await lockUsers(tx, [userId]);
        const to = (await first?.(tx)) ?? email;
        await tx
          .delete(authTokens)
          .where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose), isNull(authTokens.usedAt)));
        await insertCredential(tx, {
          userId,
          purpose,
          tokenHash: hashToken(codeHashInput(to, purpose, code)),
          ttlMs,
        });
      });
      return code;
    } catch (err) {
      if (attempt >= 2 || uniqueViolation(err) !== "auth_tokens_token_hash_uq") throw err;
    }
  }
}

export const replaceEmailVerifyCode = (params: { userId: string; email: string; ttlMs: number }) =>
  replaceAuthCode({ ...params, purpose: "email_verify" });

/**
 * Puts an unverified address on the account in place of any it had, and mints the code for it: the two
 * together, so no code stands for an address the account no longer claims. Throws `EmailVerifiedError`
 * once the account has a verified one.
 */
export async function claimEmail(params: { userId: string; email: string; ttlMs: number }): Promise<{ user: User; code: string }> {
  let user!: User;
  const code = await replaceAuthCode({ ...params, purpose: "email_verify" }, async (tx) => {
    user = await userStore.setUnverifiedEmail(tx, params.userId, params.email);
    return params.email;
  });
  return { user, code };
}

/** A new code for the address the account claims by now, which another device may have changed since `email` was read. Throws as `claimEmail` does. */
export async function renewEmailVerifyCode(params: { userId: string; email: string; ttlMs: number }): Promise<{ email: string; code: string }> {
  let email = params.email;
  const code = await replaceAuthCode({ ...params, purpose: "email_verify" }, async (tx) => (email = await userStore.unverifiedEmail(tx, params.userId)));
  return { email, code };
}

/**
 * Matched by `(email, purpose, code)`, so a hit's own `user_id` answers
 * "which account" with no separate lookup. With a `holderId` only that
 * account's own code redeems: the signed-in owner of the address, or on a
 * password reset whoever verified it. A miss changes nothing: how often a
 * caller may try is the routes' limiters' to say (server/http/routes/auth.ts).
 */
export async function redeemAuthCode(params: {
  email: string;
  purpose: AuthTokenPurpose;
  code: string;
  holderId?: string;
}): Promise<string | null> {
  const { email, purpose, code, holderId } = params;
  return claimCredential({ tokenHash: hashToken(codeHashInput(email, purpose, code)), purpose, userId: holderId });
}

/** Whether `holderId`'s live code is this one, leaving it unredeemed: a request refused on its own merits must not spend the code. */
export async function checkAuthCode(params: {
  email: string;
  purpose: AuthTokenPurpose;
  code: string;
  holderId: string;
}): Promise<boolean> {
  const { email, purpose, code, holderId } = params;
  const [row] = await db()
    .select({ id: authTokens.id })
    .from(authTokens)
    .where(
      and(
        eq(authTokens.tokenHash, hashToken(codeHashInput(email, purpose, code))),
        eq(authTokens.userId, holderId),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, new Date(now()))
      )
    );
  return row !== undefined;
}
