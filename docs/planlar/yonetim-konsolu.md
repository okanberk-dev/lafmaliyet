# Tasarım: Yönetim konsolu (yonetim.laffogato.net)

Sahibin isteği (28 Kasım 2026): "Yeni şube ekleme gibi kısımlar için bir alt alan adı aç, yonetim.laffogato.net; oradan
yönetilsin, ladmin'i hiç karıştırmayalım. Lisans tarzı işler de oradan dönsün. info@nextgenlab.com.tr yönetici de
oluşturabilsin. Öbür sistemde olmaması, burada olması gerekenleri ayarla. Kurguyu dikkatli yap, tekrar incele, görevlere
ayır."

Bu belge ikinci sürümdür: ilk sürüm iki bağımsız incelemeyle koda karşı sınandı (28 Kasım; raporlar Mac'te
`~/Downloads/lafmaliyet-ekler/konsol-inceleme/`). Değişenler "İncelemenin değiştirdikleri"nde.

## Karar

Üçüncü bir sistem kurulmaz. Yönetim konsolu, panelin (bu depo) aynı veritabanı üstünde ayrı bir kapısıdır: ayrı alan
adı, ayrı oturum, ayrı sade kabuk, yalnız asıl yönetici. Şubeler ve kasa anahtarları yerinde kalır (kasa gün sonunu o
anahtarla gönderir); canlıdaki Marina'da hiçbir şey değişmez. Lisans, dükkân listesi ve güncelleme gönderme AsilPOS
Merkez'de kalır (kasa deposu, `/merkez`; ayrı üyelik); konsol oraya bağlantı verir. Arayüzdeki ad: **Yönetim konsolu**
(panelin kendi adında ve kasada da "Yönetim" geçtiği için tek başına "Yönetim" denmez).

## Kim girer, oturum nasıl ayrılır

- Yalnız asıl yönetici (`docs/ROLLER.md` › Asıl yönetici). Canlı veri kopyasında (26 Kasım) hesap var, yönetici ve
  etkin; toplam iki yönetici var; sahip 28 Kasım'da giriş yapabildiğini doğruladı.
- **Konsolun kendi oturumu vardır:** ayrı çerez ve ayrı belirteç türü. Panel oturumu konsolu, konsol oturumu paneli
  açmaz (çerez zaten alan adına bağlıdır; belirteç türü de ayrılır ki biri öbürünün yerine sunulamasın).
- **Konsolun kendi giriş eylemi vardır.** Asıl yöneticinin adresi dışındaki her e-posta, parolaya bakılmadan, kayıtlı
  olmayan e-posta gibi yanıtlanır: aynı süre, aynı söz ("E-posta ya da parola hatalı"), o hesabın kilit sayacına
  dokunulmaz, oturum açılmaz, e-posta gitmez. "Bu adres yalnız asıl yöneticinin" sayfada sabit metindir.
- Her konsol sayfası ve konsoldan çağrılan her eylem `requireYonetim` ister (hesap etkin, oturum sürümü aynı, yönetici,
  asıl yönetici). Reddedilen oturumun çerezi silinir (yönlendirme döngüsü olmasın: ör. `LADMIN_ANA_ADMIN` değişince).
- Giriş korumaları panelinkiyle aynı (hesap kilidi, IP sınırı, iki adımlı doğrulama, yeni cihaz e-postası). Bilinen
  cihaz çerezi alan adına bağlı olduğu için konsola ilk girişte "yeni cihaz" e-postası gider; giriş sayfası bunu söyler.
- Parola sıfırlama, davet ve kurulum bağlantıları her zaman panelin adresini (`APP_URL`) taşır; konsol bağlantıyı isteğin
  geldiği adresten kurmaz (kasa kurulum bağlantısı konsolu göstermesin).

## Ne nerede

