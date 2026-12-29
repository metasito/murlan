// tests/integration/dbRolesPg.test.ts — deploy/db-roles.sql against a real Postgres.
//
// tests/server/dbRoles.test.ts judges the script as written; this runs it.
// The script reassigns ownership of everything in public and revokes
// PUBLIC's access, so it only ever runs here against a disposable database
// whose name says so. MURLAN_DB_ROLES_PG_URL names one explicitly
// (.github/workflows/db-roles.yml provides one); otherwise the suite
// creates one on the cluster DATABASE_URL names and drops it after, so
// `npm test` in verify runs this suite instead of skipping it — a skip
// nothing else in the run passes is red (RULES.md 53). It never runs
// against DATABASE_URL's own database, which every other integration suite
// shares and must not have its ownership reassigned under it, and it
// refuses a cluster whose DATABASE_URL database does not say test rather
// than create and drop databases on a cluster nobody called disposable.
// Without either variable the suite skips, like every integration suite
// with no Postgres to run against.
//
// The roles are cluster-wide and fixed-named, so the suite is exclusive to
// its cluster: an advisory lock serialises runs that share one, and the
// created database's name is fixed so a run that died before its cleanup
// leaves leftovers the next run drops instead of colliding with. A run
// that leaves the roles behind breaks the next one either way: the guard
// test would find roles a refused run never created, and provisioning
// would start from somebody else's grants. Cleanup therefore runs before
// the probes are created and again in `after`, which node:test runs even
// when a test fails — and only ever after the disposable-database
// assertion has passed, so a mispointed URL is refused, never cleaned.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureSchema } from "../../server/store/migrate.ts";
import { Client } from "pg";

const explicitUrl = process.env.MURLAN_DB_ROLES_PG_URL ?? "";
const url = explicitUrl || (process.env.DATABASE_URL ?? "");
const skip = url ? false : "DATABASE_URL not set — skipping integration tests (unit tests still run)";
const DISPOSABLE = "murlan_roles_test";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = readFileSync(path.join(root, "deploy", "db-roles.sql"), "utf8");

let client: Client;
let maintenance: Client | undefined;
let database: string;
let disposable = false;
let created = false;

/**
 * Drop everything this suite creates: the two roles, what they own, the
 * privileges and default privileges that reference them, and the probe
 * objects if provisioning never handed them to the migrator. DROP OWNED BY
 * is the documented way to make a role droppable; it is safe here only
 * because the database is asserted disposable first, and the public schema
 * is handed back to the caller before it runs so the schema itself — which
 * a rerun needs — is not dropped with the migrator's objects.
 */
async function cleanup(): Promise<void> {
  if (!client || !disposable) return;
  // A failed script or test can leave the session in an aborted
  // transaction, where every cleanup statement would be refused in turn.
  await client.query("ROLLBACK").catch(() => {});
  await client.query(`
    DO $$
    DECLARE
      role_name text;
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public') THEN
        EXECUTE format('ALTER SCHEMA public OWNER TO %I', current_user);
      END IF;
      FOREACH role_name IN ARRAY ARRAY['murlan_runtime', 'murlan_migrator'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
          EXECUTE format('REVOKE ALL ON DATABASE %I FROM %I', current_database(), role_name);
          EXECUTE format('DROP OWNED BY %I CASCADE', role_name);
          EXECUTE format('DROP ROLE %I', role_name);
        END IF;
      END LOOP;
    END
    $$;
    DROP VIEW IF EXISTS public.roles_probe_view CASCADE;
    DROP FUNCTION IF EXISTS public.roles_probe_fn();
    DROP SEQUENCE IF EXISTS public.roles_probe_seq CASCADE;
    DROP TABLE IF EXISTS public.roles_probe CASCADE;
  `);
}

