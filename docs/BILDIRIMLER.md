# Ödemeler, hatırlatıcılar ve e-posta bildirimleri

Ekran: **Finans › Ödemeler & hatırlatıcılar** (`/panel/hatirlaticilar`).

## Ne listelenir

- **Hatırlatıcılar:** kira, vergi/SGK, maaş, abonelik gibi ödemeler. Bir kez ya da her hafta / ay / üç ayda bir /
  yıl tekrar eder. "Ödendi" işaretlenince tekrar edenler bir sonraki döneme geçer (ayın günü korunur: 31'i olmayan
  ayda son gün).
- **Ödenmemiş faturalar:** Faturalar'da "ödenmedi" olanlar (Paraşüt'ten gelenler dahil; ödendi'yi Tedarikçiler ya
  da Faturalar ekranında siz işaretlersiniz, [TEDARIKCILER.md](TEDARIKCILER.md)). Vade tarihi yoksa fatura
  tarihinden 30 gün sonra vadeli sayılır (ayarlanabilir; tedarikçinin bilgilerinde (Tedarikçiler) vade günü yazılıysa o geçer);
  vade ekrandan girilebilir.
- **Vergi takvimi şablonları:** KDV (takip eden ayın 28'i), muhtasar ve prim hizmet (26'sı), SGK primi (ay sonu),
  geçici vergi (çeyrekten sonraki ikinci ayın 17'si), maaş. Genel takvimdir; işletmenize göre muhasebecinizle
  kontrol edin, tarihi düzenleyebilirsiniz. Yıllık vergi kartları şirket tipine göredir (Ayarlar › Şirket tipi): şahıs
  şirketinde kurumlar vergisi kartı yerine yıllık gelir vergisinin iki taksit kartı (beyan ve 1. taksit Mart sonu,
  2. taksit Temmuz sonu); limited ve anonimde kurumlar vergisi (Nisan sonu); tip seçilmemişse kartlar eskisi gibi
  (kurumlar vergisi var, gelir vergisi yok). Vergi ekranının takvimindeki "Ödemeler'e ekle" KDV-2 (takip eden ayın
  25'i) şablonunu da açar; KDV-2 kartlarda yoktur, bağlantı her şirket tipinde çalışır ([VERGI.md](VERGI.md)).
- **Muhtasar seçimi** (19 Aralık 2026; göç 0145, `reminders.muhtasar_rolu`): hatırlatıcı penceresinde vergi türündeki
  ya da başlığından muhtasar veya stopaj bulunan hatırlatıcıda **Muhtasar / Kira stopajı / Hiçbiri** sorulur.
  Muhtasar: muhasebecinin tahakkuk fişindeki toplam (kira stopajı dahil); Kira stopajı: muhtasarın içindeki kira stopajı
  (aynı ay tutarlı muhtasar da varsa nakit planı onu muhtasardan düşer, [NAKIT-PLANI.md](NAKIT-PLANI.md)); Hiçbiri:
  muhtasar sayılmaz. Seçilmemişse rol eskisi gibi başlıktan bulunur (başlıkta "muhtasar" ya da "stopaj"; "kira" ve
  "stopaj" olup "muhtasar" olmayan kira stopajıdır) ve pencere bunu önerir; yalnız dokunulunca saklanır, saklanan seçim
  başlık değişince değişmez. **Seçimi kaldır, başlıktan bulunsun** seçimi siler. Başlıktan muhtasar olup toplam ya da kira
  stopajı olmayan ("Serbest meslek stopajı") hiçbir seçenek seçili görünmez, seçilmedikçe böyle sayılır. Göç sütunu boş
  ekler, doldurmaz: eski hatırlatıcıların nakit planı ve vergi takvimi aynı kalır. Ertelenen dönemin kopyası serinin
  seçimini taşır; işlem geçmişi yalnız değişen seçimi yazar ("· muhtasar rolü: Kira stopajı", "· muhtasar değil",
  "· muhtasar rolü başlıktan"). Kod: `src/lib/reminders.ts` (`muhtasarRoluGuess`, `isMuhtasarReminder`,
  `isRentWithholdingReminder`, `isMuhtasarTotalReminder`, `taxAmountTravels`).
- **Sabit giderlerden:** Giderler & personel'deki aylık/haftalık/yıllık giderlerden, ilk ödeme tarihi seçilerek;
  gider döneminde tekrar eder.
- **Faturasız borçlar** (kaynak sekmesi **Faturasız borç**, `?kaynak=cari`): Tedarikçiler › Borç ekle ile girilen,
  faturaya bağlanmamış borçlar ([TEDARIKCILER.md](TEDARIKCILER.md) *Hesap hareketleri*): "Faturasız alım · süt",
  "Fatura bekleniyor · süt", "Eski borç". **Ödendi** önce tedarikçinin hesabındaki parayı sayar, kalanı için kartın
  ödeme şekliyle bugün ödeme açar (bildirimde **Geri al** ve **Düzelt**); **Ertele** borcun vadesini öteler.

**Hesaptaki ödeme (mahsup):** tedarikçinin hesabında hiçbir kaleme sayılmamış ödeme varsa listedeki tutarlar ondan
sonraki kalandır (en eski vadeden; "hesaptaki 99,50 ₺ düşüldü"). Tamamen karşılanan kalemler listenin altındaki kapalı
**Hesaptaki ödemeyle karşılananlar** kutusundadır (tedarikçi başına **Borçlara say**). Zil, sabah e-postası, Bugün,
Genel bakış ve nakit planı aynı hesabı kullanır. Fatura kaleminin **Ödendi**'si de hesaptaki parayı önce sayar.

**İpuçları** (kalemin altında): faturasız alımın faturası olabilecek fatura "Faturasız alımın faturası olabilir (20.10
· süt) · Bağla" der ve sessizdir (sabah e-postası ve nakit planı onu hatırlatmaz, aynı mal iki kez ödenmesin); kalemin
gününden sonra kasadan o tedarikçiye işlenmemiş bir çıkış varsa "Kasadan ödenmiş olabilir: 24.10 Teslim · Sütaş
2.200,00 ₺ · İşle". Bir çıkış en çok bir kalemi sessize alır (e-posta o kalemi hatırlatmaz): kalanı çıkışın tutarını
en çok max(1 ₺, %2) farkla tutan, gününe en yakın kalem. Tutarı hiçbir kalemi tutmayan çıkış (ör. 300 ₺ fişsiz Metro
alışverişi) yalnız ipucudur; e-posta kalemleri yine hatırlatır.

Gecikmiş ve yaklaşan ödemeler kenar çubuğundaki **zilde** de görünür, vadeye göre en çok 8 satır: sığmayanlar
(ay başında kira, SGK, KDV, muhtasar ve tedarikçi vadeleri birikince) tek bir **"N ödeme daha"** satırında toplanır;
satır kaçının gecikmiş, bugün ve yakında olduğunu ve ilk üçünün adını söyler ("5 gecikmiş: SGK, KDV, Muhtasar ve 2
ödeme daha. Hepsi Ödemeler'de."), okununca içindekiler de okunmuş sayılır. Telefonun alt menüsündeki **Ödemeler**
rozeti gecikmiş ödemelerin hepsini sayar, özetin içindekiler dahil (10 gecikmiş ödeme "9+"; önceden zilin ilk 8
satırından sayıldığı için 8'de takılıyordu; bulgu 96, `src/lib/bell-payments.ts`). Kişinin hatırlatıcıları da en çok 8
satır: fazlası "N hatırlatıcı daha · Hepsi Hatırlatıcılarım'da". Zil ve rozet seçili şubenin ödemelerini sayar (şubenin
ve işletme genelinin); şube seçici değişince zil kendiliğinden yeniden okunur, rozet eski şubenin sayısında kalmaz
(bulgu 89). Zilin **Onaylar** başlığında yöneticiye onay
bekleyen reçete önerileri, onay bekleyen hammadde fiyatları (`docs/PARASUT.md` 5b) ve personelin onay bekleyen
istekleri durur (istek başına bir satır, `/panel/onaylar#istek-<id>`'e götürür; satır istek güncellenince en çok 10
dakikada bir yeniden okunmamış olur; [ONAYLAR.md](ONAYLAR.md)). Personelde aynı başlığın adı **İsteklerim**: reçete
önerilerinin ve isteklerinin sonucu ("22 Ekim kasa düzeltmeniz onaylandı", "Yönetici: <not>"). Kasadan çıkan ve
fotoğraf kaldırma istekleri yöneticide tek satırdır ("3 kasa isteği onay bekliyor"); kapalı gün bildirimi istek başına
"Kapalı gün onayı bekliyor", personelde sonucu "23 Eki Per: kapalı gün onaylandı / reddedildi / geri alındı". Müdürün
zilinde de kasa isteklerinin bu üç satırı vardır (0.142.0): yalnız kendi şubesinin ve Onaylar'da karar verebildiği
istekler (yöneticinin kategorisindeki satırın isteği yok); aynı kimlik, aynı okundu kuralı; satır varken başlık onda
da **Onaylar**'dır. Cihaz bildirimi ve e-posta
müdüre gitmez, personelin zili değişmedi. Geç zayi /
ikram ve zayi silme istekleri yöneticide tek satırdır ("3 zayi / ikram isteği onay bekliyor"); personelde sonucu "Geç
kayıt onaylandı: 2× Latte M (15 Eki)", "Silme reddedildi: …", kaydı başkasının isteğiyle silinen kişiye "Kaydınız
silindi: Süt 1,5 LT (15 Eki) · Ayşe istedi" ([ZAYI-IKRAM.md](ZAYI-IKRAM.md)). Karaoke sayacı silme istekleri
yöneticide tek satırdır ("1 karaoke sayacı silme isteği onay bekliyor", ilk karta); personelde sonucu "Silme onaylandı:
karaoke sayacı 24 Eki 21:00–23:00", Karaoke ekranına ([KARAOKE.md](KARAOKE.md) › Sayacı silmek). Personel
kapalıydık dediyse yöneticinin "Dünkü kasa raporu girilmedi" satırının gövdesine "· Personel: kapalıydık dedi (onay
bekliyor)" eklenir; dün onaylı kapalıysa satır çıkmaz. AsilPOS gün sonu gelip çekmece sayılmadıysa satır "Dünkü kasa
sayılmadı" der ve nedenini yazar; personelin zilinde "Kasa sayılmadı" (AsilPOS'ta nereden sayılacağı) ve otomatik raporun
fotoğrafı eklenene kadar "Gün sonu fotoğrafı bekliyor" durur ([ASILPOS.md](ASILPOS.md)). AsilPOS'a geçildiyse (geçiş gününden sonraki günler) yöneticinin
kasa başlığında son 7 günün AsilPOS'un gün sonundan farklı yazılan raporları da durur: "Kasa raporu AsilPOS'tan farklı ·
11 Kasım · Sayılan nakit 9.350 ₺ (AsilPOS'ta 9.000 ₺)"; AsilPOS günü rapordan sonra farklı rakamla yeniden gönderdiyse
"AsilPOS rapordan sonra farklı rakamla geldi" (yeniden gönderim ya da düzeltme satırı yeniden okunmamış yapar;
[ASILPOS.md](ASILPOS.md) › Kasa raporu). (eski kasanın "Kasa raporu eski kasa kaydından farklı" ve "Eski kasa föyü
çekilemiyor" satırları canlı bağlantıyla birlikte 29 Kasım 2026'da kaldırıldı; [planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)) AsilPOS'un sayılan günü reddedilince (Z çakışması, sözleşmeye uymayan gövde, başka şubeye
ayarlı kasa) aynı başlıkta "Marina gün sonu alınamadı: <neden>", gün ve ne yapılacağıyla, Ayarlar › AsilPOS'a götürür
(gün ve neden başına bir satır, son 7 gün; [ASILPOS.md](ASILPOS.md) › Durum ve onarım). AsilPOS Uzaktan ya da site
panelin kasalara dağıttığı anahtarı reddediyorsa (ya da anahtarı yoksa) aynı başlıkta "Uzaktan'daki anahtar eski" (kasa
yeni anahtarı uyguladı: kırmızı) ya da "Uzaktan yeni anahtarı kabul etmiyor" (kasa gün kapanınca geçecek: turuncu), uç
panelin anahtarını yalnız önceki değer olarak kabul ediyorsa "Panelin Uzaktan anahtarı eski" (turuncu), bütün kasalar
geçtiği hâlde Uzaktan'da önceki anahtar tanımlıysa "Uzaktan'da önceki anahtar hâlâ tanımlı" (bilgi), ne yapılacağı adım
adım; sınama geçince kalkar ([ASILPOS.md](ASILPOS.md) › Şube kurulumu › Anahtar değişimi). Yöneticinin ve müdürün kendi hesabına yeni bir cihazdan giriş yapıldıysa yine **Sistem** başlığında 7 gün "Yeni cihazdan
giriş: Chrome · Windows · IP 85.105.12.x" durur, Hesabım › Oturumlar'a götürür; aynı uyarı hesabın adresine e-postayla da
gider ([DEPLOY.md](DEPLOY.md) › 6a). Yöneticinin **Uyarılar** başlığında bilgi olarak kapalı işaretin
kanıtla kalkması, kapalı aralığa giren rapor ve personelin özel gün eklemesi ("Ayşe özel gün ekledi") son 3 gün durur
([KASA-RAPORU.md](KASA-RAPORU.md) › Kafe kapalıydı). **Uyarılar** başlığının
başında, kasada (eski kasa) elle değiştirilecek fiyat varken **"Kasada değişecek N fiyat"** durur (**Ürünler › Fiyatlar ›
Kasaya işle**'ye götürür, listeye yeni fiyat girince yeniden okunmamış olur, işaret onu yeniden okunmamış yapmaz;
e-postaya girmez, `docs/FIYATLAR.md`); personelde aynı satır **Kasa** başlığında, "Eski kasada değiştirip Kasadaki
fiyatlar'da işaretleyin" diye **Kasadaki fiyatlar**'a götürür (dalga 10 §2.2). AsilPOS'a geçiş gününden itibaren
satır yalnız yöneticide ve yalnız siteye bağlı olmayan, fiyatı AsilPOS günü panelde değişen ürünleri sayar ("Siteye
bağlı olmayan ürün: AsilPOS'ta yerelse orada elle değiştirip …; AsilPOS ürünü siteden alıyorsa Ürünler › Site menüsü'nde
bağlayın"); siteye bağlı ürünün fiyatını AsilPOS siteden alır, zil çıkmaz. Personelde satır yok: AsilPOS'ta ürün fiyatını
kasiyer değiştiremez (denetim B11). Personelin akşam kasa zili o günden itibaren (yalnız Marina) "Kapanışta AsilPOS'ta
Günü kapat'a basın; rapor AsilPOS'tan gelir, sonra Pavo'nun gün sonu fişinin fotoğrafını ekleyin" der. Yöneticinin **Uyarılar** başlığında
personelin Siparişler ekranında tükendi yaptığı ve hâlâ satışta olmayan ürünler: "Tükendi: Tiramisu, Cheesecake" (en çok 3
ad), gövdesi "Personel kapattı: Selin 21:40 · Ali 22:05. Sitede, uygulamada ve QR menüde satışta değil.", Siparişler
ekranının Tükenenler kartına (`/panel/siparisler#tukenenler`) götürür; bir kayıt 24 saatten eskiyse ya da son bir saatte personel 3 ya da daha çok ürün
kapattıysa uyarı, yoksa bilgi. Yeni bir kapatma satırı yeniden okunmamış yapar, ürün satışa açılınca satır kalkar;
push yok, personele zil yok (dalga 10 §2.1, [SITE-MENU.md](SITE-MENU.md) › Personel: Tükendi / Satışa aç). Yine
**Uyarılar**'da, ayın ilk 10 gününde (gün kasanın iş günü: 05:00'te döner) geçen ayın stok sayımı tamamlanmadıysa "Ekim 2026 sayımı yarım: 30 / 72" (ya da
"… sayımı girilmedi"), gövdesi "Kalanların stoğu 0 sayılır…", o ayın sayımına götürür; aynı satır sabah e-postasının
onay kutusunda da (tamam = listedeki her kalem sayıldı, `sayim/logic.ts pastCountReminder`). Zil tek şube
seçiliyken Stok sayımı ekranının şubesine bakar; "Tümü"de ve sabah e-postasında her açık fiziksel şubenin sayımına
ayrı bakılır (denetim 13 Kasım ST-04: önceden zil "Tümü"de yalnız Tuzla'yı okuyordu) ve birden çok şube açıkken satırı şubenin adıyla yazar: "Marina: Ekim 2026 sayımı yarım: 10 / 72" (tek
yarım şubede bağlantı `&sube=` ile o şubenin sayımı; `pastCountReminders`, denetim 21 Kasım #16). Yine **Uyarılar**'da
yöneticiye iki sayım satırı (Bugün'de de; `src/server/data/count-alerts.ts`, metin `sayim/logic.ts`): bu ayın ya da geçen
ayın sayımında birim fiyatı girilmemiş ek kalem varsa "Ekim 2026: 2 ek kalemin fiyatı yok" (adlar; kapanış stoğuna 0 ₺
girer), o ayın ek kalemlerine götürür, fiyat girilince kalkar (kimlik sayı ve en yeni kalemden). Ek kalemler şube
başına olduğundan satır ay ve şube başınadır: birden çok şube açıkken "Kasım 2026 (Marina): 1 ek kalemin fiyatı yok" ve
adres o şubenin sayımını açar (`&sube=`; [SUBE.md](SUBE.md#yazarken-hangi-şube)); personel geçen ayın
sayımını ay bittikten sonra (ilk 10 günde) değiştirdiyse "Ayşe, Ekim 2026 sayımını değiştirdi" (kayıt ve kalem sayısı;
kimlik en son kayıttan, yeni kayıt yeniden okunmamış yapar). İkisi personele hiç gösterilmez. Yine **Uyarılar**'da
yöneticiye **ay sonu tahmini** satırı: süren ay seçili kapsamda zararla kapanacak gibiyse (ayın en az 7'si, zarar ≥ 1.000 ₺
ve ay sonu cironun %1'i) "Kasım böyle giderse zararla kapanır: ≈ −18.000 ₺" ve kalan günlerde günde en az gereken ciro;
ay sonu tahmini kartına götürür; kimlik ay ve zararın 10.000 ₺'lik basamağı (okunan satır basamak değişmedikçe yeniden
okunmamış olmaz; [AY-SONU-TAHMINI.md](AY-SONU-TAHMINI.md) › Uyarılar). Zilin
satırlarını alanların modülleri üretir ve iki rol dalında da çağrılır: kasa `src/server/bell/kasa.ts`, operasyon
(kasadaki fiyatlar, zayi istekleri, Tükendi, geçen ayın sayımı, fiyatsız ek kalem, personelin geç sayım kaydı)
`src/server/bell/ops.ts`, eski kasa föyünün anahtarı ve e-posta satırları (yalnız yönetici) `src/server/bell/modpos.ts`; toplayıcı
`src/server/actions/notifications.ts`. **Kontrol listeleri** başlığında (kasanın ardından, iki rolde) yöneticiye bugün son saati geçen
liste, dün tamamlanmayan liste ve bugünün ve dünün açık sorunları (aralık dışı ölçüm kırmızı, "Sorun var" turuncu; en
yeni 5), personele aralığı açık ("bekliyor", bilgi) ve son saati geçen ("gecikti") liste durur
([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md) § 6). **Faturalar** başlığında yöneticiye kasadan faturalı alımlar
(faturası Faturalar'da yok, Aylık harcamalar'a yazılmadı; "2 kasadan faturalı alım bekliyor", Faturalar › Kontrol
bekleyen'deki karta götürür; denetim E-42, [KASA-RAPORU.md](KASA-RAPORU.md) "Faturalı alımlar"), Aylık harcamalar'a
yazılmışken faturası sonradan gelen kasa alımları (kırmızı, "Kasa alımı iki kez sayılıyor": gider kaydını silin; aynı
karta götürür) ve komisyon ve hakediş uyarıları da
durur: geciken hakediş, yemek kartında kesin %6 aşımı, komisyon dışı ücret olabilecek kalem (en çok 5; Komisyon &
hakediş'te kanalın kartına götürür, [KOMISYON.md](KOMISYON.md) § 8). Gecikenler en eski son gün önce gelir; beşe
sığmazsa son satır özettir ("6 hakediş daha gecikti: Getir (Ağustos), …") ve ay seçmeden Komisyon & hakediş'e götürür.
Özetin kimliği içindeki en yeni gecikmeden türer: daha yeni bir gecikme onu yeniden okunmamış yapar, eskiler "geldi"
işaretlenip liste kısalınca değişmez. Özet okununca içindeki satırlar da okunmuş sayılır; biri sonra tek satıra çıkınca
yeniden okunmamış olmaz. Mal siparişinin teslim kontrolü satırları ve
taslak onayı 26 Ekim 2026'da mal siparişiyle birlikte kalktı ([MAL-SIPARISI.md](MAL-SIPARISI.md)).
Yöneticinin zilinde (ödemeler başlığında) kasadan tedarikçiye çıkan ama hesaba işlenmemiş satırlar da durur:
"Kasadan tedarikçiye 2 ödeme hesaba işlenmedi (3.800,00 ₺)" (son 60 gün; Tedarikçiler'de işlenmemiş kasa ödemeleri
penceresine götürür, `?kasa=1`). Personelin zili ve Bugün'ü ödeme göstermez, değişmedi.

**Şubenin ülkesi ve para birimi** (15 Aralık 2026; Türkiye ve Kenya ayrı): zil kasa raporu satırlarını yalnız Kasa raporu
ekranı kasanın para biriminde açıksa üretir. Kasa raporu P8a'dan beri yabancı para birimli kasada da açık (hazır): Kenya
kasasında (KES) yöneticiye "Dünkü kasa raporu girilmedi", kasa farkı ve öbür rapor satırları, personele akşamın
"Bugünün kasa raporu bekliyor"u şilinle çıkar; kapı para birimine geçmemiş bir ekran için kalır. Paraşüt'ün kullanılmadığı şube (ülkesi Türkiye olmayan)
seçiliyken **Faturalar** başlığında "Paraşüt eşitlemesi başarısız" ve "N ürün hammaddeye bağlanmayı bekliyor" yok
([PARASUT.md](PARASUT.md)). Tuzla, Marina ve "Tümü"de değişen bir şey yok.

### Ödeme listesi (21 Aralık 2026)

Liste görünümündeki **Ödeme listesi** düğmesi, ekranda o an görünen kalemlerden (seçili aralık: Gecikmiş, Bu hafta, Bu
ay; kaynak sekmesi ve şube) ödemeyi yapacak kişiye (ortak, muhasebe) gidecek tek metni açar: **Listeyi kopyala** ya da **WhatsApp ile paylaş** (kişiyi WhatsApp'ta siz seçersiniz). Fatura ve faturasız
borç kalemleri tedarikçi başına bir bölümdür (kartı olmayan tedarikçi faturadaki adıyla): alıcı (hesap sahibi, yoksa
unvan, yoksa ad), IBAN, banka, tutar (bölümün toplamı; iade faturası "faturalar … − iade …" diye düşülür), havale
açıklaması ve satırlar; biçim tedarikçi sayfasındaki ödeme talebiyle aynıdır ([TEDARIKCILER.md](TEDARIKCILER.md) › Ödeme
talebi). Kira, vergi, maaş gibi hatırlatıcılar **Diğer ödemeler** bölümünde ad, tutar ve son günüyle; sonda genel toplam:

```
Ödeme listesi · L'Affogato · Marina
21.12.2026 · Bu hafta

1. Sütaş
Alıcı: SÜTAŞ SÜT ÜRÜNLERİ A.Ş.
IBAN: TR07 0006 2000 0629 8765 4321 01
Banka: Garanti BBVA
Tutar: 12.450,50 ₺
Açıklama: SUT2026000098, SUT2026000123 nolu faturalar

Faturalar (2):
• 25.11.2026 · SUT2026000098 · 4.000 ₺ · vade 20.12.2026
• 01.12.2026 · SUT2026000123 · 8.450,50 ₺ · vade 24.12.2026

Diğer ödemeler (1):
• Kira · 45.000 ₺ · son gün 21.12.2026

Genel toplam: 57.450,50 ₺ (3 ödeme)
```

- Tutarlar listedekinin aynısıdır (hesaptaki ödeme düşülmüş), yeniden hesaplanmaz; genel toplam metne giren kalemlerin
  toplamıdır. Tutarı girilmemiş hatırlatıcı "tutarı girilmemiş" yazar, toplama girmez.
- Sessiz kalemler (faturasız alımın faturası olabilecek fatura, kasadan ödenmiş olabilecek kalem) metne girmez; sayfada
  sayısı yazar ("1 kalem listeye girmedi").
- IBAN'ı girilmemiş tedarikçi metinde "IBAN: (girilmemiş)" yazar; sayfadaki **IBAN'ı eksik tedarikçiler** uyarısı
  tedarikçinin sayfasına götürür (IBAN Düzenle'den girilir). Bağlantı paylaşılan metne yazılmaz.
- Şube seçiliyken yalnız şubenin listesindeki kalemler girer: o şubenin kalemleri ve işletme geneli kayıtlar "Tutarla
  göster" kipindeyse listedeki işletme geneli hatırlatıcı ve faturalar. Firmanın faturasız borçları (sayfadaki ayrı
  **İşletme geneli** bölümü) girmez; onlar için şube seçicide "Tümü" seçilir. Başlıkta şubenin adı yazar; kalemlerin
  adına şube eklenmez (yalnız "Tümü"de "Kira · Marina" yazar). Tutarlar ekranın biçimiyle yazılır, para birimi
  dönüştürülmez.
- Liste hiçbir kaydı değiştirmez: talep edildi ya da ödendi işaretlenmez, e-posta gitmez. Ödemeler ekranı yalnız
  yöneticinindir; IBAN'lar yalnız bu sayfaya yüklenir.
- Kod: `src/lib/payment-list.ts` (`paymentListText`; tedarikçi bölümü `src/app/panel/tedarikciler/logic.ts`
  `paymentBlock`), `src/server/data/payment-list.ts`, `src/app/panel/hatirlaticilar/payment-list-sheet.tsx`; testler
  `tests/odeme-listesi.test.ts` (ödeme talebinin metninin bayt bayt aynı kaldığı da) ve `tests/odeme-listesi-db.test.ts`.

## Son ödenenler (geri alma)

"Ödendi" bildirimindeki **Geri al** 8 saniye durur. Kaçırılırsa ya da yanlışlık sonradan fark edilirse, listenin
altındaki **Son ödenenler** bölümünden (kapalı açılır kutu; `#son-odenenler`) geri alınır. Liste boşken yerinde "Son
ödenenler: son 30 günde “Ödendi” denen kayıt şu an yok." satırı durur, Yardım'ın bağlantısı ona iner (denetim UI-08):

- Son **30 günde** "Ödendi" işaretlenen fatura ve hatırlatıcılar, en yeni önce, en çok 30 kayıt. Liste, Ödemeler
  ekranından, Faturalar'da tek tek / toplu "Ödendi"den, fatura penceresinde ödenmedi → ödendi kaydedilince ve
  Tedarikçiler'deki ödeme penceresi, ✓ ve toplu işlemle dolar.
- **Fatura** için Geri al, faturayı yeniden "ödenmedi" yapar (ödemesi talep edilmişse "talep edildi"); ödeme
  listesine ve sabah e-postasına döner. ✓ tedarikçinin hesabındaki parayı kullandıysa önce o dağıtımlar silinir.
- **Hesaba ödeme** (Tedarikçiler'de elle girilen ödeme, tür `cari`): "Hesaba ödeme · Sütaş · 10.000,00 ₺ · Havale / EFT
  · 2 kalem". Geri al ödemeyi siler (dağıtımları kalkar, ödemenin kapattığı faturalar yeniden açılır, kasaya açtığı
  satır silinir). Ödeme sonradan düzenlendiyse reddedilir: "Ödeme sonradan düzenlendi; Tedarikçiler'den silin".
  Ödemeye çevir'le açılan ödemede satır alışverişe, gider kaydı yerine döner; kayıt geçmiş bir aya dönüyorsa pencere
  o ayı adıyla sorar ("Eylül 2026'nın kapanmış rakamlarının değişeceğini biliyorum"), onaysız yazılmaz.
- **Hatırlatıcı** için Geri al, ödenmeden önceki hâline döndürür (tarih, tekrar günü, açık/kapalı, son ödeme):
  tekrar eden kira 01.11'den 01.10'a geri gelir, kapanan tek seferlik yeniden açılır.
- Hatırlatıcı ödendikten sonra değiştiyse (yeniden ödendi, ertelendi, kapatıldı, tarihi düzenlendi) eski hâl yazılmaz;
  satır listede görünmez. Silinen hatırlatıcı ve sonradan "ödenmedi" yapılan fatura da görünmez. Ödemeden sonraki bir
  ertelemenin bildirimden geri alınması kaydı yeniden geçerli kılar.
- Kayıt ayrı tablo değil, `integration_state` tablosunda `payments.recent` anahtarıdır; yazılamazsa asıl işlem
  (ödendi) yine yapılır, yalnız geri alma listesi eksik kalır.

## E-posta

Ödemeler › E-posta bildirimleri'ndeki **Hatırlatma e-postaları** anahtarı tek başına birden çok e-postayı açıp kapatır:
sabah e-postası, sistem uyarısı e-postası ve personelin kontrol listesi ve karaoke e-postaları (ekranda anahtarın altında
yazar). Kontrol listesinin telefon bildirimi bu anahtara bakmaz, cihazdaki kendi anahtarından açılır
([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md) § 6 › Telefon bildirimi). Kasa e-postaları (iki şubenin de) Kasa › Rapor alıcıları'ndan, haftalık özet kendi anahtarından açılıp kapanır.

### Sabah e-postasında ödemeler, faturalar ve kontrol listeleri

Her sabah 08:00–09:00 arasında (Vercel Cron, `/api/cron/gunluk`, 05:00 UTC; Pro planında dakikasında çalışır) tek bir **sabah
e-postası**, bildirim adreslerine gider. İçinde:

- zamanı gelen ödemeler (aşağıdaki aşamalarla);
- **Paraşüt'ten gelen yeni faturalar** (son sabah e-postasından bu yana eşitlemenin açtıkları: tedarikçi, tarih,
  kategori, tutar; en çok 10 tanesi listelenir);
- **kontrol bekleyen** fatura sayısı, bağlantısıyla; iki neden ayrı söylenir: kategorisi tahminle yazılanlar ve mal
  alışı sayılmayanlar (kalemi hammaddeye bağlı, kategorisi mal alışı değil; `docs/PARASUT.md` 6b);
- **kasadan faturalı alımlar** (kontrol kutusunun altında): faturası Faturalar'da yok, Aylık harcamalar'a yazılmadı;
  sayı ve ilk mağaza, Faturalar'daki karta bağlantıyla; Aylık harcamalar'a yazılmışken faturası gelenler "iki kez
  sayılıyor" diye ayrı cümleyle. E-postayı tek başına göndermez (denetim E-42);
- **onay bekleyen hammadde fiyatları** (Paraşüt bölümünde, kontrol kutusunun altında): faturada şimdikinden %40'tan
  fazla farklı gelen ya da fiyatı olmayan hammaddenin çarpanı kesin olmayan ilk fiyatı ("ilk fiyat"), onay bekleyen
  fiyatlar (`docs/PARASUT.md` 5b), Hammaddeler › Onay bekleyen fiyatlar bağlantısıyla.
  Bekledikçe bölümde görünür; e-postayı yalnız son Paraşüt bölümlü e-postadan beri onaya düşen fiyat gönderir;
- son Paraşüt eşitlemesi başarısızsa uyarı (aynı hata bir kez bildirilir);
- **komisyon ve hakediş** (fiyat onayından sonra): geciken hakediş, yemek kartında %6 aşımı ve komisyon dışı ücret
  olabilecek kalem; her uyarı bir kez (`komisyon:<uyarı>`), en çok 5, Komisyon & hakediş bağlantısıyla. Konuya "Hakediş
  gecikti: Pluxee (Ekim)", "2 hakediş gecikti" ya da "komisyon uyarısı" eklenir ([KOMISYON.md](KOMISYON.md) § 8);
- **dünkü kontrol listeleri** (eksik ya da sorun varsa): tamamlanmayan listeler ("3 / 13 madde; yapılmayan: …" ya da
  "hiç açılmadı"), aralık dışı değerler ve "Sorun var" notları (en çok 5), o gün kasa raporu da yoksa "kafe kapalıysa
  önemsemeyin" (tek şubenin e-postasında yalnız raporun beklendiği ilk günden itibaren; KASA-RAPORU.md); her gün için bir kez (`kontrol:{gün}`), Kontrol listeleri › Geçmiş bağlantısıyla
  ([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md) § 6);

### Sabah e-postasında zamlar, onay bekleyenler ve sistem uyarıları

- **hammadde zamları**: son zam bölümlü e-postadan bu yana fiyatı %5'ten fazla artan hammaddeler (eski → yeni
  ₺/kg, ₺/L, ₺/adet) ve fiyatı hedef maliyet oranının altında kalan ürünler, önerilen fiyatlarıyla (en çok 6);
  bağlantı Ürünler › Hammadde zamları'na gider (`docs/PARASUT.md` 5a). Her zammın fiyatlarının altında ayda kaç
  lira kâr götürdüğü ("ayda ≈ 690 ₺", kendi satırında: telefonda e-posta taşmasın), bölümün başında bu yeni zamların
  toplamı ("Bu zamlar ayda ≈ 1.240 ₺ kâr götürüyor (Eylül 2026 satışlarıyla).") yazar. Dayanak son satış ayının ürün
  adetleridir; adetler Ayarlar'daki ayda açık gün sayısına çevrilir (o ayın açık günü girilmemişse olduğu gibi),
  maliyet artışına fire payı dahildir, Zayi & ikram kayıtları sayılmaz (`src/lib/calc/price-loss.ts`). Satış ayı
  yoksa ya da tutar 1 ₺'den azsa yazılmaz. Genel bakış'taki ve zildeki "Hammadde zammı" uyarısının sonuna da aynı
  toplam eklenir ("Bu zamlar ayda ≈ 1.240 ₺ kâr götürüyor."; orada son 30 günün bütün zamları);
- **onay bekleyenler** (kontrol listelerinden sonra; mağazanın ve yurt dışı şubesinin kendi e-postasında yalnız o şubenin istekleri, 0.136.0): personelin onay bekleyen istekleri, "2 istek onay bekliyor" ve en
  eskisinin ne zamandan beri beklediği, istek başına yalnız başlık ve isteyenin adı ("22 Ekim kasa düzeltmesi
  (Mehmet)", "Latte M ×2 · 15 Eki (Ayşe)"; en çok 8), Onaylar bağlantısıyla; tutar yok. Karar verilene kadar her sabah
  listelenir, günde bir kez (`onaylar:<gün>`, 0.211.1). Kutunun sonunda operasyonun bilgi satırı: "Personelin tükendi yaptığı ürünler: Tiramisu (Selin, 2 gündür)"
  (yalnız ad, kişi ve süre); ilk 10 günde geçen ayın stok sayımı yarımsa ya da yoksa onun satırı. Bekleyen istek yokken
  bu satırlar kutuyu tek başına açar: yalnız tükendi satırı "Personelden", yalnız sayım satırı "Stok sayımı" (o ayın
  sayımına götürür), ikisi birden "Operasyon" başlığıyla (eski kasa föyünün satırları 29 Kasım 2026'da kaldırıldı).
  Konuya "2 istek onay bekliyor" eklenir ([ONAYLAR.md](ONAYLAR.md));
- en üstte **Sistem uyarıları**: dünkü sabah işi çalışmadıysa ya da hata verdiyse, bu sabahki Paraşüt işi
  çalışmadıysa (aşağıda "Sistem uyarıları"; yalnız canlıda).

### E-postanın konusu ve ödeme hatırlatmasının aşamaları

Ödeme, yeni fatura, eşitleme hatası, yeni fiyat onayı, yeni zam, sistem uyarısı, yeni komisyon uyarısı, dünkü kontrol listelerinin kutusu onay bekleyen personel isteği, personelin tükendi yaptığı ürün, eski kasa föyü satırı ya da (ilk 10 günde) geçen ayın yarım sayımı yoksa e-posta gitmez. Konu öncelik
sırasıyla: ödeme varsa "Ödeme hatırlatması: …" (sonuna " · sistem uyarısı", yeni fatura, yeni fiyat onayı, zam eklenir);
yoksa sistem uyarısı varsa "Sistem uyarısı: <ilk sorun>"; yoksa yeni faturasız eşitleme hatası "Paraşüt eşitlemesi
başarısız"; yoksa yeni fatura, kontrol bekleyen ya da yeni fiyat onayı "Sabah özeti: …" (ör. "Sabah özeti: 2 fiyat onay
bekliyor"); yoksa zam. Paraşüt eşitlemesi bir saat önce ayrı bir işte
çalışır; o sabah başarısız olduysa e-posta işi önce bir kez daha eşitler. Her ödeme için en fazla üç kez haber
verilir:

| Aşama | Ne zaman |
|-------|----------|
| Yaklaşıyor | Son günden "kaç gün önce" kadar önce (hatırlatıcı başına; faturalar için ayardan) |
| Bugün | Son gün |
| Gecikti | Son gün geçtikten sonra (14 gün içinde bir kez) |

Tekrar eden bir hatırlatıcının bir dönemi "ödendi" işaretlenmeden geçerse, sonraki dönem de listede ve e-postada
görünür (ör. Ekim KDV gecikti, Kasım KDV 4 gün kaldı); sonraki dönemde "Ödendi", o güne kadarki dönemleri kapatır.
Kapatılıp yeniden açılan tekrarlı hatırlatıcı bugünden sonraki ilk döneme geçer.

### Aynı e-postanın iki kez gitmemesi ve yeniden deneme

Aynı hatırlatmanın ikinci kez gitmemesi `notification_log` tablosundaki tekil anahtarla sağlanır
(`kaynak:kimlik:vade:aşama`, ör. `reminder:4:2026-10-28:before`, `invoice:23:2026-10-31:due`, faturasız borçta
`cari:7:2026-11-19:before`). Sessiz kalemler (faturası olabilecek fatura, kasadan ödenmiş olabilecek kalem) e-postaya
girmez; metin değişmez, yalnız faturasız borcun ayrıntı etiketi yenidir. Geciken dönemin
yanında görünen sonraki dönem de aynı anahtarı kullanır: Ekim kirası gecikmişken Kasım için "yaklaşıyor" gittiyse,
Ekim ödenip Kasım gerçek döneme dönünce aynı e-posta ikinci kez gitmez. Gönderim başarısız olursa anahtar yazılmaz,
ertesi sabah yeniden denenir; hata ekrandaki "Son gönderimler"de görünür. **Son gönderimler şubeye göre** (şube ayrımı,
27 Kasım 2026; `notification_log.branch_id`, migration 0101): şube seçiliyken o şubenin gönderimleri (gün sonu e-postası,
AsilPOS gün sonu, vardiya hatırlatması, yalnız o şubenin alıcılarına giden ya da düşen sabah e-postası); "Tümü"de hepsi,
işletme geneli gönderimler (sabah ve haftalık e-postası, iş uyarıları, 0101'den önceki kayıtlar) yalnız orada.

Resend'e her e-posta içerikten türeyen bir tekil anahtarla (`Idempotency-Key`) gider: aynı iletinin yeniden denemesi
ve sabah işiyle elle gönderimin çakışması tek e-posta olur. Paraşüt bölümünün anahtarı son Paraşüt bölümlü gönderimin
anını da içerir; aynı gün ikinci kez "şimdi gönder" denince (aynı sayıda yeni fatura gelse de) anahtar değişir.

Gönderim üç kez denenir (her deneme en çok 15 sn). Sabah işinde gönderim en geç işin 48. saniyesinde kesilir: Resend
takılırsa iş 60 saniyelik sınırı aşmasın, sonraki adımlar (hatırlatıcı bildirimi, eşitlemeler) çalışsın. Kesilen
gönderim (ağ hatası ve Resend'in "aynı ileti hâlâ işleniyor" yanıtı da) "Son gönderimler"de ve Ayarlar › Günlük
işler'de "Resend yanıt vermedi; e-posta yine de gitmiş olabilir." diye görünür: ileti ulaşmış olabilir, ham hata
yalnız Vercel günlüğündedir. Aynı gün **Bugünküleri şimdi gönder** aynı tekil anahtarla gider: ilk ileti ulaştıysa
Resend ikinci kez göndermez.

**Bölüm sınırı** (`src/server/notify/digest.ts` › `BOLUM_SINIRI_MS`, 8 sn): sabah işinde faturalar, zamlar ve günlük
işlerin sorunları yan yana okunur ve her biri en çok 8 saniye beklenir; her bölüm kendi kısa ömürlü bağlantısıyla
okur ve süresi dolunca o bağlantı kapanır, panelin ortak bağlantılarını tutmaz (`src/server/db/index.ts` ›
`ayriBaglantiyla`). Ek kutuların her biri de kendi bağlantısıyla, en çok 4 saniye; okunamayan kutu aynı biçimde
yazılır ("personel belgeleri"). Ortak havuzun sorgusu iptal edilmez: iptal bağlantıya gider, başka isteğin
sorgusunu keser. Yanıt vermeyen ya da hata veren bölüm o e-postaya girmez, öbür bölümler zamanında gider; giremeyen
bölümün kalemleri gitmiş sayılmaz (tekil anahtarı yazılmaz), sonraki gönderimde söylenir. Ayarlar › Günlük işler
hangi bölümün girmediğini yazar. Okunabilen bölümlerde (yeni) haber yoksa "haber yok" ya da "zaten gönderildi"
denmez: adım hatalı sayılır; neden süre ya da kesintiyse gün içinde yeniden denenir (Sabah işi yarım kaldıysa),
sıradan bir hatada denenmez. Bölüm ve kutu alıcı grubu başına sayılır: şubeye bağlı adresin okunamayan kutusundaki
kalem, öbür gruba gitti diye bitmiş sayılmaz (alanlar kaleme işaretlenir, ertesi sabah yalnız öğrenmeyene gider).
Komisyon kutusuna sığmayan uyarı (en çok beş) da o grup için söylenmemiştir. Hiçbir e-postaya girmeyecek yükleme
(alıcısı ya da gidilebilen adresi olmayan grubunki) düşerse adım hatalı sayılmaz, not yazılmaz. Kontrol listeleri kutusu
yalnız dünü anlatır, ertesi sabah söylenmez: not Kontrol geçmişi'ni gösterir. Veritabanına hiç ulaşılamadıysa adım
baştan denenir. Elle gönderimde bölüm sınırı yoktur: okunamayan fatura bölümü hata olarak görünür; bir kutu
okunamadıysa giden e-postanın iletisi eksiği söyler, gidecek başka haber yoksa "haber yok" yerine yeniden denenmesi
istenir.

"Son gönderimler"in satırı kalemin anahtarıdır (onay bekleyenlerinki `onaylar:<gün>`); kalem bütün gruplara gidince yazılır.
Kalem yalnız tek şubenin alıcılarına gittiyse satır o şubenindir, yoksa yalnız Tümü'de görünür. Kalemlerinin hiçbiri bitmemiş
e-posta (bir dili geri çevrilen de) iletinin kendi satırıyla (`ozet:<gün>:…`) görünür:
hiçbir kalemi bitirmez. Geri çevrilen iletinin satırında yalnız almayanlar yazar. Ekranda aynı dakikanın aynı konulu satırları
tektir ve alıcıların hepsini söyler. Haftalık özet, bitmemiş kalemi yalnız özetin anlattığı şubelerin hepsini anlatan
e-postayla (işletme geneli; yabancı şubede şubenin kendi e-postası) gittiyse "bugün bildirildi" sayar: `kontrol:<gün>` gibi bir
anahtar birden çok şubenindir, yalnız bir şubenin alıcısının aldığı öbürününkini söylemez.

Bilinen dar sınırlar (saniyelik, sonraki sabahlarda da kendiliğinden kapanmaz): gönderim sürerken panele düşen Paraşüt faturası
sonraki e-postada sayılmaz (bölümün sınırı günlük satırının yazıldığı andır); firmanın kutusu okunduktan sonra, şubeninki
okunmadan eklenen belge yalnız şubeye gider.

### Personel belgeleri ve ek kutular

**Personel belgeleri** (yalnız yönetici; [PERSONEL-BELGE.md](PERSONEL-BELGE.md)): zilin **Uyarılar** başlığında süresi
dolan belgeler tek satır ("2 personel belgesinin süresi doldu"), 30 gün içinde bitecekler tek satır; sabah e-postasında
"Personel belgeleri" kutusu, her belge her aşamada bir kez (`belge:<id>:<bitiş>:30`, `belge:<id>:<bitiş>:bitti`).
Yenilenen belge ve ayrılan kişinin belgesi hatırlatılmaz; seçili şubenin (şubeye bağlı alıcıda o şubenin) kişileri.

**Azalan ürünler** (0.166.0): zilin **Uyarılar** başlığında ve sabah e-postasının "Azalan ürünler" kutusunda şube başına bir
satır. Mağazada kasanın son stok özetinde az kalan ürünler ("3 ürün az kaldı", özetin saatiyle; Stok özeti'ne götürür), sürekli
stoğu açık kafede azalan ve biten malzemeler ("2 malzeme azaldı ya da bitti", son gün sonunun günüyle; Eldeki stok'a götürür). En
çok üç ad yazılır, miktar ve tutar yazılmaz. Zilde mağazanınkini yönetici ve mağazanın müdürü, kafeninkini yalnız yönetici
görür; personel görmez. Aynı haber her gün yinelenmez: yeni bir ürün azalınca ya da düzelen yeniden azalınca bir kez daha gelir
(`azkalan:<şube>:<numara>`); başka bir ürün azalıp düzeldi diye yinelenmez, az kalan kalmayınca satır kalkar. E-posta birden çok
şubeyi söylüyorsa her satırın kendi şubesinin ekranına bağlantısı vardır; düğme ilk şubeninkidir, adıyla.

**Ek kutular (geliştirici notu).** Başka ekranların sabah e-postasına eklediği kutular (komisyon ve hakediş, dünkü
kontrol listeleri, onay bekleyenler, personel belgeleri, azalan ürünler) `src/server/notify/digest-extras.ts` › `DIGEST_EXTRA_SOURCES` listesinde birer
satırdır: `{ key, news, load(today, { preview }) }`; kutunun kendisi (`DigestBox`: başlık, satırlar, panel yolu,
bağlantı metni, konu parçası, başlık; satır isterse kendi bağlantısını taşır) grubun kendi saf modülünde kurulur ve sınanır. Kaynaklar ötekilerle aynı anda,
her biri en çok 4 saniye yüklenir; hata veren ya da geciken kutu düşer, e-postayı bozmaz. `news: true` kutu e-postayı
tek başına gönderir; `news: false` kutu yalnız zaten giden e-postaya eklenir (konuya, başlığa ve düğmeye girmez; bugün
böyle bir kaynak yok, satış tahmini 4 Kasım 2026'da kalktı). Kutunun anahtarları (`komisyon:<uyarı>`, `kontrol:<gün>`) tekil anahtara girer ve yalnız başarılı
gönderimden sonra `notification_log`'a yazılır; daha önce bildirileni kaynak kendisi eler (onay bekleyenlerin anahtarı
günündür, `onaylar:<gün>`: karar verilene kadar her sabah, sabah işi aynı gün yeniden çalışınca bir daha değil). Gövdedeki sıra: sistem uyarıları, ödemeler, faturalar, kontrol bekleyen, fiyat
onayı, komisyon, kontrol, onay bekleyenler, personel belgeleri, azalan ürünler, zam, düğme. Konuda kutunun
parçası zamdan sonra eklenir ("Ödeme hatırlatması: 1 bugün · 1 hammaddeye zam · dünkü kapanış listesi eksik"); ödeme,
sistem uyarısı, fatura ve fiyat onayı yoksa konu "Sabah özeti: <kutunun parçası>" olur, başlık ve düğme kutunun.
Konu parçası ya da başlığı olmayan kutu e-postanın tek içeriğiyse konu ve başlık kutunun parçasını, o da yoksa adını
yazar ("bugün yeni bir şey yok" yazılmaz).
Kutunun bağlantısı yalnız panelin bir yolu olabilir (fotoğraf ya da depo adresi yazılmaz). Önizleme kutuları yazmadan
gösterir; liste boşken e-posta öncekinin aynısıdır. Ayrıntı: `docs/planlar/CRITIQUE2.md` R11.

### Ekrandaki E-posta bildirimleri kutusu

Ekrandan (sağdaki **E-posta bildirimleri** kutusu; kapalıyken tek satır özet):

- özet satırında açık/kapalı, adres sayısı ve gönderim durumu ("her sabah 08:00", "elle gönderim", "gönderim
  bekliyor"). Resend bağlıyken ayrıca bir şey yazılmaz; `RESEND_API_KEY` yoksa kırmızı **Resend bağlı değil**
  rozeti ve açınca anahtarın nereye girileceği görünür (`CRON_SECRET` yoksa da);
- e-postaları açma / kapatma anahtarı: yalnız açık/kapalıyı kaydeder, "Gönderim ayarları"nda yazılıp
  kaydedilmemiş değerlere dokunmaz;
- bildirim adresi ekleme, kapatma, silme (personel ya da pasif hesabın adresi eklenmez ve yeniden açılmaz; listede
  duran böyle bir adresin satırında kırmızı "Personel hesabının adresi · e-posta gitmez" yazar, adres sayısına
  girmez; aşağıda "Alıcılar ve hesaplar");
- **E-postayı önizle** (gönderilmez): bugün gidecek sabah e-postasının kendisi, sistem, Paraşüt ve zam bölümleriyle;
  ödeme, yeni fatura, zam ya da sistem uyarısı yoksa örnek bir ödeme satırıyla. Önizleme ve **Bugünküleri şimdi
  gönder** sabah işi gibi işletmenin tamamıyla okur, soldaki şube seçimiyle değil (`withBranchScope(ALL_BRANCHES, …)`;
  denetim 21 Kasım #18): önceden Marina seçiliyken zammın "ayda ≈ X ₺"ı Marina'nın satışından hesaplanıp gidiyor ve
  sabah işi o zamları işletme geneli rakamla bir daha bildirmiyordu. Birden çok kasa açıkken soldan bir şube seçiliyse
  önizleme **o şubeye bağlı alıcıların e-postasıdır** (şube ayrımı parça 6; sabah işinin şube grubu: şubenin ve işletme
  genelinin ödemeleri, şubenin kutuları ve kasadan faturalı alımları, başlıkta şubenin adı; doğrulama düzeltmelerinden
  beri Paraşüt bölümü de: grubun şubelerinin ve işletme genelinin yeni faturaları ve kontrol bekleyenleri, önerinin
  faturası şubeninki ya da şubesiz olan fiyat onayları; şubesi seçilmemiş fatura her gruba; grubun fatura haberi kendi
  bölümünden, öbür şubenin yeni faturası bu grubun e-postasını göndermez); pencerenin açıklaması hangi
  grubun e-postası olduğunu yazar ("Marina şubesine bağlı alıcıların e-postası" / "Firmaya giden e-posta"). Okuma yine
  "Tümü"yle, süzme gönderimin kuralıyla (`digestPreviewGroup`, `groupDigestInvoices`);
- **Deneme gönder** (kayıtlı gönderenle, etkin adreslere; düşen adres bildirimin alt satırında "Gönderilmedi: …");
- **Bugünküleri şimdi gönder** (sabahı beklemeden; daha önce gidenler tekrar gitmez). Bildirimde ne gittiği
  yazar: "2 hatırlatma · 4 yeni fatura · 1 zam";
- gönderen adresi ve gün ayarları (Gönderim ayarları › Kaydet).

### Alıcılar ve hesaplar

**Kişiye giden bildirimler** (Web Push'un bütün konuları; vardiya değişikliği, kontrol listesi hatırlatması ve karaoke
personel e-postaları) yalnız **bildirim alabilen hesaba** gider: etkin hesap ve şubesi kapalı müdür değil
(`src/server/notify/reachable.ts` › `reachableUser`, `reachableUsers`; 28 Kasım 2026). Müdür şubesine kilitlidir; şubesi
pasife alınınca oturumu yok sayılır ve girişi reddedilir ([ROLLER.md](ROLLER.md) › Müdür), ama hesabı "etkin" kalır.
Alıcı sorguları yalnız etkinliğe bakarken panele giremeyen müdüre bildirim gitmeye devam ediyordu; kitle kuralları da
şubesi kapalı hesabı şubesiz saydığı için öbür şubelerin karaoke, sipariş ve sayım bildirimleri de. Personelde kural
değişmedi (şubesi kapanınca kilidi kalkar, bildirim alır). Şube yeniden açılınca müdür kendiliğinden yeniden alıcıdır.

Kasa raporu e-postası (Kasa › Rapor alıcıları), sabah e-postası, bekçi uyarısı ve iki deneme e-postası ödemeler, fatura
tutarları, maliyet, zam ve kâr rakamları, kasa farkı ve karaoke ön ödemesi taşır. Bu yüzden (denetim E-52, E-53;
`src/lib/notify-recipients.ts`, `src/server/notify/recipients.ts`; iki liste: `RECIPIENT_LISTS`). Muhasebe paketinin
alıcı listesi (muhasebeciye aylık e-posta) 4 Aralık 2026'da kaldırıldı ([MUHASEBE-PAKETI.md](MUHASEBE-PAKETI.md) › 3):

- **Gönderim anında süzülür.** Listedeki bir adres paneldeki bir hesaba aitse e-postayı yalnız **etkin bir
  yöneticinin** hesabıysa alır: personel, **müdür**, pasif hesabın ve kaldırılan muhasebeci rolünün hesabının adresi
  düşer. Hesabı olmayan adres (sahibin kişisel adresi) alır. Rollerin kararı ([ROLLER.md](ROLLER.md) › Kararlar): müdür kasa
  raporunu panelde şubesinin rakamlarıyla görür, ama listeler şubeler arasında ortak olabilir ("Tuzla ile aynı"), kasa
  e-postası karaoke ön ödemesini, sabah e-postası işletmenin ödemelerini ve maliyetini taşır: tutucu seçenek, müdür
  hesabına gitmez. Büyük-küçük harf fark etmez. Kayıttan sonra personele indirilen, pasif yapılan ya da
  personel hesabı açılan adres de düşer: kural kaydı beklemez. Sıra korunur. Kural adresin hesabına bakar: adres
  hiçbir hesaba ait değilse (giriş e-postası değişti, hesap silindi) yeniden alır; bu yüzden aşağıdaki iki kapı var.
- **Kaydederken reddedilir.** Kasa alıcılarına ve bildirim adreslerine personel,
  müdür ya da pasif hesabın adresi yazılmaz ("ayse@… bir personel hesabının adresi; …", "mehmet@… bir müdür hesabının adresi; … Müdür kasa raporunu
  panelde görür; …", "eski@… pasif bir hesabın adresi; pasif hesaba e-posta gitmez. Hesabı
  Kullanıcılar'dan silerseniz adres alıcı olabilir."). Duraklatılmış bir adres böyle bir hesaba aitse yeniden açılmaz.
- **Personel ve müdür Hesabım'da** giriş e-postasını bir listedeki adrese (kasa alıcıları, kapalıyken de; bildirim
  adresleri, duraklatılmış da) çeviremez: "Bu adres giriş e-postanız olamaz; başka bir adres yazın ya da yöneticiye sorun."
  Başka bir hesabın adresinde de aynı metin: personel adres deneyerek kimin listede olduğunu öğrenemez. Parola önce
  sorulur. Kendi adresi bir listedeyken giriş e-postasını hiç değiştiremez: "Giriş e-postanız bildirim listesinde;
  değiştirmek için yöneticiye yazın." (personele indirilen vardiya sorumlusu adresini değiştirince eski kutusu hesapsız
  kalır, kasa ve sabah e-postası ona yeniden giderdi, zil susardı). Yönetici kendi adresini çevirebilir (alıcı olmaya
  devam eder).
- **Kullanıcılar'da eski adres.** Yönetici personel, müdür ya da pasif hesabın (ya da personele indirdiği hesabın) giriş
  e-postasını değiştirince ya da böyle bir hesabı silince eski adres listede kaldıysa uyarı verir ("Mehmet hesabının
  eski adresi … kasa raporu alıcıları arasında; adres artık hiçbir hesaba ait değil, bu adrese e-posta gider.
  Gerekmiyorsa listeden kaldırın."). Engellemez: pasif hesabı silmek adresi yeniden alıcı yapmanın yolu.
- **Yönetici görür.** Zilde, Sistem başlığında: "Kasa raporu e-postası bir adrese gitmiyor" / "Sabah e-postası 2 adrese
  gitmiyor" (adresler ve nedenleri; Rapor alıcıları kartına ya da bu kutuya götürür). Durumdan türer: adres listeden
  çıkınca ya da hesap yeniden yönetici olunca kalkar. Rapor alıcıları kartında ve bildirim adresinin satırında aynı not. Kullanıcılar'da bir hesabı personele indirmek, pasif yapmak ya da listedeki bir adresle personel hesabı açmak
  uyarı verir ("Mehmet (…) kasa raporu alıcıları arasında; personel hesabına bu e-posta gitmez. Gerekmiyorsa listeden
  kaldırın."). İşlem geçmişindeki "Sabah e-postası" ve "Sistem uyarısı e-postası" satırı atlananları sayar ("→ 2 adres
  · 1 adres atlandı (personel ya da pasif hesap)").
- **Hepsi düşerse:** sabah e-postası "gitmedi: gönderilecek adres yok" (iş "Kısmen"; Günlük işler ve sistem uyarısı
  nedeni adresleriyle yazar: "etkin bildirim adreslerinin hepsi personel ya da pasif hesaba ait: ayse@… (personel
  hesabı)"); E-posta bildirimleri başlığı "Adres yok" değil "Gidecek adres yok" der. Kasa e-postası "gitmedi" (kapalı
  değil): yönetici formda nedenini ("Alıcıların hepsi personel ya da pasif hesaba ait: …"), personel sabit metni görür
  ([KASA-RAPORU.md](KASA-RAPORU.md)).

Haftalık özet zaten yalnız etkin yöneticilerin giriş e-postalarına gider.

### Adresin şubesi: şubeye bağlı alıcılar

**Adresin şubesi** (şube kapsamı C, 24 Kasım 2026; [SUBE.md](SUBE.md)): birden çok kasa açıkken bildirim adresinin
satırında "Bütün şubeler" ya da "Yalnız Marina" seçilir (`notification_recipients.branch_ids`, migration 0080; bütün
kasalar seçilince boş yazılır). Şubeye bağlı adres sabah e-postasını ayrı alır: konu şubenin adıyla başlar ("Marina:
Ödeme hatırlatması: …"), kartın üstü kapsamı söyler; ödemeler şubenin ve işletme genelinin; onay bekleyen istekler,
dünkü kontrol listeleri, geçen ayın yarım sayımı, kasadan çıkan faturalı alımlar yalnız şubenin (eski kasa föy farkı ve
anahtar uyarısı 29 Kasım 2026'da kaldırıldı); faturalar, zam, komisyon ve Tükendi firma geneli. Şubesi seçilmemiş adreslerin e-postası bugünküyle
aynıdır. Seçili şubesi kapanan adres hiçbir e-postayı almaz (bütün şubelerinkine genişlemez; Hatırlatıcılar'daki satırı
"Seçili şubesi kapalı" der). Bütün grupların içeriği gönderimden önce kurulur (bir grubun günlüğe yazdığı
"kontrol:<gün>" öbür grubun kutusunu düşürmez). Bir grubun gönderimi düşerse öbürleri gider, ama birden çok grubun
e-postasındaki anahtar (işletme geneli ödeme, faturalar, zam, eşitleme hatası, sistem, "kontrol:<gün>") yalnız onu
içeren bütün grupların e-postası gidince yazılır; o zamana kadar alanlar kaleme işaretlenir (`dil:kalem:…`): sonraki
gönderim, ertesi sabah da, yalnız almayan gruba gider. Sonuç "gitti" olsa da düşen grup Günlük işler'de hata, "Şimdi
gönder"de uyarı olarak görünür (`partialError`); hiçbiri gitmediyse sonuç hata.

### Başka para birimli şubenin alıcısı

(P6, 9 Aralık 2026; PN09, 17 Aralık 2026; [SUBE.md](SUBE.md#ekran-dışı-çıktılar-p6-9-aralık-2026),
[PARA-BICIMI.md](PARA-BICIMI.md) › PN09.) Türk lirası alıcı grupları yalnız Türk lirasıyla çalışan kasalarla kurulur;
"bütün şubeler" de onlardır. Para birimi Türk lirası olmayan her kasa (bugün Kenya şubesi, Nairobi, KES) için sabah
özeti AYRI kurulur: yalnız o şubenin kayıtlarıyla ve şubenin parasıyla; Türk lirası e-postalarına o şubenin hiçbir
tutarı karışmaz, para dönüşümü yok. Firmaya giden e-posta o şubenin para dışı kalemlerini (personel belgeleri, dünkü
kontrol listeleri) PN09'dan önceki gibi taşımaya devam eder; bunlarda tutar yoktur. O e-postada yalnız ekranı o para biriminde açık bölümler yer alır: bugün dünkü kontrol
listeleri ve personel belgeleri. Ödemeler, faturalar, fiyat onayı, zam, günlük işlerin sorunları, komisyon ve onay
bekleyenler o şubede kapalı ekranların bölümüdür, girmez (ekranı o para biriminde açılan bölüm gelir; Ödemeler ve
faturalar işletme geneli ekranlar olduğundan ayrı karar ister). Konu şubenin
adıyla başlar ("Nairobi: Sabah özeti: …"); kartın üstünde "Yalnız Nairobi, şubenin parasıyla (KES)…" notu durur.

| Adresin şubeleri | Ne olur |
| --- | --- |
| Boş (bütün şubeler) | Firmaya giden e-posta; tutarlar yalnız Türk lirası şubelerinin ve işletme genelinin. Kenya şubesinin para dışı kalemleri (personel belgesi, dünkü kontrol listesi) bugünkü gibi girer |
| Tuzla ve Marina (Türk lirası şubelerinin hepsi) | "Türk lirası şubeleri" e-postası: firmaya giden e-postanın Kenya şubesinin para dışı kalemleri olmayan hâli ([aşağıda](#türk-lirası-şubelerinin-e-postası)) |
| Yalnız Kenya şubesi | Kenya şubesinin e-postası (haberi olan gün). Adreslerin hepsi böyleyse Türk lirası şubelerinin haberi kimseye gitmez: sonuç "adres yok" değil, "Bildirim adreslerinin hepsi başka para birimli şubeye bağlı: Türk lirası şubelerinin özeti gidecek adres yok."; Ayarlar › Günlük işler bunu yazar ve iş "Kısmen" sayılır (Kenya şubesinin e-postası gitse de). Kenya şubesinin kendi belge ya da kontrol uyarısı bu uyarıyı doğurmaz: o, şubenin kendi e-postasıyla gider |
| Tuzla ve Kenya şubesi | Tuzla'nın e-postasını ve Kenya şubesinin e-postasını ayrı ayrı alır |

Firmaya giden e-posta ile Kenya şubesinin e-postası aynı belgeyi ya da kontrol listesini ayrı ayrı bildirir (şubeninki
şube ekli kayıtla): biri gidemezse öbürü kalemi ertesi gün yinelemez, sonraki gönderim yalnız gidemeyen e-postayı
yeniden dener.

Geçiş (bir kerelik): bu ayrımdan önce iki e-posta aynı kaydı paylaşıyordu. Ayrımın yayına girdiği günden sonraki ilk
gönderimde Kenya şubesine bağlı adrese o şubenin hâlâ geçerli belge uyarıları (30 gün içinde biten ve bitip yenilenmemiş
belgeler) bir kez daha gider; yayın sabah gönderiminden sonra aynı gün olur ve "Şimdi gönder"e basılırsa dünkü kontrol
listesi kutusu da. Sonraki gönderimler yinelemez; firmaya giden e-posta ve Türk lirası şubelerinin e-postaları
etkilenmez.

Kenya şubesinin haftalık özeti de aynı kayda bakar: pazartesi sabah e-postası dünkü kontrol listesini bildirdiyse
haftalık özet o maddeyi yinelemez. Şubeye bağlı, e-posta alabilen adres varsa şubenin kendi e-postasının kaydı, yoksa
firmaya giden e-postanın kaydı aranır ([HAFTALIK-OZET.md](HAFTALIK-OZET.md) › Başka para birimli şube). Personel, müdür
ya da pasif hesabın adresi sayılmaz: sabah e-postası ona gitmez.

Şubesi Kenya şubesi olan eski bir ödeme kalemi kalmışsa (bugün böyle kalem açılamaz) hiçbir e-postaya girmez: Türk
lirası e-postasına katılmaz, Ödemeler o şubede kapalı. Ayarlar › Günlük işler ve "Önizle" bunu söyler ("1 ödeme kalemi
hiçbir e-postaya girmiyor: …"); iş sonucu değişmez.

Hatırlatıcılar › E-posta bildirimleri'nde böyle bir adresin altında "Nairobi (KES) için ayrı sabah özeti gider…" notu
durur. Kenya şubesi seçiliyken "Önizle" o şubenin e-postasını gösterir (haber yoksa örnek kutuyla). Adresin şubelerini
kaydederken "bütün kasalar seçildi, boş yaz" kuralı da Türk lirası kasalarıyla işler: Kenya şubesi de seçildiyse liste
olduğu gibi kalır (boş liste onu sessizce düşürürdü). PN09'a dek Kenya şubesinin alıcısı atlanıp bildirim günlüğüne
"Atlandı: …" satırı yazılıyordu; yeni satır yazılmaz, eskileri Son gönderimler'de kalır.

### Türk lirası şubelerinin e-postası

(0.130.0) Yurt dışı kasası varken, Türk lirası kasalarının **hepsi tek tek seçilmiş** adres artık firmaya giden e-postayı
değil "Türk lirası şubeleri" e-postasını alır: içerik aynıdır, yalnız yurt dışı şubesinin personel belgesi, kontrol listesi
ve isteği girmez. Yukarıdaki tablonun "Tuzla ve Marina" satırı bu e-postadır. Şubesi seçilmemiş adres (bütün şubeler) firmaya
giden e-postada kalır. Yurt dışı kasası yokken bütün e-postalar öncekiyle aynıdır.

### Şubelerle sınırlı yöneticinin adresi

Kural [ROLLER.md › Şubelerle sınırlı yönetici](ROLLER.md#şubelerle-sınırlı-yönetici)'de; bildirimde karşılığı:

- **Telefon bildirimi ve kişiye giden e-posta:** olayın şubesini gören yöneticilere gider (onay bekleyen istek, vardiya,
  sayım, stok, karaoke, sipariş, mağaza belgesi, kasa raporu). İşletme geneli olay yalnız bütün Türk lirası şubeleri onunsa.
- **Bildirim adresi bir sınırlı yöneticinin hesabıysa** yalnız şubelerinin hepsi onun olan e-postayı alır. Firmaya giden
  e-posta, sistem uyarısı ve başka şubenin kasa raporu o adrese gitmez; satırında ve zilde neden yazar.
- **İşletme geneli onun değilse** şubelerinin e-postasında ortak ödeme, zam, komisyon ve Paraşüt hatası yoktur. Bütün Türk
  lirası kasaları seçili olsa da (online kanal onun değilken) tek e-posta alır, bu bölümler olmadan.
- **Onun yazdığı adres de aynı kuralla:** işletme geneli onun olmayan yöneticinin eklediği, şubesini seçtiği ya da yeniden açtığı
  adres (hesabı olmasa da) yalnız şubelerinin e-postasını alır; sistem uyarısı gitmez (`notification_recipients.branch_only`, göç
  0150, yalnız ekleme). Bütün şubeleri gören yönetici satırında bunu görür, şubelerini yeniden seçerse adres genel kurala döner.
  Var olan adreslerde değişiklik yok.
- **Ekranda** (Ödemeler › E-posta bildirimleri) yalnız bütün şubeleri onun olan adresleri görür, ekler ve siler; yeni adreste
  şube seçmek zorunludur. Açma kapama, gönderim ayarları, deneme e-postası ve "Şimdi gönder" kapalıdır; önizleme yalnız kendi
  alacağı e-postayı gösterir. Başka yöneticilerin adları listelenmez.
- **Hesabı silinince ya da giriş e-postası değişince** eski adres hesapsız kalır: şubelerinden fazlasına yazılı bildirim
  adresi aynı işlemde kapatılır, yalnız kendi şubelerine yazılı olan açık kalır ve yalnız o şubelerin e-postasını alır. Asıl
  yöneticiye ikisi de, kasa raporu alıcılarında kaldıysa o da söylenir. Hesap kaydedilirken adresi şubelerinden fazlasını
  taşıyan bir listedeyse uyarı çıkar.
- **Eklenemeyen adresin metni tektir** (bildirim adresleri ve kasa raporu alıcıları): sınırlı yöneticiye adresin hesabı
  olduğu ve hesabın türü yazılmaz.
- **Zil:** kendi şubelerinin kasa, onay, kontrol, vardiya, belge, ödeme, fatura ve mağaza satırları; günlük işler, anahtar ve
  kasa sürümü satırları yok.

## Marina gün sonu e-postası (22 Kasım 2026)

AsilPOS'un şubesinin (Marina) gün sonu geçiş gününden itibaren geldiğinde o şubenin kasa raporu alıcılarına (şube başına;
"Tuzla ile aynı"ysa Tuzla'nınkine; personel ve pasif hesap düşer) "Kasa raporu KR-20261122 · Marina · 22 Kasım Pazar ·
120 ₺ eksik" gider. Gövde WhatsApp gün sonu metninin düzeninde ve sırasında (5 Aralık 2026; kasa raporu e-postası da
öyle, [KASA-RAPORU.md › Gün sonu e-postaları](KASA-RAPORU.md#gün-sonu-e-postaları)): başlık, Z, kasa, kart ya da
yazarkasa Z, zayi ve ikram, not; sonra ödeme dökümü, ikram edilen, dün ve geçen haftayla kıyas, laffogato.net, cihazlar
ve fotoğraf, Pavo karşılaştırması, panele bağlantı; maliyet ve kâr yok. Rapor alıcıları boş ya da kapalıysa e-posta susmasın diye o şubeye
açık etkin bildirim adreslerine gider ("Bütün şubeler" ya da "Yalnız Marina"; "Yalnız Tuzla" adresi almaz). Pavo'nun
sonucu birkaç dakika içinde bekleniyorsa onu bekler (tek e-posta). İçerik başına bir kez; AsilPOS düzeltip yeniden
gönderirse "· düzeltildi", sayımsız giden gün sayılınca "· kasa sayıldı" ile bir kez daha. Pavo ya da fotoğraf sonradan
farklı gelirse kısa e-posta aynı konu başıyla gider. Çalışanlara (o şubenin Kasa › Rapor alıcıları › Çalışanlar) "gün
sonu alındı" günde bir kez; sayım yoksa teşekkür değil "kasa sayılmadı" uyarısı. Gidemezse sabahki günlük iş yeniden
dener (adım "AsilPOS gün sonu"). Ayrıntı:
[ASILPOS.md › Gün sonu otomasyonu](ASILPOS.md#gün-sonu-otomasyonu-22-kasım-2026).

## Karaoke e-postaları (22 Kasım 2026)

Üç e-posta, hepsi [KARAOKE.md › Karaoke e-postaları](KARAOKE.md#karaoke-e-postaları-22-kasım-2026)'nda:

- **Misafire "bir gün kaldı"**: Karaoke › Elle ekle'de e-posta yazılan rezervasyondan 24 saat önce, bir kez; kendi
  tasarımıyla, gönderen adı "L'Affogato". Bu ekrandaki e-posta anahtarına bağlı değildir. Adres yalnız e-posta gidene
  kadar şifreli durur; "Son gönderimler"de alıcı "misafir (adres saklanmaz)" diye görünür.
- **Personele "Bugünün karaokeleri"** (rezervasyon günü sabah) ve **"3 saat kala"**: o gün Vardiya planında çalışanlara,
  plan yoksa Tuzla'nın personeline. Ödemesi alınmamış rezervasyon kırmızıyla öne çıkar ("Ücreti misafir odaya girmeden
  ÖNCE, kasada alın."); tutar yazmaz. **E-posta hatırlatmaları** kapalıysa gitmez.

Tetikleyiciler kontrol listesi hatırlatmalarınınki (açık sekmenin canlı yoklaması, saatlik iş) ve sabah işi.

## Muhasebe paketi ve dönem kapanışı (26 Kasım 2026)

- **Muhasebeci e-postası 4 Aralık 2026'da kaldırıldı** (sahibin kararı): ay kapanış e-postası, alıcılar ve günlük işin
  "Muhasebe paketi" adımı yok; paketi yönetici Ayarlar › Muhasebe paketi'nden indirir
  ([MUHASEBE-PAKETI.md](MUHASEBE-PAKETI.md)).
- **Zil (yönetici, Fatura grubu):** "Kapalı döneme düşen kayıt var" (kapanmış aya sonradan gelen fatura ya da harcama,
  kararı bekliyor); Ayarlar › Dönem kapanışı'na götürür. Ayrıntı: [DONEM-KAPANISI.md](DONEM-KAPANISI.md).

## Haftalık özet (pazartesi)

Her pazartesi 08:00–09:00 (gönderilemezse salı, sonra çarşamba) **yöneticilere** (etkin yönetici hesaplarının giriş
e-postaları; bildirim adresleri almaz) kısa bir e-posta gider: kasanıza etkisine göre sıralı en çok 5 madde (nakit
planında para yetmeyecek gün, zam etkisi, kasa eksikleri, komisyon ve hakediş, eski kasada eski fiyat, zayi ve ikram, stok
farkı; karaoke doluluğu ve kontrol listeleri sonda), her biri ilgili ekranı açar; üstte geçen haftanın kasa cirosu.
Sabah e-postasıyla aynı kabuk, ayrı anahtar: E-posta bildirimleri › **Haftalık özet** (aç / kapa, önizle, örneği bana
gönder). Haftada en çok bir kez (`haftalik:<hafta>`). Ayrıntı: [HAFTALIK-OZET.md](HAFTALIK-OZET.md).

## Sistem uyarıları (günlük işler)

Her sabah iki zamanlanmış iş çalışır (`vercel.json`, Vercel Cron, yalnız canlıda): 07:00–08:00 **Paraşüt eşitlemesi**
(`/api/cron/parasut`), 08:00–09:00 **sabah işi** (`/api/cron/gunluk`: sabah e-postası, hatırlatıcı bildirimi,
karaoke / menü / online satış eşitlemeleri, otomatik günlük yedek, veritabanı kotasının ölçümü). Her çalışma başlarken ve biterken `job_runs` tablosuna yazılır (adımların
sonucu ve hatasıyla; 90 gün tutulur). Ekran: **Ayarlar › Günlük işler** (`/panel/ayarlar#isler`): iki işin son
çalışması, rozeti (Çalıştı, Atlandı, Sürüyor, Bekleniyor, Çalışmadı, Hata, Yarıda kesildi, Kısmen), adımları ve hatası.

Pencere sonundan 30 dakika sonra (pencere Hobby döneminden kaldı; Pro'da iş pencerenin ilk dakikasında başlar) o günün çalışması aranır (`src/lib/job-health.ts`):

| Durum | Zil (Sistem) | Genel bakış | E-posta |
|-------|--------------|-------------|---------|
| Sabah işi çalışmadı / hata verdi / yarıda kesildi | kırmızı | kırmızı şerit | ertesi sabah bekçi e-postası (gidemezse sabah e-postasında) |
| Sabah işinde bir adım hata verdi (ör. menü eşitlemesi) | turuncu | — | ertesi sabahın sabah e-postasında (bekçi ayrı e-posta atmaz) |
| Paraşüt işi çalışmadı | turuncu | — | aynı sabahın e-postası (eşitlemeyi sabah işi yaptıysa söyler) |
| Paraşüt işi hata verdi / yarıda kesildi | kırmızı (eşitlemenin kendi hatası zaten "Paraşüt eşitlemesi başarısız" olarak görünüyorsa yinelenmez) | kırmızı şerit | — (hata sabah e-postasında) |
| `CRON_SECRET` tanımlı değil | kırmızı, tek iş uyarısı | kırmızı şerit | — (hiçbir iş çalışmaz) |
| Son yedek 30 günden eski ya da hiç yedek yok (işlerden bağımsız) | mavi, Ayarlar › Yedek'e götürür ([YEDEK.md](YEDEK.md)) | — | — |
| Otomatik günlük yedek alınamadı (sabah işinin "Otomatik yedek" adımı) | turuncu, "Sabah işinde bir adım hata verdi" ("Otomatik yedek: <hata>") | — | ertesi sabahın sabah e-postasında ([YEDEK.md](YEDEK.md) § 13) |
| Veritabanı kotasının %70'i / %90'ı doldu (işlerden bağımsız; sabah işinin ölçümü) | turuncu, Ayarlar › Veritabanı'na götürür; seviye düşene kadar durur | %90'da kırmızı şerit ("Veritabanı") | eşiğin ilk geçildiği sabah ayrı sistem uyarısı e-postası, eşik başına bir kez ([YEDEK.md](YEDEK.md) § 14) |
| Panelde sunucu hatası: sayfa, API yolu ya da işlemin beklenmeyen hatası (işlerden bağımsız; [HATA-KAYDI.md](HATA-KAYDI.md)) | — (Ayarlar › Hata kaydı'nda, telefonda kapalı satırı kırmızı) | — | günün ilk hatasında ayrı sistem uyarısı e-postası ("L'Affogato · Panelde hata: …"), günde en çok bir (`notification_log` anahtarı `hata-kaydi:<gün>`, önce "gönderiliyor" diye alınır: başka sunucu örneği de göndermez; gidince "gönderildi", takılırsa 5 dakika sonra sonraki hata yeniden alır); tarayıcı ve CSP satırları e-posta göndermez |

### Uyarıların görünmesi, kalkması ve adım sözcükleri

- **Bugün ekranı** ([BUGUN.md](BUGUN.md)): kırmızı uyarılar yöneticiye listenin ilk satırında ("Günlük işler", sorun
  var) görünür ve Ayarlar › Günlük işler'e götürür. Bugün'de ayrı bir "Paraşüt eşitlemesi başarısız" satırı olmadığı
  için Paraşüt işinin hatası, eşitlemenin kendi hatası olsa da orada yazılır; sonradan başarılı bir eşitleme olunca
  (sabah işinin yeniden denemesi ya da Paraşüt › Şimdi eşitle) kalkar, zildeki eşitleme satırı gibi.
- **Bekçi:** sabah e-postasını gönderen iş bozulursa bunu kendisi söyleyemez. Paraşüt işi her sabah önce dünkü sabah
  işine bakar; çalışmadıysa ya da hata verdiyse sabah e-postasının alıcılarına kısa bir **sistem uyarısı e-postası**
  gider (konu "L'Affogato · Dünkü sabah işi çalışmadı (21 Ekim)"; ne yapılacağıyla). Bekçi en çok 8 saniye bekletir,
  kalan süre eşitlemeye verilir. Gitmezse aynı uyarı sabah e-postasının "Sistem uyarıları" bölümüne girer.
- Her sorun e-postayla bir kez gider (`notification_log` anahtarı `job:<iş>:<gün>:<durum>`). Yarıda kesilen çalışmayı
  sonraki çalışma "hata" olarak kapatsa da durumu "yarıda kesildi" kalır: bekçinin gönderdiği uyarı sabah e-postasında
  yinelenmez.
- Yanlış alarm olmasın diye: önizlemede ve yerelde uyarı yok (`VERCEL_ENV=production` değilse); izlemenin başladığı an
  (`integration_state` › `jobs.watchSince`) o günün penceresinden sonraysa iş "Bekleniyor" sayılır; aynı gün sonradan
  başarılı olan çalışma önceki hatanın yerine geçer; bugün zaten çalışmış iş için dünkü hata sürmez. İzleme başlangıcı
  her işin başında yalnız yoksa yazılır; canlı derlemede işler son 26 saatte hiç kayıt yazmadıysa (ilk yayın, bozulan
  bir derleme ya da eski sürüme dönüş sonrası kayıt yazmayan kod çalıştı) o yayının anıyla değiştirilir. Bedeli: iki
  iş birden bir günden uzun süredir çalışmıyorsa yeni bir yayın "çalışmadı" uyarısını bir sonraki pencereye erteler.
- Elle çalıştırma: Vercel › Asil yönetim panelinin projesi › Settings › Cron Jobs › **Run** (kayda geçer, uyarıyı kaldırır). Paraşüt için
  Paraşüt entegrasyonu › Şimdi eşitle, sabah e-postası için Ödemeler › Bugünküleri şimdi gönder de olur; bunlar iş
  kaydı yazmaz, uyarıyı kaldırmaz (panel uyarısını ertesi günün çalışması kaldırır, ama bekçi o sabah dünkü hatayı yine
  e-postayla söyler). Ayarlar › Günlük işler kartı da bunu söyler.
- Adım sözcükleri gerçekte olanı söyler: hatırlatıcısı olup bildirimi açık cihazı olmayan kişi "Hatırlatıcı var,
  bildirim açık cihaz yok"; bildirim hiçbir cihaza gidemediyse adım hata. Sabah e-postası "E-posta kapalı", "Resend
  kurulmadı" ya da "gitmedi: gönderilecek adres yok" (gönderilecek bir şey vardı ama etkin adres yok ya da hepsi personel
  veya pasif hesabın; iş "Kısmen" sayılır, zilde turuncu).
- Haftalık özetin adımı (`weekly`) yalnız çalıştığı gün yazılır: "Haftalık özet gönderildi"; pazartesi "Haftalık özet
  kapalı" ya da "Haftalık özet: Resend kurulmadı"; "Haftalık özet: süre yetmedi, yarın denenecek"; "Haftalık özet
  gönderilemedi" (Resend reddetti, gönderim belirsiz, etkin yönetici yok ya da hiçbir bilgi okunamadı; iş "Kısmen"
  sayılır). Perşembe–pazar ve haftanın özeti gittikten sonra adım yok.
- Personel isteklerinin adımı (`requests`, [ONAYLAR.md](ONAYLAR.md)) yalnız süresi dolan bir istek kapandığında ("Süresi
  dolan personel istekleri kapandı") ya da adım hata verdiğinde yazılır ("Personel istekleri hata"; iş "Kısmen").
- Vardiya hatırlatmasının adımı (`vardiya`, [VARDIYA.md](VARDIYA.md) › Bildirimler) yalnız Cuma–Pazar sabahı gelecek
  haftanın planı yazılmamış bir şube için yöneticilere bildirim denendiğinde yazılır: "… yöneticilere bildirim gitti",
  bildirim açık yönetici cihazı yoksa bilgi; hiçbir cihaza gidemediyse "Vardiya hatırlatması hata" (iş "Kısmen").
- Stok defterinin adımı (`stokDefteri`, [STOK-DEFTERI.md](STOK-DEFTERI.md) › Dönem mührü) yalnız bir şube için bir şey olduğu
  sabah yazılır: "Stok defteri: açılış sayımı kesinleşti", "Stok defteri: dönem mühürlendi", "Stok defteri: mühür bekliyor,
  yeniden denenecek" (geçici: defter o an başka işlemdeydi ya da dönem okunurken değişti), "Stok defteri: sayım eksik, dönem
  mühürlenmedi" (kesinleşmiş sayım eksik, dönem uzar; yalnız bildirimin ilk gittiği sabah), "Stok defteri: süre yetmedi, sonraki
  koşuda" (bunlar hata değil, iş "Çalıştı" kalır) ya da "Stok defteri hata" (iş "Kısmen": kendiliğinden düzelmeyen engel, ör.
  maliyeti okunamayan transfer, ya da hata). Engelin hatası zilde ve e-postada kesilmeyecek kadar kısadır (şube, transfer, ne
  yapılacağı; iki şube aynı sabah engellenirse tek satır); uzun açıklama ve şube başına ne olduğu (Tuzla ve Marina ayrı) işin satırının altında yazar; "Kısmen" iletisinde önce hatalar, sonra "Bilgi:" ile notlar. Kendiliğinden yazılan her açılış dondurma ve mühür
  ayrıca yöneticilere telefon bildirimi olarak gider (hatırlatıcı bildirimi açık cihazlara; kaydı Ödemeler › Son gönderimler'de,
  gidemediyse "gitmedi"), zile düşmez. Elle mühür bildirim göndermez. Kesinleşmiş ay sonu sayımı eksik kalıp dönem uzarsa da
  yöneticilere aynı yolla bildirim gider ("Tuzla: Aralık 2026 sayımı eksik, stok dönemi mühürlenmedi"), şube, dönem ve ay başına
  bir kez (ertesi sabahlar tekrarlanmaz).

### Sabah işi yarım kaldıysa

28 Aralık 2026. Bir gün önce veritabanı yaklaşık bir gün bağlantı kabul etmedi: sabah işleri hesapların listesini okurken
düştü, o günün e-postası, yedeği ve öteki adımları ertesi sabaha kaldı. Artık:

- **Tek adım bütün işi durdurmaz.** Paraşüt hesapları okunamazsa yalnız eşitleme adımı düşer.
- **Düşen adım aynı çalışmada bir kez daha denenir** (`src/server/jobs/bir-daha.ts`): hata veritabanı bağlantısındansa, 3 saniye
  sonra, adımın süresi kaldıysa. Hesapların okunması ve eşitleme her hatada bir kez daha denenir. İşin süre sınırları aynıdır.
- **O gün yapılamayan sabah işi gün içinde yeniden çalışır** (`src/server/jobs/telafi.ts`, kuralı `src/lib/gunluk-telafi.ts`).
  Yeni bir zamanlayıcı yoktur: zaten gelen bir istek yanıttan sonra bakar (kasaların 10 dakikalık bağlantı sorusu, açık panel
  sekmesi, kontrol listesi işi). 09:30–21:00 arasında, bugünkü sabah işi hiç çalışmadıysa, yarıda kesildiyse,
  veritabanı kesikken bir adımı (günlük yedek dahil) düştüyse ya da bir adımı süresinde bitmediyse (veritabanı takılıp sonra
  yanıt verdi) panel kendi `/api/cron/gunluk` adresini çağırır (`APP_URL`, `CRON_SECRET`). Günde en çok
  üç kez, en az yarım saat arayla (`integration_state` › `gunluk_telafi`). Paraşüt işinin ayrı telafisi yok: sabah işi o
  gün eşitlenmemiş hesabı kendisi eşitler. Bu denemeler Günlük işler'e ayrı çalışma olarak düşer; başarılı olunca "çalışmadı"
  uyarısı kalkar.
- **Kesintiden olmayan hata** (Resend reddetti, Paraşüt yanıt vermedi) yeniden çalıştırmaz: bugünkü gibi yalnız uyarı.
- **Aynı gün hiçbir ileti iki kez gitmez.** Haftalık özet ve gün sonu iletileri kendi kayıtlarına bakar; sabahın hatırlatıcı
  bildirimi kişi başına, ay sonu sayım bildirimi ve vardiya planı hatırlatması şube başına günde bir kez sahiplenilir
  (`src/server/notify/gunde-bir.ts`, `integration_state` › `sabah_bildirimi:…`).
- **Sabah e-postasının kalemleri gönderimden hemen önce yazılır** (`notification_log` › `dil:belki:<gün>:<ileti>:<kalem>`,
  `src/server/notify/dile-gore.ts`; Son gönderimler'de görünmez), sonuç günlüğe geçince silinir. Satır kaldıysa ileti gitmiş
  olabilir (yanıt gelmedi ya da günlük yazılırken veritabanı kapandı). O gün yeniden çalışan iş, içerik aynıysa aynı iletiyi aynı
  anahtarla sorar: gittiyse Resend ikinci kez göndermez, günlük tamamlanır. Araya yeni haber girdiyse yalnız o gider. Ertesi sabah
  bu satıra bakılmaz: gidip gitmediği bilinmeyen kalem kaybolmasın diye yeniden söylenir. Fatura ve zam bölümü bir andan sonrasını
  sayar: bir kısmı belirsizse o gün sonradan gidenler de ertesi sabah o adrese onunla birlikte yeniden yazılır (kesin alan öbür
  adreslere yazılmaz). Günlük kontrol listesi kutusu
  yalnız bir önceki günü anlatır, ertesi sabah o gün yinelenmez. Kalem bütün alıcı gruplarında günlüğe geçmediyse (birinin iletisi
  geri çevrildi) satır gün boyu durur, almış olana o gün ikinci kez gitmez. Resend iletiyi geri çevirdiyse o iletinin satırı
  hemen silinir. Satır yazılamıyorsa (veritabanı kapalı ya da taşınırken salt okunur) e-posta gönderilmez.
- **Haftalık özet** haftanın kaydını iletiler hazırlandıktan sonra, ilk gönderimden hemen önce alır: kayıttan sonra gönderime
  kadar veritabanı okunmaz, araya giren kesinti haftayı "Gönderiliyor"da bırakmaz.
- **Gönderilemeyen bildirim kaybolmaz.** Sahiplenen çalışma kimseye gönderemediyse ve sonucu belirsiz değilse sahipliği
  bırakır, sonraki çalışma gönderir. Bırakma da kesintiye denk gelirse iş biterken bir kez daha denenir. Sonucu belirsizse
  (gitmiş olabilir) yeniden gönderilmez.
- **Olağan günde** bir şey değişmez: iş tamam görülünce o gün bir daha bakılmaz (sunucu örneği başına günde bir küçük sorgu).

Testler: `tests/gunluk-telafi.test.ts`, `tests/gunluk-telafi-db.test.ts`.

### Panel kapalıyken dış izleme ve veritabanı kotası

**İki iş birden durursa** (Vercel Cron hiç tetiklemiyor) e-posta da gidemez; panel zil ve Genel bakış'ta yine söyler
ama panel açılmazsa kimse görmez. Bunun için isteğe bağlı dış izleme: ücretsiz bir uptime servisine (ör. UptimeRobot,
"HTTP(s)" monitörü, e-posta uyarısı) `https://ladmin.laffogato.net/api/health?isler=1` adresini **6 saatte bir**
yoklayacak şekilde ekleyin (günde 4 kez yeter: işlerin durumu günde iki kez, sabah değişir). Daha sık yoklamayın:
veritabanı Neon'dayken her yoklama onu uyandırır ve beş dakika açık tutar (saatte bir yoklama tek başına ayda ~15
CU-saat; Launch planında bu süre ücretlenir). Adres giriş istemez,
yalnız durum adlarını döner (`{ ok, db, yer, ms, isler: { cronSecret, gunluk, parasut } }`); ciddi bir sorun varsa (iş
çalışmadı, hata verdi, günlük işlerin anahtarı (`CRON_SECRET`) tanımlı değil) **503** döner ve servis e-posta atar (yedek hatırlatması sayılmaz). Aynı
sunucuya gelen yoklamalar 10 dakika aynı yanıtı alır (`cached: true`), veritabanı yeniden sorulmaz.
`?isler=1` olmadan `/api/health` yalnız veritabanına bakar (yanıt veren veritabanı 5 dakika yeniden sorulmaz).

### Veritabanına ulaşılamazsa adresin yazdığı neden

Veritabanına ulaşılamazsa iki adres de **503** döner, yanıtın `neden` alanı aşağıdaki sınıflardan biridir
(`{ "ok": false, "db": "down", "yer": "eski", "neden": "<sınıf>" }`). `yer` hangi veritabanı olduğunu söyler: `eski` Neon,
`yeni` kendi sunucumuzdaki ([DEPLOY.md](DEPLOY.md) § 4). Sınıf yalnız nedeni söyler; sunucunun iletisi, adresi, kullanıcı ve
veritabanı adı yanıta girmez (`src/server/db/kapali.ts`):

| `neden` | Anlamı | Ne yapılır |
| --- | --- | --- |
| **kota** | Aylık kullanım (işlem ya da aktarım) hakkı doldu | Planı yükseltin (Vercel › Storage › Settings › Change Configuration) ya da yeni dönemi bekleyin; veri silinmez |
| **dolu** | Çok fazla bağlantı açık | Çoğu zaman birkaç dakikada geçer; sürerse veritabanının sunucusunda açık bağlantılara bakın |
| **kimlik** | Kullanıcı, parola ya da veritabanı adı kabul edilmedi | Panelin ortam değişkenlerindeki adres (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`; `yer: yeni` ise `PANEL_DATABASE_URL_SIFRELI`) bugünkü adres mi bakın, düzeltip yeniden yayınlayın |
| **adres** | Sunucu adı bulunamadı ya da bağlantı reddedildi | Veritabanı silinmiş, taşınmış ya da kapatılmış olabilir; ortam değişkenlerindeki aynı adrese bakın. `yer: yeni` ise önce Coolify'da veritabanı ve önündeki kapı çalışıyor mu bakın |
| **sertifika** | Güvenli bağlantı kurulamadı | Sertifika ayarına (`DATABASE_SSL`) bakın: [DEPLOY.md](DEPLOY.md) § 4. `yer: yeni` ise Coolify'da kapının sertifikasına bakın |
| **ayar** | Adres tanımlı değil ya da okunamadı | Veritabanının adresini (`DATABASE_URL`) girip yeniden yayınlayın. `yer: yeni` ise mühürlü adres açılamıyordur (çoğu zaman `AUTH_SECRET` değişmiştir): [YEDEK.md](YEDEK.md) § 15 |
| **yanit_yok** | Yanıt gelmedi ya da bağlantı koptu (bir kez yeniden denendikten sonra) | Çoğu zaman kendiliğinden geçer; sürerse veritabanı sağlayıcısının durum sayfasına bakın |
| **baska** | Bunların dışında bir hata | O sırada açılan sayfanın hatası Vercel günlüğünde (Logs) |

#### Veritabanı kapanınca haber

Bildirimlerin alıcıları da veritabanında durduğu için panel kapalıyken hiçbir haber gidemezdi (27 Aralık 2026'da sekiz saat kapalı kaldı). 0.210.0'dan beri
sahibe e-posta gider (`src/server/notify/kesinti-haberi.ts`):

- **Adres** Vercel'deki `KESINTI_EPOSTA` değişkenindedir (yalnız canlı; depo herkese açık olduğu için adres burada yazmaz). Değişken boşsa ya da adres
  değilse hiçbir şey gönderilmez. Gönderen `EMAIL_FROM`, o yoksa varsayılan; paneldeki gönderen ayarı da veritabanındadır, okunamaz.
- **Ne başlatır:** yeni bir zamanlayıcı yok. Kasalar bağlantıyı 10 dakikada bir sorar; panel o soruda veritabanına ulaşamazsa, yanıttan sonra 30 saniye bekleyip
  bir kez daha bakar, hâlâ kapalıysa gönderir. Kısa kopma haber olmaz. Hiçbir kasa açık değilse sabah işi (08:00) aynı şeyi yapar (15 saniye bekler).
  Bağlantıyı alıp 10 saniyede yanıt vermeyen veritabanı da kapalı sayılır; giriş yapılıp hiçbir sorguya yanıt verilmeyen ender durumda haber gitmez.
- **Günde en çok bir.** Aynı günün ikinci e-postasını günün anahtarı (`panel-kesinti-<gün>`) engeller, kaç kasa sorarsa sorsun. Kesinti ertesi güne sarkarsa o gün bir
  kez daha gider. Gitmeyen, ya da gidip gitmediği belli olmayan e-posta sonraki soruda aynı anahtarla yeniden denenir: ikincisi çıkmaz. Panel açılınca ayrıca haber gitmez.
- **İçeriği:** nedeni ve kodu (P-101…P-108, [UYARILAR.md](UYARILAR.md)), kasaların satışı sürdürdüğü, ne yapılacağı ve durumu gösteren bağlantı. Türkçedir: alıcının
  dili de veritabanındadır. Sunucu adı, adres ya da parola yazmaz.
- Panel yeni sunucusuna **taşınırken** veritabanı kapalı değil, salt okunurdur: haber gitmez.

Açık ekranlar kapalı veritabanını boğmaz: hata ekranı yalnız öndeyken önce 30 saniye, sonra dakikada bir bu adresi sorar,
yanıt düzelince sayfayı kendisi getirir ([HATA-KAYDI.md](HATA-KAYDI.md) § 2).

Panel yeni sunucusuna **taşınırken** eski veritabanı kapalı değil, salt okunurdur: iki adres de 200 döner, `neden` yazmaz.
Kaydetmeye çalışan "Panel şu an yeni sunucusuna taşınıyor" cümlesini görür ([planlar/coolify-tasima.md](planlar/coolify-tasima.md) § 3).

**Neon kullanımı.** Veritabanı 27 Aralık 2026'dan beri Neon'un ücretli Launch planında: aylık süre sınırı yoktur, uyanık
kaldığı süre ücretlenir. Açık panel sekmeleri de veritabanını uyandırır (src/lib/live-poll.ts). Öndeki sekme bildirim açıksa
30 dakikada bir, kapalıysa dakikada bir sorar (ekran 10 dakikadır kullanılmıyorsa ve yakında oturum ya da saatli
hatırlatıcı yoksa 10 dakikada bir). Arka plandaki sekme sormaz; yalnız bildirimin ulaşmadığı zil cihazı (bar ekranı:
ses açılmış, sipariş zili ya da karaoke alarmları açık) 10 dakikada bir sorar, yeni sipariş ve rezervasyon zili en geç
o kadar gecikir. Bu, arka planda geçen her saat için en çok ~0,125 CU-saattir (günde 14 saat arka planda ayda ~52).
"Bildirim açık": izin verilmiş, abonelik kaydedilmiş ve çalan zillerin konuları (Sipariş / Karaoke bildirimleri) bu
cihazın aboneliğinde açık. Yöneticinin cihazında çalan karaoke zili bu hesaba girmez: bildirim yokken arka plandaki
yönetici sekmesi sormaz, yeni rezervasyonu öne gelince duyar. Karaoke bağlantısı hata verirken (bar ekranında sarı
satır) öndeki her sekme, satır kalkana kadar dakikada bir sorar. Barın ekranında **bildirimlere izin verin** ve
Sipariş / Karaoke bildirimlerini açık tutun: bildirim yokken öndeki ekran siparişler için 20 saniyede bir sorar ve
veritabanı gün boyu uyumaz (ayda ~105 CU-saat), arka plandaki sekmede zil 10 dakikaya kadar gecikir. Aylık kullanımı
Vercel › Storage › lafmaliyet-db › Usage'da (ya da Neon'da) izleyin.

### Mağaza kasasının kısa stok sorusu ve veritabanı

Mağaza kasasının kısa stok sorusu (MAGAZA-STOK-SOZLESME.md › Kısa stok sorusu) gün açıkken iş yokken de dakikada bir gider:
mağaza açıkken veritabanı uyumaz (12 saatte en çok ~3 CU-saat; panelin açık sekmeleri ve öbür kasalar bu saatlerde onu zaten
uyandırır). Gün kapalıyken yalnız süren iş varken sorar; açık unutulan belge son dokunuştan iki saat sonra sayılmaz.

### Zil okunamayınca

Zil kabuk açılınca (çoğu zaman Neon uyanırken) okunur. **Maliyet modeli** (son satış ayının uyarıları ve hammadde
zammı) zilin en ağır okumasıdır; düşerse zil boş gelmez (denetim E-49): ödemeler, onaylar, kasa, kontrol listeleri,
faturalar ve sistem satırları yine gelir, modelin satırları yerine Uyarılar'da tek bir **"Maliyet uyarıları
yüklenemedi"** satırı durur (okunmamış sayılmaz, rozeti şişirmez; kimliği günden). **Zamanı gelen ödemeler** de kendi
paralel sorgularıyla okunur; düşerse Ödemeler grubu sessizce boşalmaz, yerinde tek bir **"Ödemeler yüklenemedi"**
satırı durur (okunmamış sayılmaz; gecikmiş ödeme rozeti bu okumada sayılamaz). Öbür bölümler de öyle (bulgu 88):
hatırlatıcılar, reçete önerileri, onay istekleri (kasa, zayi, karaoke), bekleyen fiyat onayları, mağaza belgelerinin onayı, kasa, kontrol
listeleri, faturalar, komisyon, günlük işlerin durumu, yeni cihazdan girişler, bildirim alıcıları, eski kasa anahtarı, fiyatı girilmemiş
hammaddeler, kasada değişecek fiyatlar, tükenenler, sayım ve asistanın kalıcı izinleri okunamazsa sessizce boş görünmez: hata günlüğe yazılır
ve grubunda tek bir **"{Grup} yüklenemedi"** satırı durur ("Kasa yüklenemedi", "Kontrol listeleri yüklenemedi",
"Onaylar yüklenemedi", personelde "İstekleriniz yüklenemedi", "Sistem uyarıları yüklenemedi"…). Aynı gruptan birden çok
kaynak düşerse satır birdir, gövdesi okunamayanları sayar ("Reçete önerileri ve personel istekleri şu an okunamadı;
zili birazdan yeniden açın"). Okunmamış sayılmaz, kimliği grup ve günden (`src/lib/bell-failed.ts`). Böylece bir
bölüm düştüğünde zil "Dikkat isteyen bir şey yok" demez. Zilin bütün okuması düşerse (ağ,
sunucu) menü "Dikkat isteyen bir şey yok" demez: üstte "Bildirimler okunamadı" ve **Yeniden dene** durur; önceki
okumada liste varsa altında kalır ve üstteki satır "Bildirimler yenilenemedi; son okunan liste gösteriliyor" der.
Panel yeniden yayınlandıysa "Panel güncellendi" ve **Yenile** (`src/components/panel/notifications.tsx`).

## Kişisel hatırlatıcılar ve cihaz bildirimleri

Ekran: **Hatırlatıcılarım** (`/panel/hatirlaticilarim`), personel ve yönetici. Herkes yalnız kendi hatırlatıcılarını
görür ve değiştirir (yönetici de başkasınınkini görmez); ödemeler ve sabah e-postası bunlardan ayrıdır.

- Hızlı ekleme (başlık, bugün / yarın, isteğe bağlı saat) ya da pencereden: not, tarih, saat, tekrar (her gün / hafta /
  ay; ay sonu kırpılır, ertelense de çapa günü ve saati korunur: erteleme yalnız o dönemindir). Gruplar: Gecikti, Bugün, Yarın, Bu hafta, Daha sonra.
- **Tamamlandı** ve **ertele** (bir saat, ertesi gün) bildirimdeki **Geri al** ile geri alınır; tamamlanan tek
  seferlikler iki hafta altta durur, oradan yeniden açılır. En çok 200 açık hatırlatıcı.
- **Saatli** hatırlatma, panel hangi ekranda açık olursa olsun saatinde ses ve kartla çalar; bildirim izni verilmiş
  cihazda sekme arka plandayken sistem bildirimi olarak gelir. Zil, bugünkü ve gecikmiş hatırlatıcıları gösterir.
- **Sabah özeti:** günlük iş (`/api/cron/gunluk`, 08:00–09:00), bugün ya da önceden kalmış açık hatırlatıcısı olan
  her kişinin bildirim açık cihazlarına tek bir Web Push gönderir ("Bugün 3 hatırlatıcınız var"; gecikmiş varsa ayrı
  sayılır: "2 bugün · 1 gecikmiş hatırlatıcı", gövdede önce bugünküler). Ayın son günü aynı
  iş, sayım listesi doluysa ve ayın sayımı tamamlanmadıysa sabah özeti açık bütün cihazlara bir de "Bugün ay sonu stok
  sayımı" gönderir (o ayın Stok sayımı'nı açar; `src/server/notify/count-push.ts`, Günlük işler'de adımı "Sayım
  bildirimi"). Sayım şube başınadır: her açık şubenin sayımına ayrı bakılır. Birden çok şube açıkken sayımı bitmeyen
  her şubeye ayrı bildirim ("Bugün ay sonu stok sayımı · Marina", adres `&sube=`); o şubenin personeline, yöneticilere
  ve şubesiz personele gider, başka şubenin personeline gitmez (`monthEndCountPushes`, `countPushReaches`); yurt dışı
  şubesininki yalnız o şubenin hesaplarına ve yöneticilere. Önceden
  yalnız Tuzla'nın sayımına bakılıyor, Marina'nın personeline Tuzla'nın sayısı gidiyordu (denetim 21 Kasım #16).
  Haftalık "Bugün hızlı sayım günü" bildirimi 26 Ekim 2026'da hızlı sayımla birlikte kalktı.

Her cihaz kendi tercihini tutar (**Bu cihazda uyarılar** kartı, Hatırlatıcılarım ve Karaoke ekranlarında): bildirim
izni ve aboneliği, karaoke bildirimleri, sipariş bildirimleri ve sipariş zili (laffogato.net'ten yeni uygulama
siparişi; [SITE-SIPARIS.md](SITE-SIPARIS.md)), sabah özeti, sesli uyarı, saatli hatırlatmalar. Web Push'un ayrıntısı ve
güvenliği [KARAOKE.md](KARAOKE.md)'de. **Onay bildirimleri** (`approvals`, varsayılan açık; anahtar yönetici ve
müdürde): personel onaya yeni bir istek gönderince yöneticinin ve isteğe karar verebilen müdürün telefonuna "Onay isteği ·
Kasa düzeltmesi" / "Mehmet: 22 Ekim kasa düzeltmesi · Tuzla" gider, istek başına bir kez, tutarsız
([ONAYLAR.md](ONAYLAR.md) › Bildirimler). 21 Aralık 2026'dan beri isteğin sonucu da isteyen personele gider (kişiye özel, yalnız onay ve ret):
"22 Ekim kasa düzeltmeniz onaylandı" / "Rapor güncellendi", rette "… reddedildi" / "Nedeni panelde"; başlık zilin
İsteklerim satırıyla aynı, yöneticinin notu, tutar ve personelin nedeni yazılmaz, dokununca zilin satırının gittiği yere
iner ([ONAYLAR.md](ONAYLAR.md) › Bildirimler › İsteğin sonucu). Sonuçta anahtara yalnız yöneticide bakılır (konu
`decision`): müdür anahtarı kapatsa da kendi isteğinin sonucunu alır, personelde anahtar yoktur. **Kontrol listesi
bildirimleri** (`checklists`, varsayılan kapalı; anahtar herkeste): vardiyasında yapılmamış listesi olana 10:00, 14:00, 18:00
ve 22:00'de tek bildirim ([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md) § 6 › Telefon bildirimi).

**Kayıtlı eski seçim** (27 Aralık 2026): seçim cihazın kaydında durur. Müdürün onay seçimi ayrı sütundadır
(`manager_approvals`, varsayılan açık): anahtar önceden yalnız yöneticide göründüğü için müdürün kaydında kalmış kapalı
`approvals` (hesabı yöneticiyken kapatmıştı ya da cihaz bir yöneticinindi) onun seçimi değildir ve onu susturmaz; yeniden
yönetici olursa eski seçimi yerindedir. Cihaz **başka bir kişiye** geçerse (aynı tarayıcıda başka hesap bildirimleri
açarsa) bütün seçimler başlangıç değerine döner (kontrol listesi kapalı, sipariş rolüne göre, öbürleri açık): önceki kişinin
seçimi yeni kişinin sayılmaz.

**Çıkış ve yenilenen abonelik:** çıkış cihazın aboneliğini siler, tarayıcı da onu ara sıra yeniler; yeni kayıt başlangıç
değerleriyle açılır. Kişinin seçimi bu tarayıcıda da saklanır (konu başına, `laf:bildirim-secimi:{kişi}:{konu}`; sipariş ve
onay seçimi rol başına, `{kişi}-{rol}`) ve aynı kişi aynı tarayıcıda yeniden abone olunca geri yazılır; başkasına, onay ve
sipariş seçimi değişen role uygulanmaz. Kart yalnız dokunulan konuyu yazar: önceden açılmış ikinci sekme öbür seçimleri eski
hâline döndürmez. Tarayıcının verisi silindiyse seçim yeniden yapılır. Kayıtlı seçimler gelmeden kartın konu satırları
kapalıdır; alınamazsa kart nedenini ve **Yeniden dene**'yi gösterir.

**Vardiya bildirimleri** (konu `shifts`, cihaz anahtarı yok, kişiye özel): vardiyası değişen kişiye "Vardiyanız değişti"
(bildirim açık cihazı yoksa e-posta), gelecek haftanın planı yazılmadıysa Cuma–Pazar sabahı yöneticilere
([VARDIYA.md](VARDIYA.md) › Bildirimler).

## Mağaza belgeleri: "onay bekliyor" (14 Aralık 2026)

Mağazada (perakende şube, stok açık) yetkilinin işi olan iki belge zilde ve telefonda söylenir. Bugüne kadar yalnız Bugün'ün
mağaza kartı sayıyordu ([MAGAZA-STOK.md](MAGAZA-STOK.md) § 14).

- **Zil** (Onaylar başlığı, mağaza başına; `src/server/bell/magaza.ts`. Müdürde bu grubun adı normalde **İsteklerim**dir;
  mağaza satırı ya da karar bekleyen kasa isteği varken **Onaylar** olur, çünkü satır onun yapacağı iş. Personelde başlık
  değişmez): "Sayım onayınızı bekliyor · Nairobi" (kasa farkı
  hesapladı, sayım incelemede) ve "2 stok çıkışı tamamlanmayı bekliyor · Nairobi" (geri alınmamış en az bir okutması olan taslak
  çıkışlar; boş açılıp bırakılan ya da bütün okutmaları geri alınan sayılmaz); İç depolar'ı açık mağazada aynı koşulla "1 depo
  transferi tamamlanmayı bekliyor" (0.166.0; telefon bildirimi yok). Tek belge varsa satır
  belgeyi, birden çoksa listeyi açar; bağlantı mağazayı da seçer. Metin şubenin dilinde (İngilizce mağazada İngilizce), Bugün'ün
  mağaza kartıyla aynı cümleler. Yalnız sayı: tutar, beklenen, fark ve adet yok. Satırın kimliği sayıdan ve en yeni belgenin
  sürümünden: yeni çıkışa ilk okutma gelince ya da sayım yeniden onaya düşünce satır yeniden okunmamış olur.
- **Kim görür:** yönetici seçili kapsamın mağazalarını ("Tümü"de hepsi, tek mağaza seçiliyken yalnız onu, kafe şubesi seçiliyken
  hiçbirini); müdür yalnız kendi mağazasını; personel hiçbirini (sayımı onaylayamaz, çıkışı tamamlayamaz). Şubesiz personel ve
  göremediği mağaza hiç çıkmaz. Kapsamda mağaza yoksa (Tuzla, Marina) mağaza tablolarına sorgu gitmez, zil bugünkü gibi.
  Okunamazsa aynı grupta tek satır: yöneticide "Onaylar yüklenemedi", müdürde (satır gelmediği için başlık İsteklerim kalır)
  "İstekleriniz yüklenemedi"; gövdede "onay bekleyen mağaza belgeleri". Bu satır yalnız kapsamda mağaza varken ve mağaza
  belgelerinin okuması düşünce konur. Şube listesi okunamazsa kapsamda mağaza olup olmadığı bilinemez: mağaza satırları o
  açılışta atlanır, hata günlüğe yazılır; Tuzla ve Marina kullanıcılarının ziline mağazadan söz eden satır düşmez.
- **Telefon** (Onay bildirimleri konusu, `approvals`; `src/server/notify/magaza-belge-push.ts`): yöneticilere ve o mağazanın
  müdürüne, mağazanın adı ve dilinde; dokununca belge açılır. Sayımda kasa farkı yazıp sayım onaya düşünce (Bitir'de değil:
  o an fark henüz kasada hesaplanıyor); aynı sonucun yeniden gönderimi bildirmez. "Saymaya devam"dan sonra yeniden bitirilen
  sayım onaya yeniden düşünce bir kez daha bildirir (telefonda aynı belgenin bildirimi öncekinin yerine geçer). Stok çıkışında
  personel taslak çıkışa ilk okutmayı gönderince (belge listede "Onay bekliyor" olur), belge başına bir kez; sonraki okutmalar,
  yeniden denenen gönderim ve yetkilinin kendi okuttuğu çıkış bildirmez. Bildirim işlem bittikten ve yanıt gittikten sonra
  gönderilir; gönderilemezse belge etkilenmez. "Onay bildirimleri" anahtarı yöneticide de müdürde de (kendi seçimi) geçer: kapatan almaz
  (27 Aralık 2026; önceden müdürde görünmüyordu ve konu hep açıktı).

## Zilde reddedilen gün sonu ve alt kısayollar

- **Reddedilen gün sonu:** satır kafede Ayarlar › AsilPOS'a, ana para biriminde olmayan şubede şubenin sayfasındaki AsilPOS
  kartına götürür; o şube seçiliyken de süzülmez. Mağazanın müdürü ayrıntısız tek satır görür ([ASILPOS.md](ASILPOS.md) ›
  Durum ve onarım).
- **Alttaki kısayollar** (Ödemeler, Hatırlatıcılar…) menüyle aynı kuralla süzülür: seçili şubede kapalı ekranın kısayolu yazılmaz.
- **Haftalık özetin önizlemesi** giden e-postayla aynı markayı taşır: yabancı para birimli şubede de `epostaMarkasi(şube)`.

## Asistanın kalıcı izinleri: zil ve sabah işi

Yalnız izni veren asıl yöneticinin zilinde, Onaylar başlığında, izin başına bir satır; Ayarlar › Asistan › Kalıcı izinler'e iner
(`src/server/bell/asistan-izni.ts`; kuralları [ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.24). Son çalışması bugün ya da dün olan izinler.
Başlıkta vardiyanın şubesi ya da ürünün adı, gövdede vardiyanın hedef haftası da yazar (kopyalanacak hafta boşsa neden o haftayı
söyler, hedef hafta ayrıca yazılmaz). Asistan sunucuda kapatılmışken kart açılamaz; satır kendi işinin ekranını söyler (ürün: Siparişler ›
Tükenenler, vardiya: Vardiya ekranı):

- **"Asistan yaptı: …"** (bilgi): geri alınınca ya da 24 saatlik Geri al süresi bitince düşer.
- **"Asistan onayınızı bekliyor: …"** (uyarı): sınırı aşan ya da kapatma kararına dokunan iş. Kart onaylanınca, vazgeçilince ya da süresi dolunca düşer.
- **"Asistan yapamadı: …"**, **"Asistanın işinin sonucu belirsiz: …"** (uyarı) ve **"Kalıcı izin kapandı: …"** (bilgi): nedeniyle.

Yapılacak bir şey yoksa satır çıkmaz. E-posta ve telefon bildirimi gitmez.

Zilin bulunulan sayfanın bir bölümüne giden bütün satırları (buradaki, Onaylar'ın önerisi, Kasa'nın kapalı günleri) ⌘K gibi tarayıcının
çapa gezinmesini kullanır (`ayniSayfadaIn`, `samePageHash`): telefonda kapalı Ayarlar kartı açılır, aynı satıra ikinci dokunuş da bölüme
iner. Hedef sayfada yoksa (kayıt sayfa açıldıktan sonra geldi, süzgeç gizliyor) ve yeni sekmede bağlantı eskisi gibi çalışır.

Ayarlar › Günlük işler'de sabah işinin adımı (`asistanIzni`) yalnız bir izin çalıştığı, kapandığı ya da
çalışamadığı sabah yazılır: "Asistanın kalıcı izinleri çalıştı", "Asistanın kalıcı izinleri: hepsine süre yetmedi" (hata değil; gün içinde iş yeniden
çalışırsa denenir) ya da "Asistanın kalıcı izinleri hata" (iş "Kısmen"). Site menüsünün eşitlemesinden sonra başlar; o eşitleme hata verdiyse "satışa aç"
izni o sabah çalışmaz. O sabah haftaya vardiya yazabilecek bir izin varsa vardiya hatırlatması (gelecek haftanın planı boş) izin adımı bitince
gönderilir, yoksa beklemez. İşin 40. saniyesinden sonra yeni izne
başlanmaz. Tek bir iznin yapılamaması işin hatası değildir: izni verenin ziline düşer. Açık izin yoksa adım hiç görünmez.

## Uyarı sesleri yalnız bu bilgisayardan (22 Kasım 2026)

Sahibin isteği: Tuzla Köyiçi'nde panel ötünce kafenin genel hoparlörü (müzik sistemi) ötmesin, yalnız bilgisayar
ötsün; hatırlatmalarda da.

**Kök neden.** Sesler seçilen hoparlöre çalıyordu (`AudioContext.setSinkId`), ama üç yoldan genel hoparlöre kaçıyordu:

1. Hoparlör hiç seçilmemişse ses Windows'un varsayılan çıkışından geliyordu; Tuzla'da o çıkış genel hoparlör.
2. Seçilen hoparlör bulunamayınca (çıkarıldı, mikrofon izni düştü) ses bilerek varsayılan çıkışa dönüyordu.
3. Sekmenin sesi açılmamışken (sayfa yenilendi, kimse dokunmadı) ya da panel kapalıyken gelen sistem bildirimi
   Windows'un bildirim sesini çalıyordu; o ses her zaman varsayılan çıkıştan çıkar, tarayıcıdan yönlendirilemez.

**Şimdi.** Bu cihazda uyarılar › **Uyarı sesleri** kartında:

- **Yalnız bu bilgisayardan çalsın** (yalnız bilgisayarda Chrome / Edge'de görünür; telefon ve tablette yok). Tuzla
  Köyiçi'nde (açıkça Tuzla seçiliyken) varsayılan açık; "Tümü"de ve Marina'da bilgisayarın kendi seçimi, seçilmediyse
  kapalı (docs/SUBE.md › Uyarı sesleri şubeye göre). Açıkken sesler yalnız
  seçilen hoparlörden çıkar. Hoparlör seçilmemişse, çıkarıldıysa ya da izni düştüyse ses **susar**, genel hoparlöre
  geçmez; kartta ve (personelde) sayfanın başında "Uyarı sesleri susturuldu" uyarısı çıkar. Sayfanın başındaki ses
satırları ("Uyarı sesleri susturuldu", "Sesli uyarılar kapalı", karaoke uyarıları) yöneticide çıkmaz (25 Kasım 2026). Ekrandaki pencereler ve kartlar
  aynen çıkar. Sistem bildirimleri her zaman sessiz gelir (panel kapalıyken bile: işaret tarayıcının Cache
  deposunda, servis çalışanı okur).
- **Hoparlör seçimi**: "Bu bilgisayarın hoparlörü · Hoparlör (Realtek(R) Audio)" gibi işaretli olanı seçin. Adlar için
  Chrome bir kez mikrofon izni ister (mikrofon kullanılmaz, hemen kapatılır). Adlar görünüyorsa ve hiçbir hoparlör
  seçilmemişse bilgisayarın kendi hoparlörü (Realtek, dahili, built-in…) kendiliğinden seçilir.
- Bilgisayarın varsayılan çıkışı kendi hoparlörü değilse kart adını yazar ("Bu kafenin genel hoparlörüyse…").
- **Deneme sesi** seçilen hoparlörden çalar; ses susturulmuşsa nedenini söyler.
- Safari, iPhone ve iPad hoparlör seçtirmez: orada ses cihazın kendi çıkışından gelir ve anahtar görünmez.

Müdürün Hatırlatıcılarım, Siparişler ve Karaoke ekranındaki kartı, uyarıyı çalan kabukla aynı tercihi yazar
(`setShellRole`): kapattığı ses ve seçtiği hoparlör uyarıya işler. Sipariş zili müdürde kapalı başlar, karttan açılır.

Seçim bu bilgisayarda saklanır (`localStorage`, `laf:cihaz-uyarilari:<rol>`); hoparlör kimlikleri bilgisayara
özeldir. Paneldeki bütün sesler tek yerden çalar (`src/components/panel/live/sounds.ts`); başka bir dosyada ses
çalınmadığını `tests/ses-cikisi.test.ts` denetler. Susma kuralı saf işlev: `src/lib/audio-output.ts` › `alertAudible`.

**Tuzla'daki bilgisayarda bir kez:** Siparişler ekranında Bu cihazda uyarılar › Uyarı sesleri › "Hoparlörleri göster"
(gerekirse) › "Bu bilgisayarın hoparlörü"nü seçin › **Deneme sesi**. Bu bilgisayarda soldan "Tümü" seçiliyse **Yalnız
bu bilgisayardan çalsın**'ı da bir kez açın (varsayılan yalnız Tuzla seçiliyken açık).

## E-postanın markası (21 Aralık 2026)

Mağaza ya da yurt dışı şubesinin (`kimlikZorunlu`) e-postasında L'Affogato'nun adı, logosu ve gönderen adı yoktur; logonun
yerinde "Asil yönetim paneli" yazar, gönderen adı "Asil Panel" olur (`src/lib/eposta-marka.ts`). Hangi şubenin markası:

| E-posta | Marka kimden | Hangileri |
| --- | --- | --- |
| Bir şubeyi anlatan | **anlattığı şubeden**, alıcı kim olursa olsun (yönetici, hesabı olmayan adres) | gün sonu, gün sonu fotoğrafı, Pavo karşılaştırması, kasa raporu ve denemesi, çalışanların gün sonu, şube kurulumu, kasa açılışı ve kasayı serbest bırakma, şubenin kendi sabah ve haftalık özeti |
| Kişiye giden | **kişinin kilitli olduğu şubeden** | davet, yenilenen bağlantı, hoş geldin, yeni parola, "Parolamı unuttum", vardiya değişikliği, kontrol listesi hatırlatması, müdürün yeni cihaz uyarısı ("Giriş bilgileri"nin WhatsApp mesajı da) |
| Birden çok şubeyi kapsayan | kafelerin (L'Affogato); yalnız kapsamdaki şubelerin **hepsi** mağaza ya da yurt dışıysa markasız | işletme geneli sabah ve haftalık özet, sistem uyarısı, birkaç şubeye bağlı adresin özeti |

**Birden çok şubenin raporunu alan kişi:** her şubenin raporu ayrı e-postadır ve kendi şubesinin markasını taşır. Aynı yönetici
Marina'nın gün sonunu L'Affogato markasıyla, mağazanınkini markasız alır; adres hangi listelerde olursa olsun değişmez.

- **Kafeler değişmedi:** Tuzla'nın, Marina'nın, şubesiz personelin, yöneticilerin ve işletme genelinin e-postaları bayt bayt aynı.
- **Değişmeyen:** gönderen adresi (doğrulanmış alan adı tektir) ve bağlantıların adresi panelin bugünkü alan adıdır; dil
  markadan bağımsızdır (aşağıda). Var olan hesapların adı değişmez; yeni İngilizce şubenin hesabı yalnız şubenin adını alır (`subeHesapAdi`). Kasa
  raporunun ekrandaki WhatsApp metni yurt dışı şubesinde hiç çizilmez.
- **Testler:** `tests/eposta-marka.test.ts`, `tests/eposta-marka-db.test.ts`, `tests/para-cikti-db.test.ts` (mağazanın gün sonu,
  kasa raporu, sabah ve haftalık e-postaları gerçek gönderim yoluyla).

## Alıcının dili (24 Aralık 2026)

Her e-posta, telefon bildirimi ve zil satırı alıcının dilindedir ([DIL.md](DIL.md)); marka kuralından (yukarıda) bağımsızdır.

| Alıcı | Dil |
| --- | --- |
| Paneldeki hesap | kendi seçtiği dil; seçmediyse İngilizce şubeye kilitli müdür ve personelde, bütün şubeleri İngilizce olan sınırlı yöneticide İngilizce; öbür herkeste Türkçe |
| Hesabı olmayan adres, yalnız bir şubeyi anlatan e-posta (gün sonu, kasa raporu, fotoğraf, Pavo, şube kurulumu, o şubenin sabah e-postası) | şubenin dili |
| Hesabı olmayan adres, öbür e-postalar | Türkçe |
| WhatsApp gün sonu metni | raporun şubesinin dili, okuyana göre değişmez |

- **Bir ileti dil başına bir kez kurulur.** Konu, gelen kutusundaki ön izleme, `lang`, gövde, düğmeler ve düz metin aynı dildedir. Alıcıların dili
  farklıysa iki ayrı e-posta gider, kimse öbürünün dilinde almaz (`dileGoreGonder`, `src/server/notify/dile-gore.ts`). Bütün alıcılar
  Türkçeyse gönderim ve anahtarı eskisinin aynısıdır.
- **Birden çok şubeyi anlatan e-posta** alıcının dilindedir; tutarlar her şubenin kendi parasıyla kalır, para birimleri toplanmaz.
- **Bağlantı** dili yalnız davet ve parola e-postasında taşır (`&dil=en`).
- **Yazıldığı gibi kalan:** ürün, liste, madde, şube, kişi ve tedarikçi adları, notlar.
- **Önizleme ve deneme e-postası** gerçeğinin aynısıdır: önizleme bakanın, deneme e-postası her alıcının kendi dilinde.
- **Kim alır, kim almaz değişmedi:** dil yalnız metni seçer; alıcılar, sessiz geçilen gün ve sıra Türkçe okumayla belirlenir.

### İki dilde gönderim iki kez gitmez

Gönderimin günlüğü tektir: `notification_log` satırı, anahtarı ve **Türkçe konusu** dilden bağımsızdır. İngilizce giden gün sonu da
"kasa sayıldı" ve "düzeltildi" kararında tanınır. İngilizce iletinin Resend anahtarının sonunda `-en` vardır. Dillerden birinin gönderimi
düşerse gidenlerin adresleri `dil:<anahtar>:<dil>` satırına yazılır; yeniden denemede yalnız almamış olan alır. Sabah e-postasının ve
sistem uyarısının içeriği günden güne değişir: onlarda kime ne gittiği kalem kalem de yazılır (`dil:kalem:<gün>:<an>:<kalem>`). Ertesi
sabah almış olana yalnız arada gelen yeni haber, alamamış olana hepsi gider; kalem herkese ulaşınca kendi anahtarıyla günlüğe girer.
Alıcıların hepsi aynı dildeyken bu satırlar hiç yazılmaz. Haftalık özette
sonucu belirsiz kalan dil gitmiş sayılır ([HAFTALIK-OZET.md](HAFTALIK-OZET.md) › 4). Kişiye giden kontrol listesi, vardiya ve
karaoke iletilerinin anahtarında dil yoktur: kişi arada dilini değiştirse de aynı ileti ikinci kez gitmez. Zil satırının kimliği
de dilden bağımsızdır: kapatılan satır dil değişince geri gelmez.

Gün sonunda karar alıcıya son ulaşan e-postaya bakar: önceki rakamları almış olan "kasa sayıldı" ya da "düzeltildi" okur, almamış olanın
ilk e-postası yalındır. Pavo karşılaştırması herkese bir kez ulaşır: gün sonu e-postasını karşılaştırmasız almış olana kısa e-postayla,
öbürüne gün sonu e-postasının içinde. Kısa Pavo ve Z raporu e-postaları düşen dilin yeniden denenmesini beklemez. E-posta herkese ulaşınca
günün işaretleri silinir.

Sabah işinde ikinci dilin okuması gönderimin süresini yemez: sınıra 8 saniye kala beklenmez, yetişmeyen metin o e-postada Türkçe kalır.

### Yeni ileti yazmak

Metin iki dilde kataloğa yazılır (`src/lib/hesap-eposta-metin.ts`, `ozet-eposta-metin.ts`, `rapor-metni-metin.ts`, `personel-ileti-metin.ts`,
`zil-metin.ts`, `asilpos/gun-sonu-metin.ts`, `weekly/`). Birden çok alıcılı e-posta `dileGoreGonder` ile, kişiye giden `iletiDiliOf` ile, telefon
bildirimi `(dil) => …` işleviyle gönderilir. Örneği `tests/dil-ileti-*.test.ts`'e iki dilde eklenir.

## Resend kurulumu

laffogato.net sitesiyle **aynı Resend hesabı** ve doğrulanmış `laffogato.net` alan adı kullanılır (laffogato
deposu, `docs/EMAIL-RESEND.md`). Vercel → Asil yönetim panelinin projesi → Settings → Environment Variables:

| Değişken | Değer |
|----------|-------|
| `RESEND_API_KEY` | Resend API anahtarı (sitedekiyle aynı olabilir; yalnız sunucuda) |
| `EMAIL_FROM` | (isteğe bağlı) `L'Affogato Panel <bildirim@laffogato.net>` |
| `CRON_SECRET` | `openssl rand -hex 32` (yoksa hiçbir günlük iş çalışmaz; zil ve Genel bakış "Günlük işler kapalı" der) |
| `APP_URL` | (isteğe bağlı) `https://ladmin.laffogato.net` |

Gönderen sırası: ekrandaki ayar → `EMAIL_FROM` → `L'Affogato Panel <bildirim@laffogato.net>`. Alan adı Resend'de
doğrulanmış olduğu için `@laffogato.net` ile biten her adres gönderebilir.

> Resend'in Vercel entegrasyonu takımda kuruluysa `RESEND_API_KEY`'i Asil yönetim panelinin projesine de bağlayabilirsiniz;
> ya da team düzeyinde "Shared Environment Variable" olarak iki projeye birden verin.
