# K5 + P7: Uzaktan › Menü'de fiyat düzenleme ve panelle iki yönlü eşitleme (keşif ve tasarım)

3 Aralık 2026 sabahı. Yalnız okuma: iki depoda dosya, dal, commit değişmedi; canlı sisteme yazılmadı, gizli değer okunmadı.
Kod `origin/main`'den okundu: kasa + Uzaktan (AsilPOS, `lafpos`) `7e16aea`, Asil yönetim paneli (`lafmaliyet`) `27afedc0`
(iki `git fetch` de başka oturumların kilidi yüzünden kısmen hata verdi; yerel `origin/main` işaretleri bunlardı).
Göndermeler `kasa:` (`lafpos`) ve `panel:` (lafmaliyet) önekiyle `dosya:satır`. Sahibin sözü:

> "Uzaktan yönetimde menüye gelince fiyat düzenleme gitmiş, oraya da gelsin; ladmin'de (panelde) değişince orada da, orada değişince ladmin'de de değişsin."

---

## Özet

1. **Fiyat düzenleme "gitmemiş", hiç olmamış.** Uzaktan'da fiyat yalnız kasada açılmış ürünlerde (karaoke, etkinlik gibi, siteden ya da panelden gelmeyenler) değişiyor; panelden ya da siteden gelen ürünlerde baştan beri düğme yok ve kasa da reddediyor. Marina'da "Düzenle" görünmesi, oradaki çayın (Tea) kasada ayrıca açılmış bir ürün olduğunu düşündürüyor (doğrulanması gerek); Tuzla'nın ürünleri siteden geldiği için orada yok.
2. **Gece 01:50'de Uzaktan'ın çayı eski fiyatla (50/75 ₺) göstermesi arıza değildi:** yeni fiyat (75/100 ₺) panelde 05:00'ten geçerli olarak duruyor, kasa da kapalıydı. Eksik olan, Uzaktan'ın "panelde bekleyen" fiyatı hiç göstermemesi.
3. **05:00'te fiyat kendiliğinden geçer:** kasa açıksa tam o saatte, kapalıysa açıldığında panelden yeni fiyatı alır. Ek zamanlayıcı kurmaya gerek yok (kasada zaten var).
4. **Öneri:** fiyatın tek sahibi panel olsun. Uzaktan'dan yapılan değişiklik panele gitsin, panel yazsın (gerekirse siteye de), kasa alsın; ekranda her ürün için "Kasada şu an" ile "Panelde bekleyen (… itibarıyla)" ayrı yazsın, kasa kapalıysa "kasa açılınca uygulanır" desin, geçerlilik "Hemen" ya da "Yarın 05:00" diye açık seçilsin. Yetki: sahip ve yönetici; panelde de kimin yaptığı "Uzaktan'dan, Selin" diye geçmişe düşsün.
5. **İki sınır var, sahibin kararı gerekir:** (a) Tuzla'da (ana şube) fiyat "taban" fiyatıdır; bugün zamanlı yazılamıyor ve Marina'nın kendi fiyatı yoksa Marina'yı da etkiler. İlk sürümde Tuzla yalnız "Hemen", Marina ikisi birden olur. (b) Uzaktan'dan fiyat değiştirebilmek için kişinin panelde de yönetici olması gerekir.

---

## Mevcut durum

### 1. Uzaktan › Menü ekranı: fiyat düzenleyici ne zaman çıkıyor

Menü sekmesi iki karttan oluşur: "Satışta ve tükendi" (`kasa:src/pages/kontrol/MenuSekmesi.tsx:233` altında `MenuDuzeni` kartı çağrılır) ve "Menüyü düzenle" (`kasa:src/pages/kontrol/MenuDuzeni.tsx:194`).

- **Ürün satırındaki fiyat yalnız yazıdır:** `MenuSekmesi.tsx:215` fiyatı "M / L" diye gösterir, satırda yalnız Satışta anahtarı ve "Gizle" düğmesi var (`:223`). Fiyat değiştirme düğmesi bu kartta hiç yok.
- **"Düzenle" ve "Kaldır" yalnız "Yalnız kasada satılanlar" listesinde:** liste `kasaUrunleri(boot)` ile kurulur (`MenuDuzeni.tsx:69`); işlev `kasa:src/pages/kontrol/yardimci.ts:385`, süzgeci `:388`: `!p.extSource && !p.hidden`. Yani **ürünün kaynağı boş olmalı** (kasada elle açılmış). Siteden (`laffogato`) ya da panelden (`panel`) gelen her ürün listeye girmez, dolayısıyla düğmesi de çıkmaz.
- **Neden:** o ürünlerin adı, fiyatı, boyu, KDV'si ve kategorisi kaynağında değişir; kasa sunucusu da `409 synced_field` ile reddeder (`kasa:server/routes/admin.ts:270`). Ekran "nerede düzenlenir" notunu yazar (`kasa:shared/urun-kaynagi.ts:67` ve `:81`, metinler `kasa:src/pages/kontrol/yardimci.ts:678`). Bu kural koddan kasıtlıdır, tek yerde yazılıdır (`kasa:docs/UZAKTAN-YONETIM.md:12`).
- **Hangi commit, ne zaman:** düzenleyici ilk kez `7434b02` (29 Kas 2026, #208, "Telefondan kasa ürününün adı ve fiyatı değiştirilir, ürün satıştan kaldırılır") ile geldi ve **o günden beri yalnız kasa ürünü içindir**. Daha önce (`eafad42`, 22 Kas, #129) hiç fiyat düzenlemesi yoktu. `MenuDuzeni.tsx`'in geçmişinde (#129, #208, #225, #240, #241, #248) fiyat düzenleyicisini kaldıran bir commit **yok**. Yani "gitmiş" bir kaldırma değil; bugünkü davranışın görünür hâli.
- **Ek koşullar (düğme çıksa bile):** `islemNedeni` (`yardimci.ts:102`) şunlarda düğmeyi kapatır: örnek görünüm, "yalnız görür" rolü, kasa özeti hiç gelmemiş ya da eski (`genelNeden`, `:87`), kasada uzaktan yönetim kapalı, kasa sürümü `urun.duzenle`'yi bilmiyor. Rol olarak **yalnız sahip** (`kasa:shared/kontrol.ts:746` ve `:765`: "fiyat hassas işlem"; yönetici reddedilir).
- **Uzaktan'ın menü verisi nereden:** tamamı **kasanın gönderdiği özetten** (açılış verisi `bootstrap.products`; `kasa:server/services/bootstrap.ts:57` ürünün `extSource`, `extId`, `siteMenuId`, `price`, `priceL` alanlarını taşır). Sunucuda ayrı bir menü kaydı yok. Sonuç: **kasa kapalıyken Uzaktan hep kasanın son bildiği fiyatı gösterir**; panelde ne yazılırsa yazılsın değişmez. Kasa 15 sn'de bir (satış varken) ya da 5 dk'da bir (boşta) özet iter; kapalıyken 15 dk'da bir (`kasa:docs/07-UZAKTAN-ERISIM.md` §4).
- **Şube kimliği zaten özette:** `integrations.panel = { adres, sube }` (`kasa:server/services/bootstrap.ts:201`, tip `kasa:shared/types.ts:407`) ve kipi `integrations.menuKipi` (`:186-199`; yalnız `karma`/`panel`'de gelir, `site`'de alan yok).

**Tuzla ve Marina farkı bu yüzden:** kural şubeye değil ürünün kaynağına bakar. Tuzla'nın ürünleri siteden gelir (`extSource = 'laffogato'`), listeye girmez. Marina'da Tea'da "Düzenle / Kaldır" varsa, o ürünün kaynağı boştur (kasada açılmış). Bu bir **çıkarımdır, kanıtlanmadı** (canlı özet okunmadı). Olası nedenler: (a) Marina'nın çayı ModPOS'tan ya da elle açılmış yerel ürün (tohum menüsü `kasa:server/db/seed.ts:97` site kaynaklı açar, ModPOS'ta olup sitede olmayanlar yerel kalır); (b) Marina `karma` kipinde ve çayın panelde site bağı yoksa panel çayı **ayrı bir ürün olarak** açar, ad eşleştirmesi yapmaz (`kasa:server/sync/panel-menu.ts:552-560` ve başlık yorumu "Ürünler adla birleştirilmez"); geçiş raporu bunu "kasada-var / çakışan" diye yakalar. Doğrulama: Uzaktan'da Marina özetinde Tea'nın `extSource` değeri ve panelde Tea'nın "Satıldığı şubeler / site bağı" kartı (Açık soru 1).