before(async () => {
  if (!url) return;
  if (explicitUrl) {
    client = new Client({ connectionString: explicitUrl });
    await client.connect();
    await client.query("SELECT pg_advisory_lock(hashtext('murlan_db_roles_pg'))");
  } else {
    maintenance = new Client({ connectionString: url });
    await maintenance.connect();
    const { rows: named } = await maintenance.query<{ db: string }>("SELECT current_database() AS db");
    assert.match(
      named[0].db,
      /test/,
      `refusing to create a disposable database on the cluster DATABASE_URL names (${named[0].db}): ` +
        "that database does not say test, so name a disposable one through MURLAN_DB_ROLES_PG_URL instead"
    );
    await maintenance.query("SELECT pg_advisory_lock(hashtext('murlan_db_roles_pg'))");
    if (named[0].db === DISPOSABLE) {
      // DATABASE_URL already names the disposable database; creating and
      // dropping it around the run would drop the connection naming it.
      client = maintenance;
      maintenance = undefined;
    } else {
      await maintenance.query(`DROP DATABASE IF EXISTS ${DISPOSABLE} WITH (FORCE)`);
      await maintenance.query(`CREATE DATABASE ${DISPOSABLE}`);
      created = true;
      const derived = new URL(url);
      derived.pathname = `/${DISPOSABLE}`;
      client = new Client({ connectionString: derived.toString() });
      await client.connect();
    }
  }
  const { rows } = await client.query<{ db: string }>("SELECT current_database() AS db");
  database = rows[0].db;
  assert.match(
    database,
    /test/,
    `refusing to run db-roles.sql against ${database}: this suite needs a disposable test database`
  );
  disposable = true;
  // Leftovers from a run that never reached its cleanup must not collide
  // with this one.
  await cleanup();
  // Objects from before provisioning, owned by the old single role and
  // granted wider than the split allows: the script must hand every kind —
  // table, view, sequence, function — to the migrator and normalise the
  // privileges on each, PUBLIC's included.
  await client.query(`
    CREATE TABLE public.roles_probe (id integer PRIMARY KEY);
    CREATE VIEW public.roles_probe_view AS SELECT id FROM public.roles_probe;
    CREATE SEQUENCE public.roles_probe_seq;
    CREATE FUNCTION public.roles_probe_fn() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;
    GRANT ALL ON TABLE public.roles_probe, public.roles_probe_view TO PUBLIC;
    GRANT ALL ON SEQUENCE public.roles_probe_seq TO PUBLIC;
    GRANT ALL ON FUNCTION public.roles_probe_fn() TO PUBLIC;
  `);
});

after(async () => {
  try {
    await cleanup();
  } finally {
    await client?.end().catch(() => {});
    if (maintenance) {
      try {
        if (created) await maintenance.query(`DROP DATABASE IF EXISTS ${DISPOSABLE} WITH (FORCE)`);
      } finally {
        // Ending the session releases the advisory lock.
        await maintenance.end().catch(() => {});
      }
    }
  }
});

