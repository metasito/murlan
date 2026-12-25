// An auth token's expiry is written on the server clock (server/http/clock.ts), so
// every query that judges it compares against that clock too, never against
// Postgres' own now(): under an installed clock the two disagree, and a token
// would be born expired or never expire.
import { test, describe, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { getTableName } from "drizzle-orm";
import { openDatabase } from "../../server/store/db.ts";
import { installClock } from "../../server/http/clock.ts";
import { redeemAuthCode, redeemAuthToken } from "../../server/http/authTokens.ts";
import { sweepRetention } from "../../server/game/retention.ts";
import { authTokens } from "../../shared/schema.ts";
import { emptyDatabase, near } from "../helpers/emptyDatabase.ts";
import { skewedClock } from "../helpers/fakeClock.ts";

openDatabase();

const AHEAD_MS = 10 * 60 * 60_000;

/** The statements `run` sends under a clock hours ahead of Postgres', and a check that one judges expiry on it. */
async function underSkewedClock(t: TestContext, run: () => Promise<unknown>) {
  const clock = skewedClock();
  clock.skip(AHEAD_MS);
  t.after(installClock(clock));
  const statements = emptyDatabase(t);
  await run();
  const judgesOnTheClock = ({ sql, params }: (typeof statements)[number]) => {
    assert.doesNotMatch(sql, /expires_at"?\s*[<>]=?\s*now\(\)/i, "expiry is judged on Postgres' clock");
    assert.ok(params.some((p) => near(p, clock.now())), `the server clock's time is not passed:\n${sql}`);
  };
  return { statements, judgesOnTheClock };
}

describe("auth token expiry is judged on the server clock", () => {
  test("a redeem compares expires_at with the installed clock's now", async (t) => {
    const { statements, judgesOnTheClock } = await underSkewedClock(t, () => redeemAuthToken("raw", "password_reset"));
    assert.equal(statements.length, 1);
    judgesOnTheClock(statements[0]);
  });

  test("a wrong code's attempt charge only counts codes live on the installed clock", async (t) => {
    const code = { email: "a@b.c", purpose: "email_verify", code: "123456", holderId: "u1" } as const;
    const { statements, judgesOnTheClock } = await underSkewedClock(t, () => redeemAuthCode(code));
    assert.equal(statements.length, 2);
    statements.forEach(judgesOnTheClock);
  });

  test("the retention sweep drops tokens expired on the installed clock", async (t) => {
    const { statements, judgesOnTheClock } = await underSkewedClock(t, sweepRetention);
    const prune = statements.find((q) => q.sql.startsWith(`DELETE FROM "${getTableName(authTokens)}"`));
    assert.ok(prune, "the sweep no longer prunes auth_tokens");
    judgesOnTheClock(prune);
  });
});
