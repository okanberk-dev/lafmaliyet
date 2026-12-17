-- Sabit giderin kalem kartında seçilen iki alanı (P6c, DP7, 18 Aralık 2026): Genel bakış'ın "Para nereye gitti?" grubu
-- (panel_group) ve kalemin kira stopajının kendisi olup olmadığı (rent_stopaj_item; çift sayım uyarısı). Yalnız iki boş
-- (NULL) sütun eklenir; hiçbir kayda dokunulmaz, doldurulmaz. Boş = seçilmedi: değer o güne kadarki gibi kalemin adından
-- (grupta bölümünden de) bulunur (src/lib/fixed-expense-choices.ts). SQL'de addan tahmin yeniden yazılmadı: Türkçe küçük harf
-- ve aksan atma veritabanının yerel ayarına bağlı, kodla her adda aynı sonucu verdiği kanıtlanamaz; boş bırakmak göçten önceki
-- grubu ve uyarıyı her kalemde kodun kendisiyle korur. Kart yeni ya da seçimi olmayan kalemde addan bulunanı önerir, kaydedince
-- saklar. Geri dönüş: eski kod iki sütunu okumaz, göç öncesi şemada olduğu gibi çalışır; sütunlar yerinde bırakılır.
ALTER TABLE "fixed_expenses" ADD COLUMN "panel_group" text;--> statement-breakpoint
ALTER TABLE "fixed_expenses" ADD COLUMN "rent_stopaj_item" boolean;