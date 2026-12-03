# TUT-1: Tuzla ile Marina arasında rapor ve davranış farkları (tarama)

Tarih: 3 Aralık 2026 sabahı. Yalnız okuma: kod `origin/main`'den okundu (kasa deposu 7e16aea = AsilPOS 0.12.0; panel
deposu 27afedc0 = Asil yönetim paneli 0.19.0), hiçbir dosya, dal ya da canlı kayıt değişmedi. Dosya göndermeleri
`depo:dosya:satır` biçiminde, kasa deposu `lafpos`, panel deposu `lafmaliyet`. Canlı veri (şube ayarları, kasaların yerel
ayarları, Merkez kayıtları) kodla bilinemez; bunlar "Açık sorular"da yoklama maddesi olarak durur.

Sahibin sözü: "Marina'daki kasadan gönderilen WhatsApp raporu ve genel rapor Tuzla ile aynı olsun, hatta her yerde aynı
olsun, farklılık olmasın; bu tutum önemli. Böyle başka şeyler de varsa bak."

## Özet

1. Raporu yazan kodda "Marina" ya da "Tuzla" diye bir ayrım yok; iki şube aynı kuraldan geçer. Görünen farklar üç yerden
   geliyor: yazarkasa (Marina'da Pavo, Tuzla'da Beko), personelin yetkisi (kör sayım) ve kasalara elle girilmiş ayarlar.
2. Asıl tutarsızlık şubeler arasında değil, WhatsApp metninin kendisinde: aynı günün raporu dört ayrı yerde dört ayrı biçimde
   yazılıyor (kasada "WhatsApp için kopyala", panelde "WhatsApp ile gönder", panelde Günden güne bağlantısı, e-posta).
   Günden güne bağlantısındaki metinde "Zayi ve ikram" bölümü hiç yok. Bu, her yerde aynı olsun sözünün doğrudan karşılığıdır.
3. Marina kasasının 0.7.0'da kalması WhatsApp metnini değiştirmiyor (metin 26 Kasım'dan beri aynı); eksik olanlar garson
   çağrısını gizleme, açılış nakdini düzeltme, kapanış saati listesi gibi kasa içi davranışlar ve 0.12.0 ile kendiliğinden gelir.
4. Eski kalmış bilgiler var: yapay zekâ asistanı Tuzla'nın hâlâ eski kasada olduğunu söylüyor (29 Kasım'dan beri AsilPOS),
   tahmini stok ve Kaçak raporu yalnız Marina için, birkaç yerde "Marina" adı kodda sabit.
5. Geride kalan kasa için panelde ve Uzaktan'da uyarı yok; yalnız Merkez'de "Güncelleme gönderilmedi" rozeti var ve yeni
   kurulan kasanın güncelleme modu kodda "elle" başlıyor. Öneri: ikisini otomatik yapmak ve geride kalana uyarı eklemek.

## Kapsam ve yöntem

- Okunan: kasa (`server/`, `shared/`, `src/`, `api/`, `scripts/`, `CHANGELOG.md`), panel (`src/`, `docs/SUBE.md`,
  `docs/KASA-RAPORU.md`, `docs/ASILPOS.md`, `docs/BILDIRIMLER.md`, `KALANLAR.md`), 0.7.0 ile 0.12.0 arası fark
  (`git diff v0.7.431 origin/main`, etiket 0.7.0 = `v0.7.431`) ve `CHANGELOG.md`.
