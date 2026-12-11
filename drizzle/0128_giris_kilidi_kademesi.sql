ALTER TABLE "users" ADD COLUMN "lock_streak" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "lock_mail_at" timestamp with time zone;