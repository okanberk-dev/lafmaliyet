CREATE TABLE "perakende_urunler" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"ad" text NOT NULL,
	"barkod" text,
	"sku" text,
	"grup_kodu" text,
	"nitelikler" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"kategori_yolu" text,
	"satis_birimi" text DEFAULT 'adet' NOT NULL,
	"fiyat" integer NOT NULL,
	"liste_fiyati" integer,
	"vergi_kodu" text,
	"alis_maliyeti" integer,
	"mense_ulke" text,
	"ambalaj_birimi" text,
	"miktar_birimi" text,
	"siniflandirma_kodu" text,
	"aktif" boolean DEFAULT true NOT NULL,
	"arsivlendi_at" timestamp with time zone,
	"rev" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"olusturan_id" integer,
	"guncelleyen_id" integer,
	CONSTRAINT "perakende_urunler_ad_ck" CHECK (length("perakende_urunler"."ad") between 1 and 200),
	CONSTRAINT "perakende_urunler_kod_ck" CHECK (coalesce(length("perakende_urunler"."barkod"), 0) <= 40 and coalesce(length("perakende_urunler"."sku"), 0) <= 40 and coalesce(length("perakende_urunler"."grup_kodu"), 0) <= 40),
	CONSTRAINT "perakende_urunler_nitelikler_ck" CHECK (jsonb_typeof("perakende_urunler"."nitelikler") = 'array'),
	CONSTRAINT "perakende_urunler_fiyat_ck" CHECK ("perakende_urunler"."fiyat" >= 0 and ("perakende_urunler"."liste_fiyati" is null or "perakende_urunler"."liste_fiyati" >= "perakende_urunler"."fiyat")),
	CONSTRAINT "perakende_urunler_maliyet_ck" CHECK ("perakende_urunler"."alis_maliyeti" is null or "perakende_urunler"."alis_maliyeti" >= 0),
	CONSTRAINT "perakende_urunler_vergi_ck" CHECK ("perakende_urunler"."vergi_kodu" is null or "perakende_urunler"."vergi_kodu" ~ '^[A-Z0-9]{1,4}$'),
	CONSTRAINT "perakende_urunler_kra_ck" CHECK (("perakende_urunler"."mense_ulke" is null or "perakende_urunler"."mense_ulke" ~ '^[A-Z]{2}$') and ("perakende_urunler"."ambalaj_birimi" is null or "perakende_urunler"."ambalaj_birimi" ~ '^[A-Z0-9]{1,5}$') and ("perakende_urunler"."miktar_birimi" is null or "perakende_urunler"."miktar_birimi" ~ '^[A-Z0-9]{1,5}$') and ("perakende_urunler"."siniflandirma_kodu" is null or "perakende_urunler"."siniflandirma_kodu" ~ '^[0-9A-Z]{1,20}$'))
);
--> statement-breakpoint
ALTER TABLE "perakende_urunler" ADD CONSTRAINT "perakende_urunler_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_urunler" ADD CONSTRAINT "perakende_urunler_olusturan_id_users_id_fk" FOREIGN KEY ("olusturan_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_urunler" ADD CONSTRAINT "perakende_urunler_guncelleyen_id_users_id_fk" FOREIGN KEY ("guncelleyen_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "perakende_urunler_barkod_uq" ON "perakende_urunler" USING btree ("branch_id","barkod") WHERE barkod is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "perakende_urunler_sku_uq" ON "perakende_urunler" USING btree ("branch_id","sku") WHERE sku is not null;--> statement-breakpoint
CREATE INDEX "perakende_urunler_grup_idx" ON "perakende_urunler" USING btree ("branch_id","grup_kodu");--> statement-breakpoint
CREATE INDEX "perakende_urunler_kategori_idx" ON "perakende_urunler" USING btree ("branch_id","kategori_yolu" text_pattern_ops);