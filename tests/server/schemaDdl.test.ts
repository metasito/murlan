// tests/server/schemaDdl.test.ts — the boot-time schema DDL must stay additive.
//
// `ensureSchema()` runs on every server start, against databases that may
// already hold data. Its whole safety argument is that every statement it
// emits is idempotent and additive: a statement that could drop, retype or
// rename anything would silently destroy a live database on the next restart.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { schemaStatements, assertRenamesApplied, applySchema, RETIRED_TABLES } from "../../server/store/schemaDdl.ts";

const statements = schemaStatements();

/** The one drop allowed: a listed retired table, by that exact statement and nothing more. */
const retiredDrops = new Set<string>(RETIRED_TABLES.map((t) => `DROP TABLE IF EXISTS "${t}";`));

/**
 * The one statement shape allowed to delete: the dedupe that clears the way
 * for a unique index added over live rows, without which `CREATE UNIQUE INDEX`
 * fails and the server does not start.
 *
 * The exemption is earned, not declared, and what earns it is the
 * correspondence — the delete must carry the *same* key and the same filter as
 * the index standing immediately behind it, and must spare the first row of
 * each group. Those two are what make it delete only what that index rejects
 * and nothing at all on a second run. A delete failing either is judged by the
 * guards below like any other.
 */
function dedupeTableFor(list: string[], index: number): string | undefined {
  const statement = list[index] ?? "";
  if (!/^DELETE FROM /.test(statement)) return undefined;
  const guarded =
    /^CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "[^"]+" ON ("[^"]+")(?: USING "[^"]+")? \((.*)\)(?: WHERE (.*))?;$/.exec(
      list[index + 1] ?? ""
    );
  if (!guarded) return undefined;
  const [, table, key, predicate] = guarded;
  if (!statement.startsWith(`DELETE FROM ${table} `)) return undefined;
  if (!statement.includes(`PARTITION BY ${key} `)) return undefined;
  if (predicate && !statement.includes(predicate)) return undefined;
  if (!statement.includes(`"d"."dup" > 1`)) return undefined;
  return table;
}

test("a delete is exempt only for the rows its own index rejects", () => {
  const index = `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "friends_accepted_uq" ON "friends" ("user_id", "friend_user_id") WHERE "status" = 'accepted';`;
  const dedupe = (key: string, keep: string) =>
    `DELETE FROM "friends" WHERE "ctid" IN (SELECT "ctid" FROM (SELECT "ctid", row_number() ` +
    `OVER (PARTITION BY ${key} ORDER BY "ctid") AS "dup" FROM "friends" ` +
    `WHERE ("status" = 'accepted')) AS "d" WHERE ${keep});`;
  assert.equal(
    dedupeTableFor([dedupe(`"user_id", "friend_user_id"`, `"d"."dup" > 1`), index], 0),
    '"friends"'
  );
  // Grouping by anything but the index's key deletes rows it would have allowed.
  assert.equal(dedupeTableFor([dedupe(`"id"`, `"d"."dup" > 1`), index], 0), undefined);
  // Sparing nobody empties the group the index only wanted thinned.
  assert.equal(
    dedupeTableFor([dedupe(`"user_id", "friend_user_id"`, `"d"."dup" >= 1`), index], 0),
    undefined
  );
});

/**
 * The one statement shape allowed to drop: an index the catalog reported INVALID, which
 * `IF NOT EXISTS` would otherwise keep as it is, rebuilt under the same name right after (past
 * its dedupe, if it has one).
 */
function rebuiltIndexFor(list: string[], index: number): string | undefined {
  const dropped = /^DROP INDEX CONCURRENTLY IF EXISTS ("[^"]+");$/.exec(list[index] ?? "")?.[1];
  if (!dropped) return undefined;
  const rebuilt = list
    .slice(index + 1, index + 3)
    .some((s) => new RegExp(`^CREATE (UNIQUE )?INDEX CONCURRENTLY IF NOT EXISTS ${dropped} `).test(s));
  return rebuilt ? dropped : undefined;
}

