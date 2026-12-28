// Silinmek istenen satırı başka bir kayıt tutuyor: silmeyi veritabanının ON DELETE RESTRICT'li bağı durdurdu. Hatanın kodu
// sunucunun sürümüne bağlı: Postgres 17 ve öncesi 23503 (foreign_key_violation), 18 ve sonrası 23001 (restrict_violation).
// Uygulamanın ikisini de tanıdığı tests/kullanilan-kayit-db.test.ts'te.

import { sqlState } from "./lock-race";

export const kayitKullaniliyor = (e: unknown): boolean => ["23503", "23001"].includes(sqlState(e) ?? "");
