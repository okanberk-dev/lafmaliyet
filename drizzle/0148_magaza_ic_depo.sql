-- Mağazanın iç depoları ve depo transferi (docs/MAGAZA-STOK.md › İç depolar ve depo transferi; sözleşme seviyesi 3,
-- docs/MAGAZA-STOK-SOZLESME.md › Sürüm uyumu). Yalnız ekleme: yeni `magaza_depolari` tablosu; belgeye boş bırakılabilir iki
-- sütun (`depo_id`, `hedef_depo_id`; boş = Mağaza) ve özete boş bırakılabilir `depo_bakiyeleri`. Türün ve kasanın bekleme
-- nedeninin denetimi aynı listeye `transfer` ve `depo_yok` eklenerek yeniden kurulur (0144'ün kalıbı); hiçbir kayda
-- dokunulmaz, var olan belgeler Mağaza'da kalır. Geri dönüş: eski kod transfer ve depolu belge yazmaz; sütunlar ve tablo
-- yerinde bırakılır.
CREATE TABLE "magaza_depolari" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"ad" text NOT NULL,
	"kod" text,
	"not" text,
	"arsivlendi_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"olusturan_id" integer,
	"guncelleyen_id" integer,
	CONSTRAINT "magaza_depolari_ad_ck" CHECK (length("magaza_depolari"."ad") between 1 and 60 and "magaza_depolari"."ad" = btrim("magaza_depolari"."ad")),
	CONSTRAINT "magaza_depolari_kod_ck" CHECK ("magaza_depolari"."kod" is null or "magaza_depolari"."kod" ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'),
	CONSTRAINT "magaza_depolari_not_ck" CHECK ("magaza_depolari"."not" is null or length("magaza_depolari"."not") <= 500)
);
--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" DROP CONSTRAINT "magaza_stok_belgeleri_tur_ck";--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" DROP CONSTRAINT "magaza_stok_belgeleri_kasa_durum_ck";--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "depo_id" integer;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "hedef_depo_id" integer;--> statement-breakpoint
ALTER TABLE "magaza_stok_ozetleri" ADD COLUMN "depo_bakiyeleri" jsonb;--> statement-breakpoint
ALTER TABLE "magaza_depolari" ADD CONSTRAINT "magaza_depolari_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_depolari" ADD CONSTRAINT "magaza_depolari_olusturan_id_users_id_fk" FOREIGN KEY ("olusturan_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_depolari" ADD CONSTRAINT "magaza_depolari_guncelleyen_id_users_id_fk" FOREIGN KEY ("guncelleyen_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "magaza_depolari_ad_uq" ON "magaza_depolari" USING btree ("branch_id",lower("ad"));--> statement-breakpoint
CREATE UNIQUE INDEX "magaza_depolari_kod_uq" ON "magaza_depolari" USING btree ("branch_id","kod") WHERE kod is not null;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_depo_id_magaza_depolari_id_fk" FOREIGN KEY ("depo_id") REFERENCES "public"."magaza_depolari"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_hedef_depo_id_magaza_depolari_id_fk" FOREIGN KEY ("hedef_depo_id") REFERENCES "public"."magaza_depolari"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "magaza_stok_belgeleri_depo_idx" ON "magaza_stok_belgeleri" USING btree ("depo_id") WHERE depo_id is not null;--> statement-breakpoint
CREATE INDEX "magaza_stok_belgeleri_hedef_depo_idx" ON "magaza_stok_belgeleri" USING btree ("hedef_depo_id") WHERE hedef_depo_id is not null;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_depo_ck" CHECK ((("magaza_stok_belgeleri"."tur" = 'transfer' and "magaza_stok_belgeleri"."depo_id" is distinct from "magaza_stok_belgeleri"."hedef_depo_id") or ("magaza_stok_belgeleri"."tur" <> 'transfer' and "magaza_stok_belgeleri"."hedef_depo_id" is null)) and not ("magaza_stok_belgeleri"."acilis" and "magaza_stok_belgeleri"."depo_id" is not null));--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_tur_ck" CHECK ("magaza_stok_belgeleri"."tur" in ('sayim', 'mal_kabul', 'cikis', 'transfer'));--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_kasa_durum_ck" CHECK ("magaza_stok_belgeleri"."kasa_durum_neden" is null or "magaza_stok_belgeleri"."kasa_durum_neden" in ('yeniden_hesap', 'egitim_degisti', 'urun_yok', 'onceki_belge', 'seviye', 'bicim', 'depo_yok'));--> statement-breakpoint
ALTER TABLE "magaza_stok_ozetleri" ADD CONSTRAINT "magaza_stok_ozetleri_depo_bakiyeleri_ck" CHECK ("magaza_stok_ozetleri"."depo_bakiyeleri" is null or jsonb_typeof("magaza_stok_ozetleri"."depo_bakiyeleri") = 'array');