const invalid = new Set(["friends_accepted_uq", "client_errors_occurred_idx"]);
const booted = catalogOf(statements);
const rebuilding = schemaStatements({
  columns: booted.columns,
  indexes: new Set([...booted.indexes].filter((name) => !invalid.has(name))),
  invalidIndexes: invalid,
});
const rebuildingFromEmpty = schemaStatements({ columns: new Set(), indexes: new Set(), invalidIndexes: invalid });

test("an INVALID index is dropped right before it is built again, and nothing else is", () => {
  assert.equal(rebuiltIndexFor([`DROP INDEX CONCURRENTLY IF EXISTS "x";`, `CREATE INDEX CONCURRENTLY IF NOT EXISTS "y" ON "t" ("c");`], 0), undefined);
  for (const list of [rebuilding, rebuildingFromEmpty]) {
    const dropped = list.flatMap((_, i) => rebuiltIndexFor(list, i) ?? []);
    assert.deepEqual(dropped.sort(), ['"client_errors_occurred_idx"', '"friends_accepted_uq"']);
    assert.deepEqual(list.filter((s) => /^DROP INDEX/.test(s)).length, 2);
  }
  assert.deepEqual(
    rebuilding.filter((s) => /INDEX/.test(s)).map((s) => s.split(" (")[0]),
    [
      `DROP INDEX CONCURRENTLY IF EXISTS "client_errors_occurred_idx";`,
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS "client_errors_occurred_idx" ON "client_errors"`,
      `DROP INDEX CONCURRENTLY IF EXISTS "friends_accepted_uq";`,
      `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "friends_accepted_uq" ON "friends"`,
    ]
  );
  assert.ok(dedupeTableFor(rebuilding, rebuilding.findIndex((s) => /^CREATE UNIQUE INDEX .*friends_accepted_uq/.test(s)) - 1));
});

test("every statement is idempotent", () => {
  for (const [i, statement] of statements.entries()) {
    const idempotent =
      /IF NOT EXISTS/i.test(statement) ||
      // CREATE TYPE has no IF NOT EXISTS, so enums are created inside a block
      // that swallows only duplicate_object.
      /EXCEPTION WHEN duplicate_object/i.test(statement) ||
      // A dedupe's second run finds nothing, because the index it precedes
      // forbids exactly what it deletes.
      dedupeTableFor(statements, i) !== undefined ||
      rebuiltIndexFor(statements, i) !== undefined ||
      retiredDrops.has(statement);
    assert.ok(
      idempotent,
      `not idempotent, so a second boot would fail:\n${statement}`
    );
  }
});

test("no statement can destroy or rewrite existing data", () => {
  // `ON DELETE CASCADE` is a foreign key's behaviour, not a statement that
  // destroys anything, so these match the destructive verbs specifically.
  const forbidden = [
    /\bDROP\s+(TABLE|COLUMN|TYPE|INDEX|CONSTRAINT|SCHEMA|DEFAULT|NOT\s+NULL)\b/i,
    /\bTRUNCATE\b/i,
    /\bDELETE\s+FROM\b/i,
    /\bRENAME\b/i,
    /\bALTER\s+COLUMN\b/i,
  ];
  for (const list of [statements, rebuilding, rebuildingFromEmpty]) for (const [i, statement] of list.entries()) {
    const dedupe = dedupeTableFor(list, i);
    const rebuilt = rebuiltIndexFor(list, i);
    for (const pattern of forbidden) {
      if (dedupe && pattern.source.includes("DELETE")) continue;
      if (rebuilt && pattern.source.includes("DROP")) continue;
      if (retiredDrops.has(statement) && pattern.source.includes("DROP")) continue;
      assert.doesNotMatch(
        statement,
        pattern,
        `ensureSchema() must never emit this — destructive changes stay \`drizzle-kit push\`'s job:\n${statement}`
      );
    }
  }
});

