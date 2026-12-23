# Ekranın dili: kişiye bağlı, Türkçe ve İngilizce

Panelin ve Yönetim konsolunun dili kişinindir (0.140.0). Kişinin dili hesabında durur (`users.locale`: `tr`, `en` ya da
boş). Boş, "seçmedi" demektir: o kişide bugüne kadarki kural geçer ve hiçbir ekran, yanıt, e-posta ya da dosya değişmez.
Dil tarayıcıdan, ülkeden ya da para biriminden çıkarılmaz. Kasanın karşılığı AsilPOS `docs/10-DIL.md`; ikisinin arasındaki
köprü [ASILPOS.md](ASILPOS.md) › Kişi dilleri.

## Hangi dil geçer

| Nerede | Sıra |
| --- | --- |
| Panelin kabuğu, mağaza dışındaki ekranlar, eylemlerin iletileri, konsol | kişinin seçimi › şubesinden gelen dil (kapısı açıksa) › Türkçe |
| Mağaza ekranları | kişinin seçimi › seçili şubenin dili |
| Girişten önceki sayfalar (giriş, davet, konsol girişi, parola, indirme) | bağlantının taşıdığı dil (`?dil=`, davet) › bu cihazda düğmeyle seçilen › Türkçe |
| Kişiye giden e-posta, bildirim, zil | kişinin seçimi › şubesinden gelen dil (kapısı açıksa) › Türkçe (şablonlar henüz Türkçe) |

**Davet ve parola bağlantısı** kişinin ileti dilini taşır (`accessLink`, `iletiDiliOf`): İngilizceyse adresin sonunda `&dil=en`
vardır, kişi kendi cihazında parola sayfasını İngilizce açar; Türkçede adres değişmez.

**Şubesinden gelen dil** (`evDili`): şubesine kilitli müdür ve personelde şubesinin dili; şubelerle sınırlı yöneticide bütün
şubeleri İngilizceyse İngilizce, karışıksa yok. Kapıları (`EV_DILI_KAPILARI`, `src/lib/dil/index.ts`) bugün **kapalı**: dil
seçmemiş kimse yarı çevrilmiş panel görmez.

| Kapı | Kim | Açılma koşulu |
| --- | --- | --- |
| `ekran.sube` | İngilizce şubeye kilitli müdür ve personel | açabildikleri bütün ekranlar çevrilmiş |
| `ekran.kapsam` | bütün şubeleri İngilizce olan sınırlı yönetici | panelin tamamı çevrilmiş |
| `ileti` | ikisi birden | bütün e-posta ve bildirim şablonları çevrilmiş |

Şubenin dilinde kalanlar: fişler, müşterinin gördüğü ekranlar, QR menü. Hep Türkçe: muhasebeciye ve devlete giden dosyalar,
Paraşüt'e yazılan metin, uygulamanın telefondaki adı. Ürün, kişi, tedarikçi adı ve notlar girildiği gibi kalır, çevrilmez.

**Kaydedilen metin kişinin dilinde yazılmaz.** İşlemi yapanın dili yalnız kendi ekranını ve indirdiği dosyanın yazılarını
belirler. Panelin kendisinin ürettiği ve herkesin göreceği adlar (tedarikçi dökümünden gelen nitelik ve kategori adları, boş
şablonun nitelik sütunları) `subeDili(branches.locale)` ile, şubenin dilinde yazılır: aynı dosyayı kim yüklerse yüklesin
plan aynıdır.

## Nereden seçilir

- **Hesabım › Dil:** Türkçe, English, Varsayılan. Hemen kaydedilir, sayfa yenilenmez. Parola istemez, öteki oturumları
  kapatmaz, işlem geçmişine yazılmaz (`kisiDiliniKaydet`, `src/server/actions/dil.ts`).
- **Kullanıcılar:** yönetici başkasının dilini yeni kullanıcıda ve düzenlemede seçer. Alan yalnız değiştirildiyse gider
  (`saveUser`, `createUser` › `locale`); pencerenin "bu arada değişti" denetimine girmez.
- **Yönetim konsolu:** kişi menüsünde TR | EN; yönetici eklenirken dil alanı. Var olan müdür ya da personel yönetici
  yapılırken alan hesabın kendi diliyle başlar, yalnız değiştirilirse gider. Var olan yöneticinin dilini kendisi Hesabım'dan seçer.
- **İlk personel:** şube kurulurken kasanın ilk personeline dil seçilebilir ([ASILPOS.md](ASILPOS.md) › İlk personel).

## Ortak cihaz

Aynı tarayıcıyı sırayla kullananların dili birbirine geçmez. Kişinin dili hiçbir zaman çerezden okunmaz.

