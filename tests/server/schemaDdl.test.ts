// tests/server/schemaDdl.test.ts — the boot-time baseline DDL must stay additive.
//
// `ensureSchema()` runs on every server start. There is no schema history —
// no version, ledger or snapshot — so its whole safety argument is that
// every statement it emits is idempotent and additive, and that a database
// already holding the baseline is left untouched: a statement that could
// drop, delete, retype or rename anything would silently destroy a live
// database on the next restart.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import {
  schemaStatements,
  applySchema,
  resolveSchemaDdlTimeoutMs,
  type SchemaCatalog,
} from "../../server/store/schemaDdl.ts";

const statements = schemaStatements();

test("every statement is idempotent", () => {
  for (const statement of statements) {
    const idempotent =
      /IF NOT EXISTS/i.test(statement) ||
      // CREATE TYPE has no IF NOT EXISTS, so enums are created inside a block
      // that swallows only duplicate_object.
      /EXCEPTION WHEN duplicate_object/i.test(statement);
    assert.ok(idempotent, `not idempotent, so a second boot would fail:\n${statement}`);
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
  for (const statement of statements) {
    for (const pattern of forbidden) {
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

test("the owner epochs come from one sequence the bootstrap creates before any table", () => {
  const created = statements.findIndex((s) => s === 'CREATE SEQUENCE IF NOT EXISTS "active_games_owner_epoch_seq" AS bigint;');
  assert.ok(created !== -1, "no statement creates the owner epoch sequence");
  assert.ok(created < statements.findIndex((s) => /^CREATE TABLE/.test(s)));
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
  // A name in lib/achievements.ts, not a row.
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

});


/** The catalog a database holding exactly `list` would report. */
type CatalogSets = { [K in keyof Required<SchemaCatalog>]: Set<string> };

function catalogOf(list: string[]): CatalogSets {
  const columns = new Set<string>();
  const indexes = new Set<string>();
  const tables = new Set<string>();
  const sequences = new Set<string>();
  const enumValues = new Set<string>();
  const enumTypes = new Set<string>();
  for (const s of list) {
    const table = /^CREATE TABLE IF NOT EXISTS "([^"]+)"/.exec(s)?.[1];
    if (table) {
      tables.add(table);
      for (const [, column] of s.matchAll(/^ {2}"([^"]+)"/gm)) columns.add(`${table}.${column}`);
    }
    const idx = /^CREATE (?:UNIQUE )?INDEX CONCURRENTLY IF NOT EXISTS "([^"]+)"/.exec(s)?.[1];
    if (idx) indexes.add(idx);
    const seq = /^CREATE SEQUENCE IF NOT EXISTS "([^"]+)"/.exec(s)?.[1];
    if (seq) sequences.add(seq);
    const enumType = /CREATE TYPE "([^"]+)" AS ENUM \(([^)]*)\)/.exec(s);
    if (enumType) {
      enumTypes.add(enumType[1]);
      for (const [, value] of enumType[2].matchAll(/'([^']*)'/g)) enumValues.add(`${enumType[1]}.${value}`);
    }
  }
  return { columns, indexes, tables, sequences, enumValues, enumTypes, invalidIndexes: new Set() };
}

test("what the catalog already holds is not created again", () => {
  const full = catalogOf(statements);
  assert.ok(full.tables.size > 0 && full.columns.size > 0 && full.indexes.size > 0);
  assert.deepEqual(schemaStatements(full), [], "a complete baseline emits no DDL, so the runtime role can boot");
  assert.deepEqual(schemaStatements({ columns: new Set(), indexes: new Set() }), statements);

  const missingIndex = schemaStatements({
    ...full,
    indexes: new Set([...full.indexes].filter((n) => n !== "IDX_session_expire")),
  });
  assert.equal(missingIndex.length, 1);
  assert.match(missingIndex[0], /CREATE INDEX CONCURRENTLY IF NOT EXISTS "IDX_session_expire"/);

  const lostColumn = [...full.columns].find((c) => c.startsWith("users."))!;
  const missingColumn = schemaStatements({
    ...full,
    columns: new Set([...full.columns].filter((c) => c !== lostColumn)),
  });
  assert.equal(missingColumn.length, 1);
  const [table, column] = lostColumn.split(".");
  assert.match(missingColumn[0], new RegExp(`^ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${column}" `));

  const lostValue = [...full.enumValues][0];
  const missingValue = schemaStatements({
    ...full,
    enumValues: new Set([...full.enumValues].filter((v) => v !== lostValue)),
  });
  assert.equal(missingValue.length, 1);
  assert.match(missingValue[0], /^ALTER TYPE "[^"]+" ADD VALUE IF NOT EXISTS /);
});

test("columns are added before the indexes that may target them", () => {
  const full = catalogOf(statements);
  const partial = schemaStatements({ ...full, columns: new Set(), indexes: new Set() });
  const lastAddColumn = partial.findLastIndex((s) => /ADD COLUMN/i.test(s));
  const firstIndex = partial.findIndex((s) => /CREATE (UNIQUE )?INDEX/i.test(s));
  assert.ok(lastAddColumn >= 0 && firstIndex >= 0);
  assert.ok(lastAddColumn < firstIndex, "an index on a newly added column would fail if the index ran first");
  // A fresh database needs no ADD COLUMN at all: CREATE TABLE carries them.
  assert.deepEqual(statements.filter((s) => /ADD COLUMN/.test(s)), []);
});