test("the session table is part of the bootstrap", () => {
  // The reported bug: nothing created it, so `drizzle-kit push` (which
  // excludes it) and connect-pg-simple (createTableIfMissing: false) both
  // left a fresh database unable to log anyone in.
  assert.ok(
    statements.some((s) => /CREATE TABLE IF NOT EXISTS "session"/i.test(s)),
    "the session table must be created at boot"
  );
  assert.ok(
    statements.some((s) => /IDX_session_expire/i.test(s)),
    "connect-pg-simple's expiry index must be created at boot"
  );
});

test("boot drops the retired socket adapter's spill table, and only tables the schema no longer declares", () => {
  assert.ok(RETIRED_TABLES.includes("socket_io_attachments"), "its rows hold live cookies and tickets");
  const drops = statements.filter((s) => /\bDROP\s+TABLE\b/i.test(s));
  assert.deepEqual(drops, [...retiredDrops], "every listed table is dropped, and nothing else is");
  for (const table of RETIRED_TABLES) {
    assert.ok(!statements.some((s) => s.includes(`CREATE TABLE IF NOT EXISTS "${table}"`)), `${table} is still created`);
  }
});

test("the owner epochs come from one sequence the bootstrap creates before any table", () => {
  const created = statements.findIndex((s) => s === 'CREATE SEQUENCE IF NOT EXISTS "active_games_owner_epoch_seq" AS bigint;');
  assert.ok(created !== -1, "no statement creates the owner epoch sequence");
  assert.ok(created < statements.findIndex((s) => /^CREATE TABLE/.test(s)));
});

test("columns are added before the indexes that may target them", () => {
  const lastAddColumn = statements.findLastIndex((s) => /ADD COLUMN/i.test(s));
  const firstIndex = statements.findIndex((s) => /CREATE (UNIQUE )?INDEX/i.test(s));
  assert.ok(lastAddColumn >= 0, "expected ADD COLUMN statements");
  assert.ok(firstIndex >= 0, "expected CREATE INDEX statements");
  assert.ok(
    lastAddColumn < firstIndex,
    "an index on a newly added column would fail if the index ran first"
  );
});

test("the replay ownership predicate has an index it can use", () => {
  // Both readers of round_replays filter on `player_ids @> '["<uid>"]'`
  // (server/game/replays.ts, server/http/deleteAccount.ts). Containment is not a btree
  // predicate, so the access method has to survive into the DDL — an index
  // created under the same name as a btree would be dead weight the planner
  // never touches.
  const statement = statements.find((s) => /round_replays_player_ids_idx/.test(s));
  assert.ok(statement, "no index on round_replays.player_ids");
  assert.match(statement, /USING "gin" \("player_ids"\)/);
});

test("the email uniqueness index is partial, not unconditional (#897)", () => {
  // An unverified email is a claim, not a possession — any number of
  // accounts may share one unverified, so the constraint has to name the
  // condition rather than the bare column, or two such accounts could never
  // both be created.
  const create = statements.find((s) => /users_email_verified_lower_uq/.test(s));
  assert.ok(create, "no users_email_verified_lower_uq statement");
  assert.match(create, /ON "users" \(\(lower\("email"\)\)\)/);
  assert.match(create, /WHERE "email_verified_at" is not null;$/);

  // The index this one replaces must never come back unconditional — that
  // silently drops the "unverified accounts may share an address" property
  // this partial index exists to grant.
  assert.ok(
    !statements.some((s) => /users_email_lower_uq/.test(s)),
    "the old unconditional email index must not be re-declared in shared/schema.ts " +
      "(dropping it from a database that already has it is docs/DEPLOY-RUNBOOK.md's job, not this module's)"
  );
});

test("getUserByEmail's unconditional lookup has an index it can use (#894 review, finding 5)", () => {
  // Once docs/DEPLOY-RUNBOOK.md's step drops the old unconditional unique
  // index, the only other lower(email) index is the partial, verified-only
  // one above — which Postgres cannot use for a predicate that does not
  // imply "verified". getUserByEmail's `lower(email) = lower($1)` needs its
  // own, non-unique index.
  const create = statements.find((s) => /"users_email_lower_idx"/.test(s));
  assert.ok(create, "no users_email_lower_idx statement");
  assert.match(create, /^CREATE INDEX/);
  assert.match(create, /ON "users" \(\(lower\("email"\)\)\)/);
});

