// tests/integration/resendVerification.test.ts — #893: POST
// /api/auth/resend-verification, the fix for the dead end an expired
// email_verify mint (EMAIL_VERIFY_CODE_TTL_MS) leaves behind. Follows tests/integration/
// addEmail.test.ts for the harness shape.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register, waitForPendingCode } from "../helpers/client.ts";
import { db } from "../../server/store/db.ts";
import { userStore } from "../../server/store/userStore.ts";
import { claimEmail, renewEmailVerifyCode, replaceEmailVerifyCode, redeemAuthCode } from "../../server/http/authTokens.ts";
import { users, authTokens } from "../../shared/schema.ts";
import { eq, and } from "drizzle-orm";

describe("resend-verification", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  function resend(cookie: string) {
    // As the client sends it (components/AccountDialogs.tsx): the locale is
    // optional, the body is not.
    return fetch(`${server.url}/api/auth/resend-verification`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ locale: "en" }),
    });
  }

  // #861 requires an email at signup going forward, so an account with none
  // is simulated the same way tests/integration/addEmail.test.ts's
  // legacyAccount() does, rather than by registering (which always carries
  // one).
  async function legacyAccount(username: string) {
    const { user, cookie } = await register(server, username);
    await db().update(users).set({ email: null, emailVerifiedAt: null }).where(eq(users.id, user.id));
    return { user, cookie };
  }

  test("an account with no address is refused", async () => {
    const { cookie } = await legacyAccount("resend_no_email");
    const res = await resend(cookie);
    const text = await res.text();
    assert.equal(res.status, 409, text);
    assert.equal(JSON.parse(text).code, "EMAIL_NOT_SET");
  });

  test("an already-verified account is refused", async () => {
    const { user, cookie } = await register(server, "resend_already_verified");
    await userStore.markEmailVerified(user.id, user.email!);

    const res = await resend(cookie);
    const text = await res.text();
    assert.equal(res.status, 409, text);
    assert.equal(JSON.parse(text).code, "EMAIL_ALREADY_VERIFIED");
  });

  test("a resend that began before the address was replaced mails the new one", async () => {
    const { user } = await register(server, "resend_replaced");
    const next = "resend_replaced_new@example.test";
    await claimEmail({ userId: user.id, email: next, ttlMs: 60_000 });

    const renewed = await renewEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    assert.equal(renewed.email, next);
    assert.equal(await redeemAuthCode({ email: next, purpose: "email_verify", code: renewed.code }), user.id);
  });

  test("a signed-out request is rejected", async () => {
    const res = await resend("");
    assert.equal(res.status, 401);
  });

  test("a resend invalidates whatever email_verify code was pending, and mints exactly one fresh one", async () => {
    const { user, cookie } = await register(server, "resend_invalidates");
    await waitForPendingCode(user.id);

    // Stands in for the code register() already minted in the background —
    // the same technique tests/integration/addEmail.test.ts's own
    // invalidation test uses, so this assertion cannot race register()'s own
    // fire-and-forget mint: whichever code is live when resend runs, the
    // route's own replace clears every pending row regardless.
    const pending = await replaceEmailVerifyCode({
      userId: user.id,
      email: user.email!,
      ttlMs: 60_000,
    });

    const res = await resend(cookie);
    assert.equal(res.status, 200, await res.text());

    const stalePending = await redeemAuthCode({ email: user.email!, purpose: "email_verify", code: pending });
    assert.equal(stalePending, null, "resend must invalidate whatever was pending before it");
    const rows = await db()
      .select()
      .from(authTokens)
      .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "email_verify")));
    assert.equal(rows.length, 1, "resend must leave exactly one email_verify token for the account");
    assert.equal(rows[0]!.usedAt, null, "the surviving token must be the fresh, unredeemed one");
  });
});
