/**
 * Read-only: dumps the whole database to a file, for the pre-deploy backup
 * `docs/DEPLOY-RUNBOOK.md` § Rolling back restores from.
 *
 * The `session` table IS included, deliberately. It is absent from
 * `shared/schema.ts` and excluded from drizzle-kit by `tablesFilter`, so a
 * schema-driven dump would miss it — but the documented restore is
 * `DROP SCHEMA public CASCADE` followed by this file, and connect-pg-simple
 * runs with `createTableIfMissing:false`. A dump without `session` therefore
 * restores into a server that cannot store a login. Dumping the whole database
 * rather than a table list is what keeps that true when a table is added.
 *
 * Usage:  node scripts/backup-db.mjs [outfile]
 *         npm run db:backup
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { dumpName } from "./backupNaming.mjs";
import { childEnv } from "./backupOps.mjs";

if (!process.env.DATABASE_URL) {
  console.error(
    "DATABASE_URL is not set. Run this in a shell that has it.\n" + "Nothing was written."
  );
  process.exit(1);
}

const outfile = path.resolve(process.argv[2] ?? path.join("backups", dumpName(new Date())));

// Not the dump's own name until it is whole: prune-backups.mjs keeps the newest name it knows, whatever is in it.
const partial = `${outfile}.partial`;

mkdirSync(path.dirname(outfile), { recursive: true });

/** The URL without its password, which any user of the machine reads in `ps`; libpq takes that from PGPASSWORD. */
function withoutPassword(databaseUrl) {
  if (!URL.canParse(databaseUrl)) return { url: databaseUrl, env: {} };
  const url = new URL(databaseUrl);
  const password = url.searchParams.get("password") ?? decodeURIComponent(url.password);
  url.password = "";
  // Not searchParams.delete: it rewrites every other parameter's spaces as `+`, which libpq reads as a plus.
  url.search = url.search.replace(/(?<=[?&])password=[^&]*&?/, "");
  return { url: url.toString(), env: password ? { PGPASSWORD: password } : {} };
}

function fail(message) {
  rmSync(partial, { force: true });
  console.error(message);
  process.exit(1);
}

const target = withoutPassword(process.env.DATABASE_URL);

const { error, status } = spawnSync(
  "pg_dump",
  // pg_dump's documented order, and the only one its Windows build accepts.
  ["--no-owner", "--no-privileges", "-f", partial, target.url],
  { stdio: ["ignore", "inherit", "inherit"], env: childEnv(process.env, target.env) }
);

if (error?.code === "ENOENT") {
  const { postgres } = JSON.parse(readFileSync(new URL("../deploy/runtime.json", import.meta.url), "utf8"));
  fail(
    `pg_dump is not on PATH. Install a Postgres ${postgres} client (deploy/runtime.json \`postgres\`)\n` +
      "matching the server's major version. Nothing was written."
  );
}
if (error || status !== 0) {
  fail(`\npg_dump failed (${error?.message ?? `exit ${status}`}), and what it wrote was deleted. Do not deploy.`);
}

// pg_dump exits 0 having written nothing if the connection dies mid-stream, and
// the runbook is about to trust this file.
const { size } = statSync(partial, { throwIfNoEntry: false }) ?? {};
if (!size) {
  fail("\npg_dump reported success but wrote nothing. Do not deploy.");
}
renameSync(partial, outfile);

console.log(`\nWrote ${outfile} (${(size / 1024).toFixed(0)} KB), session table included.`);
console.log("Restore: docs/DEPLOY-RUNBOOK.md § Rolling back.");
