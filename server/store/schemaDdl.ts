/**
 * Derives the database's DDL from `shared/schema.ts` and applies it at boot.
 *
 * Every statement is idempotent, so `ensureSchema()` runs on every start: a
 * fresh database gets the whole schema, an existing one gets only what it is
 * missing, and nothing is ever dropped, retyped or renamed. That is the whole
 * contract — a change that removes a column, narrows a type or renames
 * anything is still `drizzle-kit push`'s job, and this module will not do it.
 *
 * The `session` table is included here because nothing else can create it:
 * `drizzle.config.ts` excludes it from push, and `server/http/session.ts` runs
 * connect-pg-simple with `createTableIfMissing: false`.
 */
import type { Client, Pool } from "pg";
import { Column, is, SQL, StringChunk } from "drizzle-orm";
import { getTableConfig, isPgSequence, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../../shared/schema.ts";
import { logger } from "../shared/logger.ts";
import { createClient } from "./pool.ts";
import { now } from "../http/clock.ts";

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function sqlStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Renders a column's DEFAULT clause (or undefined if it has none). Handles
 * the two shapes `shared/schema.ts` actually uses: a raw SQL default (e.g.
 * `sql\`gen_random_uuid()\``, `.defaultNow()`) and a plain JS literal
 * (string/number/boolean/plain object|array, the last rendered as `jsonb`).
 * Throws on anything else (a client-side `$defaultFn`, a parameterized SQL
 * default) rather than silently emitting DDL that doesn't match the schema.
 */
function formatDefaultClause(
  col: { name: string; hasDefault: boolean; default: unknown },
  tableName: string
): string | undefined {
  if (!col.hasDefault) return undefined;
  if (col.default === undefined) {
    throw new Error(
      `schemaStatements: column "${tableName}.${col.name}" has a client-side ` +
        `default (e.g. $defaultFn) with no DB-side default, which can't be ` +
        `expressed as DDL — update schemaStatements() in server/store/schemaDdl.ts.`
    );
  }
  if (is(col.default, SQL)) {
    const chunks = (col.default as SQL).queryChunks;
    const text = chunks
      .map((chunk) => {
        if (!is(chunk, StringChunk)) {
          throw new Error(
            `schemaStatements: column "${tableName}.${col.name}" has a ` +
              `parameterized SQL default, which is not supported — update ` +
              `schemaStatements() in server/store/schemaDdl.ts.`
          );
        }
        return chunk.value.join("");
      })
      .join("");
    return `DEFAULT ${text}`;
  }
  const value = col.default;
  if (typeof value === "string") return `DEFAULT ${sqlStringLiteral(value)}`;
  if (typeof value === "boolean" || typeof value === "number") return `DEFAULT ${value}`;
  if (typeof value === "object" && value !== null) {
    return `DEFAULT ${sqlStringLiteral(JSON.stringify(value))}::jsonb`;
  }
  throw new Error(
    `schemaStatements: column "${tableName}.${col.name}" has a default of an ` +
      `unsupported type (${typeof value}) — update schemaStatements() in ` +
      `server/store/schemaDdl.ts.`
  );
}

/**
 * Renders a `SQL` fragment's literal text and column references, e.g.
 * `sql\`lower(${users.username})\`` as `lower("username")`. Only those two
 * chunk shapes — a bound parameter cannot appear in an index definition and
 * throws, as it does in a default clause. Shared by an index's own term and
 * a partial index's `WHERE` condition, which are the same kind of fragment.
 */
function renderSqlExpression(expr: SQL, contextName: string, tableName: string): string {
  return expr.queryChunks
    .map((chunk) => {
      if (is(chunk, StringChunk)) return chunk.value.join("");
      if (is(chunk, Column)) return quoteIdent(chunk.name);
      throw new Error(
        `schemaStatements: ${contextName} on table "${tableName}" references ` +
          `a parameterized expression, which is not supported — update ` +
          `schemaStatements() in server/store/schemaDdl.ts.`
      );
    })
    .join("");
}

/**
 * Renders an expression index's term, e.g. `sql\`lower(${users.username})\`` as
 * `(lower("username"))`.
 */
function indexExpression(expr: SQL, indexName: string, tableName: string): string {
  return `(${renderSqlExpression(expr, `index "${indexName}"`, tableName)})`;
}

type TableConfig = ReturnType<typeof getTableConfig>;
type ForeignKeyRef = { table: string; column: string; onDelete: string | undefined };

function foreignKeysByColumn(cfg: TableConfig): Map<string, ForeignKeyRef> {
  const map = new Map<string, ForeignKeyRef>();
  for (const fk of cfg.foreignKeys) {
    const ref = fk.reference();
    const [column] = ref.columns;
    const [foreignColumn] = ref.foreignColumns;
    if (ref.columns.length !== 1 || !column || !foreignColumn) {
      throw new Error(
        `schemaStatements: table "${cfg.name}" has a composite foreign key, ` +
          `which is not supported — update schemaStatements() in server/store/schemaDdl.ts.`
      );
    }
    const foreignCfg = getTableConfig(ref.foreignTable);
    map.set(column.name, {
      table: foreignCfg.name,
      column: foreignColumn.name,
      onDelete: fk.onDelete,
    });
  }
  return map;
}

/**
 * The column's definition as it appears in `CREATE TABLE`, and — with
 * `includePrimaryKey: false` — in `ADD COLUMN`. A column added to a table that
 * already exists is by definition not that table's primary key, so dropping
 * the clause there is exact rather than approximate.
 */
function columnDefinition(
  col: TableConfig["columns"][number],
  cfg: TableConfig,
  fkByColumn: Map<string, ForeignKeyRef>,
  includePrimaryKey: boolean
): string {
  const sqlType = col.getSQLType();
  const parts = [quoteIdent(col.name), sqlType];
  if (col.notNull) parts.push("NOT NULL");
  const defaultClause = formatDefaultClause(col, cfg.name);
  if (defaultClause) parts.push(defaultClause);
  if (col.primary && includePrimaryKey) parts.push("PRIMARY KEY");
  if (col.isUnique) parts.push("UNIQUE");
  const fk = fkByColumn.get(col.name);
  if (fk) {
    let clause = `REFERENCES ${quoteIdent(fk.table)}(${quoteIdent(fk.column)})`;
    if (fk.onDelete && fk.onDelete !== "no action") {
      clause += ` ON DELETE ${fk.onDelete.toUpperCase()}`;
    }
    parts.push(clause);
  }
  return parts.join(" ");
}

function assertSupported(configs: { cfg: TableConfig }[]): void {
  for (const { cfg } of configs) {
    if (cfg.checks.length > 0) {
      throw new Error(
        `schemaStatements: table "${cfg.name}" has CHECK constraints, which ` +
          `are not supported — update schemaStatements() in server/store/schemaDdl.ts.`
      );
    }
    if (cfg.uniqueConstraints.length > 0) {
      throw new Error(
        `schemaStatements: table "${cfg.name}" has table-level unique ` +
          `constraints, which are not supported — update schemaStatements() ` +
          `in server/store/schemaDdl.ts.`
      );
    }
    if (cfg.policies.length > 0 || cfg.enableRLS) {
      throw new Error(
        `schemaStatements: table "${cfg.name}" uses row-level security, ` +
          `which is not supported — update schemaStatements() in server/store/schemaDdl.ts.`
      );
    }
    if (cfg.schema !== undefined) {
      throw new Error(
        `schemaStatements: table "${cfg.name}" declares a non-default ` +
          `Postgres schema, which is not supported — update schemaStatements() ` +
          `in server/store/schemaDdl.ts.`
      );
    }
  }
}

/** Enum types, deduped by Postgres type name, with their declared values. */
function collectEnums(configs: { cfg: TableConfig }[]): Map<string, readonly string[]> {
  const enums = new Map<string, readonly string[]>();
  for (const { cfg } of configs) {
    for (const col of cfg.columns) {
      if (col.columnType !== "PgEnumColumn") continue;
      const enumName = col.getSQLType();
      const values = col.enumValues;
      if (!values) {
        throw new Error(
          `schemaStatements: enum column "${cfg.name}.${col.name}" has no ` +
            `enumValues — update schemaStatements() in server/store/schemaDdl.ts.`
        );
      }
      const existing = enums.get(enumName);
      if (existing && (existing.length !== values.length || existing.some((v, i) => v !== values[i]))) {
        throw new Error(
          `schemaStatements: enum "${enumName}" has inconsistent values across ` +
            `its usages in shared/schema.ts.`
        );
      }
      enums.set(enumName, values);
    }
  }
  return enums;
}

/** Tables ordered so every REFERENCES target is created before it is referenced. */
function inDependencyOrder<T extends { cfg: TableConfig }>(configs: T[]): T[] {
  const byPgName = new Map(configs.map((c) => [c.cfg.name, c] as const));
  const sorted: T[] = [];
  const done = new Set<string>();

  function visit(entry: T, stack: Set<string>): void {
    if (done.has(entry.cfg.name)) return;
    if (stack.has(entry.cfg.name)) {
      throw new Error(
        `schemaStatements: circular foreign key dependency involving table ` +
          `"${entry.cfg.name}" — update schemaStatements() in server/store/schemaDdl.ts.`
      );
    }
    stack.add(entry.cfg.name);
    for (const fk of entry.cfg.foreignKeys) {
      const ref = fk.reference();
      const foreignCfg = getTableConfig(ref.foreignTable);
      const dep = byPgName.get(foreignCfg.name);
      if (dep && dep !== entry) visit(dep, stack);
    }
    stack.delete(entry.cfg.name);
    done.add(entry.cfg.name);
    sorted.push(entry);
  }
  for (const entry of configs) visit(entry, new Set());
  return sorted;
}

/**
 * connect-pg-simple's own table, matching the DDL it ships in `table.sql`.
 * This one is hand-written because there is no Drizzle schema to generate it
 * from: `shared/schema.ts` deliberately does not describe it, so drizzle-kit
 * never gains the right to drop or recreate it.
 */
const SESSION_TABLE = `CREATE TABLE IF NOT EXISTS "session" (
  "sid" varchar NOT NULL COLLATE "default" PRIMARY KEY,
  "sess" json NOT NULL,
  "expire" timestamp(6) NOT NULL
);`;
const SESSION_INDEXES = [
  { name: "IDX_session_expire", on: `"session" ("expire")` },
  // Written as every by-account session query writes it (`sess->>'userId'`), or the planner cannot match it.
  { name: "session_user_id_idx", on: `"session" ((sess->>'userId'))` },
];

/**
 * The unique indexes whose duplicates boot may clear for itself.
 *
 * Named one at a time and never derived from `unique: true`, because the
 * alternative to deleting is a `CREATE UNIQUE INDEX` that fails and a server
 * that does not start — loud, and the operator's call to make with
 * `docs/DEPLOY-RUNBOOK.md` open. Only a table whose duplicates are meaningless
 * on their own belongs here; `users` never does.
 */
const DEDUPE_ON_BOOT = new Set(["friends_accepted_uq", "friends_pending_pair_uq"]);

/**
 * Tables boot drops because what they hold must not outlive the code that wrote them. The one
 * exception to "additive only", and named here one at a time: `socket_io_attachments` was the
 * Postgres socket adapter's spill table, and its rows carry live session cookies and tickets.
 */
export const RETIRED_TABLES = ["socket_io_attachments"] as const;

/**
 * Deletes what its index is about to reject, all but one row of each group.
 *
 * The key and the filter are that index's own, rendered once and used by both,
 * so the two cannot drift apart; a key holding NULL is left alone, because a
 * unique index does not forbid it. The order decides which row that is, so it
 * is stated rather than left to the heap: oldest first where the table dates
 * its rows, and its key after that.
 */
function dedupeForIndex(
  cfg: TableConfig,
  cols: string[],
  predicate: string | undefined
): string {
  const table = quoteIdent(cfg.name);
  const filter = [
    ...cols.map((c) => `${c} IS NOT NULL`),
    ...(predicate ? [`(${predicate})`] : []),
  ].join(" AND ");
  const order = [
    ...cfg.columns.filter((c) => c.name === "created_at"),
    ...cfg.columns.filter((c) => c.primary),
  ].map((c) => quoteIdent(c.name));
  return (
    `DELETE FROM ${table} WHERE "ctid" IN (SELECT "ctid" FROM ` +
    `(SELECT "ctid", row_number() OVER (PARTITION BY ${cols.join(", ")} ` +
    `ORDER BY ${[...order, `"ctid"`].join(", ")}) AS "dup" ` +
    `FROM ${table} WHERE ${filter}) AS "d" WHERE "d"."dup" > 1);`
  );
}

/** What the database already holds, as `ensureSchema` reads it from the catalog. */
export type SchemaCatalog = {
  /** `table.column` */
  columns: ReadonlySet<string>;
  /** Valid indexes only. */
  indexes: ReadonlySet<string>;
  /** Indexes a failed `CREATE INDEX CONCURRENTLY` left behind (`pg_index.indisvalid` false). */
  invalidIndexes?: ReadonlySet<string>;
};

const EMPTY_CATALOG: SchemaCatalog = { columns: new Set(), indexes: new Set() };

function createIndex(unique: boolean, name: string, on: string): string {
  return `CREATE ${unique ? "UNIQUE " : ""}INDEX CONCURRENTLY IF NOT EXISTS ${quoteIdent(name)} ON ${on};`;
}

/**
 * Every statement needed to bring an empty or partially-populated database up
 * to `shared/schema.ts`, in application order: enum types and sequences, then tables, then
 * columns added to tables that already existed, then indexes (which may target
 * one of those new columns).
 *
 * `existing` drops the `ADD COLUMN`s and `CREATE INDEX`es (with an index's
 * dedupe) the database already has: each `ADD COLUMN IF NOT EXISTS` takes
 * ACCESS EXCLUSIVE on its table even when it adds nothing. An index it lists as
 * invalid is dropped first, since `IF NOT EXISTS` would keep it as it is.
 *
 * Deliberately narrow: it understands only the schema features
 * `shared/schema.ts` uses today, and throws a descriptive error naming itself
 * for anything else rather than emitting incomplete DDL.
 */
export function schemaStatements(existing: SchemaCatalog = EMPTY_CATALOG): string[] {
  const tables = Object.values(schema).filter((v) => is(v, PgTable)) as PgTable[];
  const configs = tables.map((table) => ({ cfg: getTableConfig(table as PgTable<any>) }));
  assertSupported(configs);

  const enumStatements: string[] = [];
  const enums = collectEnums(configs);
  for (const name of [...enums.keys()].sort()) {
    const values = enums.get(name)!;
    // Postgres has no CREATE TYPE IF NOT EXISTS.
    enumStatements.push(
      `DO $$ BEGIN\n` +
        `  CREATE TYPE ${quoteIdent(name)} AS ENUM (${values.map(sqlStringLiteral).join(", ")});\n` +
        `EXCEPTION WHEN duplicate_object THEN NULL;\n` +
        `END $$;`
    );
    for (const value of values) {
      enumStatements.push(
        `ALTER TYPE ${quoteIdent(name)} ADD VALUE IF NOT EXISTS ${sqlStringLiteral(value)};`
      );
    }
  }

  const sequenceStatements: string[] = [];
  for (const seq of Object.values(schema).filter(isPgSequence)) {
    if (!seq.seqName || seq.schema !== undefined || (seq.seqOptions && Object.keys(seq.seqOptions).length > 0)) {
      throw new Error(
        `schemaStatements: sequence "${seq.seqName}" declares a schema or options, which is not ` +
          `supported — update schemaStatements() in server/store/schemaDdl.ts.`
      );
    }
    sequenceStatements.push(`CREATE SEQUENCE IF NOT EXISTS ${quoteIdent(seq.seqName)} AS bigint;`);
  }

  const tableStatements: string[] = [];
  const addColumnStatements: string[] = [];
  const indexStatements: string[] = [];
  const declaredDedupes = new Set<string>();
  const ensureIndex = (name: string, create: string, dedupe?: string) => {
    if (existing.indexes.has(name)) return;
    if (existing.invalidIndexes?.has(name)) {
      indexStatements.push(`DROP INDEX CONCURRENTLY IF EXISTS ${quoteIdent(name)};`);
    }
    if (dedupe) indexStatements.push(dedupe);
    indexStatements.push(create);
  };

  for (const { cfg } of inDependencyOrder(configs)) {
    const fkByColumn = foreignKeysByColumn(cfg);
    const columnLines = cfg.columns.map(
      (col) => "  " + columnDefinition(col, cfg, fkByColumn, true)
    );
    const pkLines = cfg.primaryKeys.map(
      (pk) => `  PRIMARY KEY (${pk.columns.map((c) => quoteIdent(c.name)).join(", ")})`
    );
    const body = [...columnLines, ...pkLines].join(",\n");
    tableStatements.push(`CREATE TABLE IF NOT EXISTS ${quoteIdent(cfg.name)} (\n${body}\n);`);

    for (const col of cfg.columns) {
      if (existing.columns.has(`${cfg.name}.${col.name}`)) continue;
      addColumnStatements.push(
        `ALTER TABLE ${quoteIdent(cfg.name)} ADD COLUMN IF NOT EXISTS ` +
          `${columnDefinition(col, cfg, fkByColumn, false)};`
      );
    }

    for (const idx of cfg.indexes) {
      const indexName = idx.config.name;
      if (!indexName) {
        throw new Error(
          `schemaStatements: table "${cfg.name}" has an unnamed index — ` +
            `update schemaStatements() in server/store/schemaDdl.ts.`
        );
      }
      const cols = idx.config.columns.map((c) => {
        if (is(c, SQL)) return indexExpression(c, indexName, cfg.name);
        const colName = (c as { name?: string }).name;
        if (!colName) {
          throw new Error(
            `schemaStatements: index "${indexName}" on table "${cfg.name}" ` +
              `indexes neither a plain column nor a SQL expression — update ` +
              `schemaStatements() in server/store/schemaDdl.ts.`
          );
        }
        return quoteIdent(colName);
      });
      // btree is Postgres' default and the only method the plain `.on(...)`
      // form can mean, so it is left implicit; anything else is named.
      const method = idx.config.method;
      const using = !method || method === "btree" ? "" : ` USING ${quoteIdent(method)}`;
      const predicate = idx.config.where
        ? renderSqlExpression(idx.config.where, `index "${indexName}"'s WHERE clause`, cfg.name)
        : undefined;
      const dedupe = DEDUPE_ON_BOOT.has(indexName);
      if (dedupe) declaredDedupes.add(indexName);
      ensureIndex(
        indexName,
        createIndex(
          Boolean(idx.config.unique),
          indexName,
          `${quoteIdent(cfg.name)}${using} (${cols.join(", ")})${predicate ? ` WHERE ${predicate}` : ""}`
        ),
        dedupe ? dedupeForIndex(cfg, cols, predicate) : undefined
      );
    }
  }
  tableStatements.push(SESSION_TABLE);
  for (const { name, on } of SESSION_INDEXES) ensureIndex(name, createIndex(false, name, on));

  // A name nobody declares emits nothing at all, and the index it was written
  // for is the one that fails at boot.
  for (const indexName of DEDUPE_ON_BOOT) {
    if (!declaredDedupes.has(indexName)) {
      throw new Error(
        `schemaStatements: DEDUPE_ON_BOOT names "${indexName}", which no table ` +
          `in shared/schema.ts declares — update server/store/schemaDdl.ts.`
      );
    }
  }

  const declared = new Set(configs.map(({ cfg }) => cfg.name));
  for (const table of RETIRED_TABLES) {
    if (declared.has(table)) {
      throw new Error(
        `schemaStatements: RETIRED_TABLES names "${table}", which shared/schema.ts still ` +
          `declares — update server/store/schemaDdl.ts.`
      );
    }
  }

  return [
    ...enumStatements,
    ...sequenceStatements,
    ...tableStatements,
    ...addColumnStatements,
    ...indexStatements,
    ...RETIRED_TABLES.map((table) => `DROP TABLE IF EXISTS ${quoteIdent(table)};`),
  ];
}

/**
 * Columns `shared/schema.ts` renamed. Only `drizzle-kit push` can carry a
 * rename out; until it has, the old column is still there.
 */
const RENAMED_COLUMNS = [
  { table: "active_games", from: "room_code", to: "room_id" },
  { table: "round_replays", from: "room_code", to: "room_id" },
  { table: "user_stats", from: "games_played", to: "rounds_played" },
  { table: "user_stats", from: "games_won", to: "rounds_won" },
  { table: "user_ratings", from: "games", to: "rounds" },
] as const;

/** Tables `shared/schema.ts` renamed, under the same constraint as `RENAMED_COLUMNS`. */
const RENAMED_TABLES = [
  { from: "match_history", to: "round_history" },
  { from: "match_replays", to: "round_replays" },
] as const;

/** Refuses a database still holding a table or column the code no longer writes. */
export async function assertRenamesApplied(pool: Pick<Pool, "query">): Promise<void> {
  for (const { table, from, to } of RENAMED_COLUMNS) {
    const { rows } = await pool.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
      [table, from]
    );
    if (rows.length > 0) {
      throw new Error(
        `Database out of date: "${table}"."${from}" is now "${to}", and ` +
          `ensureSchema() is additive — it cannot rename it. Run ` +
          `\`npm run db:push\` against this database, then start the server again.`
      );
    }
  }
  for (const { from, to } of RENAMED_TABLES) {
    const { rows } = await pool.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1`,
      [from]
    );
    if (rows.length > 0) {
      throw new Error(
        `Database out of date: table "${from}" is now "${to}", and ensureSchema() is additive — ` +
          `it cannot rename it. Run \`npm run db:push\` against this database, then start the server again.`
      );
    }
  }
}