async function runScript(expected: string | undefined): Promise<void> {
  if (expected === undefined) {
    await client.query("SELECT set_config('murlan.expected_database', '', false)");
  } else {
    await client.query("SELECT set_config('murlan.expected_database', $1, false)", [expected]);
  }
  try {
    await client.query(script);
  } catch (error) {
    // The script is one transaction; a refusal leaves it open and aborted,
    // and every later statement on this session would fail with that
    // instead of its own answer. Roll it back before reporting the refusal.
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

test("the wrong-database guard refuses before anything changes", { skip }, async () => {
  await assert.rejects(runScript(undefined), /expected_database is not set/);
  await assert.rejects(runScript("some_other_database"), /Refusing to reassign ownership/);
  const { rows } = await client.query(
    "SELECT 1 FROM pg_roles WHERE rolname IN ('murlan_migrator', 'murlan_runtime')"
  );
  assert.deepEqual(rows, [], "a refused run still created the roles");
});

test("provisioning creates NOLOGIN roles and migrator-owned objects, twice over", { skip }, async () => {
  await runScript(database);
  // Excess grants made by hand between runs, of every kind the normalisation
  // claims to take back. The second run is the re-provisioning a live
  // database gets; it must leave the intended set, not the widened one.
  await client.query(`
    GRANT ALL ON TABLE public.roles_probe, public.roles_probe_view TO PUBLIC;
    GRANT TRUNCATE, REFERENCES, TRIGGER ON TABLE public.roles_probe TO murlan_runtime;
    GRANT ALL ON TABLE public.roles_probe_view TO murlan_runtime;
    GRANT ALL ON SEQUENCE public.roles_probe_seq TO PUBLIC;
    GRANT UPDATE ON SEQUENCE public.roles_probe_seq TO murlan_runtime;
    GRANT EXECUTE ON FUNCTION public.roles_probe_fn() TO PUBLIC;
  `);
  await runScript(database);

  const { rows: roles } = await client.query<{ rolname: string; rolcanlogin: boolean; rolsuper: boolean }>(
    "SELECT rolname, rolcanlogin, rolsuper FROM pg_roles WHERE rolname LIKE 'murlan_%' ORDER BY rolname"
  );
  assert.deepEqual(
    roles.map((r) => [r.rolname, r.rolcanlogin, r.rolsuper]),
    [
      ["murlan_migrator", false, false],
      ["murlan_runtime", false, false],
    ],
    "roles are created NOLOGIN and unprivileged; LOGIN follows the password in the runbook"
  );

  const { rows: owners } = await client.query<{ relname: string; owner: string }>(
    `SELECT c.relname, r.rolname AS owner FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
      WHERE c.relnamespace = 'public'::regnamespace
        AND c.relname IN ('roles_probe', 'roles_probe_view', 'roles_probe_seq')
      ORDER BY c.relname`
  );
  assert.deepEqual(
    owners.map((o) => [o.relname, o.owner]),
    [
      ["roles_probe", "murlan_migrator"],
      ["roles_probe_seq", "murlan_migrator"],
      ["roles_probe_view", "murlan_migrator"],
    ],
    "prior tables, views and sequences change owner to the migrator"
  );

  const { rows: fnOwners } = await client.query<{ owner: string }>(
    `SELECT r.rolname AS owner FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'roles_probe_fn'`
  );
  assert.deepEqual(fnOwners, [{ owner: "murlan_migrator" }], "a prior function keeps its old owner");
});

test("the runtime role holds DML and nothing that changes schema", { skip }, async () => {
  const { rows } = await client.query<Record<string, boolean>>(
    `SELECT has_schema_privilege('murlan_runtime', 'public', 'CREATE') AS can_create,
            has_schema_privilege('murlan_runtime', 'public', 'USAGE') AS schema_usage,
            has_schema_privilege('public', 'public', 'USAGE') AS public_schema_usage,
            has_table_privilege('murlan_runtime', 'public.roles_probe', 'INSERT') AS can_insert,
            has_table_privilege('murlan_runtime', 'public.roles_probe', 'TRUNCATE') AS can_truncate,
            has_table_privilege('murlan_runtime', 'public.roles_probe', 'REFERENCES') AS can_reference,
            has_table_privilege('public', 'public.roles_probe', 'SELECT') AS public_table_read,
            has_table_privilege('murlan_runtime', 'public.roles_probe_view', 'SELECT') AS view_read,
            has_table_privilege('murlan_runtime', 'public.roles_probe_view', 'TRUNCATE') AS view_truncate,
            has_table_privilege('murlan_runtime', 'public.roles_probe_view', 'REFERENCES') AS view_references,
            has_table_privilege('public', 'public.roles_probe_view', 'SELECT') AS public_view_read,
            has_sequence_privilege('murlan_runtime', 'public.roles_probe_seq', 'USAGE') AS sequence_usage,
            has_sequence_privilege('murlan_runtime', 'public.roles_probe_seq', 'UPDATE') AS sequence_update,
            has_sequence_privilege('public', 'public.roles_probe_seq', 'USAGE') AS public_sequence_usage,
            has_function_privilege('murlan_runtime', 'public.roles_probe_fn()', 'EXECUTE') AS function_execute,
            has_function_privilege('public', 'public.roles_probe_fn()', 'EXECUTE') AS public_function_execute`
  );
  assert.deepEqual(rows[0], {
    can_create: false,
    schema_usage: true,
    public_schema_usage: false,
    can_insert: true,
    can_truncate: false,
    can_reference: false,
    public_table_read: false,
    view_read: true,
    view_truncate: false,
    view_references: false,
    public_view_read: false,
    sequence_usage: true,
    sequence_update: false,
    public_sequence_usage: false,
    function_execute: true,
    public_function_execute: false,
  });

  // The denials themselves, as the runtime role, inside a transaction that
  // rolls back: proving the split must not leave a probe behind.
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL ROLE murlan_runtime");
    await client.query("INSERT INTO public.roles_probe VALUES (1)");
    const { rows: view } = await client.query<{ id: number }>("SELECT id FROM public.roles_probe_view");
    assert.deepEqual(view, [{ id: 1 }], "the runtime role cannot read through the view it was granted");
    const { rows: fn } = await client.query<{ roles_probe_fn: number }>(
      "SELECT public.roles_probe_fn() AS roles_probe_fn"
    );
    assert.deepEqual(fn, [{ roles_probe_fn: 1 }], "the runtime role cannot execute the function it was granted");
    const { rows: lock } = await client.query<{ locked: boolean; unlocked: boolean }>(
      "SELECT pg_try_advisory_lock(1, 1) AS locked, pg_advisory_unlock(1, 1) AS unlocked"
    );
    assert.deepEqual(lock[0], { locked: true, unlocked: true }, "advisory locks stay available");
    await assert.rejects(client.query("CREATE TABLE public.roles_escape (id int)"), /permission denied/);
  } finally {
    await client.query("ROLLBACK");
  }
});

test("objects the migrator creates next are runtime-usable and never PUBLIC-usable", { skip }, async () => {
  // Default privileges, proved on every kind: a future table, view, sequence
  // and function. Created inside a transaction that rolls back, so the
  // proof leaves nothing for cleanup to find.
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL ROLE murlan_migrator");
    await client.query(`
      CREATE TABLE public.roles_future_probe (id integer PRIMARY KEY);
      CREATE VIEW public.roles_future_view AS SELECT id FROM public.roles_future_probe;
      CREATE SEQUENCE public.roles_future_seq;
      CREATE FUNCTION public.roles_future_fn() RETURNS integer LANGUAGE sql AS $$ SELECT 2 $$;
    `);
    const { rows } = await client.query<Record<string, boolean>>(
      `SELECT has_table_privilege('murlan_runtime', 'public.roles_future_probe', 'INSERT') AS table_insert,
              has_table_privilege('murlan_runtime', 'public.roles_future_probe', 'TRUNCATE') AS table_truncate,
              has_table_privilege('public', 'public.roles_future_probe', 'SELECT') AS public_table_read,
              has_table_privilege('murlan_runtime', 'public.roles_future_view', 'SELECT') AS view_read,
              has_table_privilege('public', 'public.roles_future_view', 'SELECT') AS public_view_read,
              has_sequence_privilege('murlan_runtime', 'public.roles_future_seq', 'USAGE') AS sequence_usage,
              has_sequence_privilege('murlan_runtime', 'public.roles_future_seq', 'UPDATE') AS sequence_update,
              has_sequence_privilege('public', 'public.roles_future_seq', 'USAGE') AS public_sequence_usage,
              has_function_privilege('murlan_runtime', 'public.roles_future_fn()', 'EXECUTE') AS function_execute,
              has_function_privilege('public', 'public.roles_future_fn()', 'EXECUTE') AS public_function_execute`
    );
    assert.deepEqual(rows[0], {
      table_insert: true,
      table_truncate: false,
      public_table_read: false,
      view_read: true,
      public_view_read: false,
      sequence_usage: true,
      sequence_update: false,
      public_sequence_usage: false,
      function_execute: true,
      public_function_execute: false,
    });
  } finally {
    await client.query("ROLLBACK");
  }
});

test("the migrator applies migrations/, and the runtime role boots only on a database holding them", { skip }, async () => {
  const before = process.env.DATABASE_URL;
  const bootAs = async (role: string) => {
    const at = new URL(explicitUrl ?? url!);
    at.pathname = `/${database}`;
    at.searchParams.set("options", `-c role=${role}`);
    process.env.DATABASE_URL = at.toString();
    await ensureSchema();
  };
  try {
    await assert.rejects(bootAs("murlan_runtime"), /behind migrations/);
    await bootAs("murlan_migrator");
    await bootAs("murlan_runtime");
    // A re-provisioning of the migrated database, the ledger's own sequence included.
    await runScript(database);
  } finally {
    process.env.DATABASE_URL = before;
  }
});