/** `table.column` to the rest of its line in CREATE TABLE. */
function declaredColumns(): Map<string, string> {
  const columns = new Map<string, string>();
  for (const s of statements) {
    const table = /^CREATE TABLE IF NOT EXISTS "([^"]+)"/.exec(s)?.[1];
    if (!table || table === "session") continue;
    for (const [, column, definition] of s.matchAll(/^ {2}"([^"]+)" (.*?),?$/gm)) columns.set(`${table}.${column}`, definition);
  }
  return columns;
}

test("every id and foreign key is a uuid", () => {
  const columns = declaredColumns();
  // A name in lib/game/achievements.ts, not a row.
  columns.delete("user_achievements.achievement_id");
  const ids = [...columns].filter(([name, definition]) => /\.id$|_id$/.test(name) || /REFERENCES/.test(definition));
  assert.ok(ids.length > 30, `read only ${ids.length} id columns`);
  assert.deepEqual(ids.filter(([, definition]) => !/^uuid\b/.test(definition)), []);
});

test("only a table that grows by appending takes the time-ordered default, which discloses when a row was made", () => {
  const byDefault = (generator: string) =>
    [...declaredColumns()].filter(([, definition]) => definition.includes(`DEFAULT ${generator}()`)).map(([name]) => name).sort();
  assert.deepEqual(byDefault("uuidv7"), [
    "auth_tokens.id",
    "bug_reports.id",
    "client_errors.id",
    "events.id",
    "game_invites.id",
    "room_players.id",
    "round_history.id",
    "round_replays.id",
    "server_errors.id",
  ]);
  assert.deepEqual(byDefault("gen_random_uuid"), ["friends.id", "player_reports.id", "rooms.id", "users.id"]);
});

test("events and auth_tokens have an index the retention sweep can use", () => {
  // Both predicates (events.occurredAt, auth_tokens.expiresAt) had no index
  // before #895 — server/game/retention.ts's scheduled DELETE would otherwise be
  // the same full-table seq scan the write-path prune was.
  assert.ok(
    statements.some((s) => /"events_name_occurred_idx"/.test(s) && /ON "events" \("name", "occurred_at"\)/.test(s)),
    "events.occurred_at needs an index for the retention sweep"
  );
  assert.ok(
    statements.some(
      (s) => /"auth_tokens_expires_idx"/.test(s) && /ON "auth_tokens" \("expires_at"\)/.test(s)
    ),
    "auth_tokens.expires_at needs an index for the retention sweep"
  );
});

test("a table is created before anything references it", () => {
  const createdAt = new Map<string, number>();
  statements.forEach((s, i) => {
    const m = /CREATE TABLE IF NOT EXISTS "([^"]+)"/i.exec(s);
    if (m) createdAt.set(m[1], i);
  });
  statements.forEach((s, i) => {
    for (const m of s.matchAll(/REFERENCES "([^"]+)"/gi)) {
      const target = m[1];
      const created = createdAt.get(target);
      assert.ok(created !== undefined, `unknown REFERENCES target "${target}"`);
      assert.ok(
        created <= i,
        `"${target}" is referenced at statement ${i} but created at ${created}`
      );
    }
  });
});

// The other half of "additive only": the changes it refuses to make still have
// to happen, and the database it cannot make them to must not be served.
test("boot refuses a database still holding a renamed column", async () => {
  const asked: { sql: string; params: unknown }[] = [];
  const legacy = {
    query: async (sql: string, params: unknown) => {
      asked.push({ sql, params });
      return { rows: [{ "?column?": 1 }] };
    },
  } as unknown as Pick<Pool, "query">;
  await assert.rejects(assertRenamesApplied(legacy), (err: Error) => {
    assert.match(err.message, /room_code/);
    assert.match(err.message, /room_id/);
    assert.match(err.message, /db:push/, "the message has to name the fix");
    return true;
  });

  assert.deepEqual(
    asked.map((q) => q.params),
    [["active_games", "room_code"]],
    "the guard stops at the first column it finds, and asks about a real rename"
  );
  assert.match(asked[0].sql, /information_schema\.columns/);
  assert.match(asked[0].sql, /table_name = \$1 AND column_name = \$2/);
});

