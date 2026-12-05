CREATE TABLE "stock_ledger_reseals" (
	"id" serial PRIMARY KEY NOT NULL,
	"period_id" integer NOT NULL,
	"next_period_id" integer NOT NULL,
	"branch_id" text NOT NULL,
	"seal_no" integer NOT NULL,
	"previous_summary" jsonb NOT NULL,
	"previous_next_opening" jsonb NOT NULL,
	"changed_items" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "stock_ledger_reseals_no_ck" CHECK ("stock_ledger_reseals"."seal_no" >= 2)
);
--> statement-breakpoint
ALTER TABLE "stock_ledger_reseals" ADD CONSTRAINT "stock_ledger_reseals_period_id_stock_ledger_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."stock_ledger_periods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_reseals" ADD CONSTRAINT "stock_ledger_reseals_next_period_id_stock_ledger_periods_id_fk" FOREIGN KEY ("next_period_id") REFERENCES "public"."stock_ledger_periods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_reseals" ADD CONSTRAINT "stock_ledger_reseals_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_ledger_reseals_period_no_uq" ON "stock_ledger_reseals" USING btree ("period_id","seal_no");--> statement-breakpoint
CREATE INDEX "stock_ledger_reseals_branch_idx" ON "stock_ledger_reseals" USING btree ("branch_id");--> statement-breakpoint
-- Mühür koruması (docs/STOK-DEFTERI.md §10d, ST1-6 dilim 6-3a). Mühürlü dönemin hareketleri yalnız eklenir: güncelleme ve
-- silme her zaman reddedilir (yeniden mühür farkı yeni satır olarak yazar). TRUNCATE (geri yükleme) satır tetiği çalıştırmaz.
CREATE OR REPLACE FUNCTION "stock_ledger_moves_yalniz_ekleme"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_ledger_moves: mühürlü dönemin hareketleri değişmez ve silinmez' USING ERRCODE = 'check_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_moves_yalniz_ekleme" BEFORE UPDATE OR DELETE ON "stock_ledger_moves" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_moves_yalniz_ekleme"();--> statement-breakpoint
-- Mühürlü dönem silinmez; özeti dışında hiçbir alanı değişmez. Özeti ve sonraki açık dönemin kesinleşmiş açılışı yalnız
-- yeniden mühürde değişir: işlem içinde set_config('stok_defteri.yeniden_muhur', '<mühürlü dönemin id'si>', true) verilir
-- ve tetik yalnız o dönemin özetine ve o dönemin kapanış sayımından açılan dönemin açılışına izin verir. Aynı değeri
-- yeniden yazmak (IS DISTINCT FROM) tetiği düşürmez. Kesinleşmiş açılış izinsiz değişmez (boştan dolu olmak serbest); özet ve
-- kesinleşmiş açılış izinle de boşaltılamaz.
CREATE OR REPLACE FUNCTION "stock_ledger_periods_muhur"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  izin text := nullif(current_setting('stok_defteri.yeniden_muhur', true), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'muhurlu' THEN
      RAISE EXCEPTION 'stock_ledger_periods: mühürlü dönem silinmez' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'muhurlu' THEN
    IF NEW."status" IS DISTINCT FROM OLD."status" OR NEW."closing_count_month" IS DISTINCT FROM OLD."closing_count_month"
      OR NEW."opening_layers" IS DISTINCT FROM OLD."opening_layers" OR NEW."sealed_at" IS DISTINCT FROM OLD."sealed_at"
      OR NEW."sealed_by" IS DISTINCT FROM OLD."sealed_by" OR NEW."stopped_at" IS DISTINCT FROM OLD."stopped_at"
      OR NEW."stopped_by" IS DISTINCT FROM OLD."stopped_by" OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
      OR NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
      RAISE EXCEPTION 'stock_ledger_periods: mühürlü dönem değişmez' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."summary" IS DISTINCT FROM OLD."summary" THEN
      -- İzinle de boşaltılamaz (SQL NULL ya da JSON null)
      IF NEW."summary" IS NULL OR jsonb_typeof(NEW."summary") = 'null' THEN
        RAISE EXCEPTION 'stock_ledger_periods: mühürlü dönemin özeti boşaltılamaz' USING ERRCODE = 'check_violation';
      END IF;
      IF izin IS DISTINCT FROM OLD."id"::text THEN
        RAISE EXCEPTION 'stock_ledger_periods: mühürlü dönemin özeti yalnız yeniden mühürde değişir' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."opening_layers" IS NOT NULL AND NEW."opening_layers" IS DISTINCT FROM OLD."opening_layers" THEN
    -- İzinle de boşaltılamaz: boşaltılan açılış izinsiz yeniden yazılabilirdi (boştan dolu serbest)
    IF NEW."opening_layers" IS NULL OR jsonb_typeof(NEW."opening_layers") = 'null' THEN
      RAISE EXCEPTION 'stock_ledger_periods: kesinleşmiş açılış boşaltılamaz' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT (OLD."status" = 'acik' AND NEW."status" = 'acik' AND izin IS NOT NULL AND EXISTS (
      SELECT 1 FROM "stock_ledger_periods" p
       WHERE p."branch_id" = OLD."branch_id" AND p."status" = 'muhurlu'
         AND p."closing_count_month" = OLD."opening_count_month" AND p."id"::text = izin
    )) THEN
      RAISE EXCEPTION 'stock_ledger_periods: kesinleşmiş açılış yalnız yeniden mühürde değişir' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_periods_muhur" BEFORE UPDATE OR DELETE ON "stock_ledger_periods" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_periods_muhur"();--> statement-breakpoint
-- Yeniden mühür kaydı yalnız eklenir.
CREATE OR REPLACE FUNCTION "stock_ledger_reseals_yalniz_ekleme"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_ledger_reseals: yeniden mühür kaydı değişmez ve silinmez' USING ERRCODE = 'check_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_reseals_yalniz_ekleme" BEFORE UPDATE OR DELETE ON "stock_ledger_reseals" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_reseals_yalniz_ekleme"();
