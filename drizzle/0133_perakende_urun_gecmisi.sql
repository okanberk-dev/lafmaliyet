CREATE TABLE "perakende_urun_gecmisi" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"urun_id" integer NOT NULL,
	"tur" text NOT NULL,
	"degisim" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"toplu" boolean DEFAULT false NOT NULL,
	"kisi_id" integer,
	"kisi_adi" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "perakende_urun_gecmisi_tur_ck" CHECK ("perakende_urun_gecmisi"."tur" in ('eklendi', 'fiyat', 'guncellendi', 'arsivlendi', 'arsivden_alindi')),
	CONSTRAINT "perakende_urun_gecmisi_degisim_ck" CHECK (jsonb_typeof("perakende_urun_gecmisi"."degisim") = 'object')
);
--> statement-breakpoint
ALTER TABLE "perakende_urun_gecmisi" ADD CONSTRAINT "perakende_urun_gecmisi_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_urun_gecmisi" ADD CONSTRAINT "perakende_urun_gecmisi_urun_id_perakende_urunler_id_fk" FOREIGN KEY ("urun_id") REFERENCES "public"."perakende_urunler"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perakende_urun_gecmisi" ADD CONSTRAINT "perakende_urun_gecmisi_kisi_id_users_id_fk" FOREIGN KEY ("kisi_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "perakende_urun_gecmisi_urun_idx" ON "perakende_urun_gecmisi" USING btree ("urun_id","id");