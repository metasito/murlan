import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { checkBootEnv } from "../../server/http/bootEnv.ts";
import { DEADLINE_SCALE } from "../helpers/client.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

describe("checkBootEnv", () => {
  const base = {
    SESSION_COOKIE_SECRET: "c",
    SOCKET_TICKET_SECRET: "t",
    RATE_LIMIT_SECRET: "l",
    DATABASE_URL: "postgres://u:p@db/x?sslmode=require",
    REDIS_URL: "redis://r:6379/0",
  };
  const strong = (label: string) => `${label}-${"x".repeat(32)}`;
  const production = {
    ...base,
    NODE_ENV: "production",
    PUBLIC_HOST: "murlan.example.app",
    SESSION_COOKIE_SECRET: strong("cookie"),
    SOCKET_TICKET_SECRET: strong("ticket"),
    RATE_LIMIT_SECRET: strong("limits"),
    METRICS_TOKEN: strong("metrics"),
    DATABASE_URL: "postgres://u:p@db/x?sslmode=verify-full",
    REDIS_URL: "rediss://r:6379/0",
  };

  test("a complete production environment boots", () => {
    assert.doesNotThrow(() => checkBootEnv(production));
  });

  test("production refuses a DATABASE_URL with no sslmode", () => {
    assert.throws(
      () => checkBootEnv({ ...production, DATABASE_URL: "postgres://u:p@db/x" }),
      /sslmode/
    );
  });

  test("production refuses every sslmode below verify-full", () => {
    for (const mode of ["disable", "allow", "prefer", "require", "verify-ca"]) {
      assert.throws(
        () => checkBootEnv({ ...production, DATABASE_URL: `postgres://u:p@db/x?sslmode=${mode}` }),
        /verify-full/,
        mode
      );
    }
  });

  test("production refuses plaintext redis:// and accepts rediss://", () => {
    assert.doesNotThrow(() => checkBootEnv(production));
    assert.throws(() => checkBootEnv({ ...production, REDIS_URL: "redis://r:6379/0" }), /rediss/);
    assert.throws(() => checkBootEnv({ ...production, REDIS_URL: "http://r:6379/0" }), /REDIS_URL/);
  });

  test("plaintext redis:// boots in production only under the explicit private-network flag, warned", () => {
    let warned = 0;
    const warnPlaintext = () => void warned++;
    const flagged = { ...production, REDIS_URL: "redis://r:6379/0", REDIS_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "1" };
    assert.doesNotThrow(() => checkBootEnv(flagged, undefined, warnPlaintext));
    assert.equal(warned, 1);
    assert.throws(
      () => checkBootEnv({ ...flagged, REDIS_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "yes" }, undefined, warnPlaintext),
      /rediss/
    );
    assert.equal(warned, 1, "a refused boot warns about nothing");
  });

  test("a DATABASE_URL below verify-full boots in production only under the explicit private-network flag, warned", () => {
    let warned = 0;
    const warnPlaintext = () => void warned++;
    for (const mode of ["disable", "allow", "prefer", "require", "verify-ca"]) {
      const flagged = {
        ...production,
        DATABASE_URL: `postgres://u:p@db/x?sslmode=${mode}`,
        DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "1",
      };
      assert.doesNotThrow(() => checkBootEnv(flagged, undefined, undefined, warnPlaintext), mode);
    }
    assert.equal(warned, 5, "every lesser sslmode under the flag is warned about");
    // The flag is exactly "1", mirroring the store's: a truthy spelling is a refused boot.
    assert.throws(
      () =>
        checkBootEnv(
          { ...production, DATABASE_URL: "postgres://u:p@db/x?sslmode=disable", DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "yes" },
          undefined,
          undefined,
          warnPlaintext
        ),
      /verify-full/
    );
    // An sslmode nobody vetted is not waved through by the flag, and neither is silence:
    // the URL states its posture explicitly, plaintext included.
    assert.throws(
      () =>
        checkBootEnv(
          { ...production, DATABASE_URL: "postgres://u:p@db/x?sslmode=bogus", DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "1" },
          undefined,
          undefined,
          warnPlaintext
        ),
      /sslmode/
    );
    assert.throws(
      () => checkBootEnv({ ...production, DATABASE_URL: "postgres://u:p@db/x", DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "1" }, undefined, undefined, warnPlaintext),
      /exactly one sslmode/
    );
    assert.equal(warned, 5, "a refused boot warns about nothing");
    // verify-full needs no flag and earns no warning for carrying one.
    assert.doesNotThrow(() =>
      checkBootEnv({ ...production, DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "1" }, undefined, undefined, warnPlaintext)
    );
    assert.equal(warned, 5);
  });

  test("production refuses a DATABASE_URL naming sslmode twice, whichever value pg would take", () => {
    for (const query of ["sslmode=verify-full&sslmode=disable", "sslmode=disable&sslmode=verify-full", "sslmode=verify-full&sslmode=verify-full"]) {
      assert.throws(() => checkBootEnv({ ...production, DATABASE_URL: `postgres://u:p@db/x?${query}` }), /exactly one sslmode/, query);
      assert.throws(
        () =>
          checkBootEnv({
            ...production,
            DATABASE_URL: `postgres://u:p@db/x?${query}`,
            DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK: "1",
          }),
        /exactly one sslmode/,
        `${query} under the flag`
      );
    }
  });

  test("production refuses a secret under 32 bytes, whichever purpose it serves", () => {
    assert.throws(() => checkBootEnv({ ...production, SESSION_COOKIE_SECRET: "x".repeat(31) }), /SESSION_COOKIE_SECRET.*32 bytes/);
    assert.throws(() => checkBootEnv({ ...production, METRICS_TOKEN: "x".repeat(31) }), /METRICS_TOKEN.*32 bytes/);
    assert.throws(
      () => checkBootEnv({ ...production, SOCKET_TICKET_SECRET: "x".repeat(31) }),
      /SOCKET_TICKET_SECRET.*32 bytes/
    );
    assert.throws(
      () => checkBootEnv({ ...production, SOCKET_TICKET_SECRET_PREVIOUS: "short" }),
      /SOCKET_TICKET_SECRET_PREVIOUS.*32 bytes/
    );
    assert.doesNotThrow(() => checkBootEnv({ ...production, SESSION_COOKIE_SECRET: "x".repeat(32) }));
    // Bytes, not characters: 16 two-byte characters are 32 bytes.
    assert.doesNotThrow(() => checkBootEnv({ ...production, SESSION_COOKIE_SECRET: "é".repeat(16) }));
  });

  test("every per-purpose secret is required in production", () => {
    for (const name of ["SESSION_COOKIE_SECRET", "SOCKET_TICKET_SECRET", "RATE_LIMIT_SECRET"]) {
      assert.throws(() => checkBootEnv({ ...production, [name]: undefined }), new RegExp(name), name);
    }
  });

  test("production refuses two purposes sharing one secret", () => {
    const shared = strong("shared");
    assert.throws(
      () => checkBootEnv({ ...production, SESSION_COOKIE_SECRET: shared, SOCKET_TICKET_SECRET: shared }),
      /distinct/
    );
    assert.throws(() => checkBootEnv({ ...production, METRICS_TOKEN: production.SESSION_COOKIE_SECRET }), /distinct/);
    assert.throws(() => checkBootEnv({ ...production, RATE_LIMIT_SECRET: production.SOCKET_TICKET_SECRET }), /distinct/);
  });

  test("production refuses a previous secret on another purpose's value", () => {
    const cookie = strong("cookie");
    const ticket = strong("ticket");
    // A previous accepted for one purpose that is another's live secret.
    assert.throws(
      () => checkBootEnv({ ...production, SESSION_COOKIE_SECRET: cookie, SESSION_COOKIE_SECRET_PREVIOUS: ticket, SOCKET_TICKET_SECRET: ticket }),
      /SESSION_COOKIE_SECRET_PREVIOUS and SOCKET_TICKET_SECRET must be distinct/
    );
    // Two previous secrets on one value, and a metrics previous on a purpose's value.
    assert.throws(
      () =>
        checkBootEnv({
          ...production,
          SESSION_COOKIE_SECRET_PREVIOUS: strong("old"),
          SOCKET_TICKET_SECRET_PREVIOUS: strong("old"),
        }),
      /distinct/
    );
    assert.throws(
      () => checkBootEnv({ ...production, METRICS_TOKEN_PREVIOUS: ticket }),
      /distinct/
    );
    // A purpose's own previous matching its current is a rotation that has not moved, not sharing.
    assert.doesNotThrow(() => checkBootEnv({ ...production, SESSION_COOKIE_SECRET_PREVIOUS: cookie }));
  });

  test("a secret set but empty refuses to boot instead of being read as unset", () => {
    for (const name of [
      "SESSION_COOKIE_SECRET",
      "SESSION_COOKIE_SECRET_PREVIOUS",
      "SOCKET_TICKET_SECRET",
      "SOCKET_TICKET_SECRET_PREVIOUS",
      "RATE_LIMIT_SECRET",
      "METRICS_TOKEN",
      "METRICS_TOKEN_PREVIOUS",
    ]) {
      assert.throws(() => checkBootEnv({ ...production, [name]: "" }), new RegExp(`${name} is set but empty`), name);
      assert.throws(() => checkBootEnv({ ...base, [name]: "" }), new RegExp(`${name} is set but empty`), `${name} outside production`);
    }
  });

  test("RATE_LIMIT_SECRET_PREVIOUS refuses set, empty or not, in every environment", () => {
    // Rate-limit keys are lookups, not verifications: a previous secret
    // would silently do nothing, so setting one is refused rather than
    // ignored — empty as a templating accident, non-empty as no-effect.
    for (const env of [production, base]) {
      assert.throws(
        () => checkBootEnv({ ...env, RATE_LIMIT_SECRET_PREVIOUS: strong("rate-limit-previous") }),
        /RATE_LIMIT_SECRET_PREVIOUS has no effect/
      );
      assert.throws(
        () => checkBootEnv({ ...env, RATE_LIMIT_SECRET_PREVIOUS: "" }),
        /RATE_LIMIT_SECRET_PREVIOUS is set but empty/
      );
    }
  });

  test("an application_name in the URL is warned about, since it replaces every pool's own name", () => {
    let warned = 0;
    const warn = () => void warned++;
    const named = "postgres://u:p@db/x?sslmode=verify-full&application_name=murlan";
    checkBootEnv({ ...production, DATABASE_URL: named }, warn);
    assert.equal(warned, 1);
    checkBootEnv(production, warn);
    checkBootEnv({ ...base, NODE_ENV: "development", DATABASE_URL: named }, warn);
    assert.equal(warned, 1, "only production's own URL is warned about");
  });

  test("production refuses a missing PUBLIC_HOST", () => {
    assert.throws(() => checkBootEnv({ ...production, PUBLIC_HOST: undefined }), /PUBLIC_HOST/);
  });

  test("production refuses a missing METRICS_TOKEN", () => {
    assert.throws(() => checkBootEnv({ ...production, METRICS_TOKEN: undefined }), /METRICS_TOKEN/);
    assert.throws(() => checkBootEnv({ ...production, METRICS_TOKEN: "" }), /METRICS_TOKEN/);
  });

  test("development needs neither sslmode, PUBLIC_HOST nor METRICS_TOKEN", () => {
    assert.doesNotThrow(() =>
      checkBootEnv({ ...base, NODE_ENV: "development", DATABASE_URL: "postgres://u:p@db/x" })
    );
  });

  test("the secrets are required everywhere, PORT nowhere", () => {
    assert.throws(() => checkBootEnv({ ...base, SESSION_COOKIE_SECRET: undefined }), /SESSION_COOKIE_SECRET/);
    assert.throws(() => checkBootEnv({ ...base, DATABASE_URL: undefined }), /DATABASE_URL/);
    assert.throws(() => checkBootEnv({ ...base, REDIS_URL: undefined }), /REDIS_URL/);
    assert.doesNotThrow(() => checkBootEnv({ ...base, PORT: undefined }));
  });

  test("a socket cap that is no cap refuses to boot", () => {
    for (const name of ["MURLAN_MAX_SOCKETS", "MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP"]) {
      for (const raw of ["0", "many"]) assert.throws(() => checkBootEnv({ ...production, [name]: raw }), new RegExp(name), raw);
      assert.doesNotThrow(() => checkBootEnv({ ...production, [name]: "1000" }));
    }
  });

  test("an invalid MURLAN_ARGON2_MAX_WAITING refuses to boot, in every environment", () => {
    for (const raw of ["-1", "1.5", "many", "1025"]) {
      assert.throws(() => checkBootEnv({ ...production, MURLAN_ARGON2_MAX_WAITING: raw }), /MURLAN_ARGON2_MAX_WAITING/, raw);
      assert.throws(() => checkBootEnv({ ...base, MURLAN_ARGON2_MAX_WAITING: raw }), /MURLAN_ARGON2_MAX_WAITING/, `${raw} outside production`);
    }
    assert.doesNotThrow(() => checkBootEnv({ ...production, MURLAN_ARGON2_MAX_WAITING: "0" }));
    assert.doesNotThrow(() => checkBootEnv({ ...production, MURLAN_ARGON2_MAX_WAITING: "64" }));
  });

  test("the real entry exits non-zero without the per-purpose secrets, before serving", () => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "development",
      DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:1/unreachable",
      PORT: "0",
    };
    delete env.SESSION_COOKIE_SECRET;
    delete env.SOCKET_TICKET_SECRET;
    delete env.RATE_LIMIT_SECRET;
    const run = spawnSync(process.execPath, [path.join(repoRoot, "server", "index.ts")], {
      env,
      encoding: "utf8",
      timeout: 20_000 * DEADLINE_SCALE,
    });
    assert.equal(run.signal, null, `server/index.ts was still running at the deadline:\n${run.stderr}`);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Missing required secret: SESSION_COOKIE_SECRET/);
  });
});
