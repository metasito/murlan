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
 * Existence is not enough: what already exists is checked against the
 * baseline's definitions — a column's type, nullability and whether it has
 * a default; an index's table, uniqueness, method, plain columns and
 * whether it is an expression or partial index; and the primary-key,
 * unique and foreign-key constraints. A mismatch refuses the boot naming
 * the drift, rather than serving on a schema `shared/schema.ts` does not
 * describe. Default values and expression text are not compared: Postgres
 * deparses both into its own spelling, and a comparison that cannot tell
 * respelling from drift would refuse correct databases.
 *
 * A `NOT NULL` column with no default cannot be added to a populated
 * table. The baseline's such columns are pinned by name in
 * tests/server/schemaDdl.test.ts (`columnsUnsafeToAdd`), so adding another
 * one fails in CI — where a default or a backfill can still be chosen —
 * instead of first failing on a production boot.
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
type ForeignKeyRef = { table: string; column: string; onDelete: string | undefined; onUpdate: string | undefined };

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
      onUpdate: fk.onUpdate,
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
    if (fk.onUpdate && fk.onUpdate !== "no action") {
      clause += ` ON UPDATE ${fk.onUpdate.toUpperCase()}`;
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
const SESSION_COLUMNS = [
  { name: "sid", definition: "varchar NOT NULL COLLATE \"default\"", type: "character varying" },
  { name: "sess", definition: "json NOT NULL", type: "json" },
  { name: "expire", definition: "timestamp(6) NOT NULL", type: "timestamp(6) without time zone" },
] as const;
const SESSION_INDEXES = [
  {
    name: "IDX_session_expire",
    on: `"session" ("expire")`,
    definition: { table: "session", unique: false, method: "btree", columns: ["expire"], expression: false, predicate: false },
  },
  // Written as every by-account session query writes it (`sess->>'userId'`), or the planner cannot match it.
  {
    name: "session_user_id_idx",
    on: `"session" ((sess->>'userId'))`,
    definition: { table: "session", unique: false, method: "btree", columns: [], expression: true, predicate: false },
  },
] as const;

/** A column as the catalog reports it: `type` is Postgres' `format_type` spelling. */
export type CatalogColumn = { type: string; notNull: boolean; hasDefault: boolean };

/** An index as the catalog reports it; `columns` holds its plain columns only. */
export type CatalogIndex = {
  table: string;
  unique: boolean;
  method: string;
  columns: readonly string[];
  expression: boolean;
  predicate: boolean;
};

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
  /**
   * Definitions of what exists, keyed as `columns` and by index name. The
   * boot catalog read always supplies them and drift against them refuses
   * the boot; a name-only catalog (a test fake) skips that check.
   */
  columnDefinitions?: ReadonlyMap<string, CatalogColumn>;
  indexDefinitions?: ReadonlyMap<string, CatalogIndex>;
  /**
   * Primary-key, unique and foreign-key constraints, encoded as
   * `p:table:cols`, `u:table:cols` and
   * `f:table.col->foreignTable.foreignCol:delete=action:update=action`.
   */
  constraints?: ReadonlySet<string>;
};

const EMPTY_CATALOG: SchemaCatalog = { columns: new Set(), indexes: new Set() };

function baselineConfigs(): { cfg: TableConfig }[] {
  const tables = Object.values(schema).filter((v) => is(v, PgTable)) as PgTable[];
  return tables.map((table) => ({ cfg: getTableConfig(table as PgTable<any>) }));
}

/**
 * `table.column` for every baseline column that cannot be added to a
 * populated table: `NOT NULL` with no default to fill the rows already
 * there. Pinned by name in tests, so a new one is a CI failure with the
 * choice still open, not a production boot failure with it closed.
 */
export function columnsUnsafeToAdd(): string[] {
  const unsafe: string[] = [];
  for (const { cfg } of baselineConfigs()) {
    for (const col of cfg.columns) {
      if (effectiveNotNull(cfg, col) && !col.hasDefault) unsafe.push(`${cfg.name}.${col.name}`);
    }
  }
  for (const col of SESSION_COLUMNS) unsafe.push(`session.${col.name}`);
  return unsafe.sort();
}

/**
 * Whether Postgres holds the column `NOT NULL` (`attnotnull`), declared or
 * not: a primary-key column is `NOT NULL` by definition, so a composite-key
 * column declared without `.notNull()` still cannot be added to a populated
 * table and still reports `attnotnull` in the catalog.
 */
export function effectiveNotNull(cfg: TableConfig, col: TableConfig["columns"][number]): boolean {
  return (
    col.notNull ||
    col.primary ||
    cfg.primaryKeys.some((pk) => pk.columns.some((pkCol) => pkCol.name === col.name))
  );
}

