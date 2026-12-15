# Ay sonu tahmini ve başabaş

Soru: **"Böyle giderse bu ay kâr mı zarar mı edeceğim, ne kadar?"** ve **"Zarar etmemek için kalan günlerde günde en az ne
kadar satmalıyım?"** Cevap **Ay sonu tahmini** kartında, yalnız **süren ay** için (iş günü 05:00'te döner). Biten ayın
rakamı Gelir-gider'dedir; ay bitince kart kalkar.

- **Genel bakış** (`/panel`): KPI satırının hemen altında, tam genişlik. Seçili ay ne olursa olsun bu ayın kartıdır.
  Burada kart **özet** olarak görünür: solda koyu "Böyle giderse ay sonu" paneli (tahmini kâr ya da zarar, Kâr / Zarar
  etiketi, temkinli – iyimser aralık şeridi), yanında üç küçük kutu: **Bugüne kadar net** (KDV hariç, "Gelir-gider'de aç"),
  **Başabaşa kalan** (ilerleme çubuğu, "%… yapıldı") ve **Kalan N günde günde en az** (hedef kâr girildiyse onun için
  günde en az da). Panele dokununca aşağıdaki üç blok, açılır listeler ve notlar bir pencerede açılır. Tahmin yoksa
  ("henüz erken") panelin yerinde uyarı ve "Ayrıntılar" düğmesi durur. Zarar uyarısı pencereye girmez, kartta özetin
  üstünde kalır.
