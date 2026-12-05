# Devam notu: açık işlerin teknik ayrıntısı

> Bu dosyada yalnız AÇIK işlerin teknik notu, sonrakilere ipuçları ve bilinen açıklar durur; iş ana dala girince bölümü
> silinir (tarihçe git geçmişinde ve `SURUM-NOTLARI.md`'de). Güncel durum, sıra ve kurallar [KALANLAR.md](../../KALANLAR.md)'de,
> iş listesi [YAPILACAKLAR.md](../../YAPILACAKLAR.md)'de.

## ST1-6 dilim 6-3b (5 Aralık 2026, 0.55.0, PR açık): Yeniden mühürle

Göç `drizzle/0122_stok_muhur_fotograf.sql`: `stock_ledger_periods.seal_inputs` (mührün girdi fotoğrafı, tetikle yalnız mühürde
yazılır), `stock_ledger_reseals.created_txid` (tetikle eklendiği işlem), `stok_yeniden_muhur_izni()`, mühürlü döneme hareket
eklemeyi sınırlayan tetik, durduruldu geçişleri. Çekirdek `src/lib/stok-defteri/muhur.ts` (`resealLedger`, `sealLineOf`,
`applyCountDiff`, `sealTotals`, `resealChanges`, `resealIssue`), yazım `src/server/stok-defteri-muhur.ts` (`resealLedgerPeriod`),
eylem `resealStockLedger`, kart `src/app/panel/sayim/eldeki/page.tsx`. Ayrıntı plan §18 "Dilim 6-3b". İncelemede bakılacaklar:
sonraki açılışın değeri eski + Δ (baştan mühürle 1e-12 göreli fark); mühürden sonra listeye eklenen kalem bugünkü değerlemeyle;
geri yükleme istisnası (aynı işlemde eklenen dönem); Listede olmayanlar değişince Δ satırı yok. Birleşince bu bölüm ve 6-3a
bölümü silinir.

## ST1-6 dilim 6-3a (5 Aralık 2026, 0.54.0 ile ana dalda): mühür koruması; 6-3b'ye notlar

Sürüm 0.54.0, göç `drizzle/0121_stok_muhur_koruma.sql` (tetikler + boş `stock_ledger_reseals`). Geçiş:
`set_config('stok_defteri.yeniden_muhur', '<mühürlü dönem>', true)` işlem içinde; tetik yalnız o dönemin özetine ve onun kapanış
ayından açılan `acik` dönemin açılışına izin verir (6-3b kullanacak; DB testi var). Sayım yazımı `lockLedgerForCount`
(`src/server/stok-defteri-muhurlu.ts`; paylaşımlı, 5 sn, `COUNT_LEDGER_BUSY_TEXT`), mühür ve açılış dondurma `countStamp`'e bakar
(mühürde modelden ÖNCE, geçen aya kadar; `COUNT_CHANGED_TEXT`), mühür dolu açılışı yazmaz ve değeriyle karşılaştırır
(`sameJson`). Özet ve açılış izinle de boşaltılamaz. Listeye ekleme `sealedListCheck` (bütün şubeler; yalnız yazan dallarda;
personel ret, yönetici `sealedNote`). Mührün yazımı veritabanında düşerse `SEAL_WRITE_FAILED_TEXT` (düğme ve sabah işi; tam hata
sunucu günlüğünde). Testler: `tests/stok-defteri-muhur-koruma-db.test.ts`. 6-3b'ye: yeniden mühür bu kilidi (özel) ve damgayı
kullanır; transfer satırlarına dokunmaz (açık soru 2 doğmaz). İncelemeden 6-3b'ye kalanlar: mühürlü döneme izinsiz hareket
ekleme, iznin yeniden mühür kaydına bağlanması, durduruldu → açık/mühürlü geçişleri (plan §18) — 6-3b'de yapıldı.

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
  1. Bordro ayarı (hesap dönemi başı, SGK işveren elle değeri) kapalı sürüm 3 ayını kaydırabilir: **doğrulandı ✓, bugün
     tetiklenemez.** Kilit (`src/server/staff-legal-lock.ts`) yalnız Maaşlar'ın üç yazan eylemini denetler
     (`src/server/actions/costs.ts` `legalLockBefore`/`assertLegalClosedKept`); `tax.settings`'e yazan kod yok
     (`src/lib/bordro/settings.ts` baş yorumu "yazan yok"; `src/` ve `scripts/`'te bu anahtara yazım yok). Ayarları
     Ayarlar › Personel'e taşıyan iş (KALANLAR §4 #7) yazanı eklerken kapanmış sürüm 3 aylarının kilidini de eklemeli.
  2. Ayarlar'daki "o oranla hesaplar" cümlesi, `docs/AYARLAR.md` §7, `docs/SUBE.md` kayıt tablosu: **doğrulandı ✓, üçü de
     eski.** Ayarlar `src/app/panel/ayarlar/settings-client.tsx` (Personel yemek kartı kartı) sürüm 3 ayında da "Gelir-gider
     ve Maaşlar o oranla hesaplar" der; SGK uyarısı (`sgkOffLegal`) Maaşlar'ın tersine sürüm 3 aylarını dışlamaz, salt
     okunur aya oran girmeyi söyleyebilir (`src/app/panel/personel/staff-editor.tsx` dışlar). AYARLAR §7 "kayıt bunu henüz
     reddetmiyor" diyor; PR 10-b'den beri reddediyor (`tests/surum3-kapali-ay.test.ts` "şube değişince … reddedilir").
     SUBE.md "Yazarken hangi şube: gider, personel" tablosunun Personel satırı bu kilidi anmıyor.
  3. "Tümü" = Σ şube personel hücreleri süren ayda 1 kuruş ayrılabilir: **doğrulandı ✓.** Hücre başına en çok 1 kuruş
     (geçici test, iki şube, 1–29 açık gün × 4 maaş: sürüm 3'te 348 hücrenin 91'i, sürüm 2'de 75'i ±1 kuruş); ay bitince
     fark yok (`tests/personel-bordro-surum3.test.ts` "Tuzla, Marina ve Tümü ayrı doğru"). Belgede yazmayan: iki hücre aynı
     yönde kayınca personel bölümü (ve kâr) 2 kuruş ayrılabilir (örnek: Kasım, 4 açık gün, −2 kuruş). Hata değil
     (tek kuruş politikası); para etkisi yalnız süren ayın görünümünde en çok birkaç kuruş.
- **Paraşüt'ten gelen İADE e-faturası:** ilk include reddedilirse (`active_e_document` yok) tedarikçi kartlı içeri alınmış
  İADE eksi gider yazılır (eski davranış). `cardOf` (Tedarikçiler kartı) adla eşleşince kartın vergi nosu gönderenin geçerli
  ve farklı vergi nosuyla çelişse de tedarikçi sayar (kural yalnız `invoicedFrom`'da). Tek eksi fatura eşleşen bütün kayıtları
  kapatır (aynı tedarikçi, ±31 gün, ±1 ₺); döviz iade e-faturası ham tutarıyla ₺ diye görünür; iadenin etiketi sonraki
  eşitlemede müşteri → tedarikçi değişebilir, özette duyurulmaz. Ayrı iş (para): araştırmada `retire`'ın kapalı ayı
  denetlediği görüldü; kapalı aya yeni/güncellenen fatura yazımı ayrıca doğrulanmadı.
- **Sesli asistan (EL1):** canlı ElevenLabs'te telaffuz sözlüğünün yüklenmesi ve ajana bağlanması, Türkçe sesin alias'ları
  okuyuşu, gerçek tarayıcıda mikrofon (iPhone Safari, Android Chrome) ve canlı ajanla uçtan uca görüşme doğrulanmadı;
  kurulum betiğinin (`scripts/elevenlabs-setup.ts`, önce `--kuru`) PEL-3 ve PEL-4'ten sonra canlıya karşı çalıştırıldığı
  belgelenmedi. Firefox'ta yeniden örnekleme modülü CDN'den istenir: CSP uygulanınca orada yalnız yazılı asistan çalışır.
- **Yeni kaydın şubesi (SA-1):** formda şube karışıklığı gerçek ekranda yeniden üretilemedi, önlem alındı (`useId` alan
  kimlikleri, sayfa gizlenirken pencereler kapanır); kök neden doğrulanmadı. Canlıda yeniden görülürse tarayıcıda
  `document.querySelectorAll('input')` ve Activity ağacına bakılır.
- **Ay sonu tahmini (L3):** hedef kâr penceresinin telefonda görünümü (390 px) ve ilk gerçek zarar uyarısı canlıda görülmedi.
