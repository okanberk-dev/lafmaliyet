-- Hammadde kategorileri ve sayım grupları tabloları (P6b, 17 Aralık 2026; docs/AYARLAR.md › Hammadde kategorileri ve sayım
-- grupları): iki liste koddan tabloya taşındı, Ayarlar'da düzenlenir. Tohum o günkü kod listelerinin aynısıdır (sıra ve ad);
-- hammaddelerin hiçbirine dokunulmaz. "key" hammaddede duran değerdir ve değişmez, "name" ekrandaki addır. Geri dönüş: eski
-- kod tablolarla da çalışır, tablolar yerinde bırakılır. Düşürüleceklerse (DROP TABLE "ingredient_categories", "count_groups")
-- bu göçün kaydı da aynı işlemde silinir: drizzle.__drizzle_migrations'ta created_at'i drizzle/meta/_journal.json'daki "when"
-- olan satır. Kayıt kalırsa yeniden yayında göç atlanır, tablolar geri gelmez ve hammadde okuyan sayfalar açılmaz.
CREATE TABLE "count_groups" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "count_groups_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "ingredient_categories" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
INSERT INTO "ingredient_categories" ("key", "name", "sort_order") VALUES
	('Kahve', 'Kahve', 1),
	('Süt', 'Süt', 2),
	('Sos & Şurup', 'Sos & Şurup', 3),
	('Püre', 'Püre', 4),
	('Toz', 'Toz', 5),
	('Dondurma', 'Dondurma', 6),
	('Tatlı', 'Tatlı', 7),
	('Atıştırmalık', 'Atıştırmalık', 8),
	('Şişe İçecek', 'Şişe İçecek', 9),
	('Ambalaj', 'Ambalaj', 10),
	('Diğer', 'Diğer', 11)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "count_groups" ("key", "name", "sort_order") VALUES
	('AMBALAJ MALZEMELERİ', 'AMBALAJ MALZEMELERİ', 1),
	('KAHVE & ÇAY', 'KAHVE & ÇAY', 2),
	('SÜT ÜRÜNLERİ & DONDURMA', 'SÜT ÜRÜNLERİ & DONDURMA', 3),
	('SOS / ŞURUP / PÜRE', 'SOS / ŞURUP / PÜRE', 4),
	('TOZ ÜRÜNLER', 'TOZ ÜRÜNLER', 5),
	('TATLILAR', 'TATLILAR', 6),
	('SANDVİÇ & ATIŞTIRMALIK', 'SANDVİÇ & ATIŞTIRMALIK', 7),
	('İÇECEKLER (şişe)', 'İÇECEKLER (şişe)', 8),
	('DİĞER GIDA ÜRÜNLERİ', 'DİĞER GIDA ÜRÜNLERİ', 9)
ON CONFLICT DO NOTHING;
