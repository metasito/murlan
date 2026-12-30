# ADR-0033: The schema is generated migration files, applied at boot

**Status:** Accepted
**Date:** 2026-12-29

## Context

ADR-0028 derived one baseline from `shared/schema.ts` at boot, with a schema engine of our own,
and said versioned files replace it before the first change live data cannot take additively.
ADR-0032 decision 5 brings that forward to before launch. The owner asked for existing,
maintained tools and whatever is easiest for one person to run, over our own code. There is no
deployed database, so no history has to be carried.

## Decision

1. **`drizzle-kit generate` writes `migrations/`** from `shared/schema.ts`: one baseline to start,
   and a custom migration for what the schema does not declare (connect-pg-simple's `session`).
   The DDL derivation, its catalog drift checks and `drizzle-kit push` are deleted.
2. **drizzle's migrator applies them at boot**, under an advisory lock, before the server
   listens, on a connection of its own. `npm run db:migrate` is the same run as the migrator role.
3. **A boot with nothing to apply runs no DDL**, so the DML-only runtime role boots. Boot refuses
   a database that is behind and that the role may not change, and one whose ledger is missing a
   file drizzle skipped as older than the last. A database ahead of the build is served.
4. **Squawk lints the SQL in CI**, and a test fails when `shared/schema.ts` and `migrations/`
   disagree.
5. **The roles** are ADR-0028 decision 5's. The migrator also needs `CREATE` on the database,
   which drizzle's migrator asks for.

Until launch the baseline is the only file, custom SQL included, and is regenerated rather than
added to (`docs/operations/HOSTING.md` § Before launch).

## Consequences

- A schema change is two files in one commit: the schema and its generated SQL.
- Files are applied in one transaction: a failed migration leaves nothing behind, and an index
  cannot be built `CONCURRENTLY` in one (`docs/operations/DEPLOY-RUNBOOK.md` § "Pre-create a big index").
- drizzle-kit qualifies enum types and referenced tables with `"public".`; it is deleted by hand,
  because every test run has a schema of its own.
- Column types and constraints of an existing database are no longer compared at boot: the ledger
  is the record of what it holds.
- `MURLAN_SCHEMA_DDL_TIMEOUT_MS` is gone. A migration waits at most 3 s for a table lock.
