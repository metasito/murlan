// Postgres' advisory lock as `server/game/gameOwnership.ts` reads it, for unit tests with no Postgres.
import type { TestContext } from "node:test";
import { Client } from "pg";

/**
 * Every room's lock is free until the test says otherwise: `elsewhere` and `mine` are the
 * `ownershipKey`s another instance, or this session, already holds. `reads` counts looks at who
 * holds a lock and `asked` attempts to take one; `unlocking` runs before an unlock is answered.
 */
export function scriptLock(t: TestContext, { elsewhere = [] as string[], mine = [] as string[], unreadable = false } = {}) {
  const lock = {
    elsewhere: new Set(elsewhere),
    down: false,
    reads: 0,
    asked: 0,
    unlocked: [] as string[],
    sessions: [] as Client[],
    unlocking: async () => {},
  };
  t.mock.method(Client.prototype, "connect", async function (this: Client) {
    if (lock.down) throw new Error("connect ECONNREFUSED");
    lock.sessions.push(this);
  });
  t.mock.method(Client.prototype, "end", async () => {});
  t.mock.method(Client.prototype, "query", async (sql: string, params?: string[]) => {
    if (/pg_locks/.test(sql)) {
      lock.reads++;
      if (unreadable) throw new Error("Query read timeout");
      const [high, low] = params!.map(BigInt);
      const key = BigInt.asIntN(64, (high! << 32n) | low!).toString();
      const held = lock.elsewhere.has(key) || mine.includes(key);
      return { rows: held ? [{ current: mine.includes(key), pid: 7, started: "1" }] : [] };
    }
    if (/pg_try_advisory_lock/.test(sql)) {
      lock.asked++;
      return { rows: [{ locked: !lock.elsewhere.has(params![0]!) }] };
    }
    if (/pg_advisory_unlock/.test(sql)) {
      lock.unlocked.push(params![0]!);
      await lock.unlocking();
      return { rows: [{ released: true }] };
    }
    return { rows: [] };
  });
  return lock;
}
