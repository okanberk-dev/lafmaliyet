-- Dönem satırını ekleyen işlemin kimliği (docs/STOK-DEFTERI.md §10d). 0123'ten önceki satırlar 0 alır (işlemleri bilinmiyor; hiçbir
-- işlemin kimliği 0 değildir), sonra varsayılan txid_current(). Sütun sabit varsayılanla eklenir: tablo yeniden yazılmaz, eski
-- satırlar bu migration'ın işlem kimliğini almaz.
ALTER TABLE "stock_ledger_periods" ADD COLUMN "created_txid" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_ledger_periods" ALTER COLUMN "created_txid" SET DEFAULT txid_current();--> statement-breakpoint
-- Her eklemede işlem kimliği yazılır (elle verilen değer geçmez; geri yükleme yedekteki değeri yazsa da yenilenir).
CREATE OR REPLACE FUNCTION "stock_ledger_periods_islem"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."created_txid" := txid_current();
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_periods_islem" BEFORE INSERT ON "stock_ledger_periods" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_periods_islem"();--> statement-breakpoint
-- 0122'nin geri yükleme işareti (set_config('stok_defteri.eklenen_donem_<id>', ...)) kalkar: aynı işlemde elle de verilebiliyordu.
-- İstisna artık satırın kendisine dayanır (created_txid; elle verilemez, sonra değişmez).
DROP TRIGGER IF EXISTS "stock_ledger_periods_eklendi" ON "stock_ledger_periods";--> statement-breakpoint
DROP FUNCTION IF EXISTS "stock_ledger_periods_eklendi"();--> statement-breakpoint
-- Şubede bu dönemden SONRA başlayan mühürlü dönem var mı (yalnız son mühürlü dönem yeniden mühürlenir; durdurulan dönem sayılmaz).
CREATE OR REPLACE FUNCTION "stok_sonraki_muhurlu_var"(donem integer) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM "stock_ledger_periods" p
      JOIN "stock_ledger_periods" q ON q."branch_id" = p."branch_id" AND q."starts_on" > p."starts_on" AND q."status" = 'muhurlu'
     WHERE p."id" = donem
  )
$$;--> statement-breakpoint
-- Mühürlü döneme hareket eklemek: yalnız yeniden mühürde (geçiş ve aynı işlemdeki kayıt) ve yalnız sayım farkı satırı; ya da dönem
-- AYNI işlemde eklendiyse (geri yükleme: yedek dönemleri hareketlerden önce yükler). Mühür hareketleri dönem henüz açıkken yazar.
CREATE OR REPLACE FUNCTION "stock_ledger_moves_muhurlu_ekleme"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  durum text;
  ekleyen bigint;
BEGIN
  SELECT p."status", p."created_txid" INTO durum, ekleyen FROM "stock_ledger_periods" p WHERE p."id" = NEW."period_id";
  IF durum IS DISTINCT FROM 'muhurlu' THEN
    RETURN NEW;
  END IF;
  IF ekleyen = txid_current() THEN
    RETURN NEW;
  END IF;
  IF NEW."kind" = 'sayim_farki' AND "stok_yeniden_muhur_izni"(NEW."period_id") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'stock_ledger_moves: mühürlü döneme yalnız yeniden mühürde sayım farkı satırı eklenir' USING ERRCODE = 'check_violation';
