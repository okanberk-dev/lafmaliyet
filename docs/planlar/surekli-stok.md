# Sürekli stok: sayımdan sonra reçeteye göre FIFO düşüş, faturalarla giriş (ST1 tasarımı)

> **Durum:** 1 Aralık 2026'da tasarım olarak yazıldı; ST1-1'den ST1-5'e, ST1-7 ve ST1-6'nın 6-1, 6-2, 6-3a, 6-3b dilimleri
> yayında (aşağıda). Açık olan: 6-4 (Stok farkı), 6-5 (mutabakat kartı), 6-6 ve ST1-6b. Belge keşfi, tasarımı ve PR planını yazar.
> Sıra (PLAN 8b): tasarım hemen; PR'lar EX1 ölçümünden (EX1 PR 2) sonra, AI1 ve AS1'den önce. EX1 PR 2 (#258) 1 Aralık'ta
> birleşti: ST1-1 başlayabilir. Bu PR'da kod, göç ve rakam değişmedi.
>
> **ST1-1 (1 Aralık 2026, dal `st1-1-stok-defteri`):** defter ve başlangıç yazıldı ([STOK-DEFTERI.md](../STOK-DEFTERI.md)).
> Tasarıma ekler: dönem durumu `durduruldu` ve `stopped_at` / `stopped_by` sütunları (Sürekli stoğu durdur, §17); açılış
> katmanları ST1-1'de yazılmaz (her okunuşta sayımdan; kesinleşme ST1-6); su ve buz ile "Listede olmayanlar" açılış
> değerine "izlenmeyen kalem" olarak girer (açılış değeri = Stok sayımı tutarı); daha eski dönem eklenmesini ve başlangıcın
> değişmesini veritabanı tetiği de reddeder.
>
> **ST1-2 (1 Aralık 2026, dal `st1-2-satis-dususu`):** satış düşüşü yazıldı (`src/lib/stok-defteri/cikis.ts`). Kararlar: fire
> ayrı `fire` hareketi, online tüketime de eklenir (Tahmini stok'la aynı); ürüne özel fire (`fire_override`) bugünkü değeriyle
> (sürümü yok); reçete sürümünün günü iş günüdür (05:00); birimi değişen malzemenin ("yeniden sayılmalı") hareketleri
> bakiyeye katılmaz; başlangıç sayımında olmayan malzemenin düşüşü izlenmez, ekranda adıyla yazar. Tahmini stok'un
> okuyucusu K10 gereği değişmedi: kaynak sorguları defter için `src/server/data/stock-sources.ts`'te, Tahmini stok ST1-6b'de
> oraya taşınır. `recipe_items`'a yazan yollar yeniden denetlendi (üç yol, hepsi aynı işlemde sürüm yazar; test 3).

> **ST1-3 (1 Aralık 2026, dal `st1-3-fatura-girisi`):** fatura girişi yazıldı (`src/lib/stok-defteri/giris.ts`, okuyucu
> `src/server/data/stok-defteri-giris.ts`). Kararlar: (1) giriş sorgusu ve süzgeci stok değerlemesiyle **tek yerde**:
> `queryLotRows` ve `stockLotLineWhere` (`purchase-lots-query.ts`; `queryPurchaseLots` da oradan); fark yalnız kapsam (defter
> yalnız `invoices.branch_id` = şube; işletme geneli ve şubesiz fatura Bekleyenler'de, iki şubede de görünür). Tahmini stok'un
> kendi sorgusu K10 gereği dokunulmadı (ST1-6b'de ortak sorguya geçer). (2) Giriş kaynağa bakmaz: kalemi olan ve bağlı olan
> fatura girer (elle girilen ya da Paraşüt); kalemsiz elle fatura Bekleyenler'de "Elle girilmiş fatura". (3) Bekleyen türleri
> yedi: tasarımdaki beş tür (`eslesmedi`, `sube-yok`, `carpan`, `okunmadi`, `elle`) + `birim` (çarpan geçersiz ya da birim
> ailesi değişti) + `gec` (§8.3 bilgi satırı). `carpan` reddedilmiş fiyatı da kapsar (kalem stoğa girmiyor, sessiz kalmasın).
> (4) §8.3'te mühürlü dönem ST1-6'ya dek yok: "geç" = tarihi başlangıçtan önce, başlangıçtan sonra panele düşen
> (`invoices.created_at`). (5) §8.4'ün mal girişi tarafı (`stock_entries`) ST1-4'te; ST1-3'te kural saf `supersedeManual`
> olarak hazır ve testli, elle faturanın Paraşüt'e bağlanınca bir kez girmesi veritabanı testinde. (6) Göç yok.
> (7) Birimi değişen malzemenin fatura girişi de bakiyeye katılmaz (§5.5) ve `birim` bekleyeni olur.

> **ST1-4a (4 Aralık 2026, dal `st1-4-mal-girisi`):** mal girişi ve düzeltme yazıldı ([STOK-DEFTERI.md](../STOK-DEFTERI.md) §10a). Kararlar:
> (1) ST1-4 ikiye bölündü: 4a `stock_entries` (yalnız `giris`, `duzeltme`), panel formu, iptal, defter ve geçmiş dönem raporu; 4b
> transfer (`transfer_key`), kasa ve Uzaktan uçları, `invoice_id` ile elle faturaya bağlama (§8.4) ve kip ayarı (§9.1). (2) Tutarsız
> giriş ve artı düzeltmenin fiyatı yürüyüşten önce `withEntryCosts` ile kendisinden önceki en yeni girişin birim maliyeti (yoksa ay
> sonu fiyatı). (3) Personel yalnız bugüne, yönetici son 62 güne yazar; tutar ve düzeltme yalnız yönetici. (4) Satır başına
> `client_key` = formun anahtarı + satır sırası. (5) Göç 0118 yalnız ekleme.

> **ST1-4c (4 Aralık 2026, dal `st1-4c-transfer`):** transfer, elle faturaya bağlama ve kip yazıldı ([STOK-DEFTERI.md](../STOK-DEFTERI.md) §10b).
> Kararlar: (1) `transfer_key` satır başına (transferin kimliği + sıra): çıkış ve giriş birebir eşleşir, iptal ikisini kapatır. (2) Gelen
> transferin maliyeti okumada çıkan şubenin yürüyüşünden (eş çıkışın FIFO değeri ÷ miktar); çıkan şubenin kendi gelen transferleri o
> yürüyüşte tahmini (karşılıklı transferde döngü yok); Geçmiş dönem raporunda gelen transfer tahmini. (3) §8.4: "kalemleri deftere girmiş
> fatura" = dönemin fatura girişlerindeki fatura kimlikleri (`supersedeManual`'ın kuralı okuyucuda); bağlı girişi olan elle fatura
> `elle` bekleyeninden çıkar. (4) Kip `stok.defter` grubunda `kip` alanı (null = fatura bağlantısından); kasanın `faturali` alanı da
> kipten (alan aynı). Kasada uyarının gösterimi kasa işi. (5) Göç 0119 yalnız ekleme (iki sütun, kısıt gevşetme + iki kısıt, iki dizin).
> (6) Mal girişi formunun "aynı gün + aynı malzemede fatura kalemi var" uyarısı yapıldı (19 Aralık 2026, dal
> `mal-girisi-fatura-uyarisi`; STOK-DEFTERI.md §10b): panelin formunda satır altında ve asistanın kartında, engel değil, yalnız mal
> girişinde; kalemler `invoiceLineDays` (defterin `loadLedgerInflows` okuması). Kasanın formunda gösterimi kasa işi.

> **ST1-5a (2 Aralık 2026, dal `st1-5a-stok-paketi`):** stok paketi 1 yazıldı ([STOK-DEFTERI.md](../STOK-DEFTERI.md) §8–§10; keşif
> `stok-sayim-kasim-kesif.md` §3.3, §4.2, §6). Tasarıma ekler ve kararlar: (1) ortalama birim maliyet eldeki katmanların miktar
> ağırlıklı ortalaması, **yalnız gösterim** (çıkış FIFO, §5); (2) eksik sayımda başlatma iletisi kalem sayısını söyler ve yönetici
> "Kalan kalemleri 0 say" der: yalnız boş satırlara, geri alınabilir (`stock_count_zero_fills`; geri alma yalnız sonradan değişmemiş
> sıfırları boşaltır, sürekli stok o aydan açıldıktan sonra yok); (3) **reçetesiz sayılan malzeme** uyarısı (miktarı > 0, hiçbir reçetede
> yok); (4) **fatura → stok şube ayarı** `stok.defter` (§8.1'in şube başına aç/kapa'sı): **tarihli** değişiklik listesi, hiç
> değişiklik yokken AÇIK (bugünkü sonuç bit düzeyinde aynı), kapalı günün faturası `kabul` bekleyeni ("Stoğa ekle bekliyor"; §8.2'ye sekizinci
> tür), kabul `stock_invoice_accepts`'e eklenir ve fatura **kabul gününden** girer (tasarımın "kendi gününe girer" ilkesinden bilinçli
> sapma: ayar geçmişe işlemesin, defter geçmişi zıplamasın), ayarın günü faturanın tarihidir; kart yalnız şubeye fatura geliyorsa
> görünür; (5) **geçmiş dönem raporu** (ST1-6c'nin salt okur bölümü; mühür ve kesinleşme ST1-6'da): satış ay ay modelin ay satışından,
> TL farkı sayılan FIFO tutarı − beklenen FIFO değeri; (6) "Faturaları şimdi çek" mevcut Paraşüt eşitlemesini çağırır, 2 dakikalık
> hız sınırı. Göç 0112, yalnız ekleme.

> **ST1-6 dilim 1 (5 Aralık 2026, dal `st1-6-muhur`):** ST1-6 (L) altı dilime bölündü (§18'in altındaki tablo). Bu dilimde
> kesinleşme ve mühürün saf çekirdeği (`src/lib/stok-defteri/muhur.ts`) ve sunucu işlemi (`src/server/stok-defteri-muhur.ts`:
> `sealLedgerPeriod`, `finalizeLedgerOpening`, `loadSealedPeriod`) ile yöneticinin `sealStockLedger` eylemi yazıldı; ekran düğmesi ve
> günlük iş adımı yok (dilim 2), kullanıcıya görünen bir şey değişmedi, göç yok (tablolar 0110'dan). Kararlar: (1) kesinleşme
> günü `COUNT_GRACE_DAYS + 1` = ertesi ayın 11'i, iş günü kuralıyla (05:00); Dönem kapanışı ve yöneticinin mührü öne alır.
> (2) Dönemi kapatan sayım açılıştan sonraki ilk TAM ay sonu sayımıdır ve **ayı bitmiş** olmalıdır (iş gününün ayından önce):
> yöneticinin mührü de süren ayı kapatamaz (son günün satışı gelmeden dönem donmasın). (3) Sayım farkı dönemin son günü, o
> günün **bütün hareketlerinden sonra** yürür (`orderMoves`'ta en son; §10.2 "dönem sonundaki bakiye"; §5.1'in "giriş önce"
> kuralı sabah gelen mal içindir); açık dönemde sayım farkı hiç üretilmediği için açık dönemin sırası değişmedi. (4) Fazlanın
> "son alış fiyatı" ST1-4'ün tanımıdır (`withEntryCosts`: kendisinden önceki en yeni girişin birim maliyeti, yoksa ay sonu
> fiyatı). Dönem eksiyle kapanıyorsa satış ve fire açık dönemde görünen değeriyle kalır; saklanan kayıtta sayım farkı önce
> eksiği ay sonu fiyatıyla geri alır, kalan miktar son alış fiyatıyla girer (§5.3; örnek: beklenen 2000 gr eksi, ay sonu fiyatı
> 0,05, sayılan 500 gr, son alış 0,06 → fark 130 ₺ = 2000 × 0,05 + 500 × 0,06); özetteki fark değeri = kapanış − beklenen. Özetin türleri ve saklanan
> hareket satırları **farksız** yürüyüşten gelir, tek `sayim_farki` satırının değeri özetteki farktır; böylece her
> malzemede açılış + türler = beklenen, beklenen + fark = kapanış ve saklanan satırlar = özet (bağımsız inceleme: eksiyle
> kapanan kalemde yeniden değerleme iki kez sayılıyordu, düzeltildi). (5) Başlangıç sayımında olmayan malzemeye fark yazılmaz (ST1-2'nin "izlenmez"
> kuralı), özette "izlenmeyen" listelenir; kapanış sayımında boş kalan kaleme fark yazılmaz, kapanış değeri "değerleme
> farkı"na düşer; yeniden sayılmalı kaleme fark yazılmaz. (6) Mühür dönemin açılışını (dondurulmadıysa o anki hâliyle) ve yeni
> dönemin açılışını (kapanış sayımının şube kipindeki FIFO katmanları) `opening_layers`'a yazar; ilk dönemin açılışı ayrıca 11
> Aralık'ta `finalizeLedgerOpening` ile dondurulabilir (çağıran günlük iş dilim 2'de; o gelene dek açılış mühürde donar).
> (7) Saklanan hareketler gün + malzeme + tür + kaynak başına bir satır; başlangıç katmanları da (`baslangic`) saklanır.
> (8) Dilim 1 korumaları: gönderen şubenin o günü, okuyucunun maliyet okuduğu dönemde olmayan gelen transfer varken mühür
> yazmaz ve sade sebep döner (transferin maliyeti bugün gönderen şubenin yalnız açık döneminden, açık dönem yoksa en yeni
> döneminden okunuyor; o gün mühürlendiyse ya da şube durdurulup yeniden başlatıldıysa çıkış hiçbir yürüyüşte yok; yalnız
> durdurulmuş dönemin çıkışı okunur, engellenmez); açılış hesaptan
> sonra kilitten önce dondurulduysa yazmaz ("Dönem okunurken değişti"); mühür yazıldıktan sonra şube adı ya da işlem geçmişi
> hata verirse kullanıcıya hata dönmez. (9) "Yeniden sayılmalı" kararı bugünkü birimle kalır: okuyucular hareketleri bugünkü
> çarpanlarla (fatura bağlantısı, zayi) verir ve birim geçmişi saklanmıyor; dönem bittikten sonra birim ailesi değişen
> malzemenin hareketleri kapanış sayımının birimiyle güvenle yürütülemez.
> **Dilim 6-2 (2b, 5 Aralık 2026, 0.51.0):** günlük işin kesinleşme adımı, Eldeki stok'ta Dönemi mühürle ve son mühürlü dönemin
> notu geldi (§18'in altında "Dilim 6-2 yapıldı").
> Güvence testleri: `tests/stok-defteri-muhur.test.ts` (saf, §16 test 6–7; özetin kimlikleri eksiyle kapanan, fazla, kaçak ve
> hareketsiz kalemde) ve `tests/stok-defteri-muhur-db.test.ts` (mühürlü rakam sonradan değişmez; öncesi değişmez; Tuzla ve
> Marina ayrı; tekrar ve eşzamanlı mühür tek yazar; Marina'nın Tahmini stok'u değişmez; Ocak hareketleri mühre girmez;
> eksiyle kapanan kalemin kimlikleri; transfer ve açılış korumaları).

## 0. Sahibe kısa özet

- Her şube **kendi başlangıç sayımıyla** açılır: Aralık başında girilen **Kasım 2026 ay sonu sayımı** (iki şube de
  Kasım'da AsilPOS'a geçti: Marina 22, Tuzla 29 Kasım). Defter 1 Aralık iş gününden itibaren yazar. **Başlangıçtan
  önceki hiçbir şey değişmez:** kapalı aylar, Gelir-gider, Stok sayımı tutarları ve kapalı ay çıpası testi aynen kalır.
- **Çıkış:** AsilPOS gün sonunun ürün satırları × reçete (genel fire payıyla), zayi, ikram ve hazırlanıp iptal edilen
  kalemler; her çıkış **en eski partiden** (FIFO) düşer. HİZMET (karaoke) ve "eski ürün" satırları stok düşmez.
- **Giriş:** Paraşüt'ten gelen faturanın kalemi hammaddeye bağlıysa ve faturanın şubesi seçiliyse o şubenin stoğuna
  kendi birim maliyetiyle yeni parti olarak girer. Bağlanmamış kalem ve şubesi seçilmemiş fatura **"Bekleyen girişler"**
  listesinde durur; bağlanınca kendiliğinden girer.
- **Faturasız şube** (bugün Marina; dışarıya satılan işletmeler): stok sayım + reçeteyle yürür. Mal gelince isteğe bağlı
  hafif bir **Mal girişi** (malzeme, miktar, istenirse tutar) ve şubeler arası **Transfer** (Tuzla'dan Marina'ya) girilir.
  Girilmezse satış düşüşü yine doğrudur; fark sonraki sayımda "açıklanamayan fark" olarak görünür.
- **Sonraki sayım:** beklenen (defter) ile sayılan kalem kalem karşılaştırılır (miktar ve TL), sayım yeni başlangıç olur.
  Sayım kör kalır: personel beklenen miktarı hiçbir ekranda görmez, yalnız "azaldı / bitti" rozetini görür (K9, §11.6).
- **Gelir-gider'in mal maliyeti değişmez** (bugünkü sayım + FIFO hesabı). Defter işletmenin günlük stok görünümüdür;
  Gelir-gider'le farkı bir mutabakat kartında açıklanır. Değiştirilmesi istenirse EX1 ilkesiyle (ay bazlı hesap kuralı
  sürümü, yalnız açık aydan, ölçüm ve sahip onayı) ayrı bir PR'dır (§12).

## 1. Sahibin isteği ve ilkeler

Sahip (1 Aralık 2026 13:40): "Yönetim paneline sayım giriyoruz; sonrasında reçeteye göre FIFO olarak stoklarımız
düşsün. Bu ayki sayımı girince ve bundan sonra başla, önceki aylara ekleme. Faturalar zaten otomatik çekiliyor; eklenince
de stoğa otomatik ilgili yere eklensin. Marina için Paraşüt faturası eklemedim; başka sattığımız zaman onlar da
eklemeyebilir; böylece stok sayımı ve reçeteye göre ayarlarsın. Önerdiğin bir şey olursa yap, eksik varsa tamamla,
profesyonelleştir."

İlkeler (iş tanımı):

1. **Başlangıç noktası** şube başına o şubenin başlangıç sayımıdır; öncesi hiç değişmez.
2. **Çıkış** satış × reçete (fire dahil) FIFO katmanlarından; zayi ve ikram da düşer; HİZMET ve eski ürün düşmez.
3. **Giriş** fatura kalemi malzemeye eşlenmişse o şubeye yeni FIFO katmanı; eşlenmemiş satır bekler.
4. **Faturasız şube** sayım + reçeteyle yürür; hafif "mal girişi" önerilir; girişin yokluğu düşüşü bozmaz.
5. **Sonraki sayım** beklenenle karşılaştırılır, fark kalem kalem raporlanır, sayım yeni başlangıç olur.
6. **Şube ayrımı kesin** (Tuzla, Marina, her yeni şube); sitesiz işletmede de aynı.

## 2. Bugün (keşif, origin/main 65401114)

### 2.1 Stok sayımı

- Ekran `/panel/sayim` (`src/app/panel/sayim/page.tsx`, form `stock-form.tsx`, kurallar `logic.ts`, eylem
  `src/server/actions/stock.ts` `saveStockCounts`). Sayım **ay sonu stoğudur** ve **aya** bağlıdır: `stock_counts`
  (`month`, `branch_id`, `ingredient_id`, `qty`, `factor`, `counted_by`, `updated_at`; benzersiz ay + şube + malzeme).
  Gün ya da saat yoktur; dönem sayımın ertesi ayının 1'inde başlar.
- Sayım birimi `ingredients.count_unit` (KG, LT, ADET, DİLİM); sayılan miktar sayıldığı andaki çarpanla saklanır (KG/LT
  1000). Sayım grupları `ingredients.count_group` (liste `count_groups` tablosunda, Ayarlar › Sayım grupları: Ambalaj, Kahve
  & Çay, Süt…; kayıtta grubun değişmeyen anahtarı durur).
  Listede olmayanlar `stock_extras` (şube başına, elle fiyatlı). Hangi malzemenin sayılacağı `isCountable`
  (`src/lib/ingredient-usage.ts`; `count_from`).
- Personel bu ayı, geçen ayı yalnız ayın ilk 10 gününde değiştirir (`staffCountIssue`); yönetici her ayı. Ayın son iş
  günü sayım hatırlatması (`monthEndCountPush`). Personele fiyat, tutar ve katman gitmez (`tests/sayim-guvenlik.test.ts`,
  `scripts/personel-sizinti.ts`).
- Şube başına sayım ayrı, "Tümü" toplar ([SUBE.md](../SUBE.md)).

### 2.2 Stok değerleme (dönemsel FIFO)

- [STOK-DEGERLEME.md](../STOK-DEGERLEME.md), plan [stok-fifo.md](stok-fifo.md). Saf çekirdek `src/lib/calc/fifo.ts`
  (`buildLots`, `takeNewestFirst`, `closingLayers`, `openingLayer`), partiler `src/server/data/purchase-lots-query.ts`
  (fatura + malzeme başına; bedava satır birim maliyeti düşürür, iade netleşir; kafe dışı fatura ve çarpanı şüpheli kalem
  `suspectFactorLine` dışarıda). Motor `src/lib/calc/engine.ts` `fifoLayersFrom`, `stockSheet`.
- **Stok satış satış düşülmez**: ayın sonunda sayılan miktar en son faturalardan geriye doğru değerlenir; karşılanmayan
  kısım ay sonu fiyatıyla (`unitCostAtMonthEnd`). Ayar `stokFifoBaslangic` (varsayılan 2026-10).
- Şube görünümünde ("Yalnız şube" kipi) havuz şubenin ve işletme genelinin faturalarıdır (`queryPurchaseLots(db, kapsam)`).

### 2.3 Gelir-gider'in mal maliyeti

- `stockFlow` (engine.ts): **"Tümü"de** SMM = açılış + alınan − kapanış (FIFO ile değerlenen sayım); sayımsız aylar sayım
  aralığına reçeteye göre tüketim oranında dağıtılır, süren ay reçeteye göre tahmini (`cogsConsumption`; STOK-DEGERLEME §5).
- **Şube seçiliyken** mal maliyeti şubenin satışından reçeteye göre (`method: "sube"`), bugünün fiyatıyla; faturalar ve
  devir işletme genelidir, şubeye bölünmez.
- Kapalı aylar: Dönem kapanışı (`src/server/closed-period.ts`, `donem.kapali`) ve ay bazlı ayar sürümleri
  (`setting_versions`, `settingsAt`, `closedMonthIn`). Kapalı ay çıpası `tests/kapali-ay-cipasi.test.ts` (EX1 PR 1) bütün
  başlangıç verisi aylarını tamsayı kuruşa sabitler.

### 2.4 Tahmini stok (yalnız Marina)

- [STOK-TAHMINI.md](../STOK-TAHMINI.md). Saf hesap `src/lib/stock-estimate.ts` (`estimateStock`, `recipePerUnit`,
  `countedQty`, `estimateOnlineMonth`), okuyucu `src/server/data/stock-estimate.ts` (`loadStockEstimate`), ekran
  `/panel/sayim/tahmini`, kart `src/app/panel/stock-alert-card.tsx`.
- Hesap **yalnız miktar**: son bitmiş ay sayımı + Marina'ya işaretli faturalı alış − AsilPOS satışı × reçete × (1 + genel
  fire) − kasadan geçmeyen online sipariş − zayi ve ikram. Değer (TL) ve parti yok; her açılışta baştan türetilir, hiçbir
  şey saklanmaz. Kaç gün yeter (14 gün ortalaması), eşik önerisi, kritik eşik (`stock_thresholds`, şube başına; bugün
  yalnız Marina'da kullanılır).
- Şube sabit: `STOCK_ESTIMATE_BRANCH` (Marina). Tuzla için tahmin yok (belge "ModPOS'ta" diyor; Tuzla 29 Kasım'da
  AsilPOS'a geçti, kural güncellenmedi).
- "Eski ürün" (`pos_mappings.legacy`, ÜE2) satırları tahminde ayrılmaz: bağlanmamış satır gibi "atlanır ve sayılır".

### 2.5 Kaçak raporu (Marina)

- `/panel/raporlar/kacak`, saf `src/lib/kacak.ts`, okuyucu `src/server/data/kacak.ts` (`loadLeakReport`). Ayın son
  günündeki tahmin ile ayın sayımı; fark × ay sonu birim maliyeti (TL). Yalnız okur. İlk rapor Aralık 2026 sonu sayımıyla
  çıkar ([RAPORLAR.md › Kaçak raporu](../RAPORLAR.md#kaçak-raporu-marina)).

### 2.6 Faturalar ve Paraşüt kalemleri

- `invoices` (tarih, kategori, `source`: elle, içe aktarılmış ya da Paraşüt, `branch_id` ya da `company_wide`, `parasut_account`,
  `period_date` ile dönem kararı). Kalemler `parasut_bill_lines` (UBL'den ya da gider faturası ayrıntısından; **her
  eşitlemede silinip yeniden yazılır**), bağlantı `parasut_product_links` (ürün anahtarı → malzeme, `factor`,
  `update_price`). Fiyat sıçraması onayı `ingredient_price_holds`. "Hammadde değil" listesi ve tedarikçi kuralı
  `integration_state` ([PARASUT.md](../PARASUT.md) §5).
- Faturanın şubesi tek kaynak: `invoices.branch_id` (eşitleme yeni faturaya ayrı Paraşüt hesabından ya da tedarikçinin
  varsayılan şubesinden yazar; Tahmini stok'un "Marina'ya gelen faturalar" kartı aynı alanı yazar).
- Elle girilen ve içe aktarılmış faturanın kalemi yoktur: stoğa hiçbir yoldan girmez.
- Tutarlılık (`/panel/tutarlilik`, `purchase_quantities`) ayın alınan miktarını kalemlerden yazar.

### 2.7 Reçeteler, fire, birimler

- `recipe_items` (`qty`, `qty_expr` formül; `recipePerUnit` ayın ayarıyla hesaplar). Reçete geçmişi `recipe_versions`
  (önce / sonra anlık görüntüsü, zamanı): geçmiş bir günün reçetesi buradan bulunabilir; bugün hiçbir hesap kullanmıyor.
- Genel fire `fire` (ay bazlı ayar, %5) ve `fireExcludesPackaging` (Ambalaj'a fire yok).
- Birimler: malzemenin kendi birimi `gr`, `ml`, `adet`, `dilim`; sayım çarpanı (KG/LT 1000), Paraşüt bağlantı çarpanı,
  zayi kaydının `factor`'ü. Birim ailesi değişikliği korumalı (`src/lib/ingredient-unit.ts`).
- Su ve buz (`price_source = water`) faturasızdır, eski yöntemle değerlenir.

### 2.8 Zayi ve ikram

- `waste_entries` (gün, şube, zayi / ikram, ürün ya da malzeme, miktar × çarpan). AsilPOS gün sonunun ikram, ödenmez ve
  hazırlanıp iptal edilen satırları `loadAsilposIkram` (`src/server/data/asilpos-ikram.ts`). Her gün tek kaynak kuralı
  `panelWasteCounts` (AsilPOS'un gün sonu gelen günde panelden girilmiş ürün ikramı sayılmaz). [ZAYI-IKRAM.md](../ZAYI-IKRAM.md).

### 2.9 AsilPOS gün sonu ürün satırları

- `pos_daily_sales` (gün, şube, POS adı, `product_id`, sitenin kalemi ve boyu, `qty`, ciro, `is_addon`, `is_service`).
  Ürüne bağlama `resolvePosLine` (site kalemi, sonra POS adı hafızası `pos_mappings`); HİZMET ve eski ürün işareti.
  Gün sonu düzeltmesi aynı satırları yeniden yazar (`pos_day_revisions`). ModPOS döneminde ürün satırı gün gün yok
  (aylık `sales_lines`).

### 2.10 Şube ayrımı

- `branches` (fiziksel / online, `pos_source`, `features`: `site` vb.). Şube kapsamı `currentBranchScope`, `areaScope`,
  şubeye kilitli personel. Şube ayarları `branch_settings` (grup başına). Menü, reçete ve malzeme ortak; ciro, kasa,
  sayım ve fatura şubeye ayrı.

### 2.11 Var olan ve eksik

| Konu | Var olan | Eksik (ST1'in kapatacağı) |
| --- | --- | --- |
| Başlangıç | Ay sonu sayımı, şube başına | Şube başına "defter başlangıcı" kaydı; öncesine dokunmama güvencesi |
| Eldeki miktar | Marina için tahmini miktar (saklanmaz, her açılışta) | Bütün şubeler için defter; Tuzla'nın tahmini hiç yok |
| Değer (TL) | Yalnız ay sonunda, sayılan miktar FIFO ile | Gün gün eldeki stoğun FIFO değeri; satışın FIFO maliyeti |
| Satış düşüşü | Marina tahmininde miktar olarak | Partiden FIFO düşüş; reçetenin satış günündeki hâli; eski ürün ayrımı |
| Fatura girişi | Partiler ay sonu değerlemesi için; Marina tahmininde miktar | Şubeye parti olarak giriş, "Bekleyen girişler" (bağlanmamış kalem, şubesiz fatura, okunmamış kalem, onay bekleyen çarpan) |
| Faturasız giriş | Yok (elle fatura kalemsiz, market alımı, Tuzla'dan getirilen mal stoğa girmez) | Mal girişi (panel; sonra kasa ve Uzaktan), şubeler arası transfer, düzeltme |
| Sayım farkı | Marina kaçak raporu (yalnız Marina, ay sonu fiyatıyla) | Bütün şubeler; FIFO değeriyle; dönem mührü; kör sayım güvencesi |
| Asgari seviye | Kritik eşik tablosu şube başına; yalnız Marina'da kullanılıyor | Bütün şubelerde uyarı; isteğe bağlı hedef seviye |
| Hareket geçmişi | Yok | Malzeme başına gün gün hareket ve bakiye |
| Gelir-gider | Sayım + FIFO (Tümü), reçeteye göre (şube) | Değişmez; mutabakat kartı (§12) |
| Asistan | Tahmini stok okuması yok | "Stok ne durumda", "X'ten ne kadar kaldı" |

## 3. Kararlar (önerilen, sahibin 28 Kasım kuralıyla alındı)

| # | Karar | Gerekçe |
| --- | --- | --- |
| K1 | Başlangıç = şubenin Kasım 2026 ay sonu sayımı; defter 1 Aralık 2026 iş gününden (05:00) | Sayım ay sonu stoğudur ve Aralık başında girilir ("bu ayki sayım"); iki şubenin satışı 1 Aralık'tan beri gün gün AsilPOS'tan geliyor |
| K2 | Hareketler kaynak tablolardan **türetilir**; yalnız elle girilen (mal girişi, transfer, düzeltme) ve mühürlenen dönem saklanır | Kaynaklar sonradan düzelir (gün sonu düzeltmesi, Paraşüt kalemlerinin yeniden yazılması, sonradan yapılan eşleştirme); türetilen defter hep tutarlı, mühür geçmişi dondurur |
| K3 | Her sayım dönemi **mühürler**; sonraki dönem sayımın FIFO katmanlarıyla açılır | "Sayım yeni başlangıç olur"; kapanmış dönemler sonradan değişmez |
| K4 | Satış maliyeti FIFO (en eski parti önce); kalan stok en yeni partilerdir | Sahibin isteği; dönemsel değerlemeyle aynı sonuç (kalan = en yeni faturalar) |
| K5 | Beklenen stok genel fire payını içerir | Kaçak raporuyla aynı tanım: fark olağan firenin üstündeki kayıptır |
| K6 | Eksi stoğa izin verilir (eksik parti), sonraki giriş önce onu kapatır | Fatura geç gelir ya da hiç gelmez (Marina); satışı reddetmek ya da düşmemek defteri bozar |
| K7 | Gelir-gider değişmez; değişiklik ancak ayrı, sürümlü PR ve sahip onayıyla | EX1 ilkesi; kapalı ay çıpası |
| K8 | Defter şube başına açılır (`branch_id`), "Tümü" şubelerin toplamıdır | Şube ayrımı kesin; dışarıya satışta her işletme kendi panelinde |
| K9 | Sayım kör kalır: defterin miktarı (beklenen) personele **hiçbir ekranda** gösterilmez (Eldeki stok dahil; personel yalnız durum rozetini ve asgari seviyeyi görür, §11.6); yöneticiye sayım formunda gösterilmez, sayım kaydedildikten sonra karşılaştırmada görünür. Sınır: paralel ayda (K10) Marina'nın Tahmini stok'u personele bugünkü gibi miktar gösterir (§19.6) | Beklenen görülürse sayılmadan yazılır, fark kaybolur |
| K10 | Tahmini stok ve Kaçak raporu bir paralel ay (Aralık 2026) yerinde kalır, sonra defteri okur | Yeni hesabın eskisiyle aynı girdilerde aynı miktarı verdiği canlıda görülmeden ekran değişmez |

## 4. Veri modeli

### 4.1 Kavramlar

- **Dönem**: bir şubenin iki sayımı arasındaki zaman. İlk dönem başlangıç sayımıyla açılır. Açık dönem (son sayımdan
  bugüne) her okunuşta kaynak tablolardan türetilir; sayım kesinleşince dönem **mühürlenir** ve hareketleri yazılır.
- **Katman (parti)**: bir malzemenin aynı birim maliyetli miktarı: kaynağı (başlangıç sayımı, fatura, mal girişi,
  transfer, fazla çıkan sayım), tarihi, kalan miktarı, birim maliyeti (KDV hariç, iskonto sonrası).
- **Hareket**: malzemenin şubedeki miktar değişimi: tür, gün, işaretli miktar (malzemenin kendi biriminde), FIFO değeri,
  kaynağa bağlantı.

### 4.2 Yeni tablolar (yalnız ekleme; ST1-1…ST1-6'da mevcut tablolara sütun eklenmez, rakam üreten tablolara satır yazılmaz: §6.2)

`stock_ledger_periods` (defter dönemi):

| Sütun | Tür | Anlam |
| --- | --- | --- |
| `id` | serial | |
| `branch_id` | text, şube | |
| `opening_count_month` | text YYYY-MM | Dönemi açan sayımın ayı (ilk dönemde başlangıç sayımı) |
| `starts_on` | text YYYY-MM-DD | Dönemin ilk iş günü (sayım ayının ertesi ayının 1'i) |
| `closing_count_month` | text, boş | Dönemi kapatan sayım; boşsa dönem açık |
| `status` | `acik` / `muhurlu` | |
| `opening_layers` | jsonb | Açılış katmanları (malzeme, miktar, birim maliyet, kaynak); kesinleşene dek boş, sayımdan okunur |
| `summary` | jsonb, boş | Mühürde kalem kalem özet: başlangıç, girişler, çıkışlar (türe göre), beklenen, sayılan, fark ve TL; uyarılar |
| `sealed_at`, `sealed_by` | | Mühür anı ve kişi ("otomatik" günlük iş) |
| `created_at`, `created_by` | | |

Kısıtlar: şube başına en çok bir açık dönem (kısmi benzersiz dizin); `starts_on` şubenin ilk döneminden önce olamaz.
Şubenin ilk dönemi **başlangıçtır**: daha eski bir dönem eklenemez (eylem ve CHECK).

`stock_ledger_moves` (mühürlü dönemin hareketleri, yalnız ekleme):

| Sütun | Anlam |
| --- | --- |
| `period_id`, `branch_id`, `ingredient_id`, `date` | |
| `kind` | `baslangic`, `fatura`, `iade`, `giris`, `transfer_giris`, `transfer_cikis`, `satis`, `fire`, `online`, `zayi`, `ikram`, `iptal`, `duzeltme`, `sayim_farki` |
| `qty` | İşaretli, malzemenin kendi biriminde (gr, ml, adet, dilim) |
| `value` | FIFO değeri, TL, KDV hariç (yuvarlanmaz: ara hesap, EX1 §1) |
| `ref` | Kaynağın kimliği: fatura id, gün sonu günü + POS adı, zayi kaydı id, mal girişi id |

Mühürde gün + malzeme + tür + kaynak başına bir satır yazılır (şube başına ayda yaklaşık 100 malzeme × 31 gün × birkaç
tür, birkaç bin satır). Açık dönemin hareketleri aynı biçimde bellekte üretilir; ekran ikisini aynı okur.

`stock_entries` (elle giriş: mal girişi, transfer, düzeltme):

| Sütun | Anlam |
| --- | --- |
| `id`, `branch_id`, `date` (iş günü) | |
| `kind` | `giris`, `transfer` (çift satır: çıkan şube eksi, giren artı, ortak `transfer_key`), `duzeltme` |
| `ingredient_id`, `qty` (kendi biriminde), `entered_qty`, `entered_unit`, `factor` | Girildiği birim ve çarpan korunur (zayi kaydıyla aynı) |
| `unit_cost` / `amount` | İsteğe bağlı, KDV hariç; yalnız yönetici görür |
| `supplier`, `note` | İsteğe bağlı |
| `invoice_id` | Elle girilmiş (kalemsiz) faturaya bağlama: aynı mal iki kez girmesin (§8.4) |
| `source` | `panel`, `kasa`, `uzaktan`, `asistan` |
| `client_key` | Benzersiz; ikinci basış ya da yolda kalan isteğin tekrarı ikinci kayıt açmaz |
| `voided_at`, `voided_by`, `void_reason` | Silinmez, iptal edilir (işlem geçmişi) |
| `created_by`, `created_by_name`, `created_at` | |

**Ad uyarısı:** `stock_receipts` adı kullanılmaz: aynı adlı eski tablo (faturanın şubesi seçimi) göç 0089'da kaldırıldı;
canlıdaki eski sürüm ve geri dönüş karışmasın.

`stock_thresholds` (var olan): şema değişmez; kural bütün şubelere açılır (bugün yalnız Marina okur). İsteğe bağlı
sonraki ekleme `target_qty` (hedef seviye; §11.3).

Şube ayarı: `branch_settings` yeni grup `stok.defter` → `{ kip: "faturali" | "faturasiz" }` (§9.1). Başlangıç ayarı
grupta değil, dönem tablosundadır (tek kaynak).

### 4.3 Hareket türleri

| Tür | Kaynak | İşaret | Değer | Not |
| --- | --- | --- | --- | --- |
| `baslangic` | Dönemi açan sayım (`stock_counts`) | + | Sayımın FIFO katmanları (şube kipinde `stockSheet`) | Yalnız dönemin ilk günü |
| `fatura` | `parasut_bill_lines` + bağlantı + `invoices.branch_id` | + | Kalemin net tutarı | Fatura tarihi; aynı fatura + malzeme birleşir |
| `iade` | Eksi miktarlı ayrı iade faturası | − | Tarihinde ya da öncesinde alınmış en yeni partilerden | Dönemsel FIFO'nun kuralı |
| `giris` | `stock_entries` | + | Girilen tutar; yoksa son alış fiyatı ("tahmini maliyet" işaretli) | |
| `transfer_cikis` / `transfer_giris` | `stock_entries` çifti | − / + | Çıkan şubenin FIFO maliyeti, aynen | Toplamda değer değişmez |
| `satis` | `pos_daily_sales` × satış günündeki reçete | − | FIFO | HİZMET, eski ürün, bağlanmamış ürün düşmez (bağlanmamış "bekleyen satış") |
| `fire` | Satış tüketimi × genel fire | − | FIFO | Ayrı satır: payı görünsün; Ambalaj'a ayar kapalıysa yok |
| `online` | Kasadan geçmeyen site siparişi (yalnız siteye bağlı şube) | − | FIFO | Sitenin şube ay kaydı, günlere bölünür |
| `zayi` / `ikram` / `iptal` | `waste_entries`, AsilPOS ikram, ödenmez ve hazırlanmış iptal | − | FIFO | `panelWasteCounts` tek kaynak kuralı; fire eklenmez |
| `duzeltme` | `stock_entries` (yönetici) | ± | Eksi: FIFO; artı: son alış fiyatı | Nedeni zorunlu |
| `sayim_farki` | Dönemi kapatan sayım | ± | §10.2 | Yalnız mühürde |

### 4.4 Neden türetilen defter + mühür

Bütün hareketleri tabloya yazmak (olay kaydı) kaynaklar her düzeldiğinde silme ve yeniden yazma ister: gün sonu
düzeltmesi, Paraşüt'ün her eşitlemede kalemleri yeniden yazması, sonradan yapılan ürün eşleştirmesi ya da faturanın
şubesinin seçilmesi. Türetilen defter bunların hepsini kendiliğinden izler. Mühür, sayımın kesinleştiği anda dönemi
dondurur: mühürden sonra kaynakta olan değişiklik kapanmış dönemi değiştirmez (kapalı ay ilkesinin stoktaki karşılığı).

## 5. FIFO kuralı ve birimler

1. Katmanlar şube + malzeme başına tarih sırasıyla tutulur (aynı gün: girişler çıkışlardan önce; aynı türde fatura
   kimliği sırası). Mal sabah gelir varsayımı: bir günün faturası o günün satışını karşılar. **İstisna: sayım farkı**
   (ST1-6 mühür) artı da olsa o günün bütün hareketlerinden sonra yürür: sayım günün sonundaki stoktur, artı fark aynı
   günün satışından önce eksiği kapatmaz (`orderMoves`). Açık dönemde sayım farkı üretilmez.
2. Çıkış en eski katmandan düşer; katman biterse sıradakine geçer; her parça kendi birim maliyetiyle değerlenir.
3. Katman kalmazsa çıkış **eksik parti** açar (eksi bakiye). Değeri o an son alış fiyatıdır (`unitCostAtMonthEnd` ile aynı
   fiyat kaynağı); dönem içinde sonradan gelen giriş önce eksiği kapatır ve eksik parçanın değeri o girişin birim
   maliyetine döner (açık dönem her okunuşta baştan hesaplandığı için kendiliğinden). Dönem eksiyle mühürlenirse sayım
   farkı onu kapatır.
4. Değer KDV hariçtir ve yuvarlanmaz (EX1 §1: stok/FIFO ara hesaptır); ekran gösterirken yuvarlar.
5. **Birimler:** her miktar malzemenin kendi biriminde saklanır ve hesaplanır. Çeviriler var olan çarpanlardır: sayım
   (`factor`, KG/LT 1000), fatura (`parasut_product_links.factor`), zayi (`waste_entries.factor`), mal girişi (girildiği
   birimin çarpanı, saklanır). Reçete zaten kendi birimindedir. Açık dönemde malzemenin birim ailesi değişirse (gr ↔ adet)
   o malzeme dönem için "yeniden sayılmalı" işaretlenir, hareketleri karıştırılmaz.
6. Su ve buz (fiyatı `water`) miktar olarak izlenmez (sayımda olduğu gibi faturası yok); defter listesinde görünmez.
7. Reçete satış gününün reçetesidir. Ürünün `recipe_versions` satırları zaman sırasıyla okunur ve satış gününün sonu
   (ertesi gün 05:00) ölçüt alınır:
   1. o andan **önce** sürüm varsa en sonuncusunun `after`'ı;
   2. yoksa o andan **sonraki** ilk sürümün `before`'u (reçete o güne dek bu sürümün değiştirdiği hâldeydi). Tek istisna:
      o sürüm `source = "create"` ise (`before` boş: ürün satıştan sonra açıldı, örneğin Satışlar'daki "Yeni ürün aç" ile
      eski bir satış satırına) `after`'ı;
   3. ürünün hiç sürümü yoksa bugünkü reçete (`recipe_items`).

   Seçilen reçete boşsa (ürünün o gün reçetesi yoktu) sonradan yazılan ilk dolu reçete alınır (ST1-2 incelemesi; §7.1
   "reçete yazılınca geçmiş günler de düşer"). Kural 2'nin `create` istisnasının genel hâlidir: Satışlar'daki "Yeni ürün
   aç" ürünü reçetesiz açar, boş reçete sürüm yazmaz ve ilk sürüm ürün kartından `edit` olarak `before` boş yazılır.

   Örnek: tablo açılmadan önce açılmış ürünün reçetesi 15 Aralık'ta 18 g'dan 20 g kahveye çıkar; tek sürüm yazılır
   (`before` 18 g, `after` 20 g). 5 Aralık satışı kural 2 ile 18 g düşer, 16 Aralık satışı kural 1 ile 20 g. "Bugünkü
   reçete"ye düşmek 1–14 Aralık'ı yeni reçeteyle düşürür, mühürde kalıcı olur ve fark raporunda sahte "fazla" diye görünürdü.
   Formüllü satır (`qty_expr`) satışın ayının ayarıyla (`settingsAt`). Gerekçe: reçete ay ortasında değişirse geçmiş
   günlerin düşüşü değişmesin.

   Kuralın dayanağı (1 Aralık'ta kodla doğrulandı): `recipe_items`'a yazan her yol aynı işlemde sürüm yazar
   (`src/server/actions/products.ts` ürün kartı, `src/server/actions/recipe-requests.ts` onaylanan öneri,
   `src/server/data/product-create.ts` ürün açılışı; `recordRecipeVersion` reçete değişmediyse yazmaz). Sürümsüz değişiklik
   yolu yok: `recipe_items.ingredient_id` `onDelete: "restrict"` ve hammadde silme kullanıldığı reçete varken reddeder
   (`src/server/actions/ingredients.ts`); `product_id`'deki `cascade` yalnız ürün silinince çalışır ve satışı olan ürün
   silinemez (`productDeleteBlocker`). ST1-2 bu listeyi yeniden denetler; reçeteye yeni bir yazma yolu eklenirse sürüm yazması
   şarttır (test 3).

## 6. Başlangıç sayımı: öncesi değişmez

### 6.1 Kural

- Defter şube başına **yöneticinin eylemiyle** açılır: Stok sayımı › Eldeki stok › **Sürekli stoğu başlat**. Seçilebilen
  tek ay şubenin **en son tam sayımıdır** (sayım listesindeki bütün kalemler girilmiş). Daha eski ay seçilemez.
- Önerilen başlangıç (K1): Kasım 2026 ay sonu sayımı, iki şube için ayrı ayrı. Defter `starts_on = 2026-12-01`.
- Şartlar: şubenin kasası `starts_on`'dan itibaren AsilPOS (gün gün ürün satırı var); değilse eylem reddeder ("Satışlar
  gün gün gelmiyor"). Başlangıç sayımı yoksa ya da yarımsa şube açılmaz, ekran bunu söyler.
- Başlangıç ileri alınabilir (yeni sayımla yeniden başlat: eski dönemler mühürlü kalır, yenisi açılır), **geri alınamaz**.
- Sahip "bu ay" ile Aralık içinde ayrı bir sayımı kastettiyse: ilk sürümde Aralık sonu sayımıyla başlatılır; ay içi tarihli
  başlangıç ST1-8'in "ara sayım"ıyla mümkün olur (§18).

### 6.2 Öncesinin değişmediğinin güvencesi

- Defter **rakam üreten tablolara yazmaz**: `stock_counts`, `invoices`, `parasut_bill_lines`, `pos_daily_sales`,
  `waste_entries`, `setting_versions`, `pnl_entries`; motor (`src/lib/calc/engine.ts`) değişmez. Yazdığı yerler yalnız
  şunlardır: kendi üç tablosu (`stock_ledger_periods`, `stock_ledger_moves`, `stock_entries`); ayar ve eşik olarak
  `branch_settings`'in `stok.defter` grubu (kip, ST1-4) ve `stock_thresholds` (asgari seviye bütün şubelerde, ST1-5); işlem
  geçmişi `activity_log`. Bu ikisi de hiçbir ayın rakamına girmez. Mevcut tabloya sütun eklenmez (tek istisna §11.3'ün
  isteğe bağlı `target_qty`'si: yalnız ekleme, sahip isterse). ST1-1'in veritabanı testi bu listeyi denetler: başlat, mühür
  ve mal girişi sonrası rakam üreten tabloların içeriği aynı kalır.
- Defter `starts_on`'dan önceki hiçbir kaydı okumaz (başlangıç sayımının kendisi ve katmanlarının değerlemesi hariç;
  değerleme Stok sayımı'nın bugünkü hesabıdır, yeniden yazılmaz).
- Başlangıçtan önceki tarihli geç fatura deftere girmez (§8.3).
- Her ST1 PR'ının kabulünde `tests/kapali-ay-cipasi.test.ts` **fixture yeniden üretilmeden** geçer; golden testler ve
  `tests/stok-fifo*.test.ts`, `tests/mal-maliyeti.test.ts` değişmez. Ayrıca yeni test: defter açılıp kapatılınca
  `loadModel` çıktısı bit düzeyinde aynı.

### 6.3 Başlangıç katmanları

Başlangıç sayımının açılış katmanları Stok sayımı'nın o ay için şube kipinde ("Yalnız şube") hesapladığı FIFO
katmanlarıdır (`fifoLayersFrom` + karşılanmayan kısım ay sonu fiyatıyla). Böylece defterin açılış değeri şubenin Stok
sayımı tutarına eşittir. "Tümü"nün Gelir-gider'deki değeri bütün faturaların havuzuyla hesaplandığı için şube
değerlerinin toplamından biraz ayrılabilir; fark mutabakat kartında yazılır (§12.2). Katmanlar sayım kesinleşince
(§10.1) dönem satırına yazılır; o ana kadar her okunuşta sayımdan hesaplanır.

## 7. Çıkışlar

### 7.1 Satış

- Kaynak: şubenin `pos_daily_sales` satırları, `starts_on`'dan bugüne. Satır `resolvePosLine` ile ürüne bağlanır (okuma
  anındaki bağla: sonradan yapılan eşleştirme açık dönemde geçmiş günleri de düşer).
- Tüketim = adet × satış günündeki reçete (§5.7). Seçenek satırları (`is_addon`: ekstra shot, şurup, alternatif süt) kendi
  ürünlerinin reçetesiyle.
- Düşmeyenler: HİZMET (`is_service`), eski ürün (`pos_mappings.legacy`), reçetesi boş ürün ve bağlanmamış satır. Son
  ikisi **bekleyen satış** olarak sayılır ve listelenir (Satışlar › eşleştirme ya da reçete yazma; açık dönemde yazılınca
  geçmiş günler de düşer). Eski ürün "bekleyen" sayılmaz (ÜE2 kuralı; Tahmini stok'taki açık kapanır).
- Fire: satış tüketimi × genel fire (`fire`, satışın ayının oranı), Ambalaj kalemlerine `fireExcludesPackaging` açıksa
  yok. Ayrı `fire` hareketi.
- Gün sonu gelmeyen gün: satışı bilinmez; ekran günü sayar ve uyarır ("stok olduğundan fazla görünür"). Gün sonu gelince
  açık dönemde kendiliğinden düşer.

### 7.2 Zayi, ikram, iptal

Tahmini stoğun kuralı aynen: panelden girilen zayi ve ikram, AsilPOS'un ikram, ödenmez ve hazırlanıp iptal edilen
satırları; günün tek kaynağı `panelWasteCounts`. Ürün reçeteden, malzeme girildiği birimin çarpanıyla; fire eklenmez.
Kayıt onay bekliyorsa (geç kayıt isteği) onaylanınca girer.

### 7.3 Online sipariş (yalnız siteye bağlı şube)

Kasadan geçmeyen site siparişleri (`estimateOnlineMonth`; `counter` ve `manual` zaten AsilPOS'ta). Sitenin şube ay
kaydı kapsadığı günlere eşit bölünür. Site bağlantısı yoksa (sitesiz işletme) bu tür hiç oluşmaz.

## 8. Girişler

### 8.1 Fatura (otomatik)

- Kaynak: `parasut_bill_lines` → `invoices` (fatura tarihi `starts_on` ile bugün arasında, `branch_id` = şube) →
  `parasut_product_links`. Süzgeç stok partileriyle aynıdır: kafe dışı kategori (`SEPARATE_CATEGORIES`) girmez, çarpanı
  şüpheli kalem (`suspectFactorLine`) girmez. Sorgu `purchase-lots-query.ts`'in ortak parçalarını kullanır (yeni kopya
  yazılmaz).
- Miktar = kalem miktarı × bağlantı çarpanı; birim maliyet = net tutar ÷ miktar. Aynı faturadaki bedava satır birim
  maliyeti düşürür, iade satırı netleşir (`buildLots`).
- Paraşüt eşitlemesi kalemleri yeniden yazınca açık dönem kendiliğinden yeni hâli okur. Eşitlemeye dokunulmaz.

### 8.2 Bekleyen girişler

Deftere giremeyen ama stokla ilgili olan her şey tek listede (Eldeki stok › **Bekleyenler**; yönetici):

| Durum | Ne zaman | Çözüm (var olan ekran) |
| --- | --- | --- |
| Kalem hammaddeye bağlı değil | Mal alışı / Sarf / Diğer faturasında bağlanmamış ürün (hammadde değil işaretli olmayan) | Paraşüt › Ürün → hammadde bağlantıları |
| Faturanın şubesi seçilmedi | Kalemi hammaddeye bağlı fatura şubesiz ya da "İşletme geneli" | Faturanın şubesi (Faturalar ya da bu listede; Tahmini stok kartıyla aynı alan) |
| Çarpan onayı bekliyor | `ingredient_price_holds` bekleyen | Paraşüt › Fiyat onayı |
| Kalemler okunmadı | E-faturanın kalemleri henüz okunmadı (`ubl_read_at` boş) | Paraşüt › Kalemleri şimdi oku |
| Elle girilmiş fatura | Mal alışı kategorisinde kalemsiz fatura | "Kalemlerini gir": mal girişi faturaya bağlı (§8.4) |
| Bekleyen satış | Bağlanmamış ya da reçetesiz ürün satışı | Satışlar › eşleştirme, ürün reçetesi |

Her satır çözülünce açık dönemde kendi gününe girer. Listede yalnız açık dönemi ilgilendirenler görünür.

### 8.3 Geç gelen fatura ve başlangıç öncesi

- Fatura tarihi **mühürlü bir dönemdeyse**: deftere girmez; mal o dönemin sayımında zaten sayılmıştır. Bekleyenlerde
  bilgi satırı: "Kasım dönemine ait geç fatura: sayıma dahil sayıldı". (Dönemsel FIFO'nun değeri ayrıca değişebilir:
  STOK-DEGERLEME §5 "Kapanmış aylar"; o hesap aynen kalır.)
- Başlangıçtan önceki tarihli fatura hiç okunmaz.
- Faturanın şubesi sonradan değişirse açık dönemde eski şubeden çıkar, yenisine girer.

### 8.4 Elle girilmiş fatura ile çift sayım

Mal girişi bir faturaya bağlanabilir (`stock_entries.invoice_id`). Aynı faturanın Paraşüt kalemleri sonradan gelirse
(fatura Paraşüt'e bağlandı) kalemler esas olur, bağlı mal girişleri yok sayılır ve listede "faturanın kalemleri geldi"
diye işaretlenir. Bağlanmamış mal girişi ile aynı malın faturası ayrı ayrı girerse çift sayılır: bu yüzden Mal girişi
formu aynı gün + aynı malzemede şubeye girmiş fatura kalemi varsa uyarır.

## 9. Faturasız şube ve mal girişi

### 9.1 Kip

Şube ayarı `stok.defter.kip`:

- **Faturalı** (önerilen Tuzla): girişler faturadan; eksi bakiye kırmızı ("faturası gelmemiş olabilir"), Bekleyenler
  vurgulanır.
- **Faturasız** (önerilen Marina ve dışarıya satılan işletme): girişler mal girişi ve transferden; eksi bakiye gri
  ("giriş kaydı yok"), azalan stok uyarısı yalnız girişi kaydedilmiş ya da son sayımdan beri yeterli olan kalemde
  çıkar. Faturası şubeye seçilmiş fatura yine girer.

Kip yalnız uyarıları ve fark raporunun dilini değiştirir; hesap aynıdır.

### 9.2 Mal girişi

- **Panel** (ST1-4): Stok › Mal girişi; telefona uygun tek form: malzeme (aranabilir seçici, `ingredient-combobox`),
  miktar ve birim (sayım birimi önerilir), isteğe bağlı tutar (KDV hariç) ve tedarikçi, not, gün (bugün; yönetici
  geçmiş günü açık dönem içinde seçebilir). Birden çok satır tek kayıtta. Personel girebilir, tutarı görmez ve yazamaz.
- **Kasa ve Uzaktan** ([İkisi], kasa deposunda ayrı PR, sahibin onayıyla): panelde yeni imzalı uç
  `POST /api/panel/pos/stok/giris` (şubenin kasa anahtarı; başka şube 409; `client_key` ile tekrar güvenli; gövde sınırı
  ve dakika sınırı var olan uçlarla aynı) ve malzeme listesi `GET /api/panel/pos/stok/malzemeler` (yalnız ad, birim,
  sayım birimi; fiyat yok). Eski kasa bu uçları çağırmaz; hiçbir eski alan değişmez.
- Tutar girilmezse maliyet son alış fiyatıdır, hareket "tahmini maliyet" işaretlidir.
- Silme yok, **iptal** var (yönetici, nedenle); işlem geçmişine düşer.

### 9.3 Transfer

Stok › Transfer: çıkan şube, giren şube, malzeme(ler), miktar. Çıkan şubenin FIFO katmanlarından aynı maliyetle giren
şubeye geçer. Neden önemli: Marina'nın malı Tuzla'nın faturasıyla geliyorsa transfer girilmezse sayımda **Tuzla kaçak,
Marina fazla** görünür. İkisi de açık dönemdeyse transfer iki defteri aynı anda değiştirir; biri mühürlüyse reddedilir.
Gönderen şubenin o günü sonradan mühürlenirse alıcı şube maliyeti mühürde saklanan çıkıştan (`stock_ledger_moves`) okur
(ST1-6 dilim 2a). Gönderen şube durdurulup yeniden başlatıldıysa durdurulan dönemin saklanan kaydı yoktur: o transfer tahmini
fiyatla kalır ve alıcı şubenin o dönemi mühürlenmez (`bekliyor`). Engel yalnız o eski transfer iptal edilince kalkar; aynı
malı bugünün tarihiyle yeniden girmek engeli kaldırmaz (eski transfer yerinde durur).

Alıcı gönderenden ÖNCE mühürlenirse (bağımsız inceleme, 5 Aralık 2026): alıcının mührü gönderenin açık yürüyüşünü alıcının
kesimine kadar okur (kesimden sonraki giriş gönderenin yetmeyen çıkışını geriye dönük değerlemesin; her zaman, gönderenin
sayım durumuna bakmadan: §18 madde 4) ve gönderenin kendi gelen transferini, varsa, saklı kayıttan okur (dilim 2a). Yine de gönderen sonra mühürlenince sakladığı çıkış alıcının dondurduğu
girişten farklı çıkabilir: iki mühür arasında gönderenin dönemine geç fatura ya da düzeltme girerse, gönderenin çıkışı
alıcıdan aynı dönemde gelmiş transferin katmanından düşüyorsa (alıcının mührü o katmanı tahmini fiyatla görür), ya da
gönderenin kapanış ayı alıcınınkinden sonraysa (gönderenin sayımı eksik, dönemi uzun). Sonuncusu ikinci bağımsız incelemenin
E4 deneyi: alıcının kesimi toplamı yalnız iki şubenin kapanış ayları aynıysa korur; gönderen kendi kesimine kadar okur ve iki
kesim arasındaki giriş gönderenin yetmeyen çıkışını yine değerler (Tuzla'nın Aralık sayımı eksik, dönemi Aralık–Ocak;
Marina'nın dönemi Aralık; 15 Aralık Tuzla → Marina 1 KG, Tuzla'da 0,2 KG; 1 Ocak Tuzla'ya 2 KG @ 3 TL/gr: Marina'nın saklı
girişi 400 TL, Tuzla'nın saklı çıkışı 2480 TL, 2080 TL fark; kesimsiz okuma burada tutardı). **Karar (dördüncü ön koşul,
§18):** gönderen, alıcıdan sonra mühürlenirken alıcının saklı girişi varsa çıkışını o donmuş değere sabitler; kendi FIFO
değeriyle farkı ayrı bir "transfer değerleme farkı" satırı olarak saklar (toplam iki şubede korunur, fark görünür kalır;
mühürlü dönem değişmez). Bu karar üç durumu da kapsar. **Yapıldı** (nasıl yapıldığı §18 madde 4; düğme ve kendiliğinden mühür
dilim 6-2'de geldi). Fark satırı şu durumlarda doğar (tam liste): zincir; iki mühür arasında gönderenin dönemine geç
kayıt (fatura, mal girişi, düzeltme, gün sonu); gönderenin dönemi alıcınınkinden uzun (o ayın sayımı eksik ya da alıcının
mühründen sonra silindi; E4 burada 2080 TL fark satırıdır); tahmini fiyatla dondurulan giriş (alıcının kesiminde yetmeyen parça
ay sonu fiyatıyla göründü, gönderen sonra gerçek maliyetle yürür). Fark eksi ya da artı olabilir (gönderenin FIFO değeri
alıcının dondurduğundan küçükse artı). İki şubede çıkış + giriş = 0; istisnalar: malzeme bir şubede izlenmiyor ya da yeniden
sayılmalıysa o satır saklanmaz; miktarı tutmayan eş (uygulama yollarından oluşmaz, sunucu uyarı günlüğü yazar) ve yuvarlama
düzeyindeki fark sabitlenmez.

Alıcının mührünün gönderenin açık yürüyüşünü okuyacağı kesim seçilmez (ilk uygulamada gönderenin dönemi o ayda kapanmayacaksa
bugüne kadar okunuyordu; bağımsız inceleme, 5 Aralık 2026, kaldırıldı): seçim mührün sonucunu düğmeye basılan güne ve karşı
şubenin o anki sayım durumuna bağlıyordu. İnceleme deneyi: 15 Aralık Tuzla → Marina 1 KG, Tuzla'da 0,2 KG; Tuzla'nın Aralık
sayımı eksik; 2 Ocak Tuzla'ya 2 KG @ 3 TL/gr; 3 Ocak Marina elle mühürlenir; 4 Ocak Tuzla'nın sayımı tamamlanır ve Tuzla
mühürlenir. Seçimli kuralda Marina'nın Aralık mührüne Tuzla'nın Ocak fiyatı girer (saklı giriş 2480 TL; Tuzla'da +2080 TL
transfer farkı); her zaman kesimle 400 / −400, fark satırı yok. "Bugüne kadar" okuma uzun dönemin de yalnız bir kısmını görür.
İki şubenin toplamı iki kuralda da sabitlemeyle korunur; kalan her sapma gönderenin mühründe fark satırında görünür.

### 9.4 Düzeltme

Yönetici, nedeni zorunlu (bozuldu, kayıt hatası, sayım düzeltmesi). Eksi düzeltme FIFO ile, artı düzeltme son alış
fiyatıyla. Düzeltme sayım değildir: dönemi kapatmaz.

### 9.5 Girişin yokluğu

Satış düşüşü girişten bağımsızdır: giriş girilmese de reçeteye göre tüketim doğrudur. Sonraki sayımda faturasız şubenin
farkı "kaydedilmemiş giriş + kayıp" birlikte olur; rapor bunu açıkça söyler ve güvenilir rakam olarak **reçeteye göre
tüketimi** ve **gerçek kullanımı** (başlangıç + kayıtlı girişler − sayılan) ayrı yazar (§10.3).

## 10. Sonraki sayım

### 10.1 Sayımın kesinleşmesi ve mühür

- Dönemi kapatan sayım şubenin bir sonraki tam ay sonu sayımıdır. Sayım girildikçe fark raporu **geçici** olarak görünür
  (yönetici).
- Sayım **kesinleşir**: ertesi ayın 11'i 05:00'te (personelin düzeltme penceresi kapanır), ay Dönem kapanışı ile kapanırsa
  ya da yönetici **Dönemi mühürle** derse (hangisi önce). Günlük iş mühürler: dönemin hareketlerini
  `stock_ledger_moves`'a, özeti `summary`'ye yazar, sonraki dönemi açar (açılış katmanları §10.2). Tek işlemde, iki kez
  çalışırsa ikinci bir şey yazmaz.
- Mühürden sonra sayım (yönetici) değişirse ekran "Sayım mühürden sonra değişti" der; **Yeniden mühürle** yalnız şubenin
  son mühürlü dönemi için ve ay Dönem kapanışı'nda değilse açıktır (sonraki açık dönem yeniden açılır).

### 10.2 Fark ve yeni başlangıç

- Kalem başına: beklenen (dönem sonundaki defter bakiyesi) ve sayılan (kendi biriminde) → fark = sayılan − beklenen.
- Değer: eksi fark (kaçak) defterin sıradaki çıkacak katmanlarıyla (FIFO, en eski), artı fark (fazla) son alış fiyatıyla.
- Yeni dönem sayımın kendi FIFO katmanlarıyla açılır (§6.3 ile aynı): sayım her zaman çıpadır. Defterin farkla düzeltilmiş
  kapanış değeri ile yeni açılış değeri arasındaki küçük ayrım (katman seçimi farkı) dönem özetinde "değerleme farkı"
  satırıdır, gizlenmez.

### 10.3 Fark raporu

Raporlar › **Stok farkı** (Kaçak raporunun bütün şubelere genişlemiş hâli; K10'a dek ikisi yan yana):

- Başlıkta kaçak (−), fazla (+), net TL; en çok kaçan ve fazla çıkan 10 kalem; bütün kalemler.
- Kalem satırı: başlangıç, girişler (fatura, mal girişi, transfer), çıkışlar (satış, fire, online, zayi, ikram, iptal),
  beklenen, sayılan, fark, TL, farkın tüketime oranı.
- Faturasız kip: "Kaydedilmemiş giriş ve kayıp birlikte" notu; gerçek kullanım ile reçeteye göre tüketim yan yana.
- "Olduğundan büyük görünebilir" uyarıları: gün sonu gelmeyen gün, bekleyen satış, bekleyen giriş, eksiyle kapanan kalem.
- Yalnız yönetici; şubeye kilitli personel ve personel rolü görmez.

## 11. Ekranlar

Menüye yeni satır eklenmez: Stok sayımı'nın başlığına **Eldeki stok** ve **Stok farkı** sekmeleri, Raporlar'a Stok farkı
gelir. Tahmini stok düğmesi K10'dan sonra Eldeki stok'a yönlenir.

### 11.1 Şube stok listesi (Eldeki stok)

- Seçili şubenin (Tümü'de şubeler toplamı ve şube sütunları) her malzemesi: eldeki miktar (sayım biriminde), değer
  (yönetici), son hareket (gün ve tür), kaç gün yeter (14 günün ortalaması; Tahmini stok'un kuralı), asgari seviye, durum
  rozeti (azaldı, eksi, bekleyen girişi var, yeniden sayılmalı).
- Süzgeçler: sayım grubu, yalnız azalanlar, yalnız eksiler, arama. Telefonda iki satırlı kart.
- Başlık: dönem ("Kasım sayımından beri · 1 Aralık – bugün"), son gün sonu, Bekleyenler sayısı.
- Defter açılmamış şubede: **Sürekli stoğu başlat** kartı (§6.1) ya da neden açılamadığı.
- Personelin görünümü (K9): aynı liste miktarsız ve "kaç gün"süz; her satırda yalnız durum rozeti (yeterli / azaldı /
  bitti) ve asgari seviye. Kaç gün yeter de miktardan geri hesaplanabildiği için gösterilmez. Liste sunucuda süzülür:
  personelin isteğine miktar hiç gitmez.

### 11.2 Malzeme hareket geçmişi

Satıra dokununca: gün gün hareketler ve yürüyen bakiye; her hareketin kaynağına bağlantı (fatura, gün sonu, zayi kaydı,
mal girişi); yönetici için FIFO katmanları (kalan miktar, birim maliyet, kaynak) ve satışların FIFO maliyeti. Mühürlü
dönemler seçiciden.

### 11.3 Azalan stok uyarısı ve asgari seviye

- `stock_thresholds` bütün şubelerde: asgari seviye malzeme + şube başına, sayım biriminde girilir. Öneri düğmesi Tahmini
  stok'taki gibi (günlük kullanım × (tedarik süresi + 1)); kendiliğinden yazılmaz.
- Uyarı: eldeki ≤ asgari. Bugün ve Genel bakış'taki kart (`stock-alert-card.tsx`) şubeye göre genişler; Tümü'de şubeler
  ayrı satır. Sabah e-postasına ve zile tek satır (açılabilir ayar). Personel uyarıyı (malzeme adı ve "azaldı / bitti")
  görür; miktarı ve TL'yi görmez (K9).
- İsteğe bağlı `target_qty` (hedef seviye): yalnız "ne kadar eksik" sütunu; sipariş metni yok (mal siparişi 26 Ekim'de
  sahibin isteğiyle kaldırıldı; geri getirmek sahibin kararı).

### 11.4 Sayım farkı

§10.3. Ayrıca Stok sayımı ekranında sayım **kaydedildikten sonra** yöneticiye "Beklenenle karşılaştır" bağlantısı;
sayım formunda beklenen miktar hiç yazmaz (K9).

### 11.5 Bekleyenler, mal girişi, transfer

§8.2, §9.2, §9.3. Bekleyenler sayısı yöneticinin zilinde.

### 11.6 Roller ve görünürlük

| | Yönetici | Personel | Şubeye kilitli personel |
| --- | --- | --- | --- |
| Eldeki miktar, kaç gün yeter (beklenen; K9) | ✓ | – | – |
| Durum rozeti (yeterli / azaldı / bitti), asgari seviye | ✓ | ✓ | yalnız kendi şubesi |
| Değer, katman, birim maliyet, TL fark | ✓ | – | – |
| Mal girişi | ✓ (tutarla) | ✓ (tutarsız) | yalnız kendi şubesi |
| Transfer, düzeltme, başlat, mühürle | ✓ | – | – |
| Stok farkı raporu | ✓ | – | – |

Her yazma işlem geçmişine düşer (`activity_log`). Personel sızıntı denetimi (`scripts/personel-sizinti.ts`) yeni
sayfaları da tarar.

## 12. Gelir-gider ile ilişki

### 12.1 Değişmeyen

Gelir-gider'in mal maliyeti bugünkü yöntemle kalır: "Tümü"de açılış + alınan − FIFO sayım, şube görünümünde reçeteye
göre. Defter Gelir-gider'e, Stok sayımı tutarına, Satışlar'ın reçete maliyetine, Tutarlılık'a ve muhasebe paketine
yazmaz, onları değiştirmez. Kapalı aylar ve kapalı ay çıpası aynen kalır.

Neden: sayımlı ayda "açılış + alınan − sayım" zaten gerçek mal maliyetidir; defter bunu **bölerek açıklar** (reçeteye göre
FIFO maliyet + fire + zayi / ikram + sayım farkı) ama daha doğru bir toplam vermez. Defterin girdisi (yalnız bağlı
kalemler ve şubeye seçilmiş faturalar) Gelir-gider'in alınan malından (fatura kategorisi) dardır; ikisini eşitlemeye
çalışmak kapalı ayları değiştirmeden mümkün değildir.

### 12.2 Mutabakat kartı

Eldeki stok › dönem özetinde (yönetici): defterin dönem maliyeti ile Gelir-gider'in aynı ayın mal maliyeti yan yana ve
farkın bilinen nedenleri: şubesi seçilmemiş ya da kalemsiz faturalar, mal alışı sayılmayan kategori, su ve buz, listede
olmayanlar (`stock_extras`), elle yazılmış devir, değerleme farkı (§10.2), Tümü ile şube havuzu farkı (§6.3).

### 12.3 Değişecekse (öneri değil, seçenek: ST1-9)

Şube görünümünde mal maliyetini "bugünün fiyatıyla reçete" yerine defterin FIFO maliyetinden okumak bir hesap kuralı
değişikliğidir. Yalnız EX1 ilkesiyle yapılır:

1. EX1 PR 8'in ay bazlı **hesap kuralı sürümü** (`hesapSurumu`) altyapısı birleşmiş olmalı.
2. Yeni sürüm yalnız **açık en eski aydan** "şu aydan itibaren" girilir; kapalı aya dokunan giriş `closedMonthIn` ile
   reddedilir.
3. Önce ölçüm: EX1 ölçüm betiğine salt okur bir bölüm (ay × şube: bugünkü şube mal maliyeti ile defterin maliyeti).
4. Sahibe rakamla sorulur; onaysız açılmaz. Geri alma: açık ayda sürüm kaldırılır.
5. Kod PR'ı birleşince hiçbir rakam değişmez; kapalı ay çıpası fixture'ı yeniden üretilmeden geçer.

## 13. Dışarıya satış (sitesiz, faturasız işletme)

Sahibin kararı (1 Aralık 09:50): bağımsız işletmeye ayrı panel ve veritabanı; franchise L'Affogato panelinde şube.

- Defter şube kavramına bağlıdır, site ve Paraşüt'e bağlı değildir. Paraşüt bağlı değilse fatura girişi hiç oluşmaz;
  işletme **faturasız kip**le (§9.1) başlar, girişler mal girişi ve transferle.
- Online hareketi yalnız siteye bağlı şubede (`siteBagli`); sitesiz işletmede ekranda site sözü geçmez (Ş-E9 ölçütü).
- Metinlerde işletmeye özel ad yok; şube adları kütükten. Asgari seviye, kaç gün, fark raporu her işletmede aynı.
- Franchise şubesi ("satılan şube", Ş-E8): yalnız kendi şubesinin defterini görür (şubeye kilitli kapsam).
- Kasa uçları (§9.2) şube anahtarıyla çalıştığı için çok işletmeli kurulumda da aynıdır.

## 14. Uyumluluk

- **Kasa (AsilPOS), Uzaktan, site:** ST1-1…3 ve 5…7 hiçbir sözleşmeye dokunmaz. ST1-4'ün iki ucu yalnız eklemedir; eski
  kasa çağırmaz. Kasanın gün sonu, menü ve geçiş sözleşmeleri değişmez. Site `/api/mobile/v1` etkilenmez.
- **Eski ekranlar:** Stok sayımı, Tahmini stok, Kaçak raporu, Tutarlılık K10'a dek aynen çalışır.
- **Göçler:** yalnız yeni tablo ve dizin; geri dönüşte eski sürüm yeni tabloları görmez, hiçbir şey kırılmaz.

## 15. Performans

- Açık dönem okuması şube başına: satış satırları (yaklaşık 100 ürün × 31 gün), zayi ve ikram, dönemin fatura kalemleri,
  reçeteler ve reçete geçmişi, mal girişleri: 6–7 sorgu, birkaç bin satır; FIFO yürüyüşü bellekte doğrusal. İstek başına
  bellekli (React `cache`); Bugün kartı yalnız eşiği olan malzemeleri hesaplar.
- Dizinler: var olanlar yeterli (`pos_daily_sales` gün + şube, `waste_entries_date_idx`, `invoices_branch_idx`). Ölçümde
  fatura kalemlerinin fatura ile birleşimi yavaşsa `parasut_bill_lines(invoice_id)` dizini (yalnız ekleme).
- Hedef: Eldeki stok sunucu süresi 300 ms altı (canlı kopyada ölçülür, `lm_yedek_prova`). Aşarsa açık dönemin günlük iş
  tarafından saklanan ara özeti (önbellek tablosu) eklenir; ilk sürümde yok.
- Mühür ayda bir, şube başına birkaç bin satır; günlük işte tek işlem.

## 16. Test stratejisi

**Saf (yeni `tests/stok-defteri.test.ts`):**

1. FIFO: tek parti, iki partiye yayılan çıkış, aynı gün giriş önce, eksi bakiye ve sonraki girişin kapatması (değer girişin
   birim maliyetine döner), iade en yeni partiden.
2. Birimler: sayım çarpanı, bağlantı çarpanı, zayi çarpanı, mal girişi birimi; birim ailesi değişince "yeniden sayılmalı".
3. Satış: reçete × adet, formüllü satır ayın ayarıyla, satış günündeki reçete (§5.7'nin üç kuralı ayrı ayrı: satıştan
   önce sürüm var; **tek sürüm, o da satıştan sonra** → `before` düşer, bugünkü reçete düşmez; ilk sürüm `create` ve
   satıştan sonra → `after`; hiç sürüm yok → bugünkü reçete), seçenek
   satırı, HİZMET ve eski ürün düşmez, bağlanmamış ve reçetesiz bekleyen sayılır, genel fire ve Ambalaj istisnası.
4. Zayi / ikram / iptal tek kaynak kuralı (`panelWasteCounts` testleriyle aynı örnekler).
5. Başlangıç: başlangıçtan önceki satış, fatura ve zayi okunmaz; geç fatura mühürlü döneme girmez; başlangıç geri
   alınamaz.
6. Mühür: hareketlerin toplamı = kapanış − açılış (her malzemede); mühürden sonra kaynak değişince mühürlü dönem aynı;
   iki kez mühür tek yazar.
7. Fark: kaçak FIFO ile, fazla son alış fiyatıyla; yeni dönem sayımın katmanlarıyla; değerleme farkı satırı.
8. Faturasız kip: girişsiz dönemde satış düşüşü aynı, fark raporunun dili.
9. Transfer: iki şubenin toplam miktar ve değeri değişmez.
10. **Çapraz denetim:** Marina'da aynı girdilerle defterin miktarı Tahmini stok'un miktarına eşit (fark yalnız tanımlı
    ayrımlar: eski ürün, reçete geçmişi). Bu test K10 kararının dayanağıdır.

**Veritabanı (`tests/stok-defteri-db.test.ts`):** başlat eylemi ve şartları; şube ayrımı (Tuzla'nın faturası Marina'ya
girmez); faturanın şubesi değişince açık dönem; `stock_entries` `client_key` tekrarı; iptal; mühür işinin tek işlem ve
tekrar güvenliği; kasa uçlarının imza, başka şube 409, sınırlar.

**Güvenlik:** `tests/sayim-guvenlik.test.ts` ve `scripts/personel-sizinti.ts` yeni sayfalarda personele TL, katman,
tutar gitmediğini; şubeye kilitli personelin başka şubeyi göremediğini; **personelin Eldeki stok ve uyarı yanıtında miktar
ve "kaç gün" alanı olmadığını** denetler (K9). Sayım formunda beklenen miktar yok.

**Korunanlar:** `tests/kapali-ay-cipasi.test.ts` (fixture yeniden üretilmeden), golden, `tests/stok-fifo*.test.ts`,
`tests/stok-tahmini*.test.ts`, `tests/kacak.test.ts`, `tests/mal-maliyeti.test.ts` her PR'da değişmeden geçer.

**E2E (CI):** Eldeki stok, hareket geçmişi, mal girişi (telefon genişliği), Stok farkı; sitesiz şubede site sözü yok.

## 17. Geri alma

- Her PR tek başına geri alınabilir (revert). Gelir-gider ve var olan tablolar değişmediği için geri almak rakam değiştirmez.
- Şube düzeyinde kapatma: yönetici **Sürekli stoğu durdur** (şubenin açık dönemini kapatır, mühürlü dönemler okunur kalır;
  ekranlar "durduruldu" der). Yeniden başlatma yalnız yeni bir sayımla.
- Göçler yalnız ekleme; tabloların kaldırılması ayrı temizlik PR'ıdır (veri silme sahibin onayıyla).
- Kasa uçları kaldırılırsa kasa eski davranışa döner (mal girişi düğmesi uç 404'te gizlenir; kasa PR'ının kabulü).

## 18. Aşamalı PR planı

| PR | Kapsam | Boyut | Bağımlılık | Kabul |
| --- | --- | --- | --- | --- |
| ST1-0 | Bu tasarım belgesi | S | – | Belge testleri; kod yok |
| ST1-1 | **Defter ve başlangıç**: saf çekirdek `src/lib/stok-defteri/` (katman, hareket, FIFO yürüyüşü, birim), göç `stock_ledger_periods` + `stock_ledger_moves`, Sürekli stoğu başlat / durdur, Eldeki stok (yalnız başlangıç bakiyesi) | M | EX1 PR 2 (ölçüm; #258, birleşti) | Başlangıç yalnız son tam sayım; öncesine yazma yok; açılış değeri = şubenin Stok sayımı tutarı; çıpa ve golden değişmeden |
| ST1-2 | **Satış düşüşü**: satış × satış günündeki reçete, fire, zayi / ikram / iptal, online; bekleyen satış | M | ST1-1 | Saf testler 1–4 (§5.7'nin üç reçete kuralı dahil); `recipe_items`'a yazan yolların hepsinin sürüm yazdığı yeniden denetlenmiş; Marina çapraz denetimi (test 10) |
| ST1-3 | **Fatura girişi**: kalem → parti, iade, şubesi değişen fatura, geç fatura kuralı, Bekleyenler | M | ST1-2 | Partiler stok değerlemesiyle aynı süzgeç (ortak SQL); bekleyen türlerinin her biri testli |
| ST1-4 | **Faturasız giriş**: `stock_entries`, Mal girişi (panel, telefon), Transfer, Düzeltme, kip ayarı, elle faturaya bağlama; kasa uçları (panel tarafı) | M | ST1-3 | Tekrar güvenli; personel tutar yazamaz; transfer toplamı korur; uçlar imzalı ve yalnız ekleme |
| ST1-4k | **Kasada yapıldı; Uzaktan'da yok.** Kasa ve Uzaktan'da Mal girişi ekranı ([İkisi], kasa deposu) | M | ST1-4, sahip onayı | Eski panelle sessiz gizlenir; kasa CI |
| ST1-5 | **Ekranlar ve uyarılar**: Eldeki stok tam liste, hareket geçmişi, asgari seviye bütün şubelerde, Bugün / Genel bakış kartı, zil ve sabah e-postası | M | ST1-3 (ST1-4 ile paralel olabilir) | Roller tablosu (§11.6) testli; personelin yanıtında miktar ve "kaç gün" yok (K9); telefon e2e |
| ST1-6 | **Sayım farkı ve mühür**: kesinleşme, günlük işte mühür, yeniden mühürle, Stok farkı raporu, mutabakat kartı | L | ST1-5 | Saf testler 6–7; mühür tek işlem ve tekrar güvenli; kör sayım |
| ST1-6b | Tahmini stok ve Kaçak raporu defteri okur (paralel ay sonrası) | S | ST1-6, Aralık 2026 sonu sayımı, ana oturumun karşılaştırması | İki rapor Aralık'ta aynı ya da farklar açıklanmış |
| ST1-7 | **Yapıldı (0.53.0; aşağıda).** **Asistan**: salt okur araçlar ("stok ne durumda", "X'ten ne kadar kaldı", bekleyenler); AS1 kataloğuna onaylı "mal girişi" işlemi | S–M | ST1-5; işlem kısmı AS1 altyapısı | Yetki kullanıcınınki; personele TL yok |
| ST1-8 | (öneri) **Ara sayım**: tarihli, kısmi sayım (birkaç kritik kalem); dönemi kapatmaz, o kalemin farkını yazar ve yeni katman tabanı olur; ay içi başlangıç | M | ST1-6 | Ay sonu sayımı ve Stok sayımı tutarı değişmez |
| ST1-9 | (seçenek) Şube görünümünde mal maliyeti defterden, hesap kuralı sürümüyle | M | EX1 PR 8, ölçüm, sahip onayı | §12.3 |

**ST1-7 (0.53.0, 5 Aralık 2026).** Üç salt okur araç (`stok_durumu`, `stok_donemi`, `stok_hareketleri`;
`src/server/ai/assistant/stok-tools.ts`) Eldeki stok'un `loadLedgerView`'unu ve Mal girişi'nin `loadRecentEntries`'ini okur;
görünüm kuralı sayfalarla tek işlevde (`src/lib/stok-defteri/gorunum.ts`). Onaylı `mal_girisi_ekle` AS1 altyapısıyla
(önizleme, tek kullanımlık onay, `addStockEntries`; AS1-3'e gerek olmadı). Kararlar (planın açık bıraktıkları, temkinli seçim):
- Müdür ve personel asistanda da Eldeki stok'un personel görünümünü alır (yalnız biten / azalan malzemenin adı ve durumu; K9):
  "yetkiye göre değer" yerine hiç rakam yok. Dönem ve mühür bilgisi yalnız yöneticiye.
- Panel asistanının ucu yalnız yöneticiye açık kaldı (asistan planı: müdür sonraki dalga); araçlar rolü yine oturumdan okur
  ve müdür / personel kuralını uygular (matris testli).
- Şubesi kilitsiz personelin "kendi şubesi" ekranda seçili şubedir; başka şube adı verirse ret (ekrandan sıkı).
- Yöneticide "Tümü" ya da online kanal seçiliyse asistan şubeyi sorar; iki şube hiçbir yanıtta birleştirilmez.
- `stok_donemi` mühür durumunu (`seal: true`) yalnız yöneticinin açık dönem sorusunda ister (aşağıdaki "yalnız bu sayfada"
  kuralının tek istisnası).
- Mal girişi kartı: tek malzeme, tutarsız, yalnız `giris`, faturaya bağlamasız; geri alma ekrandan (İptal, yönetici, nedenle).
  Mühürlü güne kart açılmaz; onayda eylem mührü kilidin içinde yeniden denetler. Kayıt `source = 'asistan'`.
- Kayıt notu, iptal nedeni, kişi adları ve mühürleyenin adı modele gönderilmez.

**ST1-6'nın dilimleri (5 Aralık 2026).** Her biri ayrı PR, ayrı birleşebilir; hepsi Aralık 2026 sonu sayımının kesinleştiği
11 Ocak 2027'den önce (dilim 2 tercihen 11 Aralık'tan önce: ilk dönemin açılışı o gün donar).

| Dilim | Kapsam | Boyut | Bağımlılık | Göç | Bağımsız inceleme |
| --- | --- | --- | --- | --- | --- |
| 6-1 | Kesinleşme kuralı; mühür çekirdeği (sayım farkı, özet, yeni açılış); mühür ve açılış dondurma (tek işlem, tekrar güvenli); `sealStockLedger` eylemi (düğmesiz); testler | M | ST1-5 | Yok | Evet (stok değeri) |
| 6-2 | **Yapıldı (0.51.0; aşağıda).** Günlük işte kesinleşme adımı (açılışı dondur + mühür, şube başına, `otomatik`; iş sağlığı satırı); Eldeki stok'ta **Dönemi mühürle** düğmesi ve onay penceresi; mühürlü dönemin notu | S–M | 6-1 | Yok | Evet (kendiliğinden yazım) |
| 6-3a | **Yapıldı (0.54.0; aşağıda).** Koruma: mühürlü dönemi koruyan tetik (`stock_ledger_moves` yalnız ekleme, mühürlü satırın özeti ve sonraki dönemin açılışı yalnız yeniden mühür geçişiyle), boş `stock_ledger_reseals`; sayım yazımının mühürle yarışı (paylaşımlı kilit, mührün sayım damgası); açılışın değer denetimi; açık soru 1; Stok sayımı uyarısı. Para hesabı yok | S–M | 6-1 | Evet (tetik, yalnız ekleme) | Evet (kilit, göç) |
| 6-3b | **Yapıldı (0.55.0; aşağıda).** **Yeniden mühürle** ve "Sayım mühürden sonra değişti" kartı (§10.1); mührün girdi fotoğrafı (göç 0122); 6-3a'dan kalan sıkılaştırmalar | M | 6-3a | Evet (tetik, fotoğraf) | Evet (stok değeri) |
| 6-4 | Raporlar › **Stok farkı** (§10.3; mühürlü dönem özetten, açık dönem geçici) ve Stok sayımı'nda "Beklenenle karşılaştır" (§11.4); personel sızıntı taraması | M | 6-1 (6-2 ile paralel) | Yok | Evet (K9, roller) |
| 6-5 | **Mutabakat kartı** (§12.2) ve mühürlü dönem seçicisi, kayıttan hareket geçmişi (§11.2) | M | 6-4 | Yok | Evet (Gelir-gider okunur) |
| 6-6 | Geç faturanın mühürlü döneme göre bilgi satırı (§8.3) | S | 6-1 | Yok | Evet |

**Dilim 2'nin kendiliğinden mühür adımı ve Dönemi mühürle düğmesi şu dördü olmadan yayına çıkmaz** (aynı PR'da ya da önce;
bağımsız inceleme, 5 Aralık 2026; dördüncüsü dilim 2a'nın bağımsız incelemesinden). Beşinci madde kasa deposunun işidir,
panelin yayınını durdurmaz ama dilim 2b'den önce yapılır:

1. **Gelen transferin maliyeti karşı şubenin saklanan kaydından okunur** (§9.3): gönderen şubenin o günü mühürlüyse eş
   çıkışın değeri `stock_ledger_moves`'tan; o zaman dilim 1'in koruması mühürlü gün için kalkar. Durdurulmuş dönemin
   saklanan kaydı yoktur: gönderen şube durdurulup yeniden başlatıldıysa maliyeti kayıttan okumak orayı çözmez, dilim 1'in
   koruması (mühür `bekliyor`) o durumda kalır; ya da durdurulan dönemin çıkışları da saklanır. Karar dilim 2'de.
   **Yapıldı (dilim 2a):** okuyucu (`loadLedger`) önce gönderenin saklı çıkışını (`loadSealedTransferOuts`), yoksa güncel
   döneminin yürüyüşünü okur; mühür aynı okuyucudan geçer (Eldeki stok = mühür özeti = saklanan satırlar). **Karar:**
   durdurulup yeniden başlatılan gönderende dilim 1'in koruması aynen kalır (durdurulan dönemin çıkışları saklanmaz);
   gönderenin günü mühürlü ama çıkış saklı kayıtta yoksa ve malzeme o dönemde izleniyorduysa da bekler (mühürden sonra
   yazılmış satır; yazım yolları artık reddeder).
2. **Tarihi şubenin mühürlü dönemi içinde olan mal girişi, düzeltme, transfer ve iptal yazımı reddedilir.** Karar: mühürlü
   dönem donmuştur. Bugün ekran "kaydedildi" diyor ama kayıt hiçbir döneme girmiyor. Ret iletisi (5 Aralık 2026, iki bağımsız
   inceleme; §8.3 ve §10.2 ile tutarlı; yeni dönemin açılışı o dönemin sayımıdır, önceki "düzeltme bugünün tarihiyle girilir"
   çift sayıma götürüyordu; ikinci incelemeye göre "sayıldıysa yeniden girme, sayımdan sonra geldiyse bugünle gir" de yalnız
   gelen mala uyuyordu: çıkan malda kişi "sayılmadı, bugünle gir" diye okuyup yeni döneme sahte çıkış girer, ertesi sayımda
   sahte kazanç çıkardı):
   - **Giriş ve düzeltme** (iki yön tek metin): o döneme kayıt yazılmaz; o dönemin sayımı o günkü hareketi zaten içerir (gelen
     mal sayıldı, çıkan mal sayımda yoktu), yeniden girilmez; hareket sayımdan sonra olduysa bugünün tarihiyle girilir.
   - **Transfer:** ileti hangi şubenin döneminin mühürlü olduğunu söyler (ikisi de olabilir). Mühürlü şubenin sayımı bu
     hareketi zaten içerir, o şubeye kayıt girilmez; öbür şube mühürlü değilse hareket orada aynı günün tarihiyle tek taraflı
     girilir: mal o şubeye geldiyse mal girişi, o şubeden çıktıysa eksi düzeltme. İkisi de mühürlüyse hiçbir şubeye kayıt
     girilmez.
   - **İptal:** o dönemin sayım farkı kaydı zaten içerir, yeni döneme düzeltme girilmez.
   İletiler sade ve kısa; tarih, şube ve dönemin aralığı dışında rakam yok (miktar, TL, sayı yok; personel görebilir, K9).
   **Yapıldı (dilim 2a):** tek tanım `sealedPeriodOn` (saf) ve `sealedWriteCheck` (src/server/stok-defteri-muhurlu.ts);
   panelin mal girişi, düzeltme, transfer (iki şube) ve iptal (kaydın tarihi, transferde iki satır) eylemleri ve kasanın ucu.
   Metinler `sealedWriteIssue` ve `sealedTransferIssue` (saf); transferde `sealedWriteCheck` iki tarafı da bakar (ret kararı
   aynı: bir taraf mühürlüyse). Kasa: yeni kayıt 400 `field: "donem"` (kasa her 400'ü kalıcı ret sayar, yeniden denemez; `gun`'a "giriş günü geçti,
   panelden girin" derdi, burada yanlış yönlendirme olurdu; tanımadığı alana "girişi kabul etmedi (alan: donem)" der, kasanın
   metni ayrı kasa işi), mühürden önce kabul edilenin tekrarı 200 `tekrar: true`. Denetim yazımla aynı işlemde, şubenin defter kilidinin içinde
   (transfer ve iptalinde iki şube, kimlik sırasıyla); mühür hesaptan önce ve kilidin içinde dönemin elle hareketlerinin
   damgasına bakar, arada kayıt girildiyse yazmaz. Mühürle elle stok hareketinin yarışı böylece kapandı (6-3'ten alındı).
3. **Yönetici elle mühürlediyse personelin o aya sayım düzeltme penceresi kapanır** (kesinleşme "elle"; §10.1).
   **Yapıldı (dilim 2a):** şubenin mühürlü dönemini kapatan ayın sayımını, ek kalemlerini ve listesini personel
   değiştiremez (`staffSealedCountIssue`; ileti miktarsız, K9); sayım sayfası o ayı personele açmaz. Yöneticinin mühürden
   sonraki değişikliği ve sayım yazımının mühürle yarışı dilim 6-3'te.

4. **Alıcı gönderenden önce mühürlenince transferin değeri iki şubede korunur** (bağımsız inceleme, 5 Aralık 2026; §9.3).
   Gönderen önce mühürlenirse alıcı saklı çıkışı okur, toplam korunur. Ters sırada dilim 2a iki şeyi düzeltti: alıcının mührü
   gönderenin açık yürüyüşünü alıcının kesimine kadar okur (bugüne kadar değil; kesimsiz canlı okuma değişmedi) ve gönderenin
   kendi gelen transferini saklı kayıttan okur. Kalan durumlar:
   - iki mühür arasında gönderenin dönemine geç fatura ya da düzeltme girmesi;
   - gönderenin çıkışının aynı dönemde alıcıdan gelmiş transfer katmanından düşmesi (testte zincir E1: 360 TL fark);
   - gönderenin kapanış ayının alıcınınkinden sonra olması (gönderenin sayımı eksik, dönemi uzun): alıcının kesimi toplamı
     yalnız kapanış ayları aynıysa korur, gönderen kendi kesimine kadar okur (ikinci bağımsız inceleme E4, §9.3: 2080 TL fark;
     testte aynı yetmeyen parça Mayıs–Haziran takviminde).
   **Karar:** gönderen, alıcıdan sonra mühürlenirken alıcının saklı girişi varsa çıkışını o donmuş değere sabitler; kendi FIFO
   değeriyle farkı ayrı bir "transfer değerleme farkı" satırı olarak saklar (toplam iki şubede korunur, fark görünür kalır;
   mühürlü dönem değişmez). Bu satır üç durumu da kapsar. Dilim 2b'nin kendiliğinden mührü ve düğmesi bu olmadan yayına
   çıkmaz. **Yapıldı (5 Aralık 2026; göç yok, sürüm artmaz):**
   - **Sabitleme:** gönderenin mührü döneminde çıkan transferlerin alıcı tarafında MÜHÜRDE saklı girişlerini okur
     (`loadSealedTransferIns`) ve saf mühre verir (`sealLedger` `transferPins`, `pinTransferOuts`): saklanan çıkış (`ref`
     `giris:<kimlik>`) alıcının donmuş girişinin eksisi olur; gönderenin FIFO değeriyle farkı aynı gün, aynı türde
     (`transfer_cikis`), miktarsız, kaynağı `transfer-farki:giris:<kimlik>` olan ayrı satırdır. Yeni hareket türü açılmadı:
     `stock_ledger_moves.kind`'ın CHECK kısıtı (göç 0110) yeni tür için göç isterdi; fark gönderenin transfer çıkışının değerinin
     parçası olduğundan aynı tür ve ayırt edici kaynak doğru anlamı taşır. Gelen transferin maliyetini okuyanlar
     (`loadSealedTransferOuts`, `transferCostsFrom`) kaynağı tam eşler ve yalnız eksi miktarlı satırı okur: fark satırı transfer
     maliyeti sanılmaz (`isTransferDiffRef`).
   - **Özet sürüm 2:** satırda ve toplamda `transferDiff` (transfer değerleme farkı). Türler aynen yürüyüşten: `transfer_cikis`
     gönderenin FIFO değeridir (sabit çıkış + fark), transfer maliyeti `kinds.transfer_cikis − transferDiff`. Böylece gönderenin
     özdeşlikleri aynen tutar (açılış + Σ türler = beklenen; beklenen + fark = kapanış; saklanan satırların türe göre toplamı =
     özet; saklanan sayım farkı = özetteki fark) ve yürüyüş (katmanlar, kapanış, yeni açılış) değişmez. Sürüm 1 özeti aynen
     okunur (alan yok, 0); `unreadableSourceTransfers` yalnız `lines[].recount`'a bakar.
   - **Kesim seçimi yok:** alıcının mührü AÇIK gönderenin yürüyüşünü her zaman alıcının kesimiyle okur (dilim 2a'daki gibi;
     `loadLedger` `through`). İlk uygulamadaki seçim (gönderenin dönemi o ayda kapanmayacaksa bugüne kadar) bağımsız incelemeyle
     kaldırıldı: mührün sonucunu düğmeye basılan güne ve karşı şubenin o anki sayım durumuna bağlıyordu (deney ve rakamlar §9.3;
     test E5); "bugüne kadar" okuma uzun dönemin de yalnız bir kısmını görür. İki şubenin toplamı iki kuralda da sabitlemeyle
     korunur, kalan her sapma gönderenin mühründe fark satırında görünür. Kesim verilmeyen canlı okuma değişmedi.
   - **Fark satırının doğduğu durumlar (tam liste):** zincir (E1); iki mühür arasında gönderenin dönemine geç kayıt (fatura, mal
     girişi, düzeltme, gün sonu; S1, S2); gönderenin dönemi alıcınınkinden uzun, o ayın sayımı eksik (E4) ya da alıcının
     mühründen sonra silindi (S4); tahmini fiyatla dondurulan giriş (alıcının kesiminde yetmeyen parça ay sonu fiyatıyla
     göründü, gönderen sonra gerçek maliyetle yürür; S5). Fark eksi ya da artı olabilir (S5: gönderenin FIFO değeri alıcının
     dondurduğundan küçük, +210 TL).
   - **"İki şubede çıkış + giriş = 0"ın istisnaları:** malzeme bir şubede izlenmiyor ya da yeniden sayılmalı (o şubede satır
     saklanmaz; sabitlenecek ya da sabitlenen değer yoktur); miktarı tutmayan eş (uygulama yollarından oluşmaz: `pinTransferOuts`
     atlar, mühür `unpinnedTransferPeers` ile sunucuya uyarı günlüğü yazar) ve yuvarlama düzeyindeki fark sabitlenmez.
   - **Eşzamanlı mühür:** mühür şubenin ve transfer ettiği şubelerin kilitlerini kimlik sırasıyla alır, kilidin içinde karşı
     şubelerin saklı transfer satırlarının damgasına bakar (`transferCounterparts`); iki şube aynı anda mühürlenirse sonraki
     `bekliyor` döner, yeniden denenince öbürünün saklı satırlarıyla hesaplar.
   - Durdurulup yeniden başlatılan gönderende koruma aynen (alıcının mührü bekler). Fark satırının okunur adı "Transfer değerleme
     farkı" (`moveSourceText`; bugün gösteren ekran yok). Testler: E1 (zincir, 360 TL fark satırı), E4 (kapanış ayları farklı,
     520 / −520, −2080 TL fark satırı) ve E5 (sayım alıcının mühründen sonra tamamlanır, 800 / −800, fark yok)
     `tests/stok-defteri-muhur-transfer-db.test.ts`; S1 geç fatura (Tuzla gönderen, kapanış ayları farklı, −2080 TL), S2 geç mal
     girişi ve düzeltme (Marina gönderen, aynı ay, −1120 TL), S3 eşzamanlı mühür, S4 gönderenin sayımı sonradan silinir
     (−420 TL), S5 artı fark (+210 TL) `tests/stok-defteri-muhur-transfer-farki-db.test.ts`; saf çekirdek, uyarı, okunur ad ve
     400 senaryoluk tohumlu tarama `tests/stok-defteri-muhur-transfer-farki.test.ts`.
   - **Sonraki dilimlere notlar:** dilim 2b'nin günlük işi okunamayan transferin `bekliyor`'unu (durdurulup yeniden başlatılan
     gönderen) döngüde yeniden denememeli: kendiliğinden çözülmez, engel yalnız o transfer iptal edilince kalkar. Dilim 6-4'ün
     Stok farkı ve 6-5'in mutabakat raporu "Transfer (giden)"i `kinds.transfer_cikis − transferDiff` olarak, transfer değerleme
     farkını ayrı satırda gösterir (`kinds.transfer_cikis` farkı da içerir). Dilim 6-3'e açık soru aşağıda.

5. **Kasanın `donem` iletisi** (ikinci bağımsız inceleme, 5 Aralık 2026; kasa deposunda) **yapıldı** (kasa `shared/stok-girisi.ts`):
   panel mühürlü döneme tarihli kasa stok girişine 400 `field: "donem"` döner; kasa önceden yalnız "…girişi kabul etmedi (alan: donem)"
   gösteriyordu, şimdi ne yapılacağını söyler. Anlamı madde 2'deki
   giriş ve düzeltme metniyle aynı (o dönemin sayımı o günkü hareketi zaten içerir, yeniden girilmez; hareket sayımdan sonra
   olduysa bugünün tarihiyle girilir). Panel tarafı değişmedi.

**Dilim 6-2 yapıldı (5 Aralık 2026, sürüm 0.51.0; göç yok).** Birleştirme koşulu: madde 5 (kasanın `donem` metni) iki şubenin
kasasında kurulu ve bağımsız inceleme.
- **6-3 önce gelir:** "Yeniden mühürle" (dilim 6-3) **ilk mühürden önce** yayına çıkmalı: mühürden sonra sayımdaki düzeltmeyi
  deftere taşıyan başka yol yok. İlk mühür **en erken 1 Ocak 2027**: Aralık sayımı tamsa yönetici o gün düğmeye basabilir, ya da
  Aralık Dönem kapanışı'ndan (1–10 Ocak) kapatılırsa ertesi sabah günlük iş mühürler. Kimse dokunmazsa 11 Ocak 2027 sabahı. 11 Aralık'ta
  dondurulan açılış, Kasım sayımı sonradan değişse de değişmez (§6.3, §10.1); bu kullanıcı belgesinde de yazar.
- **Günlük iş** (`src/server/stok-defteri-gunluk.ts` `runLedgerDailyStep`; `/api/cron/gunluk`): açık dönemler şube kimliği
  sırasıyla; önce ucuz ön bakış (`ledgerWorkByDate`: dönem satırı ve kapalı aylar, model yok), yapılacak işi olmayan şubeye
  inilmez. Sonra `finalizeLedgerOpening` (açılış kesinleştiyse ve dondurulmadıysa) ve `sealLedgerPeriod(…, { by: "otomatik" })`.
  **Bir koşuda şube başına en çok bir mühür:** aynı dönem iki kez mühürlenmez; birikmiş dönem varsa her koşu bir dönem mühürler,
  adımın notu "sıradaki dönem (X sayımı) sonraki koşuda" der (`muhurlendi.next`). Şube başına `try`: hata öbür şubeyi durdurmaz.
- **`bekliyor` türleri** (`SealWait`, yapılandırılmış alan; metin eşleştirme yok): `kesinlesmedi` (kapatan sayım yok ya da
  kesinleşmedi; olağan, yazılmaz), `gecici` (okunurken değişen dönem, bu arada donan açılış, değişen elle hareket damgası, bu arada
  mühürlenen karşı şube, kilit süresi; adımın notu, ertesi sabah yeniden), `engel` (maliyeti okunamayan gelen transfer; kendiliğinden
  kalkmaz). Engel adımı **hata** yapar (iş "kısmen": zil ve e-posta); hata satırı KISA (`sealBlockedShort`: şube, gönderen şube ve
  gün, ne yapılacağı; zil 200, e-posta 300 karakterde keser), uzun açıklama (`sealBlockedText`) adımın notunda ve kartta. Aynı ön denetim
  (`sealBlocker`) `LedgerView.seal.blocked`'ı da doldurur: kart ve pencere "kendiliğinden mühürlenir" demez, düğme basılamaz ve aynı
  nedeni yazar. Kural tek yerde (`unreadableSourceTransfers`).
- **Süre:** jobStart + 40 sn'den sonra yeni açılış dondurmaya ya da mühre başlanmaz; yapılacak işi olan şube "süre yetmedi, sonraki
  koşuda" notunu alır (hata değil); işi olmayan sabah tamamdır. Yazılan mühür hiçbir zaman hata değildir. Kuyruğun 55 sn sınırında
  sürmekte olan iş (`busy`) notta söylenir; o işlem ya tamamlanır ya geri alınır, ikinci kez yazılmaz.
- **İşlem sınırları:** mühür ve açılış dondurma işlemi `SET LOCAL lock_timeout = 5 sn` (kilidi bekleyen elle stok hareketi ya da
  öbür mühür; kullanıcı düğmede beklemez) ve `idle_in_transaction_session_timeout = 15 sn` (askıda kalan işlevin kilidi bırakılır).
  Kilit süresi dolunca (55P03) fırlatmaz, `gecici` döner.
- **Bildirim:** her kendiliğinden açılış dondurma ve mühür işlem geçmişine "Sistem" adıyla ve var olan bildirim yoluyla (anahtar
  `stok-acilis:<dönem>` / `stok-muhur:<dönem>`, `notification_log`; etkin yöneticilere `reminders` konusuyla telefon bildirimi). Göç
  yok. Kayıt tekillik için bildirimden önce `ok: true` yazılır; `sendPush` hata verir ya da hiçbir cihaza gidemezse `ok: false` ve
  nedeniyle güncellenir. Elle mühür bildirim göndermez (yönetici zaten ekrandadır). Başarılı mühür zile düşmez (zil veriden
  hesaplanır, saklı zil satırı yok). İkisi mühürden ayrı sarılır: düşerse mühür başarıdır.
- **İş sağlığı** (`src/lib/job-health.ts` `stokDefteriStep`): hatalar (engel, hata) ve notlar (donduruldu, mühürlendi, sıradaki,
  geçici bekliyor, süre yetmedi, sürüyordu) ayrı; kod en önemli sonuç (hata > mühürlendi > bekliyor > donduruldu > süre yetmedi).
  `dailyOutcome`: "kısmen" iletisinde önce hatalar, sonra "Bilgi:" ile notlar.
- **Düğme** (Eldeki stok › Dönem mührü kartı; `SealLedgerButton`): yalnız yönetici; sayfanın tek kapısı `adminActor` (öbür
  yönetici ekranlarıyla aynı), eylem `requireAdmin`. "Tümü"de sayfa önce şube sorar (§11.1, K8). Kapatan tam sayım yoksa ya da engel
  varsa basılamaz, nedeni kartta. Mühür durumu (`LedgerView.seal`: engelin taraması, kapalı aylar, bekleyen kayıtlar) yalnız bu
  sayfada ve asistanın yöneticiye `stok_donemi` aracında istenir (`loadLedgerView(…, { seal: true })`; ST1-7); öbür okuyucular (kartlar, Tahmini stok, asistanın öbür araçları, eylemler) ek sorgu yapmaz.
  Eylem `periodId` ve `closingMonth` ister (ikisi zorunlu); sunucu ağır hesaptan önce karşılaştırır, uyuşmazsa yazmaz ("Ekrandaki
  dönem değişti; sayfayı yenileyin."). Kilidin içinde dönemin hâlâ açık olduğu, açılışın, elle hareket damgasının ve karşı şube
  damgasının değişmediği yeniden denetlenir (çift tıklamada ikinci istek "zaten mühürlendi"). Onay metni saf `sealConfirmText`: şube, günler, bekleyen
  kayıtlar (`sealPendingLine`: bekleyen giriş, bekleyen satış, gün sonu gelmeyen gün; hepsi sıfırsa satır yok), yazım ve iptal
  yasağı, personelin sayımı, geri alınamaz; engel varsa kendiliğinden mühür satırı yok. Dönem kapanışının "Ayı kapat" penceresi ay
  kapanınca sayımın kesinleştiğini ve defterin açılışının donduğunu ya da dönemin mühürlendiğini söyler.
- **Not** (`lastSealedNote`): son mühürlü dönem, günleri, anı, elle (yöneticinin adı) ya da kendiliğinden; yalnız yöneticiye.
- Testler: `tests/stok-defteri-muhur-gunluk-db.test.ts` (kesinleşmemiş sayımda ve iş olmayan sabah süre dolsa da yazmaz; açılış
  dondurma ve bildirim; bekleyen kayıtlar; personel ve müdür; süre yetmedi notu; hata ile not ayrı, rakamlar elle; geçici bekliyor;
  ekrandaki ay uyuşmazlığı, çift tıklama, kilit süresi, mühürden sonra süre biterse başarı; üç aylık birikim üç koşuda; engel adımı
  hata yapar, ekran ve eylem aynı nedeni söyler, iptalden sonra mühürlenir), `tests/stok-defteri-muhur-dugme.test.ts` (metinler,
  bekleyen kayıt satırı, ön bakış, adım, ileti).

**Dilim 6-3'ün kararları (5 Aralık 2026).** İki PR: 6-3a koruma (para hesabı yok), 6-3b Yeniden mühürle.
- **Yeniden mühür = yalnız sayıma bağlı kısım:** kalem başına sayım farkı, farkla kapanış, yeni açılış, değerleme farkı ve toplamlar
  yeniden hesaplanır; açılış, türler, transfer farkı ve beklenen değişmez. Hareket tablosu gerçekten yalnız ekleme: fark değişimi
  (Δ) ayrı bir `sayim_farki` satırı olarak eklenir (kaynak `sayim:<ay>#n`); `sealed_at/by` ilk mührün kalır; eski özet ve sonraki
  dönemin eski açılışı `stock_ledger_reseals`'a yazılır.
- **Yalnız şubenin son mühürlü dönemi:** sonraki dönem `acik`, kapatan ay Dönem kapanışı'nda açık, kapatan sayım tam olmalı.
  Zincirleme yok. Sonraki dönem aynı kimlikle kalır, açılışı geçişle güncellenir.
- **Uyarı:** saklı özet bugünkü sayım tablosuyla karşılaştırılır; bildirim yok, kendiliğinden yeniden mühür yok.
- **Açık soru 1 kapandı (karar b, 6-3a):** personel herhangi bir şubede mühürlü olan aya listeye kalem ekleyemez; yönetici ekler,
  uyarı görür. **Açık soru 2** yalnız sayım kısmını yeniden hesaplamakla doğmaz (transfer satırlarına dokunulmaz); iki sıradaki
  testleri 6-3b'de.
- "Eksik sayımda dönem sessizce uzar" 6-3'ün işi değil (0.55.1'de ayrı yapıldı, aşağıda).

**Dilim 6-3a yapıldı (5 Aralık 2026, sürüm 0.54.0; göç 0121).**
- **Tetikler** (`drizzle/0121_stok_muhur_koruma.sql`): `stock_ledger_moves` ve `stock_ledger_reseals` güncelleme ve silmeyi her
  zaman reddeder. `stock_ledger_periods`: mühürlü satır silinmez; özeti dışındaki alanları değişmez; özet yalnız
  `current_setting('stok_defteri.yeniden_muhur')` o satırın kimliğiyken değişir. Dolu açılış yalnız dönem `acik` ve izin, bu
  dönemin açılış ayını kapatan aynı şubedeki mühürlü dönemin kimliğiyken değişir. Karşılaştırmalar `IS DISTINCT FROM`: aynı değeri
  yazmak serbest. Özet ve kesinleşmiş açılış izinle de boşaltılamaz (SQL ya da JSON null; boşaltılan açılış izinsiz yeniden
  yazılabilirdi). İzin işlem içi (`set_config(..., true)`); havuzlu bağlantıda sızmaz. INSERT ve TRUNCATE serbest (geri yükleme).
- **Güncelleme ve silme yerleri** (hepsi tarandı): mühür (açık → mühürlü; dolu açılışı artık yazmaz), açılış dondurma (boş → dolu),
  durdurma (açık → durduruldu): tetiğe takılmaz. Şube silme kullanım sayısıyla önce reddedilir (`branchUsageCount`, yeni tablo da
  sayılır; Tuzla ve Marina sabit). Malzeme silme sayım varken reddedilir, yabancı anahtar `no action`. Test yardımcısı
  `deleteBranchRows` defter satırı olmayan tohumda çalışır; mühür testinin açılışı boşaltan satırı işlem içinde geri alınır.
- **Sayım kilidi** (`lockLedgerForCount`): `saveStockCounts`, `saveStockExtras`, `saveStaffStockExtras` şubenin defter kilidinin
  paylaşımlı biçimini, `createCountItem` defteri olan bütün şubelerinkini işlemin ilk ifadesi olarak alır; bekleme 5 sn, sonra
  bekleme sınırı varsayılana döner. Süre dolunca `COUNT_LEDGER_BUSY_TEXT` ("başka bir kayıt yazıyor": özel kilidi mühürden başka
  yazımlar da tutar), hiçbir şey yazılmaz. Personelin mühür denetimi kilitten sonra. Mühür `countStamp`'i (sayım, ek kalem ve
  liste) modeli yüklemeden ÖNCE geçen aya kadar alır (kapatan ay model okunmadan bilinmez; ayı bitmiş olduğu için içindedir) ve
  kilidin içinde aynı ayla yeniden bakar; açılış dondurma açılış ayıyla aynı sırada. Mühür dondurulmuş açılışı değeriyle
  karşılaştırır (`sameJson`). Mührün yazımı veritabanında düşerse (tetik, kısıt) `SEAL_WRITE_FAILED_TEXT`; sabah işi veritabanı
  hatasında da kısa satır yazar, tam hata yalnız sunucu günlüğüne.
- **Ekran:** Stok sayımı'nda yöneticiye mühürlü ay uyarısı (`sealedCountNotice`); listeye eklemenin yanıtında yöneticiye uyarı
  (`adminSealedListNote`; kalem sayılana dek o şubenin sayımı eksik görünür), personele `staffSealedListIssue`. Denetim yalnız yazan
  dallarda (yeni kalem, kalemi o aya öne çekmek): listede olan adı yazan "zaten sayım listesinde" iletisini görür.
- Testler: `tests/stok-defteri-muhur-koruma-db.test.ts` (tetikler, boşaltma, geçiş, kilit ve süre, üç sırada yarış ve damgadan
  önceki pencere, açılış dondurmanın yarışı, soru 1 ve listede olan ad, açılışın değeri, veritabanı reddinde sade ileti, boş ve
  dolu hedefe geri yükleme; Tuzla ve Marina ayrı).
- **6-3b'ye bırakılanlar** (bağımsız inceleme): mühürlü döneme izinsiz hareket eklemenin tetikte kısıtlanması; iznin aynı işlemde
  eklenen yeniden mühür kaydına bağlanması (oturum düzeyi izne karşı); durduruldu → açık ve durduruldu → mühürlü geçişlerinin
  tetikte sınırlanması. **Üçü de 6-3b'de yapıldı (aşağıda).**

**Dilim 6-3b yapıldı (5 Aralık 2026, sürüm 0.55.0; göç 0122; #398).**
- **Girdi fotoğrafı** (`stock_ledger_periods.seal_inputs`, `SealInputs` sürüm 1): her kalemin mühürden önceki yürüyüş durumu
  (katmanlar, eksik parçalar, sayım fazlasının birim maliyeti `gainUnit`), ay sonu tablosunun değerleme girdileri (kip, havuz, son
  fiyat) ve izlenmeyen hareketli kalemler. Mühür ve yeniden mühür kalem satırını aynı işlevle kurar (`sealLineOf` +
  `applyCountDiff`, `walkFifo`'nun sayım farkı adımının aynısı; 400 rastgele durumda bit bit aynı) ve toplamları aynı işlevle
  hesaplar (`sealTotals`). Fotoğrafsız mühür yeniden mühürlenemez (`RESEAL_NO_INPUTS_TEXT`).
- **Yeniden mühür** (`resealLedgerPeriod`, eylem `resealStockLedger`, yalnız yönetici): yalnız son mühürlü dönem, sonraki dönem
  `acik`, kapatan ay açık, sayım tam (`resealIssue` bu sırayla). Yalnız miktarı değişen kalem (`resealChanges`; Listede
  olmayanlar ve su değişirse yalnız özet ve açılışın değeri). Δ satırı `sayim:<ay>#n` (n = kaçıncı mühür, 2'den), tarih dönemin son
  günü. Sonraki açılış: eski sıra korunur, değişen satır yeni sayımdan, değer = eski + Δ. Damgalar (sayım, `loadLedgerInflows`
  ile fatura girişleri, transfer yapılan şubeler) hesaptan önce, kilidin içinde yeniden; değiştiyse `bekliyor`. Kilit
  `lockLedgerBranches` (şube + dönemde transfer yapılan şubeler). Yazım: kayıt → `set_config(..., true)` → Δ satırları → özet →
  sonraki açılış. Ekranın anahtarı (`key`) değişmişse `RESEAL_SCREEN_CHANGED_TEXT`.
- **Tetik (0122):** `stok_yeniden_muhur_izni(dönem)` = ayar o dönem VE aynı işlemde (`created_txid = txid_current()`, tetikle
  yazılır) o döneme eklenmiş yeniden mühür kaydı. Özet bu işlevle; sonraki açılış kaydın `next_period_id`'siyle; mühürlü döneme
  hareket ekleme yalnız `sayim_farki` ve izinle, ya da dönem aynı işlemde eklendiyse (geri yükleme; AFTER INSERT tetiği
  `stok_defteri.eklenen_donem_<id>` işlem içi ayarını yazar). `seal_inputs` yalnız açık → mühürlü geçişinde boştan doluya.
  Durduruldu'dan her durum geçişi reddedilir.
  **0123 notu:** `eklenen_donem` işareti ve AFTER INSERT tetiği 0123'te kaldırıldı (aynı işlemde elle de verilebiliyordu).
  Geri yükleme istisnası artık dönem satırının `created_txid`'ine dayanır (BEFORE INSERT tetiği yazar, elle verilemez, sonra
  değişmez). 0123 ayrıca fotoğrafsız mührü, son olmayan dönemin yeniden mührünü ve aynı işlemde eklenmemiş dönemin silinmesini
  reddeder. Ayrıntı: [STOK-DEFTERI.md §10d › Veritabanı güvencesi](../STOK-DEFTERI.md#veritabanı-güvencesi-0122-0123).
- **Sabah işi:** hesabın okuma hatası `SEAL_READ_FAILED_TEXT`; veritabanı hatası (ya da beklenmeyen hata) uygulamanın hata
  kaydına `jobErrorEntry` ile (yalnız SQL, parametre yok).
- Testler: `tests/stok-defteri-yeniden-muhur.test.ts` (saf: asıl eşitlik, yalnız değişen, fotoğraf ve bugünkü değerleme,
  `applyCountDiff` = `walkFifo`, metinler) ve `tests/stok-defteri-yeniden-muhur-db.test.ts` (asıl eşitlik gerçek veritabanında,
  #2 ve #3, personel, iki sırada transfer ve karşı şubenin kilidi, yarış, retler, sabah işinin okuma hatası, tetik); koruma testi
  yeni izin düzenine göre güncellendi.

**Eksik sayım bildirimi ve 2b artıkları (5 Aralık 2026, sürüm 0.55.1; göç yok).**
- **Eksik sayımda dönem sessizce uzamaz:** kapatan tam sayım yokken açılıştan sonra sayımı kesinleşmiş bir ay varsa
  `sealLedgerPeriod` `kesinlesmedi` ile birlikte `incomplete` döner (`overdueCountMonth`: kesinleşmiş ayların en yenisi; sayılan ve
  listedeki kalem). Sabah işi var olan bildirim yoluyla (`announce`, `notification_log`, `reminders` konusu) yöneticilere bildirir;
  anahtar `stok-eksik:<dönem>:<ay>` (`incompleteSealKey`): dönem ve ay başına bir kez, sonraki sabahlar kayıt zaten var. Bu durumda
  işlem geçmişi de yalnız kayıt alınınca yazılır (`once`), adımın notu yalnız ilk sabah (`extended`, kod `extended`; hata değil).
  Yeni tablo, kanal ya da göç yok. Kart zaten `sealIssue`'yu yazıyordu.
- **İki şube aynı sabah engellenirse** adımın hatası tek kısa satır (`sealBlockedShortMany`; şube ve transferin günü, sığmazsa
  şube adları, o da sığmazsa şube sayısı; sonu her zaman ne yapılacağı), gönderen ve uzun açıklama notta. Zil, e-posta ve iş satırı
  `cut` ile bölüm (" — ", " · "), cümle ya da sözcük sınırında keser.
- **Yazım tamamlanıp yanıt koparsa:** mühür işlemi hata verince dönem bu yazımın anı ve adıyla mühürlü mü diye yeniden okunur
  (`sealCommitted`), açılış dondurmada açılış bu değerle yazılmış mı (`openingCommitted`); yazıldıysa başarı döner (sabah işi
  "mühürlendi" / "kesinleşti" yazar, bildirim gider; düğme de başarı görür). Yeniden okunamazsa eski hata.
- Testler: `tests/stok-defteri-muhur-dugme.test.ts` (metinler, iki şubenin satırı, okunur kesme) ve
  `tests/stok-defteri-muhur-gunluk-db.test.ts` (eksik sayımda bir kez bildirim, sonraki ay ayrı, tamamlanınca uzamış dönemin
  mührü; yanıtı koparan bağlantıyla mühür ve açılış; Tuzla ve Marina ayrı).

Sıra: ST1-1 → 2 → 3 → (4 ‖ 5) → 6 → 6b; 7 AS1 ile; 8 ve 9 sahibin isteğine. Her PR ayrı dal; açık iş yalnız tek defterde,
KALANLAR.md'de durur (teknik not DEVAM.md'de, iş ana dala girince silinir); kullanıcıya dönük belge `docs/STOK-DEFTERI.md` ST1-1 ile açılır (Tahmini stok
ve Stok değerleme belgelerine bağlantı), `npm run asistan:bilgi`.

Göç ve kod içeren PR'lar gün sonu saatlerinde (22:00–03:00) birleşmez; göç canlı kopyada denenir.

## 19. Açık sorular (varsayılanla yürür; sahip değiştirebilir)

1. **Başlangıç ayı:** Kasım 2026 ay sonu sayımı, iki şube (K1). Kasım sayımı bir şubede eksikse o şube Aralık sonu
   sayımıyla açılır.
2. **Marina'nın kipi:** faturasız; Tuzla faturalı (§9.1). Marina'ya gelen mal Tuzla'nın faturasıyla geliyorsa transfer
   girilmesi önerilir (§9.3); girilmezse fark raporu bunu söyler.
3. **Beklenen stokta genel fire:** evet (K5).
4. **Gelir-gider:** değişmez (K7); ST1-9 yalnız istenirse.
5. **Hedef seviye ve sipariş listesi:** ilk sürümde yalnız asgari seviye ve "ne kadar eksik"; sipariş metni yok (§11.3).
6. **Personelin miktar görmesi (K9):** varsayılan: personel defterin miktarını görmez, yalnız rozet ve asgari seviye.
   Bugünkü Tahmini stok (yalnız Marina) personele miktar ve "kaç gün"ü gösteriyor (docs/STOK-TAHMINI.md); K10 gereği paralel
   ayda değişmez, ST1-6b'de Eldeki stok'a yönlenince kural K9'a uyar. Sahip, personelin miktarı görmesini isterse seçenek:
   miktar yalnız sayım penceresi (ayın son günü – ertesi ayın 10'u) dışında gösterilir; o zaman K9 ve §11.6 birlikte değişir.

## 20. Kod haritası (önerilen yeni dosyalar)

| Dosya | Görev |
| --- | --- |
| `src/lib/stok-defteri/` | Saf çekirdek: türler, hareket üretimi, FIFO yürüyüşü (`src/lib/calc/fifo.ts` türlerini kullanır), birim, fark ve mühür özeti |
| `src/server/data/stok-defteri.ts` | Okuyucu: dönem, kaynak tablolar (Tahmini stok okuyucusunun sorguları ortak modüle alınır, kopyalanmaz) |
| `src/server/actions/stok-defteri.ts` | Başlat, durdur, mal girişi, transfer, düzeltme, iptal, mühürle |
| `src/app/api/cron/gunluk` (var olan günlük iş) | Kesinleşme ve mühür adımı |
| `src/app/api/panel/pos/stok/` | Kasa uçları (ST1-4) |
| `src/app/panel/sayim/eldeki/`, `src/app/panel/raporlar/stok-farki/` | Ekranlar |
| `drizzle/01xx_stok_defteri.sql` | Yeni tablolar (numara birleşme anında main'in ardına üretilir) |
| `docs/STOK-DEFTERI.md` | Kullanıcı belgesi (ST1-1 ile) |
