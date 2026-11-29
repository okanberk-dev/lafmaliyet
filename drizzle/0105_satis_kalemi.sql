CREATE TABLE "sale_item_branch_prices" (
	"sale_item_id" integer NOT NULL,
	"branch_id" text NOT NULL,
	"price_minor" integer,
	"price_minor_l" integer DEFAULT 0 NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"source" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_item_branch_prices_pk" PRIMARY KEY("sale_item_id","branch_id","effective_from"),
	CONSTRAINT "sale_item_branch_prices_price_ck" CHECK ("sale_item_branch_prices"."price_minor" is null or "sale_item_branch_prices"."price_minor" > 0),
	CONSTRAINT "sale_item_branch_prices_price_l_ck" CHECK ("sale_item_branch_prices"."price_minor_l" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sale_item_branches" (
	"sale_item_id" integer NOT NULL,
	"branch_id" text NOT NULL,
	"on_menu" boolean DEFAULT true NOT NULL,
	"customer_menu" boolean DEFAULT false NOT NULL,
	"sort_order" integer,
	"added_by" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_item_branches_sale_item_id_branch_id_pk" PRIMARY KEY("sale_item_id","branch_id")
);
--> statement-breakpoint
CREATE TABLE "sale_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category_id" integer,
	"kdv_rate" integer,
	"is_service" boolean DEFAULT false NOT NULL,
	"image_key" text,
	"site_menu_id" text,
	"origin" text NOT NULL,
	"origin_ref" text,
	"request_id" text,
	"rev" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "sale_items_origin_ck" CHECK ("sale_items"."origin" in ('panel', 'site', 'uzaktan', 'kasa'))
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "sale_item_id" integer;--> statement-breakpoint
ALTER TABLE "sale_item_branch_prices" ADD CONSTRAINT "sale_item_branch_prices_sale_item_id_sale_items_id_fk" FOREIGN KEY ("sale_item_id") REFERENCES "public"."sale_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_item_branch_prices" ADD CONSTRAINT "sale_item_branch_prices_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_item_branches" ADD CONSTRAINT "sale_item_branches_sale_item_id_sale_items_id_fk" FOREIGN KEY ("sale_item_id") REFERENCES "public"."sale_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_item_branches" ADD CONSTRAINT "sale_item_branches_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_item_branch_prices_branch_idx" ON "sale_item_branch_prices" USING btree ("branch_id","effective_from");--> statement-breakpoint
CREATE INDEX "sale_item_branches_branch_idx" ON "sale_item_branches" USING btree ("branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_items_site_menu_uq" ON "sale_items" USING btree ("site_menu_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_items_origin_ref_uq" ON "sale_items" USING btree ("origin_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_items_request_uq" ON "sale_items" USING btree ("request_id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_sale_item_id_sale_items_id_fk" FOREIGN KEY ("sale_item_id") REFERENCES "public"."sale_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_sale_item_idx" ON "products" USING btree ("sale_item_id");