/**
 * The `format_type` spelling of a type `shared/schema.ts` declares. An
 * allowlist, not a guess: Postgres respells some declared types
 * (`serial` is stored as `integer`, `varchar` reported as
 * `character varying`), so an unlisted type throws here — where its
 * spelling can be added deliberately — instead of being assumed identical
 * and refusing every correct database as drifted. An enum's name is its
 * own spelling either way.
 */
function catalogType(col: TableConfig["columns"][number], tableName: string): string {
  if (col.columnType === "PgEnumColumn") return col.getSQLType().toLowerCase();
  const type = col.getSQLType().toLowerCase();
  const translated: Record<string, string> = {
    serial: "integer",
    smallserial: "smallint",
    bigserial: "bigint",
    timetz: "time with time zone",
  };
  if (translated[type]) return translated[type];
  const varchar = /^varchar(\(\d+\))?$/.exec(type);
  if (varchar) return `character varying${varchar[1] ?? ""}`;
  const char = /^char(?:\((\d+)\))?$/.exec(type);
  if (char) return `character(${char[1] ?? "1"})`;
  const timetz = /^timetz(\(\d+\))$/.exec(type);
  if (timetz) return `time${timetz[1]} with time zone`;
  const naive = /^(timestamp|time)(\(\d+\))?$/.exec(type);
  if (naive) return `${naive[1]}${naive[2] ?? ""} without time zone`;
  if (/^(timestamp|time)(\(\d+\))? with time zone$/.test(type)) return type;
  if (["uuid", "text", "integer", "smallint", "bigint", "boolean", "jsonb", "date"].includes(type)) return type;
  throw new Error(
    `schemaStatements: column "${tableName}.${col.name}" has unsupported type "${type}" — ` +
      `add its format_type spelling to catalogType() in server/store/schemaDdl.ts.`
  );
}

/** A catalog type with any schema qualifier dropped: an enum is the same type either way. */
function unqualifiedType(type: string): string {
  const lowered = type.toLowerCase();
  const dot = lowered.lastIndexOf(".");
  return dot > 0 && /^[a-z_][a-z0-9_]*$/.test(lowered.slice(dot + 1)) ? lowered.slice(dot + 1) : lowered;
}

type ExpectedConstraint = { key: string; table: string; columns: string[]; label: string };

function expectedConstraints(configs: { cfg: TableConfig }[]): ExpectedConstraint[] {
  const constraints: ExpectedConstraint[] = [
    { key: "p:session:sid", table: "session", columns: ["sid"], label: 'primary key on "session" ("sid")' },
  ];
  for (const { cfg } of configs) {
    for (const col of cfg.columns) {
      if (col.primary) {
        constraints.push({
          key: `p:${cfg.name}:${col.name}`,
          table: cfg.name,
          columns: [col.name],
          label: `primary key on "${cfg.name}" ("${col.name}")`,
        });
      }
      if (col.isUnique) {
        constraints.push({
          key: `u:${cfg.name}:${col.name}`,
          table: cfg.name,
          columns: [col.name],
          label: `unique constraint on "${cfg.name}" ("${col.name}")`,
        });
      }
    }
    for (const pk of cfg.primaryKeys) {
      const columns = pk.columns.map((c) => c.name);
      constraints.push({
        key: `p:${cfg.name}:${columns.join(",")}`,
        table: cfg.name,
        columns,
        label: `primary key on "${cfg.name}" (${columns.map(quoteIdent).join(", ")})`,
      });
    }
    for (const [column, fk] of foreignKeysByColumn(cfg)) {
      const onDelete = fk.onDelete ?? "no action";
      const onUpdate = fk.onUpdate ?? "no action";
      constraints.push({
        key: `f:${cfg.name}.${column}->${fk.table}.${fk.column}:delete=${onDelete}:update=${onUpdate}`,
        table: cfg.name,
        columns: [column],
        label:
          `foreign key "${cfg.name}"."${column}" references "${fk.table}" ("${fk.column}") ` +
          `on delete ${onDelete}, on update ${onUpdate}`,
      });
    }
  }
  return constraints;
}

const describeColumn = (col: CatalogColumn) =>
  `${col.type}${col.notNull ? " NOT NULL" : ""}${col.hasDefault ? " with a default" : " with no default"}`;
const describeIndex = (idx: CatalogIndex) =>
  `${idx.unique ? "unique " : ""}${idx.method} index on "${idx.table}" (${idx.columns.join(", ")})` +
  `${idx.expression ? " with an expression" : ""}${idx.predicate ? " with a predicate" : ""}`;

/**
 * Refuses a database whose existing definitions drift from the baseline:
 * the additive statements would skip everything named here and serve on a
 * schema `shared/schema.ts` does not describe. Only what exists is judged —
 * what is missing is the statements' job, including a unique or foreign-key
 * constraint an `ADD COLUMN` is about to create with its column.
 */
