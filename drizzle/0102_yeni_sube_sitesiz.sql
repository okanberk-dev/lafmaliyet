-- Yeni şube site ve uygulama olmadan doğar (sahibin sözü 29 Kasım 2026; docs/planlar/sube-urunleri.md E1, P2):
-- laffogato.net ve mobil uygulama yalnız L'Affogato'nun iki şubesinde (Tuzla, Marina). Satılan yeni şube yalnız panel,
-- kasa ve AsilPOS Uzaktan'la gelir. Sütunun varsayılanı yalnız yemek kartı (uygulama siparişi ve garson çağır yok).
-- Var olan şubelerin kayıtlı özelliklerine dokunulmaz.
ALTER TABLE "branches" ALTER COLUMN "features" SET DEFAULT '{yemek_karti}'::text[];
--> statement-breakpoint
-- Site bağı (`site`: kasaya site adresi ve anahtarı) yalnız Tuzla ve Marina'da; başka şubeye eklenmez, formdan açılamaz.
-- Göç iki kez koşsa da aynı sonuç
UPDATE "branches"
SET "features" = array_append("features", 'site')
WHERE "id" IN ('tuzla', 'marina')
  AND "kind" = 'fiziksel'
  AND NOT ('site' = ANY ("features"));
