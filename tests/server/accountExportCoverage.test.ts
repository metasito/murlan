// A table that names an account and is missing from the export is data a player asked for and
// was not given. Every table whose foreign key reaches `users` is either a section of the export
// or set aside with its reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../../shared/schema.ts";
import { EXPORT_SECTIONS, NOT_EXPORTED } from "../../server/http/exportAccount.ts";

const tables = (Object.values(schema) as unknown[]).filter((v): v is PgTable => v instanceof PgTable);

function namesAnAccount(table: PgTable): boolean {
  return getTableConfig(table).foreignKeys.some((fk) => fk.reference().foreignTable === schema.users);
}

test("every table that names an account is exported or set aside with a reason", () => {
  const naming = tables.filter(namesAnAccount).map((t) => getTableConfig(t).name);
  assert.ok(naming.length >= 10 && naming.includes("friends"), `the scan found only ${naming.join(", ")}`);
  const covered = new Set([...Object.keys(EXPORT_SECTIONS), ...Object.keys(NOT_EXPORTED)]);
  assert.deepEqual(naming.filter((name) => !covered.has(name)), [], "a table naming an account is in neither list");
});

test("the account itself and the replays, which hold ids in jsonb rather than a foreign key, are exported", () => {
  assert.ok("users" in EXPORT_SECTIONS);
  assert.ok("round_replays" in EXPORT_SECTIONS);
});

test("each set-aside table says why", () => {
  for (const [name, reason] of Object.entries(NOT_EXPORTED)) assert.ok(reason.length > 20, `${name} gives no reason`);
  const overlap = Object.keys(NOT_EXPORTED).filter((name) => name in EXPORT_SECTIONS);
  assert.deepEqual(overlap, []);
});

test("a set-aside column names an exported table's own reference to an account", () => {
  const columnKeys = Object.keys(NOT_EXPORTED).filter((key) => key.includes("."));
  assert.ok(columnKeys.includes("player_reports.reported_id"), "the reports against a player are no longer set aside");
  for (const key of columnKeys) {
    const [tableName, columnName] = key.split(".");
    const table = tables.find((t) => getTableConfig(t).name === tableName);
    assert.ok(table && tableName! in EXPORT_SECTIONS, `${key}: ${tableName} is not an exported table`);
    const accountColumns = getTableConfig(table)
      .foreignKeys.filter((fk) => fk.reference().foreignTable === schema.users)
      .flatMap((fk) => fk.reference().columns.map((c) => c.name));
    assert.ok(accountColumns.includes(columnName!), `${key}: ${columnName} is not a column of ${tableName} naming an account`);
  }
});
