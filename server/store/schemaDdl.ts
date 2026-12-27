/**
 * Derives the database's single baseline DDL from `shared/schema.ts` and
 * applies whatever of it is missing at boot. There is no schema history: no
 * version, ledger, checksum or snapshot — `shared/schema.ts` as it stands is
 * the baseline, and a fresh database gets all of it on first boot.
 *
 * Every statement is additive and idempotent (`CREATE ... IF NOT EXISTS`,
 * `ADD COLUMN IF NOT EXISTS` for a column a present table lacks), and the
 * catalog read filters out what already exists, so a complete database runs
 * no DDL at all — which is what lets the DML-only runtime role boot on it
 * (deploy/db-roles.sql). Nothing is ever dropped, deleted, retyped or
 * renamed: a change that removes a column, narrows a type or renames
 * anything is `drizzle-kit push`'s job, and this module will not do it. An
 * INVALID index a failed concurrent build left behind is refused by name
 * rather than dropped and rebuilt here.
 *
 * The `session` table is included because nothing else can create it:
 * `drizzle.config.ts` excludes it from push, and `server/http/session.ts`
 * runs connect-pg-simple with `createTableIfMissing: false`.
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

/** What the database already holds, as `ensureSchema` reads it from the catalog. */
export type SchemaCatalog = {
  /** `table.column` */
  columns: ReadonlySet<string>;
  /** Valid indexes only. */
  indexes: ReadonlySet<string>;
  tables?: ReadonlySet<string>;
  sequences?: ReadonlySet<string>;
  enumTypes?: ReadonlySet<string>;
  /** `type.value` */
  enumValues?: ReadonlySet<string>;
  /** Indexes a failed `CREATE INDEX CONCURRENTLY` left behind (`pg_index.indisvalid` false). */
  invalidIndexes?: ReadonlySet<string>;
};

const EMPTY_CATALOG: SchemaCatalog = { columns: new Set(), indexes: new Set() };

function createIndex(unique: boolean, name: string, on: string): string {
  return `CREATE ${unique ? "UNIQUE " : ""}INDEX CONCURRENTLY IF NOT EXISTS ${quoteIdent(name)} ON ${on};`;
}

/**
 * The baseline statements the catalog shows are missing, in application
 * order: enum types and sequences, then tables, then columns added to tables
 * that already existed, then indexes (which may target one of those new
 * columns). An empty catalog yields the whole baseline; a complete one
 * yields nothing.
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
  const existingEnumValues = existing.enumValues ?? new Set<string>();
  for (const name of [...enums.keys()].sort()) {
    const values = enums.get(name)!;
    if (!existing.enumTypes?.has(name)) {
      // Postgres has no CREATE TYPE IF NOT EXISTS.
      enumStatements.push(
        `DO $$ BEGIN\n` +
          `  CREATE TYPE ${quoteIdent(name)} AS ENUM (${values.map(sqlStringLiteral).join(", ")});\n` +
          `EXCEPTION WHEN duplicate_object THEN NULL;\n` +
          `END $$;`
      );
    } else {
      for (const value of values) {
        if (!existingEnumValues.has(`${name}.${value}`)) {
          enumStatements.push(
            `ALTER TYPE ${quoteIdent(name)} ADD VALUE IF NOT EXISTS ${sqlStringLiteral(value)};`
          );
        }
      }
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
    if (!existing.sequences?.has(seq.seqName)) {
      sequenceStatements.push(`CREATE SEQUENCE IF NOT EXISTS ${quoteIdent(seq.seqName)} AS bigint;`);
    }
  }

  const tableStatements: string[] = [];
  const addColumnStatements: string[] = [];
  const indexStatements: string[] = [];
  const ensureIndex = (name: string, create: string) => {
    if (!existing.indexes.has(name)) indexStatements.push(create);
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
    const tableExists = existing.tables?.has(cfg.name) ?? false;
    if (!tableExists) {
      tableStatements.push(`CREATE TABLE IF NOT EXISTS ${quoteIdent(cfg.name)} (\n${body}\n);`);
    }

    for (const col of cfg.columns) {
      if (!tableExists || existing.columns.has(`${cfg.name}.${col.name}`)) continue;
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
      ensureIndex(
        indexName,
        createIndex(
          Boolean(idx.config.unique),
          indexName,
          `${quoteIdent(cfg.name)}${using} (${cols.join(", ")})${predicate ? ` WHERE ${predicate}` : ""}`
        )
      );
    }
  }
  if (!existing.tables?.has("session")) {
    tableStatements.push(SESSION_TABLE);
  } else {
    for (const [column, definition] of [
      ["sid", "varchar NOT NULL COLLATE \"default\""],
      ["sess", "json NOT NULL"],
      ["expire", "timestamp(6) NOT NULL"],
    ] as const) {
      if (!existing.columns.has(`session.${column}`)) {
        addColumnStatements.push(
          `ALTER TABLE "session" ADD COLUMN IF NOT EXISTS ${quoteIdent(column)} ${definition};`
        );
      }
    }
  }
  for (const { name, on } of SESSION_INDEXES) ensureIndex(name, createIndex(false, name, on));

  return [
    ...enumStatements,
    ...sequenceStatements,
    ...tableStatements,
    ...addColumnStatements,
    ...indexStatements,
  ];
}

async function readCatalog(db: Pick<Pool, "query">): Promise<SchemaCatalog> {
  const { rows } = await db.query<{ kind: string; name: string }>(
    `SELECT 'column' AS kind, table_name || '.' || column_name AS name
       FROM information_schema.columns WHERE table_schema = current_schema()
     UNION ALL
     SELECT CASE c.relkind WHEN 'S' THEN 'sequence' ELSE 'table' END, c.relname
       FROM pg_class c
      WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p', 'S')
     UNION ALL
     SELECT CASE WHEN i.indisvalid THEN 'index' ELSE 'invalid_index' END, c.relname
       FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      WHERE c.relnamespace = current_schema()::regnamespace
     UNION ALL
     SELECT 'enum_type', t.typname
       FROM pg_type t
      WHERE t.typnamespace = current_schema()::regnamespace AND t.typtype = 'e'
     UNION ALL
     SELECT 'enum_value', t.typname || '.' || e.enumlabel
       FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE t.typnamespace = current_schema()::regnamespace`
  );
  const sets: Record<string, Set<string>> = {
    column: new Set(),
    index: new Set(),
    invalid_index: new Set(),
    table: new Set(),
    sequence: new Set(),
    enum_value: new Set(),
    enum_type: new Set(),
  };
  for (const row of rows) sets[row.kind]?.add(row.name);
  return {
    columns: sets.column!,
    indexes: sets.index!,
    invalidIndexes: sets.invalid_index!,
    tables: sets.table!,
    sequences: sets.sequence!,
    enumValues: sets.enum_value!,
    enumTypes: sets.enum_type!,
  };
}

/** Every index name the baseline declares, session indexes included. */
function baselineIndexNames(): Set<string> {
  const names = new Set(SESSION_INDEXES.map((index) => index.name));
  for (const table of Object.values(schema).filter((v) => is(v, PgTable)) as PgTable[]) {
    for (const idx of getTableConfig(table as PgTable<any>).indexes) {
      if (idx.config.name) names.add(idx.config.name);
    }
  }
  return names;
}

