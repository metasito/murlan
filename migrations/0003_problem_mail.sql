CREATE TABLE "problem_mail" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"tried_at" timestamp NOT NULL,
	"covered_to" timestamp NOT NULL,
	"told" text[] DEFAULT '{}' NOT NULL
);
