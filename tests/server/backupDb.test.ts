// tests/server/backupDb.test.ts — the backup script refuses loudly rather than quietly,
// pruning never empties the directory, and a dump actually restores.
//
// docs/operations/DEPLOY-RUNBOOK.md tells an operator to trust this file before a
// destructive migration, so the failure that matters is the silent one: exiting 0
// having written nothing, or writing to a database that was never reachable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, type ExecFileException, type ExecFileOptions } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import pg from "pg";
import {
  hasDatabase,
  skipMessage,
  startTestServer,
  type TestServer,
} from "../helpers/testServer.ts";
import { DUMP_NAME, dumpName } from "../../scripts/database/backupNaming.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(repoRoot, "scripts", "database", "backup-db.mjs");
const pruneScript = path.join(repoRoot, "scripts", "database", "prune-backups.mjs");

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: ExecFileException;
}

function spawn(cmd: string, args: string[], options: ExecFileOptions = {}): Promise<Ran> {
  return new Promise((resolve) =>
    execFile(cmd, args, { ...options, encoding: "utf8" as const }, (err, stdout, stderr) =>
      resolve({
        status: err ? (typeof err.code === "number" ? err.code : null) : 0,
        stdout,
        stderr,
        error: typeof err?.code === "string" ? err : undefined,
      })
    )
  );
}

function urlFor(databaseUrl: string, database: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

/** The major of `pg_dump (PostgreSQL) 16.9`, or null when it is not on PATH. */
async function pgDumpMajor(): Promise<number | null> {
  const { stdout, error } = await spawn("pg_dump", ["--version"]);
  if (error) return null;
  const major = /(\d+)\./.exec(stdout)?.[1];
  return major ? Number(major) : null;
}

async function serverMajor(databaseUrl: string): Promise<number> {
  // Before any server is up: this decides whether one is booted at all.
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const { rows } = await pool.query<{ server_version: string }>("SHOW server_version");
    return Number(rows[0].server_version.split(".")[0]);
  } finally {
    await pool.end();
  }
}

async function onMaintenance(databaseUrl: string, sql: string): Promise<void> {
  // The maintenance database: CREATE and DROP DATABASE cannot run inside the one they name.
  const pool = new pg.Pool({ connectionString: urlFor(databaseUrl, "postgres") });
  try {
    await pool.query(sql);
  } finally {
    await pool.end();
  }
}

function run(env: Record<string, string | undefined>) {
  const { DATABASE_URL, ...rest } = process.env;
  return spawn(process.execPath, [script], { env: { ...rest, ...env }, cwd: repoRoot });
}

test("refuses without DATABASE_URL, non-zero and by name", async () => {
  const { status, stderr } = await run({});
  assert.equal(status, 1, "a backup script that exits 0 with no database is the failure mode");
  assert.match(stderr, /DATABASE_URL/);
  assert.match(stderr, /Nothing was written/);
});

// The floor: without this, the assertion above is equally satisfied by a script
// that refuses unconditionally and can never take a backup at all.
test("that refusal is conditional on DATABASE_URL being absent", async () => {
  const { stderr } = await run({
    DATABASE_URL: "postgresql://nobody@127.0.0.1:1/nowhere",
    PGCONNECT_TIMEOUT: "2",
  });
  assert.doesNotMatch(
    stderr,
    /DATABASE_URL is not set/,
    "the guard fired with DATABASE_URL set, so it is not testing what it claims to"
  );
});

