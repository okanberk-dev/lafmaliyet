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
   Sunucuda çizilen parça (dosyasında `"use client"` yoksa ve bir sayfadan ulaşılıyorsa) kanca kullanamaz: dili `dil` olarak sayfadan
   alır (`tests/dil-kapsam.test.ts` yakalar).
3. Sayfanın içeriği `<DilKoku>` ile sarılır (Suspense'in içinde; mağaza ekranı `dil={…}` verir). Kökü olmayan yerde
   `useMetin` Türkçedir: çevrilmemiş sayfa olduğu gibi kalır.
4. Sayfanın adı `generateMetadata = () => sayfaBasligi((dil) => …)`, konsolda ikinci alan `"konsol"`.
5. Yol `tests/helpers/dil-cevrilen.mjs`'teki listeye eklenir, `npx tsx scripts/turkce-ascii.ts` koşulur.

**Ortak parçalar** (`src/components/ui`, tablolar, pencereler, grafikler): dilleri sayfanın değil isteğindir. `useKitMetni()` ve
`useKitBicimi()` kullanırlar; Türkçe bir sayfada duran "Kapat" düğmesi kabukla aynı dildedir.

**Çizim kuralları.** Sayfalar önceden çizilir ve kişiyi bilmez: dile bağlı metin yalnız istek anında çizilen bölümde
(Suspense'in içinde) durur, iskelette durmaz. `<html lang>` kökte `tr`'dir; betik ve `DilSaglayici` düzeltir. İstemci
geçişinde de değişir: büyük harf kuralı (`text-transform: uppercase`) `lang`'a bakar.

## Hata iletileri

Eylemin sonucunun biçimi değişmez (`{ ok: false, error }`); ileti sunucuda isteğin dilinde yazılır.

- Eylem dili `attempt`in (ya da `tutucuyla`nın) içinde, yetki kapısından sonra okur; oturumu okuyan rota `kapsamliRota` ile
  sarılır. Dil oturumdaki kişinindir, oturum kurulmuş tutucu ister ([ROLLER.md](ROLLER.md) › Şubelerle sınırlı yönetici).
- Yeni ileti: `throw new UserError(dilli(katalog, (m) => m.…))`. Hatanın `message`'ı Türkçesidir (günlük ve testler).
- Doğrulama: `zMetin(katalog, (m) => m.…)`, alan adı için `zText(dilli(katalog, (m) => m.ad), 80)`. Değeri Türkçe metnin
  kendisidir.
- Sabit olarak dolaşan eski metin yerinde durur; kataloğu `hatalariKaydet(katalog)` ile kaydedilir, `cozHata(metin, dil)`
  İngilizcesini bulur. `attempt` bunu kendisi yapar; `attempt` dışında ileti döndüren eylem `iletiCevir`, girişten önceki
  form `formIletisi` kullanır. Kayıtlı olmayan ileti Türkçe görünür.
- Çevrilmiş ekranın çağırdığı eylemin iletileri ekranla birlikte çevrilir: tamamı çevrilen eylem dosyası da
  `tests/helpers/dil-cevrilen.mjs` listesine girer (`push.ts`, `branch-view.ts`), bir bölümü çevrilenin iletileri kaydedilir
  (`canliHata`, `src/server/actions/canli-hata-metin.ts`).
- Metni dil alan işlev kuruyorsa ileti de iki dilde kurulur: `new UserError(ikiDilde((dil) => kapaliGunMetni(gun, dil)))`;
  tutar `bicim(dil)` ile yazılır. Ödeme, geri alma ve menü eylemlerinin retleri `src/lib/karar-hata-metin.ts`,
  kasanınkiler `src/lib/kasa-hata-metin.ts`.
- laffogato.net'in ve siteye yazan yolun iletileri kayıtta ve öteki ekranlarda Türkçe kalır; çevrilmiş ekran gösterirken
  `siteHatasi(metin, dil)` ile çevirir (`src/lib/site-menu/site-hata-metin.ts`).
- Bir Türkçe metnin iki ayrı İngilizcesi olamaz (geliştirmede hata verir).

## Sayılar

Çevrilmiş ekranda İngilizce gören kişi "1,250.50" görür ve öyle yazar. `useBicim()` / `bicim(dil)` yazımı ve okumayı birlikte verir. İki türlü
okunabilen yazım ("1,5") tahmin edilmez, kişiye sorulur (`belirsizMi`). Katalog işlevine biçimlenmiş sayı
(`num(n)`) giderse İngilizcenin tekili `String(n) === "1"` ile seçilir. Tarih iki dilde gün.ay.yıl; para biriminin işareti
değişmez. Sayı yazılan ekran çevrilirken kutusu gösterimle **aynı anda** okuma kuralına (`sayiOku`, `yuzdeOku`, `adetOku`)
geçer: Zayi'nin miktarı, Onaylar'da yeni ürünün satış fiyatı, Kasa raporu'nun tutarları, sayım, mal girişi ve kritik eşik kutuları geçti;
çevrilmemiş ekranın kutusu Türkçe yazımı okur. Çevrilmemiş form İngilizce bir bölümün içinde çizilecekse
`<DilSaglayici dil="tr" istek={istek}>` ile sarılır, tutarları da Türkçe yazılır: mağazanın Satışlar'ındaki ay bilgisi formu
(`MonthInfoForm`). Cihazda duran taslak yazıldığı dili taşır; başka dildeki formda o dilde okunur, formun dilinde yazılır
(`src/lib/dil/taslak-sayi.ts`). Dil form açıkken değişirse kutudaki yazım yazıldığı dilde okunur, yeni dilde yazılır
(`useYazimDili`, `src/components/dil/yazim-dili.ts`): sayı ve taslak değişmez.

Nokta ve ardından üç rakam ("1.250") Türkçede bin iki yüz ellidir, İngilizcede bir tam çeyrek. İngilizce kutuda tutar ve adet için iki
türlü okunur sayılır ve sorulur (`tutarOku`, `miktarOku`; "1,250" ya da "1250" sorulmaz). KG ve LT üç ondalık taşır: kabul edilir, kutunun
altında okunan miktar yazar ("= 1.25 KG"; `okunanMiktar`, `src/lib/dil/okunan-miktar.ts`): sayım satırı, listede olmayanlar, mal girişi ve
kritik eşik. Miktar okuyan yeni kutu da bunu yazar; testi arar.

Kayıttaki birim adı değişmez: miktarın birimi `miktarBirimi(num(n), birim, dil)` ile yazılır ("1 SLICE", "2 SLICES"), miktarsız yerde
`birimAdi(birim, dil)` çoğuldur; kayıttaki hazır neden (`adjustReasonText`) okuyanın dilinde gösterilir. Türk lirasına bağlı işlevler (`tl`, `money`) yalnız `src/lib/dil/bicim.ts`'te; ortak parçalar, para göstermeyen ve
her para birimine açık ekranlar `src/lib/dil/ortak-bicim.ts`'i kullanır ([PARA-BICIMI.md](PARA-BICIMI.md)). Dosyadan ya da
yapıştırmadan gelen sayı belgenin dilindedir, kişinin değil (`// dil-sabit: belge`).

## Saklanan metin

Veritabanında duran metin Türkçe kalır: zil, işlem geçmişi, e-posta ve WhatsApp aynı satırı okur. Sistemin yazdığı ekranda
okuyanın dilinde gösterilir, kişinin yazdığı (yöneticinin notu, kasada yazılan neden) çevrilmez.

- Personelin isteği (İsteklerim, Kapalı gün bildirimlerim): başlık tür ve günden kurulur, kapatan notun karşılığı katalogdadır
  (`src/lib/istek-gorunumu.ts`, `src/lib/istek-notu-metin.ts`). Yeni kapanma nedeni katalogla birlikte yazılır; testi arar.
- Değişkenli cümle (Z boşluğu, e-postanın neden gitmediği) kataloğun Türkçe işleviyle yazılır, değişkenleri aynı işlevin kalıbından geri
  okunur (`geriOku`, `src/lib/dil/geri-oku.ts`); kalıp elle yazılmaz.
- E-postanın neden gitmediği: `epostaNedeni` (`src/lib/staff-errors.ts`), metinleri `src/lib/eposta-gonderim-metin.ts`.
- Notsuz kapalı günün hazır adı: `kapaliGunAdi` (`src/lib/closed-days.ts`).
- AsilPOS'un otomatik raporunun notu: `staffAutoNote(not, rapor, dil)` (`src/lib/asilpos/otomatik-not.ts`).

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
| Teslim defteri | Handover log | Teslim | Handover |
| Devir (kasada kalan) | Carry-over | Dönemi mühürle | Lock the period |
| Stok sayımı | Stock count | Eldeki stok | Stock on hand |
| Mal girişi | Goods in | Tahmini stok | Estimated stock |
| Sürekli stok | Continuous stock | Kör sayım | Blind count |
| Hammadde | Ingredient | Sayım düzeltmesi | Count correction |
| Onaylar | Approvals | Onayla / Reddet | Approve / Reject |
| Zayi & ikram | Waste & comps | Siparişler | Orders |
| Genel bakış | Overview | Bugün | Today |
| Kasadan çıkan (tutar) | Cash out | Kasadan çıkanlar (kayıtlar) | Cash-outs |
| Gün sonu | End of day | Aylık harcamalar | Monthly spending |
| Ödenmez / ikram | No charge / comp | | |
| Kapalı gün (kafe açılmadı) | Closed day | Kapanmış gün (günün işlemi bitti) | Day already closed out |

Ekranın adı metinde menüdekiyle aynı yazılır. "unpaid" yalnız borçtur; ödenmez ve ikram için kullanılmaz.

## Testler

- `tests/dil-katalog.test.ts`: iki dilin anahtarları, işlevleri, yerleri aynı; İngilizcede Türkçe sözcük yok, sözlükteki
  terim ve ekran adı her katalogda aynı, sayısı 1 olan metin tekil.
- `tests/dil-kapsam.test.ts`: listedeki dosyada katalog dışında ekran metni yok. Bilerek sabit metin satırında ya da üstündeki
  satırda `// dil-sabit: <neden>` ister. İçe aktarılan Türkçe sabit (`BÜYÜK_HARF`) de metindir; kayıttaki değer
  katalog metniyle karşılaştırılmaz (durum dile göre değişmez), kayıttaki birim ve neden ekrana olduğu gibi yazılmaz
  (`birimAdi`, `boyKodu`, `qtyText`, `wasteReasonText`). Sunucu karta sözü değil türü gönderir (teslim alan `banka`
  ya da ad), sözü kart kendi dilinde seçer. Resmî ad da ("KDV") katalogdan gelir.
- `tests/dil-ileti.test.ts`: çevrilmiş ekranların çağırdığı eylemlerden ulaşılan her `UserError` iki dilde ya da kayıtlı;
  değişkenle gelen ileti testte kaynağıyla yazılır. `tests/dil-site-hatasi.test.ts`: sitenin bütün iletileri çevriliyor.
- `tests/dil-cozum*.test.ts`, `tests/dil-cerez.test.ts`, `tests/dil-hesap-db.test.ts`: sıra, kapılar, çerezler, seçim.
- `tests/dil-sabit-db.test.ts`: kimse dil seçmediyse kasaya giden yanıt bayt bayt aynı; kasayla sözleşme.
- Kaynağı metin olarak sınayan test, çevrilmiş dosyayı `turkceKaynak(yol)` ile okur (`tests/helpers/turkce-kaynak.ts`):
  katalogdaki Türkçe metin kullanıldığı yere geri yazılır, testin savı değişmez. Dil parametresi de alan dosyada
  `yalinKaynak(yol)`: dili taşıyan yazım da sadeleşir.
- `tests/dil-kasa-sayim.test.ts`: Kasa raporu ve Sayım'ın kurduğu cümleler ve okuduğu sayılar; dil verilmeyen çağrı eski
  Türkçesiyle aynı, İngilizcesinde Türkçe sözcük yok, eylemlerin iletileri kayıtlı.
- `tests/dil-form-acikken.test.ts`: dil form açıkken değişince sayı ve taslak aynı. `tests/dil-istek-gorunumu.test.ts`,
  `tests/dil-otomatik-not.test.ts`, `tests/dil-eposta-nedeni.test.ts`: saklanan metin okuyanın dilinde, Türkçesi birebir.
- `scripts/dil-kasa-e2e.ts`: İngilizce kişi kasa raporu ve sayım girer, dil form açıkken değişir; Kasa ve Sayım'ın ekranlarında
  Türkçe sözcük ve yatay taşma aranır.
- `tests/dil-bugun.test.ts`, `tests/dil-genel-bakis.test.ts`: Bugün, Onaylar, Zayi, Siparişler ve Genel bakış'ın kurduğu
  cümleler; dil verilmeyen çağrı eski Türkçesiyle aynı, İngilizcesinde Türkçe sözcük yok, tutar ve bağlantı aynı.
- `tests/dil-onay-formu.test.ts`, `tests/dil-ay-bilgisi-formu.test.ts`: formun gösterdiği tutar, kutusuna aynen yazılınca
  aynı sayı okunur; geç raporun kartında teslim alan ve Z no sırası kartın dilinde.
- `scripts/dil-onay-e2e.ts`: İngilizce müdür onaylar ve reddeder, beş ekranda Türkçe sözcük ve yatay taşma aranır.
- `scripts/dil-e2e.ts`: gerçek tarayıcıda iki dil. `scripts/dil-aynilik-e2e.ts`: önceki sürümle bu dal yan yana, dil
  seçmemiş kişide menünün her sayfası satır satır aynı. İkisi de CI işi değildir; ekran çeviren her PR'da koşulur.

## Hangi ekran İngilizce

İngilizcesi olmayan metin Türkçe görünür.

| Alan | Durum |
| --- | --- |
| Menü, arama, üst ve alt çubuk, zil penceresi, şube seçici, hata sayfaları, ortak parçalar | İki dilde |
| Giriş, iki adımlı, davet, parola, uygulama bağlama onayı, indirme sayfası | İki dilde |
| Hesabım, Hatırlatıcılarım | İki dilde |
| Bugün | İki dilde; içgörü satırları Türkçe, "Bugün mağazada" kartı şubenin ya da kişinin dilinde |
| Genel bakış | İki dilde (ay sonu rakamı ve dökümü dahil); ay sonu tahmini kartı ve İçgörüler Türkçe (sonraki dilim) |
| Onaylar, Zayi & ikram, Siparişler | İki dilde; isteğin kayıttaki başlığı, not ve adlar yazıldığı gibi. Geç raporun dökümü, fotoğrafları ve "Düzeltip onayla" formu da iki dilde |
| Yönetim konsolu: giriş, kabuk, menü | İki dilde; sayfaları Türkçe |
| Mağaza ekranları | Çoğu iki dilde (şubenin ya da kişinin dilinde); kalan Türkçe parçalar sırada |
| Kullanıcılar | Yalnız dil alanı eklendi; sayfa Türkçe |
| Yardım | Mağazanınki iki dilde (kişinin ya da şubenin dilinde); kafeninki Türkçe |
| Zildeki satırlar, e-posta, bildirim ve asistan | Türkçe |
| Kasa raporu (form, ay, Teslim defteri, AsilPOS ve eski kasa günleri, kapalı günler, istekler) | İki dilde; e-posta, WhatsApp metni ve kayıttaki notlar Türkçe |
| Stok sayımı, Tahmini stok, Mal girişi, Eldeki stok, Geçmiş dönem | İki dilde; işlem geçmişi ve indirilen dosya Türkçe |
| Öteki ekranlar | Türkçe |