/** A fake database reporting `catalog`, recording every statement it is handed. */
function fakeDatabase(catalog: CatalogSets, refusals = 0) {
  const ran: string[] = [];
  let locksRefused = refusals;
  const db = {
    query: async (sql: string) => {
      ran.push(sql);
      if (/pg_try_advisory_lock/.test(sql)) return { rows: [{ locked: locksRefused-- <= 0 }] };
      if (/pg_index\b/.test(sql)) {
        return {
          rows: [
            ...[...catalog.columns].map((name) => ({ kind: "column", name })),
            ...[...catalog.indexes].map((name) => ({ kind: "index", name })),
            ...[...catalog.invalidIndexes].map((name) => ({ kind: "invalid_index", name })),
            ...[...catalog.tables].map((name) => ({ kind: "table", name })),
            ...[...catalog.sequences].map((name) => ({ kind: "sequence", name })),
            ...[...catalog.enumValues].map((name) => ({ kind: "enum_value", name })),
            ...[...catalog.enumTypes].map((name) => ({ kind: "enum_type", name })),
          ],
        };
      }
      return { rows: [] };
    },
  } as unknown as Pool;
  return { db, ran };
}

test("a complete baseline boots with no DDL, from one catalog read", async () => {
  const { db, ran } = fakeDatabase(catalogOf(statements));
  await applySchema(db);
  assert.equal(ran.filter((s) => /pg_index\b/.test(s)).length, 1);
  assert.deepEqual(ran.filter((s) => /^(CREATE|ALTER|DROP|DELETE) /.test(s)), []);
});

test("a fresh database gets the whole baseline, in order", async () => {
  const empty = catalogOf([]);
  const { db, ran } = fakeDatabase(empty);
  await applySchema(db);
  assert.deepEqual(ran.filter((s) => statements.includes(s)), statements);
});

test("the schema lock is polled, and held before the first look at the catalog", async () => {
  const { db, ran } = fakeDatabase(catalogOf(statements), 2);
  await applySchema(db);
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
  const concurrent = statements.filter((s) => /INDEX CONCURRENTLY/.test(s));
  assert.ok(concurrent.length > 10 && statements.length > concurrent.length, "the fake ran nothing to judge");
  assert.deepEqual(concurrent.filter((s) => ranUnder.get(s) !== "0"), []);
  assert.deepEqual(statements.filter((s) => !concurrent.includes(s) && ranUnder.get(s) !== "3s"), []);
});

test("an INVALID baseline index refuses the boot by name, before any DDL", async () => {
  const catalog = catalogOf(statements);
  catalog.indexes.delete("friends_accepted_uq");
  catalog.invalidIndexes.add("friends_accepted_uq");
  const { db, ran } = fakeDatabase(catalog);
  await assert.rejects(applySchema(db), (err: Error) => {
    assert.match(err.message, /INVALID index "friends_accepted_uq"/);
    assert.match(err.message, /DROP INDEX CONCURRENTLY/, "the message has to name the fix");
    return true;
  });
  assert.deepEqual(ran.filter((s) => /^(CREATE|ALTER|DROP|DELETE) /.test(s)), []);
});

test("DDL denied for the runtime role names the migrator step", async () => {
  const denied = {
    query: async (sql: string) => {
      if (/pg_try_advisory_lock/.test(sql)) return { rows: [{ locked: true }] };
      if (/pg_index\b/.test(sql)) return { rows: [] };
      throw Object.assign(new Error("permission denied for schema public"), { code: "42501" });
    },
  } as unknown as Pool;
  await assert.rejects(applySchema(denied), /migrator role; the runtime role can only boot/);
});

test("boot DDL that cannot finish inside its budget fails with the way out named", async () => {
  const contended = {
    query: async (sql: string) =>
      /pg_try_advisory_lock/.test(sql) ? { rows: [{ locked: false }] } : { rows: [] },
  } as unknown as Pool;
  await assert.rejects(applySchema(contended, { timeoutMs: 250 }), (err: Error) => {
    assert.match(err.message, /timed out/i);
    assert.match(err.message, /MURLAN_SCHEMA_DDL_TIMEOUT_MS/);
    assert.match(err.message, /pre-create/i, "a big index build is the expected cause, so its procedure is named");
    return true;
  });
});

test("the boot DDL budget is five minutes by default, a positive integer or refused where it is read", () => {
  assert.equal(resolveSchemaDdlTimeoutMs(undefined), 300_000);
  assert.equal(resolveSchemaDdlTimeoutMs(""), 300_000);
  assert.equal(resolveSchemaDdlTimeoutMs("  "), 300_000);
  assert.equal(resolveSchemaDdlTimeoutMs("45000"), 45_000);
  for (const raw of ["soon", "0", "-5", "1.5"]) {
    assert.throws(() => resolveSchemaDdlTimeoutMs(raw), /MURLAN_SCHEMA_DDL_TIMEOUT_MS/);
  }
});

test("the boot DDL budget has a floor no configuration can go under", () => {
  // A sub-second budget cannot read the catalog, let alone apply the
  // baseline; accepting it would fail every deploy with a timeout that reads
  // like a big index build. It is refused where it is read, naming the floor.
  for (const raw of ["1", "999", "4999"]) {
    assert.throws(() => resolveSchemaDdlTimeoutMs(raw), /MURLAN_SCHEMA_DDL_TIMEOUT_MS.*5000/, raw);
  }
  assert.equal(resolveSchemaDdlTimeoutMs("5000"), 5_000);
  // And a ceiling at what `statement_timeout` can hold, past which the SET
  // itself is refused by Postgres mid-boot.
  assert.throws(() => resolveSchemaDdlTimeoutMs("2147483648"), /MURLAN_SCHEMA_DDL_TIMEOUT_MS/);
  assert.equal(resolveSchemaDdlTimeoutMs("2147483647"), 2_147_483_647);
});