test("with no pg_dump on PATH it names the manifest's Postgres major", async () => {
  const { postgres } = JSON.parse(readFileSync(path.join(repoRoot, "deploy", "runtime.json"), "utf8"));
  const empty = mkdtempSync(path.join(tmpdir(), "murlan-nopath-"));
  try {
    const { status, stderr } = await run({ DATABASE_URL: "postgresql://nobody@127.0.0.1:1/nowhere", PATH: empty });
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(`Install a Postgres ${postgres} client`));
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

/** The script run with a `pg_dump` that notes its arguments and password, writes part of a dump, then exits with `code`. */
async function runWithStub(code: number, databaseUrl: string, writes = true) {
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-stub-"));
  const stub = path.join(dir, "pg_dump");
  writeFileSync(
    stub,
    `#!/usr/bin/env bash\necho "$PGPASSWORD $*" > "${dir}/seen.txt"\nwhile [ "$1" != -f ]; do shift; done\n${writes ? 'echo "CREATE TABLE users (" > "$2"' : ""}\nexit ${code}\n`
  );
  chmodSync(stub, 0o755);
  try {
    const { status } = await spawn(process.execPath, [script], { cwd: dir, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, DATABASE_URL: databaseUrl } });
    return { status, files: readdirSync(path.join(dir, "backups")), seen: readFileSync(path.join(dir, "seen.txt"), "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const POSIX_ONLY = process.platform === "win32" && "the stub is a shell script";

test("a dump that fails partway leaves no file, so none is taken for the newest good one", { skip: POSIX_ONLY }, async () => {
  const url = "postgres://u@127.0.0.1:1/x";
  assert.deepEqual(await runWithStub(1, url).then(({ status, files }) => ({ status, files })), { status: 1, files: [] });
  assert.deepEqual(await runWithStub(0, url, false).then(({ status, files }) => ({ status, files })), { status: 1, files: [] });
  const whole = await runWithStub(0, url);
  assert.equal(whole.status, 0);
  assert.equal(whole.files.length, 1);
  assert.match(whole.files[0], DUMP_NAME);
});

test("the password reaches pg_dump through its environment, never its arguments", { skip: POSIX_ONLY }, async () => {
  const options = "sslmode=require&options=-c%20search_path%3Dx";
  for (const url of [`postgres://u:p%40ss@h.test/db?${options}`, `postgres://u@h.test/db?password=p%40ss&${options}`]) {
    const { seen } = await runWithStub(0, url);
    assert.match(seen, /^p@ss --no-owner /);
    assert.ok(seen.trim().endsWith(`postgres://u@h.test/db?${options}`), seen);
  }
});

// docs/operations/DEPLOY-RUNBOOK.md drops the schema and restores in one command: half of it applied is a database lost.
test("the runbook's restore command changes nothing when the dump fails partway, and restores a whole one", { skip: POSIX_ONLY }, async (t) => {
  if (!hasDatabase()) {
    t.skip(skipMessage());
    return;
  }
  const runbook = readFileSync(path.join(repoRoot, "docs", "operations", "DEPLOY-RUNBOOK.md"), "utf8");
  const command = /^psql (?:[^\n]*\\\n)*[^\n]*backups\/murlan-<timestamp>\.sql$/m.exec(runbook)?.[0];
  assert.ok(command, "the runbook names no restore command");
  assert.equal(runbook.match(/DROP SCHEMA public/g)?.length, 1, "a second restore recipe is one this test does not run");

  const configuredUrl = process.env.DATABASE_URL!;
  const database = `murlan_runbook_test_${Date.now()}`;
  await onMaintenance(configuredUrl, `CREATE DATABASE "${database}"`);
  const url = urlFor(configuredUrl, database);
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-runbook-"));
  // A client, not a pool: a pool's end() returns with sockets still closing, and the forced drop fails them.
  const scratch = new pg.Client({ connectionString: url });
  await scratch.connect();
  try {
    await scratch.query("CREATE TABLE kept (n int); INSERT INTO kept VALUES (1)");
    const restore = (dump: string) => {
      const file = path.join(dir, "dump.sql");
      writeFileSync(file, dump);
      return spawn("bash", ["-c", command.replace("backups/murlan-<timestamp>.sql", file)], { env: { ...process.env, DATABASE_URL: url } });
    };
    const broken = await restore("CREATE TABLE public.a (n int);\nCREATE TABLE public.b (nonsense;\nCREATE TABLE public.c (n int);\n");
    if (broken.status === 127) {
      t.skip("psql not on PATH — cannot run the restore in this environment");
      return;
    }
    const tables = async () => (await scratch.query<{ t: string }>("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows.map((r) => r.t);
    assert.notEqual(broken.status, 0, "a failed restore exited 0");
    assert.deepEqual(await tables(), ["kept"]);
    assert.equal((await restore("CREATE TABLE public.a (n int);\n")).status, 0);
    assert.deepEqual(await tables(), ["a"]);
  } finally {
    await scratch.end();
    rmSync(dir, { recursive: true, force: true });
    await onMaintenance(configuredUrl, `DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  }
});

// scripts/database/prune-backups.mjs — retention, exercised against a scratch directory
// full of empty files named the way scripts/database/backup-db.mjs names real dumps.
// Age comes from the filename, not the filesystem, so these need no clock
// tricks: a fake "30 days ago" name is exactly as old as a real one.
function daysAgo(n: number): Date {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000);
}
/** What `prune-backups.mjs` leaves of a directory holding `names`, under this process's env but for `retention`. */
async function prune(names: string[], retention?: string) {
  const { BACKUP_RETENTION_DAYS: _inherited, ...env } = process.env;
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-prune-"));
  try {
    for (const name of names) writeFileSync(path.join(dir, name), "not a real dump, just a name to prune by");
    const { status, stderr } = await spawn(process.execPath, [pruneScript, dir], {
      env: retention === undefined ? env : { ...env, BACKUP_RETENTION_DAYS: retention },
    });
    return { status, stderr, remaining: readdirSync(dir).sort() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("prune deletes dumps past the retention window and keeps the rest", async () => {
  const [old, withinWindow, newest] = [30, 3, 0].map((n) => dumpName(daysAgo(n)));
  const { status, remaining } = await prune([old!, withinWindow!, newest!], "7");
  assert.equal(status, 0);
  assert.deepEqual(remaining, [withinWindow, newest].sort());
});

// The floor named in #39.
test("prune never deletes the most recent dump, however old it is", async () => {
  const names = [1000, 999, 998].map((n) => dumpName(daysAgo(n)));
  const { status, remaining } = await prune(names, "1");
  assert.equal(status, 0);
  assert.deepEqual(
    remaining,
    [[...names].sort().at(-1)],
    "every dump was past the retention window, but the most recent one must survive"
  );
});

test("prune is a no-op, not a failure, against a directory that does not exist yet", async () => {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), "murlan-prune-")), "never-created");
  const { status } = await spawn(process.execPath, [pruneScript, dir]);
  assert.equal(status, 0);
});

test("prune refuses a nonsensical retention window rather than silently pruning nothing or everything", async () => {
  const { status, stderr } = await prune([dumpName(new Date())], "not-a-number");
  assert.notEqual(status, 0);
  assert.match(stderr, /BACKUP_RETENTION_DAYS/);
});

// docs/operations/DEPLOY-RUNBOOK.md's scheduled run command sets no BACKUP_RETENTION_DAYS,
// so the default is the retention production actually gets. A default with no
// test on it can drift to a value that never deletes anything (e.g. beyond
// any real dump's age) and stay green.
test("prune's default retention (BACKUP_RETENTION_DAYS unset) deletes past 14 days and keeps within it", async () => {
  const [old, withinWindow, newest] = [20, 5, 0].map((n) => dumpName(daysAgo(n)));
  const { status, remaining } = await prune([old!, withinWindow!, newest!]);
  assert.equal(status, 0);
  assert.deepEqual(remaining, [withinWindow, newest].sort());
});

// #39. Needs a real Postgres plus pg_dump/psql on PATH — both required by
// the script itself, so their absence here would mean the environment could
// never take or restore a real backup either.
test("a dump restores into an empty database with matching account and rating row counts", async (t) => {
  if (!hasDatabase()) {
    t.skip(skipMessage());
    return;
  }

  const configuredUrl = process.env.DATABASE_URL!;
  // A newer pg_dump emits settings the older server restoring them rejects, so
  // a mismatch proves nothing either way. ci.yml fails on this skip.
  const client = await pgDumpMajor();
  const database = await serverMajor(configuredUrl);
  if (client !== null && client !== database) {
    t.skip(`pg_dump ${client} against a Postgres ${database} server — client majors must match`);
    return;
  }

  // Its own database: `pg_dump` enumerates a database's tables and then locks
  // them, so a concurrent suite dropping its schema between the two fails the
  // dump.
  const sourceDb = `murlan_dump_test_${Date.now()}`;
  await onMaintenance(configuredUrl, `CREATE DATABASE "${sourceDb}"`);
  const baseUrl = urlFor(configuredUrl, sourceDb);

  process.env.DATABASE_URL = baseUrl;

  // Outer scope owns the database and the variable; inner owns the server, so
  // a boot that throws still gives both back.
  try {
    const server: TestServer = await startTestServer();
    const dumpDir = mkdtempSync(path.join(tmpdir(), "murlan-dump-"));
    let restoreDb: string | null = null;

    try {
      for (const username of ["restore_user_a", "restore_user_b"]) {
        const fullUsername = `${username}_${Date.now()}`;
        const res = await fetch(`${server.url}/api/auth/register`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ username: fullUsername, password: "murlan-test-pw", email: `${fullUsername}@example.test` }),
        });
        // #897: registration answers neutrally, 202 {code: "CHECK_YOUR_EMAIL"}
        // whether or not the address was free — this test only needs the row
        // to exist, which it checks below with its own count query.
        assert.equal(res.status, 202, await res.text());
      }
      await server.query(
        `INSERT INTO "${server.schema}".user_ratings (user_id, season, rating)
         SELECT id, 'test-season', 1200 FROM "${server.schema}".users`
      );
      // connect-pg-simple's own table (server/http/session.ts) — the reason
      // backup-db.mjs dumps the whole database instead of a schema-driven table
      // list. A restore proof that never looks at it would stay green against a
      // dump that silently excludes it. The two registrations above already
      // seeded it via express-session's own writes; this row is on top of
      // those, so the count asserted below is whatever that total is, not a
      // literal this test invents.
      await server.query(
        `INSERT INTO "${server.schema}".session (sid, sess, expire)
         VALUES ('backup-test-sid', '{}', now() + interval '1 day')`
      );

      const count = async (table: string) =>
        (await server.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${server.schema}".${table}`))[0]!.n;
      const before = {
        users: await count("users"),
        ratings: await count("user_ratings"),
        sessions: await count("session"),
      };
      assert.equal(before.users, 2);
      assert.equal(before.ratings, 2);
      assert.ok(before.sessions >= 1, "the session row this test inserted must be present");

      // No explicit outfile: this is what proves the pruner's DUMP_NAME regex
      // actually matches what backup-db.mjs writes by default, not just what
      // this test's own fixtures are named.
      const dump = await spawn(process.execPath, [script], { env: { ...process.env, DATABASE_URL: baseUrl }, cwd: dumpDir });
      // The child here is node running backup-db.mjs, which itself spawns
      // pg_dump — so a missing pg_dump surfaces as backup-db.mjs's own exit 1
      // and stderr message, not as this spawn's own `.error`.
      if (dump.status !== 0 && /pg_dump is not on PATH/.test(dump.stderr)) {
        t.skip("pg_dump not on PATH — cannot prove restore in this environment");
        return;
      }
      assert.equal(dump.status, 0, dump.stderr);

      const written = readdirSync(path.join(dumpDir, "backups"));
      assert.equal(written.length, 1, "backup-db.mjs must write exactly one dump per run");
      assert.match(
        written[0],
        DUMP_NAME,
        "backup-db.mjs's default filename must match what prune-backups.mjs recognizes"
      );
      const dumpFile = path.join(dumpDir, "backups", written[0]);

      restoreDb = `murlan_restore_test_${Date.now()}`;
      await onMaintenance(baseUrl, `CREATE DATABASE "${restoreDb}"`);

      const restoreUrl = urlFor(baseUrl, restoreDb);
      const restore = await spawn("psql", ["-v", "ON_ERROR_STOP=1", "-f", dumpFile, restoreUrl]);
      if (restore.error?.code === "ENOENT") {
        t.skip("psql not on PATH — cannot prove restore in this environment");
        return;
      }
      assert.equal(restore.status, 0, restore.stderr);

      // Another database, which the app was never pointed at.
      const restored = new pg.Client({ connectionString: restoreUrl });
      await restored.connect();
      try {
        const after = {
          users: (
            await restored.query(`SELECT count(*)::int AS n FROM "${server.schema}".users`)
          ).rows[0].n,
          ratings: (
            await restored.query(`SELECT count(*)::int AS n FROM "${server.schema}".user_ratings`)
          ).rows[0].n,
          sessions: (
            await restored.query(`SELECT count(*)::int AS n FROM "${server.schema}".session`)
          ).rows[0].n,
        };
        assert.deepEqual(after, before, "restored row counts must match the source exactly");
      } finally {
        await restored.end();
      }
    } finally {
      rmSync(dumpDir, { recursive: true, force: true });
      await server.stop();
      if (restoreDb) {
        await onMaintenance(
          configuredUrl,
          `DROP DATABASE IF EXISTS "${restoreDb}" WITH (FORCE)`
        ).catch(() => {});
      }
    }
  } finally {
    // stop() points DATABASE_URL back at the database it was handed — this
    // one, which is about to go.
    process.env.DATABASE_URL = configuredUrl;
    await onMaintenance(
      configuredUrl,
      `DROP DATABASE IF EXISTS "${sourceDb}" WITH (FORCE)`
    ).catch(() => {});
  }
});

// A dump bigger than the pipes between node and pg_restore: a pass that stops reading early breaks on it and on no smaller one.
test("a multi-megabyte encrypted dump restores through restore-verify, without the accounts deleted since", async (t) => {
  if (!hasDatabase()) {
    t.skip(skipMessage());
    return;
  }
  const configuredUrl = process.env.DATABASE_URL!;
  const client = await pgDumpMajor();
  const major = await serverMajor(configuredUrl);
  if (client !== major) {
    t.skip(`pg_dump ${client} against a Postgres ${major} server — client majors must match`);
    return;
  }

  const source = `murlan_sealed_test_${Date.now()}`;
  const scratch = `${source}_restore_verify`;
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-sealed-"));
  const env = { ...process.env, DATABASE_URL: urlFor(configuredUrl, source), BACKUP_ENCRYPTION_KEY: randomBytes(32).toString("base64") };
  const runScript = async (name: string, args: string[], extra: Record<string, string> = {}) => {
    const ran = await spawn(process.execPath, [path.join(repoRoot, "scripts", "database", name), ...args], { env: { ...env, ...extra }, cwd: repoRoot });
    assert.equal(ran.status, 0, `${name}: ${ran.stderr}`);
  };
  await onMaintenance(configuredUrl, `CREATE DATABASE "${source}"`);
  await onMaintenance(configuredUrl, `CREATE DATABASE "${scratch}"`);
  const live = new pg.Client({ connectionString: env.DATABASE_URL });
  const restored = new pg.Client({ connectionString: urlFor(configuredUrl, scratch) });
  try {
    await runScript("migrateSchema.ts", [], { MIGRATOR_DATABASE_URL: env.DATABASE_URL });
    await live.connect();
    await live.query(
      `INSERT INTO client_errors (message, fingerprint)
       SELECT (SELECT string_agg(md5(random()::text), '') FROM generate_series(1, 1000) WHERE i > 0), 'bulk' FROM generate_series(1, 300) AS i`
    );
    const accounts = Array.from({ length: 100 }, () => randomUUID());
    const [kept] = accounts;
    await live.query(
      `INSERT INTO users (id, username, password, friend_code) SELECT id, 'u' || n, 'x', 'C' || n FROM unnest($1::uuid[]) WITH ORDINALITY AS a(id, n)`,
      [accounts]
    );
    const dump = path.join(dir, "older.dump.enc");
    await runScript("backup-encrypted.mjs", [dump]);
    assert.ok(statSync(dump).size > 3_000_000, `the dump is only ${statSync(dump).size} bytes`);

    await live.query("WITH gone AS (DELETE FROM users WHERE id <> $1 RETURNING id) INSERT INTO account_deletions SELECT id FROM gone", [kept]);
    const newest = path.join(dir, "newest.dump.enc");
    await runScript("backup-encrypted.mjs", [newest]);

    const ledger = path.join(dir, "tombstones.jsonl");
    writeFileSync(ledger, "");
    await runScript("restore-verify.mjs", ["--dump", dump, "--scratch-url", urlFor(configuredUrl, scratch), "--tombstones", ledger, "--newest-dump", newest]);
    await restored.connect();
    assert.equal((await restored.query("SELECT count(*)::int AS n FROM client_errors")).rows[0].n, 300);
    assert.deepEqual((await restored.query("SELECT id FROM users")).rows, [{ id: kept }]);
    assert.equal((await restored.query("SELECT count(*)::int AS n FROM account_deletions")).rows[0].n, 99, "the next restore of an older dump would not know these");

    await live.query("DROP TABLE account_deletions");
    const before = path.join(dir, "before-the-table.dump.enc");
    await runScript("backup-encrypted.mjs", [before]);
    writeFileSync(ledger, JSON.stringify({ userId: kept, deletedAt: new Date().toISOString() }));
    await runScript("restore-verify.mjs", ["--dump", before, "--scratch-url", urlFor(configuredUrl, scratch), "--tombstones", ledger]);
    assert.deepEqual((await restored.query("SELECT id FROM users")).rows, []);
  } finally {
    await live.end().catch(() => {});
    await restored.end().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
    for (const name of [scratch, source]) await onMaintenance(configuredUrl, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  }
});
