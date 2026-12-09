// Para altın, "KENYA ŞUBESİ VAR, VERİSİ VAR" (plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1, P4, P6):
// Türkiye altınının veritabanına ülkesi KE, para birimi KES, etkin fiziksel bir şube satırı DOĞRUDAN yazılır ve o şubenin
// işaretli tutarlı (777.777 KES) iki günlük kasa raporu, AsilPOS günü, ürün satışı, ay satırı, gideri, kasadan çıkanı, zayisi,
// yatırımı, personeli (maaşı 777.777) ve avansı.
//
// Tuzla seçili ve Marina seçili hiçbir çıktı değişmez ve Kenya'nın tutarını göstermez (denetlenir). Aşağıdaki liste
// "Tümü"ye BUGÜN karışan her yerdir: P6 (e-posta, asistan, MCP, dışa aktarım, muhasebe paketi) için yapılacaklar listesi.
// P4 ("Tümü" yalnız ana para birimini toplar) kendi satırlarını sildi: Gelir-gider, Genel bakış içgörüleri, Bugün,
// Şubelerde gün, şube karşılaştırma, kıyas, nakit planı, günlük ciro, zil, İşçilik/ciro, kayıp önleme, sayım, avanslar,
// silme engelleri; ortak yükleyicilerden okuyan haftalık özet ve dışa aktarım da onunla düzeldi. Düzelten PR satırı siler; çıktı yeniden
// Türkiye altınıyla bayt bayt aynı olmak zorunda kalır, tests/fixtures/para-altin/kenya-verili/<ad>.json silinir ve
// `isaretli` listesinden çıkar. Listede olmayan çıktılar (gün sonu e-postaları: şube başına) aynı kalır.
//
// PARA_KENYA_VERILI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_KENYA_VERILI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-altin-kenya-verili-db.test.ts

import { kenyaDenetle } from "./helpers/para-altin-kenya";

kenyaDenetle("verili", process.env.PARA_KENYA_VERILI_TEST_DATABASE_URL, `laffogato_para_kenya_verili_${process.pid}`, {
  // P4 ve P6 kendi satırlarını sildi: "Tümü"ye karışan para çıktısı kalmadı
  degisen: {},
  // Para dışı bilgi "Tümü"de Kenya'yı da gösterir (DOĞRU, P4 kararı): asistanın vardiya aracı bütün şubelerin vardiyasını okur
  parasiz: {
    "asistan-araclari": [["hepsi", "vardiya {}", "subeler"]],
  },
});
