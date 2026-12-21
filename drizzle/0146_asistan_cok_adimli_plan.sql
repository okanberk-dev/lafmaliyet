ALTER TABLE "assistant_ops" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
ALTER TABLE "assistant_ops" ADD COLUMN "step" integer;--> statement-breakpoint
CREATE INDEX "assistant_ops_plan_idx" ON "assistant_ops" USING btree ("plan_id","step");