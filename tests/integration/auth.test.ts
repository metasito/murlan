import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register, eventually, openSocket, waitForPendingCode } from "../helpers/client.ts";
import { CLIENT_OUTDATED, MIN_PROTOCOL_VERSION } from "../../shared/protocol.ts";
import { userStore, UsernameTakenError } from "../../server/store/userStore.ts";
import { db } from "../../server/store/db.ts";
import { replaceEmailVerifyCode, redeemAuthCode } from "../../server/http/authTokens.ts";
import { authTokens, users } from "../../shared/schema.ts";
import { argon2, randomBytes } from "node:crypto";
import { eq, and } from "drizzle-orm";

// One server for the whole file, shared by both describe blocks below. Guarded
// by hasDatabase() so a checkout with no DB configured still runs `npm test`
// (see skipMessage()) without this hook itself throwing.
let server: TestServer;
before(async () => { if (hasDatabase()) server = await startTestServer(); });
after(async () => { if (server) await server.stop(); });

const NOT_AUTHENTICATED = "Not authenticated";

describe("socket authentication", { skip: hasDatabase() ? false : skipMessage() }, () => {
  // Local wrapper: this suite only cares about accept/reject, not the raw
  // socket, and always closes on success so sockets never leak across cases.
  async function connect(auth: Record<string, unknown>): Promise<{ ok: boolean; err?: string }> {
    const r = await openSocket(server, { auth });
    if (!r.ok) return { ok: false, err: r.err };
    r.socket.close();
    return { ok: true };
  }

  test("a socket with no credentials is rejected", async () => {
    const r = await connect({});
    assert.equal(r.ok, false);
    assert.equal(r.err, NOT_AUTHENTICATED);
  });

  test("a bare userId is rejected — this was a full impersonation vector", async () => {
    const { user } = await register(server, "victim_a");
    const r = await connect({ userId: user.id });
    assert.equal(r.ok, false, "connecting with only a victim's userId must fail");
    assert.equal(r.err, NOT_AUTHENTICATED, "refused for having no credential, not for any other reason");
  });

  test("a valid ticket is accepted", async () => {
    const { cookie } = await register(server, "holder_a");
    const res = await fetch(`${server.url}/api/auth/socket-ticket`, { method: "POST", headers: { cookie } });
    assert.equal(res.status, 200);
    const { ticket } = await res.json();
    const r = await connect({ ticket });
    assert.ok(r.ok, r.err ?? "the socket was rejected with no reason given");
  });

  test("a ticket cannot be replayed", async () => {
    const { cookie } = await register(server, "holder_b");
    const res = await fetch(`${server.url}/api/auth/socket-ticket`, { method: "POST", headers: { cookie } });
    const { ticket } = await res.json();
    const first = await connect({ ticket });
    assert.ok(first.ok, first.err ?? "the socket was rejected with no reason given");
    const second = await connect({ ticket });
    assert.equal(second.ok, false, "a consumed ticket must not authenticate a second socket");
    assert.equal(second.err, NOT_AUTHENTICATED);
  });

  test("a ticket whose session ended since is refused", async () => {
    const { cookie } = await register(server, "holder_out");
    const res = await fetch(`${server.url}/api/auth/socket-ticket`, { method: "POST", headers: { cookie } });
    const { ticket } = await res.json();
    await fetch(`${server.url}/api/auth/logout`, { method: "POST", headers: { cookie } });
    assert.deepEqual(await connect({ ticket }), { ok: false, err: NOT_AUTHENTICATED });
  });

  test("a bundle below the protocol floor is refused as CLIENT_OUTDATED, and keeps its ticket", async () => {
    const { cookie } = await register(server, "holder_old");
    const res = await fetch(`${server.url}/api/auth/socket-ticket`, { method: "POST", headers: { cookie } });
    const { ticket } = await res.json();
    for (const protocolVersion of [MIN_PROTOCOL_VERSION - 1, undefined, "1"]) {
      const r = await connect({ ticket, protocolVersion });
      assert.deepEqual(r, { ok: false, err: CLIENT_OUTDATED }, `protocolVersion ${String(protocolVersion)}`);
    }
    const current = await connect({ ticket });
    assert.ok(current.ok, current.err ?? "the refused handshakes spent the ticket");
  });

  test("a live ticket with a tampered signature is rejected", async () => {
    const { cookie } = await register(server, "holder_forge");
    const res = await fetch(`${server.url}/api/auth/socket-ticket`, { method: "POST", headers: { cookie } });
    const { ticket } = (await res.json()) as { ticket: string };
    const parts = ticket.split(".");
    parts[4] = (parts[4]![0] === "A" ? "B" : "A") + parts[4]!.slice(1);
    const forged = await connect({ ticket: parts.join(".") });
    assert.equal(forged.ok, false, "a ticket whose signature no longer matches must not authenticate");
    const genuine = await connect({ ticket });
    assert.ok(genuine.ok, genuine.err ?? "the untampered ticket was rejected, so the forged one proved nothing");
  });
});

