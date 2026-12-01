CREATE TABLE "stock_ledger_moves" (
	"id" serial PRIMARY KEY NOT NULL,
	"period_id" integer NOT NULL,
	"branch_id" text NOT NULL,
	"ingredient_id" integer NOT NULL,
	"date" text NOT NULL,
	"kind" text NOT NULL,
	"qty" double precision NOT NULL,
	"value" double precision NOT NULL,
	"ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_ledger_moves_date_ck" CHECK ("stock_ledger_moves"."date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "stock_ledger_moves_kind_ck" CHECK ("stock_ledger_moves"."kind" in ('baslangic','fatura','iade','giris','transfer_giris','transfer_cikis','satis','fire','online','zayi','ikram','iptal','duzeltme','sayim_farki'))
);
--> statement-breakpoint
CREATE TABLE "stock_ledger_periods" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"opening_count_month" text NOT NULL,
	"starts_on" text NOT NULL,
	"closing_count_month" text,
	"status" text DEFAULT 'acik' NOT NULL,
	"opening_layers" jsonb,
	"summary" jsonb,
	"sealed_at" timestamp with time zone,
	"sealed_by" text,
	"stopped_at" timestamp with time zone,
	"stopped_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "stock_ledger_periods_month_ck" CHECK ("stock_ledger_periods"."opening_count_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "stock_ledger_periods_starts_ck" CHECK ("stock_ledger_periods"."starts_on" ~ '^[0-9]{4}-(0[1-9]|1[0-2])-01$' and left("stock_ledger_periods"."starts_on", 7) > "stock_ledger_periods"."opening_count_month"),
	CONSTRAINT "stock_ledger_periods_closing_ck" CHECK ("stock_ledger_periods"."closing_count_month" is null or ("stock_ledger_periods"."closing_count_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and "stock_ledger_periods"."closing_count_month" > "stock_ledger_periods"."opening_count_month")),
	CONSTRAINT "stock_ledger_periods_status_ck" CHECK ("stock_ledger_periods"."status" in ('acik','muhurlu','durduruldu'))
);
--> statement-breakpoint
ALTER TABLE "stock_ledger_moves" ADD CONSTRAINT "stock_ledger_moves_period_id_stock_ledger_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."stock_ledger_periods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_moves" ADD CONSTRAINT "stock_ledger_moves_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_moves" ADD CONSTRAINT "stock_ledger_moves_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_periods" ADD CONSTRAINT "stock_ledger_periods_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_ledger_moves_period_idx" ON "stock_ledger_moves" USING btree ("period_id","ingredient_id","date");--> statement-breakpoint
CREATE INDEX "stock_ledger_moves_branch_idx" ON "stock_ledger_moves" USING btree ("branch_id","ingredient_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_ledger_periods_branch_month_uq" ON "stock_ledger_periods" USING btree ("branch_id","opening_count_month");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_ledger_periods_open_uq" ON "stock_ledger_periods" USING btree ("branch_id") WHERE "stock_ledger_periods"."status" = 'acik';--> statement-breakpoint
-- Sürekli stok defteri (docs/STOK-DEFTERI.md, ST1-1): şubenin ilk dönemi başlangıçtır. Daha eski (ya da aynı) sayımdan
-- bir dönem eklenemez ve dönemin şubesi, başlangıç sayımı ve ilk günü sonradan değişmez: başlangıç ileri alınabilir,
-- geri alınamaz (tasarım §4.2, §6.1). Eylem aynı kuralı önce kendisi söyler; tetik son güvencedir.
CREATE OR REPLACE FUNCTION "stock_ledger_periods_ileri"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."branch_id" IS DISTINCT FROM OLD."branch_id" OR NEW."opening_count_month" IS DISTINCT FROM OLD."opening_count_month" OR NEW."starts_on" IS DISTINCT FROM OLD."starts_on" THEN
      RAISE EXCEPTION 'stock_ledger_periods: dönemin şubesi, başlangıç sayımı ve ilk günü değişmez' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM "stock_ledger_periods" p WHERE p."branch_id" = NEW."branch_id" AND p."opening_count_month" >= NEW."opening_count_month") THEN
    RAISE EXCEPTION 'stock_ledger_periods: % şubesinde % ya da sonrasından bir dönem var; daha eski dönem eklenemez', NEW."branch_id", NEW."opening_count_month" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_periods_ileri" BEFORE INSERT OR UPDATE ON "stock_ledger_periods" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_periods_ileri"();
