CREATE TABLE "magaza_stok_belge_satirlari" (
	"belge_id" integer NOT NULL,
	"urun_id" integer NOT NULL,
	"sayilan" integer NOT NULL,
	"ilk_okutma" timestamp with time zone,
	"son_okutma" timestamp with time zone,
	"kapsam_disi" boolean DEFAULT false NOT NULL,
	"sayilmadi" boolean DEFAULT false NOT NULL,
	"kasada_yok" boolean DEFAULT false NOT NULL,
	"beklenen" integer,
	"fark" integer,
	"hareket_gordu" boolean,
	"karar" text,
	"uygulanmadi" text,
	CONSTRAINT "magaza_stok_belge_satirlari_belge_id_urun_id_pk" PRIMARY KEY("belge_id","urun_id"),
	CONSTRAINT "magaza_stok_belge_satirlari_sayilan_ck" CHECK ("magaza_stok_belge_satirlari"."sayilan" >= 0),
	CONSTRAINT "magaza_stok_belge_satirlari_karar_ck" CHECK ("magaza_stok_belge_satirlari"."karar" is null or "magaza_stok_belge_satirlari"."karar" in ('onay', 'ret')),
	CONSTRAINT "magaza_stok_belge_satirlari_uygulanmadi_ck" CHECK ("magaza_stok_belge_satirlari"."uygulanmadi" is null or "magaza_stok_belge_satirlari"."uygulanmadi" in ('urun_yok', 'hizmet'))
);
--> statement-breakpoint
CREATE TABLE "magaza_stok_belgeleri" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"tur" text NOT NULL,
	"durum" text NOT NULL,
	"surum" integer NOT NULL,
	"kapsam" text,
	"kapsam_kategoriler" jsonb,
	"kapsam_urunler" jsonb,
	"acilis" boolean DEFAULT false NOT NULL,
	"kaynak_tur" text,
	"kaynak_no" text,
	"tedarikci_adi" text,
	"neden" text,
	"not" text,
	"sayilmayanlar" text,
	"egitim" boolean,
	"kasa_kimligi" text,
	"cekildi_at" timestamp with time zone,
	"kasa_durum_neden" text,
	"kasa_durum_sayi" integer,
	"kasa_durum_at" timestamp with time zone,
	"kasa_bildirimleri" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"disarida" integer,
	"acan_id" integer,
	"acildi_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bitiren_id" integer,
	"bitti_at" timestamp with time zone,
	"sonuc_at" timestamp with time zone,
	"onaylayan_id" integer,
	"onaylayan_adi" text,
	"onaylandi_at" timestamp with time zone,
	"uygulandi_at" timestamp with time zone,
	"iptal_eden_id" integer,
	"iptal_at" timestamp with time zone,
	"iptal_nedeni" text,
	"geri_ceken_id" integer,
	"geri_cekildi_at" timestamp with time zone,
	"geri_cekme_nedeni" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "magaza_stok_belgeleri_tur_ck" CHECK ("magaza_stok_belgeleri"."tur" in ('sayim', 'mal_kabul', 'cikis')),
	CONSTRAINT "magaza_stok_belgeleri_durum_ck" CHECK (("magaza_stok_belgeleri"."tur" = 'sayim' and "magaza_stok_belgeleri"."durum" in ('sayiliyor', 'kasada', 'incelemede', 'onaylandi', 'uygulandi', 'iptal', 'geri_cekildi')) or ("magaza_stok_belgeleri"."tur" <> 'sayim' and "magaza_stok_belgeleri"."durum" in ('taslak', 'onaylandi', 'uygulandi', 'iptal', 'geri_cekildi'))),
	CONSTRAINT "magaza_stok_belgeleri_surum_ck" CHECK ("magaza_stok_belgeleri"."surum" > 0),
	CONSTRAINT "magaza_stok_belgeleri_kapsam_ck" CHECK (("magaza_stok_belgeleri"."tur" = 'sayim' and "magaza_stok_belgeleri"."kapsam" in ('tam', 'bolum')) or ("magaza_stok_belgeleri"."tur" <> 'sayim' and "magaza_stok_belgeleri"."kapsam" is null)),
	CONSTRAINT "magaza_stok_belgeleri_kategoriler_ck" CHECK ("magaza_stok_belgeleri"."kapsam_kategoriler" is null or jsonb_typeof("magaza_stok_belgeleri"."kapsam_kategoriler") = 'array'),
	CONSTRAINT "magaza_stok_belgeleri_kapsam_urunler_ck" CHECK ("magaza_stok_belgeleri"."kapsam_urunler" is null or jsonb_typeof("magaza_stok_belgeleri"."kapsam_urunler") = 'array'),
	CONSTRAINT "magaza_stok_belgeleri_kaynak_ck" CHECK ("magaza_stok_belgeleri"."kaynak_tur" is null or ("magaza_stok_belgeleri"."tur" = 'mal_kabul' and "magaza_stok_belgeleri"."kaynak_tur" in ('ithalat', 'tedarikci', 'duzeltme'))),
	CONSTRAINT "magaza_stok_belgeleri_neden_ck" CHECK ("magaza_stok_belgeleri"."neden" is null or ("magaza_stok_belgeleri"."tur" = 'cikis' and "magaza_stok_belgeleri"."neden" in ('hasar', 'kayip', 'tedarikciye_iade', 'ic_kullanim', 'diger'))),
	CONSTRAINT "magaza_stok_belgeleri_sayilmayanlar_ck" CHECK ("magaza_stok_belgeleri"."sayilmayanlar" is null or ("magaza_stok_belgeleri"."tur" = 'sayim' and "magaza_stok_belgeleri"."sayilmayanlar" in ('degistirme', 'sifirla'))),
	CONSTRAINT "magaza_stok_belgeleri_kasa_kimligi_ck" CHECK ("magaza_stok_belgeleri"."kasa_kimligi" is null or "magaza_stok_belgeleri"."kasa_kimligi" ~ '^[A-Za-z0-9_-]{8,64}$'),
	CONSTRAINT "magaza_stok_belgeleri_kasa_durum_ck" CHECK ("magaza_stok_belgeleri"."kasa_durum_neden" is null or "magaza_stok_belgeleri"."kasa_durum_neden" in ('yeniden_hesap', 'egitim_degisti', 'urun_yok', 'onceki_belge', 'seviye', 'bicim')),
	CONSTRAINT "magaza_stok_belgeleri_bildirimler_ck" CHECK (jsonb_typeof("magaza_stok_belgeleri"."kasa_bildirimleri") = 'object')
);
--> statement-breakpoint
CREATE TABLE "magaza_stok_okutmalari" (
	"id" uuid PRIMARY KEY NOT NULL,
	"belge_id" integer NOT NULL,
	"urun_id" integer,
	"barkod" text,
	"barkod_norm" text,
	"adet" integer NOT NULL,
	"geri_alinan" uuid,
	"bolum" text,
	"not" text,
	"kisi_id" integer,
	"kisi_adi" text,
	"cihaz" text NOT NULL,
	"cihaz_adi" text,
	"zaman" timestamp with time zone NOT NULL,
	"istemci_zamani" timestamp with time zone NOT NULL,
	"varis_at" timestamp with time zone DEFAULT now() NOT NULL,
	"gec" boolean DEFAULT false NOT NULL,
	CONSTRAINT "magaza_stok_okutmalari_adet_ck" CHECK ("magaza_stok_okutmalari"."adet" <> 0 and ("magaza_stok_okutmalari"."adet" > 0 or "magaza_stok_okutmalari"."geri_alinan" is not null)),
	CONSTRAINT "magaza_stok_okutmalari_kod_ck" CHECK ("magaza_stok_okutmalari"."urun_id" is not null or "magaza_stok_okutmalari"."barkod" is not null),
	CONSTRAINT "magaza_stok_okutmalari_metin_ck" CHECK (coalesce(length("magaza_stok_okutmalari"."barkod"), 0) <= 80 and coalesce(length("magaza_stok_okutmalari"."bolum"), 0) <= 40 and coalesce(length("magaza_stok_okutmalari"."cihaz"), 0) <= 80)
);
--> statement-breakpoint
ALTER TABLE "magaza_stok_belge_satirlari" ADD CONSTRAINT "magaza_stok_belge_satirlari_belge_id_magaza_stok_belgeleri_id_fk" FOREIGN KEY ("belge_id") REFERENCES "public"."magaza_stok_belgeleri"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belge_satirlari" ADD CONSTRAINT "magaza_stok_belge_satirlari_urun_id_perakende_urunler_id_fk" FOREIGN KEY ("urun_id") REFERENCES "public"."perakende_urunler"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_acan_id_users_id_fk" FOREIGN KEY ("acan_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_bitiren_id_users_id_fk" FOREIGN KEY ("bitiren_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_onaylayan_id_users_id_fk" FOREIGN KEY ("onaylayan_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_iptal_eden_id_users_id_fk" FOREIGN KEY ("iptal_eden_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_geri_ceken_id_users_id_fk" FOREIGN KEY ("geri_ceken_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_okutmalari" ADD CONSTRAINT "magaza_stok_okutmalari_belge_id_magaza_stok_belgeleri_id_fk" FOREIGN KEY ("belge_id") REFERENCES "public"."magaza_stok_belgeleri"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_okutmalari" ADD CONSTRAINT "magaza_stok_okutmalari_urun_id_perakende_urunler_id_fk" FOREIGN KEY ("urun_id") REFERENCES "public"."perakende_urunler"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_okutmalari" ADD CONSTRAINT "magaza_stok_okutmalari_kisi_id_users_id_fk" FOREIGN KEY ("kisi_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "magaza_stok_belge_satirlari_urun_idx" ON "magaza_stok_belge_satirlari" USING btree ("urun_id");--> statement-breakpoint
CREATE INDEX "magaza_stok_belgeleri_sube_idx" ON "magaza_stok_belgeleri" USING btree ("branch_id","durum");--> statement-breakpoint
CREATE INDEX "magaza_stok_belgeleri_surum_idx" ON "magaza_stok_belgeleri" USING btree ("branch_id","surum");--> statement-breakpoint
CREATE UNIQUE INDEX "magaza_stok_belgeleri_acik_sayim_uq" ON "magaza_stok_belgeleri" USING btree ("branch_id") WHERE tur = 'sayim' and durum in ('sayiliyor', 'kasada', 'incelemede', 'onaylandi');--> statement-breakpoint
CREATE INDEX "magaza_stok_okutmalari_belge_urun_idx" ON "magaza_stok_okutmalari" USING btree ("belge_id","urun_id");--> statement-breakpoint
CREATE INDEX "magaza_stok_okutmalari_bilinmeyen_idx" ON "magaza_stok_okutmalari" USING btree ("belge_id") WHERE urun_id is null;--> statement-breakpoint
CREATE INDEX "magaza_stok_okutmalari_cihaz_idx" ON "magaza_stok_okutmalari" USING btree ("belge_id","cihaz");