/**
 * Refuses a database whose ids predate `uuid`. Nothing here can retype them, and a table left as it
 * is boots, then fails the first query comparing its ids with a uuid.
 */
async function assertIdsAreUuid(db: Pick<Pool, "query">): Promise<void> {
  const declared = Object.values(schema)
    .filter((v) => is(v, PgTable))
    .map((table) => getTableConfig(table as PgTable<any>))
    .flatMap((cfg) => cfg.columns.filter((c) => c.getSQLType() === "uuid").map((c) => `${cfg.name}.${c.name}`));
  const { rows } = await db.query<{ table: string; column: string }>(
    `SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns
      WHERE table_schema = current_schema() AND data_type <> 'uuid' AND table_name || '.' || column_name = ANY($1)
      LIMIT 1`,
    [declared]
  );
  const [old] = rows;
  if (!old) return;
  throw new Error(
    `Database out of date: "${old.table}"."${old.column}" is not uuid, and ensureSchema() is additive — it cannot ` +
      `retype it. Recreate the database: \`node scripts/dev-stack.mjs down\` then \`up\` in development, or ` +
      `docs/DEPLOY-RUNBOOK.md § "A database from before uuid ids" to keep its rows.`
  );
}

async function readCatalog(db: Pick<Pool, "query">): Promise<SchemaCatalog> {
  const { rows } = await db.query<{ kind: "column" | "index" | "invalid_index"; name: string }>(
    `SELECT 'column' AS kind, table_name || '.' || column_name AS name
       FROM information_schema.columns WHERE table_schema = current_schema()
     UNION ALL
     SELECT CASE WHEN i.indisvalid THEN 'index' ELSE 'invalid_index' END, c.relname
       FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      WHERE c.relnamespace = current_schema()::regnamespace`
  );
  const columns = new Set<string>();
  const indexes = new Set<string>();
  const invalidIndexes = new Set<string>();
  const into = { column: columns, index: indexes, invalid_index: invalidIndexes };
  for (const row of rows) into[row.kind].add(row.name);
  return { columns, indexes, invalidIndexes };
}

