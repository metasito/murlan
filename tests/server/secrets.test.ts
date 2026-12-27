// Per-purpose secrets: one required secret each for the session cookie, socket tickets and
// rate-limit hashes, so rotating one never invalidates the rest. Each accepts its previous
// secret for verification only while a rotation is in flight.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  metricsTokens,
  rateLimitSecret,
  sessionCookieSecrets,
  socketTicketSecrets,
} from "../../server/http/bootEnv.ts";
import { mintSocketTicket, verifySocketTicket } from "../../server/socket/ticket.ts";

const COOKIE = "cookie-secret";
const TICKET = "ticket-secret";
const LIMITS = "limits-secret";

describe("secret resolution", () => {
  test("each purpose reads only its own secret", () => {
    const env = { SESSION_COOKIE_SECRET: COOKIE, SOCKET_TICKET_SECRET: TICKET, RATE_LIMIT_SECRET: LIMITS };
    assert.deepEqual(sessionCookieSecrets(env), [COOKIE]);
    assert.deepEqual(socketTicketSecrets(env), [TICKET]);
    assert.equal(rateLimitSecret(env), LIMITS);
  });

  test("the previous secret is accepted after the current one, never instead of it", () => {
    const env = {
      SESSION_COOKIE_SECRET: COOKIE,
      SESSION_COOKIE_SECRET_PREVIOUS: "old-cookie",
      SOCKET_TICKET_SECRET: TICKET,
      SOCKET_TICKET_SECRET_PREVIOUS: "old-ticket",
    };
    assert.deepEqual(sessionCookieSecrets(env), [COOKIE, "old-cookie"]);
    assert.deepEqual(socketTicketSecrets(env), [TICKET, "old-ticket"]);
  });

  test("metrics has its own token and previous, and none outside production is not an error here", () => {
    assert.deepEqual(metricsTokens({}), []);
    assert.deepEqual(metricsTokens({ METRICS_TOKEN: "now", METRICS_TOKEN_PREVIOUS: "before" }), ["now", "before"]);
  });

  test("a secret set but empty refuses rather than being read as unset", () => {
    assert.throws(() => sessionCookieSecrets({ SESSION_COOKIE_SECRET: "" }), /SESSION_COOKIE_SECRET is set but empty/);
    assert.throws(() => socketTicketSecrets({ SOCKET_TICKET_SECRET: "" }), /SOCKET_TICKET_SECRET is set but empty/);
    assert.throws(
      () => sessionCookieSecrets({ SESSION_COOKIE_SECRET: COOKIE, SESSION_COOKIE_SECRET_PREVIOUS: "" }),
      /SESSION_COOKIE_SECRET_PREVIOUS is set but empty/
    );
    assert.throws(() => metricsTokens({ METRICS_TOKEN: "" }), /METRICS_TOKEN is set but empty/);
    assert.throws(() => metricsTokens({ METRICS_TOKEN: "now", METRICS_TOKEN_PREVIOUS: "" }), /METRICS_TOKEN_PREVIOUS is set but empty/);
  });

  test("a purpose with no secret refuses, naming it", () => {
    assert.throws(() => sessionCookieSecrets({}), /Missing required secret: SESSION_COOKIE_SECRET/);
    assert.throws(() => socketTicketSecrets({}), /Missing required secret: SOCKET_TICKET_SECRET/);
    assert.throws(() => rateLimitSecret({}), /Missing required secret: RATE_LIMIT_SECRET/);
  });
});

describe("rotating one secret does not invalidate the others", () => {
  const saved = { ...process.env };
  const setEnv = (env: Record<string, string | undefined>) => {
    for (const key of [
      "SESSION_COOKIE_SECRET",
      "SESSION_COOKIE_SECRET_PREVIOUS",
      "SOCKET_TICKET_SECRET",
      "SOCKET_TICKET_SECRET_PREVIOUS",
      "RATE_LIMIT_SECRET",
    ]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  };

  test("a ticket minted before the cookie secret rotates still verifies, and vice versa", () => {
    try {
      setEnv({ SESSION_COOKIE_SECRET: COOKIE, SOCKET_TICKET_SECRET: TICKET, RATE_LIMIT_SECRET: LIMITS });
      const { ticket } = mintSocketTicket("user-1", "sid-1");
      const cookieBefore = sessionCookieSecrets();
      const limitsBefore = rateLimitSecret();

      setEnv({
        SESSION_COOKIE_SECRET: "rotated-cookie",
        SESSION_COOKIE_SECRET_PREVIOUS: COOKIE,
        SOCKET_TICKET_SECRET: TICKET,
        RATE_LIMIT_SECRET: LIMITS,
      });
      assert.ok(verifySocketTicket(ticket), "cookie rotation must not kill live tickets");
      assert.equal(rateLimitSecret(), limitsBefore, "cookie rotation must not reset limiter counts");
      assert.deepEqual(sessionCookieSecrets(), ["rotated-cookie", COOKIE]);
      assert.notEqual(sessionCookieSecrets()[0], cookieBefore[0], "new cookies sign with the new secret");

      setEnv({
        SESSION_COOKIE_SECRET: "rotated-cookie",
        SOCKET_TICKET_SECRET: "rotated-ticket",
        SOCKET_TICKET_SECRET_PREVIOUS: TICKET,
        RATE_LIMIT_SECRET: LIMITS,
      });
      assert.ok(verifySocketTicket(ticket), "the previous ticket secret verifies during the window");
      const { ticket: fresh } = mintSocketTicket("user-1", "sid-1");

      setEnv({
        SESSION_COOKIE_SECRET: "rotated-cookie",
        SOCKET_TICKET_SECRET: "rotated-ticket",
        RATE_LIMIT_SECRET: LIMITS,
      });
      assert.equal(verifySocketTicket(ticket), null, "once the window closes the old secret is refused");
      assert.ok(verifySocketTicket(fresh), "tickets minted under the new secret verify throughout");
      assert.deepEqual(sessionCookieSecrets(), ["rotated-cookie"], "ticket rotation leaves cookies alone");
    } finally {
      setEnv(saved);
    }
  });
});

test("bootEnv is the only server file naming a secret environment variable", () => {
  const serverDir = path.resolve(import.meta.dirname, "..", "..", "server");
  const files = readdirSync(serverDir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 40, `the walk read only ${files.length} files`);
  const names =
    /\b(SESSION_COOKIE_SECRET|SOCKET_TICKET_SECRET|RATE_LIMIT_SECRET|METRICS_TOKEN)(_PREVIOUS)?\b/;
  const naming = files
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => names.test(readFileSync(path.join(serverDir, f), "utf8")));
  assert.deepEqual(naming, ["http/bootEnv.ts"]);
});
