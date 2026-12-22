CREATE TABLE "assistant_suggestions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"source" text NOT NULL,
	"tool" text NOT NULL,
	"subject" text NOT NULL,
	"day" text NOT NULL,
	"op_id" uuid,
	"opened_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistant_suggestions" ADD CONSTRAINT "assistant_suggestions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_suggestions_uq" ON "assistant_suggestions" USING btree ("user_id","tool","subject","day");--> statement-breakpoint
CREATE INDEX "assistant_suggestions_user_idx" ON "assistant_suggestions" USING btree ("user_id","day");