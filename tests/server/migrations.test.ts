// tests/server/migrations.test.ts — migrations/ is what the server applies (server/store/migrate.ts),
// so a change to shared/schema.ts with no file for it is a column the database never gets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { LAUNCHED } from "../helpers/appendOnly.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const migrations = path.join(root, "migrations");
const files = readdirSync(migrations).filter((f) => f.endsWith(".sql"));

test("`npm run db:generate` has nothing to add to migrations/", () => {
  // drizzle-kit takes a relative --out only.
  const out = mkdtempSync(path.join(root, ".migrations-check-"));
  try {
    cpSync(migrations, out, { recursive: true });
    const kit = path.join(path.dirname(createRequire(import.meta.url).resolve("drizzle-kit")), "bin.cjs");
    const printed = execFileSync(
      process.execPath,
      [kit, "generate", "--dialect=postgresql", "--schema=./shared/schema.ts", `--out=./${path.basename(out)}`],
      { cwd: root, encoding: "utf8", stdio: "pipe" }
    );
    assert.deepEqual(
      readdirSync(out).filter((f) => f.endsWith(".sql")),
      files,
      `shared/schema.ts changed with no migration: run \`npm run ${LAUNCHED ? "db:generate" : "regen"}\`\n${printed}`
    );
    assert.match(printed, /No schema changes/, "drizzle-kit did not compare anything");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("no migration names the public schema", () => {
  // Tables land in the connection's own schema (each test run has one), and drizzle-kit writes
  // `"public".` before enum types and referenced tables: delete it from a new file.
  assert.deepEqual(files.filter((f) => readFileSync(path.join(migrations, f), "utf8").includes('"public".')), []);
});
