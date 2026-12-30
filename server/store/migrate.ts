/**
 * Applies the SQL files under `migrations/` at boot, with drizzle's migrator, under an advisory
 * lock (ADR-0033). A database holding them all runs no DDL, which is what lets the DML-only
 * runtime role boot on it (deploy/db-roles.sql). A database ahead of this build boots too: the
 * release before it is still serving while a new one starts.
 *
 * The ledger sits in the connection's own schema, beside the tables it describes.
 */
import path from "node:path";
import type { Client } from "pg";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { logger } from "../shared/logger.ts";
import { createClient } from "./pool.ts";

/** Read from the working directory, like the other files the server ships with. */
const migrationsFolder = path.resolve("migrations");
const LEDGER = "__drizzle_migrations";
/** The two-key form, which keeps it out of the one-key space room ownership locks in. */
const SCHEMA_LOCK_CLASS = 0x6d75726c;

/** A connected `murlan-ddl` client: no statement timeout, a 3 s lock timeout. */
export async function openDdlClient(): Promise<Client> {
  const client = createClient("ddl", (err) => logger.error({ err }, "Schema connection failed"));
  try {
    await client.connect();
    // pg leaves a zero timeout out of the startup packet, so a role's or database's own
    // statement_timeout would otherwise cut a long migration.
    await client.query("SET statement_timeout = 0");
  } catch (err) {
    await client.end().catch(() => {});
    throw err;
  }
  return client;
}

/** The migrations on disk that the ledger in `schema` does not record. */
async function unapplied(client: Client, schema: string): Promise<number> {
  const ledger = `"${schema.replace(/"/g, '""')}"."${LEDGER}"`;
  const { rows: [found] } = await client.query<{ found: boolean }>("SELECT to_regclass($1) IS NOT NULL AS found", [ledger]);
  const applied = found?.found
    ? (await client.query<{ hash: string }>(`SELECT hash FROM ${ledger}`)).rows.map((r) => r.hash)
    : [];
  return readMigrationFiles({ migrationsFolder }).filter((m) => !applied.includes(m.hash)).length;
}

export async function ensureSchema(): Promise<void> {
  const client = await openDdlClient();
  try {
    const { rows: [row] } = await client.query<{ schema: string }>("SELECT current_schema() AS schema");
    const schema = row!.schema;
    if ((await unapplied(client, schema)) === 0) return;
    // Waiting for another instance's run is not the lock timeout's to cut short.
    await client.query("SET lock_timeout = 0");
    await client.query("SELECT pg_advisory_lock($1, hashtext(current_schema()))", [SCHEMA_LOCK_CLASS]);
    await client.query("RESET lock_timeout");
    await migrate(drizzle(client), { migrationsFolder, migrationsSchema: schema });
    // drizzle applies only what is newer than the last row, so a file merged with an older
    // timestamp, or a database made from other files, would otherwise be served on unnoticed.
    const left = await unapplied(client, schema);
    if (left > 0) {
      throw new Error(
        `The database does not match migrations/: ${left} migration(s) are not recorded in it and ` +
          `drizzle skipped them as older than its last one. Regenerate them on top of the newest, ` +
          `or recreate a development database (docs/operations/DEPLOY-RUNBOOK.md § "Schema migrations").`
      );
    }
    logger.info("Database schema migrated");
  } catch (err) {
    // drizzle wraps the driver's error, which holds the code.
    const code = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
    if (code === "42501") {
      throw new Error(
        `The database is behind migrations/ and this role may not change it. Apply them with the ` +
          `migrator role (scripts/database/migrateSchema.ts, docs/operations/DEPLOY-RUNBOOK.md § "Database roles").`,
        { cause: err }
      );
    }
    throw err;
  } finally {
    // Ending the session releases the advisory lock.
    await client.end().catch((err: unknown) => logger.warn({ err }, "Could not close the schema connection"));
  }
}
