// `npm run db:generate` turns a change to shared/schema.ts into a SQL file under migrations/, which
// the server applies at boot (server/store/migrate.ts, ADR-0033). Neither command needs a database.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./shared/schema.ts",
  out: "./migrations",
  dialect: "postgresql",
});
