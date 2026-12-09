// Para altın, "KENYA ŞUBESİ VAR, VERİSİ YOK" (plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P0 ve P1):
// Türkiye altınının veritabanına (tests/para-altin-db.test.ts) ülkesi KE, para birimi KES, etkin fiziksel bir şube satırı
// DOĞRUDAN yazılır (şube açılış kapısı eylemi reddeder; kapı açılırsa ya da bir yol kapıyı atlarsa olacak olan budur).
// Hiç para kaydı yok. Ölçülen: hangi çıktı yalnız şubenin VAR olmasıyla değişiyor.
//
// Tuzla seçili ve Marina seçili hiçbir çıktı değişmez (denetlenir). Aşağıdaki liste "Tümü"de BUGÜN değişen çıktılardır:
// BUGÜN YANLIŞ, P6 düzeltecek (P4 kendi satırlarını sildi: Genel bakış içgörüleri, Bugün, Şubelerde gün, şube
// karşılaştırma, kıyas, personelin zili, İşçilik/ciro, kayıp önleme, sayım). Düzelten PR o satırı siler; çıktı yeniden
// Türkiye altınıyla bayt bayt aynı olmak zorunda kalır ve tests/fixtures/para-altin/kenya-verisiz/<ad>.json silinir.
// Listede olmayan her çıktı bugün aynı kalır.
// Denetimin kendisi: tests/helpers/para-altin-kenya.ts.
//
// PARA_KENYA_VERISIZ_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_KENYA_VERISIZ_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-altin-kenya-verisiz-db.test.ts

import { kenyaDenetle } from "./helpers/para-altin-kenya";

kenyaDenetle("verisiz", process.env.PARA_KENYA_VERISIZ_TEST_DATABASE_URL, `laffogato_para_kenya_verisiz_${process.pid}`, {
  // P4 ve P6 kendi satırlarını sildi: "Tümü"ye karışan para çıktısı kalmadı
  degisen: {},
  // Para dışı bilgi "Tümü"de Kenya'yı da gösterir (DOĞRU, P4 kararı): asistanın vardiya aracı bütün şubelerin vardiyasını okur
  parasiz: {
    "asistan-araclari": [["hepsi", "vardiya {}", "subeler"]],
  },
});
