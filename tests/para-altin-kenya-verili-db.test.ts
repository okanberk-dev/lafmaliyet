// Para altın, "KENYA ŞUBESİ VAR, VERİSİ VAR" (plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1, P4, P6):
// Türkiye altınının veritabanına ülkesi KE, para birimi KES, etkin fiziksel bir şube satırı DOĞRUDAN yazılır ve o şubenin
// işaretli tutarlı (777.777 KES) iki günlük kasa raporu, AsilPOS günü, ürün satışı, ay satırı, gideri, kasadan çıkanı, zayisi,
// yatırımı, personeli (maaşı 777.777) ve avansı.
//
// Tuzla seçili ve Marina seçili hiçbir çıktı değişmez ve Kenya'nın tutarını göstermez (denetlenir). Aşağıdaki liste
// "Tümü"ye BUGÜN karışan her yerdir: P4 ("Tümü" yalnız ana para birimini toplar) ve P6 (e-posta, asistan, MCP, dışa
// aktarım, muhasebe paketi) için yapılacaklar listesi. Düzelten PR satırı siler; çıktı yeniden Türkiye altınıyla bayt bayt
// aynı olmak zorunda kalır, tests/fixtures/para-altin/kenya-verili/<ad>.json silinir ve `isaretli` listesinden çıkar.
// Listede olmayan çıktılar (gün sonu e-postaları: şube başına) bugün de aynı kalır.
//
// PARA_KENYA_VERILI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_KENYA_VERILI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-altin-kenya-verili-db.test.ts

import { kenyaDenetle } from "./helpers/para-altin-kenya";