function assertNoDrift(
  existing: SchemaCatalog,
  columns: ReadonlyMap<string, CatalogColumn>,
  indexes: ReadonlyMap<string, CatalogIndex>,
  constraints: ExpectedConstraint[]
): void {
  const drift: string[] = [];
  if (existing.columnDefinitions) {
    for (const [name, expected] of columns) {
      if (!existing.columns.has(name)) continue;
      const actual = existing.columnDefinitions.get(name);
      if (!actual) {
        drift.push(`column "${name}" has no catalog definition`);
      } else if (
        unqualifiedType(actual.type) !== expected.type ||
        actual.notNull !== expected.notNull ||
        actual.hasDefault !== expected.hasDefault
      ) {
        drift.push(`column "${name}" is ${describeColumn(actual)}, the baseline declares ${describeColumn(expected)}`);
      }
    }
  }
  if (existing.indexDefinitions) {
    for (const [name, expected] of indexes) {
      if (!existing.indexes.has(name)) continue;
      const actual = existing.indexDefinitions.get(name);
      if (!actual) {
        drift.push(`index "${name}" has no catalog definition`);
      } else if (
        actual.table !== expected.table ||
        actual.unique !== expected.unique ||
        actual.method !== expected.method ||
        actual.expression !== expected.expression ||
        actual.predicate !== expected.predicate ||
        actual.columns.length !== expected.columns.length ||
        actual.columns.some((column, i) => column !== expected.columns[i])
      ) {
        drift.push(`index "${name}" is a ${describeIndex(actual)}, the baseline declares a ${describeIndex(expected)}`);
      }
    }
  }
  if (existing.constraints) {
    for (const constraint of constraints) {
      const present =
        (existing.tables?.has(constraint.table) ?? false) &&
        constraint.columns.every((column) => existing.columns.has(`${constraint.table}.${column}`));
      if (present && !existing.constraints.has(constraint.key)) {
        drift.push(`missing ${constraint.label}`);
      }
    }
  }
  if (drift.length > 0) {
    throw new Error(
      `Database schema does not match the shared/schema.ts baseline: ${drift.join("; ")}. ` +
        `Boot will not rewrite an existing definition; fix the database as the migrator ` +
        `(docs/DEPLOY-RUNBOOK.md) or correct shared/schema.ts, then start the server again.`
    );
  }
}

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
  const configs = baselineConfigs();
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
  const expectedColumns = new Map<string, CatalogColumn>();
  const expectedIndexes = new Map<string, CatalogIndex>();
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
      expectedColumns.set(`${cfg.name}.${col.name}`, {
        type: catalogType(col, cfg.name),
        notNull: effectiveNotNull(cfg, col),
        hasDefault: col.hasDefault,
      });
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
      const plainColumns: string[] = [];
      let expression = false;
      const cols = idx.config.columns.map((c) => {
        if (is(c, SQL)) {
          expression = true;
          return indexExpression(c, indexName, cfg.name);
        }
        const colName = (c as { name?: string }).name;
        if (!colName) {
          throw new Error(
            `schemaStatements: index "${indexName}" on table "${cfg.name}" ` +
              `indexes neither a plain column nor a SQL expression — update ` +
              `schemaStatements() in server/store/schemaDdl.ts.`
          );
        }
        plainColumns.push(colName);
        const opClass = (c as { indexConfig?: { opClass?: string } }).indexConfig?.opClass;
        return quoteIdent(colName) + (opClass ? ` ${opClass}` : "");
      });
      // btree is Postgres' default and the only method the plain `.on(...)`
      // form can mean, so it is left implicit; anything else is named.
      const method = idx.config.method;
      const using = !method || method === "btree" ? "" : ` USING ${quoteIdent(method)}`;
      const predicate = idx.config.where
        ? renderSqlExpression(idx.config.where, `index "${indexName}"'s WHERE clause`, cfg.name)
        : undefined;
      expectedIndexes.set(indexName, {
        table: cfg.name,
        unique: Boolean(idx.config.unique),
        method: method ?? "btree",
        columns: plainColumns,
        expression,
        predicate: Boolean(idx.config.where),
      });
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
  for (const col of SESSION_COLUMNS) {
    expectedColumns.set(`session.${col.name}`, { type: col.type, notNull: true, hasDefault: false });
  }
  if (!existing.tables?.has("session")) {
    tableStatements.push(SESSION_TABLE);
  } else {
    for (const col of SESSION_COLUMNS) {
      if (!existing.columns.has(`session.${col.name}`)) {
        addColumnStatements.push(
          `ALTER TABLE "session" ADD COLUMN IF NOT EXISTS ${quoteIdent(col.name)} ${col.definition};`
        );
      }
    }
  }
  for (const { name, on, definition } of SESSION_INDEXES) {
    expectedIndexes.set(name, definition);
    ensureIndex(name, createIndex(false, name, on));
  }

  assertNoDrift(existing, expectedColumns, expectedIndexes, expectedConstraints(configs));

  return [
    ...enumStatements,
    ...sequenceStatements,
    ...tableStatements,
    ...addColumnStatements,
    ...indexStatements,
  ];
}

