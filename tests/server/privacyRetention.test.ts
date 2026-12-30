// tests/server/privacyRetention.test.ts — legal/PRIVACY.md states a retention window for
// each thing the service stores, and every one of those windows is also a
// constant. Nothing makes the two agree: changing REPLAY_RETENTION_DAYS leaves
// the document saying 14 days, still green, and now a false statement in a
// policy written to be published. Each case derives its figure from the
// constant and fails if the document has stopped saying it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REPLAY_RETENTION_DAYS } from "../../lib/game/replay.ts";
import { CLIENT_ERROR_RETENTION_DAYS } from "../../server/http/clientErrors.ts";
import { ERROR_GROUP_RETENTION_DAYS } from "../../server/http/serverErrors.ts";
import { USAGE_RETENTION_DAYS } from "../../server/shared/usage.ts";
import { BUG_REPORT_RETENTION_DAYS } from "../../server/http/bugReports.ts";
import { PLAYER_REPORT_RETENTION_DAYS } from "../../server/store/playerReports.ts";
import { ACCOUNT_DELETION_RETENTION_DAYS, STALE_ROOM_MAX_AGE_MS, ABANDONED_GAME_MAX_AGE_MS } from "../../server/game/retention.ts";
import { SESSION_MAX_AGE_MS } from "../../server/http/session.ts";
import { MAX_DEVICES_PER_USER } from "../../server/socket/push.ts";
import { limiterRetentionMs } from "../../server/http/rateLimit.ts";
import { CLUSTER_GAP_SECONDS, streamMaxLen } from "../../server/store/redis.ts";
import "../../server/http/routes/index.ts";

const POLICY = readFileSync("legal/PRIVACY.md", "utf8");

const hours = (ms: number) => ms / 3_600_000;
const days = (ms: number) => ms / 86_400_000;

describe("legal/PRIVACY.md states the retention the code enforces", () => {
  const cases: [string, () => string][] = [
    ["replays", () => `${REPLAY_RETENTION_DAYS} days`],
    ["crash reports", () => `${CLIENT_ERROR_RETENTION_DAYS} days`],
    ["server error records", () => `deleted ${ERROR_GROUP_RETENTION_DAYS} days after the error last happened`],
    ["usage counts", () => `totals are deleted after ${USAGE_RETENTION_DAYS} days`],
    ["bug reports", () => `${BUG_REPORT_RETENTION_DAYS} days`],
    ["player reports", () => `reports are deleted after ${PLAYER_REPORT_RETENTION_DAYS} days`],
    ["deleted accounts' numbers", () => `when it was deleted | ${ACCOUNT_DELETION_RETENTION_DAYS} days`],
    ["stale rooms", () => `${hours(STALE_ROOM_MAX_AGE_MS)} hours`],
    ["abandoned games", () => `${hours(ABANDONED_GAME_MAX_AGE_MS)} hours`],
    ["the session cookie", () => `${days(SESSION_MAX_AGE_MS)} days`],
    ["rate-limit counts shared between servers", () => `in the store our servers share, until its window ends, ${hours(limiterRetentionMs().shared)} hours at most`],
    ["rate-limit counts in a server's memory", () => `in that server's own memory, for up to twice its window, ${hours(limiterRetentionMs().local)} hours at most`],
    ["game messages between servers, by count", () => `about the newest ${streamMaxLen().toLocaleString("en-US")} per server`],
    ["game messages between servers, once their server stops", () => `deleted within ${CLUSTER_GAP_SECONDS / 60} minutes of that server stopping`],
  ];

  for (const [what, figure] of cases) {
    test(`${what}`, () => {
      const stated = figure();
      assert.ok(
        POLICY.includes(stated),
        `legal/PRIVACY.md no longer says "${stated}" for ${what}. The constant moved; the policy did not.`
      );
    });
  }

  test("database backups", () => {
    const source = readFileSync("scripts/database/prune-backups.mjs", "utf8");
    const match = source.match(/BACKUP_RETENTION_DAYS \?\? "(\d+)"/);
    assert.ok(match, "scripts/database/prune-backups.mjs no longer reads BACKUP_RETENTION_DAYS with a literal default");
    assert.ok(ACCOUNT_DELETION_RETENTION_DAYS >= 2 * Number(match[1]), "a backup can outlive the record of a deletion it predates");
    const stated = `${match[1]} days after each is made`;
    assert.ok(
      POLICY.includes(`| Database backups | ${stated}`) && POLICY.includes(`deleted, ${match[1]} days after it was made`),
      `legal/PRIVACY.md no longer says "${stated}" for database backups, in both the table and the deletion paragraph.`
    );
  });

  test("the delete-account pages, for what outlives an account", () => {
    const backups = readFileSync("scripts/database/prune-backups.mjs", "utf8").match(/BACKUP_RETENTION_DAYS \?\? "(\d+)"/)?.[1];
    const counts = hours(limiterRetentionMs().local);
    const stated = {
      en: [`${REPLAY_RETENTION_DAYS} days after the round`, `${PLAYER_REPORT_RETENTION_DAYS} days after the report`, `${backups} days after each was made`, `${ACCOUNT_DELETION_RETENTION_DAYS} days after the deletion`, `${counts} hours at most`],
      it: [`${REPLAY_RETENTION_DAYS} giorni dopo la smazzata`, `${PLAYER_REPORT_RETENTION_DAYS} giorni dopo la segnalazione`, `${backups} giorni dopo che ciascuna`, `${ACCOUNT_DELETION_RETENTION_DAYS} giorni dopo l'eliminazione`, `Al massimo ${counts} ore`],
      sq: [`${REPLAY_RETENTION_DAYS} ditë pas dorës`, `${PLAYER_REPORT_RETENTION_DAYS} ditë pas raportimit`, `${backups} ditë pasi u bë secila`, `${ACCOUNT_DELETION_RETENTION_DAYS} ditë pas fshirjes`, `E shumta ${counts} orë`],
    };
    for (const [lang, figures] of Object.entries(stated)) {
      const page = readFileSync(`website/${lang}/delete-account.md`, "utf8");
      for (const figure of figures) assert.ok(page.includes(`| ${figure}`), `website/${lang}/delete-account.md no longer says "${figure}"`);
    }
  });

  test("the device cap is spelled out", () => {
    const cap = MAX_DEVICES_PER_USER;
    const spelled = ["zero", "one", "two", "three", "four", "five", "six"][cap];
    assert.ok(spelled, `MAX_DEVICES_PER_USER is ${cap}, which this check cannot spell`);
    assert.ok(
      POLICY.includes(`your ${spelled} most recent`),
      `legal/PRIVACY.md no longer says "your ${spelled} most recent" devices (MAX_DEVICES_PER_USER = ${cap}).`
    );
  });
});