describe("session regeneration on login and registration", { skip: hasDatabase() ? false : skipMessage() }, () => {
  // express-session's default cookie name — server/http/session.ts sets no `name`.
  function sidFromSetCookie(setCookie: string): string {
    const match = /connect\.sid=([^;]+)/.exec(setCookie);
    assert.ok(match, `no connect.sid in set-cookie: ${setCookie}`);
    return match[1];
  }

  test("the session id changes on login", async () => {
    const username = "sid_login";
    const { cookie: cookie1 } = await register(server, username);

    // Send the login on the same cookie register() already produced, the
    // way a returning browser would.
    const res = await fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie1 },
      body: JSON.stringify({ username, password: "murlan-test-pw" }),
    });
    const text = await res.text();
    assert.equal(res.status, 200, text);
    const cookie2 = res.headers.get("set-cookie");
    assert.ok(cookie2, "login response must set a session cookie");

    assert.notEqual(
      sidFromSetCookie(cookie2),
      sidFromSetCookie(cookie1),
      "login must regenerate the session id, not reuse the one the request carried"
    );
  });

  test("the session id changes on registration", async () => {
    // cookie1 stands in for a session an attacker planted on the victim's
    // browser before the victim ever registers — the scenario SEC-04 closes.
    const { cookie: cookie1 } = await register(server, "sid_reg_attacker");

    const res = await fetch(`${server.url}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie1 },
      body: JSON.stringify({ username: "sid_reg_victim", password: "murlan-test-pw", email: "sid_reg_victim@example.test" }),
    });
    const text = await res.text();
    assert.equal(res.status, 202, text);
    const cookie2 = res.headers.get("set-cookie");
    assert.ok(cookie2, "register response must set a session cookie");

    assert.notEqual(
      sidFromSetCookie(cookie2),
      sidFromSetCookie(cookie1),
      "register must regenerate the session id, not reuse the one the request carried"
    );
  });

  test("a registration whose session step fails leaves no orphaned user", async () => {
    const username = "sid_reg_rollback";
    // The register route creates the user row before it touches the session,
    // so a failing session step must delete that row again — otherwise the
    // username is taken by an account nobody can log into.
    //
    // The failure is driven for real, with no test-only seam in the server: a
    // NOT VALID check constraint on the `session` table that startTestServer()
    // pins this app to makes the store's INSERT fail while leaving deletes
    // alone. Deletes have to keep working — rollbackRegistration reaches
    // deleteAccount.ts's deleteUser, which clears the user's own session rows.
    try {
      await server.query(
        `ALTER TABLE "${server.schema}".session ADD CONSTRAINT session_writes_fail CHECK (false) NOT VALID`
      );

      const res = await fetch(`${server.url}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password: "murlan-test-pw", email: `${username}@example.test` }),
      });
      const text = await res.text();
      assert.notEqual(res.status, 202, `registration must fail when the session cannot be saved: ${text}`);
    } finally {
      await server.query(`ALTER TABLE "${server.schema}".session DROP CONSTRAINT session_writes_fail`);
    }

    // The username being free again is the user-visible proof the rollback
    // ran, and a stronger one than reading the users table.
    const retry = await fetch(`${server.url}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "murlan-test-pw", email: `${username}@example.test` }),
    });
    const retryText = await retry.text();
    assert.equal(retry.status, 202, `the rolled-back username must be free again: ${retryText}`);
  });

  test("logging in twice in the same browser still works", async () => {
    const username = "sid_relogin";
    const { cookie: cookie1 } = await register(server, username);

    const res = await fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie1 },
      body: JSON.stringify({ username, password: "murlan-test-pw" }),
    });
    const text = await res.text();
    assert.equal(res.status, 200, text);
    const body = JSON.parse(text) as { id: string; username: string };
    assert.equal(body.username, username);
  });
});

describe("username case", { skip: hasDatabase() ? false : skipMessage() }, () => {
  async function login(username: string) {
    return fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "murlan-test-pw" }),
    });
  }

  async function registerRaw(username: string) {
    return fetch(`${server.url}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "murlan-test-pw", email: `${username}@example.test` }),
    });
  }

  test("an account registered in one casing logs in under any", async () => {
    const { user } = await register(server, "CaseAlice");
    for (const typed of ["CaseAlice", "casealice", "CASEALICE", "cAsEaLiCe"]) {
      const res = await login(typed);
      const body = await res.text();
      assert.equal(res.status, 200, `${typed}: ${body}`);
      assert.equal(JSON.parse(body).id, user.id);
    }
  });

  test("a differently-cased duplicate is refused", async () => {
    await register(server, "CaseBob");
    const res = await registerRaw("casebob");
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, "USERNAME_TAKEN");
  });

  // Registration is a read followed by an unserialised write, so two of them
  // can both pass the pre-check. Only the index refuses the second, and it is
  // reached by inserting directly — the route's own check would mask it.
  test("the database refuses a differently-cased duplicate the pre-check let through", async () => {
    await userStore.createUser({ username: "CaseCarol", password: "x" });
    await assert.rejects(
      () => userStore.createUser({ username: "casecarol", password: "x" }),
      UsernameTakenError
    );

    const { cookie } = await register(server, "CaseSearcher");
    for (const typed of ["CaseCarol", "casecarol", "CASECAROL"]) {
      const res = await fetch(
        `${server.url}/api/users/search?username=${encodeURIComponent(typed)}`,
        { headers: { cookie } }
      );
      const body = await res.text();
      assert.equal(res.status, 200, `${typed}: ${body}`);
      assert.equal(JSON.parse(body).username.toLowerCase(), "casecarol");
    }
  });
});

