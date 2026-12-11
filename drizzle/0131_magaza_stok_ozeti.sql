CREATE TABLE "magaza_stok_ozetleri" (
	"branch_id" text NOT NULL,
	"egitim" boolean NOT NULL,
	"an" timestamp with time zone NOT NULL,
	"neden" text NOT NULL,
	"gun" text,
	"bakiyeler" jsonb,
	"disarida" integer DEFAULT 0 NOT NULL,
	"kasa_kimligi" text NOT NULL,
	"anahtar" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "magaza_stok_ozetleri_branch_id_egitim_pk" PRIMARY KEY("branch_id","egitim"),
	CONSTRAINT "magaza_stok_ozetleri_neden_ck" CHECK ("magaza_stok_ozetleri"."neden" in ('gun_sonu', 'belge', 'deneme_bitti')),
	CONSTRAINT "magaza_stok_ozetleri_bakiyeler_ck" CHECK ("magaza_stok_ozetleri"."bakiyeler" is null or jsonb_typeof("magaza_stok_ozetleri"."bakiyeler") = 'array'),
	CONSTRAINT "magaza_stok_ozetleri_kasa_kimligi_ck" CHECK ("magaza_stok_ozetleri"."kasa_kimligi" ~ '^[A-Za-z0-9_-]{8,64}$')
);
--> statement-breakpoint
ALTER TABLE "magaza_stok_ozetleri" ADD CONSTRAINT "magaza_stok_ozetleri_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;