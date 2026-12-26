CREATE TABLE "magaza_stok_raf_kayitlari" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"urun_id" integer NOT NULL,
	"depo_id" integer,
	"raflar" text[] DEFAULT '{}'::text[] NOT NULL,
	"kaynak" text NOT NULL,
	"belge_id" integer,
	"an" timestamp with time zone NOT NULL,
	"kayit_an" timestamp with time zone DEFAULT now() NOT NULL,
	"kisi_id" integer,
	"kisi_adi" text,
	CONSTRAINT "magaza_stok_raf_kayitlari_raflar_ck" CHECK (cardinality("magaza_stok_raf_kayitlari"."raflar") <= 10),
	CONSTRAINT "magaza_stok_raf_kayitlari_kaynak_ck" CHECK ("magaza_stok_raf_kayitlari"."kaynak" in ('elle', 'transfer', 'toplu', 'bolum'))
);
--> statement-breakpoint
ALTER TABLE "magaza_stok_raf_kayitlari" ADD CONSTRAINT "magaza_stok_raf_kayitlari_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_raf_kayitlari" ADD CONSTRAINT "magaza_stok_raf_kayitlari_urun_id_perakende_urunler_id_fk" FOREIGN KEY ("urun_id") REFERENCES "public"."perakende_urunler"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_raf_kayitlari" ADD CONSTRAINT "magaza_stok_raf_kayitlari_depo_id_magaza_depolari_id_fk" FOREIGN KEY ("depo_id") REFERENCES "public"."magaza_depolari"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_raf_kayitlari" ADD CONSTRAINT "magaza_stok_raf_kayitlari_belge_id_magaza_stok_belgeleri_id_fk" FOREIGN KEY ("belge_id") REFERENCES "public"."magaza_stok_belgeleri"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_raf_kayitlari" ADD CONSTRAINT "magaza_stok_raf_kayitlari_kisi_id_users_id_fk" FOREIGN KEY ("kisi_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "magaza_stok_raf_kayitlari_urun_idx" ON "magaza_stok_raf_kayitlari" USING btree ("branch_id","urun_id");--> statement-breakpoint
CREATE UNIQUE INDEX "magaza_stok_raf_kayitlari_transfer_uq" ON "magaza_stok_raf_kayitlari" USING btree ("belge_id","urun_id",coalesce("depo_id", 0)) WHERE kaynak = 'transfer';