async function readCatalog(db: Pick<Pool, "query">): Promise<SchemaCatalog> {
  const { rows } = await db.query<{
    kind: string;
    name: string;
    definition: CatalogColumn | CatalogIndex | null;
  }>(
    `SELECT 'column' AS kind, t.relname || '.' || a.attname AS name,
            jsonb_build_object(
              'type', format_type(a.atttypid, a.atttypmod),
              'notNull', a.attnotnull,
              'hasDefault', d.adbin IS NOT NULL
            ) AS definition
       FROM pg_class t
       JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
       LEFT JOIN pg_attrdef d ON d.adrelid = t.oid AND d.adnum = a.attnum
      WHERE t.relnamespace = current_schema()::regnamespace AND t.relkind IN ('r', 'p')
     UNION ALL
     SELECT CASE c.relkind WHEN 'S' THEN 'sequence' ELSE 'table' END, c.relname, NULL::jsonb
       FROM pg_class c
      WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p', 'S')
     UNION ALL
     SELECT CASE WHEN i.indisvalid THEN 'index' ELSE 'invalid_index' END, c.relname,
            jsonb_build_object(
              'table', tbl.relname,
              'unique', i.indisunique,
              'method', am.amname,
              'columns', COALESCE(
                (SELECT jsonb_agg(a.attname ORDER BY k.ord)
                   FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
                   JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
                  WHERE k.attnum > 0),
                '[]'::jsonb
              ),
              'expression', EXISTS (SELECT 1 FROM unnest(i.indkey) AS k(attnum) WHERE k.attnum = 0),
              'predicate', i.indpred IS NOT NULL
            )
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indexrelid
       JOIN pg_class tbl ON tbl.oid = i.indrelid
       JOIN pg_am am ON am.oid = c.relam
      WHERE c.relnamespace = current_schema()::regnamespace
     UNION ALL
     SELECT 'constraint',
            CASE con.contype
              WHEN 'f' THEN 'f:' || tbl.relname || '.' || cols.names || '->' || ftbl.relname || '.' || fcols.names
                || ':delete=' || CASE con.confdeltype
                     WHEN 'c' THEN 'cascade' WHEN 'r' THEN 'restrict'
                     WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default' ELSE 'no action' END
                || ':update=' || CASE con.confupdtype
                     WHEN 'c' THEN 'cascade' WHEN 'r' THEN 'restrict'
                     WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default' ELSE 'no action' END
              ELSE con.contype::text || ':' || tbl.relname || ':' || cols.names
            END,
            NULL::jsonb
       FROM pg_constraint con
       JOIN pg_class tbl ON tbl.oid = con.conrelid
       LEFT JOIN pg_class ftbl ON ftbl.oid = con.confrelid
       CROSS JOIN LATERAL (
         SELECT string_agg(a.attname, ',' ORDER BY k.ord) AS names
           FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
       ) cols
       LEFT JOIN LATERAL (
         SELECT string_agg(a.attname, ',' ORDER BY k.ord) AS names
           FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum
       ) fcols ON con.contype = 'f'
      WHERE tbl.relnamespace = current_schema()::regnamespace AND con.contype IN ('p', 'u', 'f')
     UNION ALL
     SELECT 'enum_type', t.typname, NULL::jsonb
       FROM pg_type t
      WHERE t.typnamespace = current_schema()::regnamespace AND t.typtype = 'e'
     UNION ALL
     SELECT 'enum_value', t.typname || '.' || e.enumlabel, NULL::jsonb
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
    constraint: new Set(),
  };
  const columnDefinitions = new Map<string, CatalogColumn>();
  const indexDefinitions = new Map<string, CatalogIndex>();
  for (const row of rows) {
    sets[row.kind]?.add(row.name);
    if (row.kind === "column" && row.definition) {
      columnDefinitions.set(row.name, row.definition as CatalogColumn);
    }
    if (row.kind === "index" && row.definition) {
      indexDefinitions.set(row.name, row.definition as CatalogIndex);
    }
  }
  return {
    columns: sets.column!,
    indexes: sets.index!,
    invalidIndexes: sets.invalid_index!,
    tables: sets.table!,
    sequences: sets.sequence!,
    enumValues: sets.enum_value!,
    enumTypes: sets.enum_type!,
    columnDefinitions,
    indexDefinitions,
    constraints: sets.constraint!,
  };
}

/** Every index name the baseline declares, session indexes included. */
function baselineIndexNames(): Set<string> {
  const names = new Set<string>(SESSION_INDEXES.map((index) => index.name));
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
