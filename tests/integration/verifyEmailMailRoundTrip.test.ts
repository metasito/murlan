// tests/integration/verifyEmailMailRoundTrip.test.ts — #925's Definition of
// done asks for a signup that "lands verified end to end (mocking or
// stubbing sendMail locally)". Every other verify-email test mints its own
// code directly against server/http/authTokens.ts, bypassing register()'s own
// fire-and-forget mint entirely — a salt mismatch between what register()
// mails and what verify-email checks would pass all of them. This drives
// the real mail path instead, through the same MURLAN_MAIL_SINK file
// tests/e2e's Playwright specs read (server/http/mail.ts).
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { readMailToken } from "../e2e/helpers/mailSink.ts";
import { register } from "../helpers/client.ts";
import { db } from "../../server/store/db.ts";
import { users } from "../../shared/schema.ts";
import { eq } from "drizzle-orm";
import { en } from "../../locales/en.ts";
import { it as itCopy } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

// Read at call time by server/http/mail.ts, not at module load, but set here
// before startTestServer() below dynamically imports it — same convention
// tests/integration/verifyEmailLimiter.test.ts uses for its own override.
process.env.MURLAN_MAIL_SINK = path.join(mkdtempSync(path.join(tmpdir(), "murlan-mail-")), "sink.jsonl");

describe("register -> mail -> verify-email, end to end", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  test("the code register() actually mails is the one that redeems", async () => {
    const username = "mailroundtrip";
    const email = `${username}@example.test`;
    const registerRes = await fetch(`${server.url}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "murlan-test-pw", email }),
    });
    assert.equal(registerRes.status, 202, await registerRes.text());

    const code = await readMailToken(email, en["mail.verifySubject"]);

    const verifyRes = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, code }),
    });
    assert.equal(verifyRes.status, 200, await verifyRes.text());
  });

  test("the locale a request carries is the language of the mail it sends", async () => {
    const username = "mailitaliano";
    const email = `${username}@example.test`;
    const post = (route: string, body: object) =>
      fetch(`${server.url}/api/auth/${route}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const registerRes = await post("register", { username, password: "murlan-test-pw", email, locale: "it" });
    assert.equal(registerRes.status, 202, await registerRes.text());
    const code = await readMailToken(email, itCopy["mail.verifySubject"]);
    const verifyRes = await post("verify-email", { email, code });
    assert.equal(verifyRes.status, 200, await verifyRes.text());

    const resetRes = await post("request-password-reset", { email, locale: "it" });
    assert.equal(resetRes.status, 200, await resetRes.text());
    const token = await readMailToken(email, itCopy["mail.resetSubject"]);
    assert.match(token, /\S+/);
  });

  test("add-email and resend-verification mail in the locale they carry", async () => {
    const { user, cookie } = await register(server, "mailshqip");
    const post = (route: string, body: object) =>
      fetch(`${server.url}/api/auth/${route}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      });
    const resendRes = await post("resend-verification", { locale: "sq" });
    assert.equal(resendRes.status, 200, await resendRes.text());
    assert.match(await readMailToken("mailshqip@example.test", sq["mail.verifySubject"]), /\S+/);
    await db().update(users).set({ email: null, emailVerifiedAt: null }).where(eq(users.id, user.id));
    const addRes = await post("add-email", { email: "mailitaliano2@example.test", locale: "it" });
    assert.equal(addRes.status, 200, await addRes.text());
    assert.match(await readMailToken("mailitaliano2@example.test", itCopy["mail.verifySubject"]), /\S+/);
  });
});
