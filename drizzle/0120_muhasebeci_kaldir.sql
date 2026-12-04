-- Muhasebeci rolü kaldırıldı (4 Aralık 2026, sahibin kararı: "Sistemi muhasebeciye vermek istemiyorum"; docs/ROLLER.md
-- › Muhasebeci rolü kaldırıldı). Var olan muhasebeci hesapları SİLİNMEZ: pasif olur, açık oturumları kapanır
-- (session_version artar), bekleyen davet ve parola sıfırlama bağlantıları geçersiz olur. Rol değeri ('accountant')
-- satırda kalır (users_role_ck değişmedi): eski kayıtlar ve İşlem geçmişi okunur. Kod bu rolü artık tanımaz
-- (src/lib/roles.ts › RETIRED_ROLES): oturum ve giriş yok, yeni hesaba verilmez.
-- Tekrar çalışırsa bir şey değişmez (yalnız aktif muhasebeci ve süresi dolmamış bağlantı). Geri almak:
--   UPDATE "users" SET "active" = true WHERE "role" = 'accountant';
-- (hesap yine oturum açamaz; kullanmak için Kullanıcılar'da yeni bir rol seçilir)
UPDATE "user_tokens" SET "expires_at" = now() WHERE "used_at" IS NULL AND "expires_at" > now() AND "user_id" IN (SELECT "id" FROM "users" WHERE "role" = 'accountant');--> statement-breakpoint
UPDATE "users" SET "active" = false, "session_version" = "session_version" + 1 WHERE "role" = 'accountant' AND "active" = true;
