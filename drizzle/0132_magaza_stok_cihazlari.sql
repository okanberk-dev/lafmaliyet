CREATE TABLE "magaza_stok_cihazlari" (
	"belge_id" integer NOT NULL,
	"cihaz" text NOT NULL,
	"kisi_id" integer NOT NULL,
	"kisi_adi" text,
	"cihaz_adi" text,
	"son_temas" timestamp with time zone NOT NULL,
	"kuyrukta" integer,
	CONSTRAINT "magaza_stok_cihazlari_belge_id_cihaz_kisi_id_pk" PRIMARY KEY("belge_id","cihaz","kisi_id"),
	CONSTRAINT "magaza_stok_cihazlari_kuyrukta_ck" CHECK ("magaza_stok_cihazlari"."kuyrukta" is null or "magaza_stok_cihazlari"."kuyrukta" >= 0),
	CONSTRAINT "magaza_stok_cihazlari_metin_ck" CHECK (length("magaza_stok_cihazlari"."cihaz") <= 80 and coalesce(length("magaza_stok_cihazlari"."cihaz_adi"), 0) <= 80 and coalesce(length("magaza_stok_cihazlari"."kisi_adi"), 0) <= 80)
);
--> statement-breakpoint
ALTER TABLE "magaza_stok_cihazlari" ADD CONSTRAINT "magaza_stok_cihazlari_belge_id_magaza_stok_belgeleri_id_fk" FOREIGN KEY ("belge_id") REFERENCES "public"."magaza_stok_belgeleri"("id") ON DELETE restrict ON UPDATE no action;