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
import { getTableConfig, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import {
  schemaStatements,
  applySchema,
  columnsUnsafeToAdd,
  effectiveNotNull,
  resolveSchemaDdlTimeoutMs,
  type CatalogColumn,
  type CatalogIndex,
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

  // An unconditional unique index on email must never be declared — that
  // silently drops the "unverified accounts may share an address" property
  // this partial index exists to grant.
  assert.ok(
    !statements.some((s) => /users_email_lower_uq/.test(s)),
    "an unconditional email unique index must not be declared in shared/schema.ts"
  );
});

test("getUserByEmail's unconditional lookup has an index it can use (#894 review, finding 5)", () => {
  // The only other lower(email) index is the partial, verified-only one
  // above — which Postgres cannot use for a predicate that does not imply
  // "verified". getUserByEmail's `lower(email) = lower($1)` needs its own,
  // non-unique index.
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


/** The catalog a database holding exactly `list` would report, definitions included. */
type CatalogSets = {
  columns: Set<string>;
  indexes: Set<string>;
  tables: Set<string>;
  sequences: Set<string>;
  enumValues: Set<string>;
  enumTypes: Set<string>;
  invalidIndexes: Set<string>;
  columnDefinitions: Map<string, CatalogColumn>;
  indexDefinitions: Map<string, CatalogIndex>;
  constraints: Set<string>;
};

/**
 * `format_type`'s spelling of a type as the DDL writes it, hand-written
 * rather than imported from schemaDdl.ts: the fake catalog must describe a
 * database the way Postgres would, or a wrong spelling in the code under
 * test would agree with itself here and refuse a correct database at boot.
 * Every type whose spelling changes is listed, used by the baseline today
 * or not, so the first column of such a type is judged against Postgres'
 * spelling and not the declared one.
 */
function catalogType(declared: string): string {
  const translated: Record<string, string> = {
    serial: "integer",
    smallserial: "smallint",
    bigserial: "bigint",
    char: "character(1)",
    timetz: "time with time zone",
  };
  if (translated[declared]) return translated[declared];
  const varchar = /^varchar(\(\d+\))?$/.exec(declared);
  if (varchar) return `character varying${varchar[1] ?? ""}`;
  const char = /^char(\(\d+\))$/.exec(declared);
  if (char) return `character${char[1]}`;
  const timetz = /^timetz(\(\d+\))$/.exec(declared);
  if (timetz) return `time${timetz[1]} with time zone`;
  const naive = /^(timestamp|time)(\(\d+\))?$/.exec(declared);
  if (naive) return `${naive[1]}${naive[2] ?? ""} without time zone`;
  return declared;
}

function catalogOf(list: string[]): CatalogSets {
  const columns = new Set<string>();
  const indexes = new Set<string>();
  const tables = new Set<string>();
  const sequences = new Set<string>();
  const enumValues = new Set<string>();
  const enumTypes = new Set<string>();
  const columnDefinitions = new Map<string, CatalogColumn>();
  const indexDefinitions = new Map<string, CatalogIndex>();
  const constraints = new Set<string>();
  for (const s of list) {
    const table = /^CREATE TABLE IF NOT EXISTS "([^"]+)"/.exec(s)?.[1];
    if (table) {
      tables.add(table);
      for (const [, column, definition] of s.matchAll(/^ {2}"([^"]+)" (.*?),?$/gm)) {
        columns.add(`${table}.${column}`);
        // A declared type may itself contain spaces (`time with time zone`).
        const declaredType = /^(?:timestamp|time)(?:\(\d+\))? with time zone|\S+/.exec(definition)![0];
        columnDefinitions.set(`${table}.${column}`, {
          type: catalogType(declaredType),
          // A primary-key column reports attnotnull whether NOT NULL was written or not.
          notNull: /\bNOT NULL\b/.test(definition) || /\bPRIMARY KEY\b/.test(definition),
          hasDefault: /\bDEFAULT\b/.test(definition),
        });
        if (/\bPRIMARY KEY\b/.test(definition)) constraints.add(`p:${table}:${column}`);
        if (/\bUNIQUE\b/.test(definition)) constraints.add(`u:${table}:${column}`);
        const fk = /REFERENCES "([^"]+)"\("([^"]+)"\)(?: ON DELETE ([A-Z ]+?))?(?: ON UPDATE ([A-Z ]+?))?$/.exec(definition);
        if (fk) {
          constraints.add(
            `f:${table}.${column}->${fk[1]}.${fk[2]}:delete=${(fk[3] ?? "no action").toLowerCase()}` +
              `:update=${(fk[4] ?? "no action").toLowerCase()}`
          );
        }
      }
      for (const [, cols] of s.matchAll(/^ {2}PRIMARY KEY \(([^)]*)\)/gm)) {
        const pkColumns = [...cols.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
        constraints.add(`p:${table}:${pkColumns.join(",")}`);
        // Composite-key columns report attnotnull even declared without .notNull().
        for (const pkColumn of pkColumns) {
          const definition = columnDefinitions.get(`${table}.${pkColumn}`);
          if (definition) definition.notNull = true;
        }
      }
    }
    const idx = /^CREATE (UNIQUE )?INDEX CONCURRENTLY IF NOT EXISTS "([^"]+)" ON "([^"]+)"(?: USING "([^"]+)")? \((.*)\)( WHERE .*)?;$/.exec(s);
    if (idx) {
      const [, unique, name, onTable, method, terms, predicate] = idx;
      indexes.add(name!);
      const plain: string[] = [];
      let expression = false;
      // Split the term list on its top-level commas: a term that is one
      // quoted name is a plain column, anything else an expression.
      let depth = 0;
      let term = "";
      const split: string[] = [];
      for (const ch of terms!) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === "," && depth === 0) {
          split.push(term);
          term = "";
        } else term += ch;
      }
      split.push(term);
      for (const part of split) {
        const plainColumn = /^"([^"]+)"$/.exec(part.trim());
        if (plainColumn) plain.push(plainColumn[1]!);
        else expression = true;
      }
      indexDefinitions.set(name!, {
        table: onTable!,
        unique: Boolean(unique),
        method: method ?? "btree",
        columns: plain,
        expression,
        predicate: Boolean(predicate),
      });
    }
    const seq = /^CREATE SEQUENCE IF NOT EXISTS "([^"]+)"/.exec(s)?.[1];
    if (seq) sequences.add(seq);
    const enumType = /CREATE TYPE "([^"]+)" AS ENUM \(([^)]*)\)/.exec(s);
    if (enumType) {
      enumTypes.add(enumType[1]);
      for (const [, value] of enumType[2].matchAll(/'([^']*)'/g)) enumValues.add(`${enumType[1]}.${value}`);
    }
  }
  return {
    columns,
    indexes,
    tables,
    sequences,
    enumValues,
    enumTypes,
    invalidIndexes: new Set(),
    columnDefinitions,
    indexDefinitions,
    constraints,
  };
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

