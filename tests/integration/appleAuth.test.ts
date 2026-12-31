// tests/integration/appleAuth.test.ts — POST /api/auth/apple end to end. Apple is stood in for at
// `globalThis.fetch`, so the server has no switch that would make it trust another key.
import { test, before, after, afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import { exportJWK, exportPKCS8, generateKeyPair, decodeJwt, decodeProtectedHeader, SignJWT, type JWK } from "jose";
import { eq } from "drizzle-orm";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { db } from "../../server/store/db.ts";
import { userStore } from "../../server/store/userStore.ts";
import { replaceAuthCode } from "../../server/http/authTokens.ts";
import { settleInFlight } from "../../server/shared/inFlight.ts";
import { users } from "../../shared/schema.ts";

const APPLE = "https://appleid.apple.com";
const BUNDLE = "com.metasito.murlan";
const PASSWORD = "murlan-test-pw";

describe("sign in with Apple", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let jwk: JWK;
  let appleKey: CryptoKey;
  let otherKey: CryptoKey;
  let keysUp = false;
  let revokeStatus = 200;
  let tokenStatus = 200;
  /** Awaited before the token endpoint answers. */
  let beforeToken: () => Promise<unknown> = async () => {};
  const calls: { path: string; form: URLSearchParams }[] = [];
  const realFetch = globalThis.fetch;

  before(async () => {
    const pair = await generateKeyPair("RS256");
    appleKey = pair.privateKey;
    otherKey = (await generateKeyPair("RS256")).privateKey;
    jwk = { ...(await exportJWK(pair.publicKey)), kid: "apple-1", alg: "RS256", use: "sig" };
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (!url.startsWith(APPLE)) return realFetch(input, init);
      const path = url.slice(APPLE.length);
      if (path === "/auth/keys") {
        if (!keysUp) throw new TypeError("fetch failed");
        return Response.json({ keys: [jwk] });
      }
      calls.push({ path, form: new URLSearchParams(String(init?.body)) });
      if (path === "/auth/revoke") return new Response(null, { status: revokeStatus });
      await beforeToken();
      return Response.json({ refresh_token: `refresh-${calls.length}` }, { status: tokenStatus });
    };
    server = await startTestServer();
  });
  after(async () => {
    globalThis.fetch = realFetch;
    if (server) await server.stop();
  });
  afterEach(() => {
    calls.length = 0;
    revokeStatus = 200;
    tokenStatus = 200;
    beforeToken = async () => {};
    delete process.env.APPLE_KEY_ID;
    delete process.env.APPLE_PRIVATE_KEY;
  });

  async function configureKey() {
    const pair = await generateKeyPair("ES256", { extractable: true });
    process.env.APPLE_KEY_ID = "KEY123";
    process.env.APPLE_PRIVATE_KEY = (await exportPKCS8(pair.privateKey)).replaceAll("\n", "\\n");
  }

  function token(
    sub: string,
    claims: Record<string, unknown> = {},
    { key = appleKey, aud = BUNDLE, iss = APPLE, iat = "-1m", exp = "10m" }: { key?: CryptoKey; aud?: string; iss?: string; iat?: string; exp?: string } = {}
  ) {
    return new SignJWT({ email: `${sub}@example.test`, email_verified: true, ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "apple-1" })
      .setSubject(sub)
      .setAudience(aud)
      .setIssuer(iss)
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .sign(key);
  }

  function post(path: string, body: object, cookie?: string) {
    return fetch(`${server.url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(cookie && { cookie }) },
      body: JSON.stringify(body),
    });
  }

  async function apple(identityToken: string, extra: object = {}) {
    const res = await post("/api/auth/apple", { identityToken, ...extra });
    return { status: res.status, body: JSON.parse(await res.text()), cookie: res.headers.get("set-cookie") ?? "" };
  }

  const row = async (id: string) => (await db().select().from(users).where(eq(users.id, id)))[0];
  const bySub = (sub: string) => db().select().from(users).where(eq(users.appleSub, sub));

  /** A registered account whose address is verified. */
  async function verifiedAccount(username: string) {
    const { user } = await register(server, username);
    await db().update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, user.id));
    return user;
  }

  // First: jose keeps the keys once it has read them.
  test("Apple's keys unreachable is a 503, not a refused token", async () => {
    const { status, body } = await apple(await token("sub_down"));
    assert.equal(status, 503);
    assert.equal(body.code, "APPLE_UNAVAILABLE");
    keysUp = true;
  });

  test("a new player is asked for a username, then has a verified account and returns to it", async () => {
    const identity = await token("sub_new", { email_verified: "true" });
    const asked = await apple(identity);
    assert.equal(asked.status, 409);
    assert.equal(asked.body.code, "APPLE_USERNAME_REQUIRED");

    const made = await apple(identity, { username: "apple_new" });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.deepEqual(
      { ...made.body, id: undefined },
      { id: undefined, username: "apple_new", figure: null, tutorialSeenAt: null, friendsMayWatch: true, email: "sub_new@example.test", emailVerified: true, hasPassword: false }
    );
    const me = await fetch(`${server.url}/api/auth/me`, { headers: { cookie: made.cookie } });
    assert.deepEqual(await me.json(), made.body);

    const back = await apple(await token("sub_new", { email: undefined, email_verified: undefined }));
    assert.equal(back.status, 200);
    assert.equal(back.body.id, made.body.id);
  });

  test("a taken username is refused under its field, and a forbidden one by registration's rule", async () => {
    await register(server, "apple_taken");
    const identity = await token("sub_taken");
    const taken = await apple(identity, { username: "Apple_Taken" });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.fields.username.code, "USERNAME_TAKEN");
    const short = await apple(identity, { username: "a" });
    assert.equal(short.status, 400);
    assert.equal(short.body.fields.username.code, "USERNAME_TOO_SHORT");
    assert.equal((await bySub("sub_taken")).length, 0);
  });

  test("tokens that are tampered, expired, for another app or from another issuer are refused", async () => {
    const good = await token("sub_bad");
    const [head, , signature] = good.split(".");
    const forged = Buffer.from(JSON.stringify({ ...decodeJwt(good), sub: "someone_else" })).toString("base64url");
    const refused = {
      tampered: `${head}.${forged}.${signature}`,
      "signed by another key": await token("sub_bad", {}, { key: otherKey }),
      expired: await token("sub_bad", {}, { exp: "-1m" }),
      "one whose code has run out": await token("sub_bad", {}, { iat: "-6m" }),
      "another app's": await token("sub_bad", {}, { aud: "com.example.other" }),
      "another issuer's": await token("sub_bad", {}, { iss: "https://example.test" }),
      garbage: "not-a-token",
    };
    for (const [why, identity] of Object.entries(refused)) {
      const { status, body } = await apple(identity, { username: "apple_bad" });
      assert.equal(status, 401, why);
      assert.equal(body.code, "APPLE_TOKEN_INVALID", why);
    }
  });

  test("an account holding the address is linked by its password alone", async () => {
    const user = await verifiedAccount("apple_link");
    const identity = await token("sub_link", { email: "Apple_Link@example.test" });
    const asked = await apple(identity, { username: "apple_link_2" });
    assert.equal(asked.status, 409);
    assert.equal(asked.body.code, "APPLE_LINK_REQUIRED");

    const wrong = await apple(identity, { password: "not-it" });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.fields.password.code, "INVALID_CREDENTIALS");
    assert.equal((await row(user.id))!.appleSub, null);

    const right = await apple(identity, { password: PASSWORD });
    assert.equal(right.status, 200);
    assert.equal(right.body.id, user.id);
    assert.equal(right.body.hasPassword, true);
    assert.equal((await apple(identity)).body.id, user.id);
  });

  test("password guesses while linking run out, for the right password too", async () => {
    await verifiedAccount("apple_guess");
    const identity = await token("sub_guess", { email: "apple_guess@example.test" });
    for (let i = 0; i < 10; i++) assert.equal((await apple(identity, { password: `wrong-${i}` })).status, 401);
    const limited = await apple(identity, { password: PASSWORD });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, "RATE_LIMITED");
  });

  test("an address unverified on either side links nothing", async () => {
    const claimed = await register(server, "apple_claim");
    const made = await apple(await token("sub_claim", { email: "apple_claim@example.test" }), { username: "apple_claim_2", password: PASSWORD });
    assert.equal(made.status, 200);
    assert.notEqual(made.body.id, claimed.user.id, "an unverified claim was linked");

    const holder = await verifiedAccount("apple_unverified");
    const identity = await token("sub_unverified", { email: "apple_unverified@example.test", email_verified: "false" });
    const other = await apple(identity, { username: "apple_unver_2", password: PASSWORD });
    assert.equal(other.status, 200);
    assert.notEqual(other.body.id, holder.id);
    assert.equal(other.body.email, null, "an address Apple did not verify was kept");
  });

  test("a suspended account is refused as login refuses it, and is not linked", async () => {
    const user = await verifiedAccount("apple_susp");
    await userStore.suspend(user.id);
    const identity = await token("sub_susp", { email: "apple_susp@example.test" });
    const linking = await apple(identity, { password: PASSWORD });
    const login = await post("/api/auth/login", { username: "apple_susp", password: PASSWORD });
    assert.equal(linking.status, login.status);
    assert.deepEqual(linking.body, await login.json());
    assert.equal((await row(user.id))!.appleSub, null);

    await db().update(users).set({ appleSub: "sub_susp" }).where(eq(users.id, user.id));
    assert.equal((await apple(identity)).body.code, "ACCOUNT_SUSPENDED");
  });

  test("concurrent first sign-ins make one account, whatever names they carry", async () => {
    for (const names of [["apple_twin", "apple_twin"], ["apple_twin_a", "apple_twin_b"]]) {
      const sub = `sub_${names[1]}`;
      const identity = await token(sub);
      const both = await Promise.all(names.map((username) => apple(identity, { username })));
      assert.deepEqual(both.map((r) => r.status), [200, 200], JSON.stringify(both.map((r) => r.body)));
      assert.equal(both[0]!.body.id, both[1]!.body.id);
      assert.equal((await bySub(sub)).length, 1);
    }
  });

  test("an account its twin made after the lookup by subject is signed in, not asked for a password", async (t) => {
    const identity = await token("sub_late_twin");
    const { body: twin } = await apple(identity, { username: "apple_late_twin" });
    const lookup = t.mock.method(userStore, "getUserByAppleSub", async () => undefined);
    const second = await apple(identity, { username: "apple_late_twin" });
    assert.equal(lookup.mock.callCount(), 1);
    assert.equal(second.status, 200);
    assert.equal(second.body.id, twin.id);
  });

  test("a first sign-in whose session cannot be saved leaves no account", async () => {
    const identity = await token("sub_rollback");
    await server.query("ALTER TABLE session ADD CONSTRAINT session_writes_fail CHECK (false) NOT VALID");
    try {
      assert.equal((await apple(identity, { username: "apple_rollback" })).status, 500);
    } finally {
      await server.query("ALTER TABLE session DROP CONSTRAINT session_writes_fail");
    }
    assert.equal((await bySub("sub_rollback")).length, 0);
  });

  test("an address another account verifies during creation asks for that account's password", async (t) => {
    const { user } = await register(server, "apple_late");
    const create = userStore.createUser;
    t.mock.method(userStore, "createUser", async (values: Parameters<typeof create>[0]) => {
      await userStore.markEmailVerified(user.id, "apple_late@example.test");
      return create(values);
    });
    const { status, body } = await apple(await token("sub_late", { email: "apple_late@example.test" }), { username: "apple_late_2" });
    assert.equal(status, 409);
    assert.equal(body.code, "APPLE_LINK_REQUIRED");
  });

  test("an account without a password refuses login and a password change, and a reset gives it one", async () => {
    const { body: user, cookie } = await apple(await token("sub_reset"), { username: "apple_reset" });
    const login = (password: string) => post("/api/auth/login", { username: "apple_reset", password });
    const refused = await login(PASSWORD);
    assert.equal(refused.status, 401);
    assert.equal((await refused.json()).code, "INVALID_CREDENTIALS");
    const change = await post("/api/auth/change-password", { currentPassword: PASSWORD, newPassword: "another-good-pw" }, cookie);
    assert.equal(change.status, 401);

    const email = user.email as string;
    const code = await replaceAuthCode({ userId: user.id, email, purpose: "password_reset", ttlMs: 60_000 });
    assert.equal((await post("/api/auth/reset-password", { email, code, newPassword: "another-good-pw" })).status, 200);
    const signedIn = await login("another-good-pw");
    assert.equal(signedIn.status, 200);
    assert.equal((await signedIn.json()).hasPassword, true);
    assert.equal((await apple(await token("sub_reset"))).body.id, user.id, "Apple stays linked");
  });

  test("the code is exchanged after signing in, and deleting the account revokes the token", async () => {
    await configureKey();
    const { body: user, cookie } = await apple(await token("sub_del"), { username: "apple_del", authorizationCode: "code-1" });
    await settleInFlight(5_000);
    const exchange = calls[0]!;
    assert.equal(exchange.path, "/auth/token");
    assert.equal(exchange.form.get("grant_type"), "authorization_code");
    assert.equal(exchange.form.get("code"), "code-1");
    assert.equal(exchange.form.get("client_id"), BUNDLE);
    const secret = exchange.form.get("client_secret")!;
    assert.deepEqual(decodeProtectedHeader(secret), { alg: "ES256", kid: "KEY123" });
    const { iss, sub, aud } = decodeJwt(secret);
    assert.deepEqual({ iss, sub, aud }, { iss: "G8M8Q6XC82", sub: BUNDLE, aud: APPLE });
    const stored = (await row(user.id))!.appleRefreshToken;
    assert.equal(stored, "refresh-1");

    revokeStatus = 500;
    const gone = await fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie } });
    assert.equal(gone.status, 200, "a failing revoke stopped the deletion");
    await settleInFlight(5_000);
    assert.equal(await row(user.id), undefined);
    assert.equal(calls[1]!.path, "/auth/revoke");
    assert.equal(calls[1]!.form.get("token"), stored);
  });

  test("a refused exchange leaves the player signed in", async () => {
    await configureKey();
    tokenStatus = 400;
    const { status, body } = await apple(await token("sub_code"), { username: "apple_code", authorizationCode: "spent" });
    await settleInFlight(5_000);
    assert.equal(status, 200);
    assert.equal(calls.length, 1);
    assert.equal((await row(body.id))!.appleRefreshToken, null);
  });

  test("a token that arrives after the account was deleted is revoked", async () => {
    await configureKey();
    beforeToken = () => db().delete(users).where(eq(users.appleSub, "sub_gone"));
    await apple(await token("sub_gone"), { username: "apple_gone", authorizationCode: "code-2" });
    await settleInFlight(5_000);
    assert.deepEqual(calls.map((c) => c.path), ["/auth/token", "/auth/revoke"]);
    assert.equal(calls[1]!.form.get("token"), "refresh-1");
  });

  test("without the key nothing is sent to Apple", async () => {
    const { status } = await apple(await token("sub_nokey"), { username: "apple_nokey", authorizationCode: "code-3" });
    await settleInFlight(5_000);
    assert.equal(status, 200);
    assert.deepEqual(calls, []);
  });
});
