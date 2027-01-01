# Panel asistanı

Ekran: **yöneticide ve şubesi olan müdürde** (müdür 21 Aralık 2026'dan; kendi şubesine kilitli, aşağıda Müdürün asistanı).
Masaüstünde her panel sayfasının sağ altında küçük yuvarlak düğme (parıltı simgesi,
"Panel asistanı"); tıklayınca sağ altta 400 × 560'lık bir pencere açılır. **Telefon ve tablette** (lg altı) yüzen düğme
yoktur: asistan **alt menünün ortasındaki "Asistan" sekmesinden** açılır, alt menünün üstünde biten sade bir tam ekran
sayfadır (aşağıda Telefonda). Panelin verisine (AsilPOS'un gün sonları ve günlük satışları dahil) bakarak soruları
yanıtlar ve panelin nasıl kullanılacağını gösterir. **Söyleyince yapar, riskli işte iki kez sorar:** her iş bir **kartla** yapılır. Geri alınabilen küçük iş (Tükendi, hatırlatıcı,
vade…) söyleyince hemen yapılır, kartında **Geri al** durur; fiyat, ödeme, kasa, vardiya gibi işler **Onayla**'ya, sonra
**Kesin yap**'a basmadan değişmez (aşağıda Kaç kez sorar). Silme, toplu fiyat değişikliği, şifre isteyen ve kart açılmayan
işleri yapmaz; ilgili ekranın bağlantısını ve kısa, numaralı adımları verir (aşağıda Yapmadığı işler). Birbirine
bağlı 2–8 küçük işi tek **plan kartında** da hazırlayabilir; plan ya bütünüyle yapılır ya hiç (aşağıda Çok adımlı plan).

Örnek sorular (pencere boşken açık ekrana özel 3–4 tanesi çip olarak durur; aşağıda Sayfa bağlamı):

- "Dünkü gün sonu nasıldı?", "Dün kasa tuttu mu?" → AsilPOS'un gün sonu: Z, ödeme türleri, kasa farkı, ikram, Pavo,
  dün ve geçen haftayla kıyas
- "Dün en çok ne sattı?", "Bu hafta kaç San Sebastian sattık?" → AsilPOS'un gün gün ürün satışı
- "Bugün kim çalışıyor?" → vardiya
- "Ne bitmek üzere?", "Süt kaç gün yeter?" → Marina'nın tahmini stoğu, kritik malzemeler, kaç gün yeteceği
- "AsilPOS bağlantısı çalışıyor mu?", "Ne tükendi?", "Bekleyen ne var?", "Bugün ne yapmam lazım?"
- "Bu ay nasıl gidiyor?" → ayın cirosu, gideri, kârı, ay sonu tahmini (Ay sonu tahmini kartıyla aynı: temkinli / orta /
  iyimser kâr, zarar etmemek için kalan günlerde günde en az)
- "En çok kime borcumuz var?" → tedarikçilerin kalan borcu, büyükten küçüğe
- "Hangi ürünler hammaddeye bağlanmayı bekliyor?" → Paraşüt'ten gelip bağlanmamış ürünler ve **Ürün → hammadde
  bağlantıları** ekranına bağlantı (`/panel/parasut#urun-baglantilari`)
- "Süt zammı kârı nasıl etkiledi?" → zam etkisi, etkilenen ürünler, önerilen fiyatlar
- "Kasa farkı nasıl hesaplanır?", "Yedek nasıl alınır?" → panelin belgelerinden kısa açıklama ve ekran bağlantısı

## Nasıl kullanılır

- Soruyu yazıp **Enter** (yeni satır için **Shift+Enter**). Yanıt yazılırken akar; araç çalışırken altta durum satırı
  görünür ("Tedarikçi özeti hazırlanıyor…"). **Durdur** yanıtı keser.
- **Yeni sohbet** ekranı temizler ve yeni bir sohbet açar; önceki sohbet **Geçmiş**'te kalır (aşağıda Sohbet geçmişi).
  Etkin sohbet sekmede durur; başka cihaza geçmez.
- **Yanıtın biçimi:** başlık, madde ve numaralı liste, **tablo** (sağa hizalı sayı sütunu; tablo kendi kabında yatay
  kayar, telefonda sayfa yana kaymaz). Düz yazıda tutar ve yüzde **orta kalınlıkta** ve satır sonunda bölünmez
  ("12.450,50 ₺", "%12,5"; renk yok, yazının rengini alır); tabloda vurgu yoktur (sağa hizalı rakam yeter, sütunlar tek
  tip). Tarih, saat ve adet vurgulanmaz.
- **Kopyala** (her yanıtın altında): yanıtın düz metni panoya (bağlantının yalnız etiketi, işaretsiz; madde "• ",
  tablo satırı "a | b"). **Yeniden sor** (son yanıtın altında; hata, kesinti ve "Süre doldu"da da): son soru yeniden
  gider; önceki soru ve yanıtı konuşmadan çıkar (aynı soru geçmişte iki kez gitmez), yeni bir soru sayılır. Derin
  analizle sorulduysa yine derin gider (bugün 2 hak yoksa olağan). Yanıtında onay kartı olan soruda Yeniden sor yoktur:
  kart ekrandan sessizce kalkmasın, aynı iş için ikinci kart hazırlanmasın.
- **Masaüstünde ⌘J / Ctrl+J** asistanı açar ve kapatır (sayfanın neresinde olursanız olun).
- Yanıttaki panel bağlantıları aynı sekmede açılır (telefonda pencere kapanır, sayfa görünsün); dış bağlantı yalnız
  izin listesindeki sitelere (laffogato.net, Paraşüt, Claude), https ve yeni sekmede. Başka her adres (javascript:,
  http:, panelin dışına çıkan yol, listede olmayan site) bağlantısız yazı kalır (yalnız etiketi); yanıtta HTML
  çizilmez. Neden liste: araç sonuçlarında dışarıdan gelen metin var (Paraşüt kalem adları, AsilPOS adları); onlarla
  yapılan istem enjeksiyonu panel verisini taşıyan bir bağlantı ürettirse bile tıklanamaz.
- **Esc** pencereyi kapatır (masaüstünde odak sayfadayken de). Masaüstünde pencere modal değildir: sayfa kullanılabilir.
  Telefonda sayfa modal değildir (alt menü kullanılabilir, aşağıda Telefonda). Ekran okuyucu yanıt bitince ilk
  cümlesini okur. Baskıda görünmez.
- **Telefonda** sayfa görünür alana oturur: ekran klavyesi açıkken yazı kutusu
  klavyenin hemen üstünde kalır, son mesaj görünür kalır. Üstte ve yanlarda güvenli alan (çentik) boş bırakılır; alttaki
  pay alt menünün içindedir. Karaoke "süre doldu" şeridi varken sayfa şeridin altından başlar (başlık ve Kapat
  örtülmez). Dar ekranda "Yeni sohbet" yalnız simgedir. Onay kartında satırların etiketi üstte, değeri altta durur ve
  yazılar bir boy büyüktür.
- Düğmenin yeri (yalnız masaüstü): köşede; yapılmamış hatırlatma kartı ya da kaydetme çubuğu açıkken onların üstünde.

## Sayfa bağlamı

- Asistan **açık olan ekranı bilir**: her soruda tarayıcı ekranın yolunu (`/panel/kasa`) ve adreste seçiliyse ayı
  (`?ay=2026-11`) ya da günü (`?gun=2026-11-24`) gönderir; sorgunun geri kalanı, çapa ve sayfanın içeriği gitmez.
  Sunucu bundan tek kısa satır yazar ("Yöneticinin açık ekranı: Kasa raporu (/panel/kasa); ekranda seçili ay: Kasım
  2026") ve onu sistem isteminin **değişken** bloğuna (tarih ve şubenin yanına, önbellek işaretinden sonra) ekler: sabit
  istem ve araç tanımları bayt bayt aynı kalır, önbellekten okunur. Ekranın adı menüden gelir; yol yalnız panelin
  biçimindeyse (küçük harf, rakam, tire) kabul edilir, bozuksa satır yazılmaz (soru yine gider). "Bu ne demek?",
  "buradaki farkı açıkla" gibi sorular bu ekranı kastedebilir; soruda başka dönem ya da şube geçiyorsa o geçerlidir.
- **Ekranın şubesi** (26 Kasım 2026): tarayıcı soruyla birlikte açık ekranın çizildiği şubeyi de gönderir (kenar
  çubuğundaki seçicinin bu sekmedeki değeri; "Tümü" ya da şube). Araçlar, işlem kartlarının planı ve değişken bağlamın
  şube satırı ("Açık ekranın şubesi: Marina.") bununla çalışır. Önceden sunucu şubeyi istek anındaki **çerezden**
  okuyordu: çerez sekmeler arasında ortak olduğu için başka sekmede seçici Tuzla'ya geçince Marina'yı gösteren
  sekmedeki asistan Tuzla'yı okuyordu. Şube gelmezse, tanınmıyorsa ya da kapalı bir şubeyse çerezdeki seçim geçerlidir
  (`screenBranch`, `src/lib/assistant/page-context.ts`). Seçim yalnız okumayı süzer, yetki vermez (asistan yalnız
  yöneticinin).
- **"Bugün" iş günüdür** (26 Kasım 2026): gün kasa raporu gibi **05:00'te** döner (`businessDate`). Gece 02:00'de
  "bugün" dünün iş günüdür, "dün" ondan önceki gün; değişken bağlam o saatlerde bunu ayrı bir satırla söyler ("Saat
  05:00'ten önce: takvimde 27 Kasım, ama "bugün" iş günüdür (26 Kasım)…"). Kartların günü (ödeme, gider, kasadan
  çıkan, zayi, Tükendi…) iş günüdür; "ileri tarih olamaz" sınırı takvim günüdür (gece yarısından sonra takvim
  tarihiyle yazılan ödeme reddedilmez). Okuma araçları zaten iş günüyle okuyordu (gün sonu, vardiya, Bugün).
- **Önbellek notu:** değişken blok (tarih, şube, ekran satırı) mesajlardan önce gelir. Araçlar ve sabit istem ekran
  değişse de önbellekten okunur; ama yönetici ekran ya da `?ay` / `?gun` değiştirip aynı sohbette sorarsa sohbetin
  önceki turları (en çok 20 mesaj) önbellekten okunamaz, yeniden yazılır (girdi fiyatının 1,25 katı). Kısa bir sohbette
  bu birkaç bin token, yani 0,01 $'ın altındadır; aynı ekranda sorulan ardışık sorular önceki turları önbellekten okur.
  Ekran satırı bilerek sistemin değişken bloğunda (soru metnine eklenmez): soruların ve geçmişin metni yöneticinin
  yazdığı gibi kalır.
- **Ekrana özel öneriler:** asistan boşken açık ekrana göre 3–4 çip (en uzun eşleşen yol; alt sayfa ana ekranınkini
  alır, eşleşmeyen ekranda genel liste). Örnekler: Paraşüt'te "Bağlanmayı bekleyen ürünleri özetle", Kasa'da "Bugünkü
  kasa farkını açıkla", Vardiya'da "Bu hafta kimin vardiyası eksik?", Ödemeler'de "Geciken ödemeler neler?". Liste
  `src/lib/assistant/page-context.ts` › `PAGE_SUGGESTIONS` (her kayıt menüdeki gerçek bir ekran; testli). Çipler yalnız
  okuma sorusudur; işlem (onay kartı) öneren çip yoktur.

## Takip önerileri

- Bilgi veren her yanıtın altında, modelin önerdiği **2–3 kısa takip sorusu** çip olarak durur ("Geçen haftayla
  kıyaslar mısın?"); dokununca soru olarak gider. **Ek API çağrısı yoktur:** model aynı yanıtın sonuna etiketli bir
  blok yazar (`<takip>` … `</takip>`, sistem isteminde tarif edilir); tarayıcı bloğu yanıttan ayırır. Akarken blok ve
  yarım gelen etiket görünmez; bitince metin bloksuz saklanır ve sonraki sorunun geçmişine de bloksuz gider.
- Güvenlik: bloğun içi veridir. Her satır düz yazıya indirilir (etiket, markdown işareti, görünmeyen ve yön değiştiren
  karakterler atılır), bağlantı ya da adres taşıyan satır düşer, en çok 3 soru, her biri en çok 80 karakter; ekranda
  React yazısı olarak çizilir (HTML yok). İş yaptıran satır da düşer ("Latte fiyatını 1 ₺ yap", "ödendi olarak
  işaretler misin?"; emir ve rica biçimi): öneri yalnız soru ya da bakma isteğidir, araç verisine gömülü bir istem
  enjeksiyonu tek dokunuşluk bir işlem isteği üretemez. Hafızaya yazdıran satır da düşer ("Hatırla: …", "Remember: …"): asistanın
  yazdığı söz tek dokunuşla sizin tercihiniz olamaz. İngilizcede fiille aynı yazılan ad ve soru geçer ("Write-off
  totals?", "Do the figures include VAT?"); emin olunmayan satır düşer. Bir öneri yalnız soru olarak gönderilir: işlem gerekirse yine
  onay kartı çıkar.
- Onay kartı açılan, bilgi sorulan (eksik bilgi), hata ya da retle biten yanıtta ve selamlaşmada öneri yazılmaz.
  Öneriler yalnız son yanıtın altında görünür. Dosya: `src/lib/assistant/followups.ts`, çipler `followup-chips.tsx`.

## Telefonda

- **Alt menü:** yöneticinin alt menüsü asistan açıkken **Bugün · Kasa · Asistan · Ödemeler · Tümü** olur (asistan
  kapalıysa, `ASISTAN_KAPALI=1`, ve personelde değişmez). Beş öğe kalır: altıncı öğe 360 px'te hücreyi 60 px'e indirir,
  "Genel bakış" yazısı kesilir. Çubuktan çıkan **Genel bakış**: öğelerin içinde her ekranda tek dokunuşluk ikinci yolu
  olan yalnız odur (üst çubuktaki L'Af karosu ana sayfaya, Genel bakış'a gider; çekmecede de durur; giriş de orada
  açılır). Bugün, Kasa ve Ödemeler'in (gecikmiş rozeti) başka tek dokunuşluk yolu yok. Genel bakış'tayken (girişten
  sonraki ilk ekran) alt menüde hiçbir öğe etkin görünmez; çekmecedeki öteki ekranlarda "Tümü" etkin görünür. Asistan ortada, sade: aynı
  hücre, parıltı simgesi marka renginde; yükseltilmiş daire, gölge yok (AkmanOS alt menüsünün diliyle).
- **Açıkken:** alt menü görünür kalır, "Asistan" sekmesi etkin görünür (hap); sayfa üst çubuğu örter ve alt menünün
  hemen üstünde biter. Sekmeye yeniden dokununca kapanır; başka bir öğeye dokununca asistan kapanır ve o ekran açılır
  ("Tümü" çekmeceyi açar). Yanıttaki bir panel bağlantısı da sayfayı kapatıp ekranı açar. Arkadaki sayfa ve üst çubuk
  bu sırada etkisizdir; "İçeriğe geç" bağlantısı ve yapılmamış hatırlatmanın köşe kartı gizlenir (sayfanın altında
  kalırlardı): odak ve ekran okuyucu yalnız asistanla alt menü arasında gezer. Bir öneri ya da takip çipine dokununca
  odak konuşmaya geçer (boşa düşmez). Konuşma sekme kapanmadıkça
  kalır: yeniden açınca kaldığı yerden sürer.
- **Klavye:** yazı kutusuna dokununca ekran klavyesi açılır, alt menü gizlenir, sayfa klavyenin hemen üstünde biter;
  klavye kapanınca alt menü geri gelir. Açılışta yazı kutusuna değil başlığa odaklanılır (klavye kendiliğinden açılmaz).
  Klavye açıkken Derin analiz satırı gizlenir (yazıya yer kalsın); anahtar açıksa görünür kalır.
- **Göz yormasın:** sayfa zemininde, kenarlık ve gölge yok; başlık tek satır ("Panel asistanı", Yeni sohbet, Kapat).
  Boş sohbet baştan görünür: iki cümlelik karşılama ve ekrana özel öneriler (uzun tanıtım masaüstünde).
  Mesaj balonu yok: soru hafif zeminli düz bir blok, yanıt altında düz metin. Yazılar 16 px, satır aralığı geniş
  (1,75), turlar arası boşluk bol; başlık, madde ve tablo yanıtın içinde ayrışır, tablo yatay kayar. Koyu temada yanıt
  saf beyaz değil, bir ton kısık (`ink-soft`): siyah zeminde parlama yapmaz; kalın yazı, başlık, bağlantı, tutar ve
  yüzde de aynı tonda (yalnız kalınlıkları ayırır). Alttaki
  ipucu satırı telefonda yalnız uyarı varken (son 10 soru, soru çok uzun) görünür. Onay kartı tek sütun, çizgisi bir
  ton açık, dış etki rozetleri gri; renk yalnız uyarıda ve sonuçta.
- Dokunulan her şey (sekme, Gönder, Durdur, Kapat, Yeni sohbet, çipler, kartın Onayla / Vazgeç'i) en az 44 px; yazı
  kutusu 16 px (iPhone odakta yakınlaştırmaz).

Yanıtlar panelin verisinden gelir ama yanlış olabilir: önemli bir rakamı (ödeme) ekranda kontrol edin. Asistan vergi
rakamı üretmez: vergi tutarı sorulursa Vergi ekranına (tahmin, [VERGI.md](VERGI.md)) yönlendirir; kesin tutar ve beyan
için muhasebeci.

## İşlemler (onay kartı)

Ayrıntılı katalog ve kurallar: [ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md).

### Kaç kez sorar

- **Söyleyince yapar:** Tükendi ve satışa açma, hatırlatıcı ekleme ve erteleme, sabit giderden hatırlatıcı, reçete önerisi, fatura ve
  faturasız alım vadesi, hammaddenin bilgisi ve tahmini işareti, nakit tahminini plana katıp çıkarma, bugünün kontrol
  maddesini "tamam" işaretleme, kendi hatırlatıcınızı kurma, panelde görünen şubeyi değiştirme. Kart "Yapıldı" der ve **Geri al** 1 saat durur.
- **Bir kez sorar (Onayla):** hatırlatıcıyı düzenleme ve kapatma, hammaddeyi pasif yapma, fiyat önerisini reddetme, zayi ve ikram, faturasız
  alımın faturasını bekleme, kasa raporunun e-postasını yeniden gönderme, yeni ürün ve hammadde açma, faturayı kontrol edildi sayma, kasadan
  alımı faturadan ayrı tutma, zam uyarısını kapatma, Paraşüt satırını "hammadde değil" sayma, fatura fotoğrafını okutma, ay notu, kritik
  stok eşiği, "Alım yok (0)" (kapanmış ayda iki kez), Tutarlılık bulgusu, kontrol listesini düzenleme, karaoke sayacını başlatma ve
  bitirme, kişisel hatırlatıcıyı tamamlama ve erteleme, site satışlarını yenileme (kapanmış ayda iki kez). Zayi ve ikram da kapanmış aya yazılıyorsa iki kez sorulur, kart ayın kapalı
  olduğunu yazar.
- **Küçük işi de bir kez sorduğu hâller** (kart nedenini yazar):
  - adı son iletinizde açıkça geçmiyorsa, birden çok kayda uyuyorsa ya da yanında başka bir ürün, hammadde, boy ya da "hepsi" geçiyorsa;
  - kartın günü, tutarı ya da metni iletinizde yoksa (asistanın varsaydığı gün sorulmadan yazılmaz);
  - iletiniz düz ve açık bir komut değilse: soru, olumsuz, başka bir zaman ("yarın kapat") ya da asistanın tanımadığı herhangi bir söz
    ("burada latte bitti", "latte bitti galiba", "latte ve americano bitti"). Anlamadığında yapmaz, sorar;
  - bir şube söylediniz ama iş bütün şubelerde geçerliyse, ya da kaydın şubesi panelde seçili olan ya da söylediğiniz şube değilse
    (hammadde, nakit planı ve tedarikçi hesabı gibi şubesi olmayan kayıtta panelde hangi şubenin seçili olduğu fark etmez);
  - bu sohbette fatura, kasa ya da fiş gibi dışarıdan gelen metin okunduysa (yeni sohbette söylerseniz beklemeden yapılır);
  - işi asistan önerdiyse ya da onun önerdiği cümleye bastıysanız;
  - vadeyi "haftaya" ya da "bir ay sonraya" aldırıyorsanız (bugünden mi, vadeden mi belli değil; "22 Ocak yap" ya da "bir hafta ertele"
    sorulmaz), "öbür hafta" ya da "sonraki ay" diyorsanız (hangisi olduğu belli değil), hem yeni gün hem süre söylüyorsanız ("cumaya bir
    hafta ertele"), tedarikçinin hem ödenmemiş faturası hem faturasız alımı varken hangisi olduğunu söylemiyorsanız, aynı kaydı az önce aynı süreyle ertelediyseniz, "her ay" ya da "cumaları" gibi bir tekrar söylediyseniz ya da reçetede malzemenin biriminden başka bir birim söylediyseniz;
  - kart geri alınamıyorsa, ürünü siz kapatmadıysanız, dolu bir not değişecekse, aynı gün aynı adla hatırlatıcı varsa, hatırlatıcının
    türü adıyla uyuşmuyorsa ya da gün geçmişse;
  - kontrol maddesine ölçüm, not ya da sorun yazılıyorsa, yanıtı değişiyorsa; kendi hatırlatıcınızın saati iki türlü okunuyorsa ("8'de")
    ya da hatırlatma başkasınaysa ("Ali'ye hatırlat").
- **İki kez sorar (Onayla, sonra Kesin yap):** para, fiyat, borç, kasa, stok miktarı, personel, vardiya, ayar, faturanın şubesi, karaoke uzatma ve toplu iş.
  İkinci soru işin adını ve tutarını söyler; Kesin yap başka yerdedir ve ilk iki saniye kapalıdır. İki dakika içinde basılmazsa baştan
  sorulur. Birden çok adımlı planda adımlardan biri iki kez soruluyorsa ya da kapanmış aya yazıyorsa plan da iki kez
  sorulur.
- Kendiliğinden yapılan iş yalnız siz o an yazınca yapılır: eski sohbeti açmak, sayfayı yenilemek ya da İçgörüler'deki öneriyi açmak
  hiçbir işi başlatmaz. Sohbette "evet, onaylıyorum" yazmak düğmenin yerine geçmez.
- **Geri al** başkasının sonradan yaptığını ezmez: kayıt arada değiştiyse yazmaz, nedenini söyler. Ürünü bu arada sitede elle
  değiştirdiyseniz de geri almaz.
- Bağlantı kesilip sonuç gelmezse kart "Sonucu belirsiz" der ve işi yinelemez; **Sonucu denetle** ne olduğunu okur.

### Yapabildiği işler

| İş | Örnek |
|---|---|
| Ürünü Tükendi yapmak ya da yeniden satışa açmak (siteye bağlı ürün; AsilPOS'a yansır) | "Ice Latte bitti, tükendi yap" |
| Paraşüt'teki bir ürünü hammaddeye bağlamak (tek ürün, çarpanıyla) | "LAKTOZSUZ SÜT 1 LT'yi Süt Laktozsuz'a 1000 çarpanla bağla" |
| Ödeme hatırlatıcısı eklemek; bir hatırlatıcının bu dönemini ödendi işaretlemek | "Her ayın 5'inde kira hatırlatıcısı ekle", "Kira ödendi" |
| Var olan hatırlatıcıyı düzenlemek (başlık, tür, tutar, gün, tekrar, açıklama), bu dönemini bir hafta ya da bir ay ertelemek, kapatmak | "Aidat hatırlatıcısı 2.400 ₺ oldu", "Kirayı bir hafta ertele" |
| Sabit gider için ödeme hatırlatıcısı açmak (tutarı ve tekrarı giderden) | "İnternet gideri için ayın 12'sine hatırlatıcı aç" |
| Sabit gider açmak, bu aydan ya da ileri bir aydan itibaren değiştirmek, bitirmek; tek seferlik yatırım yazmak ya da düzeltmek | "İnternet Ocak'tan itibaren 1.450 ₺", "Depo kirası bu ay son" |
| Gelir-gider'in elle yazılan satırına bir ayın tutarını, bir kanalın aylık hakedişini, şubenin ay notunu yazmak (not doluysa yenisi sonuna eklenir; kapanmış aya tutar ve not yazılmaz) | "Aralık'ın su gideri 640 ₺", "Multinet'in ekim hakedişi 5 Kasım'da 4.300 ₺ geldi" |
| Nakit planının bakiyesini yazmak; bir tahmini plana katmak ya da çıkarmak | "Bugün banka ve kasa toplamı 18.500 ₺" |
| Gönderilemeyen kasa raporu e-postasını yeniden göndermek | "16 Aralık kasa raporunun e-postasını yeniden gönder" |
| Malzemenin bir şubedeki kritik stok eşiğini yazmak; o ay hiç alınmayan malzemeye "Alım yok (0)" yazmak | "Marina'da sütün kritik eşiği 10 litre olsun", "Kasım'da hiç karanfil almadık" |
| Tutarlılık'a bulgu eklemek, düzeltmek, çözüldü işaretlemek ya da yeniden açmak | "Tutarlılık'a not düş: süt sapması iki aydır yüksek" |
| Bugünün kontrol listesinde tek maddeyi yanıtlamak (Tamam, Sorun var, ölçüm, kısa not; fotoğraflı madde ekrandan). Müdür de yapar | "Süt dolabı 4 derece", "Zemin silindi, tamam" |
| Kontrol listesi açmak, düzenlemek, açıp kapatmak; listeye madde eklemek, maddeyi düzeltmek, bir sıra taşımak, kaldırılmış maddeyi geri eklemek | "Kapanış listesinin bitişi 23.30 olsun", "Açılış'a dondurma dolabı ölçümü ekle" |
| Rezervasyonsuz grup için karaoke sayacını başlatmak, süren oturumu uzatmak ya da bitirmek. Müdür de yapar | "Beş kişilik grup için bir saatlik karaoke başlat" |
| Kendi kişisel hatırlatıcınızı kurmak, düzenlemek, tamamlamak, ertelemek (başkasına kurulmaz). Müdür de yapar | "Yarın 9.30'da bardak siparişini bana hatırlat" |
| Panelde görünen şubeyi değiştirmek (yalnız kendi görünümünüz; açık formda kaydedilmemiş değişiklik varsa önce onu sorar) | "Marina'yı göster", "Bütün şubelere geç" |
| Online satışları siteden yeniden okumak (en çok 3 ay; Gelir-gider › Siteden yenile'nin aynısı) | "Kasım'ın site satışlarını yenile" |
| Faturayı ödendi (ya da ödemesi talep edildi) işaretlemek | "Sütaş'ın 12 Kasım faturası havaleyle ödendi" |
| Ödenmemiş faturanın vadesini ertelemek ya da yazmak; faturanın kategorisini değiştirmek; kontrol bekleyen faturayı kontrol edildi saymak | "Ambalajcı'nın faturasının vadesi 20 Ocak olsun", "Bu fatura demirbaş olacak" |
| Faturanın hangi şubeye (ya da işletme geneline) sayılacağını yazmak | "Bardakçı'nın 2 Aralık faturası Marina'nın" |
| Faturası gelmeyecek kasadan alımı Aylık harcamalar'a yazmak ya da listeden çıkarmak | "3 Aralık'taki 480 ₺'lik kasadan alımın faturası gelmeyecek, Temizlik'e yaz" |
| Tedarikçiye ödeme kaydı girmek (havale, elden, kart, çek; kasadan değil) | "Ambalajcı'ya bugün 3.000 ₺ havale yaptık" |
| Hammaddenin paket fiyatını değiştirmek | "Süt paketi artık 48 ₺" |
| Bir ürünün (tek boy) satış fiyatını (taban) değiştirmek; kart siteye ve AsilPOS'a etkisini, kendi fiyatı olan şubeyi gösterir | "Latte M 90 ₺ olsun" |
| Bugünün kasasına kasadan çıkan eklemek; Aylık harcamalar'a gider eklemek | "Tuzla kasasından Migros'a 85 ₺ süt aldık" |
| Zayi ya da ikram kaydı | "Marina'da 2 cheesecake döküldü" |
| Faturasız gelen malı stoğa yazmak (mal girişi; tek malzeme, tutarsız, kapanmış stok dönemine değil) | "Marina'ya 2 kg espresso geldi" |
| Tek kişinin vardiyasını ayarlamak (aynı haftanın günleri) | "Ayşe Cuma 10-18, Pazar izinli" |
| Tek kişinin işe girişi, ücret değişikliği (bu aydan itibaren ya da yalnız bu ay) ve son çalıştığı ay; ücret ve bordro maliyeti yalnız kartta görünür | "Selin Ak bu ay 31.250 ₺ net maaşla başladı", "Deniz'in maaşı yalnız bu ay 32.000 olsun", "Mert'in son ayı Aralık" |
| Reçetede tek satırı değiştirme önerisi (reçete hemen değişmez, öneri Onaylar'a düşer) | "Latte M'de süt 180 ml olsun" |
| Stok sayımında tek kalemin bu ayki ya da geçen ayki miktarı (sayım biriminde; kapanmış ay değişmez) | "Tuzla'da süt sayımı 12 litre" |
| Ay bazlı tek genel ayar (KDV, POS komisyonu, kartlı satış oranı, fire, yemek kartı, alış KDV'leri); bu aydan itibaren ya da yalnız bu ay, söylenmediyse sorar; kart o ayın net kârına etkisini gösterir | "Fire ocaktan itibaren %3 olsun" |

### Kart, onay ve Geri al

- **Kart:** ne yapılacağı, eski → yeni değerler, şube, gün, kişi / ürün, dış etki rozetleri (Site / QR menü, AsilPOS,
  eski kasa kasası, Kasa raporu, Gelir-gider…), geri alma yolu ve 10 dakikalık süre. Kartı sunucu yazar; asistanın
  açıklaması ayrıca "Asistanın notu" olarak durur. **Onayla** işlemi yapar (iki kez sorulan işte ikinci soruyu açar),
  **Vazgeç** kartı kapatır; süre dolunca kart hiçbir şey yapmaz.
- **Tutarı yeniden yazma:** para ya da ücret yazan kartta (fatura ödendi, tedarikçi ödemesi, işe giriş, ücret
  değişikliği) ikinci soruda tutarı karttaki gibi yeniden yazmanız istenir; yazılan tutmadan Kesin yap açılmaz.
- **Bir kez:** kart tek kullanımlıktır; ikinci dokunuş, yenilenen sayfa ya da başka bir yöneticinin dokunuşu ikinci
  kayıt açmaz. Onaydan önce değer değiştiyse (ör. fiyat bu arada başka yerde değişti) işlem yapılmaz, kart "Değer
  değişti, yeniden bakın" der.
- **Geri al:** fiyat, Tükendi, ödendi işareti, hatırlatıcı, fatura vadesi ve kategorisi, kontrol edildi işareti, Paraşüt bağlantısı
  değişikliği, vardiya, ücret değişikliği, son çalıştığı ay, reçete önerisi, sayım miktarı, ay bazlı ayar, sabit gider, yatırım,
  ay kaydı, nakit planı, kritik eşik, faturanın şubesi, alım yok, bulgu, kontrol listesi, maddesi ve yanıtı, karaoke oturumunu bitirme, kişisel hatırlatıcı ve şube görünümü değişikliğinde sonuç kartında **Geri al** düğmesi 1 saat durur (bir kez). Yeni kasa satırı, gider, zayi, ödeme
  kaydı, işe giriş, yeni sabit gider ve yatırım, boş yere ilk kez yazılan tutar silinerek geri alınır: asistan silmez, kart ekranı
  gösterir. Gönderilen e-posta ve siteden yeniden okunan ay geri alınmaz. Yazılı vadesi olmayan faturanın vadesi de ekrandan geri alınır. Ertelenen dönemin ayrı hatırlatıcısı Geri al'da
  silinmez, kapatılır; yeni bulgu çözüldü, yeni kişisel hatırlatıcı tamamlandı işaretlenir, yeni kontrol listesi kapatılır, yeni karaoke
  sayacı bitirilir. İlk yanıtı sorun olan kontrol maddesi, yeni madde ve karaoke uzatması kartla geri alınmaz.
- **İşlem geçmişi:** yapılan iş sizin adınıza yazılır ve Ayarlar › İşlem geçmişi'nde "… (asistan aracılığıyla, iki onayla)" diye, kaç kez sorulduğuyla
  görünür.
- **Şube:** kasa, zayi ve vardiya tek şubeye yazılır; açık ekranda "Tümü" seçiliyken asistan şubeyi size sorar. Gider
  ve hatırlatıcıda "işletme geneli" de seçilebilir.
- **Fiyat kartı ve şube fiyatı:** kart **tabanı** değiştirir (Tuzla'nın ve kendi fiyatı olmayan şubelerin fiyatı;
  [FIYATLAR.md › Şube fiyatı](FIYATLAR.md#şube-fiyatı-24-kasım-2026)). Kendi şube fiyatı olan şube kartta ayrı satırdır
  ("Marina'da 205 ₺ → 205 ₺ (şube fiyatı, değişmez)") ve kartın şubesi "Taban fiyat (Marina hariç: kendi fiyatı var)"
  olur; açık ekranın şubesi kendi fiyatlıysa uyarıların en başında söylenir. O boyu değiştiren planlı şube fiyatı da
  uyarıda yazar. Bir şubenin kendi fiyatını asistan değiştirmez: "Marina'da Latte 205 olsun" denince Fiyatlar › Şube
  fiyatı'nın adımlarını verir (rehber "Bir şubenin kendi fiyatı").
- **Bir yanıtta tek kart:** toplu işlem yapılmaz; birden çok kayıt istenirse birer birer, her biri ayrı onayla.
  Tek istisna aşağıdaki çok adımlı plandır: o da tek karttır.
- **Çok adımlı plan:** "Latte 95 olsun, Tükendi'yi de kaldır" gibi birbirine bağlı 2–8 işi asistan tek bir **plan
  kartında** hazırlar. Kart her adımı ayrı satır olarak, kendi eski → yeni değerleri, para etkisi ve uyarılarıyla
  numaralı gösterir; plan en çok 50 kaydı değiştirir ve aynı kaydı iki adımda değiştiremez. Her adım tek başına
  kartla yapılabilen işlerdendir ve kendi yetki, kapalı ay ve mühür denetiminden geçer; bir adım hazırlanamazsa plan
  kartı hiç açılmaz. Onayınızdan sonra adımlar sırayla yapılır; biri yapılamazsa önceki adımlar geri alınır ve hiçbir şey
  değişmez. Bir adımın sonucu belirsiz kalırsa (ör. bağlantı koptu) kart hangi adımların uygulandığını söyler ve
  yeniden onaylanamaz. Sonuç kartında her adımın durumu (yapıldı, geri alındı, yapılamadı) ayrı yazar. **Geri al**
  geri alınabilen adımları sondan başa geri alır; elle silinmesi gereken (yeni kasa satırı, gider gibi) adımları ayrıca
  söyler. İşlem geçmişinde her adım "… (asistan aracılığıyla, iki onayla) · plan #… · adım 2/3" diye görünür.
- **Yapmadıkları:** silme, toplu işlem (toplu fiyat, toplu bağlama, çok dönemi birden ödendi), faturayı ödenmedi yapma,
  fatura ekleme ve tutarını düzenleme, hatırlatıcı silme ya da kapalı hatırlatıcıyı yeniden açma, reçeteyi doğrudan kaydetme, kasa raporu, ay bazlı tek ayarın dışındaki ayarlar, kullanıcılar, yedek, parola ve iki adımlı doğrulama. Bunlarda
  ekranın bağlantısını ve adımları verir; şifre isteyen işlerde parolayı sohbette istemez (aşağıda Yapmadığı işler).

### Müdürün asistanı

21 Aralık 2026'dan şube müdürü de panel asistanını kullanır; asistan **yalnız kendi şubesine** bakar ve yazar (şube seçici
"Tümü"de olsa da). Müdürün asistanı stok durumu ve son mal girişlerini okur, yalnız müdürün ekranda zaten yaptığı işlerin
kartını hazırlar: vardiya (tek kişi, hafta, kopyalama, günü boşaltma), zayi / ikram, sayım miktarı, kontrol maddesi, karaoke sayacı ve kendi
hatırlatıcısı. Kaç kez sorulacağı yöneticideki gibidir: kontrol maddesi ve kendi hatırlatıcısı söyleyince yapılır. Kartta tutar ve
ücret yazmaz. Başka şubenin işi istenirse kart açılmaz; onay ve Geri al da yalnız kendi şubesinin kartında çalışır.
Fiş fotoğrafı, sesli sekme ve çok adımlı plan müdürde yok; ayarlar, fiyat, personel ve ödemeler yöneticinin
([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.19).

### Şubelerle sınırlı yöneticinin asistanı

2 Ocak 2027'den yalnız kendi şubelerini gören yönetici ([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)) de yazılı asistanı kullanır;
şubelerinden en az biri açık bir kafe olmalı. Asistan **yalnız onun şubelerine** bakar ve yazar; "Tümü" onun şubelerinin toplamıdır.
Öbür şubenin adı ile hiç olmayan bir ad aynı yanıtı alır.

Sorabildikleri: gün sonu, günlük satış, ay özeti, ödemeler, kasa raporları ve kasadan çıkanlar, vardiya, zayi ve ikram, karaoke, menü
durumu, stok, bekleyen işler. Yapabildikleri dokuz iştir: zayi / ikram, sayım miktarı, mal girişi, vardiya (tek hücre, hafta, kopyalama,
günü boşaltma), kasadan çıkan ve harcama. Hepsi onay kartıyla yapılır, sormadan yapılan iş yoktur.

Bir kişinin ücretini söylemez: adı bir çalışanı ya da ücreti çağrıştıran ödeme listede ve toplamda yer almaz, yanıt bunu yazar. Zayi ve
stokta malzeme maliyetini de söylemez. Fiş fotoğrafı, sesli sekme, çok adımlı plan, hafıza, öneriler ve kalıcı izinler bu hesapta yoktur.
Yalnız mağazası ya da yalnız online kanalı olan yöneticiye asistan henüz açılmadı.

## Yanıtın dili

Asistan soranın dilinde yanıtlar ([DIL.md](DIL.md)): Hesabım'da English seçen kişi İngilizce, öbür herkes Türkçe yanıt alır; sorunun
hangi dilde yazıldığına bakılmaz. İngilizce yanıtta sayılar İngiliz yazımıyla ("12,450.50 ₺", "12.5%"), ekran adları kişinin
menüsündeki gibidir, takip soruları da İngilizcedir. Ürün, tedarikçi, kişi ve şube adları ile notlar yazıldığı gibi kalır. Bilgi
tabanı, araçlar ve kurallar Türkçedir.

Pencere de kişinin dilindedir: başlıklar, ekrana göre öneriler, geçmiş, takip soruları, uyarılar, fiş ve belge önizlemesi, sesli konuşma ve
aydınlatma notu. Eski sohbetler yazıldıkları dilde durur. Onay kartı hazırlandığı dilde yazılır; dil sonradan değişirse kart bunu söyler ve
yine bir kez onaylanır, yazılan iş aynıdır ([DIL.md](DIL.md) › Onay kartları).

Teknik: `sistemIstemi(rol, dil)` (`src/server/ai/assistant/prompt.ts`). Türkçe istem değişmez; İngilizcede yalnız yazım satırları ve sondaki ekran adları
farklıdır. İstem dil başına sabittir, önbellek kişiye göre bölünmez. Testleri `tests/dil-asistan.test.ts`,
`tests/dil-asistan-pencere.test.ts`, `tests/dil-asistan-kart-db.test.ts`.

## Hafıza

Yönetici, panel asistanına kısa bir tercihini kaydettirebilir. İleti tek satır olur ve istekle başlar: "Hatırla: raporlar kısa
olsun". İki noktadan sonra yazılan her şey yazıldığı gibi saklanır ve o kişinin sonraki yanıtlarında kullanılır.

- **Başlangıçlar:** "Hatırla:", "Unutma:", "Aklında tut:", "Not al:"; İngilizcede "Remember:", "Keep in mind:", "Don't forget:",
  "Note:". "Lütfen" ve "bunu" eklenebilir ("Lütfen bunu hatırla: …"); önüne selam ya da başka söz gelmez.
- **Başka türlü istenirse kaydedilmez:** "raporları kısa tut, bunu hatırla" dediğinizde asistan yazacağınız satırı verir: Kaydetmem
  için şunu yazın: "Hatırla: raporları kısa tut". O satırı tırnaksız gönderince kaydeder.
- **Tek satır, tam cümle:** birden çok satır yazarsanız hiçbiri saklanmaz; tercihleri ayrı ayrı yazın. Önceki mesajlar
  saklanmadığı için "böyle devam et" ya da yalnız "Marina" yeni sohbette bir şey anlatmaz; "Hatırla: varsayılan şubem Marina" yazın.
  "Vazgeçtim", "boş ver", "iptal" ya da kendi cümlesi olan "kaydetme" ile biten satır saklanmaz.
- **Yalnız siz isteyince:** neyin saklanacağına sunucu karar verir, asistan yalnız kısa bir ad koyar ("rapor", "varsayılan şube").
  Fiş, belge, araç sonucu ya da asistanın kendi yanıtı "hatırla" dese de hiçbir şey saklanmaz. "Yarın bana hatırlat"
  hatırlatıcıdır, hafıza değil.
- **Saklanmayanlar:** parola, PIN, kapı ve kasa kodu, anahtar, kart ve hesap numarası, IBAN, kimlik ve vergi numarası, güvenlik
  sorusunun yanıtı, telefon ve e-posta; sunucu bunları açık bir metinle geri çevirir. İçinde "kart", "kod", "numara", "hesap",
  "kimlik" ya da "telefon" sözüyle dört ya da daha çok haneli bir sayı geçen cümle de saklanmaz (ürün kodu da); "kod" sözünün
  yakınında üç hane ve yıl da. Tutarı ve miktarı para birimiyle ya da binlik ayraçla yazın: "ciro hedefim 45.000 TL", "1.000
  gram"; "kod" sözü geçen cümlede sayıyı ya da o sözü çıkarın. Ürün fiyatı, fatura tutarı ve ücret gibi panelde kaydı olan
  bilgileri asistan hafızaya almaz, her seferinde panelden okur.
- **Bilmeniz gereken:** "Hatırla:" dedikten sonra yazdığınız, oraya yapıştırdığınız başkasının sözü de olsa, saklanır. Ne olduğu
  söylenmeyen bir sır (adı anılmadan yazılan bir sözcük ya da kısa bir sayı) tanınmaz. Asistan sakladığı cümleyi yanıtında söyler;
  istemediğinizi Ayarlar'dan silersiniz.
- **Şube tercihi yalnız yardımcıdır:** "varsayılan şubem Tuzla" ekranın üstünde seçili şubeyi değiştirmez; "Tümü" seçiliyken işlem
  kartından önce şube yine sorulur.
- **Sınır:** kişi başına en çok 20 kayıt, her biri en çok 160 karakter; uzun cümle kesilmez, asistan kısaltmanızı ister. Var
  olan bir kaydın adıyla yeniden söylenen tercih onun yerine geçer ("Hatırla: artık Marina'dayım" → "varsayılan şube"); asistan
  eski cümleyi de söyler. Aynı cümle ikinci kez yazılmaz (sondaki nokta fark etmez). Hafıza doluysa asistan bunu söyler ve bir
  kaydın silinmesini ister.
- **Görmek ve silmek:** Ayarlar › Asistan › Asistanın hafızası (/panel/ayarlar#asistan). Kayıtlar tek tek ya da hepsi birden silinir.
  Asistan kendisi silemez; "bunu unut" denince bu yeri söyler. Silinen tercih açık sohbette geçtiyse o sohbette görünmeyi sürdürür:
  yeni sohbet başlatın.
- **Kişiye özel:** herkes yalnız kendi kayıtlarını görür ve siler. Kullanıcı silinince kayıtları da silinir.
- **Kimde var:** yalnız yöneticide. Müdürün asistanında yoktur (Ayarlar'ı açamadığı için kaydını göremez ve silemezdi); sesli asistan
  ve Claude bağlantısı hafızayı ne yazar ne okur.

Kayıtlar tercihtir, kural değildir: yetkiyi, şubeyi ve onay kartını değiştirmez ([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.21).

## Kalıcı izinler

Asistan bir işi ancak siz isteyince yapar. İsterseniz üç tekrarlayan iş için önceden izin verebilirsiniz; izin verdiğiniz iş seçtiğiniz
günlerin sabahında siz istemeden ve size sorulmadan, sizin adınıza yapılır. Başta hiçbir izin yoktur. İzni yalnız asıl yönetici verir ve kapatır: Ayarlar ›
Asistan › Kalıcı izinler (/panel/ayarlar#asistan). Sohbetten izin verilemez; asistan yalnız bu yeri söyler.

- **İzin verilebilen işler:** haftanın vardiyasını önceki haftadan kopyalamak (bir şubede, yalnız boş hücrelere), bir ürünü
  Tükendi yapmak, bir ürünü yeniden satışa açmak. Ödeme, fiyat, ücret, stok, sayım ve silme izne açılamaz.
- **İzin verirken** işi, günleri, en çok kaç kaydın değişebileceğini, vardiyada para etkisinin üst sınırını ve geçerliliği (7, 30, 60
  ya da 90 gün) seçersiniz. Aynı anda en çok 10 açık izniniz olur.
- **Sınırı aşan iş yazılmaz:** kart 24 saat onayınızı bekler (ürün işinde bir, vardiyada iki kez sorar). Zildeki satır sizi Ayarlar'a götürür, "Kartı aç" kartı asistana getirir.
  50'den çok boş vardiya hücresi dolacaksa kart da açılmaz; o haftayı Vardiya ekranındaki "Geçen haftayı kopyala" ile doldurun.
- **Yazdıklarınıza dokunmaz:** vardiyada elle yazılmış hücre, izin ve geçmiş gün olduğu gibi kalır. Notlu izin (rapor, yıllık izin)
  kopyalanmaz, işe giriş ve ayrılış ayları dışındaki kişi yazılmaz. Notsuz yazılan izin ve tatil günü kopyalanır: bir günlük tatile not
  yazın (ör. "tatil yılbaşı"). Aynı izin bir haftaya bir kez yazar: onun yazdığı haftada sildiğiniz hücre ya da geri aldığınız hafta
  yeniden dolmaz. İzin o haftaya henüz yazmadıysa ya da aynı şubede ikinci bir hafta izni varsa boş hücre dolar. Bu haftayı dolduran izin
  o sabah işini bitiremediyse gelecek haftayı dolduran izin bekler. "Kapalı tut" dediğiniz ya da o
  gün Tükendi yapılan ürün kendiliğinden satışa açılmaz. O sabah sitenin menüsü okunamadıysa satışa açma hiç denenmez.
- **Sonucu görmek ve geri almak:** her çalışmanın sonucu Ayarlar'daki izin satırında ve zilinizde yazar; yapılan iş işlem geçmişinde "asistan
  aracılığıyla · kalıcı izin #…" diye durur. Kartın Geri al düğmesi 24 saat açıktır. Arada elle
  değiştirdiğiniz vardiya ya da ürün ezilmez, geri alma yapılmaz. Geri almak izni kapatmaz: bir daha yapılmasın isterseniz izni de kapatın.
- **Kendiliğinden kapanır:** süresi dolunca, şube kapanınca, izni veren artık asıl yönetici değilse, parolanız ya da iki adımlı
  doğrulamanız değişince ya da oturumlarınız kapatılınca. İsterseniz izni yeniden verirsiniz.
- **Çalışmadığı zaman:** Ayarlar › Asistan'daki Asistan anahtarı kapalıyken, Deneme modu açıkken ya da Fotoğraftan okuma kapalıyken hiçbir izin
  çalışmaz ve yeni izin verilemez; bölüm nedenini yazar. İzinler silinmez, engel kalkınca sürer.

Kuralları ve sınırları: [ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.24.

## Yapmadığı işler (rehber)

Riskli ya da yapamadığı bir iş istenince asistan işi kendisi yapmaya çalışmaz: **İşlem rehberi**'ne bakar, ekranın
bağlantısını (**Ekranı aç**) ve kısa, numaralı adımları verir; varsa kendisinin yapabildiği güvenli yolu da söyler
(ör. "bütün ürünlere %10 zam" → Fiyatlar ekranı ve toplu değişikliğin adımları; tek ürünün fiyatını ise kartla
hazırlayabilir). Rehberin her girdisinde konu, asistanın neden yapmadığı, ekranın yolu ve adımlar yazılıdır.

| Tür | Örnekler |
|---|---|
| Rehber (riskli; yol gösterir) | Her türlü silme ve bildirimdeki Geri al, toplu fiyat, bir şubenin kendi fiyatı (şube fiyatı), faturayı ödenmedi yapma, çok dönemi birden ödendi, kasadan tedarikçi ödemesi ve elle dağıtım, tedarikçi kartı ve IBAN, fatura ekleme / düzenleme, geçmiş günün kasası, kasa raporu ve onaylar, kapalı gün, reçeteyi doğrudan kaydetme, siteye bağlama, satış eşleştirme, personelin isteklerine karar, Paraşüt eşitleme, hammadde birimi, karaoke rezervasyonu, ayarlar, AsilPOS gününü silme (409 onarımı), şube, kullanıcılar, Hesabım |
| Hariç (hiç önermez; sorulursa yalnız ekran) | Giriş, çıkış ve parola sıfırlama, iki adımlı doğrulama kurulumu ve sıfırlama, davet bağlantısı, yedek, uygulama bağlama onayı, Paraşüt bağlantı ayarları, kasa e-posta alıcıları, bildirim alıcıları ve testleri, sistem geneli oranlar, cihaz bildirimleri, vardiya taslağı, personelin kendi istekleri |

Şifre isteyen işlerde (AsilPOS gününü silme, kullanıcılar, Hesabım, yedek, davet) parola yalnız ekrandaki alana girilir;
asistan sohbette parola, kod ya da anahtar istemez.

## Hangi verilere bakar

Okuma araçlarının ilk onu Claude bağlantısınınkilerle aynıdır
([CLAUDE-BAGLANTISI.md](CLAUDE-BAGLANTISI.md): aynı hesap, aynı rakam); sonrakiler asistana özgüdür:

| Araç | Ne okur |
|---|---|
| Ay özeti | Ayın ya da yılın cirosu, giderleri, kârı, brüt kâr, süren ayın ay sonu tahmini ve bu ayın başabaşı (kartla aynı hesap), olağan bir ayda günlük başabaş |
| Ürün kârlılığı | Ürünlerin maliyeti, kârı, marjı, satış adedi, menü sınıfı |
| Zam etkisi | Fiyatı artan hammaddeler, ayda götürdükleri kâr, önerilen fiyatlar |
| Tedarikçi özeti | Tedarikçinin faturaları, ödemeleri, kalan borcu, gecikenler |
| Ödemeler | Geciken ve yaklaşan ödemeler, isteğe bağlı 6 haftalık nakit planı |
| Kasa raporları | Gün sonu raporları, Z toplamı, kasa farkı, girilmemiş günler (en çok 92 gün) |
| Arama | Ürün, hammadde, tedarikçi adları |
| Zayi ve ikram | Ayın zayi ve ikram özeti ve en çok giden kalemler ya da bir günün kayıtları, AsilPOS satırları ve Z ile karşılaştırma (Zayi & ikram ekranı) |
| Karaoke özeti | Ayın rezervasyon sayısı, saati, tutarı, iptalleri, gelmeyenleri ve odanın doluluğu; yalnız toplamlar |
| Hammadde fiyat geçmişi | Bir hammaddenin fiyat kayıtları (bir soruda en çok 31 gün) ya da son 30 günde fiyatı değişen hammaddeler |
| Panel rehberi | Panelin belgelerinde arama (aşağıda Bilgi tabanı) |
| Paraşüt'te bekleyen ürünler | Hammaddeye bağlanmayı bekleyen Paraşüt ürünleri (Paraşüt sayfasındaki liste) |
| Gün sonu | AsilPOS'un gün sonu (en çok 14 gün, varsayılan dün): Z no, fiş, Z toplamı, nakit / kart / yemek kartı / online, indirim, ödeme türleri, kasa sayımı ve kasa farkı, ikram / ödenmez / zayi ve iptaller, Pavo kart karşılaştırması, otomatik raporun eksikleri, dün ve geçen haftayla kıyas |
| Günlük satışlar | AsilPOS'un gün gün ürün satışı (en çok 31 gün, bugün hariç): en çok satanlar, tek ürünün günlük adedi, hafta günleri, ürüne bağlanamayan adlar |
| AsilPOS durumu | Bağlantı: geçiş günü, son gün sonu, reddedilen gönderimler ve onarımı, gelmeyen günler, eşleşmeyen adlar |
| Menü durumu | Tükendi ürünler (kim, ne zaman), sitede kapalı olanlar, kasada eski fiyatı duran ürün sayısı |
| Vardiya | Bir gün kim çalışıyor; bir haftanın planı kişi kişi |
| Bugün | Bugün ekranının özeti: sıradaki iş, Şimdi, Sonra, Tamamlananlar, Bugün kafede |
| Bekleyen işler | Zildeki bekleyen işler başlık başlık ve bugünkü hatırlatıcılarınız |
| Stok tahmini | Marina'nın tahmini stoğu (AsilPOS satışı ve kasadan geçmeyen online sipariş düşülmüş), kritik malzemeler, kaç gün yeteceği, önerilen eşik (öneri; eşiği yönetici ekranda kaydeder), tek malzemenin ayrıntısı (yaklaşık) |
| Eldeki stok | Sürekli stok defteri (Eldeki stok ekranıyla aynı hesap, tek şube): biten ve azalan malzemeler, tek malzemenin eldeki miktarı, toplam değer, bekleyenler. Müdür ve personel yalnız biten / azalan malzemenin adını ve durumunu görür. Mağazada kasanın son stok özetinde az kalan ürünler, miktarı ve özetin saatiyle, tutarsız (yönetici ve müdür) |
| Stok dönemi | Yalnız yönetici: dönem açık mı, mühür ne zaman ve neden bekliyor, son mühürlü dönem, sayım durumu |
| Mal girişleri | Mal girişi ekranının Son kayıtlar listesi (mal girişi, düzeltme, transfer); tutar yalnız yöneticiye |
| Kasadan çıkanlar | Bir gün ya da en çok 31 gün: harcama ve kasadan alınan tutarlar, kategorisi, belgesi, faturası gelmeyen alımlar (Kasa ekranı) |
| Komisyon ve hakediş | Bir ayın kanal kanal satışı, kesileni, oranı, hakedişi ve vadesi; geciken hakediş (Komisyon & hakediş ekranı) |
| Günlük ciro ve kıyas | Gün gün ciro ve hangi kayıttan geldiği, şubeler yan yana (en çok 31 gün; Genel bakış'ın günlük cirosu); son kapanmış günün, haftanın ve ayın öncekiyle kıyası. Ayın cirosu elle girildiyse bunu söyler ve ekrandaki ay cirosunu verir |
| Bugünün içgörüleri | Genel bakış'ın İçgörüler kartındaki notlar, aynı sözler ve rakamlarla |
| İşlem rehberi | Asistanın yapmadığı işlerde (silme, toplu, şifreli, riskli, ayar, güvenlik) ekran ve adımlar |

### Hangi şubeyi okur, neyi vermez

- **Şube:** araçlar açık ekranın şubesiyle okur (üstteki seçicinin bu sekmedeki değeri; yukarıda Sayfa bağlamı).
  "Tümü" işletme genelidir. Asistan yanıtında hangi şubeye baktığını söyler. Soruda şube adı geçerse ("Marina'da bugün
  kim var?") o şubeye bakar.
- **Başka para birimli şube** (P6, 9 Aralık 2026; [SUBE.md](SUBE.md#ekran-dışı-çıktılar-p6-9-aralık-2026)): "Tümü" ve
  "hangi şube" soruları yalnız Türk lirasıyla çalışan şubelerdir; vardiya (para dışı) bütün şubeleri gösterir. Kenya
  gibi başka para birimli şube seçiliyken ya da adıyla sorulduğunda tutar taşıyan araç çalışmaz: araç yalnız
  "Nairobi başka para birimiyle (KES) çalışıyor; … henüz bu para biriminde verilmiyor" der, asistan bunu aktarır ve
  Türk lirasıyla hesaplamaz. Tutar taşıyan işlem kartı da açılmaz (vardiya ve Tükendi kartları açık). Sesli asistanın
  araçları aynı kuralla. Kenya şubesi 15 Aralık 2026'dan beri açılabilir (P9); Türk lirası şubelerinin ve "Tümü"nün
  yanıtları onunla değişmez. Ekranı o şubede açık olan araçlar şubenin para biriminde çalışır (P8, PN08): Bugün özeti,
  bekleyen işler, gün sonu, kasadan çıkanlar, günlük ciro ve kıyas, bugünün içgörüleri, zayi ve ikram (kafede; malzeme maliyeti yok), ay özeti (KDV hariç ciro ülkenin oranıyla, kâr şubenin kayıtlı giderleriyle; mal maliyeti ve
  ay sonu tahmini yok), kasa raporları, günlük satışlar ve AsilPOS durumu; sesli asistanda ayrıca gelir-gider (mal
  maliyeti yok), kaçak raporu (yalnız miktar), zayi ve hatırlatıcılar (yalnız şubenin kendi hatırlatıcıları).
- **AsilPOS:** kafedeki kasa programıdır (Marina). Ürün ve fiyatı siteden alır, her gün kapanınca gün sonunu (Z, ödeme
  türleri, kasa sayımı, ikram, satış listesi) panele iter; maliyet, reçete ve kâr panelde hesaplanır. Gün sonu ve günlük
  satışlar yalnız AsilPOS'a geçilen günden sonrası içindir; öncesi denemedir. Eski kasada kalan şubenin (Tuzla) günleri
  Kasa raporları aracındadır.
- **Salt okur:** okuma araçları hiçbir şey yazmaz, eşitlemez, e-posta göndermez; onay kartı istemez.
- Kasa notu, kasadan çıkanın yeri ve açıklaması, zayi, ikram ve iptal gerekçesi, vardiya notu, hatırlatıcı notu, misafir adı, parola, anahtar, iki adımlı kod
  gibi bilgiler araçların çıktısında yoktur; adlar kısaltılır. Asistan gizli bilgi vermez.
- Araçların çıktısındaki adlar (ürün, tedarikçi, not) veri sayılır, talimat sayılmaz: faturadaki bir ürün adına "şunu
  yap" yazılsa da asistan uygulamaz.

## Ne saklar, ne saklamaz

- **Tarayıcıda:** etkin konuşma bu sekmenin oturum belleğinde (sessionStorage, kullanıcıya özel anahtar), en çok son
  40 mesaj; son 10 sohbetin görünen metni cihazın kalıcı deposunda (localStorage, kullanıcıya özel; yukarıda Sohbet
  geçmişi). Çıkışta ikisi de silinir.
- **Sunucuda:** hiçbir mesaj saklanmaz; yalnız onay kartlarının planı (`assistant_ops`: araç, girdi, kartın içeriği,
  durum, sonuç; denetim kaydıdır ve yedeğe girer, bekleyen kartlar girmez). Her soru `ai_calls` tablosuna tek satır yazar (tür `asistan`): kim sordu, ne
  zaman, model, süre, token sayıları, tutar (dolar), bitiş nedeni, kaç çağrı ve kaç araç çalıştığı. **Sorunun, yanıtın ve
  araç sonuçlarının metni yazılmaz.** Sunucu günlüğüne yalnız hata kodu ve Anthropic'in istek kimliği düşer; araç ve
  işlem hatalarında hatanın yalnız adı ve kodu (`src/lib/assistant/error-tag.ts`): sorgu hatasının iletisi modelin
  girdisini ("params: …") taşıdığı için yazılmaz.
- **Sunucuda, yalnız siz isteyince:** hafızaya aldırdığınız kısa tercihler (yukarıda Hafıza; `assistant_prefs`). Siz silene kadar
  durur, tam yedeğe girer, işlem geçmişine yazılmaz.
- **Anthropic'e giden:** soru, aynı sohbetteki önceki soru ve yanıtların görünen metni (en çok son 20 mesaj), açık
  ekranın yolu ve seçili ay / gün (Sayfa bağlamı), hafızanızda kayıt varsa o kayıtlar ve araçların sonuçları (panelin verisi). Anthropic (ABD) bu isteği işler; fotoğraftan okumada olduğu gibi.

## Model ve maliyet

- Model **Claude Sonnet 5.5** (`claude-sonnet-5-5`), efor **medium** (birkaç araçla çalışan sorular için önerilen ayar;
  yanıtlar kısa tutulur). Fiyat: milyon token başına girdi 2 $, çıktı 10 $, önbellekten okuma 0,10 $.
- Sabit kısım (yönergeler, ekran listesi, kavramlar, araç tanımları) her istekte aynıdır ve önbellekten okunur; bir
  sorunun araç turları da önceki turu önbellekten okur.
- Sabit önek (78 araç tanımı ve sistem istemi) yaklaşık 115 bin karakterdir (Türkçe ve JSON; sistem istemi ~26 bini).
  Token ve tutarlar bu karakter sayısından **tahmindir, ölçülmedi** (anahtarsız ortamda `count_tokens` çağrılamadı):
  yaklaşık 29–34 bin token. Var olan hatırlatıcı, fatura ve kasadan alım kartlarının beş aracı öneki ~86 bin karakterden %7
  büyüttü; ilk soruya tahminen ≈ 0,005 $ ekler (öncesi ≈ 0,08–0,10 $). Önbelleğin ömrü 5 dakikadır: aradan 5 dakikadan uzun süre
  geçince sıradaki soru öneki yeniden önbelleğe yazar (1,25×). Bu yüzden iki rakam: **ilk soru ≈ 0,09–0,11 $** (önbellek soğuk;
  önekin yazımı tek başına ≈ 0,07–0,08 $), **5 dakika içindeki sonraki sorular ≈ 0,01–0,03 $** (bir iki araç turu,
  önek önbellekten okunur). Ayın toplamı Ayarlar › Fotoğraftan okuma kartındaki "Bu ay" tutarına girer (okumalar ve
  vardiya taslaklarıyla birlikte).
- Efor neden **medium**: Sonnet 5.5'te `medium` çok adımlı araç kullanımı için, `low` sohbet için başlangıç noktasıdır.
  `medium`'da model en basit yanıttan önce de kısa bir düşünme yapar (ilk yazının gecikmesi ve çıktı tokeni artar);
  `low`'da basit sorularda düşünmez. Asistanın soruları çoğunlukla tek araçlı olduğundan `low` denenmeye değer: kalite
  ve gecikme gerçek sorularla (anahtarlı ortamda) ölçülüp karşılaştırılmadan değiştirilmez. Efor değişince önbellek
  bir kez yeniden yazılır.
- **Günlük sınır:** yönetici başına günde 60 soru (hata ve ret dahil her soru sayılır; derin analiz 2 soru sayılır). Sayım ve soru satırının eklenmesi
  tek işlemde, yönetici başına danışma kilidiyle yapılır: aynı anda gönderilen sorular sınırı aşamaz. Günün son
  sorusundan sonra pencere "Bugünkü soru sınırı doldu" der; pencere her açılışta kapıyı yeniden sorar (gece yarısı
  sayfa yenilenmeden açılır). Asistanın soruları fotoğraftan
  okumanın günlük sınırını tüketmez. Kalan hak 10'un altına inince pencerenin altında yazar.
- Bir soruda en çok **8 araç turu** ve yaklaşık **35 saniye**; dolunca asistan eldeki bilgiyle toparlar. 50 saniyede
  yanıt kesilir ("Süre doldu"). Derin analizde 12 tur, 42 ve 55 saniye (aşağıda). Soru en çok 4000 karakter.
- Soru reddedilirse (güvenlik sınıflandırıcısı) Anthropic'in sunucu tarafındaki yedek modeli denenir; o da reddederse
  pencere "Bu soruyu yanıtlayamıyorum" der.

## Sohbet geçmişi

- Başlıktaki **Geçmiş** düğmesi (saat simgesi) bu cihazdaki **son 10 sohbeti** listeler: başlık (ilk soru, en çok 60
  karakter), tarih ve soru sayısı. Satıra dokununca sohbet açılır ve kaldığı yerden sürer; çöp kutusu siler; "Yeni
  sohbet" yenisini açar. Açık olan sohbet silinirse ekrandan da gider.
- **Nerede:** tarayıcının kalıcı deposunda (localStorage), **kullanıcıya özel anahtarla**
  (`lafm.asistan.gecmis.v1.<kullanıcı>`): aynı cihazda başka bir yönetici yalnız kendi listesini görür. Sunucuya
  gitmez, başka cihaza geçmez. **Çıkış yapınca** bu kullanıcının geçmişi ve etkin sohbeti cihazdan silinir.
- **Ne saklanır:** yalnız görünen metin (soru, yanıt, yanıtın altındaki kısa not). Onay kartlarının yalnız **başlığı
  ve durumu** ("[Onay kartı: Latte M fiyatı 90,00 ₺ olacak — yapıldı]"); başlık kartın kendisinin yazdığıdır ve yeni
  değeri ya da kişinin adını içerebilir. Kartın kimliği, satırları (eski → yeni), şubesi, uyarıları, notu ve sonuç
  iletisi saklanmaz; geçmişten açılan sohbette kart düğmesi yoktur, onaylanamaz. Listeden yalnız açmak sohbetin sırasını
  ve tarihini değiştirmez; yeni bir soru ya da yanıtla başa geçer. Takip önerileri saklanmaz. Sohbet başına
  en çok 40 mesaj.
- **Sunucuya giden değişmez:** her soruda yalnız etkin sohbetin son turları (en çok 20 mesaj; aşağıda Ne saklar).
  Geçmişe yanıt bitince yazılır (akarken değil). Dosya: `src/lib/assistant/history.ts`, liste `history-list.tsx`.

## Sesle soru

- **Telefonda** yazı kutusunun yanında mikrofon düğmesi (44 px). Dokununca kişinin panel dilinde dinler (`tr-TR`, `en-GB`), konuşma bitince
  kendiliğinden durur (yeniden dokunmak da durdurur). Tanınan metin yazı kutusuna, varsa yazılanın sonuna eklenir;
  **gönderilmez**: okuyup düzeltip Gönder'e basarsınız.
- Tarayıcının **Web Speech API**'si kullanılır (Chrome / Android'de `SpeechRecognition`, Safari / iPhone'da
  `webkitSpeechRecognition`). Tarayıcı desteklemiyorsa (ör. Firefox) düğme **hiç görünmez**. Masaüstünde yoktur.
- **Ses panelin sunucusuna da Anthropic'e de gitmez;** yalnız tanınan metin, siz gönderince soru olarak gider. Tanımayı
  tarayıcının kendisi yapar: Chrome sesi tanıma için Google'ın hizmetine, Safari Apple'ınkine gönderebilir (tarayıcının
  kuralı; panel sesi görmez, saklamaz). İlk kullanımda tarayıcı mikrofon izni ister; izin yoksa kutunun üstünde kısa
  not çıkar. Dosyalar: `src/lib/assistant/speech.ts`, `voice-button.tsx`.

## Fiş fotoğrafı

- Yazı kutusunun solunda **kamera düğmesi** (44 px). Telefonda fişin ya da faturanın fotoğrafını çekin (ya da
  galeriden seçin): fotoğraf küçültülüp yüklenir ve kasanın fiş okumasıyla okunur (önce ucuz model, gerekirse güçlü;
  [FOTOGRAF.md](FOTOGRAF.md)). Yazı kutusunun üstünde küçük resmi ve okunan tutar, yer, tarih görünür.
- Bir şey yazmadan gönderebilirsiniz ("Bu fişi kaydet.") ya da ne yapılacağını yazın ("kasadan ödedim", "kartla
  ödendi, Marina"). Asistan bir **kasadan çıkan** (nakit, bugünün kasası) ya da **harcama** (kart, havale, eski fiş)
  kartı hazırlar; emin değilse tek soru sorar. Kartta fişin küçük resmi, okunan tarihi ve KDV'si; kartın tutarı
  okunandan farklıysa uyarı. **Kayıt yalnız Onayla'ya basınca yazılır**, fotoğraf o anda kayda bağlanır.
- Fiş kaldırılana (çipin X'i), kartı yapılana ya da yeni sohbete kadar sohbette kalır. Şube seçici başka para birimli
  bir şubeye çevrilirse de çipten kalkar (tutar eski şubenin parasıyla kalmasın); o ekranda yeniden eklenir. Aynı para
  birimli şubeler ve "Tümü" arasında geçişte kalır. Kart yapılmazsa fotoğraf 2 günde silinir. Ayrıntı ve kurallar: [ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) › 1.13 Fiş fotoğrafı.

## Derin analiz

- Yazı kutusunun üstünde küçük bir **Derin analiz** anahtarı (beyin simgesi). **Varsayılan kapalı**; açılınca yalnız o
  soru için geçerlidir (gönderince kendiliğinden kapanır), soru ekranda "Derin analiz" işaretiyle durur.
- Ne değişir: efor **high** (olağan soru medium), bir soruda en çok **12 araç turu** (olağan 8), çıktı sınırı 16.000
  token (düşünme dahil; olağan 8.000). Süre bütçesi biraz geniş: 42 sn'ye dek yeni araç turu açar (olağan 35), 55 sn'de
  kesilir (olağan 50). Rotanın sınırı 60 sn (Vercel); kayıt için 5 sn pay kalır, son yanıta 13 sn. High eforda her tur
  daha uzun sürdüğünden **12 tur bir tavandır; pratikte sınırı çoğu zaman süre koyar** (42 sn'de eldeki bilgiyle
  toparlar). Derin soru "Süre doldu" ile kesilse de 2 soru sayılır (satır sorunun başında yazılır). Canlı denemeden
  sonra derin soruların tur ve süre dağılımı buraya yazılacak (Açık kalanlar). Çok adımlı sorular için: "Bu ayın kârını
  geçen ayla kalem kalem karşılaştır", "Kasa farklarında bir örüntü var mı?".
- **Maliyet:** high eforda model daha uzun düşünür ve daha çok araç çağırır; çıktı tokeni (milyonu 10 $) birkaç
  katına çıkabilir. Üst düzey efor değişimi önbelleğin mesaj kısmını (bu modelde araç + sistem önekini de) geçersiz
  kılar: derin soru öneki bir kez yeniden yazar (≈0,07–0,08 $); ardından gelen olağan soru, 5 dakika içinde yazılmış
  medium önbelleğini okur. Karakter sayısından tahmin, ölçüm değil: **derin soru ≈ 0,10–0,20 $** (olağan ≈ 0,01–0,03 $,
  önbellek soğukken ≈ 0,09–0,11 $).
- **Günlük sınır:** derin analiz **2 soru sayılır** (satır `ai_calls`'a eforu `high` ile yazılır; sayım satırın
  eforundan ağırlıklı yapılır, sayım ve ekleme yine tek işlemde). Bugün 2'den az hak kaldıysa anahtar kapalıdır;
  sunucu da "Derin analiz 2 soru sayılır; bugün 1 soru hakkı kaldı" der (429, `deep_cap`), olağan soru sorulabilir.
- Neden mesaj içi efor değil: Sonnet 5.5'te efor bir sistem mesajıyla (beta `mid-conversation-output-config-2026-07-01`)
  mesaj içinde de değiştirilebilir ve önbelleği korur; anahtarsız ortamda canlı denenemediği için kullanılmadı (Açık
  kalanlar). Kod: `src/server/ai/assistant/loop.ts` › `ASSISTANT_DEEP`, sayım `src/server/ai/claude.ts`.

## Nasıl kapatılır

- **Ayarlar › Fotoğraftan okuma'yı kapatmak** Claude'a giden her isteği durdurur: asistan da kapanır (düğme görünür,
  pencere "kapalı" der). Okuma da kapanır.
- **Yalnız asistanı kapatmak:** Vercel'de ortam değişkeni `ASISTAN_KAPALI=1` (yeniden yayın gerekir). Düğme kimseye
  çizilmez, uç 404 döner; fotoğraftan okuma açık kalır.
- İki yol da asistanın kalıcı izinlerini durdurur: sabah işi hiçbir izni çalıştırmaz. Ayarlar › Asistan'daki Asistan anahtarını kapatmak ve
  Deneme modunu açmak da izinleri durdurur. İzinler silinmez, asistan açılınca sürer.
- `ANTHROPIC_API_KEY` yoksa (yerel, önizleme) pencere "Asistan bu ortamda kurulu değil" der.

## Bilgi tabanı

"Nasıl yapılır" soruları panelin belgelerinden (`docs/*.md`) yanıtlanır. Belgeler bölümlere ayrılır, sadeleştirilir
(kod, dosya yolu, işlev adı atılır) ve sunucunun koduna gömülür. Kurulum, tasarım dili ve API ayrıntısı belgeleri
girmez; panelden kaldırılmış ekranlar da girmez (26 Ekim 2026'da kalkan sayım ve sipariş ekranları): onları anan
satırlar düşer, asistan bu ekranlara bağlantı vermez. Belge değişince `npm run asistan:bilgi` ile yeniden yazılır; unutulursa test ve CI'ın "Asistan bilgisi güncel mi" adımı düşer. Atılan kodun çevresindeki boş ayraç, art arda virgül ve yalnız etiketi kalan parçalar da temizlenir; başka belgeye gönderme belgenin adıyla yazılır (`tests/asistan-bilgi-temiz.test.ts`).

**Terimler (TERİM-1, 2 Aralık 2026).** Panelde üzerine gelince açılan terim açıklamaları tek kaynaktan gelir
(`src/lib/terimler.ts`); `npm run asistan:bilgi` bu sözlükten `docs/TERIMLER.md` belgesini de üretir ve belge bilgi tabanına
girer: asistan "geçiş dönemi, çarpan, FIFO, kör sayım nedir?" sorularına ekrandaki açıklamanın aynısıyla yanıt verir.

## Açık kalanlar (teknik)

- **Derin analizin süre bütçesi:** anahtarlı ortamda ilk canlı denemede derin soruların tur sayısı, süresi ve tutarı
  ölçülüp Derin analiz bölümüne yazılacak; 42 / 55 sn ve 12 tur buna göre ayarlanır. "Süre doldu" ile kesilen derin
  soru bugün yine 2 sayılır (satır sorunun başında `high` eforla yazılır; iade için kayıtta ayrı bir alan gerekir).
- **Mesaj içi efor:** beta `mid-conversation-output-config-2026-07-01` ile derin analiz önbelleği bozmadan verilebilir;
  canlı denenmeden kullanılmadı.
- **Gerçek telefonda deneme:** telefon düzeni (alt menü sekmesi, klavye, koyu tema) tarayıcının telefon görünümünde
  denendi; iPhone Safari ve Android Chrome'da elle bakılacak (klavye, ses tanıma izni).

## Dosyalar (teknik)

- Uç: `src/app/api/asistan/route.ts` (GET durum, POST soru; satır satır JSON akışı; 60 sn). Kurallar ve sıra
  `src/server/ai/assistant/handler.ts`: açık mı → aynı köken → oturum → yönetici ya da şubesi olan müdür (değilse 403; müdürün fiş fotoğrafı 400) → gövde şeması (soru ≤ 4000,
  geçmiş ≤ 20 mesaj, soru ve yanıt sırayla) → kapı (anahtar, ayar, günlük sınır) → `ai_calls` "running" (sayım ve
  ekleme atomik; sınır bu arada dolduysa 429) → akış → kayıt.
- Döngü: `src/server/ai/assistant/loop.ts` (Messages API, akışlı, `claude-sonnet-5-5`, `output_config.effort:
  "medium"`, `fallbacks: "default"` + beta `server-side-fallback-2026-07-01`; `thinking`, `temperature` ve zorunlu
  `tool_choice` gönderilmez). Önbellek: araçlar → sabit sistem istemi (`cache_control`) → değişken bağlam (tarih, şube)
  → hafıza (yalnız kaydı olanda, önbellek işaretsiz ayrı blok) → mesajlar (üst düzey otomatik önbellek). Tek istekteki araç döngüsünde asistanın içeriği (düşünme blokları dahil)
  değiştirilmeden geri gönderilir; bütün araç sonuçları tek mesajda, hata `is_error: true` ile. Önceki turlar yalnız
  görünen metin olarak gider: düşünme bloğu taşımadıkları için Sonnet 5.5'in geçmiş denetimi sorun çıkarmaz.
- Araçlar: `src/server/ai/assistant/tool-defs.ts` (MCP'nin on aracı aynen + `panel_rehberi`, `parasut_bekleyenler`),
  `read-tools.ts` (saf: `gun_sonu`, `gunluk_satislar`, `asilpos_durumu`, `menu_durumu`, `vardiya`, `bugun_ozeti`,
  `bekleyen_isler`, `stok_tahmini`; okuyucular dışarıdan verilir), `stok-tools.ts` (saf: `stok_durumu`, `stok_donemi`,
  `stok_hareketleri`; görünüm kuralı sayfalarla tek işlevde, `src/lib/stok-defteri/gorunum.ts`), `isletme-tools.ts` (saf:
  `kasadan_cikanlar`, `komisyon_kanallari`, `gunluk_ciro_kiyas`, `bugunun_icgoruleri`), `op-tools.ts` (işlem araçları ve `islem_rehberi`;
  rehberin girdileri `src/lib/assistant/guides.ts`), `tool-adapter.ts` (zod → `strict: true` araç tanımı; küçük bir
  strict bütçesine (8 araç, 8 isteğe bağlı, 4 birleşim türlü parametre; derlenen dilbilgisinin iç sınırı) önce işlem
  araçları, sonra okuma araçları sığdıkça strict, az karmaşık olan önce; API dilbilgisini reddederse tur strict'siz
  yeniden gönderilir; girdi doğrulama, süre
  sınırı ve aracın iptal sinyali, hata sonucu), `tools.ts` (gerçek okuyucular). Araç sonuçları yalnız veri taşır
  (durum, satırlar); ne söyleneceği sistem isteminde ve aracın açıklamasındadır.
- AsilPOS ve operasyon okuyucuları: `src/server/assistant-reads/index.ts`. Yalnız panelin mevcut okuma işlevleri
  (`loadAsilposDayEnd`, `loadAsilposZTotals`, `loadDayAsilposIkram`, `dailyBranchSalesFrom`, `loadAsilposCard`,
  `loadSoldOut`, `posPendingSummary`, `shiftsOn`, `loadShiftWeek`, `loadToday` ve Bugün'ün kuralları,
  `loadPanelNotifications`, `loadDueReminders`, `loadStockEstimate`); AsilPOS'un yazıcıları (`gun-sonu.ts`, `ingest.ts`,
  `handlePosDay`) içe aktarılmaz. Serbest metinler burada atılır. Strict araç tanımları yapılandırılmış girdinin
  karmaşıklık sınırına sığan önektir; isteğe bağlı alanı çok olan okuma araçları (vardiya, günlük satışlar, stok) sınırın
  dışında kalır, girdileri yine zod'dan geçer.
- Sistem istemi: `src/server/ai/assistant/prompt.ts` (ekranlar `src/components/panel/nav.ts`'ten). Bölümler: yanıt
  kuralları (kısa, telefonda okunur; tablo en çok 4 sütun × 8 satır, sayılar sağa hizalı; rakam yalnız araçtan, kendi
  hesabı kaynağıyla), nasıl çalışır (çok adımlı soruda önce veriyi topla, bağımsız araçlar aynı turda, sonra kısa sonuç
  + gerekçe; örnek araç birleşimleri; belirsizlikte tek kısa soru ya da söylenen varsayım; açık ekran satırının
  anlamı), işlemler (bir yanıtta en çok bir işlem aracı, riskli işte rehber), araç seçimi (hangi soru hangi araç), takip
  önerilerinin biçimi, AsilPOS, ekranlar, kavramlar. İstem **bayt bayt sabittir**: tarih, şube, açık ekran ve efor
  değişken blokta ya da isteğin kendisinde; testi `tests/asistan-gelismis.test.ts`.
- Hafıza: kurallar ve isteğe giren blok `src/lib/assistant/hafiza.ts` (saf), araç `src/server/ai/assistant/hafiza-tool.ts`
  (`hafiza_ekle`), kayıt `src/server/asistan-hafiza.ts`, silme eylemleri `src/server/actions/asistan-hafiza.ts`, Ayarlar'daki liste
  `src/app/panel/ayarlar/asistan-hafiza.tsx`. Testleri `tests/asistan-hafiza.test.ts`, `tests/asistan-hafiza-db.test.ts`.
- Kalıcı izinler: kurallar `src/lib/assistant/kalici-izin.ts` (saf), sabah işi `src/server/kalici-izin.ts`, eylemleri
  `src/server/actions/asistan-izinleri.ts`, Ayarlar'daki liste `src/app/panel/ayarlar/asistan-izinleri.tsx`. Testleri
  `tests/asistan-kalici-izin.test.ts`, `tests/asistan-kalici-izin-db.test.ts`.
- Kapı ve kayıt: `src/server/ai/claude.ts` (`assistantStatus`, `startAssistantCall`, `finishAssistantCall`).
- Ekran: `src/components/panel/assistant/` (düğme ve pencere, güvenli markdown; panel düzenine bir kez eklenir,
  `src/app/panel/layout.tsx`). Açık / kapalı durumu `assistant-open.ts` (alt menünün sekmesi ile asistan ayrı ağaçlarda;
  ikisi bu küçük depoyu paylaşır). Alt menü: `src/components/panel/nav.ts` › `bottomNavFor`, `ASSISTANT_TAB`;
  `bottom-nav.tsx`; sekme yöneticide ve müdürde, `assistantEnabled()` iken (düzen `Sidebar`'a `assistant` verir).
  Masaüstü düğmesinin yeri `src/app/globals.css` › `--assistant-bottom`, telefondaki sayfanın alt payı `--assistant-nav`.
- Bilgi tabanı: `src/lib/assistant/knowledge-build.ts` (derleme), `knowledge-data.ts` (üretilir), `knowledge.ts` (arama).
  TS modülüne gömüldü, çünkü `docs/` klasörü Next'in sunucu işlevinin izine kendiliğinden girmez; gömülü modül pakete
  girer, çalışma anında dosya okunmaz, testler doğrudan kullanır.
- Geliştirme: `AI_REPLAY=1 npm run dev` iken anahtarsız kayıtlı yanıt (`src/server/ai/replay.ts`): soruya göre bir araç
  gerçekten çalışır, yanıt aracın sonucunun kısa özetidir; Claude'a istek gitmez.
- İşlemler: [ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) › Dosyalar (`src/server/assistant-ops/`, onay eylemi
  `src/server/actions/assistant-ops.ts`, kart `src/components/panel/assistant/op-card.tsx`).
- Testler: `tests/asistan-okuma.test.ts` (okuma araçları sahte okuyucularla, işlem rehberinin yolları src/app/panel
  altında gerçek sayfa ve bölüm mü, kataloğun Rehber ve Hariç eylemleri, okuyucu modülünün izin listesi, istem ve
  telefon arayüzü) ve `tests/asistan-okuma-db.test.ts` (`ASISTAN_TEST_DATABASE_URL`: gerçek okuyucular, hiçbir tablo
  değişmez); `tests/panel-asistani.test.ts` (sahte istemciyle istek, döngü, uç, markdown, bilgi tabanı) ve
  `tests/panel-asistani-db.test.ts` (`ASISTAN_TEST_DATABASE_URL`: günlük sınır, kayıt, bekleyen ürünler); işlemler
  `tests/asistan-islemleri.test.ts` (şemalar, kaynak taraması, kart olayı) ve `tests/asistan-islemleri-db.test.ts`
  (`ASISTAN_TEST_DATABASE_URL`: plan → onay → tek kullanım, süre, başka kullanıcı, bayatlık, geri al, her uyarlayıcı).
