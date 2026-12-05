ALTER TABLE "stock_ledger_periods" ADD COLUMN "seal_inputs" jsonb;--> statement-breakpoint
ALTER TABLE "stock_ledger_reseals" ADD COLUMN "created_txid" bigint DEFAULT txid_current() NOT NULL;--> statement-breakpoint
-- Yeniden mühür (docs/STOK-DEFTERI.md §10d, ST1-6 dilim 6-3b). Yeniden mühür kaydının işlem kimliği her eklemede yazılır
-- (elle verilen değer geçmez): geçiş yalnız AYNI işlemde eklenmiş kayıtla geçerlidir.
CREATE OR REPLACE FUNCTION "stock_ledger_reseals_islem"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."created_txid" := txid_current();
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_reseals_islem" BEFORE INSERT ON "stock_ledger_reseals" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_reseals_islem"();--> statement-breakpoint
-- Yeniden mühür geçişi: işlem içinde set_config('stok_defteri.yeniden_muhur', '<mühürlü dönem>', true) VE aynı işlemde o döneme
-- eklenmiş yeniden mühür kaydı. Oturum düzeyinde verilen (set_config(..., false)) ya da önceki bir işlemden kalan değer tek başına
-- geçmez: kayıt o işlemde eklenmemiştir.
CREATE OR REPLACE FUNCTION "stok_yeniden_muhur_izni"(donem integer) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('stok_defteri.yeniden_muhur', true), '') = donem::text, false)
     AND EXISTS (SELECT 1 FROM "stock_ledger_reseals" r WHERE r."period_id" = donem AND r."created_txid" = txid_current())
$$;--> statement-breakpoint
-- Geri yükleme: aynı işlemde eklenen dönem satırı işaretlenir (yalnız o işlem için); o döneme hareket eklemek serbest kalır
-- (yedek dönemleri hareketlerden önce yükler).
CREATE OR REPLACE FUNCTION "stock_ledger_periods_eklendi"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('stok_defteri.eklenen_donem_' || NEW."id", txid_current()::text, true);
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_periods_eklendi" AFTER INSERT ON "stock_ledger_periods" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_periods_eklendi"();--> statement-breakpoint
-- Mühürlü döneme hareket eklemek: yalnız yeniden mühürde (geçiş ve aynı işlemdeki kayıt) ve yalnız sayım farkı satırı; ya da
-- dönem aynı işlemde eklendiyse (geri yükleme). Mühür hareketleri dönem henüz açıkken yazar.
CREATE OR REPLACE FUNCTION "stock_ledger_moves_muhurlu_ekleme"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  durum text;
BEGIN
  SELECT p."status" INTO durum FROM "stock_ledger_periods" p WHERE p."id" = NEW."period_id";
  IF durum IS DISTINCT FROM 'muhurlu' THEN
    RETURN NEW;
  END IF;
  IF current_setting('stok_defteri.eklenen_donem_' || NEW."period_id", true) IS NOT DISTINCT FROM txid_current()::text THEN
    RETURN NEW;
  END IF;
  IF NEW."kind" = 'sayim_farki' AND "stok_yeniden_muhur_izni"(NEW."period_id") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'stock_ledger_moves: mühürlü döneme yalnız yeniden mühürde sayım farkı satırı eklenir' USING ERRCODE = 'check_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_moves_muhurlu_ekleme" BEFORE INSERT ON "stock_ledger_moves" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_moves_muhurlu_ekleme"();--> statement-breakpoint
-- Dönem satırının tetiği (0121'in yerine): geçiş artık aynı işlemdeki yeniden mühür kaydına bağlı; girdi fotoğrafı yalnız mühürde
-- (açık → mühürlü, boştan dolu) yazılır, sonra değişmez; durdurulan dönem yeniden açılmaz ve mühürlenmez (yeniden başlatma yeni
-- bir dönemdir, docs/STOK-DEFTERI.md §7).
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
  IF NEW."seal_inputs" IS DISTINCT FROM OLD."seal_inputs" AND NOT (
    OLD."status" = 'acik' AND NEW."status" = 'muhurlu' AND OLD."seal_inputs" IS NULL
    AND NEW."seal_inputs" IS NOT NULL AND jsonb_typeof(NEW."seal_inputs") <> 'null'
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: mührün girdi fotoğrafı yalnız mühürde yazılır, sonra değişmez' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'durduruldu' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'stock_ledger_periods: durdurulan dönem yeniden açılmaz ve mühürlenmez' USING ERRCODE = 'check_violation';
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
      IF NOT "stok_yeniden_muhur_izni"(OLD."id") THEN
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
        JOIN "stock_ledger_reseals" r ON r."period_id" = p."id" AND r."next_period_id" = OLD."id" AND r."created_txid" = txid_current()
       WHERE p."branch_id" = OLD."branch_id" AND p."status" = 'muhurlu'
         AND p."closing_count_month" = OLD."opening_count_month" AND p."id"::text = izin
    )) THEN
      RAISE EXCEPTION 'stock_ledger_periods: kesinleşmiş açılış yalnız yeniden mühürde değişir' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