### 2. Kasa menüyü nasıl çekiyor (3 Aralık gözleminin zaman çizelgesi)

Üç kaynak kipi (`kasa:server/sync/panel-menu.ts:32-59`): `site` (varsayılan: menü siteden), `karma` (geçiş dönemi: site eşitlemesi sürer, panel yalnız siteye bağlı olmayan kalemleri yönetir), `panel` (her şey panelden). Panel bağlı değilse kasa `site` gibi davranır (`:204`).

| Kip | Fiyatı nereden alır | Ne zaman |
| --- | --- | --- |
| `site` (Tuzla) | sitenin herkese açık menüsü + imzalı panel okuması (`kasa:server/sync/laffogato-menu.ts:196`) | sitenin menü işareti değişince (gün açıkken 1 sn sonra, en az 60 sn arayla; `kasa:server/jobs.ts:336`), 15 dk yoklama, gün açılışı |
| `karma` (Marina) | siteli ürünler siteden (aynısı); sitesiz panel kalemleri panelin menü ucundan (`GET /api/panel/pos/menu`) | aşağıdaki panel tetikleri |
| `panel` | hepsi panelin menü ucundan | aynı |

Panel menü ucunu çeken tetikler (`panel-menu.ts:1121`, belge `kasa:docs/03-ENTEGRASYON.md:2045`): (C) 10 dakikalık bağlantı sorusunun yanıtındaki `menu.isaret` kasanın uyguladığından farklıysa; (A) sitenin sürüm sinyalindeki `panel` işareti değişince; (B) Uzaktan'a özet itmesinin yanıtındaki `menu` işareti yeni olunca (`panelMenuTetik`, `:1191`); ayrıca gün açılınca (`:1128`), kasa yeniden başlayınca (`:1127`) ve **şubenin fiyat anında** (`:1129`). İstekler arası en az 60 sn. **Gün kapalıyken hiçbiri çekmez** (`:1125`; "AGENTS kural 6"); işaret gün kapalıyken değişse de açılınca çekilir.

**Menü işareti (P4)** `"<n>.<p>"`: `n` şubenin yazım sayacı, `p` şubenin **geçmişte kalan** son fiyat anı (`panel:src/lib/menu/pos-menu.ts:154`, okuma `panel:src/server/asilpos/menu.ts:65`). Önemli sonuç: **işaret saat ilerleyince kendiliğinden değişir** (05:00 geçince `p` yeni anı alır); panelin bir şey göndermesi gerekmez. Kasa 10 dk'lık bağlantı sorusunda bunu görür.

**Geleceğe tarihli fiyatı kasa nasıl ele alır:** panelin yanıtında `nextPriceAt` (sıradaki fiyat anı) gelir; kasa `fiyatAni` (`panel-menu.ts:941`, kasanın saatine göre kaymayı düzeltir, +5 sn pay) ile saklar ve:
- gün açıkken ve an 24 saat içindeyse o ana **tek seferlik zamanlayıcı** kurar (`fiyatSayaciKur`, `:1235`; üst sınır `FIYAT_UFKU_MS`, `:72`);
- an 24 saatten uzaksa ya da zamanlayıcı kaçarsa, bağlantı sorusu (10 dk) `fiyat-ani`'ni görür (`:1129`) ya da işaret değişir: en geç ~10 dk gecikme;
- kasa kapalıyken an geçerse **gün açılınca** zorunlu bir çekim yapılır (`:1128`, `kasa:server/jobs.ts:347`); siteli ürünler için aynısı `schedulePriceSync` (`kasa:server/jobs.ts:199`) ve `priceInstant` (`kasa:server/sync/laffogato-menu.ts:259`) ile.

**Cevap (adım 2'nin sorusu): evet.** 05:00'te geçerli olacak fiyat, kasa açıkken kendiliğinden (zamanlayıcı ya da en geç ~10 dk) ve kapalıysa açıldığında uygulanır. Ekstra bir "panel saatinde işareti yeniden gönder" mekanizması gerekmiyor. Marina 0.7.0'ın da bunları içerdiği çıkarımdır: panel menü eşitlemesi #227 (30 Kas) ve tetikler/fiyat sayacı #244 (1 Ara) kasa 0.7.0 (2 Ara) öncesinde birleşti; sürüm etiketiyle ayrıca doğrulanmadı.

**3 Aralık gözleminin açıklaması:**
1. Panel 22:40:49Z'de (01:40 yerel) Marina'nın işaretini Uzaktan'a ve siteye gönderdi (`[asilpos menu-isareti] sube=marina isaret=6.0 site=200 uzaktan=200`; günlük satırı `panel:src/server/asilpos/menu-isareti-tasiyici.ts:223`). `p = 0` demek, Marina için **yürürlükte hiçbir şube fiyatı satırı yok** (yeni satırın anı 05:00, gelecekte; `readMenuDurumu` yalnız anı gelmiş satırlara bakar). Yani Marina şu an tabanda (50/75), 75/100 yarın 05:00'ten.
2. Uzaktan'ın gösterdiği 50/75 hem doğru (05:00'e kadar geçerli fiyat bu) hem de kasa kapalı olduğu için zaten güncellenemezdi.
3. 05:00 sonrası panelin işareti `6.<05:00 anı>` olur; kasa açılınca (gün açılışı ya da yeniden başlama çekimi) 75/100'ü alır, özet itmesiyle Uzaktan ≤ 15 sn içinde gösterir.
Eksik olan tek şey ekranın bekleyen fiyatı göstermemesi.

