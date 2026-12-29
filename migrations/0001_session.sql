-- connect-pg-simple's table, as its own table.sql ships it. It is not in shared/schema.ts, so
-- drizzle-kit never gets to alter or drop it.
CREATE TABLE "session" (
	"sid" varchar NOT NULL COLLATE "default" PRIMARY KEY,
	"sess" json NOT NULL,
	"expire" timestamp(6) NOT NULL
);
--> statement-breakpoint
CREATE INDEX "IDX_session_expire" ON "session" ("expire");--> statement-breakpoint
-- Written as every by-account session query writes it, or the planner cannot match it.
CREATE INDEX "session_user_id_idx" ON "session" (("sess"->>'userId'));
