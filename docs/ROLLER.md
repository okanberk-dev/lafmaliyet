# Roller: Yönetici, Müdür, Personel

Panelde üç rol var (`users.role`; `src/lib/constants.ts` › `ROLES`). Kim hangi ekranı açar ve ne yapar **tek
kaynaktan** okunur: `src/lib/roles.ts`. Dalga 3 maddesi (YAPILACAKLAR.md): "Müdür" rolü; büyük plan
[planlar/personel-yetki.md](planlar/personel-yetki.md). Salt okunur **Muhasebeci** rolü 4 Aralık 2026'da kaldırıldı
([aşağıda](#muhasebeci-rolü-kaldırıldı)).

| Rol | Kısaca |
| --- | --- |
| **Yönetici** (`admin`) | Her şey; asıl yönetici isterse yalnız seçtiği şubelerde ([Şubelerle sınırlı yönetici](#şubelerle-sınırlı-yönetici)). |
| **Müdür** (`manager`) | Şubesinin günlük işletmesi; şubesine kilitli (şube zorunlu). |
| **Personel** (`staff`) | Günün işleri (değişmedi; [planlar/personel-yetki.md](planlar/personel-yetki.md)). |

Yöneticilerden biri **asıl yönetici**dir: şube açma, kapatma ve kasa kurma yalnız onda; yönetici hesaplarını da yalnız
o yönetir ([Yönetici hesapları](#yönetici-hesapları)). Bu işleri yalnız **Yönetim konsolunda** yapar, Asil yönetim panelinde değil
(28 Kasım 2026, K-C); hesabı öteki yöneticilere karşı korunur (aşağıda [Asıl yönetici](#asıl-yönetici)). Bu bir rol
değil, adresiyle tanımlı tek bir yönetici hesabıdır.

## Tek kaynak: `src/lib/roles.ts`

- **Ekranlar** (`canOpen(rol, yol)`): `STAFF_PATHS`, `MANAGER_EXTRA_PATHS` ve her rolün altında kapalı olanlar
  (`ADMIN_ONLY_PATHS`, `MANAGER_CLOSED_PATHS`). `src/proxy.ts` izinsiz adresi rolün
  ana ekranına (`homeFor`: yönetici `/panel`, müdür ve personel `/panel/bugun`)
  döndürür; menü, alt menü, sekme ve arama aynı kurala bakar (`src/components/panel/nav.ts`). Ekranın içindeki
  bağlantı da: rolün açamadığı ekrana bağlantı çizilmez (`openableHref(rol, adres)`, açamıyorsa null; tıklayan ana
  ekranına dönerdi).
- **Yükleme iskeleti en dar rolle** (28 Kasım 2026): sayfa yüklenirken rol henüz okunmamıştır; iskelet (Suspense
  `fallback`'i) ekranı açabilen rollerin en darıyla çizilir, yöneticinin sekmeleri ve açıklaması içerik gelince eklenir.
  Başlık bileşenlerinde rol zorunludur (varsayılan "yönetici" değil): İşçilik / ciro yüklenirken müdür Raporlar'ın
  yönetici sekmelerini görüyordu.
- **Yetenekler** (`CAPABILITIES`, `can(rol, yetenek)`): eylem düzeyi. Tabloda olmayan rol için her yetenek KAPALI.

| Yetenek | Ne | Roller |
| --- | --- | --- |
| `kayit.yaz` | Her yazan eylemin tabanı (kasa raporu, zayi, sayım, kontrol listesi, sipariş …) | yönetici, müdür, personel |
| `isletme.yonet` | Kasa raporunu onaysız düzeltmek ve silmek, kilitli / eski güne yazmak, kasadan çıkanı ve zayiyi doğrudan, kafe kapalı günü işaretlemek | yönetici, müdür |
| `kasa.rakam` | Kasa raporlarının rakamları ve geçmişi (fark, devir, beklenen nakit, yazarkasa; kör kasa yok) | yönetici, müdür |
| `karaoke.tutar` | Karaoke ön ödemesi ve tutarları (Kasa raporunun site satırı; kasa e-postasının kitlesi) | yönetici |
| `kategori.tum` | Kasadan çıkanın bütün gider kategorileri (maaş, kira, reklam): seçmek, adını ve o kategorideki satırın metnini (yer, açıklama, fiş) görmek | yönetici |
| `onay` | Personelin isteklerine karar (Onaylar) | yönetici, müdür |
| `vardiya.yaz` | Vardiya planını yazmak | yönetici, müdür |
| `rapor.sube` | Bugün'ün şube günü, İşçilik / ciro | yönetici, müdür |
| `muhasebe.oku` | Faturalar, gelir-gider, aylık harcamalar, muhasebe paketinin indirmesi | yönetici |
| `maas` | Maaşlar, kişisel ücretler, avanslar, personel belgeleri | yönetici |
| `yonetim` | Ayarlar, kullanıcılar, Paraşüt, yedek, anahtarlar, şube ayarları, Claude bağlantısı, tam dışa aktarım | yönetici |
| `sube.tumu` | Bütün şubeleri görmek ve seçmek | yönetici |
| `katalog.yonet` | Perakende kataloğu (mağaza şubesinin ürünleri; [PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md)): okumak ve yazmak; müdür yalnız kendi şubesinin, alış maliyeti yalnız yöneticide. Müdür kendi mağazasının satış ve liste fiyatını da yazar (kafede fiyat değiştirme yalnız yöneticide; mağazada bu fark bilinçli; müdür fiyatı yazsın mı, yalnız önersin mi sahibe soruldu) | yönetici, müdür |
<!-- Mağaza stok belgesinin yetenekleri (KP-46a). Sayım ekranı KP-48a'da geldi (yalnız mağaza şubesinde; yol
`MAGAZA_PATHS`, src/lib/roles.ts: müdür ve personelin açık yollarında, personelin kafe listesi STAFF_PATHS'te değil); bitirme
ve onay ekranı KP-48b'de geldi (Bitir `stok.say`; fark listesi, onay, saymaya devam, iptal ve geri çekme `stok.onay`; sayan
beklenen ve farkı hiçbir yerde görmez). Mal kabul ve stok çıkışı ekranları KP-49'da geldi (mal kabulü açmak, okutmak ve
tamamlamak `stok.say`; stok çıkışını açmak ve okutmak `stok.say`, tamamlamak `stok.onay`; iptal ve geri çekme `stok.onay`).
Ürün ekranları KP-23'te geldi (yalnız mağaza şubesinde): Ürünler (liste, form, arşiv, toplu fiyat, indirim ve kod işlemleri,
geçmiş) `katalog.yonet`; Ürün bul (okut, fiyat, çeşit ve son bilinen stok; maliyet yok, düzenleme yok) `katalog.yonet` ya da
`stok.say`; son bilinen stok kör sayımda `stok.onay` olmayana sayısız gelir (sunucuda), son bilinen yer herkese görünür (miktarsız). Etiketler (okut ya da
bul, kaç etiket, bas; şubede Raf ve ürün etiketi açıkken; yol MAGAZA_YONETIM_PATHS'te) ve Etiket bas `katalog.yonet`. Ürünleri içe aktarma (KP-21)
`katalog.yonet`; alış maliyeti sütunu yalnız yöneticinin.
İç depolar 21 Aralık 2026'da geldi (yalnız İç depolar özelliği açık mağazada; docs/MAGAZA-STOK.md §16): Depolar (liste, yeni
depo, düzenleme, arşiv; yol MAGAZA_YONETIM_PATHS'te) `stok.onay`; Depo transferi (aç, okut, tamamla) ve mal kabulde, çıkışta,
sayımda yer seçmek `stok.say`; transferde kaynakta bilinenden fazlası uyarısı yalnız `stok.onay`; stoğun yerlere dağılımı Stok
özeti'nde `stok.onay`, Ürün bul'da adedi görene (kör sayımda gizli).
Mağazada kimin ne gördüğünün ve yaptığının tablosu (KP-56; ekranlar, eylemler, şubesiz personel, Bugün'ün mağaza kartı ve
telefon alt menüsü): docs/MAGAZA-STOK.md › Kim ne görür, ne yapar (§14); tek kaynağı kodda src/lib/perakende/magaza-yetkileri.ts.
Satırlar yorumda durur ki asistanın bilgi tabanına (knowledge-data.ts) girmesin ve kafenin "barkod", "sayım" sorusunun yanıtı
değişmesin.
| `stok.say` | Mağaza stok belgesi (sayım, mal kabul, stok çıkışı; [MAGAZA-STOK.md](MAGAZA-STOK.md)): belge açmak, barkod okutmak, sayımı bitirmek, mal kabulü tamamlamak. Yalnız perakende şubede, stok açıkken; müdür ve personel yalnız kendi şubesinin belgesine, şubesiz personel hiçbirine. Sayan beklenen miktarı görmez (kör sayım). | yönetici, müdür, personel |
| `stok.onay` | Mağaza stok belgesinin yetkili işleri: sayımı onaylamak ve sayılmayanlar kararı (Değiştirme ya da Sıfırla), saymaya devam, iptal, onaylı belgeyi geri çekmek, stok çıkışını tamamlamak; beklenen miktarı ve farkı görmek. | yönetici, müdür |
-->

- **Kapılar** (`src/server/auth/dal.ts`): `requireAdmin()` (yalnız yönetici), `requireCan(yetenek)`,
  `requireRole(...roller)`, `requireUser()` (yalnız kendi hesabı ve salt okuma), `requireSignedIn()` (iki adımlı
  kurulum). Yetkisiz kişi kendi ana ekranına yönlenir.
- **Çekirdeklerin iki düzeyi.** Kasa, zayi, kasadan çıkan, kapalı gün ve istek çekirdekleri `"admin" | "staff"` bekler.
  Müdür işletme çekirdeklerine "admin" düzeyinde girer (`opsLevel`, `opsActor`), personelin ekranlarının çekirdeklerine
  (karaoke, kontrol listesi, sayım, reçete önerisi, sipariş, özel gün, kasadaki fiyatlar) "staff" düzeyinde
  (`adminLevel`, `adminActor`). Kasa okumalarının düzeyi `cashAudience` (rakam gören "admin" DTO'sunu alır).
  Çekirdeğe giden kişi gerçek rolünü de taşır (`asActor` › `realRole`, `realRoleOf`): düzey yazım yolunu seçer, yalnız
  yöneticinin olanlara (bütün kategoriler, başkasının fotoğrafı, tedarikçi ödemesine bağlı satır) çekirdek gerçek role
  bakar.
- **Varsayılan kapalı.** Emin olunmayan her eylem ve ekran yalnız yöneticinin. `requireAdmin` çağrıları tek tek gözden
  geçirildi; yalnız müdüre açılan okuma ve işletme yolları `requireCan`'a geçti, gerisi aynen kaldı.

## Müdür

Şubesinin günlük işletmesini yönetir. Hesabında **şube zorunlu** (Kullanıcılar & roller ve veritabanı kısıtı
`users_manager_branch_ck`); panel o şubede **kilitli**:

- Personelin kilidinin hepsi (`src/server/branch-scope.ts` › `lockedBranch`, `staffBranchRefusal`; [SUBE.md](SUBE.md) ›
  Personel hesabının şubesi) ve ayrıca: `withBranchScope("hepsi" ya da başka şube, …)` ile açılan okumalar da
  (işletme geneli kartlar, şubeleri yan yana koyan yükleyiciler) şubesine daralır (`currentBranchScope`). Müdür öteki
  şubeyi hiçbir yoldan okuyamaz.
- Fotoğrafta şube yok: müdür "admin" düzeyinde yazsa da kasa raporuna, kasadan çıkana ve AsilPOS gün sonuna yalnız kendi
  yüklediği fotoğrafı bağlar (öteki şubenin bağsız Z'sini kendi kaydına bağlayıp göremesin); onayladığı isteğin tuttuğu
  fotoğraf bağlanır (`src/lib/roles.ts` › `linksAnyPhoto`).
- Tedarikçiler (cari) yöneticinin: tedarikçi ödemesine bağlı kasadan çıkan satırı müdüre de personel gibi kilitli
  (düzeltemez, silemez; yanıt tedarikçinin adını söylemez; Kasa'da kilit simgesiyle görünür).
- Şubesi pasife alınırsa oturumu yok sayılır, giriş de reddedilir (`managerWithoutBranch`, `src/lib/roles.ts`).
  Personelde kilit kalkar ("Tümü"); müdürde kalkarsa öteki şubeleri görürdü. **Bildirim de almaz** (28 Kasım 2026):
  hesabı "etkin" kaldığı için Web Push ve kişiye giden e-postalar (vardiya, kontrol listesi, karaoke) gitmeye devam
  ediyordu; alıcı kuralı tek yerde (`src/server/notify/reachable.ts`), şube yeniden açılınca kendiliğinden yeniden alır.
- Onaylar'da yalnız şubesinin kasa ve zayi / ikram isteklerini görür ve karara bağlar; şubesi bilinmeyen istek ona
  kapalı (`reviewBranchRefusal`, `loadCashRequestQueue(…, strict)`). Bekleyen kasa isteği zilinde de aynı süzgeçle
  durur (`src/server/bell/kasa.ts` › `onayBekleyenler`). Yeni istek telefonuna da gider (27 Aralık 2026), ama yalnız karar
  verebileceği: karaoke sayacının silinmesi ve yöneticinin kategorisindeki kasadan çıkan satır gitmez
  (`istegiKararlayanMudurler`; [ONAYLAR.md](ONAYLAR.md) › Bildirimler). Cihazındaki "Onay bildirimleri" anahtarından
  kapatır; mağaza belgelerinin bildirimi de o anahtara bağlıdır. İstek e-postası gitmez. Kartın gösterdiği, isteğin tuttuğu fotoğrafı
  (geç kasa raporunun Z'si, kasadan çıkan isteğinin fişi; onaya kadar bağlanmaz, yükleyeni personel) /api/foto ona
  verir: karar veren görür, yalnız şubesinin isteğininki ve önerilen kategori yöneticinin değilse
  (`src/server/photo-read/rules.ts` › `heldForReview`). Personel isteğe karar vermez, tutulan fotoğrafı
  görmez (personel yalnız kendi yüklediğini). Karardan sonra türün kuralı: onayda fotoğraf kayda bağlıdır, retde bırakılır.
- Zayi ve ikramın malzeme maliyeti yöneticinin: müdür zayiyi "admin" düzeyinde yazsa da Zayi & ikram'ın ay özeti
  (malzeme maliyeti, en çok giden kalemler, Tutarlılık bağlantısı) ona çizilmez, sekmelerde Tutarlılık yok; Onaylar'ın
  geç kayıt kartında malzeme maliyeti yok, ikramda menü değeri kalır (müdürün kartında `cost` anahtarı gitmez;
  `src/server/data/waste-requests.ts` › `wasteCardsFor`).
- Canlı uçta (`/api/canli`) karaoke, uygulama siparişi ve masa çağrısı yalnız şubesinde açıksa gelir (seçici çerezi yok
  sayılır); karaoke tutarı gitmez.
- Vardiya planına yalnız ekranın önerebileceği hesabı yazar ("Kişi ekle" ve taslakla aynı kural: yönetici, şubesiz
  personel, şubesinin personeli; ya da şubesinin planında zaten olan kişi): sunucu istemcinin gönderdiği öteki şubeye
  kilitli personelin, müdürün ya da planda olmayan pasif hesabın satırını reddeder, hesabın adını okumaz
  (Kaydet ve Yazarak doldur; `src/server/vardiya/store.ts` › `shiftAccounts`, [VARDIYA.md](VARDIYA.md) › Ekran). Yoksa
  kimlik kimlik satır gönderip bütün hesapların adını planında okur, öteki şubenin kişisine "Vardiyanız değişti"
  gönderirdi.
- Yönetici ekranlarına bağlantı ona çizilmez (`openableHref`): Vardiya'da planı yazar ama hazır vardiyaların saatleri
  (Şube ayarları) ve yazarak doldurmanın anahtarı (Ayarlar) yöneticinin; bağlantıların yerinde "Saatleri yönetici
  değiştirir.", "Yönetici Ayarlar'dan açınca kullanılır." yazar, anahtarın teknik notu yok (`src/lib/vardiya.ts` ›
  `shiftGridLinks`). Zayi & ikram'da AsilPOS'un ürüne bağlanmamış satırının notu kalır, "Ayarlar › AsilPOS'ta bağlayın"
  bağlantısı gitmez.
- Kasa e-postasının neden gitmediği (Resend anahtarı, alıcı listesi) yalnız yöneticinin: müdür "admin" DTO'sunu alsa
  da günün formunda, ayın penceresinde ve Onaylar'da onayladığı düzeltmenin yanıtında sabit metni görür ("E-posta
  gitmedi; yöneticiye haber verin…"; `src/lib/staff-errors.ts` › `emailErrorFor`, okuyanın gerçek rolüyle).

### Müdürün görebildikleri ve yapamadıkları

**Görür ve yapar:** personelin her ekranı; kasa raporlarının rakamları ve geçmişi, onaysız düzeltme ve silme, kilitli
ya da eski güne yazma, kafe kapalı günü işaretleme; kasadan çıkanı (yöneticinin kategorisindeki satır hariç) ve zayi /
ikramı doğrudan; Onaylar (şubesinin istekleri); vardiya planını yazma; Teslim defteri; Bugün'de şubesinin günü (ciro,
kasa farkı, geçen hafta); İşçilik / ciro (haftalık ve aylık oran, yalnız şubesi, yalnız aylık ücretlerle); kendi şubesinin
etkin çalışanına kişisel hatırlatıcı kurma ([HATIRLATICILAR.md](HATIRLATICILAR.md) › Başkasına kurma).

**Görmez / yapamaz:** maaşlar ve kişisel ücretler (Maaşlar, avanslar, bordro, personel belgeleri, İşçilik'in günlük
görünümü, işçilik tutarı ve part-time'ın günlük ücreti, kasadan çıkanın maaş / kira kategorileri: seçmek, adını ve o
kategorideki satırın yerini, açıklamasını, fişini görmek, o satırı düzeltmek, silmek ve isteğine karar vermek),
Paraşüt, ayarlar (İşlem geçmişi ve "Daha eski kayıtlar" araması dahil; 21 Aralık 2026, [AYARLAR.md](AYARLAR.md) § 11), kullanıcı yönetimi, yedek, anahtarlar, şube ayarları, Genel bakış, Şube karşılaştırma, Kaçak ve Kayıp
önleme raporları, Vergi (tahmin; KDV, kâr vergisi, geçici vergi, maaş vergileri, vergi takvimi ve Ayarlar › Şirket tipi;
14 Aralık 2026, [VERGI.md](VERGI.md)), maliyet / kâr / hammadde fiyatı ekranları, reçeteyi doğrudan düzenleme ve reçete önerisine karar,
karaoke doluluğu (tutar) ve Kasa raporunun site satırındaki karaoke ön ödemesi (online toplamı görür; `karaoke.tutar`),
kontrol listelerini düzenleme, panel asistanında yöneticinin işleri (müdürünki şubesine kilitli, tutarsız), öteki şubeler.

## Muhasebeci rolü kaldırıldı

**4 Aralık 2026, sahibin kararı:** "Sistemi muhasebeciye vermek istemiyorum, o tarz şeyleri kaldır." Panel muhasebeciye
açılmaz:

- **Rol verilemez.** Kullanıcılar & roller'de ve Yönetim konsolunda (Yöneticiliği al) seçenek yok; sunucu eylemleri
  (`createUser`, `saveUser`) rolü reddeder: "Muhasebeci rolü kaldırıldı: yönetici, müdür ya da personel seçin"
  (`ASSIGNABLE_ROLES`, `RETIRED_ROLE_REFUSAL`).
- **Var olan hesaplar silinmedi.** Göç `drizzle/0120_muhasebeci_kaldir.sql` hepsini pasif yaptı, açık oturumlarını kapattı
  (`session_version` + 1) ve bekleyen davet / sıfırlama bağlantılarını geçersiz kıldı. Rol değeri (`accountant`) satırda
  ve `users_role_ck`'de kalır: eski kayıtlar ve İşlem geçmişi okunur; listede "Muhasebeci (kaldırıldı)" yazar. Hesap
  Kullanıcılar'dan yeniden aktif yapılamaz; sahip isterse Düzenle'de yeni bir rol seçip (müdür, personel) açar. Geri
  almak (yalnız veri): `UPDATE users SET active = true WHERE role = 'accountant'` — kod rolü yine tanımaz.
- **Oturum ve giriş yok.** Rol hiçbir yetenekte ve ekranda yok (`RETIRED_ROLES`, `isRetiredRole`); `isRole("accountant")`
  hayır: eski çerezi oturum sayılmaz (`src/server/auth/session.ts`), veritabanındaki satır da geçmez (`dal.ts`); parolası
  doğru olsa da giriş kayıtsız e-posta gibi reddedilir (`loginAction`), iki adımlı adımı da. Ana ekranı `/giris`.
- **Ekran, menü ve e-posta kalktı.** Muhasebecinin ana ekranı (`/panel/muhasebe`) silindi; eski adres Ayarlar › Muhasebe
  paketi'ne yönlenir (`RETIRED_PATHS`). Menüsü, alt menüsü, zil kısayolları, asistan seçeneği yok. Muhasebe paketinin
  e-postası (alıcılar, ay kapanınca kendiliğinden gönderim, "Şimdi gönder", günlük işin `muhasebe` adımı) kalktı; hesabın
  adresine kasa ve sabah e-postası da gitmez (pasif sayılır, `blockReasonOf`). Yönetici paketi Ayarlar › Muhasebe
  paketi'nden kendisi indirir; Gelir-gider, Paraşüt ve tam dışa aktarım aynen.
- **Öteki roller değişmedi.** Yönetici, müdür ve personelin ekranları ve yetenekleri aynen
  (`tests/muhasebeci-kaldirildi.test.ts` tabloyu sabitler).
- Ekranların salt okunur dalları (`isReadOnly`) aynı gün silindi: oturum açabilen her rol yazar. Yazan uçların ve
  eylemlerin `kayit.yaz` kapısı (`READ_ONLY_TEXT`) güvenlik ağı olarak durur.

## Asıl yönetici

Sahibin kararı (26 ve 28 Kasım 2026). Asıl yönetici, **yönetici rolündeki ve e-postası ortamdaki `LADMIN_ANA_ADMIN`
olan** hesaptır (tanımlı değilse koddaki varsayılan adres; büyük-küçük harf fark etmez). Rol değil, adres: göç yok.
Tek tanım `src/lib/asil-yonetici.ts` (`isAnaAdmin`, `ASIL_YONETICI_ISLERI`, ret metinleri); sunucu eylemleri
`requireAnaAdmin(iş)` (`src/server/auth/dal.ts`) ile, ekranlar aynı `isAnaAdmin` ile karar verir. Tarayıcı ortam
değişkenini göremez: Asil yönetim panelindeki konsol bağlantıları sunucuda, yalnız asıl yöneticiye kurulur. Kodda eski ad ("ana
yönetici": `isAnaAdmin`, `LADMIN_ANA_ADMIN`) kalır; arayüzde tek ad "Asıl yönetici".

**Yalnız asıl yöneticinin işleri, yalnız Yönetim konsolunda** (28 Kasım 2026, K-C). `requireAnaAdmin` yalnız geçerli
konsol oturumunu (`getYonetimUser`) kabul eder; Asil yönetim panelinin (panel) oturumu hiçbir zaman geçmez. Asıl yönetici Asil yönetim panelinden
gelirse "Bu iş Yönetim konsolunda yapılır" (`KONSOLDA_YAPILIR`), öteki yönetici "Bu işlemi yalnız asıl yönetici yapar:
…" alır; ikisinde de hiçbir şey yazılmaz ve ret parola sorusundan önce gelir.

**Üç istisna var. Birincisi mağaza sayımını silmek ve geri almak** (sahibin kararı, 31 Aralık 2026; `stokSayiminiSil`, `stokSayiminiGeriAl`). Yine
yalnız asıl yönetici, ama panel oturumuyla, Sayımlar sayfasında: mağaza ekranları konsolda yoktur, silinen sayım 30 gün içinde geri alınır,
stok değişmez ve kaydı veritabanından gitmez. Denetim veri katmanındadır (`src/server/perakende/sayim-silme.ts` `asilKapisi`;
[MAGAZA-STOK.md › Sayımı silme](MAGAZA-STOK.md#sayımı-silme-31-aralık-2026)).

**İkincisi sesli asistanı kurmak ve güncellemek** (1 Ocak 2027; `asistanKurulumunuOnizle`, `asistanKurulumunuUygula`): yine yalnız asıl
yönetici, ama panel oturumuyla, Ayarlar › Asistan'da; yazdığı şey yalnız kendi asistanımızın ayarıdır ve geri alınabilir
([ASISTAN-SES.md › Düğme](ASISTAN-SES.md#düğme-sesli-asistanı-kur--güncelle)).

**Üçüncüsü asistanın kalıcı izinleri** (`kaliciIzinVer`, `kaliciIzniKapat`, `kaliciIzinKartiniAc`): yalnız asıl yönetici, panel oturumuyla, Ayarlar ›
Asistan'da. Asistan ve işlem kartları konsolda yoktur; izin yalnız üç geri alınabilir iş içindir ([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.24). Denetim eylemin kendisindedir
(`asilKapisi`, `src/server/actions/asistan-izinleri.ts`); sabah işi izni verenin hâlâ asıl yönetici olduğunu her çalışmada yeniden sorar.

| İş | Eylem |
| --- | --- |
| Şube açmak | `createBranch` |
| Şube silmek | `deleteBranch` |
| Şubeyi kapatmak ya da yeniden açmak | `updateBranch` (yalnız `active` değişince) |
| Kasa programını değiştirmek (tür değişikliği de) | `updateBranch` (yalnız `posSource` ya da `kind` değişince) |
| Kasa kurmak (kurulum bağlantısı) | `sendBranchInstall` |
| Şubenin kasasını serbest bırakmak (parola ve şubenin adıyla) | `releaseBranchTill` |
| Şubenin ilk personelini (patron, müdür, barista PIN'leri) ayarlamak | `saveBranchStaff`, `createBranch` |
| Kasa anahtarını değiştirmek ya da silmek | `saveAsilposSecret` |
| AsilPOS'a geçiş gününü değiştirmek | `saveAsilposSwitchDay` |
| Kasalara güncelleme göndermek ya da kasanın sürümünü sabitlemek (Konsol › Lisans ve güncelleme) | `kasaSimdiGuncelle`, `kasaSurumuSabitle`, `kasaSabitlemeyiKaldir` |
| Bir yöneticinin gördüğü şubeleri değiştirmek, şubeye yönetici davet etmek (Konsol › Yöneticiler, Konsol › Şubeler ve kasalar › şube) | `yoneticiKapsaminiKaydet`, `subeyiYoneticiyeEkle`, `yoneticiyiSubedenCikar`, `yoneticiyiSubeyleSinirla`, `subeyeYoneticiDavetEt` |
| Kasayı gerçek açılışta şubeye bağlamak (kasada Asil yönetim paneli girişi) | `POST /api/asilpos/acilis/giris`, `.../bagla` |

**Kasa açılışı** ([ASILPOS.md › Kasa açılışı](ASILPOS.md#kasa-açılışı-28-kasım-2026)): yeni kasa gerçek kullanıma
geçerken asıl yöneticinin e-postası ve parolasıyla (hesapta açıksa iki adımlı kodla) girer. Panelin giriş korumaları
aynen (IP sınırı, 5 hatada 15 dakika kilit, kayıtsız e-postada aynı söz; panelin girişiyle aynı sayaçlar); başka hesap
"Kasayı yalnız asıl yönetici açar" alır. Oturum açılmaz, çerez yazılmaz: 15 dakikalık belirteç kişinin oturum sürümüne
bağlıdır, parola değişince ya da oturumlar kapatılınca geçmez.

Şubenin öteki alanları (ad, açılış günü, sıra, POS oranı, özellikler, e-posta) her yöneticide kalır, Asil yönetim panelinde panel
oturumuyla da. Asil yönetim panelinde taşınan işlerin yerinde salt okunur durum ve tek cümle "Bu iş Yönetim konsolunda yapılır"
durur (`src/components/panel/konsol-notu.tsx`); asıl yöneticiye konsolun ilgili sayfasına bağlantı (adres
`src/lib/yonetim-host.ts` › `panelden`: `YONETIM_URL` tanımlıysa konsolun adresi, değilse aynı adresteki `/yonetim`):
Şubeler (şube ekleme; düzenleme penceresinde tür, kasa programı ve açık / kapalı salt okunur, silme yok), Şubeler › şube
› AsilPOS bağlantısı (anahtarı döndürme ve silme, eski anahtarı silme), Ayarlar › AsilPOS (kasa) › geçiş günü.
`updateBranch`'te kimlikten başka her alan isteğe bağlıdır, verilmeyen alanın eskisi kalır: Asil yönetim panelinin penceresi açık /
kapalı durumu, türü ve kasa programını hiç göndermez, Yönetim konsolunda kapatılan şubeyi ad düzenlemesi yeniden açmaz.
Menüde ve komut paletinde "Şube ekleme" yok; eski adres `/panel/sube-ekleme` asıl yöneticiyi konsolun Şubeler ve kasalar
sayfasına yönlendirir, öteki yönetici tek cümle görür ([SUBE.md › Şube ekleme](SUBE.md#şube-ekleme)).

### Asıl yöneticinin hesabı ve adresi korunur

**Hesabı korunur.** Başka yönetici asıl yöneticinin hesabında şunları yapamaz (adını değiştirebilir):

- e-postasını, parolasını, rolünü ve erişimini değiştirmek (`saveUser`, `setUserActive`);
- hesabı silmek (`deleteUser`), iki adımlısını sıfırlamak (`resetUserTwoFactor`), kilidini açmak (`unlockUser`), her
  yerden çıkış yaptırmak (`signOutUserEverywhere`);
- ona giriş ya da parola sıfırlama bağlantısı üretmek (`createAccessLink`).

Kullanıcılar & roller'de satırı **"Asıl yönetici"** etiketini taşır; yönetici satırları herkese salt okunurdur
([Yönetici hesapları](#yönetici-hesapları)). Hiçbir hesap e-postasını asıl yöneticinin adresine çeviremez (`saveUser`, Hesabım › `updateProfile`).
Asıl yönetici kendi e-postasını Hesabım'dan ve Yönetim konsolu › Yöneticiler'den değiştiremez: yetki bu adrese
bağlıdır; alan kilitli görünür, altında nedeni ve nasıl değiştiği yazar (`ASIL_EPOSTA_SABIT`). Değiştirmenin tek yolu
komut satırı ve `LADMIN_ANA_ADMIN`: [DEPLOY.md › Asıl yöneticinin e-postasını değiştirmek](DEPLOY.md#asıl-yöneticinin-e-postasını-değiştirmek)
(arada asıl yönetici işleri kapalı kalır).

**Adres hiçbir koşulda başka bir yöneticinin eliyle alınamaz** (28 Kasım 2026): o adresle yeni hesap açılamaz, hesap
yokken de (`asilAdresRet`; önceki "adres boşken bir yönetici açabilir" istisnası kapandı: hesap canlıda var). Adres
benzersiz, hesap silinemez, adresi panelden değiştirilemez. Hesap bir gün yok olursa, pasif ya da yönetici olmayan bir
hesapsa yalnız veritabanından ya da `LADMIN_ANA_ADMIN` değiştirilerek düzelir.

**Asıl yöneticinin parola kurtarması** (başka yönetici onun parolasını sıfırlayamadığı için): Yönetim konsolu ›
Yöneticiler › **Parola kurtarma kodları** (mevcut parolayla oluşturulur, sekiz kod, bir kez gösterilir; yenileyince
eskiler geçersiz) ve konsol girişindeki **Parolamı unuttum** (`/yonetim/parola`): e-posta + parola kurtarma kodu + (iki
adımlı açıksa) uygulamanın kodu ya da iki adımlı kurtarma kodu + yeni parola. Yalnız asıl yöneticinin etkin hesabında
çalışır, başka her durumda aynı tek ret sözü; e-posta gönderimi kapalıyken de çalışır. Parolasını bilirken Yöneticiler ›
Hesabınız › **Parolamı değiştir** (konsol oturumu yenilenir, öteki oturumlar kapanır). Asıl yönetici kilitlenirse:
[DEPLOY.md › Asıl yönetici kilitlenirse](DEPLOY.md#asıl-yönetici-kilitlenirse) (sırayla bekleyin, parola kurtarma kodu,
e-postayla sıfırlama, iki adımlı kurtarma kodları, en son `scripts/asil-yonetici-kurtar.ts`; `--sifirlama-baglantisi` ile
terminale 2 saatlik sıfırlama bağlantısı).

### Yönetim konsolu ve konsoldaki şube işlemleri

**Yönetim konsolu** (`https://yonetim.laffogato.net`, 28 Kasım 2026; tasarım
[planlar/yonetim-konsolu.md](planlar/yonetim-konsolu.md)): yalnız asıl yöneticinin girdiği ayrı adres ve ayrı oturum.
Girişi kendi eylemiyle (`src/server/actions/yonetim-giris.ts`): asıl yöneticinin adresi dışındaki her e-posta, başka
bir yöneticinin doğru parolasıyla bile, kayıtsız e-posta gibi yanıtlanır (aynı süre ve söz; o hesabın kilit sayacına ve
son girişine dokunulmaz). Asıl yöneticide panelin korumaları aynen (kilit, iki adımlı, yeni cihaz e-postası). Her konsol
sayfası `requireYonetim` ister: konsol çerezi geçerli, hesap etkin, oturum sürümü aynı, rol yönetici ve asıl yönetici;
değilse çerez silinip konsol girişine gidilir (`LADMIN_ANA_ADMIN` değişince de). `requireAnaAdmin` yalnız konsol
oturumunu kabul eder (K-C); karışık eylemler (`updateBranch`, kullanıcı eylemleri, `createAccessLink`, `emailAccess`)
iki oturumu da kabul eder ama asıl yöneticiye ayrılmış kısım için `requireAnaAdmin` ister. Konsol girişinden sonra
Asil yönetim paneli oturumu gerekmeden bütün asıl yönetici işleri konsolda yapılır; kendi parolası, parola kurtarma
kodları ve iki adımlısı konsolun Yöneticiler sayfasında da (oturumları ve bağlı uygulamaları Asil yönetim paneli › Hesabım'da).
Yönetici hesapları da yalnız konsolda (aşağıda).

**Konsolda şube işlemleri** (28 Kasım 2026; [SUBE.md › Şube işlemleri](SUBE.md#şube-işlemleri-yönetim-konsolu)):
Şubeler ve kasalar'da her şube satırından "Şube işlemleri" sayfası açılır (`/yonetim/sube/[id]`): şubeyi kapatma ve
yeniden açma, tür ve kasa programı, AsilPOS'a geçiş günü, kasa anahtarını döndürme ve silme, eski anahtarı silme,
şubeyi silme. Eylemler aynı (`updateBranch`, `saveAsilposSwitchDay`, `saveAsilposSecret`, `deleteBranch`), kurallar ve
onaylar aynı; kasa anahtarının parola onayı (`requireStepUp`) konsol oturumuyla çalışır, yanlış parola asıl yöneticinin
hesabına yazılır. Son 7 günde kasadan gün sonu gelen şubede (bugün Marina) sayfanın başında ve her yıkıcı işlemin
penceresinde kırmızı uyarı.

### Yönetici hesapları

Sahibin kararı (28 Kasım 2026; [planlar/yonetim-konsolu.md](planlar/yonetim-konsolu.md) › K-B). **Bir yönetici hesabına
dokunan iş yalnız asıl yöneticinindir.** "Dokunan": işlemden önceki ya da sonraki rol yönetici (`yoneticiHesabi`,
`yoneticiDuzenlemeIsi`; `src/lib/asil-yonetici.ts`). Eylem hedefi okuduktan hemen sonra, parola sorusundan ve ilk
yazımdan önce `requireAnaAdmin(yonetici…)` ister (yalnız konsol oturumu); öteki yönetici okunur cümle alır ("Bu işlemi
yalnız asıl yönetici yapar: yönetici hesabı açmak"), asıl yönetici Asil yönetim panelinden gelirse "Bu iş Yönetim konsolunda
yapılır"; parola hiç sorulmaz ve denenmez.

| İş | Eylem | Asıl yönetici | Öteki yönetici |
| --- | --- | --- | --- |
| Yönetici hesabı açmak (parolalı ya da davetli) | `createUser` (rol yönetici) | ✓ (parolayla) | ✗ |
| Var olan hesaba yöneticilik vermek | `saveUser` (rol yöneticiye çıkar) | ✓ (parolayla) | ✗ |
| Yöneticiliği almak (müdür ya da personel olur; şube kuralı aynı) | `saveUser` (rol yöneticiden iner) | ✓ (parolayla) | ✗ |
| Yöneticinin e-postası, parolası, erişimi | `saveUser` | ✓ (konsolda, parolayla) | ✗ |
| Yöneticinin **yalnız adı** | `saveUser` | ✓ | ✓ |
| Yöneticiyi pasif ya da yeniden aktif yapmak | `setUserActive` | ✓ (parolayla) | ✗ |
| Yöneticiyi silmek | `deleteUser` | ✓ (parolayla) | ✗ |
| Yöneticinin gördüğü şubeler (sınırlamak, şube eklemek ve çıkarmak, bütün şubeleri vermek) | `yoneticiKapsaminiKaydet` ve şube sayfasının dört eylemi (`src/server/actions/yonetici-kapsami.ts`) | ✓ (parolayla) | ✗ |
| Yöneticinin iki adımlısını sıfırlamak | `resetUserTwoFactor` | ✓ (parolayla) | ✗ |
| Yöneticinin kilidini açmak, oturumlarını kapatmak | `unlockUser`, `signOutUserEverywhere` | ✓ | ✗ |
| Yöneticiye giriş ya da parola sıfırlama bağlantısı (daveti yenilemek de) | `createAccessLink` | ✓ (parolayla) | ✗ |
| Müdür ve personel hesaplarının bütün işleri | aynı eylemler | ✓ | ✓ (bugünkü gibi, parolasız) |
| Kendi hesabı: ad, e-posta, parola, iki adımlı, oturumlar | Hesabım (`src/server/actions/auth.ts`) | ✓ (e-postası sabit) | ✓ |
| Kendi dili (Türkçe, İngilizce; [DIL.md](DIL.md)) | `kisiDiliniKaydet`, konsolda `konsolDiliniKaydet` | ✓ (parolasız) | ✓ (parolasız) |
| Müdür ve personelin dili | `saveUser`, `createUser` › `locale` | ✓ | ✓ (parolasız) |

Dil seçmemiş müdür ve personel paneli şubesinin dilinde görür: İngilizce mağazada İngilizce, kafelerde Türkçe. Yönetici dil
seçmediyse hep Türkçe görür ([DIL.md](DIL.md) › Hangi dil geçer).

Değişmeyenler: kendi hesabını pasif yapmak, yöneticiliğini almak, silmek, kendi parolasını ve e-postasını Kullanıcılar'dan
değiştirmek yine yasak (Hesabım'da); son yönetici kuralı ("En az bir aktif yönetici kalmalı") aynen; asıl yöneticinin
hesap koruması aynen (o hesapta önce o ret gelir). Parola onayının durumları (`src/lib/step-up.ts`) değişmedi.

**Nerede:** Yönetim konsolu › **Yöneticiler** (`/yonetim/yoneticiler`; `src/app/yonetim/(konsol)/yoneticiler/`):
yönetici listesi (ad, e-posta, etkin / pasif, iki adımlı, son giriş, "Asıl yönetici" rozeti), Yönetici ekle (Asil yönetim panelinin
Kullanıcı ekle akışı, rol yönetici; Giriş bilgileri penceresi aynı), Yöneticilik ver (hesap e-postasıyla bulunur),
her yöneticinin İşlemler penceresi (adı ve giriş e-postası, yöneticiliği al, pasif / aktif, sil, iki adımlıyı sıfırla,
kilidi aç, oturumları kapat, giriş bağlantısı; ad değişikliği parola istemez, e-posta değişikliği ister). Eylemler var olan sunucu eylemleri; Asil yönetim panelinin ortak parçaları (Giriş bilgileri, parola alanı,
onay metinleri, pencere koruması) kullanılır. Asıl yöneticinin kendi satırında işlem yok (Hesabım'a bağlantı).
Sekmenin üstünde kendi hesabı: **Hesabınız** (giriş e-postası kilitli, nedeni ve yolu altında; **Parolamı değiştir**),
**Parola kurtarma kodları** (kalan sayı, oluştur / yenile), iki adımlı doğrulama (kapalıysa açması önerilir, açıksa kalan
kurtarma kodu sayısı); altta **E-posta gönderimi** (açık / kapalı, kapalıyken ne çalışmaz, nasıl açılır:
[DEPLOY.md › E-posta gönderimini açmak](DEPLOY.md#e-posta-gönderimini-açmak)). **Asil yönetim paneli › Kullanıcılar:** yönetici satırları herkese (asıl yönetici dahil) salt okunur; satırda
ve pencerede "Yönetici hesapları Yönetim konsolunda yönetilir" (asıl yöneticiye konsol bağlantısıyla:
`YONETIM_URL` tanımlıysa konsolun adresi, değilse aynı adresteki `/yonetim/yoneticiler`); Kullanıcı ekle ve düzenlemede
"Yönetici" rolü kapalı, nedeni yazılı. Müdür ve personel satırları bugünkü gibi.

Testler: `tests/asil-yonetici.test.ts` (saf kurallar ve kaynak taraması), `tests/asil-yonetici-db.test.ts` (gerçek
Postgres, `ASIL_YONETICI_TEST_DATABASE_URL`): her korunan eylemde asıl yönetici geçer, öteki yönetici okunur hata alır,
müdür, muhasebeci ve personel reddedilir; hesap korumasının her eylemi; kapanan şubenin bekleyen kodları iptal olur ve
kodu reddedilir; Marina'nın anahtarı bütün senaryolardan sonra baştakiyle aynı. Kasa açılışı: `tests/kasa-acilis.test.ts`
ve `tests/kasa-acilis-db.test.ts` (`KASA_ACILIS_TEST_DATABASE_URL`). Konsolda şube işlemleri:
`tests/konsol-sube-db.test.ts` (`KONSOL_SUBE_TEST_DATABASE_URL`). Yönetici hesapları:
`tests/yonetici-hesaplari-db.test.ts` (`YONETICI_HESAPLARI_TEST_DATABASE_URL`): öteki yönetici her yönetici hedefli işte
okunur ret alır ve ret parola sorusundan önce gelir; asıl yönetici konsol oturumuyla geçer; öteki yönetici müdür,
muhasebeci ve personel işlerini ve Hesabım'ı bugünkü gibi yapar; konsol sayfasının verisinde sır yok. Kurtarma betiği:
`tests/asil-yonetici-kurtar-db.test.ts` (`ASIL_KURTAR_TEST_DATABASE_URL`). Asil yönetim panelinden ayırma (K-C):
`tests/ladmin-ayirma-db.test.ts` (`LADMIN_AYIRMA_TEST_DATABASE_URL`): her asıl yönetici işi konsol oturumuyla geçer,
asıl yöneticinin panel oturumuyla "Bu iş Yönetim konsolunda yapılır" reddini parola sorusundan önce ve hiçbir şey
yazılmadan alır, öteki yönetici bugünkü reddi alır; sıradan işler iki yöneticide de panelden geçer; kasa açılışının
uçları e-posta ve parolayla değişmeden çalışır; `/panel/sube-ekleme` yönlendirmesi; Marina'nın anahtarı aynı.

## Şubelerle sınırlı yönetici

Sahibin kararı (21 Aralık 2026; 0.130.0): asıl yönetici her şubeyi görür, öbür yöneticiler istenirse yalnız seçilen
şubelerle sınırlanır. Sınırlı yönetici **kendi şubelerinde tam yöneticidir**, dışında hiçbir şey görmez. Yeni bir rol
değildir: rol yine Yönetici, kapsamı `users.branch_scoped` bayrağı ile `user_branch_scopes` satırlarında (göç 0149, yalnız
ekleme). Kuralların tek kaynağı `src/lib/yonetici-kapsami.ts`; oturum `src/server/auth/dal.ts`.

### Kim, nerede sınırlar

- Yalnız **asıl yönetici**, yalnız **Yönetim konsolunda** ve her değişiklikte kendi parolasıyla:
  - **Konsol › Yöneticiler:** Yönetici ekle ve Yöneticilik ver "Gördüğü şubeler"i sorar ("Bütün şubeler" ya da "Seçili
    şubeler"; seçilmeden gönderilmez). Var olan yöneticide İşlemler › **Şubeleri değiştir**.
  - **Konsol › Şubeler ve kasalar › şube › Şubenin yöneticileri:** **Yönetici ekle** ile davet edilen yönetici baştan yalnız
    bu şubeyi görür; sınırlı yöneticiye şube eklenir ya da çıkarılır; bütün şubeleri gören yönetici **Yalnız bu şubeyle
    sınırla** ile sınırlanır.
- **Asıl yönetici sınırlanmaz.** Hesabında eski bir kapsam satırı kalsa da oturumu bütün şubeleri görür.
- Her değişiklik yöneticinin açık oturumlarını kapatır ve işlem geçmişine yazılır. Şubeler azalınca, artık görmeyeceği
  şubelerin hesaplarına açılmış bekleyen davet ve parola bağlantıları da kapanır (pencere sayıyı söyler).
- Son şube çıkarılmaz (erişimi kapatma önerilir). Yurt dışı şubesi (Türk lirası dışı para birimi) yalnız tek başına
  verilir: ayrı para birimleri toplanmaz. Silinen şube seçilemez, en az bir açık şube gerekir.
- **Boş liste "bütün şubeler" değildir.** Açık şubesi kalmayan sınırlı yönetici giremez, oturumu yok sayılır, bildirim
  almaz. Şubeyi kapatma ve silme pencereleri giriş yapamayacak yöneticileri adıyla söyler.
- Yeni açılan şubeyi bütün şubeleri gören yöneticiler hemen görür, sınırlı yönetici kendisine eklenince.

### Neyi görür

Terimler: **şubeleri** (kapsam satırları), **işletme geneli** (`anaIsletme`: silinmemiş bütün Türk lirası şubeleri, online
kanal dahil, onun şubeleri arasında).

| Ne | Sınırlı yönetici |
| --- | --- |
| Şube seçici | Yalnız kendi şubeleri; "Tümü" onların toplamı ("Şubelerinizin toplamı"). Tek şubelide seçici yerine şubenin adı |
| Günlük işletme, kasa, stok, kontrol listeleri, vardiya, raporlar, para, dosyalar | Kendi şubelerinin kayıtları; okur ve yazar |
| Mağaza (perakende) | Kendi mağazasında tam: ürünler, alış maliyeti, içe aktarma ve geri alma, sayım, mal kabul, stok çıkışı, onay, iç depolar ve transfer |
| Kullanıcılar, Maaşlar, Avanslar, Belgeler | Kendi şubelerinin müdür ve personeli. Yönetici hesabı görünmez; şubesiz personel yalnız işletme geneliyle |
| İşletme geneli ekranlar: ürün kataloğu, hammaddeler, reçeteler, tedarikçiler ve cari, Paraşüt, vergi, nakit planı, komisyon; işletme geneli kayıtlar | Yalnız bütün Türk lirası şubeleri onunsa. Yeni bir Türk lirası şubesi açılınca o şube eklenene kadar kapanır |
| Bütün şubelere uygulanan kayıtlar: şubesi seçilmemiş kapalı gün, ortak kontrol listesi, gider kategorileri, bildirim ve haftalık özet ayarları | Okur, değiştiremez ("Bu kayıt bütün şubelere uygulanıyor…"). Ortak listeyi kendi kafesinde doldurur (mağazada ortak liste yok) |
| Yedek, veritabanı, dönem kapanışı, günlük işler, hata kaydı, fotoğraftan okuma ayarı, sesli asistan, Claude bağlantısı, tutarlılık bulguları | Kapalı |
| Panel asistanı (yazılı) | En az bir açık kafesi varsa: kendi şubelerinin okumaları ve dokuz iş, hepsi onay kartıyla; kimsenin ücreti söylenmez ([ASISTAN.md](ASISTAN.md#şubelerle-sınırlı-yöneticinin-asistanı)) |
| Bildirimler, e-postalar, zil | Kendi şubelerinin olayları; işletme geneli olan yalnız işletme geneli onunsa ([BILDIRIMLER.md](BILDIRIMLER.md#şubelerle-sınırlı-yöneticinin-adresi)) |
| İşlem geçmişi | Kendi şubelerinin kayıtları ve kendi yaptığı şubesiz kayıtlar |
| Hesabım | Kendi hesabı; "Gördüğünüz şubeler" satırı. Şubelerini kendisi değiştiremez |
| Personelin Yardım'ı | Seçili şubesinin (yoksa şubelerinin ortak) iş türüne ve para birimine göre: kafesi olmayan yöneticide kafenin adımları çıkmaz. Üstünde müdürün işlerini anlatan "Müdür ne yapar?" kartı. Mağazasında mağazanın Yardım'ı: müdürün ve yöneticinin işleri aynı listede ([MAGAZA-STOK.md §17](MAGAZA-STOK.md#17-mağazanın-yardımı-22-aralık-2026)) |

**Kafesi olmayan sınırlı yönetici** (yalnız mağaza ya da yalnız online kanal): "Tümü"de ve online kanalında da kafe ekranları
(mal girişi, zayi, tahmini stok, tutarlılık) kapalıdır ve menüde yoktur; seçim hiçbir zaman varsayılan şubeye (Tuzla) düşmez.
Kafelerin ürün, hammadde ve reçete kataloğu, ne kafesi ne online kanalı olan yöneticinin hesabına hiç okunmaz. Kasası
AsilPOS olmayan şubelerde Ayarlar'ın AsilPOS bölümü çizilmez.

**Ana şubenin fiyatı** (panelde Fiyatlar › Şube fiyatı ve AsilPOS Uzaktan, tek kural): onu izleyen ve yöneticinin olmayan bir
şubeyi de etkiliyorsa yazılmaz ve bekleyen satırı iptal edilmez; yanıt etkilenen şubeyi söylemez (Uzaktan'da 403 `not_admin`).
Panelde o kalemde "Değiştir" ve "İptal" çizilmez. İzleyen şubelerin hepsi onunsa bugünkü onayla yazar; online kanalın onun
olması gerekmez.

**Başka şubenin de kullandığı şube ayarı** ("aynı" bağı, elle ya da kendiliğinden: kasa raporu alıcıları, komisyon, eski kasa,
çalışma takvimi): ayarı kullanan şubelerden biri onun değilse yazılmaz (`putBranchSetting`). O şubenin kendi ayarı olunca
yazar; bağı bütün şubeleri gören yönetici ayırır.

**Çalışma takvimi** (ayda açık gün, akşam saati): "Tümü"de ve online kanalda varsayılan şubeninki okunur; o şube onun değilse
şubelerinin ilk açık şubesininki (`takvimSubesi`).

### Hesap kuralı

Sınırlı yönetici yalnız kendi şubelerindeki müdür ve personel hesaplarını açar, düzenler, kapatır ve davet eder. Yönetici
hesabına dokunamaz, yönetici rolü veremez, hesabı başka şubeye taşıyamaz. Kural hedef hesap okunur okunmaz, parola
sorusundan önce uygulanır.

### Kapalı varsayılan (yazılımcıya)

- Sayfa, sunucu eylemi ve uç bir **sınıf** ister: `sube`, `isletme`, `kendi` ya da `genel` (`requireAdmin("sube")`,
  `kapsamKapisi(me, "sube")`). Sınıfsız kapı sınırlı yöneticiye kapalıdır: sayfa "Bu ekran hesabınıza kapalı"ya
  (`/panel/kapsam-disi`) gider, uç 403 döner. Açık yüzeylerin kaydı `KAPSAMLI_YUZEYLER` ve `KAPSAMLI_EYLEMLER`.
- Kapsam oturumdan kurulur ve isteğin tutucusunda durur (`src/server/auth/istek-tutucusu.ts`): eylemler `attempt` ya da
  `tutucuyla`, uçlar `kapsamliRota` ile sarılır. Tutucusuz bağlamda sınırlı yöneticinin oturumu yoktur; kütük ya da oturum
  okunamazsa kapsam "Tümü"ye düşmez, istek hata verir. Çerezsiz istekte kişi yalnız tutucudadır; kapsam önce oradan okunur.
- Asistanın hangi kanalının sınırlı yöneticiye açık olduğu tek yerdedir: `SINIRLI_KANALLAR` (`src/lib/assistant/arac-kapsami.ts`).
  Yazılı açık, ses ve Claude bağlantısı kapalı; kanal yalnız açık bir kafesi olana açılır (`asistanKanaliAcik`). Uç, pencere, alt menü,
  okuyucular ve kart düğmeleri aynı cevabı okur (`kanalAcik`). Öneriler ve kalıcı izinler kendi kapılarıyla kapalıdır.
- Asistanın her aracı `kapsam` taşır (kartınki eyleminin kaydından gelir, kayıtsızı kapalı); tek kapı `aracAcik`, liste kurulurken ve
  araç çalışırken sorulur (`src/server/ai/arac-kapisi.ts`). Yeni araç kendiliğinden açılmaz.
- Asistanın açılmış kartında işi ve şubesi açılırken, okunurken, onayda, vazgeçmede ve geri almada yeniden sorulur (planın
  her adımı da): kapsamı daralan kişi eski kartını işletemez. İsteğin kişisi henüz okunmamışsa kart da araç da kapalıdır.
- Asistanın çıktısı sınırlı yöneticide ücret alanlarını ve onları veren toplamı (gider, kâr) taşımaz
  (`src/lib/assistant/sinirli-cikti.ts`); tabloda kararı olmayan araç kapalıdır. Zayi ve eldeki stokta malzeme maliyeti ve
  stok değeri bilerek verilmez: rakam bütün işletmenin katalog fiyatından gelir; iki ekran ona aynı rakamı gösterir, sahip
  isterse asistanda da açılır. Ay özetinin toplam mal maliyeti bilerek kalır.
- Asistanın Bugün özetinde hammadde zammı ve fiyatı, reçete önerisi, eşlenmemiş ürün ve geciken hakediş satırları sınırlı
  yöneticide hiç yoktur (`sinirliGunOlgulari`), bütün Türk lirası şubeleri onun olsa da; Bugün ekranı o kişiye gösterir.
- Bilinen sınır: bütün şubeleri gören yönetici, sorusu yanıtlanırken sınırlanırsa (ya da hesabı kapatılırsa) yalnız o yanıtın
  sonuna dek, en çok bir dakika eski yetkisiyle okur; kart onayı ve sonraki sorusu yeni kapsamla çalışır.
- Serbest yazılmış kalemde (hatırlatıcı, kasadan çıkan, tedarikçi ve kategori adı) ücret kararı asistanda adla ve yazıyla
  verilir (`src/lib/assistant/kisisel-kalem.ts`, `src/lib/calc/kisi-kalemi.ts`). Türü kira ve vergi olan hatırlatıcıda ada
  bakılmaz, yalnız muhtasar düşer; türü fatura olanda yalnız açıkça kişi ödemesi yazan düşer.
- Bu karar güvence değildir, bilinen sınırları: kendi şubelerinin personelinde, hesaplarında ve vardiyasında geçmeyen
  kişinin adını kalıpsız taşıyan kalem ("Berk 5000") ve adı kayıtta bitişik, kalemde ayrı yazılan kişi ("Alican Demir", "Ali
  Can 5000") asistanda kalabilir. Panelin Hatırlatıcılar ve Kasa ekranları da ikisini ona gösterir.
- Bilinen sınır: sınırlı yönetici kendi şubesine işletme geneli bir personel giderinin tam adıyla hatırlatıcı yazarsa kalem
  asistanın listesinden düşer, yani o adda bir giderin varlığını anlayabilir; giderin tutarı hiçbir yanıtta yoktur. Koşul
  gevşetilmez: gevşerse o adı taşıyan kalem tutarıyla modele gider.
- Asistanın istemi ve araç tanımları sınırlı yöneticide ayrıdır ve hiçbir şubenin adını taşımaz
  (`src/server/ai/assistant/sinirli-istem.ts`); kendi şubeleri yalnız değişken bağlamdadır.
- Cihazdaki asistan sohbetinin anahtarı sınırlı yöneticinin kapsamının imzasını taşır (`kapsamImzasi`) ve imza her soruyla
  gider: kapsamı değişince eski sohbet gelmez, başka kapsamda yazılmış ya da imzasız geçmiş modele verilmez
  (`gecmisKapsamda`).
- Bilinen sınır: bütün şubeleri gören yönetici müdüre düşürülürse (ya da müdürün şubesi değişirse) kendi cihazında duran
  eski sohbeti açılır ve sürdürülürse modele gider; Çıkış düğmesi o kaydı siler.
- Merkezi şube koşulları verilen kapsamı kişinin şubeleriyle kesiştirir. "Tümü" bir **küme belirteci**dir, `hepsi` değil:
  karşılaştırma `tumuMu`, `kapsamIcerir` ve `kumeIdleri` ile yapılır, `=== ALL_BRANCHES` ile değil.
- Sorguda şubesiyle süzülmeyen satır (Onaylar'ın bekleyen kasa istekleri, AsilPOS'un gün sonları) okunur okunmaz `satirGorunur` ile
  süzülür; kartı ve özeti ondan sonra kurulur.
- Kimlikle açılan kayıt kendi şubesiyle denetlenir; ret metni şubenin adını ve kaydın var olduğunu söylemez.
- Yöneticiyi serbest okuyan satır (`isAdmin`, `role === "admin"`, şubesiz okuma) işaret ister:
  `// yönetici-kapsamı: <sınıf> <neden>`. Kaynak taraması işaretsiz yeni satırda düşer; bekleyen listesi boştur ve boş kalır.
- Şubesi boş olabilen her sütunun sınıfı `SUBESIZ_SINIF`'te yazılıdır (T: Türk lirası işletmesinin; G: bütün şubelere
  uygulanır, yazımı kapalı). Kayıtsız sütun G sayılır.

## Mağaza ile kafelerin ayrılığı

Mağaza (perakende) ve yurt dışı şubesi (`kimlikZorunlu`, `src/lib/sube-tipi.ts`) kafelerden ayrı bir işletmedir (22 Aralık
2026, 0.132.0): **mağazanın hesapları kafelerin verisini, kafelerin şubesiz personeli mağazanınkini görmez.**

| Kim | Kural |
| --- | --- |
| Mağazanın müdürü, personeli ve şube hesabı | Yalnız kendi şubesi. Kafelerin adı, kaydı, kişileri, tedarikçileri, ürün ve hammadde kataloğu ne ekranda ne yanıtta var; ret metni kafeyi söylemez (`gorunmeyenSubeRet`, `magazaKilidi`) |
| Kafelerin şubesiz personeli | Mağaza ve yurt dışı şubesi seçicide, "Tümü"de, adreste ve dosyalarda yok (`gorunurSubeler`; [SUBE.md](SUBE.md#personel-hesabının-şubesi-16-kasım-2026) › kural b) |
| Yalnız mağazayla sınırlı yönetici | [Şubelerle sınırlı yönetici](#şubelerle-sınırlı-yönetici) |
| Bütün şubeleri gören yönetici | İkisi de; "Tümü"de mağazanın satırında kafelerin ortak listesi yok |

Kafelerin ortak kayıtları mağazaya uygulanmaz ve mağazanın hesabına kapalıdır: "Bütün şubeler"in kontrol listesi
([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md#şubeler-16-kasım-2026)), reçete ve yeni ürün önerisi, sayım listesine kalem
eklemek ("Listeye ekle"), satışa kapalı ("Tükendi") işareti, sitenin siparişleri (`src/server/branch-features.ts` ›
`magazaHesabinaKapali`; şubelerinde kafe olmayan sınırlı yöneticiye de kapalı). Mağazanın vardiyasına yalnız mağazanın
hesapları yazılır ([VARDIYA.md](VARDIYA.md#ekran)); mağazanın kasa raporunda **Kasayı sayan** ve **Kime** de yalnız onlardır
([KASA-RAPORU.md](KASA-RAPORU.md#teslim-defteri)). Mağazanın kontrol listesi hatırlatması da yalnız onlara gider
([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md)). Şube başına alıcı seçen her bildirim ve e-posta şubenin ekibini `ekipSubeleri`
(`src/lib/sube-tipi.ts`) ile ayırır.

Yeni bir sayfa, uç ya da eylem şubeyi `listBranches`'ten değil `gorunurSubeler().subeler`'den (ad gerekiyorsa
`gorunurKutuk`) okur. `tests/magaza-hesap-gorunurluk-db.test.ts` yeni sayfayı ve yeni eylemi (sayfaların
yanındaki eylem dosyaları dahil) kendiliğinden süpürür; genel girdisi şemasına uymayan eyleme testte geçerli bir girdi yazılır.

## Kullanıcı yönetimi ve davet

**Kullanıcılar & roller**'de rol seçicisi dört rol (açıklamaları `ROLE_HINTS`; "Yönetici" seçeneği kapalı, yönetici
hesapları Yönetim konsolunda: [Yönetici hesapları](#yönetici-hesapları)); yetki tablosu dört sütun
(`ROLE_PERMISSIONS`, testle ekran ve yetenek kuralıyla aynı; İngilizcesi ve mağaza seçiliykenki satırları
`src/lib/rol-yetki-metin.ts`, [DIL.md](DIL.md) › Mağazanın sözü). Rol açıklaması formda seçilen şubeye göre yazılır. Müdür seçilince **Şube** zorunlu ("Müdürün şubesini
seçin: müdür yalnız kendi şubesini yönetir"); yönetici şubeye bağlanmaz. Davet (Kullanıcı ekle › davet
bağlantısı) aynı formdan, aynı kurallarla (`src/server/actions/settings.ts` › `createUser`). Rol değişince kişinin açık
oturumları kapanır (oturum sürümü).

## Kararlar

- **Maaş ve kişisel ücret müdürde yok** (en tutucusu). İşçilik / ciro'da yalnız haftalık ve aylık şube oranı, aylık
  ücretlerle (bir sonraki madde). Kasadan çıkanda müdür personelin kategorilerini
  seçer; **yöneticinin kategorisindeki satırın yalnız türünü ve tutarını görür**: kategorinin adı, satırın yeri (kime),
  açıklaması, fişin bilgileri (no, tarih, KDV) ve fotoğrafı ona gitmez, satırın adı "Harcama" (serbest metin kişinin
  adını ve ücretini taşır: "Selin · Kasım avansı"). Kural tek yerde: `src/lib/roles.ts` › `ownerRowAmountOnly`
  (rakamları görüp bütün kategorileri görmeyen rol), `src/lib/cash-outs.ts` › `amountOnlyRow`. Kasa'nın gün görünümü
  (satırlar, formun özeti, gün sonu bölümü) ve ay görünümü (rapor penceresi `sheetCashOutsByDate`, günlerin WhatsApp
  metni) ve WhatsApp metni veren eylemler (`submitCashReport`, `cashReportWhatsapp`) satırları
  `src/server/data/cash-outs.ts` › `cashOutsShownTo`'dan geçirir; o satırın fişini /api/foto ona vermez
  (`src/server/photo-read/rules.ts` › `receiptPhotoRules`). Kasa e-postası (alıcıları yönetici ve muhasebe) bütün
  satırla gider. Personel değişmedi: satırı Kasa'da metniyle görür, metnini düzeltme isteği açar
  ([KASA-RAPORU.md](KASA-RAPORU.md)). Sunucu da müdürün maaş, kira gibi kategoriye yazmasını reddeder: kural yazım
  yolunda (`src/server/cash-outs/write.ts` › `writeCashOut`, gerçek rol), doğrudan kayıt da Onaylar'da isteğin onayı da
  ondan geçer (Onaylar'ın kategori seçicisi ve fiş fotoğrafının okuması müdüre yalnız personelin kategorilerini verir,
  `src/server/photo-read/read.ts` › `readPhotoFor`; geri almada silinen kaydınki geri gelir). **Yöneticinin
  kategorisindeki satıra** (bağlı harcama kaydı maaş, kira gibi personelin seçemediği ya da kapatılmış bir kategoride)
  müdür hiç dokunmaz: tutarını, metnini ve türünü düzeltemez, personelin kategorisine taşıyamaz, teslime çevirip kaydı
  kaldıramaz, silemez; personelin o satır için düzeltme ve silme isteğine de karar vermez (onay da ret de yöneticinin;
  kartında düğme yok, "isteğe yönetici karar verir"). Kasa'da satır ona kilitli görünür (kilit simgesi, dokununca
  "yöneticiye haber verin"). Sunucu gerçek role bakar: düzeltme `writeCashOut`, silme ve Onaylar'daki karar
  `assertOwnerRowOpen` (`src/server/cash-outs/write.ts`); hatanın sonu "düzeltmesini ve silinmesini yönetici yapar" /
  "isteğe yönetici karar verir" (`CASH_OUT_REQUEST_TEXT.ownerRow`, `ownerReview`). Onaylar'ın kasadan çıkan kartında da
  yöneticinin kategorisinin adı müdüre gitmez ("Bağlı gider: yöneticinin kategorisi"); o satırın isteğinin kartında
  satır, personelin önerisi ve değişiklikler yalnız türü ve tutarıyla, fişi ve personelin notu ("Yöneticiye not") yok;
  günün satırları arasında o satır "Harcama", fişsiz. Olası tekrar listesi ona yalnız isteğin şubesinin, personelin
  kategorisindeki kasadan çıkan satırlarını ve harcama kayıtlarını gösterir (öteki şubenin satırı, yöneticinin
  kategorisindeki satır, maaş ve kira kaydı gitmez; `src/server/data/cash-out-requests.ts` › `cashOutCards`). Fiş
  fotoğrafının okumasındaki kopya denetimi de aynı kuralla: müdürün uyarısı ayrıntılıdır (eşleşen satırın adı, tutarı,
  günü), bu yüzden yalnız şubesinin kasadan çıkanlarına ve harcama kayıtlarına, yalnız personelin kategorisindekilere
  bakar; öteki şubenin satırı, işletme geneli (şubesiz) harcama kaydı ve yöneticinin kategorisindeki satır ve kayıt
  okunmaz (`src/server/photo-read/read.ts` › `recentReceipts`).

### Müdüre kapalı ücret ve raporlar

- **İşçilik / ciro müdüre kişisel ücretsiz.** Günlük görünüm kapalı: tek kişinin çalıştığı günün işçiliği o kişinin
  günlük ücretidir. Part-time'ın Vardiya'daki günlük ücreti (ve yemek kartı) müdürün rakamlarına hiç girmez, işçiliğin
  tutarı (₺: haftalar, ay, günlerin toplamı, Gelir-gider'le farkın notu) ona gitmez; yalnız ciro ve oran. Sebep: müdür
  Vardiya'ya yazar. Hafta part-time'ın günleriyle sayılsaydı dün için tek hücre yazıp sayfayı yenileyen müdür farkta o
  kişinin günlük ücretini okurdu (geçmiş gün kimseye bildirilmez); yazmadan da tek part-time'ın gün sayısı farklı iki
  hafta aynısını verirdi. Oran × ciro tutarı verdiği için oran da aynı kuralla: müdürün oranı tam zamanlının aylık işveren
  maliyeti ve part-time'ın aylık ek ödemesi (ikisi de Vardiya'dan bağımsız) ayın günlerine eşit bölünerek, cirosu bilinen
  günlerden; ayın satırı da ayın günlerinden (Gelir-gider'in personeli Vardiya'nın günleriyle sayılır, yöneticinin).
  Rakamlar Vardiya'dan bağımsız olduğundan müdürün geçmiş güne yazması da bir şey açmaz. Kural `can(rol, "maas")`:
  `src/server/data/iscilik.ts` › `loadLaborReport` (`wages`), `src/lib/iscilik.ts` › `withoutDayWages`.
- **Genel bakış, Şube karşılaştırma, Kaçak ve Kayıp önleme müdüre açılmadı:** işletme geneli kâr, kira ve maaşı ve
  öteki şubeleri bir arada gösteriyorlar. Müdürün şube raporları: Bugün'deki şube günü ve İşçilik / ciro.

### İki adımlı doğrulama, e-posta ve saha kuralları

- **İki adımlı doğrulama** isteğe bağlıdır (Hesabım'dan açılır; sahibin kararı, PR #154). `ADMIN_2FA_REQUIRED=1`
  iken rakam gören her rolde (yönetici, müdür; `TWO_FACTOR_ROLES`) zorunlu: kurmamış kişi girişten sonra
  kurulum ekranına gider, kurana kadar paneli kullanamaz; `ADMIN_2FA_OPTIONAL=1` acil durumda zorunluluğu kapatır
  (`src/lib/admin-security.ts` › `twoFactorRequiredFor`, metni `TWO_FACTOR_RULE_TEXT`). Personel ortak tablette
  sırayla girer; onda her zaman isteğe bağlı. Yeni cihaz uyarısı bu iki rolde, zorunluluktan bağımsız: işlem geçmişi,
  kişinin kendi adresine e-posta ve zilinin Sistem başlığı, her birinde yalnız kendi hesabının girişleri
  (`src/server/actions/notifications.ts` › `loadPanelNotifications`).
- **E-posta alıcıları** ([BILDIRIMLER.md](BILDIRIMLER.md) › Alıcılar ve hesaplar): kasa raporu ve sabah e-postası
  personel, **müdür** ve kaldırılan muhasebecinin hesabının adresine gitmez (listeler şubeler arasında ortak olabilir;
  kasa e-postası karaoke ön ödemesini, sabah e-postası işletmenin ödemelerini ve maliyetini taşır). İki liste de aynı
  kapılardan geçer (`src/lib/notify-recipients.ts` ›
  `RECIPIENT_LISTS`): kaydederken müdürün adresi reddedilir, gönderimde düşer, yönetici zilde ve kartta görür; adresi
  bir listede kalan müdür (kayıttan sonra müdüre indirilen yönetici) Hesabım'da giriş e-postasını değiştiremez. Yoksa
  eski kutusu hiçbir hesabın olmaz, gönderim onu hesabı olmayan adres sayıp yeniden gönderirdi
  (`src/server/notify/recipients.ts` › `listsWithEmail`; `src/server/actions/auth.ts` › `updateProfile`).
- **Şube kurulumu e-postası** müdür hesabının adresi olamaz (yöneticininki ve öteki şubenin
  personelininki de; `src/lib/branches.ts` › `branchEmailTaken`, `createBranch` ve `sendBranchInstall`): kurulum
  bağlantısı o adrese gider ve kasanın eşitleme anahtarını verir. Yalnız şubesiz ya da aynı şubedeki personel hesabı
  şubenin panel hesabı sayılır ([ASILPOS.md](ASILPOS.md) › Şube kurulumu). **Hesabım › AsilPOS kurulumu** kartını ve
  içindeki indirme bağlantısını da yalnız o hesap görür (bağlantının gittiği adres, şubeye kilitli personel;
  `src/lib/asilpos/kurulum.ts` › `isBranchAccount`, `src/server/asilpos/kurulum.ts` › `installForAccount`): şubenin öbür
  personeli, müdürü ve yönetici görmez.
- **Saha kitleleri:** vardiya planının kişileri, kontrol listesi ve karaoke uyarılarının personel alıcıları müdür ve
  personel (`SHIFT_ROLES`).
- **Panel asistanı** yöneticinin ve şubesi olan müdürün (21 Aralık 2026, AS1-6). Müdürün asistanı kendi şubesine kilitli,
  yalnız rolünün zaten yaptığı on üç işlemi (vardiyanın dördü, zayi / ikram, sayım, kontrol maddesi yanıtlama, karaoke sayacının
  üçü, kendi hatırlatıcısının üçü) açar, kartında tutar ve ücret yok; kontrol listesini düzenlemek yöneticinin; fiş
  fotoğrafı ve sesli sekme yok ([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.19). Personel ve şubesiz müdür reddedilir.

## Veritabanı

`users.role` text; göç `drizzle/0097_roller.sql`:

- `users_role_ck`: `role in ('admin','manager','staff','accountant')` (muhasebeci kaldırıldı ama değer eski hesaplar için
  kalır; `drizzle/0120_muhasebeci_kaldir.sql` hesapları pasif yaptı);
- `users_manager_branch_ck`: müdürde `branch_id` boş olamaz.

## Testler

- `tests/muhasebeci-kaldirildi.test.ts`: muhasebeci verilemez, hiçbir ekranı ve yeteneği yok, oturumu tanınmaz; öteki
  rollerin yetenek tablosu sabit; ekran, menü, e-posta ve asistan seçeneği kalktı; göç hesabı silmez.
  `tests/muhasebeci-kaldirildi-db.test.ts` (gerçek Postgres, `MUHASEBECI_TEST_DATABASE_URL`): göç muhasebeciyi pasif
  yapar, oturumunu ve bekleyen bağlantısını kapatır, öteki hesaplara dokunmaz, ikinci kez değişmez; muhasebeci
  giremez (yeniden aktif yapılsa da), eski çerezi geçmez; rol verilemez, eski hesap yeniden aktif yapılamaz.
- `tests/yukleme-iskeleti-rol.test.ts`: yönetici dışında bir rolün açabildiği her sayfanın yükleme iskeletindeki her
  bağlantıyı o roller açabilir (bütün sayfalar taranır).
- `tests/kapali-sube-mudur-bildirim-db.test.ts` (gerçek Postgres, `KAPALI_SUBE_TEST_DATABASE_URL`): şubesi kapanan
  müdüre Web Push (bütün konular; istek sonucu ve kontrol listesi dahil), hatırlatıcı özeti ve vardiya bildirimi gitmez;
  personeli ve öbür müdür alır.
- `tests/mudur-istek-bildirim-db.test.ts` (gerçek Postgres, `MUDUR_ISTEK_TEST_DATABASE_URL`): yeni istek yalnız karar
  verebilen müdüre gider (başka şube, bilinmeyen şube, yöneticinin kararı ve kategorisi hariç).
- `tests/roller.test.ts`: her rolün ekranları ve yetenekleri; menüdeki her öğe ↔ rol kuralı; proxy yönlendirmesi (her
  rol için birkaç yol); yetki tablosu; iki adımlı ve e-posta kuralları; **kaynak taraması**: her `"use server"`
  dosyasının dışa verdiği her eylem bir kapı çağırır (`tests/helpers/action-gates.ts`).
- `tests/gelir-gider-kisi-db.test.ts` (gerçek Postgres, `GELIR_GIDER_KISI_TEST_DATABASE_URL`; sayfanın kendisi oturumla):
  yöneticide personel hücreleri kişi kişi; kaldırılan muhasebecinin oturumu yok, sayfa ona hiçbir şey vermez. Motorun iki metni
  `tests/personel-part-time.test.ts` ve `tests/personel-asilpos.test.ts`'te.
- `tests/foto-tarama-db.test.ts` (gerçek Postgres, `FOTO_TARAMA_TEST_DATABASE_URL`): muhasebecinin köşe ipucu isteği
  uçta ve çekirdekte "salt okunur" döner; yapay zekâya istek gitmez, `ai_calls`'a satır düşmez.
- `tests/roller-db.test.ts` (gerçek Postgres, `ROLLER_TEST_DATABASE_URL`): kısıtlar; müdür öteki şubeyi okuyamaz, öteki
  şubenin isteğine karar veremez, öteki şubeye yazamaz, yöneticinin kategorisindeki kasadan çıkanı düzeltemez,
  taşıyamaz, silemez (`tests/kasa-cikan-istek-db.test.ts`: o satırın isteğine de karar veremez), o satırın yeri,
  açıklaması ve fişi ona gitmez (Kasa'nın gün ve ay görünümü, WhatsApp metni, fiş fotoğrafı; Onaylar'ın kartı
  `tests/kasa-cikan-istek-db.test.ts`), fiş okumasının kopya denetimi ona öteki şubenin, işletme genelinin ve
  yöneticinin kategorisinin kayıtlarını okumaz, Vardiya planına öteki şubenin personelini, muhasebeciyi ya da olmayan
  hesabı yazamaz (Kaydet ve Yazarak doldur; hata hesabın adını taşımaz, Vardiya ekranında o adlar yok; şubesinin
  planındaki kişiyi yazar), Onaylar kartının gösterdiği, isteğin tuttuğu fotoğrafı (geç raporun Z'si, kasadan çıkan
  isteğinin fişi) açar, öteki şubeninkini, kapatılmış kategorideki önerinin fişini açamaz (personel ve muhasebeci de
  açamaz; karardan sonra türün kuralı), şubesi pasifken oturumu yok; kaldırılan muhasebecinin oturumu yok, **bütün**
  sunucu eylemleri girişe döner ve veritabanının hiçbir tablosu değişmez; şube kurulumu e-postası müdür, muhasebeci, yönetici ya
  da öteki şubenin personeli olamaz (şube kaydı, şubenin e-postası ve kurulum bağlantısı yazılmaz).
- `tests/islem-gecmisi-db.test.ts` (gerçek Postgres, `ISLEM_GECMISI_TEST_DATABASE_URL`): Ayarlar › İşlem geçmişi ›
  Daha eski kayıtlar yalnız yöneticinin; müdür ve personel (sunucu eylemini doğrudan çağırsa da) kendi ana ekranına
  yönlenir ve kayıt almaz, oturumsuz istek girişe döner. Yönetici şube seçiliyken yalnız o şubenin kayıtlarını okur.
- Şubelerle sınırlı yönetici: `tests/yonetici-kapsami.test.ts` (saf kurallar), `tests/yonetici-kapsami-kaynak.test.ts`
  (kaynak taraması: sınıflar, işaretler, tutucu, şubesiz sütunlar) ve gerçek Postgres'te
  (`YONETICI_KAPSAMI_TEST_DATABASE_URL`) `tests/yonetici-kapsami-*-db.test.ts`: veri modeli ve yedek, oturum, konsol,
  şube seçimi, mağaza, günlük işletme, hesaplar, para, bildirimler. `tests/yonetici-kapsami-sizinti-db.test.ts` panelin
  **bütün** sayfalarını iki kafe ve iki yurt dışı mağazasıyla çizer: sınırlı yöneticide öbür şubelerin izi, adı ve kimliği
  yok; asıl yönetici ile bütün şubeleri gören yönetici aynı veriyi görür; müdür ve personelde yalnız kendi şubesinin kaydı.
- Mağaza ile kafelerin ayrılığı: `tests/magaza-hesap-gorunurluk-db.test.ts` (gerçek Postgres, aynı değişken). Mağazanın
  müdürü, personeli, şube hesabı, yalnız mağazayla sınırlı yönetici ve kafelerin şubesiz personeli bütün sayfalardan, uçlardan,
  zilden, müdürün asistan araçlarından ve sunucu eylemlerinden geçer; iki süpürme aynı aracı kullanır
  (`tests/helpers/panel-supurmesi.ts`).
- `tests/bildirim-alicilari-db.test.ts` (gerçek Postgres, `BILDIRIM_TEST_DATABASE_URL`): kasa ve sabah e-postasının
  alıcılarına müdür, personel ya da pasif hesabın adresi kaydedilmez; listedeyken müdüre indirilen hesap için
  Kullanıcılar uyarır, zil söyler, giriş e-postası listedeki adrese çevrilemez.
- `tests/iscilik-mudur-db.test.ts` (gerçek Postgres, `ISCILIK_TEST_DATABASE_URL`): müdürün İşçilik raporunda tutar ve
  günlük satır yok; dün için Vardiya'ya yazdığı ve sildiği part-time hücresinden önce ve sonra raporu birebir aynı
  (yöneticininkinde aynı hücre tam günlük ücret).
