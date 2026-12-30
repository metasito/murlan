// tests/tooling/backupOps.test.ts — a backup that cannot be refused cannot be trusted.
//
// Each guard here is the silent failure it exists for: an empty dump pg_dump
// called success, a restore aimed at the source, a tombstone line skipped
// into a resurrected account.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import * as ops from "../../scripts/database/backupOps.mjs";

const key = randomBytes(32);
const fakeDump = () => Buffer.concat([Buffer.from("PGDMP"), randomBytes(2048)]);

/** A refusal that must exist and say why: `null` here is the guard not firing. */
function refusalMatch(refusal: string | null, pattern: RegExp, message?: string): void {
  assert.ok(refusal !== null, `expected a refusal matching ${pattern}, got none`);
  if (message === undefined) assert.match(refusal, pattern);
  else assert.match(refusal, pattern, message);
}

test("encrypt/decrypt round-trips, and tampering or a wrong key fails", () => {
  const plain = fakeDump();
  const sealed = ops.encryptDump(plain, key);
  assert.deepEqual(ops.decryptDump(sealed, key), plain);
  assert.equal(sealed.includes(plain.subarray(100, 140)), false, "plaintext must not ride inside the sealed file");
  const tampered = Buffer.from(sealed);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => ops.decryptDump(tampered, key));
  assert.throws(() => ops.decryptDump(sealed, randomBytes(32)));
  assert.throws(() => ops.decryptDump(plain, key), /MURLANBK1/);
});

test("the key is exactly 32 bytes of base64 or it is refused", () => {
  assert.equal(ops.parseBackupKey(key.toString("base64"))?.length, 32);
  assert.equal(ops.parseBackupKey(randomBytes(16).toString("base64")), null);
  assert.equal(ops.parseBackupKey(""), null);
  assert.equal(ops.parseBackupKey(undefined), null);
});

test("empty, stub and non-custom dumps are refused by name", () => {
  refusalMatch(ops.dumpRefusal(Buffer.alloc(0)), /empty/);
  refusalMatch(ops.dumpRefusal(Buffer.from("PGDMPtiny")), /floor/);
  refusalMatch(ops.dumpRefusal(randomBytes(4096)), /PGDMP/);
  assert.equal(ops.dumpRefusal(fakeDump()), null);
});

test("a restore target must name itself scratch and not be the source", () => {
  refusalMatch(ops.scratchRefusal("postgres://h/murlan", null), /does not name itself/);
  refusalMatch(
    ops.scratchRefusal("postgres://h/murlan_scratch", "postgres://h/murlan_scratch"),
    /source database/
  );
  assert.equal(ops.scratchRefusal("postgres://h/murlan_restore_verify", "postgres://h/murlan"), null);
  refusalMatch(ops.scratchRefusal(null, null), /required/);
});

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("tombstone ledger: malformed lines are errors, never skipped", () => {
  const good = ops.parseTombstones(`{"userId":"${A}","deletedAt":"2026-12-01T00:00:00Z"}\n\n`);
  assert.deepEqual(good.errors, []);
  assert.equal(good.entries.length, 1);
  const bad = ops.parseTombstones(`not json\n{"userId":"nope","deletedAt":"2026-12-01"}\n{"userId":"${B}","deletedAt":"whenever"}`);
  assert.equal(bad.entries.length, 0);
  assert.equal(bad.errors.length, 3);
});

test("replay covers deletions after the dump, deduped; no dump time replays all", () => {
  const entries = [
    { userId: A, deletedAt: "2026-11-01T00:00:00.000Z" },
    { userId: A, deletedAt: "2026-12-20T00:00:00.000Z" },
    { userId: B, deletedAt: "2026-12-10T00:00:00.000Z" },
  ];
  assert.deepEqual(
    ops.planTombstoneReplay(entries, "2026-12-15T00:00:00Z").map((e: { userId: string }) => e.userId),
    [A],
    "B was deleted before the dump and is already absent from it"
  );
  assert.deepEqual(
    ops.planTombstoneReplay(entries, null).map((e: { userId: string }) => e.userId),
    [B, A]
  );
});

