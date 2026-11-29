CREATE TABLE "pos_platform_keys" (
	"branch_id" text NOT NULL,
	"platform" text NOT NULL,
	"field" text NOT NULL,
	"sealed" text NOT NULL,
	"updated_by" text,
	"updated_by_id" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pos_platform_keys_branch_id_platform_field_pk" PRIMARY KEY("branch_id","platform","field")
);
--> statement-breakpoint
CREATE TABLE "pos_platform_state" (
	"branch_id" text PRIMARY KEY NOT NULL,
	"auto_enable" boolean DEFAULT true NOT NULL,
	"reported_surum" text,
	"reported_status" jsonb,
	"reported_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pos_platform_keys" ADD CONSTRAINT "pos_platform_keys_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_platform_keys" ADD CONSTRAINT "pos_platform_keys_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_platform_state" ADD CONSTRAINT "pos_platform_state_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;