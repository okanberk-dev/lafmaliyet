AsilPOS (26 Kasım 2026'ya kadar adı LafPOS)

# AsilPOS bağlantısı (kafenin kasası)

Uçlar: `POST /api/pos/gun` (gün sonu), `GET /api/panel/pos/urunler` (ürün maliyetleri),
`GET /api/panel/pos/modpos-gunler` (geçiş gününden önceki eski kasa günleri) ve kasa zincirinin iki okuması
(Faz 3): `GET /api/panel/pos/devir` (bir günün devri, ertesi günün beklenen açılışı) ve
`GET /api/panel/pos/gider-kategorileri` (personelin harcama kategorileri), personel bağlantısının listesi
`GET /api/panel/pos/personel` (LM-4b; aşağıda "Personel bağlantısı"). Şube kurulumu ve kasa açılışı:
`POST /api/asilpos/kurulum`, `POST /api/asilpos/acilis/giris`, `.../bagla`, `.../teslim` (aşağıda "Şube kurulumu",
"Kasa açılışı"). Ekranlar: **Ayarlar ›
AsilPOS (kasa)** (bağlantının durumu, son ret ve onarımı, **AsilPOS'a geçiş günü**, ürüne bağlanamayan adlar) ve geçiş
gününden itibaren **Kasa raporu** (`/panel/kasa`) › **AsilPOS'tan doldur**, **Satışlar** (`/panel/satislar`:
AsilPOS'un ürün satışları, ay toplamı), **Komisyon & hakediş** (kanal kanal satış) ve **Zayi & ikram** (AsilPOS'un
ikramı). Sözleşmenin asıl hâli AsilPOS deposunda (`RiosenBeq/lafpos`)
`docs/03-ENTEGRASYON.md` §3, §4 ve §4.1; bu belge panelin tarafıdır. Formüller, yuvarlama ve hangi toplamın hangi
gövde alanından geldiği iki depoda bayt bayt aynı olan [hesap sözleşmesinde](hesap-sozlesmesi.md) (liste değeri,
indirim, ciro dışı, KDV, banka POS komisyonu, tutarlılık; `tests/hesap-sozlesmesi.test.ts` belgenin özetini sabitler).

**Varsayılan kapalı (sahibin 26 Ekim kararı).** Kafede bugün eski kasa var. "AsilPOS'a geçiş günü" boşken AsilPOS'un
gönderdiği günler saklanır ama hiçbir hesaba, ekrana, göreve, hatırlatmaya, e-postaya ya da ön doldurmaya girmez
(yazılmış Kasa raporu ayrı kayıttır, silinene kadar sayılır);
yalnız Ayarlar'daki AsilPOS kartında "deneme" olarak görünür. Anahtar (`ASILPOS_SYNC_SECRET`) yokken altı uç da 503 döner
ve hiçbir şey yazılmaz. Açma sırası aşağıda, "Açılış sırası".

## Ad değişikliği (teknik)

26 Kasım 2026, sahibin kararı: kasanın adı **AsilPOS** oldu (26 Kasım 2026'ya kadar adı LafPOS); panelde ekran, belge, e-posta,
kod, dosya ve tablo adları yeni adla. Kurulu kasa, canlıdaki eski sürüm (yeni sürümün migration'ı derleme sırasında, eski sürüm hizmet verirken
çalışır) ve geri dönüş bozulmasın diye eski adlar okunmaya devam eder, yazılan değer eski addır; yazımın yeni ada
geçmesi sonraki temizlik PR'ının işidir (kasa kaynağı ve gün sonunun göndereni L12 aşama 1'den beri yeni adla yazılır,
[planlar/L12-DARALTMA.md](planlar/L12-DARALTMA.md)). Eski adlar tek yerde: `src/lib/asilpos/eski-adlar.ts`
(`tests/asilpos-adi.test.ts` başka yerde eski ad bırakmaz).

- **Uçlar:** `POST /api/lafpos/kurulum` ve `GET /lafpos/indir/<kod>` kalıcı olarak kalır, yeni yollar
  `/api/asilpos/kurulum` ve `/asilpos/indir/<kod>` aynı işleyiciyi (ve aynı IP sınırını) kullanır; yeni bağlantılar
  yeni yolla gider. `/api/pos/*` ve `/api/panel/pos/*` hiç değişmedi.
- **Ortam:** `ASILPOS_SYNC_SECRET` (ve isteğe bağlı `ASILPOS_CLOUD_*`, `ASILPOS_SITE_*`, `ASILPOS_KURUCU_URL`) önce okunur,
  yoksa eski adı: `ASILPOS_*` yerine `LAFPOS_*` (`src/lib/asilpos/env.ts`); kartlar hangi adın tanımlı olduğunu söyler. Sahip
  Vercel'de yeni adları aynı değerlerle ekleyip yeniden yayınlar, kart yeni adı söyleyince eskileri siler.
- **Tel:** gövdenin `source`'u `"lafpos"` ya da `"asilpos"`, Pavo kıyasının kasa kartı `lafposCard` ya da `asilposCard`
  kabul edilir; devrin `nextOpening.source`'u ve kasaya giden Uzaktan anahtarları (`LAFPOS_CLOUD_URL`,
  `LAFPOS_CLOUD_SECRET`) eski adla gider (kurulu kasa yenisini tanımaz; `surum` özeti değişmez). Mağaza ve yurt dışı
  şubesi kendi anahtarıyla bağlanır, o `ASILPOS_CLOUD_SUBE_SECRET` adıyla gider ([Şubenin Uzaktan anahtarı](#şubenin-uzaktan-anahtarı-mağaza-ve-yurt-dışı-21-aralık-2026)).
- **Veritabanı (migration 0098, yalnız genişletme):** `lafpos_installs` ve `lafpos_day_ends` yeni adına taşındı
  (`asilpos_installs`, `asilpos_day_ends`), eski adla görünüm (view) kaldı; `cash_outs.asilpos_id` ve
  `pos_daily_sales.asilpos_service` eklendi, tetikleyici eski sütunlarla eşit tutar; kasa kaynağının CHECK'i iki değeri
  de kabul eder. `branches.pos_source` ve `pos_day_reports.source` L12 aşama 1'den beri `'asilpos'` yazılır, eski
  satırların `'lafpos'`'u okunurken yenisine çevrilir (ekranda AsilPOS; kaynağa göre süzme SQL'de değil, okunduktan
  sonra). Öbür saklanan değerler eski adla yazılır, okunurken yenisi de tanınır: `integration_state` `'lafpos'`,
  `settings` `lafposGecisGunu`, şube ayarı `pos.lafpos`, `notification_log` önekleri (`lafpos-gun:` …), yazar adları
  `"LafPOS"` ve `LafPOS (otomatik)` (ekranda AsilPOS). Danışma kilitleri, kurulum kodunun şifreleme amacı (`lafpos-kurulum`) ve Resend'in yinelenme önekleri
  kalıcı olarak eski adla.
- **Kâğıt:** fotoğraf okuması iki adı da tanır (eski kasanın kâğıdı; banka kısmının kıyas başlığı AsilPOS #189'a kadar
  `PAVO - LAFPOS KARŞILAŞTIRMA`, sonra `PAVO - ASILPOS KARŞILAŞTIRMA`: istemler ve kodla okuma ikisini de bilir).
- Asistanın eski kartları (`lafpos` etkisi), eski araç adı (`lafpos_durumu`) ve Ayarlar'ın eski çapası (`#lafpos`)
  çalışır.

## İş bölümü (26 Ekim 2026)

AsilPOS, site (laffogato) ve bu panel tek işletme sisteminin üç parçasıdır (karar: AsilPOS deposunda
`docs/06-TEK-SISTEM.md`): ürünlerin tek kaynağı sitenin yönetim paneli, satışın ve kasanın kaynağı AsilPOS,
**maliyet, reçete, stok ve muhasebenin kaynağı bu panel**. AsilPOS maliyeti buradan okur
(`GET /api/panel/pos/urunler`), gün sonunu buraya iter (`POST /api/pos/gun`). Kasiyer AsilPOS'ta kör kasa
sayar (`kasa.rakam` yetkisi kapalı): beklenen tutarı ve farkı görmez; fark ve Z bu panelin Kasa raporuna gelir, orada
da yalnız yöneticiye görünür (personele kör; aşağıda "Gün sonu otomasyonu" › Kör kasa).

## Neden

AsilPOS, eski kasanın yerine geçen kafe kasasıdır. Kafenin içindeki bir makinede çalışır ve internetten erişilemez; bu
yüzden panelin öteki bağlantılarındaki "imzalı ping, sonra imzalı çekme" burada yoktur. AsilPOS her iş gününü
kapanışta bir kez **iter**; gün sonradan düzeltilirse aynı günü yeniden gönderir (aynı gün, aynı Z no ile öncekinin
yerine geçer).
İnternet yoksa gönderim AsilPOS'un giden kutusunda bekler, sonra gider.

- Günün ürün satışı geçiş gününden itibaren aylık maliyet modeline girer ve eski kasanın elle yüklenen aylık listesinin
  yerini alır: Satışlar, Tutarlılık, Ürünler, Analiz, Genel bakış (aşağıda, "Günlük satış").
- Geçiş gününden itibaren günün Z özeti Kasa raporunda form açılırken kendiliğinden yazılır; personel yine bakıp
  gönderir, eski kasanın Z'sini elle yazmaz. Gönderilmiş rapor AsilPOS'tan farklıysa kayıtlı rapor, e-posta, WhatsApp ve zil
  söyler; satışlı AsilPOS günü "Kafe kapalıydı"nın kanıtıdır.
- Geçiş gününden itibaren ödeme türleri kanal kanal Komisyon & hakediş'in satışı olur (yemek kartı ve platform başına
  gerçek oran ve beklenen hakediş; aşağıda, "Komisyon"); ikram AsilPOS'ta işaretlenir, kayıtlı tüketime ve kasa
  e-postasına oradan girer (aşağıda, "İkram").
- Panel AsilPOS'a ürünlerin reçete maliyetini verir (patronun kârlılık ekranı için; personel görmez).

## Nasıl çalışır

```
AsilPOS (kafede)                                  ladmin.laffogato.net (bu panel)
───────────────                                  ──────────────────────────────
gün sonu (ve düzeltme)
  └─ giden kutusu: POST /api/pos/gun  ────────▶  anahtar → boyut → imza → gövde
     {version, source, date, z, lines,             └─ tek işlem, günün danışma kilidi:
      ikram, payments} (imzalı)                        ├─ kayıtlı Z no başkaysa: 409, hiçbir şey yazılmaz
                                                       ├─ pos_day_reports: günün özeti (yenisi eskisinin yerine)
                                                       ├─ pos_daily_sales: günün satırları silinir, yenisi yazılır
                                                       └─ cash_outs: kasa hareketleri satır satır (Faz 3, sayılan gün)
     ◀── 200 {ok, date, lines, matched, unmatched, counted, switchDay, nextOpening, staff?} · 400 {error, field} · 409 {error, date, zNo} · 409 {error: "wrong_branch", sube, expected} · 409 {error: "currency_mismatch", currency, expected} · 401 · 413 · 503 · 503 {error: "currency_not_ready", currency}
                                                    └─ sonuç integration_state › 'lafpos' satırına (Ayarlar › AsilPOS kartı)

GET /api/panel/pos/urunler (imzalı)  ─────────▶  maliyet modelinden siteye bağlı ürünler; v=2 diyen kafe
                                                 kasasına bağlı olmayanlar da (siteMenuId yerine id)
     ◀── {version: 1, now, items: [{siteMenuId, slot, name, size, costMinor, active}]}

GET /api/panel/pos/modpos-gunler?sube=marina  ─▶  geçiş gününden önceki eski kasa günleri (kasa raporu, föy) ve
    (imzalı; günde en çok bir kez)                 dönemin eski kasa ürün listesi (tek blok ve ay ay); hiçbir şey yazılmaz
     ◀── {version: 1, now, sube, switchDay, days, urunler, urunlerAylik} · 400 {error, field} · 409 {error: "wrong_branch", sube, expected} · 401 · 503
GET /api/panel/pos/devir?date= (imzalı) ──────▶  günün Kasa raporu ya da AsilPOS'un sayımı (Faz 3)
     ◀── {version: 1, date, nextOpening: {amount, source} | null}
GET /api/panel/pos/gider-kategorileri (imzalı) ▶  personelin seçebildiği gider kategorileri (Faz 3)
     ◀── {version: 1, now, items: [{id, name, section}]}
GET /api/panel/pos/personel?sube=marina ──────▶  şubenin bu ay / geçen ay maaş satırları (LM-4b; bağlantı ekranı isteyince)
     ◀── {version: 1, now, sube, items: [{ref, name, active, account}]} · 400 {error, field} · 409 {error: "wrong_branch", sube, expected} · 401 · 503
POST /api/panel/pos/gun-fotografi (imzalı) ────▶  gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1; aşağıda "Kasanın gün sonu fotoğrafı")
     ◀── {ok, date, photoId, yeni, durum, var, okuma} · 400 · 401 · 403 · 409 · 413 · 429 · 503
GET /api/panel/pos/gun-fotografi?date= (imzalı) ▶ günün fotoğraf durumu {version: 1, date, tur, durum, istenir, var, etiket, beko, sinir}
```

### Gün sonu: `POST /api/pos/gun`

Gövde katı JSON, en çok 256 KB. Tutarlar günün para biriminin ana birimindedir (`currency`; yoksa TRY): Türkiye'de TL
(iki ondalık; fazlası yuvarlanır). Ciro ve menü değeri KDV dahil:

| Alan | İçerik |
|------|--------|
| `version` | `1`; başka sürüm reddedilir |
| `source` | `"lafpos"` (kasa bunu gönderir; panel `"asilpos"`'u da kabul eder) |
| `sube` | İsteğe bağlı: kasanın şube kimliği (2-24 karakter, küçük harfle başlar: harf, rakam, tire); AsilPOS'un şubesi (kütükten; bugün `marina`) değilse gün yazılmaz, 409 `wrong_branch` (aşağıda "Şubeler"). Eski kasa göndermez |
| `currency` | İsteğe bağlı (KP-8, 9 Aralık 2026): günün para birimi, ISO 4217 biçiminde üç büyük harf (`TRY`, `KES`). Yoksa TRY sayılır; Türkiye'nin kasası göndermez. Biçim bozuksa (`try`, `TRYX`, `null`) 400 `{ error: "invalid", field: "currency" }`; tanınmayan ya da günü henüz kabul edilmeyen birim 503, şubeninkiyle uyuşmayan 409 (aşağıda "Para birimi"). Gün özetine (`dayHash`) girmez |
| `date` | İş günü `YYYY-MM-DD` (gün 05:00'te döner, Kasa raporuyla aynı kural); bugünün iş gününden sonrası reddedilir |
| `z` | `zNo`, `receipts`, `zTotal`, `cash`, `card`, `mealCard`, `online`, `other`, `offRevenue`, `discounts`, `openingCash`, `cashOut` (harcama), `countedCash` (sayılmadıysa `null`), `handedOver` (gün içindeki teslim), `cashDiff` (`null` olabilir); isteğe bağlı (yazılmayabilir ya da `null`): `cashIn` (≥ 0; nakit satış dışında çekmeceye giren: giriş, nakit müşteri tahsilatı ve nakit bahşiş; yoksa 0 sayılır; Kasa raporunda "Gün içinde kasaya giren"), `expectedCash` (AsilPOS'un olması gereken nakdi), `cardTips` ve `cardCollections` (kartla bahşiş ve kartla cari tahsilatı; aşağıda "Kart") |
| `lines[]` | `posName`, `siteMenuId` (`null` olabilir), `slot` (`"M"`, `"L"` ya da `null`), `qty`, `revenue`, `isService`; bir POS adı günde bir kez |
| `ikram[]` | `posName`, `siteMenuId`, `slot`, `qty`, `menuValue`, `reason` (en çok 200 karakteri saklanır) |
| `payments[]` | `name`, `zField` (`cash`, `card`, `meal_card`, `online`, `other`), `channel` (komisyon anahtarı: `pluxee`, `multinet`, `edenred`, `setcard`, `metropol`, `yemeksepeti`…; `null` olabilir), `count`, `amount` |
| `bankPos` | İsteğe bağlı: Pavo'nun banka gün sonu ve AsilPOS kıyası (`status`, `batchNo`, `at`, `pavoCard`, `lafposCard`, `diff`, `acquirers[]`, `message`; Faz 2: `errorCode`, cihazın hata kodu, ör. `"5085"`, alındıysa `null`; aşağıda "Pavo – AsilPOS kart karşılaştırması"). Okunamazsa gün yine yazılır |
| `bankPosPending` | İsteğe bağlı (AsilPOS, 25 Kasım 2026): Pavo'nun banka gün sonu bu gün için sürüyor ya da birazdan başlayacak mı. `false` gün sonu e-postası Pavo'yu beklemez, `true` en çok 2 dakika bekler ("Pavo'yu bekler"); yoksa önceki günün sonucuna bakılır. Okunamazsa yok sayılır |
| `revision` | Faz 2: bu tarihin kaçıncı gönderimi (1'den; AsilPOS'tan 200 almış gönderimler + 1). `pos_day_reports.revision` ve sürüm geçmişi |
| `correction` | Faz 2: `{ kind: "reopen" \| "recount", reason }`, yalnız düzeltmeden sonraki ilk kabul edilen gövdede (gün yeniden açıldı ya da kapandıktan sonra sayım değişti); sonraki gönderim (Pavo sonucu) taşımaz, kayıtlı düzeltme silinmez |
| `offDevice` | Faz 2: `{ card, cash }`, mali fişi yazarkasada kesilmeyen satış ödemeleri (bahşiş hariç) |
| `refunds[]` | Faz 2: `amount`, `zField`, `name` (ödeme türünün adı, kişi değil), `channel`, `reason` (200 karakter); günün iptal edilen ödemeleri, en çok 2000. İsteğe bağlı `kind`: `"tahsilat"` aynı gün iptal edilen açık hesap (cari) tahsilatı, `"odeme"` satış ödemesinin iptali; alan yoksa ödeme iptali sayılır. Kasa (KS38'den) yalnız tahsilat iptalinin satırına `"tahsilat"` yazar; satış ödemesinin iptali alansız gider (kafenin gövdesi değişmesin diye), `"odeme"` kasadan gelmez ama panel okur. KS38'den önceki kasa alanı hiç yazmaz, tahsilat iptali de ödeme iptali görünür. Tanınmayan değer yalnız alanı düşürür (satır ödeme iptali kalır, yolu günlüğe `refunds.N.kind`) |
| `iptal[]` | Faz 2: `posName`, `siteMenuId`, `slot`, `qty`, `listValue`, `prepared`, `reason` (200 karakter), `refund`; günün iptal edilen kalemleri (ana ürün ve ek ayrı parça, satırla aynı ad), en çok 2000. Hazırlanmış (`prepared`) iptal zayi tüketimidir (aşağıda "Faz 2 alanları") |
| `z` (Faz 2) | `listValue` (liste değeri: satılan + ikram + ödenmez, servis dahil, zayi hariç), `ikramTotal`, `odenmezTotal`, `zayiTotal` (türe göre liste değeri), `vat[]` (`{ rate, code?, base, vat }`, günün KDV dökümü; `code` vergi kodlu şubede, gün ayrıntısının etiketinde "KDV C %0"), `openedAt`, `closedAt` (ISO), `okcZNo` (yazarkasanın mali Z no'su, metin; yoksa `null`) |
| `lines[]` (Faz 2) | `gross` (indirimden önceki liste değeri; Σ(`gross` − `revenue`) = `z.discounts`), `isAddon` (birleşen satırda ek parçası var), `listPrices` (şube fiyatı, 24 Kasım 2026: satılan parçaların dondurulan liste birim fiyatları ve adetleri, en çok 20) |
| `lines[]`, `ikram[]`, `iptal[]` (POS-KİMLİK, 3 Aralık 2026) | `saleItemId`: panelin satış kalemi kimliği (menü ucunun `items[].id`'si; metin `"184"` ya da sayı `184`; yoksa `null` ya da hiç yazılmaz). Ürün önce bununla ve satırın `slot`'uyla bulunur; kimliği göndermeyen eski kasa ve panelde bulunmayan kimlik (olmayan boy dahil) bugünkü sırayla çözülür. Bozuk gelirse yalnız alan düşer, günlüğe yolu yazılır (`lines.N.saleItemId`, `ikram.N.…`, `iptal.N.…`), gün 400 almaz. **Kimlik gönderen kasanın kuralları:** (1) iki boylu üründe (menü ucunda `productIdL` dolu) `slot`'u (`M` / `L`) site bağı olmasa da yazar; boysuz (`slot: null`) satır yalnız tek boylu kalemde kalemle bulunur, iki boylu kalemde bugünkü sıraya düşer (boy bilinmeden L satışı M'ye yazılmaz). (2) Ek parçası satırına (EXTRA SHOT, SYRUP, ALTERNATİF SÜT; `isAddon`) ana kalemin kimliği yazılmaz; panel `isAddon` satırında kimliği yok sayar. (3) Aynı adla birleşen parçalar farklı kalemlerden geliyorsa birleşen satıra kimlik yazılmaz (`null`); kimlik yalnız tüm parçalar aynı kalemse taşınır |
| `lines[]` (KP-20b, 17 Aralık 2026) | `perakendeId`: panelin perakende ürün kimliği (`perakende_urunler.id`), **tam sayı** (`184`); yalnız mağaza kasası ve yalnız panelden gelen mağaza ürününün satırında yazar (kasada `r184` → 184), kasada açılmış ürünün, kafe kaleminin, ek parçasının ve hizmetin satırında alan hiç yoktur (gelirse panel ek parçası ve hizmet satırında yok sayar); kafenin gövdesinde hiç yoktur. `ikram[]` ve `iptal[]` taşımaz. Bozuk gelirse (sıfır, eksi, ondalık, metin, taşan) yalnız alan düşer, günlüğe yolu yazılır (`lines.N.perakendeId`), gün 400 almaz. Satırın bağlanışı aşağıda "Mağaza satırı" |
| `ikram[]` (Faz 2) | `kind` (`ikram`, `odenmez`, `zayi`), `personKind` (yalnız ödenmezde: `personel`, `musteri`, `patron`; yoksa `null`) |
| `z` (Faz 3) | `expectedOpening` (açılışta beklenen nakit, önceki gerçek günün devri; bilinmiyorsa `null`), `openingDiff` (açılış − beklenen, **işaretli**; beklenen yoksa `null`), `openingReason` (farkın nedeni, en çok 200 karakter; yoksa `null`), `openingCorrection` (yalnız açılışı gün içinde düzeltilmiş günde: kasanın metni, en çok 200; aşağıda "Açılış nakdi düzeltmesi"). Aşağıda "Faz 3: kasa zinciri" |
| `cashMoves[]` | Faz 3: `id` (hareketin ULID'i, 26 karakter Crockford base32; aynı gün yeniden gönderilince aynı), `kind` (`harcama`, `teslim`, `giris`), `amount` (> 0), `description` (en çok 200, boş olabilir), `at` (ISO; takvimde olan an, "…T25:99" listeyi düşürür), `categoryId` (harcamanın panel gider kategorisi ya da `null`), `recipient` (25 Kasım 2026; yalnız teslimde ve yazılmışsa: paranın verildiği kişi ya da yer, yalnız ad; satırın "Kime"si olur, en çok 60; bozuk gelen yalnız bu alanı düşürür); günün kasa hareketleri yazıldığı sırayla, hareketsiz günde `[]`, en çok 2000; aynı kimlik iki kez geçemez. Hareketi yazan kişi gelmez. Harcama ve teslim "Kasadan çıkanlar"a satır olur, giriş olmaz (aşağıda "Kasadan çıkanlar AsilPOS'tan") |
| `companyCardExpenses[]` | AsilPOS 0.35.0 (6 Aralık 2026, sahibin isteği "harcamaya kredi kartı da ekle, kasadaki şirket kartı yaz"): şirket kartıyla ödenen harcamalar, alanları `cashMoves` satırınınki gibi (`id`, `amount`, `description`, `at`, `categoryId`; tür yok). Kasadan çıkmadıkları için `cashMoves`'ta ve `z.cashOut`'ta yoktur; **yalnız böyle harcama varken** gelir. Bozuk gelen yalnız bu alanı düşürür. Aylık harcamalar'a "Kart" ödemesiyle yazılır, Kasadan çıkanlar'a girmez (aşağıda "Şirket kartıyla ödenen harcama") |

- **Beyaz liste.** Yalnız tablodaki alanlar okunur ve saklanır; bilinmeyen alan atılır (müşteri ya da personel adı
  gelse de yazılmaz). Her alan yazılmalıdır (sonradan gelen `sube`, `bankPos`, `z.cashIn`, `z.expectedCash`,
  `z.cardTips`, `z.cardCollections`, Faz 2 ve Faz 3 alanları dışında: eski AsilPOS göndermez, gövdesi yine geçer); boş
  olabilenler `null` gelir. **Faz 2 ve Faz 3 alanları hiçbir zaman 400 almaz** (`src/lib/asilpos/day.ts` › `soft`: `.optional()`
  ve `.catch(undefined)`): bozuk gelen alan yazılmaz, gün yazılır, günlüğe `[asilpos] okunamayan alanlar yazılmadı`
  düşer (400 AsilPOS'ta kalıcıdır; saklanan jsonb aynı şemayla yeniden okunduğu için zorunlu alan eski günleri sessizce
  düşürürdü). Ortak örnekler: altın gövde `tests/fixtures/asilpos-gun.golden.json` ve kabul günü
  `tests/fixtures/kabul-gunu-2026-11-22.json` (ikisi de AsilPOS'taki aynı adlı / karşılığı dosyanın bayt bayt kopyası).
- **Denetim sırası:** anahtar yoksa `503 {"error":"not_configured"}` (veritabanı kapalı, anahtarlar okunamıyorsa
  `500 {"error":"server_error"}`; panel yeni sunucusuna taşınırken yazılamıyorsa `503 {"error":"tasiniyor"}` ve
  `Retry-After`: kasa ikisinde de günü saklar, yeniden gönderir); gövde 256 KB'tan büyükse
  `413 {"error":"too_large"}`; imza yok, yanlış ya da 5 dakikadan eski / ileriyse `401 {"error":"unauthorized"}`
  (ayrıntı verilmez); gövde sözleşmeye uymazsa `400 {"error":"invalid","field":"lines.3.qty"}` (ilk sorunlu alanın
  yolu; gövde okunamazsa `body`); kasa başka şubeye ayarlıysa `409 wrong_branch` (aşağıda "Şubeler"); para birimi
  hazır değilse `503 currency_not_ready`, şubeninkiyle uyuşmuyorsa `409 currency_mismatch` (aşağıda "Para birimi"); o
  güne panelde başka bir Z no ile yazılmış gün sonu varsa
  `409 {"error":"z_conflict","date":"2026-10-26","zNo":127}` (`zNo` paneldeki Z'nin numarası). Yazılınca
  `200 {"ok":true,"date":"2026-10-26","lines":42,"matched":40,"unmatched":["PUMPKIN CHAI LATTE"],"counted":false,"switchDay":null,"nextOpening":null}`:
  `matched` ürüne, hizmete ya da şubenin perakende kataloğundaki ürüne bağlanan satır sayısı, `unmatched` bağlanamayan POS adları (çok satılan önce, en
  çok 50; AsilPOS bağlantı ekranında gösterebilir), `counted` günün hesaplara girip girmediği (gün geçiş gününden önce
  değilse `true`), `switchDay` paneldeki geçiş günü (`null`: seçilmedi, eski kasa geçerli). AsilPOS (#159'dan beri) 200'ü
  yalnız gövdede `ok: true` ve gönderdiği `date` varsa gönderildi sayar; yoksa (araya giren bir giriş ya da bakım
  sayfası) günü gönderilmiş işaretlemez, yeniden dener. Bu iki alan kaldırılmaz; ötekileri durum ekranı için okur,
  eski AsilPOS onları görmez. Faz 2 alanları (aşağıda) 200'ün gövdesini değiştirmez; 200 yalnız kabul edilen gövdenin
  yazıldığını ve sürüm geçmişine girdiğini söyler. Faz 3'ten (23 Kasım 2026) 200 `nextOpening`'i de taşır: ertesi
  günün beklenen açılışı (`{ "amount": 1279.5, "source": "kasa_raporu" | "lafpos" }`, TL) ya da `null` (aşağıda "Faz 3:
  kasa zinciri"); okunamazsa alan yazılmaz, yanıt yine 200. Veritabanı yazamazsa
  `500 {"error":"server_error"}` (AsilPOS yeniden dener). Reddedilen istek gün sonundan hiçbir şey yazmaz; sonucu
  yalnız durum satırına düşer (aşağıda, "Durum ve onarım").
- **Aynı gün aynı Z no ile yeniden gelince** (düzeltme ya da yeniden deneme) tek işlemde günün özeti yenisiyle
  değişir, satırları silinip yenisi yazılır; öteki günlere dokunulmaz. Aynı anda iki gönderim günün danışma kilidinde
  (`pg_advisory_xact_lock(hashtext('lafpos-gun:<şube>:<gün>'))`, şube `marina`) sırayla yazılır, biri bütünüyle kalır.
  Kabul edilen her gövde sürüm geçmişine bir satır yazar (aşağıda "Sürüm geçmişi").
- **Aynı gün başka bir Z no ile gelirse** öncekinin yerine geçmez (önceki Z'yi ve günün satırlarını sessizce silerdi):
  kilidin altında kayıtlı Z no'ya bakılır, farklıysa `409 z_conflict`, hiçbir şey yazılmaz. AsilPOS da aynı tarihle iki
  gün açmaz; bu ikinci kilittir.
- **Ürün** satır satır bulunur (`src/lib/asilpos/day.ts` › `resolvePosLine`): AsilPOS'un hizmet satırı (karaoke) ürüne
  bağlanmaz; sonra panelin satış kalemi ve boyu (POS-KİMLİK: `saleItemId` + `slot`; `buildSaleItemIndex`, menü ucunun
  yuva kuralı `slotRows`; ad ne olursa olsun bulunur, yeni ya da adı değişen ürün "Eşleşmedi" düşmez. Boysuz satır yalnız
  tek boylu kalemde; bağsız kalem yalnız L satırına indiyse `M` satırı kalemle bulunmaz; ek parçası satırı kimliği yok
  sayar; siteye bağsız satırın adı Satışlar'da HİZMET'e eşleştirildiyse kalem adımı atlanır, yöneticinin kararı ezilmez);
  sonra sitenin kalemi ve boyu (`products.site_menu_id` + `site_menu_slot`, [SITE-MENU.md](SITE-MENU.md));
  bulunmazsa POS adı eşleştirmesi (`pos_mappings`, `posMatchKey`: büyük / küçük harf ve I / İ farkı yok; eski kasadan
  öğrenilmiş eşleştirmeler ve HİZMET işareti çalışmaya devam eder). Hiçbiri yoksa satır ürünsüz kalır; sitenin kalemi
  ve boyu satırla saklanır. **Sonradan bağlama** (denetim E-33, `src/server/asilpos/rematch.ts`): ürün Ürünler › Site
  menüsü'nde o kaleme bağlanınca ya da POS adı bir ürüne eşleştirilince (Satışlar'ın eski kasa ya da AsilPOS satırı,
  Ayarlar › AsilPOS › **Bağla**) o kalemle ya da adla (posMatchKey) gelmiş ürünsüz satırlar, AsilPOS günü yeniden
  göndermeden bağlanır. Bağlı satırın ürünü bu yolla değişmez (Satışlar'da bir ayın adla bağlanmış AsilPOS satırının
  ürünü elle değiştirilir, aşağıda). AsilPOS'un hizmet işaretiyle, panelin satış kalemiyle (kimlik satırla
  `pos_daily_sales.sale_item_id` olarak saklanır; göç 0117, yalnız ekleme) ya da sitenin bağlı kalemiyle gelen satır her
  gün sonunda (düzeltme ve Pavo sonucuyla gelen yeniden gönderim dahil) yine öyle yazılır; bu yüzden Satışlar'da başka
  ürüne bağlanmaz, eylem düzeltmenin yerini söyler (Ürünler'de kalemin satırı, Ürünler › Site menüsü ya da AsilPOS'taki
  hizmet işareti; `src/server/actions/sales.ts` › `refuseUnstableMatch`). Siteye bağsız kalem satırını HİZMET yapmak
  kalıcıdır, reddedilmez. Zaman kuralı: gün sonu satışının ürünü yazım anında sabitlenir; ikram ve iptal (zayi) satırı
  ise her okumada güncel kalem ve site bağıyla çözülür (`src/server/data/asilpos-ikram.ts`), satır sonradan başka kaleme
  geçerse geçmiş günün ikram ve zayi tüketimi de değişir.
- **Başka para birimiyle çalışan şubenin satırı** (Kenya) bu adımların hiçbirinden geçmez ve panelin ürününe bağlanmaz: kalem, site
  ve ad yolu Türkiye'nin ürününe ve reçetesine götürür (perakende kimliği taşıyan mağaza satırı şubenin kataloğuna bağlanır,
  aşağıda "Mağaza satırı"). Kasanın hizmet işareti korunur; ad hafızası o satıra uygulanmaz,
  elle bağlama reddedilir, ikram ve stok defteri de okurken çözmez (P7; ayrıntı [SUBE.md](SUBE.md#ad-eşlemesi-ve-yabancı-şube-p7-11-aralık-2026)).
- **Mağaza satırı** (KP-20b, 17 Aralık 2026; kasanın payı AsilPOS deposunda docs/03-ENTEGRASYON.md §4 `lines[].perakendeId`):
  `perakendeId` taşıyan satır yukarıdaki adımların hiçbirinden geçmez (kalem, site ve ad yolu panelin Türkiye ürününe
  götürür; para birimi ne olursa olsun, Türkiye'deki mağazada da). Kasanın gönderdiği kimlik satırla olduğu gibi saklanır
  (`pos_daily_sales.perakende_kimligi`, yabancı anahtarsız): kabul de edilse reddedilse de, şubenin iş türü ne olursa olsun;
  ek parçası ve hizmet satırında kimlik yok sayılır (sütun boş, satır bugünkü yoldan), kimliksiz ya da bozuk kimlikli satırda
  boş. Kimlik **satırın kendi şubesinin** perakende kataloğundaysa (arşivdeki ürün de; `src/server/perakende/gun-satiri.ts`)
  satır o ürüne bağlanır: `perakende_urun_id` dolar, `product_id` boş kalır. Başka şubenin ürünü ya da olmayan ürün
  reddedilir: satır ürünsüz yazılır, kafe adımına da düşmez; günlüğe `[asilpos] perakende kimliği şubenin kataloğunda yok;
  satır ürünsüz yazıldı:` ile gün, şube ve satırın yolu (`lines.2.perakendeId`; kimliğin değeri değil) düşer. Kimlikli satır
  gelince şubenin iş türü bir kez okunur; katalog yalnız iş türü perakende olan şubede okunur (kafe şubesinde her kimlik
  reddedilir, katalog okunmaz; günlükte neden `perakende kimliği yok sayıldı, şube perakende değil`). Kimliği olmayan satır
  bugünkü gibi çözülür (yabancı para birimli şubede ürünsüz, Türkiye'deki mağazada kafe adımlarıyla). Kataloğa bağlı satır
  200 yanıtının `matched`'ına girer, `unmatched`'ta yoktur; reddedilen satır `unmatched`'ta döner (kasa görür).
  **Kimlikli satır** (kataloğa bağlı, reddedilen ya da katalog bağı sonradan düşmüş: ürün silinmez, arşivlenir; bağ yine de
  düşerse `set null`, kimlik kalır) panelin Türkiye ürününe hiçbir yoldan bağlanmaz ve eşleşmemiş sayılmaz: sonradan bağlama
  (`rematch.ts`, sitenin kalemi ve ad; HİZMET de), Satışlar'ın ad eşleştirmesi, önerileri, "Eski ürün" ve "Yeni ürün aç"ın açık
  satır denetimi, Kasada var'ın öbür şube sayımı, Satışlar'ın site seçenekleri, Ayarlar › AsilPOS kartının eşleşmeyen adları
  ve stok defterinin okuma anı bağı ürünsüz satırı `perakende_kimligi`'yle ayırır. Veritabanı da iki kısıtla korur:
  `pos_daily_sales_perakende_kimligi_ck` (kimlikli satırda `product_id` boş) ve `pos_daily_sales_perakende_urun_ck` (katalog
  bağı yalnız kimlikli satırda); ikisi birlikte katalog bağıyla panelin ürününün aynı satırda dolmasını da engeller. Göç
  `drizzle/0138_pos_satir_perakende_urunu.sql` (yalnız ekleme: boş olabilen iki sütun, kataloğa `ON DELETE set null` bağ ve
  iki kısıt; var olan satırlarda boş, Instant Rollback'te eski kod sütunları okumaz ve yazmaz). Kafe günü bayt bayt aynı yazılır
  (satırlar, yanıt, saklanan gövde, sorgu sayısı; iki sütun boş; gün özeti `dayHash` satırları zaten içermez):
  `tests/asilpos-perakende-kimligi.test.ts`, `tests/asilpos-perakende-kimligi-db.test.ts`,
  `tests/asilpos-perakende-kimligi-baglama-db.test.ts`. Yabancı mağazanın brüt marjı bu bağı okur (PN12: ay okuması bağı
  `SalesLine.perakendeBaglari`'na toplar, grup anahtarı değişmez; [PARA-BICIMI.md › Brüt marj](PARA-BICIMI.md#dönüşen-ekranlar)).
  **Satışlar'da "Mağaza ürünü"** (PN07'nin kalanı, 19 Aralık 2026): ay okuması kimlikli günlerin adedini ve cirosunu
  satıra toplar (`SalesLine.perakendeKimlikli`; grup anahtarı değişmez, kimlikli günü olmayan satırda alan hiç yok: kafenin
  veri kümesi bayt bayt aynı). Satırın bütün günleri kimlikliyse motor onu eşleşmeyenlerden ayırır (`MonthSales.perakende`,
  `SalesLineCalc.perakende`): Satışlar'ın tablosunda "Mağaza ürünü" rozeti (düğme değil: ürün seçici açılmaz) ve
  `?durum=magaza` süzgeci, eşleşmeyen kartında "N mağaza ürünü (eşleşmeyen sayılmaz)", kartın ve Genel bakış'ın net satış
  dökümünde ayrı bölüm; toplu öneri uygulanmaz. Aynı satırda kimliksiz gün de varsa (karışık) satırın tamamı, kimlikli
  günleri de içinde, eşleşmeyende kalır (satır bölünmez; adedi ve cirosu tablonun tek satırıdır): kimliksiz günü
  eşleştirilebilir. Kimlikli adet eşleşmeyen dökümünde ve tablonun satırında "N adedi mağaza ürünü, eşleştirilmez" diye
  söylenir (`karisikMagazaAdedi`, `SalesLine.perakendeKimlikli.qty`): Ayarlar › AsilPOS kartı aynı adı yalnız kimliksiz
  günlerin adediyle gösterir, fark buradan okunur; eşleştirilince yalnız kimliksiz günler bağlanır, kimlikli adet ayrı bir
  "Mağaza ürünü" satırı olur. Böylece Satışlar'ın eşleşmeyen sayacı Ayarlar › AsilPOS kartının eşleşmeyen adlarıyla
  aynı ayrımı yapar. Yalnız sınıflandırmadır: mağaza ürününün maliyeti eşleşmeyen satır gibi net ciro × ortalama maliyet
  oranıyla kalır, ay toplamı, maliyet ve kâr değişmez; alış fiyatıyla brüt marj yabancı mağazada PN12'nin kartındadır
  (döküm kataloğa bağlı ve bağsız adedi PN12'nin ayrımıyla söyler). Yurt dışı mağazasının Satışlar'ı ayı
  perakende ürün kimliğine göre toplar ([PARA-BICIMI.md › Mağazanın Satışlar'ı](PARA-BICIMI.md#dönüşen-ekranlar)). Testler
  `tests/satislar-magaza-urunu.test.ts`, `tests/satislar-magaza-urunu-db.test.ts`.
- **Saklanan:** `pos_daily_sales` (gün, şube, POS adı, ürün, sitenin kalemi ve boyu, panelin satış kalemi, adet, ciro, Faz 2'den brüt ve ek
  işareti, hizmet, KP-20b'den mağaza satırının perakende kimliği ve perakende ürünü; `(date, branch_id, pos_name)` benzersiz) ve `pos_day_reports` (gün ve şube başına bir satır: `z`,
  `payments`, `ikram`, `bank_pos`, Faz 2'den `off_device`, `refunds`, `iptal`, `correction`, `revision`, Faz 3'ten
  `cash_moves`; `source`, `received_at`). Faz 2'nin migration'ı `drizzle/0070_lafpos_gun_alanlari.sql` (yalnız ekleme:
  `pos_day_revisions` tablosu, boş olabilen ya da varsayılanlı sütunlar; eski satırlarda boş, gün yeniden gönderilince
  dolar). Faz 3'ün migration'ı `drizzle/0071_kasa_zinciri.sql` (yalnız ekleme: `cash_outs.lafpos_id text` ve benzersiz
  indeksi, 0098'den beri eşi `asilpos_id` ve `cash_outs_asilpos_uq`; `pos_day_reports.cash_moves jsonb`; ikisi de boş
  olabilir, var olan satırlarda boş).
  Migration'lar `drizzle/0040_lafpos_baglantisi.sql` (iki yeni tablo), `drizzle/0041_kasaya_giren.sql` (Kasa raporunun
  "Gün içinde kasaya giren"i: `cash_reports.cash_in double precision NOT NULL DEFAULT 0`; var olan raporlar 0) ve
  `drizzle/0044_lafpos_satir_site_kalemi.sql` (satırın sitedeki kalemi ve boyu: `pos_daily_sales.site_menu_id`, `slot`,
  boş olabilen iki sütun, ve AsilPOS'un hizmet işareti `lafpos_service boolean NOT NULL DEFAULT false`, 0098'den beri eşi `asilpos_service`; yalnız ekleme;
  eski satırlarda boş / false, sonradan bağlama onlarda yalnız POS adıyla çalışır, gün yeniden gönderilince dolar). 0040 26 Eki 2026'da
  canlıya uygulandı; yeniden üretilmez (`tests/migrations.test.ts` günlükteki zamanını kilitler). Yalnız ekleme: Instant Rollback'te
  eski kod sütunu okumaz, yazdığı raporda 0 kalır; yalnız girenli bir raporun olması gerekenini eski kod girensiz
  hesaplar (giren kadar fazla görünür), düzeltme ileri yayınlanır.

#### Para birimi (KP-8, 9 Aralık 2026)

Gövdenin `currency`'si günün para birimidir; alan yoksa TRY (Türkiye'nin kasası göndermez, yanıtı ve gün özeti
değişmez). Şubenin para birimi `branches.currency`'dir (ülkeden gelir); ayrı bir para birimi sütunu ya da göç yoktur.
Denetim `wrong_branch`'tan sonra, yazımdan önce yapılır (`src/server/asilpos/ingest.ts` › `currencyRejection`); üç retin
üçünde de hiçbir şey yazılmaz (gün, sürüm geçmişi, satış satırı, stok, Kasadan çıkanlar, denetim kaydı, bildirim):

1. **Kabul kapısı önce.** Şubenin para birimi `GUN_KABUL_PARA_BIRIMLERI`'nde değilse ya da gövdenin para birimi panelin
   tanımadığı bir kodsa (`src/lib/sube-tipi.ts` `PARA_BIRIMLERI`'nde yok; ör. `USD`):
   `503 {"error":"currency_not_ready","currency":"USD"}` ve `Retry-After: 3600` (`currency`: hazır olmayan birim, tanınmayan
   kod ya da şubeninki). Kapı `src/lib/asilpos/day.ts`'te bir kod sabitidir, ayar değildir. P12'den (16 Aralık 2026) beri
   şube açılabilen para birimlerinin kendisidir (`GUN_KABUL_PARA_BIRIMLERI = SUBE_ACILABILIR_PARA_BIRIMLERI`, bugün TRY ve
   KES): şube açılabilen her para biriminin günü Türkiye'ninkiyle aynı yoldan kabul edilir. Yeni para birimi şube açılış
   kapısına girince günü de kabul edilir; para sızıntısı taraması (`tests/para-sizinti-gun-db.test.ts`) o birimin fikstürünü
   ister (genellik bekçisi).
2. **Uyuşmazlık.** Gövdenin para birimi (yoksa TRY) şubeninkinden başkaysa
   `409 {"error":"currency_mismatch","currency":"TRY","expected":"KES"}`. Alansız (TRY sayılan) gövde KES şubesinde de 409
   alır (P12'den önce kapı önce geldiği için 503'tü); TRY şubesine KES gönderen kasa da 409 alır.
3. **Kesirsiz para biriminde küsurat.** Şubenin para birimi kesirsizse (KES; `ULKELER[…].kesir` 0) günün para alanları
   (Z'nin tutarları, ödemeler, satış satırlarının cirosu, kasa hareketleri, şirket kartı harcamaları, yazarkasadan geçmeyen,
   ödeme iptalleri, önceki gün iadelerinin toplamı, nakdi ve yolları; KDV dökümü ve iadenin belgeleri hariç, `posDayTutarlari`) tam sayı olmalıdır; değilse `400 {"error":"invalid","field":"lines.6.revenue"}` (ilk alanın yolu;
   hepsi günlüğe, değer yazılmaz). Otomatik kasa raporu kasa formundan geçmeden yazılır: küsurat sessizce yuvarlanmaz.
   Türk lirasında bu denetim hiçbir şey reddetmez. Kasaya giden gövde sözleşmenin öteki 400'leriyle aynıdır (ayrı neden
   kodu yok); panel retin durum kaydına nedeni (`reason: "kesir"`) ve şubenin para birimini (`expected`) ayrıca yazar
   (20 Aralık 2026; `EndpointResult.kayit`, yanıta girmez). Ayarlar › AsilPOS kartı "Gün sonunda küsuratlı tutar var
   (26 Ekim): ilk alan lines.6.revenue. Şubenin para birimi (Kenya şilini) kesirsiz, tutarlar tam sayı olmalı …", zil
   "Nairobi gün sonu alınamadı: küsuratlı tutar" der; nedensiz eski kayıt ve sözleşme hatası bugünkü metinle.

**Kapı açıldıktan sonra (P12).** Kasanın kuyruğunda 503 ile bekleyen Kenya günleri kendiliğinden gelir (kasa üstel
beklemeyle en çok yaklaşık 4 saatte bir dener) ve şubenin geçiş gününden itibaren sayılan gün olur: geçiş günü (Ayarlar ›
AsilPOS kartı, Yönetim konsolu) doğru olmalıdır. Kabul edilen günün kasa raporu, gün sonu e-postası ve satışları şubenin
para biriminde yazılır (otomatik raporun notu `day.para` ile); şubenin ülkesi TR değilse gelmeyen Banka POS (Pavo) ve
yazarkasa belgesi eksik sayılmaz, gün sonu fotoğrafı istenmez (gelirse bugünkü kural işler; ayrım Şube ayarları'nın cihaz
listesiyle aynı, `turkiyeCihaziOf`). Satışlar'da AsilPOS'un ay satırları salt okunurdur; Ayarlar › AsilPOS kartı yabancı
para birimli kasanın gününde Z tutarını yazmaz ve bağlanmayan adlar listesi yerine "Bu şubenin satırları ürüne bağlanmaz"
der.

**Neden 503.** Kasa 400, 413 ve 422'yi ve öteki 409'ları kalıcı ret sayar: günü 365 gün park eder ve patrona alarm gönderir
(`wrong_branch` günde bir yeniden denenir). Para biriminin iki reti günü kaybettirmez (kasa 0.6x, AsilPOS deposu
server/sync/lafmaliyet.ts): 503 `currency_not_ready` geçicidir, üstel beklemeyle kendiliğinden yeniden denenir ve
`Retry-After` beklemeye taban olur; 409 `currency_mismatch` park edilmez, alarm çıkmaz, günde bir ve şube profili gelince
yeniden gönderilir. Küsurat reti (400 `invalid`) ise kalıcıdır: kasa kesirsiz birimde tutarı zaten tam sayıya zorlar. Böylece panel o para birimini
kabul etmeye hazır olana dek Kenya'nın günü kasanın kuyruğunda bekler, kapı açılınca kendiliğinden gider; hiçbir gün
kaybolmaz. Kasa iki retin kendi metnini yazar ("bekliyor"; hata sayılmaz). 503'te durum satırına
hiçbir şey yazılmaz (gövdesiz günlüğe `[asilpos] reddedildi 503 currency_not_ready` düşer); 409 `currency_mismatch`
öteki 409'lar gibi Ayarlar › AsilPOS kartında görünür.

**Mobil para.** M-Pesa gibi mobil para yeni bir Z alanı açmaz: ödeme satırı `zField: "other"`, `kind: "mobil"` ile gelir,
`z.other`'ın içindedir. `kind` gün özetine girmez; kabul edilir ve saklanır. Kasa raporunda mobil para ayrı alandır
(P8a-3, `cash_reports.mobile_money`; Diğer'in içindeki pay). P12'den beri şubede mobil para açıksa (`mobilParaAcik`)
kendiliğinden yazılan rapor onu `kind: "mobil"` ödemelerinin toplamından doldurur; toplam Diğer'i aşarsa yazılmaz ve not
nedenini söyler. Elle düzeltilen mobil para sonraki otomatik değerle ezilmez ([KASA-RAPORU.md › Mobil para](KASA-RAPORU.md#mobil-para)).

**Para birimi kilidi.** Şubede para kaydı varken şubenin ülkesi ve para birimi değişmez: "Şubede para kaydı var: ülke ve
para birimi değişmez" (`src/server/actions/branches.ts` › `paraKaydiVar`). Para kaydı, şubeye bağlı ve tutar taşıyan her
kayıttır:

- kasa: kasa raporu, kasa sayımı, Kasadan çıkanlar; AsilPOS gün kaydı, gün sonu durumu ve sürüm geçmişi (gün silinince
  geçmiş kalır, o da sayılır); günün satış satırı; ModPOS kasa föyü ve içe aktarılan ModPOS günleri;
- gelir-gider: aylık satış satırı; Gelir-gider'de elle yazılan aylık ciro, indirim ya da ciro dışı (yalnız açık gün
  sayısı yazılmış ay sayılmaz); gider; sabit gider (kira, faturalar…); tek seferlik yatırım; personel (maaş, günlük
  ücret); şubeye bağlı ya da şubenin Paraşüt hesabından gelmiş fatura;
- stok: tutarı yazılmış mal girişi, birim fiyatlı ek stok kalemi, stok defteri;
- menü: şubenin kendi satış fiyatı.

Tek sorgudur (yalnız `exists`). Ayarların aydan itibaren değerleri ayardır, kayıt sayılmaz. Kasa kullanımdayken ve
siteye bağlı şubedeki bugünkü kilit aynen sürer.

### Faz 2 alanları (23 Kasım 2026)

AsilPOS LP-A'nın gönderdiği alanlar (AsilPOS `docs/03-ENTEGRASYON.md` §4 "Faz 2 alanları"; formüller
[hesap sözleşmesi](hesap-sozlesmesi.md)). Hepsi isteğe bağlıdır; eski AsilPOS'un gününde alan yoktur, okuyan yer
bugünkü gibi davranır.

| Alan | Nerede kullanılır |
|------|-------------------|
| `lines[].listPrices` | `pos_daily_sales.list_prices` (`[{price, qty}]`; hizmet satırında ve eski AsilPOS'ta null). Bozuk alan yok sayılır, gün reddedilmez. Fiyatlar › Eski fiyattan satılanlar ve şube fiyatı değişikliğinin durumu (Bekliyor / Uygulandı · gün / Uygulanmadı / Bilinmiyor) yalnız buradan okunur; `revenue / qty` liste fiyatı değildir ([FIYATLAR.md](FIYATLAR.md) › Şube fiyatı) |
| `lines[].gross`, `isAddon` | `pos_daily_sales.gross`, `is_addon`. Satışlar'da **Brüt** (indirimden önce) ve **İndirimli** (indirimden sonra) ayrı sütun (`src/app/panel/satislar/sales-logic.ts` › `discountColumns`; "net" orada KDV hariç demek, bu değil): eski kasa ürün listesinin satırı indirimden öncedir (İndirimli "–"), AsilPOS satırı ikisini de taşır. Ek parçası olan AsilPOS satırı "· ek" der |
| `z.vat[]` | AsilPOS gününün KDV'si buradan, yeniden hesaplanmaz: Gelir-gider'in AYLIK CİRO (KDV hariç)'i (`engine.ts` › `posNet`). AsilPOS'un şubesinin ayında KDV gün gün: dökümü günün cirosunu tutan AsilPOS günü dökümüyle, öteki günler (eski kasa günleri, dökümsüz eski AsilPOS günü, raporu elle değişmiş gün) günün oranıyla (satış KDV'si, %10) ayrı ayrı yuvarlanır, ay günlerin toplamıdır (Marina Kasım: 30.576,15; ay toplamından 30.576,14 olurdu). Öteki şubelerin günleri ve elle yazılan ciro bugünkü gibi ay toplamından (`src/lib/cash-month.ts` › `dayVatOf`, `TillMonth.dayVat`). Açıklamalar da gün gün hesabı yazar: Genel bakış dökümü, Gelir-gider satırının ipucu ve MCP'nin ay cevabı (`src/lib/mcp/answers/month.ts`) |
| `z.listValue`, `ikramTotal`, `odenmezTotal`, `zayiTotal` | Kasa e-postasının ikram denetimi (`asilposIkramCheck`, girdisi `asilposZKinds`): tür tür (AsilPOS'un Z'sindeki toplam ikram listesindekiyle; ikram, ödenmez, zayi ayrı), AsilPOS'un kendi toplamları ödenmez tutarıyla, `listValue` geldiyse Z'nin kendi eşitliği (toplam satış = liste − indirim − ikram − ödenmez; tutmuyorsa "AsilPOS'un Z'si kendi içinde tutmuyor: liste 7.425 ₺ − … = 6.270 ₺, toplam satış 6.285 ₺ (15 ₺ fazla)."). Türe göre toplamları yollamayan AsilPOS'ta tek karşılaştırma |
| `z.okcZNo` | Kasa raporunun **Yazarkasa Z no**'suna otomatik yazılır (`AUTO_FIELDS`; AsilPOS'un Z no'sundan ayrı alan, `okc_z_no`). Elle ya da fotoğrafla girilen Z no ezilmez; gelmezse (`null`: Pavo satış sonucunda Z yok) kayıtlı değer kalır. Değişince yazarkasa kümülatifi yeniden hesaplanır |
| `z.openedAt`, `closedAt` | Saklanır (`z` jsonb); bugün okuyan yok |
| `ikram[].kind`, `personKind` | Tür nedenin ön ekinden önce gelir (`asilposLineKind`, `asilposCompKind`); ödenmezin kişi türü Zayi & ikram'da yöneticiye parantezde ("Ödenmez: Deneme (patron)"). "Deneme" ödenmezi sahibin kararıyla ürün denemesidir: tüketimdir, raporda kalır |
| `iptal[]` | **Hazırlanmış iptal zayi tüketimidir**: AsilPOS'un ikram / zayi okuma yolundan (`loadAsilposIkram` → `iptalWasteLines`, neden "İptal (hazırlanmıştı)", iptal nedeni ayrıca), Tutarlılık'ın kayıtlı tüketimine, Tahmini stoğa ve Zayi'nin gününe girer; `waste_entries`'e yazılmaz (gün her gönderimde yeniden okunur, yeniden gönderim çift saymaz). Ödenmez tutarına girmez: kasa e-postasının ikram denetimine ve Onaylar'daki geç ikram kartının Z kıyasına katılmaz (`recordedOffRevenue`). Hazırlanmamış iptal yalnız bilgi (kasa e-postası, gün görünümü). Kalem iadesi (`refund`) hazırlanmışsa o da zayidir |
| `offDevice`, `refunds[]` | Yöneticinin Kasa gün görünümü (**AsilPOS gün sonu ayrıntısı** kartı, `src/app/panel/kasa/asilpos-day-card.tsx`) ve gün sonu e-postası: yazarkasadan geçmeyen kart ve nakit, iptal edilen ödemeler (sayı, toplam, tek tek tür ve neden). Tahsilat iptali (`refunds[].kind: "tahsilat"`) ödeme iptallerinin sayısına ve toplamına karışmaz: "Tahsilat iptalleri" satırı (sayı, toplam), "İptal edilen tahsilatlar (AsilPOS)" bölümü (tek tek tür, neden ve tutar) ve Ayrıntı katının özetinde "N tahsilat iptali". `refunds` yalnız gösterilir, hesaba girmez. `offDevice` (`pos_day_reports.off_device`) kasa raporunun yazarkasa ve banka karşılaştırmalarına da girer: aşağıda "Kart: yazarkasadan geçmeyen ödeme" |
| `bankPos.errorCode` | Pavo kartında ve e-postasında "Hata kodu" satırı ve başlığın parantezi (`pavoView`) |
| `revision`, `correction` | `pos_day_reports.revision`, `correction` ve sürüm geçmişi; gün görünümü kaç kez gönderildiğini ve düzeltmenin nedenini, gün sonu e-postası "Düzeltildi: gün yeniden açıldı (…)" yazar |

**Satışlar'ın tutarlılık denetimi** (`src/lib/asilpos/sales.ts` › `asilposMonthNotes` `checks`): AsilPOS gününün ürün
satırları toplamı Z'yi tutmalı (Σ ciro = `zTotal`; tutmayan gün uyarı, satır eksik gelmiş olabilir); geçiş ayında eski kasa
listesi − listenin günlerinin indirimi = Z (Marina: 29.415,00 − 2.066,25 = 27.348,75; tutmayan fark bilgi satırı, %5'i
aşan fark eskisi gibi uyarı). Tutan denetimler bandın altında tek satır.

**Sürüm geçmişi** (`pos_day_revisions`): kabul edilen (200) her gövde okunmuş hâliyle, geliş sırasıyla (gün, şube,
AsilPOS'un sırası, Z no, düzeltme, gövde, an), gün sonunun yazımıyla aynı işlemde. `pos_day_reports` günün son hâlidir;
öncekiler burada kalır. Reddedilen gövde yazılmaz. **Günün kaydını silmek (409'un çözümü, `removeAsilposDay`) geçmişi
silmez**: silinen Z'nin gövdeleri denetim için kalır, sonra gelen yeni Z'nin gövdeleri aynı güne eklenir. Şube silinmeden
önce sayılır (`branchUsageCount`). Gövde kişisel veri taşımaz (beyaz liste). Büyüklük: günde birkaç gövde, gövde
çoğunlukla 30 KB'ın altında; temizlik işi yok (gerekirse ayrı iş).

### Faz 3: kasa zinciri (23 Kasım 2026)

AsilPOS LP-B'nin alanları ve iki okuması (AsilPOS `docs/03-ENTEGRASYON.md` §4 "Faz 3 alanları", §4.6, §4.7). Sahibin
kararı (Faz 3, karar 3): gün açılırken çekmecedeki nakit önceki günün devriyle karşılaştırılır, fark varsa kasiyer nedenini
yazar; kasadan çıkan para panelin "Kasadan çıkanlar"ına satır satır gelir (aşağıda; "Soru 5" yanıtlandı).

**Devir (`nextOpening`).** Panel devri saklamaz: bir günün devri o günün Kasa raporunun sayılan − teslim edilenidir
(`computeCash.carryOver`; ertesi günün formu açılışı ondan doldurur). Kural `src/lib/asilpos/devir.ts` › `nextOpeningOf`,
okuması `src/server/asilpos/devir.ts` › `asilposNextOpening`:

- Gün AsilPOS'un şubesinin sayılan günü değilse (geçiş gününden önce, deneme) `null`.
- Günün (tarih, Marina) Kasa raporu varsa `{ amount: sayılan − teslim, source: "kasa_raporu" }`. Rapor AsilPOS'un **elle
  değişmemiş otomatik raporuysa** (`asilpos_day_ends` raporu gösteriyor ve otomatik değerleri duruyor) sayılan ve teslim
  gelen gövdeden, otomatik raporun birleştirme kuralıyla (`mergeAuto`: alan son otomatik değerindeyse yenisi, kişinin
  düzelttiği alan kalır, yeni sayım boşsa kayıtlı kalır; teslim otomatik raporda hep 0). Sebebi: otomatik rapor
  yanıttan **sonra** yazılır (`after()`); kayıtlı rapor önceki gönderimin sayımını taşır ve yeniden sayımın (ya da
  yeniden açılıp kapanan günün) yanıtı eski sayımı `kasa_raporu` diye yankılardı. Kişinin yazdığı ya da düzelttiği
  rapor hep geçer. Teslim sayılandan büyükse (rapor tutarsız; ör. kişinin yazdığı teslim ile birleştirmenin gövdeden
  aldığı yeni sayım) `null`: eksi devir gönderilmez (AsilPOS'ta tutar ≥ 0, eksi değer yanıtı okunamaz yapardı), AsilPOS
  kendi sayımına döner; rapor düzeltilince doğru devir gelir.
- Rapor yoksa gövdenin sayımı `{ amount: z.countedCash, source: "lafpos" }` (eski adla: kurulu kasa yalnız onu tanır); sayılmadan kapanan günde `null`.

`POST /api/pos/gun`'un 200'ü (`handlePosDay`, gün yazıldıktan sonra; `receivePosDay`'in gövdesi değişmez) ve imzalı
`GET /api/panel/pos/devir?date=YYYY-MM-DD` aynı nesneyi döner:

```json
{ "version": 1, "date": "2026-11-22", "nextOpening": { "amount": 1279.5, "source": "kasa_raporu" } }
```

Anahtar ve imza maliyet ucuyla aynı (sorgu imzaya girer), `Cache-Control: no-store`; gün takvimde yoksa
`400 {"error":"invalid","field":"date"}`, gelmemiş gün `null`. AsilPOS gün kapalıyken, devrin günü varken ve en sık 5
dakikada bir sorar (gece ve gün açıkken hiç). Kabul günü: 22 Kasım'ın devri, yani 23 Kasım'ın beklenen açılışı
**1.279,50** (`tests/kabul-gunu-db.test.ts`).

**Açılışın farkı ve nedeni** (`z.expectedOpening`, `z.openingDiff`, `z.openingReason`): `z` jsonb'de saklanır.
Otomatik raporun notuna yazılır (`asilposOpeningNote`): panelin kendi devir denetimi (önceki raporun devri) tutmadıysa
onun cümlesine "Neden (AsilPOS): …" eklenir; panelde önceki rapor yoksa AsilPOS'un farkı ve nedeni ("Açılış AsilPOS'ta
beklenenden 20,50 ₺ fazla (beklenen 1.279,50 ₺); neden: …"); farksız, nedensiz açılışta not değişmez. Yöneticinin gün
görünümü (**AsilPOS gün sonu ayrıntısı**) ve gün sonu e-postası **Kasa açılışı (AsilPOS)** bölümünü yazar (beklenen,
işaretli fark, neden; beklenen bilinmiyorsa "bilinmiyor"). Üç anahtar gün sonu e-postasının özetine (`dayHash`) girmez:
gün açılırken bir kez yazılır, yükseltmeden sonra yeniden gelen gün "Düzeltildi" demez.

**Açılış nakdi düzeltmesi** (`z.openingCorrection`; kasa KASA-24S, AsilPOS 0.8.0, 2 Aralık 2026): gün içinde yanlış
yazılan açılış kasada ya da Uzaktan'dan düzeltildiyse kasa yalnız o günün gövdesine metni ekler ("Açılış ₺1.500,00
yazılmıştı, ₺150,00 olarak düzeltildi"; en çok 200 karakter, kırpılır; bozuksa yalnız alan düşer). `openingCash` zaten
düzeltilmiş tutardır. Otomatik Kasa raporunun notuna "Düzeltme (AsilPOS): …" cümlesi olarak (öbür açılış notlarından
sonra) ve gün görünümüyle gün sonu e-postasının **Kasa açılışı (AsilPOS)** bölümüne "Açılış düzeltmesi" satırı olarak
yazılır (beklenen açılışı göndermeyen kasada da). Paneli İngilizce okuyana cümle ekranda İngilizce görünür, kayıt ve
gönderilen e-posta değişmez ([DIL.md](DIL.md) › Saklanan metin). Özete (`dayHash`) girmez. Düzeltilmemiş günde ve eski kasada not ve
görünüm değişmez.

**Gider kategorileri:** imzalı `GET /api/panel/pos/gider-kategorileri` (`src/server/asilpos/categories.ts`):

```json
{ "version": 1, "now": "2026-11-23T09:00:00.000Z", "items": [{ "id": 3, "name": "Diğer fatura dışı", "section": "genel" }] }
```

Yalnız personelin seçebildiği kategoriler (Kasa'nın personel listesiyle aynı kural, `staffCategory`: etkin, alım ya da
genel gider, "diğer" grubu), panelin sırasıyla; tutar, grup ve ayar gitmez. AsilPOS harcama penceresinde çip olarak
gösterir, en sık 5 dakikada bir sorar, çekemezse son listeyi kullanır; harcamaya bu listenin kimliğini (`categoryId`)
yazar.

#### Kasadan çıkanlar AsilPOS'tan (Soru 5 yanıtlandı)

Gövdenin `cashMoves[]`'ı kasanın şubesinin **sayılan** gününde (geçiş gününden önce değil) ve gövde listeyi taşıyorsa
"Kasadan çıkanlar"a (`cash_outs`) yazılır, gün sonunun işleminde ve kilidinde (`src/server/asilpos/cash-moves.ts`, planı
saf: `src/lib/asilpos/cash-moves.ts` › `planAsilposCashOuts`):

- **Harcama ve teslim satır olur, giriş olmaz** (tablo kasadan çıkanı tutar; giren Kasa raporunda `cashIn`, gün
  görünümünde **Kasa hareketleri (AsilPOS)**: harcama, teslim, giriş sayı ve toplamla). Satır: şube kasanınki (imzanın
  anahtarının şubesi), gönderen "AsilPOS" (kişi adı yazılmaz), saat hareketin anı, belge "yok", açıklama AsilPOS'un,
  `asilpos_id` hareketin kimliği (benzersiz).
- **Anahtar yalnız kendi şubesinin satırını yazar** (çok şube, inceleme 27 Kasım 2026): kimliği başka şubenin satırında
  olan hareket (ör. öbür şubenin yedeğinden kurulmuş kasa eski günleri yeniden yolladı) o satıra dokunmaz, şubeye taşımaz,
  yeni satır da açmaz (benzersiz kimlik gönderimi kalıcı 500'e düşürürdü); işlem geçmişine "1 hareket başka şubenin
  satırı olduğu için yazılmadı" düşer. Şubenin başka güne düşmüş aynı kimlikli satırı bugünkü gibi bu güne döner.
- **Teslimin "Kime"si AsilPOS'tan** (25 Kasım 2026, sahibin isteği "teslim edilirken kime olduğu yazılsın"): AsilPOS'ta
  teslimde alıcı zorunlu (patron ya da müdür hesabı, Banka ya da elle yazılan ad); gövdede `recipient` olarak gelir,
  satırın "Kime"sine (`store`; listede "Teslim · Patron") yazılır (`asilposRecipient`, en çok 60 karakter). Kime'si boş
  sahiplenilen elle satır ve alıcıyı okumayan sürümün yazdığı AsilPOS teslimi de yeniden gönderimde dolar
  (`planAsilposRecipientFill`); panelde yazılmış Kime'ye dokunulmaz. Alıcısız eski AsilPOS teslimi Kime'siz kalır.
- **Aylık harcamalar:** harcamanın `categoryId`'si personelin seçebildiği bir kategoriyse kayıt da açılır (personelin
  fişsiz alışverişinin kuralı; nakit, "Kasadan · gün", şube kasanınki). Kategorisiz ya da yöneticinin kategorisindeki
  harcama yalnız satır olur; kategoriyi panelde personel (satırı düzeltince kategori sorulur, kayıt açılır) ya da
  yönetici seçer. Personelin bu kuralı yalnız **kategorisini bekleyen AsilPOS harcamasında** geçer
  (`asilposAwaitingCategory`, satırla pencereye gelir): AsilPOS'un açtığı, kaydı olmayan ve saklı gövdede personelin
  kategorisiyle gelmeyen harcama. Personelin kategorisiyle gelen harcamanın kaydı eşitlemede açılmıştı: yönetici
  kaldırdıysa (ör. tedarikçinin faturasından sayılıyor) personelin düzeltmesi onu geri getirmez; sahiplenilen elle
  satır elle satırın kuralındadır (faturalı satırın faturası beklenmiyorsa fişe düzeltilince kayıt açılmaz).
- **Yeniden gönderim eklemez:** aynı kimlikli satır yerinde kalır; AsilPOS'un alanı (tutar, tür) değiştiyse yeniden
  yazılır, panelde yazılanlar (yer, belge, fotoğraf, kategori, açıklama) kalır.
- **Şirket kartıyla ödenen harcama** (AsilPOS 0.35.0, 6 Aralık 2026): AsilPOS'ta harcamanın ödemesi "Şirket kartı"
  seçildiyse kasadan çıkmaz; gövdede `cashMoves` yerine `companyCardExpenses[]`'ta gelir. **Kasadan çıkanlar'a hiç
  girmez** (Kasa raporunun "Gün içinde çıkan"ı, beklenen nakit, fişsiz çıkış onu görmez); kategorisiyle Aylık
  harcamalar'a yazılır (`src/server/asilpos/card-expenses.ts`, planı saf `src/lib/asilpos/card-expenses.ts`): ödeme
  "Kart", not "Şirket kartı · AsilPOS · gün", şube kasanınki, `expense_entries.asilpos_id` hareketin kimliği (benzersiz,
  göç 0124). Yeniden gönderim eklemez (yalnız tutar ve gün yeniden yazılır; kategori, açıklama, ödeme şekli ve not
  panelindir); listeyi taşıyan gövdede olmayan o günün kaydı kalkar; alanı taşımayan gövde (eski AsilPOS ya da kart
  harcaması yok) dokunmaz. Kategorisiz ya da panelde olmayan kategorideki harcama yazılamaz (kategori zorunlu sütun;
  kasa hareketinde de kategorisiz harcama gider yazılmaz; panelde sabit bir "varsayılan" kategori yok, tahminle yanlış
  kategoriye yazılmaz): işlem geçmişine "kategorisiz" düşer, gün görünümünde ve gün sonu e-postasında "yazılamadı" diye
  görünür (AsilPOS panel bağlıyken kart harcamasında kategori ister). **Aylık harcamalar da uyarır** (14 Aralık 2026):
  ayın yazılamamış kart harcamaları sayfanın üstünde sarı uyarıda, toplamlarıyla ve satır satır (gün, şube, açıklama,
  tutar, neden; satırdan o günün kasa görünümüne gidilir). Uyarı hiçbir toplamı değiştirmez; yalnız sayılan AsilPOS
  günlerinin saklı listesine bakar (deneme günü sayılmaz), şube seçiliyken yalnız o şubeninkini gösterir; başka şubeye
  yazılmış harcama eksik sayılmaz. Kategori sonradan panele eklendiyse satır "gün yeniden gönderilince yazılır" der
  (`src/server/asilpos/card-expenses.ts` loadUnwrittenCardExpenses). Pasif kategorideki harcama **yazılır ve
  işaretlenir** (kartla ödenen para gider sayılmalı; kategorilerin üstü yok; kasa yalnız etkin kategorileri önerir, pasif
  gelmesi listeyi aldıktan sonra pasif yapıldığı demektir): Aylık harcamalar'da "Pasif kategori" rozeti, gün görünümünde
  ve e-postada satırın notu, işlem geçmişinde sayısı. **Olası çift kayıt:** aynı gün, aynı tutar (kuruşta) ve kategoride
  elle girilmiş kayıt (kasadan gelmeyen; şubesi kartınki ya da işletme geneli) varsa ikisi de Aylık harcamalar'da "Çift
  olabilir" rozetiyle, gün görünümünde ve e-postada notla işaretlenir, işlem geçmişine yazılır; hiçbiri silinmez ya da
  birleştirilmez. Sayılmayan günde yazılmaz, yazılmışsa kalkar; günün AsilPOS kaydı silinince kayıtlar bağlarıyla kalır.
  Panelde tutarı, günü ve şubesi değişmez, kayıt silinmez ve borca bağlanmaz. Alanı bilmeyen eski panel listeyi atar:
  kart harcaması nakit satır olamaz.
- **Gün görünümünde ve gün sonu e-postasında şirket kartı** (7 Aralık 2026): kasa hareketlerinden ayrı "Şirket kartı
  (AsilPOS)" bölümü: toplam ("kasadan nakit düşmez"), yazılamayanların toplamı ve satır satır açıklama, kategori, tutar ve
  durum (Aylık harcamalar'da, yazılamadı, pasif kategori, olası çift kayıt). Liste `pos_day_reports.company_card_expenses`'ta
  saklanır (göç 0125; son gövdeninki, alan gelmezse boş) ve şubenin o günkü kart kayıtlarıyla birleşir: Aylık
  harcamalar'da duran her kart kaydı görünür. Tuzla ve Marina'da aynı biçim ve davranış.
- **Elle girilmiş eş sahiplenilir (iki kez sayılmaz):** aynı gün ve şubede, aynı tür ve aynı tutarda (kuruşta),
  AsilPOS'a bağlanmamış satır bire bir sahiplenilir, en eskisi önce; yalnız kimlik yazılır, fotoğrafı, yeri, belgesi,
  kategorisi ve tedarikçi bağı kalır. Satırı bir tedarikçi ödemesi açtıysa artık AsilPOS'undur (ödeme silinince satır
  kalır). Tutmayan elle satır olduğu gibi kalır; formun bilgi satırı onu "Panelde X fazla" diye söyler.
- **Gövdede olmayan AsilPOS satırı kalkar** (bağlı harcama kaydıyla); bir tedarikçi ödemesine bağlıysa silinmez, AsilPOS
  bağı çözülür (satır elle girilmiş gibi kalır). Elle girilen satıra dokunulmaz.
- **Eski AsilPOS** (alan yok) ve **okunamayan liste** (bozuk tek hareket, takvimde olmayan an dahil, bütün listeyi
  düşürür, günlüğe yazılır) satırlara dokunmaz; **deneme günü** yazmaz.
- **Gün sayılmaz olunca satırlar AsilPOS'tan ayrılır** (`detachAsilposCashOuts`, planı `planAsilposDetach`; kilitli satır
  kalıp silinemez olmasın, sayılmayan gün Kasadan çıkanlar'ı beslemesin): geçiş günü sonraya alınıp gün deneme olunca
  o günün her gönderimi ve deneme gününün **AsilPOS kaydını sil**'i AsilPOS'un açtığı satırı (harcama kaydıyla)
  kaldırır; sahiplenilen elle satır ve tedarikçi ödemesine bağlı satır kalır, bağı çözülür (elle girilmiş gibi:
  yönetici düzeltir ya da siler). Sayılan günün kaydı silinince (409'un çözümü) satırların hepsi kalır, bağları
  çözülür; yeni Z gelince elle girilmiş eş olarak yeniden sahiplenilir (panelde yazılanlar kalır, kayıt bir kez).
  İşlem geçmişine "Kasadan çıkanlar (AsilPOS)" düşer.
- **Kilit:** AsilPOS satırının tutarı, türü ve günü AsilPOS'undur (`asilposCashOutChange`): personel de yönetici de
  değiştiremez ("Bu satır AsilPOS'un kasa hareketinden geldi: …"), satır silinmez (gün yeniden gönderilince geri
  gelirdi; deneme günüyse günün AsilPOS kaydı silinince kalkar), personel istek de açamaz; tedarikçi ödemesi bağlı satırın tutarını ya da gününü değiştiremez, AsilPOS
  alışverişi "Ödemeye çevir"le Teslim'e çevrilmez. Fiş fotoğrafı (onaysız "Fiş fotoğrafı ekle"), yer, belge, açıklama
  ve kategori panelden eklenir. Kasa kartında satır "AsilPOS" rozetini, pencerede "AsilPOS'tan geldi" notunu taşır, tutar
  salt okunur, Sil düğmesi yoktur.
- **Personel AsilPOS gününe satır eklemez** (sahibin kararı, 24 Kasım 2026: "sadece gün sonu Asil yönetim paneline personel foto
  atsın"; saf kural `staffAsilposEntryClosed`): AsilPOS'un şubesinde geçiş gününden itibaren Kasa sayfasında personelin
  "Fiş ekle / Fişsiz ekle" ve "Zayi / ikram ekle" düğmelerinin yerinde "AsilPOS günü: harcama ve ikram/zayi AsilPOS'tan
  girilir" yazar (geç rapor görünümünde de). Mağazada satır "harcama ve ikram AsilPOS'tan girilir" der; kırılan ve atılan
  ürün Stok çıkışı'na okutulur, "İkram ve hasarlı ürün" kartındaki yönerge ve düğme personelde de durur, kart çıkış belgelerini
  okumadığı için "girilmedi" ya da "yok" demez. Sunucu: personelin ekleme yolu (doğrudan, ekleme isteği, satırı başka güne
  taşıma) `staffCashOutGate`'te reddedilir, "Eski bir güne ekle" AsilPOS günlerini göstermez; silinenin "Geri al"ı yeni
  satır sayılmaz. Gelen satıra fiş fotoğrafı ve kategori eklenir; yönetici her zaman ekler; Tuzla ve geçiş gününden
  önceki gün eskisi gibi. Ürün ikramı zaten AsilPOS gününde panele girilmez (`productIkramRefusal`); Zayi & ikram
  sayfasının zayi ve hammadde yolu değişmez.

Otomatik rapor "Gün içinde çıkan"ı satırlardan yazar (harcama + teslim; teslim edilen 0): AsilPOS'un toplamıyla aynı,
`asilposOutsCheck` ve `asilposHandedGap` sessiz kalır. Kabul günü: 22 Kasım'ın tek harcaması (800,00, "Diğer fatura
dışı", fişsiz) Kasadan çıkanlar'da ve Aylık harcamalar'da bir kez, yeniden gönderimde de.

### Günlük satış (aylık model)

Geçiş günü (aşağıda) seçilince AsilPOS'un günlük satırları aylık maliyet modeline girer (denetim E-08;
`src/lib/asilpos/sales.ts`, okuyucu `src/server/data/asilpos-sales.ts`): `pos_daily_sales` sayılan günlerden (ay, POS adı,
ürün, hizmet) başına ay toplamına çevrilir, Satışlar'a yüklenen eski kasa ürün listesinin yanına konur. Motor (`engine.ts`)
değişmez: Satışlar, Tutarlılık (reçeteye göre beklenen tüketim), Ürünler, Analiz, Genel bakış ve asistan aynı satırları
okur. **Geçiş günü boşken AsilPOS hiç okunmaz**: veri kümesi bayt bayt bugünkü gibidir
(`tests/asilpos-satis-db.test.ts`).

**Her gün tek kaynak.** Eski kasanın listesi aylık toplamdır, gün gün bölünemez; bu yüzden kapsamı (Marina'nın listesinin
son günü, aşağıda "Şubenin kendi kaydı") belirleyicidir:

| Ay | Eski kasa ürün listesi | AsilPOS günleri |
|----|----------------|----------------|
| Geçiş gününden önce | sayılır (bugünkü gibi) | sayılmaz (deneme; yalnız Ayarlar kartında) |
| Geçiş ayı (geçiş günü ayın ortasında) | kendi son gününe kadar bütünüyle sayılır | listenin son gününden sonraki günden, geçiş gününden önce değil |
| Ayın tamamı geçiş gününden sonra | **sayılmaz** (silinmez; Satışlar "sayılmıyor" der) | ayın her günü |

- **Geçiş ayının listesi** en çok geçiş gününden önceki güne kadardır (`modposImportRule`). MK4-c'ye (2 Aralık 2026) dek
  Satışlar'daki dosya yüklemesi ("Liste hangi güne kadar?") bu sınırı uygulardı; **yükleme kalktı, yüklenmiş listeler ve
  kapsam kayıtları yerinde durur ve okunur.** Ay sonrası yazılan liste kapsam kaydını silip AsilPOS günlerini saymaz
  yapardı, bu yüzden kural elle satır için de geçerlidir. Listesi olmayan geçiş ayına "Satır ekle"
  ile yazılan ilk satır da listeyi aynı kuralla başlatır (`saveLine`, kapsam en çok geçiş gününden önceki gün): tek elle
  satır ayın tamamı sayılıp AsilPOS'un o ayki günlerini düşürmez.
- **Şubenin kendi kaydı (panelin ay kuralı):** listenin son günü, eski yüklemenin "Liste hangi güne kadar?" kaydıdır (MK4-c'de
  yükleme kalktı, kayıtlar durur). `integration_state` › `sales.coverage` ayın tek, şubesiz kaydıdır: son yazanın günü. Tuzla
  aynı aya kendi listesini "27 Kasım'a kadar" diye yükleyince 27 Kasım, Aralık'ta Kasım'ın tamamını yükleyince Kasım silinirdi.
  Bu yüzden listenin son günü şube şube de tutulur (`sales.coverage.sube`, `{ "<şube>": { "YYYY-MM": "YYYY-MM-DD" | null }
  }`, null: ayın tamamı) ve panelin ay kuralı şubenin kendi kaydını okur
  (`readCoverage`, `src/lib/sales-coverage.ts`): AsilPOS'un sayıldığı ilk gün, geçiş ayının çakışması ve liste ↔ Z her
  görünümde ("Tümü" dahil) ve tahmini stokta Marina'nın kaydından; şube seçiliyken listeye dayanan hesapların dönemi
  (`listPeriod`, "… tarihine kadar") şubenin kaydından. Satışlar'ın eski kasa notundaki "… tarihine kadar" yazılan
  şubenin listesinin günüdür (`writeCoverage`; şimdi yalnız elle satır yazar). Ortak kayıt yalnız "Tümü"nün liste dönemi
  içindir. Marina 21 Kasım'a kadar yüklemişti, Tuzla aynı aya 27 Kasım'a kadar ya da Aralık'ta ayın tamamını yüklemişti:
  Marina'nın AsilPOS'u yine 22 Kasım'dan sayılır. Şube kaydı olmayan ayda (bu kayıttan önce yüklenmiş liste) ortak kayıt
  okunur; ortak kaydı ezen yazım önce o ayda listesi olup kendi kaydı olmayan şubelere ortak kaydın o anki gününü yazar
  (`legacyCoveragePins`), eski listenin son günü de öteki şubenin yazımıyla kaybolmaz.
- **Liste geçiş gününü aşıyorsa** (geçiş günü sonradan, liste zaten yüklüyken seçildi) AsilPOS'un o günleri sayılmaz,
  Satışlar söyler: "Kasım listesi 20 Kasım gününe kadar: AsilPOS'un 10–20 Kasım günleri … sayılmıyor." (Listeyi artık
  yeniden yüklemek mümkün değil: MK4-c.)
- **Liste kısaysa ya da yoksa** (1–4 Kasım listesi, geçiş günü 10 Kasım) aradaki günler hiçbir kaynakta yoktur (çift
  değil eksik sayım); geçiş günü geldikten sonra Satışlar "5–9 Kasım satışı hiçbir kaynakta yok …" der.
- **Gün sonu gelmeyen gün:** AsilPOS'un sayıldığı günlerden kasa raporu olup gün sonu gelmeyen (dünden önceki) gün
  Satışlar'da uyarılır: "2 günün AsilPOS gün sonu gelmedi, kasa raporu var: 1, 2 Ekim. Bu günlerin satışı hesapta yok;
  AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder'e basın." (`missing`).
- **Genel bakış:** Satışlar bandının ilk uyarısı (eksik ya da sayılmayan gün, gün sonu gelmeyen gün, liste ↔ Z) "Bu ayın
  işleri"nde "Satış raporu" satırına da çıkar (`monthTaskFacts`); ay o uyarıyla "Tamam" görünmez. Ayın tamamı AsilPOS'tansa
  satır "AsilPOS'tan N gün geldi" der, Patron listesi istemez.
- **Liste ↔ Z:** geçiş ayında listenin toplamı listenin günlerinin kasa raporu Z toplamını %5'ten fazla aşıyorsa uyarı
  (Satışlar'da; yüklerken çıkan bildirim MK4-c'de yüklemeyle kalktı): liste geçiş gününden sonraki satışı da içeriyor olabilir, o günler
  AsilPOS'tan da sayılır. Liste ürün cirosudur (indirimden önce), küçük fark olağandır.
- **Kapsam:** AsilPOS satırı olan ayın satırları son sayılan AsilPOS gününe kadardır (`salesCoverage`): süren ayda ya da
  günleri eksik ayda günlük ortalama ve "ayda …" adetleri yarım ayı tam ay saymaz (engine `listPeriod`). **Süren ayda**
  AsilPOS günü kasanın kendi kasa raporlarının son gününden sonraysa o gün kasa raporu girilince sayılır
  (`mergeWithAsilpos` `lastTillDays`, kasa başına; Satışlar'ın bandı "10 Aralık kasa raporu girilince sayılır" der, "Tümü"de
  birden çok kasa bekliyorsa kasa kasa: "Kadıköy 11–15 Aralık, Marina 16–19 Aralık kasa raporu girilince sayılır"). Bir
  kasanın raporu öbür kasanın gününü bekletmez ya da saydırmaz: "Tümü" şube görünümlerinin toplamıdır (çok şube, inceleme
  27 Kasım 2026; önceden "Tümü" bütün kasaların en son raporunu ölçü alırdı). AsilPOS gün sonunu kapanışta yollar,
  rapor sonra (çoğu kez ertesi sabah) girilir; o arada satırlar kasa döneminden bir gün ileride olur, liste ↔ POS cirosu
  karşılaştırması yanlış uyarı verir, günlük ortalama bir günün satışı kadar şişerdi. Süren ayda hiç kasa raporu yoksa
  beklenmez (ayın kasa dönemi yok). Ay rakamlarının raporsuz günde AsilPOS Z'sinden gelmesi (B09) bu bekleyişi kendiliğinden
  kaldırır: kasa dönemi AsilPOS günlerini de kapsar.
- **"Tümü"nün dönemi şube şube (25 Kasım 2026, denetim bulgusu 62).** "Tümü"de ayın satırları iki kaynaktan gelir:
  eski kasada kalan şubenin (Tuzla) elle yüklenen listesi ve Marina'nın AsilPOS günleri. Önceden ayın dönemi Marina'nın son
  AsilPOS günüydü, Tuzla'nın kaydı geçiş ayından sonra hiç okunmuyordu: Tuzla'nın 15 Aralık'a kadarki listesi iki şubenin
  24 günlük sabit gideri ve kasasıyla düşülüyor, net kâr, günlük ortalama ve başabaş ilerlemesi olduğundan düşük
  çıkıyordu. Artık geçiş ayından itibaren her ayın "Tümü" dönemi **şubelerin en kısa listesiyle** biter
  (`otherBranchLists`, `commonListCuts`, `mergeSalesSources` › `short`; `src/lib/asilpos/sales.ts`):
  - Tuzla'nın o ayki listesinin son günü şubenin kendi kaydından (`sales.coverage.sube`; kayıt yoksa ayın tamamı).
    Marina'nın AsilPOS günleri gün gün okunduğu için o güne kesilir (`loadAsilposMonthSales` `cuts`): "Tümü"de 16–24
    Aralık sayılmaz, Tuzla'nın listesi gelince sayılır. Dönem (`listPeriod`) o güne kadarki iki şubenin kasasıyla;
    sabit gider, indirim ve online satış o günlere düşen payla.
  - Marina'nın AsilPOS'u Tuzla'nın listesinden önce bitiyorsa (gün sonu gelmedi) dönem onunla biter (eskisi gibi).
  - Tuzla'nın o ay kasa raporu var ama listesi yoksa (ay sonunda yüklenecek) "Tümü"de o ayın satırları sayılmaz: ortak
    dönem yoktur. AsilPOS'tan önceki gibi "Tümü"nün süren ayı liste gelene kadar POS cirosuyla görünür; Marina'nın
    satışı Marina seçiliyken gün gün görünür.
  - Bu ayda Genel bakış'ın "Satış raporu" işi ve başlığın kaynak satırı "AsilPOS … itibaren sayılıyor" demez (bant
    "satışı da sayılmaz" derken çelişiyordu; inceleme 25 Kasım 2026): süren ayda "Tümü'de bu ayın satışları Tuzla'nın
    listesi gelince sayılır; şubeyi seçince gün gün görünür.", bitmiş ayda "yüklenmedi" (`commonListWaitText`); kaynak
    satırı "Satışlar: Tümü'de Tuzla'nın listesi gelince (şube seçiliyken gün gün)" (`commonListSourceLine`). Liste ay
    sonunda yüklendiği için süren ayın çoğunda "Tümü" satışsız (en kârlı ürünler, reçeteye göre oran ve brüt kâr yok,
    başabaş önceki aya göre) görünür. **Sahibin onayı bekleniyor**: istenmezse süren ayda liste yokken eski davranışa
    (Marina'nın AsilPOS satırları kendi dönemiyle) uyarıyla dönülebilir.
  - Genel bakış ve Satışlar kısaltan şubeyi adıyla yazar ("Tuzla'nın satış listesinin son günü 15 Aralık: öteki şubelerin
    satışı da o güne kadar sayılır.", listesi yoksa "Tuzla'nın Aralık 2026 satış listesi yok: …"; `commonListText`).
  - Şube seçiliyken değişmez (şubenin kendi kaydı). Geçiş ayında Marina'nın eski kasa ürün listesi de aylık toplamdır, kesilemez:
    Tuzla'nın listesi Marina'nın listesinden de kısaysa Marina'nın listesi dönemden uzun kalır (geçiş ayına özgü, bilinen
    sınır). Kasa raporunu bekleyen gün (`held`) kasa raporlarının son gününe göre söylenir; ortak dönemin kestiği gün
    bekleyen sayılmaz.

**Satışlar** (`/panel/satislar`, yalnız yönetici): geçiş ayında bilgi bandı ("Kasım geçiş ayı: eski kasa ürün listesi 1–9
Kasım, AsilPOS 10 Kasım'dan itibaren (12 gün geldi, son gün 21 Kasım).") ve yukarıdaki uyarılar. AsilPOS satırları aynı
tabloda "AsilPOS · N gün" diye, **salt okunur**: düzenlenmez, silinmez (gün AsilPOS'ta düzeltilip yeniden gönderilir).
Eşleşmeyen AsilPOS adı eski kasa satırı gibi eşleştirilir (değnekli öneri ve toplu öneriler dahil; `matchAsilposName`,
`applyAsilposMatches`): tıklanan ay toplamının günleri (bağlıysa da) ve o ayın aynı adlı ürünsüz günleri seçilen ürüne
geçer, aynı adın ayın başka günlerinde başka ürüne bağlı satırı değişmez; ad Satışlar'ın POS adı hafızasına yazılır,
başka aylardaki ürünsüz satırlar da bağlanır. AsilPOS'un hizmet işaretli ya da sitenin bağlı kalemiyle gelen satırı
başka ürüne (ya da ürünsüze) geçmez: sonraki gün sonu geri alırdı; eylem reddeder ve düzeltmenin yerini söyler. Tabloda AsilPOS satırı ad, ürün ve hizmet başına bir ay toplamıdır. Ayın tamamı AsilPOS'tansa "AsilPOS'tan geliyor"
kartı (gelen gün sayısı, Ayarlar kartına bağlantı) çıkar, "Satır ekle" yoktur (eylem de reddeder); o aya eskiden
yüklenmiş liste silinmez, sayılmaz ("… sayılmıyor … (veri silinmedi, durur)"). Eski kasa ürün listesi yüklenmez: dosya
yükleme ve "Ayı temizle" MK4-c'de (2 Aralık 2026) kalktı; yerine salt okunur "Eski kasa listesi salt okunur" notu var
(ay ve satır sayısı, listenin son günü). Geçiş gününden önceki aylarda ve geçiş günü boşken sayfa, yükleme kartı hariç,
bugünkü gibidir.

**Eşleştirme penceresi (ÜE2, 1 Aralık 2026)**: satırın "Eşleşmedi — seç" düğmesi "Ürünle eşleştir" penceresini açar. Üç yerde (Eşleşmeyen
ürün kartı, Satış satırları başlığı, pencerenin başlığı) bir **i** düğmesi vardır: eşleştirince ne olduğunu sade Türkçe anlatır
(eşleşenin maliyeti reçeteden, eşleşmeyenin ve reçetesiz ürünün maliyeti ayın ortalama oranıyla "tahmini", seçim hatırlanır, "Eşleşmeyi
kaldır" geri alır, HİZMET maliyetsiz, ciro değişmez). Metin `src/app/panel/satislar/match-info.ts`'te, saf; "site" cümlesi yalnız
siteye bağlı şubede (`siteBagli`) eklenir, sitesiz şubede "site" ve "laffogato" sözü hiç geçmez (satılan işletmenin e-ticareti yok).
Pencerede menüde olmayan satır için üç seçenek (yalnız eşleşmemiş ya da eski ürün işaretli satırda açık; eşleşmişte önce "Eşleşmeyi kaldır"):
- **Yeni ürün aç** (her şubede, sitesiz de; `createProductForSalesLine`): ad (büyük harfle gelen "L'AF CHOCOLATE LARGE" →
  "L'Af Chocolate"), boy (sondaki LARGE / MEDIUM / L / M) ve fiyat (satırın ortalaması, AsilPOS'ta indirimden önceki liste değeri)
  satırdan önerilir, kategori seçilir. Ürün Ürünler › Yeni ürün'ün kuralıyla açılır (`insertProduct`; aynı ad + boy ve bekleyen öneri
  denetimi, menü kilidi sonra yeni ürün önerisinin kilidi), satır ve aynı adlı satırlar ona eşlenir, ad hatırlanır; hepsi tek işlemde.
  **Reçetesiz** açılır: maliyet reçete girilene dek ayın ortalama oranıyla tahmini görünür (0 maliyetle %100 marj gösterilmez: `noRecipe`,
  denetim E-47). Ürün **şubesiz** açılır, kasa menüsü değişmez; şube Ürünler'den seçilir. Aynı adın bağsız öbür boyu bir şubenin menüsündeyse yeni boy o kaleme girip menüyü oynatacağından ürün açılmaz (`refuseJoinedMenuItem`, işlem geri alınır): önce Ürünler › Yeni ürün'den.
- **Panelde ürün aç (siteden)** (yalnız siteye bağlı şubede ve AsilPOS satırı sitenin menü kaleminden geliyorsa, `openSiteProductForSalesLine`):
  Ürünler › Site menüsü'ndeki "Panelde aç ve bağla"nın çekirdeğiyle (`createLinkedProducts`: sitenin adı, fiyatı, menü durumu, kategori
  tahmini) ürünü açar ve kalemin yuvasına bağlar. O kalemle (`pos_daily_sales.site_menu_id` + `slot`) gelmiş ürünsüz AsilPOS satırları
  `rematchPosSalesBySite` ile, gün sonu da bundan sonra kalem kimliğiyle (`resolvePosLine`, **ad değişse de**) ürüne gider; satırın POS adı
  da hatırlanır (kimliksiz eski günler ve o ayın, o şubenin eski kasa satırları için; başka aylar eski kasa içe aktarmasında hafızadan bağlanır). Satır bu arada eşleştirilmişse ürün açılmaz. Reçete boş: maliyet tahmini.
  Kalemin taslağı sayfa yüklenirken sitenin son çekmedeki kopyasından kurulur (siteye gidilmez); anahtar yoksa ya da kalem kopyada yoksa
  seçenek çıkmaz.
- **Eski ürün: tahmini maliyetle bırak** (`setLegacyMatch`): eski kasada kalmış, menüde olmayan ürün. Ad `pos_mappings`'e `legacy = true`
  (migration `0109_eski_urun_esleme.sql`, yalnız ekleme; ürünü ve hizmeti boş) olarak yazılır; veri kümesi ürünsüz satırı o adla
  `SalesLine.legacy` diye işaretler, motor satırı **eşleşmeyen sayısına koymaz** (`MonthSales.unmatched` dışı, `MonthSales.legacy`), maliyeti
  eşleşmeyen satır gibi net ciro × ortalama oran, tabloda "eski ürün · tahmini". Satırlara ve günlük satırlara dokunulmaz; aynı ad
  sonraki aylarda da böyle gelir. "Eşleşmeyi kaldır" kaydı siler (geri alma), ürün ya da HİZMET seçmek işareti kaldırır. Eski okuyucular ve
  gün sonu bu kaydı ürün saymaz (`productId` boş). Ayarlar › AsilPOS'un "ürüne bağlanamayan POS adları" sayısı (`loadAsilposCard`), asistanın günlük satış okuması ve Genel bakış net satış dökümü eski ürün adlarını eşleşmeyen saymaz (`legacyPosKeys`, `src/server/data/daily-sales.ts`; döküm ayrı "Eski ürünler" bölümü, `?durum=eski`). İşaret Türkiye'nin ad hafızasındandır: para birimi başka olan şubenin aynı adlı satırında okunmaz, satır eşleşmemiş kalır.

(Tarihçe: satış tahmini de geçiş gününden itibaren AsilPOS'un Z'sini okuyordu; tahmin 4 Kasım 2026'da kalktı.) **Ürün silme** (`productHistoryCounts`,
denetim E-34): ürüne bağlı AsilPOS günlük satırı varsa (deneme günleri dahil) ürün silinmez, "Menüde aktif" kapatılır;
yoksa satırların bağı sessizce koparırdı (FK `set null`).

`loadDailyProductSales(from, to)` (`src/server/data/daily-sales.ts`) satırları gün gün döner (yoksa `null`); bugün onu
okuyan yok. Günlük pencereye geçecek okuyucu (ör. hafta gününe göre tatlı oranı) bu ağızdan okur ve geçiş gününden
önceki deneme günlerini kendisi ayırır (`isAsilposDay`): ağız bütün günleri döner.

### Kasa raporu: AsilPOS'tan doldur

Yalnız AsilPOS günlerinde: geçiş günü seçili ve raporun günü ondan önce değilse (`loadKasaAsilpos`,
`src/server/data/asilpos-day.ts`; kural `isAsilposDay`, `src/lib/asilpos/switch.ts`). Geçiş günü boşken ya da önceki bir
günde bant hiçbir role görünmez, form, e-posta, WhatsApp, kapalı gün, geç rapor ve ay rakamı bugünkü gibi eski kasaya
göredir. AsilPOS gününde (denetim B09):

- Z bölümünün adı **AsilPOS gün sonu (Z)** (form, kayıtlı rapor, e-posta, WhatsApp); eski kasa Z fotoğrafı çekilmez, Banka POS
  Z (yazarkasa) bölümü kalır. O günün gönderimi gelmediyse açıklama "AsilPOS'un bu günün sonu gelmedi; AsilPOS'ta Kasa ›
  Geçmiş günler'deki Z raporundan yazın."
- Gönderim geldiyse **yeni form** (o günün ilk raporu, yeni geç rapor) açılırken aşağıdaki kuralla kendiliğinden dolar;
  hiçbir şey kaydedilmez. Yazılmış değerlerle açılan form (kayıtlı raporda Düzenle, düzeltme önerisi, reddedilen geç
  raporun önceki değerleri, onay kartının Düzeltip onayla'sı) **yalnız karşılaştırır**: hiçbir alan kendiliğinden
  değişmez, farklı olanlar turuncu ve altında "AsilPOS'ta …" / "AsilPOS'takini yaz"; metinler de "doldu" değil
  "karşılaştırıldı" der (Z bölümü: "Yazılan rakamlar AsilPOS'un gün sonuyla karşılaştırıldı: …"; Düzeltip onayla'da
  bant "Personelin yazdıkları AsilPOS'takiyle aynı." ya da "AsilPOS'ta 2 alan personelin yazdığından farklı; …"). Bant:
  "AsilPOS gün sonu · Z 128 · 26 Ekim 03:12" ve **AsilPOS'tan doldur** (boş alanları doldurur).

Doldurma:

- Eski kasa Z bölümünün alanları (Z no, fiş sayısı, toplam satış, nakit, kart, yemek kartı, online, diğer, ödenmez /
  ikram, indirim) ve kasa alanları (açılış, gün içinde çıkan, gün içinde kasaya giren, sayılan nakit, teslim edilen;
  eşlemesi aşağıda)
  fotoğraf okumasıyla aynı kuralla dolar (`CashPrefill { source: "asilpos" }`, `src/lib/asilpos/prefill.ts`): yalnız
  **boş** alanlar, yanında mavi **AsilPOS'tan**.
- Mobil paralı şubede (`mobilParaAcik`) "Mobil para (M-Pesa)" alanı da dolar: AsilPOS'un `kind: "mobil"` ödemelerinin
  toplamı, otomatik raporun kuralıyla (`autoMobileOf`; Diğer'i aşarsa dolmaz, bandın bilgi satırı nedenini söyler). Yalnız
  toplam gider, ödeme satırları tarayıcıya gitmez. Öbür şubelerde ön doldurmada alan yok
  ([KASA-RAPORU.md › Mobil para](KASA-RAPORU.md#mobil-para)).
- Yazılmış alan değişmez (açılış önceki devirden, gün içinde çıkan fişlerden kendiliğinden dolar). AsilPOS'taki
  farklıysa altında "AsilPOS'ta 1.500 ₺" ve **AsilPOS'takini yaz** çıkar.
- Gün sayılmadan kapandıysa sayılan nakit boş kalır ve turuncudur: "AsilPOS'ta gün sonu sayımı yok: çekmeceyi AsilPOS'ta
  Kasa › Geçmiş günler › Kasa föyü'nden sayın; AsilPOS günü yeniden gönderir." Sayım panelde yapılmaz: form o anda Z'nin
  rakamlarını gösterir, sayım kör olmazdı. Kasa föyü girilince AsilPOS günü sayımla yeniden gönderir.
- Bant sonucu söyler: "AsilPOS'tan 14 alan dolduruldu. Kontrol edip gönderin." ya da "… 1 alan yazdığınızdan farklı,
  turuncu olanlara bakın." Kasa eşlemesinin bilgi satırları (aşağıda) bandın altında mavi çıkar.
- **Hiçbir şey kendiliğinden kaydedilmez:** personel bakıp **Raporu gönder**'e basar. Kasa farkını form kendisi
  hesaplar (AsilPOS'un `cashDiff`'i kullanılmaz); Banka POS AsilPOS'tan gelmez.
- Kasa bandına personele yalnız Z ve geliş anı gider (`src/server/data/asilpos-day.ts`, sabit sütunlar); günün ödeme
  kanalları okunmaz. Bilinçli istisna: mağaza kasasının önceki gün iadeleri (`iadeler`, aşağıda): personel kendi yaptığı
  iadelerin kartını görür (sunucu bileşeni: sayı, toplam, iade yolu başına tutar, KDV, belgeler; kasanın kendi Kasa raporu
  metni de bunları kasiyere yazar). Blok tarayıcıya gitmez: forma yalnız nakit iade (`till.iade`) gider (`formAsilposDay`;
  Kasa raporu formu, geç rapor, Onaylar kartı), raporun eklerine belgesiz özet (`iadeOzetiOf`). İkinci bilinçli istisna:
  mobil paralı şubede (`mobilParaAcik`) ödemeler ayrıca okunur (`dayPayments`, yalnız tür ve tutar), sunucuda yalnız mobil
  para toplamına indirgenir ve forma o tek rakam gider (formun "Mobil para (M-Pesa)" alanı, personelin zaten yazdığı
  rakam); ödeme satırları, adları ve kanalları özete girmez. Öbür şubelerde ödemeler okunmaz. Günün zayi & ikram kartı AsilPOS'un ikramını yalnız adı ve adediyle yazar (aşağıda, "İkram"). Özet
  okunamazsa bant görünmez, form her zamanki gibi elle doldurulur.

#### Gönderilmiş rapor ile AsilPOS (denetim E-09)

Kayıtlı rapor AsilPOS'un gün sonuyla karşılaştırılır (`asilposDiffs`, `src/lib/asilpos/diffs.ts`): Z alanları, açılış ve
gün içinde giren alan alan (boş bırakılan isteğe bağlı alan farklı sayılmaz), kasa aşağıdaki eşlemeyle. Teslim sayımdan
sonra yazıldıysa (Teslim edilen > 0) çıkan + teslim AsilPOS'un harcama + teslimiyle, devir (sayılan − teslim) AsilPOS'un
sayımıyla karşılaştırılır; AsilPOS'ta sayım yoksa sayılan karşılaştırılmaz. Fark varsa:

- kayıtlı rapor ve günden güne görünüm (rozet "AsilPOS'tan farklı"): "AsilPOS'tan farklı yazılan · Sayılan nakit 9.350 ₺
  (AsilPOS'ta 9.000 ₺)";
- e-posta (başlıkta turuncu satır) ve WhatsApp metni (`⚠️ AsilPOS'tan farklı yazılan: …`): `cashReportExtras` sunucuda hesaplar;
- yöneticinin zili: "Kasa raporu AsilPOS'tan farklı" (son 7 gün); AsilPOS günü rapordan sonra farklı rakamla yeniden
  gönderdiyse "AsilPOS rapordan sonra farklı rakamla geldi";
- geç rapor kartı: AsilPOS'un Z'si ("AsilPOS gün sonu · Z 13 · 63 fiş · 20.000 ₺ · nakit 12.000 ₺ · sayılan 9.000 ₺") ve
  personelin farklı yazdıkları.

#### Gün içinde çıkan: panelin Kasadan çıkanlar'ı kaynak (denetim E-35)

Fişli harcama ve teslim panelin **Kasadan çıkanlar**'ındadır (Aylık harcamalar, tedarikçi ödemeleri oradan okunur).
**Sahibe soru 5 yanıtlandı (23 Kasım 2026, Faz 3):** kasadan çıkan para AsilPOS'ta girilir ve satır satır buraya gelir
(yukarıda "Kasadan çıkanlar AsilPOS'tan"); fiş fotoğrafı, yer ve kategori panelde eklenir. Eski AsilPOS (yalnız toplam
yollayan: harcama, teslim) günü ve AsilPOS'ta olmayan elle satır için aşağıdakiler geçerlidir. Formda Gün içinde çıkan
fişlerden kendiliğinden dolar; AsilPOS'un
birleşik tutarı farklıysa alanın altında "AsilPOS'ta 5.450 ₺" görünür ama fişler varken **AsilPOS'takini yaz** yoktur
(fişsiz çıkış olurdu) ve bilgi satırı ne yapılacağını söyler (`asilposOutsCheck`): "AsilPOS'ta harcama 450 ₺ + teslim
5.000 ₺; Kasadan çıkanlar'da 450 ₺. Teslimi Kasadan çıkanlar'a "Teslim" olarak ekleyin; Gün içinde çıkan kendiliğinden
5.450 ₺ olur." Geç rapor ve düzeltme kartı fişlerden fazlası AsilPOS'taki teslim kadarsa "fişsiz" demez
(`asilposHandedGap`).

#### Pavo – AsilPOS kart karşılaştırması (`bankPos`)

İsteğe bağlı `bankPos` (AsilPOS #154): yazarkasa POS'unun (Pavo) banka gün sonu ve AsilPOS'un kart tutarı
(`lafposCard`: Z'nin kartı + kartla bahşiş + kartla cari tahsilatı). AsilPOS onu yalnız gün sonu bittiğinde yollar
(`status` `ok`, `failed`, `unknown`); bilinmeyen bir durum (eski AsilPOS'un `running`'i) `unknown` okunur, karşılaştırma
düşmez. Okunamayan `bankPos` günü reddetmez: gün yazılır, önceki karşılaştırma yerinde kalır, günlüğe
"bankPos okunamadı" yazılır (`parsePosDay`). Gün sonu tamda (`batches`, `dayCard`) yöneticinin Pavo kartı günü
karşılaştırır: Pavo'nun günü (bütün batch'lerin toplamı, gün ortasında elle alınan da) ↔ AsilPOS'un bütün gün kartı;
her batch ayrı satırda, son batch'in Pavo / AsilPOS kartı ayrıntı olarak kalır (eski kart yalnız son batch'e bakıp
"Uyumlu 755 = 755" diyordu, günün 995'ini görmüyordu). Farkta metin kartla cari tahsilatının başka bir POS'tan çekilmiş
olabileceğini de söyler (AsilPOS'un tabanı onu Pavo'da sayar). Gün sonu alınamadıysa (`failed`, batch yok, `lafposCard`
boş) "AsilPOS kart toplamı" satırı bütün gün kartını (`dayCard`) gösterir, "yok" demez (son denetim, 24 Kasım 2026).

#### Kart: kartla bahşiş ve cari tahsilatı (G11)

AsilPOS isteğe bağlı `z.cardTips` (kartla bahşiş) ve `z.cardCollections` (kartla cari tahsilatı) yollar: banka POS'u
görür, Z'nin kartı görmez. AsilPOS gününde kart karşılaştırması (form, kayıtlı rapor, günden güne rozeti, e-posta,
WhatsApp) bunların toplamını düşer (`asilposCardExtra`, `withCardExtra`), personelde de: aynı gün her okurda aynı
sonucu verir (personelin ekranı "fark var", gönderdiği WhatsApp "aynı" demez). Tutar personelin ekranına da gider,
çünkü personelin yazdığı Banka POS ile kartın farkından zaten çıkar; metinde tutarı yalnız yöneticininki yazar
("AsilPOS'taki kartla bahşiş ve cari tahsilatı (520 ₺) düşüldü."; personelde "… düşüldü."). Yalnız Banka POS yazılan
raporun Kart bölümünde ve e-postasında ayrı satır: "− AsilPOS kartla bahşiş + cari tahsilatı 150 ₺" (personelde
"düşüldü"), böylece 10.150 ile 10.000 arasında "Fark yok" okunur; WhatsApp'ın kart satırı "(bahşiş / cari tahsilatı
düşüldü)" ekler. Kaydedilmez; eski gövdede yoksa 0.

#### Kart: yazarkasadan geçmeyen ödeme (Faz 2)

Gövdenin `offDevice`'ı (`{ card, cash }`; mali fişi yazarkasada kesilmeyen satış ödemeleri: başka POS, "Başka yoldan
aldım") Z'nin kartında ve nakdinde vardır, yazarkasanın Z'sinde ve Pavo'nun banka gün sonunda yoktur (AsilPOS'un kendi
Pavo kıyası da düşer, `cardBasis`). Kasa raporu AsilPOS gününde aynı kuralla karşılaştırır (`AsilposDay.offDevice`,
`withCardExtra(rapor, cardExtra, offDevice)`; form, kayıtlı görünüm, yöneticinin penceresi, Onaylar, günden güne rozeti,
e-posta, WhatsApp): yazarkasa kartı ya da banka gün sonu **Z'nin kartı − yazarkasadan geçmeyen kart** (+ kartla bahşiş
ve cari tahsilatı) ile, yazarkasa nakdi Z'nin nakdi − yazarkasadan geçmeyen nakit ile karşılaştırılır; yazarkasanın
toplamından fark yazarkasadan geçmeyen satışlar kadarsa bilgi satırı onu söyler. 22.11 (kabul günü): kart 5.030, Pavo ve
yazarkasa kartı 4.160, yazarkasadan geçmeyen kart 870: "Kart: yazarkasa ile AsilPOS aynı. AsilPOS'ta yazarkasadan geçmeyen
kart (870 ₺) düşüldü." (personelde tutarsız). Yalnız Banka POS yazılan raporun Kart bölümünde ve e-postasında ayrı satır
"− Yazarkasadan geçmeyen kart 870 ₺" (personelde "düşüldü"); WhatsApp'ın kart satırı "(yazarkasadan geçmeyen kart
düşüldü)" ekler. Kaydedilmez; eski gövdede yoksa hiçbir şey düşülmez. İki sınır: yazarkasadan geçmeyen ödemenin kartla
bahşişi `cardTips`'in içindedir ve ayrı gelmez (AsilPOS'un Pavo kıyası onu da düşer, panel düşemez: öyle bir günde kart
o bahşiş kadar "az" görünür), gün kapandıktan sonra yazarkasada fişi iptal edilen ödemenin kartı (`fis_iptal`) gövdede
yoktur. Gün sonu tamda ikisi de kapandı: `offDevice.cardTips` kartla bahşişten düşer (`asilposCardExtra`), cihazda iptal
(`okc.voided`) yazarkasadan geçmeyene eklenir (`asilposDayOf`). AsilPOS gününde kart farkı önce Pavo'nun banka gün
sonuyla ölçülür (`withCardExtra(…, "AsilPOS")`, `computeCash` `cardBank`); yazarkasa alanları AsilPOS'un kendi
belgelerinden geldiği için yazarkasa ↔ AsilPOS satırı (`okcReconcile`) Z − yazarkasadan geçmeyen − cihazda iptal ile,
banka gün sonu yazarkasa kartı + bahşiş + tahsilatla karşılaştırılır. Bu yalnız yazarkasa kartı AsilPOS'un cihaz
belgesinin kartıyla aynıysa geçerlidir (`okcFromDevice`; gün özeti `offDevice.okcCard` taşır): elle yazılan yazarkasa
kartı (ör. personel AsilPOS'tan önce banka fişindeki tutarı yazdı) eskisi gibi bahşiş / tahsilat düşülerek karşılaştırılır.
Uçtan uca gün (24.11): kart 1.088, yazarkasadan
geçmeyen 288 (+20 bahşiş), kartla cari tahsilatı 195, Pavo 240 + 755 = 995: "Kart: banka gün sonu ile AsilPOS aynı".

#### Geç rapor, fotoğraf kaldırma, kapalı gün, ay rakamı (G8, E-36, G6)

- **Geç rapor:** kanıt günün kasasına göre (`kasaEvidence`): AsilPOS'un gün sonu geldiyse fotoğraf gerekmez ve form ondan
  dolar; gelmediyse yazarkasa (Banka POS) Z fotoğrafı zorunlu. Fotoğraf kaldırma isteği aynı kurala bakar (AsilPOS
  gününde eski kasa Z fotoğrafı kanıt değildir; gün sonu gelmediyse tek yazarkasa Z fotoğrafı kaldırılmaz).
- **Kafe kapalıydı:** AsilPOS'un satışlı gün sonu kanıttır (kırmızı "AsilPOS'ta Z 14 · 63 fiş", tutar yok; satışsızsa
  uyarı): personelin isteği açılmaz, yönetici onaylayamaz. Satışlı gün sonu geldiğinde o günün bekleyen bildirimi kapanır
  ve tek günlük kapalı işaret kalkar (`onAsilposDaySaved`, gün sonunun yazımıyla aynı işlemde). Geçiş günü boşken alım hiçbir
  kaydı değiştirmez. Aynı günün satışlı gün sonu daha önce geldiyse (AsilPOS düzeltip yeniden gönderdi) o andan sonra
  konan işaret yöneticinin kanıtı görerek verdiği karardır: yeniden gönderim onu kaldırmaz; yalnız ondan önce konan
  işaret kalkar. İlk gönderim satışsızsa (fiş ve Z toplamı 0) sonraki satışlı gönderim ilk satışlı gönderim sayılır.
- **Ay rakamı:** kasa raporu girilmemiş AsilPOS gününün Z'si ayın açık gün, ciro, indirim, ödenmez ve kart payına girer
  (`tillRows`, `source: "asilpos"`); gün yine "rapor yok" sayılır, rapor girilince rapor kazanır.

#### Kasa alanlarının eşlemesi (26 Ekim 2026)

AsilPOS'ta **teslim** gün açıkken, sayımdan önce çekmeceden çıkar; panelde **Teslim edilen** sayımdan sonra verilen
paradır (olması gerekenden değil, ertesi güne devirden düşer). Bu yüzden AsilPOS'un teslimi panelde **gün içinde
çıkan**dır, Teslim edilen 0 yazılır. Nakit satış dışında çekmeceye giren (`cashIn`: giriş, nakit müşteri tahsilatı ve
nakit bahşiş) panelin **Gün içinde kasaya giren**idir:

| Panelin alanı | AsilPOS'tan |
|---|---|
| Açılış | `openingCash` |
| Gün içinde kasadan çıkan | `cashOut` (harcama) + `handedOver` (teslim) |
| Gün içinde kasaya giren | `cashIn` (gelmediyse ya da `null`sa 0) |
| Sayılan nakit | `countedCash` (sayılmadıysa boş ve turuncu) |
| Teslim edilen | 0 |

Böylece panelin olması gerekeni (açılış + nakit + giren − çıkan, `computeCash`) AsilPOS'unkine eşittir
(`expectedCash` = açılış + nakit + `cashIn` − harcama − teslim), devir sayılan nakittir. Giren çıkandan fazla olsa da
(bahşiş, tahsilat günü) bir şey kırpılmaz. Örnek (TL): açılış 1.500, nakit satış 12.000, nakit bahşiş 300, nakit
tahsilat 1.000 (`cashIn` 1.300), harcama 450.

- Gün ortasında 5.000 teslim: gün içinde çıkan 5.450, giren 1.300; AsilPOS da panel de 9.350 bekler, 9.350 sayıldıysa
  kasa tutuyor, devir 9.350.
- Teslim yok: gün içinde çıkan 450, giren 1.300; ikisi de 14.350 bekler, 14.350 sayıldıysa kasa tutuyor, devir 14.350.
  (Önceki eşleme gireni çıkandan düşüp 0'da kırpıyordu: panel 13.500 bekleyip "850 ₺ fazla" kaydederdi.)

AsilPOS kendi olması gerekenini (`expectedCash`) gönderdiyse ve panelin aynı rakamlarla hesabından 0,01 TL'den fazla
ayrılıyorsa bandın altındaki bilgi satırı AsilPOS'un rakamını gösterir ("AsilPOS'ta olması gereken nakit 14.000 ₺; panel
aynı rakamlarla 14.700 ₺ hesaplıyor (700 ₺ fazla)."); aradaki fark gizli kalmaz. Eski AsilPOS `cashIn` göndermez: giren
0 yazılır, gün içinde çıkan yine harcama + teslimdir.

### Komisyon: ödeme kanalları (denetim E-37)

`payments[]` (ad, Z alanı, kanal, tutar) geçiş gününden itibaren Komisyon & hakediş'in kanal kanal satışıdır
(`loadCommissionInput`, `src/server/data/commission.ts`; kural `src/lib/commission/report.ts` › `asilposMonth`,
`asilposSales`; ayrıntı [KOMISYON.md](KOMISYON.md) §3 "AsilPOS'tan kart kart"). Öncelik **elle > asilpos > tek**: yöneticinin
yazdığı ekstre her zaman kazanır. Geçiş ayında geçiş gününden önceki günler kasa raporu kuralıyla. Kanal yazısı anahtar
(`pluxee`, `multinet`, `edenred`, `setcard`, `metropol`, `yemeksepeti`, `trendyol`, `getir`, `migros`) ya da kanalın
adı olarak tanınır (`asilposChannel`, `src/lib/commission/channels.ts`); kanalı seçilmemiş ya da tanınmayan ödeme türü
grup kartında bilgi satırıdır ve kart kart dağıtılmaz. Gün sonu gelmeyen gün eksik sayılır (raporu varsa grubun
toplamına rapordan girer). Geçiş günü boşken ödeme kanalları hiçbir yerde okunmaz; geçiş gününden önceki günler
(deneme) hiçbir aya girmez.

### İkram (denetim E-38)

`ikram[]` (ad, sitenin kalemi ve boyu, adet, menü değeri, neden) geçiş gününden itibaren ürün ikramının kaynağıdır
(`src/lib/asilpos/ikram.ts`, okuyucu `src/server/data/asilpos-ikram.ts`; ayrıntı [ZAYI-IKRAM.md](ZAYI-IKRAM.md) › AsilPOS'a
geçildikten sonra). AsilPOS satış satırları (`lines[]`) ikramı içermez (AsilPOS ikram kalemlerini satış satırından
çıkarır, `server/sync/lafmaliyet.ts`): çift sayım yok.

- Satır panel ürününe gün sonu satırlarıyla aynı sırayla bağlanır (sitenin kalemi ve boyu, sonra POS adı
  eşleştirmesi), okuma anında: ürün sonradan bağlanınca geçmiş ikram da bulunur. Bağlanamayan satır tüketime girmez;
  adı Ayarlar › AsilPOS'ta "İkramda ürüne bağlanamayan POS adları" altında listelenir (Faz 2'den hazırlanmış iptalin
  bağlanamayan adı da: o da tüketime ürünüyle girer) ve oradan bağlanır (yalnız ikram
  edilen kalem satış satırlarına hiç düşmez).
- **Tür:** Faz 2'den AsilPOS `kind`'ı yollar ve o önce gelir; yollamayan eski AsilPOS'ta nedenin ön ekinden (AsilPOS
  `shared/comp.ts` `compReasonText`): "Zayi: Döküldü" zayidir (ön ek atılır), "Ödenmez: Personel yemeği" ve öteki her
  satır ikramdır (`asilposLineKind`). Hazırlanmış iptaller de bu yoldan zayi satırı olarak gelir (yukarıda "Faz 2
  alanları").
- **Her gün tek kaynak:** AsilPOS'un gün sonu gelen günde satırlar kendi türüyle veri kümesine (`Dataset.asilposIkram`),
  oradan Tutarlılık'ın kayıtlı tüketimine, Zayi'nin ay özetine ve haftalık özete girer (`Model.countedWaste`); panele o
  güne girilmiş ürün ikramı sayılmaz. Hammadde ikramı ve zayi panelde kalır; panelin ürün zayisi AsilPOS'ta da aynı gün
  zayi yazıldıysa ikisi de sayılır ve gün listesinde işaretlenir (sahibin sorusu).
- Panelde yeni ürün ikramı, gün sonu gelen günde ve bugün reddedilir (doğrudan, geç kayıt isteği, isteğin onayı); gün
  sonu gelmeyen geçmiş günde girilir. Zayi'nin gün listesi AsilPOS'un ikram ve zayi satırlarını salt okunur gösterir
  (personelde ad ve adet; yöneticide nedeni ve menü değeri).
- Kasa raporunun özeti (form, e-posta, WhatsApp, Bugün) o günün ikram ve zayisini AsilPOS'tan yazar; e-posta AsilPOS'un
  Z'sindeki ödenmez tutarı (zayi yazılanı da kapsar) ile listenin tamamının menü değerini karşılaştırır (fark bilgi
  satırı, işarete göre açıklama; eski AsilPOS iptal edilen adisyonun ikramını da yolluyordu, AsilPOS L1 ikisini aynı
  adisyonlardan hesaplar).
- Geçiş günü boşken ikram hiçbir yerde okunmaz.

### Ürün maliyetleri: `GET /api/panel/pos/urunler`

Aynı anahtar ve imza (gövdesiz GET); yanıt `Cache-Control: no-store`:

```json
{ "version": 1, "now": "2026-10-26T09:00:00.000Z", "items": [
  { "siteMenuId": "mnu-0003", "slot": "M", "name": "Latte", "size": "M", "costMinor": 4210, "active": true }
] }
```

- Önce laffogato.net menüsüne bağlı ürünler (`site_menu_id`), sitenin kimliğine ve boyuna göre sıralı. Seviyesini söylemeyen
  kasaya yalnız bunlar gider; siteye bağlı olmayanlar aşağıda.
- `costMinor`: reçetenin birim maliyeti (malzeme + fire, KDV hariç; ürün kartındaki "Maliyet",
  `src/lib/calc/engine.ts`), kuruş. Reçetesi olmayan ürün 0.
- `active`: ürün panelde "Menüde aktif" mi.
- Başka alan gitmez: fiyat, kâr, marj, reçete ve hammadde yok (`src/lib/asilpos/costs.ts`). Makine ucudur: oturumla
  açılmaz, panel ekranlarında yoktur; AsilPOS bu rakamı yalnız `rapor.maliyet` yetkisi olanlara gösterir.
- `id` (isteğe bağlı, 30 Kasım 2026): ürünün paneldeki satış kaleminin kimliği, metin (`"184"`; [menü ucunun](#kasanın-menü-ucu-30-kasım-2026)
  `items[].id`'si). Yalnız eklemedir: kasa bağlı satırı sitenin kimliğiyle eşleştirir, bu alanı okumaz. Satış kalemi olmayan
  satırda alan yoktur.

**Siteye bağlı olmayan ürünler: `?sube=<şube>&v=2`** (27 Aralık 2026). Kurulu kasaların ayrıştırıcısı `siteMenuId`siz tek satırda
listeyi bütünüyle reddeder. Bu satırlar bu yüzden yalnız okuyabildiğini söyleyen kasaya gider; kasa bunu sorgudaki `v` ile
söyler (sorgu imzanın içindedir):

- `v` yanıtın **seviyesidir** (`kasaCevapSeviyesi`, `src/lib/asilpos/request.ts`): eksik ya da okunmayan `v` 1, panelin bildiğinden
  yükseği 2 sayılır; `v` yüzünden istek hiç reddedilmez. Seviye 1'in yanıtı **bayt bayt eskisidir** ve panel fazladan sorgu koşmaz.
  Gövdedeki `version` iki seviyede de 1'dir. Panel seviyeyi saklamaz: önceki sürümüne dönen kasa `v` göndermez ve bir sonraki
  isteğinde eski listeyi alır. Malzeme listesinin `v`'si ([Kasadan mal girişi](#kasadan-mal-girişi-st1-4b)) ayrı söylenir.
- Seviye 2'de bağlı satırlar aynen kalır, bağsız ürünler **ardına** eklenir:

```json
{ "id": "184", "slot": "M", "name": "Vişneli Soda", "size": "Tek", "costMinor": 1840, "active": true }
```

- `siteMenuId` anahtarı hiç yoktur. `id` satış kaleminin kimliğidir (menü ucunun `items[].id`'si). Sıra kalemin kimliği, sonra
  `slot`; bir kalemin bir yuvasına en çok bir satır (veride iki ürün varsa kimliği küçük olan). Pasif ürün de gider (`active: false`):
  kasa geçmiş satışın maliyetini gösterir. Satış kalemi olmayan ürün ve kalemi siteye bağlı ürün gitmez.
- `slot` satırın **kendi boyudur**: L → `L`, M ve Tek → `M`. Menü ucu tek satırı L olan kalemin fiyatını M yuvasına koyar; gün sonu
  eşlemesi ise M satışını L ürününe yazmaz. Maliyet gün sonunu izler, tek fiyatlı kalemde yuvayı kasa çözer (önce M, yoksa L).
- Yeni satırlar yalnız **ana para birimindeki kafe şubesine** gider. Reçete maliyeti Türk lirasıdır; yurt dışındaki kafenin kasası
  aynı kalem kimliklerini taşır ve lirayı kendi parası sayardı. Mağazanın ürünleri ayrı katalogdadır. Öbür şubelerde seviye 2'nin
  yanıtı da eskisidir.
- Liste en çok 10.000 satırdır (kasanın okuduğu sınır); sığmazsa bağsız ürünler sondan kesilir, bağlı satırlar hiç kesilmez.
- Kasanın bu maliyetleri nasıl sakladığı ve eşleştirdiği AsilPOS deposunun `docs/03-ENTEGRASYON.md` §4.1'indedir. Raporlar son çekilen
  maliyeti her döneme uygular: ilk çekimden sonra bu ürünlerin geçmiş satışları da "maliyet yok" yerine rakam gösterir.

Kod: `src/lib/asilpos/costs.ts` (satırlar), `src/server/asilpos/products.ts` (okuma ve şube kapısı). Testler:
`tests/kasa-cevap-seviyesi.test.ts`, `tests/kasa-bagsiz-maliyet-db.test.ts`.

### Eski kasa dönemi: `GET /api/panel/pos/modpos-gunler`

> **Eski kasanın kaldırılması (29 Kasım 2026).** İki şube de AsilPOS'ta; eski kasayla canlı bağlantı (föy çekimi, Ayarlar ›
> eski kasa kaydı, eski kasa zilleri) kaldırıldı ([planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)). Bu uç, okuduğu
> veri (kasa raporları, saklanan föyler, içe aktarılan günler, Satışlar'ın eski kasa ürün listesi) ve yanıt biçimi **aynen kalır**:
> kasanın Raporlar'ındaki eski kasa dönemi buna bağlı. Kasa tarafında değişiklik gerekmez.

**Neden (sahibin 23 Kasım 2026 bildirimi):** AsilPOS Uzaktan › Raporlar › "Geçen hafta" (16–22 Kasım) yalnız 22
Kasım'ı gösteriyordu; Marina'nın 16–21 Kasım eski kasa günleri hiç yoktu. O günler panelde (kasa raporları, föy, Satışlar'a
yüklenen eski kasa ürün listesi) duruyor. Kasa bu uçtan şubesinin eski kasa dönemini çeker, kendi Raporlar'ında "Eski kasa" etiketiyle
gösterir ve Uzaktan'a kendi dükkân kimliğiyle iter (AsilPOS deposu `docs/03-ENTEGRASYON.md` §4); indirim, ödenmez, KDV
ve ürünler elle yüklenmez, buradan gelir. Uç yalnız okur.

İstek: aynı anahtar ve imza, gövdesiz GET, şube sorguda (sorgu imzanın içinde):
`GET /api/panel/pos/modpos-gunler?sube=marina`. Yanıt `Cache-Control: no-store`:

```json
{ "version": 1, "now": "2026-11-23T07:00:00.000Z", "sube": "marina", "switchDay": "2026-11-22",
  "days": [
    { "date": "2026-11-13", "ciro": 390, "kart": 195, "nakit": 195, "yemek": 0, "online": 0, "diger": 0,
      "indirim": null, "odenmez": 0, "ikram": 0, "fis": 2, "zNo": "Z-2026-002",
      "kdv": [{ "rate": 10, "base": 354.55, "vat": 35.45 }], "kaynak": "foy" },
    { "date": "2026-11-14", "ciro": 3311, "kart": 2687.25, "nakit": 623.75, "yemek": 0, "online": 0, "diger": 0,
      "indirim": 249, "odenmez": 0, "ikram": 0, "fis": 14, "zNo": "Z-2026-003",
      "kdv": [{ "rate": 10, "base": 3010, "vat": 301 }], "kaynak": "kasa_raporu" }
  ],
  "urunler": { "from": "2026-11-13", "to": "2026-11-21",
               "rows": [{ "ad": "Latte", "boy": "M", "adet": 8, "tutar": 950 }] },
  "urunlerAylik": [
    { "ay": "2026-11", "from": "2026-11-13", "to": "2026-11-21", "tam": true,
      "rows": [{ "ad": "Latte", "boy": "M", "adet": 8, "tutar": 950 }] }
  ] }
```

| Yanıt | Ne zaman |
|-------|----------|
| `200` | Yukarıdaki gövde; geçiş günü boşken `switchDay: null`, `days: []`, `urunler: null`, `urunlerAylik: []` |
| `400 {error: "invalid", field: "sube"}` | `sube` yok, birden çok ya da biçimi bozuk (gün sonunun `sube` kuralı) |
| `401` / `503` | İmza tutmuyor / anahtar yok (öteki uçlar gibi); imzasız istek şubenin doğru olup olmadığını öğrenmez |
| `409 {error: "wrong_branch", sube, expected}` | `sube` AsilPOS'un şubesi (Marina) değil: başka şubeye ayarlı kasa başka şubenin rakamını almaz |

**Günler** (`days`, güne göre sıralı):
- Geçiş gününden **önceki** günler, en çok 400 gün geriye. Geçiş günü ve sonrası AsilPOS'undur, hiç gelmez. Sahip (23
  Kasım 2026): Marina bundan sonra eski kasayı hiç kullanmaz, eski kasa dönemi 13–21 Kasım 2026'dır. Geçiş gününden sonra
  Marina için föy ya da rapor gelse de bu uçtan gitmez.
- Kaynak (`kaynak`) şubenin kendi satırlarından; **kaynak sırası (MP5, 1 Aralık 2026): içe aktarılan > kasa raporu >
  kapanmış föy** (`MODPOS_UC_SIRASI`, aşağıda "Kaynak sırası (MP5)"):
  - `"ice_aktarim"`: yöneticinin **Eski kasanın raporlarından içe aktardığı** gün (aşağıda "Eski kasa geçmişini içe aktarma"). Varsa
    **esastır**: raporu ya da föyü olan günde de bütün alanları (ciro, nakit, kart, yemek, online, diğer, indirim,
    ödenmez / ikram, fiş, Z no, KDV) içe aktarılandan gelir. İndirimi bilinir (dosyada yoksa `null`), KDV dökümü
    dosyanınkidir (ciroyu tutmuyorsa %10). AsilPOS bilmediği `kaynak`'ı yok sayar, günü yine alır (kasa `kaynak`'ı
    isteğe bağlı okur).
  - `"kasa_raporu"`: içe aktarılanı olmayan günde günün **kasa raporu**. Raporu olan günde föye bakılmaz (rapor boş olsa
    da).
  - `"foy"`: içe aktarılanı ve raporu olmayan günde **kapanmış eski kasa kaydı**. Kapanmış föy: bütün kasaları kapalı ya da
    kasası açılmadan satış yapılmış ve kesinleşmiş gün (`modposFoyInput`). Kasası açık föy ve gün içinde alınmış föysüz
    föy gitmez, satışsız gün de gitmez.
  - Aynı günün ilk kaynağı kazanır, boşsa da (gün gitmez, sıradaki kaynak yerine geçmez): içe aktarılan gün Patron'da
    satışsızsa o gün gitmez.
  - Föy günü **ay rakamına yedek** ayarından bağımsız gider (ayarın Ayarlar › eski kasadaki anahtarı 29 Kasım 2026'da kaldırıldı). Raporların başına kesintisiz uzanma kuralı
    da burada aranmaz. Karar 23 Kasım 2026, CONTRACT §9: AsilPOS Uzaktan boş gün göstermesin.
- `ciro` = ödemelerin toplamı (`kart + nakit + yemek + online + diger`): indirimden sonra, ödenmez / ikram hariç (Z
  toplamı ödenmezi içerse de; Kasa raporu › Ciro ve ödenmez). Panel ödenmezle ikramı tek tutar tutar: hepsi `odenmez`'de,
  `ikram` 0. `fis` Z'nin fiş (adisyon) sayısı, `zNo` eski kasanın Z no'su (metin, yoksa null).
- `indirim` bilinmiyorsa **`null`**, 0 değil. Föyde indirim alanı yoktur, bu yüzden föy gününde hep `null`. Kasa
  raporunda İndirim alanı isteğe bağlıdır; yazılmadıysa o gün de `null`. AsilPOS `null`'ı "indirim bilinmiyor" diye
  gösterir: brüt = ciro, indirim satırı yok.
- `kdv`, sırayla:
  1. Kasa raporunun yazarkasa dökümü (`okc_vat`) günün cirosunu kuruşu kuruşuna tutuyorsa oran oran o (matrah =
     toplam − KDV). Karaoke %20 böyle ayrı gelir.
  2. Eski kasa kaydının ya da Z'sinin KDV dökümü: eski kasa kaydı KDV dökümü vermez (docs/arsiv/MODPOS-API.md), panel de saklamaz.
     Bu adım bugün hiçbir gün için bir şey vermez.
  3. Tek satır %10, matrah = round(ciro × 100 / 110).

  %20 hiç varsayılmaz: Marina'da %20 yalnız karaokede, o da ancak döküm söylerse gelir. Satırların KDV dahil toplamı
  ciroya eşittir.
- Satışı, indirimi, ödenmezi ve fişi olmayan gün (kapalı gün, satışsız föy) gelmez. Tutarlar TL, iki ondalık, sıfırdan
  küçük değil.

**Kaynak sırası (MP5, 1 Aralık 2026).** **Neden:** Tuzla'nın eski kasa dönemi (9 Temmuz – 28 Kasım 2026) için eski kasa
Patron arşivi ham siparişlerle 143 günün 142'sinde kuruşu kuruşuna tutuyor; ucun eski sırası (kasa raporu > föy > içe
aktarılan) elle girilmiş rapor ve föy günlerini veriyordu: o günlerde fiş 0, Z no yok, indirim bilinmiyor, ödenmez 0;
10 günde ciro farkı (23, 24, 29 Ekim; 5, 8, 11, 12, 18, 24, 26 Kasım), 2 Kasım'da nakit ile yemek kartı yer
değiştirmiş, 28 Kasım 0 TL (o gün AsilPOS'un satışsız deneme gününün raporu var; eski kasa 22.740 TL). Ekim toplamı uçta
584.505,25, arşivde 584.950,50 (−445,25 = 23 Ekim −495 + 24 Ekim +50 + 29 Ekim −0,25). Uzaktan › Raporlar ve kasanın
Patron kıyası bu ucu gösterdiği için kaynak sırası değişti:
- Uçta **içe aktarılan gün varsa o esas**, bütün alanlarıyla; yoksa bugünkü sıra (kasa raporu, kapanmış föy).
- **Şube ayrımı:** yalnız istenen şubenin içe aktarımı (`modpos_import_days.branch_id`); Tuzla'nın içe aktarımı
  Marina'nın günlerine, Marina'nınki Tuzla'nınkine asla karışmaz.
- **Geçiş günü ve sonrası** (AsilPOS günleri) bu uçta hiç yoktur; kuraldan etkilenmez.
- **Etkilenmeyenler:** panelin ay rakamı (Gelir-gider, Satışlar, Genel bakış; `tillRows`) içe aktarılan günü hiç
  okumaz. Kasa raporu › Günden güne'nin sırası değişmedi (rapor > föy > içe aktarılan; içe aktarılan satırı yalnız rapor
  ve föyü olmayan günde; `loadKasaImportedDays`, `MODPOS_KASA_SIRASI`). Var olan rapor ve föy değişmez.
- **Kasalar yeniden çeker:** işaretin kural sürümü 2 oldu (`MODPOS_ISARET_KURALI`; aşağıda "Kasanın son çekimi"):
  aynı veriyle işaret bir kez değişir, her kasa bir sonraki bağlantı sorusunda (en geç 10 dakika) yeniden çeker. Yanıtın
  biçimi değişmedi (yalnız günlerin kaynağı).
- **Bilinen fark: 5 ve 8 Kasım 2026 (Tuzla).** Eski kasa bu iki günde iptal edilen siparişin tamamlanmış kısmi
  nakdini sayıyor: 5 Kasım K-977 (300 TL nakit; sipariş "Tüm ürünler silindi" ile iptal), 8 Kasım K-591 (110 TL nakit).
  Z kapanışı ve tamamlanan siparişler 18.228,00 ve 30.284,00 der; içe aktarılan (Patron) 18.528,00 ve 30.394,00 (nakit
  1.417,50 ve 2.795,00). İçe aktarılan esas olduğundan uç bu iki günü **Patron'un rakamıyla** verir (+300, +110). Veri
  düzeltmesi ayrı iştir (sahip / veri): içe aktarılan dosyada bu iki gün Z'ye göre düzeltilip yeniden içe aktarılır
  (MK4-c'ye dek Ayarlar › eski kasa geçmişi; o ekran kalktı, düzeltme artık veri düzeltmesi olarak yapılır: satır yenilenince işaret değişir, kasa yeniden çeker).
  Kanıt: 1 Aralık 2026 fark analizi (Tuzla, Patron arşivi, ham siparişler ve Z/föy karşılaştırması).
- Kod: `src/lib/asilpos/modpos-gunler.ts` (`MODPOS_UC_SIRASI`, `modposKaynakSirasi`), `src/server/asilpos/modpos-gunler.ts`
  (`loadModposDays`). Testler: `tests/modpos-ice-aktarim-esas.test.ts` (sabit tarihli Ekim örneği dahil),
  `tests/kasa-modpos-gunleri-db.test.ts`, `tests/mk4c-modpos-gunler-bayt-db.test.ts` (MK4-c: gövdenin SHA-256'sı kaldırma öncesi
  kodla aynı).

**Panelin ay kuralı değişmedi.** Panelin ay rakamı föy gününü yine yalnız Ay rakamına yedek açıkken sayar
(`tillRows`, docs/arsiv/MODPOS-API.md › Ay rakamına yedek). Açıkken de yalnız raporların başına kesintisiz uzanan föyleri
sayar. Bu yüzden AsilPOS'un Raporlar'ında ve Uzaktan'da, panelin Kasa ve Gelir-gider ekranlarının saymadığı bir eski kasa
günü görünebilir. Bu bilerek böyle: o günün rakamı panelde yalnız föyde durur. Ay rakamına girmesi istenirse rapor
girilir ya da yedek açılır (tests/asilpos-modpos-db.test.ts ikisini birlikte denetler).

**Ürün listesi** (`urunler`): şubenin Satışlar'a yüklenen eski kasa ürün listesi, **indirim öncesi** (liste = ciro + indirim),
dönem için tek blok (aylık liste gün gün bölünemez):
- Aylar: pencerenin içinde başlayan, listesi olan en son aya kesintisiz uzanan aylar (arada listesi olmayan ay varsa
  öncesi girmez).
- `to`: son ayın listesinin son günü (eski yüklemenin "Liste hangi güne kadar?" kaydı, yoksa ayın sonu), geçiş gününden
  önceki günü geçmez; `from`: ilk ayın 1'i, o aydan itibaren eski kasa günü varsa ilki (Marina 13 Kasım'da açıldı).
- Son gün **şubenin kendi kaydından** okunur (`integration_state` › `sales.coverage.sube`, Satışlar'ın eski yüklemesi
  yazardı, MK4-c'den beri yazan yok; kayıtlar okunur). Panelin ortak kaydı (`sales.coverage`) ayın tek kaydıdır: Tuzla aynı aya kendi
  listesini sonradan, örneğin "10 Kasım'a kadar" diye yüklerse ortak kayıt 10 Kasım olur, Marina'nın 13–21 Kasım bloğu
  yine 13–21 Kasım kalır. Bu kayıttan önce yüklenmiş listede ortak kayıt okunur. Panelin ay kuralı da aynı kaydı okur
  (yukarıda Günlük satış › Şubenin kendi kaydı).
- Satır: `ad` ve `boy` bağlı panel ürününün adı ve boyu (`M` / `L`; tek boy `null`), bağlanmamış satırda eski kasadaki ad;
  aynı (ad, boy) toplanır, tutara göre sıralı; en çok 500 satır, fazlası "Diğer ürünler" satırında (toplam değişmez).
- Hiçbir satırın `adet`'i ya da `tutar`'ı eksi değildir (AsilPOS eksi satırı düşürür, blok listeden büyük görünürdü).
  eski kasa ürün listesindeki eksi satır (iade, düzeltme) Satışlar'da ürüne bağlıysa ürünün satırında düşülür. Bağlanmamışsa
  toplanan satıra girer, eksiyi kapatacak kadar en küçük satırla birlikte: "Diğer ürünler ve iadeler". Tutar ve adet
  toplamı yine listeninkidir (liste = ciro + indirim denetimi bozulmaz). İade satırının adı görünsün istenirse Satışlar'da
  ürününe bağlanır.
- Listesi yoksa ya da toplamı eksiyse `null`. Marina 13–21 Kasım 2026: 31 satır, 240 adet, 29.415,00.

**Ay ay ürün listeleri** (`urunlerAylik`, 30 Kasım 2026; yalnız ekleme). **Neden (sahibin 30 Kasım 2026 isteği):**
"Eski kasadan alınan verileri AsilPOS'a ürün ürün detaylı döküm şeklinde mutlaka gir". Dönem bloğu (`urunler`) tek
parçadır; kasa onu yalnız seçilen aralık bloğun tamamını kapsayınca gösterir. Uzaktan › Raporlar › Ürünler'de Tuzla için
"Bu ay" ya da "Geçen ay" seçilince eski kasa ürünleri bu yüzden görünmüyordu. Panelde liste zaten ay aydır (Satışlar,
`sales_lines.month`, şube başına); uç aynı satırları ay ay da verir. `urunler` ve öbür alanlar **aynen** kalır (eski kasa
onları okur, yeni alanı okumaz); alan gövdenin sonuna eklenir.

```ts
urunlerAylik: Array<{ ay: "YYYY-MM"; from: "YYYY-MM-DD"; to: "YYYY-MM-DD"; tam: boolean; rows: ModposProductRow[] }>
```

- **Aylar:** pencerenin içinde başlayan (dönem bloğunun kuralı), listesi olan **her** ay, aya göre sıralı. Dönem
  bloğundan farkı: arada listesi olmayan ay olsa da önceki aylar gelir (her blok yalnız kendi ayını söyler). Listesi boş
  ya da toplamı eksi olan ay gelmez. Geçiş günü boşken boş dizi.
- **`rows`:** `urunler.rows` ile aynı biçim ve kural, ay başına: Satışlar'daki o ayın satırları (bağlı ürünün adı ve
  boyu, yoksa eski kasa adı), aynı (ad, boy) toplanır, tutara göre sıralı, eksi satır yok ("Diğer ürünler ve iadeler"),
  **ay başına** en çok 500 satır ("Diğer ürünler"). Tutar ve adet toplamı ayın listesininkidir, indirim öncesi.
- **`to`:** ayın listesinin son günü (şubenin kendi kapsam kaydı, yoksa ortak kayıt, yoksa ayın sonu) ile geçiş
  gününden önceki günden küçüğü. Geçiş ayında liste "ayın tamamı" diye yüklense de `to` geçiş gününden önce biter
  (Marina Kasım 2026: 21 Kasım; Tuzla Kasım 2026: 28 Kasım).
- **`from`:** ayın `to`'ya kadarki ilk eski kasa günü (`days`'teki ilk gün), yoksa ayın 1'i (Tuzla Temmuz 2026: 9 Temmuz).
- **`tam`:** ayın bütün eski kasa günleri (`days`) [from, to] içinde mi. Liste ay içinde bir güne kadar yüklenmiş ve
  sonrasında eski kasa günü varsa `false` (örnek: Kasım listesi 20 Kasım'a kadar, eski kasa günleri 28 Kasım'a kadar).
- **Şube ayrımı:** yalnız istenen şubenin satırları ve kapsamı; Tuzla'nın listesi Marina'nın ay bloklarına girmez,
  Marina'nınki Tuzla'nınkine (testler aşağıda).

**Kasa nasıl kullanır** (kasa ve Uzaktan tarafı ayrı PR'da, bu sözleşmeyle): alan yoksa eski paneldir, kasa
`urunler`'le eskisi gibi davranır. Varsa:
- Bir ay seçildiğinde ("Bu ay", "Geçen ay") o ayın bloğu gösterilir; `tam: false` ise "liste <to>'ya kadar" diye
  söylenir (bloğun günleri ayın eski kasa günlerinin hepsi değil).
- Seçilen aralık dönem bloğunu kısmen kapsıyorsa ("kismi") aralığın içine tümüyle düşen ay blokları toplanabilir:
  aynı (ad, boy) satırlar adet ve tutarla birleşir, aralık ayın bir kısmını kesiyorsa o ay eklenmez (ay listesi gün gün
  bölünemez). Ay blokları kesintisiz aylarda toplanınca dönem bloğunun toplamını verir.
- Çift sayım olmaz: ay blokları eski kasa dönemidir (geçiş gününden önce); AsilPOS'un kendi satışları geçiş gününden.

**Boyut:** gerçekçi bir dönem (5 ay × 150 satır) yaklaşık 47 KB; en kötü durum (pencerenin 13 ayı, her ay 500 satır, uzun
adlar) yaklaşık 610 KB (`tests/modpos-urunler-aylik.test.ts` ölçer, 1 MB'ı aşmaz). **İşaret:** ay ay listeler dönem
bloğuyla aynı girdilerden (Satışlar satırları, bağlı ürünlerin adı ve boyu, kapsam) gelir; işaret bunları zaten içerir
(aşağıda), ürün satırı ya da ayın kapsamı değişince işaret de değişir ve kasa yeniden çeker. Kod:
`src/lib/asilpos/modpos-gunler.ts` `modposProductsMonthly`; testler `tests/modpos-urunler-aylik.test.ts`,
`tests/asilpos-modpos-db.test.ts`, `tests/modpos-isaret-db.test.ts`.

**Bütçe:** AsilPOS kendiliğinden **iş günü başına en çok bir kez** çeker (gün açıldıktan sonraki ilk turda ya da
05:00'ten sonra); elle çekim düğmesi kasada MK4-a'dan beri yok (uç `POST /api/sync/lafmaliyet/modpos/pull` durur, **5 dakikada bir**den sık değil). AsilPOS'ta
`LAFMALIYET_URL` yoksa hiç istek gitmez; hata olursa kasa son iyi veriyi tutar. Panel hiçbir şey itmez ve dönemin
verisini saklamaz: her istek o anki kasa raporlarını, föyleri, içe aktarılan günleri ve listeyi okur (düzeltilen rapor
ertesi çekimde gider). 30 Kasım 2026'dan beri bağlantı yanıtındaki işaret değişince de çekilir (kasanın bu sözleşmeyi
okuyan sürümüyle) ve panel kasanın son çekimini saklar (aşağıda "Kasanın son çekimi: işaret ve günlük").

**KVKK:** kişi adı (raporu gönderen, sayan, föydeki personel, cari müşteri), kasa ve sayım rakamı, açılış, gider
gitmez; yalnız yukarıdaki alanlar.

#### Kasanın son çekimi: işaret ve günlük (30 Kasım 2026)

**Neden (sahibin 30 Kasım 2026 bildirimi):** Tuzla kasası, Ayarlar › eski kasa geçmişi (MK4-c'de kalktı) ile 29 Kasım 23:15'te içe aktarılan
143 günü kendiliğinden almadı; kasadaki "Eski kasa dönemini çek" düğmesi (MK4-a ile kalktı) kasiyer oturumunda pasifti, patron girişiyle
basınca geçmiş indi. Panelden kasanın alıp almadığı görülemiyordu: uç başarıda ve 4xx'te günlüğe satır yazmıyordu. Bu
bölüm panel tarafıdır; kasa aynı sözleşmeyi ayrı PR'da okur. Uçların yanıt biçimi, imza ve bağlantı özeti (`surum`)
değişmedi.

**Bağlantı yanıtında işaret.** `GET /api/panel/pos/baglanti` yanıtına isteğe bağlı `modpos: { isaret }` eklenir
(menü işaretinin kalıbıyla; yalnız imzadaki kasa anahtarının şubesinin). Kasa sözleşmesi, aynen:

> Bağlantı yanıtı `modpos?: { isaret: string }` (1–64 karakter, `[A-Za-z0-9._:-]`); yoksa eski panel ya da geçiş günü
> yok. Kasa işareti son çektiği işaretten farklı görünce eski kasa dönemini (`GET /api/panel/pos/modpos-gunler`) çeker.

- **İşaret** şubenin eski kasa döneminin içeriği değişince değişen kısa, kararlı bir değerdir: kural sürümüyle aşağıdaki
  girdilerin sha256'sının ilk 16 hanesi (`src/lib/asilpos/modpos-isaret.ts` `modposIsaret`). **Kural sürümü**
  (`MODPOS_ISARET_KURALI`): ucun günleri seçme kuralı değişince bir artar; aynı veriyle işaret bir kez değişir ve her
  kasa yeniden çeker, sonra yine yalnız girdiler değişince değişir. 1: ilk işaret (30 Kasım 2026); 2: MP5, içe aktarılan
  gün esas (1 Aralık 2026). Biçim aynı (16 hane `0-9a-f`). Girdiler, hepsi şubenin kendi satırlarından ve dönem
  penceresinden (geçiş gününden önceki 400 gün):
  - şubenin geçiş günü;
  - içe aktarmaları (`modpos_imports`): sayı, geri alınan sayı, son içe aktarma ve son Geri al anı (yeni içe aktarma
    ve Geri al işareti oynatır);
  - penceredeki kasa raporları: sayı, son güncellenme anı, sürüm toplamı ve ucun okuduğu sütunların özeti (md5;
    güncellenme anı yazılmadan düzeltilen rapor da yakalanır);
  - penceredeki saklanan föyler: sayı, son değişiklik anı, gün, durum, kesinlik, parmak izi ve sürümün özeti;
  - dönemin aylarındaki Satışlar satırları ve bağlı ürünlerin adı ve boyu (ürün bloğunun ve ay ay listelerin satırları
    bunlardan gelir; satırın adedi, tutarı, adı ya da ürünün adı veya boyu değişince işaret de değişir);
  - listenin son günü: ucun okuduğu kapsam (`readCoverage`: şubenin kendi `sales.coverage.sube` kaydı, kaydı olmayan
    ayda ortak `sales.coverage`), yalnız dönem penceresinin ayları (`modposKapsamOzeti`). Öteki şubenin ya da pencere
    dışındaki bir ayın Satışlar kaydı işareti oynatmaz.
- Okuma ucuzdur: geçiş günü (önbellekli ayar) ve tek toplu sorgu (`src/server/asilpos/modpos-isaret.ts`
  `loadModposIsaret`); bağlantı ucu kasa başına 10 dakikada bir sorar.
- Geçiş günü olmayan şubede alan gitmez. İşaret okunamazsa alan gitmez, bağlantı yanıtı yine 200 döner (hata yalnız
  günlüğe: "[asilpos baglanti] eski kasa işareti okunamadı"). Alan özete (`surum`) ve öbür alanlara girmez; eski kasa
  bilinmeyen alanı okumaz.

**Günlük.** Eski kasa dönemi ucu her istekte (200, 400, 401, 409, 503; okuma düşerse 500) tek satır yazar
(`src/server/asilpos/modpos-gunler.ts` `serveModposDays`, biçim `modposGunlukSatiri`; kasa anahtarları okunamazsa
route'un catch'i `modposHataGunlugu` ile `anahtar=- durum=500` yazar, satır yinelenmez):

```
[asilpos modpos] anahtar=<anahtarın şubesi|-> sube=<sorgudaki şube|-> durum=<status> gun=<n> kaynak=kasa_raporu:<n>,foy:<n>,ice_aktarim:<n> gecis=<geçiş günü|-> urun=<ürün satırı>
```

`anahtar` imzanın tuttuğu anahtarın şubesi (imza tutmazsa `-`), `sube` sorgudaki şube yalnız şube desenine uyuyorsa
(değilse `-`; ham sorgu yazılmaz). Sır (anahtar, imza) ve kişi adı yazılmaz. Canlıda Vercel'in çalışma günlüğünde
"asilpos modpos" diye aranır.

**Kasanın son çekimi.** Uç 200 döndükten sonra (`after`, yanıtı bekletmez; hata yanıtı bozmaz)
`integration_state` › `pos_modpos_kasa:<şube>` = `{ at, gun, isaret }` yazılır (`noteModposKasa`): yanıtın anı, gün
sayısı ve içerikten **önce** okunan işaret (kayıttaki işaret kasanın aldığından yeni olmasın; okunamadıysa `null`).
Hata yanıtında yazılmaz. (Ayarlar › Eski kasa geçmişi kartı ve onun "kasaların aldığı" satırı MK4-c'de kalktı; kayıt
yazılmaya devam eder, b4'te kalkacak.) Testler: `tests/modpos-isaret.test.ts`, `tests/modpos-isaret-db.test.ts`.

### Eski kasa geçmişini içe aktarma (29 Kasım 2026; ekran MK4-c'de kalktı)

**Kalktı (2 Aralık 2026, MK4-c):** Ayarlar › **Eski kasa geçmişi** (dosyayla içe aktarma, önizleme, parmak izi, "Geri al"),
Satışlar'ın eski kasa ürün listesi dosya yüklemesi ve Site menüsü › "Eski kasa adları" aracı kaldırıldı (sahibin 2 Aralık
isteği: eski kasa tarzı veri yükleme yerleri silinsin). **Veri ve okumalar aynen kalır:** içe aktarılmış günler
(`modpos_import_days`) ve içe aktarma başlıkları (`modpos_imports`), Satışlar'ın eski aylardaki yüklenmiş satırları
(`sales_lines`) ve kapsam kayıtları silinmedi, göç yok; kasaya giden eski kasa dönemi ucunun (`GET /api/panel/pos/modpos-gunler`) yanıtı bayt düzeyinde aynıdır
(`tests/mk4c-modpos-gunler-bayt-db.test.ts`); Kasa ekranı içe aktarılan günleri okur (okuma işlevleri
`src/server/asilpos/modpos-gecmis.ts` dosyasında yerinde, artık yalnız okur, yazan yol yok). Kaldırılan eylemlere eski
bir sekmeden gelen istek Next'in "eylem bulunamadı" yanıtıyla (500 değil) düşer ve sayfa "panel güncellendi, bu sekme
eski" der (P-204). Yeni içe aktarma ve geri alma artık yoktur; gerekirse veri tabloyla düzeltilir (Tuzla'nın
5 ve 8 Kasım arşiv günleri için KALANLAR.md'ye bakın). Aşağısı, verinin nereden geldiğini ve nasıl okunduğunu anlatan
tarihçedir (biçim ve kurallar kodda artık yok; `src/lib/asilpos/modpos-ice-aktarim.ts` yalnız gün tipini taşır).

**Neden (sahibin 29 Kasım 2026 isteği):** Tuzla 29 Kasım 2026'da AsilPOS'a geçti; kasanın eski kasa dönemi (9 Temmuz – 28
Kasım 2026) gelmiyordu. Panel eski kasa kaydını 1 Kasım 2026'dan beri çekiyordu (docs/arsiv/MODPOS-API.md › Kurulum,
`MODPOS_SYNC_FROM`); föy API'si günde 2 çekim hakkıyla geriye doğru aylarca gün çekemez ve ürün satırı vermez. Geçmiş
Eski kasa Patron'un rapor ekranlarından (Ciro › Günlük, İndirim, Kasa Föyü, KDV; Satış › ürün bazlı) çıkarılıp tek dosyayla
(`modpos-gecmis.json`: günler ve aylık ürün listeleri) içe aktarıldı: günler `modpos_import_days`'e (aynı şube ve gün
yeniden içe aktarılınca satır yenilenirdi), ürün listeleri Satışlar'ın listesine (`sales_lines`, `import_batch` işaretli;
listesi olan ay değişmezdi), başlık `modpos_imports`'a (kim, ne zaman, dosya, özet) yazılırdı. Kasa raporu ve föy
satırlarına hiç yazılmadı. Ödenmez ve ikram tek tutarda saklanır (bu ucun kuralı: hepsi `odenmez`'e).

İçe aktarılan gün kasaya **yalnız bu uçtan** gider ve 1 Aralık 2026'dan beri (MP5) **esastır** (içe aktarılan > kasa
raporu > kapanmış föy; yukarıda "Kaynak sırası (MP5)"). Panelin ay rakamına, Gelir-gider'e, Satışlar'a, Genel bakış'a,
zile ve e-postalara girmez.

**Asil yönetim panelinde nerede görünür (30 Kasım 2026):** Kasa raporu › Günden güne'de, kasa raporu ve kapanmış föyü
olmayan günde salt okunur satır ("Eski kasadan içe aktarıldı": ciro, ödeme türleri, indirim, ödenmez / ikram, fiş, Z no,
KDV dökümü); önceki aylar kartın ay seçicisinden (şubenin en eski verisinden bu aya). Satırlar bu ucun yükleyicisinden,
Kasa raporu'nun sırasıyla (`loadKasaImportedDays`, `loadModposDayInputs`: rapor > föy > içe aktarılan, MP5'te
değişmedi; geçiş günü ve sonrası yok, yalnız sayfanın şubesi). Ayın
özetine ve ay rakamına girmez; ay başlığında ayrı satır "Eski kasadan içe aktarılan: N gün, X ₺". Ayrıntı
[KASA-RAPORU.md › Yönetici](KASA-RAPORU.md#yönetici). Geçiş günü girilmemiş şubeye de yazılabilir; uç geçiş
günü girilene kadar o şube için gün vermez. Kasa günleri bir sonraki çekimde alır (iş günü başına bir kez, panelin işareti değişince ya da hatadan 30 dakika sonra;
elle çekim düğmesi yok).

## Gün sonu otomasyonu (22 Kasım 2026)

Yalnız AsilPOS'un şubesinde (Marina) ve geçiş gününden itibaren (`src/server/asilpos/gun-sonu.ts`, saf kuralları
`src/lib/asilpos/gun-sonu.ts`). Tuzla (eski kasa) bu yoldan hiç geçmez: raporu, e-postası ve föyü bugünkü gibi.

**Tetik:** `POST /api/pos/gun` 200 ve `counted: true` döndükten sonra (`after()`; kasa yanıtı e-postayı beklemez) ve
günlük iş (`/api/cron/gunluk`, adım "AsilPOS gün sonu"): son 7 günün (geçiş gününden önce değil) gün sonları yeniden
işlenir. İşlenmiş gün hiçbir şey yapmaz; gece gönderilemeyen e-posta sabah gider, geçiş günü sonradan girildiyse eksik
günler (en çok 7 gün geriye) yakalanır.

**Sabah işinin sırası (26 Kasım 2026):** adımın bütçesi kısadır (sabah işinin kuyruğunda yaklaşık 8 sn), önceden günler
eskiden yeniye işlendiği için en yeni gün yetişmeyebilirdi. Artık işi bekleyen günler önce ve **yeniden eskiye** (dünkü gün
ilk) işlenir: hiç işlenmemiş, rapor adımı bugünkü içerikle işlenmemiş (yazım düştü, düzeltme gelip işlenmedi) ya da gün
sonu e-postası bugünkü içerikle gitmemiş gün (`dayEndPending`, `catchUpOrder`). İşlenmiş günler (Pavo, fotoğraf ve
çalışan e-postasının yeniden denemesi) sona kalır. Son ana 2 sn'den az kalınca yeni güne başlanmaz: başlanamayan bekleyen
gün adımda hata olur ("2026-11-22 süre yetmedi"; Ayarlar › Günlük işler), sonraki tetik dener; işlenmiş gün sessizce
kalır. Davranış idempotenttir: ikinci çalışma rapor yazmaz, e-posta göndermez. Kasa zinciri bozulmaz: yeni gün eski
günden önce yazıldığından devir denetimi (açılış ↔ önceki raporun devri, raporun notunda) eski günü görmemiş olabilir;
aynı çalışmada bir gün yazıldıysa (ya da düzeltildiyse) ondan sonraki ve ondan önce işlenen günlerin (yalnız e-postası
düşmüş dünkü gün de) raporu eskiden yeniye bir kez daha hesaplanır (devir değişmediyse hiçbir şey yazılmaz). Eksik gün gün
içinde kasadan gelirse de (28 Aralık 2026) **ondan sonraki ilk raporun** açılışı ve notu yeni devirle kendiliğinden düzelir
(`sonrakiDevriDuzelt`): günler sırasız gelince, aradaki gün yokken yazılan rapor daha eski bir günün devriyle karşılaştırılıp
"açılış tutmuyor" diye not almış oluyordu. Yalnız hiç kimsenin dokunmadığı kendiliğinden rapor değişir (elle kaydedilen,
onaylanan ya da düzeltilen rapora dokunulmaz), yeniden e-posta gitmez. Sabah işi de kişinin dokunduğu raporu, günün içeriği
aynıysa yeniden yazmaz: yalnız notu yenilenir (kişi notu değiştirmediyse); gönderen, sürüm ve rakamlar kalır, işlem geçmişine
bir satır düşer. O güne yeni içerik geldiyse aşağıdaki **Düzeltme** kuralı geçer.
Aynı şubenin günleri aynı anda gelse de sırayla işlenir: süreç içinde sıra bağlantı almadan beklenir (`kasaSirasinda`), öbür
sunucu örneklerine karşı danışma kilidi vardır. Bekleme ve raporun tek sorgusu en çok 20 sn sürer (`KASA_SIRASI_SINIRI_MS`): takılan
tek gün o kasanın sonraki günlerini durdurmaz, sınırda düşen günü sabah işi tamamlar. Kilidi tutan işlem ikinci bir veritabanı bağlantısı istemez (okumalar işlemin
kendi bağlantısından); yoksa bekleyen günler havuzu doldurur ve hepsi birbirini beklerdi (`tests/gun-sonu-havuz-db.test.ts`). Yöneticinin
sildiği otomatik raporun günü sonradan düzeltme gelince de işlenmiş sayılır (rapor yeniden yazılmaz, gün her sabah öne
geçmez).

**Kasa raporu kendiliğinden yazılır** (`writeAutoReport`, tek işlem, geç raporun ve raporun kilidi altında):

- Rapor yoksa ve AsilPOS'ta sayım varsa: "AsilPOS'tan doldur"un eşlemesiyle (Z, ödemeler, ödenmez, indirim, açılış, gün
  içinde giren, gün içinde çıkan: panelin Kasadan çıkanlar'ı girildiyse o, yoksa AsilPOS'un harcama + teslimi; teslim
  edilen 0, sayılan nakit AsilPOS'un sayımı; Faz 2'de gövdede varsa yazarkasa Z no'su; gün sonu tamda Banka POS ve
  yazarkasa alanları, aşağıda). Gönderen "AsilPOS (otomatik)" (veritabanında eski adıyla). Not: "AsilPOS gün sonundan otomatik yazıldı." ve yalnız
  cihazların boşlukları, tam metniyle ("Eksik: Banka POS: Pavo gün sonu alınamadı (hata 5085: …); AsilPOS'ta Yönetim ›
  Yazarkasa POS › Gün sonu (banka) › Cihazda gün sonu al."); "panelden ekleyin" yok. AsilPOS'un kapanış notu (`z.closeNote`) da nota
  eklenir. Açılış önceki raporun devrinden farklıysa nota yazılır, AsilPOS'taki
  açılış kalır; Faz 3'te AsilPOS'ta yazılan açılış farkının nedeni de (yukarıda "Faz 3: kasa zinciri"). Gün içinde çıkan,
  AsilPOS'un kasa hareketleri satır satır geldiyse o satırların toplamıdır. Rapor kapalı gün işaretini kaldırır ve günün bekleyen geç rapor isteğini kapatır (elle girilen rapor gibi).
- **Cihaz rakamları cihazdan, uydurma değer yok (gün sonu tam, 24 Kasım 2026; yalnız AsilPOS günleri, Tuzla / eski kasa
  değişmedi):** Banka POS, Pavo'nun kendi gün sonlarından yazılır (`bankPosAuto`): bu AsilPOS gününün başarılı bütün
  gün sonlarının toplamı (`bankPos.batches[].total`; gün ortasında elle alınan da), batch listesi olmayan eski gövdede son
  sonucun `pavoCard`'ı. Yazarkasa alanları AsilPOS'un cihaz belgelerinden (`okc`; `okcAuto`): fiş sayısı ← `docs`,
  günlük toplam, nakit, kart, yemek kartı, diğer, KDV dökümü (`{rate, total, vat}`) ve KDV toplamı (döküm hesaplanamadıysa
  boş). Yazarkasa Z no'su AsilPOS'un `z.okcZNo`'su (`okc.zReport` false iken boş Z no eksik sayılmaz). AsilPOS Z no
  göndermediyse personelin gün sonu fotoğrafında (Pavo'nun detaylı Z'si) okunan Z no boş alana yazılır (aşağıda); AsilPOS
  sonradan gönderirse onunki geçer. Kümülatif, KDV kümülatifi ve yazarkasa dışı tahsilat yalnız fotoğraftan (yönetici). **Cihazın rakamı yoksa
  alan boş kalır** ve not tam olarak nedenini söyler: Pavo alınamadı ("Banka POS: Pavo gün sonu alınamadı (hata {kod}:
  {mesaj}); AsilPOS'ta Yönetim › Yazarkasa POS › Gün sonu (banka) › Cihazda gün sonu al"), sonuç belirsiz ("Banka POS: Pavo gün sonunun sonucu belirsiz;
  AsilPOS'ta Yönetim › Yazarkasa POS › Gün sonu (banka) › Doğrula"), Pavo sonucu gelmedi ("Banka POS: AsilPOS'tan Pavo gün sonu gelmedi"),
  batch'in tutarı okunamadı ("Banka POS: Pavo gün sonunda tutar okunamadı"), cihaz belgesi yok ("Yazarkasa: AsilPOS'ta
  cihaz belgesi yok"). Son sonuç başarılı değilse önceki batch'lerin toplamı da yazılmaz (kapanıştan sonraki kart henüz
  hiçbir batch'te değil); başarılı sonuç yalnız gün içinde alınmışsa da (hiçbir batch `dayClosed` değil) boş kalır: "Banka POS:
  Pavo'nun kapanış gün sonu gelmedi (yalnız gün içinde alınan var); AsilPOS'ta Yönetim › Yazarkasa POS › Gün sonu (banka) › Cihazda gün sonu
  al" (uçtan uca günde kapanıştaki son başarılı sonuç gün ortasındaki 000278 = 240'tı). Föyde personelin yazdığı kart sayımı (`z.methodCounts`) Banka POS'u doldurmaz (yalnız bilgi;
  sahibin sorusu (b)). Rapor kapanışta, Pavo sonucundan önce yazılır; Pavo sonucu aynı günün ikinci gönderimiyle gelince
  boş Banka POS dolar (birleştirme). Boş gelen değer kayıtlı değeri hiç silmez: sonradan alınamayan bir gün sonu, elle
  ya da önceki sonuçla yazılmış Banka POS'u boşaltmaz. AsilPOS'ta sayım yoksa rapor hiç yazılmaz ("sayım yok"); AsilPOS
  sayımla yeniden gönderince yazılır.
- **Düzeltme:** AsilPOS aynı günü yeniden gönderirse yalnız elle değişmemiş alanlar güncellenir (kayıtlı değer son
  otomatik değere eşitse); personelin ya da yöneticinin düzelttiği alan ve Banka POS korunur. Önceki sürüm geçmişe
  yazılır, işlem geçmişine "Kasa raporu güncellendi (AsilPOS otomatik)" düşer. Kişinin kaydettiği rapora yeni içerik gelirse de
  böyledir: yeni sürümün göndereni "AsilPOS (otomatik)" olur, kişinin sürümü ve adı geçmişte kalır.
- Rapor elle girildiyse (yönetici gün sonundan önce, sayımsız günde ya da AsilPOS göndermezken yedek yolla girdi; eski
  kayıtta personel) Z'sine, kasasına ve notuna dokunulmaz (AsilPOS'tan farklı yazılanları mevcut uzlaşma gösterir); **yalnız
  boş cihaz alanları dolar** (denetim 25 Kasım 2026, bulgu 6; `humanDeviceFill`): Banka POS boşsa Pavo'nun gün sonundan,
  yazarkasa alanlarının hiçbiri yazılı değilse AsilPOS'un cihaz belgelerinden ve yazarkasa Z no'sundan, grup olarak (bir
  yazarkasa alanı elle yazılmışsa hiçbiri yazılmaz: iki kaynağın rakamı karışmaz). Elle yazılan alan ezilmez, cihazın
  rakamı yoksa alan boş kalır; dolan alan bir daha yazılmaz (Pavo'nun sonucu ikinci gönderimle gelince boş Banka POS o
  zaman dolar). Önceki sürüm geçmişe, işlem geçmişine "Kasa raporu güncellendi (AsilPOS otomatik)"; gönderen ve sayan
  değişmez (Z, kasa ve not elle girenin; rapor listesi, kart başlığı ve e-posta onu gösterir); rapor yeniden e-postalanmaz. Önceden yöneticinin akşam girdiği AsilPOS gününde Pavo
  karşılaştırması ve yazarkasa KDV dökümü sessizce kayboluyordu. Yönetici otomatik raporu silerse yeniden yazılmaz.
  Geçiş gününden 7 günden eski güne rapor yazılmaz (geç rapor yöneticinin işi).

**Personelin tek işi: gün sonu fotoğrafı** (sahibin isteği, 24 Kasım 2026: "sadece gün sonu Asil yönetim paneline personel foto
atsın"; `src/server/asilpos/foto.ts`, kurallar `src/lib/asilpos/foto.ts`):

- **Pavo detaylı Z basar** (sahibin yanıtı, 24 Kasım 2026: "Pavo cihazdan fiş isteyince veriyor, Z olarak detaylı"):
  Marina'nın Pavo'su istenince tek fişte banka gün sonunu (batch'ler) ve Z'nin rakamlarını (Z no, satış toplamı, nakit,
  kart, yemek kartı / diğer, KDV satırları) basar; yalnız "Z basmayan e-Arşiv cihazı" değildir. AsilPOS `okc.zReport`'u
  Pavo için hâlâ false gönderir: panel buna bakmaz. Personelden **tek fotoğraf** istenir: "Pavo'dan gün sonu fişini
  (detaylı Z) alın ve fotoğrafını ekleyin" (birden çok fotoğraf da alınır, iki ayrı fotoğraf istenmez). Yalnız ayrı mali Z
  basan cihazda (TokenX, `zReport`) yazarkasa Z'si ayrıca istenir.
- **Tuzla'nın Beko'su (`okc.provider: "tokenkablo"`, TK1)**: Beko Token altyapılı ve kablolu; Z ve gün sonu komutunu
  desteklemez, personel Z'yi cihazdan elle alır. AsilPOS `zReport: true` gönderir; Pavo olmadığı için `bankPos` hiç gelmez.
  Personelden **tek fotoğraf** istenir ve metin Pavo'yu anmaz: "Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin"
  (Kasa sayfasının alt başlığı, kart satırı, Bugün satırı ve zil aynı metni söyler; rapora bağlı fotoğrafın adı "Beko
  yazarkasa Z raporu"; fotoğraf yazılım Z'si gibi okunursa uyarı da Beko'yu söyler). Gün sonu notunda Banka POS eksiği
  "Banka POS: Beko yazarkasada AsilPOS'a banka gün sonu gelmez; Beko yazarkasadan alınan Z raporunun fotoğrafına bakılır",
  Z no eksiği "Z no AsilPOS'ta yok; … fotoğrafından okunur" der (Z no fotoğraftan yazılır: `applyPhotoZNo`). Pavo ve
  TokenX metinleri değişmedi. Metni cihaza göre seçen kural `asilposPhotoNeed`'in `beko` işaretidir (yalnız Beko'da var).
  Beko'da mali Z'yi AsilPOS'tan otomatik almak bugün mümkün değil (Token bunu desteklemiyor); kalıcı çözüm bu uyarı ve
  fotoğraftır. Gün sonundan önce (bugünün `okc`'si henüz gelmedi) personelin gördüğü cümle şubenin son gönderdiği `okc`'den
  (`asilposIsBeko`) seçilir: Tuzla'da "… sonra Beko yazarkasadan alınan Z raporunun fotoğrafını eklersiniz" (Bugün'ün akşam
  satırı, Kasa sayfasının bilgi kutusu, akşam zili); öbür şubede Pavo cümlesi aynen. Personelin raporundaki kısa satır Beko'da
  "Banka POS henüz gelmedi" demez (banka gün sonu hiç gelmez); yönetici asistanı Beko gününde eksiği "Banka POS (Beko:
  AsilPOS'a gelmez)" diye adlandırır.
- Otomatik raporlu AsilPOS gününde personelin Kasa sayfası raporu salt okunur gösterir (Düzenle, Silinmesini iste ve
  Düzeltme öner yok; altında "Rakamlar AsilPOS'tan geldi; kasayı yönetici kontrol eder.", farkı ima eden "AsilPOS'ta
  düzeltin" değil; sayım personele kör, aşağıda "Kör kasa"; WhatsApp ile gönder ve Metni kopyala sayımsız metinle) ve tek bir
  "Gün sonu fotoğrafı" kartı. Sayfanın alt başlığı "Rakamlar AsilPOS'tan geldi; Pavo'dan gün sonu fişini (detaylı Z) alıp
  fotoğrafını ekleyin." ("Kapanışta Z raporunu alın, kasadaki nakdi sayın…" değil). Kart eklenince "Fotoğraf alındı",
  okunamadı ya da yanlış belgeyse "Fotoğraf okunamadı / yanlış belge, yeniden çekin" der; Pavo'nun sonucu AsilPOS'a henüz
  gelmediyse de iş aynıdır ("alındı" denmez, gün tamam sayılmaz; fiş çekilince tamam). Rapora bağlı fotoğrafın adı
  "Pavo gün sonu fişi" ("Banka POS Z" değil; "Yazarkasa Z" yalnız ayrı mali Z basan cihazda). Personel fotoğraf ↔ rapor
  farkını hiç görmez: eski "Fotoğraftan farklı yazılan: …" kutusu ve WhatsApp metnindeki satırı AsilPOS'un otomatik
  gününde personelden süzülür (`staffPhotoDiffs`); notun yönetici yönergesi ("Eksik: Banka POS … AsilPOS'ta Yönetim ›
  Yazarkasa POS › Gün sonu (banka) › Cihazda gün sonu al") personele kısa nötr satırdır: "Banka POS henüz gelmedi; yönetici ilgileniyor"
  (`staffAutoNote`; yönetici yazdıysa yok). Kasadan çıkan satırlarındaki "Fiş fotoğrafı ekle" eskisi gibi (isteğe bağlı).
  Tuzla / eski kasa ve elle girilen günler değişmedi. Yönetici Düzenle'yi görür; elle düzelttiği alanı sonraki otomatik
  güncelleme ezmez.
- **Gün sonundan önce** (son denetim, 24 Kasım 2026): AsilPOS gününde (Marina, geçiş gününden itibaren) AsilPOS'un gün sonu
  gelmeden ve rapor yokken personel kasa formunu görmez; yerinde "Kasa raporu AsilPOS'tan gelecek: Kapanışta AsilPOS'ta
  Günü kapat'a basın; rapor AsilPOS'tan gelir, sonra Pavo'nun gün sonu fişinin (detaylı Z) fotoğrafını eklersiniz." yazar
  (alt başlık, Bugün'ün akşam satırı ve zil de aynı işi söyler; "kasadaki nakdi sayıp girin" denmez). Personel girseydi
  otomasyon raporu "elle girildi" sayar, Z'yi ve kasayı AsilPOS'tan yazmazdı (yalnız boş cihaz alanları dolardı). Sunucu da reddeder
  (`saveCashReport`): personel AsilPOS gününde yeni rapor yazmaz, otomatik raporu değiştirmez ("rakamlarını yalnız yönetici
  düzeltir"), yöneticinin yedek yolla elle girdiği raporu da değiştirmez (kör kasa, 25 Kasım 2026; aşağıda). AsilPOS hiç
  göndermezse raporu yönetici girer; dünden eski gün personelin geç rapor yolundan girilir.
- **Kör kasa** (denetim 25 Kasım 2026, bulgu 0; `src/lib/asilpos/kor-kasa.ts`; panelde girilen eski kasa günlerinin karşılığı [KASA-RAPORU.md](KASA-RAPORU.md#kör-sayım) › Kör sayım): kasiyer AsilPOS'ta çekmeceyi kör sayar
  (`kasa.rakam` yok); panel de AsilPOS'un şubesinde geçiş gününden itibaren personele **açılışı, sayılan nakdi, teslimi,
  olması gerekeni, kasa farkını ve ertesi güne devri göstermez**. Önceden kasiyer kapanıştan saniyeler sonra panelde ve
  Bugün'de "750 ₺ eksik" görüyor, ekran ona AsilPOS'ta düzeltip yeniden göndermesini söylüyordu. Kurallar:
  - Personelin yükü (`blindForStaff`, `blindReport`): raporun açılışı, sayılanı, teslimi ve farkı sıfır, `blind`
    işaretli; notun açılış cümleleri ("Açılış önceki raporun devrinden …", "Açılış AsilPOS'ta beklenenden … (beklenen …)",
    "Neden (AsilPOS): …") çıkar. AsilPOS'un gün sonundan forma giden açılış, sayılan ve teslim alanları ve AsilPOS'un olması
    gerekeni satırı (`blindAsilposDay`), önceki raporun devri, ertesi günün açılışı, sürümler ve bekleyen istekler hiç
    gitmez. Otomatik rapor da yöneticinin elle girdiği rapor da böyle. Kasa sayfası AsilPOS'u okuyamazsa (geçici hata)
    gizleme açılmaz: AsilPOS'un şubesinin kasasında personele kör sayılır (`staffBlindView`).
  - Teslim (patrona verilen) kasiyerin AsilPOS'a kendi girdiği kasa hareketidir: "gün içinde çıkan"ın ve "AsilPOS'ta
    harcama … + teslim …" bilgi satırının parçası olarak personelde kalır (inceleme, 25 Kasım 2026). Açılış ve sayılan
    olmadan olması gereken ve fark çıkmaz; raporun ayrı teslim alanı sıfırdır.
  - Kayıtlı rapor kartı farkın yerine "Gün sonu alındı" der (altında otomatik raporda "Rakamlar AsilPOS'tan geldi;
    kasayı yönetici kontrol eder.", elle girilmiş raporda "Rapor elle girildi; kasayı yönetici kontrol eder."; sayfanın
    alt başlığı elle girilmiş raporda "Gün sonu AsilPOS'ta alınır; bu günün kasa raporu girildi, kasayı yönetici kontrol
    eder."), döküm özetinde "sayılan" yok; dökümün kasa bölümünde yalnız
    nakit satış, gün içinde giren ve çıkan, altında "Kör sayım: açılış, sayılan nakit ve kasa farkı yalnız yöneticide."
    Rapor salt okunur (Düzenle, Silinmesini iste ve Düzeltme öner yok). Eski AsilPOS günü kartı (dünden eski 14 gün) da
    aynı dökümü gösterir.
  - **WhatsApp metni sayımsız** (sahibin isteği, 28 Kasım 2026: "WhatsApp kopyala gitmiş Asil yönetim panelinde, o olsun"): kayıtlı
    rapor kartında **WhatsApp ile gönder** ve **Metni kopyala** personelde yine var (24 ve 25 Kasım'dan beri yoktu). Metin
    dökümün gösterdiği kadardır (`whatsappText(…, { blind: true })`): başlık (numara, şube, gün, gönderen ve sayan), Z no
    ve fiş sayısı, fotoğraf satırı, Z bölümü (satış, ödeme türleri, indirim), kasa bölümünde yalnız nakit satış, gün
    içinde giren ve çıkan (kasadan çıkan satırlarıyla, AsilPOS'un teslimi dahil), altında "Kör sayım: açılış, sayılan
    nakit ve kasa farkı yalnız yöneticide.", kart bölümü, zayi / ikram ve not (açılış cümleleri çıkmış, yönetici
    yönergesi yerine "Banka POS henüz gelmedi; yönetici ilgileniyor"). Açılış, sayılan, teslim, olması gereken, kasa
    farkı, ertesi güne devir, açılış ↔ devir ve ertesi günün açılışı uyarıları, "Değişen" satırı (sürümler sayılanı
    taşır) ve AsilPOS'tan farklı yazılanların sayıma ait satırları (açılış, sayılan, devir) metne girmez; alanlar dolu
    gelse de metin onları sıfırlar. Otomatik raporda fotoğraf ↔ rapor farkı yine personele gitmez (`staffPhotoDiffs`).
    Yöneticinin metni ve Tuzla (eski kasa) günü bayt bayt eskisi gibi (`tests/whatsapp-kor.test.ts`).
  - Bugün: "AsilPOS gün sonu · Fotoğraf alındı" ve elle girilmiş raporda "Ali gönderdi" (fark yok). Kasa sayfasının
    **Son 7 gün** listesinde AsilPOS gününün farkının yerinde gri "Sayım AsilPOS'ta" rozeti. Personelin zili zaten farkı
    söylemez; çalışanların gün sonu e-postası da (`sendStaffDayEnd`).
  - Sunucu: personel AsilPOS gününün raporunu formdan yazamaz (yöneticinin elle girdiği de: "AsilPOS gününün kasa raporunu
    yalnız yönetici düzeltir; yanlışlık varsa yöneticinize yazın.") ve düzeltme öneremez (`proposeCashCorrection`): ikisinin
    yanıtı farkı taşırdı. WhatsApp metnini isteyen eylem (`cashReportWhatsapp`) reddetmez, sayımsız metni verir (Kasa
    sayfasındaki metnin aynısı; 28 Kasım 2026'ya kadar reddediyordu).
  - Yönetici (rakam yetkisi) her şeyi eskisi gibi görür: kart, Kontrol listesi, e-posta, zil. Tuzla (eski kasa) ve geçiş
    gününden önceki gün değişmedi.
  - Kapsam dışı (bilinçli): AsilPOS'un hiç göndermediği güne personelin geç raporu (yazarkasa Z fotoğrafıyla, yöneticinin
    onayına) eski yoldur: sayımı panelde kendisi yazar, form sonucu gösterir (o gün AsilPOS'ta kör sayım yoktur). Önceki
    halka AsilPOS'un kör günüyse onun devri (sayılan − teslim) personele gitmez: açılış önerilmez, "… raporunun devri"
    satırı yok, sunucu açılış ↔ devir farkını sormaz (hata metni farkı söylerdi; `staffBlindOn`). Yönetici onayda
    devirle karşılaştırır.
    Gün kapandıktan sonra kasa yeniden sayılırsa gün sonu e-postası yeniden gider, konusunda "kasa sayıldı" yazar.
    "Personel kasa farkını görsün" şube ayarı yoktur.
- Otomatik raporlu AsilPOS gününde personelin "Kaldırılmasını iste" düğmesi ve isteği fotoğrafın okuma farkına bakmaz
  (fark fotoğraf ↔ AsilPOS karşılaştırmasıdır, yalnız yöneticinin; düğmenin kaybolması farkı ele verirdi). Yöneticinin
  onayı farka yine bakar (`readingBlocksRemoval`).
- Fotoğraf `attachAsilposDayPhoto` ile rapora bağlanır (yazarkasa bölümü, `kasa-okc`, en çok 3): kaydetme yolu
  (`saveCashReport`) yok, sürüm yok, gönderen ve sayan değişmez, onay yok (rakam değişmiyor). Personel günden 14 gün
  (`LATE_REPORT_DAYS`) içinde, ertesi günün raporu girilmiş olsa da ekler; yalnız kendi yüklediğini; işlem geçmişine
  "Gün sonu fotoğrafı (AsilPOS günü)" düşer. Fotoğraf kaldırma kuralı aynı. Rapor yokken (AsilPOS'ta sayım yok) fotoğraf
  günün kaydında bekler (`asilpos_day_ends.pending_photos`), rapor yazılınca bağlanır; rapor elle girilirse
  (`writeCashReport`, ya da AsilPOS'un sonraki gönderiminde elle girilmiş rapor) o rapora bağlanır
  (`adoptPendingDayPhotos`), sahipsiz kalmaz. Dünden eski AsilPOS gününde de
  personel geç rapor değil yalnız bu kartı görür; AsilPOS'un gün sonu gelmiş güne geç rapor isteği açılmaz
  (`CASH_REQUEST_TEXT.lateAsilpos`). AsilPOS'un gönderimi olmayan günde eski yol (yazarkasa Z fotoğrafıyla geç rapor).
- Gün, otomatik rapor ve istenen fotoğraflar eklenince tamamdır (`asilpos_day_ends.missing`: cihaz boşlukları ve fotoğraf
  eklenene kadar `photo`). Bugün'de personelin satırı fotoğraf eklenene kadar "Gün sonu fotoğrafı" (dünkü de "Dünkü gün
  sonu fotoğrafı"); "Raporu gönder" yok. Personelin zilinde de aynı iş: "Gün sonu fotoğrafı bekliyor" (bugün ve dün;
  fotoğraf eklenince kalkar).
- **Sayımsız gün** (gün sonu geldi, çekmece sayılmadı, rapor yazılmadı; `asilposNoCountDays`): personelin Bugün satırı ve
  zili "Kasa sayılmadı": çekmeceyi AsilPOS'ta Kasa › Geçmiş günler › Kasa föyü'nden sayın, AsilPOS günü yeniden gönderir
  ("Dünü gir" ya da "Günü kapat'a basın" değil). Yöneticinin satırı "Sayım yok", zilinde "Dünkü kasa sayılmadı · Marina"
  ve nedeni. Sayım gelince rapor yazılır, satırlar kalkar. Yöneticinin bugünkü satırı AsilPOS gününde "AsilPOS gün sonu
  gelince kendiliğinden yazılır" der ("personel kapanışta girer" değil).
- **Fotoğraf ↔ AsilPOS** (`asilposPhotoCheck`, `asilpos_day_ends.photo_check`): okuma AsilPOS gününde hiçbir alanı yazmaz.
  Bağlanınca (ve AsilPOS yeniden gönderince) sunucu okunuşu karşılaştırır: Pavo fişinde okunan her batch no AsilPOS'un
  batch'lerinde, batch sayısı aynı, okunan netlerin toplamı raporun Banka POS'u (±0,01), fişin günü raporun günü (ertesi
  gün 05:00'ten önce basılan da), son batch'in banka dökümü Pavo'nunkiyle aynı. Günde birden çok Pavo gün sonu varsa
  (gün içinde elle + kapanış) ve fotoğrafta yalnız bir kısmı varsa (bilinmeyen batch yok), yalnız çekilen batch'ler kendi
  tutarıyla karşılaştırılır, çekilmeyenler bilgi satırıdır ("Fotoğrafı olmayan batch"; fark değil). Batch satırı okunmayan
  fiş (ya da karşılaştırılacak satır çıkmayan okuma) "uyumlu" değil "okunamadı"dır (yeniden çekilir). Fişte Z'nin
  rakamları da okunduysa (Pavo'nun detaylı Z'si ya da ayrı mali Z) Z no, günlük toplam, nakit, kart (kart satırı yoksa banka
  satırlarının toplamı), yemek kartı, diğer ve KDV dökümü raporun AsilPOS'tan yazılmış yazarkasa alanlarıyla (`okc.total`,
  `cash`, `card`, `mealCard`, `other`, `vat`) karşılaştırılır; ayrı mali Z basan cihazda Z fotoğrafı yoksa "Yazarkasa Z:
  yok"; Pavo gününde fotoğrafta Z yoksa bilgi satırı "Pavo detaylı Z: fotoğrafta yok · AsilPOS'ta Z rakamları geldi"
  (fark değil). AsilPOS'un kapanışta bastığı kendi kâğıdı ("GÜN SONU · Z n" + NET CİRO + "mali Z değildir", altında
  "BANKA GÜN SONU · PAVO"; kör kasada yalnız banka kısmı) Z sayılmaz: yalnız banka kısmı karşılaştırılır, Z no'su
  `okc_z_no`'ya yazılmaz (FOTOGRAF.md › AsilPOS'un kendi gün sonu kâğıdı). Z'nin günü fişin günüyle aynı kuralla
  karşılaştırılır (detaylı Z'de fişin günü satırı; ayrı Z'de "Z'nin günü").
  Aynı fişin birden çok fotoğrafında aynı batch (no ve banka) bir kez sayılır, metni farklı okunsa da; aynı batch farklı
  tutarla okunduysa fark satırı çıkar ve "Banka POS'a yaz" önerilmez. Ödeme bölümü hiç okunmayan Z'nin nakit / kart
  satırları karşılaştırılmaz (sahte fark yok). AsilPOS yazarkasa Z no'su göndermediyse fotoğrafta okunan Z no raporun boş
  `okc_z_no`'suna yazılır, yalnız fotoğraf AsilPOS'u tutuyorsa (uyumlu) ve Z'nin günü doğrulandıysa (başka günün ya da
  günü okunmayan Z'nin numarası yazılmaz); yönetici Düzenle'yle sildiyse geri yazılmaz (`applyPhotoZNo`; sürüm yok,
  işlem geçmişine "Yazarkasa Z no fotoğraftan yazıldı"), yönetici kartta "fotoğraftan okundu (AsilPOS göndermedi)" görür;
  AsilPOS sonradan gönderirse onunki geçer ve fotoğraftaki farklıysa fark olur. Fark yöneticinin uyarısıdır: Kasa gün görünümünde Pavo kartının
  altındaki "Gün sonu fotoğrafı" kartında satır satır, zilde "Kasa fotoğrafı AsilPOS'tan farklı · Marina <gün>" (son 7
  gün, yalnız yönetici), gün sonu e-postasında ve ay satırında rozet ("Fiş AsilPOS'tan farklı"). Banka POS boşken (Pavo
  alınamadı) okunan toplam "Fotoğrafta 995 ₺" olarak yöneticiye gösterilir, "Banka POS'a yaz" onu rapora yazar
  (`setAsilposBankPos`; önceki sürüm geçmişe, sonraki otomatik değer ezmez). Okuma: önce ucuz model (Claude Haiku 5.5),
  okunuş eksik / tutarsız ya da AsilPOS'tan farklıysa bir kez güçlü model (Claude Opus 5.5); yapay zekâ yoksa (anahtar,
  kapalı, sınır, kredi, hata) kodla (OCR + Pavo fişinin ayrıştırıcısı): [FOTOGRAF.md › AsilPOS gününün
  fotoğrafı](FOTOGRAF.md#asilpos-gününün-fotoğrafı-önce-ucuz-model-gerekirse-güçlü-yapay-zekâ-yoksa-kod-24-kasım-2026).
  Kodla okunan bir satır güvenle seçilmediyse ya da OCR hiç okuyamadıysa durum "okunamadı — yönetici baksın" (`belirsiz`;
  personelin işi bitti, zilde "Kasa fotoğrafı okunamadı, yönetici baksın" ve nedeni: "fotoğraf kodla okundu ama bir satır
  güvenle seçilmedi" ya da "fotoğraf kodla da okunamadı"; ay satırında "Gün sonu fotoğrafına bakın"). Kodla okunan fişte
  güvenle okunmamış NET / İADE batch tutarı ve tanınmayan ödeme satırı uydurulmaz ("okunamadı"). Yöneticinin kartı
  okuyanı yazar ("Yapay zekâ (Claude Haiku 5.5)" / "Kodla okundu").

**Gün sonu e-postası** (`sendDayEndEmail`): gün sonunun şubesinin kasa raporu alıcılarına (Kasa › Rapor alıcıları ya da
Şube ayarları, e-posta açıksa; "Tuzla ile aynı"ysa Tuzla'nınkine, [SUBE.md](SUBE.md) › Şube başına ayarlar); sabah
e-postasının adresleri girmez (25 Kasım 2026'ya kadar girerdi: yalnız sabah e-postasını alan adres Marina'nın kasa
farkını alıp Tuzla'nınkini almıyordu). Rapor alıcıları boş ya da kapalıysa e-posta susmasın diye o şubeye açık etkin
bildirim adreslerine gider (`dayEndRecipients`; "Bütün şubeler" ya da bu şube seçili adresler). Personel ve pasif
hesabın adresi gönderimde düşer (`sendableRecipients`). Konu Tuzla'nın kasa e-postasının biçiminde: "Kasa raporu
KR-20261122 · Marina · 22 Kasım Pazar · 120 ₺ eksik" (sonuç "kasa tutuyor", "120 ₺ eksik", "sayım yok"); Pavo ve
fotoğraf e-postası da aynı başla başlar, gelen kutusunda günün e-postaları yan yana durur. Gövde WhatsApp gün sonu
metninin düzeninde ve sırasında (sahibin isteği, 5 Aralık 2026; [KASA-RAPORU.md](KASA-RAPORU.md) › Gün sonu e-postaları):
kayıtlı raporun WhatsApp bölümleri yöneticinin satırlarıyla (başlık, tarih ve kişi, Z no, fotoğraf, farklı yazılanlar,
Z, kasa, kart ya da yazarkasa Z, zayi ve ikram, not; sunucu `reportTextSections` ile kurar), rapor yoksa başlık, Z ve
kasa AsilPOS'un gün sonundan ("Sayılan: sayım yok"; başlık "AsilPOS gün sonu · Marina", "kasa raporu kaydedilmedi").
Sonra WhatsApp'ta olmayanlar: raporun durumu ve eksikler, AsilPOS'un rapordan farklı satış, Z no ve açılış rakamı
(varsa), raporun 1 ₺'nin altındaki kasa farkı kuruşuyla (varsa), AsilPOS'un ödeme dökümü, ikram edilenlerin adedi ve menü
değeri, dün ve geçen haftanın aynı günüyle kıyas (satış; AsilPOS günü yoksa o günün kasa raporu),
Marina'nın laffogato.net online satışı (`&branch=marina`), **Cihazlar ve fotoğraf** (Banka
POS: Σ batch, batch numaralarıyla, ya da boşsa tam neden; yazarkasa: "AsilPOS cihaz belgeleri · N belge · tutar"; gün sonu
fotoğrafı: bekleniyor / alındı / AsilPOS'tan farklı), **Fotoğraf ↔ AsilPOS** (fotoğraf eklendiyse satır satır: okuyan,
her satır "fotoğrafta X · AsilPOS'ta Y · aynı | FARK | okunamadı"; fark varsa konunun sonunda "· Fotoğraf FARKLI"), "Panelde
aç". Maliyet ve kâr yok. Faz 2 alanlarıyla gelen günde ayrıca gün görünümünün bölümleri (`asilposDayDetail`): AsilPOS'un ödeme ayrıntısı
(yazarkasadan geçmeyen kart ve nakit, ödeme iptalleri), **İptal edilen kalemler** (`iptal[]`: hazırlanmış olanlar zayi,
hazırlanmamışlar "tüketim değil", kapanmış adisyondan iade `refund` ayrı satırda "İade (kapanmış adisyondan)"), yazarkasa Z no ve KDV dökümü, gönderim sırası; Faz 3 alanlarıyla gelen günde
**Kasa açılışı (AsilPOS)** (beklenen, fark, neden) ve **Kasa hareketleri (AsilPOS)** (harcama, teslim, giriş); eski
AsilPOS'un gününde bu bölümler yok.

- **Pavo'yu bekler** (25 Kasım 2026; canlıda 24 Kasım'da gün sonu 22:03'te, Pavo'nun sonucu 58 sn sonra ayrı e-postayla
  gitmişti): Pavo'nun sonucu henüz yoksa ve günün yazarkasası Pavo'ysa e-posta en çok 2 dakika bekler (`PAVO_WAIT_MS`,
  sonuç `waiting`; süre günün **ilk** gelişinden sayılır, sonucsuz yeniden gönderim beklemeyi uzatmaz). AsilPOS gövdede
  `bankPosPending` gönderirse ona uyulur: `false` (banka gün sonu başlamayacak, atlandı ya da bitti) beklenmez, `true`
  beklenir; göndermeyen eski AsilPOS'ta önceki AsilPOS gününde sonuç geldiyse (otomatik banka gün sonu açık) beklenir. Sonuç
  gelince AsilPOS günü yeniden gönderir ve tek e-posta karşılaştırmayla gider.
- **Bekleme sonraki bir tetiğe kalmaz** (25 Kasım 2026 akşamı e-posta bu yüzden gitmedi: AsilPOS günü yeniden göndermedi,
  gece ne açık panel sekmesi ne çalışan bir zamanlanmış iş vardı, e-posta sabahki işe kaldı). Beklemeye alan gönderimin
  kendi işi (`POST /api/pos/gun` after()'ı, `settlePavoWait`) süresi içinde birkaç saniyede bir Pavo'nun sonucuna bakar;
  sonuç gelirse e-postayı o gönderim gönderir, gelmezse isteğin başından ~38 sn sonra e-posta Pavo'suz gider (çalışanlarınki
  de), sonuç sonra gelirse kısa Pavo e-postası. İşlevin süresi isteğin başından sayılır (60 sn).
- Yedek: işlev yarıda kalırsa (süre doldu, `sending_at` bayatladı) ya da bekleme başka bir nedenle sürerse canlı yoklama
  (açık panel sekmesi, en çok 5 dakikada bir; `maxDuration` 60) ve kontrol işi (`finishWaitingDayEnds`) dünkü ya da bugünkü
  e-postası gitmemiş her AsilPOS gününü tamamlar (gönderimi düşmüş gün, `email_error`, sabahki işe kalır).
- Gün başına içerik başına bir kez: günün özeti (`dayHash`: Z, ödemeler, ikram) gönderilenle aynıysa gitmez. AsilPOS
  düzeltip farklı rakamla yeniden gönderirse konu "· düzeltildi" ile ve başta "Düzeltildi: …" notuyla bir kez daha gider.
  Sayımsız giden gün sayımla gelince bu düzeltme sayılmaz: konu "· kasa sayıldı", başta "Önceki e-postada sayım yoktu"
  (son giden e-postanın konusundan, `notification_log` › `lafpos-gun:marina:GÜN`; düşen gönderim konuyu değiştirmez)
  (Faz 2'den gövdede düzeltmenin türü ve nedeni varsa not onu yazar: "Düzeltildi: gün yeniden açıldı (…)"). Faz 2
  anahtarları (Z'nin liste ve tür toplamları, KDV dökümü, açılış / kapanış anı, yazarkasa Z no'su; ikramın türü ve kişi
  türü) özete girmez: öteki alanlardan türerler; panel yükseltilmeden önce saklanmış bir gün aynı rakamlarla yeniden
  gelince "Düzeltildi" e-postası gitmez.
- Gönderim başarısızsa hata `asilpos_day_ends.email_error`'a ve işlem kaydına (`notification_log`, anahtar
  `lafpos-gun:marina:GÜN`) yazılır; günlük iş yeniden dener. Aynı anda iki gönderim olmaz (`sending_at`).
- Geçiş gününden önceki gün (deneme) e-posta almaz, rapor yazılmaz.
- **Z raporu e-postası** (fotoğraf e-postası, `sendPhotoEmail`; sahibin istekleri, 24 Kasım 2026: "mail olarak vs.
  bilgilerde de farklı olunca belirsin"; 25 Kasım 2026: "gün sonu alınca admine z raporu yükleyince mail gelmedi" ve "z
  tutsa da tutuyor diye yine rapor şeklinde gönderilsin"): **eklenen her gün sonu fotoğrafı için** aynı alıcılara (kasa
  raporu alıcıları) ayrı bir rapor e-postası gider; Z tutsa da. Eskiden yalnız fark ya da "yönetici baksın"da gidiyordu.
  Gün sonu e-postası fotoğrafı içerse de Z raporu ayrıca gider. Konu durumu söyler: "Kasa raporu KR-20261122 · Marina ·
  22 Kasım Pazar · Z raporu tutuyor", "… Z raporu AsilPOS'tan FARKLI", "… Z raporu okunamadı" (yanlış belge, personel
  yeniden çeker), "… Z raporu okunamadı, yönetici baksın" ya da "… Z raporu alındı · okunmadı". İçerik: ekleyen, okuyan
  (yapay zekâ ve modeli ya da kod), satır satır karşılaştırma, **Fotoğrafta okunan** (belge türü, tarih, Z no, fiş
  sayısı, günün toplamı, ödemeler, KDV dökümü, toplam KDV, batch'ler; yalnız basılı ve okunmuş rakamlar, güveni düşük
  olanın yanında "(belirsiz)", kümülatif yok; `okcReadRows`), "Panelde aç" ve **fotoğrafın kendisi ek olarak** (en çok 3
  fotoğraf, toplam 8 MB; depo okunamazsa ek düşer, e-posta yine gider). Rapor yokken (AsilPOS'ta sayım yok) bekleyen
  fotoğraf otomatik raporun yazacağı değerlerle karşılaştırılır (`pendingPhotoCheck`). Aynı karşılaştırma bir kez gider
  (`notification_log` anahtarı `lafpos-foto:marina:GÜN:<özet>`; özet durum, okuyan ve satırlardan, birden çok fotoğrafta
  fotoğraf sayısından, `photoCheckHash`; fotoğraftan okunup raporun boş Z no'suna yazılan numaranın "raporda" eki özeti
  değiştirmez; yükseltmeden önceki formülle gitmiş kayıt da sayılır, `photoCheckHashLegacy`); yeni fotoğraf ya da
  AsilPOS'un düzeltmesi karşılaştırmayı değiştirirse yeniden gider. Gönderimi kendi kaydıyla üstlenir (kayıt
  "gönderiliyor" iken ikinci deneme bekler, yarıda kalan kayıt 5 dk sonra devralınır): gün sonu ve Pavo e-postasının
  kilidini tutmaz, onlar da Z raporunu sabaha bırakmaz. Gün sonu
  e-postası henüz gitmediyse beklenir (önce gün sonu, sonra Z raporu). Yükseltmeden önce eklenmiş eski fotoğraflar için
  toplu e-posta gitmesin diye tutan / okunamayan fotoğrafta kural son 48 saatte eklenen fotoğrafa bakar
  (`photoMailFresh`); fark ve "yönetici baksın" her zaman. Fotoğraf bağlanınca (`attachAsilposDayPhoto`, yanıttan sonra)
  ve günlük işte (`runAsilposDayEnd` › `photo`) denenir. **Çalışanların kısa gün sonu e-postasına fotoğraf ve fark hiç
  girmez.** Sabah e-postası kasa sorunlarını listelemez. Elle girilmiş raporun fotoğrafı bu yoldan geçmez: raporun kendi
  e-postası fotoğraf okunup yazılanlarla tutuyorsa yeşil "✓ Z fotoğrafı okundu: yazılan rakamlarla tutuyor" satırını
  taşır (Tuzla / eski kasa da).
- **Okunmamış fotoğraf yeniden okunur** (`readUnreadDayPhotos`; 25 Kasım 2026, "rapor ve z raporları okunmuyor"):
  fotoğraf yüklenirken okuma düştüyse (zaman aşımı, yoğunluk, bağlantı) fotoğraf okunmadan ya da yalnız kodla okunup
  bağlanıyor, hiçbir yol onu yeniden okumuyordu. Şimdi fotoğraf bağlanınca (yanıttan sonra, Z raporu e-postasından önce)
  ve gün sonu otomasyonunda (gün sonu ve Pavo e-postalarından sonra, Z raporundan önce) yapay zekâ okunuşu olmayan her
  fotoğraf aynı sırayla (ucuz → güçlü → kod) bir kez daha okunur, karşılaştırma yenilenir. Yalnız kodla okunmuş fotoğraf
  yapay zekâ açıkken yeniden denenir (kapalıyken kod okunuşu kalır, yeni OCR yok). Süreye sığmayan adım atlanır (son an:
  yanıttan sonraki iş 45 sn, günlük işin kalan süresi): ucuz okuma sığmazsa hiç denenmez, güçlü sığmazsa ucuz okunuş
  kalır. Fotoğraf başına sınırlı: `ai_calls`'ta 6 deneme satırı olan fotoğraf bir daha denenmez.
- **Çalışanların kısa e-postası** (`sendStaffDayEnd`; Kasa › Rapor alıcıları › Çalışanlar): yöneticinin e-postasıyla
  aynı tetikte, ondan ayrı gönderilir; yöneticininki düşse ya da alıcısı olmasa da gider (Pavo beklenirken beklenir). Sayım varsa (rapor yazıldı ya da elle girildi) "Marina · gün sonu alındı · 22 Kasım Pazar": Z no, fiş
  sayısı, "tutarlar" açıksa ciro ve ödeme türleri, "Emeğiniz için teşekkürler". **Günde bir kez**: AsilPOS düzeltip
  yeniden gönderse de ikinci "alındı" gitmez. Sayım yoksa teşekkür değil uyarı gider: "Marina · kasa sayılmadı": çekmeceyi
  AsilPOS'ta Kasa › Geçmiş günler › Kasa föyü'nden sayın, AsilPOS günü yeniden gönderir (o da günde bir kez). Sonuç
  `notification_log`'a yazılır (`lafpos-gun-calisan:marina:GÜN:alindi | sayim-yok`); düşerse günlüğe hata yazılır ve
  sabahki günlük iş yalnız o kaydı yeniden dener (yöneticiye yeniden gitmez; adım "AsilPOS gün sonu" hata verir). Giden
  kaydın üstüne yazılmaz: aynı anda iki tetik yarışır, ikincisi Resend'den 409 alırsa ilk "gitti" kalır. Yalnız
  dün ve bugün: günlük iş eski günleri işlerken personele geçmiş günün e-postası gitmez.

Durum tablosu `asilpos_day_ends` (gün, şube): otomatik rapor, son otomatik değerler, eksikler, gönderilen içerik, gönderim
sayısı ve hatası (`drizzle/0061_lafpos_gun_sonu.sql`); gün sonu tamda fotoğrafın karşılaştırması (`photo_check`) ve rapor
yokken bekleyen fotoğraflar (`pending_photos`; `drizzle/0074_gun_sonu_tam.sql`). Testler: `tests/asilpos-gun-sonu.test.ts`,
`tests/asilpos-gun-sonu-db.test.ts`, `tests/asilpos-gun-sonu-tam.test.ts`, `tests/asilpos-gun-sonu-tam-db.test.ts`; fotoğrafın
okunuşu ve fotoğraf e-postası `tests/gun-sonu-foto*.test.ts`.

### Gün sonu tam alanları (24 Kasım 2026)

AsilPOS'un gövdesine eklenen, hepsi isteğe bağlı (`.optional().catch(undefined)`; bozuksa yalnız alan düşer, günlüğe yazılır)
alanlar. Kişi adı yok (KVKK). Günün özetine (`dayHash`) girmezler: yalnız onları ekleyen gönderim "Düzeltildi" e-postası
yollamaz.

| Alan | Ne | Nerede kullanılır |
|------|----|-------------------|
| `bankPos.batches[]` | `{ batchNo, at, total, trigger: "otomatik"\|"elle", dayClosed }`: günün başarılı Pavo gün sonları, eskiden yeniye (en çok 20) | Banka POS = Σ total; Pavo kartı her batch'i listeler |
| `bankPos.dayCard` | AsilPOS'un bütün gün kıyas tabanı (Z kartı + kart bahşişi + kart tahsilatı − yazarkasadan geçmeyen − cihazda iptal) | Pavo kartı: Pavo'nun günü (Σ batch) ↔ bu; son batch satırı ayrıntı |
| `okc` | `{ provider, zReport, docs, cash, card, mealCard, other, total, voided{count, cash, card}, vat[]\|null }`. `provider`: `pavo` (Marina), `tokenx`, `tokenkablo` (Tuzla'nın kablolu Beko'su; bu düzeltmeye dek panel bunu tanımıyordu, `okc` düşüyordu), başka ad gelirse `diger` (ham ad `providerRaw`'da, sürüm geçmişinde kalır) | Raporun yazarkasa alanları; cihazda iptal karşılaştırmalardan düşer |
| `offDevice.cardTips` | Yazarkasadan geçmeyen kart ödemelerinin bahşişi | Kart karşılaştırmasında kartla bahşişten düşer (yanlış bahşiş farkı yok) |
| `z.cashTips` | Nakit bahşiş (`z.cashIn`'in içinde) | Gün görünümü: kasaya giren nakdin parçası |
| `collections[]` | Siparişsiz tahsilat (cari), ödeme türü başına `{ name, zField, channel, kind, count, amount }` | Gün görünümü: nakit / kartla tahsilat |
| `payments[].kind` | Ödeme türünün cinsi (`nakit`, `kart`, `yemek`, `havale`, `cari`, `online`, `diger`; KP-8'den `mobil`: mobil para, `zField: other`) | Saklanır (Diğer'in içinde cari / havale / mobil para) |
| `z.closeNote` | AsilPOS'ta kapanış / föy notu (en çok 200) | Otomatik raporun notu, gün görünümü |
| `z.methodCounts[]` | Föyde ödeme türü başına sayılan `{ name, zField, channel, counted }` | Yalnız bilgi (gün görünümü); Banka POS'u doldurmaz |
| `shiftCounts[]` | Vardiya devri sayımları `{ at, counted, expected, diff, confirmed }` | Gün görünümü |
| `discountLines[]` | İndirim satırları `{ scope, posName, type, value, amount, reason }` (Σ amount = z.discounts) | Gün görünümü (sayı, toplam, nedenler) |

Saklama: `okc`, `collections`, `shift_counts`, `discount_lines` `pos_day_reports`'ta ayrı sütun (son gövdeninkiler; eski
AsilPOS'ta boş), ötekiler `z`, `payments`, `bank_pos` ve `off_device` jsonb'sinde.

### Önceki gün iadeleri: `iadeler` (KP-17, 12 Aralık 2026)

Mağaza kasası (AsilPOS 0.54.0) önceki iş günlerinin fişinden yaptığı iadeleri iadenin yapıldığı günün gövdesinde
`iadeler` bloğuyla yollar (AsilPOS `docs/03-ENTEGRASYON.md` §4 "iadeler", tasarım `docs/kenya/iade-tasarim.md`; formüller
[hesap sözleşmesi](hesap-sozlesmesi.md) §5 ve §9). Blok yalnız iadesi olan günde gelir; kafenin gövdesinde yoktur ve
kafenin her çıktısı bugünkü gibidir (`tests/iade-kafe-sabit*.test.ts`).

- **Biçim:** `{ count, total, cash, payments[{ name, zField, kind, channel, count, amount }], vat[{ rate, code?, base, vat }],
  docs[{ no, at, originalDate, originalZNo, reason, late, total, lines[{ name, qty, amount, restock }] }] }`; tutarlar
  pozitif, gövdenin para biriminde; `docs` en çok 2000. Kişi ve alıcı gelmez.
- **Okuma (yumuşak):** bozuk ya da kendi içinde tutmayan blok yalnız kendisi düşer, gün reddedilmez (istisna: kendi içinde tutan ama küsuratlı blok kesirsiz para biriminde günü 400 `invalid` ile reddettirir, Para birimi madde 3); günlüğe alan ve
  tutmayan denklem yazılır, değer yazılmaz ("iadeler (cash: custom)"). Denklemler kuruşla (`iadeTutarsizligi`):
  Σ `payments.amount` = `total`, `cash` = nakit yolların (`zField: cash`) toplamı, belge sayısı = `count` ve Σ `docs.total`
  = `total`. Belge listesi sayıdan uzun olamaz; kasa listeyi kestiyse (liste sayıdan kısa: bugün 2000'de, ileride bayt
  bütçesiyle daha erken de) belgelerin toplamı yalnız toplamı aşamaz.
- **Okunamayan blok:** düşen blok sessiz kalmaz. `parsePosDay` nedenini döner (`iadelerOkunamadi`, "payments: custom";
  değer yok), `storePosDay` sütuna bloğun yerine işaret yazar (`{ okunamadi: neden }`; okuyucular onu blok saymaz) ve işlem
  geçmişine "Önceki gün iadeleri okunamadı (AsilPOS)" düşer. Otomatik raporun notu "AsilPOS'un önceki gün iadeleri
  okunamadı: nakit iade olması gerekenden düşülmedi, kasa farkı iade kadar yanlış olabilir." der (rakamsız: kör kasada
  personele de gider), gün sonu e-postası başında "Önceki gün iadeleri okunamadı" bölümüyle AsilPOS'un kendi olması gerekenini
  yazar, asistanın `gun_sonu`'su durumu söyler.
- **Boyut:** gövde 256 KB'ı aşarsa (yaklaşık 1.200 iade belgesinden sonra) gün bütünüyle 413 alır; kasa tarafında bayt
  bütçesi (belgeler sondan kısalır, `count` kalır) KALANLAR'da açık.
- **Saklama:** `pos_day_reports.iadeler` (jsonb, göç 0135; yalnız ekleme) ve sürüm geçmişinin gövdesi. Okuyan yer sütunu
  gövdenin şemasıyla yeniden okur (`iadelerOf`). Günün özetine (`dayHash`) yalnız varken girer.
- **Satışın cirosuna girmez:** satış alanları (`z`, `lines`, `payments`, `vat`), Satışlar'ın satırları ve ay bilgisinin
  cirosu (AYLIK CİRO, POS cirosu) değişmez. Günün net cirosu (`z.zTotal − iadeler.total`) yalnız iade varken ayrı
  satırdır: Kasa raporu metni ve gün ekranı. Gelir-gider ve Genel bakış (PN05): AYLIK CİRO ve POS cirosu Z olarak kalır;
  iadeli ayda "NET CİRO" satırı (AYLIK CİRO − iade), KDV hariç ciro, KDV, kâr ve Vergi'nin satış KDV'si iade düşülmüş,
  iadenin yapıldığı ayda; yalnız cirosu kasadan gelen şubenin iadesi ("Tümü"de şube şube), ciro elle yazıldıysa
  düşülmez. Satışlar'ın bandı ("Önceki gün iadeleri: 3 iade belgesi, 250 ₺ (satışların cirosuna girmez; Gelir-gider'de
  … düşülür). Net ciro (AYLIK CİRO − iade): …") net ciroyu Gelir-gider'in satırından yazar
  ([PARA-BICIMI.md › Önceki gün iadeleri](PARA-BICIMI.md)).
- **Nakit:** nakit iade (`iadeler.cash`) çekmeceden çıkmıştır ve gövdenin kasa alanlarının hiçbirinde yoktur (`z.cashIn`
  içermez). Panel onu **Gün içinde çıkan**a katar: ön doldurma (`asilposDayOf` → `till.iade`), formun kendiliğinden
  değeri (Kasadan çıkanlar'da satır varken toplamı + iade, `formOutsAuto`; satır yoksa alan boş kalır ve ön doldurma
  harcama + teslim + iadeyle doldurur; ipucu "Kasadan çıkanlar: 2 kalem · 320 ₺ + önceki gün nakit
  iadesi 112,30 ₺", "Neye çıktı" iade için açılmaz), otomatik rapor
  (`autoValuesOf`'un `iade`'si; "Neye çıktı" notunun sonunda "Önceki gün nakit iadesi") ve gün sonu e-postasının raporsuz
  hâli ("− Önceki gün nakit iadesi"; yedek hesap da düşer). Olması gereken kasanın `z.expectedCash`'iyle tutar. Kasadan
  çıkanlar'a (Aylık harcamalar) satır yazılmaz; fişsiz çıkış ve AsilPOS'tan farklı yazılan sayılmaz (fişi iade belgesidir).
- **Gösterim:** Kasa raporu ekranında **Önceki gün iadeleri** kartı (`src/app/panel/kasa/iade-card.tsx`: sayı, toplam, yol
  başına, KDV, net ciro, belge belge no, asıl fişin günü ve Z no'su, neden, süre dışı, satırlar); gün sonu e-postasında
  ayrıntı bölümü ("İade belgeleri (AsilPOS)"). Kasa raporu metninde (WhatsApp ve e-posta) Z'den sonra kasanın metniyle
  bayt bayt aynı blok ve "Gün içinde çıkan"ın altında "Önceki gün nakit iadesi" satırı (`iadeTextLines`;
  `tests/iade-gunler-arasi.test.ts` kasanın yazdığı metinle karşılaştırır). Asistanın `gun_sonu`'su yalnız iade varken
  kasa sayımına `oncekiGunNakitIadesi`'ni (kalemler olması gerekene toplanır) ve ayrı `oncekiGunIadeleri` özetini (sayı,
  toplam, nakit, yollar, KDV, net ciro, ilk 10 belge) ekler. Muhasebe paketinde ayrı "Önceki gün iadeleri" sekmesi
  ([MUHASEBE-PAKETI.md](MUHASEBE-PAKETI.md)).

## Geçiş günü

**Ayarlar › AsilPOS (kasa) › AsilPOS'a geçiş günü**, kasa başına (çok şube, 27 Kasım 2026; 28 Kasım 2026'dan beri aynı
form Yönetim konsolu › Şubeler ve kasalar › şube › Şube işlemleri'nde de, [SUBE.md › Şube
işlemleri](SUBE.md#şube-işlemleri-yönetim-konsolu)): her AsilPOS kasasının
geçiş günü kendi şubesinin şube ayarıdır (grup `pos.lafpos`, [SUBE.md](SUBE.md) › Şube başına ayarlar). Ayarlar'da şube
seçiliyken yalnız o kasanın bölümü, "Tümü"de her kasanın adıyla bir bölüm görünür. Eski genel kayıt
(`settings.lafposGecisGunu`) yalnız satırı olmayan Marina'nındır ve artık yazılmaz; göç 0099 onu Marina'nın satırına
kopyaladı. Okuyan her yer `src/server/pos/tills.ts`'ten geçer (`loadPosTills`, `switchDayOf`; kural
`src/lib/pos/tills.ts`): geçiş günü kasanın (şubenin) ilk AsilPOS iş günüdür (YYYY-MM-DD, 05:00 kuralı). Marina'da canlıda
22 Kasım 2026; Tuzla eski kasada (aşağıda "Şubeler").

- **Boş (varsayılan):** eski kasa geçerli. Her şey bugünkü gibi çalışır; AsilPOS'un gönderdiği günler deneme sayılır.
  Yazılmış Kasa raporu kayıttır: günü denemeye dönse de silinene kadar sayılır (alan, onay penceresi, Ayarlar
  kartı ve kasası eski kasa olan şubenin AsilPOS kartı söyler).
- **Dolu:** o günden itibaren kaynak AsilPOS. Bugün değişen: 200 yanıtı `counted: true` der (B07); Kasa raporu o günden
  itibaren AsilPOS'un gün sonuyla açılır, kayıtlı rapor, e-posta ve WhatsApp AsilPOS'tan farklı yazılanı söyler, geç rapor
  AsilPOS'un gün sonuyla (gelmediyse yazarkasa Z fotoğrafıyla) girilir, satışlı AsilPOS günü kapalı gün kanıtıdır,
  raporsuz AsilPOS günü ay rakamına girer (B09, yukarıda "Kasa raporu"); ürün satışları aylık modele girer, satış
  tahmini raporsuz günde AsilPOS Z'sini okur (B08, yukarıda "Günlük satış"); Komisyon & hakediş kart kart satışı AsilPOS'un
  ödeme türlerinden alır, ürün ikramı AsilPOS'tan gelir ve panelde girilmez (B10, yukarıda "Komisyon" ve "İkram");
  "Kasadaki fiyatlar" yalnız siteye bağlı olmayan, fiyatı AsilPOS günü panelde değişen ürünler içindir ve yalnız
  yöneticinin işidir, eski kasa metinleri AsilPOS der (B11, aşağıda
  "Metinler ve kasadaki fiyatlar"); Marina'nın tahmini stoğu AsilPOS'un satışlarını, ikram ve zayisini okur
  ([STOK-TAHMINI.md](STOK-TAHMINI.md)). Onay penceresinin listesi (`switchEffects`; metni `gecis-metin.ts`, okuyanın dilinde) kodun yaptığından fazlasını
  söylemez. Mağazada (iş türü perakende) pencere beş maddedir: Satışlar ve
  Kasa raporu o günden başlar, önceki günler denemedir, fiyat katalogdan gelir, gün geriye ya da ileri alınırsa ne olur. Gün
  ileri alınınca aradaki günlerin ürün satışları sayılmaz; yazılmış Kasa raporu kayıttır, silinene kadar ciroya ve gelir
  gidere girer. Gün kaldırılırken de aynısı; kafenin penceresi de böyle der (25 Aralık 2026). Günü olmayan mağazanın iletisi yalnız "yok" der (24 Aralık
  2026).
- **Kural tek yerde:** `src/lib/asilpos/switch.ts` (`isAsilposDay`, `kasaName`, `monthSource`, `switchAffectedMonths`,
  `modposListCounts`, `asilposSalesFrom`, `asilposCountFrom`);
  okuma kuralı `src/lib/constants.ts` › `readAsilposSwitchDay` (takvimde olan gün, 1 Ekim 2026'dan önce değil; bozuk değer
  `null`). Geçiş gününü okuyan her yer bu yardımcılardan geçer.
- **Kim, nasıl:** yalnız asıl yönetici, yalnız Yönetim konsolunda (şube › Şube işlemleri; 28 Kasım 2026, K-C;
  `saveAsilposSwitchDay({ branchId, day })`, `src/server/actions/asilpos.ts`, `requireAnaAdmin("gecisGunu")`; rol
  çekirdekte de denetlenir, `src/server/asilpos/admin.ts`), yalnız kasası AsilPOS olan şubeye. Asil yönetim panelinin Ayarlar ›
  AsilPOS kartı günü yalnız gösterir. Kaydetmeden önce onay
  penceresi: neyin değiştiği (`switchEffects`, şubenin adıyla; son madde hangi kasaların eski kasada kaldığını söyler) ve
  kaynağı değişen günlerin ayları. Etkilenen aylardan biri kapalı dönemdeyse ([DONEM-KAPANISI.md](DONEM-KAPANISI.md))
  kaydedilmez: kapanmış ayların rakamı değişirdi. En erken 1 Ekim 2026, en çok 90 gün ileride. FIFO başlangıcı gibi
  parola istemez; işlem geçmişine "Marina: AsilPOS'a geçiş günü: yok (eski kasa geçerli) → 10 Kasım 2026" düşer. Boşaltmak
  günü siler (şube ayarına `null`).
- **Her kasanın kendi anahtarı** (çok şube, 27 Kasım 2026): anahtar Yönetim konsolunda şubenin Şube işlemleri
  sayfasındaki AsilPOS bağlantısı kartında (kasası AsilPOS olan ya da AsilPOS kurulumu yapılmış şube; yalnız asıl
  yönetici, **parolasıyla**; Asil yönetim panelinin Şube ayarları › AsilPOS bağlantısı kartı yalnız durumu gösterir, K-C) `secret-box`
  ile şifreli saklanır.
  Panel kasanın şubesini **anahtardan** tanır (`resolvePosCaller`, `src/server/asilpos/branch.ts`): imza hangi şubenin
  anahtarıyla tutuyorsa istek o şubenindir; kurulu kasa devir, ürün ve gider kategorisi isteklerinde şube göndermeyebilir.
  Ortamdaki `ASILPOS_SYNC_SECRET` (eski adı da okunur) yalnız eski tek kasalı kurulumun şubesinindir (Marina) ve yalnız
  Marina'nın saklanan anahtarı yokken. Öbür şubede saklanan anahtar silinirse (ya da `AUTH_SECRET` değişip açılamazsa)
  kasa bağlantısız kalır (401): Şube ayarları kartı, silme onayı, işlem geçmişi ve Ayarlar kartı bunu söyler, ortamdaki
  değişkeni önermez ("şube anahtarı yok"; inceleme 27 Kasım 2026). İki şubenin anahtarı aynı olamaz: kayıt başka şubenin (ya da ortamdaki) anahtarını
  reddeder; yine de aynıysa ikisi de kullanılmaz ve kart "Anahtar başka bir şubenin AsilPOS anahtarıyla aynı" der (bir
  şubenin günleri öbürüne yazılmasın). En az 32 karakter, sitenin anahtarı (`KARAOKE_SYNC_SECRET`) reddedilir. Tarayıcıya,
  işlem geçmişine ve yedeğe gitmez; ekran yalnız "Panelde kayıtlı / Sunucuda kayıtlı / Anahtar yok" der. **Döndürülen
  anahtar her sunucu örneğinde hemen geçersiz** (güvenlik notu, 26 Kasım 2026): anahtarlar 60 sn önbellekli ama önbellek
  yalnız ön süzgeçtir. İmza önbellekteki bir anahtarla tutarsa anahtarlar kabulden önce veritabanından yeniden okunur;
  başka bir örnekte döndürüldüyse eski anahtarla imzalı istek 401 alır. İmzasız ya da yanlış imzalı istek veritabanını
  okutmaz, yalnız önbellek `POS_KEYS_RELOAD_MS`'tan (10 sn) eskiyse bir kez yeniden okunur. Anahtarı kaydeden örnekte
  önbellek hemen düşer; anahtarlar okunamazsa (veritabanı kapalı) uç `500 server_error` döner, `503 not_configured` yalnız
  gerçekten anahtar yokken: kasa ikisinde de isteği saklayıp yeniden dener, ama 503'ü "bağlantı panelde kapalı / anahtar
  tanımlı değil" diye gösterir. Panel taşınırken eski veritabanı salt okunurdur, yazan uç `503 tasiniyor` ve `Retry-After`
  döner ([planlar/coolify-tasima.md](planlar/coolify-tasima.md) § 3); kasa isteği saklar, sonra yeniden dener. Deneme:
  `tests/veritabani-kapali-sunucu.test.ts` (bütün imzalı uçlar),
  `tests/sube-ayarlari-2-db.test.ts` (iki örnek, aynı anahtarın reddi), `tests/asilpos-sube-db.test.ts` (her anahtar
  kendi şubesi).
- **Hiçbir veri yazılmaz ya da silinmez:** ayar yalnız okuyanları değiştirir; geri almak günü değiştirmek ya da
  boşaltmaktır. Tercihen ayın 1'i (eski kasanın o ayki ürün listesi bölünmez).
- **AsilPOS kendi tarihini tutmaz:** bütün gerçek günleri gönderir; neyin sayıldığına panel karar verir ve yanıtta söyler
  (`counted`, `switchDay`).
- **Kasa başına** (aşağıda, "Şubeler"): bir kasanın geçiş günü öteki şubeleri etkilemez (Tuzla 29 Kasım 2026'ya dek eski kasada kaldı; o günden beri iki şube de AsilPOS'ta).

**Geçiş günü unutulmasın (mağaza ve yurt dışı şubesi).** Kasası kurulu, geçiş günü boş, açık bir mağazada ya da yurt dışı
şubesinde:

- Konsolun Genel durum'unda "… şubesinin geçiş günü girilmedi" satırı durur ve şubenin konsol sayfasına götürür. Gelen son gün
  deneme değilse satır kırmızıdır (`sube-gecis-yok`, `src/lib/konsol-durum.ts`). Kafede bu satır yoktur.
- Ana para biriminde olmayan şubede Ayarlar kapalıdır: günü asıl yönetici konsolda girer. Şube sayfasındaki düğme onu oraya
  götürür. Mağazanın Satışlar'ında ve kapalı Ayarlar'ın üstünde (`src/app/panel/ayarlar/gecis-gunu-yolu.tsx`) asıl yönetici
  konsolun düğmesini, öbür yönetici kime soracağını görür.
- Müdür ve öbür yöneticiler nedeni Kasa raporu'nda okur, asıl yönetici günü nereye gireceğini ([KASA-RAPORU.md](KASA-RAPORU.md) › Geçiş günü girilmemiş mağaza).
- "Tümü"nün geçiş günü yalnız ana para birimindeki kasalardan okunur: yabancı para birimli şubenin günü kafelerin ay ekranını
  oynatmaz (`src/server/data/dataset.ts`).

### Geçiş günü ve mağazanın stoğu

Geçiş günü stoğu değiştirmez ve satışı durdurmaz: satış Mağaza'dan düşer, orada yoksa eksiye iner ([MAGAZA-STOK.md › Mağaza'da
eksiye düşen ürün](MAGAZA-STOK.md#mağazada-eksiye-düşen-ürün)). Stoğu açık mağazada onay penceresi (Şube işlemleri ve "Şubeyi AsilPOS'a
geçir" sihirbazı) gün seçilirken bu yüzden uyarır; gün kaldırılırken uyarı yoktur:

| Uyarı | Ne zaman | Açık onay |
|---|---|---|
| Mağaza'nın stoğu 0 | Kasanın son özetinde Mağaza'da stoğu olan ürün yok; özetin anı ve iç depodaki adet yazılır. Kasayı bekleyen belge varsa o yazılır (aşağıda) | ister |
| Kasa stok durumunu henüz bildirmedi | Hiç özet yok | ister |
| Sayım onay bekliyor | `incelemede` sayım var (zilin kuralı); numarasıyla | ister |
| Kasa hâlâ deneme kipinde | Kasanın son bildirimi denemeden ([MAGAZA-STOK.md › Deneme sürerken uyarı](MAGAZA-STOK.md#deneme-sürerken-uyarı)): denemede kapanan günler panele gelmez | istemez |

Açık onay kutusu işaretlenmeden Kaydet kapalıdır; gün yasaklanmaz, sunucu ayrıca denetlemez.

- **Okunan özet:** kasanın gerçek özeti. Deneme özeti yalnız şubenin kayıtlı kasası denemedeyken ya da gerçek özet hiç yokken okunur; şubedeki
  ikinci bir kasanın denemesi canlı kasanın stoğunun yerine geçmez.
- **İç depolar kapalıysa** sayı, Stok özeti'ndeki gibi toplamladır: iç depodaki adet ayrılmaz, açılamayacak bir transfer istenmez.
- **Kasayı bekleyen belge:** Mağaza'nın stoğu 0'ken Mağaza'ya tamamlanmış depo transferi ya da mal kabul, bitmiş ya da onaylanmış Mağaza sayımı
  varsa pencere işi yeniden istemez; "Transfer #12 tamamlandı, kasanın uygulaması bekleniyor" der ve belgeyi yeni sekmede açar. Transferden sonra iç
  depoda kalacak adet ayrıca yazılır. İç depoya giren belge (mal kabul ya da iç deponun sayımı) yeriyle yazılır: "Mal kabul #13 (Arka depo)
  tamamlandı, kasanın uygulaması bekleniyor. Kasa uygulayınca iç depoda 50 adet olacak: satıştan önce depo transferiyle Mağaza'ya taşıyın." Farkı
  hesaplanan iç depo sayımının adedi bilinmez, onaydan sonra transfer istenir. Stok hâlâ 0 olduğu için açık onay yine istenir. Kural Bugün ve Stok özeti'yle ortaktır ([MAGAZA-STOK.md › Mağaza'da
  eksiye düşen ürün](MAGAZA-STOK.md#mağazada-eksiye-düşen-ürün)).

Kafede ve stoğu kapalı mağazada uyarı da sorgu da yoktur. Kural `src/lib/asilpos/gecis-stok.ts`, okuyan
`src/server/perakende/gecis-stok.ts`, çizen `src/components/sube-islemleri/gecis-stok.tsx`. Testler: `tests/gecis-stok.test.ts`,
`tests/gecis-stok-db.test.ts` (`GECIS_STOK_TEST_DATABASE_URL`).

### Şubeler (çok şube, 27 Kasım 2026)

Her fiziksel şubenin kendi AsilPOS kasası olabilir (sahibin kararı, 27 Kasım 2026). Kasa kütükten: Ayarlar › Şubeler'de
kasa kaynağı **AsilPOS** olan fiziksel şubeler (`posTillIds`, `src/lib/pos/tills.ts`; kapalı şube dahil, geçmiş günleri
sayılmaya devam eder; gün sonu otomasyonu, zil ve Ayarlar yalnız açık kasaları gezer). Kütükte hiç AsilPOS kasası yoksa
(göç 0099'dan önceki kurulum, eski test verisi) kasa Marina sayılır (`LEGACY_POS_BRANCH_ID`). Her kasanın kendi geçiş
günü, anahtarı, gün sonu otomasyonu, kasa e-postası, komisyonu ve durumu vardır.

**Sayma kuralı tek:** bir şubenin günü yalnız şubenin kasası AsilPOS ise ve gün o şubenin geçiş gününden önce değilse
sayılır (`isCountedPosDay`). Kasası eski kasa olan şubenin AsilPOS'tan gelen günü (anahtarı olan ama geçişi yapılmamış
kasa) saklanır, Ayarlar'da deneme görünür, **hiçbir hesaba girmez** (yazılmış Kasa raporu silinene
kadar sayılır). "Tümü"de satışlar, yedek ay satırları, komisyon,
ikram, personel günleri ve Bugün'ün şube kartı her kasayı kendi geçiş gününden okur; günle anahtarlanan haritalar
(şube, gün) anahtarlıdır (satır ↔ Z denetimi, komisyonun gün sonu ve rapor haritaları, ikram günleri): iki kasanın aynı
günü çift sayılmaz (`tests/asilpos-sube-db.test.ts`). Liste indirimi kasa başına sayılma gününden düşülür
(`Dataset.asilposSales.froms`). Ay ekranlarının tek geçiş günü (`Settings.asilposGecisGunu`) yalnız metinler içindir:
tek şubede o şubenin, "Tümü"de kasaların en erkeni.

**Gün sonu ve şube:** kasanın şubesi anahtardır. Gövdedeki `sube` (AsilPOS › Yönetim › Ayarlar ve yedek › Şube kimliği)
anahtarın şubesi değilse gün yazılmaz: 409 `{ error: "wrong_branch", sube, expected }` (gövde değişmedi; kasa bunu
okur). Şube göndermeyen eski kasanın günü anahtarın şubesine yazılır. Devir, personel ve eski kasa dönemi uçları da
beklenen şubeyi anahtardan alır; isteğe bağlı `?sube` (devir, ürünler, gider kategorileri; AsilPOS PR #188) farklıysa
aynı 409. Ayarlar › AsilPOS'un bölümü yalnız kendi şubesinin kaydını sayar (`loadAsilposCard(db, şube)`). Bağlantının
durumu şube başına (`stateKeysOf`): Marina'nınki genel satırda kalır (canlıdaki eski sürüm ve geri dönüş onu okur), öteki
kasalar `<eski ad>:<şube>` satırında; imzası doğrulanamayan isteklerin sayacı şubeye bağlanamaz, genel satırda kalır ve
her bölümde görünür. Ret zili kasa başına, başlıkta şubenin
adı, seçili şubeye göre.

**Marina AsilPOS'ta, eski kasayı tamamen bitti** (sahip, 23 ve 27 Kasım 2026): göç 0099 Marina'nın kasa kaynağını AsilPOS
yaptı (geçiş günü varsa); föyü çekilmez, eski kasa kartı ve anahtar uyarıları Marina'yı saymazdı (ikisi de 29 Kasım 2026'da
kaldırıldı), föy şubelere ayrılırken
eski kasa kullanan olmayan şubeye föy yazılmaz. Saklanan föy satırları kalır: Marina'nın eski kasa dönemi 13–21 Kasım 2026, bu
günler ay yedeğinde sayılmaya devam eder, 22 Kasım'dan sonrası şubenin geçiş günüyle düşer. Marina'nın eski kasa farkı zili,
Kasa'nın eski kasa istemleri ve föy karşılaştırması geçiş gününden itibaren yok. Tuzla 29 Kasım 2026'dan beri AsilPOS'ta. Kalan eski kasa izleri
de (28 Kasım 2026) tek kuraldan kalktı ([MODPOS-API.md › Hangi şubede görünür](arsiv/MODPOS-API.md#1b-hangi-şubede-görünür-28-kasım-2026)):
Marina'nın anahtarı ortamda dursa da föyü çekilmez; Yardım, Personelin Yardım'ı, asistanın kılavuzu ve Ayarlar › eski kasa
API eski kasayı yalnız eski kasalı şube için ve adıyla anardı ("Tuzla için"). 29 Kasım 2026'da föy çekimi, Ayarlar › eski kasa kaydı
kartı ve anahtar uyarıları bütün şubeler için kaldırıldı ([planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)).

**Kaynağı değiştirmek:** Şubeler'de bir şubenin kasası AsilPOS yapılabilir (tek şube engeli kalktı); anahtarı ve kurulumu
aşağıda "Şube kurulumu". Kasası AsilPOS olan şube eski kasaya dönerken şube AsilPOS'u kullanıyorsa (geçiş günü ya da
kayıtlı gün; `asilposInUse`) onay istenir, onaylanınca şubenin geçiş günü aynı işlemde silinir (günleri deneme olur,
föyü 29 Kasım 2026'dan beri çekilmez). Kasa listesi önbellekli (60 sn, bağlantı başına; şube eylemi hemen düşürür), geçiş günleri
önbelleksiz okunur. Saf yardımcılar geçiş günlerini harita olarak alır (`SwitchDays`: `switchDayFor`, `scopeSwitchDays`,
`posCountFroms`, `panelWasteCounts`, `listDiscountOf`, `tillMonths`, `mergeSalesSources`,
`commissionScopeDays`). Şube kapsamından önceki eski genel kaydın sahibi (çalışan listesi, `legacyOwnerId`) tarihseldir.

Tek kasanın gününe bakan her yer geçiş gününü kasanın kendi şubesinden alır (`switchDayFor`, `loadBranchSwitchDay`):

| Yer | Tuzla'da (eski kasa) |
|---|---|
| Sabah işi ve Ayarlar › eski kasa kartı | 29 Kasım 2026'dan beri yok: föy çekimi kaldırıldı ([planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)) |
| Kasa raporu, geç rapor, fotoğraf kaldırma (`loadKasaAsilpos`, `kasaEvidence`, `loadKasaAsilposDays`) | Eski kasaya göre: AsilPOS bandı yok, kanıt eski kasa Z fotoğrafı |
| Föy ↔ rapor (`loadKasaModpos`, `loadKasaModposDays`: Kasa) | Saklanan föyü olan eski günde karşılaştırılır; zil, Bugün ve sabah e-postasındaki eski kasa satırları 29 Kasım 2026'da kaldırıldı |
| Ay rakamına föy yedeği (`modposTillRows`) | Föyü geçiş gününden sonra da girer (Marina'nınki girmez) |
| Zayi & ikram (`loadDayAsilposIkram`, zayi eylemleri, Onaylar'daki zayi kartı) | Ürün ikramı panele girilir ve sayılır |
| Kasadaki fiyatlar (`loadTillScope`, kasanın şubesine göre) | Eski kasa ürün listesi, personel işaretler |
| Bugün'ün ve zilin akşam satırı, fotoğraf okuma önerisi | Eski kasa der |
| Satışlar: elle satır (`modposImportRule`, `saveLine`; satırın şubesine göre); dosya yükleme MK4-c'de kalktı | Yüklenmiş aylar okunur |

Veri kümesi (ay ekranları) görünümün kasalarını okur (`scopeSwitchDays`): eski kasa kullanan şube ya da online kanal
seçiliyken AsilPOS hiç okunmaz, etiketler eski kasa der; kasası AsilPOS olan şubede yalnız onunki. **"Tümü"de** her kasa
kendi geçiş günüyle, satırlar şube şube: eski kasadaki şubenin (Tuzla) listesi her ay sayılır (`mergeSalesSources`), bir
kasanın sayılmaya başladığı gün ve Satışlar'ın uyarıları yalnız o şubenin listesine ve kasa raporlarına bakar, AsilPOS
gün sonu yalnız kendi şubesinin panel ikramını düşürür (`panelWasteCounts`, (şube, gün) anahtarıyla). Satışlar'ın elle satırı "Tümü"de
şubeyi sorar (formun şubesine yazar). Komisyon & hakediş satışı seçili
şubeden okur, faturalar, oran ve hakediş işletmenindir; AsilPOS'un girdiği ayda markası belirsiz tutar hiçbir kanala
yazılmaz (23 Kasım 2026; `asilposMonth`, [KOMISYON.md](KOMISYON.md) › Şube ve §3).

"Kafe kapalıydı" şubenindir ([SUBE.md › Kasa raporu "Tümü"de › Kapalı gün](SUBE.md#kasa-raporu-tümüde-20-kasım-2026)): Marina'nın satışlı
AsilPOS gün sonu Marina'nın kapalı gününün kanıtıdır, Tuzla'nınkinin değil. Şube verilmeyen okuma AsilPOS kanıtı olarak
yalnız o gün sayılan kasaların gün sonunu okur (`asilposEvidence`): eski kasa kullanan şubenin deneme satırı kanıt sayılmaz.
Kasadaki fiyatlar
şube başınadır (`pos_stale`, `pos_marks.branch_id`; 24 Kasım 2026, [FIYATLAR.md › Şube başına kasa](FIYATLAR.md#şube-başına-kasa-şube-kapsamı-a3-24-kasım-2026)):
Tuzla'da (eski kasa) işaretlenen ürün Marina'nın AsilPOS listesinde kalır, Marina'da işaretlenen Tuzla'nınkinde.

Tuzla da AsilPOS'a geçerse: Şubeler'de kasa kaynağını AsilPOS yapın, Tuzla'ya kurulum kodu gönderin (kasa Tuzla'nın
kendi anahtarını alır), kasa birkaç gün deneme gönderdikten sonra Ayarlar › AsilPOS › Tuzla bölümünde geçiş gününü
seçin. Kasa tarafında (AsilPOS PR #188) devir isteği `?sube` gönderir ve 409'u okur.

### Metinler ve kasadaki fiyatlar (denetim B11, E-39)

Denetimin önerdiği ayrı "kasa kipi" ayarı (ya da "son günlerde AsilPOS günü geldiyse AsilPOS" sezgisi) yerine geçiş günü
kullanılır: deneme günleri hiçbir metni değiştirmez. Günün kasası `kasaName(gün, geçiş günü)`, ayın kasası
`monthKasa(ay, geçiş günü)` (`src/lib/asilpos/kasa.ts`; geçiş ayında "Kasa (eski kasa 1–9 Kasım · AsilPOS 10–30 Kasım)").
Ürün satışlarının etiketi (Genel bakış'ın net satışı, dışa aktarımın Özet'i, Claude'un ürün kârlılığı) geçiş ayında modelin
saydığı bölünmeyi yazar (`salesMonthKasa`: eski kasa ürün listesinin son günü, AsilPOS'un sayılan günleri; liste yoksa "Eski kasa
listesi yok"); Z ve ciro etiketleri geçiş gününde böler. Geçiş günü boşken her metin bugünkünün aynısıdır.

- **Kasadaki fiyatlar** (`docs/FIYATLAR.md` › AsilPOS'a geçiş gününden itibaren): bugün AsilPOS günüyse siteye bağlı
  ürün Kasaya işle'de görünmez (AsilPOS fiyatı siteden alır); kasanın eski kasa durumu yine yazılır, geçiş günü kaldırılır
  ya da ileri alınırsa eksiksiz geri gelir. Bağlı olmayan ürün yalnız fiyatı AsilPOS başladıktan sonra panelde
  değiştiyse görünür; metin "AsilPOS ürünü siteden alıyorsa Site menüsü'nde bağlayın ya da fiyatı sitede değiştirin;
  yerelse AsilPOS'ta elle" der. Bu iş yalnız yöneticinindir (AsilPOS'ta ürün fiyatını kasiyer değiştiremez): personelin
  zilinde ve Bugün'ünde satır yok, Kasadaki fiyatlar boş, işaret eylemi personeli reddeder. Zil, Bugün, haftalık özet,
  ürün kartı, Ürünler ve Fiyatlar aynı süzgeçten okur (`src/server/data/till-scope.ts`).
- **Günün kasası:** Bugün'ün ve zilin akşam satırı ("Kapanışta AsilPOS'ta Günü kapat'a basın; rapor AsilPOS'tan gelir"), Kasa raporunun
  başlığı, yazarkasa karşılaştırmaları (form, kayıtlı görünüm, onay kartı, e-posta, WhatsApp: "Kart AsilPOS ile aynı",
  "AsilPOS kart"), günün online satış satırı, kapalı gün kartı ve Bugün'ün kapalı gün satırı ("o günün AsilPOS / banka
  POS'una bakın"). AsilPOS gününde yazarkasa bölümüne çekilen kasa çıktısına "Eski kasa bölümüne okut" önerilmez.
- **Ayın kasası:** Genel bakış (net satış, POS cirosu, döküm), Gelir-gider (online kartı, yıl dökümü, telefon görünümü,
  tablo ipuçları), Tutarlılık, Ürünler, Analiz'in senaryosu, dışa aktarım ve Claude'un yanıtları.
- **Ayın satış kaynağı** (`salesSourceOf`, `src/lib/sales-source.ts`; 29 Eki 2026, [planlar/ux-sade.md](planlar/ux-sade.md)
  §10): `salesMonthKasa`'nın üstünde tek kaynak. Dört tür: **Eski kasa raporu** (geçiş günü yok ya da ay geçişten önce;
  "Satışlar: eski kasa raporu (salt okunur)"), **AsilPOS** ("Satışlar: AsilPOS (her gece kendiliğinden)"),
  **geçiş ayı** ("Satışlar: Kasa (eski kasa 1–9 Kasım · AsilPOS 10–30 Kasım)") ve ileride **Eski kasa bağlantısı**
  (`connectedMonths`; bugün hiçbir çağıran vermez). Her biri kısa ad (`label`), başlığın altındaki satır (`line`,
  `SalesSourceLine` ile `PageHeader meta`), veri yokken ne yapılacağı (`missing`) ve elle yüklenip yüklenmediği
  (`manual`) taşır. Satır Genel bakış, Satışlar, Gelir-gider, Ürünler & kârlılık, Tutarlılık ve Analiz & senaryo'da;
  Satışlar'ın açıklaması türüne göre; "satış raporunu yükleyin" diyen metinler (Analiz, Fiyatlar, fiyat etkisi paneli,
  tatlı tahmini, Tutarlılık) `missing`'i, Genel bakış'ın "Satış raporu" işi `manual`'ı okur (AsilPOS ayında "yükle"
  demez). Yalnız yönetici ekranları içe aktarır. Bilerek bağlanmayanlar: hesap katmanı (`insights.ts`), haftalık
  e-posta, eski kasa ürün listesi ile AsilPOS çakışma cümleleri (`sales.ts`; zaten "Eski kasa ürün listesi" der).
- Yardım (yönetici ve personel) AsilPOS'a geçildiyse ne değiştiğini yazar: akşam kasası (AsilPOS'ta Günü kapat, form gün
  sonundan dolar, eski kasa Z fotoğrafı yok, yazarkasa AsilPOS'la karşılaştırılır), banka POS Z'si, kasadaki fiyatlar
  (personele düşmez; yönetici bağlar ya da AsilPOS'ta değiştirir), Tükendi'nin kasaya da yansıması (gün açıkken en geç
  15 dakika; acilse AsilPOS'ta da Tükendi).

## Durum ve onarım

`POST /api/pos/gun`'un her sonucu `integration_state`'in `asilpos` satırına yazılır (`handlePosDay`,
`src/server/asilpos/status.ts`; denetim ve yazım yine `receivePosDay`'de):

| Sonuç | Yazılan |
|-------|---------|
| 200 | `lastOk`: an, gün, Z no, satır sayısı, `counted`; o günün `rejections` kaydı silinir (gün yeniden yazıldı) |
| 400, 409, 500 (imza doğrulanmış) | `lastError`: an, durum, hata, alan (400), gün, paneldeki Z (409), gönderilen Z (409). Günü okunan 400 ve 409 ayrıca `rejections[gün]`'e (aynı günün eskisinin yerine, en çok 10 gün; satır kilitlenerek) |
| 401, 413 (imza doğrulanamadı) | yalnız `unverified`: sayaç, son an, son durum. Gövde okunmaz; yazım örnek başına dakikada bir (imzasız istek yağmuru yazım yağmuru olmasın), aradakiler bellekte birikip sonraki yazıma eklenir: sayaç "en az" |
| 503 (anahtar yok) | hiçbir şey |

Retler gövdesiz günlüğe de düşer: `[asilpos] reddedildi 409 z_conflict 2026-10-26 127`. Durum yazımı yanıtı hiçbir
zaman bozmaz. Durum satırı aynı anda gelen iki sonucun alanını ezmez (üst düzey birleştirme).

**AsilPOS 400 ve 409'u kendisi yeniden denemez** (giden kutusunda bir yıl bekletir; AsilPOS
`server/sync/lafmaliyet.ts`): reddedilen ya da panelde silinen gün ancak AsilPOS'ta **Kasa › Geçmiş günler › o günün Z
raporu › Gönder** ile yeniden gelir. Bu yüzden günlü ret güne göre tutulur: sonraki günün başarılı gönderimi ya da başka
bir günün reddi onu örtmez. Kartta durumu o günün paneldeki kaydından okunur (`dayRejectionStatus`): gün retten sonra
yeniden yazıldıysa çözüldü (gösterilmez), yönetici sildiyse ya da 409'un günü panelde yoksa "AsilPOS'tan Gönder
bekleniyor" (turuncu), değilse açık (kırmızı). 500'ü AsilPOS kendisi yeniden dener: güne bağlanamayan ret (500 ve gövdesi
okunamayan 400) son başarılı gönderimden yeniyse kırmızı, değilse gri "Önceki ret".

**Ayarlar › AsilPOS (kasa)** kartı (yalnız yönetici; saf özet `asilposCardSummary`, `src/lib/asilpos/status.ts`):

- Durum, sakin dille: "Henüz kurulmadı · eski kasa kullanılıyor." (gri, hata değil) · "Bağlı · geçiş günü
  seçilmedi: AsilPOS günleri saklanıyor (deneme)." · "Geçiş günü 10 Kasım 2026 (4 gün sonra). O güne kadar
  kasa eski kasa." · "Kasa AsilPOS (10 Kasım'dan beri)." ve son gün sonu. Kırmızı yalnız geçiş günü seçili ama anahtar
  yokken ("AsilPOS günleri gelemez"). Anahtar 32 karakterden kısa ya da sitenin anahtarıyla aynıysa nedeni yazılır.
- Mağazanın eski kasası olmadı (`isTuru`): kartı eski kasadan söz etmez, "Henüz kurulmadı." der, geçiş gününü beklerken "O güne kadar gelen günler deneme
  sayılır." yazar.
- Güne göre açık retler (kırmızı, her biri kendi kutusunda, en yeni gün önce) ve metni; 409'da, gün hâlâ reddeden Z ile
  kayıtlıysa **Bu günün AsilPOS kaydını sil**. Silinen gün "AsilPOS'tan Gönder bekleniyor" (turuncu) olur, AsilPOS'tan
  gelince kalkar. Güne bağlanamayan son ret ayrı kutuda. Telefonda kapalı özetin başına yazılır ("7 Kasım gönderimi
  reddedildi", "2 gönderim reddedildi", "7 Kasım için AsilPOS'tan Gönder bekleniyor"). Anahtar yokken retler kırmızı
  değildir.
- İmzası doğrulanamayan istekler (son 14 gün): son an ve sayaç. Yabancı bir istek de olabilir: metin suçlamaz
  ("AsilPOS'tansa anahtarı ve kafedeki saati (±5 dk) denetleyin"); o istekten sonra başarılı gönderim geldiyse turuncu
  değil, soluk bilgi.
- Geçiş günü alanı ve onay penceresi.
- Gelen günler (en yeni 14): Z, fiş, ciro, satır, geliş anı, **Sayılıyor** ya da **Deneme**, satır sonunda sil.
- Geçiş gününden düne gün sonu gelmeyen günler (onaylı kapalı günler hariç, en çok son 60 gün), ipucuyla: AsilPOS'ta
  Yönetim › Site ve Asil paneli (siteye bağlı olmayan kasada Yönetim › Asil paneli) ekranındaki giden kutusu; reddedilen gün Kasa › Geçmiş günler › Z raporu › Gönder ile yeniden gider.
- Ürüne bağlanamayan POS adları (hizmet satırları hariç, en çok satılan 10 ad): ad, adet, gün ve **Bağla** (ürün ya da
  HİZMET seçilir; `matchAsilposName`, ay olmadan). Ad Satışlar'ın POS adı hafızasına yazılır, bu adla gelmiş bütün
  ürünsüz satırlar (deneme günleri dahil) hemen bağlanır, sonraki gün sonları da tanır; hiçbir hesap değişmez (geçiş
  günü boşken satırlar sayılmaz). Hafıza eski kasa listeleriyle ortaktır: aynı ad sonraki eski kasa yüklemelerinde de tanınır.
  Yalnız AsilPOS'ta geçen ad (hiçbir eski kasa ürün listesinde yok) Kasadaki fiyatlar'da (personel ve yönetici listesi) "Kasada:
  …" diye gösterilmez (`modposNameFilter`). Ürün sitenin kalemine Ürünler › Site menüsü'nde de bağlanabilir; geçiş
  gününden sonraki aylarda Satışlar'da da eşleştirilir.

**Zil (26 Kasım 2026):** sayılan AsilPOS gününün (geçiş günü ve sonrası) reddi yöneticinin zilinin **Sistem** başlığına
düşer; önceden yalnız bu kartta görünüyordu, gün sonu e-postası da (gün yazılmadığı için) hiç gitmiyordu. Satır "Marina
gün sonu alınamadı: <neden>" (Z numarası çakıştı / gönderim sözleşmeye uymadı / kasa başka şubeye ayarlı), gövdesi
gün, ne olduğu ve ne yapılacağı ("25 Kasım: panelde Z 127 kayıtlı, AsilPOS Z 128 gönderdi. AsilPOS'taki doğruysa Ayarlar ›
AsilPOS'ta bu günün kaydını silin, sonra AsilPOS'tan o günü Gönder'e basın."); bu karta götürür (`?sube=` AsilPOS'un
şubesi). Ayrı kayıt yok: satır `rejections`'tan türer (`rejectionBells`, `src/lib/asilpos/status.ts`;
`src/server/bell/asilpos.ts`). Kimliği gün ve nedenden (`lafpos-ret-<gün>-<hata>`, eski adla: cihazda okundu sayılanlar yeniden okunmamış görünmesin): AsilPOS aynı günü aynı nedenle yeniden
gönderip yine reddedilse satır yinelenmez, başka bir neden yeni satırdır. Yalnız açık ret (gün yeniden yazılınca ya da
yönetici kaydı silince kalkar) ve son 7 günde gelen; deneme günü (geçişten önce) zile düşmez. Personelin zilinde yok.

**Bu günün AsilPOS kaydını sil** (`deleteAsilposDay`; çekirdek `removeAsilposDay`, `src/server/asilpos/admin.ts`): yalnız
yönetici, kendi parolasıyla (`requireStepUp`, yanlışı işlem geçmişine "Hatalı parola onayı (AsilPOS)"). Yalnız AsilPOS'un
şubesinin (Marina) günü silinir; parolayı sormadan önceki "gün kayıtlı mı" denetimi de yalnız onun satırına bakar (22 Kasım
2026): Tuzla'nın aynı günkü eski deneme satırı için parola sorulmaz, ona dokunulmaz. Gün sonunun
yazımıyla aynı danışma kilidi (`lafpos-gun:<şube>:<gün>`) altında, tek işlemde `pos_day_reports` ve `pos_daily_sales`
satırlarını siler (sürüm geçmişi, `pos_day_revisions`, kalır: silinen Z'nin gövdeleri denetim için); yalnız yöneticinin gördüğü Z'ye koşullu (bu arada başka Z ile yeniden yazılan gün silinmez). Durum
satırındaki o günün reddi yalnız bu silmenin çözdüğü çakışmaysa (409, aynı Z) "silindi" olur; aynı günün 400'ü alanı ve
nedeniyle açık kalır. **AsilPOS silinen günü kendisi yeniden göndermez**: sonra AsilPOS'ta Kasa › Geçmiş günler › o günün
Z raporu › **Gönder**'e basılır; o güne kadar kart "AsilPOS'tan Gönder bekleniyor" der, gün gelince kalkar. İşlem
geçmişi: "AsilPOS günü silindi · 26 Ekim 2026 · Z 127 · 42 satır". Deneme günlerini temizlemek için de kullanılır (aynı
kural: yeniden gelmesi için Gönder). Günün Kasadan çıkanlar'daki AsilPOS satırları da aynı işlemde AsilPOS'tan ayrılır
(yukarıda "Kasadan çıkanlar AsilPOS'tan"): deneme gününde AsilPOS'un açtıkları kalkar, sayılan günde hepsi kalır.

**Ana para biriminde olmayan şubede kart şube sayfasındadır** (`/panel/subeler/<şube>#asilpos`; `asilposSettingsHref`): son
günler, retler ve günü silme, aynı okuyucuyla ve aynı yetkilerle. Zildeki ret ve sürüm satırları da oraya götürür, mağaza
seçiliyken de görünür. Mağazanın müdürü ayrıntısız tek satır alır: kasanın gün sonu panele yazılamadı, yöneticiye haber
verin, satış sürer; neden, durum kodu ve Z no yazmaz, Kasa raporu'na götürür. Kafenin müdüründe satır yoktur.

## Kasanın sürümü (TUT-1, 3 Aralık 2026)

Sahibin isteği: Tuzla ve Marina'da her şey aynı olsun; Marina kasası 2 Aralık'ta 0.7.0'da kaldı (Tuzla 0.11.0) ve bunu
yalnız Uzaktan › Merkez gösteriyordu. Kasa 10 dakikalık bağlantı sorusunda (`GET /api/panel/pos/baglanti`) kendi sürümünü
ve derlemesini söyler: `ksurum=0.13.0&kbuild=1796251939` (kasa 0.13.0, kasa deposunun PR 263; yalnız ekleme). Panel ikisini katı
desenle çözer (sürüm `^\d{1,3}\.\d{1,3}\.\d{1,4}$`, derleme 9–11 hane saniye), yanıttan sonra şubenin satırına yazar
(integration_state › `pos_kasa_surum:<şube>` = `{ surum, build, at }`; aynı değerler en çok 6 saatte bir) ve günlük
satırının sonuna ` ksurum=0.13.0` ekler (eski kasanın satırı aynen).

**Zil (yalnız yönetici, Sistem):** karar derlemeye bakar (sürüm adı yalnız görünür): kasanın derlemesi güncelleme kanalının
son derlemesinden (AsilPOS Uzaktan'ın herkese açık `/guncelleme/surum.json`'unun `build`'i; isteğe bağlı ortam adı
`ASILPOS_GUNCELLEME_URL`, sır değil; 15 dakika önbellek) eskiyse ve kanalın derlemesi iki günden eskiyse (Uzaktan'ın
eşiğiyle aynı): "Marina kasası eski sürümde (0.7.0)" ve ne yapılacağı (kasa güncellemeyi gün kapalıyken kurar;
kurmuyorsa Uzaktan › Merkez'de güncelleme modu "otomatik" ya da "Şimdi güncelle"). Derlemesini söylemeyen (eski) kasa için
"geride" denmez; kanal okunamazsa uyarı yok. Tuzla ve Marina aynı kural. Saf kurallar `src/lib/asilpos/kasa-surum.ts`,
sunucu `src/server/asilpos/kasa-surum.ts`; testler `tests/kasa-surum.test.ts`, `tests/kasa-surum-db.test.ts`.

### Konsoldan kasa güncellemesi (O1, 4 Aralık 2026)

Yönetim konsolu › Lisans ve güncelleme › **Kasaların güncellemesi**: AsilPOS Merkez'deki kasalar (Merkez'in satırıyla aynı
bilgiler: sürüm, gün açık / kapalı, Otomatik / Ben gönderince, son görülme, sabit sürüm, menü kipi engeli) ve üç işlem:
**Şimdi güncelle** (kasa bir sonraki bağlantısında alır, yeni sürümü yalnız gün kapalıyken kurar), **Sürümü sabitle…**
(güncelleme kanalının son 10 sürümünden; kasa sürümü, menü kipini ve veritabanı uyumunu yeniden denetler) ve
**Sabitlemeyi kaldır**. Yalnız asıl yönetici, yalnız konsol oturumuyla (`requireAnaAdmin("kasaGuncelleme")`); her işlem
panelin işlem geçmişine ve Uzaktan › Geçmiş'e ("Asil yönetim paneli" adıyla) yazılır. Lisansı aktif olmayan kasada düğme
yok (kasa ucu da reddeder).

- **Uç:** AsilPOS Uzaktan'ın `POST /api/uzaktan/panel/kasa` `{ islem: liste | simdi-guncelle | sabitle | sabit-kaldir,
  kurulum?, build?, at? }` (kasa deposu `api/_panel-kasa.ts`, kasa belgesi `docs/07-UZAKTAN-ERISIM.md` › "Panelin kasa
  ucu"). Anahtar ve imza menü işaretiyle aynı (`ASILPOS_UZAKTAN_PANEL_SECRET`; `x-laf-timestamp`, `x-laf-signature`;
  yöntem, yol, sorgu ve gövdenin özeti imzada). İşlem isteğinin imzası kasada tek kullanımlık: her çağrı yeni zaman
  damgasıyla imzalanır, aynı istek yeniden gönderilmez. 8 saniye zaman aşımı.
- **Eşleme:** satırdaki `sube` (Merkez'in şube kodunun küçük harflisi) panelin şube kimliğiyle; kodu boş ya da panelde
  olmayan kasa "Eşleşmemiş kasa" diye düğmesiz listelenir (işlem Merkez'den). Aynı şubede birden çok kurulum varsa en son
  görülen güncel, öbürleri **Eski kurulum** (düğmesiz). İstek her zaman kurulum kimliğiyle gider; eylem hedefi sunucuda
  Merkez'in o anki listesinden yeniden denetler (`islemHedefi`: listede, panel şubesiyle eşleşmiş ve şubenin güncel
  kurulumu; değilse reddeder ve listeyi yeniler). Merkez başka işletmelerin kasalarını da listeler: panel anahtarı
  (`ASILPOS_UZAKTAN_PANEL_SECRET`) hepsine ulaşır, bu yüzden ayrı (dışarıya satış) panele bu anahtar verilmez. Eşleme
  yalnız fiziksel şubeyle ve yalnız şube koduyla: başka bir işletme Merkez'de aynı şube kodunu (ör. `TUZLA`) kullanırsa
  onun kasası bizim şubemize eşlenir; dışarıya satışta şube kodları işletme önekiyle verilmeli. İşlem geçmişindeki kasa
  adı sunucunun listesinden.
- **Onay pencereleri** kasanın adını, sürümünü ve son görülmesini gösterir. Sabitlemede yalnız kasadaki ve daha yeni
  sürümler listelenir (eski sürüme sabitlemeyle inilmez, kasa reddeder; geri dönüş kasanın Sürüm kartında); sabitleme
  gönderilince satırda "Sabitleme gönderildi, kasa bekleniyor" yazar, kasa bağlanıp uygulayınca sabit rozeti gelir.
- **Sabitlemeyi kaldır** ekranın gördüğü sabitlemenin anını (`at`) gönderir: arada yeni sabitleme konduysa kasa ucu
  reddeder (409 `pin_changed`). Durum değişmiş olabilecek her hatada (409, 404, zaman aşımı) liste yenilenir. Uzaktan
  ucu hiç tanımıyorsa (kodsuz 404: Uzaktan eski) kart "Uzaktan bu ucu tanımıyor (güncel değil)" der. İşlem geçmişinin
  başlığı sonuca göre: "Kasaya güncelleme istendi" yalnız kasa ucu isteği kaydettiyse; "zaten güncel" ya da
  "gönderilmedi" ayrı.
- Uzaktan'a ulaşılamazsa yalnız bu kart nedenini söyler (sayfanın kalanı ayrı Suspense'te). Anahtar, imza ve yanıt
  günlüğe yazılmaz; günlük satırı `[kasa-guncelleme] <işlem> <durum> <süre>`.
- Dosyalar: saf `src/lib/asilpos/kasa-guncelleme.ts`, istek `src/server/asilpos/kasa-guncelleme.ts`, eylemler
  `src/server/actions/kasa-guncelleme.ts`, ekran `src/app/yonetim/(konsol)/lisans/kasa-guncelleme.tsx`; test
  `tests/kasa-guncelleme.test.ts`.

## Şube kurulumu (26 Kasım 2026)

Sahibin isteği: yeni şube panelden eklenince kasası da kendiliğinden kurulsun. Akış:

1. **Şubeyi yalnız asıl yönetici açar ve kasasını kurar** (`info@nextgenlab.com.tr`; ortamda `LADMIN_ANA_ADMIN` ile
   değişir; `isAnaAdmin`, `requireAnaAdmin`; [ROLLER.md › Asıl yönetici](ROLLER.md#asıl-yönetici)). 28 Kasım 2026'dan
   beri şubeyi kapatmak, silmek, kasa programını değiştirmek, kasa anahtarını döndürmek ya da silmek ve geçiş gününü
   değiştirmek de yalnız onda, hepsi yalnız **Yönetim konsolunda** (K-C): asıl yönetici Asil yönetim panelinin oturumuyla gelirse
   "Bu iş Yönetim konsolunda yapılır". Öbür yöneticiler Şubeler'i görür, ad, POS oranı ve e-posta gibi alanları
   düzenler; eylemler sunucuda reddeder (`createBranch`, `sendBranchInstall`, `deleteBranch`, `updateBranch`'in
   `active` ve `posSource` değişikliği, `saveAsilposSecret`, `saveAsilposSwitchDay`).
2. Yönetim konsolu › **Şubeler ve kasalar**'da ([SUBE.md › Şube ekleme](SUBE.md#şube-ekleme); Asil yönetim panelindeki eski adres
   `/panel/sube-ekleme` asıl yöneticiyi oraya yönlendirir) yeni fiziksel şubeye **e-posta** yazılırsa (`branches.email`):
   - şubenin panel hesabı açılır (personel, şubede kilitli, ad "<Şube> şubesi", İngilizce şubede yalnız şubenin adı; davetle, 72 saat; adres zaten şubesiz
     ya da aynı şubedeki bir personel hesabındaysa hesap yeniden açılmaz; başka şubedeki personelde, yöneticide
     ya da müdürde ise eklenmez, `branchEmailTaken`: kurulum bağlantısı kasanın eşitleme anahtarını verir);
   - şubeye özel **AsilPOS kurulum bağlantısı** üretilir (`asilpos_installs`, 32 bayt kod, 14 gün; yeni bağlantı eskisini
     iptal eder);
   - ikisi tek e-postayla gider (`kurulumMail`; Resend kurulu değilse gitmez, bağlantı ekranda gösterilir, elle iletilir).
   Var olan şubeye (Marina gibi) aynı sayfanın şube listesinden **Bilgisayara kur** (`sendBranchInstall`): şubenin
   e-postası sorulur (kayıtlıdan dolar), bağlantı gider. Listede her fiziksel şubenin kasa durumu durur: "Kasa kurulu
   değil", "Kurulum bekliyor · son geçerlilik …", "Kasa kurulu · son gün …" (kurulu = kullanılabilen anahtar VE
   kullanılmış kurulum kodu ya da son 45 günde kabul edilmiş gün sonu; tek bir eski deneme günü yetmez;
   `src/lib/asilpos/kasa-durumu.ts`, `src/server/asilpos/kasa-durumu.ts`). Kurulu kasası olan şubede önce onay sorulur
   ("Bu şubede kurulu bir kasa var (son gün …). Yeni kurulum eski kasanın yerine geçer."; sunucu da sorar,
   `confirmReplace`). Sonuç penceresi şubenin adı ve kimliği, şubenin e-postası, kasada girişte kullanılacak hesap (asıl
   yöneticinin e-postası), bağlantı ve son geçerliliği, dört adım ve e-postanın gidip gitmediğini gösterir. Eskiden
   Şubeler'in üstündeki "AsilPOS kasası kur" kartı ve düzenleme penceresindeki düğme vardı; ikisi de kalktı (28 Kasım
   2026). **Şube kapatılınca** bekleyen kurulum kodları aynı işlemde iptal olur (`revokePendingInstalls`); kurulu
   kasanın anahtarı değişmez. **Kasa açılışıyla bağlanınca** da (G2, 4 Aralık 2026) bekleyen kodlar iptal olur; kasa
   **kurulmadan önce verilmiş** bir kod kurulumdan sonra başka bir kasaya anahtar vermez (410 `zaten_kurulu`, kod
   tüketilmez; kasa 410'u kalıcı sayar ve nedeni gösterir). Kurulumdan sonra bilerek gönderilen kod (yukarıdaki "yerine
   geçer" onayı) ve aynı kasanın (kayıttaki kimlik) yeniden kurulumu eskisi gibi çalışır.
3. Şube hesabı girince **Hesabım › AsilPOS kurulumu** kartında bağlantı ve durum (Kurulum bekliyor / Kasa kuruldu).
   Kartı **yalnız şubenin kendi hesabı** görür: bağlantının gittiği adresteki, o şubeye kilitli personel hesabı
   (`isBranchAccount`, `installForAccount`). Şubenin öbür personeli (ortak tablette sırayla giren baristalar), müdürü
   ve yöneticiler görmez; ham kod sayfaya da gitmez: bağlantıdaki kod tek kullanımlıktır ve kasanın
   eşitleme anahtarını verir. Bağlantı yeni bir adrese gönderilince kart eski hesaptan kalkar.
4. Bağlantı (`GET /asilpos/indir/<kod>`, oturumsuz; gönderilmiş e-postalardaki eski `/lafpos/indir/<kod>` de aynı
   işleyici) kanaldaki genel kurucuyu (`https://lafpos.laffogato.net/guncelleme/AsilPOS-Kur.cmd`; kanal onu yayımlamıyorsa
   404'te eski adlı `LafPOS-Kur.cmd`; ortamda `ASILPOS_KURUCU_URL` tanımlıysa yalnız o) indirir, içindeki iki boş satıra (`$KurulumAdresi = ''`, `$KurulumKodu = ''`) panelin adresini ve
   kodu yazar, `AsilPOS-Kur-<şube>.cmd` olarak verir (`kurucuWithCode`). Kod indirmede harcanmaz.
5. Kurucu kodu kasanın veri klasörüne yazar; kasa ilk açılışta kodu bir kez verir: **`POST /api/asilpos/kurulum`**
   (kurulu ve eski kasalar `/api/lafpos/kurulum`'u çağırır; aynı işleyici ve aynı IP sınırı)
   `{ "kod": "…" }` → 200 `{ ok: true, sube: { id, ad }, baglanti: { LAFMALIYET_URL, LAFMALIYET_SYNC_SECRET,
   LAFPOS_CLOUD_URL?, LAFPOS_CLOUD_SECRET?, LAFFOGATO_URL?, LAFFOGATO_SYNC_SECRET? } }` (Uzaktan anahtarları kasanın
   ayarlar dosyasının adlarıyla, eski adla gider: kurulu kasanın beyaz listesi onları tanır; site çifti `LAFFOGATO_*`
   yalnız şubede site bağı açıksa, aşağıda "Site bağı"; mağaza ve yurt dışı şubesinde şubenin kendi anahtarı, aşağıda
   "Şubenin Uzaktan anahtarı"); 404 kod yok, 410 kullanılmış /
   iptal / süresi dolmuş / şubesi kapalı (28 Kasım 2026: "Şube kapatıldı; bu kurulum bağlantısı geçersiz", aynı
   `{ ok: false, error }` biçimi; kasa 404 ve 410'u kalıcı sayar), 400 biçim, 429 çok deneme (IP başına 15 dk'da 20).
   Kod koşullu güncellemeyle bir kez geçer ve yalnız şube açıkken.
   Anahtar **şubenin kendi anahtarıdır** (çok şube, 27 Kasım 2026; `posKeyOf`): kod üretilirken şubenin kullanılabilen
   anahtarı yoksa yenisi üretilip şubenin ayarına şifreli saklanır (`ensurePosKey`), var olan anahtar değişmez (kurulu
   kasa çalışmaya devam eder). Anahtar grubun kilidinin altında okunur ya da üretilir ve kasaya o işlemin anahtarı gider:
   aynı şubeye aynı anda kod üretilip kod verilirse ikincisi ilkinin anahtarını görür, üzerine yazmaz (inceleme 27 Kasım). Kasaya hiçbir zaman başka şubenin anahtarı ya da (Marina dışında) ortamdaki anahtar
   verilmez: panel günü anahtardan şubeye yazar. Göçten önce Marina'nın anahtarını almış başka şube kasası yeni bir
   kurulum koduyla kendi anahtarını almalıdır. AsilPOS Uzaktan ve site yalnız panelin ortamında
   `ASILPOS_CLOUD_URL` + `ASILPOS_CLOUD_SECRET`, `ASILPOS_SITE_URL` + `ASILPOS_SITE_SECRET` (en az 32 karakter) tanımlıysa;
   eski adları da okunur (önce `ASILPOS_CLOUD_*`, yoksa `LAFPOS_CLOUD_*`; önce `ASILPOS_SITE_*`, yoksa `LAFPOS_SITE_*`).
   Kasa şube kimliğini ve bağlantıları yazar, yeniden başlar; Merkez'e (uzaktan yönetim) şubenin adıyla kaydolur.
   Kasa tarafı: AsilPOS deposunda `server/sync/kurulum-kodu.ts`, `docs/03-ENTEGRASYON.md` "Şube kurulumu".
   28 Kasım 2026'dan beri başarıda şubenin kasa kaydı da yazılır; yeni kasa isteğe bağlı `kimlik` ve `acikAnahtar`
   gönderebilir, ilk personel ayarlıysa yanıta `personel` girer (aşağıda [Kasa açılışı](#kasa-açılışı-28-kasım-2026);
   eski kasanın yanıtı aynı).
6. Gerçek kullanıma geçerken yeni kasa asıl yöneticinin Asil yönetim paneli hesabıyla girer ve şubesini seçer; kurulu şube kasadan
   seçilemez, bilgisayar değişikliği **Kasayı serbest bırak** ile ([Kasa açılışı](#kasa-açılışı-28-kasım-2026)).

Kurallar `src/lib/asilpos/kurulum.ts` ve `kurulum-mail.ts` (saf, `tests/asilpos-kurulum.test.ts`), sunucu
`src/server/asilpos/kurulum.ts` (gerçek Postgres'te `tests/asilpos-kurulum-db.test.ts`), uçlar `src/server/asilpos/kurulum-route.ts` ve `indir-route.ts` (yeni ve eski yolun `route.ts`'i bunları dışa verir), göç
`0095_lafpos_kurulum.sql`.

**Anahtar değişimi:** kurulu kasalar Uzaktan ve site bağlantısını da buradan alır: `GET /api/panel/pos/baglanti`
(AsilPOS imzasıyla; `src/app/api/panel/pos/baglanti/route.ts`, değerler `dagitilanBaglantilar`,
`src/lib/asilpos/baglanti-dagitim.ts`) panelin ortamındaki `ASILPOS_CLOUD_*` ve `ASILPOS_SITE_*`'ı ve kısa özetini
(`surum`) verir. Kasa değişeni bekletir, gün kapanınca yazar ve sonraki sorgularda `uygulanan=<sürüm>` der; uç bunu
günlüğe yazar (`[asilpos baglanti] anahtar=<anahtarın şubesi> sube=… uygulanan=… guncel=…`) ve yanıttan sonra şubenin
satırına yazar (`integration_state` › `asilpos-anahtar-uyumu` › `kasalar`; değişmediyse saatte bir).

**Menü işareti (30 Kasım 2026).** Aynı yanıta `menu: { isaret, kaynak }` eklenir: imzadaki kasa anahtarının şubesinin
menü işareti ve kipi ([Kasanın menü ucu](#kasanın-menü-ucu-30-kasım-2026)). Yalnız eklemedir: bağlantı özeti (`surum`)
yalnız `baglanti` nesnesinin değerlerinden hesaplanır, `menu` ve `platform` ona girmez; kurulu kasalar yalnız `ok`, `surum`,
`baglanti` ve `platform` okur, `uygulanan = guncel` raporları değişmez (`tests/kasa-menu-ucu.test.ts`,
`tests/kasa-menu-ucu-db.test.ts`). Alan okunamazsa gitmez, yanıtın gerisi aynen döner.

**Şube özellikleri (2 Aralık 2026).** Aynı yanıta `ozellikler: { garson }` eklenir: imzadaki kasa anahtarının şubesinin (sorgudaki
`sube` değil) `garson` özelliği (`hasFeature(şube, "garson")`, `src/lib/asilpos/baglanti-ozellikler.ts`; özelliği okunmamış satır
`branchFeatures` varsayılanını alır). Kasa (Ş-E6) `garson: false` iken masa çağrısı zilini, şeridini, masa rozetini ve Uzaktan
özetindeki çağrıları gizler. Sözleşme: `ozellikler?: { garson: boolean }`; alan hiç gelmezse (eski panel) kasa bugünkü gibi
davranır, şube bulunamazsa alan gitmez. Yalnız eklemedir: özete (`surum`), `baglanti`ya, `platform`, `menu`, `modpos` alanlarına
ve günlük satırına girmez; yeni sorgu yok (uçta zaten okunan şube kullanılır). Sitesiz şubede de alan vardır
(`tests/asilpos-baglanti-ozellikler.test.ts`, `tests/kasa-baglanti-ozellikler-db.test.ts`).

**Kimlik (3 Aralık 2026; TUT-1 PR-4).** Aynı yanıta `kimlik: { isletme, adres, telefon, fisUst, fisAlt }` eklenir: imzadaki
kasa anahtarının şubesinin Şube ayarları › **İşletme adı ve fiş** kaydından (şube ayarı `sube.kimlik`, docs/SUBE.md; kart
`src/app/panel/subeler/[id]/kimlik-card.tsx`, yazım `saveBranchIdentity`). Sözleşme AsilPOS 0.14.0'ın (kasa deposu
`server/sync/panel-kimlik.ts`, `docs/03-ENTEGRASYON.md` §4b "Kimlik"): hepsi metin, her biri isteğe bağlı; yalnız dolu alanlar
gider, hiçbiri dolu değilse alan hiç gitmez (kasa kendi ayarını kullanır: bugünkü davranış). Değer kasanın okuyucusuyla aynı
kuralla temizlenir (`src/lib/branch-settings/groups.ts` › `identityText`): denetim karakterleri düşer, satır sonu yalnız fiş
üstü ve altında kalır, uzunluk kasanın sınırına kesilir (ad 60, adres 200, telefon 30, fiş üstü ve altı 300). Kasa dolu alanı
yerel ayarının üstüne bindirir ve Ayarlar'da kilitli gösterir; alan boşaltılınca (ya da kimlik gitmeyince) kasanın kendi değeri
geri gelir. Gün kapanışını beklemez (en geç 10 dakika). Grup "Diğer şubeyle aynı" sunmaz: adres ve telefon şubenin; Tuzla ve
Marina aynı kart ve aynı biçim, ayrı değer. Yalnız eklemedir: özete (`surum`), `baglanti`ya ve günlük satırına girmez; okunamazsa
alan gitmez (`src/server/asilpos/kimlik.ts`). Kurulum kodu ve kasa açılışı yanıtları da aynı `kimlik`'i taşır (bugünkü kasa
kurulumda okumaz, ilk bağlantı sorusunda alır). Üst düzey `isletme` bilerek **gönderilmez**: kasa o alanı sitesiz kurulumda
yerel ayarına kalıcı yazar (işletme adı ve varsayılan fiş başlığı; kasa deposu `server/sync/sitesiz-kurulum.ts`) ve alan DS-8'in
işletme profiline ayrılmıştır; gönderilseydi kartta boş bırakılan fiş üstü de değişir, kart boşaltılınca kasa kendi
varsayılanına değil panelin eski adına dönerdi. Bindirme yalnız AsilPOS 0.14.0 ve üstündedir: eski kasa alanı yok sayar, fişi
değişmez; kart, kasanın bildirdiği sürüm (Kasanın sürümü, `ksurum`) 0.14.0'dan eskiyse bunu söyler.
Testler: `tests/asilpos-baglanti-kimlik.test.ts`, `tests/kasa-baglanti-ozellikler-db.test.ts`.

**Eski kasa dönemi işareti (30 Kasım 2026).** Aynı yanıta `modpos: { isaret }` eklenir: yalnız imzadaki kasa anahtarının
şubesinin ve yalnız geçiş günü olan şubede ([Kasanın son çekimi: işaret ve günlük](#kasanın-son-çekimi-işaret-ve-günlük-30-kasım-2026)).
Sözleşme: `modpos?: { isaret: string }` (1–64 karakter, `[A-Za-z0-9._:-]`); yoksa eski panel ya da geçiş günü yok.
Yalnız eklemedir: özete (`surum`) girmez; okunamazsa alan gitmez, yanıtın gerisi aynen döner.

**Site bağı (29 Kasım 2026; docs/planlar/sube-urunleri.md E1, P2).** laffogato.net ve mobil uygulama yalnız L'Affogato'nun
iki şubesinde (Tuzla, Marina); satılan yeni şube yalnız panel, kasa ve AsilPOS Uzaktan'la gelir. Site adresi ve anahtarı
(`LAFFOGATO_URL`, `LAFFOGATO_SYNC_SECRET`) yalnız şube özelliklerinde `site` olan şubenin kasasına gider: kurulum kodu,
kasa açılışı (`kurulumBaglantilari({ …, site: siteBagli(branch) })`) ve bu uç aynı kurala bakar. `site` Şube
ayarları'nın listesinde görünmez, formdan açılıp kapatılamaz; Tuzla ve Marina'ya göç 0102'de eklendi (docs/SUBE.md ›
Şube özellikleri). Kafeler Uzaktan'a ortak çiftle, mağaza ve yurt dışı şubesi kendi anahtarıyla bağlanır (aşağıda "Şubenin
Uzaktan anahtarı"). Tuzla ve Marina'nın yanıtı ve özeti (`surum`) değişmedi (canlı kasalar
ayarlarını yeniden yazmaz; `tests/asilpos-kurulum.test.ts` özeti main'in eski hesabıyla sabitler). Site bağı olmayan
şubenin yanıtında yalnız Uzaktan çifti ve onun özeti vardır; anahtar sınamasının sürümü (Uzaktan ve site birlikte)
değişmez, böyle bir kasa kendi özetini uyguladıysa güncel değerleri uygulamış sayılır (`baglantiRaporu`).

**Paket servis bağlantıları (29 Kasım 2026; PS1).** Sahibin sözleri: "Yemeksepeti, Uber ve Migros gibi API key, client
secret vs. yazabileceklerimizi Asil yönetim paneli üzerinden yazalım, bağlantı kursun, otomatik yansısın" ve "API'sini girer girmez
aktifleştir". Sahibin "Uber" dediği Trendyol Go Yemek'tir. Şube ayarları › **Paket servis bağlantıları** (yalnız yönetici;
yalnız kasası AsilPOS olan fiziksel şubede, eski kasalı şubede kart yok, eylem de reddeder) şubenin Trendyol Go Yemek ve
Yemeksepeti bilgilerini alır; kasa onları var olan 10 dakikalık bağlantı sorusuyla alır, bağlantıyı sınar ve sınama geçerse
platformu kendiliğinden açar. Alanlar kasanın `shared/baglanti.ts` › `CLOUD_KEY_GROUPS` adları ve etiketleriyle
(`src/lib/asilpos/paket-servis.ts`; Trendyol'un kendi ekranındaki etiket parantez içinde); Trendyol ekranındaki Entegrasyon
Referans Kodu ve Token kasada kullanılmaz, formda yok. Migros'un sürücüsü yok (PS2, ayrı iş).

**Getir Yemek (PS2-Getir, 4 Aralık 2026).** Kasa 0.29 ve sonrası Getir'i de panelden alır (kasa deposu `shared/platform-panel.ts`
`PANEL_PLATFORMLARI`, `CLOUD_KEY_GROUPS`). Kartta üçüncü bölüm: **Uygulama anahtarı** (`GETIR_APP_SECRET_KEY`) ve **Restoran
anahtarı** (`GETIR_RESTAURANT_SECRET_KEY`), ikisi de gizli. API adresi (`GETIR_API_URL`) bilerek yok: kasa sırları yalnız kendi
`.env`'indeki ya da Getir'in canlı adresine gönderir. Restoran kimliği (`GETIR_<ŞUBE>_RESTAURANT_ID`) ve webhook anahtarı AsilPOS
Uzaktan'ın ortamında (sistemi kuranın işi). Kasa anahtarları alınca Getir'e yalnız giriş yaparak sınar (sipariş okumaz),
geçerse panelin işaretiyle platformu açar; rapor `getir:<mod>:<sonuç>`. Getir'i bildirmeyen eski kasada (0.29'dan önce:
değerleri süzgeçte atar, Getir'i `.env`'den okumayı sürdürür) kart "kasa programı Getir'i panelden almıyor olabilir,
güncellenince sınar" der (sarı). Panelden girilen anahtar kasadaki değerin (kasanın `.env`'i ya da Yönetim › Bağlantılar)
yerine geçer; kart bunu söyler. Uygulama anahtarı Getir'in entegrasyon uygulamasına verdiği anahtardır (restoran anahtarı
restorana özgü): ayrı (dışarıya satış) panele bu anahtar verilmez. Komisyon kanalı ve Paraşüt tedarikçisi olarak Getir
zaten vardı.

**Yemeksepeti: çok restoranlı yapı (29 Kasım 2026).** Delivery Hero kullanıcı adını, parolayı ve plugin anahtarını (Secret)
restorana değil entegratöre (NextGen Yazılım) verir; sistem başka restoranlara da satılacak. Bu yüzden üçü (ve middleware
adresi) şube ayarlarında değil, AsilPOS Uzaktan'ın Vercel ortamında durur: `YEMEKSEPETI_MW_URL`, `YEMEKSEPETI_USERNAME`,
`YEMEKSEPETI_PASSWORD`, `YEMEKSEPETI_PLUGIN_SECRET` (isteğe bağlı `YEMEKSEPETI_CHAIN_CODE`); panel ve kasa onları hiç
görmez (kasa deposu `docs/PAKET-PLATFORMLARI.md` › Yemeksepeti). Şubenin Yemeksepeti bölümünde yalnız iki alan kalır:
**POS kimliği** (remoteId; sır değil, değeriyle görünür) ve isteğe bağlı **Yemeksepeti restoran kodu** (ör. Tuzla `a83x`).
Trendyol bilgileri şube başına kalır (her restoranın kendi anahtarı).
- **Tek plugin adresi:** `https://lafpos.laffogato.net/api/yemeksepeti` (bütün restoranlar; kartta "Kopyala"). Delivery
  Hero sonuna `/order/{remoteId}` gibi yolları ekler; AsilPOS Uzaktan remoteId'den şubeyi bulur, siparişi o şubenin kasasına
  yönlendirir; bilinmeyen remoteId 400 (`MENU_ACCOUNT_SETTINGS`) ve günlük.
- **POS kimliği üret:** kartta "POS kimliği üret" `ASILPOS-<ŞUBE>-<6 karakter>` üretir ve kaydeder (ör.
  `ASILPOS-TUZLA-K7M3QX`; rastgele kısım başka işletmeyle çakışmasın diye). Yazılmışsa restoran kodu birlikte kaydedilir.
  Varken "Yeniden üret" onay ister (eski kimlikle sipariş gelmez, yenisi Delivery Hero'ya bildirilmeli). Kasa kimliği en
  geç 10 dakikada alır ve AsilPOS Uzaktan'a kaydeder; başka şubeye kayıtlı kimlik kasada `kayit` sonucunu verir.
- **Delivery Hero talebi:** kimlik varken kart pos-tr-support@deliveryhero.com'a gidecek metni hazırlar (restoranın
  Yemeksepeti'ndeki adı, restoran kodu, adres, POS kimliği, entegratör NextGen Yazılım, plugin adresi; ad ve adres ekranda
  yazılır, kaydedilmez). Panel e-posta göndermez: "Metni kopyala" ya da "E-posta programında aç".
- **Kasanın raporu:** iki yeni sonuç: `merkez` (entegratör bilgileri AsilPOS Uzaktan'da henüz yok; kasa her soruda yeniden
  sınar, girilince sahip bir şey yapmadan açılır) ve `kayit` (POS kimliği başka şubede). Yemeksepeti'nde `yetki` entegratörün
  merkezdeki bilgilerinin reddidir; cümle buna göre.
- **Eski alanlar:** panel #209'un Yemeksepeti alanları (middleware adresi, kullanıcı adı, parola) kalktı. Kayıtlı satır
  varsa kasaya gitmez; Yemeksepeti'nde "Sil" onları da siler.

> **Açık uyarı: `AUTH_SECRET` değişirse kayıtlı paket servis bilgileri açılamaz.** Değerler `AUTH_SECRET`'tan türeyen
> anahtarla şifrelidir. `AUTH_SECRET` değişirse ekran "Kayıtlı ama okunamıyor" der, değerler kasaya gitmez ve Şube
> ayarları'ndan yeniden girilir. Kasa bunu "panelden silindi" diye görür: Uzaktan'daki ya da kendi ayarlarındaki bilgiye
> döner, o da yoksa açık platformu kapatır (sipariş gelmez). Bu yüzden taşıma ve anahtar yenileme işinde (L8)
> `AUTH_SECRET` **aynı değerle** taşınır; değişmesi gerekiyorsa aynı gün paket servis bilgileri yeniden girilir.

- **Saklama.** `pos_platform_keys` (şube × platform × alan), değer `secret-box` ile AES-256-GCM (amaç `paket-servis`;
  yeni ortam değişkeni yok). Yedeğe girmez (bilerek, öteki şifreli alanlar gibi: başka `AUTH_SECRET`'la açılmaz; geri
  yüklemeden sonra yeniden girilir). Ekran değeri geri göstermez: "Kayıtlı · son değişiklik <tarih>, <kim>". Boş bırakılan
  alan değişmez; **Sil** platformun bütün bilgilerini onayla siler. İşlem geçmişine yalnız alan etiketleri ("Marina ·
  Trendyol: API anahtarı kaydedildi"). Şubenin işareti ve kasanın son raporu `pos_platform_state`'te (şube başına tek
  satır; işaret yedeğe girer, rapor girmez). İki tablo tek göçte: `0103_paket_servis_anahtarlari`.
- **Yanıt (panel → kasa).** Aynı uç, yeni düzenli istek yok. Şubede en az bir değer varsa yanıta eklenir:

  ```json
  { "ok": true, "surum": "…", "baglanti": { … },
    "platform": { "sube": "marina", "surum": "<16 onaltılık>",
                  "anahtarlar": { "TRENDYOL_API_KEY": "…", "TRENDYOL_API_SECRET": "…" }, "otomatik": true } }
  ```

  `sube` imzadaki kasa anahtarının şubesidir (sorgudaki `sube` değil): Marina'nın kasası Tuzla'nın değerini hiçbir zaman
  almaz. `surum` yalnız değerlerin özeti (sıralı JSON'un SHA-256'sının ilk 16 hanesi); kasa değişimi bundan anlar.
  `anahtarlar` yalnız kayıtlı ve açılabilen alanlar, kasadaki adlarla. `otomatik` şubenin "Anahtar gelince platformu
  kendiliğinden aç" işaretidir (varsayılan `true`; özete girmez). Şubede hiç değer yoksa `platform` gitmez: kasa bugünkü
  gibi AsilPOS Uzaktan'dan çeker. Yanıt `Cache-Control: no-store`. Veritabanı okunamadıysa uç 500 döner (kasa elindekini
  tutar): hatayı "değer yok" diye yanıtlamak kasaya "panelden silindi" demek olurdu.
- **Kasanın raporu (kasa → panel).** Kasa aynı soruya iki sorgu alanı ekler (var olan `sube` ve `uygulanan` yanında):
  - `psurum`: uyguladığı `platform.surum`. Panelden değer almadıysa alan gönderilmez.
  - `pdurum`: platform başına durum, virgülle ayrılmış `<platform>:<mod>:<sonuc>`. Örnek:
    `pdurum=trendyol:canli:ok,yemeksepeti:kapali:yetki`. Yalnız değerleri panelden gelen platformlar listelenir.

  | Parça | Değerler |
  |-------|----------|
  | platform | `trendyol`, `yemeksepeti` |
  | mod (kasadaki) | `kapali`, `deneme`, `canli` |
  | sonuc | `ok` bağlantı sınandı, platform kabul etti · `bekliyor` henüz sınanmadı · `yetki` platform bilgileri reddetti (401/403) · `ag` platforma ulaşılamadı (kasa sonraki soruda yeniden dener) · `eksik` zorunlu alan eksik · `hata` başka hata · `merkez` (Yemeksepeti) entegratör bilgileri AsilPOS Uzaktan'da yok · `kayit` (Yemeksepeti) POS kimliği başka şubeye kayıtlı · `elle` sınama geçmişti ama platform kasada elle kapatıldı (kendiliğinden yeniden açılmaz) |

  Sorguya değer, anahtar ya da serbest hata metni girmez; yalnız bu sabit kodlar. Panel katı desenle doğrular (`psurum`
  `^[0-9a-f]{16}$`; `pdurum` en çok 200 karakter, öğe
  `^(trendyol|yemeksepeti):(kapali|deneme|canli):(ok|bekliyor|yetki|ag|eksik|hata|merkez|kayit|elle)$`). Bozuk ya da bilinmeyen öğe yok
  sayılır, istek yine 200 döner. Rapor yanıttan sonra (`after`) yazılır: isteği yavaşlatmaz, yazılamazsa isteği düşürmez.
  Şube başına son rapor saklanır (`psurum`, çözülmüş `pdurum`, zaman); yalnız imzadaki kasanın şubesine yazılır, bir kasa
  başka şubenin raporunu yazamaz. Günlük satırına özet değil "güncel / eski" ve sabit kodlar düşer
  (`… psurum=guncel pdurum=trendyol:canli:ok`).
- **Kendiliğinden etkinleşme (kasada).** Bir platformun değerleri ilk kez gelince ya da değişince kasa bağlantıyı sınar
  (platforma tek, yan etkisiz istek). Sınama geçti, `otomatik` açık ve platform kapalıysa platform kendiliğinden açılır
  (canlı mod) ve yeni sipariş zili çalışır. Sınama geçmezse platform kapalı kalır; nedeni kasada Yönetim › Paket
  platformları'nda ve panelde bu kartta görünür. Aynı değerlerle platform yalnız bir kez kendiliğinden açılır: kasada elle
  kapatılırsa yeniden açılmaz (`elle`); açmak için kasada açılır ya da panelde değerler değiştirilerek yeniden kaydedilir.
  Deneme modundaki ya da zaten açık platformun modu değişmez (yalnız sınanır ve bildirilir). Panelde bilgiler silinince
  kasa Uzaktan'daki ya da kendi bilgisine döner; hiç bilgi kalmadıysa açık platform kapanır. Daha hızlısı için kasada
  Yönetim › Bağlantı bilgileri'nde "Panelden şimdi al" düğmesi soruyu bir kez hemen yapar (yeni düzenli istek yok).
- **Kartta.** (a) **Anahtar gelince platformu kendiliğinden aç**: şube başına, varsayılan açık, yalnız yönetici;
  değişiklik işlem geçmişine yazılır ("Marina · "Anahtar gelince platformu kendiliğinden aç" kapatıldı"). Kapalıyken kasa
  yalnız sınar ve bildirir. Bu anahtar açık platformu kapatmaz: kapatmak her zaman kasada, Yönetim › Paket platformları.
  (b) Platform başına kasanın son raporu, tek satır: kasa güncel değerleri aldı mı (bildirdiği `psurum` panelin güncel
  `surum`'una eşit mi), kasadaki mod, sınamanın sonucu ve raporun zamanı. Örnekler: "Kasa aldı · bağlantı kuruldu, platform
  açık (15:42)", "Kasa aldı · platform bilgileri kabul etmedi; değerleri kontrol edin (15:42)", "Kasa henüz almadı: en geç
  10 dakikada alır, sonucu bir sonraki sorusunda bildirir; kasa programı güncel değilse güncellemeden sonra". Karta değer
  de değerlerin özeti de gitmez: cümle sunucuda hazırlanır (`kasaRaporuSatiri`).
- **Kasa programı güncellenince alır.** Kasa tarafı yayındadır (AsilPOS deposu, `server/sync/platform-anahtar.ts`). Eski
  sürümde kalan kasa `platform` bölümünü okumaz, rapor göndermez ve bilgileri AsilPOS Uzaktan'dan çeker; kart o sürede
  "Kasa henüz almadı" der. Bilgiler panele önceden girilebilir: kasa güncellenince ilk sorusunda alır.
- **Eski sürümlerle uyum.** Eski kasa yanıtın yalnız `ok`, `surum`, `baglanti` alanlarını okur
  (`server/sync/baglanti-dagitim.ts` › `dagitimFarki`): `platform` ve `otomatik` onu etkilemez; rapor göndermediği için
  hiçbir şey yazılmaz. Eski panel bilinmeyen sorgu alanlarını okumaz (yalnız `sube` ve `uygulanan`); imza sorgunun tamamını
  kapsar ve kasa imzayı gönderdiği adresle attığı için yeni alanlı istek eski panelde de doğrulanır. `otomatik` alanını
  göremeyen kasa (eski panel) modu değiştirmez.
- **Güvenlik.** Değer yalnız kasanın kendi şubesinin yanıtında (`platform.anahtarlar`) geçer; günlüğe, işlem geçmişine,
  hata iletisine ve tarayıcıya giden sayfa verisine girmez. Yetki `requireAdmin` (asıl yöneticiye sınırlamak ayrı iş).
- **Dosyalar.** `src/lib/asilpos/paket-servis.ts` (alanlar, desenler, kartın cümleleri), `src/server/asilpos/paket-servis.ts`,
  `src/server/actions/paket-servis.ts`, `src/app/panel/subeler/[id]/paket-servis-card.tsx`; testler
  `tests/paket-servis.test.ts`, `tests/paket-servis-db.test.ts`.

26 Kasım 2026'da iki anahtar yalnız panelde değişti: kasa gece yenisine geçti, Uzaktan ve site eskisini tuttuğu için
kasanın her isteği reddedildi, Uzaktan perşembe bütün gün dondu (değerler elle kopyalanınca düzeldi). Sahibin kuralı:
"Uyumluluk çok önemli"; anahtar değişimi canlı sistemi hiçbir zaman bozmaz. Bu yüzden **iki anahtarlı sıra**: geçişte
Uzaktan ve site eski ve yeni anahtarı birlikte kabul eder (`_ONCEKI` değişkeni), panel en son değişir, eski anahtar
bütün kasalar yenisini uyguladıktan sonra silinir. Gün sonu penceresinde (22:00–03:00) başlamayın.

**Önce bakın:** Ayarlar › AsilPOS (kasa) › Uzaktan ve site anahtarı bölümünde iki uç da "önceki anahtarı da tanır"
demeli (yazmıyorsa **Anahtarları sına**'ya basın). Panel bunu Uzaktan ve sitenin yanıt başlığından öğrenir: `_ONCEKI`'yi
tanıyan sürüm imzalı isteğe verdiği yanıtta panelin anahtarının hangi değerle tuttuğunu söyler (`x-laf-anahtar:
simdiki` ya da `onceki`; kasa ve site depolarının uyum değişikliği, [DEPLOY.md](DEPLOY.md) § 7). Demiyorsa (eski sürüm ya
da "önceki anahtarı tanımıyor") **değişime başlamayın**: 2. ve 3. adım gün kapanmasını bekleyen kasayı hemen keser,
panelle başlamak kasayı gece keser (26 Kasım). Önce o sürümler yayına çıkar.

1. Yeni değerleri üretin (`openssl rand -base64 48`, Uzaktan ve site için ayrı; en az 32 karakter) ve saklayın: Vercel
   Sensitive değişkenin değerini sonra göstermez.
2. **Uzaktan** (Vercel › `lafpos` projesi › Settings › Environment Variables): `LAFPOS_CLOUD_SECRET`'ın (orada
   `ASILPOS_CLOUD_SECRET` eklendiyse onun) bugünkü değerini `LAFPOS_CLOUD_SECRET_ONCEKI` adıyla yeni bir değişkene yazın;
   önceki bir değişimden kalan `ASILPOS_CLOUD_SECRET_ONCEKI` varsa silin (iki ad birden olmasın: Uzaktan'ın eski sürümü
   yeni adlısını önce okur, eski adlısı hiç okunmazdı). Asıl değişkene yeni değeri yazın, Deployments › Redeploy.
3. **Site** (Vercel › `laffogato` projesi): sitenin kasa anahtarı `LAFPOS_SYNC_SECRET` (panelin `ASILPOS_SYNC_SECRET`'ının
   eski adıyla aynı ad, değeri ayrı). Bugünkü değerini `LAFPOS_SYNC_SECRET_ONCEKI`'ye yazın, sitenin kasa anahtarına
   (`LAFPOS_SYNC_SECRET`; panelin `ASILPOS_SYNC_SECRET`'ı değil) yeni değeri yazın, Redeploy. Bu arada kart (sınanırsa)
   turuncu "Panelin Uzaktan anahtarı eski" / "Panelin site anahtarı eski" der: uç panelin değerini yalnız önceki değer
   olarak kabul ediyor, beklenen durum; 4. adım kaldırır.
4. **Panel** (Vercel › Asil yönetim panelinin projesi): `ASILPOS_CLOUD_SECRET` ve `ASILPOS_SITE_SECRET`'a yeni değerleri yazın
   (eski adlarıyla duruyorsa onlara), Redeploy. Ayarlar › AsilPOS (kasa) › **Anahtarları sına**: iki uç da "anahtarı
   kabul ediyor" demeli ("yalnız önceki değer olarak" değil); demiyorsa uyarının adımları.
5. Kasalar yeni değerleri 10 dakika içinde alır, gün kapanınca uygular; kartta "Marina güncel değerleri uyguladı"
   (günlükte `uygulanan` = `guncel`). Henüz uygulamamış kasa eski anahtarla çalışmaya devam eder (`_ONCEKI`).
6. Mağaza ya da yurt dışı şubesi varsa önce onun kasasında "Şube anahtarı kullanılıyor" yazdığına bakın (o kasa kendi
   anahtarıyla bağlanır, bu kartta görünmez). Bütün kasalar uyguladıktan sonra (en erken ertesi gün; kartta bekleyen kasa yok ve uyarı yok) Uzaktan'daki
   `LAFPOS_CLOUD_SECRET_ONCEKI`'yi ve sitedeki `LAFPOS_SYNC_SECRET_ONCEKI`'yi silin, iki projeyi Redeploy. Uzaktan'da
   unutulursa kart ve zil hatırlatır ("Uzaktan'da önceki anahtar hâlâ tanımlı", bilgi): eski anahtar silinene dek
   geçerlidir.

Sızan bir anahtar `_ONCEKI` olarak tutulmaz: o zaman değer üç yerde birden değişir, kasa gün kapanana dek reddedilir.

**Uyum denetimi** (`src/lib/asilpos/anahtar-uyumu.ts`, `src/server/asilpos/anahtar-uyumu.ts`; testleri
`tests/asilpos-anahtar-uyumu.test.ts`, `tests/asilpos-anahtar-uyumu-db.test.ts`): panel kendi değerinin iki uçta kabul
edildiğini kasanın imzasıyla sınar: Uzaktan'da `GET /api/uzaktan/anahtarlar` (şubesiz sorgu boş liste döner, Redis'e
dokunmaz), sitede `GET /api/pos/orders/version` (veri yok, yalnız işaret). Sınama günde birkaç kez: sabah işinde
(`/api/cron/gunluk`, sonucu yanıtın `anahtar` alanında, iş adımı değil), Ayarlar › AsilPOS (kasa) › **Anahtarları sına**
ile (yalnız yönetici; aynı değerler 15 saniye içinde yeniden sınanmaz; işlem geçmişine yalnız durumlar) ve kasa
bağlantıyı sorunca (aynı değerler için en çok saatte bir, değerler değişince hemen; kasanın raporu değişmese de: yalnız
Uzaktan ya da site değişirse, ör. `_ONCEKI` erken silinirse, uyarı en geç bir saatte çıkar, ertesi sabahı beklemez). 2xx
kabul, 401 anahtar eski, 503 uçta anahtar yok; başka yanıt ve ağ hatası "sınanamadı" (uyarı değil; aynı değerlerin
önceki sorunu kalır, geçici ağ hatası uyarıyı kaldırmaz). 2xx yanıtın `x-laf-anahtar` başlığı panelin anahtarının uçta
şimdiki (`simdiki`) mi önceki (`onceki`, `_ONCEKI`) değer mi olduğunu söyler; başlığı veren uç önceki anahtarı tanır
(kartta "önceki anahtarı da tanır"; başlıksız 2xx "önceki anahtarı tanımıyor (eski sürüm)"; her 2xx ile yenilenir).
Uzaktan'ın açık durum ucu (`GET /api/health`, imzasız) `onceki: true` derse kartta "önceki anahtar tanımlı".

Uyarılar kartın üstündeki **Uzaktan ve site anahtarı** bölümünde ve yöneticinin zilinde (Sistem), değişkenlerin
adlarıyla adım adım:
- Reddeden ya da anahtarı olmayan uç: kasalardan biri güncel değeri uyguladıysa (ya da hiçbir kasa raporu yoksa) kırmızı
  ("Uzaktan'daki anahtar eski": kasa şu an reddediliyor; uçtaki değer panelinkine geçer, eski değer `_ONCEKI`'ye),
  kasalar yalnız bekliyorsa turuncu ("Uzaktan yeni anahtarı kabul etmiyor": gün kapanmadan düzeltilirse hiçbir şey
  durmaz). Turuncuda uç önceki anahtarı tanımıyorsa ya da bilinmiyorsa adım uçtaki değeri **değiştirtmez** (bekleyen
  kasayı hemen keserdi; inceleme 27 Kasım), paneli eski değerine döndürtür: kasa bekleyen değeri 10 dakika içinde bırakır.
- Uç panelin değerini yalnız önceki değer olarak kabul ediyor: turuncu "Panelin Uzaktan anahtarı eski" (uç yeni anahtara
  geçmiş, panel değil): önce panel güncellenir, `_ONCEKI` silinmez (silinirse kasa kesilir).
- Bütün kasalar güncel değerleri uyguladı, Uzaktan'da önceki anahtar hâlâ tanımlı: bilgi "Uzaktan'da önceki anahtar
  hâlâ tanımlı" (silinmeli; eski anahtar silinene dek geçerli).

Sınama geçince uyarı kalkar; panelin değerleri değişince eski sonuç sayılmaz (kasa sorunca yeniden sınanır). Anahtar,
imza ve uçların yanıt gövdesi hiçbir yere yazılmaz (açık durum ucundan yalnız `onceki` alanı); günlükte yalnız
`[asilpos anahtar] tetik=… uzaktan=ok(200)[simdiki] site=red(401)`.

**Şube başına kurulum (çok şube, 27 Kasım 2026):** her şubenin kasası kendi kurulum koduyla kurulur ve kendi anahtarını
alır. Sıra: Şubeler'de şubenin kasa kaynağını AsilPOS yapın (ya da eski kasada bırakıp önce deneyin), kurulum bağlantısı
gönderin, kasa kurulunca günleri Ayarlar › AsilPOS'ta o şubenin bölümünde "Deneme" olarak görünür, geçiş gününü o
bölümden seçin. Kasası eski kasa olan şubenin anahtarlı kasasının günleri saklanır, hiçbir hesaba girmez (yazılmış
Kasa raporu silinene kadar sayılır). Tuzla eski kasada
kalır. Kasa tarafında şubeyi değiştirmek (başka şubeye taşımak) yeni bir kurulum kodu ister: anahtar şubeyi tanıtır.

### Şubenin Uzaktan anahtarı: mağaza ve yurt dışı (21 Aralık 2026)

Her mağaza ve yurt dışı şubesi (`kimlikZorunlu`: ülkesi Türkiye değil ya da iş türü kafe değil) AsilPOS Uzaktan'a **kendi
anahtarıyla** bağlanır; kafeler ortak anahtarı kullanır. Kurulum kodu, kasa açılışı ve 10 dakikalık bağlantı sorusu aynı
kurala bakar (`uzaktanCifti`, `src/lib/asilpos/uzaktan-anahtari.ts`; şube imzadaki kasa anahtarından, ülkesi ve iş türü
kütükten).

- Anahtar panelin ortamında `ASILPOS_CLOUD_SECRET_<ŞUBE>` adıyla durur (ŞUBE büyük harf, yalnız harf ve rakam: `nairobi-1` →
  `ASILPOS_CLOUD_SECRET_NAIROBI1`), Uzaktan projesindekiyle aynı ad ve değer. Kasaya adres (`LAFPOS_CLOUD_URL`) ve
  `ASILPOS_CLOUD_SUBE_SECRET` olarak gider.
- Anahtar tanımlı değilse Uzaktan çifti gitmez (`surum` ve `baglanti` boş); kasa Uzaktan'sız çalışır. 32 karakterden kısa ya
  da başka bir anahtarla aynı değer de tanımlı sayılmaz.
- Konsol › Şubeler ve kasalar satırı, Şube işlemleri, "Bilgisayara kur" ve kasa taşıma pencereleri ve şube hesabının Hesabım
  kartı "Uzaktan için şube anahtarı bekleniyor" der; değişkenin adı "Teknik ayrıntı"da, değeri hiçbir yerde.
- Bu kasa ortak değerlerin uyum raporuna (`asilpos-anahtar-uyumu` › `kasalar`) yazılmaz ve kartta görünmez.
- Tuzla ve Marina'nın kurulum ve bağlantı yanıtı bayt bayt aynıdır; panel kafelere şube anahtarı göndermez.

**Kasa sürümü.** Şube anahtarını panelden almayı kasanın 0.88.0 sürümü getirir; ondan eski kasada aynı değer Yönetim ›
Bağlantı bilgileri › AsilPOS Uzaktan › Şube anahtarı'na elle yazılır (alan eski sürümlerde de var). Eski sürüm bilmediği adı
yok sayar, hiçbir şey yazmaz ve yeniden başlamaz, ama yanıtın özetini `uygulanan` olarak bildirir: anahtarın kullanıldığı
kasanın kendi ekranından görülür. Panel kasanın sürümüne bakmaz, sayı yalnız bu belgede. Kasada Uzaktan adresi yoksa
(anahtarsız kuruldu) bağlantı sorusu onu kendiliğinden açmaz: adres ve şube anahtarı kasada elle yazılır ya da kurulum
yeniden gönderilir.

**Anahtarı ilk kez vermek** (hiçbir adım satışı durdurmaz):

1. Şubeye ayrı bir anahtar üretin (`openssl rand -hex 32`).
2. **Panel:** `ASILPOS_CLOUD_SECRET_<ŞUBE>`'yi ekleyip yeniden yayınlayın. Kasa 0.88.0 ve sonrası anahtarı 10 dakika içinde
   alır, gün kapanınca yazar; daha eski kasada elle yazın (kaydedince kasa birkaç saniye yeniden başlar).
3. **Uzaktan:** anahtar kasadayken Vercel projesine aynı ad ve değeri ekleyip yeniden yayınlayın.
4. En geç 10 dakika sonra kasada "Şube anahtarı kullanılıyor" yazmalı. Ortak anahtar değişecekse bundan sonra değişir
   ("Anahtar değişimi", 6. adım).

**Şube anahtarını değiştirmek.** Panel bu anahtarı 10 dakikada bir dağıtır: panelde eski değer durdukça kasaya elle yazılan
yeni değer gün kapanınca eskisiyle ezilir. Bu yüzden panelin değeri bulutla birlikte, kasaya dokunmadan **önce** değişir.
Sıra (kasa deposunda aynısı: `docs/07-UZAKTAN-ERISIM.md` §7):

1. Yeni bir anahtar üretin (`openssl rand -hex 32`); başka hiçbir anahtarla aynı olmasın.
2. **Uzaktan:** Vercel projesinde `ASILPOS_CLOUD_SECRET_<ŞUBE>`'nin bugünkü değerini `ASILPOS_CLOUD_SECRET_<ŞUBE>_ONCEKI`'ye yazın,
   `ASILPOS_CLOUD_SECRET_<ŞUBE>`'ye yeni değeri yazın, yeniden yayınlayın. Bundan sonra iki değer de geçer.
3. **Panel, hemen ardından:** `ASILPOS_CLOUD_SECRET_<ŞUBE>`'ye aynı yeni değeri yazıp yeniden yayınlayın (`_ONCEKI` panelde
   gerekmez). Buluttan önce değil: günü kapalı kasa yeni değeri 10 dakikada yazar, Uzaktan onu henüz tanımazdı.
4. **Kasa:** 0.88.0 ve sonrası yeni değeri kendisi alır, gün kapanınca yazar (gün kapalıysa hemen). Daha eski kasada yeni
   değeri şimdi elle yazın.
5. `_ONCEKI`'yi aynı gün silmeyin: gün kapanmadan yazı eski değerle de görünür. Bir gün kapandıktan sonra kasanın Denetim
   kaydında bağlantı bilgilerinin güncellendiği yazıyor ve kasa hâlâ "Şube anahtarı kullanılıyor" diyorsa Uzaktan'daki
   `_ONCEKI`'yi silip yeniden yayınlayın.

Testler: `tests/uzaktan-anahtari.test.ts`, `tests/asilpos-kurulum-db.test.ts`, `tests/kasa-baglanti-ozellikler-db.test.ts`,
`tests/kasa-acilis-db.test.ts`.

## Şube profili (8 Aralık 2026)

Şubenin ülkesi, iş türü, para birimi, dili ve açık özellikleri panelde durur ve kasaya **şube profili** olarak gider
(KP-2, KP-3). Sözleşme kasa deposunda: `docs/03-ENTEGRASYON.md` §4i; bu bölüm onun panel payıdır.

**Şubenin alanları** (`branches` sütunları, göç 0127, yalnız ekleme ve varsayılanlı; kayıt `src/lib/sube-tipi.ts`):

| Alan | Değerler | Varsayılan | Not |
| --- | --- | --- | --- |
| ülke (`country`) | `TR`, `KE` | `TR` | İlk satıştan sonra değişmez |
| para birimi (`currency`) | `TRY`, `KES` | `TRY` | Ülkeden gelir, istemciden alınmaz |
| iş türü (`business_type`) | `kafe`, `perakende` | `kafe` | İlk satıştan sonra değişmez |
| sektör (`sector`) | yok, `ev_yasam` (ileride `market`, `giyim`) | yok | Yalnız perakendede; liste kodda, yeni sektör göç istemez |
| dil (`locale`) | `tr`, `en` | ülkenin dili | Kasada cihaz düzeyinde değiştirilebilir |
| sahiplik (`ownership`) | `kendi`, `franchise` | `kendi` | Franchise'ta sahibin adı ve e-postası; kasaya gitmez |
| özellikler (`features`) | tipin kataloğu | tipin önerilenleri | Kafe şubelerinin kayıtlı dizisi değişmez |

Şube sihirbazda açılırken seçilir ([SUBE.md › Şube ekleme](SUBE.md#şube-ekleme)); Tuzla ve Marina göçle TR, TRY, kafe,
tr, kendi oldu. Kenya (KES) şubesi 15 Aralık 2026'dan beri sihirbazla açılır (P9; SUBE.md › Yeni şube: Kenya ve
para birimi kapısı); kasası kurulumda Kenya profilini (KE, KES) alır. Ülkesi TR olmayan ya da perakende şube işletme adı ve fiş başlığı girilmeden açılamaz; kimlik
(`sube.kimlik`) şubeyle aynı işlemde yazılır. Panelde ülke (para birimi) kasa kurulu ya da kullanımdayken, para kaydı,
katalog ya da stok belgesi varken ve siteye bağlı şubede değişmez (SUBE.md › Yeni şube: ülke değişikliği, para birimi ve iş türü kilidi).

**Hangi şubede gider:** profil varsayılan dışındaki şubede ya da profili bir kez değişmiş şubede gönderilir; profili
hiç değişmemiş varsayılan şubede (ülke `TR`, para birimi `TRY`, iş türü `kafe`, dil `tr`) alan hiç yoktur: Tuzla'nın ve
Marina'nın yanıtları bayt bayt aynı kalır (`src/lib/asilpos/profil.ts` `kasaProfili`, `tests/kasa-profili.test.ts`). Kasa "alan yoksa değişiklik yok" der: profili
bir kez değişen şubede (`profile_changed_at`; şube açılırken yazılmaz, düzenleme ülkeyi, iş türünü, sektörü, dili ya da
varsayılan dışında profile giren bir özelliği gerçekten değiştirince aynı işlemde yazılır) profil varsayılana dönse de
açık varsayılan değerlerle gider, yoksa kasa eski profilde kalırdı. Tuzla'nın ve Marina'nın özellik aç-kapası ve aynı
değerle düzenleme damga yazmaz (`tests/sube-tipi-db.test.ts`).

**Taşıyan üç yanıt** (yeni istek yok):

1. Kurulum kodunun yanıtı (`redeemInstallCode`, `src/server/asilpos/kurulum.ts`): üst düzeyde, `site` ve `kip`'in yanında.
2. Yönetim konsolu hesabıyla bağlama (`acilisBagla`, `src/server/asilpos/acilis.ts`): aynı yerde.
3. 10 dakikalık bağlantı sorusu (`GET /api/panel/pos/baglanti`): `ozellikler` ve `kimlik`'in yanında. Bugünkü
   `ozellikler: { garson }` nesnesi aynen kalır.

Nesne: `{ v: 1, ulke, isTuru, sektor?, paraBirimi, yerel, kesir, dil, vergi?, ozellikler }`. `vergi` yalnız kodlu
vergi kullanan ülkede (Kenya: B %16, C %0, A muaf; varsayılan B); `ozellikler` şubede açık kimliklerdir. Profil gün
sonu özetine ve günlük satırına girmez. Kimlik (`kimlik`) profilli şubede kurulum ve bağlama yanıtında da gider.

**Perakende ürünleri** (KP-20): mağaza şubesinin ürünleri panelde ayrı katalogdadır
([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md)); kasaya menü ucundan gider (KP-22: [Mağaza kalemi](#mağaza-kalemi-kp-22-14-aralık-2026);
alanların kasadaki karşılığı o belgenin §7'sinde). Kataloğunda ürün olan şubenin ülkesi, para birimi ve iş türü değişmez.

## Kasa açılışı (28 Kasım 2026)

Sahibin isteği ([planlar/istek-28-kasim.md](planlar/istek-28-kasim.md) › C; tasarım
[planlar/kasa-acilis-ve-asil-yonetici.md](planlar/kasa-acilis-ve-asil-yonetici.md) › P-B2): yeni kurulan kasa deneme
modunda açılır; "Denemeyi bitir, gerçek kullanıma başla" derken **asıl yöneticinin Asil yönetim paneli hesabıyla** girilir, şube
seçilir, kasa şubeye bağlanır ve ilk personelin PIN'leri kasaya iner. Mağaza stoğu açık şubede deneme, stoğu koruyan kasa sürümü
gelmeden bitirilmez; panel bunu Stok özeti'nde ve sayımın onayında yazar. **Kasası kurulu şube kasadan seçilemez**
("Kurulu: değiştirmek için Yönetim konsolu"); kasadan devralma yoktur. Bilgisayar değişecekse önce Yönetim konsolu ›
Şubeler ve kasalar › **Kasayı serbest bırak** (yalnız orada; K-C). Kasaya giden metinler adres
yazmaz, "Yönetim konsolu" der (28 Kasım 2026). Göç yok: yeni veri `integration_state`'te ve imzalı kısa ömürlü
belirteçte durur.

Bu bölüm kasa tarafını yazacak mühendis için tam sözleşmedir. Var olan uçların (`/api/asilpos/kurulum`,
`/api/lafpos/kurulum`, `/api/panel/pos/*`, `/api/pos/gun`) yolu, gövdesi, imzası, yanıt biçimi ve durum kodları
değişmedi (kurulum koduna yalnız isteğe bağlı alanlar eklendi, aşağıda). Gerçek kullanımdaki kasa (Marina) bu uçları
hiç çağırmaz; panelin bu uçları yoksa (404, panelin JSON'u değil) kasa bugünkü gibi açılır.

### Ortak kurallar

- Adres: kasanın bildiği panel kökü (`LAFMALIYET_URL`; yoksa kurulum kodu dosyasındaki `adres`), https (yerelde
  `http://localhost`). Yönlendirme izlenmez.
- İstek `POST`, gövde JSON (`content-type: application/json`, UTF-8), en çok **4096 bayt** (teslim 1024). Yanıt JSON,
  `Cache-Control: no-store`; hiçbir uç çerez yazmaz, oturum açmaz. Oturum kalkanı (proxy) bu yolları kapsamaz.
- Hata gövdesi hep aynı biçim: `{ "ok": false, "error": "<kod>", "mesaj": "<Türkçe cümle>" }` (bazı kodlarda ek alan).
  Kasa ekranda `mesaj`'ı gösterir, kararı durum koduna ve `error`'a göre verir. Bilinmeyen alanlar yok sayılır
  (`devral` gelse de okunmaz).
- **`kasa` alanı** (giriş ve bağla): `{ "kimlik": string, "surum"?: string, "acikAnahtar"?: string }`.
  - `kimlik` zorunlu: 8-64 karakter, `[A-Za-z0-9_-]`. Kasanın kalıcı kimliği (Merkez kurulum kimliği
    `merkez.kimlik.id`, yoksa kasanın bir kez ürettiği kimlik). Eksik ya da bozuksa 400.
  - `surum` isteğe bağlı: 1-40 karakter, `[A-Za-z0-9_.+-]`; biçimi tutmazsa yok sayılır.
  - `acikAnahtar` isteğe bağlı: kasanın **RSA-OAEP açık anahtarı**, SPKI DER, base64 (base64url ve dolgusuz da olur),
    en az 2048 bit (AsilPOS Uzaktan'ın PIN anahtarı, `server/sync/kontrol.ts` › `anahtar().pub`). Gönderilirse ilk
    personelin PIN'leri bununla şifrelenip yanıtta gelir; gönderilmezse ya da okunamazsa `personel` gelmez.
- **İsteğe bağlı imza** (giriş ve bağla): kasa zaten bir şubenin anahtarını taşıyorsa (`LAFMALIYET_SYNC_SECRET`) isteği
  bugünkü imzayla da imzalayabilir (`x-laf-timestamp`, `x-laf-signature: v1=<hex>`; kanonik metin
  `ts\nPOST\n<yol>\n\nsha256(gövde)`, ±300 sn). İmza bir şubenin anahtarıyla tutarsa o şube **"bu kasa"** sayılır
  (kimlik değişmiş olsa da). İmza tutmazsa istek imzasız gibi işlenir (ret değil).
- "Bu kasa" (`buKasa`): şubenin kasa kaydındaki kimlik isteğin `kasa.kimlik`'iyle aynı ya da istek o şubenin
  anahtarıyla imzalı.

### 1. `POST /api/asilpos/acilis/giris`

İstek: `{ "eposta": string, "parola": string, "kod"?: string, "kasa": {…} }`. `kod`: doğrulama uygulamasının 6 haneli
kodu ya da kurtarma kodu (en çok 64 karakter).

Panelin giriş korumaları **aynen** (ortak modül `src/server/auth/giris-korumalari.ts`; panelin girişiyle aynı sayaçlar):
IP başına 15 dakikada 20 deneme (başarılı giriş geri verir), hesap kilidi 5 hatada 15 dakika (kasada bilinen cihaz yok:
her zaman hesabın kilidi), kayıtsız ya da pasif e-postada sahte özet ve aynı söz, kilit işlem geçmişine yazılır,
başarısız yanıt en erken 0,9 saniyede döner. İki adımlı kod ve kurtarma kodu tek yazımda tüketilir (aynı kod ikinci kez
geçmez).

| Durum | Gövde | Anlamı |
| --- | --- | --- |
| 200 | `{ ok: true, kisi: { ad }, belirtec, subeler: [ŞubeSatırı] }` | Giriş geçti |
| 200 | `{ ok: false, ikiAdim: true, error: "iki_adim", mesaj }` | Parola doğru, hesapta iki adımlı açık, `kod` yok: kasa kodu sorar, aynı gövdeyi `kod` ile yeniden gönderir (parola yalnız bellekte) |
| 400 | `error: "gecersiz"` | E-posta, parola ya da `kasa.kimlik` eksik / bozuk; gövde JSON değil ya da 4 KB'tan büyük |
| 401 | `error: "hatali"`, mesaj "E-posta ya da parola hatalı" | Yanlış parola ya da kayıtsız e-posta (ayırt edilmez; iki adımlı söylenmez) |
| 401 | `error: "kod_hatali", ikiAdim: true` | İki adımlı kod ya da kurtarma kodu tutmadı |
| 403 | `error: "asil_yonetici_degil"`, mesaj "Kasayı yalnız asıl yönetici açar" | Parola doğru ama hesap asıl yönetici değil |
| 403 | `error: "iki_adim_kurulmali"` | İki adımlı zorunlu (`ADMIN_2FA_REQUIRED=1`) ama hesapta kurulu değil: önce Asil yönetim paneli › Hesabım |
| 429 | `error: "cok_deneme"` | IP sınırı |
| 429 | `error: "kilitli"` (kod adımında `ikiAdim: true`) | Hesap kilitli; `mesaj` kaç dakika sonra yeniden denenebileceğini söyler |
| 500 | `error: "sunucu"` | Panel yanıt veremedi; yeniden denenir |

`belirtec`: opak metin (imzalı JWT, amaç `kasa-acilis`). **15 dakika** geçerli; kişiye (oturum sürümüyle) ve kasanın
kimliğine bağlıdır: parola değişirse, oturumlar kapatılırsa, hesap pasifleşirse ya da başka kimlikli kasa kullanırsa
geçmez. Oturum çerezinin yerine geçmez. Kasa onu yalnız bellekte tutar; günlüğe, denetim kaydına, `sync_state`'e yazmaz.

`subeler` (Şubeler'deki sırayla): açık, fiziksel ve **hazırlanmış ya da kasa programı AsilPOS** olan şubeler.
"Hazırlanmış": asıl yönetici o şube için Yönetim konsolunda **Bilgisayara kur** demiş ya da şubeyi e-postasıyla eklemiş
(`asilpos.hazirlik:<şube>`). Kasa programı eski kasa olup hazırlanmamış şube listede görünmez (Tuzla'nın eski kasa çekimi
durmasın diye kasa programı eski kasa kalabilir; "Bilgisayara kur" onu kasada seçilebilir yapar).

```json
{ "id": "tuzla", "ad": "Tuzla", "kasa": { "durum": "bos", "sonGun": null }, "buKasa": false, "secilebilir": true }
{ "id": "marina", "ad": "Marina", "kasa": { "durum": "kurulu", "sonGun": "2026-11-27" }, "buKasa": false,
  "secilebilir": false, "neden": "Kurulu: değiştirmek için Yönetim konsolu" }
```

`kasa.durum`: `"kurulu"` ya da `"bos"` (aşağıda "Kurulu sayılmak"); `sonGun`: kurulu şubenin son kabul edilen gün sonu
(YYYY-MM-DD) ya da null. `secilebilir`: boş ya da bu kasa. Seçilemeyen satırda `neden`. Tek seçilebilir şube varsa
kasa liste göstermez, onaylatır. Hiç seçilebilir şube yoksa kasa nedenleriyle listeyi ve "Yönetim konsolundan şube
açın ya da kasayı serbest bırakın" cümlesini gösterir (kasanın metni; adres yazmaz).

İşlem geçmişi: "Kasa açılışı için giriş" (e-posta, kasa kimliği, sürüm) ve asıl olmayan yöneticide "Kasa açılışı
reddedildi". Parola, kod ve belirteç hiçbir yere yazılmaz.

### 2. `POST /api/asilpos/acilis/bagla`

İstek: `{ "belirtec": string, "sube": string, "kasa": {…} }` (`sube`: şube kimliği, `^[a-z][a-z0-9-]{1,23}$`).
Belirteç ve kişi yeniden doğrulanır: etkin, hâlâ asıl yönetici, oturum sürümü aynı, belirteç bu kasanın kimliğiyle.

| Durum | Gövde | Anlamı |
| --- | --- | --- |
| 200 | `{ ok: true, sube: { id, ad }, baglanti: {…}, personel?: [Personel] }` | Bağlandı (ya da bu kasa yineledi) |
| 400 | `error: "gecersiz"` | Gövde, şube kimliği ya da `kasa.kimlik` bozuk |
| 401 | `error: "oturum_doldu"` | Belirteç süresi geçmiş, başka amaçlı, başka kasanın; kişi pasif ya da oturum sürümü değişmiş: girişe dönülür |
| 403 | `error: "asil_yonetici_degil"` | Hesap artık asıl yönetici değil |
| 404 | `error: "sube_yok"` | Böyle şube yok |
| 409 | `error: "sube_kapali"` | Şube kapalı |
| 409 | `error: "sube_fiziksel_degil"` | Online kanal: kasası olmaz |
| 409 | `error: "sube_hazir_degil"` | Kasa programı eski kasa ve şube hazırlanmamış: `mesaj` "… hazırlanmadı: Yönetim konsolu › Şubeler ve kasalar › Bilgisayara kur" |
| 409 | `{ ok: false, error: "zaten_kurulu", mesaj, sube: { id, ad }, kasa: { sonGun } }` | Şubede başka bir kasa kurulu; `mesaj` "… Bilgisayar değişecekse Yönetim konsolu › Şubeler ve kasalar › Kasayı serbest bırak." |
| 429 | `error: "cok_deneme"` | IP başına 15 dakikada 30 istek |
| 500 | `error: "sunucu"` | Yeniden denenir |

- **200 yanıtı kurulum kodunun yanıtıyla aynı biçimdedir**: kasa var olan `readRedeemAnswer` ve `apply` ile işler
  (`server/sync/kurulum-kodu.ts`). `baglanti`: `LAFMALIYET_URL`, `LAFMALIYET_SYNC_SECRET` (şubenin kendi anahtarı) ve
  panelin ortamında tanımlıysa `LAFPOS_CLOUD_URL`, `LAFPOS_CLOUD_SECRET` ve (yalnız site bağı olan şubede)
  `LAFFOGATO_URL`, `LAFFOGATO_SYNC_SECRET` (`kurulumBaglantilari`; Uzaktan anahtarları eski adla; mağaza ve yurt dışı
  şubesinde şubenin kendi anahtarı). Şubenin kullanılabilen anahtarı yoksa burada üretilir, varsa
  aynen verilir (`ensurePosKey`); başka şubenin anahtarı hiçbir zaman verilmez.
- **Kurulu şube her zaman 409 `zaten_kurulu`**: bu uç hiçbir koşulda başka kasanın anahtarını vermez, anahtarı
  döndürmez, kaydı değiştirmez. `devral` alanı yok sayılır. Kasa listeyi yeniler, satır gri kalır.
- **Yinelenebilir**: bu kasa (aynı kimlik ya da şubenin anahtarıyla imza) aynı şubeye yeniden bağlanabilir; anahtar
  aynıdır, işlem geçmişi ve e-posta yinelenmez. Yanıt yolda kaybolursa kasa aynı isteği yeniden gönderir.
- Yazılanlar: kasa kaydı `asilpos.kasa:<şube>` = `{ durum: "kurulu", kimlik, surum, at, by, yol: "acilis" }`; yeni bağda
  işlem geçmişi "Kasa şubeye bağlandı" (şube, kasa kimliği, sürüm) ve asıl yöneticiye e-posta "<şube> kasası yeni bir
  bilgisayara bağlandı" (e-posta kurulu değilse sessiz geçer).

### 3. `POST /api/asilpos/acilis/teslim`

Kasa ilk personeli aldığını onaylar. **Şubenin anahtarıyla imzalı** (bağlanınca aldığı `LAFMALIYET_SYNC_SECRET`;
bugünkü imza); şube imzadan bulunur (`resolvePosCaller`), gövdede şube yok. Gövde boş, `{}` ya da `{ "tamam": true }`.

| Durum | Gövde | Anlamı |
| --- | --- | --- |
| 200 | `{ ok: true, silindi: boolean }` | `silindi: true`: mühürlü PIN'ler silindi; `false`: silinecek bir şey yoktu (yinelenebilir) |
| 400 | `error: "gecersiz"` | Gövde JSON nesnesi değil ya da 1 KB'tan büyük |
| 401 | `error: "unauthorized"` | İmza hiçbir şubenin anahtarıyla tutmadı |
| 429 | `error: "cok_deneme"` | IP başına 15 dakikada 30 istek |
| 503 | `error: "not_configured"` | Hiçbir kasanın anahtarı yok |

Kasa onayı personeli güvenle sakladıktan sonra gönderir; onay gitmezse sonraki açılışta yeniden dener.

### İlk personel

Asıl yönetici şube eklerken (Yönetim konsolu › Şubeler ve kasalar › Yeni şube › "İlk personel (isteğe bağlı)") ya da şube satırındaki **İlk
personeli ayarla** ile üç kişiyi girer: **Patron** (kasada `patron`), **Müdür** (`mudur`), **Barista** (`kasiyer`,
"Kasiyer / Barista"); her biri ad ve PIN. Bölüm isteğe bağlıdır: boşsa kasa bugünkü gibi kendi PIN akışını kullanır.
Kurallar (`src/lib/asilpos/kasa-acilis.ts`, panel ve kasa aynı): PIN 4-6 rakam; üçü birbirinden farklı (kasada PIN
tekil); kasanın deneme dönemindeki örnek PIN'leri (AsilPOS `server/db/seed.ts` › `DEMO_USERS`: 1897, 2468, 1111, 2222,
3333) ve tek rakamın tekrarı (4444, 55555) reddedilir; her rol en çok bir kez; ad en çok 40 karakter.

**Saklama** (göç yok): `integration_state` › `asilpos.ilk-personel:<şube>` = `{ v: 1, muhur, at, by, roller,
gonderildi?, teslim? }`. `muhur`: `[{rol, ad, pin, dil?}]` JSON'u, `src/server/secret-box.ts` ile mühürlü (AES-256-GCM, amaç
`asilpos-ilk-personel`). Düz PIN hiçbir sütunda, işlem geçmişinde (yalnız roller: "İlk personel ayarlandı: Tuzla ·
Patron, Müdür, Barista") ya da forma dönen yanıtta olmaz; ekranda yalnız "İlk personel ayarlı", "kasaya gönderildi" ya
da "teslim edildi" görünür. Yedeğe girmez (`EXCLUDED_STATE_PREFIXES`).

**Taşıma:** kasa `acikAnahtar` gönderirse (bağla ya da kurulum kodu) ve kayıt mühürlüyse yanıta ek alan gelir:

```json
"personel": [
  { "rol": "patron", "ad": "Ayşe Kaya", "pin": "<şifreli>" },
  { "rol": "mudur", "ad": "Mehmet Demir", "pin": "<şifreli>" },
  { "rol": "kasiyer", "ad": "Zeynep Ak", "pin": "<şifreli>" }
]
```

- Sıra patron, mudur, kasiyer; yalnız girilmiş roller gelir (1-3 satır).
- `pin` şifrelemesi: düz PIN'in UTF-8 baytları, kasanın açık anahtarıyla **RSA-OAEP, OAEP özeti SHA-256, MGF1 özeti
  SHA-256, etiket yok**; sonuç standart base64 (dolgulu; 2048 bit anahtarda 344 karakter). OAEP rastgeledir: aynı PIN her
  seferinde başka metin. Kasa AsilPOS Uzaktan'ın PIN'ini çözdüğü gibi çözer: `privateDecrypt({ key: anahtar().priv,
  padding: RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(pin, "base64"))` (`server/sync/kontrol.ts` ›
  `pinCoz`).
- Kasa çözdükten sonra kuralları yeniden denetler, PIN'i hemen özetler (`hashPin`); düz PIN diske, günlüğe, denetim
  kaydına düşmez. Sonra `teslim` ile onaylar.
- `acikAnahtar` göndermeyen (eski) kasaya `personel` gönderilmez; kayıt yerinde kalır.
- **`dil`** (0.140.0, isteğe bağlı): kişiye dil seçildiyse satırda `"dil": "tr" | "en"` de vardır, kasa onu kişinin dili
  yapar. Seçilmediyse ("Şubenin dili") alan **yoktur**; satır eskisiyle aynıdır. Eski kasa alanı yok sayar.
- **Silinme** (ayrı zamanlayıcı yok; kayıt her okunuşta temizlenir): kasa onaylayınca mühür silinir, PIN'siz iz kalır
  (`teslim`). Onay gelmezse ilk gönderimden (`gonderildi`) **24 saat** sonra mühür silinir; hiç gönderilmeyen kayıt
  **30 gün** sonra silinir. 24 saat içinde aynı kasa yinelerse personel yeniden gelir (yanıt yolda kaybolursa PIN'ler
  kaybolmasın).

### Kurulu sayılmak

`kasaDurumu` (`src/lib/asilpos/kasa-durumu.ts`, `src/server/asilpos/kasa-durumu.ts`): önce şubenin **kasa kaydı**
(`integration_state` › `asilpos.kasa:<şube>` = `{ durum: "kurulu" | "bos", kimlik, surum, at, by, yol: "acilis" | "kod"
| "serbest" }`); varsa o geçerli ("boş" kayıtta bekleyen kod varsa "Kurulum bekliyor"). Kayıt yoksa 28 Kasım ölçütü:
kullanılabilen anahtar VE (kullanılmış kurulum kodu ya da son 45 günde kabul edilmiş gün sonu). Kayıtsız Marina (ortamdaki
anahtar, yakın tarihli gün) kurulu çıkar; tek bir eski deneme günü olan Tuzla boş çıkar.

Kaydı yazanlar: bağla (`yol: "acilis"`), kurulum kodu (`yol: "kod"`) ve Kasayı serbest bırak (`durum: "bos"`, `yol:
"serbest"`). Hiçbir arka plan işi ya da göç kayıt ya da anahtar yazmaz.

### Kurulum kodunun eklemeleri

`POST /api/asilpos/kurulum` (ve eski yolu) değişmedi; yalnız isteğe bağlı alanlar eklendi. İstek `{ kod, surum? }` olduğu
gibi; yeni kasa ek olarak üst düzeyde `kimlik` ve `acikAnahtar` gönderebilir (biçimleri yukarıdaki `kasa` alanıyla aynı;
bozuksa yok sayılır). Başarıda şubenin kasa kaydı yazılır (`yol: "kod"`, kimlik ve sürüm varsa onlarla; göndermeyen
eski kasa için de). `acikAnahtar` geldiyse ve ilk personel ayarlıysa 200 yanıtına `personel` girer. Göndermeyen eski
kasanın yanıtı bugünküyle birebir aynıdır (`{ ok, sube, baglanti }`). Kayıt ya da personel yazılamazsa da kasa yanıtını
alır (kod ikinci kez geçmez).

**`site` ve `kip` (1 Aralık 2026, DS-1; yalnız ekleme; docs/planlar/disariya-satis.md §2):** kurulum kodunun ve kasa
açılışının (`bagla`) 200 yanıtına üst düzeyde iki alan girer: `site` (şube siteye bağlı mı: `siteBagli`; Tuzla ve Marina
`true`) ve `kip` (şubenin menü kaynağı, aşağıdaki [Kip](#kip-menünün-kaynağı): `site`, `karma`, `panel`; okunamazsa alan
gitmez, yanıt yine döner: kod bu anda harcanmıştır). Yanıt artık `{ ok, sube, baglanti, site, kip }` (+ varsa `personel`).
Bugünkü kasa yanıttan yalnız `ok`, `sube`, `baglanti` ve `personel`'i okur (kasa `server/sync/kurulum-kodu.ts` ›
`readRedeemAnswer`), yeni alanları yok sayar; iki alan `baglanti`'ye (kasanın ayarlar dosyasının beyaz listesi) girmez.
Kasa payı DS-2'de: sitesiz kurulumda (`site: false`) menüsüz tohum ve kurulumda `panel` kipi. Kod: `kurulumKipi`
(`src/server/asilpos/kurulum.ts`). Test: `tests/kasa-acilis-db.test.ts` (Tuzla `site: true, kip: "site"`; şube
ekleme eylemiyle açılan sitesiz şube `site: false, kip: "panel"`; açılış ve kod aynı), `tests/sitesiz-sube.test.ts`.

### Kasayı serbest bırak

Yönetim konsolu › Şubeler ve kasalar › şube satırı › **Kasayı serbest bırak** (`releaseBranchTill`; Asil yönetim panelinde yok,
K-C): yalnız asıl yönetici, yalnız konsol oturumuyla (`requireAnaAdmin("kasaSerbest")`), yalnız kasası kurulu şubede
(düğme yalnız orada görünür); şubenin adı yazılır ve parolayla onaylanır (`requireStepUp`, "AsilPOS"). Onay cümlesi:
"Bu şubenin kasası Asil yönetim paneli bağlantısını kaybeder; yeni bilgisayar şubeyi kasada seçebilir." Son 7 günde gün sonu gelen
(canlı) şubede pencere kırmızı uyarı gösterir. Tek işlemde:

1. şubenin kasa anahtarı yeniden üretilir: eski kasanın imzası 401 alır, panelle bağlantısını kaybeder;
2. bekleyen kurulum bağlantıları iptal olur;
3. kasa kaydı `{ durum: "bos", yol: "serbest", at, by }` yazılır.

Sonra işlem geçmişi ("Kasa serbest bırakıldı") ve asıl yöneticiye e-posta. Yeni bilgisayar şubeyi kasa açılışında
seçebilir ya da yeni kurulum bağlantısıyla kurulur. Anahtar ortam değişkenindeyse (eski tek kasalı kurulum, Marina;
`src/server/asilpos/branch.ts`) pencere bunu söyler: yeni anahtar panelde saklanır ve ortamdakinin önüne geçer.

### Dosyalar ve testler

Kurallar `src/lib/asilpos/kasa-acilis.ts`, e-postalar `kasa-acilis-mail.ts` (saf, `tests/kasa-acilis.test.ts`); uçlar
`src/server/asilpos/acilis.ts` ve `acilis-route.ts` (üç `route.ts` onu dışa verir), ilk personel
`src/server/asilpos/ilk-personel.ts`, kasa kaydı `src/server/asilpos/kasa-durumu.ts`, belirteç
`src/server/auth/session.ts` (`signKasaAcilis`, `verifyKasaAcilis`), giriş korumaları `src/server/auth/giris-korumalari.ts`.
Gerçek Postgres'te `tests/kasa-acilis-db.test.ts` (`KASA_ACILIS_TEST_DATABASE_URL`): giriş, kilit, iki adımlı, asıl
olmayan yönetici; bağla (belirteç, kapalı ve hazırlanmamış şube, kurulu şube 409 ve anahtar aynı, yineleme, Tuzla boş,
yanıt biçimi); ilk personel (şifreli taşıma, teslim, silinme, yedek dışı); kurulum kodu; serbest bırakma; parola,
belirteç ve PIN hiçbir kayıtta yok; Marina'nın anahtarı değişmez.

## Açılış sırası

Sahibin istediği tek liste; AsilPOS deposunda `docs/03-ENTEGRASYON.md` › "Açılış sırası" aynı adımlardır. Partiler
birleşip yayına çıkmak hiçbir şeyi açmaz: anahtar ve geçiş günü yokken üç sistem bugünkü gibi çalışır.

1. **Anahtarlar** (bu parti yayındayken, en erken): bir anahtar üretin, `openssl rand -base64 48` (en az 32 karakter).
   Vercel'de bu projeye (yalnız Production) `ASILPOS_SYNC_SECRET`; AsilPOS'un `.env`'ine aynı değerle
   `LAFMALIYET_SYNC_SECRET` ve `LAFMALIYET_URL=https://ladmin.laffogato.net`. Sitenin `KARAOKE_SYNC_SECRET`'ından
   **ayrı** olsun: kafedeki makinede sitenin anahtarı durmaz, ikisi ayrı döndürülür; aynıysa panel bağlantıyı açmaz
   (kart nedenini yazar). Sitenin (laffogato) kendi anahtarı **başka bir değerdir**: sitede eski adla durur,
   `LAFPOS_SYNC_SECRET` (panelin `ASILPOS_SYNC_SECRET`'ının eski adıyla aynı ad), değerleri ayrı. Paneli yeniden yayınlayın. Migration'lar (`0040_lafpos_baglantisi`, `0041_kasaya_giren`) zaten
   canlıda.
2. **Deneme gönderimi:** AsilPOS kurulum modundan çıkmışken gerçek bir günü kapatın (eski kasayla paralel olabilir).
   Ayarlar › AsilPOS (kasa)'da gün **Deneme** olarak görünür, yanıt `counted: false`; başka hiçbir ekranda görünmez.
   Retler aynı kartta. Kartın "Ürüne bağlanamayan POS adları" listesinde adlar **Bağla** ile ürüne bağlanır (ya da
   ürün Ürünler › Site menüsü'nde sitenin kalemine bağlanır); kayıtlı günler de hemen güncellenir. Liste öneridir, ön
   koşul değil. Eğitim / kurulum günleri geldiyse kartta silin.
3. **Geçiş günü:** Ayarlar › AsilPOS (kasa) › AsilPOS'a geçiş günü (tercihen ayın 1'i). O günden itibaren Kasa raporunda
   bant çıkar, ürün satışları AsilPOS'tan gelir ve sonraki partilerin okuyucuları AsilPOS'a geçer. Geçiş günü ayın
   ortasındaysa o ayın eski kasa ürün listesi Satışlar'a geçiş gününden önceki günler için yüklenir (1–9 Kasım; yükleme o güne
   kırpar). Geçiş günü yalnız Marina'nın kasasınındır; Tuzla'da hiçbir şey değişmez ("Şubeler").

### Personel bağlantısı: `GET /api/panel/pos/personel` ve `workedStaffRefs` (LM-4b, 24 Kasım 2026)

Sahibin kararı 2 (23 Kasım 2026): "Asil yönetim panelinde zaten hesapları var; doğru hesabı bağladığından emin ol". AsilPOS kullanıcısı
Asil yönetim panelinin **maaş satırına** (`staff.id`, kimliği `s:<id>`; yemek kartı, maaş ve şube orada) yalnız AsilPOS'ta, Yönetim ›
Personel'de iki tarafı gösteren onayla, elle bağlanır; hiçbir şey kendiliğinden bağlanmaz (AsilPOS docs/03-ENTEGRASYON.md
§4.8). Asil yönetim paneli gelen her kimliği kendi satırına göre doğrular. Kurallar `src/lib/asilpos/personel.ts`; testleri
`tests/personel-asilpos.test.ts`, `tests/personel-asilpos-db.test.ts`.

- **Liste:** imzalı `GET /api/panel/pos/personel?sube=marina` (`src/server/asilpos/personel.ts` servePosStaff; eski kasa dönemi
  ucuyla aynı denetim: anahtar 503, imza 401, şube yoksa 400, `sube` AsilPOS'un şubesi değilse 409 `wrong_branch`).
  `Cache-Control: no-store`. `{ version: 1, now, sube, items: [{ ref: "s:12", name, active, account }] }`: şubenin **bu ay
  ya da geçen ay** maaş hesabında (aralıkta) olan satırları; `active` bu ay aralıkta mı (geçen ay biten satır `false`,
  AsilPOS ona bağlamaz); `account` satıra bağlı giriş hesabının görünen adı (`staff.user_id` → `users.name`, LM-4'ün
  Maaşlar › Vardiya / hesap bağlantısı) ya da `null`. Biten satır ile "Devam ettir"in yeni satırı aynı hesaba (ya da aynı
  Vardiya adına) bağlıysa **hesap başına tek öğe** verilir: bu ayın satırı, yoksa en yeni satır (docs/VARDIYA.md).
  Maaş, ek, yemek kartı, e-posta ve ay gitmez; uç hiçbir şey yazmaz. AsilPOS listeyi yalnız bağlantı ekranı isteyince çeker
  ve yalnız bellekte en çok 5 dakika tutar.
- **Gövde:** `workedStaffRefs` (isteğe bağlı): o gün çalışanların kimlikleri, tekil, sayı sırasıyla, en çok 500. AsilPOS
  onu yalnız en az bir kullanıcısı bağlıyken gönderir: alan yoksa günün çalışanları **bilinmiyor**, `[]` "bağlı var, kimse
  çalışmadı". `.optional().catch(undefined)` ile okunur: bozuk liste (ad, `u:` kimliği, 500'den uzun) günü reddetmez,
  yazılmaz. `pos_day_reports.worked_staff` (jsonb, migration `0075_lafpos_personel`): alanı taşıyan gövde yazar, taşımayan
  yeniden gönderim (`bankPos` gibi) kayıtlı listeyi silmez. Sürüm geçmişi gövdeyle birlikte saklar.
- **200 yanıtı:** alan geldiyse `staff: { counted, unknown, otherBranch }` (handlePosDay; receivePosDay'in yanıtı
  değişmez). **Sayılan**: satır AsilPOS'un şubesinde ve günün ayında maaş hesabında. **Başka şube**: satır başka şubede
  (o günler o satıra girmez). **Bilinmeyen**: satır yok (silinmiş) ya da günün ayında aralık dışı (biten satır: "Devam
  ettir"den sonra AsilPOS'taki bağlantı yeni satıra taşınmalı). AsilPOS bilinmeyen ve başka şubenin kimliklerini
  Yönetim › Site ve Asil paneli'nde kendi adıyla gösterir. Sınıf günün sayılıp sayılmamasından bağımsızdır (yanıtın `counted` alanı ayrıca
  söyler); okunamazsa `staff` yazılmaz, yanıt yine 200.
- **Yemek kartının günü ve Maaşlar:** tam zamanlı, yemek kartı işaretli kişide gün Ayarlar'dakidir (26). Şunların hepsi
  tutunca **AsilPOS'ta çalıştığı gün** kullanılır (`asilposWorkedDays`; engine `asilposMealDaysOf`): **ay bitti** (süren ve
  ileri ayda hep 26: başa baş, sabit gider standardı, Genel bakış'ın Personel tutarı ve Maaşlar'ın "Size maliyeti" ay
  başında bugüne kadar gelen günle küçülmesin); kişi AsilPOS'un şubesinde; ayın tamamı AsilPOS dönemi (ayın 1'i geçiş
  gününden önce değil: geçiş ayının eski kasa günlerinde kimin çalıştığı bilinmez, Kasım 2026'da Marina'nın yemek kartı
  330 × 26 kalır); ayın en az bir sayılan AsilPOS günü var ve **her biri** çalışan listesini taşıyor (bir gün listesizse ay
  varsayılanla); kişinin kimliği ayın **en az bir** gününde geçiyor. Gün = ayın gün sonlarından kişinin kimliğinin geçtiği
  gün. Bu gün gerçek gündür: Gelir-gider'in "PERSONEL YEMEK KARTI" satırında maaş gibi gün oranıyla bir daha oranlanmaz
  (hücre notu oranı yalnız varsayılanlılara yazar, AsilPOS'luları adı ve günüyle ayrı). Dışa aktarımın Personel sekmesi ve vergi
  bordrosu (nakit planı dahil) biten ayda aynı günle; süren ve ileri ayda Ayarlar'daki günle.
- **Görünmeyen kişi:** AsilPOS listeyi bir kullanıcı bağlanınca her güne yazar. Ay biliniyor ama kişinin kimliği hiçbir
  günde yoksa (AsilPOS'ta bağlı değil, ortak kasa; ya da "Devam ettir"den önceki satıra bağlı) bu "0 gün" sayılmaz:
  yemek kartı Ayarlar'daki günle kalır (`asilposWorkedUnseen`, engine `asilposUnseenOf`). Yemek kartı işaretliyse Maaşlar ve
  Genel bakış uyarır ("Yemek kartı işaretli kişi AsilPOS'ta görünmüyor"); Maaşlar kişinin altında "AsilPOS'ta bu ay
  görünmüyor" yazar.
- **Maaşlar:** kişinin altında "AsilPOS'ta çalıştığı gün: N" yazar (veri varsa; süren ayda "(bugüne kadar)" ve yemek kartı
  yine 26; yemek kartı işaretsiz kişide ve part-time'da yalnız bilgi: part-time'ın yemek kartı Vardiya'da çağrıldığı
  günle). Biten ayın satırında yemek kartı sütunu "N gün · AsilPOS".
- **KVKK:** ad gitmez; yalnız personel kimliği ve o gün var olup olmadığı (saat yok). Kimlik takma addır (Asil yönetim paneli
  kişiyi bulur): amaç bordro ve yemek kartı; günler yalnız yöneticinin ekranlarında (Maaşlar, Gelir-gider). Adlar yalnız
  Asil yönetim paneli → AsilPOS yönünde, seçicinin listesinde gider.
- **Kişi dilleri** (0.140.0; [DIL.md](DIL.md)): kasadaki kişi panelin personel satırına, satır da bir panel hesabına
  (`staff.user_id`) bağlıysa ve o hesapta dil seçiliyse (`users.locale`), dil **bağlantı sorusunun**
  (`GET /api/panel/pos/baglanti`) yanıtıyla gider; yeni istek ve zamanlayıcı yok:
  `kisiDilleri: { "s:<staff.id>": "tr" | "en" }`, yanıtın son alanı. Yalnız anahtarın şubesinin satırları, en çok 500; ad ve
  e-posta gitmez. Harita boşsa alan **yoktur**, yanıt eskisiyle bayt bayt aynıdır. Kasa elinde dil tutuyorsa soruya
  `kdil=<n>` ekler; o zaman boş `{}` de gider ki seçimini kaldıran kişinin dili kasada da kalksın. `surum`'a ve günlük
  satırına girmez. Kişinin kasadaki kendi seçimi hep önce gelir ve panele gelmez. Kasanın en az sürümü
  `KISI_DILI_KASA_SURUMU`; şubenin kasası daha eskiyse Kullanıcılar'daki dil alanı "AsilPOS bu şubede güncellenince kasada da
  uygulanır." der. Kod `src/server/asilpos/kisi-dilleri.ts`, sözleşme `tests/dil-sabit-db.test.ts` (AsilPOS
  docs/03-ENTEGRASYON.md §4.8 › Kişi dilleri).
- İmza vektörü (`GET /api/panel/pos/personel?sube=marina`, zaman 1760000000, testlerin anahtarı) `tests/asilpos.test.ts`'te;
  AsilPOS `tests/signature.test.ts` aynısını sabitler. İkinci altın gövde `tests/fixtures/asilpos-gun-personel.golden.json`
  AsilPOS'un `tests/fixtures/lafmaliyet-gun-personel.golden.json`'ının bayt bayt kopyasıdır (ilki + yalnız `workedStaffRefs`).

Anahtar yokken altı uç da `503` döner; panelin geri kalanı ve Kasa raporu eskisi gibi çalışır.

## Kasanın menü ucu (30 Kasım 2026)

**Neden.** Sahibin kararı (29 Kasım 2026): "Kasa menüyü her zaman panelden alsın." Tasarım
[planlar/kasa-menu-panelden.md](planlar/kasa-menu-panelden.md) (§3 uç, §5.1 kip, §11.1 P2). Bu bölüm o işin paneldeki
ikinci adımıdır: uç, menü işareti ve kip. Varsayılan kip `site`tir; yönetici Şube ayarları › AsilPOS › "Menünün
kaynağı"ndan değiştirir (P3 `karma`, P6 `panel`: [Kasanın geçiş raporu](#kasanın-geçiş-raporu-30-kasım-2026)).
`site` kipindeki kasa bu uca istek atmaz, ürünü ve fiyatı bugünkü yoldan alır.

### İstek

```
GET /api/panel/pos/menu?sube=marina
x-laf-timestamp: 1796461203
x-laf-signature: v1=<hex>
If-None-Match: "41.1796436000"
```

- **İmza** öteki kasa uçlarıyla aynı (şubenin kendi kasa anahtarı; yol ve sıralı sorgu imzada, ±5 dakika). **Şube
  anahtardan tanınır**; sorgudaki `sube` yalnız denetimdir.
- **Sorgu:** `sube` (isteğe bağlı), `after` (yalnız `complete: false` yanıtının `nextAfter`'ı), `uygulanan` ve `kip`
  (kasanın son uyguladığı işaret ve kip). Başka alan 400.
- Makine ucudur: oturumla açılmaz, `Cache-Control: no-store`. Yalnız `GET`; uç kasaya hiçbir şey yazdırmaz.

### Yanıt (200)

```json
{
  "version": 1,
  "now": "2026-12-05T09:00:03.000Z",
  "sube": "marina",
  "kaynak": "karma",
  "isaret": "41.1796436000",
  "nextPriceAt": "2026-12-06T02:00:00.000Z",
  "complete": true,
  "imageBase": "https://laffogato.net/",
  "categories": [
    { "key": "espresso", "name": "Espresso", "sort": 2, "siteKey": "espresso" },
    { "key": "pc-14", "name": "Etkinlik", "sort": 40 }
  ],
  "items": [
    { "id": "184", "rev": 12, "name": "Fıstıklı Latte", "category": "espresso", "kdv": 10, "priceMinor": 19500,
      "priceMinorL": 21500, "onMenu": true, "sort": 40, "image": null, "siteMenuId": "mnu-0123",
      "updatedAt": "2026-12-05T08:59:41.000Z" },
    { "id": "207", "rev": 3, "name": "Karaoke saati", "category": "pc-14", "kdv": 20, "priceMinor": 45000,
      "priceMinorL": 0, "onMenu": true, "sort": 5, "image": null, "siteMenuId": null, "service": true,
      "updatedAt": "2026-12-02T11:20:00.000Z" }
  ]
}
```

| Alan | Anlamı |
| --- | --- |
| `kaynak` | Şubenin kipi: `site`, `karma`, `panel`. **`site`'de `items` ve `categories` boştur**: kasa hiçbir ürünü yazmaz, kaldırmaz; yalnız kipi öğrenir |
| `isaret` | Menünün işareti `"<n>.<p>"`; `ETag` aynı değerin tırnaklı hâlidir |
| `nextPriceAt` | Şubenin sıradaki fiyat anı (yoksa `null`). O an gelince hiçbir şey yazılmaz; kasa o anda bir kez çeker. Kip `panel` iken ana şubenin sitede planlanan fiyatının anı da ([Ana şubenin planı](#ana-şubenin-planı-28-aralık-2026)) |
| `complete`, `nextAfter` | Liste tam mı. Sayfalama yok: tek yanıt. Emniyet sınırı 2.000 kalem; aşan şubede `complete: false` ve `nextAfter` (son kalemin kimliği) gelir, kasa `?after=<nextAfter>` ile sürdürür ve liste tamamlanmadan hiçbir ürünü kaldırmaz |
| `imageBase`, `items[].image` | Görselin kökü ve adresi (0.61.0): kök sitenin kökü (`LAFFOGATO_URL`, `https://laffogato.net/`); `image` panelde elle verilen görsel (`sale_items.image_url`), yoksa siteye bağlı kalemde sitenin son listesinin kopyasındaki görsel, yoksa `null`; her adres kökte (src/lib/menu/urun-gorseli.ts). Kasa (AsilPOS 0.37.0) `image`'ı yalnız `imageBase` doluyken okur. Görsel deposu (R2) gelince yükleme eklenir |
| `categories[]` | `key`, `name`, `sort`. Siteye bağlı kalemin kategorisi sitenin kategorisidir (`siteKey`; sitenin son listesinin kopyasından), öbür kalemde panelin kategorisi (`pc-<kimlik>`) |
| `items[].id`, `rev` | Panelin satış kalemi kimliği (metin; bir daha verilmez) ve sürümü: kasaya giden bir alanı değişince artar |
| `kdv` | Yüzde, tam sayı; kalemde boşsa 10 |
| `priceMinor`, `priceMinorL` | Bu şubede **şu an** geçerli fiyat, kuruş, KDV dahil (şube fiyatı satırı, yoksa taban; `src/lib/prices/branch.ts` › `branchPriceAt`; Türk lirası olmayan şubede taban yok, aşağıda; kip `panel` iken taban ana şubenin anı gelmiş planıyla); L 0 = tek boy |
| `onMenu` | Bu şubenin menüsünde mi (kalıcı; Tükendi değil). `false`: kaldırıldı; satır listede kalır |
| `sort` | Şubedeki sıra; boşsa bağlı kalemde sitedeki sıra, o da yoksa 0 |
| `siteMenuId` | laffogato.net kalemi; yoksa `null` |
| `service` | Hizmet ürünü; yalnız doğruysa gelir |

Kalemler **kimlik sırasıyla** gelir (sıra `sort` alanındadır; `after` bir kimliktir, liste değişse de kalem atlanmaz).
Listeye yalnız şubeye üye kalemler girer (`sale_item_branches`); bağlı olmayan var olan ürünler hiçbir şubeye üye
değildir. **Para birimi Türk lirası olmayan kafe şubesi** (Kenya kafesi; P9, 15 Aralık 2026): kalemin tabanı Türk
lirasıdır, o şubenin kasasına şilin diye gitmez. Listeye yalnız şubenin şu an yürürlükte kendi fiyatı olan kalem girer;
L'si kendi fiyatı olmayan (tabanı izleyen) kalem tek boy (`priceMinorL` 0) gider, kendi fiyatı olmayan kalem hiç gitmez
(`no_branch_price`; beklenen durum, günlüğe düşmez; `src/lib/menu/sale-items.ts` › `branchMenu`
`ownPricesOnly`). Ürünler ve Fiyatlar o şubede henüz kapalı olduğu için (P10) bugün Kenya kafesinin listesi boş gelir;
Tuzla'nın ve Marina'nın yanıtı aynı. **Bilerek gitmeyenler:** maliyet, reçete, kâr (maliyet ayrı uçta), Tükendi, kasanın kendi alanları (istasyon,
kısa ad, renk, gizli), kişi adları.

### Mağaza kalemi (KP-22, 14 Aralık 2026)

İş türü **perakende** olan şubede (mağaza) menünün içeriği yalnız şubenin perakende kataloğundan gelir
([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md)); kafenin satış kalemi karışmaz. Kafe şubesinde (Tuzla, Marina) hiçbir şey
değişmez: yanıt bayt bayt aynı, menü sorusu perakende tablolarını okumaz. Zarf, işaret, kip, 304, hız sınırı ve kendini
onarma kafedekiyle aynıdır; menü kipi seviyesi artmaz. Yeni sitesiz şube `panel` kipiyle açıldığı için mağazanın kasası
menüyü buradan alır.

```json
{ "id": "r184", "rev": 3, "name": "Duvet Cover Set", "category": "rk-3a40b74602bc96f1", "kdv": 16, "priceMinor": 199000,
  "priceMinorL": 0, "onMenu": true, "sort": 0, "image": null, "siteMenuId": null, "updatedAt": "2026-12-14T09:00:00.000Z",
  "barcode": "8680000000013", "sku": "MC-DCS-BEJ-200", "grup": "MC-DCS",
  "nitelikler": [{ "name": "Colour", "value": "Beige" }, { "name": "Size", "value": "200x220" }],
  "birim": "takim", "taxCode": "B", "listPriceMinor": 284000, "azEsigi": 10 }
```

| Alan | Katalogdan |
| --- | --- |
| `id` | `r<ürün kimliği>`: kafenin rakamlı kimliklerinden ayrı ad alanı (kasanın kimlik kuralına uyar, çakışmaz) |
| `rev`, `updatedAt` | Ürünün sürümü (her yazımda 1 artar) ve son yazım anı |
| `name` | Ürünün adı (kasanın sınırı 120 harf) |
| `category` | Kategori yolunun kararlı özeti `rk-<16 hane>`; kategorinin `name`'i yolun kendisi ("Bedroom > Bed Linen"; 60 harfi aşanın baştaki seviyeleri "…" olur). Kategorisiz ürün tek bir kategoride: `rk-0`, "Other" (İngilizce şubede) ya da "Diğer" |
| `kdv`, `taxCode` | Ürünün oranı; boşsa mağazanın KDV'si (şube ayarı `magaza.kdv`), o da seçilmemişse ülkenin varsayılanı ([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §7.1; sahibin kararı, 14 Aralık 2026). **Kenya:** B %16, C %0, A muaf %0, seçilmemişse B; `taxCode` kodun kendisi. **Türkiye:** `kdv` 20, 10, 1 ya da 0, `taxCode` **gitmez**; mağaza oran seçmemişken kendi oranı olmayan ürün gönderilmez (günlükte `kdv_yok`), oran tahmin edilmez. Kodu ülkenin listesinde olmayan ürün gönderilmez (günlükte `vergi_kodu`) |
| `priceMinor` | Satış fiyatı, alt birimde, KDV dahil. **Fiyatı 0 olan ürün gönderilmez** (kasa sıfır fiyatlı kalemi atlar); günlüğe `[asilpos menu] sube=… kasaya gitmeyen mağaza ürünü` düşer |
| `priceMinorL` | Hep 0 (mağazada boy yok) |
| `onMenu` | Satışta ve arşivde değil. Arşivlenen ya da satış dışına alınan ürün `false` ile iner (kasa ürünü silmez, satıştan kaldırır); arşivden dönen yeniden `true` |
| `sort`, `image`, `siteMenuId` | 0, `null`, `null` |
| `barcode`, `sku`, `grup`, `nitelikler`, `birim`, `listPriceMinor` | Barkod, stok kodu, grup kodu, ad ve değer çiftleri, satış birimi kodu, liste fiyatı. **Yalnız doluyken yazılır** (boşsa anahtar yok) |
| `azEsigi` | İsteğe bağlı, 0–9999 tam sayı (yalnız ekleme): ürünün kendi stok eşiği, yoksa mağazanın seçtiği eşik. Miktar sıfırdan büyük ve eşikten küçük ya da eşitse ürün az kalandır; **0** ise hiç az kalan sayılmaz. **Alan yoksa** ne üründe ne mağazada eşik seçilmiştir: panel o ürünü 3 ile sayar (kasanın `STOK_ESIK_VARSAYILAN`'ıyla aynı sayı). Kafe kaleminde hiç gitmez. Alanı bilmeyen kasa yok sayar |
| `raf` | İsteğe bağlı metin, en çok 120 harf (yalnız ekleme): ürünün son bilinen yeri, olduğu gibi yazılacak hâliyle: `Raf 3 · Arka depo: R1, R4` (Mağaza'nın rafları yer adı olmadan, sonra depolar; [PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §9.4). Yalnız adlar: miktar, tarih ve çevrilecek söz yok. 120 harfe sığmazsa sondan raf düşer ve sonuna `…` gelir; ilk raf hep kalır. Panelde yer yazılınca (düzeltme, notların taşınması, bölümler arası taşıma) işaret aynı işlemde oynar. **Alan yoksa** yer bilinmiyordur: kasa eskisini siler. Kafe kaleminde hiç gitmez. Alanı bilmeyen kasa yok sayar |

- **Gitmeyenler:** alış maliyeti (okuma onu seçmez bile), KRA alanları (menşe ülke, ambalaj ve miktar birimi,
  sınıflandırma kodu; eTIMS dalgası), kişi adları.
- **Sayfa:** emniyet sınırı aynı (2.000 kalem): 3.500 ürünlük mağaza iki yanıtta iner (kasa en çok 5 sayfa çeker).
  Mağazada `nextAfter` kalem kimliğinin sayı kısmıdır (`r2000` → `"2000"`): kurulu kasa yalnız rakamlı `nextAfter`'ı
  izler. Uç `?after=2000`'i de `?after=r2000`'i de kabul eder. `r` biçimli `after` kafe şubesinde bugünkü gibi 400; bu denetim yanlış şube (409) ve hız sınırından (429) önce yapılır,
  şubenin hız hakkını tüketmez ve içeriği okumaz (yalnız şubenin iş türü okunur).
- **İşaret:** kataloğa yazan her yol aynı işlemde şubenin sayacını artırır (`touchBranchMenu`): ürün ekleme, düzenleme,
  arşivleme ve arşivden alma, toplu işlem (fiyat, indirim, vergi ve sınıflandırma kodu), içe aktarmanın uygulanması ve geri
  alınması, mağazanın KDV seçimi. Yazım olmayan yol (değişiklik yok, ürün zaten arşivde, toplu işlemde hepsi atlandı, aynı
  KDV seçimi) işareti oynatmaz. Kafe şubelerinin sayacı bunların hiçbirinde oynamaz.
  **Ürünün stok eşiği** (ürününki, toplu, içe aktarma ve geri alması, mağazanınki) da işareti oynatır ama kalemin `rev`'ini ve
  `updatedAt`'ini değiştirmez: kasa `azEsigi`'ni `rev` aynıyken de karşılaştırır.
  **Ürünün yeri** (`raf`) da öyle, `rev` ve `updatedAt` aynı kalır. İşaret olay başına bir kez oynar: raf notlu ya da bölümlü bir sayım
  kasada uygulanınca, deponun ya da bölümün adı değişince, arşive girip çıkınca (bunlar yazımın işleminden ve yanıttan sonra, kasanın
  bildirimi beklemesin ve ondan hata almasın diye; kaçarsa metin sonraki menü değişikliğiyle iner) ve mağazada stok ya da iç depolar
  açılıp kapanınca (yazımla aynı işlemde). Okutma, notsuz sayım, mal kabul, çıkış ve transfer oynatmaz.
- **Türkiye mağazasının yazarkasası:** ÖKC'de kullanılan her KDV oranı için bir departman tanımlı olmalı (özellikle %1);
  bu kasa tarafında kurulur, panel yalnız `kdv`'yi gönderir.
- **Eski kasa:** yeni alanları okumaz (kimlik, ad, fiyat, KDV, kategori ve `onMenu` ile ürünü yine yazar). Alanların kasada
  ürüne yazılması (barkod, stok kodu, grup, nitelikler, satış birimi, liste fiyatı; KRA ürün koduna dokunmadan) kasa
  deposunun KP-22 payıdır.
- Dosyalar: `src/lib/perakende/kasa-menu.ts` (saf eşleme), `src/server/perakende/kasa-menu.ts` (okuma; menü çekirdeği
  yalnız mağaza şubesinde çağırır). Testler: `tests/perakende-kasa-menu.test.ts` ve `tests/perakende-kasa-menu-db.test.ts`
  (kafe dalının sorgu günlüğü, `r` biçimli `after`'ın 409 ve 429'dan önce reddi, yazım yolları, 3.500 ürünün iki sayfası,
  Türkiye mağazasında `kdv_yok`, mağazanın KDV seçimi ve yetkisi), `tests/perakende-vergi.test.ts` (oran tablosu).

### Koşullu istek, işaret ve kendini onarma

- **İşaret** `"<n>.<p>"`: `n` şubenin yazım sayacı (`integration_state` › `pos_menu:<şube>`), `p` şubenin geçmiş son
  fiyat anı (saniye; hiç yoksa 0). Yazım olmadan gelen fiyat anı da işareti değiştirir. `If-None-Match` tutuyorsa 304,
  gövde yok. Kip `panel` iken ana şubenin henüz tabana işlenmemiş planının anı da `p`'ye girer; plan işlenince `p` geri
  düşer, aynı işlemde `n` arttığı için eski bir işaret geri gelmez.
- **Sayacı kim artırır** (`src/server/menu/sale-items.ts` › `touchBranchMenu`; hep yazımla **aynı işlemde**): satış fiyatı
  yazımı (`recordPriceChange`: her fiyat yazımı buradan geçer), satış kalemini değiştiren eşitleme (`syncSaleItems`: ad,
  kategori, site bağı, boylar, şube üyeliği, arşiv; **yalnız gerçekten değişen kalemde**), ürün silme, panelin
  kategorisinin adı, sırası ve silinmesi (`touchCategoryMenus`: o kategorideki kalemlerin şubeleri), kip yazımı, mağaza
  şubesinde perakende kataloğunun her yazımı ([Mağaza kalemi](#mağaza-kalemi-kp-22-14-aralık-2026)) ve kip `panel` iken
  ana şubenin planını değiştiren her yazım (`anaPlanIsaretle`; [Ana şubenin planı](#ana-şubenin-planı-28-aralık-2026)).
  Kalemin `rev`'i kalemin kendi alanı değişince aynı yerde artar (`touchSaleItems`): var olan kaleme boy eklenmesi (M'nin
  yanına L, ikinci yuvanın bağlanması) da böyledir; yalnız yeni açılan kalem `rev` 1 ile doğar, kategori adı `rev`'i
  artırmaz. Kalemi değiştirmeyen eşitleme (her reçete kaydı eşitler) kalemin hiçbir sütununu yazmaz: `updatedAt` da aynı
  kalır, koşullu istek 304 döner. Satış kalemi tablolarına ya da kategorilere yazan yeni bir dosya çıkarsa
  `tests/kasa-menu-ucu.test.ts` düşer.
- **Kilit sırası:** işareti oynatan panel yazımı işleminin başında, hiçbir satıra dokunmadan önce menü kilidini alır
  (`lockMenu`: toplu değişiklik, sitenin çekmesi, bağlama ve siteye giden yazım zaten alıyordu; bağsız ürünün fiyatı,
  reçete kaydı, ürün silme ve kategoriler de alır). Fiyat yazımı ürün satırını, satış kalemini ve şubelerin sayaç
  satırlarını kilitler; kilit olmasa tek ürünlü yazımla çok ürünlü yazım bu satırları ters sırada isteyip kilitlenebilirdi
  (Postgres birini düşürür, kullanıcı P-304 uyarısını görürdü). Yeni ürün
  (`createProduct`) de kilidi alır: yeni satır şubenin menüsüne girer ya da var olan kaleme katılır.
- **Kendini onarma:** her istekte içeriğin özeti (kip, kategoriler, bütün kalemler) saklananla karşılaştırılır. Sayaç ve
  fiyat anı aynıyken özet farklıysa bir yazım yolu işareti unutmuştur: sayaç o anda artar, günlüğe
  `[asilpos menu] sube=… içerik işaret oynamadan değişmiş` uyarısı düşer. Yazım saklanan özeti boşaltır, fiyat anı geçince
  özet yenilenir: ikisi uyarı değildir. Sayaç içerikten önce okunur: yanıtın içeriği taşıdığı işaretten eski olamaz.
- **Hız sınırı:** şube başına dakikada 12 istek (sunucu örneği başına sayılır); fazlası 429. İmzası tutmayan istek sayılmaz.
- **Günlük:** `[asilpos menu] anahtar=<şube> kaynak=… isaret=… durum=200|304 kalem=… uygulanan=… kip=…`.

### İşaretin taşıyıcıları (P4, 2 Aralık 2026)

Kasa işaretin değiştiğini en geç 10 dakikalık bağlantı sorusundan öğrenir (tasarım §3.5 C). Daha hızlı öğrensin diye panel,
işareti oynatan yazımdan sonra iki yere haber verir (tasarım §3.5 A ve B, §6.1):

| | Hedef | İstek | Anahtar | Ne zaman gider |
| --- | --- | --- | --- | --- |
| A | Site | `POST {LAFFOGATO_URL}/api/panel/menu/mark` gövde `{"branch":"marina"}` | `KARAOKE_SYNC_SECRET` (menü ucunun imzası) | Site anahtarı tanımlı ve şube siteye bağlıysa (`siteBagli`: Tuzla, Marina) |
| B | AsilPOS Uzaktan | `POST {ASILPOS_CLOUD_URL}/api/uzaktan/menu-isareti` gövde `{"sube":"marina","isaret":"41.1796436000"}` | `ASILPOS_UZAKTAN_PANEL_SECRET` | Anahtar en az 32 karakter ve kasaların ortak anahtarından (`ASILPOS_CLOUD_SECRET`) farklıysa; değilse **B kapalı, hiçbir istek gitmez** |

- **İmza** iki hedefte de panelin site imzasıdır (`src/lib/karaoke/signature.ts`; kanonik metin zaman, yöntem, yol, sıralı
  sorgu, gövdenin SHA-256'sı; `x-laf-timestamp`, `x-laf-signature: v1=…`). Site bunu `signedBy` ile, Uzaktan `verifyPush`
  ile doğrular (kasa `api/_menu-isareti.ts`; Vercel'in `?yol=` yeniden yazımından önceki asıl yol imzalanır). Uzaktan kasanın
  anahtarıyla gelen isteği 403, anahtarı yoksa 503 `not_configured` der; site panel anahtarı yoksa 503, kasanın anahtarına 403.
  Online kanal, kapalı şube ve bilinmeyen şube için hiçbir şey gitmez. Uzaktan'ın kökü `ASILPOS_CLOUD_URL`'nin https kökeni
  (eski adı da okunur), yoksa `lafpos.laffogato.net` (Merkez adresiyle aynı kural, `uzaktanKoku`).
- **Yanıttan sonra:** `touchBranchMenu` sayacı yazımın işleminde artırır ve `menuIsaretiniTasi`'yı çağırır; o yalnız Next
  `after` ile iş kurar (`src/server/asilpos/menu-isareti-tasiyici.ts`). Yazım hiçbir şey beklemez; hiçbir hedef hatası yazıma
  ulaşmaz. İstek kapsamı dışında (betik) hiçbir şey yapılmaz. Tur şubenin o anki işaretini veritabanından okur (işlenmiş değer).
- **Birleştirme ve sınır** (sunucu örneği ve şube başına): ilk tur 1 sn bekler (aynı yazımın dokunuşları birleşir), iki tur
  arası en az 10 sn; tur sürerken gelen yazım bir sonraki turu ister ve o tur o anki işareti gönderir, art arda değişikliğin
  sonuncusu da taşınır. Hedefe başarıyla gitmiş işaret yeniden gönderilmez; başarısız hedef sonraki turda yeniden denenir.
  Tuzla ve Marina'nın sınırı ve durumu ayrıdır. Kasa zaten işaret başına bir kez ve en sık 60 sn'de bir çeker.
- **Bekleme:** her yazımın `after`'ı yalnız kendi dokunuşunu taşıyan turu bekler (tur başına bir söz), döngünün bütününü değil;
  en çok 15 sn (`TASIYICI_BEKLEME_SINIRI_MS`), sonra bırakır (tur sürer). Uzun bir art arda kayıt serisinde de hiçbir çağrı
  rotanın 30/60 sn sınırına uzamaz; döngü sonraki turu bekleyen yazımın çağrısında sürer.
- **İşlemden sonra:** `after` içinde koşan işlem (sitenin çekmesi `syncSiteMenu`: ping, sayfa, Ayarlar, cron) dokunuştan sonra
  da sürebilir; iç içe `after` hemen başladığından tur işlenmemiş işareti okuyabilirdi. Bu işlem `isaretleriIslemdenSonraTasi`
  ile sarılıdır: içindeki dokunuşlar biriktirilir, işlem bitince bir kez kurulur.
- **Hata:** her istek en çok 5 sn bekler, yönlendirme izlenmez. 4xx, 5xx, zaman aşımı ve ağ hatası yutulur; tur günlüğe **tek
  satır** yazar: `[asilpos menu-isareti] sube=marina isaret=41.1796436000 site=200 uzaktan=503` (`-`: gönderilmedi;
  `zaman_asimi`, `ag_hatasi`; başarısızsa uyarı düzeyi). Anahtar, adres ve gövde yazılmaz. İşaret okunamazsa
  `… isaret=? hata=<hatanın türü>`.
- **Uç geç gelirse:** eski site (ucu yok) 404, eski Uzaktan 404 ya da 503 der; yutulur, kasa bağlantı sorusundan öğrenir.
- **Anahtar (sahip girer):** Vercel'de **Asil yönetim panelinin** ve **AsilPOS Uzaktan'ın** projelerine
  **aynı değerle** `ASILPOS_UZAKTAN_PANEL_SECRET` (en az 32 karakter, ör. `openssl rand -base64 48`; hiçbir kasa anahtarıyla
  aynı olamaz). "Sensitive" işaretlenmez (sahibin kuralı: kendi sunucumuza taşınabilsin). Ekledikten sonra iki proje yeniden
  yayınlanır. Değer kasaya gitmez (kurulum ve bağlantı yanıtı taşımaz). Değişimde Uzaktan'a önce eski değer
  `ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI` olarak eklenir, sonra iki projede yeni değer yazılır. Anahtar yokken A ve C sürer.
- **Geri alma:** kod geri alınır (göç yok); kasa işareti bağlantı sorusundan (≤ 10 dk) öğrenmeye döner. Yalnız B'yi kapatmak
  için panelde anahtar silinir.
- Testler: `tests/menu-isareti-tasiyici.test.ts` (imza iki ucun doğrulayıcısıyla ve paylaşılan vektörlerle; anahtar yok ya da
  kısa → Uzaktan'a istek yok; sitesiz şube → siteye istek yok; 500, 404, 503, zaman aşımı → hata yok, tek satır, sır yok;
  birleştirme ve 10 sn sınırı; uzun seride her çağrı yalnız kendi turunu bekler; askıda turda çağrı sınırda bırakır; işlemin
  içindeki dokunuşlar işlem bitince kurulur; işaret değişmediyse istek yok; Tuzla ve Marina ayrı; anahtar bağlantı yanıtında yok).

### Hata kodları

| Durum | Gövde | Ne zaman | Kasa ne yapar |
| --- | --- | --- | --- |
| 304 | — | İşaret aynı | Hiçbir şey |
| 400 | `{"error":"invalid","field"}` | Bozuk `after` (mağaza olmayan şubede `r` biçimli `after` da; 409 ve 429'dan önce), bilinmeyen sorgu | Yeniden denemez |
| 401 | `{"error":"unauthorized"}` | İmza yok, yanlış, 5 dakikadan eski | Var olan anahtar uyarısı |
| 409 | `{"error":"wrong_branch","sube","expected"}` | Sorgudaki şube anahtarın şubesi değil | Uygulamaz |
| 429 | `{"error":"rate_limited"}` + `Retry-After: 60` | Şube başına dakikada 12'den çok istek | Süre kadar bekler |
| 503 | `{"error":"not_configured"}` | Kasa anahtarı yok | Son listeyle sürer |
| 500 | `{"error":"server_error"}` | Beklenmeyen hata | Son listeyle sürer |
| 404 (JSON'suz) | — | Eski panel ya da panel geri alındı | Son listeyle sürer; **kipi değiştirmez** |

### Kip (menünün kaynağı)

Şubenin ayarı: `branch_settings` › grup `pos.menu`, alan `kaynak` (`src/lib/branch-settings/groups.ts` ›
`POS_MENU_GROUP`): `site` (varsayılan; satırı olmayan şube), `karma`, `panel`. "Diğer şubeyle aynı" yoktur.

- **Seçim (30 Kasım 2026, tasarım P3 ve P6):** Şube ayarları › AsilPOS bağlantısının altında **"Menünün kaynağı"** kartı
  (kasası AsilPOS olan ya da kurulumu yapılmış şubede). Yalnız yönetici; düğmeler "Geçiş dönemine al", "Menüyü tamamen
  panelden al", "Menüyü yine siteden al" (onay penceresiyle; iç adları `karma`, `panel`, `site`, TERİM-1 öncesi "Karma'ya al", "Panel'e al", "Siteye geri al"). **site ↔ karma** serbest; **panel** yalnız kasanın raporu şartıyla
  ([Kasanın geçiş raporu](#kasanın-geçiş-raporu-30-kasım-2026)). Sitesi olmayan şubede **karma** kapalı (geçiş dönemi
  yok); **panel** yalnız şubenin kasası kurulu değilken açık ve **rapor şartsız** (DS-1, 1 Aralık 2026; aşağıda "Sitesiz
  şube"). `karma`'nın metni: "Kasa, panelden
  eklenen ürünleri de alır; sitedeki ürünler eskisi gibi siteden gelir. Kasa bunu güncel sürümdeyse ve gün kapalıyken
  uygular." Eylem `setMenuKaynagi` (`src/server/actions/menu-kaynagi.ts`): önce menü kilidi, sonra tek yazım işlevi
  (`src/server/asilpos/menu.ts` › `writeMenuKaynagi`: kip ve **yalnız o şubenin** işareti aynı işlemde), İşlem geçmişine
  "Menünün kaynağı · Marina: laffogato.net (bugünkü gibi) → laffogato.net ve Asil yönetim paneli (geçiş dönemi)"
  şubesiyle. Aynı kip yeniden seçilirse hiçbir şey yazılmaz. Kipi yalnız bu eylem ve şube ekleme (yeni sitesiz şube
  `panel` ile doğar, `yeniSubeKipiniYaz`; DS-1) yazar; başka hiçbir eylem ve uç yazmaz (`tests/kasa-menu-ucu.test.ts`
  kaynağı tarar). **Varsayılan `site` kalır:** P3 birleşince hiçbir şubenin kipi
  kendiliğinden değişmez; kip yönetici seçene dek `site`.
- **`karma`'da kasaya ne gider:** şubenin menüsüne üye her kalem menü ucunun yanıtında (yanıtın biçimi aynı); kasa
  (K2) yalnız `siteMenuId`'si boş kalemleri uygular. Bağsız kalemin şubesi ürün kartından ya da Yeni ürün'den seçilir
  ([SUBE.md](SUBE.md) › Hangi şubede satılacak). `karma` şubesinin menüsündeki bağsız ürün siteye bağlanmaz (kasada
  ikizi açılırdı; bağlama çekirdeği `karmaMemberBranches` ile reddeder, tasarım §4.2 madde 4). Şube `panel`'e alınsa da
  engel, kasa `panel`'e geçtiğini bildirene dek sürer (menü ucunun sorgusundaki `kip`, `pos_menu_kasa:<şube>`): kasa
  "Panele geç"e basılana dek `karma`da kalır ve siteyi tam eşitler (`src/server/menu/sale-items.ts` ›
  `KASA_SITEYI_DE_ESITLER`).
- **Sitesiz şube (DS-1, 1 Aralık 2026; docs/planlar/disariya-satis.md §2, kasa-menu-panelden.md §10):** Yönetim
  konsolu › Şube ekle ile açılan sitesiz fiziksel şube (`site` özelliği yalnız göçle açılır, `NEW_BRANCH_FEATURES`) kipi
  **`panel`** ile doğar: şube satırıyla aynı işlemde, tek yazım işlevinden (`yeniSubeKipiniYaz` › `writeMenuKaynagi`);
  İşlem geçmişine "Menünün kaynağı · <şube>: Asil yönetim paneli (yeni şube; …)". Var olan sitesiz şube **kasası kurulu
  değilse** (`kasaDurumu` `kurulu` değil: kasada ürün yok) Şube ayarları'ndan "Menüyü tamamen panelden al" ile raporsuz `panel`'e alınır
  (`panelRaporsuz`; İşlem geçmişinde "(kasası kurulu değil; kasanın raporu gerekmez)"). Kasası kurulu sitesiz şube
  reddedilir (`MENU_KAYNAGI_PANEL_SITESIZ`): bugünkü kasa L'Affogato tohumuyla doğduğu için ürünleri kasadadır; onun yolu
  DS-2 ve DS-3. Siteli şubede (Tuzla, Marina) kasa durumu okunmaz, kural bugünkü gibi. **Bugünkü kasa** `panel`'i
  kendiliğinden uygulamaz (yalnız `karma`dan "Panele geç"le): sitesiz şubenin kasası güncel sürüme (DS-2) dek bugünkü
  gibi çalışır. Sitesiz şubenin kartında site sözü geçmez; geçiş raporu bölümü rapor yoksa çizilmez. Kasası kurulu
  sitesiz şubede `karma`'nın kapalılık nedeni kısa ("Bu şubede geçiş dönemi yok.", `MENU_KAYNAGI_SITESIZ_KURULU`): o
  şubede `panel` de kapalı, kart yapılamayan yolu göstermez.
- Kasa kipi iki yerden öğrenir: bağlantı sorusunun yanıtındaki `menu.kaynak` (10 dakikada bir) ve bu ucun `kaynak` alanı.
  Alanın ya da ucun olmaması kipi değiştirmez. Kurulumda da öğrenir (kurulum yanıtının `kip` alanı, DS-1; kasa payı DS-2).
- **Kasanın raporu:** sorgudaki `uygulanan` (son uyguladığı işaret) ve `kip` katı desenle okunur ve yanıttan sonra
  `integration_state` › `pos_menu_kasa:<şube>` = `{ uygulanan, kip, verilen?, at }` olarak yazılır; bozuk değer yazılmaz,
  istek yine yanıtlanır. Şube ayarları › "Menünün kaynağı"nda "Kasada şu an geçerli olan" satırı buradan (P6).
  `verilen` bu yanıtla kasaya verilen listenin işaretidir (200'ün son sayfası ya da 304; 2 Ocak 2027): `uygulanan` bir adım
  geriden gelir (kasa onu istekte söyler, aldığı listeyi yanıttan sonra uygular, işaret değişmedikçe yeniden sormaz), bu
  yüzden listeyi almış kasa "henüz almadı" görünürdü. "Kasa güncel mi" ikisinden biriyle: `kasaListesiGuncel`.

### Sitenin kopyasının aynası (GEÇ-Marina-b ve c, 2 Aralık 2026)

**Neden.** Bağlı kalemin (laffogato.net'te de olan) şube fiyatı ve adı sitenindir (tasarım §2.2, §2.4); kasa `panel`
kipinde onları menü ucundan alır. Ayna yalnız göç 0106'da kopyalanmıştı: Marina'nın şube fiyatı menü ucunda tabana
(Tuzla'nın fiyatı) düşüyor, kasanın "Panele geçişi dene" raporu bunu fiyat farkı sayıp engelliyordu
([Kasanın geçiş raporu](#kasanın-geçiş-raporu-30-kasım-2026)); sitenin kopyasında değişen kategori, sıra ve ad da işareti
oynatmıyordu. Artık sitenin her çekmesinde (`src/server/site-menu/sync.ts` › `applySiteList`, menü kilidi altında, aynı
işlemde):

- **Şube fiyatı** (`mirrorSiteBranchPrices`, saf kural `src/lib/menu/site-aynasi.ts` › `planSiteFiyatAynasi`): sitenin
  `branchPrices` satırları bağlı kalemin `sale_item_branch_prices` satırlarına `source = 'site'` ile yazılır. Yalnız
  değişen satır: yeni satır eklenir, değeri değişen güncellenir, aynı değer yazılmaz. Sitenin listesi tamdır (satır
  eklenir, silinmez; yalnız anı gelmemiş satır iptal edilir): listede artık olmayan sitenin satırı iptal edilmiştir ve
  anı geçmiş olsa da silinir (iptalden sonra anı geçen satır aynada kalsaydı Marina'ya sitenin vermediği fiyatı verirdi).
  **Boş liste koruması** (`aynaSilebilir`, bütün yollarda aynı kural): kapsamın satırı hiç yoksa hiçbir şey silinmez
  (tam çekmede liste boşsa; şube fiyatı yazımının yanıtında ve kalemin bağlanmasında kopyada o kalemin hiç satırı yoksa):
  sitenin veritabanı ya da kopya boş veya yanlış olabilir (ör. boş liste kopyayı boşalttıktan sonra yeniden bağlanan kalem
  aynasını, geçmiş anlarıyla, kaybederdi). Tek istisna panelin kendi iptali: sitenin kabul
  ettiği iptalin satırı, kalemin başka satırı kalmasa da silinir (yoksa iptal edilen fiyat satılırdı). **Panelin satırı (`source = 'panel'`) hiçbir yolda ezilmez ve silinmez** (Fiyatlar ›
  Geçmiş onu okur; yürürlüktekiler geçmişte kalır). Aynı anda panel satırı varsa (kalem bağsızken yazılmış; bağlı
  kalemde menü ucu okumaz) sitenin satırı bir milisaniye sonrasına yazılır (`AYNA_YAN_AN_MS`; birincil anahtar
  (kalem, şube, an) iki satıra izin vermez): bağlı kalemin okuyucusu (`loadBranchMenu`) yalnız sitenin satırlarını okuduğu
  için sitenin o andaki fiyatı geçerli olur ve kasanın geçiş raporunda fiyat farkı kalmaz. Kasaya yalnız o anki fiyat
  gider, fiyat anı saniyeye yuvarlanır: bir milisaniye görünmez. Bağ kalkarsa okuyucu iki satırı da okur; o anda
  sitenin satırı bir milisaniye sonra geldiği için bağlıyken satılan fiyat geçerli kalır. Yan an da doluysa sitenin satırı atlanır. Yalnız `site` özelliği açık, ana şube
  dışındaki şubeler: Tuzla bağlı kalemde tabandır, satır almaz (planı aşağıda); sitesiz şubeye hiçbir şey yazılmaz. Değişen kalemin
  yalnız üyesi olduğu değişen şubesinin satırı (`rev`) ve işareti oynar: Marina'nın fiyatı Tuzla'nın işaretini oynatmaz.
  Eski site (`branchPrices` göndermeyen) aynaya dokunmaz. Şube fiyatı yazımının yanıtı (`replaceBranchRows`) da yalnız o
  kalemin o şubesini aynalar. Kalem siteye bağlanınca (`syncSaleItems`: Bağla, Panelde aç ve bağla, Sitede de satılsın)
  kopyadaki satırları aynı işlemde aynalanır (`mirrorBoundItemPrices`; bağlama akışında çekme kalem bağlanmadan önce
  koşar, beklenirse kasa sonraki çekmeye dek tabanı satardı).
- **Site saati** (`advanceSiteClock`): panelin siteye yazımının yanıtı (kalem yazımı, ad yazımı, şube fiyatı yazımı)
  site saatini (`lastSiteNow`) ilerletir; kalem ve ad yazımında kalemin zamanı da saklanır (`pushed`). Yazımdan önce
  alınmış liste uygulanmaz: aynadan yeni şube fiyatı satırını silmez, yeni adı eskisine döndürmez. Şube fiyatında saat
  yanıtın satırlarının en yeni `createdAt`'idir (yanıt okunamadıysa ilerlemez). Kalan dar pencereler (belgelendi,
  düzeltilmedi): iptalin yanıtında yeni satır olmadığı için saat ilerlemeyebilir; şube fiyatı satırının kalem damgası
  gibi kendi zamanı yok, site listenin zamanını satırları okuduktan sonra alırsa yazımdan hemen önce okunmuş liste
  yazımdan sonraki bir zaman taşıyabilir. İkisinde de liste yazımın satırını bir çekme boyunca geri alabilir (sonraki
  çekme düzeltir; `site` kipinde kasa etkilenmez).
- **Ad** (`mirrorSiteNames`): sitenin adı bağlı kalemin `sale_items.name`'ine (kasada görünen ad); aynı ad yazılmaz, boş ad
  yok sayılır. Değişince kalemin `rev`'i ve şubelerinin işareti (`touchSaleItems`).
- **Kategori ve sıra** (`touchSiteCopy`, saf fark `siteKopyaFarki`): önceki kopyayla karşılaştırılır. Kalemin sitedeki
  kategorisi ya da sırası değiştiyse `rev` ve şubelerinin işareti; yalnız kategori adı ya da sitenin kategorilerinin adı
  ve sırası değiştiyse yalnız şubelerin işareti (`rev` aynı, panelin kategorisi gibi). Kalemin sitede silinmesi bağı
  kaldırır ve eşitleme işaretler (bugünkü yol). Kalem yazımının yanıtı (`replaceSnapshotItem`) da aynı karşılaştırmayı yapar.
  Uygulanmayan liste (`syncSiteMenu`: arada daha yeni liste ya da panel yazımı uygulanmış) sitenin kategorilerini
  yazmaz (yalnız yetenek bayrakları): işaretsiz yazılsaydı sonraki çekme farkı göremezdi; sonraki uygulanan çekme yazar
  ve işaretler.
- Değişmeyen çekim hiçbir şey yazmaz ve işareti oynatmaz; oynayınca işaret çekme işlendikten sonra siteye ve Uzaktan'a
  taşınır (P4, `isaretleriIslemdenSonraTasi`). Göç yok; kip değişmez (iki şube de `site`). `site` kipinde kasa menü ucunu
  çağırmadığı için canlı kasada hiçbir şey değişmez; ayna `karma` ve `panel` kipinin girdisidir. Gelir-gider, maliyet ve
  "Eski fiyattan satılanlar" bu tabloyu okumaz (kopya `integration_state` › `menu_site_branch_prices` olduğu gibi kalır).
- Testler: `tests/site-aynasi.test.ts` (saf kurallar; ayna yazılınca kasanın raporundaki fiyat farkı engelinin kalktığı
  `panelKipiEngeli` ile) ve `tests/site-aynasi-db.test.ts` (gerçek Postgres'te çekmenin kendisiyle).

### Ana şubenin planı (28 Aralık 2026)

**Neden.** Tuzla'nın fiyatı kalemin tabanıdır. İleri tarihli Tuzla fiyatı sitede durur; anı gelince site onu tabana bir kez
işler (`appliedAt`), panel yeni tabanı ancak sonraki çekmede öğrenir. Fiyatını siteden alan kasada (`site`, `karma`) sorun
yok: site her kasaya o anki fiyatı kendisi verir. Menüsü yalnız panelden gelen kasa ise anı önceden bilmiyor, site ya da
ping gecikirse eski fiyatı satıyordu. Tuzla'yı izleyen Marina da öyleydi.

**Kural** (saf: `src/lib/menu/ana-sube-plani.ts`). Yalnız kipi `panel` olan, Türk lirasıyla satan kafe şubesinde, siteye bağlı
kalemde. Satırlar sitenin son kopyasından **okuma anında** hesaba girer, `sale_item_branch_prices`'a aynalanmaz: aynadaki satır
işlenmiş olduğunu bilmez, sonra yazılan "Hemen" fiyatının üstüne çıkardı.

- **Canlı satır:** kopyada Tuzla'nın `appliedAt`'i olmayan, fiyatı dolu satırı; kopyanın `home` bayrağı açıksa (site
  `writes.homeBranchPrice` duyuruyor). Eski sitede bayrak yoktur, plan kasaya gitmez.
- **Taban** `t` anında: panelin tabanı, anı gelmiş canlı satırlar eskiden yeniye işlenmiş hâliyle. L yalnız satırın L'si doluysa
  değişir. Şubenin fiyatı bu taban ve şubenin kendi satırlarıyla `branchPriceAt`'tir: sabitlenmiş şube planı görmez, L'si tabanı
  izleyen şubenin yalnız L'si değişir, planı örten kendi fiyatı bitince yeni tabana döner.
- **An:** canlı satırın, şubenin fiyatını gerçekten değiştirdiği anı. Yanıttaki fiyat, işaretin `p`'si ve `nextPriceAt` aynı
  hesaptan gelir (`anaPlanDurumu`; `readMenuDurumu` kipi, sayacı, anları ve planı tek sorguda okur). An gelince panelde
  hiçbir şey yazılmaz, siteye de gidilmez.

**`appliedAt` kopyada** sitenin damgasından fazlasını söyler: "bu satırın fiyatı panelin tabanında". Bu yüzden:

| Yazan | Tuzla satırına ne olur |
| --- | --- |
| Çekme (`applySiteList`) | Sitenin hâli tabanla birlikte yazılır. Listedeki taban işlenmiş satırı içermiyorsa satır açık saklanır (site kalemleri satırlardan önce okumuş): kalem, satır başladığından beri yazılmamış ve böyle satırlar sırayla işlenince başka fiyat çıkıyorsa. Damganın kalemin `updatedAt`'inden önce mi sonra mı olduğuna bakılmaz; panelin kendi yazımından önce okunmuş kalemin satırları kopyadaki hâliyle kalır |
| Şube fiyatı yazımının, iptalinin, 409'un yanıtı (`replaceBranchRows`) | Kopyadaki satırın durumu korunur, yanıt "işlendi" dese de: yanıt taban getirmez. Yeni yazılan satır açık saklanır |
| Kabul edilen fiyat yazımı ("Hemen", toplu değişiklik, ürün kartı; `applyPushed`) | Kalemin anı gelmiş satırları kapanır (`anaPlanKapat`; an sitenin yanıtındaki `updatedAt`): yazılan fiyat planın üstündedir. Yanıt okunamadıysa öbür boy önce planın fiyatına iner. Tükendi satır kapatmaz |

**Sayaç** (`anaPlanIsaretle`, kopyayla aynı işlemde): kalemin şubede bugün ve ileride sattığı (`cizgiMetni`: fiyat, geçen an,
sıradaki her an ve fiyatı) değiştiyse artar. Planı değiştirmeyen çekme, Tuzla'nın planının etkilemediği şube (sabit fiyat, kalemi
satmayan şube) ve `panel` dışındaki kip hiç artırmaz. Kalemin `rev`'i artmaz.

**Yayının ilk dakikaları.** Dağıtım hiçbir şey yazmaz: bayrak eski kopyada yoktur, yanıt bayt bayt aynıdır. İlk çekme bayrağı
koyar; bekleyen plan varsa `panel` kipindeki şubenin işareti bir kez oynar (anı gelmemişse fiyat aynı, `nextPriceAt` dolu).
Kasada güncelleme gerekmez: alanlar aynı.

**Kalanlar** (bilerek yapılmadı): panele hiç ulaşılamazsa kasa anı bilir ama yeni fiyatı alamaz (liste yalnız o anki fiyatı
taşır); sitenin, anı gelmiş ama işlenmemiş satır varken gelen taban yazımını nasıl sıraladığı sitenin kodunda denetlenmedi
(sözleşme: sonra yazılan kazanır; tersi olursa sonraki çekme kasayı sitenin fiyatına getirir).

Bağ kalkınca ya da site kalemi silinince plan panelde kalır: [SUBE.md](SUBE.md) › "Bağ kalkınca sitenin planı". Testler:
`tests/ana-sube-plani.test.ts` (saf) ve `tests/ana-sube-plani-db.test.ts` (gerçek Postgres'te, eylemler ve uçlarla).

### Sürüm uyumu ve geri alma

- **Yeni panel, kurulu kasa:** kasa bu ucu çağırmaz, bağlantı yanıtındaki `menu`'yü okumaz. Hiçbir şey değişmez.
- **Geri alma:** kod geri alınır (göç yok; `branch_settings` ve `integration_state` satırları zararsız durur). Uç 404
  dönerse kasa son listeyle sürer ve kipini değiştirmez. Aynanın yazdığı `source = 'site'` satırları geri almada
  zararsız durur (bağlı kalemde menü ucu yalnız onları okur; site kipinde hiçbir kasa okumaz).

### Dosyalar ve testler

`src/lib/menu/pos-menu.ts` (saf: kip, işaret, sorgu, içerik, sayfa), `src/server/asilpos/menu.ts` (çekirdek),
`src/app/api/panel/pos/menu/route.ts` (uç), `src/server/menu/sale-items.ts` (işaret ve okuyucu),
`src/lib/menu/isaret-tasiyici.ts` ve `src/server/asilpos/menu-isareti-tasiyici.ts` (işaretin taşıyıcıları, P4),
`src/lib/perakende/kasa-menu.ts` ve `src/server/perakende/kasa-menu.ts` (mağaza kalemi, KP-22). Testler:
`tests/kasa-menu-ucu.test.ts` (saf ve kaynaktan) ve `tests/kasa-menu-ucu-db.test.ts` (gerçek Postgres'te uçların
kendisiyle: imza, 304, 409, 400, 429, kip değişince işaret, içerik, fiyat anı, kendini onarma, yazım yolları, kalemi
değiştirmeyen eşitlemenin 304'ü, var olan kaleme boy eklenince `rev`, kategori, sayfalama, bağlantı yanıtı, kasanın
raporu, maliyet ucunda `id`); mağaza kalemi `tests/perakende-kasa-menu.test.ts` ve `tests/perakende-kasa-menu-db.test.ts`.

## Menü sayfası

2 Ocak 2027. `/panel/menu` (Menü › Şube menüleri): bir kafenin kasasına giden menü, kasadaki gibi. Yetki ve kapsam Ürünler
sayfasıyla aynı (`isletme`); fiyat yazımı hedef şubelerin her biri için ayrıca `kapsamYazimKapisi`'ndan geçer. Mağazada ve
yabancı para birimli şubede ekran kapalı (`TIPLI_EKRANLAR`, `EKRAN_PARA`).

- **Şube:** sekmeler kasası olan açık kafeler. Üstte şube seçiliyse o, "Tümü"de ilk kafe. Sekme `?sube=` bağlantısıdır:
  şube seçici onu her sayfadaki gibi seçime çevirir ([SUBE.md](SUBE.md) › Seçici).
- **Liste** menü ucunun okuduğu yerden (`loadPosMenu`, `planliIcerik`): kasaya ne gidiyorsa o, kategori sırasıyla. Menüde
  olmayanlar (`onMenu: false`) en altta, kapalı bölümde. Satırı silindiği için arşivlenen kalem artık "listeye giremeyen"
  sayılmaz (günlüğe de düşmez); ürün satırı eksik kalem nedeniyle yazılır.
- **Fiyat** Uzaktan'ın çekirdeğiyle (`subeFiyatiYaz`; kural kopyalanmadı, yalnız sözleri `FiyatKanali` ile değişir), "Hemen".
  "Yalnız Tuzla": Tuzla'nın siteli ürününde fiyatı izleyen şube önce bugünkü fiyatında sabitlenir. "İki şubede de": önce
  bütün şubelerin özeti ve engeli denetlenir, ana şube yazılır, sonra fiyatı hâlâ farklı olan şube; yarıda kalırsa hata
  hangisinin yazıldığını söyler. Ekranda görülen fiyat bu arada değiştiyse hiçbir şey yazılmaz; site beklenirken başkasının
  değiştirdiği öbür şube de yazılmaz. Planlı fiyat burada görünür, Fiyatlar › Şube fiyatı'nda değişir. Bugünkünün yarısından
  çok değişen fiyat ikinci bir basış ister (`buyukDegisim`; Uzaktan'ın eşiği). Yalnız panelde olan ürünün fiyatı şubenin
  satırına yazılır (Uzaktan gibi): ürün kartındaki satış fiyatı değişmez, sonradan değişirse bu şubeye geçmez.
- **Menüden kaldır / Geri koy** ürün kartının eylemleriyle: her şubede `setProductMenuRemoved`, yalnız bu şubede
  `setProductCustomerMenu` (siteli) ya da `setProductBranch` (yalnız panelde). Her şubeden kaldırılmış ürün geri konunca
  basılan şubede ayrıca kapalıysa orada da açılır. Öbür şube ana şubenin fiyatını izliyorsa "Yalnız Tuzla" kaldırması kapalıdır,
  nedeni yazar (`yalnizKaldirEngeli`).
- **Durum satırı:** liste kasaya son hâliyle verildi mi (`kasaListesiGuncel`; "Kasa listeyi aldı", kasanın uyguladığını ya da
  siteli ürünün siteden geldiğini söylemez) ve son alış anı; kipin cümlesi ve "Menünün
  kaynağı" bağlantısı (rapordaki engel sayısıyla). Kasada açılmış ürünler (`kasadaVarSayisi`) ve sitede olup panelde kartı
  olmayan ürünler sayısıyla yazılır: kasada satılırlar ama listede yoktur.

**Hangi değişiklik kasaya hangi yoldan gider** (kip `karma`; iki kafenin bugünkü kipi):

| Değişiklik | Yol |
| --- | --- |
| Siteli ürünün fiyatı (Tuzla: taban; Marina: şube fiyatı) | önce site; kasa sitenin sürüm sinyaliyle imzalı menüden |
| Yalnız panelde olan ürünün fiyatı | panelin şube fiyatı satırı; kasa bu listeden |
| Menüden kaldır / geri koy | siteli: önce site (`archived`, `listed`), kasa siteden · yalnız panelde: kasa bu listeden |
| Yeni ürün | şubesi seçiliyse bu listeden; "Müşteri menüsünde de göster" ise siteden |
| Siteli ürünün paneldeki adı, kategorisi ve elle verilen görseli | **gitmez**: kasa `karma`'da siteli ürünün adını, kategorisini ve görselini siteden alır. Sayfa bunları düzenletmez |

**AsilPOS Uzaktan'da ne zaman görünür:** yeni, kaldırılan ve geri konan ürün kasa değişikliği alıp buluta ittikten sonra (gün
açıkken birkaç dakika; kasa kapalıysa kasa alana kadar görünmez). Fiyat daha önce: Uzaktan › Menü paneli açılışta ve dakikada bir
okur, yeni fiyatı "Kasaya geçiyor" diye gösterir.

Kip `site` iken yalnız panelde olan ürün kasaya gitmez (satırda yazar, fiyatı çekirdek reddeder); `panel` iken hepsi bu
listeden gider.

Dosyalar: `src/app/panel/menu/`, `src/lib/menu/menu-sayfasi.ts` (biçim ve sözler), `src/server/menu/menu-sayfasi.ts` (okuma),
`src/server/menu/menu-fiyati.ts` (şube sırası ve ön denetim), `src/server/actions/menu-sayfasi.ts` (eylem). Testler:
`tests/menu-sayfasi.test.ts` (çizim ve sözler), `tests/menu-sayfasi-db.test.ts` (gerçek Postgres'te, sahte siteyle).

## Uzaktan'ın fiyat ucu (P7-a)

3 Aralık 2026. Sahibin isteği: AsilPOS Uzaktan › Menü'de de fiyat değişsin; panelde değişince orada, orada değişince
panelde. Fiyatın tek yazanı paneldir: Uzaktan'ın bulutu telefondan girilen fiyatı bu uca yazar, panel bugünkü yazım
yollarından geçirir (gerekirse önce siteye), kasa fiyatı bugünkü yollarla alır (menü işareti, fiyat anı sayacı, gün
açılışı). Tasarım `docs/planlar/k5-p7-tasarim.md`; Uzaktan'ın ekranı kasa deposunda K5. Çekirdek
`src/server/asilpos/uzaktan-fiyat.ts`, saf kurallar `src/lib/asilpos/uzaktan-fiyat.ts`, uç
`src/app/api/asilpos/uzaktan/menu/route.ts`.

### İstek

`POST /api/asilpos/uzaktan/menu`, JSON, gövde en çok 4 KB. İmza panelin her yerdeki kuralı (`x-laf-timestamp`,
`x-laf-signature: v1=<hex>`, 300 sn); anahtar menü işaretinin ters yönüyle aynı: **`ASILPOS_UZAKTAN_PANEL_SECRET`**
(değişimde `_ONCEKI` de kabul edilir). Anahtar kasaya hiç gitmez; bir kasanın (ortak ya da şube) anahtarıyla imzalı istek
403 alır, gövde okunmaz. Uzaktan panelin adresini kendi projesinde bilir (`ASILPOS_PANEL_URL`, varsayılan canlı adres).

Ortak alanlar: `{ "v": 1, "op": "oku" | "fiyat" | "iptal", "branch": "marina", "actor": { "email", "name", "role" } }`.
`actor.role` Uzaktan'daki rol (`sahip` ya da `yonetici`; "yalnız görür" yazamaz); `actor.email` panelde **etkin bir
yönetici** olmalı (panel her istekte yeniden denetler, Uzaktan'a güvenmez). Şube açık ve fiziksel olmalı.

- **`oku`** (isteğe bağlı `item: { id } | { siteMenuId }` ile tek kalem): şubenin kalemleri. Her kalemde `id` (panelin
  satış kalemi), `siteMenuId`, `ad`, `kaynak` (`site` | `panel`), `tekBoy`, `fiyat { priceMinor, priceMinorL }` (şu an
  geçerli, kuruş), `kendi` (şubenin kendi fiyatı mı, yoksa tabanı mı izliyor), `bekleyen` (anı gelmemiş satırlar:
  `effectiveFrom`, fiyatlar, `kim`), `surum` (kalemin şubedeki fiyat durumunun 12 haneli özeti), `can` (`true` ya da
  neden), `zamanli` (`true` ya da neden). Yanıtta ayrıca `isaret` (şubenin menü işareti), `kasa` (kasanın son bildirdiği
  `uygulanan`, `kip`, `at`; yoksa null), `home`, `yarin0500` ve `yarin0500Etiket` ("Yarın 05:00 (4 Ara)", gece 05:00'ten
  önce "Bugün 05:00 (3 Ara)"), `takipci` (bu panelin bildiği değerler, `["sabitle", "birlikte"]`; PR-P1'den önceki
  panelde yok: Uzaktan Tuzla'nın iki seçenekli penceresini yalnız bu alan varken gösterir) ve `iptal: true` (bu panel
  bekleyen satırın iptalini bilir; dalga 2'den önceki panelde yok: Uzaktan iptal düğmesini yalnız bu alan varken
  gösterir). Tuzla'da siteli kalemin `bekleyen`'i sitenin anı gelmemiş Tuzla satırlarıdır (site `writes.homeBranchPrice`
  duyurduysa; anı geçmiş ya da sitenin tabana işlediği satır sayılmaz). Site duyurduysa Tuzla'nın siteli kaleminde
  `anaZamanli: true` da gelir: **`zamanli` yine nedeni taşır** (eski Uzaktan "satır M'yi de taşır" ve "bekleyen fiyat
  Hemen'in yerine geçer" notlarını göstermez; zamanlı pencereyi açmasın), dalga 2 Uzaktan'ı zamanlı seçimi bu alanla
  açar. Maliyet, reçete ve kişisel veri gitmez.
- **`fiyat`**: `requestId` (uuid), `item`, `set { priceMinor?, priceMinorL? }` (verilmeyen boy değişmez),
  `effectiveFrom` (null ya da yok = **Hemen**; doluysa saat dilimli ISO, en çok 5 dakika geçmiş, en çok 90 gün ileri),
  `surum` (okumadaki), `takipci` (`"sabitle"` | `"birlikte"`; eski `tabanOnay`; aşağıda › Öteki şubeler). Yanıt:
  `degisti`, `mesaj`, `onceki`, `sonraki`, `effectiveFrom`, `hemen`, `siteyeYazildi`, `sabitlenen` (`[{ id, ad }]`:
  bugünkü fiyatında sabitlenen şubeler; yoksa boş), `isaret`, güncel `item`.
- **`iptal`** (Uzaktan dalga 2, 6 Aralık 2026): `requestId`, `item`, `effectiveFrom` (bekleyen satırın anı, zorunlu),
  `surum` (okumadaki). Anı gelmemiş satır geri alınır: siteli kalemde önce sitede (`cancelBranchPrice`, Fiyatlar › Şube
  fiyatı'nın iptali; Tuzla dahil), sitesizde panelin satırı menü kilidi altında (`cancelPanelBranchPrice`, özet yeniden
  denetlenir). Satır yoksa ya da yürürlüğe girdiyse 409 `stale` ve güncel `item`. Tuzla'nın satırı tabanı izleyen başka
  şubenin o andaki fiyatını da değiştirecekse (`homeFollowers`, satırın anında) iptal onu da değiştirir: **yalnız sahip**
  (yönetici 403 `not_owner` + `subeler`, hiçbir şey silinmez). Ana şube dışında (Marina) siteli kalemin satırı iptal
  edilince şube bir boyda tabanı izlemeye dönüyorsa ve o aralıkta (satırın anından şubenin bir sonraki kendi satırına
  dek) Tuzla'nın bekleyen satırı tabanı değiştirecekse iptal Tuzla'nın bekleyen fiyatını o şubeye geçirir: yine **yalnız
  sahip** (403 `not_owner` + o şube). Yanıt: `iptal: true`, `mesaj` ("Tuzla · Latte: 7 Aralık
  05:00'ten bekleyen 135 ₺ iptal edildi"), `effectiveFrom`, `isaret`, güncel `item`. İşlem geçmişinde "Uzaktan'dan fiyat
  iptali". İstek kimliği yazımdaki gibi (aynı kimlik saklı yanıtı alır; özeti yazımınkinden ayrı). Eski panel `op:
  "iptal"`'i 400 `invalid` (`field: "op"`) ile reddeder.

### Yazım yolu

| Kalem | Şube | Yol | Geçerlilik |
| --- | --- | --- | --- |
| Sitesiz (panel kalemi) | kasası menüyü panelden alan şube (kip `karma` ya da `panel`) | panelin şube fiyatı satırı (`writePanelBranchPrice`, menü kilidi altında, özet yeniden denetlenir) | Hemen ya da bir andan |
| Siteli | ana şube dışı (Marina) | önce sitenin şube fiyatı, sonra panelin kopyası (`writeBranchPrice`, görülen değerle) | Hemen ya da bir andan |
| Siteli | ana şube (Tuzla) | Hemen: taban, M sonra L, her biri önce site (`writeSalePrice`, kaynak "Uzaktan'dan") | Hemen |
| Siteli | ana şube (Tuzla) | ileri an: sitenin Tuzla satırı (`writeBranchPrice`; Fiyatlar › Şube fiyatı'nın yolu) | site `writes.homeBranchPrice` duyurduysa (site #337; okumada `anaZamanli`); yoksa 422 `home_timed` |

Tuzla'da siteli kalemin bugünkü fiyatı sitenin kalemidir (taban). İleri anlı fiyatı sitenin Tuzla satırıdır: anı gelince
site onu tabana işler, panel sonraki çekmede alır (dalga 2, 6 Aralık 2026). Tuzla'nın zamanlı yazımında öteki şubeler
Hemen'deki kuralla ama satırın anında denetlenir (aşağıda › Öteki şubeler): `sabitle` Marina'yı bugünden sabitler.
Yalnız L değişse de satır M'yi o andaki değeriyle taşır (arada M Hemen ile değişirse satırın anında eski M geri gelir;
Uzaktan penceresi bunu söyler). Bütün yollar şubenin menü işaretini oynatır (P4 taşıyıcıları siteye ve Uzaktan'a haber
verir).

**Kasaya ulaşmayan yazım yok** (PR-P1, 6 Aralık 2026): kasası menüyü siteden alan şubede (kip `site`, varsayılan) kasanın
menü ucu kalem göndermez (`servePosMenu`); sitesiz kalemin fiyatı orada kasaya hiç ulaşmaz. `oku` bu kalemde `can` ve
`zamanli` alanına nedeni yazar ("Bu şubenin kasası bu ürünü Asil yönetim panelinden almıyor (Şube ayarları › Menünün
kaynağı): fiyatı buradan kasaya ulaşmaz"; metinde site sözü yok), `fiyat` 422 `rule` ile reddeder. Bugün Tuzla `site`,
Marina `karma` kipinde: Tuzla'nın sitesiz kalemleri Uzaktan'da görünür ama değiştirilemez.

### Öteki şubeler: Tuzla'nın fiyatı Marina'yı değiştirmez (PR-P1)

6 Aralık 2026. Sahibin kuralı: şubeler bağımsız, bir şubenin fiyatı değişince öbürününki sessizce değişmez. Tuzla'nın
tabanı değişince değişen boyu kendi fiyatıyla tutmayan şube de etkilenir (yalnız M'si kendi olan satırın L'si tabanı
izler; planlı "tabana dön" satırı da sayılır; `homeFollowers`, Fiyatlar › Şube fiyatı ile ortak kural). İstekteki
`takipci` ne olacağını söyler:

- **`sabitle`** (Uzaktan'ın varsayılanı): önce etkilenen her şube **bugünkü fiyatında sabitlenir** (Sabitleme'nin yolu,
  `pinBranchPrices`: şubenin kendi satırı "Hemen", fiyatı değişmez, kim "… (Uzaktan) (Sabitleme)", Fiyatlar ›
  Sabitleme'den geri alınabilir, İşlem geçmişinde "Şube fiyatı sabitlendi"), sonra taban yazılır. Sabitleme şubenin
  geri alınmamış Sabitleme kaydına eklenir (`mergePinRecord`): o şubede açık bir toplu sabitleme varsa Fiyatlar'daki
  "son sabitleme / kim" Uzaktan'ınkini gösterir ve **"Geri al" ikisini birlikte geri alır**; geri alınan şube yeniden
  tabanı izler, Tuzla'nın yeni fiyatına geçer. Yanıtta `sabitlenen`
  ve `mesaj`'ın sonunda " · Marina bugünkü fiyatında kaldı". Sabitleme yetmeyecekse (planlı "tabana dön" satırı:
  sabitleme bugünü korur, o satırdan sonrasını korumaz) hiçbir şey yazılmaz: 409 `sabitlenemedi` + `subeler`. Bir şube
  sabitlenemezse taban yazılmaz: site kapalı 502 `site`, öteki neden (ör. Tuzla'nın zamanlı fiyatı panele henüz gelmedi)
  409 `sabitlenemedi`; daha önce sabitlenen şubeler kalır (fiyatları değişmedi), yanıtta `sabitlenen`. Sabitlemeden
  sonra etkilenen şubeler yeniden okunur; hâlâ biri varsa (bu arada değişti) taban yazılmaz (409 `sabitlenemedi`).
  Sabitlemeden sonraki **her** hata yanıtında (Tuzla'nın M'si sitede reddedildi, site kapalı, yarım yazım dahil)
  `sabitlenen` vardır ve hata metninin sonunda "(Marina bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar ›
  Sabitleme'den geri alınabilir)" yazar: sabitleme kalır.
- **`birlikte`**: onlar da yeni fiyata geçer (eski `tabanOnay: true`). **Yalnız sahip** seçer: panel `actor.role`'ü
  yeniden denetler, yönetici 403 `not_owner` + `subeler` alır (hiçbir şey yazılmaz). Denetim yalnız gerçekten başka
  şube değişecekken yapılır (Tuzla'nın siteli kaleminde etkilenen şube varken); Marina'nın yazımında `takipci` anlamsızdır,
  yok sayılır.
- **Alan yoksa eski davranış** (bugün kurulu Uzaktan 0.33.x): `tabanOnay: true` `birlikte` gibidir, **aynı sahip
  denetimiyle** (yöneticinin "Yine de değiştir"i 403 `not_owner`: Marina'yı değiştiremez; sahip bugünkü gibi yazar); o
  da yoksa etkilenen şube varken 409 `taban_etkiler` ve `subeler: [{ id, ad }]`. İsteğin özetine (`requestId`'nin
  yeniden kullanımı) `takipci` yalnız verildiyse girer: eski gövdenin özeti değişmez.
- **Sözleşme kuralı: `takipci` ile `tabanOnay` birlikte gönderilmez.** Panel geri alınırsa (PR-P1'den önceki sürüm)
  `takipci` düşer, `tabanOnay: true` `birlikte` sayılır ve Marina sessizce değişirdi. Bu panel ikisi gelirse `takipci`'yi
  geçerli sayar, ama Uzaktan ikisini birlikte göndermez; yeni seçenekleri yalnız `oku`'nun `takipci` alanı varken sunar.
- **Süre (K1 için):** `sabitle` arka arkaya üç site yazımı yapabilir (Marina'nın satırı, Tuzla'nın M'si, L'si); sitenin
  her istekteki süresi 8 sn, en kötü durumda veritabanı ve soğuk başlangıçla 25 sn'ye yaklaşır. Uzaktan'ın yazım süresi
  (`PANEL_YAZ_MS`) 25 sn: K1 ya bu süreyi artırır ya da zaman aşımını "yazılmış olabilir, yeniden deneyin" diye gösterir.
  Aynı `requestId` ile yeniden denemek güvenlidir (başarılı yanıt saklıdır; sabitlenmiş şube ikinci kez sabitlenmez).

Marina → Tuzla zaten tek yönlü: Marina'nın yazımı her zaman şubenin kendi satırıdır, tabana dokunmaz.

**Kim ve geçmiş:** kişi panelin kullanıcısının adıdır, sonuna " (Uzaktan)" eklenir ("Selin Kaya (Uzaktan)"). Şube
fiyatı satırında `created_by`, tabanın geçmişinde (`product_prices`) kaynak `uzaktan` ("Uzaktan'dan") ve `changed_by`;
sitede yazımın `actor`'u. İşlem geçmişinde "Uzaktan'dan fiyat", şubeyle: "Marina · Tea: 4 Aralık 05:00'ten 50 ₺ / 75 ₺
→ 75 ₺ / 100 ₺". Göç yok (kaynak alanında veritabanı kısıtı yok).

**Çakışma:** `surum` tutmazsa hiçbir şey yazılmaz: 409 `stale` ve güncel `item` (Uzaktan "Panelde bu arada değişti"
der; kullanıcı onaylarsa yeni `surum`la yeniden gönderir: son yazan kazanır, ama bilerek). Çekirdekler okumadan sonraki
değişikliği de yakalar (`expectFrom`, menü kilidi).

**Yeniden gönderim:** aynı `requestId` 48 saat içinde ilk **başarılı** yanıtı aynen döner, ikinci satır yazmaz
(`integration_state` › `uzaktan_fiyat:<id>`; eski kayıtlar yeni istekte silinir). Başarısız istek saklanmaz: site
kapalıyken aynı kimlikle sonra yeniden denenebilir. Hemen'de sitenin zaman aşımından sonra yeniden deneme, site ilk
yazımı yapmışsa aynı fiyatla yeni bir an yazabilir (fiyat değişmez, geçmişte iki satır görünür). Aynı kimlik başka gövdeyle 409 `duplicate`; işlenmekteyse 409
`in_progress` (2 dakikadan eskisi devralınır).

### Hata kodları

Gövde Uzaktan'ın menü işareti ucuyla aynı biçimde: `{ "error": "<Türkçe, ekranda gösterilir>", "code": "…", …ek }`.
Hepsinde hiçbir şey yazılmamıştır (tek istisna: Tuzla'da M yazılıp L yazılamazsa `kismi: { priceMinor }` ve güncel
`item` ile söylenir, İşlem geçmişine de düşer). Boyların panel satırları yazımdan önce denetlenir.

| Durum | `code` | Ne zaman |
| --- | --- | --- |
| 405 | `method_not_allowed` | POST değil |
| 503 | `not_configured` | Anahtar tanımsız ya da kısa; siteli kalemde site bağlantısı kurulu değil |
| 503 | `panel_key_invalid` | Anahtar kasaların ortam anahtarıyla ya da sitenin anahtarıyla aynı |
| 413 | `too_large` | Gövde 4 KB'tan büyük |
| 401 | `unauthorized` | İmza tutmuyor |
| 403 | `forbidden` | Kasanın anahtarıyla imzalı |
| 400 | `bad_body`, `invalid` + `field` | Gövde okunamadı; alan biçimi (ör. `branch`: açık fiziksel şube değil, ya da para birimi Türk lirası olmayan şube: Kenya şubesinin fiyatı buradan okunmaz ve yazılmaz, P9; tabanın ve tutarların lirası şilin diye görünmesin) |
| 403 | `not_admin` | Panelde etkin yönetici değil ya da Uzaktan'da sahip/yönetici değil |
| 403 | `not_owner` (+ `subeler`) | Başka şubeyi de değiştirecek yazım (`takipci: "birlikte"` ya da eski `tabanOnay: true`) sahipten gelmedi |
| 429 | `rate_limited` | E-posta başına saatte 60 yazım (sunucu örneği başına; asıl sayaç Uzaktan'da) |
| 404 | `item_not_found` | Kalem bu şubenin menüsünde yok; kasada açılmış (kaynağı boş) ürünün panelde karşılığı yoktur, fiyatı kasanın kendi komutuyla değişir (Uzaktan bu ürünü panele göndermez). Marina'daki ikiz ürünlerde (yerel `TEA` ↔ siteli `Tea`) yalnız siteli olan panelde |
| 409 | `stale` (+ `item`), `taban_etkiler` (+ `subeler`), `sabitlenemedi` (+ `subeler`, `sabitlenen`), `duplicate`, `in_progress` | Yukarıda; `stale` sitenin "bu arada değişti" yanıtında da |
| 422 | `rule`, `home_timed` | Kural (0 ₺, tavan, tek boya L, geçmiş ya da 90 gün, seçenek kalemi, kasaya ulaşmayan sitesiz kalem); Tuzla siteli kalemde zamanlı |
| 502 | `site` (+ `item` ya da `subeler`) | Siteli kalemde laffogato.net'e ulaşılamadı ya da reddetti (öteki şubenin sabitlemesinde de: taban yazılmaz); zaman aşımında site yazmış olabilir, aynı `requestId` ile yeniden denemek güvenli |
| 500 | `server_error` | Beklenmeyen hata |

### Dosyalar ve testler

`tests/uzaktan-fiyat.test.ts` (saf: gövde, "Yarın 05:00" etiketi, geçerlilik, kalemin görünümü ve özeti, `takipci` ve
eski `tabanOnay`, isteğin özeti) ve `tests/uzaktan-fiyat-db.test.ts` (gerçek Postgres ve sahte site: imza, yetki, oku,
Marina siteli ve sitesiz yazım, kip `site`'ta sitesiz kalem reddi, karmada Tuzla sitesiz zamanlı satır, Tuzla taban ve
eski onay, `sabitle`: Marina'nın fiyatı değişmez ve Sabitleme kaydı, sabitleme yazılamazsa taban yazılmaz, planlı "tabana
dön" 409, yöneticinin `birlikte`'si ve eski `tabanOnay`'ı 403 (Marina'nın yazımında denetim yok), sabitlemeden sonra
Tuzla'nın M'si yazılamazsa yanıtta `sabitlenen`, Tuzla'nın zamanlı fiyatı panele gelmediyse 409, sabitlemeden sonra şube
hâlâ tabanı izliyorsa 409, `oku`'nun `takipci` alanı; yeniden gönderim, çakışma, site kapalı).

## Kasanın gün sonu fotoğrafı (1 Aralık 2026)

**Neden.** Sahibin isteği (30 Kasım 2026, 23:00; GF1): "Gün sonu alınınca bilgisayardan da Pavo'nun fişinin fotosunu
ekleme olsun; ipucu olarak: WhatsApp Web'den masaüstüne alıp ekleyebilirsiniz veya Asil yönetim panelinden
telefonunuzdan ekleyebilirsiniz diye çıkabilir." Bugüne dek fotoğraf yalnız panelin Kasa sayfasından (oturum açmış
kişi, çoğunlukla telefondan) ekleniyordu. Bu uçla kasa bilgisayarı da gönderir. Bu bölüm sözleşmedir: kasa payı yalnız
bunu okuyarak yazılır. **Panelden ekleme yolu aynen kalır.** **Fotoğraf isteğe bağlıdır, gün sonunu engellemez:** gün
sonu (`POST /api/pos/gun`) ve bağlantı yanıtı değişmedi, fotoğraf gün sonundan **sonra** gönderilir.

Sahibin adına kararlar (ana oturum, 30 Kasım 2026): tür yalnız yazarkasanın gün sonu fişi (`kasa-okc`); şube ve gün
başına kasadan en çok 6 fotoğraf; telefondan ekleme yolu aynen kalır.

### Ne olur

```
Kasa bilgisayarı (gün sonu panele ulaştı)           Asil yönetim paneli
───────────────────────────────────────────        ─────────────────────────────────────────────
GET /api/panel/pos/gun-fotografi?date=G  ────────▶  günün durumu (istenir mi, kaç fotoğraf var)
POST /api/panel/pos/gun-fotografi        ────────▶  imza → şube (anahtardan) → gövde → kilit → hız → gün → sınırlar
  {version, date, tur, requestId,                    ├─ photos: panelin Kasa sayfasıyla aynı depo ve satır
   gonderen?, sube?, gorsel}                         ├─ günün otomatik raporuna bağlanır (rapor yoksa günün kaydında bekler)
                                                     └─ yanıttan sonra (after): okuma (ucuz → güçlü → kod), karşılaştırma,
     ◀── 200 {ok, date, photoId, yeni, durum,            yöneticinin fotoğraf e-postası
              var, okuma}
```

Fotoğraf panelin Kasa sayfasından eklenenle **aynı yolu** izler: aynı depo ve satır (`photos`; `savePhoto`), aynı bağlama
(`attachAsilposDayPhotoCore`: otomatik rapora bağlanır, kayıt, sürüm, sayan ve onay yok; rapor yokken
`asilpos_day_ends.pending_photos`'ta bekler, rapor yazılınca bağlanır), aynı okuma (`readUnreadDayPhotos` →
`readAsilposDayPhoto`: ucuz model, gerekirse güçlü, yapay zekâ yoksa kod; [FOTOGRAF.md](FOTOGRAF.md) › AsilPOS gününün
fotoğrafı), aynı karşılaştırma ve e-posta (`refreshDayPhotoCheck`, `sendPhotoEmail`). Panelde Kasa sayfasında öbür
fotoğraflarla aynı yerde "Pavo gün sonu fişi · AsilPOS'tan · Ayşe · 23:52" etiketiyle görünür (ad kasiyerin
bildirdiği). Yanlış fotoğraf bugünkü kuralla kalkar: yönetici siler, personel kaldırılmasını ister.

### İstek: `POST /api/panel/pos/gun-fotografi`

```
POST /api/panel/pos/gun-fotografi
content-type: application/json
x-laf-timestamp: 1796461203
x-laf-signature: v1=<hex>

{"version":1,"date":"2026-12-01","tur":"kasa-okc","requestId":"01JF6Z4W5B3N8Q2R7T9V1X3Y5A","gonderen":"Ayşe","gorsel":"/9j/4AAQSkZJRgABAQ…"}
```

- **İmza** öteki kasa uçlarıyla aynı: şubenin kendi kasa anahtarı, `x-laf-timestamp` (unix saniye) ve
  `x-laf-signature: v1=<hex>`, HMAC-SHA256(zaman \n `POST` \n `/api/panel/pos/gun-fotografi` \n sıralı sorgu \n
  sha256(gövdenin UTF-8 baytları)); ±5 dakika (tekrar koruması: eski imza geçmez; 5 dakika içinde aynı istek yeniden
  gelirse `requestId` aynı kaydı döndürür). İmzalanan metin gönderilen gövdenin kendisidir. **Şube anahtardan
  tanınır**: başka şubenin gününe yazılamaz.
- **Gövde** JSON, en çok **3 MB** (`POS_FOTO_MAX_BYTES`; 2 MB'lık görselin base64'ü ~2,67 MB). Bilinmeyen alan atılır.

| Alan | İçerik |
| --- | --- |
| `version` | `1`; başka değer 400 |
| `date` | İş günü `YYYY-AA-GG` (gün 05:00'te döner; gün sonunun `date`'i). Bugünden ileri ya da 14 günden eski gün 409 `gun_disi` |
| `tur` | Yalnız `"kasa-okc"` (yazarkasanın gün sonu fişi: Marina'da Pavo'nun detaylı Z'si, Tuzla'da Beko'nun Z raporu). Başka tür 400 |
| `requestId` | Kasanın bu fotoğraf için ürettiği kimlik, 8–64 karakter (`A-Z a-z 0-9 _ -`; ULID önerilir). Aynı şube ve gün içinde aynı `requestId` ikinci kez gelirse yeni fotoğraf yazılmaz: 200 ve aynı kayıt (`yeni: false`). Yeniden denemede **aynı** `requestId` gönderilir; yeni fotoğrafta yenisi |
| `gonderen` | İsteğe bağlı: kasiyerin adı, en çok 80 karakter (fazlası 400); kontrol karakterleri boşluk olur. Fotoğrafın etiketine ve İşlem geçmişine ("AsilPOS · Ayşe") yazılır; günlüğe yazılmaz. Yoksa ya da `null`'sa etiket "AsilPOS'tan · 23:52" |
| `sube` | İsteğe bağlı: kasanın şube kimliği (pos/gun'daki kural). Anahtarın şubesi değilse 403 `wrong_branch` (sorgudaki `?sube=` de aynı) |
| `gorsel` | Görselin baytları, base64 (standart ya da URL alfabesi; `data:` öneki yok). Tür **içerikten** (sihirli baytlar): yalnız JPEG, PNG, WebP; başka içerik (PDF, HEIC, GIF, metin) 400. En çok **2 MB** (panelin yüklemesiyle aynı, `MAX_PHOTO_BYTES`; fazlası 413). Ölçü 200–4096 piksel (kısa kenar ≥ 200, uzun kenar ≤ 4096; panelin kuralı, dışı 400) |

**Kasa göndermeden önce küçültür:** uzun kenar en çok 2576 px, en çok ~3,7 megapiksel, JPEG kalite 0,7 (sığmazsa 0,6,
0,5), dosya en çok ~1,8 MB (panelin telefondaki küçültmesiyle aynı, `src/lib/photo-compress.ts` › `PHOTO_COMPRESS`);
termal fişin rakamları bu çözünürlükte okunur. WhatsApp Web'den indirilen fotoğraf
çoğunlukla 1600 px'tir, küçültme gerekmez.

### Yanıt (200)

```json
{ "ok": true, "date": "2026-12-01", "photoId": 1842, "yeni": true, "durum": "bagli", "var": 1, "okuma": "sirada" }
```

| Alan | Anlamı |
| --- | --- |
| `photoId` | Paneldeki fotoğrafın kimliği (kasa saklayabilir; başka uçta kullanılmaz) |
| `yeni` | `false`: aynı `requestId` daha önce kabul edilmişti, yeni kayıt yok |
| `durum` | `bagli` (günün otomatik raporuna bağlandı) ya da `bekliyor` (gün sonu geldi ama rapor yok, AsilPOS'ta sayım yok; rapor yazılınca kendiliğinden bağlanır). Yalnız tekrar istekte (`yeni: false`) bir de `kaldirildi`: fotoğraf daha önce kabul edilmişti, sonra panelde günün yerinden kalktı (yönetici rapordan kaldırdı, rapor silindi); **yeniden bağlanmaz**, kasa gönderildi sayar ve yeni `requestId`'yle de göndermez (gerekirse panelden eklenir) |
| `var` | Günün yazarkasa bölümündeki fotoğraf sayısı (telefondan eklenenler dahil) |
| `okuma` | `sirada` (yeni fotoğraf: yanıttan sonra okunur), tekrar istekte `okundu` ya da `okunamadi`. Okuma düşse de fotoğraf saklıdır; kasa okuma sonucunu beklemez, karşılaştırma yöneticinin işidir |

Kasa 200'ü yalnız gövdede `ok: true` ve gönderdiği `date` varsa gönderildi sayar (pos/gun'daki kural).

### Durum: `GET /api/panel/pos/gun-fotografi?date=YYYY-AA-GG`

Kasa "Fotoğraf ekle"yi ne zaman göstereceğini buradan öğrenir (gün sonu 200 aldıktan sonra; ekran açıkken en sık dakikada
bir). İmza aynı (`GET`, boş gövde, sorgu imzada). Sorgu: `date` (zorunlu), `sube` (isteğe bağlı). Başka sorgu 400.

```json
{ "version": 1, "date": "2026-12-01", "tur": "kasa-okc", "durum": "acik", "istenir": true, "var": 0,
  "etiket": "Pavo gün sonu fişi", "beko": false, "sinir": { "gunluk": 6, "kalan": 6, "bolum": 3 } }
```

| Alan | Anlamı |
| --- | --- |
| `durum` | `acik` (gönderilebilir), `gun_yok` (günün gün sonu panelde yok ya da gün AsilPOS günü değil), `gun_disi` (ileri gün ya da 14 günden eski), `rapor_elle` (günün raporu panelde elle girildi: fotoğraf panelden raporun Düzenle'siyle) |
| `istenir` | Gün açık ve fotoğraf tamam değil (Kasa sayfasının "Gün sonu fotoğrafı" satırıyla aynı kural, `asilposPhotoDone`): istenen fotoğraf eklenmedi ya da okunamadı. `false` ise kasa düğmeyi yine gösterebilir (isteğe bağlı) |
| `var` | Günün yazarkasa bölümündeki fotoğraf sayısı |
| `etiket` | Panelin fotoğrafa verdiği ad ("Pavo gün sonu fişi", "Beko yazarkasa Z raporu", "Yazarkasa Z"); gün yoksa `null` |
| `beko` | Şubenin yazarkasası Tuzla'nın Beko'su (`tokenkablo`): kasa metni "Beko yazarkasadan alınan Z raporunun fotoğrafı" der |
| `sinir` | `gunluk` (6), `kalan` (bugün kasadan daha kaç fotoğraf kabul edilir), `bolum` (yazarkasa bölümünün sınırı, 3) |

**Neden ayrı GET, gün sonu yanıtına alan değil:** gün sonunun 200'ü gönderim anını söyler, fotoğraf durumu ise sonra
değişir (Pavo'nun sonucu ikinci gönderimle gelir, personel telefondan ekler, yönetici siler). Pos/gun'un ve bağlantının
gövdesine dokunulmadı (eski kasa ve testleri aynı); ayrıca GET'in 404'ü eski paneli tanıtır.

### Hata kodları

Sıra: anahtar → boyut → imza → gövde → şube → günün kilidi (`mesgul`) → hız → aynı `requestId` → gün → sınırlar.
Hız kilitten sonra sayılır: `mesgul` (beklenen yeniden deneme) hız sınırını tüketmez.
Bütün yanıtlar `Cache-Control: no-store`; 400, 403, 409, 413 ve 429'da `message` (Türkçe, kasada gösterilebilir) var.

| Durum | Gövde | Ne zaman | Kasa ne yapar |
| --- | --- | --- | --- |
| 200 | yukarıda | Kaydedildi ya da aynı `requestId` daha önce kaydedilmişti (`yeni: false`: yeni kayıt ve bağlama yok; fotoğraf o arada panelde kaldırıldıysa `durum: "kaldirildi"`) | Tamam (`kaldirildi`'de de yeniden göndermez) |
| 400 | `{"error":"invalid","field","message"}` | `field`: `body` (JSON değil), `version`, `date`, `tur`, `requestId`, `gonderen`, `sube`, `gorsel` (base64 değil, görsel değil, ölçü dışı); GET'te `date` ya da bilinmeyen sorgu | Yeniden denemez; `message`'ı gösterir |
| 401 | `{"error":"unauthorized"}` | İmza yok, yanlış, 5 dakikadan eski / ileri; anahtar hiçbir şubenin değil | Var olan anahtar uyarısı |
| 403 | `{"error":"wrong_branch","sube","expected"}` | Gövdedeki ya da sorgudaki şube anahtarın şubesi değil | Göndermez (kurulum hatası) |
| 409 | `{"error":"gun_yok","message"}` | Günün gün sonu panelde yok ya da gün AsilPOS günü değil | Gün sonunu gönderir, sonra yeniden dener |
| 409 | `{"error":"gun_disi","message"}` | İleri gün ya da 14 günden eski | Yeniden denemez |
| 409 | `{"error":"rapor_elle","message"}` | Günün raporu panelde elle girildi | "Fotoğrafı panelden ekleyin" |
| 409 | `{"error":"rejected","message"}` | Bağlama başka bir nedenle reddedildi (nadir); fotoğraf saklanmadı | `message`'ı gösterir |
| 409 | `{"error":"mesgul","message"}` + `Retry-After: 5` | Aynı günün fotoğrafı şu an kaydediliyor (aynı `requestId`'nin önceki denemesi sürüyor ya da aynı güne başka fotoğraf) ya da günün raporu başka bir işte 10 saniyeden uzun kilitli kaldı; hiçbir şey saklanmadı | `Retry-After` kadar bekler, **aynı** `requestId` ile yeniden dener |
| 413 | `{"error":"too_large","message"}` | `Content-Length` 3 MB'ı aşıyor (gövde **okunmadan**; başlıksız gövde okunurken kesilir) ya da görsel 2 MB'tan büyük | Küçültüp yeni `requestId` ile gönderir |
| 429 | `{"error":"bolum_dolu","message"}` | Günün yazarkasa bölümünde 3 fotoğraf var (panelin kuralı, telefondan eklenenler dahil; rapor başına en çok 6); fotoğraf saklanmadı | Yeniden denemez; yanlışsa yönetici panelden siler |
| 429 | `{"error":"gunluk_sinir","message"}` | Şube ve gün başına kasadan 6 fotoğraf kabul edildi (sonradan silinenler de sayılır; İşlem geçmişinden) | Yeniden denemez; "panelden ekleyin" |
| 429 | `{"error":"rate_limited","message"}` + `Retry-After: 600` | Şube başına 10 dakikada 10'dan çok istek (imzası tutan ve günün kilidini alan: `mesgul` sayılmaz; sunucu örneği başına) | Süre kadar bekler |
| 503 | `{"error":"not_configured"}` | Hiçbir kasanın anahtarı yok | Düğmeyi gizler |
| 503 | `{"error":"no_storage","message"}` | Fotoğraf deposu bu ortamda kurulu değil | Düğmeyi gizler |
| 500 | `{"error":"server_error"}` | Beklenmeyen hata (depoya yazma 15 saniyede bitmedi de) | Aynı `requestId` ile yeniden dener |
| 502, 504 ya da JSON'suz 5xx; ağ hatası, zaman aşımı | — | Vercel'in kendi yanıtı (işlev 60. saniyede kesildi) ya da yanıt kasaya ulaşmadı; fotoğraf kaydedilmiş de olabilir, kaydedilmemiş de | Aynı `requestId` ile yeniden dener (kaydedildiyse 200 `yeni: false`) |
| 404 (JSON'suz) | — | **Eski panel ya da panel geri alındı: uç yok** | Fotoğraf düğmesini gizler, ipucu metnini ("WhatsApp Web'den masaüstüne alıp … ya da Asil yönetim panelinden telefonunuzdan ekleyin") gösterir; gün sonunu etkilemez |

### Sınırlar ve günlük

- **Boyut:** gövde 3 MB, görsel 2 MB, ölçü 200–4096 px. Vercel işlevinin gövde sınırı 4,5 MB; uç proxy'ye girmez
  (`src/proxy.ts` eşleştiricisi `/api/panel/pos/*`'u kapsamaz).
- **Sayı:** yazarkasa bölümü 3 (panelin kuralı, telefonla ortak), rapor 6; kasadan şube ve gün başına 6 kabul (İşlem
  geçmişindeki kasa satırlarından; satır günün gönderilebildiği aralıkta yazılmış olmalı: başka yılın aynı günü
  sayılmaz).
- **Hız:** şube başına 10 dakikada 10 istek (bellekte, sunucu örneği başına; imzasız istek ve `mesgul` alan istek
  sayılmaz: sınır günün kilidinden sonra sayılır).
- **Tekrar güvenliği, göçsüz:** fotoğrafın depodaki yolu panelin biçimindedir (`kasa-okc/YYYY/AA/<36 karakter>.jpg`) ama
  kimlik iş gününden, şubeden ve `requestId`'den türetilir (`src/lib/asilpos/gun-fotografi.ts` › `posFotoKey`):
  `<YYYYAAGG>-<şube özeti>-a<şube özeti>-<istek özeti>`. Yolun benzersiz indeksi ikinci kaydı engeller. İstek tek
  veritabanı işleminde ve onun tek bağlantısında işlenir (kayıt, bağlama ve sayımlar dahil; görsel de bu işlem içinde,
  kilit tutulurken depoya yazılır: aynı yola yazan ve o yoldan silen hep günün kilidini tutan istektir): günün (şube,
  gün) danışma kilidi `pg_try_advisory_xact_lock` ile **beklenmeden** alınır, tutuluyorsa 409 `mesgul`. Kilidin
  tutulma süresi sınırlıdır: depoya yazma en çok 15 saniye (aşımı 500), kilit içinde beklenen öbür kilitlerin
  (günün geç rapor kilidi, raporun satır kilidi) **her biri** en çok 10 saniye (`lock_timeout`, aşımı `mesgul`),
  işlem boşta en çok 30 saniye (`idle_in_transaction_session_timeout`: askıya alınan işlevin bağlantısı kapanır, kilit
  bırakılır); işlev de 60. saniyede kesilir. Kilidi tutan istek havuzdan ikinci bir bağlantı beklemez (havuz 5
  bağlantı; beklemek eşzamanlı isteklerde kalıcı kilitlenme olurdu). Satır ve bağlama aynı işlemde birlikte işlenir:
  kayıtlı kasa fotoğrafı ya bağlanmıştır ya da bağı sonradan kasıtlı kalkmıştır. Bağlama reddedilir ya da istek
  düşerse işlem geri alınır (satır yok); dosya, günün kilidi yeniden alınıp (beklenmeden) o yolda satır olmadığı
  görülünce silinir: aynı `requestId`'nin eşzamanlı başarılı denemesinin dosyası silinmez, COMMIT işlenip yanıtı
  kaybolduysa satır görülür ve dosya kalır. Silinemeyen (kilit o an başkasında, depo hata verdi, işlev kesildi) ya da
  başka türde yeniden denenip yarım kalan dosyanın üzerine aynı `requestId`'nin yeniden denemesi **yazar** (yalnız bu
  yolda; panelin rastgele yolları üzerine yazılmaz); kalırsa sabah işi süpürür (aşağıda Saklama). Aynı `requestId`
  yeniden geldiğinde fotoğraf kayıtlıysa yeni kayıt ve bağlama yoktur: rapora bağlıysa `bagli`, günün
  bekleyenlerindeyse `bekliyor`, ikisi de değilse (yönetici kaldırdı, rapor silindi) `kaldirildi` döner ve **yeniden
  bağlanmaz**; yerindeyse, okunmamışsa ve önceki okuma süresi (90 saniye) geçtiyse yanıttan sonraki okuma yeniden
  kurulur. Üçüncü öbeğin `a`'sı kaynağın işaretidir (panelin rastgele
  kimliği orada her zaman `4` taşır): Kasa sayfası "AsilPOS'tan" etiketini buradan koyar. Yükleyen kişi yoktur
  (`photos.created_by` boş, `created_by_name` kasiyerin bildirdiği ad); okumanın `ai_calls.user_id`'si de boş.
- **Saklama:** panelin kuralı: bağlanınca 400 gün (yazarkasa Z'si). Bağlanamayan fotoğrafın satırı yazılmaz, dosyası
  hemen silinir; silinemezse sabah işi (Fotoğraf temizliği, `sweepKasaOrphans`) günün gönderim süresi bitince siler:
  iş günü bugünden en az 16 gün önceyse (o güne artık hiçbir istek yazamaz) ve yolda satır yoksa; son 31 günün yolları
  taranır.
- **Okuma ve maliyet:** yanıttan sonra, panelin günlük okuma sınırına sayılır (Ayarlar › Fotoğraftan okuma), fotoğraf
  başına en çok 3 yapay zekâ okuması; ucuz model (Haiku 5.5, ~0,001 $), gerekirse bir kez güçlü (Opus 5.5, ~0,03 $),
  yapay zekâ yoksa ya da düşerse kod (OCR, ücretsiz). Okuma düşerse günlük iş yeniden dener.
- **Günlük:** her istekte tek satır `[asilpos foto] POST anahtar=<şube> gun=<gün> durum=<kod> sonuc=<ok|same|same_kaldirildi|gun_yok|…> kb=<boyut>`;
  görsel, ad ve `requestId` yazılmaz.

### Sürüm uyumu ve geri alma

- **Yeni panel, kurulu kasa:** kasa bu uca istek atmaz; hiçbir şey değişmez. `pos/gun` ve bağlantı yanıtı aynı.
- **Kasa önce, panel eski:** GET ve POST 404 döner (JSON'suz): kasa düğmeyi gizler, ipucunu gösterir.
- **Geri alma:** kod geri alınır (göç yok). Kasadan gelmiş fotoğraflar panelde kalır (etiketi geri alınan kodda
  "Yazarkasa Z · 23:52 · Ayşe" olur), okunmuş ve bağlı kalır.

### Dosyalar ve testler

`src/lib/asilpos/gun-fotografi.ts` (saf: gövde, yol, işaret, sınırlar), `src/server/asilpos/gun-fotografi.ts` (çekirdek:
POST, GET, yanıttan sonraki okuma), `src/app/api/panel/pos/gun-fotografi/route.ts` (uç: boyut, sınırlı okuma, günlük),
`src/server/asilpos/foto.ts` (`attachAsilposDayPhotoCore`'un kasa ekleyeni, `KASA_PHOTO_ACTION`),
`src/server/storage/photos.ts` (`savePhoto`: yükleyensiz kayıt, verilen yol, işlem içinde ve süre sınırlı yazım;
`discardPhotoFiles`; `sweepKasaOrphans`: satırsız kalan kasa dosyalarının süpürmesi),
`src/server/storage/drivers.ts` (`put`'un `overwrite`'ı ve süre sınırı, `list`), `src/server/data/cash-photos.ts` ve
`src/lib/photo-rules.ts` (`from: "asilpos"`, etiket). Testler: `tests/kasa-gun-fotografi.test.ts` (saf) ve
`tests/kasa-gun-fotografi-db.test.ts` (gerçek Postgres'te uçla: PNG / JPEG / WebP, rapora bağlama ve etiket, aynı
`requestId`, 401, 403, 400 alan adıyla, 413, 409, sınırlar ve 429, GET, okuma hattı ve düşen okuma, bağlantı yanıtı aynı;
5 bağlantılı havuzda eşzamanlı istekler takılmaz (aynı günün ve depo yazarken 6 ayrı günün istekleri), kilit
tutuluyken `mesgul`, kilit içindeki bekleme aşımı (55P03) `mesgul` ve dosya silinir, COMMIT'in yanıtı kaybolunca satırı
olan dosya silinmez, satırsız dosyanın üzerine yazılması, kaldırılan fotoğraf aynı `requestId`'yle yeniden bağlanmaz
(`kaldirildi`), sabah işi satırsız kasa dosyasını süpürür, başka yılın aynı günü günlük sınıra sayılmaz);
`tests/foto-altyapi.test.ts` (Blob'un `allowOverwrite`'ı ve `abortSignal`'ı).

## Kasanın geçiş raporu (30 Kasım 2026)

**Neden.** Tasarım [planlar/kasa-menu-panelden.md](planlar/kasa-menu-panelden.md) §5.3 ve §11.1 P6: şube `panel` kipine
(ürün, ad ve fiyat yalnız panelden) kasanın karşılaştırma raporu temizken alınır; "Engelleyen satır varken panelde kip
`panel`'e alınamaz (eylem reddeder), kasa da uygulamaz." Kasa tarafı K4 (kasa `docs/03-ENTEGRASYON.md` §4f): geçiş
döneminde (`karma`) kasada Yönetim › Site ve Asil paneli › "Panele geçişi dene" hiçbir şey yazmadan panelin listesini
kasanın ürünleriyle karşılaştırır ve özetini bu uca gönderir. **Bu uç canlıda hiçbir şubenin kipini değiştirmez**; kip
yalnız yöneticinin Şube ayarları'ndaki eylemiyle değişir, kasa `panel`'e kendiliğinden geçmez (kasada "Panele geç").

### İstek

```
POST /api/panel/pos/menu/rapor
x-laf-timestamp, x-laf-signature (şubenin kasa anahtarı; yol, sorgu ve gövde imzada)
content-type: application/json

{ "version": 1, "sube": "marina", "isaret": "41.1796436000", "kaynak": "karma", "kip": "karma",
  "at": "2026-12-05T21:05:00.000Z", "engelleyen": 1,
  "genel": [],
  "sayilar": { "eslesen": 131, "alanFarki": 1, "kasadaVar": 1, "eskiSite": 4, "paneldeVar": 2, "cakisan": 0, "yerel": 3, "zatenPanel": 0 },
  "satirlar": [ { "tur": "kasada-var", "ad": "Mocha", "panelId": null, "siteMenuId": "mnu-0200",
                  "detay": "kasada satışta, panelin listesinde yok", "engeller": true } ] }
```

| Alan | Kural |
| --- | --- |
| `version` | 1 |
| `sube` | Şube kimliği; **anahtarın şubesi olmalı** (değilse 409) |
| `isaret` | Raporun çıkarıldığı andaki panel listesinin işareti (`"<n>.<p>"`) |
| `kaynak`, `kip` | Panelin o anki kipi ve kasanın kipi (`site`, `karma`, `panel`) |
| `at` | Raporun anı (kasanın saati) |
| `engelleyen` | Engelleyen satır ve genel neden sayısı (gönderilmeyen satırlar dahil); gönderilen engelleyen satırlardan ve genel nedenlerden az olamaz |
| `genel` | Satıra bağlı olmayan engeller (liste tam gelmedi, bozuk kalem, panel kipi `site`), en çok 20 metin |
| `sayilar` | `eslesen`, `alanFarki`, `kasadaVar`, `eskiSite`, `paneldeVar`, `cakisan`, `yerel`, `zatenPanel`; eksik alan 0 |
| `satirlar` | En çok 50 (kasa yalnız engelleyen, alan farkı ve açılacak olanları gönderir): `tur`, `ad`, `panelId`, `siteMenuId`, `detay`, `engeller`. Tanınmayan `tur` adıyla gösterilir |

Bilinmeyen alanlar atılır (kasa yeni alan ekleyebilir). Kişi adı gelmez.

### Yanıtlar

| Durum | Gövde | Ne zaman |
| --- | --- | --- |
| 200 | `{"ok":true,"engelleyen"}` | Rapor kabul edildi; şubenin son raporu yazıldı |
| 400 | `{"error":"invalid","field"}` | Gövde sözleşmeye uymuyor (`field` ilk sorunlu alanın yolu, ör. `satirlar.3.ad`) ya da bilinmeyen sorgu |
| 401 | `{"error":"unauthorized"}` | İmza yok, yanlış, 5 dakikadan eski ya da hiçbir şubenin anahtarı değil |
| 409 | `{"error":"wrong_branch","sube","expected"}` | Gövdedeki ya da sorgudaki şube anahtarın şubesi değil (başka şubenin anahtarı); hiçbir şey yazılmaz |
| 413 | `{"error":"too_large"}` | Gövde 64 KB'tan büyük |
| 429 | `{"error":"rate_limited"}` + `Retry-After: 60` | Şube başına dakikada 12'den çok rapor |
| 503 | `{"error":"not_configured"}` | Kasa anahtarı yok |
| 500 | `{"error":"server_error"}` | Beklenmeyen hata |

Kasa 2xx'te raporun panele gittiğini, 404'te (eski panel) yalnız kasada kaldığını, başka her durumda gidemediğini yazar;
hiçbiri kasadaki raporu bozmaz. Günlük: `[asilpos menu rapor] anahtar=<şube> durum=… engelleyen=…`.

### Saklama

Şubenin **son** raporu `integration_state` › `pos_menu_rapor:<şube>` = gövdenin doğrulanmış hâli + `alindi` (panelin
aldığı an, panelin saati); sonraki rapor üzerine yazar. Göç yok. Bozuk satır "rapor yok" sayılır.

### Ekran: Şube ayarları › AsilPOS › "Menünün kaynağı"

- **Sade adlar (TERİM-1, sürüm 0.16.0):** ekranda iç adlar ("karma", "panel", "site" kipleri) görünmez; kipin değeri, kasa
  sözleşmesi, uçlar ve İşlem geçmişi yazımı aynen kalır. "Geçiş dönemi", "geçiş raporu" ve "engel" sözcüklerinin üzerine
  gelince (telefonda dokununca) kısa açıklaması açılır ([Terimler](TERIMLER.md)). Kasadaki düğme adları kasada yazdığı gibi anılır:
  kasa 0.11.0'dan beri "Menüyü panelden almayı dene", "Menüyü tamamen panelden al", "Menüyü yine siteden al"; eski kasada
  parantezde eski adları ("Panele geçişi dene", "Panele geç", "Menüyü yeniden siteden al"). Tek kaynak
  `src/lib/asilpos/kasa-yollari.ts` › `KASA_MENU_DUGMELERI` (sürüm 0.17.2).
- **Kendiliğinden rapor ve geçiş (kasa 0.12.0, GEÇ-OTO; 3 Aralık 2026):** geçiş dönemindeki kasa raporu kendiliğinden çıkarır
  (gün açılınca ilk menü çekiminden sonra, işaret değişince ve en geç 20 saatte bir); şube `panel`'e alınınca kasa gün
  kapanınca raporu yeniden çıkarır ve engel yoksa kendiliğinden geçer (engelde geçmez, gece saatte bir yeniden dener).
  Uzaktan › Kasa › "Menünün kaynağı" kartı da tetikler. Kart metinleri bunu söyler; eski kasada düğmeler aynen geçerlidir.
- **Panelde seçili olan** (şubenin kipi) ve **kasada şu an geçerli olan** (menü ucunun sorgusundaki `kip` ve `uygulanan`, son
  bildirim anı; `pos_menu_kasa:<şube>`). Kasa hiç sormadıysa "Bilinmiyor" (menü siteden geldiği sürece sormaz ya da kasa güncel değil);
  istenenle uygulanan farklıysa neyin beklendiği (kasa gün kapanınca uygular; güncel kasa gün kapanınca kendiliğinden geçer, eski kasada "Panele geç" bekleniyor).
- **Kasanın geçiş raporu:** anı, "Engel yok" ya da "N engel", sayılar, genel engeller, satırlar (türü, adı, ayrıntısı;
  engelleyenler kırmızı). Rapordan sonra menü değiştiyse not düşer (kasa geçmeden önce raporu yeniden çıkarır).
- **Eylemler** (yalnız yönetici, onay penceresiyle; `setMenuKaynagi`, `src/server/actions/menu-kaynagi.ts`):
  "Geçiş dönemine al", "Menüyü tamamen panelden al", "Menüyü yine siteden al" (sitesiz şubede "Menüyü yine kasadan al";
  kasası kurulu değilken "Menüyü tamamen panelden al" rapor şartsız, DS-1). **"Menüyü tamamen panelden al" şartı** (`panelKipiEngeli`,
  `src/lib/menu/gecis-raporu.ts`; ekran ve eylem aynı işlevi çağırır): şube `karma`da, kasanın raporu var, rapor kasa
  `karma`dayken çıkarılmış, **panelin aldığı andan 24 saatten eski değil**, **engelleyen satır ve genel engel yok**.
  Eylem şartı menü kilidinin altında kayıttaki kip ve raporla yeniden denetler: ekranda temiz görünen rapor bu arada
  engelli bir raporla değiştiyse reddeder. Kabul edilince İşlem geçmişine "Menünün kaynağı · Marina: laffogato.net ve Asil
  yönetim paneli (geçiş dönemi) → Asil yönetim paneli (kasanın raporu engelsiz: 131 eşleşen, 2 açılacak; <an>)".
- **Geri alma:** "Geçiş dönemine al" (rapor şartı yok). Kasa `panel`'den `karma`'ya gün kapanınca döner (ters etiketleme,
  adlı yedekle); acil durumda kasada "Menüyü yeniden siteden al" hemen döner. "Menüyü yine siteden al" kasayı hemen `site`'ye alır.
- **"Menüyü tamamen panelden al" ikiz engelini kaldırmaz:** şubenin menüsündeki bağsız ürün ("Sitede aç ve bağla", "Müşteri menüsünde de
  göster") kasa `panel`'e geçtiğini menü ucunda bildirene dek siteye bağlanmaz (tasarım §4.2 madde 4). Kasa "Panele geç"
  bekleniyorken `karma`dadır ve siteyi tam eşitler; o arada açılan site kalemi kasada ikiz ürün olurdu.
- Siteye bağlı kalemin şube fiyatı aynası sitenin her çekmesinde ve yazımın yanıtıyla yenilenir
  ([Sitenin kopyasının aynası](#sitenin-kopyasının-aynası-geç-marina-b-ve-c-2-aralık-2026)): Marina'nın sitedeki şube
  fiyatı menü ucunda da odur, kasanın raporu onu fiyat farkı saymaz. Panelin listesindeki fiyat yine de kasadakinden
  farklıysa (ör. ayna henüz çekilmedi ya da kasa eski listeyle kaldı) rapor bunu **alan farkı (fiyat)** olarak engelleyen
  satır yapar, şube `panel`'e alınamaz.

### Dosyalar ve testler

`src/lib/menu/gecis-raporu.ts` (saf: gövde, saklanan rapor, şart, metinler), `src/server/asilpos/menu-rapor.ts`
(çekirdek ve kartın verisi), `src/app/api/panel/pos/menu/rapor/route.ts` (uç), `src/server/actions/menu-kaynagi.ts`
(eylem), `src/app/panel/subeler/[id]/menu-kaynagi-card.tsx` (kart). Testler: `tests/menu-gecis-raporu.test.ts` (saf ve
kaynaktan) ve `tests/menu-gecis-raporu-db.test.ts` (gerçek Postgres'te uçla ve eylemle: imzasız ve yanlış imza 401, başka
şubenin anahtarı 409, bozuk gövde 400, 413, 429, saklama; raporsuz, engelli, eski raporda ve `karma` değilken "Menüyü tamamen panelden al"
reddedilir, engelsiz ve taze raporda kabul; geri alma; ikiz engeli kasa `panel`'i bildirene dek sürer; kartın verisi).

## Kasada var, panelde yok (HER-ÜRÜN, kasa K7; 3 Aralık 2026)

**Neden.** Sahibin isteği: "kasalardaki her ürün Asil yönetim panelinde görünsün, her şey bağlı olsun". Kasada elle
açılmış (kaynağı boş) ürün panelde bilinmez: adı ve fiyatı yalnız kasadadır, gün sonu satırı panelde ancak adla eşlenir.
Kasa (K7, kasa deposunun `docs/03-ENTEGRASYON.md` §4.13) bu ürünlerin listesini gün sonu gövdesinin yalnız ekleme alanı
`localProducts` ile gönderir: `{ version: 1, at, total, truncated, twins, items: [{ id, name, category, posNames, price,
priceL, kdv, active, hidden, twin }] }` (fiyatlar TL; `posNames` gün sonu satırının adları, iki boyluda M ve L; `twin`
aynı adlı siteli ya da panelli kopyası). **Kasa hiçbir ürünü değiştirmez, panel de kasaya hiçbir şey yazmaz.**

- **Saklama:** gün sonu ucu (`handlePosDay`, gün yazıldıktan sonra) alanı okur (`readLocalProducts`,
  `src/lib/asilpos/yerel-urunler.ts`) ve şubenin son listesini `integration_state` › `pos_yerel_urunler:<şube>`'ye yazar
  (`src/server/asilpos/yerel-urunler-kayit.ts`); daha eski anlı liste yenisini ezmez. Alan yoksa (eski kasa) saklanan liste
  kalır; bozuksa gün yine 200, liste yazılmaz, günlükte uyarı. Boş liste "yerel ürün yok" demektir. Göç yok.
- **Ekran:** Ürünler › **Kasada var** (`/panel/urunler/kasada`; yalnız yönetici; düğme yalnız panele alınacak ya da bağlanacak ürün varken, sayıyla;
  ⌘K'da "Kasada var, panelde yok"). Seçili şubenin (Tümü'de her kasalı şubenin) listesi panelle karşılaştırılır
  (`kasadaVarSatirlari`): bütün satır adları POS adı hafızasında bir ürüne ya da HİZMET'e bağlı ürün listede yok (sayılır);
  ikizli ürün eylemsiz ("İkizi var": satır adları Satışlar › Ürünle eşleştir'den ikizin panel ürününe bağlanınca düşer;
  kasada yerel kopyayı gizlemek düşürmez, çünkü kasa gizli yerel ürünü de listeye koyar ve ikiz bilgisi gizlilikten
  bağımsızdır: MARINA-İKİZ'den sonra Marina'da bu satırlar kalabilir); panelde aynı adlı ürün varsa **Bağla** (pasif ürün
  "(pasif)" diye yazılır, onay penceresi uyarır); yoksa **Panele al** (panelde benzer adlı ürün varsa, "Magnolya" ↔
  "Magnolia", pencere uyarır). Kasanın geçiş raporundaki "Kasada var, panelde yok" satırları (siteden gelmiş, panelin şubeye listesinde
  olmayanlar) aynı kartta, Site menüsü › Yalnız sitede bağlantısıyla. Liste gelmemiş şubede boş durum.
- **Panele al** (`paneleAl`): ad (büyük harfli kasa adı sözcük başı büyük önerilir, değiştirilebilir), kategori (kasanın
  kategori adıyla aynı ya da benzer panel kategorisi; yoksa seçilir), boylar (iki adlıda M ve L, tek adlıda Tek;
  değiştirilebilir). Fiyat kasanın listesindendir (istemciden alınmaz). Ürün Yeni ürün'ün kuralıyla açılır (menü kilidi,
  sonra yeni ürün kilidi; reçete boş), kasanın satır adları POS adı hafızasına yazılır ve o adlarla gelmiş ürünsüz satırlar
  ürüne bağlanır. **Şube:** kasası menüyü siteden (sitesiz şubede kendisinden) alan şubede ürün o şubenin menüsüne girer
  (kasa panelin listesini okumaz, hiçbir şey değişmez); menüyü panelden de alan (geçiş dönemi ya da panel) şubede şubesiz
  açılır: menüye girseydi kasada aynı ürünün panelli ikizi açılırdı. Alınmaz: ikizli ürün, panelde aynı adla (boyu ne
  olursa olsun) olan ürün, listede olmayan ürün, değişmiş satır adı ve **POS adı hafızasında zaten bir ürüne ya da
  HİZMET'e bağlı satır adı** (kilit altında yeniden okunur: hafızası yeni ürüne taşınır, aynı ürün ikiye bölünürdü; bayat
  sayfa, iki sekme, Tümü'de iki şubenin aynı adı). Pencere yalnız bağsız satır adlarını gönderir; bir satırı bağlıysa
  uyarır. Kasada Tükendi ya da gizli ürün panelde aktif açılır ama müşteri menüsünde (QR, `showOnMenu`) gösterilmez.
  İşlem geçmişinde "Yeni ürün (kasadan)".
- **Tuzla ve Marina:** POS adı hafızası tektir (şubeye göre değil). Panele al ve Bağla o adla gelmiş **her şubenin**
  ürünsüz satırını bağlar; bildirim ve İşlem geçmişi "N tanesi başka şubenin" diye yazar. Öbür şubenin aynı adlı yerel
  ürünü de bundan sonra "bağlı" sayılır ve onun listesinden düşer, ama ürün o şubenin menüsüne girmez ve fiyatı ilk
  alındığı şubenin kasa fiyatıdır: öbür şubede satılıyorsa ürün kartından şubesi ve fiyatı eklenir.
- **Kip geçişi:** menüyü siteden alan şubede Panele al ürünü o şubenin menüsüne koyar. Şube ileride karma ya da panel
  kipine geçince kasa bu ürünü "Panelde var, kasada yok" diye açar ve yerel ürünün panelli ikizi olur (karma şubede
  şubesiz açmanın gerekçesiyle aynı); geçişten önce kasanın geçiş raporundaki ikizler yerel kopya ile birleştirilir
  (MARINA-İKİZ'deki gibi).
- **Bağla** (`yereliBagla`): bağsız satır adları aynı adlı panel ürününe (M adı M'ye, L adı L'ye; tek adlıda o adın tek
  ürünü ya da Tek boyu); bulunamazsa Satışlar › Ürünle eşleştir'den elle. İşlem geçmişinde "Kasa ürünü bağlandı".
- **Sürüm uyumu ve geri alma:** eski kasa alanı göndermez (ekran boş durum); eski panel alanı atar. Kod geri alınır,
  `integration_state` satırları zararsız durur. Panele alınan ürün sıradan panel ürünüdür (Ürünler'den pasifleştirilir).
- Dosyalar: `src/lib/asilpos/yerel-urunler.ts` (saf), `src/server/asilpos/yerel-urunler.ts` (çekirdek),
  `src/server/actions/kasada-var.ts` (eylemler), `src/app/panel/urunler/kasada/` (ekran). Testler: `tests/her-urun.test.ts`,
  `tests/kasada-var-db.test.ts`, `tests/asilpos-durum-db.test.ts` (gün sonu ucundan saklama).

## Mağaza stok belgeleri: geliştirici sözleşmesi (KP-45, 11 Aralık 2026)

Mağaza şubesinde stoğun defterini kasa tutar, sayım, mal kabul ve stok çıkışı panelde belge olarak yapılır ve kasa onaylı
belgeyi alıp uygular; kasa ile sözleşme [MAGAZA-STOK-SOZLESME.md](MAGAZA-STOK-SOZLESME.md)'de. Panelin uçları (KP-46b): belge listesi, kasanın
bildirimleri ve stok özeti `/api/panel/pos/stok/…` altında ([MAGAZA-STOK.md › Kasa uçları](MAGAZA-STOK.md#9-kasa-uçları-kp-46b));
perakende şubede aşağıdaki "Kasadan mal girişi" uçları 409 `perakende_sube` döner.

## Mağazada deneme bitince sayımlar ve mal kabuller (24 Aralık 2026)

Mağazanın kasası deneme kipindeyken de sayım, mal kabul, stok çıkışı ve depo transferi yapılır. Panel bunları deneme bitince
gerçek stok olarak devralır: yalnız deneme satışları silinir, belgeler kalır, sayımın beklenen miktarı ve farkı
silinen satışlara göre düzelir. Onaylanmamış ya da kasada uygulanmamış sayımın farkı yeniden hesaplanır, yetkili onu yeniden
onaylar. Depoya bölüm seçilerek okutulan mal deneme bitince o bölümlerde görünür; deponun toplamı değişmez. Bu sırada o depoda
gerçek bir mal kabul, çıkış, transfer ya da sayım yapıldıysa deneme malı "Bölümsüz"de kalabilir; o zaman İşlem geçmişi bunu
söyler: depo bölüm bölüm sayılınca yerleşir. Bunların hepsi, kasanın bunu kullanan sürümüyle açılır; o sürüm gelene kadar
panel denemeyi bitirmeden beklemeyi söyler. Sürüm gelince sayımın onayı ve denemede uygulanan belge, deneme bitince kalacağını
yazar; gerçek stok olan belgede "Deneme sırasında girildi" notu ve tarihi durur. Mağazanın açılış sayımı yoksa yönetici ilk
gerçek tam sayımı açılış sayımı olarak işaretleyebilir ([MAGAZA-STOK.md](MAGAZA-STOK.md) › Açılış sayımı olmayan ilk sayım).

## Kasadan mal girişi (ST1-4b)

4 Aralık 2026. Faturası panele gelmeyen şubede (Marina; ileride dışarıya satılan işletmeler) personel teslim aldığı malı
kasadan stoğa yazar; panelde aynı iş Stok sayımı › Mal girişi'ndedir ([STOK-DEFTERI.md](STOK-DEFTERI.md) §10a). İki uç da
yalnız şubenin kasa anahtarıyla imzalıdır (öteki AsilPOS uçlarıyla aynı imza), oturumla açılmaz, önbelleğe alınmaz. **Eski kasa
bu uçları çağırmaz; hiçbir eski alan ya da yol değişmedi.** Kasa tarafı (kasanın Mal girişi
ekranı ve kuyruğu) kasa deposunda yayındadır.

### Malzeme listesi: `GET /api/panel/pos/stok/malzemeler?sube=<şube>`

Yanıt `{ version: 1, now, faturali, items: [{ id, name, category, units: [{ unit, factor }] }] }`: etkin malzemeler ada göre; `units`
önce sayım birimi (KG, LT, ADET…; `factor` malzemenin kendi birimine çarpan, ör. KG → gr 1000), sonra malzemenin kendi birimi
(`factor` 1). **Fiyat ya da tutar yok.** `faturali: true` şubenin faturalı olduğunu söyler (şubenin stok kipi seçildiyse ondan,
seçilmediyse şubeye son 62 günde fatura geldiyse; ST1-4c, alanın adı ve türü değişmedi): kasa, panelin formu gibi
"faturayla gelen mal burada yeniden girilmez (iki kez sayılır)" uyarısını gösterir. 503 anahtar yok, 401 imza, 409 `wrong_branch` (sorgudaki şube anahtarınki değil).

**Aynı gün fatura kalemi: `?sube=<şube>&v=2`** (27 Aralık 2026). Panelin formu, seçili gün o malzemenin fatura kalemi deftere
girdiyse satırda uyarır ([STOK-DEFTERI.md](STOK-DEFTERI.md) §10b). Seviye 2'yi söyleyen kasaya (`v`'nin kuralı
[Ürün maliyetleri](#ürün-maliyetleri-get-apipanelposurunler)'ndekiyle aynı) aynı uyarının verisi yanıtın sonuna eklenir:

```json
"faturaKalemleri": [ { "gun": "2026-12-27", "malzemeler": [57] }, { "gun": "2026-12-26", "malzemeler": [] } ]
```

- Hep iki gün: panelin iş günü ve bir önceki gün, yeniden eskiye. Kasada yeni giriş yalnız bu günlere yazılır (daha eski gün
  kasada bekleyip geç gelen giriştir; onun için uyarı yok). `malzemeler`: `items`'taki
  malzemelerden o gün deftere fatura kalemi girmiş olanların kimliği, artan ve tekil.
- **Boş dizi "o gün fatura kalemi yok", alanın hiç olmaması "bilinmiyor" demektir**; ikisinde de uyarı çıkmaz.
- Gün ve kimlikten başka hiçbir şey gitmez: tedarikçi, fatura numarası, miktar, tutar ve kalem sayısı yok. Uyarıyı kasada mal
  girişi yapabilen görür (kasanın `stok.yonet` yetkisi); panelin formunda da mal girişi yapabilen herkes görür.
- Kaynak panelin formunun ve asistanın kartının okumasıdır (`entryInvoiceLineDays`, `src/server/stok-girisi-denetim.ts`). Bekleyen,
  çarpanı şüpheli, şubesi seçilmemiş fatura ve iade sayılmaz; "Stoğa ekle" ile kabul edilen fatura kabul gününde uyarır.
- **Uyarı listeyi hiç bozmaz:** fatura okuması öbür okumaların yanında koşar ve en çok 4 saniye beklenir. Düşerse ya da süre
  dolarsa liste aynen gider, alan olmaz; günlüğe kimliksiz tek satır düşer. Süresi dolan sorguyu veritabanı da keser
  (`statement_timeout`): yarım kalan okuma bağlantı tutmaz, öbür istekleri bekletmez.
- Seviye söylemeyen kasada yanıt bayt bayt eskisidir ve faturalar okunmaz. Giriş ucunun gövdesi değişmedi: uyarı kayda, kuyruğa ve
  panele yazılmaz, girişi engellemez.
- Liste kasada en çok 5 dakika eskidir: o arada gelen fatura "Listeyi yenile"ye dek uyarı vermez.

### Giriş: `POST /api/panel/pos/stok/giris?sube=<şube>`

Gövde (JSON, en çok 16 KB, bilinmeyen alan 400):

```json
{ "sube": "marina", "gun": "2026-12-08", "anahtar": "<kasanın kaydının kimliği, 8–80>", "kisi": "Ayşe",
  "kalemler": [{ "malzeme": 12, "miktar": 2, "birim": "KG", "carpan": 1000 }], "tedarikci": "Toptancı", "not": "sabah teslim" }
```

- `gun` girişin ait olduğu iş günü: bugünden en çok **14 gün** geriye; ileri tarih ve daha eskisi 400 `field: "gun"`
  (`posDayAccepted`; aşağıda **Geç gelen giriş**). Gün sayılmışsa, yani
  şubenin mühürlenmiş stok dönemindeyse (yönetici dönemi bugün mühürlediyse dünkü gün) ya da açık dönemin başından önceyse,
  14 günden eski olsa da 400 `field: "donem"`: o döneme kayıt yazılmaz; o dönemin sayımı o günkü hareketi zaten içerir (gelen mal sayıldı,
  çıkan mal sayımda yoktu), yeniden girilmez; hareket sayımdan sonra olduysa panelde bugünün tarihiyle girilir. Kasa her 400'ü
  kalıcı ret sayar (yeniden denemez) ve bu alana kendi metnini gösterir (sayılan mal yeniden girilmez, sonradan gelen panelden
  bugünün tarihiyle girilir).
- `kalemler` 1–40; `birim` ve `carpan` malzeme listesindeki çiftlerden biri olmalı (değilse 400 `field: "birim"`; malzeme listesi
  eskiyse kasa listeyi yeniler); bilinmeyen ya da kullanımdan kaldırılmış (pasif) malzeme 400 `field: "malzeme"`. **Tutar alınmaz:** giriş son alış fiyatıyla değerlenir.
- `anahtar` tekrar güvencesidir: aynı kayıt yeniden gönderilirse 200 `{ ok: true, kayit, tekrar: true }` döner, ikinci kayıt açılmaz
  (yolda kalan yanıt için kasa aynı anahtarla yeniden dener). Tekrar **her denetimden önce** yanıtlanır: dünkü kabulün ertesi gün
  ya da birim değiştikten sonra gelen yeniden denemesi de 200 `tekrar: true` alır, 400 değil. Boş `tedarikci`, `not`, `kisi` yok sayılır.
- Sıra: 503 anahtar yok · 413 gövde büyük · 401 imza · 409 sorgudaki şube · 429 şube başına dakikada 12'den çok (`Retry-After: 60`) ·
  400 `{ error: "invalid", field }` · 409 gövdedeki `sube` anahtarınki değil · 200 `{ ok: true, kayit, tekrar }`.
- **Geç gelen giriş** (28 Aralık 2026). Kasa bugüne ya da düne yazar; panel ya da internet kapalıyken giriş kasada bekler ve
  kendi günüyle gelir. Önceden panel yalnız bugünü ve dünü alıyordu, iki günden uzun kesintide girişler kalıcı reddediliyordu.
  Kasada değişiklik gerekmez. Geç giriş yöneticinin panelden aynı güne yazdığı giriş gibidir: aynı dönem denetimi (sayılmış,
  mühürlü döneme yazılmaz), aynı değerleme (o günden önceki son alış fiyatı); defter, eldeki stok ve maliyet her okumada
  yeniden hesaplandığı için kendiliğinden düzelir, kasa raporuna ve giden e-postalara girmez. İki günden geç gelen girişin işlem
  geçmişi satırı kaç gün geciktiğini yazar; aynı malzeme aynı miktarla o günden bugüne **panelden de** girilmişse (mal girişi ya
  da artı düzeltme) "iki kez sayılmış olabilir" der (kasanın notundan önce yazılır: uzun satır kesilirse not kısalır). Panelin bir kaydı yalnız bir geç girişle eşleşir (`paneldeAyni`). Giriş yine yazılır (iki ayrı teslim olabilir), fazlasını yönetici iptal eder.
- Kabul edilen giriş `stock_entries`'e `source: "kasa"`, yazan "Kasa · <kişi>" ile düşer; işlem geçmişinde "Mal girişi" satırı
  şubesiyle. Panelde yönetici iptal edebilir. Gelir-gider ve sayım değişmez.

Kod: sözleşme `src/lib/asilpos/stok-girisi.ts`, işleyici `src/server/asilpos/stok-girisi.ts`, ortak yazım çekirdeği
`src/server/stok-girisi.ts` (panelin eylemiyle aynı denetimler); testler `tests/stok-girisi-kasa-db.test.ts`, geç gelen giriş `tests/kasa-gec-mal-girisi-db.test.ts`, aynı gün uyarısı
`tests/kasa-fatura-uyarisi-db.test.ts` ve `tests/fatura-uyarisi-tek-kaynak-db.test.ts` (form, kart ve kasa ucu aynı yanıtı verir).

## Güvenlik ve KVKK

- İmza laffogato.net bağlantısınınkiyle aynı kural ve aynı kod (`src/lib/karaoke/signature.ts`): `x-laf-timestamp`
  (unix saniye), `x-laf-signature: v1=<hex>`, HMAC-SHA256(zaman, yöntem, yol, sıralı sorgu, gövdenin SHA-256'sı),
  ±5 dakika, sabit süreli karşılaştırma. Yol ve sorgu imzanın içindedir: bir ucun imzası öteki uçta, bir şubenin imzası
  öteki şubede geçmez. Altı ucun vektörleri (`/api/pos/gun`, `/api/panel/pos/urunler`,
  `/api/panel/pos/modpos-gunler?sube=marina`, `/api/panel/pos/devir?date=2026-11-22`,
  `/api/panel/pos/gider-kategorileri`, `/api/panel/pos/personel?sube=marina`) `tests/asilpos.test.ts`'te, seviyeli iki isteğin vektörleri
  (`/api/panel/pos/urunler?sube=marina&v=2`, `/api/panel/pos/stok/malzemeler?sube=marina&v=2`) `tests/kasa-cevap-seviyesi.test.ts`'te
  sabit; AsilPOS'un `tests/signature.test.ts`'i aynılarını sabitler.
- Gövdede ad, kullanıcı ya da müşteri kimliği ve telefon yoktur. Tek istisna personel bağlantısı (LM-4b): ad gitmez;
  yalnız personel kimliği (`workedStaffRefs`, `s:<maaş satırı>`; o gün var olup olmadığı, saat yok). Ödenmezde yalnız
  kişinin türü gelir (`personKind`: personel, müşteri, patron); kim olduğu gelmez (KVKK). İadelerde `name` ödeme
  türünün adıdır, kişi değil. İkram, iptal ve iade nedenleri serbest metindir (en çok 200 karakter saklanır) ve yalnız
  yöneticinin verisinde kalır; personele giden Kasa bandı yalnız Z'yi, Zayi'nin günü AsilPOS ikramının yalnız adını ve
  adedini taşır; ödeme kanalları yalnız yöneticinin Komisyon & hakediş'inde. Sürüm geçmişi aynı beyaz listeden geçmiş
  gövdeyi saklar. Kasa hareketlerinde (Faz 3) hareketi yazan kişi gelmez: "Kasadan çıkanlar"ın satırı ve Aylık
  harcamalar kaydı "AsilPOS" adıyla yazılır; açıklama ve açılış farkının nedeni serbest metindir (en çok 200 karakter).
  Tek istisna teslimin alıcısıdır (sahibin kararı, 25 Kasım 2026): paranın verildiği kişinin yalnız adı gelir ve satırın
  "Kime"si olur; AsilPOS'un kullanıcı kimliği gelmez.
- Maliyet, devir ve gider kategorileri uçları yalnız imzayla açılır; personel maliyet ve kâr görmez. Kategori ucu tutar
  taşımaz.
- Eski kasa dönemi ucu yalnız imzayla ve yalnız AsilPOS'un şubesi için açılır; kişi adı, kasa ve sayım rakamı taşımaz.
- Personel ucu yalnız imzayla ve yalnız AsilPOS'un şubesi için açılır; maaş satırının adı ve bağlı hesabın görünen adı
  gider, maaş, e-posta ve ay gitmez.
- Gün sonu fotoğrafı ucu (GF1) yalnız imzayla açılır, şube anahtardan; gövdede kişi olarak yalnız kasiyerin adı
  (`gonderen`, isteğe bağlı, en çok 80 karakter) gelir ve fotoğrafın etiketine yazılır. Fişin görseli panelin öbür
  fotoğraflarıyla aynı özel depoda, aynı erişim ve saklama kurallarıyla durur ([FOTOGRAF.md](FOTOGRAF.md) › Gizlilik).
  Günlüğe görsel, ad ve istek kimliği yazılmaz.
- Kasadan mal girişi ucu (ST1-4b) yalnız imzayla açılır, şube anahtardan; kişi olarak yalnız girişi yapan personelin görünen adı
  (`kisi`, isteğe bağlı, en çok 60 karakter) gelir, kaydın yazanına ("Kasa · Ayşe") ve işlem geçmişine yazılır; günlüğe ad ve
  kalem yazılmaz. Malzeme listesi fiyat ve tutar taşımaz; seviye 2'nin fatura kalemi alanı yalnız gün ve malzeme kimliğidir
  (tedarikçi, numara, miktar, tutar ve kalem sayısı yok).
- Yedeğe üç tablo (`pos_daily_sales`, `pos_day_reports`, `pos_day_revisions`) kendiliğinden girer (gizli sütun yok). `db:reset` ürünleri baştan yüklediği için günlük satırlar da
  silinir (ürün kimliklerine bağlı); gün sonu özetleri kalır.

## Sorun giderme

| Yanıt | Ne yapılır |
|-------|------------|
| `503 not_configured` | Panelde `ASILPOS_SYNC_SECRET` yok, 32 karakterden kısa ya da sitenin `KARAOKE_SYNC_SECRET`'ıyla aynı: ayrı bir değer ekleyip yeniden yayınlayın (kart nedenini yazar) |
| `401 unauthorized` | İki taraftaki anahtar aynı mı (AsilPOS'ta `LAFMALIYET_SYNC_SECRET`), kafedeki makinenin saati doğru mu (±5 dakika)? Kart son anı ve sayacı gösterir; yabancı bir istek de olabilir, sonra başarılı gönderim geldiyse bağlantı çalışıyor |
| `413 too_large` | Gövde 256 KB'ı aştı; AsilPOS'un gönderdiğine bakın |
| `400 invalid` + `field` | Gövde sözleşmeye uymuyor; `field` ilk sorunlu alanın yolu (`date`: ileri ya da bozuk gün, `lines.5.posName`: aynı ad iki kez). AsilPOS kendisi yeniden denemez: düzeltilince AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder. Kart o günün reddini alanıyla, gün yeniden gelene kadar gösterir |
| `409 z_conflict` + `date`, `zNo` | O güne panelde başka bir Z no ile (`zNo`) yazılmış gün sonu var; hiçbir şey yazılmadı, yeniden deneme de 409 alır. Bir tarihte bir Z olur: paneldeki doğruysa AsilPOS'taki fazla günü düzeltin; AsilPOS'taki doğruysa yönetici Ayarlar › AsilPOS (kasa)'da **Bu günün AsilPOS kaydını sil**'e basar (parolayla; o günün özeti ve satırları tek işlemde silinir), **sonra AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder'e basılır** (AsilPOS reddedilen günü kendisi yeniden denemez). Kart reddi gününe göre iki Z'siyle, silindikten sonra "AsilPOS'tan Gönder bekleniyor" diye gösterir |
| `500 server_error` | Panel yazamadı (veritabanı); AsilPOS yeniden dener. Sürüyorsa Vercel günlüğünde `[asilpos]` |
| `503 tasiniyor` | Panel yeni sunucusuna taşınıyor, birkaç dakika kayıt almaz; AsilPOS yeniden dener, bir şey yapılmaz |
| Günlükte `[asilpos] okunamayan alanlar yazılmadı: <gün> okc (provider: invalid_type)` | Gün yazıldı ama `okc` alanı sözleşmeye uymadığı için yazılmadı (satır alan adını ve zod hata yolu ile kodunu söyler, DEĞER yazmaz). `okc` yoksa raporda yazarkasa rakamları ve Z no eksik görünür; AsilPOS düzeltilince günü yeniden gönderin |
| Günlükte `[asilpos] okc.provider tanınmıyor, diger sayıldı` | AsilPOS panelin tanımadığı bir yazarkasa adı gönderdi: gün ve `okc` yazıldı, sağlayıcı `diger`, ham ad `providerRaw`'da. Ayrı mali Z basan cihazsa (`zReport: true`) Z fotoğrafı istenir; ada özel metin için sağlayıcı `OKC_PROVIDERS`'a eklenir |
| Tuzla'nın geçmiş günlerinde yazarkasa alanı ve "Yazarkasa: AsilPOS'ta cihaz belgesi yok" notu | TK1 düzeltmesinden önce gelen Tuzla günlerinde `provider: "tokenkablo"` panelce tanınmıyor, `okc` yazılmadı ve sürüm geçmişine de girmedi. Panel bunu kendiliğinden geri getiremez: o günler için **kasadan yeniden gönderim gerekir** (AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder). Bundan sonraki günler kendiliğinden tam gelir |
| Kasa raporunda bant yok | Geçiş günü seçilmedi ya da gün ondan önce (bilerek: deneme günü Kasa'ya girmez); o günün gönderimi gelmedi (AsilPOS'un giden kutusu; kart gelmeyen günleri listeler) ya da gün başka (05:00 kuralı) |
| Satışlar'da AsilPOS satırı yok | Geçiş günü seçilmedi ya da ay ondan önce (deneme satırları yalnız Ayarlar kartında); geçiş ayında liste ayın sonuna kadarsa AsilPOS o ay sayılmaz (Satışlar'ın uyarısı; listeyi artık yüklemek mümkün değil, MK4-c) |
| Satışlar "Eski kasa ürün listesi sayılmıyor" | Ayın tamamı geçiş gününden sonra: o aya eskiden yüklenmiş liste hesaba girmez (silinmez, durur) |
| AsilPOS'ta eski kasa günü eksik (`modpos-gunler`) | Geçiş günü boşsa dönem yok (`days: []`). Gün geçiş gününden önce olmalı. Marina seçiliyken o günün kasa raporu ya da kapanmış föyü olmalı (Ay rakamına yedek'e bakılmaz). Kasası açık kalmış föy gitmez; ertesi sabahın kesin föyü gelince gider. Föy gününde indirim `null`'dır ("indirim bilinmiyor"). Ürün bloğu yalnız eski aylarda yüklenmiş listelerden gelir; eski kasa ürün listesi yüklemesi MK4-c'de kalktı, yeni liste yüklenemez. Bloğun son günü yanlışsa (liste şubenin kendi kaydından önce yüklendi, öteki şube aynı aya bu kayıttan önce yükledi: ortak kayıt artık onun günü) panelden düzeltilemez; kayıt değeri sahibin onayıyla tek seferlik veri düzeltmesi ister (aynı kayıt AsilPOS'un sayıldığı ilk günü de belirler). Kasa iş günü başına bir kez ve panelin işareti değişince çeker; kasada elle çekim düğmesi yok |
| AsilPOS satırı ürünsüz | Ayarlar › AsilPOS kartında Bağla, Satışlar'da eşleştir ya da ürünü Ürünler › Site menüsü'nde sitenin kalemine bağla; kayıtlı günler yeniden gönderim olmadan bağlanır |

## Dosyalar

| Dosya | Görev |
|-------|-------|
| `src/lib/asilpos/day.ts` | Gövdenin şeması (beyaz liste; Faz 2 alanları bozuksa yok sayılır), okunması ve hata alanı, ürünün bulunma sırası (saf) |
| `src/lib/asilpos/gun-ayrinti.ts`, `src/app/panel/kasa/asilpos-day-card.tsx` | Faz 2 ayrıntısı: yazarkasadan geçmeyen, ödeme iptalleri, iptal edilen kalemler, yazarkasa Z no, KDV, gönderim ve düzeltme (gün görünümü kartı ve gün sonu e-postası; saf) |
| `src/lib/asilpos/request.ts` | Anahtar ve imzalı isteğin denetimi (saf; `node:crypto`, yalnız sunucu) |
| `src/lib/asilpos/secret-rules.ts` | Anahtarın en kısa uzunluğu (Şube ayarları kartı da okur; tarayıcı `request.ts`'i içe aktarmaz, CSP: [DEPLOY.md](DEPLOY.md) › Güvenlik başlıkları) |
| `src/lib/asilpos/prefill.ts` | Z → Kasa formunun alanları (`CashPrefill`), bandın metni, harcama ve teslimin bilgi satırı, kartla bahşiş ve cari tahsilatı, yazarkasadan geçmeyen ödeme (`AsilposDay.offDevice`; saf) |
| `src/lib/asilpos/diffs.ts` | Gönderilmiş raporun AsilPOS'tan farklı yazılanları ve metni (saf) |
| `src/lib/asilpos/costs.ts` | Maliyet listesinin beyaz listesi (saf) |
| `src/lib/asilpos/switch.ts` | Geçiş gününün kuralları (saf): AsilPOS günü mü, ayın kaynağı, eski kasa ürün listesi sayılır mı, AsilPOS'un sayıldığı ilk gün, değişen aylar, onay penceresinin listesi |
| `src/lib/asilpos/kasa.ts` | Metinlerde kasanın adı (saf; B11): ayın kasası (`monthKasa`, `periodKasa`), bugünün kasası ve kasadaki fiyatın elle değişip değişmediği (`tillScope`, `tillPriceManual`) |
| `src/lib/sales-source.ts`, `src/components/panel/sales-source-line.tsx` | Ayın satış kaynağı (saf; ux-sade §10): eski kasa raporu, AsilPOS, geçiş ayı, ileride eski kasa bağlantısı; başlığın altındaki satır |
| `src/server/data/till-scope.ts` | Bugünün kasası (iş günü + geçiş günü) ve Kasaya işle okuyucularının süzgeci (B11) |
| `src/components/panel/kasa-text.tsx` | Sayfa başlığının günün kasasına göre metni (beklerken ve geçiş günü boşken eski kasanınki; B11) |
| `src/lib/asilpos/sales.ts` | AsilPOS ay toplamlarıyla eski kasa ürün listesinin birleşmesi (her gün tek kaynak), ayın kaynağı ve Satışlar'ın bandı, eski kasa ürün listesi satırı kuralı (saf) |
| `src/server/data/asilpos-sales.ts` | Sayılan günlerin ay toplamları ve gün sonları; veri kümesi için birleştirme |
| `src/server/asilpos/rematch.ts` | Ürünsüz satırların sonradan bağlanması (site kalemi, POS adı) |
| `src/lib/asilpos/ikram.ts`, `src/server/data/asilpos-ikram.ts` | İkramın kuralı (her gün tek kaynak, ürün ikramının reddi, e-postanın karşılaştırması; saf) ve okuyucusu (veri kümesi, Zayi'nin günü, kasa özeti) |
| `src/lib/commission/report.ts` (`asilposMonth`, `asilposSales`), `src/lib/commission/channels.ts` (`asilposChannel`), `src/server/data/commission.ts` | Ödeme kanallarının Komisyon & hakediş'e girmesi |
| `src/lib/asilpos/status.ts` | Durum satırının biçimi, retlerin metni, Ayarlar kartının özeti, retlerin zil satırı (`rejectionBells`), gelmeyen günler (saf) |
| `src/server/bell/asilpos.ts` | Reddedilen gün sonunun zil satırı (yalnız yönetici, Sistem başlığı) |
| `src/server/asilpos/status.ts` | Ucun sonucu durum satırına (`handlePosDay`, imzasız sayaç), geçiş günü okuyucusu, kartın verisi |
| `src/server/asilpos/admin.ts` | Geçiş gününün yazımı ve günün silinmesi (çekirdekler, rol denetimi) |
| `src/server/actions/asilpos.ts` | Ayarlar'ın iki eylemi (yönetici; silme parolayla) |
| `src/app/panel/ayarlar/asilpos-card.tsx`, `asilpos-client.tsx` | Ayarlar › AsilPOS (kasa) |
| `src/components/sube-islemleri/gecis-gunu.tsx`, `kasa-anahtari.tsx` | Geçiş günü formu ve şubenin kasa anahtarı kartı: Asil yönetim paneli (Ayarlar › AsilPOS, Şube ayarları) ve Yönetim konsolu (Şube işlemleri) aynı bileşeni kullanır |
| `src/server/asilpos/ingest.ts` | Gün sonunun denetimi ve tek işlemde yazımı |
| `src/server/asilpos/products.ts` | Maliyet ucunun çekirdeği (maliyet modeli) |
| `src/lib/menu/pos-menu.ts`, `src/server/asilpos/menu.ts`, `src/app/api/panel/pos/menu/route.ts` | Kasanın menü ucu: kip, menü işareti, sorgu, içerik (saf); çekirdek ve kendini onarma; bağlantı yanıtının `menu` alanı |
| `src/server/actions/menu-kaynagi.ts`, `src/app/panel/subeler/[id]/menu-kaynagi-card.tsx` | Kipin seçimi (yönetici, site ↔ karma; panel kapalı): eylem ve Şube ayarları'ndaki kart |
| `src/lib/menu/branches.ts`, `src/server/actions/sale-item-branches.ts` | Hangi şubede satılacak: şube üyeliği, Şubesiz, müşteri menüsü seçeneği, bağsız kalemin şube fiyatı (saf); eylemler ([SUBE.md](SUBE.md#hangi-şubede-satılacak-ş-e4-30-kasım-2026)) |
| `src/lib/asilpos/modpos-gunler.ts`, `src/server/asilpos/modpos-gunler.ts` | Eski kasa dönemi ucu: isteğin denetimi, günün ve ürün bloğunun biçimi (saf); kasa raporu, föy ve eski kasa ürün listesinin okunması; her isteğin günlük satırı |
| `src/lib/asilpos/modpos-isaret.ts`, `src/server/asilpos/modpos-isaret.ts` | Eski kasa dönemi işareti (bağlantı yanıtının `modpos` alanı), günlük satırının biçimi, kasanın son çekimi (`pos_modpos_kasa:<şube>`; kartın şube satırı MK4-c'de kalktı) |
| `src/lib/asilpos/personel.ts`, `src/lib/asilpos/personel-istek.ts`, `src/server/asilpos/personel.ts` | Personel bağlantısı (LM-4b): listenin biçimi ve hesap başına tek öğe, kimliklerin sınıfı, AsilPOS'ta çalıştığı gün ve görünmeyen kişi (saf; motor okur, node modülü yok); uç isteğinin denetimi (imza: motorun ağacı dışında); maaş satırlarının ve hesap adlarının okunması |
| `src/server/data/daily-sales.ts` | `loadDailyProductSales` (gün gün; bugün okuyan yok) |
| `src/app/panel/satislar/page.tsx`, `sales-client.tsx`, `product-picker.tsx` | Satışlar'ın bandı, AsilPOS satırları ve eşleştirmesi, geçiş ayının yüklemesi |
| `src/app/panel/satislar/match-info.ts`, `match-info-tip.tsx`, `new-product-dialog.tsx` | Eşleştirmenin i açıklaması (metin, siteye bağlı şube kararı; saf), i düğmesi, "Yeni ürün aç" penceresi; ayrıca `src/app/panel/urunler/site/site-new-product.tsx` (Panelde ürün aç (siteden)) ve `sales-logic.ts` › `suggestNewProduct` |
| `tests/satis-eslestirme-ue2.test.ts`, `tests/satis-eslestirme-ue2-db.test.ts` | Eşleştirme açıklaması, yeni ürün önerisi, eski ürün (motor, döküm), AsilPOS satırının kalem kimliğiyle eşleşmesi; veritabanında eski ürün, yeni ürün aç ve siteden ürün aç |
| `src/lib/asilpos/gun-sonu.ts`, `src/server/asilpos/gun-sonu.ts` | Gün sonu otomasyonu: Kasa raporuna otomatik yazım ve birleştirme, gün sonu e-postası, günlük işin yakalaması; gün sonu tamda Banka POS (`bankPosAuto`) ve yazarkasa alanları (`okcAuto`), cihaz boşluklarının tam metni (`autoGaps`) |
| `src/lib/asilpos/foto.ts`, `src/server/asilpos/foto.ts`, `src/app/panel/kasa/asilpos-photo.tsx` | Gün sonu tam: personelin gün sonu fotoğrafı (istenen fotoğraflar, rapora bağlama, rapor yokken bekleme, Bugün'ün ve ay satırının durumu), fotoğraf ↔ AsilPOS karşılaştırması ve yöneticinin "Banka POS'a yaz"ı |
| `tests/asilpos-gun-sonu-tam.test.ts`, `tests/asilpos-gun-sonu-tam-db.test.ts` | Gün sonu tam: alanların okunması, Banka POS ve yazarkasanın otomatik değerleri ve eksiklerin metni, birleştirme, Pavo kartı, kart karşılaştırması, fotoğraf ↔ AsilPOS, Bugün, gün görünümü, e-posta; veritabanında 22.11 kabul günü, personelin fotoğrafı (sürüm ve sayan değişmez), Pavo'nun sonradan gelişi ve elle yazılan alanın korunması, "Banka POS'a yaz", sayımsız günün bekleyen fotoğrafı |
| `src/server/data/asilpos-day.ts` | Kasa raporunun okuyucusu (yalnız Z; `loadKasaAsilpos` ve ay görünümünün `loadKasaAsilposDays` yalnız geçiş gününden sonra), günün kanıtı (`kasaEvidence`) |
| `src/lib/asilpos/gun-fotografi.ts`, `src/server/asilpos/gun-fotografi.ts`, `src/app/api/panel/pos/gun-fotografi/route.ts` | Kasanın gün sonu fotoğrafı (GF1): gövde, tekrar güvenli yol ve kaynak işareti (saf); çekirdek (POST, GET, yanıttan sonraki okuma); uç |
| `tests/kasa-gun-fotografi.test.ts`, `tests/kasa-gun-fotografi-db.test.ts` | Kasanın gün sonu fotoğrafı: gövde, yol, etiket; veritabanında uçla yükleme, bağlama, güvenlik, sınırlar, okuma hattı |
| `src/app/api/pos/gun/route.ts`, `src/app/api/panel/pos/urunler/route.ts`, `src/app/api/panel/pos/modpos-gunler/route.ts`, `src/app/api/panel/pos/devir/route.ts`, `src/app/api/panel/pos/gider-kategorileri/route.ts`, `src/app/api/panel/pos/personel/route.ts` | Uçlar |
| `src/lib/asilpos/devir.ts`, `src/server/asilpos/devir.ts` | Kasa zinciri (Faz 3): bir günün devri (`nextOpening`; 200 yanıtı ve devir ucu) |
| `src/server/asilpos/categories.ts` | Gider kategorileri ucunun çekirdeği (personelin kategorileri; Faz 3) |
| `src/lib/asilpos/cash-moves.ts`, `src/server/asilpos/cash-moves.ts` | Kasa hareketleri → Kasadan çıkanlar (plan, kilit metni; eşitleme; Faz 3) |
| `src/app/panel/kasa/cash-form.tsx`, `page.tsx`, `late-report.tsx`, `cash-history.tsx`, `cash-summary.tsx` | AsilPOS gününde form (açılışta doldurma, Z bölümü, bilgi satırı), kayıtlı rapor ve günden güne farkları, geç rapor |
| `src/server/closed-days.ts` | Kapalı gün kanıtında AsilPOS'un gün sonu, satışlı gün sonunun kapalı işareti kaldırması (`onAsilposDaySaved`) |
| `src/server/data/cash-reports.ts` | `tillRows`: raporsuz AsilPOS gününün ay satırı (`asilposTillRows`) |
| `tests/asilpos.test.ts`, `tests/asilpos-db.test.ts` | İmza, gövde, ürün sırası, form ve kasa eşlemesi, geçiş günü, kartın özeti, altın gövde (`tests/fixtures/asilpos-gun.golden.json`: AsilPOS `tests/fixtures/lafmaliyet-gun.golden.json`'ın bayt bayt kopyası, şubeli); veritabanında yazım, idempotent değişim, Z çakışması (409), ağız ve uçlar |
| `tests/asilpos-satis.test.ts`, `tests/asilpos-satis-db.test.ts` | Her gün tek kaynak (özellik testi), birleştirme, model (tüketim, karaoke KDV'si), Satışlar'ın bandı, kapsam kuralı, sayılan ilk gün Marina'nın kendi kapsam kaydından; veritabanında geçiş günü boşken bayt bayt aynılık, geçiş ve AsilPOS ayları, kapsam, Tuzla'nın aynı aya ya da Aralık'ta yüklediği liste Marina'nın AsilPOS günlerini düşürmez (eski liste dahil), içe aktarma kartının günü yazılan şubenin ("Tümü"de Tuzla'nın), yükleme reddi ve kırpma, sonradan bağlama, silme engeli |
| `tests/asilpos-kasa.test.ts`, `tests/asilpos-kasa-db.test.ts` | Kasa raporunun AsilPOS'la uzlaşması (B09): farklı yazılanlar ve metinler, gün içinde çıkan, kapalı gün kanıtı, e-posta anahtarı, ay satırı, geç rapor ve fotoğraf kanıtı, kart; veritabanında geçiş günü boşken bugünkü gibi, kapalı işaretin kalkması, e-posta, geç rapor ve kartı |
| `tests/asilpos-komisyon.test.ts`, `tests/asilpos-ikram.test.ts`, `tests/asilpos-komisyon-ikram-db.test.ts` | Ödeme kanalları komisyona (B10, E-37) ve ikram tüketime (E-38): geçiş günü boşken bugünkü gibi, AsilPOS ayı, geçiş ayı, kanalsız ödeme, eksik gün; ikramın kayıtlı tüketime bir kez girmesi, panel ürün ikramının sayılmaması ve reddi, kasa özeti ve e-postası |
| `tests/asilpos-modpos.test.ts`, `tests/asilpos-modpos-db.test.ts` | Eski kasa dönemi: isteğin denetimi (503 / 401 / 400 / 409), günün biçimi, kaynak ve bilinmeyen indirim, kapanmış föy, KDV sırası, pencere, ürün bloğu (eksi satır eksi gitmez, toplam değişmez; son gün şubenin kendi kapsam kaydından); veritabanında Marina 13–21 Kasım 2026'nın rakamları (kasa raporu ve föy, öncelik, föy günü Ay rakamına yedek'ten bağımsız, panelin ay kuralı değişmez, açık föy, Tuzla ve geçiş günü sonrası dışarıda; Tuzla'nın aynı aya sonradan yüklediği liste Marina'nın bloğunu kaydırmaz) |
| `tests/asilpos-gun-alanlari.test.ts`, `tests/asilpos-gun-alanlari-db.test.ts` | Faz 2: alanların okunması (bozuk alan 400 almaz), hesap sözleşmesinin eşitlikleri, iptal → zayi, ikramın türü, Pavo hata kodu, yazarkasa Z no, gün gün KDV, Satışlar'ın sütunları ve denetimi, gün ayrıntısı ve e-posta; veritabanında saklama ve sürüm geçmişi |
| `tests/kabul-gunu-db.test.ts` | Kabul: Marina Kasım 2026 (eski kasa 13–21 + AsilPOS 22 Kasım, `tests/fixtures/kabul-gunu-2026-11-22.json`) gerçek yükleyiciler ve motorla: ciro, kart, nakit, indirim, ödenmez, fiş, KDV hariç 30.576,15, komisyon 495,49, 22 Kasım'ın kasası ve iptalleri; Faz 3: 23 Kasım'ın beklenen açılışı 1.279,50, 800,00'lık fişsiz harcama Kasadan çıkanlar'da bir kez |
| `tests/kasa-zinciri.test.ts`, `tests/kasa-zinciri-db.test.ts` | Faz 3: alanların okunması (bozuk alan ve takvimde olmayan an 400 almaz), devrin kuralı (eksi devir yok) ve otomatik raporun birleştirmesiyle aynılığı, hareketlerin planı, ayırma planı, kategori bekleyen harcama, kilit, açılış notu, gün görünümü; veritabanında 200'ün ve devir ucunun `nextOpening`'i (yeniden sayım yeni sayımı söyler), gider kategorileri ucu, hareketlerin satırları, sahiplenme, kaldırma, kilit ve tedarikçi ödemesi, sayılmaz olan günün ve silinen AsilPOS kaydının satırları, yöneticinin kaldırdığı kaydın geri gelmemesi |
| `tests/asilpos-durum-db.test.ts` | Kendi geçici veritabanında: durum satırı (200 / 400 / 409 / 401 / 413 / 500 / 503), güne göre açık retler (sonraki 200 ve başka günün 400 / 500'ü örtmez, aynı günün 200'ü kapatır), `counted`, günün silinmesi (yalnız çözdüğü 409'u kapatır), geçiş günü, Kasa okuyucusunun kapısı, eylemlerin parolası ve işlem geçmişi |
