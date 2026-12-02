CREATE TABLE "invoice_line_suggestions" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_key" text NOT NULL,
	"status" text NOT NULL,
	"result" jsonb,
	"models" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"call_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cost_usd" double precision DEFAULT 0 NOT NULL,
	"prompt_version" integer DEFAULT 1 NOT NULL,
	"user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dismissed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "invoice_line_suggestions" ADD CONSTRAINT "invoice_line_suggestions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_line_suggestions_product_uq" ON "invoice_line_suggestions" USING btree ("product_key");