END $$;--> statement-breakpoint
-- Yeniden mühür kaydı (0122'nin yerine): işlem kimliği her eklemede yazılır; kayıt yalnız şubenin SON mühürlü, girdi fotoğraflı
-- dönemine eklenir. Dönem aynı işlemde eklendiyse (geri yükleme: eski yeniden mühürler de yüklenir) kural uygulanmaz.
CREATE OR REPLACE FUNCTION "stock_ledger_reseals_islem"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  durum text;
  sube text;
  fotograf jsonb;
  ekleyen bigint;
BEGIN
  NEW."created_txid" := txid_current();
  SELECT p."status", p."branch_id", p."seal_inputs", p."created_txid" INTO durum, sube, fotograf, ekleyen
    FROM "stock_ledger_periods" p WHERE p."id" = NEW."period_id";
  IF ekleyen = txid_current() THEN
    RETURN NEW;
  END IF;
  IF durum IS DISTINCT FROM 'muhurlu' OR sube IS DISTINCT FROM NEW."branch_id" THEN
    RAISE EXCEPTION 'stock_ledger_reseals: yalnız şubenin mühürlü dönemi yeniden mühürlenir' USING ERRCODE = 'check_violation';
  END IF;
  IF fotograf IS NULL OR jsonb_typeof(fotograf) <> 'object' THEN
    RAISE EXCEPTION 'stock_ledger_reseals: girdi fotoğrafı olmayan mühür yeniden mühürlenmez' USING ERRCODE = 'check_violation';
  END IF;
  IF "stok_sonraki_muhurlu_var"(NEW."period_id") THEN
    RAISE EXCEPTION 'stock_ledger_reseals: yalnız şubenin son mühürlü dönemi yeniden mühürlenir' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
-- Dönem satırının tetiği (0122'nin yerine). Ek kurallar: yalnız aynı işlemde eklenen dönem silinir; ekleyen işlemin kimliği değişmez; mühür (açık → mühürlü) girdi
-- fotoğrafsız yazılmaz; mühürlü dönemin özeti (yeniden mühür) yalnız fotoğraflı ve şubenin son mühürlü dönemiyse değişir. Kurallar
-- yalnız yeni yazımda: fotoğrafsız eski mühürlü satırlar olduğu gibi kalır (değişmedikçe tetik onlara bakmaz).
CREATE OR REPLACE FUNCTION "stock_ledger_periods_muhur"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  izin text := nullif(current_setting('stok_defteri.yeniden_muhur', true), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'muhurlu' THEN
      RAISE EXCEPTION 'stock_ledger_periods: mühürlü dönem silinmez' USING ERRCODE = 'check_violation';
    END IF;
    -- Açık (ya da durdurulan) dönem de silinmez: silinip aynı işlemde doğrudan mühürlü (fotoğrafsız, başka açılışla) yeniden
    -- eklenirse mühür kuralları aşılırdı. Uygulama dönem silmez; geri yükleme TRUNCATE ile boşaltır. Yalnız aynı işlemde eklenen
    -- dönem silinebilir (henüz kalıcı değil).
    IF OLD."created_txid" IS DISTINCT FROM txid_current() THEN
      RAISE EXCEPTION 'stock_ledger_periods: dönem silinmez (yalnız aynı işlemde eklenen dönem silinir)' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."created_txid" IS DISTINCT FROM OLD."created_txid" THEN
    RAISE EXCEPTION 'stock_ledger_periods: dönemi ekleyen işlemin kimliği değişmez' USING ERRCODE = 'check_violation';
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
  IF OLD."status" IS DISTINCT FROM 'muhurlu' AND NEW."status" = 'muhurlu'
    AND (NEW."seal_inputs" IS NULL OR jsonb_typeof(NEW."seal_inputs") <> 'object') THEN
    RAISE EXCEPTION 'stock_ledger_periods: mühür girdi fotoğrafı olmadan yazılmaz' USING ERRCODE = 'check_violation';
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
      IF OLD."seal_inputs" IS NULL OR jsonb_typeof(OLD."seal_inputs") <> 'object' THEN
        RAISE EXCEPTION 'stock_ledger_periods: girdi fotoğrafı olmayan mühür yeniden mühürlenmez' USING ERRCODE = 'check_violation';
      END IF;
      IF "stok_sonraki_muhurlu_var"(OLD."id") THEN
        RAISE EXCEPTION 'stock_ledger_periods: yalnız şubenin son mühürlü dönemi yeniden mühürlenir' USING ERRCODE = 'check_violation';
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
