// The only module that hashes or checks a password. A stored hash is a PHC string naming its own
// algorithm and cost; anything else is no hash this server wrote and refuses.
//
// Relative and extensioned imports only: scripts/database/reset-password.mjs loads this file under plain node.
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { availableParallelism } from "node:os";

type Cost = { memory: number; passes: number; parallelism: number };

// OWASP's Argon2id minimum (Password Storage Cheat Sheet), memory in KiB.
const COST: Cost = { memory: 19_456, passes: 2, parallelism: 1 };
const SALT_BYTES = 16;
const TAG_BYTES = 32;

/**
 * Argon2 runs on libuv's pool of four threads, which files and DNS share, and holds its memory only
 * while it runs: this many at once bounds both, however many logins are waiting. One where there is
 * one core: a second shares it with the first and the game loop, and finishes no login sooner.
 */
const MAX_RUNNING = Math.min(2, availableParallelism());
let running = 0;
const waiting: (() => void)[] = [];
let shed = 0;

/**
 * How many derivations may wait for a thread. The queue was unbounded: every
 * waiting login held its password and its request open for as long as a flood
 * lasted, so the bound is what turns overload into a fast refusal. At two
 * derivations of ~0.1 s, the default queue drains in under a second; a caller
 * past it is told to retry instead of waiting behind a flood. Production
 * tuning, like `MURLAN_PG_POOL_MAX`, so it is read directly rather than
 * through `testOnlyEnv` — raising it is the rollback if it sheds real logins.
 */
const DEFAULT_MAX_WAITING = 16;
const MAX_MAX_WAITING = 1024;

export function argon2MaxWaiting(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_MAX_WAITING;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_MAX_WAITING) {
    throw new Error(
      `MURLAN_ARGON2_MAX_WAITING must be an integer from 0 to ${MAX_MAX_WAITING}, got ${JSON.stringify(raw)}`
    );
  }
  return parsed;
}

const maxWaiting = () => argon2MaxWaiting(process.env.MURLAN_ARGON2_MAX_WAITING);

/**
 * Boot's check of the knob, called from `checkBootEnv`: an invalid value
 * stops the server at boot instead of surfacing as a 500 on the first
 * login that asks the queue how deep it may go.
 */
export function checkArgon2Env(env: Record<string, string | undefined> = process.env): number {
  return argon2MaxWaiting(env.MURLAN_ARGON2_MAX_WAITING);
}

/** Derivations waiting for a thread, for the queue-depth gauge. */
export function argon2QueueDepth(): number {
  return waiting.length;
}

/** Derivations refused at the bound since boot, for the shed counter. */
export function argon2ShedTotal(): number {
  return shed;
}

/** Whether the next derivation would be shed: the route gate asks before any account lookup. */
export function argon2QueueFull(): boolean {
  return running >= MAX_RUNNING && waiting.length >= maxWaiting();
}

/** A derivation refused at the queue bound. It derived nothing; retry after the queue drains. */
export class PasswordHashQueueFullError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super("password hashing queue is full");
    this.name = "PasswordHashQueueFullError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Marks a response as shed at this queue, in `res.locals`. The rate
 * limiters read the mark when the response finishes and refund their
 * count: a shed request derived nothing and guessed nothing, so it must
 * not spend a lockout or mail budget — the 429 counts as successful for
 * that accounting, and only a shed 429 does, never a limiter's own.
 */
const SHED_LOCAL = "passwordHashShed";

export function markPasswordHashShed(res: { locals?: Record<string, unknown> }): void {
  (res.locals ??= {})[SHED_LOCAL] = true;
}

export function passwordHashShed(res: { locals?: Record<string, unknown> }): boolean {
  return res.locals?.[SHED_LOCAL] === true;
}

/** Counts one shed derivation and says when to retry: the route gate sheds through here too. */
export function shedPasswordHash(): PasswordHashQueueFullError {
  shed += 1;
  const drainSeconds = Math.ceil(((running + waiting.length) / MAX_RUNNING) * 0.1);
  return new PasswordHashQueueFullError(Math.max(1, drainSeconds));
}

async function derive(plain: string, nonce: Buffer, cost: Cost, tagLength: number): Promise<Buffer> {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= maxWaiting()) throw shedPasswordHash();
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else running += 1;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      argon2("argon2id", { message: plain, nonce, ...cost, tagLength }, (err, tag) => (err ? reject(err) : resolve(tag)));
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

const unpadded = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");
const header = ({ memory, passes, parallelism }: Cost) => `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$`;

// Salt, tag and cost-digit lengths are capped in the pattern itself, so a
// stored value cannot make the decoder allocate, or the cost parse read an
// unbounded digit string, before the cost bounds below are checked. The caps
// sit above the envelope below, so an in-envelope hash still matches.
const ARGON2ID = /^\$argon2id\$v=19\$m=(\d{1,6}),t=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/]{11,43})\$([A-Za-z0-9+/]{22,86})$/;

/**
 * The envelope a stored hash may name and still be derived: generous room
 * round the writer's cost for a future bump, refused past it. A stored row
 * is not trusted input — a tampered or corrupted `m=` must not turn one
 * login attempt into an unbounded memory/CPU derivation.
 */
const MAX_STORED_COST = { memory: 65_536, passes: 5, parallelism: 4, memoryPasses: 262_144 };
const MIN_STORED_MEMORY = 256;

function storedCostInBounds(cost: Cost): boolean {
  return (
    cost.memory >= MIN_STORED_MEMORY &&
    cost.memory <= MAX_STORED_COST.memory &&
    cost.passes >= 1 &&
    cost.passes <= MAX_STORED_COST.passes &&
    cost.parallelism >= 1 &&
    cost.parallelism <= MAX_STORED_COST.parallelism &&
    cost.memory * cost.passes <= MAX_STORED_COST.memoryPasses
  );
}

export async function hashPassword(plain: string): Promise<string> {
  const nonce = randomBytes(SALT_BYTES);
  const tag = await derive(plain, nonce, COST, TAG_BYTES);
  return `${header(COST)}${unpadded(nonce)}$${unpadded(tag)}`;
}

/**
 * `outdated` asks a caller that has the right password in hand to store `hashPassword` of it.
 * An account with no password (`null`) fails in the time a wrong one takes.
 */
export async function verifyPassword(plain: string, stored: string | null): Promise<{ ok: boolean; outdated: boolean }> {
  if (stored === null) {
    await spendVerifyCost();
    return { ok: false, outdated: false };
  }
  const [, memory, passes, parallelism, nonce, tag] = ARGON2ID.exec(stored) ?? [];
  if (!nonce || !tag) return { ok: false, outdated: true };
  const salt = Buffer.from(nonce, "base64");
  const expected = Buffer.from(tag, "base64");
  const cost = { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) };
  const outdated =
    cost.memory !== COST.memory ||
    cost.passes !== COST.passes ||
    cost.parallelism !== COST.parallelism ||
    salt.length !== SALT_BYTES ||
    expected.length !== TAG_BYTES;
  if (!storedCostInBounds(cost) || salt.length < 8 || expected.length < 16) {
    return { ok: false, outdated: true };
  }
  const actual = await derive(plain, salt, cost, expected.length);
  return { ok: timingSafeEqual(actual, expected), outdated };
}

/** Takes as long as checking a password, for a refusal that must not be told apart by its timing. */
export async function spendVerifyCost(): Promise<void> {
  await derive("", randomBytes(SALT_BYTES), COST, TAG_BYTES);
}