- **Gelir-gider** (`/panel/gelir-gider`): seçili yıl bu ayı içeriyorsa yıl kartlarının altında, şube kırılımından önce.
- Çapa `#ay-sonu-tahmini` (bağlantı `/panel#ay-sonu-tahmini`).
- Kapsam soldaki şube seçicisinin kapsamıdır: şube seçiliyse şubenin, "Tümü"de işletmenin. **Online kanal** seçiliyken kart
  yok (kasa satışı yok; laffogato.net satışı "Tümü"nün cirosuna girer). **Başka para birimiyle çalışan şube** (Kenya,
  KES; 0.90.0) seçiliyken de kart yok: tahmin Türkiye'nin bordrosu ve Türk lirası mal maliyetiyle kurulur, o şubede
  hesaplanmaz; kâr hedefi o şubeye yazılmaz. O şubenin KDV hariç cirosu ve kayıtlı giderlerle kârı 0.92.0'dan beri Genel
  bakış'ta ve Gelir-gider'de; tahmin onunla da açılmaz ([PARA-BICIMI.md › Dönüşen ekranlar](PARA-BICIMI.md#dönüşen-ekranlar)).

**Kim görür:** yönetici (Genel bakış ve Gelir-gider). Müdür ve personel kâr ve maliyet görmez: iki ekran da onlara kapalı.

Tasarım ve bütün kararlar: [planlar/ay-sonu-tahmini.md](planlar/ay-sonu-tahmini.md).

## Kartın üç bloğu

Gelir-gider'de kartta, Genel bakış'ta özete dokununca açılan pencerede. Telefonda alt alta, geniş ekranda yan yana. Tutarlar tam lira; **tahminler "≈" ile ve 100 ₺'ye yuvarlı**.

| Blok | Satırlar | Not |
|---|---|---|
| **Bugüne kadar** (KDV hariç, Gelir-gider'deki gibi) | Ciro ("{n} günde"), Ürün maliyeti (yöntem rozeti: reçeteye göre tahmini, sayım), Kart ve platform komisyonu, Sabit giderler ("ayın {gün} / {ayın günü} günü"), **Net** | Gelir-gider'in bu ayki sütununun aynısı: **"Net" her zaman Gelir-gider'in aynı ayki KÂR / ZARAR hücresidir** (aynı kapsamda). Genel bakış'ta "Gelir-gider'de aç" bağlantısı |
| **Böyle giderse ay sonu** | Kalan {N} günün cirosu (KDV dahil), Ay sonu ciro (KDV hariç), Değişken maliyet (ⓘ oranlar), Sabit giderler ("≈ … ₺'si tahmin"), **Tahmini kâr / zarar**, Aralık (temkinli · iyimser), Dayanak | Bloğa dokununca **döküm** açılır: bugüne kadar, kalan günler, ayın kalan sabit gideri, tahmin edilen kalemler |
| **Zarar etmemek için** (KDV dahil, kasadaki gibi) | Bu ayın başabaş cirosu, Bugüne kadar yapılan (ilerleme çubuğu), Kalan, **Kalan {N} günde günde en az** ve altında "Son 4 haftada bu günler ≈ … / gün" | Başabaş karşılandıysa "aşıldı" ve "Bu ayın sabit giderleri karşılandı; kalan her satış kâra yazar." |

Blokların altında iki açılır liste: **Tahmin edilen kalemler** (henüz girilmemiş giderler ve kaynağı) ve **Gün gün
tahmin** ("29 Kasım Pazar · ≈ 41.000 ₺"; raporu eksik gün "rapor yok", kapalı işaretli gün "kapalı" ve tutarsız). En
altta notlar (en çok ikisi açık, gerisi "+n not daha").

## Hesap

Örnekteki bütün tutarlar uydurmadır.

### Kalan günlerin cirosu

Her şube ayrı hesaplanır, "Tümü" şubelerin toplamıdır.

- **Geçmiş:** şubenin son 8 haftasındaki **satışlı** kasa günleri (Kıyas'ın kuralı: Z toplamı, ödenmez / ikram hariç,
  KDV dahil). Kapalı, satışsız ve verisi olmayan gün gözlem değildir (0 sayılmaz). Şubenin **açılış günü** sayılmaz
  (yarım gündür).
- **Her kalan gün** haftanın aynı gününün en yeni 4 gözleminden: **orta = ortanca**, **temkinli = düşük yarının
  ortalaması**, **iyimser = yüksek yarının ortalaması**. Örnek: son dört cumartesi 38.000, 40.000, 40.000, 42.000 →
  temkinli 39.000, orta 40.000, iyimser 41.000. O gün için 2'den az gözlem varsa son 28 günün bütün gözlemleri.
- **Kapalı işaretli günler** (şubenin ya da işletmenin) kalan günlere girmez; kira ve maaşı düşürmez. Kapalı gün
  arttıkça "günde en az" büyür.
- **Raporu eksik geçmiş gün** satış günü sayılır ve kalan günler gibi tahmin edilir (cirosu Gelir-gider'e henüz girmedi);
  kart bunu söyler. Kafe o gün kapalıysa Kasa raporu'nda "Kafe kapalıydı" deyin.
- **Online satış** (yalnız "Tümü"): kalan payı düz tempoyla (bugüne kadarki ÷ çekildiği gün × kalan gün).

Neden ortanca ve haftanın günü: hafta sonu hafta içinin belirgin üstünde, tek tek günler ötekilerden çok ayrılabiliyor;
geriye dönük denemede bu yöntem düz ortalamadan belirgin iyi çıktı.

### Değişken maliyet ve katkı payı

Değişken maliyet = ürün maliyeti + banka POS komisyonu + komisyon faturaları (yemek kartı, platform), **bu ayın
oranıyla** (bugüne kadarki ÷ ciro). Katkı payı = 1 − değişken maliyet oranı.

- Ayın ilk 6 açık gününde oranlar **geçen ayın** (not "Ayın ilk günleri: oranlar geçen aydan").
- Komisyon faturaları gecikmeli gelir: bu ayın oranı geçen ayınkinin yarısından azsa geçen ayın oranı kullanılır, eksik
  kısım tahmin edilen kalemlere eklenir (not "Komisyon faturalarının bir kısmı gelmedi").
- Hiç stok sayımı yokken mal maliyeti faturalardandır ve gecikir: ürün maliyeti oranı geçen ayın.

### Sabit giderler

- Kira, maaş, faturalar ve öteki sabit giderler **ayın tamamıyla** (Gelir-gider ay bitince nasıl sayacaksa). Günlük
  kalem tahmini açık günle; part-time ücreti Vardiya'daki planlanmış günlerle. Gelir-gider'de elle yazılmış hücre ayın
  tutarıdır, büyütülmez.
- **Henüz girilmemiş giderler** yalnız iki kaynaktan tahmin edilir: Aylık harcamalar'da **"her ay girilir"**
  kategoriler (bu ay girilmediyse ya da daha az girildiyse geçen ayın tutarı) ve Gelir-gider'e **son iki ayda elle
  yazılmış** satırlar (SU GİDERİ gibi; bu ay yazılmadıysa geçen ayın tutarı). Gerçeği girilince tahmin kendiliğinden düşer.

### Ay sonu kârı

**Tahmini kâr = bugüne kadarki Gelir-gider kârı + kalan günlerin cirosu (KDV hariç) × katkı payı − ayın kalan sabit
gideri − henüz girilmemiş giderlerin tahmini.** Temkinli ve iyimser aynı hesap, kalan cironun düşük ve yüksek
yarısıyla.

Örnek: bugüne kadar kâr 67.200 ₺; kalan 10 günün cirosu ≈ 315.000 ₺ (KDV dahil, KDV hariç ≈ 286.400 ₺); katkı payı %68;
ayın kalan sabit gideri 150.000 ₺ → ≈ 67.200 + 194.700 − 150.000 ≈ 111.900 ₺.

### Başabaş ve "kalan N günde günde en az"

**Bu ayın başabaş cirosu** = bugüne kadar yapılan kasa cirosu + kalan günlerde kârı sıfırlayan kasa cirosu (KDV dahil,
Z'deki gibi). **Günde en az** = kalan ÷ kalan gün. Örnek: kalan 133.900 ₺, 10 gün → günde en az ≈ 13.400 ₺.

- Katkı payı sıfır ya da eksiyse (değişken maliyet cironun %100'ü ya da fazlası) başabaş yoktur: her satış zarar
  ettirir; kart fiyatlara ve reçete maliyetlerine bakmayı söyler.
- Katkı payı %10'un altındaysa başabaş yazılır, yanında "Katkı payı çok düşük" uyarısı.

### Hedef kâr

Yönetici kartın başlığındaki **Hedef kâr** düğmesiyle aylık bir kâr hedefi yazar (KDV hariç, Gelir-gider'deki kâr gibi).
Hedef her ay için aynıdır ve kapsama aittir: "Tümü"nün, Tuzla'nın ve Marina'nın hedefi ayrı yazılır; "Tümü"nün hedefi
şubelerin toplamı değildir (işletme geneli giderler yalnız Tümü'de). Hedef varsa "Zarar etmemek için" bloğunun altında
"Hedef kâr {tutar} için günde en az ≈ …" satırı çıkar; orta tahmin hedefe ulaşıyorsa altında "Bu tempoyla hedefe
ulaşılıyor". Katkı payı sıfır ya da eksiyken satır yoktur. Pencerede "Hedefi kaldır" ya da alanı boş bırakıp kaydetmek
hedefi kaldırır. Müdür kartı görmez. Her değişiklik İşlem geçmişine
"Hedef kâr · Tümü: 50.000 ₺ → 60.000 ₺" diye düşer. Hedef `settings` tablosunda `aySonuHedef` anahtarındadır (göç yok);
Ayarlar'ın genel kaydı ona dokunmaz.

## Henüz erken

- Şubenin **14 kasa gününden** az verisi varsa (açılış günü hariç) kart tahmin rakamı vermez: "Henüz erken: {n} günlük
  kasa verisi var". Bugüne kadar ve başabaş yine görünür. 14–20 gün ya da haftanın günü için az gözlemde tahmin var, kalite
  "az veri".
- "Tümü"de en az bir şube tahmin verebiliyorsa tahmin vardır; yeni şube kalan günleri **kaba** tahminle (bütün
  gözlemlerin ortancası, haftanın günü yok) katılır, kasa verisi olmayan şubenin kalanı 0'dır (ikisi de not olarak).
- Maliyet oranı için bu ay en az 7 açık gün ya da geçen ayın Gelir-gider'i gerekir; yoksa "Henüz erken: maliyet oranı
  için veri az".

## Uyarılar

| Uyarı | Ne zaman |
|---|---|
| "Böyle giderse {Ay} ≈ … zararla kapanır" (kırmızı, blokların ya da Genel bakış'ta özetin üstünde) | Orta tahmin zarar |
| "Her satış zarar ettiriyor: değişken maliyet cironun %…'i" (kırmızı, başabaşın yerinde) | Katkı payı sıfır ya da eksi |
| "Katkı payı çok düşük" | Katkı payı %10'un altında |
| "{n} günün kasa raporu yok" (Kasa raporu'na bağlantı) | Raporu eksik geçmiş gün |
| "Ayın cirosu elle yazılmış: {n} gün" (Satışlar'a bağlantı) | Ay bilgisi elle yazılmış, kasa raporları daha ileri bir günü gösteriyor |
| "Henüz girilmedi, tahmin edildi: …" | Tahmin edilen gider var |
| "Komisyon faturalarının bir kısmı gelmedi" | Komisyon faturası gecikmesi |
| "Stok sayımı yok: mal maliyeti faturalardan" | Hiç sayım yok |
| "Ayın ilk günleri: oranlar geçen aydan" | İlk 6 açık gün |
| "{Şube} yeni: kalan günleri kaba tahmin", "{Şube} için kasa verisi yok" | "Tümü"de |
| "Vardiya'da ayın kalanı planlanmamış" | Part-time'ın kesimden sonra planı yok |
| "İşletme geneli giderler bu şubenin hesabına girmez" | Şube seçili |

**Zil ve haftalık özet.** Ayın en az 7'sinde, orta tahmin zarar ve zarar en az 1.000 ₺ (ve ay sonu cironun en az %1'i)
ise:

- Yöneticinin zilinde, **Uyarılar** başlığında seçili kapsam için tek satır: "Kasım böyle giderse zararla kapanır:
  ≈ −18.000 ₺", altında kalan günlerde günde en az gereken ciro ve son 4 haftada aynı günlerin ortası. Satır ay sonu
  tahminine götürür (`/panel#ay-sonu-tahmini`). Okunan satır, zarar bir sonraki 10.000 ₺'lik basamağa geçmedikçe yeniden
  okunmamış olmaz; tahmin kâra dönünce kalkar.
- Pazartesi **Haftalık özet**'te "Tümü" için bir madde ("Kasım böyle giderse ≈ 18.000 ₺ zararla kapanır"); lira değerli
  olduğu için zarar sürdükçe her hafta gelir. Kişi ve şube adı yok. Sabah e-postasına girmez (tahmin her gün değişir).

## Şube ve Tümü

- **Şube seçili:** kart şubenin Gelir-gider'idir; işletme geneli giderler (şubesi boş sabit gider ve harcama, elle
  hücreler, komisyon faturaları) şubenin kârına, başabaşına ve tahminine girmez, notta tutarıyla yazar ("Yalnız not"
  kipinde tutarsız).
- **"Tümü":** işletmenin Gelir-gider'i (işletme geneli bir kez); kalan ciro şubelerin kalan cirolarının toplamı, her
  şube kendi son günü, açılış günü, kapalı günleri ve geçmişiyle.

## Genel bakış'taki rakamlar

- Satış listesi olmayan süren ayda KPI satırının üçüncü rakamı **"Ay sonu tahmini kâr/zarar"** kartın orta tahminidir;
  dökümü kartın dökümüyle aynı. Eski "bu tempoyla ciro × brüt kâr oranı − standart sabit gider" tahmini ve yıl grafiğinin
  yanındaki "{Ay} gidişatı" kartı kaldırıldı (29 Kasım 2026): aynı soruya iki rakam olmasın.
- **"Olağan bir ayda günlük başabaş"** (29 Kasım 2026'ya kadar başka adla yazıyordu) başka bir rakamdır:
  **standart bir ayın** planlama rakamı (standart aylık sabit gider + her ay girilen harcamalar − online brüt kârı) ÷ brüt
  kâr oranı ÷ ayda açık gün. Genel bakış, Analiz, Ayarlar önizlemesi, Sabit giderler, Yardım, dışa aktarım ve Claude aynı adı
  kullanır. Bu ayın kalan günleri için kartın "kalan N günde günde en az" satırına bakın.

## Dışa aktarım ve Claude

- **Dışa aktarım** (Genel bakış › Dışa aktar): Özet sekmesinde "{AY} AY SONU TAHMİNİ" bölümü: bugüne kadar net, tahmini
  kâr / zarar (temkinli, iyimser), kalan günlerin cirosu, ay sonu ciro, başabaş cirosu, kalan günlerde günde en az,
  dayanak (kasa günü). Seçili ay ne olursa olsun süren ayın; tahminler 100 ₺'ye yuvarlı.
- **Claude** (`ay_ozeti`, süren ay): `tahmin` alanı aynı hesaptan: durum (tahmin / erken), kalite, kesim günü, kalan gün,
  bugüne kadar kâr, ay sonu kâr (temkinli / orta / iyimser), ay sonu ciro, kalan ciro, başabaş (KDV dahil), günde en
  az, dayanak gün sayısı ve notlar.

## Kod ve testler

| Ne | Nerede |
|---|---|
| Hesap (saf) | `src/lib/calc/ay-sonu.ts` (`aySonu`, `aySonuOf`, `revenueOutlook`), motorun ay sonu görünümü `src/lib/calc/engine.ts` › `pnlMonth(ay, { monthEnd })` |
| Metinler (saf) | `src/lib/calc/ay-sonu-text.ts`; başabaş KPI'ının adı `src/lib/calc/break-even-label.ts` |
| Sunucu | `src/server/data/ay-sonu.ts` › `loadAySonu` (sayfanın modelinden; hedef kâr için tek küçük okuma), `loadProfitTarget` |
| Hedef kâr | Saf kurallar `src/lib/ay-sonu-hedef.ts`, eylem `src/server/actions/ay-sonu.ts` › `saveProfitTarget` (yalnız yönetici), pencere `src/app/panel/ay-sonu-hedef.tsx` |
| Zil, haftalık özet | `src/server/actions/notifications.ts` › `modelNotifications` (`aySonuBell`), `src/server/weekly/collect.ts` › kaynak `ay-sonu` (`aySonuWeekly`) |
| Kart | `src/app/panel/ay-sonu-card.tsx` (sunucu bileşeni) |
| Dışa aktarım, Claude | `src/app/api/export/workbook.ts` › `aySonuLines`; `src/lib/mcp/answers/month.ts` |
| Testler | `tests/ay-sonu.test.ts` (altın örnekler), `tests/ay-sonu-motor.test.ts`, `tests/ay-sonu-kart.test.ts`, `tests/ay-sonu-hedef.test.ts` (hedef, zil, haftalık özet), `tests/ay-sonu-db.test.ts` (gerçek veritabanı ve sayfalar, roller, hedef kârın kaydı) |
