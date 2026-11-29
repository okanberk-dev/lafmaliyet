# Tasarım: kasa menüyü panelden alır (ve şubenin menüsü)

Sahibin kararı (29 Kasım 2026, 14:00 ve 14:25; [sube-urunleri.md](sube-urunleri.md) §8): "Kasa menüyü her zaman
ladmin'den alsın … buraya [lafpos.laffogato.net] eklenen ürün ladmin'de de gözüksün"; onay: "tek kayıt panelde, iki
ekran (panel ve AsilPOS Uzaktan), kasa panelden alır". Bu belge o planın **1. adımıdır** (tasarım) ve aynı modele
dayanan şube işlerini kapsar: Ş-E3, Ş-E4, Ş-E5, Ş-E7, Ş-E8, Ş-E9, Ş-E10, Ş-E11, Ş-E12, M-C1, M-C2, M-C3, M-E1
(`KALANLAR.md` §4 madde 6–13 ve 25).

Yalnız tasarımdır; **kod değişmedi**. Koda bakılarak yazıldı: panel main `cf7fd29b`, kasa (`okanberk-dev/lafpos`) main
`66fdc87` (kasa #212), site (`okanberk-dev/laffogato`) main `916a8243` (site #305). Dosya yolları üç depoya göredir:
"panel", "kasa", "site" diye anılır. Belgedeki fiyatlar, adlar ve kimlikler uydurma örnektir; hiçbir sır değeri yoktur.
İstek sayıları koddaki aralıklardan **hesaplanmıştır, ölçülmemiştir** (§3.5). Sahibe soru sorulmadı: her açık noktada
önerilen seçenek **KARAR** olarak yazıldı (§12); gerçekten sahibin vereceği kararlar §12.3'te, kısa listede.

## Özet

- **Panelde yeni bir kayıt: satış kalemi.** Kasada ve müşteri yüzünde "tek ürün" olan şey (M ve L boyu birlikte) bugün
  sitede ve kasada tek kayıt, panelde ise boy boy ayrı satırdır ve kalıcı bir kimliği yoktur. Panele `sale_items`
  eklenir; kasanın tanıdığı kimlik budur. Kalemin **şubeleri** (`sale_item_branches`) ve **şube fiyatı**
  (`sale_item_branch_prices`) panelde durur. İki şubede satılan ürün tek kayıttır, fiyatı şubeye göre.
- **Kasanın menü ucu:** `GET /api/panel/pos/menu` (şubenin kasa anahtarıyla imzalı, koşullu, tek yanıt). Şubenin
  ürünleri, o an geçerli fiyatı, kategori, KDV, görsel, laffogato.net kimliği.
- **Yeni düzenli istek yok.** Menü değişince kasa bunu var olan yoklamalardan öğrenir: sitesi olan şubede sitenin 20
  saniyelik sürüm sinyalinden (yeni alan), her şubede AsilPOS Uzaktan'ın itme ve nabız yanıtından, hiçbiri yoksa 10
  dakikalık bağlantı sorusunun yanıtından. Hedef: Tuzla ve Marina'da çoğunlukla 20–30 sn, en geç ~1,5 dk; sitesiz şubede
  satış sürerken ≤ 1 dk, kasa boştayken ≤ 5 dk.
- **Kasada ürünün kaynağı** `extSource`: `'laffogato'` (bugün), `'panel'` (yeni) ya da boş (yerel). laffogato.net
  kimliği ayrı sütuna (`site_menu_id`) taşınır: online sipariş, Tükendi ve gün sonu satırı bu sütunla eşleşir, kaynak
  değişse de kopmaz.
- **Geçiş üç kipli ve şube şube:** `site` (bugün) → `karma` (panelden yalnız siteye bağlı olmayan ürünler gelir, site
  eşitlemesi sürer) → `panel` (kasa ürünü ve fiyatı yalnız panelden alır). Kip panelde şubenin ayarıdır; kasa onu gün
  kapalıyken, yedek alarak uygular. Geçiş satır silmez, yalnız etiket değiştirir: geri dönüş aynı anahtarla.
- **Tükendi ve Gizle kasada kalır** (Tükendi sitesi olan şubede bugünkü gibi siteyle ortak). Panelin ucu "bu şubenin
  menüsünde mi"yi (kalıcı) taşır, "bugün bitti"yi taşımaz.
- **Uzaktan'ın Menü sekmesi panele yazar** (ayrı anahtarlı uç; kasa kapalıyken de). **Kasada eklenen ürün panele
  bildirilir** (giden kutusu; kimlikle eşleşir, adla değil).
- **Görsel** siteden bağımsız, S3 uyumlu bir depoda durur (taşınabilir; Vercel'e özgü depo seçilmedi).
- **laffogato.net** panelin beslediği yüz olur: sitede kalemin hangi şubede satıldığı kalıcı bilgi (tek ek sütun);
  uygulamanın sözleşmesi kırılmaz; web menüsü Tuzla'nın kalır; Marina'nın ürünü yalnız uygulamada ve masa QR'ında.
- **Uygulama 25 PR** (§11): ilk üçü birbirinden bağımsız ve hemen başlanabilir: panelde veri modeli (P1), kasada
  `site_menu_id` sütunu (K1), sitede menü işareti (S1).

## 1. Hedef ve değişmeyenler

### 1.1 Hedef

| Nereden | Nereye yazar | Kasa nasıl alır |
| --- | --- | --- |
| Asil yönetim paneli | Panelin kaydına; Tuzla ve Marina'nın müşteri yüzüne çıkan ürününde laffogato.net'e de | Panelin menü ucundan |
| AsilPOS Uzaktan (telefon) | Panele (ayrı anahtarlı uç) | Panelin menü ucundan |
| Kasa (Yönetim › Ürünler) | Kasaya hemen; panele bildirilir (internet yoksa sıraya girer) | Zaten kasada |
| Sitenin paneli (laffogato.net/admin) | Siteye; panele haber (var olan ping) | Panelin menü ucundan (panel siteden çektikten sonra) |

Bitti ölçütü (plan Aşama 2): panelde Marina için eklenen ürün Marina kasasında bir iki dakikada ve Marina'nın masa QR
menüsünde görünür; Tuzla kasasında, webde ve uygulamanın Tuzla menüsünde görünmez.

### 1.2 Değişmeyenler

1. **Canlı şubede kesinti yok (P6).** Her PR tek başına yayına çıkar ve tek başına geri alınır. Kasanın menüyü nereden
   aldığı şubenin kipine bağlıdır; kip `site` iken (varsayılan) kasa bugünkü gibi çalışır.
2. **Kasa internetsiz satar.** Ürünün işleyen kopyası kasadadır (P7); panel ulaşılamazsa kasa son listeyle sürer.
3. **Para kuruş tam sayı, fiyat KDV dahil; açık adisyon eski fiyatla** (kasa `AGENTS.md` kural 1 ve 2). Panel lira tutar,
   uçlarda kuruşa `Math.round(TL * 100)` ile çevirir (var olan kural, `docs/SITE-MENU.md` › Değerlerin karşılığı).
4. **Yalnız ekleme.** Sözleşmelerin `version`'ı 1 kalır; yeni alanlar isteğe bağlıdır; eski kasa, eski panel ve eski site
   bilmediği alanı yok sayar (§11.4). Eski adlar, yollar ve ortam değişkenleri tanınmaya devam eder.
5. **Kasanın site anahtarı fiyat yazamaz** (menu-yonetimi.md K2). Kasanın panel anahtarı da müşteri yüzündeki ürünün
   fiyatını değiştiremez (§4.4).
6. **Senkron bütçesi:** yeni zamanlayıcı ve yeni düzenli istek yok (§3.5).
7. **Online sipariş, masa QR'ı, Tükendi ve karaoke** bugünkü yollarından sürer (§5.4).
8. **Geçmiş bozulmaz:** kasada ürün satırı silinmez ve kimliği (`products.id`) değişmez; adisyon kalemleri, Z ve raporlar
   aynı kalır. Panelde `products` satırları, reçeteler ve fiyat geçmişi yerinde durur.
9. **Yeni anahtar kasaya gitmez:** Uzaktan ↔ panel anahtarı (`ASILPOS_UZAKTAN_PANEL_SECRET`) yalnız iki Vercel
   projesindedir; kurulum kodu ve bağlantı dağıtımı onu taşımaz.

## 2. Veri modeli (panel)

### 2.1 Bugün (koddan)

| Ne | Nerede | Not |
| --- | --- | --- |
| Ürün | `products` (`src/server/db/schema.ts`): ad + boy (`M`, `L`, `Tek`) benzersiz (`products_name_size_uq`), `price` lira, `active`, `show_on_menu` | Şube yok. Her boy ayrı satır; reçete ve maliyet satıra bağlı |
| Site bağı | `products.site_menu_id` + `site_menu_slot` (`M` / `L`) | Bir site kalemine en çok iki satır |
| Fiyat geçmişi | `product_prices` | Kaynaklar: `manual`, `suggestion`, `bulk`, `undo`, `site`, `create` |
| Şube fiyatı | Sitede (`menu_item_branch_prices`); panelde kopyası `integration_state` › `menu_site_branch_prices` | Yalnız siteye bağlı üründe; Tuzla tabandır (`docs/FIYATLAR.md` › Şube fiyatı) |
| Kasaya giden | `GET /api/panel/pos/urunler`: yalnız maliyet (`src/server/asilpos/products.ts`) | Ürün ve fiyat gitmez |

Eksik olan: M ve L'yi tek ürün olarak tanıyan kalıcı bir kimlik; ürünün şubesi; siteye bağlı olmayan ürünün şube
fiyatı; KDV ve görsel (panel bunları bugün hiç tutmaz; sitenin panel okuması da vermez: site `docs/PANEL-MENU.md` ›
Okuma).

### 2.2 Yeni tablolar

**`sale_items` (satış kalemi):** kasada ve müşteri yüzünde tek ürün.

| Sütun | Tür | Anlamı |
| --- | --- | --- |
| `id` | serial | Kasaya giden kimlik (telde metin: `"184"`). Bir daha verilmez |
| `name` | text | Kasada görünen ad. Siteye bağlı kalemde sitedeki ad; değilse panelin adı |
| `category_id` | integer → `categories` | Panelin kategorisi (bağlı olmayan kalemin kasadaki kategorisi) |
| `kdv_rate` | integer, boş olabilir | Yüzde (0, 1, 10, 20). Boş: bağlı kalemde sitenin oranı, değilse 10 |
| `is_service` | boolean | Hizmet (karaoke saati): reçetesiz, kasada `isService` |
| `image_key` | text, boş olabilir | Görsel deposundaki anahtar (§6.3) |
| `site_menu_id` | text, benzersiz, boş olabilir | laffogato.net kalemi (`mnu-0123`). `products.site_menu_id` ile aynı tutulur |
| `origin` | text | Nereden açıldı: `panel`, `site`, `uzaktan`, `kasa` |
| `origin_ref` | text, benzersiz, boş olabilir | Kasadan geldiyse `<şube>:<kasadaki ürün kimliği>` (çift kayıt önleme, §7) |
| `request_id` | text, benzersiz, boş olabilir | Uzaktan'ın ya da kasanın isteğinin kimliği (yeniden gönderim güvenliği) |
| `rev` | integer, varsayılan 1 | Kasaya giden alanlardan biri değişince artar (çakışma denetimi, §4.4) |
| `archived_at` | timestamptz, boş olabilir | Menüden kaldırıldı (her şube; M-C2) |
| `created_at`, `updated_at`, `updated_by` | | |

`products.sale_item_id` (integer → `sale_items`) eklenir: bir kalemin en çok iki satırı olur (M ya da Tek satırı kalemin
`priceMinor`'ı, L satırı `priceMinorL`'si). **Taban fiyat `products.price`'ta kalır**; reçete, maliyet, fiyat geçmişi
ve bütün hesaplar bugünkü gibi `products` satırını okur.

**`sale_item_branches` (kalemin şubeleri):** birincil anahtar (`sale_item_id`, `branch_id`).

| Sütun | Anlamı |
| --- | --- |
| `on_menu` boolean | Kalem bu şubenin menüsünde. `false`: şubenin menüsünden kaldırıldı (kalıcı; Tükendi değil). Satır silinmez: kasa "kaldırıldı"yı satırdan okur, yokluktan değil |
| `customer_menu` boolean | Müşteri yüzünde de (uygulama, masa QR'ı; Tuzla'da web). Yalnız `site` özelliği açık şubede anlamlı (§8) |
| `sort_order` integer, boş olabilir | Şubedeki sıra (kasada yalnız ürün ilk gelirken uygulanır) |
| `added_by`, `added_at`, `updated_at` | |

Satırı olmayan şubede kalem yoktur: kasaya gitmez, o şube seçiliyken Ürünler listesinde görünmez (§2.5).

**`sale_item_branch_prices` (şube fiyatı):** birincil anahtar (`sale_item_id`, `branch_id`, `effective_from`). Sitenin
tablosuyla aynı kural (site `docs/PANEL-MENU.md` › Şube fiyatı): satır eklenir, silinmez; kendi anından sonrakinin
anına dek geçerlidir; yalnız anı gelmemiş satır iptal edilir.

| Sütun | Anlamı |
| --- | --- |
| `price_minor` integer, boş olabilir | M ya da tek boy, kuruş. Boş: o andan sonra yine taban |
| `price_minor_l` integer | L, kuruş; 0 = taban L |
| `effective_from` timestamptz | Geçerlilik anı |
| `source` text | `panel` (satırın sahibi panel) ya da `site` (sitenin satırının aynası) |
| `created_by`, `created_at` | |

**Tek okuyucu:** kalemin bir şubede bir andaki fiyatı = o şubenin o anda yürürlükteki satırı, yoksa taban
(`products.price`). Saf işlev panelde zaten var (`src/lib/prices/branch.ts`, "şubedeki fiyat"); menü ucu, Ürünler ve
Fiyatlar aynı işlevi kullanır.

- **Siteye bağlı kalemde** satırın sahibi site kalır: yazım bugünkü gibi önce siteye gider (`setBranchPrice` eylemi,
  `src/server/prices/branch-write.ts`); panel tablosu sitenin satırlarının aynasıdır (`source = 'site'`, her çekmede ve
  yazımın yanıtıyla yenilenir). Bugün `integration_state` › `menu_site_branch_prices`'ta duran kopya bu tabloya taşınır.
  Tuzla bağlı kalemde tabandır (sitenin kuralı), satır almaz.
- **Bağlı olmayan kalemde ve sitesiz şubede** satırın sahibi paneldir (`source = 'panel'`); her şube satır alabilir.

**Menü işareti:** `integration_state` › `pos_menu:<şube>` = `{ n, at, digest }`. Kasaya giden bir alanı değiştiren her
yazım, yazımla **aynı işlemde** o kalemin şubelerinin sayacını artırır (tek işlev: `touchBranchMenu`). Hangi dosyaların
çağırması gerektiğini bir test tarar (`tests/fiyatlar.test.ts`'in "fiyat yazan her yol geçmişe yazar" kalıbı).

### 2.3 Göç ve geri doldurma

Yalnız genişletme (yeni üç tablo, `products`'a boş olabilir bir sütun): canlıdaki eski sürüm göçten etkilenmez (göç
derlemede, eski sürüm hizmet verirken çalışır). Numara birleştirmede verilir (açık PR #209 da göç taşıyor).

1. Siteye bağlı her kalem kimliği (`products.site_menu_id`, farklı değerler) için bir `sale_items` satırı:
   `origin = 'site'`, `site_menu_id` dolu, ad sitenin kopyasındaki ad (`menu_site_items`; yoksa panelin adı). O kimliğin
   satırları `site_menu_slot`'larıyla bağlanır.
2. Kalan `products` satırları ada göre gruplanır (ad + boy zaten benzersiz): bir ad bir kalem, `origin = 'panel'`. Aynı
   adın hem `Tek` hem `M` ya da `L` satırı varsa `Tek` ayrı kalem olur (göç sayısını yazar; beklenen sıfır ya da birkaç).
3. `sale_item_branches`: **yalnız bağlı kalemler**, `site` özelliği açık her şube için (`branches.features`,
   `src/lib/branch-features.ts` › `siteBagli`), `on_menu = true`, `customer_menu = true`. Sitede kalıcı şube bilgisi
   gelince (§8.1) panel bu satırları sitenin dediğine çeker.
4. **Bağlı olmayan var olan kalem hiçbir şubeye üye yapılmaz.** Bugün kasaya gitmiyorlar; kendiliğinden gitmeye
   başlamaları kasada beklenmedik ürün ve çift kayıt demek olurdu. Yönetici ürün kartından şubesini seçince gider (§2.5).
5. `sale_item_branch_prices`: sitenin şube fiyatı kopyası `source = 'site'` ile yazılır.
6. `rev = 1`; işaret sayaçları sıfırdan başlar.

Sıra: göç önce canlı verinin kopyasında denenir (`lm_yedek_prova`; `KALANLAR.md` §2). Denetim sorguları (bitti ölçütü):
her `products` satırının bir kalemi var; bağlı kalem sayısı = farklı `site_menu_id` sayısı; hiçbir kalemin ikiden çok
satırı yok; Ürünler, Fiyatlar, Site menüsü ve `GET /api/panel/pos/urunler` çıktıları göçten önce ve sonra bayt bayt
aynı. `products.sale_item_id`'yi zorunlu yapan daraltma ayrı ve geç bir göçtür.

**Geri alma:** kod geri alınır; tablolar ve sütun durabilir (kimse okumaz) ya da ayrı göçle düşürülür.

### 2.4 Yazım kuralları

| Değişen | Bağlı kalem (laffogato.net'te de var) | Bağlı olmayan kalem |
| --- | --- | --- |
| Taban fiyat, ad, kategori, menüden kaldır | Önce siteye, site kabul edince panel (bugünkü kural; ad ve kategori M-E1, kaldırma M-C1 ile) | Yalnız panel |
| Şube fiyatı | Önce siteye (bugünkü kural) | Panel |
| Şubeler (`on_menu`) | §8.1 gelince önce siteye; o güne dek bağlı kalemin şubeleri panelde değiştirilmez (sitenin durumu geçerli) | Panel |
| KDV, görsel | Sitenin (panel okur, kasaya geçirir) | Panel |

Her başarılı yazım kalemin `rev`'ini ve etkilenen şubelerin işaretini artırır, satış fiyatı geçmişine (`product_prices`)
ve İşlem geçmişine şubesiyle yazar. `product_prices.source`'a iki değer eklenir: `uzaktan`, `kasa`.

### 2.5 Ekranlar (Ş-E4)

- **Yeni ürün** (`src/app/panel/urunler/new-product.tsx`): "Hangi şubede satılacak" (çoklu; varsayılan seçili şube,
  "Tümü"de boş ve zorunlu). `site` özelliği açık şube seçiliyse "Müşteri menüsünde de göster" (bugünkü "Sitede de
  satılsın"ın yeni adı ve şubeli hâli; Marina için siteye yazım §8.1'e bağlı, o güne dek Marina'da kapalı ve nedeni
  yazılı).
- **Ürün kartı:** "Satıldığı şubeler" kartı (şube şube: menüde, müşteri menüsünde, şubedeki fiyat).
- **Ürünler listesi:** şube seçiliyken yalnız o şubenin kalemleri; "Tümü"de hepsi, sütunda şubeler. Hiçbir şubeye üye
  olmayan kalem "Şubesiz" süzgecinde (yalnız yönetici).
- **Fiyatlar › Şube fiyatı:** bağlı olmayan kalemler de listelenir (bugün yalnız bağlılar).

### 2.6 Satılan şubenin ek ihtiyacı (bu modelin sınırı)

Model şubeyi tanır ama **işletmeyi tanımaz**: ad + boy benzersizliği (`products_name_size_uq`), POS adı eşleştirmesi
(`pos_mappings.pos_name` birincil anahtar), hammaddeler ve reçeteler panel genelidir. Başka bir işletmenin "Latte"si
L'Affogato'nunkiyle aynı satır olamaz. Bunun çözümü ürünlere ve şubelere bir **ürün kümesi** (katalog) sütunudur ve
Ş-E8'in ilk adımıdır (çok işletmeli panel; menu-yonetimi.md K27). Menü ucu, kasa ve Uzaktan tarafı bundan bağımsızdır:
"şubenin kalemleri"ni okurlar; küme gelince değişmezler (§10).

## 3. Kasanın menü ucu (panel)

### 3.1 İstek

```
GET https://ladmin.laffogato.net/api/panel/pos/menu?sube=marina
x-laf-timestamp: 1796461203
x-laf-signature: v1=<hex>
If-None-Match: "41.1796436000"
```

- **İmza:** öteki kasa uçlarıyla aynı (`posRequestCaller` → `checkAsilposRequest`, `src/server/asilpos/branch.ts`,
  `src/lib/asilpos/request.ts`): şubenin kendi kasa anahtarı, yol ve sıralı sorgu imzada, ±5 dakika. **Şube anahtardan
  tanınır**; sorgudaki `sube` yalnız denetimdir (farklıysa 409).
- **Sorgu:** `sube` (isteğe bağlı), `after` (yalnız `complete: false` yanıtından sonra; §3.3), `uygulanan` ve `kip`
  (kasanın son uyguladığı işaret ve kip; panel şubenin satırına yazar, §5.3). Başka sorgu 400.
- Makine ucudur: oturumla açılmaz. `Cache-Control: no-store`. README'nin uç tablosuna eklenir
  (`tests/belgeler.test.ts`).

### 3.2 Yanıt (200)

```json
{
  "version": 1,
  "now": "2026-12-05T09:00:03.000Z",
  "sube": "marina",
  "kaynak": "karma",
  "isaret": "41.1796436000",
  "nextPriceAt": "2026-12-06T02:00:00.000Z",
  "complete": true,
  "imageBase": "https://foto.ornek.test/",
  "categories": [
    { "key": "espresso", "name": "Espresso", "sort": 2, "siteKey": "espresso" },
    { "key": "pc-14", "name": "Etkinlik", "sort": 40 }
  ],
  "items": [
    { "id": "184", "rev": 12, "name": "Fıstıklı Latte", "category": "espresso", "kdv": 10,
      "priceMinor": 19500, "priceMinorL": 21500, "onMenu": true, "sort": 40,
      "image": "https://foto.ornek.test/urun/4b1f0c2a9d3e7f61.webp", "siteMenuId": "mnu-0123",
      "updatedAt": "2026-12-05T08:59:41.000Z" },
    { "id": "207", "rev": 3, "name": "Karaoke saati", "category": "pc-14", "kdv": 20,
      "priceMinor": 45000, "priceMinorL": 0, "onMenu": true, "sort": 5, "image": null,
      "siteMenuId": null, "service": true, "updatedAt": "2026-12-02T11:20:00.000Z" },
    { "id": "151", "rev": 9, "name": "Balkabaklı Latte", "category": "espresso", "kdv": 10,
      "priceMinor": 18000, "priceMinorL": 0, "onMenu": false, "sort": 41, "image": null,
      "siteMenuId": "mnu-0098", "updatedAt": "2026-12-01T10:00:00.000Z" }
  ]
}
```

| Alan | Anlamı | Kasadaki karşılığı |
| --- | --- | --- |
| `kaynak` | Şubenin kipi: `site`, `karma`, `panel` (§5.1). `site`'de `items` boştur | `sync_state` › `panel.menu` |
| `isaret` | Menünün işareti; `ETag` aynı değerdir | Son uygulanan işaret |
| `nextPriceAt` | Şubenin sıradaki fiyat anı (yoksa `null`). O an gelince hiçbir şey yazılmaz; kasa o anda bir kez çeker | Var olan fiyat anı zamanlayıcısı (`server/jobs.ts` › `schedulePriceSync`) |
| `complete` | Liste tam mı (§3.3) | `false` ise hiçbir ürün "kaldırıldı" sayılmaz |
| `imageBase` | Görsellerin kabul edilen kökü (§6.3) | Küçük kopya yalnız bu kökten indirilir |
| `categories[]` | `key`, `name`, `sort`; siteye bağlı kategoride `siteKey` (sitenin 12 kategorisinden biri) | `categories.extKey`; `siteKey` varsa kasadaki site kategorisi yeniden kullanılır |
| `items[].id` | Panelin kalem kimliği | `products.extId`, `extSource = 'panel'` |
| `items[].rev` | Kalemin sürümü | `products.ext_rev` (yeni) |
| `name` | 1–120 karakter | `name` |
| `category` | `categories[].key` | `categoryId` |
| `kdv` | Yüzde, tam sayı | `kdvRate` (satış anında kaleme dondurulur) |
| `priceMinor`, `priceMinorL` | Bu şubede **şu an** geçerli fiyat, kuruş, KDV dahil; L 0 = tek boy | `price`, `priceL` (0 → boş) |
| `onMenu` | Bu şubenin menüsünde mi (kalıcı). `false`: satış ekranından çıkar, silinmez | `products.ext_removed_at` (yeni) |
| `sort` | Şubedeki sıra | `sort` (yalnız ürün ilk gelirken; sonra kasanın) |
| `image` | Herkese açık https adresi ya da `null` | `image` |
| `siteMenuId` | laffogato.net kalemi; yoksa `null` | `products.site_menu_id` (yeni) |
| `service` | Hizmet ürünü (isteğe bağlı, yoksa `false`) | `isService` |
| `description`, `allergens`, `tags` | İsteğe bağlı; bağlı kalemde sitenin | Aynı adlı alanlar |

**Bilerek gitmeyenler:** maliyet, reçete, kâr (maliyet ayrı uçta: `GET /api/panel/pos/urunler`; ona isteğe bağlı `id`
alanı eklenir ki bağlı olmayan ürünün maliyeti de eşleşsin); Tükendi (§4.5); kasanın kendi alanları (istasyon, kısa
ad, renk, gizli, sık kullanılan, porsiyon sayacı, satış adı); kişilerin adları.

### 3.3 Koşullu istek, boyut, sayfalama

- **ETag = `isaret`.** `If-None-Match` tutuyorsa 304, gövde yok.
- **İşaretin değeri** `"<n>.<p>"`: `n` şubenin yazım sayacı (§2.2), `p` şubenin geçmiş son fiyat anı (saniye; hiç yoksa
  0). Böylece yazım olmadan gelen fiyat anı da işareti değiştirir (sitenin `priceEpoch` kuralı,
  site `src/lib/seo/site-data.ts`).
- **Kendini onarma:** 200 yanıtı üretilirken içeriğin özeti (`digest`) saklananla karşılaştırılır; farklıysa (bir yazım
  yolu sayacı artırmayı unutmuş) sayaç o anda artırılır ve günlüğe uyarı düşer. Kaçan bir değişiklik en geç yedek
  yoklamada (§3.4 C) yakalanır.
- **Boyut (tahmin):** kalem başına ~250 bayt; 150 kalemlik şube ~40 KB (gzip'le ~6 KB).
- **Sayfalama yok (KARAR).** Tek yanıt. Emniyet sınırı 2.000 kalem: aşan şubede `complete: false` ve `nextAfter` gelir,
  kasa `?after=<nextAfter>` ile sürdürür ve liste tamamlanmadan hiçbir ürünü kaldırmaz.

### 3.4 Hata kodları

| Durum | Gövde | Ne zaman | Kasa ne yapar |
| --- | --- | --- | --- |
| 304 | — | İşaret aynı | Hiçbir şey |
| 400 | `{"error":"invalid","field"}` | Bozuk `after`, bilinmeyen sorgu | Hata kartı; yeniden denemez |
| 401 | `{"error":"unauthorized"}` | İmza yok, yanlış, 5 dakikadan eski | Var olan anahtar uyarısı |
| 409 | `{"error":"wrong_branch","sube","expected"}` | Sorgudaki şube anahtarın şubesi değil | Uygulamaz; var olan şube uyarısı |
| 429 | `{"error":"rate_limited"}` + `Retry-After` | Şube başına dakikada 12'den çok istek | Süre kadar bekler |
| 503 | `{"error":"not_configured"}` | Şubenin kasa anahtarı yok | Son listeyle sürer |
| 500 | `{"error":"server_error"}` | Beklenmeyen hata | Son listeyle sürer; yedek yoklamada yeniden |
| 404 (JSON'suz) | — | Eski panel: uç yok | Özelliği kapalı sayar, `site` kipinde kalır |

### 3.5 Değişiklik işareti: hangi yoklamaya biner

Kasa bugün üç yere düzenli gider (koddan):

| Yoklama | Aralık | Dosya (kasa) | Günde istek (kasa başına; gün 14 saat açık) |
| --- | --- | --- | --- |
| Sitenin sürüm sinyali `GET /api/pos/orders/version` | Gün açıkken 20 sn, gece en sık 3 dk | `server/sync/laffogato-orders.ts` › `onlineOrdersTick` | ~2.520 + ~200 |
| Uzaktan'a canlı özet itmesi `POST /api/uzaktan/push` | Değişiklikte en sık 15 sn; gün açıkken 5 dk nabız | `server/sync/cloud.ts` | 168 + satışa göre |
| Uzaktan Merkez nabzı `POST /api/merkez/nabiz` | 5 dk; komuttan sonra 10 dk boyunca 1 dk | `server/sync/merkez.ts` | 288 |
| Panele bağlantı sorusu `GET /api/panel/pos/baglanti` | 10 dk | `server/sync/baglanti-dagitim.ts` | 144 |

**KARAR: işaret üç taşıyıcıya biner; hiçbiri yeni düzenli istek değildir.**

| | Taşıyıcı | Hangi şube | Nasıl | Gecikme |
| --- | --- | --- | --- | --- |
| A | Sitenin sürüm sinyali | Sitesi olan (Tuzla, Marina) | Panel, menü yazımından sonra siteye imzalı `POST /api/panel/menu/mark {branch}` atar; site o şubenin `panel` işaretini yeniler; sinyalin yanıtına isteğe bağlı `panel` alanı eklenir (S1). Sinyal veritabanına dokunmaz | ≤ 20 sn + çekim; art arda değişiklikte en geç ~1,5 dk |
| B | Uzaktan'ın itme ve nabız yanıtı | Her şube | Panel Uzaktan'a imzalı `POST /api/uzaktan/menu-isareti {sube, isaret}` atar; bulut değeri saklar; itmenin ve nabzın yanıtına isteğe bağlı `menu` alanı eklenir (K3). İşaret gelince kasa 10 dakikalık hızlı nabza geçer (komut gelince olduğu gibi) | Satış sürerken sonraki itmede (çoğunlukla ≤ 1 dk); kasa boştayken ≤ 5 dk; ilk işaretten sonraki 10 dk boyunca ≤ 1 dk |
| C | Bağlantı sorusunun yanıtı | Her şube (yedek) | Var olan yanıta isteğe bağlı `menu: {isaret, kaynak}` eklenir (P2). Kip değişikliği de buradan öğrenilir | ≤ 10 dk |

Kasa değişen işareti görünce menü ucunu **koşullu** çeker: işaret başına bir kez, zorunlu eşitlemeler arası en az 60 sn
(`MARKER_SYNC_MIN_MS`, bugünkü taban; 30 fiyatlık toplu değişiklik sonda tek çekimde toplanır). Ayrıca: gün açılınca bir
kez, kasa yeniden başlayınca bir kez, `nextPriceAt` anında bir kez. Gün kapalıyken işaret değişse de çekilmez; gün
açılınca çekilir. Kullanıcı isterse "Menüyü yenile" (30 sn sınırı; menu-yonetimi.md §5.2) hemen çeker.

**Bütçe (hesap; iki kasa, günde 30 menü değişikliği varsayımıyla):**

| Kaynak | Bugün | Bu tasarımla eklenen | Reddedilen seçenek: panele 60 sn'de bir yoklama |
| --- | --- | --- | --- |
| Panelin Vercel işlev çağrısı | Kasa başına günde 144 (bağlantı sorusu) + gün sonu | Değişiklik başına kasa başına en çok 1 çekim: günde ≤ 60; gün açılışı ve yeniden başlama için kasa başına 2. Ayda ~1.900 | Kasa başına günde 840, ayda 25.200; iki kasa 50.400; yirmi kasa 504.000 |
| Panelin Postgres'i (boşta kalınca uyur; `docs/DEPLOY.md` § 3) | Bağlantı sorusu günde 144 kez okur | İşaretle tetiklenen çekim veritabanını uyandırmaz: o yazımla zaten uyanıktır. Bağlantı sorusuna bir küçük okuma eklenir (yeni uyanma yok). Gün açılışında en çok 1 uyanma | Gün boyu dakikada bir okuma: veritabanı açık saatlerde hiç uyumaz (günde 14 saat, ayda ~420 saat hesap süresi) |
| Sitenin işlev çağrısı | Sinyal: kasa başına günde ~2.700 | Değişiklik başına 1 (`mark`): günde ~30. Sinyalin kendisi artmaz, veritabanına gitmez | — |
| Uzaktan'ın işlev çağrısı | İtme ve nabız | Değişiklik başına 1: günde ~30 | Kasa başına günde 840 |
| Upstash komutu | Nabız: MGET + SET + MGET (kasa `docs/07-UZAKTAN-ERISIM.md` §4) | Yazım: değişiklik başına 2 komut (günde ~60, ayda ~1.800). Okuma: **0 ek komut**: değer nabzın ve itmenin zaten yaptığı okumaya alan olarak eklenir (kabul ölçütü: kasa `tests/uzaktan-kota.test.ts` komut sayısı değişmez) | Kasa başına günde 840 okuma, ayda 25.200 |

Sağlayıcıların plan sınırları bu belge için doğrulanmadı; tablo oranı gösterir. Sitesiz şubede "kasa boştayken de 1
dakika" istenirse tek yol ayrı bir yoklamadır ve bedeli son sütundur; önerilmez (§12.1 KM-6).

### 3.6 Kasa `AGENTS.md` kural 6'ya eklenecek cümle

> Asil yönetim panelinin menü ucu (`GET /api/panel/pos/menu`) kendi zamanlayıcısıyla yoklanmaz: yalnız değişen menü
> işaretiyle çekilir (sitenin sürüm sinyalindeki `panel` alanı, AsilPOS Uzaktan'ın itme ve nabız yanıtındaki `menu`
> alanı ya da 10 dakikalık bağlantı sorusunun yanıtı), işaret başına bir kez, koşullu (ETag) ve zorunlu eşitlemeler
> arası en az 60 sn; ayrıca gün açılınca, kasa yeniden başlayınca ve şubenin fiyat anında birer kez. Gün kapalıyken
> çekilmez. Panel bağlantısı yoksa ya da şubenin kipi `site` ise hiç istek gitmez.

## 4. Kasada ürünün kaynağı ve kimliği

### 4.1 Sütunlar (kasa göçü, yalnız ekleme; `npm run db:generate`)

| Sütun (`products`) | Anlamı | Geri doldurma |
| --- | --- | --- |
| `site_menu_id` text, boş olabilir | laffogato.net kaleminin kimliği. Online sipariş kalemi, Tükendi yazımı, gün sonu satırı, maliyet haritası, seçenek profili ve görselin küçük kopyası **bununla** eşleşir | `ext_source = 'laffogato'` olan satırlarda `ext_id`'nin kopyası |
| `ext_rev` integer, boş olabilir | Panel kaleminin son uygulanan sürümü | Boş |
| `ext_removed_at` integer, boş olabilir | Şubenin menüsünden kaldırıldı (panelde `onMenu: false`; sitede menüden kaldırılan kalem, M-C3). Satış ekranı, Tükenenler ve Uzaktan'ın listesi göstermez | Boş |

`extSource` üç değer alır: `'laffogato'`, `'panel'`, boş (yerel). `categories.extSource` da `'panel'` alabilir.
`(ext_source, ext_id)` benzersizliği yerinde kalır.

**İlk kasa adımı (K1) davranış değiştirmez:** bugün "siteden gelen ürün" sorusunu `extSource === 'laffogato'` ve `extId`
ile soran her yer, siteyle ilgili işlerde `site_menu_id`'yi okur. Dokunulan yerler: `server/sync/laffogato-orders.ts`
(sipariş kaleminin ürünü, `writeSiteAvailability`), `server/sync/site-outbox.ts`, `server/sync/lafmaliyet.ts` (gün sonu
satırının `siteMenuId`'si, ek kimlikleri, maliyet haritası), `server/sync/option-profile.ts`, `server/services/media.ts`,
`server/routes/admin.ts` (satış adı çakışması), `shared/pos-name.ts`. "Bu alan kasada değişir mi" sorusu (`synced_field`)
`extSource`'a bakmaya devam eder (§4.4).

### 4.2 Üç kip ve kimin neyi güncellediği

| Ürün | `site` kipi (bugün) | `karma` kipi | `panel` kipi |
| --- | --- | --- | --- |
| `extSource = 'laffogato'` | Site eşitlemesi (ad, fiyat, KDV, görsel, yeni ürün, Satışta) | Aynı | Kalmaz (hepsi `'panel'` olur, §5.2) |
| `extSource = 'panel'` | Yok | Panel eşitlemesi; **yalnız `siteMenuId`'si boş kalemler** | Panel eşitlemesi (ad, fiyat, KDV, kategori, görsel, yeni ürün, `onMenu`); Satışta'sı `site_menu_id`'si varsa siteden |
| Yerel (kaynak boş) | Kasa | Kasa; panele bildirilir (§7) ve panel kabul edince `'panel'` olur | Aynı |

**İki kaynak çakışmaz, çünkü:**

1. Site eşitlemesi yalnız `extSource = 'laffogato'` satırları okur ve yazar (bugünkü kod:
   `server/sync/laffogato-menu.ts` › `applyMenu`, `previewMenu`).
2. `karma` kipinde panel eşitlemesi `siteMenuId`'si dolu kalemi **hiç uygulamaz**: o ürün siteden gelir. Aynı ürün iki
   kaynaktan aynı anda gelse de iki kez oluşmaz, sıra yarışı olmaz.
3. Site eşitlemesi yeni ürün açmadan önce aynı `site_menu_id`'li bir ürün (hangi kaynaktan olursa olsun) var mı diye
   bakar; varsa açmaz (emniyet).
4. Panelde, `karma` kipindeki bir şubenin üyesi olan bağlı olmayan kalem sonradan siteye bağlanamaz ("Müşteri menüsünde
   de göster" kapalı, nedeni yazılı): kasada `'panel'` kaynaklı duran ürünün sitedeki ikizi açılmasın. Şube `panel`
   kipine geçince serbesttir.
5. `panel` kipinde site eşitlemesi ürün açmaz, ürün alanı yazmaz (§5.4).

### 4.3 Panel eşitlemesinin uygulaması (kasa, yeni `server/sync/panel-menu.ts`)

Tek veritabanı işlemi, sonra olay (kural 5); değişiklik varsa denetim kaydı "menü senkronu (Asil yönetim paneli)" (kural 4).

- Yeni kalem: ürün açılır (`extSource = 'panel'`, `extId`, `ext_rev`, `site_menu_id`); kategorisi `siteKey` ile var olan
  site kategorisine, yoksa `key` ile `'panel'` kaynaklı kategoriye; sıra ilk gelişte `sort`. Site seçenek grupları
  (süt, şurup, shot) yalnız `siteKey`'i olan kategoride ve yalnız ürün ilk gelirken bağlanır (bugünkü kural,
  `server/sync/option-profile.ts`).
- Var olan kalem: ad, kategori, KDV, M ve L fiyatı, görsel, `site_menu_id`, `ext_rev` yazılır. Kasa alanlarına
  dokunulmaz. Fiyat değişikliği denetim kaydında eski → yeni tutarla.
- `onMenu: false`: `ext_removed_at = şimdi`; `true`'ya dönerse boşalır. `active` (Tükendi) değişmez.
- Listede hiç olmayan `'panel'` kaynaklı ürün: yalnız `complete: true` listede ve iki ardışık çekimde yoksa
  `ext_removed_at` yazılır (panelde kalem silinmiş). Satır silinmez.
- Bekleyen kasa bildirimi olan ürüne (§7, giden kutusu) dokunulmaz: panelin görüntüsü o yazımdan eskidir.
- Açık adisyon etkilenmez: kalem `unitPrice`, `basePrice` ve `kdvRate`'i eklendiği anda taşır.

### 4.4 Çakışma kuralı

**Kim neyi nereden değiştirir:**

| Ürün | Panel | Uzaktan | Kasa (Yönetim › Ürünler) |
| --- | --- | --- | --- |
| Müşteri yüzünde olan (`site_menu_id` dolu) | Evet | Evet (panel üzerinden) | **Hayır** (409 `synced_field`: "Asil yönetim panelinde ya da AsilPOS Uzaktan'da değiştirin"). Kasa alanları, Tükendi ve Gizle serbest |
| Yalnız kasada ve panelde olan (`extSource = 'panel'`, `site_menu_id` boş) | Evet | Evet | Evet: kasada hemen geçerli, panele bildirilir |
| Yerel (kaynak boş) | — | Bugünkü komutlar | Evet (bugünkü gibi); panele bildirilir |

Gerekçe: kasa bilgisayarı kafede durur; çalınan bir kasa uygulamanın fiyatını değiştirememeli (menu-yonetimi.md K2).
Uzaktan'ın yazımı kişinin oturumu ve ayrı anahtarla gelir (§6).

**İki yerde aynı anda (kasa çevrimdışıyken):** kasanın bildirimi gördüğü sürümü taşır (`seen: {id, rev}`). Panel kalemin
`rev`'i aynıysa yazar ve yeni `rev`'i döner. Değilse **panelinki geçer**: 409 `{"error":"stale","item":{…}}`; kasa
panelin değerini uygular. Kayıtlar:

- Panel: satış fiyatı geçmişi ve İşlem geçmişi "Kasa (Kadıköy) · Ali: 200 → 210 ₺ uygulanmadı; panelde 220 ₺ (Selin,
  14:02)".
- Kasa: denetim kaydı "Panelde bu arada 220 ₺ yapılmış (14:02); kasadaki 210 ₺ değişikliği geçersiz oldu" (önemli) ve
  yönetim şeridinde bir kez bildirim.
- Arada kasada 210 ₺'den yapılan satışlar değişmez (satış anında dondurulur).

Sıra: internet dönünce önce giden kutusu boşalır, sonra menü çekilir; çekim bekleyen bildirimi olan ürüne dokunmaz
(§4.3). Panel ↔ site arasındaki çakışma bugünkü `expect` ve 409 `stale` kuralıyla sürer (`docs/SITE-MENU.md`).

### 4.5 Tükendi ve Gizle'nin yeri

| Kavram | Anlamı | Sahibi | Nerede durur | Menü ucu taşır mı |
| --- | --- | --- | --- | --- |
| **Menüde** | Ürün bu şubenin menüsünde (kalıcı) | Panel | `sale_item_branches.on_menu`; kasada `ext_removed_at` | Evet (`onMenu`) |
| **Tükendi / Satışta** | Bugün bitti (geçici, şubeye göre) | Kasa; sitesi olan şubede siteyle ortak | Kasa `products.active`, `soldOutBy`; site `menu_item_availability` | Hayır |
| **Gizle** | Kasanın satış ekranında gösterme | Kasa | `products.hidden` | Hayır |
| **Porsiyon** | Günlük sayaç | Kasa | `products.portionsLeft` | Hayır |

- Sitesi olan şubede Tükendi bugünkü yoldan sürer: kasa kendi satırını siteye yazar (çevrimdışıysa giden kutusu),
  sitedeki değişikliği (panelin Tükenenler kartı, sitenin paneli) imzalı okumadan alır. Tek fark: eşleşme
  `site_menu_id` ile.
- Sitesiz şubede Tükendi yalnız kasadadır; Uzaktan `urun.satis` komutuyla değiştirir (bugünkü gibi).
- Uzaktan'ın `urun.satis` ve `urun.gorunum` komutları kasaya gitmeye devam eder (menu-yonetimi.md K24): bunlar kasanın
  alanlarıdır, panele taşınmaz.

## 5. Geçiş, şube şube

### 5.1 Kip ve anahtarı

Şubenin ayarı (panel, `branch_settings`; yeni grup `pos.menu`, alan `kaynak`): `site` (varsayılan), `karma`, `panel`.
Yalnız yönetici değiştirir; ekran Şube ayarları › AsilPOS. `site` özelliği olmayan şube yalnız `panel` alabilir ve yeni
açılan sitesiz şube `panel` ile doğar (§10).

Kasa kipi panelden öğrenir (bağlantı sorusunun ve menü ucunun yanıtı) ve **yalnız gün kapalıyken** uygular: gün açıksa
bekletir, gün kapanınca uygular (bağlantı dağıtımının "bekleyen" kalıbı, kasa `server/sync/baglanti-dagitim.ts` ›
`applyPendingConnections`). Uygulamadan önce adlı yedek alır (`backupNamed("menu-kaynagi-oncesi")`, `server/jobs.ts`);
yedek alınamazsa geçiş yapılmaz.

### 5.2 Yeniden etiketleme (`karma` → `panel`)

Tek işlemde, satır silmeden ve açmadan:

1. Kasadaki her `extSource = 'laffogato'` ürünü için panelin listesinde `siteMenuId`'si aynı kalem bulunur.
2. Bulunan ürün: `extSource = 'panel'`, `extId = <panelin kimliği>`, `ext_rev`; `site_menu_id` olduğu gibi kalır.
3. Kip `sync_state` › `panel.menu`'ye yazılır (`kip`, an, yedeğin adı); denetim kaydı "Menünün kaynağı Asil yönetim
   paneli oldu: 131 ürün eşlendi".
4. Sonra olağan panel eşitlemesi: panelde olup kasada olmayan kalemler açılır.

Ürünün kasadaki kimliği (`products.id`) değişmediği için adisyon kalemleri, raporlar, seçenek bağları, istasyon ve kısa
ad aynen kalır.

**Geri dönüş (`panel` → `karma`):** aynı işlemin tersi: `site_menu_id`'si dolu `'panel'` ürünleri `extSource =
'laffogato'`, `extId = site_menu_id` olur; site eşitlemesi yeniden ürün ve fiyat uygular. Panelde kip `karma`'ya
alınınca kasa gün kapanınca uygular. Acil durumda kasada, patron PIN'iyle: Yönetim › Site ve Asil paneli › "Menüyü
yeniden siteden al" (hemen; etiket değişikliği açık adisyonu etkilemez). Yedek ayrıca durur.

### 5.3 Kuru çalıştırma ve karşılaştırma raporu

`karma` kipindeki kasa panelin listesini zaten alır. Yönetim › Site ve Asil paneli › "Panele geçişi dene" (ve kip
`panel`'e alınmadan önce kendiliğinden) hiçbir şey yazmadan şu raporu çıkarır; özetini panele de gönderir (menü ucunun
sorgusundaki `uygulanan` ve `kip`'in yanında ayrı küçük uç: `POST /api/panel/pos/menu/rapor`), panel Şube ayarları'nda
gösterir:

| Satır | Anlamı | Geçişi engeller mi |
| --- | --- | --- |
| Eşleşen | Kasadaki site ürünü ↔ panel kalemi (`siteMenuId`) | — |
| Alan farkı | Eşleşen üründe ad, M, L, KDV ya da kategori farklı ("Latte: kasada 195,00 ₺, panelde 190,00 ₺") | Evet (fiyat ve KDV); ad ve kategori uyarı |
| Kasada var, panelde yok | Siteden gelmiş, panelde kalemi olmayan ürün (panelde "Yalnız sitede") | Evet: önce panelde "Panelde aç ve bağla" |
| Panelde var, kasada yok | Geçişte kasada açılacak ürünler | Hayır; liste gösterilir (yanlışsa panelde şubesi düzeltilir) |
| Yerel ürünler | Kaynağı boş ürünler | Hayır (§7 ile eşlenir ya da yerel kalır) |

Engelleyen satır varken panelde kip `panel`'e alınamaz (eylem reddeder), kasa da uygulamaz.

**Önkoşullar:** o şubenin kasası K2–K4'ü kurmuş; panel P1–P3; site S2 (panel KDV'yi ve görseli bilsin); rapor temiz.

**Sıra (KARAR):** önce Marina, en az bir hafta sorunsuz çalıştıktan sonra Tuzla. Uygulama ve web Tuzla'nındır; ilk
geçişte çıkabilecek bir menü hatası müşteri yüzüne en az Marina'da yansır. Geçiş günü sahibe sorulur (§12.3).

### 5.4 Site bağlantısından kalanlar (`panel` kipinde)

| Bağlantı | `panel` kipinde |
| --- | --- |
| Herkese açık menü (`/api/mobile/v1/menu?branch=`) | Yalnız seçenek grupları için okunur (`customization`: süt, şurup, shot, şeker); ürün açmaz, ürün alanı yazmaz. Aralıklar aynı (15 dk, ETag) |
| İmzalı menü okuması (`GET /api/panel/menu?branch=`) | Yalnız Satışta / Tükendi ve Tükendi kilidi için (`isActive`, `onMenu`), `site_menu_id` ile. Fiyat, ad uygulanmaz |
| Sürüm sinyali | Aynı (siparişler, karaoke, sitenin `menu` işareti; artı `panel` alanı) |
| Online sipariş | Kalem `menuItemId` → `products.site_menu_id` (`server/sync/laffogato-orders.ts`). Ürün kasada yoksa bugünkü gibi barın istasyonuna düşer |
| Tükendi yazımı | `site_menu_id` ile, bugünkü kilit ve giden kutusu kurallarıyla |
| Masa QR'ı | Kasa yalnız kod üretir ve siteye bildirir (`tables.qrCode`); menüyü site gösterir. Değişmez |
| Gün sonu satırı | `siteMenuId` + `slot` aynen gider; yanına `urunId` (panelin kalem kimliği) eklenir. Panel önce `urunId` ile eşler, sonra bugünkü sırayla (`src/lib/asilpos/day.ts` › `resolvePosLine`) |

Seçenek gruplarının panele taşınması bu işin dışında tutuldu (§12.1 KM-9).

## 6. Uzaktan'ın Menü sekmesi panele yazar (adım 5) ve fotoğraf (Ş-E10)

### 6.1 Yol ve yetki

```
Telefon (lafpos.laffogato.net) → Uzaktan bulutu  GET/POST /api/kontrol/menu   (oturum, dükkân başlığı)
Uzaktan bulutu → panel                         POST /api/asilpos/uzaktan/menu (imzalı, ayrı anahtar)
panel → (bağlı kalemde) laffogato.net          bugünkü yazım yolu
panel → işaret → kasa                          §3.5
```

Uç ve anahtar menu-yonetimi.md §6.2 ve §6.4'te tasarlanmıştı (D1, D2); burada kapsamı genişler: yalnız site kalemleri
değil, şubenin **bütün** kalemleri.

- **Anahtar:** `ASILPOS_UZAKTAN_PANEL_SECRET` (en az 32 karakter; değişimde `_ONCEKI` ile iki değer birlikte kabul
  edilir). İki Vercel projesinde durur, **kasaya gitmez**: kurulum kodu ve `GET /api/panel/pos/baglanti` onu taşımaz
  (test). Okunabilir türde eklenir (sahibin kuralı); değeri hiçbir yere yazılmaz.
- **Kasa kapalıyken de çalışır:** yazım panele gider; kasa açılınca alır. Yanıt eşzamanlıdır (≤ ~10 sn).
- **Yetki (KARAR):** Uzaktan'da **sahip** (kasa ürünü komutlarındaki kural: kasa `shared/kontrol.ts` ›
  `KASA_URUNU_YALNIZ_SAHIP`) **ve** panelde aynı e-postalı etkin yönetici. Panel her istekte yeniden denetler;
  değilse 403 `not_admin`. Saatte e-posta başına 60 yazım (429). Satılan şubenin sahibinin panel rolü Ş-E8'de
  belirlenir (§10).
- **Şube:** dükkânın şubesi kasanın bildirdiği şube kimliğidir (açılış verisine `branchId` eklenir: menu-yonetimi.md
  §6.3, M-A4'ün kalanı; K5 ile birlikte); yoksa "Kasa güncel değil". "Tümü" seçiliyken yazım yok (bugünkü kural, kasa
  `docs/UZAKTAN-YONETIM.md` › Hedef kasa).

### 6.2 Gövde ve yanıt

```json
{ "v": 1, "op": "ekle", "requestId": "0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c", "branch": "marina",
  "actor": { "email": "selin@ornek.test", "name": "Selin", "role": "sahip" },
  "item": { "name": "Bal Kabaklı Latte", "category": "espresso", "kdv": 10,
            "priceMinor": 19000, "priceMinorL": 0, "customerMenu": true } }
```

```json
{ "ok": true, "item": { "id": "211", "rev": 1, "name": "Bal Kabaklı Latte", "priceMinor": 19000 },
  "isaret": "42.1796436000",
  "message": "Ürün eklendi. Marina kasasına bir iki dakikada gelir; uygulamada birkaç dakika içinde görünür." }
```

| `op` | Veri | Not |
| --- | --- | --- |
| `oku` | — | Şubenin kalemleri (menü ucunun alanları), kategoriler, `can: {ekle, duzenle, kaldir, gorsel}` |
| `ekle` | `item` | `requestId` ile tekrar güvenli (aynı kimlik ikinci kez gelirse aynı kalem döner) |
| `duzenle` | `id`, `seen: {rev}`, değişen alanlar (`name`, `category`, `kdv`, `priceMinor`, `priceMinorL`, `customerMenu`, `effectiveFrom`) | `seen.rev` tutmuyorsa 409 `stale` ve güncel kalem |
| `kaldir`, `geri-koy` | `id`, `seen: {rev}` | Şubenin menüsünden kaldırır (`on_menu`); silmez |
| `gorsel` | `id`, `seen`, `image: {key, sha256}` ya da `image: null` | §6.3 |

Hatalar (ileti Türkçe, ekranda olduğu gibi gösterilir): 400, 401, 403 `not_admin`, 409 `stale`, 409 `duplicate_name`,
429, 502 `site` (bağlı kalemde siteye ulaşılamadı; panelde hiçbir şey yazılmaz), 503.

**Uzaktan ekranı** (kasa `src/pages/kontrol/MenuDuzeni.tsx`, `MenuSekmesi.tsx`): panel yolu açıkken (bulutta anahtar var,
şubenin kipi `karma` ya da `panel`) "Ürün ekle", "Düzenle", "Kaldır" panele gider; satırda "Panelde değişti · kasaya
bir iki dakikada geçer". Panel yolu yoksa (anahtar yok, eski panel, kip `site`) bugünkü komutlar çalışır
(`urun.ekle`, `urun.duzenle`, `urun.kaldir`): geri dönüş yolu budur. Tükendi ve Gizle her zaman komuttur (§4.5).

### 6.3 Fotoğraf

**Nerede durur (KARAR):** S3 uyumlu, herkese açık bir nesne deposunda (Cloudflare R2), panelin kendi kovasında; sitenin
kovasından ve laffogato.net'ten bağımsız. Sitenin görsel deposuyla aynı kalıp (site `docs/GORSEL-DEPOSU.md`): anahtar
içerikten (`urun/<sha256'nın ilk 16 hanesi>.webp`), nesne değişmez (`immutable`), satırda yalnız anahtar.

- **Taşınabilirlik:** S3 arayüzü her yerde vardır (kendi sunucuda MinIO); taşımak kovayı kopyalayıp bir ortam değişkenini
  değiştirmektir. Vercel Blob bilerek seçilmedi (panelin Z fotoğrafları oradadır ve özeldir; ürün görseli herkese açık
  ve kalıcı adres ister).
- **Panelde yeri:** `src/server/storage/drivers.ts`'teki sürücü arayüzüne (`PhotoDriver`) bir `s3` sürücüsü ve
  `publicUrl(anahtar)`. Ortam: `URUN_GORSEL_S3_ENDPOINT`, `URUN_GORSEL_S3_BUCKET`, `URUN_GORSEL_S3_ACCESS_KEY_ID`,
  `URUN_GORSEL_S3_SECRET_ACCESS_KEY`, `URUN_GORSEL_PUBLIC_URL` (`docs/DEPLOY.md`'ye yazılır). Tanımlı değilse fotoğraf
  alanı hiç görünmez; geri kalan her şey çalışır.
- **Yükleme:** tarayıcı fotoğrafı küçültür (en uzun kenar 1.600 px, WebP; panelin var olan küçültücüsü
  `src/lib/photo-compress.ts` kalıbı), panelden **ön imzalı** tek kullanımlık bir yükleme adresi alır (Uzaktan'da bulut
  aracılığıyla), dosyayı doğrudan depoya koyar, sonra `gorsel` işlemiyle anahtarı bildirir. Panel nesneyi sorar (tür
  `image/webp` ya da `image/jpeg`, en çok 600 KB, özet tutuyor mu) ve kaleme yazar. Fotoğraf baytları iki Vercel
  işlevinden geçmez.
- **Kasada:** `image` yalnız yanıttaki `imageBase` kökünden kabul edilir; küçük kopya (256 px) bugünkü gibi veri
  klasöründe tutulur (`server/services/media.ts`; kural "yalnız sitenin adresi"nden "site ya da panelin duyurduğu kök"e
  genişler; site bağı olmayan kasada da çalışır).
- **Bağlı kalemde görselin sahibi sitedir** (müşteri yüzü): panel sitenin adresini geçirir. Uzaktan'dan bağlı kaleme
  fotoğraf, site yazımda görseli kabul edene dek (§8.3) "Görseli laffogato.net panelinden değiştirin" bağlantısıdır.
- Kasa bugünkü `urun.gorsel` komutunu tanımaya devam eder (yalnız sitenin adresi); yeni yol onu kullanmaz.

## 7. Kasada eklenen ürün panele bildirilir (Ş-E11)

Kasada Yönetim › Ürünler'de ürün eklenince, yerel ya da `site_menu_id`'siz panel ürünü düzenlenince ya da kaldırılınca
(kasa `server/routes/admin.ts`), aynı veritabanı işleminde giden kutusuna bir kayıt girer (`outbox`: hedef
`'lafmaliyet'`, tür `urun.bildir`, ürün başına tek kayıt `urun:<ürün kimliği>`, son hâl geçerli). İnternet varsa hemen
gider; yoksa bekler, internet dönünce gider (kasa `server/sync/catch-up.ts`). Ürün kasada o anda satılabilir.

```
POST /api/panel/pos/menu/urun        (şubenin kasa anahtarıyla imzalı)
{ "v": 1, "sube": "kadikoy", "op": "ekle", "kasaUrunId": "01JF3Q8Z5T7W9X2Y4A6B8C0D1E",
  "actor": "Ali",
  "item": { "name": "Ev Limonatası", "categoryName": "Soğuk içecekler", "kdv": 10,
            "priceMinor": 12000, "priceMinorL": 0, "service": false } }
→ 201 { "ok": true, "id": "212", "rev": 1, "created": true }
```

- **Kimlikle eşleşme:** panel kalemi `origin = 'kasa'`, `origin_ref = "kadikoy:01JF3Q…"` ile açar (benzersiz). Aynı
  bildirim yeniden gelirse yeni kalem açılmaz: 200 `created: false` ve aynı `id`. Kasa yanıtla ürününü `extSource =
  'panel'`, `extId`, `ext_rev` yapar (aynı satır; geçmiş korunur). Sonraki `duzenle` ve `kaldir` bildirimleri `seen:
  {id, rev}` taşır (§4.4).
- **Adla birleştirme yok.** Panelde o şubede aynı adlı bir kalem varsa (Türkçe büyük / küçük harf ve boşluk farkı
  gözetmeden) panel kendiliğinden bağlamaz: 409 `{"error":"duplicate_name","item":{…}}`. Kasa kaydı "Panelde aynı adla
  ürün var" diye Site ve Asil paneli'nde gösterir; yönetici **Bağla** derse (`op: "bagla"`, `id`) panel o kaleme
  `origin_ref`'i ve şubeyi yazar, kasa ürününü ona etiketler. Panelde de yöneticiye "Kasadan gelen ürünler" kartı aynı
  seçimi sunar. Böylece iki ayrı ürün yanlışlıkla tek ürün olmaz, aynı ürün de iki kez açılmaz.
- **Panelde:** kalem yalnız o şubede, `customer_menu = false` açılır; reçetesi boştur. Zil: "Kadıköy kasasında yeni ürün:
  Ev Limonatası (Ali)". Reçete ve maliyet buradan girilir.
- **Müşteri yüzü (KARAR):** kasada eklenen ürün uygulamaya, webe ve masa QR'ına **kendiliğinden çıkmaz**; yönetici
  panelde ya da Uzaktan'da "Müşteri menüsünde de göster"e basar (tek dokunuş). Uzaktan'dan eklenen üründe seçenek
  ekleme anında sunulur (varsayılan açık). Gerekçe §4.4'teki kural; çevirmesi §12.3.
- **Var olan yerel ürünler:** kasada bir kezlik "Yerel ürünleri panele bildir" (patron; liste gösterilir, seçilenler
  gider). Bilerek gizli hizmet ürünleri (saatlik oda ücreti, platform ücreti) listede yoktur.
- **Gün sonu:** satır `urunId` taşıdığı için panelde "eşleşmeyen ürün" uyarısı bu ürünlerde biter; ad değişse de bağ
  kopmaz.
- **Hatalar:** 400 ve 422 park edilir (Site ve Asil paneli'nde görünür, yeniden denenmez); 401, 5xx ve ağ hatası artan
  beklemeyle yeniden denenir; 404 (eski panel) özelliği kapalı sayar, kayıt bekler.

## 8. laffogato.net panelin beslediği yüz (adım 7 ve Ş-E3)

Sitenin menüsü, uygulamanın menüsü ve masa QR menüsü tek kayıttan okunmaya devam eder (site `menu_items`; plan P9).
Sitenin paneli elle giriş için açık kalır; oradaki değişiklik panele var olan ping'le döner.

### 8.1 Kalemin şubeleri: kalıcı bilgi (Ş-E3)

Bugün sitede şubeye göre iki şey var: geçici Satışta / Tükendi (`menu_item_availability`) ve fiyat
(`menu_item_branch_prices`). "Bu kalem bu şubenin menüsünde hiç yok" bilgisi yok; 29 Kasım'dan beri panelin açtığı
kalem öteki şubede "Tükendi" satırıyla kapatılıyor (site #305), bu da o şubenin Tükenenler listesini dolduruyor.

**KARAR: tek ek sütun.** `menu_item_availability`'ye `"listed" boolean not null default true`. Kalem bir şubede,
menüdeyken (`menu_items."isActive"`), o şubede listeliyken ve o şubede tükenmemişken satılır. Satırı olmayan şubede
kalem listelidir ve satıştadır (bugünkü davranış). Bu şubenin okuyucularının hepsi o satırı zaten okuyor
(`listBranchAvailability`): uygulamanın menüsü (`src/lib/mobile/menu.ts`), masa QR'ı ve web
(`src/lib/seo/site-data.ts` › `listSiteMenu`), sipariş fiyatlaması (`resolveCafeLines`), panel okuması, sürüm sinyalinin
özeti. Kural tek yerde değişir (`src/lib/panel/menu-availability-core.ts` › `soldAtBranch`).

- **Göç** (ekleme; `npm run db:bundle`): sütun; veri adımı 29 Kasım'dan beri panelin açtığı kalemlerin öteki şubedeki
  kapalı satırlarını (`create` olay kaydındaki `closedBranches`) `listed = false, "isActive" = true` yapar. Geri alma:
  sütun düşürülmeden önce veri adımının tersi (o satırlar yeniden `isActive = false`).
- **Panel okuması** (`GET /api/panel/menu`): kalemde `branches: ["tuzla"]` (listeli olduğu şubeler) ve
  `writes.listed: true`. Kasanın okumasında (şubenin görünümü) listeli olmayan kalem `listed: false` gelir; `site`
  kipindeki kasa onu satış ekranından ve Tükenenler'den çıkarır (`ext_removed_at`), eski kasa bugünkü gibi "Tükendi"
  görür.
- **Yazım:** `POST /api/panel/menu {id, branch, listed}` (yalnız panelin anahtarı; kasanın anahtarı 403). Kalem açma
  ucuna (`POST /api/panel/menu/items`) isteğe bağlı `branches: ["marina"]`: verilmezse bugünkü gibi ana şube.
- **Panel:** `sale_item_branches.on_menu` ve `customer_menu` sitenin `branches`'ıyla eşit tutulur (bağlı kalemde).

### 8.2 Kim neyi görür

| Yüz | Hangi liste | Marina'ya özel ürün | İki şubede satılan ürün |
| --- | --- | --- | --- |
| Web menüsü (laffogato.net/menu) | Tuzla'nın (`listSiteMenu()` şubesiz çağrılır) | Görünmez | Görünür, Tuzla fiyatıyla |
| Uygulama, şube söylemeden (eski sürüm) | Tuzla'nın | Görünmez | Görünür, Tuzla fiyatıyla |
| Uygulama `GET /api/mobile/v1/menu?branch=marina` | Marina'nın | Görünür | Görünür, Marina fiyatıyla |
| Masa QR'ı (`/masa/<kod>`) | Masanın şubesinin (`src/app/masa/[code]/page.tsx`, `menuBranch`) | Marina masasında görünür | Görünür, masanın şubesinin fiyatıyla |
| Kasa | Panelin o şubeye verdiği liste | Yalnız Marina kasasında | İki kasada |

"Marina'nın ürünü yalnız uygulamada ve QR'da" ayrı bir "web" bayrağı gerektirmez: web Tuzla'nın listesidir, Marina'ya
özel kalem Tuzla'da listeli değildir. **Uygulamanın sözleşmesi kırılmaz:** `/api/mobile/v1/menu` aynı biçimde kalır,
alan eklenmez; `branch`'siz yanıt bugünkü Tuzla listesidir (Marina'ya özel kalemler oraya hiç girmez).

**Ş-E7 (Marina'da masa QR siparişi):** site ve kasa tarafı hazır (masa kodunu Marina kasası üretir ve siteye bildirir;
sipariş masanın şubesine düşer). §8.1 gelince menü de Marina'nınki olur. Kalan: Marina kasasında masa kartlarının
basılması ve sitenin panelinde "Masaya sipariş" anahtarının açık olduğunun doğrulanması.

### 8.3 Panelden ad, kategori ve menüden kaldırma (M-E1, M-C1, M-C2, M-C3)

Sözleşmeler menu-yonetimi.md §6.1'de yazıldığı gibidir; bu belge yalnız yeni modele bağlar:

| İş | Site | Panel | Kasa |
| --- | --- | --- | --- |
| M-E1 ad ve kategori | Yazımda `name`, `categoryKey`, `expect`; `writes.name`, `writes.categoryKey` | Ürün kartında "Müşteriye görünen ad" ve "Menü kategorisi" (`sale_items.name`); önce site | Menü ucundan gelir |
| M-C1 menüden kaldır (her şube) | Göç `archivedAt`; yazımda `archived`; "Kaldırılanlar" | — | — |
| M-C2 | — | Ürün kartında ve listede "Menüden kaldır / geri koy": bağlı kalemde önce site (`archived`), `sale_items.archived_at`. Tek şubeden kaldırmak `on_menu` (§8.1 `listed`) | — |
| M-C3 | — | — | `ext_removed_at`: `site` ve `karma` kipinde sitenin `archived` ve `listed`'ından, `panel` kipinde `onMenu`'dan; satış ekranı, Tükenenler ve Uzaktan listesi süzer |

Ek olarak sitenin panel okumasına içerik alanları (S2): kalemde `taxRatePct` (etkin oran), `image` (adres), `desc`,
`allergens`, `tags`. Panel bunları kopyasında tutar ve kasaya geçirir; onlarsız `panel` kipine geçilmez (§5.3).
Görselin panelden siteye yazımı (yazımda `image`) M-E1'in devamıdır, ayrı küçük PR.

Kabul ölçütü (sahibin 6. sözü): panelde fiyatı, adı ya da menüde olup olmadığı değişen ürün uygulamada birkaç dakika
içinde değişir (CDN 60 + 60 sn, uygulamanın önbelleği 2 dk; site `docs/API-MOBILE.md` › Tazelik penceresi).

## 9. Mobil uygulama (Ş-E5) ve Marina'da online sipariş (Ş-E12)

Uygulamanın deposu (`RiosenBeq/lafmobil`) yerelde yok; bu bölüm arka uçtan gerekenleri ve uygulamada yapılacakları
listeler.

### 9.1 Arka uçtan gerekenler (site; hepsi ekleme, `/api/mobile/v1` kırılmaz)

| # | Uç | Ek | Bugün |
| --- | --- | --- | --- |
| 1 | `GET /api/mobile/v1/bootstrap` | `branches: [{id, name, address, lat, lng, default, ordering: {table, pickup, courier}}]` (yalnız `site` şubeleri; konumlar sitenin ayarından) | Şube listesi yok |
| 2 | `GET /api/mobile/v1/tables/{code}` | `branch` | Yalnız `code` ve `name` (site `docs/API-MOBILE.md` "açık iş") |
| 3 | `GET /api/mobile/v1/menu?branch=` | — | Var (23 Kasım) |
| 4 | `POST /api/mobile/v1/orders` | İsteğe bağlı `branch` (masa dışı siparişte; Ş-E12) | Masa dışı her sipariş Tuzla'nın |

Eski uygulama sürümü hiçbirini göndermez ve okumaz: Tuzla'nın menüsünü görür, Tuzla'ya sipariş verir.

### 9.2 Uygulamada yapılacaklar

1. Açılışta `bootstrap.branches`; şube tekse seçici hiç görünmez.
2. **Konumdan şube:** izin "yalnız uygulamayı kullanırken". Konum **cihazda kalır**: en yakın şube cihazda hesaplanır,
   sunucuya koordinat gitmez (KARAR; aydınlatma metni buna göre). Şubeye yakınsa (öneri: 300 m) o şube kendiliğinden
   seçilir; değilse en yakını önerilir ve sorulur.
3. **Elle seçim:** menünün başlığında her zaman görünen şube seçici; seçim cihazda saklanır.
4. İzin yoksa ve seçim yoksa Tuzla (plan P4).
5. Menü `?branch=<seçili>` ile okunur; önbellek anahtarı şubeyi içerir.
6. Şube değişince sepet: öteki şubede olmayan ürün ya da değişen fiyat varsa kullanıcıya söylenir, sepet boşaltılır.
7. Masa ekranı: `tables/{code}.branch` seçili şubenin önüne geçer.
8. Sipariş gövdesine `branch` (Ş-E12 yayına girince; sunucu `bootstrap.branches[].ordering` ile açar).
9. Mağaza sürümü (iOS ve Android), konum izni metinleri, en düşük desteklenen sürüm değişmez (eski sürüm çalışır).

### 9.3 Ş-E12 Marina'da online sipariş: ana hatlar

- Sipariş `branch` taşır; site onu şubenin listesi ve fiyatıyla fiyatlar (`resolveCafeLines` zaten şube alır) ve
  `orders.branch`'e yazar. Marina kasası kendi siparişini zaten yalnız kendi şubesiyle okur
  (`GET /api/panel/orders?branch=marina`).
- Web sitesi Marina'ya sipariş almaz (sahibin 7. sözü: yalnız uygulama).
- Şube başına ayarlar (site ayarlarında bugün tek): çalışma saatleri, gel-al adresi ve hazırlık süresi, kurye açık /
  kapalı, kurye ücreti ve bölgesi, "sipariş alıyor" ana anahtarı.

**Açık noktalar** (tasarımı ayrı belge; sahibin kararları §12.3):

1. Kargo Marina'dan da çıkacak mı (ürün stoğu, gönderici adresi), yoksa kargo Tuzla'da mı kalır.
2. Ödeme: tek sanal POS hesabı; hakediş ve mutabakat şubeye göre nasıl ayrılır (panelin online satış okuması şubeyi
   taşımalı; `docs/SITE-SATIS.md`).
3. e-Arşiv: fatura hangi şubenin bağlantısıyla kesilir (`docs/planlar/site-earsiv-oauth.md`; bağlantı şube başına).
4. Panelde Marina'nın "Uygulama siparişleri" özelliği (`siparis`) ve zili: bugün sipariş özelliği açık her şubeye
   gösteriliyor (`docs/SUBE.md` › Şube özellikleri: "site siparişin şubesini söylemez"); siparişin şubesi panele de
   taşınmalı.
5. Karaoke ve sadakat damgası şubeye göre değişmez (karaoke yalnız Tuzla).

## 10. Satılan (sitesiz) şube (Ş-E8, Ş-E9)

**Aynı yol.** Ayrı bir Uzaktan → kasa menü yolu kurulmaz.

| | Sitesi olan şube | Sitesiz şube |
| --- | --- | --- |
| Kip | `site` → `karma` → `panel` | Yalnız `panel` (doğuştan) |
| İşaret taşıyıcısı | A, B, C | B, C |
| Ürünün `siteMenuId`'si, `customer_menu` | Olabilir | Hep boş / kapalı |
| Tükendi | Kasa ve site | Yalnız kasa |
| Seçenek grupları | Siteden (bugünkü gibi) | Kasada yerel grup (Uzaktan `secenek.grubu`, `secenek.duzenle`) |
| Görsel | Site ya da panelin deposu | Panelin deposu |
| Yansıma | Çoğunlukla 20–30 sn | Satışta ≤ 1 dk, boşta ≤ 5 dk |

**Ş-E9 (site ve uygulama öğeleri görünmez):** her ekran tek soruya bakar: panelde `siteBagli(şube)`
(`src/lib/branch-features.ts`), kasada `siteLinked()`, Uzaktan'da kasanın özeti.

| Yer | Sitesiz şubede görünmeyen |
| --- | --- |
| Panel › Yeni ürün, ürün kartı | "Müşteri menüsünde de göster", Site menüsü kartı, "laffogato.net" geçen bildirim cümleleri |
| Panel › Ürünler › Site menüsü, Siparişler › Tükenenler | Sekme ve kart (şube seçiliyken) |
| Kasa | Siteyle eşitle, site kartı, online sipariş, masa QR'ı, Tuzla notu (bugün de `siteLinked()` ile gizli) |
| Uzaktan › Menü | "Uygulamada da göster" seçeneği, site sözü geçen metinler |
| Belgeler | Satılan şubeye verilen rehberde site ve uygulama bölümü yok (S2 saha rehberi) |

Kabul ölçütü: kasanın ve Uzaktan'ın e2e taramasında, site bağı yokken ekranda "site", "uygulama", "web" ve
"laffogato" sözü geçmez (menu-yonetimi.md §16.3'ün ölçütü).

**Kalan (bu belgenin dışında, Ş-E8'in kendi tasarımı):** ürün kümesi (§2.6); satılan şubenin sahibinin panel ve Uzaktan
rolü; kurulum sihirbazında ilk menünün girilmesi (boş başlar; kasadan ya da Uzaktan'dan eklenen ürün §7 ile panele
gelir).

## 11. Uygulama adımları

Boyut: **S** bir günden az, **M** 1–3 gün, **L** 3 günden fazla. Her satır ayrı dal ve ayrı PR. Birleştirme: panelde
merge commit ve "Tip · Lint · Test · Derleme" yeşil; kasada squash, "denetim" (ve gerekiyorsa "windows") yeşil, başlık
kullanıcıya dönük tek cümle; sitede squash, "typecheck + lint + build", commit iletisi İngilizce. Panelde göçlü PR
22:00–03:00 arası birleşmez.

### 11.1 PR'lar

| # | Depo | İş | Bağımlı | Boyut | Bitti ölçütü | Kullanıcının göreceği | Geri alma |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | panel | Veri modeli: `sale_items`, `sale_item_branches`, `sale_item_branch_prices`, `products.sale_item_id`; göç ve geri doldurma; saf okuyucu | — | M | §2.3'ün denetim sorguları canlı veri kopyasında; ekran çıktıları aynı | Hiçbir şey | Kodu geri al; tablolar zararsız durur |
| K1 | kasa | `products.site_menu_id`, `ext_rev`, `ext_removed_at` sütunları; siteyle ilgili kodun `site_menu_id` okuması | — | S | Var olan testler değişmeden yeşil; yeni test: kaynak `'panel'` olan `site_menu_id`'li üründe online sipariş kalemi, Tükendi yazımı ve gün sonu satırı eşleşir | Hiçbir şey | Squash'ı geri al; sütunlar boş kalır |
| S1 | site | Menü işareti: `POST /api/panel/menu/mark`, sürüm sinyalinde `panel` alanı | — | S | İşaret yalnız o şubede oynar; sinyal veritabanına gitmez; kasanın anahtarı `mark`'ta 403 | Hiçbir şey | Geri al; kasa alanı görmezse yedek yoklamaya düşer |
| S2 | site | Panel okumasına `taxRatePct`, `image`, `desc`, `allergens`, `tags` | — | S | Eski panel alanları atar; yanıt boyutu ölçülür (görsel adres, veri değil) | Hiçbir şey | Geri al |
| P2 | panel | Menü ucu `GET /api/panel/pos/menu`, işaret (`touchBranchMenu`), kip ayarı (yalnız okunur satır), bağlantı yanıtında `menu`, maliyet ucunda `id`; README ve `docs/ASILPOS.md` | P1 | M | Uç testleri (imza, 304, 409, 429, kendini onarma, fiyat anı); bağlantı yanıtının eski alanları ve özeti aynı | Hiçbir şey (kip `site`) | Geri al; kasa 404'te özelliği kapalı sayar |
| K2 | kasa | Panel menü eşitlemesi (`server/sync/panel-menu.ts`), `karma` kipi, tetik C (bağlantı yanıtı), gün açılışı ve yeniden başlama, durum kartı; `AGENTS.md` kural 6 cümlesi | K1, P2 (sözleşme) | M | Sahte panelle: yeni ürün, fiyat, `onMenu`, 304, hata kodları, kip `site` iken sıfır istek; iki kaynak çakışma testleri (§4.2) | Site ve Asil paneli'nde "Asil yönetim panelinden: 3 ürün" satırı | Kip `site`; squash'ı geri al |
| P3 | panel | "Hangi şubede satılacak" (Ş-E4): Yeni ürün, ürün kartı, liste kapsamı, bağlı olmayan kalemde şube fiyatı; kip `karma` seçilebilir | P2 | M | Marina için eklenen bağsız ürün yalnız Marina'nın listesinde; işaret yalnız Marina'da oynar | Panelde şube seçimi; `karma` kipindeki şubede panelden eklenen ürün kasaya gelir | Kip `site`; ekranı geri al |
| P4 | panel | İşaret taşıyıcıları: yazımdan sonra siteye ve Uzaktan'a işaret (yanıttan sonra, hata yazımı bozmaz) | P2, S1 | S | Site ya da Uzaktan kapalıyken yazım başarılı; günlükte tek satır | Ürün kasaya ≤ 1,5 dk'da gelir | Geri al (yedek C kalır) |
| K3 | kasa (+ `api/`) | Tetik A (sinyalin `panel` alanı) ve tetik B (bulutta `menu-isareti`, itme ve nabız yanıtında `menu`) | K2, S1 | S | Upstash komut sayısı testi değişmez; eski bulut ve eski site alansız çalışır | Aynı | Geri al |
| S3 | site | Ş-E3: `listed` sütunu ve veri adımı, okuyucular, panel okumasında `branches`, yazımda `listed`, kalem açmada `branches` | — | M | `tests/sube` testleri; Marina'ya özel kalem webde ve şubesiz uygulama menüsünde yok, `?branch=marina`'da ve Marina masasında var; gerçek Postgres testi | Marina kasasının Tükenenler listesi Tuzla ürünleriyle dolmaz | Veri adımının tersi, sonra kod |
| P5 | panel | Siteyle şube üyeliği: okumada `branches`, yazımda `listed`, "Müşteri menüsünde de göster" Marina için | P3, S3 | M | Sahte siteyle: Marina'ya özel ürün sitede yalnız Marina'da açılır | Panelden Marina'ya ürün uygulamaya ve QR'a da gider | Seçeneği kapat |
| K4 | kasa | Geçiş: kuru çalıştırma raporu, yeniden etiketleme, yedek, geri dönüş, `panel` kipinde site eşitlemesinin daralması; rapor ucu | K2 | M | Gerçek kasa yedeğinin kopyasında geçiş ve geri dönüş: ürün sayısı, adisyon kalemleri ve Z aynı; engelleyen satırda geçiş yok | "Panele geçişi dene" raporu | Kip `karma` (ters etiketleme); yedek |
| P6 | panel | Geçiş ekranı: Şube ayarları'nda kip, kasanın raporu ve uyguladığı işaret; `panel`'e almak için rapor şartı | K4, S2 | S | Engelleyen satır varken eylem reddeder | Şube ayarları › AsilPOS › "Menünün kaynağı" | Kip `karma` |
| — | — | **Geçiş: Marina, sonra Tuzla** (kod değil; §5) | P6, K4 kurulu | — | Bir hafta: fiyat ve ürün farkı sıfır, online sipariş ve Tükendi çalışıyor | Menü değişikliği panelden kasaya | Kip `karma` |
| P7 | panel | Uzaktan ucu `POST /api/asilpos/uzaktan/menu`, anahtar ve `_ONCEKI`, yetki, kayıtlar, zil | P3 | M | İmzasız 401, anahtar yok 503, yönetici değil 403, `stale` 409, saatlik sınır; anahtar kasaya gitmez testi | Hiçbir şey | Anahtarı kaldır: Uzaktan komutlara döner |
| K5 | kasa (Uzaktan) | Menü sekmesi panele yazar: `GET/POST /api/kontrol/menu` vekili, ekle, düzenle, kaldır, "kasaya geçiyor" satırı; açılış verisinde şube kimliği | P7, K3 | L | Bulut testleri; e2e telefon; panel yolu yokken bugünkü komutlar | Telefondan eklenen ürün panelde de görünür; kasa kapalıyken de eklenir | Bulutta anahtarı kaldır |
| P8 | panel | Görsel deposu (`s3` sürücüsü, ön imzalı yükleme), ürün kartında fotoğraf, menü ucunda `image` ve `imageBase` | P2 | M | Depo yokken alan görünmez; tür ve boyut denetimi; sahte depoyla test | Ürün kartında fotoğraf | Ortam değişkenlerini kaldır |
| K6 | kasa (+ Uzaktan) | Görselin küçük kopyası `imageBase`'ten; Uzaktan'da Ürün ekle ve Düzenle'de fotoğraf (Ş-E10) | P8, K5 | M | Site bağı olmayan kasada da görsel; başka kökten adres reddedilir | Telefondan fotoğraf | Geri al |
| P9 | panel | Kasa bildirimi ucu `POST /api/panel/pos/menu/urun`, "Kasadan gelen ürünler" kartı, gün sonunda `urunId` eşleşmesi | P3 | M | Tekrar aynı kalemi döner; aynı adda 409; `seen.rev` çakışması | Kasada eklenen ürün panelde, ziliyle | Geri al; kasa kaydı bekler |
| K7 | kasa | Kasada eklenen, düzenlenen, kaldırılan ürün panele (giden kutusu); düzenleme kuralı (§4.4); "Yerel ürünleri panele bildir"; gün sonunda `urunId` | K2, P9 | M | İnternetsiz ekle → internet dönünce tek kalem; çakışmada panelinki geçer ve iki tarafta kayıt | Kasada eklenen ürün panelde de | Geri al; ürünler yerel kalır |
| S4 | site | M-C1: `archivedAt`, yazımda `archived`, "Kaldırılanlar" | — | M | menu-yonetimi.md §11.1 | Sitenin panelinde Kaldırılanlar | Geri al |
| S5 | site | M-E1: yazımda `name`, `categoryKey`, `expect` | — | S | Site testleri | Hiçbir şey | Geri al |
| P10 | panel | M-C2 ve M-E1: menüden kaldır / geri koy, tek şubeden kaldır, müşteriye görünen ad ve menü kategorisi | P5, S4, S5 | M | Sahte siteyle; eski sitede düğmeler gizli | Panelden ad değişir, ürün kaldırılır | Düğmeleri gizle |
| K8 | kasa | M-C3 ekranları (`ext_removed_at` süzgeçleri, "Kaldırılanlar"), "Menüyü yenile", Tuzla Tükendi notu | K2 | S | e2e | Kaldırılan ürün kasadan kalkar; "Menüyü yenile" | Geri al |
| S6 | site | Uygulama için: `bootstrap.branches`, `tables/{code}.branch` | S3 | S | Eski uygulama etkilenmez | Hiçbir şey (uygulama sürümüne dek) | Geri al |
| S7 | site (+ panel, kasa) | Ş-E12 Marina'da online sipariş (ayrı tasarımdan sonra) | S6, açık noktalar | L | Ayrı belge | Uygulamadan Marina'ya sipariş | Şubenin anahtarı kapalı |

Uygulama (`RiosenBeq/lafmobil`) S6'dan sonra ayrı iştir (§9.2); mağaza onayı beklenir.

### 11.2 Paralel hazırlanabilecekler ve birleştirme sırası

- **Hemen, paralel (üç depo, birbirinden bağımsız):** P1, K1, S1. S2 de bağımsızdır, S1'in ardından.
- Sonra: P2 → K2 (sözleşme P2'de sabitlenir; K2 sahte panelle paralel yazılabilir) → P3. Bu noktada **Marina'ya ürün
  panelden eklenir** (`karma` kipi); kasada satılır, müşteri yüzüne S3 ve P5 ile çıkar.
- P4 ve K3 hız içindir; S3 ve P5 müşteri yüzü içindir; K4 ve P6 geçiş içindir. Üç kol paralel yürür.
- Geçişten sonra: P7 → K5 (Uzaktan), P8 → K6 (fotoğraf), P9 → K7 (kasa bildirimi). S4, S5, P10, K8 geçişi beklemez
  (KALANLAR §4 madde 13): P5'ten sonra herhangi bir anda.
- Birleştirme sırası: K1, P1, S1, S2, P2, K2, P3, P4, K3, S3, P5, K4, P6, **geçiş**, P7, K5, P8, K6, P9, K7; S4, S5,
  P10, K8 araya; S6, S7 en son.

### 11.3 İlk üç PR (hemen başlanabilir)

**P1, panel: satış kalemi ve şubeleri (veri modeli).**

- `src/server/db/schema.ts`: üç tablo ve `products.sale_item_id` (§2.2); denetimler (CHECK): `price_minor > 0` ya da
  boş, `price_minor_l >= 0`, `origin` dört değerden biri.
- `drizzle/`: göç `npm run db:generate` ile (elle SQL yalnız veri adımı için, `0079_kasa_fiyat_sube_veri` kalıbıyla).
- Yeni `src/lib/menu/sale-items.ts` (saf): satırları kaleme gruplama, yuva (M / L) kuralı, şubedeki fiyat
  (`src/lib/prices/branch.ts`'in işleviyle), şubenin listesi.
- Yeni `src/server/menu/sale-items.ts`: okuma (`loadBranchMenu(şube, an)`), yazım yardımcıları (`touchBranchMenu`).
- `src/server/data/product-create.ts` (`insertProduct`) ve `src/server/site-menu/link.ts` (`createLinkedProducts`,
  bağlama, bağ kaldırma): yeni satır kalemiyle doğar, bağ değişince `sale_items.site_menu_id` eşit tutulur.
- `src/lib/backup/format.ts`: yeni tablolar yedeğe girer.
- Testler: `tests/satis-kalemi.test.ts` (saf), `tests/satis-kalemi-db.test.ts` (göç ve geri doldurma tohum veriyle;
  bağlı M ve L tek kalem; `Tek` + `M` aynı adda; bağsız kalem şubesiz), `tests/sube-ayrimi-kolonlar.test.ts` güncellenir.
- Belgeler: `docs/FIYATLAR.md` › Veri, `docs/SUBE.md`, `YAPILACAKLAR.md`, `docs/planlar/DEVAM.md`; `npm run
  asistan:bilgi`.
- Değişmeyen: hiçbir ekran, hiçbir uç. Göç önce `lm_yedek_prova`'da.

**K1, kasa: `site_menu_id` sütunu (davranış aynı).**

- `server/db/schema.ts`: `products` sütunları (§4.1); `extSource` türü `'laffogato' | 'panel'`; göç `npm run
  db:generate` (kural 9), geri doldurma göçün içinde tek `UPDATE`.
- §4.1'de sayılan dosyalarda siteyle ilgili eşleşme `site_menu_id` ile; `server/sync/laffogato-menu.ts` ürünü açarken ve
  güncellerken sütunu yazar.
- `shared/types.ts` (`ProductDTO.siteMenuId`, isteğe bağlı), `server/services/dto.ts`, `server/services/bootstrap.ts`.
- Testler: var olanlar değişmeden yeşil (`tests/site-menu.test.ts`, `tests/site-orders.test.ts`,
  `tests/site-soldout.test.ts`, `tests/lafmaliyet-gun.test.ts`, `tests/sube-fiyati.test.ts`); yeni
  `tests/urun-kaynagi.test.ts`: kaynak `'panel'`, `site_menu_id` dolu üründe online sipariş kalemi ürünü bulur, Tükendi
  siteye yazılır, gün sonu satırı `siteMenuId` taşır, site eşitlemesi ona dokunmaz ve ikizini açmaz.
- `docs/03-ENTEGRASYON.md` §1 ve §2.2 (yeni sütun), Windows paketi ve demo etkilenmez (yeni disk okuması yok).
- PR başlığı (güncelleme notu): "Ürünlerin site kimliği ayrı tutulur; menünün panelden alınmasına hazırlık".

**S1, site: panelin menü işareti.**

- `src/lib/cache/tags.ts`: şube başına etiket (`pos:panel-menu:<şube>`); `src/lib/admin/change-marker.ts`:
  `readPanelMenuMarker(şube)` (var olan işaretlerin kalıbı: önbellekte rastgele belirteç, etiket düşünce yenisi).
- Yeni `src/app/api/panel/menu/mark/route.ts`: `POST {branch}`; imza menü ucununki; **yalnız panelin anahtarı** (kasanın
  anahtarı 403, gövde okunmadan); şube `chooseBranch` kuralıyla (`src/lib/panel/branches.ts`); etiketi düşürür; 200
  `{ok: true}`; veritabanına dokunmaz; gövde en çok 1 KB.
- `src/app/api/pos/orders/version/route.ts`: yanıta isteğe bağlı `panel` (o şubenin işareti; önbellek yoksa alan yok).
- Testler: `tests/sube/panel-routes.test.ts`'e uç; işaretin yalnız adı geçen şubede oynadığı; sinyalin veritabanına
  gitmediği (`tests/sube/neon-uyanma.test.ts` kalıbı).
- Sitenin kasa sözleşmesi belgesi (sinyalin alanları) ve `docs/PANEL-MENU.md` (uç). Göç yok, `db:bundle` gerekmez.
- Commit iletisi ve PR başlığı İngilizce: "Panel menu marker for the tills (POST /api/panel/menu/mark, version.panel)".

### 11.4 Sürüm uyumu

| Durum | Ne olur |
| --- | --- |
| Yeni panel, eski kasa | Kasa menü ucunu hiç çağırmaz; bağlantı yanıtındaki `menu` alanını yok sayar (yalnız `ok`, `surum`, `baglanti` okur). Kip `karma` ya da `panel` yapılsa da eski kasa siteden almaya devam eder; panel "kasa güncel değil" der (kasa `uygulanan` göndermiyor) |
| Yeni kasa, eski panel | Bağlantı yanıtında `menu` yok: kasa menü ucuna gitmez. Gitse 404 (JSON'suz): özelliği kapalı sayar |
| Yeni site, eski kasa | Sinyaldeki `panel`, okumadaki `listed` ve yeni içerik alanları yok sayılır |
| Yeni kasa, eski site | Sinyalde `panel` yok: tetik B ve C; `listed` yok: bugünkü davranış |
| Yeni kasa, eski Uzaktan bulutu | Yanıtlarda `menu` yok: tetik A ve C |
| Yeni Uzaktan, eski kasa | Panel yolu açık olsa da kasa `site` kipinde: Uzaktan komut yolunu kullanır (kasanın özeti kipi söyler) |
| Gün sonu: yeni kasa, eski panel | `lines[].urunId` bilinmeyen alan; panel atar (`src/lib/asilpos/day.ts`, beyaz liste) |
| Kip `panel`, kasa bir önceki sürüme döndü | Önce kip `karma` yapılır (ters etiketleme), sonra sürüm; yapılmadıysa eski sürüm `'panel'` kaynaklı ürünleri yerel ürün gibi görür (satış sürer, eşitleme durur) ve site eşitlemesi ikizlerini açar: **geri dönüşten önce kip mutlaka `karma`** (K4'ün kurulum notu ve güncelleyici denetimi) |

## 12. Kararlar, riskler, sahibe kalanlar

### 12.1 Kararlar (her biri çevrilebilir)

| # | Karar | Gerekçe | Nasıl çevrilir |
| --- | --- | --- | --- |
| KM-1 | Panele satış kalemi (`sale_items`) eklenir; `products` satırları boy olarak kalır | Kasa ve site ürünü tek kayıt tutar; kalıcı kimlik, KDV, görsel ve şube üyeliği boya değil ürüne aittir. Reçete ve maliyet koduna dokunulmaz | — (temel karar) |
| KM-2 | Ürünün şubesi ayrı tabloda; bağlı olmayan var olan ürünler hiçbir şubeye üye yapılmaz | Kendiliğinden kasaya gitmeleri beklenmedik ürün ve çift kayıt olurdu | Göçün veri adımına şube eklenir ya da yönetici toplu seçer |
| KM-3 | Şube fiyatı panelde tek tabloda; bağlı kalemde satırın sahibi site kalır | Çalışan ve testli yazım yolu değişmez; sitesiz şube aynı tabloyu kullanır | Sahiplik panele alınır (KM-4 ile birlikte) |
| KM-4 | Bağlı kalemde yazım sırası değişmez: önce site, sonra panel | İki yer ayrışmasın; `expect` ve 409 `stale` kuralları hazır. Bedeli: site kapalıyken bağlı ürünün fiyatı panelden değişmez (bugünkü gibi) | "Önce panel, siteye giden kutusu": ayrı tasarım (çakışma, yeniden deneme) |
| KM-5 | Menü ucu tek yanıt, sayfalamasız, koşullu; işaret sayaç + fiyat anı; kendini onarır | Şube menüsü küçük; basit kasa kodu | 2.000 sınırı ve `after` zaten sözleşmede |
| KM-6 | İşaret var olan yoklamalara biner (A, B, C); ayrı yoklama yok | Bütçe (§3.5); Tuzla ve Marina bugünkü hızını korur | Kasa ayarına "menü yoklaması" (ör. 60 sn) eklenir; bedeli §3.5 son sütun |
| KM-7 | Kasada kaynak `'panel'`; laffogato.net kimliği `site_menu_id`'de | Sipariş, Tükendi ve gün sonu eşleşmesi kaynaktan bağımsız olur; geçiş yalnız etikettir | — |
| KM-8 | Üç kip; `karma`'da panel yalnız `siteMenuId`'siz kalemi uygular | İki kaynak hiçbir üründe çakışmaz; geçiş ve geri dönüş satır silmez | Kip ayarı |
| KM-9 | Seçenek grupları (süt, şurup, shot) geçişte siteden gelmeye devam eder | Seçenekler sitede kod sabitidir, fiyatı üç menü kaleminden gelir; panele taşımak ayrı iştir | Menü ucuna `options` bloğu; kasa herkese açık menüyü tamamen bırakır |
| KM-10 | Tükendi ve Gizle kasanın (Tükendi sitesi olan şubede siteyle ortak); menü ucu taşımaz | Çalışan yol, çevrimdışı giden kutusu, şube kasada belli | Panel Tükendi'yi de taşır (yeni alan); önerilmez |
| KM-11 | Kasa, müşteri yüzündeki ürünün adını ve fiyatını değiştiremez; yalnız kasada ve panelde olan ürünü değiştirir | Çalınan kasa uygulamanın fiyatını değiştirmesin (menu-yonetimi.md K2) | Panelde şube ayarı; önerilmez |
| KM-12 | Çakışmada panelinki geçer; `rev` ile denetlenir; iki tarafta kayıt | Sahibin onayladığı kural (plan §8) | — |
| KM-13 | Kasada eklenen ürün müşteri yüzüne kendiliğinden çıkmaz; panelde ya da Uzaktan'da tek dokunuş | KM-11 ile aynı gerekçe | Şube ayarı "kendiliğinden çıksın" (§12.3) |
| KM-14 | Kasa ürünü panelde adla birleştirilmez; aynı ad varsa yönetici "Bağla" der | İki ayrı ürün tek ürün olmasın, aynı ürün iki kez açılmasın | — |
| KM-15 | Uzaktan'da ürün yazımı yalnız sahip ve aynı e-postalı panel yöneticisi | Fiyat hassas işlem; kasa ürünü komutlarındaki kural | Yöneticiye de açılır (bir satır) |
| KM-16 | Görsel S3 uyumlu depoda (R2), panelin kendi kovasında; ön imzalı yükleme | Siteden bağımsız, satılan şubede çalışır, taşınabilir | Depo adresi ortam değişkeni |
| KM-17 | Sitede şube üyeliği tek sütun (`listed`) | Bütün okuyucular o satırı zaten okuyor; göç küçük ve geri alınır | Ayrı tabloya taşınır |
| KM-18 | Web menüsü Tuzla'nın listesidir; ayrı "web" bayrağı yok | Marina'ya özel ürün Tuzla'da listeli olmadığı için webde zaten yok | Kaleme `web` bayrağı |
| KM-19 | Geçiş önce Marina, sonra Tuzla; gün kapalıyken ve yedekle | Müşteri yüzü Tuzla'nın | Sıra değişir |
| KM-20 | Konum cihazda kalır; sunucuya koordinat gitmez | KVKK, veri en azı | — |
| KM-21 | Satılan şubenin ürün kümesi (işletme ayrımı) bu işin dışında, Ş-E8'in ilk adımı | Panel bugün tek işletmeli; uçlar kümeden bağımsız tasarlandı | Öne alınabilir (P3'ten sonra) |

### 12.2 Riskler

| # | Risk | Önlem |
| --- | --- | --- |
| R1 | Geri doldurma yanlış gruplar (aynı adda `Tek` ve `M`; bağı kopuk L) | Göç sayıları yazar; canlı kopyada prova; P1 hiçbir ekranı değiştirmez |
| R2 | Bir yazım yolu işareti artırmayı unutur | Kaynak taraması testi; menü ucunun kendini onarması; yedek yoklama (C) |
| R3 | Geçişte eşleşmeyen ürün ya da fiyat farkı | Kuru çalıştırma raporu engeller; yedek; ters etiketleme |
| R4 | `panel` kipindeyken kasa eski sürüme döner | §11.4 son satır: önce kip `karma`; güncelleyici denetimi K4'te |
| R5 | `karma` kipinde panel ürünü sonradan siteye bağlanır, kasada ikiz açılır | Panel o durumda bağlamayı kapatır; site eşitlemesi aynı `site_menu_id` varken açmaz (§4.2 madde 3–4) |
| R6 | Site, Uzaktan ve bağlantı sorusu aynı anda ulaşılamaz | Kasa son listeyle satar; internet dönünce çeker; "Menüyü yenile" |
| R7 | Kasada görselin küçük kopyası sitenin görsel deposu adresini tanımıyor olabilir (kural bugün "sitenin kendi adresi"; site görselleri R2'ye taşıdı) | K6'da `imageBase` ile birlikte ele alınır; önce canlı kasada görseller görünüyor mu bakılır (doğrulanmadı) |
| R8 | Ön imzalı yüklemeyle depoya istenmeyen dosya | Tür ve boyut imzada sabit; panel nesneyi sorgular; anahtar içerikten; kullanılmayan nesne günlük işte silinir |
| R9 | Uzaktan hesabı ele geçirilirse menü değişir | KM-15; her yazım öteki yöneticilere zil; saatlik sınır; İşlem geçmişinde "(Uzaktan)" |
| R10 | Sitede `listed` veri adımı yanlış satırı çevirir | Yalnız olay kaydında `closedBranches` ile işaretli satırlar; önce kuru sayım; tersi yazılı |
| R11 | Panelin veritabanı kasaların düzenli sorularıyla zaten sık uyanıyor olabilir | Bu tasarım yeni düzenli soru eklemez; uyku süresi ölçülmedi (KALANLAR G1'de ölçülür) |
| R12 | Sitesiz şubede boşta 5 dakikaya varan gecikme sahibin beklentisinin altında kalır | Ekran süreyi yazar; "Menüyü yenile"; KM-6'nın çevirmesi |
| R13 | Eski uygulama sürümü Marina'da menüyü Tuzla fiyatıyla gösterir | Bugünkü durum; sipariş anında site doğru fiyatlar (409 `total_changed`); uygulama sürümüyle biter |

### 12.3 Sahibe kalanlar (yalnız gerçekten onun vereceği)

1. **Geçiş günü.** İlk şube (öneri: Marina) ve gün; kasa gün kapalıyken geçer. Canlı şubeyi etkilediği için sorulmadan
   yapılmaz.
2. **Kasada eklenen ürün uygulamaya kendiliğinden çıksın mı?** Öneri: hayır, panelde ya da telefonda tek dokunuşla
   (KM-13). "Kendiliğinden çıksın" derseniz şube ayarından açılır.
3. **Görsel deposu ve yeni anahtar.** Cloudflare'de bir kova ve (isterseniz) bir alan adı açılması; Uzaktan ↔ panel
   anahtarının iki Vercel projesine eklenmesi. Değerleri kimse yazıya dökmez; adımlar P7 ve P8'in PR'ında yazılı gelir.
4. **Mobil uygulama.** Konum izni metni ve mağaza sürümünün zamanı (§9.2).
5. **Marina'da online sipariş (Ş-E12).** Kargo Marina'dan da çıkacak mı; kurye ücreti, bölgesi ve çalışma saatleri
   (§9.3).

### 12.4 Bu belgede doğrulanmayanlar

- İstek ve komut sayıları koddaki aralıklardan hesaplandı; canlıda ölçülmedi. Vercel, Upstash ve Postgres
  sağlayıcısının plan sınırları okunmadı.
- Mobil uygulamanın kodu görülmedi (§9.2 arka ucun sözleşmesinden çıkarıldı).
- Uzaktan'da satılan şubenin sahibinin rolü ve şube başına üyelik koddan ayrıntısıyla okunmadı (§6.1, §10).
- Canlı kasada ürün görsellerinin bugün göründüğü (R7) ve sitenin görsel taşımasının yapıldığı doğrulanmadı.
- Göçün canlı veri kopyasındaki sonucu (kaç kalem, kaç istisna) P1'de çıkacak.