- Site deposu okunmadı (gerek çıkmadı; site ve uygulama tarafı yalnız kasa/panel kodundaki yansımalarıyla ele alındı).
- Durum varsayımı (kanıt: `lafmaliyet-ekler/DURUM.md` 1 Ara 23:32 kaydı "Konsol'da iki şubenin kasa programı AsilPOS, Marina
  geçiş günü 22.11.2026, Tuzla 29.11.2026"): panelde iki şube de AsilPOS günü akışından geçiyor. Panel belgelerinin bir
  kısmı hâlâ "Tuzla eski kasada" diyor (aşağıda F12); bu belge koda ve yukarıdaki kayda göre yazıldı.

## 1. WhatsApp raporu: nerede kuruluyor, ne zaman farklı çıkar

### 1.1 Metni üreten yerler

| # | Yer | Ne zaman kullanılır | Kod |
|---|---|---|---|
| A | Kasada Z penceresinde "WhatsApp için kopyala" | Kasiyer/müdür günü kapatınca ya da Kasa › Geçmiş günler'de panoya alır | `lafpos:shared/gun-sonu-metni.ts:29` (`dayText`), çağıran `lafpos:src/pages/cash/ZView.tsx:63-70`, düğme `:109-110` |
| B | Panelde Kasa raporu › "WhatsApp ile gönder" ve "Metni kopyala" | Personel/yönetici günün kayıtlı raporunu gruba gönderir | `lafmaliyet:src/lib/cash-report.ts:975` (`whatsappText`) → `:1006` (`cashReportText`); çağıranlar `lafmaliyet:src/app/panel/kasa/page.tsx:451,468`, `lafmaliyet:src/server/actions/cash-report.ts:96,389,400` |
| C | Panelde Günden güne › gün penceresi › WhatsApp bağlantısı | Yönetici geçmiş günün metnini açar | `lafmaliyet:src/app/panel/kasa/cash-history.tsx:188` (metni kendisi kurar) |
| D | E-posta (aynı rapor, biçimli) | Gün sonunda alıcılara kendiliğinden | `lafmaliyet:src/server/asilpos/gun-sonu.ts` (`sendDayEndEmail`), `lafmaliyet:src/server/notify/cash-report-template.ts` |
| E | Patrona telefon bildirimi (kısa) | Kasa farkı, kapanış gibi olaylarda | `lafpos:server/sync/bildirim.ts:130-133` (başlık "işletme + şube") |

A kasada çalışır ve internetsiz de gider; B, C ve D panelde kurulur. İkisi birbirinden bağımsız iki metin: A başlığı
`☕ *L'Affogato Marina · Gün sonu*`, B başlığı `*L'Affogato · Gün sonu kasa raporu KR-20261202 · Marina*`
(`lafmaliyet:src/lib/cash-report.ts:1022`, "L'Affogato" kodda sabit). A ciro, fiş, ödeme grupları, ciro dışı, kasa ve en
çok satan 5'i yazar; B Z bölümü, kasa, banka POS/yazarkasa, zayi ve ikram, fotoğraf ve AsilPOS'tan farklı yazılanları
yazar. Aynı günün aynı raporunun iki metni birbirine benzemez.

### 1.2 Hangi ayara bağlı

- A: kasanın yerel işletme adı (`businessName`) ve şube adı; şubeye göre başka koşul yok (`lafpos:shared/sube.ts:23`,
  `lafpos:server/lib/sube.ts:36-46`).
- B ve C: raporun şubesi (başlıkta şube adı, birden çok kasa açıkken), gönderenin rolü (yönetici mi personel mi), günün AsilPOS
  günü olup olmadığı (`lafmaliyet:src/lib/asilpos/kor-kasa.ts:24`), kasa cihazı (Pavo/Beko), rapora bağlı fotoğraf,
  Şube ayarları › Rapor alıcıları › WhatsApp numarası (`kasa.rapor`; "Tuzla ile aynı" varsayılan, `docs/SUBE.md` "Şube başına ayarlar").
- Hiçbirinde `tuzla`/`marina` metni koşul olarak yok (taranan tüm `src/`, `server/`, `shared/`).

### 1.3 0.7.0 ile 0.12.0 arasında rapor ne değişti

- WhatsApp metni (`shared/gun-sonu-metni.ts`) en son 26 Kasım 23:51'de (a348b51, ad değişikliği) değişti; 0.7.0 (2 Aralık
  10:27) bundan sonra. `ZView.tsx` farkı yalnız bir terim ipucu (`Terim`). Rapor hesabı (`server/services/reports.ts`,
  `server/sync/cloud-reports.ts`) 0.7.0 ile main arasında değişmedi.
- Gün sonu paketine tek alan eklendi: `openingCorrection` ("Açılış 1.500 yazılmıştı, 150 olarak düzeltildi";
  `lafpos:server/sync/lafmaliyet.ts:533`, 0.8.0). Panel bu alanı henüz göstermiyor (KALANLAR §4.1 madde 8 "panel payı").
  Yani Marina'nın raporu 0.7.0'da bu alanı hiç yollamıyor, Tuzla yolluyor, ama panelde ikisi de aynı görünüyor.
- Sonuç: **Marina 0.7.0'dayken Tuzla 0.11.0'dayken WhatsApp metni sürüm yüzünden farklı çıkmaz.** Sürüm farkı kasada başka
  şeyleri farklı yapıyor (bölüm 3, F10).

### 1.4 Aynı gün aynı metin neden farklı çıkabilir (kanıtlı nedenler)

1. **C, B'den eksik:** C `waste` (Zayi ve ikram) vermiyor, B veriyor (`cash-history.tsx:188-199` ile `kasa/page.tsx:468-479`
   karşılaştırın). Günden güne'den giden metinde "Zayi & ikram" bölümü her şubede yok.
2. **A'nın ölü alanları:** `dayText` dün/geçen hafta kıyası ve Pavo banka gün sonu için alan taşıyor (`gun-sonu-metni.ts:16-21`),
   ama tek çağıran `ZView` hiçbirini vermiyor; bu satırlar hiçbir kasada çıkmıyor.
