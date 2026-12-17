-- Açılışa eksik kalemleri ekleme (docs/STOK-DEFTERI.md §3 ve §10d "Açılışa eksik kalemleri ekle"). Açık dönemin dondurulmuş
-- açılışına, açılış ayının sayımına sonradan eklenip sayılan kalemler YALNIZ EKLENEREK geçer: eski satırlar (miktar, katman,
-- fiyat), izlenmeyenler ve açılışın öbür alanları değişmez; değer eklenen satırların değeri kadar artar. Her ekleme bir kayıtla
-- (stock_ledger_opening_additions: önceki açılış, eklenen malzemeler, değerler, kişi) AYNI işlemde yazılır; kayıt değişmez ve
-- silinmez. Oturum ayarına dayanılmaz (0123'ün dersi): izin kaydın created_txid'ine dayanır (tetik yazar, elle verilemez).
-- Yalnız önceli mühürlü OLMAYAN dönemde ("Sürekli stoğu başlat" ile açılan): önceki dönemin mührüyle açılan dönemin açılışını
-- yalnız yeniden mühür değiştirir (o yol 0123'teki gibi kalır). Eklenen satırın kendisi de denetlenir: malzeme kütükte ve su
-- değil, açılış ayının sayımında bu şubede aynı miktarla sayılmış, miktar ve değer eksi değil, katmanlarla tutuyor, açılışın
-- izlenmeyenlerinde aynı adla yok (iki kez sayılmasın). Kayıt
-- bir değişikliğin kaydıdır: işlem başına dönem başına tek kayıt, açılış değişmeden kalan kayıt işlemle geri alınır.
--
-- Geri alma (yeni bir göçle): stock_ledger_periods_muhur işlevini 0123'teki hâline döndürün (yalnız yeniden mühür açılışı
-- değiştirir); sonra stock_ledger_opening_additions_islem, _degisiklik ve _yalniz_ekleme tetiklerini ve işlevlerini,
-- stok_onceki_muhurlu_var, stok_ad_anahtari, stok_donem_islemi ve stok_acilis_ekleme_denetle işlevlerini düşürün. Kayıt tablosu önceki açılışları taşır: düşürülecekse önce yedeklenmeli.
-- Eklenmiş açılışlar dönem satırında kalır (geri dönen sürüm onları olduğu gibi okur; eklenen satırlar ötekilerden ayrılmaz).
CREATE TABLE "stock_ledger_opening_additions" (
	"id" serial PRIMARY KEY NOT NULL,
	"period_id" integer NOT NULL,
	"branch_id" text NOT NULL,
	"ingredient_ids" integer[] NOT NULL,
	"previous_opening" jsonb NOT NULL,
	"previous_value" double precision NOT NULL,
	"new_value" double precision NOT NULL,
	"created_txid" bigint DEFAULT txid_current() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "stock_ledger_opening_additions_items_ck" CHECK (cardinality("stock_ledger_opening_additions"."ingredient_ids") > 0)
);
--> statement-breakpoint
ALTER TABLE "stock_ledger_opening_additions" ADD CONSTRAINT "stock_ledger_opening_additions_period_id_stock_ledger_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."stock_ledger_periods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_opening_additions" ADD CONSTRAINT "stock_ledger_opening_additions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_ledger_opening_additions_period_idx" ON "stock_ledger_opening_additions" USING btree ("period_id");--> statement-breakpoint
CREATE INDEX "stock_ledger_opening_additions_branch_idx" ON "stock_ledger_opening_additions" USING btree ("branch_id");--> statement-breakpoint
-- Sayımın ad anahtarı (src/lib/count-item.ts nameKey; 0023_sayim_yeni_kalemler'deki SQL karşılığı): boşluk sadeleşir, büyük/küçük
-- harf ve düzeltme işareti sayılmaz. Açılışa eklenen kalemin açılışın izlenmeyenlerinde aynı adla durup durmadığına bakar.
CREATE OR REPLACE FUNCTION "stok_ad_anahtari"(ad text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(translate(btrim(regexp_replace(coalesce(ad, ''), '\s+', ' ', 'g')), 'ÇĞİIÖŞÜıÂÎÛâîû', 'çğiiöşüiaiuaiu'))
$$;--> statement-breakpoint
-- Dönemin önceli mühürlü mü: şubede kapanış sayımı bu dönemin açılış ayı olan mühürlü dönem var mı (dönem o mühürle açıldı;
-- 0123'ün yeniden mühür kuralıyla aynı tanım).
CREATE OR REPLACE FUNCTION "stok_onceki_muhurlu_var"(donem integer) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM "stock_ledger_periods" d
      JOIN "stock_ledger_periods" p ON p."branch_id" = d."branch_id" AND p."status" = 'muhurlu'
        AND p."closing_count_month" = d."opening_count_month"
     WHERE d."id" = donem
  )
$$;--> statement-breakpoint
-- Açılışa ekleme kaydı: işlem kimliği her eklemede yazılır (elle verilen değer geçmez). Kayıt yalnız şubenin açık, açılışı
-- kesinleşmiş ve önceli mühürlü olmayan dönemine yazılır; önceki açılış dönemin BUGÜNKÜ açılışıdır, önceki değer onun değeri.
-- Dönem aynı işlemde eklendiyse (geri yükleme: yedek dönemleri kayıtlardan önce yükler) kural uygulanmaz.
CREATE OR REPLACE FUNCTION "stock_ledger_opening_additions_islem"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  durum text;
  sube text;
  acilis jsonb;
  ekleyen bigint;
BEGIN
  NEW."created_txid" := txid_current();
  SELECT p."status", p."branch_id", p."opening_layers", p."created_txid" INTO durum, sube, acilis, ekleyen
    FROM "stock_ledger_periods" p WHERE p."id" = NEW."period_id";
  IF ekleyen = txid_current() THEN
    RETURN NEW;
  END IF;
  IF durum IS DISTINCT FROM 'acik' OR sube IS DISTINCT FROM NEW."branch_id" OR acilis IS NULL OR jsonb_typeof(acilis) <> 'object' THEN
    RAISE EXCEPTION 'stock_ledger_opening_additions: açılışa ekleme yalnız şubenin açık ve açılışı kesinleşmiş dönemine yazılır' USING ERRCODE = 'check_violation';
  END IF;
  IF "stok_onceki_muhurlu_var"(NEW."period_id") THEN
    RAISE EXCEPTION 'stock_ledger_opening_additions: önceki dönemin mührüyle açılan dönemin açılışı yalnız yeniden mühürde değişir' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "stock_ledger_opening_additions" a WHERE a."period_id" = NEW."period_id" AND a."created_txid" = txid_current()
  ) THEN
    RAISE EXCEPTION 'stock_ledger_opening_additions: bir işlemde bir dönemin açılışına tek ekleme yazılır' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."previous_opening" IS DISTINCT FROM acilis
    OR jsonb_typeof(acilis -> 'value') IS DISTINCT FROM 'number'
    OR NEW."previous_value" IS DISTINCT FROM (acilis ->> 'value')::double precision THEN
    RAISE EXCEPTION 'stock_ledger_opening_additions: açılışa ekleme kaydının önceki açılışı dönemin bugünkü açılışı olmalı' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_opening_additions_islem" BEFORE INSERT ON "stock_ledger_opening_additions" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_opening_additions_islem"();--> statement-breakpoint
-- Kayıt bir değişikliğin kaydıdır: işlem biterken (COMMIT) dönemin açılışı kayıttaki önceki açılış değilse ve değeri kayıttaki
-- yeni değerse geçer. Değişikliksiz kalan kayıt (açılışı yazılmayan ekleme) işlemle birlikte geri alınır. Geri yüklemede (dönem
-- aynı işlemde eklendi) bakılmaz ve olay hiç kuyruğa girmez (WHEN satır anında değerlenir): geri yüklemenin aynı işlemde
-- koşturduğu sonraki göçler bu tabloyu ALTER edebilsin ("bekleyen tetik olayı var" hatası olmasın).
CREATE OR REPLACE FUNCTION "stok_donem_islemi"(donem integer) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT p."created_txid" FROM "stock_ledger_periods" p WHERE p."id" = donem
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "stock_ledger_opening_additions_degisiklik"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  acilis jsonb;
  ekleyen bigint;
BEGIN
  SELECT p."opening_layers", p."created_txid" INTO acilis, ekleyen FROM "stock_ledger_periods" p WHERE p."id" = NEW."period_id";
  IF ekleyen = NEW."created_txid" THEN
    RETURN NULL;
  END IF;
  IF acilis IS NULL OR acilis IS NOT DISTINCT FROM NEW."previous_opening" OR jsonb_typeof(acilis -> 'value') IS DISTINCT FROM 'number'
    OR abs((acilis ->> 'value')::double precision - NEW."new_value") > 1e-9 * greatest(1, abs(NEW."new_value")) THEN
    RAISE EXCEPTION 'stock_ledger_opening_additions: açılışa ekleme kaydı açılış değişmeden kalamaz' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "stock_ledger_opening_additions_degisiklik" AFTER INSERT ON "stock_ledger_opening_additions" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW."created_txid" IS DISTINCT FROM "stok_donem_islemi"(NEW."period_id")) EXECUTE FUNCTION "stock_ledger_opening_additions_degisiklik"();--> statement-breakpoint
-- Kayıt yalnız eklenir: güncelleme ve silme her zaman reddedilir. TRUNCATE (geri yükleme) satır tetiği çalıştırmaz.
CREATE OR REPLACE FUNCTION "stock_ledger_opening_additions_yalniz_ekleme"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_ledger_opening_additions: açılışa ekleme kaydı değişmez ve silinmez' USING ERRCODE = 'check_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER "stock_ledger_opening_additions_yalniz_ekleme" BEFORE UPDATE OR DELETE ON "stock_ledger_opening_additions" FOR EACH ROW EXECUTE FUNCTION "stock_ledger_opening_additions_yalniz_ekleme"();--> statement-breakpoint
-- Açılışa eklemenin denetimi (dönem tetiği çağırır; değişiklik bu işlemde yazılmış bir kayda dayanır). Yalnız açık dönemde ve
-- önceli mühürlü değilse; yeni açılışın satırları eski satırlarla AYNEN ve aynı sırayla başlar, en az bir satır eklenir; açılışın
-- satırlar ve değer dışındaki alanları (ay, ilk gün, izlenmeyenler, tamlık) aynı; eklenen her kalemin kimliği sayı, açılışta yok ve
-- tekrarsız; değer eskisi + eklenen satırların değeri (milyarda bir göreli pay); bu işlemin kaydı önceki açılışı, eklenen
-- malzemeleri ve yeni değeri aynen söyler.
CREATE OR REPLACE FUNCTION "stok_acilis_ekleme_denetle"(donem integer, eski jsonb, yeni jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  sube text;
  n_eski integer;
  n_yeni integer;
  eklenen jsonb;
  kimlikler integer[];
  toplam double precision;
  deger double precision;
BEGIN
  IF "stok_onceki_muhurlu_var"(donem) THEN
    RAISE EXCEPTION 'stock_ledger_periods: önceki dönemin mührüyle açılan dönemin açılışı yalnız yeniden mühürde değişir' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(eski -> 'lines') IS DISTINCT FROM 'array' OR jsonb_typeof(yeni -> 'lines') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa ekleme eski satırları değiştirmez' USING ERRCODE = 'check_violation';
  END IF;
  n_eski := jsonb_array_length(eski -> 'lines');
  n_yeni := jsonb_array_length(yeni -> 'lines');
  IF n_yeni < n_eski OR coalesce((
    SELECT jsonb_agg(e ORDER BY i) FROM jsonb_array_elements(yeni -> 'lines') WITH ORDINALITY AS x(e, i) WHERE i <= n_eski
  ), '[]'::jsonb) IS DISTINCT FROM (eski -> 'lines') THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa ekleme eski satırları değiştirmez' USING ERRCODE = 'check_violation';
  END IF;
  IF n_yeni = n_eski THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa ekleme en az bir satır ekler' USING ERRCODE = 'check_violation';
  END IF;
  IF (yeni - 'lines' - 'value') IS DISTINCT FROM (eski - 'lines' - 'value') THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa ekleme yalnız satır ekler; açılışın öbür alanları değişmez' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(jsonb_agg(e ORDER BY i), '[]'::jsonb) INTO eklenen
    FROM jsonb_array_elements(yeni -> 'lines') WITH ORDINALITY AS x(e, i) WHERE i > n_eski;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(eklenen) e
     WHERE jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(e -> 'ingredientId') IS DISTINCT FROM 'number'
        OR (e ->> 'ingredientId') !~ '^[1-9][0-9]{0,8}$'
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa eklenen satırın malzemesi yok' USING ERRCODE = 'check_violation';
  END IF;
  -- Kimlik biçimi yukarıda denendi; dönüşüm güvenli. Malzeme kütükte olmalı ve su ya da buz olmamalı (su ve buz izlenmez)
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(eklenen) e
     WHERE NOT EXISTS (
       SELECT 1 FROM "ingredients" g WHERE g."id" = (e ->> 'ingredientId')::integer AND g."price_source" IS DISTINCT FROM 'water'
     )
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa eklenen satırın malzemesi yok ya da su ve buz' USING ERRCODE = 'check_violation';
  END IF;
  SELECT array_agg((e ->> 'ingredientId')::integer ORDER BY (e ->> 'ingredientId')::integer) INTO kimlikler FROM jsonb_array_elements(eklenen) e;
  IF cardinality(kimlikler) <> (SELECT count(DISTINCT k) FROM unnest(kimlikler) k) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(eski -> 'lines') o
     WHERE jsonb_typeof(o -> 'ingredientId') = 'number' AND (o ->> 'ingredientId')::integer = ANY (kimlikler)
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa eklenen kalem açılışta zaten var' USING ERRCODE = 'check_violation';
  END IF;
  -- Eklenen satırın kendisi (src/lib/stok-defteri/acilis-ekle.ts additionLineIssue): miktar, değer ve katmanlar sayı ve eksi
  -- değil; katmanların toplam miktarı satırın miktarı, toplam maliyeti satırın değeri. Önce biçim (CASE: dizi değilse açılmaz)
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(eklenen) e
     WHERE jsonb_typeof(e -> 'qty') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'value') IS DISTINCT FROM 'number'
        OR CASE WHEN jsonb_typeof(e -> 'layers') = 'array' THEN EXISTS (
             SELECT 1 FROM jsonb_array_elements(e -> 'layers') k
              WHERE jsonb_typeof(k) IS DISTINCT FROM 'object' OR jsonb_typeof(k -> 'qty') IS DISTINCT FROM 'number'
                 OR jsonb_typeof(k -> 'unitCost') IS DISTINCT FROM 'number'
           ) ELSE true END
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa eklenen satır katmanlarıyla tutmuyor' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(eklenen) e
     CROSS JOIN LATERAL (
       SELECT coalesce(sum((k ->> 'qty')::double precision), 0) AS miktar,
              coalesce(sum((k ->> 'qty')::double precision * (k ->> 'unitCost')::double precision), 0) AS maliyet,
              coalesce(bool_or((k ->> 'qty')::double precision < 0 OR (k ->> 'unitCost')::double precision < 0), false) AS eksi
         FROM jsonb_array_elements(e -> 'layers') k
     ) t
     WHERE (e ->> 'qty')::double precision < 0 OR (e ->> 'value')::double precision < 0 OR t.eksi
        OR abs(t.miktar - (e ->> 'qty')::double precision) > 1e-6 + 1e-9 * abs((e ->> 'qty')::double precision)
        OR abs(t.maliyet - (e ->> 'value')::double precision) > 1e-6 + 1e-9 * abs((e ->> 'value')::double precision)
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa eklenen satır katmanlarıyla tutmuyor' USING ERRCODE = 'check_violation';
  END IF;
  -- Eklenen kalem açılış ayının sayımında bu şubede sayılmış olmalı ve miktarı sayımınki (sayım × çarpan; şube kipindeki sayım
  -- tablosunun kuralı). Çarpanı boş eski sayımda miktara bakılmaz (çarpan bugünkü sayım biriminden gelir)
  SELECT d."branch_id" INTO sube FROM "stock_ledger_periods" d WHERE d."id" = donem;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(eklenen) e
     WHERE NOT EXISTS (
       SELECT 1 FROM "stock_counts" c
        WHERE c."month" = (eski ->> 'month') AND c."branch_id" = sube AND c."ingredient_id" = (e ->> 'ingredientId')::integer
          AND (c."factor" IS NULL
            OR abs(c."qty" * c."factor" - (e ->> 'qty')::double precision) <= 1e-6 + 1e-9 * abs((e ->> 'qty')::double precision))
     )
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa eklenen kalem açılış ayının sayımında bu miktarla sayılmamış' USING ERRCODE = 'check_violation';
  END IF;
  -- Açılışın izlenmeyenlerinde (su ve buz, Listede olmayanlar) aynı adla duran kalemin değeri açılışta: eklenirse iki kez sayılır
  IF jsonb_typeof(eski -> 'extras') = 'array' AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(eklenen) e, jsonb_array_elements(eski -> 'extras') x
     WHERE jsonb_typeof(x) = 'object' AND "stok_ad_anahtari"(e ->> 'name') <> ''
       AND "stok_ad_anahtari"(e ->> 'name') = "stok_ad_anahtari"(x ->> 'name')
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa eklenen kalem açılışın izlenmeyenlerinde aynı adla var; iki kez sayılır' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(eski -> 'value') IS DISTINCT FROM 'number' OR jsonb_typeof(yeni -> 'value') IS DISTINCT FROM 'number' OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(eklenen) e WHERE jsonb_typeof(e -> 'value') IS DISTINCT FROM 'number'
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışın değeri yalnız eklenen satırların değeri kadar artar' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum((e ->> 'value')::double precision), 0) INTO toplam FROM jsonb_array_elements(eklenen) e;
  deger := (yeni ->> 'value')::double precision;
  IF abs(deger - ((eski ->> 'value')::double precision + toplam)) > 1e-9 * greatest(1, abs(deger)) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışın değeri yalnız eklenen satırların değeri kadar artar' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "stock_ledger_opening_additions" a
     WHERE a."period_id" = donem AND a."created_txid" = txid_current() AND a."previous_opening" = eski
       AND (SELECT array_agg(k ORDER BY k) FROM unnest(a."ingredient_ids") k) = kimlikler
       AND abs(a."new_value" - deger) <= 1e-9 * greatest(1, abs(deger))
  ) THEN
    RAISE EXCEPTION 'stock_ledger_periods: açılışa ekleme kaydı bu değişiklikle tutmuyor' USING ERRCODE = 'check_violation';
  END IF;
