-- Ödemeler'deki hatırlatıcının muhtasar rolü (19 Aralık 2026): "muhtasar" (muhtasarın tamamı, kira stopajı dahil),
-- "kira_stopaji" (muhtasarın içindeki kira stopajı) ya da "degil". Yalnız bir boş (NULL) sütun eklenir; hiçbir kayda
-- dokunulmaz, doldurulmaz. Boş = seçilmedi: rol o güne kadarki gibi başlıktan bulunur (src/lib/reminders.ts
-- muhtasarRoluOf), nakit planı ve vergi takvimi aynı kalır. SQL'de başlıktan tahmin yeniden yazılmadı: Türkçe küçük harf ve
-- aksan atma veritabanının yerel ayarına bağlı, kodla her başlıkta aynı sonucu verdiği kanıtlanamaz. Düzenleme penceresi
-- boşken başlıktan bulunanı gösterir, yalnız seçilince saklar. Geri dönüş: eski kod sütunu okumaz, göç öncesi şemada olduğu
-- gibi çalışır; sütun yerinde bırakılır (docs/DEPLOY.md § 7).
ALTER TABLE "reminders" ADD COLUMN "muhtasar_rolu" text;