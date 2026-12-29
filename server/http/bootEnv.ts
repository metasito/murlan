import { logger } from "../shared/logger.ts";
import { checkArgon2Env } from "./passwordHash.ts";
import { socketCaps } from "../socket/connectionCaps.ts";

/**
 * Every secret the server reads, resolved in one place: one required secret
 * per purpose, so rotating one never invalidates the others.
 *
 * A `<name>_PREVIOUS` secret is accepted for verification only — the first
 * secret signs, the rest verify — so a rotation is: deploy with the new
 * secret as current and the old as previous, wait out the longest credential
 * it signed (30 days for a session cookie, 60 s for a ticket, one scrape
 * interval for metrics), then drop the previous. The rate-limit secret has
 * no previous: its keys are lookups, not verifications, and rotating it
 * resets the counts to a fresh window rather than invalidating anything.
 *
 * In production every named secret that can be set — current, previous and
 * the metrics pair included — must differ from every other purpose's: a
 * previous accepted for one purpose that is another purpose's live secret is
 * a shared secret again, one deploy later. `RATE_LIMIT_SECRET_PREVIOUS` is
 * not among them: setting it is refused outright below, so it never reaches
 * the strength or distinctness checks.
 */
type Env = Record<string, string | undefined>;

const PURPOSES = {
  sessionCookie: "SESSION_COOKIE_SECRET",
  socketTicket: "SOCKET_TICKET_SECRET",
  rateLimit: "RATE_LIMIT_SECRET",
} as const;

type Purpose = keyof typeof PURPOSES;

/** Which purpose each named secret belongs to, for the distinctness check. */
const SECRET_OWNERS: Record<string, string> = {
  SESSION_COOKIE_SECRET: "sessionCookie",
  SESSION_COOKIE_SECRET_PREVIOUS: "sessionCookie",
  SOCKET_TICKET_SECRET: "socketTicket",
  SOCKET_TICKET_SECRET_PREVIOUS: "socketTicket",
  RATE_LIMIT_SECRET: "rateLimit",
  METRICS_TOKEN: "metrics",
  METRICS_TOKEN_PREVIOUS: "metrics",
};

/**
 * A secret set to the empty string is a templating accident, not an unset
 * one, so it refuses wherever it is read.
 */
function present(env: Env, name: string): string | undefined {
  const value = env[name];
  if (value === "") throw new Error(`${name} is set but empty: give it a value or unset it`);
  return value;
}

/** Current first, then the accept-only previous, when one is set and differs. */
function resolve(purpose: Purpose, env: Env): string[] {
  const own = PURPOSES[purpose];
  const current = present(env, own);
  if (!current) throw new Error(`Missing required secret: ${own}`);
  const previous = present(env, `${own}_PREVIOUS`);
  return previous && previous !== current ? [current, previous] : [current];
}

/** For express-session, whose secret array signs with the first and verifies with any. */
export function sessionCookieSecrets(env: Env = process.env): string[] {
  return resolve("sessionCookie", env);
}

export function socketTicketSecrets(env: Env = process.env): string[] {
  return resolve("socketTicket", env);
}

export function rateLimitSecret(env: Env = process.env): string {
  return resolve("rateLimit", env)[0]!;
}

/** Current first, then the accept-only previous; empty while unset, which `/metrics` answers 401. */
export function metricsTokens(env: Env = process.env): string[] {
  const current = present(env, "METRICS_TOKEN");
  if (!current) return [];
  const previous = present(env, "METRICS_TOKEN_PREVIOUS");
  return previous && previous !== current ? [current, previous] : [current];
}

const MIN_SECRET_BYTES = 32;

function requireStrong(name: string, value: string): void {
  if (Buffer.byteLength(value, "utf8") < MIN_SECRET_BYTES) {
    throw new Error(`${name} must be at least ${MIN_SECRET_BYTES} bytes in production`);
  }
}

/** The sslmodes below verify-full a private network may be carrying instead. */
const BELOW_VERIFY_FULL = ["disable", "allow", "prefer", "require", "verify-ca"];

