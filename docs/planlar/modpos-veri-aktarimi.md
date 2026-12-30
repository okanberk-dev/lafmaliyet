# MK4-b: ModPOS'un görünen izleri ve verisinin panele alınması, tasarım (1 Aralık 2026)

Sahibin isteği (1 Aralık 19:20): "ModPOS ile ilgili verileri al ve tamamını, ModPOS ile ilgili ne varsa kaldır." Kasa tarafı
MK4-a'da (kasa deposu, #250) görünen izleri kaldırdı. Bu belge panel tarafının (MK4-b) ve en sondaki tablo silmenin (MK3)
tasarımıdır; **yalnız belge, kod ve veri değişmez**. Önceki bölümler:
[modpos-kaldirma.md](modpos-kaldirma.md) (Aşama 1 envanter, Aşama 2 canlı bağlantının kaldırılması, Aşama 3 tablo silme).
Dosya:satır envanteri ve test etkisi ek dosyada: [modpos-veri-aktarimi-envanter.md](modpos-veri-aktarimi-envanter.md).
Kod okundu: `main` @ `005f9bc3`. **Canlı veritabanına bağlanılmadı**; sayılar yerel kopyalardan ve koddan, "canlıda ölçülecek"
diye işaretli olanlar §9'da.

## 0. Bir bakışta

1. **Ay rakamları ModPOS tablolarını neredeyse hiç okumaz.** Gelir-gider'in eski ayları `months`, `sales_lines` ve
   `cash_reports`'tan gelir. ModPOS tabloları yalnız şunlarda okunur: kasaya giden `modpos-gunler` ucu, Kasa ekranının eski gün
   görünümü ve "Günden güne" listesi, Komisyonlar'ın markalı ödemesi ve **şube ayarı "ModPOS ay yedeği" açıksa** ay rakamı,
   Bugün şube kartı, Kasa ay satırı. Yani asıl kesinlik gereken yer kasaya giden uç ve Komisyonlar'dır (§1.2, §1.3).
2. **Hedef: panelin kendi yeni tabloları, `cash_reports` değil.** İçe aktarılan günler ve saklanan föyler `cash_reports`'a ya da
   `pos_day_reports`'a konursa ay rakamı, eksik gün hesabı, devir zinciri ve AsilPOS Z zinciri değişir (§2.1). Üç yeni tablo
   (`legacy_till_days`, `legacy_till_sheets`, `legacy_till_imports`; "eski kasa") eski tabloların birebir kopyasıdır; ürün listesi zaten
   `sales_lines`'ta olduğundan taşınmaz.
3. **Aktarım bir SQL göçüdür, betik değil:** kopyalar, kendi satır ve özet denetimini göçün içinde yapar; tutmazsa göç
   düşer, derleme durur, canlıda eski sürüm kalır. Yazan tek yol (içe aktarma ekranı) b2'den b4'e kadar iki tabloya birden
   yazar; eski tablolar b4'e kadar dokunulmadan güncel kalır, geri dönüş hep açıktır (§3).
4. **PR planı:** b1 görünen metinler → b2 tablolar, kopya, çift yazma → b3 okumalar yeni tablodan (eski yol karşılaştırma için
   durur) → b4 eski okumalar, çift yazma ve içe aktarma ekranı kalkar. Ardından MK3 (tablo silme) yalnız sahibin açık "evet"iyle (§5, §6).
5. **Doğrulama (§4):** kasaya giden uç `JSON.stringify` düzeyinde (bayt) aynı, işaret aynı, Kasa/Komisyon/Bugün okumaları aynı,
   bütün kapalı aylar tamsayı kuruş aynı, kapalı ay çıpası fikstür yeniden üretilmeden geçer. Hepsi canlı kopyada önce/sonra.
6. **Sahibe sorular (§8):** 6 soru, hepsinin önerisi var; hiçbiri ilerlemeyi bekletmez.

## 1. Keşif

### 1.1 Veri nerede duruyor

| Ne | Nerede | Yazan | Not |
| --- | --- | --- | --- |
| Saklanan kasa föyü (kasa günü başına bir satır; kişi adları, ödemeler, giderler, ham XML dahil) | `modpos_cash_sheets` (`schema.ts:3152`) | Hiçbiri: canlı çekim 29 Kasım'da kalktı | Yerel kopyada Tuzla 26 gün (9 Tem–25 Kas); `raw` sütunu eski föylerde boş olabilir |
| İçe aktarılan günler (ModPOS Patron arşivi: ciro, ödeme türleri, indirim, ödenmez, fiş, Z no, KDV) | `modpos_import_days` (`schema.ts:3194`) | Ayarlar › ModPOS geçmişi (`writeModposImport`, `modpos-gecmis.ts:233`) | Canlıda Tuzla 143 gün (9 Tem–28 Kas; `KALANLAR.md`); Marina'da var mı canlıda ölçülür (§9); yerel kopyalarda **boş** |
| İçe aktarma başlıkları (kim, ne zaman, dosya, özet; Geri al izi) | `modpos_imports` (`schema.ts:3224`) | Aynı ekran | `sales_lines.import_batch` aynı kimliği taşır |
| Ürün listesi (ay ay) | `sales_lines` + `months` + `integration_state` `sales.coverage*` | Satışlar'ın yüklemesi ve aynı ekran (`import_batch`) | **Zaten panelin tablosunda**; taşınmaz |
| Ay yedeği ayarı | `branch_settings` `grp='modpos'` (`groups.ts:203`), eski genel kayıt `settings.modposAyYedegi` | Şube ayarları | Yerel kopyada yalnız Marina satırı, `monthFallback:false` |
| Bağlantı durumu ve kira | `integration_state` `modpos`, `modpos.kira` | Hiçbiri (okunmuyor) | MK3'te silinir |
| Kasanın son çekimi | `integration_state` `pos_modpos_kasa:<şube>` | `noteModposKasa` (`modpos-isaret.ts:82`) | Ayarlar kartı okur; MK3'te silinir |
| Eski sabah işi adımı | `job_runs.steps` `modpos` | Hiçbiri | 90 gün tutulur (`job-health.ts:37`): **27 Şubat 2027'ye dek** görünür |
| Kasa kaynağı | `branches.pos_source = 'modpos'` (Tuzla, yerel kopyada) | Konsol | CHECK ve okuma kalır; sahip Tuzla'yı AsilPOS'a çevirir (§8) |

### 1.2 ModPOS tablolarını okuyan ve yazan her yol

