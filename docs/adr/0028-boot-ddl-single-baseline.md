# ADR-0028: Boot DDL applies one baseline, with no schema history

**Status:** Superseded by ADR-0033
**Date:** 2026-12-27

## Context

`server/store/schemaDdl.ts` is the only thing that creates tables, at boot, from
`shared/schema.ts`. The app has never been in production and holds no real accounts, so there
is no deployed schema to migrate from and no history worth recording: a version ledger,
checksum, committed snapshot and expand/contract discipline would be machinery for databases
that do not exist, paid for in every future schema change and in the context every agent
session loads. What still matters ahead of the data is the same as after it: a fresh database
boots with no manual step, boot never destroys anything, a big index build cannot stall a
deploy unbounded, and the day-to-day app role cannot change the schema it serves.

## Decision

1. **One baseline.** `shared/schema.ts` as it stands is the schema. Boot reads the catalog
   under an advisory lock and applies only what is missing — enum types and values, sequences,
   tables, columns a present table lacks, indexes — every statement additive and idempotent
   (`CREATE ... IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`). A complete database runs no DDL.
   There is no `SCHEMA_VERSION`, ledger, checksum or snapshot, and no repair or dedupe pass:
   nothing is dropped, deleted, retyped or renamed at boot, so a unique index over duplicate
   rows fails the boot loudly instead of deleting rows to fit.
2. **INVALID indexes refuse.** A failed `CREATE INDEX CONCURRENTLY` leaves an INVALID index
   that `IF NOT EXISTS` would keep, silently unenforced. Boot refuses by name; dropping it is
   an operator's act as the migrator, and the next boot recreates it.
3. **Boot budget.** The whole run — schema lock wait included — shares one overall timeout
   (`MURLAN_SCHEMA_DDL_TIMEOUT_MS`, five minutes by default), enforced per statement through
   `statement_timeout`. A timeout names the expected cause and the way out: pre-create the big
   index by hand before deploying (`docs/operations/DEPLOY-RUNBOOK.md` § "Pre-create a big index"), or
   raise the budget for that deploy.
4. **Destructive change is deliberate.** Renames, drops and retypes remain `npm run db:push`'s
   job under the runbook's destructive procedure (backup first), never boot DDL's. Before the
   first change that cannot be expressed additively against live data — a rename or retype
   that must carry data, a backfill that must run exactly once — versioned migration files
   replace this scheme; that change does not land on boot DDL.
5. **Roles.** The migrator role owns the schema and applies DDL; the runtime role holds DML
   only and boots on a complete baseline, which decision 1 makes a no-DDL boot. The split
   itself is `deploy/db-roles.sql` and the runbook's "Database roles" section: one guarded
   transaction, roles created `NOLOGIN` until their passwords are set. Which credential a
   deployment hands the server is the host decision's, not this record's.

## Consequences

- A schema change is one commit — `shared/schema.ts` — and the next boot or migrator run
  applies the additive part. There is no bump or regeneration step to forget.
- Boot refuses a present column whose type, nullability or default differs from the baseline's
  (`assertNoDrift`), and changes nothing: a database an older revision made, a developer's
  local one included, is made anew or brought over by decision 4's procedure.
- Rolling back code does not roll back schema. Additive baseline objects left behind are
  harmless to older code; destructive change waits for the runbook procedure either way.
- The five-minute budget will one day refuse a legitimate index build. That refusal is the
  signal to pre-create the index, which is the procedure the error names.
