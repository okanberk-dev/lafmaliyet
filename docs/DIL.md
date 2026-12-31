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
| Kişiye giden e-posta, bildirim, zil | kişinin seçimi › şubesinden gelen dil (kapısı açık) › Türkçe |
| Hesabı olmayan adrese giden e-posta | yalnız bir şubeyi anlatıyorsa o şubenin dili › Türkçe |
| Panel asistanının penceresi, yanıtı ve onay kartı | panelin kabuğuyla aynı ([ASISTAN.md](ASISTAN.md) › Yanıtın dili); kartın içeriği hazırlandığı dilde kalır (aşağıda Onay kartları) |

**Davet ve parola bağlantısı** kişinin ileti dilini taşır (`accessLink`, `iletiDiliOf`): İngilizceyse adresin sonunda `&dil=en`
vardır, kişi kendi cihazında parola sayfasını İngilizce açar; Türkçede adres değişmez. Adresteki dil yalnız o sayfanındır:
cihaza yazılmaz, oradan geçilen giriş sayfası cihazın dilinde açılır.

**Şubesinden gelen dil** (`evDili`): şubesine kilitli müdür ve personelde şubesinin dili; şubelerle sınırlı yöneticide bütün
şubeleri İngilizceyse İngilizce, karışıksa yok. Kapıları `EV_DILI_KAPILARI`'dadır (`src/lib/dil/index.ts`). İletilerinki 0.148.0'dan,
şubesine kilitli müdür ve personelin ekranlarınınki 0.150.0'dan beri **açık**: İngilizce mağazanın dil seçmemiş ekibi panelin tamamını İngilizce
görür, Türkçe isteyen kişi Hesabım › Dil'den Türkçe'yi seçer (seçimi hep önde gelir), Varsayılan şubesinin diline döndürür. Dil
seçmemiş kimse yarı çevrilmiş ekran görmez: açabildiği bir ekran henüz çevrilmemiş şubede (`eksikSube`, `src/lib/dil/ev-ekranlari.ts`)
ve sınırlı yöneticide ekran kapısı kapalıdır. İletilerin kuralı ve gönderim [BILDIRIMLER.md](BILDIRIMLER.md) › Alıcının dili.

| Kapı | Kim | Açılma koşulu | Bugün |
| --- | --- | --- | --- |
| `ekran.sube` | İngilizce şubeye kilitli müdür ve personel (bütün mağazalar, yurt dışı kafesi) | açabildikleri bütün ekranlar çevrilmiş | açık (0.150.0) |
| `ekran.eksikSube` | İngilizce seçilmiş Türk lirası kafesinin müdürü ve personeli | Reçete defteri çevrilmiş; çevrilince listeden çıkar, şube `ekran.sube`'ye geçer | kapalı |
| `ekran.kapsam` | bütün şubeleri İngilizce olan sınırlı yönetici | panelin tamamı çevrilmiş | kapalı |
| `ileti` | hepsi | bütün e-posta ve bildirim şablonları çevrilmiş | açık |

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
| `OTURUM_DILI_CEREZI` | Oturumdaki kişinin dilinin aynası, yalnız İngilizceyken vardır; çıkışta ve oturum bitince silinir | boyamadan önce `<html lang>`'ı ve yükleme iskeletinin adını düzelten betik; içeriği okunamayan bildirimde `public/sw.js` |
| `MARKA_CEREZI` (`src/lib/marka-cerez.ts`) | Mağazaya bağlı hesabın işareti, dilin aynası gibi yazılır ve silinir (Panelin adı) | "Sayfa bulunamadı" ekranı |
| `DIL_ONERI_CEREZI` | "Bu hesapta … kullanılsın mı?" sorusu, 10 dakika | girişten sonraki ilk sayfa |

Ayna girişte yazılır: kişinin seçimi, yoksa şubesinin dili (`girisDilKisisi`, `src/server/auth/dal.ts`); Türkçe görende çerez oluşmaz.
Dil için ek sorgu açılmaz: parola adımı şubeyi zaten okur ve satırı verir, açık oturumu yenileyen işler (ad, parola, öbür oturumlar) oturumdaki
dili kullanır; yalnız iki adımlı kodla giriş şubeyi bir kez okur.

Soru yalnız düğmeyi **bu girişte** kullanan ve hesabında dil seçili olmayan kişiye, seçtiği dil gördüğünden farklıysa bir
kez sorulur: İngilizce mağazanın müdürü TR düğmesine basıp girdiyse Türkçe isteyip istemediği sorulur. Sonraki giriş soruyu siler. Giriş ve çıkış sayfayı yenilemez: düğmenin kullanıldığı bilgisi sekmede durur ve
oturumun kabuğu çizilince silinir (`src/components/dil/giris-secimi.ts`), aynı sekmede giren sonraki kişiye geçmez.

## Metin nasıl yazılır

1. Metin kataloğa yazılır: `katalog("ad", { tr: {…}, en: {…} })`, adı `metin.ts` ile biten dosyada. İki dilin anahtarları
   aynıdır (tip denetler). Sayılı ya da adlı metin işlevdir: `n: (n: number) => …`.
2. İstemcide `useMetin(k)`, sunucuda `k(await istekDili())`; mağaza ekranında `k(await magazaDili(sube))`.
   Sunucuda çizilen parça (dosyasında `"use client"` yoksa ve bir sayfadan ulaşılıyorsa) kanca kullanamaz: dili `dil` olarak sayfadan
   alır (`tests/dil-kapsam.test.ts` yakalar).