/** The two-key form, which keeps it out of the one-key space room ownership locks in. */
const SCHEMA_LOCK_CLASS = 0x6d75726c;
const SCHEMA_LOCK_POLL_MS = 100;
const SCHEMA_LOCK_LOG_EVERY_MS = 30_000;

/**
 * Polled with `pg_try_advisory_lock` rather than waited on with `pg_advisory_lock`: a backend
 * blocked inside a statement holds a snapshot, and `CREATE INDEX CONCURRENTLY` in the holder
 * waits for every older snapshot, so the waiter and the holder would deadlock.
 */
async function lockSchema(db: Pick<Pool, "query">): Promise<void> {
  const started = now();
  let loggedAt = -Infinity;
  for (;;) {
    const { rows } = await db.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1, hashtext(current_schema())) AS locked",
      [SCHEMA_LOCK_CLASS]
    );
    if (rows[0]?.locked) return;
    const waitedMs = now() - started;
    if (waitedMs - loggedAt >= SCHEMA_LOCK_LOG_EVERY_MS) {
      logger.info({ waitedMs }, "Waiting for another instance to finish ensuring the schema");
      loggedAt = waitedMs;
    }
    await new Promise((resolve) => setTimeout(resolve, SCHEMA_LOCK_POLL_MS));
  }
}

