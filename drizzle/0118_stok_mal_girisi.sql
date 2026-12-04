CREATE TABLE "stock_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"date" text NOT NULL,
	"kind" text NOT NULL,
	"ingredient_id" integer NOT NULL,
	"qty" double precision NOT NULL,
	"entered_qty" double precision NOT NULL,
	"entered_unit" text NOT NULL,
	"factor" double precision DEFAULT 1 NOT NULL,
	"amount" double precision,
	"supplier" text,
	"note" text,
	"source" text DEFAULT 'panel' NOT NULL,
	"client_key" text,
	"voided_at" timestamp with time zone,
	"voided_by" text,
	"void_reason" text,
	"created_by" integer,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_entries_date_ck" CHECK ("stock_entries"."date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "stock_entries_kind_ck" CHECK ("stock_entries"."kind" in ('giris','duzeltme')),
	CONSTRAINT "stock_entries_qty_ck" CHECK ("stock_entries"."qty" <> 0 and ("stock_entries"."kind" <> 'giris' or "stock_entries"."qty" > 0)),
	CONSTRAINT "stock_entries_amount_ck" CHECK ("stock_entries"."amount" is null or "stock_entries"."amount" >= 0),
	CONSTRAINT "stock_entries_source_ck" CHECK ("stock_entries"."source" in ('panel','kasa','uzaktan','asistan'))
);
--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_entries_branch_date_idx" ON "stock_entries" USING btree ("branch_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_entries_client_key_uq" ON "stock_entries" USING btree ("client_key");