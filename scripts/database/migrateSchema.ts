// Applies migrations/ as the migrator role, so the server itself can run as the DML-only runtime
// role (deploy/db-roles.sql, ADR-0033):
//
//   MIGRATOR_DATABASE_URL=postgres://murlan_migrator:... npm run db:migrate
//
// Run it before deploying a release that adds a migration; a runtime-role boot on a database
// behind migrations/ fails saying so. A database holding them all runs no DDL.
import { ensureSchema } from "../../server/store/migrate.ts";

const migratorUrl = process.env.MIGRATOR_DATABASE_URL;
if (!migratorUrl) {
  console.error(
    "MIGRATOR_DATABASE_URL is not set. Refusing to migrate on DATABASE_URL: " +
      "applying DDL is the migrator role's job (deploy/db-roles.sql)."
  );
  process.exit(1);
}
// The migration client reads DATABASE_URL when it connects; point it at the
// migrator for this process only.
process.env.DATABASE_URL = migratorUrl;
await ensureSchema();
console.log("migrations applied");