// #41: the pre-existing authLimiter is per-IP and was login's only defense,
// so one shared home or office NAT shared a single small budget across every
// account behind it. These prove the fix: a per-username limiter that
// actually bounds one account's guesses, without one account's bad luck (or
// an attacker) locking out its neighbors on the same network.
describe("login rate limiting", { skip: hasDatabase() ? false : skipMessage() }, () => {
  async function login(username: string, password: string) {
    return fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
  }

  test("a shared IP does not lock a second account out of login", async () => {
    const attacked = "ratelimit_victim_a";
    await register(server, attacked);
    // MURLAN_LOGIN_USERNAME_RATE_LIMIT is 5 in tests (testServer.ts) — one
    // past it is what used to also spend the single shared authLimiter
    // budget every account on this IP drew from.
    for (let i = 0; i < 6; i++) await login(attacked, "definitely-wrong");

    const bystander = "ratelimit_bystander";
    await register(server, bystander);
    const res = await login(bystander, "murlan-test-pw");
    const body = await res.text();
    assert.equal(res.status, 200, `a second account on the same IP was blocked: ${body}`);
  });

  test("one account still gets limited, even with its own right password", async () => {
    const username = "ratelimit_target";
    await register(server, username);
    for (let i = 0; i < 5; i++) {
      const res = await login(username, "definitely-wrong");
      assert.equal(res.status, 401, `attempt ${i} should still reach the real check`);
    }

    // Over budget now — even the correct password must not get through,
    // because the limiter runs before the credential check, not after it.
    const res = await login(username, "murlan-test-pw");
    const body = await res.text();
    assert.equal(res.status, 401, `a limited account logged in anyway: ${body}`);
    assert.deepEqual(JSON.parse(body), {
      message: "Wrong username or password",
      code: "INVALID_CREDENTIALS",
      params: {},
    });
  });

  test("wrong guesses from one address do not lock the player out of another, until the username's own ceiling", async () => {
    const username = "ratelimit_two_addresses";
    await register(server, username);
    const from = (address: string, password: string) =>
      fetch(`${server.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": address },
        body: JSON.stringify({ username, password }),
      });
    const ceiling = process.env.MURLAN_LOGIN_USERNAME_CEILING;
    server.app.set("trust proxy", 1);
    try {
      for (let i = 0; i < 6; i++) await from("203.0.113.7", "definitely-wrong");
      assert.equal((await from("203.0.113.7", "murlan-test-pw")).status, 401, "the guessing address was not limited");
      const home = await from("198.51.100.4", "murlan-test-pw");
      assert.equal(home.status, 200, await home.text());

      // Five guesses reached the ceiling's count; the ones the pair already refused did not.
      process.env.MURLAN_LOGIN_USERNAME_CEILING = "7";
      for (let i = 0; i < 2; i++) await from(`203.0.113.${20 + i}`, "definitely-wrong");
      const capped = await from("198.51.100.4", "murlan-test-pw");
      const cappedBody = await capped.text();
      assert.equal(capped.status, 401, "many addresses guessed one account without bound");
      const wrong = await from("198.51.100.5", "definitely-wrong");
      assert.equal(cappedBody, await wrong.text(), "the ceiling answers differently from a wrong password");
    } finally {
      server.app.set("trust proxy", false);
      if (ceiling === undefined) delete process.env.MURLAN_LOGIN_USERNAME_CEILING;
      else process.env.MURLAN_LOGIN_USERNAME_CEILING = ceiling;
    }
  });

  test("an account hashed at an outdated cost logs in, and its hash is upgraded to the current one", async () => {
    const { user } = await register(server, "legacy_hash");
    const nonce = randomBytes(16);
    const tag = await new Promise<Buffer>((resolve, reject) =>
      argon2("argon2id", { message: "murlan-test-pw", nonce, memory: 256, passes: 2, parallelism: 1, tagLength: 32 },
        (err, derived) => (err ? reject(err) : resolve(derived))));
    const unpadded = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");
    const legacy = `$argon2id$v=19$m=256,t=2,p=1$${unpadded(nonce)}$${unpadded(tag)}`;
    await db().update(users).set({ password: legacy }).where(eq(users.id, user.id));

    assert.equal((await login("legacy_hash", "definitely-wrong")).status, 401);
    assert.equal((await userStore.getUser(user.id))?.password, legacy, "a wrong password rewrote the hash");

    const res = await login("legacy_hash", "murlan-test-pw");
    assert.equal(res.status, 200, await res.text());
    const upgraded = await eventually(async () => {
      const stored = (await userStore.getUser(user.id))?.password;
      return stored && stored !== legacy ? stored : null;
    }, "the upgraded hash");
    assert.equal((await login("legacy_hash", "murlan-test-pw")).status, 200);
    assert.equal((await login("legacy_hash", "definitely-wrong")).status, 401);

    await userStore.upgradePasswordHash(user.id, legacy, "stale");
    assert.equal((await userStore.getUser(user.id))?.password, upgraded, "an upgrade overwrote a password changed since");
  });

  test("a limited response does not time like a fast rejection — it pays a check's cost like a real one", async () => {
    const limited = "ratelimit_timing_acct";
    await register(server, limited);
    for (let i = 0; i < 5; i++) await login(limited, "definitely-wrong");

    const SAMPLES = 6;
    const limitedMs: number[] = [];
    const genuineMs: number[] = [];

    for (let i = 0; i < SAMPLES; i++) {
      let t0 = performance.now();
      const limitedRes = await login(limited, "definitely-wrong");
      limitedMs.push(performance.now() - t0);
      assert.equal(limitedRes.status, 401);

      const genuine = `ratelimit_timing_fresh_${i}`;
      await register(server, genuine);
      t0 = performance.now();
      const genuineRes = await login(genuine, "definitely-wrong");
      genuineMs.push(performance.now() - t0);
      assert.equal(genuineRes.status, 401);
    }

    const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    const limitedAvg = avg(limitedMs);
    const genuineAvg = avg(genuineMs);

    // Not asserting near-equality — CI timing is noisy. What the regression
    // this guards against looks like is a limiter that answers without ever
    // hashing: a large, consistent gap, not sampling noise. A loose
    // floor catches that without making the suite flaky.
    assert.ok(
      limitedAvg > genuineAvg * 0.5,
      `limited responses averaged ${limitedAvg.toFixed(1)}ms vs ${genuineAvg.toFixed(1)}ms ` +
        `for a genuine wrong password — the decoy check may not be running`
    );
  });
});

// #861: email required at signup, and a token that proves control of it.
describe("email at signup", { skip: hasDatabase() ? false : skipMessage() }, () => {
  async function registerRaw(body: Record<string, unknown>) {
    return fetch(`${server.url}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  test("registration requires a well-formed email", async () => {
    const res = await registerRaw({
      username: "email_missing",
      password: "murlan-test-pw",
      email: "not-an-email",
    });
    assert.equal(res.status, 400, await res.text());
  });

  test("registration stores the email and mints an email_verify token", async () => {
    const { user } = await register(server, "email_stores");
    const stored = await userStore.getUser(user.id);
    assert.equal(stored?.email, "email_stores@example.test");
    assert.equal(stored?.emailVerifiedAt, null);
    const readRows = () =>
      db()
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "email_verify")));

    // register() replies before minting (#897) precisely so the mint can
    // never be timed from the response — the row is not guaranteed to exist
    // the instant the 202 lands, only shortly after (tests/integration/
    // passwordReset.test.ts's identical "mints exactly one" poll).
    const rows = await eventually(async () => {
      const found = await readRows();
      return found.length > 0 ? found : null;
    }, "register's email_verify token");
    assert.equal(rows.length, 1, "register must mint exactly one email_verify token");
    assert.equal(rows[0]!.usedAt, null);
  });

  // #897: unlike a duplicate username (public, reported plainly above), a
  // duplicate email answers identically whether it was free or already
  // claimed — there is no separate "taken" branch left to distinguish by
  // status, body or timing. An unverified email is a claim, not a
  // possession (users_email_verified_lower_uq, shared/schema.ts), so this
  // registration still creates its own account; the two rows simply share
  // an unverified address until one of them verifies it.
  test("a duplicate email answers identically to a free one, and still creates its own account", async () => {
    const { user: owner } = await register(server, "email_dup_owner");
    const res = await registerRaw({
      username: "email_dup_other",
      password: "murlan-test-pw",
      email: "EMAIL_DUP_OWNER@Example.Test",
    });
    const text = await res.text();
    assert.equal(res.status, 202, text);
    assert.equal(JSON.parse(text).code, "CHECK_YOUR_EMAIL");
    const other = await userStore.getUserByUsername("email_dup_other");
    assert.ok(other, "the taken-address branch must still create an account");
    assert.notEqual(other.id, owner.id);
    assert.equal(other.email?.toLowerCase(), "email_dup_owner@example.test");
    assert.equal(other.emailVerifiedAt, null, "an unverified claim, not a possession");
  });

  test("verify-email redeems a code once, and a second redemption fails", async () => {
    const { user } = await register(server, "verify_once");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });

    const first = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: user.email, code }),
    });
    assert.equal(first.status, 200, await first.text());
    const stored = await userStore.getUser(user.id);
    assert.ok(stored?.emailVerifiedAt, "emailVerifiedAt must be set after redemption");

    const second = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: user.email, code }),
    });
    assert.equal(second.status, 400, "a consumed code must not redeem twice");
    assert.equal((await second.json()).code, "INVALID_TOKEN");

    // Same guard the route uses, exercised directly: a used code is refused
    // by redeemAuthCode itself, not only by some outer route-level check.
    const direct = await redeemAuthCode({ email: user.email!, purpose: "email_verify", code });
    assert.equal(direct, null, "redeemAuthCode must refuse an already-used code");
  });

  test("an expired code fails to redeem", async () => {
    const { user } = await register(server, "verify_expired");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({
      userId: user.id,
      email: user.email!,
      ttlMs: -60_000,
    });

    const res = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: user.email, code }),
    });
    const text = await res.text();
    assert.equal(res.status, 400, text);
    assert.equal(JSON.parse(text).code, "INVALID_TOKEN");

    const direct = await redeemAuthCode({ email: user.email!, purpose: "email_verify", code });
    assert.equal(direct, null, "an expired code must not redeem via the module either");
  });

  // #892/#895: redeemAuthToken used to sweep every expired row on every call
  // — redeemAuthCode inherits the same guarantee. A wrong code must still be
  // refused without touching a row it has nothing to do with.
  test("a POST to verify-email does not sweep an unrelated expired row", async () => {
    const { user } = await register(server, "verify_no_sweep");
    await waitForPendingCode(user.id);
    await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: -60_000 });

    const res = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: user.email, code: "000000" }),
    });
    assert.equal(res.status, 400, await res.text());

    const rows = await server.query(
      `SELECT 1 FROM "${server.schema}".auth_tokens t
         JOIN "${server.schema}".users u ON u.id = t.user_id
        WHERE u.username = $1 AND t.purpose = 'email_verify'`,
      ["verify_no_sweep"]
    );
    assert.equal(
      rows.length,
      1,
      "an expired row must still be there — the sweep is on a schedule (server/game/retention.ts), not this route"
    );
  });

  test("registration still succeeds when the mail provider is not configured", async () => {
    // testServer.ts sets no RESEND_API_KEY/MAIL_FROM_ADDRESS, so this exercises
    // the actual "no config" path sendMail() takes in this suite, not a mock.
    const res = await registerRaw({
      username: "email_no_provider",
      password: "murlan-test-pw",
      email: "email_no_provider@example.test",
    });
    assert.equal(res.status, 202, await res.text());
  });

  // #875/#893: a misconfigured mailer must be loud, not a `warn` nobody
  // reads. Asserting the row, not the log line — a log assertion would pass
  // on the very defect this exists to catch.
  test("a misconfigured mailer writes a mail.sendFailed event row, not just a log line", async () => {
    // Counted before/after rather than filtered by occurred_at: the test
    // process and the database run as separate clocks (a container's own
    // clock, in the dev stack), so "since this Date()" is not a safe bound.
    const countFailures = async () =>
      Number(
        (
          await server.query<{ n: string }>(
            `SELECT count(*) AS n FROM "${server.schema}".events WHERE name = 'mail.sendFailed'`
          )
        )[0]!.n
      );
    const before = await countFailures();

    const res = await registerRaw({
      username: "email_loud_failure",
      password: "murlan-test-pw",
      email: "email_loud_failure@example.test",
    });
    assert.equal(res.status, 202, await res.text());

    await eventually(async () => (await countFailures()) > before, "sendMail's failure to become an events row");

    const latest = await server.query<{ context: { mailFailureReason?: string } }>(
      `SELECT context FROM "${server.schema}".events
        WHERE name = 'mail.sendFailed' ORDER BY occurred_at DESC LIMIT 1`
    );
    assert.equal(latest[0]!.context.mailFailureReason, "unconfigured");
  });
});
