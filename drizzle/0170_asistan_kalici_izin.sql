CREATE TABLE "assistant_standing" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"session_version" integer NOT NULL,
	"tool" text NOT NULL,
	"template" jsonb NOT NULL,
	"branch" text,
	"weekdays" integer[] NOT NULL,
	"max_records" integer NOT NULL,
	"max_money" double precision DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" integer,
	"close_reason" text,
	"last_run_day" text,
	"last_run" jsonb,
	CONSTRAINT "assistant_standing_tool_ck" CHECK ("assistant_standing"."tool" in ('vardiya_hafta_kopyala', 'urun_tukendi_yap', 'urun_satisa_ac')),
	CONSTRAINT "assistant_standing_sure_ck" CHECK ("assistant_standing"."expires_at" <= "assistant_standing"."created_at" + interval '2160 hours'),
	CONSTRAINT "assistant_standing_sinir_ck" CHECK ("assistant_standing"."max_records" between 1 and 50 and "assistant_standing"."max_money" >= 0)
);
--> statement-breakpoint
ALTER TABLE "assistant_ops" ADD COLUMN "standing_id" integer;--> statement-breakpoint
ALTER TABLE "assistant_standing" ADD CONSTRAINT "assistant_standing_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_standing" ADD CONSTRAINT "assistant_standing_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_standing_user_idx" ON "assistant_standing" USING btree ("user_id","active");--> statement-breakpoint
CREATE INDEX "assistant_standing_active_idx" ON "assistant_standing" USING btree ("active","last_run_day");