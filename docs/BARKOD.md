# Barkod okuyucu (mağaza şubesi)

Mağaza şubesinde (perakende) stok sayımı, mal kabul, stok çıkışı ve depo transferi panelde, barkod okutularak yapılır. Barkod
üç eşit yolla okutulur: el terminali (ZEBRA TC21, Android ve Chrome), USB ya da Bluetooth okuyucu ve telefonun kamerası. El
terminali ve okuyucu barkodu klavye gibi yazar: panelin okuyucu katmanı (plan KP-47a) bu yazımı insan yazımından ayırır,
kodu denetler ve ekrana okutma olarak verir. Telefonun kamerası (KP-47b; aşağıda Kamerayla okutma) kodu aynı yoldan verir.
Sayım, mal kabul ve ürün bulma ekranları (KP-48, KP-49, KP-23) bu katmanı kullanır.

## Yalnız perakende şubede

Okuyucu yalnız iş türü perakende olan ve Barkodla satış, Sayım ya da Mal kabul özelliklerinden biri açık şube seçiliyken
etkindir. Kafe şubelerinde (Tuzla, Marina), "Tümü" görünümünde, online kanalda ve pasif şubede etkin değildir: kafenin
hiçbir ekranı okuyucuyu yüklemez, tuşlar bugünkü gibi davranır. Bunu bir test denetler: okuyucuyu yalnız izin verilen
mağaza ekranları yükleyebilir. İçerik güvenliği politikası (güvenlik başlıkları) okuyucu katmanıyla (KP-47a)
değişmedi; kamerayla okutma (KP-47b) yalnız kamerayı açabilen on bir mağaza adresinin başlığına WebAssembly izni ekler
(aşağıda Kamerayla okutma › Kameranın güvenlik başlığı). İzin şubeye değil adrese bağlıdır: bu on bir adres kafe ya da
"Tümü" seçiliyken de izinli başlığı alır, ama orada yalnız kapıyı gösterir (okuyucu ve kamera kodu yüklenmez). Kafelerin
ve "Tümü"nün öbür bütün adreslerinin başlığı değişmedi.

## Kamerayla okutma

Mağazada barkod üç eşit yolla okutulur: el terminali, USB ya da Bluetooth okuyucu ve telefonun kamerası (plan KP-47b).
Okuyucusu olmayan telefonda (Android Chrome birinci hedef; iPhone Safari ve bilgisayarın web kamerası da) telefon el
terminali gibi kullanılır: okutulan ürünler adı ve adediyle kameranın hemen altında listelenir, adet kamera kapanmadan
değişir. El terminali, okuyucu ve elle giriş bugünkü gibi kalır.

- **Nerede:** okutma kutusunun yanındaki kamera düğmesi ("Kamerayla okut", İngilizce şubede "Scan with camera"; telefonda
  yalnız simge, geniş ekranda yazılı): sayım, mal kabul, stok çıkışı ve depo transferi belgesi, Ürün bul. Ürünler'in arama kutusunun ve
  ürün formunun Barkod alanının yanında da kamera düğmesi var (aşağıda Tek seferlik okutma). Yalnız okuyucunun etkin olduğu
  mağaza ekranlarında; kafelerin (Tuzla, Marina) ve "Tümü"nün hiçbir ekranında yok, o ekranlar kameranın kodunu hiç
  yüklemez.
- **Nasıl:** düğmeye basılınca arka kamera açılır (tarayıcı bir kez izin sorar). Barkod parlak çerçevenin içine tutulur;
  EAN-13, EAN-8, UPC-A, UPC-E, Code 128 ve ITF (14 haneli koli kodu) okunur. Bulunan kod okuyucunun okutmasıyla **aynı
  yoldan** ekrana verilir: aynı sağlama denetimi (bozuk EAN "Barkod okunamadı"), aynı susturma süresi, aynı bip ve
  titreşim. Kamera simgeyi de söyler: Code 128 ile basılmış 13 haneli bir mağaza etiketi EAN sanılıp reddedilmez. Görüntü
  telefonda işlenir, hiçbir kare sunucuya gitmez.
- **Kapatmak:** Kapat, üstteki ✕, Esc ve Android'in geri hareketi kapatır (tuş takımı açıksa geri hareketi önce onu
  kapatır); kapanınca odak okutma kutusuna, tek başına düğmede düğmenin kendisine döner. Belge pencere açıkken kapanırsa
  (başka telefonda Bitir ya da Tamamla) pencere de kapanır.

### Kamera görünümü

Pencere tam ekrandır. Telefonda (dik tutuş) üstte kamera (ekranın yaklaşık üçte biri), altında son sonucun satırı ve
okutulan ürünlerin listesi, en altta başparmağın yetiştiği alt çubuk: Duraklat, Fener ve yakınlaştırma (cihaz
destekliyorsa) ve Kapat. Yatay tutuşta ve geniş ekranda kamera solda, liste sağda. Belgede alt çubuğun üstünde sayfanın
durum satırı da görünür ("14 farklı ürün · 52 adet"; bekleyen okutma ve bağlantı durumu), sayfadaki sayılarla aynı. Kör
sayım korunur: pencere yalnız sayfanın zaten gösterdiğini (sayılan ve "Toplam") gösterir; beklenen ve fark yoktur.

