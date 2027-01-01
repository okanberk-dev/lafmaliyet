# Şubeler ve kanallar

Panel 4 Kasım 2026'ya kadar tek işletmeye göre kuruluydu. Marina şubesi açılınca ciro, kasa ve giderlerin şubeye
göre ayrılması gerekti; aynı listede laffogato.net'in **online kanalı** da duruyor, çünkü sitenin cirosu bir
şubenin cirosu değil ama işletmenin cirosudur.

Sahibin kararları (4 Kasım 2026):

| Soru | Karar |
|---|---|
| Menü, reçete, hammadde, tedarikçi | **Ortak**; şubeye göre değişen yalnız satış fiyatı ve "Satışta / Tükendi". **24 Kasım 2026:** şube fiyatı yapıldı (sitede satır, panelde Fiyatlar › Şube fiyatı ve Toplu değiştir › Şube, AsilPOS siteden alır; [FIYATLAR.md › Şube fiyatı](FIYATLAR.md#şube-fiyatı-24-kasım-2026)) |
| Panel | **Tek panel** (`ladmin.laffogato.net`) + üstte şube / kanal seçici |
| Marina'nın kasası | **AsilPOS** (22 Kasım 2026'dan beri; Tuzla da 29 Kasım 2026'dan beri AsilPOS'ta). **23 ve 27 Kasım 2026:** Marina'da eski kasa tamamen bitti (eski kasa dönemi 13–21 Kasım 2026); göç 0099 kasa kaynağını AsilPOS yaptı, föyü çekilmez. **27 Kasım 2026, çok şube:** her fiziksel şubenin kendi AsilPOS kasası olabilir (kendi geçiş günü, anahtarı, gün sonu, kasa e-postası, komisyonu ve durumu; [ASILPOS.md › Şubeler](ASILPOS.md#şubeler-çok-şube-27-kasım-2026)) |
| Bugüne kadarki veri | Hepsi **Tuzla**'ya |

## Kütük

`branches` tablosu (migration `0053_subeler.sql`), kuralları `src/lib/branches.ts` (saf, `tests/subeler.test.ts`):

| Alan | Ne |
|---|---|
| `id` | Kısa kimlik (`tuzla`, `marina`, `online`); adreste, çerezde ve kayıtlarda geçer. **Eklendikten sonra değişmez** |
| `name` | Ekranda görünen ad ("Marina", "laffogato.net") |
| `kind` | `fiziksel` (şube) ya da `online` (kanal) |
| `pos_source` | Gün sonu nereden gelir: `modpos`, `asilpos` ya da `yok` (online). AsilPOS kasaları buradan (kasa kaynağı AsilPOS olan fiziksel şubeler, birden çok olabilir; hiç yoksa Marina, [ASILPOS.md › Şubeler](ASILPOS.md#şubeler-çok-şube-27-kasım-2026)). Yeni değerle (`asilpos`) yazılır; eski kayıtta kalan eski değer de AsilPOS okunur |
| `active` | Kapalı şube seçicide ve toplamlarda görünmez; kayıtları durur |
| `opened_on` | Açılış günü; boşsa "başından beri" (Tuzla). Şube görünümünde açılış ayı "kasa raporları ay ortasında başladı" sayılmaz: ilk rapor açılış gününde ya da öncesindeyse ay tamdır; sonradan açılan şubede boşsa ilk raporu açılıştır ([KASA-RAPORU.md › Ay bilgisine aktarım](KASA-RAPORU.md#ay-bilgisine-aktarım)) |
| `sort_order` | Seçicideki ve listedeki sıra |

İlk üç kayıt tohumla gelir (Tuzla, Marina, laffogato.net) ve dolu veritabanında da bir kez yazılır
(`branches_seeded`); silinen ya da adı değiştirilen kayıt geri gelmez.

## Kurallar

Hepsi `src/lib/branches.ts`'te ve hem ekran hem eylem aynı işlevi çağırır; veritabanı da CHECK ile aynı şeyi söyler:

- **Kimlik** harfle başlar, küçük harf / rakam / tire, 2–24 karakter. `hepsi` ayrılmıştır (süzgecin "Tümü" değeri).
- **Online kanalın kasası olmaz**, fiziksel şube kasasız kalmaz (`branches_source_kind_ck`).
- **Tuzla ve laffogato.net** silinemez, kapatılamaz, türü değişmez: panelin ciroyu bölmesi bunlara bağlı.
- **Son açık şube** kapatılamaz (online kanal "açık şube" sayılmaz).
- **Her şubenin kendi AsilPOS kasası olabilir** (sahibin kararı, 27 Kasım 2026; tek şube engeli kalktı). Kasası AsilPOS
  olan şube eski kasaya dönerken şube AsilPOS'u kullanıyorsa (geçiş günü ya da kayıtlı AsilPOS günü) onay istenir;
  onaylanınca şubenin geçiş günü silinir, AsilPOS günleri deneme olur: ürün satışları sayılmaz, yazılmış Kasa raporu
  silinene kadar sayılır (`posOffConfirmText`,
  `src/lib/pos/tills.ts`; `updateBranch`).
- Verisi olan şube **hemen silinmez**: önce kapatılır, sonra adı yazılarak **Silinenler**'e taşınır (aşağıda
  [Silme ve Silinenler](#silme-ve-silinenler)). Hiç kaydı olmayan şube (yanlış açılan kayıt) hemen silinir.

## Ekran

**Ayarlar › Şubeler** (`/panel/subeler`, yalnız yönetici): liste ve satıra dokununca düzenleme penceresi (ad, POS
oranı, açılış günü, şubenin e-postası; her yönetici). POS oranının ipucu şubenin ülkesine göre (15 Aralık 2026): Türkiye
şubesinde komisyonun hesabını da söyler (kart tutarı, yemek kartı hariç, × bu oran), ülkesi Türkiye olmayan şubede yalnız
"Bankanın kart satışından kestiği oran." **28 Kasım 2026 (K-C):** şubeyi açmak, kapatmak, yeniden açmak,
silmek, türü ve kasa programını değiştirmek asıl yöneticinin işidir ve yalnız **Yönetim konsolunda** yapılır
([ROLLER.md › Asıl yönetici](ROLLER.md#asıl-yönetici); aşağıda [Şube işlemleri](#şube-işlemleri-yönetim-konsolu)).
Pencerede tür, kasa programı ve açık / kapalı salt okunur, silme düğmesi yok; yerlerinde "Bu iş Yönetim konsolunda
yapılır" (asıl yöneticiye şubenin konsoldaki sayfasına bağlantı). Listenin başlığında da aynı cümle, şube açmak ve kasa
kurmak için (asıl yöneticiye konsolun Şubeler ve kasalar sayfasına bağlantı). Sunucu da reddeder: asıl yönetici
Asil yönetim panelinin oturumuyla gelirse "Bu iş Yönetim konsolunda yapılır", öteki yönetici "Bu işlemi yalnız asıl yönetici yapar:
…". Düzenleme penceresinin e-postası şubenin kendi kaydından dolar; kaydetmek hesap açmaz, bağlantı göndermez. Her
değişiklik işlem geçmişine yazılır. Pencere açık / kapalı durumu, türü ve kasa programını hiç göndermez; `updateBranch`
verilmeyen alanın eskisini korur, konsolda kapatılan şube Asil yönetim panelindeki ad düzenlemesiyle yeniden açılmaz.

### Şube ekleme

**Yönetim konsolu › Şubeler ve kasalar** (`https://yonetim.laffogato.net/yonetim`, 28 Kasım 2026; yalnız asıl
yönetici, konsolun kendi girişiyle): bileşen `src/components/sube-ekleme`, veri `src/server/sube-ekleme.ts`, eylemler
`requireAnaAdmin` ister (yalnız konsol oturumu). Yön gösteren metin konsolun kendi adlarını kullanır (Asil yönetim paneline
göndermez) ve her şube satırında **Şube işlemleri** vardır (aşağıda). Konsolun öteki sekmeleri **Yöneticiler** ve
**Lisans ve güncelleme** (AsilPOS Merkez'e bağlantı ve şubelerin kasa durumu özeti, salt okunur).

**Asil yönetim panelindeki eski adres** (`/panel/sube-ekleme`, eskiden Ayarlar › Şube ekleme; K-C ile kalktı): menüde ve komut
paletinde yok. Eski bağlantılar kırılmasın diye adres durur: asıl yönetici konsolun Şubeler ve kasalar sayfasına
yönlenir (`YONETIM_URL` tanımlıysa konsolun adresi, değilse aynı adresteki `/yonetim`), öteki yönetici tek cümle görür
("Bu iş Yönetim konsolunda yapılır").

**Yeni şube** düğmesi şube açma sihirbazına götürür (aşağıda [Yeni şube: sihirbaz](#yeni-şube-sihirbaz-8-aralık-2026)).

**Hızlı ekle:** bugünkü kısa form aynı sayfada "Hızlı ekle" kartı olarak kalır (Türkiye'de kafe şubesi ya da online
kanal). İki form `createBranch` girdisini aynı yerden kurar (`subeGirdisi`): Türkiye'de, kendi şubemiz olan, önerilen
özellikli ve fişi boş kafe şubesinde sihirbazın girdisi kısa formunkiyle aynıdır ve aynı kaydı üretir
(`tests/sube-tipi-db.test.ts`). Profil alanları yalnız varsayılan dışındaysa gönderilir.

**Şube tipi kartı:** şubenin Şube işlemleri sayfasında salt okunur: ülke, para birimi, iş türü, sektör, dil, sahiplik;
franchise şubede sahibin adı ve e-postası da (yalnız bu sayfada ayrı okunur, şube listesine girmez).

Konsoldaki ekranın bölümleri:

1. **Hızlı ekle:** ad (kimlik kendiliğinden önerilir: "Laffogato Marina" → `laffogato-marina`), tür, kasa programı, POS
   oranı, açılış günü, şubenin e-postası ve **İlk personel (isteğe bağlı)**: Patron, Müdür, Barista; her biri ad ve PIN
   (4-6 rakam, üçü farklı, kasanın örnek PIN'leri olamaz). E-posta yazılırsa şubenin panel hesabı açılır ve kasa kurulum
   bağlantısı gider ([ASILPOS.md › Şube kurulumu](ASILPOS.md#şube-kurulumu-26-kasım-2026)); şube kasa açılışında
   seçilebilir olur. Şube bugün eski kasayla çalışıyorsa kasa programı eski kasa kalır: AsilPOS kurulsa da deneme modunda
   çalışır, eski kasa çekimi durmaz.
2. **Şubeler ve kasaları:** her fiziksel şubenin adı, kimliği, kasa programı, kasa durumu ("Kasa kurulu değil",
   "Kurulum bekliyor · son geçerlilik …" ya da "Kasa kurulu · son gün …") ve ilk personelin durumu ("İlk personel
   ayarlı değil", "ayarlı", "kasaya gönderildi", "teslim edildi"; PIN hiçbir zaman görünmez). Kasa durumu önce şubenin
   kasa kaydına bakar (kasa açılışı, kurulum kodu ve serbest bırakma yazar), yoksa kullanılabilen anahtar VE (kullanılmış
   kurulum kodu ya da son 45 günde kabul edilmiş gün sonu); tek bir eski deneme günü yetmez
   (`src/lib/asilpos/kasa-durumu.ts`).
3. **Bilgisayara kur** (`sendBranchInstall`): şubenin e-postası sorulur (kayıtlıdan dolar), bağlantı gönderilir. Şubede
   kurulu kasa varsa önce onay: "Bu şubede kurulu bir kasa var (son gün …). Yeni kurulum eski kasanın yerine geçer."
   (sunucu da sorar). Sonuç penceresi şubenin adı ve kimliği, şubenin e-postası, kasada girişte kullanılacak hesap (asıl
   yöneticinin e-postası), indirme bağlantısı ve son geçerliliği, dört adımlık yönerge ve e-postanın gidip gitmediğini
   gösterir.

4. **İlk personeli ayarla** (`saveBranchStaff`, açık fiziksel şubede): Patron, Müdür ve Barista'nın ad ve PIN'i. PIN'ler
   panelde mühürlü durur, kasa bağlanınca kasanın açık anahtarıyla şifreli gider, kasa onaylayınca silinir; yeni
   değerler eskisinin yerine geçer, hepsi boş kaydedilirse kayıt silinir. İşlem geçmişine yalnız roller yazılır.
5. **Kasayı serbest bırak** (`releaseBranchTill`, yalnız kasası kurulu şubede): bilgisayar değişecekse kasa bağını
   çözer. Şubenin adı yazılır, parolayla onaylanır; son 7 günde gün sonu gelen şubede uyarı kırmızı, anahtarı ortam
   değişkeninde olan şubede (Marina) bunu söyleyen not. Kasa anahtarı yenilenir (eski kasa Asil yönetim paneli bağlantısını kaybeder),
   bekleyen kurulum bağlantıları iptal olur, kasa kaydı "boş" yazılır; işlem geçmişi ve asıl yöneticiye e-posta.

Kasası kurulu şube kasada seçilemez; yeni kasa gerçek kullanıma geçerken asıl yöneticinin hesabıyla girer ve boş ya da
hazırlanmış şubeyi seçer ([ASILPOS.md › Kasa açılışı](ASILPOS.md#kasa-açılışı-28-kasım-2026)).

**Şube kapatılınca** bekleyen kurulum kodları aynı işlemde iptal olur; kapalı şubenin kodu kasaya
`410 {ok:false, error}` döner (bugünkü "geçersiz / süresi geçmiş kod" yanıtıyla aynı biçim). Kurulu kasanın anahtarı
değişmez.

### Yeni şube: sihirbaz (8 Aralık 2026)

Yönetim konsolu › Şubeler ve kasalar sayfasının ana düğmesi **Yeni şube** (KP-42) şube açma sihirbazına götürür
(`/yonetim/yeni-sube`; `/yonetim/sube/yeni` değil, "yeni" geçerli bir şube kimliğidir). Yedi adım, her adımda tek karar;
sağda canlı özet (telefonda formun altında katlı, adım şeridinin yerine "Adım 3 / 7" sayacı):

| Adım | Ne seçilir | Kural |
| --- | --- | --- |
| 1. Tip | Kafe ya da Perakende › Ev ve yaşam; Market ve Giyim "Yakında" (seçilemez) | Kartta tipin öne çıkan özellikleri |
| 2. Ülke ve dil | Türkiye ya da Kenya (15 Aralık 2026'dan beri, aşağıda); şubenin dili Türkçe ya da İngilizce | Para birimi ülkeden gelir ve salt okunur (Türkiye'de TRY, Kenya'da KES); dilin varsayılanı ülkeden (Kenya'da İngilizce). Şubenin dili fişlerin ve müşteri ekranının dilidir; panelde yalnız kendi dilini seçmemiş kişide geçer: mağaza ekranlarında herkeste, panelin tamamında o şubeye bağlı müdür ve personelde ([DIL.md](DIL.md)) |
| 3. Kimlik | Şube adı, kimlik, açılış günü, işletme adı, fiş başlığı, adres | Ad ve kimlik bugünkü kurallarla ve tekil; ülkesi Türkiye olmayan ya da perakende şubede işletme adı ve fiş başlığı zorunlu |
| 4. Özellikler | Tipin kataloğu (src/lib/sube-tipi.ts), önerilenler açık | Kafede bugünkü dört özellik, düz liste (yemek kartı açık; ülkesi Türkiye olmayan kafede yemek kartı yok, üç özellik). Perakendede beş konu grubu (Satış ve ödeme, Stok, İade ve müşteri, Kampanya, Sipariş ve teslimat), her biri başlığı ve açık sayısıyla; bugün çalışan özellik kendi grubunda "Bugün çalışıyor" rozetiyle, öteki "kasaya eklenince açılır" (seçilir ve saklanır, davranışı kasaya gelince açılır); M-Pesa yalnız Kenya'da |
| 5. Sahiplik | Kendi şubemiz ya da Franchise | Franchise'ta sahibin adı (zorunlu) ve e-postası (sunucuyla aynı doğrulama); davet gönderilmez, hesap açılmaz |
| 6. Kasa ve personel | POS oranı, şubenin e-postası, ilk personel | Kasa programı AsilPOS; perakendede "Barista" yerine "Kasiyer" yazar (saklanan rol aynı) |
| 7. Gözden geçir | Bölüm bölüm özet ve "Düzenle" | "Şubeyi aç" |

Taslak yalnız tarayıcıda durur (sunucu taslağı yok); geri gidince girilenler kalır, aynı tipi ya da ülkeyi yeniden
seçmek seçimleri silmez (tip değişince özellikler yeni tipin önerilenlerine döner). "İleri" yalnız o adımın alanlarına
bakar, eksik alanda kalır. "Şubeyi aç" bugünkü eylemi çağırır (`createBranch`: şube, özellikler, kimlik, ilk personel ve
e-posta yazıldıysa kurulum bağlantısı) ve sonucu bugünkü kurulum penceresiyle gösterir; çift dokunuş ikinci şube açmaz.
Kurallar saf dosyada (`src/lib/sube-sihirbazi.ts`, `tests/sube-sihirbazi.test.ts`), sunucu aynısını yeniden denetler.

### Yeni şube: Kenya ve para birimi kapısı (P9, 15 Aralık 2026)

Kapı 9 Aralık 2026'da kuruldu, Kenya 15 Aralık 2026'da açıldı (P9). Yeni şube yalnız para birimi
açılabilir listede olan ülkede açılır. Liste bir ayar değil, kod sabitidir (`src/lib/sube-tipi.ts`
`SUBE_ACILABILIR_PARA_BIRIMLERI`): bugün `TRY` ve `KES`. KES, yalnız var olan bir Kenya şubesi Tuzla'nın, Marina'nın ve
"Tümü"nün hiçbir çıktısını değiştirmediği için açıldı: "Tümü" yalnız Türk lirası şubelerini toplar, seçicide Kenya ayrı
grupta ([Tümü ve para birimi](#tümü-ve-para-birimi-p4-9-aralık-2026)); özet e-postaları, asistan, Claude bağlantısı,
dışa aktarım ve muhasebe paketi para birimlerini karıştırmaz, sabah e-postasının alıcı grupları Türk lirası kasalarıyla
kurulur ([Ekran dışı çıktılar](#ekran-dışı-çıktılar-p6-9-aralık-2026)); Kasa raporu, Bugün, zil, asistanın tutarları ve
gün sonu e-postaları şubenin para biriminde (P8, [PARA-BICIMI.md](PARA-BICIMI.md)). Henüz dönüşmemiş ekranlar Kenya
şubesinde kapalı kalır ([para birimi](#şube-tipine-göre-ekranlar-para-birimi-9-aralık-2026)); kasanın gününün kabulü
P12'den (16 Aralık 2026) beri şube açılış kapısıyla aynı listedir: Kenya kasasının günü kabul edilir
([ASILPOS.md › Para birimi](ASILPOS.md#para-birimi-kp-8-9-aralık-2026)).

Sihirbazda Kenya kartı seçilir: para birimi Kenya şilini (KES) olur, dil İngilizceye döner, perakendede M-Pesa önerilir,
kafede yemek kartı düşer; işletme adı ve fiş başlığı zorunludur. Paraşüt, e-Fatura ya da muhasebe bağlantısı sorulmaz
(Paraşüt Türkiye şubelerinindir; Kenya şubesinde Şube ayarları'nda Paraşüt kartı yok, yerinde "Fatura ve muhasebe
bağlantısı: bağlı değil, isteğe bağlı" bilgi kartı durur: KP-51 b, PN04; kural ülke sabiti değil, Paraşüt kartının tip
koşulu `ayarKartiTipteAcik("parasut")`). Kapı mekanizması ileride
eklenecek para birimi için durur: ülke tablosuna listede olmayan para birimiyle giren ülkenin kartı görünür, "Yakında"
rozetli ve tek satır nedenli ("Panel bu ülkenin para birimine hazır olunca açılır"), klavyede odaklanır ve ekran okuyucu
nedeni okur ama seçilmez. Denetim sunucuda: `createBranch` o ülkede şube açmaz, `updateBranch` var olan şubenin ülkesini
ona çevirmez; ikisi de hiçbir şey yazmadan tek cümle döner, sihirbaz bu reddi Ülke adımında gösterir (testler kapıyı
geçici daraltarak sınar: `tests/helpers/para-kapisi.ts`).

Kenya kafesinin kasa menüsü satış kalemlerinden gelir ve kalemin taban fiyatı Türk lirasıdır: bu taban o şubenin kasasına
şilin diye gitmez. Menüye yalnız şubenin kendi fiyatı olan kalem girer ([ASILPOS.md › Kasanın menü
ucu](ASILPOS.md#kasanın-menü-ucu-30-kasım-2026)); Ürünler ve Fiyatlar Kenya şubesinde henüz kapalı olduğu için (P10)
Kenya kafesinin kasa menüsü bugün boş gelir. Mağazanın (perakende) kasa menüsü kendi kataloğundan, şilinle gelir.

### Yeni şube: ülke değişikliği, para birimi ve iş türü kilidi (P9, 15 Aralık 2026; K-04, 16 Aralık 2026)

Var olan şubenin ülkesi (para birimi ondan gelir) yalnız Yönetim konsolunda, asıl yönetici değiştirir ve şu durumlarda
değişmez (`src/server/actions/branches.ts` `profilDegisimi`, ilk tutan ret döner, hiçbir şey yazılmaz): şube siteye bağlıysa (Tuzla ve Marina: "Siteye bağlı şubenin ülkesi ve iş türü
değişmez"); kasa kullanımdaysa (geçiş günü ya da kasadan gelmiş gün); şubede para kaydı varsa (kasa raporu, gider, kira,
maaş, fatura, tutarlı mal girişi, tutarlı ödeme hatırlatıcısı, 24 saatlik süresi dolmamış içe aktarma taslağı, karar bekleyen geç kasa raporu ya da kasadan çıkan ekleme isteği…; KP-8, P10c); perakende kataloğunda ürün ya da şubenin stok belgesi varsa; kasası kuruluysa
(kasadan henüz gün gelmemiş olsa da; P9): "Şubede kurulu kasa var: ülke ve para birimi değişmez (önce kasayı serbest
bırakın)". Kasa profili kurulumda uygular ve gerçek kullanımdan sonra ülke değişikliğini kendisi de reddeder; panelde
ülke değişip kasada değişmeseydi günler para birimi uyuşmazlığıyla beklerdi. Kaydı ve kasası olmayan şubenin ülkesi
(yanlış seçilmiş ülke) çevrilir; varsayılan dışına çıkan şube önce işletme adını ve fiş başlığını ister. Tuzla'nın ve
Marina'nın ülkesi kapı KES'e açıkken de Kenya yapılamaz (`tests/sube-tipi-db.test.ts` › ülke kilidi). Kasası kurulu şubenin
iş türü de değişmez (16 Aralık 2026, K-04): "Şubede kurulu kasa var: iş türü değişmez (önce kasayı serbest bırakın)"; kasa iş
türünü kurulumda alır (kafe ya da mağaza ekranları). Türkiye'de kafe ve ev ve yaşam şubesi bugünkü gibi açılır.

### Şube işlemleri (Yönetim konsolu)

**Yönetim konsolu › Şubeler ve kasalar › şube** (`/yonetim/sube/[id]`, 28 Kasım 2026; yalnız asıl yönetici, sayfa
`requireYonetim` ister): fiziksel şubenin satırındaki ve "Online kanallar" listesindeki **Şube işlemleri** düğmesiyle
açılır (kapalı şubede de). Tasarımdaki K-A'nın ikinci yarısı ([planlar/yonetim-konsolu.md](planlar/yonetim-konsolu.md)).
Var olan sunucu eylemleri, aynı kurallar ve aynı onaylar. K-C'den (28 Kasım 2026) beri bu işler yalnız burada: Asil yönetim panelinde
düğmelerin yerinde salt okunur durum ve "Bu iş Yönetim konsolunda yapılır".

| Kart | Eylem ve kural |
|---|---|
| Açık / kapalı | `updateBranch({id, active})`; onay penceresi. Sabit kayıt (Tuzla, laffogato.net) ve son açık şube kapatılmaz (`branchChangeError`, ekran önceden söyler) |
| Tür ve kasa programı | `updateBranch({id, kind, posSource})`; onay penceresi ne değişeceğini söyler. AsilPOS'tan eski kasaya dönüşte şube AsilPOS'u kullanıyorsa sunucunun onayı (`posOffConfirmText`), onaylanınca geçiş günü silinir. Varsayılan dışı profilli şube (ülkesi Türkiye değil, perakende, dili Türkçe değil ya da franchise) online kanal yapılamaz: Şube açmadaki kural ("Ülke, iş türü, dil ve sahiplik yalnız fiziksel şubede") |
| AsilPOS'a geçiş günü | Yalnız kasa programı AsilPOS olan şubede; form `src/components/sube-islemleri/gecis-gunu.tsx` (`saveAsilposSwitchDay`); onay penceresi etkileri ve ayları sayar, stoğu açık mağazada stoğun durumunu da uyarır ([ASILPOS.md › Geçiş günü ve mağazanın stoğu](ASILPOS.md#geçiş-günü-ve-mağazanın-stoğu)), kapalı dönemi etkileyen değişiklik yazılmaz. Asil yönetim panelinin Ayarlar › AsilPOS'u günü yalnız gösterir |
| AsilPOS bağlantısı (kasa anahtarı) | Kasası AsilPOS olan ya da kurulumu yapılmış şubede; kart `src/components/sube-islemleri/kasa-anahtari.tsx` (`saveAsilposSecret`). Döndürme ve silme parolayla (`requireStepUp`, konsol oturumuyla). Asil yönetim panelinin Şube ayarları kartı yalnız durumu gösterir |
| Eski AsilPOS anahtarı | Kasası artık AsilPOS olmayan şubede panelde kalan anahtar: yalnız silinir, parolayla |
| Şubeyi sil | Kaydı yoksa `deleteBranch` (tek onay, hemen silinir). Kaydı varsa üç adım: kayıtları indir, şubenin adını yaz, Silinenler'e taşı (`moveBranchToTrash`; aşağıda). Sabit kayıtta ve ayarı başka şubece kullanılan şubede neden önceden yazılı, düğme kapalı |

**Şubenin yöneticileri** (0.130.0; `src/app/yonetim/(konsol)/sube/[id]/sube-yoneticileri.tsx`,
`src/server/actions/yonetici-kapsami.ts`): kartların altında, "Kapatma ve silme"nin üstünde bu şubeyle sınırlı yöneticiler
(yalnız bu şube ya da bu şube + öbürleri) ve bütün şubeleri görenler. **Yönetici ekle** davet gönderir, yeni yönetici baştan
yalnız bu şubeyi görür (kapalı şubede yok). **Var olan yöneticiye bu şubeyi ekle**, **Bu şubeden çıkar** ve **Yalnız bu
şubeyle sınırla** onay ve asıl yöneticinin parolasını ister. Kural: [ROLLER.md › Şubelerle sınırlı
yönetici](ROLLER.md#şubelerle-sınırlı-yönetici).

**Canlı şube:** son 7 günde kasadan gün sonu gelen şubede (bugün Marina) sayfanın başında kırmızı uyarı; kapatma,
kasa programı, kasa anahtarı ve silme pencerelerinde de aynı uyarı (`canliBaslik`, `src/lib/asilpos/kasa-acilis.ts`).
Veri `src/server/sube-islemleri.ts`'ten (anahtarın değeri dönmez, yalnız kaynağı ve sorunu). Bileşenler
`src/components/sube-islemleri/`'de; kasa anahtarı kartı Asil yönetim panelinde salt okunur çizilir (`yer="ladmin"`), konsolda yön
gösteren metin Asil yönetim paneline göndermez. Testler: `tests/konsol-sube-db.test.ts` (`KONSOL_SUBE_TEST_DATABASE_URL`),
`tests/ladmin-ayirma-db.test.ts` (`LADMIN_AYIRMA_TEST_DATABASE_URL`), `tests/yonetim-host.test.ts`.

## Dalga 2'nin kararları (4 Kasım 2026)

| Konu | Karar |
|---|---|
| Giderler | Şubeye bağlı; **ortak giderler "işletme geneli"** kalır, hiçbir şubeye zorlanmaz |
| Personel | Herkes bir şubeye bağlı; maaşı o şubenin gideri |
| Eski kasa | Şube başına ayrı anahtar; günlük 2 çekim hakkı şube başına (kuruldu, 16 Kasım 2026: [MODPOS-API.md › Şubeler](arsiv/MODPOS-API.md#1a-şubeler-16-kasım-2026)) |
| Stok ve sayım | Şube başına ayrı; tutarlılık ve FIFO değerleme şube içinde (faturalar bölünmez: şube tutarları aynı faturaları paylaşır, toplamları Tümü'yle tutmaz; stok kartında not, denetim 13 Kasım ST-06) |

"Tümü" seçiliyken işletme geneli giderler toplama girer ama şube kırılımında ayrı sütunda durur: bir şubenin
kârı ortak giderle şişirilmez. **Kuruldu (Faz 5, 23 Kasım 2026; sahibin kararı 4):** aşağıda "İşletme geneli payı".

## Seçici

Kenar çubuğunun başlığının altında **Şube** seçicisi durur (masaüstünde sürekli görünür, telefonda çekmecede):
**Tümü · Tuzla · Marina · laffogato.net**. Tek şube açıkken seçici hiç çizilmez. Başka para birimiyle çalışan açık bir şube
varsa liste iki gruba ayrılır: **Türk lirası** grubunda Tümü ve Türk lirası şubeleri, ayrı grupta yabancı şube para birimi
rozetiyle (**Kenya şilini › Nairobi · KES**); öyle bir şube yokken çizim bugünküyle aynıdır ([Tümü ve para
birimi](#tümü-ve-para-birimi-p4-9-aralık-2026)).

Seçimin **tek kaynağı `laf_sube` çerezidir** (`chooseBranchScope`, httpOnly, bir yıl). Next'te `layout.tsx`
adresin sorgusunu almaz, yani seçici `?sube=`'yi kendi başına göremez; çerez olmasaydı kenar çubuğu ile sayfanın
içeriği ayrı şube gösterebilirdi. Bu yüzden paylaşılan bağlantıdaki `?sube=` açılışta çereze **benimsetilir** ve
adresten düşürülür (öteki sorgu alanları korunur): bağlantı yine çalışır, panelin tamamı tek seçimde kalır.

Her bağlantı **bir kez** benimsenir (`branchLinkStep`, src/lib/branches.ts; denetim 21 Kasım #22): seçicinin
hatırladığı anahtar bağlantının kendisidir (yol + sorgu), seçilen şube değil; adreste `?sube=` kalmayınca sıfırlanır.
`?sube=` çerezle aynı olsa da adresten düşer; sayfa içi yer (`#gecmis`) kalır. Böylece Bugün'deki Marina satırına ikinci kez basmak da Marina'yı açar
(arada seçiciden Tümü seçilmiş olsa bile) ve adreste kalmış eski bir `?sube=` seçiciden sonradan yapılan seçimi geri
almaz. Şubesi kilitli personelde `?sube=` benimsenmez (seçim zaten kişinin şubesinde).

Yazılı asistan da aynı seçimi yapabilir ("Marina'yı göster"): aynı eylem, aynı form koruması, Geri al önceki görünüm
([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 2.9).

**Şubelerle sınırlı yönetici** ([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)): seçicide yalnız kendi şubeleri vardır;
"Tümü" onların toplamıdır (altında "Şubelerinizin toplamı"). Tek şubelide seçici yoktur, müdür gibi şubesine kilitlidir.
Çerezdeki ya da `?sube=`'deki başka şube kabul edilmez; dışa aktarım ve muhasebe paketi de şube verilmese kendi şubelerinde
kalır.

Kaydedilmemiş **stok sayımı** varken seçici önce sorar (sayım formu şube değişince baştan kurulur): seçici iptal
edilebilir bir olay yayar (`BRANCH_LEAVE`, src/components/ui/leave-guard.ts), form onu ay seçici ve menü bağlantıları
gibi durdurur ve "Kaydedilmemiş sayım var" penceresini açar. "Kaydetmeden geç" `?sube=` bağlantısıyla geçer, seçici onu
çereze benimsetir. Yazılanlar bu cihazda o şubenin taslağında kalır; şubeye dönünce "Geri yükle" önerilir.

Seçim **yalnız görünümü süzer, yetki vermez**: her uç ayrıca `requireAdmin` / `requireUser` ile korunur.
Tanınmayan ya da pasife alınmış kimlik "Tümü"ye düşer (`parseBranchScope`), yani çerezde çöp duramaz.

Sunucuda seçim, oturum gibi istek kapsamlı okunur (`src/server/branch-scope.ts` › `currentBranchScope`, React
`cache` ile istek başına bir kez): okuma işlevlerinin imzasına şube parametresi eklenmez. **İstek dışında** (göç
betiği, arka plan işi, test) `cookies()` fırlar ve "Tümü"ye düşülür — betik bütün şubeleri görür.

### Silme ve Silinenler

Kurallar `src/lib/sube-silme.ts`'te, eylemler `src/server/actions/branches.ts`'te (`deleteBranch`, `moveBranchToTrash`,
`restoreBranch`); hepsi yalnız asıl yönetici, konsol oturumuyla (`requireAnaAdmin("subeSilme")`).

- **Hiç kaydı olmayan şube** bugünkü gibi tek onayla hemen silinir. Kayıt sayımı şube sütunu taşıyan her tablodan
  (`branchUsageCount`; perakende ürün geçmişi dahil). Sayım ve ayar bağı şube satırı kilitliyken yeniden sorulur: arada kayıt
  geldiyse şube silinmez, aşağıdaki yola geçer.
- **Kaydı olan şubede** `deleteBranch` hata vermez, "Silinenler'e taşıma gerekir" döner (`tasimaGerekir`, kayıt sayısı) ve
  Şube işlemleri'nin silme kartı üç adımı gösterir: (1) **Kayıtları indir** (dosya, aşağıda), (2) şubenin adını yaz
  (baştaki ve sondaki boşluk ile büyük-küçük harf farkı yok sayılır), (3) **Silinenler'e taşı**. Şube açıksa düğme kapalıdır:
  "Önce şubeyi kapatın" (kapatma kasa ve kurulum kodlarını ele alır). Sabit kayıt taşınmaz; başka şube bu şubenin ayarını
  kullanıyorsa ("Marina ile aynı") taşınmaz.
- **Silinenler'e taşıma** tek işlemde: şube satırı kilitlenir, kurallar kilidin altında yeniden sorulur, `branches.deleted_at`
  ve `deleted_by` yazılır, bekleyen kurulum kodları iptal olur; işlem geçmişine "Şube Silinenler'e taşındı". Silinen şube
  hep kapalıdır (veritabanı da denetler: `branches_deleted_closed_ck`).
- **Taşınmayan şube** (nedeni daha ilk adımda, kayıtlar indirilmeden yazar; işlemde yeniden sorulur):
  - **Kapanmış ayda para kaydı olan şube.** Silinen şube "Tümü"nden düşer, kapanmış ay ise değişmez
    (docs/DONEM-KAPANISI.md): taşınsaydı o ayın sağlaması "kapanıştan sonra değişti" derdi. Uyarı ayları sayar; yol ayı
    Ayarlar › Dönem kapanışı'ndan açmak ya da şubeyi kapalı bırakmaktır. Hangi tablolara bakıldığı `src/server/sube-kapali-ay.ts`'te
    (gün ya da ay taşıyan her şube tablosu orada sınıflı, testle denetlenir). Süren sabit gider (kira stopajı dahil), maaş ve
    yemek kartı o ay geçerli tutarıyla sayılır; şubenin sabit giderine Gelir-gider'de elle yazılmış hücre de sayılır. Yabancı
    para birimli şube "Tümü"de zaten olmadığı için bu kural ona uygulanmaz.
    Kapalı ay listesi kapanışla sıraya girerek okunur (`closedMonthsLocked`): taşıma sürerken ay kapanamaz.
    Kilit sırası para kaydınınkiyle aynıdır (`paraKaydiKilidi`: önce şube satırı, sonra dönem): o anda yazılan kayıt taşımadan
    önce bitiyorsa taşıma bekler ve onu görür (beklerken ay kapanışını durdurmaz); taşıma önce bittiyse kayıt Silinenler'deki şubeye yazılır, geri alınca görünür.
  - **Faturası olan şube** (şubeye yazılmış ya da şubenin Paraşüt hesabından gelmiş). Fatura işletmenin carisine ve vergisine
    bağlıdır, "Tümü"de kalır; şubenin cirosu düşüp faturası kalsaydı "Tümü"nün kârı yanlış çıkardı. Önce faturaların şubesi
    değiştirilir.
- **Silinen şubeye ne olur:** kütükte kalır (adı eski kayıtlarda okunur, para birimi "Tümü"nün süzgecine girer) ama hiçbir
  listede, seçicide ve kasada görünmez: konsolun Şubeler ve kasalar listesi, Genel durum, Lisans ve güncelleme, Asil yönetim
  panelinin Şubeler listesi ve Şube ayarları sayfası onu göstermez (`silinmemisler`). Kasa anahtarı hiçbir istekte geçmez
  (kapalı şubeninki geçer; `resolveForTills` silineni kapalılarla da okumaz). Para tutarları **"Tümü"den düşer**:
  `paraBranchWhere` yabancı para birimli şubelerle birlikte silinenleri de dışarıda bırakır (`tumuDisindakiSubeIdleri`);
  silinen yokken üretilen SQL bugünküyle bayt bayt aynıdır (`tests/para-kapsami.test.ts`). Para dışı kayıtlar (işlem geçmişi,
  bildirim günlüğü, personel listesi) "Tümü"de kapalı şubeninki gibi kalır; şubenin **ödemeleri** "Tümü"nün listesinden, zilden ve
  sabah e-postasından düşer (`loadUpcoming`). Stok defterinin gece işi silinen şubenin defterine
  dokunmaz; Paraşüt'ten gelen fatura tedarikçinin varsayılanı silinen şubeyse şubesiz açılır. Kişinin, ödemenin ya da
  kontrol listesinin bugünkü şubesi silinmişse seçicide "Ad (Silinenler'de)" diye kalır (kaydın bugünkü değeri; değiştirilince
  geri seçilmez, başka kişinin seçicisinde yoktur: `seciliKalanlar`). Şubenin **bekleyen personel istekleri** Onaylar'da,
  zilde, Bugün'ün Onaylar satırında, sabah e-postasında ve telefon bildiriminde görünmez, onay da ret de sunucuda reddedilir
  (`silinenSubeIstekleri`, `silinenSubeKarari`; [ONAYLAR.md](ONAYLAR.md) › Kurallar); istek değişmez, geri alınınca yeniden
  görünür. Karar şube satırını para kaydının kilidiyle tutar (önce şube satırı, sonra dönem): taşıma kararı ya da karar
  taşımayı bekler ve silinmeyi görür.
- **Silinenler'deki şube düzenlenmez ve açılmaz**: kimliği ve adı yeni şubeye verilmez ("Bu kimlik/ad Silinenler'deki bir
  şubede: önce geri alın ya da kalıcı silin").
- **Silinenler bölümü:** Şubeler ve kasalar sayfasının altında katlanır: ad, silinme tarihi, kalan gün, **Geri al**, **Kalıcı
  sil**. Silinen şubenin Şube işlemleri sayfası yalnız Silinenler durumunu gösterir (geri al, kalıcı sil, kayıtları yeniden
  indir).
- **30 gün** (`SILINENLER_GUN`): kayıtlar bu süre kesin durur ve geri alınır. Süre dolunca kendiliğinden silinmez (canlı veriyi
  kendiliğinden silen gece işi geri alınamaz); satır "Kalıcı silinebilir" der, kalıcı silmeyi asıl yönetici yapar (aşağıda;
  süre dolmadan da, aynı onayla).
- **Geri alma** (`restoreBranch`): silinme işareti boşalır, şube **kapalı** döner; yeniden açma Açık / kapalı kartından.
  Aynı adda silinmemiş şube varsa reddedilir ("önce onu yeniden adlandırın"). Şube Silinenler'deyken onun da kaydı olan bir ay
  kapandıysa o ay şubesiz mühürlenmiştir: geri almadan önce ay açılır (uyarı ayı söyler).

### Kalıcı silme

**Silinenler › Kalıcı sil** (`purgePreview`, `purgeBranch`; yalnız asıl yönetici, konsol oturumuyla). Yalnız Silinenler'deki,
sabit olmayan şube. Pencere açılınca önizleme gelir: engeller, silinecek ve boşalacak satır sayısı tablo tablo. Engel yoksa
"Geri alınamaz" uyarısı, kayıtları yeniden indirme bağlantısı ve şubenin adı (Silinenler'e taşımadaki gibi karşılaştırılır).
Silme tek işlemde: önce şube satırı, sonra dönem kilitlenir (taşımadaki sıra; ay arada kapanamaz), kurallar ve engeller kilidin
altında yeniden sorulur, şubenin satırları yabancı anahtar sırasıyla silinir, bağlar boşaltılır, sonra durum kayıtları, en sonda
şube satırı. O anda yazılan para kaydı ya önce biter ve silmede görülür (fatura silmeyi durdurur) ya da şube gittiği için
yazılmaz; sahipsiz satır kalmaz. Tablo başına sayılar işlem geçmişine yazılır ("Şube kalıcı silindi"). Silinen şubenin kimliği ve
adı yeniden kullanılabilir.

Şubenin sabit giderlerine Gelir-gider'de elle yazılmış hücreler de silinir (`pnl_entries`; kalsalardı "Silinmiş gider" diye
işletme geneline girip "Tümü"nün giderini artırırlardı). Şubenin personel istekleri (konusundan, yükünden ya da kaydından;
`subeninIstekleri`) silinir, bekleyen isteğin tuttuğu fotoğraf bırakılır; silinen personelin belge dosyaları (sağlık raporu …)
işlemden sonra depodan da silinir. Şubenin kayıtlarına (kasa raporu, kasadan çıkan, harcama, kontrol listesi cevabı, AsilPOS
gün sonunun rapor bekleyen fotoğrafları) bağlı fotoğraflar satırlar silinmeden toplanır; silmeden sonra hiçbir bağı kalmayan **bırakılır** (`FOTOGRAF_BAGLARI`,
`releasePhoto`: bağı kalkar, 7 gün sonra sabah işi dosyasıyla birlikte siler; işlemin içinde depoya gidilmez). Başka şubenin
ya da işletme genelinin kaydına (Cari'deki tedarikçi kaydı dahil) bağlı ya da bekleyen bir istekte tutulan fotoğraf kalır.
Önizleme bırakılacak fotoğrafları ayrı sayar (`birakilacakFoto`; pencere "N fotoğraf 7 gün sonra dosyasıyla silinir" diye
yazar, şube bağı boşalan kayıtlara katmaz); işlem geçmişi boşaltılanlarda `photos` diye sayar.

### Kalıcı silmenin kuralları

Her (tablo, sütun) `src/server/sube-kalici-silme.ts`'te bir kez sınıflanır:

| Sınıf | Neler |
|---|---|
| Silinir | Şubenin kendi verisi: kasa raporları ve düzeltmeleri, kasadan çıkanlar, sayımlar, harcamalar, sabit giderler, yatırımlar, personel kartları ve avansları, vardiyalar, hatırlatıcılar, özel günler, kontrol listeleri, ay satırları ve satış listeleri, kasa ve eski kasa günleri, stok girişleri ve sayımları, perakende kataloğu ve stok belgeleri, şube ayarları ve sürümleri, kurulum bağlantıları, platform anahtarları, menünün şube bağları, şube seçiliyken istenen fiyat önerileri, şubenin Paraşüt hesabının eşitleme günlüğü, asistanın onay bekleyen işlemleri, gönderim günlüğünde azalan ürün haberinin şubeye ait numaraları; **durum kayıtları** (sonraki bölüm) |
| Boşaltılır | Şubenin kayıtlarına (AsilPOS gün sonunun rapor bekleyen fotoğrafları dahil) bağlı, başka bağı kalmayan fotoğraflar (bırakılır, 7 gün sonra dosyasıyla silinir); personel hesabının şubesi (hesap silinmez: şubesiz ve pasif olur, oturumu düşer); yöneticinin şubesi (hesap açık kalır, oturumu sürer); asistanın yaptığı işlerin şubesi ve geri alma kopyası (iş geçmişte kalır, geri alınamaz); sesli görüşmenin ekran şubesi (görüşme, dökümü ve harcaması kalır; şubesi boş görüşmeyle sesle iş yapılmaz); tedarikçinin varsayılan şubesi; bildirim alıcısının şube listesi (liste boşalırsa alıcı pasif olur, çünkü boş liste "bütün şubeler" demek); işlem geçmişi ve gönderim günlüğünün şubesi (veritabanı boşaltır) |
| Engel (silme durur, ne yapılacağı yazılı) | Kapanmış ayda para kaydı (şube Silinenler'deyken kapanan ay da: ay açılmadan kalıcı silinmez); şubenin ya da Paraşüt hesabının faturaları; Tedarikçiler'deki borca bağlı harcama; şubenin kasasından ödenen tedarikçi kaydı (Cari); şubeler arası transfer (iptal edilmişi değil); başka şubenin bu şubenin şablonuyla açtığı kontrol listesi; başka şubenin bu şubenin ayarına bağı; müdür hesabı; başka şubenin ya da işletme genelinin bu şubenin kasadan çıkanına bağlı harcaması; başka şubenin stok belgesinde ya da içe aktarmasında bu şubenin kataloğu; **sürekli stok defteri** |

Engeli kaldırmak için şube geri alınır, kayıt düzeltilir (faturanın şubesi değiştirilir, ödeme ayrılır …), şube yeniden
Silinenler'e taşınır. Sürekli stok defteri bilerek yalnız eklenir (veritabanı dönemi, hareketi ve mührü silmeyi reddeder;
[STOK-DEFTERI.md](STOK-DEFTERI.md)): defteri olan şube kalıcı silinmez, Silinenler'de kalır (MANTIKSIZLAR.md › Aday).

### Kalıcı silme: durum kayıtları ve kapsam kilidi

**Durum kayıtları** (`src/server/sube-durumu.ts`): `integration_state`'te şubenin kimliğini taşıyan kayıtlar veritabanı bağıyla
silinmez, ayrı listededir. Silinenler: şubenin kendi Paraşüt hesabı (ayarları, oturumu, yarım bağlantısı, eşitleme imleçleri),
kasanın durumu, kaydı, sürümü, menüsü, yerel ürünleri ve stoğu, ilk personelin PIN'leri, sabitlenen fiyatların kaydı, yabancı şubenin haftalık özet geçmişi. İşletme geneli
kayıtlardan (satış listelerinin son günü, anahtar değişimi raporu, silinen Paraşüt faturaları) yalnız şubenin parçası çıkar; başka
hesaptan silinmiş faturanın kopyası kalır, şubesi boşalır. Sitenin online cirosu (`site_sales_sube:`) işletmenindir, durur. Kaydı
olmayan şubenin hemen silinmesi de bu kurallardan geçer (`kaliciSilmeUygula`): aynı kimlikle yeniden açılan şube eskisinin
Paraşüt oturumunu, kasa kaydını, POS oranını, bildirim alıcısını ya da asistan işini devralmaz. Şubenin Paraşüt eşitlemesi
sürüyorsa silme durur, bitince yapılır.

Kapsam kilitli: `tests/sube-kalici-silme-db.test.ts` pg_catalog'a bakar; şubeye yabancı anahtar veren ya da şube sütunu
(`kapsam` ve `account` dahil) taşıyan her tablo ve silinen tablolara yabancı anahtar veren her bağ kurallarda olmalı, silinen
tablolardan dışarı giden bağların hedefi gerekçeli olmalı (`DISARIYA_BAGLAR`), kısıtlı çocuk ebeveyninden önce silinmeli. Şube
kimliğiyle kurulan `integration_state` anahtarlarını da kaynakta tarar. Metnin içindeki bağı (`fixed:12`, `p:bodrum:34`) katalog
göstermez: bunlar kurallarda `metin` diye işaretli ve elle eklenir. Yeni tablo ya da anahtar bir karar ister. Aynı test dolu bir
şubeyi siler ve Tuzla'nın, Marina'nın ve şubesiz satırların izinin (md5) değişmediğini, her engelin tek başına reddettiğini gösterir (`SUBE_KALICI_SILME_TEST_DATABASE_URL`).

### Dışa aktarma (şubenin kayıtları)

**Kayıtları indir:** `GET /yonetim/sube-kayitlari?id=<şube>` (rota işleyicisi `src/app/yonetim/sube-kayitlari/route.ts`;
yalnız asıl yönetici, konsol oturumuyla; başka bir siteden açılan istek reddedilir). Dosya `sube-<id>-<YYYY-MM-DD>.json`:
`{ surum: 1, olusturuldu, sube, tablolar: { <tablo>: [satırlar] }, satirSayilari: { <tablo>: n }, durum: { <anahtar>: değer }, tamam: true }`; satırlar veritabanının sütun adlarıyla. İçinde
şubeye yabancı anahtar ya da şube sütunu taşıyan her tablonun şubeye ait satırları (ayar sürümleri, bildirim alıcısının
şube listesi dahil) ve bunların çocukları (kasa raporunun fotoğraf ve düzeltme satırları, faturanın alt satırları, kontrol
listesinin cevapları, personelin avans, belge ve sürümleri, stok belgesinin satırları, kasadan çıkana bağlı cari kaydı), şubenin sabit giderine elle
yazılmış hücreler, Paraşüt hesabının ürün eşlemeleri ve personel istekleri var;
liste `src/lib/sube-disa-aktarma.ts`'te, kapsamı `tests/sube-silinenler-db.test.ts` veritabanına karşı denetler. **Sırlar
dosyaya girmez:** kasa anahtarı (şube ayarının şifreli alanları), platform anahtarları, kurulum kodunun özeti, parola özeti,
iki adımlı doğrulamanın sırrı ve kurtarma kodları (bu sütunlar veritabanından hiç okunmaz); `durum`dan Paraşüt ayarı, oturumu ve
ilk personelin PIN'leri (yedeğe girmeyen kayıtlar). **Kişisel hatırlatıcı** şubenin değil kişinindir: müdürün asistanla kurduğu ya da
değiştirdiği hatırlatıcının işlem kaydı (`assistant_ops`, `hatirlaticim_*`) ve onu taşıyan çok adımlı planın kendi satırı
dosyaya girmez, planın öteki adımları girer. Fatura belgesinin dosyası yerine
boyutu girer (`data_boyut`). Dosya akışla yazılır (tablo tablo, sayfalı okuma; bellekte toplanmaz) ve bütünü tek bir salt okur
işlemin anlık görüntüsünden gelir (REPEATABLE READ): indirme sürerken gün gönderen kasa satır kaydırmaz. `tamam` en sondadır:
yarıda kesilen dosya geçerli JSON değildir. Biten indirme işlem geçmişine yazılır ("Şube kayıtları indirildi"). Sunucu indirmeyi
taşımanın şartı yapmaz (indirme kanıtlanamaz); ekran indirmeden taşıtmaz.

Testler: `tests/sube-silme.test.ts`, `tests/sube-disa-aktarma.test.ts`, `tests/sube-silinenler-db.test.ts`
(`SUBE_SILINENLER_TEST_DATABASE_URL`).

### Tümü ve para birimi (P4, 9 Aralık 2026)

"Tümü" **yalnız ana para birimindeki** (`ANA_PARA_BIRIMI`, Türk lirası) şubeleri toplar: başka para birimiyle çalışan
şubenin (Kenya şilini) tutarı lira diye toplanmaz, şube listelerine karışmaz. O şube seçiliyken yalnız kendi verisi
görünür. Kenya şubesi 15 Aralık 2026'dan beri açılabilir (P9, `SUBE_ACILABILIR_PARA_BIRIMLERI`); öyle bir şube varken
de Tuzla'nın, Marina'nın ve "Tümü"nün çıktısı aynıdır (`tests/para-altin*.test.ts`).

| Ne | Kural |
| --- | --- |
| Para tabloları (kasa raporu, gün özeti ve satırları, günlük ve aylık satış, ay satırı, gider, sabit gider, yatırım, zayi, kasadan çıkan, kasa sayımı, avans, stok sayımı ve değeri, Gelir-gider'in personel gideri) | `paraBranchWhere` / `paraBranchWhereWithShared` / `currentParaBranchWhere` (src/server/branch-scope.ts). "Tümü"de şubesiz (işletme geneli) kayıtlar ve Türk lirası şubeleri, **pasif Türk lirası şubesi dahil** (pasif şubenin parası işletmenindir); yabancı para birimli şube (pasif de) hariç. Tek şube seçiliyken o şube |
| Yabancı şube seçiliyken | Yalnız o şubenin kaydı; işletme geneli (şubesiz, Türk lirası sayılan) kayıt görünmez (`paraBranchWhereWithShared`, `sharedShownFor` false). Firma kipi yok: `areaScope` ve `viewScope` "Tümü"ye dönmez, çip ve "N ekran firma geneli" işareti çizilmez. Gelir-gider modelinde de: elle yazılan hücreler (pnl_entries şubesizdir) ve silinmiş kalemin hücresi girmez, yalnız şubenin kendi sabit giderinin hücreleri; "İşletme geneli payı (bilgi)" satırı kip ne olursa olsun tutarsız (`sharedCostsHidden`); işletmenin ayları (`companyMonths`) okunmaz |
| Para DIŞI tablolar | `branchWhere` / `branchWhereWithShared` değişmedi: denetim kaydı, bildirim günlüğü, personel listesi (belgeler, vardiya), vardiya, özel ve kapalı günler "Tümü"de yabancı şubeyi de gösterir |
| Şube listesi üstünden toplayanlar | `toplamaSubeleri()` (src/lib/branches.ts: kasalı şubeler ∩ ana para birimi) ve `kapsamKasalari(scope, …)` ("Tümü"de toplamaSubeleri, tek şubede o şube): Gelir-gider modeli, Genel bakış içgörüleri, Bugün, Şubelerde gün, şube karşılaştırma, kıyas, nakit planı, zil, İşçilik/ciro, kayıp önleme, sayım ilerlemesi, kritik stok kartı, Kasa raporunun "Tümü"sü, Gelir-gider'in şube kırılımı |
| Yabancı şube yokken | Hiçbir sorguya koşul eklenmez: üretilen SQL bugünküyle aynı (yabancı şube kimlikleri istek başına okunan şube kütüğünden; alt sorgu yok). Taban dalla karşılaştırma: Gelir-gider modeli, şube karşılaştırma, kasa satırları, kıyas, kayıp önleme, avanslar; üç kapsamda 762 veri sorgusu aynı. Şube kütüğü çizim geçişi başına bir kez okunur (`currentBranches`: `cookies()`'in verdiği çerez kabına bağlı, React `cache`'in tekilleştirmediği zilde ve sunucu eylemlerinde de). Next bir istekte birden çok kap kurabilir: belge isteğinde bazı sayfaları (Genel bakış, Nakit planı) çalışma anı ön getirmesi için ikinci kez çizer, eylem ile ardından gelen yeniden çizim ve rota işleyicisi ile `after()` ayrı kaplardır; her kap kütüğü bir kez okur (fazladan okuma, bayat okuma yok). Şube yazan eylem `kutukDegisti` der: eylemin kendi içinde yazımdan sonraki okumalar için (yeniden çizimin kabını Next zaten yeniler). Tek şube seçiliyken para koşulu kütük okumaz (`paraKutugu`); taban dalla kütük okuması Bugün, İşçilik, şube karşılaştırma ve zilde aynı ya da bir fazla, Genel bakış ve Nakit planının belge isteğinde iki fazla |
| Şube başına teslim | Ay sonu sayım bildirimi ve şubeye bağlı alıcının sayım satırı bütün kasalarla okunur (`countProgressByBranch(…, { yabanci: true })`): yabancı para birimli şubenin kendi bildirimi düşmez; zilin ve sabah e-postasının "Tümü" satırları ana para birimindekiler |
| Ekran dışı çıktılar (P6) | Aşağıdaki bölüm: e-postalar, Claude bağlantısı, panel ve sesli asistan, işlem kartları, dışa aktarım ve muhasebe paketi aynı kurala geçti; kaynakta P6'yı bekleyen işaret kalmadı (`// para-kapsamı: P6`) |

Kaynak taraması `tests/para-kapsami.test.ts`: para tablosundan okuyan her sorgu para yardımcısından geçer, tek şubeyi ya da
kaydı okur ya da gerekçeli `// para-kapsamı:` işareti taşır. Kolu boş tek şube koşulu (`scope === ALL_BRANCHES ? undefined
: eq(…)`, `herkes ? undefined : eq(…)`) tek şube sayılmaz: "Tümü"de koşulsuzdur; şube kimliği listesiyle okuma
(`inArray(branchId, …)`) her dosyada işaret ister. Toplayan dosyalarda `tillBranches`, satır içi `kind === "fiziksel"`
süzgeci ve para tablosunu `inArray(branchId)` ile okumak yasak; `branchWhere` (takma adla içe aktarılsa da) para tablosunda
kullanılmaz. Kasadan çıkan isteğinin olası tekrar araması da isteğin para birimiyledir: Türk lirası isteğinde yabancı
şubenin satırı, yabancı şubenin isteğinde işletme geneli gider tekrar sayılmaz. Veritabanında para kapsamı testleri ve Kenya
altınları denetler (`tests/para-kapsami-db.test.ts`, `tests/para-kapsami-yok-db.test.ts`, `tests/para-altin-kenya-*-db.test.ts`).

**Toplamda olmayan şube söylenir:** "Tümü" seçiliyken Genel bakış, Kasa raporu ve Raporlar'da dönem satırının altında "Toplamda
yok: Nairobi (Kenya şilini)" yazar; ada basınca o şube seçilir (`ToplamdaYok`): aynı ekran, orada kapalıysa (Şube
karşılaştırma, İşçilik / ciro) şubenin Genel bakış'ı açılır. Yalnız açık bir yabancı para birimli şube varken ve onu
görebilen kişide. Kaçak raporu da yazar (0.177.0): orada toplam yerine şube sorulur, satır sorulmayan mağazanın kendi
raporunu açar.

### Ekran dışı çıktılar (P6, 9 Aralık 2026)

E-postalar, Claude bağlantısının (MCP) ve asistanın araçları, asistanın işlem kartları, indirilen dosyalar ve cihaz
bildirimleri ekranların kuralına uyar. Ekranlarda P3'ün kaydı (`src/lib/ekran-para.ts`) neyse, burada `src/lib/cikti-para.ts`
odur: her çıktı `parasiz` (tutar taşımaz), `para` (tutar taşır, henüz biçimleyiciye geçmedi) ya da `hazir` (geçti; bugün
boş) sınıfındadır. Tek okuma noktası `yabanciKapsamKapali(çıktı, kapsam, şubeler)`: kapalıysa kullanıcıya dönük metin,
değilse boş. P8 ve P10 bir çıktıyı açarken yalnız kaydını `hazir` yapar.

| Ne | "Tümü" ve işletme geneli | Yabancı para birimli şubenin kapsamında |
| --- | --- | --- |
| Sabah özeti | Alıcı grupları ve "bütün şubeler" ölçüsü ana para birimindeki kasalarla (`toplamaSubeleri`): [Tuzla, Marina]'ya bağlı alıcı firmaya giden e-postada kalır. Kasadan faturalı alımlar da ana para birimindeki kasalarınki | Yabancı şubeye bağlı alıcıya e-posta gitmez; bildirim günlüğüne "Atlandı: …" yazılır (günde ve alıcı başına bir satır) ve Hatırlatıcılar'daki satırda görünür ([BILDIRIMLER.md](BILDIRIMLER.md#başka-para-birimli-şubenin-alıcısı)). Önizleme açılmaz |
| Haftalık özet | İşletme geneli; şube listeleri ve kasa fiyatı maddesi ana para birimindeki kasalarla. Alıcıları yöneticiler, şubeye bağlı değil | Şube kapsamı yok |
| Claude bağlantısı ve panel asistanı | Şube listeleri ve "hangi şube" soruları ana para birimindeki kasalarla ("Nairobi 0", "eksik gün · Nairobi" çıkmaz). Para dışı araç (vardiya) bütün şubeleri gösterir | Tutar taşıyan araç çalışmaz: yanıt `{ kapsam, kapali }`, tek metin, hiçbir tutar. Şube seçiliyken de, şube adıyla sorulduğunda da. Asistanın sistem metni `kapali`yı kullanıcıya aktarmasını söyler. Eldeki stok ve mal girişleri yalnız yöneticinin görünümünde tutar taşır: müdür ve personel tutarsız görünümü (biten ve azalan malzemenin adı ve durumu, tutarsız giriş listesi) o şubede de alır |
| Sesli asistan | Claude bağlantısının ve panel asistanının araçlarıyla aynı | Uçtaki ortak kapı: belirtecin kapsamı yabancıysa ya da istenen şubenin adının tutabileceği şubelerden biri (kimlik ya da ad, büyük küçük harf fark etmez, başıyla da) yabancıysa tutar taşıyan araç çalışmaz, yanıt `{ kapsam, kapali }`. Sesli asistanın kendi araçlarında aracın çözdüğü şube ikinci kez sorulur: çözücüler ayrışsa da tutar okunmaz |
| İşlem kartları | "Hangi şube" sorusu ana para birimindeki kasalarla; para dışı kart (vardiya) bütün şubeleri sorar. Ürün fiyatı kartının kasaları ve şube fiyatları ana para birimindeki şubelerin | Tutar taşıyan kart açılmaz (kapalı metin asistana döner, kart "₺" göstermez); yazımı P3 zaten reddeder. Vardiya ve Tükendi kartları açık |
| Dışa aktarım ve muhasebe paketi | Ana para birimindeki şubelerin ve işletme geneli kayıtların (`paraBranchWhere`) | Ekranda bağlantı yerine kapalı metin: Genel bakış'ın "Dışa aktar"ı, Ayarlar › Yedek'in şube dosyası ve Muhasebe paketi'nin şube paketi kapıyı kendileri sorar (bağlantılar `download` taşır, tarayıcı ucun açıklamasını göstermez, başarısız bir indirme başlatır). Uç da reddeder: 409 ve düz metin açıklama, dosya yok (açıklamalı bir .xlsx başarılı indirme sanılırdı). "Bütün şubeler" bağlantısı açık. Muhasebe paketi perakende şubede ekranda zaten gizli (KP-10) |
| Kasa raporu e-postası (P8a) | Değişmedi | Raporun şubesinin para biriminde gider (KES kuruşsuz; "₺" ve "TL" yok): elle rapor, yeniden gönderim ve deneme e-postası açık |
| Zil (P8b-3) | Değişmedi; yabancı şubenin satırı (kasa isteği) satırın şubesinin para biriminde | Kasa satırları şubenin para biriminde; kasa isteğinin satırı da (0.136.0); kapalı ekrana (Ödemeler, Faturalar, Komisyon …) giden satır ve maliyet modelinin satırları (uyarılar, ay sonu, zam) yok |
| Asistanın Bugün özeti, bekleyen işleri ve gün sonu (P8b-3) | Değişmedi | Açık: Bugün ve zil gibi süzülür, tutarlar şubenin para biriminde (gün sonu kaynağı "Tutarlar KES"); sesli asistan "5.260 Kenya şilini" okur |
| Hazır ekranların okuma araçları (PN08) | Değişmedi | Açık, şubenin para biriminde: ay özeti (Genel bakış ve Gelir-gider'in rakamları; kâr kayıtlı giderlerle), kasa raporları, günlük satışlar, AsilPOS durumu; sesli asistanın gelir-gideri (mal maliyeti yok), kaçak raporu (yalnız miktar), zayi ve hatırlatıcıları (yalnız şubenin kendi kaydı). [PARA-BICIMI.md](PARA-BICIMI.md) |
| Gün sonu e-postaları (P8b-3, P12) | Değişmedi | Günün şubesinin para biriminde (gün sonu, personelin, Pavo, fotoğraf). P12'den beri yabancı şubenin AsilPOS günü kabul edilir (`GUN_KABUL_PARA_BIRIMLERI` = şube açılabilen para birimleri): gün sonu e-postası gider, Pavo ve yazarkasa gelmediyse boşluk diye yazılmaz |
| Öteki gönderenler | Davet, cihaz, sistem uyarısı, kontrol listesi, vardiya, sayım, sipariş ve onay bildirimleri tutar taşımaz (`parasiz`); karaoke hatırlatması yalnız karaoke özelliği olan şubede | Kayıtta |

Yabancı şube yokken bu dosyaların ürettiği SQL taban dalla aynıdır: Türkiye altınının bütün kataloğu (MCP, asistan, işlem
kartları, muhasebe paketi, dışa aktarım, haftalık ve sabah özeti dahil) üç kapsamda 12.529 sorgu, küme olarak aynı.
Kaynak taraması `tests/cikti-para.test.ts`: her araç, işlem kartı, belge döndüren uç ve gönderen dosya kayıtta; tutar
taşıyan her aracın kapısı kendi kaydıyla çağrılır; kapalı metin rakam, "₺" ve "TL" yazmaz. Veritabanında
`tests/para-cikti-db.test.ts` ve Kenya altınları (iki listede de değişen satır yok; vardiyanın "Tümü"de Nairobi'yi
göstermesi para dışı ve doğrudur, ayrıca denetlenir).

### Ad eşlemesi ve yabancı şube (P7, 11 Aralık 2026)

Kasanın satış satırı ürüne dört adımla bağlanır: kasanın hizmet işareti, satış kalemi, site menüsü kimliği, ad hafızası
(`pos_mappings`). Bağlanan ürünün reçetesi stoktan düşer, maliyeti ve kârı ondan okunur. Paneldeki ürünler ve reçeteleri
Türkiye'nin kafe kataloğudur; **başka para birimiyle çalışan şubenin satış satırı hiçbir yoldan bu ürünlere bağlanmaz**.
Kenya'da kasada "Espresso" satılsa da Tuzla'nın Espresso'suna, reçetesine ve maliyetine bağlanmaz; satır ürünsüz kalır,
stoktan bir şey düşmez. Mağaza kasasının panelden gelen ürünü ise (KP-20b, 17 Aralık 2026) satırda perakende kimliğiyle gelir
ve yalnız kendi şubesinin perakende kataloğuna bağlanır; o satır panelin ürününe hiçbir şubede bağlanmaz
([ASILPOS.md](ASILPOS.md) › Gün sonu › Mağaza satırı).

| Yol | Kural |
| --- | --- |
| Gün sonu gelişi (kalem, site, ad adımları) | Yabancı şubenin satırı hiçbir adımdan geçmez. Kasanın kendi hizmet işareti (karaoke gibi) korunur: ürün bağı değildir. Kalem ve site adımı da atlanır, çünkü ikisi de Türkiye ürününe (reçetesiyle) götürür; satırın kalem ve menü kimliği yine saklanır |
| Ad hafızasının geriye dönük uygulanması | Türkiye satırından öğrenilen eşleme (Satışlar'da seçim, "Önerileri uygula", ürün kartı, Kasada var) yalnız ana para birimindeki şubelerin satırlarına yayılır; site bağının ve yeni ürün açmanın yayılması da öyle |
| Elle bağlama | Yabancı şubenin satırına ürün, "hizmet" ya da "eşleşmeyi kaldır" yazılmaz; yalnız o şubede geçen bir adı eşlemek, onu ürün açarak bağlamak, siteden ürün açmak, Kasada var'dan panele almak ya da yerel ürüne bağlamak da reddedilir. Ret metni: "Nairobi başka para birimiyle (KES) çalışıyor; satışları paneldeki ürünlere bağlanmaz, kasanın gönderdiği kimlikle şubenin kataloğuna bağlanır." (rakamsız, "₺" ve "TL" yok). Aynı istekte Türkiye satırı da varsa istek bütün olarak reddedilir |
| Satışlar'da elle girilen satır (P10a, 0.90.0) | Yabancı şubede yazılır (şubenin para biriminde, KES kuruşsuz) ama ad hafızası uygulanmaz: satır ürünsüz kalır. Ürün seçici ve "Yeni ürün aç" o şubede yok |
| Ad hem Türkiye'de hem yabancı şubede geçiyorsa | Eşleme yazılır (hafıza işletme genelidir) ama yalnız Türkiye satırlarına uygulanır |
| Okurken çözümleme | Kasa ikramı ve stok defteri saklanan bağı olmayan satırı okurken çözer: yabancı şubede çözmez. "Tümü"de iki kasa birlikte okunsa da Nairobi'nin satırı Tuzla'nın ürününe düşmez. "Eski ürün" işareti de yabancı şubenin satırında okunmaz: AsilPOS kartı, veri kümesi, asistan ve stok defteri o satırı eşleşmemiş sayar |
| Kasada var | "Tümü"de listede ve sayaçta yalnız ana para birimindeki kasaların ürünleri (`kapsamKasalari`) |
| Ad hafızası | `pos_mappings` işletme geneli kalır (şube sütunu yok, göç yok); "eski ürün" işareti de öyle: Marina'da denince Tuzla'da da geçer, geri alınınca ikisinde de kalkar |

Kural tek yerde, şubenin para birimindedir: para birimi Türk lirası olan (ya da boş bırakılan) şubenin satırı bağlanır,
başka para birimiyle çalışanınki bağlanmaz. Satırı ürüne bağlayan her yol aynı kapıdan geçer. Kural yalnız yabancı şubenin
satırına dokunur (o şubenin günü P12'den beri kabul edilir; satırları ürünsüz kalır, Ayarlar › AsilPOS kartı bağlanmayan
adlar listesini göstermez): Tuzla, Marina ve "Tümü"de hiçbir ekran, rakam ya da bağ değişmedi.

"Eski ürün: tahmini maliyetle bırak" ad hafızasına istekteki adı yazar. Ad eski kasa satırının adından farklı olsa da (sayfa
bayatken satır başka sekmede yeniden adlandırılmışsa) Tuzla ve Marina'da önceki gibi kabul edilir; yalnız yabancı şubede
geçen bir ad Türkiye satırının üstünden "eski ürün" yapılamaz. "Yeni ürün aç" satırın kendi adını hatırlar.

### Ad eşlemesi: kapılar, okuma sayısı ve testler (teknik)

Kural `urunBaglanir(şube)` (src/lib/ad-esleme.ts, `anaParaSubesi` üstüne). Satır yazan yolların kapıları
`yabanciSubeler`, `yabanciHaric`, `yabanciSatirReddi` ve `yalnizYabancidaGecen` (src/server/asilpos/ad-esleme.ts).
Yabancı şube yokken `yabanciHaric` koşul eklemez: Tuzla, Marina ve "Tümü"nün sorguları ve sonuçları taban dalla aynıdır.
Eklenen yalnız şube kütüğü okumalarıdır (`tests/ad-esleme-sorgu-db.test.ts` sayar):

- satırı bağlayan her veritabanı işleminde bir kez (toplu öneride satır başına değil). "Panelde ürün aç (siteden)" üç işlem
  açar (kapı, ürünün açılışı, ad hafızası): üç okuma, "Tümü"de para koşuluyla bir okuma daha;
- Kasada var'ın Bağla ve Panele al'ı işlemden önceki kapıda bir kez daha (toplam iki);
- gün alımında şubenin para birimi bir kez;
- kasa ikramını kütük verilmeden okuyan çağrıda bir kez, tek kasa verilse de (stok defteri, stok tahmini, AsilPOS durumu,
  günün ikramı; istekte kütük önbellektedir). Veri kümesi kendi kütüğünü verir, onun ikram okuması kütüğe gitmez.

Testler: `tests/ad-esleme-db.test.ts` bugünkü Tuzla ve Marina davranışını sabitler (taban dalda da geçer),
`tests/ad-esleme-yabanci-db.test.ts` Kenya şubesiyle bütün yolları dener, `tests/ad-esleme-sorgu-db.test.ts` yukarıdaki
okuma sayılarını denetler, `tests/ad-esleme.test.ts` kaynağı tarar: ürüne bağ yazan her dosya ve işlev kapıdan geçer, okurken
çözen her dosya `urunBaglanir`'ı sorar, "eski ürün" işaretini okuyan dosyalar bilinen listededir ve şubenin para birimine bakar, kaynakta `para-kapsamı: P7` işareti kalmadı.

### Telefonda üst çubuk

Sahibin isteği (Dalga 2, 25 Kasım 2026): "Telefonda üst çubukta hangi şubenin görüldüğü yazsın." Seçici telefonda
çekmecenin içinde kaldığı için hangi şubenin rakamlarına bakıldığı ekranda görünmüyordu. Artık telefon ve tablette
üst çubukta sayfa başlığının altında seçili kapsamın adı durur (dükkân simgesiyle): "Tümü", "Tuzla", "Marina". Şubeye
dokununca seçicinin durduğu çekmece açılır. Şubesi kilitli personelde yalnız şubenin adı yazar (dokunulmaz). Tek şube
açıkken satır yoktur (seçici de çizilmez). Kural `topBarBranchLabel` (src/lib/branches.ts), çizim
`src/components/panel/sidebar.tsx`; test `tests/ust-cubuk-sube.test.ts`. Masaüstünde seçici zaten kenar çubuğunda görünür.

### Neyi süzer, neyi süzmez

Kim hangi şubeyi görür:

| | Asıl yönetici ve bütün şubeleri gören yönetici | Şubelerle sınırlı yönetici | Müdür ve şubesi olan personel |
|---|---|---|---|
| Seçici | Bütün şubeler ve "Tümü" | Kendi şubeleri; "Tümü" onların toplamı | Yok: kendi şubesi |
| Şubeli kayıt | Hepsi | Kendi şubelerinin | Kendi şubesinin |
| İşletme geneli (şubesiz) kayıt | Hepsi | Yalnız bütün Türk lirası şubeleri onunsa | Bugünkü rol kuralı |
| Bütün şubelere uygulanan kayıt (şubesiz kapalı gün, ortak kontrol listesi) | Okur, yazar | Okur, yazmaz | Bugünkü rol kuralı |

Süzülen (dalga 3 ile hepsi): kasa raporu, gün özeti, eski kasa kaydı, AsilPOS gün sonu, ay satırı, satış satırı, personel,
stok sayımı, zayi — yani **görünümler**. Harcama ve sabit gider tek şube seçiliyken **o şubenin ve işletme genelinin**
kalemleriyle gelir (`branchWhereWithShared`): kira, muhasebe, abonelik hiçbir şubede kaybolmaz. laffogato.net'in online
satışı "Tümü"de ve online kanal seçiliyken okunur, fiziksel şubede yoktur.

**İşletme geneli okumalar** seçiciden bağımsız, hep "Tümü"yle okur (`withBranchScope(ALL_BRANCHES, …)` ya da
`loadModel({ scope: ALL_BRANCHES })`): Ayarlar'daki geri yüklenebilir tam yedek, nakit açılış bakiyesi, firmaya giden
sabah ve haftalık e-postası (aylık muhasebe paketi e-postası 4 Aralık 2026'da kaldırıldı). Para ve
beyan işletmenindir ([Her zaman firma geneli](#her-zaman-firma-geneli-ayarı-yok)). Şube kapsamı C'de bilerek firma geneli
kalan ekranlar başlığın altında "Marina seçili: bu ekran firma geneli" notunu gösteriyordu (`CompanyWideNotice`); 27
Kasım'dan beri (şube ayrımı) hepsi kişinin şube görünümüyle okur: şube kipinde yalnız şubenin ve işletme genelinin
kayıtları, firma kipinde bugünkü gibi firmanın tamamı; not yerine ekranın çipi. **Ödemeler, Nakit planı, Tedarikçiler ve Komisyon** parça 4'te
([Alanlar: Ödemeler, Nakit planı, Tedarikçiler, Komisyon](#alanlar-ödemeler-nakit-planı-tedarikçiler-komisyon-parça-4)),
**Tutarlılık** ve **stok değeri** (sayım tutarı, Ayarlar › Stok değerleme önizlemesi) parça 5'te ([Alanlar: Tutarlılık,
Mutabakat, Stok değeri](#alanlar-tutarlılık-mutabakat-stok-değeri-parça-5)); parça 5'in Mutabakat alanı bölümle birlikte
28 Kasım 2026'da kalktı ([arsiv/MUTABAKAT.md](arsiv/MUTABAKAT.md)).
**Vergi** şubeye bölünmez (sahibin kararı 27 Kasım 2026, [Vergi şubeye
bölünmez](#vergi-şubeye-bölünmez-sahibin-kararı-27-kasım-2026)); aynı gün Vergi bölümü tümden kaldırıldı (vergiyi
muhasebeci yürütüyor; [arsiv/VERGI.md](arsiv/VERGI.md)), "bu ekran firma geneli" notu da onunla kalktı. 14 Aralık
2026'da gelen sade Vergi ekranı da firma geneli: şube seçimi hesabı değiştirmez ([VERGI.md](VERGI.md)).
Paraşüt ekranı ve Faturalar firma geneli değildir (25 Kasım 2026): seçili şubenin
Paraşüt hesabını ve faturalarını gösterir ([Faturanın şubesi](#faturanın-şubesi-25-kasım-2026)). Genel bakış'ın ve (parça
6'dan beri) Ayarlar'ın **Dışa aktar** düğmesi şube seçiliyken ekranın şubesini gönderir (`?sube=`; Ayarlar'da yanında
"Bütün şubeler"): satış, kasa, personel ve giderler o şubenin, öbür sekmeler alanlarının kipiyle ([parça
6](#alanlar-şubeleri-yan-yana-i̇şletme-geneli-giderler-dışa-aktarım-parça-6)); dosyanın ilk sayfası (Nasıl Okunur) kapsamı
ve kipleri yazar, dosya adı şubeyle biter.

### Raporlar, Komisyon ve e-postalar hangi şubeyle okur

**Raporlar** (26 Kasım 2026, [RAPORLAR.md](RAPORLAR.md)) "Tümü"de **şube şube** okur: her açık fiziksel şube kendi
görünümüyle (`loadModel({ scope: şube })`; Gelir-gider'de o şube seçiliyken görünen rakamlar). 27 Kasım'dan beri Şube
karşılaştırma, İşçilik / ciro ve Bugün'ün "Şubelerde gün" kartı **Şubeleri yan yana** alanının kipiyle: varsayılan yalnız
seçili şube, "Yan yana" kipinde bütün şubeler ([parça 6](#alanlar-şubeleri-yan-yana-i̇şletme-geneli-giderler-dışa-aktarım-parça-6)). **Kayıp önleme** 27 Kasım'dan beri seçimle
okur, **Kaçak raporu** seçili şubenin (Tuzla ve Marina aynı kuralla, kendi verisiyle; "Tümü"de ya da online kanalda iki
kasa açıkken şube sorulur; geçiş günü olmayan şubede "Bu şube için tahmini stok yok"): [Şube ayrımı › Ayarsız sızıntılar](#ayarsız-sızıntılar-parça-2).

**Komisyon & hakediş** (23 Kasım 2026, [KOMISYON.md](KOMISYON.md) › Şube): satış seçili şubenin kasa raporlarından,
AsilPOS'undan ve eski kasa kaydından; komisyon faturaları, oran ve hakediş işletmenin (faturalar şubeye bölünmez). Şube
seçiliyken ekran işletmenin raporunu gösterir ve üstte şubenin payını (şube satışı × işletmenin oranı) notuyla ekler.
Şubenin satışı "Tümü"nün kuralıyla sayılır: eski kasada kalan şubenin Z'si de geçiş ayından itibaren tek kanala yazılmaz
(föyde markası olan kanalına, kalan markası belirsiz), sonradan açılan şubenin açılış ayı yarım sayılmaz, elle yazılan
ekstre satışı (işletmenin) şubeye yazılmaz. Sabah e-postası ve haftalık özet seçiciden bağımsız, işletme genelidir; ekran,
zil ve Bugün'ün Hakedişler satırı 27 Kasım'dan beri Komisyon alanının kipiyle ([şube ayrımı parça 4](#alanlar-ödemeler-nakit-planı-tedarikçiler-komisyon-parça-4)).

**E-postalar** da işletme genelidir ve elle tetiklenen yolları sabah işiyle aynı hesaplar: sabah e-postası (önizleme ve
"Bugünküleri şimdi gönder" dahil, `runReminderDigest`) ile haftalık özet (önizleme ve örnek dahil, `collectWeekly`)
`withBranchScope(ALL_BRANCHES, …)` içinde okur. Sabah e-postasının önizlemesi parça 6'dan beri şube seçiliyken o şubeye
bağlı alıcıların e-postasıdır (gönderimin şube grubu; okuma yine "Tümü"yle). Önceden yöneticinin elle bastığı düğmeler soldaki seçimi okuyordu:
Marina seçiliyken zam etkisi Marina'nın satışıyla gidiyor, haftalık önizlemenin nakit planı Marina'nın cirosuyla
işletmenin bütün ödemelerini karşılaştırıyordu (denetim 21 Kasım #18). Şube başına olan sayım bu e-postalarda ve ay
sonu bildiriminde **şube şube** okunur (`countProgressByBranch`: her açık şube kendi kapsamında; birden çok şube
açıkken metin şubenin adını yazar, denetim 21 Kasım #16).

### Süzülmeyen: bütünlük denetimleri

Süzülmeyen: **bütünlük denetimleri**. "Bu ürünün satışı var mı, silinebilir mi" sorusu bütün işletmeye bakar;
şubeye göre süzülseydi Marina'ya bakarken Tuzla'da satılmış ürün silinebilir olurdu. Aynı şekilde "bu POS adı
Eski kasa döneminden mi" sorusu da işletme genelidir. Ortak veriler (menü, reçete, hammadde, tedarikçi) hiç süzülmez.

Bu kural **ekranlar kadar sunucu eylemleri için de** geçerli ve asıl yeri orası: arayüzün listeyi süzmesi engel
sayılmaz, çünkü yetki ve bütünlük sunucuda denetlenir. `data-months.ts` › `dataMonths` bu yüzden
`withBranchScope(ALL_BRANCHES, …)` içinde okur: çıktısı personelin ve sabit giderin silme / değiştirme engeline
gider (`staffUsedMonths`). Süzülü kaldığı sürece Marina seçiliyken Tuzla'da maaş hesabına girmiş kişi
silinebiliyordu; `tests/sube-silme-engeli-db.test.ts` bunu gerçek veritabanında, `tests/subeler.test.ts` ise her
koşuda kaynaktan denetliyor.

## Şube görünümünde maliyet (dalga 3, 4 Kasım 2026)

Soldan bir şube seçilince Genel bakış ve Gelir-gider **o şubenin** gelir-giderini gösterir (sahibin kararları:
"Reçeteye göre", "Kaleme şube seçimi ekle"):

| Satır | Tek şube seçiliyken |
|---|---|
| Ciro, kasa, ödenmez | Şubenin kasa raporları / ay satırı |
| Mal maliyeti | **Şubenin satışından reçeteye göre**: tüketim (fire hariç) × (1 + genel fire) + ödenmezlerin malzeme maliyeti (`engine.ts` `stockFlow`, yöntem `sube`). Mal faturaları (şubesi seçilmiş olsa da) ve stok devri şubenin mal maliyetine girmez |
| Ürün ve reçete maliyeti | Şubeye göre değişmez. Su ve buz maliyetsiz (su fiyatı hesabı 29 Kasım 2026'da kaldırıldı; [planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)) |
| Mal alımı (faturalar) | Bilgi olarak görünür: şubenin ve işletme geneli seçilmiş mal faturaları ([Faturanın şubesi](#faturanın-şubesi-25-kasım-2026)); mal maliyetine girmez. Genel bakış'ta faturaya göre maliyet oranı, "Faturaya göre alım" ve "Fark (alınan − harcanan)" çizilmez, yerinde "Tümü'nde" yazar; Gelir-gider'in kârı "faturaya göre" değil **"Gelir-gider'e göre"** adıyla, bitmiş ayın dökümünde mal maliyeti tek satır (reçeteye göre); dışa aktarımda da öyle (`profitBasisOf`, `src/lib/calc/insights.ts`). 25 Kasım 2026'ya kadar işletmenin bütün mal alımı şubenin satışına bölünüyor, büyük bir oran ve fark kaçak gibi görünüyordu (denetim bulgusu 64). Şubesi seçilmiş mal faturası da şubenin mal maliyetine girmez: bunun için sayım ve devir şube başına olmalı (aşağıda, Kalanlar) |
| Personel | Şubeye bağlı kişilerin maaşı (Maaşlar'da kişinin **Şube** alanı) |
| Sabit gider | Şubeye bağlı kalemler (Sabit giderler'de kalemin **Şube** alanı). İşletme geneli kalemler (şube boş; var olan kalemler işletme geneli kaldı) Faz 5'ten beri **şubenin kârına girmez**: "İşletme geneli payı (bilgi)" satırında |
| Harcama | Şubenin kendi harcamaları ve şubesi bu şube olan, harcamaya bağlı faturalar (25 Kasım 2026). Şubesi boş (işletme geneli) harcamalar ve işletme geneli seçilmiş faturalar bilgi satırında (Faz 5) |
| Komisyon faturaları | Şubenin kârına girmez: bilgi satırında (Faz 5). Tek şubede yalnız o şubeye ya da İşletme geneli seçilmiş komisyon faturası görünür ([Faturanın şubesi](#faturanın-şubesi-25-kasım-2026)); banka POS komisyonu şubenin kartıyla |
| Elle yazılan Gelir-gider hücresi | `manual:*` işletme genelidir: şubede satırı yok, bilgi satırında sayılır, Tümü'de yazılır (Faz 5); `fixed:` / `stopaj:` kalemin şubesindeyse; **devir, personel, POS komisyonu** işletmenin toplamıdır, şubede yazılamaz (ekran kilitler, sunucu reddeder) |
| "Sayım yok" uyarısı | Yok: şubenin mal maliyeti sayıma bağlı değil |

"Tümü" eskisi gibi: sayımlı mal maliyeti (sayım, sayım aralığına dağıtım, tahmin). Aynı ayın aynı malzemesi iki şubede
sayıldıysa işletmenin stoğu toplamdır (birimi farklıysa ilk satırın birimine çevrilir).

### İşletme geneli payı (Faz 5, 23 Kasım 2026)

Sahibin kararı 4: şube ekranlarında işletme geneli giderler **açıkça etiketli bir bilgi satırı**dır, şubenin kârını
düşürmez; "Tümü" onları bir kez sayar. Bölüştürme anahtarı seçilmedi: satır işletme genelinin dönemdeki **tamamını**
gösterir, şubeye düşen bir pay değildir (`src/lib/calc/engine.ts` pnlMonth › `shared`, `SHARED_KEY`; testleri
`tests/isletme-geneli.test.ts`, `tests/isletme-geneli-db.test.ts`).

| Ne | Kural |
|---|---|
| İşletme geneli sayılanlar | Şubesi boş sabit gider ve stopajı, silinmiş kalemin elle girişi, Gelir-gider'e elle yazılan hücreler (`manual:*`; pnl_entries şubesiz), şubesi boş harcamalar ve harcama kategorisine bağlı **işletme geneli** faturalar (şubesi seçilmiş fatura şubenin; 25 Kasım 2026), komisyon faturaları (Komisyon kategorisi) |
| Tek şube seçiliyken | Bunlar bölümlere, giderlere ve kâra girmez; satırları çizilmez. Gelir-gider'de "İşletme geneli (bilgi)" bölümünde tek satır **İŞLETME GENELİ PAYI (bilgi)**: ipucu "Şubenin kârına girmez; Tümü'de bir kez sayılır", hücresi en büyük kalemleri yazar. Genel bakış'ın sabit gider dökümü de onları saymaz, altında bilgi olarak toplamı yazar. Harcama satırı şubenin kendi kayıtlarıdır |
| Günü | İşletmenin günü: şube seçiliyken veri kümesi "Tümü"nün ay bilgisini de taşır (`Dataset.companyMonths`), oranlanan kalem Tümü'deki tutarla görünür (Marina'nın açılış ayında da) |
| "Tümü" | Bölümlerinde bir kez sayılır (bilgi satırı yok). Gelir-gider'de birden çok fiziksel şube açıkken **Şube kırılımı** kartı (`src/lib/branch-breakdown.ts`): her şubenin ciro, gider ve kârı kendi görünümündeki gibi; fiziksel şube olmayan kanala (online) yazılan sabit gider, harcama ve personel varsa kendi sütununda (`PnlMonthCalc.byBranch`; tek kanalsa onun adıyla, yoksa **Diğer kanallar**; inceleme bulgusu 5: önceden farka düşüyordu); **İşletme geneli** sütunu (giderler: işletme geneli toplamı; ciro: laffogato.net online satışı) ve Tümü. Kabul: Marina kârı + Tuzla kârı − işletme geneli = Tümü kârı. Mal maliyetinin yöntemi farklı olduğundan (Tümü sayımla, şube satışından reçeteye göre) ya da Tümü'de elle yazılan personel / POS komisyonu şubeye bölünmediğinden kalan fark kartın altında yazılır; hiçbir gider iki kez sayılmaz |
| Başabaş ve standart aylık sabit gider | Şube seçiliyken kârın temeliyle aynı kalemlerden (inceleme bulgusu 3, sahibin kararı 4): standart sabit gider (`fixedStandardTotalFor`), Genel bakış'ın ve dışa aktarımın "standart sabit giderle" net kârı, başabaş (`breakEvenOf`; Genel bakış, Sabit giderler, Analiz) ve her ay girilen harcamaların payı (`monthlyExpensePlan`: şubenin kendi kayıtları) işletme genelini saymaz. Dışarıda kalan toplam (`fixedStandardSharedFor`) Sabit giderler'in özetinde ve başabaş dökümünde bilgi olarak yazılır. "Tümü" değişmez |
| İşletme geneli giderler alanı (27 Kasım 2026, şube ayrımı parça 6) | Bilgi satırı ve tutarlar yalnız **Tutarla göster** kipinde. Yöneticinin varsayılanı **Yalnız not**: satır, bileşim, Genel bakış'ın ve Sabit giderler'in işletme geneli tutarı yok, yerinde "İşletme geneli giderler bu şubenin kârına girmez (Tümü'de sayılır)"; işletme geneli sabit gider kalemi, şubesiz harcama ve işletme geneli yatırım listede yok. Şubenin kârı iki kipte aynı ([parça 6](#alanlar-şubeleri-yan-yana-i̇şletme-geneli-giderler-dışa-aktarım-parça-6)) |
| Değişmeyenler | Vergi her kipte "Tümü"yle: şubeye bölünmez (sahibin kararı 27 Kasım 2026). Nakit planı ve Tutarlılık 27 Kasım'dan beri kişinin şube görünümüyle ([Şube ayrımı](#şube-ayrımı-27-kasım-2026)); dışa aktarımın sekmeleri de (parça 6) |

**Stok sayımı sayfası** hep bir şubenin sayımını gösterir ([Yazarken hangi şube](#yazarken-hangi-şube)). Gelir-giderde ("Tümü") elle yazılan devir
("SONRAKİ AYA DEVREDEN MAL", "ÖNCEKİ AYDAN DEVİR") işletme genelidir ve şubenin modeli onu görmez; sayfa bu hücreleri
ayrıca okur ki yöneticinin kartı yine söylesin (denetim E-30; 21 Kasım denetimi #20): açılış kâr-zararın kullandığı
tutardır ("elle girildi" ipucunda şubenin geçen ayki sayımı), bu ayın stoğu elle yazıldıysa "kâr-zarar bu sayımı
kullanmaz" uyarısı. Birden çok şube açıkken metin tutarın işletme geneli, sayımın şubenin olduğunu yazar ("Ekim 2026
sayımı (Tuzla)"); sayım toplamı ve elle yazılmamış açılış şubenin kendi sayımıdır. Stok değeri alanı **Yalnız şube**
kipindeyken (şube ayrımı parça 5) işletme geneli devir okunmaz: açılış şubenin geçen ayki sayımı, "kâr-zarar bu sayımı
kullanmaz" uyarısı yok; FIFO havuzu şubenin ve işletme genelinin faturaları ([aşağıda](#alanlar-tutarlılık-mutabakat-stok-değeri-parça-5)).

### Yazarken hangi şube

| Kayıt | Şube |
|---|---|
| Kasa raporu, kasadan çıkan para | Formun gösterdiği kasa: sayfa açılırken seçili şube (kasadan çıkanın harcaması da o şubenin). "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa form çizilmez, önce **"Hangi şubenin kasası?"** sorulur (şube kapsamı C; önceden sessizce Tuzla'nın formu açılıyordu); tek kasada o kasa. Form kasanın kimliğini gönderir; gönderim anındaki seçim değil o yazılır ([aşağıda](#kasa-raporu-tümüde-20-kasım-2026)). Şubeyi göndermeyen eski sekme seçili fiziksel şubeye yazar, "Tümü"de birden çok kasa açıkken reddedilir; var olan kasadan çıkan satırın düzeltmesi ve silme isteği satırın kendi şubesinde kalır. "Kasayı sayan" listesi o kasayı sayabilecekler: yönetici, şubesiz personel, şubenin personeli ve son 60 günde o kasayı saymış olan. Mağazanın ve yurt dışı şubesinin kasasında yalnız o şubenin hesapları ve şubelerinde o şube olan sınırlı yöneticiler (bütün şubeleri gören yöneticiler yalnız kendi aralarında listede); listede olmayan hesap kimlikle de yazılmaz ([ROLLER.md](ROLLER.md#mağaza-ile-kafelerin-ayrılığı)) |
| Tedarikçiye kasadan ödeme (yeni Teslim satırı) | Pencerede seçilen kasa: varsayılanı seçili fiziksel şube (tek kasa açıksa o). "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa varsayılan yok, şube seçilmeden kaydedilmez; sunucu da seçimsiz kaydı reddeder (`chooseTill`, denetim 21 Kasım #31). Var olan satır listesinde her satır kasasının şubesini yazar |
| Ay bilgisi (ciro, açık gün, indirim, ödenmez, ay notu; Satışlar ve Gelir-gider) | **Formun gösterdiği şubenin** ay satırı: form şubenin kimliğini gönderir, gönderim anındaki seçim değil o yazılır (`formBranch(…, "sales")`; 24 Kasım şube kapsamı). Etkin fiziksel şube olmalı: online kanal seçiliyken ay yazılmaz (kanalın kasa satışı yok; önceden ay "online" şubesine iniyordu), Satışlar'da İçe aktar ve ay formu yerine "kasa satışı yok" satırı çıkar, Gelir-gider'in ay hücreleri kilitlidir (`monthWriteLock`). Önceden Gelir-gider'in ciro, açık gün ve ay notu hücreleri şubesiz yazıyor, her şubede Tuzla'nın satırını eziyordu (denetim 21 Kasım #6). Birden çok kasa açıkken "Tümü"de Gelir-gider'in ciro, açık gün **ve ay notu** kilitlidir ("şubeyi seçin"; sunucu da reddeder): hücre şubelerin toplamını gösterir, yazılan Tuzla'nın ayına inip öteki şubenin cirosunu iki kez saydırırdı; ay notu da artık sessizce Tuzla'ya inmez. Tek kasa açıkken "Tümü" o kasadır, yazılır (`monthWriteBranch`). Satışlar'ın ay formu da birden çok kasa açıkken "Tümü"de çizilmez, yerinde "Hangi şubenin ay bilgisi?" sorusu çıkar (25 Kasım 2026; önceden form başlığında Tuzla yazıp Tuzla'nın ayına yazıyordu, Gelir-gider'le aynı kural değildi). Tek kasa açıkken form o kasanındır, liste ↔ POS kutusu çıkmaz (denetim 13 Kasım HM-02). Şubeyi göndermeyen eski sekme tek şube seçiliyken o şubeye yazar, "Tümü"de birden çok kasa açıkken reddedilir |
| Satışlar › Satır ekle (eski kasa listesi dosya yüklemesi MK4-c'de kalktı) | Formun gösterdiği şubenin satırı (`formBranch(…, "sales")`). "Tümü"de birden çok kasa açıkken pencere şubeyi sorar, varsayılan yok; ayı AsilPOS'tan gelen şube listede yer almaz (bugün "Tümü"de yalnız Tuzla kalır). Düzeltilen satır kendi şubesinde kalır |

### Yazarken hangi şube: stok sayımı ve zayi

| Kayıt | Şube |
|---|---|
| Stok sayımı, zayi | Seçili **fiziksel** şube; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa sayım formu çizilmez, önce **"Hangi şubeyi sayıyorsunuz?"** sorulur (şube kapsamı C), tek kasada o kasa. **Zayi ve ikram** formun şubesine (`formBranch(…, "waste")`, 24 Kasım şube kapsamı): kayıt ve geç kayıt isteği formun gösterdiği şubeyi gönderir; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa form şubeyi sorar (varsayılan yok, şubesiz kayıt reddedilir), başlık birden çok kasa açıkken şubeyi yazar ("Tuzla · Zayi & ikram"); sayfanın kilidi de formun şubesinin. Stok sayımı başlığı birden çok açık şube varken hangi şubenin sayıldığını yazar. Sayımın **"Listede olmayanlar"ı** (ek kalemler) da şubenin: okuma, eşleme, silme ve kayıt o şubenin listesiyle, "Tümü" bütün şubelerinkini toplar (`stock_extras.branch_id`, migration 0059; eski satırlar Tuzla'nın). Önceden liste şubesizdi: Marina'nın formu Tuzla'nın ek kalemlerini gösteriyor, aynı adlı kalemi ezip fiyatsız olanı siliyordu (denetim 21 Kasım #19/#24). Yalnız yeni kalemin fiyatını bulan geçmiş işletme genelidir (fiyat şubeye göre değişmez; iş türü ya da para birimi başka olan şubenin fiyatı okunmaz). Stok sayımı kapalı olan şubede (mağaza, yurt dışı) ek kalem de "Listeye ekle" de reddedilir. Kaydedilmemiş sayımın bu cihazdaki taslağı da şube başına (anahtar `laf:sayim-taslak:<şube>:<ay>`, taslak şubesini de yazar): bir şubenin taslağı öbür şubenin formunda önerilmez, oraya kaydedilmez (#8). Şubesiz eski anahtardaki taslak hangi şubenin olduğu bilinmediği için okunmaz. **Sayım formu şubesini taşır** (kasa formları gibi): sayım, ek kalemler ve "Listeye ekle" formun gösterdiği şubeyi gönderir, sunucu onu doğrular (etkin fiziksel şube; şubesine kilitli personelde yalnız kendi şubesi, `formCountBranch` › `formCountError`) ve yazımı o şubenin kapsamında çalıştırır. Önceden kayıt gönderim anındaki çereze iniyordu: başka sekmede seçici Marina'ya geçince açık kalan Tuzla sayımı Marina'ya yazılıyordu. Şubeyi göndermeyen eski sekme seçili fiziksel şubeye yazar; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa reddedilir (mal girişi de) |

### Yazarken hangi şube: gider, personel ve öteki kayıtlar

| Kayıt | Şube |
|---|---|
| Harcama, cari "Faturası yok · gider yaz" | Formda seçilen şube ya da **İşletme geneli** (`formBranch(…, "expense")`, 24 Kasım şube kapsamı): varsayılan seçili şube; "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa **şube sorulur** (varsayılan boş, seçilmeden kaydedilmez; [Yeni kaydın şubesi](#yeni-kaydın-şubesi-2-aralık-2026)); tek şube açıkken seçim çizilmez, kayıt o şubeye yazılır. Düzeltme şubeyi değiştirebilir; kasadan çıkan fişin gideri kasanın şubesinde, cari borcun gideri Tedarikçiler'de seçilen şubede kalır (Aylık harcamalar'dan değişmez). Cari giderinde şube seçilmezse düzeltmede kalır, mod değişip yeni kayıt açılırsa önceki gider kaydının şubesi. Şubeyi göndermeyen eski sekme ve asistan: seçili şube, "Tümü"nde işletme geneli |
| Kasaya işle işareti ("Kasada değiştirdim", Kasadaki fiyatlar) | Listenin gösterdiği kasa (`formBranch(…, "till", { requireExplicit })`; şube kapsamı A3): işaret yalnız o şubenin kasasından düşer, öbür şubenin listesi kalır. "Tümü"de birden çok kasa açıkken her kasa ayrı liste; kasası gelmeyen istek reddedilir. Kasada bekleyen fiyat şube başına (`pos_stale`; [FIYATLAR.md › Şube başına kasa](FIYATLAR.md#şube-başına-kasa-şube-kapsamı-a3-24-kasım-2026)) |
| Personel | Pencerede seçilen şube (yeni kişide seçili fiziksel şube; "Tümü"de birden çok şube açıkken boş başlar, seçilmeden kaydedilmez). Şube değişikliği Dönem kapanışı'nda kapalı bir hesap kuralı sürümü 3 ayının personel rakamını değiştirecekse kayıt reddedilir (yıl içi birikimli matraha göre; docs/AYARLAR.md §7) |
| Sabit gider | Pencerede seçilen şube ya da "İşletme geneli" (yeni kalemde seçili şube; "Tümü"nde tek etkin fiziksel şube varsa o, birden çoksa sorulur; işletme geneli yalnız açıkça seçilince) |
| Ödeme hatırlatıcısı | Formda seçilen şube ya da "İşletme geneli" (yenide seçili fiziksel şube; "Tümü"nde tek etkin fiziksel şube varsa o, birden çoksa sorulur; işletme geneli yalnız açıkça seçilince) |
| Kontrol listesi | Listede seçilen şube ya da "Bütün şubeler" (yeni liste seçili şubeyle başlar, "Tümü"de bütün şubeler) |
| Kontrol listesinin günlük kaydı (şube ayrımı, 27 Kasım 2026) | Şubeli listede listenin şubesi. Bütün şubelerin listesinde doldurma ekranının şubesi (`formBranch(…, "checklist")`: seçili fiziksel şube, Bugün'ün şube satırının `?sube=`'si, kilitli personelde kendi şubesi); "Tümü"de birden çok şube açıkken ekran "Hangi şubenin listesi?" diye sorar, şubesiz yanıt reddedilir |
| Tek seferlik yatırım (şube ayrımı, 27 Kasım 2026) | Pencerede seçilen şube ya da "İşletme geneli" (yenide seçili şube; "Tümü"nde tek etkin fiziksel şube varsa o, birden çoksa sorulur; işletme geneli yalnız açıkça seçilince; tek şube açıkken sorulmaz, kayıt o şubeye yazılır) |
| Özel gün (maç, AVM, kampanya, kapalı, diğer) | Formda seçilen şube ya da "Bütün şubeler" (her tür; yeni gün seçili şubeyle başlar). Personelin eklediği gün şubesine kilitliyse o şubenin, değilse bütün şubelerin. Tek şube seçiliyken liste o şubenin ve bütün şubelerin günleri |
| Personel hesabı (Kullanıcılar) | Formda seçilen şube ya da "Bütün şubeler"; şubesi olan personel o şubede kilitli |
| Vardiya planı | Izgaranın şubesi: seçili fiziksel şube. "Tümü" ya da online kanal seçiliyken birden çok şube açıksa ızgara çizilmez, önce **"Hangi şubenin vardiyası?"** sorulur (26 Kasım 2026; önceden sessizce Tuzla'nın planı açılıp Kaydet Tuzla'ya yazıyordu); tek şubede o şube. Kaydet ve Yazarak doldur ızgaranın şubesini gönderir (zorunlu alan; çerez okunmaz). Asistanın vardiya kartı "Tümü"de şubeyi sorar ([VARDIYA.md](VARDIYA.md) › Ekran) |

### Yazarken hangi şube: ortak kapı

**Ortak kapı** (`formBranch(raw, tür)`, `src/server/branch-scope.ts`; kural saf `pickFormBranch`, `src/lib/branches.ts`;
24 Kasım 2026 şube kapsamı): kasa, sayım, zayi, satış ve gider yazımları formun gönderdiği şubeyi aynı kapıdan geçirir.
Kimlik türüne uymalı (kasa, sayım, zayi ve satışta etkin fiziksel şube; giderde etkin şube ya da `isletme`), şubesine
kilitli personelde kendi şubesi; değilse yazım reddedilir. Kimliği göndermeyen eski sekme seçili fiziksel şubeye yazar;
"Tümü"de birden çok kasa açıkken reddedilir ("Hangi şubeye yazılsın? Şubeyi seçin"), sessizce Tuzla'ya inmez
(`requireExplicit`: satış, zayi, kasa raporu, sayım, kasadan çıkan, kapalı gün, mal girişi). Ret sunucu günlüğüne yazılır
(`[şube] şube göndermeyen yazım reddedildi`). Var olan kasadan çıkan satırın düzeltmesi ve silme isteği şubeyi sormaz
(`satirVar`): satır kendi şubesinde kalır. (Kapsamla silen yazım, Satışlar › Ayı temizle, MK4-c'de kalktı; `assertShownScope` kaldı, çağıranı yok.)
Karaokenin şubesi şube özelliğinden okunur (`karaokeBranchOf`, sahibin varsayılanı Tuzla; aşağıda "Şube özellikleri");
kitlesi yönetici, şubesiz personel ve o şubenin personeli (`featureAudience`).

### Yeni kaydın şubesi (2 Aralık 2026)

Sahibin isteği: "hangi şube seçiliyse onunla ilgili olanlar gözüksün, Tümü seçiliyse hepsi" (denetim:
`lafmaliyet-ekler/sube-ayrimi-denetim-2-aralik.md`). Sızıntının kökü: panel "Tümü" seçiliyken (ve tek şube varken) yeni gideri,
sabit gideri, yatırımı ve hatırlatıcıyı kendiliğinden **İşletme geneli** yazıyordu; Marina açılınca bütün geçmiş şubesiz
kaldı. Bu kural sürdükçe sızıntı yeniden üretilirdi, dışarıya satılan tek şubeli işletme ikinci şubeyi açtığı gün aynısı olurdu.

Kural (saf: `costBranchDefault`, `src/lib/branches.ts`; sunucuda `currentExpenseBranch`, `checkedBranch`, `formBranch`):

| Durum | Yeni gider, sabit gider, yatırım, ödeme hatırlatıcısı, Aylık harcamalar, cari "gider yaz" |
|---|---|
| Bir şube seçili | O şube |
| "Tümü" + **tek** etkin fiziksel şube | O şube (ad gömülmez: kütükteki tek etkin fiziksel şube). Form şubeyi sormaz |
| "Tümü" + **birden çok** etkin fiziksel şube | Form şubeyi **sorar**: varsayılan boş ("Şubeyi seçin"), seçilmeden kaydedilmez. Sunucu da şubesiz yazımı reddeder ("Hangi şubeye yazılsın? Şubeyi seçin"); eski sekme ve asistan dahil |
| **İşletme geneli** | Yalnız açıkça seçilince (formda "İşletme geneli" seçeneği, sunucuya `isletme`); asla varsayılan değil |

Ayrıntılar: sabit gider ve yatırımda `branchId` gönderilmediyse ya da `null` ise (eski sekmenin varsayılan işletme geneli)
yeni kayıtta yukarıdaki kural işler, boş dize ("" = forma şube seçilmedi) her zaman reddedilir; düzenlemede şube verilmezse
değişmez. Hatırlatıcıda da aynı. Asistan "Tümü"de birden çok şube varken şubeyi kullanıcıya sorar, işletme geneli yalnız
kullanıcı söylerse; onay kartının uygulaması önizlemede çözülen şubeyi taşır. Kasadan çıkan harcamanın şubesi kasanın şubesidir:
şubesiz kalmış eski kayıt Aylık harcamalar'dan yalnız **kasa satırının şubesine** eşitlenebilir (başka şubeye ya da işletme
geneline değil) ve **göç 0111** şubesiz kasa harcamalarını kasa satırının şubesine eşitler (yalnız `branch_id IS NULL`
satırlar; ekleme ve güncelleme, veri silmez).

**Paraşüt'ten gelen yeni fatura** (aynı gün): önce tedarikçinin varsayılan şubesi kazanır (şube ya da açıkça işletme geneli);
yoksa faturayı getiren Paraşüt hesabı yalnız bir şubeye bağlıysa (şubenin "Paraşüt: Kendi ayarı"; ortak hesapta olmaz) fatura o
şubeyle gelir; ikisi de yoksa şubesi seçilmemiş. Kural yalnız yeni açılan faturaya yazılır; var olan faturanın şubesi eşitlemede
değişmez. (Önceden hesabın şubesi tedarikçinin varsayılanından önce gelirdi.) Ayrıntı:
[PARASUT.md](PARASUT.md), `newInvoiceBranch`, `src/lib/invoice-branch.ts`.

### Açılış öncesi kayıtlar (2 Aralık 2026)

Eski şubesiz kayıtlar için **Ayarlar › Açılış öncesi kayıtlar** (yalnız yönetici; `src/lib/branch-backfill.ts`,
`src/server/branch-backfill.ts`, `src/app/panel/ayarlar/backfill-card.tsx`). Sahibin kararı (2 Aralık): ikinci şube açılmadan
önceki şubesiz kayıtlar ilk açılan şubenin; Muhasebeci ve Paraşüt aboneliği gibi gerçekten ortak olanlar işletme geneli kalır.

- **Dayanak**: birden çok etkin fiziksel şube varken en erken açılan şube (açılış günü boş: başından beri) hedeftir
  (seçilebilir); ondan sonra açılan şubenin **açılış günü** kesim günüdür (Şube ayarları'nda yazılı olmalı; boşsa araç tahmin
  etmez, nedenini söyler). Hiçbir şube adı gömülmez: dışarıya satılan işletmede ikinci şube açılınca da çalışır.
- **Adaylar** (yalnız `branch_id IS NULL`): sabit giderler (başladığı ay; başlangıç ayı boşsa baştan beri), tek seferlik
  yatırımlar (tarihi ya da ayı; tarihsiz olan "Tarihsiz" diye listelenir), Aylık harcamalar (günü kesimden önce; **kasadan
  çıkanlar hariç**: onları göç 0111 çözer), ödeme hatırlatıcıları (ilk ödeme günü ve açıldığı günün erkeni). Faturalar bu
  araçta yok (Faturalar › Şube ata kendi aracıdır).
- **Önizleme** kayıt kayıt, her satırda işaret kutusu; açılıştan önce olduğu kesin kayıtlar **seçili gelir**, ortak kalacakları işaretten çıkarırsınız. Belirsiz kayıtlar (açılış ayında başlayan sabit gider; yalnız ayı açılış ayı olan, tarihsiz ya da tarihi okunamayan yatırım) listelenir ama **işaretsiz gelir**, nedeni yanında yazar (açılıştan sonra girilmiş olabilirler; işaretlerseniz atanır).
  Kapalı döneme düşen harcama (Aylık harcamalar'ın kuralı) işaret kutusuz, nedeniyle listelenir ve atlanır.
- **Uygula** tek işlemde seçilenleri hedef şubeye yazar; hedef ana para birimli (Türk lirası) şube olmalı: işletme geneli
  kayıtlar liradır, para birimi başka şubeye atanmaz (P10c; ret metni şubenin para birimini adıyla söyler). Sunucu adayları yeniden okur (bu arada şubesi dolan ya da aday olmaktan
  çıkan kayıt atlanır ve nedeniyle döner). Her kayıt İşlem geçmişi'ne ("Kaydın şubesi değişti · Sabit giderler · Elektrik:
  İşletme geneli → Tuzla · toplu atama 3f9a1c2e") hedef şubenin kaydı olarak düşer.
- **Geri al** toplu kimlikle (`sube.toplu-atama:<kimlik>`, `integration_state`; ekranda "Son toplu atamalar" ve atamadan hemen
  sonra): hâlâ hedef şubede duran kayıtlar işletme geneline döner, bu arada başka şubeye alınana ve kapalı döneme düşene
  dokunulmaz; her kayıt işlem geçmişine yeni → eski şube ile yazılır; bir toplu atama bir kez geri alınır.
- **Rakamlar**: Tümü'nün rakamı değişmez (aynı kayıtlar, yalnız şube etiketi; Gelir-gider'in şube kırılımında İşletme geneli
  sütunundan hedef şubeye geçer; `tests/sube-toplu-atama-db.test.ts` taşımadan önce ve sonra Tümü'nün aylık kârını karşılaştırır).
  Tek istisna, denetim §4.3'teki oranlanan sabit gider: Tümü'de şubeye bağlı kalem şubesinin açık günüyle, işletme geneli kalem
  işletmenin günüyle oranlanır; iki sayı aynıyken kâr da aynıdır, farklıysa (kasa raporu açık günü) şubenin günüyle oranlanan doğrudur.
  Hedef şubenin geçmiş ay kârı düşer (taşınan gider artık onun), öbür şube değişmez.

### Karaoke yalnız kendi şubesinde (24 Kasım 2026)

Karaoke odası tek şubededir: karaoke özelliği açık şube (25 Kasım 2026'dan beri Şube ayarları › Özellikler'den seçilir;
aşağıda "Şube özellikleri"). Başka şubeye kilitli personel:

- Karaoke sayfasında rezervasyon ve sayaç görmez, "Karaoke bu şubede kullanılmıyor" yazar (Siparişler satırı kalır);
- sayaç açamaz, uzatamaz, bitiremez, geri açamaz, silemez, silinmesini isteyemez, köşk rezervasyonu ekleyip kaldıramaz,
  "Şimdi eşitle"ye basamaz: eylem kimliği istemci paketinde olduğu için uç da reddeder (`assertKaraokeBranch`,
  `src/server/actions/karaoke.ts`);
- canlı uçtan (`/api/canli`) oturum ve silme isteği almaz (misafir adı, alarm); kilit ETag'tedir;
- karaoke Web Push bildirimini almaz (`announce` › `featureAudienceIds("karaoke")`).

Bugün'ün karaoke satırı, karaoke sayfası ve canlı uç "Tümü"de ve karaokenin şubesi seçiliyken karaokeyi gösterir; başka
şube seçiliyken (kilitli personelde ve müdürde hep kendi şubesi) yoktur. Karaoke hiçbir şubede açık değilse personel (şubesiz de)
karaoke eylemi çağıramaz, bildirim kimseye gitmez. Kapalı gün kanıtında karaoke birden çok kasa açıkken yalnız karaokenin şubesinin kanıtıdır.
Yönetici serbesttir; şubesiz personel ve şubesi pasife alınmış personel karaoke bir şubede açıkken serbesttir.

Stok sayımı kaydının çakışma hedefi `(ay, şube, malzeme)`: dalga 2'de tek şubesiz hedef kaldığı için sayım kaydı
"no unique or exclusion constraint" hatasıyla düşüyordu; `tests/sube-maliyet.test.ts` artık bütün kaynak dosyalarını
tarar.

## Şube kapsamı C: istekler, uyarılar, e-posta, Claude (24 Kasım 2026)

Tek şube seçiliyken (şubesine kilitli personelde hep kendi şubesi) aşağıdakiler yalnız o şubenindir; "Tümü"de hepsi,
birden çok kasa açıkken şubenin adıyla.

| Ne | Kural |
|---|---|
| Onaylar ve yöneticinin zili | Personel isteğinin şubesi türüne göre konudan, yükten ya da kaydından okunur (`requestBranches`, `src/server/staff-requests/branch.ts`): kasa düzeltmesi ve silmesi konudan, geç rapor, geç zayi ve kasadan çıkan yükten, fotoğraf kaldırma raporundan, zayi silme kaydından, karaoke sayacı karaokenin şubesi. Şubesi bilinmeyen istek (mal taslağı, kaydı silinmiş) her yerde görünür (`requestInScope`); şubesi Silinenler'de olan istek hiçbir yerde görünmez ve karara bağlanmaz (`silinenSubeIstekleri`). Onaylar'ın üstü "öbür şubelerde N istek daha onay bekliyor" der |
| Sayım uyarıları (zil, Bugün) | Fiyatı girilmemiş ek kalemler şubenin sayımından; personelin geç sayım kaydı işlem kaydının sonundaki şubeden ("Ekim 2026: 3 kalem · Marina", `countLogDetail`). Şubesi yazılmamış eski kayıt her şubede sayılır |
| Aylık harcamalar | Toplam şubenin kendi kayıtları; şubesi boş kayıtlar ve kategoriye bağlı faturalar "İşletme geneli" rozetiyle ayrı (Gelir-gider'in harcama hücresiyle aynı kural, `expenseSplit`) |
| Ödemeler › Sabit giderlerden ekle | Şubenin ve işletme genelinin kalemleri; "Tümü"de kalemin şubesi rozette |
| Tükendi | Sitede şube başına durum yok: birden çok şube açıkken pencere "Bütün şubelerde kapanır" der, şubesine kilitli personelin Tükendi'si önce onay ister. Yalnız siteye bağlı şubeler sayılır (`siteSubeleri`). Şubelerle sınırlı yöneticinin görmediği, siteye bağlı açık şube varsa aynı söz öbür şubenin adı yazılmadan söylenir, Tükendi önce sorar ve "Bütün şubeler" rozeti onun "Tümü"sünde de görünür (sayı tam kütükten, adlar gitmez) |
| Sabah e-postası | Bildirim adresinin şubesi (Ödemeler › E-posta bildirimleri; `notification_recipients.branch_ids`, migration 0080; boş = bütün şubeler). Şubeye bağlı adres ayrı e-posta alır: konu şubenin adıyla başlar ("Marina: …"), ödemeler şubenin ve işletme genelinin; onay bekleyenler, kontrol listeleri, yarım sayım, eski kasa föy farkı ve kasadan çıkan faturalı alımlar şubenin; faturalar, zam, komisyon ve Tükendi firma geneli. Şubesi kapanan adres hiçbir e-postayı almaz. Bütün grupların içeriği gönderimden önce kurulur; birden çok grubun anahtarı yalnız hepsi gidince yazılır, düşen grup Günlük işler'de hata ([BILDIRIMLER.md](BILDIRIMLER.md#alıcılar-ve-hesaplar)) |
| Zayi "Tümü"de | Satır kaydın şubesini yazar; AsilPOS'un ikram listesi AsilPOS günü olan her kasanın, adıyla ayrı ayrı. Ürün ikramının formda kapanması seçilen şubenin kasasına bakar; şube seçilmeden yalnız bütün kasalar kapalıysa kapanır |
| Şubesiz personel "Tümü"de | Akşam zili raporu girilmemiş her kasa için ayrı satır ("Marina: Bugünün kasa raporu bekliyor"); Kullanıcılar ekranı şubesi seçilmemiş personeli sayar |
| Vardiya "Kişi ekle" ve yazarak doldurma | Başka şubeye kilitli hesap önerilmez; mağazada ve yurt dışı şubesinde yalnız o şubeye kilitli hesaplar ve şubelerinde o şube olan sınırlı yöneticiler önerilir (`shiftCandidate`; [ROLLER.md](ROLLER.md#mağaza-ile-kafelerin-ayrılığı)) |
| Fiyatlar › Şube fiyatı, Eski fiyattan satılanlar | Panelin seçimi (önceden adresteki `?sube=` okunuyordu; seçici onu adresten düşürünce ilk şubeye dönüyordu). Geçmiş sekmesi sitedeki şube fiyatı kayıtlarını ayrı kartta gösterir |
| Silme engeli (ürün, hammadde) | Bütün şubelerden, eylemin sayacıyla (`productHistoryCounts`, `ingredientHistoryCounts`): Marina seçiliyken Tuzla'nın zayisi ya da sayımı da engeller |
| Hammaddeler › Kullanım | Şube seçiliyken "son ay · Marina satışı" |
| Claude bağlantısı ve panel asistanının araçları | İsteğe bağlı `sube` girdisi (ad, kimlik ya da "hepsi"); verilmezse panelin seçimi (asistanda açık ekranın şubesi: tarayıcı soruyla gönderir, çerez yalnız yedek; 26 Kasım 2026, docs/ASISTAN.md › Sayfa bağlamı). Çıktı `kapsam` yazar; tedarikçi ve arama "Firma geneli". Şubesine kilitli hesap başka şubeyi isteyemez |
| Kasa raporu silindi (işlem geçmişi) | Birden çok kasa açıkken kasanın adı |
| Personel belgeleri ve avansları | Kişinin şubesi Maaşlar'daki **Şube** alanı (Maaşlar'la aynı süzgeç): ekranlar ve zilin belge satırları seçili şubenin kişileri, "Tümü"de hepsi, birden çok fiziksel şube açıkken kartta kişinin şubesi. Sabah e-postasının "Personel belgeleri" kutusu şubeye bağlı alıcıya yalnız o şubenin kişileri ([PERSONEL-BELGE.md](PERSONEL-BELGE.md)) |

Sahibin varsayılanları (24 Kasım 2026, sonra Ayarlar'dan şube başına değiştirilebilir olacak): tek firma (Vergi, Nakit,
cari firma geneli, etiketli); Paraşüt hesabı ortak (25 Kasım'dan beri şube başına seçilebilir: ayrı hesabın faturaları o
şubenin; ortak hesabın faturası tedarikçinin varsayılan şubesini alır, aşağıda "Faturanın şubesi"); karaoke Tuzla'da; komisyon ve yemek kartı şubeler arasında aynı. Karaoke,
uygulama siparişi, garson çağır ve yemek kartı 25 Kasım'dan beri şube başına açılıp kapanır ("Şube özellikleri").

## Şube özellikleri (25 Kasım 2026)

Bir şubede hangi iş yapılıyor: şube başına açık / kapalı (`branches.features`, metin dizisi; migration 0084 sütun, 0085
veri). Kurallar saf dosyada (`src/lib/branch-features.ts`), okuma `src/server/branches.ts` (`karaokeBranchId`,
`featureHere`, `featureAudienceIds`), yazım `src/server/branch-features.ts`.

| Özellik | Kapalıyken o şube seçiliyken (kilitli personelde hep) | Varsayılan |
|---|---|---|
| `karaoke` Karaoke | Menüde Karaoke ve Doluluk yok; sayfa "Karaoke bu şubede kullanılmıyor" ve açık olduğu şube; canlı uç oturum, silme isteği ve çekme hatası göndermez (alarm yok); Bugün'ün karaoke satırı, Onaylar'ın karaoke bölümü ve zilin karaoke isteği yok. Eylemler, personel e-postası, sayaç silme isteğinin şubesi ve kapalı günün kanıtı karaokenin şubesiyle. **Yalnız bir şubede açık olabilir** | Tuzla |
| `siparis` Uygulama siparişleri | Canlı uç siparişleri göndermez (zil yok); Siparişler kartı "Uygulama siparişleri bu şubede kullanılmıyor"; Bugün'ün sipariş satırı yok | her şube |
| `garson` Garson çağır | Canlı uç masa çağrılarını göndermez (kapı zili yok) | her şube |
| `yemek_karti` Yemek kartı ve platformlar | Menüde Komisyon & hakediş yok, sayfa "bu şubede kullanılmıyor"; zilin ve Bugün'ün komisyon satırları, şubeye bağlı alıcının sabah e-postasındaki komisyon kutusu yok. Hiçbir şubede açık değilse haftalık özette de yok | her şube |
| `site` laffogato.net ve mobil uygulama bağlantısı | Kasaya site adresi ve anahtarı gitmez (kurulum kodu, kasa açılışı, `GET /api/panel/pos/baglanti`; docs/ASILPOS.md › Site bağı). **Ekranda yok, formdan açılıp kapatılamaz** (`LOCKED_FEATURES`; sunucu "Bu özellik panelden değiştirilemez" der); yalnız göçle | Tuzla, Marina (0102) |

- **Siparişler** sipariş ya da garson çağırdan biri açıkken görünür; ikisi de kapalıysa menüde yoktur, sayfa "Siparişler
  bu şubede kullanılmıyor" der (Tükenenler kartı kalır: Tükendi sitenin menüsünde, bütün şubelerde).
- **Site siparişin şubesini söylemez** (laffogato.net'in sözleşmesi değişmedi): sipariş ve çağrı, özelliği açık her
  şubenindir. Web Push kitlesi (`featureAudience`): yönetici, şubesiz personel ve özelliği açık şubenin personeli;
  özellik hiçbir şubede açık değilse kimse. Şubesi pasif ya da kütükte olmayan personel şubesiz sayılır.
- **"Tümü"** özelliği herhangi bir etkin şubede açıksa gösterir. Online kanal seçiliyken karaoke ve yemek kartı
  görünmez; uygulama siparişleri ve garson çağır "Tümü"deki gibi (siteden gelirler; kanal görünümündeki cihazın zili ve
  alarmı susmaz; inceleme bulgusu, 25 Kasım 2026).
- **Eylemler sunucuda da reddedilir** (`staffFeatureError`, `assertStaffFeature`): sipariş kapalı şubeye kilitli
  personel sipariş aşamasını ilerletemez, garson çağır kapalıysa masa çağrısını "Gördüm" diye kapatamaz ("Garson çağır
  bu şubede kullanılmıyor"); özellik hiçbir şubede açık değilse hiçbir personel. Yönetici serbest. Karaoke eylemleri
  aynı kuralla (`assertKaraokeBranch`). Siparişler ekranının cihaz ayarlarında karaoke alarmı satırları yalnız karaoke
  bu kapsamda açıkken.
- **Menü** (`src/components/panel/nav.ts` › `FEATURE_SCREENS`, `screenFeatureOn`): kenar çubuğu, çekmece, komut paleti
  ve alt menü seçili kapsamın özellikleriyle süzülür. Personelin alt menüsü beş hücre kalır: boşalan hücreye sırayla
  Zayi ve Kontrol girer (`withSpares`). Şube seçimi değişince kabuk canlı veriyi hemen yeniden ister.
- **Ekran**: Şube ayarları › Özellikler (yalnız yönetici; her dokunuş hemen kaydedilir, tek işlem, özellik kilidiyle,
  işlem geçmişine "Şube özelliği"). Karaoke başka şubede açıksa anahtar kapalıdır ve nerede açık olduğunu söyler: önce
  oradan kapatılır. Şubeler listesinde karaokeli şubede "Karaoke", kapalı özellik varsa "Kullanılmıyor: …" çipi.
- **Kapanan şube** tek şubelik özelliğini (karaoke) bırakır: başka şubede açılabilir, şube yeniden açılınca iki şubede
  birden açık kalmaz. Kapatmayla aynı düzenlemede iş türü de değişirse özellikler yeni tipin önerilenlerinden kurulur.
- **Perakende şubenin kartı** sihirbazın Özellikler adımıyla aynı konu gruplarını gösterir (grup başlığı ve açık sayısı,
  bugün çalışana "Bugün çalışıyor" rozeti); kafe şubesinde kart bugünkü düz liste.
- **Geçiş**: sütun eklenince her şube sipariş, garson ve yemek kartıyla başlar; veri adımı Tuzla'ya karaoke ekler (başka
  şubede karaoke yoksa), online kanalı boşaltır. Özelliği okunmamış satır (eski okuyucu) 0102'den önceki varsayılanı
  alır, site bağı hariç (`branchFeatures`, `UNREAD_BRANCH_FEATURES`). `KARAOKE_BRANCH_ID` sabiti kalktı
  (`tests/sube-ozellik.test.ts`).
- **Yeni şube site ve uygulama olmadan doğar** (sahibin sözü, 29 Kasım 2026; migration 0102): laffogato.net ve mobil
  uygulama yalnız Tuzla ve Marina'da. Sütunun varsayılanı ve `NEW_BRANCH_FEATURES` yalnız yemek kartı: yeni şube uygulama
  siparişi, garson çağır, karaoke ve site bağı olmadan başlar (siparişi ve garsonu yönetici sonra açabilir; site bağını
  açamaz). Var olan şubelerin kayıtlı özelliklerine dokunulmadı; göç yalnız Tuzla ve Marina'ya `site` ekler.
- **Tahmini stok** şube başına (3 Aralık 2026, TUT-1 PR-7; eski `STOCK_ESTIMATE_BRANCH` sabiti kalktı): geçiş günü seçilmiş her AsilPOS kasası kendi
  verisiyle tahmin eder. Komisyon kanallarının ödeme süreleri 25 Kasım 2026'dan beri şube başına (aşağıda,
  Şube başına ayarlar; varsayılan "Tuzla ile aynı").

## Şube tipine göre ekranlar (9 Aralık 2026)

Şubenin tipi (iş türü ve ülkesi; [Yeni şube: sihirbaz](#yeni-şube-sihirbaz-8-aralık-2026)) panelde hangi ekranların
görüneceğini belirler (KP-10). Kural tek kayıtta: `src/lib/sube-tipi.ts` › `TIPLI_EKRANLAR`. İki ayrı koşul var: **iş
türü** (kafeye özel ekranlar perakende şubede kapalı) ve **ülke** (Türkiye'ye özel ekranlar ülkesi Türkiye olmayan
şubede kapalı). Koşul yalnız **tek şube seçiliyken** ve o şubenin tipi tutmuyorsa çalışır. "Tümü", online kanal ve kafe
Türkiye şubeleri (Tuzla, Marina) bugünkü gibi: hiçbir ekran kapanmaz (`tests/is-turu-ekranlari.test.ts` menü ağacını,
alt menüyü, komut paletini ve sekmeleri PR öncesinin değeriyle sabitler). Yeni özellik kimliği eklenmedi, şubelerin
özellik verisi değişmedi; özelliğe bağlı ekranların kuralı ([Şube özellikleri](#şube-özellikleri-25-kasım-2026)) aynen
sürer. Tek yeni katalog koşulu yemek kartının ülkesi (aşağıda). Ülkesi Türkiye olmayan şube (Kenya) 15 Aralık 2026'dan
beri açılabilir (P9, [Kenya ve para birimi kapısı](#yeni-şube-kenya-ve-para-birimi-kapısı-p9-15-aralık-2026)): ülke kuralları o şubede çalışır; testler
şubeyi fikstürle ya da sihirbazın eylemiyle kurar.

| Ekran | Perakende şubede | Ülkesi Türkiye olmayan şubede |
| --- | --- | --- |
| Siparişler, Karaoke (ve Doluluk), Site menüsü | Kapalı | Açık (özelliğe ve site bağına göre) |
| Hammaddeler (fatura okuma ve fiyat onayı dahil), Reçete defteri | Kapalı | Açık |
| Stok sayımı (Eldeki stok, Mal girişi, Geçmiş dönem, Tahmini stok dahil), Tutarlılık | Kapalı | Açık |
| Kaçak raporu | Açık: mağazanın sayımlarıyla, şubenin para biriminde (PN13; [RAPORLAR.md › Mağazada](RAPORLAR.md#mağazada-pn13-17-aralık-2026)) | Açık (yabancı para birimli kafede para biriminde kapalı) |
| Komisyon & hakediş (yemek kartı ve paket servis platformları) | Kapalı | Kapalı |
| Paraşüt (fatura okuma ve ürün bağlantıları dahil) | Açık | Kapalı |
| Maaşlar (bordro ve SGK oranları; Personel belgeleri ve avanslar açık kalır) | Açık | Kapalı |
| Nakit planı (KDV ve SGK ödemeleri üstünde; Ödemeler açık kalır) | Açık | Kapalı |
| Bugün, Kasa raporu, Satışlar, Giderler, Faturalar (elle), Vardiya, Kontrol listeleri, Kullanıcılar, Şube ayarları ve öbürleri | Açık | Açık |
| Zayi & ikram (KP-49; mağazada satış dışı çıkış Stok çıkışı'yla) | Açık | Kapalı |

### Şube tipine göre ekranlar: kararlar

- **Karar: Stok sayımı ve Zayi & ikram perakendede kapalı (KP-49).** Sayım, eldeki stok, mal girişi ve tahmini stok
  tümüyle hammadde üstünde (`stock_counts`, `stock_ledger_moves` hammaddeye bağlı); perakende şubede sayılacak hammadde
  yok. Zayi & ikram kafenin hammadde ve reçete tüketimidir; mağazada satış dışı çıkış Stok çıkışı'yla okutulur. "Tümü"de
  Zayi'nin AsilPOS bölümleri yalnız kafelerin kasalarınındır.
- **Sayım hatırlatmaları perakende şubeyi saymaz**: ay sonu bildirimi, sabah e-postası ve zil (o şube seçiliyken de,
  "Tümü"de de) yalnız Stok sayımı açık şubelerin sayımına bakar (`countProgressByBranch`); hammadde listesi işletme geneli
  olduğu için perakende şube önceden hep "sayımı girilmedi" diye çıkıyor, bağlantı kapalı ekrana gidiyordu.
- **Hakediş süresi** (komisyonun son günü ve gecikme uyarısı) yalnız komisyon ekranı açık şubelerin (kafe ve Türkiye)
  sürelerinden hesaplanır: yemek kartı açık yabancı kafe şubesinin varsayılan süresi Tuzla'nın uzun platform süresini
  kısaltmaz.
- **Karar: Maaşlar yabancı şubede kapalı, Personel belgeleri ve avanslar açık.** Maaş ekranı net maaştan Türkiye'nin SGK
  oranlarıyla brüt ve işveren maliyeti çıkarır; ülkeye göre bordro sonraki iş. Belgeler ve avanslar kişileri Maaşlar'dan
  alır: yabancı şubede kişi yokken boş durum metni kişinin "Tümü" görünümünde Maaşlar'dan şubesi seçilerek
  eklendiğini ve maaşının Türkiye'nin SGK oranlarıyla hesaplandığını söyler (`calisanYokMetni`). Personel belgelerinde SGK
  işe giriş yalnız Türkiye'deki kişide beklenir (15 Aralık 2026; [PERSONEL-BELGE.md](PERSONEL-BELGE.md)).
### Şube tipine göre ekranlar: yemek kartı ve banka POS

- **Yemek kartı Türkiye'ye özel** (katalogda ülke koşulu, M-Pesa'nın Kenya koşulunun eşi; `OZELLIK_KATALOGU`):
  ülkesi Türkiye olmayan kafe şubesi sihirbazda ve kısa formda yemek kartısız doğar, Özellikler kartında ve sihirbazda
  yemek kartı seçeneği yok, gönderilirse "bu şube türünde yok" diye reddedilir; ülke Türkiye'den başka ülkeye
  değişince özellik düşer. Türkiye kafe şubesi (kısa form dahil) bugünkü gibi yemek kartıyla doğar. Kural gelmeden
  kaydedilmiş özellik veride kalır ama ekran ve hakediş zaten ülke koşuluyla kapalı.
- **Banka POS kartı her şubede**: "Banka POS ve yazarkasa" kartı (Şube ayarları) Türkiye şubesinde bugünkü gibi.
  Ülkesi Türkiye olmayan şubede kartın adı **Banka POS**; Türkiye'nin yazarkasaları (Pavo, TokenX, Beko) seçenekte yok,
  "Başka bir cihaz" ve "Belirtilmedi" kalır; sicil yerine "Cihazın seri no" (`tillDevicesFor`). Sunucu yazarkasanın yeni
  seçilmesini reddeder, kural gelmeden kaydedilmiş değer aynen kalabilir (`tillDeviceError`). Bankası alanının örneği
  ("ör. Garanti BBVA") yalnız Türkiye şubesinde.
- **Akşam hatırlatmasının cihazı**: yabancı şubede cihaz seçilmemişse metin "Pavo'nun" değil "banka POS'unun gün sonu
  fişi" der (`tillDeviceFor`); Türkiye şubesinde bugünkü gibi.
### Şube tipine göre ekranlar: menü, kapalı ekran ve eylemler

- **Menü**: kenar çubuğu, telefonun çekmecesi, alt menü, komut paleti ve bölüm sekmeleri (Maaşlar, Nakit planı, Sayım,
  Tutarlılık) kapalı ekranı göstermez; komut paletinin kayıt araması da kapalı ekrana götüren kaydı (perakende
  şubede hammadde) listelemez. Perakende şubede "Kafe" grubunun adı **Mağaza**; personelin alt menüsünde
  Siparişler, Karaoke ve Reçeteler yerine Zayi, Kontrol ve Vardiya; stoğu açık mağazada alt menü Sayım'la başlar (rol başına
  hücreler: [MAGAZA-STOK.md §14](MAGAZA-STOK.md#14-kim-ne-görür-ne-yapar-kp-56)). Bugün'ün kapalı
  ekrana giden satırları (ay sonu sayımı, Paraşüt ürün bağlantıları, fiyatsız hammadde) da yok; "Bugün kafede" kartının
  yerinde "Bugün mağazada" kartı ([BUGUN.md › Mağaza şubesinde](BUGUN.md#mağaza-şubesinde)).
- **Personelin Yardım'ı** (`/panel/yardim/personel`, 15 Aralık 2026) menüyle aynı kurala (iş türü ve para birimi) okuyanın
  şubesinde bakar: kapalı ekranın günün sırası adımı ve soruları çıkmaz. **Mağaza şubesinde** (0.137.0) kafenin soruları
  yerine mağazanın kendi Yardım'ı çizilir, şubenin dilinde; yöneticinin Yardım'ı da mağaza seçiliyken öyledir
  ([MAGAZA-STOK.md §17](MAGAZA-STOK.md#17-mağazanın-yardımı-22-aralık-2026)). Yabancı kafede kasa anlatımı (yazarkasa ve
  kasa istekleri dahil) yok: Türkiye'nin cihazlarını anlatır. Türkiye kafelerinde (Tuzla, Marina) ve şubesiz hesapta
  değişmez (`tests/yardim-personel.test.ts`).
- **Adresle açılırsa** ekran "Hammaddeler bu şubede kullanılmıyor" der ve açık olduğu şubelerin düğmelerini verir
  (`src/components/panel/tip-kapisi.tsx`, `FeatureOff`). Düğmeler yalnız ekranın o şubenin tipinde ve (özelliğe bağlı
  ekranda) özelliğinde açık olduğu şubeler (`ekranAcikSubeler`); özelliğin "bu şubede kullanılmıyor" kartı da (komisyon,
  karaoke, siparişler) tipte kapalı şubeyi listelemez: yemek kartı kaydı kalmış yabancı kafe şubesi komisyonun
  düğmelerinde yok. Hiçbir düğme kapalı ekrana götürmez. Kart şubenin dilindedir (20 Aralık 2026, KP-49'un bıraktığı;
  mağaza ekranlarının kapısı gibi, şubenin `locale`'i): İngilizce şubede (Nairobi) "Waste & comps is not used in this
  branch", "Open in Tuzla, Marina. …" (`tipKapaliMetni`, `TIPLI_EKRANLAR`'ın `en` adı; kafenin Stok sayımı mağazanın
  "Stock count"ıyla karışmasın diye "Ingredient stock count"). Türkçe şubede metin aynı. Para
  biriminin kartı ("Bu ekran bu şubenin para biriminde henüz gösterilmiyor") kişinin dilindedir (`src/lib/ekran-para-metin.ts`):
  dilini English seçen İngilizce görür, seçmeyen Türkçe. Eylemlerin reddi Türkçe kaldı
  (`tests/gerekceli-artiklar.test.ts`, `tests/gerekceli-artiklar-db.test.ts`).
- **Eylemler sunucuda reddedilir**: kapalı ekranın veri yazan eylemleri (hammadde, fiyat onayı, reçete önerisi, sayım,
  mal girişi, stok defteri, tutarlılık, Paraşüt ve fatura okuma, maaş, nakit planı, komisyon) o şube seçiliyken
  "… bu şubede kullanılmıyor" döner (`src/server/ekran-tipi.ts` › `ekranAcikOlmali`). Formun şubesini gönderen eylem
  (sayım, Şube ayarları'nın komisyon kartı) o şubenin tipine bakar. Onaylar'ın reçete incelemesi ve sabit giderler
  korunmaz: ekranları her şubede açık.
- **Kasa raporunun WhatsApp metni** ("WhatsApp ile gönder", "Metni kopyala") ülkesi Türkiye olmayan şubede yok (Türkçe
  kasa metni; `TIPLI_BOLUMLER`); Kasa raporu alıcıları kartında WhatsApp numarası alanı da yok. Kart numarayı
  göndermez, sunucu gönderilmeyen numaraya dokunmaz: kayıtlı numara silinmez.
### Şube tipine göre ekranlar: Şube ayarları ve örtük Tuzla bağı

- **Şube ayarları** (`/panel/subeler/[id]`): şubenin tipine göre ilgisiz kartlar gizlenir (`TIPLI_AYAR_KARTLARI`).
  Ülkesi Türkiye olmayan şubede Paraşüt hesabı, paket servis platformları ve komisyon kanalları yok, banka POS kartında
  yazarkasa türü (Pavo, TokenX, Beko) yok; perakende şubede paket servis, komisyon, faturayla stok girişi ve stok defteri
  kipi yok. Kafe Türkiye şubesinde sayfa bugünkü gibi.
- **Örtük Tuzla bağı yalnız kafe Türkiye şubesinde** (`varsayilanSubeyeOrtukBaglanir`, `src/lib/branch-settings/rules.ts`
  › `settingMode`): ülkesi Türkiye olmayan ya da perakende şube Paraşüt hesabı, komisyon kanalları, eski kasa ay yedeği
  ve çalışma takvimi gruplarında satırı yokken **kendi** değeriyle başlar (takvim ayda 30 gün ve 20:00, komisyon
  varsayılan süreler, ay yedeği kapalı); Tuzla'nın değerini okumaz, Tuzla'nın kartında "bu ayarı kullananlar" arasında
  sayılmaz. İsterse Şube ayarları'ndan elle "Tuzla ile aynı" seçilir (Paraşüt ve komisyonda yalnız aynı tipteki şubeler
  arasında; aşağıda). Yabancı şube Paraşüt hesabı açmaz (hesap listesinde yok, eşitlenmez); perakende Türkiye şubesi
  kendi hesabıyla başlar, bağlanana kadar eşitlenmez. Yeni kafe Türkiye şubesi bugünkü gibi Tuzla'ya örtük bağlıdır.
- **Paraşüt ve komisyonda "aynı" yalnız aynı tipteki şubeler arasında** (sahibin kararı, 15 Aralık 2026: Türkiye ve Kenya
  ayrı; `TIPLI_GRUPLAR`): Paraşüt hesabı yalnız Türkiye şubeleri, komisyon ve yemek kartı kanalları yalnız Türkiye kafeleri
  arasında bağlanır. Seçim listesinde o tipte olmayan şube yok; şubenin kendisi o tipte değilse liste boş. Sunucu iki ucu da
  denetler: "Nairobi şubesinde Paraşüt kullanılmıyor (Türkiye'deki şubelerde)", "… şubesinde komisyon ve yemek kartı
  kullanılmıyor (Türkiye'deki kafelerde)". Yalnız yeni bağ reddedilir: kural gelmeden kurulmuş bağ okunur, silinmez.
  Açık bir Türkiye mağazası Marina'nın komisyon kartındaki seçeneklerden de düşer; Tuzla ve Marina'nın seçimleri bugünkü gibi (`tests/tr-ke-sube-ayarlari.test.ts`;
  tarayıcıda `scripts/magaza-tr-ke-e2e.ts`, elle).
- Açık kalan, tipe göre süzülmeyenler (sonraki iş): Ürünler & kârlılık, Fiyatlar ve Analiz & senaryo (kafenin reçeteli
  ürünleri; perakende kataloğu gelince), Onaylar'ın reçete ve fiyat bölümleri, Ayarlar'ın KDV oranları ve muhasebe
  paketi (firma geneli), kasa raporunun yazarkasa Z fotoğrafı, sesli asistan. Ülkeye göre bordro sonraki iş: yabancı
  şubenin çalışanı bugün Türkiye'nin SGK oranlarıyla hesaplanıyor.
### Şube tipine göre ekranlar: para birimi (9 Aralık 2026)

Panel bugün her tutarı Türk lirasıyla yazar. Para birimi Türk lirası olmayan bir şube (Kenya, KES) açılınca ekranlar
şubenin para birimine kademeli geçecek; geçiş sürerken o şubede hiçbir ekran tutarı "₺" ile göstermesin diye tipin
üstüne ikinci bir boyut geldi (P3; kayıt `src/lib/ekran-para.ts` › `EKRAN_PARA_SINIFI`). Her panel ekranı üç sınıftan
birindedir:

| Sınıf | Anlamı | Para birimi Türk lirası olmayan şubede |
| --- | --- | --- |
| Parasız | Tutar göstermez ve yazmaz: Vardiya, Kontrol listeleri (düzenleme ve geçmiş dahil), Hatırlatıcılarım, Personel belgeleri, Tahmini stok, Kullanıcılar, Şubeler, Şube ayarları, Yardım, Hesabım | Açık |
| Para | Tutar gösterir ya da yazar ve henüz şubenin para birimine geçmedi: geri kalan 32 ekran (Maaşlar, Ürünler, Şube karşılaştırma, Ayarlar…) | Kapalı |
| Hazır | Şubenin para birimine geçti: Kasa raporu (P8a; kasanın şubesinin para biriminde, KES kuruşsuz), Onaylar ve Teslim defteri (0.136.0; kart ve satır kendi şubesinin para biriminde, para birimleri toplanmaz), Bugün (P8; mağazada parasız, aşağıda), Genel bakış, Satışlar ve Gelir-gider (P10a; Türkiye'ye özgü kartlar düşer, aşağıda), Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme (P10b; yalnız şubenin kendi kayıtları, aşağıda) ve mağazanın Ürünler, Ürün bul (KP-23), Stok özeti (KP-24a) ve sayım ekranı (KP-24b: yöneticinin farkın değeri) | Açık |

- **Bugün mağaza (perakende) şubesinde parasız açılır** (KP-56, 14 Aralık 2026): Nairobi gibi para birimi Türk lirası
  olmayan mağazada Bugün kapalı değildir; para biçimleyen kart (Şubelerde dün / bugün, İçgörüler, kritik stok, Yaklaşan
  ödemeler) çizilmez, Yapılacaklar'da yalnız o para biriminde açık ekrana götüren satırlar (kontrol listeleri, kasa)
  kalır, "Bugün mağazada" kartı ve Hatırlatıcılarım durur. Ayrıntı [BUGUN.md › Mağaza şubesinde](BUGUN.md#mağaza-şubesinde).
- **Bugün kafe şubesinde şubenin para biriminde açılır** (P8, 15 Aralık 2026; kayıtta Bugün'ün sınıfı şube tipine göre:
  kafede hazır, mağazada parasız): Mombasa gibi yabancı para birimli kafede Şubelerde dün / bugün, İçgörüler ve kritik
  stok kartı tutarı şubenin para biriminde yazar. Yaklaşan ödemeler kartı (işletme geneli Türk lirası) ve "Ayın işleri
  Genel bakış'ta" bağlantısı (Genel bakış orada açık ama ayın işlerini çizmez; P10a) çizilmez; Yapılacaklar'da kapalı ekrana götüren satır (ödeme,
  fatura, onay, fiyat, sayım) yoktur, kasa satırları şubenin para biriminde kalır.

### Para birimi: yabancı şubenin hazır raporları (P10a, P10b, P11; 15 Aralık 2026)

- **Genel bakış, Satışlar ve Gelir-gider yabancı para birimli şubede açık** (P10a, 0.90.0, 15 Aralık 2026): tutarlar
  şubenin para biriminde (KES kuruşsuz), para dönüşümü yok. Türkiye'nin KDV'si, bordrosu, ürün kataloğu ya da işletme
  geneli Türk lirası kayıtlarıyla kurulan kartlar çizilmez; başta "Kenya şubesinde KDV hariç rakamlar henüz
  hesaplanmıyor" notu neyin neden düştüğünü söyler. Genel bakış'ta POS cirosu ve günlük ortalama ciro (KDV dahil),
  günlük ciro grafiği, kasa ve harcama artışı içgörüleri; Satışlar'da ayın cirosu, ay bilgisi ve elle girilen satış satırları (ürüne
  bağlanmaz, P7); Gelir-gider'de salt okunur yıl tablosu (açık gün, KDV dahil ciro, şubenin kendi sabit giderleri ve
  harcamaları). Kâr hedefi ve Gelir-gider'in elle hücresi o şubede reddedilir; Türkiye ürününe bağlayan ve ürün açan
  Satışlar eylemleri P7'nin metniyle reddedilir. Kart kart liste [PARA-BICIMI.md › Dönüşen ekranlar](PARA-BICIMI.md#dönüşen-ekranlar).
- **Yabancı şubede KDV hariç ciro ve kayıtlı giderlerle kâr** (P11, 0.92.0, 15 Aralık 2026): Genel bakış ve Gelir-gider
  ayın KDV hariç cirosunu şubenin ülkesinin oranıyla bulur (Ayarlar'ın Türk oranıyla değil; Kenya %16): günün KDV'si
  kasanın KDV dökümünden, dökümü olmayan gün ülkenin standart oranıyla, ay günlerin toplamı; ciro ay bilgisinden
  yazıldıysa ayın tamamı aynı oranla. Kâr "kayıtlı giderlerle"dir: KDV hariç ciro − şubenin kendi sabit giderleri ve
  aylık harcamaları (Gelir-gider'de gösterilen satırlar); mal stoğunun değişimi ve bordro dahil değil, maaşlar Aylık
  harcamalar'a yazıldıysa girer. Genel bakış'ta "Net satış (KDV hariç)" ve "Kâr / zarar (kayıtlı giderlerle)" kartları,
  Gelir-gider'de "Aylık ciro (KDV hariç)" ve kâr satırı; iki ekran aynı sayıyı verir. Ay sonu tahmini, kâr hedefi ve
  başabaş kapalı kalır (Türkiye bordrosu ve Türk lirası mal maliyeti). Mağazada (perakende) brüt marj PN12'den beri
  kataloğun alış fiyatıyla: alış fiyatı × satılan adet, maliyeti bilinmeyen satış ayrı ve brüt kâra girmez; yalnız
  yönetici görür ([PARA-BICIMI.md › Brüt marj](PARA-BICIMI.md#dönüşen-ekranlar)). Ülkenin vergi tablosu yoksa KDV
  hariç ciro hesaplanmaz, P10a'nın notu kalır. Kenya'nın kasa günü P12'den beri kabul edilir: geçiş gününden sonraki
  günler kasanın dökümünden, öncekiler oranla. Türkiye şubelerinde ve "Tümü"de hiçbir şey değişmedi. Kural ve gerekçe
  [PARA-BICIMI.md › Dönüşen ekranlar](PARA-BICIMI.md#dönüşen-ekranlar).
- **Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme yabancı para birimli şubede açık** (P10b, 0.91.0,
  15 Aralık 2026): şubenin kendi kalemleri, harcamaları, zayi kayıtları ve kasa farkları şubenin para biriminde (KES
  kuruşsuz) yazılır ve gösterilir; para dönüşümü yok. Maaşlar, kira stopajı, faturadaki KDV, başabaş, işletme geneli
  kalemler ve harcamalar, faturalar ve zayi ile ikramın malzeme maliyeti (Türk lirası reçete) çizilmez; başta not neyin
  neden düştüğünü söyler. Formda yalnız aynı para birimli şubeler seçilir, "İşletme geneli" yok. Tutar yazan eylem
  kaydın şubesine bakar (`ayniParaKaydi`): Tuzla ya da "Tümü" seçiliyken yabancı şubenin kaydına, yabancı şube
  seçiliyken Türkiye şubesinin ya da işletme genelinin kaydına yazılmaz. Personelin zayi isteği Onaylar'a gider
  (0.136.0). Şube karşılaştırma, İşçilik / ciro ve Kaçak raporu "para"da kaldı (lira ile şilin aynı tabloda
  toplanamaz, ülkeye göre bordro yok; reçete maliyeti ve sayım P12). Kaçak raporu mağazada hazır (PN13): mağazanın
  sayımlarından, şubenin para biriminde. Ayrıntı [PARA-BICIMI.md › Dönüşen ekranlar](PARA-BICIMI.md#dönüşen-ekranlar).
- **Kafenin hazır ekranları Kasa raporu, Bugün, Genel bakış, Satışlar, Gelir-gider, Sabit giderler, Aylık harcamalar,
  Zayi & ikram ve Kayıp önleme** (öbür hazır ekranlar mağazanın; mağazada Zayi & ikram tipte kapalı). Biçimleyicinin
  temeli geldi (P5; `paraBicimi`, `seciliPara`, `useParaBicimi`; adımlar [PARA-BICIMI.md](PARA-BICIMI.md)); KDV hariç
  ciro ve kayıtlı giderlerle kâr P11'de, kasanın günü P12'de (0.93.0) geldi. Ekranını dönüştüren iş onu "hazır"a taşır ve
  sekme çubuğuna seçili şubenin para birimini verir; hazır ekranın ağacı tl ailesini doğrudan almaz, "₺" / " TL" yazmaz.

### Para birimi: kapalı ekranlar ve eylemler

- **İşletme geneli ekranlar ayrıca kapalı**: Faturalar, Tedarikçiler, cari hesap ve Ödemeler şubesiz (işletme geneli)
  kayıtları gösterir; bu kayıtlar Türk lirası sayılır. Sınıfları ne olursa olsun yabancı para birimli şubede kapalı
  kalırlar ("hazır"a geçmeleri yetmez, ayrı karar ister; kayıtta `isletmeGeneli`).
- **Kapalı ekran** menüde (kenar çubuğu, çekmece, alt menü, komut paleti ve kayıt araması, bölüm sekmeleri) yoktur; hiç
  ekranı kalmayan grup başlığıyla düşer, tek ekranı kalan grup doğrudan ona bağlanır. Adresle açılırsa "Bu ekran bu
  şubenin para biriminde henüz gösterilmiyor" der; düğmeler yalnız ekranın gerçekten açık olduğu şubelere götürür
  (`EkranKapisi`, `tipKapisi`; kontrol sunucuda, kapalıyken ekranın verisi okunmaz). Hem tipte hem para biriminde
  kapalı ekranda tipin metni gelir. Alt menüde kapalı öğelerin yerine Vardiya ve Kontrol listeleri girer.
- **Eylemler sunucuda reddedilir**: tutar yazan eylemler (personel avansı, şube fiyatları, kasadaki
  fiyatların işaretlenmesi, faturanın ve faturanın şubesinin yazımı, cari borç ve ödeme, ödeme hatırlatıcısı, tedarikçi
  kartı ve geçmişi, mal girişi, transfer ve iptali, stok defteri, sayımın ek kalemleri, maaşlar) kaydın şubesi (formun
  şubesi ya da seçili şube) yabancı para birimliyse "… bu şubenin para biriminde henüz kullanılamıyor" döner
  (`paraAcikOlmali`; tipe bağlı ekranın eylemi `ekranAcikOlmali` ile iki boyuta birden bakar). Kapı yalnız seçili
  kapsama değil, **kaydın şubesine** de bakar: Tuzla ya da "Tümü" seçiliyken de yabancı para birimli şubeye mal girişi,
  transfer ya da maaş yazılmaz (transferde iki uç; Maaşlar'da kişinin eski ve yeni şubesi, yalnız ad ve sıra serbest,
  çünkü "Tümü" listeyi bütün kaydeder). "Geri al" uçları (harcama, fatura) kaydetmenin kapısından geçer. Hazır ekranın
  eylemini para kapısı reddetmez: Satışlar'ın ay bilgisi ve satış satırı ile Gelir-gider'in açık günü P10a'dan, sabit
  gider, yatırım ve aylık harcama P10b'den beri şubenin para biriminde yazılır (KES'te küsurat reddedilir; kaydın şubesi
  başka para birimindeyse "Bu kayıt başka bir para biriminde tutuluyor…"). Gelir-gider'in elle hücresi ve kâr hedefi
  yabancı şubede kendi metinleriyle, ürüne bağlama ve ürün açma P7'nin metniyle reddedilir; elle hücre yabancı şubenin
  sabit giderine hiçbir kapsamda yazılmaz. Zayi ve geç zayi isteği P10b'den beri bu kapıdan geçmez: kayıt adetle
  yazılır, personelin isteği her şubede Onaylar'a gider (0.136.0).
- **Faturanın şubesi Türk lirasıyla çalışan şubedir**: yabancı para birimli şube fatura penceresinin, toplu "Şube ata…"nın
  ve tedarikçi kartının "Faturaların şubesi" seçeneklerinde yoktur, eylem reddeder (`invoiceBranchError`). Eski kayıtta
  kalmış böyle bir kart varsayılanı ya da Paraşüt hesabının şubesi yok sayılır: yeni fatura şubesi seçilmemiş açılır
  (`tlFaturaSubesi`; elle girilen fatura ve eşitleme).
- **Kasa raporu açıktır** (P8a, 0.85.0): rapor, sayım, kasadan çıkan ve banka POS toplamı kasanın şubesinin para
  biriminde yazılır ve gösterilir; KES'te küsuratlı tutar reddedilir. Personelin kasa
  istekleri (düzeltme, silme, geç rapor, kasadan çıkanın değişikliği, fotoğraf kaldırma, kapalı gün) Onaylar'a gider ve
  orada aynı para biriminde karara bağlanır (0.136.0). WhatsApp metni yalnız Türkiye şubesinde.
- **Şube ayarları** açıktır: para gösteren kartı yok. Kasa raporu alıcıları kartının "Deneme e-postası" örnek raporu
  kartın şubesinin para biriminde yazar.
- **Tuzla, Marina ve "Tümü"de hiçbir şey değişmez**: para birimi boyutu yalnız tek şube seçiliyken ve o şubenin para
  birimi Türk lirası değilken çalışır (`tests/ekran-para.test.ts` menüyü KP-10'un altınıyla karşılaştırır,
  `tests/ekran-para-db.test.ts` her ekranın kapısını fikstürle eklenmiş KES şubesinde ve Türkiye şubelerinde dener).
- **Yeni ekran sınıfsız eklenemez**: her sayfa ve menü hedefi kayıtta olmalı; "parasız" ekranın sayfası ve kullandığı
  yerel kod (simge düzeyinde içe aktarma ağacı, ortak bileşenler dahil) tl ailesine ulaşmaz (biçimleyiciyi ad alanıyla
  içe aktarmak da sayılır), "₺" ya da kelime olarak "TL" ("Tutar (TL)", " TL", sayıya bitişik "TL") yazmaz.
  İstisna satır içi ve gerekçelidir (`para-ağacı:` yorumu). Emin olunamayan ekran "para"dır; kayıtta olmayan adres
  yabancı şubede kapalı sayılır.
- **Bu kapının dışında kalanlar** (P3'ün yazıldığı gün; sonra kapandı): zil ve asistan panel düzeninde durur, sayfanın
  kapısının dışındadır, metinlerini şubenin para biriminde P8 yazar. MCP ve dışa aktarım seçili şubeye bakmaz, kendi
  kuralı P6'da. "Tümü" yabancı şubenin tutarını P4'ten beri toplamaz. Kenya şubesi bu üçü bittikten sonra açıldı (P9). Zil kasa raporu satırlarını yalnız kasa raporu kasanın para biriminde açıksa üretir (15 Aralık 2026;
  [BILDIRIMLER.md](BILDIRIMLER.md)); Kasa raporu P8a'dan beri hazır olduğu için Kenya kasasında satırlar şilinle çıkar.

### Perakende kataloğu (KP-20, 11 Aralık 2026)

Perakende şubenin ürünleri kafenin ürün tablolarında değil, şubeye bağlı ayrı bir katalogdadır (alanları ve kuralları
geliştirici notunda: [PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md)).
Kafe ekranlarına tek perakende ürünü girmez. Katalog "Tümü"de ve kafe şubesinde açılmaz; müdür yalnız kendi şubesininkini
görür. Kataloğunda ürün olan şubenin ülkesi, para birimi ve iş türü değişmez; şube silinmez, kapatılır.
Kataloğun ürünleri mağazanın kasasına menüyle iner: yeni ürün, ad, fiyat ve kategori değişikliği kasaya kendiliğinden
gider; arşivlenen ya da satış dışına alınan ürün kasada satıştan kalkar, fiyatı girilmemiş ürün kasaya gitmez. Barkod, stok
kodu, çeşit ve liste fiyatı da gönderilir; kasada görünmeleri kasanın bunları okuyan güncellemesiyle olur. Alış maliyeti
kasaya hiç gitmez. Türkiye ve Kenya mağazaları ayrıdır (15 Aralık 2026; koşul şubenin ülkesinden, dilinden değil): vergi
dairesinin (KRA) alanları (menşe ülke, ambalaj ve miktar birimi, sınıflandırma kodu) yalnız Kenya mağazasında; Türkiye
mağazasında ürün formunda, toplu işlemde ve katalog dosyasında yoktur, kayıtlı değer silinmez. Türkiye'de vergi alanı ve
dosyadaki sütunu "KDV oranı" adını taşır; mal kabulde belge numarasının örneği de şubenin ülkesine göredir. Mağaza
varsayılan KDV oranını ülkesinin oranlarından kendisi seçer ("Mağazanın KDV'si": Ürünler
ekranında yönetici ve o mağazanın müdürü, Şube ayarları'nda yalnız yönetici); ürün kendi oranını seçebilir. Türkiye'deki
mağaza oran seçmemişken kendi oranı olmayan ürünler kasaya gitmez: oran tahminle yazılmaz ([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md)
§7.1).

## Açılış saatleri (4 Aralık 2026)

Şube sayfasında (yalnız yönetici, yalnız **siteye bağlı** şubede: şube özelliği `site`) **Açılış saatleri** kartı: yedi gün,
her gün açık/kapalı, açılış ve kapanış (kapanış açılıştan önceyse gece yarısını geçer, "10:00 - 02:00"). Saatin **tek
kaynağı sitedir** (laffogato.net): panel kopya tutmaz; kart her açılışta sitenin `GET /api/panel/hours` ucundan okur,
Kaydet `POST /api/panel/hours`'a yazar (imza ve anahtar karaoke/menü bağlantısınınki, `KARAOKE_SYNC_SECRET`;
`src/server/site-hours.ts`, sözleşme `src/lib/site-hours.ts`, sitedeki belge `docs/PANEL-HOURS.md`). Site, uygulama ve
masa siparişi bu saati kullanır (masa siparişi ve site hemen, uygulama birkaç dakikada).

- Kaynak cümlesi: "Sitedeki varsayılan" (henüz yazılmamış; Marina'nın kodu 10:00 - 23:00), "Panelden girildi",
  Tuzla'da "Sitenin Ayarlar › Saatler'inde girilmiş. Saatler buradan değişir; site ve uygulama buradan alır." Saatin tek
  yazanı bu kart: sitenin Ayarlar › Saatler sekmesi salt okunur (site #340), saati gösterir, düzenlemez.
- **Sitenin varsayılanına dön** yalnız panelden girilmiş saatte (`weeklyHours: null`); Tuzla'da site bunu kabul etmez.
- Kart kendi Suspense'inde: site yavaşsa ya da yanıt vermezse yalnız kart gecikir, hata kartın içinde yazılır; site
  bağlantısı kurulu değilse kart yok. Sitenin 400 yanıtındaki alan günün adıyla söylenir.
- Değişiklik işlem geçmişine "Açılış saatleri" satırı (şubenin), günler Pzt, Sal, Çar, Per, Cum, Cmt, Paz (`weeklyHoursLog`; 0.174.0'dan
  önceki satırlarda Pazartesi ile Pazar "Paz", Cuma ile Cumartesi "Cum" yazar, eski satır değişmez). Asistan bu işi yapmaz (hariç; ASISTAN-ISLEMLER.md § 4).

## Şube başına ayarlar (25 Kasım 2026)

Şubeye göre değişebilen ayarlar şube başına tutulur (tablo `branch_settings`, migration 0081; grup başına şube başına
bir satır). Gruplar kodda: `src/lib/branch-settings/groups.ts`; kurallar `src/lib/branch-settings/rules.ts`; okuma ve
yazma `src/server/branch-settings.ts`.

| Grup | Alanlar | "Diğer şubeyle aynı" | Eski kaydın sahibi |
|---|---|---|---|
| `kasa.rapor` Kasa raporu alıcıları | e-posta adresleri, e-posta açık / kapalı, WhatsApp numarası | evet | Tuzla (varsayılan şube) |
| `kasa.calisan` Çalışanların gün sonu e-postası | çalışan adresleri, tutarlar görünsün mü | hayır: liste şubenin kendisinin | Marina (AsilPOS'un şubesi) |
| `parasut` Paraşüt hesabı | yalnız bağ; hesabın ayarları ve oturumu Paraşüt ekranında, hesap adıyla ([PARASUT.md](PARASUT.md#şube-başına-paraşüt-hesabı)) | evet, yalnız Türkiye şubeleri arasında (= aynı hesap, tek eşitleme); kapatılınca **kopyalanmaz**, boş hesapla başlar | Tuzla (varsayılan şube; `parasut.settings` ve `PARASUT_*`) |
| `komisyon` Komisyon ve yemek kartı kanalları | kanal başına ödeme süresi ([KOMISYON.md](KOMISYON.md)) | evet, yalnız Türkiye kafeleri arasında; sahibin varsayılanı "aynı" | Tuzla (`integration_state` › `komisyon.ayar`) |
| `pos.lafpos` AsilPOS bağlantısı ve geçiş günü | geçiş günü; AsilPOS'un imza anahtarı (**şifreli**, isteğe bağlı; yoksa `ASILPOS_SYNC_SECRET`) | hayır: geçiş günü şubenin kendi kasasının, AsilPOS en çok bir şubenin kasası | Marina (`settings` › `lafposGecisGunu`; değeri yalnız AsilPOS'un şubesininki okunur) |
| `modpos` eski kasa ay yedeği | ay rakamına yedek ([MODPOS-API.md](arsiv/MODPOS-API.md) › Ay rakamına yedek); anahtar şube başına ortamda kalır | evet | Tuzla (`settings` › `modposAyYedegi`) |
| `isletme.takvim` Çalışma takvimi | ayda açık gün (başabaş, günlük giderler); kasa raporunun beklendiği saat (zil ve Bugün; 12:00–23:00, varsayılan 20:00) | evet | Tuzla (`settings` › `acikGun`; saat bugün sabitti) |
| `kasa.cihaz` Banka POS ve yazarkasa | cihaz (Pavo, TokenX, Beko, başka; ülkesi Türkiye olmayan şubede yalnız başka), yazarkasa sicil no, bankası | hayır: cihaz şubenin kendisinin | yok (boşken her şey bugünkü gibi) |
| `kasa.kor` Kör sayım | açık / kapalı ([KASA-RAPORU.md](KASA-RAPORU.md#kör-sayım)): personel önce sayılan nakdi kilitler, fark sonra görünür | hayır: ayar şubenin kendisinin | yok; seçilmemişken varsayılan: eski kasa kullanan şubede açık, AsilPOS'un şubesinde kapalı |
| `vardiya.hazir` Hazır vardiyalar | sabahçı ve akşamcı: kullanılıyor mu, başlangıç ve bitiş ([VARDIYA.md](VARDIYA.md#şube-ayarı-26-kasım-2026)); Vardiya ekranının S / A düğmeleri, "s" / "a" kısaltması, yazarak doldurma, PDF ve asistanın vardiya kartı | hayır: saatler şubenin açılışına bağlı (Tuzla ile Marina'nınki bugün de ayrı) | yok; seçilmemişken bugünkü sabit saatler (`SHIFT_PRESETS`: Tuzla 09:00–18:00 / 16:00–01:00, Marina 09:30–18:30 / 13:00–22:00, öbür şubede hazır vardiya yok) |
| `pos.menu` Menünün kaynağı | kip: kasa ürünü ve fiyatı nereden alır (`site`, `karma`, `panel`; [ASILPOS.md](ASILPOS.md#kasanın-menü-ucu-30-kasım-2026)). Şube ayarları › AsilPOS › "Menünün kaynağı" kartında yalnız yönetici değiştirir: `site` ↔ `karma` serbest, `panel` kasanın engelsiz ve taze geçiş raporuyla ([ASILPOS.md › Kasanın geçiş raporu](ASILPOS.md#kasanın-geçiş-raporu-30-kasım-2026)) | hayır: bir şubenin kipi öbürünü izlemez | yok; satırı olmayan şube `site` (bugünkü davranış) |
| `stok.defter` Faturayla stok girişi | faturanın hammaddeye bağlı kalemleri stoğa kendiliğinden girsin mi: **tarihli** değişiklik listesi ("şu günden itibaren aç / kapa"; [STOK-DEFTERI.md](STOK-DEFTERI.md#9-faturayla-stok-girişi-şube-ayarı)). Şube ayarları kartı yalnız şubeye fatura geliyorsa görünür; yalnız yönetici | hayır: ayar şubenin kendisinin | yok; seçilmemişken varsayılan AÇIK (bugünkü davranış: eşlenmiş kalem faturanın gününde girer) |
| `sube.kimlik` İşletme adı ve fiş | işletme adı, adres, telefon, fiş üstü, fiş altı: AsilPOS kasasının fişinde ve başlığında görünür, bağlantı sorusunun yanıtında `kimlik` olarak kasaya gider ([ASILPOS.md](ASILPOS.md) › Kimlik); yalnız yönetici | hayır: adres ve telefon şubenin | yok; boşken hiçbir alan kasaya gitmez, kasa kendi ayarını kullanır |
| `magaza.kdv` Mağazanın KDV'si | **yalnız mağaza şubesinde** (iş türü perakende): kendi oranı seçilmemiş ürünlerin kasaya giden KDV kodu, ülkenin tablosundan (Türkiye 20, 10, 1, 0; Kenya B, C, A; [PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §7.1). Ürünler ekranında (yönetici ve o mağazanın müdürü) ve Şube ayarları'nda (yalnız yönetici). Seçim aynı işlemde mağazanın menü işaretini oynatır. Kafe şubesinde kart da okuma da yok | hayır: oran mağazanın kendisinin | yok; seçilmemişken Türkiye'de kendi oranı olmayan ürün kasaya gitmez, Kenya'da B |
| `ozet.taban` Haftalık özetin tabanı | **yalnız para birimi Türk lirası olmayan şubede** (kendi haftalık özeti olan): tutarlı maddenin (kasa eksiği) ve stok farkının tabanı, şubenin parasıyla tam sayı; bundan az tutarlı madde şubenin haftalık özetine girmez ([HAFTALIK-OZET.md](HAFTALIK-OZET.md) › Başka para birimli şube). Çevrilmez; alanın yanında şubenin para birimi. Stok farkı alanı yalnız stok kaynağı o şubede açıkken. Türk lirası şubesinde kart da okuma da yok (özeti işletme geneli) | hayır: iki şubenin parası ayrı olabilir | yok; girilmemişken bugünkü sayılar (100 ve 500, şubenin parasıyla) |

### Şube ayarları: "Diğer şubeyle aynı", geçiş ve okuyanlar

- **"Diğer şubeyle aynı"**: açıkken şube kendi değerini tutmaz (satırda `same_as`), bağlandığı şubenin değerini kullanır;
  değer tek yerden düzenlenir. Kapatılınca o anki değer şubeye kopyalanır, sonra ayrı düzenlenir. Gizli alanlar
  (şifreli, `secrets` sütunu) kopyalanmaz, yeniden girilir; istemciye yalnız "kayıtlı mı" gider. Bugün yalnız AsilPOS'un
  anahtarı gizli alan.
- **Bağ tek adımlıdır**: hedef başka şubeye bağlı olamaz, kendine bağ ve döngü yok (sunucu ve veritabanı denetler).
  Paraşüt ve komisyonda iki uç da o tipte olmalı (aşağıda, "Paraşüt ve komisyonda 'aynı' yalnız aynı tipteki şubeler
  arasında").
  Varsayılan şube (Tuzla) öbürlerinin örtük hedefidir, kendisi bağlanamaz. Başka şube bir şubenin ayarını kullanıyorsa o
  şube kapatılamaz ve silinemez ("Marina, kasa raporu alıcıları için Bodrum şubesinin ayarını kullanıyor; önce ayırın").
- **Geçiş: veri göçü yok, hiçbir şey yapmadan çalışır.** Satırı olmayan şube eski genel kayıttan (`integration_state` ›
  `cash.settings`, `komisyon.ayar`; `settings` tablosunun alanları grubun `legacySettings`'iyle: `lafposGecisGunu`,
  `modposAyYedegi`, `acikGun`) okur, ama yalnız kaydın sahibi şube: alıcılar Tuzla'nın, çalışan listesi Marina'nın. "Aynı" sunulan
  grupta öbür şubeler örtük olarak Tuzla'ya bağlı başlar (bugünkü tek liste). Kasa raporu alıcılarında bu örtük bağ yalnız
  geçişte var olan Marina'da sürer (`implicitLinkFor`): sonradan açılan şube satırı yokken kendi boş listesiyle başlar, raporu
  Tuzla'nın ya da ortamın alıcılarına gitmez, e-posta gönderilmez ve kart "Bu şubenin alıcısı yok" der (0.54.2). Öbür
  gruplarda (Paraşüt hesabı, komisyon kanalları, eski kasa ay yedeği, çalışma takvimi) örtük bağ yalnız kafe Türkiye
  şubesinde: ülkesi Türkiye olmayan ya da perakende şube satırı yokken kendi değeriyle başlar ([Şube tipine göre
  ekranlar](#şube-tipine-göre-ekranlar-9-aralık-2026)). Kayıt yoksa ortamın alıcıları
  (`CASH_REPORT_RECIPIENTS`; yalnız Tuzla'nın ve ona bağlı şubelerin). İlk kayıtta satır yazılır, eski kayıt bırakılır (geri dönüş güvenli).
- **Okuyanlar şubeyi verir** (`loadCashSettings(şube)`; şubesiz çağrı kalmadı, `tests/branch-settings.test.ts`): kasa
  raporu e-postası raporun şubesinin alıcılarına, deneme e-postası kartın şubesininkine, WhatsApp metni raporun şubesinin
  numarasına; AsilPOS gün sonu, Pavo ve fotoğraf e-postaları gün sonunun şubesinin alıcılarına ve o şubeye açık bildirim
  adreslerine (bütün şubeler ya da o şube; `dayEndRecipients(db, şube)`, şube zorunlu), çalışanların kısa e-postası
  gün sonunun şubesinin çalışan listesine. Zil ve "bu adres hangi listede" (Hesabım, Kullanıcılar) bütün açık
  şubelerin listelerine bakar.
### Şube ayarları: ekran, yazım, yedek ve Paraşüt hesabı

- **Ekran**: Ayarlar › Şube ayarları (tek şube seçiliyken doğrudan o şubenin ekranı, "Tümü"de Şubeler listesi; özet
  satırı alıcıların, Paraşüt'ün (yalnız Türkiye şubesinde) ve birden çok kasada komisyon (yalnız Türkiye kafesinde) ile
  takvimin kaynağını, karaokenin şubesini ve kullanılmayan özellikleri söyler; her fiziksel şubenin satırında
  "Alıcılar: Tuzla ile aynı" çipi ve **Ayarlar**). Şube ayarları ekranının en üstünde Özellikler kartı (yukarıda). Şube ayarları ekranı
  (`/panel/subeler/[id]`, yalnız yönetici) şubeyi adresten alır, panelin seçicisini değiştirmez. Kasa sayfasının Rapor
  alıcıları kartı aynı bileşen (`src/app/panel/kasa/cash-settings.tsx`, verisi `src/server/cash/settings-card.ts`);
  "Tümü"de her şube bölümünde kendi kartı. Birden çok kasa açıkken kartın ilk satırı "Tuzla ile aynı" anahtarı; açıkken
  form çizilmez, Tuzla'nın alıcıları salt okunur görünür ve "Tuzla şubesinde düzenle" bağlantısı çıkar. Tuzla'nın
  kartı "Marina şubesi de bu alıcıları kullanıyor" der. Çalışan listesi alanı AsilPOS'lu şubede (ya da listesi doluysa);
  alanı olmayan kartın kaydı çalışan listesini göndermez, liste değişmez.
- **Yazım**: yalnız yönetici; değer, bağ ve işlem geçmişi tek işlemde, aynı grubun yazımları sıraya girer (grup başına
  işlem kilidi). Başka şubenin alıcılarını kullanan şubeye alıcı yazılmaz (eski sekme bağlı şubenin değerini sessizce
  ayırmasın): önce "aynı" kapatılır.
- **Yedek**: değerler ve bağ dosyaya girer, `secrets` sütunu girmez ([YEDEK.md](YEDEK.md)).
- **Paraşüt hesabı**: Şube ayarları ekranındaki Paraşüt kartı "Tuzla ile aynı" anahtarını ve kullanılan hesabın
  durumunu gösterir; hesabın bilgileri Paraşüt ekranında o şube seçiliyken girilir. Ayrı hesabın faturaları o şubenin
  (`invoices.branch_id`; Bağlantı kartından kapatılabilir), ortak hesabınki tedarikçinin varsayılan şubesini alır
  ([Faturanın şubesi](#faturanın-şubesi-25-kasım-2026)). Tek şube seçiliyken öbür şubenin faturası Faturalar'a,
  Gelir-gider'e ve Maliyet'e girmez (Vergi, Nakit ve Ödemeler firma geneli; [PARASUT.md](PARASUT.md)). Şubeler
  listesinde "Paraşüt: Tuzla ile aynı" çipi (yalnız Türkiye şubesinin satırında; alıcıların çipi her şubede). Şubenin
  hesabından fatura gelmişse şube silinemez. Ayrı firma
  bağlanırken vergi numarası öbür hesabın firmasınınkiyle aynı çıkarsa (ya da okunamazsa) yetki yazılmadan "Aynı vergi
  numarası mı?" diye sorulur: aynı işletmeyse doğru yol "Tuzla ile aynı"dır, faturalar iki kez sayılmasın
  ([PARASUT.md › Aynı vergi numarası mı?](PARASUT.md#şube-başına-paraşüt-hesabı)).

### Şube ayarları, ikinci tur (25 Kasım 2026): komisyon ve AsilPOS

Komisyon, AsilPOS, eski kasa, çalışma takvimi ve banka POS: hepsi Şube ayarları ekranında birer kart
(`src/app/panel/subeler/[id]/`; "Diğer şubeyle aynı" anahtarı tek bileşen, `src/components/panel/same-as-toggle.tsx`; kart
verisi `branchSettingView`, `src/server/branch-settings-view.ts`, gizli alan değerden çıkarılır). Okuyanlar şubeyi verir:

- **Komisyon**: süreler şube başına girilir, ama faturalar, hakediş ve işaretleri işletmenindir (hangi şubenin
  sözleşmesine düştükleri bilinmez). Bu yüzden hakedişin son günü **yemek kartı açık şubelerin en kısa süresiyle**
  hesaplanır (`businessPayDays`): Komisyon & hakediş (seçici ne olursa olsun), zil, Bugün, sabah e-postası ve haftalık
  özet aynı son günü görür, kısa süreli şubenin gecikmesi kaçmaz. Şubeler "aynı"yken (sahibin varsayılanı) bugünkü
  gibi. Kanallar kartı iki ekranda aynı bileşen (`ChannelSettingsCard`), seçili şubenin kendi sürelerini düzenler;
  kartın kaydı kartın şubesine, bağlı şubeye yazılmaz. Kart yemek kartı özelliği açık şubede (ya da başka şube bu
  şubenin sürelerini kullanıyorsa: "X şubesinde düzenle" boş sayfaya çıkmasın; Şube ayarları'nın eski kasa kartı da öyleydi,
  29 Kasım 2026'da kaldırıldı).
- **AsilPOS**: her kasanın (şubenin) kendi geçiş günü ve anahtarı (çok şube, 27 Kasım 2026; okuyucu
  `src/server/pos/tills.ts` `loadPosTills` / `switchDayOf`, eski kayıt doğrudan okunmaz: `tests/sube-ayarlari-2.test.ts`).
  Geçiş günü bu satıra yazılır (Yönetim konsolu › şube › Şube işlemleri; Asil yönetim panelinin Ayarlar › AsilPOS'u yalnız
  gösterir); kasa kaynağı başka şubeye geçerse Marina'nın günü ona geçmez. Anahtar şubeyi tanıtır: panel isteğin şubesini imzanın tuttuğu anahtardan bulur (`resolvePosCaller`);
  iki şubenin anahtarı aynı olamaz, ortamdaki anahtar yalnız Marina'nın ve yalnız Marina'nın saklanan anahtarı yokken.
  Anahtarlar önbellekli (kayıtta düşer; önbellek ön süzgeç: imza tutunca anahtarlar veritabanından yeniden okunur,
  döndürülen eski anahtar başka sunucu örneğinde de hemen geçmez, [ASILPOS.md](ASILPOS.md); veritabanı okunamazsa uç
  500 `server_error`, 503 `not_configured` yalnız anahtar yokken), tarayıcıya, işlem geçmişine ve yedeğe gitmez.
  Kaydetme ve silme asıl yöneticinin parolasıyla, yalnız Yönetim konsolunda (anahtar gün sonu yazımlarının güven kökü). Asil yönetim panelinde kart kasası AsilPOS olan ya da AsilPOS kurulumu
  yapılmış şubede durumu ve geçiş gününü gösterir, alan ve düğme yerine "Bu iş Yönetim konsolunda yapılır". Ayarlar ›
  AsilPOS anahtarın nereden okunduğunu yazar, şube sayfasına bağlanır. Kasa kaynağı başka şubeye geçerse eski şubede
  kalan anahtar konsoldaki şube sayfasından silinir ("Eski AsilPOS anahtarı").
  Kütükte AsilPOS'un şubesi yoksa (tek şubeli eski kurulum) geçiş günü eski genel kayda yazılır, okuyan da oradan okur.

### Şube ayarları, ikinci tur: eski kasa, çalışma takvimi ve banka POS

- **Eski kasa**: ay rakamına yedek şube başına; föy yalnız anahtarı açık şubenin föyüyse aya girer, hiçbir şubede açık
  değilse föy tablosu okunmaz. Ekrandaki anahtar ve Şube ayarları › eski kasa kartı 29 Kasım 2026'da kaldırıldı ([planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)):
  değer olduğu gibi okunur.
- **Çalışma takvimi**: ayda açık gün veri kümesine seçili şubenin değeriyle girer (Genel bakış ve Analiz'in başabaşı,
  günlük sabit giderler; "Tümü"de Tuzla'nınki); Ayarlar › Reçete ölçüleri'nden kaldırıldı (eski sekmenin gönderdiği
  alan yok sayılır). Kasa raporunun beklendiği saat: zil kasa kasa (şubenin saatinden sonra "Bugünün kasa raporu
  bekliyor"), Bugün seçili şubenin saatiyle, "Tümü"de kasa satırları her kasanın kendi saatiyle (ekran her birinde
  kendini yeniler). Personel Yardım'ı varsayılan saati yazar, şubeye göre değişebildiğini söyler.
- **Banka POS ve yazarkasa**: kasa raporu e-postasının yazarkasa başlığı ("Pavo · sicil AB123 · Z no 12"), akşam
  hatırlatmasının fişi ("TokenX'in gün sonu fişi"; belirtilmediyse Pavo, bugünkü metin) ve AsilPOS cihazı henüz
  göndermediyse gün sonu fotoğrafının okunması (TokenX ve Beko ayrı mali Z basar, Pavo basmaz). Eski kasa şubesinde cihaz
  yalnız e-postanın başlığına girer; "Başka bir cihaz" başlığa yazılmaz, yalnız sicil no. **Beko (Token kablolu)**
  (TUT-1 PR-8, 3 Aralık 2026): Tuzla'nın yazarkasası listede; kimliği AsilPOS'un sağlayıcı adıyla aynı (`tokenkablo`).
  AsilPOS'un gönderdiği cihaz her zaman önce gelir, ayar yalnız onun yedeği; akşam hatırlatması Beko'da "Beko
  yazarkasadan alınan Z raporu"nu ister.
- **Tek kasa açıkken** (ör. kapalı şubenin sayfası) şube başka şubeye bağlıysa "aynı" anahtarı yine çizilir: form
  düzenlenebilir görünüp kayıt reddedilmesin.

### Şube ayarları: hazır vardiyalar, paket servis ve ortak kalanlar

- **Hazır vardiyalar (26 Kasım 2026)**: Şube ayarları ekranında **Hazır vardiyalar** kartı
  (`src/app/panel/subeler/[id]/shift-presets-card.tsx`, kayıt `saveShiftPresets`): sabahçı (S) ve akşamcı (A) için
  anahtar ve başlangıç / bitiş saati. Ayarı olmayan şube bugünkü sabit saatleri kullanır (davranış değişmez); iki vardiya
  da kapatılınca şubede hazır vardiya yoktur. Saatler kutunun okuyucusuyla okunur (gece yarısını geçen bitiş ertesi gün,
  en çok 16 saat); 01:00–09:00 arasına uzanan vardiyada kart uyarı seslerinin o saatlerde çalmadığını söyler. Okuyan
  `loadShiftPresets(şube)` (`src/server/vardiya/presets.ts`): Vardiya ızgarası, PDF, yazarak doldurma ve asistanın
  vardiya kartı. Ayrıntı [VARDIYA.md › Şube ayarı](VARDIYA.md#şube-ayarı-26-kasım-2026).
- **Paket servis bağlantıları (29 Kasım 2026)**: Şube ayarları ekranında, yalnız kasası AsilPOS olan şubede
  (`src/app/panel/subeler/[id]/paket-servis-card.tsx`): şubenin Trendyol Go Yemek ve Yemeksepeti bilgileri (şifreli, geri
  gösterilmez), "Anahtar gelince platformu kendiliğinden aç" anahtarı (varsayılan açık) ve platform başına kasanın son
  raporu. Bu grup "Diğer şubeyle aynı" sunmaz: platform bilgileri şubenindir. Ayrıntı ve kasayla sözleşme
  [ASILPOS.md › Paket servis bağlantıları](ASILPOS.md).
- **Şimdilik ortak** (ekran adıyla söyler): uyarı sesi saatleri (09:00–01:00, alt sınır en erken açılan şubenin,
  Tuzla'nın açılışı; tarayıcıda ve bildirim işçisinde, `public/sw.js`, sabit), kontrol listesi hatırlatma saatleri (tek
  dilim takvimi). Şube başına olmayacaklar: KDV, reçete parametreleri, fire, hedef maliyet, FIFO başlangıcı,
  kategori ve POS eşlemeleri, site bağlantı sırrı, bildirim gönderen ve vade günleri.

## Faturanın şubesi (25 Kasım 2026)

Sahibin isteği: "Tuzla seçiminde Tuzla'ya ait, Marina seçiminde yalnız Marina'ya ait bilgiler çıksın; Tümü'nü seçersem
karışık çıksın." İki şube aynı Paraşüt hesabını kullandığı için faturalar şubesiz (işletme geneli) geliyor, iki şubede de
görünüyordu. Artık her faturanın üç hâlinden biri var (kurallar `src/lib/invoice-branch.ts`, `tests/fatura-sube.test.ts`;
veritabanı `tests/fatura-sube-db.test.ts`):

| Hâl | Sütunlar | Tek şube seçiliyken | Gelir-gider |
|---|---|---|---|
| Şube (Tuzla, Marina, laffogato.net) | `invoices.branch_id` | Yalnız o şubede | Şubenin hücresinde; Tümü'nün şube kırılımında şubenin sütununda |
| **İşletme geneli** (bilinçli: muhasebe, ortak hizmet) | `branch_id` boş, `company_wide` açık | **İşletme geneli kayıtlar** alanının kipiyle ([şube ayrımı 2](#işletme-geneli-kayıtlar-şube-seçiliyken-yalnız-not-şube-ayrımı-2-ve-3-2-aralık-2026)): "Yalnız not"ta (varsayılan) listede, toplamda ve sayıda yok, yalnız "N işletme geneli fatura · Tümü'de" notu; "Tutarla göster"de "İşletme geneli" rozetiyle | Şubede "İşletme geneli payı (bilgi)" satırında ("Tutarla göster"de); Tümü'de bir kez |
| **Şubesi seçilmemiş** | ikisi de boş | Görünmez; uyarı sayar | Tümü'de sayılır (şube kırılımında İşletme geneli sütununda); hiçbir şubede yok |

- **Yeni fatura** (eşitleme, `newInvoiceBranch`): önce **tedarikçinin varsayılan şubesi** (Tedarikçiler › Düzenle ›
  Faturaların şubesi: şube, İşletme geneli ya da seçilmedi; `suppliers.default_branch_id`, `default_company_wide`);
  yoksa faturayı getiren Paraşüt hesabı yalnız bir şubeye bağlıysa (şubenin "Paraşüt: Kendi ayarı"; Bağlantı kartındaki
  anahtar açıkken) o şube; o da yoksa şubesi seçilmemiş. (2 Aralık 2026'dan önce hesabın şubesi tedarikçinin
  varsayılanından önce gelirdi; sahibin kararıyla tersine döndü.) Elle eklenen fatura pencerenin seçimini, seçilmediyse tedarikçinin varsayılanını alır. Var olan faturanın
  şubesi eşitlemede değişmez.
- **Elle seçim**: Faturalar'da fatura penceresinin **Şube** alanı, toplu seçimde **Şube ata…** (Geri al'lı), "Şubesi
  seçilmemiş" süzgeci; Tahmini stok › Marina'ya gelen faturalar; tedarikçi sayfasında "Hepsini … yap". Hepsi tek eylem
  (`setInvoiceBranch`: yalnız yönetici, tek işlem, işlem geçmişine "Faturanın şubesi"). Tutar, ödeme ve cari değişmez.
- **"Şubesi seçilmemiş" kutusu** (Faturalar, "Tümü"de, birden çok kasa açıkken): faturalar tedarikçi tedarikçi ve
  **kanıta dayalı öneri** (`suggestInvoiceBranch`): tedarikçinin varsayılanı; faturanın günü yalnız bir şubenin açık olduğu
  döneme düşüyorsa o şube (Marina'nın açılış gününden önce Tuzla; açılış günü kütükte boşsa bu kanıt yok); tedarikçinin
  şubesi seçilmiş öteki faturaları ve kasadan ödemeleri (Kasadan çıkanlar'ın mağaza adı) tek bir şubeyi gösteriyorsa o
  şube. Kanıt karışık ya da yoksa öneri yok. **Öneri yazılmaz**: satırdaki düğme ya da "Önerilenleri uygula" (onaylı
  pencere) yazar; "Seçilen şube tedarikçinin varsayılanı da olsun" açıkken kart da güncellenir (tarih kanıtı kartı
  değiştirmez). Tek şube seçiliyken Faturalar ve Paraşüt ekranı "N faturanın şubesi seçilmemiş" uyarısını gösterir.
- **Süzülenler**: Faturalar (liste ve toplamlar), Gelir-gider, Genel bakış ve Maliyet (`loadModel`; `invoiceScopeWhere`,
  `src/server/invoice-scope.ts`; ikinci parametre işletme geneli faturaların kipi), Paraşüt ekranının fatura sayıları ve bekleyen ürünleri, tahmini stok (yalnız Marina'nın
  faturaları). Tedarikçiler'de bakiye ve ödemeler firma kipinde **firma geneli**, şube kipinde şubenin faturalarıyla (işletme geneli faturalar "Tutarla göster"de) (27 Kasım 2026, [şube ayrımı parça 4](#alanlar-ödemeler-nakit-planı-tedarikçiler-komisyon-parça-4));
  tedarikçi sayfası her faturanın şubesini rozetinde yazar. Vergi ve KDV firma geneli (bütün faturalar; şubeye bölünmez);
  Nakit planı ve Ödemeler kişinin şube görünümüyle.
- **Geçiş** (`0087_fatura_sube`, `0088_fatura_sube_veri`, `0089`): tahminle şube yazılmadı. Ayrı Paraşüt hesabından
  "işletme geneli" seçimiyle gelmiş faturalar bilinçli işletme geneli sayıldı; tahmini stoğun "Marina'ya gelen faturalar"
  seçimi (`stock_receipts`) faturanın şubesi oldu ve tablo kalktı (tek doğruluk kaynağı `invoices.branch_id`). Gerisi
  (bugüne kadarki bütün ortak hesap faturaları) **şubesi seçilmemiş**: kutuda öneriyle bekler.
- **Davranış değişikliği** (sahibe söylenecek): geçişten sonra tek şube seçiliyken Faturalar ve Gelir-gider'de eski
  faturalar görünmez, ta ki şubeleri seçilene kadar; "Tümü"nün rakamları değişmez. Şubesi seçilen harcamaya bağlı fatura
  (ör. Temizlik & Sarf) o şubenin kârına girer (önceden her şubede bilgi satırındaydı). Aynı veride eski kuralla
  karşılaştırma (`scripts/fatura-kalem-karsilastir.ts`, [PARASUT.md › 5f](PARASUT.md)): başlangıç verisinde şube
  seçiliyken şubenin mal alışı (bilgi) 0'a, "İşletme geneli payı (bilgi)" şubesi seçilmemiş komisyon faturaları kadar
  iner; şubenin kârı değişmez. Rakamlar `tests/fatura-kalem-karsilastirma.test.ts`'te kilitli.
- Şubenin varsayılanı olarak seçilmiş şube silinemez (verisi var sayılır; `branchUsageCount`).

## "Tümü"nün ay bilgisi (denetim 13 Kasım 2026, P02)

"Tümü" şubelerin toplamıdır. Kasa satırları (rapor, AsilPOS gün sonu, eski kasa kaydı) şubesini taşır (`tillRows`,
`src/server/data/cash-reports.ts`); ay bilgisi şöyle kurulur (`src/lib/cash-month.ts`, `src/server/data/dataset.ts`):

| Ne | Kural |
|---|---|
| Açık gün, raporlu gün | **Günde bir kez**: Tuzla ve Marina aynı gün açıksa bir gün. Personel ve oranlanan sabit gider bu günle bölünür, oran en çok 1 (iki şube açıkken maaş ve kira iki kat sayılmaz); günlük ortalama ve ay sonu öngörüsü de bu günle |
| Ciro, indirim, ödenmez | Şubelerin toplamı |
| Kaynak önceliği | Rapor > AsilPOS gün sonu > föy, **aynı şubenin aynı gününde**: bir şubenin raporu ötekinin föyünü düşürmez |
| Elle yazılan ay bilgisi | Her şube kendi elle yazdığı ve kasasıyla çözülür, sonra toplanır (`resolveBranchMonths`): Marina'nın elle yazdığı ciro Tuzla'nın kasa cirosunu silmez. Elle yazılan açık günün hangi günler olduğu bilinmediği için şubelerin en büyüğü alınır; kasadan gelen günler yalnız açık günü kasadan gelen şubelerin satırlarıyla birleşir (elle daha az gün yazan şubenin kasa günleri girmez). Kartlı oran ciro ağırlıklı |
| Açılış ayı | Her şube kendi açılış günüyle (`tillOpenedOn`): raporlar açılış gününden beri girildiyse ay yarım sayılmaz, cirosu "Tümü"nün toplamına da girer |
| Personel ve sabit gider | Şubeye bağlı kişi ve kalem "Tümü"de de kendi şubesinin günüyle oranlanır (açılış ayında açılış gününden; şube görünümüyle aynı); işletme geneli kalem işletmenin günüyle |
| Biten ay | Ayın sonuna kadar oranlanır: ayın 1'inde 00:00-05:00 arası son günün raporu daha beklenirken de kira ve maaş tam ay (`prorationDays`) |

Aynı kuralla: Genel bakış'ın günlük ciro grafiği günün şubelerini tek çubukta toplar; nakit planının ve haftalık özetin
satışı ödenmez / ikram hariç ciroyla (`dayRevenue`); Bugün'ün şube kartı föyden sayılan günü de çizer.

### Aydan aya rozetler ve haftalık kıyas aynı şubelerle (25 Kasım 2026, denetim bulgusu 65)

"Tümü"nün toplamı yeni açılan şubeyi de içerdiği için toplamları kıyaslamak açılışı büyüme gibi gösteriyordu: Marina 13
Kasım'da açıldı, Genel bakış'ın Kasım rozeti Ekim'e göre, Aralık rozeti Marina'nın yarım Kasım'ına göre artış diyordu;
30 Kasım'ın haftalık özeti iki şubeli haftayı tek şubeli dört haftayla kıyaslayıp "önceki 4 haftaya göre %X fazla"
diyecekti.

| Ne | Kural |
|---|---|
| Yeni şube | Açılış günü (Şube ayarları) önceki ayın 1'inden sonra olan şube; açılış günü yazılmamışsa ilk verisi önceki ayda ya da bu ayda başlayan şube (Tuzla hep eski) (`sameBranchBasis`, `src/lib/same-branches.ts`) |
| Genel bakış, "Tümü" | Yeni şube varsa POS cirosu ve günlük ortalama rozeti iki ayda da açık şubelerin ay bilgisiyle (`Month.byBranch`; günlük ortalama şube şube POS ÷ açık gün, toplanır); ipucu "Rozet: Ekim 2026 ayına göre yalnız iki ayda da açık şubelerle (Tuzla); Marina 13 Kasım'da açıldı, kıyas dışı." der. Şubeye bölünemeyen rakamların (net satış, brüt ve net kâr) rozeti çizilmez, ipucu nedenini söyler. Yeni şube yoksa ve şube seçiliyken rozetler eskisi gibi |
| Haftalık özet, kasa cirosu satırı | Kaynak Genel bakış'ın ay rakamıyla aynı kasa satırları (`tillRows`: raporu olmayan AsilPOS günü gün sonundan; önceden yalnız kasa raporları). Geçen haftanın her günü önceki dört haftanın aynı günüyle şube şube eşlenir (Kıyas kartının şube-gün eşlemesi, `comparePairs`; [KIYAS.md](KIYAS.md#şube-eşleme)); iki günü de bilinen şube-gün iki tarafa girer. Önceki bir haftada hiç günü olmayan şube adıyla söylenir: "… önceki 4 haftayla aynı (aynı şubelerle: Marina önceki haftalarda yoktu)" ([HAFTALIK-OZET.md](HAFTALIK-OZET.md)) |

## Kasa raporu "Tümü"de (20 Kasım 2026)

Kasa raporu şube başınadır: günün raporu, devir zinciri, yazarkasa Z sırası, eski kasa kaydı, AsilPOS gün sonu, kasadan
çıkanlar ve ay satırı şubenin kendi kasasınındır. "Tümü" bunları birleştirmez:

- **Kasa raporu sayfası**: "Tümü"de yöneticinin günden güne görünümü her açık şubeyi kendi bölümünde gösterir (üstte
  şube kısayolları). Form (personel ve yöneticinin günü) kasanın şubesinindir: seçili fiziksel şube; "Tümü" ya da online
  kanal seçiliyken Tuzla (`currentTillBranch`) ve sayfa bunu not olarak yazar. Önceden "Tümü"de günün raporu koşulsuz
  `limit(1)` ile okunuyor, Marina'nın raporu görünürken kayıt Tuzla'ya iniyordu; geçmişte günün iki raporundan biri
  düşüyordu.
- **Form kasasını taşır** (21 Kasım denetimi #12): kasa raporu, geç rapor, düzeltme ve silme isteği, kasadan çıkan
  satırı ve ekleme isteği sayfanın çizdiği kasanın kimliğini gönderir; sunucu onu doğrular (etkin fiziksel şube;
  şubesine kilitli personelde yalnız kendi şubesi, `formTillBranch` › `formTillError`) ve yazımı o kasanın kapsamında
  çalıştırır (`withBranchScope`: kapı, kilit ve okumalar da o şubenin). Çerez sekmeler arasında ortaktır: önceden başka
  sekmede seçici Marina'ya geçince açık kalan Tuzla formu Marina'ya yazıyordu. Kimliği göndermeyen eski sekme seçili
  kasaya yazar, "Tümü"de birden çok kasa açıkken reddedilir. Form anahtarı kasayı da taşır: seçici değişince yarım form öbür kasada kalmaz.
- **Bugün'ün kasa satırları** ve **zil** aynı kasayı okur: "Tümü"de birden çok kasa açıkken her şube ayrı, değilse tek
  kasa (`currentTillBranch`). Online kanal seçiliyken 27 Kasım'dan beri kasa satırı yok, Bugün "Bu kanalın kasası ve
  stoğu yok" der ([Şube ayrımı › Ayarsız sızıntılar](#ayarsız-sızıntılar-parça-2); önceden Tuzla'nın kasası görünüyordu). Önceden Bugün online kanalda şubesiz okuyup `online`
  kasasında rapor arıyordu: dünün eksik raporu görünmüyor, girilmiş bugünkü rapor "Henüz girilmedi" kalıyordu; Kasa
  sayfası ve zil Tuzla'yı gösteriyordu (denetim 21 Kasım #26).
- **Tek kasa okumaları** (`getCashReport`, `previousCarryOver`, `nextReportAfter`, `previousOkc`, `nextOkc`,
  `loadMonthEntry`, AsilPOS günü, kasadan çıkanlar, zayi) verilen şubeyle ya da kasanın şubesiyle okur; kayıtlı raporun
  e-postası, WhatsApp metni ve bütünlük denetimi raporun kendi şubesiyle.
- **E-posta ve WhatsApp şubeyi yazar** (21 Kasım denetimi #2): iki şubenin aynı günkü raporu aynı numarayı taşır ve
  aynı alıcılara, aynı sohbete düşer. Birden çok kasa açıkken konu, başlık ve metnin ilk satırı numaranın yanına şubenin
  adını yazar ("KR-20261120 · Marina"); e-postanın "Panelde aç"ı `&sube=` ile o şubenin gününü açar (zil gibi). İşlem
  geçmişinin anahtarı şubenin günüdür (`cashLogKey`). Tek kasada metin ve bağlantı bugünkü gibi.
### Kasa raporu "Tümü"de: personel ve zayi istekleri, personelin yetkisi

- **Personel istekleri** (düzeltme, silme, geç rapor, kasadan çıkan): onay isteğin kendi raporuna ve şubesine yazar,
  yöneticinin şube seçimine değil (önceden "Tümü"den onaylanan Marina önerisi Tuzla'nın raporuna yazılıyordu). Konu
  şubenin günü (`cashDaySubject`: Tuzla `gun:G`, öteki `gun:G:şube`); bir şubenin raporu girilince ya da silinince
  yalnız o şubenin istekleri kapanır. Onaylar kartı birden çok şube açıkken şubeyi adıyla gösterir ve "Günü aç" /
  "Raporu aç" `&sube=` ile o şubenin gününü açar; kasadan çıkan ve fotoğraf kaldırma kartları da (fotoğrafta raporun
  şubesi; önceden şubesizdi, bağlantı yöneticinin seçili kasasını açıyordu, denetim 21 Kasım #29).
- **Zayi istekleri** (geç kayıt, silme): Onaylar kartının bağlamı isteğin şubesinden, yöneticinin seçiminden değil
  (denetim 21 Kasım #28): geç kayıtta isteği açanın şubesi (yükteki `branchId`; eski isteklerde Tuzla), silmede kaydın
  şubesi. Günün kasa raporu (Z ödenmez, gönderildi mi, kasa e-postası uyarısı), o günün aynı kalemden kayıtları, aynı
  kalemin bekleyen öteki istekleri ve kayıtlı ikram o şubenin; maliyet modeli şubenin kapsamıyla, istekte şube başına
  bir kez (`loadBranchModelOnce`). Kart birden çok şube açıkken şubeyi adıyla yazar, "Günü aç" `&sube=` ile açar.
- **Personelin yetkisi** (günü hâlâ düzenleyebilir mi, fotoğrafı görebilir mi, geç rapor açık mı, zayiyi doğrudan
  girip silebilir mi): başka şubenin raporu bu şubenin gününü açmaz ya da kapatmaz (`staffDayOpen`, `staffLateDayOpen`,
  zayide `wasteLock`: yeni kayıtta ve geç kayıt isteğinde kaydın ineceği şube, silmede kaydın kendi şubesi; denetim
  21 Kasım #13). Önceden zayi kilidi şubesizdi: iki şube dünü ve bugünü girince dün personele hiç kapanmıyor, Tuzla'nın
  raporları Marina'nın unutulan dününü kapatıyordu.
### Kasa raporu "Tümü"de: kapalı gün ve kasanın kanıtı şubenindir

- **Kapalı gün** şubenindir (denetim 13 Kasım KP-05; `special_days.branch_id`, göç 0063). Kasa'nın "Kafe kapalıydı"sı
  ve personelin bildirimi formun kasasını yazar; bildirimin onayı bildirimin şubesine (yöneticinin seçimine değil; konu
  Tuzla'da `gun:G`, ötekinde `gun:G:şube`). Şubesi boş satır işletme genelidir ("Bütün şubeler", eski
  satırlar) ve her şubede kapalı sayılır. İleri tarihli kapalı gün (Kasa raporu, 4 Aralık 2026'dan beri; Özel günler
  bölümü kaldırıldı) formun kasasına yazılır, müdür yalnız kendi şubesine; bütün şubelerin satırını yalnız yönetici siler. Kanıt (rapor, AsilPOS gün sonu, kasadan çıkan, zayi) o şubenin kayıtlarıdır: Marina'nın raporu
  Tuzla'nın işaretini kaldırmaz, Tuzla'nın bildirimini engellemez. Bir şubenin kanıtı işletme geneli tek günlük işareti
  yalnız o şube için kaldırır: satır o gün raporu olmayan öteki etkin fiziksel şubelere şubeli kalır, onaylı
  bildirimleri oraya geçer (`clearClosedMark`). Bugün, zil ve AsilPOS durumu her kasanın eksiğini kendi şubesinin
  işaretiyle susturur. Zilin ve sabah e-postasının **dünkü kontrol listeleri** de şube şube (22 Kasım 2026;
  `closedMarksOn`, `closedForBranch`): hiç açılmamış liste yalnız kendi şubesi kapalı işaretliyse eksik sayılmaz; bütün
  şubelerin listesi işletme kapalıysa (işletme geneli işaret ya da o gün açık her şubenin kendi işareti). E-postada
  kapalı şubede günün izi varsa (şubenin raporu ya da başlamış listesi) eksikler yine yazılır. Önceden ikisi de herhangi
  bir şubenin işaretine bakıyordu: Marina dün kapalıyken Tuzla'nın eksik listesi zile düşmüyor, Tuzla'nın kapalı
  gününün listesi Marina'nın raporu yüzünden e-postada eksik yazılıyordu. AsilPOS'un gün sonu kanıtı şube verilmeyen
  okumada da yalnız AsilPOS'un şubesinindir (Tuzla'nın eski deneme satırı sayılmaz). Birden çok kasa açıkken kontrol
  listesi ve işlem geçmişi de şube şubedir (24 Kasım 2026 şube kapsamı; `branchChecklistRuns`, `branchStaffWrites`,
  `src/lib/closed-days.ts`): şubenin listesi (şablonun şubesi) ve şubenin personelinin yazımı kırmızı; bütün şubelerin
  listesi ve şubesiz personelin yazımı yalnız uyarıdır ("Şubesi belli olmayan N iz", `sharedTraces`; onayı ve personelin
  bildirimini kapatmaz), öbür şubeninki sayılmaz. Kendi tablosunda şube şube sayılan işlemler (kasa raporu, kasadan
  çıkan, zayi ve ikram) işlem geçmişinden ikinci kez sayılmaz; silme kaydı sayılır (satır tablodan gitti). Karaoke
  yalnız karaokenin şubesinde sayılır. Sitenin sipariş sayıları da bildirilen şubenin (`fetchSiteDayCounts(gün, şube)`,
  `&branch=`); şubesiz eski site Marina için "okunamadı" sayılır (onayı kapatmaz). Tek kasada liste, işlem geçmişi ve
  karaoke bugünkü gibi o kasanın kanıtıdır. Önceden Tuzla'nın listesi, Tuzla'ya kilitli personelin kaydı ya da karaoke
  Marina'nın kapalı gün bildirimini kapatıyordu. Z no ve
  açılış sürekliliği şube başına bakılır (`closedDayEvidence`, `onNextReport`; denetim 21 Kasım #1): Tuzla'nın ertesi
  günkü Z'si Marina'nın önceki Z'siyle karşılaştırılıp onaylı işaret silinmez, onay "kafe açık görünüyor" diye
  engellenmez, Marina'nın açılışı Tuzla'nın devriyle tutmuyor diye zile yazılmaz. Fotoğraftan okunan eski kasa Z'sinin
  "eski bir Z raporu olabilir" denetimi de formun kasasının önceki raporuyla (`previousZNo`); yazarkasa Z'sinin
  büyüklük denetimi (son 28 günün ortancası, docs/YAZARKASA-Z.md) de o şubenin raporlarıyla (`okcTypical`). Önceden
  iki şubenin toplamı karışıyordu: ortanca öbür şubeye kayıyor, büyük şubenin gerçek Z'si "çok büyük" görünebiliyordu.

## Ayarlar'da kasa kartları (25 Kasım 2026)

Ayarlar'daki **AsilPOS (kasa)** kartı seçili şubeye göre (`src/lib/pos-cards.ts`; şube kapsamı C P2-2; **Eski kasa kaydı**
kartı 29 Kasım 2026'da kaldırıldı, [planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)): tek şube seçiliyken yalnız o şubenin kasası çizilir; kasası o sistem olmayan
şube ya da laffogato.net seçiliyken kart tek satıra iner: "Bu şubede kullanılmıyor", açılınca "AsilPOS Marina şubesinin
kasası; ayarları Marina seçiliyken ya da Tümü'nde görünür." ve o şubeyi seçtiren düğme (`?sube=`, bölüm açık gelir).
Satıra inen kart durumu hiç okumaz. "Tümü"de birden çok kasa açıkken kart şube adıyla (özet "Marina: …", bölüm
başlığı şubenin adı). Hangi şubenin kasasının ne olduğu kütükten: AsilPOS'un şubesi (yukarıda). Eski kasa kartı (firma
geneli, "Tuzla için"; Marina seçiliyken satıra inerdi) ve Şube ayarları'nın eski kasa kartı 29 Kasım 2026'da kaldırıldı;
kaynağı eski kasa olan şubeleri bulan `src/lib/modpos/kapsam.ts` yalnız saklanan föylerin okunmasında kalır
([MODPOS-API.md › Hangi şubede görünür](arsiv/MODPOS-API.md#1b-hangi-şubede-görünür-28-kasım-2026) tarihçedir). Tek şubeli
kurulumda kart bugünkü gibi.

## AsilPOS'a geçiş günü şubenin kasasınındır (21 Kasım 2026; çok şube 27 Kasım 2026)

Her AsilPOS kasasının kendi geçiş günü vardır (`switchDayFor`, `src/lib/pos/tills.ts`): bir şubenin günü yalnız şubenin
kasası AsilPOS ise ve gün o şubenin geçiş gününden önce değilse sayılır; eski kasa kullanan şubenin AsilPOS'tan gelen
günü (deneme) hiçbir hesaba girmez (yazılmış Kasa raporu silinene kadar sayılır). Marina 22 Kasım 2026'dan beri
AsilPOS'ta (göç 0099 kasa kaynağını AsilPOS yaptı; Marina'nın eski kasa dönemi 13–21 Kasım 2026, saklı föyü o günler için sayılmaya devam eder, föyü artık çekilmez). Tuzla'nın
eski kasa kullananda kalır: Kasa raporu, ürün listesi, ürün ikramı ve kasadaki fiyatlar Tuzla'da bugünkü gibidir; föyü
29 Kasım 2026'dan beri çekilmez (canlı bağlantı kaldırıldı), saklanan eski föyler okunur ve o günün raporuyla
karşılaştırılır. Ay ekranları eski kasa kullanan şube seçiliyken AsilPOS'u okumaz, "Tümü"de her kasayı kendi
geçiş gününden okur ve şubelerin satırlarını şube şube ayırır (iki kasanın aynı günü çift sayılmaz). Her kasanın gün sonu
Kasa raporuna kendiliğinden yazılır ve e-postası gider ([ASILPOS.md › Gün sonu otomasyonu](ASILPOS.md#gün-sonu-otomasyonu-22-kasım-2026)).
Ayrıntı: [ASILPOS.md › Şubeler](ASILPOS.md#şubeler-çok-şube-27-kasım-2026).

## Personel hesabının şubesi (16 Kasım 2026)

**Kullanıcılar & roller**'de personel eklerken ya da düzenlerken **Şube** seçilir (boş: **Bütün şubeler**).
Yönetici şubeye bağlanmaz; bütün şubeleri görür ve seçiciyle süzer.

- Şubesi seçilmiş personelin paneli **o şubede kilitli** açılır (`src/server/branch-scope.ts` › `lockedBranch`):
  çerez ve `?sube=` yok sayılır, kenar çubuğunda seçici yerine şubenin adı durur, `chooseBranchScope` başka şubeyi
  reddeder. Kasa raporu, kasadan çıkan, zayi ve kontrol listeleri o şubeye yazılır ve o şubeden okunur.
- Kilit kimliğiyle açılan kayda da bakar (21 Kasım denetimi #14; `src/server/branch-scope.ts` › `staffBranchRefusal`,
  kural `src/lib/branches.ts` › `otherBranchError`): kimlikler sıralıdır ve eylemin kimliği istemci paketindedir;
  kilit yalnız ekranı süzerse başka şubenin açık günündeki satır elle gönderilen kimlikle açılabiliyordu. Kilitli
  personel başka şubenin kasadan çıkan satırını düzeltemez, silemez, isteğe konu edemez, fiş ekleyemez; başka şubenin
  zayi kaydını silemez ve silinmesini isteyemez; başka şubenin kasa raporu fotoğrafının kaldırılmasını isteyemez, kasa
  raporu e-postasını yeniden gönderemez. Eylem "Bu kayıt Marina şubesinin; hesabınız Tuzla şubesinde" der; başka
  şubenin kasa ve fiş fotoğrafı `/api/foto/{id}`'de 403 döner. Yönetici serbest; şubesiz personel ve şubesi pasif
  personel kafe şubelerinde serbest, mağaza ve yurt dışı şubesinin kaydında değil (aşağıda, kural b). Yeni kayıt zaten formun kasasına (`formTillBranch`) ya da seçili şubeye yazılır, kilitli personelde ikisi de
  kendi şubesidir.
- Kafe şubesi pasife alınırsa kilit kalkar (kişi "Tümü"ye düşer); yönetici yeni şubesini seçer. Mağaza ve yurt dışı
  şubesinde kalkmaz (aşağıda, kural c).
- **Mağaza ve yurt dışı şubesinin personeli şubesiz kalmaz** (KP-56, 14 Aralık 2026; `src/lib/perakende/magaza-yetkileri.ts`).
  Böyle şubenin hesabı hep şubesine kilitlidir; şubesiz personel "Tümü"de ve seçicide kafeyi görür, mağazayı görmez:
  - **a.** Kullanıcılar & roller'de personelin ya da müdürün şubesi mağaza ya da yurt dışı şubesinden boşaltılamaz: kayıt
    "Nairobi mağaza ya da yurt dışı şubesi: hesabı şubesiz kalamaz. Başka bir şube seçin ya da hesabı pasif yapın" der.
    Açık fiziksel şubelerin hepsi mağaza ya da yurt dışıysa yeni personel hesabı şubesiz açılmaz ("Personelin şubesini
    seçin…"); kafe şubesi açıkken şubesiz personel bugünkü gibi açılır, kafe personelinin şubesi bugünkü gibi boşaltılır.
  - **b.** Şubesiz personelin (ve şubesi pasif kafe personelinin) şube seçicisi mağaza ve yurt dışı şubesini göstermez;
    seçim de kabul edilmez, kapsam "Tümü"ye döner (çerez elle yazılsa da). "Tümü"de de görmez: Kontrol listeleri, Bugün ve
    zil o şubelerin listesini göstermez (ortak listenin satırı orada hiç yoktur:
    [KONTROL-LISTELERI.md](KONTROL-LISTELERI.md#şubeler-16-kasım-2026)), "Hangi şubenin listesi?" sorusunda o şubelerin düğmesi yoktur, adresle (`?sube=`) açılmaz. Kasa raporu, Vardiya ve stok sayfalarının (Stok
    sayımı, Eldeki stok, Mal girişi, Geçmiş dönem, Tahmini stok) "Hangi şubenin …?" sorusunda da yalnız görebildiği şubelerin
    düğmesi vardır; görebildiği tek kafe şubesi kalınca soru hiç sorulmaz, sayfa o şubeyle açılır. O şubelere yazamaz: formun şubesi mağaza ya da yurt
    dışı şubesiyse kasa raporu, sayım, zayi ve kontrol listesi yanıtı "İzmir Mağaza mağaza ya da yurt dışı şubesi; hesabınız
    bu şubeye bağlı değil, yazamazsınız" der; o şubenin kaydı kimliğiyle açılmaz ("Bu kayıt İzmir Mağaza şubesinin; hesabınız
    bu şubeye bağlı değil"), fotoğrafı görünmez.
  - **c.** Şubesi pasife alınan mağaza ya da yurt dışı şubesinin personeli müdürün emsaliyle oturumsuzdur: oturumu yok
    sayılır, girişte "Hesabınızın şubesi kapalı: …" der, bildirim almaz. "Tümü"ye düşüp kafenin verisini görmez. Şube
    yeniden açılınca girer.
  - **d.** Şube kurulumu (Şube ekleme › hesap) şubesiz bir personel hesabını mağazanın ya da yurt dışı şubesinin hesabı
    olarak kullanırsa hesap o şubeye bağlanır (işlem geçmişinde "Kullanıcı güncellendi"); kafede şubesiz kalır.
  - **e.** Mağaza ekranları (Sayım, Mal kabul, Stok çıkışı, Ürünler, Ürün bul) şubesiz kişiye boş durum verir ("Hesabınızda
    şube yok…", şubenin dilinde) ve mağazanın verisine hiç inmez; menü, komut paleti, alt menü ve Bugün'ün mağaza kartı
    ona mağaza öğesi göstermez. Yönetici şubesizdir, her mağazayı açar.
- **Müdür** ([ROLLER.md](ROLLER.md)) de şubesine kilitlidir, şube onda ZORUNLUDUR (veritabanı kısıtı
  `users_manager_branch_ck`). Personelin kilidine ek olarak `withBranchScope` ile açılan işletme geneli ya da başka
  şubenin okumaları da şubesine daralır; şubesi pasife alınırsa kilit kalkmaz, oturumu yok sayılır (giriş de
  reddedilir).
- Kullanıcı listesinde personelin şubesi rozetle görünür. Şubeye bağlı hesap varken şube silinmez
  (`branchUsageCount`).

## Ödemeler (16 Kasım 2026)

Ödeme hatırlatıcılarının (kira, aidat, fatura, maaş …) **Şube** alanı vardır (`reminders.branch_id`; boş = **işletme
geneli**: vergi, SGK, muhasebe gibi). Sabit giderdeki kuralın aynısı:

| Ne | Kural |
|---|---|
| Ödemeler listesi, Bugün, zil, Genel bakış'ın "Yaklaşan ödemeler" kartı ve gecikme satırı | Tek şube seçiliyken **o şubenin** hatırlatıcıları; işletme geneli (şubesiz) hatırlatıcılar yalnız İşletme geneli kayıtlar "Tutarla göster" kipindeyse (varsayılan "Yalnız not": listede, toplamda ve sayıda yok, tek satır "N işletme geneli kayıt · Tümü'de"; zil "N işletme geneli ödeme yaklaşıyor · Tümü'de" der); "Tümü"nde hepsi, şubeye ait olanın başlığında şubesi ("Kira · Marina") |
| Yeni hatırlatıcı | Formdaki **Şube**; varsayılanı seçili fiziksel şube; "Tümü"nde tek etkin fiziksel şube varsa o, birden çoksa sorulur (işletme geneli yalnız açıkça seçilince) |
| Sabit giderden ekle | Kalemin şubesi (Marina'nın kirası Marina'nın ödemesi). Tek şube seçiliyken adaylar şubenin kalemleri; işletme geneli kalemler yalnız İşletme geneli kayıtlar "Tutarla göster" kipindeyse (`loadFixedForReminders`); "Tümü"de kalemin şubesi rozette |
| Ertele (tekrar eden) | Ertelenen dönemin tek seferlik kopyası serinin şubesinde kalır; önceden kopya işletme geneli iniyor, Marina'nın kirası Tuzla'nın Ödemeler'inde görünüyordu (denetim 21 Kasım #17) |
| Ödenmemiş faturalar ve cari | Ödemeler ve faturalar alanının kipiyle (27 Kasım 2026, [şube ayrımı parça 4](#alanlar-ödemeler-nakit-planı-tedarikçiler-komisyon-parça-4)): şube kipinde şubenin faturaları (işletme geneli fatura ve faturasız borç "Tutarla göster"de: işletme geneli fatura listede, faturasız borç (cari) katlı "İşletme geneli" bölümünde; "Yalnız not"ta yalnız sayı), şubesi seçilmemiş fatura "N faturanın şubesi seçilmemiş" sayısında; firma kipinde ve "Tümü"de hepsi |
| Kasadan tedarikçiye işlenmemiş ödemeler (Teslim, fişsiz alışveriş) | Cari işletme genelidir, **kasa satırı şubenindir** (24 Kasım 2026): zilin sayısı, Tedarikçiler'in uyarısı ve tedarikçinin şeritleri tek şube seçiliyken yalnız o şubenin kasasınınkini gösterir, öbürlerini "Öbür şubenin kasasında N satır daha" diye söyler; birden çok kasa açıkken satır kasasının adını yazar. Liste süzülmez: Tuzla'nın kasasından ödenmiş fatura Marina'da da "kasadan ödenmiş olabilir" diye sessizdir (`cariHints`) |
| Kasadan faturalı alımlar (e-Arşiv, fatura) | Kasanın şubesinde: zil, Bugün, Genel bakış'ın ayın işleri ve Faturalar › Kontrol bekleyen seçili şubenin kasasından çıkanları gösterir (`scopeCashOutInvoiceState`); birden çok kasa açıkken satır "Kasa 24 Kas · Marina" yazar. Eşleştirme işletme geneli (fatura şubesizdir); bütün şubelerin sabah e-postası bütün şubeler, şubeye bağlı adresin sabah e-postası yalnız şubenin |
| Sabah e-postası, haftalık özet | Bütün ödemeler: para işletmenindir, vergi şubeye bölünmez (`loadUpcoming` şubesiz çağrılır). Sabah e-postasında şubeye bağlı bildirim adresi yalnız şubenin ödemelerini ve şubesine seçilmiş faturaları alır; işletme geneli ve şubesi seçilmemiş kalem şube grubuna girmez, firmaya giden e-postadadır (2 Aralık 2026, şube ayrımı 3; önceden her gruba giderdi; alıcı grupları yukarıda, Şube kapsamı C'de). Nakit planı kişinin şube görünümüyle ([şube ayrımı parça 4](#alanlar-ödemeler-nakit-planı-tedarikçiler-komisyon-parça-4)) |

Var olan hatırlatıcılar işletme geneli kaldı; şubeye ait olanı yönetici formdan taşır.

**Özel günler** (ekranı 4 Aralık 2026'da kaldırıldı; satırlar duruyor) şube başınadır, her tür (`special_days.branch_id`; boş = bütün şubeler; şube kapsamı C): tek şube
seçiliyken liste (yöneticinin ve personelin) o şubenin ve bütün şubelerin günlerini gösterir (kilitli personelde kendi
şubesi, değilse seçici): Tuzla'nın kapalı günü ya da kampanyası Marina'nın listesine girmez, Marina'nın personelinin
maçını "Bu günlerde zaten bir özel gün var" diye reddetmez. "Tümü"de birden çok kasa açıkken satır şubesini yazar
(`loadSpecialDays`, `staffSpecialList`, `saveStaffSpecialCore`; 24 Kasım 2026). Personelin eklediği gün şubesine
kilitliyse o şubenin olur. Kapalı gün kuralları (eksik rapor, kanıt) yalnız `kapali` satırını okur.
Şubesiz gün yurt dışı şubeleri dahil bütün şubelere uygulandığı için şubelerle sınırlı yönetici onu okur, eklemez ve silmez;
kendi şubesinin gününü yazar ([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)).

## Uyarı sesleri şubeye göre (22 Kasım 2026)

Tuzla Köyiçi'nde bilgisayarın varsayılan ses çıkışı kafenin genel hoparlörü: panelin zil, alarm ve hatırlatma sesleri
bütün kafeye çalıyordu. Bilgisayarda **açıkça Tuzla** seçiliyse (personelin kilitli şubesi Tuzla ya da yönetici soldan
Tuzla'yı seçmiş) **Uyarı sesleri › Yalnız bu bilgisayardan çalsın** varsayılan açıktır. **"Tümü"de ve Marina'da**
bilgisayarın kendi seçimi geçerlidir (Siparişler › Bu cihazda uyarılar › Uyarı sesleri); seçilmediyse anahtar kapalıdır
ve ses varsayılan çıkıştan çalar. Önceden "Tümü" Tuzla sayılıyordu: Marina'daki bilgisayarda "Tümü" seçiliyken Tuzla'nın
varsayılanı açılıyor, hoparlör seçilmeden sipariş zili ve alarm susuyordu (22 Kasım 2026). Tuzla'da "Tümü"yle çalışan
bilgisayarda anahtar bir kez elle açılır; seçim o bilgisayarda saklanır. Kural tek yerde: `src/lib/audio-output.ts` ›
`ONLY_COMPUTER_BRANCHES`, `deviceBranch`, `onlyComputerFor`. Ayrıntı: docs/BILDIRIMLER.md.

## Şube ayrımı (27 Kasım 2026)

Sahibin isteği (27 Kasım 2026): "Asil yönetim panelinde bir şube seçince sadece o şubeye ait bilgiler çıksın, diğerleri çıkmasın; tüm
her yerde bu ayrımı yap." Bugün bilerek firma geneli olan ekranlar için (Vergi, Nakit planı, Tutarlılık, Mutabakat,
tedarikçi bakiyeleri, stok değeri, Ödemeler; [yukarıda](#neyi-süzer-neyi-süzmez)): "bunu kullanıcının ayarlarından duruma
göre değiştirilebilir yap, isteyen istediği gibi ayarlasın." Şube kapsamı A–C'nin devamı (**D**); altı parçada kuruldu
(hepsi 27 Kasım 2026; [Sıra](#sıra)). Vergi sonradan çıkarıldı: **vergi şubeye bölünmez** (aynı gün Vergi bölümü de
kaldırıldı); ürünün ve faturanın KDV'si ise şubenin kayıtlarının gerçeğidir, şube ekranlarında ve
dosyalarında doğru kalır ([Vergi şubeye bölünmez](#vergi-şubeye-bölünmez-sahibin-kararı-27-kasım-2026)).

### Şube görünümü (kişinin ayarı)

**Hesabım › Şube görünümü** (`/panel/hesap#sube-gorunumu`): "Soldan bir şube seçtiğinizde bu ekranlar yalnız o şubeyi
mi, firmanın tamamını mı göstersin? Tercih yalnız sizin hesabınızda saklanır." Ekran ekran **Yalnız şube | Firma geneli**,
altında tek satır yardım; düğmeler **Hepsi yalnız şube**, **Hepsi firma geneli**, **Varsayılanlara dön**; en altta salt
okunur **Her zaman firma geneli** listesi (gerekçeleriyle). Seçim hemen kaydedilir, hata olursa geri döner.

| Alan (kimlik) | Yalnız şube kipinde | Firma geneli kalan |
|---|---|---|
| Ödemeler ve faturalar (`odemeler`) | Şubenin hatırlatıcıları, şubeye seçilmiş faturalar; Bugün, zil, Genel bakış, e-posta. İşletme geneli olanlar İşletme geneli kayıtlar alanına göre | Faturasız cari borç, dağıtılmamış ödeme |
| Nakit planı (`nakit`) | "Şubenin nakit akışı": şubenin satış tahmini, kasa devri, ödemeleri, faturaları, maaşları, sabit giderleri; işletme geneli tek satır ("Net akış"). Vergi ve SGK yok: "Vergi ve SGK ödemeleri firma geneli: Tümü'de görünür" | Açılış bakiyesi, vergi ve SGK ödemeleri |
| Tutarlılık (`tutarlilik`) | Şubenin satışı, Z'si, reçete kullanımı, sayımı, zayisi; alım yalnız şubeye seçilmiş faturalardan | Bulgular (şube sütunu yok; şube görünümünde yalnız sayısı) |
| Tedarikçi bakiyeleri (`tedarikciler`) | Şubenin faturaları, onlara ödemeler, şubenin kasasından ödemeler; "İşletme geneli" satırı ("Yalnız not"ta yalnız sayı) | — |
| Stok değeri, FIFO (`stok_degeri`) | Şubeye seçilmiş faturalardaki partiler (işletme geneli fatura "Tutarla göster"de) | — |
| Komisyon ve hakediş (`komisyon`) | Şubenin payı ana görünüm; firmanın raporu "Tutarla göster"de katlı ekte, "Yalnız not"ta tek satır not | — |
| Şubeleri yan yana (`karsilastirma`) | Kipler **Yalnız seçili şube \| Yan yana** | — |
| İşletme geneli kayıtlar (`ortak_gider`; önceki adı "İşletme geneli giderler") | Kipler **Yalnız not \| Tutarla göster**; "Yalnız not": işletme geneli ödeme, fatura, harcama, sabit gider ve yatırım listede, toplamda ve sayıda yok, tek satır not; tutar yok | — |

- **Yönetici**: her alanda varsayılan "Yalnız şube" (kart ve çip; 2 Aralık 2026'dan beri, önceden dört alan firma geneliydi,
  tercihi yazılmış hesap değişmez). **Müdür ve şubesine kilitli
  personel**: kart yerine tek satır ("Hesabınız Marina şubesine bağlı: her ekran yalnız Marina'yı gösterir."), çip yok, her
  alan "Yalnız şube"; eylem reddeder ("Hesabınız şubenize bağlı"). **Şubesiz personel**: kart yok (para ekranı yok),
  varsayılan geçer. Tek şube açıkken kart yok (seçici de çizilmez).
- **Ekranın çipi** (`src/components/panel/branch-view-chip.tsx`): alanın ekranında, tek şube seçiliyken, bütün şubeleri
  gören ve kilitsiz hesapta. Şube kipinde "Marina görünümü" + **Firma geneline geç** ve alanın firma geneli kalan satırı
  ("Açılış bakiyesi, vergi ve SGK ödemeleri her görünümde firmanın"); firma kipinde "Firma geneli · Marina seçili" + **Yalnız Marina'yı göster**.
  Altında "Bütün ekranlar için: Hesabım › Şube görünümü". Düğme aynı tercihi o alan için yazar. Alan ekranında "Marina
  seçili: bu ekran firma geneli" notunun (`CompanyWideNotice`) yerini alır; not yalnız Vergi'nin üç sekmesinde kalmıştı,
  Vergi bölümüyle (27 Kasım 2026) bileşeni de kalktı.
- **Saklama**: `users.branch_view` (jsonb nesne, migration `0101_sube_ayrimi`; CHECK `jsonb_typeof = 'object'`),
  ör. `{"nakit":"firma"}`; eksik anahtar rolün varsayılanı, bilinmeyen anahtar ve değer okurken düşer (`parseBranchView`;
  eski sürümün yazdığı `vergi` anahtarı ve Mutabakat bölümü kaldırılınca (28 Kasım 2026) alanı kalkan `mutabakat`
  anahtarı da: okunmaz, silinmez, "Varsayılanlara dön" siler).
  Yazım yalnız kişinin satırına, anahtar anahtar (`branch_view || jsonb_build_object(alan, kip)`); oturum sürümü değişmez,
  oturum (`readSessionUser`, `CurrentUser`) tercihi taşımaz. Saklanan değer her alanda `sube` / `firma` (iki alanın
  seçenek adı başka, değeri aynı).
- **Kod**: kurallar `src/lib/branch-view.ts` (`VIEW_AREAS`, `effectiveView`, `parseBranchView`, `viewAreasFor`,
  `viewChipText`); okuma `src/server/branch-scope.ts` › `userBranchView` (istek başına tek küçük okuma), `currentBranchView(alan)`,
  `areaScope(alan)` (firma kipinde "Tümü", şube kipinde seçim; alanın yükleyicisi `withBranchScope(ALL_BRANCHES, …)` yerine
  `withBranchScope(await areaScope("tutarlilik"), …)` ile okur), `withBranchView(tercih, fn)` (testler, bağlantı anahtarının
  sahibi); yazma `src/server/actions/branch-view.ts` › `saveBranchView` (`requireUser` + `sube.tumu`; kendi hesabı). **Müdürün kilidi okumada kalır**: `areaScope` "Tümü" dönse de `currentBranchScope` onu şubesine daraltır.
- **Bağlantı ve panel asistanı** (parça 4): `odemeler` ve `tedarikci_ozeti` isteğe bağlı `gorunum: "sube" | "firma"` alır
  (`withAreaView`); verilmezse bağlantıda anahtar sahibinin tercihi (`userBranchViewOf` + `withBranchView`,
  src/server/mcp/server.ts), panel asistanında oturumun. Çıktının `kapsam` satırı alanın kipini yazar ("Marina ·
  ödemeler ve faturalar: Yalnız şube · nakit planı: Firma geneli"; `areaKapsam`). `tedarikci_ozeti` artık `sube` de alır.

**Sahibin kararı bekleyen**: İşletme geneli giderler için üçüncü kip, **"Ciroya göre pay et"**, eklenmedi: 23 Kasım'daki
"bölüştürme yok" kararını ve "Σ şube − işletme geneli = Tümü" denetimini bozardı.

### Her zaman firma geneli (ayarı yok)

Tam yedek (geri yüklenebilir yedek bütün veritabanını ister); **vergi ve SGK**: Vergi ekranı (14 Aralık 2026,
[VERGI.md](VERGI.md)), Ödemeler'deki vergi hatırlatıcıları ve SGK, nakit planında ("Vergi beyanı firmanın tek vergi
numarasıyla; şubeye bölünmez (Vergi ekranı tahmindir, beyanı muhasebeci yürütür)"; ürünün ve faturanın KDV'si bu listede değil: şubenin kayıtlarıyla şube ekranlarında); nakit açılış bakiyesi
(firmanın hesabı ve parası; banka ve cari ekstresi Mutabakat bölümüyle 28 Kasım 2026'da listeden çıktı); Paraşüt eşitlemesi (hesap başına, ortak hesap "hesap
geneli"); hammadde fiyatı, menü, reçete, tedarikçi kütüğü (ortak veri); silme engelleri (bütünlük, veri olarak görünmez); Tükendi, uygulama siparişleri, masa çağrıları (site şubeyi
göndermiyor: "Bütün şubeler"); firmaya giden sabah ve haftalık e-postası (alıcı firma);
Tutarlılık bulguları (şube sütunu yok). Kaçak raporu ve tahmini stok şube başına (3 Aralık 2026, TUT-1 PR-7; geçiş günü
olmayan şubede "Bu şube için tahmini stok yok"). Hesabım'daki liste `ALWAYS_COMPANY_WIDE`. Ekranda nasıl söylendiği (parça 6): Siparişler'in kartları
(Uygulama siparişleri, Masa çağrıları, Tükenenler) tek şube seçili ve birden çok şube açıkken **Bütün şubeler** rozetiyle
(`siteWideBadge`); dışa aktarımın şube dosyasında Bulgular ve Alım Miktarları "Firma geneli" yazar; Bildirim ayarları'nın haftalık özet önizlemesi "firmaya giden e-posta" notunu, Muhasebe paketi kartı
"aylık e-posta bütün şubeler" açıklamasını taşır.

### Kayıt ve denetim

Seçimi bilerek aşan her okuma kayıtlıdır: kaydın listesinde kimliği, yeri, türü ve gerekçesiyle durur, okumanın üstünde de
kimliğiyle işaretlidir (`COMPANY_WIDE_READS`, src/lib/branch-view.ts; işaret `// şube-ayrımı: <kimlik>`). Türler: `yalniz-firma`, `alan` (yalnız `areaScope`
çağrısında, alanıyla), `butunluk`, `ortak-veri`, `sozlesme`, `hesap`, `gecici`, `yazim` (okuma değil, kaydın işletme geneli
hedefi). Parça 1–5'in `bekliyor` türü (sonraki parçanın kapatacağı okuma) parça 6'da bitti; tür kalktı. Son hâl:

| Tür | Kayıtlar |
|---|---|
| `yalniz-firma` | `eposta.firma` (sabah ve haftalık e-postası, önizlemenin okuması, komisyon kutusu), `muhasebe.paket-eposta` (aylık paket e-postası), `nakit.bakiye` (açılış bakiyesi), `vergi.firma` (sade Vergi ekranının verisi: vergi şubeye bölünmez), `asistan.ayar-etkisi` (asistanın ay bazlı ayar kartının net kâr etkisi: ayar işletme geneli, Tümü'yle); eski Vergi bölümünün `vergi.beyan`'ı bölümle 27 Kasım 2026'da kalktı |
| `alan` | `alan.odemeler`, `alan.nakit`, `alan.tutarlilik`, `alan.tedarikciler`, `alan.stok_degeri`, `alan.komisyon`, `alan.karsilastirma`: her `areaScope` çağrısı. İşletme geneli giderler okumayı değiştirmez (veri kümesinin bayrağı `sharedCostsHidden`), kaydı yok; `alan.mutabakat` Mutabakat bölümüyle 28 Kasım 2026'da kalktı |
| `butunluk` | `costs.dataMonths` (silme engeli), `icgoru.kisi-adlari` (içgörülerde kişinin adını taşıyan harcama kategorisini eleme, asistanın kartında ve okumalarında kişiye bağlı hatırlatıcıyı tanıma; adlar gösterilmez), `hatirlatici.gideri` (hatırlatıcının sabit giderini aynı adlı bütün kayıtlardan bulma) |
| `ortak-veri` | `dataset.companyMonths` (işletmenin günü), `komisyon.oran` (komisyon oranı ve hakediş) |
| `yazim` | `asistan.isletme-geneli` (asistanın işletme geneli yazımı) |

Tam yedek (`api/yedek`), Paraşüt eşitlemesi, Tükendi ve sipariş okumaları seçimi hiç okumaz (`withBranchScope`
ya da `areaScope` yok), bu yüzden kayıtta değil; Hesabım'daki **Her zaman firma geneli** listesindedir.
`tests/sube-ayrimi.test.ts`:

- (a) `src/` altında (saf `src/lib` hariç) her `withBranchScope(ALL_BRANCHES`, `scope: ALL_BRANCHES`, kapsamsız
  `loadUpcoming()` / `unlinkedProducts(n)` / `countUnlinkedProducts()` ve `areaScope(…)` çağrısının üstünde kayıtlı bir işaret;
  her kimlik en az bir yerde kullanılır ve `where` dosyasında işareti durur (eskimiş kayıt kalmaz).
- (b) Şubesi olan tabloların (`cashReports`, `invoices`, `reminders` …) `src/server/{data,bell,notify,ai,mcp,assistant-reads}`
  ve panel sayfalarındaki her `.from(s.X)` ifadesi kapsamla okur (`branchWhere`, `invoiceScopeWhere`, `requestInScope` …)
  ya da işaretlidir. Bugün kalanlar `BEKLEYEN_B`'de (dosya başına sayı; parça 1'de 104 ifade, parça 2'den sonra 97,
  parça 3'ten sonra 93, parça 4'ten sonra 91, parça 6'dan sonra 89, doğrulama düzeltmelerinden sonra 88): sayı yalnız
  azalır. Kalanların çoğu kaydın
  kimliğiyle açılan ya da şubesi zaten satırda olan okumalardır (kasa raporu, istek, karaoke); ekranın listesi değil.
  Parça 3'ten beri dört tablonun da şube sütunu var (`BEKLEYEN_KOLON` boş).
- (c) Alanın ekranı çipini çizer (`<BranchViewChip area="…">`); "bu ekran firma geneli" notu yalnız hep firma geneli
  ekranlarda (`YALNIZ_FIRMA_SAYFALARI`; Vergi'nin üç sekmesiydi, bölümle kalktı: boş). Parça 6'dan beri bekleyen alan yok
  (`BEKLEYEN_ALANLAR` boş).
- (d) Saf kurallar: yöneticinin varsayılanı her alanda şube, kilitli hesap her alanda şube, tanınmayan tercih düşer.

Veritabanında: `tests/sube-gorunumu-db.test.ts` (yazım yalnız kendi satırına, birleşerek; kaldırılan muhasebeci yazamaz; müdür ve
personel reddedilir; müdürde firma yazılı olsa da her alan şubesi ve okuma şubesine daralır). Saf kurallar ve ekran:
`tests/sube-gorunumu.test.ts`.

### Ayarsız sızıntılar (parça 2)

Ayarı olmayan, bilerek de firma geneli olmayan okumalar: şube seçiliyken başka şubenin kaydını gösteriyorlardı. Hepsi artık
seçimle okur ("Tümü"de değişen bir şey yok). Kural: şubesi bilinen kayıt yalnız kendi şubesinde, şubesi bilinmeyen kayıt
(şubesiz hesabın önerisi, şubesi çözülemeyen istek) her şubede görünür, işletme geneli fatura her şubede.

| Yer | Şube seçiliyken (önce → şimdi) |
|---|---|
| **Bugün** ve **zil**: kontrol bekleyen fatura, mal alışı sayılmayan fatura, Paraşüt'ten son 24 saatte gelen fatura, bağlanacak ürün | Bütün faturalar → şubenin ve işletme genelinin faturaları (`invoiceScopeWhere`; `countStockOnlyReview(db, kapsam)`, `countUnlinkedProducts(kapsam)`). Şubesi seçilmemiş fatura yalnız "Tümü"de sayılır (Faturalar'ın kuralı) |
| **Zil**: "Paraşüt eşitlemesi başarısız" | Bütün hesapların son çalışması → şubenin Paraşüt hesabının (`latestParasutRun(db, [hesap])`); hesap başka şubeyle ortaksa başlık "(hesap geneli)" der |
| **Zil**: eski kasa anahtarının uyarısı | Bütün şubelerin anahtarı → şubeninki (`modposKeyBell(kapsam)`). 29 Kasım 2026'da canlı bağlantıyla birlikte kaldırıldı ([planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)) |
| **Bugün** › Onaylar, **zil**, **Onaylar**, **Reçete defteri**: reçete önerileri | İşletme geneli → önerenin hesabının şubesi (`proposerScopeWhere`): o şubenin personelinin ve şubesiz hesapların önerileri. Onaylar'ın "öbür şubelerde N istek daha" sayısı öbür şubelerin önerilerini de sayar |
| **Bugün** › Onaylar: personel istekleri | Bütün şubelerinki sayılıyordu (Onaylar'ın kartları zaten şubenindi) → şubenin (`pendingByKindInScope`) |
| **Onaylar** › Son kararlar | Bütün şubeler → şubenin istekleri (`requestsInScope`) |
| **Onaylar** › geç rapor kartının "Kasayı sayan"ı | Bütün kullanıcılar → kartın kasasını sayabilecekler (`cashCounters(şube)`, kasa formu gibi) |
| **Hatırlatıcılarım** › Kime | Bütün kullanıcılar → şubenin ve şubesiz hesaplar (`assignablePeople(ben, kapsam)`); müdürde yalnız kendi şubesinin çalışanları (`mudurEkibi`) |
| **Teslim defteri**'nin ay seçicisi | Bütün şubelerin ilk teslimi → şubenin (`handoverFirstDate`) |
| **Kontrol listeleri** › Listeleri düzenle | Bütün listeler → şubenin ve bütün şubelerin listeleri (`scoped: true`) |
| **Genel bakış** ve **Gelir-gider**'in ay bilgisi: "onay bekliyor" günleri | Bütün şubelerin bekleyen geç raporu → şubenin; "Tümü"de her şube kendi bekleyen günleriyle (`pendingLateDays`) |
| **Paraşüt**: e-faturadan okunan kalemlerin sayısı, elle girilmiş eksi faturalar | Hesabın bütün faturaları → şubenin ve işletme genelinin. Panel asistanının "Paraşüt bekleyenleri" ve "AI ile öner" de Paraşüt ekranının listesini okur (kapsamla) |
| **Panel asistanı**: AsilPOS durumu | Tuzla seçiliyken Marina'nın AsilPOS'u anlatılıyordu → "Bu şubede AsilPOS yok: Tuzla eski kasada"; yanıt okunan şubenin adını taşır |
| **Panel asistanı**: tahmini stok | Tuzla seçiliyken uyarıyla Marina'nın stoğu → "Bu şube için tahmini stok yok"; 3 Aralık 2026'dan beri her AsilPOS şubesinin kendi tahmini (`sube` ya da seçili şube; "Tümü"de şube istenir) |
| **Panel asistanı**: gün sonu, günlük satış, vardiya (şube adı verilmezse) | Online kanal seçiliyken bütün şubeler → "Panelde laffogato.net (online kanal) seçili: … şubenin adını verin" |
| **Kayıp önleme** | Soldaki seçimden bağımsız, firmanın modeliyle → seçili şubenin kasa raporu, kör sayım, zayi, AsilPOS günü, vardiya ve personeli, görünümün modeli; online kanalda "Bu kanalın kasası ve stoğu yok". "Bu ekran firma geneli" notu kalktı |
| **Kaçak raporu** | Hep Marina'nın → seçili şubenin (3 Aralık 2026'dan beri her AsilPOS şubesi; "Tümü"de şube sorulur); geçiş günü olmayan şubede "Bu şube için tahmini stok yok" |
| **Gelir-gider**: "Faturası beklenen alımlar" bilgi satırı | Firmanın cari kayıtları → şube seçiliyken satır yok (cari kaydının şubesi yok; `supplier_entries.branch_id` gelene kadar) |
| **Sabit giderler** › Tek seferlik yatırımlar | Not yoktu → "Firma geneli" rozeti ve açıklaması; parça 3'ten beri yatırımın şubesi var ([aşağıda](#şube-sütunu-gelen-tablolar-parça-3)) |

**Online kanal** (laffogato.net) seçiliyken kanalın kasası, stoğu ve vardiyası yok (`selectedChannel`, metin
`CHANNEL_NO_TILL`): Bugün kasa, sayım ve zayi satırları yerine tek satır "Bu kanalın kasası ve stoğu yok" (iki rolde,
"Tümü'nü göster"); zilde kasa satırı ve vardiya hatırlatması yok; Kasaya işle ve Kasadaki fiyatlar boş liste ve aynı
metin (`loadTillScopes` boş). Önceden kanal seçiliyken Tuzla'nın kasası (ya da bütün şubelerin vardiyası) görünüyordu.
Kasa sayfasının formu kanalda yine Tuzla'yı açar (yazma kuralı, [Yazarken hangi şube](#yazarken-hangi-şube)).

Kayıttan üç `bekliyor` satırı düştü (eşlenmemiş Paraşüt ürünleri, kanalda kasa zili, kayıp önleme): okumaları artık
seçimle. Testler: `tests/sube-ayrimi-sizinti.test.ts` (saf kurallar ve kaynağın biçimi),
`tests/sube-ayrimi-sizinti-db.test.ts` (gerçek Postgres: Tuzla'nın "IZ-TUZLA" işaretli kayıtları Marina seçiliyken
Bugün, zil, Onaylar, Paraşüt listesi, kişi seçicisi, teslim defteri ve raporlarda görünmez; "Tümü"de görünür).

### Şube sütunu gelen tablolar (parça 3)

Dört tablonun şubesi yoktu; şube seçiliyken öbür şubenin kaydını gösteriyor ya da kaydı hiçbir şubeye bağlayamıyordu.
Migration `0101_sube_ayrimi` sütunları ekler (production'da `npm run build` sırasında, eski sürüm hizmet verirken
çalışır; eski sürümün yazdığı satır da doğru kalır).

| Tablo | Şube | Eski kayıtlar | Okuyanlar (şube seçiliyken) |
|---|---|---|---|
| `checklist_runs` (kontrol listesinin günlük kaydı) | Şubeli listede listenin şubesi; **bütün şubelerin listesinde dolduranın şubesi**: her şube listeyi kendi kaydına doldurur (tekil anahtar şablon, gün, şube, sıra). Zorunlu | Listenin şubesi; yoksa listeyi tamamlayanın, o da yoksa ilk yanıtlayanın (fiziksel) şubesi; o da yoksa Tuzla | Bugün, zil, Kontrol listeleri, Geçmiş, aylık PDF, personel e-postası, sabah e-postasının kutusu, kapalı gün kanıtı: yalnız o şubenin kaydı |
| `activity_log` (işlem geçmişi) | Yazımın şubesi: formun ya da kaydın şubesi (kasa raporu, zayi, özel gün, şube ayarı, AsilPOS, kör sayım, karaoke), yoksa seçili şube; "Tümü"de, sistemde ve işletme geneli kayıtta boş | Boş (hangi şubede yapıldığı bilinmiyor) | Ayarlar › İşlem geçmişi, zilin kapalı gün ve özel gün satırları, sayımın geç kayıt uyarısı: şubenin ve şubesiz kayıtlar |
| `notification_log` (gönderim günlüğü) | Gün sonu e-postası, AsilPOS gün sonu (çalışan, Pavo, fotoğraf), vardiya hatırlatması ve tek şubeye bağlı alıcının düşen sabah e-postası şubesiyle; işletme geneli e-postalar boş | Boş | Ödemeler › Son gönderimler: şubenin ve şubesiz kayıtlar |
| `investments` (tek seferlik yatırım) | Formda seçilen şube ya da **İşletme geneli** (boş; yeni yatırım seçili şubeyle başlar, "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa sorulur) | Boş = işletme geneli | Sabit giderler › Tek seferlik yatırımlar ve dışa aktarımın Sabit Giderler sekmesi: şubenin ve işletme genelinin; **toplam yalnız şubenin**, işletme geneli bilgi olarak ayrıca (sahibin kararı 4) |

**Kontrol listesi şube başına** (docs/KONTROL-LISTELERI.md › Şubeler): bütün şubelerin listesi (şablonun şubesi boş)
**kafelerin** ortak listesidir (`ortakListeSubeleri`); mağaza ve yurt dışı şubesinde satırı yoktur, o şubenin listesi
şubesi seçilerek yazılır ([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md#şubeler-16-kasım-2026),
[ROLLER.md](ROLLER.md#mağaza-ile-kafelerin-ayrılığı)). Tek kafe
seçiliyken o kafenin satırıdır ve yalnız onun kaydını okur; "Tümü"de her açık kafenin ayrı satırı
olur, birden çok şube açıkken ad şubeyle başlar ("Marina · Kapanış"); online kanal seçiliyken yoktur. Satırın anahtarı
ve bağlantısı şubeyi taşır (`checklistKey` → `liste-9-marina`, `checklistHref` → `/panel/kontrol/9?sube=marina`; seçici
`?sube=`'yi çereze benimsetir). Doldurma ekranı kaydın şubesini her yanıtla ve fotoğrafla gönderir; sunucu onu
`formBranch(…, "checklist")` kuralıyla doğrular (etkin fiziksel şube, kilitli personelde kendi şubesi). "Tümü"de birden
çok şube açıkken şube gelmezse ekran **"Hangi şubenin listesi?"** diye sorar, yazım reddedilir: sessizce Tuzla'ya inmez.
Şubeli listenin kaydı hep listenin şubesindedir (veritabanında da: `checklist_runs_branch_fill` tetikleyicisi şubeyi
yazmayan eski sürümün kaydını listenin şubesine, şubesiz listede Tuzla'ya indirir). Fotoğrafı kim görür, kapalı gün
kanıtı ve personel e-postasının alıcısı kaydın şubesinden: Marina'da doldurulan ortak liste Marina'nın kanıtıdır
(önceden "şubesi belli olmayan iz" uyarısıydı), e-postası Marina'nın vardiyasına gider (anahtar `kontrol-eposta:9@marina:…`).
Bilinen sınır: liste sonradan başka şubeye bağlanırsa eski kayıtları doldurulduğu şubede kalır; Geçmiş ve aylık PDF
listeyi yalnız yeni şubesinin kayıtlarıyla gösterir (eski kayıt silinmez, kapalı gün kanıtında kendi şubesinde sayılır).

**Şube silme**: kontrol listesi kaydı ve yatırım şubeyi silmeye engeldir (`branchUsageCount`); işlem geçmişi ve gönderim
günlüğü değildir: şube silinince şubeleri boşalır.

Kayıttan `BEKLEYEN_KOLON` boşaldı; kapsamsız okuma 97 → 93 (Ayarlar, Sabit giderler, sayım uyarısı, Son gönderimler).
Testler: `tests/sube-ayrimi-kolonlar.test.ts` (saf kurallar, kaynağın biçimi, migration),
`tests/sube-ayrimi-kolonlar-db.test.ts` (gerçek Postgres: iki şubenin ayrı kaydı, Tümü'de yan yana satırlar, şubesiz yazımın
reddi, tetikleyici, geri doldurma, işlem geçmişi ve gönderim günlüğünün şubesi, yatırımlar; Tuzla'nın "IZ-TUZLA"
işaretli kayıtları Marina seçiliyken görünmez).

### Satış kaleminin şubeleri (29 Kasım 2026)

Kasa menüsü tasarımının P1'i ([planlar/kasa-menu-panelden.md](planlar/kasa-menu-panelden.md) §2.2): `sale_item_branches`
(kalem bu şubenin menüsünde; `on_menu`, `customer_menu`) ve `sale_item_branch_prices` (şube fiyatı). Şube sütunu
`branches`'a yabancı anahtar, **şube silinince satırları gider** (durumdur, para kaydı değil; silme sayımına girmez).
Göç `0106_satis_kalemi_veri` yalnız siteye bağlı kalemleri `site` özelliği açık şubelere (Tuzla, Marina) yazar; bağlı
olmayan ürün hiçbir şubeye üye yapılmaz (KM-2). P1'de hiçbir ekran okumaz; şube seçimi P3'te.

### Hangi şubede satılacak (Ş-E4, 30 Kasım 2026)

Kasa menüsü tasarımının P3'ü ([planlar/kasa-menu-panelden.md](planlar/kasa-menu-panelden.md) §2.4, §2.5, §8.1). Kural
saf dosyada (`src/lib/menu/branches.ts`), yazımlar `src/server/menu/sale-items.ts`'te.

- **Yeni ürün:** "Hangi şubede satılacak" (çoklu; açık fiziksel şubeler). Varsayılan seçili şube; "Tümü"de boş ve
  zorunlu ("Hangi şubede satılacağını seçin"). Ürün seçilen şubelerin menüsüne girer (`sale_item_branches`, `on_menu`);
  o şubelerin kasaya giden menü işareti aynı işlemde oynar. İşlem geçmişi "Yeni ürün · … · satıldığı şube: Marina"
  (tek şubede kaydın şubesi o, birden çokta işletme geneli). Alanı göndermeyen eski sekme seçili şubeyle açar ("Tümü"de
  şubesiz, bugünkü gibi). Ürün kartının **"Ürünü kopyala"**sı şube göstermez: kopya var olan kaleme (aynı adın öbür boyu)
  girerse kalemin şubelerini devralır, hiçbir şube eklenmez; yeni adda seçili şube (bugünkü kural).
- **Öneri onayı** (Onaylar › personelin yeni ürün önerisi; P3-kalan-b, 3 Aralık 2026): kartta aynı "Hangi şubede
  satılacak" seçimi (aynı varsayılan, en az biri). Önerinin öteki boyu önce onaylandıysa yeni boy onun kalemine girer ve
  kalemin şubelerini devralır (kartta seçim yok). Alanı göndermeyen eski sekme ürünü bugünkü gibi şubesiz açar. İşlem
  geçmişi "Yeni ürün (öneriden) · … · satıldığı şube: Marina".
- **"Müşteri menüsünde de göster"** (eski adı "Sitede de satılsın"; [SITE-MENU.md](SITE-MENU.md)): yalnız `site`
  özelliği açık bir şube seçiliyken görünür, sitenin ana şubesi (Tuzla) seçiliyken açılır. Davranış bugünkü gibi: siteye,
  uygulamaya ve Tuzla kasasına gider; siteye bağlı ürünün şubeleri sitenin kuralıyla yazılır (öbür seçilen şubeler
  eklenmez, pencere söyler). Yalnız Marina seçiliyse kapalı, nedeni yazılı (sitede şube kalıcı bilgisi gelene dek, §8.1).
  **P5'ten beri** (30 Kas 2026; site `writes.createBranches` duyurduysa) yalnız Marina seçiliyken de açılır: ürün sitede
  yalnız Marina'da listelenir (uygulamada şube Marina, Marina masa QR'ı ve Marina kasası; web menüsünde ve Tuzla'da yok),
  Tuzla ve Marina birlikte seçilince ikisinde ([SITE-MENU.md](SITE-MENU.md) › Kalemin şubeleri).
  Kipi `karma` olan şubenin menüsündeki bağsız ürün siteye bağlanmaz (tasarım §4.2 madde 4: kasada ikizi açılırdı): ürün
  kartının "Sitede aç ve bağla"sı kapalı ve nedeni yazılı; aynı adlı bağsız kalemi karma şubesinde olan yeni ürün de
  sitede açılmaz. İkisi de siteye istek gitmeden reddeder (önce açıp sonra bağlamayı reddetmek kalemi sitede sahipsiz
  bırakır, site eşitlemesi onu karma kasasına da getirirdi).
- **Şubeye eklerken fiyat** (P5-Ş1, P5-Ş1-b, P5-Ş1-c): aşağıda, "Hangi şubede satılacak: şubeye eklerken fiyat".
### Hangi şubede satılacak: ürün kartı › Satıldığı şubeler

- **Ürün kartı › Satıldığı şubeler:** şube şube menüde mi, müşteri menüsünde mi, şubedeki fiyat (Türk lirasıyla çalışmayan şubede yalnız şubenin kendi fiyatı, kendi para biriminde; yoksa "fiyat girilmemiş"). **Bağsız** üründe
  şubenin menüsüne alma ya da çıkarma (satır silinmez, `on_menu = false`: kasa "kaldırıldı"yı okur) ve **şube fiyatı**
  buradan, yalnız panelde (`sale_item_branch_prices`, `source = 'panel'`; Tuzla dahil her şube). **Bağlı** üründe salt
  okunur, nedeni yazılı: şubeleri sitenin durumunu izler (§8.1); şube fiyatı Fiyatlar › Şube fiyatı'ndan önce siteye.
  **P5'ten beri** bağlı üründe Marina satırında **"Müşteri menüsünde de göster"**: açınca kalem sitede Marina'da
  listelenir (uygulama, Marina masa QR'ı ve kasası), kapatınca çıkarılır; önce site, sonra panelin satırı. Tuzla satırı
  salt okunur kalır. Şube satırları her çekmede sitenin `branches`'ını izler ([SITE-MENU.md](SITE-MENU.md) › Kalemin
  şubeleri).
  **Site bağı kalkınca** (bağlantı kaldırıldı ya da kalem sitede silindi) ürün **Şubesiz** olur: şube satırları kapanır
  (`on_menu` ve `customer_menu` false; satır silinmez), geri doldurmanın bağsız ürün kuralındaki gibi. Kendiliğinden
  kasaya gitmez (karma kasası onu yeni panel ürünü olarak açar, siteden gelenin ikizi ya da silinen ürünün geri gelmesi
  olurdu); yönetici şubesini kartından seçer. **Bağsız ürün siteye bağlanınca** panelin anı gelmemiş şube fiyatı
  satırları silinir; yürürlüktekiler geçmiş olarak kalır, bağlı ürünün menü ucundaki fiyatına karışmaz. Bağ kalkınca
  sitenin anı gelmemiş şube fiyatları, Tuzla'nınki dahil, panelde kalır (aşağıda "Bağ kalkınca sitenin planı"; iki boylu
  üründe önce M kaldırılırsa kalmaz).
  **P10'dan beri** (2 Ara 2026) ürün kartında **"Menüde"** kartı: "Menüden kaldır / Menüye geri koy" her şubede (bağlıda
  önce sitede, bağsızda panelde; şube satırları yerinde kalır; bağlıda geri koyunca site kalemi bütün şubelerinde
  yeniden satışa açar), müşteriye görünen ad ve
  menü kategorisi ([SITE-MENU.md](SITE-MENU.md) › Ürün kartı › Menüde). Tek şubeden kaldırmak da bu kartta: **"Bu şubede
  satılmasın / satılsın"** (bağsız üründe panelin kaydı, her açık şubede; bağlı üründe önce sitede `listed`, **Tuzla
  dahil**). Son şube reddedilir (her yerden kaldırmak "Menüden kaldır"ın işi). Fiyat bağı kuralı: Tuzla dışındaki şube
  kendi geçerli fiyatı yoksa tabanla satar; Tuzla'dan çıkarma ve Tuzla satmazken ekleme, öbür şubelerin kendi fiyatı
  varken yapılır ([SITE-MENU.md](SITE-MENU.md) › Kalemin şubeleri › Fiyat bağı kuralı).
### Hangi şubede satılacak: Ürünler listesi, Fiyatlar ve yazım kuralları

- **Ürünler listesi şube kapsamlı:** şube seçiliyken yalnız o şubenin menüsündeki ürünler ve **Şubesiz** ürünler
  (hiçbir şubenin menüsünde olmayan; satırda "Şubesiz" etiketi); "Tümü"de hepsi, satırın ikinci satırında şubeler.
  **"Şubesiz" süzgeci** (`?subesiz=1`) yalnız yöneticiye. *Karar:* tasarım §2.5 Şubesiz ürünü yalnız "Tümü"de ve
  süzgeçte gösterir; geri doldurma (0106) geçişten önceki bağsız ürünleri hiçbir şubeye üye yapmadığı için bu, şube
  seçiliyken bugün görünen ürünleri listeden düşürürdü. Şubesiz ürün şube seçiliyken de etiketiyle görünür; şubesi
  seçilince yalnız o şubede kalır. Liste yalnız açık bir fiziksel şube seçiliyken süzülür: **online kanal**
  (laffogato.net; kasası ve menüsü yok) seçiliyken bugünkü gibi hepsi ve sütunda şubeler; `site` özelliği olmayan
  şubede siteye bağlı ürünler de görünür (şubeleri sitenin durumunu izler, sitede şube bilgisi yok; 0106 onları yalnız
  site şubelerine üye yaptı). Canlı veri değişmez.
- **Fiyatlar › Şube fiyatı:** sitenin kalemlerinin altında **"<şube>: yalnız panelde olan ürünler"** kartı: şubenin
  menüsündeki bağsız ürünler, taban (panelin fiyatı), şubedeki fiyat, planlananlar (İptal), Değiştir. Site bağlantısından
  bağımsız. Fiyatlar › Geçmiş'in şube fiyatı kartı panelin satırlarını da gösterir.
- **Yazım kuralları (§2.4):** şubeye özgü her yazım (üyelik, şube fiyatı) yalnız o şubenin menü işaretini ve şubenin
  satırının `rev`'ini artırır (göç `0107_sube_kalem_rev`, yalnız ekleme); kasaya giden `rev` = kalemin `rev`'i + şubenin
  satırınınki. Böylece Marina'nın fiyatı değişince Tuzla'nın yanıtı ve ETag'i bayt bayt aynı kalır. Şube fiyatının
  geçmişi satırların kendisidir (kim, ne zaman); ürünün satış fiyatı geçmişi (`product_prices`) taban fiyatın çizgisi
  olarak kalır. İşlem geçmişi şubesiyle. Fiyat kuruş tam sayı; 0 ya da eksi reddedilir.
- **Kilit sırası:** yeni ürün açan her yol (Yeni ürün, öneri onayı, sitede de aç) önce menü kilidini, sonra yeni ürün
  önerisinin kilidini alır; şube üyeliği ve şube fiyatı da menü kilidi altında (`tests/hangi-subede-db.test.ts`
  eşzamanlı yazımlarla kilitlenme olmadığını gösterir).
- **Kasaya:** şubenin kipi `karma` iken o şubeye üye bağsız kalem kasaya gider ([ASILPOS.md](ASILPOS.md) › Kip). Maliyet
  ucu (`GET /api/panel/pos/urunler`) bağsız ürünün reçete maliyetini 27 Aralık 2026'dan beri verir: yalnız ana para
  birimindeki kafe şubesinde ve yalnız bu satırları okuyabildiğini söyleyen kasaya (`v=2`). Önceki sürümdeki kasa bu
  ürünlerin maliyetini almaz ([ASILPOS.md](ASILPOS.md) › Ürün maliyetleri).
- **Geri alma:** kip `site`; ekran değişikliği geri alınır (göç yalnız ekleme, eski sürüm sütunu okumaz).

### Hangi şubede satılacak: şubeye eklerken fiyat (P5-Ş1, 4 Aralık 2026)

- **Başka şubeye eklerken fiyat şubenin kendi satırına (P5-Ş1, 4 Aralık 2026):** bağsız ürün başka bir açık şubede
  satılırken bir şubenin menüsüne alınınca (Satıldığı şubeler'in anahtarı, Menüde'nin "Bu şubede satılsın", yeni boyun
  var olan kaleme girmesi) o şubenin bugünkü fiyatı aynı işlemde **kendi fiyat satırına** yazılır
  (`sale_item_branch_prices`, `source = 'panel'`, an eklemenin anı, Kim "Ad (şubeye eklenirken)"; siteye gitmez). Fiyat
  değişmez (tabanın değeri, `pinRow`); yalnız ürünün satış fiyatı (taban) sonra değişince bu şubeninki onunla değişmez,
  şubeler aynı taban üzerinden birbirine bağlanmaz. Kendi geçerli fiyatı olan şubeye (çıkarılıp yeniden eklenen) ve
  ürünün ilk şubesine (yeni ürün, şubesiz ürünün ilk şubesi) yazılmaz; "tabana dön" satırlı şube yeniden eklenince
  bugünkü taban kendi satırına geçer. Bildirim ve İşlem geçmişi fiyatı söyler ("… · fiyatı şubenin kendi fiyatı oldu:
  200 ₺ (değişmedi)"). **Bağlı** üründe şube eklemek P10'un fiyat bağı kuralıyla ([SITE-MENU.md](SITE-MENU.md) › Fiyat
  bağı kuralı): Tuzla satmazken öbür şubelerin kendi fiyatı şart. Tuzla satarken eklenen şubenin sabitlenmesi P5-Ş1-b'de
  (aşağıda).
- **Bağlı üründe de (P5-Ş1-b, 4 Aralık 2026):** siteye bağlı ürün başka bir şubede satılırken bir site şubesinin
  menüsüne eklenince (Satıldığı şubeler › "Müşteri menüsünde de göster", Menüde › "Bu şubede satılsın") site üyeliği
  kabul ettikten sonra o şubenin bugünkü fiyatı **Sabitleme'nin site yolundan** kendi satırı olur (`pinAddedBranch`:
  `writeBranchRow`, `pinRow`, `homeAhead`; imzalı `POST /api/panel/menu` `branchPrice`, yeni uç yok; an "Hemen", Kim "Ad
  (şubeye eklenirken)"). Fiyat değişmez; Tuzla'nın (tabanın) fiyatı sonra değişince eklenen şube değişmez. Ana şubeye
  (Tuzla; fiyatı tabanın kendisi, sitenin `homeBranch`'i), ilk şubeye ve kendi geçerli fiyatı olan şubeye yazılmaz;
  Sabitleme'nin kaydına girmez (Fiyatlar'daki "Geri al" bu satırı geri almaz). Bildirim ve İşlem geçmişi P5-Ş1'in
  diliyle. **Tazelik:** satır panelin kopyasından kurulur; kopya bir eşitlemeyi kaçırmış olabilir. Sitenin üyelik yanıtı
  kalemi şubenin gördüğü gibi döndürür (`priceMinor`, `basePriceMinor`, `priceFrom`; sitenin docs/PANEL-MENU.md'si):
  taban ya da şubenin fiyatı ve kendi satırının anı kopyadakinden farklıysa (Tuzla'nın fiyatı sitede değişmiş, şubenin
  sitede panelin bilmediği kendi fiyatı var, Tuzla'nın zamanlı fiyatı panele gelmemiş) ya da site 409 `stale` derse
  hiçbir fiyat yazılmaz, panel siteyi yeniden okur, uyarı "eşitlenince Sabitleme listesine bakın" der (`pinFreshness`).
  **Sabitlenemezse** şube eklenmiş kalır, fiyat değişmez; uyarı nedene göre: sitenin ya da ağın hatası ("fiyat değişmedi"; "Sabitlenene dek ürünün
  fiyatı değişirse bu şubedeki fiyat da değişebilir"; "… ile yeniden deneyin"; şubenin ne fiyatla sattığı söylenmez: iki boyda M kendi fiyatında olabilir), zaman aşımı ("doğrulanamadı", panel siteyi yeniden okur), şube fiyatını duyurmayan
  site (kart o zamana dek listelemez: "site kabul edince"; aynı yan cümleyle). İşlem geçmişine önce yapılacak iş, sonra neden girer ("… ·
  fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (neden)"). Üyelik geri alınmaz (ikinci
  bir site yazımı da aynı nedenle düşerdi). **Yeni bağlı ürün** Tuzla ve Marina birlikte seçilerek
  açılınca da (P5-Ş1-c, 5 Aralık 2026) kalem açılıp bağlandıktan sonra Marina'nın bugünkü fiyatı aynı yoldan kendi satırı
  olur (`pinCreatedBranches` → `pinAddedBranch`): kalem açmanın yanıtında şubenin görünümü yok, tazelik kanıtı bağlamanın
  okuyup kopyaya yazdığı sitenin listesidir (taban ve şubenin satırları, `listBranchView`; liste şube satırlarını
  göndermezse yazılmaz). Sitede kendi fiyatı olan şubeye yazılmaz; yalnız Tuzla ya da yalnız Marina seçilince yazılmaz
  (ilk şube). Sabitlenemezse ürün açılmış kalır, bildirim uyarıya döner, İşlem geçmişine "Yeni ürünün şube fiyatı" girer.
  Ürün açıldıktan sonra şube adı ya da bu kayıt yazılamazsa yalnız sunucu günlüğüne düşer (şube adı yerine kimliği); ürün
  açıldı sonucu yine döner (pencere "Tekrar dene"de "aynı adla ürün var" demez). Siteye bağlı olmayan şubede ve sitesiz işletmede site öğesi yok: bağlı ürün oraya
  eklenmez, bağsız ürünün yolu (P5-Ş1) siteye gitmez. Sitenin kendi ekranından eklenen şube sabitlenmez (panelin yazımı
  değil; Sabitleme'den). Test `tests/sube-ekle-sabitle.test.ts`, `tests/urun-karti-menu-db.test.ts` (P5-Ş1-b, P5-Ş1-c).

### Hangi şubede satılacak: bağlanırken fiyat (5 Aralık 2026)

Bağsız ürün sitedeki bir kaleme bağlanınca ("Sitede aç ve bağla", "Siteye bağla",
Öneriler) şube fiyatı artık sitenin satırıdır; panelin satırı bağlı üründe okunmaz. Bu yüzden ana şube (sitenin
`homeBranch`'i) dışındaki üye şubenin panelde **kendi fiyatı** varsa (geçerli satır "tabana dön" değil) o şubenin
bugünkü fiyatı **bağlamadan önce** sitede kendi satırı olur (Şube fiyatı'nın yazım yolu, `writeBranchRowOf`; an
"Hemen", Kim "Ad (siteye bağlanırken)"; taşınan boy tabanı izlemez, taşınmayan boy sitenin bugünkü değerinde kalır).
Sahibin kuralı: "Marina fiyatları şimdiki gibi kalsın". Önceden şube bağlanınca tabana düşüyordu (ör. taban 95 ₺,
Marina 120 ₺ → bağlandıktan sonra Marina 95 ₺). Kendi fiyatı olmayan (tabanı izleyen) şubeye hiçbir şey yazılmaz:
davranış eskisi gibi. Ana şubeye satır yazılmaz; ana şube bağlanınca eskisi gibi sitenin fiyatını alır (panelde elle
girilmiş fiyatı sitedekinden farklıysa bağlanmaz: "bağlanırken ana şube, bölünme, ileri tarihli fiyat" bölümü).

**Hangi şube:** bağlı kalemin üyeliği sitenin listesini izler (`addSiteBranches`). Site kalemi şubeyi listeliyorsa şube
bağlanınca o kalemin menüsünde olur, panelde menüden çıkarılmış olsa da (ör. bağı çözülmüş kalemde bütün şubeler
menüden çıkar; başka kaleme bağlanınca döner): fiyatı taşınır. Listelemiyorsa şube menüden çıkar, fiyatı taşınmaz.
Menüdeki sitesiz şubenin kendi fiyatı bağlamayı durdurur (satırı siteye yazılamaz, şube taban fiyattan satardı);
menüde olmayan sitesiz şube atlanır. Yeni satır panelin ve sitenin o şubedeki satırlarıyla aynı saniyeye düşmez (aynı
anda başka değerli satır sitenin 409'u olurdu).

**Yazılamazsa bağlanmaz:** sitenin ya da ağın hatası, eski site, site şube satırlarını göndermiyor, şube siteye bağlı
değil ya da ana şube bilinmiyorsa o kaleme bağlanacak ürünler bağlanmaz (Öneriler'de yalnız o kalemin ürünleri
atlanır, nedeniyle; "Sitede aç ve bağla"da kalem sitede kalır, Tekrar dene yazıp bağlar). İleti şubeyi ve fiyatını
söyler ("Bağlantı kurulmadı: ürünün şubedeki kendi fiyatı (Marina: 120 ₺) siteye yazılamadı (…)"). Site kapalı
görünürse (ağ, zaman aşımı, 401, 5xx) ya da 12 saniye dolduysa Öneriler'in sıradaki kalemleri denenmez.

### Hangi şubede satılacak: bağlanırken fiyat, ya hepsi ya hiç (5 Aralık 2026)

Site işleme katılamaz: "ya hepsi ya hiç" telafiyle. Yazılan satırlar bağlamadan önce İşlem geçmişine girer ("Bağlanan
ürünün şube fiyatı siteye yazıldı"; bağlama kurulursa ikinci kayıt yok): sunucu arada düşse de iz kalır. Sonra liste
yeniden çekilir ve menü kilidi altında, bağlamayla aynı işlemde plan yeniden kurulur: her şubenin sitedeki fiyatı
paneldekiyle aynı olmalı (P5-Ş1-b'nin tazelik ilkesi: panelin bildiği sitenin yanıtıyla doğrulanır). Tutmazsa istekteki
hiçbir ürün bağlanmaz (Öneriler'de de); ileti hangi ürün olduğunu, panelin ve sitenin fiyatını söyler. Yuva bu arada
başka ürüne bağlandıysa ileti o nedeni söyler ("bu sırada bağlanamaz oldu (… zaten … ürününe bağlı)").

**Geri alma:** bağlama kurulmazsa yazılan satırlar geri alınır. Önce site yeniden okunur: satır sitede yoksa (zaman
aşımında yazılmamış) bir şey yazılmaz; sitede ondan sonra başka bir satır yazıldıysa (başka yönetici) geri alınmaz,
ileti sitenin şimdiki fiyatını söyler; yoksa sitenin ondan önceki kuralı yeni satır olarak yazılır (önceki kendi fiyatı
ya da "tabana dön"), Kim "Ad (siteye bağlanırken, geri alındı)", İşlem geçmişine "Bağlanmayan ürünün sitede yazılan şube
fiyatı geri alındı". Geri alma yazılamazsa ya da site okunamazsa ileti sitede kalan fiyatı ve Fiyatlar › Şube fiyatı'nı
söyler, İşlem geçmişine "Bağlanmayan ürünün şube fiyatı sitede geri alınamadı" girer.

**Süre:** her site isteği en çok 8 saniye. Tek ürünlü yolun en kötü durumu (kalem açma, liste, yazım, yeniden okuma,
geri alma) ~50 saniye; ürün kartı ve Site menüsü sayfalarının ayrı süresi
yoktur (docs/DEPLOY.md › Sayfanın süresi).

Çekirdek `src/server/site-menu/link.ts` › `linkKeepingBranchPrices`, kurallar `src/server/site-menu/link-prices.ts` ve
`src/lib/site-menu/link-prices.ts`. **Açık karar (sahibe sorulacak):** yeni, bağlı olmayan ürün iki şubeye birlikte
açılınca ikisi de tabanı izler (ilk şube sabitlenmez, `pinOpenedBranches`); bu davranış değişmedi. Test
`tests/marina-bagla-fiyat-db.test.ts`, `tests/marina-bagla-fiyat.test.ts`.

### Hangi şubede satılacak: bağlanırken ana şube, bölünme, ileri tarihli fiyat (6 Aralık 2026)

Sahibin 5 Aralık kararı (sorular 10 ve 11): bağlanınca Marina kendi fiyatında kalır, Tuzla sitedeki fiyatı alır (sitedeki
fiyat panelin ana fiyatından farklıysa iki şube ayrışabilir); Marina'nın bir boyda kendi fiyatı varsa öbür boyu da o
günkü fiyatında sabitlenir. Geçerli karar "Panelde girilen şube fiyatı ezilmez" de yürürlükte. Üçü birlikte:

**Ana şubenin elle girilmiş fiyatı:** bağlı kalemde ana şubenin (Tuzla) fiyatı sitedeki fiyatın kendisidir; sitede ayrı
satırı olmaz ("Tuzla'nın fiyatı tabanın kendisidir"), panelin satırı bağlı kalemde okunmaz ve panelden değiştirilemez.
Ana şubenin panelde **yürürlükteki kendi** fiyatı (o boyda kendi satırı; elle girilmiş ya da bağdan kalan planın) sitedeki fiyattan farklıysa bağlansaydı o
fiyat ezilirdi (örnek: Tuzla 90 ₺, site 95 ₺ → Tuzla 95 ₺). Bu yüzden o kalem **bağlanmaz**: ürün bağsız kalır, kasa 90
₺'den satmaya devam eder; ileti şubeyi, iki fiyatı ve yapılacak işi söyler (Fiyatlar › Şube fiyatı'ndan fiyatı tabana
döndürün ya da sitedeki fiyatı 90 ₺ yapın). "Sitede aç ve bağla" girilen fiyatla siteye gitmeden reddeder (kalem sitede
sahipsiz kalmaz); 90 ₺ girilirse açılır ve bağlanır. Elle fiyat yoksa ya da sitedekine eşitse ret yok: Tuzla sitedeki
fiyatı alır (10. soru). Ana şube kalemin menüsünde değilse (satmıyor) ret yok. Şubeye eklenirken kendiliğinden yazılan
sabitleme satırı (Kim "Ad (şubeye eklenirken)") bugünkü tabana eşitse elle fiyat sayılmaz: şube tabanı satıyordu, sitedeki
fiyatı alır (önce Marina'da açılıp sonra Tuzla'ya eklenen ürün); taban sonradan değiştiyse o satır şubenin kendi fiyatıdır,
ret geçerli. İstisna yalnız sabitlemeden hemen önce tabanı izleyen boy içindir: şube menüden çıkarılıp geri eklenince
sabitleme satırı elle girilmiş fiyatı da aynen kopyalar (Tuzla'da elle 95 ₺, taban 95 ₺), o boy elle fiyat sayılır. Öbür şubelerin elle fiyatı yukarıdaki gibi sitede kendi satırı olur. Kural `homeOwnRefusals`.

### Bağlanırken bölünme ve ileri tarihli fiyat (6 Aralık 2026)

Üstteki bölümün devamı (sorular 10 ve 11, "Panelde girilen şube fiyatı ezilmez").

**Bölünme (yalnız bir boy bağlanır):** iki boylu bağsız kalemin yalnız M'si bağlanınca M bağlı kaleme geçer, L eski
kalemde tek başına kalır. Tek satırlı bağsız kalemde L kalemin tek fiyatıdır (M yuvası); önceden kalemin şube satırlarının
M'si L'ye uygulanıyordu (Marina'da L 140 ₺ yerine 120 ₺; Tuzla'nın elle L'si de M'sine dönüyordu). Artık kalemin şube
satırları L'nin değerine çevrilir (`keepLoneLPrices`): L'si kendi fiyatıysa o, L'si tabanı izliyorsa "tabana dön" (taban
artık L'nin fiyatı). Geçmiş ve ileri tarihli satırların hepsi çevrilir (okuyucular satırları kalemin bugünkü boylarıyla
okur). Çevrim iki boylu bağsız kalemin tek L'ye düştüğü her yolda, aynı işlemde yapılır: M bağlanınca, M'nin adı ya da
boyu değişip kalemden çıkınca (`syncSaleItems`) ve M silinince (`deleteProduct`; satırın kalemi ve boyu menü kilidinin
içinde silinen satırdan okunur: aynı anda adı değişip kalemden çıkan M'nin L'si ikinci kez çevrilmez, çevrim iki kez
yapılsaydı L'nin fiyatı silinirdi). Yalnız L bağlanırsa (ya da L çıkarsa) kalan M'nin satırları zaten doğru, dokunulmaz.
Adı ya da boyu değişen boy yeni açılan bir bağsız kaleme çıkarsa şube fiyatları onunla gider (`carryLeavingPrices`):
şube şube yürürlükteki satır (kendi anıyla) ve ileri tarihli satırlar, o boyun değeriyle, panel satırı olarak. Önceden
yeni kalemde o boy şubede tabana düşüyordu, geri dönünce de tabanla birleşiyordu (Marina'da M 120 ₺ yerine 95 ₺). İki
boyun da adı değişirse boylar yeni adın kaleminde birleşir, sıra fark etmez: önce L çıkarsa M onun kalemine katılırken
aşağıdaki geri dönüş kuralı işler; önce M çıkarsa L, M'nin yeni kalemine katılırken L'nin şube fiyatları o kalemin L
sütununa yazılır (`carryJoiningLPrices`): şube şube L'nin yürürlükteki ve ileri tarihli fiyatı, kalemde o anda satır
yoksa yeni satırla (Kim "… (boylar birleşirken)", panel satırı). Yoksa L orada tabana düşerdi (taban 95/110, Marina
120/140, Tuzla elle 100/105 → Marina 120/110, Tuzla 100/110); böyle Marina 120/140, Tuzla 100/105, ileri tarihli plan da.
Bir şubenin satırları öbür şubeyi değiştirmez. Göç yok: bu sürümden önce tek L'ye düşmüş kalemlerin satırları
çevrilmedi (kasa o kalemlerde L'yi satırın M'sinden satmayı sürdürür; çevirmek canlı L fiyatlarını değiştirir, sahibin
kararı gerekir).

**Bölünmenin geri dönüşü:** bağsız M, satırı yalnız bağsız bir L olan kaleme katılınca (M'nin bağı kalktı: Bağlantıyı
kaldır ya da site kalemi silinip eşitleme koştu; aynı adla yeni M açıldı; adı ya da boyu değişip başka kalemden geldi)
aynı işlemde satırlar iki boy biçimine döner (`restoreLoneLPrices`): L'nin kendi fiyatı olan tek boy satırı {M: M'nin o
andaki fiyatı, L: eski değer} olur. M'nin fiyatı şubenin önceki kalemdeki fiyatıdır (bağlı kalemde sitenin satırları:
sitenin son fiyatı panelin başlangıcı olur, Marina'nın sitedeki 120 ₺'si; sitede planlanmış ileri tarihli fiyat da o anda
uygulanır; önceki kalemde satır yoksa taban). Şubede L tabanı izliyorsa ve M'nin bugünkü fiyatı tabanından farklıysa o an
{M, L taban} satırı yazılır (Kim "laffogato.net (boylar birleşirken)", bağsız kalemden gelişte yazanın adı). Birleşme
satırı her zaman panel satırıdır (kalem bağsız): anı gelmemişse Fiyatlar'dan iptal edilebilir, kalem sonra bir site
kalemine bağlanınca da kalkar (önceden sitenin planından gelen satır site satırı yazılıyordu; kalem başka bir site
kalemine bağlanınca silinmiyor, kasa ertesi gün eski planı satıyordu); bağla-kaldır
döngüsünde bu satırlar birikmez (yeniden bölünmede hiçbir fiyatı değiştirmeyen "tabana dön"e dönen birleşme satırı
silinir). L'si dolu satır zaten iki boy biçimindedir (bu sürümden önce bölünmüş kalem), dokunulmaz. Örnek: taban
95/110, Marina 120/140, yalnız M bağlandı (L 140), sonra bağ kalktı → Marina 120/140, Tuzla 95/110; Tuzla'nın elle
95/100'ü 95/100'e döner. M silinip aynı adla yeniden açılırsa M tabandan satar, L kendi fiyatında kalır.

### Bağlanırken ileri tarihli şube fiyatları (6 Aralık 2026)

Üstteki iki bölümün devamı (sorular 10 ve 11).

**İleri tarihli şube fiyatları:** kalem bağ alınca (ya da boşalıp kapanınca) kalemin anı gelmemiş bütün şube satırları
kalkar (`dropFuturePrices`). Kaynağına bakılmaz: önceki bir site bağından kalmış satır da gider (bağlanılan site
kaleminin kopyasında satır yoksa ayna hiçbir satırı silmez, kasa ertesi gün eski bağın planını satardı); önizleme ve
sonuç onları da sayar (`futureItemPlans`). Korunmaz: bağlı kalemin şube fiyatı sitenindir, o satırlar bağlı kalemde okunmaz ve panelden
iptal edilemezdi; "ezilmez" kararı yürürlükteki fiyatı korur, anı gelmemiş satır yürürlükte değildir; siteye taşımak (ana
şubede sitenin tabanını ileri tarihte değiştirmek demek) bağlamanın "bugünkü fiyat" kuralının dışında. Artık sessiz değil:
ürün kartının bağlama önizlemesi (Siteye bağla, Öneriyi bağla, Sitede aç ve bağla) kaç satırın kalkacağını ve hangileri
olduğunu söyler; sonuç iletisi ve İşlem geçmişi ("Site menüsüne bağlandı", "Ürün sitede açıldı ve bağlandı") kalkanları
yazar ("1 ileri tarihli şube fiyatı kalktı (Marina: 7 Aralık 05:00 130 ₺) …"). Bölünmede kalan boyun satırları kalkmaz,
kalan boyun fiyatına çevrilir; bağlanan boyun o satırlardaki planı (o boyu değiştiren satırlar, `slotLostPlans`)
uygulanmaz: önizleme, sonuç iletisi ve İşlem geçmişi bunu da söyler ("Bağlanan boyun 1 ileri tarihli şube fiyatı
uygulanmayacak (Marina: 7 Aralık 05:00 M 125 ₺) …"). Hedef site kaleminin o şubede aynı anda aynı fiyatı veren kendi
satırı olan plan söylenmez (bağ kalkıp aynı kaleme yeniden bağlanınca sitenin planı, sitenin "tabana dön"ü dahil):
bağlandıktan sonra sitenin satırıyla yine uygulanır (`siteKeepers`, `keptBySite`; önizlemede sitenin son kopyası,
bağlamada taze liste). Önizleme `linkPricePreview` ve `linkPreviewNotes`. Site menüsü ›
Eşleştirme'de seçili öneriler bağlanırsa kalkacak satırlar "Önerileri bağla" düğmesinin üstünde önceden yazılır (seçim
değiştikçe; `futurePlanGroups` ve `bulkDroppedPlans`: kalemin bütün satırları bağlanıyorsa, aynı ya da ayrı site
kalemlerine, satırlar kalkar; yalnız bir kısmı bağlanıyorsa bağlanan boyun planı uygulanmaz); bu ekrandan açılan Siteye bağla penceresi de ileri tarihli satırları söyler (ana şubenin elle fiyatını
yalnız ürün kartının penceresi önceden söyler, bağlama ikisinde de denetler).

**Bağ kalkınca sitenin planı:** bağı kalkan kalem (Bağlantıyı kaldır ya da site kalemi sitede silinip eşitleme koştu)
bağsız kalırsa sitenin planladığı, anı gelmemiş şube satırları panelin satırı olur (`adoptSitePlans`) ve günü gelince
uygulanır; Fiyatlar › Şube fiyatı'ndan ya da ürün kartından iptal edilebilir (önceden sitenin satırı kalıyordu: hiçbir
çekme silmiyor, iptal "bu satır artık yok" diyordu). İki satırlı kalemde değer aynı kalır; tek satırlı kalemde satırlar
bağ kalkmadan önceki yuvaya göre çevrilir (ürünün boyuna göre değil: L boylu ürün M yuvasına bağlanabilir): L yuvasındaysa
L'nin değeri alınır (130/145 planı 145 olur; geçmiş satırlar da), M yuvasındaysa M kalır, L sütunu sıfırlanır. Satır
kalan bağsız L'nin kalemine dönerse yalnız M'nin fiyatını değiştiren plan kalır (`restoreLoneLPrices`, M'nin değeriyle; L
panelindir, yalnız L'yi değiştiren plan kalmaz). M'nin değeri de yuvaya göre okunur: M boylu ürün sitenin L yuvasına
bağlıysa sitenin L sütunundan (130/145 planı M 145 olur), M sütunundan değil. "Bağlantıyı kaldır" penceresi (ürün kartı ve Site menüsü › Eşleştirme)
bunları yazımla aynı hesapla önceden listeler (`sitePlansKeptOnUnlink`; "Sitede planlanmış 1 ileri tarihli şube fiyatı
panelde kalır ve günü gelince uygulanır (Marina: 7 Aralık 05:00 M 130 ₺); istemezseniz Fiyatlar › Şube fiyatı'ndan iptal
edin."); sonuç iletisi ve İşlem geçmişi de (site kalemi silinince "Kalem sitede silinmiş" kaydı) yazar. Öbür satır bağlı
kalıyorsa kalem bağlı kalır, plan sitenindir: söylenmez. Kalem sonra bağlanınca bu satırlar kalkar (`dropFuturePrices`).

### Bağ kalkınca ana şubenin planı (28 Aralık 2026)

Üstteki bölümün devamı: Tuzla'nın ileri tarihli fiyatı da panelde kalır. Tuzla'nın sitedeki planı satış kaleminin tablosunda durmaz (tabana işlenir,
[ASILPOS.md](ASILPOS.md) › Ana şubenin planı); bağ kalkarken sitenin son kopyasından okunup Tuzla'nın kendi panel satırı
olur ve aynı cümlede söylenir ("Tuzla: 3 Ocak 10:00 M 220 ₺, L 250 ₺"). Kurallar:

- Panelin satırı tabana işlenmez, anı gelince Tuzla'nın fiyatını kendisi verir. Bu yüzden Tuzla'yı izleyen şube
  (Marina) bağ kalktıktan sonra bu planı izlemez, kendi fiyatı yoksa ürünün fiyatında kalır; ürünün kartı da eski
  fiyatı gösterir.
- Anı geldikten sonra ürüne yazılan fiyat (Hemen, toplu değişiklik, reçete kaydı) planı örter: yazılan boy Tuzla'da o
  andan sonra ürünün fiyatıdır, öbür boy planın fiyatında kalır (`kalanPlaniYenile`; geçmiş satır silinmez, yeni satır
  yazılır). Anı gelmemiş plan yerinde durur. Tuzla'nın Fiyatlar › Şube fiyatı'ndan yazılan ya da sabitlenen kendi fiyatı
  bunun dışındadır, ürünün fiyatıyla değişmez.
- Toplu değişiklik geri alınınca üstüne yazdığı kalan plan da geri gelir (`kalanPlaniGeriAl`): yalnız geri alınan boy.
  Plan toplu değişiklikten sonra başladıysa ya da Tuzla'ya bu arada ayrı fiyat yazıldıysa geri alma ona dokunmaz. Araya
  aynı kalemin başka bir fiyat yazımı girdiyse plan her zaman geri gelmez; o zaman Tuzla ürünün geri dönülen fiyatından
  satar. Tuzla'ya bu arada elle ayrı fiyat yazıldıysa (bir boya yazılsa da kayıt iki boyu birden taşır) o kayıt kalır.
- Ürün yeniden bağlanırsa yürürlükteki kalan plan biter (`kalanPlaniKapat`): bağ bir daha kalkınca eski fiyatı geri gelmez.
- L'si boş satır sitede bir önceki planın L'sini tutar; panelde tabana dönmesin diye önceki planın L'sini taşır. Taşınan L
  o satırındır: önceki plan iptal edilse ya da L arada değişse de anı gelince uygulanır. Bir önceki satırla aynı fiyatı
  veren satır yazılmaz.
- Anı gelmiş ama panele işlenmemiş plan söz değil, fiyattır: bağ kalkmadan önce ürünün fiyatı olur (yalnız bağı kalkan
  boyda; `anaPlanTabana`).
- Kalemin Tuzla'da şube satırı yoksa plan kalmaz ve söylenmez: Fiyatlar › Şube fiyatı'nda görünmez, iptal edilemezdi.
- İki boylu ürünün bağı ekranda boy boy kalkar. Önce L, sonra M kaldırılınca M'nin planı kalır (katıldığı kaleme Tuzla'nın
  satırı da açılır, menüde değil). **Önce M, sonra L** kaldırılınca hiçbir şubenin sitedeki planı kalmaz ve söylenmez:
  gerekiyorsa Fiyatlar'dan yeniden yazılır.

### Alanlar: Ödemeler, Nakit planı, Tedarikçiler, Komisyon (parça 4)

Dört alan kişinin şube görünümüyle okur (`areaScope`); ekranlarında görünüm çipi var, "bu ekran firma geneli" notu kalktı.
"Tümü"de ve **Firma geneli** kipinde her şey bugünkü gibi; aşağıdakiler tek şube seçili ve **Yalnız şube** kipindeyken.
Müdür ve şubesine kilitli personel hep şube kipindedir (tercih okunmaz).

| Alan | Yalnız şube kipinde | İşletme geneli (firmanın, ayrı satırda) |
|---|---|---|
| **Ödemeler ve faturalar** (`odemeler`): Ödemeler, Bugün, zil, Genel bakış'ın "Yaklaşan ödemeler" kartı ve gecikme satırı, bağlantının `odemeler` aracı | Şubenin hatırlatıcıları ve faturaları (`invoiceInScope`); işletme geneli hatırlatıcı, fatura ve faturasız borç İşletme geneli kayıtlar "Tutarla göster" kipindeyse (2 Aralık 2026; varsayılan "Yalnız not": tek satır not). Şubesi seçilmemiş faturalar listede değil: "N faturanın şubesi seçilmemiş · tutar" uyarısı Faturalar'a götürür. Son ödenenler şubenin faturaları ve hatırlatıcıları (`loadRecentPaid(kapsam)`), Son gönderimler yalnız şubenin kaydı (şube ayrımı 3), bildirim adresleri şubenin ve bütün şubelerin (`loadRecipientsInScope`). Zilin kapalı aya düşen kayıtları şubenin (`heldCounts(db, kapsam, işletmeGeneli)`) | Faturasız borç (cari): "Tutarla göster"de katlı **İşletme geneli** bölümü ("İşletme geneli · 2 faturasız borç · tutar"), "Yalnız not"ta yalnız sayı; şubenin listesine ve toplamlarına girmez. Genel bakış'ın cari uyarıları (faturası gelmeyen alım) yalnız firma kipinde ve "Tümü"de |
| **Nakit planı** (`nakit`): ekran, Genel bakış'ın kartı, `odemeler` aracının nakit planı | **Şubenin nakit akışı** (`loadAreaCashPlan`): şubenin satış tahmini ve kasa devri; şubenin hatırlatıcıları, şubeye seçilmiş faturaları, personelinin maaşı, şubenin kendi sabit giderleri ve mal tahmini. Açılış bakiyesi yok: hafta satırı "Net akış" yazar, karo "Net akış" | Her haftanın **İşletme geneli** satırı (firmanın planından: işletme geneli hatırlatıcı ve fatura, faturasız borç; "Tutarla göster"de en büyük üç kalemiyle, "Yalnız not"ta tutar ve ad yok: "İşletme geneli ödemeler Tümü'de"), şubenin akışına girmez. "Elinizdeki para · Firma geneli" karosu firmanın bakiyesini bilgi olarak yazar (`nakit.bakiye`). Şubesi seçilmemiş fatura hiçbir şubenin akışında yok. Vergi ve SGK (KDV, KDV-2, muhtasar, geçici ve kurumlar vergisi, damga, SGK; vergi ve SGK hatırlatıcıları da) ne şubenin akışında ne bu satırda: "Vergi ve SGK ödemeleri firma geneli: Tümü'de görünür" ([Vergi şubeye bölünmez](#vergi-şubeye-bölünmez-sahibin-kararı-27-kasım-2026)) |
| **Tedarikçi bakiyeleri** (`tedarikciler`): Tedarikçiler, tedarikçinin sayfası, `tedarikci_ozeti`, ödeme talebi | Kalan borç, vade, 7 gün ve Bu ay ödenen şubenin faturalarıyla (işletme geneli fatura "Tutarla göster"de; faturanın kalanı ona sayılan ödemeler düşülmüş); ödemeler: şubenin kasasından yapılanın tamamı, öbür ödemenin şubenin faturalarına sayılan kısmı (`branchAccountOf`, src/lib/cari/branch-account.ts). Kapsamda hiçbir şeyi olmayan tedarikçi listede yok (sayfası adresiyle açılır). Ödeme talebi "Ödeme talebi · L'Affogato · Marina" başlar, faturasız alım ve hesaptaki para talebe girmez | Faturasız borç ve hesaptaki (hiçbir kaleme sayılmamış) para: listenin ve sayfanın üstündeki **İşletme geneli** satırı ("Yalnız not"ta yalnız sayı). Şube bakiyeleri + işletme geneli = tedarikçinin carisi ("Tümü"de; şubesi seçilmemiş faturalar yalnız orada). Cari hareketleri, ekstre ve bağlama pencereleri firmanın tek hesabıyla çalışır |
| **Komisyon ve hakediş** (`komisyon`): ekran, zil, Bugün'ün Hakedişler satırı | Ana görünüm şubenin payı (şube satışı × işletmenin oranı) ve **şubenin o ay satışı olan kanalların** bekleyen hakedişi (`scopeCommissionReport`: kanalın kendi satışı ya da grubun Z'si). Zil ve Bugün aynı süzgeçle: öbür şubenin kullandığı kanalın gecikmesi bu şubede görünmez | İşletmenin raporu (komisyon faturaları, oranlar, bütün kanalların kartları, kanalı bulunamayan faturalar) "Tutarla göster"de katlı **İşletmenin raporu** bölümünde, "Yalnız not"ta tek satır "İşletmenin raporu · Tümü'de". Oran ve hakediş tutarı hep işletmenin (`komisyon.oran`). Sabah e-postasının kutusu firmanın (`eposta.firma`) |

**Sabah e-postası**: şubeye bağlı alıcı grubu yalnız kendi şubesine seçilmiş faturaları ve ödemeleri alır; işletme geneli ve
şubesi seçilmemiş kalem şube grubuna girmez, firmaya giden e-postadadır (`digestItemBranch`, `digestItemInGroup`; 2 Aralık 2026, şube ayrımı 3); firmaya giden e-posta değişmedi.

**Bağlantı ve panel asistanı**: `odemeler` ve `tedarikci_ozeti` isteğe bağlı `gorunum` alır; şube kipinde cevapta
`isletmeGeneli` (faturasız borç, şubesi seçilmemiş faturalar, nakit planının işletme geneli toplamı, vergi ve SGK'sız; tedarikçide faturasız
borç ve hesaptaki ödeme). Panel asistanında isteğe bağlı alanlar yapılandırılmış girdinin sınırını (24) aştığı için
`tedarikci_ozeti` strict'siz gider (girdisi yine doğrulanır).

Kayıt: `alan.odemeler`, `alan.nakit`, `alan.tedarikciler`, `alan.komisyon` (her `areaScope` çağrısı), `nakit.bakiye`
(yalnız firma), `komisyon.oran` (ortak veri); bekleyen `nakit.*` ve `komisyon.*` kayıtları kapandı. Kapsamsız okuma
93 → 91 (Ödemeler sayfası). Testler: `tests/sube-ayrimi-alanlar.test.ts` (saf kurallar ve kaynağın biçimi),
`tests/sube-ayrimi-alanlar-db.test.ts` (gerçek Postgres: Tuzla'nın "IZ-TUZLA" işaretli faturası, hatırlatıcısı, kasa
raporu ve ödemesi Marina'nın şube kipinde Ödemeler'de, nakit planında, tedarikçi bakiyelerinde, bağlantının iki aracında
ve komisyonun hakedişinde görünmez; firma kipinde görünür; müdürde firma tercihi yazılı olsa da görünmez).

### Alanlar: Tutarlılık, Mutabakat, Stok değeri (parça 5)

Üç alan daha kişinin şube görünümüyle okur (`areaScope`); ekranlarında görünüm çipi var, "bu ekran firma geneli" notu
kalktı (Tutarlılık, Mutabakat'ın iki sekmesi, Stok sayımı). **Mutabakat bölümü 28 Kasım 2026'da kaldırıldı** (sahibin
isteği; [arsiv/MUTABAKAT.md](arsiv/MUTABAKAT.md)): alanı, ekstrenin şube ayrımı ve POS'un şube kipi de; aşağıda kalan
iki alan. Parça 5'in dördüncü alanı Vergi'ydi (şubenin payı, matraha
katkı, şubeye süzülen eksik belgeler ve demirbaş); sahibin kararıyla kalktı ([Vergi şubeye
bölünmez](#vergi-şubeye-bölünmez-sahibin-kararı-27-kasım-2026)). "Tümü"de ve **Firma geneli** kipinde
her şey bugünkü gibi; aşağıdakiler tek şube seçili ve **Yalnız şube** kipindeyken. Müdür ve şubesine kilitli hesap hep
şube kipindedir. Tek şube açıkken alanın kipi anlamsızdır (kart ve çip yok): `areaScope` "Tümü" döner; yazdığı şubeyle
açılan ekran (stok sayımı) şubesi seçilmemiş faturayı da görmeye devam eder.

| Alan | Yalnız şube kipinde | Her kipte firmanın |
|---|---|---|
| **Tutarlılık** (`tutarlilik`) | Şubenin satışı ve Z'si, reçete kullanımı, sayımı, zayisi; bekleyen zayi istekleri şubenin (`pendingWasteSummary({ month, scope })`). **Alınan** yalnız şubeye seçilmiş faturalardan (`queryBranchPurchases`; eşitlemenin kuralıyla, çarpanı şüpheli kalem ayrı); "N şubesiz fatura, M elle alım dahil değil" notu. Alım tablosu bu kipte salt okunur (elle alım firmanın) | Bulgular (şube sütunu yok): "Firma geneli" rozetiyle |
| **Stok değeri** (`stok_degeri`): Stok sayımı tutarı, Ayarlar › Stok değerleme önizlemesi | FIFO havuzu şubenin ve işletme genelinin faturaları (`loadPurchaseLots(kapsam)`, veri kümesi alanın kipiyle); havuzun karşılamadığı ay sonu fiyatıyla, pay düşükse (%50'nin altı) sayım kartı uyarır. Sayımın devri şubenin kendi geçen ayki sayımı. Personelin yeni ek kaleminin fiyatı önce şubenin geçmişinden. Ayarlar'ın önizlemesi şubenin sayımları ve havuzuyla | Yöntem ve başlangıç ayı (ayar firmanın) |

**Seçimle okunanlar** (ayarı yok; "Tümü"de değişmedi):

| Yer | Şube seçiliyken |
|---|---|
| Tahmini stok › Marina'ya gelen faturalar | Marina'nın ve şubesi seçilmemiş faturalar; öbür şubenin ve işletme genelinin faturası "N fatura başka şubede, M fatura işletme geneli" (`receiptsInScope`) |
| Hammaddeler › Onay bekleyen fiyatlar, zil, Bugün, Genel bakış | Önerinin şubesi faturasının şubesi (`holdInScope`): şubenin ve şubesi boş faturanın önerisi; öbür şubenin önerisi "Öbür şubelerde N öneri daha". Onay ve red hammaddenin ortak fiyatını değiştirir. Firmaya giden sabah e-postası bütün öneriler; şubeye bağlı alıcıların e-postası aynı kuralla ([Doğrulama düzeltmeleri](#doğrulama-düzeltmeleri-27-kasım-2026)) |
| Hammadde penceresi › Tedarikçilere göre fiyat | Şubenin ve işletme genelinin faturaları; öbürü sayı olarak. Reçetedeki fiyat ortak |
| Ürünler, ürün kartı | Siteye bağlı ürünün şubede geçerli kendi fiyatı varsa birim kâr, maliyet oranı ve durum o fiyatla; kutudaki fiyat **Taban fiyat** (bütün şubelerin menüsü, düzenlenen) (src/lib/prices/branch-view.ts) |

Kayıt: `alan.tutarlilik`, `alan.stok_degeri` (her `areaScope` çağrısı); `alan.mutabakat` Mutabakat bölümüyle 28 Kasım
2026'da, `vergi.beyan` (yalnız firma) Vergi bölümüyle 27 Kasım 2026'da kalktı;
bekleyen `vergi.sayfa`, `tutarlilik.sayfa`, `stok-degeri.ayarlar` kapandı. Testler: `tests/sube-ayrimi-alanlar-5.test.ts`
(saf kurallar ve kaynağın biçimi), `tests/sube-ayrimi-alanlar-5-db.test.ts` (gerçek Postgres: Tuzla'nın "IZ-TUZLA"
işaretli faturası, personeli, demirbaşı, kasa raporu ve fiyat önerisi Marina'nın şube kipinde alınan miktarda, FIFO
havuzunda, önerilerde, tedarikçi fiyatlarında ve tahmini stoğun faturalarında görünmez; firma kipinde ve "Tümü"de görünür; müdürde firma tercihi yazılı olsa da görünmez; Vergi'nin
okuması Marina seçiliyken de Tümü'yle aynı).

### Alanlar: Şubeleri yan yana, İşletme geneli giderler, dışa aktarım (parça 6)

Son iki alan ekranlarına bağlandı; dışa aktarım, muhasebe paketi ve e-posta önizlemeleri de kişinin şube görünümüyle.
"Tümü"de her şey bugünkü gibi; aşağıdakiler tek şube seçiliyken. Müdür ve şubesine kilitli hesap hep şube kipindedir
(tercih okunmaz; okumanın kilidi ayrıca `currentBranchScope`'ta).

| Alan | Yalnız seçili şube / Yalnız not (yöneticinin varsayılanı) | Yan yana / Tutarla göster |
|---|---|---|
| **Şubeleri yan yana** (`karsilastirma`): Şube karşılaştırma, İşçilik / ciro, Bugün'ün "Şubelerde gün" kartı | Yalnız seçili şubenin sütunu ve satırı; kasa raporları, AsilPOS gün sonları ve eski kasa kaydı alanın kapsamıyla (`areaScope("karsilastirma")`, `compareBranchesIn`). "Tek şube açık" notu çıkmaz, İşçilik'te şubelerin toplamı satırı yok. Online kanal seçiliyse rapor boş: "laffogato.net seçili: kanalın kasası yok" (`compareEmptyText`) | Bütün açık fiziksel şubeler yan yana (bugünkü gibi) |
| **İşletme geneli giderler** (`ortak_gider`): Gelir-gider, Genel bakış (sabit gider dökümü, başabaş ipucu), Aylık harcamalar, Sabit giderler | Tutar yok, yalnız not: "İşletme geneli giderler bu şubenin kârına girmez (Tümü'de sayılır)" (`SHARED_COSTS_NOTE`). Veri kümesi bayrağı taşır (`Dataset.sharedCostsHidden`): Gelir-gider'de "İşletme geneli payı (bilgi)" satırı yok, `PnlMonthCalc.shared` boş ve `hidden`; Sabit giderler'de işletme geneli kalem listede, toplamda ve özetin tutarında yok (veri kümesine gelmez), işletme geneli yatırım listede yok; Aylık harcamalar'da şubesiz kayıt ve işletme geneli fatura listede ve tutarda yok ("+ işletme geneli (Tümü'de)" ve not; "girilmedi" uyarısı çıkmaz) | Bugünkü "İşletme geneli payı (bilgi)" satırı ve tutarları (Faz 5) |

**Şubenin kârı iki kipte aynıdır**: işletme geneli zaten şubenin kârına girmiyordu (sahibin kararı 4); kip yalnız bilgi
tutarını gösterir ya da gizler. Bu yüzden İşletme geneli giderler okumayı değiştirmez, kaydında `areaScope` yoktur:
`readDataset` `currentBranchView("ortak_gider")` okur ve "Yalnız not"ta işletme geneli sabit gider kalemini görünüme
almaz; elle yazılan hücreler ve işletme geneli faturalar (mal alımı bilgisi, vergi)
okunmaya devam eder, motor yalnız tutarlarını yazmaz (`sharedHidden`).

**Dışa aktarım** (Genel bakış'ın ve Ayarlar'ın **Dışa aktar** düğmesi; Raporlar'ınki yalnız ekrandaki rapordur:
[RAPORLAR.md › Dışa aktarma](RAPORLAR.md#dışa-aktarma-01770); şube seçiliyken `?sube=`, Ayarlar'da yanında
**Bütün şubeler**): satış, kasa, personel ve şubenin giderleri dosyanın şubesinin; öbür sekmeler alanlarının kipiyle
(src/app/api/export/route.ts):

| Sekme | Şube kipinde | Firma kipinde |
|---|---|---|
| Tutarlılık (Tutarlılık) | Şubenin satışı ve sayımı; alınan yalnız şubeye seçilmiş faturalardan, notuyla ("Tutarlılık kontrolü – Eylül 2026 · Marina") | Bütün şubelerin modeli ("· Firma geneli") |
| Cari hareketleri (Tedarikçi bakiyeleri) | Faturasız borç "· İşletme geneli" yazısıyla ("Tutarla göster"de; "Yalnız not"ta satır yok); ödemelerden şubenin kasasından yapılanın tamamı, öbürünün şubenin faturalarına sayılan kısmı; öbür şubenin faturası adıyla yazılmaz (`loadCariExport(kapsam)`, `branchPayments`) | Firmanın bütün hareketleri |
| Vergi | Sekme yok: Vergi bölümüyle 27 Kasım 2026'da kalktı (önce her dosyada firmanındı) | |
| Sabit Giderler | İşletme geneli giderler "Yalnız not"ta işletme geneli kalem ve yatırım yok | "İşletme geneli" bilgi satırlarıyla |
| Stok değeri (sayım tutarı) | Stok değeri alanının kipiyle (veri kümesi, parça 5) | |
| Bulgular, Alım Miktarları | Bulgular firmanın: şube dosyasında liste yok, "N bulgu · Tümü'de" (2 Aralık 2026; önceden her dosyada listelenirdi); alım miktarlarının sütun notu | Firma geneli |

Faturalar sekmesi dosyanın faturalarıdır (şubenin ve işletme genelinin): KDV, Tevkifat (KDV-2) ve Tedarikçiye ödenen
KDV sütunları ve TOPLAM'ı Tümü dosyasındaki gibi; şube dosyasında TOPLAM'ın altında tek gri satır **"KDV beyanı firma
geneli: beyan için Tümü dosyası"** (`BRANCH_INVOICE_VAT_NOTE`). Kapağın Kapsam satırı kipleri yazar (`exportScopeText`).
Dosya adı şubeyle biter.

**Muhasebe paketi**: elle indirme şube seçiliyken o şubenin paketi (`?sube=`; şubenin kasa raporları, şubeye seçilmiş
faturalar, şubenin harcamaları ve sabit giderleri; işletme geneli olanlar İşletme geneli giderler kipiyle), yanında
**Bütün şubeler**. Şubenin paketi bütün şubelerinkiyle aynı sekme ve sütunlarla: KDV sütunları, Özet'in KDV satırları
ve **Z KDV dökümü** şubenin kendi faturalarından ve Z'lerinden; Özet'in, Faturalar'ın TOPLAM'ının ve Z KDV dökümünün
oran oran toplamının altında **"KDV beyanı firma geneli: beyan için bütün şubelerin paketi"** (`BRANCH_PACKAGE_VAT_NOTE`,
`branchFile`). Aylık e-posta ve "Şimdi gönder" her zaman bütün şubeler (`muhasebe.paket-eposta`;
[MUHASEBE-PAKETI.md](MUHASEBE-PAKETI.md)).

**E-posta önizlemeleri**: sabah e-postasının önizlemesi birden çok kasa açıkken şube seçiliyse o şubeye bağlı alıcıların
e-postası (gönderimin şube grubu: şubenin ödemeleri, şubenin kutuları ve kasadan faturalı alımları;
`digestPreviewGroup`, `groupDigestInvoices`); pencere hangi grup olduğunu yazar. Haftalık özetin şube grubu yok: önizleme
"firmaya giden e-posta" notunu yazar ([BILDIRIMLER.md](BILDIRIMLER.md), [HAFTALIK-OZET.md](HAFTALIK-OZET.md)).

**Siparişler**: site siparişin, masa çağrısının ve Tükendi'nin şubesini göndermiyor; tek şube seçili ve birden çok şube
açıkken üç kart **Bütün şubeler** rozetini taşır (sözleşme değişene kadar).

Kayıt: `alan.karsilastirma` (üç yükleyici), `alan.tutarlilik`, `alan.tedarikciler` ve `vergi.beyan`
dışa aktarımla; `muhasebe.paket-eposta` yalnız e-postanın üstünde; bekleyen beş kayıt (`karsilastirma.*`,
`vergi.disa-aktar`, `tedarikciler.disa-aktar`) kapandı. Kapsamsız okuma 91 → 89 (Bugün'ün kartı). "Raporlar" ekranının
firma geneli notu kalktı (`CompanyWideScreen`'den düştü). Testler: `tests/sube-ayrimi-alanlar-6.test.ts` (saf kurallar,
motorun "Yalnız not" kipi, dışa aktarımın sekmeleri, kaynağın biçimi), `tests/sube-ayrimi-alanlar-6-db.test.ts` (gerçek
Postgres: Tuzla'nın "IZ-TUZLA" işaretli kasa raporu, personeli, faturası ve ödemesi ile "IZ-ORTAK" işletme geneli kalem
Marina'nın varsayılan kiplerinde karşılaştırmada, işçilikte, Bugün'ün kartında, dışa aktarımda, muhasebe paketinde ve
sabah e-postasının önizlemesinde görünmez; firma kipinde ve "Tümü"de görünür; müdürde firma tercihi yazılı olsa da
görünmez), `tests/isletme-geneli-db.test.ts` (iki kipte kâr aynı).

**Sahibin kararı bekleyen** (değişmedi): İşletme geneli giderler için "Ciroya göre pay et" kipi.

### İşletme geneli kayıtlar: şube seçiliyken yalnız not (şube ayrımı 2 ve 3, 2 Aralık 2026)

Sahibin isteği: "Tüm sistemde hangi şube seçiliyse onunla ilgili olanlar gözüksün, Tümü seçiliyse ona göre tümünü göster."
Denetim (`lafmaliyet-ekler/sube-ayrimi-denetim-2-aralik.md`): işletme geneli (şubesiz) kayıtlar şubenin ekranlarında şubeninmiş
gibi görünüyordu (Ödemeler, Faturalar, Tedarikçiler) ve hesabın görünüm tercihi seçicide görünmüyordu. Şube ayrımı 1 yeni
kaydın şubesini soruyor ([Yeni kaydın şubesi](#yeni-kaydın-şubesi-2-aralık-2026)); bu parça (2 + 3) okumayı düzeltir.

**Kural.** `ortak_gider` alanı **İşletme geneli kayıtlar** olur (anahtar aynı; önceki adı "İşletme geneli giderler"). Tek şube
seçiliyken, **Yalnız not** kipinde (**varsayılan**) işletme geneli hatırlatıcı/ödeme, fatura, harcama, sabit
gider, yatırım ve faturasız borç şubenin listesine, toplamına, sayısına ve zil, Bugün, Genel bakış kartlarına **girmez**; yerinde
tek satır not: "N işletme geneli kayıt · Tümü'de" (tutar ve ad yok). **Tutarla göster** bugünkü davranıştır (kendi satırında,
"İşletme geneli" rozetiyle; Gelir-gider'de "İşletme geneli payı (bilgi)"). "Tümü"de kip yok, hepsi listede. Şubenin kârı ve
Tümü'nün rakamı iki kipte aynıdır (işletme geneli zaten şubenin kârına girmiyordu; `tests/sube-ayrimi-ortak-db.test.ts`,
`tests/isletme-geneli-db.test.ts`). Kipi tek yerde okuyan işlev `sharedShownFor(kapsam)` (`src/server/branch-scope.ts`); saf
kural `sharedRecordsShown`, not metni `sharedRecordsNote` (`src/lib/branch-view.ts`). Tek şube açıkken kip anlamsız
(firmanın tamamı o şube): hepsi görünür. Müdürün kilidinde alan hep "Yalnız not".

| Ekran / okuma | Yalnız not'ta | Dosya |
|---|---|---|
| Ödemeler, Bugün, zil, Genel bakış, bağlantının `odemeler` aracı | Listede yalnız şubenin; hatırlatıcı listesinde de işletme geneli yok; not "N işletme geneli kayıt · Tümü'de" (Ödemeler sayfasında, Genel bakış'ın ve Bugün'ün "Yaklaşan ödemeler" kartında ve Bugün'ün Ödemeler satırında; kartta Tümü'ne bağlantı); zilde tek satır "N işletme geneli ödeme yaklaşıyor · Tümü'de" (ödeme kaçmasın diye): yalnız zamanı gelenleri sayar (vadesi uzak olanlar zili boşuna okunmamış göstermez; `sharedHiddenDue`), gecikmiş varsa "N işletme geneli ödeme, M gecikmiş · Tümü'de" kırmızı olur ve Ödemeler rozetine gecikmiş sayısını verir (`sharedHiddenOverdue`); bağlantıda `isletmeGeneliKayitSayisi` | `loadUpcoming` (`sharedHidden`), `scopeUpcoming`, `upcomingPlace` |
| Son ödenenler | Yalnız şubenin fatura ve hatırlatıcısı | `loadRecentPaid` |
| Faturalar (liste, toplamlar, dışa aktarımın Faturalar sekmesi), Gelir-gider, Paraşüt sayıları, Bugün'ün ve zilin fatura sayıları | İşletme geneli fatura yok; Faturalar'da not ve ekranın çipi | `loadModel` (`invoiceScopeWhere(kapsam, kip)`), `sharedInvoiceCount` |
| Tedarikçi bakiyeleri, ödeme talebi, `tedarikci_ozeti`, dışa aktarımın Cari sekmesi | Bakiyede, vadede, "Bu ay ödenen"de işletme geneli fatura yok; İşletme geneli satırı yalnız sayı (faturasız borç ve hesaptaki para dahil); cari hareketlerinde faturasız alım satırı yok | `loadSupplierLedger` (`sharedHidden`), `branchAccountOf`, `sharedCariHidden`, `loadCariExport` |
| Tedarikçinin sayfası (Hesap hareketleri, "faturası gelmeyen alım" şeridi, fatura adayları, pencereler) | İstemciye giden cari veride yalnız şubenin faturalarına bağlı kayıt: firmanın bütün faturaları (`allInvoices`), faturasız borç, fatura adayı, geç alım ve işletme geneli faturaya sayılan ödeme gitmez; ödeme yalnız şubenin faturasına sayılan kısmıyla (şubenin kasasından olan tam). Adresle doğrudan açılan (`keepAll`) tedarikçi de aynı | `hideSharedCariRecords` (`src/lib/cari/branch-account.ts`), `tedarikciler/[cari]/page.tsx` |
| Hammaddenin tedarikçilere göre fiyatı (hammadde penceresi) | İşletme geneli faturanın kalemi listede değil, "başka yerde" sayısında | `loadSupplierPrices` |
| Nakit planı | İşletme geneli satırı tutarsız ve adsız ("İşletme geneli ödemeler Tümü'de") | `loadAreaCashPlan`, `hideSharedFlow` |
| Stok değeri (FIFO havuzu) | İşletme geneli faturanın partisi havuzda yok | `loadPurchaseLots`, `queryPurchaseLots` |
| Komisyon | Katlı "İşletmenin raporu" yerine tek satır not | `komisyonlar/page.tsx` |
| Kapalı aya düşen kayıtlar (zil) | Yalnız şubenin fatura ve harcaması; "Tümü"de kararın verildiği kutunun hepsi, yabancı para birimli şubeninkiler dahil (sayıdır, para toplamı değil) | `heldCounts`, `loadHeldRecords`, `loadHeldBox` |
| Sabit giderler, yatırımlar, Aylık harcamalar, Gelir-gider | (parça 6'dan beri aynı) tutar ve kalem yok; yatırım yükleyicisi de | `loadInvestments` |
| Ödemeler › "Sabit giderlerden ekle" adayları | İşletme geneli kalem aday değil (seçime değil kipe bakar) | `loadFixedForReminders` |

### Şube ayrımı 3: kayıt defterleri, seçicinin işareti ve varsayılanlar (2 Aralık 2026)

**Şube ayrımı 3 (kayıt defterleri).** Şube seçiliyken **İşlem geçmişi**, **Son gönderimler**, zilin **kapalı gün / özel gün**
satırları ve **sayım uyarısı** yalnız şubenin kaydını gösterir; şubesiz kayıtlar (27 Kasım'dan önceki, firmaya giden e-postalar)
şubenin listesinde değil, Tümü'de ("N şubesiz kayıt · Tümü'de" notu İşlem geçmişi'nin altında). Sayım uyarısında şubesiz eski
kayıt yalnız ayrıntısı bu şubeyi söylüyorsa şubenin sayılır. **Tutarlılık bulguları** şubesiz: şube kipinde liste yok, "N bulgu ·
Tümü'de" notu (dışa aktarımın Bulgular bölümünde de). **Sabah e-postasının şube grubu** yalnız kendi şubesinin kalemini alır;
işletme geneli ve şubesi seçilmemiş kalem firmaya giden e-postadadır (`digestItemInGroup`); alıcıların hepsi tek tek şubelere
bağlıysa firmaya giden grup olmaz ve şubesiz kalem şube gruplarına gider (ödeme hiçbir e-postadan kaçmaz; `hasFirmDigestGroup`).
Dışa aktarımda bulgular yalnız Tutarlılık alanı şube kipindeyken sayıdır; firma kipinde sayfadaki gibi listelenir.

**Seçicinin altındaki işaret (S5).** Çipteki "Firma geneline geç" düğmesi tercihi hesaba kalıcı yazıyordu ve görünür izi yoktu.
Şube seçili, birden çok şube açık, hesap kilitsizken ve bir alan firma kipindeyse seçicinin altında (kenar çubuğu) ve telefonun
üst çubuğunda "3 ekran firma geneli · Hesabım" yazar; bağlantı Hesabım › Şube görünümü (`companyWideScreens`,
`companyWideMarkText`; ekran sayısı firma kipindeki alanların rolün açabildiği ekranları, ayrıntı sayfaları hariç, bir ekran bir
kez). "Tümü"de, tek şube açıkken, kilitli hesapta ve para ekranı olmayan rolde yok.

**Varsayılanlar.** Bütün alanlarda yönetici "Yalnız şube" (`VIEW_AREAS` varsayılanlarının hepsi `sube`);
tercihi yazılmış hesap değişmez. **Dışarıya satış**: kip rolden geldiği için yeni işletmede de aynı; L'Affogato'ya özel ad yok,
siteli ve sitesiz şubede aynı (şube görünümü siteyi okumaz).

**Bilinen sınırlar**: harcama kayıtları (`ds.expenseEntries`) "Yalnız not"ta da veri kümesine gelir (motor işletme geneli
bilgi satırı ve gün oranı için okur; ekranlar listelemez, tutarlar yazılmaz: parça 6); Tümü'nün işletme geneli bölümleri
değişmedi. Testler: `tests/sube-secili-yalniz-sube.test.ts` (saf kurallar), `tests/sube-ayrimi-ortak-db.test.ts` (gerçek
Postgres: "IZ-ORTAK" tohumu Marina'nın varsayılan kipinde hiçbir yükleyicide ve tedarikçinin sayfasının istemci verisinde yok, "Tutarla göster"de ve Tümü'de var, kâr aynı). Kaynak taraması (`tests/sube-ayrimi.test.ts` (e)): `invoiceScopeWhere` ve
`invoiceInScope` kip argümansız çağrılırsa, `branchWhereWithShared` kipe bağlanmadan kullanılırsa test düşer (bilinçli istisnalar izin listesinde).

### Doğrulama düzeltmeleri (27 Kasım 2026)

Altı parçadan sonra bağımsız bir doğrulama (`tests/sube-ayrimi-db.test.ts`) şube sütunu olan her tabloya Marina'nın ve
Tuzla'nın ayrı kaydını yazdı ("TZMARK" işaretli, tutarları 91.9xx) ve Marina seçiliyken yaklaşık 80 ekran yükleyicisini,
zili, panel asistanını, bağlantıyı (MCP), dışa aktarımı, muhasebe paketini ve sabah e-postasının önizlemesini okudu;
sonra Tuzla'nın satırlarını silip Marina'nın görünümünü yeniden okudu (fark varsa Tuzla'nın verisi Marina'nın ekranını
etkiliyor). Bulduğu sekiz sızıntı kapandı ("Tümü"de değişen bir şey yok):

| Yer | Şube seçiliyken (önce → şimdi) |
|---|---|
| **Faturalar** › pencerenin ve silme onayının cari bilgisi | Sayfanın istemciye giden verisinde bütün faturaların cari bağları (öbür şubenin faturasına sayılan ödeme: tedarikçi, gün, tutar) → yalnız listedeki faturaların (`loadInvoiceCariLinks`, `invoiceScopeWhere`) |
| **Sabah e-postası** (şubeye bağlı alıcılar) ve önizlemesi | Paraşüt bölümü bütün şubelerin yeni faturaları, kontrol bekleyen sayısı ve fiyat onaylarıyla → grubun şubelerinin ve işletme genelinin (şubesi seçilmemiş fatura her gruba, ödemelerin kuralı); fiyat onayı önerinin faturasının şubesiyle; grubun fatura haberi kendi bölümünden (`groupInvoiceSection`, src/server/notify/digest-template.ts). Firmaya giden e-posta değişmedi. Parça 5'teki "sabah e-postası firmanın" bu grubu kapsamıyordu |
| **Mutabakat** › POS hakediş, şube kipi (bölüm 28 Kasım 2026'da kaldırıldı) | "Fark" ve "Geciken … gelmedi" karoları firmanın toplamıydı (Tuzla'nın kart satışı Marina'nın farkına giriyordu) → karolar şubenin: beklenen net, bankaya gelen (firmanın, bilgi), geciken (şubenin "Gecikti" günleri ve o günlerdeki beklenen neti), ekstre bekleniyor. Fark yalnız firma kipinde; yükleyici şube kipinde firmanın toplamlarını hiç döndürmez |
| **Mutabakat** › ekstre yükleme penceresi (bölüm 28 Kasım 2026'da kaldırıldı) | Bütün tedarikçiler bütün şubelerin fatura sayısıyla → alanın kapsamıyla: şube kipinde şubenin ya da işletme genelinin faturası olan tedarikçiler ve o faturaların sayısı; pencere öbürlerinin firma geneli kipinde olduğunu yazar |
| **Maaşlar** › Vardiya / hesap seçicisi | Bütün hesaplar ve bütün şubelerin vardiyasındaki adlar → şubenin ve şubesiz hesaplar, şubenin vardiyasındaki adlar (`loadStaffLinkOptions`) |
| **Kullanıcılar & roller** | Bütün hesaplar → şubenin hesapları ve şubesiz hesaplar (yönetici, muhasebeci, şubesi seçilmemiş personel); "Öbür şubelerin N hesabı burada yok; Tümü'de hepsi." notu ve **Bütün hesaplar** bağlantısı (`loadUserRows`, src/server/data/users.ts). Hesabın yazımı seçimden bağımsız |
| **Site menüsü** › bekleyen yeni ürün önerileri | Bütün şubelerin önerisi önerenin adıyla → önerenin şubesine göre (`pendingNewProposalRows(db, kapsam)`, `proposerScopeWhere`'in kuralı) |
| **Reçete defteri** (personel ve müdür) › bekleyen yeni ürün adları | Bütün şubelerin önerisi: **müdürün kilidini de aşıyordu** (Marina'nın müdürü Tuzla personelinin önerisinin adını görüyordu) → önerenin şubesine göre, kilitli hesapta kendi şubesi |

Aynı ad + boy denetimi (Ürünler › Yeni ürün, Site menüsü › "Panelde aç ve bağla", personelin önerisi) menü ortak olduğu
için bütün şubelerin önerisine bakmaya devam eder (bütünlük); öbür şubenin önerisinde önereni yazılmaz: "“Fıstıklı Latte ·
Medium” için öbür şubede bekleyen yeni ürün önerisi var (Tümü'de görünür): …" (`pendingNewProposalRows(tx, kapsam,
"adsiz")`).

**Bilinen ve bilerek bırakılanlar** (doğrulama raporu; tasarımın firmanın bıraktığı):

- ~~**Nakit planı** şube kipinde: haftanın **İşletme geneli** satırı firmanın KDV'si, vergisi ve SGK'sı~~ Kapandı
  (sahibin kararı 27 Kasım 2026, [Vergi şubeye bölünmez](#vergi-şubeye-bölünmez-sahibin-kararı-27-kasım-2026)): şube
  kipinde vergi ve SGK yok; İşletme geneli satırı artık Tuzla'nın satışından ve personelinden etkilenmez (doğrulama
  testinin fark bakışında istisnası kalktı).
- ~~**Vergi** (`vergi.beyan`): bilerek firmanın; muhtasarın dökümü bütün şubelerin personelini adıyla yazar~~ Kapandı:
  Vergi bölümü 27 Kasım 2026'da kaldırıldı (dökümü de, dışa aktarımın Vergi sekmesi de yok).
- Sayı ipuçları ve ortak listeler: "öbür şubelerde N" sayıları, tahmini stoğun "N fatura başka şubede" sayısı, arama
  paletinin tedarikçi listesi (ortak kütük).
- Ekrana çıkmayan sunucu okumaları: `dataset.companyMonths`, `ds.pendingPriceHolds`, `loadFixedForReminders().all`.

Testler: `tests/sube-ayrimi-db.test.ts` (doğrulamanın kendisi; bugün `todo` yok), `tests/sube-ayrimi-dogrulama.test.ts`
(saf kurallar ve kaynağın biçimi). Kapsamsız okuma 89 → 88 (Maaşlar'ın vardiya adları).

### Vergi şubeye bölünmez (sahibin kararı, 27 Kasım 2026)

> **Sonra (aynı gün):** sahip Vergi bölümünün tümden kaldırılmasına karar verdi (vergiyi muhasebeci yürütüyor;
> [arsiv/VERGI.md](arsiv/VERGI.md)). Aşağıda Vergi'nin ekranları, KDV kartı, `#kdv` notu ve dışa aktarımın Vergi
> sekmesiyle ilgili satırlar tarihçedir; geçerli olan: ürün ve fatura KDV'si şubede doğru kalır, Ödemeler'deki vergi ve
> SGK hatırlatıcıları ve SGK tahmini şubenin nakit akışına girmez, nakit planı vergi tahmini yapmaz (14 Aralık 2026'dan
> beri vergi tahmini yalnız firma geneli Vergi ekranında, [VERGI.md](VERGI.md)).

Sahibin kararı: "Vergi ile ilgili olan kısımları tamamen çıkar, o bölüm olmadan ilerleyelim; hem sistemi bölmez, yanlış
hesaplama riskini de azaltmış oluruz." Aynı gün açıklaması: "KDV olayları site genelinde kalsın ama ben sana gelir vergisi
matrah vs o kısımdan bahsettim, sidebar değil; ürün KDV'si falan hesaplansın, nasıl doğruysa öyle olsun." Vergi firmanın
tek vergi numarasıyla beyan edilir; şubeye bölünmüş bir beyan rakamı (şubenin KDV farkı, SGK'sı, matraha katkısı)
beyanla karıştırılabilir. İki ayrı şey:

- **Firma geneli, hiçbir kipte şubeye bölünmez ve süzülmez**: gelir ve kurumlar vergisi matrahı, vergi kârı, geçici vergi,
  beyanlar (KDV beyanı, 2 No.lu KDV, muhtasar), vergi takvimi, devreden KDV, KDV ödemesi tahmini (Nakit planının KDV
  kartı ve Ödendi kayıtları), nakit planındaki vergi ve SGK ödemeleri, eksik belgeler, demirbaş ve amortisman, dışa
  aktarımın Vergi sekmesi. Soldaki menüde **Vergi** yerinde dururdu; aynı gün sonra bölüm tümden kaldırıldı.
- **Şubenin kendi kayıtlarının KDV'si, şube seçiliyken Tümü'deki gibi doğru**: ürünün KDV oranı ve KDV dahil / hariç
  fiyatı (Ürünler, ürün kartı; şubenin fiyatıyla net = fiyat ÷ (1 + KDV), `economicsAtPrice`), satışların KDV'si (net
  ciro: kafe ve hizmet oranı, AsilPOS gününün kendi KDV dökümü), şubenin faturalarının KDV sütunları ve toplamları
  (Faturalar, Tedarikçiler), kasa raporunun yazarkasa Z'si ve KDV dökümü, KDV'yi düşen maliyet hesapları (net alış, mal
  maliyeti), nakit planında faturanın KDV dahil ödenecek tutarı ve sabit giderin faturadaki KDV'si (tevkifatlı faturada
  tedarikçiye ödenen kısım). Dışa aktarımın şube dosyasında ve şubenin muhasebe paketinde de bu rakamlar durur; şubenin
  KDV toplamı beyan rakamıyla karışmasın diye altında kısa not: dışa aktarımda **"KDV beyanı firma geneli: beyan için
  Tümü dosyası"**, pakette **"KDV beyanı firma geneli: beyan için bütün şubelerin paketi"**.

### Vergi şubeye bölünmez: ekran ekran (önce → şimdi)

Şube ayrımında beyana giden rakamın şube kırılımı yok:

| Yer | Şube seçiliyken (önce → şimdi) |
|---|---|
| **Vergi** (Özet, Vergi kârı, Demirbaş) | Vergi alanı (`vergi`) ve çipi, Özet'in "Şubenin payı (bilgi)" kartı, Vergi kârı'nın "matraha katkı (bilgi)" kartı, Eksik belgeler'in ve Demirbaş'ın şubeye süzülmesi → kalktı (`src/lib/tax/branch-share.ts` silindi). Üç sekme her kipte firmanın; şube seçiliyken başlığın altında "Marina seçili: bu ekran firma geneli" notu (`CompanyWideNotice screen="vergi"`) |
| **Hesabım › Şube görünümü** | Vergi satırı kalktı; muhasebecinin kartında yalnız İşletme geneli giderler. "Her zaman firma geneli" listesinde: "Vergi ve SGK: Vergi'nin bütün sekmeleri, nakit planındaki vergi ve SGK ödemeleri, dışa aktarımın Vergi sekmesi" (gerekçe: "Vergi beyanı firmanın tek vergi numarasıyla; şubeye bölünmez."). Eski sürümün yazdığı `vergi` tercihi okunmaz (`parseBranchView` bilinmeyen anahtarı düşürür), yazılamaz |
| **Nakit planı** (şube kipi), Genel bakış'ın kartı, bağlantının `odemeler` aracı | İşletme geneli satırında KDV, vergi, damga, SGK → yok. Şubenin akışında vergi ve SGK hatırlatıcısı (Ödemeler'deki "Vergi / SGK" türü ya da başlığı: KDV, KDV-2, muhtasar, kira stopajı, geçici ve kurumlar vergisi, damga, ÇTV, SGK; `isTaxPlanReminder`) → yok; şubesiz olanları da İşletme geneli satırına girmez. KDV tahmini kartı, "Tahmine katılanlar"ın KDV, vergi ve SGK satırları ve "Nasıl hesaplandı"nın KDV, SGK ve vergi notları → yok, yerinde tek not: **"Vergi ve SGK ödemeleri firma geneli: Tümü'de görünür."** (`FIRM_TAX_NOTE`, `branchPlanWithoutTax`). KDV kartının yerinde kısa not (`#kdv` çapası; Vergi takviminin, Yardım'ın ve asistanın bağlantısı buraya iner): "KDV tahmini, devreden KDV ve Ödendi kayıtları firma geneli · Tümü'de ya da Firma geneli görünümde", "Firma geneline geç" düğmesiyle (`BRANCH_VAT_NOTE`). Stopajlı sabit gider şubenin akışında net (stopaj muhtasarla firmanın); bordronun neti Vergi › Kurallar'daki ayarlarla. Tümü ve firma kipi değişmedi |
| **Dışa aktarım** (şube dosyası) | Vergi sekmesinin "6. Marina · Şubenin payı (bilgi)" bölümü → yok; sekme Tümü dosyasınınkiyle aynı, yalnız "Firma geneli · beyan" satırı. Kapağın Kapsam satırı: "Vergi firma geneli: vergi beyanı firmanın tek vergi numarasıyla, şubeye bölünmez." Faturalar sekmesi değişmedi: KDV, Tevkifat (KDV-2) ve Tedarikçiye ödenen KDV sütunları ve TOPLAM'ı dosyanın faturalarından; TOPLAM'ın altında yalnız not: "KDV beyanı firma geneli: beyan için Tümü dosyası" (`BRANCH_INVOICE_VAT_NOTE`) |
| **Muhasebe paketi** (şubenin paketi) | Değişmedi: KDV sütunları, Özet'in KDV satırları (faturaların KDV'si, yazarkasa KDV'si oran oran) ve Z KDV dökümü şubenin kendi faturalarından ve Z'lerinden. Özet'in, Faturalar'ın TOPLAM'ının ve Z KDV dökümünün oran oran toplamının altında not: "KDV beyanı firma geneli: beyan için bütün şubelerin paketi" (`BRANCH_PACKAGE_VAT_NOTE`). Bütün şubelerin paketi ve aylık e-posta notsuz |

Ödemeler listesi değişmedi: şube kipinde şubenin ve işletme genelinin hatırlatıcıları (vergi ve SGK hatırlatıcısı da)
tutarı bölünmeden görünür; bölünen bir rakam değil. Kayıt: `alan.vergi` kalktı, Vergi'nin okumaları `vergi.beyan`
(yalnız firma; Vergi bölümüyle o da kalktı). Testler: `tests/sube-gorunumu.test.ts`, `tests/sube-gorunumu-db.test.ts` (alan yok, eski tercih düşer,
yazım reddedilir), `tests/sube-ayrimi-alanlar.test.ts` ve `tests/sube-ayrimi-alanlar-db.test.ts` (nakit planının şube
kipi), `tests/sube-ayrimi-alanlar-5.test.ts` ve `-5-db` (Vergi'nin okuması Marina seçiliyken de Tümü'yle aynı),
`tests/sube-ayrimi-alanlar-6.test.ts` (dışa aktarımın Vergi sekmesi; şube dosyasının Faturalar TOPLAM'ı Tümü'yle aynı,
altında not), `tests/muhasebe-paketi.test.ts` (şubenin paketi bütün şubelerinkiyle rakam rakam aynı, yalnız not satırları),
`tests/sube-ayrimi-alanlar-6-db.test.ts` (şubenin paketinin Z KDV dökümü yalnız kendi Z'sinden),
`tests/sube-ayrimi-db.test.ts` › 5 (iki şubeli doğrulama: Vergi ve dışa aktarımın Vergi sekmesi Tümü'yle aynı; nakit
planının şube kipinde vergi ve SGK hatırlatıcısı yok, bağlantının cevabı notu taşır; bordronun neti Kurallar'daki
ayarlarla) ve › 6 (ürün ve fatura KDV'si: Marina seçiliyken faturaların KDV'si, ürünün KDV dahil ve hariç fiyatı, kasa
raporlarının ve paketin Z KDV dökümü, dışa aktarımın Faturalar KDV'si ve TOPLAM'ı Tümü'nün aynı satırlarıyla birebir;
tohumda iki şubenin yazarkasa KDV dökümü de var).

### Sıra

| Parça | Ne | Durum |
|---|---|---|
| 1 | Altyapı: ayar, migration 0100, `areaScope`, eylem, çip, Hesabım kartı, kayıt ve tarama | Kuruldu (27 Kasım 2026) |
| 2 | Ayarsız sızıntılar: Bugün ve zil sayıları, onaylar, kişi seçicileri, Paraşüt, asistan, kayıp önleme | Kuruldu (27 Kasım 2026) |
| 3 | Şube sütunu olmayan tablolar: `checklist_runs`, `activity_log`, `notification_log`, `investments` (migration 0101) | Kuruldu (27 Kasım 2026) |
| 4 | Alanlar: Ödemeler, Nakit planı, Tedarikçiler, Komisyon | Kuruldu (27 Kasım 2026) |
| 5 | Alanlar: Tutarlılık, Mutabakat, Stok değeri (Vergi sonradan çıktı, Mutabakat bölümüyle 28 Kasım 2026'da); seçimle: tahmini stoğun faturaları, öneriler, tedarikçi fiyatları, su dökümü, ürünün şube fiyatı | Kuruldu (27 Kasım 2026) |
| 6 | Şubeleri yan yana, İşletme geneli giderler, dışa aktarım, muhasebe paketi, e-posta önizlemeleri, Siparişler'in rozeti, kapanış | Kuruldu (27 Kasım 2026) |
| Şube ayrımı 2 ve 3 | İşletme geneli kayıtlar şube seçiliyken yalnız not (Ödemeler, Faturalar, Tedarikçiler, Nakit planı, stok değeri, komisyon, kapalı dönem, dışa aktarım); varsayılanların hepsi yalnız şube; kayıt defterleri ve Tutarlılık bulguları şube kipinde yalnız şubenin; sabah e-postasının şube grubu; seçicinin altında firma geneli işareti | Kuruldu (2 Aralık 2026) |
| Doğrulama | Bağımsız doğrulamanın sekiz sızıntısı: Faturalar'ın cari bağları, sabah e-postasının Paraşüt bölümü, Mutabakat POS'un şube karoları ve yükleme penceresi, Maaşlar'ın seçicisi, Kullanıcılar & roller, Site menüsü ve Reçete defterinin önerileri | Kapandı (27 Kasım 2026) |
| Vergi bölümü kaldırıldı | Sahibin kararı (vergiyi muhasebeci yürütüyor): Vergi'nin ekranları, vergi modülü, nakit planının vergi ve KDV tahmini, KDV kartı ve şube kipindeki `#kdv` notu, dışa aktarımın Vergi sekmesi, `vergi.beyan` kaydı ve "bu ekran firma geneli" notu kalktı; tablolar ve kayıtlar yerinde ([arsiv/VERGI.md](arsiv/VERGI.md)) | Kuruldu (27 Kasım 2026) |
| Mutabakat bölümü kaldırıldı | Sahibin isteği: Mutabakat'ın ekranı, eylemleri, saf modülü (şube ayrımı ve POS'un şube kipi dahil), `mutabakat` alanı, `alan.mutabakat` kaydı ve "Her zaman firma geneli"nin ekstre satırı kalktı; tablolar, ayar ve KVKK saklama süresi yerinde ([arsiv/MUTABAKAT.md](arsiv/MUTABAKAT.md)) | Kuruldu (28 Kasım 2026) |
| Vergi kararı | Vergi şubeye bölünmez: Vergi alanı ve şubenin payı kalktı, nakit planının şube kipinde vergi ve SGK yok (KDV kartının yerinde `#kdv` notu), dışa aktarımın Vergi sekmesi şube dosyasında da firmanın. Sahibin açıklamasıyla: ürün ve fatura KDV'si şubede doğru kalır (dışa aktarımın Faturalar KDV'si, şubenin paketinin KDV sütunları ve Z KDV dökümü geri geldi, yanlarında "KDV beyanı firma geneli" notu) | Kuruldu (27 Kasım 2026) |

Kalan bilinen sınırlar (şube ayrımının dışında, sebebiyle): cari kayıtların şubesi yok (`supplier_entries.branch_id`:
Gelir-gider'in "Faturası beklenen alımlar" satırı şube kipinde çizilmez, faturasız borç İşletme geneli); Tutarlılık
bulgularının şubesi yok; site siparişi, masa çağrısı ve Tükendi şubesiz (sözleşme); tahmini stok ve Kaçak raporu şube başına (3 Aralık 2026'dan beri; eskiden yalnız Marina'nın).

## Sırada ne var

Dalga 1 kütüğü ve ekranı, dalga 2 şube sütununu, seçiciyi ve para yolunun süzülmesini, dalga 3 kalan okumaların
süzülmesini ve şube görünümünde maliyeti kurdu. Şube başına eski kasa anahtarı ve föyün şube şube ayrılması kuruldu
([MODPOS-API.md › Şubeler](arsiv/MODPOS-API.md#1a-şubeler-16-kasım-2026)). Şube sekmeleri, karşılaştırma kartı ve şubeye
özel fiyat `docs/planlar/sube.md`'de.

**Şube kapsamı ve şube başına ayarlar (24–25 Kasım 2026): bilerek sonraya kalanlar** (gerekçeleriyle):

- **Şube başına ayar grupları**: `kasa.rapor`, `kasa.calisan`, `parasut`, `komisyon`, `pos.lafpos`, `modpos`,
  `isletme.takvim`, `kasa.cihaz`, `kasa.kor`, `vardiya.hazir` (hazır vardiya saatleri, 26 Kasım 2026) ve `stok.defter` (faturayla stok girişi, 2 Aralık 2026) kuruldu
  (yukarıda). Kalanlar: **uyarı sesi saatleri** (tarayıcıda ve `public/sw.js`'te
  sabit, 09:00–01:00: alt sınır 25 Kasım'da en erken açılışa çekildi, denetim bulguları 45 ve 99,
  [HATIRLATICILAR.md](HATIRLATICILAR.md#uyarı-seslerinin-sınırı-23-kasım-2026); şube başına olması Çalışma takvimine
  açılış ve kapanış saatini eklemeyi ve bildirim işçisine şubenin saatini taşımayı ister), **kontrol listesi hatırlatma saatleri**
  (e-posta işi tek dilim takvimiyle çalışır), **"yalnız bu bilgisayar" varsayılanı** (`ONLY_COMPUTER_BRANCHES`; "aynı" Marina'nın varsayılanını
  değiştirirdi, ayrı alan ister), komisyon takibinin başladığı gün (`komisyon.since`; hakediş işletmenin, bilerek ortak).
  Ekran "Şimdilik bütün şubelerde ortak" kartında adıyla yazar. Komisyonun şube başına süresi işletmenin hakedişine
  "en kısası" kuralıyla girer; hakedişi şube payına bölmek faturanın şubesi bilinince.
- **Çok şubeli AsilPOS kuruldu** (27 Kasım 2026, [ASILPOS.md › Şubeler](ASILPOS.md#şubeler-çok-şube-27-kasım-2026)): her
  şubenin kendi kasası, geçiş günü, anahtarı, gün sonu otomasyonu ve durumu; Ayarlar'daki AsilPOS kartı seçili şubenin
  bölümünü, "Tümü"de her kasanın bölümünü gösterir. Kalanlar: **kasa kaynağı değişince** eski şubenin kayıtlı AsilPOS günleri
  yerinde kalır (taşınmaz, sayılmaz), kasayı başka şubeye taşımak yeni kurulum kodu ister (anahtar şubeyi tanıtır).
  "Tümü"de iki kasanın son günleri farklıysa süren ayın satış dönemi en geç gelen günle biter (eski kasa listelerinin
  ortak dönemi gibi en kısasıyla kesilmez). **Şube kapsamı D** ("şube seçiliyken her ekranda yalnız o şubenin bilgisi")
  altı parçada kuruldu (27 Kasım 2026): [Şube ayrımı](#şube-ayrımı-27-kasım-2026); kalan sınırları [Sıra](#sıra)'da.
- **`checklist_runs.branch_id`** (ortak kontrol listesinin şube başına koşusu) kuruldu (27 Kasım 2026, şube ayrımı parça
  3): bütün şubelerin listesini her şube kendi kaydına doldurur; kapalı gün kanıtında kaydın şubesi sayılır
  ([Şube sütunu gelen tablolar](#şube-sütunu-gelen-tablolar-parça-3)).
- **Faturanın şubesi** kuruldu (25 Kasım 2026, aşağıda): şubenin faturası Gelir-gider'de şubenin harcama hücresinde.
  Mal maliyeti tek şubede yine reçeteden (mal faturası bilgi satırında); faturayı şubenin mal maliyetine katmak sayım ve
  devrin şube başına olmasını ister.
- **Tükendi** sitenin sözleşmesinde şubesiz: şubeye kilitli personelin Tükendi'si bütün şubelerde kapanır. Bu, "kilitli
  hesap başka şubeye yazamaz" kuralının bilinen istisnasıdır; pencere önce onay ister, işlem geçmişi yeri
  ("laffogato.net, uygulama ve QR menü") yazar. Site şube başına durum tutunca kapanır.

**Sahibe söylenecek davranış değişiklikleri**: ikiden fazla kasa açıkken şubesiz personelin izi kapalı günde kırmızı
değil uyarı sayılır; kasa, sayım, Satışlar'ın ay bilgisi ve Vardiya "Tümü"de formu açmadan şubeyi sorar; bir şube ayrı Paraşüt
hesabına geçince kalan hesabın (Tuzla) yeni faturaları da `branch_id='tuzla'` alır (hesabı yalnız o kullanıyor);
gün sonu e-postası yalnız Rapor alıcılarına gider, liste boş ya da kapalıysa o şubeye açık bildirim adreslerine.
