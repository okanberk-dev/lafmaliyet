# Kenya mağazasının yedi bulgusu (28 Aralık 2026)

Dal: panel `magaza-sayim-ve-katalog-duzeltmeleri` (PR 677, sürüm 0.193.0, göç yok). İçinde üç yerel dal birleşiktir (sayım, geçiş günü ve kaçak raporu, ürün içe
aktarma). Sahip yayını 28 Aralık'ta onayladı. Sahibin bu iş için sözü: canlıda veri düzeltmesi, göç ya da yayın gerekiyorsa önce plan gösterilir, **onayı beklenir**
(biten iş sorulmadan gider kuralı burada geçmez). Canlı sayımlara, mal kabule ve stoğa ajan dokunmaz.

## Maddeler

| No | Bulgu | Durum |
| --- | --- | --- |
| 1 | Sayımda beklenen stok tutarsız | Düzeltildi. Kasa sayılanı yazmaz, farkı ekler: fark = sayılan − ürünün ilk okutulduğu andaki stok. Transferden önce okutulan üründe eski stok beklenir, transfer onaydan sonra bir kez daha düşer. Onay ekranı artık belgeyi sorar (docs/MAGAZA-STOK.md §11). **Yayından önce o sayım onaylanmaz** |
| 2 | Sonradan eklenen barkodlar | Açık sayım ve mal kabulde eşleşme zaten vardı. "Sayımları topla"ya eklendi; sayılmış mal sonradan mal kabulle girildiyse sorar, tamamlanmamış belgeyi önizlemede söyler (§16) |
| 3 | Ürün içe aktarma | Noktalı stok kodu aynı ürünle eşleşir, önizleme grupları ayrı, barkod yerine kod uyarısı var. Kayıtlı kodların düzeltme betiği `scripts/stok-kodu-noktasi.ts` hazır, **canlıda çalıştırılmadı** (docs/PERAKENDE-KATALOG.md) |
| 4 | Liste ile detayın sayıları farklı | Düzeltildi |
| 5 | Kaçak raporu maliyetsiz fazlayı göstermiyor | Düzeltildi: adet yazar, değeri "hesaplanamadı" |
| 6 | Geçiş günü ve stok | Geriye dönük seçilebilir ve ana yönetici sonradan değiştirebilir (kapanmış ay etkileniyorsa reddedilir); uyarılar ve eksiye düşen ürün uyarısı eklendi, satış durmaz |
| 7 | Vardiya sayfası yavaş | Canlı günlükte ölçüldü: ortanca 0,15 sn, yavaş açılışların hepsi yeni sunucunun ilk isteğiydi. Sayfa artık öbürleriyle aynı sunucuyu paylaşır. **Yayından sonra yeniden ölçülür** |

Katalog tamamlandı (sahip panelden yükledi): eksik ürünler için yeni liste istenmez.

## Bitirmek için kalan

1. ~~Bağımsız inceleme~~ bitti: kodun bütün parçaları yazmayan biri tarafından okundu; yanlış stok yazan bulguların hepsi önce düşen testle düzeltildi. Son
   düzeltmeyi ("seçilmeyen sayımda verilen yanıt…") inceleyici kendi kopyasında denedi. Kalan küçük sınırlar aşağıda.
2. PR 677'nin bütün denetimleri; tarayıcı denemeleri `scripts/magaza-sayim-topla-e2e.ts` ve `scripts/magaza-urun-e2e.ts` (son hâliyle).
3. ~~Sahibin yayın onayı~~ (28 Aralık). Yayından sonra: canlı hatalar okunur, Vardiya yeniden ölçülür.

## Sahibe sorulacaklar

- Betiğin yalnız okuyan denemesi canlı veride çalıştırılsın mı; listeyi gördükten sonra düzeltme ayrı onayla yapılır. İsteğe bağlıdır: içe aktarma noktasız da eşleştirir.
- Dosyada barkod yerine kod ("K…") yazıyorsa, ürünün kayıtlı geçerli barkodu korunsun mu? Bugün dosyadaki yazılır, önizleme bunu söyler.
- "Sayımları topla"dan önce açık mal kabul tamamlansın: önizleme de bunu yazar.

## Bilinen sınırlar, ayrı işler

- **Kasa işi K1:** kasadaki tek ürün, panelde iki ürünün barkoduyla stok kodunu taşıyorsa sayım her onayda yeniden hesaplanır. **Kasa işi K2:** belge ile sayımın
  yanıtı arasında kasanın saati değişirse belgenin "sayımdan önce" bilgisi yanlış olabilir. İkisi de kasa sürümü ister (docs/MAGAZA-STOK.md §11 "Kalan sınırlar").