test("deletions are read from a dump's own table only, never from text a player stored", () => {
  const read = ops.copiedTombstones();
  const script = [
    "SET x = 1;",
    "COPY public.push_tokens (token, user_id) FROM stdin;",
    "COPY public.account_deletions (user_id, deleted_at) FROM stdin;",
    `${B}\t2026-12-02 00:00:00`,
    "\\.",
    "COPY public.account_deletions (user_id, deleted_at) FROM stdin;",
    `${A}\t2026-12-01 10:00:00.123456`,
    "\\.",
    "",
  ];
  script.forEach(read.line);
  assert.deepEqual(ops.parseTombstones(read.ledger()), { entries: [{ userId: A, deletedAt: "2026-12-01T10:00:00.123Z" }], errors: [] });
});

test("replay SQL deletes sessions before the user, and refuses a non-uuid", () => {
  const sql = ops.tombstoneSql(A);
  const sessionAt = sql.findIndex((s: string) => s.includes("DELETE FROM session"));
  const userAt = sql.findIndex((s: string) => s.includes("DELETE FROM users"));
  assert.ok(sessionAt !== -1 && userAt > sessionAt);
  assert.ok(sql.every((s: string) => s.includes(A)));
  assert.throws(() => ops.tombstoneSql("x'; DROP TABLE users; --"), /non-uuid/);
});

test("the streaming cipher pair round-trips chunked, and an unpatched or tampered tag fails", async () => {
  const { Readable, Writable } = await import("node:stream");
  const { pipeline } = await import("node:stream/promises");
  const plain = fakeDump();
  const sealing = ops.createSealingStream(key);
  const chunks: Buffer[] = [];
  const collect = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(Buffer.from(chunk));
      done();
    },
  });
  // Odd-sized chunks: the pipe pg_dump feeds is not aligned to anything.
  await pipeline(Readable.from([plain.subarray(0, 7), plain.subarray(7, 1000), plain.subarray(1000)]), sealing.stream, collect);
  const body = Buffer.concat(chunks);
  assert.equal(body.includes(plain.subarray(100, 140)), false, "plaintext rode through the sealing stream");
  const header = Buffer.from(sealing.header);
  // Before the tag is patched in, the file must not authenticate: that is
  // the crash-mid-dump state, and it must read as tampering, not as a dump.
  assert.throws(() => ops.decryptDump(Buffer.concat([header, body]), key));
  sealing.authTag().copy(header, ops.SEALED_TAG_OFFSET);
  assert.deepEqual(ops.decryptDump(Buffer.concat([header, body]), key), plain);
  // And the opening stream reads what encryptDump sealed (same layout).
  const sealed = ops.encryptDump(plain, key);
  const opened: Buffer[] = [];
  await pipeline(
    Readable.from([sealed.subarray(ops.SEALED_HEADER_BYTES)]),
    ops.createOpeningStream(key, sealed.subarray(0, ops.SEALED_HEADER_BYTES)),
    new Writable({
      write(chunk, _encoding, done) {
        opened.push(Buffer.from(chunk));
        done();
      },
    })
  );
  assert.deepEqual(Buffer.concat(opened), plain);
  assert.throws(() => ops.createOpeningStream(key, plain.subarray(0, ops.SEALED_HEADER_BYTES)), /MURLANBK1/);
});

test("the manifest is HMAC-authenticated; moving takenAt or the checksum breaks it", () => {
  const fields = {
    format: "MURLANBK1",
    takenAt: "2026-12-20T00:00:00.000Z",
    bytes: 4096,
    sha256: "a".repeat(64),
  };
  const now = Date.parse("2026-12-21T00:00:00Z");
  const signed = ops.signManifest(fields, key);
  assert.equal(ops.manifestRefusal(signed, key, { sha256: fields.sha256, bytes: 4096 }, now), null);
  // The attack the HMAC exists for: re-label the dump newer than a deletion
  // so the tombstone cutoff skips it.
  refusalMatch(
    ops.manifestRefusal({ ...signed, takenAt: "2026-12-20T12:00:00.000Z" }, key, null, now),
    /HMAC/
  );
  refusalMatch(ops.manifestRefusal({ ...fields }, key, null, now), /no HMAC/);
  refusalMatch(ops.manifestRefusal(signed, randomBytes(32), null, now), /HMAC/);
  refusalMatch(
    ops.manifestRefusal(signed, key, { sha256: "b".repeat(64), bytes: 4096 }, now),
    /does not describe/
  );
  refusalMatch(ops.manifestRefusal(null, key, null, now), /missing/);
  const future = ops.signManifest({ ...fields, takenAt: "2027-01-01T00:00:00.000Z" }, key);
  refusalMatch(ops.manifestRefusal(future, key, null, now), /future/);
});

