// Blocking and reporting a player end to end, and the password rule that needs the account's own
// name: what each route answers, and what the database holds after it.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { and, eq, inArray, sql } from "drizzle-orm";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { connectAs, leaveRooms, register, waitFor } from "../helpers/client.ts";
import { db } from "../../server/store/db.ts";
import { playerReports, userBlocks, users } from "../../shared/schema.ts";
import { userStore } from "../../server/store/userStore.ts";
import { replaceAuthCode } from "../../server/http/authTokens.ts";
import { sweepRetention } from "../../server/game/retention.ts";
import { PLAYER_REPORT_RETENTION_DAYS } from "../../server/store/playerReports.ts";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { settleInFlight } from "../../server/shared/inFlight.ts";

const mailSink = path.join(mkdtempSync(path.join(tmpdir(), "murlan-mail-")), "sink.jsonl");
process.env.MURLAN_MAIL_SINK = mailSink;

type Account = Awaited<ReturnType<typeof register>>;

describe("blocking and reporting a player", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  const call = (who: Account | null, method: string, path: string, body?: unknown) =>
    fetch(`${server.url}${path}`, {
      method,
      headers: { ...(who ? { cookie: who.cookie } : {}), "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  async function befriend(a: Account, b: Account) {
    assert.equal((await call(a, "POST", "/api/friends/add", { username: b.user.username })).status, 200);
    const [row] = (await (await call(b, "GET", "/api/friends/requests")).json()) as { id: string; userId: string }[];
    assert.equal(row?.userId, a.user.id, "a request row names the account it came from");
    assert.equal((await call(b, "POST", `/api/friends/accept/${row!.id}`)).status, 200);
  }

  const search = async (who: Account, name: string) =>
    (await call(who, "GET", `/api/users/search?username=${encodeURIComponent(name)}`)).status;

  test("a block ends the friendship and hides the pair from each other, either way, until it is lifted", async () => {
    const ana = await register(server, "block_ana");
    const besi = await register(server, "block_besi");
    await befriend(ana, besi);
    assert.equal(await search(besi, "block_ana"), 200);

    const blocked = await call(ana, "POST", `/api/blocks/${besi.user.id}`);
    assert.equal(blocked.status, 200, await blocked.text());

    for (const who of [ana, besi]) {
      assert.deepEqual(await (await call(who, "GET", "/api/friends")).json(), [], "the friendship is gone for both");
    }
    assert.equal(await search(ana, "block_besi"), 404, "the blocker does not find the blocked");
    assert.equal(await search(besi, "block_ana"), 404, "the blocked does not find the blocker");
    const asked = await call(besi, "POST", "/api/friends/add", { username: "block_ana" });
    assert.equal(asked.status, 404);
    assert.equal(((await asked.json()) as { code: string }).code, "USER_NOT_FOUND");
    assert.deepEqual(await (await call(ana, "GET", "/api/friends/requests")).json(), [], "no request reached the blocker");
    assert.deepEqual(await (await call(ana, "GET", "/api/blocks")).json(), [{ id: besi.user.id, username: "block_besi", figure: null }]);
    assert.deepEqual(await (await call(besi, "GET", "/api/blocks")).json(), [], "the list is the blocker's alone");

    assert.equal((await call(ana, "DELETE", `/api/blocks/${besi.user.id}`)).status, 200);
    assert.deepEqual(await (await call(ana, "GET", "/api/blocks")).json(), []);
    assert.equal(await search(besi, "block_ana"), 200, "unblocking lifts it");
  });

  test("quick match never seats a player with someone they blocked or who blocked them", async () => {
    const [ana, besi, cara, dora] = await Promise.all(
      ["qm_ana", "qm_besi", "qm_cara", "qm_dora"].map((name) => connectAs(server, name))
    );
    const sockets = [ana, besi, cara, dora].map((p) => p!.socket);
    try {
      assert.equal((await call(ana!, "POST", `/api/blocks/${besi!.user.id}`)).status, 200);
      assert.equal((await call(dora!, "POST", `/api/blocks/${cara!.user.id}`)).status, 200);
      const quick = (who: (typeof sockets)[number]) => {
        const seated = waitFor(who, "room:state");
        who.emit("room:quickmatch", { maxPlayers: 4, gameMode: "free_for_all" });
        return seated;
      };
      const names = (state: Awaited<ReturnType<typeof quick>>) => state.players.map((p) => p.username).sort();

      const first = await quick(ana!.socket);
      const second = await quick(besi!.socket);
      assert.notEqual(second.roomId, first.roomId, "the blocked player was seated at the blocker's table");
      assert.deepEqual(names(second), ["qm_besi"], "the blocked player did not get a table of their own");

      const third = await quick(cara!.socket);
      assert.equal(third.roomId, first.roomId, "a player with no block was not seated at the oldest table");
      assert.deepEqual(names(third), ["qm_ana", "qm_cara"]);

      const fourth = await quick(dora!.socket);
      assert.equal(fourth.roomId, second.roomId, "the blocker was seated at the table of the player they blocked");
      assert.deepEqual(names(fourth), ["qm_besi", "qm_dora"]);
    } finally {
      await leaveRooms(sockets);
      for (const socket of sockets) socket.close();
    }
  });

  test("a block refuses oneself and a player who does not exist", async () => {
    const dora = await register(server, "block_dora");
    const self = await call(dora, "POST", `/api/blocks/${dora.user.id}`);
    assert.equal(self.status, 400);
    assert.equal(((await self.json()) as { code: string }).code, "CANNOT_BLOCK_SELF");
    const ghost = await call(dora, "POST", `/api/blocks/${randomUUID()}`);
    assert.equal(ghost.status, 404);
    const rows = await db().select().from(userBlocks).where(eq(userBlocks.blockerId, dora.user.id));
    assert.deepEqual(rows, []);
  });

  test("blocking twice is one block, and deleting either account takes it with it", async () => {
    const gent = await register(server, "block_gent");
    const hana = await register(server, "block_hana");
    assert.equal((await call(gent, "POST", `/api/blocks/${hana.user.id}`)).status, 200);
    assert.equal((await call(gent, "POST", `/api/blocks/${hana.user.id}`)).status, 200);
    const pair = and(eq(userBlocks.blockerId, gent.user.id), eq(userBlocks.blockedId, hana.user.id));
    assert.equal((await db().select().from(userBlocks).where(pair)).length, 1);
    assert.equal((await call(hana, "DELETE", "/api/users/me")).status, 200);
    assert.deepEqual(await db().select().from(userBlocks).where(pair), []);
  });

  test("a report is stored with the name as it read, and refused for oneself, a stranger id or an unknown reason", async () => {
    const reporter = await register(server, "report_from");
    const reported = await register(server, "report_about");
    const sent = await call(reporter, "POST", `/api/player-reports/${reported.user.id}`, {
      reason: "offensive_username",
      details: "  rude name  ",
    });
    assert.equal(sent.status, 201, await sent.text());
    await userStore.renameUser(reported.user.id, "report_renamed");
    const [row] = await db().select().from(playerReports).where(eq(playerReports.reporterId, reporter.user.id));
    assert.equal(row?.reportedId, reported.user.id);
    assert.equal(row?.reportedUsername, "report_about");
    assert.equal(row?.reason, "offensive_username");
    assert.equal(row?.details, "rude name");

    const self = await call(reporter, "POST", `/api/player-reports/${reporter.user.id}`, { reason: "cheating" });
    assert.equal(self.status, 404);
    assert.equal(((await self.json()) as { code: string }).code, "USER_NOT_FOUND");
    assert.equal((await call(reporter, "POST", `/api/player-reports/${randomUUID()}`, { reason: "cheating" })).status, 404);
    const odd = await call(reporter, "POST", `/api/player-reports/${reported.user.id}`, { reason: "bad_vibes" });
    assert.equal(odd.status, 400);
    assert.equal((await call(null, "POST", `/api/player-reports/${reported.user.id}`, { reason: "other" })).status, 401);
  });

  test("a report mails each administrator with a verified address, at most once an hour for one player", async () => {
    const [from, about, other, owner, unverified] = await Promise.all(
      ["mail_from", "mail_about", "mail_other", "mail_owner", "mail_unverified"].map((name) => register(server, name))
    );
    await db().update(users).set({ isAdmin: true }).where(inArray(users.id, [owner!.user.id, unverified!.user.id]));
    await db().update(users).set({ emailVerifiedAt: new Date() }).where(inArray(users.id, [owner!.user.id, about!.user.id]));
    const reportMails = async () => {
      await settleInFlight(5_000);
      const lines = existsSync(mailSink) ? readFileSync(mailSink, "utf8").split("\n").filter(Boolean) : [];
      return lines
        .map((line) => JSON.parse(line) as { to: string; subject: string; text: string })
        .filter((mail) => mail.subject === "A player report is waiting");
    };
    const report = async (who: Account, details?: string) =>
      assert.equal((await call(from!, "POST", `/api/player-reports/${who.user.id}`, { reason: "harassment", details })).status, 201);

    await report(about!, "said awful things");
    const [first, ...more] = await reportMails();
    assert.deepEqual(more, []);
    assert.equal(first?.to, owner!.user.email);
    assert.ok(first!.text.includes("/admin"), first!.text);
    for (const said of ["mail_about", "mail_from", "harassment", "said awful things"]) assert.ok(!first!.text.includes(said), first!.text);

    await report(other!);
    assert.equal((await reportMails()).length, 2, "a report about another player was held back");

    const fiftyMinutesPass = () =>
      db().update(playerReports).set({
        createdAt: sql`created_at - interval '50 minutes'`,
        mailedAt: sql`mailed_at - interval '50 minutes'`,
      });
    await fiftyMinutesPass();
    await report(about!);
    assert.equal((await reportMails()).length, 2, "a report within the hour sent another email");
    await fiftyMinutesPass();
    await report(about!);
    assert.equal((await reportMails()).length, 3, "a report 1:40 after the only email was silenced by the one between");
  });

  test("a report whose email failed does not silence the next one", async () => {
    const [from, about, owner] = await Promise.all(["fail_from", "fail_about", "fail_owner"].map((name) => register(server, name)));
    await db().update(users).set({ isAdmin: true, emailVerifiedAt: new Date() }).where(eq(users.id, owner!.user.id));
    const sent = () => (existsSync(mailSink) ? readFileSync(mailSink, "utf8").split("A player report is waiting\"").length - 1 : 0);
    const before = sent();
    const report = async () => {
      assert.equal((await call(from!, "POST", `/api/player-reports/${about!.user.id}`, { reason: "cheating" })).status, 201);
      await settleInFlight(5_000);
      return sent() - before;
    };
    delete process.env.MURLAN_MAIL_SINK;
    try {
      assert.equal(await report(), 0);
    } finally {
      process.env.MURLAN_MAIL_SINK = mailSink;
    }
    // Every administrator with a verified address: this test's and the last one's.
    assert.equal(await report(), 2);
  });

  test("a report outlives the account it is about, and goes with the account that filed it", async () => {
    const reporter = await register(server, "evidence_from");
    const reported = await register(server, "evidence_about");
    assert.equal((await call(reporter, "POST", `/api/player-reports/${reported.user.id}`, { reason: "harassment" })).status, 201);
    const filed = eq(playerReports.reporterId, reporter.user.id);
    assert.equal((await db().select().from(playerReports).where(filed))[0]?.reportedId, reported.user.id);

    assert.equal((await call(reported, "DELETE", "/api/users/me")).status, 200);
    const kept = await db().select().from(playerReports).where(filed);
    assert.equal(kept.length, 1, "deleting the reported account took the report with it");
    assert.equal(kept[0]!.reportedId, null);
    assert.equal(kept[0]!.reportedUsername, "evidence_about");
    assert.equal(kept[0]!.reason, "harassment");

    assert.equal((await call(reporter, "DELETE", "/api/users/me")).status, 200);
    assert.deepEqual(await db().select().from(playerReports).where(filed), []);
  });

  test("a report older than its retention is swept, a newer one stays", async () => {
    const from = await register(server, "sweep_from");
    const about = await register(server, "sweep_about");
    for (const reason of ["cheating", "harassment"]) {
      assert.equal((await call(from, "POST", `/api/player-reports/${about.user.id}`, { reason })).status, 201);
    }
    await db()
      .update(playerReports)
      .set({ createdAt: sql`now() - make_interval(days => ${PLAYER_REPORT_RETENTION_DAYS + 1})` })
      .where(and(eq(playerReports.reporterId, from.user.id), eq(playerReports.reason, "cheating")));
    await sweepRetention();
    const left = await db().select().from(playerReports).where(eq(playerReports.reporterId, from.user.id));
    assert.deepEqual(left.map((r) => r.reason), ["harassment"]);
  });

  test("a new password equal to the username is refused on change and on reset, and the reset code survives it", async () => {
    const { user, cookie } = await register(server, "same_as_name");
    const changed = await call({ user, cookie }, "POST", "/api/auth/change-password", {
      currentPassword: "murlan-test-pw",
      newPassword: "SAME_AS_NAME",
    });
    assert.equal(changed.status, 400);
    assert.equal(((await changed.json()) as { code: string }).code, "PASSWORD_MATCHES_USERNAME");

    await userStore.markEmailVerified(user.id, user.email!);
    const code = await replaceAuthCode({ userId: user.id, email: user.email!, purpose: "password_reset", ttlMs: 60_000 });
    const reset = (newPassword: string) => call(null, "POST", "/api/auth/reset-password", { email: user.email, code, newPassword });
    const refused = await reset("Same_As_Name");
    assert.equal(refused.status, 400);
    assert.equal(((await refused.json()) as { code: string }).code, "PASSWORD_MATCHES_USERNAME");
    assert.equal((await reset("a-better-one-42")).status, 200, "the refusal did not spend the code");
  });
});