### 3. Panel tarafı (Asil yönetim paneli)

- **Fiyat sahibi iki katman:** (i) ürünün **taban** fiyatı = ana şubenin (Tuzla, `panel:src/lib/branches.ts` `DEFAULT_BRANCH_ID = "tuzla"`) fiyatı, anında geçerli; yazımı `panel:src/server/prices/write.ts:41` (`writeSalePrice`: siteye bağlıysa **önce siteye** `pushSaleChange` `:49`, site kabul edince panel; geçmişe `product_prices`). (ii) **Şube fiyatı**: ana şube dışındaki şubenin kendi fiyatı, **geçerlilik anıyla** eklenen, silinmeyen satır (`panel:src/lib/prices/branch.ts:10-23`). Ana şubeye şube fiyatı **yazılmaz** (`:25-26`, `branchPriceTargets` `:37`). Siteli kalemde önce siteye (`panel:src/server/prices/branch-write.ts:104` `writeBranchPrice`, site çağrısı `:135`), sitesiz (bağsız) kalemde panel kendi tablosuna (`panel:src/server/menu/sale-items.ts:885` `writePanelBranchPrice`, tablo `panel:src/server/db/schema.ts:553`). İptal yalnız anı gelmemiş satırda (`branch-write.ts:145`).
- **Geçerlilik varsayılanı (neden 05:00):** `defaultEffectiveFrom` = "sonraki iş günü 05:00 İstanbul" (`panel:src/lib/prices/branch.ts:120`); iş günü 05:00'te döner (kasa raporunun 05:00 kuralı), gece 05:00'ten önce iş günü dündür: bu yüzden 3 Aralık 01:50'de varsayılan "bugün 05:00" oldu. Sınırlar: en çok 5 dk geçmiş, en çok 90 gün ileri (`:147` `parseEffectiveLocal`). Formlarda kutu `datetime-local` ve yalnız ipucu metni var ("Varsayılan sonraki iş günü 05:00", `panel:src/app/panel/urunler/fiyatlar/panel-branch-price-dialog.tsx:106`, ayrıca `branch-prices.tsx` `EditDialog:278` ve `bulk-editor.tsx`): **"Hemen" seçeneği ve açık seçim yok**.
- **Menü işareti gönderimi (P4):** her yazım `touchBranchMenu` ile (`panel:src/server/menu/sale-items.ts:71`) şubenin sayacını aynı işlemde artırır ve **yanıttan sonra** (`after`) işareti siteye (siteli şubeyse) ve Uzaktan'a imzalı gönderir (`menuIsaretiniTasi` `menu-isareti-tasiyici.ts:156`, tur `:223`): 1 sn birleştirme, şube başına en az 10 sn arayla, hata yazımı bozmaz, 5 sn zaman aşımı. Siteli şubede siteye `POST /api/panel/menu/mark`, Uzaktan'a `POST /api/uzaktan/menu-isareti` (`panel:src/lib/menu/isaret-tasiyici.ts:54-64`).
- **Panel hangi kasa neyi uyguladı bilir:** kasa menü ucunu çağırırken `uygulanan` işareti ve `kip`'i bildirir; panel `pos_menu_kasa:<şube>` kaydına anıyla yazar (`panel:src/server/asilpos/menu.ts:279` `noteMenuRaporu`).
- **Hobby planı (tasarım günü; 5 Aralık 2026'dan beri Pro, [DEPLOY.md](../DEPLOY.md) § 8):** panel Vercel Hobby'de; `vercel.json` yalnız günde iki cron (`04:30` ve `05:00` UTC); GitHub Actions yedeği günde 4 kez ve "15–20 dk gecikebilir" (`panel:.github/workflows/kontrol-hatirlatma.yml:5`). **Panelde 05:00'ü yakalayan güvenilir bir zamanlayıcı yok.**
- **Rate limit:** panelin sınırlayıcısı bellekte, sunucu örneği başına (`panel:src/server/auth/rate-limit.ts:6`); asıl saatlik sayaç Uzaktan'da (Redis, `kasa:api/_kontrol.ts:552-556`) tutulmalı.

### 4. Bugün var olan imzalı uçlar (panel ↔ kasa/Uzaktan/site)

İmza her yerde aynı: `HMAC-SHA256(anahtar, zaman \n YÖNTEM \n yol \n sıralı sorgu \n sha256(gövde))`, başlıklar `x-laf-timestamp` ve `x-laf-signature: v1=<imza>`, 300 sn kayma (`panel:src/lib/karaoke/signature.ts:26-66`; Uzaktan karşılığı `kasa:api/uzaktan.ts:76-94` `signFor`, `verifyPush`; kasa `kasa:server/lib/signature.ts`). Anahtar adları (değerler okunmadı):

| Yön | Uç | Anahtar (ad) | Not |
| --- | --- | --- | --- |
| kasa → panel | `/api/panel/pos/baglanti`, `/menu`, `/menu/rapor`, `/urunler`, `/devir`, `/gun-fotografi`, `/modpos-gunler`, `/personel`, `/gider-kategorileri` | şubenin AsilPOS kasa anahtarı (`ASILPOS_SYNC_SECRET` ve şube anahtarları) | şube anahtardan tanınır |
| panel → site | `POST /api/panel/menu` (fiyat, şube fiyatı), `POST /api/panel/menu/mark` | `KARAOKE_SYNC_SECRET` (kasada `LAFFOGATO_SYNC_SECRET` ya da `LAFFOGATO_PANEL_SECRET`) | yazım **önce siteye** |
| panel → Uzaktan | `POST /api/uzaktan/menu-isareti` | **`ASILPOS_UZAKTAN_PANEL_SECRET`** (+ `_ONCEKI`) | `kasa:api/_menu-isareti.ts:22-66`; kasa anahtarıyla imzalı istek 403, anahtar yoksa 503, kasaya gitmez |
| Uzaktan → panel | **yok** | — | P7'nin yeni ucu |

**P7 için yeniden kullanılacaklar:** (1) aynı anahtar `ASILPOS_UZAKTAN_PANEL_SECRET` (iki Vercel projesinde zaten tanımlı, 2 Ara 10:58 kurulmuş, okunabilir tür) ters yönde de kullanılır; kasaya gitmez; (2) aynı imza kodu (`verifySignature` panelde, `signFor` Uzaktan'da); (3) `_ONCEKI` ile iki değerli kabul ve "kasa anahtarıyla imzalıysa 403" kalıbı (`_menu-isareti.ts:44-79`); (4) yazım çekirdekleri (`writeSalePrice`, `writeBranchPrice`, `writePanelBranchPrice`) ve menü kilidi; (5) işaret taşıyıcısı kendiliğinden çalışır (yazım `touchBranchMenu` çağırıyor). **Yeni olan tek ortam adı:** Uzaktan Vercel projesinin panelin adresini bilmesi (öneri `ASILPOS_PANEL_URL`; bugün Uzaktan panele hiç istek atmıyor).

### 5. Planda zaten yazılı olan

Bu iş `panel:docs/planlar/kasa-menu-panelden.md` §6 (`:559`, "Uzaktan'ın Menü sekmesi panele yazar") ve §11.1'de **P7** (`:888`) ile **K5** (`:889`) olarak tasarlanmış, "geçişten sonra" sırasında (`panel:KALANLAR.md:364`, `:445`). Kodda ne P7 (`POST /api/asilpos/uzaktan/menu`) ne K5 (`GET/POST /api/kontrol/menu`) var. Bu belge o tasarımı **fiyat için daraltıp** bugünkü koda göre günceller (şube fiyatı, taban, zamanlı fiyat, "Kasada şu an / Panelde bekleyen").

---

## Tasarım

### 1. İlkeler

1. **Panel kaynaklı ve siteli ürünlerde fiyatın tek yazanı panel.** Uzaktan bu ürünler için kasaya komut göndermez; panele yazar. Kasa yalnız alır.
2. **Kasanın yerel düzenlemesi yalnız kaynağı boş (kasada açılmış) ürün içindir** ("kasa" kipi). Bugünkü `urun.duzenle` komutu aynen kalır, hiçbir kasa sözleşmesi bozulmaz.
3. **Kasa kapalıyken de yazılır** (Uzaktan → panel doğrudan); kasa açılınca ya da 05:00'te alır.
4. **Sessiz geri dönüş yok:** panele ulaşılamazsa panel kaynaklı üründe düzenleme kapanır ve nedeni yazılır; kasaya yerel komut gönderilmez (yoksa iki yerde iki fiyat olur).
5. **Tuzla ve Marina aynı kod, aynı metin;** farklı olan yalnız veri ve Tuzla'nın ana şube olmasından gelen sınır (bkz. Tuzla'da zamanlı fiyat).

### 2. Hangi ürün hangi düzenleyici

Karar ürünün kaynağına göre, kasanın özetindeki `extSource`/`siteMenuId`'den:

| Ürün (kasanın özetinde) | Düzenleyici | Yazım yolu | Satırda etiket |
| --- | --- | --- | --- |
| `extSource = 'panel'` (`extId` = panelin satış kalemi) | **Panelden (yeni)** | panel: `writePanelBranchPrice` (Marina tipi) ya da taban (Tuzla) | "Asil yönetim panelinden" |
| `siteMenuId` dolu ya da `extSource = 'laffogato'` | **Panelden (yeni)** | panel → önce site → panel (`writeBranchPrice` / `writeSalePrice`) | "Asil yönetim panelinden (laffogato.net'e de yazılır)" |
| kaynak boş (kasada açılmış) | **Kasada (bugünkü)** `urun.duzenle`, yalnız sahip | kasa yerel; ileride K7 panele bildirir | "Yalnız kasada" (+ `karma`/`panel` kipinde: "Panelde karşılığı yok") |

Böylece `MenuDuzeni`'deki "Yalnız kasada satılanlar" listesi aynı kalır; panelden/siteden gelen ürünlerin **satırına fiyat düzenleme** eklenir (`MenuSekmesi`, ürün satırı). Bu, Tuzla ve Marina'yı aynı yapar: ayrım şubeye değil kaynağa bağlıdır.

### 3. Akış

```
Telefon (Uzaktan, lafpos.laffogato.net)
  │  GET /api/kontrol/menu        (oturum, dükkân başlığı)   →  "Panelde bekleyen" + izin
  │  POST /api/kontrol/menu {op:'fiyat', …}
  ▼
Uzaktan bulutu (rol, e-posta, saatlik sayaç, hedef şube)
  │  POST {PANEL}/api/asilpos/uzaktan/menu   (imzalı: ASILPOS_UZAKTAN_PANEL_SECRET)   [P7]
  ▼
Panel (imza, yönetici e-postası, şube, geçerlilik, stale denetimi, requestId)
  │  siteli kalem: önce site (şube fiyatı / taban) → sonra panel
  │  sitesiz kalem: yalnız panel (şube fiyatı satırı / taban)
  │  menü kilidi, geçmiş ("Uzaktan'dan, kim"), işlem günlüğü, touchBranchMenu (işaret n++)
  ▼
Panel P4 taşıyıcısı → site (mark) + Uzaktan (menu-isareti)     [var]
  ▼
Kasa: işareti öğrenir (A/B/C) → menü ucunu / siteyi çeker → fiyat uygulanır
  ▼
Kasa özet itmesi → Uzaktan "Kasada şu an" güncellenir
```

### 4. P7 ucu: `POST /api/asilpos/uzaktan/menu`

İlk sürümde yalnız iki işlem (`ekle`, `kaldir`, `gorsel` sonraki PR'lar; plan §6.2 ile uyumlu gövde):

```json
{ "v": 1, "op": "oku", "branch": "marina", "actor": { "email": "ornek@ornek.test", "name": "Selin", "role": "sahip" } }
```
`oku` yanıtı: şubenin kalemleri (yalnız **fiyatı değişebilen ve bekleyen satırı olan** kalemler yeterli; liste uzun olmasın), her kalem için `id`, `siteMenuId`, `ad`, `fiyatSimdi {M, L}` (panelin şu an geçerli saydığı, kuruş), `bekleyen: [{ effectiveFrom, M, L, kim }]` (anı gelmemiş satırlar), `can: { fiyat: true | "neden" }`, `isaret` (panelin şu anki `n.p`), `kasa: { uygulanan, kip, at }` (panelin kayıtlı `pos_menu_kasa`'sı).

```json
{ "v": 1, "op": "fiyat", "requestId": "0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c", "branch": "marina",
  "actor": { "email": "ornek@ornek.test", "name": "Selin", "role": "sahip" },
  "item": { "id": "211", "siteMenuId": null },
  "set": { "priceMinor": 7500, "priceMinorL": 10000 },
  "effectiveFrom": "2026-12-04T05:00:00+03:00",
  "seen": { "priceMinor": 5000, "priceMinorL": 7500 } }
```
(Örnek veriler uydurma.) Yanıt: `{ ok, degisti, onceki, sonraki, effectiveFrom, isaret, siteyeYazildi, mesaj }`. `effectiveFrom` yoksa "hemen".

**Sıra** (bulutun `menuIsareti` kalıbı gibi, `kasa:api/_menu-isareti.ts:66-94`): yöntem 405 → anahtar yok/kasa anahtarıyla aynı 503 → gövde 1 KB üstü 413 → imza (panelin anahtarı ya da `_ONCEKI` tutarsa sürer; **kasa anahtarlarından biriyle imzalıysa 403**, gövde okunmaz; hiçbiri değilse 401) → gövde 400 → şube (açık, fiziksel; kasanın bildirdiği panel şubesi) → e-posta ile panelde etkin **yönetici** (`users.role = admin`) yoksa 403 `not_admin` → `requestId` daha önce işlendiyse aynı yanıt → geçerlilik sınırı (≤ 5 dk geçmiş, ≤ 90 gün; `parseEffectiveLocal` mantığı) → **stale denetimi** (aşağıda) → yazım. Hata iletileri Türkçe, ekranda olduğu gibi gösterilebilir: 400, 401, 403, 409 `stale` (güncel değerlerle), 409 `duplicate`, 422 kural (ör. 0 ₺), 429, 502 `site` (siteli kalemde siteye ulaşılamadı: **panelde hiçbir şey yazılmaz**), 503.

**Yazım yolu seçimi** (panelde, kalemin durumuna göre; mevcut çekirdekler yeniden kullanılır):
- Marina tipi (ana şube dışı) + siteli kalem → `writeBranchPrice` (`expectFrom` = `seen`).
- Marina tipi + sitesiz kalem → `writePanelBranchPrice` (aynı işlemde menü kilidiyle).
- **Ana şube (Tuzla)** → taban fiyat: ürünün M ve L satırları için `writeSalePrice`, `source: "uzaktan"`. Geçerlilik yalnız "hemen" (bkz. 5).
- İki boy aynı gövdede (M ve L sırayla; site yanıtı öbür boyu eski fiyatla ezmesin: `docs/FIYATLAR.md` "Site ile birlikte" kuralı).

### 5. Geçerlilik ve geleceğe tarihli fiyat

**Panelde seçim açık olur** ("Hemen" / "Yarın 05:00"); `datetime-local` kutusu ileri kullanım için kalır. "Yarın 05:00" etiketi gerçek saati yazar: gece 01:50'de "Bugün 05:00 (3 Ara)", gündüz "Yarın 05:00 (4 Ara)" (`defaultEffectiveFrom` zaten böyle hesaplıyor, `panel:src/lib/prices/branch.ts:120`). Uzaktan'da aynı iki düğme, aynı etiketler.

**05:00'te kasanın yenilemesi: iki yol karşılaştırması**

| | A) Panel zamanlayıcısı işareti yeniden gönderir | B) Kasa geçerlilik anını bilir, o anda yeniler (**bugün var**) |
| --- | --- | --- |
| Güvenilirlik | Panel Hobby'de: günde 2 cron (Vercel Hobby'de cron saat içinde herhangi bir dakikada çalışabilir; Vercel belgesine göre, burada doğrulanmadı), GitHub yedeği 15–20 dk gecikebilir; 05:00'ü güvenle tutturamaz | Kasa kendi saatiyle ±5 sn; kapalıysa gün açılışında |
| Ek maliyet | Yeni cron/iş, her fiyat anı için ek panel + Uzaktan + Upstash çağrısı | Yok (zamanlayıcı ve işaretin kendiliğinden değişmesi zaten var) |
| Kasa kapalıysa | İşaret gider ama gün kapalı çekmez; fark yok | Gün açılışı çekimi alır |
| Karmaşıklık | Yeni hata kipleri (cron kaçar, çift gönderim) | Mevcut, test edilmiş (`tests/panel-menu-tetik.test.ts`) |

