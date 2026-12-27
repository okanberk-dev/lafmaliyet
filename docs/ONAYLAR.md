# Onaylar ve personel istekleri

Ekran: **Onaylar** (`/panel/onaylar`; yönetici, menüde **Bugün**'ün hemen altında). **Müdür** de açar
([ROLLER.md](ROLLER.md)): yalnız şubesinin Kasa ve Zayi ve ikram isteklerini görür ve karara bağlar (şubesi bilinmeyen
istek ona kapalı; karar eylemleri `reviewBranchRefusal`). Yöneticinin kategorisindeki (maaş, kira) kasadan çıkan satırın
düzeltme ve silme isteğinin kartını görür ama karar yöneticinin (kartta düğme yok; `assertOwnerRowOpen`); kartta o satır
ve öneri yalnız türü ve tutarıyla (yeri, açıklaması, fişi ve personelin notu ona gitmez); öbür şubelerin
sayısı, Karaoke, Reçete önerileri ve Son kararlar yöneticinin. Personelin yöneticinin onayına giden istekleri ve reçete
önerileri tek yerde. Karar: dalga 10, sahibin isteği "önemli olan onaydan geçsin"
([planlar/personel-yetki.md](planlar/personel-yetki.md) §0, §3).

## Ne zaman onay istenir

İşlemin sonucu geçmiş bir kasa, stok farkı ya da gider kaydını değiştiriyorsa, bir kanıtı siliyorsa, para harcama
sözü veriyorsa ya da bir uyarıyı susturuyorsa personel doğrudan kaydetmez, **istek** gönderir. Anında yapılması
gereken, para taşımayan, geri alınabilen ve kimin yaptığı görünen işler onaysızdır (kasaya işle, ileri tarihli özel
gün, geçmiş kontrol listelerine bakmak, Siparişler ekranında Tükendi / Satışa aç); onların korumaları görünürlük (işlem geçmişi, yöneticiye satır), sınır
ve geri almadır.

## Ekran

Bölümler sırasıyla, her biri kendi yükleme alanında (biri düşerse ötekiler açılır) ve kendi yönetici denetimiyle:

1. **Kasa:** kasa düzeltmesi ve silmesi, geç kasa raporu, kasadan çıkan, fotoğraf kaldırma, kapalı gün.
2. **Zayi ve ikram:** geç zayi / ikram, zayi silme. (Mal siparişi taslağı kartları 26 Ekim 2026'da mal siparişiyle
   birlikte kalktı; [MAL-SIPARISI.md](MAL-SIPARISI.md).)
3. **Karaoke:** açılışından 10 dakika sonra silinmesi istenen panel sayacı: sayacın saati, kimin açtığı, bugünkü
   durumu, istekten sonra ne değiştiği, isteyen ve neden ([KARAOKE.md](KARAOKE.md) › Sayacı silmek; denetim E-15).
4. **Fiyat önerileri** (yalnız yönetici; 3 Aralık 2026): sesli ve yazılı asistanın `fiyat_onerisi` aracıyla yazdığı
   öneriler, `#fiyat-onerileri`: ürün, bugünkü → önerilen fiyat, gerekçe, kimin adına. Fiyat buradan değişmez: "Ürünü aç"
   ürünün sayfasındaki fiyat akışına gider, "Okundu" öneriyi kapatır ([ASISTAN-SES.md](ASISTAN-SES.md) › Fiyat önerisi).
5. **Reçete önerileri:** değişiklik ve yeni ürün (eskisi gibi; önce / sonra farkı, maliyet etkisi, "Reçete: son
   kararlar").
6. **Son kararlar:** personel isteklerinin son 30 günü: tür, başlık, isteyen, karar veren, not, durum.

Tek şube seçiliyken (şube kapsamı C, 24 Kasım 2026; [SUBE.md](SUBE.md)) Kasa, Zayi ve ikram ve Karaoke bölümleri
yalnız o şubenin isteklerini gösterir (isteğin şubesi konudan, yükten ya da kaydından; şubesi bilinmeyen her yerde);
üstte "öbür şubelerde N istek daha onay bekliyor" ve "Tümünü göster" çıkar. Yöneticinin zili aynı kuralla sayar;
şubeye bağlı bildirim adresinin sabah e-postası da. "Tümü"de kart şubesini adıyla söyler. **Reçete önerileri** 27 Kasım
2026'dan beri (şube ayrımı, [SUBE.md](SUBE.md#şube-ayrımı-27-kasım-2026)) önerenin hesabının şubesine göre: Marina
seçiliyken Marina personelinin ve şubesiz hesapların (yönetici, şubesiz personel) önerileri; öbür şubenin önerileri üstteki
"öbür şubelerde N istek daha" sayısına girer. Bugün, zil ve Reçete defterinin rozetleri aynı kuralla sayar
(`proposerScopeWhere`). **Son kararlar** da seçili şubenin isteklerini gösterir; geç rapor kartının "Kasayı sayan"
seçeneği kartın kasasınınki (kasa formu gibi).

Kartların çapası `#istek-<id>` (reçete kartlarınınki `#oneri-<id>`); zil ve sabah e-postası doğrudan karta götürür.
Reddederken yazılan not personele görünür: **tutar yazmayın**. Onayla / Reddet parola sormaz (parola onayı yalnız hesap
işlemlerinde). Maliyet modeli istek başına bir kez kurulur (`loadModelOnce`).

**Şubenin para birimi (0.136.0).** Her kart isteğin şubesinin para biriminde yazar; "Tümü"de farklı para birimli
şubelerin kartları yan yana durur, tutarlar hiçbir yerde toplanmaz. Küsuratsız para biriminde (KES) küsuratlı tutar
istekte de, onayda da reddedilir. Onaylanan isteğin işlem geçmişi aynı para birimindedir. Karar bekleyen geç rapor ve kasadan
çıkan ekleme isteği varken şubenin ülkesi ve para birimi değişmez ([SUBE.md](SUBE.md)).

**Mağaza ve yurt dışı şubesi seçiliyken** yalnız o şubenin istekleri çizilir. Kafenin menüsüne ait bölümler (Karaoke,
Fiyat önerileri, Reçete önerileri) Reçete defteri'nin kapalı olduğu şubede yoktur. Son kararlar yalnız o şubeninkilerdir: kaydı silindiği için şubesi
bilinmeyen karar orada listelenmez (kafelerin listesinde ve "Tümü"de kalır). Reçete önerileri orada zilde, Bugün'de ve sayıda da görünmez. Bekleyen istek yoksa sayfa bunu şubenin dilinde söyler. Müdür yalnız kendi
mağazasının isteğini görür. Mağazanın sabah e-postasındaki "Onay bekleyenler" yalnız o mağazanın istekleridir: şubesi
bilinmeyen istek ve kafelerin "Tükendi" satırı girmez.

## Türler

| Tür (`kind`) | Ne | Konu (`subject`) | Süre | Plan |
|---|---|---|---|---|
| `kasa-duzeltme` | Kasa raporunu ertesi gün (kasa alanı ya da Sayan) ya da kilitlendikten sonra düzeltmek | `gun:<D>` | yok | §2.3 |
| `kasa-silme` | Kasa raporunu sildirmek | `gun:<D>` | yok | §2.3 |
| `kasa-gec` | Unutulan eski günün kasa raporu (14 gün; Z fotoğrafı ve Z no ile) | `gun:<D>` | yok | §2.6 |
| `kasa-cikan` | Kapanmış ya da eski güne kasadan çıkan; yöneticinin kategorisindeki satırı değiştirmek | `cikan:<id>`, `cikan-yeni:<anahtar>` | 14 gün | §2.7 |
| `foto-kaldir` | Yanlış Z / POS fotoğrafını rapordan kaldırtmak (okuma farkı olan ve raporun tek Z fotoğrafı hariç) | `foto:<id>` | yok | §2.7 |
| `kapali-gun` | Dün kafe kapalıydı | `gun:<D>` | yok | §2.9 |
| `zayi-gec` | 14 güne kadar geç zayi / ikram | `zayi-yeni:<anahtar>` | yok | §2.8 |
| `zayi-sil` | Başkasının ya da kilitli günün zayi kaydını sildirmek | `zayi:<id>` | yok | §2.8 |
| `karaoke-sil` | Panelden açılan karaoke sayacını, açılışından 10 dakika sonra sildirmek (ilk 10 dakikada personel kendisi siler) | `karaoke:<id>` | yok | denetim E-15 |
| `mal-taslak` | **Kaldırıldı (26 Ekim 2026).** Eskiden hızlı sayımdan sonra fiyatsız mal siparişi taslağı. Tür eski satırlar için enumda kalır (`RETIRED_REQUEST_KINDS`): yeni istek açılmaz, Onaylar, Bugün, zil, sabah e-postası ve Son kararlar okumaz, sabah işi bekleyen ya da onaylanmış eski taslağı "Süresi doldu" yapar ([MAL-SIPARISI.md](MAL-SIPARISI.md)) | `tedarikci:<anahtar>` | (sabah işi kapatır) | §2.4 |

Türe özel alanlar `payload` (istek) ve `result` (karar) içinde, her okumada zod ile çözülür. `title` tutarsız ve kişisel
veri taşımayan tek satırdır ("22 Ekim kasa düzeltmesi", "Latte M ×2 · 15 Eki"); zil, işlem geçmişi,
sabah e-postası ve Son kararlar bunu yazar.

## Durumlar

| Durum | Anlamı |
|---|---|
| `pending` · Onay bekliyor | Karar bekliyor; kayıt değişmedi |
| `approved` · Onaylandı | Yönetici onayladı, kayıt yöneticinin kendi yazım yolundan aynı denetimlerle değişti |
| `rejected` · Reddedildi | Kayıt değişmedi; not personele görünür |
| `withdrawn` · Geri çekildi | Personel geri çekti (ya da `db:reset`) |
| `superseded` · Kapandı | Başka bir yol aynı işi yaptı (rapor başka bir istekle düzeltildi, yönetici günü kendisi girdi, kayıt silindi); not nedenini söyler |
| `expired` · Süresi doldu | Süresi olan istek karara bağlanmadan doldu (sabah işi kapatır) |
| `done` · Tamamlandı | Onaylanan mal siparişi taslağı gönderildi (yalnız kaldırılan türün eski satırlarında) |
| `cancelled` · Geri alındı | Gönderilen taslak 10 dakika içinde geri alındı (yalnız kaldırılan türün eski satırlarında) |
| `revoked` · Kaldırıldı | Onaylı kapalı gün işareti kanıt gelince kalktı |

## Kurallar

- **Kayıt onaya kadar değişmez.** İstek ayrı tabloda (`staff_requests`) bekler. Onay, yöneticinin kendi yazım yolundan
  aynı denetimlerle geçer.
- **Kişi başına konu başına tek bekleyen istek:** aynı kişi aynı konuya yeniden gönderince bekleyen isteği güncellenir,
  sürümü (`version`) artar. İki personelin istekleri birbirini engellemez.
- **Çift dokunuş:** istemcinin ürettiği anahtar (`client_key`) ikinci istek açmaz, bekleyen isteği döner. İstek bu
  arada karara bağlandıysa ya da kapandıysa aynı anahtarla tekrar reddedilir ("Bu istek zaten karara bağlandı ya da
  kapandı; sayfayı yenileyin"): eski sayfa "Onaya gönderildi" demez, fotoğraf yeniden tutulmaz.
- **Yönetici yalnız gördüğü sürümü onaylar:** kart sürümü taşır; istek arada güncellendiyse "İstek siz bakarken
  değişti; yeniden bakın". Aynısı reçete önerileri için de geçerlidir (`recipe_change_requests.version`).
- **Kimse kendi isteğini onaylayamaz** (sonradan yönetici yapılan hesap da). Yönetici istek açmaz; doğrudan yapar.
- **Geri çekme koşulludur:** yalnız bekleyen ve kendi isteği; aynı anda verilen onayla yarışta tek sonuç kalır.
- **Fotoğraf tutma:** istek beklerken eklenen fotoğraflar (`photo_ids`) bağlanmaz ve silinmez; başka bir istek ya da
  kayıt aynı fotoğrafı alamaz ("Bu fotoğraf onay bekleyen bir istekte"). Geri çekme, ret, kapanma ve süre dolmasında
  fotoğraf bırakılır (7 gün sonra silinir; geç kasa raporunun reddinde 30 gün). Tutulan fotoğrafı kartta isteğe
  karar veren açar (yönetici; müdür yalnız şubesinin isteğininkini; [FOTOGRAF.md](FOTOGRAF.md) › Kim görür).
- **Sınırlar (kişi başına):** açık istek tür grubu başına 10 (kasa), 5 (geç kasa raporu), 20 (zayi), 5 (karaoke);
  iş günü başına 30 istek; konu başına iş günü başına 3 istek (geri çekilen ve reddedilen dahil). İş günü 05:00'te
  döner.
- **Silinenler'deki şubenin istekleri** (şube `requestBranches`'tan; [SUBE.md](SUBE.md) › Silme ve Silinenler):
  bekleyen istek Onaylar'da, yöneticinin zilinde, Bugün'ün Onaylar satırında, sabah e-postasında ve telefon
  bildiriminde görünmez; onay da ret de sunucuda reddedilir ("Bu isteğin şubesi Silinenler'de: karar vermek için önce
  şubeyi geri alın"). İstek değişmez, tuttuğu fotoğraf da tutulu kalır: şube geri alınınca yeniden görünür, kalıcı
  silinince istekle birlikte silinir. Karar şubenin satırını para kaydının kilidiyle tutar (önce şube satırı, sonra
  dönem): taşıma ile aynı anda verilen kararda ikisi sıralanır. Karaoke sayacının isteği şubenin değildir, gizlenmez.
- **Zil kimliği** (`bumped_at`) istek güncellenince en çok 10 dakikada bir yenilenir.
- **Süre:** kasadan çıkan isteği 14 güne kadar canlıdır; sabah işinin "Personel istekleri" adımı süresi geçen bekleyen
  istekleri ve kaldırılan türün (mal siparişi taslağı) bekleyen ya da onaylanmış eski satırlarını kapatır. Onaylanmış
  öteki istekler kayda geçmiştir; süreleri dolsa da onaylı kalır.
- **KVKK:** personel hiçbir yerde (ekran, sayfa verisi, eylem yanıtı, zil, push, e-posta) maliyet, alış fiyatı, fatura
  tutarı, maaş, kâr, marj, komisyon ya da karaoke parası görmez; personelin okuyucuları sabit sütunla yazılır ve
  kaynak testiyle sabitlenir (`tests/helpers/leak-scan.ts`).

## Bildirimler

- **Zil:** yöneticide **Onaylar** başlığında istek başına bir satır (`/panel/onaylar#istek-<id>`); personelde aynı
  başlığın adı **İsteklerim**: kendi isteklerinin ve reçete önerilerinin sonucu (onay ve ret ayrıca telefona: aşağıda
  İsteğin sonucu). Satırları alanların modülleri üretir
  (`src/server/bell/kasa.ts`, `src/server/bell/ops.ts`; [BILDIRIMLER.md](BILDIRIMLER.md)).
- **Bugün:** yöneticinin **Onaylar** satırı reçete önerilerini ve istekleri birlikte sayar: "1 kasa düzeltmesi · 2
  reçete değişikliği · 1 geç zayi / ikram · en eskisi 2 gündür"; karaoke sayacı silme isteği zayinin ardından
  ([BUGUN.md](BUGUN.md)).
- **Sabah e-postası:** "Onay bekleyenler" kutusu: "2 istek onay bekliyor", en eskisinin beklediği ve istek başına
  başlık ile isteyenin adı; karar verilene kadar her sabah.
- **Telefon bildirimi, yöneticiye ve müdüre yeni istek (push; Dalga 2, 25 Kasım 2026; müdür 27 Aralık 2026):** sahibin isteği "Onay istekleri
  yöneticinin telefonuna bildirim olarak gitsin". Personel yeni bir istek açınca bildirimi açık her yönetici cihazına
  ve isteğe karar verebilen müdürün cihazına kısa bildirim gider:
  "Onay isteği · Kasa düzeltmesi" / "Mehmet: 22 Ekim kasa düzeltmesi · Tuzla". Kim (isteyenin adı), ne (türü ve
  tutarsız başlığı) ve şube (yalnız birden çok şube açıkken); personelin yazdığı neden ve tutar yazılmaz. Dokununca
  Onaylar'daki karta iner (`/panel/onaylar#istek-<id>`; seçili şube başkaysa üstte "öbür şubelerde N istek daha").
  - **Yalnız bir kez:** istek ilk açıldığında. Aynı isteğin güncellemesi (sürüm artar), çift dokunuş (aynı istemci
    anahtarı) ve yeniden deneme yeniden göndermez; etiket `istek-<id>` olduğu için telefonda da tek bildirim kalır.
  - **Ne zaman:** işlem bittikten sonra, yanıttan sonra (`after`): personelin "Onaya gönderildi"si beklemez. Gönderim
    anında istek yeniden okunur; arada geri çekildiyse ya da karara bağlandıysa gitmez.
  - **Kime:** etkin yöneticiler ve isteğin şubesinin müdürü (isteyen hariç), bildirimi açık ve **Bu cihazda uyarılar › Onay
    bildirimleri** anahtarı açık cihazlarına (konu `approvals`; seçim aboneliğin yöneticide `approvals`, müdürde
    `manager_approvals` sütununda, ikisi de varsayılan açık; anahtar yönetici ve müdürde). Bildirimi açık cihazı olmayan yönetici zilde, Bugün'de ve sabah e-postasında görür.
  - **Müdüre yalnız karar verebileceği istek** (27 Aralık 2026; `istegiKararlayanMudurler`): kural kararın kendisinden
    okunur. Başka şubenin isteği, şubesi bilinmeyen istek (`reviewBranchRefusal`), karaoke sayacının silinmesi (kararı
    yöneticinin) ve yöneticinin kategorisindeki kasadan çıkan satır (maaş, avans; `adminCategoryOf`) müdüre gitmez. Şubesi
    kapalı müdür hiçbir bildirim almaz; şubesi Silinenler'de olan istek kimseye gitmez.
  - Sekme öndeyken sistem bildirimi yerine sekme kendisi gösterir ("Gör" düğmesiyle), zili tazeler ve Onaylar'ı yeniler
    (`alert-center.tsx`, `src/lib/live-poll.ts` › `refreshesScreen`).
  - Kod: metin `src/lib/staff-requests.ts` › `requestPushText`, gönderim `src/server/staff-requests/push.ts`
    (`pushNewRequest`; isteği açan her eylem çekirdeğin hemen ardından çağırır), test `tests/onay-bildirimi.test.ts`;
    veritabanında (yalnız hâlâ bekleyen istek, etkin yönetici varken) `tests/bildirim-gonderim-db.test.ts`; müdürün alıp almadığı,
    kararın kuralıyla karşılaştırılarak `tests/mudur-istek-bildirim-db.test.ts` (`MUDUR_ISTEK_TEST_DATABASE_URL`).
    Yeni bir istek yolu eklenince eylemi de `pushNewRequest` çağırır (test isteği açan çekirdeklerin listesini tutar).
  - Önceden (26 Ekim – 25 Kasım 2026) hiçbir istek push göndermiyordu; tek gönderen mal siparişi taslağıydı.
- **İşlem geçmişi:** eylem adları her türün kendi maddesinde; ayrıntıda nedenin yalnız ilk 200 karakteri. Genel geri
  çekme "Kasa düzeltmesi geri çekildi", "Geç zayi / ikram isteği geri çekildi" gibi türün adıyla yazılır.

### İsteğin sonucu

Personelin telefonu, 21 Aralık 2026. Sahibin isteği: "Personele isteğinin sonucu telefon bildirimiyle gitsin (onaylandı /
reddedildi)". Önceden personel sonucu yalnız paneli açıp zildeki **İsteklerim**'e bakınca öğreniyordu; reddedilen istek
(ör. geç rapor: Z fotoğrafı yeniden çekilmeli) ertesi güne kalıyordu. Yönetici ya da müdür isteği onaylayınca ya da
reddedince isteyen kişinin bildirimi açık cihazlarına kısa bildirim gider.

- **Metin:** başlık zilin İsteklerim satırının başlığıyla aynı: "22 Ekim kasa düzeltmeniz onaylandı", "14 Ekim kasa
  raporu reddedildi", "Geç kayıt reddedildi: 2× Latte M (15 Eki)", "Silme onaylandı: karaoke sayacı 24 Eki 21:00–23:00".
  Gövde kısa, sabit bir cümle: onayda ve notsuz rette zilin notsuz cümlesi ("Rapor güncellendi", "Rapor kaydedilmedi",
  "Yönetici not yazmadı"), notlu rette **"Nedeni panelde"**. Reddedilen kapalı gün bildiriminde gün personele kapandıysa
  gövde zildeki gibi raporun yolu ("Kafe açıktıysa raporu Z fotoğrafıyla geç rapor olarak girin; yönetici onaylar.").
- **Yazılmayanlar:** yöneticinin notu (serbest yazılır; tutar ya da kişi adı içerebilir, bildirim kilit ekranında
  görünür), tutar ve personelin yazdığı neden. Not zilde, İsteklerim'de ve ilgili ekranda okunur.
- **Dokununca** zilin satırının gittiği yere iner: kasada gün hâlâ personele açıksa (ya da geç rapor girilecekse) o güne
  (`/panel/kasa?gun=…`), değilse Kasa'nın altındaki İsteklerim'e; zayide gün geç kayıt penceresindeyse o güne
  (`/panel/zayi?gun=…`), değilse Zayi'ye; karaokede Karaoke ekranına. Etiket `istek-<id>-sonuc`: aynı isteğin sonucu
  telefonda tek kalır, yöneticiye giden `istek-<id>` bildirimiyle karışmaz.
- **Yalnız onay ve ret:** kapanan (başka bir yol aynı işi yaptı), süresi dolan, kaldırılan (onaylı kapalı gün işareti
  kalktı) ve geri çekilen istek bildirim göndermez; bunlar zilde kalır.
- **Kime:** yalnız isteği açan kişiye (kişiye özel, konu `decision`). Kararı veren kendisiyse, hesabı pasifse ya da
  silindiyse ve isteğin şubesi Silinenler'deyse gitmez. **Onay bildirimleri** anahtarına yalnız yöneticide bakılır: müdürün
  anahtarı ona gelen istekler içindir, kapalıyken de kendi isteğinin sonucunu alır; personelde anahtar yoktur. İkisinde de
  bildirimi açık her cihazına gider. Bildirimi açık cihazı olmayan personel sonucu zilde görür.
- **Hangi kararlar:** Onaylar'daki bütün karar düğmeleri (kasa düzeltmesi, kasa raporu silme, geç kasa raporu, kasadan
  çıkan, fotoğraf kaldırma, kapalı gün, geç zayi / ikram ve zayi silme, karaoke sayacı silme) ve yöneticinin günü Kasa'da
  doğrudan **Kafe kapalıydı** işaretlemesi (o günün bekleyen bildirimleri onaylanır). Asistan, Claude bağlantısı ve
  sesli asistan isteğe karar vermez (yalnız Onaylar'a yönlendirir).
- **Ne zaman:** karar işlemi bittikten ve yanıt gittikten sonra (`after`): yöneticinin "Onaylandı"sı beklemez, bildirim
  servisi düşse de karar etkilenmez. Gönderim anında istek yeniden okunur: arada kaldırıldıysa gitmez.
- Sekme öndeyken sistem bildirimi yerine sekme kendisi gösterir ("Gör" düğmesiyle) ve zili tazeler.
- Kod: metin `src/lib/istek-sonucu.ts` › `decisionPushText` (zilin işlevleri: `staffResultBell`, `staffWasteResult`,
  `staffKaraokeResult`; adresler `staffResultHref`, `staffWasteHref`, `STAFF_KARAOKE_HREF`), gönderim
  `src/server/staff-requests/push.ts` (`pushDecision`; karar veren her eylem çekirdeğin hemen ardından çağırır), test
  `tests/onay-bildirimi.test.ts` (karar yollarının listesi kilitli; metinde not ve tutar yok; zilin satırları aynı);
  veritabanında (yalnız isteyene, pasif hesaba ve başkasına gitmez, kapanan ve süresi dolan göndermez; personelin
  cihazında kapalı kalmış onay tercihi engellemez, yöneticininki geçerli)
  `tests/bildirim-gonderim-db.test.ts`. Yeni bir karar yolu eklenince eylemi de `pushDecision` çağırır.

## db:reset

`npm run db:reset` bekleyen istekleri geri çeker (not "Veritabanı sıfırlandı"), onaylanmış ama gönderilmemiş mal
siparişi taslağını süresi dolmuş sayar; tuttukları fotoğraflar 7 gün sonra silinir. İstekler kaydıyla kalır.

## Geliştirici notu

- Saf kurallar: `src/lib/staff-requests.ts` (türler, durumlar, etiketler, sınırlar, `reviewRefusal`, `nextBump`,
  `isExpired`, e-posta satırları).
- Çekirdek: `src/server/staff-requests/core.ts` (`server-only` ve `"use server"` değil; veritabanını ya da işlemi
  parametre alır): `createOrUpdateRequest` (kişinin danışma kilidi altında), `peekForReview` → `lockForReview` →
  `decide`, `withdrawOwn`, `supersede`, `assertNotHeld`, `releaseHeld`, `expireStaffRequests`; okuyucular
  `countPendingByKind`, `pendingRequests`, `recentDecisions`, `ownRequests` (ham yük yok). Kullanıcıya gösterilen
  hatalar `UserError` (`src/server/user-error.ts`).
- **Kilit sırası: önce konu, sonra istek.** İsteği açan ve güncelleyen yol konu nesnesini kilitleyip
  `createOrUpdateRequest`'e geçer: kasadan çıkan satırı, kasa raporu, günün danışma kilidi (`kasa-gec:<gün>`,
  `kapali-gun:<gün>`), zayi kaydı, karaoke oturumu. Doğrudan yazımlar da (satırı ya da
  kaydı silmek, günü doğrudan girmek ya da kapalı işaretlemek) konu nesnesini kilitleyip bekleyen istekleri öyle kapatır.
  Karar aynı sırayla: `peekForReview` kilitsiz okur, konu nesnesi kilitlenir, sonra `lockForReview(…, { peeked })`
  bütün denetimleri kilit altında yeniden yapar. Ters sıra, personelin güncellemesiyle aynı anda verilen onayı
  kilitlenmeye (40P01, "İşlem tamamlanamadı") düşürür. Yeni bir karar çekirdeği de bu sırayla yazılır; kaynak testi
  (`tests/onay-kuyrugu.test.ts`) her `lockForReview` çağrısında `peeked` ister, veritabanı testleri yarışı
  `tests/helpers/lock-race.ts` ile kurar (üçüncü bir bağlantı istek satırını tutar, iki yol sırayla beklemeye girer).
- Genel eylem: `src/server/actions/staff-requests.ts` → `withdrawStaffRequest` (tek export). İstek ve karar eylemleri
  her alanın kendi `"use server"` dosyasında; her biri kendi oturum ve rol denetimini yapar (`requireUser` /
  `requireAdmin`).
- Yeni tür: şemadaki enum ve `STAFF_REQUEST_KINDS` (metin sütunu: drizzle-kit migration üretmez), `KIND_LABEL`,
  `KIND_COUNT_LABEL`, `KIND_GROUP`, `WITHDRAW_LOG`, `STAFF_APPROVAL_KINDS` (personel Yardım'ı), Bugün'ün tür sırası
  (`src/app/panel/bugun/logic.ts`; `tests/bugun.test.ts` her canlı türü arar); Onaylar'da kartı, zilde satırı.
- Testler: `tests/onay-kuyrugu.test.ts` (saf kurallar ve kaynak denetimleri), `tests/onay-kuyrugu-db.test.ts`
  (`ONAY_TEST_DATABASE_URL`; tek bekleyen, istemci anahtarı, sürüm, kendini onaylama, geri çekme ile onay yarışı,
  sınırlar, supersede, fotoğraf tutma, süre dolması). Kilit sırası yarışları her alanın kendi veritabanı testinde
  ("kilit sırası: …"): kasadan çıkan ve fotoğraf kaldırma, kasa düzeltme ve silme, geç rapor (yöneticinin doğrudan
  girişi dahil), zayi silme, kapalı gün, karaoke sayacı silme (`tests/karaoke-istek-db.test.ts`). Kaldırılan tür: `tests/onay-kuyrugu-db.test.ts` › "kaldırılan tür" ve
  `tests/hizli-siparis-kaldirildi.test.ts`.