test("a definition that drifted from the baseline refuses, naming the drift", () => {
  const full = catalogOf(statements);
  const drifted = (change: (catalog: CatalogSets) => void) => {
    const catalog = catalogOf(statements);
    change(catalog);
    return () => schemaStatements(catalog);
  };
  assert.deepEqual(schemaStatements(full), [], "the undrifted catalog is refused");
  assert.throws(
    drifted((c) => c.columnDefinitions.set("users.friend_code", { type: "character varying(9)", notNull: true, hasDefault: false })),
    /column "users\.friend_code" is character varying\(9\).*baseline declares character varying\(6\)/
  );
  assert.throws(
    drifted((c) => c.columnDefinitions.set("users.email", { type: "text", notNull: true, hasDefault: false })),
    /column "users\.email" is text NOT NULL/
  );
  assert.throws(
    drifted((c) => c.columnDefinitions.set("users.is_admin", { type: "boolean", notNull: true, hasDefault: false })),
    /column "users\.is_admin" is boolean NOT NULL with no default/
  );
  assert.throws(
    drifted((c) =>
      c.indexDefinitions.set("users_email_lower_idx", {
        table: "users", unique: false, method: "btree", columns: ["email"], expression: false, predicate: false,
      })
    ),
    /index "users_email_lower_idx"/
  );
  assert.throws(
    drifted((c) => c.constraints.delete("u:users:username")),
    /missing unique constraint on "users" \("username"\)/
  );
  assert.throws(
    drifted((c) => c.constraints.delete("f:friends.user_id->users.id:delete=no action:update=no action")),
    /missing foreign key "friends"\."user_id"/
  );
});