test("a scratch URL cannot smuggle another database past the name check", () => {
  for (const url of [
    "postgres://h/murlan_scratch?dbname=murlan",
    "postgres://h/murlan_scratch?host=prod.example",
    "postgres://h/murlan_scratch?hostaddr=10.0.0.9",
    "postgres://h/murlan_scratch?port=5433",
    "postgres://h/murlan_scratch?service=prod",
    "postgres://h/murlan_scratch?options=-csearch_path%3Dprod",
    "postgres://h/murlan_scratch?user=postgres",
  ]) {
    refusalMatch(ops.scratchRefusal(url, "postgres://h/murlan"), /query parameter/, url);
  }
  // The parameters that cannot redirect the connection stay allowed.
  assert.equal(
    ops.scratchRefusal("postgres://h/murlan_scratch?sslmode=require&connect_timeout=5", "postgres://h/murlan"),
    null
  );
  // Containing the word is not naming itself scratch.
  refusalMatch(ops.scratchRefusal("postgres://h/murlan_verify_prod", null), /does not name itself/);
  refusalMatch(ops.scratchRefusal("postgres://h/unverified", null), /does not name itself/);
  refusalMatch(ops.scratchRefusal("postgres://h/murlan%2Fprod_scratch", null), /does not name itself/);
  // The source wearing another spelling is still the source.
  refusalMatch(
    ops.scratchRefusal("postgres://localhost/murlan_scratch", "postgres://127.0.0.1:5432/murlan_scratch"),
    /source database/
  );
  refusalMatch(
    ops.scratchRefusal("postgres://h/murlan_scratch", "postgres://h/other?dbname=murlan_scratch"),
    /source database/
  );
  refusalMatch(ops.scratchRefusal("mysql://h/murlan_scratch", null), /not postgres/);
});

test("the tombstone cutoff is inclusive, and a non-date cutoff is refused", () => {
  const entries = [
    { userId: A, deletedAt: "2026-12-15T00:00:00.000Z" },
    { userId: B, deletedAt: "2026-12-14T23:59:59.000Z" },
  ];
  assert.deepEqual(
    ops.planTombstoneReplay(entries, "2026-12-15T00:00:00.000Z").map((e: { userId: string }) => e.userId),
    [A],
    "a deletion exactly on the dump stamp may not be in the snapshot; it replays"
  );
  assert.throws(() => ops.planTombstoneReplay(entries, "whenever"), /not a date/);
  // A zone-less deletedAt would be read in local time against a UTC cutoff.
  const zoneless = ops.parseTombstones(`{"userId":"${A}","deletedAt":"2026-12-01T00:00:00"}`);
  assert.equal(zoneless.entries.length, 0);
  assert.equal(zoneless.errors.length, 1);
});

test("replay SQL erases the account from replays too", () => {
  const sql: string[] = ops.tombstoneSql(A);
  const joined = sql.join("\n");
  // round_replays, mirroring deleteUser: sole-owned deleted, shared erased
  // (the seat, vacatedBy included).
  assert.match(joined, /DELETE FROM round_replays WHERE .*NOT EXISTS/);
  assert.match(joined, /UPDATE round_replays SET seats =/);
  assert.match(joined, /vacatedBy/);
  const userAt = sql.findIndex((s) => s.includes("DELETE FROM users"));
  for (const table of ["round_replays", "round_history", "session"]) {
    const at = sql.findIndex((s) => s.includes(table));
    assert.ok(at !== -1 && at < userAt, `${table} is replayed after the user delete`);
  }
});

