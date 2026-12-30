# Tasarım: AsilPOS'u e-ticareti olmayan işletmelere ve franchise'a satmak (DS1)

Sahibin sözleri (1 Aralık 2026):

- 09:45: "Bu POS sistemini dışarıya da satacağız; öbür işletmelerin e-ticareti olmayacak; buna göre kurgula."
- 09:50: "Önerdiğin gibi yap; dışarıda satınca kişilere ayrı hesap/şube olacak, ama franchise de olabilir, onu da düşün."
- 13:30: "İleride başka şubelere de satacağım, onlar da e-ticaret olmayacak; o zaman ne olacak?"

Karar (09:50): **bağımsız işletmeye ayrı panel ve ayrı veritabanı** (model A); **franchise L'Affogato'nun panelinde
şube** olabilir, franchise sahibi yalnız kendi şubesini görür, şube siteli de sitesiz de olabilir (model B).

Tasarım belgesidir (1 Aralık 2026); sonradan gelen parçalar satırlarında yazar. Koda bakılarak yazıldı: panel (bu depo) main `65401114` (#256), kasa
(`okanberk-dev/lafpos`) main `2e60c2b` (#245, AsilPOS 0.4.0), site (`okanberk-dev/laffogato`) main `7dc1f3a5` (#324).
"Panel", "kasa" (Uzaktan dahil: aynı depo, `api/` ve `src/pages/kontrol/`), "site" diye anılır; yollar o depoya göredir.
Var olan tasarımın üstüne kurulur: [kasa-menu-panelden.md](kasa-menu-panelden.md) §10 (satılan sitesiz şube, Ş-E8, Ş-E9),
[sube-urunleri.md](sube-urunleri.md) §1, [yonetim-konsolu.md](yonetim-konsolu.md). Sır değeri yoktur; fiyatlar ve
süreler aksi yazmadıkça **tahmindir, ölçülmedi**.

## Özet

- **"Sitesiz şube her yerde çalışır" bugün yarı doğru.** Kurulum siteyi vermiyor (panel #212: `siteBagli`), kasa siteye
  hiç istek atmıyor (`siteLinked()`), açık/kapalı kasanın gün durumu, gün sonu ve raporlar çalışıyor. Ama yeni kurulan
  **her kasa L'Affogato'nun menüsüyle, karaoke odasıyla ve köşkün masa planıyla doğuyor** (kasa `server/db/seed.ts`);
  o ürünler "siteden gelen ürün" sayıldığı için sitesiz kasada **adı ve fiyatı değiştirilemiyor**; masa QR'ı
  `laffogato.net/masa/...` basıyor; fiş başlığı "L'Affogato · Since 1897, Bologna". Tasarımın "kasa doğuştan `panel`
  kipinde" cümlesi de koda geçmedi: panel sitesiz şubeye `karma` ve `panel`'i kapatıyor ("ayrı adımda gelecek").
  İlk iş bu açığı kapatmak (§5, DS-1 ve DS-2). **DS-1 (panel payı) yazıldı:** aşağıda §5 › Durum.
- **Franchise (model B)** var olan panelde şubedir: kurulum, kasa, Uzaktan, gün sonu bugünkü yoldan. Eksik olan
  franchise sahibinin **yalnız kendi şubesini görmesi** (yeni rol ve kapsam, Ş-E8) ve Uzaktan'da şube kapsamlı üyelik.
  Siteli franchise ayrıca sitede şube başına kasa anahtarı ister (bugün bütün kasalar sitede tek anahtarı paylaşıyor).
- **Bağımsız işletme (model A)** aynı kodun ayrı kurulumudur: ayrı Vercel projesi ve Neon veritabanı (panel), ayrı
  Uzaktan projesi ve Redis'i, ortak güncelleme kanalı, **bizim** Merkez'imizde lisans. Önce kodun L'Affogato'ya gömülü
  sabitleri ayrılır: varsayılan şube `tuzla`, sabit `laffogato.net` kanalı, tohumdaki Tuzla/Marina kontrol listeleri,
  56 dosyada "L'Affogato" metni, konsolun sabit alan adı. L'Affogato'nun kurulumu yeni ortam değişkeni almadan bugünkü
  gibi kalır (uyumluluk).
- **Masa QR siparişi** isteyen sitesiz işletmeye siteden bağımsız, panelin barındırdığı QR menü yalnız seçenek olarak
  yazıldı (§4): önce salt menü, sonra kasaya düşen sipariş, ödeme en son.

## 0. Kural: "site yokken de çalışır"

Bundan sonraki her iş (ÜE2 dahil) bu ölçütle yazılır ve incelenir:

1. Site bağı olmayan şubede (panelde `siteBagli(şube)` yanlış, kasada `siteLinked()` yanlış) özellik ya çalışır ya da
   hiç görünmez; "site bağlantısı kurulmadı" diye yarım ekran kalmaz.
2. Ekranda "site", "uygulama", "web", "laffogato" sözü yalnız site bağı olan şubede geçer (Ş-E9 kabul ölçütü,
   [kasa-menu-panelden.md](kasa-menu-panelden.md) §10).
3. L'Affogato'ya özel sabit (şube kimliği, alan adı, marka, menü, karaoke) yeni koda girmez; gerekiyorsa işletme
   profilinden (§3.4) okunur, yoksa bugünkü değer.
4. PR açıklamasında "sitesiz şubede ne olur" tek satırla yazılır.

## 1. Envanter: siteye ve L'Affogato'ya bağlı her şey

Sütunlar: **Siteli** (Tuzla, Marina, siteli franchise), **Sitesiz şube** (bizim panelde, ör. sitesiz franchise ya da
satılan şube), **Ayrı panel** (model A, bağımsız işletme). "Bugün" koddan okunan davranış; "Olmalı" bu tasarımın
önerisi ve PR'ı (§5). ✓ = bugün doğru.

### 1.1 Panel (bu depo)

| # | Ne | Kod yolu | Sitesiz şubede bugün → olmalı | Ayrı panelde bugün → olmalı |
| --- | --- | --- | --- | --- |
| P-1 | Site bağı özelliği (`site`, yalnız göçle) | `src/lib/branch-features.ts` › `siteBagli`, `LOCKED_FEATURES`, `NEW_BRANCH_FEATURES` | ✓ Yeni şube `site`siz doğar; formdan açılmaz | ✓ Aynı; hiçbir şubede `site` yok |
| P-2 | Kasaya site adresi ve anahtarı | `src/lib/asilpos/kurulum.ts` › `kurulumBaglantilari`, `src/server/asilpos/kurulum.ts`, `src/server/asilpos/acilis.ts`, `src/app/api/panel/pos/baglanti/route.ts`, `src/lib/asilpos/baglanti-dagitim.ts` | ✓ Gitmez | ✓ `ASILPOS_SITE_*` tanımsız: hiç gitmez |
| P-3 | Menünün kaynağı (kip) | `src/lib/menu/pos-menu.ts` › `menuKaynagiSecenekleri`, `MENU_KAYNAGI_PANEL_SITESIZ`; `src/server/actions/menu-kaynagi.ts`; `src/lib/branch-settings/groups.ts` (`POS_MENU_GROUP`) | Kip `site` = "Kasa (bugünkü gibi)"; `karma` ve `panel` kapalı → **yeni sitesiz şube `panel` ile doğar; var olan sitesiz şube kasada ürün yoksa rapor şartsız `panel`'e alınır** (DS-1) | Aynı (bütün şubeler sitesiz) |
| P-4 | Ürünler › Site menüsü sekmesi, ürün kartındaki Site menüsü kartı, "Sitede aç ve bağla" | `src/app/panel/urunler/site/`, `src/app/panel/urunler/[id]/`, `src/server/site-menu/*` | Şube seçiliyken de görünüyor (yazım `siteBagli`'yle sunucuda reddedilir: `src/server/site-menu/create.ts`, `listed.ts`) → **şube seçiliyse ve şube sitesizse gizli** (DS-1) | `KARAOKE_SYNC_SECRET` yok: kart "bağlantı kapalı" der → **hiç görünmez** (DS-9: siteyi okuyan ekranlar site anahtarı yoksa menüden düşer) |
| P-5 | Yeni ürün › "Müşteri menüsünde de göster" | `src/app/panel/urunler/` (yeni ürün penceresi), `src/server/site-menu/create.ts` | Sitesiz şube seçilince kutu duruyor, sunucu o şubeyi atıyor → **kutu yalnız siteli şube seçilince** (DS-1) | Kutu hiç yok |
| P-6 | Satışlar › eşleştirme: "Panelde ürün aç (siteden)" ve açıklamadaki site cümlesi | `src/app/panel/satislar/match-info.ts`, `page.tsx`, `sales-client.tsx` | ✓ Yalnız görünümde siteli şube varsa (ÜE2) | ✓ |
| P-7 | Siparişler (uygulama siparişi), garson çağırma, Tükenenler | `src/app/panel/siparisler/`, `src/lib/branch-features.ts` (`siparis`, `garson`) | ✓ Özellik kapalı doğar, ekran "Bu şubede kullanılmıyor" | ✓ Hiçbir şubede açık değil; menüden düşmeli (bugün özellik hiçbir şubede açık değilse ekran boş liste gösteriyor: doğrulanmadı) |
| P-8 | Karaoke (oda, doluluk, hatırlatma e-postası) | `src/app/panel/karaoke/`, `src/lib/karaoke/*`, `src/server/karaoke/*`, `src/server/notify/karaoke-reminder-template.ts` (`VENUE`, "L'Affogato · Tuzla") | ✓ Özellik yalnız bir şubede (Tuzla) | Özellik kapalı: ✓; e-posta şablonu L'Affogato'ya sabit → yalnız `karaoke` açılırsa anlamlı, işletme profilinden (DS-8) |
| P-9 | Online kanal "laffogato.net" (`online`) | `src/lib/branches.ts` › `ONLINE_BRANCH_ID`, `FIXED_BRANCH_IDS`, `DEFAULT_BRANCHES`; 35 dosya `"online"` | Şube değil, etkilemez; franchise sahibine kapalı olmalı (Ş-E8) | **Silinemez sabit kayıt olarak tohumla gelir** → işletme profilinde online kanal yoksa tohumlanmaz ve sabit sayılmaz (DS-9) |
| P-10 | Varsayılan şube `tuzla` | `src/lib/branches.ts` › `DEFAULT_BRANCH_ID`; `src/server/db/schema.ts` (19 tabloda `branch_id DEFAULT 'tuzla'`, Paraşüt hesabı varsayılanı); 43 dosya | Etkilemez | **Kiracının veritabanında `tuzla` satırı olmazsa şube yazmayan her ekleme yabancı anahtardan düşer** → DS-9 (§3.4 seçenekler) |
| P-11 | Tohum: şubeler, kontrol listeleri | `scripts/seed.ts` › `ensureBasics` (`ensureBranchSeed`, `ensureMarinaChecklistSeed`, `ensureTuzlaHourlySeed`, `ensureMarinaPhotoItems`), `src/lib/checklist-seed.ts` | Etkilemez | **Her derlemede Tuzla, Marina, laffogato.net ve onların kontrol listeleri yazılır** → işletme profiline göre (DS-9) |
| P-12 | Site ile karaoke ve menü bağlantısı | `KARAOKE_SYNC_SECRET`, `LAFFOGATO_URL` (`src/server/site-link.ts`), Ayarlar › laffogato.net kartı (`src/app/panel/ayarlar/`) | Panel geneli; şubeyi etkilemez | Tanımsız: kart "kapalı" der → kart gizli (DS-9) |
| P-13 | Online satış ve KDV'si (site satışları) | `src/lib/site-sales/calc.ts` (`SITE_BRANCHES = ["tuzla","marina"]`), `src/server/site-sales/sync.ts`, Gelir-gider'in online satırı, kasa raporu e-postasının "laffogato.net (kasadan geçmez)" bloğu (`src/server/notify/cash-report-template.ts`) | ✓ Şube listesinde yok: satır gelmez | Bağlantı yok: satır boş; başlık ve e-posta bloğu gizli olmalı (DS-9) |
| P-14 | QR menü (panelin kendi menüsü) | `src/app/menu/page.tsx` ("L'Affogato menüsü", `LafMark`), `src/server/data/menu.ts` › `loadPublicMenu` (şubesiz, taban fiyat), yayında değilken `laffogato.net/menu`'ye yönlendirme | Şubeye göre değil → §4 seçeneği | Marka ve yönlendirme L'Affogato'ya sabit → §4 ve DS-8 |
| P-15 | Marka: başlık, manifest, giriş, davet, e-postalar, dışa aktarım, PDF | `src/app/layout.tsx`, `src/app/manifest.ts`, `src/app/giris/`, `src/app/davet/`, `src/app/panel/kullanicilar/access.ts`, `src/server/notify/*-template.ts`, `src/app/api/export/workbook.ts` (`REPORT_TITLE`), `src/server/vardiya/logo.ts`, `src/components/brand.tsx` (`LafMark`); toplam 56 dosyada "L'Affogato" | ✓ Franchise L'Affogato markasıdır; sitesiz satılan şube aynı paneldeyse marka panelin markası kalır | **Hepsi L'Affogato** → işletme profili (DS-8) |
| P-16 | E-posta göndereni ve bağlantılar | `src/server/notify/resend.ts` (`DEFAULT_FROM` "L'Affogato Panel <bildirim@laffogato.net>"), `src/server/notify/digest-template.ts` (`APP_URL` varsayılanı `ladmin.laffogato.net`), `src/lib/email-kit.ts` (`EMAIL_LOGO_URL`) | ✓ | `EMAIL_FROM` ve `APP_URL` ortamdan verilir (bugün de); logo adresi sabit → DS-8 |
| P-17 | Yönetim konsolunun alan adı | `src/lib/yonetim-host.ts` (`YONETIM_HOSTLARI` sabit; proxy eşleştiricisi sabit olmak zorunda), `PANEL_VARSAYILAN` | ✓ | **Konsol yalnız `yonetim.laffogato.net`'te çalışır** → konsol adı derleme anında ortamdan (DS-9; Next'in proxy kuralı doğrulanacak) |
| P-18 | Asıl yönetici | `src/lib/asil-yonetici.ts` (`LADMIN_ANA_ADMIN`, varsayılan bizim adresimiz) | ✓ | Kiracının asıl yöneticisi kim? → §3.2 (öneri: kurulumda kiracının adresi; bizim destek hesabımız ayrı, salt okunur değil, kayıtlı) |
| P-19 | Paraşüt | `src/lib/parasut/accounts.ts` (hesap = şube), `src/server/parasut/*`, `araci.ts` (siteye belirteç verir) | ✓ Şubenin kendi Paraşüt hesabı olabilir | Kiracının kendi hesabı; OAuth uygulaması bizimki mi kiracınınki mi → doğrulanmadı (§7) |
| P-20 | Fotoğraftan okuma ve asistan (Anthropic) | `ANTHROPIC_API_KEY`, `src/server/ai/assistant/` | ✓ | Kiracı başına maliyet; anahtar bizim (lisansa dahil) ya da kapalı (§3.2) |
| P-21 | Zamanlanmış işler | `vercel.json` (`/api/cron/parasut`, `/api/cron/gunluk`), GitHub Actions saatlik kontrol listesi (`CRON_SECRET`) | ✓ | Vercel işleri projeyle gelir; Actions işi tek adrese gider → kiracı için Vercel işine taşınır ya da Actions'a kiracı listesi (DS-10) |
| P-22 | Komisyon, yemek kartı, platformlar | `src/lib/commission/`, `src/lib/branch-features.ts` (`yemek_karti`) | ✓ Genel (Türkiye'deki kartlar) | ✓ |
| P-23 | Yazarkasa Z'si, Beko etiketi | `src/lib/okc-z.ts`, `docs/YAZARKASA-Z.md`, TK1 (Tuzla'nın Beko'su) | ✓ Kasanın ayarına göre | ✓ |
| P-24 | Şube seçimi çerezi ve parametresi | `BRANCH_COOKIE = "laf_sube"`, `BRANCH_PARAM = "sube"` | ✓ İç ad, görünmez | ✓ İç ad kalır (değiştirmek oturumları düşürür) |

### 1.2 Kasa (AsilPOS)

| # | Ne | Kod yolu | Sitesiz şubede bugün → olmalı | Ayrı panelde bugün → olmalı |
| --- | --- | --- | --- | --- |
| K-1 | Site bağı | `server/sync/laffogato-link.ts` › `siteLinked()` (`LAFFOGATO_URL` .env'de yazılıysa), `server/env-config.ts` | ✓ Siteye hiç istek yok: menü yoklaması, sipariş, Tükendi, karaoke, görsel | ✓ |
| K-2 | **Kurulum tohumu: L'Affogato menüsü** | `server/db/seed.ts` › `seedIfEmpty` (`server/db/menu-snapshot.json`, `applyMenu`), seçenek grupları (şeker, bardak), "Yenilebilir bardak" | **Menü L'Affogato'nun ürünleriyle doğar; ürünler `extSource = 'laffogato'` olduğu için kasada ve Uzaktan'da adı ve fiyatı değişmez** (`server/sync/panel-menu.ts` › `kasadaDuzenlenir`, `server/routes/admin.ts`) → sitesiz kurulumda menü boş doğar, menü panelden gelir (DS-2) | Aynı → boş menü ya da işletme profilinin örnek menüsü (DS-2) |
| K-3 | Kurulum tohumu: köşkün masa planı ve karaoke | `server/db/seed.ts` (Salon / Bahçe / Üst kat / Karaoke bölümleri, 25 masa, "Karaoke odası" saatlik 1.000 ₺, "Karaoke ve etkinlik" kategorisi) | Köşkün planı ve karaoke ürünleri gelir → tek "Salon" bölümü ve birkaç masa; karaoke yalnız şubede `karaoke` açıksa (DS-2) | Aynı |
| K-4 | Kurulum tohumu: ödeme türleri | `server/db/seed.ts` (Nakit, Kart, Pluxee, Multinet, Edenred, Setcard, Metropol, Havale, Açık hesap) | ✓ Genel | ✓ |
| K-5 | İşletme adı, adresi, fiş başlığı ve altı | `server/lib/settings.ts` › `PUBLIC_DEFAULTS` (`businessName` "L'Affogato", `businessAddress` "Tuzla, İstanbul", `receiptHeader` "L'Affogato · Since 1897, Bologna", `receiptFooter` "... laffogato.net"); `src/lib/publicInfo.ts`, `src/pages/LoginPage.tsx` | Franchise için doğru; satılan şubede yanlış → kurulum kodu şubenin ve işletmenin adını verir, fiş altında site adresi yalnız siteli şubede (DS-2) | **Yanlış** → işletme profili kurulum koduyla gelir (DS-8) |
| K-6 | Marka işareti | `src/components/LafMark.tsx` (kasa kabuğu, giriş, müşteri ekranı, teslim panosu, yardım, açılış: `AppShell.tsx` "L'Affogato · AsilPOS", `CustomerDisplayView.tsx`, `PickupBoardPage.tsx`) | Franchise ✓ | AsilPOS işareti ya da işletmenin adı (DS-8) |
| K-7 | Siparişler › Online sekmesi | `src/pages/OrdersPage.tsx` (sekme her zaman; site yoksa "Site bağlantısı kurulmadığı için uygulama ve web siparişleri buraya düşmüyor" ve "Bağlantıyı kur") | **Görünüyor** → site bağı yoksa sekme ve not yok (DS-2) | Aynı |
| K-8 | Masa QR'ı | `shared/table-qr.ts` (`TABLE_URL_BASE = 'https://laffogato.net/masa/'`), `src/pages/admin/FloorAdmin.tsx` ("Eksik QR'ları üret", masa kartları) | **QR üretiliyor ve L'Affogato'nun sitesine gidiyor** → site bağı yoksa QR düğmeleri yok; §4 seçeneği gelirse onun adresi (DS-2, DS-13) | Aynı |
| K-9 | Yönetim › Entegrasyon: "Site · menü", "Site · online siparişler ve Tükendi" kartları | `src/pages/admin/IntegrationAdmin.tsx` | Kart "bağlı değil" durumunda görünüyor → site bağı yoksa kart yok (DS-2) | Aynı |
| K-10 | Menü yönetimi: site ürünü notları, "siteden gelir" metinleri | `src/pages/admin/MenuAdmin.tsx` (`boot.integrations.laffogatoUrl`), `shared/urun-kaynagi.ts` | Site ürünü yoksa (K-2 çözülünce) metin çıkmaz; kontrol: e2e taraması (Ş-E9 ölçütü) | Aynı |
| K-11 | Ürün görseli | `server/services/media.ts` (yalnız `siteLinked()` ve sitenin kökü), `src/pages/order/ProductPanel.tsx` (`productImages && laffogatoUrl`) | Görsel yok → panelin deposundan (`imageBase`, K6/P8 kasa-menu-panelden §6.3) | Aynı |
| K-12 | Karaoke rezervasyonu (site) | `server/sync/laffogato-karaoke.ts`, `src/pages/order/RoomBox.tsx`, `src/pages/FloorPage.tsx` (`siteKaraoke`) | ✓ Site yoksa `kapali`, oda yerel sayaçla çalışır | ✓ |
| K-13 | Damga kartı (sadakat) | `server/sync/laffogato-link.ts` › `localStampsOn` (yalnız site yokken) | ✓ Yerel damga açılabilir | ✓ |
| K-14 | Menü yoklaması, "Menüyü yenile", ana şube Tükendi notu | `server/jobs.ts`, `server/sync/menu-yenile.ts`, `server/services/bootstrap.ts` › `menuAlanlari` (`anaSube` yalnız site bağlıyken) | ✓ `panel` kipinde menü panelden | ✓ |
| K-15 | Panel menü eşitlemesi ve kip | `server/sync/panel-menu.ts` (`kipOf`, `Panele geç` yalnız `karma`dan ve raporla), `shared/panel-menu.ts` | Kip `site` kalıyor → **kurulum kodu `panel` kipini verir; site ürünü olmayan kasada `panel`'e geçiş raporsuz** (DS-2) | Aynı |
| K-16 | Seçenek profili (süt, şurup, shot) | `server/sync/option-profile.ts` (L'Affogato menüsüne özgü) | ✓ Yalnız site ürününe uygulanır | ✓ |
| K-17 | Panel adresi varsayılanı | `shared/baglanti.ts` › `VARSAYILAN_PANEL_ADRESI = 'https://ladmin.laffogato.net'` (kurulum kodu yokken kasa açılışı buraya gider; konsol adresi reddi `KONSOL_ADRESI`) | ✓ Bizim panel | **Kurulum kodsuz kasa L'Affogato'nun paneline gider** → kurucu her zaman kodla gelir; varsayılan ad işletme profilinde (DS-10) |
| K-18 | Güncelleme kanalı | `scripts/kasa/windows/kurulum/guncelle.mjs` (`MANIFEST_URLS` lafpos.laffogato.net ve Vercel adresi), `web-kurucu.mjs`, `kanal.mjs` | ✓ Ortak | Ortak kanal kullanılır (§3.5); alan adı L'Affogato altında: sahibin kararı (§7) |
| K-19 | Uzaktan ve Merkez adresi | `server/env-config.ts` (`ASILPOS_CLOUD_URL`, `ASILPOS_MERKEZ_URL` yoksa `CLOUD_URL`), `server/sync/merkez.ts` | ✓ Bizim Uzaktan | Uzaktan kiracının, Merkez **bizim** (lisans bizde kalsın): `MERKEZ_URL` ayrı verilir (DS-11) |
| K-20 | Gün sonu ve fiş türü | `src/pages/cash/DayCloseFlow.tsx` (`deviceOf`: Token → Beko, Pavo), `shared/gun-fotografi.ts` (`pavo`, `beko`, `genel`) | ✓ Kasanın yazarkasa ayarına göre (şube adına değil) | ✓ |
| K-21 | Yazarkasa sürücüleri | `server/okc/providers/` (Pavo, TokenX, Token kablo; `hugin` türü tanımlı, sürücüsü yok), `server/lib/settings.ts` (`okcProvider: 'kapali'`) | ✓ Desteklenmeyen markada `kapali`: satış kasada, mali fiş cihazda elle | ✓ |
| K-22 | Bildirim başlığı ("L'Affogato Marina") | `server/sync/bildirim.ts`, `src/pages/cash/ZView.tsx` (işletme adı + şube) | ✓ İşletme adından | ✓ K-5 çözülünce |
| K-23 | Teslimat simülatörü adresleri | `server/delivery/simulator.ts` ("Tuzla") | Yalnız deneme; etkisiz | Etkisiz |
| K-24 | Demo ve demo özeti | `api/demo-ozet.json`, `server/db/seed.ts` (`demo` → `branchId: 'marina'`) | Etkisiz | Etkisiz (satış demosu için işletme profilsiz kalabilir) |

### 1.3 AsilPOS Uzaktan (kasa deposu, `api/` ve `src/pages/kontrol/`)

| # | Ne | Kod yolu | Sitesiz şubede bugün → olmalı | Ayrı panelde bugün → olmalı |
| --- | --- | --- | --- | --- |
| U-1 | Tek kafe, tek sahip | `api/uzaktan.ts` (`ASILPOS_CLOUD_SECRET`, `ASILPOS_UZAKTAN_PAROLA`, Redis öneki `REDIS_ONEKI`), `api/_kafe.ts` (şube anahtarı `ASILPOS_CLOUD_SECRET_<ŞUBE>`) | ✓ Şube kendi anahtarıyla ayrılabilir (kaynakları öbür kasaya kapalı) | Kiracı başına ayrı Uzaktan projesi ve Redis (§3.1, A1) |
| U-2 | Üye ve davet | `api/_kontrol.ts` › `UyeKaydi` (rol ve şube kapsamı var; tasarım günü kapsam yoktu) | ✓ Üyeye şube kapsamı geldi (DS-6'nın bu parçası) | Kiracının kendi Uzaktan'ı: bütün şubeler zaten onun ✓ |
| U-3 | Merkez: dükkânlar, lisans, güncelleme gönderme | `api/_merkez.ts`, `shared/lisans.ts` (14 gün deneme, aktif/pasif, 7 gün uyarı, çevrimdışı kasa durmaz) | ✓ | Merkez kiracının Uzaktan'ında olursa lisansı kiracı yönetir → Merkez bizimkinde, kiracı anahtarıyla kayıt (DS-11) |
| U-4 | Menü sekmesi metinleri | `src/pages/kontrol/MenuDuzeni.tsx` ("Uygulamada ve webde görünmeyen, kasada açılmış ürünler", "Yalnız bu kasada satılır; uygulamada ve webde görünmez", "Kasada yalnız siteden gelen ürünler var"), `src/pages/kontrol/MenuSekmesi.tsx` ("Sitede satışta değil", ana şube notu), `src/pages/kontrol/yardimci.ts` | **Site sözü geçiyor** → kasanın özeti site bağını söyler, metin ona göre (DS-2) | Aynı |
| U-5 | Uzaktan'dan görsel | `shared/kontrol.ts` (`urun.gorsel` yalnız `https://laffogato.net/...`) | Görsel verilemez → panelin deposu (K6, Ş-E10) | Aynı |
| U-6 | Platform aktarıcıları (Yemeksepeti, Getir) | `api/uzaktan.ts` (`YEMEKSEPETI_<ŞUBE>_REMOTE_ID`, `GETIR_<ŞUBE>_RESTAURANT_ID`) | ✓ Şube başına | Kiracının Uzaktan'ında; entegratör hesabı kimin (§7) |
| U-7 | Alan adı | `lafpos.laffogato.net` (`shared/eski-adlar.ts` › `ALAN_ADI`) | ✓ | Kiracı müşteriye bu adı görmez ama sahibi görür; ayrı alan adı sahibin kararı (§7) |
| U-8 | Şubenin gün durumu | `shared/gun-durumu.ts` (UZ2), `src/pages/patron/TumuPaneli.tsx` | ✓ Açık/kapalı = gün açık mı | ✓ |

### 1.4 Site (laffogato.net)

| # | Ne | Kod yolu | Sitesiz şubede | Siteli franchise'da | Ayrı panelde |
| --- | --- | --- | --- | --- | --- |
| S-1 | Bilinen şubeler | `src/lib/panel/branches.ts` (`HOME_BRANCH = "tuzla"`, `SITE_BRANCHES` varsayılanı `tuzla,marina`, `BRANCH_LABELS`) | Site o şubeyi hiç bilmez ✓ | `SITE_BRANCHES`'a eklenir; etiketi `branchLabel` üretir | Site yok |
| S-2 | Kasa anahtarı ve şube listesi | `src/lib/panel/branches.ts` › `callerBranches` (bütün kasalar **tek** anahtar; anahtarın şubeleri ortam değişkeninde, varsayılan `marina`) | Anahtar gitmez ✓ | **Franchise kasası Tuzla ve Marina'nın siparişini okuyabilir** → şube başına kasa anahtarı (DS-7) | — |
| S-3 | Şube başına elle Açık/Kapalı (#324) | `src/lib/mobile/venue.ts`, `src/app/admin/mobil/canli-durum/` | Yok; açık/kapalı kasanın günü ✓ | Sitedeki anahtar + kasanın günü | — |
| S-4 | Uygulama şubeleri ve masanın şubesi (#323) | `/api/mobile/v1/bootstrap` (`branches`), `tables/{code}.branch` | Listede yok ✓ | `SITE_BRANCHES`'tan gelir | — |
| S-5 | Menüde şube üyeliği (`listed`, #314) | sitenin panel menü uçları, panel `src/server/site-menu/listed.ts` | ✓ Panel sitesiz şubeyi reddeder | Panelden "Müşteri menüsünde de göster" | — |
| S-6 | Karaoke | `KARAOKE_BRANCH = HOME_BRANCH` | Yok ✓ | Yok (tek oda) | — |
| S-7 | Masa sayfası | `src/app/masa/[code]/page.tsx` | QR'ı yok (K-8 düzelince) | Şubenin saatleriyle (#320) | — |

### 1.5 Ortam değişkenleri (ayrı panelde neler verilir)

| Proje | Kiracıda verilir | Kiracıda verilmez |
| --- | --- | --- |
| Panel | `DATABASE_URL` (+ havuzsuz), `AUTH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `LADMIN_ANA_ADMIN`, `APP_URL`, `YONETIM_URL`, `CRON_SECRET`, `ASILPOS_SYNC_SECRET`, `ASILPOS_CLOUD_URL`, `ASILPOS_CLOUD_SECRET`, `EMAIL_FROM`, `RESEND_API_KEY` (bizim hesap, kiracının doğrulanmış alan adı ya da bizim alan adımız), isteğe bağlı `ANTHROPIC_API_KEY`, `PARASUT_*`, `BLOB_*` | `KARAOKE_SYNC_SECRET`, `LAFFOGATO_URL`, `ASILPOS_SITE_URL`, `ASILPOS_SITE_SECRET`, `MODPOS_*`, `SEED_ON_EMPTY` |
| Uzaktan | `ASILPOS_CLOUD_SECRET`, `ASILPOS_UZAKTAN_PAROLA`, Redis (`KV_REST_API_*` ya da `UPSTASH_REDIS_REST_*`), isteğe bağlı platform anahtarları | Bizim Merkez'in yönetim oturumu (lisans bizde) |
| Kasa (`ayarlar.env`, kurulum kodu yazar) | Panel çifti, Uzaktan çifti, `ASILPOS_MERKEZ_URL` (bizim Merkez; **bugün yazılamaz**, aşağıdaki not) | `LAFFOGATO_URL`, `LAFFOGATO_SYNC_SECRET` |

**`ASILPOS_MERKEZ_URL` bugün kurulumla gelmez.** Kasa kurulum yanıtından yalnız `KURULUM_ANAHTARLARI` beyaz listesindeki
anahtarları yazar (`server/sync/kurulum-kodu.ts`: `LAFMALIYET_*`, `ASILPOS_CLOUD_*`, `LAFFOGATO_*`); panelin
`kurulumBaglantilari`'sı (`src/lib/asilpos/kurulum.ts`) da `MERKEZ_URL` göndermez. `MERKEZ_URL` yoksa kasa
`server/env-config.ts`'te Merkez adresini `CLOUD_URL`'den alır; kiracı kasası böylece kiracının kendi Uzaktan'ına kaydolur
ve lisansı kiracı yönetir (A1'in tersi). İki uç DS-10 ve DS-11'de genişler; eski kasa bu anahtarı yok sayar, bu yüzden
kiracı kasası en az DS-11'li kasa sürümüyle kurulur.

Kural (KALANLAR §2): yeni değişkenler Vercel'e "sensitive" eklenmez, değerler hiçbir dosyaya ve günlüğe yazılmaz;
kurulum betiği değer üretir ve doğrudan Vercel'e verir, ekrana yalnız "var" yazar.

## 2. Sitesiz şubenin yaşam döngüsü

Sitesiz şube = bizim panelde site bağı olmayan şube (satılan şube ya da sitesiz franchise). Model A'daki her şube de
böyledir; tek fark kurulumun kiracının panelinde ve konsolunda yapılmasıdır.

| Aşama | Bugün (kod) | Hedef (bu tasarım) | PR |
| --- | --- | --- | --- |
| 1. Şubeyi açmak | Yönetim konsolu › Şubeler ve kasalar › Şube ekle; özellikler yalnız `yemek_karti`, `site` kapalı (`NEW_BRANCH_FEATURES`); kasa programı AsilPOS | Aynı; şubenin "menünün kaynağı" `panel` yazılır | DS-1 |
| 2. Kasa anahtarı ve kurulum | Konsol › "Bilgisayara kur": şubenin kasa anahtarı, kurulum kodu, indirme bağlantısı `/asilpos/indir/<kod>`; kurulum koduna panel çifti ve Uzaktan çifti girer, site çifti girmez (`kurulumBaglantilari`) | Kurulum koduna `site: false` ve kip `panel` bilgisi de girer (yalnız ekleme; eski kasa yok sayar) | DS-1, DS-2 |
| 3. Kasanın ilk açılışı | Kasa açılışı uçları (giriş, bağla, teslim), ilk personel (patron PIN'i), deneme modu ve eğitim yazarkasası; **tohum L'Affogato menüsü, köşk planı ve karaoke** | Boş menü, tek "Salon", karaoke yok; işletme ve şube adı kurulum kodundan | DS-2 |
| 4. Uzaktan dükkân kaydı | Kasa internete çıkınca Merkez'e kaydolur ("Onay bekliyor", 14 gün deneme); sahip Merkez'de onaylar, şube kodunu verir; dükkân kanıtıyla şubeye bağlanır (`api/_kafe.ts`); franchise ise şubeye kendi Uzaktan anahtarı verilir (`ASILPOS_CLOUD_SECRET_<ŞUBE>`) | Aynı; şube anahtarı kurulumda varsayılan (franchise için zorunlu) | DS-6 |
| 5. Menü | Kasada (Yönetim › Menü) ya da Uzaktan › Menü'den kasa ürünü; panelden gelmez (kip `site`) | **Panel tek kayıt:** Ürünler › yeni ürün, "Hangi şubede satılacak", şube fiyatı → kasa menü ucundan alır (`GET /api/panel/pos/menu`; satışta ≤ 1 dk, boşta ≤ 5 dk). Uzaktan'dan eklenen panele yazar (P7, K5), kasada eklenen panele bildirilir (P9, K7) | DS-1, DS-2; kasa-menu-panelden P7–K7 |
| 6. Tükendi | Kasada; Uzaktan'dan `urun.satis` komutu | Aynı (KM-10: menü ucu taşımaz). Site yok, uygulamaya gitmez | — |
| 7. Açık / kapalı | Kasanın gün durumu: gün açık mı, son sipariş, son gün sonu (UZ2); lisans kapalıysa yeni satış durur | Aynı. Sitedeki şube anahtarı (#324) yalnız siteli şubede anlamlı; sitesiz şubede hiçbir yerde görünmez | — |
| 8. Gün sonu | Kasa günü kapatır → `POST /api/pos/gun` (şubenin anahtarıyla) → Kasa raporu, Satışlar, ürün eşleştirme; gün sonu fotoğrafı (GF1) | Aynı | — |
| 9. Yazarkasa | Pavo (tümleşik, gün sonu kendiliğinden), Beko (Token kablo ya da TokenX; Z cihazda, fotoğrafı panele), desteklenmeyen marka: `kapali` (mali fiş cihazda elle; panelde Z elle) | Aynı; Hugin gibi yeni marka ayrı iş | — |
| 10. Raporlar | Panel: Kasa raporu, Satışlar, Gelir-gider (şube kırılımı), Raporlar; Uzaktan: Tümü, gün raporları, CSV; kasa: raporlar ve Z | Aynı; franchise sahibi yalnız kendi şubesi (Ş-E8) | DS-4 |
| 11. Güncelleme | Ortak kanal; Merkez'de dükkânın modu "otomatik" ya da "ben gönderince"; yalnız gün kapalıyken | Halkalar: önce L'Affogato, sonra öbürleri (§3.5) | DS-12 |
| 12. Lisans | Merkez'de kurulum başına: deneme, aktif (bitişli ya da süresiz), pasif; çevrimdışı kasa durmaz | Aynı; model A'da Merkez bizim | DS-11 |
| 13. Kapatma | Konsol: "Kasayı serbest bırak", şubeyi kapat; kasa anahtarını sil | Aynı; model A'da veri iadesi (§3.3) | — |

**Sahibin 13:30 sorusunun kısa yanıtı:** başka şubelere satılan ve e-ticareti olmayan her şube bu tablodaki gibi
yaşar. Kasa doğuştan panel kipinde, menü ve fiyat panelde (kasadan ve telefondan da eklenebilir, panele düşer),
Tükendi kasada, açık/kapalı kasanın günü, site/uygulama/QR öğeleri hiçbir ekranda görünmez. Eksik parçalar DS-1 ve
DS-2'dir; ikisi bitmeden yeni sitesiz şube kurulmamalı (K-2: menü düzenlenemez, K-8: QR L'Affogato'ya gider).

## 3. İki model

### 3.1 Karşılaştırma

| | A) Bağımsız işletme: ayrı panel | B) Franchise: L'Affogato panelinde şube |
| --- | --- | --- |
| Kime | L'Affogato markası taşımayan işletme | L'Affogato markalı franchise |
| Panel | Ayrı Vercel projesi, aynı depo ve aynı main | Bizim panel; yeni rol "Şube sahibi" (Ş-E8) |
| Veritabanı | Ayrı Neon projesi (kiracının verisi yalnız orada) | Bizim veritabanı; şube sütunuyla ayrık |
| Kasa | Aynı AsilPOS, aynı güncelleme kanalı | Aynı |
| Uzaktan | Ayrı Uzaktan projesi ve Redis (A1); ya da ileride çok kiracılı tek Uzaktan (A2) | Bizim Uzaktan; şube anahtarı ve şube kapsamlı üye |
| Merkez / lisans | Bizim Merkez (kiracı anahtarıyla kayıt) | Bizim Merkez (bugünkü gibi) |
| Site | Yok | İsteğe bağlı: sitesiz ya da siteli (göçle `site`, sitede şube) |
| Menü ve reçete | Kiracının kendi | Markanın ortak menüsü ve reçetesi; şubeye özel kalem kümesi ve şube fiyatı |
| Marka | İşletme profili (ad, işaret, fiş, e-posta) | L'Affogato |
| Yönetici | Kiracının asıl yöneticisi; bizim destek hesabımız | Bizim yöneticiler; franchise sahibi yalnız şubesi |
| Veri ayrımı | Fiziksel (ayrı veritabanı) | Mantıksal (rol ve kapsam): bir hata öbür şubeyi gösterebilir |
| Kurulum yükü | Kiracı başına betik (≈ yarım gün ilk kez, sonra ≈ 1 saat; tahmin) | Şube ekleme (≈ 30 dk; bugünkü) |
| Bakım yükü | Kiracı sayısıyla doğrusal: N derleme, N göç, N izleme (§3.6) | Neredeyse sıfır ek |

**Ortak çekirdek** (iki modelde de aynı kod): kasa (AsilPOS), Uzaktan kodu, panelin kasa sözleşmesi (kurulum, bağlantı,
gün sonu, menü ucu, gün sonu fotoğrafı), şube kavramı, sitesiz şube davranışı (§0, §2), lisans kuralı
(`shared/lisans.ts`), güncelleme kanalı. Ayrılan yalnız: kurulumun yeri (hangi panel, hangi Uzaktan), marka ve kapsam.

### 3.2 Model A: ayrı panel kurulumu

**Bileşenler (kiracı başına):**

| Bileşen | Nasıl | Not |
| --- | --- | --- |
| Panel | Vercel projesi, `okanberk-dev/lafmaliyet` deposundan; Production dalı `kararli` (§3.5); alan adı | `predeploy` her derlemede göç ve temel tohum uygular (`scripts/predeploy.ts`) |
| Veritabanı | Neon projesi, kiracı başına; bölge panelinkiyle aynı (`fra1` yanında) | Ayrı kimlik bilgisi; yedek bizim `db:backup` ile |
| Uzaktan | Vercel projesi, `okanberk-dev/lafpos` deposundan (A1); kendi Redis'i | A2 (tek Uzaktan, kiracı öneki) 10 kiracıdan sonra düşünülür |
| Merkez | Bizim Uzaktan'ın Merkez'i | Kiracı anahtarı (DS-11) |
| Kasa | Ortak kurucu ve kanal; kurulum kodu kiracının panelinden | — |
| E-posta | Bizim Resend hesabı; gönderen kiracının doğrulanmış alan adı ya da bizim ürün alan adımız | Alan adı kararı §7 |

**Kurulum betiği** (DS-10; ör. `scripts/kiraci/kur.ts`, kuru çalıştırma varsayılan, tekrar güvenli):

1. Girdi: kiracı kimliği (`BRANCH_ID_PATTERN` kuralı), işletme adı, alan adları (panel, konsol, Uzaktan), asıl
   yöneticinin e-postası, ilk şubelerin adları ve kimlikleri.
2. Neon: proje açar, iki bağlantı adresini doğrudan Vercel'e yazar.
3. Vercel (takım `okans-projects-fcf7250e`): panel projesi; §1.5'teki değişkenler; rastgele değerler betikte üretilir
   (`AUTH_SECRET`, `CRON_SECRET`, `ASILPOS_SYNC_SECRET`, `ASILPOS_CLOUD_SECRET`), ekrana yalnız "yazıldı".
4. Uzaktan projesi ve Redis; aynı `ASILPOS_CLOUD_SECRET`; sahibinin Uzaktan parolası kiracıya ayrı kanaldan.
5. Bizim Merkez'e kiracı kaydı ve kiracı anahtarı (DS-11).
6. İlk derleme: göçler, işletme profili ve şubeler (DS-9), asıl yönetici. Yoklama: sağlık 200, `pos/gun` GET 405,
   konsol girişi 200 (panel birleştirme betiğinin yoklamasının aynısı).
7. Çıktı: kiracının "ilk gün" kâğıdı (konsol adresi, ilk giriş, kasa kurulum adımları); değer yok.

**Kodun kiracıya hazırlanması (DS-8, DS-9):** L'Affogato'nun kurulumunda yeni değişken yoktur ve davranış değişmez.
Kiracıda tek yeni değişken işletme profilinin kimliği olur (ör. `ASIL_ISLETME`); ad, işaret, fiş başlığı, e-posta
göndereni gibi değerler veritabanında (Ayarlar › İşletme), konsoldan düzenlenir.

**Varsayılan şube `tuzla` (P-10) için seçenekler:**

| Seçenek | Ne | Bedel | Öneri |
| --- | --- | --- | --- |
| a | Kiracının ilk şubesinin iç kimliği de `tuzla` (adı kiracının) | Kimlik adreste (`?sube=tuzla`) ve kasada görünür; destekte karışıklık | Hayır |
| b | Varsayılan şube kimliği işletme profilinden; şema varsayılanı yerine yazan her kod yolu şubeyi açıkça verir (tarama testi) | 19 tablo, 43 dosya taranır; göç yok, kod yolu değişir | **Evet** (DS-9) |
| c | Göçle sütun varsayılanını kaldırmak | Canlıda şube yazmayan eski bir yol kalırsa satır kaybolmaz yerine hata verir | b'den sonra, ayrı iş |

**Lisans ve abonelik:** kasa lisansı bugünkü Merkez kuralıyla (deneme 14 gün, aktif bitişli, pasifte 7 gün sonra yeni
satış durur, çevrimdışı kasa durmaz). Panel kilitlenmez: süresi dolan kiracının paneli salt okunur uyarıyla açık kalır,
verisini her zaman indirebilir (yedek, dışa aktarım). Fatura ve tahsilat sistem dışında (Paraşüt'te bizim faturamız).

**Veri ayrımı ve KVKK:** kiracı kendi müşterisinin ve personelinin verisinde **veri sorumlusu**, biz **veri işleyen**iz;
sözleşmede veri işleme eki gerekir (metin hukukçunun). Veri kiracının veritabanında ve Redis'indedir; bizim
çalışanlarımızın erişimi destek hesabıyla, İşlem geçmişine yazılır. Barındırma yurt dışında (Vercel, Neon, Upstash):
aktarım dayanağı sözleşmede yazılır. Kiracı ayrılınca: tam yedek teslim, 30 gün sonra proje ve veritabanı silinir
(sahibin onayıyla; geri alınamaz).

### 3.3 Model B: franchise L'Affogato panelinde şube (Ş-E8)

**Rol: "Şube sahibi"** (yeni rol, ör. `owner_branch`; `src/lib/roles.ts` tek kaynak). Şubesine kilitli (müdür gibi,
`BRANCH_REQUIRED_ROLES`), müdürün ekranlarına ek olarak yalnız kendi şubesinin parası.

| Alan | Şube sahibi | Not |
| --- | --- | --- |
| Bugün, kasa raporu, vardiya, zayi, sayım, kontrol listeleri | Açık, yalnız şubesi | Müdürün kapsamı |
| Satışlar, Gelir-gider, Giderler, Faturalar | Açık, **yalnız şube satırı**; işletme geneli giderler (şubesiz `expense_entries`) görünmez | Şube kırılımı zaten var; "Tümü" yok |
| Ürünler | Markanın ortak ürünleri salt okunur; **kendi şubesindeki kalem kümesi** ve **şube fiyatı** yazılır; yalnız kendi şubesinde satılan yeni kalem açabilir | `sale_item_branches`, `sale_item_branch_prices` (kasa-menu-panelden §2); ortak alan (ad, KDV) yalnız tek şubeli kalemde (KM-22) |
| Reçeteler, hammaddeler | Salt okunur (markanın reçetesi) | Maliyet hesabı markanın alış fiyatıyla: §6 R-B3 |
| Personel, kullanıcılar | Kendi şubesinin personeli ve müdürü | Yönetici ve öbür şubeler görünmez |
| Paraşüt | Kendi şube hesabı (`src/lib/parasut/accounts.ts`) | — |
| Kapalı | Genel bakış (işletme geneli), Şube karşılaştırma, Kaçak, Kayıp önleme, Nakit planı, Ayarlar (genel), Yedek, İşlem geçmişi (genel), Muhasebe paketi (genel), Karaoke, online kanal "laffogato.net", asistan ve MCP'nin işletme geneli yanıtları, sabah e-postasının işletme geneli bölümleri | Asistan, MCP ve e-postalar şube kapsamını rolden alır |

**Uzaktan:** franchise sahibi Uzaktan'a üye olarak davet edilir; üyeye şube kapsamı eklenir (DS-6): Tümü ve öbür
şubeler görünmez, komutlar yalnız kendi kasasına. Şubenin kendi Uzaktan anahtarı zorunlu (U-1).

**Siteli franchise:** panelde `site` özelliği yalnız göçle açılır (bugünkü kural, `LOCKED_FEATURES`); sitede
`SITE_BRANCHES`'a eklenir; kasanın site anahtarı şubeye özgü olur (DS-7; bugün ortak anahtarla franchise kasası öbür
şubelerin siparişini okuyabilirdi); #324 anahtarı ve şube saatleri sitede; uygulama şubeyi `bootstrap.branches`'tan
öğrenir. Sitesiz franchise ise §2'nin aynısıdır.

### 3.4 Marka ve adlandırma ayrımı

| Katman | L'Affogato kurulumu | Kiracı (model A) |
| --- | --- | --- |
| Ürün adları | "Asil yönetim paneli", "AsilPOS", "AsilPOS Uzaktan", "Yönetim konsolu" (zaten markasız) | Aynı |
| İşletme adı ve işareti | "L'Affogato", `LafMark` | İşletme profili; işaret yoksa AsilPOS işareti ve işletmenin adı |
| Fiş başlığı ve altı | Bugünkü varsayılan | Kurulum kodundan işletme adı; site adresi yok |
| E-posta | "L'Affogato Panel <bildirim@laffogato.net>" | `EMAIL_FROM` (kiracının alan adı ya da ürün alan adı) |
| Alan adları | `ladmin`, `yonetim`, `lafpos` . laffogato.net | Ürün alan adı altında kiracı adı (sahibin kararı, §7) |
| İç adlar (çerez `laf_sube`, Redis öneki, tablo adları) | Değişmez | Değişmez (değiştirmek oturum ve veri kırar; KALANLAR §2 uyumluluk) |

### 3.5 Güncellemeler ve sürüm kanalı

| Ne | L'Affogato | Kiracılar |
| --- | --- | --- |
| Panel | main birleşince yayın (bugün) | Production dalı `kararli`; L'Affogato'da bir gün sorunsuz geçen main commit'i betikle `kararli`'ya ileri alınır; her kiracı projesi kendi göçünü uygular |
| Kasa | Merkez'de dükkânın modu | Merkez'de kiracının **halkası**: "erken" (L'Affogato) kanalın son derlemesini, "kararlı" halka bir önceki onaylı derlemeyi alır; bugünkü `hedef` alanının kiracı düzeyi |
| Uzaktan | main'den | Kiracı projeleri `kararli`'dan |
| Sürüm numarası | SÜR1 (panel 0.2.0 yazılıyor, kasa 0.4.0, site 0.2.0) | Aynı numara; kiracı hangi sürümde, konsol ve Merkez gösterir |

Kural: göç yalnız ekleme (bugünkü kural) olduğu için eski kodun yeni şemada çalışması kiracılar için de güvencedir;
kiracı geri alması tek projeyi önceki derlemeye döndürmektir.

### 3.6 Maliyet ve bakım yükü (tahmin)

| Kalem | Model A, kiracı başına | Model B, şube başına |
| --- | --- | --- |
| Vercel | Aynı takımda yeni projeler; kullanım (işlev süresi, bant) kiracıyla artar. Fiyat okunmadı | Ek yok |
| Neon | Proje başına; boşta uyuyan küçük veritabanı. Plan sınırı (proje sayısı) okunmadı | Ek yok |
| Upstash Redis | Kiracı başına veritabanı (A1); kasa başına nabız ve itme komutları | Ek yok |
| Anthropic | Fotoğraftan okuma ve asistan kullanımı kadar | Bizim hesaptan |
| Bakım | Her main'de N derleme ve N göç; kiracı başına izleme (sağlık, hata kaydı, yedek); destek | Yok denecek kadar az |
| Kurulum | İlk kiracı ≈ yarım gün (betik dahil değil), sonrakiler ≈ 1 saat | ≈ 30 dk |

Sonuç: 5 kiracıya kadar A1 (ayrı Uzaktan) sade; 10'dan sonra tek panel derlemesinde kiracı seçimi ya da tek Uzaktan
(A2) yeniden düşünülür. Kesin rakam için Vercel, Neon ve Upstash planları okunmalı (§8).

## 4. Seçenek: siteden bağımsız masa QR menüsü

Sitesiz işletme masa QR'ı isterse siteye bağlanmaz; panelin barındırdığı QR menü genişletilir. **Yalnız seçenek; bu
tasarım uygulamayı başlatmaz.**

| Aşama | Ne | Sözleşme | Ödeme | Boyut |
| --- | --- | --- | --- | --- |
| Q0 Salt menü | `/menu/<şube>`: şubenin kalemleri ve şube fiyatı (`loadBranchMenu`), işletme profili markası; alerjenler (Gıda Etiketleme Yönetmeliği) ve fiyat listesinin tarihi (Fiyat Etiketi Yönetmeliği) zorunlu alan; Tükendi'yi kasa gün içinde bildirmezse göstermez | Herkese açık okuma; önbellekli; veritabanını uyandırmaz (menü işaretiyle) | Yok | M |
| Q1 Masadan sipariş | Masa kodu (10 simge, kasanın `shared/table-qr.ts` kuralı; adres işletmenin alan adı); sipariş Uzaktan'ın aktarıcısına düşer (Yemeksepeti ve Getir'in kalıbı: şube başına gelen kutusu), kasa platform siparişi gibi çeker, kabul ya da ret eder | `POST /api/qr/<şube>/siparis` (Uzaktan), masa kodu, kalemler, not; saatlik sınır; kasa kabul etmeden mutfağa gitmez | Kasada (tezgâhta ya da masada) | L |
| Q2 Online ödeme | Ödeme sağlayıcısı (kiracının üye işyeri) | Sağlayıcının sözleşmesi | Var | L; ayrı tasarım |

Kasa tarafında QR adresi işletme profilinden gelir; `TABLE_URL_BASE` yalnız siteli şubede laffogato.net kalır (K-8).

## 5. Aşamalı PR planı

Boyut: **S** bir günden az, **M** 1–3 gün, **L** 3 günden fazla. Her satır ayrı dal ve ayrı PR; panelde merge commit,
kasada ve sitede squash; panelde göçlü PR 22:00–03:00 arası birleşmez. Her PR'da "sitesiz şubede ne olur" satırı.

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| DS-1 | panel | **Ş-E9 panel payı:** sitesiz şubede Site menüsü sekmesi, site kartı, "Müşteri menüsünde de göster" ve site sözü geçen bildirim cümleleri gizli; yeni sitesiz şube kip `panel` ile doğar; var olan sitesiz şube kasada ürün yoksa raporsuz `panel`'e alınır; kurulum koduna `site` ve `kip` (yalnız ekleme) | — | M | Sitesiz şube seçiliyken sayfalarda "site", "uygulama", "web", "laffogato" sözü yok (tarama testi); Tuzla ve Marina'nın ekranları ve kipi aynı; eski kasa kurulum kodundaki yeni alanları yok sayar |
| DS-2 | kasa (+ Uzaktan) | **Ş-E9 kasa payı:** site bağı olmayan kurulumda tohum menüsüz, köşk planısız, karaokesiz. **Sıra:** bugün `server/index.ts` `seedIfEmpty`'yi kurulum kodu panele verilmeden önce çalıştırır; tohum anında site bağı (`LAFFOGATO_URL`, kurulum yanıtıyla `writeEnvEdits`) bilinmez ve yanıt geldiğinde veritabanı artık boş değildir. Bu yüzden ya tohumun menü, plan ve karaoke kısmı kurulum yanıtını bekler (seçenek 1), ya da yanıt `site: false` ise deneme modundaki, hiç satış yapmamış kasada tohumlanmış L'Affogato kalemleri kaldırılır (seçenek 2); seçim DS-2 PR'ında; işletme ve şube adı kurulum kodundan; `panel` kipi kurulumda; Online sekmesi, masa QR düğmeleri, Entegrasyon'un site kartları gizli; Uzaktan menü metinleri kasanın özetindeki site bağına göre | DS-1 (sözleşme) | M | Kasa ve Uzaktan e2e taramasında site bağı yokken "site", "uygulama", "web", "laffogato" yok; siteli kasanın (Tuzla, Marina) açılış verisi alan alan aynı (`tests/acilis-marina.test.ts`); tohum yalnız boş veritabanında (canlı kasaya dokunmaz); **tohumu sınayan yeni test:** boş veritabanı, siteli ve sitesiz kurulum yanıtından sonra ürün, bölüm ve karaoke satırları karşılaştırılır (siteli: bugünkü tohum aynen; sitesiz: L'Affogato ürünü, köşk planı ve karaoke yok); satış yapmış kasada temizlik çalışmaz |
| DS-3 | kasa | Sitesiz kasada kalmış site ürünleri (`extSource = 'laffogato'`, site yok) düzenlenebilir ya da panele aktarılır | DS-2 | S | Yalnız böyle bir kasa varsa; bugün canlıda sitesiz kasa yok (Tuzla ve Marina siteli): gerekirse yapılır |
| DS-4 | panel | **Ş-E8 a:** "Şube sahibi" rolü; ekran ve yetenek tabloları (`src/lib/roles.ts`), şube kilidi, şube seçicide yalnız şubesi, online kanal gizli, işletme geneli ekranlar kapalı | DS-1 | L | `tests/roller.test.ts`'e rol: her kapalı yol proxy'de ana ekrana döner, her yazan eylem öbür şubeye ret; kişisel veri sızıntısı testi (`scripts/personel-sizinti.ts` kalıbı) |
| DS-5 | panel | **Ş-E8 b:** şube sahibinin ürün kümesi ve şube fiyatı yazımı (KM-22 kuralıyla); asistan, MCP, sabah e-postası ve dışa aktarımın şube kapsamı | DS-4, kasa-menu-panelden P3 | M | Şube sahibi öbür şubenin fiyatını, adını, rakamını hiçbir yoldan okuyamaz ve yazamaz (uç uç test) |
| DS-6 | kasa (Uzaktan) | Uzaktan üyesine şube kapsamı: davet ve oturumda şube; özet, rapor, komut yalnız o şube; şube anahtarı zorunlu uyarısı | — | M | Kapsamlı üye Tümü'yü ve öbür şubeyi göremez, komut gönderemez (bulut testleri); kapsamsız üye bugünkü gibi |
| DS-7 | site | Şube başına kasa anahtarı (yalnız siteli franchise gelirse): anahtar şubeyi belirler, ortak anahtar eski kasalar için sürer | — | M | Franchise kasasının anahtarı Tuzla ve Marina'yı 403 alır; Tuzla ve Marina kasaları değişmeden çalışır; `/api/mobile/v1` değişmez. Commit iletisi İngilizce |
| DS-8 | panel, kasa | **Marka ayrımı:** işletme profili (ad, işaret, fiş başlığı ve altı, e-posta göndereni, rapor başlığı); panelde 56 dosyadaki "L'Affogato" profile; kasada `PUBLIC_DEFAULTS` ve `LafMark` kullanan ekranlar | DS-2 | M + M | Profil yokken (L'Affogato) çıktı bayt bayt aynı (e-posta şablonu ve dışa aktarım altın testleri); profil varken hiçbir ekranda ve e-postada "L'Affogato" yok |
| DS-9 | panel | **Kiracıya hazır tohum ve sabitler:** varsayılan şube kimliği profilden (§3.2 seçenek b), online kanal isteğe bağlı, Tuzla/Marina kontrol listeleri yalnız L'Affogato'da, konsol alan adı ortamdan, site anahtarı yokken siteyi okuyan ekranlar menüden düşer | DS-8 | M | Boş veritabanına profil ile derleme: Tuzla, Marina, laffogato.net satırı yok; şube yazmayan ekleme kalmadı (tarama testi); L'Affogato'nun tohumu ve proxy testleri aynı |
| DS-10 | panel (betik) | **Kurulum betiği** ve kiracı rehberi (`docs/` altında): Neon, Vercel, Uzaktan, Merkez kaydı, ilk derleme ve yoklama; GitHub Actions saatlik işinin kiracılara yayılması; `kurulumBaglantilari` ortamda tanımlıysa `ASILPOS_MERKEZ_URL`'yi de verir (yalnız ekleme) | DS-9, DS-11 | M | Kurulum yanıtında Merkez adresi yalnız ortamda tanımlıyken var, yoksa yanıt bugünküyle aynı (`kurulumBaglantilari` testi); kuru çalıştırma hiçbir şey açmaz; ikinci çalıştırma tekrar etmez; günlükte sır yok; deneme kiracısında baştan sona |
| DS-11 | kasa (Uzaktan) | **Lisans:** Merkez kiracı anahtarıyla kayıt (kiracı kendi Uzaktan'ında lisans değiştiremez); kasada `ASILPOS_MERKEZ_URL` ayrı: `KURULUM_ANAHTARLARI`'na `ASILPOS_MERKEZ_URL` girer; panelde lisans durumu satırı. Sürüm uyumu: eski kasa bu anahtarı yok sayar (Merkez'i `CLOUD_URL`'den alır), kiracı kasası en az bu sürümle kurulur | — | M | Kurulum yanıtında `ASILPOS_MERKEZ_URL` varsa `ayarlar.env`'e yazılır, yoksa bugünkü gibi davranır (kurulum kodu testi); kiracı anahtarlı kurulum bizim Merkez'de kiracısının altında; L'Affogato kurulumları değişmez; çevrimdışı kural testleri aynı |
| DS-12 | panel, kasa | **Sürüm halkaları:** panelde `kararli` dalı ve ileri alma betiği; Merkez'de kiracı halkası | DS-10 | S + S | L'Affogato main'i hemen alır; kiracı ancak ileri alınınca; geri alma tek komut |
| DS-13 | panel (+ kasa) | QR menü Q0 (§4), seçenek; sahip isterse | DS-8, kasa-menu-panelden P8 | M | Alerjen ve fiyat listesi tarihi olmadan yayına alınamaz; veritabanını her açılışta uyandırmaz |

**Durum (1 Aralık 2026):**

- **DS-1 (panel, dal `ds1-sitesiz-panel`, panel 0.4.0):** tasarımla kod çelişiyordu (panel sitesiz şubede `karma` ve
  `panel`'i kapatıyordu, `MENU_KAYNAGI_PANEL_SITESIZ`); karar: tasarım geçerli, DS-1 açtı. Yeni sitesiz şube (Yönetim
  konsolu › Şube ekle) menünün kaynağı `panel` ile doğar (şube satırıyla aynı işlemde, `yeniSubeKipiniYaz`). Var olan
  sitesiz şube **kasası kurulu değilse** ("kasada ürün yok"un panelde bilinen karşılığı: `kasaDurumu` `kurulu` değil;
  bugünkü kasa L'Affogato tohumuyla doğduğu için kurulu kasada ürün vardır) Şube ayarları'ndan raporsuz `panel`'e alınır;
  kasası kurulu sitesiz şube bugünkü gibi reddedilir (onun yolu DS-2/DS-3; `karma` sitesiz şubede açılmadı). Sitesiz şube
  seçiliyken (`siteScopeVisible`) Ürünler'in Site menüsü düğmesi ve site işaretleri, Site menüsü ekranı (Ürünler'e döner),
  ürün kartının site kartı ve "Müşteri menüsünde" satırları, Yeni ürün'ün müşteri menüsü seçeneği, Siparişler ve
  Tükenenler, satış adedinin kaynağındaki ve fiyat bildirimlerindeki site cümleleri yok. Kurulum kodu ve kasa açılışı
  yanıtına üst düzeyde `site` ve `kip` (yalnız ekleme; bugünkü kasa yok sayar). Tarama testi `tests/sitesiz-sube.test.ts`
  (istemci bileşenleri çizilir, sunucu sayfalarının kapısı kaynaktan); eylem, kart ve kurulum yanıtı veritabanında.
  **İnceleme düzeltmeleri:** sitesiz şubenin listesinde görünen siteye bağlı ürün (`inBranchList`) yazımı bağlı kalemi
  izleyen öbür şubelere de götürür (fiyat, Satışta / Tükendi); yan etki gizlenmez, site sözü geçmeden söylenir: listede
  "Ortak" işareti, fiyat bildiriminde "Bu ürün başka şubelerle ortak: fiyat onlarda da değişti.", ürün kartının
  "Menüde pasif yap" ve silme onayında ve kayıt bildiriminde aynı söz (`src/lib/prices/pos.ts` › `SHARED_*`). Bu ürünü
  sitesiz şubede salt okunur yapmak ya da listeden çıkarmak ayrı karar (bugün geçişte hiçbir ürün kaybolmasın kuralı,
  `inBranchList`). Siparişler'in "bu şubede kullanılmıyor" ekranı sitesiz şubeyi "açık olduğu şubeler" arasında saymaz
  (`siparisSubeleri`). Kasası kurulu sitesiz şubede `karma`'nın nedeni kısa ("Bu şubede geçiş dönemi yok."), kapalı
  `panel` yolunu göstermez. Kipi yalnız kip eylemi ve şube ekleme yazar; bekçi test (`tests/kasa-menu-ucu.test.ts`)
  sarmalayıcıyı da tarar.
  **Kapsam dışı kalan (DS-1'in ekranları dışında):** Yardım, Ayarlar'ın laffogato.net kartı, ⌘K'daki "Site menüsü"
  öğesi, Fiyatlar ve Satışlar ekranları, ürün kartının fiyat geçmişindeki "sitede de" (geçmiş kaydı); sitesiz şubenin
  kendi ürünlerinde bunlar boş kalır.

**Sıra:** DS-1 → DS-2 (Ş-E9, ilk; yeni sitesiz şube bunlarsız kurulmaz) → DS-4 → DS-5 ve DS-6 (franchise) → DS-8 →
DS-9 → DS-11 → DS-10 → DS-12 (ilk kiracı) → DS-7 yalnız siteli franchise gelirse → DS-13 isteğe bağlı. DS-6 ve DS-11
kasa deposunda, panel işleriyle paralel yürür. KALANLAR'daki ÜE2 ve öbür işler sürerken DS-1 kod dosyalarında
çakışma olursa önce açık PR biter (KALANLAR §2).

## 6. Riskler

| # | Risk | Önlem |
| --- | --- | --- |
| R-1 | DS-2'nin tohum değişikliği canlı kasaya dokunur ya da siteli yeni kasayı menüsüz doğurur | Tohum yalnız boş veritabanında çalışır (`seedIfEmpty`). Tohum ilk açılışta kurulum yanıtından önce koştuğu için site bağına bakarak karar veremez (her yeni kasa o anda sitesiz görünür): karar kurulum yanıtından sonra verilir (DS-2 seçenek 1 ya da 2); temizlik yalnız deneme modunda ve satışsız kasada. Test siteli ve sitesiz kurulum yanıtından sonraki tohumu sabitler |
| R-2 | Kurulum koduna eklenen alanları eski kasa yanlış okur | Yalnız ekleme; eski kasa bilinmeyen alanı atar (bugünkü sözleşme); sürüm uyumu tablosu PR'da |
| R-3 | Model B'de rol hatası öbür şubenin rakamını gösterir | Uç uç kapsam testleri; şube sahibi ilk ay yalnız salt okunur ekranlarla açılır |
| R-B3 | Franchise'ın maliyeti markanın alış fiyatlarıyla hesaplanır (hammadde fiyatı şubeye göre değil) | Ekranda "maliyet markanın alış fiyatıyla" notu; şubeye göre alış fiyatı ayrı iş |
| R-4 | Model A'da N kiracının göçü: biri düşerse o kiracı eski derlemede kalır | Göç yalnız ekleme; `kararli` ileri alınmadan önce bütün kiracı veritabanlarının kopyasında prova (betik) |
| R-5 | Kiracının asıl yöneticisi kilitlenir | Bugünkü kurtarma betiği kiracının veritabanına da çalışır (`scripts/asil-yonetici-kurtar.ts`, hedef yalnız komut satırından) |
| R-6 | Siteli franchise ortak site anahtarıyla öbür şubenin siparişini okur | DS-7 bitmeden siteli franchise açılmaz |
| R-7 | Konsolun sabit alan adı (P-17) kiracıda konsolu kapatır | DS-9'da derleme anında ad; olmazsa kiracı konsolu panel adresinin `/yonetim` yolunda (yerel ve önizlemedeki gibi) |
| R-8 | Ortak güncelleme kanalının alan adı L'Affogato'nun | Kasa iki adresi zaten biliyor (Vercel adresi yedek); ürün alan adı gelirse üçüncü adres eklenir, eskiler kalır |

## 7. Sahibe açık sorular (yalnız onun vereceği)

1. **Fiyat ve lisans modeli:** aylık abonelik mi, kasa başına yıllık lisans mı, kurulum ücreti var mı; deneme süresi
   bugünkü 14 gün kalsın mı.
2. **Ürün alan adı:** kiracılar için `laffogato.net` dışında bir alan adı (ör. AsilPOS adına) alınacak mı; alınırsa
   adı. Kasa kanalı ve Uzaktan da oraya taşınır (eski adresler çalışmaya devam eder).
3. **Satıcı firma ve sözleşme:** kiracıyla sözleşmeyi hangi şirket yapacak; veri işleme eki ve barındırmanın yurt
   dışında olması hukukçuya yazdırılacak mı.
4. **Franchise sahibinin görecekleri:** §3.3'teki tablo (önerilen); franchise ücreti ya da ciro payı panelde izlenecek
   mi (izlenecekse ayrı iş).
5. **Kiracıya fotoğraftan okuma ve asistan:** lisansa dahil mi (maliyeti bizde), yoksa kapalı mı.
6. **İlk kiracı ve tarih:** DS-1 ve DS-2 ilk iştir; model A işleri (DS-8 → DS-12) ilk kiracı belli olunca mı
   başlasın, şimdi mi.

Sorulmayan (önerilen uygulanır, KALANLAR §2): modellerin teknik yapısı (§3), Uzaktan'ın kiracı başına ayrı olması
(A1), lisansın bizim Merkez'de kalması, varsayılan şube seçeneği b, sürüm halkaları, QR'ın yalnız seçenek kalması.

## 8. Bu belgede doğrulanmayanlar

- Vercel, Neon ve Upstash plan sınırları ve fiyatları okunmadı; §3.6 tahmindir.
- Next'in proxy eşleştiricisinin alan adını derleme anında ortamdan alabileceği (P-17, R-7) denenmedi.
- Paraşüt OAuth uygulamasının kiracılarla paylaşılıp paylaşılamayacağı (P-19) Paraşüt'ün koşullarından okunmadı.
- Yemeksepeti ve Getir entegratör hesaplarının kiracı başına mı bizim adımıza mı açılacağı okunmadı (U-6).
- Özelliği hiçbir şubede açık olmayan ekranların (P-7) menüden düşüp düşmediği koddan tek tek denetlenmedi.
- Şube yazmayıp şema varsayılanına güvenen kod yollarının sayısı (P-10) taranmadı; 19 tablo ve 43 dosya yalnız sayıldı.
- Kasada `kapali` yazarkasa kipiyle gerçek kullanım (deneme modundan çıkış) canlıda denenmedi.
- Mobil uygulamanın kodu görülmedi; siteli franchise'ın uygulamada görünmesi sitenin sözleşmesinden çıkarıldı.
