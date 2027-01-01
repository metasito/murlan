// The email that tells the administrators something new is failing: what sets it off, what it says,
// and that a flood of failures is still one email an hour.
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { mailProblems } from "../../server/http/problemMail.ts";
import { installClock, realClock } from "../../server/http/clock.ts";

const mailSink = path.join(mkdtempSync(path.join(tmpdir(), "murlan-mail-")), "sink.jsonl");

describe("the email about what is failing", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let owner: Awaited<ReturnType<typeof register>>;
  let restoreClock: () => void;
  // Noon, so that no window here crosses a UTC day.
  const noon = Date.UTC(2031, 4, 20, 12);
  let time = noon;

  before(async () => {
    server = await startTestServer();
    owner = await register(server, "problem_owner");
    await server.query("UPDATE users SET is_admin = true, email_verified_at = now() WHERE id = $1", [owner.user.id]);
    process.env.MURLAN_MAIL_SINK = mailSink;
    restoreClock = installClock({ ...realClock, now: () => time });
  });
  after(async () => {
    restoreClock?.();
    delete process.env.MURLAN_MAIL_SINK;
    if (server) await server.stop();
  });
  beforeEach(async () => {
    time = noon;
    await server.query("DELETE FROM problem_mail");
    await server.query("DELETE FROM error_groups");
    await server.query("DELETE FROM client_errors");
    await server.query("DELETE FROM bug_reports");
  });

  const ago = (minutes: number) => new Date(time - minutes * 60_000).toISOString();
  const error = (name: string, { first, last = first, count = 1, today = count }: { first: number; last?: number; count?: number; today?: number }) =>
    server.query(
      `INSERT INTO error_groups VALUES ($1, 'secret message', 'c', 'l', $2, $3, $4, $5, 's')
       ON CONFLICT (fingerprint) DO UPDATE SET count = $2, day_count = $3, last_seen = $5`,
      [name, count, today, ago(first), ago(last)]
    );
  const crashes = (count: number, minutes: number) =>
    server.query(
      `INSERT INTO client_errors (user_id, occurred_at, message, fingerprint)
       SELECT $1, $2, 'secret crash', 'f' FROM generate_series(1, $3::int)`,
      [owner.user.id, ago(minutes), count]
    );
  const bug = (minutes: number) =>
    server.query("INSERT INTO bug_reports (user_id, created_at, description) VALUES ($1, $2, 'secret words')", [owner.user.id, ago(minutes)]);

  /** The emails sent by `checks` instances checking at once. */
  const check = async (checks = 1) => {
    rmSync(mailSink, { force: true });
    await Promise.all(Array.from({ length: checks }, () => mailProblems()));
    const lines = existsSync(mailSink) ? readFileSync(mailSink, "utf8").split("\n").filter(Boolean) : [];
    return lines.map((line) => JSON.parse(line) as { to: string; text: string });
  };
  const DAY = 24 * 60;

  test("nothing new sends nothing, however much is old", async () => {
    await error("steady", { first: 10 * DAY, last: 5, count: 220, today: 20 });
    await bug(2 * DAY);
    await crashes(9, 5);
    assert.deepEqual(await check(), []);
  });

  test("a new error, a rising one, a crash spike and a bug report make one email of counts alone", async () => {
    await error("new", { first: 5 });
    await error("rising", { first: 10 * DAY, last: 5, count: 130, today: 30 });
    await crashes(10, 5);
    await bug(5);
    const [mail, ...more] = await check();
    assert.deepEqual(more, []);
    assert.equal(mail?.to, owner.user.email);
    for (const said of [/New server errors: 1\n/, /more than usual: 1\n/, /up: 10 in an hour, from 1 player/, /New bug reports: 1\n/, /\/admin/])
      assert.match(mail!.text, said);
    assert.doesNotMatch(mail!.text, /secret|problem_owner/);
  });

  test("a flood is one email an hour, and the next one holds only what came since", async () => {
    await error("first", { first: 5 });
    await crashes(50, 5);
    assert.equal((await check(3)).length, 1, "instances checking at once each mailed");

    time += 30 * 60_000;
    for (let i = 0; i < 20; i++) await error(`more${i}`, { first: 2 });
    assert.deepEqual(await check(), [], "a second email went out within the hour");

    time += 31 * 60_000;
    await crashes(500, 5);
    const [mail] = await check();
    assert.match(mail!.text, /New server errors: 20\n/);
    assert.doesNotMatch(mail!.text, /crash/i, "the same day's crash rise was mailed twice");

    time += 61 * 60_000;
    await error("first", { first: 5, last: 5, count: 40 });
    assert.match((await check())[0]!.text, /more than usual: 1\n/);
    time += 61 * 60_000;
    await error("first", { first: 5, last: 5, count: 90 });
    assert.deepEqual(await check(), [], "the same day's rise was mailed twice");
  });

  test("an error still being written down when an email goes out is in the next one, once", async () => {
    await bug(5);
    await error("just now", { first: 0.5 });
    assert.doesNotMatch((await check())[0]!.text, /error/);
    time += 61 * 60_000;
    assert.match((await check())[0]!.text, /New server errors: 1\n/);
    time += 61 * 60_000;
    assert.deepEqual(await check(), []);
  });

  test("an hour as busy as the week before it is no spike", async () => {
    await crashes(20 * 24 * 7, 3 * DAY);
    await crashes(40, 5);
    assert.deepEqual(await check(), []);
    await crashes(20, 5);
    assert.match((await check())[0]!.text, /up: 60 in an hour/);
  });

  test("an email that failed is tried again an hour later with what it held", async () => {
    await error("unsent", { first: 5 });
    delete process.env.MURLAN_MAIL_SINK;
    try {
      assert.deepEqual(await check(), []);
    } finally {
      process.env.MURLAN_MAIL_SINK = mailSink;
    }
    time += 5 * 60_000;
    assert.deepEqual(await check(), [], "a failing provider was asked again at the next check");
    time += 56 * 60_000;
    assert.match((await check())[0]!.text, /New server errors: 1\n/);
  });
});