3. **Kör metin:** Personel AsilPOS gününde sayımsız metin alır (açılış, sayılan, teslim, fark, devir, "Değişen" yok;
   `cash-report.ts:1012-1019,1045-1048`); yönetici tam metni alır. Sahibin 28 Kasım isteği; iki şubede aynı kural.
4. **Kart bloğu cihaza göre:** Marina'da (Pavo) banka gün sonu gelir, çoğunlukla kısa `*Kart*` satırı çıkar; Tuzla'da (Beko)
   banka gün sonu hiç gelmez, Z fotoğrafı ya da cihaz rakamı varsa `*Banka POS Z raporu*` bloğu (Z no, nakit, kredi kartı,
   "Yazarkasa kartı AsilPOS'tan … fazla") çıkar (`cash-report.ts:910-945`). Beko'nun mali Z'sine "Banka POS" denmesi yanlış etiket.
5. **Fotoğraf adı:** `photosLine` hâlâ "Eski kasa Z / banka POS Z / banka fişi" yazar (`cash-report.ts:809-822`); AsilPOS gününde
   ekranda "Pavo gün sonu fişi" / "Beko yazarkasa Z raporu" yazıyor (`lafmaliyet:src/lib/asilpos/foto.ts:107-110`). WhatsApp bu adı kullanmıyor.
6. **Başlıktaki ad:** A işletme adını kasanın yerel ayarından, B "L'Affogato" sabit yazıdan alır; Merkez'deki dükkân adı
   ("Tuzla Köşk") ve kodu fişe ayrıca basılır (`lafpos:src/lib/print.tsx:253-269`). Üç ayrı ad kaynağı.
7. **Numara ve alıcı:** WhatsApp numarası ve e-posta alıcıları şube ayarı; Marina "Tuzla ile aynı" ise Marina'nın raporu
   Tuzla'nın sohbetine/alıcılarına gider (kasıtlı varsayılan). Çalışan "gün sonu alındı" listesi yalnız Marina'da dolu (eski kayıt sahibi Marina).

## 2. "Genel rapor" karşılıkları ve şubeye göre değişenler

| Ekran / çıktı | Şubeye göre değişen | Kanıt |
|---|---|---|
| Kasa Z penceresi ve gün sonu akışı | Yok (kod şubeyi anmaz). Cihaza göre: Pavo'da kart slibi satırı gizli, Beko'da "Beko slibi" ve "Z'yi cihazdan alın" metni | `lafpos:src/pages/cash/CashCount.tsx:196-228`, `DayCloseFlow.tsx:53-62`, `DayClosePhoto.tsx:62` |
| Kasada Z fişi / adisyon başlığı | İşletme adı, adres, telefon, fiş üstü/altı kasanın yerel ayarı; Merkez'e bağlıysa "Şube <ad> · <kod>" | `lafpos:src/lib/print.tsx:253-269`, `server/lib/settings.ts:11-16` |
| Uzaktan › Raporlar ve Tümü | Şube şube veri; kod şubeyi anmaz. "Tümü"nde satırda "sürüm X" yazar, geride olduğunu söylemez | `lafpos:src/pages/reports/ReportsPage.tsx`, `src/pages/patron/TumuPaneli.tsx:126` |
| Panel Kasa raporu | AsilPOS günü mü (şubenin geçiş günü), rol, cihaz (Pavo/Beko), şube ayarları (alıcı, WhatsApp numarası, çalışan listesi, çalışma saati) | `lafmaliyet:src/lib/asilpos/switch.ts`, `kor-kasa.ts`, `docs/SUBE.md` |
| Panel Bugün ve zil | Akşam rapor saati şube başına (varsayılan 20:00); Beko/Pavo metni kasadan öğrenilen cihaza göre | `lafmaliyet:src/server/data/today.ts:389`, `src/server/bell/kasa.ts:243` |
| Panel e-postaları | Alıcı listesi şubeye; çalışan listesi şubeye; "Pavo karşılaştırması" yalnız Pavo'da | `lafmaliyet:src/server/asilpos/gun-sonu.ts:507-570` |
| Panel Tahmini stok ve Kaçak raporu | **Yalnız Marina** (şubeye göre sabit kod) | `lafmaliyet:src/lib/stock-estimate.ts:34`, `src/server/data/kacak.ts:61-65` |

## 3. Farklar

Dayanak sütunu: **K** kasıtlı ve kalmalı (donanım ya da gerçek şube farkı), **H** hata ya da bayat, **T** tekleştirilmeli
(kasıtlı başlamış ama sahibin yeni kuralıyla çelişiyor).