test("prune covers encrypted dumps with their sidecars, newest of each kind kept", async () => {
  const { prunePlan, encryptedDumpName } = await import("../../scripts/database/backupNaming.mjs");
  assert.equal(encryptedDumpName(new Date("2026-12-27T01:02:03Z")), "murlan-20261227-010203.dump.enc");
  const names = [
    "murlan-20200101-000000.sql",
    "murlan-20260101-000000.sql",
    "murlan-20200101-000000.dump.enc",
    "murlan-20200101-000000.dump.enc.sha256",
    "murlan-20200101-000000.dump.enc.json",
    "murlan-20260101-000000.dump.enc",
    "murlan-20260101-000000.dump.enc.sha256",
    "murlan-20260101-000000.dump.enc.json",
    // Orphan sidecars past retention go; recent orphans stay for inspection.
    "murlan-20190101-000000.dump.enc.json",
    "murlan-20261201-000000.dump.enc.json",
    "operator-notes.txt",
  ];
  assert.deepEqual(prunePlan(names, Date.UTC(2025, 0, 1)), [
    "murlan-20190101-000000.dump.enc.json",
    "murlan-20200101-000000.dump.enc",
    "murlan-20200101-000000.dump.enc.json",
    "murlan-20200101-000000.dump.enc.sha256",
    "murlan-20200101-000000.sql",
  ]);
  // A lone ancient encrypted dump is the newest of its kind: kept.
  assert.deepEqual(prunePlan(["murlan-20200101-000000.dump.enc"], Date.UTC(2025, 0, 1)), []);
});

test("backup children get an allowlisted env, never the parent's secrets", () => {
  const parent = {
    PATH: "/usr/bin",
    LANG: "en_GB.UTF-8",
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: "/etc/ssl/ca.pem",
    // Planted secrets and redirectors: none of these may reach pg_dump,
    // pg_restore or psql, however the operator's shell was loaded.
    BACKUP_ENCRYPTION_KEY: "planted-backup-key",
    DATABASE_URL: "postgres://user:planted-password@prod/murlan",
    SESSION_COOKIE_SECRET: "planted-session-secret",
    AWS_SECRET_ACCESS_KEY: "planted-cloud-secret",
    HOME: "/home/operator",
    PGHOST: "prod.example",
    PGDATABASE: "murlan",
    PGSERVICE: "prod",
    PGOPTIONS: "-c search_path=prod",
    PGPASSWORD: "planted-stale-password",
  };
  const env = ops.childEnv(parent, { PGPASSWORD: "from-the-judged-url" });
  assert.deepEqual(env, {
    PATH: "/usr/bin",
    LANG: "en_GB.UTF-8",
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: "/etc/ssl/ca.pem",
    PGPASSWORD: "from-the-judged-url",
  });
  // No explicit password means no password at all, not the parent's.
  assert.equal("PGPASSWORD" in ops.childEnv(parent), false);
  assert.deepEqual(ops.childEnv({}), {});
});

test("no backup script spawns a child with the full parent env", async () => {
  const { readFileSync } = await import("node:fs");
  for (const script of ["backup-encrypted.mjs", "backup-db.mjs", "restore-verify.mjs"]) {
    const source = readFileSync(new URL(`../../scripts/database/${script}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\.\.\.process\.env/, `${script} spreads process.env into a child`);
    assert.match(source, /childEnv\(process\.env/, `${script} does not route its child env through childEnv`);
  }
});

test("a restore pass fed different bytes than the manifest describes is refused", () => {
  const manifestSha = ops.sha256Hex(fakeDump());
  // The planted swap: an older, validly sealed dump renamed over the path
  // after the proof pass. Its hash is not the manifest's, and that alone
  // refuses the pass that would have restored it.
  const swappedSha = ops.sha256Hex(fakeDump());
  assert.notEqual(swappedSha, manifestSha);
  refusalMatch(
    ops.artefactHashRefusal(manifestSha, swappedSha, "pg_restore --clean"),
    /changed after it was verified.*discarded, not served/
  );
  refusalMatch(ops.artefactHashRefusal(manifestSha, swappedSha, "pg_restore --file"), /pg_restore --file/);
  assert.equal(ops.artefactHashRefusal(manifestSha, manifestSha, "pg_restore --clean"), null);
});

test("restore-verify binds every pass to the manifest hash over one open fd", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../scripts/database/restore-verify.mjs", import.meta.url), "utf8");
  // The archive-read and --clean passes are each held to the manifest, not just
  // the proof pass; re-reading the path per pass would reopen the swap gap.
  assert.match(source, /artefactHashRefusal\(manifest\.sha256, readable\.sha256/);
  assert.match(source, /artefactHashRefusal\(manifest\.sha256, restored\.sha256/);
  assert.match(source, /createReadStream\(null, \{ fd: dumpFd/);
  assert.doesNotMatch(source, /createReadStream\(dumpPath/);
  // The manifest's byte count is judged against the bytes actually hashed.
  assert.match(source, /bytes: proof\.sealedBytes/);
});
