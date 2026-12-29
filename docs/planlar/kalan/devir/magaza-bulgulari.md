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
| 7 | Vardiya sayfası yavaş | Canlı günlükte ölçüldü: ortanca 0,15 sn, yavaş açılışların hepsi yeni sunucunun ilk isteğiydi. Sayfa artık öbürleriyle aynı sunucuyu paylaşır. **Yayından sonra ölçüldü (29 Aralık):** 5 açılışın hepsi 0,16 saniyenin altında (öncesi 2,2–2,9 sn) |

Katalog tamamlandı (sahip panelden yükledi): eksik ürünler için yeni liste istenmez.

## Bitirmek için kalan

1. ~~Bağımsız inceleme~~ bitti: kodun bütün parçaları yazmayan biri tarafından okundu; yanlış stok yazan bulguların hepsi önce düşen testle düzeltildi. Son
   düzeltmeyi ("seçilmeyen sayımda verilen yanıt…") inceleyici kendi kopyasında denedi. Kalan küçük sınırlar aşağıda.
2. PR 677'nin bütün denetimleri; tarayıcı denemeleri `scripts/magaza-sayim-topla-e2e.ts` ve `scripts/magaza-urun-e2e.ts` (son hâliyle).
3. ~~Sahibin yayın onayı~~ (28 Aralık). ~~Yayından sonra: canlı hatalar okunur, Vardiya yeniden ölçülür~~ (29 Aralık: 0.193.0'dan beri 680 istekte sunucu hatası yok).

## Sahibe sorulacaklar

- Betiğin yalnız okuyan denemesi canlı veride çalıştırılsın mı; listeyi gördükten sonra düzeltme ayrı onayla yapılır. İsteğe bağlıdır: içe aktarma noktasız da eşleştirir.
- "Sayımları topla"dan önce açık mal kabul tamamlansın: önizleme de bunu yazar.

## Bilinen sınırlar, ayrı işler

- **Kasa işi K1:** kasadaki tek ürün, panelde iki ürünün barkoduyla stok kodunu taşıyorsa sayım her onayda yeniden hesaplanır. **Kasa işi K2:** belge ile sayımın
  yanıtı arasında kasanın saati değişirse belgenin "sayımdan önce" bilgisi yanlış olabilir. İkisi de kasa sürümü ister (docs/MAGAZA-STOK.md §11 "Kalan sınırlar").
- "Sayımları topla": tek ürünün gelen adedi hem sayılmış hem sayılmamış rafa bölündüyse iki yanıt da tutmaz, o raf yeniden sayılır. Belgenin ürünleri 0.202.0'dan beri tek tek yanıtlanır (docs/MAGAZA-STOK.md §16).
- "Sayımları topla": sayımın onayında stok çıkışına ya da giden transfere verilen yanıt, onayda gösterilmeyen (kasada olmayan, kodu sonradan tanınan) ürüne de geçer; gelen malda
  0.202.0'dan beri geçmez. O ürün aslında sayımdan sonra çıktıysa toplam çıkan kadar fazla yazılır; bölümü yeniden saymak düzeltir. Çok seyrek: hem kasada kaydı olmayan hem çıkışı sayımdan sonra tamamlanan ürün gerekir.
- "Sayımları topla": belgesi girilmeden gelip satılan, sayımda bulunmayan (kasada eksi) ürünün malı, onay o belgeyi hiç sormadıysa ya da "Hayır" dendiyse sayımdan sonra gelmiş
  sayılır: önceki bölümde duran adet, eksi kalan kadar fazla yazılabilir. Ürün "kesin değil" diye listelenir; o bölümü yeniden saymak düzeltir.
- Bölüm sayımı: belgede sayılmayan bir bölüme yazılıp aslında sayılan bölüme konan mal, orada aynı kadar kayıp varsa sorulmaz ve kaybı örter; bölüm sayılınca
  düzelir. Bilerek böyle, her mal kabulde gereksiz soru çıkmasın diye (docs/MAGAZA-STOK.md §16 › Bilinen sınırlar).
- Bölüm sayımı: eksi stoklu ürünü "baştan sayın"a düşüren mal kabul sonradan geri çekilirse ekran "baştan sayın"da kalır; baştan sayılınca doğru biter.
- Dosyada barkod yerine yalnız rakamdan oluşan sorunlu bir numara (hane sayısı ya da son hanesi tutmuyor) varsa kayıtlı geçerli barkodun yerine yine yazılır, önizleme söyler:
  etiketin kendisi hatalı basılmış olabilir (docs/PERAKENDE-KATALOG.md §10.16). Harfli kod 0.195.1'den beri yazılmaz.
- Açma isteğinin numarası açık formda durur: yanıt kaybolduktan sonra formdan çıkılıp dönülürse ikinci mal belgesi açılabilir (mal kabulde aynı fatura numarası sorulur) (docs/MAGAZA-STOK.md §12 › Açma isteğinin numarası).
- Karaoke sayfası da `maxDuration` taşır, seyrek açılınca ilk isteği yavaş olabilir; istenmedi, ölçülmedi.
- Mağaza ekranlarından genel hata cümlesi kalanlar: bölüm notları, toplu bölüm ekleme, depo bölümleri, etiket penceresi, toplu işlem, ürün arşivi, ürün formu.

## Bölüm sayımında belge sorusu (0.198.0, bitti)

Okutulduktan sonra tamamlanan belge artık bölüm sayımının onayında da sorulur; çıkan malın sorusu orada "sayılmadan önce mi çıktı?"dır (Mağaza'da kasa 48, 18 depoya gitmiş, 30 sayılmış: 30 kalır; depoda 5 sayılıp
mal kabulü sonra tamamlanan: 5 kalır). Ters sırada (sayım onaylandıktan sonra tamamlanan eski belge) Tamamla penceresi uyarır, engellemez. Kurallar
docs/MAGAZA-STOK.md §11 ve §16 › Okutulduktan sonra tamamlanan belge; saf kural `src/lib/perakende/bolum-belgeleri.ts`.

## Başka oturumda: seçmeli bölüm

Sayımda bölümün ("1. bölüm", "2. bölüm") listeden seçilmesi **ayrı bir oturuma verildi** (sahip, 28 Aralık). O oturumun ekranları: sayım açma formu, bölüm seçici, yeni
bölüm alanı, mal kabuldeki bölüm seçimi. "Sayımları topla" ve depo bölümü hesabı bu daldadır. O iş 0.192.0 ile yayına girdi; bu dal ana dalı aldı ve 0.193.0 oldu.
