CREATE TABLE "perakende_ice_aktarma_urunleri" (
	"id" serial PRIMARY KEY NOT NULL,
	"aktarma_id" integer NOT NULL,
	"urun_id" integer NOT NULL,
	"satir_no" integer NOT NULL,
	"islem" text NOT NULL,
	"once" jsonb,
	"sonra" jsonb NOT NULL,
	"rev_sonra" integer NOT NULL,
	"geri_alma" text,
	"geri_rev" integer,
	CONSTRAINT "perakende_ice_aktarma_urunleri_satir_ck" CHECK ("perakende_ice_aktarma_urunleri"."satir_no" >= 2),
	CONSTRAINT "perakende_ice_aktarma_urunleri_islem_ck" CHECK ("perakende_ice_aktarma_urunleri"."islem" in ('eklendi', 'guncellendi', 'arsivden_alindi')),
	CONSTRAINT "perakende_ice_aktarma_urunleri_once_ck" CHECK (("perakende_ice_aktarma_urunleri"."islem" = 'eklendi') = ("perakende_ice_aktarma_urunleri"."once" is null) and ("perakende_ice_aktarma_urunleri"."once" is null or jsonb_typeof("perakende_ice_aktarma_urunleri"."once") = 'object')),
	CONSTRAINT "perakende_ice_aktarma_urunleri_sonra_ck" CHECK (jsonb_typeof("perakende_ice_aktarma_urunleri"."sonra") = 'object'),
	CONSTRAINT "perakende_ice_aktarma_urunleri_geri_ck" CHECK (("perakende_ice_aktarma_urunleri"."geri_alma" is null or "perakende_ice_aktarma_urunleri"."geri_alma" in ('geri_alindi', 'arsivlendi', 'atlandi_degisti', 'atlandi_cakisma', 'atlandi_stok')) and coalesce("perakende_ice_aktarma_urunleri"."geri_alma" in ('geri_alindi', 'arsivlendi'), false) = ("perakende_ice_aktarma_urunleri"."geri_rev" is not null))
);
--> statement-breakpoint
CREATE TABLE "perakende_ice_aktarmalar" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"durum" text NOT NULL,
	"dosya_adi" text NOT NULL,
	"bicim" text NOT NULL,
	"dosya_ozeti" text NOT NULL,
	"plan_ozeti" text NOT NULL,
	"satir_sayisi" integer NOT NULL,
	"girdi" jsonb,
	"hedef" jsonb,
	"rapor" jsonb,
	"sayilar" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"maliyet_var" boolean DEFAULT false NOT NULL,
	"olusturan_id" integer,
	"olusturan_adi" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"onizlendi_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uygulandi_at" timestamp with time zone,
	"geri_alindi_at" timestamp with time zone,
	"geri_alan_id" integer,
	"geri_alan_adi" text,
	CONSTRAINT "perakende_ice_aktarmalar_durum_ck" CHECK ("perakende_ice_aktarmalar"."durum" in ('taslak', 'uygulandi', 'geri_alindi')),
	CONSTRAINT "perakende_ice_aktarmalar_dosya_adi_ck" CHECK (char_length("perakende_ice_aktarmalar"."dosya_adi") between 1 and 200),
	CONSTRAINT "perakende_ice_aktarmalar_bicim_ck" CHECK ("perakende_ice_aktarmalar"."bicim" in ('xlsx', 'csv')),
	CONSTRAINT "perakende_ice_aktarmalar_ozet_ck" CHECK ("perakende_ice_aktarmalar"."dosya_ozeti" ~ '^[0-9a-f]{64}$' and "perakende_ice_aktarmalar"."plan_ozeti" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "perakende_ice_aktarmalar_satir_ck" CHECK ("perakende_ice_aktarmalar"."satir_sayisi" >= 0),
	CONSTRAINT "perakende_ice_aktarmalar_hedef_ck" CHECK ("perakende_ice_aktarmalar"."hedef" is null or jsonb_typeof("perakende_ice_aktarmalar"."hedef") = 'array'),
	CONSTRAINT "perakende_ice_aktarmalar_sayilar_ck" CHECK (jsonb_typeof("perakende_ice_aktarmalar"."sayilar") = 'object'),
	CONSTRAINT "perakende_ice_aktarmalar_durum_an_ck" CHECK (("perakende_ice_aktarmalar"."durum" = 'taslak') = ("perakende_ice_aktarmalar"."uygulandi_at" is null) and ("perakende_ice_aktarmalar"."durum" = 'geri_alindi') = ("perakende_ice_aktarmalar"."geri_alindi_at" is not null) and ("perakende_ice_aktarmalar"."durum" = 'taslak') = ("perakende_ice_aktarmalar"."girdi" is not null))
);
--> statement-breakpoint
ALTER TABLE "perakende_ice_aktarma_urunleri" ADD CONSTRAINT "perakende_ice_aktarma_urunleri_aktarma_id_perakende_ice_aktarmalar_id_fk" FOREIGN KEY ("aktarma_id") REFERENCES "public"."perakende_ice_aktarmalar"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_ice_aktarma_urunleri" ADD CONSTRAINT "perakende_ice_aktarma_urunleri_urun_id_perakende_urunler_id_fk" FOREIGN KEY ("urun_id") REFERENCES "public"."perakende_urunler"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_ice_aktarmalar" ADD CONSTRAINT "perakende_ice_aktarmalar_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_ice_aktarmalar" ADD CONSTRAINT "perakende_ice_aktarmalar_olusturan_id_users_id_fk" FOREIGN KEY ("olusturan_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_ice_aktarmalar" ADD CONSTRAINT "perakende_ice_aktarmalar_geri_alan_id_users_id_fk" FOREIGN KEY ("geri_alan_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "perakende_ice_aktarma_urunleri_uq" ON "perakende_ice_aktarma_urunleri" USING btree ("aktarma_id","urun_id");--> statement-breakpoint
CREATE INDEX "perakende_ice_aktarma_urunleri_urun_idx" ON "perakende_ice_aktarma_urunleri" USING btree ("urun_id");--> statement-breakpoint
CREATE INDEX "perakende_ice_aktarmalar_sube_idx" ON "perakende_ice_aktarmalar" USING btree ("branch_id","id");