- "Sayımları topla" belge başına tek soru sorar: aynı belgenin malı hem sayılmış hem sayılmamış rafa konduysa iki yanıt da bazı ürünlerde tutmaz (docs/MAGAZA-STOK.md §16).
- "Sayımları topla": son seçilen sayımda kasanın tanımadığı ürüne haftalar sonra mal gelirse o belge de sorulur ve sorunun sayısına girer, oysa ürün
  iki yanıtta da "Toplanmayanlar"da kalır. Yanlış stok yazmaz, gereksiz sorudur (`src/server/perakende/sayim-topla.ts` `girmemis`).
- "Sayımları topla": geç tamamlanan çıkış belgesinin o sayımda bulunmayan ürünü sorulmaz, rakamı kesin görünüp yanlış olabilir (eski davranış, seyrek).
- Bölüm sayımı: belgede sayılmayan bir bölüme yazılıp aslında sayılan bölüme konan mal, orada aynı kadar kayıp varsa sorulmaz ve kaybı örter; bölüm sayılınca
  düzelir. Bilerek böyle, her mal kabulde gereksiz soru çıkmasın diye (docs/MAGAZA-STOK.md §16 › Bilinen sınırlar).
- Sayımda elle yazılan stok kodu: ürün sonradan barkodsuz eklenirse, bitmiş sayımın okutması ona bağlanmaz (açık sayımda bağlanır). `src/server/perakende/ice-aktarma.ts`
  `tanitilanBarkodlar` ve ürün formu: barkodsuz üründe stok kodu da (noktalı ve noktasız) `tanitilanBarkodlariBagla`'ya verilir. Eski davranış; okutma silinmez.
- İçe aktarmayı geri alma, 21 Aralık'tan önce kaydedilmiş denk barkodlu bir çiftte yersiz "çakışma" diyebilir (`ice-aktarma-plan.ts` `cakisir`); ekranda yazar.
- Mağaza eksiye düştü uyarısı: ürünlerin bir kısmı depoda, bir kısmı hiçbir yerde değilse ikincilere ne yapılacağını yazmaz (`stok-ozeti-metin.ts` `depoda` dalı, `magaza-gunu.ts`).
- Kaynak stoğu (`src/server/perakende/stok-belgesi.ts` `kaynakMiktarlari`) kasayı bekleyen transferi düşmez.
- Siparişler ve Hatırlatıcılar da `maxDuration` yüzünden kendi sunucusunda açılır; Vardiya ölçümü iyi çıkarsa aynı düzeltme.
- Mal belgesi açarken yanıt kaybolursa kişi ikinci belgeyi açabilir (ekran uyarır); çözümü belgeye işlem numarası.
- Sayım toplamanın üç küçük açığı: [kontrol-listesi.md](kontrol-listesi.md) A6.
- Mağaza ekranlarından genel hata cümlesi kalanlar: bölüm notları, toplu bölüm ekleme, depo bölümleri, etiket penceresi, toplu işlem, ürün arşivi, ürün formu.

## Bölüm sayımında belge sorusu (0.196.0, bitti)

Okutulduktan sonra tamamlanan belge artık bölüm sayımının onayında da sorulur; çıkan malın sorusu orada "sayılmadan önce mi çıktı?"dır (Mağaza'da kasa 48, 18 depoya gitmiş, 30 sayılmış: 30 kalır; depoda 5 sayılıp
mal kabulü sonra tamamlanan: 5 kalır). Ters sırada (sayım onaylandıktan sonra tamamlanan eski belge) Tamamla penceresi uyarır, engellemez. Kurallar
docs/MAGAZA-STOK.md §11 ve §16 › Okutulduktan sonra tamamlanan belge; saf kural `src/lib/perakende/bolum-belgeleri.ts`.

## Başka oturumda: seçmeli bölüm

Sayımda bölümün ("1. bölüm", "2. bölüm") listeden seçilmesi **ayrı bir oturuma verildi** (sahip, 28 Aralık). O oturumun ekranları: sayım açma formu, bölüm seçici, yeni
bölüm alanı, mal kabuldeki bölüm seçimi. "Sayımları topla" ve depo bölümü hesabı bu daldadır. O iş 0.192.0 ile yayına girdi; bu dal ana dalı aldı ve 0.193.0 oldu.