| # | Yol | Dosya:satır | Okuduğu | Ne zaman okur | Ekran / hesap / uç |
| --- | --- | --- | --- | --- | --- |
| R1 | `serveModposDays` → `loadModposDays` → `loadModposDayInputs` | `src/server/asilpos/modpos-gunler.ts:50,90,109,110` | föy + içe aktarılan gün (+ `cash_reports`, `sales_lines`) | Her kasa isteği (açık kasa 10 dakikada bir işareti, değişince dönemi çeker) | `GET /api/panel/pos/modpos-gunler` (kasa Raporlar'ının eski günleri, AsilPOS Uzaktan) |
| R2 | `loadKasaImportedDays`, `loadKasaFirstDay` | `modpos-gunler.ts:129,140`; çağıran `src/app/panel/kasa/page.tsx:787,790` | içe aktarılan gün, föy (en eski gün) | Kasa › Günden güne ve ay seçicisinin başı | Kasa ekranı |
| R3 | `loadModposIsaret` (ham SQL) | `src/server/asilpos/modpos-isaret.ts:34,40` | `modpos_imports`, `modpos_cash_sheets` özetleri | `GET /api/panel/pos/baglanti` (`modpos.isaret`), Ayarlar kartı | Kasanın "yeniden çek" işareti |
| R4 | `loadKasaModpos`, `loadKasaModposDays` → `loadModposSheet(s)` | `src/server/data/modpos-day.ts:49,66`; `src/server/modpos/store.ts:88-99`; çağıran `kasa/page.tsx:761,762,838-841,862` | föy (ham XML dahil, yalnız gün görünümü) | Kasa gün görünümü ve Günden güne rozeti, yalnız yönetici | Kasa ekranı (eski gün) |
| R5 | `modposTillRows`, `firstModposTillDay`, `modposFallbackSheets` | `src/server/data/cash-reports.ts:398,521-523,530-536,547`; çağıran `kasa/page.tsx:779,780` | föy | **Yalnız şubenin "ay yedeği" ayarı açıkken** (`fallback.ts:22`; kapalıysa tablo okunmaz) | `tillRows` → veri kümesi, Gelir-gider, Kasa ay satırı, sabit gider sürümü |
| R6 | `loadModposSheets` (Bugün şube kartı) | `src/server/data/branch-day.ts:72,100-107` | föy | Yalnız ay yedeği açıkken | Bugün şube kartı, Genel bakış günlük çizgisi |
| R7 | `loadModposBrands` | `src/server/data/commission.ts:167-169,209` | föy (markalı ödeme: yemek kartı ve online kanallar) | Komisyonlar'ın her hesabı, ModPOS günü varsa | Komisyonlar, kanal ayı penceresi |
| R8 | `planModposImport` | `src/server/asilpos/modpos-gecmis.ts:206,208-210` | föy, içe aktarılan gün (önizleme) | Ayarlar › ModPOS geçmişi "Önizle" | Ayarlar |
| R9 | `listModposImports`, `loadImportedDays` | `modpos-gecmis.ts:366-408,410-428` | içe aktarma başlığı, gün | Ayarlar kartı; R1 ve R2'nin içi | Ayarlar, uç |
| R10 | `branchUsageCount` | `src/server/branches.ts:96-99` | üç tablonun satır sayısı | Şube silinirken | Konsol › Şubeler |
| R11 | Ay yedeği ayarı | `src/server/modpos/fallback.ts:17-24`; `src/lib/branch-settings/groups.ts:195-213` | `branch_settings`, `settings` | R5/R6'dan önce | Şube ayarları ("ModPOS ay yedeği") |
| R12 | Ölçüm betiği: "tablo başına ay toplamı" listesi | `scripts/olcum/ex1-fark.ts:746` (`modpos_import_days` sabit yazılı) | içe aktarılan gün (salt okur, yerel kopya) | El ile çalıştırılır; EX1 ay rakamı karşılaştırması | Ekran yok; ölçüm. `scripts/` içinde ModPOS tablosunu okuyan **tek** yer (`git grep -nE "modpos_(cash_sheets|import_days|imports)" -- scripts` ile doğrulandı; öteki `scripts/` eşleşmeleri kâğıt türü adı `modpos-z` ve sızıntı anahtarları, tabloya dokunmaz) |
| W1 | `writeModposImport` | `modpos-gecmis.ts:233-323`; çağıran `src/server/actions/modpos-gecmis.ts:73` | **yazar:** üç tablo + `sales_lines` + `months` + kapsam | Ayarlar › "İçe aktar" | Yalnız yönetici |
| W2 | `undoModposImport` | `modpos-gecmis.ts:329-363`; çağıran `actions/modpos-gecmis.ts:114` | **siler:** gün + `sales_lines`; başlığı `undone_at` ile bırakır | Ayarlar › "Geri al" | Yalnız yönetici |
| W3 | `noteModposKasa` | `modpos-isaret.ts:82`; çağıran `src/app/api/panel/pos/modpos-gunler/route.ts:32` | **yazar:** `integration_state` | Uç 200 verince (`after`) | Ayarlar kartının "Kasa son aldı" satırı |

Saf okuyucular (veritabanına gitmez, tablonun verisini yorumlar): `src/lib/modpos/foy.ts` (XML okuyucu, tipler), `z.ts` (föyün Z özeti
`foyZ`/`sheetZ`, `modposChannels`), `compare.ts` (rapor ↔ föy farkı), `kapsam.ts` (ModPOS'lu şube/gün mü), `src/lib/cash-modpos.ts`
(gün görünümü metinleri), `src/lib/asilpos/modpos-gunler.ts` (yanıtın biçimi), `modpos-ice-aktarim.ts` (dosya okuyucu),
`modpos-isaret.ts` (işaret kuralı). Personele sızmaması `tests/helpers/leak-scan.ts` `MODPOS_ADMIN_KEYS` ile sınanır.

Kasa ay satırı, Gelir-gider ve paket için **ModPOS gününü tanıyan** `isModposDay`/`kasaName` geçiş gününe bakar (tablo okumaz).

### 1.3 Hangi hesap neyi okur (sahibin sorduğu her ekran)

| Ekran / hesap | ModPOS tablosu okur mu | Gerçek kaynak |
| --- | --- | --- |
| **Gelir-gider, eski ayların cirosu** | **Hayır** (ay yedeği kapalıyken); açıkken yalnız föy günleri (R5) | `months` (elle ciro), `sales_lines` (ürün listesi), `cash_reports` (kasa raporu); ay yedeği açıksa raporsuz günün föyü |
| **Kasa ekranı, eski günler** | Evet: gün görünümü (föy, R4), Günden güne (içe aktarılan gün, R2) | `cash_reports` + föy / içe aktarılan gün |
| **Satışlar, "ModPOS listesi"** | **Hayır** | `sales_lines` (+ `import_batch` izi); yükleme `src/server/actions/sales.ts` |
| **Analiz, Tutarlılık, Ürünler, Genel bakış** | Hayır | veri kümesi (`dataset.ts`): `sales_lines` + `tillRows` (R5 dolaylı) |
| **Bugün** | Yalnız ay yedeği açıkken (R6) | `cash_reports`, `pos_day_reports`; föy yedek |
| **Komisyonlar** | **Evet** (R7): ModPOS gününde markalı ödeme föyden | `pos_day_reports` + föy; `commission/report.ts` `modposBrands` |
| **Kasa raporu karşılaştırması** ("ModPOS API'den farklı") | Evet (R4) | föy ↔ kayıtlı rapor (`compare.ts`) |
| **Muhasebe paketi, çalışma kitabı** | Hayır (yalnız etiket) | `cash_reports` toplamı; başlık "ModPOS Z toplamı" (`paket.ts:303,383,384,465`) |
| **Kapalı ay çıpası** (`tests/kapali-ay-cipasi.test.ts`) | Hayır: tohum veriyle motoru sınar, veritabanına gitmez | `tests/fixtures/baslangic/veri.json` |

Sonuçlar: (a) içe aktarılan gün **hiçbir ay rakamına girmez** (`schema.ts:3189`); (b) föy yalnız ay yedeği açık şubede girer; (c) kapalı ay
çıpası tabloların taşındığını **göremez**, bu yüzden §4'te canlı kopyada ayrı bir rakam dökümü karşılaştırması var.

### 1.4 Kasaya giden uç ve yanıt biçimi (bayt eşitliği neyi kapsar)

`GET /api/panel/pos/modpos-gunler?sube=<şube>` yanıtı (`serveModposDays`, `modpos-gunler.ts:177-218`): `{ version, now, sube,
switchDay, days[], urunler, urunlerAylik }`. `days[]` alanları sırasıyla `date, ciro, kart, nakit, yemek, online, diger, indirim,
odenmez, ikram, fis, zNo, kdv[], kaynak`. **`kaynak` yanıtın parçasıdır** (`kasa_raporu` | `foy` | `ice_aktarim`; kasa bilmediği değeri
yok sayar) ve sıra kuralı vardır: içe aktarılan > kasa raporu > kapanmış föy (`MODPOS_UC_SIRASI`, MP5); aynı gün ilki kazanır, boş gün
düşer. Kasa raporu "Günden güne" aynı girdileri **başka sırayla** okur (`MODPOS_KASA_SIRASI`: rapor > föy > içe aktarılan). Bu iki sıra
ve `kaynak` değerleri yeni tablolarda aynen korunur: yeni tablolar kaynağı **tablo adıyla** taşır (`legacy_till_days` = `ice_aktarim`,
`legacy_till_sheets` = `foy`), `kaynak` dizgeleri kodda sabit kalır ve testle sabitlenir. Yanıt ayrıca `sales_lines`'tan ürün bloklarını
(`urunler`, `urunlerAylik`) ve `sales.coverage*` kapsamını okur: bunlar zaten panelin tablosu, değişmez.
İşaret (`modpos.isaret`, `baglanti` yanıtı) verinin özetinden türer (`modpos-isaret.ts:34-40`): **kopya birebir ise işaret değişmez** ve
kasalar yeniden çekmez; değişirse bu bir ikaz sayılır (§4 V6). `MODPOS_ISARET_KURALI` (2) ve günlük satırı
(`[asilpos modpos] … kaynak=kasa_raporu:n,foy:n,ice_aktarim:n`) değişmez.

### 1.5 Görünen "ModPOS" metinleri

Tam liste dosya:satır ile ekte ([envanter §1](modpos-veri-aktarimi-envanter.md)): **304 satır, 95 dosya** (+ asistan bilgi tabanında 185 satır,
`docs/*.md`'den üretilir). Özet:

- **Kasa adı olarak** (en yaygın): `"ModPOS" | "AsilPOS"` değişmezi hem tür hem etiket (`lib/asilpos/kasa.ts`, `switch.ts:48`); 67 satır, 37
  dosya (envanter §2). Kasa ekranı, Gelir-gider/Satışlar/Analiz ay etiketleri, Kasaya işle, zil, e-posta, WhatsApp, asistan, paket.
- **ModPOS'a özel ekranlar:** Ayarlar › "ModPOS geçmişi" (`modpos-gecmis-card.tsx`, `-client.tsx`, `sections.ts:40`), Kasa gün görünümünün "ModPOS API"
  ve "Karşılaştırma" kartları (`modpos-sheet.tsx`, 29 satır) ve "ModPOS API'den farklı" rozeti (`cash-history.tsx:357`, `modpos-diffs.tsx`,
  `cash-attention.ts:45`, `cash-report-checks.ts:62`), Site menüsü "ModPOS adları" (`site-names.tsx:97`; veri alanı `modpos` sitenin menü
  sözleşmesinden gelir, **alan adı değişmez**), Şube ayarları "ModPOS ay yedeği" (`groups.ts:205`), Ayarlar › Günlük işler eski adımı
  (`job-health.ts:159,191-196`).
- **Dışa aktarım:** muhasebe paketi sütunları "ModPOS Z no", "ModPOS Z toplamı" (`paket.ts:303,383,384,465`), çalışma kitabı etiketleri
  (`workbook.ts:659,838`). Muhasebeci başlık değişimini görür (§7).
- **Yapay zekâ istemleri:** asistan (`server/ai/assistant/prompt.ts`, `read-tools.ts`), fotoğraf okuma modeli (`photo-read/prompts.ts`).
  Model istemlerindeki "ModPOS Z raporu" kâğıdın gerçek adıdır; kâğıt değil kasa adı olarak geçen yerler değişir (fotoğraf türü `kasa-z` ve
  eski `kasa-pos` adı, saklanan belge kayıtlarında kalır).
- Görünen **"ladmin"** artığı aynı Kasa gün görünümünde (`ladmin-report.tsx:51-54`, `modpos-sheet.tsx:80,86,233,239,328,338`): b1 bu
  dosyaları yazdığı için oradakini de düzeltir (diğer "ladmin" yerleri M-A3'tedir, kapsam dışı).

### 1.6 Veride duran metinler ve öteki bulgular

- Veride (kodla bulunmaz) "ModPOS" geçen yerler: envanter §5. En kalabalığı `products.note` (kurulum metni, 43 satır yerel kopyada); personelin
  yazdığı `cash_reports.note` (14), işlem günlüğü ve tedarikçi fatura satırı tarih belgesidir.
- **Yerel kopyalar eski:** `lm_yedek_prova` 102 göç ve içe aktarma tabloları yok; `lm_p1_prova_yedek` 107 göç, içe aktarma tabloları **boş**
  (Tuzla'nın 143 günü canlıda yüklendi). Güncel `main` 110. göçe kadar gidiyor. Prova için **taze tam yedek** gerekir (§4).
- Yedek dosyası tabloları `information_schema`'dan bulur: yeni tablolar kod değişmeden yedeğe girer. Geri yükleme yedekteki ama şemada olmayan
  tabloyu "bu sürümde yok; atlandı" diye uyarıp geçer (`restore.ts:441`): MK3'ten sonra eski bir yedek ModPOS tablolarını geri getirmez (§6).
- `KALANLAR.md` §3: Tuzla 5 ve 8 Kasım arşiv günleri düzeltilip **mevcut içe aktarma ekranından** yeniden yüklenecek (KALANLAR §4.6). Bu iş b2'den önce
  ya da b2'den sonra (çift yazma sayesinde) yapılabilir; ekran **b4'ten önce** kapanmaz.
- Eski mimari kalıntı: `loadModposFallback` (`fallback.ts:17`) tek başına kullanılmıyor (test dışında); b4'te silinir.

## 2. Hedef

### 2.1 Aday tablolar ve neden yeni tablo

| Veri | Aday | Karar | Gerekçe |
| --- | --- | --- | --- |
| İçe aktarılan günler, föy günleri | `cash_reports` | **Hayır** | Personelin/yöneticinin girdiği rapor: `submitted_by_name NOT NULL`, sayım, devir (`previousCarryOver`, `nextReportAfter`), düzeltme sürümleri, e-posta, Onaylar. Eklenirse bu günler "rapor girildi" sayılır; ay rakamı (`tillRows`), eksik gün araması, kapalı gün ve komisyon **bugün ModPOS günü için girmedikleri hesaba girer** → kapalı ay oynar |
| aynısı | `pos_day_reports` | **Hayır** | AsilPOS'un gün sonu: Z zinciri, `z_conflict`, sürüm geçmişi, gün sonu otomasyonu (rapor yazar), yedek ay satırı (G6, ay rakamına girer). Kirletir |
| Ürün satırı | `pos_daily_sales` | **Hayır** | ModPOS günlük ürün dökümü hiç gelmedi; yalnız ay ay liste var |
| Ürün listesi | `sales_lines` | **Zaten orada** | `import_batch` izi dahil (`schema.ts:655`); taşınmaz |
| Günlük rakamlar | **yeni `legacy_till_days`** | **Evet** | `modpos_import_days` ile aynı şekil; hesaba girmez, yalnız uç ve Kasa görünümü okur |
| Föy ayrıntısı | **yeni `legacy_till_sheets`** | **Evet** | Kasa/ödeme/gider/kişi ayrıntısı jsonb olarak aynen; hiçbir rapora sığmaz |
| İçe aktarma kayıtları | **yeni `legacy_till_imports`** | **Evet** | Geri al izi ve `sales_lines.import_batch` ile aynı kimlik |
| İsim | `legacy_till_*` ("eski kasa") | — | Tablo adlarında ModPOS yok; panel dili "eski kasa" (§5.1); kod tabanı İngilizce tablo adı kullanıyor |

Ret nedeni tek cümle: **kapalı ay rakamı oynamamalı** ve içe aktarılan gün bugün hiçbir ay rakamına girmiyor. Alternatif "yerinde yeniden
adlandırma" (`ALTER TABLE … RENAME`) da düşünüldü: kopya gerektirmez ama yayın sırasında çalışan eski sürüm tabloyu bulamaz (0098'de eski adla
görünüm gerekmişti), MK3 "tablo silme"si ortadan kalkmaz ve geri alma tek yönlü olur. Kopya hem yayın güvenli hem MK3'te sahibe sayı ile
"şu kadar satır, hedefte karşılığı şu" demeyi sağlar.

### 2.2 Alan alan eşleme

`legacy_till_days` ← `modpos_import_days` (hepsi aynı ad ve tür, `id` yeni serial):

| Eski sütun | Yeni sütun | Not |
| --- | --- | --- |
| `branch_id` (FK `branches.id`) | `branch_id` | aynı |
| `date` | `date` | `UNIQUE (branch_id, date)` korunur (`ON CONFLICT` ucu için) |
| `batch` | `batch` | **değişmez** (`sales_lines.import_batch` ve Geri al aynı kimliği kullanır); indeks `batch` |
| `z_no, receipts, cash, card, meal_card, online, other, discounts, off_revenue` | aynı | `double precision`, yuvarlama yok (bayt eşitliği) |
| `vat` (jsonb, `OkcVatLine[]`) | `vat` | aynı |
| — | `moved_batch text NOT NULL` | aktarımın kimliği: göç `mk4b-1`; Geri alma bu değerle (§3.3) |
| — | `moved_at timestamptz DEFAULT now()` | aktarım anı |

`legacy_till_sheets` ← `modpos_cash_sheets` (PK `(day, branch_id)`; CHECK `revision >= 1`):

| Eski sütun | Yeni sütun | Not |
| --- | --- | --- |
| `day, branch_id` | aynı | PK |
| `sheet` (jsonb `KasaFoyu`) | `sheet` | **içi değişmez** (kişi adları, ödemeler, giderler, tahsilatlar, ara kasalar, uyarılar dahil); Z özeti (`foyZ`) saklanmaz, okurken türer, yani rakam kodla aynı kalır |
| `state, final, fingerprint, revision, previous, generated_at, fetched_at, changed_at` | aynı | işaretin (`modpos-isaret.ts:40`) girdileri: değişmemeli |
| `raw` (text) | `raw` | listeler okumaz (`SHEET_COLS`); yalnız gün görünümü okur; sahibe soru §8-1 |
| — | `moved_batch`, `moved_at` | yukarıdaki gibi |

`legacy_till_imports` ← `modpos_imports` (PK `batch`): `branch_id, imported_at, imported_by, file_name, summary (jsonb), undone_at` aynı; `+ moved_batch, moved_at`.

### 2.3 Karşılığı olmayan alanlar için karar

| Alan | Karar | Gerekçe |
| --- | --- | --- |
| Föyün kişi adları (kasa açan/kapatan, ara kasa personeli, cari tahsilat müşterisi) ve gider açıklamaları | `sheet` jsonb içinde **aynen kalır**; yalnız yönetici görür | Sahibin 3 Kasım kararı (kişi adları saklanır). Silmek tek yönlü; MK3'te yeniden sorulur (§8-1) |
| Ham XML (`raw`) | Ayrı sütunda kalır, hiçbir liste okumaz | Kitapçıkta olmayan alan kaybolmasın; Kasa gün görünümünün "Ham veri" bölümü b1'de **kalkar** (ModPOS'a özel), veri durur |
| Z özeti (`ModposZ`: açılış, sayılan, beklenen, kasa farkı, bahşiş, kişi sayısı…) | **Saklanmaz, türetilir** (`foyZ` kodu aynen) | Saklasak ikinci kopya olur ve kodla ayrışabilir; rakam bayt eşitliği "aynı veri + aynı kod" ile garanti |
| Föyün önceki sürümü (`previous`), kota (`ozet.kota`), ek alanlar | `sheet`/`previous` içinde kalır | Okunmuyor (b1 sonrası); atılması MK3 sonrası isteğe bağlı |
| `modpos_import_days.discounts = NULL` ("bilinmiyor") | `NULL` korunur | Yanıtta `indirim: null` ile `0` farklıdır (`modposDay`) |
| `kaynak` etiketi | Tabloya sütun açılmaz; kod sabiti | Yanıtın sözleşmesi, §1.4 |

### 2.4 Hedefi zaten panelin tablosu olanlar (taşınmaz, yalnız adı/metni değişir)

Ürün listesi (`sales_lines`, `months`, `sales.coverage*`), `cash_reports` (eski günlerin raporları), `pos_day_reports`. Ay yedeği ayarı:
**canlıdaki değer ölçülür** (§9). Kapalıysa föy hiçbir ay rakamına girmiyor demektir; R5/R6 b4'te kodla silinir. Açıksa ay rakamlarına giren
föy günleri `legacy_till_sheets`'ten okunmaya devam eder (b3 R5'i yeni tabloya çevirir) ve o şubenin ayı **dondurulmuş sayılır**.

## 3. Aktarım

### 3.1 Yöntem: SQL göçü (drizzle), betik değil

| | Göç (öneri) | Betik |
| --- | --- | --- |
| Canlıya nasıl gider | Kod yayına çıkarken `predeploy` uygular, kilitli ve sıralı (`scripts/migrate.ts`) | Canlı veritabanı adresi gerekir; bu makinede yok, sahip programcı değil |
| Tekrar güvenli | `ON CONFLICT DO NOTHING` + tek sefer uygulama | Elle bayrak gerekir |
| Türetme gerekir mi | **Hayır**: şekil birebir; Z özeti okurken türer | TypeScript gerekir (`foyZ`) ama gerekmediği için avantaj yok |
| Prova | `createdb -T … ; npm run db:migrate` ile kopyada | Aynı |
| Canlıda hata | Göç içi denetim tutmazsa `RAISE EXCEPTION`: göç geri sarılır, derleme durur, eski sürüm kalır | Yarım iş kalabilir |

Karar: **göç**. Aynı kopyayı tekrar yapan bir **eşitleme betiği** (`scripts/eski-kasa-esitle.ts`, yalnız `legacy_till_*`'e yazar, yerel adresle çalışır;
canlıda sahibin onayıyla) ayrıca verilir: yedekten geri yükleme sonrası (göç kaydı varken tablolar boşsa) ya da çift yazma kaçırdıysa.

### 3.2 Göçün içeriği (taslak; numara main'deki sıradaki, çakışırsa yeniden üretilir)

```sql
-- 1) tablolar: legacy_till_days, legacy_till_sheets, legacy_till_imports (eski tablolarla aynı sütun, tür ve kısıtlar,
--    + moved_batch text NOT NULL, moved_at timestamptz NOT NULL DEFAULT now(); UNIQUE/PK/indeksler aynı; FK branches.id aynı)
-- 2) kopyayı donduran kısa kilit: LOCK TABLE modpos_import_days, modpos_cash_sheets, modpos_imports IN SHARE MODE
-- 3) kopya (tekrar güvenli):
INSERT INTO legacy_till_days (branch_id, date, batch, z_no, receipts, cash, card, meal_card, online, other, discounts,
                              off_revenue, vat, moved_batch)
SELECT branch_id, date, batch, z_no, receipts, cash, card, meal_card, online, other, discounts, off_revenue, vat, 'mk4b-1'
FROM modpos_import_days ON CONFLICT (branch_id, date) DO NOTHING;
-- (aynı biçimde legacy_till_sheets ve legacy_till_imports; sheets'te raw dahil)
-- 4) göç içi denetim: satır sayısı ve içerik özeti eşit değilse göç düşer
DO $$ BEGIN
  IF (SELECT count(*) FROM modpos_import_days) <> (SELECT count(*) FROM legacy_till_days)
     OR (SELECT md5(coalesce(string_agg(row(branch_id, date, batch, z_no, receipts, cash, card, meal_card, online, other,
                                            discounts, off_revenue, vat)::text, ';' ORDER BY branch_id, date), ''))
         FROM modpos_import_days)
        <> (SELECT md5(coalesce(string_agg(row(branch_id, date, batch, z_no, receipts, cash, card, meal_card, online, other,
                                               discounts, off_revenue, vat)::text, ';' ORDER BY branch_id, date), ''))
            FROM legacy_till_days)
  THEN RAISE EXCEPTION 'eski kasa kopyası tutmuyor: legacy_till_days'; END IF;
  -- sheets (day, branch_id, sheet, state, final, fingerprint, revision, previous, generated_at, fetched_at, changed_at, raw)
  -- ve imports için aynı denetim
END $$;
```

Göçte eski tablolara **dokunulmaz** (ne değiştirilir ne silinir). Yeni tablolar b3'e kadar okunmaz.

### 3.3 Tekrar güvenli ve geri alınabilir

- **Tekrar güvenli:** göç kaydı bir kez uygulanır; kopya `ON CONFLICT DO NOTHING`; eşitleme betiği aynı kuralla çalışır (farkı yazar, aynı satıra dokunmaz).
- **Çift yazma (b2):** `writeModposImport` ve `undoModposImport` aynı işlemde (aynı `db.transaction`) yeni tablolara da yazar/siler (aynı `batch`,
  `moved_batch = 'mk4b-yazma'`). Böylece b2 ile b4 arasında içe aktarma yapılabilir (5 ve 8 Kasım düzeltmesi dahil) ve iki taraf eşit kalır.
- **Batch kimliği ile geri alma:** `DELETE FROM legacy_till_days/sheets/imports WHERE moved_batch IN ('mk4b-1', 'mk4b-yazma')` yeni tabloları boşaltır;
  eski tablolar dokunulmadığından b3 geri alınırsa okumalar eskiye döner. Tabloları atmak için b2'nin tersi bir göç (yalnız b3'ten önce).
- **Eski tablolar** b4'e (hatta MK3'e) kadar güncel kalır; yalnız MK3'te silinir.

