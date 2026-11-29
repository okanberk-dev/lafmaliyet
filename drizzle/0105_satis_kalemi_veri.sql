-- Satış kalemlerinin geri doldurulması (docs/planlar/kasa-menu-panelden.md §2.3; şema 0104). Yalnız ekler: var olan
-- satırların hiçbir değeri değişmez, products'ta yalnız boş sale_item_id dolar (updated_at dokunulmaz). Tekrar
-- koşarsa yalnız kalemi olmayan satırları ele alır, var olan kalem ve satırlara dokunmaz (ON CONFLICT DO NOTHING).
-- Kural src/server/menu/sale-items.ts › syncSaleItems ve src/lib/menu/sale-items.ts › saleGroupKey ile aynı:
-- 1. Siteye bağlı her kalem kimliği (products.site_menu_id) bir kalem: origin 'site', ad sitenin kopyasındaki ad
--    (integration_state › menu_site_items; yoksa satırın adı); o kimliğin satırları (M ve L yuvası) bağlanır.
-- 2. Kalan satırlar ada göre: bir ad bir kalem (M ve L birlikte), origin 'panel'. Aynı adın Tek satırı ayrı kalem.
-- Kategori: kalemin M ya da Tek satırınınki (yoksa L'ninki). Kimlikler satırların sırasıyla (ilk ürün kimliği).
DO $$
DECLARE
  g record;
  item_id integer;
  site_items jsonb;
  site_name text;
  tek_split integer;
  linked_n integer := 0;
  panel_n integer := 0;
BEGIN
  SELECT CASE WHEN jsonb_typeof(st."value") = 'string' THEN (st."value" #>> '{}')::jsonb ELSE st."value" END -> 'items'
  INTO site_items
  FROM "integration_state" st
  WHERE st."key" = 'menu_site_items';
  IF site_items IS NULL OR jsonb_typeof(site_items) <> 'array' THEN
    site_items := '[]'::jsonb;
  END IF;

  FOR g IN
    SELECT
      p."site_menu_id" AS site_id,
      CASE WHEN p."site_menu_id" IS NULL THEN p."name" END AS panel_name,
      CASE WHEN p."site_menu_id" IS NULL THEN p."size" = 'Tek' END AS tek,
      (array_agg(p."name" ORDER BY (p."size" = 'L'), p."id"))[1] AS row_name,
      (array_agg(p."category_id" ORDER BY (p."size" = 'L'), p."id"))[1] AS category_id,
      min(p."id") AS first_id
    FROM "products" p
    WHERE p."sale_item_id" IS NULL
    GROUP BY 1, 2, 3
    ORDER BY first_id
  LOOP
    IF g.site_id IS NOT NULL THEN
      SELECT si."id" INTO item_id FROM "sale_items" si WHERE si."site_menu_id" = g.site_id;
      IF item_id IS NULL THEN
        SELECT NULLIF(btrim(e ->> 'name'), '') INTO site_name
        FROM jsonb_array_elements(site_items) e
        WHERE e ->> 'id' = g.site_id
        LIMIT 1;
        INSERT INTO "sale_items" ("name", "category_id", "site_menu_id", "origin")
        VALUES (COALESCE(site_name, g.row_name), g.category_id, g.site_id, 'site')
        RETURNING "id" INTO item_id;
        linked_n := linked_n + 1;
      END IF;
      UPDATE "products" SET "sale_item_id" = item_id WHERE "site_menu_id" = g.site_id AND "sale_item_id" IS NULL;
    ELSE
      INSERT INTO "sale_items" ("name", "category_id", "origin")
      VALUES (g.panel_name, g.category_id, 'panel')
      RETURNING "id" INTO item_id;
      panel_n := panel_n + 1;
      UPDATE "products" SET "sale_item_id" = item_id
      WHERE "site_menu_id" IS NULL AND "sale_item_id" IS NULL AND "name" = g.panel_name AND ("size" = 'Tek') = g.tek;
    END IF;
  END LOOP;

  SELECT count(*) INTO tek_split
  FROM (
    SELECT p."name" FROM "products" p WHERE p."site_menu_id" IS NULL GROUP BY p."name"
    HAVING bool_or(p."size" = 'Tek') AND bool_or(p."size" <> 'Tek')
  ) x;
  RAISE NOTICE 'satış kalemi: % bağlı, % bağsız kalem açıldı; aynı adda Tek ve M/L olan ad: %', linked_n, panel_n, tek_split;
END $$;
--> statement-breakpoint
-- 3. Kalemin şubeleri: yalnız bağlı kalemler, `site` özelliği açık her şubede menüde ve müşteri yüzünde. Bağlı olmayan
--    var olan kalem hiçbir şubeye üye yapılmaz (bugün kasaya gitmiyorlar; tasarım §2.3 madde 4, KM-2).
INSERT INTO "sale_item_branches" ("sale_item_id", "branch_id", "on_menu", "customer_menu")
SELECT si."id", b."id", true, true
FROM "sale_items" si
CROSS JOIN "branches" b
WHERE si."site_menu_id" IS NOT NULL AND si."archived_at" IS NULL AND 'site' = ANY (b."features")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- 5. Şube fiyatı: sitenin satırlarının kopyası (integration_state › menu_site_branch_prices) source 'site' ile. Kalemi ya
--    da şubesi olmayan satır ve denetime uymayan değer (fiyat 0 ya da eksi) alınmaz.
WITH "snap" AS (
  SELECT CASE WHEN jsonb_typeof(st."value") = 'string' THEN (st."value" #>> '{}')::jsonb ELSE st."value" END AS v
  FROM "integration_state" st
  WHERE st."key" = 'menu_site_branch_prices'
),
"r" AS (
  SELECT e
  FROM "snap", jsonb_array_elements(CASE WHEN jsonb_typeof("snap".v -> 'rows') = 'array' THEN "snap".v -> 'rows' ELSE '[]'::jsonb END) e
)
INSERT INTO "sale_item_branch_prices" ("sale_item_id", "branch_id", "price_minor", "price_minor_l", "effective_from", "source", "created_by", "created_at")
SELECT
  si."id",
  b."id",
  (r.e ->> 'priceMinor')::integer,
  COALESCE((r.e ->> 'priceMinorL')::integer, 0),
  (r.e ->> 'effectiveFrom')::timestamptz,
  'site',
  'laffogato.net',
  COALESCE(NULLIF(r.e ->> 'createdAt', '')::timestamptz, now())
FROM "r"
JOIN "sale_items" si ON si."site_menu_id" = r.e ->> 'id'
JOIN "branches" b ON b."id" = r.e ->> 'branch'
WHERE ((r.e ->> 'priceMinor') IS NULL OR (r.e ->> 'priceMinor')::integer > 0)
  AND COALESCE((r.e ->> 'priceMinorL')::integer, 0) >= 0
ON CONFLICT DO NOTHING;