| Çerez (`src/lib/dil/cerez.ts`) | Ne | Kim okur |
| --- | --- | --- |
| `DIL_CEREZI` | Bu cihazın giriş sayfasının dili; yalnız TR \| EN düğmesi yazar | yalnız girişten önceki sayfalar |
| `OTURUM_DILI_CEREZI` | Oturumdaki kişinin dilinin aynası, yalnız İngilizceyken vardır; çıkışta ve oturum bitince silinir | yalnız `<html lang>`'ı boyamadan önce düzelten betik |
| `DIL_ONERI_CEREZI` | "Bu hesapta … kullanılsın mı?" sorusu, 10 dakika | girişten sonraki ilk sayfa |

Soru yalnız düğmeyi **bu girişte** kullanan ve hesabında dil seçili olmayan kişiye, seçtiği dil gördüğünden farklıysa bir
kez sorulur. Sonraki giriş soruyu siler. Giriş ve çıkış sayfayı yenilemez: düğmenin kullanıldığı bilgisi sekmede durur ve
oturumun kabuğu çizilince silinir (`src/components/dil/giris-secimi.ts`), aynı sekmede giren sonraki kişiye geçmez.

## Metin nasıl yazılır

1. Metin kataloğa yazılır: `katalog("ad", { tr: {…}, en: {…} })`, adı `metin.ts` ile biten dosyada. İki dilin anahtarları
   aynıdır (tip denetler). Sayılı ya da adlı metin işlevdir: `n: (n: number) => …`.
