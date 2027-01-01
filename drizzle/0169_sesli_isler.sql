ALTER TABLE "asistan_oturumlari" ADD COLUMN "sube" text;--> statement-breakpoint
ALTER TABLE "asistan_oturumlari" ADD COLUMN "islem_sayisi" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "asistan_oturumlari" ADD COLUMN "islem_ms" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "asistan_oturumlari" ADD COLUMN "islem_en_uzun_ms" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "asistan_oturumlari" ADD COLUMN "islem_hatasi" integer DEFAULT 0 NOT NULL;