kenyaDenetle("verili", process.env.PARA_KENYA_VERILI_TEST_DATABASE_URL, `laffogato_para_kenya_verili_${process.pid}`, {
  degisen: {
    // BUGÜN YANLIŞ: P4 düzeltecek (dataset.ts: Tümü'nün ayı Kenya'nın KES cirosunu, giderini ve alımını TL diye topluyor)
    "motor-gelir-gider": "P4: Gelir-gider, net ciro, KDV hariç ciro, personel gideri ve kâr Nairobi'nin KES tutarlarını (maaşı dahil) katıyor",
    "genel-bakis-icgoruler": "P4: Tümü'nün şube adlarında Nairobi; Genel bakış'ta Nairobi'nin zayi ve personel içgörüleri (TL ile)",
    bugun: "P4: Bugün'ün Tümü'sünde kasa sayısı 3 ve kasadan faturalı alımlarda Nairobi'nin 777.777'si",
    "bugun-subelerde-gun": "P4: Şubelerde gün'ün Tümü cirosu, fişi ve ödemeleri Nairobi'yi katıyor",
    "sube-karsilastirma": "P4: şube karşılaştırmasında Nairobi sütunu ve Tümü toplamı",
    kiyas: "P4: kıyasın Tümü cirosu, fişi ve ortalama fişi Nairobi'yi katıyor",
    "nakit-plani": "P4: nakit planının girişleri Nairobi'nin cirosunu katıyor",
    "gunluk-ciro": "P4: Tümü'nün günlük ciro satırlarında Nairobi'nin günleri",
    "zil-yonetici": "P4: yöneticinin zilinde Tümü'de Nairobi'nin kasa satırı",
    "zil-personel": "P4: şubesiz personelin zilinde 'Nairobi: Bugünün kasa raporu bekliyor'",
    "zil-kasa-farki": "P4: yöneticinin zilinde Tümü'de Nairobi'nin kasa satırları (bell/kasa.ts many: tillBranches)",
    // BUGÜN YANLIŞ: P4 düzeltecek (iscilik.ts: Tümü'nün toplamı şube şube; Nairobi'nin ciro günü yokken Tümü'nün ciro ve oranı boşalıyor)
    "iscilik-raporu": "P4: İşçilik/ciro'nun Tümü toplamında ciro ve oran boşalıyor, Nairobi satırı",
    // BUGÜN YANLIŞ: P4 düzeltecek (kayip-onleme.ts: şube listesi tillBranches)
    "kayip-onleme": "P4: kayıp önlemenin Tümü şube listesinde, kasa ve zayi satırlarında Nairobi",
    // BUGÜN YANLIŞ: P4 düzeltecek (count-progress.ts: open ve counts tillBranches; her kapsamda aynı)
    "sayim-ilerlemesi": "P4: sayımın açık şubelerinde ve şube sayımlarında Nairobi",
    // BUGÜN YANLIŞ: P4 düzeltecek (staff-advances.ts listAdvances: Tümü'de kapsam süzgeci yok)
    "personel-avanslari": "P4: avans listesinin Tümü'sünde Nairobi personelinin 777.777'lik avansı",
    // BUGÜN YANLIŞ: P4 düzeltecek (costs.ts staffDeleteBlockers: Nairobi personeli de denetleniyor; dataMonths firma geneli)
    "silme-engelleri": "P4: Tümü'nün silme engellerinde Nairobi personeli (avans hareketi var)",
    // BUGÜN YANLIŞ: P6 düzeltecek
    "mcp-yanitlari": "P6: ay_ozeti ciro, gider ve kâr; kasa_raporlari Nairobi'nin raporlarını TL toplamına katıyor",
    "asistan-araclari": "P6: asistanın özetleri, gün sonu ve kasa raporları Nairobi'yi katıyor",
    "asistan-onizleme": "P6: işlem önizlemesinin şube sorusunda Nairobi",
    "asistan-onizleme-para": "P6: işlem önizlemelerinin Tümü'deki şube sorusunda Nairobi",
    "asistan-stok": "P6: stok araçlarının Tümü'deki şube sorusunda Nairobi",
    "muhasebe-paketi": "P6: muhasebe paketinin Tümü'sü Nairobi'nin giderini ve Z'sini katıyor",
    "disa-aktarim": "P6: dışa aktarımın Tümü dosyası Nairobi'nin tutarlarını, personelini ve yatırımını (Sabit Giderler, ₺ biçimiyle) katıyor",
    "haftalik-ozet": "P6: haftalık özetin kasa cirosu Nairobi'nin günlerini katıyor, Nairobi'nin zayisi zayi maddesine giriyor (weekly/collect.ts)",
    "sabah-ozeti-gruplar": "P6: Tümü önizlemesinde Nairobi'nin kasadan faturalı alımı",
    "sabah-ozeti-gonderim": "P6: [tuzla, marina] alıcısı firma grubundan düşüp ayrı e-posta alıyor; işletme geneli e-postada Nairobi'nin alımı",
  },
  // Kenya'nın tutarının (777.777) metin olarak göründüğü yerler (toplamlara karışıp sayı olarak görünmeyenler yukarıda)
  isaretli: {
    "asistan-araclari": ["hepsi"],
    "bugun-subelerde-gun": ["hepsi"],
    "disa-aktarim": ["hepsi"],
    "gunluk-ciro": ["hepsi"],
    "mcp-yanitlari": ['kasa_raporlari {"baslangic":"2026-11-01","bitis":"2026-11-25"}', 'kasa_raporlari {"baslangic":"2026-11-01","bitis":"2026-11-25","sube":"hepsi"}'],
    "muhasebe-paketi": ["hepsi"],
    "personel-avanslari": ["hepsi"],
    "sabah-ozeti-gonderim": ["alici:isletme:isletme@ornek.com"],
    "sabah-ozeti-gruplar": ["onizleme:hepsi"],
    "sube-karsilastirma": ["hepsi"],
    "zil-yonetici": ["sabah:hepsi", "aksam:hepsi"],
    "zil-kasa-farki": ["hepsi", "girilmedi:hepsi"],
    bugun: ["hepsi"],
  },
});