## 4. Doğrulama ve prova

**Prova ortamı:** `lm_yedek_prova` (102 göç, içe aktarma tabloları yok) ve `lm_p1_prova_yedek` (107 göç) **yetmez**. Ana oturum Ayarlar › Yedek ya da
`npm run db:backup` ile taze tam yedek alır, `npm run db:restore` ile yerel `lm_mk4b_prova` kurar (Tuzla'nın 143 günü ve MP5 sonrası veri burada olur). Kopyanın tarihi (son kasa raporu, son içe aktarma) kayda yazılır. Canlıya bağlanılmaz; betikler yerel adres ister
(`scripts/olcum/ex1-fark.ts` kalıbı: yalnız `localhost`/`127.0.0.1`/`::1`, `default_transaction_read_only=on`, yalnız SELECT; testi kaynağı tarar).

```text
createdb -T lm_mk4b_prova lm_mk4b_once          # b2 öncesi (main kodu) taban
createdb -T lm_mk4b_prova lm_mk4b_sonra
DATABASE_URL=postgres://localhost/lm_mk4b_sonra npm run db:migrate        # b2 göçü (göç içi denetim burada koşar)
DATABASE_URL=postgres://localhost/lm_mk4b_once  npx tsx scripts/olcum/eski-kasa-fark.ts --dokum once.json
DATABASE_URL=postgres://localhost/lm_mk4b_sonra npx tsx scripts/olcum/eski-kasa-fark.ts --dokum sonra.json --yeni   # b3 kodu
diff once.json sonra.json                       # BOŞ olmalı
```

Her adım hem **ay yedeği kapalı** hem **açık** (kopyada ayar elle açılır; canlıya dokunulmaz) için koşulur: föy yolu (R5/R6) açıkken de sınansın.

| # | Denetim | Nasıl | Kabul |
| --- | --- | --- | --- |
| V1 | Satır eşitliği | Üç tablo çifti: satır sayısı, şube başına min/max gün, `md5(string_agg(row(…)::text ORDER BY …))` (göçteki aynı özet) | Hepsi eşit |
| V2 | **Uç gövdesi** | Her şube ve her kaynak sırası için `serveModposDays` eski yükleyici ve yeni yükleyici, **sabit `now`** ile; iki `JSON.stringify` çıktısı `Buffer.compare` | Bayt eşit (`kaynak` ve sıra dahil); durum 200/400/401/409 dalları aynı |
| V3 | Kasa okumaları | `loadKasaImportedDays` (her ay), `loadKasaFirstDay`, `loadKasaModpos`/`loadKasaModposDays` (ham XML dahil), `modposFallbackSheets`/`modposTillRows`/`firstModposTillDay`, Bugün şube kartı kaynakları, `loadModposBrands` | Eski ve yeni sonuç derin eşit |
| V4 | **Rakam dökümü** (eski ayların bütün rakamları) | Her kapalı ay için: Gelir-gider hücreleri, bölüm toplamları, POS komisyonu, ciro ve KDV, kâr; Satışlar ay özeti ve satır komisyonu; Kasa ay satırı (`tillMonths`); muhasebe paketi `packageSummary`; çalışma kitabının sayı hücreleri; Komisyonlar kanal toplamları. Tamsayı kuruş, yarım kuruş sınırı 4 ondalık (`kapali-ay-cipasi.test.ts` ölçüm kuralı) | `once.json` = `sonra.json` |
| V5 | **Kapalı ay çıpası** | `npx tsx --test tests/kapali-ay-cipasi.test.ts` **fikstür yeniden üretilmeden**; ölçüm işlevleri `tests/helpers`'a çıkarılır ve V4 aynı ölçüm kâğıdını canlı kopya verisiyle kullanır | Test yeşil; V4 aynı yollar |
| V6 | İşaret ve günlük | `loadModposIsaret` eski/yeni; günlük satırındaki `kaynak=` sayıları | **İşaret eşit** (değişirse neden bulunur) |
| V7 | Yazma yolu | DB testi: `writeModposImport` + `undoModposImport` sonrası eski ve yeni tablo özetleri eşit; üst üste yazma (`ON CONFLICT` güncelleme) dahil | Eşit |
| V8 | Geri alma tatbikatı | `moved_batch` ile sil, eşitleme betiğiyle yeniden kopyala, V1 | V1 eşit |

Taban çizgisi (b3'ten önce, canlı günlükten salt okur): her şube için `modpos-gunler` günlük satırı (`gun`, `kaynak=…`, `urun`), `pos_modpos_kasa:<şube>`
kaydı, Komisyonlar'ın Tuzla Kasım kanal toplamı. b3 birleşince aynı değerler yoklanır.

## 5. Okumaların taşınması ve PR planı

Sıra: **b1 → b2 → b3 → b4** (b1 ve b2 birbirinden bağımsız; depo başına tek yazan kuralıyla art arda). Zaman kapıları: b3 yalnız b2 canlıda ve V1–V8 taze kopyada
temizken; **b4 b3'ten bir hafta sonra**, MK3 b4'ten bir hafta sonra ("sorunsuz": kasa uçlarında 500 yok, `gun` ve `kaynak` sayıları taban çizgisiyle aynı, işaret
oynamadı, Komisyonlar aynı, hata kaydında yeni hata yok). Panelde göçlü ya da kod içeren PR 22:00–03:00 arası birleşmez; PR'ı ajan birleştirmez.

### 5.1 MK4-b1: görünen metinler (sürüm: üçüncü hane)

**Yapıldı (#275, 2 Aralık 2026).** Aşağısı o günün tarifidir.

Kapsam: envanter §1 ve §2'deki bütün satırlar. İş sırası: (1) kasa adı değişmezini tek yerde yeni adla tanımla (öneri: `"Eski kasa"`; ~25 dosya, tür ve etiket
birlikte değişir); (2) ekranlar; (3) Kasa gün görünümü; (4) dışa aktarım, asistan, belgeler.

Öneri sözlük (sahip itiraz edebilir; "AsilPOS öncesi" tarih bağlamında):

| Eski | Yeni |
| --- | --- |
| "ModPOS" (kasanın adı, gün türü), "ModPOS / AsilPOS" | "Eski kasa", "Eski kasa / AsilPOS" |
| "Patron (ModPOS) raporu" | "Eski kasa raporu" |
| "ModPOS Z raporu" (Kasa formu, eski gün) | "Eski kasa Z raporu" |
| "ModPOS API'den", "ModPOS föyü" | "Eski kasa kaydından" |
| "ModPOS listesi", "ModPOS ürün satış raporu" (Satışlar) | "Eski kasa ürün listesi" |
| Ayarlar › "ModPOS geçmişi" | Ayarlar › "Eski kasa geçmişi" |
| "ModPOS ay yedeği" (Şube ayarları) | "Eski kasa ay yedeği" |
| Site menüsü "ModPOS adları" | "Eski kasa adları" (araç kararı §8-5) |
| Muhasebe paketi "ModPOS Z no / Z toplamı" | "Kasa Z no / Kasa Z toplamı" |
| Günlük işler "ModPOS API" adımı | "Eski kasa verisi (kaldırıldı)" |
| `ladmin` (Kasa gün görünümü) | "Panelde yazılan rapor" |

Kalkanlar: Kasa gün görünümünün "Karşılaştırma" bölümü ve "ModPOS API'den farklı" rozeti/uyarısı (`cash-history.tsx:357`, `cash-attention.ts:45`,
`cash-report-checks.ts:62`, `report-sheet.tsx`, `modpos-diffs.tsx`), föyün "uyarıları / belgede olmayan alanlar / ham XML / gün açıkken alındı" kartları;
"ModPOS API" kartı sade "Eski kasa kaydı" (Z özeti, kasalar, ödeme yöntemleri) olarak kalır. Ayarlar kartında artık olmayan "ModPOS dönemini çek" yönlendirmesi
(`modpos-gecmis-client.tsx:51`) kalkar. `docs/*.md`'de aynı sözlük; `docs/MODPOS-API.md` ve `docs/modpos-kasa-foyu-api.md` b4'te arşive;
`npm run asistan:bilgi`.

**Değişmeyenler:** kasaya giden uç, yanıt, `kaynak` değerleri, `pos_source = 'modpos'` değeri, `source: "modpos"` iç değerleri, tablo, hesap, rakam, rota
(`/api/panel/pos/modpos-gunler`), site menüsünün `modpos` alanı, fotoğraf türleri (`kasa-z`, eski `kasa-pos`), eski yedekler. **Veri adımı (ayrı, sahibe sorulur, §8-4):**
`products.note` kurulum metni için tek SQL güncellemesi, eski değer bir kayıt tablosuna yazılarak (geri alınabilir); kasa raporu notları, fatura ve işlem günlüğü dokunulmaz.
**İstisna (açık liste):** `src/lib/photo-read/prompts.ts` içindeki model istemleri (satır 9, 34, 39, 45, 61, 72) kâğıdın basılı adını modele tanıttığı için "ModPOS" kalır; kullanıcıya görünmez, kasa adı değil kâğıt tanıma sözlüğüdür. Asistan istemi (`server/ai/assistant/prompt.ts:45-48,81,95,105,125`) kullanıcıya cevap olarak yansıdığı için değişir ("eski kasa Z raporu"). Testin izin listesi yalnız o dosyadır.
**Kabul:** `git grep -n "ModPOS" -- src` yorum dışı satır **0**, yalnız `src/lib/photo-read/prompts.ts` hariç (test: kaynağı tarar, izin listesi tek dosya); `tests/sade-metinler`, kasa/rapor testleri ve altın dosyalar
(`tests/fixtures/whatsapp-metni.golden.json`) güncellenir; **kapalı ay çıpası fikstürü değişmez**; `npm run asistan:bilgi` ve belge testleri yeşil.
**Geri alma:** PR'ı geri al (yalnız metin). **Sürüm:** `0.8.x` üçüncü hane + `SURUM-NOTLARI.md` satırı ("Eski kasa ile ilgili ekranlar sadeleşti").
**Risk:** 95 dosya; EX1 PR7/8/10, DS-1 ile çakışır: birleştirmeden önce `origin/main` alınır, çakışan dosyalar önce okunur; gerekirse iki PR'a (ekranlar / dışa aktarım ve asistan) bölünür.

### 5.2 MK4-b2: tablolar, kopya, çift yazma (sürüm artmaz; göçlü)

Yapılacak: yeni göç (§3.2), `schema.ts`'e üç tablo, `writeModposImport`/`undoModposImport` çift yazma, eşitleme betiği, `scripts/olcum/eski-kasa-fark.ts`
(salt okur, `--dokum` / `--yeni`), `tests/eski-kasa-kopya-db.test.ts` (V1, V7, V8) ve ölçüm işlevlerinin `tests/helpers`'a çıkarılması (V5). Hiçbir okuma değişmez; hiçbir
ekran, uç, rakam değişmez. **Kabul:** V1, V7, V8 yeşil; canlı kopyada göç temiz (V1) ve göçün içi denetimi düşürülerek (bilerek bozuk veri) çalıştığı kanıtlanır; kapalı ay çıpası
aynı. **Geri alma:** PR'ı geri al; tablolar kullanılmadığından zararsız, istenirse ters göçle atılır (yalnız b3'ten önce). Göç numarası çakışırsa kendi göçünü sil, main'in ardına yeniden üret.
**Önce kopyada** (`lm_mk4b_prova`), sonra göçlü PR kuralıyla (22:00–03:00 dışında) birleşir.

### 5.3 MK4-b3: okumalar yeni tablodan (sürüm artmaz)

Hepsi **yalnız kaynak tablo değişir**, yanıt ve hesap aynı: `loadModposSheet(s)` (`store.ts`; R4, R5, R6, R7, R8 buradan geçtiği için tek yerde), `loadImportedDays`/
`listModposImports` (R9), `loadKasaFirstDay` (R2), `loadModposIsaret` ham SQL (R3; **tablo adı değişir, özet aynı kalır**), `branchUsageCount` (R10: yeni tablolar da sayılır).
`loadModposDays` eski yükleyici karşılaştırma için `*Legacy` adıyla **b4'e kadar durur**; `tests/eski-kasa-esdeger-db.test.ts` her iki yolu aynı tohum verisiyle çalıştırıp
bayt eşitliğini (V2, V3, V6) sınar. 8 tablo testi (envanter §4) yeni tabloya çevrilir. **Kabul:** V2–V6 hem ay yedeği kapalı hem açık yeşil; canlıda taban çizgisi (§4) aynı;
`modpos-gunler` günlük satırı aynı. **Geri alma:** PR'ı geri al: okumalar eski tabloya döner (çift yazma b4'e kadar sürdüğü için eski tablo güncel).

