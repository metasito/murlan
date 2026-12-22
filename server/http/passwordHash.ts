// The only module that hashes or checks a password. A stored hash is a PHC string naming its own
// algorithm and cost; a bcrypt one ($2…) still verifies, and reads as outdated.
//
// Relative and extensioned imports only: scripts/reset-password.mjs loads this file under plain node.
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

type Cost = { memory: number; passes: number; parallelism: number };

// OWASP's Argon2id minimum (Password Storage Cheat Sheet), memory in KiB.
const COST: Cost = { memory: 19_456, passes: 2, parallelism: 1 };
const SALT_BYTES = 16;
const TAG_BYTES = 32;

/**
 * Argon2 runs on libuv's pool of four threads, which files and DNS share, and holds its memory only
 * while it runs: this many at once bounds both, however many logins are waiting.
 */
const MAX_RUNNING = 2;
let running = 0;
const waiting: (() => void)[] = [];

async function derive(plain: string, nonce: Buffer, cost: Cost, tagLength: number): Promise<Buffer> {
  if (running >= MAX_RUNNING) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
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

const ARGON2ID = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]{11,})\$([A-Za-z0-9+/]{16,})$/;

export async function hashPassword(plain: string): Promise<string> {
  const nonce = randomBytes(SALT_BYTES);
  const tag = await derive(plain, nonce, COST, TAG_BYTES);
  return `${header(COST)}${unpadded(nonce)}$${unpadded(tag)}`;
}

/** `outdated` asks a caller that has the right password in hand to store `hashPassword` of it. */
export async function verifyPassword(plain: string, stored: string): Promise<{ ok: boolean; outdated: boolean }> {
  const outdated = !stored.startsWith(header(COST));
  const [, memory, passes, parallelism, nonce, tag] = ARGON2ID.exec(stored) ?? [];
  if (!nonce || !tag) return { ok: await bcrypt.compare(plain, stored), outdated };
  const expected = Buffer.from(tag, "base64");
  const cost = { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) };
  const actual = await derive(plain, Buffer.from(nonce, "base64"), cost, expected.length);
  return { ok: timingSafeEqual(actual, expected), outdated };
}

/** Takes as long as checking a password, for a refusal that must not be told apart by its timing. */
export async function spendVerifyCost(): Promise<void> {
  await derive("", randomBytes(SALT_BYTES), COST, TAG_BYTES);
}