| İş | Konsoldan sonra |
|---|---|
| Kasaların, şubelerin ve yönetici hesaplarının özeti; eksiklerin listesi; sihirbazlar | Konsol › Genel durum (10 Aralık 2026) |
| Şube açma, kapatma, yeniden açma, silme; şubenin türü ve kasa programı | Konsol › Şubeler ve kasalar |
| AsilPOS'a geçiş günü; kasa anahtarını döndürme ve silme, eski anahtarı silme | Konsol › Şubeler ve kasalar |
| "Bilgisayara kur", ilk personel (patron, müdür, barista PIN'i), "Kasayı serbest bırak", kasa durumu | Konsol › Şubeler ve kasalar |
| Yönetici hesapları: açma, yöneticilik verme ve alma, kapatma, silme, iki adımlıyı sıfırlama, kilit açma, oturum kapatma, giriş bağlantısı | Konsol › Yöneticiler |
| Lisans, dükkânlar, güncelleme gönderme | Konsol › Lisans ve güncelleme (Merkez'e bağlantı ve açıklama) |
| Şubenin adı, sırası, POS oranı, özellikleri, e-postası | ladmin › Şubeler (değişmez) |
| Müdür, muhasebeci ve personel hesapları | ladmin › Kullanıcılar (değişmez) |
| Yedek indirme, işlem geçmişi, ModPOS ve Paraşüt ayarları, e-posta, hata kaydı, AsilPOS gün sonunu silme | ladmin (değişmez) |
| Herkesin kendi hesabı (parola, e-posta, iki adımlı, oturumlar) | ladmin › Hesabım (değişmez) |

ladmin'de taşınan düğmelerin yerinde salt okunur durum ve tek cümle kalır: "Bu iş Yönetim konsolunda yapılır". Menüden
ve komut paletinden "Şube ekleme" kalkar; `/panel/sube-ekleme` konsola yönlenir. Kullanıcılar'da yönetici satırları
herkese salt okunurdur.

## Yeni kural: yönetici hesapları

Bir yönetici hesabına dokunan iş (önceki ya da sonraki rol yöneticiyse: hesap açma, rol, erişim, e-posta ve parola
değişikliği, silme, iki adımlıyı sıfırlama, kilit açma, oturum kapatma, giriş bağlantısı) yalnız asıl yöneticinindir ve
konsolda yapılır. Öteki yöneticiler müdür, muhasebeci ve personel hesaplarını bugünkü gibi yönetir, başka yöneticinin
yalnız adını değiştirebilir, kendi hesaplarını Hesabım'dan yönetir. Son yönetici kuralı aynen kalır. Ret, parola
sorusundan önce gelir. "Asıl yönetici hesabı yoksa bir yönetici açabilir" istisnası kapanır (hesap var).

**Kurtarma (asıl yönetici kilitlenirse):** hesap kilidi 15 dakikada kendiliğinden kalkar; parola "Parolamı unuttum" ile
e-postadan sıfırlanır; iki adımlı açıksa sekiz kurtarma kodu vardır. Hepsi kaybolursa yalnız yazılımcının çalıştırdığı
`scripts/asil-yonetici-kurtar.ts` iki adımlıyı sıfırlar, oturumları kapatır ve işlem geçmişine yazar (adımlar
`docs/DEPLOY.md`'de). Konsol kalan kurtarma kodu sayısını gösterir.

## Teknik çerçeve

- Aynı Next.js uygulaması ve Vercel projesi. Ortam: `YONETIM_URL` (varsayılan `https://yonetim.laffogato.net`). Adres
  türü ve izin listesi tek saf dosyada (`src/lib/yonetim-host.ts`), testli.
- **Panel adresinde hiçbir şey değişmez:** proxy'nin bugünkü kapsamı aynen kalır (kasanın çağırdığı `/api/pos/gun`,
  `/api/asilpos/*`, `/api/panel/pos/*` ve zamanlanmış işler proxy'ye girmez; bunu sabitleyen testler yeşil kalır).
  Konsol kuralları yalnız konsol alan adına bağlı eşleşmelerle (`has: host`) eklenir.
- **Konsol adresinde yalnız izin listesi açılır:** `/yonetim/*`, konsol girişi ve iki adımlı adımı, çıkış, `/_next/*`,
  simgeler, `robots.txt`, CSP raporu ve hata bildirimi. Kök adres `/yonetim`'e gider. `/panel/*` konsola yönlenir.
  `/api/*`, kasa kurucusunun indirme yolları (yeni ve eski adlı), `/davet`, `/baglan`, `/menu`, OAuth ve manifest 404 döner; `/api/*` gövdesi
  `{error:"yanlis_adres"}` (kasa yanlışlıkla konsol adresine ayarlanırsa anlaşılır hata alsın).
- Yerelde ve önizlemede (konsol adresi yokken) `/yonetim` doğrudan açılır; yerel deneme adresi `yonetim.localhost`.
- Konsol kabuğu panelin kabuğunu miras almaz (kenar çubuğu, zil, arama, asistan yok): başlık, üç sekme, çıkış,
  "ladmin'e git" ve "Hesabım (ladmin)" bağlantıları. Ayrı Hesabım yok.
- `updateBranch`'te açık / kapalı durumu, kasa programı ve tür isteğe bağlı olur (verilmezse eskisi kalır); ladmin'in
  düzenleme penceresi bunları yalnız pencerede değiştiyse gönderir (konsolda kapatılan şubeyi ladmin'deki ad düzenlemesi
  yeniden açmasın). **Yapıldı (28 Kasım 2026, dal `konsol-sube-islemleri`)**: ad ve açılış günü de isteğe bağlı oldu
  (konsol göndermez); `updateBranch` konsol oturumunu da kabul eder.
- Kasaya giden metinler adres yazmaz: "değiştirmek için Yönetim konsolu". **Yapıldı (aynı dal).** Kasa, panel adresi
  olarak konsol adresini kabul etmez (kasa #200).
- Göç yok.

## Görevler (her biri ayrı PR; her PR tek başına canlıya çıkabilir ve ladmin'i bozmaz)

Önkoşul: P-B2 (dal `kasa-acilis-uclari`) main'de. O PR giriş korumalarını ortak modüle çıkarıyor ve Şube ekleme
sayfasına ilk personeli ve "Kasayı serbest bırak"ı ekliyor.

1. **K-A: konsol oturumu, alan adı kuralı, kabuk ve Şubeler ve kasalar.** `yonetim-host.ts`, konsol belirteci ve çerezi,
   `requireYonetim`, konsol giriş eylemi ve sayfası (iki adımlı dahil), alan adı kuralları, kabuk; Şubeler ve kasalar
   sekmesi (Şube ekleme'nin P-B2'li hâli burada da çalışır; kapatma / açma / silme, tür ve kasa programı, geçiş günü,
   kasa anahtarı); Lisans ve güncelleme sekmesi (Merkez bağlantısı, açıklama, kasa durumu özeti). **ladmin değişmez**:
   bu aşamada asıl yönetici işleri iki yerden de yapılabilir. Testler: adres ve izin matrisi; konsolda `/api/pos/gun`
   404, panelde proxy'ye girmediği; iki oturum türünün birbirini reddi; asıl yönetici dışındaki e-postada aynı yanıt ve
   kilit sayacının değişmediği; `LADMIN_ANA_ADMIN` değişince döngü olmadığı; Marina'nın anahtarının değişmediği.
   **Durum (28 Kasım 2026):** ilk yarısı yapıldı (dal `yonetim-konsolu-oturum`): `yonetim-host.ts`, konsol belirteci ve
   çerezi, `requireYonetim`, konsol girişi (iki adımlı dahil), alan adı kuralı (proxy, yalnız konsolun alan adına bağlı
   eşleşmelerle), kabuk, Şubeler ve kasalar (Şube ekleme'nin ortak bileşeni) ve Lisans ve güncelleme. Kalan ikinci yarı:
   kapatma / açma / silme, tür ve kasa programı, geçiş günü ve kasa anahtarı düğmelerinin konsola taşınması. Testler
   `tests/yonetim-host.test.ts` ve `tests/yonetim-konsolu-db.test.ts` (`YONETIM_KONSOLU_TEST_DATABASE_URL`).
   **İkinci yarı (28 Kasım 2026, dal `konsol-sube-islemleri`):** Şubeler ve kasalar'da her şube satırından (ve "Online
   kanallar" listesinden) **Şube işlemleri** sayfası (`/yonetim/sube/[id]`): kapatma ve yeniden açma, tür ve kasa
   programı, AsilPOS'a geçiş günü, kasa anahtarını döndürme ve silme, eski anahtarı silme, şubeyi silme. Var olan
   eylemler (`updateBranch`, `saveAsilposSwitchDay`, `saveAsilposSecret`, `deleteBranch`), aynı kurallar ve onaylar;
   kasa anahtarının parola onayı konsol oturumuyla. Kasa anahtarı kartı ve geçiş günü formu ladmin'in klasöründen
   `src/components/sube-islemleri/`'ye taşındı, iki yerden çağrılır. Canlı şubede (son 7 günde gün sonu) belirgin
   uyarı. `updateBranch`'in alanları isteğe bağlı, ladmin'in penceresi yalnız değişeni gönderir; kasaya giden metinler
   "Yönetim konsolu" der. ladmin'in görünümü değişmedi. Test: `tests/konsol-sube-db.test.ts`
   (`KONSOL_SUBE_TEST_DATABASE_URL`). K-A bununla bitti.
2. **Canlı adım:** K-A canlıya çıkar, sonra alan adı Vercel projesine eklenir (önce kod, sonra alan adı: tersi olursa
   konsol adresi tam paneli sunardı). Konsolda giriş, yanlış hesap, iki adımlı, çıkış, üç sekme ve `/api/pos/gun` 404
   denenir; Marina'nın bağlantı sorgusu 200 kalır.
3. **K-B: yönetici hesapları kuralı ve Yöneticiler sekmesi.** Kullanıcı eylemlerine yönetici rolü denetimi (ret parola
   sorusundan önce); konsolda küçük bir yönetici listesi (aç, yöneticilik ver / al, kapat, sil, iki adımlıyı sıfırla,
   kilit aç, oturumları kapat, giriş bağlantısı); ladmin'de yönetici satırları salt okunur ve "Yönetici" rolü seçeneği
   kapalı; kurtarma betiği ve `docs/DEPLOY.md`; kalan kurtarma kodu sayısı. Kırılacağı bilinen testler düzeltilir
   (`hesap-yetki-db`, `bildirim-alicilari-db`).
   **Yapıldı (28 Kasım 2026, dal `yonetici-hesaplari`):** kural sekiz kullanıcı eyleminde (`createUser`, `saveUser`,
   `setUserActive`, `deleteUser`, `resetUserTwoFactor`, `unlockUser`, `signOutUserEverywhere`, `createAccessLink`):
   önceki ya da sonraki rol yöneticiyse `requireAnaAdmin(yonetici…)`, hedef okunduktan hemen sonra, parola sorusundan
   önce; yalnız ad değişikliği serbest. Eylemler konsol oturumunu da kabul eder (konsoldan gelen kendi ad değişikliği
   panel oturumu açmaz); `emailAccess` de. "Adres boşsa" istisnası kapandı (`asilAdresRet`). Konsol › Yöneticiler
   (`/yonetim/yoneticiler`; üçüncü sekme): liste, Yönetici ekle, Yöneticilik ver (e-postayla), İşlemler penceresi
   (yöneticiliği al, pasif / aktif, sil, iki adımlı, kilit, oturumlar, giriş bağlantısı), üstte asıl yöneticinin iki
   adımlı durumu ve kalan kurtarma kodu. ladmin › Kullanıcılar'da yönetici satırları herkese salt okunur ve Yönetici
   rolü kapalı. `scripts/asil-yonetici-kurtar.ts` (varsayılan kuru çalışma, `--uygula` ile yazar) ve
   [DEPLOY.md › Asıl yönetici kilitlenirse](../DEPLOY.md#asıl-yönetici-kilitlenirse). Testler
   `tests/yonetici-hesaplari-db.test.ts`, `tests/asil-yonetici-kurtar-db.test.ts`; `hesap-yetki-db`,
   `bildirim-alicilari-db`, `personel-baglanti-db`, `asil-yonetici-db`, `roller` bilerek güncellendi. K-B bununla bitti.
4. **K-C: ladmin'den ayırma.** Asıl yönetici eylemleri yalnız konsol oturumunu kabul eder (`requireYonetim`); ladmin'de
   düğmeler yerine salt okunur durum ve not; menü, komut paleti, yardım, asistan kılavuzu, belgeler; `/panel/sube-ekleme`
   yönlendirmesi. (`updateBranch` alanlarının isteğe bağlı olması ve kasaya giden metinler K-A'nın ikinci yarısında
   yapıldı.) Konsol canlıda denenmeden bu PR birleşmez.
   **Yapıldı (28 Kasım 2026, dal `ladminden-ayirma`; sahip konsola kendi hesabıyla girebildiğini doğruladı):**
   `requireAnaAdmin` yalnız geçerli konsol oturumunu (`getYonetimUser`) kabul eder; panel oturumuyla gelen istek, kişi
   asıl yönetici bile olsa, "Bu iş Yönetim konsolunda yapılır" (`KONSOLDA_YAPILIR`) alır, öteki yönetici bugünkü "Bu
   işlemi yalnız asıl yönetici yapar: …" cümlesini; ret ilk yazımdan ve parola sorusundan önce. Karışık eylemlerde
   (`updateBranch`, kullanıcı eylemleri, `createAccessLink`) sıradan işler (şubenin adı, açılış günü, oranı, e-postası;
   müdür, muhasebeci, personel hesapları; başka yöneticinin adı) panel oturumuyla aynen çalışır. ladmin'de: Şubeler'in
   başlığında şube ekleme düğmesi yerine cümle, düzenleme penceresinde tür, kasa programı ve açık / kapalı salt okunur,
   silme yok; Şubeler › şube › AsilPOS bağlantısı kartında alan ve düğmeler yerine cümle; Ayarlar › AsilPOS'ta geçiş
   günü salt okunur. Asıl yöneticiye her cümlenin yanında konsolun ilgili sayfasına bağlantı (`panelden`). Menüden ve
   komut paletinden "Şube ekleme" kalktı (asıl yönetici bayrağı kenar çubuğundan da kalktı); `/panel/sube-ekleme` asıl
   yöneticiyi konsolun Şubeler ve kasalar sayfasına yönlendirir, öteki yönetici tek cümle görür. Konsolda eksik kalan
   iş: Yöneticiler › İşlemler penceresine "Adı ve giriş e-postası" eklendi (ladmin'de yönetici satırları K-B'den beri
   salt okunur). Yardım, asistan kılavuzu ve belgeler konsolu gösterir. Göç yok, yeni uç yok; kasanın uçları, anahtar
   çözümü ve kasa açılışının e-posta ve parolalı uçları değişmedi. Test: `tests/ladmin-ayirma-db.test.ts`
   (`LADMIN_AYIRMA_TEST_DATABASE_URL`). K-C bununla bitti.
5. **Kasa (ayrı depo):** panel adresi olarak konsol adresinin reddi; açılış akışının metinleri (kasa K5 PR'ıyla).
6. **Sonra, ayrı iş:** Merkez'in lisans ve güncelleme ekranlarını konsolda tek ekrana almak **bitti** (Lisans ve güncelleme);
   kalan: yeni cihaz e-postasında adresin adı, konsolda "Oturumlar" bölümü (bugün Hesabım'a yönlendirir).

## Yeni yüz (10 Aralık 2026)

Sahibin isteği: konsol AsilPOS'un tasarım diliyle (kasa deposu `DESIGN.md`, AsilPOS Pano) ve sihirbazlarla "en gelişmiş"
hâline gelsin. İki adım: bu adım konsolun yüzü (kabuk, Genel durum, bütün ekranlar yeni dilde); sihirbazlar ikinci adım.
Sunucu eylemi, yetki denetimi, oturum kuralı, onay, doğrulama ve sorgu değişmedi; göç yok; proxy aynı.

**Kabuk** (`src/app/yonetim/(konsol)/layout.tsx`, `sekmeler.tsx`, `kabuk.tsx`): sis beyazı zemin. Üstte ince çubuk:
AsilPOS işareti ve "Yönetim konsolu"; sağda kişinin adı, görünüm (Sistem, Açık, Koyu; panelinkiyle aynı depo, bu adreste
ayrı saklanır), "Asil yönetim paneline git" ve Çıkış. 1024 px ve üstünde solda bölümlerin rayı: açık temada beyaz saç
telli, gecede mürekkep; seçili bölümün zemini yok, simgesi turuncu, adı kalın, `aria-current="page"`. 1024 px altında üst
şerit (kişinin baş harfleri bir menü açar: ad, e-posta, görünüm, panel bağlantısı, Çıkış) ve altta dört sekmeli çubuk
(seçili sekmenin simgesi mürekkep hapta; güvenli alan boşluğu). "İçeriğe geç" bağlantısı, odak halkaları, `robots:
noindex` ve dinamik yoldaki Suspense yerinde. `konsol.css` yalnız konsolun kabuğunda geçerli: her düğme, bağlantı düğmesi
ve form alanı fareyle de en az 44 px (panelde yalnız dokunmatikte); paylaşılan bileşenlere ve `globals.css`'e dokunulmadı.

**Bölümler ve adresler** (`src/lib/yonetim-host.ts` `KONSOL_SEKMELERI`):

| Bölüm | Adres |
|---|---|
| Genel durum (konsolun girişi) | `/yonetim` |
| Şubeler ve kasalar | `/yonetim/subeler` (`KONSOL_SUBELER_YOLU`); şube `/yonetim/sube/[id]`, sihirbaz `/yonetim/yeni-sube` |
| Yöneticiler | `/yonetim/yoneticiler` |
| Lisans ve güncelleme | `/yonetim/lisans` (`KONSOL_LISANS_YOLU`) |

Şubeler ve kasalar, şube sayfasında ve sihirbazda da seçili kalır (`sekmeAcik`). Eski adresler çalışır: `/yonetim` artık
Genel durum'u açar (girişten sonra da oraya gelinir); Asil yönetim panelinin `/panel/sube-ekleme` yönlendirmesi ve
Şubeler sayfasındaki konsol bağlantısı `panelden(YONETIM_YOLU)` ile Genel durum'a varır, orada "Yeni şube", Sihirbazlar ve
"Şubeler ve kasalar" bağlantısı durur (panel dosyalarına bu adımda dokunulmadı). Sihirbazın Vazgeç'i ve bitişi, şube
silindikten sonraki dönüş ve geri bağlantıları Şubeler ve kasalar'a gider.

**Genel durum** (`src/app/yonetim/(konsol)/page.tsx`, `genel-durum.tsx`; özet saf işlevde `src/lib/konsol-durum.ts`,
testi `tests/konsol-durum.test.ts`). Yeni veri yok: üç bölümün bugün okuduğu işlevler (`subeEklemeVerisi`,
`yoneticiHesaplariVerisi`, `kasaListesi`) aynı istekte birlikte ve bir kez okunur (React `cache`; `requireYonetim` aynı
işlevde, veriden önce). Bölümler ayrı Suspense'te akar, Sihirbazlar veri beklemez.

- Tek büyük rakam: açık şubelerin güncel kasalarından kaçı çevrimiçi (AsilPOS Uzaktan'ın listesi, Lisans ve güncelleme
  ile aynı eşleme: şube başına en son görülen kurulum; başka işletmenin kasası ve eski kurulum sayılmaz). Uzaktan'a
  ulaşılamazsa sayı tahmin edilmez: panelin bildiği kurulu kasa sayısı ve nedeni görünür.
- Yanında: açık şube (kapalı sayısıyla), kanalın son sürümü ve o sürümdeki kasa sayısı, etkin yönetici sayısı.
- **Dikkat isteyenler** (önce kırmızı, sonra sarı, sonra bilgi; her maddede düzeltildiği yere tek bağlantı):
  `KASA_SESSIZ_SAAT` (24) saattir görülmeyen kasa (şubenin sayfası); lisansı etkin olmayan kasa ve kanalın gerisindeki
  kasa (sabitlenen sayılmaz; Lisans ve güncelleme); kasa programı AsilPOS olan açık şubede kurulmamış kasa, ilk personeli
  ayarlanmamış şube ve bekleyen kurulum (Şubeler ve kasalar'da o şubenin satırı, `#sube-<kimlik>`); asıl yöneticinin
  kapalı iki adımlısı ya da `KURTARMA_KODU_AZ` (2) ve altı kurtarma kodu (Asil yönetim paneli › Hesabım); iki adımlısı
  kapalı öteki etkin yöneticiler (tek madde, Yöneticiler).
- Şube kartları: açık fiziksel şubeler; durum hapı simge ve metinle (Çevrimiçi, Çevrimdışı, Kasa kurulu, Kurulum
  bekliyor, Eski kasa, Kasa kurulmadı, Lisans etkin değil), kasa sürümü, son görülme, son gün sonu.

**Öteki ekranlar** yeni dilde: başlıklar 24 px, kartın içindeki satırlar kuyu karoları, durum hapları simgeli; Şubeler ve
kasalar'da satırda sıradaki adım ikincil, öbürleri sade düğme, Hızlı ekle listenin altında kapalı (`#hizli-ekle` ile
açılır, yazılanlar kapatınca kaybolmaz); şube sayfasında iki sütun (ayarlar ve şube tipi), kapatma ve silme sayfanın
sonunda "Kapatma ve silme" bölümünde (kapatmanın düğmesi artık kırmızı dolgu değil; ikisi de bugünkü onayla); Lisans ve
güncelleme'de "Şimdi güncelle" ikincil (sayfanın ana eylemi Merkez'i aç); giriş kartının başlığı "Giriş yap".

### Sihirbazlar için bırakılan çerçeve (ikinci adım)

- **Liste tek yerde:** `KONSOL_SIHIRBAZLARI` (`src/lib/konsol-durum.ts`): `{ id, baslik, aciklama, href, simge }`. Yeni
  sihirbaz buraya bir satır ekler; simge anahtarı `genel-durum.tsx` `SIHIRBAZ_SIMGESI`'nde Lucide simgesine eşlenir.
  Genel durum › Sihirbazlar listeyi sırasıyla çizer; testi `tests/konsol-durum.test.ts` (sonda nokta yok, adres konsolun).
- **Sayfa:** `src/app/yonetim/(konsol)/<ad>/page.tsx`; sayfa `requireYonetim` ister, metadata başlığı H1 ile aynı;
  adres `konsolYolu` gereği `/yonetim` altında olduğu için proxy değişmez. Rayda hangi bölümün seçili kalacağı `sekmeAcik`.
  Yeni adres `tests/yonetim-host.test.ts`'in `requireYonetim` listesine eklenir.
- **Adımlar:** paylaşılan kit `src/components/ui/wizard.tsx`: `useWizard(adimlar)` (`index`, `step`, `first`, `last`,
  `go`, `next`, `back`, `reveal` eksik alanı kendi adımında odaklar), `WizardLayout` (adım çubuğu, özet, telefonda sayaç),
  `WizardPanel`, `WizardSummary`, `isNextSubmit`. Örnek: `src/components/sube-sihirbazi/sube-sihirbazi.tsx` (adımlar
  `src/lib/sube-sihirbazi.ts` `SIHIRBAZ_ADIMLARI`, çift gönderim koruması `tests/sihirbaz-cift-dokunus.test.ts`).
- **Kural:** sihirbaz var olan eylemi çağırır, yeni eylem ve yeni yetki açmaz; onay ve parola soruları eylemdeki gibi.

Beşi de yapıldı (`src/app/yonetim/(konsol)/sihirbaz/`); çağırdıkları eylemler:

| Sihirbaz | Adımlar | Eylemler |
|---|---|---|
| Kasayı yeni bilgisayara taşı | Şube seç, eski kasayı serbest bırak, ilk personeli gözden geçir, kurulum bağlantısını gönder | `releaseBranchTill`, `saveBranchStaff`, `sendBranchInstall` |
| Şubeyi AsilPOS'a geçir | Kasa programı, geçiş günü, kasa anahtarı, kurulum | `updateBranch`, `saveAsilposSwitchDay`, `saveAsilposSecret`, `sendBranchInstall` |
| Yönetici ekle | Ad ve e-posta, parola ya da davet, giriş bilgileri | `createUser`, `createAccessLink` |
| Şubeyi kapat | Canlı mı, bekleyen kurulumlar, onay | `updateBranch` |
| Kasaları güncelle | Geride kalan kasalar, gün kapalı mı, sırayla "Şimdi güncelle" | `kasaSimdiGuncelle` (Lisans ve güncelleme'nin eylemi) |

## Güvenlik (0.70.0)

- **Oturum 12 saat:** konsol belirteci düzenlendiği andan 12 saat sonra geçmez (`YONETIM_SAAT`; eski 30 günlük belirteç
  de). Çerez de aynı anda biter (0.70.2; önce 30 gün kalıyordu). Panelin oturumu değişmedi.
- **Proxy kapısı:** `/yonetim` altındaki sayfa isteği (GET, HEAD; eylem değil) çerezsizse girişe, çerez geçersizse
  çerezi silen `/yonetim/oturum-bitti`'ye gider (`konsolOturumYolu`); giriş ve oturum-bitti dışarıda. Konsolun her
  yanıtı `Cache-Control: private, no-store`. Sayfa ve eylemler yine `requireYonetim` ister (proxy yalnız ilk kapı).
- **Kademeli kilit:** asıl yöneticinin hesabı (panel, konsol, kasa açılışı) 5 hatada 15 dakika, art arda (son kilit 24
  saat içinde) 1 saat, sonra 6 saat kilitlenir; başarılı giriş ya da kilidi açma seriyi sıfırlar. Öteki hesaplar 15
  dakika. Kilit hesabın adresine e-postayla bildirilir: saatte en çok bir (sınır veritabanında), e-posta anahtarı yoksa
  sessizce geçer.
- **Parola onayı:** kasayı şimdi güncellemek, sürüm sabitlemek ve sabitlemeyi kaldırmak, bir yöneticinin kilidini açmak
  ve oturumlarını kapatmak kendi parolanızı ister (personel ve müdürün kilidi tek dokunuş kalır).
- **İki adımlı:** isteğe bağlı (`ADMIN_2FA_REQUIRED` tanımsız). Yöneticiler sayfasının başındaki kartta açılır,
  kapatılır, kurtarma kodları yenilenir; Genel durum'daki uyarı karta götürür. Kapatmak parolanın yanında geçerli kod ya
  da kurtarma kodu ister (panelin Hesabım'ında da).

## İncelemenin değiştirdikleri (ilk sürüme göre)

- Konsol artık ayrı oturum türü ve ayrı giriş eylemi taşır; ilk sürümde yalnız alan adına güveniliyordu ve panel
  oturumu konsol eylemlerini çağırabilirdi.
- Yanlış hesapla girişte "yalnız asıl yönetici" yanıtı parolanın doğru olduğunu ele verirdi; artık her yabancı e-posta
  aynı yanıtı alır.
- Proxy'nin kapsamını genişletmek kasanın uçlarını 401'e düşürürdü; kurallar yalnız konsol alan adına bağlanır.
- Kasa anahtarının yeri düzeltildi (Şubeler › şube › AsilPOS bağlantısı kartı); eski anahtarı silme, tür alanı ve komut
  paleti tabloya girdi.
- Kurtarma yolu ve "adres boşsa" istisnasının kapanması eklendi.
- Tek büyük PR yerine sıra: önce konsol (ladmin değişmeden), canlı deneme, sonra kural, en son ladmin'den ayırma.

## Sahibe sorulacaklar (iş bunları beklemez; varsayılanla ilerler)

1. Asıl yönetici için iki adımlı doğrulama zorunlu olsun mu? Bugün hesapta kapalı. Varsayılan: zorunlu değil, konsol önerir.
2. Tam yedeği indirmek her yöneticide mi kalsın, yalnız asıl yöneticiye mi geçsin? Varsayılan: kalsın.
3. Şubenin e-postası ladmin'de her yöneticide mi kalsın, konsola mı alınsın? Varsayılan: kalsın.
4. info@nextgenlab.com.tr ileride değişebilir mi? Değişecekse konsola onaylı adres değiştirme eklenir. Varsayılan: değişmez.