2. İstemcide `useMetin(k)`, sunucuda `k(await istekDili())`; mağaza ekranında `k(await magazaDili(sube))`.
3. Sayfanın içeriği `<DilKoku>` ile sarılır (Suspense'in içinde; mağaza ekranı `dil={…}` verir). Kökü olmayan yerde
   `useMetin` Türkçedir: çevrilmemiş sayfa olduğu gibi kalır.
4. Sayfanın adı `generateMetadata = () => sayfaBasligi((dil) => …)`, konsolda ikinci alan `"konsol"`.
5. Yol `tests/helpers/dil-cevrilen.mjs`'teki listeye eklenir, `npx tsx scripts/turkce-ascii.ts` koşulur.
6. Dili okuyup içeriği çizen sunucu bileşeni (`DilliSayfa`) `async` olur; yetki kapısı onun altında kalır.

**Ortak parçalar** (`src/components/ui`, tablolar, pencereler, grafikler): dilleri sayfanın değil isteğindir. `useKitMetni()` ve
`useKitBicimi()` kullanırlar; Türkçe bir sayfada duran "Kapat" düğmesi kabukla aynı dildedir.

**Çizim kuralları.** Sayfalar önceden çizilir ve kişiyi bilmez: dile bağlı metin yalnız istek anında çizilen bölümde
(Suspense'in içinde) durur, iskelette durmaz. `<html lang>` kökte `tr`'dir; betik ve `DilSaglayici` düzeltir. İstemci
geçişinde de değişir: büyük harf kuralı (`text-transform: uppercase`) `lang`'a bakar.

### Uzun yardım metni

Paragrafı, bağlantısı ve listesi olan yardım kataloğa sığmaz. Türkçesi yerinde durur, İngilizcesi yanındaki ayrı dosyadadır
(`src/app/panel/yardim/personel/ingilizce.tsx`); sayfa kişinin diline göre birini seçer. `tests/yardim-dil.test.ts` iki
dosyanın bölümlerini, sorularını, bağlantılarını ve role göre görünen parçalarını karşılaştırır: Türkçesine bölüm eklenince
İngilizcesi de yazılır. Ekran ve düğme adları menüdeki ve ekrandaki İngilizcesiyle aynıdır.

## Hata iletileri

Eylemin sonucunun biçimi değişmez (`{ ok: false, error }`); ileti sunucuda isteğin dilinde yazılır.

- Yeni ileti: `throw new UserError(dilli(katalog, (m) => m.…))`. Hatanın `message`'ı Türkçesidir (günlük ve testler).
- Doğrulama: `zMetin(katalog, (m) => m.…)`, alan adı için `zText(dilli(katalog, (m) => m.ad), 80)`. Değeri Türkçe metnin
  kendisidir.
- Sabit olarak dolaşan eski metin yerinde durur; kataloğu `hatalariKaydet(katalog)` ile kaydedilir, `cozHata(metin, dil)`
  İngilizcesini bulur. `attempt` bunu kendisi yapar; `attempt` dışında ileti döndüren eylem `iletiCevir`, girişten önceki
  form `formIletisi` kullanır. Kayıtlı olmayan ileti Türkçe görünür.
- Çevrilmiş ekranın çağırdığı eylemin iletileri ekranla birlikte çevrilir: tamamı çevrilen eylem dosyası da
  `tests/helpers/dil-cevrilen.mjs` listesine girer (`push.ts`, `branch-view.ts`), bir bölümü çevrilenin iletileri kaydedilir
  (`canliHata`, `src/server/actions/canli-hata-metin.ts`).
- Bir Türkçe metnin iki ayrı İngilizcesi olamaz (geliştirmede hata verir).

## Sayılar

Çevrilmiş ekranda İngilizce gören kişi "1,250.50" görür ve öyle yazar. `useBicim()` / `bicim(dil)` yazımı ve okumayı birlikte verir. İki türlü
okunabilen yazım ("1,5") tahmin edilmez, kişiye sorulur (`belirsizMi`). Tarih iki dilde gün.ay.yıl; para biriminin işareti
değişmez. Sayı yazılan ekran çevrilirken kutusu okuma kuralına (`sayiOku`, `yuzdeOku`, `adetOku`) gösterimle **aynı anda** geçer:
harcama, avans, maaş, ödeme, nakit planı ve kontrol listesinin sayı maddesi geçti; çevrilmemiş ekranın kutusu Türkçe yazımı okur.
`sayiOku` iki türlü okunan yazıda sayı değil `{ hata: "belirsiz" }` döndürür: hesaba girecek yerde `sayiYa(…)` ile sarılır. Türk lirasına bağlı işlevler (`tl`, `money`) yalnız `src/lib/dil/bicim.ts`'te; ortak parçalar, para göstermeyen ve
her para birimine açık ekranlar `src/lib/dil/ortak-bicim.ts`'i kullanır ([PARA-BICIMI.md](PARA-BICIMI.md)). Dosyadan ya da
yapıştırmadan gelen sayı belgenin dilindedir, kişinin değil (`// dil-sabit: belge`).

## Terimler

İngilizcesi İngiltere İngilizcesidir; başlıklar cümle düzeninde, kesme işareti kıvrık (’). Resmî ad ilk geçişinde aslıyla
yazılır: "VAT (KDV)". Sözlük ve korunan adlar `src/lib/dil/terimler.ts`.

| Türkçe | İngilizce | Türkçe | İngilizce |
| --- | --- | --- | --- |
| Kasa | Till | Şube | Branch |
| Yönetici | Admin | Asıl yönetici | Primary admin |
| Müdür | Manager | Personel | Staff |
| Kullanıcılar | Users | Hesabım | My account |
| İki adımlı doğrulama | 2-step verification | Yönetim konsolu | Management console |
| Kasa raporu | Cash report | Hatırlatıcılarım | My reminders |
| Kontrol listeleri | Checklists | Vardiya | Shifts |
| Ödemeler | Payments | Nakit planı | Cash plan |
| Maaşlar | Payroll | Personel avansları | Staff advances |
| Personel belgeleri | Staff documents | İşçilik / ciro | Labour / revenue |
| Sabit giderler | Fixed expenses | Muhtasar | Withholding return |

## Testler

- `tests/dil-katalog.test.ts`: iki dilin anahtarları, işlevleri, yerleri aynı; İngilizcede Türkçe sözcük yok.
- `tests/dil-kapsam.test.ts`: listedeki dosyada katalog dışında ekran metni yok. Bilerek sabit metin satırında ya da üstündeki
  satırda `// dil-sabit: <neden>` ister.
- `tests/dil-cozum*.test.ts`, `tests/dil-cerez.test.ts`, `tests/dil-hesap-db.test.ts`: sıra, kapılar, çerezler, seçim.
- `tests/dil-sabit-db.test.ts`: kimse dil seçmediyse kasaya giden yanıt bayt bayt aynı; kasayla sözleşme.
- Kaynağı metin olarak sınayan test, çevrilmiş dosyayı `turkceKaynak(yol)` ile okur (`tests/helpers/turkce-kaynak.ts`):
  katalogdaki Türkçe metin kullanıldığı yere geri yazılır, testin savı değişmez.
- `tests/dil-gunluk.test.ts`, `tests/yardim-dil.test.ts`: günlük ekranların kurduğu cümleler ve personelin Yardım'ı; dil
  verilmeyen çağrı eski Türkçesiyle aynı.
- `tests/helpers/yardim-sabit.ts`: kafenin Yardım'ının sabit kaydı, sayfayı saran Türkçe dil kökünü saymaz.
- `scripts/dil-gunluk-e2e.ts`: İngilizce personel kontrol listesini doldurur ve istek gönderir, yönetici sayaç, harcama, avans
  ve ödeme girer; günlük ekranlarda Türkçe sözcük ve yatay taşma aranır.
- `scripts/dil-e2e.ts`: gerçek tarayıcıda iki dil. `scripts/dil-aynilik-e2e.ts`: önceki sürümle bu dal yan yana, dil
  seçmemiş kişide menünün her sayfası satır satır aynı. İkisi de CI işi değildir; ekran çeviren her PR'da koşulur.

## Hangi ekran İngilizce

İngilizcesi olmayan metin Türkçe görünür.

| Alan | Durum |
| --- | --- |
| Menü, arama, üst ve alt çubuk, zil penceresi, şube seçici, hata sayfaları, ortak parçalar | İki dilde |
| Giriş, iki adımlı, davet, parola, uygulama bağlama onayı, indirme sayfası | İki dilde |
| Hesabım, Hatırlatıcılarım | İki dilde |
| Yönetim konsolu: giriş, kabuk, menü | İki dilde; sayfaları Türkçe |
| Mağaza ekranları | Çoğu iki dilde (şubenin ya da kişinin dilinde); kalan Türkçe parçalar sırada |
| Kullanıcılar | Yalnız dil alanı eklendi; sayfa Türkçe |
| Kontrol listeleri (doldurma, geçmiş, düzenleme), Vardiya | İki dilde; liste ve madde adları yazıldığı gibi, PDF'ler şubenin dilinde |
| Karaoke, Karaoke doluluğu | İki dilde; rezervasyondaki ad ve not yazıldığı gibi |
| Maaşlar, Personel belgeleri, Personel avansları, İşçilik / ciro | İki dilde; işe giriş belgeleri ve devlete verilen kâğıtlar Türkçe |
| Ödemeler, Nakit planı | İki dilde; hazır ödeme şablonunun adı ve notu ile paylaşılan ödeme listesi Türkçe, e-posta önizlemesi e-postanın dilinde (Türkçe) |
| Aylık harcamalar | İki dilde; kategori adları yazıldığı gibi |
| Özel günler | Kendi ekranı yok: adres Kasa raporu'nun kapalı günlerine gider |
| Personelin Yardım'ı | İki dilde (kafede ve mağazada) |
| Yardım | Mağazanınki iki dilde (kişinin ya da şubenin dilinde); kafeninki Türkçe |
| Zildeki satırlar, e-posta, bildirim ve asistan | Türkçe |
| Öteki ekranlar | Türkçe |

## Mağaza müdürünün ve personelinin yolları

Perakende şubesine kilitli müdürün ve personelin açabildiği yolların tamamı (rol: `canOpen`, şubenin tipi: `ekranTipteAcik`,
para birimi: `ekranParadaAcik`). Şubenin dilinin bütün panele geçmesi (`ekran.sube` kapısı) bu listenin tamamının çevrilmesini
ister. Bir yol eklenince `tests/dil-magaza-yollari.test.ts` kırılır: önce çevirisi ve bu satır, sonra kapı.

| Yol | Kim | Çevrildiği iş |
| --- | --- | --- |
| `/panel/hesap`, `/panel/hatirlaticilarim` | İkisi | `dil-altyapi` (#610) |
| `/panel/bugun` | İkisi | `dil-bugun` (#612) |
| `/panel/onaylar` | Müdür | `dil-bugun` (#612) |
| `/panel/kasa` | İkisi | `dil-kasa-sayim` (#613) |
| `/panel/kasa/teslim` | Müdür | `dil-kasa-sayim` (#613) |
| `/panel/kasa/fiyatlar` (yalnız Türk lirası şubesi) | İkisi | `dil-kasa-sayim` (#613) |
| `/panel/kontrol`, `/panel/kontrol/[id]`, `/panel/kontrol/gecmis` | İkisi | `dil-gunluk` (#615) |
| `/panel/vardiya` | İkisi | `dil-gunluk` (#615) |
| `/panel/yardim/personel` | İkisi | `dil-gunluk` (#615); mağazanın soruları #605 |
| `/panel/raporlar/iscilik` (yalnız Türk lirası şubesi) | Müdür | `dil-gunluk` (#615) |
| `/panel/magaza/urun-bul`, `/panel/magaza/sayim`, `/panel/magaza/mal-kabul`, `/panel/magaza/stok-cikisi`, `/panel/magaza/depo-transferi` (yeni, belge ve dosya sayfalarıyla) | İkisi | `dil-magaza` (#614) |
| `/panel/magaza/urunler` (ürün, yeni, içe aktarma), `/panel/magaza/stok`, `/panel/magaza/depolar` | Müdür | `dil-magaza` (#614) |

Dört dal birleşince listede Türkçe kalan yol yoktur. Kafeye özel ekranlar (Siparişler, Karaoke, Zayi & ikram, Reçete defteri,
Stok sayımı) mağazada kapalıdır; adresleri "Bu şubede kullanılmıyor" kartını gösterir.