| # | Konu | Tuzla | Marina | Neden | Kasıtlı mı / hata mı | Önerilen düzeltme | Depo ve dosya |
|---|---|---|---|---|---|---|---|
| F1 | WhatsApp metninin üç ayrı üretimi | A, B, C farklı | A, B, C farklı | İki depo iki metin yazmış; C üçüncü bir kopya | H (her yerde aynı sözüne aykırı) | Panelde tek üretici (`B`); C ve `submitCashReport` aynı işlevi çağırsın; kasadaki A aynı bölüm adları ve sırasıyla yazsın; iki depoda aynı altın dosya (golden) testi | lafmaliyet:`src/lib/cash-report.ts:975,1006`, `kasa/cash-history.tsx:188`, `actions/cash-report.ts:96`; lafpos:`shared/gun-sonu-metni.ts:29` |
| F2 | Günden güne WhatsApp'ında "Zayi & ikram" yok | Yok | Yok | `waste` verilmiyor | H | C'yi sunucudaki ortak işlevden al | lafmaliyet:`kasa/cash-history.tsx:188-199` |
| F3 | Kasa kopyasında hiç çıkmayan satırlar (dün/geçen hafta, banka gün sonu) | Çıkmaz | Çıkmaz | Alanlar tanımlı, çağıran vermiyor | H (ölü kod ya da yarım özellik) | Ya doldur (aynı gün kıyası kasada var) ya sil | lafpos:`shared/gun-sonu-metni.ts:16-21`, `src/pages/cash/ZView.tsx:65` |
| F4 | Kart / yazarkasa bloğunun biçimi | `*Banka POS Z raporu*` (Beko cihaz rakamı, banka gün sonu hiç gelmez) | `*Kart*` (Pavo banka gün sonu) | Beko banka gün sonunu AsilPOS'a vermiyor, Pavo veriyor | K (donanım) ama etiket yanlış | Beko için "Yazarkasa Z (Beko)" başlığı; Pavo/Beko ortak sıra; Beko'da "Banka gün sonu cihazdan alınır" satırı | lafmaliyet:`src/lib/cash-report.ts:910-945`, `src/lib/asilpos/foto.ts:107-110` |
| F5 | Personelin metni sayımsız, yöneticiniki tam | Aynı (AsilPOS günü) | Aynı | Sahibin 28 Kasım kararı (kör kasa) | K, ama "aynı olsun" ile birlikte sahibe teyit | İki şubede de aynı kalsın; belgeye açık yaz | lafmaliyet:`src/lib/cash-report.ts:1012-1048`, `src/lib/asilpos/kor-kasa.ts` |
| F6 | Z no kaynağı | Fotoğraftan okunur | AsilPOS/Pavo'dan | Beko Z'yi AsilPOS'a göndermez | K (donanım) | Fotoğraf okunana dek metinde "Z no: bekleniyor" | lafmaliyet:`src/lib/asilpos/gun-sonu.ts:105,193` |
| F7 | Banka gün sonu | Elle Z + fotoğraf (kasada hatırlatma) | Pavo kapanışta kendisi alır | Cihaz | K | Yok (kasıtlı); fotoğraf yoksa e-postada tek satır uyarı zaten var | lafpos:`src/pages/cash/DayCloseFlow.tsx:53-62`, `server/okc/` |
| F8 | İşletme ve şube adı üç ayrı yerde | Kasa "Tuzla", panel "Tuzla", Merkez dükkânı "Tuzla Köşk" + kod | Marina | Her katman kendi adını tutuyor | T | Ad ve kod tek yerden (panel şube kaydı), kurulum kodu ve baglanti-dagitim ile kasaya ve Merkez'e insin; panel metnindeki sabit "L'Affogato" işletme ayarından gelsin | lafpos:`src/lib/print.tsx:253`, `server/sync/merkez.ts:148`, `shared/sube.ts:23`; lafmaliyet:`src/lib/cash-report.ts:1022` |
| F9 | Fiş adresi, telefon, üst/alt yazı kasada elle | Yerel değer | Yerel değer; varsayılan **'Tuzla, İstanbul'** | Alanlar kasa ayarı; varsayılan Tuzla adresi | T, canlı değer yoklanmalı | Şube adresi/telefonu panelden dağıtılsın; varsayılan boş olsun | lafpos:`server/lib/settings.ts:11-16`, `src/lib/print.tsx:262-270` |
| F10 | Kasa sürümü (Marina 0.7.0, Tuzla 0.11.0) | 0.11.0 | 0.7.0 | Marina kapalıydı, güncellemeyi kurmadı | Geçici (0.12.0 ile düzelir) | Bölüm 4 | lafpos:`CHANGELOG.md` |
| F11 | Menü kaynağı ve fiyat düzenleme | Site kipi: Uzaktan'da fiyat düzenleme yok | Karma: Düzenle var | Geçiş dönemi (GEÇİŞ Marina, sonra Tuzla) | K, geçici | KALANLAR §4.1 madde 1 (K5+P7) zaten sırada | lafpos:`src/pages/kontrol/yardimci.ts:678-700`, `server/sync/panel-menu.ts` |
| F12 | Yapay zekâ asistanı ve belgeler "Tuzla eski kasada" diyor | AsilPOS (29 Kasım'dan) | AsilPOS | Metin 21–29 Kasım'dan kalma | H | Asistan bilgi metnini ve ASILPOS.md/SUBE.md bayat satırlarını düzelt | lafmaliyet:`src/server/ai/assistant/prompt.ts:48,124,125`; `docs/ASILPOS.md:991,1091,1131,1139,1381,1415`; `docs/SUBE.md` karar tablosu |
| F13 | Tahmini stok / Kaçak raporu yalnız Marina | Yok ("Eldeki stok" ayrı sistem) | Var | Marina'nın ilk AsilPOS şube olması (`LEGACY_POS_BRANCH_ID`) | H (yarım iş) | Şube başına çalışsın ya da stok defteriyle birleşsin (ST1 hattı); o zamana dek ekranda "yalnız Marina" açık yazılsın | lafmaliyet:`src/lib/pos/tills.ts:18`, `src/lib/stock-estimate.ts:34`, `src/app/panel/sayim/tahmini/page.tsx:99-121` |
| F14 | Yedek şube adı "Marina" kodda sabit | Şube bulunamazsa e-postada "Marina" yazar | Doğru | `branch?.name ?? "Marina"` | H (düşük risk) | Yedek ad şubesiz boş ya da şube kimliği olsun | lafmaliyet:`src/server/asilpos/gun-sonu.ts:561,663,752,842`, `src/server/data/kacak.ts:65` |
| F15 | "Teslim defteri: Marina'nın AsilPOS teslimleri dahil" | Tuzla'nın da dahil | Yazıda yalnız Marina | Bayat metin | H | "AsilPOS kasalarının teslimleri" | lafmaliyet:`src/app/panel/kasa/page.tsx:945` |
| F16 | Varsayılan/tohum: Tuzla `modpos`, `DEFAULT_BRANCH_ID` = tuzla | Tohumda eski kasa | Tohumda AsilPOS | Eski tek-şube dönemi | H (canlıyı etkilemez, yeni kurulum ve geri yükleme yanıltır) | Tohumu AsilPOS yap, `modpos` değerini MK3 ile kaldır | lafmaliyet:`src/lib/branches.ts:12,66,68`, `src/lib/backup/format.ts:285` |
| F17 | Hazır vardiya saatleri kodda sabit tablo | 09:00–18:00 / 16:00–01:00 | 09:30–18:30 / 13:00–22:00 | Açılış saati farkı | K (fark gerçek); tablo yeri yanlış | Şube ayarına taşı (zaten karta bağlı), sabit tabloyu yalnız tohum say | lafmaliyet:`src/lib/vardiya.ts:125`, `src/lib/audio-output.ts:138-144` |
| F18 | Karaoke yalnız Tuzla | Var (oda, e-posta adresi sabit) | Yok | Oda Tuzla'nın | K | Yok | lafmaliyet:`src/lib/branch-features.ts`, `src/server/notify/karaoke-reminder-template.ts:52`; lafpos:`server/sync/laffogato-karaoke.ts:221` |
| F19 | Garson çağırma | Kapalı; 0.11.0 kasa gizler | Kapalı; **0.7.0 kasa hâlâ gösterir/zil çalar** | Gizleme 0.7.1'de geldi | Sürümden (0.12.0 ile düzelir) | Yok | lafpos:`CHANGELOG.md` 0.7.1 |
| F20 | Kontrol listeleri | "Açılış", "Kapanış", "Tuvalet çizelgesi" (saatlik) | "Marina Açılış/Kapanış" (derece + fotoğraf) | Mekân farkı | K (içerik sahibe sorulabilir) | Yok | lafmaliyet:`src/lib/checklist-seed.ts:80,104,169,210,256` |
| F21 | Alıcı ve çalışan e-posta listeleri | Rapor alıcısı kayıtlı, çalışan listesi boş | Alıcı "Tuzla ile aynı", çalışan listesi dolu | Eski kayıt sahibi Tuzla (alıcı) ve Marina (çalışan) | T (politika aynı olmalı) | Çalışan "gün sonu alındı" listesi iki şubede de açık ya da kapalı | lafmaliyet:`src/lib/branch-settings/groups.ts:83,99`, `docs/SUBE.md` "Şube başına ayarlar" |
| F22 | Muhasebeci paketi e-postası | Tuzla görünümünde adres boş (2 Ara kaydı) | Tümü'nde dolu | Ayar | Yoklanacak | İşletme düzeyi tek adres | `lafmaliyet-ekler/DURUM.md` 2 Ara 20:36; `docs/BILDIRIMLER.md` |
| F23 | "Banka POS ve yazarkasa" şube ayarı Beko'yu bilmiyor | Seçenek: Pavo, TokenX, Başka | Pavo | Ayar listesi eski; kasa cihazı kasadan öğreniliyor | H (düşük) | Seçeneklere "Beko (Token kablolu)" ekle ya da ayarı kasanın bildirdiğinden türet | lafmaliyet:`src/lib/branch-settings/groups.ts:253-255,277`; `src/server/asilpos/foto.ts:75` |
| F24 | Beko'nun %20 KDV kısmı tanımsız | Var (cihazda) | Yok | Cihaz ayarı | K (donanım; kod kapandı) | Servis tanımlayınca kendiliğinden | KALANLAR §5 |
| F25 | Fiyat tabanı Tuzla ("ana şube"), Marina şube satırı | Taban | İstisna | Mimari karar | K | Yok | lafmaliyet:`src/lib/prices/branch.ts:198,256`, `src/lib/site-sales/calc.ts:229-243` |
| F26 | Roller ve yetki matrisi kasa başına yerel | Yerel | Yerel | Kör kasa ve rakam görme buna bağlı | T (yoklanmalı) | İki kasanın matrisini karşılaştıran okuma kartı; sonra işletme düzeyine | lafpos:`server/lib/settings.ts` (`rolePermissions`), `server/lib/auth.ts:448-452` |
| F27 | Güncelleme modu kayıtta "elle" başlıyor | Merkez'de dükkân kaydı | Merkez'de dükkân kaydı | Yeni dükkân `mod: 'elle'` açılır; kasa yalnız gönderilen derlemeyi kurar | H (sürüm ayrışmasının olası kaynağı; canlı değer yoklanmalı) | Varsayılanı otomatik yap; iki dükkânı otomatik yap (Merkez; ajan yapar); uyarı ekle (bölüm 5) | lafpos:`api/_merkez.ts:52,301-311,475` |

## 4. Sürüm farkının etkisi (Marina 0.7.0 → 0.12.0)

Kaynak `lafpos:CHANGELOG.md`. Marina kasa 0.12.0'a güncellenince **kendiliğinden düzelenler:**

- 0.7.1: Garson çağırma panelde kapalıyken masa çağrısı kasada zil çalmaz, uyarıda ve masa kartında görünmez (F19).
- 0.8.0: Kapanış saati ve otomatik gün sonu saati listeden seçilir (gece saatleri dahil, Uzaktan'dan da değişir); yanlış
  yazılan açılış nakdi gün içinde düzeltilir (kasada ve Uzaktan'dan); gün sonu paketi `openingCorrection` taşır.
- 0.8.1, 0.9.0, 0.10.0: açılış titremesi, fotoğrafsız ürüne logo, Merkez penceresinde sürüm seçimi ve eski sürüme dönüş.
- 0.11.0: teknik sözcüklerin ipucu açıklamaları (Terimler), menü geçişi düğme adları.
- 0.12.0: menünün panelden alınması kendiliğinden (GEÇ-OTO); gün kapalıyken ve engel yoksa kasa kendisi geçer.

**Kendiliğinden düzelmeyenler** (sürüme bağlı değil): F1-F9 (WhatsApp metni, ad kaynakları, fiş adresi), F12-F16, F21-F23,
F26, F27. Bunlar aşağıdaki PR'larla düzelir.

**Not:** Marina kasası bu sabah güncellemeyi gün kapalıyken kurar; personel günü hemen açarsa güncelleme bir sonraki
kapanışa kayar (KALANLAR §4.5 adım 2). 0.12.0 kurulduktan sonra aynı iki sürüm farkı (0.11.0 ↔ 0.12.0) yalnız menü geçişidir.

## 5. Kasaların aynı sürümde kalması: bugünkü uyarılar

| Yer | Bugün | Eksik |
|---|---|---|
| Merkez (Uzaktan › Merkez) | Satırda "Güncelleme gönderilmedi" rozeti (`bekleyen`: kanalda yeni derleme var, kasa onu çalıştırmayacak); güncelleme durumu etiketleri; güncelleme sorun çıkarıp eski sürüme dönünce patrona bildirim (`lafpos:api/_merkez.ts:383,552-557`, `src/pages/MerkezPage.tsx:331`) | Rozet yalnız Merkez ekranında; sahibin o ekrana bakması gerekir. "Elle" modda kasa kendiliğinden güncellenmez (F27) |
| Uzaktan › Tümü | Şubenin satırında "sürüm 0.7.0" (`TumuPaneli.tsx:126`) | Güncel sürümle kıyas ve uyarı yok |
| Panel (Konsol › Lisans ve güncelleme, zil, Bugün) | Kasa durumu "Kurulu/Bekliyor/Yok"; kasanın sürümü yalnız kurulum anında bir kez kaydedilir (`lafmaliyet:src/server/asilpos/acilis.ts:225`) | Sürüm karşılaştırması ve uyarı yok. Panel sürümü güncel tutmuyor (yalnız paket servis `psurum` işareti gelir) |
| Kasa içi | Güncelleme önerisi penceresi (`lafpos:src/components/UpdateOffer.tsx`) | Yalnız kasiyere; geride kalmış kasa için patrona uyarı yok |

Eklenecek yerler (öneri): Uzaktan Tümü satırına "güncel değil (X)" rozeti; Uzaktan patron bildirimi (`api/_bildirim.ts`)
"Marina kasası 2 gündür eski sürümde"; panelde zil ve Konsol kartında aynı uyarı (kasa sürümünü bağlantı sorusuna
`ksurum` alanıyla taşımak, `psurum` gibi); Merkez'de varsayılan modun otomatik olması.

## 6. Uygulama planı (PR'lara bölünmüş)

Sürüm artışı kuralı: özellik ikinci hane, düzeltme üçüncü hane; her PR `SURUM-NOTLARI.md`'ye sade Türkçe tek satır. Panel
şimdi 0.19.0, kasa 0.12.0; ana dalda başkası önce çıkarsa sürüm yeniden artırılır. Sıra önerisi: PR-1, PR-2, PR-3, PR-4,
PR-5, PR-6, PR-7, PR-8 (PR-1 ve PR-2 birbirinden bağımsız, paralel gidebilir; PR-3 hedef biçimin teyidini bekler).

**PR-1: panel, WhatsApp metni tek kaynak (düzeltme, 0.19.x)**
- Kapsam: Günden güne bağlantısı (C) ve `submitCashReport` (kayıttan sonra) metni, Kasa sayfasındaki sunucu işleviyle aynı yoldan
  gelir (`waste`, fotoğraf, AsilPOS farkı, kör/yönetici kuralı tek yerde); istemcideki `whatsappText` çağrısı kalkar.
  Beko için kart bloğu başlığı "Yazarkasa Z (Beko)"; fotoğraf adı AsilPOS gününde `asilposPhotoLabel` ile.
- Testler: aynı rapor B, C, kayıt sonrası yoldan bayt bayt aynı metin; Tuzla ve Marina için aynı girdide yalnız şube adı ve cihaz
  satırı farklı (`tests/whatsapp-metni.golden.json` genişler); `tests/whatsapp-kor.test.ts` bozulmaz; Zayi ve ikram C'de var.

**PR-2: panel, bayat bilgi ve sabit adlar (düzeltme, 0.19.x)**
- Kapsam: asistan bilgi metni (Tuzla AsilPOS, 29 Kasım), `gun-sonu.ts` yedek "Marina" adı, "Teslim defteri" açıklaması, ölü
  `ASILPOS_SWITCH_EFFECTS`, tohumda Tuzla `modpos` ve ASILPOS.md/SUBE.md bayat satırları, ekranlarda "yalnız Marina" açıklaması.
- Testler: asistan bilgi metni testi (Tuzla "eski kasada" geçmesin), `tests/asilpos-adi` ve belge denetimleri, şube adı yedeği için
  birim test.

**PR-3: kasa, "WhatsApp için kopyala" panel biçimine (düzeltme, 0.12.1)**
- Önkoşul: sahibin hedef biçim kararı (Açık soru 2). Kapsam: `dayText` başlığı ve bölüm adları panelle aynı; ölü alanlar
  ya doldurulur ya silinir; Beko'da banka gün sonu satırı yerine "cihazdan alınır".
- Testler: `tests/gun-sonu-metni.test.ts` panelin altın dosyasıyla aynı girdide aynı satırlar; Marina ve Tuzla şube adı;
  `tests/pano.test.ts` bozulmaz.

**PR-4: kasa + panel, ad ve adres tek yerden (özellik, kasa 0.13.0, panel 0.20.0)**
- Kapsam: panelde şube kaydına adres, telefon, fiş üstü/altı (işletme ve şube ayrı); mevcut bağlantı dağıtımı
  (`server/sync/baglanti-dagitim.ts`) kasaya taşır; kasada o alanlar salt okunur ve kaynak yazılı; Merkez dükkân adı ve kodu
  panel adından gelir; varsayılan adres boş.
- Testler: kasa yerel ayarı panelden gelen değeri ezmez ve geri alınırsa eski değer döner; yedek/geri yükleme; Merkez adı ve kodu;
  fişte tek şube adı (`tests/fis.test.ts`, `tests/fis-bicimi.test.ts`).

**PR-5: kasa + panel, ayar farkı raporu (özellik, panel 0.2x.0, kasa 0.13.0 ile birlikte olabilir)**
- Kapsam: Uzaktan Kontrol'de ve panel Konsol'da salt okunur "Marina ↔ Tuzla ayar farkı" listesi (kasa yerel ayarları, roller
  matrisi, nedenler listeleri, eşikler, banknot sayımı); farklar "kasıtlı/ortak olmalı" etiketli. Yazan yok (önce görmek).
- Testler: iki kasanın ayar özetinden fark listesi; kasıtlı alanlar (kapanış saati, cihaz, adres) farktan sayılmaz; sır içeren
  alan listeye girmez.

**PR-6: uyarı ve güncelleme modu (özellik; Uzaktan kasa 0.13.0, panel 0.20.0)**
- Kapsam: Merkez'de yeni dükkân varsayılanı `otomatik`; iki mevcut dükkân Merkez'den otomatik yapılır (ajan, canlı ayar:
  sahibe sorulmadan yapılmaz, geri alınabilir); Uzaktan Tümü'nde "güncel değil" rozeti ve patrona bildirim (2 gün eşiği);
  panelde zil ve Konsol kartı (kasa sürümü `ksurum` ile bağlantı sorusunda).
- Testler: `targetFor` otomatik/elle; rozet yalnız geride olan şubede; bildirim aynı gün bir kez; `ksurum` eski kasada yoksa uyarı
  yok (iddia yok).

**PR-7: panel, stok tahmini şube başına (özellik, M)**
- Kapsam: `STOCK_ESTIMATE_BRANCH` sabiti kalkar; tahmini stok AsilPOS günü olan her şubede; Tuzla'nın stok defteriyle ilişkisi
  ST1 hattıyla birleştirilir. Sahibin kararı gerekir (Açık soru 7).
- Testler: iki şube ayrı tahmin; Kaçak raporu şubeyi seçer; Marina rakamları değişmez.

**PR-8: panel, küçük sabitler (düzeltme)**
- Kapsam: `SHIFT_PRESETS` yalnız tohum; "Banka POS ve yazarkasa" listesine Beko; Tümü'nde çalışan listesi politikası.
- Testler: vardiya tohumu değişmez; şube ayarı varsa tablo hiç okunmaz; Beko seçeneği kaydı.

**Yoklama (kod değil, ana oturum ya da ajan):** bölüm 7'deki canlı sorular, PR-1 ve PR-3'ten önce.

## 7. Açık sorular

1. Sahip hangi metni, hangi gün gördü (kasada "WhatsApp için kopyala" mı, panelde "WhatsApp ile gönder" mi, Günden güne mi,
   e-posta mı)? Hangi satırlar farklıydı? Kod tek bir şubeye özgü ayrım göstermiyor; ekran görüntüsü ya da metin gerekir.
2. Hedef biçim: ayrıntılı panel metni mi esas (öneri), yoksa kasadaki kısa "kolay kopyala" biçimi mi? Öneri: panelin bölümleri
   esas, kasa kopyası aynı başlık ve bölüm adlarıyla; "En çok satan 5" ve kıyas satırı kasada kalabilir ama panelde de olsun.
3. Personelin WhatsApp'ı sayımsız (kör) kalsın mı? Öneri: iki şubede de aynı kalsın (kasıtlı karar); yönetici tam metin alsın.
4. Canlı yoklama listesi: Konsol'da Tuzla ve Marina kasa programı ve geçiş günü; Merkez'de iki dükkânın güncelleme modu
   (`elle`/`otomatik`), adı ve kodu; iki kasanın yerel ayarları (işletme adı, adres, fiş üstü/altı, roller matrisi, banknot
   sayımı, nedenler listeleri, kapanış saati); `kasa.rapor` WhatsApp numarası ve alıcılar; `kasa.cihaz` (Tuzla); `kasa.calisan`.
5. Beko günlerinde WhatsApp'ta Kart/banka satırı nasıl yazılsın ("Banka gün sonu cihazdan alınır" mı)?
6. Muhasebeci paketi e-postası Tuzla görünümünde boş: iki şubede aynı tek adres mi olsun?
7. Tahmini stok Marina'ya özgü kalsın mı, şube başına mı olsun (PR-7)?
8. Kasa güncelleme modu iki şubede otomatik olsun mu (Merkez ayarı canlıya dokunur; geri alınabilir)? Öneri: evet.