- Okununca çerçeve kısa süre yeşile döner, bip ve (Android'de) kısa titreşim; sonuç satırında "✓ Bath towel Grey, adet 3".
  Ürün listenin başına etkin satır olarak gelir.
- Liste bu telefonun son okutmalarıdır, en yenisi üstte. Art arda aynı ürünün (sayımda aynı bölümün) okutmaları tek satır
  olur; araya başka ürün girerse aynı ürün yeni satır açar. Önceki bir satıra dokununca o satır etkin olur.
- **Bölüm:** bölümlere ayrılmış depoda listenin üstünde şimdiki bölümün düğmesi durur ("Bölüm Raf A1"). Dokununca büyük düğmeli
  liste açılır, okutma o sırada durur; seçince ya da kapatınca sürer. Odak seçili bölüme geçer, listenin arkası
  kullanılamaz. Esc ve geri hareketi önce listeyi kapatır. Satırlar okutuldukları bölümü kendi satırında, kesmeden yazar. Bölümü olmayan
  yerde ve öbür kamera ekranlarında düğme yoktur ([MAGAZA-STOK.md](MAGAZA-STOK.md) §16 › Depo bölümleri).
- Sayfanın kendi "Son okutmalar" listesi (her okutma bir satır) değişmez: el terminali için o liste kalır, kameranın listesi
  aynı okutmaları ürün ürün toplar.
- Ekran okuyucusu: kabul edilen okutma ve adet değişikliği nazikçe, uyarı ve ret hemen okunur. Penceredeki her düğme en az
  44 px; adet düğmeleri, tuş takımı ve alt çubuk 48 px.

### Adet

Aynı ürünü çok kez saymak için etiketi çekip yeniden göstermeye gerek yok: etkin satırda **+** bir artırır, **−** bir
azaltır, sayıya dokununca **tuş takımı** açılır (1-9, 0, Sil, Tamam, Vazgeç; "0 yazarsanız okutma geri alınır"; en çok
100 000). Tuş takımı açıkken okutma durur. Tuş takımı açıkken el terminaliyle ya da telefona bağlı okuyucuyla okutulursa
barkodun rakamları adede yazılmaz (okuyucu hızında gelen rakamlar atlanır, gösterilen adet değişmez); okutmayı sayfa
her zamanki gibi sayar. **Geri al** satırın adedini sıfırlar; satır üstü çizili ve "Geri alındı" olarak listede kalır,
**+** ile yeniden eklenir.

Her değişiklik sayımın bugünkü okutma olaylarıyla yazılır; yeni bir sunucu işlemi yoktur:

- **+** ikinci bir okutmayla aynıdır (adedi 1 olan yeni okutma).
- **−** satırın en yeni okutmasını geri alır (sayfanın "Son okutmayı geri al"ı ile aynı); o okutmanın adedi 1'den büyükse
  geri alınır ve bir eksiğiyle yeniden yazılır.
- Tuş takımında daha büyük sayı: farkı kadar adetli tek okutma (3 iken 24 yazılırsa 21 adetli okutma). Daha küçük sayı:
  en yeni okutmalardan başlayarak geri alınır, gerekirse farkı yeni okutma olarak yazılır.
- Geri al ve 0: satırın bütün okutmaları geri alınır.

Her geri alma, geri aldığı okutmanın tam eksisidir ve bir okutma yalnız bir kez geri alınır; sunucu bunları bugünkü
kurallarla kabul eder. Önce geri almalar, sonra yeni okutma, tek seferde sıraya yazılır. Sayfanın "Adedi düzelt" formu
bugünkü gibi kalır.

### Bilinmeyen barkod

Katalogda olmayan barkod bugünkü gibi **yazılır** (ürün sonradan tanıtılınca okutma kendiliğinden ona bağlanır:
[MAGAZA-STOK.md](MAGAZA-STOK.md) › Bekleyen barkod; o zamana kadar fişte Tamamla'yı durdurur). Kamera
bunu başarı gibi göstermez: hata sesi ve uzun titreşim, satır "Bilinmeyen barkod" işaretli, sonuç satırında ne yapılacağı
yazar:

- Sayımda: "{barkod} katalogda yok. Yine de sayıldı: ürün eklenince kendiliğinden eşleşir; yanlış okutulduysa
  geri alın".
- Mal kabul, stok çıkışı ve depo transferinde: "{barkod} katalogda yok. Bu satır dururken belge tamamlanamaz: ürün
  eklenince kendiliğinden eşleşir; yanlış okutulduysa geri alın".
- Fişte arşivdeki ürün: "{ürün} arşivde. Bu satır dururken belge tamamlanamaz", satır "Arşivde" işaretli.

Ekranın yazmadığı okutma (sayımda metreyle ya da kiloyla satılan ürün, okutmaya kapanmış belge) pencerede bugünkü
cümleyle görünür, hata sesi çalar, satır düşmez. Sağlaması tutmayan EAN: "Barkod okunamadı, yeniden okutun". Hata sesi
el terminalinde, okuyucuda ve elle girişte de aynıdır (aşağıda › Aynı kod, ses ve titreşim).

### Çerçeve, duraklatma, yakınlaştırma

- **Çerçeve:** yalnız parlak çerçevenin içindeki barkod okunur, çevresi karartılmıştır; yandaki raf etiketi sayılmaz.
  Çerçevede iki barkod birden varsa ortaya en yakın olan okunur; öbürü çerçevede kaldıkça, el kayıp bir süre o ortaya
  geçse de, sayılmış olan yeniden sayılmaz (askı etiketinde iki barkod, kolide EAN ve koli kodu, yan yana raf
  etiketleri). Çerçeve kamera alanının %86'sı genişliğinde ve %36'sı
  yüksekliğindedir; okuyucuya yalnız bu bant (çevresinde küçük bir payla) verilir, okuma bu yüzden hem hızlı hem keskin.
- **Duraklat / Sürdür:** okutmayı durdurur, görüntü açık kalır, çerçeve soluklaşır ve "Okutma duraklatıldı. Sürdür'e
  dokunun" yazar. Sürdür'e basılınca o an çerçevede duran etiket yeniden sayılmaz; duraklatmadan önce sayılmamış etiket
  okunur.
- **Fener:** yalnız cihaz destekliyorsa görünür.
- **Yakınlaştırma:** "1×", "2×", kamera izin verirse "3×"; düğme sıradaki adıma geçer (küçük ya da uzaktaki etiket için).
  Yalnız kamera destekliyorsa görünür. Odak, fener ve yakınlaştırma kameraya hep birlikte verilir (biri ötekini
  kapatmasın) ve kamera yeniden açılınca yeniden verilir; kamera reddederse düğmesi kalkar.

### Tek seferlik okutma (Ürün bul, Ürünler, ürün formu)

- **Ürün bul:** kamera bir kod okuyunca okutmayı durdurur, "Aranıyor…" yazar. Bulunursa bip, pencere kendiliğinden
  kapanır, ürünün kartı görünür alanda. Bulunamazsa hata sesi, pencere açık kalır ("Bu barkod kataloğda yok" ve
  açıklaması), altında **Yeniden okut** ve kataloğu yönetebilen kişide **Ürün ekle** (barkodu dolu yeni ürün formu).
  Bağlantı hatasında ekranın hata cümlesi ve **Yeniden okut**; yanıt 10 saniyede gelmezse "Ürün aranamadı: bağlantıyı
  denetleyip yeniden okutun". **Yeniden okut** çerçevede duran etiketi hemen yeniden okur (etiketi çekip yeniden
  göstermeye gerek yok). Kameranın okuyamadığı kod (sağlaması tutmayan EAN) stok kodu diye aranmaz: kamera simgeyi
  bilir, bu bir yanlış okumadır.
- **Ürünler:** arama kutusunun yanında kamera düğmesi. Okutulan kod bir ürünün barkoduysa pencere kapanır, ürünün sayfası
  açılır. Değilse hata sesi, "Bu barkod kataloğda yok", **Yeniden okut** ve **Listede ara** (pencere kapanır, kod arama
  kutusuna yazılır ve liste aranır: stok kodu eşleşmesi için). Arama 10 saniyede bitmezse ya da pencere arama sürerken
  kapatılırsa sonradan gelen yanıt ürünün sayfasını açmaz.
- **Ürün formu** (yeni ürün ve düzenleme): Barkod alanının yanında "Barkodu kamerayla okut". Okutulan kod Barkod alanına
  yazılır, pencere kapanır, alanın altında "Okutulan {kod} Barkod alanına yazıldı. Kaydetmeden önce denetleyin." Kayıt
  yapılmaz; Kaydet'e kullanıcı basar. Kamera için sayfa yenilenecekse (aşağıda Kameranın güvenlik başlığı) pencere önce
  sorar: "Kamerayı açmak için sayfa bir kez yenilenecek. Yazdıklarınız korunur; fiyatları yeniden yazarsınız", **Yenile
  ve aç** ya da **Vazgeç**. Yenilenince form yazılanlarla geri gelir ve pencere "Kamerayı başlat"ı bekler. Fiyat, liste
  fiyatı ve alış maliyeti cihazda saklanmaz, yeniden yazılır; öbür alanlar sekmenin oturum deposunda en çok 2 dakika durur
  ve okununca silinir. Düzenlemede arada ürünü başkası değiştirdiyse kayıt yine "değişti" der.

Ürünler'in ve ürün formunun penceresinde liste yoktur; yalnız kamera, sonuç ve alt çubuk.

### Bu cihazda kamerayla okut

Pencerenin listesinin sonundaki (Ürün bul'da alt çubuğun üstündeki) "Bu cihazda kamerayla okut" işaretlenince bu
telefonda sayım, mal kabul, stok çıkışı ve depo transferi belgesi ve Ürün bul açılınca kamera kendiliğinden açılır. Tarayıcı sesi ancak
bir dokunuşla açtığı için ses henüz açılmadıysa pencere "Kamerayı başlat" dokunuşunu bekler. Pencere elle kapatılırsa o
ziyarette yeniden açılmaz; sayfaya yeniden gelinince yine açılır. Seçenek bu cihazın tarayıcısında saklanır, hesaba bağlı
değildir: aynı kişinin el terminalinde ve masaüstünde açılmaz. Ürünler'in ve ürün formunun penceresinde bu seçenek yoktur.

### Ekran açık kalır ve boşta kapanma

Kamera açıkken (duraklatılmışken ve ürün aranırken de) ekran kararmaz. Üç dakika okutma ve pencerede dokunuş ya da tuş
olmazsa kamera kapanır ("Bir süredir okutma yok, kamera kapatıldı. Sürdür'e dokunun") ve ekran yeniden kararabilir; Sürdür
kamerayı yeniden açar. Kamerayı başka bir uygulama alırsa ya da telefon araması keserse pencere "Kamera durdu. Yeniden
deneyin" der.

### Çevrimdışı

Okutmalar ve adet değişiklikleri önce telefona yazılır, sırayla gönderilir (sayımın bugünkü kuyruğu). Bağlantı yokken
kamera çalışmayı sürdürür: pencerenin durum satırı "İnternet yok: okutmalar telefonda bekliyor" ya da "{n} okutma
gönderilmeyi bekliyor" der, bekleyen satırlarda "Bekliyor" işareti görünür; bağlantı gelince aynı sırayla gider. Belge
okutmaya açıkken telefonda bir kez açıldıysa okutma sayfası bağlantı yokken de açılır ve yenilenir, kamera da çalışır
([MAGAZA-STOK.md](MAGAZA-STOK.md) §10 › Bağlantı yokken açılış). Kameranın okuyucusu ilk açılışta iner, sonra tarayıcının önbelleğinden gelir.

### Aynı kod, pil ve ısı

- **Aynı kod:** kamera aynı etiketi her karede görür. Etiket görüş alanında kaldıkça **bir kez** sayılır; çekilip 1,5
  saniye (okuyucunun susturma süresi) görünmedikten sonra yeniden gösterilirse yeniden sayılır. Ayrıca kamera onu art
  arda en az üç taranan karede görmemiş olmalı: yavaş telefonda kareler seyrek gelir (bir algılama 400 ms sürerse 800
  ms'de bir), tek bulanık kare 1,5 saniyelik boşluk açar ve karedeki ürünü ikinci kez saydırırdı. Aynı ürünü art arda
  saymak için **+** ya da tuş takımı kullanılır. Ürün bul gibi susturması açık ekranda okuyucunun susturması da üstüne
  uygulanır.
- **Pil ve ısı:** aynı anda tek algılama, saniyede en çok ~10 kare; telefon yavaşsa daha seyrek. Duraklatılmışken ve tuş
  takımı açıkken algılama yapılmaz. Pencere kapanınca, boşta kalınca, sekme ya da uygulama arka plana geçince ve sayfadan
  çıkınca kamera durur (kameranın göstergesi söner); sekmeye dönünce yeniden açılır.

### Kamera açılamazsa ve algılayıcı

- **Açılamazsa** pencerede ekranın dilinde sade cümle: kameraya izin verilmedi (tarayıcının site ayarlarından izin
  verilir ya da okuyucuyla okutulur; iPhone'da adres çubuğunda kilit yoktur, Android Chrome'da kilidin yerinde ayar
  simgesi vardır, cümle ikisine de uyar), cihazda kamera yok, adres güvenli değil (kamera yalnız `https`'te açılır;
  panel https), kamera başka uygulamada açık, tarayıcı desteklemiyor, okuyucu yüklenemedi, kamera durdu; çoğunda
  "Yeniden dene". Okuyucu izin istemi açıkken yüklenemezse sonradan gelen kamera açılmaz (ışık söner), hata ekranda kalır.
  Bağlantı yokken (ya da yeni sürüm yayımlandıktan sonra eski sekmede) kamera penceresinin kendisi inemezse ekran yerinde
  kalır, "Kamera okuyucusu yüklenemedi" uyarısı çıkar; sonraki basışta yeniden denenir.
- **Algılayıcı:** tarayıcının kendi barkod algılayıcısı (Android Chrome, macOS Chrome) varsa o kullanılır. Yoksa (iPhone
  Safari, masaüstü Linux ve Windows Chrome) çoklu doldurucu: `barcode-detector` 3.2.6 paketi (MIT lisanslı; ZXing-C++'ın
  WebAssembly derlemesi `zxing-wasm` 3.1.9 üstünde). Kamera penceresi, listesi, tuş takımı, kameranın kuralları,
  doldurucu ve WebAssembly dosyası (~0,9 MB) yalnız kamera ilk açılınca iner, sonra tarayıcının önbelleğinden gelir:
  mağaza ekranlarının ilk yüküne yalnız düğme, sayfa yenilendiyse pencereyi açan anahtar, cihazın seçeneği ve
  "yüklenemedi" uyarısı girer. WebAssembly **panelin kendi kökeninden** gelir (`public/barkod/zxing_reader-<sürüm>.wasm`;
  CDN yok). Paket güncellenince `node_modules/zxing-wasm/dist/reader/zxing_reader.wasm` yeni sürüm adıyla oraya
  kopyalanır, eskisi silinir (`tests/barkod-kamera.test.ts` dosyanın paketin özetiyle aynı olduğunu denetler).
- **ITF:** yalnız 14 haneli ve sağlama hanesi tutan kod kabul edilir; kısa ya da sağlaması tutmayan ITF okuması (ITF'nin
  bilinen yarım okuması) sessizce atlanır. Koli kodu adede çevrilmez: ambalaj hanesi 0 olan kod aynı ürünün EAN-13'ünü
  bulur (aşağıda Aynı barkodun başka yazımı), başka ambalaj hanesi başka bir üründür.

### Kameranın güvenlik başlığı

- **Güvenlik başlığı:** WebAssembly'nin derlenmesi içerik güvenliği politikasında `script-src 'wasm-unsafe-eval'` ister.
  Bu ek yalnız kamerayı açabilen on bir mağaza sayfasının başlığındadır (`src/lib/csp.ts` › `WASM_YOLLARI`; Ürünler, yeni
  ürün, ürün sayfası, sayım, mal kabul, stok çıkışı ve depo transferi belgesi, bölümler arası taşıma, Ürün bul, Etiketler ve bağlantı yokken açılan okutma sayfası; içe aktarma sayfası kamera açmaz); başka hiçbir
  yönerge değişmez ([DEPLOY.md](DEPLOY.md) › Güvenlik başlıkları). Kamera izni (`camera=(self)`) ve ekranın açık kalması
  (`screen-wake-lock`, başlıkta yasaklanmaz) bütün panelde aynıdır.
  - **İzin adrese bağlıdır, şubeye değil:** başlık derlemede kurulur ve seçili şubeye bakmaz. Bu on bir adres kafe ya da
    "Tümü" seçiliyken de izinli başlığı alır; orada yalnız kapı ("Bu şube kafe…") görünür, okuyucu ve WebAssembly
    yüklenmez. Şubeye göre başlık, politikanın her istekte şube çerezine göre kurulmasını isterdi (bugünkü derleme anı
    kurgusunu değiştirir; gerekmiyor).
  - **İzin belgeye bağlıdır:** başlık belgeyle gelir ve Next'in yumuşak geçişleri belgeyi değiştirmez. Mağaza sayfasında
    açılan belgede izin, oradan yumuşak geçişle gidilen öbür ekranlarda da (başka şube seçilip kafenin ekranlarına
    geçilse de) sekme yenilenene dek sürer. Ek yalnız WebAssembly derlemesine izin verir (`script-src`'de
    `'unsafe-inline'` zaten var); kafenin hiçbir ekranı WebAssembly yüklemez. Tersi yönde, mağaza sayfasına panelin başka
    bir yerinden geçildiyse (ör. Sayımlar listesinden sayıma) belgenin başlığı ilk açılan sayfanınkidir ve izin taşımaz.
    Kamera düğmesi o zaman sayfayı **bir kez yeniler** ("Sayfa yenileniyor, kamera birazdan açılır…"), pencere yeniden
    yüklenen sayfada kendiliğinden açılır ve **"Kamerayı başlat"** dokunuşunu bekler: tarayıcı yenilenen sayfada sesi
    ancak bir dokunuşla açar, dokunuş sesi ve kamerayı birlikte açar. Ürün formunda yenilemeden önce sorulur (yukarıda Tek
    seferlik okutma). Kamera ekranın bir penceresindeyse (Barkodu düzelt) yenilenen sayfada o pencere ve kendi kamerası
    açılır, ekranınki açılmaz (`kameraYeri`). Tarayıcının kendi algılayıcısı olan telefonda (Android Chrome) yenileme olmaz.

### Kameranın kısıtları

- **Kısıtlar:** iPhone'da titreşim yoktur; geri bildirim bip ve penceredeki yazıdır. Sayfa kamera için yenilendiyse ya da
  pencere cihazın seçeneğiyle ses kilitliyken açıldıysa "Kamerayı başlat"a dokunulmadan kamera açılmaz (dokunuş olmadan
  iPhone'da hiçbir okutmada bip çalmazdı). iPhone'da seçenek açıkken sayıma panelin başka bir yerinden gelindiyse sayfa
  bir kez yenilenir, sonra dokunuş beklenir. Android Chrome'da (120 ve sonrası) geri hareketi önce pencereyi kapatır:
  kamera durur, sayım ekranı yerinde kalır; daha eski sürümde sayfayı kapatır (kamera yine durur; sayıma dönünce kamera
  kendiliğinden açılmaz). Kasada kamera yoktur: kasanın yerel ağdaki sayfası `http` olduğu için tarayıcı orada kamerayı
  açmaz. Fener, yakınlaştırma ve ekranın açık kalması cihazın desteğine bağlıdır; desteklemeyen cihazda düğme görünmez,
  boşta kapanma yine çalışır.

### Kamerayla okutmanın elle deneme listesi

Mağaza şubesi seçiliyken, `https` adresinde, etiketli birkaç ürünle (EAN-13, EAN-8, UPC-A, UPC-E, Code 128, ITF-14 koli
kodu). Sonuçlar PR'a yazılır.

**Android Chrome (birinci hedef):**

1. Sayım ekranında kamera düğmesi: izin istenir, arka kamera açılır, "Barkodu çerçevenin içine tutun" yazar. Beklenen:
   bir saniyeden kısa sürede açılır, yenileme olmaz.
2. EAN-13 etiketini çerçeveye tutun. Beklenen: kısa bip, kısa titreşim, ürün listenin başında "adet 1", sayfada satır.
3. Etiketi 3 saniye karede tutun. Beklenen: tek okutma. Çekip 2 saniye sonra yeniden gösterin: ikinci okutma.
4. EAN-8, UPC-A, UPC-E, Code 128 ve ITF-14 etiketlerini sırayla okutun. Beklenen: her biri bir kez sayılır.
5. Satırda + ve −, sayıya dokunup 12 ve Tamam, sonra Geri al. Beklenen: adet 2, 1, 12, satır "Geri alındı"; sayfanın
   sayıları aynı.
6. Raf etiketinin yanındaki ürünü okutun (iki barkod yan yana, biri çerçevenin dışında). Beklenen: yalnız çerçevedeki.
7. Katalogda olmayan bir barkod. Beklenen: uyarı sesi, uzun titreşim, "katalogda yok" cümlesi, satır işaretli.
8. Duraklat, sonra Sürdür (etiket çerçevede). Beklenen: yeniden sayılmaz. Yakınlaştırma düğmesi varsa 2× ve 3×: fener
   açıkken yakınlaştırınca fener sönmez, odak sürer.
9. Kamera açıkken ekran kararmaz; üç dakika dokunmayın. Beklenen: kamera kapanır, "Bir süredir okutma yok…"; Sürdür açar.
10. Pencere açıkken ana ekrana çıkıp dönün. Beklenen: dışarıdayken kameranın göstergesi söner, dönünce yeniden açılır.
11. Kapat'a basın. Beklenen: kamera göstergesi söner, okutma kutusu odakta (DataWedge okutması yine kutuya gelir).
12. Site ayarlarından kamerayı engelleyip düğmeye basın. Beklenen: "Kameraya izin verilmedi…" cümlesi, ekran bozulmaz.
13. Ürün bul'da bir etiket okutun. Beklenen: pencere kendiliğinden kapanır, kart görünür. Bilinmeyen etiket: pencere açık,
    "Yeniden okut". Mal kabul, stok çıkışı ve depo transferinde de düğme var ve okutma sayılır.
14. Pencere açıkken, sonra tuş takımı açıkken geri hareketi. Beklenen: önce tuş takımı kapanır, sonra pencere; kamera
    göstergesi söner, sayım ekranı yerinde kalır (Chrome 120'den eski sürümde önceki sayfa açılabilir; sürümü ve sonucu
    not edin).
15. Sayımda metreyle satılan bir ürünün etiketini okutun. Beklenen: pencerede "… adetle sayılmıyor" uyarısı, pes iki ton
    ve uzun titreşim; satır düşmez.
16. "Bu cihazda kamerayla okut"u işaretleyip sayıma yeniden girin. Beklenen: kamera kendiliğinden açılır (ses kilitliyse
    "Kamerayı başlat").
17. Not edilecekler: kanvastan beslenen yerel algılayıcının hızı ve doğruluğu, 35 mm'lik raf etiketinde 10-25 cm'de
    otomatik odak, yakınlaştırma ve fenerin gerçek kısıtları ve birlikte çalışıp çalışmadığı, ekranın açık kalması.

**iPhone Safari:**

1. Sayım ekranında kamera düğmesi. Beklenen: "Kamera açılıyor…", izin istemi; ilk seferde okuyucu iner (birkaç saniye),
   sonra açılır.
2. EAN-13 etiketi. Beklenen: bip (titreşim yok), ürün listede, satır sayıma düşer.
3. Sayımlar listesinden sayıma girip kamera düğmesine basın. Beklenen: sayfa bir kez yenilenir, pencere kendiliğinden
   açılır ve "Kamerayı başlat" der; dokununca kamera açılır (izin yeniden sorulabilir), okutma sayılır ve bip çalar.
   Düğmeye ikinci basışta yenileme olmaz.
4. Kamera izni bir kez reddedilmişken düğmeye basın. Beklenen: "Kameraya izin verilmedi. Tarayıcının site ayarlarından…";
   izin aA › Web Sitesi Ayarları › Kamera'dan verilir.
5. Uygulamadan çıkıp dönün. Beklenen: kamera durur ve yeniden açılır.
6. Code 128, UPC-E ve ITF-14 etiketi. Beklenen: okunur.
7. Ürünler'den yeni ürün formuna geçip Barkod alanının kamera düğmesine basın. Beklenen: önce soru ("sayfa bir kez
   yenilenecek…"); Yenile ve aç: form ad ve kodlarla geri gelir, fiyat boş, "Kamerayı başlat"; okutulan kod Barkod alanına
   yazılır, kayıt yapılmaz.
8. Kamera açıkken telefonu yan çevirin ve bir arama gelsin. Beklenen: çerçeve okumayı sürdürür; arama kamerayı keserse
   "Kamera durdu. Yeniden deneyin".
9. Not edilecekler: kırpılmış bantta WebAssembly'nin okuma süresi, dokunuştan sonra ses, yenilemeden sonra izin istemi,
   kameranın bildirdiği yetenekler (fener, yakınlaştırma), ekranın açık kalması (ana ekrana eklenmiş uygulamada da).

**Her ikisinde:** parlayan ve kavisli etiket, Google Play hizmetleri olmayan Android telefon, 30 dakika sayımdan sonra
ısınma, 6,7 inçlik ekranda tek elle erişim (adet düğmeleri ve alt çubuk başparmağa yetişir mi).

**Masaüstü Chrome (Windows ya da Linux, web kamerası):**

1. Düğme "Kamerayla okut" yazılı. Basınca web kamerası açılır; etiketi kameraya tutun. Beklenen: okunur (çoklu doldurucu).
2. Tuş takımı klavyeyle: rakamlar, Backspace, Enter (Tamam), Esc (önce tuş takımını kapatır). Esc yeniden: pencere
   kapanır, kameranın ışığı söner. Tuş takımı açıkken USB okuyucuyla okutun. Beklenen: adet değişmez, okutma sayılır.
3. Kamerası olmayan bilgisayarda düğme. Beklenen: "Bu cihazda kamera bulunamadı…".
4. Panel yerel ağda `http://` ile açılmışsa (geliştirme). Beklenen: "Kamera yalnız güvenli (https) adreste açılır".
5. Okuyucu (USB) bugünkü gibi çalışır; kamera penceresi açıkken okutulan kod da listeye düşer.

**Kafe:** Tuzla, Marina ya da "Tümü" seçiliyken hiçbir ekranda kamera düğmesi yok, ekranlar bugünkü gibi. Ürün bul'un,
Ürünler'in ve ürün formunun adresi açılırsa yalnız kapı görünür (başlığında WebAssembly izni vardır; yukarıda Kameranın
güvenlik başlığı).

**Tarayıcı denemesi:** `npm run barkod:kamera` panelin derlenmiş halini sahte bir kamerayla dener (aşağıda Kamerayla
okutmanın tarayıcı denemesi): liste, adet, bağlantı kesikken sıra, bilinmeyen barkod, çerçeve, duraklatma,
yakınlaştırmanın kısıtları, ekranın açık kalması, cihazın seçeneği, Ürün bul, Ürünler, ürün formu ve kafe. Gösteremedikleri:
gerçek kameranın odağı, ışık ve parlama, telefonun kendi algılayıcısı (deneme doldurucuyla koşar), iPhone'un ses ve izin
davranışı, geri hareketi, ısınma ve tek elle kullanım; bunlar yukarıdaki elle deneme listesindedir.

## Okutma nasıl tanınır

Okuyucu karakterleri çok hızlı yazar; insan yazamaz. Kurallar:

- Ardışık karakterler arası ortalama en çok 35 ms ve kod en az 6 karakter olmalı. Ortalamada en uzun tek ara sayılmaz (en
  az üç ara varsa; 6 karakterlik kodda 5 aradan 4'ü sayılır): okuyucunun bir takılması ortalamayı bozmaz.
- Okutmanın sonunu Enter ya da Tab bildirir. Okuyucu son ek göndermiyorsa son karakterden sonra 150 ms sessizlik yeter
  (100 ms ve 50 ms pay; yalnız patlama okuyucu hızındaysa). Sessizlik, sayfanın son karakteri işlediği andan ölçülür:
  Android'de tuş, zaman damgasından 10-30 ms sonra işlenir (giriş gecikmesi). Pay, takılmadan sonra gecikme birkaç ms
  büyüyünce (95 ms takılma, ardından tuşlar 10 ms daha geç işlenir: sayfa 105 ms sessizlik görür) kodun bölünmemesi
  içindir. Bedeli: son eksiz okutma son karakterden 150 ms sonra kesinleşir (Enter son ekiyle hemen).
- İki karakter arası (tuşların zaman damgasıyla) 100 ms'yi geçerse okutma orada biter. Okuyucunun tek takılması (ilk
  karakterden sonra, ortada ya da sonda; el terminalinde 0 ms akışta 85 ms'ye, Bluetooth'ta 10-20 ms akışta 95 ms'ye
  kadar; takılmadan sonra giriş gecikmesi 50 ms'ye yakın büyüse de) kodu bölmez, kutuya düşürmez; ikinci bir takılma
  ortalamaya girer (20 ms akışta 6 karakterlik kodda iki 60 ms takılma eşiği geçer, kod kutuya düşer). 100 ms'den uzun
  takılma kodu ikiye böler (parçalar tanınmayan barkod olur, ürüne bağlanmaz). Bu yüzden son eksiz kurulumda 100 ms'den
  yakın gelen iki okutma tek kod olur: okuyucuda Enter son eki açık tutulur (kurulumda 4. adım).
- Kısıt: giriş gecikmesi takılmayla birlikte 50 ms'den çok büyür ve sayfa iki karakter arasında 150 ms sessizlik görürse
  (ör. 95 ms takılma ve ardından tuşlar 55 ms daha geç işlenir; tuş damgaları arası 100 ms'nin altında kalsa da) okutma
  orada biter. Ortadan bölünen kod iki tanınmayan barkod olur; ilk karakterden sonra bölünürse o karakter kutuya düşer ve
  kalanı okutulur (14 haneli koli kodunun kuyruğu geçerli bir EAN-13 olabilir). Okutmada sonuç ekranda görünür; yanlışsa
  kutu düzeltilir ve kod yeniden okutulur.
- İnsan yazımı (karakter başına 80 ms ve üstü; hızlı daktilo 40-60 ms) okutma sayılmaz, tek uzun ara (100 ms'ye kadar)
  çıkınca da; yazdığı kutuya olduğu gibi düşer.
- Kısıt: okutmadan 100 ms'den (`KOPMA_MS`) kısa önce elle basılan tuş koda karışır. Zaman, insanın bastığı tuşu
  okuyucunun ilk karakterden sonraki takılmasından ayıramaz; ayırmaya çalışmak okuyucunun kendi kodunu bozar (6
  karakterlik kod okutma sayılmaz, 9 ya da 14 haneli kodun ilk hanesi kutuda kalır). Karışan kod sağlamayla reddedilir
  (okunamadı uyarısı) ya da bilinmeyen barkod olur, ürüne bağlanmaz; tuş adet kutusuna yazılmaz, kutu okutmadan önceki
  hâline döner. ZEBRA TC21'de okutma fiziksel tetikle yapılır; tetik basılıyken 100 ms içinde ekrana yazmak pratikte
  olmaz. Olursa kod yeniden okutulur, tuş yeniden basılır.
- Okutma anlaşılınca karakterler kutuya yazılmaz. İlk iki karakter okuyucu olduğu anlaşılmadan kutuya düşebilir; okutma
  kesinleşince kutu okutmadan önceki hâline (değeri ve imleci) döner. Arama kutusuna elle bir şey yazılmışsa o kalır.
  Açılır listede (birim seçimi gibi) ilk karakterlerin değiştirdiği seçim geri alınır; düzenlenebilir alanda kutuya düşen
  karakterler imlecin önünden silinir.
- Hızlı yazılıp okutma çıkmayan karakterler (ör. iki harfi aynı anda basmak) kaybolmaz: geldiklerinde odakta olan kutuya
  geri yazılır, arada başka kutuya geçilmiş olsa da.
- Enter son eki yutulur: form gönderilmez, okutma kutusu çift saymaz. Tab son eki odağı kaydırmaz.
- Shift ile gelen büyük harf sayılır. Kısayollar (Ctrl ya da Cmd ile), basılı tutulan tuşun tekrarı, Backspace ve oklar
  okutma değildir. Android'in ekran klavyesinin olayları karakter taşımaz, sayılmaz.
- Ekran klavyesiyle bir sözcük yazılırken (altı çizili öneri açıkken) okutulursa okutma yine tanınır ve Enter formu
  göndermez; bileşimi bozmamak için karakterler önce kutuya düşer, okutma kesinleşince kutu eski hâline döner.

## Biçim ve sağlama hanesi

Okuyucu yalnız metni gönderir; biçim metinden tanınır:

- 13 haneli sayı EAN-13, 12 haneli UPC-A, 8 haneli EAN-8 ya da UPC-E (0 ya da 1 ile başlar; 12 haneli UPC-A karşılığı
  da verilir). Sağlama hanesi denetlenir; tutmazsa okutma reddedilir: "Barkod okunamadı, yeniden okutun" ve pes iki ton.
  Tek hanedeki her hata ve komşu iki hanenin yer değiştirmesinin çoğu böyle yakalanır.
- Öbür kodlar (Code 128 ve başkaları) olduğu gibi kabul edilir: Code 128'in dış sağlama hanesi yoktur, okuyucu kendi
  içinde denetler. 6 haneli sayı ya da harfli kod bu gruptadır.
- Mağazanın kendi etiketleri Code 128 ile basılmış 8, 12 ya da 13 haneli sayılarsa EAN sanılıp reddedilebilir. O zaman
  okuyucuda "AIM kimliği" açılır: okuyucu kodun önüne simgeyi yazar, panel onu atar ve Code 128 kodunu denetlemeden alır.
  Panelin bastığı etikette bu olmaz: 8, 12 ve 13 haneli kod EAN ya da UPC olarak çizilir, sağlaması tutmayan hiç çizilmez;
  mağaza içi kod da sağlama haneli EAN-13'tür ([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) › Etiket).
- Boş, 80 karakterden uzun ya da yazdırılamayan karakterli metin barkod sayılmaz.

### Aynı barkodun başka yazımı (denk biçimler)

Okuyucu aynı barkodu ayarına göre farklı uzunlukta gönderir: TC21 (DataWedge) baştaki 0'lı EAN-13'ü, yani UPC-A simgesini
varsayılan olarak 12 hane gönderir; koli kodu 14 hane gelir; UPC-E 8 hane gelir ("Convert UPCE0 To UPCA" açıksa 12 haneli
UPC-A olarak). Ürün kataloğa başka uzunlukta yazılmışsa (ör. 13 hane) panel yine bulur. Kural kasanınkiyle aynıdır:

- Yalnız rakamdan oluşan 8, 12, 13 ve 14 haneli kod soldan sıfırla 14 haneye tamamlanınca aynıysa aynı barkoddur:
  `036000291452` (12 haneli UPC-A) = `0036000291452` (13 hane) = `00036000291452` (14 haneli koli kodu). 11 haneli
  `36000291452` aynı barkod sayılmaz.
- UPC-E, 12 haneli UPC-A karşılığıyla ve onun 13 ve 14 hanesiyle aynı barkoddur (iki yönde): `04252614` =
  `042100005264` = `0042100005264`. Okuyucu simgeyi söylemediği için 8 haneli kodun sağlaması hem EAN-8 hem UPC-E olarak
  tutabilir (son hanesi 5–9 olan her UPC-E böyledir, ör. `01234558` = `012345000058`): o zaman iki okunuş birden aranır,
  EAN-8 olarak (`000001234558`, …) ve UPC-E olarak UPC-A karşılığı. Yalnız biri bir üründe varsa o ürün bulunur; ikisi iki
  ayrı üründeyse bulunamadı sayılır (aşağıdaki kural). Kasa bugün UPC-E'yi UPC-A'ya açmaz; panel açar.
- Bulma önce tam eşitliğe bakar (barkod; Ürün bul'da sonra stok kodu); hiçbiri tam tutmazsa aynı barkodun başka yazımına bakar
  ve **yalnız tek ürün** çıkarsa onu bulur. İki ürün aynı barkodun iki yazımını taşıyorsa (eski kayıt) bulunamadı sayılır:
  sayım ve mal kabul okutması ürünsüz ("bilinmeyen barkod") yazılır, yanlış ürüne sayım yazılmaz. Ürünler listesinin ve
  Stok özeti'nin araması ikisini birden listeler; kişi seçer.
- Bu kural sayımda, mal kabul, stok çıkışı ve depo transferi fişinde (telefonun sözlüğü ve sunucu aynı kuralla eşler), dosyadan açılış
  sayımında, Ürün bul'da, Ürünler'in arama kutusunda ve listesinde, Stok özeti'nin aramasında geçerlidir. Stok kodunun
  denk biçimi yoktur; Ürün bul'da ve dosyadan açılış sayımında yalnız sondaki noktası sayılmaz (PERAKENDE-KATALOG.md §9.2).
- Ürün formunda aynı barkodun başka yazımı da çakışmadır (kasanın kuralı: aynı barkod iki ürüne yazılamaz): "Bu barkod bu
  şubede başka bir üründe: Imported UPC Item (0036000291452)". Ürün kendi barkodunu başka yazımına çevirebilir. Okunan kod
  olduğu gibi saklanır (okutma satırında 12 hane 12 hane kalır); katalogdaki barkod değişmez.

## Aynı kod, ses ve titreşim

Aynı kod 1,5 saniye içinde ikinci kez gelirse susturulur (okuyucunun çift okuması, tetiğe iki kez basmak); araya başka kod
girerse aynı kod yeniden sayılır. Sayımda aynı ürünü art arda okutmak bilinçli bir eylemdir: sayım ekranı susturmayı
kapatabilir. Kabul edilen okutmada kısa tiz bip çalar. Okunamayan, bulunamayan ya da katalogda olmayan kodda ve ekranın
yazmadığı okutmada pes iki ton çalar: katalogda olmayan barkod sayımda ve fişte yine yazılır, ses ekrana bakılsın diyedir.
Destekleyen telefonda kısa titreşim de olur. Ürünü sunucuda arayan ekranlarda (Ürün bul, Ürünler'in araması, Barkodu düzelt,
bölümler arası taşıma) ses yanıt gelince çalar. Ses
ve titreşim ekranda kapatılabilir. Sesler panelin öbür sesleri gibi çalar (ilk dokunuştan sonra; uyarı saatleri bu
seslere uygulanmaz, okutma kullanıcının kendi eylemidir).

## Okutma kutusu

Ekrandaki "Barkod okut" kutusu iki iş görür:

- DataWedge'in dize biçimi (varsayılan): kod odaktaki kutuya tek seferde girer, tuş olayı yoktur. Kutu bu metni yazmadan
  okutma sayar; ardından gelen Enter ya da Tab yutulur.
- Elle giriş: kod kutuya yazılıp Enter'a basılırsa okutma sayılır. EAN ve UPC'nin sağlaması yine denetlenir.
- Kutuda elle yarım yazılmış bir kod varken okutulursa okutma ona eklenmez: yazılan kutuda kalır, okutma bir kez sayılır.
  Klavye açıkken (elle yazma) tek seferde gelen metin yalnız 8, 12 ya da 13 haneli sayıysa okutma sayılır; ekran
  klavyesinin sözcük önerisi okutma değildir.

Kutu el terminalinde ekran klavyesini açmaz (okutmada klavye ekranı kapatmasın); yanındaki klavye düğmesi elle yazmak
için klavyeyi açar, yeniden basınca kapatır. Kutu 48 px, düğme 44 px; erişilebilir adı ve metinleri şubenin dilinde (Türkçe
ya da İngilizce).

### Kutunun odağı

Kutu odakta tutulur; odak kaçınca kutuya döner:

- Boş bir yere ya da bir düğmeye dokununca; düğmenin işi yine olur (başka bir yazı kutusu ve açık pencere hariç). Ekran
  klavyesi açıkken boş yere dokunmak klavyeyi de kapatır.
- Adet düzeltilip kaydedilince, Vazgeç'e basılınca ve onay kutusu işaretlenince. Adet geçersizse odak adet kutusunda kalır.
- Pencere kapanınca; pencere sunucuyu bekleyip kapandıysa ve onu açan düğme artık yoksa da.
- Bölümler arası taşımada Nereden değişince ve taşıma bitince; açılan seçici kapanmaz, klavyeyle seçen kişi seçicide kalır.

Asistanda, panel aramasında ve telefon menüsünde dokunulan yer odağı kutuya döndürmez: oraya yazılan, belgeye okutma olarak
yazılmaz. Klavyeyle gezinen kullanıcı kutuya hapsolmaz: Tab kutudan klavye düğmesine ve sonraki düğmelere geçer, Shift+Tab
geri döner; Tab ile varılan düğmeden odak geri alınmaz. Klavyeyle basılan düğme kaybolunca (Daha fazla) kişi sayfadaki yerini
yitirmez.

### Başka bir kutu odaktayken okutma

Dize biçiminde okutma kutusu dışında bir kutu odaktaysa (ör. sayımda adet kutusuna dokunulduysa):

- Sayı kutusunda (adet, miktar: türü `number` ya da ekran klavyesi kipi `numeric`, `decimal`) tek seferde gelen en az 6
  karakterlik her metin, sayısal ya da harfli (6, 9 ya da 14 haneli kod, Code 128 etiketi), o kutuya yazılmaz: okutma
  sayılır, ardından gelen Enter formu göndermez, Tab odağı kaydırmaz. Adet kutusuna pano önerisiyle ya da sesle bu
  uzunlukta metin gelmesinin meşru bir durumu yok; adet kutusuna barkod yazılıp kaydedilmez.
- Öbür yazı kutularında (arama, not) yalnız EAN ve UPC (8, 12 ya da 13 haneli sayı) okutma sayılır, aynı biçimde.
- Metinden sonra gelen ilk Enter ya da Tab, 300 ms içindeyse son ektir. Yakınlık iki saatle ölçülür: tuşun kendi zamanı
  ile metnin zamanı arasındaki fark (hangisi önce olursa olsun; yavaş el terminali metni geç işleyince Enter'ın zamanı
  metninkinden önce kalabilir) ya da ikisinin sayfada işlendiği anlar arasındaki fark. Arada başka bir tuş gelirse
  (elle yazılan harf) Enter son ek sayılmaz, elle giriştir.
- Telefon, e-posta, adres, parola, tarih ve saat kutuları (türü `tel`, `email`, `url`, `password`, `date`, `time`; ekran
  klavyesi kipi `tel`, `email`, `url`; otomatik doldurma `tel`, `email`, `one-time-code`, `cc-…`) ve `data-barkod-yok`
  işaretli kutular bu kuralın dışındadır: tek seferde gelen sayı kutuya yazılır. Android'de ekran klavyesinin pano önerisi
  ve sesle yazma da metni tek seferde yazar; bu kutulara yapıştırılan telefon, fatura ya da belge numarası okutma sayılmaz.
  Sayım ve mal kabul ekranları (KP-48, KP-49) fatura no, belge no ve telefon gibi alanlara `data-barkod-yok` koyar. Kısıt:
  işaretsiz bir yazı kutusuna 8, 12 ya da 13 haneli bir sayı, işaretsiz bir sayı kutusuna en az 6 karakterlik bir metin pano
  önerisiyle ya da sesle yazılamaz (okutma ya da "okunamadı" olur); elle tuşlayarak yazılır. Klavye gibi okuyucunun tuşla
  gelen okutması işaretli kutularda da tanınır.
- Kısıt (yalnız dize biçiminde): 8, 12, 13 hane dışındaki sayısal kod ve harfli kod düz yazı kutusunda (arama, not) dize
  biçiminde kutuya yazılır ve Enter formu gönderir: ekran klavyesinin sözcük önerisinden ayırt edilemez. Tuş olayı kipinde
  ("Send characters as events") her kod her kutuda okutma olarak tanınır; bu yüzden o ayar açık tutulur (kurulumda 5. adım).
  Sayım ve mal kabul ekranları (KP-48, KP-49) miktar alanını sayı kutusu yapar ve üst sınırla doğrular.

**Okunamayan okutma sessiz kalmaz** (mağaza sayımı, mal kabul, stok çıkışı; Ürün bul'la aynı kural): ham kod katalogdaki bir
barkodun aynısıysa sayılır; değilse uyarı sesi çalar ve nedeni yazılır (`okunamadiMetni`), belgeye bir şey yazılmaz.

## ZEBRA TC21 DataWedge kurulumu

TC21'de DataWedge uygulamasında Chrome için bir profil açılır:

1. Profil: yeni profil (ör. "Asil panel"), "Associated apps" › uygulama com.android.chrome, etkinlik yıldız (bütün etkinlikler).
2. Barcode input: açık. Çözücüler (Decoders): EAN-13, EAN-8, UPC-A, UPC-E0, Code 128 açık; gerekmeyenler kapalı.
   UPC-E0'ın ayarlarında "Report check digit" açık ve "Preamble" › "Preamble Sys Char" seçilir: kod 8 hane gelir, panel
   sağlamasını denetler. Bu ayarların varsayılanı Zebra belgesinde yazmıyor; açıkça seçilir. Böyle olmazsa UPC-E 6 ya da
   7 hane gelir, tanınmayan kod sayılır ve sağlaması denetlenmeden kabul edilir. (Başka yol: "Convert UPCE0 To UPCA" açık;
   kod 12 haneli UPC-A olarak gelir ve denetlenir.)
3. Keystroke output: açık.
4. Keystroke output › Basic Data Formatting: "Enable" açık, "Send data" açık, "Send ENTER key" açık.
5. Keystroke output › "Send characters as events": açık (önerilen). Karakterler tuş olayı olarak gelir; sayfada odak nerede
   olursa olsun okuyucu katmanı okutmayı tanır. "Inter character delay" 0 ms (varsayılan) kalır. Karakter düşerse 10 ms,
   yetmezse en çok 20 ms yapılır: gecikme uzadıkça okuyucunun takılmalarına pay azalır, ortalama 35 ms'yi geçerse okutma
   insan yazımı sayılır ve kod kutuya düşer.
6. "Send characters as events" kapalıysa (dize biçimi) kod yalnız odaktaki kutuya gider: ekranın okutma kutusu odakta
   olmalıdır (kutu odağı kendisi tutar).
7. İsteğe bağlı: Code 128 ile basılmış sayısal mağaza etiketleri için Barcode input › Scan params › "Code ID type":
   "Code ID Type Aim" (AIM kimliği; okuyucu kodun önüne üç karakterlik simge kimliği yazar).

USB ve Bluetooth okuyucu (masaüstü ya da kasa bilgisayarı) Enter son ekiyle kurulur; Bluetooth okuyucu yavaşsa önce
okuyucunun hızı yükseltilir. Eşik panelde tek sabittir, kurulumda denenir.

## Elle deneme listesi

TC21 üzerinde Chrome'da, mağaza şubesi seçiliyken okuyucuyu kullanan ekranda (ilk ekran KP-48 ile gelir):

1. Arama kutusuna elle birkaç harf yazın: harfler kutuya düşer, okutma sayılmaz.
2. Kutu odaktayken bir EAN-13 etiketi okutun: kod kutuya düşmez, yazdığınız harfler yerinde kalır, okutma sayılır, kısa
   bip çalar.
3. Odak hiçbir kutuda değilken okutun: okutma sayılır.
4. Aynı etiketi hemen yeniden okutun: susturulur (bip yok). Başka bir etiket, sonra ilki: ikisi de sayılır.
5. Sağlaması bozuk bir etiket (ya da elle yazılmış yanlış 13 hane + Enter) okutun: "Barkod okunamadı" uyarısı ve pes iki ton.
6. DataWedge'de "Send characters as events"i kapatın, okutma kutusu odaktayken okutun: okutma bir kez sayılır, kutu boş
   kalır. Klavye düğmesiyle kodu elle yazıp Enter'a basın: okutma sayılır.
7. Dize biçimindeyken adet kutusuna dokunup bir EAN-13, sonra harfli bir etiket (Code 128) okutun: adet değişmez, form
   kaydolmaz, ikisi de okutma sayılır.
8. Okutma kutusuna elle birkaç hane yazın, sonra bir etiket okutun: yazdığınız kalır, okutma bir kez sayılır.
9. Arama kutusunda ekran klavyesiyle bir sözcük yazarken (öneri altı çizili) okutun: okutma sayılır, kod kutuda kalmaz,
   arama gönderilmez. Kod kutuda kalıyorsa sonucu not edin (bu durum yalnız masaüstü Chromium'da denendi).
10. Bilgisayarda USB okuyucuyla, okutma kutusundayken Tab'a basın: odak klavye düğmesine, sonra sonraki düğmeye geçer;
    Enter o düğmeyi çalıştırır.
11. Dize biçimindeyken bir telefon ya da fatura no kutusuna Gboard'un pano önerisinden 12 haneli bir numara yapıştırın:
    numara kutuya yazılır, uyarı çıkmaz. Aynı kutudayken bir etiket okutun ("Send characters as events" açık): okutma
    sayılır, kod kutuya düşmez.
12. Dize biçimindeyken arama kutusuna, ekran yüklenirken ya da yavaşken, peş peşe birkaç etiket okutun: form hiç
    gönderilmez, her okutma bir kez sayılır. Gönderilen ya da iki kez sayılan okutma olursa sonucu not edin.
13. Kafe şubesi (Tuzla ya da Marina) ve "Tümü" seçiliyken aynı ekranlarda hiçbir şey değişmez; okuyucu yüklenmez.

## Okuyucu katmanı (teknik)

Saf çekirdek `src/lib/barkod/` altında, DOM'a ve Next'e bağlı değil; `tests/barkod-okuyucu.test.ts` doğrudan çalıştırır:

- `algilayici.ts`: `OkutmaAlgilayici` durum makinesi. `tus(girdi)` her keydown için karar verir (`yut`, `sira`, `okutma`
  `{kod, ilkSira, sonek}`, `geriYaz`), `sessizlik(zaman)` son eksiz okutmayı bitirir, `sessizlikZamani` zamanlayıcının
  anıdır. Sabitler: `ARALIK_UST_MS = 35` (ortalama), `EN_AZ_UZUNLUK = 6`, `KOPMA_MS = 100` (dizi kopar),
  `SESSIZLIK_MS = 100` ve `SESSIZLIK_PAYI_MS = 50` (son eksiz bitiş, işlenme saatinde ikisinin toplamı),
  `YUTMA_EN_AZ = 3` (yutma bu kadar hızlı karakterden sonra başlar),
  `YUTMA_ARALIK_UST_MS = 70` (yutarken daha uzun ara gelirse yutulanlar geri yazılır), `GEC_SONEK_MS = 300` (son eksiz okutmadan sonra gelen
  Enter/Tab yutulur). Uzunluk dizinin tamamına bakar; okutmanın ortalaması `okutmaOrtalamasi(zamanlar)`: `KOPMA_MS`'yi
  geçmeyen en uzun tek ara dışarıda, en az iki ara kalacak biçimde (yutma saf ortalamaya bakar). Kod dizinin bütün
  karakterleridir (dizinin başındaki yavaş karakter ayrılmaz). İki saat: tuşun `zaman`ı (`KeyboardEvent.timeStamp`) ara,
  ortalama ve kopma için; `islenme`si (`performance.now()`, verilmezse `zaman`) sessizlik için: `sessizlikZamani` son
  karakterin işlenmesi + `SESSIZLIK_MS` + `SESSIZLIK_PAYI_MS`, `sessizlik(islenme)` işlenme farkına bakar (pay: işlenme
  aralığı damga aralığından giriş gecikmesinin değişimi kadar uzun olabilir; kopma damgada `KOPMA_MS`), geç son ekin
  süresi damga saatinde
  (son karakterin damgası + geçen süre). `geriYaz` ile birlikte `geriYazSira` (ilk yutulan karakterin sırası: çağıran o karakterin
  anlığındaki kutuya yazar). `isComposing`'li ama gerçek tuş kodlu (229 değil) tuş sayılır, yutulmaz.
  `tekSeferdeMetinMi(inputType, data, { siki })` dize biçimini tanır (`siki`: yalnız 8, 12, 13 haneli sayı);
  `metinSonekiMi(sonMetin, simdi)` dize okutmasının son ekini: iki taraf da `OlayAni` `{zaman, islenme}` (olayın
  `timeStamp`'i ve işlendiği anın `performance.now()`'ı); damgalar arası mutlak fark ya da işlenme farkı `GEC_SONEK_MS`
  içindeyse son ek. Çağıran metni arada gelen her başka tuşta unutur. `barkodDisiKutu({tur, kip, tamamlama, isaretli})`:
  dize biçiminin öbür kutularda okutma sayılmayacağı kutu (tel, email, url, password, tarih ve saat türleri; tel, email,
  url kipleri; tel*, email, one-time-code, cc-* belirteçleri; `data-barkod-yok`). `sayiKutusu(nitelik)`: `number` türü ya
  da `numeric`, `decimal` kipi. `kutudaMetinOkutmasi(inputType, data, nitelik)`: okutma kutusu dışındaki kutuda dize
  okutması mı (`barkodDisiKutu` hiç; sayı kutusu `siki` olmadan, öbürü `siki`).
- `bicim.ts`: `barkodCoz(ham)` → `{tamam, kod, bicim, upcA?}` ya da `{tamam: false, neden: "saglama" | "gecersiz"}`;
  denk biçimlerin kuralını (`barkodDenkleri`, `gtinDenkleri`, `denkBul`, `upcEKarsiligi`, `upcEDaralt`) `src/lib/gs1.ts`'ten
  yeniden verir: sunucunun ürün bulması ve telefonun sayım sözlüğü okuyucu katmanını içe aktaramaz (tests/barkod-kapsam), tek
  kopya orada; tests/barkod-denkleri.test.ts kasanın `barkodDenkleri`'sinin kopyasıyla karşılaştırır, veritabanında
  tests/barkod-denkleri-db.test.ts (`BARKOD_DENK_TEST_DATABASE_URL`: Ürün bul, Ürünler, tekillik, sayım, mal kabul, dosyadan
  sayım, iki ürün çakışınca bulunamadı, başka şube, kafe);
  `gs1SaglamaHanesi`, `upcEGenislet` (tek kopyası okuyucu katmanının dışında, `src/lib/gs1.ts`: perakende kataloğu da
  oradan alır, okuyucu modüllerini içe aktarmaz); AIM kimliği (`]C0`, `]E0`, `]E4`). `BARKOD_EN_UZUN = 80`.
- `okutma.ts`: `OkutmaIsleyici.isle(ham, kaynak, zaman)` → okundu / okunamadi / susturuldu; `TEKRAR_SUSTURMA_MS = 1500`
  son kabulden sayılır; `tekrarSustur` kapatılabilir, `unut()` hafızayı siler.
- `etkin.ts`: `okuyucuEtkin(sube)` ve `okuyucuKapsamdaEtkin(kapsam, subeler)`; `OKUYUCU_OZELLIKLERI`.
- `odak.ts`: `odakGeriAlinsinMi(hedef, sonGiris, yazidan)`: okutma kutusu odağı yalnız boşluktan (`bos`; son girdi klavyeyse
  yalnız odağı yitiren bir yazı kutusuysa, `yazidan`), işaretçiyle dokunulan sayfa zemininden (`zemin`) ve düğmeden (`dugme`; onay kutusu ve açılır başlık da) geri alır; kendi klavye düğmesi, pencere
  içi, başka kutu ve klavyeyle geçiş hariç. `odakIstenince`: ekran isteyince (`odakAni`); `odakAcilista`: kutu açılınca.
- `metin.ts`: iki dilli metin tablosu `BARKOD_METINLERI` (`tr`, `en`; düz cümleler), ad ya da sayı alan cümleler
  `BARKOD_KALIPLARI`'nda (`kameraSonuc`, `kameraBilinmeyenSayim`, `kameraBilinmeyenFis`, `kameraArsivFis`, …);
  `barkodMetinleri(dil)` ikisini birlikte verir; `okunamadiMetni`, `kameraHataMetni`.
- `kamera.ts` (KP-47b): `KAMERA_BICIMLERI` (ITF dahil); `algilayiciSec(yerelBicimler)` (yerel algılayıcı EAN-13'ü
  tanıyorsa `yerel`, yoksa `dolgu`), `yerelBicimleri`; `kameraYolu({ algilayici, belgedeWasmIzni, yenilendi })` →
  `yerel` / `dolgu` / `yenile` (izinsiz belgede bir kez yenile, sonra döngü yok); `kameraHami(bicim, metin)` (`]E0`
  EAN/UPC, `]C0` Code 128; `itf` yalnız 14 hane ve sağlaması tutarsa öneksiz, yoksa `null`); `KameraSusturma.gor(kodlar,
  zaman)` (görüş alanında bir kez; `KAMERA_SUSTURMA_MS` = `TEKRAR_SUSTURMA_MS` görünmezse ve `KAMERA_KACIS_KARE` kare
  kaçırılınca yeniden); `sonrakiBekleme(sureMs)` (başlangıçlar arası en az `KAMERA_ARALIK_MS` = 100, yavaşsa süre kadar,
  en çok 500 ms); `kareOlcusu` (doldurucuya uzun kenarı 960 px, yerel algılayıcıya `KAMERA_YEREL_UZUN_KENAR` = 1280 px);
  okuma bandı: `KAMERA_BANT` (kamera kutusunun 0,86 × 0,36'sı; CSS de aynı sayıları kullanır), `KAMERA_BANT_PAYI` (0,12),
  `bantKirpimi({ kutu, video, bant, pay })` (`object-fit: cover` kutudaki bandın video pikselindeki dikdörtgeni,
  sınırlanmış; ölçü yoksa `null`), `bantSecimi(bulunanlar, kirpim)` (kırpımın ortasına en yakın kod); `yakinlikAdimlari`
  (`[1, 2, 3]`'ün kameranın izin verdiği kısmı; ikiden azsa düğme yok), `izKisitlari({ odak, fener, yakinlik })` (tek
  `advanced` kümesi: sonraki `applyConstraints` öncekinin yerine geçtiği için hep birlikte); `KAMERA_BOSTA_MS` (180 000),
  `KAMERA_PARLAMA_MS` (250); `kameraOnKosulu`, `kameraHatasi(DOMException adı)` → `izin`, `yok`, `guvensiz`, `mesgul`,
  `desteklenmiyor`, `acilmadi` (`yuklenemedi`: doldurucu; `durdu`: iz kendiliğinden bitti); `KameraSonucu`
  (`okundu`, `okunamadi`, `susturuldu`, `reddedildi`, `uyari`, ya da `bekliyor` ve sözü). Kaynak `kamera`
  (`OkutmaKaynagi`).
- `kamera-anahtar.ts`: mağaza ekranlarının ilk yüküne giren sabitler: `KAMERA_YENILE_ANAHTARI` (sessionStorage),
  `KAMERA_TERCIH_ANAHTARI` (`laf:barkod-kamera:tercih`, localStorage), `KAMERA_ARAMA_EN_UZUN_MS` (10 000); yenileme
  işaretinin değeri `kameraYeri(yol, pencere?)` ve pencereyi okuyan `kameraYeriOku`.
- `yanit.ts`: ekranın okutmaya yanıtı `OkutmaYaniti` (`kabul` ad ve ayrıntıyla, `uyari` yazıldı ama dikkat, `ret`
  yazılmadı ya da bulunamadı, isteğe bağlı `eylemler`); `OkutDonusu` (yanıt, ret cümlesi, `null` ya da hiç) ve
  `yanitCoz` (cümle → `ret`, `null`/hiç → `kabul`): eski ekranlar değişmeden çalışır. El terminalinin yolu dönüşe bakmaz.
- `okutma-listesi.ts`: kamera listesinin saf kuralları. `okutmaTurlari(olaylar)` art arda aynı anahtarlı (ürün ya da barkod
  + bölüm) olayları bir satırda toplar (reddedilen olay ne böler ne sayılır; satırın anahtarı en eski üyesinin kimliği,
  satır büyürken değişmez); `adetPlani(tur, hedef, enCok)` hedef adede geri almalar (en yeniden başlayarak, her biri
  hedefinin tam eksisi) ve bir artı olay; `satiraYerlestir` eski satıra eklenen olayı o satırda gösterir (yalnız görünüm);
  `adetTusu` tuş takımının değeri. Sözleşme `tests/barkod-okutma-listesi.test.ts`'te sunucunun kurallarının bir modeliyle
  2 000 rastgele planda denenir.
- `kamera-taslak.ts`: ürün formunun yenileme taslağı (`KAMERA_TASLAK_ANAHTARI`, `kameraTaslagiYaz`, `kameraTaslagiOku`;
  aynı yol, 2 dakika, tutarlar yazılmaz ve okunmaz).

React katmanı `src/components/barkod/` altında (istemci):

- `use-barkod-okuyucu.ts`: `useBarkodOkuyucu({ etkin, onOkut, onHata?, tekrarSustur?, pencere?, ses?, titresim? })`. Pencerede,
  yakalama aşamasında keydown dinler; `etkin` false iken dinleyici kurmaz. Yutulan olayda `preventDefault` ve
  `stopImmediatePropagation`. Her karakterden önce odaktaki kutunun değeri ve seçimi saklanır; okutmada dizinin ilk
  karakterinin anlığına dönülür. Sessizlik zamanlayıcısı `sessizlikZamani`na (işlenme saati) kurulur. Pencerede yakalama
  aşamasında `beforeinput` da dinlenir: okutma kutusu (`data-barkod-kutusu`) dışındaki kutuya tek seferde gelen ve
  `kutudaMetinOkutmasi`nın okutma saydığı metin (sayı kutusunda en az 6 karakter, öbüründe 8, 12, 13 haneli sayı) iptal
  edilir (edilemezse `input`'ta anlığa dönülür), okutma sayılır (`kaynak: "metin"`), ardından `metinSonekiMi` ile
  tanınan Enter/Tab yutulur; `barkodDisiKutu` kutuları ve `data-barkod-yok` atası olan kutular hariç.
- `kutu-deger.ts`: anlık üç türlü (`yazi`, `liste`, `duzenlenebilir`). React'in denetimli kutularında değer prototipin
  yerleşik ayarlayıcısıyla yazılır, ardından `input` (listede `change` da) olayı gönderilir; geri yazma `setRangeText`
  ile. Düzenlenebilir alanda geri alma `Selection.modify` + `execCommand("delete")`, geri yazma `execCommand("insertText")`
  (yalnız alan hâlâ odaktaysa).
- `okutma-kutusu.tsx`: `<OkutmaKutusu dil onOkut onHata? tekrarSustur? ses? titresim? klavyesiz? odakta? autoFocus? pencerede? kameraYeri? ad? />`.
  `beforeinput` `insertText` (iptal edilemezse `input`'ta geri alınır; kutudaki elle metin ve seçim kalır), Enter ile elle
  giriş, `inputmode="none"`; klavye kipinde `siki`. Sayfanın içerik alanında (`main`) odak bir yerden kaçınca
  (`focusout`) ve parmak kalkınca, ayrıca pencere, panel araması, telefon menüsü ya da asistan kapanıp odağı geri verince (`PENCERE_KAPANDI`,
  ui/pencere-kapandi.tsx) `odakGeriAlinsinMi` (son girdi `pointerdown` mı `keydown` mı, kutu açılmadan da sayfada yakalama
  aşamasında izlenir; pencereyi dokunarak açanın pencere açıkken gelen tuşları klavyeyle gezinme sayılmaz).
- `kamera-dugmesi.tsx` (KP-47b): kamera düğmesi (`data-kamera-dugmesi`, 48 px; okutma kutusunun içinde ya da tek başına:
  Ürünler araması, ürün formu). Kamera penceresini `React.lazy` ile yalnız düğmeye basılınca yükler (parça inmezse
  "yüklenemedi" ve sonraki basışta yeniden dener); `kamera-okutma`'yı dinamik içe aktarabilen tek dosya. Sesi dokunuşta
  açar (`sesiHazirla`). Tek başınayken kendi `OkutmaIsleyici`'si ve `kameraSonucunuBildir` ile çalışır (`onOkut`,
  `onHata`, `tekrarSustur`, `ses`, `titresim`, `ad`); kutunun içindeyken kutunun işleyicisini (`onKod`) kullanır.
  `gorunum` (sürekli ya da tek seferlik, liste ve adetler ekrandan), `otomatik` (cihazın seçeneği açıksa sayfa açılınca
  ziyarette bir kez açar; ses kilitliyse `dokunusla`), `yenileme` (`{ onay, once }`: yenilemeden önce sor, taslağı
  sakla), `yer` (düğme bir pencerenin içinde: pencerenin adı). `KAMERA_YENILE_ANAHTARI` bu sayfanın yolu ve bu düğmenin
  yeriyse açılışta pencereyi açar (seçenekten önce gelir); aynı sayfanın başka yeriyse seçenek de açmaz.
- `kamera-tercihi.ts`: "Bu cihazda kamerayla okut" seçeneğinin okunup yazılması (`kameraTercihi`, `kameraTercihiniYaz`;
  localStorage, hata verirse kapalı). İlk yüke girer, küçük kalır.
- `kamera-okutma.tsx` (KP-47b): kamera penceresi (`<dialog>`, varsayılan dışa aktarım). Algılayıcıyı seçer (yerel
  `BarcodeDetector` ya da `import("barcode-detector/ponyfill")` + `prepareZXingModule` `locateFile` →
  `/barkod/zxing_reader-${ZXING_WASM_VERSION}.wasm`, `fireImmediately`); belgenin ilk yolu
  (`performance.getEntriesByType("navigation")`) `wasmYoluMu` değilse `sessionStorage`'a yolu (`kameraYeri`) yazıp `location.reload()`
  (`yenileme.onay` ise önce `onay` durumu: "Yenile ve aç" / "Vazgeç"). `getUserMedia({ audio: false, video: { facingMode:
  { ideal: "environment" }, 1280 × 720 } })`; odak, fener ve yakınlık tek kısıt kümesinde (`izKisitlari`), akış yeniden
  açılınca yeniden uygulanır, kamera reddederse düğmesi kalkar. Döngü `setTimeout` ile, `mesgul` bayrağıyla tek
  algılama; her karede videonun ve bandın (`data-kamera-bant`) kutusu ölçülür, `bantKirpimi`'nin dikdörtgeni tek tuvale
  çizilir (yerelde `detect(tuval)`, doldurucuda `ImageData`); bant henüz çizilmediyse (pencere canlıya geçmedi)
  algılama beklenir, bandın ölçüsü alınamazsa bütün kare. Bulunanlardan `kameraHami`, `bantSecimi`, sonra
  `KameraSusturma.gor([ortadaki], zaman, bantta görülen hepsi)` (bantta duran sayılmış kod susturulmuş kalır) ve
  `onKod(ham)`; pencere sonucu (okundu / uyarı / okunamadı, ekranın eylemleri) gösterir. Döngü bekletmesi (`bekleme`
  ref'i): Duraklat, tuş takımı, ekranın araması (`bekliyor`, en çok `KAMERA_ARAMA_EN_UZUN_MS`), tek seferlikte ret;
  bekletme sürerken biten algılamanın karesi susturmaya girmeden atılır. "Yeniden okut" yalnız reddedilen kodu
  susturmadan çıkarır (`unut(kod)`); Sürdür susturmaya dokunmaz. Ekranın araması sürerken pencere kapanırsa
  `bekliyor.vazgec()`: `onOkut`un `AbortSignal`'i iptal edilir (süre dolunca da), Ürünler geç gelen yanıtla ürünü
  açmaz. Durumlar (`data-durum`): `hazirlaniyor`, `aciliyor`, `canli`,
  `bekletildi`, `araniyor`, `bosta`, `duraklatildi` (sekme gizli), `dokunus`, `onay`, `yenileniyor`, `hata`.
  `useWakeLock` (`src/components/panel/live/wake-lock.ts`) canlı, bekletilmiş ve ararken; `KAMERA_BOSTA_MS` okutma ve
  dokunuş olmazsa akış bırakılır (`bosta`, Sürdür açar). Kameranın izi kendiliğinden biterse (`ended`) `durdu`. `visibilitychange`'te akış durur
  ve yeniden açılır; etki temizlenince izler `stop()`. Görünüm ve geri çağrılar ref'ten okunur, algılama etkisinin
  bağımlılıkları yalnız `[deneme, dokunusBekleniyor]`: yeni liste kamerayı yeniden başlatmaz. Next'in `<Activity>`'si
  önceki sayfayı gizli saklarken etkiler temizlenir ama DOM kalır: pencere yerleşim etkisinin temizliğinde `close()`
  edilir, ardından `onKapat`. `onCancel` (Esc, geri hareketi) önce tuş takımını kapatır. Tarayıcının kendi kapattığı
  pencerede (`close` olayı) kamera durur; olay geldiğinde pencere yeniden açıksa (React'in geliştirmedeki çift
  çalıştırması) yok sayılır.
- `kamera-listesi.tsx` (`memo`) ve `kamera-tuslari.tsx`: pencerenin listesi (etkin satır, artı, eksi, adet, Geri al) ve
  tuş takımı; yalnız `kamera-okutma.tsx` içe aktarır (kamera parçasıyla birlikte iner). Tuş takımının klavyesi
  `klavyeTusu`'ndan geçer (okutma-listesi.ts): iki rakam arası `ARALIK_UST_MS` ya da daha kısaysa dizi okuyucunundur,
  tuş takımı dizinin başındaki hâline döner, kalan tuşlar yazılmaz. Satırın adedi ekrana
  `gorunum.onAdet(anahtar, hedef)` ile verilir; ekran `adetPlani`'yla olaylara çevirir.
- Denemeler için işaretler: `data-kamera-penceresi`, `data-durum`, `data-algilayici`, `data-hata`, `data-kamera-son`
  (`okundu` | `uyari` | `okunamadi`), `data-kamera-kod`, `data-kamera-baslat`, `data-kamera-bant`, `data-kamera-kapat`,
  `data-kamera-duraklat`, `data-kamera-fener`, `data-kamera-yakinlik` (değeri o anki adım), `data-kamera-satiri` ve
  `data-adet`, `data-kamera-azalt`, `data-kamera-artir`, `data-kamera-adet`, `data-kamera-geri-al`,
  `data-kamera-tuslari`, `data-tus`, `data-kamera-tercih`, `data-kamera-eylem`, `data-kamera-yenile`.
- `okutma-kutusu.tsx`'in `kamera` seçeneği: kutunun yanında `KameraDugmesi` (`etiketli`), kameranın kodunu kutunun
  işleyicisine (`isle(ham, "kamera", performance.now())`: elle girişle aynı `OkutmaIsleyici`) verir; `kameraGorunumu`
  ve `kameraOtomatik` düğmeye geçer. Ekranlar `kamera={okuyucu}` verir; sayım ekranı sürekli görünümü listeyle, Ürün bul
  tek seferliği verir.
- `geri-bildirim.ts`: sesler `src/components/panel/live/sounds.ts`'in `okut` ve `okut_hata` türleriyle (panelde bütün
  sesler oradan; `tests/ses-cikisi.test.ts`), titreşim `navigator.vibrate`. `sonucuBildir` (el terminali, okuyucu, elle)
  de `kameraSonucunuBildir` (kamera) da önce ekranı çağırır, yanıtına göre çalar (`kabul` başarı; `uyari` ve `ret` hata;
  yanıtsız ekranda okunan kod başarı). Söz dönerse el terminalinin sesi söz bitince çalar; kamera `bekliyor` verir, onun
  sesi de söz bitince (reddedilirse ya da geç kalırsa `kameraAramaHatasi`).

Okuyucuyu kullanacak sayfa `tests/barkod-kapsam.test.ts` › `IZIN_LISTESI`'ne eklenir ve kancayı
`etkin: okuyucuKapsamdaEtkin(kapsam, subeler)` ile açar. Kafenin hiçbir dosyası okuyucu modülünü içe aktarmaz. Okutma
kutusunu `kamera` ile çizen ya da `KameraDugmesi`'ni kullanan ekranı yükleyen sayfanın yolu `src/lib/csp.ts` ›
`WASM_YOLLARI`'na eklenir: aynı test sayfaların içe aktarmalarından kamerayı açabilen yolları çıkarır ve listeyle
karşılaştırır. `barcode-detector` ve kamera penceresi yalnız dinamik içe aktarılır (pencereyi yalnız
`kamera-dugmesi.tsx`); liste ve tuş takımını yalnız kamera penceresi içe aktarır.

### Tarayıcı denemesi (teknik)

Playwright'ın `keyboard.type`'ı okuyucunun yerine geçmez: her tuşta sayfanın yanıtını bekler, yüklü makinede iki
tuşun arası 100 ms'yi geçer ve kod bölünür. Gerçek okuyucunun damgası sayfayı beklemez: `scripts/okuyucu-tuslari.ts`.

`npm run barkod:tarayici` (`scripts/barkod-tarayici.ts`): kanca ve kutu esbuild ile geçici bir HTML düzeneğine derlenir
(uygulamaya rota eklenmez), Playwright'ın Chromium'unda CDP `Input.dispatchKeyEvent` (5 ms, 0 ms, 3 ms son eksiz, 50 ms,
90–120 ms insan) ve `Input.insertText` (DataWedge dize biçimi, önünde keyCode 229) ile denenir; ikinci tur Android
Chrome öykünmesi (dokunmatik, 360 px, İngilizce). React'in denetimli kutusu, denetimsiz kutu ve çok satırlı alanın
ortasında geri dönüş, form gönderilmemesi, susturma, `etkin` false, kutunun ölçüleri (`.next` derlemesi varsa panelin
CSS'iyle) denetlenir. İnceleme bulgularının adımları: Tab ile kutudan çıkış ve fareyle / dokunarak düğme, yarım metinli
kutuda dize okutması (klavye kapalı ve açık), adet ve arama kutusunda dize okutması (`Input.insertText` + Enter / Tab),
harfli tek seferlik metin, açılır liste ve düzenlenebilir alanda okutma, yuvarlamadan sonra kutu değiştirme, okutmadan
60 ms önce adet kutusuna elle basılan hane (kısıt: koda karışır, 'diğer' ya da okunamadı; adet "1" kalır) ve IME
bileşimi (`Input.imeSetComposition`) sürerken okutma. Doğrulama bulgularının adımları: ilk karakterden sonra takılma (75
ms + 10 ms akış, 45 ms + 0 ms akış; EAN-13 ve harfli kod), Enter'ın donanım zamanı metinden 10, 30 ve 400 ms önce (CDP
`timestamp`), okutmanın işleyicisi sayfayı 400 ms tutarken Enter, okutma kutusunda yarım metin varken geride Enter, dize
okutmasından sonra elle harf ve Enter, `type="tel"` ve `data-barkod-yok` kutusuna tek seferde sayı ve işaretli kutuda
tuşla okutma. Önek ayırmanın kaldırılmasının adımları: adet "1" odaktayken ilk karakterden sonra 45/0 ve 75/10 ms
takılmayla 6 karakterlik kod (sayısal ve harfli), 9 ve 14 haneli sayısal kod, ilk hanesi 0 olan EAN-13 ve harfli Code
128 (kod tam, adet "1" kalır, form gönderilmez). Dördüncü turun adımları planlı damgalarla (`zamanli`: CDP `timestamp`
planlanan an, gönderim o andan `gecikme` ms sonra; keydown'da ölçülen gecikme de denetlenir): sabit 20 ve 30 ms giriş
gecikmesiyle ilk ya da orta karakterden sonra 75/10 ve 85/0 ms takılma (6, 13 ve 14 karakter), 20 ms akışta ilk ya da orta
karakterden sonra tek 60, 75, 95 ms takılma, hızlı daktilo (40 ms, tek 95 ms ara: okutma değil), dize biçiminde adet
kutusuna (`type="number"`) 965432, 196385074, 14006381333931 ve AB-123 + Enter (masaüstü; Android'de AB-123) ve düz arama
kutusunun kısıtı (965432 kutuya yazılır). Beşinci turun adımları takılmadan sonra büyüyen giriş gecikmesiyle (`zamanli`'nin
gecikmesi tuşun sırasına göre işlev: takılmaya kadar 20 ms, sonra 28 ya da 30 ms): 75, 90, 95 ms takılma, 10 ms akış,
6, 8, 13 ve 14 karakter, ilk, orta ya da sondan bir önceki karakterden sonra + Enter (72 adım); 95/20 ms takılma, Tab'lı
ve son eksiz (16 adım); keydown'da ölçülen gecikmenin büyüdüğü de denetlenir. Toplam 200 adım (giriş gecikmeli 18 ve
sayı kutusu 5 adımı dördüncü turdan önceki kodda, büyüyen gecikmenin 40 adımı paysız kodda düşer).
`aralikla()` ile gerçek bekleme CDP'nin gidiş dönüşüyle uzar: 90 ms bekleme gerçekte 105 ms olabilir ve diziyi `KOPMA_MS`'de
böler (bilinen kısıt); o yoldaki takılma adımları 75 ms bekler, planlı damgalı adımlar 95 ms'ye kadar gider. `npm test`'te değildir: Playwright panelin bağımlılığı değil (CI'da Chromium yok) ve deneme gerçek
zamanlı tuş aralıklarıyla koşar. Okuyucuya dokunan PR'da yerelde koşulur ve sonucu PR'a yazılır.

### Kamerayla okutmanın tarayıcı denemesi (teknik)

`npm run barkod:kamera` (`scripts/barkod-kamera-e2e.ts`): panelin derlenmiş hali, politika **uygulanan** kipte
(`CSP_ENFORCE=1 npx next build`, boş veritabanında önce `DATABASE_URL=… npx tsx scripts/predeploy.ts`), kendi portunda
(3927) açılır; Playwright'ın Chromium'unda (yoksa kurulu Google Chrome; `E2E_CHROME` ile başka bir tarayıcı,
`playwright` ya da `playwright-core` `NODE_PATH`'ten) `getUserMedia` sayfanın çizdiği EAN-13 görüntüsünü (tuval +
`captureStream`; EAN-13 çizimi betikte) döndürür. Kodlar karenin ortasına (okuma bandının içi) ya da üst ve alt kenarına
(bandın dışı) çizilir. Tarayıcının kendi algılayıcısı (macOS Chrome) sayfadan kaldırılır (`E2E_YEREL=1` bırakır):
doldurucu ve panelden sunulan WebAssembly gerçekten çalışır. Başsız tarayıcı sesi dokunuşsuz açtığından ses kilidi
gereken denemede sayfanın ses bağlamı dokunuşa dek "suspended" gösterilir (telefondaki gibi). Sahte kamera ayrıca
titreşimi, ekran kilidini (`navigator.wakeLock`) ve istenirse kameranın yeteneklerini (fener, yakınlaştırma, sürekli
odak; `applyConstraints`'e giden kümeler) kaydeder.

Adımlar: sayım sayfasının başlığı (yalnız `'wasm-unsafe-eval'` eki), ilk yükte WebAssembly ve okuyucu kodu yok; arka
kamera isteği; WebAssembly panelin kökeninden (`application/wasm`); okutma sayıma düşer (satır ve veritabanı) ve
titreşir; kod karede 3 sn: bir kez; çekip yeniden: ikinci; başka kod; sayımın reddettiği (metreyle satılan) ürün
pencerede uyarı, hata titreşimi, satır yok; ihlal yok; Esc ve Kapat kapatır, izler durur, odak kutuya döner; sekme
gizlenince durur, dönünce açılır; pencere açıkken sayfadan çıkınca akış durur, açık modal kalmaz, geri dönünce kamera
açılmaz; Sayımlar'dan yumuşak geçişte bir kez yenileme, pencerenin kendiliğinden açılıp "Kamerayı başlat" dokunuşunu
beklemesi; ağ kesikken pencerenin parçası inmezse sayım ekranı yerinde kalır ("yüklenemedi"), WebAssembly inmezse izin
istemi açıkken gelen kamera akışı bırakılır ve hata ekranda kalır; Ürün bul'da bulunan ürünle pencere kendiliğinden
kapanır, kart görünür alanda; 320 ve 768 px dokunmatik, 1280 px masaüstünde taşma yok ve düğmeler 44 px; Tuzla'da düğme,
okutma kutusu, WebAssembly ve okuyucu kodu yok, Ürün bul adresinin başlığında WebAssembly izni var (adrese bağlı) ama
yalnız kapı görünür.

Telefonla okutmanın adımları: pencerenin listesinde ürün adıyla ve adet 1; artı iki kez (3; veritabanında üç olay), eksi
(2; bir geri alma), tuş takımında 12 (10'luk tek yeni olay) ve 0 (satır üstü çizili, toplam 0); bağlantı kesikken artı
üç kez (bekleyen sayısı, "Offline", satırda bekliyor; bağlantı gelince veritabanında toplam doğru); katalogda olmayan
barkod (`data-kamera-son="uyari"`, İngilizce cümle, `[120, 80, 120]` titreşimi, 40 değil; satır işaretli; Undo);
arşivdeki ürün sayımda düz okutma; bandın dışındaki kod 3 sn'de okunmaz, ortadaki okunur, ikisi birlikteyken yalnız
ortadaki; Duraklat'ta yeni kod okunmaz, Sürdür'de okunur, karedeki kod Sürdür'de yeniden sayılmaz; bütün bunlar boyunca
kamera akışı tek; yeteneksiz kamerada fener ve yakınlaştırma yok, yetenekli kamerada 1× → 2× → 3× → 1× ve her kısıt
kümesinde fener, yakınlık ve odak birlikte; ekran kilidi canlıyken istenir, kapanınca ve boşta (`__kameraBostaMs`)
bırakılır, Sürdür yeniden açar; "Bu cihazda kamerayla okut" işaretlenip sayfa yüklenince pencere kendiliğinden açılır
(ses açıksa kamera başlar, ses kilitliyse dokunuş bekler ve kamerayı istemez), kapatılınca o ziyarette açılmaz, işaret
kalkınca açılmaz; Ürün bul'da bilinmeyen kod pencereyi açık tutar (cümle, hata titreşimi, "Scan again", personelde "Ürün
ekle" yok); Ürünler'de (müdür) bilinen kod ürünün sayfasını açar, bilinmeyende "Search the list" kodu arama kutusuna
yazıp listeyi arar; ürün formunda kod Barkod alanına yazılır, kayıt yapılmaz, yumuşak geçişle gelinen formda önce soru,
"Reload and start" sonrası ad geri gelir, fiyat boş, pencere dokunuş bekler; Tuzla'da (müdür; personeli Ürünler'den ana
ekranına götürür) Ürünler, yeni ürün ve ürün sayfası adreslerinin başlığında izin var, yalnız kapı görünür, kamera
düğmesi ve kod yok; bantta iki etiket yer değiştirse de her biri bir kez sayılır; Ürünler'de aranan ürün geç gelirse ya da
pencere kapatılırsa sayfa değişmez; depo transferinde (İç depolar) başlıkta izin, kamerayla ve okuyucuyla okutma transfere
yazılır, katalogda olmayan kod belgenin cümlesiyle uyarır.
21 Aralık 2026: 164 denetim geçti (macOS'ta Google Chrome 159, yerel algılayıcı kaldırılmış).