**Öneri: B.** Eklenecek tek şey görünürlük: Uzaktan'ın "Panelde bekleyen" satırı (panel `oku`'su) ve kasa özetine ekleme (aşağıda). Küçük sağlamlaştırma (K5-c): 05:00'te kasa uyguladıktan hemen sonra özet itmesinin gecikmeden gittiğini testle sabitlemek (bekleme ≤ 15 sn hedefi).

**Tuzla'da zamanlı fiyat bugün yok:** ana şubenin fiyatı sitenin kalemidir, site şube fiyatını ana şubeye yazdırmaz (`panel:src/lib/prices/branch.ts:25`, `:37`); taban değişikliği anında geçerli olur. Seçenekler: (1) site tarafına "ana şube için zamanlı taban" eklemek (ayrı site PR'ı; sitenin kuralı değişir); (2) panel kendi zamanlı kaydını tutup anında yazmak (Hobby cron'u 05:00'i tutturamaz; kasa/Uzaktan'a bağlı çözüm de yok). **Öneri:** ilk sürümde Tuzla'da "Yarın 05:00" kapalı, nedeni satırda yazılı ("Ana şubede fiyat hemen geçerli olur"); kalıcı çözüm Açık soru 3'te sahibe sorulur.

### 6. Uzaktan ekranı (K5)

Ürün satırı (siteden ya da panelden gelen), `MenuSekmesi` ürün satırında fiyatın yanında:

```
Tea                         Kasada şu an  M 50 ₺ · L 75 ₺
Espresso Bazlı              Panelde bekleyen  M 75 ₺ · L 100 ₺  (4 Ara 05:00 itibarıyla)
                            Kasa kapalı: açılınca uygulanır              [Fiyat değiştir]
                            Asil yönetim panelinden
```

- **"Kasada şu an":** kasanın özetindeki `price`/`priceL` (bugünkü veri).
- **"Panelde bekleyen (… itibarıyla)":** panelin `oku`'sundan; yalnız anı gelmemiş satır varsa görünür. Kasada henüz alınmamış **"Hemen"** değişiklik için: "Kasaya geçiyor" (en geç ~1,5 dk; kasa kapalıysa "açılınca").
- **Durum cümleleri** (sade): "Kasa açık: 05:00'te kendiliğinden geçer", "Kasa kapalı: açılınca uygulanır" (bulutun `durum.gun === null` ya da son görülme eski), "Kasada uygulandı" (bkz. kasa özeti alanı).
- **Kaynak etiketi:** yukarıdaki tablodaki üç etiket; fare/dokunma ipucu "Fiyat Asil yönetim panelinde değişir; buradan yazdığınız da oraya gider".
- **Fiyat penceresi:** M ve L alanları (tek boylu üründe yalnız bir alan), **Geçerlilik: ( ) Hemen  ( ) Yarın 05:00 (4 Ara)**, "Kaydet". Pencere açılırken önce panelden `oku` ile güncel değer alınır (yeni bir "seen" için); panel ulaşılamazsa düğme kapalı, nedeni yazılı.
- **Kasa özetine ekleme (kasa sözleşmesi, yalnız ekleme):** `KontrolDurumu.menu` (`kasa:shared/kontrol.ts:363`) şu alanları kazanır: `uygulanan` (kasanın uyguladığı son işaret), `cekimAt`, `sube` (panelin şube kimliği; `integrations.panel.sube`'ye bağımlı kalmamak için). Eski kasa göndermez; ekran bu durumda panelin kayıtlı `pos_menu_kasa` bilgisini kullanır (gecikmeli) ve "Kasada uygulandı" yerine "Kasaya geçiyor" demeye devam eder.
- **Geri dönüş:** panel adresi/anahtarı tanımsız ya da eski panel (404) ise panel kaynaklı üründe düzenleme kapalı ("Panele ulaşılamıyor"); yerel ürünler bugünkü komutla çalışır.

### 7. Yetki

- **Uzaktan rolü:** sahip ve yönetici yapar, "yalnız görür" yapamaz (`KALANLAR.md:364` isteği). E-posta olmayan oturum (parola girişi, `ben.eposta` boş, `kasa:api/_kontrol.ts:552`) **fiyat yazamaz** (panelde kim olduğu bilinmez).
- **Panelde:** istek `actor.email` etkin bir panel yöneticisi (`users.role = admin`) değilse 403 `not_admin`; panel bu denetimi her istekte yeniden yapar (Uzaktan'a güvenmez). Ekran bunu `oku`'daki `can.fiyat` ile önceden söyler (düğme kapalı + neden).
- **Tutarsızlık (Açık soru 2):** bugünkü kasa komutu `urun.duzenle` "fiyat hassas işlem" diye **yalnız sahip** (`kasa:shared/kontrol.ts:746`). Yeni yol sahip + yönetici (panelde yönetici olmak şartıyla) olursa aynı ekranda iki kural olur. Öneri: panel yolu sahip + yönetici, yerel yol sahip kalır, ekran nedeni yazar; ya da sahip birini seçer.
- **Hız sınırı:** e-posta başına saatte 60 yazım (bulutta Redis sayacı, `kasa:api/_kontrol.ts:553-556` kalıbı); panelde ek olarak bellek sınırlayıcısı yalnız kaba önlem.

### 8. Değişiklik geçmişi (iki tarafta)

- **Panel:** `product_prices.source` ve `sale_item_branch_prices.source` metin enum'una `uzaktan` eklenir (yalnız TypeScript listesi, veritabanında CHECK yok: `panel:src/server/db/schema.ts:567`, `:609`; göç gerekmez); `PRICE_SOURCE_LABEL`'a "Uzaktan'dan" (`panel:src/lib/prices/history.ts:12-21`). Kim: `changed_by`/`created_by` = "Selin (Uzaktan)". `logActivity(…, "Uzaktan'dan fiyat", "Marina · Tea · 4 Ara 05:00'ten 50/75 → 75/100 ₺")` (`panel:src/server/actions/log.ts:32`). Fiyatlar › Geçmiş ve Şube fiyatları ile ürün kartındaki "Fiyat geçmişi" bunu zaten okur. Siteli kalemde site `actor`'u (kişi adı) kendi geçmişine de yazar.
- **Uzaktan:** bulut yaptığı fiyat işlemini kendi Geçmiş listesine (`kasa:api/_kontrol.ts` `gecmiseYaz`, 100 satır) "Fiyat (panelden): Tea · Marina 75/100 ₺ · 4 Ara 05:00" diye yazar; kim, rol, an ile. Kasa denetim kaydına yazılmaz (kasa komutu değil); kasa fiyatı çekince kendi eşitleme günlüğünde "fiyat" değişikliği olarak görünür.

### 9. Çakışma: iki taraf aynı anda değiştirirse

Seçenekler: **son yazan kazanır** (basit, ama sessizce ezer; telefondaki bir yönetici panelde az önce yapılan değişikliği bilmeden silebilir) ya da **sürüm numarası / görülen değer denetimi**. **Öneri: görülen değer (+ `rev`) denetimi:** Uzaktan penceresi açılırken `oku` ile panelin o ürün için **şubenin geçerlilik anındaki** fiyatını alır (`seen`); yazımda panel aynı hesabı yeniden yapıp tutmuyorsa 409 `stale` ve güncel değerleri döner ("Panelde bu arada değişti: M 60 ₺ · L 80 ₺. Yine de bu fiyatı yazmak ister misiniz?"). Kullanıcı onaylarsa yeni `seen` ile tekrar gönderilir: yani son yazan kazanır ama **bilerek**. Bu, panelin bugünkü `expectFrom` mekanizmasıdır (`panel:src/server/prices/branch-write.ts:50`, `CHANGED_ERROR`), yeni bir sürüm sütunu gerekmez. Panel ve Uzaktan yazımı aynı çekirdekten ve aynı menü kilidinden geçtiği için eşzamanlı iki yazım sıraya girer. `seen` **kasanın** özetinden değil **panelden** gelir (kasa bayat olabilir).

### 10. Tuzla ve Marina: aynı mı?

| Konu | Tuzla (ana şube, `site` kipi) | Marina (`karma`) | Durum |
| --- | --- | --- | --- |
| Hangi ürün hangi düzenleyici | kaynağa göre (2. bölüm) | aynı | **aynı** |
| Ekran düzeni, etiketler, metinler | aynı kod | aynı kod | **aynı** |
| Yetki, geçmiş, çakışma | aynı | aynı | **aynı** |
| Yazılan fiyat | **taban** (anında; Marina'nın kendi fiyatı yoksa onu da etkiler) | **şubenin kendi satırı** (yalnız Marina) | **fark (yapısal)** |
| Zamanlı fiyat ("Yarın 05:00") | ilk sürümde yok | var | **fark (geçici)** |
| Kasanın fiyatı alma yolu | siteden (+ imzalı panel okuması) | siteli ürün siteden, sitesiz ürün panel menü ucundan | iç fark, ekranda görünmez |
| Geçişten sonra (`panel` kipi) | — | aynı yol | aynı |

Tuzla'nın tabanı değişince Marina'nın o ürün için kendi fiyatı yoksa Marina da değişir. Bunu Uzaktan sessizce yapmamalı: onay penceresi etkilenen şubeleri sayar ("Marina'da bu ürünün kendi fiyatı yok; bu değişiklik Marina'da da geçerli olur") ve iki seçenek sunar: "İkisinde de değişsin" / "Marina'nın şimdiki fiyatı sabit kalsın" (Marina için bugünkü fiyatı "hemen" satır olarak yazar). Bu, Açık soru 4'tür.

---

## PR planı

Panel (`lafmaliyet`) ve kasa/Uzaktan (`lafpos`) ayrı PR'lar; her biri ayrı dal, ayrı squash/merge (panelde merge commit, "Tip · Lint · Test · Derleme"; kasada squash, "denetim"). Commit iletisi ve PR açıklaması RiosenBeq kimliğiyle, yapay zekâ izi olmadan. Ek inceleme: canlı fiyat işlediği için `xhigh` (KALANLAR kuralı).

| Sıra | Depo | PR | Sürüm | Göç | İçerik |
| --- | --- | --- | --- | --- | --- |
| 1 | panel | **P7-a** Uzaktan fiyat ucu | 0.19.0 → **0.20.0** (özellik) | **Yok** (`source` enum'u yalnız TypeScript; `requestId` yanıtı `integration_state` ile, 48 saat; kendi tablosu istenirse tek göç `0116_…`, 22:00–03:00 arası birleşmez) | `POST /api/asilpos/uzaktan/menu` (`oku`, `fiyat`), imza + `_ONCEKI`, yönetici e-postası, şube, geçerlilik, `seen`, `requestId`, yazım yolları, geçmiş etiketi "Uzaktan'dan", işlem günlüğü, `docs/ASILPOS.md` ve `docs/planlar/kasa-menu-panelden.md` §6 güncellemesi |
| 2 | panel | **P7-b** Geçerlilik seçimi | 0.20.0 → **0.21.0** | Yok | Üç formda (şube fiyatı, bağsız kalem, toplu) "Hemen / Yarın 05:00" düğmeleri, gerçek saat etiketi; kutu kalır. P7-a ile aynı anda hazırlanabilir, bağımsız |
| 3 | kasa (Uzaktan bulutu) | **K5-a** Bulut vekili ve sözleşme | 0.12.0 → **0.13.0** | Yok (Redis anahtarları) | `GET/POST /api/kontrol/menu`: rol, e-posta, hedef şube/`tumu` 409, saatlik sayaç, panele imzalı çağrı (`ASILPOS_PANEL_URL` yeni ad), sonuçları Geçmiş'e yazma; `shared/kontrol.ts` yalnız ekleme (`menu.uygulanan`, `cekimAt`, `sube`); kasa özetini dolduran kod; belge `docs/07-UZAKTAN-ERISIM.md`, `docs/UZAKTAN-YONETIM.md` |
| 4 | kasa (arayüz) | **K5-b** Menü ekranı | 0.13.0 → **0.14.0** | Yok | Ürün satırında "Kasada şu an", "Panelde bekleyen", durum cümleleri, kaynak etiketi, fiyat penceresi (Hemen / Yarın 05:00), 409 `stale` ve onay iletileri, Tuzla'da "Yarın 05:00" kapalı; yerel ürünler bugünkü komutla; kasa kapalı/eski bulut/eski panel geri dönüşleri; sürüm notu |
| 5 | kasa | **K5-c** Fiyat anı doğrulaması | 0.14.0 → **0.14.1** (düzeltme) ya da K5-b içinde | Yok | 05:00'te kasa uyguladıktan sonra özet itmesinin hemen gittiğini sabitleyen test; gerekirse küçük düzeltme |

Not: `SURUM-NOTLARI.md` satırları (en yeni üstte, teknik ad yok, "Asil yönetim paneli") ve `package.json` + `package-lock.json` ilk iki `version` alanı her PR'da. P7-a tek başına kullanıcıya görünmez ama geçmiş etiketi görünür olduğu için ikinci hane artar.

**Birleştirme/yayın sırası:** P7-a → (P7-b ile paralel) → K5-a (panelde uç canlı olmadan 404 yutulur, ekran "Panele ulaşılamıyor" der) → K5-b → K5-c. Yayında: Uzaktan Vercel projesine `ASILPOS_PANEL_URL` (yalnız adres; sır değil) sahibin ya da yetkili elin girmesiyle; `ASILPOS_UZAKTAN_PANEL_SECRET` iki projede zaten var. Kasa sürümü K5'i beklemez (kasa özet alanı olmadan da çalışır), yalnız "Kasada uygulandı" kesinliği 0.13.0 kasa ister.

**Testler**

- **P7-a:** imza (yok 503, kısa anahtar 503, kasa anahtarıyla aynı değer 503, imzasız 401, **kasa anahtarıyla imzalı 403**, `_ONCEKI` ile geçer, saat kayması 5 dk dışı 401); gövde 400/413; şube kapsamı (etkin fiziksel; online kanal ve bilinmeyen şube reddedilir); `not_admin` 403 (yönetici olmayan, pasif kullanıcı, e-postasız); geçerlilik sınırları (5 dk geçmiş / 90 gün); `seen` tutmuyorsa 409 `stale` ve güncel değerler; `requestId` tekrarı aynı yanıt, ikinci satır yok; "aynı fiyat" `degisti:false`; Marina tipi siteli kalemde önce site (site 502 ise **panelde hiçbir şey yazılmaz**), sitesiz kalemde `writePanelBranchPrice`; ana şubede taban M ve L, "hemen" dışı geçerlilik reddi; her yazımda işaret `n` artar ve taşıyıcı çağrılır; anı gelmemiş satırda `p` yazımla değişmez, anı gelince değişir; geçmişte `source: uzaktan` ve kim; işlem günlüğü; anahtar **kasaya giden hiçbir yanıtta ve kurulum kodunda yok** (mevcut test genişler); `oku` yalnız izinli alanları döner, maliyet/reçete yok.
- **P7-b:** düğme etiketleri (gece 01:50'de "Bugün 05:00", gündüz "Yarın 05:00"), "Hemen" ≤ 5 dk geçmiş kuralı içinde, `datetime-local` hâlâ çalışır, toplu önizleme geçerliliği taşır.
- **K5-a:** izleyici 403, e-postasız (parola) oturum 403, `tumu` 409, kasa özeti eski/kapalıyken panel yolunun yine çalışması (kasa kapalıyken yazılır), saatlik sınır 429, panel 401/403/409/502/503 iletilerinin eşlenmesi, Geçmiş satırı, `menu` özet alanlarının eski kasada yokluğu (`tests/kontrol-sozlesme.test.ts`), **Upstash komut sayısı değişmez** (`tests/uzaktan-kota.test.ts`), anahtar yanıta ve günlüğe sızmaz.
- **K5-b:** kaynağa göre düzenleyici seçimi (panel/siteli/yerel; Tuzla ve Marina aynı), "Kasada şu an" ve "Panelde bekleyen" ayrı, kasa kapalı notu, "Kasaya geçiyor" → "Kasada uygulandı" geçişi, 409 `stale` onay akışı, Tuzla'da "Yarın 05:00" kapalı ve nedeni, taban değişikliğinde etkilenen şube uyarısı, panel yolu yokken (anahtar yok/eski panel/404) bugünkü komutlar, telefon genişliğinde (e2e `e2e/uzaktan.mjs`).
- **K5-c:** `panel-menu-tetik` testlerine fiyat anı + gün kapalı + gün açılışı senaryosu; özet itmesi gecikmesi.
- **Canlı doğrulama (xhigh, sahibin onayıyla):** Marina'da kasa kapalıyken bir ürüne "Yarın 05:00", sonra "Hemen"; panelde Geçmiş'te "Uzaktan'dan, kim"; kasa açılınca fiyat; deneme ürünü eski fiyatına geri. Fiyat fark raporu sıfır (`tests` değil, elle).

---

## Riskler

1. **Kasa kapalıyken yanlış beklenti:** Uzaktan kasanın son bildiğini gösterir; kasa açılmayınca "Hemen" bile geçmez. Cümleler bunu açıkça söylemeli (hepsi tasarımda).
2. **Tuzla tabanı Marina'yı etkiler** (Marina'nın kendi satırı yoksa) ve Tuzla'da zamanlı fiyat yok: iki şube "aynı davranış" kuralının tek yapısal istisnası. Sessiz uygulanırsa Marina'da beklenmedik fiyat değişir.
3. **Yetki tutarsızlığı:** yerel yol yalnız sahip, panel yolu sahip + yönetici (+ panelde yönetici) olursa kullanıcı neden bir ürünü değiştirip diğerini değiştiremediğini sorar.
4. **Marina çayı gibi yerel ürünler:** `karma`/`panel` kipinde kaynağı boş ürünlerin panelde ikizi olabilir (iki "Tea"); fiyatı Uzaktan'da yerel komutla değişir, panelde değişmez. Geçiş raporu (`kasada-var`) bunu çözer; çözülene dek ekranda "Panelde karşılığı yok" uyarısı kalır. Duplicate ürün için K7 (kasadan panele bildirme) bekliyor.
5. **Panel → site arızası:** siteli kalemde site kapalıysa panel yazmaz (doğru), Uzaktan kullanıcısı "tekrar dene" görür; `requestId` ile tekrar güvenli.
6. **Saat kayması:** imza 300 sn; geçerlilik "5 dk geçmiş" payı; kasa ile panel arasındaki saat farkı `fiyatAni` ile düzeltiliyor ama Uzaktan bulutu üçüncü bir saat (yalnız imza, kayma ihtimali düşük).
7. **Vercel süreleri:** site yazımı 8 sn + panel + Uzaktan zinciri tek istekte; Uzaktan'ın işlev süresi ve panelin 60 sn'si yeterli ama toplu değil tek ürün olduğu için sorun beklenmez; Uzaktan işlevine `maxDuration` ayarı doğrulanmalı.
8. **Uyku/maliyet:** `oku` panelin Postgres'ini (boşta uyuyor) Menü sekmesi açılınca uyandırır; önbellek 60 sn ve sekme görünürken en çok 30 sn'de bir.
9. **Gizli değer:** `ASILPOS_UZAKTAN_PANEL_SECRET` kasaya, günlüğe, hata iletisine, yanıta girmemeli (mevcut test kalıbı genişletilir); Uzaktan'ın panel adresi (`ASILPOS_PANEL_URL`) sır değil ama yalnız https kabul edilir.
10. **Bekleyen eski kasa (Marina 0.7.0):** K5-a/b kasa sürümünü beklemez; "Kasada uygulandı" kesinliği 0.13.0 ister, eskide "Kasaya geçiyor" gecikmeli kalır. Kasa güncellemesi gün kapalıyken kurulur.
11. **Aynı ürünün iki yerde düzenlenmesi:** kaynak kuralı yalnız bir düzenleyici gösterir; kaynak geçiş sırasında değişirse (`karma` → `panel`, yeniden etiketleme) ekran özet yenilenince doğru düzenleyiciyi seçer; yarım kalan "yerel komut" kuyrukta bekliyorsa Geçmiş'ten iptal edilir.

---

## Açık sorular

1. **Marina'daki "Tea" gerçekte hangi kaynakta?** Doğrulama: Uzaktan Marina özetinde Tea'nın `extSource`/`siteMenuId` değeri ve panelde Tea'nın "Satıldığı şubeler" ile site bağı. Cevap, bu ürünün hangi düzenleyiciye gideceğini ve "iki Tea" riskini belirler (Mevcut durum 1).
2. **Yetki:** Uzaktan'da fiyatı yalnız sahip mi, sahip + yönetici mi değiştirsin? ("Yönetici"nin panelde de yönetici olması şartı kalır.) Yerel yol da sahip + yönetici olsun mu?
3. **Tuzla'da zamanlı fiyat** ister misiniz? İsterseniz sitede "ana şube için zamanlı taban fiyat" gerekir (ayrı site PR'ı). Yoksa Tuzla'da yalnız "Hemen" kalır.
4. **Tuzla fiyatı değişince Marina'nın kendi fiyatı yoksa ne olsun?** (a) Marina da değişsin (bugünkü panel davranışı, uyarıyla), (b) Marina'nın şimdiki fiyatı otomatik sabitlensin. Öneri (b), ama iş kuralı sahibin.
5. **Panel adresi Uzaktan'a nasıl verilecek?** Yeni ortam adı `ASILPOS_PANEL_URL` (Uzaktan Vercel projesi) uygun mu, ya da panel adresi kasanın özetindeki `integrations.panel.adres`'ten mi alınsın (kasa kapalıyken yok)? Öneri: ortam değişkeni.
6. **Tuzla kasasında panel şube kimliği özette var mı?** `integrations.panel.sube` yalnız panel adresi tanımlıysa gelir (`kasa:server/services/bootstrap.ts:201`); Tuzla kasasında `LAFMALIYET_URL` tanımlı değilse şube kimliği yok. Güvenli yol: kasa özetine `menu.sube` ekleyen K5-a (bu tasarımda var); canlıda doğrulanmadı.
7. **Fiyat geçmişinde "Uzaktan'dan" yazısı** ve işlem günlüğü metinleri onaylı mı (kullanıcıya görünen metinler: "Uzaktan'dan, Selin")?
8. **Önce hangisi:** geçişin ortasında (Marina `karma` → `panel`, Tuzla sonra) P7/K5 sırası KALANLAR'da "geçişten sonra"; sahibin 3 Aralık isteği öne çekiyor. Geçiş denetimlerini bozmayacak sıra için P7-a (yalnız yeni uç, kasaya dokunmaz) hemen, K5-b geçiş sonrasına bırakılabilir mi?
