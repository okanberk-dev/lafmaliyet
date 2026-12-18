-- Fatura kategorileri tablosu (P6a, 17 Aralık 2026; docs/PARASUT.md › 4. Kategori): liste koddan tabloya taşındı, Ayarlar ›
-- Fatura kategorileri'nde düzenlenir. Tohum o günkü kod listesinin aynısıdır (sıra, ad ve gelir-giderdeki yer), kayıtların
-- hiçbirine dokunulmaz. "key" kayıtlarda duran değerdir ve değişmez, "name" ekrandaki addır. "ortak_hesabi" rolündeki satır
-- sahibin yazdığı kategori adıdır; kod onu adıyla değil rolüyle tanır, adı Ayarlar'dan değiştirilir. Geri dönüş: eski kod
-- tabloyla da çalışır, tablo yerinde bırakılır. Düşürülecekse (DROP TABLE "invoice_categories") bu göçün kaydı da aynı
-- işlemde silinir: drizzle.__drizzle_migrations'ta created_at'i drizzle/meta/_journal.json'daki "when" olan satır. Kayıt
-- kalırsa yeniden yayında göç atlanır, tablo geri gelmez ve faturaları okuyan sayfalar açılmaz.
CREATE TABLE "invoice_categories" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'gider' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
INSERT INTO "invoice_categories" ("key", "name", "role", "sort_order") VALUES
	('Hammadde & İçecek', 'Hammadde & İçecek', 'mal', 1),
	('Tatlı & Hazır Ürün', 'Tatlı & Hazır Ürün', 'mal', 2),
	('Ambalaj', 'Ambalaj', 'mal', 3),
	('Kira & AVM', 'Kira & AVM', 'gider', 4),
	('Kuruluş & Demirbaş', 'Kuruluş & Demirbaş', 'gider', 5),
	('Yazılım & POS', 'Yazılım & POS', 'gider', 6),
	('Reklam & Tabela', 'Reklam & Tabela', 'gider', 7),
	('Hizmet', 'Hizmet', 'gider', 8),
	('Komisyon', 'Komisyon', 'komisyon', 9),
	('Karaoke box', 'Karaoke box', 'kafe_disi', 10),
	('Alp Koç', 'Alp Koç', 'ortak_hesabi', 11),
	('Temizlik & Sarf', 'Temizlik & Sarf', 'gider', 12),
	('Diğer', 'Diğer', 'gider', 13)
ON CONFLICT DO NOTHING;
