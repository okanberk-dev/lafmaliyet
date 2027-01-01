# laffogato.net menüsüyle bağlantı (fiyat ve menü durumu)

Ekranlar: **Ürünler** (`/panel/urunler`; adın yanındaki küre), ürün kartındaki **Site menüsü** kartı
(`/panel/urunler/[id]`) ve eşleştirme ekranı **Ürünler › Site menüsü** (`/panel/urunler/site`). Yalnız yönetici.
Sözleşmenin sitedeki kopyası: laffogato deposunda `docs/PANEL-MENU.md` (uçlar, gövdeler, hata kodları). Panelin
siteyle bütün bağlantılarının kısa haritası ve çakışma kuralları: [SENKRON.md](SENKRON.md).

## Geliştirilmiş istek (prompt)

> Operatör (21 Eki 2026): _"bir yerden pasif yapınca veya fiyat değişince diğer yerlerden de değişsin"_.
>
> Panelin ürünlerini laffogato.net menüsündeki kalemlere bağla. Bağlı bir ürünün **satış fiyatı** ve **menüde olup
> olmadığı** iki yerde hep aynı olsun; doğru kaynak sitedir.
>
> - **Site → panel:** sitede bir kalemin fiyatı değişince, "Tükendi" ya da "Satışta" olunca, kalem silinince panel
>   birkaç saniyede bilsin (imzalı ping, panel imzalı tek okumayla çeker; sürekli sorgu yok).
> - **Panel → site:** bağlı ürünün fiyatı, "Menüde aktif"i ya da "QR menüde göster"i panelde değişince önce siteye
>   yazılsın; site kabul etmezse ya da ulaşılamazsa panel de yazmasın ve bunu açıkça söylesin.
> - **Eşleştirme panelde:** ada göre öneri (Türkçe duyarlı; sitenin eski İngilizce adları dahil), hiçbiri kendiliğinden
>   uygulanmasın; sitede olup panelde olmayanı ve tersini göstersin. Bağlanınca sitenin değeri geçerli.
> - **Kapsam dışı:** ad, kategori, reçete, maliyet, görsel; kalem açmak / silmek; kasanın (eski kasa) fiyatı.
> - Karaoke bağlantısının anahtarı, imzası ve düzeni (`docs/KARAOKE.md`) kullanılsın; anahtar yoksa her şey eskisi
>   gibi çalışsın.

## Nasıl çalışır

```
laffogato.net                                    ladmin.laffogato.net (bu panel)
─────────────                                    ──────────────────────────────
menü kalemi yazıldı (pub:menu)
  └─ after(): POST /api/menu/ping  ──────────▶  imza doğru → 202 (hemen)
     {"event":"menu.changed","at"} (imzalı)        └─ after(): çek
                                                      GET laffogato.net/api/panel/menu (imzalı)
GET /api/panel/menu  ◀─────────────────────────       ├─ bağlı ürünlere uygula (tek işlem, danışma kilidi)
  {version:1, now, items:[…]} (bütün kalemler)        ├─ son listenin kopyası (menu_site_items)
                                                      └─ durum (menu_sync) + işlem geçmişi

POST /api/panel/menu  ◀────────────────────────  bağlı ürünün fiyatı / durumu panelde değişti
  {"id","priceMinor"|"priceMinorL","isActive",     ├─ önce siteye (imzalı, en çok 8 sn)
   "actor"} → {"item"}                             ├─ 2xx: sitenin döndürdüğü değerler yazılır
  (site kendi pingini de atar; panel çekince       └─ hata: hiçbir şey yazılmaz, Türkçe hata
   değerler zaten aynıdır, döngü olmaz)
```

### Eşleştirme

Sitede bir kalem iki boy fiyatı taşır (`priceMinor` = M ya da tek fiyat, `priceMinorL` = L, `0` tek boy); panelde
her boy ayrı satırdır. Bağlantı panelin `products` satırında durur:

| Sütun | Anlamı |
|-------|--------|
| `site_menu_id` | Sitedeki kalemin kimliği (`mnu-0011`); bağlı değilse boş |
| `site_menu_slot` | Bu satır sitedeki hangi fiyat: `M` = `priceMinor` (tek boyda tek fiyat), `L` = `priceMinorL` |

İkisi birlikte boş ya da dolu; `(site_menu_id, site_menu_slot)` benzersiz (bir fiyata bir satır). Migration
`drizzle/0018_site_menu_baglantisi.sql`; var olan ürünler bağlı değil başlar. Yuva panelin boyundan bağımsızdır:
panelde yalnız L boyu olan "Esp. Macchiato" sitedeki tek fiyata (`M` yuvası) bağlanır.

