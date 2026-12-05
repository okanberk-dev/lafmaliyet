# Yapılacaklar (ladmin)

Son güncelleme: 3 Aralık 2026. Kaynak: 25 Kasım yönetim paneli denetimi ve sahibin istekleri.

Etiketler:
- **A12 + L6 kalanı: asistan bilgisinin kalıntıları ve CI'da tazelik** (4 Aralık; dal `a12-asistan-bilgi`; 0.49.3): üretilen asistan bilgisinde ("( )", ",,", "ile değişir;,;" gibi)
  kod alıntısı kalıntıları üreticide (`knowledge-build.ts` › `tidyDropped`) temizlendi, dosya yeniden üretildi, `tests/asistan-bilgi-temiz.test.ts` kilitledi. CI'a
  "Asistan bilgisi güncel mi" adımı (yeniden üret + fark varsa düşer); derlemede üretmek yerine bu seçildi (derleme kırılmasın, yayın commit'tekiyle aynı kalsın).
- **Açılış saatleri: saatin tek yazanı panel** (4 Aralık; dal `saat-tek-yazan`, `l9-temizlik-a`'nın üstünde; 0.49.2): site #340 sitenin
  Ayarlar › Saatler'ini salt okunur yaptı; kartın Tuzla cümlesi buna göre (`hoursSourceText`), "Sitenin varsayılanına dön" kuralı
  `canResetToSiteDefault`'ta (yalnız `panel`; Tuzla `settings`'te site 400 verir). [docs/SUBE.md](docs/SUBE.md) › Açılış saatleri.
- **L9 P9-temizlik-a** (4 Aralık; dal `l9-temizlik-a`; 0.49.1): sabah e-postasının boş `forecast` yuvası ve haftalık özetin ölü
  `forecastLine`'ı kaldırıldı; çok şubeli alıcı grubunda personel belgeleri kutusu artık birleşir ve birleşen kutular
  bütün şubelerin verisinden yeniden kurulur (`mergeGroupExtras` + kaynağın `regroup`'u; konu ve başlık toplamın). S27-sade
  kullanım ölçümü ve sahibin onayını bekliyor. [docs/planlar/SADELESTIRME.md](docs/planlar/SADELESTIRME.md) › İlerleme.
- **Muhasebeci erişimi kaldırıldı** (4 Aralık; dal `muhasebeci-kaldir`; 0.49.0; göç 0120 yalnız veri): sahibin kararı "Sistemi
  muhasebeciye vermek istemiyorum". Rol verilemez, oturumu ve girişi yok, var olan hesaplar pasif (silinmedi); Muhasebe ekranı,
  menüsü, asistan seçeneği, muhasebe paketi e-postası (alıcılar, ay kapanınca gönderim, Şimdi gönder, günlük işin adımı) kalktı;
  paket indirmesi Ayarlar › Muhasebe paketi'nde. [docs/ROLLER.md](docs/ROLLER.md) › Muhasebeci rolü kaldırıldı. Kasada rol yok (kasa
  PR'ı yok). Kalan küçük de bitti (4 Aralık; dal `muhasebeci-kalinti`; 0.49.4): ekranların ölü salt okunur dalları
  (`isReadOnly`, `readOnly`), bayat yorumlar ve belgeler temizlendi; yetki tablosu aynı.
- **P5-Ş1-b: bağlı ürünü başka şubeye eklerken fiyat sabitlenir** (4 Aralık; dal `p5-s1-b`; 0.50.0; göç yok): Tuzla satarken
  bağlı ürün Marina'ya (Tuzla dışı şubeye) eklenince bugünkü fiyatı Sabitleme'nin site yolundan şubenin kendi satırı (fiyat
  değişmez); önce sitenin üyelik yanıtıyla kopyanın tazeliği kanıtlanır (taban ve şubenin fiyatı aynı değilse yazılmaz, panel
  siteyi yeniden okur). Sabitlenemezse şube eklenmiş kalır, uyarı nedene göre + İşlem geçmişi. GEÇİŞ Tuzla'nın ön koşulu
  kapandı. [docs/SUBE.md](docs/SUBE.md) › Hangi şubede satılacak.
- **P5-Ş1-c: yeni bağlı ürün Tuzla ve Marina birlikte açılınca Marina'nın fiyatı sabitlenir** (5 Aralık; dal `p5-s1-c`;
  0.50.1; göç yok): kalem açılıp bağlandıktan sonra Marina'nın bugünkü fiyatı P5-Ş1-b'nin yolundan (`pinAddedBranch`) kendi
  satırı; tazelik kanıtı bağlamanın okuduğu sitenin listesi. Sabitlenemezse ürün açılmış kalır, uyarı nedene göre + İşlem
  geçmişi. Aynı PR: sabitlenemeyince çıkan iki uyarıdan "ürünün satış fiyatıyla satıyor" iddiası kalktı. [docs/SUBE.md](docs/SUBE.md) › Hangi şubede satılacak.
- **P5-Ş1: başka şubeye eklerken fiyat şube satırına** (4 Aralık; dal `p5-s1-sube-fiyati`, `kasa-guncelleme-kucukler`'in üstünde; 0.48.0):
  bağsız ürün başka şubede satılırken bir şubeye eklenince o şubenin bugünkü fiyatı aynı işlemde kendi satırına (`sale_item_branch_prices`,
  panel, Kim "(şubeye eklenirken)"; fiyat değişmez, taban değişince şube kalır). Bağlı üründe P10 kuralı + Sabitleme (siteye yazım
  kendiliğinden değil). [docs/SUBE.md](docs/SUBE.md) › Hangi şubede satılacak.
- **#358/#359 incelemesinin küçükleri** (4 Aralık; dal `kasa-guncelleme-kucukler`; 0.47.0): kasa güncellemesinin hedefi sunucuda
  Merkez'in listesinden denetlenir (yalnız fiziksel şubeyle eşleşen, şubenin en son görülen kurulumu); "Eski kurulum" rozeti, onayda kasa
  adı ve son görülme, sabitlemede eski sürüm yok ve "kasa bekleniyor", geçmiş başlığı sonuca göre, hatada liste yenilenir, kodsuz 404
  "Uzaktan bu ucu tanımıyor". Getir: kasa 0.29, kartta "kasadaki değerin yerine geçer", belgeye ayrı panel notu.
- **PS2-Getir panel payı** (4 Aralık; dal `ps2-getir-panel`, #358'in üstünde; 0.45.0): Şube › Paket servis bağlantıları'nda Getir
  (iki gizli anahtar; kasa 0.29 ve sonrası alır, sınar, açar). Restoran kimliği Uzaktan'da. [docs/ASILPOS.md](docs/ASILPOS.md) › Getir Yemek.
- **O1: konsoldan kasa güncellemesi** (4 Aralık; dal `o1-kasa-guncelleme`, #357'nin üstünde; 0.44.0): Konsol › Lisans ve güncelleme ›
  Kasaların güncellemesi (Merkez'in satırları, Şimdi güncelle, sürüm sabitle / kaldır), Uzaktan'ın imzalı kasa ucuyla (kasa deposunun #284).
  Yalnız asıl yönetici. [docs/ASILPOS.md](docs/ASILPOS.md) › Konsoldan kasa güncellemesi. Canlıda denetim: konsolda liste geliyor mu
  (iki projede `ASILPOS_UZAKTAN_PANEL_SECRET` aynı olmalı).
- **AS1-2: asistanın toplu vardiya kartı** (4 Aralık; dal `as1-2-toplu-vardiya`, #355'in üstünde; 0.43.0): `vardiya_hafta_yaz` (aynı
  haftada birden çok kişi), `vardiya_hafta_kopyala`, `vardiya_gun_bosalt`; tek kart (değişen her hücre, kişi başı saat, part-time ücret
  farkı), tek eylem çağrısı ve tek işlem, tek Geri al, en çok 50 hücre / 20 kişi, kapalı ay korumalı. [docs/ASISTAN-ISLEMLER.md](docs/ASISTAN-ISLEMLER.md)
  § 1.7 ve § 2.3. Sıradaki: AS1-3 netleştirme ve doğrulama genel.
- **G2: güvenlik turunun kod payı** (4 Aralık; dal `g2-guvenlik`; 0.42.1): bağımsız denetim (yetki, imza, sır sızıntısı) iki bulgu verdi,
  ikisi düzeltildi: kasa açılışı bekleyen kurulum kodlarını iptal eder ve kurulumdan önce verilmiş kod başka kasaya anahtar vermez (410);
  Paraşüt dönüşü adresteki metni göstermez. Temiz bulunanlar ve doğrulanmamış iki ortam notu DEVAM.md'de. Depo görünürlüğü ve 2FA sahipte.
- **Şube açılış saatleri panelden** (4 Aralık; dal `sube-saatleri`; 0.42.0): şube sayfasında Açılış saatleri kartı (yalnız siteye bağlı
  şubede), sitenin `GET/POST /api/panel/hours` ucu (site #339) ile; tek kaynak site, panelde kopya yok. [docs/SUBE.md](docs/SUBE.md) › Açılış saatleri.
- **[Ladmin]**: yalnız panelde değişiklik.
- **[İkisi]**: panelle birlikte AsilPOS'ta da değişiklik gerekir.
- **[Sahip]**: kodla değil, ayarla ya da hesapla çözülür.

AsilPOS deposunda değişiklik gerektiren her madde sahibin onayını bekler.

## Bitenler (25 Kasım – 4 Aralık 2026)

- **ST1-6 dilim 2b (6-2): günlük işte kesinleşme, Dönemi mühürle, mühürlü dönemin notu** (5 Aralık; dal `st1-6-2b`; 0.51.0; göç
  yok): sabah işi açık dönemi olan her şubede (kimlik sırasıyla, birbirinden yalıtık) kesinleşen açılışı dondurur ve kesinleşen
  dönemi `otomatik` mühürler (`src/server/stok-defteri-gunluk.ts`); `bekliyor` hata değil, nedeni iş satırında, aynı koşuda yeniden
  denenmez; birikmiş dönemler aynı koşuda yetişir, ikinci koşu yazmaz. Eldeki stok'ta Dönem mührü kartı: yalnız yönetici, kapatan tam
  sayım yoksa basılamaz (neden kartta), onay penceresi şube, günler, yazım ve iptal yasağı, personelin sayımı ve geri alınamazlığı
  söyler; düğme açık dönemin kimliğini gönderir (çift tıklama ikinci dönemi mühürlemez); son mühürlü dönemin notu (elle /
  kendiliğinden). İş sağlığında yeni `stokDefteri` adımı ve adım notu. **Birleştirme koşulu:** kasanın `donem` metni (kasa
  0.33.2) iki şubede kurulu ve bağımsız inceleme. [plan §18](docs/planlar/surekli-stok.md), [docs/STOK-DEFTERI.md › 10d](docs/STOK-DEFTERI.md).
- **ST1-6: mührün dördüncü ön koşulu, transfer değerleme farkı** (5 Aralık; dal `st1-6-transfer-farki`; sürüm artmaz, göç yok;
  düğme ve günlük işin mühür adımı dilim 2b): alıcı gönderenden önce mühürlendiyse gönderen mühürlenirken transfer çıkışını
  alıcının saklı girişine sabitler, kendi FIFO değeriyle farkı aynı türde (`transfer_cikis`), miktarsız, `transfer-farki:` kaynaklı
  ayrı satıra ve özetin `transferDiff`'ine (sürüm 2) yazar (fark eksi ya da artı); iki şubede çıkış + giriş = 0 (istisnalar: malzeme
  bir şubede izlenmiyor ya da yeniden sayılmalı; miktarı tutmayan eş, sunucuda uyarı; yuvarlama), yürüyüş ve özdeşlikler aynı. Kesim
  seçimi yok: alıcının mührü açık gönderenin yürüyüşünü her zaman kendi kesimiyle okur (bağımsız inceleme: seçim sonucu düğmeye
  basılan güne ve karşı şubenin sayımına bağlıyordu). Fark satırı zincirde, iki mühür arasında gönderenin dönemine geç kayıtta,
  gönderenin dönemi daha uzunsa ya da sayımı sonradan silinirse ve tahmini fiyatla dondurulan girişte doğar. Mühür transfer ettiği
  şubelerin kilitlerini de alır, kilidin içinde karşı şubenin saklı satırlarına bakar. Sonrakilere: 2b'nin günlük işi okunamayan
  transferin `bekliyor`'unu döngüde denemez; 6-4/6-5 "Transfer (giden)" = `transfer_cikis − transferDiff`, fark ayrı; 6-3'e açık
  soru (yeniden mühürlenen alıcı). [plan §9.3, §18 madde 4](docs/planlar/surekli-stok.md).
- **ST1-6 dilim 2a: dilim 2'nin üç ön koşulu** (5 Aralık; dal `st1-6-2a`; sürüm artmaz, göç yok; düğme ve günlük işin mühür adımı
  ayrı PR): gelen transferin maliyeti gönderenin mühürde saklanan çıkışından (`loadSealedTransferOuts`; durdurulup yeniden başlatılan
  gönderende dilim 1 koruması kalır); mühürlü döneme mal girişi, düzeltme, transfer ve iptal reddi, panel ve kasa ucu (tek tanım
  `sealedPeriodOn`, `src/server/stok-defteri-muhurlu.ts`), yazım şubenin defter kilidini alır, mühür elle hareketlerin damgasına
  bakar; mühürlü ayın sayımı personele kapalı. Bağımsız inceleme: alıcının mührü gönderenin yürüyüşünü kendi kesimine kadar okur,
  ret iletisi çift sayıma yönlendirmez (ikinci inceleme: giriş ve düzeltmede iki yön tek metin, transferde mühürlü şube ve öbür
  şubede ne girileceği), kasaya 400 `field: "donem"`; kalan **dördüncü ön koşul** (alıcı önce mühürlenince transfer değerleme
  farkı satırı; gönderenin kapanış ayı alıcınınkinden sonra olan durum da, test E4) dilim 2b'den önce (yapıldı, yukarıda).
  [plan §18](docs/planlar/surekli-stok.md).
  - **[İkisi] Kasanın `donem` metni, dilim 2b'den önce** (kasa deposunda, sahibin onayıyla): panel mühürlü döneme tarihli kasa
    stok girişine 400 `field: "donem"` döner; kasa bugün "…girişi kabul etmedi (alan: donem)" gösterip kaydı kalıcı reddeder,
    personele ne yapacağını söylemez. Kasaya bu alan için metin gerekir; anlamı panelin giriş ve düzeltme iletisiyle aynı (o
    dönemin sayımı o günkü hareketi zaten içerir, yeniden girilmez; hareket sayımdan sonra olduysa bugünün tarihiyle girilir).
    [plan §18 madde 5](docs/planlar/surekli-stok.md).
- **ST1-6 dilim 1: sayımın kesinleşmesi ve dönem mührü** (5 Aralık; dal `st1-6-muhur`, PR #373; sürüm artmaz, göç yok; ekran düğmesi
  ve günlük iş dilim 2'de): saf `src/lib/stok-defteri/muhur.ts`, sunucu `src/server/stok-defteri-muhur.ts`, yöneticinin `sealStockLedger`
  eylemi. Bağımsız inceleme düzeltmeleri: özetin türleri ve saklanan satırlar farksız yürüyüşten, tek sayım farkı satırı = özetteki fark
  (eksiyle kapanan kalemde yeniden değerleme iki kez sayılıyordu); gönderen şubenin o günü mühürlü gelen transfer varken ve açılış hesaptan
  sonra dondurulduysa mühür yazmaz; mühür sonrası kayıt hatası kullanıcıya dönmez. Dilim 2'nin düğmesi ve kendiliğinden mührü üç şarta
  bağlı (transfer maliyeti kayıttan, mühürlü döneme yazım reddi, elle mühürde personel penceresi): [plan §18](docs/planlar/surekli-stok.md).
- **ST1-5b: azalan ve biten stok uyarısı** (4 Aralık; dal `st1-5b-uyarilar`, #348'in üstünde; sürüm 0.41.1 (özellik; 0.42.0 başka oturuma ayrıldı); göç yok): `src/lib/stok-defteri/uyari.ts`
  (durum, faturasız kural, sıralama, K9 metni), `LedgerView.alerts/thresholds`, Eldeki stok rozetleri ve özet, personelin durum listesi,
  Kritik stok kartı defterden (`loadStockAlert({ amounts })`). Kalan: zil ve sabah e-postası satırı, "kaç gün yeter", süzgeçler.
- **ST1-4c: transfer, elle faturaya bağlama, faturalı / faturasız kip** (4 Aralık; dal `st1-4c-transfer`, #343'ün üstünde; sürüm 0.41.0;
  göç 0119 yalnız ekleme): Mal girişi'nde yöneticiye Transfer (çift satır, `transfer_key`; çıkan FIFO, giren çıkanın FIFO
  maliyetiyle; iptal ikisini kapatır), mal girişinin kalemsiz elle faturaya bağlanması (`invoice_id`; kalemler gelince bağlı giriş
  düşer, `elle` bekleyeninden çıkar), şube ayarı `stok.defter.kip` (eksi bakiyenin dili, mal girişi / kasa `faturali` uyarısı).
  Gelir-gider değişmez ([docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md) §10b). Kalan küçük: formun "aynı gün + aynı malzemede fatura
  kalemi var" uyarısı. Kasa payı: kasadaki `faturali` uyarısının gösterimi (alan aynı; değeri artık kipten).
- **L6-b: CI'da personel sızıntı taraması** (4 Aralık; dal `l6b-sizinti-ci`, #342'nin üstünde; sürüm artmaz): "Tip · Lint · Test · Derleme"
  işine derlemeden sonra "Personel sızıntı taraması" adımı. `scripts/ci/personel-sizinti-ci.ts` aynı Postgres'te geçici `sizinti`
  veritabanını kurar (migration'lar, başlangıç verisi), personel hesabı ve imzalı oturum çerezi üretir, derlemeyi `next start` ile ayrı
  kapıda açar ve `scripts/personel-sizinti.ts › scanStaffLeaks` ile tarar (personel ekranlarının HTML ve RSC yükü, yönetici ekranlarının
  Bugün'e dönmesi, kaldırılan ekranlar, `/api/canli`). Kaynak testi `tests/ci-saglik.test.ts`. Başlangıç verisinde kasa raporu, istek ve
  zayi yok: o ekranların dolu hâli için elle tarama (canlı / önizleme) yine anlamlı.
- **L7 ve L5 küçükleri** (4 Aralık; dal `l7-l5-kucukler`, #340'ın üstünde; sürüm 0.40.0; göç yok): kapalı ay kilidi
  (`assertMonthOpen(tx, …)`) yazımın kendi işleminde, `donem.kapali` danışma kilidiyle (yazım paylaşımlı, kapatma/açma/karar özel;
  yarış testi `tests/donem-kapanisi-genis-db.test.ts`; kapatma kilidi en çok 5 sn bekler); kasa çekirdekleri kilidi `beforeWrite`
  kancasıyla kendi işleminde alır; ürünsüz AsilPOS satırlarının sonradan bağlanması kapalı aya dokunmaz. Personelin Kasa
  raporu'nda bildirim yokken de `#kapali-gunler` çapası. AI1'den kalan küçük yok (#340 hepsini kapsadı).
- **AI1 günlük özetin küçükleri** (4 Aralık; dal `ai1-ozet-kucukler`; sürüm 0.37.1; #333'ün bağımsız incelemesinden): ayar
  kapalıyken kayıtlı özet gizlenir, kapsam başına günde 2 deneme, uzun yanıt kesilir, "meşgul" hata sayılmaz, yanıt sınırı 3.000 token.
- **L5: Özel günler bölümü kaldırıldı, ileri tarihli kapalı günler Kasa raporu'nda** (4 Aralık; dal l5-ozel-gunler-kaldir; sürüm
  0.33.0; göç yok, veri silinmedi): menüden Özel günler kalktı, eski adres Kasa raporu'nun `#kapali-gunler` bölümüne yönlenir
  (proxy ve sayfa); yönetici ve müdür "İleri tarihli kapalı günler" kartında ekler ve siler (`saveClosedDayAhead`,
  `deleteClosedDayAhead`; formun kasası, müdür kendi şubesi); personelin "Kapalı gün bildirimlerim" Kasa raporu'nda; zil ve
  asistan bağlantıları yeni yerde (KALANLAR §4.7).
- **AS1 tasarımı: Asistan 2** (4 Aralık; dal `as1-tasarim`; yalnız belge): [docs/planlar/asistan-2.md](docs/planlar/asistan-2.md) — üç yaklaşım ve
  puanlama, sentez (var olan uyarlayıcı kataloğu → işlem sözleşmesi: resolve, dryRun, apply, verify, undo), para etkili fark, çok adımlı plan ve
  telafi, netleştirme, öneri modu, kalıcı izinler, hafıza, değerlendirme seti, 9 dalga. **Sahibe soru (önerilenle yürür):** "toplu işlem asla"
  kuralı tek kart + tam fark + tek Geri al koşuluyla açılsın mı (öneri: evet). İlk kod dalgası AS1-1 (sözleşme çekirdeği), sonra vardiya haftası.
- **G1-3: Ayarlar hızı** (4 Aralık; dal `g1-ayarlar`; 0.39.3): Günlük işler, Hata kaydı, Veritabanı ve Yedek kartları kendi yükleme
  sınırında (sayfa onları beklemez); şube kipinde firmanın modeli ve ay listesi birlikte. G1'in üç yeri tamam; Fiyatlar dördüncü aday.
- **G1-2: ürün kartı hızı** (4 Aralık; dal `g1-urun-karti`; 0.39.2): bağımsız okumalar sıra yerine aynı anda (şube listesi, şube
  fiyatları, Satıldığı şubeler ve Menüde kartları). İçerik aynı.
- **G1-1: Genel bakış hızı** (4 Aralık; dal `g1-genel-bakis`; 0.39.1): şube seçiliyken nakit planı kartı şubenin bütün verisini
  ikinci kez okumuyor (`loadAreaCashPlan` `own`); kritik stok ve onay bekleyen fiyatlar modelle aynı anda. Rakam aynı (DB testi).
- **G1: hız ölçümü** (4 Aralık; dal `g1-hiz-olcumu`; yalnız belge): [docs/planlar/HIZ-OLCUMU.md](docs/planlar/HIZ-OLCUMU.md) — canlıdan
  son 7 günün rota başına sunucu süreleri (p50, p95, sayı). En yavaş üç yer: Genel bakış (p50 477 ms), ürün kartı (446 ms), Ayarlar
  (692 ms); her biri ayrı PR, önce/sonra ölçümüyle.
- **E5: basılı gün sonu rehberi** (4 Aralık; dal `e5-gun-sonu-rehberi`; belge ve betik): [docs/Gun-Sonu-Rehberi.html](docs/Gun-Sonu-Rehberi.html)
  (kopyası `~/Downloads/Gun-Sonu-Rehberi.html`, sahip basacak) kasanın son gün sonu adımlarından (`DAY_CLOSE_STEPS`, kasa 0.24.0; 8 adım,
  şube/tarih/kapatan satırı, işaret kutuları). Yeniden üretmek: `npx tsx scripts/gun-sonu-rehberi.ts --kasa <kasa deposu> --kopya ~/Downloads/Gun-Sonu-Rehberi.html`.
- **L8: taşıma paketi ve anahtarlar belgesi** (4 Aralık; dal `l8-deploy-belgesi`; yalnız belge): [docs/DEPLOY.md](docs/DEPLOY.md) § 9 — bütün
  ortam değişkenlerinin adları ve kodda nerede kullanıldıkları, Vercel'de var/yok (değer yok), zamanlanmış işler (iki Vercel Cron, bir
  GitHub Actions), Vercel'e özgü özelliklerin taşınabilir karşılığı, sahibin taşıma adımları. Bulgu: e-posta anahtarı Vercel'de küçük
  harfle (`resend_api_key`); AsilPOS anahtarları hâlâ eski `LAFPOS_*` adlarıyla (L12'den önce yeni `ASILPOS_*` adları eklenmeli).
- **L9 küçükleri** (4 Aralık; dal `l9-kucukler`; sürüm artmaz, görünür değişiklik yok): dokuz bayat plan belgesine tarihçe notu
  (SADELESTIRME B), Bugün kartında satış tahmininin ölü satır dalları kaldırıldı (A1'in ilk parçası). İlerleme ve kalanlar
  [docs/planlar/SADELESTIRME.md](docs/planlar/SADELESTIRME.md) › İlerleme.
- **AS1-1: Asistan 2 sözleşme çekirdeği** (4 Aralık; dal `as1-1-sozlesme`; 0.39.0; göç yok): işlem sözleşmesinin tek kaynaklı üst
  bilgisi (`src/lib/assistant/op-contract.ts`: risk, kapsam, roller, eylem, geri alma, para etkisi), kayıt (`src/server/assistant-ops/contract.ts`,
  yalnız onay tarafı), kartta "Para etkisi" (vardiya hariç), tek Geri al çekirdeği (`src/lib/assistant/plan-steps.ts`: telafi, ters sırayla geri al,
  8 adım / 50 kayıt), katalog testi (yeni sunucu eylemi ASISTAN-ISLEMLER.md'de sınıflandırılmadan eklenemez). Sıradaki AS1-2 vardiya haftası.
- **L9: sadeleştirme envanteri** (4 Aralık; dal `l9-sadelestirme-envanter`; yalnız belge): [docs/planlar/SADELESTIRME.md](docs/planlar/SADELESTIRME.md)
  (kaldırılan özelliklerin kalıntıları, bayat plan belgeleri, 224 birleşmiş uzak dal, 1.750+ satırlık dosyalar, sade ekran adayları ve sıra).
  Sonraki küçük PR'lar oradaki sırayla; dal silme ve mal siparişi kararı sahipte.
- **L6: CI'da şema ve göç tutarlılığı** (4 Aralık; dal `l6-ci-saglik`; sürüm artmaz): CI'ın "Tip · Lint · Test · Derleme" işine testlerden önce
  "Şema ve göç tutarlılığı" adımı (`drizzle-kit generate` göç üretirse düşer). Asistan bilgisinin güncelliği zaten `tests/panel-asistani.test.ts`'te
  (derlemeden önce düşer); üretim derleme komutu dal bekçisiyle bağlı olduğu için değiştirilmedi. **Kalan L6-b:** personel sızıntı taramasının
  (`scripts/personel-sizinti.ts`) CI'da çalışan sunucuya karşı koşması: geçici veritabanı + tohum + personel oturumu + `next start`; CI süresi
  ~2–3 dk artar, ayrı iş.
- **L7: dönem kapanışı genişledi** (4 Aralık; dal `l7-donem-kapanisi-genis`; sürüm 0.33.0; göç yok): kapalı aya panelden stok sayımı, Satışlar ay
  bilgisi ve satırları (eşleştirme dahil), kasa raporu (yazma, silme, sayım kilidi, banka POS'u, ÖKC) ve kapalı gün işareti / bildirimi / onayı
  reddedilir (`assertMonthOpen`); kasanın imzalı gün paketi kabul edilir ([docs/DONEM-KAPANISI.md](docs/DONEM-KAPANISI.md) §2a).
- **ST1-4b: kasadan mal girişinin panel uçları** (4 Aralık; dal `st1-4b-kasa-ucu`, #332'nin üstünde; sürüm artmaz: kasa tarafı gelene dek
  görünür değişiklik yok; göç yok): `GET /api/panel/pos/stok/malzemeler` (fiyatsız) ve `POST /api/panel/pos/stok/giris` (imzalı, şube denetimli,
  tutar alınmaz, `anahtar` tekrarı tek kayıt, dakikada 12); panelin eylemiyle ortak yazım çekirdeği `src/server/stok-girisi.ts`
  ([docs/ASILPOS.md › Kasadan mal girişi](docs/ASILPOS.md#kasadan-mal-girişi-st1-4b)). **Kasa payı** (pencere, kuyruk) kasa hattına; kalan panel
  ST1-4c: transfer, elle faturaya bağlama, faturalı/faturasız kip.
- **ST1-4a: faturasız mal girişi ve düzeltme** (4 Aralık; dal `st1-4-mal-girisi`; sürüm 0.33.0; göç 0118 `stock_entries`, yalnız ekleme):
  Stok › Mal girişi (personel bugüne, tutarsız; yönetici geçmiş gün, tutar, düzeltme, iptal), Eldeki stok ve Geçmiş dönem girişleri sayar,
  `client_key` tekrarı tek kayıt. Gelir-gider mal maliyeti değişmez ([docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md) §10a). Kalan **ST1-4b**:
  transfer, kasa/Uzaktan uçları (`POST /api/panel/pos/stok/giris`), elle faturaya bağlama, faturalı/faturasız kip.
- **AI1 Katman 2: içgörülerin günlük yapay zekâ özeti** (4 Aralık; dal `ai1-gunluk-ozet`; sürüm 0.33.0; göç yok): Genel bakış'ta gün ve kapsam
  başına bir kez, sayfa gönderildikten sonra (`after`), Claude Haiku 5.5 ile 3-4 cümle; `integration_state` › `icgoru.ozet`'te saklanır,
  aylık 1 $ ve günlük 8 çağrı sınırı, Ayarlar › Fotoğraftan okuma › İçgörü özeti ile kapanır; yalnız notların metni gider
  ([docs/ICGORULER.md](docs/ICGORULER.md) › Günlük özet). Kalan AI1: Asistan'a "bugünün içgörüleri", nakit / tükenen / saatlik içgörüler.
- **L3: ay sonu tahmininde hedef kâr, zil ve haftalık özet** (4 Aralık; dal `l3-hedef-kar-zil`; sürüm 0.31.0; göç yok): kartın
  başlığında yöneticiye "Hedef kâr" (kapsam başına, KDV hariç, her ay aynı; `settings` › `aySonuHedef`; işlem geçmişine satır),
  zarar beklenirken yöneticinin zilinde satır (10.000 ₺'lik basamakla) ve haftalık özette "ay sonu tahmini" maddesi
  ([docs/planlar/ay-sonu-tahmini.md](docs/planlar/ay-sonu-tahmini.md) §19 PR-3 ve PR-4). L3 bitti.
- **EX1 PR 12: nakit planının kart komisyonu Gelir-gider'in kuralıyla** (4 Aralık; dal `ex1-pr12-nakit-komisyon`; sürüm 0.30.1; göç
  yok): kasa raporu yolunda banka kartı × şubenin ayın POS oranı (`posRatesOf` → `model.posRateAt`), yemek kartı hakediş kesintisi
  `MEAL_CARD_CUT` %6 ayrı; POS ayı yolu eski formülle. Sahibin sorusu (yemek kartı komisyonu faturayla mı, kesintiyle mi; KALANLAR §6.3)
  önerilen "kesinti" ile yürüdü; "fatura" derse `MEAL_CARD_CUT` 0 yapılır.
- **EX1 PR 11d: kapanış mührü sürümlü yuvarlamayla** (4 Aralık; dal `ex1-pr11d-kapanis-muhru`; sürüm artmaz): `PeriodCheck.yuvarlama: 2`
  (yeni mühür `kurus`), alanı olmayan eski mühür `surum1Kurus` ile karşılaştırılır (`sealRounding`, `sealTotal`); `closed-period.ts`
  yasak testinin izin listesinden çıktı. EX1'in kod adımları bitti (PR 16 isteğe bağlı, sahibe sorulmadan yapılmaz).
- **EX1 PR 13: "maliyet eksik" bayrağı** (4 Aralık; dal `ex1-pr13-maliyet-eksik`; sürüm 0.30.1; göç yok): `MonthSales.costIncomplete`
  (reçeteli eşleşme yok, tahmini satır var); Satışlar'da uyarı, Genel bakış / zil uyarısı, çalışma kitabının Satış sayfasında not. Rakam
  değişmez; ölçümde etkilenen ay yok (ex1-olcum §5).
- **EX1 PR 11b: satış, AsilPOS, ModPOS ve MCP yuvarlamaları `money.ts`'e** (4 Aralık; dal `ex1-pr11b-satis-asilpos`, 11a'nın üstünde;
  sürüm 0.30.2; göç yok): 18 dosyada düz `Math.round(x × 100) / 100` ve yerel `r2` / `round2` → `kurus`; yerel tamsayı kuruş yardımcıları
  (`diffs`, `prefill`, `modpos/compare`, `modpos-gunler`) → `toKurus`; `mcp/answers/common.ts › r2` artık `kurus`'un adı. İzin listesinden
  "PR 11b" satırları çıktı. Kalan EX1: 11d (kapanış mührü, en son), 12–16.
- **EX1 PR 11a: kasa, cari ve harcamalarda düz yuvarlama kopyaları `money.ts › kurus`'a** (4 Aralık; dal `ex1-pr11a-kasa-cari`; sürüm
  0.30.1; göç yok): 37 dosyadaki `Math.round(x × 100) / 100` ve yerel `r2` / `round2` kaldırıldı (`cari/balance.ts › round2` artık
  `kurus`'un adı), yasak testinin izin listesinden "PR 11a" satırları çıktı. Fark yalnız yarım kuruş eşitliklerinde (karakterizasyon
  `tests/ex1-pr11-karakterizasyon.test.ts`); ölçüm: canlı kopyanın 2.199 saklı para değerinin hiçbiri eşitlik değil, kapalı ay farkı 0.
- **EX1 PR 14: Aylık Alımlar iç denetimi onarıldı** (4 Aralık; dal `ex1-pr14-alimlar-denetim`; rakam değişmez, sürüm artmaz): denetim
  fark satırı yuvarlanmadan önce ham tutarla; motorun mal alımı − mal kategorilerinin faturaları, kalem kalem sınıflandırmanın
  (`goodsPart`) beklenen farkıyla açıklanmıyorsa Mal maliyeti hücresine not; fark satırının notunda ham tutar.
- **EX1 PR 6: tek kaynak, bit düzeyinde aynı** (4 Aralık; dal `ex1-pr6-tek-kaynak`; rakam değişmez, sürüm artmaz): birim ekonomi
  `engine.ts › priceEconomics` (priceProduct, toplu fiyat, şube fiyatı ve asistanın fiyat önizlemesi bunu çağırır), Gelir-gider
  yıl toplamı `pnlYearValue` + `NO_YEAR_TOTAL` (ekran ve çalışma kitabı aynı işlev), fatura kaynağı `INVOICE_SOURCES` /
  `ESKI_AKTARIM_KAYNAGI` (şema ve doğrulama enum'ları; göç yok), `safeDiv` → `ratioOrZero`. Eşitlik `tests/ex1-tek-kaynak.test.ts`.
- **EX1 PR 15: tohum ve uyumluluk kodunun yeri** (4 Aralık; dal `ex1-pr15-tohum-yeri`; sürüm artmaz): `fire-defaults.ts`
  `src/lib/`'ten `scripts/`'e (yalnız tohum ve testi kullanıyordu); kullanılmayan `normalizePosName` silindi, tohum eşleştirme
  anahtarını `posMatchKey` ile yazar (yalnız yeni tohumlanan boş veritabanında anahtar biçimi değişir; canlıya etkisi yok).
- **EX1 PR4: test adları davranışı söyler** (4 Aralık; yalnız test ve belge, sürüm artmaz): test adları ve mesajları eski tablonun hücre
  adreslerini değil davranışı söyler; başlangıç verisi değişkenleri `baslangic`, `malzemeler`, `model`, `kayit` olur; testlerin her seferinde
  yeni veri kümesi alması için `baslangicVeriKumesi()` yardımcısı eklendi; `docs/YEDEK.md` § 12'ye "Dışa aktarım sözleşmesi" (sekme sırası,
  dondurma, yıl sütunu, toplam blokları) yazıldı. Geçen test sayısı değişmedi.
- **4 Aralık gece birleştirmesi** (sahip: "her şeyi main'e gönder"): kasa #269 K7 (0.19.0) birleşti; kasa #270 (0.19.1), #271 (0.20.0),
  #272 (0.21.0), #273 (0.21.1) ve panel #314 (0.31.0), #315 (0.32.0), #318 (0.32.1), #319 (0.32.2), #320 (0.32.3) main'e uydurulup
  hazırlandı, CI sonrası birleşir (KALANLAR §4.1 madde 1).
- **FİYAT-EKRAN: Fiyatlar'da seçili şube, Hemen varsayılanı, aramada ikinci ad** (3 Aralık; PR #311; sürüm 0.29.0; sahibin isteği
  "Fiyatlar › Şube fiyatı'nda Tuzla seçiliyken Marina görünüyor"): Şube fiyatı, Eski fiyattan satılanlar ve Geçmiş sekmeleri seçili
  şubeyi açar (Tuzla kendi adıyla listede); şube fiyatı penceresinde varsayılan "Hemen"; aramada sitenin ve kasanın adı da eşleşir
  ("tea" → Çay), kartta ikinci ad görünür.
- **POS-KİMLİK: gün sonu satırının satış kalemi kimliği** (3 Aralık; PR #313; sürüm 0.28.0; göç 0117; kasa payı kasa #268): AsilPOS
  gün sonu satırındaki isteğe bağlı `saleItemId` eşleştirmede ilk adım; boysuz satır iki boylu kalemde M'ye gitmez; kimlik
  `pos_daily_sales.sale_item_id`'de saklanır. GEÇİŞ Marina panel kipinin ön şartı.
- **3 Aralık PR numaraları** (aşağıdaki maddelerin): P7-a #302, P7-b #303, TUT-1 PR-1 + PR-2 #304, TUT-1 PR-6 panel #306, AI1-a
  küçükleri #308, Dependabot cross-spawn #309, EA-9.4 #297, TUT-1 PR-7 #310, EL1 PEL-3 #305, PEL-4 #307, PEL-5 #312; asistan
  kurulum düzeltmesi #301; KALANLAR devri #300.
- **EL1 PEL-5: telaffuz sözlüğü, maliyet ayrıntısı, saklama, aydınlatma metni, kurulum betiği düzeltmesi** (3 Aralık; dal
  `el1-pel5-telaffuz`; sürüm 0.27.0; [docs/ASISTAN-SES.md](docs/ASISTAN-SES.md) › Telaffuz sözlüğü, Saklama, Aydınlatma metni,
  Ayarlar › Asistan, Kurulum betiği): sabah işi panelin adlarından (şube, işletme, kategori, ürün, hammadde) yalnız alias'lı
  `.pls` üretir; özet aynıysa ElevenLabs'e hiç çağrı yok, farklıysa tek sürüm ve yalnız panelin ajanının sözlük bağı (telefon
  ajanına yazma kapısı); kapalıyken atlanır, hatası işi bozmaz (`integration_state` `asistan.telaffuz`, göç yok). Maliyet
  kartında gün / kişi / kanal kırılımı ve 100 USD eşiğine yakınlık (ay sonu tahmini; yeni dış çağrı yok). Saklama sınırı
  `saklamaSiniri` ile kilitli (90 gün; ses saklanmaz). Aydınlatma metni tek kaynak (`src/lib/asistan-kvkk.ts`), Ayarlar ›
  Asistan'da ve sesli asistan sekmesinde. Kurulum betiği: var olan ajanın dil modeli ve ses modeli yalnız `--llm` / `--tts`
  ile değişir; ajan adımı düşünce kalan yetim araçlar yeniden kullanılır; `DURDU` satırında ElevenLabs'in kısa iletisi.
  **[Sahip]** Yayından sonra kurulum betiği gerekmez (sözlük sabah işiyle gelir); ancak `ELEVENLABS_API_KEY` kısıtlı
  olduğu için ElevenLabs'te anahtara **Pronunciation Dictionaries: yazma** izni verilmeli (yoksa adım her sabah `hata`,
  yalnız `body.telaffuz`'da görünür); betik yeniden çalıştırılırsa önce `--kuru`.
- **EL1 PEL-4: asistanın eksik okuma araçları ve Onaylar'a fiyat önerisi** (3 Aralık; dal `el1-pel4-araclar`; sürüm 0.26.0;
  [docs/ASISTAN-SES.md](docs/ASISTAN-SES.md) › Rol matrisi, Fiyat önerisi): 10 okuma aracı (`gelir_gider`, `faturalar`, `receteler`,
  `kacak_kayip`, `hammadde_stok`, `zayi`, `onaylar_bekleyen`, `hatirlaticilar`, `ozel_gunler`, `neden_dustu`; mevcut okuma işlevlerini
  ince sarar, `src/server/asistan-ses/ek-araclar.ts` + `ek-okuyucular.ts`) ve tek yazma aracı `fiyat_onerisi` (yalnız Onaylar'a öneri
  satırı, fiyat değişmez; göç 0116 `fiyat_onerileri`, yalnız ekleme; Onaylar'da yöneticiye "Fiyat önerileri" bölümü: "Ürünü aç" /
  "Okundu"). Rol `can()` ile (reçete ve kaçak yalnız yönetici; gelir-gider ve faturalar yönetici + muhasebeci; stok, zayi, onaylar,
  hatırlatıcılar, özel günler, fiyat önerisi yönetici + müdür kendi şubesi). İzin listesi: ad + tutar yalnız Paraşüt faturaları ve
  kira / fatura hatırlatıcıları (yöneticiye); gerisi sayı. `nakit_plani` bu kanala alınmadı (maaş ödemeleri; `PANELDE_KALAN`), kişi
  bazında kayıp önleme yok, "neden düştü"de saat kırılımı yok (kasa göndermiyor). Panel asistanı ve Claude bağlantısı değişmedi.
  **[Sahip]** Canlıda araç tanımı için kurulum betiği yeniden çalıştırılır (önce `--kuru`); girdisiz araçların gövde şeması #301'de.
- **EL1 PEL-3: sağ panoda sesli ve yazılı asistan sekmesi** (3 Aralık; dal `el1-pel3-arayuz`; sürüm 0.25.0;
  [docs/ASISTAN-SES.md](docs/ASISTAN-SES.md) › Ekran): Panel asistanının panosunda "Sesli asistan" sekmesi (birlikte, yerine değil);
  görünürlük oturum ucunun kurallarıyla aynı (`gorunum.ts` › `sesliSekmeKarari`, `oturum.ts` › `oturumIzni`; personel hiç, deneme
  modunda yalnız yönetici ve deneme şubesi); `@elevenlabs/client` 1.37.1 (tam sürüm) yalnız görüşmede yüklenir; yazılı varsayılan,
  bas-konuş yalnız mikrofon ayarı açıkken, 10 dakikada kapanır; istemci araçları `sayfaAc` (rolün açabildiği panel yolu),
  `formDoldur` (kaydetmez; parola / PIN / gizli alan yok), `kartiGoster`; kurulum betiği bu üç aracı ajana bağlar; CSP'de yeni uç
  yok (imzalı adres = websocket), ses işleme modülleri `public/asistan-ses/`'ten (script-src gevşemedi). **Ertelenen (PEL-3b):**
  dosya ekleme (belge okuma), müdür ve muhasebeci için pano (deneme kapalıyken). **[Sahip]** Yayından sonra kurulum betiği bir
  kez yeniden çalıştırılır (önce `--kuru`): üç istemci aracı ve istemin 9. kuralı ajana yazılır.
- **TUT-1 PR-7: tahmini stok ve Kaçak raporu şube başına** (3 Aralık; dal `tut1-pr7-stok-sube-basina`; sürüm 0.24.0; [docs/STOK-TAHMINI.md](docs/STOK-TAHMINI.md)):
  `STOCK_ESTIMATE_BRANCH` kalktı; geçiş günü seçilmiş her AsilPOS kasası (Tuzla, Marina) kendi sayımı, satışı, zayisi, faturası ve online siparişiyle
  aynı kuralla tahmin eder; eşik formun şubesine yazılır; "Tümü"de şube sorulur; asistanın `stok_tahmini` aracı `sube` alır. Göç yok; Marina'nın rakamı aynı.

- **EA-9.4: gelen İADE e-faturası, satış carisi ve tedarikçi ayrımı** (3 Aralık; dal `ea-9-4-iade-efatura`; sürüm 0.23.0; tamlık denetimi
  S-19; sitenin #318'i): gelen İADE e-faturası (gider faturası yolunda `isSalesReturn`, e-fatura yolunda `shouldImportEInvoice`) zaten
  gider ve indirilecek KDV sayılmıyordu; değişmedi. Yeni: satış iadesinin göndereni (`salesReturnSender`, `mapping.ts`): müşteri kartı ya da
  sitenin ürünü → satış carisi; Tedarikçiler'de kartı olan ya da panelde faturası bulunan (vergi no ya da ad; `invoicedFrom`) → tedarikçi;
  ikisi de değilse GİB kuralıyla satış carisi.
  Kayıt `integration_state` › `parasut.returns` girdisinde isteğe bağlı `sender`, `senderBy`, `eInvoiceId` (eski girdi satış carisi
  sayılır; göç yok); gider faturası yolunun göndereni sonraki çalışmalarda da kalır, içeri alınan belgenin `ei:` girdisi gider faturasının
  girdisine katılır (iki kez sayılmaz). Paraşüt sayfası
  tedarikçiden geleni ayrı uyarıyla gösterir (elle incelensin; eksi tutarlı fatura girilince düşer), satış iadesi notu ciro ve satış
  KDV'sinin sitedeki sipariş iadesiyle düştüğünü ve kontrol edilmesi gerektiğini söyler; eşitleme özetinde "N tedarikçiden iade
  e-faturası gider sayılmadı, kontrol edin". Tutar hiçbir yere yazılmaz. **İnceleme sonrası:** uyarı yalnız eksi faturayla
  kapanmıyor: satırda "Kapat" (yönetici, `dismissSupplierReturn`; girdide `dismissedAt`/`dismissedBy`, işlem geçmişine yazılır, geri
  alınır), metin eksi faturanın yalnız mal gerçekten tedarikçiye geri verildiyse girileceğini söyler; reddedilen ve içeri alınmadan
  arşivlenen İADE listelenmez (saklanan `ei:` girdisi de çıkar); `invoicedFrom` farklı geçerli vergi nolu aynı adı, "Paraşüt
  tedarikçisi"ni ve eksi kayıtları saymaz; yeniden içeri alınan iade (yeni gider faturası kimliği) e-fatura kimliği ya da tam numara +
  tarih + tutarla tek satır (`returnKeys`); satış iadesi notu kafe satışında ciro düştü demez. Liste yazımı kilitli (`updateReturnLog`).
  **Sonra:** docs/PARASUT.md §2a ve §6'ya not (#294 birleşince).
- **AI1-a küçükleri** (3 Aralık; dal `ai1a-kucukler`; sürüm 0.22.1): marjı düşen ürünlerin şiddeti eşiğe oranla (ürün sayısı değil);
  yükleyicinin veritabanı testi (`tests/icgoruler-db.test.ts`: şube seçimi, veri yok, online kanal, yalnız okur). Kasa satırlarının bütün
  geçmişten okunması kaldı: geçen yılın aynı günleri kıyası için gerekli (docs/ICGORULER.md).
- **TUT-1 PR-6 (panel payı): geride kalan kasa sürümü uyarısı** (3 Aralık; dal `tut1-pr6-geride-kalan-kasa`; sürüm 0.22.0;
  [docs/ASILPOS.md › Kasanın sürümü](docs/ASILPOS.md#kasanın-sürümü-tut-1-3-aralık-2026)): bağlantı sorusunda `ksurum` ve `kbuild`, şubenin
  satırına yazım, zilde "<Şube> kasası eski sürümde" (derleme kanalınkinden eski ve kanal iki günden eskiyse). Kasa 0.13.0 (kasa deposunun PR 263) gönderir.
- **TUT-1 PR-1 + PR-2 (panel): WhatsApp metni tek kaynak ve bayat bilgiler** (3 Aralık; dal `tut1-panel-whatsapp-bayat`; sürüm 0.21.1;
  docs/planlar/tut-1-tutarlilik.md F1, F2, F4, F5, F12, F14, F15): sunucuda tek işlev `src/server/cash/whatsapp.ts` (Günden güne,
  kayıtlı rapor yolu, kaydın yanıtı), Günden güne'de Zayi & ikram; AsilPOS gününde "Yazarkasa Z raporu" ve fotoğraf adları; asistanın
  "Tuzla eski kasada" bilgisi, e-postalarda yedek "Marina" adı, Teslim defteri metni. **Sonraki:** kasada "WhatsApp için kopyala" bu
  biçime (kasa PR-3), PR-6 panel payı (geride kalan kasa uyarısı), PR-7 (tahmini stok şube başına).
- **P7-b: şube fiyatı formlarında Geçerlilik seçimi** (3 Aralık; dal `p7b-gecerlilik-secimi`; sürüm 0.21.0; tasarım
  docs/planlar/k5-p7-tasarim.md §5): Hemen / Yarın 05:00 (gerçek günüyle, gece "Bugün") / Başka an; üç formda ortak bileşen
  `src/app/panel/urunler/fiyatlar/effective-choice.tsx`, saf kural `resolveEffective`. Varsayılan değişmedi (Yarın 05:00).
- **P7-a: AsilPOS Uzaktan'ın fiyat ucu** (3 Aralık; dal `p7a-uzaktan-fiyat-ucu`; sürüm 0.20.0; sahibin isteği "Uzaktan'da da fiyat
  değişsin, iki yönlü"; [docs/ASILPOS.md › Uzaktan'ın fiyat ucu](docs/ASILPOS.md#uzaktanın-fiyat-ucu-p7-a)): `POST /api/asilpos/uzaktan/menu`
  (`oku`, `fiyat`), `ASILPOS_UZAKTAN_PANEL_SECRET` ile imzalı, kasa anahtarı 403; panelde etkin yönetici e-postası; sitesiz kalemde her
  şubede (Tuzla dahil) şube fiyatı satırı, Marina'da siteli kalemde önce site, Tuzla'da siteli kalemde taban (yalnız Hemen, etkilenen şube
  onayı); özetle çakışma (409), `requestId` ile yeniden gönderim. Göç yok. **Sonraki:** P7-b (formda Hemen / Yarın 05:00), kasa K5-a/b
  (Uzaktan ekranı), sitede ana şube için zamanlı fiyat (Tuzla'da siteli kalem).
- **Dependabot #5: cross-spawn 7.0.6 → 7.1.0** (3 Aralık; dal `dependabot-cross-spawn-7-1`; yalnız kilit dosyası, geçişli bağımlılık; açık yalnız Windows'ta toplu dosya çağrısında, panel Vercel'de Linux): sürüm artmaz.
- **AI1-a: Genel bakış'ta kurallı içgörüler, yapay zekâsız** (2 Aralık; dal `ai1-icgoruler`; sürüm 0.18.0; sahibin isteği "panelde içgörüler, çok
  maliyeti olmayan"; [docs/ICGORULER.md](docs/ICGORULER.md)): Genel bakış'ta "İçgörüler" kartı (en önemli 5, "Tümü" ile hepsi) ve Bugün'de
  yöneticide en önemli 3'ün kısa hâli. Saf hesap `src/lib/calc/icgoruler.ts` (eşikler tek yerde `ICGORU_ESIK`), yükleyici `src/server/data/icgoruler.ts`
  (yalnız okur), kart `src/app/panel/icgoruler-card.tsx`. Ciro bu hafta ↔ geçen hafta ve geçen yılın aynı günleri, fiş sayısı ve ortalama fiş,
  ödenmez / ikram oranı, art arda eksi kasa farkı, zayi / ciro, personel / ciro (yalnız oran), maliyet oranı artan ve marjı düşen ürün; Tuzla ve
  Marina ayrı, şube seçicisine uyar, veri yoksa sessiz. Yapay zekâ, dış servis, ortam değişkeni ve göç yok. **Sonraki:** Katman 2 (günde bir kez
  yapay zekâ sabah özeti; panelin Anthropic anahtarı yenilenmeyi bekliyor), nakit akışı / tükenen / saatlik yoğunluk içgörüleri, Asistan'a "bugünün içgörüleri".
- **EL1 PEL-2: asistan kurulumu, oturum ve görüşme kaydı (varsayılan kapalı)** (2 Aralık; dal `el1-pel2-kurulum`; sürüm
  0.17.0; [docs/ASISTAN-SES.md](docs/ASISTAN-SES.md)): `scripts/elevenlabs-setup.ts` (ElevenLabs JS SDK; tekrar çalıştırılabilir,
  tek yazma kapısı telefon ajanına yazmayı durdurur, önce/sonra özeti, `--kuru`, gizli değer yalnız `--gizli-cikti` dosyasına;
  webhook yalnız ajan düzeyinde), `POST /api/asistan-ses/oturum` (personel hiçbir koşulda; deneme modunda yalnız yönetici ve
  deneme şubesi; kişi başı günlük sınır veritabanında; imzalı adres + belirteç), `POST /api/asistan-ses/webhook` (SDK imzası,
  yalnız panelin ajanı, conversation_id ile tekil, döküm yalnız rol + metin + araç adı), kapının ikinci kilidi, göç 0114
  (`asistan_oturumlari`, `asistan_gorusmeleri`; yalnız ekleme), Ayarlar › Asistan, Asistan görüşmeleri ekranı (90 gün; günlük
  işte temizlik), CSP `connect-src` ElevenLabs. PEL-1 küçükleri: `menu_durumu` ve `vardiya` açıklaması bu kanala özel,
  süzgeçte ölü `notlar` / `aciklama` çıktı. **[Sahip]** Birleştirmeden sonra betik canlı hesapta (önce `--kuru`), Vercel'e
  `ELEVENLABS_PANEL_AGENT_ID` ve `ELEVENLABS_WEBHOOK_SECRET` (sensitive değil), yeniden yayın. Sıradaki: PEL-3 (sohbet ekranı).
- **P10: ürün kartında menüden kaldır, kategori ve görünen ad** (2 Aralık; dal `p10-menuden-kaldir-kategori`; sürüm 0.17.0;
  [docs/SITE-MENU.md](docs/SITE-MENU.md) › Ürün kartı › Menüde): "Menüde" kartı; bağlı üründe menüden kaldır / geri koy
  (`archived`), müşteriye görünen ad (`name`) ve menü kategorisi (`categoryKey`) önce siteye, yanıtla kopya, satış kalemi ve
  işaret; bağsız üründe ve sitesiz şubede panelin kaydı. Göç 0114 (yalnız ekleme, `sale_items.menu_removed_at`; kopyada
  BEGIN…ROLLBACK denendi). "Bu şubede satılmasın" (tek şubeden kaldır) Menüde kartında, bağlı üründe Tuzla dahil; son
  şubede reddedilir; fiyat bağı kuralı (Tuzla'dan çıkarma ve Tuzla satmazken ekleme öbür şubelerin kendi fiyatı varken).
- **EL1 PEL-1: asistan araç arka ucu çekirdeği, kapalı** (2 Aralık; dal `el1-pel1-cekirdek`; sürüm artmaz, kullanıcıya dönük değil;
  sözleşme [docs/ASISTAN-SES.md](docs/ASISTAN-SES.md), plan `lafmaliyet-ekler/el1-elevenlabs-plan.md` §10): `src/server/asistan-ses/`
  (imzalı oturum belirteci `AGENT_SESSION_SECRET`, kapı: `X-Agent-Secret` sabit sürede, kişi veritabanından yeniden okunur, rol
  matrisi `can()` ile, müdür yalnız kendi şubesi, araç başına hız sınırı, zod; herhangi biri düşerse 403 "bu işlem için yetkin yok"),
  `POST /api/asistan-ses/arac/[ad]` (dar ilk sürüm: 13 okuma aracı, mevcut tanımlar sarılır; ödemeler ve tedarikçi ayrıntısı,
  maaş, fiyat yazma ve yazma aracı yok), bayrak (üç ortam değişkeni + Ayarlar `asistan.settings`, varsayılan kapalı; değilse
  404), yanıtta makine değeri + "12.450,50 ₺", enjeksiyon
  kırpma ve kişisel alan maskeleme, ElevenLabs araç JSON'u üreten betik (`scripts/elevenlabs-araclar.ts`, ağ yok), İşlem geçmişinde
  "Asistan (adına: kişi)" sesli / yazılı (`via` metin, göç yok). Kişi başı ücret ve kullanıcının yazdığı serbest metin bu kanala
  gitmez (beşinci tur, dar sürüm): `odemeler` ve `tedarikci_ozeti` (nakit planı dahil) bu kanalda yok, Panel asistanında kalır;
  Bugün'ün Ödemeler satırı yalnız sayı, kasa raporu notu ve kasa çıkışı yok; ortak süzgeç (`bicim.ts`) not / açıklama alanlarını ve
  kasadan çıkan tutarı (ve ondan geri hesaplanabilen kasa akışını) her araçta düşürür; gün sonunun kasa sayımı yalnız kasa farkı
  ve durumu (açılış zinciri de yok); ay özeti yalnız ciro, mal maliyeti, toplam gider, kâr ve marj, yıl kipi ay ay ciro, gider,
  kâr; hatırlatıcılar sayı ve saat; ElevenLabs açıklamaları dar çıktıyla uyumlu. Panel asistanı ve Claude bağlantısı
  değişmedi. Sıradaki: PEL-2.
- **M-A3: panelde görünen eski adlar ve kasa menü yolları, derin bağlantı** (2 Aralık; dal `m-a3-gorunen-eski-adlar`; sürüm 0.16.1; sahibin isteği #10 "lafmaliyet yazan yerler
  Asil yönetim paneli olsun"; menü yönetimi A3 + M-A4'ün kalanı): yalnız görünen metin ve belge, eski ad DEĞERLERİ (adresler, ortam değişkenleri, saklanan anahtarlar, iç değerler,
  günlük satırları, kasa sözleşmesi) aynen. Kalan "ladmin" ve "lafmaliyet" yazıları (konsol yönergeleri, kasa açılışı, e-posta alt notu, Yardım, asistan istemi ve bilgisi) "Asil yönetim
  paneli"; AsilPOS'ta gösterilen yollar kasanın ekran adlarıyla (`src/lib/asilpos/kasa-yollari.ts`: "Yönetim › Site ve Asil paneli", "Ayarlar ve yedek › Şube kimliği", "Yazarkasa POS › Gün sonu
  (banka)"; "Entegrasyon" ve kalkmış "Eski kasa dönemini çek" yok); `docs/ASILPOS.md` ve asistan bilgisi güncel. Derin bağlantı: kasa ve Uzaktan "Asil yönetim panelinde aç" ile `/panel/urunler?kalem=`,
  `?site=` ve `?sube=` gönderir; Ürünler sayfası ürünün kartına ya da Site menüsüne yönlendirir, bulunamazsa not (`src/lib/urun-baglantisi.ts`, `src/server/urun-baglantisi.ts`). Koruma:
  `tests/gorunen-adlar.test.ts`, `tests/urun-baglantisi.test.ts`, `tests/urun-baglantisi-db.test.ts`.
- **KALANLAR: GEÇİŞ Marina takvimi** (2 Aralık; dal `kalanlar-gecis-marina`; yalnız belge): Marina geçiş dönemine alındı;
  3 Aralık gece denetimi, sabah "Panele geçişi dene", 09:13 rapor ve "Panel'e al", ≈ 5 Aralık GEÇİŞ Tuzla KALANLAR §4.5, §4.8, §5'e yazıldı.
- **TERİM-1: teknik terimler sade Türkçe, açıklama balonu** (2 Aralık; dal `terim-1-sade-adlar`; sürüm 0.16.0; sahibin isteği "Karma nedir bu?
  Bu tarz terimleri basitleştir ya da üstüne gelince açıklar şekilde yap"; [docs/TERIMLER.md](docs/TERIMLER.md)): yalnız görünen metin, iç değerler
  (kip `site`/`karma`/`panel`, API, kasa sözleşmesi, günlük yazımı) aynen. Menünün kaynağı kartı: "Karma'ya al" → "Geçiş dönemine al", "Panel'e al" →
  "Menüyü tamamen panelden al", "Siteye geri al" → "Menüyü yine siteden al" (sitesizde "…kasadan al"), "Panelin istediği" → "Panelde seçili olan", "Kasanın
  uyguladığı" → "Kasada şu an geçerli olan", geçiş raporunun sayı adları kendini anlatır. Yeni `Terim` bileşeni (`src/components/ui/terim.tsx`; masaüstünde
  üzerine gelince, telefonda dokununca, klavyede odakla açılır, Esc kapatır, `aria-describedby`) ve tek kaynak sözlük `src/lib/terimler.ts`; `npm run asistan:bilgi`
  sözlükten `docs/TERIMLER.md` üretir (asistanın bilgisine girer). Terimli ekranlar: Menünün kaynağı, Hesap kuralı sürümü (sürüm seçicisi "Sürüm 2 · tek kuruş"),
  Eldeki stok (sürekli stok, FIFO, ortalama maliyet, Bekleyen girişler), Paraşüt çarpan, Kasa (kör sayım, devir, yazarkasa), Kayıp önleme, İşlem geçmişi.
  **Sonraki:** PR açıklamasındaki envanter tablosunun "sonraki" satırları (Z no, kümülatif, zayi/ikram, KDV'li alt başlıklar vb.).
- **GEÇ-Marina-b + c: şube fiyatı aynası her çekmede, site kopyası değişince menü işareti** (2 Aralık; dal
  `gec-marina-bc-ayna-isaret`; sürüm 0.15.0; [docs/ASILPOS.md](docs/ASILPOS.md) › Kasanın menü ucu › Sitenin kopyasının
  aynası): sitenin her çekmesinde bağlı kalemin şube fiyatı `sale_item_branch_prices`'a `source = 'site'` ile (yalnız
  değişen satır; panelin satırı hiçbir yolda ezilmez ve silinmez, aynı andaki sitenin satırı bir milisaniye sonrasına;
  Tuzla ve sitesiz şube yazılmaz; sitenin listesinde artık olmayan satır anı geçmiş olsa da silinir, boş liste (bağlamada ve
  yazımın yanıtında kalemin satırı yoksa da) silmez; yazımın yanıtı site saatini ilerletir; bağlanan kalemin satırları bağlamayla aynı işlemde), adı
  `sale_items.name`'e; sitedeki kategori, sıra ve sitenin kategorileri değişince yalnız ilgili şubelerin işareti (aynı
  işlemde, P4 taşıyıcısı işlemden sonra). Şube fiyatı ve kalem yazımının yanıtı da aynalar. Göç yok, kip değişmez (iki şube
  `site`). Kasanın geçiş raporundaki Marina fiyat farkı engeli kalkar (GEÇİŞ Marina'nın son kod ön şartı).
- **KALANLAR 2 Aralık öğleden sonra durumu** (2 Aralık 14:45; dal `kalanlar-2ara-oglen`, yalnız belge; [KALANLAR.md](KALANLAR.md)): 04:45'ten
  sonra birleşenler (panel #280–#287 ve #289, kasa #253–#255, site #326–#333, lafmobil #43–#48), veri işleri (hesap kuralı sürüm 2 ve 3
  Aralık'tan, Vercel anahtarları), açık işler (panel #284, #288; kasa #256, #257), yeni sıra (EL1, GEÇİŞ Marina, P10, MK4-b), sahibin
  yeni istekleri (#118–#125), alt oturum ve otomatik devam kuralları işlendi.
- **P4: menü işareti siteye ve Uzaktan'a taşınır** (2 Aralık; dal `p4-menu-isaret-tasiyicilari`; sürüm 0.14.0;
  [docs/ASILPOS.md](docs/ASILPOS.md) › Kasanın menü ucu › İşaretin taşıyıcıları): `touchBranchMenu` şubenin işaretini oynatınca
  yanıttan sonra (Next `after`) siteye bağlı şubede `POST /api/panel/menu/mark {branch}` (site S1, `KARAOKE_SYNC_SECRET`) ve
  `ASILPOS_UZAKTAN_PANEL_SECRET` tanımlıysa `POST /api/uzaktan/menu-isareti {sube, isaret}` (kasa K3, #244). 5 sn zaman aşımı, hata
  yutulur ve tek günlük satırı; şube başına ilk tur 1 sn, turlar arası en az 10 sn; Tuzla ve Marina ayrı. Test
  `tests/menu-isareti-tasiyici.test.ts`. **[Sahip]** Vercel'de Asil yönetim panelinin ve AsilPOS Uzaktan'ın projelerine aynı değerle `ASILPOS_UZAKTAN_PANEL_SECRET`
  (en az 32 karakter, sensitive değil); girilene dek yalnız site yolu (A) ve 10 dakikalık bağlantı sorusu (C) çalışır.
- **Hesap kuralı sürümü metni** (2 Aralık; dal `hesap-kurali-metni`; sürüm 0.12.1): Ayarlar › Hesap kuralı sürümü açıklamasındaki
  "Muhasebe paketi bu kurala henüz geçmedi" cümlesi kalktı (EX1 PR 11c, #276 ile paket ve çalışma kitabı motorun yuvarlanmış değerini
  kullanıyor). Yalnız metin; rakam değişmez.
- **ST1-AI: stok paketi 2, fatura kalemine yapay zekâ önerisi** (2 Aralık; dal `st1-ai-fatura-kalemi-onerisi`; sürüm 0.12.0;
  [docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md) §6a): Bekleyen girişler'deki eşleşmeyen / çarpan / birim kalemine ve Paraşüt'ün bekleyen
  ürününe hammadde (yalnız panelin listesinden), paket çarpanı, birim fiyat, güven ve gerekçe önerisi; önce Claude Haiku 5.5, şema geçersiz,
  ret, güven düşük ya da aday yoksa bir kez Claude Opus 5.5 (efor medium, sunucu tarafı yedek model). Onaysız yazım yok: **Uygula**
  Paraşüt `saveProductLink`'i saklı önerinin değerleriyle çağırır (fiyat onayı akışı aynen), **Yok say** kartı kaldırır, **Hepsini tara**
  sırayla sorar. Kalem başına bir kez (`invoice_line_suggestions`, göç 0113, yalnız ekleme), günlük sınır 80 çağrı (`ai_calls` feature
  "kalem"), Ayarlar › Fotoğraftan okuma › Fatura kalemi önerisi (varsayılan açık). Testler `tests/fatura-kalemi-ai.test.ts`,
  `tests/fatura-kalemi-ai-db.test.ts`. Gelir-gider, stok değerleri, kapalı aylar ve kasa sözleşmeleri değişmedi.
- **SE6-panel: kasa bağlantı yanıtına şube özellikleri** (2 Aralık; dal `se6-baglanti-ozellikler`; sürüm artmadı, ekranda görünen değişiklik yok;
  [docs/ASILPOS.md](docs/ASILPOS.md) › Şube özellikleri): `GET /api/panel/pos/baglanti` yanıtına yalnız ekleme olarak
  `ozellikler: { garson }` (imzadaki kasa anahtarının şubesinin garson özelliği; şube bulunamazsa alan yok). Kasa tarafı (Ş-E6) `false`
  gelince masa çağrısı zilini, şeridini, rozetini ve Uzaktan özetindeki çağrıları gizler; alan gelmezse bugünkü davranış. Yanıtın geri
  kalanı, `surum` özeti, `platform`, `menu`, `modpos` ve günlük satırı aynen. Göç yok.

- **ST1-5a: stok paketi 1** (2 Aralık; dal `st1-5a-stok-paketi`; sürüm 0.11.0; [docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md) §8–§10): Eldeki stok'ta
  ağırlıklı **ortalama birim maliyet** ve son giriş fiyatı (çıkış FIFO, yalnız gösterim); eksik sayımda başlatma iletisi "Kasım 2026 sayımı
  N / M kalem; kalanlar boş" ve yönetici onaylı, geri alınabilir **Kalan kalemleri 0 say** (`zeroRemainingCounts`, `undoZeroFill`);
  **reçetesi olmayan sayılan malzemeler** uyarısı; **Faturaları şimdi çek** (`pullInvoicesNow`, mevcut Paraşüt eşitlemesi, hız sınırı
  2 dk); şube ayarı **Faturayla stok girişi** (`stok.defter`, tarihli, varsayılan açık, yalnız şubeye fatura geliyorsa görünür) ve
  kapalıyken Bekleyenler'de "Stoğa ekle bekliyor" + satır satır / toplu kabul (`acceptInvoicesToStock`, `stock_invoice_accepts`); **Geçmiş
  dönem** ekranı (`/panel/sayim/gecmis-donem`, ST1-6c: iki tam sayım arası beklenen / sayılan / fark, satış ay ay `sales_lines`'tan,
  salt okur); Sayım ekranında "Bu ayın sayımı ay sonunda yapılır" notu ve "Geçen aydan doldur" açıklaması. Göç 0112 (iki küçük yalnız
  ekleme iz tablosu). Gelir-gider, Stok sayımı tutarları, kapalı aylar ve kasa sözleşmeleri değişmedi. Sıradaki: ST1-4 (faturasız giriş), ST1-5b.

- **MK4-c: eski kasa veri yükleme ekranları kalktı** (2 Aralık; dal `mk4c-eski-kasa-yukleme-kaldir`; sürüm 0.9.0; sahibin 2 Aralık isteği,
  [docs/planlar/modpos-veri-aktarimi.md](docs/planlar/modpos-veri-aktarimi.md) §5.4'ün yalnız ekran kısmı): Satışlar'ın eski kasa ürün
  listesi dosya yükleme ve yapıştırma kartı ile "Ayı temizle" (yerinde salt okunur `LegacyListNote`), Ayarlar › Eski kasa geçmişi
  (içe aktarma, önizleme, Geri al; kartın "kasaların aldığı" satırı dahil) ve Site menüsü › Eski kasa adları (toplu uygulama ve geri
  alma) kaldırıldı; yalnız o ekranların kullandığı sunucu eylemleri, saf yardımcıları ve testleri de gitti. Veri (sales_lines,
  modpos_import_days, modpos_imports), kasaya giden uç (yanıt gövdesi eski kodla bayt aynı: `tests/mk4c-modpos-gunler-bayt-db.test.ts`),
  okumalar, rakamlar ve kapalı ay çıpası aynen; göç yok, veri silinmedi. Satışlar, Genel bakış, Tutarlılık, Yardım, asistan kılavuzu
  ve belgelerdeki "yükleyin" metinleri güncellendi; `docs/MODPOS-API.md` ve `docs/modpos-kasa-foyu-api.md` `docs/arsiv/`'e taşındı.
  Kaldırılan eylemlere eski sekmeden gelen istek Next'in eylem bulunamadı yanıtına düşer ve "Panel güncellendi" der. "Aday" listesi
  (silinmedi, b4'e): `pos-paste.ts` ayrıştırıcıları, `MODPOS_NAME_LIST` + `planRenames`, `noteModposKasa` yazıcısı,
  `listModposImports`, `assertShownScope`, `compare.ts`, `loadModposFallback`, Kasaya işle (eski kasa fiyat işareti). Sıradaki: MK4-b2.

- **MK4-b1: panelde eski kasa metinleri sade "Eski kasa" diline** (2 Aralık; dal `mk4b1-eski-kasa-metinleri`; sürüm 0.8.2, yalnız
  metin: veri, uç ve rakam değişmedi; [docs/planlar/modpos-veri-aktarimi.md](docs/planlar/modpos-veri-aktarimi.md) §5.1):
  kasa adı değişmezi tek yerde (`src/lib/asilpos/kasa-adi.ts`, `ESKI_KASA`; yalnız gösterim etiketi, veritabanına ve kasaya giden
  hiçbir değer değil; hâl ekleri `kasaHal`, `kasaIc`), ekranlar, Ayarlar › Eski kasa geçmişi, Site menüsü "Eski kasa adları",
  Günlük işler "Eski kasa verisi (kaldırıldı)", muhasebe paketi "Kasa Z no / Kasa Z toplamı", asistan istemi ve okuma araçları,
  `docs/*.md` ve `npm run asistan:bilgi`; Kasa gün görünümünde "Eski kasa kaydı" ve "Panelde yazılan rapor" (ladmin yazısı gitti),
  Karşılaştırma bölümü, "farklı" rozeti ve uyarı kartları (föy uyarıları, belgede olmayan alanlar, ham XML, gün açıkken alındı)
  kalktı. `src` altında yorum dışı satırda "ModPOS" yok (tek istisna fotoğraf okuma istemleri; `tests/modpos-gorunmez.test.ts`).
  Sıradaki: MK4-b2 (tablolar, kopya, çift yazma).

- **EX1 PR 10-b: sürüm 3'te kapanmış ayın personeli korunur, metinler** (2 Aralık; dal `ex1-pr10b-surum3-koruma`; sürüm 0.14.1,
  rakam değişmez): Maaşlar'ın yazan eylemleri (`saveStaff`, `endStaff`, `deleteStaffVersion`) kişinin hâlini işlem başında alır,
  yazdıktan sonra aynı işlemde karşılaştırır (`src/server/staff-legal-lock.ts`; saf kural `src/lib/calc/legal-lock.ts`): kapanmış bir
  sürüm 3 ayının yasal bordrosunun maliyete giren alanları (brüt, işveren payları, maliyet; motorla aynı `legalCumPrev` /
  `legalPayslip`, aynı matrah başlangıcı) ya da kişinin o ayki girdisi değişecekse UserError, işlem geri alınır. Kapalı ay yoksa hiçbir şey okunmaz; kaba ön eleme motorsuz, şüphelide motor yüklenir
  (`yasalBordroAt`, `firstSalesMonthOf`, `payrollSettings`; işaret `costs.kapaliAySurum3`). Sürüm 1/2 kapalı ayda bugünkü gibi.
  Ayarlar kartının sürüm 3 önizlemesi personel giderini söyler; Maaşlar'ın kesinti notu, kişi penceresi ve SGK oranı cümleleri sürüm 3
  ayında bordro kuralını söyler (SGK oranı yönlendirmesi sürüm 3 aylarını saymaz); Gelir-gider'in işe başlama ayı uyarısı önce dönemin
  açılmasını söyler. `settings-client.tsx`'in "o oranla hesaplar" cümlesi #284'ün dosyası olduğu için değişmedi; `docs/*.md`
  değişmedi (asistan bilgisi #284'le çakışmasın). Testler `tests/surum3-kapali-ay.test.ts`, `tests/surum3-kapali-ay-db.test.ts`.

- **EX1 PR 10: hesap kuralı sürümü 3, personel maliyeti yasal bordrodan** (2 Aralık; dal `ex1-pr10-personel-bordrodan`; sürüm
  0.13.0, rakam değişmez: hiçbir ayda sürüm 3 seçili değil): `payroll.ts`'e tek saf işlev `legalPayslip` (net, ay, yıl içi
  kümülatif matrah; `payslipFromNet`, nakit planıyla aynı) ve `legalCumPrev`; motor `yasalBordro` (sürüm ≥ 3) ayında tam zamanlı
  kişinin `staffCost`'unu `legal` bağlamıyla alır (tam ay bordrosu, Gelir-gider gün oranıyla ölçekler; kümülatif yılbaşında sıfır,
  kişinin ilk ayından: işe başlama ayı, boşsa şubesinin ilk satış ayı ve hücre uyarısı; önceki ayların bordrosu yalnız kümülatif
  için). Maaşlar'ın Brüt'ü aynı işlevden (`model.legalInputOf`), SGK oranları sürüm 3 ayında salt okunur "Bordro kuralından".
  Veri kümesine bordronun saklı ayarı (`payrollSettings`). Part-time, `DEFAULT_SETTINGS.isverenSgk` ve golden değişmedi (golden
  personel bloğu ve B9 "sürüm 1" diye etiketlendi). Yeni `tests/personel-bordro-surum3.test.ts`; ölçüm betiği
  `scripts/olcum/ex1-pr10-personel.ts` (salt okur). Etkinleştirme ayrı veri adımı, sahibin onayıyla (Aralık tutarı ölçümden).

- **EX1 PR 11c: muhasebe paketi ve çalışma kitabı motorun yuvarlanmış değerinden** (2 Aralık; dal `ex1-pr11c-paket-motor`; sürüm 0.8.3,
  iç düzenleme, rakam değişmez): `src/lib/muhasebe/paket.ts` ve `src/app/api/export/workbook.ts`'in yerel `r2` / `round2`'si kalktı;
  ikisi `money.ts`'in `ayKurus` / `ayToplam`'ından (yeni `surum1Kurus` sürüm 1 dalı) ayın kuralıyla yuvarlar, sürüm bayrağı motorun
  yeni `tekKurusAt(ay)`'ı (paket `PackageData.tekKurus`). Sürüm 1 aylarında iki dosyanın bütün sayı hücreleri eski kodla bit
  düzeyinde aynı (eski kodla üretilmiş `tests/fixtures/paket-kitap-surum1.json`); sürüm 2 ayında Gelir-Gider hücreleri motorun
  değeri, yıl sütunu ve bütün TOPLAM'lar tamsayı kuruşta (`sumKurus`). Kopya yasağının izin listesinden iki dosya çıktı. Yeni
  `tests/paket-kitap-yuvarlama.test.ts`; PR 9 fikstürleri `tests/helpers/tek-kurus-fikstur.ts`'e taşındı. Göç yok, canlıda hiçbir ay
  sürüm 2 değil. İnceleme düzeltmesi: Aylık Alımlar'ın mal maliyeti sürüm 2'de motorun yuvarlanmış mal alımından; ekranın Gelir-gider
  yıl sütunu da kitapla aynı `aylarToplami`'dan. Sürüm 2 etkinleşmeden önce: Gelir-gider kartlarının yıl toplamı (`yearTotals`) ham
  toplam, ona da bakılacak. Sürüm 2'nin etkinleştirilmesi ayrı veri adımı, sahibin onayıyla. Sıradaki: EX1 PR 10.

- **SA-1: şube ayrımı 1, yeni kaydın şubesi ve açılış öncesi kayıtların toplu ataması** (2 Aralık; dal `sa1-yeni-kaydin-subesi`; panel 0.8.4;
  [docs/SUBE.md › Yeni kaydın şubesi](docs/SUBE.md#yeni-kaydın-şubesi-2-aralık-2026), denetim `sube-ayrimi-denetim-2-aralik.md` PR-1):
  "Tümü" seçiliyken ve birden çok etkin fiziksel şube varken yeni gider, sabit gider, yatırım, ödeme hatırlatıcısı, Aylık harcamalar ve cari
  "gider yaz" şubeyi **sorar** (sessiz "İşletme geneli" yok; yalnız açıkça seçilince), tek etkin fiziksel şubede kayıt o şubeye yazılır;
  sunucu da aynı kuralı uygular (`costBranchDefault`, `checkedBranch`, `currentExpenseBranch`), asistan "Tümü"de şubeyi sorar. Paraşüt'ten
  gelen yeni faturada tedarikçinin varsayılan şubesi hesabın şubesinden önce gelir. Yeni **Ayarlar › Açılış öncesi kayıtlar** (yalnız
  yönetici): sonradan açılan şubenin açılış gününden önceki şubesiz sabit gider, yatırım, harcama ve hatırlatıcıyı kayıt kayıt listeler,
  işaret kutusuyla ilk açılan şubeye atar (tek işlem, işlem geçmişine eski → yeni, toplu kimlikle Geri al; kapalı dönem harcaması
  atlanır; açılış ayında başlayan sabit gider, tarihsiz ya da tarihi okunamayan yatırım işaretsiz gelir, nedeniyle; Tümü'nün rakamı değişmez). Göç 0111: şubesiz kasa harcamasını kasa satırının şubesine eşitler. Sabit giderler'de
  durdur sonrası başka kalemin düzenle penceresinin öncekinin değerini gösterdiği canlı gözlem **gerçek ekranda yeniden üretilemedi**
  (pencere koşullu bağlanıyor, her yol önce `editing`'i boşaltıyor; anahtar tek başına etkisiz): önlem olarak pencere alan kimlikleri `useId`
  (gizli Activity kopyasıyla çakışmaz), sayfa gizlenirken pencereler kapanır, `editorKey` kalem anahtarı kaldı. **Kök neden doğrulanmadı;**
  canlıda tekrar görülürse tarayıcıda `document.querySelectorAll('input')` ve Activity ağacı bakılacak. Testler `tests/yeni-kayit-sube*.test.ts`, `tests/sube-toplu-atama*.test.ts`. Sıradaki: şube ayrımı PR-2 (işletme geneli
  kayıtlar şube görünümünde yalnız not), PR-3 (kayıt defterleri ve görünüm işareti).

- **SA-2: şube ayrımı 2 ve 3, şube seçiliyken işletme geneli kayıtlar yalnız not ve kayıt defterleri** (2 Aralık; dal `sa2-sube-secili-yalniz-sube`; panel 0.10.0;
  [docs/SUBE.md › İşletme geneli kayıtlar](docs/SUBE.md#işletme-geneli-kayıtlar-şube-seçiliyken-yalnız-not-şube-ayrımı-2-ve-3-2-aralık-2026), denetim
  `sube-ayrimi-denetim-2-aralik.md` PR-2 ve PR-3): `ortak_gider` alanı **İşletme geneli kayıtlar** oldu; "Yalnız not" kipinde (varsayılan,
  muhasebeci dahil; bütün alanların varsayılanı artık "Yalnız şube") işletme geneli hatırlatıcı/ödeme, fatura, faturasız borç, harcama, sabit gider ve yatırım
  şubenin listesine, toplamına ve sayısına girmez, yerinde tek satır "N işletme geneli kayıt · Tümü'de" (Ödemeler, Faturalar, Tedarikçiler,
  Nakit planı, Komisyon; zilde tek satır); "Tutarla göster" bugünkü davranış. Okumalar tek işleve bağlı (`sharedShownFor`): `loadUpcoming`,
  `loadModel` (Faturalar, dışa aktarım), `loadSupplierLedger`, `loadAreaCashPlan`, `loadPurchaseLots`, `loadRecentPaid`, `heldCounts`,
  `loadInvestments`, `loadFixedForReminders`, `loadCariExport`, Paraşüt sayıları, bağlantı ve asistan (`odemeler`, `tedarikci_ozeti`).
  Şube kipinde İşlem geçmişi, Son gönderimler, zilin kapalı gün satırları, sayım uyarısı yalnız şubenin kaydı; Tutarlılık bulguları "N bulgu ·
  Tümü'de"; sabah e-postasının şube grubu yalnız kendi şubesinin kalemi (`digestItemInGroup`); şube seçicinin altında ve telefon üst
  çubuğunda "N ekran firma geneli · Hesabım" işareti. Göç yok. Testler `tests/sube-secili-yalniz-sube.test.ts`,
  `tests/sube-ayrimi-ortak-db.test.ts` ("IZ-ORTAK"), eski testlerin yeni kurala göre güncellenmesi. Sıradaki: canlıda sahibin hesabındaki
  tercihlerin kontrolü (hepsi zaten "Yalnız şube").

- **MK4-b tasarımı: ModPOS'un görünen izleri ve verisinin panele alınması** (1 Aralık; dal `mk4b-modpos-veri-tasarim`; yalnız belge,
  [docs/planlar/modpos-veri-aktarimi.md](docs/planlar/modpos-veri-aktarimi.md) ve
  [envanter eki](docs/planlar/modpos-veri-aktarimi-envanter.md)): ModPOS tablolarını okuyan 11 ve yazan 3 yol, görünen "ModPOS" metninin
  304 satırı dosya:satır ile; bulgu: Gelir-gider'in eski ayları, Satışlar ve Analiz bu tabloları okumuyor, okuyanlar kasaya giden uç, Kasa
  ekranı, Komisyonlar ve ay yedeği açık şubenin ay rakamı. Hedef üç yeni "eski kasa" tablosu (kopya; `cash_reports` kapalı ayı oynatırdı),
  göç içi denetimli kopya, çift yazma, doğrulama (uç bayt eşit, bütün kapalı aylar kuruşu kuruşuna), PR planı b1–b4, MK3 denetim listesi ve
  sahibe 6 soru. Sıradaki: MK4-b1 (görünen metinler). Kod ve veri değişmedi.

- **EX1 PR 9: sürüm 2, motorda tek kuruş politikası** (1 Aralık; dal `ex1-surum2-tek-kurus`; sürüm 0.8.1, iç düzenleme: Ayarlar'da
  sürüm 2 seçilmedikçe rakam değişmez; [docs/AYARLAR.md](docs/AYARLAR.md) §7, [docs/KOMISYON.md](docs/KOMISYON.md) §6,
  [docs/hesap-sozlesmesi.md](docs/hesap-sozlesmesi.md) §12): `createModel › tekKurus(ay)` (sürüm ≥ 2) ile Gelir-gider'in
  hesaplanan her hücresi kuruş, bölüm / gider / kâr `sumKurus`; şube-ay POS komisyonu (kartsız dahil) kuruş, "Tümü" Σ şube;
  `posNet` byDay olmayan dalı net kuruş, KDV = ciro − net; kasadan gelen pay tutardan türer (H7); Satışlar'ın kartsız ay
  komisyonu `dagit` ile Gelir-gider'in tutarını satırlara böler. Sürüm 1 aylar bit düzeyinde aynı (çıpa ve golden değişmedi;
  eski beklentiler "sürüm 1" başlıklı); ara değerler ham (zincir testi). Yeni `tests/tek-kurus-surum2.test.ts`. **PR 11c gelmeden
  sürüm 2 etkinleştirilmez** (muhasebe paketi ve çalışma kitabı yıl sütunu değişmedi); etkinleştirme ayrı veri adımı, sahibin
  onayıyla. `docs/hesap-sozlesmesi.md` değişti: **kasa deposunda eş PR gerekli** (SHA sabiti). Sıradaki: EX1 PR 10.

- **ST1-3: sürekli stok, fatura girişi** (1 Aralık; dal `st1-3-fatura-girisi`, panel 0.8.0; [docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md)):
  açık dönemli şubede şubenin faturalarının hammaddeye bağlı kalemleri başlangıçtan itibaren faturanın gününde, kendi birim
  maliyetiyle FIFO partisi olarak girer (elle girilen ya da Paraşüt; iade faturası çıkış, en yeni katmandan; faturanın şubesi
  değişince açık dönemde taşınır). Süzgeç ve toplama sorgusu stok değerlemesiyle **tek yerde**
  (`queryLotRows` / `stockLotLineWhere`, `purchase-lots-query.ts`); parti eşitliği veritabanı testinde. "Bekleyen girişler"
  yedi tür: hammaddeye bağlı değil, faturanın şubesi seçilmedi, çarpan onayı bekliyor (ya da reddedildi), kalemler okunmadı,
  elle girilmiş (kalemsiz) fatura, birimi çevrilemedi, geç gelen fatura (bilgi; §8.3). Eldeki stok başlangıç / giren / düşen /
  eldeki; hareket geçmişinde fatura kaynağı. §8.4: elle fatura Paraşüt'e bağlanınca bir kez girer (çift yok); mal girişi tarafı
  ST1-4'te. Saf `src/lib/stok-defteri/giris.ts`, okuyucu `src/server/data/stok-defteri-giris.ts`; testler
  `tests/stok-defteri-fatura.test.ts` ve `tests/stok-defteri-fatura-db.test.ts`. Göç yok; Gelir-gider, Stok sayımı, Tahmini
  stok ve kapalı aylar değişmedi. Sıradaki ST1-4 (faturasız giriş).
- **EX1 PR 8: hesap kuralı sürümü altyapısı** (1 Aralık; dal `ex1-hesap-kurali-surumu`; sürüm 0.7.0, iç düzenleme, rakam
  değişmez; [docs/AYARLAR.md](docs/AYARLAR.md) §7): ay bazlı yeni ayar `hesapSurumu` (tamsayı 1..3, taban 1; `CALC_VERSION_KEY`).
  Ayarlar › Hesap kuralı sürümü kartı (yalnız yönetici; `saveCalcRuleVersion`): yalnız "şu aydan itibaren", geriye dönmez
  (önceki aydan küçük ve sonraki kayıtlı sürümden büyük değer reddedilir), kapalı aya düşen giriş `closedMonthIn` ile
  reddedilir, kaldırınca taban (1) döner. Motor `hesapSurumuAt(ay)` ile okur, hiçbir kural bakmaz. Göç yok. Kapalı ay çıpası
  ve golden değişmeden yeşil; yeni `tests/hesap-kurali-surumu.test.ts` ve `tests/ay-ayarlari-db.test.ts` ek testleri.
  Sıradaki: EX1 PR 9 (sürüm 2, motorda tek kuruş politikası; etkinleştirme ayrı veri adımı, sahibin onayıyla).
- **ST1-2: sürekli stok, satış düşüşü** (1 Aralık; dal `st1-2-satis-dususu`, panel 0.6.0; [docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md)):
  açık dönemli şubede gün sonu ürün satırları × satış günündeki reçete (§5.7'nin üç kuralı; `recipe_versions`; o gün boşsa
  sonradan yazılan ilk reçete), fire payı
  (ürüne özel fire, Ambalaj istisnası, ayın oranı), zayi / ikram / hazırlanıp iptal (tek kaynak kuralı) ve kasadan geçmeyen
  online (yalnız siteye bağlı şube) FIFO'dan düşer; HİZMET ve eski ürün düşmez, bağlanmamış ve reçetesiz satır "bekleyen
  satış". Eldeki stok başlangıç / düşen / eldeki ve malzemenin hareket geçmişi (`?malzeme=`). "Yeniden sayılmalı" malzemenin
  düşüşü bakiyeye karışmaz. Saf `src/lib/stok-defteri/cikis.ts`, kaynak sorguları `src/server/data/stock-sources.ts`;
  Marina çapraz denetimi ve `recipe_items` yazma yolları testli (`tests/stok-defteri-satis.test.ts`). Göç yok; Gelir-gider,
  Tahmini stok ve kapalı aylar değişmedi. Sıradaki ST1-3 (fatura girişi).
- **EX1 PR 7: para yuvarlaması tek yerde, `money.ts`** (1 Aralık; dal `ex1-money-ts`; sürüm 0.5.1, iç düzenleme, rakam
  değişmez; [docs/hesap-sozlesmesi.md](docs/hesap-sozlesmesi.md) §12): yeni `src/lib/money.ts` (`kurus`, `toKurus`,
  `fromKurus`, `sumKurus`, `ayniTutar`, `dagit`; yarım kuruş sıfırdan uzağa, tolerans `max(1e-6, |v| × 100 × 1e-14)`, −0 → 0).
  Toleranslı kopyalar taşındı: motorun `kurus`'u, bordro `r2` (`rules.ts` artık `money.ts`'in `kurus`'unu `r2` adıyla dışa
  verir) ve `rules-2027.ts`'in `r2`'si; `cari/balance.ts` `EPS` değeri `money.ts`'ten (`KURUS_ESIGI`). Bordronun yasal ara
  yuvarlama noktaları olduğu gibi. Yeni `tests/money.test.ts` (özellik testi: ±0,005 çevresi, 1e3–1e8 TL, pozitif ve negatif;
  bordro `r2` ile bit düzeyinde aynı; motor `kurus` ile yalnız yarım kuruşun 1e-6..1e-7 altında ayrışır, gerçek tutarda yok) ve
  `tests/para-yuvarlama-yasagi.test.ts` (yeni yerel kopya = kırmızı; 150 satırlık düz `Math.round` izin listesi etiketli, yalnız
  küçülür, PR 11 listesi). Kapalı ay çıpası ve golden değişmeden yeşil. `staff-advances.ts` (`Number.EPSILON`) ve `modpos/z.ts`
  (düz) bilerek taşınmadı: yarım kuruş sınırında davranışı değişirdi, PR 11'de. **Hesap sözleşmesi** §12 "Yuvarlama yeri"
  eklendi ve SHA sabiti güncellendi: kasa deposundaki kopya ve testi eş PR ister (birleşmeden önce).
- **DS-1: sitesiz şube, panel payı (Ş-E9)** (1 Aralık; dal `ds1-sitesiz-panel`, panel 0.4.0;
  [docs/planlar/disariya-satis.md](docs/planlar/disariya-satis.md) §5 › Durum): sitesiz şube seçiliyken Ürünler, ürün kartı,
  Yeni ürün, Site menüsü ve Siparişler'de site öğeleri ve site cümleleri yok (tarama testi `tests/sitesiz-sube.test.ts`); yeni
  sitesiz şube menünün kaynağı `panel` ile doğar; kasası kurulu olmayan sitesiz şube raporsuz `panel`'e alınır; kurulum kodu
  ve kasa açılışı yanıtına `site` ve `kip` (yalnız ekleme). Tuzla ve Marina'nın ekranları ve kipi aynı. Sıradaki: DS-2 (kasa).
- **KALANLAR 1 Aralık durumu** (1 Aralık 14:20; dal `kalanlar-1-aralik`, yalnız belge; [KALANLAR.md](KALANLAR.md)): 30 Kasım–1 Aralık'ta birleşen
  her şey (kasa 0.4.1, panel 0.2.1, site 0.2.0), açık PR yok, güncel plan (`PLAN-1-ARALIK.md` sırası: ST1-1, DS-1, GERİ1, DS-2,
  EX1 PR7/8/10 ve sonrası), sahipte, bugünkü kararlar ve takvim; 5 saatlik eşik %96, haftalık %98; "önerilerinle devam" kuralı
  ve dışarıya satış ilkesi §2'de; tamlık denetiminin E1–E7 eksikleri ve bitmiş işi "SIRADA" gösteren bayat satırlar temizlendi.
  Bu dosyada ve `docs/planlar/DEVAM.md`'de biten işlerin "Sıradaki" cümleleri güncellendi. Kod, göç ve rakam değişmedi.
- **ST1-1: sürekli stok, defter ve başlangıç** (1 Aralık; dal `st1-1-stok-defteri`; [docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md)): Stok sayımı ›
  Eldeki stok'ta yönetici şube başına "Sürekli stoğu başlat" (yalnız şubenin en son tam sayımından; açık dönem varken, daha
  eski ayla ve AsilPOS'a geçmemiş şubede reddedilir; geri alınamaz) ve "Durdur"; eldeki stok bu sürümde başlangıç sayımıdır
  (malzeme, miktar, birim, değer). Açılış değeri = şubenin Stok sayımı tutarı (şube kipinde FIFO). Saf çekirdek
  `src/lib/stok-defteri/`, göç 0110 (`stock_ledger_periods`, `stock_ledger_moves`; yalnız ekleme, öncesine yazmayı tetik
  de reddeder). Gelir-gider, Stok sayımı ve kapalı aylar değişmez. Sürüm 0.3.0. Sıradaki ST1-2 (satış düşüşü).
- **ST1 tasarım: sürekli stok** (1 Aralık; dal `surekli-stok-tasarimi`, yalnız belge; [docs/planlar/surekli-stok.md](docs/planlar/surekli-stok.md)): keşif (Stok sayımı, dönemsel FIFO, Gelir-gider mal maliyeti,
  Tahmini stok, Kaçak raporu, Paraşüt kalemleri, reçete, zayi / ikram, AsilPOS satırları; var olan / eksik tablosu) ve tasarım:
  şube başına başlangıç = Kasım 2026 ay sonu sayımı (öncesi değişmez), satış × satış günündeki reçete FIFO ile düşer, bağlı
  fatura kalemi şubeye parti olarak girer (bağlanmamış kalem ve şubesiz fatura "Bekleyenler"de), faturasız şube için mal
  girişi ve transfer, sonraki sayımda beklenen–sayılan farkı ve dönem mührü, Eldeki stok / hareket geçmişi / asgari seviye /
  Stok farkı ekranları. Gelir-gider değişmez (değişirse EX1 hesap kuralı sürümüyle). PR'lar ST1-1…ST1-9; bağımlılığı EX1
  ölçümü (#258) birleşti, sıradaki ST1-1. Kod, göç ve rakam değişmedi.
- **DS1: dışarıya satış tasarımı** (1 Aralık; dal `disariya-satis-tasarimi`; yalnız belge,
  [docs/planlar/disariya-satis.md](docs/planlar/disariya-satis.md)): üç depoda siteye ve L'Affogato'ya bağlı her şeyin
  envanteri (sitesiz şubede ve ayrı panelde ne olur), sitesiz şubenin yaşam döngüsü, iki model (bağımsız işletmeye ayrı
  panel ve veritabanı; franchise bizim panelde şube, Ş-E8), siteden bağımsız QR menü seçeneği, PR planı DS-1–DS-13 ve
  sahibe 6 soru. Bulgu: yeni kurulan kasa L'Affogato menüsüyle doğuyor ve sitesiz kasada o ürünler düzenlenemiyor, masa
  QR'ı laffogato.net'e gidiyor; sıradaki DS-1 (panel) ve DS-2 (kasa), Ş-E9. Kod değişmedi.

- **Sürüm 0.2.0 ve sürüm notları** (1 Aralık; dal `surum-0-2-0`, SÜR1 panel payı): `package.json` ve `package-lock.json` 0.1.0 → 0.2.0;
  kullanıcıya dönük Türkçe sürüm notları `SURUM-NOTLARI.md`'de ("0.2.0 (1 Aralık 2026)": son dönemde birleşen değişiklikler);
  Ayarlar sayfasının altında "Asil yönetim paneli 0.2.0 (commit)" (`src/lib/version.ts`, yalnız yönetici ekranı); CI'da zorunlu
  olmayan "sürüm uyarısı" işi (`scripts/ci/surum-uyarisi.mjs`: `src/` değişip sürüm artmadıysa ya da `SURUM-NOTLARI.md`
  değişmediyse uyarır, iş düşmez); AGENTS.md › Sürüm ve sürüm notları ve KALANLAR §2'de kural; [docs/AYARLAR.md](docs/AYARLAR.md) §6;
  `tests/surum.test.ts`. Kasa (0.4.0) ve site (0.2.0) aynı işi yaptı. Göç yok, rakam ve sözleşme değişmedi.

- **Satışlar › eşleştirme: i açıklaması, yeni ürün aç, eski ürün** (1 Aralık; dal `ue2-eslestirme-acikla-ve-urun-ac`, ÜE2;
  [docs/ASILPOS.md › Eşleştirme penceresi](docs/ASILPOS.md)): Eşleşmeyen ürün kartında, Satış satırları başlığında ve "Ürünle
  eşleştir" penceresinde **i** düğmesi eşleştirince ne olduğunu anlatır (maliyet reçeteden, eşleşmeyen tahmini, seçim
  hatırlanır, geri alınır, HİZMET maliyetsiz, ciro değişmez; klavye ve telefonla çalışır). Pencerede menüde olmayan satır için
  **Yeni ürün aç** (her şubede; ad, boy, fiyat satırdan önerilir; reçetesiz açılır, maliyet tahmini kalır; şubesiz açılır, kasa menüsü
  değişmez: aynı adın öbür boyu bir şubenin menüsündeyse açılmaz, önce Ürünler'den), **Panelde ürün aç (siteden)** (yalnız siteye bağlı şubede ve satır site kaleminden geliyorsa; site kalemi kimliğiyle
  sonraki satışlar ad değişse de ürüne gider) ve **Eski ürün: tahmini maliyetle bırak** (satır eşleşmeyen sayısından düşer, maliyet
  tahmini kalır, "Eşleşmeyi kaldır" geri alır). Eski ürün bırakılan ad Ayarlar › AsilPOS kartında, asistanda ve Genel bakış dökümünde eşleşmeyen sayılmaz. Göç `0109_eski_urun_esleme` yalnız ekleme (`pos_mappings.legacy`). Kasa ve site
  sözleşmesi değişmedi.
- **SGK uyarısı ekranın kapalı aylarını okur** (1 Aralık; dal `sgk-uyarisi-kapali-aylar`): Ayarlar ve Maaşlar'ın "İşveren SGK
  yasal orandan farklı" uyarısı ile Maaşlar'ın "kapalı aylar" cümlesi artık hesabı oturmuş aylar ∪ Dönem kapanışı'nı okur
  (`unionClosedMonths`); "Açık Temmuz 2026" demez, Aralık %15,75 kalsaydı "Açık Aralık 2026" der. Sunucunun ay bazlı ayar
  kilidi değişmedi (yalnız Dönem kapanışı; gerekçe ve iki kavramın tablosu [docs/AYARLAR.md](docs/AYARLAR.md) §5). Kapalı
  ayların rakamı değişmez.

- **EX1 PR 1: kapalı ay test çıpası** (1 Aralık; dal `ex1-kapali-ay-cipasi`; yalnız `tests/`, rakam değişmez): yeni
  `tests/kapali-ay-cipasi.test.ts` + `tests/fixtures/kapali-ay-cipasi.json`. Başlangıç verisinin bütün ayları (Temmuz-Ekim
  2026) bugünkü motor çıktısından, iki KDV kipinde (hizmet KDV'si satış KDV'siyle aynı ve varsayılan %20), para tamsayı
  kuruşla tam eşit, yarım kuruş sınırındakiler 4 ondalıkla ayrıca, oranlar göreli 1e-9: Gelir-gider hücreleri, bölüm
  toplamları, POS komisyonu, ciro ve KDV'si, giderler, kâr; Satışlar satır komisyonu, maliyeti ve brüt kârı; panel
  toplamları; muhasebe paketi özeti; çalışma kitabının Gelir-gider ve Faturalar sayı hücreleri. Saate bağlı değil.
  `tests/calc.test.ts` ve `tests/export-workbook.test.ts`'te `close()` ayrıldı: para mutlak 0,005 ₺ ve eski göreli eşik birlikte, oran ve miktar eski
  göreli eşik; hiçbir eşik gevşemedi, hiçbir karşılaştırma kırılmadı. Ölçüm betiği (PR 2) bitti (#258).

- **EX1 PR 3: Excel izlerinin yorum, ad ve kullanıcı metni temizliği** (1 Aralık; dal `ex1-yorum-ad`; yalnız ad ve
  açıklama, rakam değişmez): `legacyPosOf` → `kartsizAyPosOf`, `legacyPos` → `kartsizAyPos` (kasa kartı olmayan ayın POS
  komisyonu: ciro × Ayarlar komisyonu × banka kartı payı, kuruşa yuvarlanmaz; ölçüt ayın yaşı değil kasa kartının
  yokluğu); ürün ekonomisi yorumları "fiyat varsayımı, gerçekleşen POS komisyonundan bilerek bağımsız" der; Ayarlar'da
  "(Ürün Kârlılık)" ipucu "(Ürünler listesi)", komisyon ipucu ürün kartı ve Fiyatlar'daki kullanımı söyler;
  [docs/KOMISYON.md](docs/KOMISYON.md) §6 ve asistan bilgisi güncellendi. `tests/eski-veri-adlari.test.ts` yorumları da
  tarar (src katı, tests'te bekleyen dosya listesi). Kapalı ay çıpası değişmeden geçer.
- **EX1 PR 2: ölçüm betiği** (1 Aralık; dal `ex1-olcum-betigi`; salt okur, `src/` değişmez, rakam değişmez):
  `scripts/olcum/ex1-fark.ts`, yerel canlı kopyaya (`lm_yedek_prova`'nın göçlenmiş kopyası) salt okur bağlanıp (başlangıç
  parametresi `default_transaction_read_only`, `show transaction_read_only` doğrulaması, yerel olmayan adres reddi) Temmuz-Kasım
  için H1 personel maliyeti bordroyla (Kişi 1..n), tek kuruş politikası (sürüm 2) farkı, düz `Math.round` kopyaları, paket
  KDV'si `vat = 0`, reçeteli eşleşmesiz aylar ve nakit planı komisyonu farkını markdown tablo olarak yazar. Sonuç
  `~/Downloads/lafmaliyet-ekler/ex1-olcum-sonucu.md` ve PR açıklamasında (kopyanın tarihi 26 Kasım). Testler:
  `tests/ex1-olcum.test.ts` (tohum verisi, yazma deyimi yok, yerel adres) ve `tests/ex1-olcum-db.test.ts` (gerçek Postgres'te
  salt okur, tablo içeriği değişmez). PR 3 (yorum ve ad) bitti (#260); sahibe söylenecek tutarlar bu tablodan.

- **EX1 PR 5: muhasebeci paketinde fatura KDV'si tek kaynaktan** (1 Aralık; dal `ex1-paket-kdv`; sürüm 0.2.1; sahibin onayı
  1 Aralık 14:20): paket (Faturalar KDV sütunu ve TOPLAM, Özet "Faturaların KDV'si", e-posta) ham `invoices.vat` yerine ana
  dışa aktarımın Faturalar sekmesiyle aynı `roundedPurchaseVat`'ı (`src/lib/kdv.ts`) kullanır: yazan KDV doluysa ve net
  tutarın %20'sini aşmıyorsa o, 0 ya da boşsa ve iadede ödenecek − net. Özet notu kuralı yazar. **[Sahip]** iadede
  (tevkifatlı/ÖİV'li) yazan KDV esas alınsın mı: ana dışa aktarımı da değiştirir, ayrı küçük PR. Kapalı ay çıpasında yalnız
  `paket|invoiceVat` (Temmuz–Ekim, iki KDV kipi) değişti. Canlı kopyada Temmuz–Ekim paketleri 60.563,85 ₺ eksik KDV
  gösteriyordu; gitmiş e-postalar eski rakamla kalır. **[Sahip]** bu paketler KDV beyanına esas alındı mı, hangi aylar
  muhasebeciye düzeltme notuyla bildirilecek. [docs/MUHASEBE-PAKETI.md › Faturaların KDV'si](docs/MUHASEBE-PAKETI.md).

- **ModPOS dönemi beslemesinde içe aktarılan ModPOS günü esas** (1 Aralık; dal `mp5-modpos-ice-aktarim-esas`, MP5):
  `GET /api/panel/pos/modpos-gunler`'de günün kaynağı içe aktarılan > kasa raporu > kapanmış föy (Patron arşivi ham
  siparişlerle 142/143 günde tutuyor); işaretin kural sürümü 2, kasalar bir kez yeniden çeker. Kasa raporu ve ay rakamı
  değişmez. 5 ve 8 Kasım bilinen fark (Patron iptal siparişin kısmi nakdini sayıyor; veri düzeltmesi **[Sahip]**).
  [docs/ASILPOS.md › ModPOS dönemi](docs/ASILPOS.md).
- **Kasa menüsü P6: geçiş ekranı ve kasanın geçiş raporu** (30 Kasım; panel #246, dal `p6-gecis-ekrani`; kasa K4 sözleşmesi;
  [docs/ASILPOS.md › Kasanın geçiş raporu](docs/ASILPOS.md#kasanın-geçiş-raporu-30-kasım-2026), tasarım
  [docs/planlar/kasa-menu-panelden.md](docs/planlar/kasa-menu-panelden.md) §5.3): imzalı `POST /api/panel/pos/menu/rapor`
  (şubenin kasa anahtarı; başka şube 409, bozuk gövde 400, 64 KB, dakikada 12); şubenin son raporu
  `integration_state` › `pos_menu_rapor:<şube>`'de. Şube ayarları › AsilPOS › "Menünün kaynağı": panelin istediği ve
  kasanın uyguladığı kip, kasanın son raporu (sayılar, engelleyen satırlar, genel engeller, anı), "Karma'ya al", "Panel'e
  al", "Siteye geri al". "Panel'e al" yalnız şube `karma`da ve rapor engelsiz, 24 saatten taze iken; eylem de menü kilidinin
  altında aynı kuralla reddeder. Geri alma "Karma'ya al". Göç yok; **hiçbir şubenin kipi kendiliğinden değişmez**. İkiz engeli
  ("Sitede aç ve bağla", "Müşteri menüsünde de göster") şube `panel`'e alınınca kalkmaz; kasa `panel`'e geçtiğini bildirene dek
  sürer (kasa "Panele geç"e dek `karma`da, siteyi tam eşitler).
- **Sitede menüden kaldırılmış kalem (409 `archived`) panelde doğru metinle** (30 Kasım; dal `site-arsiv-409`; site S4
  laffogato #317 sonrası): site artık kaldırılmış kalemi açma ya da satışa açma isteğine 409 `archived` diyor; panel bunu
  tanımadığı için `single_size` metnine düşürüp "Bağlantıyı kaldır" diyordu (bağ koparılırsa geri koyma ve fiyat geçmişi
  kopar). Artık "Bu ürün sitede menüden kaldırılmış (Kaldırılanlar'da) … önce sitenin panelinde Menüye geri koy" der,
  siteyi yeniden okur ve sayfayı yeniler (`SITE_STATE_ERRORS`). Göç yok.
- **Tuzla'nın Beko yazarkasası (`tokenkablo`) gün sonunda tanınır** (30 Kasım; panel #245, dal `tk1-beko-tokenkablo`, TK1; keşif KT2):
  panel `okc.provider` olarak yalnız `pavo` ve `tokenx` kabul ediyordu, Tuzla'nın gövdesindeki `tokenkablo` yüzünden
  yazarkasa alanının tamamı sessizce düşüyordu (rakamlar, Z no, Z fotoğrafı isteği). Şema artık `tokenkablo`'yu kabul eder,
  tanınmayan gelecek sağlayıcıyı `diger` sayıp ham adı `providerRaw`'da saklar; düşen alan günlüğe alan adı ve nedenle
  yazılır (değer değil). Gün sonundan önceki akşam metni (Bugün, Kasa sayfası, zil) de şubenin son `okc`'sine göre Beko'yu söyler. Beko'ya özel metinler: "Beko yazarkasadan alınan Z raporunun fotoğrafı" (Kasa sayfası, Bugün,
  zil, e-posta, gün sonu notu); Pavo ve TokenX metinleri değişmedi. Göç yok. **Geçmiş Tuzla günlerinin yazarkasa alanı
  için kasadan yeniden gönderim gerekir.** [docs/ASILPOS.md](docs/ASILPOS.md) › Gün sonu tam alanları, Sorun giderme.
- **Kasa menüsü P5: siteyle şube üyeliği** (30 Kasım; panel #243, dal `p5-siteyle-sube-uyeligi`; site #311 S3 ve #314 S3b sonrası;
  [docs/SITE-MENU.md › Kalemin şubeleri](docs/SITE-MENU.md), tasarım
  [docs/planlar/kasa-menu-panelden.md](docs/planlar/kasa-menu-panelden.md) §8.1): okumada kalemin `branches`, `listed`,
  `onMenu` ve `writes.listed` / `writes.createBranches`; bağlı kalemin şube satırları sitenin `branches`'ını izler; ürün
  kartında Marina için "Müşteri menüsünde de göster" (önce site `{id, branch, listed}`, sonra panel; yalnız Marina'nın
  işareti); Yeni ürün'de yalnız Marina seçiliyken de açılır (`branches: ["marina"]`; `otherBranchesClosed: false`
  düzeltilmeden panelde ürün açılmaz); Sitede aç ve bağla ürünün şubeleriyle; tek şubeli bağlı kalemde şube fiyatı
  yazılmaz; ana şubede listesiz kalem panelde Tükendi sayılmaz. Göç yok; eski sitede bugünkü davranış. Kasa kipi `site`.
- **Site Paraşüt erişimini panelden alır, panel tarafı** (30 Kasım; dal `pt1-parasut-anahtar-araci`, PT1): imzalı `POST
  /api/panel/parasut/anahtar` (panel ↔ site imzası, `KARAOKE_SYNC_SECRET`) gövde `{companyId}` → 200 `{ accessToken,
  expiresAt, companyId }`; 409 `company_mismatch`, 503 `not_connected` / `refresh_failed`, 401, 429 (dakikada 30).
  Belirteç bitişine 5 dakikadan az kaldıysa eşitlemeyle aynı kilitte yenilenir (tek yenileme); belirteç günlüğe
  yazılmaz, yanıt `no-store`. Sözleşme [docs/PARASUT.md › 2b](docs/PARASUT.md). **[İkisi]** Sitenin parola yolunu bu
  uçla değiştirmesi ayrı PR'da (10 Aralık 2026'dan önce).
- **ModPOS dönemi ucunda ürünler ay ay** (30 Kasım; dal `modpos-urunleri-ay-ay`, MP3 panel tarafı): `GET
  /api/panel/pos/modpos-gunler` yanıtının sonuna `urunlerAylik` (ay başına `{ ay, from, to, tam, rows }`; satırlar
  Satışlar'daki ayın satırları, `urunler.rows` biçiminde, ay başına en çok 500). `urunler` ve öbür alanlar aynen; işaret
  ürün satırı değişince zaten değişir (testle). Belge [docs/ASILPOS.md › ModPOS dönemi](docs/ASILPOS.md). **[İkisi]**
  Kasa ve Uzaktan'da ay seçilince o ayın bloğu ayrı PR'da.
- **Kasa raporunda içe aktarılan ModPOS günleri gün gün, önceki aylar seçilebilir** (30 Kasım; dal
  `kasa-sayfasinda-modpos-gunleri`, MP2): Kasa raporu › Günden güne'de ay seçici (şubenin en eski verisinden bu aya;
  Tuzla'da Temmuz 2026'dan); raporu ve kapanmış föyü olmayan günde ModPOS'tan içe aktarılan gün salt okunur satır
  ("ModPOS'tan içe aktarıldı": ciro, ödeme türleri, indirim, ödenmez / ikram, fiş, Z no, KDV dökümü), kaynak önceliği
  `modpos-gunler` ucunun yükleyicisinden. Ayın özetine ve ay rakamına girmez; ay başlığında ayrı satır
  ([docs/KASA-RAPORU.md › Yönetici](docs/KASA-RAPORU.md#yönetici)).
- **ModPOS dönemi kasaya kendiliğinden iner, panel tarafı** (30 Kasım; dal `modpos-donemi-isaret`, MP1): bağlantı
  yanıtında `modpos: { isaret }` (içe aktarma, Geri al ya da dönemdeki rapor değişince değişir), `modpos-gunler` her
  istekte günlüğe tek satır, Ayarlar › ModPOS geçmişi'nde şube başına kasanın son alımı ya da "Kasa henüz almadı".
  **[İkisi]** Kasa tarafı (işaret değişince çekmek) ayrı PR'da.
- **ModPOS'un canlı bağlantısı ve su fiyatı hesabı kaldırıldı** (bu PR, 29 Kasım; sahibin sözleri: "Dosyadaki her şeyi
  aktardığında, hata yoksa, artık sistemden ModPOS ile ilgili şeyleri tamamen kaldırabilirsin ve su fiyatı hesaplamayı
  da kaldırabilirsin"; plan ve envanter [docs/planlar/modpos-kaldirma.md](docs/planlar/modpos-kaldirma.md)): ModPOS API
  istemcisi, sabah işinin çekim adımı, Ayarlar › ModPOS API ve Şube ayarları › ModPOS kartları, ModPOS zilleri ve
  Bugün'ün "ModPOS API'den farklı" işareti, `npm run modpos:foy`, yeni şubede "ModPOS" seçeneği kaldırıldı. Geçmiş kalır
  (`/api/panel/pos/modpos-gunler`, saklanan föyler, Ayarlar › ModPOS geçmişi, ay rakamına yedek okunur). Su + buz
  maliyetsiz: Ayarlar › Su + buz kartı, litre hesabı ve "Su faturası girilmedi" uyarısı yok; SU GİDERİ sabit giderdir.
  Birleştirme koşulu: Tuzla kasasının ModPOS dönemini ladmin'den aldığı doğrulanınca. Sonra **[Sahip]**: Vercel'den
  `MODPOS_API_KEY`, `MODPOS_API_KEY_*`, `MODPOS_SYNC_FROM`, `MODPOS_API_URL`, `MODPOS_SUBELER` silinsin. **Aşama 3**
  (tablo / satır silme) yedekten sonra, sahibin ayrı onayıyla. İnceleme bulguları kapandı: föysüz eski ModPOS gününde
  yöneticinin rapor kartı geri geldi, geçiş günü penceresinin ModPOS metni düzeltildi, belgelerdeki kalıntılar (kasaya
  giden ürün maliyetinin düşmesi, Aşama 3 denetimi, Su / Buz notu dahil) güncellendi.
- **Temanın kalanı** (30 Kasım; panel #229, dal `panel-tema-kalani`; TM1): OAuth hata sayfası (`src/server/mcp/http.ts`)
  yeşil zemin yerine giriş ekranının sis zemini ve "Asil yönetim paneli"; giriş ve davet ekranlarının "kaydedildi"
  kutuları tema belirteçleriyle (`bg-good-soft`, `text-good-ink`); `docs/KOYU-TEMA.md` › Belirteçler güncel değerlerle.
  Aynı gece kasada ve Uzaktan'da görünen "lafmaliyet" ve "ladmin" metinleri "Asil yönetim paneli" oldu (kasa #225).

- **Yemeksepeti çok restoranlı yapı** (29 Kasım gece; dal `yemeksepeti-plugin`, kasa deposunda da;
  [docs/ASILPOS.md › Yemeksepeti: çok restoranlı yapı](docs/ASILPOS.md)): entegratörün (NextGen Yazılım) kullanıcı adı,
  parolası ve Secret'ı AsilPOS Uzaktan'da; şubede yalnız POS kimliği (üretilir) ve restoran kodu; tek plugin adresi
  `https://lafpos.laffogato.net/api/yemeksepeti`; Delivery Hero talep metni kartta. Kalan: Delivery Hero bilgileri gelince
  Vercel'e girilmesi, Delivery Hero'nun test ortamında bir tur, açık/kapalının kasa arayüzüne bağlanması (zincir kodu),
  menü gönderimi.
- **KALANLAR.md gerçek durumla yeniden sıralandı** (bu PR, 30 Kasım 00:14; sahibin sözü: "geriye gerçekten kalanları
  kontrol et, göreve koyup sıraya koy"): §4 sabah doğrulaması → açık PR'lar → ana iş (§11.2 sırası) → öteki kalanlar →
  ModPOS tablo silme; kurallara eşik %95, otomatik devam, başka oturumlarla çakışma, makine yükü ve iz denetimi.
- **29 Kasım gecesi KALANLAR §4'ten çıkanlar (tek satır):** PS1 paket servis (panel #209, kasa #219); kasa main'in
  kırmızısı (kasa #213); inceleme işi uyarıya döndü (panel #218); kasa menüyü panelden alır tasarımı (panel #217); Tuzla
  %20 KDV kısmı (kasa #214); sahibin arayüz PR'ları (panel #219 renk ve giriş ekranları; kasa #216, #218); kart, açık
  menü, AsilPOS logosu, demo şeridi (kasa #220); sol menüde seçili öğe yalnız ikon (kasa #223); ModPOS geçmişi içe
  aktarma (panel #220; 143 gün içe aktarıldı); iPhone Safari bildirim hatası (panel #222; Hata kaydı temiz); ürün adları
  İngilizce ve boysuz (site #307, panel #224; 50 kalem uygulandı; büyük İ düzeltmesi site #309); S1 panelin menü işareti (site #306); iz denetimi CI
  (panel #225, kasa #224, site #308); Ş-E1 yeni şube sitesiz (panel #212); ana işin P1'i (panel #221, aşağıda). O2 sitenin e-Arşiv'i sahibin kararıyla iptal.
- **Kasa menüsü P3: hangi şubede satılacak (Ş-E4)** (dal hangi-subede-satilacak, 30 Kasım;
  [docs/SUBE.md › Hangi şubede satılacak](docs/SUBE.md#hangi-şubede-satılacak-ş-e4-30-kasım-2026), tasarım
  [docs/planlar/kasa-menu-panelden.md](docs/planlar/kasa-menu-panelden.md) §2.4, §2.5, §5.1): Yeni ürün'de "Hangi şubede
  satılacak" (çoklu, varsayılan seçili şube, "Tümü"de zorunlu) ve "Müşteri menüsünde de göster" (eski "Sitede de
  satılsın"; yalnız Tuzla seçiliyken, Marina'da kapalı ve nedeni yazılı); ürün kartında "Satıldığı şubeler" (bağsız üründe
  şubenin menüsü ve şube fiyatı panelde, bağlıda salt okunur); Ürünler listesi şube kapsamlı ("Şubesiz" etiketi ve
  süzgeci, yalnız yönetici; geçişteki hiçbir ürün listeden düşmez); Fiyatlar › Şube fiyatı'nda bağsız ürünler; Şube
  ayarları › AsilPOS › "Menünün kaynağı" yönetici için site ↔ karma (panel kapalı). Şubeye özgü yazım yalnız o şubenin
  menü işaretini ve şubenin satırının `rev`'ini oynatır (göç `0107_sube_kalem_rev`, yalnız ekleme); yeni ürün yolları
  önce menü kilidini alır; site bağı kalkan kalem Şubesiz olur, yeniden bağlanınca şube satırları açılır. Varsayılan kip `site`: birleşince hiçbir şubede değişiklik yok. Kalan: siteye bağlı kalemin
  şubeleri ve "Müşteri menüsü" Marina için (P5, S3'ten sonra), bağsız ürünün maliyet satırı (kasanın yeni sözleşmesiyle).
- **Kasa menüsü P2: kasanın menü ucu, menü işareti ve kip** (dal kasa-menu-ucu, 30 Kasım;
  [docs/ASILPOS.md › Kasanın menü ucu](docs/ASILPOS.md#kasanın-menü-ucu-30-kasım-2026), tasarım
  [docs/planlar/kasa-menu-panelden.md](docs/planlar/kasa-menu-panelden.md) §3, §5.1): `GET /api/panel/pos/menu` (şubenin
  kasa anahtarıyla imzalı, koşullu; 304, 400, 401, 409, 429, 503), menü işareti `"<n>.<p>"` (`touchBranchMenu`: fiyat
  yazımı, kalemi değiştiren eşitleme, ürün silme, kategori adı ve kip yazımı, hep aynı işlemde ve menü kilidi altında;
  kalemi değiştirmeyen reçete kaydı işareti oynatmaz; uç kaçan değişikliği kendisi onarır),
  kip ayarı `pos.menu` (varsayılan `site`; Şube ayarları › AsilPOS'ta **yalnız okunur** satır, hiçbir ekran yazmaz),
  bağlantı yanıtında `menu: { isaret, kaynak }` (özet `surum` ve eski alanlar aynı), maliyet ucunda isteğe bağlı `id`.
  Göç yok. Kullanıcının göreceği: Şube ayarları'nda bir satır; kasa için hiçbir şey değişmez (kip `site`). Kalan: sitenin
  şube fiyatı ve adının aynaya her çekmede yazılması ve sitenin kopyasındaki kategori ve sıra değişince işaret (`panel`
  kipinden önce), bağsız ürünün maliyet satırı (kasanın yeni sözleşmesiyle), kipin ekranı (P3, P6).
- **Kasa menüsü P1: satış kalemi veri modeli** (dal satis-kalemi-veri-modeli, 29 Kasım;
  [docs/planlar/kasa-menu-panelden.md](docs/planlar/kasa-menu-panelden.md) §2.2–2.3, §11.3): yeni tablolar `sale_items`
  (kasada tek ürün: M ve L birlikte, kalıcı kimlik), `sale_item_branches` (kalemin şubeleri), `sale_item_branch_prices`
  (şube fiyatı) ve `products.sale_item_id`. Göç `0105_satis_kalemi` (yalnız ekleme) ve `0106_satis_kalemi_veri` (geri
  doldurma, tekrar güvenli): bağlı her site kalemi bir kalem (sitenin adıyla), bağsız satırlar ada göre (Tek ayrı); bağlı
  kalem `site` özelliği açık şubelerde, bağsız kalem hiçbir şubede; sitenin şube fiyatı kopyası `source = 'site'`. Yeni
  ürün, bağlama, bağ kaldırma, ad / boy / kategori değişikliği ve silme kalemi eşitler (`syncSaleItems`). Saf okuyucu
  `loadBranchMenu(şube, an)` hiçbir ekran ve uçta kullanılmıyor (P2). Kullanıcının göreceği: hiçbir şey. Canlı veri
  kopyasında prova: denetim sorguları tuttu, var olan tablolarda hiçbir değer değişmedi.
- **ModPOS adları sitede, uygulamada ve kasada** (bu PR, 29 Kasım; site #307 önce birleşir; sahibin sözleri:
  "laffogato.net ve mobil uygulamada da değişebilir, böylelikle uyumlu olur", "Iced Americano Medium yerine Iced Americano
  görünsün"; belge [docs/SITE-MENU.md › Sitedeki ad](docs/SITE-MENU.md)): ürün kartı › Site menüsü › "Sitedeki adı" ve
  Site menüsü › ModPOS adları (51 kalem; önizleme, satır satır düzeltme, onay, işlem geçmişi, geri al). Panel ürünlerinin
  adı değişmez; kasa adı siteden alır; gün sonu ve online sipariş kimlikle eşleştiği için kopmaz.

- **Tuzla'nın ModPOS geçmişi kasaya: içe aktarma** (bu PR, 29 Kasım; sahibin sözleri: "Tuzla şube için ModPOS'tan
  verileri, ürünleri vs. detaylı olarak çek ve işle", "her ürün, satış modeli, tüm verileri POS sistemimizle bağlantılı
  olarak ekle"; belge [docs/ASILPOS.md › ModPOS geçmişini içe aktarma](docs/ASILPOS.md)): Ayarlar › ModPOS geçmişi'nde
  tek dosya önizlenir ve içe aktarılır (göç 0104: `modpos_import_days`, `modpos_imports`, `sales_lines.import_batch`):
  günler AsilPOS'un ModPOS dönemi ucuna en düşük öncelikle gider (kasa raporu > föy > içe aktarılan, `kaynak:
  "ice_aktarim"`), aylık ürün listeleri Satışlar'a yazılır ve panelin ürünlerine bağlanır (POS adı hafızası, sonra ad ve
  boy). Var olan rapor, föy ve listesi olan ay değişmez; her içe aktarma geri alınır; panelin ay rakamı değişmez.
  Satışlar'ın kapsam yazımı `src/server/sales-coverage.ts`'e taşındı (davranış aynı). **[Sahip]** Tuzla'nın
  `modpos-gecmis.json`'ını içe aktarmak, bağlanmayan adları Satışlar'da bağlamak, kasada "ModPOS dönemini çek".
- **Paket servis bağlantıları panelden, girilince platform kendiliğinden açılır** (PS1'in panel payı; panel #209, 29 Kasım;
  [docs/ASILPOS.md › Paket servis bağlantıları](docs/ASILPOS.md)): sahibin sözleri "API key, client secret vs. ladmin
  üzerinden yazalım, bağlantı kursun, otomatik yansısın" ve "API'sini girer girmez aktifleştir". Şube ayarları › Paket
  servis bağlantıları (yalnız yönetici, yalnız AsilPOS kasalı şube): Trendyol Go Yemek ve Yemeksepeti alanları kasadaki
  adlarla, şifreli (`pos_platform_keys`), değer geri gösterilmez. Kasa bağlantı sorusunun yanıtında yalnız kendi
  şubesininkini alır (`platform: { sube, surum, anahtarlar, otomatik }`). Kartta "Anahtar gelince platformu kendiliğinden
  aç" anahtarı (şube başına, varsayılan açık) ve platform başına kasanın son raporu ("Kasa aldı · bağlantı kuruldu,
  platform açık (15:42)"); kasa raporu aynı sorunun sorgusunda verir (`psurum`, `pdurum`; `pos_platform_state`). Göç
  `0103_paket_servis_anahtarlari` (iki tablo). **Kasa payı ayrı PR** (AsilPOS deposu, dal `platform-anahtari-panelden`):
  kasa programı güncellenene dek kasa bu bölümü okumaz, bilgileri Uzaktan'dan çekmeyi sürdürür ve kart "Kasa henüz
  almadı" der. **Dikkat:** değerler `AUTH_SECRET`'tan türeyen anahtarla şifreli; `AUTH_SECRET` değişirse yeniden girilir
  (L8'de aynı değerle taşınır). Getir ve Migros sonra (PS2; kasada bulut listesi ve sürücü yok).

- **Kasa menüyü panelden alır: tasarım belgesi** (bu PR, 29 Kasım; sahibin 29 Kasım kararı, plan
  [docs/planlar/sube-urunleri.md](docs/planlar/sube-urunleri.md) §8 adım 1; belge
  [docs/planlar/kasa-menu-panelden.md](docs/planlar/kasa-menu-panelden.md)): panele satış kalemi (M ve L tek ürün),
  kalemin şubeleri ve şube fiyatı; kasanın menü ucu `GET /api/panel/pos/menu` (imzalı, koşullu, tek yanıt); menü işareti
  yeni düzenli istek olmadan (sitenin sürüm sinyali, Uzaktan'ın yanıtı, 10 dakikalık bağlantı sorusu); kasada kaynak
  `'panel'` ve laffogato.net kimliği ayrı sütunda; üç kipli, şube şube ve geri alınır geçiş (`site` → `karma` → `panel`);
  Uzaktan'ın Menü sekmesi panele yazar; kasada eklenen ürün panele bildirilir; görsel S3 uyumlu depoda; sitede kalemin
  şubeleri kalıcı bilgi; uygulama, Marina'da online sipariş ve sitesiz şube için ana hatlar. 22 karar (KM-1–KM-22),
  sahibe kalan dört karar; eleştiri turu kodla doğruladı. Yalnız belge; kod değişmedi. Uygulama aşağıda (Devam eden).
- **PR incelemesi geçersiz anahtarla kırmızı olmaz** (dal inceleme-anahtar-uyarisi, 29 Kasım): "Claude ile PR incelemesi"
  `ANTHROPIC_API_KEY` sırrı geçersiz olduğu için her PR'da 0,6 saniyede düşüyordu (hiç çalışmadı). İnceleme adımı artık
  öneridir (`continue-on-error`): düşerse iş yeşil biter, PR'ın denetimlerinde ve işin özetinde "İnceleme çalışmadı"
  uyarısı görünür. Sırrı yenilemek sahipte (docs/planlar/DEVAM.md § 0 madde 3).
- **Yeni şube site ve uygulama olmadan doğar** (dal yeni-sube-sitesiz, 29 Kasım; [docs/planlar/sube-urunleri.md](docs/planlar/sube-urunleri.md)
  E1, P2): sahibin sözü "Başka şubelerde lafmobil uygulaması ve e-ticaret sitesi olmayacak". Şubeye yeni özellik `site`
  (ekranda yok, formdan değiştirilemez; göç 0102 yalnız Tuzla ve Marina'ya ekler). Kurulum kodu, kasa açılışı ve
  `GET /api/panel/pos/baglanti` site adresi ve anahtarını yalnız `site`'ı olan şubeye verir; Uzaktan çifti herkese.
  Yeni şubenin varsayılanı yalnız yemek kartı (uygulama siparişi ve garson çağır yok). Tuzla ve Marina'nın yanıtı ve
  özeti değişmedi (testle sabit). Belgeler: [docs/ASILPOS.md › Site bağı](docs/ASILPOS.md), [docs/SUBE.md › Şube özellikleri](docs/SUBE.md).

- **Var olan ürünü sitede açıp bağlama: "Sitede aç ve bağla"** (bu PR, 29 Kasım; kullanıcı belgesi
  [docs/SITE-MENU.md › Var olan ürünü sitede açmak](docs/SITE-MENU.md)): sahip ürünü "Sitede de satılsın" görünmeden
  önce ekledi; ürün yalnız panelde kaldı, kasada ve Uzaktan'da görünmedi. Ürün kartının Site menüsü kartında, ürün bağlı
  değilken ve koşullar tutarken "Sitede aç ve bağla": kalem sitede açılır, var olan satır(lar) bağlanır (M ve L
  birlikte), yeni panel ürünü açılmaz. İlk açılış hatası da düzeldi: panelin kopyasında `writesCreate` yokken Ürünler ve
  ürün kartı sayfası eşitlemeyi bekler (en çok 8 sn). Göç yok.

- **Yeni ürün sitede de açılır: "Sitede de satılsın"** (bu PR, 29 Kasım; B2,
  [docs/planlar/menu-yonetimi.md](docs/planlar/menu-yonetimi.md) §4.3; kullanıcı belgesi
  [docs/SITE-MENU.md › Sitede de satılsın](docs/SITE-MENU.md)): sahibin sözü "ladmin'den ürün ekleyince yansımadı AsilPOS'a".
  Ürünler › Yeni ürün'de site bağı kuruluyken ve site kalem açma ucunu duyurduysa (`writes.create`) "Sitede de satılsın
  (uygulama, web ve AsilPOS kasaları)" anahtarı (varsayılan açık): sitedeki ad, sitenin kategorisi, M ya da tek fiyat,
  isteğe bağlı L, KDV, "Menüde hemen görünsün". Kalem önce sitede açılır (`POST /api/panel/menu/items`, imzalı,
  `requestId` pencere açıkken sabit), aynı istekte panel ürün(ler)i açılıp bağlanır; uygulamaya, webe ve kasalara
  kendiliğinden gider. Sitenin 201, 200 `created:false` ve 409 `duplicate_name` yanıtları site ile sözleşme notundaki gibi;
  zaman aşımı ve 5xx'te panelde hiçbir şey yazılmaz. Site bağı yoksa seçenek hiç görünmez, eski sitede tek cümle.
  Bu adımda yalnız ana şube için ürün açar (sahibin sözü, 29 Kasım: "Marina ayrı ürün ekleyeceğim, Tuzla ayrı"):
  seçenek yalnız Tümü ya da ana şube seçiliyken, etiketi "Sitede de satılsın (<ana şube>: web ve uygulama)"; başka
  şubede yerinde tek cümle ("şimdilik yalnız <ana şube> için"; ürün kasadan ya da Uzaktan'dan), eylem de reddeder.
  Öteki şubenin ürününü panelden açmak sonraki adım (`docs/planlar/sube-urunleri.md`).
  Kapalıyken bugünkü Yeni ürün aynen. Göç yok. Sitedeki uç (B1) ayrı PR'da (laffogato); bu PR ondan sonra birleşir.

- **Ay sonu tahmini: kart** (bu PR, 29 Kasım; L3 adım 2, PR-2,
  [docs/planlar/ay-sonu-tahmini.md](docs/planlar/ay-sonu-tahmini.md) §16 madde 2; kullanıcı belgesi
  [docs/AY-SONU-TAHMINI.md](docs/AY-SONU-TAHMINI.md)): Genel bakış'ta KPI satırının altında ve Gelir-gider'de (seçili yıl
  süren ayı içeriyorsa) yıl kartlarının altında "{Ay} ay sonu tahmini" kartı: Bugüne kadar (Gelir-gider'in bu ayki sütunu;
  "Net" aynı ayın KÂR / ZARAR hücresi, testli), Böyle giderse ay sonu (temkinli / orta / iyimser, dökümüyle), Zarar
  etmemek için (bu ayın başabaşı, kalan N günde günde en az), tahmin edilen kalemler, gün gün tahmin, uyarılar. Online
  kanalda yok; müdür ve personel görmez; muhasebeci Gelir-gider'de kişisiz ve açamadığı ekrana bağlantısız görür. Genel
  bakış'ın eski tahmini (`dashboard().forecast`, "{Ay} gidişatı" kartı, eski döküm) kalktı; "Ay sonu tahmini kâr/zarar"
  KPI'ı kartın orta tahmini. Excel'in Özet'i ve Claude'un `ay_ozeti` › `tahmin`'i aynı hesaptan. Standart ayın başabaşının
  adı her yerde "Olağan bir ayda günlük başabaş". Hedef kâr (PR-3) ve uyarılar (PR-4) sırada. Göç yok.

- **Ay sonu tahmini: hesap motoru ve testleri** (bu PR, 28 Kasım; L3 adım 2, PR-1,
  [docs/planlar/ay-sonu-tahmini.md](docs/planlar/ay-sonu-tahmini.md) §16 madde 1): Gelir-gider motoruna ayın ay sonu
  görünümü (`pnlMonth(ay, { monthEnd })`: aylık kalemler, maaş ve stopaj ayın tamamıyla, günlük kalem tahmini açık günle,
  part-time Vardiya planıyla; ayrı önbellek); `monthEnd`'siz her çağrı bugünkü sonucu birebir verir (biten ayda hücre hücre
  özdeşlik testi; canlı verinin yerel kopyasında main'deki motorla salt okur karşılaştırma "aynı"). Veri kümesine üç alan
  (`tillRecent`, `viewBranches`, `closedByBranch`), yeni sorgu yok. Saf hesap `src/lib/calc/ay-sonu.ts` (kalan günlerin
  cirosu haftanın gününe göre, oranlar, ay sonu kârı ve aralığı, başabaş, hedef kâr, uyarı koşulu) ve metinleri
  `src/lib/calc/ay-sonu-text.ts`; belgenin yedi altın örneği kuruş duyarlığında. Ekran, zil, e-posta ve dışa aktarım
  değişmedi (PR-2..4). Göç yok.

- **AsilPOS'a geçen şubede ModPOS kartları ve uyarıları görünmez** (bu PR, 28 Kasım; L4; sahibin sözü: "Marina için
  ModPOS artık yok, tamamen AsilPOS'a geçtik"): "Bu şubenin ModPOS'u var mı?" tek saf yardımcıdan
  (`src/lib/modpos/kapsam.ts`; [docs/arsiv/MODPOS-API.md › Hangi şubede görünür](docs/arsiv/MODPOS-API.md#1b-hangi-şubede-görünür-28-kasım-2026)).
  Sabah işi ve "Bu günü çek"in koşucusu kasası ModPOS olmayan şube için anahtarı ortamda dursa da ModPOS'a istek
  göndermez. Ayarlar › ModPOS API'nin açıklaması hangi şube için olduğunu adıyla söyler ("Tuzla için"), hiçbir açık
  şube ModPOS'ta değilse kart ve gezinme satırı çıkar. Yöneticinin Yardım'ı ModPOS adımını ve cümlelerini yalnız
  ModPOS'lu şube varken ve adıyla, Personelin Yardım'ı şubesinin kasasına göre gösterir (Marina'nın personeli ModPOS
  yönergesi görmez). Asistanın kılavuzunda ModPOS ayrı konu ("… (Tuzla için)"), ModPOS'suz kurulumda yok. Kayıp
  önleme'nin "ModPOS iptal göndermez" notu yalnız dönemde ModPOS günü varken; haftalık özetin kaynak adı "kasadaki
  fiyatlar". Tuzla'nın çekimi, föyü, zili ve ekranları aynı; Marina'nın ModPOS dönemi (22 Kasım'dan önceki günler)
  raporlarda aynen kalır. Göç yok, tablo ve ayar silinmedi. Marina'nın geçiş günü panelde girili: 22 Kasım 2026
  (26 Kasım veri kopyası).

- **Mutabakat bölümü kaldırıldı** (bu PR, 28 Kasım; sahibin isteği: "ladmin'deki Mutabakat kısmını kaldır"): Kâr &
  ödemeler › Mutabakat (banka ve tedarikçi ekstresi eşleştirmesi, POS hakediş karşılaştırması), ekranı, eylemleri, okuma
  yolu ve saf modülü gitti; menüden, ⌘K'dan, yetki tablosundan, Yardım'dan, Hesabım › Şube görünümü'nden (Mutabakat
  alanı) ve asistanın bilgi tabanından çıktı. Eski adresler (`/panel/mutabakat`, `?sekme=pos` gibi sorgulular dahil)
  Gelir-gider'e "Mutabakat bölümü kaldırıldı" notuyla yönlenir. **Nakit planı, Ödemeler ve Gelir-gider aynı**: Mutabakat
  onlara rakam vermiyordu, testleri değişmedi. Tablolar (`recon_statements`, `recon_lines`) ve bloke günü ayarı
  silinmedi, yedek taşır; göç yok. Yüklenmiş ekstreler KVKK saklama süresiyle (yüklendiği gün + 90) günlük işte eskisi
  gibi silinir. Belge arşivde: [docs/arsiv/MUTABAKAT.md](docs/arsiv/MUTABAKAT.md).

- **Menü ve fiyat yönetimi her yerden: tasarım belgesi** (bu PR, 29 Kasım; sahibin 28 Kasım gece istekleri,
  [docs/planlar/menu-yonetimi.md](docs/planlar/menu-yonetimi.md)): tek kaynak site; panel arka ofis (ürün ekle, menüden
  kaldır, fiyat, şube fiyatı); Uzaktan site ürününde panel üzerinden (önce bağlantı, sonra ayrı anahtarlı panel ucu),
  kasa ürününde kasaya komut; kaldırmak sitede yeni "menüden kaldırılmış" durumu, silme değil; kasa yeni ürünü ve
  fiyatı gün açıkken bir buçuk dakikada alır, "Menüyü yenile"; arayüzde "lafmaliyet" yerine "Asil yönetim paneli".
  Sitesi olmayan işletme (yeni müşteriler) §16'da: site bağı yalnız iki şubemizde, başka her kurulumda kapalı.
  Uygulama aşağıda (Devam eden).

- **Ay sonu kâr tahmini ve başabaş: tasarım belgesi** (#196, 28 Kasım; L3 adım 1,
  [docs/planlar/ay-sonu-tahmini.md](docs/planlar/ay-sonu-tahmini.md)): "Bugüne kadar" Gelir-gider'in bu ayki sütunu;
  kalan günlerin cirosu haftanın gününe göre (temkinli / orta / iyimser); bu ayın başabaşı ve "kalan N günde günde en
  az"; isteğe bağlı hedef kâr; zarar tahmininde zil ve Haftalık özet maddesi. Eski Genel bakış tahmini bu kartla
  değişir. Göç yok. Uygulama aşağıda (Devam eden).

- **Şube ve yönetici işleri yalnız Yönetim konsolunda; ladmin'de salt okunur** (#194, 28 Kasım; K-C,
  docs/planlar/yonetim-konsolu.md, docs/ROLLER.md › Asıl yönetici): `requireAnaAdmin` yalnız geçerli konsol oturumunu
  kabul eder; asıl yönetici ladmin'in oturumuyla gelirse "Bu iş Yönetim konsolunda yapılır", öteki yönetici bugünkü
  "yalnız asıl yönetici" cümlesini alır (ret parola sorusundan önce, hiçbir şey yazılmadan). Şubenin adı, açılış günü,
  POS oranı, e-postası; müdür, muhasebeci ve personel hesapları ladmin'de aynen. ladmin'de Şubeler'in şube ekleme
  düğmesi, düzenleme penceresinin tür / kasa programı / açık-kapalı alanları ve silme, AsilPOS bağlantısı kartının
  anahtar alanı ve düğmeleri, Ayarlar › AsilPOS'un geçiş günü düzenleyicisi yerine salt okunur durum ve tek cümle
  (asıl yöneticiye konsola bağlantı). Menüden ve komut paletinden "Şube ekleme" kalktı; `/panel/sube-ekleme` asıl
  yöneticiyi konsola yönlendirir. Konsol › Yöneticiler'e yöneticinin adı ve giriş e-postası eklendi. Yardım, asistan
  kılavuzu ve belgeler konsolu gösterir. Göç yok; kasanın uçları ve kasa açılışı değişmedi.

- **Yönetici hesaplarını yalnız asıl yönetici yönetir; konsolda Yöneticiler sekmesi** (#190, 28 Kasım; K-B,
  docs/planlar/yonetim-konsolu.md, docs/ROLLER.md › Yönetici hesapları): bir yönetici hesabına dokunan iş (önceki ya da
  sonraki rol yönetici: yönetici açmak, yöneticilik vermek ve almak, yöneticinin e-postası, parolası, erişimi, silme,
  iki adımlıyı sıfırlama, kilit açma, oturum kapatma, giriş bağlantısı) yalnız asıl yöneticinin; ret parola sorusundan
  önce. Öteki yöneticiler müdür, muhasebeci ve personel hesaplarını bugünkü gibi yönetir, başka bir yöneticinin yalnız
  adını değiştirir, kendi hesabını Hesabım'dan. Asıl yöneticinin adresi hesap yokken de alınamaz. Konsol ›
  Yöneticiler (`/yonetim/yoneticiler`): liste, Yönetici ekle, Yöneticilik ver, İşlemler; üstte asıl yöneticinin iki
  adımlı durumu ve kalan kurtarma kodu. ladmin › Kullanıcılar'da yönetici satırları herkese salt okunur, Yönetici rolü
  kapalı. Kurtarma betiği `scripts/asil-yonetici-kurtar.ts` ve docs/DEPLOY.md › Asıl yönetici kilitlenirse. Göç yok.
  Kalan: K-C (ladmin'deki şube düğmelerinin kaldırılması, `/panel/sube-ekleme` yönlendirmesi, asıl yönetici
  eylemlerinin yalnız konsol oturumunu kabul etmesi).

- **Yönetim konsolu: şube işlemleri** (#189, 28 Kasım; K-A'nın ikinci yarısı, docs/planlar/yonetim-konsolu.md,
  docs/SUBE.md › Şube işlemleri): Şubeler ve kasalar'da her şube satırından "Şube işlemleri" sayfası (`/yonetim/sube/[id]`):
  kapatma ve yeniden açma, tür ve kasa programı (AsilPOS'tan ModPOS'a dönüşün onayı aynen), AsilPOS'a geçiş günü (kapalı
  dönem kuralı aynen), kasa anahtarını döndürme ve silme, eski anahtarı silme (parolayla, konsol oturumuyla), şubeyi
  silme (yalnız kaydı olmayan). Canlı şubede (son 7 günde gün sonu; bugün Marina) belirgin uyarı. Kasa anahtarı kartı ve
  geçiş günü formu `src/components/sube-islemleri/`'ye taşındı (ladmin ve konsol aynı bileşen). `updateBranch`'te
  kimlikten başka her alan isteğe bağlı; ladmin'in penceresi açık / kapalı, tür ve kasa programını yalnız değiştiyse
  gönderir. Kasaya giden metinler "Yönetim konsolu" der (adres yok). ladmin'in görünümü değişmedi; göç yok.
  Kalan: K-C (ladmin'deki düğmelerin kaldırılması, `/panel/sube-ekleme` yönlendirmesi, asıl yönetici eylemlerinin
  yalnız konsol oturumunu kabul etmesi); K-B yukarıda.

- **Yönetim konsolu: ayrı oturum ve giriş, kabuk, Şubeler ve kasalar** (#187, 28 Kasım; K-A'nın ilk yarısı,
  docs/planlar/yonetim-konsolu.md): `yonetim.laffogato.net` (yalnız asıl yönetici), ayrı belirteç ve çerez,
  `requireYonetim`, kendi girişi (başka her e-posta kayıtsız adres gibi yanıtlanır), alan adı kuralı (konsolda yalnız
  `/yonetim/*`; `/api/*` 404 `yanlis_adres`; panel adresinde proxy aynı), iki sekme: Şubeler ve kasalar (Şube ekleme'nin
  ortak bileşeni) ve Lisans ve güncelleme (Merkez bağlantısı, kasa durumu özeti). ladmin'in ekranları değişmedi.
  Kalan: alan adının Vercel'e eklenmesi (kod canlıya çıktıktan sonra; docs/DEPLOY.md › Yönetim konsolu alan adı).

- **Kasa açılışı uçları, ilk personel, Kasayı serbest bırak** (bu PR, 28 Kasım; P-B2,
  docs/planlar/kasa-acilis-ve-asil-yonetici.md): `POST /api/asilpos/acilis/giris` (asıl yöneticinin ladmin girişi;
  panelin giriş korumaları aynen, ortak modül `src/server/auth/giris-korumalari.ts`; çerezsiz, 15 dakikalık belirteç ve
  seçilebilir şubeler), `.../bagla` (boş şubeye bağlar, yanıt kurulum koduyla aynı biçimde; kurulu şube her zaman 409
  `zaten_kurulu`, anahtar dönmez; devralma yok), `.../teslim` (kasa ilk personeli aldığını şube anahtarıyla imzalı
  onaylar). Kasa kaydı `asilpos.kasa:<şube>` (kasa açılışı, kurulum kodu ve serbest bırakma yazar; kasa durumu önce ona
  bakar, kayıtsız Marina kurulu, eski deneme günlü Tuzla boş); "Bilgisayara kur" şubeyi hazırlar (ModPOS şubesi de kasada
  seçilebilir). Şube ekleme'de ilk personel (Patron, Müdür, Barista: ad ve PIN; mühürlü, yedek dışı, kasanın açık
  anahtarıyla şifreli teslim, onayla ya da 24 saat / 30 gün sonra silinir) ve **Kasayı serbest bırak** (asıl yönetici,
  ad ve parola; anahtar yenilenir, bekleyen kodlar iptal, kayıt boş). Kurulum koduna isteğe bağlı `kimlik`,
  `acikAnahtar` ve yanıtta `personel` (eski kasanın yanıtı aynı). Göç yok; var olan uçların yolu, gövdesi, imzası
  değişmedi. docs/ASILPOS.md › Kasa açılışı (`tests/kasa-acilis.test.ts`, `tests/kasa-acilis-db.test.ts`).
- **Asıl yönetici ve Şube ekleme sayfası** (bu PR, 28 Kasım; P-B1, docs/planlar/kasa-acilis-ve-asil-yonetici.md):
  şube açmak, kapatmak, silmek, kasa programını değiştirmek, kasa kurmak, kasa anahtarını döndürmek ve geçiş gününü
  değiştirmek yalnız asıl yöneticide (`requireAnaAdmin`; öteki yönetici "Bu işlemi yalnız asıl yönetici yapar: …" alır,
  ekranda alanlar kapalı ve nedeni yazılı). Asıl yöneticinin hesabı korunur: başka yönetici e-postasını, parolasını,
  rolünü, erişimini değiştiremez, silemez, iki adımlısını sıfırlayamaz, kilidini açamaz, oturumlarını kapatamaz, ona
  bağlantı üretemez; hiçbir hesap adresini asıl yöneticinin adresine çeviremez; o hesap açıldıktan sonra o adresle
  hesap açılamaz. Kullanıcılar & roller'de "Asıl yönetici" etiketi; Hesabım'da asıl yöneticinin e-postası sabit. Şube
  kapatılınca bekleyen kurulum kodları iptal olur, kapalı şubenin kodu 410 alır (yanıt biçimi aynı). Yeni **Ayarlar ›
  Şube ekleme** (`/panel/sube-ekleme`, yalnız asıl yöneticinin menüsünde): yeni şube, şubelerin kasa durumu ("Kasa
  kurulu değil" / "Kurulum bekliyor" / "Kasa kurulu · son gün"), "Bilgisayara kur" (kurulu kasa varsa önce onay; sonuç
  penceresinde şube, e-posta, giriş hesabı, bağlantı, son geçerlilik, dört adım). Şubeler'deki "AsilPOS kasası kur"
  kartı ve "Şube ekle" düğmesi kalktı; düzenleme penceresinin e-postası şubenin kendisinden dolar ve her yöneticide
  kaydedilir. Göç yok, kasanın çağırdığı uçların yolu ve gövdesi değişmedi. docs/ROLLER.md › Asıl yönetici,
  docs/SUBE.md › Şube ekleme, docs/ASILPOS.md › Şube kurulumu (`tests/asil-yonetici.test.ts`,
  `tests/asil-yonetici-db.test.ts`).
- **Personele kör sayımlı WhatsApp metni** (bu PR, 28 Kasım; sahibin bildirimi: "WhatsApp kopyala gitmiş ladmin'de, o
  olsun"): Marina'da (AsilPOS günü, kör kasa) personelin Kasa raporu kartında **WhatsApp ile gönder** ve **Metni
  kopyala** yine var. Metin sayımsız: açılış, sayılan nakit, teslim, olması gereken, kasa farkı, ertesi güne devir,
  açılış ↔ devir uyarıları ve "Değişen" satırı yok; kasa bölümünde nakit satış, giren, çıkan (kasadan çıkan satırlarıyla)
  ve "Kör sayım: açılış, sayılan nakit ve kasa farkı yalnız yöneticide."; not personelin kartındaki gibi süzülür.
  Sunucunun eylemi (`cashReportWhatsapp`) artık reddetmez, aynı metni verir. Düzenle ve silme isteği personelde yine yok.
  Yöneticinin metni ve Tuzla (ModPOS) günü bayt bayt aynı (altın metinle sınandı; `tests/whatsapp-kor.test.ts`,
  `tests/roller-db.test.ts`). docs/ASILPOS.md › Kör kasa.

- **Denetimin küçük hataları (bu PR, 28 Kasım)**: denetimin beş bulgusu, her biri kendi testiyle.
  - Satış yapıştırma: özet satırı deseni doğrusal zamanda (ReDoS). "toplam 111…1x" gibi bir ad süreyi her rakamda ikiye
    katlıyordu (40 rakam saatler); desen sunucuda da çalışır (İçe aktar, dosya yükleme, Genel bakış). Ad temizliği de
    uzun hücrede karesel süre almaz (`tests/satis-ozet-redos.test.ts`).
  - Muhasebeci ekranlarında yazma düğmesi ve açamayacağı ekrana bağlantı görmez: Faturalar, Gelir-gider, Aylık
    harcamalar ve Kasa raporu salt okunur çizilir (`src/lib/roles.ts` › `isReadOnly`, `openableHref`; docs/ROLLER.md ›
    Muhasebeci; `tests/muhasebeci-salt-okunur.test.ts`, `tests/muhasebeci-ekran-db.test.ts`).
  - Yükleme iskeleti rol okunmadan yönetici sekmelerini çizmez: İşçilik / ciro'da müdür Raporlar'ın, Aylık
    harcamalar'da muhasebeci Giderler'in sekmelerini bir an görüyordu (`tests/yukleme-iskeleti-rol.test.ts` bütün
    sayfaları tarar).
  - Şubesi kapalı müdür bildirim almaz: panele giremeyen müdüre Web Push ve e-posta gitmeye devam ediyordu
    (`src/server/notify/reachable.ts`; docs/BILDIRIMLER.md › Alıcılar ve hesaplar;
    `tests/kapali-sube-mudur-bildirim-db.test.ts`).
  - "Tümü"de kart (banka POS) komisyonu şube görünümlerinin toplamı: kasa kartı olmayan aylarda toplam ciroya tek oran
    uygulanıyordu (docs/KOMISYON.md; `tests/kart-komisyonu-tumu.test.ts`).
- **Site Next.js 16.4.6** (laffogato #303, 28 Kasım): sitenin açıklı sürümü (16.3.8) güncellendi.
- **Vergi bölümü kaldırıldı** (bu PR, 27 Kasım; sahibin kararı: vergiyi muhasebeci yürütüyor, "veriler silinmesin"):
  kenar çubuğundaki **Vergi, KDV, SGK** grubu ve dört ekranı (Özet, Vergi kârı, Demirbaş, Muhasebeci / Kurallar), vergi
  modülü (`src/lib/tax`), eylemleri, matrah, vergi kârı, geçici ve kurumlar vergisi, beyanlar (KDV, muhtasar), vergi
  takvimi, devreden KDV, KDV ödemesi tahmini, muhasebeciye sorulacaklar, dışa aktarımın Vergi sekmesi ve asistanın vergi
  rehberleri gitti. **Nakit planında vergi tahmini yok**: KDV kartı, KDV / KDV-2 / muhtasar / geçici vergi / damga
  satırları ve "Tahmine katılanlar"daki iki anahtarı kalktı; vergi ödemeleri Ödemeler'e tutarıyla yazılınca düz
  hatırlatıcı olarak girer. Kalanlar: ürün ve fatura KDV'si, yazarkasa Z'sinin KDV dökümü, muhasebeci paketi, maaşların
  SGK'lı işveren maliyeti (Giderler, Maaşlar, Gelir-gider), Gelir-gider'in "Kira stopajı" maliyeti, dönem kapanışı
  (zaten Ayarlar'da). Nakit planının maaş ve SGK'sı yasal bordroyla (`src/lib/bordro`; rakam değişmedi, Eylül SGK
  25.956,18 ₺); stopajlı sabit gider eskisi gibi net ödenir (stopajı muhasebeci öder, planda satırı yok). Eski adresler
  (`/panel/vergi` ve alt sayfaları) Genel bakış'a "Vergi bölümü kaldırıldı" notuyla yönlenir (muhasebeci Muhasebe'ye).
  Muhasebecinin ekranlarından Vergi çıktı, alt menüsünde yerine Harcamalar. Tablolar (`tax_assets`, `tax_filings`,
  `tax_adjustments`), sütunlar ve saklı ayarlar (`tax.settings`, `payments.vat-paid`, nakit planının eski devreden KDV'si)
  silinmedi; göç yok. Belge arşivde: [docs/arsiv/VERGI.md](docs/arsiv/VERGI.md).

- **Şube ayrımı** (bu PR, 27 Kasım; #167'nin üstünde; docs/SUBE.md › Şube ayrımı): soldan bir şube seçilince panelin
  her ekranında yalnız o şubenin bilgisi görünür: kasa, satış, faturalar, ödemeler, onaylar, zil, Bugün, raporlar,
  kişi seçicileri, Maaşlar, Kullanıcılar & roller, sabah e-postasının önizlemesi, panel asistanı, bağlantı (MCP), dışa
  aktarım ve muhasebeci paketi. "Tümü"de her şey bugünkü gibi; işletme geneli fatura ve gider her şubede görünür ama
  şubenin kârına girmez. Bugüne dek bilerek firma geneli olan ekranlar (Ödemeler, Nakit planı, Tutarlılık, Mutabakat,
  Tedarikçi bakiyeleri, Stok değeri, Komisyon, Şubeleri yan yana, İşletme geneli giderler) kişinin kendi
  ayarıyla: **Hesabım › Şube görünümü**'nde ekran ekran **Yalnız şube | Firma geneli** (düğmeler: Hepsi yalnız şube,
  Hepsi firma geneli, Varsayılanlara dön; seçim hemen kaydedilir, yalnız o hesabındır). Ekranın üstündeki çip
  (**Firma geneline geç** / **Yalnız Marina'yı göster**) aynı ayarı o ekran için yazar. Yöneticinin varsayılanı her
  yerde "Yalnız şube", muhasebecininki ekranına göre (İşletme geneli giderler "Tutarla göster"); müdür ve şubesine
  kilitli personel hep kendi şubesinde (ayar yok). **Vergi şubeye bölünmez** (sahibin kararı, 27 Kasım: "Vergi ile ilgili
  olan kısımları tamamen çıkar"; açıklaması: "gelir vergisi matrah vs o kısımdan bahsettim, sidebar değil; ürün KDV'si
  falan hesaplansın, nasıl doğruysa öyle olsun"): matrah, vergi kârı, geçici vergi, beyanlar (KDV, muhtasar), vergi
  takvimi, devreden KDV ve KDV ödemesi tahmini firma geneli. Vergi'nin üç sekmesi her kipte firmanındı (ayarı yok,
  şubenin payı ve matraha katkı kartları kalktı); aynı gün sahip bölümün tümden kaldırılmasına karar verdi (yukarıdaki
  madde: "menüde yerinde" notu geçersiz). Nakit planının şube kipinde vergi ve SGK hiç yok ("Vergi ve SGK ödemeleri
  firma geneli: Tümü'de görünür"; İşletme geneli satırında da yok). **Ürün ve fatura KDV'si şubede doğru kalır**:
  ürünün KDV dahil ve hariç fiyatı, satışların, şubenin faturalarının ve yazarkasa Z'sinin KDV'si Tümü'deki gibi; dışa
  aktarımın şube dosyasında Faturalar'ın KDV toplamları, şubenin muhasebeci paketinde KDV sütunları, Özet'in KDV
  satırları ve Z KDV dökümü durur, altlarında "KDV beyanı firma geneli: beyan için Tümü dosyası / bütün şubelerin
  paketi" notu. Hep firma geneli kalanlar (tam yedek, vergi ve SGK, banka
  ekstresi ve açılış bakiyesi, Paraşüt eşitlemesi, menü, reçete, hammadde fiyatı, tedarikçi kütüğü, site siparişleri)
  Hesabım'da gerekçesiyle listeli. Göç 0101 (şube görünümü; kontrol listesi kaydı, işlem geçmişi, gönderim
  günlüğü ve yatırıma şube). Bağımsız doğrulama (iki şubenin işaretli kayıtlarıyla 259 sınama, Tuzla silinince
  Marina'nın görünümü aynı mı) sekiz sızıntı buldu, hepsi kapandı: Faturalar'ın cari bağları, sabah e-postasının şube
  grubunun Paraşüt bölümü, Mutabakat POS'un şube karoları ve ekstre yükleme penceresi, Maaşlar'ın hesap seçicisi,
  Kullanıcılar & roller, Site menüsü ve Reçete defterinin bekleyen yeni ürün önerileri (müdürün kilidini aşıyordu).
  Sahibin kararına kalan: İşletme geneli giderler için "Ciroya göre pay et" kipi. (Nakit planının İşletme geneli
  satırındaki vergi ve Vergi'nin muhtasar dökümü soruları sahibin kararıyla kapandı: vergi hiçbir yerde şubeye bölünmez;
  Vergi bölümü de kaldırıldı.)

- **Anahtar değişimi uyumu** (bu PR, 27 Kasım; docs/ASILPOS.md › Şube kurulumu › Anahtar değişimi): 26 Kasım'da iki
  anahtar yalnız panelde değişti, kasa gece uyguladı, Uzaktan ve site eskisini tuttuğu için Uzaktan bir gün dondu. Panel
  artık kasanın bağlantı sorgusunu (uyguladığı ve güncel sürüm) şubeye göre saklar ve kendi dağıttığı anahtarın Uzaktan'da
  ve sitede kabul edildiğini kasanın imzasıyla sınar (sabah işi, Ayarlar › AsilPOS (kasa) › Anahtarları sına, kasanın
  raporu değişince; saatte en çok bir). Reddeden uç kartta ve yöneticinin zilinde uyarı olur, değişkenlerin adlarıyla adım
  adım (kasa uyguladıysa kırmızı, bekliyorsa turuncu); anahtar hiçbir yere yazılmaz. Belgede iki anahtarlı yeni sıra (önce
  Uzaktan ve site, `_ONCEKI` ile; sonra panel; kasalar uygulayınca `_ONCEKI` silinir). Fotoğraf okumasının istemleri banka
  kısmının kıyas başlığını iki adla da bilir (`PAVO - ASILPOS KARŞILAŞTIRMA`, AsilPOS #189'dan sonra; eskisi de). Kasa
  tarafı kasa deposunun uyum dalı (Uzaktan `_ONCEKI`'yi tanır), site tarafı sitenin uyum dalı: iki uçta `_ONCEKI` yayında
  değilken yeni sıranın 2.–3. adımı kullanılmaz (belge söyler). İnceleme düzeltmeleri (aynı gün): turuncu uyarı uç
  `_ONCEKI`'yi tanıdığını söylemedikçe uçtaki değeri değiştirtmez, paneli eskiye döndürtür (panel önce yayına çıksa da
  perşembe tekrarlanmaz); kasa sorunca saatte bir sınanır (yalnız uç değişse de uyarı ertesi sabahı beklemez); uçların
  `x-laf-anahtar` başlığı okunur (yalnız önceki değer olarak kabul: "Panelin Uzaktan anahtarı eski"), Uzaktan'ın
  `/api/health` › `onceki` bayrağıyla unutulan `_ONCEKI` hatırlatılır; yayın sırası DEPLOY.md § 7.

- **Çok şubeli AsilPOS kasası ve Marina yalnız AsilPOS** (#167, 27 Kasım; docs/ASILPOS.md › Şubeler): her fiziksel
  şubenin kendi AsilPOS kasası olabilir ("yalnız bir şube" sınırı kalktı); her kasanın kendi anahtarı, geçiş günü, gün
  sonu, kasa e-postası, komisyonu ve durumu var, panel şubeyi anahtardan tanır (başka şube bildiren kasa 409). Bir günün
  sayılma kuralı tek: şubenin kasası AsilPOS ve gün o şubenin geçiş gününden önce değil; "Tümü"de her kasa kendi
  gününden, (şube, gün) anahtarlı, çift sayım yok. Marina'da ModPOS bitti (föyü çekilmez, zil ve istemler geçiş gününden
  susar; 22 Kasım'dan önceki föy sayılmaya devam eder), Tuzla ModPOS'ta. Göç 0099 yalnız veri, iki kez çalışsa da aynı.
  Bugünkü veride (yalnız Marina kasası) rakam değişmez. İnceleme düzeltmeleri: süren ayın kasa raporu beklemesi kasa
  başına ("Tümü" şube görünümlerinin toplamı); geçiş günü sonra olan kasa kendi geçiş ayına dek komisyonda föyün
  markasıyla (`tek` değil); komisyonun eksik günleri takvim günü; Marina dışındaki şubede anahtar metinleri ortamdaki
  değişkeni önermez; bir anahtar başka şubenin kasa hareketi satırını yazmaz; kurulum kodunun anahtarı kilit altında.
  Kasa tarafı kasa deposunun #188'i (ikinci kasa açılmadan önce birleşmeli).

- **AsilPOS: kasanın yeni adı panelde her yerde** (#166, 27 Kasım; docs/ASILPOS.md › Ad değişikliği (teknik)):
  ekran, e-posta, belge, kod, tablo ve ortam değişkeni; kurulu kasa, Vercel'deki eski adlı değişkenler ve eski derleme çalışmaya
  devam eder (göç 0098 yalnız genişletir). Kasa tarafı kasa deposunun #187'si. Sahibe söylenecek: Vercel'de
  `ASILPOS_SYNC_SECRET` (varsa CLOUD / SITE / KURUCU de) aynı değerle eklensin, sonra eski adlı değişkenler silinebilir; eski adları
  kaldıran daraltma göçü (A3) en erken 7 gün sonra.

- **Roller: Müdür ve salt okunur Muhasebeci; vardiyanın şube ayarları** (#163, 27 Kasım; docs/ROLLER.md): müdür şubesine
  kilitli, maaş, kişisel ücret, maliyet, karaoke tutarı ve öteki şubeleri görmez; muhasebeci yalnız okur (Muhasebe,
  Faturalar, Gelir-gider, Aylık harcamalar, Kasa raporu; Vergi 27 Kasım'da bölümle birlikte çıktı). İlk incelemenin 12 bulgusu ve ikinci bağımsız yetki
  incelemesinin doğruladığı 6 bulgu testleriyle düzeltildi. Göç 0097_roller (yalnız CHECK kısıtları; yeni roller kimseye
  kendiliğinden verilmez). Sahibe söylenecek: (1) iki adımlı doğrulama `ADMIN_2FA_REQUIRED=1` ile yönetici, müdür ve
  muhasebecide zorunlu, yoksa isteğe bağlı; (2) Hesabım'daki AsilPOS kurulum bağlantısı şubeye kilitli personele de
  görünüyordu: bekleyen bir kurulum kodu varken personel Hesabım'ı açmış olabilirse yayından sonra AsilPOS anahtarını
  döndürün; (3) bir şubenin e-postası müdür ya da muhasebeci hesabındaysa kurulum bağlantısı o adrese gitmez, başka adres
  yazılır.

- **Hata kaydı** (P3; bu PR, 27 Kasım): sunucu hataları (Next'in `onRequestError` kancası), işlemlerin beklenmeyen
  hataları (`attempt()`), tarayıcı hataları ve CSP ihlal raporları panelin veritabanında 30 gün; aynı hata tek satır
  (sayısı, ilk ve son görülüşü, hata kodu). Ekran **Ayarlar › Hata kaydı** (yalnız yönetici; Çözüldü / Hepsi çözüldü).
  Kişisel veri ve anahtar yazılmaz; kayıt isteği bekletmez ve bozamaz; günlük satır sınırı ve 2.000 satır tavanı. Göç
  `0100_hata_kaydi`. docs/HATA-KAYDI.md. Sahibe söylenecek:
  - Sunucuda hata olunca sabah e-postasının alıcılarına günde en çok bir "Panelde hata: …" e-postası gelir (yalnız
    canlıda, e-posta açıkken); ayrıntı Ayarlar › Hata kaydı'nda. Kullanıcı "Bir şeyler ters gitti" ekranındaki hata
    kodunu söylerse satır o kodla bulunur (satır son beş görülüşün kodunu tutar; kod her yayında değişir).
  - **CSP_ENFORCE kararı artık kartta:** "uygulanabilir" (son 7 günde panelin kendi kodundan ihlal yok, kayıt en az 7
    gündür tutuluyor) deyince Vercel'de `CSP_ENFORCE=1` eklenip yeniden yayınlanır; "henüz uygulanmasın" diyorsa önce
    satırlar düzeltilir. Çözüldü işaretlemek 7 günlük bekleyişi kısaltmaz: son ihlalden 7 gün sonra karar yeşile döner.
    Vercel günlüğüne bakmak gerekmez.
  - Acil durumda kayıt `ERROR_LOG_DISABLED=1` ile kapatılır. Sentry eklenmedi (isteğe bağlı; hesap açılırsa ayrı iş,
    docs/HATA-KAYDI.md § 7).
- **Excel'den tam bağımsızlık** (P2; #164 ve bu PR, 26 Kasım): başlangıç verisi uygulamanın dışında
  (`tests/fixtures/baslangic/`; tohum betiği ve testler okur), canlıda boş veritabanına kendiliğinden yüklenmiyor,
  Excel çıkarma betiği kalktı; `npm audit` geliştirme araçları dahil 0 açık; başlangıç verisindeki kişi adları uydurma
  adlarla değiştirildi (rakamlar ve altın testler aynı). docs/DEPLOY.md § 1, § 5.
- **Belge tarayıcı** (#160, 26 Kasım): tarama ekranı (kenar yeşil, köşeler sürüklenir, Belge / Gri / Renkli / Orijinal),
  canlı kamera vizörü ve otomatik çekim, kalite uyarısı ve Yeniden çek, sayfa yönü, uzun fişte Devamını çek; algılama
  ölçümle 52/96 → 89/96. Sahibe söylenecek: gerçek iPhone ve Android'de bir kez denensin.
- **Dalga 1** (#146): kör kasa, fişsiz çıkış, kasa formu taslağı, vardiya çakışması, part-time silme koruması, 09:00 zili, "Tümü" kâr dönemi, şube oranı, zil ve rozetler, büyüme gösterimi, eski Excel kalıntılarının kaldırılması, dışa aktarımın profesyonelleşmesi.
- **Uyarı satırları yalnız personelde** (#145).
- **GitHub `CRON_SECRET` eklendi** (26 Kasım 2026): kontrol listesi hatırlatmalarının yedek tetikleyicisi (Kontrol listesi
  hatırlatmaları iş akışı) yeniden çalışıyor; elle çalıştırma yeşil. Pavo'yu bekleyen gün sonu e-postasının gece
  tamamlanması da bu işten yararlanır.
- **Faturanın şubesi ve fatura sınıflandırma** (`ai/fatura-sube`'nin devamı; güncel main ile birleştirildi, doğrulandı; `claude/festive-goodall-sclggq` dalında, main'e PR'la gidecek):
  - Her faturanın şubesi: şube, İşletme geneli ya da Şubesi seçilmemiş. Tedarikçinin varsayılan şubesi, Faturalar › Tümü'de öneri kutusu, toplu seçim. Faturalar, Gelir-gider, Maliyet ve Paraşüt şubeye göre süzülür.
  - Karışık fatura kalem kalem: hammaddeye bağlı kalem mal alışı, "hammadde değil" kalem nedeninin yerine (Sarf, Demirbaş, Hizmet, Deneme). Tedarikçi kuralı, Temizlik & Sarf kategorisi, aranabilir hammadde seçici, AI isteminde faturanın bağlamı.
  - Eski kuralla rakam karşılaştırması: `scripts/fatura-kalem-karsilastir.ts`; değişen rakamlar `tests/fatura-kalem-karsilastirma.test.ts`'te kilitli (docs/PARASUT.md › 5f).
  - Sahibe söylenecek: geçişten sonra tek şube seçiliyken eski faturalar görünmez, ta ki şubeleri seçilene kadar (Tümü değişmez). Hammaddeye bağlı kalemi olan mal dışı faturaların o kalemleri geçmiş aylarda da mal alışına geçer.
- **Z raporu e-postası ve fotoğraf okuma** (26 Kasım; dal `claude/festive-goodall-sclggq`; docs/ASILPOS.md › Z raporu e-postası, docs/FOTOGRAF.md § 5):
  - Marina'da eklenen her gün sonu fotoğrafı için yöneticiye ayrı "Z raporu" e-postası: Z tutsa da ("Z raporu tutuyor"), okunan rakamlar ve fotoğrafın kendisi ekli. Tuzla'nın kasa e-postasında fotoğraf yazılanlarla tutuyorsa yeşil satır.
  - Yüklenirken okunamayan (ya da yalnız kodla okunan) fotoğraf sonradan yeniden okunur. Fatura okumaları fotoğrafların günlük yapay zekâ hakkını yemez (kendi havuzu).
  - ModPOS Z'si, yazarkasa Z'si ve fiş önce ucuz modelle (Haiku), okunuş eksik ya da tutarsızsa bir kez güçlü modelle okunur.
  - Sahibe söylenecek: "Z raporları okunmuyor"un canlıdaki nedeni günlüklerden doğrulanamadı (Vercel günlüklerine erişim yok); koddan bulunan iki neden kapatıldı. Yayından sonra bir gün izleyin; Ayarlar › Fotoğraftan okuma'da okuma açık ve `ANTHROPIC_API_KEY` tanımlı olmalı.
- **Dalga 2/3 paketleri (ilk grup)** (26 Kasım; `claude/festive-goodall-sclggq`): Tuzla'da kör sayım ve Kime + Teslim defteri,
  KDV tahmini yazarkasa Z'sinden; onay istekleri ve vardiya değişikliği bildirimi, gelecek hafta hatırlatması, yönetici
  iki adımlı doğrulama zorunlu ve yeni cihaz uyarısı, telefonda üst çubukta şube; otomatik haftalık yedek ve veritabanı
  kota uyarısı; banka / tedarikçi ekstresi ve POS hakediş mutabakatı. Sahibe söylenecek: yayından sonra iki adımlısı
  olmayan yönetici ilk açılışta kurulum ekranına düşer (telefonda doğrulama uygulaması hazır olsun); Tuzla'da kör sayım
  hemen açılır (istenmezse Şubeler › Tuzla › Kör sayım).
- **Marina gün sonu e-postası gece kaybolmaz** (dal `claude/peaceful-maxwell-ov7ms7`): 25 Kasım akşamı e-posta gitmedi.
  Pavo beklemesi (#141) sonraki bir tetiğe kalıyordu ve gece tetik yoktu. Bekleme artık aynı istekte biter
  (`settlePavoWait`): sonuç gelmezse e-posta ~38 sn'de Pavo'suz gider. AsilPOS'un `bankPosPending` alanına uyulur;
  bekleme ilk gelişten sayılır. Ayrıntı: docs/ASILPOS.md "Pavo'yu bekler". AsilPOS tarafı AsilPOS deposunda (`lafpos`) aynı adlı dalda.
- **E-postalar ortak tasarımda** (aynı dal): `src/lib/email-kit.ts`. Ferah kart, telefonda tek sütun; bütün e-postalar
  aynı kabuk ve parçaları kullanır. İçerik, bağlantı ve düz metin aynı kaldı.
- **Gün sonu zinciri sağlamlaştı** (dal `wt/lm-takip`, 26 Kasım): sabah işi işi bekleyen günleri önce ve yeniden eskiye
  işler (dünkü gün ilk; süre yetmezse adım hata); AsilPOS'un reddedilen günü yöneticinin zilinde ("Marina gün sonu
  alınamadı: …", gün ve neden başına bir kez). Ayrıntı: docs/ASILPOS.md "Sabah işinin sırası", "Zil".

- **Dalga 2/3 paketleri (ikinci grup)** (26 Kasım; `wip/entegre`, sonraki PR): Raporlar (şube karşılaştırma, işçilik /
  ciro, Marina kaçak raporu, kayıp önlemenin panel tarafı); stok tahmininde Marina'nın online siparişi, kaç gün yeter ve
  eşik önerisi; asistanın şube fiyatı, açık ekranın şubesi ve iş günü; muhasebeci paketi, kontrol listelerinin aylık
  PDF'i, dönem kapanışı ve reçete geçmişi; personel belgeleri, avans ve asistana fiş fotoğrafı. Göçler 0093 (muhasebe),
  0094 (personel). Sahibe söylenecek: Ayarlar › Muhasebeci paketi'ne muhasebecinin adresi yazılmadıkça paket gitmez;
  Marina'nın online ay kaydı yayından sonra işletmeninkiyle bir kez karşılaştırılmalı (site şubeyi süzmüyorsa tahmin
  online tüketimi fazla düşer). Paraşüt güvenliği (aynı vergi no sorusu, POST + tek kullanımlık bağlantı, AsilPOS anahtarı hemen
  geçersiz) ve CSP: tam politika önce yalnız raporlar (Report-Only); raporlar 27 Kasım'dan beri hata kaydında, karar
  Ayarlar › Hata kaydı'nda (yukarıda).

## Devam eden (26 Kasım akşamı)

Sıra, kurallar ve ayrıntı: [docs/planlar/DEVAM.md](docs/planlar/DEVAM.md). Kod paketleri:
- **[İkisi] Kasa bilgisayarından gün sonu fotoğrafı** (GF1; sahibin 30 Kasım 23:00 isteği): panel payı PR #251 açık
  (dal `gf1-gun-sonu-fotografi`): imzalı `POST` / `GET /api/panel/pos/gun-fotografi`, fotoğraf panelden eklenenle aynı
  depo, rapor ve okuma; göç yok. Kalan: kasa payı (AsilPOS deposu), yalnız
  [docs/ASILPOS.md › Kasanın gün sonu fotoğrafı](docs/ASILPOS.md#kasanın-gün-sonu-fotoğrafı-1-aralık-2026) ile; eski
  panelde 404 = düğme gizli, ipucu metni.
- **[Ladmin] Ay sonu kâr tahmini ve başabaş, uygulama** (L3 adım 2): dört PR'ın hepsi bitti (PR-3 ve PR-4 4 Aralık'ta tek
  PR'da; Bitenler'de) ([docs/planlar/ay-sonu-tahmini.md](docs/planlar/ay-sonu-tahmini.md) §16, §19).
- **[İkisi] Menü ve fiyat yönetimi her yerden, uygulama** (sahibin 28 Kasım gece istekleri): 12 PR, üç depoda, sırayla
  ([docs/planlar/menu-yonetimi.md](docs/planlar/menu-yonetimi.md) §12). Panelin payı: A3 adı ve derin bağlantı, B2
  "Sitede de satılsın", C2 menüden kaldır / geri koy, D1 Uzaktan'ın menü ucu, E1 sitedeki ad. İlk adım kasada (A1).
  **Ön adım S1 (panel, küçük, öne alınır):** site bağı şube başına ve varsayılan kapalı; kurulum ve bağlantı yanıtı site
  adresini ve anahtarını yalnız `tuzla` ve `marina`'ya verir (bugün her kasaya veriyor; belgenin §16'sı).
- **[İkisi] Kasa menüyü panelden alır, uygulama** (sahibin 29 Kasım kararı; ana iş): 25 PR, üç depoda
  ([docs/planlar/kasa-menu-panelden.md](docs/planlar/kasa-menu-panelden.md) §11). Panelin payı: P1 satış kalemi ve
  şubeleri (veri modeli, göç; PR açık, Bitenler'de), P2 menü ucu ve işaret, P3 "hangi şubede satılacak", P4 işaret taşıyıcıları, P5 siteyle
  şube üyeliği, P6 geçiş ekranı, P7 Uzaktan'ın menü ucu, P8 görsel deposu, P9 kasa bildirimi ucu, P10 menüden kaldır ve
  müşteriye görünen ad. İlk üç PR birbirinden bağımsız ve hemen başlanır: P1 (panel), K1 (kasa: `site_menu_id` sütunu),
  S1 (site: menü işareti). Menü yönetimi planının B2, C2, D1 ve E1 adımları bu plana taşındı (P5, P10, P7).
- P1 Roller (Müdür, salt okunur Muhasebeci) + vardiyanın şube ayarları (`wip/entegre3`): incelemenin doğruladığı 12
  bulgu düzeltilecek, ikinci inceleme, sonra PR.
- P4 CI ve kod sağlığı (şema–göç denetimi, asistan bilgisinin derlemede üretilmesi, rol × ekran duman testi).
  CI süre sınırı 25 dakikaya çıktı (28 Kasım, dal ci-sure-siniri).
- P5 Ayarlar ay bazlı + 2027 bordro ve stopaj değerleri: PR açık (dal `l10-bordro-2027`, docs/AYARLAR.md); birleşince
  Maaşlar › SGK oranları'ndan açık en eski aydan itibaren işveren %19,75 (sahip: teşvik yok); 2027 asgari
  ücreti ve GV tarifesi açıklanınca `src/lib/bordro/rules-2027.ts` › `ACIKLANAN_2027`'ye girilecek; P6 Excel'den kalan sabit listeler (fatura / hammadde
  kategorileri, sayım grupları) ekrandan; P7 dönem kapanışı sayım / ciro / kasaya da; P8 fotoğraf okuma doğruluğu;
  P9 temizlik.

- AsilPOS: kasa programının adı her yerde AsilPOS (26 Kasım 2026'ya kadar adı LafPOS; panel ve kasa deposu; eski adlar geçişte çalışır), Marina yalnız AsilPOS
  (ModPOS bitti), her şubenin kendi AsilPOS kasası (sahibin 27 Kasım kararları; DEVAM.md).
- P8'e ek: banka POS Z'sinin ÖZET'indeki "Toplam KDV" okunmuyor (fiş yanlışlıkla "farklı" çıkıyor).
- 27 Kasım gece sırası: [docs/planlar/DEVAM.md](docs/planlar/DEVAM.md) › "27 Kasım gece: durum ve sıra". Yeni: özel günler
  bölümünün kaldırılması; kullanan ve satılacak işletmeler için ekranların sadeleştirilmesi; sitenin altyapı güncellemesi ve
  e-Arşiv girişi (10 Aralık'tan önce).
- **Sitenin e-Arşiv'i Paraşüt OAuth'a geçmeli; SON TARİH 10 Aralık** (eski şifreli giriş o gün duruyor). Sahibin kararı
  (28 Kasım): şimdilik sıradan çıktı. Şart: bağlantı şube başına olacak, her şube kendi Paraşüt hesabını kendisi
  ekleyebilecek, biri ötekini düşürmeyecek. DevHub uygulaması açıldı.
- **Kasada gerçek açılış (K5, kasa deposu)** (sahibin isteği, 28 Kasım): "Denemeyi bitir"de ladmin girişi, şube seçimi
  (kurulu şube seçilemez), bağlantıların ve ilk personelin inmesi, teslim onayı. Panel uçları hazır: sözleşme
  docs/ASILPOS.md › Kasa açılışı. P-B2 canlıya girdikten sonra.
- **Kasa: "Kurulumu yap" fiş yazıcısını da bulup denetebilsin** (sahibin isteği).
- **Kasa deposunun PR'ları:** #192 Token sürücüsünün sessiz kurulumu, #193 müşteri ekranında çeviri balonu, yenileme
  simgesi PR'ı.
## Sahibin tarafında (kod değil)

- [ ] **ACİL: Depo herkese açık (public).** Başlangıç verisi maaş, kira ve fatura rakamları taşıyor; kişi adları
  güncel dosyada uydurma, git geçmişinde gerçekleri duruyor. GitHub › Settings ›
  Danger Zone › Change visibility › Private; açığa düşmüş anahtarlar yenilensin.
- [ ] GitHub › Settings › Branches: main için "Tip · Lint · Test · Derleme" zorunlu olsun (kırmızı CI'yla birleştirme olmasın).
- [ ] GitHub sırrı `ANTHROPIC_API_KEY`: sahip 27 Kasım'da anahtarı ekledi ama inceleme yine düşüyor; depo düzeyindeki sır 23 Ekim tarihli, yeni anahtarla güncellenmeli (kuruluş düzeyindeki sırrı gölgeler).
- [ ] Vercel planı (Hobby ticari kullanıma izin vermiyor, günlük 1 saat): Pro kararı. Vercel'de `ADMIN_2FA_REQUIRED=1`;
  Ayarlar › Hata kaydı "Güvenlik politikası uygulanabilir" deyince `CSP_ENFORCE=1`.
- [ ] Yayından sonra el kontrolü ve belge tarayıcının gerçek iPhone / Android'de denenmesi; SGK işveren oranı: karar verildi (30 Kas, teşvik yok): %19,75; L10 birleşince
  veri adımı: Maaşlar › SGK oranları'nda açık en eski ay seçilip "şu aydan itibaren" %19,75 (docs/AYARLAR.md §3); yedekten geri yükleme provası; dış sağlık izleyicisi.
- [ ] laffogato.net veritabanının (Neon) kotası 24 Kasım'da doldu. Online sipariş, karaoke ve menü eşitlemesi duruyor. Ücretli plana geçin ya da Coolify'a taşıyın.
- [ ] Marina gün sonu e-postasının alıcılarına bakın: 25 Kasım'dan (#141) beri yalnız Kasa › Rapor alıcıları alır (sabah
  e-postasının adresleri artık almaz). Gün sonu e-postasını almak isteyen adres Rapor alıcıları'nda olmalı.
- [ ] Panelin veritabanı da ücretsiz planda. Ücretli plana geçin. (%70 ve %90 kota uyarısı eklendi, 26 Kasım: Ayarlar › Veritabanı; kota `DB_QUOTA_MB`, varsayılan 512)
- [ ] Vercel'de artık kullanılmayan `PARASUT_USERNAME` ve `PARASUT_PASSWORD` silinsin.
- [ ] Fotoğraf okuma istemleri canlı modelle denensin (`FOTO_EVAL=1`). 24 Kasım'ın gerçek Z fotoğrafı değerlendirmeye eklensin.

## Dalga 2 (1 ay içinde)

- [x] [Ladmin] Otomatik haftalık yedek; son 8 hafta saklanır. (26 Kasım; Ayarlar › Yedek, docs/YEDEK.md § 13)
- [x] [Ladmin] Tuzla'da kör sayım. Önce sayılan nakit girilip kilitlenir, fark sonra görünür. (26 Kasım; şube ayarı Şubeler › Kör sayım, ModPOS şubesinde varsayılan açık)
- [x] [İkisi] Teslim defteri: teslim edilen nakdi kimin aldığı kaydedilir. (26 Kasım; Tuzla'da Kime, iki şube Kasa › Teslim defteri'nde; Marina'nınki AsilPOS #144'ün alıcısından)
- [x] [Ladmin] Şube karşılaştırma ekranı: şubeler ay ay yan yana. (26 Kasım; Raporlar › Şubeler, docs/RAPORLAR.md)
- [x] [Ladmin] Stok tahmini Marina'nın online siparişlerini düşsün; "kaç gün yeter" ve eşik önerisi eklensin. (26 Kasım; docs/STOK-TAHMINI.md)
- [x] [Ladmin] Asistanın fiyat kartı şube fiyatını bilsin. Asistan şubeyi açık ekrandan okusun; "bugün" iş günü (05:00) olsun. (26 Kasım)
- [x] [Ladmin] Ayrı Paraşüt firması bağlanırken "Aynı vergi numarası mı?" diye sorulsun. (26 Kasım; docs/PARASUT.md)
- [x] [Ladmin] KDV tahmini yazarkasa Z'sine ve AsilPOS'un KDV dökümüne dayansın. (26 Kasım; kaynak satırı: "12 gün yazarkasa Z'sinden, 3 gün tahmin")
- [x] [Ladmin] Vardiyası değişen personele bildirim gitsin. Gelecek haftanın planı yazılmadıysa hatırlatılsın. (26 Kasım)
- [x] [Ladmin] Onay istekleri yöneticinin telefonuna bildirim olarak gitsin. (26 Kasım)
- [x] [Ladmin] Yönetici hesaplarında iki adımlı doğrulama zorunlu olsun; yeni cihazdan girişte uyarı. (26 Kasım; aynı gün sahibin isteğiyle zorunluluk kaldırıldı: iki adımlı isteğe bağlı, Vercel'de `ADMIN_2FA_REQUIRED=1` yeniden zorunlu yapar)
- [x] [Ladmin] Telefonda üst çubukta hangi şubenin görüldüğü yazsın. (26 Kasım)

## Dalga 3 (sonra)

- [x] [Ladmin] "Müdür" ve salt okunur "Muhasebeci" rolleri. (27 Kasım, #163; docs/ROLLER.md)
- [x] [Ladmin] Marina ay sonu kaçak raporu: tahmini stokla sayım arasındaki fark TL olarak, en çok kaçan kalemlerle. (26 Kasım; Raporlar › Kaçak; ilk gerçek rapor Aralık sonu sayımıyla)
- [ ] [İkisi] Kişi bazında kayıp önleme özeti: kasa farkı, iptal, ikram ve indirimin kişiye göre sapması. AsilPOS iptali yapanı ve ikram edeni göndermiyorsa AsilPOS'a da ekleme gerekir. (26 Kasım: panel tarafı bitti, Raporlar › Kayıp önleme; kasa farkı sayana, zayi / ikram girene göre. AsilPOS'un iptal ve ikramı kişiyle göndermesi sahibin onayını bekliyor)
- [x] [Ladmin] Banka ve tedarikçi ekstresiyle mutabakat. (26 Kasım; Kâr & ödemeler › Mutabakat. 28 Kasım: sahibin isteğiyle bölüm kaldırıldı, docs/arsiv/MUTABAKAT.md)
- [x] [Ladmin] Banka POS hakediş mutabakatı: kart satışı ile bankaya gelen para karşılaştırılır. (26 Kasım; Mutabakat › POS hakediş. 28 Kasım: bölümle kaldırıldı)
- [x] [Ladmin] Muhasebeciye aylık tek paket ve ay kapanış e-postası. (26 Kasım; Ayarlar › Muhasebeci paketi, docs/MUHASEBE-PAKETI.md)
- [x] [Ladmin] Kontrol listelerinin denetime hazır aylık PDF'i. (26 Kasım; Kontrol › Geçmiş › Aylık PDF)
- [x] [Ladmin] Asistana fiş fotoğrafı: telefonda çekince kart hazırlanır. (26 Kasım; docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı)
- [ ] [Sahip] Çok şubeli kasa canlıya çıkınca: Ayarlar › AsilPOS › Marina bölümünde geçiş günü 22 Kasım 2026 mı bakın; Marina dışındaki şubede Marina'nın anahtarını almış kasa varsa yeni kurulum kodu gönderin; Vercel'de `MODPOS_API_KEY_MARINA`'yı silin (artık okunmuyor). Gün sonu penceresinde (22:00–03:00) birleştirmeyin. İkinci AsilPOS kasası açılmadan önce kasa deposunun #188'i birleşmeli.
- [x] [Ladmin] Dönem kapanışı: beyan edilmiş aya sonradan fatura girmesin. Reçete geçmişi tutulsun. (26 Kasım; Ayarlar › Dönem kapanışı, docs/DONEM-KAPANISI.md)
- [x] [Ladmin] İşçilik maliyeti / ciro oranı: günlük, haftalık ve şube şube. (26 Kasım; Raporlar › İşçilik)
- [x] [Ladmin] Personel belgeleri (hijyen eğitimi, sağlık raporu, SGK) ve avans takibi. (26 Kasım; Giderler & maaşlar › Belgeler, Avanslar; docs/PERSONEL-BELGE.md)

## Düşük öncelikli güvenlik notları

- [x] Paraşüt bağlantısı adres çubuğundan başlatılabiliyor. Bir düğmeyle (POST) başlatılmalı ve hesabı tek kullanımlık bir değerle seçmeli. (26 Kasım)
- [x] Döndürülen AsilPOS anahtarı önbellek yüzünden en çok 60 saniye daha geçerli kalıyor. (26 Kasım; imzası tutan istek anahtarı veritabanından taze okur)
- [x] Content-Security-Policy başlığı yok. (26 Kasım; çekirdek uygulanır, tam politika önce yalnız raporlar; docs/DEPLOY.md › Güvenlik başlıkları)

## Bekleyen başka iş

- [ ] [Ladmin] Nakit planının bordrosu eski Vergi ayarlarından üç değeri okur (hesap döneminin başı, asgari ücret desteği,
  SGK işveren payının elle değeri; `integration_state` › `tax.settings`); Vergi bölümü kalkınca ekranları da gitti, değerler
  son girildiği gibi. Değiştirmek gerekirse Ayarlar › Personel'e taşınsın (`src/lib/bordro/settings.ts`).
- [x] Vardiyayla ilgili şube maddeleri (26 Kasım; `wip/vardiya-sube`): hazır vardiya saatleri şube ayarı (Şubeler ›
  şube › Hazır vardiyalar; ayarı olmayan şubede bugünkü saatler); "Tümü"de Vardiya önce şubeyi sorar (önceden sessizce
  Tuzla'ya yazıyordu). Sahibe söylenecek: "Tümü"deyken Vardiya'yı açan önce şube seçer.
