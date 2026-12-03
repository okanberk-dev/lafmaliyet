CREATE TABLE "asistan_gorusmeleri" (
	"id" serial PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"oturum_id" integer,
	"user_id" integer,
	"user_name" text,
	"rol" text,
	"kanal" text,
	"baslangic" timestamp with time zone,
	"sure_sn" integer,
	"arac_sayisi" integer DEFAULT 0 NOT NULL,
	"arac_adlari" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"kredi" double precision,
	"llm_kredi" double precision,
	"usd" double precision,
	"durum" text,
	"hata" text,
	"dokum" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asistan_oturumlari" (
	"id" serial PRIMARY KEY NOT NULL,
	"kimlik" text NOT NULL,
	"user_id" integer,
	"user_name" text NOT NULL,
	"rol" text NOT NULL,
	"kanal" text NOT NULL,
	"kapsam" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "asistan_gorusmeleri" ADD CONSTRAINT "asistan_gorusmeleri_oturum_id_asistan_oturumlari_id_fk" FOREIGN KEY ("oturum_id") REFERENCES "public"."asistan_oturumlari"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asistan_gorusmeleri" ADD CONSTRAINT "asistan_gorusmeleri_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asistan_oturumlari" ADD CONSTRAINT "asistan_oturumlari_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "asistan_gorusmeleri_conversation_uq" ON "asistan_gorusmeleri" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "asistan_gorusmeleri_created_idx" ON "asistan_gorusmeleri" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "asistan_gorusmeleri_kisi_idx" ON "asistan_gorusmeleri" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "asistan_oturumlari_kimlik_uq" ON "asistan_oturumlari" USING btree ("kimlik");--> statement-breakpoint
CREATE INDEX "asistan_oturumlari_kisi_idx" ON "asistan_oturumlari" USING btree ("user_id","created_at");