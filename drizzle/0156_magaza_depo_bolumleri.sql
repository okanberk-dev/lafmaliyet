CREATE TABLE "magaza_depo_bolumleri" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"depo_id" integer NOT NULL,
	"ad" text NOT NULL,
	"arsivlendi_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"olusturan_id" integer,
	"guncelleyen_id" integer,
	CONSTRAINT "magaza_depo_bolumleri_ad_ck" CHECK (length("magaza_depo_bolumleri"."ad") between 1 and 40 and "magaza_depo_bolumleri"."ad" = btrim("magaza_depo_bolumleri"."ad"))
);
--> statement-breakpoint
CREATE TABLE "magaza_stok_bolum_hareketleri" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"bolum_id" integer NOT NULL,
	"urun_id" integer NOT NULL,
	"miktar" integer NOT NULL,
	"belge_id" integer,
	"islem_id" uuid,
	"an" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "magaza_stok_bolum_hareketleri_miktar_ck" CHECK ("magaza_stok_bolum_hareketleri"."miktar" <> 0),
	CONSTRAINT "magaza_stok_bolum_hareketleri_kaynak_ck" CHECK (("magaza_stok_bolum_hareketleri"."belge_id" is null) <> ("magaza_stok_bolum_hareketleri"."islem_id" is null))
);
--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "bolum_id" integer;--> statement-breakpoint
ALTER TABLE "magaza_stok_okutmalari" ADD COLUMN "bolum_id" integer;--> statement-breakpoint
ALTER TABLE "magaza_depo_bolumleri" ADD CONSTRAINT "magaza_depo_bolumleri_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_depo_bolumleri" ADD CONSTRAINT "magaza_depo_bolumleri_depo_id_magaza_depolari_id_fk" FOREIGN KEY ("depo_id") REFERENCES "public"."magaza_depolari"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_depo_bolumleri" ADD CONSTRAINT "magaza_depo_bolumleri_olusturan_id_users_id_fk" FOREIGN KEY ("olusturan_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_depo_bolumleri" ADD CONSTRAINT "magaza_depo_bolumleri_guncelleyen_id_users_id_fk" FOREIGN KEY ("guncelleyen_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_bolum_hareketleri" ADD CONSTRAINT "magaza_stok_bolum_hareketleri_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_bolum_hareketleri" ADD CONSTRAINT "magaza_stok_bolum_hareketleri_bolum_id_magaza_depo_bolumleri_id_fk" FOREIGN KEY ("bolum_id") REFERENCES "public"."magaza_depo_bolumleri"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_bolum_hareketleri" ADD CONSTRAINT "magaza_stok_bolum_hareketleri_urun_id_perakende_urunler_id_fk" FOREIGN KEY ("urun_id") REFERENCES "public"."perakende_urunler"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_bolum_hareketleri" ADD CONSTRAINT "magaza_stok_bolum_hareketleri_belge_id_magaza_stok_belgeleri_id_fk" FOREIGN KEY ("belge_id") REFERENCES "public"."magaza_stok_belgeleri"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "magaza_depo_bolumleri_ad_uq" ON "magaza_depo_bolumleri" USING btree ("depo_id",lower("ad"));--> statement-breakpoint
CREATE INDEX "magaza_depo_bolumleri_sube_idx" ON "magaza_depo_bolumleri" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "magaza_stok_bolum_hareketleri_bolum_idx" ON "magaza_stok_bolum_hareketleri" USING btree ("bolum_id","urun_id");--> statement-breakpoint
CREATE UNIQUE INDEX "magaza_stok_bolum_hareketleri_belge_uq" ON "magaza_stok_bolum_hareketleri" USING btree ("belge_id","bolum_id","urun_id") WHERE belge_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "magaza_stok_bolum_hareketleri_islem_uq" ON "magaza_stok_bolum_hareketleri" USING btree ("islem_id","bolum_id","urun_id") WHERE islem_id is not null;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_bolum_id_magaza_depo_bolumleri_id_fk" FOREIGN KEY ("bolum_id") REFERENCES "public"."magaza_depo_bolumleri"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_okutmalari" ADD CONSTRAINT "magaza_stok_okutmalari_bolum_id_magaza_depo_bolumleri_id_fk" FOREIGN KEY ("bolum_id") REFERENCES "public"."magaza_depo_bolumleri"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "magaza_stok_okutmalari_bolum_idx" ON "magaza_stok_okutmalari" USING btree ("bolum_id") WHERE bolum_id is not null;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_bolum_ck" CHECK ("magaza_stok_belgeleri"."bolum_id" is null or ("magaza_stok_belgeleri"."tur" <> 'sayim' and ("magaza_stok_belgeleri"."depo_id" is not null or "magaza_stok_belgeleri"."hedef_depo_id" is not null)));