3. Sayfanın içeriği `<DilKoku>` ile sarılır (Suspense'in içinde; mağaza ekranı `dil={…}` ve anları şubenin saatiyle yazmak için `saatDilimi={…}` verir). Kökü olmayan yerde
   `useMetin` Türkçedir: çevrilmemiş sayfa olduğu gibi kalır.
4. Sayfanın adı `generateMetadata = () => sayfaBasligi((dil) => …)`, konsolda ikinci alan `"konsol"`.
5. Yol `tests/helpers/dil-cevrilen.mjs`'teki listeye eklenir, `npx tsx scripts/turkce-ascii.ts` koşulur.
6. Dili okuyup içeriği çizen sunucu bileşeni (`DilliSayfa`) `async` olur; yetki kapısı onun altında kalır.

**Ortak parçalar** (`src/components/ui`, tablolar, pencereler, grafikler): dilleri sayfanın değil isteğindir. `useKitMetni()` ve
`useKitBicimi()` kullanırlar; Türkçe bir sayfada duran "Kapat" düğmesi kabukla aynı dildedir.

**Çizim kuralları.** Sayfalar önceden çizilir ve kişiyi bilmez: dile bağlı metin yalnız istek anında çizilen bölümde
(Suspense'in içinde) durur, iskelette durmaz. Başlığı içerikten önce gösterecek sayfada dış iskelet yalnız `<PageSkeleton>`'dır;
içindeki async parça şubeyi ve dili okuyup başlığı çizer (Satışlar, Yardım). `tests/dil-iskelet.test.ts` mağazada açılan bütün
ekranların dış iskeletinde yazı arar. İskeletin tek sözü ekran okuyucuya söylenen adıdır:
`<Yukleniyor>` (`src/components/dil/yukleniyor.tsx`) sarar, elle "Yükleniyor" yazılmaz. `<html lang>` kökte `tr`'dir; betik ve `DilSaglayici` düzeltir. İstemci
geçişinde de değişir: büyük harf kuralı (`text-transform: uppercase`) `lang`'a bakar.

### Uzun yardım metni

Paragrafı, bağlantısı ve listesi olan yardım kataloğa sığmaz. Türkçesi yerinde durur, İngilizcesi yanındaki ayrı dosyadadır
(`src/app/panel/yardim/personel/ingilizce.tsx`); sayfa kişinin diline göre birini seçer. `tests/yardim-dil.test.ts` iki
dosyanın bölümlerini, sorularını, bağlantılarını ve role göre görünen parçalarını karşılaştırır: Türkçesine bölüm eklenince
İngilizcesi de yazılır. Ekran ve düğme adları menüdeki ve ekrandaki İngilizcesiyle aynıdır.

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
- Mağazanın retlerinin tamamı kataloglardadır (`magazaHata`, `src/lib/perakende/hata-metin.ts`). Eşleme tablosu
  (`hataTablosu`, `src/lib/dil/hata-kalip.ts`) kataloglardan kurulur, elle yazılmaz; içinde sayı ya da ad geçen ileti kalıbıyla
  bulunur. Mağaza ekranı Türkçe gelen reddi `useHataMetni()` ile, sunucu `magazaIngilizcesi` ile çevirir. `tests/magaza-hata.test.ts`
  mağaza dosyalarındaki her reddin İngilizcesini ister.
- Şemanın her sınırı ve tür denetimi iletisini söyler (`z.number({ message })`, `.min(…, { message })`): iletisiz sınırda
  zod'un teknik cümlesi çıkar. Mağaza ekranı İngilizce istekte de yalnız kayıtlı iletiyi gösterir (`ingilizceIletiMi`),
  tanımadığını genel cümleyle söyler.
- Metni dil alan işlev kuruyorsa ileti de iki dilde kurulur: `new UserError(ikiDilde((dil) => kapaliGunMetni(gun, dil)))`;
  tutar `bicim(dil)` ile yazılır. Ödeme, geri alma ve menü eylemlerinin retleri `src/lib/karar-hata-metin.ts`,
  kasanınkiler `src/lib/kasa-hata-metin.ts`.
- laffogato.net'in ve siteye yazan yolun iletileri kayıtta ve öteki ekranlarda Türkçe kalır; çevrilmiş ekran gösterirken
  `siteHatasi(metin, dil)` ile çevirir (`src/lib/site-menu/site-hata-metin.ts`).
- Bir Türkçe metnin iki ayrı İngilizcesi olamaz (geliştirmede hata verir).

## Onay kartları

Asistanın onay kartı hazırlayanın dilinde yazılır; **ne yazılacağı dile bakmaz**:

- Önizleme (`src/server/assistant-ops/preview.ts`) `ctx.dil`'i yalnız kartın sözlerinde kullanır (`onizlemeMetin`, `bicim(dil)`).
  `args`, `before`, kayıt seçimi, şube ve yetki dil almaz. Kayda geçecek vardiya hücresi gibi metinler dili açıkça `"tr"`
  verilerek kurulur.
- İngilizce kart kaydında `dil: "en"` durur, Türkçe kartta alan yoktur (kaydı eskisiyle aynı). `kartDili(card)` kartın sayılarını ve
  çift onayda yazılan tutarı okur; okuyanın dili değil. İngilizce kartta iki türlü okunan "1.250" tutmaz.
- Düğmeler, durum, sonuç ve retler basanın dilindedir. Kart başka dilde hazırlanmışsa bunu bir satırla söyler (`baskaDil`); içeriği
  çevrilmez, bir kez onaylanır. Planın Geri al sonucu da tek dildedir: elle geri alınan adımın yolu, kart başka dildeyse katalogdan
  basanın dilinde yazılır (`elleGeriYolu`, `src/lib/assistant/plan-card.ts`).
- Sorunun seçeneği hangi dilde sorulduysa o dilde de tanınır (`optionHits`, `src/server/assistant-ops/resolve.ts`): panelin dili arada
  değişse de yanıt aynı kaydı bulur. Kaydı ayıran bilgi (`detail`) bu yüzden dili parametreyle alır, kartın dilini okumaz.
- Modelin okuduğu metin her dilde Türkçedir: `ToolInputError` ve `QuestionError`ın iletisi, geçmişe giden "[Onay kartı: …]" satırı,
  sayfa bağlamı, fişin veri bloğu. Geçmişten açılan sohbette kartın satırı ekranda kişinin dilindedir ("[Approval card: …]"), modele
  giderken Türkçeye döner; netleştirme kuralları iki yazımı da kart sayar (`src/lib/assistant/kart-satiri.ts`). Kartın sayıları modele
  de kartın yazımıyla gider. Girdinin şemaya uymaması da modelin metnidir. Kişiye olduğu gibi gösterilebilen ret `KartReddi`'dir; kartı modelsiz açan yol (öneri
  şeridi, sesli belge) nedeni `kisiyeRet` ile alır (`src/lib/assistant/ask.ts`), modelin metnini İngilizce görene göstermez.
- Oturum kapanınca (401) sunucu kişinin dilini bilmez: pencere, sesli görüşme, belge ve fotoğraf yüklemesi kendi metnini gösterir.
- İşlem geçmişi ve saklanan sohbet yazıldığı gibi kalır.

## Sayılar

Çevrilmiş ekranda İngilizce gören kişi "1,250.50" görür ve öyle yazar. `useBicim()` / `bicim(dil)` yazımı ve okumayı birlikte verir. İki türlü
okunabilen yazım ("1,5") tahmin edilmez, kişiye sorulur (`belirsizMi`). Katalog işlevine biçimlenmiş sayı
(`num(n)`) giderse İngilizcenin tekili `String(n) === "1"` ile seçilir. Tarih iki dilde gün.ay.yıl; para biriminin işareti
değişmez. Sayı yazılan ekran çevrilirken kutusu gösterimle **aynı anda** okuma kuralına (`sayiOku`, `yuzdeOku`, `adetOku`)
geçer; para tutarı hep `tutarOku` ile okunur: Zayi'nin miktarı, Onaylar'da yeni ürünün satış fiyatı, Satışlar'daki ay bilgisi formu, Kasa raporu'nun tutarları, sayım,
mal girişi, kritik eşik, harcama, avans, maaş, ödeme, nakit planı, Gelir-gider'in hücreleri, senaryonun
tutarları, Tutarlılık'ın Alınan miktarı, sabit giderin ve yatırımın tutarı, resmi kira ve kontrol listesinin sayı maddesi geçti; mağaza ekranlarının kutuları kendi kuralını okur (`fiyatOku`, adet). Çevrilmemiş ekranın
kutusu Türkçe yazımı okur. `sayiOku` iki türlü okunan yazıda sayı değil `{ hata: "belirsiz" }` döndürür: hesaba girecek yerde
`sayiYa(…)` ile sarılır. Çevrilmemiş form İngilizce bir bölümün içinde çizilecekse `<DilSaglayici dil="tr" istek={istek}>`
ile sarılır, tutarları da Türkçe yazılır. Cihazda duran taslak yazıldığı dili taşır; başka dildeki formda o dilde okunur, formun dilinde yazılır
(`src/lib/dil/taslak-sayi.ts`). Dil form açıkken değişirse kutudaki yazım yazıldığı dilde okunur, yeni dilde yazılır
(`useYazimDili`, `src/components/dil/yazim-dili.ts`): sayı ve taslak değişmez. Ayarlar'da iki türlü okunan noktalı tutar ("1.250") boşalır
ve yeniden sorulur. Öbür kutularda yazılan kaybolmaz: İngilizcede iki türlü okunan yazım Türkçeye geçince soru işaretiyle kalır
("1.250?"), kutu hangisi olduğunu sorar, geri dönünce işaret kalkar (`sayisizYazim`). Ayarlar'da boşu da kaydedilen kutu
kayıtlı değere döner; yüzde ve virgüllü ondalık ("0,35") olduğu gibi kalır (`fields.ts` ›
`yazimiCevir`). Tutar, miktar ya da ölçüm kutusu olan her form bunu
çağırır; `tests/dil-form-acikken.test.ts` listede olmayan yeni kullanımı yakalar.

Nokta ve ardından üç rakam ("1.250") Türkçede bin iki yüz ellidir, İngilizcede bir tam çeyrek. İngilizce kutuda tutar ve adet için iki
türlü okunur sayılır ve sorulur (`tutarOku`, `miktarOku`; "1,250" ya da "1250" sorulmaz). Uyarıyı `belirsizSozu(yazım, dil)` seçer:
virgülle yazana ondalığın noktayla, noktayla yazana binliğin ayırıcısız yazılacağı söylenir. KG ve LT üç ondalık taşır: kabul edilir, kutunun
altında okunan miktar yazar ("= 1.25 KG"; `okunanMiktar`, `src/lib/dil/okunan-miktar.ts`): sayım satırı, listede olmayanlar, mal girişi,
kritik eşik ve zayi. Miktar okuyan yeni kutu da bunu yazar; testi arar.

Kayıttaki birim adı değişmez: miktarın birimi `miktarBirimi(num(n), birim, dil)` ile yazılır ("1 SLICE", "2 SLICES"), miktarsız yerde
`birimAdi(birim, dil)` çoğuldur; kayıttaki hazır neden (`adjustReasonText`) okuyanın dilinde gösterilir. Türk lirasına bağlı işlevler (`tl`, `money`) yalnız `src/lib/dil/bicim.ts`'te; ortak parçalar, para göstermeyen ve
her para birimine açık ekranlar `src/lib/dil/ortak-bicim.ts`'i kullanır ([PARA-BICIMI.md](PARA-BICIMI.md)). Dosyadan ya da
yapıştırmadan gelen sayı belgenin dilindedir, kişinin değil (`// dil-sabit: belge`).

## Saklanan metin

Veritabanında duran metin Türkçe kalır: zil, işlem geçmişi, e-posta ve WhatsApp aynı satırı okur. Gönderilen e-postanın konusu
da kayda hep Türkçesiyle yazılır: sonraki gönderim "sayıldı", "düzeltildi" kararını konudan okur. Sistemin yazdığı ekranda
okuyanın dilinde gösterilir, kişinin yazdığı (yöneticinin notu, kasada yazılan neden) çevrilmez.

- Personelin isteği (İsteklerim, Kapalı gün bildirimlerim): başlık tür ve günden kurulur, kapatan notun karşılığı katalogdadır
  (`src/lib/istek-gorunumu.ts`, `src/lib/istek-notu-metin.ts`). Yeni kapanma nedeni katalogla birlikte yazılır; testi arar. Onaylar › Son
  kararlar da öyle: başlık `istekBasliklari` (zayi ve karaokede kalemi yükten), not `istekNotuMetni`; yöneticinin yazdığı not olduğu gibi.
- Değişkenli cümle (Z boşluğu, e-postanın neden gitmediği) kataloğun Türkçe işleviyle yazılır, değişkenleri aynı işlevin kalıbından geri
  okunur (`geriOku`, `src/lib/dil/geri-oku.ts`); kalıp elle yazılmaz.
- E-postanın neden gitmediği: `epostaNedeni` (`src/lib/staff-errors.ts`), metinleri `src/lib/eposta-gonderim-metin.ts`.
- Notsuz kapalı günün hazır adı: `kapaliGunAdi` (`src/lib/closed-days.ts`).
- Panelin harcamaya yazdığı açıklama: `kayitliAciklama` (`src/lib/harcama-kayit-metin.ts`); düzeltme penceresinde de kişinin dilinde,
  kayda yine Türkçe döner (`saklananAciklama`). Harcamanın nereden geldiğini söyleyen not da öyle ("Kasadan · 21 Ekim Çarşamba", şirket
  kartı, faturasız alım): `kayitliNot`, `saklananNot`; günü `uzunGunOku` (`src/lib/uzun-gun.ts`) okur. Panelin sözü metnin neresindeyse
  çevrilir (`gomuluCevir`), kişinin önüne ve ardına yazdığı olduğu gibi kalır: İngilizce gören "…, taxi" eklese de kayıtta söz Türkçedir.
  Düzeltme kutusunda çevrilen her saklanan söz bu kurala uyar. Kontrol listesinin fotoğraf cümlesi de öyle: `maddeIpucu` (`src/lib/checklists.ts`).
- Panelin kendi açtığı dört harcama kategorisinin adı (göç 0011 ve 0090; "Nakit malzeme alımı", "Temizlik & sarf malzemesi" gibi):
  `kayitliKategori`, Gelir-gider'in satırında `kategoriSatiriEN` (`src/lib/harcama-kayit-metin.ts`); Aylık harcamalar, kasadan çıkan, Onaylar,
  Genel bakış, Analiz, Kasa'nın gün kartı, AsilPOS gününün şirket kartı, nakit planı, asistanın onay kartı ve fiş önizlemesi, yabancı
  şubenin dosyası. Asistanın sorusunda seçenek okuyanın dilindedir, yanıt iki adıyla da aynı kategoriyi bulur (`gosterilen`,
  `src/server/assistant-ops/resolve.ts`). Kayıttaki ad, ada bakan karşılaştırmalar ve kasaya giden liste Türkçe kalır; adı harfi
  harfine aynı olmayan kategori kişinindir, yazıldığı gibi görünür. Kategori penceresinde adı değiştirilmeden kaydedilen kategori kayıttaki
  adını korur (`saklananKategori`). Yeni açılan ya da adı değiştirilen kategori, var olanın ekranda okunan adını da alamaz; sabit gideri
  aylık girişe çevirmek de aynı adla ikincisini açmaz. Ret, kategoriyi okuyanın dilindeki adıyla anar. Göçle yeni kategori açılırsa adı buraya girer; `tests/dil-kayitli-kategori.test.ts` göç dosyalarını okur.
- laffogato.net'in Türkçe reddi (Karaoke › Elle ekle): İngilizce okuyana ret kodundan ve alanından panelin sözüyle söylenir
  (`deskMessageFor`, `src/lib/karaoke/desk.ts`).
- AsilPOS'un otomatik raporunun notu: `staffAutoNote(not, rapor, dil)`; yöneticinin gördüğü tam metin `otomatikNotDilinde(not, dil)`
  (`src/lib/asilpos/otomatik-not.ts`). Sondaki "Eksik: …" bölümünde yalnız sistemin bildiği boşluklar çevrilir
  (`gunSonuMetin.bosluk`); cihazın iletisi, kapanış notu ve tanınmayan söz yazıldığı gibi kalır.
- Kasanın gönderdiği açılış düzeltmesi ("Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak düzeltildi"): `acilisDuzeltmesiDilinde`
  (`src/lib/asilpos/acilis-duzeltmesi.ts`), gün görünümünde ve otomatik notta; tutar aynı, yazımı okuyanın dilinde. Yalnız ekranda çevrilir:
  e-postaya ve WhatsApp'a giden metin kasanın yazdığıdır (`MetinYeri`). Tanınmayan cümle yazıldığı gibi görünür.
- Kapalı ve özel günün işlem geçmişindeki ayrıntısı: `kapaliOlayAyrintisi` (`src/lib/kapali-olay.ts`); tanınmayan ayrıntı İngilizcede
  işlem geçmişine yönlendirir, Türkçesi gösterilmez. Günlük işin ve Paraşüt eşitlemesinin iletisi de öyle: `calismaIletisi`
  (`src/lib/calisma-iletisi.ts`).
- Onay bekleyen isteğin yükünden kurulan başlığı: `yukluBaslik` (`src/lib/istek-yuk-basligi.ts`).

## Panelin adı

Mağazaya ya da yurt dışı şubesine bağlı hesap panelde kafenin adını görmez. Kural e-postanınkidir ([BILDIRIMLER.md](BILDIRIMLER.md) ›
E-postanın markası; `src/lib/eposta-marka.ts`), ikinci bir kural yazılmaz: kabukta ve Hesabım'da `hesapMarkasiOf(şubeler, kişi)`,
kabuğun dışında `hesapMarkasi(userId)`. Seçili şubeye değil hesabın bağlı olduğu şubeye bakılır: yönetici mağaza seçiliyken de,
şubesiz personel ve kafe hesabı bugünkü adı görür. Yalnız mağazaları ya da yurt dışı şubelerini gören sınırlı yönetici
e-postadaki gibi panelin adını görür.

| Yer | Bağlı hesapta |
| --- | --- |
| Kenar çubuğunun başı | ilk satır şubenin adı, ikinci satır panelin adı ("Asil yönetim paneli" / "Asil admin panel") |
| Kapalı ekranın başlığı | kafeyi anan açıklama yok; mağazada başlık karttaki addır (Mağazanın sözü) |
| Ana sayfa bağlantısı, menüde olmayan adresin başlığı, kök hata sayfasının sekme adı | şubenin ya da panelin adı |
| Davet ve parola yenileme sayfası, iki adımlı kurulum | panelin adı; kafenin sitesine bağlantı yok |
| Kurtarma kodları dosyası, doğrulama uygulamasındaki ad | panelin adı |
| "Sayfa bulunamadı" ekranı | panelin işareti, kafenin menüsüne düğme yok; misafirde bugünkü sayfa |
| Asistanın, fatura, fiş ve ürün eşleştirme okumasının yapay zekâ istemi (seçili ya da kaydın şubesi) | kafenin adı ve şehri yok |
| Kasa açılışı ve kasayı serbest bırakma e-postası (kasanın şubesi) | panelin adı |
| Şubenin muhasebe paketi | panelin adı; işletme genelinin paketi aynı |
| Tedarikçi sayfasından kopyalanan ekstre, sayfa yalnız mağazanın kayıtlarını gösterirken | mağazanın fişteki adı |
| Vardiya planının ve kontrol listelerinin PDF'i | kafenin adı ve logosu yok |
| Yabancı para birimli şubenin dışa aktarma dosyası (sınırlı yönetici indirince) | panelin adı |

Metinleri `src/lib/marka-metin.ts`'te. "Sayfa bulunamadı" ekranı önceden çizilidir ve hesabı sunucuya sormaz: kabuk
mağaza hesabında bir işaret çerezi tutar (`src/lib/marka-cerez.ts`), çıkışta ve oturum bitince silinir; boyamadan önceki betik işareti ona göre
seçer, misafirin sayfası önbellekten gelmeye devam eder. Claude bağlantısının metinleri işletmenin adıyla kalır: bağlanabilen yalnız işletmenin
bütününü gören yöneticidir. Hesap bilinmeden çizilen yerler (giriş formu, tanınmayan bağlantı) hesabı izleyemez;
sekmenin ve telefona kurulan uygulamanın adı ve açıklaması herkeste panelin adıdır. İçeriği okunamayan bildirim de panelin adıyla gelir, oturumdaki kişinin dilinde; dil
okunamazsa başlık "AsilPOS"tur, metin yazılmaz. Kapsama yeni yer girerse testi `tests/hesap-markasi.test.ts`.

## Mağazanın sözü

Perakende şubede ekranın hiçbir yerinde kafeye özgü söz geçmez, İngilizcede de Türkçede de: karaoke, reçete, hammadde, zayi, bar, süt ve
benzeri (liste: `tests/helpers/kafe-sozu.ts`). Seçim dile değil şubenin iş türüne bakar: `kapsaminIsYeri` (`src/lib/branch-features.ts`),
sayfada `sayfaIsYeri` (`src/server/ekran-tipi.ts`).

| İş yeri | Ne zaman | Söz |
| --- | --- | --- |
| `kafe` | kafe seçili (yurt dışındaki de); "Tümü"de hiç mağaza görünmüyor | bugünkü metin, harfi harfine |
| `magaza` | perakende şube seçili; kişinin gördüğü bütün şubeler perakende | mağazanın metni |
| `karma` | "Tümü"de mağaza da görünüyor | örnekler iki işe de uyan sözle; sayfada duran kafe kaydını adıyla anan açıklama aynı |

- Metin kataloğunda kafeninkinin yanına `…Magaza` anahtarıyla girer (kapsamı içinde `magaza` öbeği: `canli-metin.ts`). İstemci bileşeni
  `useIsYeri()` ile seçer; değeri sayfa verir: `SayfaIsYeri`, veri başka kapsamla okunuyorsa aynı `kapsam` ile (Kasa'nın her kasası,
  vardiya planının ve kontrol listesinin şubesi). Onaylar'da her kasa kartı kendi şubesinin sözüyledir.
- Arama yalnız kaydı olan kategorileri gösterir: mağazada ekranlar. Kayıp önleme'nin kayıt kartı mağazada "İkram ve hasarlı ürün"dür, kayıt
  yoksa çizilmez.
- Yabancı para birimli mağazanın notları ve İngilizce çalışma kitabı `kdvHaricNotu` ve `yabanciKayitNotu`'nun `magaza` değişkeniyle yazılır.
  Türkçe kitap, asistanın ve Claude bağlantısının cevapları eski metniyle kalır.
- Mağazada kapalı ekranın başlığı kartındaki addır, kartın dilinde; sayfanın kendi açıklaması ve düğmeleri çizilmez (`KapaliEkran`,
  `EkranBasligi`; `src/components/panel/tip-kapisi.tsx`). Ekranın adı `ekranAdi`'nden gelir.
- Kullanıcılar'ın Roller kartı mağaza seçiliyken o mağazanın açabildiği ekranları anlatır (`src/lib/rol-yetki-metin.ts`). Hangi ekranın
  açık olduğu menünün kuralından okunur (`screenFeatureOn`: şubenin tipi, ülkesi ve para birimi), ayrı bir liste yoktur: hiçbir ekranı
  açık olmayan satır düşer, birkaç ekranı anlatan satır (`parca`) yalnız açık olanları anar. Yurt dışındaki mağazanın tablosunda bu yüzden
  Ödemeler, Vergi, Paraşüt ve İşçilik / ciro yoktur. Sayım ve mal kabul, stok onayı, ürünler satırları mağazanındır. Kafede ve "Tümü"de tablo
  `ROLE_PERMISSIONS`'ın kendisidir, harfi harfine; "Tümü" bütün şubelerin işini anlatır. Tablo yetki vermez: mağaza satırının hücresi
  `can`'dan, ortak satırınki `ROLE_PERMISSIONS`'tan gelir (`tests/dil-kullanici-sube.test.ts`).
- Kullanıcı ekle ve düzenle pencerelerindeki rol açıklaması seçili şubeyi değil, kişinin formda seçilen şubesini izler ve seçim değişince
  değişir: mağazada mağazanın işini, kafede ve şube seçilmemişken kafelerinkini anlatır.
- Yeni sayfa `tests/magaza-sozu-db.test.ts`'in listesine eklenir: mağaza seçiliyken iki dilde çizilir, yer tutucu ve açıklama balonları dahil
  kafe sözü aranır.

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
| Teslim defteri | Handover log | Teslim | Handover |
| Devir (kasada kalan) | Carry-over | Dönemi mühürle | Lock the period |
| Stok sayımı | Stock count | Eldeki stok | Stock on hand |
| Mal girişi | Goods in | Tahmini stok | Estimated stock |
| Sürekli stok | Continuous stock | Kör sayım | Blind count |
| Hammadde | Ingredient | Sayım düzeltmesi | Count correction |
| Sayım (mağaza) | Stock count | Mal kabul | Goods receipt |
| Stok çıkışı | Stock removal | Depo transferi | Stock transfer |
| Ürün bul | Find product | Kaçak raporu | Leakage report |
| Etiketler | Labels | Etiket bas | Print labels |
| Onaylar | Approvals | Onayla / Reddet | Approve / Reject |
| Zayi & ikram | Waste & comps | Siparişler | Orders |
| Genel bakış | Overview | Bugün | Today |
| Tümü (şube seçicide) | All branches | | |
| Kasadan çıkan (tutar) | Cash out | Kasadan çıkanlar (kayıtlar) | Cash-outs |
| Gün sonu | End of day | Aylık harcamalar | Monthly spending |
| Ödenmez / ikram | No charge / comp | | |
| Kapalı gün (kafe açılmadı) | Closed day | Kapanmış gün (günün işlemi bitti) | Day already closed out |
| Geçiş günü | Switch-over day | Deneme günü | Trial day |
| Silinenler | Deleted branches | Kalıcı silmek | To delete for good |
| Eski kasa | Old till | Uzaktan anahtarı | Remote key |

Bir ekranın tek adı vardır: menüde, sayfanın başlığında, sekmede ve Yardım'da aynı yazılır (`tests/dil-kabuk.test.ts`).
Sayılan ad sayıya uyar ("1 row", "2 rows"); biçimli sayı alan katalogda `cogul`, yer tutuculu metinde `{sayi|tekil|çoğul}`.
Şube seçicinin "Tümü"sü cümlede de seçicideki adıyla "All branches" yazılır; tek başına "All" yalnız süzgeç ve sütun başlığıdır.
"unpaid" yalnız borçtur; ödenmez ve ikram için kullanılmaz.

## Ay sonu tahmini, İçgörüler ve Kıyas

Hesap dile bakmaz: hangi notun çıktığı, sırası, önemi, tutarı, bağlantısı ve rengi iki dilde aynıdır; dil yalnız cümleyi kuran
işlevlere son parametre olarak girer (`aySonuHeader`, `aySonuBlocks`, `aySonuNotes`, `subeIcgoruleri`, `kiyasEtiketi`). Dil vermeyen
çağıran bugünkü Türkçesini alır: indirilen aylık dosya, asistanın ve Claude bağlantısının ay özeti.

- Kıyas satırının kayıttaki adı (`KiyasRow.label`) Türkçedir ve karar onunla verilir; ekrana `kiyasEtiketi(ad, dil)` ile yazılır.
- Mal maliyetinin açıklamasını hesap motoru Türkçe kurar; kart onu `malMaliyetiAciklamasi(metin, dil)` ile okuyanın dilinde yeniden
  kurar. Tanınmayan cümle İngilizce okuyana gösterilmez.
- İçgörülerin günlük özetini yapay zekâ yazar ve özet saklanır: her dilin özeti kendi notlarından, kendi istemiyle yazılır ve kapsamın
  o dildeki kaydında durur (`ozetKapsami`). Bir dilin özeti öbür dildeki kişiye gösterilmez; o dilde özet yoksa kart özetsiz çizilir.
  Günlük ve aylık sınır iki dilin toplamınadır.

## Gelir-gider ve Raporlar

- Hesap motoru (`src/lib/calc/engine`) dilden bağımsızdır: satır adını, ipucunu, hücrenin açıklamasını ve uyarısını Türkçe kurar. Aynı
  sözler indirilen dosyaya, asistanın ve Claude bağlantısının yanıtına gider; orada Türkçe kalır.
- Ekran motorun sözünü okuyanın dilinde yeniden kurar (`pnlSatirAdiEN`, `pnlSatirIpucu`, `pnlSatirAlti`, `pnlHucresi`;
  `pnl-motor-ceviri.ts`): cümlenin değişkenleri kataloğun Türkçe kalıbından okunur (`geri-oku.ts`), rakamlar motorun yazdıklarıdır.
  Tanınmayan ipucu İngilizce okuyana yazılmaz, tanınmayan uyarının yerine "Check this amount." çıkar. Motora yeni cümle eklenince
  kalıbı `pnl-motor-metin.ts`'e, çevirisi bu dosyaya girer; `tests/dil-gelir-gider-motor.test.ts` tanınmayanı yakalar.
- Kuralların retleri (`gelirGiderKural`) iki dilde kaydedilir. Online satışın saklanan hatası Türkçedir, okurken çevrilir
  (`siteSatisHatasi`): kayıt 300 karakterdir, sınırda yarım kalan son cümle de çevrilir ya da "…" olur. İşlem geçmişi Türkçe.
- Kişinin yazdığı ad (sabit gider, harcama kategorisi, tedarikçi, ay notu) iki dilde yazıldığı gibi; panelin açtığı kategoriler okuyanın dilinde
  (Saklanan metin).
- Mağazanın Kaçak raporu mağaza ekranlarının dilindedir (`magazaDili`); kafeninki ve öteki raporlar kişinin dilinde.

## Analiz & senaryo ve Tutarlılık

- Sınıf, eşik, önem ve hesap (`src/lib/calc/insights.ts`, `severity.ts`) dile bakmaz; dil son parametredir ve vermeyen çağıran Türkçe alır.
  Claude bağlantısına giden sınıf adları `MENU_CLASS_INFO` ile Türkçe, ekrana gidenler `menuClassInfo(dil)` ile okuyanın dilinde.
- Tutarlılık'ın şube notunu (`branchPurchaseNote`) indirilen dosya da yazar: orada dil verilmez, Türkçedir. Alımın kayıttaki hazır notu
  (`src/lib/purchase-notes.ts`) Türkçe saklanır, ekranda okuyanın dilinde gösterilir; elle yazılan not yazıldığı gibi.
- Yeni bulgunun hazır bölümü de böyledir (`bulgu-bolumu.ts`): kimin eklediğine bakmadan "Genel" saklanır, ekranda "General" görünür.
- Eşit tutarlı sabit gider kalemleri iki dilde aynı sıradadır: çevrilen ad, dökümde Türkçesinin sırasını taşır (`sortLabel`, `src/lib/breakdown.ts`).
- "Alınan" kutusu (`alinan-kutusu.ts`) üç ondalık taşır; iki türlü okunan miktar kaydedilmez, nedeni söylenir. Dokunulmamış kutu dil
  değişince kayıtlı miktarı yeni dilde yazar.
- Kasanın adı cümlede `kasaCumlede(kasa, dil)` ile geçer ("eski kasa", "the old till").

## İndirilen dosyalar

- Yabancı şubenin dışa aktarım dosyası (`src/app/api/export/yabanci-kitap.ts`) indirenin dilindedir: sekme adları, başlıklar, bölüm ve
  dönem adları, notlar, tarih ve ay. Rakam, toplam, sıra, formül, biçim ve dosyanın adı iki dilde aynıdır; şube, kategori, gider adı ve
  kişinin yazdığı not yazıldığı gibi. Sekme adları ekranlarınkiyle aynıdır. Metinleri `yabanci-kitap-metin.ts` ile `yabanci-ay-metin.ts`.
- Mağazanın İngilizce kitabı mağazada doğru olanı söyler (Mağazanın sözü). Kitabı yazanın adı (dosyanın özelliği) da kitabın dilindedir.
- Vardiya planı, kontrol listelerinin aylık belgesi ve personel belgesinin dosya adı belgenin dilindedir (`shift-plan-…`, `checklists-…`,
  `staff_…`); Türkçe ad harfi harfine eskisi.
- Aynı kurucuları kullanan asistan ve Claude bağlantısı dil vermez, yanıtı Türkçe kalır.
- Muhasebeciye giden dosyalar (yabancı şubenin aylık dosyası, muhasebe paketi) ve Türk lirası şubesinin dışa aktarımı her dilde aynıdır.
- Dosya uçlarının açıklamaları (yetki, tek şube, ay, para birimi, hazırlanamadı) isteğin dilinde: `ciktiHata`
  (`src/lib/cikti-hata-metin.ts`). Kapalı çıktının nedeni `yabanciKapsamKapali(…, dil)`; İngilizce söylenen çıktının adı `CIKTI_ADI_EN`'e yazılır.

## Sabit giderler ve yatırımlar

- Bölüm, dönem, KDV oranı, ev sahibi türü ve stopaj profili kayıtta anahtarıyla durur; ekran adını anahtardan yazar (`giderMetin`,
  bölüm için `pnlSabitMetin`, grup için `giderGrubuMetin`). `src/lib/constants.ts` ve `src/lib/bordro/stopaj.ts`'teki Türkçe adlar
  indirilen dosyaların, muhasebe paketinin, işlem geçmişinin ve Claude bağlantısının sözüdür: iki yerin Türkçesi testle eş tutulur.
- Kalemin ve yatırımın adı, notu ve elle yazılmış dönemi ("yaz 2025") yazıldığı gibi. Arama, dönemi ve personel satırını okuyanın
  dilindeki adıyla bulur.
- Resmî adlar ilk geçişte aslıyla: açıklamada "VAT (KDV)", özette "social security (SGK)", pencerede "withholding tax (stopaj)" ve
  "withholding return (Muhtasar)". Hangi alanın ilk olduğu ev sahibine göre değişir (katalogda `ilk`).
- İngilizce sözler tablonun ve kartın enine sığar: telefondaki süzgeç ve bölüm başlığı kısa adı yazar ("General"; tabloda ve ekran
  okuyucuda tam ad), durum hapında kısa ay ("Until Dec 2026"), stopaj satırı iki satır (`whitespace-pre`). Hap ile düğmeler dar
  telefonda yan yana sığmazsa düğmeler alt satıra iner (Maaşlar'ın kartında da).
- Kaydın içeriği dile bakmaz: aynı tutar "1.250,50" ya da "1,250.50" yazılınca eyleme giden kayıt aynıdır.
- `investmentBranchLabel` ve `yabanciKayitNotu` dil verilmeyince Türkçedir (indirilen dosyalar vermez).

## Testler

- `tests/dil-katalog.test.ts`: iki dilin anahtarları, işlevleri, yerleri aynı; İngilizcede Türkçe sözcük yok, sözlükteki
  terim ve ekran adı her katalogda aynı, sayısı 1 olan metin tekil.
- `tests/dil-kapsam.test.ts`: listedeki dosyada katalog dışında ekran metni yok. Bilerek sabit metin satırında ya da üstündeki
  satırda `// dil-sabit: <neden>` ister; bütünüyle modelin okuduğu tanımın yorumunda `dil-sabit-blok: <neden>`. Asistanın önizlemesinde
  modele dönen metin (`ToolInputError`, `NO_CHANGE`, `pickByName`'in ipucu) atlanır. İçe aktarılan Türkçe sabit (`BÜYÜK_HARF`) de metindir; kayıttaki değer
  katalog metniyle karşılaştırılmaz (durum dile göre değişmez), kayıttaki birim ve neden ekrana olduğu gibi yazılmaz
  (`birimAdi`, `boyKodu`, `qtyText`, `wasteReasonText`). Sunucu karta sözü değil türü gönderir (teslim alan `banka`
  ya da ad), sözü kart kendi dilinde seçer. Resmî ad da ("KDV") katalogdan gelir.
- `tests/dil-ileti.test.ts`: çevrilmiş ekranların çağırdığı eylemlerden ulaşılan her `UserError` iki dilde ya da kayıtlı;
  değişkenle gelen ileti testte kaynağıyla yazılır. `tests/dil-site-hatasi.test.ts`: sitenin bütün iletileri çevriliyor.
- `tests/dil-cozum*.test.ts`, `tests/dil-cerez.test.ts`, `tests/dil-hesap-db.test.ts`: sıra, kapılar, çerezler, seçim.
- `tests/dil-magaza-yollari.test.ts`: şubenin ekran kapısının ön koşulu; her ülke ve iş türünde müdürün ve personelin açabildiği
  çevrilmemiş yolu adıyla yazar.
- `tests/dil-sabit-db.test.ts`: kimse dil seçmediyse kasaya giden yanıt bayt bayt aynı; kasayla sözleşme.
- `tests/dil-ileti-hesap.test.ts`, `-kasa`, `-ozet`, `-haftalik`, `-personel`: her iletinin iki dilde kurulmuş örneği; Türkçesi eskisiyle aynı,
  İngilizcesinde konu, ön izleme, gövde, düğme ve düz metin aynı dilde. `tests/dil-ileti-db.test.ts`, `tests/dil-ileti-zil-db.test.ts`:
  gerçek gönderim yolu ve zil; dil yüzünden kimseye iki kez gitmez, kimse atlanmaz. `tests/dil-asistan.test.ts`: asistanın istemi.
- `tests/dil-asistan-kart-db.test.ts`: 21 kart (ödeme, hatırlatıcı ve kasadan alım kartları `tests/asistan-odeme-kartlari-db.test.ts`) iki dilde hazırlanır; kayda giden, sayılar, uyarı sayısı ve bayraklar aynı, bir
  dilde hazırlanan kart öteki dilde bir kez onaylanır. `tests/dil-asistan-pencere.test.ts`: öneriler, geçmiş, sesle yazma, kartın düğmeleri.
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
- `tests/dil-ay-sonu-icgoru.test.ts`: ay sonu tahmini, İçgörüler ve Kıyas iki dilde aynı satır, sıra, sayı, renk ve bağlantıyla
  çizilir; hesap motorunun mal maliyeti cümleleri tanınır, günlük özetin kaydı dile göre ayrıdır.
- `tests/dil-raporlar.test.ts`, `tests/dil-gelir-gider.test.ts`, `tests/dil-gelir-gider-motor.test.ts`: raporlar, Gelir-gider'in tablosu, telefon
  görünümü, dökümleri ve hücre formu iki dilde aynı tutar, sıra, bağlantı ve kararla; İngilizcesinde Türkçe sözcük yok.
  `eksikDegerler` (`tests/helpers/dil-deger.ts`) katalog cümlesinin bir dilde düşürdüğü değeri bulur.
- `tests/dil-analiz.test.ts`, `tests/dil-tutarlilik.test.ts`: menü mühendisliği, senaryo, Tutarlılık'ın tablosu, bulguları ve dökümleri iki
  dilde aynı tutar, sıra, renk ve bağlantıyla; tutar ve miktar kutuları; Claude'a ve indirilen dosyaya giden söz Türkçe.
- `tests/dil-magaza-kalan.test.ts`, `tests/dil-magaza-kalan-db.test.ts`: yabancı şubenin dosyası iki dilde hücre hücre aynı rakam ve formül,
  açılış düzeltmesi, harcama notu, uçların açıklamaları; Türkçesi `tests/fixtures/para-altin/dil-magaza` ile bayt bayt aynı. İki dilde aynı
  yazan hücre yalnız kişinin yazdığı ad ya da not olabilir.
- `tests/is-yeri.test.ts`, `tests/magaza-sozu-db.test.ts`: mağaza seçiliyken açık sayfalarda iki dilde kafe sözü yok, kapalı sayfanın başlığı
  kartıyla aynı; kafede metin bugünkü. Stoğu açık mağazada belge ekranları, "Onaylamadan önce bakın", Bugün, zil ve sabah e-postası iki
  dilde taranır; sayım onayının bütün durumları `tests/sayim-onay-uyarilari-db.test.ts` ile `tests/sayilmayan-satir-db.test.ts`'in
  her çiziminde. `tests/dil-kayitli-kategori.test.ts`: panelin açtığı kategorilerin adı göçlerdekiyle aynı.
- `tests/dil-sabit-gider.test.ts`: Sabit giderler'in özeti, listesi, geçmişi, pencereleri ve yatırımlar iki dilde aynı tutar, sıra,
  seçenek ve renkle; tutar kutularının eyleme gönderdiği kayıt aynı, iki türlü okunan yazım gönderilmez.
- `tests/dil-onay-formu.test.ts`, `tests/dil-ay-bilgisi-formu.test.ts`: formun gösterdiği tutar, kutusuna aynen yazılınca
  aynı sayı okunur (ikisi de iki dilde); geç raporun kartında teslim alan ve Z no sırası kartın dilinde.
- `scripts/dil-onay-e2e.ts`: İngilizce müdür onaylar ve reddeder, beş ekranda Türkçe sözcük ve yatay taşma aranır.
- `tests/dil-gunluk.test.ts`, `tests/yardim-dil.test.ts`: günlük ekranların kurduğu cümleler ve personelin Yardım'ı; dil
  verilmeyen çağrı eski Türkçesiyle aynı.
- `tests/dil-gunluk-parcalar.test.ts`: çevrilmiş ekrana başka bölümden gelen parça (geçmiş ay onayı, kopyalama bildirimi)
  o ekranın dilinde; formun alanı sunucunun reddinden iki dilde bulunur (metin, sunucunun kataloğuyla karşılaştırılır).
- `tests/helpers/yardim-sabit.ts`: kafenin Yardım'ının sabit kaydı, sayfayı saran Türkçe dil kökünü saymaz.
- `scripts/dil-gunluk-e2e.ts`: İngilizce personel kontrol listesini doldurur ve istek gönderir, yönetici sayaç, harcama, avans,
  ödeme, sabit gider ve yatırım girer; günlük ekranlarda Türkçe sözcük ve yatay taşma aranır, Sabit giderler'in düğmeleri dokunmatik
  telefonda kartın, bilgisayarda tablonun içinde kalır; telefonda bölüm başlıkları kesilmez.
- `scripts/dil-raporlar-e2e.ts`: İngilizce yönetici Gelir-gider'in hücresine, senaryoya ve Alınan kutusuna yazar; Gelir-gider, raporlar, Analiz ve
  Tutarlılık'ta (iki kafe, Tümü, Kenya mağazası) Türkçe sözcük ve yatay taşma aranır, tutarlar iki dilde aynıdır. Dolu Kaçak raporunda
  (kafe, mağaza; iki dilde) telefonda sabit ilk sütunun yanında her rakam görünür.
- `tests/dil-kullanici-sube.test.ts`, `tests/dil-kullanici-sube-db.test.ts`: Kullanıcılar'ın Türkçesi ve kullanıcı eylemlerinin iletileri
  çeviriden önceki sabit çıktıyla aynı; yazılan satır, bağlantı, işlem geçmişi ve kişiye giden e-posta iki dilde aynı.
- `tests/dil-sube-ayar.test.ts`, `tests/dil-sube-ayar-db.test.ts`: özellik ve ayar adları, Şubeler ve her şube türünün ayarları
  çeviriden önceki sabit çıktıyla aynı; İngilizcesinde Türkçe sözcük, mağazada kafe sözü yok (tam ve sınırlı yönetici). Kaydedilen satır
  ve işlem geçmişi iki dilde aynı.
- `tests/dil-asilpos-ayar.test.ts`, `tests/dil-asilpos-ayar-db.test.ts`: kasa bağlantısının her durumu, reddi, penceresi ve bildirimi çeviriden
  önceki sabit çıktıyla aynı; İngilizcesinde Türkçe sözcük yok. Eylemler iki dilde aynı satırı ve aynı işlem geçmişini yazar, aynı isteği
  reddeder (asıl, tam ve sınırlı yönetici).
- `scripts/dil-e2e.ts`: gerçek tarayıcıda iki dil (Kullanıcılar'ın pencereleri de). `scripts/dil-aynilik-e2e.ts`: önceki sürümle bu dal yan yana, dil
  seçmemiş kişide menünün her sayfası satır satır aynı; kafenin yanında Türkiye mağazasının müdürü ve personeli de.
  `scripts/dil-magaza-e2e.ts`: Kenya mağazasının dil seçmemiş müdürü ve personeli telefonda mağazanın her yolunu, her
  belge durumunu ve sayfadaki her düğmeyi açar; Türkçe sözcük ve kafenin adı aranır. Mağaza seçili yönetici de aynı
  sayfaları, Satışlar'ı ve Kaçak raporunu açar. CI işi değildirler; ekran çeviren her
  PR'da koşulur.

## Hangi ekran İngilizce

İngilizcesi olmayan metin Türkçe görünür.

### Günlük ekranlar, mağaza ve raporlar

| Alan | Durum |
| --- | --- |
| Menü, arama, üst ve alt çubuk, zil penceresi, şube seçici, hata sayfaları, ortak parçalar | İki dilde |
| Giriş, iki adımlı, davet, parola, uygulama bağlama onayı, indirme sayfası | İki dilde |
| Bugün | İki dilde (içgörü satırları dahil); "Bugün mağazada" kartı şubenin ya da kişinin dilinde |
| Genel bakış | İki dilde: ay sonu rakamı, tahmini kartı ve hedef kârı, İçgörüler ve günlük özeti (hiçbir sayfada çizilmeyen Kıyas kartı da) |
| Gelir-gider | İki dilde: tablo, telefon görünümü, dökümler, hücre ve not formları, online satış kartı; kişinin yazdığı adlar ve notlar yazıldığı gibi. İndirilen dosya Türkçe |
| Raporlar: Şube karşılaştırma, Kayıp önleme, kafenin Kaçak raporu | İki dilde |
| Analiz & senaryo | İki dilde: menü mühendisliği ve matrisi, senaryo simülatörü, dökümler |
| Tutarlılık | İki dilde: kartlar ve dökümleri, malzeme tablosu, alım pencereleri, bulgular (yazıldığı gibi), online siparişler. İndirilen dosya Türkçe |
| Onaylar, Zayi & ikram, Siparişler | İki dilde; Son kararlar'ın başlığı ve sistemin notu da (Saklanan metin), kişinin yazdığı not ve adlar yazıldığı gibi. Geç raporun dökümü, fotoğrafları ve "Düzeltip onayla" formu da iki dilde |
| Mağaza ekranları: ürünler, stok özeti, sayım, mal kabul, stok çıkışı, depolar ve transfer, Ürün bul, barkod ve telefonla okutma, etiket penceresi, dosyadan aktarma, baskılar, indirilen dosyaların başlıkları | İki dilde (kişinin, seçmemişse şubenin dilinde); retler de |
| Mağazanın Kaçak raporu | İki dilde |
| Mağazanın Satışlar'ı | İki dilde; ay bilgisi formu kafeyle ortaktır, kafede Türkçe |
| Kontrol listeleri (doldurma, geçmiş, düzenleme), Vardiya | İki dilde; liste ve madde adları yazıldığı gibi, PDF'ler şubenin dilinde |
| Karaoke, Karaoke doluluğu | İki dilde; rezervasyondaki ad ve not yazıldığı gibi |
| Maaşlar, Personel belgeleri, Personel avansları, İşçilik / ciro | İki dilde; işe giriş belgeleri ve devlete verilen kâğıtlar Türkçe |
| Ödemeler, Nakit planı | İki dilde; hazır ödeme şablonunun adı ve notu ile paylaşılan ödeme listesi Türkçe, e-posta önizlemesi bakanın alacağı e-postanın dilinde |
| Aylık harcamalar | İki dilde; panelin açtığı kategoriler okuyanın dilinde, kişinin yazdığı ad yazıldığı gibi |
| Sabit giderler ve yatırımlar | İki dilde: özet, liste, geçmiş, gider ve yatırım pencereleri; kalem adı ve not yazıldığı gibi. İndirilen dosya Türkçe |
| Özel günler | Kendi ekranı yok: adres Kasa raporu'nun kapalı günlerine gider |
| Geçiş gününün satırları, reddedilen gün sonu, mağazanın stok koduyla sayımı ve kasaya gidiş süresi | İki dilde (kişinin, seçmemişse şubenin dilinde) |
| Kasa raporu (form, ay, Teslim defteri, AsilPOS ve eski kasa günleri, kapalı günler, istekler) | İki dilde; e-postası alıcının, WhatsApp metni şubenin dilinde. Kayıt Türkçe durur; sistemin kendi yazdığı (raporu gönderen "AsilPOS (otomatik)", otomatik not, teslimin "Banka"sı, "Neye çıktı" notundaki teslim ve önceki gün nakit iadesi) gösterilirken çevrilir (`yazarDilinde`, `otomatikNotDilinde`, `handedToText`, `cashOutNoteText`), kişinin yazdığı ad ve not olduğu gibi. "Neye çıktı" notu yalnız günün satırlarından ya da AsilPOS'un yazdığı notla aynıysa sistemindir (`cashOutNoteAuto`); raporu gönderenin adına bakılmaz |
| Stok sayımı, Tahmini stok, Mal girişi, Eldeki stok, Geçmiş dönem | İki dilde; işlem geçmişi ve indirilen dosya Türkçe |

### Yönetim, ayarlar, Yardım ve bildirimler

| Alan | Durum |
| --- | --- |
| Hesabım, Hatırlatıcılarım | İki dilde |
| Yönetim konsolu: giriş, kabuk, menü, Genel durum, Şubeler ve kasalar, bir şubenin sayfası, Yöneticiler, Lisans ve güncelleme, Yeni şube ve öteki sihirbazlar | İki dilde: dikkat isteyenler, şube kartları, kasa satırları, pencereler, eylemlerin iletileri ve parola kurtarma kodlarının indirilen metni. İşlem geçmişi, kasaya giden sözler ve şubenin indirilen kayıtları Türkçe; yeni yöneticiye giden mesaj onun dilinde |
| Kasa bağlantısı: Ayarlar › AsilPOS (kasa), şubenin AsilPOS bağlantısı ve kasa durumu, konsolda kasa anahtarı, Uzaktan anahtarı, geçiş günü ve Silinenler | İki dilde: bağlantının her durumu, reddedilen gün, anahtar sınaması, pencereler ve eylemlerin iletileri (aşağıda). İşlem geçmişi ve kasaya giden yanıt Türkçe durur |
| Kullanıcılar | İki dilde: liste, ekleme ve düzenleme pencereleri, "Giriş bilgileri", parola onayı, Roller kartı, eylemlerin iletileri ve uyarıları. Kişiye giden mesaj ve e-posta o kişinin dilinde, işlem geçmişi Türkçe. Yönetim konsolunun aynı parçaları da (giriş bilgileri penceresi, parola alanı, onay metinleri) |
| Şubeler, bir şubenin ayarları, özellik ve ayar adları | İki dilde: liste, düzenleme penceresi, ayar kartları, özelliklerin adı ve açıklaması, eylemlerin iletileri. Ad yalnız gösterilirken çevrilir: kaydedilen değer, anahtar ve işlem geçmişi Türkçe (aşağıda). Paket servis, Paraşüt, yemek kartı ve platform süreleri kartları Türkçe |
| Personelin Yardım'ı | İki dilde (kafede ve mağazada) |
| Yardım | Mağazanınki başlığıyla iki dilde (kişinin ya da şubenin dilinde); mağazada yöneticinin işletme geneli cevapları da. Kafenin yöneticisininki Türkçe |
| Zildeki satırlar, e-postalar, telefon bildirimleri (onay istekleri ve kontrol listesi hatırlatması dahil) | İki dilde (alıcının dilinde); kişinin yazdığı ad ve not yazıldığı gibi. E-posta günlüğü, bildirimin kaydı ve işlem geçmişi Türkçe |
| Panel asistanı (yönetici ve müdür) | İki dilde: penceresi, önerileri, onay kartları, sesle soru ve sesli konuşma. Bilgi tabanı ve modelin okuduğu metinler Türkçe; dışarıdan Claude bağlantısının talimatı ve araç açıklamaları Türkçe |
| İndirilen dosyalar | Yabancı şubenin dışa aktarımı ve uçların açıklamaları iki dilde; kafelerin dosyası, muhasebe paketi ve muhasebecinin aylık dosyası Türkçe |
| Ayarlar | İki dilde: bölümler, formlar, kartlar, pencereler ve eylemlerin iletileri. İşlem geçmişinin satırları ve günlük işin tanınmayan iletisi Türkçe, İngilizcede bunu söyleyen bir satır durur; hatanın kendi iletisi kaydedildiği gibi |
| Öteki ekranlar | Türkçe |

### Şube ayarlarında kurallar

- Özelliğin ve ayar grubunun adı kimliğinden okunur: `featureLabel(id, dil)` ve `featureListFor(şube, dil)` (`src/lib/branch-features.ts`, `src/lib/ozellik-metin.ts`), `ayarGrubuAdi`
  (`src/lib/branch-settings/metin.ts`). `BRANCH_FEATURES` ve `BranchSettingGroup.label` Türkçe kalır: işlem geçmişi, konsol ve kayıt onları
  okur. Çevrilmiş ad forma, anahtara ve karşılaştırmaya girmez.
- Sayfada Türkçe kalan kart `TurkceKart` ile sarılır: metni ve biçimi Türkçedir, `lang="tr"` ile işaretlenir, içinden çağrılan eylemin
  iletisi kişinin dilinde kalır. Dosyası `tests/helpers/dil-cevrilen.mjs`'e girmez; `[id]/` klasörü bu yüzden dosya dosya yazılıdır.
- `BranchSettingGroup` nesnesini okuyup yazan kod serbesttir; taramanın aradığı yalnız adının (`.label`) çevrilmiş ekranda geçmesidir.
- `updateBranch`'in konsoldan gelen retleri iki dillidir. "Kurulu kasa:" ve "AsilPOS'tan çıkış:" sorularının öneki her dilde aynıdır:
  ekran iletinin başına bakıp onay sorar, öneki göstermez.

### Yönetim konsolunda kurallar

- Konsolun sayfaları iki dillidir: `DilKoku` sayfanın içeriğini sarar, kartların kendi `DilKoku`'su yoktur.
- Merkez'in ve kasanın Türkçe gelen sözleri (lisans, güncelleme durumu, uyum engeli) `src/lib/asilpos/kasa-satiri.ts` ile okuyanın
  dilinde yazılır; tanınmayan söz İngilizcede genel cümleyle değişir.
- Sihirbazların adı ve açıklaması tek katalogdadır (`src/lib/konsol-sihirbaz-adlari-metin.ts`): ekran `konsolSihirbazlari(dil)` okur,
  `KONSOL_SIHIRBAZLARI` Türkçe listedir. Ekranların sözü `src/components/konsol-sihirbaz/metin.ts`, kuralların cümleleri
  `src/lib/konsol-sihirbazlari-metin.ts`.
- Cümle kuran işlevler (`konsol-durum.ts`, `konsol-sihirbazlari.ts`, `yonetici-kapsami.ts`, `sube-sihirbazi.ts`, `sube-tipi.ts`) dili son
  değişkenle alır, verilmezse Türkçedir; işlem geçmişi `"tr"`yi açıkça verir.
- Yeni şube sihirbazı kişinin dilindedir. Açılan şubeye yazılanlar (dili, özellikleri, ayarları, işlem geçmişi) açanın dilini izlemez:
  `tests/dil-konsol-yeni-sube-db.test.ts` iki dilde aynı kaydı ister. Şube açmanın retleri `src/lib/sube-acma-metin.ts`'te; ülke, sektör ve
  özelliğinkiler `sube-tipi-metin.ts`'te, ilk personelinkiler `asilpos/ilk-personel-metin.ts`'tedir.
- Formdaki hata Türkçe saklanır, çizilirken `cozHata` ile yazılır: dil form açıkken değişse de doğru kalır. Sunucunun reddinden alan
  seçen kod önce Türkçesine çevirir (`retTurkcesi`).
- Kişinin dilini okuyan rota (`istekDili`) `kapsamliRota` ile sarılır; yoksa şubelerle sınırlı yöneticinin isteği hata verir.
- Ürünün adı İngilizcede de AsilPOS Uzaktan'dır, "remote console" yazılmaz; iş olarak uzaktan yönetim "remote management"tır.

### Ayarlar'da kurallar

- Sayfanın dil kökü `page.tsx`'tedir: istemci kartları `useMetin` ile, sunucu kartları `dil` özelliğiyle çevrilir; kart kendi `DilKoku`'sunu kurmaz.
  Bölümün kimliği `sections.ts`'te, adı `ayarBolumuMetin`'dedir; adres çapası dile göre değişmez.
- Kayıtta Türkçe duran metin (işlem geçmişinin işlemi ve ayrıntısı, günlük işin tanınmayan iletisi) çevrilmez: İngilizce ekranda
  `lang="tr"` ile işaretlenir (`TurkceKayit`), listede ya da kartta bunu söyleyen bir satır durur. Çevresindeki gün, kişi, aracı ve
  rozet okuyanın dilindedir. İşin bilinen iletisi zildeki ve e-postadaki sözle çevrilir (`bilinenCalismaIletisi`). Hatanın kendi iletisi
  çoğunlukla sistemin İngilizce metnidir: işaretsiz, kaydedildiği gibi yazılır.
- "Daha eski kayıtlar"da arama kayıttaki Türkçe metne bakar; İngilizce ekranda görünen "assistant" ve "System" kayıttaki karşılığını da
  arar (`kayittakiSozler`).
- Tarih ve saat `src/lib/dil/an.ts` ile yazılır (`anBicimi(dil)`, `anSaati`): İstanbul saati, Türkçesi eski çıktıyla aynı.
- Ayar kaydeden eylem değişiklik cümlesini iki dilde kurar (`ikiDilde`): işlem geçmişine `.tr`, ekrana okuyanın dilindeki gider. Ayı kapatma,
  yeniden açma ve bekleyen kaydın kararı da geçmişe Türkçe yazılır (`monthTitle(m, "tr")`).
- Kayda da ekrana da metin veren işlevin dil değişkeni verilmezse Türkçedir; kaydı yazan çağrı dil vermez ya da `"tr"` verir.
- Eylemin ret iletileri ekranın sözlerinden ayrı katalogda durur: aynı Türkçe sözün iki İngilizcesi olursa `tests/dil-ileti.test.ts` düşer.
- Düzenlenen listelerin (fatura ve hammadde kategorileri, sayım grupları) adları veridir; yalnız kodun yazdığı neden, yer ve ret çevrilir
  (`src/lib/ayar-listesi-metin.ts`).
- Açılış öncesi kayıtların satırlarını sunucu Türkçe kurar (`src/server/branch-backfill.ts`), kart ve eylem çevirir
  (`src/lib/branch-backfill-dil.ts`): sunucudaki söz değişirse katalogdaki de değişir. "Bağlantıları sına"nın hatası da öyle, saklanan
  `lastError` Türkçe kalır.
- Asistanın aydınlatma metninin İngilizcesi okuma yardımıdır, asıl metin Türkçesidir. Muhasebe paketinin dosyası Türkçedir.
- Mağaza yöneticisinin Yardım'ında çıkan genel soruların (`MAGAZADA_GENEL`) İngilizcesi `src/app/panel/yardim/genel-ingilizce.tsx`'tedir;
  Türkçesi `page.tsx`'te değişince orası da değişir.

### Kasa bağlantısında kurallar

- Metinler: durum, ret ve kasanın sürümü `src/lib/asilpos/durum-metin.ts`; geçiş günü `gecis-metin.ts`; eylemlerin retleri `ayar-hata-metin.ts`;
  kartlar `src/components/sube-islemleri/metin.ts` ve `src/app/panel/ayarlar/asilpos-metin.ts`; Silinenler ve kalıcı silmenin engelleri
  `src/lib/sube-silme-metin.ts`. Kasanın ekranları kasanın kendi İngilizce adıyla yazılır.
- `status.ts`, `kasa-durumu.ts`, `switch.ts` ve `kasa-guncelleme.ts`'in metin işlevleri dili son parametre alır, verilmezse Türkçedir: zil, e-posta,
  asistan ve kasaya giden yanıt bu yüzden değişmez. Zil ve e-posta alıcının dilini kendisi verir, metin ikinci kez çevrilmez.
- Eylem işlem geçmişini Türkçe yazar, kişiye kendi dilinde döner: `writeAsilposSwitchDay` iki dili birlikte verir (`{ tr, en }`), geçmişe `tr`
  yazılır. AsilPOS Uzaktan'ın kendi Türkçe iletisi İngilizce görende panelin genel cümlesiyle değişir (`kasaUcuIletisi`).
- Eski kasanın ve teslimat platformlarının kartları Türkçe kalır.

## Mağaza müdürünün ve personelinin yolları

Perakende şubesine kilitli müdürün ve personelin açabildiği yolların tamamı (rol: `canOpen`, şubenin tipi: `ekranTipteAcik`,
para birimi: `ekranParadaAcik`). Şubenin dilinin bütün panele geçmesi (`ekran.sube` kapısı, 0.150.0'dan beri açık) bu listenin
tamamının çevrilmiş olmasını ister. Bir yol eklenince `tests/dil-magaza-yollari.test.ts` kırılır: çevirisi ve bu satır aynı işte yazılır.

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
| `/panel/magaza/bolumler-arasi` | İkisi | `bolumler-arasi-tasima` (#627) |
| `/panel/magaza/bolumler` | Müdür | `sayimlari-bolumlere-topla` |
| `/panel/magaza/urunler` (ürün, yeni, içe aktarma), `/panel/magaza/etiket`, `/panel/magaza/stok`, `/panel/magaza/depolar`, `/panel/magaza/depolar/[id]` | Müdür | `dil-magaza` (#614) |

Listede Türkçe kalan yol yoktur (0.146.0'dan beri). Kafeye özel ekranlar (Siparişler, Karaoke, Zayi & ikram, Reçete defteri,
Stok sayımı) mağazada kapalıdır; adresleri "Bu şubede kullanılmıyor" kartını gösterir, başlığı da kartla aynı ad ve dildedir (Mağazanın sözü). Kafede müdürün ve personelin açabildiği tek
çevrilmemiş ekran Reçete defteridir; yurt dışı kafesinde kapalıdır.