### 5.4 MK4-b4: eski okumalar, çift yazma ve ekran kalkar (sürüm: ikinci hane; kaldırılan bir ekran)

Kalkar: çift yazma, `*Legacy` okuyucular, Ayarlar › Eski kasa geçmişi (içe aktarma ekranı, `modpos-gecmis-*`, `actions/modpos-gecmis.ts`, `modpos-ice-aktarim.ts`), `noteModposKasa`
yazıcısı ve Ayarlar kartındaki "Kasa son aldı" satırı (`pos_modpos_kasa:*` artık yazılmaz; MK3'te silinir), `compare.ts` ve `cash-modpos.ts`'in ölü işlevleri, `foy.ts`'in XML okuyucusu (tipler kalır),
ay yedeği kapalıysa R5/R6 yolu (`modposTillRows`, `firstModposTillDay`, `modposFallbackSheets`, `loadModposFallback`, `TillRow.source = "modpos"` ve `branch-day` föy kolu) ve `MODPOS_GROUP`
(açıksa kalır), `docs/MODPOS-API.md` ve `docs/modpos-kasa-foyu-api.md` → `docs/arsiv/`, yorumlardaki "ModPOS" ve tanımlayıcı adları (`modpos-gunler.ts` dosya adı vb.; **rota yolu değişmez**).
`job-health.ts` eski adım etiketleri **27 Şubat 2027'den sonra** (90 gün saklama). `schema.ts`'te eski üç tablo "Kullanılmıyor" notuyla **kalır** (Vergi tablolarındaki gibi: `drizzle-kit` DROP üretmesin).
`scripts/olcum/ex1-fark.ts:746` listesi b3'te `legacy_till_import_days`e çevrilir (b2'de yeni tablo eklenince ölçüm iki tabloyu da sayar), b4'te eski satır çıkar. `tests/modpos-tablo-okumaz.test.ts`: `src/` **ve `scripts/`** içinde eski tablo tanımlayıcıları `schema.ts` ve göçler dışında geçmez. **Kabul:** tablo okuyan/yazan yok; uç ve rakamlar aynı (V2, V4 yine koşulur); canlıda bir hafta temiz.
**Geri alma:** PR'ı geri al (eski tablo hâlâ duruyor ama b4'ten sonra yazılmadığı için yeni içe aktarma yapıldıysa eşitleme betiği ters yönde gerekir; b4'ten sonra ekran kalktığından içe aktarma olmaz). **Sürüm:** `0.9.0` (ya da main'deki sıradaki ikinci hane) + sürüm notu.

