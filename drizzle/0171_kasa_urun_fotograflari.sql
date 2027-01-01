-- Yalnız kasada satılan 11 ürüne fotoğraf (sahibin 2 Ocak 2027 isteği: "Sen fotoları ürünlere bağla"). Dosyalar
-- laffogato.net'te (`/menu/studio/…`); adres ürün kartındaki "Kasadaki görsel" alanına yazılır (sale_items.image_url).
-- Kural src/server/menu/sale-items.ts › setSaleItemImage ile aynı: kalemin `rev`'i ve üyesi olduğu şubelerin menü
-- sayacı (integration_state › `pos_menu:<şube>`) aynı işlemde artar, İşlem geçmişine ürün başına bir satır girer. Kasa
-- değişikliği kendi bağlantı sorusunda öğrenir. Fiyat, ad ve site değişmez.
-- Bir ürüne yalnız şu dördü birden tutarsa yazılır: kimliği listedeki kimlik, adı beklenen sözcüğü taşıyor (büyük / küçük
-- harf, Türkçe harf, boşluk ve kesme gözetmeden), elle verilmiş görseli yok ve siteye bağlı değil (bağlı ürünün görseli
-- siteden gelir, üstünü örtmesin). Tutmayan ürün atlanır, derleme durmaz.
-- Geri alma: ürün kartında "Kasadaki görsel" kaldırılır (şema değişmedi).
SELECT pg_advisory_xact_lock(hashtext('menu-sync'));--> statement-breakpoint
WITH "foto" ("product_id", "ad", "dosya") AS (
  VALUES
    (211, 'lotus', 'laffogato-lotus'),
    (208, '^kiscay', 'winter-tea'),
    (209, '^papatya', 'chamomile-tea'),
    (210, '^yasemin', 'jasmine-tea'),
    (103, 'yenilebilir', 'edible-cup'),
    (139, '^cookiepie', 'cookie-pie'),
    (182, 'waffle', 'waffle'),
    (183, 'casata', 'laf-casata'),
    (133, '^beypazari', 'soda-bottle'),
    (102, '^damla.*soda', 'soda-bottle'),
    (100, '^(pet|damla)?su($|pet|sise|[0-9])', 'water-bottle')
),
"hedef" AS (
  SELECT si."id", 'https://laffogato.net/menu/studio/' || f."dosya" || '.webp' AS "url"
  FROM "foto" f
  JOIN "products" p ON p."id" = f."product_id"
    AND regexp_replace(lower(translate(p."name", 'ÇĞİIÖŞÜıÂÎÛâîûçğöşü', 'cgiiosuiaiuaiucgosu')), '[^a-z0-9]', '', 'g') ~ f."ad"
  JOIN "sale_items" si ON si."id" = p."sale_item_id"
  WHERE si."archived_at" IS NULL AND si."site_menu_id" IS NULL AND NULLIF(btrim(si."image_url"), '') IS NULL
),
"yazilan" AS (
  UPDATE "sale_items" s SET "image_url" = h."url", "updated_by" = 'Sistem', "rev" = s."rev" + 1, "updated_at" = now()
  FROM "hedef" h
  WHERE s."id" = h."id"
  RETURNING s."id", s."name", s."image_url"
),
"isaret" AS (
  INSERT INTO "integration_state" ("key", "value")
  SELECT 'pos_menu:' || b."branch_id", jsonb_build_object('n', 1, 'at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
  FROM (SELECT DISTINCT sb."branch_id" FROM "sale_item_branches" sb JOIN "yazilan" y ON y."id" = sb."sale_item_id") b
  ORDER BY b."branch_id"
  ON CONFLICT ("key") DO UPDATE SET
    "value" = jsonb_build_object(
      'n', CASE WHEN jsonb_typeof("integration_state"."value" -> 'n') = 'number' THEN ("integration_state"."value" ->> 'n')::numeric::int ELSE 0 END + 1,
      'at', excluded."value" ->> 'at'),
    "updated_at" = now()
  RETURNING "key"
)
INSERT INTO "activity_log" ("user_name", "action", "detail", "branch_id")
SELECT 'Sistem', 'Ürünün kasadaki görseli verildi', y."name" || ' · ' || y."image_url",
  -- Tek şubenin ürünüyse o şubenin kaydı, değilse işletme geneli (src/server/actions/urun-gorseli.ts ile aynı)
  (SELECT CASE WHEN count(*) = 1 THEN min(sb."branch_id") END FROM "sale_item_branches" sb WHERE sb."sale_item_id" = y."id")
FROM "yazilan" y ORDER BY y."id";