**Öneriler** (`src/lib/site-menu/names.ts`): önce aynı ad (büyük/küçük harf, ı/İ, aksan ve noktalama sayılmaz: "Çay" =
"ÇAY", "Caffè" = "Caffe"), sonra sitenin eski İngilizce adı (laffogato `db/migrations/20260922120000_turkish_catalogue_names.sql`
ve `20260922130000_turkish_menu_names_pass2.sql` kimliği eski adın yanında yazar; panelin ilk aktarılan adları bunlar:
"Ice Latte" → `mnu-0023` Buzlu Caffè Latte), sonra benzer ad (ek almış sözcük "Çilekli Magnolia" ~ "Çilek Magnolia",
tek harf yazım farkı "Tiramusu" ~ "Tiramisu"). Güven sözcüğü: **Aynı ad**, **Eski adı**, **Benzer ad**. Her ürün en
çok bir öneri, her (kalem, yuva) en çok bir ürün alır; çakışmada güven, sonra fiyatın yakınlığı kazanır (sitede tek
boy "Protein Shake" 270 ₺, panelde 270 ₺'lik L satırına önerilir). Önce aktif ürünler. Eşleştirme ekranında aynı ad
ve eski ad önerileri seçili gelir, benzer adlar elle seçilir; **hiçbiri "Önerileri bağla"ya basılmadan bağlanmaz.**
Sitenin tohum menüsüyle panelin tohum verisindeki 129 üründen 115'i öneri alır (`tests/site-menusu.test.ts`).

**Bağlama** sitenin listesini imzalı yeniden çeker, bağlantıyı yazar ve listeyi bütün bağlı satırlara uygular: yeni
bağlanan ürün sitenin fiyatını ve menü durumunu alır (pencere bunu önceden gösterir: "Bağlanınca: fiyat 300 ₺ → 280 ₺").
Aynı işlemde bu kalem ve yuvayla gelmiş ürünsüz AsilPOS satırları (`pos_daily_sales`) ürüne bağlanır, AsilPOS günleri
yeniden göndermeden ([ASILPOS.md](ASILPOS.md) › Gün sonu, "Sonradan bağlama"); bağlı satırların ürünü değişmez.
Kartta kaydedilmemiş değişiklik varken bağlantı değiştirilmez. **Bağlantıyı kaldırmak** fiyatı ve durumu olduğu gibi
bırakır; ürün bundan sonra yalnız panelde değişir. Tek ayrıklık (28 Aralık 2026): Tuzla'nın anı gelmiş ama panele henüz
işlenmemiş planı varsa ürün önce o fiyatı alır ("laffogato.net" kaynağıyla geçmişe düşer): bağ kalkınca fiyatı getirecek
çekme kalmazdı. Anı gelmemiş plan panelde kalır ([SUBE.md](SUBE.md) › "Bağ kalkınca sitenin planı"). Bağlantı ürün açmaz, adı ya da kategoriyi değiştirmez.

### Yalnız sitede olan kalemi panelde açmak

**Panelde aç ve bağla** (denetim E-48, 28 Eki 2026): "Yalnız sitede" sekmesindeki her kalemin satırında. Pencere
sitenin adıyla (kalemin öteki fiyatı panelde bir ürüne bağlıysa onun adıyla: M/L tek ürün olarak eşleşsin), kategori
tahminiyle (sırayla: öteki boyun kategorisi; sitede aynı kategorideki kalemlere bağlı ürünlerin çoğunun kategorisi;
sitedeki kategori adıyla aynı panel kategorisi; yoksa yönetici seçer) ve kalemin panelde bağlısı olmayan fiyatlarıyla
dolu gelir: iki boylu kalemde M fiyatı Medium, L fiyatı Large; tek boylu kalemde tek fiyat bir boy (önerisi "Tek",
değiştirilebilir). Fiyat pencerede yazılmaz, sitenindir. "Aç, bağla ve reçeteye geç" (`createProductsFromSite` →
`src/server/site-menu/link.ts` › `createLinkedProducts`) listeyi imzalı yeniden çeker ve menü kilidi altında tek
işlemde her boyu Yeni ürün'ün kuralıyla (zayi oranı kategoriden, fiyat geçmişinin ilk satırı) sitenin fiyatıyla açar,
bağlama çekirdeğiyle (`linkUnderLock`: liste uygulanır, sitede Tükendi kalem QR menüde gizli açılır, bu kalemle gelmiş
ürünsüz AsilPOS satırları ürüne bağlanır) yuvasına bağlar; sonra ilk boyun reçete kartı açılır. Aynı ad + boyda panel
ürünü varsa (Türkçe büyük/küçük harf ve boşluk farkı gözetmeden), aynı ad + boyda bekleyen yeni ürün önerisi varsa
(menü kilidinden sonra yeni ürün kilidi altında okunur; önce Onaylar'da onaylanır, ürün personelin reçetesiyle açılır,
sonra Öneriler'den bağlanır; Ürünler › Yeni ürün de aynı kuralla), yuva bu arada dolduysa, kalem sitede yoksa ya da
siteye ulaşılamıyorsa hiçbir ürün açılmaz. İstek sürerken pencere kapanmaz. İşlem geçmişinde "Yeni ürün (siteden)". Ön dolum `src/lib/site-menu/new-product.ts`;
testler `tests/site-urun-acma.test.ts` ve `tests/site-urun-acma-db.test.ts` (sahte siteyle).
**Hepsini panelde aç ve bağla** (HER-ÜRÜN, 3 Aralık 2026): "Yalnız sitede" kartının başlığında, ön dolumu eksiksiz en az
iki kalem varken. Onay penceresi açılacak kalemleri ad, boy, sitenin fiyatı ve kategori tahminiyle listeler; fiyat hiçbir
yerde değişmez. Atlananlar nedeniyle yazar ve tek tek pencereden açılır ya da bağlanır: sitede menüden kaldırılmış
(`archived`) ya da menüde olmayan (`onMenu: false`; açılsa şubesiz ürün olurdu), **Öneriler sekmesinde önerisi olan**
(eski ad, benzer ad ya da aynı adın başka boyu: sitede tek boy "Protein Shake", panelde "Protein Shake · L"; açılsa eski
ürün bağsız kalır, reçetesiz ikinci ürün olurdu), **sitede aynı adlı başka kalemi panelde bağlı olan** (iki "Elma"dan
biri), kategorisi tahmin edilemeyen, sitede fiyatı olmayan, panelde aynı ad + boyda ürünü ya da bekleyen yeni ürün önerisi
olan, toplu listede aynı ad + boyu daha önce alan kalem (`src/lib/site-menu/new-product.ts` › `bulkNewFromSite`,
`bulkSiteIssue`). **Ön koşul:** yanlış bağlar (BAĞ-DÜZ) düzeltilmeden bu düğmeye basılmaz; yanlış bağlı bir ürün öneri
almaz ve kopyası açılabilir. Ekran listeyi 10'arlık parçalarla sırayla gönderir (`BULK_NEW_FROM_SITE_CHUNK`; uzun tek
istek süre sınırına takılıp bildirimi kaybetmesin). Eylem (`createAllProductsFromSite`, istekte en çok 10 kalem)
sitenin listesini bir kez çeker, öneri ve aynı ad kuralını panelin güncel ürünleriyle yeniden denetler
(`unlinkedSuggestions`, ekranın Öneriler'iyle aynı) ve her kalemi `createLinkedProducts`'ın çekirdeğiyle kendi işleminde
ve kilidinde açar: açılamayan atlanır, nedeni bildirimde; öbürleri açılır. İşlem geçmişinde her kalem için "Yeni ürün
(siteden, toplu)".
Testler `tests/her-urun.test.ts` ve `tests/site-urun-acma-db.test.ts`.
**Satışlar'dan da açılır** (ÜE2, 1 Aralık 2026): site kaleminden gelen ürünsüz AsilPOS satırının "Ürünle eşleştir" penceresindeki
"Panelde ürün aç (siteden)" aynı pencereyi (`SiteNewProductDialog`, `onCreated`: reçete kartına geçmez, satır yerinde kalır) ve aynı
çekirdeği (`openSiteProductForSalesLine` → `createLinkedProducts`) kullanır; ek olarak satırın POS adı açılan ürüne hatırlanır.
Yalnız siteye bağlı şubede çıkar ([ASILPOS.md](ASILPOS.md) › Eşleştirme penceresi).

### Sitede de satılsın (Yeni ürün'den sitede kalem açma; B2, 29 Kasım 2026)

> **30 Kasım 2026 (Ş-E4):** anahtarın adı **"Müşteri menüsünde de göster"** oldu ve Yeni ürün'deki "Hangi şubede
> satılacak" seçimine bağlandı: sitenin ana şubesi seçiliyken açılır (şube seçiciden bağımsız), yalnız öbür site şubesi
> seçiliyse kapalı ve nedeni yazılı. Davranış aşağıdaki gibi ([SUBE.md](SUBE.md) › Hangi şubede satılacak). Kipi
> `karma` olan şubenin menüsündeki bağsız ürün (ya da aynı adlı bağsız kalemi orada olan yeni ürün) sitede açılmaz:
> "Sitede aç ve bağla" ve bu anahtar siteye istek göndermeden reddeder, kartta seçenek kapalı ve nedeni yazılı.
> **P5 (30 Kasım 2026):** site `writes.createBranches` duyurduysa yalnız Marina seçiliyken de açılır ve kalem sitede
> yalnız Marina'da listelenir (aşağıda "Kalemin şubeleri").

Sahibin sözü (29 Kasım 2026): _"Asil yönetim panelinden ürün ekleyince yansımadı AsilPOS'a; anlık yansısın, güncelleme ihtiyacı
olmadan."_ Kasa menüyü siteden aldığı için yalnız panelde açılan ürün kasaya gitmez. **Ürünler › Yeni ürün**'deki
**"Sitede de satılsın (uygulama, web ve AsilPOS kasaları)"** anahtarı ürünü sitede de açar ve panel ürününe bağlar;
kalem uygulamaya, webe ve AsilPOS kasalarına kendiliğinden gider. Tasarım:
[planlar/menu-yonetimi.md](planlar/menu-yonetimi.md) §4.3 (bu değişiklikte yalnız panel tarafı).

- **Ne zaman görünür:** site bağı kuruluysa (anahtar var) ve site son çekmede kalem açma ucunu (`writes.create:
  true`), kategorilerini (`categories`) ve ana şubesini (`homeBranch`; panelin şube listesinde de olmalı) duyurduysa;
  varsayılan açık. Site bağı yoksa (sitesi olmayan işletme) hiç görünmez; bağ var ama site eskiyse yerinde tek cümle
  ("sitenin bu sürümü panelden ürün açmayı desteklemiyor"). Saf koşul `src/lib/site-menu/create.ts` ›
  `siteCreateOption`. Anahtar kapalıyken pencere bugünkü gibidir (`createProduct`, yalnız panel ürünü).
- **Site `writes.createBranches` duyurmuyorsa yalnız ana şube için** (duyuruyorsa her site şubesi: aşağıda "Yeni ürünü Marina
  menüsünde açmak"; sahibin sözü, 29 Kasım 2026: _"Marina ayrı ürün ekleyeceğim, Tuzla ayrı"_;
  [planlar/menu-yonetimi.md](planlar/menu-yonetimi.md) K28): seçenek sitenin ana şubesi (`homeBranch`) için ürün açar
  ve yalnız şube seçimi "Tümü" ya da ana şubeyken görünür; etiketi "Sitede de satılsın (<ana şube>: web ve uygulama)",
  açıklaması "AsilPOS kasaları menüyü siteden aldığı için ürün <ana şube> kasasına da gelir.". Başka şube seçiliyken
  anahtar yok, yerinde "Bu seçenek şimdilik yalnız <ana şube> için. Bu şubenin ürününü kasadan ya da telefondan (AsilPOS
  Uzaktan) ekleyin." (ad panelin şube listesinden). Eylem de şube seçimini yeniden denetler, siteye istek gitmez.
- **Alanlar** (anahtar açıkken): sitedeki ad (panelin adı varsayılan), sitenin kategorisi (sitenin listesi), fiyat (M ya
  da tek), isteğe bağlı L fiyatı, KDV ("Menünün varsayılanı" ya da %20, %10, %1), "Menüde hemen görünsün" (varsayılan
  açık). L yazılırsa panelde M ve L iki boy açılır; yazılmazsa tek fiyat paneldeki seçilen boyda. Reçete kopyalama
  bugünkü gibi (iki boyda ikisine de).
- **Sıra:** panelin kendi denetimleri (aynı ad + boy, bekleyen öneri; sitenin kopyasında aynı adlı kalem: Türkçe büyük
  / küçük harf ve boşluk farkı gözetmeden, istek gitmeden uyarı) → `POST {site}/api/panel/menu/items` (panelin
  anahtarıyla imzalı, en çok 8 sn; `src/server/site-menu/create.ts` › `createOnSite`) → aynı istekte
  `createLinkedProducts` ile panel ürün(ler)i açılır ve kaleme bağlanır (yukarıdaki "Panelde aç ve bağla" çekirdeği) →
  reçete kartı. İşlem geçmişinde **"Yeni ürün (sitede de açıldı)"**. Yalnız yönetici (`requireAdmin`); site bağı,
  `writes.create` ve kategori sunucuda yeniden denetlenir.
- **Gövde:** `{requestId, actor, name, categoryKey, priceMinor, priceMinorL, taxRatePct, onMenu}`; `requestId` pencere
  açıkken sabit UUID.
- **Sitenin yanıtları** (site ile sözleşme, 29 Kasım; sitede göç yok): 201 `{item, created: true}` ve 200 `{item,
  created: false}` (site aynı `requestId`'yi tanıdı) kalem açık sayılır, panel ürünü bağlanır. 409 `{error:
  "duplicate_name", item}`: aynı `requestId`'nin sonucu bilinmeyen bir denemesi (zaman aşımı, ağ hatası, 5xx) varsa "ilk
  denemede açılmış" sayılır ve dönen kaleme bağlanır; yoksa "Sitede aynı adla bir ürün var: … Onu bağlayın ya da başka
  ad yazın" (Site menüsü bağlantısıyla). Sonucu bilinmeyen denemeler ve sitede açılıp panelde açılamayan kalemler
  `integration_state` › `menu_create_attempts`'te `requestId` ile altı saat tutulur (en çok 50); panel ürünü değildir.
- **Hatalar:** siteye ulaşılamadı ya da 5xx: "Siteye ulaşılamadı; ürün eklenmedi. Tekrar dene." Zaman aşımı: "Site geç
  yanıt verdi; ürün sitede açılmış olabilir. Tekrar dene güvenlidir (aynı ürün ikinci kez açılmaz)." İkisinde de
  panelde hiçbir ürün yazılmaz, pencere açık kalır, sitenin alanları kilitlenir (Tekrar dene aynı isteği gönderir).
  Kalem sitede açılıp panel ürünü açılamazsa: "Ürün sitede açıldı ama panelde açılamadı: … Ürünler › Site menüsü ›
  Yalnız sitede'den "Panelde aç ve bağla" ile tamamlayın ya da burada Tekrar dene"; kalem sitede kalır (kasa ve
  uygulama onu satar), Tekrar dene siteye yeniden yazmadan yalnız panel ürününü açar. Bağlantı
  `/panel/urunler/site?sekme=site` Yalnız sitede sekmesini açar.
- **Bildirim:** "… sitede de açıldı; şimdi reçetesini girin. Web ve uygulama (<ana şube>): webde hemen, uygulamada
  birkaç dakika içinde görünür. AsilPOS kasaları menüyü siteden aldığı için ürün <ana şube> kasasına da gelir, gün
  açıkken birkaç dakika içinde." ve "Sitenin paneli" düğmesi (`{site}/admin/menu/<id>/duzenle`; görsel ve açıklama orada).
- **Okumanın yeni alanları** (`src/lib/site-menu/schema.ts`, isteğe bağlı; bozuksa yok sayılır, liste yine kabul
  edilir): `homeBranch`, `categories: [{key, label}]`, `writes.create`. Her başarılı çekmede `menu_sync`'e yazılır
  (`writesCreate`, `homeBranch`, `siteCategories`); göç yok.
- Testler: `tests/site-urun-ekle.test.ts` (saf) ve `tests/site-urun-ekle-db.test.ts` (sahte siteyle: kapalıyken
  bugünkü davranış; 201, 200 `created:false`, 409 ilk denemede ve zaman aşımından sonra; zaman aşımı ve 5xx'te hiçbir
  şey yazılmaz; sitede açıldı panelde açılamadı; başka şube seçiliyken, ana şube okunamadığında, `writes.create`
  yokken, site bağı yokken ve yönetici olmayanda ret; ana şubede ve Tümü'de açılır).

### Var olan ürünü sitede açmak ("Sitede aç ve bağla", 29 Kasım 2026)

Sahibin sözü (29 Kasım 2026): _"Asil yönetim panelinden … ürünü ekledim Tuzla şubeye ama lafpos.laffogato.net'te gözükmüyor."_ Ürün
"Sitede de satılsın" görünmeden önce eklenmişti: yalnız panelde kaldı, sitede, kasada ve Uzaktan'da yoktu.

- **Nerede:** ürün kartı › **Site menüsü** kartı, ürün bağlı değilken (Siteye bağla'nın altında) **"Sitede aç ve
  bağla"**. Koşullar "Sitede de satılsın"ınkiyle aynı (`siteCreateOption`: site bağı, `writes.create`, `homeBranch`,
  şube seçimi Tümü ya da ana şube); ek olarak aynı adın satırlarından hiçbiri bağlı olmamalı. Koşul tutmuyorsa yerinde
  aynı tek cümleler (eski site; başka şube). Ürün kartı yalnız yöneticinin.
- **Pencere:** sitedeki ad (panelin adı), sitenin kategorisi, fiyat (panelin satış fiyatı; ürünün M ve L boyu varsa
  ikisi birlikte, M → `priceMinor`, L → `priceMinorL`), KDV, "Menüde hemen görünsün" (ürün menüdeyse açık).
- **Sıra:** `createOnSite` (üç yanıt, `requestId`, deneme izi "Sitede de satılsın"daki gibi) → var olan satırlar
  kaleme bağlanır (`linkAllOrNothing`: bağlama çekirdeği, ya hepsi ya hiçbiri) → işlem geçmişinde **"Ürün sitede açıldı
  ve bağlandı"**. Yeni panel ürünü açılmaz; reçete, fiyat geçmişi ve satışlar yerinde kalır; panelin fiyatı sitedeki
  fiyatla aynı olur; ana şube dışındaki şubenin panelde kendi fiyatı varsa bağlamadan önce sitede o şubenin kendi satırı
  olur, yazılamazsa bağlanmaz ([SUBE.md](SUBE.md) › Hangi şubede satılacak: bağlanırken fiyat; "Siteye bağla" ve Öneriler de aynı çekirdekten).
  Ana şubenin paneldeki kendi fiyatı girilen fiyattan farklıysa siteye gitmeden reddedilir; pencere bunu ve kalkacak ileri
  tarihli şube fiyatlarını önceden söyler ([SUBE.md](SUBE.md) › Hangi şubede satılacak: bağlanırken ana şube, bölünme,
  ileri tarihli fiyat; Eşleştirme'deki toplu bağlama da kalkacak ileri tarihli satırları düğmenin üstünde söyler).
  Kalem sitede açılıp bağlanamazsa kalem sitede kalır: Tekrar dene siteye yeniden gitmeden bağlar,
  ya da Siteye bağla / Site menüsü › Yalnız sitede. Eylem `openExistingOnSite` (`requireAdmin`,
  `src/server/site-menu/create.ts` › `openExistingSiteProduct`).
- **İlk açılış:** Ürünler ve ürün kartı sayfası eşitlemeyi yanıttan sonraya bırakıyordu; güncellemeden sonraki ilk
  açılışta panelin kopyasında `writesCreate` olmadığı için seçenek görünmedi. Şimdi site bağı kuruluyken ve kopyada
  `writesCreate` yokken (son deneme beş dakikadan eskiyse) sayfa eşitlemeyi bekler (siteye en çok 8 sn; hata sayfayı
  düşürmez), sonra durumu okur (`syncSiteMenuForPage`, `pageSyncMustWait`). Bayrak bir kez yazılınca beklemez.
- Testler: `tests/site-urun-ekle.test.ts` (satırlar, metinler) ve `tests/site-urun-ekle-db.test.ts` (sahte siteyle:
  M ve L bağlanır, yeni ürün açılmaz; tek fiyat; bağlı ürün, başka şube ve yönetici olmayan reddedilir; 409 ilk
  denemede ve zaman aşımından sonra; zaman aşımı ve 5xx'te bağlanmaz; sitede açılıp bağlanamaz; sayfa eşitlemesi).

### Sitedeki ad: eski kasa adları (29 Kasım 2026)

Sahibin sözü (29 Kasım 2026): _"laffogato.net ve mobil uygulamada da değişebilir, böylelikle uyumlu olur"_ ve _"Iced
Americano Medium yerine Iced Americano görünsün; içeriğine tıklayınca zaten varyasyondan (boy) göreceğiz."_ eski kasadaki
(çoğu İngilizce) adlar sitede ve uygulamada da olur; AsilPOS adı siteden aldığı için kasada da aynı ad görünür. Boy
adın parçası değildir; eski kasadaki iki ürün ("ICED AMERICANO MEDIUM", "ICED AMERICANO LARGE") sitenin tek kalemidir
(M ve L fiyatlı). menu-yonetimi.md M-E1'in ad kısmıdır; kategori yine elle.

- **Ad yalnız sitede değişir.** Panel ürününün adı (tedarik ve reçete adı) değişmez (K15: iki taraf adları bilerek ayrı
  tutar). Site yazma ucunda adı duyurmadıysa (`writes.name`, sitenin docs/PANEL-MENU.md › "Kalemin adı") iki yol da
  görünmez ya da yerinde "sitenin bu sürümü desteklemiyor" der; eylemler de reddeder.
- **Ürün kartı › Site menüsü › "Sitedeki adı" › Değiştir:** bağlı ürünün kalemi (M ve L aynı kalem: iki kartta aynı
  ad). Pencere yeni adı alır (1–120 karakter), `renameSiteItem` siteye `{"id","name","actor","expect":{"name"}}`
  yazar; site kabul edince kopyadaki kalem yenilenir, işlem geçmişine **"Sitedeki ad değişti"** düşer.
- **Site menüsü › "Eski kasa adları" aracı kalktı (MK4-c, 2 Aralık 2026):** toplu ad önizlemesi, "Onayla" ve "Geri al" (51 kalemlik
  eşleme listesi, toplu uygulama ve geri alma eylemleri) kaldırıldı; adlar artık yalnız ürün kartının "Sitedeki adı"ndan
  tek tek değişir. Eşleme listesi (`src/lib/site-menu/rename.ts` › `MODPOS_NAME_LIST`, veri alanı `modpos`) ve onu okuyan
  `planRenames` sözleşme gereği yerinde durur, çağıranı yoktur. Önceki toplu uygulamaların kaydı (`integration_state` ›
  `menu_site_renames`, son 10) silinmedi, okunmadan durur; sitedeki adlar olduğu gibi kalır.
- **Kasa ve gün sonu:** kasa yeni adı menü eşitlemesiyle alır (AsilPOS'ta siteden gelen ürünün adı). Gün sonu satırı ve
  online sipariş kalem kimliğiyle (`siteMenuId` + boy) eşleşir; ad değişince eşleşme kopmaz. Satış listesindeki POS adı
  (`lines[].posName`) yeni adın büyük harfi olur ("ICED AMERICANO MEDIUM"); panel onu kimlikle bağladığı için reçete
  eşleşmesi değişmez.
- Testler: `tests/site-adi.test.ts` (bayrak, listenin kuralları, önizleme, aynı ad, gövde, hata metinleri, geri alma).

### Kalemin şubeleri: Marina için "Müşteri menüsünde de göster" (P5, 30 Kasım 2026)

Sahibin isteği: panelden Marina'ya eklenen ürün uygulamada ve QR'da görünsün. Tasarım
[planlar/kasa-menu-panelden.md](planlar/kasa-menu-panelden.md) §8.1–§8.2; site tarafı sitenin docs/PANEL-MENU.md ›
"Kalemin şubeleri" (S3, S3b; laffogato.net'te canlı). Kural tek cümle: **web ve şubesiz uygulama Tuzla'nın (ana şube)
listesidir**; Marina'ya özel kalem Tuzla'da listesizdir, uygulamada şube Marina seçilince ve Marina masa QR'ında görünür,
Marina kasası menüyü siteden aldığı için kasaya da gelir. Kasanın kipi `site` kalır (karma açılmadı).

- **Okuma** (`src/lib/site-menu/schema.ts`, isteğe bağlı alanlar; bozuksa yok sayılır, liste yine kabul edilir):
  kalemde `branches` (kalemi listeleyen şubeler), `listed` (ana şube listeliyor mu) ve `onMenu` (sitenin menü bayrağı);
  okumada `writes.listed` ve `writes.createBranches`. Her başarılı çekmede `menu_sync`'e yazılır (`writesListed`,
  `writesCreateBranches`). Eski site alanları göndermez: her şey bugünkü gibi.
- **Ana şubede listesiz kalem Tükendi sayılmaz** (`normalizeListed`): panelin okuması Tuzla'nındır, orada listesiz kalem
  `isActive: false` gelir; panel onun durumunu sitenin menü bayrağından (`onMenu`) okur. Marina'ya özel ürün panelde QR
  menüden kalkmış görünmez, Tükenenler kartına düşmez (kart Tuzla'nın satırını yazar). Böyle bir üründe ürün kartının
  "Menüde aktif" ve "QR menüde göster"i siteye gitmez, reddedilir ("satışta / tükendi o şubenin kasasından değişir");
  yalnız sitede taslak kalmış kalemi menüye koymak (şubesiz "menüye geri koy", listesiz Tuzla satırını açmaz) yazılır
  (`planPush`). Fiyat bugünkü gibi siteye gider (taban). Kopya eskiyken site menüye koymayı 409 `not_listed` (kalem
  sitede bu arada menüye konmuş, Tuzla'da listesiz) ya da `site_closed` ile reddederse "bağlantıyı kaldır" denmez: hiçbir
  şey yazılmaz, panel siteyi hemen yeniden okur, kart yenilenir ve kendi metni gösterilir (`siteStateMessage`;
  `isStaleFailure` üçünü de tanır). Asistanın "Tükendi yap / Satışa aç"ı böyle kalemde kart açmaz (`NOT_LISTED_SOLD_OUT`,
  `src/server/assistant-ops/preview.ts`).
- **Panelin şube satırları sitenin dediğini izler** (tasarım §8.1: bağlı kalemde `on_menu` ve `customer_menu` sitenin
  `branches`'ına eşit): her çekmede (`applySiteList` › `mirrorSiteBranches`) ve bağlanınca (`syncSaleItems` ›
  `addSiteBranches`). Yalnız `site` özelliği açık şubelerde; listelenen şubede satır açık (yoksa açılır), listelenmeyende
  kapalı (silinmez). Değişen şubenin satırının `rev`'i ve yalnız o şubenin kasaya giden işareti oynar. Alan gelmezse
  satırlara dokunulmaz (eski kural: bağlı kalem her site şubesinde).
- **Ürün kartı › Satıldığı şubeler:** bağlı üründe, site `writes.listed` duyurduysa, ana şube dışındaki site şubesinin
  satırında **"Müşteri menüsünde de göster"** anahtarı (işaret kopyadaki `branches`'tan). Açınca
  `POST /api/panel/menu {"id","branch":"marina","listed":true,"actor","expect":{"listed":false}}`, kapatınca
  `listed: false` (`src/server/site-menu/listed.ts` › `writeSiteListed`; eylem `setProductCustomerMenu`, yalnız
  yönetici). Site kabul edince tek işlemde kopyadaki kalemin `branches`'ı ve kalemin şube satırı yazılır; işlem
  geçmişinde "Ürün şubenin müşteri menüsüne eklendi / çıkarıldı" (şubesiyle). Bu kartta Tuzla satırı salt okunur; P10'dan
  beri Tuzla'dan tek başına kaldırma Menüde kartının "Bu şubede satılmasın"ı (aşağıda). Eski sitede kart bugünkü gibi
  salt okunur.
- **Hata ve eşzamanlılık:** istek imzalı, en çok 8 sn (`callSite`). Site yazmadan panel hiçbir şey yazmaz. 409 `stale`
  (sitede bu arada değişti): yanıttaki kalemin şubeleri panele yazılır, kart yenilenir (anahtar sitenin dediğini
  gösterir), "… menüsündeki yeri sitede bu arada değişti; güncel durum panele yüklendi" denir. Zaman aşımı: "değişiklik sitede yapılmış olabilir", panel yanıttan sonra siteyi
  yeniden okur (`pullSoon`). Ağ hatası, 4xx ve 5xx: "Marina müşteri menüsü değişmedi". Kopyaya göre zaten öyleyse istek
  gitmez. Tek kalemlik yazım olduğundan toplu değişikliğin devre kesicisi burada yok.

### Marina menüsüne eklerken ve çıkarırken fiyat bağı kuralı

- **Fiyat bağı kuralı** (P10, 2 Ara 2026; `src/lib/site-menu/listed.ts` › `planListed`, `branchPriceLinkRefusal`):
  bağlı kalemde ana şube (Tuzla) dışındaki bir şube, kendi geçerli şube fiyatı satırı yoksa tabanla (ürünün satış
  fiyatı) satar. Taban Tuzla'nındır: Tuzla satarken öbür şubeler onu izleyebilir; Tuzla satmazken iki şube asla aynı
  taban üzerinden birbirine bağlanmaz. "Kendi geçerli fiyat": şu an yürürlükte, M ve (iki boylu kalemde) L kendi
  satırından (sitenin şube fiyatı kopyası, `ownPricedBranches`); panelde Tuzla satırının olması kanıt sayılmaz (göç 0106
  her bağlı kaleme Tuzla satırı açtı).
  - **Tuzla'dan çıkarma** satışta kalan her öbür şubenin kendi geçerli fiyatı varsa yapılır; yoksa "Önce Marina için
    kendi fiyatını girin (Fiyatlar), sonra Tuzla'dan kaldırın".
  - **Tuzla satmazken şube ekleme** (Tuzla'ya geri koyma, Marina'ya özel kaleme Tuzla, Marina'ya özel kaleme başka şube)
    satışta olan her öbür şubenin kendi geçerli fiyatı varken yapılır; yoksa aynı yönlendirme ("… sonra Tuzla menüsüne
    ekleyin"). Hiç satılmayan kaleme (şubesiz) ekleme serbest.
  - **Bağsız üründe** (panelde) bu kural yok, gerek de yok: başka şubede satılan bağsız ürünü bir şubeye eklemek o
    şubenin bugünkü fiyatını kendi satırına yazar (P5-Ş1, [SUBE.md](SUBE.md) › Hangi şubede satılacak); şubeler tabana
    bağlanmaz.
  - **Tuzla satarken eklenen şube (P5-Ş1-b):** bağlı ürün başka şubede satılırken bir şubeye eklenince (Tuzla dışında)
    site üyeliği kabul ettikten sonra o şubenin bugünkü fiyatı Sabitleme'nin site yolundan kendi satırı olur (fiyat
    değişmez; Tuzla'nın fiyatı sonra değişince eklenen şube değişmez). Önce kopyanın tazeliği: üyelik yanıtındaki şube
    görünümü (`basePriceMinor`, `priceFrom`) kopyayla aynı değilse yazılmaz, panel siteyi yeniden okur. Sabitlenemezse şube
    eklenmiş kalır, uyarı ve İşlem geçmişi nedene göre söyler, Fiyatlar › Şube fiyatı › Sabitleme'den sabitlenir
    ([SUBE.md](SUBE.md) › Hangi şubede satılacak).
  - **Şube fiyatı** (Fiyatlar › Şube fiyatı) yazımı hep o şubenin kendi satırına gider, tabanı değiştirmez; Marina'ya
    özel kalemde de Marina'nın kendi fiyatı yazılır (Tuzla'ya eklemenin ön koşulu; eski "yalnız Marina'da satılıyor:
    fiyatı taban" reddi kalktı). Reddedilen tek yazım: Tuzla satmazken bu şube tabana dönecek (Taban fiyata dön, L'si
    tabanı izleyen satır) ve başka bir şube de tabanla satıyorsa.

### Yeni ürünü Marina menüsünde açmak, geri alma ve testler

- **Yeni ürün › "Müşteri menüsünde de göster":** site `writes.createBranches` duyurduysa seçilen her site şubesi için
  açılır; yalnız Marina seçiliyse gövde `"branches":["marina"]` taşır (etiket "Marina: uygulama ve masa QR'ı; web
  menüsünde görünmez"), Tuzla ve Marina birlikte `["tuzla","marina"]`, yalnız Tuzla seçiliyse gövde bugünkü gibi
  `branches`'sız. Site yanıtta `otherBranchesClosed: false` derse ya da `item.branches` istenenlerden fazlaysa önce aynı
  `requestId`'yle bir kez yeniden denenir (site eksik satırı yazar), olmazsa fazla şubeye `listed: false` yazılır; o da
  olmazsa **panelde ürün açılmaz** ("Ürün sitede açıldı ama Tuzla menüsünden çıkarılamadı … Tekrar dene") ve Tekrar dene
  aynı isteği gönderir. Tuzla satırı yazılamadığı için sitede taslak kalan kalem düzelince şubesiz "menüye geri koy"
  ile menüye konur. Eski sitede seçenek yalnız ana şube seçiliyken (bugünkü kural). Tuzla ve Marina birlikte açılınca
  Marina'nın bugünkü fiyatı kendi satırı olur (P5-Ş1-c; [SUBE.md](SUBE.md) › Hangi şubede satılacak): Tuzla'nın fiyatı
  sonra değişince Marina değişmez.
- **Sitede aç ve bağla:** site `writes.createBranches` duyurduysa ürün, kaleminin menüsünde olduğu site şubelerinde
  açılır (Marina'daki bağsız ürün sitede yalnız Marina'da); şubesiz ürün ve eski site bugünkü kural.
- **Geri alma:** seçeneği kapatmak (anahtar kapalı: `listed: false`). Kodu geri almak panel tarafında güvenlidir (alanlar
  isteğe bağlı, göç yok); sitenin S3b geri alma cümlesi sitenin belgesinde.
- Testler: `tests/sube-uyeligi.test.ts` (okuma, normalleştirme, gövde, plan, metinler, `planPush` reddi, tek şubeli
  kalem) ve `tests/sube-uyeligi-db.test.ts` (sahte siteyle gerçek Postgres: Marina'ya özel yeni ürün yalnız Marina'da;
  Tuzla seçiminde gövde değişmez; `otherBranchesClosed: false` ve kapatılamayan fazla şube; kartta ekle / çıkar ve yalnız
  Marina'nın işareti; ağ, 500, zaman aşımı ve 409 `stale` (kart yenilenir); 409 `not_listed`; asistanın Tükendi kartı;
  Tuzla, bağsız ürün ve yönetici olmayan reddedilir; eski site; Sitede aç ve bağla).

### Ürün kartı › Menüde: menüden kaldır, müşteriye görünen ad, menü kategorisi (P10, 2 Aralık 2026)

Sahibin isteği (KALANLAR §6.4 #9, #31, #40): panelden ürün kaldırılsın ve geri konsun, adı ve kategorisi değişsin;
kasada ve uygulamada birkaç dakikada görünsün. Tasarım [planlar/kasa-menu-panelden.md](planlar/kasa-menu-panelden.md)
§8.3 (M-C2, M-E1) ve §2.4; site tarafı sitenin docs/PANEL-MENU.md › "Menüden kaldır" (S4) ve "Kalemin kategorisi" (S5).
Ürün kartında Site menüsü kartının altında yeni **"Menüde"** kartı (`src/app/panel/urunler/[id]/menu-card.tsx`; eylemler
`src/server/actions/urun-menusu.ts`, yalnız yönetici).

- **Okuma** (`src/lib/site-menu/schema.ts`, isteğe bağlı; bozuksa yok sayılır): kalemde `archived` (yalnız `true`
  saklanır, kopyanın eski biçimi aynı kalır), `writes.archive` ve `writes.category`; her başarılı çekmede `menu_sync`'e
  (`writesArchive`, `writesCategory`). Eski sitede ikisi false: düğmeler kapalı, nedeni yazılı; eylem siteye gitmeden
  reddeder.
- **Menüden kaldır / Menüye geri koy** (bağlı ürün): onay penceresi ne olacağını ve geri alınabildiğini söyler. Önce
  `POST /api/panel/menu {"id","archived":true,"actor"}` (tek başına; `expect` yok, site okumaz). Site kabul edince tek
  işlemde (`storeAnsweredItem`, menü kilidi altında): bağlı satırların menü durumu (kaldırılan kalem sitede kapalı: QR
  menüden kalkar), kopya, satış kaleminin `menu_removed_at`'i (`mirrorSiteArchived`; her çekmede de) ve kalemin üyesi
  olduğu şubelerin kasaya giden işareti; site saati ilerler. Kasa menü ucunda kalem `onMenu: false` (satır, fiyat ve
  geçmiş satışlar yerinde). Geri koy `archived: false` ile aynı yoldan, onay penceresiyle: "Menüye geri koyunca ürün
  sitenin bütün şubelerinde yeniden satışa açılır (sitede Tükendi yapılmışsa o da kalkar); panelde Tükendi yaptıklarınız
  korunur." (kaldırma penceresi de aynı cümleyi söyler). Kaldırılmamış kalemde sitenin menü bayrağı her şubede kapalıysa
  (`onMenu: false`) kart bunu bir satırla söyler: geri koyma onu da açar. **Sitede
  silme yok.** Ret: 409 `duplicate_name` (geri koymada aynı adlı başka kalem), 400 `field: "id"` (seçenek kalemi), 403,
  404, 5xx, ağ: hiçbir şey yazılmaz, metin nedeni ve "ürün menüde kaldı / menüye dönmedi" der; zaman aşımında panel siteyi
  yeniden okur. Kaldırılmış kalemde "Müşteri menüsünde de göster" reddedilir (`planListed`), Satıldığı şubeler kartı
  anahtarları kapatır.
- **Menüden kaldır / geri koy** (bağsız ürün, sitesiz şube dahil): siteye istek yok; satış kaleminin `menu_removed_at`'i
  panelde (`setSaleItemMenuRemoved`), yalnız üyesi olduğu şubelerin işareti. Site yokken de çalışır. Panelin kendi QR
  menüsü (`/menu`, `loadPublicMenu`) de menüden kaldırılmış kalemi göstermez. Zaten kaldırılmışsa (başka yönetici az önce
  yaptı) kart yenilenir ve "zaten menüden kaldırılmış" der.

### Menüde kartı: hangi şubede satılsın, müşteriye görünen ad ve menü kategorisi

- **Hangi şubede satılsın: "Bu şubede satılmasın" / "Bu şubede satılsın"** (tek şubeden kaldır; onay penceresi hangi
  yüzlerden kalktığını, öbür şubelerin etkilenmediğini ve geri alınabildiğini söyler). Bağlı üründe sitenin şubeleri,
  **Tuzla dahil**: önce `POST /api/panel/menu {"id","branch","listed":false,"actor","expect":{"listed":true}}` (P5'in
  `writeSiteListed`'i, eylem `setProductCustomerMenu`); site kabul edince kopyanın `branches`'ı ve kalemin şube satırı,
  yalnız o şubenin işareti. Fiyat değişmez: Tuzla'nın fiyatı taban, Marina kendi satırıyla ya da tabanla satmaya devam
  eder. **Son şube** reddedilir (Tuzla, Marina ya da bağsız tek şubeli kalem fark etmez): "Ürün başka şubede satılmıyor;
  tamamen kaldırmak için "Menüden kaldır"ı kullanın" (kalem hiçbir şubede kalmazdı). Tuzla'dan çıkarma ve Tuzla'ya ekleme
  yukarıdaki **fiyat bağı kuralıyla**. Bağsız üründe her açık şube (sitesiz dahil): panelin kaydı (`setProductBranch`;
  son şube kuralı `setSaleItemBranches`'ta), siteye istek yok. Kapalı düğmenin nedeni satırda yazılı (bayrak yok,
  bağlantı yok, menüden kaldırılmış, son şube, fiyat bağı). İşlem geçmişine o şubenin kaydı olarak.
- **Müşteriye görünen ad** (bağlı ürün): eski "Sitedeki adı" (aşağıda; aynı yazım `renameSiteItem`) bu karta taşındı;
  Site menüsü kartında ad yalnız gösterilir. Bağsız üründe "Kasada görünen ad" ürünün kendi adıdır (ürün bilgilerinden).
- **Menü kategorisi** (bağlı ürün): sitenin kategorilerinden biri; pencere uygulamadaki seçeneklerin kategoriyle
  değişebileceğini söyler (sitenin belgesinin istediği uyarı). `POST /api/panel/menu
  {"id","categoryKey","actor","expect":{"categoryKey"}}`; site kabul edince kopya ve kopyanın farkıyla kalemin şubelerinin
  işareti (`touchSiteCopy`). Bilinmeyen kategori ya da aynı kategori istek göndermez; 409 `stale`: yanıtın kalemi panele
  yazılır, kart yenilenir. Panelin kendi kategorisi (maliyet ve raporlar) değişmez; bağsız üründe menü kategorisi
  panelin kategorisidir (ürün bilgilerinden).
- **İşlem geçmişi:** "Ürün menüden kaldırıldı / menüye geri kondu", "Ürünün menü kategorisi değişti", "Sitedeki ad
  değişti" (müşteriye görünen ad; Site menüsü'nün toplu ad değişikliği dahil); etkilenen şubeler metinde, tek şubeyse
  kaydın şubesi o, birden çoksa (ya da eski site şubeleri söylemiyorsa) işletme geneli. Seçili kapsamın şubesi kullanılmaz.
- **Bağlanınca ayna hemen:** ürün siteye bağlanınca ya da siteden açılınca (`syncSaleItems`, yeni ya da hedefi değişen
  bağlı kalem) `menu_removed_at` kopyanın `archived`'ından yazılır; bir sonraki çekmeyi beklemez.
- **Karma ikiz engeli** (tasarım §4.2 madde 4) değişmez: kaldırılıp geri konan bağsız ürün karma şubesinin menüsünde
  durdukça siteye bağlanmaz.
- **Göç** `0114_menuden_kaldir` (yalnız ekleme: `sale_items.menu_removed_at`). Tasarım §2.2 bunu `archived_at` diye
  yazmıştı; kodda `archived_at` satırı kalmayan (emekli) kalem anlamına oturduğu için (eşitleme ona satır taşımaz) ayrı
  sütun açıldı.
- **Geri alma:** kod geri alınmadan **önce** panelden menüden kaldırılmış bağsız kalemler kasada kapatılır; yoksa eski
  kod `menu_removed_at`'i okumaz ve onları haber vermeden menüye döndürür (karma ve panel kipindeki kasa). Önce bakın,
  sonra kapatın:
  `select id, name from sale_items where menu_removed_at is not null and site_menu_id is null and archived_at is null;`
  `update sale_item_branches set on_menu = false, customer_menu = false, updated_at = now() where sale_item_id in (select id from sale_items where menu_removed_at is not null and site_menu_id is null and archived_at is null);`
  (kasa farkı menü ucunun içerik özetinden yakalar). Sonra kod; sütun kalabilir. Kaldırılmış bağlı kalem sitede kapalı
  kalır, sitenin panelinden "Menüye geri koy" ile döner; Tuzla'dan tek başına kaldırılan bağlı kalem sitede listesiz kalır
  (sitenin S3b geri alma cümlesi onu da kapsar).
- Testler: `tests/urun-karti-menu.test.ts` (okuma, plan, gövde, metinler, kasanın menüsü, kaynak taraması) ve
  `tests/urun-karti-menu-db.test.ts` (sahte siteyle gerçek Postgres: kaldır ve geri koy, Marina'ya özel kalemde yalnız
  Marina'nın işareti, ret yolları, eski site, kategori ve 409 `stale`, bağsız ürün ve sitesiz şube, karma ikiz engeli,
  yalnız yönetici; Tuzla'dan tek başına kaldır ve geri koy, yalnız Tuzla'da satılan ve Marina'ya özel kalemin reddi,
  sitesiz şubede Bu şubede satılmasın, ad kaydının şubesi, bağlanınca ayna, QR menü).

### Değerlerin karşılığı

- **Fiyat:** site kuruş tamsayı, panel TL (ikisi de KDV dahil). Panel → site `Math.round(TL * 100)`, site → panel
  `kuruş / 100`. Kuruşu aynı fiyata dokunulmaz.
- **Menüde mi:** sitede `isActive` ("Satışta" / "Tükendi"); panelde `active` (ürün yaşıyor) ve `showOnMenu` (QR menü).
  - Site → panel: **Tükendi** `showOnMenu = false` yapar, `active`'e **dokunmaz** (tükenen kalem geçicidir, maliyet
    analizinden düşmez); **Satışta** `showOnMenu = true` ve `active = true` yapar.
  - Panel → site: `active && showOnMenu` sitede `isActive` olur. Ürünü pasif yapmak da QR menüden kaldırmak da sitede
    "Tükendi"dir. Kural aynı yazımda uygulanır: "Menüde aktif" kapatılıp kaydedilince "QR menüde göster" de kapanır
    (sonraki çekme zaten öyle yapardı; bildirim söyler). Satışa geri açmak için ikisi de açılır.
  - Bir kaleme bağlı M ve L satırı aynı durumu paylaşır: birini menüden kaldırmak kalemi sitede gizler, öbür satır da
    aynı yazımda `showOnMenu = false` olur. Boy boy satış durumu sitede yok.
- **L fiyatı silinirse** (`priceMinorL = 0`) L yuvasına bağlı satır **bağlantı kopuk** olur: fiyatına ve durumuna
  dokunulmaz (o boy sitede yok), panelde fiyatı ya da durumu da değiştirilemez (gönderilseydi sitede L boyu yeniden
  açılırdı). Kartta, listede (kırmızı küre ve "Bağlantı kopuk") ve eşleştirme ekranının başında görünür; bağlantı
  kaldırılır ya da ürün kalemin tek fiyatına bağlanır.
- **Kalem sitede silinirse** panel o satırların bağlantısını kaldırır (fiyat ve durum kalır), eşleştirme ekranının
  durum kartında ve işlem geçmişinde söyler. Sitenin listesi **boş** gelirse hiçbir şey uygulanmaz (bütün bağlantılar
  kaldırılmasın; hata olarak görünür).

### Panel → site yazımı

`updateProductPrice` (listede fiyat hücresi, zam uyarısının "önerilen fiyatı uygula"sı ve geri alması; tek fiyat
yazımı toplu değişikliğin `writeSalePrice`'ından geçer) ve `saveRecipe` (ürün kartı) ürünün tabloya fiyat / `active` /
`showOnMenu` yazan iki eylemidir. Bağlı üründe:

0. **Açık kalmış kart ve hücre** (denetim E-11, [SENKRON.md](SENKRON.md) › Çakışma): kart açılırken gördüğü fiyatı ve iki
   anahtarı da gönderir (`seenPrice`, `seenActive`, `seenShowOnMenu`; fiyat hücresi ve zam önerisi gördüğü fiyatı).
   Dokunulmayan alan veritabanındaki güncel değerde kalır: bu arada sitede, eşitlemede ya da toplu Fiyatlar'da yazılan
   fiyat geri alınmaz, siteye eski fiyat gitmez, fiyat geçmişine ve Kasaya işle'ye sahte kayıt düşmez (bildirim "Fiyat
   bu arada 190 ₺ olmuştu (kart açıldığında 180 ₺); o korundu." der). Dokunulan fiyat bu arada başka yerde de başka bir
   fiyata değiştiyse hiçbir şey yazılmaz, siteye gidilmez: kart yenilenir, fiyat alanının altında "190 ₺ kalsın" /
   "200 ₺ yazılsın" sorulur; hücre güncel fiyatı söyler ve yeni fiyatı alır. Panelde yazım da koşulludur: okumadan sonra
   fiyat değiştiyse ya da ürün bu arada siteye bağlandıysa yazılmaz (kart, fiyat ya da anahtar yalnız panele
   yazılacakken ürün bağlandıysa "Ürün bu arada laffogato.net menüsüne bağlandı …; değişiklikler kaydedilmedi" der;
   yenilenen karttan yeniden kayıt siteye de gider).
1. Değişiklik siteyi ilgilendiriyor mu: fiyatın kuruşu ya da `active && showOnMenu` değişiyor mu. Değişmiyorsa
   (yalnız reçete, ad, not) her zamanki gibi yazılır.
2. Panelin kendi denetimleri önce (aynı ad + boy, malzemeler): site kabul ettikten sonra kayıt düşmesin. O arada başka
   biri aynı adı aldıysa kart yazılmaz ama sitenin aldığı fiyat ve menü durumu panele de yazılır (`writePushedSale`); ileti
   "Yeni fiyat kaydedildi, öbür değişiklikler kaydedilmedi: …" der, İşlem geçmişi de yazar.
3. Gönderilmeden reddedilenler: fiyat 0 (sitede 0 ₺ bedava demek; L'de kalemi tek boy yapar), sitenin tavanının
   (1.000.000 ₺) üstü, kopuk L bağlantısı, bağlantı kapalı (anahtar yok; bağlı ürün değiştirilemez, iki yer
   ayrışmasın: anahtarı ekleyin ya da bağlantıyı kaldırın).
4. `POST /api/panel/menu` imzalı, en çok 8 saniye; gövde yalnız değişen alanlar ve `actor` (oturumdaki kullanıcının
   adı, en çok 80 karakter; sitenin olay kaydında "Panel · Selin"). Site son çekmede `writes: {expect: true}`
   duyurduysa gövde **`expect`** de taşır: yazılan her alanın panelin site kopyasındaki değeri (Tükendi / Satışa aç'ta
   az önce okunan canlı kalemden): `{"id","priceMinor","actor","expect":{"priceMinor":18000}}`. Bayrağı duyurmayan
   site `expect` almaz; davranış eskisi gibi. Bugünkü laffogato.net `writes: {expect: true}` duyurur. Bayrak `menu_sync.writesExpect`'te, her başarılı
   çekmede yenilenir.
5. 2xx: sitenin döndürdüğü kalem yazılır (fiyat yuvadan; durum kurala göre), aynı kaleme bağlı öteki satırlar da
   güncellenir, son listenin kopyası ve site saati ilerler. Yanıt okunamazsa gönderilen değerler yazılır (sitenin
   pingi sonraki çekmeyi getirir).
   - **409 `stale`** (site `expect`'i tutmadı: sahip sitede az önce değiştirdi, ping kaçtı): hiçbir şey yazılmaz;
     panel sitenin bütün menüsünü hemen okur (Tükendi / Satışa aç'ta kalemin kilidi tutulurken değil, yanıttan sonra)
     ve "Bu ürün sitede bu arada değişti (sitede şimdi 190 ₺); … Sitenin güncel değeri panele yüklendi: bakıp yeniden
     dene." der; kart güncel değerleri görür. 409 `single_size` eski metniyle (bağlantı kopuk).
   - **400 `field: "body"`** ya da **`"expect"`** (bayrağı duyuran site geri alındı; bugünkü sitenin katı şeması
     bilinmeyen alanı yolsuz bir hatayla bildirir, alan adı `body` olur): istek bir kez `expect`'siz yinelenir ve
     `writesExpect` sonraki çekmeye kadar kapanır (sonraki yazımlar `expect` göndermez).
   - **Zaman aşımı:** istek siteye varmış, site yazmış olabilir: "Siteye ulaşılamadı; değişiklik sitede yapılmış
     olabilir, panelde … Site menüsünde kontrol et; panel siteyi hemen yeniden okuyor." Panel yanıttan sonra
     (`after()`) siteyi okur; site yazdıysa fiyat panele de gelir. Ağ hatası (istek gitmedi) eskisi gibi "Tekrar dene".
   - **500, 502, 504:** site yazdıktan sonra hata vermiş ya da yanıtı yolda kaybolmuş olabilir. Metin eskisi gibi "Tekrar dene", ama panel
     yanıttan sonra siteyi okur; kalıcı iznin işinde sonuç "belirsiz" yazılır. 503'te site yazmadı, yeniden okunmaz.
   - **404:** sitenin JSON `not_found`'u kalem yok demek; gövdesi JSON olmayan 404 uç yok demek ("Sitede panel menü
     ucu yok (laffogato.net güncel değil)").
   - **400 ve `message`** (site kendi kuralıyla reddetti ve nedenini yazdı; ilk örnek LM-S4 alkol kuralı, laffogato
     #327: adında ya da açıklamasında alkollü ürün geçen kalem açılmaz, adı değişmez): panel metni olduğu gibi gösterir,
     ne olmadığını ekler: "Site kabul etmedi: Alkollü ürün menüye eklenemez: uygulama App Store'da 4+ yaş derecesinde.
     ("rakı"); ürün eklenmedi." Bütün yazımlar aynı yolla (fiyat, kalem açma, ad, şube listesi, menüden kaldırma,
     kategori, şube fiyatı; `src/lib/site-menu/push.ts` › `siteRefusalText`). `message`'sız 400 bugünkü alan metniyle.
6. Başarılı fiyat yazımından sonra bildirim hatırlatır: _"Fiyat sitede de değişti. Fiyat listesinin tarihini sitede
   (Ayarlar → Vergi) güncellemeyi unutma; kasadaki (eski kasa) fiyat Fiyatlar › Kasaya işle listesinde."_ Fiyat listesi
   tarihini bağlantı değiştirmez (sitenin kararı); kasanın fiyatı üçüncü bir kopyadır, iki depo da ona ulaşamaz: panel
   değişen fiyatı **Ürünler › Fiyatlar › Kasaya işle** listesine ekler, kasada elle değiştirilince işaretlenir
   ([FIYATLAR.md](FIYATLAR.md)).

### Panel → site yazımı: toplu fiyat değişikliği

**Toplu fiyat değişikliği** ve geri alması (Ürünler › Fiyatlar, [FIYATLAR.md](FIYATLAR.md)) aynı kalem kalem yazımı
kullanır (sitede toplu uç yok): bağlı ürünler site kalemine göre gruplanır, bir kalemin M ve L satırı sırayla gider
(öteki boyu güncelleyen yanıt eski fiyatı geri yazmasın), gruplar dörder dörder; site kapalı görünürse (ağ, zaman
aşımı, kurulmamış bağlantı, imza reddi, 5xx) sıradakiler gönderilmez, 40 saniyeden sonra yeni ürün gönderilmez
(sayfanın ayrı süresi yoktur, docs/DEPLOY.md › Sayfanın süresi). Bağlı olmayanlar tek işlemde, önce danışma kilidi alınarak yazılır.

### Personel: Tükendi / Satışa aç

Dalga 10 §2.1 (`docs/planlar/personel-yetki.md`). Biten ürünü hemen "Tükendi" yapmak gerekir: onay beklenirse
uygulamadan ödenmiş sipariş gelmeye devam eder ve iade gerekir. Bu yüzden onaysızdır; para, fiyat, stok ve kasa
taşımaz, geri alınır, sınırlıdır ve yöneticiye görünür.

- **Nerede:** Siparişler ekranında (`/panel/siparisler`) siparişlerin altındaki **Tükenenler** kartı
  (`#tukenenler`; 22 Kasım 2026'ya kadar Karaoke ekranındaydı: operatör "karaoke sayfasında öyle bir şeye gerek yok"
  dedi, tükenen ürün uygulama siparişinin işi). Site bağlantısı (`KARAOKE_SYNC_SECRET`) yoksa kart çizilmez. Boşken tek satır: "Biten ürün yok." ve
  "Tükendi işaretle". Doluyken yalnız bu kartla kapatılıp kaydı hâlâ geçerli ürünler: ad, altında "M · L · Selin,
  21:40" (dünden kalanda "dün 21:40"), sağda "Satışa aç". Başarılı dokunuştan sonra satırın düğmesi 1,5 sn kapalı.
