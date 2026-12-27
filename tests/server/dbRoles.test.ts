// tests/server/dbRoles.test.ts — deploy/db-roles.sql grants what the role split intends.
//
// There is no database in this suite, so this judges the script as written:
// the runtime role's privileges are enumerated and capped, because the whole
// point of the split is what a compromised app process cannot do. The denial
// itself is proved against a real server in
// tests/integration/dbRolesPg.test.ts, which verify runs in `npm test`
// against a disposable database it creates and
// .github/workflows/db-roles.yml runs against a Postgres service;
// docs/DEPLOY-RUNBOOK.md § "Database roles"
// gives the non-mutating checks to run on a deployed one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const sql = readFileSync(path.join(root, "deploy", "db-roles.sql"), "utf8");
const flat = sql.replace(/\s+/g, " ");
const statements = sql
  .replace(/--[^\n]*/g, "")
  .split(";")
  .map((s) => s.replace(/\s+/g, " ").trim())
  .filter(Boolean);

test("the script creates a migrator and a runtime role, neither of them privileged", () => {
  assert.ok(statements.length >= 10, `read only ${statements.length} statements; the parse is broken`);
  for (const role of ["murlan_migrator", "murlan_runtime"]) {
    // NOLOGIN, not LOGIN: a login role with no password still authenticates
    // wherever pg_hba trusts the connection. LOGIN is granted in the runbook
    // only after the password is set.
    assert.match(sql, new RegExp(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`));
    assert.doesNotMatch(sql, new RegExp(`CREATE ROLE ${role} LOGIN\\b`));
  }
  assert.doesNotMatch(sql, /PASSWORD\s+'/i, "a password in the script is a committed credential");
});

test("the runtime role gets DML and nothing that changes the schema", () => {
  const grants = statements.filter((s) => /^GRANT\b/i.test(s) && /\bTO murlan_runtime\b/i.test(s));
  assert.ok(grants.length >= 3, `found only ${grants.length} runtime grants`);
  const allowed = new Set(["SELECT", "INSERT", "UPDATE", "DELETE", "USAGE", "CONNECT", "EXECUTE"]);
  for (const grant of grants) {
    const privileges = /^GRANT (.+?) ON\b/i.exec(grant)?.[1] ?? "";
    for (const privilege of privileges.split(",").map((p) => p.trim().toUpperCase())) {
      assert.ok(allowed.has(privilege), `runtime role granted ${privilege}: ${grant}`);
    }
  }
  assert.ok(grants.some((g) => /GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public/i.test(g)));
  assert.ok(grants.some((g) => /GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public/i.test(g)));
  assert.ok(grants.some((g) => /GRANT USAGE ON SCHEMA public/i.test(g)));
  assert.ok(
    grants.some((g) => /GRANT EXECUTE ON ALL ROUTINES IN SCHEMA public/i.test(g)),
    "functions in public are not granted to the runtime role, so revoking PUBLIC would strand it"
  );
});

test("privileges are normalised, not added to: PUBLIC and excess runtime grants are taken back", () => {
  // A grant-only script leaves whatever was there before it: PUBLIC EXECUTE
  // is every function's birthright, and a hand-made TRUNCATE or sequence
  // UPDATE grant to the runtime role would survive every re-run. Each object
  // kind — tables and views together, sequences, routines — is revoked from
  // both before the intended set is granted back, in that order.
  for (const [kind, grantText] of [
    ["TABLES", "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO murlan_runtime"],
    ["SEQUENCES", "GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO murlan_runtime"],
    ["ROUTINES", "GRANT EXECUTE ON ALL ROUTINES IN SCHEMA public TO murlan_runtime"],
  ]) {
    const revoke = flat.indexOf(`REVOKE ALL ON ALL ${kind} IN SCHEMA public FROM PUBLIC, murlan_runtime`);
    assert.ok(revoke !== -1, `ALL ${kind} is never revoked from PUBLIC and the runtime role`);
    assert.ok(flat.indexOf(grantText) > revoke, `the ${kind} grant does not follow its normalising revoke`);
  }
  assert.match(sql, /REVOKE ALL ON SCHEMA public FROM PUBLIC/,
    "PUBLIC keeps USAGE on public, so schema access is inherited rather than granted");
});

test("the migrator owns the schema and everything in it, so only it can run DDL", () => {
  assert.match(sql, /ALTER SCHEMA public OWNER TO murlan_migrator/);
  // One ownership loop over every relation kind, views and sequences
  // included: a kind it skipped would keep the old owner as a second DDL
  // role. Routines are the second loop, identity arguments and all, or two
  // overloads would collide on the bare name.
  for (const kind of ["'r'", "'p'", "'v'", "'m'", "'S'"]) {
    assert.ok(sql.includes(kind), `the ownership loop does not cover relkind ${kind}`);
  }
  assert.match(sql, /WHEN 'v' THEN 'VIEW'/);
  assert.match(sql, /WHEN 'm' THEN 'MATERIALIZED VIEW'/);
  assert.match(sql, /WHEN 'S' THEN 'SEQUENCE'/);
  assert.match(sql, /ALTER ROUTINE %I\.%I\(%s\) OWNER TO murlan_migrator/);
  assert.match(sql, /pg_get_function_identity_arguments/);
  assert.match(sql, /deptype = 'e'/,
    "extension members are not excepted, so an extension function in public rolls provisioning back");
});

test("future objects the migrator creates are usable by the runtime role without a re-grant", () => {
  // ON TABLES is future views and materialized views too, ON ROUTINES future
  // functions and procedures; each default is normalised (revoked from
  // PUBLIC and the runtime role) before the intended grant, or a widened
  // default survives the re-run that was supposed to take it back.
  for (const [kind, grant] of [
    ["TABLES", "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO murlan_runtime"],
    ["SEQUENCES", "GRANT USAGE, SELECT ON SEQUENCES TO murlan_runtime"],
    ["ROUTINES", "GRANT EXECUTE ON ROUTINES TO murlan_runtime"],
  ]) {
    const revoke = flat.indexOf(
      `ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public REVOKE ALL ON ${kind} FROM PUBLIC, murlan_runtime`
    );
    assert.ok(revoke !== -1, `future ${kind} defaults are never normalised`);
    const granted = flat.indexOf(
      `ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public ${grant}`
    );
    assert.ok(granted > revoke, `future ${kind} are granted before their default is normalised`);
  }
  // Per-schema defaults add to the global ones: only a global revoke takes
  // the EXECUTE Postgres grants PUBLIC on every new function.
  assert.ok(
    flat.includes("ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator REVOKE EXECUTE ON ROUTINES FROM PUBLIC"),
    "future functions stay PUBLIC-executable: the schema-scoped revoke cannot reach the global default"
  );
});

test("the roles workflow runs on every file that can change the split", () => {
  const workflow = readFileSync(
    path.join(root, ".github", "workflows", "db-roles.yml"),
    "utf8"
  );
  // Twice each: the pull_request list and the push list are separate copies,
  // and a path added to one alone leaves the other event unchecked. The
  // baseline DDL lives in schemaDdl.ts, and the schema decides which object
  // kinds the roles must cover.
  for (const input of [
    "deploy/db-roles.sql",
    "server/store/schemaDdl.ts",
    "shared/schema.ts",
    "scripts/migrateSchema.ts",
    "tests/integration/dbRolesPg.test.ts",
    "tests/server/dbRoles.test.ts",
    ".github/workflows/db-roles.yml",
  ]) {
    const occurrences = workflow.split(`- "${input}"`).length - 1;
    assert.equal(occurrences, 2, `db-roles.yml triggers on ${input} ${occurrences} times, not on both events`);
  }
});

test("advisory locks stay available to the runtime role", () => {
  // pg_advisory_lock and friends are executable by PUBLIC; the ownership and
  // schema locks depend on that, so the script must not revoke it.
  assert.doesNotMatch(statements.join(";"), /REVOKE[^;]*pg_(try_)?advisory/i);
  assert.match(sql, /advisory/i, "the script should say why no lock grant appears");
});

test("the migrate entrypoint refuses to run without the migrator credential", () => {
  const migrate = readFileSync(path.join(root, "scripts", "migrateSchema.ts"), "utf8");
  assert.match(migrate, /MIGRATOR_DATABASE_URL/);
  assert.match(migrate, /ensureSchema\(\)/);
});

test("the script is one transaction, guarded before it changes anything", () => {
  const body = sql.replace(/--[^\n]*/g, "");
  assert.match(body.trim(), /^BEGIN;/, "a failure part-way must leave nothing behind");
  assert.match(body.trim(), /COMMIT;$/, "the transaction is never closed");
  const guard = body.indexOf("murlan.expected_database");
  assert.ok(guard > body.indexOf("BEGIN;"), "the wrong-database guard runs inside the transaction");
  assert.ok(guard < body.indexOf("CREATE ROLE"), "the guard runs before the first change");
  assert.match(sql, /expected <> current_database\(\)/, "a named database that is not this one is refused");
  assert.match(sql, /'postgres', 'template0', 'template1'/, "a maintenance database is refused");
});

test("the runbook provisions in order and proves it without mutating anything", () => {
  const runbook = readFileSync(path.join(root, "docs", "DEPLOY-RUNBOOK.md"), "utf8");
  const roles = runbook.slice(runbook.indexOf("## Database roles"), runbook.indexOf("## Moving Postgres"));
  assert.ok(roles.length > 500, "the Database roles section was not found");
  const script = roles.indexOf("deploy/db-roles.sql");
  const password = roles.indexOf("\\password murlan_runtime");
  const login = roles.indexOf("ALTER ROLE murlan_runtime LOGIN");
  assert.ok(script !== -1 && password > script, "the script runs before any password is set");
  assert.ok(login > password, "LOGIN is granted before the password exists");
  assert.match(roles, /murlan\.expected_database/, "the runbook command does not name the database");
  assert.match(roles, /has_schema_privilege\('murlan_runtime', 'public', 'CREATE'\)/);
  assert.doesNotMatch(roles, /CREATE TABLE public\.probe|ADD COLUMN probe/,
    "a proof that mutates the database it is proving is a cleanup somebody forgets");
});