test("the columns that cannot be added to a populated table are the baseline's, by name", () => {
  // A new NOT NULL column with no default belongs in this list only with a
  // backfill plan: adding it to a populated table fails at boot, so the
  // choice — a default, a nullable column, a backfill — is made here, in
  // CI, rather than discovered on a production deploy.
  assert.deepEqual(columnsUnsafeToAdd(), [
    "active_games.game_state",
    "active_games.room_id",
    "auth_tokens.expires_at",
    "auth_tokens.purpose",
    "auth_tokens.token_hash",
    "auth_tokens.user_id",
    "bug_reports.description",
    "bug_reports.user_id",
    "client_errors.fingerprint",
    "client_errors.message",
    "events.name",
    "friends.friend_user_id",
    "friends.user_id",
    "game_invites.invitee_id",
    "game_invites.inviter_id",
    "game_invites.room_id",
    "player_reports.reason",
    "player_reports.reported_username",
    "player_reports.reporter_id",
    "push_tokens.locale",
    "push_tokens.platform",
    "push_tokens.token",
    "push_tokens.user_id",
    "room_players.room_id",
    "room_players.seat_index",
    "room_players.user_id",
    "rooms.code",
    "rooms.host_user_id",
    "round_history.game_mode",
    "round_history.placement",
    "round_history.player_count",
    "round_history.points",
    "round_history.user_id",
    "round_replays.game_mode",
    "round_replays.room_id",
    "server_errors.level",
    "server_errors.message",
    "session.expire",
    "session.sess",
    "session.sid",
    "socket_ticket_nonces.expires_at",
    "socket_ticket_nonces.nonce",
    "user_achievements.achievement_id",
    "user_achievements.user_id",
    "user_blocks.blocked_id",
    "user_blocks.blocker_id",
    "user_ratings.rating",
    "user_ratings.season",
    "user_ratings.user_id",
    "user_stats.user_id",
    "users.friend_code",
    "users.password",
    "users.username",
  ]);
});

test("a composite primary-key column is NOT NULL whether declared so or not", () => {
  // Postgres makes every primary-key column NOT NULL: one declared without
  // .notNull() still reports attnotnull and still cannot be added to a
  // populated table, so both the drift check and columnsUnsafeToAdd read
  // effectiveNotNull rather than the declared flag alone. The baseline's
  // composite keys declare .notNull() today, which is why this is pinned on
  // a table of its own instead of through the pinned list above.
  const table = pgTable(
    "composite_pk_probe",
    {
      leftId: uuid("left_id"),
      rightId: uuid("right_id").notNull(),
      note: text("note"),
      singleId: uuid("single_id").primaryKey(),
    },
    (t) => [primaryKey({ columns: [t.leftId, t.rightId] })]
  );
  const cfg = getTableConfig(table);
  const byName = new Map(cfg.columns.map((col) => [col.name, col]));
  assert.equal(byName.get("left_id")!.notNull, false, "the probe must declare the gap it pins");
  assert.equal(effectiveNotNull(cfg, byName.get("left_id")!), true);
  assert.equal(effectiveNotNull(cfg, byName.get("right_id")!), true);
  assert.equal(effectiveNotNull(cfg, byName.get("single_id")!), true);
  assert.equal(effectiveNotNull(cfg, byName.get("note")!), false);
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
            ...[...catalog.constraints].map((name) => ({ kind: "constraint", name })),
          ].map((row) => ({
            ...row,
            definition:
              row.kind === "column"
                ? catalog.columnDefinitions.get(row.name)
                : row.kind === "index"
                  ? catalog.indexDefinitions.get(row.name)
                  : null,
          })),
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
