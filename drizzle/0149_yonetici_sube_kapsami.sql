CREATE TABLE "user_branch_scopes" (
	"user_id" integer NOT NULL,
	"branch_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	CONSTRAINT "user_branch_scopes_user_id_branch_id_pk" PRIMARY KEY("user_id","branch_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "branch_scoped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_branch_scopes" ADD CONSTRAINT "user_branch_scopes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_branch_scopes" ADD CONSTRAINT "user_branch_scopes_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_branch_scopes" ADD CONSTRAINT "user_branch_scopes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_branch_scopes_branch_idx" ON "user_branch_scopes" USING btree ("branch_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_branch_scoped_ck" CHECK (not "users"."branch_scoped" or "users"."role" = 'admin');