test("every renamed column is asked about, not just the first", async () => {
  const asked: string[][] = [];
  const current = {
    query: async (_sql: string, params: string[]) => {
      asked.push(params);
      return { rows: [] };
    },
  } as unknown as Pick<Pool, "query">;
  await assertRenamesApplied(current);

  assert.deepEqual(asked, [
    ["active_games", "room_code"],
    ["round_replays", "room_code"],
    ["user_stats", "games_played"],
    ["user_stats", "games_won"],
    ["user_ratings", "games"],
    ["match_history"],
    ["match_replays"],
  ]);
});

test("boot refuses a database still holding a renamed table", async () => {
  const legacy = {
    query: async (sql: string) => ({ rows: /information_schema\.tables/.test(sql) ? [{ "?column?": 1 }] : [] }),
  } as unknown as Pick<Pool, "query">;
  await assert.rejects(assertRenamesApplied(legacy), /table "match_history" is now "round_history".*db:push/);
});

test("boot proceeds once the rename has been applied", async () => {
  const current = { query: async () => ({ rows: [] }) } as unknown as Pick<Pool, "query">;
  await assertRenamesApplied(current);
});

test("the friends uniqueness indexes forbid every duplicate add/accept can race into (#959)", () => {
  const accepted = statements.findIndex((s) => /friends_accepted_uq/.test(s));
  assert.ok(accepted >= 0, "no friends_accepted_uq statement");
  // Deliberately *not* symmetric: an accepted friendship is stored as one row
  // per direction, so both directions of a pair have to be able to exist.
  assert.match(statements[accepted], /ON "friends" \("user_id", "friend_user_id"\)/);
  assert.match(statements[accepted], /WHERE "status" = 'accepted';$/);

  const pending = statements.findIndex((s) => /friends_pending_pair_uq/.test(s));
  assert.ok(pending >= 0, "no friends_pending_pair_uq statement");
  // Symmetric, so a repeated request and a crossed pair are the same row to it:
  // A→B and B→A cannot both be pending.
  assert.match(
    statements[pending],
    /\(\(least\("user_id", "friend_user_id"\)\), \(greatest\("user_id", "friend_user_id"\)\)\)/
  );
  assert.match(statements[pending], /WHERE "status" = 'pending';$/);

  // Each is added over a table that may already hold what it forbids, and a
  // failed CREATE UNIQUE INDEX at boot is a server that does not start.
  for (const at of [accepted, pending]) {
    assert.equal(
      dedupeTableFor(statements, at - 1),
      '"friends"',
      `${statements[at]}\nis not preceded by a dedupe that lets it succeed against live rows`
    );
  }
});

test("boot deletes on its own authority only where this list says it may", () => {
  // The shape check above cannot tell a table whose duplicates are meaningless
  // from one whose duplicates are two people's accounts — it would exempt a
  // dedupe on "users" as readily. Naming them is what makes widening the
  // permission an edit somebody has to come here and make.
  const cleared = statements.flatMap((s, i) =>
    dedupeTableFor(statements, i)
      ? [/CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ("[^"]+")/.exec(statements[i + 1])?.[1] ?? statements[i + 1]]
      : []
  );
  assert.deepEqual(cleared.sort(), [`"friends_accepted_uq"`, `"friends_pending_pair_uq"`]);
});

function catalogOf(list: string[]) {
  const columns = new Set<string>();
  const indexes = new Set<string>();
  for (const s of list) {
    const col = /^ALTER TABLE "([^"]+)" ADD COLUMN IF NOT EXISTS "([^"]+)"/.exec(s);
    if (col) columns.add(`${col[1]}.${col[2]}`);
    const idx = /^CREATE (?:UNIQUE )?INDEX CONCURRENTLY IF NOT EXISTS "([^"]+)"/.exec(s);
    if (idx) indexes.add(idx[1]);
  }
  return { columns, indexes };
}