## 6. MK3: tablo silme denetim listesi (yalnız sahibin o anki açık "evet"iyle)

Ön koşullar: b4 birleşeli ≥ 1 hafta, tablo okuyan/yazan kod yok (`tests/modpos-tablo-okumaz.test.ts` yeşil), uç ve rakamlar taban çizgisiyle aynı.

1. **Tam yedek** (Ayarlar › Yedek ya da `npm run db:backup`, belgeler dahil): dosya yerelde ve özel yedek deposunda; boyut ve `sha256` kaydı.
2. **Geri yükleme provası:** yedek yerel boş veritabanına `npm run db:restore` ile; satır sayıları dosyayla ve canlıyla eşit; V1/V4 yeni kopyada. Not: yedekten geri yüklemede şemada olmayan tablo atlanır
   (`restore.ts:441`): MK3'ten **önce** alınmış yedeği yalnız MK3 öncesi şemayla geri yükleyin; bu yedek **ayrıca saklanır** (özel depo).
2b. **Betikler:** `git grep -nE "modpos_(cash_sheets|import_days|imports)" -- src scripts tests` yalnız `schema.ts` ve göçleri bulur (`scripts/olcum/ex1-fark.ts:746` b3/b4'te çevrilmiş olmalı); aksi halde ölçüm betiği silmeden sonra "relation does not exist" ile patlar.
3. **Silinecekler ve satır sayıları sahibe yazılır** (canlıdan salt okur sayım): `modpos_cash_sheets` N satır (şube, ilk–son gün), `modpos_import_days` N, `modpos_imports` N; karşılıkları
   `legacy_till_*` aynı sayı. `integration_state`: `modpos`, `modpos.kira`, `pos_modpos_kasa:<şube>`. `settings`: `suBirimLTOverride`, `modposAyYedegi`. `branch_settings` `grp='modpos'` satırları.
4. **Bağ denetimi** (Aşama 3 listesinden): `branch_settings`'te `grp='modpos'` ve `same_as` dolu satır varsa bağ tek seferlik çözülür (değer bağlı şubeye kopyalanır); neden: `branchSettingsCloseError`
   bütün grupları tarar, kartı kalmayan bağı ayıracak ekran yoktur.
5. **Kasa deposu ve site:** kasanın ve AsilPOS Uzaktan'ın `modpos-gunler` ve `baglanti.modpos.isaret` çağrıları yeni tablodan çalışıyor (b3 canlıda); eski kasa sürümleri (Marina geç güncellenebilir) aynı gövdeyi alıyor; sitenin `modpos` menü alanı dokunulmadı.
6. **Sahibe açık metin ve açık "evet":** "Şu üç tablo (satır sayıları) ve şu ayar satırları silinecek; **geri alınamaz**; yedek şurada; karşılıkları yeni tablolarda durur." Yanıt gelmeden silinmez; başka oturum ya da zamanlanmış görev sahibin onayı sayılmaz.
7. **Silme:** tek göç (`DROP TABLE` üç tablo + ilgili `DELETE`) ve aynı PR'da `schema.ts` tanımlarının kaldırılması; önce kopyada (`lm_a1_canli` kalıbıyla işlem içinde) denenir; 22:00–03:00 arası birleşmez.
8. **Silme sonrası:** `modpos-gunler` yanıtı (V2) bayt aynı; Komisyonlar ve Kasa aynı; yedek alınıp geri yüklenir (yeni şema).
9. **Kalanlar bilerek durur:** `branches.pos_source` CHECK'indeki `modpos` değeri (sahip Tuzla'yı AsilPOS'a çevirdikten sonra ayrı küçük göçle kalkabilir), `sales_lines.import_batch` değerleri, `job_runs`/`activity_log` geçmişi, fatura satırları, fotoğraf türü adları.

## 7. Riskler

| Risk | Önlem |
| --- | --- |
| Kasaya giden yanıt bir bayt değişirse kasalar eski günü yanlış gösterir | `kaynak` ve sıra sabit, V2 bayt karşılaştırması, işaret V6, `*Legacy` yol b4'e kadar |
| Çift yazma sapması (b2–b4) | V7, eşitleme betiği, b3'ten önce V1 yeniden |
| Kapalı ay rakamı oynar | İçe aktarılan günü `cash_reports`'a **koymamak** (§2.1); V4, V5; ay yedeği açık/kapalı iki koşu |
| Muhasebeci paket başlığının değiştiğini görür ("ModPOS Z toplamı" → "Kasa Z toplamı") | Sahip bilgilendirilir (KALANLAR §5 muhasebeciye not); rakam aynı |
| Göç numarası çakışması, göçlü PR'ın gece penceresi | Çakışınca yeniden üret; 22:00–03:00 dışında birleştir |
| b1'in geniş yüzeyi (95 dosya) başka PR'larla çakışır | Küçük commit dizisi, `origin/main` alınır, çakışan dosya önce okunur; gerekirse iki PR |
| Asistanın bilgi tabanı eski sözcüğü söyler | `docs/*.md` ile birlikte `npm run asistan:bilgi`; `tests/panel-asistani*.test.ts` |
| Kişi adları (föy) yedekte ve MK3 sonrası eski yedeklerde durur | Sahibe soru §8-1; yedek dosyaları özel depoda |
| MK3 geri alınamaz | §6: yedek, geri yükleme provası, sayılar sahibe, açık "evet" |
| Eski yedek geri yüklenince yeni tablolar boş kalır (göç kaydı varken kopya yok) | Eşitleme betiği; MK3 öncesi yedek ayrı saklanır |
| Sahibin 5 ve 8 Kasım düzeltmesi (`KALANLAR.md` §3) sırada | Çift yazma sayesinde b2'den sonra da yapılır; ekran b4'ten önce kapanmaz |
| Site menüsünün "ModPOS adları" aracı yanlışlıkla basılırsa adları geri çevirir | b1'de adı değişir, b4'te araç kaldırılır (§8-5); veri alanı `modpos` sözleşmeden gelir, değişmez |
| Canlı sayılar bu belgedeki yerel sayılardan farklı | §9: canlı kopyada ölçülür, b2 başlamadan kayda yazılır |

## 8. Sahibe sorular (hepsinin önerisi var; hiçbiri ilerlemeyi bekletmez)

1. **Föyün kişi adları ve ham XML'i** (kasa açan, ara kasa personeli, cari tahsilat müşterisi, gider açıklamaları) saklanmaya devam etsin mi? **Öneri:** şimdilik aynen kalsın (yalnız yönetici
   görür); MK3'te yeniden sorarım. Sildirmek istersen ham XML'i özel yedek deposuna alıp veritabanından atabiliriz.
