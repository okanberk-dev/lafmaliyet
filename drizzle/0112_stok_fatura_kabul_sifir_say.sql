-- Sürekli stok paketi 1 (ST1-5a, 2 Aralık 2026; docs/STOK-DEFTERI.md): iki küçük, YALNIZ EKLEME tablo. Hiçbir mevcut tabloya,
-- sütuna ya da veriye dokunulmaz; göç iki kez koşmaz (drizzle günlüğü), geri almak için iki tablo düşürülür (veri kaybı yok:
-- ikisi de iz tablosudur, defter rakamı kaynak tablolardan türer).
--  * stock_invoice_accepts: "Faturayla stok girişi" ayarı kapalıyken bekleyen faturanın yöneticinin "Stoğa ekle" kabulü
--    (fatura, şube, kabul günü, kişi).
--  * stock_count_zero_fills: "Kalan kalemleri 0 say" izi (hangi malzemeler, ne zaman, kim; geri alma bu izle).
CREATE TABLE "stock_count_zero_fills" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"month" text NOT NULL,
	"ingredient_ids" jsonb NOT NULL,
	"filled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"filled_by" text,
	"undone_at" timestamp with time zone,
	"undone_by" text,
	CONSTRAINT "stock_count_zero_fills_month_ck" CHECK ("stock_count_zero_fills"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "stock_invoice_accepts" (
	"id" serial PRIMARY KEY NOT NULL,
	"invoice_id" integer NOT NULL,
	"branch_id" text NOT NULL,
	"accepted_on" text NOT NULL,
	"accepted_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_invoice_accepts_day_ck" CHECK ("stock_invoice_accepts"."accepted_on" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
);
--> statement-breakpoint
ALTER TABLE "stock_count_zero_fills" ADD CONSTRAINT "stock_count_zero_fills_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_invoice_accepts" ADD CONSTRAINT "stock_invoice_accepts_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_invoice_accepts" ADD CONSTRAINT "stock_invoice_accepts_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_count_zero_fills_branch_idx" ON "stock_count_zero_fills" USING btree ("branch_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_invoice_accepts_invoice_branch_uq" ON "stock_invoice_accepts" USING btree ("invoice_id","branch_id");--> statement-breakpoint
CREATE INDEX "stock_invoice_accepts_branch_idx" ON "stock_invoice_accepts" USING btree ("branch_id","accepted_on");