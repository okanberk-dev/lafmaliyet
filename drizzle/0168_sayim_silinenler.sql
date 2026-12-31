ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "silindi_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "silen_id" integer;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "silen_adi" text;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_silen_id_users_id_fk" FOREIGN KEY ("silen_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_silindi_ck" CHECK ("magaza_stok_belgeleri"."silindi_at" is null or ("magaza_stok_belgeleri"."tur" = 'sayim' and "magaza_stok_belgeleri"."durum" in ('uygulandi', 'iptal', 'geri_cekildi')));