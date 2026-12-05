# Devam notu: açık işlerin teknik ayrıntısı

> Bu dosyada yalnız AÇIK işlerin teknik notu, sonrakilere ipuçları ve bilinen açıklar durur; iş ana dala girince bölümü
> silinir (tarihçe git geçmişinde ve `SURUM-NOTLARI.md`'de). Güncel durum, sıra ve kurallar [KALANLAR.md](../../KALANLAR.md)'de,
> iş listesi [YAPILACAKLAR.md](../../YAPILACAKLAR.md)'de.

## G2: bekleyen kurulum kodlarının tek seferlik iptali ve iki ortam notu

`scripts/g2-kurulum-kodu-iptal.ts` bu bölümü anar. 0.42.1'den ÖNCE kasası açılışla kurulmuş, sonra yerine geçirme kodu
gönderilip aynı kasa açılışla yeniden bağlanmış şubede o kod hâlâ geçerli olabilir (`kayit.at` aynı kasada güncellenmiyor).
Tek seferlik çözüm: kaydı `yol: "acilis"` ve `durum: "kurulu"` olan şubelerin bekleyen (`used_at`, `revoked_at` boş) kurulum
kodlarını iptal etmek. Betik hazır, SAHİBİN ONAYIYLA çalışır: `DATABASE_URL=… npx tsx scripts/g2-kurulum-kodu-iptal.ts` (kuru;
`lm_a1_canli`'da 0 kod) → `--uygula`. Kodlar 14 günde kendiliğinden de düşer.

Doğrulanmadı (ortam): `ASILPOS_SITE_SECRET` ile `KARAOKE_SYNC_SECRET` aynı girilirse kasaya giden site anahtarı Paraşüt aracı
ucundan belirteç alabilir (Vercel'de ikisinin farklı olduğu sahipte denetlenir; ajan yalnız adları görür); `YONETIM_URL`
tanımsızsa konsol panel adresinden de açılır.

## Kod paketlerinin kalanı

### P4 artığı: kırılgan testler

Kaynak metnine bakan testler (`assert.match(src, /…/)`) yeni işlerde davranış testleriyle değiştirilir.

### P6. Excel'den kalan sabit listeler ekrandan düzenlenebilsin (orta)

Fatura kategorileri (mal / kafe dışı / demirbaş… rolüyle), hammadde kategorileri ve sayım grupları `src/lib/constants.ts`'te
sabit (eski tablonun sütunları). `invoice_categories` gibi tablolar + Ayarlar'da düzenleme; mevcut değerler göçle tohumlanır.
Sabit giderin "Para nereye gitti?" grubu ve stopaj tahmini kalemin adından bulunuyor: kalem kartında seçilsin.
Kafe dışı faturaların ortağın adını taşıyan kategorisi (koddaki sabit liste, `SEPARATE_CATEGORIES`, belgeler ve testler) bir
kişi adıdır: kategoriler tabloya taşınınca kod ve belgeler adı değil rolü ("ortak hesabı", kafe dışı) kullansın; ad yalnız
veritabanında, sahibin yazdığı kategori adı olarak kalsın (P2 denetimi, 26 Kasım).

### P8. Fotoğraf okuma doğruluğu (orta)

Yapay zekâ taranmış siyah-beyaz görüntüyü okuyor. Asıl fotoğraf da saklandığı için okuma asıl (ya da gri) hâlden yapılsın ya
da bir süre iki sonuç karşılaştırılsın. Gerçek (adları / tutarları gizlenmiş) 20–30 Z ve fiş fotoğrafından regresyon seti
(sahip fotoğrafları verince); istemler canlı modelle denenir (`FOTO_EVAL=1`), 24 Kasım'ın gerçek Z fotoğrafı değerlendirmeye
eklenir. Yazarkasa (banka POS) Z'sinin canlı değerlendirmesi ve doldurma kapısı ([okc-z.md](okc-z.md) § 17). Banka POS Z'sinin
ÖZET bölümündeki "Toplam KDV" okunmadı ("fotoğrafta yok"), fiş yanlışlıkla "farklı" çıktı: kodla okuma + istem örnekleri +
regresyon seti (27 Kasım gözlemi; düzeldiği doğrulanmadı).

### Sonra (değer düşük ya da büyük iş)

Ağır veri yolu ve Faturalar listesinin sayfalanması; asistanın ~60 işlem uyarlayıcısı (AS1 sözleşmesine geçiş,
[asistan-2.md](asistan-2.md)); şube başına kalan ayarlar (uyarı sesi / kontrol hatırlatma saatleri); Tükendi'nin şube başına
tutulması; karaoke "Gelmedi"; senkron Faz 2'nin panel tarafı; tedarikçi "Birleştir"; cari v2. Hangisinin hâlâ geçerli
olduğu iş başlamadan koddan bakılır.

## Bilinen açıklar ve doğrulanmamışlar (izleme)

- **Hesap kuralı sürümü 3** (personel maliyeti yasal bordrodan, Aralık 2026'dan; üç nokta 5 Aralık 2026'da kodda doğrulandı,
  açık kalanlar KALANLAR §4'te):
  1. Bordro ayarı (hesap dönemi başı, SGK işveren elle değeri) kapalı sürüm 3 ayını kaydırabilir: **doğrulandı ✓;
     kapatıldı (6 Aralık 2026, 0.56.0).** Üç ayar Ayarlar › Personel bordrosu'nda düzenlenir
     (`src/server/actions/payroll-settings.ts` `savePayrollSettings`, yalnız yönetici, `tax.settings`'e birleştirerek yazar);
     kayıt yazımdan önce aynı işlemde `src/server/staff-legal-lock.ts` `assertPayrollSettingsKeepClosed`'dan geçer: her
     kişinin her kapanmış sürüm 3 ayındaki maliyet anahtarı (`legalMonthKey`) eski ve yeni ayarla karşılaştırılır, değişen
     varsa UserError, hiçbir şey yazılmaz. Koddan doğrulanan: motor iki değeri yalnız sürüm 3 ayında okur (`engine.ts`
     `legalInputOf` sürüm 1/2'de null): kapalı sürüm 1/2 aylarının rakamı değişmez; asgari ücret desteği motora girmez,
     yalnız nakit planı. Ayar işletme geneli (Tuzla ve Marina aynı değer). Testler `tests/bordro-ayarlari.test.ts`,
     `tests/bordro-ayarlari-db.test.ts` (iki şube ayrı); belge `docs/AYARLAR.md` §8.
  2. Ayarlar'daki "o oranla hesaplar" cümlesi, `docs/AYARLAR.md` §7, `docs/SUBE.md` kayıt tablosu: **doğrulandı ✓, üçü de
     eski.** Ayarlar `src/app/panel/ayarlar/settings-client.tsx` (Personel yemek kartı kartı) sürüm 3 ayında da "Gelir-gider
     ve Maaşlar o oranla hesaplar" der; SGK uyarısı (`sgkOffLegal`) Maaşlar'ın tersine sürüm 3 aylarını dışlamaz, salt
     okunur aya oran girmeyi söyleyebilir (`src/app/panel/personel/staff-editor.tsx` dışlar). AYARLAR §7 "kayıt bunu henüz
     reddetmiyor" diyor; PR 10-b'den beri reddediyor (`tests/surum3-kapali-ay.test.ts` "şube değişince … reddedilir").
     SUBE.md "Yazarken hangi şube: gider, personel" tablosunun Personel satırı bu kilidi anmıyor. **Düzeltildi (5b, 0.55.2):**
     Ayarlar cümlesi sürüm 3 ayında bordro kuralını söyler, uyarı Maaşlar'la aynı yardımcıyla (`src/lib/month-settings.ts`
     `sgkRateMonths`) sürüm 3 aylarını saymaz; AYARLAR §3/§7 ve SUBE Personel satırı güncel.
  3. "Tümü" = Σ şube personel hücreleri süren ayda 1 kuruş ayrılabilir: **doğrulandı ✓.** Hücre başına en çok 1 kuruş
     (geçici test, iki şube, 1–29 açık gün × 4 maaş: sürüm 3'te 348 hücrenin 91'i, sürüm 2'de 75'i ±1 kuruş); ay bitince
     fark yok (`tests/personel-bordro-surum3.test.ts` "Tuzla, Marina ve Tümü ayrı doğru"). Belgede yazmayan: iki hücre aynı
     yönde kayınca personel bölümü (ve kâr) 2 kuruş ayrılabilir (örnek: Kasım, 4 açık gün, −2 kuruş). Hata değil
     (tek kuruş politikası); para etkisi yalnız süren ayın görünümünde en çok birkaç kuruş.
- **Paraşüt'ten gelen İADE e-faturası:** ilk include reddedilirse (`active_e_document` yok) tedarikçi kartlı içeri alınmış
  İADE eksi gider yazılır (eski davranış). `cardOf` (Tedarikçiler kartı) adla eşleşince kartın vergi nosu gönderenin geçerli
  ve farklı vergi nosuyla çelişse de tedarikçi sayar (kural yalnız `invoicedFrom`'da). Tek eksi fatura eşleşen bütün kayıtları
  kapatır (aynı tedarikçi, ±31 gün, ±1 ₺); döviz iade e-faturası ham tutarıyla ₺ diye görünür; iadenin etiketi sonraki
  eşitlemede müşteri → tedarikçi değişebilir, özette duyurulmaz.
- **Paraşüt eşitlemesinin kapalı aya yazımı (KALANLAR §4 #3; 5 Aralık 2026 kodda doğrulandı, geçici veritabanında deneme
  çalıştırılmadı):** kapalı ay denetimi yalnız kaldırma yolunda var (`src/server/parasut/sync.ts` `retire` →
  `closedMonthOf`, e-faturada `applyEInvoice`); `applyDraft` (`sync.ts` 521–735) kapalı aya hiç bakmaz, `assertMonthOpen`
  çağrılmaz.
  1. **Yeni fatura:** kapalı aya tarihli olsa da yazılır (`sync.ts` ~679 insert); `created_at` kapanıştan sonra olduğu için
     bekler (`src/lib/closed-period.ts` `periodStateOf`), `countedRecords`/`redateLots` (`src/server/data/dataset.ts`
     231–232) onu hesaptan çıkarır: Gelir-gider, Genel bakış, FIFO partileri ve muhasebe paketi değişmez, kayıt "Kapalı
     döneme düşenler"e gelir. İstisna: `recomputePurchaseQuantities` (`sync.ts` ~1969) kalemleri faturanın tarihiyle,
     bekleme süzgeci olmadan sayar; kapalı ayın alınan miktarı (Tutarlılık) değişir (belgede bilinen).
  2. **Var olan faturanın güncellenmesi:** eşleşen kayda `amount`, `vat`, `payable`, `date` ve kalemler kilitsiz yazılır
     (`sync.ts` ~622–629, `writeLines`). Kapalı ayda sayılan faturanın tutarı değişirse ayın gideri ve KDV'si, kalemleri
     değişirse FIFO partileri değişir. Örnek: Ekim kapalı, Tuzla'nın 15 Ekim faturası Paraşüt'te 1.000 ₺ + KDV'den
     1.500 ₺ + KDV'ye düzeltildi → Tuzla'nın Ekim gideri 550 ₺ artar, Ekim'in sağlaması "Kapanıştan sonra değişti" der.
     Yeniden tarihleme: kapalı aydan çıkan fatura ayı azaltır; kapanıştan önce açılmış açık ay faturası kapalı aya
     taşınırsa bekletilmez (`created_at` kapanıştan önce), doğrudan kapalı ayda sayılır. Sağlama yalnız sayı ve ödenecek
     toplamına bakar: kalem (miktar, FIFO) değişikliğini göremez.
  3. **Tuzla ve Marina:** kapalı aylar şubesiz, işletme geneli (`parseClosedPeriods`, `donem.kapali`); `applyDraft`
     hesaptan bağımsız; güncelleme şubeyi değiştirmez. İki şube (ve ayrı Paraşüt hesabı) aynı davranır; etki kaydın
     şubesinin Gelir-giderine düşer.
  4. Durum belgeyle tutarlı: `docs/DONEM-KAPANISI.md` §2 ("Eşitlemenin kapalı ayın rakamına hâlâ dokunabildiği yollar")
     ve §6 ("Paraşüt'te değişen eski fatura kilitlenmez, sağlama uyarısıyla görünür") bunu bilerek bırakıyor; yani hata
     değil, açık bir karar. Kapatmak isteniyorsa en küçük düzeltme: güncelleme dalında `closedMonthOf(match)` ya da yeni
     tarih kapalı aydaysa ve tutar/tarih/kalem değişiyorsa bunları yazmamak, `keepInClosedMonth` gibi bir kez not +
     kontrol (ödeme ipuçları, vade, e-fatura bağı yine yazılır). §6'yı değiştirdiği için önce sahibin kararı, sonra
     bağımsız inceleme; deneme testi `tests/fatura-tek-islem-db.test.ts` kalıbıyla (sahte Paraşüt, `lm_*` geçici
     veritabanı) yazılmalı.
- **Sesli asistan (EL1):** canlı ElevenLabs'te telaffuz sözlüğünün yüklenmesi ve ajana bağlanması, Türkçe sesin alias'ları
  okuyuşu, gerçek tarayıcıda mikrofon (iPhone Safari, Android Chrome) ve canlı ajanla uçtan uca görüşme doğrulanmadı;
  kurulum betiğinin (`scripts/elevenlabs-setup.ts`, önce `--kuru`) PEL-3 ve PEL-4'ten sonra canlıya karşı çalıştırıldığı
  belgelenmedi. Firefox'ta yeniden örnekleme modülü CDN'den istenir: CSP uygulanınca orada yalnız yazılı asistan çalışır.
  PEL-3b (yöneticiye dosya ekleme) gerçek tarayıcıda denenmedi: telefonda kamera / galeri, önizleme → kart → Onayla ve
  açık görüşmede ajanın "belge okundu" bağlamını nasıl söylediği (`sendContextualUpdate`) canlı ajanla doğrulanmalı.
- **Yeni kaydın şubesi (SA-1):** formda şube karışıklığı gerçek ekranda yeniden üretilemedi, önlem alındı (`useId` alan
  kimlikleri, sayfa gizlenirken pencereler kapanır); kök neden doğrulanmadı. Canlıda yeniden görülürse tarayıcıda
  `document.querySelectorAll('input')` ve Activity ağacına bakılır.
- **Ay sonu tahmini (L3):** hedef kâr penceresinin telefonda görünümü (390 px) ve ilk gerçek zarar uyarısı canlıda görülmedi.