- **"Tükendi işaretle" penceresi yalnız kapatır.** Açıklaması "Sitede boy boy durum yok: M ve L birlikte kapanır.";
  arama panel ve sitedeki adda, panelin ortak Türkçe harf ve aksan duyarsız eşleşmesiyle ("ice" → Ice Latte, "sut" →
  Sütlü …; ad farklıysa "sitede: …"); satırlar sitenin kategorisine göre. Rozetler: "Satışta"
  (Tükendi düğmesi), "Tükendi · Selin 21:40", "Kapalı · yönetici açar", "Selin tükendi yaptı; sonra sitede değişti ·
  yönetici açar". Kopuk, sitede olmayan, bağlanmamış ve bütün boyları pasif ürün listede yok.
- **Yazım:** her zaman yukarıdaki panel → site yolundan (`pushSaleChange` → imzalı `POST /api/panel/menu`, `actor`
  kişinin adı: sitenin olay kaydında "Panel · Selin"; site kabul edince `applyPushed`). Panelde yalnız `showOnMenu`
  yazılır; fiyat ve "Menüde aktif" hiç yazılmaz. Tükendi ve Satışa aç sitenin **canlı** listesini okur
  (`fetchSiteMenu`). Aynı kalemdeki Tükendi, Satışa aç ve Kapalı tut sırayla koşar (kalem başına danışma kilidi, siteye
  istek de kilit altında; 10 sn'den uzun bekleyen "Az önce değişti" görür): yöneticinin "Kapalı tut"u personelin aynı
  anda verdiği "Satışa aç"tan önce biterse personel açamaz, sonra gelirse ürünü yeniden kapatır.
- **Kayıt** (`integration_state` › `menu_sold_out`): kalem başına kim (`byId`, `by`, `byRole`), ne zaman ve sitenin
  kapattıktan sonraki `updatedAt` damgası (`siteUpdatedAt`); `toggles` kalemin son işlem anı. Kayıt yalnız site bu
  yazımla kapattıysa yazılır: istekten hemen önce canlı listede satışta, yanıtın damgası o andakinden farklı ve isteğin
  başından yeni. Sitenin "değişmedi" yanıtı eski damgayla döner (sahip sitede ya da yönetici ürün kartından birkaç
  saniye önce kapattıysa onunki), o zaman "… zaten tükendi (sitede kapatılmış; yönetici açar)" denir. Kalan pencere
  canlı okuma ile yazım arasındaki gidiş-dönüş kadar; sitenin yanıtı "değişti mi" alanını taşıyınca kapanır (site
  tarafında ayrı iş, `docs/planlar/KALAN-ISLER.md`). Kayıt, kalem sitede kapalıyken ve damgası
  aynıyken geçerlidir: sahibin sitenin panelinden yaptığı her değişiklik kalemi yöneticiye bırakır. Panelin kendi
  fiyat yazımları (fiyat hücresi, ürün kartı, toplu Fiyatlar) kaydı yeni damgaya taşır (`carrySoldOutMarker`).
- **Kim açar:** kayıt geçerliyse her personel (kapatan olmak gerekmez). Yöneticinin ürün kartından, sitenin
  panelinden ya da "Kapalı tut" ile kapattığı ürün personele kilitli: "Bu ürünü yönetici kapattı; satışa yönetici
  açar." Bir boyu pasif ürünü kimse buradan açamaz (açmak o boyu da açardı).
- **Sınırlar (personel):** geçerli kayıtların toplamı en çok 10 (bütün personel birlikte, yöneticininki sayılmaz);
  kişi başına 10 dakikada en çok 20 işlem (İşlem geçmişinden); aynı kalemde iki işlem arasında en az 3 sn.
- **Yönetici:** aynı kartı sınırsız kullanır; "Kapalı tut" ürünü kapalı bırakıp kaydı düşürür (satışa artık yalnız
  yönetici açar); pencerede kayıtsız kapalı ürüne "Satışa aç". Ürün kartında "QR menüde göster"in altında "Personel
  tükendi yaptı · Selin 21:40". Zil (Uyarılar; push yok): "Tükendi: Tiramisu, Cheesecake", "Personel kapattı: Selin
  21:40 · Ali 22:05. …"; bir kayıt 24 saatten eskiyse ya da son bir saatte personel 3 ürün kapattıysa uyarı. Sabah
  e-postası: "Personelin tükendi yaptığı ürünler: Tiramisu (Selin, 2 gündür)". Bugün › "Bugün kafede" (iki rolde):
  "Tükendi: Tiramisu, Cheesecake"; personelin kaydı 16 saatten eskiyse uyarı rengi.
- **Açık kalmış ürün kartı:** reçete kartı açılırken gördüğü "Menüde aktif" ve "QR menüde göster" değerlerini de
  gönderir (`seenActive`, `seenShowOnMenu`); dokunulmayan anahtar yazılmaz, veritabanındaki güncel değerde kalır
  (`keepSeen`), bu arada tükendi yapılan ürün sessizce yeniden açılmaz. Fiyat için aynı kural: `seenPrice` (yukarıda
  Panel → site yazımı › 0).
- **Hatalar** sunucuda kurulur: yöneticide bağlantıyla ilgili nedenlerde (kapalı bağlantı, 400 / 401 / 404 / 409; 409
  `stale` hariç, o "bu arada değişti, yeniden dene" der) metnin sonunda "Yöneticiye haber verin.". Personel kurulum
  ayrıntısını (anahtar adı, imza, sitenin sürümü) görmez (denetim E-64): ağ hatası, zaman aşımı ve 409 `stale` dışındaki
  her nedende, canlı kalemin okunmasında da, "Site bağlantısında sorun var; ürün tükendi yapılmadı. Yöneticiye haber
  verin." (Satışa aç'ta "ürün satışa açılmadı"); yazım zaman aşımına uğradıysa
  personel "Site geç yanıt verdi; değişiklik sitede yapılmış olabilir. Birkaç saniye sonra Tükendi işaretle
  penceresinde ürünün durumuna bakın; değişmediyse yeniden deneyin." görür (Site menüsü ekranı ona kapalı; yönetici
  Site menüsü metnini görür). Site yazdıysa panelde kayıt yoktur: ürün pencerede "Kapalı · yönetici açar" görünür; site yazdı ama panel yazamadıysa "Sitede tükendi oldu ama panele yazılamadı; yöneticiye
  haber verin." Aynı anda iki barista: tek kayıt kalır, ikincisi "… zaten tükendi" görür.