END $$;--> statement-breakpoint
-- Dönem satırının tetiği (0123'ün yerine; yalnız kesinleşmiş açılışın değiştiği son bölüm farklı). Açık dönemin kesinleşmiş
-- açılışı iki yolla değişir: yeniden mühür (0123'teki gibi) ya da açılışa ekleme (bu işlemde yazılmış kayıt ve yukarıdaki
-- denetim). İkisi de değilse ileti 0123'teki gibi kalır.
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
    -- Yeniden mühür: önceki dönemin (mühürlü, kapanışı bu dönemin açılış ayı) bu işlemde yazılmış yeniden mühür kaydıyla
    IF OLD."status" = 'acik' AND NEW."status" = 'acik' AND izin IS NOT NULL AND EXISTS (
      SELECT 1 FROM "stock_ledger_periods" p
        JOIN "stock_ledger_reseals" r ON r."period_id" = p."id" AND r."next_period_id" = OLD."id" AND r."created_txid" = txid_current()
       WHERE p."branch_id" = OLD."branch_id" AND p."status" = 'muhurlu'
         AND p."closing_count_month" = OLD."opening_count_month" AND p."id"::text = izin
    ) THEN
      RETURN NEW;
    END IF;
    -- Açılışa ekleme: bu işlemde bu döneme yazılmış ekleme kaydıyla, yalnız satır ekleyerek (denetim yukarıda)
    IF OLD."status" = 'acik' AND NEW."status" = 'acik' AND EXISTS (
      SELECT 1 FROM "stock_ledger_opening_additions" a WHERE a."period_id" = OLD."id" AND a."created_txid" = txid_current()
    ) THEN
      PERFORM "stok_acilis_ekleme_denetle"(OLD."id", OLD."opening_layers", NEW."opening_layers");
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'stock_ledger_periods: kesinleşmiş açılış yalnız yeniden mühürde değişir' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
