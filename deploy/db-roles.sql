-- Least-privilege database roles (ADR-0033).
--
--   murlan_migrator  owns the schema and everything in it; the only role that
--                    can run DDL, so the only one that applies migrations/
--                    (scripts/database/migrateSchema.ts, or a boot on its credential).
--   murlan_runtime   the server's day-to-day role: DML on the tables and
--                    views, usage of the sequences, execute on the functions
--                    in public. It boots on a database that already holds
--                    every migration (boot then runs no DDL) and cannot
--                    change the schema it serves.
--
-- Run as the database owner or a superuser, naming the database you mean to
-- change, and re-run freely: every statement is idempotent, and the whole
-- script is one transaction, so a failure part-way leaves nothing behind —
-- no half-provisioned role with CONNECT and no schema to use it on.
--
--   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -c "SELECT set_config('murlan.expected_database', '<database name>', false)" \
--     -f deploy/db-roles.sql
--
-- The expected-database setting is the wrong-database guard: this script
-- revokes PUBLIC's CONNECT and CREATE and reassigns ownership of everything
-- in public, so pointing it at the wrong database is not a mistake to make
-- quietly. It refuses to run until the caller has named the database it is
-- connected to, and refuses when the two disagree.
--
-- No passwords here, ever, and the roles are created NOLOGIN: a LOGIN role
-- with no password can still authenticate wherever the server's pg_hba
-- trusts the connection, so "no password yet" is not the safe side it
-- reads as. Set each role's password from the secret store and only then
-- grant LOGIN (docs/operations/DEPLOY-RUNBOOK.md § "Database roles"), one password per
-- role, so a leaked runtime credential is not also the migrator's. A re-run
-- never touches an existing role's LOGIN or password, so re-provisioning a
-- live database cannot lock the server out.
--
-- Advisory locks need no grant: pg_advisory_lock, pg_try_advisory_lock and
-- hashtext live in pg_catalog and are executable by PUBLIC, and table
-- ownership plus the schema lock depend on that. The routine revokes below
-- are scoped to schema public, so nothing here revokes it. Predecessor
-- termination
-- (pg_terminate_backend) works because every runtime session is the same
-- role; it needs no pg_signal_backend membership.

BEGIN;

-- Preflight: the right database, and a caller who can actually finish.
-- Checked before anything changes, so the refusal names the problem instead
-- of surfacing as a permission error half-way through (the transaction
-- would roll that back too, but with a worse message).
DO $$
DECLARE
  expected text := current_setting('murlan.expected_database', true);
BEGIN
  IF expected IS NULL OR expected = '' THEN
    RAISE EXCEPTION 'db-roles.sql: murlan.expected_database is not set. Name the database you mean to change first: SELECT set_config(''murlan.expected_database'', ''<database name>'', false);';
  END IF;
  IF expected <> current_database() THEN
    RAISE EXCEPTION 'db-roles.sql: connected to database %, but murlan.expected_database names %. Refusing to reassign ownership and revoke PUBLIC access on a database nobody named.',
      current_database(), expected;
  END IF;
  IF current_database() IN ('postgres', 'template0', 'template1') THEN
    RAISE EXCEPTION 'db-roles.sql: % is a maintenance database, not the application''s. Refusing.', current_database();
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles
     WHERE rolname = current_user AND (rolsuper OR rolcreaterole)
  ) THEN
    RAISE EXCEPTION 'db-roles.sql: % can neither create roles nor act as superuser; run as the database owner or a superuser.', current_user;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba
     WHERE d.datname = current_database() AND (r.rolname = current_user OR pg_has_role(current_user, r.rolname, 'MEMBER'))
  ) AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper) THEN
    RAISE EXCEPTION 'db-roles.sql: % does not own database %; run as its owner or a superuser.', current_user, current_database();
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'murlan_migrator') THEN
    CREATE ROLE murlan_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'murlan_runtime') THEN
    CREATE ROLE murlan_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

-- Belt to the connection options' braces: a session that somehow connects
-- without the server's timezone=UTC pin still reads and writes UTC.
ALTER ROLE murlan_migrator SET timezone = 'UTC';
ALTER ROLE murlan_runtime SET timezone = 'UTC';

-- Only the two roles may connect at all.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO murlan_migrator', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO murlan_runtime', current_database());
  -- drizzle's migrator opens with CREATE SCHEMA IF NOT EXISTS, which Postgres refuses without
  -- this even when the schema is there.
  EXECUTE format('GRANT CREATE ON DATABASE %I TO murlan_migrator', current_database());
  EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', current_database());
END
$$;

