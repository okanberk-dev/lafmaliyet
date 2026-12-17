-- Asıl yöneticinin parola kurtarma kodları (docs/DEPLOY.md › Asıl yönetici kilitlenirse): kullanılmamış kodların kişiye
-- özel tuzlu scrypt özetleri; iki adımlının recovery_codes sütunundan ayrı. Boş (NULL): kod yok. Geri dönüş: sütun
-- düşürülür (ALTER TABLE "users" DROP COLUMN "password_recovery_codes"); başka hiçbir şey ona bağlı değil.
ALTER TABLE "users" ADD COLUMN "password_recovery_codes" jsonb;