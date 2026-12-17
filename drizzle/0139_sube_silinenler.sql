-- Şubeyi Silinenler'e taşıma (docs/SUBE.md › Şube işlemleri › Silme): yalnız genişletme. İki boş sütun ve "silinen şube
-- kapalıdır" denetimi; var olan satırların ikisi de boş kalır (denetim hepsinde geçer). Eski sürüm sütunları okumaz, yazdığı
-- satır denetimi geçer. Geri dönüş: kod geri alındıktan sonra
--   ALTER TABLE "branches" DROP CONSTRAINT "branches_deleted_closed_ck", DROP COLUMN "deleted_by", DROP COLUMN "deleted_at";
-- (Silinenler'de şube varsa önce geri alınır: sütun düşünce şube yalnız kapalı görünür)
ALTER TABLE "branches" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "deleted_by" text;--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_deleted_closed_ck" CHECK ("branches"."deleted_at" is null or not "branches"."active");