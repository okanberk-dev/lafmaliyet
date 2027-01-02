# Mağaza stok belgeleri: kasa ile sözleşme (KP-45, 11 Aralık 2026)

**Sahibe kısa özet.** Mağaza şubesinde (bugün Kenya'daki perakende şubesi) stoğun defterini kasa tutar: satış internet
yokken de stoktan düşer. Sayım, mal kabul ve stok çıkışı ise panelde barkod okutularak yapılır ve **belge** olarak durur.
Kasa belgeyi panelden alır; sayımda farkı kendi defterinden hesaplayıp panele yollar, yetkili farkı panelde onaylar, kasa
onaylı belgeyi uygular ve "uygulandı" der. Panel stoğun kendisini tutmaz, kasanın gün sonunda ve her belgeden sonra
yolladığı özeti gösterir. Tuzla'nın ve Marina'nın kasası, bağlantısı ve ekranları hiç değişmez.

Bu belge geliştirici sözleşmesidir; panel asistanının bilgisine girmez. Kasadaki eşi AsilPOS deposunda
`docs/03-ENTEGRASYON.md` §4l: aşağıdaki "Uçlar"dan "Yokken"e kadar olan bölümler iki belgede **birebir aynıdır** (alan
adları, yollar, hata kodları); biri değişirse öbürü aynı PR serisinde değişir. Kaynaklar AsilPOS deposunda: plan
`docs/09-KENYA-PERAKENDE.md` (K3, KP-16, KP-24, KP-45 … KP-49, KP-55), tasarım `docs/kenya/magaza-stok-tasarim.md` ve
eleştirisi. Bu iş yalnız belgedir; panelde uygulaması KP-46a (model ve eylemler) ve KP-46b (kasa uçları), ekranlar KP-48,
KP-49 ve KP-24. Ürünün kimliği KP-20'nin perakende kataloğundaki `perakende_urunler.id`'dir (o işin belgesi `docs/PERAKENDE-KATALOG.md`,
KP-20 birleşince ana dala girer).

## Sözleşme (kasadaki §4l ile birebir aynı)

### Uçlar

| Yöntem ve yol | Kim, ne zaman | Gövde | 200 yanıtı |
| --- | --- | --- | --- |
| `GET /api/panel/pos/baglanti` (var olan soru) | kasa, 10 dakikada bir | sorguya `stok` | yanıta `stok: { isaret, v }` |
| `GET /api/panel/pos/stok/isaret?sube=` | kasa, panelin söylediği aralıkla (3, 15 ya da 60 sn) | yok | `{ ok, stok: { isaret, v }, sonra, suren, simdi }` (Kısa stok sorusu) |
| `GET /api/panel/pos/stok/belgeler?sube=&kasa=&v=&devam=` | kasa, `stok.isaret` değişince | yok | `{ v, sube, simdi, isaret, depolar, belgeler, acik, devam }` |
| `POST /api/panel/pos/stok/belge/sonuc?sube=` | kasa, `kasada` sayımın farkını hesaplayınca | sayım sonucu | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/belge/durum?sube=` | kasa, belgeyi işleyemeyince | bekliyor ve nedeni | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/belge/uygulandi?sube=` | kasa, onaylı belgeyi uygulayınca | uygulanan ve uygulanmayan satırlar, yeni bakiyeler | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/ozet?sube=` | kasa, gün kapanınca, belge uygulamasından sonra, deneme bitince | stok özeti (KP-24) | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/belge/olaylar?sube=` | kasa, Yönetim › Stok'ta okutunca (KP-55; uygulaması sonra) | okutma olayları | `{ ok, simdi, yazilan, yinelenen }` |
| `GET /api/panel/pos/stok/uygulananlar?sube=&kasa=&v=4&belge=&devam=` | kasa, deneme bitmeden önce ve belgeleri geri getirirken | yok | `{ v, sube, simdi, belgeler, devam }` (Denemenin devri) |
| `POST /api/panel/pos/stok/gecis?sube=` | kasa, deneme bitince, deneme günü silinince, belgeler geri getirilince | gerçek olan belgeler ve düzeltilen sayım satırları | `{ ok, simdi, tekrar, yok, baskaKasa }` (Denemenin devri) |

- Hepsi kasanın şube anahtarıyla imzalıdır (öteki kasa uçlarıyla aynı imza, sorgu imzaya girer); oturumla açılmaz,
  önbelleğe alınmaz. **Şube yalnız imzadaki anahtardan bulunur.** Sorgudaki ve gövdedeki `sube` yalnız denetimdir:
  anahtarınkinden farklıysa 409 `wrong_branch`. Başka şubenin belgesi, kimliği bilinse de okunmaz ve yazılmaz (404
  `belge_yok`).
- Uçlar yalnız iş türü `perakende` ve `stok` özelliği açık şubede çalışır; öbür şubede 409 `perakende_degil`. Panelin
  hammadde uçları (`GET /api/panel/pos/stok/malzemeler`, `POST /api/panel/pos/stok/giris`) perakende şubeden 409
  `perakende_sube` döner.
- **Kasa kimliği** (`kasa`): kasanın kurulumda ürettiği, sır olmayan kalıcı kimliği (8–64 karakter, `[A-Za-z0-9_-]`; kasa
  açılışında panele giden `kasa.kimlik`). Anahtar şube başınadır; kimlik aynı şubedeki iki kasa sunucusunu ayırır. Panel
  belgeyi ilk çeken kimliği belgeye yazar; o belge başka kimliğe listede görünmez, başka kimlikle gelen bildirim 409
  `baska_kasa` alır. Panelin "Kasayı serbest bırak"ı uygulanmamış belgelerin sahipliğini de bırakır.
- **Gövdenin ortak alanları:** her POST'ta `v` (konuşulan sözleşme seviyesi: 1 … 5), `sube`, `kasa`. Olaylar dışında `anahtar`
  (8–80 karakter, `[A-Za-z0-9_-]`): kasa kaydı açarken üretir, her denemede aynıdır. Panel tekrarı her denetimden önce
  yanıtlar (`tekrar: true`). Aynı belge, sürüm ve bildirim türüne farklı anahtarla gelen ikinci bildirim de `tekrar: true`
  alır; ilk yazılan geçer. `durum`'da tekrar ölçüsü belge, sürüm, `neden` ve `sayi`dır: aynı sürüme başka nedenle ya da aynı
  nedenin başka sayısıyla (ürünlerin bir kısmı indi) gelen durum yazılır ve öncekinin yerine geçer.
- Her 200 yanıtı panelin saatini taşır: `simdi`. Kasa yalnız 200 ve `ok: true`'yu başarı sayar.
- Bütün alanların "yokken" kuralı kendi tablosundadır; zorunlu alan yoksa panel 400 `invalid` döner, `field` o alandır.
- **Sınırlar:** liste yanıtı en çok 1 MB (sıkıştırmasız); sonuç, uygulandı ve özet gövdesi en çok 1 MB, durum 4 KB,
  olaylar 64 KB (en çok 200 olay); aşan 413 `too_large`. Belge en çok 12.000 satırdır: `satirlar` ve `sifirla` toplamı
  (panel sayımı bitirirken `satirlar`'ı, onaylarken toplamı denetler; aşarsa "Sıfırla" seçilemez, bölüm sayımı önerilir).
  Satır sınırı tek başına sayfayı tutmaz (uzun barkod ve stok koduyla 12.000 satır 1 MB'ı aşabilir): panel sayımı
  bitirirken, mal kabulü ve çıkışı tamamlarken ve onaylarken belgenin kasaya giden biçimini de ölçer; 1 MB'dan zarf payı
  (32 KB) düşülünce sığmıyorsa eylem geri alınır ("kasaya tek parça gidemeyecek kadar büyük"). Böylece kasaya giden her
  belge tek sayfaya sığar. 10.000 satırlık sayım listede yaklaşık 700 KB, sonucu 250 KB; 10.000 ürünlük özet yaklaşık
  150 KB tutar. Belge listesi ve bildirimler şube başına dakikada 30 istek; olaylar ayrı sayılır, kasa kimliği başına
  dakikada 60; kısa stok sorusu da ayrı, şube başına dakikada 60; bağlantı sorusu bu sınırlara girmez. Aşan 429 ve `Retry-After` alır.
- **Bilinmeyen alan:** kasa yanıttaki bilmediği alanı ve satır dizisinin sonuna eklenmiş konumu yok sayar; panel gövdedeki
  bilinmeyen alanı reddeder (400 `invalid`, `field`). Bu yüzden kasa → panel gövdesine yeni alan yalnız seviye artınca
  girer ve kasa onu yalnız panelin bildirdiği seviye izin verince gönderir (Sürüm uyumu).

### Bağlantı sorusu (yalnız ekleme)

| Yön | Alan | Tür | Ne zaman gider | Yokken |
| --- | --- | --- | --- | --- |
| sorgu (kasa → panel) | `stok` | `0` ya da sözleşme seviyesi (`1`; `numune`'u bilen kasada `2`; depoları bilen kasada `3`; denemeyi devreden kasada `4`; `ortak_kod`'u bilen kasada `5`) | yalnız profili `perakende` olan kasada: defter açıksa seviye; sürüm belgeyi biliyor ama defter kapalıysa `0` | eski kasa ya da kafe kasası: panel perakende şubede "Kasanın sürümü stok belgesini desteklemiyor" der; kafe şubesinde hiçbir şey olmaz |
| yanıt (panel → kasa) | `stok: { isaret, v }` | `isaret`: metin, 1–32 karakter, `[0-9A-Za-z_-]`; `v`: panelin bildiği en yüksek sözleşme seviyesi (`1`; `numune`'u bilen panelde `2`; depoları bilen panelde `3`; denemeyi devralan panelde `4`; `ortak_kod`'u bilen panelde `5`) | yalnız şube `perakende` ve `stok` açıkken; belge hiç yokken `isaret: "0"` | `stok` yoksa (kafe şubesi, eski panel ya da okunamadı): kasa belge çekmez, yeni özet göndermez; bekleyen bildirimler kendi kurallarıyla gider. `stok` var ama `v` yoksa ya da tam sayı değilse kasa `1` sayar |

- `isaret` şubenin belgelerindeki en büyük `surum`dur; kasa yalnız eşitliğe bakar. Belge kasanın işini gerektiren duruma
  geçince (`kasada`, `onaylandi`), kasanın işi kalkınca (iptal, geri çekme, saymaya devam, geç gelen okutma) ve sayım, mal
  kabul ya da stok çıkışı açılıp kapanınca (KP-55) değişir. Tek tek okutmada değişmez. Depo eklemek, adını değiştirmek ya da arşivlemek
  işareti değiştirmez.
- Panel `stok`'a şubenin zaten okunan satırından karar verir; stok belgesi tablolarını yalnız perakende şubede okur.
  **Tuzla'nın ve Marina'nın bağlantı sorusu ve yanıtı bayt bayt aynıdır; sorularında stok tablosu okunmaz.** Okunamazsa
  alan gitmez, yanıtın gerisi döner.
- Panel son sorudaki `stok` değerini şubenin satırına yazar (yanıttan sonra, `ksurum` gibi).

### Kısa stok sorusu

`GET /api/panel/pos/stok/isaret`; sorgu yalnız `sube` (denetim). Bağlantı sorusu 10 dakikada bir gittiği için biten sayım ve
onaylanan belge kasayı o kadar bekletirdi; bu soru yalnız "yeni belge var mı" der, belge vermez, hiçbir şey yazmaz.

| Alan | Tür | Anlamı | Yokken |
| --- | --- | --- | --- |
| `ok` | `true` | kabul | kasa yanıtı geçersiz sayar |
| `stok` | `{ isaret, v }` | bağlantı yanıtındaki alanın aynısı; kasa ikisini aynı yerde saklar | kasa yanıtı geçersiz sayar |
| `sonra` | sayı (saniye) | sıradaki soruya kadar bekleme: şubenin bir belgesine ya da okutan telefonuna son 15 dakikada dokunulduysa 3, açık belge var ama durmuşsa 15, yoksa (ya da 48 saattir dokunulmadıysa) 60. Kasa 3 ile 300 arasına kırpar | 60 |
| `suren` | `true`/`false` | sürmekte olan iş var mı: son 15 dakikada bir belgeye ya da okutan telefona, ya da son 2 saatte açık bir belgeye dokunulduysa `true` | `true` |
| `simdi` | ISO an | panelin saati | okunmaz |

- Kasa yalnız `perakende` ve `stok` açıkken, panel bağlı ve şube seçiliyken sorar. Gün kapalıyken `suren` `false`
  gelince sormayı bırakır (son listede açık belge dursa da: unutulan taslak geceyi uyanık geçirtmez); gün açılınca, kasa
  yeniden başlayınca ya da bağlantı sorusu yeni işaret getirince yeniden başlar.
- `isaret` kasanın son işlediğinden farklıysa kasa belge listesini hemen çeker (Sıklık'taki bekleme kuralları aynen geçerlidir).
- 404 (eski panel): bir saat sorulmaz, belgeler bağlantı sorusuyla gelir. 409 `perakende_degil`, 401 ve 503: bir saat. 429:
  `Retry-After`. Ağ hatası ve 5xx: 30 sn'den başlayıp iki katına, en çok 15 dakika. Ağ hatası kasanın internet durumunu değiştirmez.

### Belge listesi

`GET /api/panel/pos/stok/belgeler`; sorgu `sube` (denetim), `kasa` (kasa kimliği), `v` (konuşulan seviye: kasanınki ile
panelin bağlantı yanıtındaki `v`'nin küçüğü), `devam` (isteğe bağlı: önceki sayfanın `devam`'ı; yoksa ilk sayfa).

| Alan | Tür | Zorunlu | Anlamı | Yokken |
| --- | --- | --- | --- | --- |
| `v` | tam sayı | evet | yanıtın seviyesi (kasanın istediği) | kasa yanıtı okumaz |
| `sube` | metin | evet | anahtarın şubesi | kasa yanıtı okumaz; kendi şubesi değilse de |
| `simdi` | ISO an | evet | panelin saati | kasa yanıtı okumaz |
| `isaret` | metin | evet | listenin işareti; kasa işini bitirince "işlendi" diye saklar | kasa yanıtı okumaz |
| `depolar` | dizi, en çok 100 | hayır (yalnız `v` 3 ve üstünde) | şubenin bütün iç depoları `{ id, ad, kod, aktif }`, arşivdekiler dahil (`aktif: false`); her sayfada. Kasa belgeleri işlemeden önce kendi depo listesine yazar; listede olmayanı silmez | kasa depo listesine dokunmaz |
| `belgeler` | dizi | evet | kasanın işi olan belgeler: `kasada` sayımlar ve `onaylandi` belgeler; önce mal kabul ve çıkış, sonra sayım, her grupta eskisi önce | kasa yanıtı okumaz |
| `acik` | dizi | hayır | açık belgelerin başlığı `{ id, tur, kapsam, yer, acildi }` (KP-55): `sayim` (sayılıyor), `mal_kabul` ve `cikis` (taslak). `kapsam` yalnız sayımda (`tam`, `bolum`); yalnız seçilen bölümleri sayan bölüm sayımında yoktur, çünkü kasa `bolum`'u kategori sayımı diye yazar; `yer` isteğe bağlı, belgenin iç deposunun adı (en çok 60 karakter; Mağaza'daki belgede yok). Adet ve beklenen yok (kör sayım). Kasa bilmediği türü atlar | kasada açık belge görünmez; `yer` yokken belge yersiz görünür (eski panel) |
| `devam` | metin, en çok 64 | hayır | sonraki sayfanın imleci: 1 MB'a sığmayan belge kaldı; kasa onu sorguda `devam` diye geri yollar, sıra aynı kalır | son sayfa |

Belge (`belgeler[]`); bozuk belge atlanır ve kasa durum bildirir, öbür belgeler işlenir:

| Alan | Tür | Zorunlu | Anlamı | Yokken ya da bozuksa |
| --- | --- | --- | --- | --- |
| `id` | tam sayı > 0 | evet | panelin belge kimliği; kasada hareketin `ref`'i ve `stock_docs_applied.panel_doc_id` | atlanır, `bicim` |
| `surum` | tam sayı > 0 | evet | belgenin kasaya dönük sürümü; bildirimler bunu geri söyler; kasada `stock_docs_applied.isaret` | atlanır, `bicim` |
| `tur` | `sayim`, `mal_kabul`, `cikis`, `transfer` | evet | belgenin türü | tanınmayan tür atlanır, `seviye` |
| `durum` | `kasada`, `onaylandi` | evet | `kasada` (yalnız sayım): farkı hesapla; `onaylandi`: uygula | atlanır, `bicim` |
| `onaylandi` | ISO an | `onaylandi`'da evet | panelin onay (mal kabul ve çıkışta tamamlama) anı | atlanır, `bicim` |
| `onaylayan` | metin, en çok 60 | hayır | onaylayanın görünen adı (kasanın denetim kaydı) | denetim kaydında "Asil yönetim paneli" |
| `neden` | `hasar`, `kayip`, `tedarikciye_iade`, `ic_kullanim`, `numune`, `diger` | hayır | çıkışın nedeni; `ic_kullanim` mağaza kullanımı, `numune` numune olarak verilen ürün (yalnız konuşulan seviye 2 ve üstünde: Sürüm uyumu) | `diger` |
| `depo` | tam sayı > 0 | hayır (yalnız `v` 3 ve üstünde) | belgenin yeri (iç depo): mal kabulde giriş yeri, çıkışta çıkış yeri, sayımda sayılan yer, transferde kaynak. Açılış sayımında bulunmaz | Mağaza (satış alanı); bozuksa atlanır, `bicim`; kasada tanımlı değilse `depo_yok` |
| `hedefDepo` | tam sayı > 0 | hayır (yalnız transferde) | transferin hedefi | Mağaza; kaynakla aynıysa atlanır, `bicim`; kasada tanımlı değilse `depo_yok` |
| `kapsam` | `tam`, `bolum` | sayımda evet | tam: şubenin bütün ürünleri; bölüm: seçilen kategoriler, ya da deponun seçilen bölümlerinin sayımı (kasa ayırt etmez: aşağıda) | atlanır, `bicim` |
| `kapsamUrunler` | perakende kimliği dizisi | `bolum`'de evet | kategorilerin bitiş anındaki ürünleri; deponun bölüm sayımında boş dizi | atlanır, `bicim` |
| `acilis` | boolean | hayır | açılış sayımı: hareket türü `acilis` | `false` |
| `bitti` | ISO an | sayımda evet | "Bitir" anı: sayılmayanların beklenen anı | atlanır, `bicim` |
| `egitim` | boolean | onaylı sayımda evet | kasanın sonucu hesapladığı kip (sonuç bildiriminden) | atlanır, `bicim` |
| `sayilmayanlar` | `degistirme`, `sifirla` | onaylı sayımda evet | onaydaki zorunlu seçim (varsayılan yok) | atlanır, `bicim` |
| `satirlar` | dizi | evet (boş olabilir) | aşağıdaki biçimde | atlanır, `bicim` |
| `sifirla` | dizi | `sayilmayanlar: sifirla` iken evet | `[perakendeId, barkod, sku, beklenen]`: sonuçtaki sayılmayanlar | atlanır, `bicim` |

| Belge | Satır (dizi, konumlar sabit) |
| --- | --- |
| sayım, `kasada` | `[perakendeId, barkod, sku, sayilan, ilkOkutma, sonOkutma]` |
| sayım, `onaylandi` | `[perakendeId, barkod, sku, sayilan, ilkOkutma, fark]`: yalnız onaylanan satırlar. `sifirla`'da, bitişten sonra belgeyle çıkmış sayılmayan ürün de burada, bitişteki adediyle gelir (`ilkOkutma` = `bitti`), `sifirla` listesinde olmaz: kasa ikisini aynı kuralla hesaplar |
| mal kabul, çıkış ve transfer, `onaylandi` | `[perakendeId, barkod, sku, adet]`: `adet` > 0, çıkışta kasa eksi yazar; transferde kaynaktan düşer, hedefe ekler |

- `perakendeId`: panelin perakende ürün kimliği (`perakende_urunler.id`; gün yükünde KP-20b'nin `perakendeId`'si, menüde
  KP-22'nin perakende kalemi). Ürüne bağlanmamış okutma (bilinmeyen barkod) kasaya gitmez.
- `barkod`, `sku`: ürünün katalogdaki barkodu ve stok kodu ya da `null`.
- **Eşleme (tek kural):** kasa belge satırını kendi ürününe önce perakende kimliğiyle, bulamazsa barkodla, sonra stok
  koduyla eşler. Böyle eşlenen ürün "kasada karşılığı olan" üründür: sonuçta, uygulamada ve bakiyelerde satırın
  `perakendeId`'siyle yer alır. Kasadan panele kendiliğinden giden listeler (`sayilmayanlar`, özetin `bakiyeler`'i) ise
  yalnız perakende kimliği yazılmış kasa ürünlerini kapsar: kimliği olmayan stoklu ürün yalnız `disarida` sayısına girer,
  "Sıfırla" ona dokunmaz.
- **Birim:** `adet`, `cift`, `takim` ve `paket` birimli ürün tam sayıyla belgeye girer; kesirli birimli ürün (`metre`, `kg`)
  girmez (panel okutmada "Bu ürün adetle sayılmıyor" der) ve `sayilmayanlar`'a da konmaz, sonuçta `disarida` sayısına
  girer. `sayilan` sıfır ya da artı, `fark` ve `beklenen` işaretli tam sayıdır. `ilkOkutma`, `sonOkutma` Unix ms (UTC, panel
  saati).

- **Deponun bölüm sayımı** aynı sözleşmeyle gider, yeni alan yoktur ve seviye değişmez (depolar için 3 yeter). `kapsam: "bolum"`,
  `kapsamUrunler: []`; `sayilan` deponun tamamıdır: `kasada` iken sayılan bölümlerin toplamı (kayıtlı ama okutulmamış ürün 0 ile gelir),
  `onaylandi` iken kasanın bildirdiği beklenen ile panelin bulduğu farkın toplamı. `ilkOkutma` hesabın anıdır; `sayilmayanlar` her zaman
  `degistirme`. Farkı 0 olan satır da gider: aynı onayla bölümler yazılır. Kasa bölümleri bilmez (MAGAZA-STOK.md › Bölüm sayımı).

### Bildirimler (kasa → panel)

Ortak alanlara ek olarak sonuç, durum ve uygulandı `belge` (belgenin `id`'si), `surum` (kasanın işlediği sürüm) ve `egitim`
(kasanın o anki deneme kipi) taşır; özet `egitim` taşır; olaylar `belge` taşır. "Zorunlu alan yok" her yerde 400
`invalid` ve `field` demektir; kasa böyle bir gövde göndermez.

| Uç | Alan | Tür | Anlamı | Yokken |
| --- | --- | --- | --- | --- |
| hepsi | `v` | tam sayı | konuşulan seviye | 400 `invalid` (`field: "v"`) |
| hepsi | `sube` | metin | kasanın şubesi (denetim; sorguda da) | 400 `invalid` (`field: "sube"`); eski kasa bu uçlara gelmediği için `null` geçişi yok |
| hepsi | `kasa` | metin | kasa kimliği | 400 `invalid` |
| olaylar dışı | `anahtar` | metin | kaydın tekrar anahtarı | 400 `invalid` |
| sonuç, durum, uygulandı, olaylar | `belge` | tam sayı > 0 | belgenin `id`'si | 400 `invalid` |
| sonuç, durum, uygulandı | `surum` | tam sayı > 0 | kasanın işlediği sürüm | 400 `invalid` |
| sonuç, durum, uygulandı, özet | `egitim` | boolean | kasanın deneme kipi | 400 `invalid` (gerçek güne karışmasın diye varsayılan yok) |
| `sonuc` | `satirlar` | `[perakendeId, beklenen, fark, hareketGordu]` dizisi | sayılan ve kasada karşılığı olan her ürün; `hareketGordu` 0 ya da 1 | 400 `invalid` (boş dizi olabilir) |
| `sonuc` | `sayilmayanlar` | `[perakendeId, beklenen]` dizisi | kapsamda olup sayılmayan, perakende kimliği yazılmış, birimi kesirli olmayan ve bitiş anında beklenen sıfır olmayan kasa ürünleri | 400 `invalid` (boş dizi olabilir) |
| `sonuc` | `kasadaYok` | perakende kimliği dizisi | kasada karşılığı bulunmayan sayılan ürünler (önce ürün listesine bakılır: "Sıklık") | boş dizi |
| `sonuc` | `disarida` | tam sayı | kapsamda olup sonuca giremeyen stoklu kasa ürünü sayısı (perakende kimliği yok ya da birimi kesirli) | `0` |
| `durum` | `durum` | `bekliyor` | belge kasada bekliyor | 400 `invalid` |
| `durum` | `neden` | `yeniden_hesap`, `egitim_degisti`, `urun_yok`, `onceki_belge`, `seviye`, `bicim` | aşağıdaki tablo | 400 `invalid` |
| `durum` | `sayi` | tam sayı | tutmayan satır sayısı (`yeniden_hesap`), kasada olmayan ürün sayısı (`urun_yok`) ya da bekleyen belge sayısı (`onceki_belge`) | ekranda sayı yazmaz |
| `uygulandi` | `an` | ISO an | uygulama anı, panel saatine çevrilmiş | 400 `invalid` |
| `uygulandi` | `uygulanan` | `[perakendeId, adet]` dizisi | yazılan hareket (işaretli; sıfırlama dahil) | 400 `invalid` (boş dizi olabilir) |
| `uygulandi` | `uygulanmayan` | `[perakendeId, neden]` dizisi | `urun_yok` (yalnız sayımda: kasada karşılığı yok), `hizmet` (kasada hizmet ürünü) ya da yalnız `v` 5 ve üstünde `ortak_kod` (yalnız sayımda: birkaç satır tek kasa ürününe düştü, farkı yazılamadı) | boş dizi |
| `uygulandi` | `bakiyeler` | `[perakendeId, miktar]` dizisi | etkilenen ürünlerin yeni bakiyesi | boş dizi; panel özeti bir sonraki özete dek değiştirmez |
| `uygulandi` | `depoBakiyeleri` | `[depoId, perakendeId, miktar]` dizisi, en çok 24.000 | yalnız `v` 3 ve üstünde: belgenin dokunduğu her depo ve ürün çiftinin yeni bakiyesi, sıfır dahil; Mağaza yazılmaz | `[]` |
| `ozet` | `an` | ISO an | bakiyenin okunduğu an, panel saatine çevrilmiş | 400 `invalid` |
| `ozet` | `neden` | `gun_sonu`, `belge`, `deneme_bitti` | özetin nedeni | 400 `invalid` |
| `ozet` | `gun` | `YYYY-AA-GG` | gün sonunda kapanan iş günü | ekranda gün yazmaz |
| `ozet` | `bakiyeler` | `[perakendeId, miktar]` dizisi | perakende kimliği olan bütün stoklu ürünler, sıfır dahil | 400 `invalid` (`deneme_bitti`'de boş dizi) |
| `ozet` | `depoBakiyeleri` | `[depoId, perakendeId, miktar]` dizisi, en çok 100.000 | yalnız `v` 3 ve üstünde, her özette: perakende kimliği olan ürünlerin sıfırdan farklı bütün depo bakiyeleri (tam liste). `bakiyeler` ürünün bütün yerlerdeki toplamıdır; Mağaza'nınki toplam eksi depolar | panel depo dağılımını "bilinmiyor" sayar; seviye 3'ün altındaki gövdede 400 `invalid` |
| `ozet` | `disarida` | tam sayı | perakende kimliği olmayan stoklu kasa ürünü sayısı | `0` |
| `olaylar` | `gonderim` | ISO an | kasanın saatiyle gönderim anı; her denemede imzadan hemen önce yazılır, kuyruk kaydında saklanmaz | 400 `invalid` |
| `olaylar` | `olaylar` | en çok 200 nesne | `{ id, perakendeId, barkod, adet, geriAlinan, bolum, kisi, zaman }` | 400 `invalid` |

| 200 yanıtı | Alan | Anlamı | Yokken |
| --- | --- | --- | --- |
| hepsi | `ok` | `true` | kasa başarı saymaz, artan beklemeyle yeniden dener |
| hepsi | `simdi` | panelin saati | kasa bu yanıttan saat farkı ölçmez, sonuncuyu kullanır |
| sonuç, durum, uygulandı, özet | `tekrar` | bildirim daha önce yazılmıştı | `false`; kasa için ikisi de başarıdır |
| olaylar | `yazilan`, `yinelenen` | yeni yazılan ve önceden yazılmış olay sayısı | olaylar yine gitmiş sayılır; ekranda sayı yazmaz |

- **Olay:** `id` kasanın ürettiği uuid (olayın tekrar anahtarı; aynı kimlik bir kez yazılır), `perakendeId` tam sayı ya da
  `null`, `barkod` okunan ham kod ya da `null`, `adet` sıfırdan farklı (eksi yalnız geri almada), `geriAlinan` geri alınan
  olayın kimliği ya da `null`, `bolum` en çok 40 karakter ya da `null`, `kisi` kasadaki kişinin görünen adı (en çok 60),
  `zaman` kasanın saatiyle ISO an. Panel olayı `zaman + (alış anı − gonderim)` ile kendi saatine çevirir; cihazı
  `kasa:<kasa kimliği>` yazar, kişi hesabı bağlamaz. `gonderim` kuyrukta beklemeyi saymasın diye her denemede yeniden
  yazılır (gövde her denemede kurulur). Olayda `id`, `adet` ya da `zaman` yoksa 400 `invalid` (`field: "olaylar"`); `perakendeId`
  ve `barkod` ikisi birden yoksa da; `geriAlinan` ve `bolum` yoksa `null`, `kisi` yoksa ekranda "Kasa" yazar.
- **Aynı kasa ürününe düşen satırlar (`sonuc`, `uygulandi`):** birden çok sayım satırı kasada tek ürüne eşlenirse (ör.
  barkodu bir panel ürününün, stok kodu ötekinin olan tek ürün) fark ürün başına bir kez hesaplanır: t* satırların en
  erken ilk okutması, ürünün farkı `Σ sayilan − beklenen(t*)`. Sonuçta perakende kimliği en küçük satır
  `beklenen(t*) − öbürlerinin sayılanı` ve ürünün farkını, öbürleri `beklenen = sayilan`, `fark = 0` taşır; her satırda
  `fark = sayilan − beklenen`. Kasa onaylı belgeyi sonuçtaki bölüşümle yeniden hesaplar ve ürüne tek hareketle yazar.
  `uygulandi`'da `uygulanan` satır başına, `bakiyeler` ürünün bakiyesiyle.
  **Böyle ürünün farkı yazılamıyorsa** (kasa 0.139.1) yalnız onun satırları uygulanmaz (`uygulanmayan`; konuşulan seviye 5'te `ortak_kod`, altında `urun_yok`), sayımın
  kalanı uygulanır; ürünün adedine dokunulmaz, "Sıfırla" da onu sıfırlamaz. Bölüştürülen beklenenin satır satır anlamı
  yoktur, yalnız toplamı doğrudur; panel ise satırları tek tek değiştirir. Dört hâl: bölüm sayımı (`kapsam`
  `bolum`, `kapsamUrunler` boş; "Sayımları topla" da böyle gider: panel deponun toplamını o beklenenden kurar), onaylanan
  farkı sonuçtakinden ayrılan satır (ör. "sayılan adetlerin içinde" yanıtı), onaylı belgede olmayan satır (reddedildi ya da adedi eksiye düştüğü için
  panel çıkardı: kasa ikisini ayıramaz; 0.139.1'den önce yalnız kalan satırın farkı yazılıyordu) ve satırların ilk okutmaları
  arasında ürünün hareket görmesi. Önce bu sayımların çoğu her onayda `yeniden_hesap` ile dönüyordu: yeni sonuç aynı bölüşümü
  verir, panel aynı rakamı yine değiştirir. Satır belgede duruyor ama kodu sonuçtan sonra değiştirildiği için artık bu ürüne
  eşlenmiyorsa sayım bir kez `yeniden_hesap` olur ve yeni eşlemeyle hesaplanır. Defter sonuçtan beri gerçekten değiştiyse (`sayilan − fark` kasanın bugünkü beklenenini tutmuyor)
  `yeniden_hesap` eskisi gibidir. Yapılacak: ürünün panelde ya da kasada yanlış yazılmış kodu düzeltilir, ürün yeniden sayılır.

| Bildirim | Panel ne yapar |
| --- | --- |
| `sonuc` | Belge `kasada` ve sürümü aynıysa satırlar yazılır, belge `incelemede` olur |
| `durum` `yeniden_hesap`, `egitim_degisti` | Sayım `kasada`'ya döner: sürüm artar, kasanın farkı silinir, yetkili yeniden onaylar |
| `durum` `urun_yok`, `depo_yok`, `onceki_belge`, `seviye`, `bicim` | Belgenin durumu ve sürümü değişmez; belgede "Kasa bekliyor" ve nedeni yazar (son gelen durum geçer). Belge listede kalır |
| `uygulandi` | Her zaman yazılır (kasanın defteri değişmiştir): belge `uygulandi` (eğitimde "Eğitimde uygulandı"); bu arada geri çekilmişse de yazılır ve işlem geçmişine "geri çekme geç kaldı" düşer. Yalnız başka kasa kimliği ve başka şube reddedilir |
| `ozet` | Anı panelin saatinden 10 dakikadan çok ileriyse 400 `invalid` (`field: an`): kasanın saati bozuktur, kabul edilse sonraki özetler eski sayılıp özet donardı. Anı saklanandan yeni değilse yok sayılır (`tekrar: true`); `egitim: true` özet gerçek özetin yerine geçmez; `deneme_bitti` ve her `egitim: false` özet deneme özetini siler (kuyrukta `deneme_bitti`'nin yerine gerçek özet geçmiş olabilir) |
| `olaylar` | Belge `sayiliyor` ya da `taslak` iken yazılır; `kasada` ya da `incelemede` iken "geç gelen" diye yazılır, sayım `kasada`'ya döner; onaydan sonra 409 `belge_kapali` |

| Neden | Anlamı |
| --- | --- |
| `yeniden_hesap` | Onaylı sayımda kasanın yeniden hesabı onaylanan farktan ayrıldı (en az bir satırda); hiçbir satır yazılmadı |
| `egitim_degisti` | Sonuç deneme kipinde hesaplandı, kasa şimdi gerçek kullanımda (ya da tersi); hiçbir satır yazılmadı |
| `urun_yok` | Onaylı mal kabul, çıkış ya da transferde en az bir ürünün kasada karşılığı yok (menü henüz inmedi ya da ürün satış dışı); hiçbir satır yazılmadı. Kasa ürün inince yeniden dener; ürün inmeyecekse yetkili belgeyi geri çeker ve o satır olmadan yeni belge açar |
| `depo_yok` | Belgedeki iç depo kasada tanımlı değil (liste yanıtındaki `depolar`'da yoktu); hiçbir satır yazılmadı. Kasa listeyi yeniden çekince dener |
| `onceki_belge` | Sayım, `urun_yok` ya da `depo_yok` ile bekleyen bir mal kabul, çıkış ya da transferin ardından gelir; o belge uygulanana ya da geri çekilene dek sayımın sonucu hesaplanmaz ve onaylı sayım uygulanmaz |
| `seviye` | Belgenin türü ya da bir alanın değeri bu kasa sürümünde yok |
| `bicim` | Belge okunamadı (zorunlu alan yok ya da biçim bozuk) |

### Hata kodları

| Kod | HTTP | Anlamı | Kasa ne yapar |
| --- | --- | --- | --- |
| `not_configured` | 503 | panelde kasa anahtarı tanımlı değil | saatte bir yeniden dener |
| `unauthorized` | 401 | imza tutmadı ya da anahtar hiçbir şubenin değil | saatte bir yeniden dener |
| `wrong_branch` | 409 `{ sube, expected }` | sorgudaki ya da gövdedeki şube anahtarınki değil | saatte bir; şube ya da anahtar değişince hemen |
| `perakende_degil` | 409 | şube perakende değil ya da `stok` kapalı | saatte bir; bağlantı yanıtında `stok` yeniden gelince hemen |
| `belge_yok` | 404 | belge bu şubede yok | kaydı düşürür |
| `belge_degisti` | 409 `{ durum, surum }` | belgenin sürümü ya da durumu değişti (iptal, geri çekme, saymaya devam, geç gelen okutma) | kaydı düşürür; yeni işaretle yeniden çeker |
| `baska_kasa` | 409 | belge başka kasa kimliğinin | kaydı düşürür; denetim kaydına uyarı |
| `belge_kapali` | 409 | belge okutmaya kapalı (onaylandı, uygulandı, iptal) | olayları düşürür; ekranda "yazılmadı (N)" |
| `invalid` | 400 `{ field }` | biçim; `field` ilk sorunlu alan (`v` dahil) | kalıcı: kayıt bekler, denetim kaydı |
| `too_large` | 413 | sınır aşıldı | kalıcı: kayıt bekler, denetim kaydı |
| `rate_limited` | 429 ve `Retry-After` | çok istek | `Retry-After` kadar bekler |
| `server_error` | 500 | panelde beklenmeyen hata | artan bekleme (30 sn … 30 dk) |
| (gövdesiz) | 404 | uç yok: eski panel | saatte bir yeniden dener |

### Saat ve sıra

- Panelin bütün anları UTC'dir: tekil anlar ISO 8601 (milisaniyeli, `Z` ile), satır dizilerindeki anlar Unix ms.
- Kasa saat farkını her 200 yanıtının `simdi`'sinden ölçer: `fark = simdi − (istek anı + yanıt anı) / 2`; panel anı −
  fark = kasa anı. İmzanın zaman penceresi (±300 sn) farkı zaten beş dakikanın altında tutar. `Date` başlığı saniyeliktir,
  kullanılmaz. Kasa sayım sonucunu hesapladığı farkı belge başına saklar ve onaylı belgeyi aynı farkla yeniden hesaplar;
  böylece ölçümdeki küçük oynama t* yakınındaki satışı farka sokup `yeniden_hesap` döngüsü doğurmaz. Saklanan fark yoksa
  (başka kurulum) o anki fark kullanılır.
- **İlk okutma anı** (t*): ürünün belgedeki geri alınmamış en eski olayının panel saatindeki anı. Geri alınan olay ve onu
  geri alan olay t*'a girmez: yanlışlıkla okutulup hemen geri alınan ürünün t*'ı asıl sayıldığı andır. Telefonun
  kuyruğundan gelen olayda cihazın saati ve ölçtüğü fark, kasadan gelende `zaman + (alış anı − gonderim)`, dosyadan
  yüklenende dosyadaki sayım zamanı. Telefondan ya da kasadan gelen olayın anı belgenin açılışından
  önceye düşmez (açılışa çekilir, cihazın saati ayrıca saklanır); dosyadan yüklenen sayım bu alt sınıra bağlı değildir. Elle adet
  düzeltmesi "geri al + yeni olay"dır; t* o ürünün kalan en eski olayıdır.
  `ilkOkutma` bu t*'dır, `sonOkutma` geri alınmamış en yeni olay.
- **Etkin an:** mal kabul ve çıkışta `onaylandi`, sayım satırında t*, sıfırlamada `bitti`; kasa saatine çevrilir, yazıldığı
  andan sonra olamaz (kasada `stock_moves.effective_at`; satış hareketinde boş).
- **Beklenen(t):** ürünün etkin anı (yoksa yazıldığı an) t ya da öncesi olan hareketlerinin toplamı. Sayımda fark =
  `sayilan − beklenen(t*)`: t*'dan sonraki satış, iade, mal kabul ve çıkış farka girmez.
- **Onaylı tam sayımda okutulan bazı ürünler listede olmayabilir:** bölümlere ayrılmış depoda, sayım sürerken giren ya da çıkan mal
  okutmalara karıştıysa panel o ürünü göndermez, stoğu değişmez. Alanlar aynıdır; listede olmayan ürün reddedilmiş sayılır.
- **Hareket gördü:** t* ± 2 dakikada ya da ilk ve son okutma arasında etkin anı olan hareket varsa 1.
- **Sıra:** kasa aynı listede önce onaylı mal kabul ve çıkışları (onay anına göre), sonra sayımları işler. Bekleyen mal
  kabul sayım sonucundan önce deftere girer; sayım sırasında tamamlanıp sonra uygulanan mal iki kez sayılmaz.
- **Sayılmayanları sıfırla** bitiş anındaki beklenene göre yazar: hareket `−beklenen(bitti)` (beklenen eksiyse artı).
  Bitişten sonraki mal kabul ve satış korunur.
- **Aynı belge iki kez uygulanmaz:** kasa `stock_docs_applied`'ı belge kimliğiyle tutar (birincil anahtar); uygulanan sürüm
  `isaret` sütunundadır. Uygulanmış belge yeniden gelirse yazılmaz; bildirimi gitmemişse yeniden kuyruğa girer.
- **Yarım uygulama da kilit de yoktur:** onaylı sayımda yeniden hesap tek satırda bile tutmazsa hiçbir satır yazılmaz
  (`yeniden_hesap`). Sayımda kasada karşılığı olmayan satır belgeyi bekletmez (sayımın sonucunda `kasadaYok` olarak
  onaydan önce görünmüştür): "uygulanmadı" diye bildirilir, kalanı uygulanır. **Mal kabul ve çıkışta** kasada karşılığı
  olmayan satır varsa belge hiç uygulanmaz, `durum` `urun_yok` ile bekler: ürün kasaya sonra inse de o adet kaybolmaz.
  Kasa, bekleyen `urun_yok` belgesi varken panel menüsünü uygulayınca ve gün açılınca listeyi birer kez yeniden çeker.
  Ürün inmeyecekse (satış dışı ürün kasaya gitmez) yetkili belgeyi geri çeker ve o satır olmadan yeni belge açar.
  Sıra kuralı bozulmasın diye böyle bir belge beklerken kasa sayımın sonucunu hesaplamaz ve onaylı sayımı uygulamaz
  (`durum` `onceki_belge`): sonradan uygulanan mal kabul, onu zaten saymış sayımın üstüne ikinci kez eklenmez. Hizmet
  ürünlü satır her belgede "uygulanmadı" (`hizmet`) diye bildirilir, kalanı uygulanır: hizmetin stoğu yoktur.
- **Geri çekme:** onaylı ama uygulanmamış belgeyi yetkili panelde nedenle geri çeker; belge listeden çıkar, işaret değişir.
  Kasa henüz uygulamadıysa hiçbir şey yazmaz; bekleyen bildirimi `belge_degisti` ile düşer. Kasa geri çekmeden önce
  uyguladıysa (bildirimi yoldaysa) uygulama geçerlidir: panel `uygulandi`'yı kabul eder; düzeltme yeni sayım ya da çıkış
  belgesiyle yapılır.

### Eğitim (deneme kipi)

- Kasa deneme kipindeyken de belgeyi çeker, hesaplar ve uygular; bildirimler ve özet `egitim: true` taşır. Panel bunları
  ayrı gösterir: belge "Eğitimde uygulandı", deneme özeti gerçek stok sayılmaz. Onay penceresi sonucu `egitim: true` olan
  sayımda, kasa seviye 4 konuşuyorsa sayımın deneme bitince kalacağını, yalnız deneme satışlarının silineceğini söyler;
  altındaysa "Kasa eğitim kipinde: bu sayım gerçek stoğa uygulanmaz" der ve kasa hâlâ denemedeyken denemeyi bitirmeden
  beklemeyi de söyler ([MAGAZA-STOK.md](MAGAZA-STOK.md) › Deneme sürerken uyarı).
- Onaylı sayımın `egitim`'i kasanın şimdiki kipinden farklıysa kasa uygulamaz (`egitim_degisti`): deneme bitince silinen
  defterle hesaplanmış fark gerçek deftere yazılmaz.
- Seviye 4 konuşan kasada "Denemeyi bitir" stoğu devreder (aşağıda): yalnız deneme satışları silinir, `gecis`'in andığı belge
  panelde "Uygulandı" olur. Aşağıdaki iki madde seviye 4'ün altındaki kasanın ve kasadaki temiz başlangıcın kuralıdır.
- "Denemeyi bitir" kasanın stok tablolarını boşaltır (`stock_docs_applied` ve depo bakiyeleri dahil; depo listesi kalır) ve `neden: deneme_bitti` özetini
  gönderir; panel deneme özetini siler (o özet kuyrukta gerçek özetle değiştirildiyse gerçek özet de siler). Eğitimde uygulanmış belge panelde öyle kalır, kasaya yeniden gitmez. Açılış sayımı
  gerçek kullanıma geçtikten sonra yapılır.

### Denemenin devri (seviye 4)

Deneme bitince yalnız deneme satışları silinir; denemede yapılan sayım, mal kabul, çıkış ve depo transferi kasada ve panelde
gerçek stok olarak kalır. İki uç bunun içindir ve **yalnız `v` 4 ile** konuşur; öbür uçlar 4'ü de kabul eder ve seviye
3'teki gibi yanıtlar. Bağlantı yanıtındaki `stok.v` 4 değilken kasa bu uçlara gitmez, yukarıdaki "Denemeyi bitir" kuralı
geçerlidir. İmza, şube, kasa
kimliği, hız sınırı (öbür bildirimlerle ortak, dakikada 30), hata kodları ve bilinmeyen alan kuralı öbür uçlarınkidir.

**`uygulananlar` (yalnız okur).** Bu kasanın uyguladığı belgeler, uygulama anına (eşitse kimliğe) göre. `belge=1,2,…` (en çok
100 kimlik) verilirse yalnız onlar, kimliğe göre: uygulanmışların yanında `onaylandi` ve `geri_cekildi` olanlar da, kasa kimliği
bu kasanınki ya da boşsa. Olmayan, başka şubenin ve başka kasanın belgesi yanıtta yoktur, hata değildir. Sayfa en çok 200 belge
ve 1 MB'dır, en az bir belge taşır; devamı varsa `devam` (sonraki isteğin sorgusuna aynen). Belge, listedeki onaylı belgenin
biçimindedir (seviye 3 alanları dahil); farkları:

| Alan | Değer |
| --- | --- |
| `durum` | belgenin bugünkü durumu: `uygulandi`, `onaylandi`, `geri_cekildi` |
| `egitim` | boolean, her türde: belge deneme stoğunda mı (gerçek olunca `false`) |
| `uygulandi` | ISO an; yalnız `durum` `uygulandi` iken |
| `reddedilen` | yalnız sayımda: yetkilinin onaylamadığı satırlar, `[perakendeId, barkod, sku, sayilan]` dizisi |
| `uygulanmayan` | `[perakendeId, neden]` dizisi (`urun_yok`, `hizmet`, `ortak_kod`): kasanın yazmadığı satırlar; sayılmış ama kasada karşılığı olmayan ürün de `urun_yok` ile |

**`gecis`.** Ortak alanlara (`v`, `sube`, `kasa`, `anahtar`) ek olarak, hepsi zorunlu:

| Alan | Değer | Bozuksa |
| --- | --- | --- |
| `an` | ISO an, panel saatiyle: denemenin bittiği, günün silindiği ya da geri getirmenin yapıldığı an. Bölünmüş mesajın her parçasında aynı | 400 `an`; panelin saatinden 10 dakikadan çok ileriyse de |
| `neden` | `deneme_bitti`, `gun_silindi`, `geri_yukle` | 400 `neden` |
| `belgeler` | `[belge, uygulama anı, [[perakendeId, uygulanmama nedeni]]]` dizisi: gerçek stok olan belgeler. Üçüncü değer yalnız belgenin `uygulandi` bildirimi panele ulaşmadıysa doludur, yoksa boş dizi | 400 `belgeler`; `gun_silindi`'de dolu dizi de |
| `duzeltmeler` | `[belge, perakendeId, beklenen, fark]` dizisi: sayım satırının yeni değerleri (artış değil, değerin kendisi). Ayrıntısı bilinmeyen sayım düzeltme taşımaz | 400 `duzeltmeler`; şubenin kataloğunda olmayan ürün ve sayım olmayan belge de |

- **Sınırlar:** en çok 500 belge, 20.000 düzeltme, 1 MB; aşan 413. Fazlası parçalara bölünür: her parça kendi `anahtar`'ıyla,
  hepsi aynı `an` ile. `uygulandi`'sı ulaşmamış belgeler ve düzeltmeleri ilk parçaya konur: 4. madde onları kasaya hiç
  döndürmez. Parçalar başka sırada gelse de sonuç aynıdır.
- **Panel tek işlemde yapar;** 400 alan mesajdan hiçbir şey yazılmaz:
  1. Mesajın andığı belgelerin hepsi bu `anahtar`'ı zaten saklıyorsa `tekrar: true`; hiçbir şey yazılmaz.
  2. Bu şubede olmayan ya da uygulanmış sayılamayan belge (iptal edilmiş, yeniden sayılan, onaylanmamış) `yok`'ta, başka
     kasanınki `baskaKasa`'da kimliğiyle döner; ikisi de gerçek olmaz, düzeltilmez, kasaya bağlanmaz, gerisi işlenir. Belgeyi
     `belgeler` ya da yalnız `duzeltmeler` ansın, kural aynıdır. Boş kasa kimliği `uygulandi`'daki gibi alınır.
  3. `belgeler`'deki belge gerçek olur (`egitim: false`) ve devrin anını saklar. Onaylı ya da geri çekilmişse uygulanmış
     da olur. Gerçek belge bir daha gerçek olmaz ve denemeye dönmez: geç gelen `uygulandi` `tekrar` alır. Düzeltmeler
     yazılır; satırı olmayan ürün sayılmamış satır olarak açılır. Bir ürünün düzeltmesi yalnız anı **daha yeni** bir mesajın
     düzelttiği aynı üründe atlanır: mesajlar ters sırada ya da parça parça gelse de hiçbir düzeltme kaybolmaz. Mağaza'nın
     uygulanmış gerçek açılış sayımlarından en eskisi açılış kalır, sonrakiler düz sayım olur.
  4. Yalnız `deneme_bitti`'de: bu kasanın (ya da kasa kimliği boş), denemede hesaplanmış, henüz uygulanmamış sayımları yeni
     sürümle `kasada`'ya döner; kasa farkı yeniden hesaplar, yetkili yeniden onaylar. Bu mesajın ya da önceki bir mesajın
     uygulanmış diye andığı sayım dönmez: kasa yalnız uyguladığı sayımı listeler ve düzeltir. Onaylıyken dönen sayımı sonraki
     bir mesaj anarsa panel önceki onayını ve satırlarını geri alır, sonra 3. madde işler. Araya giren geç okutma ve barkod
     eşleşmesi bunu değiştirmez: okutma belgede kalır, uygulanmış sayıma katılmaz, işlem geçmişi bunu yazar. Sayımı bu arada
     panelde bir kişi yeniden açtıysa, bitirdiyse, iptal ettiyse ya da onayladıysa yeni durumu geçerlidir (2. madde).
- **`gun_silindi`** yalnız düzeltir: `belgeler` boştur, hiçbir belge gerçek olmaz.
- Bakiyeler bu mesajda gitmez; `ozet`, `neden: belge` ile gider.
- Ortak örnek iki depoda da `tests/fixtures/stok-belgesi-panel.json`: `uygulananlar` ve `gecis`.

### Sürüm uyumu

- Sözleşme seviyesi bugün 5'tir. Pazarlık iki yönlüdür: kasa kendi seviyesini bağlantı sorusunda (`stok`), panel kendi
  en yüksek seviyesini yanıtta (`stok.v`) söyler. Kasa listede ve her gövdede ikisinin küçüğüyle (`v`) konuşur; panel o
  seviyede yanıtlar. Bilmediği seviyeye panel 400 `invalid` (`field: "v"`) döner; bu, kasa panelden yüksek seviyede
  konuşmadıkça olmaz. Panel → kasa yanıtına yeni alan seviye artırmadan eklenebilir (kasa yok sayar); kasa → panel
  gövdesine yeni alan ve anlamı değişen alan seviyeyi artırır. Seviye ya da kasanın derlemesi değişince kasa son işlediği
  işareti unutur ve listeyi bir kez çeker: eski sürümün `seviye` ya da `bicim` ile beklettiği belge güncellemeden sonra
  işaret değişmeden de işlenir.
- **Seviye 2: çıkış nedeni `numune`** (S-14). Kasa → panel gövdeleri seviye 1'dekiyle aynıdır; yalnız listedeki çıkışın
  `neden`'ine `numune` eklenir. Panel `numune`'u çıkış açarken yalnız kasanın son bağlantı sorusundaki seviyesi 2 ve
  üstüyken sunar ve kabul eder. Konuşulan seviyesi 1 olan listede (`v=1`) `numune` nedenli çıkış verilmez (belgeye kasa
  kimliği de yazılmaz): seviye 1 kasası onu `seviye` ile bekletirdi. Kasa seviye 2'yi bilen sürüme geçince konuşulan seviye
  değişir, kasa listeyi bir kez çeker ve belgeyi alır. Seviye 2'yi bilen kasa `numune` çıkışını öbür çıkışlar gibi uygular
  (hareket türü `cikis`).
- **Seviye 3: depolar ve depo transferi.** Mağazanın satış alanından ("Mağaza") ayrı izlenen iç depolar panelde açılır;
  kasa onları liste yanıtındaki `depolar`'dan öğrenir. Belgeye `depo` (mal kabulde giriş yeri, çıkışta çıkış yeri, sayımda
  sayılan yer, transferde kaynak) ve transferde `hedefDepo` eklenir; alan yoksa yer Mağaza'dır. Yeni tür `transfer` onaylı
  gelir ve tek işlemde uygulanır: satır başına kaynaktan eksi, hedefe artı iki hareket (tür `transfer`), ürünün toplamı
  değişmez, kaynakta yeterli stok aranmaz. Sayım yalnız kendi yerini sayar: beklenen miktar, hareket gördü işareti ve
  "Sıfırla" o yerin hareketlerinden hesaplanır; depo yokken sonuç seviye 2'dekiyle aynıdır. Satış, iade ve iptal her
  zaman Mağaza'dadır. Kasa → panel: `uygulandi` ve `ozet` gövdesine `depoBakiyeleri`, bekleme nedenlerine `depo_yok`
  eklenir; bunlar yalnız konuşulan seviye 3 ve üstünde gider. Panel yer seçimini ve transferi yalnız kasanın son bağlantı
  sorusundaki seviyesi 3 ve üstüyken sunar ve kabul eder; konuşulan seviyesi 3'ün altındaki listede `depolar`, transfer
  ve depolu belge verilmez (belgeye kasa kimliği de yazılmaz). İşaret değişmez: depo listesi belge çekimlerinde ve
  Yönetim › Stok açılınca tazelenir.
- **Seviye 4: denemenin devri.** `uygulananlar` ve `gecis` uçlarını açar (yukarıda); liste ve öbür gövdeler seviye 3'teki
  gibidir, seviye 1–3 konuşan kasa aynı yanıtları alır. Panel 4 numaralı gövdeyi duyurduğu seviyeden bağımsız kabul eder:
  duyuru 3'e indirilirse kasa seviye 3 konuşur, `gecis`'i 4 yeniden duyurulana kadar bekletir; yolda olan bildirimler yazılır.
- **Seviye 5: uygulanmama nedeni `ortak_kod`.** Kodu iki panel ürününde olan kasa ürününün sayımda yazılamayan satırları
  (yukarıda "Aynı kasa ürününe düşen satırlar") `uygulandi`'nın `uygulanmayan`'ında `urun_yok` yerine `ortak_kod` ile gider;
  konuşulan seviye 5'in altındayken eskisi gibi `urun_yok`. Liste ve öbür gövdeler seviye 4'teki gibidir; `uygulananlar` ve
  `gecis` 4 ile konuşulmayı sürdürür, `gecis` ulaşmamış `uygulandi`'nın satırlarını kendi nedenleriyle taşır. Panel nedeni her
  seviyede kabul eder.
- Panel kasanın seviyesini son bağlantı sorusundan bilir. Perakende şubede `stok` hiç gelmediyse belge ve Stok ekranı
  "Kasanın sürümü stok belgesini desteklemiyor; kasa güncellenince kendiliğinden alır", `0` geldiyse "Kasada stok kapalı
  (şube profili kasaya henüz ulaşmadı)" der. Belge yine açılır, biter ve onaylanır; kasa destekleyince çeker. Kasada stok
  sonradan kapanırsa ayrı bildirim gitmez: panel bunu bir sonraki sorudaki `stok=0`'dan görür.
- Stok belgesini uygulayan kasa sürümü (KP-16b) profil seviyesini bir artırır: profili varsayılan olmayan kasa onu
  bilmeyen derlemeye inmez, dönmez, Merkez'den almaz. Kafe kasasında bu denetim hiçbir şeyi engellemez.

### Sıklık

- **Kısa stok sorusu:** aralığı panel söyler (3, 15, 60 sn); kasa bir şey sürmüyorken ve gün kapalıyken sormaz.
- **Belge listesi:** kendi zamanlayıcısı yok. Bağlantı yanıtındaki ya da kısa sorunun yanıtındaki `stok.isaret` kasanın son işlediğinden farklıysa işaret
  başına bir kez; yanıtta `devam` varsa aynı turda sonraki sayfa (sayfa başına bir) ve işaret ancak son sayfa işlenince
  "işlendi" sayılır. Ayrıca kasanın derlemesi ya da konuşulan seviye değişince bir kez; `urun_yok` ya da `depo_yok` ile bekleyen belge
  varken panel menüsü uygulanınca ve gün açılınca birer kez (o sırada süren tur varsa bitince; kasa arada kapansa da açılınca).
  Biten sayımın sonucu hesaplanmadan önce, sayılan bir ürün kasada yoksa ve menü işareti uygulanandan farklıysa ürün listesi
  bir kez çekilir (§4e; süren çekim beklenir); alınamazsa ya da ürün yine yoksa sonuç `kasadaYok` ile yazılır, liste için
  bekletilmez. Başarısızlıkta (bu yeniden denemede de) aynı işaret için 2 dk, 10 dk, sonra bağlantı sorusu başına bir (10 dk); 401, gövdesiz 404, 409 ve 503 saatte bir; 429 `Retry-After` kadar. Elle: Yönetim ›
  Stok açılınca (en sık 60 sn; saatlik beklemeye ve `Retry-After`'a uyar) ve "Panelden belgeleri al" ile (en sık 30 sn;
  saatlik beklemeyi aşar, çünkü anahtar ya da şube düzeltilmiş olabilir; `Retry-After`'ı aşmaz). Gün kapalıyken de (gece
  sayımı).
- **Sonuç, durum ve uygulandı** yalnız çekilen belgenin işinden doğar; giden kutusundan gider, internet yokken denenmez.
- **Özet:** gün kapanınca, belge uygulamasından sonra (aynı turda bir) ve deneme bitince birer kez; kuyrukta tek bekleyen
  (yenisi eskisinin yerine). Panel son 24 saatte bağlantı yanıtında `stok` göndermediyse özet gitmez, bekler.
- **Okutma olayları (KP-55):** kullanıcı işlemi; 20 olayda ya da 2 sn'de bir toplu, giden kutusundan. Ayrı sınırla
  sayılır (kasa kimliği başına dakikada 60), belge listesinin ve bildirimlerin payını yemez.
- Kafe kasasında, profil perakende değilken, `stok` kapalıyken, panel bağlantısı ya da şube yokken yeni istek doğmaz (stok
  sonradan kapanırsa kuyrukta kalan bildirimler gider). Site bağlantısı (`LAFFOGATO_URL`) gerekmez; stok belgesi siteye
  gitmez.

### Yokken

- **Kafe şubesi (Tuzla, Marina):** kasanın sorusu ve panelin yanıtı bayt bayt aynı; kasa bu uçlara hiç gitmez; panel stok
  belgesi tablolarını okumaz.
- **Eski kasa** (perakende şubede KP-16b'den önceki sürüm): sorguda `stok` yok, yanıttaki `stok`'u okumaz. Belgeler panelde
  bekler; panel "Kasanın sürümü stok belgesini desteklemiyor" der.
- **Kısa stok sorusu yokken** (eski kasa sormaz, eski panel 404 der): belge ve onay kasaya en geç 10 dakikada, bağlantı sorusuyla
  iner.
- **Eski panel:** yanıtta `stok` yok; kasa belge çekmez, özeti kuyrukta tek kayıt olarak bekletir. Uç yoksa (gövdesiz
  404) saatte bir yeniden dener.
- **Panel bağlantısı ya da şube yok, profil perakende değil, `stok` kapalı:** kasada yeni istek doğmaz.

## Panelde (KP-46a, KP-46b)

- **Depo bölümleri hatta yoktur:** panel depodaki stoğu kendi içinde bölümlere ayırır ([MAGAZA-STOK.md](MAGAZA-STOK.md) §16); kasaya
  giden ve kasadan gelen hiçbir alan bölümden söz etmez.
- **Belge durumları** (KP-46a): sayım `sayiliyor`, `kasada`, `incelemede`, `onaylandi`, `uygulandi`, `iptal`,
  `geri_cekildi`; mal kabul ve çıkış `taslak`, `onaylandi`, `uygulandi`, `iptal`, `geri_cekildi`. Kasaya yalnız `kasada` ve
  `onaylandi` gider; `sayiliyor` ve `taslak` belgenin yalnız başlığı `acik`'te (depo transferi hariç). İptal onaydan önce, geri çekme onaydan
  sonra ve uygulamadan önce yapılır; ikisi de nedenlidir ve stoğa etkisizdir.
- **Belgenin kasa sütunları:** `kasa_kimligi` (belgeyi ilk çeken kasanın kimliği; anahtar değil, sır belge tablosuna
  girmez), `surum` (şubenin ortak artan dizisinden; belge kasanın işini gerektiren duruma geçişte (`kasada`, `onaylandi`)
  ve kasanın işini kaldıran ya da açık listeyi değiştiren her olayda (iptal, geri çekme, saymaya devam, geç gelen okutma,
  sayımın, mal kabulün ya da stok çıkışının açılıp kapanması) yeni değer alır; `incelemede` ve `uygulandi` geçişi ve `durum` bildirimi
  sürümü değiştirmez),
  `egitim` (kasanın bildirdiği), `cekildi_at` (listenin belgeyi son verdiği an; ekranda "Kasa aldı").
- **Bağlantı ucu** (`src/app/api/panel/pos/baglanti/route.ts`): `stok` alanına zaten okunan şube satırından karar verir;
  yalnız iş türü perakende ve `stok` açıkken belge tablosunu tek sorguyla okur (en büyük `surum`). Sorgudaki `stok`
  değerini yanıttan sonra şubenin satırına yazar (`noteKasaSurum` gibi). Altın test: Tuzla'nın ve Marina'nın yanıtı bayt
  bayt aynı ve sorularında stok tablosu okunmaz.
- **Şube ve yetki:** uçlar şubeyi `posRequestCaller`'ın imzadan bulduğu anahtardan alır; sorgudaki `sube` yalnız
  denetimdir (`wrongBranchBody`). Test: Marina'nın anahtarıyla `?sube=nairobi` istek Kenya'nın belgesini almaz. Mağaza
  eylemleri şubeyi belgeden alır; "Tümü"de ve kafe şubesinde stok belgesi açılamaz.
- **Yazım:** her bildirim tek veritabanı işleminde yazılır ve işlem geçmişine girer (belge, sürüm, satır sayısı; satır
  içerikleri değil). Sunucu günlüğüne tek satır: anahtarın şubesi, uç, belge, sürüm, sonuç.
- **Kasanın durumu:** belgede son `durum` bildirimi (neden, sayı, an) tutulur; aynı sürüme başka nedenle gelen yenisi
  öncekinin yerine geçer, sürüm değişince silinir.
- **Özet:** şube başına son gerçek ve son deneme özeti saklanır; gerçek özet ya da `deneme_bitti` gelince deneme özeti
  silinir; Stok ekranı (KP-24) kalan, tükenen, eksiye düşen ve son
  sayım tarihini ondan gösterir, stok değerini yalnız yöneticiye. Panel defter tutmaz; özet kasanın bakiyesinin kopyasıdır.
- **Hammadde uçları:** `GET /api/panel/pos/stok/malzemeler` ve `POST /api/panel/pos/stok/giris` perakende şubeden 409
  `perakende_sube` (kafe şubelerinde bugünkü gibi; [ASILPOS.md](ASILPOS.md) › Kasadan mal girişi).
- **İç depolar (seviye 3):** depolar `magaza_depolari`'dadır (şube başına en çok 50, ad tekil, satır silinmez; kullanılmayan
  depo arşivlenir); kimliği kasada `stock_locations.id` olur. Belgenin yeri `magaza_stok_belgeleri.depo_id` (transferde
  kaynak), transferin hedefi `hedef_depo_id`; boşsa Mağaza. Liste `depolar`'ı her sayfada şubenin bütün depolarından
  (arşivdekiler dahil) aynı veritabanı işleminde yazar ve baytını sayfanın bütçesinden düşer.
- **Açılış kapısı:** yer seçimi ve depo transferi yalnız şubede İç depolar açıkken ve kasanın son bağlantı sorusundaki
  seviyesi 3 ve üstüyken açılır; değilse "Kasanın sürümü depoları bilmiyor: kasa güncellenince depo seçilebilir ve depo
  transferi açılabilir". Konuşulan seviyesi 3'ün altındaki listede transfer ve depolu belge ikinci kat olarak geri tutulur:
  kilitlenmez, kasa kimliği yazılmaz; kasa seviye 3'e geçince listeyi bir kez çeker ve alır.
- **Denemenin devri:** `gercek_oldu_at` (göç 0157) belgenin gerçek olduğu devrin anıdır (mesajın `an`'ı); denemede uygulanmamış
  belgede boştur. `kasa_bildirimleri.gecis` tekrar anahtarlarını (en çok 64) ve hangi ürünün hangi anda düzeltildiğini,
  `kasa_bildirimleri.devir` devrin kasaya döndürdüğü onaylı sayımın önceki onayını ve satırlarını tutar (geç okutmanın verdiği
  yeni sürüme taşınır, kişinin eylemiyle düşer).
  Gerçek olan depo belgesi panelde bölümlerine de ayrılır; kasa bölüm bilmez, yanıt değişmez ([MAGAZA-STOK.md](MAGAZA-STOK.md) §16).
- **Özetin depo dağılımı:** `magaza_stok_ozetleri.depo_bakiyeleri` (`[depoId, perakendeId, miktar]`; yalnız şubenin deposu
  ve ürünü, sıfırsız, sıralı). Seviye 3 özeti tam listeyi yazar; alan yokken ve seviye 2 özetinde NULL ("bilinmiyor").
  `uygulandi`'nın `depoBakiyeleri` her çifti yazar, sıfırsa siler, NULL dağılıma dokunmaz. Deneme özeti silinirken dağılımı
  da silinir. `bakiyeler` ürünün toplamı kalır; Mağaza'nınki toplam eksi depolar.