export function checkBootEnv(
  env: Env = process.env,
  warnUrlNamesSessions: () => void = () =>
    logger.warn(
      "The database URL sets application_name, which replaces every pool's murlan-<use> name: " +
        "the connection budget can no longer count instances, and pg_stat_activity names no use"
    ),
  warnPlaintextRedis: () => void = () =>
    logger.warn(
      "REDIS_URL is plaintext redis:// in production under REDIS_ALLOW_PLAINTEXT_PRIVATE_NETWORK: " +
        "only sound while the store is reachable over a private network alone"
    ),
  warnPlaintextDatabase: () => void = () =>
    logger.warn(
      "DATABASE_URL is below sslmode=verify-full in production under " +
        "DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK: only sound while the database is reachable " +
        "over a private network alone"
    )
): void {
  // Every named secret, used or not: an empty one, or a previous nothing
  // reads yet, is still the operator's stated config.
  for (const name of Object.keys(SECRET_OWNERS)) present(env, name);
  // The hashing queue's bound, in every environment: a value that is no
  // bound is a boot failure, not a 500 waiting for the first login.
  checkArgon2Env(env);
  socketCaps(env);
  // Resolved in every environment, so a missing secret fails at boot rather
  // than on the first login, ticket or limited request.
  for (const purpose of Object.keys(PURPOSES) as Purpose[]) resolve(purpose, env);
  for (const key of ["DATABASE_URL", "REDIS_URL"]) {
    if (!env[key]) throw new Error(`Missing required secret: ${key}`);
  }
  if (present(env, "RATE_LIMIT_SECRET_PREVIOUS")) {
    throw new Error(
      "RATE_LIMIT_SECRET_PREVIOUS has no effect: rate-limit keys are lookups, not verifications, " +
        "so rotating RATE_LIMIT_SECRET resets the counts instead of accepting a previous secret"
    );
  }
  if (env.NODE_ENV !== "production") return;

  if (!env.PUBLIC_HOST) throw new Error("Missing required secret: PUBLIC_HOST");
  if (!env.METRICS_TOKEN) throw new Error("Missing required secret: METRICS_TOKEN");

  // Every secret present, used or not: a weak one left in the environment
  // is a rotation away from being the live one.
  for (const name of Object.keys(SECRET_OWNERS)) {
    if (env[name]) requireStrong(name, env[name]);
  }

  // Two purposes on one value defeats the per-purpose split, and a previous
  // on another purpose's value reinstates it. A purpose's own current and
  // previous may match, which is a rotation that has not moved.
  const named = Object.entries(SECRET_OWNERS).flatMap(([name, owner]) =>
    env[name] ? [{ name, owner, value: env[name] }] : []
  );
  for (let i = 0; i < named.length; i++) {
    for (let j = i + 1; j < named.length; j++) {
      const a = named[i]!;
      const b = named[j]!;
      if (a.owner !== b.owner && a.value === b.value) {
        throw new Error(`${a.name} and ${b.name} must be distinct secrets in production`);
      }
    }
  }

  const params = new URL(env.DATABASE_URL!).searchParams;
  // pg takes TLS from the URL alone, and a second sslmode is a coin toss
  // over which one it takes: the URL states its posture exactly once, or
  // this check is reading a different connection than the pool opens.
  const sslmodes = params.getAll("sslmode");
  if (sslmodes.length !== 1) {
    throw new Error("DATABASE_URL must carry exactly one sslmode parameter in production");
  }
  // Below verify-full the connection is encrypted to whoever answers, or
  // not encrypted at all: neither proves it reached the database the
  // credentials belong to. The one exception mirrors the store's: a
  // database reachable over a private network alone, named explicitly and
  // warned at boot, so the host choice is not forced into verify-full.
  if (sslmodes[0] !== "verify-full") {
    if (!BELOW_VERIFY_FULL.includes(sslmodes[0]!) || env.DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK !== "1") {
      throw new Error(
        "DATABASE_URL must carry sslmode=verify-full in production " +
          "(or a lesser sslmode with DATABASE_ALLOW_PLAINTEXT_PRIVATE_NETWORK=1 on a private network)"
      );
    }
    warnPlaintextDatabase();
  }
  if (params.has("application_name")) warnUrlNamesSessions();

  const redisScheme = new URL(env.REDIS_URL!).protocol;
  if (redisScheme === "rediss:") return;
  if (redisScheme === "redis:" && env.REDIS_ALLOW_PLAINTEXT_PRIVATE_NETWORK === "1") {
    warnPlaintextRedis();
    return;
  }
  throw new Error(
    "REDIS_URL must be rediss:// in production " +
      "(or redis:// with REDIS_ALLOW_PLAINTEXT_PRIVATE_NETWORK=1 on a private network)"
  );
}
