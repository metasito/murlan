// tests/integration/verifyEmailCode.test.ts — which codes verify an address: the
// one mailed for it, however it is typed. A wrong code, an unknown email and a
// replaced code all answer with the same generic INVALID_TOKEN failure.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register, waitForPendingCode } from "../helpers/client.ts";
import { replaceEmailVerifyCode, redeemAuthCode } from "../../server/http/authTokens.ts";
import { db } from "../../server/store/db.ts";
import { users } from "../../shared/schema.ts";
import { inArray } from "drizzle-orm";

describe("verify-email codes", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
    server.app.set("trust proxy", 1);
  });
  after(async () => { if (server) await server.stop(); });

  function verify(email: string, code: string, { cookie = "", from }: { cookie?: string; from?: string } = {}) {
    return fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, ...(from && { "x-forwarded-for": from }) },
      body: JSON.stringify({ email, code }),
    });
  }

  const otherThan = (code: string) => (code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA");

  test("a wrong code fails with the generic failure", async () => {
    const { user } = await register(server, "code_wrong");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });

    const res = await verify(user.email!, otherThan(code));
    const text = await res.text();
    assert.equal(res.status, 400, text);
    assert.equal(JSON.parse(text).code, "INVALID_TOKEN");
  });

  test("an unknown email fails with the same generic failure", async () => {
    const res = await verify("nobody-registered@example.test", "AAAAAAAA");
    const text = await res.text();
    assert.equal(res.status, 400, text);
    assert.equal(JSON.parse(text).code, "INVALID_TOKEN");
  });

  test("the code redeems as the mail shows it, in lower case or pasted with spaces", async () => {
    for (const [i, typed] of [
      (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`,
      (code: string) => code.toLowerCase(),
      (code: string) => ` ${code.slice(0, 4)} – ${code.slice(4).toLowerCase()}\n`,
    ].entries()) {
      const { user } = await register(server, `code_typed_${i}`);
      await waitForPendingCode(user.id);
      const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
      const res = await verify(user.email!, typed(code));
      assert.equal(res.status, 200, `${JSON.stringify(typed(code))}: ${await res.text()}`);
    }
  });

  test("a code minted for one account does not redeem for a different account, even typed right", async () => {
    const { user: alice } = await register(server, "code_salt_alice");
    const { user: bob } = await register(server, "code_salt_bob");
    await waitForPendingCode(alice.id);
    const aliceCode = await replaceEmailVerifyCode({
      userId: alice.id,
      email: alice.email!,
      ttlMs: 60_000,
    });

    // If the hash were salted by code alone (no email), this would still
    // match alice's own row and return her userId — the email argument
    // naming bob wouldn't matter at all.
    const crossRedeem = await redeemAuthCode({ email: bob.email!, purpose: "email_verify", code: aliceCode });
    assert.equal(crossRedeem, null, "alice's code must not verify bob's account");

    const res = await verify(alice.email!, aliceCode);
    assert.equal(res.status, 200, await res.text());
  });

  // The partial unique index only covers verified addresses, so several unverified accounts may
  // share one: holding the address must not let one of them redeem another's code.
  test("a signed-in account redeems its own code alone", async () => {
    const { user: alice, cookie } = await register(server, "code_shared_alice");
    const { user: bob } = await register(server, "code_shared_bob");
    await waitForPendingCode(alice.id);
    await waitForPendingCode(bob.id);
    const sharedEmail = "code_shared@example.test";
    await db().update(users).set({ email: sharedEmail }).where(inArray(users.id, [alice.id, bob.id]));
    await replaceEmailVerifyCode({ userId: alice.id, email: sharedEmail, ttlMs: 60_000 });
    const bobCode = await replaceEmailVerifyCode({ userId: bob.id, email: sharedEmail, ttlMs: 60_000 });

    const res = await verify(sharedEmail.toUpperCase(), bobCode, { cookie });
    assert.equal(res.status, 400, await res.text());
  });

  test("wrong codes run out for the address that sent them, never for the code's owner", async () => {
    const { user, cookie } = await register(server, "code_owner");
    const { cookie: otherAccount } = await register(server, "code_other");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    const wrong = otherThan(code);

    const send = (from: string, session = "") => verify(user.email!, wrong, { from, cookie: session });
    for (let i = 0; i < 5; i++) assert.equal((await send("203.0.113.1", otherAccount)).status, 400, `try ${i}`);
    const refused = await send("203.0.113.1");
    assert.equal(refused.status, 429, "one address went past its budget");
    assert.equal(((await refused.json()) as { code: string }).code, "RATE_LIMITED");

    for (let i = 0; i < 10; i++) assert.equal((await send(`203.0.113.${10 + i}`)).status, 400, `other address ${i}`);
    for (let i = 0; i < 6; i++) assert.equal((await send("203.0.113.1", cookie)).status, 400, `the owner's own ${i}`);
    const res = await verify(user.email!, code, { from: "203.0.113.99" });
    assert.equal(res.status, 200, await res.text());
  });
});