/** The two-key form, which keeps it out of the one-key space room ownership locks in. */
const SCHEMA_LOCK_CLASS = 0x6d75726c;
const SCHEMA_LOCK_POLL_MS = 100;
const SCHEMA_LOCK_LOG_EVERY_MS = 30_000;

/** Five minutes: long enough for an index build on a launch-sized table, short enough to fail a deploy. */
const DEFAULT_SCHEMA_DDL_TIMEOUT_MS = 300_000;
/**
 * The floor under a configured budget. Even a complete-baseline boot reads
 * the catalog, and a fresh database runs every statement;
 * a budget under this cannot finish either and would fail every deploy with a
 * timeout that reads like a big index build. Refused where it is read, like
 * any other malformed value, rather than silently raised.
 */
const MIN_SCHEMA_DDL_TIMEOUT_MS = 5_000;
/** `statement_timeout` is a signed 32-bit count of milliseconds; past it Postgres refuses the SET. */
const MAX_SCHEMA_DDL_TIMEOUT_MS = 2_147_483_647;

/** `MURLAN_SCHEMA_DDL_TIMEOUT_MS`, or the deployed default when it is unset. */
export function resolveSchemaDdlTimeoutMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_SCHEMA_DDL_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < MIN_SCHEMA_DDL_TIMEOUT_MS || value > MAX_SCHEMA_DDL_TIMEOUT_MS) {
    throw new Error(
      `MURLAN_SCHEMA_DDL_TIMEOUT_MS must be an integer between ${MIN_SCHEMA_DDL_TIMEOUT_MS} and ` +
        `${MAX_SCHEMA_DDL_TIMEOUT_MS}, got ${JSON.stringify(raw)}`
    );
  }
  return value;
}

function schemaDdlTimeoutError(timeoutMs: number, cause?: unknown): Error {
  return new Error(
    `Boot DDL timed out after ${timeoutMs} ms (MURLAN_SCHEMA_DDL_TIMEOUT_MS). The usual cause is a ` +
      `CREATE INDEX CONCURRENTLY over a table that has outgrown the budget, or another instance ` +
      `holding the schema lock: pre-create the index by hand before deploying ` +
      `(docs/DEPLOY-RUNBOOK.md § "Pre-create a big index"), or raise MURLAN_SCHEMA_DDL_TIMEOUT_MS ` +
      `for this deploy. A cancelled concurrent build leaves an INVALID index, which the next boot ` +
      `refuses by name until it is dropped as the migrator.`,
    cause === undefined ? undefined : { cause }
  );
}

