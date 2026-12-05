# Devam notu: açık işlerin teknik ayrıntısı

> Bu dosyada yalnız AÇIK işlerin teknik notu, sonrakilere ipuçları ve bilinen açıklar durur; iş ana dala girince bölümü
> silinir (tarihçe git geçmişinde ve `SURUM-NOTLARI.md`'de). Güncel durum, sıra ve kurallar [KALANLAR.md](../../KALANLAR.md)'de,
> iş listesi [YAPILACAKLAR.md](../../YAPILACAKLAR.md)'de. Aşağıdaki eski paragraf ve ilk bölüm, açık bir PR'la çakışmasın
> diye o PR birleşene dek duruyor.

Bu oturum (session_01Qdyb35Fked3nYaVSW3owcj) kullanım limitine yaklaştığı için kalan işleri, önerileri ve sırayı burada
bırakıyor. Bütün dallar GitHub'da. Bugün main'e girenler: #151 (Z raporu e-postası, ucuz modelle okuma, faturanın şubesi,
Tuzla kasa, bildirim/güvenlik, yedek/kota, mutabakat; #120 dahil), #153 (raporlar, stok/asistan, muhasebe, personel,
Paraşüt güvenliği ve CSP, tarayıcı çekirdeği), #160 (belge tarayıcı: ekran, canlı vizör, kalite / yön / uzun fiş),
#161 (bu not). Başka oturumlardan: #149, #150, #154–#159.

## ST1-6 dilim 2b (5 Aralık 2026): günlük işte kesinleşme, Dönemi mühürle, mühürlü dönemin notu (dal st1-6-2b)

Sürüm 0.51.0, göç yok. Günlük iş: `src/server/stok-defteri-gunluk.ts` `runLedgerDailyStep` (açık dönemi olan şubeler kimlik
sırasıyla, ucuz ön bakış `ledgerWorkByDate`; `finalizeLedgerOpening`, sonra `sealLedgerPeriod` `otomatik`, koşu başına şube başına
en çok bir mühür (birikmiş dönem sonraki koşuda); `bekliyor` türleri `SealWait`: `gecici` not, `engel` adım hatası; şube başına `try`), `/api/cron/gunluk` Paraşüt'ten sonra bir kez başlatır (son başlama
jobStart + 40 sn). İş sağlığı: `stokDefteriStep`, `StepResult.note` (`dailyOutcome` notları iletiye ekler, Günlük işler tamam
biten işin iletisini gösterir). Ekran: `LedgerView.seal`, Eldeki stok'ta `SealCard` + `SealLedgerButton` (yalnız yönetici; tek
şube; `periodId` ve `closingMonth` zorunlu, sunucu ağır hesaptan önce karşılaştırır, kilidin içinde dönemin açık kaldığına bakar; engel
varsa basılamaz; mühür durumu yalnız `{ seal: true }` ile), saf `sealConfirmText`, `sealStateText`, `sealButtonIssue`, `lastSealedNote`,
`LEDGER_AUTO_SEALER`. Asistan rehberi düğmeyi anlatır, `sealStockLedger` "haric" kalır. Testler:
`tests/stok-defteri-muhur-gunluk-db.test.ts`, `tests/stok-defteri-muhur-dugme.test.ts`. Birleştirme koşulu: kasanın `donem`
metni (kasa 0.33.2) iki şubede kurulu ve bağımsız inceleme. Sonrakiler: 6-3 (yeniden mühürle), 6-4, 6-5.

## ST1-6 dilim 6-3a (5 Aralık 2026): mühür koruması (dal st1-6-3a)

Sürüm 0.54.0, göç `drizzle/0121_stok_muhur_koruma.sql` (tetikler + boş `stock_ledger_reseals`). Geçiş:
`set_config('stok_defteri.yeniden_muhur', '<mühürlü dönem>', true)` işlem içinde; tetik yalnız o dönemin özetine ve onun kapanış
ayından açılan `acik` dönemin açılışına izin verir (6-3b kullanacak; DB testi var). Sayım yazımı `lockLedgerForCount`
(`src/server/stok-defteri-muhurlu.ts`; paylaşımlı, 5 sn, `COUNT_LEDGER_BUSY_TEXT`), mühür ve açılış dondurma `countStamp`'e bakar
(mühürde modelden ÖNCE, geçen aya kadar; `COUNT_CHANGED_TEXT`), mühür dolu açılışı yazmaz ve değeriyle karşılaştırır
(`sameJson`). Özet ve açılış izinle de boşaltılamaz. Listeye ekleme `sealedListCheck` (bütün şubeler; yalnız yazan dallarda;
personel ret, yönetici `sealedNote`). Mührün yazımı veritabanında düşerse `SEAL_WRITE_FAILED_TEXT` (düğme ve sabah işi; tam hata
sunucu günlüğünde). Testler: `tests/stok-defteri-muhur-koruma-db.test.ts`. 6-3b'ye: yeniden mühür bu kilidi (özel) ve damgayı
kullanır; transfer satırlarına dokunmaz (açık soru 2 doğmaz). İncelemeden 6-3b'ye kalanlar: mühürlü döneme izinsiz hareket
ekleme, iznin yeniden mühür kaydına bağlanması, durduruldu → açık/mühürlü geçişleri (plan §18).

