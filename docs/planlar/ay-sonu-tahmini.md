# Tasarım: Ay sonu kâr tahmini ve başabaş

Sahibin isteği (28 Kasım 2026): "ladmin'de böyle giderse ay sonu kâr yazsın; zarar etmemek için minimum ne gerekiyor
yazsın; sen kurgula." Çerçeve: [KALANLAR.md](../../KALANLAR.md) › §4 › L3 (adım 1: bu belge; adım 2: uygulama).

Bu belge koda bakılarak yazıldı (main, 28 Kasım 2026) ve tanımlar canlı verinin yerel kopyasında yalnız okunarak
sınandı. Belgedeki bütün tutarlar uydurmadır; gerçek veriden yalnız nitel gözlem ve yöntemin isabet oranları yazıldı (§17). Sahibe soru
sorulmadı: her açık noktada önerilen seçenek **KARAR** olarak yazıldı, gerekçesi ve sonradan nasıl çevrileceği §18'de.

## Özet

- Yeni kart **"Ay sonu tahmini"**, yalnız süren ay için: Genel bakış'ta KPI satırının hemen altında, Gelir-gider'de yıl
  kartlarının altında. Şube seçiliyse şubenin, "Tümü"de işletmenin. Yönetici ve muhasebeci görür (muhasebeci yalnız
  Gelir-gider'de, salt okur); müdür ve personel görmez.
- Üç blok: **Bugüne kadar** (Gelir-gider'in bu ayki sütunu, aynen), **Böyle giderse ay sonu** (kalan günlerin cirosu
  haftanın gününe göre, temkinli / orta / iyimser), **Zarar etmemek için** (bu ayın başabaşı ve "kalan N günde günde en
  az X ₺"). İsteğe bağlı **hedef kâr** satırı.
- Rakamlar Gelir-gider motorundan gelir (`src/lib/calc/engine.ts` › `pnlMonth`); motora tek bir ekleme yapılır: ayın
  **ay sonu görünümü** (aylık kalemler ve maaş ayın tamamıyla). Tahminin hesabı saf bir modülde
  (`src/lib/calc/ay-sonu.ts`), altın testlerle.
- Genel bakış'taki eski "ay sonu tahmini" (reçeteye göre brüt kâr oranı × tempo − standart sabit gider) bu kartla
  **değiştirilir**: aynı soruya iki rakam olmasın. "Zarar etmemek için günlük satış (başabaş)" KPI'ı (standart ay,
  `breakEvenOf`) ve hesabı kalır, adı "Olağan bir ayda günlük başabaş" olur (aynı rakamı yazan her ekranda).
- Tahmin zarar gösteriyorsa yöneticinin zilinde bir satır ve pazartesi Haftalık özette bir madde.
- Yeni tablo ve göç yok. Hedef kâr `settings` tablosunda tek anahtar.

## 1. Amaç ve kapsam

Sahip iki soruya ekranda tek bakışta cevap ister:

1. "Böyle giderse bu ay kâr mı zarar mı edeceğim, ne kadar?"
2. "Zarar etmemek için kalan günlerde günde en az ne kadar satmalıyım?"

**Kapsam:**

- Yalnız **süren ay** (Türkiye saatine göre bu ay; iş günü 05:00'te döner, `src/lib/cash-report.ts` › `businessDate`).
  Biten ayın rakamı Gelir-gider'dir; kart biten ay için çizilmez.
- Kapsam soldaki şube seçicisinin kapsamıdır (`src/server/branch-scope.ts` › `currentBranchScope`): fiziksel şube ya da
  "Tümü". **Online kanal** seçiliyken kart yok (kasa satışı yok; laffogato.net satışı "Tümü"nün cirosuna girer).
- Para birimi lira; ekranda tutarlar tam lira, tahminler 100 ₺'ye yuvarlı ve "≈" ile.

**Kim görür** (`src/lib/roles.ts` › `can`):

| Rol | Genel bakış (`requireAdmin`) | Gelir-gider (`muhasebe.oku`) | Hedef kâr yazar | Zil satırı | Haftalık özet |
|---|---|---|---|---|---|
| Yönetici (`admin`) | evet | evet | evet | evet | evet (alıcılar zaten yöneticiler) |
| Muhasebeci (`accountant`) | ekran kapalı | evet, salt okur | hayır | hayır (zili yalnız cihaz uyarısı) | hayır |
| Müdür (`manager`) | kapalı | kapalı | hayır | hayır | hayır |
| Personel (`staff`) | kapalı | kapalı | hayır | hayır | hayır |

Müdür ve personel kâr ve maliyet görmez (docs/ROLLER.md); kart onlara hiçbir yoldan gitmez.

## 2. Bugün ne var (kodun bugünkü hâli)

Çerçeve yazılırken bilinmeyen ama tasarımı belirleyen var olan parçalar:

| Ne | Nerede | Nasıl hesaplıyor | Bu tasarımda |
|---|---|---|---|
| Genel bakış "Ay sonu tahmini kâr/zarar" ve "{Ay} gidişatı" kartı | `src/lib/calc/insights.ts` › `dashboard().forecast`, `forecastMonthOf`; `src/app/panel/page.tsx` › `ThirdStat`, `ForecastCard`; döküm `src/app/panel/dashboard-breakdowns.ts` › `forecastBreakdown` | POS cirosu ÷ açık gün × (ayın günü − kapalı günler) × referans satış ayının **reçeteye göre** brüt kâr oranı − **standart** aylık sabit gider (`breakEvenOf().fixed`) | Gelir-gider tanımıyla uyuşmuyor (bugüne kadarki gerçek gideri kullanmıyor, haftanın gününü bilmiyor). **Yerine bu kart geçer** (§16 PR-2). Excel dışa aktarımı (`src/app/api/export/workbook.ts`) ve Claude'un `ay_ozeti` yanıtı (`src/lib/mcp/answers/month.ts`) da yeni modüle döner |
| "Zarar etmemek için günlük satış (başabaş)" KPI | `insights.ts` › `breakEvenOf`, `requiredDailyRevenue`; Analiz, Ayarlar önizlemesi, Sabit giderler aynı rakam | (standart sabit gider + her ay girilen harcamalar − online brüt kâr) ÷ brüt kâr oranı ÷ ayda açık gün | **Kalır** ("standart ayın" günlük başabaşı, planlama rakamı); adı "Olağan bir ayda günlük başabaş" olur ve ipucuna bir cümle eklenir (§12.1, §12.6) |
| Gelir-gider motoru | `engine.ts` › `createModel` › `pnlMonth`, `pnlRowDefs`, `pnlValue` | Süren ayda aylık kalemler ve maaş `prorationDays` ile **bugüne kadarki güne** oranlanır; mal maliyeti sayım yoksa reçeteye göre tahmini (`stockFlow`, yöntem `tahmin`; şube seçiliyse `sube`) | "Bugüne kadar" bloğu bunun aynısı. Ay sonu için motora tek ekleme (§6.1) |
| Her ay girilen harcamaların ay tutarı | `engine.ts` › `monthlyExpensePlan` (E-13) | Süren ayda girilen, daha azsa geçen ayın gerçekleşeni | Henüz girilmemiş harcamaların tahmini bundan (§6.2) |
| Nakit planının satış tahmini | `src/lib/cash-plan.ts` › `salesDaily`, `planInputFromModel`; docs/NAKIT-PLANI.md › Satışlar | Son 28 günün kasa günleri, şube şube düz ortalama, en az 7 gün | Haftanın günü yok; 6 haftaya yayıldığı için orada yeterli. Kalan birkaç günde hafta sonu ağırlığı belirleyici: bu kart haftanın gününe bakar (§4; gerekçe §17) |
| Günlük kasa cirosu | `src/server/data/cash-reports.ts` › `tillRows` (kasa raporu > AsilPOS gün sonu > ModPOS föyü, şube başına günde bir satır); ciro kuralı `src/lib/cash-revenue.ts` › `dayRevenue`; Genel bakış'ın gün çubukları `src/app/panel/dashboard-daily.ts` › `monthDays` | Z toplamı − Z'nin içindeki ödenmez / ikram, KDV dahil | Kalan günlerin cirosunun geçmişi bu satırlardan |
| Şube-gün hücresi | `src/lib/kiyas.ts` › `cellReader` | satış / boş (kapalı ya da satışsız) / yok / açılmadan önce; AsilPOS'un geçiş gününden önceki deneme günü sayılmaz | Geçmişin günleri bununla sınıflanır (Kıyas'la aynı kural) |
| Kapalı günler | `special_days` tablosunun `kapali` satırları; okuyucu `src/server/closed-days.ts` › `closedDaysBetween`, saf `src/lib/closed-days.ts` › `closedDaysIn`, `closedRowApplies`; veri kümesi `Dataset.closedDays` | Raporu olan gün kapalı sayılmaz; ileri tarihliler dahil | **Özel günler ekranına bağlanmaz** (L5'te kalkacak): kaynak tablo ve bu okuyucular. Veriler ve okuyucu ekran kalksa da kalır |
| Satış kaynağı | `src/lib/sales-source.ts` › `salesSourceOf`; `src/lib/asilpos/kasa.ts` › `periodKasa`, `salesMonthKasa` | ModPOS'lu şubede ürün satış listesi ay sonunda elle yüklenir; AsilPOS'lu şubede her gece gelir | ModPOS'lu şubede süren ayın mal maliyeti "son satış ayının maliyet oranı × ciro" (motor, `cogsConsumption` › `basis: "revenue"`); kart bunu söyler (§5) |
| İşletme geneli giderler | `engine.ts` › `PnlMonthCalc.shared`, `SHARED_ROW_LABEL`; `src/lib/branch-view.ts` › `sharedCostsHidden`, `SHARED_COSTS_NOTE` | Şube seçiliyken şubenin kârına girmez, bilgi satırı; "Yalnız not" kipinde tutar yazılmaz | Kart aynı kuralı izler (§10) |
| Zil | `src/server/actions/notifications.ts` › `modelNotifications` (yalnız yönetici, seçili kapsamın modeli) | Ayın uyarıları `alerts(model, latestSalesMonth)` | Ay sonu satırı buraya, aynı modelle (§11.1) |
| Haftalık özet | `src/lib/weekly/core.ts`, `items.ts`; `src/server/weekly/collect.ts` › `COLLECTORS` (işletmenin tamamıyla) | Lira değerli maddeler büyükten küçüğe | Yeni kaynak `ay-sonu` (§11.2) |
| Dönem kapanışı | `src/lib/closed-period.ts`; docs/DONEM-KAPANISI.md | Yalnız biten ay kapanır; kapalı aya düşen kayıt kararla açık aya alınabilir | Süren ay kapanamaz. "Bu aya al" denen eski fatura süren ayın Gelir-gider'ine girer, kart onu bugüne kadarki gider sayar (tek seferlik; ölçeklenmez) |

## 3. Tanımlar

### 3.1 Ciro

- **Kârın cirosu KDV hariçtir**, Gelir-gider'in `TOPLAM CİRO (KDV hariç)` satırı: `PnlMonthCalc.revenueTotalNet`
  = kasanın KDV hariç cirosu (`revenueNet`, `posNet`: AsilPOS günlerinin KDV'si kendi dökümünden, karaoke hizmeti %20)
  + laffogato.net online satışı (`site.total`, KDV hariç; yalnız "Tümü"de).
- **Kasa cirosu KDV dahildir**: `PnlMonthCalc.revenue` (= `months.pos_revenue` ya da kasa raporlarının toplamı;
  Z'deki gibi). Sahibin her gün gördüğü rakam bu. **Başabaş bloğu KDV dahil kasa cirosuyla** yazılır (§8), kâr
  blokları KDV hariç. Her blok başlığında hangisi olduğu yazar.
- **KDV oranı q** (kasa cirosunu KDV hariçe çeviren): `q = revenueNet ÷ revenue` (bugüne kadar, ikisi de > 0);
  yoksa geçen kapanmış ayınki; o da yoksa `1 ÷ (1 + Ayarlar.kdv)`. Karaoke payı oranı kendiliğinden taşır.

### 3.2 Gelir-gider satırları: değişken mi, sabit mi

Ayrım Gelir-gider'in kendi bölümleriyle yapılır; yeni bir sınıflama yok. **Değişken** = cironun her lirasıyla artan;
**sabit** = ciroya bağlı olmayan.

| Gelir-gider satırı (anahtar) | Bölüm | Sınıf | Ay sonuna nasıl taşınır |
|---|---|---|---|
| `purchase:*` (tedarikçi faturaları), mal kategorisindeki `expense:<id>`, `manual:diger_mal` | mal | yalnız mal maliyetinin girdisi | Ayrı sayılmaz: `total:cogs` içinde |
| `stock:opening`, `stock:purchased`, `stock:closing` | devir | yalnız mal maliyetinin girdisi | Ayrı sayılmaz |
| `total:cogs` CİRO İÇİN KULLANILAN MALIN MALİYETİ | devir | **değişken** (m) | Kalan ciro × mal oranı (§5) |
| `personnel:net`, `personnel:employer`, `personnel:meal` | personel | **sabit** | Ayın tamamı, motorun ay sonu görünümü (§6.1) |
| `personnel:parttime` | personel | **sabit** | Vardiya planındaki bütün günler (§6.3) |
| `manual:personel_extra` | personel | **sabit**, elle | Yazılmadıysa tekrarlayan kuralı (§6.2 b) |
| `fixed:<id>` (her bölümde) | personel, faturalar, kira, genel | **sabit** | Aylık / haftalık / yıllık: ayın tamamı; günlük: tahmini açık gün × tutar; elle yazılmış hücre ayın tutarıdır, ölçeklenmez (§6.1) |
| `stopaj:<id>` | kira | **sabit** | Ayın tamamı (§6.1) |
| mal dışı `expense:<id>` (Aylık harcamalar ve bağlı fatura kategorisi) | faturalar, kira, genel | **sabit** | Girilen tutar; "her ay girilir" kategoride eksik kısım tahmin (§6.2 a) |
| `manual:su`, `manual:dogalgaz`, `manual:ciro_kirasi`, `manual:sigorta`, `manual:harici`, `manual:diger` | faturalar, kira, genel | **sabit**, elle | Yazılmadıysa tekrarlayan kuralı (§6.2 b). CİRO KİRASI ciroya bağlı olsa da elle yazıldığı için sabit sayılır (§18 K17) |
| `commission:pos` BANKA POS KOMİSYONU | komisyon | **değişken** (b) | Kalan ciro × POS oranı |
| `commission:<tedarikçi>` (Komisyon faturaları: yemek kartı, platform) | komisyon | **değişken** (f) | Kalan ciro × fatura komisyonu oranı; faturalar gecikmişse geçen ayın oranı (§5) |
| `shared:total` İŞLETME GENELİ PAYI (bilgi) | isletme | kâra girmez | Şube kipinde bilgi satırı (§10) |
| `revenue`, `revenueNet`, `site:*`, `revenue:total` | sonuc | ciro | §3.1, §4 |

Kısaltmalar (bütün belge boyunca; hepsi KDV hariç, R dışında):

- `R` = `revenueTotalNet` (bugüne kadar), `Rk` = `revenue` (kasa, KDV dahil, bugüne kadar).
- `V` = `cogs + sections.komisyon` (bugüne kadarki değişken), `S` = `sections.personel + faturalar + kira + genel`
  (bugüne kadarki sabit). Gelir-gider'deki kâr: `B = R − V − S` = `PnlMonthCalc.profit`.
- `S_son` = aynı dört bölümün motorun ay sonu görünümündeki toplamı (§6.1).
- `E` = henüz girilmemiş tekrarlayan giderlerin tahmini (§6.2), `E_kom` = gelmemiş komisyon faturalarının tahmini (§5).
- `v` = değişken maliyet oranı (§5), `c = 1 − v` = katkı payı oranı.

### 3.3 Birebir kural: bugüne kadar net, ay sonunda Gelir-gider'dir

1. "Bugüne kadar" bloğunun her rakamı `model.pnlMonth(ay)`'ın kendi alanıdır (`revenueTotalNet`, `revenue`, `cogs`,
   `sections.*`, `profit`); kart hiçbirini yeniden hesaplamaz. Bu yüzden "Bugüne kadar net" her an Gelir-gider'in o
   ayki **KÂR / ZARAR** hücresiyle aynı sayıdır (aynı kapsamda, aynı rolde).
2. Motorun ay sonu görünümü (`pnlMonth(ay, { monthEnd })`, §6.1) **biten bir ayda** `pnlMonth(ay)` ile hücre hücre
   aynıdır (altın test, §15.2). Yani tahminin sabit gider kısmı, ay bitip veri tamamlandığında Gelir-gider'in o ayki
   sabit gider toplamıdır.
3. Ay sonu tahmini toplamsal kurulur: `bugüne kadar + kalan`. Kalan ve eksik gün kalmadığında (son raporun günü
   ayın son günü) tahmin = `B − (S_son − S) − E − E_kom` ve `S_son = S` olur: tahmin, Gelir-gider eksi yalnız henüz girilmemiş
   kalemlerin tahminidir. O kalemler girilince fark kapanır.
4. Ay bitince (`ay < currentMonth`) kart kalkar; Genel bakış ve Gelir-gider o ayın gerçek rakamını gösterir.

## 4. Kalan günlerin cirosu

Her şeyin temeli şube şubedir; "Tümü" şubelerin toplamıdır (§10).

### 4.1 Şubenin "son günü" (kesim)

Şube `b`'nin Gelir-gider'de sayılan son günü `kesim_b`:

- Ay bilgisi kasa raporlarından geliyorsa (`info.sources.posRevenue === "kasa"`): `info.kasa.till.to` (son raporun
  günü; süren ayda dün, bugünün raporu girildiyse bugün).
- Elle yazılmışsa: ayın 1'i + `prorationDays(info) − 1` (motor da sabit gideri bu günle oranlar). Kasa raporları
  daha ileri bir günü gösteriyorsa kart uyarır (§12.4, not `elle-ay`).
- Ay bilgisi hiç yoksa (ayın ilk sabahı): ayın 1'inden bir önceki gün (bütün günler kalandır).

"Tümü"de şubenin bilgisi `info.byBranch[b]`'den okunur (motorun `branchDays`'iyle aynı kaynak).

### 4.2 Kalan günler ve eksik günler

- **Kalan günler** `D_b`: `kesim_b`'den sonraki gün → ayın son günü; şubenin açılış gününden (`branches.opened_on`)
  önceki günler ve **kapalı işaretli** günler (şubenin kendi satırı ya da işletme geneli satır; `closedRowApplies`)
  hariç.
- **Eksik günler** `M_b`: `[from, kesim_b]` içinde raporu olmayan günler, `info.kasa.till.missing` (onay bekleyen geç
  raporlar dahil; kapalı işaretliler zaten bunda değil). Yalnız kasa kaynaklı ayda. Bu günler **satış günü sayılır**
  ve kalan günler gibi tahmin edilir (cirosu Gelir-gider'e henüz girmedi); kart bunu söyler (§12.4, not `eksik-gun`).
- `N` (kartın "kalan N gün"ü) kapsamın kalan günüdür: tek şubede `|D_b|`; "Tümü"de Tümü'nün kendi ay bilgisinin
  (`info`) kesiminden sonraki günler, bütün şubelerin kapalı işaretli olduğu günler hariç.

### 4.3 Geçmiş (dayanak)

Şubenin geçmişi `H_b`: `kesim_b − 55` ile `kesim_b` arasındaki (8 hafta) **satışlı** günler, `cellReader` ile:
yalnız `kind: "satis"` hücreleri (Z toplamı > 0, ciro `dayRevenue` kuralıyla, KDV dahil). Ayrıca:

- **Şubenin ilk satış günü sayılmaz** (açılış günü yarım gündür; gerçek veride belirgin düşük, §17).
- Kapalı, satışsız ve verisi olmayan gün gözlem değildir (0 sayılmaz).
- AsilPOS'un geçiş gününden önceki deneme günleri `cellReader` ve `tillRows` tarafından zaten dışarıda.
- Kasa türü ayrılmaz: ModPOS'lu şubede gün personelin kasa raporundan (rapor yoksa, Ayarlar › ModPOS › Ay rakamına
  yedek açıkken kapanmış ModPOS föyünden), AsilPOS'lu şubede her gece gelen gün sonundan ya da kasa raporundan gelir;
  `tillRows` ikisini aynı satır biçiminde verir. Fark yalnız mal maliyetindedir (§5).

### 4.4 Günün tahmini: haftanın günü, son dört gözlemin ortancası

Kalan ya da eksik her gün `d` için, `w` = `d`'nin haftanın günü:

1. `H_b`'den `w` gününe ait **en yeni 4 gözlem** alınır (`gözlem_w`).
2. En az 2 gözlem varsa: değerler küçükten büyüğe sıralanır;
   - **orta** = ortanca,
   - **temkinli** = alt yarının ortalaması (ilk ⌈n/2⌉ değer),
   - **iyimser** = üst yarının ortalaması (son ⌈n/2⌉ değer).
   4 gözlemde `a ≤ b ≤ c ≤ d`: temkinli `(a+b)/2`, orta `(b+c)/2`, iyimser `(c+d)/2`.
3. 2'den az gözlem varsa (o gün hep kapalıydı ya da yeni şube): `H_b`'nin son 28 günündeki bütün gözlemlere aynı
   kural (haftanın günü olmadan); kalite "az veri" olur.

Şubenin kalan cirosu (KDV dahil) `K_b = Σ (D_b ∪ M_b)` üç değerle: `K_b,temkinli`, `K_b,orta`, `K_b,iyimser`.

Neden ortanca ve neden dört hafta: gerçek veride tek tek günler ötekilerden çok ayrılabiliyor; ortanca onları
yutar. Geriye dönük denemede bu yöntem düz ortalamadan belirgin iyi (§17).

### 4.5 Ne zaman "henüz erken"

| Şubenin `|H_b|` (açılış günü hariç) | Tek şube kartı | "Tümü"de o şubenin payı |
|---|---|---|
| 0 | "Henüz erken: bu şubede kasa verisi yok" | Kalan cirosu 0; not `veri-yok-sube` |
| 1–13 | "Henüz erken: {n} günlük kasa verisi var" (tahmin rakamı yok) | **Kaba**: bütün gözlemlerin ortancası (haftanın günü yok, §4.4 madde 3'ün kuralı her güne); kalite "az veri", not `kaba-sube` |
| 14–20 ya da bir kalan gün §4.4 madde 3'e düştü | Tahmin var, kalite **"az veri"** | Aynı |
| ≥ 21 ve her kalan günün en az 3 gözlemi var | Tahmin var, kalite **"iyi"** | Aynı |

"Henüz erken" durumunda kart yine **Bugüne kadar** ve **Zarar etmemek için** bloklarını gösterir (başabaşın kalan
günlere bölünmesi geçmişe ihtiyaç duymaz; §8). "Tümü"de en az bir şube tahmin verebiliyorsa tahmin vardır; hiçbiri
veremiyorsa "Tümü" de "henüz erken"dir.

**Ayın ilk günleri** "henüz erken" değildir: geçmiş geçen aydan gelir. Yalnız oranlar geçen aydan alınır (§5) ve kart
"Ayın ilk günleri: tahmin çoğunlukla geçen haftalara dayanıyor" der (not `ay-basi`).

### 4.6 Online satış (yalnız "Tümü")

laffogato.net satışı kasadan geçmez ve günlük değil, ay kaydı olarak çekilir (`site`). Kalan pay düz tempoyla:
`s = site.total ÷ g × (dim − g)`; `g` = kaydın çekildiği günün (İstanbul) dünü, ayın gün sayısı olarak (Nakit
planının kuralı). `g < 1` ise `s = 0`. Üç senaryoda aynı. Gerçek veride cironun küçük bir payı (§17).

## 5. Değişken maliyet oranı

`v = m + b + f` (hepsi bugüne kadarki `R`'ye oran):

- `m` = `cogs ÷ R` (mal maliyeti),
- `b` = `commission:pos ÷ R` (banka POS komisyonu),
- `f` = `(sections.komisyon − commission:pos) ÷ R` (komisyon faturaları; şube seçiliyken 0: komisyon faturaları
  işletme genelidir, `book(..., sharedItem: true)`).

**Kaynak kuralı (KARAR, §18 K5):**

1. **Bu ayın oranı**, şu iki koşulda: bugüne kadarki açık gün `info.openDays ≥ 7` ve `R > 0`. Gerekçe: aynı motorun
   bu ayki tahmini; mal maliyeti oranı aydan aya birkaç puan oynuyor (§17), geçmiş ayların ortalaması bu ayı
   yansıtmaz.
2. Değilse (ayın ilk 6 açık günü, ya da ciro yok) **geçen kapanmış ayın** `m`, `b`, `f`'si (`pnlMonth(ay − 1)`,
   cirosu > 0 ise). O da yoksa oran **bilinmez**: ne tahmin ne başabaş; kart "Henüz erken: maliyet oranı için en az
   7 açık gün gerekiyor" der.
3. **Komisyon faturası gecikmesi** (yalnız "Tümü"; madde 1'de): yemek kartı ve platform faturaları haftalık ve
   gecikmeli gelir. Geçen ayın `f_önce > 0` ve bu ayın `f < f_önce ÷ 2` ise `f` yerine `f_önce` kullanılır; bugüne
   kadarki eksik kısım `E_kom = (f_önce − f) × R` tahmin olarak eklenir (not `komisyon-gecikme`). Fatura geldikçe bu
   ayın oranı yükselir, kural kendiliğinden düşer.
4. **Hiç sayım yokken** (`cogsMethod === null`: motorun eski kuralı, mal maliyeti = alınan faturalar) mal faturaları
   gecikmeli düştüğü için `m` düşük çıkar: `m` için geçen kapanmış ayınki kullanılır (not `mal-fatura`). Sayım varken
   (yöntem `tahmin`, `dagitim`, `sayim`, `sube`) süren ayın mal maliyeti faturadan değil reçeteden gelir; **eksik mal
   faturası tahmini bozmaz**.

Kartta "Değişken maliyet" satırının ipucu kaynağı söyler: "Bu ayın oranı: mal %30,0 + POS %2,0 + komisyon faturaları
%0,8 (geçen ayın oranı; faturalar gelmedi)". ModPOS'lu şubede ürün satış listesi ay sonunda yüklendiği için mal
maliyeti motorda "satış listesi yok: KDV hariç ciro × son satış ayının maliyet oranı"dır (`cogsConsumption` ›
`basis: "revenue"`); ipucu motorun `cogsInfo` metnini olduğu gibi ekler.

## 6. Sabit giderler

### 6.1 Motorun ay sonu görünümü (tek motor değişikliği)

`pnlMonth(month)` süren ayda aylık kalemleri ve maaşı bugüne kadarki güne oranlar (`prorationDays(info, closed)`,
`closed = month < currentMonth`). Ay sonu için aynı işlev **ay bitmiş gibi** çalışır:

```ts
// src/lib/calc/engine.ts
export interface MonthEndDays {
  /** Ayın tahmini açık günü: bugüne kadarki açık gün + kalan ve eksik günler (kapalı işaretliler hariç) */
  openDays: number;
  /** "Tümü"de şube şube aynısı (info.byBranch); verilmeyen şube kendi bilgisiyle */
  byBranch?: Readonly<Record<string, number>>;
}
function pnlMonth(month: string, opts?: { monthEnd?: MonthEndDays }): PnlMonthCalc;
```

`monthEnd` verilince yalnız şunlar değişir (ayrı önbellek anahtarı `${month}|son`):

- `closedMonth = true`; oranlamanın ay bilgisi `{ ...info, openDays: monthEnd.openDays }` (şubelerde
  `byBranch[b]`). Kasa kaynaklı ayda `prorationDays(…, true)` ilk raporun gününden ay sonuna kadardır (ayın tamamı;
  ay ortasında açılan şubede açılış gününden ay sonuna). Elle yazılmış ayda tahmini açık gün.
- `fullDays` ve `sharedFullDays` ("açık güne göre oranla" kapalı kalem, kira varsayılanı) kapanmış aydaki gibi ayın
  tamamı.
- Part-time: `calledDaysOf(x, month, { planned: true })` (Vardiya planındaki bütün günler) ile ayrı bir
  `personnelSummary`.
- Günlük (`gunluk`) kalem: `fixedForMonth(..., openDays = monthEnd.openDays)`.
- Yemek kartı: `asilposMealDaysOf` süren ayda zaten null (Ayarlar'daki gün); oran 1.
- Ciro, mal maliyeti, komisyon, harcama, fatura ve elle hücreler **değişmez** (bugüne kadarki).
- `monthEnd` verilmeyen her çağrı bugünkü sonucu bayt bayt verir (bütün var olan testler değişmeden geçer).

`S_son` = bu görünümün `sections.personel + faturalar + kira + genel`'i. **Elle yazılmış hücre** (Gelir-gider'de
üzerine yazılan `fixed:<id>`, `personnel:*`, `stopaj:<id>`) iki görünümde de aynı değerdir: ayın tutarı sayılır,
ölçeklenmez (gerçek veride ileri aylar için önceden yazılmış hücreler var, §17).

### 6.2 Henüz girilmemiş tekrarlayan giderler (`E`)

Yalnız iki kaynak "tekrarlayan" sayılır (KARAR, §18 K6):

**a) Aylık harcamalar'da "her ay girilir" kategoriler** (mal dışı, etkin): `model.monthlyExpensePlan(ay)`'ın her
satırı için `source === "carried"` ise eksik = `amount − entered` (> 0). Etiket: "{kategori} (geçen ayın tutarı; bu
ay girilmedi)" ya da "(bu ay daha az girildi)". Başabaş KPI'ı ve nakit planı aynı kuralı (E-13) kullanır: aynı rakam
her yerde.

**b) Gelir-gider'e elle yazılan satırlar** (`MANUAL_PNL_ROWS`, mal hariç; işletme genelidir, yalnız "Tümü"de): satır
bu ay yazılmamışsa ve **son iki kapanmış ayın ikisinde de** yazılmışsa (tutar > 0) tahmin = **geçen ayın tutarı**.
Etiket: "SU GİDERİ (geçen ayın tutarı; bu ay yazılmadı)". Tek ay yazılmış satır (ör. bir kerelik tamir) tekrarlayan
sayılmaz.

Sayılmayanlar ve nedeni:

- **Sabit giderler** (`fixed_expenses`) tahmin değildir: tanımlı tutarlarıyla zaten ayın tamamı sayılır (§6.1).
- **"Her ay girilir" işaretsiz bağlı fatura kategorileri** düzensiz sayılır; ipucu "Bir gideri her ay beklemek için
  Aylık harcamalar'da 'her ay girilir' yapın" der.
- **Mal faturaları** değişken maliyetin içinde (§5).

Kartta tahmin olan kalemler ayrı satırda, "tahmin" rozetiyle ve toplamıyla görünür (§12.3); girilince kendiliğinden
düşer.

### 6.3 Maaşlar

- Gelir-gider maaşı **Maaşlar'daki tanımdan** sayar (`staff`, `staff_versions`; `personnelFor`), her ay girilen bir
  kayıttan değil. Maaşın ödenip ödenmediği (Ödemeler, kasadan çıkan, avans) kârı ve tahmini değiştirmez. Bu yüzden
  maaş için "henüz girilmedi" tahmini yoktur: ay sonu görünümü maaşı ayın tamamıyla sayar.
- Ay içinde işe başlayan ya da ayrılan kişi `startMonth` / `endMonth` kuralıyla (motor).
- Part-time: Vardiya planındaki ayın bütün günleri (`planned: true`). Ayın kalan günleri için plan yoksa ücret yalnız
  planlanan günlerle sayılır ve kart "Vardiya'da ayın kalanı planlanmamış: part-time ücreti yalnız planlanan günlerle"
  der (not `parttime-plan`; part-time kişi var ve kişinin bu aydaki son planlı günü `kesim`'den önceyse).
- Gelir-gider'de maaş hücresine elle yazılmış tutar ayın tutarıdır (§6.1).

## 7. Ay sonu kârı ve aralık

Kapsamın değerleri: `B`, `S`, `S_son`, `E`, `E_kom`, `v`, `c`, `q`, `s`, `K` (kasa, KDV dahil: şubelerin `K_b`
toplamı, üç senaryo).

```
A        = B − (S_son − S) − E − E_kom          // kalan günlerde hiç satış olmasa ay sonu
Kâr(K)   = A + (q × K + s) × c
temkinli = min(Kâr(K_temkinli), Kâr(K_iyimser)) // c < 0'da sıra döner; aralık her zaman küçükten büyüğe
orta     = Kâr(K_orta)
iyimser  = max(Kâr(K_temkinli), Kâr(K_iyimser))
```

- Ay sonu ciro (KDV hariç, orta): `R + q × K_orta + s`.
- Ay sonu değişken maliyet (orta): `V + E_kom + v × (q × K_orta + s)`.
- Ay sonu sabit gider: `S_son + E`.
- Kalan gün yoksa `K = 0`, `s = 0`: tahmin `A`'dır (§3.3 madde 3).
- Oran bilinmiyorsa (§5 madde 2) ya da kapsam "henüz erken"se (§4.5) kâr tahmini yok.

## 8. Başabaş ve "kalan N günde günde en az"

Kalan günlerde kâr sıfır olsun diye gereken kasa cirosu (KDV dahil):

```
K_0 = (−A ÷ c − s) ÷ q                 // c > 0 iken
Bu ayın başabaş kasa cirosu = Rk + K_0  // KDV dahil
Kalan                        = max(0, K_0)
Günde en az                  = Kalan ÷ N   (N > 0)
```

- Bu, çerçevedeki "sabit gider ÷ katkı payı oranı"nın aynısıdır: bu ayın oranı kullanıldığında (§5 madde 1, gecikme
  düzeltmesi dahil) `B − E_kom = R × c − S` olur ve başabaş = `((S_son + E) ÷ c − ay sonu online) ÷ q`. Toplamsal
  biçim seçildi çünkü ayın ilk günlerinde (oran geçen aydan) de kâr tahminiyle tam tutarlı kalır: "orta tahmin < 0"
  ile "kalan cironun ortası < kalan başabaş" her zaman aynı şeydir.
- `K_0 ≤ 0`: "Bu ayın sabit giderleri karşılandı; kalan her satış kâra yazar." Başabaş satırında "aşıldı" yazar.
- `N = 0` ve `Kalan > 0`: "Ayın günleri bitti; kalan raporlar girilince Gelir-gider kesinleşir."
- `c ≤ 0` (değişken maliyet cironun %100'ü ya da fazlası): başabaş **yok**. Kart "Her satış zarar ettiriyor:
  değişken maliyet cironun %{v}'i" der (§12.4). Kâr tahmini yine yazılır.
- `0 < c < 0,10`: başabaş yazılır, yanında uyarı "Katkı payı çok düşük (%{c}): başabaş çok yüksek çıkıyor; fiyat ve
  reçete maliyetine bakın".
- **Kapalı günler** `N`'e girmez (§4.2); kira ve maaşı düşürmez (motor: kasa kaynaklı ayda kapalı gün oranı
  değiştirmez). Kapalı gün arttıkça "günde en az" büyür.
- Karşılaştırma satırı: "Son 4 haftada bu günler ≈ {K_orta ÷ N} ₺ / gün" (aynı günlerin ortası; kalan günlerin
  hafta sonu ağırlığını taşır).

## 9. Hedef kâr

- **Ne:** aylık hedef kâr, Gelir-gider'in kârı gibi KDV hariç. Her ay için aynı (aya bağlı değil). Boşsa hedef satırı
  yok.
- **Nerede:** `settings` tablosu, tek anahtar `aySonuHedef`, değer `{ "hepsi": 60000, "<şube kimliği>": 40000 }`
  (kapsam → tutar; `ALL_BRANCHES` ya da şube kimliği). `DEFAULT_SETTINGS`'e ve `Settings` türüne girmez: okuma
  `src/server/data/ay-sonu.ts` › `loadProfitTarget(scope)` anahtarı doğrudan okur, şema zod (bozuk ya da eksik değer
  "hedef yok"); yazma tek satır upsert (`onConflictDoUpdate`, `saveStaffRates`'teki gibi). **Göç yok.** Gerekçe (§18
  K10): bu bir işletme ayarı; `integration_state` belirteç ve eşitleme durumu tutar (yedekte bazı anahtarları dışarıda
  kalır, docs/YEDEK.md); `branch_settings` yalnız şube satırı tutar (yabancı anahtar `branches`), "Tümü"nün yeri yok.
  Kendi anahtarını `settings`'e yazan başka modül de var (`src/server/mutabakat/store.ts` › `POS_BLOCK_DAYS_SETTING`).
- **Doğrulandı (koda bakarak):** genel yükleyici `settingsFromRows` (src/lib/constants.ts, 79. satır) yalnız
  `DEFAULT_SETTINGS`'teki anahtarları alır, bilinmeyen anahtarı yok sayar; Ayarlar'ın kaydı `saveSettings`
  (src/server/actions/settings.ts, 150–152. satırlar) yalnız bilinen anahtarı yazar ve siler, `aySonuHedef`'e dokunmaz;
  tam yedek tabloları `information_schema`'dan bulur (src/server/backup/core.ts, 56. satır) ve `settings` için kural
  yoktur (src/lib/backup/format.ts › `TABLE_RULES`): anahtar bütün satırlarla yedeğe girer, geri yükleme onu özel
  işlemez.
- **Şube başına:** evet; her kapsamın kendi hedefi. "Tümü"nün hedefi şubelerin toplamı değildir (işletme geneli
  giderler yalnız Tümü'de).
- **Kim değiştirir:** yalnız yönetici. Eylem `src/server/actions/ay-sonu.ts` › `saveProfitTarget({ scope, amount })`:
  `requireAdmin()`, kapsam oturumdan değil gövdeden ama `listBranches` ile doğrulanır; tek işlem, sonra
  `logActivity(me, "Hedef kâr", "Tümü: 50.000 ₺ → 60.000 ₺")` (kaldırınca "→ yok"); `refresh()`. Doğrulama:
  `amount` null ya da 0 < tutar ≤ 100.000.000; değilse "Hedef kâr sıfırdan büyük bir tutar olmalı".
- **Hesap:** `K_hedef = ((T − A) ÷ c − s) ÷ q`; "Hedef kâr {T} için kalan {N} günde günde en az ≈ {K_hedef ÷ N} ₺".
  Orta tahmin ≥ T ise "Bu tempoyla hedefe ulaşılıyor (≈ {orta})". `c ≤ 0` iken hedef satırı "hesaplanamaz".
- **Ekran:** kartın başlığında yöneticiye "Hedef kâr" düğmesi (ikincil, küçük; telefonda 44 px). Pencere (`Dialog`;
  telefonda alttan açılan sayfa):
  - Başlık: "Aylık hedef kâr"
  - Alan: "Hedef kâr (KDV hariç)" · `Field` + `NumberInput` (src/components/ui/form.tsx), `inputMode="decimal"`, 16 px ·
    örnek "Ör. 50.000"
  - Açıklama: "{Tümü / Marina} için her ay aynı hedef. Kâr Gelir-gider'deki gibi KDV hariçtir. Boş bırakırsanız hedef
    satırı görünmez."
  - Düğmeler: "Kaydet" · "Vazgeç" · (hedef varsa) "Hedefi kaldır"
  - Bildirim: "Hedef kâr kaydedildi" / "Hedef kaldırıldı"
  Muhasebeciye düğme çizilmez (`isReadOnly`); hedef satırı ona da görünür.

## 10. Şube kipi ve "Tümü"

- **Şube seçili:** kart şubenin Gelir-gider'idir. İşletme geneli giderler (şubesi boş sabit gider ve stopajı, şubesi
  boş harcama, elle hücreler, komisyon faturaları) şubenin `B`'sine, `S_son`'una, başabaşına ve tahminine girmez
  (sahibin kararı 4, docs/SUBE.md). Kartın altında bilgi notu: ay sonu görünümünün `shared.total`'ı ile "İşletme geneli
  giderler bu şubenin hesabına girmez: bu ay ≈ {tutar} (Tümü'de bir kez sayılır)". "Yalnız not" kipinde
  (`sharedCostsHidden`) tutarsız `SHARED_COSTS_NOTE`.
- **"Tümü":** `B`, `S`, `S_son` Tümü'nün Gelir-gider'idir (işletme geneli bir kez). Kalan ciro şubelerin kalan
  cirolarının toplamıdır; her şube **kendi** kesimi, açılış günü, kapalı günleri ve geçmişiyle (§4). Kapalı gün
  okuması şube şubedir (Tümü'nün `Dataset.closedDays`'i bütün şubelerin birleşimidir, kullanılmaz; §14.2).
- **Şube verisi eksik:** eksik raporlu gün satış günü sayılır (§4.2); verisi hiç olmayan şubenin kalanı 0 ve not;
  yeni şube kaba tahminle (§4.5). Ay ortasında açılan şube motorda açılış gününden oranlanır (`prorationDays`, ilk
  rapor günü), kart ayrıca bir şey yapmaz.
- Online kanal ve pasif şube kalan ciroya girmez; pasif şubenin bu ayki gideri Gelir-gider'deyse oradadır.

## 11. Uyarılar

Ortak koşul (`alert`, saf modülde; §14): kapsamın tahmini var (durum `tahmin`), kesim ayın en az 7'si (ayın ilk
günlerinde geçmiş haftalar ağır basar, alarm üretmesin), orta tahmin < 0 ve zarar ≥ max(1.000 ₺, ay sonu cironun
%1'i) (sıfır çevresinde gidip gelmesin).

### 11.1 Zil (yalnız yönetici, seçili kapsam)

`modelNotifications` içinde, aynı `loadModel()` ile; `group: "uyari"`, `kind: "warning"`, `unread: true`.

- Başlık: `Kasım böyle giderse zararla kapanır: ≈ −18.000 ₺`
- Gövde: `Zarar etmemek için kalan 8 günde günde en az ≈ 31.500 ₺ ciro gerekiyor (son 4 haftada bu günler ≈ 26.000 ₺).`
  `c ≤ 0` iken: `Değişken maliyet cironun %102'si: satış arttıkça zarar büyüyor. Fiyatlara ve reçete maliyetlerine bakın.`
- Bağlantı: `/panel#ay-sonu-tahmini`
- `timeLabel`: ayın kısa adı (`monthShort`).
- **Tekrar etmeme:** kimlik `uyari-aysonu-<ay>-<k>`, `k = ⌊zarar ÷ 10.000⌋`. Okunan satır aynı ay içinde zarar bir
  sonraki 10.000 ₺'lik basamağa geçmedikçe yeniden okunmamış olmaz; tahmin kâra dönünce satır kalkar; yeni ay yeni
  kimliktir.

### 11.2 Haftalık özet (pazartesi, işletmenin tamamı)

Yeni kaynak `ay-sonu` (`WeeklySource`, `SOURCE_LABELS`: "Ay sonu tahmini"; `VALUED_ORDER`'da `nakit`'ten sonra).
Toplayıcı `COLLECTORS`'a eklenir, öteki model okuyucularıyla aynı `loadModel()`'i paylaşır (4 sn sınırı).

- Koşul: ortak koşul, "Tümü" için. Ayın ilk 6 gününde madde çıkmaz.
- Madde: `key: "aysonu:2026-11"`, `tl` = zarar (100 ₺'ye yuvarlı), `href: "/panel#ay-sonu-tahmini"`, `action: "Ay sonu
  tahminine bak"`.
- Başlık: `Kasım böyle giderse ≈ 18.000 ₺ zararla kapanır`
- Ayrıntı: `Zarar etmemek için kalan 8 günde günde en az ≈ 31.500 ₺ ciro gerekiyor · son 4 haftada bu günler ≈ 26.000 ₺`
- Lira değerli madde olduğu için zarar sürdükçe her hafta gelir (docs/HAFTALIK-OZET.md › Tekrar); ay dönünce anahtar
  değişir. Kişi adı ve şube adı yok.

### 11.3 Sabah e-postası

Girmez (KARAR, §18 K12): sabah e-postası "bugünün haberi"dir; tahmin her gün değişir, her sabah yazmak gürültü olur.
Şablondaki `forecast` yuvası boş kalır.

## 12. Ekran

### 12.1 Yerleşim

- **Genel bakış** (`src/app/panel/page.tsx`): KPI ızgarasının hemen altında, uyarılar ve maliyet kartından önce,
  tam genişlik kart, çapa `id="ay-sonu-tahmini"`. Seçili ay ne olursa olsun süren ayın kartıdır (bugünkü
  `ForecastCard` gibi), başlık ayın adını taşır. Yıl grafiğinin yanındaki `ForecastCard` kalkar, grafik tam genişlik
  olur. Süren ayda satış listesi yokken KPI satırının üçüncü rakamı (`ThirdStat`) "Ay sonu tahmini kâr/zarar" yine
  durur ama değeri bu kartın **orta** tahminidir ve dökümü kartın dökümüdür (§12.5); bilgi ipucu yeni yöntemi anlatır.
- **Başabaş KPI'ının adı:** Genel bakış'taki "Zarar etmemek için günlük satış (başabaş)" KPI'ı ve hesabı kalır, etiketi
  **"Olağan bir ayda günlük başabaş"** olur; kartın "kalan N günde günde en az" satırıyla yan yana karışmasın. "Aynı
  rakam, aynı ad" için bugün bu rakamı başka adla yazan yerler de aynı adı alır: Genel bakış'ın dökümü
  (`src/app/panel/dashboard-breakdowns.ts` › `breakEvenBreakdown`: başlık ve toplam satırı "Başabaş günlük ciro"),
  Analiz (`src/app/panel/analiz/analysis-client.tsx`: "Başabaş günlük ciro"), Ayarlar önizlemesi
  (`src/app/panel/ayarlar/settings-client.tsx`: "Başabaş günlük ciro (bu ay)"), Sabit giderler
  (`src/app/panel/giderler/expenses-client.tsx`: "Başabaş için günlük ciro"); aynı rakamı yazan Yardım listesi
  (`src/app/panel/yardim/page.tsx`), Excel dışa aktarımı (`src/app/api/export/workbook.ts`: "Zarar etmemek için GÜNLÜK
  ciro") ve Claude'un ay özeti (`src/lib/mcp/answers/month.ts`) de. "Başabaş aylık ciro" gibi ara satırlar "Olağan bir
  ayda başabaş (aylık)" olur. KPI ızgarasının etiket yüksekliği yorumu (`page.tsx`, "en uzun etiket") yeni ada göre
  güncellenir. İpucu cümlesi (§12.6) kalır.
- **Gelir-gider** (`src/app/panel/gelir-gider/page.tsx`): seçili yıl süren ayı içeriyorsa yıl kartlarının (`#kar-zarar`)
  altında, şube kırılımı kartından önce, aynı kart, aynı çapa. Telefon dahil her genişlikte (Gelir-gider'in ay seçimi
  `?ay=` istemcide; kart onu izlemez, yalnız süren ay).
- Online kanal seçiliyken iki ekranda da kart yok.

### 12.2 Kartın düzeni

`Card` + `CardHeader` (ikon `CalendarClock`):

- Başlık: `{Ay} ay sonu tahmini` (ör. "Kasım ay sonu tahmini") + `InfoTip` (§12.6 metni).
- Açıklama: `{Kesim günü} itibarıyla · {N} gün kaldı` (ör. "20 Kasım itibarıyla · 10 gün kaldı"); şube seçiliyse
  önünde şube adı ("Marina · …").
- Eylem: yöneticiye "Hedef kâr" düğmesi.

İçerik üç blok; xl'de yan yana üç sütun (`grid xl:grid-cols-3`), daha darda alt alta. Her blok bir `Well`, satırlar
`KeyValue`, tutarlar `whitespace-nowrap`, eksi tutarlar `Signed`. Uyarılar blokların altında `NoticeGroup` (en çok 2
açık, `foldPlan`).

### 12.3 Metinler (tamamı)

**Blok 1 · Bugüne kadar** (alt başlık: "KDV hariç, Gelir-gider'deki gibi")

| Satır | Değer | Ek |
|---|---|---|
| Ciro | `R` | "{gün} günde" |
| Ürün maliyeti | `cogs` | yöntem rozeti: "reçeteye göre tahmini" (yöntem `tahmin` / `sube`), "sayım" |
| Kart ve platform komisyonu | `sections.komisyon` | |
| Sabit giderler | `S` | "kira, maaş, faturalar · ayın {prorationDays} / {dim} günü" |
| **Net** | `B` (güçlü, `Signed`) | Gelir-gider'e bağlantı: "Gelir-gider'de aç" (`/panel/gelir-gider?yil=…`) |

**Blok 2 · Böyle giderse ay sonu**

| Satır | Değer | Ek |
|---|---|---|
| Kalan {N} günün cirosu (KDV dahil) | ≈ `K_orta` | "son 4 haftanın aynı günlerinden" |
| Ay sonu ciro (KDV hariç) | ≈ `R + q·K_orta + s` | |
| Değişken maliyet | ≈ ay sonu değişken | ipucu: oranlar ve kaynağı (§5) |
| Sabit giderler | ≈ `S_son + E` | `E > 0` ise: "≈ {E} ₺'si tahmin ({n} kalem)" ve açılır liste |
| **Tahmini kâr / zarar** | ≈ orta (güçlü, `Signed`) | |
| Aralık | "Temkinli ≈ {temkinli} · İyimser ≈ {iyimser}" | |
| Dayanak (soluk) | "Dayanak: son 8 haftanın {n} kasa günü, aynı günlerin ortancası" | kalite "az veri" ise `Badge` "az veri" |

Tahmin olan kalemlerin listesi (açılır, `<details>` "Tahmin edilen kalemler"): her satır "{etiket} · ≈ {tutar}" ve
altında kaynak ("geçen ayın tutarı; bu ay girilmedi"). Gün gün liste (açılır, "Gün gün tahmin"): "29 Kasım Cumartesi ·
≈ 41.000 ₺" (eksik günler "rapor yok" etiketiyle, kapalı günler "kapalı" ile ve tutarsız).

"Henüz erken"de blok 2'nin yerinde yalnız `Notice tone="neutral"`:
- Başlık: `Henüz erken: {n} günlük kasa verisi var`
- Metin: `Tahmin için en az 14 kasa günü gerekiyor (açılış günü sayılmaz). Bugüne kadar ve başabaş yine görünür.`
- Oran bilinmiyorsa: başlık `Henüz erken: maliyet oranı için veri az`, metin `Bu ay en az 7 açık gün ya da geçen ayın
  Gelir-gider'i gerekiyor.`

**Blok 3 · Zarar etmemek için** (alt başlık: "KDV dahil, kasadaki gibi")

| Satır | Değer | Ek |
|---|---|---|
| Bu ayın başabaş cirosu | ≈ `Rk + K_0` | `K_0 ≤ 0` ise "aşıldı" `Badge` (yeşil) |
| Bugüne kadar yapılan | `Rk` | altında `Progress` (yapılan ÷ başabaş; ≥ 1 yeşil, > 0,85 turuncu, altı kırmızı: `progressTone`, bugün `src/app/panel/page.tsx`'te yerel; kartla ortak kullanılsın diye dışa açılır) |
| Kalan | ≈ `max(0, K_0)` | |
| **Kalan {N} günde günde en az** | ≈ `Kalan ÷ N` (büyük rakam) | altında "Son 4 haftada bu günler ≈ {K_orta ÷ N} ₺ / gün" |
| Hedef kâr {T} için günde en az | ≈ `K_hedef ÷ N` | yalnız hedef varsa; ulaşılıyorsa "Bu tempoyla hedefe ulaşılıyor (≈ {orta})" |

`K_0 ≤ 0`: "Kalan {N} günde günde en az" satırının yerine "Bu ayın sabit giderleri karşılandı; kalan her satış kâra
yazar." `c ≤ 0`: blok 3'ün yerinde §12.4'teki `bad` uyarı.

### 12.4 Uyarılar ve durumlar

Hepsi `Notice size="sm"`; ton kuralı docs/TASARIM.md › Uyarılar. Başlıklarda sonda nokta yok.

| Kod | Ne zaman | Ton, `risk` | Başlık | Metin | Eylem |
|---|---|---|---|---|---|
| `zarar` | orta tahmin < 0 (durum `tahmin`) | `bad`, para | `Böyle giderse {Ay} ≈ {zarar} ₺ zararla kapanır` | `Zarar etmemek için kalan {N} günde günde en az ≈ {X} ₺ gerekiyor; son 4 haftada bu günler ≈ {Y} ₺.` (`N = 0`: `Ayın günleri bitti; kalan raporlar girilince Gelir-gider kesinleşir.`) | – |
| `katki-negatif` | `c ≤ 0` | `bad`, para | `Her satış zarar ettiriyor: değişken maliyet cironun %{v}'i` | `Başabaş hesaplanamaz. Fiyatlara ve reçete maliyetlerine bakın.` | "Ürünler" (`/panel/urunler`) |
| `katki-dusuk` | `0 < c < 0,10` | `warn`, para | `Katkı payı çok düşük: %{c}` | `Başabaş çok yüksek çıkıyor; fiyat ve reçete maliyetine bakın.` | "Ürünler" |
| `eksik-gun` | `M ≠ ∅` | `warn`, veri | `{n} günün kasa raporu yok: {günler}` | `Tahmin bu günleri satış günü saydı. Kafe kapalıysa Kasa raporu'nda “Kafe kapalıydı” deyin.` | "Kasa raporu" (`/panel/kasa?gun=…`) |
| `elle-ay` | ay bilgisi elle ve kasa raporları daha ileri bir günü gösteriyor (`info.kasa.values.openDays > info.openDays`) | `warn`, veri | `Ayın cirosu elle yazılmış: {n} gün` | `Kasa raporları {m} günü gösteriyor; tahmin elle yazılan {n} günle yapıldı. Satışlar'daki ay bilgisini güncelleyin ya da silin.` | "Satışlar" |
| `tahmini-gider` | `E > 0` | `neutral` | `Henüz girilmedi, tahmin edildi: {kalemler}` | `Geçen ayın tutarıyla sayıldı; girilince gerçeği geçer.` | – |
| `komisyon-gecikme` | §5 madde 3 | `neutral` | `Komisyon faturalarının bir kısmı gelmedi` | `Yemek kartı ve platform komisyonu geçen ayın oranıyla (%{f}) tamamlandı.` | – |
| `mal-fatura` | §5 madde 4 | `warn`, veri | `Stok sayımı yok: mal maliyeti faturalardan` | `Eksik mal faturası maliyeti düşük gösterir; tahmin geçen ayın oranını kullandı.` | "Stok sayımı" |
| `ay-basi` | oranlar geçen aydan (§5 madde 2) | `neutral` | `Ayın ilk günleri: oranlar geçen aydan` | `Tahmin çoğunlukla geçen haftalara dayanıyor; birkaç gün içinde bu ayın oranına geçer.` | – |
| `kaba-sube` | "Tümü"de kaba şube | `neutral` | `{Şube} yeni: kalan günleri kaba tahmin` | `{n} günlük verinin ortancasıyla; açılış haftalarının cirosu sonrasını iyi göstermez.` | – |
| `veri-yok-sube` | "Tümü"de verisi olmayan açık şube | `neutral` | `{Şube} için kasa verisi yok` | `Kalan günlerinin cirosu tahmine girmedi.` | – |
| `parttime-plan` | §6.3 | `neutral` | `Vardiya'da ayın kalanı planlanmamış` | `Part-time ücreti yalnız planlanan günlerle sayıldı.` | "Vardiya" |
| `isletme-geneli` | şube seçili, işletme geneli > 0 | `neutral` | `İşletme geneli giderler bu şubenin hesabına girmez` | `Bu ay ≈ {tutar}; Tümü'de bir kez sayılır.` ("Yalnız not" kipinde `SHARED_COSTS_NOTE`) | – |

Muhasebecinin görünümünde eylem bağlantıları `openableHref` ile süzülür (açamayacağı ekrana bağlantı çizilmez).

### 12.5 Döküm (StatBreakdown)

Genel bakış'taki `ThirdStat` dökümü ve kartın "Ayrıntı"sı aynı veriden (`src/lib/calc/ay-sonu-text.ts` ›
`aySonuBreakdown`): gruplar "Bugüne kadar" (Gelir-gider bölümleri), "Kalan günler" (kalan ciro × katkı payı), "Ayın
kalan sabit gideri" (`S_son − S`, bölüm bölüm), "Tahmin edilen kalemler" (`E`, `E_kom`); toplam "Tahmini kâr / zarar".
Eski `forecastBreakdown` silinir.

### 12.6 Bilgi metinleri

- Kartın `InfoTip`'i: "Bugüne kadar: Gelir-gider'in bu ayki sütunu. Ay sonu: kalan günlerin cirosu son 4 haftanın aynı
  günlerinin ortancasıyla (kapalı işaretli günler hariç); bu cironun değişken maliyeti bu ayın oranıyla; kira, maaş ve
  öteki sabit giderler ayın tamamıyla; henüz girilmemiş her ay giderleri geçen ayın tutarıyla. Başabaş: kalan
  günlerde kârı sıfırlayan ciro."
- `ThirdStat`'ın bilgi ipucu: "Böyle giderse: bugüne kadarki Gelir-gider kârı + kalan günlerin cirosu × katkı payı −
  ayın kalan sabit gideri. Ayrıntısı Ay sonu tahmini kartında."
- Başabaş KPI'ının ipucunun sonuna: "Bu, standart bir ayın günlük başabaşıdır. Bu ayın kalan günleri için Ay sonu
  tahmini kartına bakın."

### 12.7 Telefon

- 390 px'te bloklar alt alta ve sıra aynı (Bugüne kadar → Böyle giderse ay sonu → Zarar etmemek için). `zarar`
  uyarısı (bad, katlanmaz) başlığın hemen altında, blokların üstünde durur: asıl cevap telefonda da ilk ekranda.
- Satırlar tek sütun `KeyValue`; uzun etiket iki satıra iner, tutar sağda tek satır. "Gün gün tahmin" ve "Tahmin edilen
  kalemler" kapalı `<details>` (özetler 44 px).
- "Hedef kâr" düğmesi başlıkta ikon + metin, `pointer-coarse` 44 px; pencere alttan açılan sayfa, alan 16 px.
- Uyarı bütçesi: kart Genel bakış'ın KPI'larından sonra geldiği için bütçeye girmez; kartın içinde en çok 2 açık uyarı.

## 13. Erişim ve gizlilik

- **Sunucuda:** kartın verisi sayfanın sunucu bileşeninde hesaplanır; yeni API ucu yok. Genel bakış `requireAdmin()`,
  Gelir-gider `requireCan("muhasebe.oku")` (bugünkü kapılar). Hedef kâr eylemi `requireAdmin()`; başka rol `refuse` ile
  reddedilir (src/server/auth/dal.ts; `tests/roller.test.ts` her eylemin kapısını denetler). Zil satırı
  yalnız yöneticinin dalında (`modelNotifications`); haftalık özet alıcıları zaten yalnız yöneticiler.
- **Muhasebeci:** kartı Gelir-gider'de görür (Gelir-gider'i zaten görüyor; kart yeni bir rakam açmaz, Gelir-gider'in
  toplamından ve kasa cirosundan türer). Kart kişi göstermez: maaş "Sabit giderler" toplamının içinde, bölüm dökümünde
  "Personel" tek satır. Model muhasebeciye `personal: false` ile kurulur (`can(rol, "maas")`), part-time ve yemek
  kartının kişi kişi metinleri hiçbir yere gitmez; kartın döküm ve ipuçları motorun hücre `info` metinlerini
  **kopyalamaz** (yalnız `cogsInfo`, kişisizdir). Hedef kâr satırını görür, düğmesini görmez.
- **Müdür ve personel:** iki ekran da kapalı (`canOpen`); zil ve e-posta yok. Asistan araçları bugünkü yetkisiyle.
- **İstemciye giden veri:** kart istemci bileşeni olacaksa (hedef penceresi için) yalnız ekranda yazan rakamlar ve
  metinler gider; `PnlMonthCalc` nesnesi ve hücreler gitmez.

## 14. Kod: modüller, imzalar, göç

### 14.1 Dosyalar

| Dosya | Ne | Saf mı |
|---|---|---|
| `src/lib/calc/engine.ts` | `pnlMonth(month, { monthEnd })` (§6.1), `MonthEndDays` | evet |
| `src/lib/calc/types.ts` | `Dataset`'e üç alan (§14.2) | evet |
| `src/lib/calc/ay-sonu.ts` | geçmiş ve kalan günler (`revenueOutlook`), hesap (`aySonu`), modelden girdi (`aySonuOf`), sabitler `AY_SONU` | evet |
| `src/lib/calc/ay-sonu-text.ts` | kartın, zilin, haftalık özetin ve dökümün metinleri (`aySonuNotes`, `aySonuBell`, `aySonuBreakdown`) | evet |
| `src/server/data/dataset.ts` | `readDataset` üç alanı doldurur (yeni sorgu yok: `till`, `closedRows`, `branches` zaten okunuyor) | sunucu |
| `src/server/data/ay-sonu.ts` | `loadProfitTarget(scope)`, `loadAySonu(model, opts)` (hedef + bugün + `aySonuOf`) | sunucu |
| `src/server/actions/ay-sonu.ts` | `saveProfitTarget` | sunucu eylemi |
| `src/app/panel/ay-sonu-card.tsx` | kart (sunucu bileşeni) ve `hedef-kar-dialog.tsx` (istemci) | arayüz |
| `src/lib/weekly/items.ts`, `core.ts`, `src/server/weekly/collect.ts` | `aySonuItem`, kaynak `ay-sonu` | saf + sunucu |
| `src/server/actions/notifications.ts` | `modelNotifications` içinde zil satırı | sunucu |

### 14.2 Veri kümesine eklenen alanlar (göç yok)

```ts
// src/lib/calc/types.ts › Dataset
/**
 * Ay sonu tahmininin günlük kasa satırları (docs/planlar/ay-sonu-tahmini.md §4): görünümün tillRows'u, (bu ayın 1'i − 70
 * gün) ile ay sonu arası. Ciro src/lib/kiyas.ts › cellReader ile okunur (Kıyas'la aynı kural)
 */
tillRecent?: readonly TillRow[];
/** Görünümün açık fiziksel şubeleri: kimlik, ad, açılış günü (cellReader'ın KiyasBranch'i) */
viewBranches?: readonly { id: string; name: string; openedOn: string | null }[];
/**
 * Kapalı işaretli günler şube şube, aynı aralıkta (ileri tarihliler dahil; raporu olan gün hariç): closedDaysIn +
 * closedRowApplies(row, şube). Özel günler ekranından bağımsız: kaynak special_days'in `kapali` satırları
 */
closedByBranch?: Readonly<Record<string, readonly string[]>>;
```

Bunlar veri kümesinde olduğu için tahmin her model okuyucusunda (Genel bakış, Gelir-gider, zil, haftalık özet, Claude,
dışa aktarım) ek sorgusuz kurulur.

### 14.3 Saf modülün imzası

```ts
// src/lib/calc/ay-sonu.ts
export const AY_SONU = {
  HISTORY_DAYS: 56, PER_WEEKDAY: 4, MIN_PER_WEEKDAY: 2, GOOD_PER_WEEKDAY: 3,
  MIN_DAYS: 14, GOOD_DAYS: 21, FALLBACK_DAYS: 28, RATIO_MIN_OPEN_DAYS: 7,
  COMMISSION_LAG: 0.5, LOW_CONTRIBUTION: 0.1,
  ALERT_MIN_DAY: 7, ALERT_MIN_TL: 1_000, ALERT_MIN_SHARE: 0.01, ALERT_STEP_TL: 10_000, ROUND_TL: 100,
} as const;

export interface Range { low: number; mid: number; high: number }

/** Bir şubenin bir kalan (ya da eksik) günü */
export interface DayEstimate {
  date: string;
  branchId: string;
  /** KDV dahil kasa cirosu */
  value: Range;
  basis: "hafta-gunu" | "genel" | "kaba";
  /** Geçmiş bir gün, raporu yok (M) */
  missing: boolean;
}

export interface BranchOutlook {
  branchId: string;
  name: string;
  cutoff: string;              // kesim_b
  observed: number;            // |H_b|
  state: "haftalik" | "kaba" | "yok";
  days: DayEstimate[];          // D_b ∪ M_b, tarih sırasıyla
  closedAhead: string[];        // kalan günlerden kapalı işaretliler
  total: Range;                 // K_b
}

export interface OutlookInput {
  month: string;
  branches: readonly { id: string; name: string; openedOn: string | null }[];
  rows: readonly TillRow[];
  switchDays: SwitchDays;
  closedByBranch: Readonly<Record<string, readonly string[]>>;
  /** Şube şube kesim ve eksik günler (§4.1, §4.2) */
  cutoffs: Readonly<Record<string, { cutoff: string; missing: readonly string[] }>>;
}
export function revenueOutlook(input: OutlookInput): BranchOutlook[];

/** Hesabın düz sayıları (altın testler bunu elle kurar) */
export interface AySonuNumbers {
  month: string;
  dim: number;
  scope: { kind: "tumu" } | { kind: "sube"; id: string; name: string };
  todate: {
    revenueKasa: number | null;   // Rk
    revenueNet: number | null;    // kasanın KDV hariç cirosu
    site: number;                 // online, KDV hariç (şubede 0)
    total: number;                // R
    cogs: number; posCommission: number; invoiceCommission: number;
    fixed: number;                // S
    profit: number;               // B
    openDays: number; prorationDays: number; cutoffDay: number;
    cogsMethod: CogsMethod | null; cogsInfo: string | null;
  };
  fixedEnd: number;               // S_son
  shared: { total: number; hidden: boolean } | null;
  prev: { total: number; revenueKasa: number | null; revenueNet: number | null; cogs: number; posCommission: number; invoiceCommission: number } | null;
  estimates: readonly { key: string; label: string; amount: number; source: string }[]; // E satırları
  outlook: readonly BranchOutlook[];
  remainingDays: number;          // N
  siteRemaining: number;          // s
  kdv: number;
  target: number | null;
}

export type AySonuNoteCode =
  | "zarar" | "katki-negatif" | "katki-dusuk" | "eksik-gun" | "elle-ay" | "tahmini-gider" | "komisyon-gecikme"
  | "mal-fatura" | "ay-basi" | "kaba-sube" | "veri-yok-sube" | "parttime-plan" | "isletme-geneli" | "erken" | "oran-yok";

export interface AySonu {
  month: string;
  state: "tahmin" | "erken";
  quality: "iyi" | "az-veri" | null;
  basis: { observed: number; branches: { id: string; name: string; observed: number; state: BranchOutlook["state"] }[] };
  todate: AySonuNumbers["todate"];
  ratios: { cogs: number; pos: number; invoice: number; variable: number; contribution: number; netRatio: number; source: "bu-ay" | "gecen-ay"; commissionLag: boolean } | null;
  remaining: { days: number; kasa: Range | null; perDay: Range | null; site: number; dayList: DayEstimate[] };
  fixedEnd: { engine: number; estimates: AySonuNumbers["estimates"]; commissionLag: number; total: number };
  /** Ay sonu kârı; "erken"de ya da oran yokken null */
  profit: Range | null;
  revenueEnd: Range | null;       // KDV hariç
  breakEven: { kasaMonth: number; done: number; remaining: number; perDay: number | null; covered: boolean } | null;
  target: { amount: number; remaining: number; perDay: number | null; reached: boolean } | null;
  notes: { code: AySonuNoteCode; data: Record<string, string | number> }[];
  /** Zil ve haftalık özetin koşulu (§11); yoksa null */
  alert: { loss: number; perDay: number | null; recentPerDay: number | null; step: number } | null;
}

export function aySonu(n: AySonuNumbers): AySonu;

/**
 * Modelden girdi ve hesap, süren ay (model.currentMonth) için: pnlMonth(ay), pnlMonth(ay, { monthEnd }),
 * pnlMonth(ay − 1), monthlyExpensePlan(ay), Gelir-gider'in elle satırları (son iki kapanmış ay), veri kümesinin üç
 * alanı. Online kanal seçiliyse ya da kapsamda açık fiziksel şube yoksa null
 */
export function aySonuOf(model: Model, opts: { today: string; target: number | null }): AySonu | null;
```

Çağırdığı var olan işlevler: `prorationDays`, `daysInMonth`, `shiftMonth`, `currentMonthTR` (engine.ts);
`model.pnlMonth`, `model.monthlyExpensePlan`, `model.pnlValue` (elle satırlar için); `cellReader`
(src/lib/kiyas.ts); `isAsilposDay` / `switchDayFor` (cellReader içinden); `addDays` (src/lib/reminders.ts);
`tl`, `monthLabel`, `monthShort`, `pct` (src/lib/format.ts). Sunucuda `businessDate` (src/lib/cash-report.ts),
`loadModel` (dataset.ts), `currentBranchScope`, `listBranches`.

### 14.4 Göç

Yok. Yeni tablo yok; hedef kâr `settings`'te tek anahtar (§9); veri kümesinin alanları var olan okumalardan. Windows ya da
demo paketi yok (bu depo panel). `npm run db:generate` "No schema changes" demeli (PR-1'de denetlenir).

## 15. Testler

### 15.1 Altın örnekler (`tests/ay-sonu.test.ts`, `aySonu()` ve `revenueOutlook()`)

Ortak varsayımlar (uydurma): Kasım 2026 (30 gün; 1 Kasım pazar), KDV %10 (`q = 1 ÷ 1,1`), tek şube (aksi yazmadıkça),
online yok (`s = 0`), sabit giderlerin aylık toplamı 450.000 ₺ (aylık kalemler, oranlanır). Haftanın günlerinin son
dört gözlemi (bin ₺, KDV dahil) ve §4.4'ün sonucu:

| Gün | Gözlemler | Temkinli | Orta | İyimser |
|---|---|---|---|---|
| Pazartesi, salı, çarşamba | 18, 20, 22, 20 | 19 | 20 | 21 |
| Perşembe | 24, 26, 25, 25 | 24,5 | 25 | 25,5 |
| Cuma | 28, 30, 32, 30 | 29 | 30 | 31 |
| Cumartesi | 38, 42, 40, 40 | 39 | 40 | 41 |
| Pazar | 45, 55, 50, 50 | 47,5 | 50 | 52,5 |

Beklenenler kuruş duyarlığında (±0,01 ₺); kartın metni 100 ₺'ye yuvarlı.

**1. Normal ay.** Kesim 20 Kasım (cuma), kalan 21–30 (10 gün). Bugüne kadar: `Rk` 594.000, `R` 540.000, mal 162.000,
POS 10.800, fatura komisyonu 0, `S` 300.000 (20 / 30), `B` 67.200; açık gün 20. `S_son` 450.000, `E` 0.
- `v` 0,32, `c` 0,68 (bu ayın oranı). `A` = 67.200 − 150.000 = −82.800.
- `K` = 302.500 / 315.000 / 327.500. Kâr: **104.200 / 111.927,27 / 119.654,55** (kart: ≈ 104.200 · ≈ 111.900 · ≈ 119.700).
- `K_0` = 82.800 ÷ 0,68 × 1,1 = 133.941,18; başabaş = 727.941,18 (= 450.000 ÷ 0,68 × 1,1); günde en az **13.394,12**;
  son 4 haftada bu günler 31.500 / gün.
- Hedef 150.000: `K_hedef` = 232.800 ÷ 0,68 × 1,1 = 376.588,24; günde en az **37.658,82**; ulaşılmıyor.
- Uyarı yok; kalite "iyi"; durum `tahmin`.

**2. Ay başı, az veri.** Kesim 3 Kasım (salı), kalan 4–30 (27 gün). Bugüne kadar 3 açık gün: `Rk` 90.000, `R`
81.818,18, mal %35 (28.636,36), POS %2 (1.636,36), `S` 45.000, `B` 6.545,45. Geçen ay: mal %30, POS %2, fatura
komisyonu 0 → `v` 0,32 (kaynak `gecen-ay`, not `ay-basi`). Geçmiş geçen aydan: 8 haftalık pencerede yeterli gözlem.
- `K` = 769.000 / 800.000 / 831.000 (3 tam hafta 615.000 + 4–8 Kasım 165.000 + 30 Kasım 20.000, ortada).
- `A` = 6.545,45 − 405.000 = −398.454,55. Kâr: **76.927,27 / 96.090,91 / 115.254,55**.
- `K_0` = 644.558,82; başabaş 734.558,82 (bugüne kadarki gerçek mal oranı %35 olduğu için 1. örneğin 727.941,18'inden
  yüksek: toplamsal biçim); günde en az **23.872,55**.
- Uyarı yok (kesim ayın 3'ü < 7: zil ve haftalık madde çıkmaz, orta tahmin zaten kârda).

**3. Kapalı günler.** 1. örnek + 23 ve 24 Kasım (pazartesi, salı) ileri tarihli kapalı işaretli. Kalan 8 gün.
- `K` = 264.500 / 275.000 / 285.500. `S_son` değişmez (450.000: kasa kaynaklı ayda kapalı gün kira ve maaşı düşürmez).
- Kâr: **80.709,09 / 87.200 / 93.690,91**. `K_0` aynı (133.941,18); günde en az **16.742,65** (÷ 8).
- Gün gün listede 23 ve 24 Kasım "kapalı", tutarsız.

**4. Katkı payı negatif ("Tümü").** Kesim 20 Kasım. Bugüne kadar `R` 100.000 (`Rk` 110.000), mal 95.000, POS 2.000,
fatura komisyonu 5.000 (geçen ayın oranı %4: gecikme yok), `S` 60.000 (aylık 90.000), `B` −62.000; `E` 0.
- `v` 1,02, `c` −0,02. `A` = −62.000 − 30.000 = −92.000. `K` = 50.000 / 55.000 / 60.000.
- Kâr (küçükten büyüğe): **−93.090,91 / −93.000 / −92.909,09** (temkinli, yüksek ciroyla gelir: §7).
- Başabaş `null`; notlar `katki-negatif`, `zarar`; `alert` = { zarar 93.000, günde en az null }; zil metni "Değişken
  maliyet cironun %102'si…".

**5. Fatura eksik ("Tümü").** 1. örnek, ayrıca: komisyon faturaları bugüne kadar 1.080 (%0,2; geçen ay %0,8 → gecikme,
`f` = 0,008, `E_kom` = 3.240); Aylık harcamalar'da "Reklam" (her ay girilir) geçen ay 15.000, bu ay 5.000 girildi
(`monthlyExpensePlan`: `carried`, eksik 10.000); SU GİDERİ eylül ve ekimde yazılmış (ekim 4.000), bu ay yok (tahmin
4.000). `S` 305.000 (girilen reklam dahil), `S_son` 455.000, `E` 14.000.
- `v` 0,328, `c` 0,672; `B` = 540.000 − 162.000 − 10.800 − 1.080 − 305.000 = 61.120.
- `A` = 61.120 − 150.000 − 14.000 − 3.240 = −106.120. Kâr: **78.680 / 86.316,36 / 93.952,73**.
- `K_0` = 173.708,33; başabaş 767.708,33 (= (455.000 + 14.000) ÷ 0,672 × 1,1); günde en az **17.370,83**.
- Notlar `tahmini-gider` (SU GİDERİ, Reklam), `komisyon-gecikme`.

**6. Yeni şube.** Şube 13 Kasım'da açıldı (ilk satış günü), kesim 20 Kasım. Gözlem 14–20 (7 gün; açılış günü hariç)
→ durum **`erken`**, kâr tahmini `null`. Bugüne kadar 8 açık gün: `Rk` 220.000, `R` 200.000, mal 60.000, POS 4.000,
`S` 48.000 (aylık 180.000 × 8 / 30), `B` 88.000; `v` 0,32 (bu ayın oranı, ≥ 7 açık gün). `S_son` = 180.000 × 18 / 30
= 108.000 (açılış gününden ay sonuna).
- `A` = 88.000 − 60.000 = 28.000 ≥ 0 → `K_0` = −45.294,12; başabaş **174.705,88** (= 108.000 ÷ 0,68 × 1,1), "aşıldı";
  "Bu ayın sabit giderleri karşılandı".
- Not `erken` ("Henüz erken: 7 günlük kasa verisi var").

**7. "Tümü", şubelerden biri yeni (yalnız kalan ciro, `revenueOutlook`).** 1. örneğin şubesi + 6. örneğin şubesi
(gözlemleri 30, 25, 20, 20, 25, 30, 40 bin). Yeni şube **kaba**: sıralı 20, 20, 25, 25, 30, 30, 40 → temkinli 22.500,
orta 25.000, iyimser 31.250; 10 kalan gün → 225.000 / 250.000 / 312.500. "Tümü" `K` = 527.500 / 565.000 / 640.000;
kalite "az veri"; not `kaba-sube`.

Ayrıca birim testleri: §4.4 yarılar (n = 1, 2, 3, 4), açılış günü hariç, `cellReader`'ın "yok" ve "bos" günleri gözlem
değil, eksik gün satış günü sayılır, elle ay kesimi, `N = 0`, `K_0 ≤ 0`, `c` 0,10 sınırı, zil kimliği basamağı (zarar
9.999 → 0, 10.000 → 1), uyarı eşiği (ay sonu cironun %1'i ve 1.000 ₺), ayın 6'sında haftalık madde yok, metinlerde sonda
nokta olmayan başlıklar.

### 15.2 Motor testi (`tests/ay-sonu-motor.test.ts`, `createModel` ile)

- **Özdeşlik:** biten her ayda `pnlMonth(m, { monthEnd: { openDays: info.openDays } })` hücre hücre, bölüm bölüm
  `pnlMonth(m)` ile aynı (kasa kaynaklı ay, elle ay, "Tümü" iki şube, şube görünümü, yemek kartı, part-time, stopaj,
  `prorate: false` kira, günlük kalem).
- Süren ay, kasa kaynaklı: aylık `fixed:<id>` = `fixedMonthly`, `personnel:net` = net maaşların toplamı, stopaj tam
  ay; günlük kalem = tutar × `monthEnd.openDays`; elle yazılmış hücre iki görünümde aynı.
- Süren ay, ay ortasında açılan şube: oran açılış gününden ay sonuna.
- Part-time: planlı günler sayılır, bugüne kadarki görünümde yalnız kesime kadar.
- `monthEnd`'siz çağrı değişmedi (var olan `tests/*` değişmeden geçer).

### 15.3 Veritabanlı test (`tests/ay-sonu-db.test.ts`, `AY_SONU_TEST_DATABASE_URL`)

`tests/gelir-gider-kisi-db.test.ts` deseninde (geçici veritabanı, göçler, `server-only` ve `next/headers` taklidi;
saat `mock.timers` ile süren ayın 21'ine sabitlenir). Tohum: iki fiziksel şube, son 8 haftanın kasa raporları (biri yeni
açılmış), bir kapalı gün (`special_days`, `kapali`), sabit giderler (biri işletme geneli), bir çalışan, bir "her ay
girilir" kategori.

- Gelir-gider sayfası (yönetici): kartın "Bugüne kadar net"i aynı ayın `profit` hücresine eşit; kartın kâr tahmini
  `aySonuOf(model, …)` ile aynı; "Tümü" ve şube seçiliyken.
- Genel bakış (yönetici): kart ve `ThirdStat` aynı orta tahmini taşır; eski `ForecastCard` yok.
- Zil: zarar tahmininde yöneticide `uyari-aysonu-…` satırı var, kâr tahmininde yok.
- Hedef kâr: yönetici kaydeder (`settings` › `aySonuHedef`, işlem geçmişinde "Hedef kâr"); kart hedef satırını
  gösterir; kaldırınca satır yok. Ardından Ayarlar'dan başka bir ayar kaydedilir: `aySonuHedef` yerinde kalır ve
  `settingsFromRows` sonucu değişmez.
- Kapalı gün okuması Özel günler ekranından değil tablodan: satır `special_days`'e doğrudan yazılır.

### 15.4 Rol testi

- `tests/ay-sonu-db.test.ts` içinde: muhasebeci Gelir-gider'de kartı görür, ağaçta "Hedef kâr" düğmesi ve kişi adı
  yok, `saveProfitTarget` reddedilir; müdür Gelir-gider'e ve Genel bakış'a giremez (`requireCan` / `requireAdmin`
  yönlendirir), `saveProfitTarget` reddedilir; muhasebecinin zilinde satır yok.
- `tests/roller.test.ts`: yeni eylemin kapısı listede (her sunucu eylemi bir yetki kapısından geçer).
- `tests/haftalik-ozet.test.ts`: `aySonuItem` koşulu, metni, anahtarı, sıralaması (`nakit`'ten sonra), ayın ilk 6
  günü yok.

## 16. Uygulama adımları (küçük PR'lar, sırayla)

Her biri ayrı dal ve PR; kod içeren PR gün sonu saatlerinde (22:00–03:00) birleşmez; açık iş YAPILACAKLAR.md ›
Açık işler'de tek satır (teknik notu docs/planlar/DEVAM.md'de), ana dala girince silinir; `npm run asistan:bilgi`.

1. **PR-1 · Motor ve saf modül** (dal `ay-sonu-motor`). `pnlMonth(…, { monthEnd })`, `Dataset`'in üç alanı ve
   `readDataset`, `src/lib/calc/ay-sonu.ts` ve `ay-sonu-text.ts`, testler §15.1 ve §15.2. Arayüz değişmez.
   **Bitti:** altın örneklerin hepsi geçer; motorun özdeşlik testi geçer; var olan bütün testler değişmeden geçer;
   `npm run db:generate` göç üretmez; CI "Tip · Lint · Test · Derleme" yeşil.
2. **PR-2 · Kart** (dal `ay-sonu-kart`). `src/server/data/ay-sonu.ts` (hedefsiz), `ay-sonu-card.tsx`; Genel bakış
   (kart, `ThirdStat`, `ForecastCard` ve `forecastBreakdown` kalkar, `dashboard().forecast` ve kullanmayan
   `forecastMonthOf` silinir; başabaş KPI'ının adı "Olağan bir ayda günlük başabaş" olur, §12.1'deki bütün yerlerde),
   Gelir-gider, Excel dışa aktarımının tahmin satırları, Claude `ay_ozeti`'nin `tahmin`
   alanı (yeni alanlar: temkinli / orta / iyimser, başabaş KDV dahil, günde en az, dayanak gün sayısı, durum); kullanıcı
   belgesi `docs/AY-SONU-TAHMINI.md` (asistan bilgisine girer), Yardım'a bir soru ("Ay sonu tahmini nasıl
   hesaplanıyor?"), docs/CLAUDE-BAGLANTISI.md ve docs/ASISTAN.md'deki tahmin cümleleri; veritabanlı test §15.3 (zil ve
   hedef hariç) ve rol testi. **Bitti:** iki ekranda kart, telefon (390 px) ve geniş ekranda (1440 px) yatay taşma
   yok, 44 px hedefler; "Bugüne kadar net" Gelir-gider'in hücresine eşit (test); eski tahmin hiçbir yerde kalmadı
   (`grep projectedProfit` boş); standart ayın başabaşı Genel bakış, Analiz, Ayarlar önizlemesi ve Sabit giderler'de
   aynı adla ("Olağan bir ayda günlük başabaş"; eski adlar `grep`'te yok); CI yeşil.
3. **PR-3 · Hedef kâr** (dal `hedef-kar`). `loadProfitTarget`, `saveProfitTarget`, pencere, kartın hedef satırı,
   işlem geçmişi; testler. **Bitti:** yönetici kaydeder ve kaldırır; muhasebeci ve müdür reddedilir; kart satırı §9'daki
   gibi; CI yeşil.
4. **PR-4 · Uyarılar** (dal `ay-sonu-uyari`). Zil satırı, haftalık özet kaynağı ve maddesi; docs/BILDIRIMLER.md ve
   docs/HAFTALIK-OZET.md (§2 tablosuna satır). **Bitti:** §11'in koşulları ve metinleri testli; haftalık özetin
   önizlemesinde madde görünür; zil kimliği basamakla değişir; CI yeşil.

## 17. Gerçek veride gözlemler (yerel kopya, yalnız okuma; tutar, düzey ve ad yok)

- **Günlük kasa geçmişi kısa:** iki şubede de günlük kasa raporu geçmişi kısa, yeni açılan şubede daha da kısa; daha
  önceki aylar yalnız elle yazılmış ay toplamı. Bu yüzden pencere 8 hafta, en az 14 gözlem; geçmiş elle ay toplamından
  türetilmez (günü yok).
- **Haftanın günü belirleyici:** hafta sonu günleri hafta içinin belirgin üstünde (iki şubede de). Kalan günlerin
  içinde kaç hafta sonu olduğu tahmini çok değiştirir: düz ortalama yetmez.
- **Tek günlük sapmalar:** tek tek günler ötekilerden çok ayrılabiliyor; yeni şubenin açılış günü belirgin düşük.
  Ortanca ve açılış gününün dışarıda kalması bunun için.
- **Geriye dönük deneme** (eski şube, Kasım içinde beş kesim günü): kalan 11–18 gün için haftanın günü ortancası ayın
  kalanını %4–6 yüksek bildi, düz ortalama %15–27 yüksek. Aralık beş denemenin üçünde gerçeği içine aldı. Son haftada
  ciro olağanın belirgin altında kaldı; son haftaya yakın kesimlerde tahmin %20–50 yüksek kaldı. Tahmin geçmişe bakar;
  düşüşü birkaç gün geç görür. Kart her gün yenilendiği için kabul edildi.
- **Yeni şube:** açılış haftasının cirosu sonraki haftalardan belirgin yüksekti; iki haftadan az veriyle tahmin
  gerçeğin çok üstünde çıktı. "Henüz erken" eşiği bundan.
- **Elle yazılmış ay bilgisi geride kalabiliyor:** bir şubenin bu ayki ay bilgisi elle yazılmış ve kasa raporlarının
  birkaç gün gerisinde; Gelir-gider o şubeyi daha az günle sayıyor. `elle-ay` uyarısı bunun için.
- **Mal maliyeti oranı aydan aya birkaç puan oynuyor.** Bu ayın oranı kullanılır.
- **Komisyon:** banka POS komisyonu cironun ~%2'si ve kararlı. Komisyon faturaları haftalık geliyor; bu ayın bugüne
  kadarki fatura komisyonu oranı geçen ayınkinden belirgin düşük. Gecikme kuralı bunun için.
- **Sabit giderlerin çoğu tanımlı:** kira, faturalar ve genel giderlerin çoğu Sabit giderler'de tanımlı ve otomatik;
  kiralar şubeye, ötekiler işletme geneline yazılmış. Gelir-gider'e elle yazılan bazı hücreler ileri aylar için önceden
  toplu yazılmış (tahmin onları ayın tutarı sayar). SU GİDERİ önceki aylarda her ay elle yazılmış, bu ay henüz yok:
  §6.2 b'nin örneği.
- **Aylık harcama kayıtları az;** "her ay girilir" kategorilerin kaydı ayın 1'inde. Faturalar panele mal faturasında
  ortalama ~9 gün, komisyonda ~4 gün gecikmeyle düşüyor (süren ayın mal maliyeti reçeteden geldiği için tahmini
  bozmuyor).
- **Kapalı gün kaydı hiç yok.**
- **KDV:** karaoke hizmeti %20 olduğu için KDV hariç / dahil oranı tek bir KDV oranından hesaplanmaz; `q` bugüne kadarki
  cirodan alınır (§3.1).

## 18. Kararlar (sahibe sorulmadı; önerilen seçenek uygulandı)

| # | Soru | KARAR | Gerekçe | Nasıl çevrilir |
|---|---|---|---|---|
| K1 | Genel bakış'taki eski ay sonu tahmini kalsın mı? | Bu kart yerine geçer; eski hesap silinir | Aynı soruya iki rakam olmamalı ("aynı rakam her yerde", B15); eski hesap bugüne kadarki gerçek gideri ve haftanın gününü kullanmıyor | `dashboard().forecast` git geçmişinden geri alınır |
| K2 | "Zarar etmemek için günlük satış (başabaş)" KPI'ı da değişsin mi? | KPI ve hesabı kalır; Genel bakış'taki etiketi "Olağan bir ayda günlük başabaş" olur, Analiz, Ayarlar önizlemesi ve Sabit giderler'de de aynı ad (§12.1); ipucuna bir cümle | Standart ayın planlama rakamı, dört ekranda aynı rakam; kartın "kalan N günde günde en az" satırıyla yan yana iki "zarar etmemek için" rakamı sahibi karıştırırdı; "aynı rakam, aynı ad" | Etiket eski adına döner; ya da KPI'ın değeri `aySonu().breakEven.perDay`'e bağlanır (tek satır) |
| K3 | Ciro KDV dahil mi hariç mi? | Kâr blokları KDV hariç (Gelir-gider), başabaş bloğu KDV dahil (kasa) | Kâr Gelir-gider'le birebir olmalı; "günde en az" sahibin Z'de gördüğü rakamla karşılaştırılır | Blok 3 `q` ile KDV hariçe çevrilebilir |
| K4 | Kalan günler nasıl tahmin edilir? | Haftanın aynı gününün son 4 gözleminin ortancası, 8 hafta pencere, açılış günü hariç; aralık alt / üst yarı | Geriye dönük denemede düz ortalamadan belirgin iyi; tek günlük sapmalara dayanıklı | `AY_SONU` sabitleri |
| K5 | Değişken oran: bu ayın mı son ayların mı? | Bu ayın (motor); ilk 6 açık günde geçen ayın; komisyon faturası gecikmişse o kısım geçen ayın | Oran aydan aya kayıyor; motorun bu ayki tahmini en yakın bilgi | `aySonu()`'nun oran kaynağı |
| K6 | "Tekrarlayan" gider nedir? | "Her ay girilir" kategoriler (E-13 kuralı) + son iki kapanmış ayda yazılmış elle Gelir-gider satırları | Var olan işarete ve kurala dayanır; tek seferlik gider tahmin edilmez | Kategoriyi "her ay girilir" yapmak; kural `aySonuOf`'ta |
| K7 | Maaş için ayrı tahmin? | Yok: Maaşlar'daki tanım ayın tamamıyla; part-time Vardiya planıyla | Gelir-gider maaşı hiçbir zaman "girilen" kayıttan saymıyor | – |
| K8 | Raporu eksik geçmiş gün? | Satış günü sayılır, tahmin edilir, kart söyler | Genelde dünün raporu henüz girilmemiştir; 0 saymak tahmini düşürür | Kart "kapalı" demeyi öğretir; istenirse 0 sayılır |
| K9 | Ay bilgisi elle yazılmışsa? | Gelir-gider'in saydığı gün esas; kart uyarır | Bugüne kadar net Gelir-gider'le birebir kalmalı | Satışlar'da elle yazılanı silmek kasaya döndürür |
| K10 | Hedef kâr nerede, kimde? | `settings` › `aySonuHedef`, kapsam başına (Tümü ve her şube), her ay aynı, yalnız yönetici | Bir işletme ayarı; göçsüz; yedekte olduğu gibi taşınır; `integration_state` belirteç ve eşitleme durumu içindir; "Tümü"nün de hedefi olabilmeli (`branch_settings`'te yeri yok) | Şube ayarlarına taşınabilir; aya bağlı hedef ayrı anahtar |
| K11 | Zil ne zaman, kaç kez? | Ayın 7'sinden sonra, orta tahmin ≥ max(1.000 ₺, %1) zarar; kimlik 10.000 ₺ basamakla | Ay başı gürültüsü ve sıfır çevresinde gidip gelme olmasın | `AY_SONU.ALERT_*` |
| K12 | Sabah e-postasına girsin mi? | Hayır; yalnız zil ve haftalık özet | Sabah e-postası günün haberi; tahmin her gün değişir | `forecast` yuvası hazır |
| K13 | Online kanal seçiliyken? | Kart yok | Kasa satışı yok; online satış Tümü'de | – |
| K14 | Muhasebeci görsün mü? | Gelir-gider'de görür, hedef değiştiremez, kişi ayrıntısı yok | Gelir-gider'i zaten görüyor; kart yeni rakam açmıyor | `requireCan("muhasebe.oku")` yerine `requireAdmin` ile karta kapı |
| K15 | Yuvarlama? | Tahminler 100 ₺'ye ve "≈"; bugüne kadar tam lira | Tahmin kesinlik iddia etmesin | `AY_SONU.ROUND_TL` |
| K16 | Ay bitince? | Kart kalkar; ay Gelir-gider'dedir | Biten ayda tahmin yok | İleride "tahmin ve gerçek" karşılaştırması ayrı iş |
| K17 | CİRO KİRASI değişken mi? | Sabit (elle, geçen ayın tutarı) | Ciroya oranı panelde tanımlı değil, elle yazılıyor | Sabit giderlere "ciro payı" türü gelirse değişkene alınır |
| K18 | Yeni şubenin açılış günü? | Geçmişe girmez | Yarım gün; gerçek veride belirgin düşük | `AY_SONU` kuralı |
| K19 | "Gelir-gider'in ay görünümü" nerede? | Yıl kartlarının altında, süren ay için, her genişlikte | Masaüstünde sunucuda tek ay görünümü yok; telefonun ay seçimi istemcide | Kart `?ay=` süren aysa telefon ay görünümünün içine alınabilir |

## 19. Uygulama notları

### PR-1 · Motor ve saf modül (28 Kasım 2026, dal `ay-sonu-motor`)

Belgenin yedi altın örneği (§15.1) kodda kuruş duyarlığında aynen çıktı; belgede düzeltilecek sayı bulunmadı. Belgenin
açık bıraktığı ya da kendi içinde iki türlü okunabilen yerlerde en güvenli seçenek uygulandı:

- **Önbellek anahtarı** (§6.1): `${ay}|son`'un arkasına günler de eklendi (`${ay}|son|<açık gün>|<şube=gün,…>`): aynı ay
  başka günlerle çağrılırsa eski sonuç dönmesin.
- **"Aynı gider iki kez" bulguları:** ay sonu görünümü ayın bulgularını yazmaz (Genel bakış uyarısı ve Gelir-gider
  hücresi Gelir-gider'in kendi tutarlarıyla kalır). Testle denetlenir: önce ay sonu görünümü çağrılan modelde Gelir-gider
  ve bulgular aynı.
- **Ay bilgisi yokken ay sonu görünümü** (ayın ilk sabahı): oranlamanın ay bilgisi yalnız tahmini açık günle kurulur
  (kaynaksız: elle ay gibi). `aySonuOf` bu durumda bugüne kadarki 0 + kalan günleri verir.
- **Açılış günü** (§4.3, K18): `tillOpenedOn`'un kuralıyla. Açılış günü yazılıysa o günden sonraki ilk satış; boşsa
  (Tuzla dışında) şubenin ilk satırı açılıştır, ama yalnız satırlar veri kümesinin penceresinin (bu ayın 1'i − 70 gün,
  `TILL_RECENT_DAYS`) başından sonra başlıyorsa; Tuzla'nın eski verisinde açılış günü bilinmez. Pencerenin başı ile
  geçmişin başı arasındaki iki hafta bunu ayırır.
- **"Genel" tahmin** (§4.4 madde 3): son 28 günde hiç gözlem yoksa (şube uzun süre kapalıydı) geçmişin bütün gözlemleri.
  **Kaba** (§4.5) belgedeki gibi bütün gözlemlerle.
- **Verisi olmayan şubenin günleri** ("yok"): gün gün listede 0 değerle ve "veri yok" yazısıyla durur; kalan cirosu 0.
  Kalite "Tümü"de "az veri" olur (veri eksik).
- **Kalan gün hiç yoksa** (son raporun günü ayın son günü): geçmiş gerekmez, tahmin `A`'dır (§3.3 madde 3, §7); şube
  "henüz erken" eşiğinin altında olsa da durum `tahmin`.
- **Katkı payı sınırları** kayan nokta payıyla (1e-9): `1 − (0,88 + 0,02)` 0,0999… çıkar, tam %10 "çok düşük" sayılmaz.
- **Hedef kâr** katkı payı sıfır ya da eksiyken: satır kalır, günde en az yok (`perDay: null`; kart "hesaplanamaz" der).
- **"Tümü"nün ay sonu açık günü**: Tümü'nün bugüne kadarki açık günü + N + Tümü'nün eksik günleri; şube şube aynısı
  `byBranch`'te (her şubenin kalan ve eksik günleri). N belgedeki gibi yalnız kalan günler (eksik günler `K`'nin içinde,
  `N`'de değil; "günde en az" `Kalan ÷ N`).
- **Elle Gelir-gider satırları** (§6.2 b): `model.pnlValue` yerine veri kümesinin elle girişlerinden (`pnlEntries`)
  okunur: "yazılmış" = o ayın satırı var.
- **Not `oran-yok`**: başlık §12.3'teki gibi ("Henüz erken: maliyet oranı için veri az"); §5 madde 2'deki cümle
  ("… en az 7 açık gün gerekiyor") metnin ikinci satırında. Not `erken` hiç gözlem yokken "Henüz erken: bu şubede kasa
  verisi yok" ("Tümü"de "kasa verisi yok").

İmzalara eklenenler (belgenin §14.3'ündekilerin hepsi aynen var):

- `DayEstimate.samples` (tahmine giren gözlem sayısı; kalite ve "veri yok" yazısı bundan), `AySonu.dim`, `AySonu.scope`,
  `AySonu.sections` (döküm bölüm bölüm), `AySonu.remaining.closed` (gün gün listedeki kapalı günler).
- `AySonuNumbers`'a isteğe bağlı `sections`, `manualMonths` (not `elle-ay`), `partTimeUnplanned` (not `parttime-plan`;
  kişi adı yok).
- Dışa açılan yardımcılar: `halves` (§4.4), `cutoffOf` (§4.1), `missingOf` (§4.2), `TILL_RECENT_DAYS`.
- `ay-sonu-text.ts`: `aySonuNotes`, `aySonuBell`, `aySonuBreakdown` yanında `aySonuHeader`, `aySonuBlocks` (§12.3'ün
  üç bloğu), `aySonuDayList`, `aySonuWeekly` (§11.2; kaynağı PR-4'te `WeeklyItem`'a eklenir), `ratiosText` ve §12.6'nın
  metinleri (`AY_SONU_INFO`, `AY_SONU_STAT_INFO`, `BREAK_EVEN_STANDARD_NOTE`, `BREAK_EVEN_STANDARD_LABEL`).

### PR-2 · Kart (29 Kasım 2026, dal `ay-sonu-kart`)

Uygulama notları (belgenin açık bıraktığı ya da iki türlü okunabilen yerlerde en güvenli seçenek):

- **Sunucu:** `loadAySonu(model, { now })` zaman uyumsuz (hedefsiz; PR-3 hedefi aynı imzayla okur). Sayfalar hatada kartı
  çizmez, sayfa açılır (`[ay-sonu]` günlüğü).
- **Kartın "Ayrıntı"sı** (§12.5) ayrı bir düğme değil: "Böyle giderse ay sonu" bloğunun tamamı `StatBreakdown` (sağ üstte
  "Döküm ›"); döküm Genel bakış'taki "Ay sonu tahmini kâr/zarar" rakamınınkiyle aynı (`aySonuBreakdown`). "Tahmin edilen
  kalemler" ve "Gün gün tahmin" blokların altında iki açılır liste (bloğun içinde olsalar döküm düğmesinin altında
  kalırlardı). "Gün gün tahmin" yalnız durum `tahmin`ken (henüz erkende kaba rakamlar kartın "tahmin yok" cümlesiyle
  çelişirdi).
- **Uyarıların yeri:** `zarar` blokların üstünde (§12.7), `erken` / `oran-yok` blok 2'nin, `katki-negatif` blok 3'ün yerinde
  (§12.3); ötekiler blokların altında `NoticeGroup` (en çok 2 açık).
- **Gelir-gider'de** "Net" satırının "Gelir-gider'de aç" bağlantısı çizilmez (zaten oradayız).
- **Genel bakış'ın üçüncü rakamı** kartın orta tahmini, "≈" ile ve 100 ₺'ye yuvarlı (kartla aynı yazı); alt satırı temkinli
  ve iyimser; tahmin yoksa "henüz erken" notunun başlığı.
- **Başabaş KPI'ının adı** bağımlılıksız `src/lib/calc/break-even-label.ts`'te (istemci bileşenleri motoru paketlemesin);
  `ay-sonu-text.ts` yeniden dışa açar. "Başabaş aylık ciro" ara satırları "Olağan bir ayda başabaş (aylık)" (Genel bakış
  dökümü, Analiz); Şube takvim kartının ipucu ve dışa aktarımın Ayarlar satırı da yeni adla. Tarihçe belgesi
  `docs/PROMPT-VE-PLAN.md` ilk kurulumu anlattığı için eski adla kaldı.
- **Dışa aktarım:** eski Excel'in B19'u (tahmini net kâr) ve "ay sonu ciro tahmini" kalktı; B18 (süren ayın günlük
  ortalaması, POS) kaldı. Yeni bölüm "{AY} AY SONU TAHMİNİ" (`aySonuLines`): bugüne kadar net, tahmini kâr / zarar,
  temkinli, iyimser, kalan günlerin cirosu, ay sonu ciro, başabaş, günde en az, dayanak; tahminler 100 ₺'ye yuvarlı.
- **Claude `ay_ozeti` › `tahmin`:** eski alanlar (`aySonuCiroKdvDahil`, `aySonuKar`, `dayanakAy`) kalktı; yenileri `durum`,
  `kalite`, `kesimGunu`, `kalanGun`, `buguneKadarKar`, `aySonuKar { temkinli, orta, iyimser }`, `aySonuCiroKdvHaric`,
  `kalanCiroKdvDahil`, `basaBasKdvDahil`, `gundeEnAzKdvDahil`, `dayanakGun`, `notlar`. Yalnız süren ay; metinlerde bölünmez
  boşluk düz boşluk.
- **Testler:** eski tahmini sınayan testler (Excel B19, E-41'in Genel bakış kısmı, `forecastBreakdown`, `forecastMonthOf`)
  kaldırıldı ya da ayın durumuna çevrildi; E-13'ün "tahmin değişmez" iddiası kartın bu ayki başabaşıyla sürüyor.
- **Gözlem (değiştirilmedi):** "Kalan {N} günün cirosu" raporu eksik geçmiş günlerin tahminini de içerir (§4.2: `K` = kalan
  ∪ eksik, `N` yalnız kalan); eksik gün varken gün gün listede N'den fazla satır görünür. İleride etiket "Kalan {N} gün ve
  raporu eksik {M} günün cirosu" yapılabilir.

### PR-3 ve PR-4 · Hedef kâr, zil ve haftalık özet (4 Aralık 2026, dal `l3-hedef-kar-zil`)

İki adım tek PR'da (ikisi de küçük ve aynı dosyalara dokunuyor). Uygulama notları:

- **Hedef kâr:** saf kurallar `src/lib/ay-sonu-hedef.ts` (okuma bozuk kapsamı tek tek düşürür; yazma yalnız o kapsamı
  değiştirir, son kapsam kalkınca satır silinir). `loadAySonu` kapsamı modelden alır (`aySonuScopeOf`: şube görünümü ya da
  "hepsi") ve hedefi tek küçük sorguyla okur; okunamazsa hedefsiz hesaplar (kart yine çizilir). Eylem `saveProfitTarget`
  tek işlemde okur-yazar; kapsam "hepsi" ya da fiziksel bir şube olmalı (online kanal reddedilir). İşlem geçmişinin
  şubesi kapsamın şubesi (Tümü'de işletme geneli).
- **Düğme:** kart sunucu bileşeni olarak kalır; "Hedef kâr" düğmesi (`ay-sonu-hedef.tsx`, istemci) sayfadan `actions`
  yuvasıyla gelir: Genel bakış (yalnız yönetici) her zaman, Gelir-gider'de yalnız yöneticiye. Kart testleri sunucu
  eylemini yüklemeden çizer.
- **Zil:** `modelNotifications` aynı modelle `aySonuOf(…, target: null)`; satır uyarıların başına girer; hesap hata
  verirse günlüğe yazılır, öbür uyarılar gelir. Hedef kâr zile ve özete girmez (hedefin altında kalmak zarar değildir).
- **Haftalık özet:** kaynak `ay-sonu` (`SOURCE_LABELS` "ay sonu tahmini", `VALUED_ORDER`'da nakitten sonra), toplayıcı
  öteki model okuyucularıyla aynı `ctx.model()`'i paylaşır, 4 sn sınırı.