2. **Kasa gün görünümünde eski günün ayrıntısı kalsın mı, karşılaştırma ve "ModPOS API'den farklı" uyarıları kalksın mı?** **Öneri:** ayrıntı "Eski kasa kaydı" adıyla kalsın, karşılaştırma ve uyarılar kalksın
   (iş tanımındaki gibi).
3. **Ay yedeği anahtarı canlıda açık mı?** Bunu ben canlı kopyada ölçerim (§9). **Öneri:** kapalıysa föy yolu b4'te koddan silinir; açıksa o şubenin ay rakamları dondurulur ve föy yeni tablodan okunmaya devam eder.
4. **Ürün notlarındaki "Patron (ModPOS)" cümlesi** (kurulumdan kalan, ~43 üründe) yeniden yazılsın mı? **Öneri:** evet, yalnız `products.note` kurulum metni, tek güncellemeyle ve eski değer kayda alınarak (geri alınabilir);
   kasa raporu notları, fatura ve işlem günlüğü olduğu gibi kalsın (kayıt belgesi).
5. **Site menüsündeki "ModPOS adları" aracı** (adları kasadaki Türkçe adlara çevirir; iki eski "Geri al"a basılmaz uyarısı var) kaldırılsın mı? **Öneri:** evet, b4'te; b1'de yalnız adı "Eski kasa adları" olur.
6. **Tuzla'nın kasa programı** Konsol › Şubeler ve kasalar'da hâlâ "ModPOS (Gafdigi)" mi görünüyor? **Öneri:** AsilPOS'a çevirin (`modpos-kaldirma.md` "Sahibin yapacakları" 2); b4 öncesi tamamlansın. Çevirmezseniz Yardım'da "ModPOS'lu şube" dalları görünmeye devam eder.

## 9. Canlı kopyada ölçülecekler (b2 başlamadan, kayda yazılır; canlıya bağlanmadan, taze yedekten)

Üç tablonun satır sayıları (şube başına, ilk–son gün); `branch_settings` `grp='modpos'` ve `settings.modposAyYedegi` değerleri (ay yedeği açık mı); `branches.pos_source`; son `modpos-gunler` günlük satırı
(`kaynak=` sayıları: `foy` günü kazanan kaç gün); 5 ve 8 Kasım düzeltmesi yapıldı mı; `products.note` ve `cash_reports.note` içinde "ModPOS" sayıları; Komisyonlar'ın Tuzla Kasım kanal toplamı (V4 tabanı);
`job_runs`'taki en eski "modpos" adımı. Bunlar bu belgenin §2.4, §4 ve §8 kararlarını kesinleştirir; hiçbiri tasarımı değiştirmez.
