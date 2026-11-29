# Tasarım: Menü ve fiyat yönetimi her yerden

Sahibin istekleri (28 Kasım 2026 gece, Tuzla şubesine AsilPOS kurarken; kelimesi kelimesine):

1. "lafpos.laffogato.net'ten kasa kısmından da ürün ekle çıkar yapabileyim, fiyat vs.; ve eşitle sen de kasa ile hemen
   (laffogato Tuzla için lafmaliyet ve mobil uygulama, site ile de eşitle)."
2. "lafmaliyet yazanları da 'Asil yönetim paneli' olarak değiştir."
3. "Oradan da (panelden) ürün, fiyat ekleme çıkarma gibi işlemler yapılsın; kasada da anlık değişsin veya yenile deyince
   değişsin, nasıl öneriyorsan."

Üç sistemi ilgilendirir: **site** (`okanberk-dev/laffogato`, laffogato.net), **Asil yönetim paneli** (`okanberk-dev/lafmaliyet`,
ladmin.laffogato.net) ve **kasa** (`okanberk-dev/lafpos`: AsilPOS kasa programı ve AsilPOS Uzaktan, lafpos.laffogato.net).
Bu belge yalnız tasarımdır; kod değişmedi. Uygulama küçük PR'larla yapılır (§12).

> **29 Kasım 14:00, sahibin kararı:** kasa menüyü panelden alacak; laffogato.net menünün kaynağı olmaktan çıkıp panelin
> beslediği yüz olacak ([sube-urunleri.md](sube-urunleri.md) §8). Bu belgedeki "tek kaynak site" (K1) geçiş bitene dek
> bugünkü durumu anlatır; §12'nin adımlarından kasanın laffogato.net'ten menü çekmesine dayananlar (A4'ün kalanı, C3) o
> plana göre yeniden değerlendirilir.

Belge koda bakılarak yazıldı: panel `ay-sonu-motor` dalının ucu (main'in 28 Kasım hâli ve birleşmeyi bekleyen dallar),
kasa main `2a7960d` (#204), site main `ba38bdd` (#303). Belgedeki fiyatlar ve adlar uydurmadır. Sahibe soru sorulmadı:
her açık noktada önerilen seçenek **KARAR** olarak yazıldı; gerekçesi ve sonradan nasıl çevrileceği §15'te.

## Özet

- **Tek kaynak site kalır.** Uygulamada, webde ve kasalarda satılan her ürünün adı, fiyatı, menüde olup olmadığı ve
  şubedeki Satışta / Tükendi'si sitenin veritabanındadır. Değişiklik nereden yapılırsa yapılsın önce siteye yazılır;
  kasa, panel ve uygulama oradan alır. İki yerde ayrı fiyat tutulmaz.
- **Asil yönetim paneli günlük arka ofistir:** ürün ekle (sitede de açar), menüden kaldır, fiyat (taban ve şube fiyatı),
  Tükendi. Sitenin kendi paneli (laffogato.net/admin) içerik için kalır: görsel, açıklama, alerjen, sıra.
- **Uzaktan (telefon) site ürünlerinde paneli kullanır.** İlk adımda panelde doğru ekranı açan bağlantı; son hâlde
  Uzaktan bulutu yeni, ayrı anahtarlı bir uçla panele yazar, panel siteye yazar. Kasaya komut gitmez: kasanın anahtarı
  fiyat yazamaz kuralı korunur, kasa kapalıyken de çalışır.
- **Yalnız kasada satılan ürün** (karaoke saati, etkinlik ücreti) kasada ve Uzaktan'da yönetilir: Uzaktan'a
  "Düzenle" (ad, fiyat, KDV, kategori) ve "Kaldır" komutları eklenir.
- **Kaldırmak silmek değildir.** Site ürünü "menüden kaldırılır" (sitede yeni durum); satış geçmişi, raporlar ve şube
  fiyatı geçmişi kalır, geri konabilir. Silme yalnız sitenin panelinde, yalnız kaldırılanlardan, uyarıyla.
- **Kasaya yansıma:** gün açıkken çoğunlukla 20–30 saniye, art arda değişiklikte en geç ~1,5 dakika; yeni ürün de
  (bugün 15 dakikaya kadar sürebilir) bir buçuk dakikaya iner. Kasaya "Menüyü yenile" gelir. Senkron bütçesine (kasa
  `AGENTS.md` kural 6) yeni istisna gerekmez.
- **Ad:** kasa ve Uzaktan arayüzünde "lafmaliyet" ve "ladmin" yerine "Asil yönetim paneli"; panelin kendi başlığı da.
  İç adlar, ortam değişkenleri ve sözleşme alanları değişmez.
- **Sitesi olmayan işletme (yeni müşteriler; §16):** site bağı yalnız L'Affogato'nun iki şubesindedir; başka her
  kurulumda kapalı doğar, kurulum ve dağıtım onu vermez, arayüzde açma anahtarı yoktur (S1). Orada menünün kaynağı
  kasadır: Uzaktan kasa ürünü komutlarıyla yönetir; panelden kasaya yazım çok işletmeli panelle gelir.
- Uygulama 12 PR ve bir ön adım (S1; §12, §16). İlki kasada yalnız kasa ürününün Uzaktan'dan düzenlenmesi ve
  kaldırılması (S).

## 1. Amaç, kapsam, sözlük

### 1.1 Amaç

Sahip ürün eklemeyi, menüden kaldırmayı ve fiyat değiştirmeyi üç yerden yapabilsin: Asil yönetim paneli, AsilPOS Uzaktan
(telefon) ve kasa. Hangisinden yaparsa yapsın değişiklik uygulamaya, webe (Tuzla), panele ve bütün kasalara
kendiliğinden geçsin; kasada beklemek istemeyen "Yenile" desin. Her ekran değişikliğin ne zaman nereye geçeceğini
söylesin.

### 1.2 Kapsam

- Site ürünleri (menü kalemleri): ekle, menüden kaldır / geri koy, fiyat (taban ve şube fiyatı), Tükendi (bugünkü yol),
  sonraki adımda sitedeki ad ve kategori.
- Yalnız kasa ürünleri: ekle (var), düzenle ve kaldır (Uzaktan'a eklenir).
- Yansıma: kasa, uygulama, web, panel; "Yenile".
- Ad değişikliği: "lafmaliyet" → "Asil yönetim paneli".

### 1.3 Kapsam dışı (bilerek)

- **Görsel yükleme** panelden: ayrı iş (KALANLAR.md › L11, kasa K6). Yeni ürünün görseli, açıklaması ve alerjeni
  sitenin panelinde girilir; panel bağlantı verir.
- **Seçenek fiyatları** (şurup, ekstra shot, alternatif süt): bugünkü gibi menüdeki üç kalemin taban fiyatı; şubeye göre
  değişmez.
- **Şubeye özel menü** (bir ürünün yalnız bir şubenin menüsünde olması): K21.
- **Tuzla'ya (taban fiyata) ileri tarihli fiyat:** K14, sonraya.
- **ModPOS:** kasası hâlâ ModPOS olan şubenin fiyatı elle girilir (panelin Kasaya işle listesi, değişmez).
- Reçete, maliyet, stok: panelin işi, değişmez.

### 1.4 Sözlük

| Terim | Anlamı |
| --- | --- |
| **Site kalemi** | Sitedeki menü kalemi (`menu_items`, kimlik `mnu-0011`). Ad, kategori, KDV, görsel, alerjen, M ve L fiyatı taşır. Kimlik bir daha verilmez. |
| **Taban fiyat** | Kalemin kendi fiyatı (`priceMinor`, `priceMinorL`). Ana şubenin (Tuzla) ve kendi fiyatı olmayan her şubenin fiyatıdır; uygulama ve web bunu satar. |
| **Şube fiyatı** | Bir şubenin bir andan itibaren kendi fiyatı (`menu_item_branch_prices`; silinmeyen satırlar). Bugün yalnız Tuzla dışındaki şubelere yazılır. |
| **Ana şube** | Sitenin `HOME_BRANCH`'ı: `tuzla`. Uygulama, web, gel-al, kurye ve karaoke bu şubenindir. |
| **Yalnız kasa ürünü** | Kasada açılmış, sitede olmayan ürün (`products.extSource` boş; kasanın ekranında "Yerel ürün"). Uygulamada ve webde yoktur. |
| **Satışta / Tükendi** | Bir şubede satılıyor mu. Şube başınadır (`menu_item_availability`, 21 Kasım 2026). Geçicidir. |
| **Menüde** | Sitenin "Menüde göster" bayrağı (`menu_items."isActive"`, okumada `onMenu`). Kapalıysa hiçbir şubede, uygulamada ve webde satılmaz. Sitenin listesindeki tek dokunuşluk "Tükendi" bugün bunu kapatır. |
| **Menüden kaldırılmış** (yeni) | Ürün emekli: menüde değil, sitenin listesinde "Kaldırılanlar"da, kasanın satış ekranında yok, panelde pasif. Satış geçmişi ve şube fiyatı geçmişi durur; "Menüye geri koy" ile döner (§6.1). |
| **Silinmiş** | Sitede kalıcı olarak silinmiş kalem. Şube fiyatı ve Satışta satırları da gider (`on delete cascade`). Önerilmez. |
| **Asil yönetim paneli** | ladmin.laffogato.net (bu depo). Maliyet, reçete, fiyat, menü, kasa raporu. İç adı `ladmin`, deposu lafmaliyet. |
| **Yönetim konsolu** | yonetim.laffogato.net: şube, kasa kurma, lisans, yönetici hesapları; yalnız asıl yönetici. Menü ve fiyatla ilgisi yok. |
| **Sitenin paneli** | laffogato.net/admin: sitenin içerik yönetimi (görsel, açıklama, alerjen, sıra, kampanya). |
| **AsilPOS Uzaktan** | lafpos.laffogato.net: kasayı telefondan izleme ve yönetme. Üye rolleri: sahip, yönetici, yalnız görür (izleyici). |
| **Sinyal** | Kasanın gün açıkken 20 saniyede bir sorduğu `GET /api/pos/orders/version`; içindeki `menu` değeri şubenin menüsü değişince değişir. |

## 2. Bugünkü durum

### 2.1 Kim ne yapabiliyor (işlem × yüzey)

Sütunlar: **Sitenin paneli** (laffogato.net/admin/menu), **Asil yönetim paneli**, **Kasa** (Yönetim › Ürünler),
**Uzaktan** (Uzaktan yönetim › Menü). Sitenin dosyaları laffogato deposunda, kasanınkiler `okanberk-dev/lafpos`'ta.

| İşlem | Sitenin paneli | Asil yönetim paneli | Kasa | Uzaktan |
| --- | --- | --- | --- | --- |
| Ürün ekle | **Var.** `/admin/menu/yeni` → `createMenuItemAction` (`src/app/admin/menu/actions.ts`) → `createMenuItem` | **Siteye yok.** Yalnız panel ürünü (`createProduct`, `src/server/actions/products.ts`). Sitede açılmış kalem için "Panelde aç ve bağla" (`createProductsFromSite` → `createLinkedProducts`, `src/server/site-menu/link.ts`) | **Yalnız kasa ürünü** (`POST /api/admin/products`, `menu.yonet`). "Sitede ürün ekle" sitenin paneline bağlantı (`src/pages/admin/MenuAdmin.tsx`) | **Yalnız kasa ürünü** (`urun.ekle` → `POST /api/admin/products`; `src/pages/kontrol/MenuDuzeni.tsx`) |
| Menüden kaldır / sil | **Var, iki yol:** listede "Tükendi" menünün bayrağını kapatır (her şube; `setMenuItemActiveAction`); "Sil" kalıcı (`deleteMenuItemAction` → `deleteMenuItem`) | **Yok.** "Menüde aktif"i kapatmak sitede yalnız Tuzla'nın Tükendi'sidir (`POST /api/panel/menu {isActive:false}`; site `planAvailabilityWrite`). `deleteProduct` yalnız panel ürününü siler, geçmişi olanı reddeder | Kasa ürünü: "Kaldır" (`DELETE /api/admin/products/:id`: satıldıysa gizler, satılmadıysa siler). Site ürünü kaldırılamaz (409), yalnız "Gizle" | **Yok.** Yalnız `urun.gorunum` ile kasada gizle |
| Ad değiştir | **Var** (form, `updateMenuItemAction`) | Yalnız panelin kendi adı; sitedeki adı bilerek yazmaz (`docs/SITE-MENU.md`) | Kasa ürünü: **var** (`PATCH /api/admin/products/:id {name}`). Site ürünü: 409 `synced_field`; kısa ad (kasa alanı) var | **Yok** |
| Fiyat (taban, Tuzla) | **Var** (form; koşullu yazım, `src/lib/admin/menu-sale-guard.ts`) | **Var, bağlı üründe:** fiyat hücresi `updateProductPrice`, ürün kartı `saveRecipe`, toplu `applyBulkPrices` → `POST /api/panel/menu {priceMinor, priceMinorL, expect}` | Kasa ürünü: **var** (`PATCH … {price, priceL}`). Site ürünü: 409 `synced_field`; site de kasanın anahtarına 403 `forbidden` verir | **Yok** |
| Şube fiyatı (Marina) | **Yok** (ekranı yok) | **Var:** Fiyatlar › Şube fiyatı (`setBranchPrice`), toplu (`applyBranchPrices`) → `POST /api/panel/menu {branch, branchPrice}`; seçenek kalemleri hariç | **Yok** (alır) | **Yok** |
| İleri tarihli fiyat | **Yok** | Yalnız şube fiyatında: en çok 90 gün ileri, varsayılan sonraki iş günü 05:00. **Tuzla (taban) için yok:** site ana şubeye `branchPrice`'ı 400 `branch` ile reddeder | Alır: `nextPriceAt`, o anda +5 sn eşitleme (`server/jobs.ts` `schedulePriceSync`) | **Yok** |
| Tükendi / Satışa aç | Listede tek dokunuş **menünün bayrağıdır** (her şube, "Menüden, siteden ve uygulamadan gizlenir"); şubelerin kendi Tükendi'si yalnız görünür | Siparişler › Tükenenler (`setSoldOut`, personel dahil) ve ürün kartı → Tuzla'nın satırı | Tükenen ürünler ve bar ekranı (`POST /api/sync/products/:id/availability`, `urun.tukendi`) → önce site, kendi şubesinin satırı; internet yoksa giden kutusu | `urun.satis` → kasaya komut → kasa siteye |
| Kasada göster / gizle | — | — | **Var** (`hidden`, kasa alanı) | `urun.gorunum` |
| Görsel | **Var** (form; sürümlü adres) | **Yok** (L11 planlı) | Site ürünü: 409. Kasa ürününe yalnız sitenin adresi | `urun.gorsel` (yalnız kasa ürünü; ekranda düğmesi yok) |
| Kategori | **Var** (12 sabit kategori; form, toplu `set_category`) | Yalnız panelin kategorisi | Kasa ürünü: var. Site ürünü: 409 | Yalnız eklerken seçilir |

### 2.2 Bir yazım nereye ve ne zaman yansıyor (bugün)

| Yazılan | Web ve QR menü | Uygulama | Panel | Kasa, gün açık | Kasa, gün kapalı |
| --- | --- | --- | --- | --- | --- |
| Kalemin fiyatı ya da menü bayrağı (sitede ya da panelden) | Hemen (`pub:menu` önbelleği düşer) | Menü yanıtı CDN'de en çok 2 dk (`s-maxage=60`, `stale-while-revalidate=60`) + uygulamanın önbelleği 2 dk; sipariş anındaki fiyat her zaman canlı | Sitenin pingiyle saniyeler içinde | Sinyal ≤ 20 sn, sonra eşitleme; işaret eşitlemeleri arası en az 60 sn (`MARKER_SYNC_MIN_MS`): **~20 sn – 1,5 dk**. Fiyat imzalı okumadan, CDN'siz | Gün açılınca bir kez |
| Şubenin Tükendi satırı | O şubenin QR'ı hemen | Yalnız Tuzla'nınki görünür | Ping | Yalnız o şubenin kasası, aynı süre | Gün açılınca |
| Şube fiyatı satırı | QR: anı geçince ilk görüntüleme | Uygulama Tuzla'yı satar: etkilenmez | Yazımın yanıtıyla | Yazılınca bir eşitleme; anı gelince +5 sn bir eşitleme daha | Gün açılınca |
| **Yeni kalem** | Hemen | ≤ ~4 dk | "Yalnız sitede" listesine düşer, kendiliğinden bağlanmaz | Sinyal gelir ama yeni ürün yalnız herkese açık listeden oluşur; liste CDN'de eskiyse **15 dakikalık yoklamaya kalır: 1–17 dk** | Gün açılınca |
| Silinen kalem | Hemen | ≤ ~4 dk | Bağı kaldırılır, fiyat kalır | Tükendi ("sitede satışta değil" kilidi); satış ekranında gri kalır | Gün açılınca |
| Kasa ürünü (kasada) | — | — | Gün sonunda adıyla (eşleşme gerekir) | Hemen | Hemen |
| Uzaktan komutu | — | — | — | Kasa 5 dk'da bir uğrar; komuttan sonra 10 dk boyunca dakikada bir: **≤ 5 dk** | Kasa açılınca, 24 saat içinde |

### 2.3 Bilinenlerde düzeltilenler

Göreve verilen bilgilerin çoğu doğru çıktı (şubeler, anahtarların kapsamı, kasanın fiyat yazamaması, sinyal ve 15
dakikalık yoklama, Uzaktan'ın komut listesi). Kodda farklı ya da eksik görülenler:

1. **Panelden "pasif" ürün sitede menüden kalkmaz.** 21 Kasım'dan beri panelin `isActive:false` yazımı yalnız Tuzla'nın
   Satışta satırını kapatır; Marina satmaya devam eder. Panelin kalemi bütün şubelerde menüden kaldıracak bir yolu yok
   (site `planAvailabilityWrite`).
2. **Sitenin listesindeki "Tükendi" her şubeyi kapatır** (menünün bayrağı). Kasada bu ürün "sitede satışta değil"
   kilidiyle gri görünür, kasiyer açamaz.
3. **Kasa herkese açık menüyü şubesiz okur** (`server/sync/laffogato-menu.ts` › `fetchPublicMenu`). Site 23 Kasım'dan
   beri `?branch=` kabul ediyor; kullanılmadığı için Marina'da Tuzla'da tükenmişken açılan yeni ürün Marina'ya hiç gelmez
   ve Tuzla'da tükenen ürün Marina'da "CDN eski" sayılır.
4. **Yeni ürün kasaya 15 dakikaya kadar gecikebilir.** CDN bayatlığı denetimi (`cdnStale`) yalnız kasada zaten olan
   ürüne bakar.
5. **Tuzla'ya ileri tarihli fiyat yazılamaz** (site ana şubenin `branchPrice`'ını reddeder); ileri tarih yalnız Marina'da.
6. **Kasada kasa ürününün fiyat değişikliğinin denetim kaydı** fiyat yazımıyla aynı işlemde değil ve eski / yeni fiyatı
   yazmıyor (`server/routes/admin.ts` › `PATCH /products/:id` → `changed(…, { action: 'menu.price' })`). Kural 4 ve 5'e
   aykırı; §12 A1'de düzelir.
7. Silme sitede şube fiyatı ve Satışta satırlarını da siler (`on delete cascade`): panelin "Eski fiyattan satılanlar"
   raporu o kalemin geçmişini kaybeder.
8. Uzaktan bulutunun siteye de panele de anahtarı yok; kasanın açılış verisinde ürünün fiyatı ve site kimliği var
   (`ProductDTO.price`, `extId`), şube kimliği yok (yalnız adı: `branchName`).
9. Sitenin kasa şubeleri ayarının (Vercel'de, kasa deposunda adı `SITE_SUBELER_ENV`) 28 Kasım gece `marina,tuzla`
   yapıldığı bildirildi; Vercel'deki değer bu belge için okunmadı.

## 3. Hedef

### 3.1 İlke ve yüzeylerin rolü

- **Veri sitede.** Site ürünlerinin bütün alanları sitededir; panel ve kasa kopya tutar. Panelin kendi verisi (reçete,
  maliyet, panel adı, panel kategorisi) ve kasanın kendi alanları (istasyon, kısa ad, renk, porsiyon, gizli, kasa adı)
  bugünkü gibi kendilerinindir.
- **Asil yönetim paneli günlük arka ofis:** ürün ekle, menüden kaldır / geri koy, fiyat, şube fiyatı, Tükendi. Siteye
  panelin anahtarıyla yazar (her şube adına konuşabilir).
- **Sitenin paneli içerik için:** görsel, açıklama, alerjen, sıra, etiket. Fiyat ve ekleme orada da kalır (sahibin alışık
  olduğu yol), ama belgeler ve ekranlar panelin yolunu önerir.
- **Uzaktan telefondan:** site ürününde panelin yolunu kullanır (önce bağlantı, sonra panel uçları); kasa ürününde kasaya
  komut.
- **Kasa:** kasa alanları, Tükendi, kasa ürünleri. Site ürününün adına ve fiyatına dokunmaz; panele bağlantı verir.

### 3.2 Hedef tablo

Kalın yazılanlar yeni. Adım numaraları §12'dendir.

| İşlem | Sitenin paneli | Asil yönetim paneli | Kasa | Uzaktan |
| --- | --- | --- | --- | --- |
| Ürün ekle (her yerde satılacak) | Var (değişmez) | **"Sitede de satılsın": sitede kalem açar ve panel ürününü bağlar (B1, B2)** | **"Asil yönetim panelinde ürün ekle" bağlantısı (B2)** | **Önce panele bağlantı (A4), sonra yerinde (D2)** |
| Ürün ekle (yalnız kasada) | — | — | Var | Var |
| Menüden kaldır / geri koy | **"Menüden kaldır" ve "Kaldırılanlar"; Sil yalnız oradan (C1)** | **Ürün kartında ve Site menüsü'nde (C2)** | Kaldırılan ürün satış ekranından çıkar (C3); site ürününe panel bağlantısı (A4) | **Önce bağlantı (A4), sonra yerinde (D2)** |
| Kasa ürününü kaldır | — | — | Var | **`urun.kaldir` (A1)** |
| Ad, kategori (site ürünü) | Var | **"Sitedeki adı" ve sitenin kategorisi (E1)** | Bağlantı (A4) | Bağlantı (A4) |
| Ad, kategori, KDV (kasa ürünü) | — | — | Var | **`urun.duzenle` (A1)** |
| Fiyat (taban, Tuzla) | Var | Var; bildirim yansıma süresini söyler (A3) | Bağlantı (A4) | **Önce bağlantı (A4), sonra yerinde (D2)** |
| Şube fiyatı (Marina) | — | Var | Bağlantı (A4) | **Önce bağlantı (A4), sonra yerinde, "Hemen" ya da "Yarın 05:00" (D2)** |
| Kasa ürününün fiyatı | — | — | Var; denetim kaydı eski → yeni, tek işlemde (A1) | **`urun.duzenle` (A1)** |
| İleri tarihli fiyat | — | Şube fiyatında var; Tuzla'da yok (K14) | Alır | Şube fiyatında (D2) |
| Tükendi / Satışa aç | Var | Var | Var; **Tuzla kasasında "uygulamada ve webde de" notu (C3)** | Var |
| Kasada göster / gizle | — | — | Var | Var |
| Yenile | — | Siteyle eşitle (var) | **"Menüyü yenile" her kullanıcıya (A4)**; Siteyle eşitle (var) | Kasaya komut değil; sitenin yazımı kasaya sinyalle gider |

### 3.3 Sahibin üç isteği nasıl karşılanıyor

| İstek | Karşılayan satırlar ve adımlar |
| --- | --- |
| 1. Uzaktan'dan ekle, çıkar, fiyat; kasa, panel, uygulama ve siteyle hemen eşitlensin | Uzaktan sütunu: kasa ürünü A1; site ürünü A4 (panelde doğru ekran) ve D2 (yerinde). Eşitleme: site tek kaynak; panel ping'le saniyeler içinde, kasa gün açıkken ~1 dk (A4 ile yeni ürün de), web hemen, uygulama ≤ ~4 dk (§5) |
| 2. "lafmaliyet" yerine "Asil yönetim paneli" | §9; A2 (kasa ve Uzaktan), A3 (panelin kendi başlığı ve metinleri), C1 (sitenin olay kaydındaki adı) |
| 3. Panelden ürün ve fiyat ekle / çıkar; kasada anlık ya da Yenile ile | Panel sütunu: B2 (ekle), C2 (kaldır), var olan fiyat ve şube fiyatı. Kasa: sinyalle kendiliğinden, "Menüyü yenile" ile hemen (A4); ekranlar süreyi yazar (A3, A4) |

## 4. Akışlar

Her akışta: kim yazar, hangi uç, hata olursa kullanıcı ne görür, nasıl geri alınır. Metinler öneridir, uygulamada
kısaltılabilir ama anlamı korunur.

### 4.1 Fiyat değiştir: Tuzla (taban fiyat), panelden

1. Yönetici Asil yönetim panelinde Ürünler'de fiyat hücresini, ürün kartını ya da Fiyatlar › Toplu değiştir'i
   ("Tümü (taban fiyat)") kullanır. Yalnız siteye bağlı üründe siteye gider.
2. Panel → site: `POST /api/panel/menu {id, priceMinor ya da priceMinorL, actor, expect}`, panelin anahtarıyla, şube
   söylemeden (Tuzla). En çok 8 sn. (Var; `src/server/site-menu/push.ts` › `pushSaleChange`.)
3. Site yazar (koşullu), olay kaydına "Asil yönetim paneli · Ad" (C1'den önce "Yönetim paneli · Ad"), fiyat listesi
   tarihinin hatırlatmasını işaretler, `pub:menu`'yu düşürür: web ve QR hemen, panele ping, kasaların sinyali değişir.
4. Panel sitenin döndürdüğü kalemi yazar, fiyat geçmişine kaynak ve kişiyle ekler; kasası ModPOS olan şube için Kasaya
   işle listesine yazar (değişmez).
5. Bildirim (A3): "Fiyat sitede değişti. Webde hemen, uygulamada birkaç dakika içinde; AsilPOS kasalarında gün açıkken
   yaklaşık bir dakikada, gün kapalıysa gün açılınca." ModPOS'lu şube varsa bugünkü Kasaya işle cümlesi de.
6. Kasalar: sinyal ≤ 20 sn → imzalı okuma → yeni fiyat. Kendi şube fiyatı olan şube (Marina'da o kalemin satırı varsa)
   etkilenmez. Açık adisyondaki kalem eski fiyatında kalır (§8).
7. Uygulama: CDN ve kendi önbelleği nedeniyle ≤ ~4 dk; sepet eski fiyattaysa sipariş anında site 409 `total_changed`
   verir, uygulama yeni toplamı gösterir.

**Hatalar** (var olan metinler, `docs/SITE-MENU.md` › Sorun giderme): siteye ulaşılamadı → hiçbir şey yazılmaz,
"Tekrar dene"; 8 sn zaman aşımı → "değişiklik sitede yapılmış olabilir", panel siteyi hemen yeniden okur; 409 `stale` →
"Bu ürün sitede bu arada değişti (sitede şimdi …)", panel güncel değeri yükler.
**Geri alma:** eski fiyatı yeniden yazmak (fiyat hücresinin bildirimindeki "Geri al", toplu değişiklikte Fiyatlar ›
Geçmiş › "Değişikliği geri al"). Aynı yoldan gider.

### 4.2 Fiyat değiştir: Marina (şube fiyatı), panelden

1. Yönetici Fiyatlar › Şube fiyatı (`?sekme=sube&sube=marina`) › Değiştir: M, L, Geçerlilik (varsayılan sonraki iş günü
   05:00; "Hemen" de seçilebilir: site en çok 5 dk geçmişi kabul eder), ya da "Taban fiyata dön".
2. Panel → site: `POST /api/panel/menu {id, branch: "marina", branchPrice: {priceMinor, priceMinorL, effectiveFrom}, actor}`.
3. Site satırı ekler; aynı an ve fiyatla gelen ikinci istek güvenlidir (yeniden gönderim). Olay kaydı, `pub:menu`.
4. Marina'nın sinyalindeki `menu` özeti gelecekteki satırları da kapsar: kasa hemen eşitler, `nextPriceAt`'i okur, o
   andan 5 sn sonra bir kez daha eşitler (gün açıkken). Gece geçen an gün açılınca uygulanır.
5. Uygulama ve web (Tuzla) etkilenmez; Marina'nın QR menüsü anı geçince yeni fiyatı gösterir.

**Hatalar:** 400 `branchPrice.effectiveFrom` ("Geçerlilik 5 dakikadan eski ya da 90 günden ileri olamaz"); 409 `stale`
("Bu anda başka bir fiyat var"; panel kopyasını sitenin satırlarıyla yeniler). **Geri alma:** anı gelmemiş satır
"İptal"; yürürlükteki satırın yerine yeni satır ("Taban fiyata dön" ya da eski fiyat). Var olan yol, değişmez.

### 4.3 Ürün ekle: her yerde satılacak (panelden; B1, B2)

1. Yönetici Ürünler › Yeni ürün'de "Sitede de satılsın (uygulama, web ve AsilPOS kasaları)" anahtarını açık bırakır
   (site bağlantısı kuruluysa ve site `writes.create` duyurduysa varsayılan açık). Alanlar:
   - **Sitede:** ad (sitenin müşteriye yazdığı ad; 1–120), sitenin kategorisi (sitenin listesinden, `categories`), M ya
     da tek fiyat, isteğe bağlı L, KDV ("Menünün varsayılanı" ya da %20), "Menüde hemen görünsün" (varsayılan açık).
   - **Panelde:** bugünkü Yeni ürün alanları (panel adı varsayılan olarak sitedeki ad, panel kategorisi, boy satırları).
2. Panel önce kendi denetimlerini yapar (aynı ad + boy panelde var mı; sitenin kopyasında aynı adlı ve kaldırılmamış kalem
   var mı: varsa "Sitede aynı adla bir ürün var: … Onu bağlayın ya da başka ad yazın", istek gitmez).
3. Panel → site: `POST /api/panel/menu/items` (yeni; §6.1) gövdede `requestId` (panelin ürettiği UUID, pencere açıkken
   sabit). En çok 8 sn.
4. Site kalemi açar (yeni kimlik), olay kaydına "Asil yönetim paneli · Ad", `pub:menu`'yu düşürür; 201 ve kalem.
5. Panel aynı istekte `createLinkedProducts` ile panel ürün(ler)ini açar ve kaleme bağlar (menü kilidi; var olan çekirdek),
   sonra reçete kartını açar. İşlem geçmişi: "Yeni ürün (sitede de açıldı)".
6. Bildirim: "Latte Fıstıklı sitede açıldı. Webde hemen, uygulamada birkaç dakika içinde, kasalarda gün açıkken bir iki
   dakikada görünür. Görsel ve açıklama için sitenin panelini aç." (bağlantı `laffogato.net/admin/menu/<id>/duzenle`).
7. Kasalar: sinyal → eşitleme → herkese açık liste işarete bağlı adresle CDN'siz okunur (A4) → ürün oluşur, sitenin
   kategorisine ve seçenek gruplarına göre. ≤ ~1,5 dk.

**Hatalar:**
- Siteye ulaşılamadı (istek gitmedi, 5xx): "Siteye ulaşılamadı; ürün eklenmedi. Tekrar dene." Hiçbir şey yazılmaz.
- Zaman aşımı: "Site geç yanıt verdi; ürün sitede açılmış olabilir. Tekrar dene güvenlidir (aynı ürün ikinci kez
  açılmaz)." Pencere açık kalır, Tekrar dene aynı `requestId`'yi gönderir; site aynı kalemi 200 ile döner.
- 409 `duplicate_name`: yukarıdaki "aynı adla" metni, sitenin kalemine "Panelde aç ve bağla" bağlantısıyla.
- Site açtı ama panel ürünü açılamadı (panelin kendi hatası): "Ürün sitede açıldı ama panelde açılamadı: … Ürünler ›
  Site menüsü › Yalnız sitede'den 'Panelde aç ve bağla' ile tamamla." Kalem sitede kalır; kasa ve uygulama onu satar.

**Geri alma:** "Menüden kaldır" (4.5). Yeni kalem silinmez.

### 4.4 Ürün ekle: yalnız kasada (var olan yol)

- Kasa: Yönetim › Ürünler › Yerel ürün. Hemen.
- Uzaktan: Uzaktan yönetim › Menü › Menü düzeni › Ürün ekle (`urun.ekle`). ≤ 5 dk; kasa kapalıysa açılınca (24 saat).
- Panel bu ürünü gün sonunda adıyla görür; maliyet için panelde aynı adla reçete ya da eşleştirme gerekir (var olan
  "eşleşmeyen ürün" yolu).
- Pencerede bir cümle (A1): "Yalnız bu kasada satılır; uygulamada ve webde görünmez. Her yerde satılacak ürünü Asil
  yönetim panelinden ekleyin." (B2'den sonra panelin Yeni ürün'üne bağlantı.)

### 4.5 Ürünü kaldır: site ürünü (menüden kaldır; C1, C2, C3)

Üç ayrı şey var; ekranlar üçünü karıştırmaz:

| | Ne zaman | Nerede geçerli | Geri alma | Geçmiş |
| --- | --- | --- | --- | --- |
| **Tükendi** | Bugün bitti, yarın gelir | Yalnız o şube | Satışa aç | Değişmez |
| **Menüden kaldır** | Artık satmıyoruz | Her şube, uygulama, web | Menüye geri koy | Değişmez; ürün pasif |
| **Sil** (önerilmez) | Yanlışlıkla açılmış, hiç satılmamış | Her yer | Yok | Sitede şube fiyatı ve Satışta satırları gider |

Menüden kaldır, panelden:

1. Yönetici ürün kartının Site menüsü kartında ya da Ürünler › Site menüsü'nde "Menüden kaldır"a basar. Onay: "Latte
   Fıstıklı menüden kalkar: uygulamada, webde ve bütün kasalarda satılmaz. Geçmiş satışlar ve raporlar değişmez; Menüye
   geri koy ile dönersiniz." Bir kalemin M ve L'si birlikte kalkar.
2. Panel → site: `POST /api/panel/menu {id, archived: true, actor}` (yeni alan; §6.1).
3. Site `archivedAt`'i yazar ve menünün bayrağını kapatır (tek işlem), olay kaydı, `pub:menu`.
4. Panel: bağlı satırlar `active = false`, `showOnMenu = false`; bağ **kalır** (geri koyma ve fiyat geçmişi için).
   İşlem geçmişi "Menüden kaldırıldı".
5. Kasa (C3): kalem `archived` gelince ürün satış ekranından çıkar (`products.ext_removed_at`), Yönetim › Ürünler'de
   "Siteden kaldırılanlar" süzgecinde durur. Eski kasa onu bugünkü gibi gri "sitede satışta değil" gösterir.
6. Uygulama ve web: kalem menüde yok (≤ ~4 dk uygulamada); sipariş anında site reddeder.

**Hatalar:** bugünkü yazım hataları (ulaşılamadı, zaman aşımı, 404). Açık adisyonda bu ürün varsa kalem olduğu gibi
ödenir; yeni eklenemez. **Geri alma:** "Menüye geri koy" → `{archived: false}`: menüde, her şubede Satışta (şubelerin eski
Tükendi satırları silinmediyse onlar geçerli), panelde aktif ve QR'da, kasada satış ekranında.

Sitenin panelinde (C1): listede "Tükendi"nin yanına "Menüden kaldır", üstte "Kaldırılanlar" süzgeci; "Sil" yalnız
Kaldırılanlar'da, onayında: "Kalıcı olarak silinir; şube fiyatı geçmişi de gider ve panelle kasadaki bağ kopar. Artık
satmıyorsanız silmeyin, kaldırılmış bırakın."

### 4.6 Kasa ürünü: fiyat, ad, kaldır (A1)

1. Uzaktan › Menü › Menü düzeni'nde kasa ürünlerinin listesi (açılış verisinden, `extSource` boş ve hizmet olmayan),
   satırda "Düzenle" ve "Kaldır". Site ürünlerinde bu düğmeler yok (A4'te panel bağlantısı).
2. Düzenle penceresi: ad, kategori, fiyat (₺), L fiyatı (boşsa tek boy), KDV (0 / 10 / 20). Yalnız değişen alanlar
   gönderilir. Komut `urun.duzenle {id, ad?, kategori?, fiyat?, fiyatL?, kdv?}`.
3. Kaldır onayı: "Satışı varsa kasada gizlenir (geçmiş raporlar bozulmaz, Gizli ürünler'den geri açılır); hiç
   satılmadıysa silinir." Komut `urun.kaldir {id}`.
4. Bulut rolü denetler (`uyeYapabilir`: sahip ve yönetici; yalnız görür hayır), kasa sürümünün komutu tanıdığını
   (`KontrolDurumu.turler`) denetler, imzalar, kuyruğa koyar. Ekranda "Bekliyor".
5. Kasa ≤ 5 dk içinde alır, iç istekle `PATCH /api/admin/products/:id` ya da `DELETE /api/admin/products/:id`'ye gider
   (yetki `menu.yonet`; yönetici kasada müdür sayılır). Siteden gelen ürüne 409: "Bu ürün siteden geliyor: Asil yönetim
   panelinde değiştirin."
6. Denetim kaydı aynı işlemde: "Uzaktan (e-posta) Karaoke saati fiyatını değiştirdi: 400,00 → 450,00 ₺". Sonuç bir
   sonraki nabızla Uzaktan'a: "Uygulandı" ya da "Reddedildi (neden)".

Kasanın kendi ekranında (Yönetim › Ürünler) aynı işlemler bugün de var; A1 yalnız denetim kaydını düzeltir.
**Geri alma:** eski değeri yeniden yazmak; gizlenen ürün "Gizli ürünler › Göster" (`urun.gorunum`) ve Satışa aç.

### 4.7 Uzaktan'dan site ürünü: fiyat, ekle, kaldır

**Ara adım (A4):** Uzaktan'ın Menü sekmesinde site ürününün satırında "Fiyatı değiştir", "Menüden kaldır"; Menü
düzeni'nde "Her yerde satılacak ürün ekle". Hepsi Asil yönetim panelini yeni sekmede, doğru yerde açar:

- `https://ladmin.laffogato.net/panel/urunler/site-kalemi/<site kimliği>?sube=<şube>`: panel bağlı ürünü bulur; ana
  şubede ürün kartına, başka şubede Fiyatlar › Şube fiyatı'na (kalem seçili), bağlı ürün yoksa Site menüsü › Yalnız
  sitede'ye yönlendirir (A3). Yönetici olmayan kendi ana ekranına düşer.
- Ekle: `/panel/urunler/yeni` (B2'den sonra "Sitede de satılsın" açık gelir; öncesinde Site menüsü).

**Son hâl (D1, D2):** aynı işlemler Uzaktan'da yerinde.

1. Üye Menü sekmesinde site ürününde "Fiyatı değiştir"e basar. Pencere dükkânın şubesine göre:
   - **Ana şube (Tuzla):** M ve L. Uyarı: "Bu fiyat uygulamada, webde ve kendi fiyatı olmayan şubelerde de geçerli olur
     (taban fiyat)." Kendi fiyatı olan şubeler listelenir.
   - **Başka şube (Marina):** M ve L, Geçerlilik "Hemen" (varsayılan) ya da "Yarın 05:00". "Yalnız Marina'da geçerli."
2. Tarayıcı → Uzaktan bulutu `POST /api/kontrol/menu` (oturum; dükkân başlığı). Bulut: oturum ve rol (sahip ya da
   yönetici; yalnız görür ve parolalı giriş hayır), saatlik sınır, dükkânın şube kimliği (kasanın açılış verisinden,
   A4'te eklenir) → panele `POST /api/asilpos/uzaktan/menu`, yeni anahtarla imzalı, gövdede üyenin e-postası ve rolü.
3. Panel: imza, e-posta etkin bir **panel yöneticisinin** mi (değilse 403: "Bu işlem Asil yönetim panelinde yönetici
   hesabı ister (aynı e-posta)."), sonra arayüzün kullandığı çekirdekle siteye yazar: ana şubede taban (4.1), başka
   şubede şube fiyatı (4.2). Görülen fiyat (`seen`) panelin kopyasından farklıysa yazmaz: 409 "Fiyat bu arada
   değişmiş (şimdi 205 ₺); yeniden bakın."
4. Yanıt eşzamanlıdır (en çok ~10 sn): "Sitede değişti · kasaya gün açıkken yaklaşık 1 dakikada geçer." Satır, kasanın
   özeti yeni fiyatı gösterene dek "Sitede 205 ₺ · kasada henüz 195 ₺" der.
5. Kayıtlar: panelin İşlem geçmişi "Fiyat · Latte M 195 → 205 ₺ · Selin (Uzaktan)", sitenin olay kaydı "Asil yönetim
   paneli · Selin (Uzaktan)", Uzaktan'ın Geçmiş'i "Asil yönetim paneli üzerinden". Öteki yöneticilerin zilinde
   "Uzaktan'dan fiyat değişti: Latte".

Ekle ve kaldır aynı yoldan (`op: "ekle"`, `"kaldir"`, `"geri-koy"`); eklemede panel ürünü panelin kategori tahminiyle
açılır (`src/lib/site-menu/new-product.ts`), tahmin yoksa kalem "Yalnız sitede"de kalır ve yöneticinin zili söyler.
Kasa kapalıyken de çalışır: site yazılır, kasa açılınca alır.

### 4.8 Tükendi (değişmez) ve Tuzla notu

Tükendi bugünkü yollardan kalır (kasa, bar ekranı, Uzaktan `urun.satis`, panelin Tükenenler kartı). Yeni olan yalnız
metin (C3): Tuzla kasası ana şubenin kasasıdır; orada basılan Tükendi uygulamayı ve webi de kapatır (§10).

## 5. Yansıma süreleri ve "Yenile"

### 5.1 Süreler (hedef hâl)

| Yazım | Web, QR | Uygulama | Panel | Kasa, gün açık | Kasa, gün kapalı | Kasa çevrimdışı |
| --- | --- | --- | --- | --- | --- | --- |
| Fiyat, menüden kaldır / geri koy, Tükendi (sitede ya da panelden ya da Uzaktan'dan panel üzerinden) | Hemen | ≤ ~4 dk (CDN 60 + 60 sn, uygulamanın önbelleği 2 dk); sipariş anı canlı | Saniyeler (ping); ping kaçarsa Ürünler sayfası açılınca (5 dk'da bir), günlük iş 08:00, Siteyle eşitle | Çoğunlukla 20–30 sn; art arda değişiklikte en geç ~1,5 dk | Gün açılınca ilk eşitlemede | İnternet gelince sinyalin ilk sorusunda (~20 sn – 1,5 dk) |
| Yeni ürün | Hemen | ≤ ~4 dk | Saniyeler; panelden eklendiyse hemen bağlı | **≤ ~1,5 dk** (A4; bugün 1–17 dk) | Gün açılınca | İnternet gelince |
| Şube fiyatı, anı gelince | Anı geçince ilk görüntüleme | — | — | An + 5 sn | Gün açılınca | İnternet gelince |
| Kasa ürünü, Uzaktan'dan | — | — | Gün sonunda | ≤ 5 dk; komuttan sonra 10 dk boyunca ≤ 1 dk | Kasa açıksa aynı | Kasa açılınca, 24 saat içinde |
| Kasa ürünü, kasada | — | — | Gün sonunda | Hemen | Hemen | Hemen |
| Uzaktan'ın Menü listesi | — | — | — | Kasanın özeti nabızla: ≤ 5 dk | | |

Panelin kendi QR menüsü (`/menu`, `s-maxage=300`) bağlı ürünlerin menü durumunu panelin kopyasından gösterir: ≤ ~15 dk.

### 5.2 "Yenile"

- **Kasa, yeni "Menüyü yenile" (A4):** satış ekranının menüsünde (⋯) ve Yönetim › Ürünler'de. Her kasa kullanıcısı
  basabilir (yalnız okur; kasiyer menüyü bayat bulduğunda yönetici beklemesin). Önizlemesiz uygular (otomatik
  eşitlemenin aynısı), ETag'siz ve işarete bağlı adresle. Sunucuda en sık 30 saniyede bir (sonraki "Az önce yenilendi,
  30 saniye sonra yeniden deneyin"); gün kapalıyken de çalışır (kullanıcının isteğidir, otomatik değil). Uç
  `POST /api/sync/menu/refresh`.
- **Kasa, var olan "Siteyle eşitle":** Yönetim › Ürünler ve Yönetim › Site ve lafmaliyet (A2'den sonra "Site ve Asil paneli"); önizlemeli; `senkron.yonet` ya da
  `menu.yonet`. Değişmez.
- **Panel:** Ürünler › Site menüsü › "Siteyle eşitle" (var).
- **Uzaktan:** yenilemeye gerek yok: panel üzerinden yazım eşzamanlıdır; kasa komutları "Bekliyor → Uygulandı" gösterir.

### 5.3 Ekranda ne yazar (A3, A4)

- **Panel**, fiyat ya da menü yazımından sonra: 4.1 madde 5'teki cümle. AsilPOS'lu şube yoksa (bugün kurulu değilse) son
  cümle yazılmaz.
- **Kasa**, Yönetim › Ürünler başlığının altında: "Siteyle son eşitleme 14:05. Sitede, Asil yönetim panelinde ya da
  Uzaktan'da yapılan değişiklik gün açıkken yaklaşık bir dakikada gelir; gün kapalıyken gün açılınca." Hata varsa
  bugünkü hata satırı.
- **Kasa**, otomatik eşitleme fiyat değiştirdiyse: yönetim ekranındaki zil ya da şeritte "Menü güncellendi: 2 fiyat, 1
  yeni ürün" (satış ekranında bildirim yok: kasiyerin işini bölmesin). Denetim kaydı bugünkü "menü senkronu".
- **Uzaktan**, panel üzerinden yazımdan sonra: 4.7 madde 4.

### 5.4 Senkron bütçesi (kasa `AGENTS.md` kural 6)

Yeni istisna gerekmez:

- Panelin ve Uzaktan'ın yazımı siteye gider; kasa onu var olan sinyalden (`menu`) öğrenir. Sinyalle tetiklenen çekim
  kuralın içindedir (veritabanı o yazımla uyanık).
- **İşarete bağlı adres (A4):** sinyalle tetiklenen eşitleme herkese açık menüyü `?branch=<şube>&m=<menu değeri>` ile
  okur. Site `m`'yi yok sayar; CDN için yeni bir anahtardır, yani ilk istek CDN'siz veritabanından okunur ve o işaret
  için bir kez olur. Veritabanı o yazımla zaten uyanıktır. 15 dakikalık yoklama bugünkü gibi ETag'li ve `m`'siz kalır.
  Kural 6'nın metnine bu cümle eklenir: "değişen işaretin tetiklediği çekimler (herkese açık menü işarete bağlı adresle
  dahil)".
- "Menüyü yenile" kullanıcı işlemidir, kural otomatik isteklere bakar; yine de 30 sn sınırı var.
- Uzaktan bulutunun panele isteği kullanıcı işlemidir; panel siteye bugünkü yazım yoluyla gider.

## 6. Sözleşme değişiklikleri

### 6.1 Site (`okanberk-dev/laffogato`; commit iletileri İngilizce, deponun kuralı)

**Okuma `GET /api/panel/menu`** (iki anahtar da; hepsi ekleme, `version` 1 kalır):

| Alan | Nerede | Anlamı |
| --- | --- | --- |
| `homeBranch` | En üst | `"tuzla"` (`HOME_BRANCH`): uygulama ve webin şubesi. Kasa kendi şubesiyle karşılaştırıp Tükendi metnini seçer (C3) |
| `categories` | En üst | `[{key, label}]`: sitenin 12 kategorisi, menü sırasıyla (`MENU_CATEGORY_KEYS`). Panelin Yeni ürün'ü buradan seçtirir (B1) |
| `archived` | Kalemde | Yalnız menüden kaldırılmışta `true`; yoksa `false` sayılır. Kaldırılmış kalemde `onMenu: false`, `isActive: false` (eski okuyucu onu kapalı görür) (C1) |
| `writes.create` | `writes` | Kalem açma ucu var (B1) |
| `writes.archive` | `writes` | Yazımda `archived` kabul edilir (C1) |
| `writes.name`, `writes.categoryKey` | `writes` | Yazımda ad ve kategori kabul edilir (E1) |

**Yazım `POST /api/panel/menu`** (katı şema; yeni alanlar yalnız `writes`'ta duyurulunca gönderilir):

- `archived: boolean` (C1). Tek başına gelir (fiyat, `isActive`, `branchPrice` ile 400 `field: "archived"`). Yalnız
  panelin anahtarı; kasanın anahtarı 403 `{"error":"forbidden","field":"archived"}`, hiçbir şey okunmadan. `true`:
  `archivedAt = now()` ve menünün bayrağı kapalı, tek UPDATE; zaten kaldırılmışsa 200 ve kalem (değişiklik yok).
  `false`: `archivedAt = null` ve menünün bayrağı açık. Olay kaydı `archive` / `restore`, `pub:menu`. Yanıt `{item}`.
- Kaldırılmış kalemde `isActive: true` (panelin "reopen"u) → 409 `{"error":"archived","item":{…}}`: önce geri konur.
  Kasanın `isActive` yazımı bugünkü gibi 409 `site_closed`.
- `name` (1–120) ve `categoryKey` (12'den biri) (E1): yalnız panelin anahtarı; kasanın anahtarı 403. Fiyatla birlikte
  gelebilir. Sitenin formundaki koşullu yazım kuralı: `expect.name`, `expect.categoryKey` (panelin kopyası).
- Panelin yazımının olay kaydındaki görünen adı "Yönetim paneli · Ad" → "Asil yönetim paneli · Ad" (C1). Kayıt
  değeri (`panel:<ad>`) değişmez.

**Yeni uç `POST /api/panel/menu/items`** (B1): kalem açar.

```
POST https://laffogato.net/api/panel/menu/items
{"requestId":"7f9c…(UUID)","actor":"Selin","name":"Fıstıklı Latte","categoryKey":"espresso",
 "priceMinor":19000,"priceMinorL":21000,"taxRatePct":null,"onMenu":true}
```

- İmza panelinki (`x-laf-timestamp`, `x-laf-signature`); **yalnız panelin anahtarı**. Kasanın anahtarı 403 `forbidden`,
  gövde okunmadan. Gövde en çok 4 KB.
- Şema katı: `requestId` (UUID), `actor` (1–80), `name` (1–120, kırpılır), `categoryKey`, `priceMinor` (kuruş, > 0,
  ≤ `CATALOG_MONEY_MAX_MINOR`), `priceMinorL` (0 = tek boy), `taxRatePct` (`null` = menünün varsayılanı; sitenin
  `parseTaxRateInput` kuralı), `onMenu` (varsayılan `true`), isteğe bağlı `desc` (≤ 500).
- Varsayılanlar: kategorinin varsayılan rengi (`hue`), görsel yok, etiket yok, alerjen `null` ("girilmedi"), sıra
  kategorinin sonu. Kimlik var olan sayaçtan (`next_seq('mnu')`).
- **Tekrar güvenli:** `requestId` `menu_items."createdRequestId"`'de saklanır (benzersiz). Aynı `requestId` ikinci kez
  gelirse yazım yok, 200 `{item, created: false}`. İlk açılışta 201 `{item, created: true}`. `item` okumadaki biçimdir.
- **Aynı ad:** menüden kaldırılmamış bir kalem aynı adı taşıyorsa (Türkçe büyük / küçük harf ve boşluk farkı
  gözetmeden) 409 `{"error":"duplicate_name","item":{…}}`.
- Hatalar: 400 `{"error":"invalid","field"}`, 401, 403, 409, 413, 503 `not_configured` / `unavailable` (menü ucunun
  tablosu).
- Yazım sonrası: olay kaydı (`create`, `panel:<ad>`), `onMenu` ise fiyat listesi tarihi işareti, `pub:menu` (ping,
  sinyal, önbellekler).

**Göçler** (site, `db/migrations/`): `menu_items."archivedAt" timestamptz null` (C1);
`menu_items."createdRequestId" text null unique` (B1).

**Müşteri yüzleri:** kaldırılmış kalem menünün bayrağı kapalı olduğu için zaten görünmez; uygulamanın menüsü, `/masa`
QR'ı ve sipariş fiyatlaması (`resolveCafeLines`) ayrıca `archivedAt`'e bakar (bayrak yanlışlıkla açılsa da satılmasın).

**Sitenin paneli** (C1): listede "Menüden kaldır" (onaylı), süzgeç "Kaldırılanlar" ("Menüye geri koy", "Sil"); "Sil"
listenin geri kalanından ve toplu işlemden kalkar (toplu "Sil" yalnız Kaldırılanlar'da). Tek dokunuşluk "Tükendi"nin
ipucu "Her şubede menüden gizler (geçici)" olur; davranışı değişmez.

**Değişmeyenler:** kasanın anahtarı yalnız `isActive` yazar; fiyat, şube fiyatı, ad, kategori, kaldırma ve açma 403.
Panelin bugünkü yazımları, `expect`, şube fiyatı ve sinyal aynen.

### 6.2 Asil yönetim paneli (`okanberk-dev/lafmaliyet`)

**Okuma ve plan:**

- `src/lib/site-menu/schema.ts`: `homeBranch`, `categories`, kalemde `archived`, `writes.create`, `writes.archive`,
  `writes.name`, `writes.categoryKey` isteğe bağlı; tanınmayan alan bugünkü gibi atılır. Bayraklar `menu_sync`'te.
- `src/lib/site-menu/plan.ts`: `archived: true` → bağlı satırlar `active = false`, `showOnMenu = false`, bağ kalır;
  `false`'a dönüş → bugünkü `isActive` kuralı (Satışta → aktif ve QR'da). Kaldırılmış kalem "Yalnız sitede" sayılmaz,
  "Kaldırılanlar" sekmesinde görünür.

**Ekranlar ve eylemler** (hepsi `requireAdmin`):

| Ekran | Eylem | Çekirdek |
| --- | --- | --- |
| Ürünler › Yeni ürün | "Sitede de satılsın" (B2) | Yeni `src/server/site-menu/create.ts` › `createOnSite` (site ucu, `requestId`) → var olan `createLinkedProducts` |
| Ürün kartı › Site menüsü kartı; Ürünler › Site menüsü | "Menüden kaldır", "Menüye geri koy" (C2) | Yeni `archiveSiteItem` (yazım `pushSaleChange`'in kalıbıyla: önce site, 2xx'te panel) |
| Ürünler › Site menüsü | Sekme "Kaldırılanlar" (C2) | `src/server/site-menu/view.ts` |
| Ürün kartı › Site menüsü kartı | "Sitedeki adı", "Sitedeki kategorisi" (E1) | `pushSaleChange` gövdesine `name`, `categoryKey` |
| `/panel/urunler/site-kalemi/[id]` (yeni yol, A3) | Yönlendirme: bağlı ürün kartı, şube fiyatı ya da Yalnız sitede | `src/server/site-menu/view.ts` bağlantıları |

Yeni yol `src/lib/roles.ts`'te yalnız yöneticinin açtığı yollara girer (`docs/ROLLER.md`); yönetici olmayan ana ekranına döner.

**Yeni uç (D1) `POST /api/asilpos/uzaktan/menu`:** yalnız AsilPOS Uzaktan bulutundan.

- İmza sitenin düzeni (`src/lib/karaoke/signature.ts`), anahtar **`ASILPOS_UZAKTAN_PANEL_SECRET`** (en az 32 karakter;
  geçiş için `ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI`). Bu anahtar **kasaya hiç gitmez**: `/api/panel/pos/baglanti` ve
  kurulum kodu onu taşımaz (test). Yoksa uç 503 `not_configured`.
- Gövde (en çok 4 KB, katı): `{v: 1, op, requestId, branch, actor: {email, name, role}}` ve işleme göre:
  - `op: "oku"` → `{homeBranch, categories, can: {fiyat, ekle, kaldir}, items: [{siteMenuId, name, categoryKey, M, L,
    archived, linked}]}` (kişisel veri, maliyet ve reçete yok).
  - `op: "fiyat"`: `{siteMenuId, M?, L?, seen: {M, L}, effectiveFrom?}`. `branch` ana şubeyse taban (4.1), değilse şube
    fiyatı (4.2; `effectiveFrom` yoksa şimdi).
  - `op: "ekle"`: `{name, categoryKey, M, L, taxRatePct, onMenu}` (4.3; panel kategorisi tahminle).
  - `op: "kaldir"`, `op: "geri-koy"`: `{siteMenuId}` (4.5).
- Yetki: `actor.role` `sahip` ya da `yonetici` **ve** `actor.email` etkin bir panel yöneticisinin (`users.role =
  admin`) giriş e-postası; değilse 403 `not_admin`. E-posta başına saatte en çok 60 yazım (429).
- Yanıt: 200 `{ok: true, message, item?}`; hata `{error, message}` (Türkçe, ekranda olduğu gibi gösterilir): 400, 401,
  403 `not_admin`, 409 `stale` (güncel değerle), 409 `duplicate_name`, 429, 502 `site` (site ulaşılamadı; mesaj panelin
  bugünkü metinleri), 503.
- Kayıt: İşlem geçmişi kişinin panel adıyla ve "(Uzaktan)" ekiyle; siteye giden `actor` "Ad (Uzaktan)"; öteki
  yöneticilere zil.
- README'nin uç tablosuna eklenir (`tests/belgeler.test.ts`).

**Metinler (A3):** fiyat bildirimleri yansıma süresini söyler (5.3); Tükenenler kartının açıklamasına "Tuzla kasasında
(AsilPOS) da tükenir"; panelin adı (§9).

### 6.3 Kasa (`okanberk-dev/lafpos`, AsilPOS)

**Menü eşitlemesi** (`server/sync/laffogato-menu.ts`, `server/sync/menu-sync.ts`, `server/jobs.ts`; A4, C3):

- Herkese açık menü `?branch=<siteBranch()>` ile okunur. Sinyalle ve elle tetiklenen eşitlemede ayrıca `&m=<menu
  değeri>` (elle: `&m=<zaman>`), ETag'siz. 15 dakikalık yoklama `?branch=` ile ve ETag'li.
- `cdnStale` yeni ürünü de sayar: imzalı listede menüde ve satışta olup kasada olmayan, herkese açık listede de olmayan
  kalem varsa 2 dk sonra bir kez ETag'siz yeniden eşitler (emniyet ağı).
- Kalem `archived: true` ya da imzalı listede hiç yok (sitede silinmiş) → `products.ext_removed_at = now` (yeni sütun,
  göç `npm run db:generate`), `active = false`, Tükendi sahibi `site`. Kalem geri gelirse `ext_removed_at = null` ve
  bugünkü Satışta kuralı. Kasa alanlarına (`hidden`, istasyon…) dokunulmaz.
- `homeBranch` imzalı okumadan durum kaydına (`laffogato.menu`); açılış verisine `integrations.anaSube?: boolean` (bu
  kasa ana şubenin kasası mı).
- Satış ekranı, Tükenen ürünler ve Uzaktan'ın listesi `ext_removed_at` dolu ürünü göstermez; Yönetim › Ürünler'de
  "Siteden kaldırılanlar" süzgeci.

**Açılış verisi (A4):** `branchId?: string | null` (şube kimliği, `siteBranch()`); `ProductDTO.extRemovedAt?: number |
null` (C3). Eski istemci tanımadığı alanı yok sayar.

**Uçlar:**

| Uç | Adım | Yetki | Not |
| --- | --- | --- | --- |
| `POST /api/sync/menu/refresh` | A4 | Oturumdaki her kullanıcı | Önizlemesiz eşitleme; sunucuda 30 sn'de bir; 429 metni Türkçe; denetim kaydı "menü yenilendi" |
| `PATCH /api/admin/products/:id` | A1 | `menu.yonet` | Fiyat değişince denetim kaydı ürün yazımıyla aynı işlemde: `menu.price`, "… fiyatını değiştirdi: 400,00 → 450,00 ₺" (L dahil), `bus.publish` sonra |
| `DELETE /api/admin/products/:id` | A1 | `menu.yonet` | Değişmez; denetim kaydı aynı işleme alınır |

**Uzaktan komutları** (`shared/kontrol.ts`, `server/sync/kontrol.ts`, `src/pages/kontrol/`; A1):

| Komut | Veri | Kasada | Doğrulama |
| --- | --- | --- | --- |
| `urun.duzenle` | `{id, ad?, kategori?, fiyat?, fiyatL?, kdv?}` | `PATCH /api/admin/products/:id` `{name, categoryId, price, priceL, kdvRate}` | En az bir alan; ad 1–80; fiyat kuruş tam sayı 0–10.000.000; `fiyatL` `null` (tek boy) ya da kuruş; KDV 0 / 10 / 20 |
| `urun.kaldir` | `{id}` | `DELETE /api/admin/products/:id` | Kimlik |

- `KOMUT_TURLERI`'nin sonuna eklenir (sıra değişmez), `KOMUT_ETIKET`, `komutOzeti` ("Karaoke saati: fiyat 400 → 450 ₺",
  "Karaoke saati kaldırıldı"). `uyeYapabilir`: sahip ve yönetici (yönetici kasada müdür sayılır; kasanın kendi rol
  yetkileri yine geçerli).
- Siteden gelen ürüne iki komut da 409 `synced_field` ile reddedilir; metin A2'den sonra "Asil yönetim panelinde
  değiştirin".
- Bulut komutu yalnız kasanın özetindeki `turler` onu içeriyorsa kabul eder; eski kasada düğme "Kasa güncel değil".

**Kasanın anahtarı fiyat yazamaz** kuralı korunur (K2). Kasa site ürününün fiyatına, adına ve menüde olup olmadığına
yalnız panel bağlantısıyla dokunur (A4).

**Metinler:** A2 (§9); Tükendi notu (C3, §10).

**Kurallar:** göç `products.ext_removed_at` (kural 9); diskten okuma yok, Windows paketi ve demo etkilenmez (kural 12,
13); yeni ekran yok, `e2e/run.mjs` `ROUTES` değişmez; Uzaktan pencereleri taramada telefon genişliğinde açılır.

### 6.4 AsilPOS Uzaktan bulutu (`okanberk-dev/lafpos` › `api/`)

- `GET /api/kontrol/durum` yanıtına `panelAdresi` (A4): Vercel'deki `ASILPOS_PANEL_URL`, yoksa
  `https://ladmin.laffogato.net`. Bağlantıyı tarayıcı bundan kurar; kasanın bildirdiği adrese güvenilmez.
- Yeni `GET /api/kontrol/menu` ve `POST /api/kontrol/menu` (D2): oturum ve dükkân başlığı; rol kapısı (sahip, yönetici);
  parolalı giriş (e-postasız) 403 "Bu işlem e-postayla girişte yapılır"; yalnız görür 403; dükkânın şubesi kasanın son
  açılış verisindeki `branchId` (yoksa "Kasa güncel değil"); `SAATLIK_EN_COK` sınırı; panele imzalı istek
  (`ASILPOS_UZAKTAN_PANEL_SECRET`, en çok 10 sn); panelin `message`'ı gösterilir.
- Geçmiş sekmesine panel üzerinden yapılan işlemler ayrı satır türüyle ("Asil yönetim paneli üzerinden"; kasa komutu
  değildir, kuyruğa girmez).
- Anahtar yoksa ya da panel 503 / 404 verirse Uzaktan yerinde düzenlemeyi göstermez, A4'ün bağlantısına döner.

### 6.5 Sürüm ve uyumluluk

Canlı Marina kasası güncellemeyi gün sonunda kurar; Tuzla kasası yeni. Her adım tek başına yayına çıkabilir:

| Durum | Ne olur |
| --- | --- |
| Yeni site, eski panel | Panel yeni alanları atar (`schema.ts`); `writes.create` / `archive` görmediği için yeni düğmeleri göstermez. Kaldırılmış kalemi menüde değil sayar (Tükendi gibi); bağı kalır |
| Yeni panel, eski site | `writes` bayrakları yok: "Sitede de satılsın" ve "Menüden kaldır" gizli, yerinde bir cümle ("Sitenin bu sürümü desteklemiyor"); eylem de yeniden denetler |
| Yeni site, eski kasa | Kasa `homeBranch`, `categories`, `archived`'ı tanımaz, yok sayar (imzalı listeyi alan alan okur). Kaldırılmış kalem bugünkü gibi gri "sitede satışta değil"; kasanın anahtarıyla yeni alanlar 403 |
| Yeni kasa, eski site | `archived` gelmez: yalnız silinmiş kalem satış ekranından çıkar. `homeBranch` yoksa Tükendi notu yazılmaz. `?branch=` ve `m` sitece yok sayılsa da yanıt bugünkü gibidir |
| Yeni Uzaktan, eski kasa | `turler`'de `urun.duzenle` / `urun.kaldir` yok: düğmeler "Kasa güncel değil: önce güncelleme gönderin". `branchId` yok: yerinde düzenleme yok, bağlantı şubesiz açılır (panel şubeyi sorar) |
| Yeni kasa, eski Uzaktan | Kasa yeni komutları `turler`'de duyurur; eski bulut göndermez |
| Uzaktan'ın panel anahtarı yok ya da uyuşmuyor | Panel 401 / 503; Uzaktan bağlantıya döner ve "Asil yönetim paneline bağlanılamadı" der |

Kural: sözleşmenin `version`'ı değişmez; yeni alanlar ekleme ve isteğe bağlıdır; katı yazım şemasına gidecek yeni alan
önce okumada `writes`'ta duyurulur.

## 7. Yetki ve güvenlik

| Sistem | Kim | Ne yapabilir |
| --- | --- | --- |
| Site | Panelin anahtarı | Her şube adına her yazım: fiyat, şube fiyatı, Satışta, açma, kaldırma, ad, kategori |
| Site | Kasanın anahtarı (bütün kasalar aynı anahtarı paylaşır, `marina,tuzla` şubeleri adına) | Yalnız kendi şubelerinin Satışta'sı; geri kalanı 403, hiçbir şey okunmadan |
| Site | Sitenin paneli, `menu` rolü | Kendi formları (değişmez) |
| Panel | Yönetici (`requireAdmin`) | Ürün ekle, menüden kaldır / geri koy, fiyat, şube fiyatı, toplu, bağlama, sitedeki ad |
| Panel | Müdür, personel | Tükendi / Satışa aç (Tükenenler kartı, var olan sınırlarla); fiyat yok (K22) |
| Panel | Uzaktan bulutu (yeni anahtar) | Yalnız `op` listesindekiler, yalnız e-postası panel yöneticisi olan üye adına |
| Kasa | `menu.yonet` (varsayılan patron, müdür) | Kasa ürünü ekle, düzenle, kaldır; site ürününün kasa alanları; Siteyle eşitle (`senkron.yonet` de açar) |
| Kasa | `urun.tukendi` | Tükendi / Satışa aç |
| Kasa | Her kullanıcı | Menüyü yenile (yalnız okur, 30 sn) |
| Uzaktan | Sahip | Hepsi |
| Uzaktan | Yönetici | Kasa ürünü ekle / düzenle / kaldır (kasada müdür olarak); site ürününde panel yöneticisiyse panel üzerinden |
| Uzaktan | Yalnız görür | Hiçbiri |

- **Sunucuda denetlenir:** kasada her uç `requirePermission`; panelde her eylem ve uç `requireAdmin` ya da imza + e-posta
  eşlemesi; Uzaktan'da bulut rolü ve kasa kendi kaydıyla rolü yeniden denetler. İstemcideki gizleme yalnız kolaylık.
- **Neden kasa fiyat yazamaz (K2):** bütün kasalar aynı site anahtarını paylaşır ve bu anahtar artık Tuzla adına da
  konuşur; çalınan bir kasa bilgisayarı uygulamanın fiyatını değiştirememeli. Fiyat yazımı yalnız panelin anahtarındadır
  (Vercel'de, kafede değil) ve panel girişi iki adımlı doğrulamayla korunabilir (`ADMIN_2FA_REQUIRED`).
- **Uzaktan'ın panel anahtarı neden ayrı:** Uzaktan'ın kasa anahtarı (`LAFPOS_CLOUD_SECRET`) kasalara dağıtılır; onunla
  panele yazılabilseydi kasa da yazabilirdi. Yeni anahtar yalnız iki Vercel projesinde durur, kurulum ve bağlantı
  dağıtımı onu taşımaz (test). Anahtar değişiminde `_ONCEKI` ile iki değer birlikte kabul edilir (`docs/ASILPOS.md` ›
  Anahtar değişimi sırası: önce Uzaktan, sonra panel).
- **Uzaktan hesabı ele geçirilirse:** saldırgan yalnız e-postası panel yöneticisi olan üyenin adına yazabilir; her
  yazım öteki yöneticilere zil olarak düşer, İşlem geçmişinde "(Uzaktan)" ile durur. Kabul edilen risk (§13 R1).
- **Hassas işlem kaydı (kasa kural 4):** kasada kasa ürününün fiyat değişikliği eski → yeni tutarla, yazımla aynı işlemde
  (A1); Uzaktan'dan gelende kişi "Uzaktan (e-posta)". Siteden gelen fiyat değişikliği kasada "menü senkronu" kaydıyla
  (kaynak: site) durur; kişinin adı kasaya gitmez (K19): adı panelin İşlem geçmişinde ve sitenin olay kaydındadır.
- **Kimin adına yazıldığı:** site "Asil yönetim paneli · Ad" ya da "… · Ad (Uzaktan)"; panel kişinin adıyla, fiyat
  geçmişinde kaynakla; kasa kendi yazımlarında kişiyle, siteden gelende kaynakla; Uzaktan Geçmiş'te üyenin e-postasıyla.

## 8. Para ve KDV

- **Kuruş tam sayı.** Site ve kasa kuruş tutar; panel lira tutar ve siteye `Math.round(TL * 100)` ile gider (var olan
  kural). Uzaktan komutları ve panelin Uzaktan ucu kuruş tam sayı alır; ondalık lira yalnız ekranda girilir ve
  istemcide kuruşa çevrilir. Kasada hesap yalnız `shared/order-calc.ts` ve `shared/money.ts` ile (kasa kural 1).
- **Fiyatlar KDV dahil** her yerde. Yeni kalemin KDV'si `taxRatePct` (`null` = menünün varsayılanı); kasa kalemin KDV'sini
  herkese açık menüden alır; kasa ürünü 0 / 10 / 20.
- **KDV satış anında dondurulur:** kasanın sipariş kalemi `kdvRate`, `basePrice` ve `unitPrice`'ı eklendiği anda saklar
  (`order_items`). Menü eşitlemesi açık adisyona dokunmaz; ürünün fiyatı ya da KDV'si sonra değişse de eklenmiş kalem
  değişmez, yeni eklenen kalem yeni fiyatla gelir. Test (§11) bunu sabitler.
- **Sınırlar:** sitede M > 0, L = 0 tek boy, tavan 1.000.000 ₺ (`CATALOG_MONEY_MAX_MINOR`); L boyunu yalnız site açar
  (409 `single_size`). Kasa ürününde 0–100.000 ₺ (`urun.ekle`'nin sınırı). 0 ₺ yalnız kasa ürününde (hizmet) ve
  uyarıyla.
- **İleri tarihli fiyat:** şube fiyatında (4.2): an saat dilimiyle, en çok 5 dk geçmiş, en çok 90 gün ileri; anı
  gelince site hiçbir şey yazmaz, kasa kendisi çeker. Tuzla (taban) için yok (K14).
- **Yuvarlama yok:** yazılan fiyat aynen yazılır; panelin toplu değişikliğinin yuvarlaması değişmez.
- Fiyat listesi tarihi (Fiyat Etiketi Yönetmeliği, `menuPricesEffectiveDate`) Tuzla'nındır ve elle güncellenir; panelin
  bugünkü hatırlatması kalır.

## 9. Ad değişikliği: "lafmaliyet" → "Asil yönetim paneli"

### 9.1 Adlar (K16, K17)

| Ad | Ne | Nerede yazılır |
| --- | --- | --- |
| **Asil yönetim paneli** | ladmin.laffogato.net | Her arayüz metni. Ekler kesmesiz: "Asil yönetim paneline", "…panelinde", "…panelinden". Dar etiketlerde (kenar çubuğu, sekme, rozet) "Asil paneli" |
| **Yönetim konsolu** | yonetim.laffogato.net | Değişmez; yalnız şube, kasa kurma, lisans ve yönetici hesapları için |
| **Sitenin paneli** | laffogato.net/admin | Kasa metinlerindeki "laffogato yönetim paneli", "sitenin yönetim paneli" yerine ("yönetim paneli" sözü yalnız Asil'e kalsın) |
| **AsilPOS Uzaktan** | lafpos.laffogato.net | Değişmez |

Panelin kendi içinde: tarayıcı başlığı ve uygulama adı "L'Affogato Yönetim" → "Asil yönetim paneli", sekme şablonu
"%s · Asil", ana ekran kısa adı "Asil paneli" (`src/app/layout.tsx`, `src/app/manifest.ts`). Panel ve konsol
metinlerindeki "ladmin" (Yardım, konsol girişi, kasa raporu, şube işlemleri; ~28 dosyada ~33 satır) "Asil yönetim
paneli" olur. Alan adı ladmin.laffogato.net, Vercel proje adı ve iç ad `ladmin` kalır. İşletmenin adı (L'Affogato)
e-postaların ve raporların başlığında işletme adı olarak kalır.

### 9.2 Değişmeyenler (`shared/eski-adlar.ts` kuralı)

Ortam değişkenleri (`LAFMALIYET_URL`, `LAFMALIYET_SYNC_SECRET`), kod adları (`lafmaliyetStatus`, `server/sync/lafmaliyet.ts`,
`src/lib/lafmaliyet.ts`), sözleşme ve kayıt değerleri (`sync_state` anahtarları `lafmaliyet.*`, `source: 'lafmaliyet'`,
bildirim türü kimliği `lafmaliyet`, SSS kimliği `lafmaliyet`, denetim türleri `sync.lafmaliyet_*`), sitenin olay kaydı
değeri `panel:<ad>`, belgelerdeki depo adı. Yalnız görünen metin değişir.

### 9.3 Geçtiği yerler (kasa main `2a7960d`; görünen metin)

| Alan | Dosyalar |
| --- | --- |
| Kasa arayüzü (~20 dosya, ~100 satır "lafmaliyet", ~30 satır "ladmin") | `src/pages/admin/IntegrationAdmin.tsx` (bölüm başlığı "Site ve lafmaliyet", kartlar), `src/components/admin/sections.ts` (kenar çubuğu: "Site ve lafmaliyet", "Raporlar"ın ve "Bağlantı bilgileri"nin açıklaması), `src/lib/lafmaliyet.ts` (gün sonu durum metinleri), `src/pages/cash/ZView.tsx`, `CashPage.tsx`, `DayCloseSummary.tsx`, `WorkedStaff.tsx`, `src/pages/admin/OverviewAdmin.tsx`, `src/pages/reports/ReportsPage.tsx` (sekme "lafmaliyet aktarımı"), `SettingsAdmin.tsx`, `PaymentsAdmin.tsx` ("lafmaliyet alanı"), `StaffLink.tsx` ("lafmaliyet personeli"), `UsersAdmin.tsx`, `ConnectionsAdmin.tsx`, `AuditAdmin.tsx` (denetim türlerinin adları), `MenuAdmin.tsx` ("laffogato panelinde"), `src/components/admin/DenemeCard.tsx`, `AcilisAdimlari.tsx`, `NotifyCard.tsx`, `src/lib/print.tsx` |
| AsilPOS Uzaktan arayüzü (aynı uygulama) | `src/pages/MerkezPage.tsx` (bildirim açıklaması), `src/pages/kontrol/KasaSekmesi.tsx`, `MenuDuzeni.tsx` ("ladmin'de aynı adla reçete") |
| SSS | `src/lib/faq.ts` (8 satır; soru "lafmaliyet'e ne gider?") |
| Sunucunun döndürdüğü ve bildirdiği metinler | `server/sync/lafmaliyet.ts` (hata, bildirim ve durum metinleri; günlük satırları dahil ~78 satır), `server/sync/modpos.ts`, `server/sync/lafmaliyet-personel.ts`, `server/sync/kurulum-kodu.ts`, `server/sync/baglanti-dagitim.ts`, `server/routes/admin.ts` (`synced_field` ve kasa adı çakışma metinleri), `server/routes/sync.ts`, `server/routes/cash.ts`, `server/services/devir.ts`, `deneme.ts`, `days.ts`, `ilk-personel.ts`, `server/sync/catch-up.ts`, `outbox-flight.ts`, `sube-degisti.ts`, `bildirim.ts` (telefon bildirimleri), `server/sync/site-outbox.ts` ve `laffogato-orders.ts` ("Sitenin yönetim panelinde" → "Asil yönetim panelinde menüye geri koyun"), `server/okc/service.ts`, `server/lib/sube.ts` |
| Paylaşılan | `shared/permissions.ts` (`senkron.yonet`: "laffogato / lafmaliyet bağlantısı" → "Site ve Asil yönetim paneli bağlantısı"), `shared/settings-labels.ts` ("lafmaliyet boy ekleri"), `shared/comp.ts`, `shared/baglanti.ts` (Bağlantı bilgileri kartının başlığı), `shared/sube.ts`, `shared/acilis.ts` |
| Kurulum | `scripts/kasa/windows/kurulum/BENIOKU.txt`, `kurulum-yenile.mjs` |
| Belgeler | Kasa ve panel belgeleri geliştirici içindir: ilk geçişte "Asil yönetim paneli (`okanberk-dev/lafmaliyet`)", sonra serbest. Toplu değiştirilmez |
| Site | Panel yazımının görünen adı "Yönetim paneli · Ad" (olay kaydı, siparişin zaman çizelgesi; C1); belgeler "köşkün paneli (lafmaliyet)" ilk geçişte |

Kenar çubuğu ve başlık önerileri: "Site ve lafmaliyet" → **"Site ve Asil paneli"** (sayfa başlığı "Site ve Asil yönetim
paneli"); "lafmaliyet aktarımı" → "Asil paneline aktarım"; "lafmaliyet personeli" → "Asil panelindeki personel";
"Gün sonu lafmaliyet'e gitmedi" → "Gün sonu Asil yönetim paneline gitmedi".

### 9.4 Metne bağlı testler (A2'de birlikte güncellenir)

Kasa: `tests/ladmin-baglanti.test.ts`, `tests/lafmaliyet-gecis.test.ts`, `tests/gun-sonu-saglam.test.ts`,
`tests/kasa-zinciri.test.ts`, `tests/cok-sube-kasa.test.ts`, `tests/ilk-personel.test.ts`, `tests/internet-donusu.test.ts`,
`tests/zayi.test.ts`, `tests/odenmez-kisi.test.ts`, `tests/site-soldout.test.ts`, `tests/personel-baglanti.test.ts`,
`tests/pavo.test.ts`, `tests/ui-kit.test.ts`, `e2e/run.mjs` (sekme adı, "lafmaliyet personeli" başlığı),
`e2e/personel.mjs` ("lafmaliyet'e bağlı değil"). Liste grep'le bulundu; A2 bütün testi koşar. Panel: başlığa ya da
"ladmin" metnine bakan testler (`tests/yonetim-host.test.ts` ve konsol testleri), A3'te.

**Koruma (A2):** e2e taramasına bir kural: görünen metinde (`code` öğeleri hariç) "lafmaliyet" ve "ladmin" geçmez. Birim
testi: `shared/permissions.ts`, `shared/settings-labels.ts` ve `src/lib/faq.ts`'in metinlerinde geçmez.

## 10. Tuzla'ya özel durum

- **Tuzla hem uygulamanın hem webin şubesi hem de artık AsilPOS'lu.** Tuzla'nın fiyatı taban fiyattır: panelde ürün
  kartından ya da Toplu değiştir "Tümü" ile değişen fiyat uygulamayı, webi, Tuzla kasasını ve kendi fiyatı olmayan her
  şubeyi değiştirir. Ekranlar bunu söyler (4.7'deki uyarı; panelin Toplu değiştir'i zaten söylüyor).
- **Tükendi:** Tuzla kasası Tuzla'nın Satışta satırını yazar, uygulama ve web de o satırı okur. Tuzla kasasında basılan
  Tükendi uygulamada ve webde de satışı kapatır (bu doğrudur: uygulama Tuzla köşküne sipariş alır). C3'ten sonra kasa
  bunu söyler:
  - Tükenen ürünler penceresinin başlığının altında: "Bu şube uygulamanın ve webin şubesi: burada tükenen ürün
    uygulamada ve webde de satılmaz."
  - Bildirim: "Latte tükendi: kasada, uygulamada ve webde." Marina'da: "Latte tükendi (yalnız Marina)."
  - Uzaktan'ın Menü sekmesi Tuzla dükkânında aynı cümleyi yazar.
  Kasa bunu sitenin `homeBranch`'ından bilir; site göndermezse hiçbir şey yazmaz.
- **Panelin Tükenenler kartı** (Siparişler) da Tuzla'nın satırını yazar: kasada ve panelde basılan Tükendi aynı satırdır,
  biri öbürünü görür (kasa sinyalle, panel ping'le). Kartın açıklamasına "Tuzla kasasında da tükenir" eklenir (A3).
- **Panelde Tuzla'nın kasa programı hâlâ ModPOS olabilir** (resmî geçişi sahip Yönetim konsolundan yapar: kasa programı
  AsilPOS, geçiş günü). O güne dek panel Tuzla için "Kasadaki (ModPOS) fiyatı elle değiştir" der ve Kasaya işle listesine
  yazar: Tuzla kasası fiyatı siteden zaten aldığı için bu iş gereksizdir ama zararsızdır. Geçiş günü girilince panelin
  var olan kuralı (`docs/FIYATLAR.md` › AsilPOS'a geçiş gününden itibaren) Tuzla için de "AsilPOS yeni fiyatı siteden
  alır" der. Kod değişmez; sahibe hatırlatılır (§14).
- **Kasanın anahtarı Tuzla adına konuşabiliyor mu:** sitede kasa şubeleri ayarı `marina,tuzla` olmalı (ilki varsayılan:
  Marina'nın eski kasası şube söylemeden Marina olarak kalır). Değilse Tuzla kasasının her imzalı isteği 403 alır, Yönetim
  › Site ve lafmaliyet'in site kartı hatayı gösterir.

## 11. Testler ve kabul ölçütleri

### 11.1 Site

- Çekirdek: `POST /api/panel/menu/items` şeması (katı, alan alan 400), `requestId` ile ikinci gelişte yazım yok, aynı ad 409,
  kasanın anahtarı 403 gövde okunmadan; `archived` geçişleri (kaldır, zaten kaldırılmış, geri koy), kaldırılmışta
  `isActive: true` 409 `archived`, kasanın anahtarıyla `archived` 403; `writes` bayrakları; `homeBranch` ve
  `categories` okumada.
- Uç testleri (`tests/panel-menu-link.test.ts` düzeninde) ve `TEST_DATABASE_URL` ile gerçek Postgres
  (`tests/db-integration-panel-menu.test.ts`): kaldırılmış kalem uygulamanın menüsünde, `/masa` QR'ında ve sipariş
  fiyatlamasında yok; şube fiyatı satırları kaldırmada silinmez; `npm run test:sube`.

### 11.2 Asil yönetim paneli

- Saf: şemanın yeni alanları (tanınmayan atılır), plan (kaldırılmış → pasif, bağ kalır; geri koyma), Uzaktan ucunun
  gövde şeması ve imza vektörleri (`_ONCEKI` dahil).
- Sahte siteyle (`tests/site-urun-acma-db.test.ts` düzeninde): Yeni ürün sitede de açılır ve bağlanır; zaman aşımında
  Tekrar dene aynı `requestId` ile tek kalem; 409 `duplicate_name`; site kapalıyken panelde hiçbir şey yazılmaz; site açtı
  panel açamadı durumu; Menüden kaldır / geri koy; eski site (bayraksız) düğmeleri göstermez.
- Uzaktan ucu: imzasız 401, anahtar yok 503, e-posta panel yöneticisi değil 403, yalnız görür rolü 403, saatlik sınır 429,
  `seen` tutmuyor 409, ana şubede taban, Marina'da şube fiyatı, İşlem geçmişi ve zil.
- Anahtar kasaya gitmez: `/api/panel/pos/baglanti` ve kurulum kodunun yanıtında `ASILPOS_UZAKTAN_PANEL_SECRET` yok.
- Derin bağlantı yolu: yönetici doğru ekrana, müdür ve personel ana ekranına; README uç tablosu; belge testleri.

### 11.3 Kasa ve Uzaktan

- `tests/kontrol-sozlesme.test.ts`: `urun.duzenle` ve `urun.kaldir` doğrulaması, özeti, imza metni, `uyeYapabilir`.
- `tests/kontrol-kasa.test.ts`: siteden gelen ürüne 409; fiyat değişikliğinin denetim kaydı eski → yeni ve aynı
  işlemde (yazım düşerse kayıt da yok); satılmış ürün gizlenir, satılmamış silinir; kişi "Uzaktan (e-posta)".
- `tests/kontrol-bulut.test.ts`: eski kasaya (turler'de yok) yeni komut reddedilir; Uzaktan'ın panel vekili rol kapısı,
  parolalı giriş, anahtarsız hâl, panelin hata metni.
- Menü eşitlemesi: `?branch=` ve işarete bağlı adres (sinyalle ve elle; yoklamada değil), yeni üründe `cdnStale`,
  `archived` ve silinmiş kalem → `ext_removed_at`, geri gelen kalem, eski site (alan yok), `homeBranch`.
- **Açık adisyon:** fiyat ve KDV eşitlemeyle değişince açık siparişteki kalemin `unitPrice`, `basePrice` ve `kdvRate`'i
  aynı kalır; sonra eklenen kalem yeni fiyatı alır.
- "Menüyü yenile": her rol açar, 30 sn sınırı, gün kapalıyken çalışır, denetim kaydı.
- Ad: §9.4'teki testler; e2e koruma kuralı. `npm run typecheck && npm test`, arayüze dokunan adımda `npm run build &&
  npm run e2e` (Uzaktan'ın yeni pencereleri telefon, küçük telefon ve koyu temada; 44 px hedef).

### 11.4 Kabul ölçütleri (uçtan uca, canlıda ya da deneme ortamında)

1. Panelde Tuzla taban fiyatı değişince web hemen, Tuzla kasası gün açıkken 90 sn içinde yeni fiyatı gösterir; açık
   adisyondaki aynı ürün eski fiyatla kalır; uygulama en geç 5 dk içinde yeni fiyatı gösterir.
2. Marina'ya "Hemen" geçerli şube fiyatı yazılınca Marina kasası 90 sn içinde alır; Tuzla kasası ve uygulama değişmez.
3. Panelde "Sitede de satılsın" ile eklenen ürün sitede, uygulamada (≤ 5 dk) ve iki kasada (gün açıkken ≤ 2 dk) çıkar;
   panelde bağlı ve reçete kartı açık gelir. Zaman aşımında Tekrar dene ikinci ürün açmaz.
4. "Menüden kaldır" sonrası ürün uygulamadan, webden ve iki kasanın satış ekranından kalkar; dünkü Z raporu, panelin
   satış ve kâr rakamları değişmez; "Menüye geri koy" geri getirir.
5. Uzaktan'dan kasa ürününün fiyatı değişir, kaldırılır; kasanın denetim kaydında eski → yeni ve "Uzaktan (e-posta)".
6. Uzaktan'dan (D2'den sonra) Tuzla'da site ürününün fiyatı değişir; panelde İşlem geçmişi "(Uzaktan)", sitede olay
   kaydı, kasa ~1 dk içinde; kasa kapalıyken de site değişir.
7. Kasada "Menüyü yenile" sitede az önce değişen fiyatı hemen getirir; 30 sn içinde ikinci basış reddedilir.
8. Tuzla kasasında Tükendi basılınca ürün uygulamadan kalkar ve kasa bunu söyler; Marina'da basılınca uygulama değişmez.
9. Kasa ve Uzaktan arayüzünde "lafmaliyet" ve "ladmin" görünmez; panelin başlığı "Asil yönetim paneli".
10. Kasanın site anahtarıyla fiyat, kaldırma, açma ve ad yazımı 403 kalır.

## 12. Uygulama adımları

Boyut: **S** bir günden az (≈300 satıra kadar, testlerle), **M** 1–3 gün, **L** 3 günden fazla. Her adım ayrı dal ve
ayrı PR; kasada squash ve "denetim" yeşil, sitede "typecheck + lint + build", panelde "Tip · Lint · Test · Derleme".
Farklı depolardaki adımlar bağımlılık izin verdikçe paralel hazırlanır; birleştirme sırayla.

| # | Depo | İş | Bağımlı | Bitti ölçütü | Kullanıcının göreceği | Boyut |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | panel | Site bağı şube başına ve varsayılan kapalı: kurulum ve bağlantı yanıtı site adresini ve anahtarını yalnız `tuzla` ve `marina`'ya verir; arayüzde anahtarı yok (§16) | — | §16.3'ün testleri | Görünmez: yeni şubenin ve yeni işletmenin kasası siteye bağlanmaz | S |
| A1 | kasa | Kasa ürünü Uzaktan'dan düzenlenir ve kaldırılır (`urun.duzenle`, `urun.kaldir`); kasada fiyat değişikliğinin denetim kaydı eski → yeni, tek işlemde | — | §11.3'ün komut testleri; e2e'de Menü düzeni pencereleri | Uzaktan › Menü düzeni'nde kasa ürününde "Düzenle" ve "Kaldır"; Yönetim › Denetim'de eski → yeni fiyat | S |
| A2 | kasa | Ad değişikliği: kasa, Uzaktan, SSS, bildirimler "Asil yönetim paneli"; "sitenin paneli"; testler ve koruma kuralı | A1 (aynı Uzaktan dosyaları) | §9.4 testleri yeşil; e2e koruma | Her yerde "Asil yönetim paneli" | M |
| A3 | panel | Panelin adı (başlık, ana ekran, "ladmin" metinleri), `/panel/urunler/site-kalemi/[id]`, fiyat bildirimlerinde yansıma süresi, Tükenenler kartında Tuzla notu | — | Yönlendirme testleri; belge testleri | Sekmede "Asil yönetim paneli"; bildirim "kasada yaklaşık bir dakikada" der | S |
| A4 | kasa | Kasa yansıması: `?branch=` ve işarete bağlı adres, yeni ürün için `cdnStale`, "Menüyü yenile", Ürünler başlığında son eşitleme ve süre, açılış verisinde `branchId`; kasada ve Uzaktan'da site ürününe "Asil yönetim panelinde değiştir" bağlantısı; Uzaktan `panelAdresi` | A3 (yol) | Eşitleme testleri; e2e | Kasada "Menüyü yenile"; yeni ürün 1–2 dk'da; Uzaktan'da site ürününe dokununca panel doğru yerde açılır. **Sahibin 1. isteği bağlantıyla karşılanır** | M |
| B1 | site | `POST /api/panel/menu/items`, okumada `categories` ve `homeBranch`, `writes.create`; göç `createdRequestId` | — | §11.1 | Görünmez | M |
| B2 | panel | Yeni ürün: "Sitede de satılsın" (sitede açar, bağlar, reçeteye geçer); kasanın "Sitede ürün ekle"si panelin Yeni ürün'üne (kasa, küçük ek) | B1 | §11.2 sahte siteyle | Panelden ürün eklemek uygulamaya ve kasalara gider. **3. isteğin "ekle"si** | M |
| C1 | site | Menüden kaldır: göç `archivedAt`, yazımda `archived`, okumada `archived`, müşteri yüzleri, sitenin listesinde "Menüden kaldır" ve "Kaldırılanlar", Sil yalnız oradan, panel yazımının görünen adı | — | §11.1 | Sitenin panelinde Kaldırılanlar | M |
| C2 | panel | Menüden kaldır / Menüye geri koy, Site menüsü › Kaldırılanlar, plan kuralı | C1 | §11.2 | Panelden ürün çıkarmak. **3. isteğin "çıkar"ı** | M |
| C3 | kasa | `ext_removed_at` (göç), satış ekranı ve Uzaktan listesi süzer, "Siteden kaldırılanlar"; Tuzla Tükendi notu (`homeBranch`) | C1 (eski sitede yalnız silinen kalem) | §11.3 eşitleme testleri; e2e | Kaldırılan ürün kasadan kalkar; Tuzla kasasında "uygulamada da tükenir" | S |
| D1 | panel | `POST /api/asilpos/uzaktan/menu`, anahtar ve `_ONCEKI`, rol eşlemesi, kayıtlar, zil; README | B2, C2 | §11.2 Uzaktan ucu | Görünmez | M |
| D2 | kasa (Uzaktan) | `GET/POST /api/kontrol/menu` vekili, Menü sekmesinde yerinde fiyat (şubeye göre), ekle, kaldır, "kasada henüz" satırı, Geçmiş | D1, A4 | §11.3 bulut testleri; e2e telefon | Uzaktan'dan site ürününde fiyat, ekle, kaldır, panele gitmeden. **1. isteğin son hâli** | L |
| E1 | site + panel | Sitedeki ad ve kategori panelden (`name`, `categoryKey`, `expect`) | B2 | Site ve panel testleri | Ürün kartında "Sitedeki adı" | S |

**Sıra:** S1 bağımsızdır ve öne alınır (yeni bir işletmeye kasa kurulmadan önce bitmiş olmalı); sonra A1 → A2 → A3 → A4 →
B1 → B2 → C1 → C2 → C3 → D1 → D2 → E1. A1, A3 ve B1 farklı depolarda olduğu için paralel
hazırlanabilir. İlk adım A1: tek depoda, var olan uçları kullanır, yalnız kasa ürününe dokunur (siteye ve uygulamaya
etkisi yok), Uzaktan'da sahibin hemen kullanacağı bir şey verir. A4'ten sonra sahip site ürününün fiyatını telefondan
(panelde) değiştirebilir; B2 ve C2 panelden ekleme ve çıkarmayı, D2 Uzaktan'da yerinde yapmayı getirir.

**Kod dışı adımlar:** D1 ve D2'den önce `ASILPOS_UZAKTAN_PANEL_SECRET` iki Vercel projesine (panel ve Uzaktan) aynı
değerle, okunabilir türde eklenir (sahibin kuralı: "anahtarlar okunabilir eklenir"; değer hiçbir yere yazılmaz).
Tuzla'nın resmî geçişi sahipte (§14).

**Belge güncellemeleri** (ilgili adımda): panel `docs/SITE-MENU.md`, `docs/FIYATLAR.md`, `docs/SENKRON.md`,
`docs/ASILPOS.md`; site `docs/PANEL-MENU.md` ve kasayla sözleşme belgesi (İş bölümü: ürün eklemenin yolu panel); kasa
`docs/03-ENTEGRASYON.md` §1, §2.1, §2.3, `docs/UZAKTAN-YONETIM.md`, `AGENTS.md` kural 6'ya 5.4'teki cümle.

## 13. Riskler ve açık sorular

Her birinin yanında ÖNERİLEN KARAR.

| # | Risk ya da soru | ÖNERİLEN KARAR |
| --- | --- | --- |
| R1 | Uzaktan hesabı ele geçirilirse fiyat değişebilir (D2) | Kabul: yalnız e-postası panel yöneticisi olan üye adına; her yazım öteki yöneticilere zil; saatlik sınır. Sertleştirmek gerekirse D2'de yalnız Uzaktan "sahip" rolüne açılır (tek satır: `uyeYapabilir`'in menü kuralı) |
| R2 | Panel ve Uzaktan aynı anda aynı fiyatı yazar | Var olan `expect` / `seen` ve 409 `stale`: eski görüntüden yazım yenisini ezmez; ikinciye güncel değer gösterilir |
| R3 | Site ulaşılamaz | Hiçbir yerde yarım kayıt yok (önce site); kasa ürünü komutları etkilenmez; zaman aşımında panel siteyi yeniden okur |
| R4 | İşarete bağlı adres CDN'i atlayıp veritabanını okur | Yalnız işaret değişince (yazımın hemen ardından, veritabanı uyanık) ve elle (30 sn sınırı); 15 dk yoklaması ETag'li kalır. Ölçülür: sitenin günlüğünde menü okuması sayısı ilk hafta izlenir |
| R5 | Canlı Marina kasası güncellenene dek kaldırılmış ürünü gri gösterir | Kabul: kasa gün sonunda güncellenir; davranış bugünküyle aynı |
| R6 | Kasada `ext_removed_at` göçü | Ekleme sütunu, varsayılan boş; geri dönüşte eski sürüm sütunu okumaz, zararsız |
| R7 | Aynı ürün iki kez açılır (çift dokunuş, zaman aşımı) | `requestId` ve 409 `duplicate_name` |
| R8 | Ad değişikliği metne bağlı testleri kırar | Aynı PR'da güncellenir (§9.4); e2e koruma kuralı geri dönüşü engeller |
| R9 | Sitenin kasa şubeleri ayarı Tuzla'yı içermez | Tuzla kasası 403 alır ve kasanın site kartı söyler; sahibe hatırlatılır (§14) |
| R10 | Tuzla panelde ModPOS iken Kasaya işle gereksiz iş üretir | Kod değişmez; sahip konsolda geçiş gününü girer (§10, §14) |
| R11 | Uygulamanın önbelleğindeki eski fiyat | Sipariş anında site canlı denetler (409 `total_changed`); kabul |
| R12 | Panelin kendi QR menüsü (`/menu`) 15 dk'ya kadar eski | Kabul (az kullanılıyor); ayrı iş değil |
| Q1 | Panelden eklenen ürün hemen menüde mi görünsün? | Evet, varsayılan açık; "Menüde hemen görünsün" kapatılırsa taslak olarak açılır |
| Q2 | Yeni ürün yalnız bir şubede satılacaksa? | Bu işte şubeye özel menü yok (K21): öteki şubede Tükendi ve kasada Gizle. Sık gerekirse sitede şubenin menü üyeliği ayrı tasarım |
| Q3 | Tuzla'ya ileri tarihli fiyat? | Sonraya (K14). Gerekirse yol: sitede ana şubeye de şube fiyatı satırı; uygulamanın menüsü ve sipariş fiyatlaması o satırı okur (site, L) |
| Q4 | Uzaktan'ın Tükendi'si de panel üzerinden mi gitsin? | Hayır (K24): kasa yolu çalışıyor, çevrimdışı kasada da giden kutusu var |
| Q5 | Sitenin paneli kalsın mı? | Kalır (içerik). Ekleme ve fiyat orada da yapılır; panelin yolu önerilir |
| Q6 | Müdür fiyat değiştirebilsin mi? | Hayır (K22). Sahip isterse: panelde müdüre yalnız kendi şubesinin şube fiyatı (yeni yetenek `fiyat.sube`) |
| Q7 | Kaldırılan ürün panelde pasif mi olsun? | Evet; bağ kalır, geri konunca aktif olur |
| Q8 | Kasa siteden gelen değişiklikte kişiyi de yazsın mı? | Hayır (K19); kaynak yazılır |
| Q9 | Kasa ürünü sonradan her yerde satılacaksa? | Elle: panelden "Sitede de satılsın" ile eklenir, kasa ürünü kaldırılır. Otomatik dönüştürme yok (satış geçmişi kasa ürününde kalır) |

## 14. Sahibe bugün söylenebilecekler (kod beklemeden)

1. **Fiyat (Tuzla, uygulama ve web):** Asil yönetim paneli › Ürünler › ürünün fiyatı (listede fiyat hücresi ya da ürün
   kartı); toplu: Ürünler › Fiyatlar › Toplu değiştir. Web hemen, uygulama birkaç dakikada, AsilPOS kasaları gün
   açıkken yaklaşık bir dakikada. Hemen görmek için kasada Yönetim › Ürünler › Siteyle eşitle.
2. **Marina'ya özel fiyat** (ileri tarihli de): Ürünler › Fiyatlar › Şube fiyatı.
3. **Yeni ürün (her yerde satılacak):** bugün sitenin panelinde (laffogato.net/admin › Kafe menüsü › Yeni), sonra Asil
   yönetim paneli › Ürünler › Site menüsü › Yalnız sitede › "Panelde aç ve bağla" (reçete ve maliyet için). Kasaya gün
   açıkken birkaç dakikada, en geç 15 dakikada gelir; hemen için kasada Siteyle eşitle.
4. **Ürünü menüden kaldırmak:** bugün sitenin panelinde listede "Tükendi" (her şubede gizler). Silmeyin. Paneldeki
   "Menüde aktif"i kapatmak yalnız Tuzla'da tükendi yapar.
5. **Tükendi:** kasada ya da bar ekranında; telefondan Uzaktan › Uzaktan yönetim › Menü; panelde Siparişler ›
   Tükenenler. Tuzla kasasında basılan Tükendi uygulamada ve webde de satışı kapatır.
6. **Yalnız kasada satılan ürün:** telefondan Uzaktan › Menü › Menü düzeni › Ürün ekle. Fiyatını değiştirmek ve
   kaldırmak bugün kasada: Yönetim › Ürünler › ürün (A1'den sonra telefondan da).
7. **Kasada gizle / göster:** Uzaktan › Menü ya da kasada Yönetim › Ürünler.
8. **Hatırlatma:** Tuzla gerçek kullanıma geçince Yönetim konsolunda Tuzla'nın kasa programını AsilPOS yapıp geçiş
   gününü girin (panel Tuzla için ModPOS fiyat listesi çıkarmayı bırakır). Sitede kasa şubeleri ayarının `marina,tuzla`
   olduğu Tuzla kasasında Yönetim › Site ve lafmaliyet'in site kartından görülür (hata yoksa doğru).

## 15. Kararlar

Her karar sonradan çevrilebilir; çevirmenin yolu yanında.

| # | Karar | Gerekçe | Nasıl çevrilir |
| --- | --- | --- | --- |
| K1 | Tek kaynak site; panel arka ofis, sitenin paneli içerik, Uzaktan telefon, kasa yalnız kasa alanları ve kasa ürünü | Uygulama ve web siteden satar; iki fiyat ayrışmasın | — (temel karar) |
| K2 | Kasanın site anahtarı fiyat ve menü yazamaz; kasa ve Uzaktan site ürününde paneli kullanır | Bütün kasalar tek anahtarı paylaşır ve Tuzla adına da konuşur; çalınan kasa uygulamanın fiyatını değiştirmesin | Sitede kasanın anahtarına yetki; önerilmez |
| K3 | Uzaktan → site yolu: Uzaktan bulutu → panel (yeni uç, ayrı anahtar) → site; kasaya komut değil | Kasa kapalıyken de çalışır, eşzamanlı yanıt verir, panelin çakışma ve geçmiş kurallarını yeniden kullanır, K2'yi korur | Kasa komutu + kasaya yetki (K2 ile çelişir) |
| K4 | Ara adım: kasa ve Uzaktan site ürününde panele derin bağlantı açar (A4) | En az kodla bugün kullanılabilir; D2 bitene dek yol | D2'den sonra bağlantı ikinci yol olarak kalır |
| K5 | Uzaktan'dan site yazımı: Uzaktan rolü sahip ya da yönetici **ve** aynı e-postalı etkin panel yöneticisi | Fiyat yetkisi tek yerde (panel) kalır | Yalnız sahip (R1) ya da panel rolü eşlemesi genişler |
| K6 | Uzaktan'da fiyatın kapsamı dükkânın şubesi: ana şubede taban (uyarıyla), başkasında şube fiyatı ("Hemen" varsayılan) | Telefondaki kişi o kasanın şubesine bakıyor; Tuzla'nın fiyatı zaten uygulamanınkidir | Pencereye "Bütün şubeler (taban)" seçeneği |
| K7 | Ürün açma sitede yeni imzalı uç; yalnız panelin anahtarı; `requestId` ile tekrar güvenli; aynı ad 409 | Zaman aşımında çift ürün olmasın; kasa açamasın | Aynı ad kuralı kaldırılabilir (`allowDuplicate`) |
| K8 | Kaldırmak = menüden kaldır (sitede yeni durum); silme yalnız sitenin panelinde, Kaldırılanlar'dan | Satış geçmişi, raporlar, şube fiyatı geçmişi ve bağlar korunsun | Silme yeniden listeye açılabilir; önerilmez |
| K9 | Kaldırılan ürün kasanın satış ekranından çıkar (`ext_removed_at`); panelde pasif, bağ kalır | Emekli ürün kasada gri kalabalık yapmasın; geri konabilsin | Kasada süzgeç kaldırılır (gri görünür) |
| K10 | Kasa ürünü için Uzaktan'a `urun.duzenle` ve `urun.kaldir`; kasadaki fiyat değişikliğinin denetim kaydı eski → yeni, tek işlemde | Sahibin isteği; kasa kural 4 ve 5 | — |
| K11 | Kasa herkese açık menüyü şubesiyle ve işarete bağlı adresle okur; kural 6'ya yeni istisna yok, cümle netleşir | Yeni ürün 15 dk beklemesin; Marina'nın Satışta'sı doğru | `m` kaldırılırsa `cdnStale` emniyet ağı kalır (≤ ~2,5 dk) |
| K12 | "Menüyü yenile" her kasa kullanıcısına, 30 sn sınırıyla, gün kapalıyken de | Sahibin "yenile deyince değişsin"i; yalnız okur | Yetkiye bağlanabilir (`urun.tukendi`) |
| K13 | Her ekran yansıma süresini yazar | Sahibin isteği: ne zaman geçeceği belli olsun | — |
| K14 | Tuzla (taban) için ileri tarihli fiyat bu işte yok | Uygulamanın fiyatlamasına dokunur, risk büyük; istekte yok | Q3'teki yol (site, L) |
| K15 | Sitedeki ad ve kategori panelden ayrı ve son adım (E1); panelin kendi adı bağımsız kalır | İki taraf adları bilerek farklı tutar (site müşteriye, panel tedarik ve kasaya) | — |
| K16 | Adlar: "Asil yönetim paneli" (dar yerde "Asil paneli"), "Yönetim konsolu", "sitenin paneli", "AsilPOS Uzaktan"; "yönetim paneli" sözü yalnız Asil'in | Sahibin sözü; üç "yönetim" karışmasın | Kısa ad tek sabitte (kasada `shared/`), değiştirmesi tek satır |
| K17 | Panelin kendi başlığı "Asil yönetim paneli", sekme "%s · Asil", ana ekran "Asil paneli"; alan adı ve iç ad `ladmin` kalır | Ürün adı Asil; alan adı değişirse kurulu kasalar ve e-postalar bozulur | Başlık sabiti |
| K18 | İç adlar, ortam değişkenleri, sözleşme ve kayıt değerleri değişmez | Kurulu kasa ve eski sürüm uyumu | Daraltma göçüyle (A3 deseni), ayrı iş |
| K19 | Kasa siteden gelen değişiklikte kişiyi değil kaynağı yazar | Sitenin kasaya giden alanları beyaz listedir; panel kullanıcılarının adları kafedeki makineye gerekmez | Sitenin okumasına `updatedBy` (KVKK değerlendirmesiyle) |
| K20 | Tuzla'da Tükendi uygulamayı da kapatır; kasa bunu `homeBranch` ile bilir ve söyler | Uygulama Tuzla köşkünün; doğru davranış, yalnız görünür olmalı | — |
| K21 | Şubeye özel menü yok; o şubede Tükendi ve Gizle | Kapsamı küçük tutar; site tek menü | Q2 |
| K22 | Müdür fiyat değiştirmez | Fiyat işletme genelidir; bugünkü kural | Q6 |
| K23 | Panelin yazımı sitede "Asil yönetim paneli · Ad"; Uzaktan'dan geleni "Ad (Uzaktan)" | Kimin, nereden yazdığı görünsün | — |
| K24 | Uzaktan'ın Tükendi'si bugünkü kasa yolundan kalır | Çalışıyor; şube kasada belli; çevrimdışında giden kutusu | Q4 |
| K25 | Site bağı yalnız L'Affogato'nun iki şubesinde (`tuzla`, `marina`); başka her şube ve işletmede kapalı doğar, kurulum ve dağıtım site adresini ve anahtarını vermez, arayüzde açma anahtarı yok | Sahibin notu (29 Kasım): yeni müşterilerde site ve uygulama yok, "açmazsın asla"; yanlış bağ başka işletmenin kasasına L'Affogato'nun menüsünü getirir | Bilerek yazılmış göçle şube eklenir |
| K26 | Sitesi olmayan işletmede menünün kaynağı kasadır; Uzaktan kasa ürünü komutlarıyla yönetir | Site yok; A1 yolu hazır, kasanın kendi kurallarıyla (yetki, denetim kaydı) uygulanır | Çok işletmeli panelde kaynak panele alınabilir (§16.2 F kolu) |
| K27 | Sitesiz işletmede panelden kasaya yazım (F kolu) çok işletmeli panelle birlikte tasarlanır; bu işin adımlarına girmez | Panel bugün tek işletmeli; önce işletme ayrımı | O tasarımda öne alınabilir |
| K28 | Panelin 'Sitede de satılsın'ı bu adımda yalnız ana şube (Tuzla) için ürün açar: seçenek Tümü ya da ana şube kapsamında görünür, açılan kalem öteki şubelerde satışa kapalı doğar. Öteki şubenin (Marina) kendi ürününü panelden açmak sonraki adımdır (docs/planlar/sube-urunleri.md) | Sahibin sözleri (29 Kasım): 'Marina ayrı ürün ekleyeceğim, Tuzla ayrı' | Sonraki adımda şube seçimi eklenir |

## 16. Sitesi olmayan işletme (yeni müşteriler)

Sahibin notu (29 Kasım 2026): "Şu anda Tuzla Marina ve Tuzla Köşk sitelerle eşitlensin; diğer yeni satacaklarımız sadece
Asil yönetim paneli, uzaktan yönetim paneli (lafpos.laffogato.net) ve kasa olacak; e-ticaret sitesi, uygulama yok. Şu an
aktif iki şube bizim olduğundan onların olması önemli; yenilerinde otomatik kapatırsın ve açmazsın asla."

Sahibin sözü (29 Kasım 2026): "Marina ayrı ürün ekleyeceğim, Tuzla ayrı ürün ekleyeceğim."

§1–§15 sitesi olan işletmeyi (L'Affogato'nun iki şubesi) anlatır. Sitesi olmayan işletmede "tek kaynak site" (K1) yoktur;
bu bölüm o kolu ekler. Site bağı yalnız `tuzla` ve `marina` şubelerinindir (K25).

### 16.1 Bugünkü durum (kod, 29 Kasım)

- **Kasa:** site bağı kasa bilgisayarının ayar dosyasındaki `LAFFOGATO_URL`'dir (`server/sync/laffogato-link.ts` ›
  `siteLinked`); yoksa siteye hiçbir istek gitmez (kasa `AGENTS.md` kural 6) ve her ürün yalnız kasa ürünüdür. Arayüzde
  açma anahtarı yoktur.
- **Kurulum bağı dağıtıyor:** panel, kurulum koduyla kurulan **her** kasaya site adresini ve sitenin kasa anahtarını
  verir (`src/lib/asilpos/kurulum.ts` › `kurulumBaglantilari`: panelin ortamında site çifti tanımlıysa; çağıranlar
  `src/server/asilpos/kurulum.ts` ve `src/server/asilpos/acilis.ts`). Tuzla kasası bağını böyle aldı. Aynı yol yeni bir
  işletmenin kasasına da L'Affogato'nun site adresini verirdi: imzalı uçlar 403 döner (sitenin kasa şubeleri ayarı yalnız
  iki şube) ama herkese açık menü anahtarsız okunur ve kasa L'Affogato'nun menüsünü kendi ürünleri gibi açar.
  **Kapatılmalı (S1).**
- **Süren dağıtım** (kasa `server/sync/baglanti-dagitim.ts`, 10 dakikada bir) yalnız kasada zaten tanımlı bağı günceller,
  kapalı bağı açmaz. Yani tek giriş kapısı kurulum kodudur.
- **Panel tek işletmelidir:** `siteUrl()` adres boşken de laffogato.net'e düşer; Site menüsü, şube fiyatı ve siteye yazım
  yolları işletme ayrımı yapmaz. Çok işletmeli panel ayrı tasarımdır.

### 16.2 Hedef

| Yüzey | Sitesi olan şube (Tuzla, Marina) | Sitesi olmayan işletme |
| --- | --- | --- |
| Menünün kaynağı | Site (K1) | Kasa (K26): her ürün kasa ürünü |
| Kasa | §3'teki gibi | Site ekranları ve bağlantıları hiç görünmez (Siteyle eşitle, "Sitede ürün ekle", site kartı, online sipariş, Tuzla notu). Ürün ekle, düzenle, kaldır, fiyat kasada |
| Uzaktan | Site ürününde panel yolu (A4, D2), kasa ürününde komut (A1) | Yalnız komut yolu: `urun.ekle`, `urun.duzenle`, `urun.kaldir`, `urun.satis`, `urun.gorunum` (A1 ile tamam). Panel bağlantısı ve D2 ekranı çıkmaz |
| Asil yönetim paneli | §3'teki gibi | "Sitede de satılsın", Site menüsü, şube fiyatı ve menüden kaldır yok. Ürün ve fiyat panelin kendi verisidir (reçete, maliyet); kasayla adla eşleşir. Panelden kasaya yazım F kolunda |
| Yansıma | §5 | Kasada hemen; Uzaktan komutu en geç 5 dk (komuttan sonra 10 dk boyunca dakikada bir) |

**F kolu (panelden kasaya, sitesiz):** sahibin üçüncü isteği ("panelden ürün, fiyat ekle çıkar; kasada anlık ya da yenile
ile") sitesi olmayan işletmede site üzerinden karşılanamaz. Yol: panel → Uzaktan bulutu → kasa, var olan komutlarla
(`urun.ekle`, `urun.duzenle`, `urun.kaldir`); D1'in ayrı anahtarı ters yönde de kullanılır, kasa komutu kendi yönetim
ucuyla uygular ve sonucu Geçmiş'e yazar. Kasanın site anahtarıyla ilgisi yoktur, K2 bozulmaz. Çok işletmeli panelle
birlikte tasarlanır (K27); o güne dek sitesiz işletme menüsünü kasada ve Uzaktan'da yönetir (bugün eksiksiz).

### 16.3 Adımlara etkisi

- **S1 (panel, S; öne alınır):** şubenin site bağı şube başına ve varsayılan kapalı. `kurulumBaglantilari` site çiftini
  yalnız bağı açık şubeye verir; açık olanlar göçle `tuzla` ve `marina`. Arayüzde anahtarı yoktur: yeni şube ve yeni
  işletme kapalı doğar, açmak ancak bilerek yazılmış bir göçle olur. Panelin `GET /api/panel/pos/baglanti` yanıtı da
  bağı kapalı şubeye site çiftini göndermez. Testler: bağı kapalı şubenin kurulum yanıtında, açılış yanıtında ve
  bağlantı yanıtında site çifti yok; iki şubede var; şube ekranında bağı açan bir alan yok.
- **A1:** sitesiz işletmenin Uzaktan'daki bütün menü yönetimidir (kasa #208).
- **A2, A3 (ad):** etkilenmez.
- **A4, B2, C2, C3, D2, E1:** siteye bağlı her yeni ekran ve bağlantı "site bağlı mı"ya bakar (kasada `siteLinked`,
  Uzaktan'da kasanın özeti, panelde şubenin site bağı). Kabul ölçütü: e2e'de site bağı yokken ekranda site, uygulama ve
  web sözü, panel bağlantısı geçmez.

### 16.4 Sitesi olmayan işletmede sahibin üç isteği

1. **Uzaktan'dan ekle, çıkar, fiyat:** A1 komutlarıyla, kasaya en geç 5 dakikada. Site, uygulama ve web yoktur.
2. **Ad:** aynı ("Asil yönetim paneli").
3. **Panelden ekle, çıkar, fiyat:** F kolu, çok işletmeli panelle. O güne dek kasada ve Uzaktan'da.
