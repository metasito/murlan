// Applies the boot baseline as the migrator role, so the server itself can
// run as the DML-only runtime role (deploy/db-roles.sql, ADR-0028):
//
//   MIGRATOR_DATABASE_URL=postgres://murlan_migrator:... node scripts/migrateSchema.ts
//
// Run it before deploying a release whose baseline the database does not
// yet hold; a runtime-role boot on an incomplete baseline fails naming the
// missing privilege. Idempotent, like the boot it replaces: a complete
// baseline runs no DDL.
import { ensureSchema } from "../server/store/schemaDdl.ts";

const migratorUrl = process.env.MIGRATOR_DATABASE_URL;
if (!migratorUrl) {
  console.error(
    "MIGRATOR_DATABASE_URL is not set. Refusing to migrate on DATABASE_URL: " +
      "applying DDL is the migrator role's job (deploy/db-roles.sql)."
  );
  process.exit(1);
}
// The DDL client reads DATABASE_URL when it connects; point it at the
// migrator for this process only.
process.env.DATABASE_URL = migratorUrl;
await ensureSchema();
console.log("schema baseline applied");