test("what the catalog already holds is not altered again", () => {
  const full = catalogOf(statements);
  assert.ok(full.columns.size > 0 && full.indexes.size > 0);
  const again = schemaStatements(full);
  assert.deepEqual(again.filter((s) => /ADD COLUMN/.test(s)), []);
  assert.deepEqual(again.filter((s) => /INDEX/.test(s)), []);
  assert.deepEqual(again.filter((s) => /^DELETE /.test(s)), [], "a dedupe runs only before an index it clears the way for");
  assert.ok(again.some((s) => /^CREATE TABLE IF NOT EXISTS/.test(s)), "tables and enums are still ensured");

  const [someIndex] = [...full.indexes].filter((n) => /friends_accepted_uq/.test(n));
  const partial = schemaStatements({ columns: full.columns, indexes: new Set([...full.indexes].filter((n) => n !== someIndex)) });
  const at = partial.findIndex((s) => s.includes(`"${someIndex}"`));
  assert.ok(at > 0, "a missing index is still created");
  assert.equal(dedupeTableFor(partial, at - 1), '"friends"', "and still preceded by its dedupe");
  assert.deepEqual(schemaStatements({ columns: new Set(), indexes: new Set() }), statements);
});

test("a second boot emits no ADD COLUMN, from one catalog read", async () => {
  const full = catalogOf(statements);
  const ran: string[] = [];
  const booted = {
    query: async (sql: string) => {
      ran.push(sql);
      if (/pg_try_advisory_lock/.test(sql)) return { rows: [{ locked: true }] };
      if (/pg_index\b/.test(sql)) {
        return {
          rows: [
            ...[...full.columns].map((c) => ({ kind: "column", name: c })),
            ...[...full.indexes].map((i) => ({ kind: "index", name: i })),
          ],
        };
      }
      return { rows: [] };
    },
  } as unknown as Pool;
  await applySchema(booted);
  assert.equal(ran.filter((s) => /pg_index\b/.test(s)).length, 1);
  assert.deepEqual(ran.filter((s) => /ADD COLUMN/.test(s)), []);
});

test("the schema lock is polled, and held before the first look at the catalog", async () => {
  const ran: string[] = [];
  let refusals = 2;
  const contended = {
    query: async (sql: string) => {
      ran.push(sql);
      if (/advisory_lock/.test(sql)) return { rows: [{ locked: refusals-- <= 0 }] };
      return { rows: [] };
    },
  } as unknown as Pool;
  await applySchema(contended);
  const locks = ran.filter((s) => /advisory_lock/.test(s));
  assert.equal(locks.length, 3, "a refused lock was not asked for again");
  // A backend blocked in pg_advisory_lock holds a snapshot that CREATE INDEX CONCURRENTLY waits on.
  assert.ok(locks.every((s) => /pg_try_advisory_lock\(/.test(s)), locks.join("\n"));
  assert.deepEqual(ran.slice(0, 3), locks);
});

test("a concurrent index build waits without lock_timeout, and nothing else does", async () => {
  let lockTimeout = "3s";
  const ranUnder = new Map<string, string>();
  const fresh = {
    query: async (sql: string) => {
      if (/pg_try_advisory_lock/.test(sql)) return { rows: [{ locked: true }] };
      if (sql === "SET lock_timeout = 0") lockTimeout = "0";
      else if (sql === "RESET lock_timeout") lockTimeout = "3s";
      else ranUnder.set(sql, lockTimeout);
      return { rows: [] };
    },
  } as unknown as Pool;
  await applySchema(fresh);
  const ddl = statements.filter((s) => !/^DELETE /.test(s));
  const concurrent = ddl.filter((s) => /INDEX CONCURRENTLY/.test(s));
  assert.ok(concurrent.length > 10 && ddl.length > concurrent.length, "the fake ran nothing to judge");
  assert.deepEqual(concurrent.filter((s) => ranUnder.get(s) !== "0"), []);
  assert.deepEqual(ddl.filter((s) => !concurrent.includes(s) && ranUnder.get(s) !== "3s"), []);
});