-- The migrator owns the schema; the runtime role may use it and create
-- nothing in it. PUBLIC loses the USAGE and CREATE it historically held on
-- public, so schema access is the runtime role's explicit grant and nobody
-- else's inheritance.
ALTER SCHEMA public OWNER TO murlan_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM murlan_runtime;
GRANT USAGE ON SCHEMA public TO murlan_runtime;

-- Everything already there changes owner to the migrator, so a table created
-- by the old single app role does not stay runtime-writable at the DDL level.
-- Views, materialized views, sequences and routines get the same treatment
-- as tables: an object kind this loop skipped would keep its old owner, and
-- with it a second role that can run DDL on part of the schema. Extension
-- members are the one exception — their owner is the extension's to set, and
-- ALTER ... OWNER on one is an error that would roll the whole script back;
-- the privilege normalisation below still covers them.
DO $$
DECLARE
  obj record;
BEGIN
  FOR obj IN
    SELECT c.relname AS name, c.relkind AS kind, r.rolname AS owner
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_roles r ON r.oid = c.relowner
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
       AND NOT EXISTS (
         -- A column's own sequence (the migration ledger's id) follows its table's owner, and
         -- ALTER on it alone is an error.
         SELECT 1 FROM pg_depend d WHERE d.objid = c.oid
            AND (d.deptype = 'e' OR (c.relkind = 'S' AND d.deptype IN ('a', 'i')))
       )
  LOOP
    IF obj.owner <> 'murlan_migrator' THEN
      EXECUTE format(
        'ALTER %s %I.%I OWNER TO murlan_migrator',
        CASE obj.kind
          WHEN 'v' THEN 'VIEW'
          WHEN 'm' THEN 'MATERIALIZED VIEW'
          WHEN 'S' THEN 'SEQUENCE'
          ELSE 'TABLE'
        END,
        'public', obj.name
      );
    END IF;
  END LOOP;
  FOR obj IN
    SELECT p.proname AS name,
           pg_get_function_identity_arguments(p.oid) AS args,
           r.rolname AS owner
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      JOIN pg_roles r ON r.oid = p.proowner
     WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
       AND NOT EXISTS (
         SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
       )
  LOOP
    IF obj.owner <> 'murlan_migrator' THEN
      EXECUTE format('ALTER ROUTINE %I.%I(%s) OWNER TO murlan_migrator', 'public', obj.name, obj.args);
    END IF;
  END LOOP;
  FOR obj IN
    SELECT t.typname AS name
      FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typtype = 'e'
       AND NOT EXISTS (
         SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e'
       )
  LOOP
    EXECUTE format('ALTER TYPE %I.%I OWNER TO murlan_migrator', 'public', obj.name);
  END LOOP;
END
$$;

-- The runtime role's whole privilege set, normalised rather than added to:
-- everything is revoked from PUBLIC and from the runtime role first, then
-- exactly the intended set is granted back, so a re-run also takes back an
-- excess grant somebody made by hand (TRUNCATE on a table, UPDATE — setval —
-- on a sequence, PUBLIC EXECUTE on a function, which is every function's
-- birthright until it is revoked). ALL TABLES covers views and materialized
-- views in Postgres, so a view is normalised with the tables and the runtime
-- role's DML on it is the same DML, no wider. TRUNCATE, REFERENCES and
-- TRIGGER are deliberately absent from the grant: they are schema-adjacent
-- powers DML does not need.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, murlan_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, murlan_runtime;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM PUBLIC, murlan_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO murlan_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO murlan_runtime;
GRANT EXECUTE ON ALL ROUTINES IN SCHEMA public TO murlan_runtime;

-- What the migrator creates next is runtime-usable without a re-grant, and
-- nothing it creates is PUBLIC-usable by default: the default privileges are
-- normalised the same way as the existing objects above, revoked from PUBLIC
-- and the runtime role before the intended set is granted, so a default
-- somebody widened by hand does not survive a re-run either. ON TABLES
-- covers future views and materialized views, ON ROUTINES future functions
-- and procedures. Re-run the script after any manual DDL done as another
-- role, so its objects get the same ownership and grants.
ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, murlan_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO murlan_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, murlan_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO murlan_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public
  REVOKE ALL ON ROUTINES FROM PUBLIC, murlan_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator IN SCHEMA public
  GRANT EXECUTE ON ROUTINES TO murlan_runtime;
-- Per-schema defaults are added to the global ones, so the schema-scoped
-- revoke above cannot take away the EXECUTE on functions Postgres grants
-- PUBLIC by global default; only a global revoke removes it.
ALTER DEFAULT PRIVILEGES FOR ROLE murlan_migrator
  REVOKE EXECUTE ON ROUTINES FROM PUBLIC;

COMMIT;
