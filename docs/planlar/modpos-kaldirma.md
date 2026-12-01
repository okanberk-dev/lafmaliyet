# ModPOS'un ve su fiyatı hesabının kaldırılması (29 Kasım 2026)

Sahibin isteği (29 Kasım 2026): "Dosyadaki her şeyi aktardığında, hata yoksa, artık sistemden ModPOS ile ilgili şeyleri
tamamen kaldırabilirsin ve su fiyatı hesaplamayı da kaldırabilirsin."

Bağlam: Marina 22 Kasım'da, Tuzla 29 Kasım'da AsilPOS'a geçti; ModPOS ikisinde de kullanılmıyor. Tuzla'nın ModPOS
geçmişi (143 gün) Ayarlar › ModPOS geçmişi ile içe aktarıldı (PR #220; `modpos_import_days`, `modpos_imports`). Kasa
geçmiş ciroyu `GET /api/panel/pos/modpos-gunler` ucundan alır (kasa deposu docs/03-ENTEGRASYON.md §4.5): bu uç ve
okuduğu veri kalır. Kaldırılan ModPOS'la **canlı** bağlantı ve artık işe yaramayan ModPOS ekranları / işleridir.

## Aşama 1: envanter

### (A) Kaldırılanlar: canlı bağlantı

| Ne | Nerede |
| --- | --- |
| ModPOS API istemcisi, föy çekimi, planlayıcı, kota / kira / durum | `src/server/modpos/client.ts`, `sync.ts`, `status.ts`, `admin.ts`; `src/lib/modpos/request.ts`, `plan.ts`, `sube.ts`, `ayarlar.ts`, `status.ts` |
| `store.ts`'in yazan yarısı (föy yazımı, gün dizini, son föyler, durum, çalışma kirası) | `src/server/modpos/store.ts` (yalnız okuyucular kalır) |
| Sabah işinin ModPOS adımı | `src/app/api/cron/gunluk/route.ts` (çekim), `src/lib/job-health.ts` `modposStep` (eski çalışmaların "ModPOS API" adım adı ve metinleri Günlük işler'de okunabilsin diye kalır) |
| Ayarlar › ModPOS API kartı ("Bu günü çek", kalan hak, son günler, ay yedeği anahtarı) ve gezinme satırı | `src/app/panel/ayarlar/modpos-card.tsx`, `modpos-client.tsx`, `sections.ts`, `page.tsx`, `section-nav.tsx`, `pos-elsewhere.tsx`; `src/lib/pos-cards.ts` `modposCardView` |
| Sunucu eylemleri: günü çek, ay yedeğini aç / kapat | `src/server/actions/modpos.ts` |
| Şube ayarları › ModPOS kartı (anahtar durumu, Ayarlar'a bağlantı, ay yedeği anahtarı) | `src/app/panel/subeler/[id]/pos-card.tsx`, `page.tsx` |
| ModPOS'a özel zil ve uyarılar: anahtar çalışmıyor, "Kasa raporu ModPOS API'den farklı" zili, Bugün'ün "ModPOS API'den farklı" işareti, personel isteklerinin özetindeki ModPOS satırları | `src/server/bell/modpos.ts`, `src/lib/modpos/zil.ts`, `src/server/bell/kasa.ts`, `src/server/data/today.ts`, `src/app/panel/bugun/logic.ts`, `src/server/actions/notifications.ts`, `src/server/staff-requests/digest.ts` |
| Kasa ekranında föyü olmayan ModPOS günü için "henüz alınmadı, her sabah gelir" kartı (anahtara bakardı) | `src/app/panel/kasa/modpos-sheet.tsx`, `src/server/data/modpos-day.ts` `modposKeySet`, `src/lib/cash-modpos.ts` `modposMissingText` |
| Şube açarken / kasa programını değiştirirken "ModPOS" seçeneği | `src/components/sube-ekleme/sube-ekleme-client.tsx`, `src/app/yonetim/(konsol)/sube/[id]/sube-islemleri.tsx`, `src/lib/branches.ts` `branchSourceError` (sunucu da reddeder). Kayıtlı `modpos` değeri okunur ve gösterilir ("ModPOS (Gafdigi)"), yeniden seçilemez |
| Komut satırı betiği | `scripts/modpos-foy.ts`, `npm run modpos:foy` |
| Ortam değişkenleri (adları; değerleri Vercel'de, sahip siler) | `MODPOS_API_KEY`, `MODPOS_API_KEY_<ŞUBE>` (ör. `MODPOS_API_KEY_MARINA`), `MODPOS_SYNC_FROM`, `MODPOS_API_URL`, `MODPOS_SUBELER`; `.env.example`'daki bölüm |
| Zamanlanmış iş | Ayrı bir cron yok: çekim `/api/cron/gunluk`'un (vercel.json, 05:00 UTC) içindeydi; iş kalır, ModPOS adımı çıkar |
| Bağlantıya bağlı testler | `modpos-db`, `modpos-sube`, `modpos-sube-db`, `modpos-sabah`, `modpos-zil`, `modpos-zil-db`, `modpos-ayarlar`, `modpos-ayarlar-db`, `modpos-kapsam`, `modpos-asilpos-sube-db`; `modpos-foy`'un istemci, kota, planlayıcı, durum ve betik bölümleri |

### (B) Kalanlar: geçmiş

| Ne | Neden |
| --- | --- |
| `GET /api/panel/pos/modpos-gunler` (`src/server/asilpos/modpos-gunler.ts`, `src/lib/asilpos/modpos-gunler.ts`) | Kasanın Raporlar'ındaki "ModPOS" dönemi buna bağlı; yanıt biçimi değişmez |
| Tablolar `modpos_cash_sheets`, `modpos_import_days`, `modpos_imports`, `cash_reports`, `sales_lines`, `pos_daily_sales` | Geçmiş veri; tablo ve satır silinmez |
| Ayarlar › ModPOS geçmişi (içe aktarma ve geri alma; `modpos-gecmis-card.tsx`, `src/server/asilpos/modpos-gecmis.ts`) | İçe aktarılan geçmişin sahibi ve geri alma yeri; ModPOS'a bağlanmaz |
| Föyün biçimi ve okunması: `src/lib/modpos/foy.ts` (XML okuyucu ve tipler), `z.ts` (Z özeti), `compare.ts` (rapor ↔ föy), `kapsam.ts` (ModPOS günü mü), `src/server/modpos/store.ts`'in okuyucuları, `fallback.ts` | Saklanan föyler bu biçimde; testlerin fikstürleri okuyucudan geçer |
| Kasa ekranında eski günün ModPOS bölümü, karşılaştırması ve geçmiş listesindeki "ModPOS API'den farklı" rozeti | Eski günlerin görüntülenmesi (föyü olan gün) |
| Raporlardaki "ModPOS dönemi" / "ModPOS listesi" etiketleri, Satışlar'daki ModPOS listesi yükleme | Geçmiş ayların kaynağı; Tuzla'nın Kasım 1–28 listesi gerekirse buradan yüklenir |
| Ay rakamına yedek ayarının okunması (`branch_settings` › `modpos`, eski `settings` › `modposAyYedegi`) | Eski ayların cirosu buna göre hesaplanıyor; değer olduğu gibi kalır (bkz. C1) |
| `job_runs`'taki eski "modpos" adımları | Günlük işler'de eski çalışmaların okunması |
| AsilPOS geçiş günü, kasa anahtarı ekranları | Geçmişin sınırı (hangi gün ModPOS günü); AsilPOS'un parçası |

### (C) Belirsizler ve kararlar

1. **Ay rakamına yedek anahtarı.** Ayar canlı bağlantı değil, saklanan föylerin eski ayların cirosuna girip girmediğini
   belirler. Karar: okuması kalır, **ekrandaki anahtarı kaldırılır** (değer donar). Yeni föy gelmeyeceği için açıp
   kapamanın tek etkisi kapanmış ayların rakamını değiştirmek olurdu. Gerekirse geri konur.
2. **Kasaya işle / Kasadaki fiyatlar** ("ModPOS fiyat listesi"). Kasaya göre çalışıyor: AsilPOS gününde yalnız siteye
   bağlı olmayan ürünleri listeler, metinler "AsilPOS'ta" der. AsilPOS'ta da gerekli; kalır. "ModPOS" yalnız eski
   günlerin metni.
3. **Satışlar'da ModPOS listesi yükleme.** Geçmiş ayın veri girişi, bağlantı değil; kalır.
4. **Kayıtlı `pos_source = 'modpos'` değeri ve tohum.** Veritabanındaki kısıt ve tip değeri tanımaya devam eder (eski
   satır okunur); seçeneklerden kalkar. Tohumdaki Tuzla (`DEFAULT_BRANCHES`) testler için ModPOS'ta kalır.
5. **Yardım ve asistan metinlerindeki "kasası ModPOS olan şube" dalları** (`src/lib/modpos/kapsam.ts` `hasModpos`):
   kasası ModPOS olan şube kalmayınca kendiliğinden görünmez; dokunulmadı.
6. **`foy.ts`'in XML okuyucusu** yalnız testlerde ve tarihsel biçimin belgesi olarak kalır; uygulama artık çağırmaz.

### Kasa deposu (AsilPOS, salt okunur tarandı)

Kasada ModPOS'a giden canlı yol yok: API isteği, föy dosyası okuma, ModPOS'tan içe aktarma ekranı ya da açılış sorusu
yok ("eski kasa programı" sorusu 28 Kasım'da kaldırılmış). ModPOS'a dair kod ya `modpos-gunler` ucuna bağlı geçmiş
(`server/sync/modpos.ts`, `server/jobs.ts` `modposTick`, Entegrasyon › ModPOS dönemi, Raporlar'ın "ModPOS" etiketi)
ya da yalnız metin. Kasa ladmin'in kaldırılan hiçbir ucunu çağırmıyor. **Kasa tarafında PR gerekmez.** İsteğe bağlı
temizlik: `scripts/kasa/windows/kurulum/kasa-hazirla.ps1`'deki işlevsiz `-SadeceModpos` anahtarı ve belgelerdeki
"canlı bağlantı" anlatımları.

## Su fiyatı hesabı

"Su + buz birim maliyeti" (Ayarlar › Su + buz kartı, elle ₺/L değeri `suBirimLTOverride`; SU GİDERİ ÷ satış listesine
göre litre) kaldırılır. Fiyat kaynağı "su" olan hammaddeler (su, buz) **maliyetsiz** sayılır: reçete maliyeti su / buz
payı olmadan hesaplanır. Kaldırılan: motorun su hesabı (`src/lib/calc/engine.ts` `computeWater`, `waterUsage`,
`WaterCost`), işletme geneli su satışı (`src/server/data/dataset.ts` `companyWaterSales`, `Dataset.waterSales`), Ayarlar
kartı ve alanı, "Su faturası girilmedi / su ve buz maliyeti hesaplanamadı" uyarıları, Hammaddeler'in su karosu ve
dökümü, ürün kartının su notu, Excel çıktısının su satırı. SU GİDERİ Gelir-gider'de gider satırı olarak kalır; reçeteye
göre kârda artık sabit gider olarak sayılır (önceden reçeteye dağıtıldığı için orada düşülmüyordu). Ayarın veritabanındaki
değeri kalır (zararsız), kod okumaz.

Kasaya giden ürün maliyetleri de değişir: `GET /api/panel/pos/urunler` `costMinor`'u aynı ortak modelden alır
(`src/server/asilpos/products.ts`), su ve buz artık maliyetsiz olduğu için reçetesinde su ya da buz olan ürünlerin
AsilPOS'taki maliyeti su / buz payı kadar düşer (uç ve yanıt biçimi aynı; kasa yeni değeri bir sonraki okumasında alır).

## Aşama 2: uygulama (bu PR)

(A) kaldırılır, (B)'ye dokunulmaz. **Veritabanı göçü yok**: tablo, sütun ya da satır silinmez.

## Aşama 2b: görünen izler ve verinin panele alınması (MK4-b)

Sahibin 1 Aralık 19:20 isteği ("ModPOS ile ilgili verileri al ve tamamını, ModPOS ile ilgili ne varsa kaldır") üzerine
tasarlandı; **yalnız belge**, kod ve veri değişmedi. Tam tasarım: [modpos-veri-aktarimi.md](modpos-veri-aktarimi.md),
dosya:satır envanteri: [modpos-veri-aktarimi-envanter.md](modpos-veri-aktarimi-envanter.md). Özet:

- **Keşif:** ModPOS tablolarını okuyan 11 yol ve yazan 3 yol dosya:satır ile listelendi. Gelir-gider'in eski ayları, Satışlar ve
  Analiz bu tabloları okumaz; okuyanlar kasaya giden `modpos-gunler` ucu, Kasa ekranının eski günleri, Komisyonlar'ın markalı ödemesi
  ve yalnız "ay yedeği" açık şubede ay rakamı ve Bugün kartıdır. Görünen "ModPOS" metni 304 satır / 95 dosya (+ asistan bilgi tabanı).
- **Hedef:** `cash_reports`/`pos_day_reports` değil (ay rakamı, devir ve AsilPOS Z zinciri oynar); üç yeni tablo (`legacy_till_days`,
  `legacy_till_sheets`, `legacy_till_imports`; "eski kasa"), eski tabloların birebir kopyası. Ürün listesi zaten `sales_lines`'ta.
- **Aktarım:** göç içi satır ve özet denetimli SQL kopyası; içe aktarma ekranı b2–b4 arasında iki tabloya birden yazar; eski tablolar
  dokunulmadan kalır; geri dönüş her adımda açık.
- **PR planı:** MK4-b1 görünen metinler → b2 tablolar ve kopya → b3 okumalar yeni tablodan (kasaya giden uç bayt düzeyinde aynı) → b4 eski
  okumalar ve içe aktarma ekranı kalkar. Doğrulama canlı kopyada: uç gövdesi, Kasa/Komisyon okumaları, bütün kapalı ayların rakamları ve
  kapalı ay çıpası.
- **MK3 (Aşama 3) denetim listesi** modpos-veri-aktarimi.md §6'da (tam yedek, geri yükleme provası, silinecekler ve satır sayıları, sahibin
  açık "evet"i). Aşağıdaki Aşama 3 denetim listesi oraya taşındı ve genişletildi.

## Aşama 3: tablo silme, yedek alındıktan sonra

Ayrı PR, tam yedekten sonra ve sahibin ayrıca onayıyla (genişletilmiş denetim listesi:
[modpos-veri-aktarimi.md §6](modpos-veri-aktarimi.md)). Aday: `integration_state`'in `modpos*` ve `modpos.kira*`
satırları (bağlantının durumu ve kirası; artık okunmuyor), `settings` › `suBirimLTOverride`. `modpos_cash_sheets` ve
`modpos_import_days` / `modpos_imports` kasanın ModPOS dönemi ve eski ayların cirosu okudukça **kalır**; silinmeleri
ancak bu okumalar kaldırılınca düşünülür.

Denetim listesi (silmeden önce):

- `branch_settings`'te `grp=modpos` ve `same_as` dolu satır var mı bakılır; varsa bağ tek seferlik çözülür (değer bağlı
  şubeye kopyalanır). Neden: `branchSettingsCloseError` (`src/server/branch-settings.ts`) bütün grupları tarar; Şube
  ayarları'nda ModPOS kartı kalmadığı için böyle bir bağ şube kapatmayı reddettirir ve onu ayıracak ekran yoktur.

## Sahibin yapacakları

1. Birleştirmeden önce: Tuzla kasasının ModPOS dönemini ladmin'den aldığını doğrulayın (AsilPOS › Entegrasyon ›
   ModPOS dönemi, Raporlar'da ModPOS günleri). **Birleştirme koşulu budur.**
2. Konsol › Şubeler ve kasalar'da Tuzla'nın kasa programı AsilPOS olmalı (hâlâ "ModPOS (Gafdigi)" görünüyorsa
   AsilPOS'a çevirin; bu PR seçeneği kaldırır, değeri kendisi değiştirmez).
3. Birleştirdikten sonra Vercel › Environment Variables'tan silin: `MODPOS_API_KEY`, `MODPOS_API_KEY_MARINA` (ve varsa
   başka `MODPOS_API_KEY_*`), `MODPOS_SYNC_FROM`, `MODPOS_API_URL`, `MODPOS_SUBELER`. Gafdigi'deki API anahtarını da
   iptal ettirebilirsiniz.
4. Birleştirdikten sonra: Hammaddeler'de Su ve Buz notları düzeltilir. Kayıtlı not ("FORMÜL: Su faturasından hesaplanır
   (Ayarlar > Su + buz birim maliyeti)…") artık olmayan ekranı anlatıyor ve Excel çıktısında "Su + buz: maliyetsiz"
   cümlesiyle yan yana çıkıyor. Not veridir (koddaki bir varsayılan metin değil; yalnız test fikstüründe geçer), bu
   yüzden PR değiştirmez.
5. Aşama 3 için onay (yedekten sonra).
