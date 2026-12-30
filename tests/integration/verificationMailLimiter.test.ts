// Every route that mails a verification code spends one budget per address, whichever account asks:
// a budget per route, or per account, grows with each account an attacker registers.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { settleInFlight } from "../../server/shared/inFlight.ts";
import { register as registerUser } from "../helpers/client.ts";

describe("verification mail to one address is capped across routes and accounts", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  const post = (route: string, cookie: string, body: object) =>
    fetch(`${server.url}/api/auth/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });

  async function register(username: string, email: string) {
    const res = await post("register", "", { username, password: "murlan-test-pw", email });
    await res.text();
    return { status: res.status, cookie: res.headers.get("set-cookie") ?? "" };
  }

  /** An account from before an email was asked for at signup, the only kind add-email serves. */
  async function withoutEmail(username: string) {
    const { user, cookie } = await registerUser(server, username);
    await server.query("UPDATE users SET email = NULL WHERE id = $1", [user.id]);
    return cookie;
  }

  // MURLAN_VERIFICATION_MAIL_RATE_LIMIT is 5 (tests/helpers/testServer.ts).
  test("register, resend and add-email spend one budget, and another address keeps its own", async () => {
    const victim = "one_mailbox@example.test";
    const first = await register("mailbox_a", victim);
    const second = await register("mailbox_b", victim.toUpperCase());
    assert.deepEqual([first.status, second.status], [202, 202]);
    const third = await withoutEmail("mailbox_c");
    const fourth = await withoutEmail("mailbox_d");

    assert.equal((await post("add-email", third, { email: victim })).status, 200);
    assert.equal((await post("resend-verification", first.cookie, {})).status, 200);
    assert.equal((await post("resend-verification", second.cookie, {})).status, 200);

    for (const [route, cookie, body] of [
      ["resend-verification", second.cookie, {}],
      ["resend-verification", first.cookie, {}],
      ["add-email", fourth, { email: victim }],
      ["register", "", { username: "mailbox_e", password: "murlan-test-pw", email: victim }],
    ] as const) {
      const res = await post(route, cookie, body);
      assert.equal(res.status, 429, `${route} mailed the address past its budget`);
      assert.equal(((await res.json()) as { code: string }).code, "RATE_LIMITED");
    }

    assert.equal((await register("mailbox_f", "another_mailbox@example.test")).status, 202);
    assert.equal((await post("add-email", fourth, { email: "mailbox_d2@example.test" })).status, 200);
  });

  test("a sign-up refused for a taken name spends nothing", async () => {
    const mailbox = "mailbox_taken@example.test";
    assert.equal((await register("mailbox_owner", "mailbox_owner@example.test")).status, 202);
    for (let i = 0; i < 6; i++) assert.equal((await register("MAILBOX_owner", mailbox)).status, 409);
    assert.equal((await register("mailbox_free", mailbox)).status, 202);
  });

  test("a resend that mails nothing spends nothing", async () => {
    const { cookie } = await register("mailbox_verified", "mailbox_verified@example.test");
    await server.query("UPDATE users SET email_verified_at = now() WHERE username = 'mailbox_verified'");
    for (let i = 0; i < 6; i++) assert.equal((await post("resend-verification", cookie, {})).status, 409);
  });

  test("one address asks for a bounded number of mails across every route, and still signs up past it", async (t) => {
    const suiteBudget = process.env.MURLAN_MAIL_RATE_LIMIT;
    t.after(() => void (process.env.MURLAN_MAIL_RATE_LIMIT = suiteBudget));
    const bare = await withoutEmail("household_a");
    const asked = await register("household_b", "household_b@example.test");
    // Nothing this file asked for so far may count against the four below.
    const from = (address: string) => (route: string, cookie: string, body: object) =>
      fetch(`${server.url}/api/auth/${route}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, "x-forwarded-for": address },
        body: JSON.stringify(body),
      });
    server.app.set("trust proxy", 1);
    t.after(() => server.app.set("trust proxy", false));
    process.env.MURLAN_MAIL_RATE_LIMIT = "4";
    const home = from("203.0.113.40");
    const signUp = (username: string) => home("register", "", { username, password: "murlan-test-pw", email: `${username}@example.test` });

    assert.equal((await signUp("household_c")).status, 202);
    assert.equal((await home("add-email", bare, { email: "household_a@example.test" })).status, 200);
    assert.equal((await home("resend-verification", asked.cookie, {})).status, 200);
    assert.equal((await home("request-password-reset", "", { email: "household_x@example.test" })).status, 200);

    for (const [route, cookie, body] of [
      ["add-email", await withoutEmail("household_d"), { email: "household_d@example.test" }],
      ["resend-verification", asked.cookie, {}],
      ["request-password-reset", "", { email: "household_y@example.test" }],
    ] as const) {
      const res = await home(route, cookie, body);
      assert.equal(res.status, 429, route);
      assert.equal(((await res.json()) as { code: string }).code, "RATE_LIMITED");
    }

    const past = await signUp("household_e");
    assert.equal(past.status, 202, await past.text());
    await settleInFlight(5_000);
    const codes = (username: string) =>
      server.query("SELECT 1 FROM auth_tokens t JOIN users u ON u.id = t.user_id WHERE u.username = $1", [username]);
    assert.deepEqual([(await codes("household_c")).length, (await codes("household_e")).length], [1, 0]);

    assert.equal((await from("203.0.113.41")("resend-verification", past.headers.get("set-cookie")!, {})).status, 200);
  });
});
