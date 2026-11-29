CREATE TABLE "modpos_import_days" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text DEFAULT 'tuzla' NOT NULL,
	"date" text NOT NULL,
	"batch" text NOT NULL,
	"z_no" text,
	"receipts" integer,
	"cash" double precision DEFAULT 0 NOT NULL,
	"card" double precision DEFAULT 0 NOT NULL,
	"meal_card" double precision DEFAULT 0 NOT NULL,
	"online" double precision DEFAULT 0 NOT NULL,
	"other" double precision DEFAULT 0 NOT NULL,
	"discounts" double precision,
	"off_revenue" double precision DEFAULT 0 NOT NULL,
	"vat" jsonb
);
--> statement-breakpoint
CREATE TABLE "modpos_imports" (
	"batch" text PRIMARY KEY NOT NULL,
	"branch_id" text DEFAULT 'tuzla' NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"imported_by" text NOT NULL,
	"file_name" text,
	"summary" jsonb NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sales_lines" ADD COLUMN "import_batch" text;--> statement-breakpoint
ALTER TABLE "modpos_import_days" ADD CONSTRAINT "modpos_import_days_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modpos_imports" ADD CONSTRAINT "modpos_imports_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "modpos_import_days_branch_date_uq" ON "modpos_import_days" USING btree ("branch_id","date");--> statement-breakpoint
CREATE INDEX "modpos_import_days_batch_idx" ON "modpos_import_days" USING btree ("batch");--> statement-breakpoint
CREATE INDEX "sales_lines_import_batch_idx" ON "sales_lines" USING btree ("import_batch");