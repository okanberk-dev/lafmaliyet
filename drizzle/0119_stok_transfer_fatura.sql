ALTER TABLE "stock_entries" DROP CONSTRAINT "stock_entries_kind_ck";--> statement-breakpoint
ALTER TABLE "stock_entries" ADD COLUMN "transfer_key" text;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD COLUMN "invoice_id" integer;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_entries_transfer_key_idx" ON "stock_entries" USING btree ("transfer_key");--> statement-breakpoint
CREATE INDEX "stock_entries_invoice_idx" ON "stock_entries" USING btree ("invoice_id");--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_transfer_ck" CHECK (("stock_entries"."kind" = 'transfer') = ("stock_entries"."transfer_key" is not null));--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_invoice_ck" CHECK ("stock_entries"."invoice_id" is null or "stock_entries"."kind" = 'giris');--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_kind_ck" CHECK ("stock_entries"."kind" in ('giris','duzeltme','transfer'));