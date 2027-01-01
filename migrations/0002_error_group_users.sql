CREATE TABLE "error_group_users" (
	"fingerprint" text NOT NULL,
	"user_id" uuid NOT NULL,
	"count" integer NOT NULL,
	"last_seen" timestamp NOT NULL,
	CONSTRAINT "error_group_users_fingerprint_user_id_pk" PRIMARY KEY("fingerprint","user_id")
);
--> statement-breakpoint
ALTER TABLE "error_group_users" ADD CONSTRAINT "error_group_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "error_group_users_user_id_idx" ON "error_group_users" USING btree ("user_id");