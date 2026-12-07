ALTER TABLE "expense_entries" ADD COLUMN "asilpos_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_entries_asilpos_uq" ON "expense_entries" USING btree ("asilpos_id");