/** Milliseconds of the boot budget left; throws the timeout error once none is. */
function remainingMs(deadline: number, timeoutMs: number): number {
  const remaining = deadline - now();
  if (remaining <= 0) throw schemaDdlTimeoutError(timeoutMs);
  return remaining;
}

/**
 * Polled with `pg_try_advisory_lock` rather than waited on with `pg_advisory_lock`: a backend
 * blocked inside a statement holds a snapshot, and `CREATE INDEX CONCURRENTLY` in the holder
 * waits for every older snapshot, so the waiter and the holder would deadlock.
 */
async function lockSchema(db: Pick<Pool, "query">, deadline: number, timeoutMs: number): Promise<void> {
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
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(SCHEMA_LOCK_POLL_MS, remainingMs(deadline, timeoutMs)))
    );
  }
}

/**
 * A concurrent build waits out every transaction in the database holding an older snapshot, a
 * lock wait `lock_timeout` would cancel, leaving the index INVALID. Its SHARE UPDATE EXCLUSIVE
 * queues no reader or writer, so it waits without one; the 3 s stays on what takes ACCESS
 * EXCLUSIVE.
 */
const CONCURRENT_INDEX = /^(?:CREATE (?:UNIQUE )?|DROP )INDEX CONCURRENTLY /;

async function runStatements(
  db: Pick<Pool, "query">,
  statements: readonly string[],
  deadline: number,
  timeoutMs: number
): Promise<void> {
  let waitingOutSnapshots = false;
  for (const statement of statements) {
    const concurrent = CONCURRENT_INDEX.test(statement);
    if (concurrent !== waitingOutSnapshots) {
      await db.query(concurrent ? "SET lock_timeout = 0" : "RESET lock_timeout");
      waitingOutSnapshots = concurrent;
    }
    // The overall budget, enforced per statement server-side: a statement that
    // outlives it is cancelled there, not merely abandoned here.
    await db.query(`SET statement_timeout = ${Math.floor(remainingMs(deadline, timeoutMs))}`);
    try {
      await db.query(statement);
    } catch (err) {
      if ((err as { code?: string }).code === "57014") throw schemaDdlTimeoutError(timeoutMs, err);
      throw err;
    }
  }
}

/**
 * Brings the connected database up to the baseline, holding the schema lock
 * for the whole run, inside one overall budget
 * (`MURLAN_SCHEMA_DDL_TIMEOUT_MS`). A complete baseline runs no DDL, so the
 * DML-only runtime role boots on it; anything missing is created, which
 * needs the migrator role. An INVALID baseline index refuses the boot by
 * name: `IF NOT EXISTS` would keep it, silently unenforced, and dropping it
 * is an operator's act, not boot's.
 *
 * Not wrapped in a transaction: Postgres restricts `ALTER TYPE ... ADD VALUE`
 * inside one, `CREATE INDEX CONCURRENTLY` cannot run in one, and a
 * half-applied additive baseline is completed by the next boot. A failure is
 * rethrown so the server refuses to start on a schema it knows is wrong.
 */
export async function applySchema(
  db: Pick<Pool, "query">,
  opts: { timeoutMs?: number } = {}
): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? resolveSchemaDdlTimeoutMs(process.env.MURLAN_SCHEMA_DDL_TIMEOUT_MS);
  const deadline = now() + timeoutMs;
  try {
    await lockSchema(db, deadline, timeoutMs);
    const catalog = await readCatalog(db);
    const invalid = [...(catalog.invalidIndexes ?? [])].filter((name) => baselineIndexNames().has(name));
    if (invalid.length > 0) {
      throw new Error(
        `Database has INVALID index ${invalid.map((name) => `"${name}"`).join(", ")}: a failed ` +
          `concurrent build left it behind and boot will not drop it. Drop it as the migrator ` +
          `(DROP INDEX CONCURRENTLY IF EXISTS "<name>"), then start the server again and boot ` +
          `recreates it (docs/DEPLOY-RUNBOOK.md § "Pre-create a big index").`
      );
    }
    const statements = schemaStatements(catalog);
    await runStatements(db, statements, deadline, timeoutMs);
    logger.info({ statements: statements.length }, "Database schema ensured");
  } catch (err) {
    if ((err as { code?: string }).code === "42501") {
      throw new Error(
        `Boot DDL was denied for this database role. Applying the baseline needs the migrator ` +
          `role; the runtime role can only boot on a database that already holds the whole ` +
          `baseline (docs/DEPLOY-RUNBOOK.md § "Database roles").`,
        { cause: err }
      );
    }
    throw err;
  }
}

/** A connected `murlan-ddl` client: no client-side query timeout, a 3 s lock timeout. */
export async function openDdlClient(): Promise<Client> {
  const client = createClient("ddl", (err) => logger.error({ err }, "Schema connection failed"));
  try {
    await client.connect();
    // pg leaves a zero timeout out of the startup packet, so a role's or database's own
    // statement_timeout would otherwise apply until applySchema sets its budget per statement.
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
