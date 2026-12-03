CREATE TABLE "fiyat_onerileri" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"kapsam" text NOT NULL,
	"oneri" double precision NOT NULL,
	"mevcut_fiyat" double precision NOT NULL,
	"gerekce" text NOT NULL,
	"status" text DEFAULT 'bekliyor' NOT NULL,
	"kanal" text NOT NULL,
	"surum" integer DEFAULT 1 NOT NULL,
	"requested_by" integer,
	"requested_by_name" text NOT NULL,
	"reviewed_by" integer,
	"reviewed_by_name" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fiyat_onerileri" ADD CONSTRAINT "fiyat_onerileri_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiyat_onerileri" ADD CONSTRAINT "fiyat_onerileri_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiyat_onerileri" ADD CONSTRAINT "fiyat_onerileri_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fiyat_onerileri_bekleyen_uq" ON "fiyat_onerileri" USING btree ("product_id","kapsam") WHERE status = 'bekliyor';--> statement-breakpoint
CREATE INDEX "fiyat_onerileri_durum_idx" ON "fiyat_onerileri" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "fiyat_onerileri_kisi_idx" ON "fiyat_onerileri" USING btree ("requested_by","updated_at");