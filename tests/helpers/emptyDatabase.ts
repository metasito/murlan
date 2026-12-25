import type { TestContext } from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { db } from "../../server/store/db.ts";

const dialect = new PgDialect();

/** Answers every `execute` on `database` with no rows, and lists the statements asked for. */
export function emptyDatabase(t: TestContext, database = db()): { sql: string; params: unknown[] }[] {
  const statements: { sql: string; params: unknown[] }[] = [];
  t.mock.method(database, "execute", async (q: SQL) => {
    statements.push(dialect.sqlToQuery(q));
    return { rows: [], rowCount: 0 };
  });
  return statements;
}

/** Whether `param`, bound as a Date or an ISO string, is within a second of `at`. */
export const near = (param: unknown, at: number) =>
  Math.abs((param instanceof Date ? param.getTime() : Date.parse(String(param))) - at) <= 1_000;
