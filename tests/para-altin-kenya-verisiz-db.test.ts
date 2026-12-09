// Para altın, "KENYA ŞUBESİ VAR, VERİSİ YOK" (plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P0 ve P1):
// Türkiye altınının veritabanına (tests/para-altin-db.test.ts) ülkesi KE, para birimi KES, etkin fiziksel bir şube satırı
// DOĞRUDAN yazılır (şube açılış kapısı eylemi reddeder; kapı açılırsa ya da bir yol kapıyı atlarsa olacak olan budur).
// Hiç para kaydı yok. Ölçülen: hangi çıktı yalnız şubenin VAR olmasıyla değişiyor.
//
// Tuzla seçili ve Marina seçili hiçbir çıktı değişmez (denetlenir). Aşağıdaki liste "Tümü"de BUGÜN değişen çıktılardır:
// BUGÜN YANLIŞ, P4/P6 düzeltecek. Düzelten PR o satırı siler; çıktı yeniden Türkiye altınıyla bayt bayt aynı olmak zorunda
// kalır ve tests/fixtures/para-altin/kenya-verisiz/<ad>.json silinir. Listede olmayan her çıktı (motor, nakit planı, günlük
// ciro, yöneticinin zili ve kasa farkı satırları, avanslar, silme engelleri, muhasebe paketi, dışa aktarım, haftalık özet,
// sabah özetinin önizlemesi, gün sonu e-postaları) bugün de aynı kalır.
// Denetimin kendisi: tests/helpers/para-altin-kenya.ts.
//
// PARA_KENYA_VERISIZ_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_KENYA_VERISIZ_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-altin-kenya-verisiz-db.test.ts

import { kenyaDenetle } from "./helpers/para-altin-kenya";

kenyaDenetle("verisiz", process.env.PARA_KENYA_VERISIZ_TEST_DATABASE_URL, `laffogato_para_kenya_verisiz_${process.pid}`, {
  degisen: {
    // BUGÜN YANLIŞ: P4 düzeltecek (icgoruler.ts şubeleri kendi süzgeciyle seçiyor: `b.active && b.kind === "fiziksel"`)
    "genel-bakis-icgoruler": "P4: Tümü'nün şube adlarında Nairobi",
    // BUGÜN YANLIŞ: P4 düzeltecek (today.ts tillBranches → toplamaSubeleri)
    bugun: "P4: Bugün'ün Tümü'sünde kasa sayısı 3",
    // BUGÜN YANLIŞ: P4 düzeltecek (branch-day.ts inline fiziksel süzgeç)
    "bugun-subelerde-gun": "P4: Şubelerde gün'de Nairobi satırı ve eksik gün sayısı",
    // BUGÜN YANLIŞ: P4 düzeltecek (sube-karsilastirma.ts)
    "sube-karsilastirma": "P4: şube karşılaştırmasında Nairobi sütunu",
    // BUGÜN YANLIŞ: P4 düzeltecek (kiyas.ts inline fiziksel süzgeç)
    kiyas: "P4: kıyasta Nairobi eksik gün ve hariç tutulan gün sayılıyor",
    // BUGÜN YANLIŞ: P4 düzeltecek (bell/kasa.ts staffTillsWaiting: Tümü'de her kasanın satırı)
    "zil-personel": "P4: şubesiz personelin zilinde 'Nairobi: Bugünün kasa raporu bekliyor'",
    // BUGÜN YANLIŞ: P4 düzeltecek (iscilik.ts: Tümü'nün toplamı şube şube; Nairobi'nin ciro günü yokken Tümü'nün ciro ve oranı boşalıyor)
    "iscilik-raporu": "P4: İşçilik/ciro'nun Tümü toplamında ciro ve oran boşalıyor, Nairobi satırı",
    // BUGÜN YANLIŞ: P4 düzeltecek (kayip-onleme.ts: şube listesi tillBranches)
    "kayip-onleme": "P4: kayıp önlemenin Tümü şube listesinde Nairobi",
    // BUGÜN YANLIŞ: P4 düzeltecek (count-progress.ts: open ve counts tillBranches; her kapsamda aynı)
    "sayim-ilerlemesi": "P4: sayımın açık şubelerinde ve şube sayımlarında Nairobi",
    // BUGÜN YANLIŞ: P6 düzeltecek (mcp/tools.ts kasaTills; ay_ozeti tahmin notları)
    "mcp-yanitlari": "P6: Tümü'de kasa_raporlari şube listesinde 'Nairobi 0' ve ay_ozeti'nde fazladan not",
    // BUGÜN YANLIŞ: P6 düzeltecek (read-tools.ts, stok-tools.ts şube listeleri)
    "asistan-araclari": "P6: asistanın şube listeleri ve soruları Nairobi'yi sayıyor",
    // BUGÜN YANLIŞ: P6 düzeltecek (assistant-ops/preview.ts: 'hangi şube' sorusu)
    "asistan-onizleme": "P6: işlem önizlemesinin şube sorusunda Nairobi",
    "asistan-onizleme-para": "P6: işlem önizlemelerinin Tümü'deki şube sorusunda Nairobi",
    "asistan-stok": "P6: stok araçlarının Tümü'deki şube sorusunda Nairobi",
    // BUGÜN YANLIŞ: P6 düzeltecek (digest.ts runReminderDigest: digestGroups'a tillBranches veriliyor; kasalar Nairobi'yi
    // sayınca [tuzla, marina] alıcısı firma grubundan düşer, e-posta 3 → 4). Önizleme (sabah-ozeti-gruplar) değişmiyor:
    // firmanın grubu orada işletme geneli alıcıyla var kalıyor
    "sabah-ozeti-gonderim": "P6: [tuzla, marina] alıcısı ayrı e-posta alıyor, işletme geneli e-postadan düşüyor",
  },
});