/**
 * A concurrent build waits out every transaction in the database holding an older snapshot, a
 * lock wait `lock_timeout` would cancel, leaving the index INVALID. Its SHARE UPDATE EXCLUSIVE
 * queues no reader or writer, so it waits without one; the 3 s stays on what takes ACCESS
 * EXCLUSIVE.
 */
const CONCURRENT_INDEX = /^(?:CREATE (?:UNIQUE )?|DROP )INDEX CONCURRENTLY /;

/**
 * Brings the connected database up to `shared/schema.ts`, holding the schema lock for the
 * whole run. Every statement it emits is idempotent and additive, but running it is not
 * unconditionally safe: it throws against a database that still holds a column
 * `shared/schema.ts` has renamed, which only `npm run db:push` can carry out.
 *
 * Not wrapped in a transaction: Postgres restricts `ALTER TYPE ... ADD VALUE` inside one,
 * `CREATE INDEX CONCURRENTLY` cannot run in one, and a half-applied additive schema is
 * recoverable next boot. A failure is rethrown so the server refuses to start on a schema it
 * knows is wrong.
 */
export async function applySchema(db: Pick<Pool, "query">): Promise<void> {
  await lockSchema(db);
  await assertRenamesApplied(db);
  await assertIdsAreUuid(db);
  const statements = schemaStatements(await readCatalog(db));
  let waitingOutSnapshots = false;
  for (const statement of statements) {
    const concurrent = CONCURRENT_INDEX.test(statement);
    if (concurrent !== waitingOutSnapshots) {
      await db.query(concurrent ? "SET lock_timeout = 0" : "RESET lock_timeout");
      waitingOutSnapshots = concurrent;
    }
    await db.query(statement);
  }
  logger.info({ statements: statements.length }, "Database schema ensured");
}

/** A connected `murlan-ddl` client: no statement or client-side query timeout, a 3 s lock timeout. */
export async function openDdlClient(): Promise<Client> {
  const client = createClient("ddl", (err) => logger.error({ err }, "Schema connection failed"));
  try {
    await client.connect();
    // pg leaves a zero timeout out of the startup packet, so a role's or database's own
    // statement_timeout would otherwise apply to an index build.
    await client.query("SET statement_timeout = 0");
  } catch (err) {
    await client.end().catch(() => {});
    throw err;
  }
  return client;
}

/** `applySchema` on a client of its own, never the app pool, ended with the run. */
export async function ensureSchema(): Promise<void> {
  const client = await openDdlClient();
  try {
    await applySchema(client);
  } finally {
    await client.end().catch((err: unknown) => logger.warn({ err }, "Could not close the schema connection"));
  }
}
