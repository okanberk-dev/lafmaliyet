ALTER TABLE "branches" ADD COLUMN "country" text DEFAULT 'TR' NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "currency" text DEFAULT 'TRY' NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "business_type" text DEFAULT 'kafe' NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "sector" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "locale" text DEFAULT 'tr' NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "ownership" text DEFAULT 'kendi' NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "owner_name" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "owner_email" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "profile_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_business_type_ck" CHECK ("branches"."business_type" in ('kafe','perakende'));--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_locale_ck" CHECK ("branches"."locale" in ('tr','en'));--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_ownership_ck" CHECK ("branches"."ownership" in ('kendi','franchise'));