# Tasarım: yeni şube kurulum sihirbazı (KS1)

5 Aralık 2026'nın tasarımıdır. Şube açma sihirbazının kendisi 8 Aralık'ta KP-42 ile geldi ([SUBE.md](../SUBE.md) › Yeni şube: sihirbaz);
burada anlatılan kiracı ve franchise payının kodu yok, ön koşul bekliyor: ilk kiracı ya da franchise belli olunca
(KALANLAR.md › Ön koşul bekleyenler, DS1 soruları; [disariya-satis.md](disariya-satis.md) §7). Koda bakılarak yazıldı:
Asil yönetim paneli (bu depo) main `5dd1d199` (#383), kasa deposu (AsilPOS, Uzaktan ve Merkez) main `a8b4c5f` (#292).
"Panel" ve "kasa" diye anılır; yollar o depoya göredir. Sır değeri yoktur. Koddan ya da belgeden okunamayan her şey
**doğrulanmadı** diye yazılıdır.

Var olan tasarımın üstüne kurulur: [disariya-satis.md](disariya-satis.md) (DS1: §2 sitesiz şubenin yaşam döngüsü, §3.3
franchise, §5 DS-1…DS-13), [kasa-acilis-ve-asil-yonetici.md](kasa-acilis-ve-asil-yonetici.md) (asıl yöneticinin şube
açma ve kasa kurma yetkisi), [yonetim-konsolu.md](yonetim-konsolu.md), [sube-urunleri.md](sube-urunleri.md);
kullanıcıya dönük kurallar [SUBE.md](../SUBE.md) ve [ASILPOS.md](../ASILPOS.md).

## Özet

- Bugün yeni şube **üç ekranda ve on kadar ayrı adımda** açılıyor: Yönetim konsolunda şube ve kasa kurulumu, Asil
  yönetim panelinde Şube ayarları, Ürünler, Kontrol listeleri ve Kullanıcılar; kasa tarafında Merkez onayı. Hangi adımın
  unutulduğunu söyleyen bir yer yok; örneğin yeni şubenin kasa raporu e-postası, ayrı liste girilmezse **Tuzla'nın
  alıcılarına** gider (aşağıda E-4).
- Sihirbaz bu adımları **Yönetim konsolunda tek akışta** sıralar. Panelin içindeki kayıtlar bir **taslakta** birikir ve
  son adımda **tek işlemde** yazılır; o ana kadar şube hiçbir ekranda, toplamda ve kasada görünmez. Yarıda kalan taslak
  kaldığı yerden sürer ya da silinir.
- Geri alınamayan ya da para ve güvenlik içeren adımlar (kasa kurulum kodu, kullanıcı davetleri, kasa lisansı, alan adı)
  taslağın parçası değildir: şube yazıldıktan sonra **her biri ayrı onayla** ve asıl yöneticinin parolasıyla yapılır.
- Sihirbaz yalnız **yeni şubenin** satırlarını yazar; Tuzla'nın ve Marina'nın fiyatı, stoku, raporu ve ayarı değişmez.
  Bunu son adımın testi sabitler (aşağıda Şube ayrımı).
- Site ve mobil uygulama kapsam dışıdır: yeni şube sitesiz doğar (bugünkü kural), sihirbaz bunu yalnız söyler.

## 1. Amaç ve kapsam

**Amaç:** asıl yönetici yeni bir fiziksel şubeyi (kendi şubesi ya da franchise, model B) unutulan adım kalmadan, var
olan şubelere dokunmadan ve yarım şubeyi canlıya çıkarmadan açabilsin.

**Kapsam dışı:**

| Ne | Neden |
| --- | --- |
| Bağımsız işletme (model A: ayrı panel ve veritabanı) | Kurulum betiğinin işi (DS-10); sihirbaz bir panelin içinde şube açar |
| Site ve mobil uygulamada görünürlük | Panelde `site` özelliği formdan açılmaz, yalnız göçle (`LOCKED_FEATURES`, `src/lib/branch-features.ts`); sitede şube listesi ayrı depoda; site satışları `SITE_BRANCHES = ["tuzla", "marina"]` (`src/lib/site-sales/calc.ts`) |
| Franchise sahibinin rolü ("Şube sahibi") ve kapsamı | DS-4/DS-5; sihirbaz o rol gelince yalnız onu da sorar |
| Uzaktan üyesine şube kapsamı | DS-6 (kasa deposu) |
| Online kanal açmak | Kanal şube değildir; bugünkü Şube ekle formu yeter |
| Var olan şubeyi düzenlemek, kapatmak, kasayı serbest bırakmak | Konsolun Şube işlemleri sayfası (`/yonetim/sube/[id]`) aynen kalır |
| Geçmiş kayıtları yeni şubeye taşımak | Ayarlar › Açılış öncesi kayıtlar aracının işi (SUBE.md › Açılış öncesi kayıtlar) |

## 2. Bugün elle yapılan adımlar

Her satırın kanıtı belge ya da kod yoludur. "Kim" sütunu bugünkü yetkidir.

| # | Adım | Nerede (ekran) | Kayıt ve kod | Kim |
| --- | --- | --- | --- | --- |
| E-1 | Şube kaydı: ad, kimlik (sonra değişmez), tür, kasa programı, POS oranı, açılış günü, şubenin e-postası | Yönetim konsolu › Şubeler ve kasalar › Yeni şube | `branches`; `createBranch` (`src/server/actions/branches.ts`), bileşen `src/components/sube-ekleme/`; kurallar `src/lib/branches.ts`. Şube **hemen açık** yazılır (`active` varsayılanı `true`, `src/server/db/schema.ts`) | Asıl yönetici |
| E-2 | Menünün kaynağı | Aynı işlemde, kendiliğinden | Sitesiz şube `panel` kipiyle doğar (`yeniSubeKipiniYaz`; DS-1) | — |
| E-3 | Şube özellikleri (uygulama siparişi, garson çağır, karaoke, yemek kartı) | Panel › Şube ayarları › Özellikler | `branches.features`; yeni şube yalnız yemek kartıyla doğar (`NEW_BRANCH_FEATURES`), `site` kilitli | Yönetici |
| E-4 | Kasa raporu alıcıları, çalışanların gün sonu e-postası | Panel › Şube ayarları (ve Kasa › Rapor alıcıları kartı) | `branch_settings` grupları `kasa.rapor`, `kasa.calisan` (`src/lib/branch-settings/groups.ts`). **"Aynı" sunulan grupta yeni şube örtük olarak Tuzla'ya bağlı başlar** (`src/lib/branch-settings/rules.ts`): ayrı liste girilmezse rapor Tuzla'nın alıcılarına gider | Yönetici |
| E-5 | Çalışma takvimi, banka POS ve yazarkasa, kör sayım, hazır vardiyalar, faturayla stok girişi, işletme adı ve fiş, komisyon süreleri, Paraşüt hesabı | Panel › Şube ayarları (kart kart) | `branch_settings` grupları `isletme.takvim`, `kasa.cihaz`, `kasa.kor`, `vardiya.hazir`, `stok.defter`, `sube.kimlik`, `komisyon`, `parasut`; eylemler `src/server/actions/branch-settings.ts` | Yönetici |
| E-6 | İlk personel (patron, müdür, barista: ad ve PIN) | Konsol › Yeni şube ya da şube satırı › İlk personeli ayarla | `saveBranchStaff`; PIN mühürlü saklanır, kasaya şifreli gider | Asıl yönetici |
| E-7 | Kasa kurulumu: şubenin panel hesabı (davetle), kurulum kodu (14 gün geçerli), indirme bağlantısı, e-posta | Konsol › Bilgisayara kur (ya da Yeni şube'de e-posta yazılınca) | `sendBranchInstall` → `onboard`; `issueInstallCode` (`src/server/asilpos/kurulum.ts`, `KURULUM_GUN = 14`); kasa anahtarı kurulumda üretilir | Asıl yönetici |
| E-8 | Kasanın ilk açılışı ve şube seçimi | Kasada | ASILPOS.md › Kasa açılışı; sitesiz kurulumda tohum menüsü kaldırılır (kasa `server/sync/sitesiz-kurulum.ts`, DS-2) | Asıl yöneticinin hesabıyla |
| E-9 | Kasa lisansı: Merkez'de "Onay bekliyor", 14 gün deneme, onay | Uzaktan › Merkez (kasa deposu) | Kasa `shared/lisans.ts` (`TRIAL_DAYS = 14`), `api/_merkez.ts`. Panelden yapılmaz; konsolun Lisans ve güncelleme sekmesi salt okur | Sahip |
| E-10 | Şubenin kendi Uzaktan anahtarı (franchise için zorunlu) | Vercel ortam değişkeni (kasa deposunun Uzaktan projesi) | `ASILPOS_CLOUD_SECRET_<ŞUBE>` (kasa `api/_kafe.ts`). Ekrandan yapılmaz | Sahip |
| E-11 | Menü ve fiyat: ürünlerin şubede satılması, şube fiyatı | Panel › Ürünler › ürün › Satıldığı şubeler; Fiyatlar › Şube fiyatı | `sale_item_branches`, `sale_item_branch_prices`; eklerken fiyat şubenin kendi satırına (P5-Ş1; SUBE.md › Hangi şubede satılacak). Ürün ürün yapılır, toplu "şu şubenin menüsünü kopyala" yok | Yönetici |
| E-12 | Kontrol listeleri | Panel › Kontrol listeleri › Listeler › liste › Şube | Listenin Şube alanı (KONTROL-LISTELERI.md); tohum yalnız Tuzla ve Marina'ya (`scripts/seed.ts`: `ensureMarinaChecklistSeed`, `ensureTuzlaHourlySeed`). "Bütün şubeler" listeleri yeni şubede kendiliğinden görünür | Yönetici |
| E-13 | Kullanıcılar ve yetkiler: müdür (şube zorunlu), şubeli personel, davet | Panel › Kullanıcılar & roller › Kullanıcı ekle | `createUser` (`src/server/actions/settings.ts`), `BRANCH_REQUIRED_ROLES` (`src/lib/roles.ts`); ROLLER.md › Kullanıcı yönetimi ve davet | Yönetici |
| E-14 | Stok: ilk sayım ve sürekli stok | Panel › Stok sayımı; Eldeki stok › Sürekli stoğu başlat | Sayım şube başına (`stock_counts` benzersiz anahtarı ay, şube, hammadde); hammadde listesi ortak. Sürekli stok kasası olan açık şubede başlar (STOK-DEFTERI.md). Şubeye özel sayım listesi olup olmadığı **doğrulanmadı** (koddan görülmedi; ortak liste varsayıldı) | Yönetici |
| E-15 | Açılış saatleri | Panel › Şube sayfası › Açılış saatleri | Yalnız siteye bağlı şubede; saatin tek kaynağı site (SUBE.md › Açılış saatleri). Sitesiz şubede açık/kapalı kasanın günüdür | Yönetici |

## 3. Sihirbazın adımları

**Yer:** Yönetim konsolu › Şubeler ve kasalar › "Yeni şube (sihirbaz)"; yalnız asıl yönetici, konsol oturumuyla
(`requireAnaAdmin`). Bugünkü kısa Yeni şube formu kalır (online kanal ve hızlı açılış için).

**Taslak:** adım 1–7'nin yanıtları panelde bir taslak kaydında birikir (öneri: `integration_state`'te
`ks1.taslak:<kimlik>`, göçsüz; ayrı tablo seçeneği açık sorulardan değil, ilk dilimin teknik kararı). Taslak yalnız
taslaktır: şube satırı, ayar satırı, fiyat ya da kullanıcı **yazmaz**. Adım 8 hepsini tek veritabanı işleminde yazar.

| Adım | Ne sorulur | Hangi kayıt yazılır (adım 8'de) | Atlanabilir mi |
| --- | --- | --- | --- |
| 1. Kimlik | Ad, kimlik (öneri addan; kural `branchIdError`), kasa programı (AsilPOS), POS oranı, açılış günü, şubenin e-postası (kasa kurulumu ve şube hesabı için) | `branches` (tür `fiziksel`, `features` = `NEW_BRANCH_FEATURES`), menünün kaynağı `panel` (`yeniSubeKipiniYaz`) | Hayır (e-posta hariç: boşsa adım 9'da sorulur) |
| 2. Özellikler | Uygulama siparişi, garson çağır, yemek kartı, karaoke (başka şubede açıksa kapalı ve nedeni yazılı). `site` gösterilmez; yerine "Bu şube sitede ve uygulamada görünmez" | `branches.features` | Evet (varsayılan: yalnız yemek kartı) |
| 3. Kasa ve raporlar | Kasa raporu alıcıları (varsayılan: **şubenin kendi listesi**, boş; "Tuzla ile aynı" ancak seçilirse), çalışan e-postası, çalışma takvimi ve raporun beklendiği saat, banka POS ve yazarkasa, kör sayım, işletme adı ve fiş | `branch_settings`: `kasa.rapor`, `kasa.calisan`, `isletme.takvim`, `kasa.cihaz`, `kasa.kor`, `sube.kimlik` (yalnız yeni şubenin satırları; "aynı" seçilirse yalnız yeni şubenin `same_as` alanı) | Evet, alıcılar hariç: boş bırakılırsa adım 8 "kasa raporu kimseye gitmeyecek" diye açıkça sorar |
| 4. Menü ve fiyat | Kaynak şube (Tuzla, Marina ya da boş menü); kaynaktaki kalemlerden hangileri (varsayılan hepsi, liste işaretli); fiyat: kaynak şubenin bugünkü geçerli fiyatı. Önizleme: kalem sayısı, fiyatı okunamayan kalem | `sale_item_branches` (yeni şube), `sale_item_branch_prices` (yeni şube, `source = 'panel'`, P5-Ş1'in kuralı). Siteye bağlı kalemde site yazımı **yok** (yeni şube sitesiz); kalemin ortak alanları (ad, KDV, taban fiyat) değişmez | Evet (boş menü; kasa boş menüyle açılır) |
| 5. Kontrol listeleri | Kaynak şubenin şubeye ait listelerinden hangileri kopyalansın; "Bütün şubeler" listeleri bilgi olarak gösterilir (zaten görünür) | Yeni liste satırları, Şube = yeni şube (kaynak listeler değişmez) | Evet |
| 6. Kullanıcılar | Müdür (ad, e-posta), şubeli personel hesapları (ad, e-posta); kasa ilk personeli (patron, müdür, barista: ad ve PIN) | Kullanıcılar **davetsiz ve girişsiz** yazılır (davet adım 9'da); ilk personel `saveIlkPersonel` ile mühürlü | Evet |
| 7. Stok | Faturayla stok girişi açık mı (varsayılan açık), ilk sayımın ayı (yalnız hatırlatma) | `branch_settings` `stok.defter`; sayım yazılmaz | Evet |
| 8. Gözden geçir ve şubeyi yaz | Her adımın özeti, atlananlar ve sonuçları ("Kasa raporu kimseye gitmeyecek", "Menü boş"); açılış günü gelecekteyse "açılış gününe kadar Tümü'de ve seçicide görünmez" (açık soru 7) | Adım 1–7'nin kayıtları **tek işlemde**; İşlem geçmişine tek satır "Şube sihirbazı: <ad>" ve adım başına ayrıntı; taslak silinir | Hayır |
| 9. Canlıya hazırlık (ayrı onaylar) | Aşağıdaki §4 tablosu: kurulum kodu, davetler, lisans, Uzaktan anahtarı | Her biri kendi eylemiyle | Her biri ayrı; sonra konsoldan da yapılır |

**Yarıda kalırsa:**

- Adım 1–7 arasında çıkılırsa taslak kalır; konsolun Şubeler ve kasalar sayfası "Yarım kalan şube: <ad> · adım 4" satırı
  gösterir, **Devam et** ya da **Taslağı sil**. Şube satırı yazılmadığı için yarım şube seçicide, Tümü'nün
  toplamlarında, kasa açılışının şube listesinde, bildirim kitlelerinde ve e-postalarda yoktur.
- Taslağın kimliği ve adı başka bir şube ya da taslakla çakışamaz (adım 1'de denetlenir, adım 8'de yeniden).
- Adım 8 tek işlemdir: yazım düşerse hiçbir satır kalmaz, taslak durur, hata adıyla söylenir.
- Adım 8 ile 9 arasında çıkılırsa şube yazılmıştır ama kasası kurulu değildir; bugünkü "Kasa kurulu değil" şube gibi
  davranır. Konsol şube satırında adım 9'un kalanlarını listeler ("Kurulum kodu gönderilmedi", "2 davet bekliyor").
- Taslağın saklama süresi açık soru 9; süre dolunca taslak silinir (şube yazılmadığı için iz kalmaz).
- Kaynak şubede taslak sürerken değişen fiyat ya da liste: adım 8 kaynağı **yeniden okur** ve önizlemedekinden farklıysa
  yazmadan önce farkı gösterir (P5-Ş1-b'nin tazelik kuralının aynısı).

## 4. Geri alınamayan, para ya da güvenlik içeren adımlar

Hiçbiri taslağın ve adım 8'in parçası değildir. Her biri asıl yöneticinin açık onayıyla, gerekiyorsa parolayla
(`requireStepUp`), tek tek yapılır ve İşlem geçmişine yazılır.

| Adım | Neden geri alınamaz ya da riskli | Onay |
| --- | --- | --- |
| Kasa kurulum kodu ve bağlantı e-postası | Bağlantı kasanın eşitleme anahtarını verir; giden e-posta geri çağrılamaz; kod 14 gün geçerli (iptali var: Şube kapatma ya da yeni kod) | Bugünkü "Bilgisayara kur" penceresi aynen (`sendBranchInstall`); sihirbaz yalnız oraya götürür, e-postayı ekranda yeniden gösterir |
| Kullanıcı davetleri (müdür, personel, şube hesabı) | Giden e-posta geri alınmaz; davet hesaba giriş açar; müdür şubenin rakamlarını görür | Davet listesi ad ve e-postayla gösterilir, "Davetleri gönder" ayrı düğme (açık soru 5) |
| Kasa lisansı (Merkez onayı, deneme) | Para ve sözleşme konusu; Merkez kasa deposunda, panelden yazılmaz | Sihirbaz yalnız durumu okur ve Merkez'e bağlantı verir; onay sahipte (açık soru 6) |
| Şubenin Uzaktan anahtarı | Sır; Vercel ortam değişkeni, değeri hiçbir ekrana ve günlüğe yazılmaz | Sihirbaz yalnız "anahtar tanımlı mı" der (bugün ekranda okunamaz: **doğrulanmadı**, DS-6 ile gelebilir); tanımlamak sahipte |
| Alan adı | Yalnız model A'da (ayrı panel) ve QR menüde (DS-13) gerekir; şube için gerekmez | Kapsam dışı; sihirbazda adım yok |
| Kasa programını eski kasadan AsilPOS'a ya da tersine çevirmek | Geçiş günü ve kapalı aylar etkilenir | Sihirbazda yok; yeni şube AsilPOS ile açılır, değişiklik Şube işlemleri'nde bugünkü onaylarla |

## 5. Şube ayrımı kuralları

Yeni şube var olan şubelerin (Tuzla, Marina) fiyatını, stokunu, raporunu ve ayarını **etkilemez**. Kurallar:

1. **Yalnız yeni şubenin satırları yazılır.** Adım 8'in yazdığı her satırın şube sütunu yeni şubedir; başka şubenin
   satırına `UPDATE` yoktur. Ortak kayıtlar (ürünün adı, KDV'si, taban fiyatı; hammadde; reçete; tedarikçi) okunur,
   yazılmaz.
2. **Fiyat:** yeni şubenin fiyatı kendi satırına yazılır (P5-Ş1); taban fiyat ve öbür şubelerin satırı değişmez.
   Bağlı (siteye bağlı) kalemde site yazımı yoktur. Bilinen aday sorun: bağsız ürün iki şubeyle birlikte açılınca
   ikisinin de tabanı izlemesi (KALANLAR › Bakılacak adaylar, kasıt mı bilinmiyor); sihirbaz her kalem için yeni şubeye
   kendi satırını yazdığından bu yoldan etkilenmez, ama aday sorun ayrıca çözülmeli.
3. **"Diğer şubeyle aynı":** seçilirse yalnız yeni şubenin bağı yazılır; hedefin değeri değişmez. Bilinen yan etki:
   bağlı şube varken hedef kapatılamaz (SUBE.md › Şube ayarları); özet ekranı bunu söyler. Varsayılan "aynı" değil.
4. **Stok:** sayım ve defter şube başınadır; yeni şubenin stoğu boş başlar, öbür şubelerin dönemleri ve mühürleri
   değişmez. Transfer sihirbazda yoktur.
5. **Rapor:** yeni şubenin gün sonu, kasa raporu ve e-postaları yalnız kendi alıcılarına gider (adım 3'ün varsayılanı
   kendi listesi). Tümü'nün toplamına şube **açılış gününden** itibaren girer (`opened_on`).
6. **Bilinen işletme geneli etkiler** (şube eklenince bugün de olan; sihirbaz bunları özet ekranında söyler):
   komisyonun hakediş son günü yemek kartı açık şubelerin en kısa süresiyle hesaplanır (`businessPayDays`); "Bütün
   şubeler" kontrol listeleri yeni şubede görünür; Web Push kitleleri özelliği açık şubenin personelini de alır. Yeni
   şubenin yemek kartı süresi boşsa hangi değerle başladığı **doğrulanmadı**.
7. **Test (adım 8'in dilimi):** gerçek veritabanında Tuzla ve Marina'nın fiyat satırları, `branch_settings` satırları,
   stok sayımları, kontrol listeleri ve kullanıcıları sihirbazdan önce ve sonra karşılaştırılır; tek fark yeni şubenin
   satırları olmalı. Tümü'nün geçmiş ay kârı değişmez.

## 6. Dilimler

Boy: **S** bir günden az, **M** 1–3 gün, **L** 3 günden fazla (tahmin). Her dilim ayrı dal ve PR; kullanıcıya dönük
dilim sürümü artırır. Sıra ön koşula bağlı: ilk kiracı ya da franchise belli olunca başlar.

| # | Depo | İş | Bağımlı | Boy | İnceleme |
| --- | --- | --- | --- | --- | --- |
| KS1-1 | panel | Taslak kaydı ve sihirbaz kabuğu (konsolda yeni sayfa, adım çubuğu, Devam et / Taslağı sil, yarım kalan satırı); adım 1 (kimlik) yalnız taslağa | — | M | Evet (konsol, asıl yönetici kapısı) |
| KS1-2 | panel | Adım 2, 3 ve 7 (özellikler, kasa ve raporlar, stok) taslağa; var olan ayar bileşenleri yeniden kullanılır | KS1-1 | M | Evet (e-posta adresleri kişisel veri) |
| KS1-3 | panel | Adım 4 (menü ve fiyat): kaynak şubeden kalem seçimi, önizleme, tazelik | KS1-1 | M | Evet (para) |
| KS1-4 | panel | Adım 5 ve 6 (kontrol listeleri, kullanıcılar ve ilk personel) taslağa | KS1-1 | M | Evet (yetki) |
| KS1-5 | panel | Adım 8: tek işlemde yazım, İşlem geçmişi, şube ayrımı testi (§5.7) | KS1-2, KS1-3, KS1-4 | M | Evet (veri bütünlüğü) |
| KS1-6 | panel | Adım 9: davetleri gönder, Bilgisayara kur'a geçiş, konsol satırında kalan işler | KS1-5 | S | Evet (güvenlik) |
| KS1-7 | kasa (Merkez) + panel | Lisans durumunun sihirbazda okunması; şube Uzaktan anahtarı "tanımlı mı" | KS1-6; DS-6, DS-11 | M | Evet |
| KS1-8 | panel | Belge: SUBE.md'ye "Şube sihirbazı" bölümü; asistan bilgisi yeniden üretilir | KS1-6 | S | Hayır |

Franchise rolü gelince (DS-4) adım 6'ya "Şube sahibi" eklenir; ayrı küçük dilim.

## 7. Sahibin karar vereceği sorular

1. Sihirbaz önce hangi durum için yapılsın: kendi açacağınız yeni L'Affogato şubesi mi, franchise şubesi mi? (Ayrı
   işletmeye satış, ayrı panel kurulumu olduğu için bu sihirbazın dışında.)
2. Yeni şubenin menüsü var olan bir şubenin (Tuzla ya da Marina) menüsü kopyalanarak mı başlasın, yoksa boş mu?
3. Kopyalanan ürünlerin fiyatı kaynak şubedeki fiyatla aynı mı başlasın, yoksa "hepsine yüzde şu kadar ekle" gibi bir
   seçenek ister misiniz?
4. Yeni şubenin kasa raporu e-postası kime gitsin? Bugün ayrıca liste girilmezse Tuzla'nın alıcılarına gidiyor.
   Öneri: şubenin kendi listesi, boşsa sihirbaz sorar.
5. Müdür ve personel davetleri şube kaydedilir kaydedilmez mi gitsin, yoksa siz ayrıca "Gönder" deyince mi? Öneri: siz
   deyince.
6. Yeni şubenin kasası 14 günlük denemeyle mi başlasın, yoksa sihirbaz bitince lisansı hemen onaylamak mı istersiniz?
7. Açılış günü ileri bir tarihse, o güne kadar şube panelde (şube seçicide ve Tümü toplamlarında) görünsün mü? Öneri:
   görünmesin.
8. Kontrol listeleri hangi şubeden kopyalansın: Tuzla mı, Marina mı, yoksa hiçbiri mi?
9. Yarım kalan taslak ne kadar saklansın? Öneri: 30 gün.

Sorulmayan (önerilen uygulanır): sihirbazın Yönetim konsolunda olması, taslağın son adıma kadar hiçbir şey yazmaması,
geri alınamayan adımların ayrı onaylı olması, yeni şubenin sitesiz doğması.

## 8. Bu belgede doğrulanmayanlar

- Şubeye özel stok sayım listesi olup olmadığı (E-14): koddan görülmedi, ortak liste varsayıldı.
- Yeni şubenin komisyon (yemek kartı) süresi boşken hangi değerle başladığı (§5.6).
- Şubenin Uzaktan anahtarının tanımlı olup olmadığının panelden okunabileceği (§4); bugün okunacak bir uç görülmedi.
- `branches.active = false` ile şubeyi taslakta tutmak yerine taslak kaydının seçilmesi: kapalı şubenin kasa kurulumu
  ve kasa açılışı listesi bugün reddediyor (`sendBranchInstall` "yalnız açık fiziksel şubede"), bu yüzden kapalı şube
  yolu seçilmedi; açılış gününe kadar gizleme (açık soru 7) için hangi okuyucuların değişeceği taranmadı.
- Kontrol listesi kopyalamanın hangi alanları (hatırlatma saati, fotoğraf kalemleri) taşıyacağı ayrıntılı okunmadı.
- Boylar tahmindir, ölçülmedi.