- **Kişisel veri ve tutar:** okuyucu (`src/server/data/menu-status.ts`) ürünlerden yalnız kimlik, ad, boy, bağlantı
  ve "Menüde aktif" okur, sitenin kalemini fiyatsız kopyaya indirir; eylem yalnız ad ve metin döner; zil yalnız
  yöneticiye; e-postada ad ve süre.
- **İşlem geçmişi:** "Tükendi" (Tiramisu (M, L) · laffogato.net, uygulama ve QR menü), "Satışa açıldı", "Tükendi:
  kapalı tutuldu".

### Panel ne zaman çeker

Sitenin pingi (`/api/menu/ping`), Ürünler sayfaları açılınca (liste, kart ve eşleştirme ekranı; son denemeden beş
dakika geçtiyse, sayfa beklemez), günlük iş (`/api/cron/gunluk`, karaoke eşitlemesinin yanında) ve **Siteyle eşitle**.
Çekme tek işlemde ve `pg_advisory_xact_lock(hashtext('menu-sync'))` ile yazar (bağlama ve panelin yazımı da aynı
kilidi alır); uygulanan son listenin ya da panel yazımının site saatinden eski bir liste uygulanmaz (bir panel yazımı
sürerken başlamış çekme onu geri almasın). Site listenin saatini (`now`) kalemleri okuduktan sonra aldığı için bu tek
başına yetmez: panel yazdığı her kalemin sitedeki `updatedAt`'ini bir saat saklar (`pushed`); listede bundan eski kalan
kalemin bağlı satırları o çekmede uygulanmaz, kopyada yazımın hâli kalır, bağlantı kaldırılmaz; sonraki çekme yeni
hâli getirir (`src/lib/site-menu/plan.ts` › `staleItemIds`). Sitenin `now`'ı kalemlerden önce alması sitenin işi
(o yapılınca da bu koruma zarar vermez). Sonuç `integration_state`'te:

| Anahtar | İçerik |
|---------|--------|
| `menu_sync` | `lastPullAt` (son deneme), `lastOkAt` (son başarılı), `lastError`, `lastPingAt`, `lastSiteNow`, `changedRows`, `lastChangedAt` + `lastChanges` (son değişiklikler), `broken` (kopuk bağlantılar), `unlinked` (sitede silindiği için kaldırılanlar, son 20), `itemCount`, `pushed` (panelin son bir saatte yazdığı kalemler: kalem kimliği → sitedeki `updatedAt` ve yazım anı), `writesExpect` (site son çekmede `writes.expect` duyurdu: yazım `expect` taşır), `writesBranchPrice` (site `writes.branchPrice` duyurdu: Fiyatlar şube fiyatı yazımını önerir) |
| `menu_site_items` | Son listenin kopyası (`now`, `at`, `items`): ekranlar siteye gitmeden kalemin adını, fiyatını ve durumunu gösterir |
| `menu_site_branch_prices` | Sitenin şube fiyatı satırları (`now`, `at`, `rows`: `{id, branch, priceMinor\|null, priceMinorL, effectiveFrom, createdAt, appliedAt?}`, eskiden yeniye; 24 Kasım 2026; `home`: site ana şubenin zamanlı satırını işliyor, 28 Aralık 2026). Ana şubenin (Tuzla) satırında `appliedAt` kopyada "fiyatı panelin tabanında" demektir: yazımın, iptalin ve 409'un yanıtı onu değiştirmez; tabanı da getiren çekme koyar, kabul edilen fiyat yazımı kalemin anı gelmiş satırlarını kapatır ([ASILPOS.md](ASILPOS.md) › Ana şubenin planı). Panelin okuması tabandır (Tuzla), satırlar okumanın `branchPrices`'ından; site göndermezse (eski site) kopya olduğu gibi kalır. Şube fiyatı yazımının yanıtı (ve 409 `stale`'i) kalemin o şubedeki satırlarını yeniler; yanıttaki `item` şubenin görünümüdür, `menu_site_items`'a yazılmaz. Ayrıntı [FIYATLAR.md](FIYATLAR.md) › Şube fiyatı |
| `menu_sold_out` | Tükenenler kartının kaydı: `items` (kalem → kim, ne zaman, sitenin damgası) ve `toggles` (kalemin son işlem anı); yukarıda "Personel: Tükendi / Satışa aç" |

Site kaynaklı değişiklikler işlem geçmişine "laffogato.net" adıyla düşer ("Site menüsünden güncellendi", "Site
bağlantısı kaldırıldı", "Site bağlantısı koptu"); bağlama ve kaldırma yöneticinin adıyla. Sitenin değiştirdiği fiyat
(çekme, bağlanan ürünün aldığı fiyat, aynı kalemin öteki boyu) satış fiyatı geçmişine "laffogato.net" kaynağıyla girer
ve kasaya işlenecekler listesine eklenir; yalnız menü durumu değişen satır geçmişe girmez ([FIYATLAR.md](FIYATLAR.md)).

## Kurulum

1. Karaoke bağlantısı kuruluysa ek bir şey gerekmez: menü bağlantısı aynı `KARAOKE_SYNC_SECRET`'ı (iki projede aynı,
   en az 32 karakter) ve `LAFFOGATO_URL`'i (boşsa `https://laffogato.net`) kullanır. Kurulu değilse `docs/KARAOKE.md`
   › Kurulum. Sitede `PANEL_URL` (boşsa `https://ladmin.laffogato.net`) pingin gideceği adrestir.
2. Sitenin menü uçları yayında olmalı (laffogato `src/app/api/panel/menu/route.ts`, `src/lib/panel/menu-ping.ts`).
3. Panel yayınlanınca migration (`0018_site_menu_baglantisi`) build öncesinde kendiliğinden uygulanır.
4. **Ürünler › Site menüsü** → **Siteyle eşitle**: sitenin listesi gelir, öneriler görünür. Önerileri gözden geçirip
   **Önerileri bağla**; kalanları satırdaki **Bağla** ile ya da ürün kartından bağlayın. "Yalnız sitede" sekmesi
   panelde bağlısı olmayan kalemleri gösterir; panelde ürünü yoksa satırdaki **Panelde aç ve bağla** onu sitenin adı,
   fiyatı ve menü durumuyla açar ve bağlar (yukarıda, Eşleştirme).
5. Anahtar yokken ekranlar "kurulmamış" der; bağlı olmayan ürünler ve panelin geri kalanı eskisi gibi çalışır. Bağlı
   kalmış bir ürünün fiyatı ve menü durumu anahtar gelene kadar değiştirilemez (iki yer ayrışmasın; anahtar gelince
   sitenin değeri yeniden geçerli olurdu); bağlantısı kaldırılabilir.

## Güvenlik

- Ping, okuma ve yazma karaoke bağlantısının imzasıyla: `x-laf-timestamp` (unix saniye), `x-laf-signature: v1=<hex>`,
  HMAC-SHA256(zaman, yöntem, yol, sıralı sorgu, gövdenin SHA-256'sı), ±5 dakika, sabit süreli karşılaştırma
  (`src/lib/karaoke/signature.ts`). Menü uçlarının vektörleri `tests/site-menusu.test.ts`'te sabit.
- Ping ucu: anahtar yoksa `503`, gövde 4 KB'tan büyükse `413`, imza yok / yanlış / eskiyse `401` (ayrıntı yok);
  doğruysa hemen `202`, çekme yanıttan sonra (`src/lib/site-menu/ping.ts`). Gövde kalem taşımaz.
- Sitenin yanıtı ayrıca doğrulanır (`src/lib/site-menu/schema.ts`): tanınmayan sürüm, bozuk fiyat / durum ya da iki
  kez geçen kimlik bütün listeyi reddeder (bozuk satırı atlamak onu "silinmiş" gösterip bağlantısını kaldırırdı); ad
  ve kategori kısaltılır, bilinmeyen alanlar atılır.
- Bağlama, kaldırma ve eşitleme eylemleri yöneticinin (`src/server/actions/site-menu.ts`).

## Sorun giderme

| Mesaj | Ne yapılır |
|-------|------------|
| Siteye ulaşılamadı; fiyat değişmedi. Tekrar dene. | İstek siteye gitmedi (ağ) ya da site 5xx verdi; panelde hiçbir şey yazılmadı. Bağlantı istek gittikten sonra koptuysa ya da site 500, 502, 504 verdiyse site yazmış olabilir: panel siteyi yeniden okur. Biraz sonra tekrar deneyin |
| Siteye ulaşılamadı; değişiklik sitede yapılmış olabilir, panelde … | Site 8 saniyede yanıt vermedi: yazmış olabilir. Panel siteyi hemen yeniden okur; birkaç saniye sonra ürün kartına ya da Site menüsü ekranına bakın, değişiklik görünmüyorsa yeniden yapın |
| Bu ürün sitede bu arada değişti (sitede şimdi …) | Site `expect`'i tutmadı (409 `stale`): biri sitede az önce değiştirdi, ping henüz gelmemişti. Panel sitenin değerini aldı; kartta güncel değere bakıp gerekiyorsa yeniden yazın |
| Fiyat bu arada başka bir yerde değişti: şimdi … (kart açıldığında …) | Kart açıkken fiyat sitede, toplu Fiyatlar'da ya da başka bir sekmede değişti ve kartta da değiştirildi: hiçbir şey yazılmadı. Fiyat alanının altındaki "… kalsın" / "… yazılsın" ile seçip yeniden kaydedin |
| Fiyat bu arada başka bir yerde … oldu; yazılmadı. Liste güncellendi, istersen yeniden değiştir. | Ürünler listesindeki fiyat hücresi ya da zam önerisi: liste açıldıktan sonra fiyat başka yerde değişti. Panel listeyi zaten yeniledi, hücre güncel fiyatı gösterir; gerekiyorsa yeniden yazın |
| Fiyat bu sırada değişti (şimdi …); listeyi yenileyip tekrar dene | Toplu Fiyatlar: önizlemeden sonra fiyat başka yerde değişti; listeyi yenileyip önizlemeyi yeniden alın |
| Bu ürünün bağlı olduğu kalem sitede yok; bağlantıyı kaldır ya da yeniden bağla. | Kalem sitede silinmiş (sonraki eşitleme bağlantıyı kendiliğinden kaldırır) ya da kimlik yanlış |
| Site isteği reddetti (imza …) | İki projedeki `KARAOKE_SYNC_SECRET` aynı mı, ikisi de yeniden yayımlandı mı, sunucu saatleri doğru mu? |
| Sitede bağlantı anahtarı (`KARAOKE_SYNC_SECRET`) tanımlı değil ya da sitenin veritabanı okunamadı | Siteye değişkeni ekleyip yeniden yayımlayın; sürüyorsa sitenin günlüğüne bakın |
| Sitede panel menü ucu yok | laffogato.net güncel değil (menü bağlantısı yayımlanmamış); yazımda gövdesi JSON olmayan 404 |
| Bu ürünün site bağlantısı kopuk … | Sitede kalemin L fiyatı silinmiş: bağlantıyı kaldırın ya da ürünü kalemin tek fiyatına (M) bağlayın. Panelin kopyası eskiyse site isteği `409 single_size` ile reddeder, mesaj aynıdır (tekrar denemek işe yaramaz) |
| Site bağlantısı kurulmamış … değiştirilemez | Anahtar yok ama ürün bağlı: anahtarı ekleyin ya da bağlantıyı kaldırın |
| Sitenin menüsü boş geldi; bağlantılar korunuyor | Sitenin menüsü boş döndü (veritabanı?); hiçbir şey uygulanmadı |

"Sitenin son pingi" boş kalıyorsa site panele ulaşamıyor: sitedeki `PANEL_URL` ve anahtarı kontrol edin (ping gelmese
de sayfa açılışı ve günlük iş eşitler).

## Dosyalar

| Dosya | Görev |
|-------|-------|
| `src/lib/site-menu/schema.ts` | Sitenin listesinin ve yazma yanıtının doğrulanması (saf) |
| `src/lib/site-menu/slot.ts` | Yuva ↔ fiyat, TL ↔ kuruş, menü durumu kuralları (saf) |
| `src/lib/site-menu/plan.ts` | `planMenuSync`: çekmenin satır satır planı, kopuk ve kaldırılacak bağlantılar (saf) |
| `src/lib/site-menu/push.ts` | Panel → site gövdesi, gönderilmeden ret, hata metinleri, fiyat hatırlatması (saf) |
| `src/lib/site-menu/names.ts` | Türkçe duyarlı ad anahtarı, eski İngilizce adlar, öneriler, yalnız sitede olanlar (saf) |
| `src/lib/site-menu/ping.ts`, `view.ts` | Pingin imza denetimi; listedeki site işareti (saf) |
| `src/server/site-link.ts` | Karaoke ile ortak: anahtar, sitenin adresi, imzalı istek (8 sn) |
| `src/server/site-menu/sync.ts` | Çekme, uygulama, durum, son listenin kopyası |
| `src/server/site-menu/push.ts` | Panel → site yazımı ve sitenin yanıtının uygulanması |
| `src/server/site-menu/link.ts`, `view.ts` | Bağlama / kaldırma; ekranlar için bağlantılar |
| `src/server/actions/site-menu.ts` | Siteyle eşitle, bağlama penceresinin listesi, bağla, önerileri bağla, kaldır, Yeni ürün'ün "Sitede de satılsın"ı (`createProductOnSite`), ürün kartının "Sitede aç ve bağla"sı (`openExistingOnSite`), sitedeki ad (`renameSiteItem`) |
| `src/lib/site-menu/rename.ts`, `src/server/site-menu/rename.ts` | Sitedeki ad (ürün kartının tek kalemlik yazımı): gövde, ad kuralı, hata metinleri (saf); siteye yazım, kopya ve işlem geçmişi. Toplu araç MK4-c'de kalktı (eşleme listesi ve `planRenames` yerinde, çağıranı yok) |
| `src/lib/site-menu/listed.ts`, `src/server/site-menu/listed.ts` | Kalemin şubeleri (P5): `listed` gövdesi, planı ve metinleri, kalem açmada fazla şube (saf); siteye yazım, kopya ve şube satırları (`writeSiteListed`, `closeExtraBranch`) |
| `src/lib/site-menu/item-writes.ts`, `src/server/site-menu/item-writes.ts`, `src/server/actions/urun-menusu.ts`, `src/app/panel/urunler/[id]/menu-card.tsx` | Ürün kartı › Menüde (P10): menüden kaldır / geri koy (`archived`) ve menü kategorisi (`categoryKey`) gövdesi, planı ve metinleri (saf); siteye yazım ve yanıtın panele geçmesi (`archiveSiteItem`, `moveSiteItemCategory`, `storeAnsweredItem`); eylemler ve kart. Bağsız kalemin kaydı `src/server/menu/sale-items.ts` › `setSaleItemMenuRemoved`, bağlıda ayna `mirrorSiteArchived` |
| `src/lib/site-menu/create.ts`, `src/server/site-menu/create.ts` | "Sitede de satılsın": seçeneğin koşulu, gövde, aynı ad kuralı, metinler (saf); `createOnSite` ve `createSiteProduct` (sitede aç, panelde aç ve bağla) |
| `src/server/actions/products.ts` | `updateProductPrice`, `saveRecipe`: bağlı üründe önce site; görülen değerler |
| `src/lib/prices/seen.ts` | Açık kalmış kartın fiyatı: dokunulmadı / yazılır / çakışma (`seenPriceDecision`) ve metinleri (saf) |
| `src/lib/site-menu/sold-out.ts` | Tükenenler: tahta, kaydın geçerliliği, açma kuralı, tavan, hız sınırı, Bugün / zil / e-posta metinleri (saf) |
| `src/server/site-menu/sold-out-store.ts`, `sold-out-core.ts` | Tükenenler kaydı (satır kilidi, fiyat yazımında taşıma); Tükendi / Satışa aç / Kapalı tut; asistan kartının Geri al'ı yalnız kalem sitede hâlâ kartın bıraktığı hâldeyse yazar (`beklenen`) |
| `src/server/data/menu-status.ts` | Tükenenler kartının fiyatsız okuyucusu, Bugün / zil olgusu, ürün kartının notu |
| `src/server/actions/menu-status.ts` | `setSoldOut` (personel ve yönetici), `holdSoldOut` (yönetici) |
| `src/app/panel/siparisler/sold-out-card.tsx`, `sold-out-search.ts` | Siparişler ekranının Tükenenler kartı ve "Tükendi işaretle" penceresi; pencerenin araması |
| `src/server/prices/*` | Satış fiyatı geçmişi ve kasanın (eski kasa) durumu (`recordPriceChange`; `applyPlan` da çağırır), toplu değişikliğin kalem kalem site yazımı ([FIYATLAR.md](FIYATLAR.md)) |
| `src/app/api/menu/ping/route.ts` | Sitenin pingi |
| `src/app/panel/urunler/site/` | Eşleştirme ekranı (`?sekme=site`: Yalnız sitede) |
| `src/app/panel/urunler/new-product.tsx` | Yeni ürün penceresi ve "Sitede de satılsın" anahtarı |
| `src/app/panel/urunler/[id]/site-menu-card.tsx`, `open-on-site-dialog.tsx` | Ürün kartının Site menüsü kartı; "Sitede aç ve bağla" penceresi |
| `src/app/panel/urunler/site-link-dialog.tsx`, `[id]/site-menu-card.tsx` | Bağlama penceresi, ürün kartındaki Site menüsü |
| `tests/site-menusu.test.ts` | Şemalar, yuvalar, plan, öneriler (sitenin tohumu × panelin tohumu), yazma gövdesi ve `expect`, `writes` bayrağı, hata metinleri, imza vektörleri, ping |
| `tests/fiyat-cakisma.test.ts`, `tests/tukendi-db.test.ts` | Görülen fiyat kuralı; sahte siteyle ve gerçek Postgres'le kart, hücre, `expect`, 409 `stale`, 400 `body` (katı şemalı eski site), zaman aşımı, 5xx, 404 |