## ST1-6 dördüncü ön koşul (5 Aralık 2026): transfer değerleme farkı (dal st1-6-transfer-farki)

Sürüm artmaz (canlıda mühürlü dönem yok), göç yok; dilim 2b'nin düğmesi ve günlük işi ayrı PR. Gönderen alıcıdan sonra
mühürlenirken `loadSealedTransferIns` alıcının saklı girişlerini okur, `sealLedger` `transferPins` / `pinTransferOuts` çıkışı o
değere sabitler; fark aynı türde (`transfer_cikis`), miktarsız, `transfer-farki:giris:<kimlik>` kaynaklı satır, özette `transferDiff`
(sürüm 2; türler ve özdeşlikler aynen; fark eksi ya da artı). Kesim seçimi YOK (bağımsız inceleme kaldırdı): alıcının mührü açık
gönderenin yürüyüşünü her zaman kendi kesimiyle okur, ana daldaki gibi. Fark satırı: zincir, iki mühür arasında gönderenin dönemine
geç kayıt, gönderenin dönemi daha uzun ya da sayımı sonradan silindi, tahmini fiyatla dondurulan giriş. Miktarı tutmayan eş
sabitlenmez, mühür `unpinnedTransferPeers` ile `console.warn` yazar. Fark satırının adı `moveSourceText`'te "Transfer değerleme
farkı". Mühür karşı şubelerin kilitlerini kimlik sırasıyla alır, kilidin içinde `transferCounterparts` damgasına bakar. Testler:
`tests/stok-defteri-muhur-transfer-db.test.ts` (E1, E4, E5), `tests/stok-defteri-muhur-transfer-farki-db.test.ts` (S1 geç fatura,
S2 geç mal girişi ve düzeltme, S3 eşzamanlı mühür, S4 sayım sonradan silinir, S5 artı fark), `tests/stok-defteri-muhur-transfer-farki.test.ts`
(saf, uyarı, okunur ad, 400 senaryoluk tarama). Sonrakilere: 2b'nin günlük işi okunamayan transferin `bekliyor`'unu döngüde
denemez; 6-4/6-5 "Transfer (giden)" = `kinds.transfer_cikis − transferDiff`, fark ayrı; 6-3: "Yeniden mühürle" alıcının saklı
girişini değiştirirse gönderenin sabitlediği değer eskide kalır (açık soru). Plan §9.3 ve §18 madde 4.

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

- **Hesap kuralı sürümü 3** (personel maliyeti yasal bordrodan, Aralık 2026'dan): Bordro ayarının (hesap dönemi başı, SGK
  işveren elle değeri) değişmesi kapalı sürüm 3 ayını kaydırabilir (kapalı ay kilidi `src/lib/calc/legal-lock.ts`); Ayarlar'daki
  "o oranla hesaplar" cümlesi, `docs/AYARLAR.md` §7 ve `docs/SUBE.md` kayıt tablosu sürüm 3'e göre sonraya kalmıştı; "Tümü" =
  Σ şube personel hücrelerinde süren ayda 1 kuruş ayrılabilir (sürüm 2'den kalan). Üçünün bugünkü hâli doğrulanmadı.
- **Paraşüt'ten gelen İADE e-faturası:** ilk include reddedilirse (`active_e_document` yok) tedarikçi kartlı içeri alınmış
  İADE eksi gider yazılır (eski davranış). `cardOf` (Tedarikçiler kartı) adla eşleşince kartın vergi nosu gönderenin geçerli
  ve farklı vergi nosuyla çelişse de tedarikçi sayar (kural yalnız `invoicedFrom`'da). Tek eksi fatura eşleşen bütün kayıtları
  kapatır (aynı tedarikçi, ±31 gün, ±1 ₺); döviz iade e-faturası ham tutarıyla ₺ diye görünür; iadenin etiketi sonraki
  eşitlemede müşteri → tedarikçi değişebilir, özette duyurulmaz. Ayrı iş (para): `sync.ts` kapalı ayı denetlemiyor, eskiden
  gider olarak alınmış İADE'nin kaldırılması (`retire`) kapalı ayı değiştirebilir.
- **Sesli asistan (EL1):** canlı ElevenLabs'te telaffuz sözlüğünün yüklenmesi ve ajana bağlanması, Türkçe sesin alias'ları
  okuyuşu, gerçek tarayıcıda mikrofon (iPhone Safari, Android Chrome) ve canlı ajanla uçtan uca görüşme doğrulanmadı;
  kurulum betiğinin (`scripts/elevenlabs-setup.ts`, önce `--kuru`) PEL-3 ve PEL-4'ten sonra canlıya karşı çalıştırıldığı
  belgelenmedi. Firefox'ta yeniden örnekleme modülü CDN'den istenir: CSP uygulanınca orada yalnız yazılı asistan çalışır.
- **Yeni kaydın şubesi (SA-1):** formda şube karışıklığı gerçek ekranda yeniden üretilemedi, önlem alındı (`useId` alan
  kimlikleri, sayfa gizlenirken pencereler kapanır); kök neden doğrulanmadı. Canlıda yeniden görülürse tarayıcıda
  `document.querySelectorAll('input')` ve Activity ağacına bakılır.
- **Ay sonu tahmini (L3):** hedef kâr penceresinin telefonda görünümü (390 px) ve ilk gerçek zarar uyarısı canlıda görülmedi.
