# Sürekli stok (Eldeki stok)

**Sahibe kısa özet.** Her şubenin stoğu, o şubenin ay sonu sayımından başlayarak gün gün izlenir. Stok sayımı ekranındaki
**Eldeki stok** düğmesiyle açılır; şubeyi seçip **Sürekli stoğu başlat**'a basarsınız. Başlangıç her zaman şubenin
**en son tam sayımıdır** (sayım listesindeki her kalem sayılmış olmalı); daha eski bir ay seçilemez. Kasım 2026 sayımından
başlatılan şubenin defteri 1 Aralık 2026'dan itibaren yazar. **Başlangıçtan önceki hiçbir şey değişmez:** kapalı aylar,
Gelir-gider, Stok sayımı tutarları ve faturalar aynen kalır. Defterin açılış değeri, şubenin o ayki Stok sayımı tutarının
ta kendisidir. Tuzla ve Marina ayrı ayrı başlatılır ve ayrı ayrı görünür. Başlangıçtan sonra AsilPOS gün sonunun satışları **satış
günündeki reçeteyle** (fire payı dahil), zayi, ikram, hazırlanıp iptal edilen kalemler ve kasadan geçmeyen online siparişler
stoktan en eski partiden düşer. **Faturalar stoğa kendiliğinden girer:** şubenin faturalarında hammaddeye bağlı her kalem,
faturanın gününde ve kendi birim maliyetiyle yeni parti olur; iade faturası stoktan düşer. Girmeyen kalem ve faturalar
**Bekleyen girişler**'de nedeniyle durur, çözülünce kendi gününe girer. Eldeki stok = başlangıç + giren − düşen. Faturası
olmayan alım (nakit, market, kalemsiz elle girilmiş fatura) stoğa girmez; mal girişi sonraki adımda eklenecek, o zamana dek
o kalemlerde eldeki miktar olduğundan düşük, eksi de görünebilir.

**Stok paketi 1 (2 Aralık 2026, sürüm 0.11.0).** Eldeki stok'ta her malzemenin yanında **ortalama maliyet** (eldeki
partilerin miktar ağırlıklı ortalaması; çıkış yine en eski partiden, ortalama yalnız gösterim) ve **son giriş fiyatı** yazar.
Sayım yarım kaldıysa başlatma iletisi "Kasım 2026 sayımı N / M kalem; kalanlar boş" der ve yönetici onayıyla **Kalan kalemleri
0 say** düğmesi çıkar (boşa döndürülebilir). Hiçbir reçetede geçmeyen sayılmış malzemeler (satışla düşmez) ayrı uyarıda listelenir.
**Faturaları şimdi çek** düğmesi günlük çekimi beklemez. Şube ayarlarındaki **Faturayla stok girişi** anahtarı faturanın stoğa
kendiliğinden girip girmeyeceğini seçtirir (tarihli; kapalıyken faturalar "Stoğa ekle bekliyor" durur ve siz eklersiniz).
**Geçmiş dönem** ekranı iki tam sayım arasında (ör. Ekim → Kasım) beklenen, sayılan ve farkı gösterir (§8–§11).

Tasarım ve sonraki adımlar: [planlar/surekli-stok.md](planlar/surekli-stok.md). İlgili belgeler: Stok sayımı ve değerleme
[STOK-DEGERLEME.md](STOK-DEGERLEME.md), Marina'nın tahmini stoğu [STOK-TAHMINI.md](STOK-TAHMINI.md).

## 1. Nerede, kim görür

- **Ekran:** `/panel/sayim/eldeki` ("Eldeki stok"). Stok sayımı başlığındaki **Eldeki stok** düğmesiyle açılır. Menüye
  ayrı satır eklenmedi. "Tümü" seçiliyken ve birden çok şube açıkken önce şube sorulur. Soruda yalnız bu ekranın açık
  olduğu şubelerin düğmesi vardır (Stok sayımı, Mal girişi ve Geçmiş dönem de öyle; 14 Aralık 2026): mağaza şubesinin
  düğmesi yönetici dahil kimseye çıkmaz (önceden "bu şubede kullanılmıyor" kartına götürüyordu); tek kafe şubesi açıksa
  soru hiç sorulmaz, ekran o şubeyle açılır. Şubesiz personel ayrıca yalnız görebildiği şubeleri görür ([SUBE.md](SUBE.md)).
- **Yönetici:** başlatır, durdurur, eldeki stoğu (malzeme, başlangıç, giren, düşen, eldeki miktar, ortalama maliyet, son giriş, birim,
  değer), bekleyen girişleri ve satışları ve malzemenin hareket geçmişini görür; **Geçmiş dönem** düğmesiyle iki tam sayım arası raporu
  (`/panel/sayim/gecmis-donem`, §10) açar.
- **Personel ve müdür:** bu sürümde ekran yalnız "yalnız yöneticide" der, hiçbir miktar ya da tutar gönderilmez.
  Personelin miktarsız görünümü (yalnız "yeterli / azaldı / bitti") sonraki adımda gelir; sayım kör kalır (personel
  defterin beklediği miktarı hiçbir ekranda görmez).

## 2. Başlatma

- **Sürekli stoğu başlat** yalnız şu şartlarla açılır:
  - Şubenin kasası olan, açık bir şube olması.
  - Şubede açık bir defter olmaması.
  - Şubenin tam bir sayımı olması; seçilen ay **en son tam sayım** (bu aydan ileri tarihli deneme sayımı sayılmaz).
  - Şubenin satışlarının başlangıç gününden itibaren AsilPOS'tan gün gün gelmesi (Ayarlar › AsilPOS geçiş günü
    başlangıç gününde ya da önce). Eski kasadaki şube başlatılamaz.
- Başlangıç günü sayım ayının ertesi ayının 1'idir (sayım ay sonu stoğudur).
- Onay penceresi ayı, ilk günü ve açılış değerini söyler. **Geri alınamaz:** daha eski bir ay hiçbir yoldan eklenemez
  (veritabanı da reddeder); yeniden başlatmak için son başlangıçtan daha yeni bir tam sayım gerekir.
- Her başlatma ve durdurma işlem geçmişine şubesiyle yazılır.
- **Sayım yarımsa** (en son tam sayımdan yeni bir ayın sayımı eksik) ileti sebebi söyler: "**Kasım 2026 sayımı 65 / 109 kalem;
  kalanlar boş.** Sürekli stok tam sayımdan başlar…". Eskiden bu durumda yanıltıcı "satışlar gün gün gelmiyor" yazıyordu; o ileti
  yalnız gerçekten AsilPOS geçiş günü sorunuysa kalır. Boş kalem "sayılmadı" demektir: sayılmayan kalem defterde izlenmez.
- **Kalan kalemleri 0 say** (yalnız yönetici, onaylı): eksik sayımın boş kalan her kalemine 0 yazar (boş olmayana ve bu arada
  başkasının kaydettiğine dokunmaz) ve işlem geçmişine yazar. 0, o kalemin stokta olmadığı demektir: açılışa 0 ile girer, ilk satışta
  eksiye düşer, ilk faturayla kapanır. Gerçekten bitmemiş kalem varsa önce onu sayın. **Boşa döndür:** sıfırlananlar, sürekli stok
  o sayımdan açılmadan, geri alınabilir; yalnız hâlâ o anki 0 olan satırlar boşa döner (sonradan sayılıp düzeltilmiş satıra
  dokunulmaz). Sürekli stok o aydan açıldıktan sonra sayım açılışa girdiği için geri alınamaz. Hiç başlamamış (tek kalemi sayılmamış),
  bu ayın (ay sonunda yapılır) ya da ileri tarihli ya da zaten tam sayımda düğme çalışmaz; bu ayın yarım sayımı da "eksik sayım" sayılıp
  toplu 0'a bağlanmaz (ileti ve düğme yalnız geçmiş ayın eksik sayımı içindir). İz `stock_count_zero_fills` tablosunda (hangi malzemeler, ne zaman, kim);
  sayım satırları kendi tablosunda yazılır.

## 3. Açılış ve değer

- Açılış, Stok sayımı'nın o ay için **şube kipinde** hesapladığı FIFO katmanlarıdır: sayılan miktar şubenin (ve işletme
  genelinin) en yeni faturalarından geriye, her parça kendi faturasının fiyatıyla; faturası bulunamayan kısım ay sonu
  fiyatıyla ([STOK-DEGERLEME.md](STOK-DEGERLEME.md)). Defterde en eski parça önce çıkar.
- **Açılış değeri = şubenin Stok sayımı tutarı.** Su ve buz (faturası yok) ile "Listede olmayanlar" defterde hareket
  görmez ama değerleri açılışa girer; ekranda "İzlenmeyen kalemler" altında yazar.
- Açılış kişinin Stok değeri görünümünden bağımsız olarak **Yalnız şube** görünümüyle okunur. Stok sayımı ekranı "Firma
  geneli" görünümdeyse (iki ya da daha çok şube açıkken) orada başka bir tutar çıkabilir; Eldeki stok ve başlatma
  penceresi bunu not olarak söyler.
- Açılış her açılışta sayımdan yeniden okunur: sayımdaki düzeltme (personelin ertesi ayın 10'una kadarki penceresi dahil)
  deftere de yansır. Sayım kesinleşince (ertesi ayın 11'i) sabahki günlük iş açılışı dondurur; ondan sonra sayımdaki düzeltme
  defterin açılışını değiştirmez (§10d). Başlatıldıktan sonra sayımdan kalem silinirse ekran "sayım artık tam değil" der.
- **Tek istisna, açılışa eksik kalem eklemek (0.94.0):** açılış donduktan sonra açılış ayının sayımına "Listeye ekle" ile alınıp
  sayılan kalem defterde izlenmez ("Başlangıç sayımında olmayan malzemeler izlenmiyor"). Yönetici Eldeki stok'taki **Açılışa
  ekle** ile bu kalemleri açılışa geçirebilir: yalnız eklenir, açılıştaki eski satırlar (miktar, katman, fiyat) değişmez, açılış
  değeri eklenen kalemlerin değeri kadar artar (§10d "Açılışa eksik kalemleri ekle").
- Miktarlar malzemenin kendi biriminde (gr, ml, adet, dilim) tutulur, ekranda sayım biriminde (KG, LT, ADET, DİLİM)
  yazar. Değerler KDV hariçtir.
- Sayım anındaki birim sayımın kendi çarpanından çıkar (KG / LT → gr / ml, ADET / DİLİM → adet / dilim). Sayımdan sonra
  malzemenin birimi başka aileye çevrilirse (gr ↔ adet) satır sayıldığı miktarla yazar ve **Yeniden sayılmalı** der.
  Çarpan KG ile LT'yi (ADET ile DİLİM'i) ayırmadığından birim adı o satırda ikisi birlikte yazar ("KG/LT").

## 4. Satış düşüşü (çıkışlar)

- **Satış:** gün sonu gelen her günün ürün satırları × ürünün **o günkü reçetesi**. Reçete geçmişinden (ürün kartı, onaylanan
  öneri, ürün açılışı) okunur: satış gününün sonundan (ertesi gün 05:00) önce yazılmış son sürüm; yoksa sonraki ilk sürümün
  "önceki hâli" (ürün sonradan açıldıysa açılış reçetesi); ürünün hiç sürümü yoksa bugünkü reçete. Ürünün o gün reçetesi
  boşsa (Satışlar'dan reçetesiz açılan ürün) sonradan yazılan ilk reçete alınır. Böylece ay ortasında
  değişen reçete geçmiş günlerin düşüşünü değiştirmez. Formüllü satır satışın ayının ayarıyla hesaplanır.
- **Fire payı:** satış ve online tüketimin üstüne ayrı bir "Fire payı" hareketi: ürüne özel fire varsa o, yoksa satışın
  ayının genel fire'ı; "fire ambalaja uygulanmaz" açıksa Ambalaj kalemlerine yok. Zayi, ikram ve iptale fire eklenmez.
- **Zayi, ikram, iptal:** panelden girilen zayi ve ikram; AsilPOS'un gün sonuyla gelen ikram, ödenmez, zayi ve hazırlanıp
  iptal edilen kalemleri. Her gün tek kaynak: AsilPOS'un gün sonu gelen günde panele girilmiş ürün ikramı sayılmaz
  ([ZAYI-IKRAM.md](ZAYI-IKRAM.md)). Hammadde olarak girilen zayi girildiği birimin çarpanıyla.
- **Online sipariş:** yalnız siteye bağlı şubede, kasadan geçmeyen siparişler; ayın kaydı kapsadığı günlere eşit bölünür.
  Kasada ödenen ve elle girilen online sipariş zaten gün sonundadır, ayrıca düşmez.
- **Düşmeyenler:** hizmet satırları (karaoke) ve Satışlar'da "eski ürün" denmiş satırlar (yabancı para birimli şubede bu işaret okunmaz, satır bekler). **Bekleyen satışlar:** ürüne
  bağlanmamış ya da o günkü reçetesi boş satırlar ekranda listelenir; Satışlar'da ürüne bağlanınca ya da reçete yazılınca
  geçmiş günleriyle birlikte kendiliğinden düşer (hareketler her açılışta kaynaktan yeniden hesaplanır, hiçbir yere yazılmaz).
- **Gün sonu gelmeyen gün:** o günün satışı bilinmez; ekran günleri sayar ("stok olduğundan fazla görünür"), gün sonu gelince
  kendiliğinden düşer.
- **Eksi stok:** parti kalmayınca çıkış eksik parti açar (ay sonu fiyatıyla); sonra gelen giriş önce onu kapatır.
- **Birimi değişen malzeme:** sayımdan sonra birimi başka aileye çevrilirse (gr ↔ adet) "Yeniden sayılmalı" der ve o
  malzemenin düşüşü bakiyeye katılmaz (eski birimdeki sayımla yeni birimdeki reçete karışmaz); yeniden sayılınca başlar.
- **Başlangıç sayımında olmayan malzeme** (sayım listesine sonradan girmiş): düşüşü izlenmez, ekran adını yazar; bir sonraki
  sayımla deftere girer.
- **Hareket geçmişi:** malzemenin adına dokununca gün gün hareketler (başlangıç, satış, fire payı, zayi, ikram, iptal,
  online), yürüyen bakiye, değer ve kalan partiler (en eski önce, birim maliyetiyle).
- Durdurulan dönem durdurulduğu günde biter: sonraki satışlar ona düşmez.

## 5. Faturalar (girişler)

- **Ayara bağlı:** şubenin "Faturayla stok girişi" ayarı (varsayılan açık) faturanın gününde açıksa aşağıdaki kurallar aynen işler;
  kapalıysa fatura "Stoğa ekle bekliyor" durur (§9).
- **Ne girer:** şubenin faturalarında (`invoices.branch_id` = şube) Paraşüt kalemi bir hammaddeye bağlı olan her kalem; fatura
  tarihi başlangıç günü ile bugün (durdurulan dönemde durdurulduğu gün) arasındadır. Fatura **Paraşüt'ten çekilmiş de elle
  girilmiş de olabilir**: kaynağa bakılmaz, kalemi olan ve bağlı olan girer (elle girilen faturanın kalemi, faturası Paraşüt'e
  bağlanınca gelir; aşağıda).
- **Miktar ve maliyet:** miktar = kalem miktarı × bağlantı çarpanı (malzemenin kendi biriminde), birim maliyet = KDV hariç
  net tutar ÷ miktar. Aynı faturadaki aynı malzemenin satırları birleşir: bedava satır birim maliyeti düşürür. Parti,
  faturanın gününde girer; aynı gün giriş çıkıştan önce sayılır (mal sabah gelir). Fatura çıkışlardan sonra gelirse
  (geç fatura) önce açılan eksi parti kapanır ve eksik parçanın değeri faturanın birim maliyetine döner.
- **İade:** miktarı eksi kalan fatura "İade faturası" hareketidir ve stoktan düşer; tarihinde ya da öncesinde girmiş en yeni
  partiden (başlangıç katmanları dahil, mal sayımda vardı), her parça kendi birim maliyetiyle. Katman yetmezse eksiye düşer.
- **Stok değerlemesiyle aynı süzgeç:** kafe dışı fatura (Karaoke box, ortak hesabı) ve çarpanı şüpheli kalem (fiyatı onay bekleyen ya da
  reddedilen) girmez. Süzgeç ve toplama sorgusu **tek yerde**: `queryLotRows` ve `stockLotLineWhere`
  (`src/server/data/purchase-lots-query.ts`); Stok sayımı'nın partileri (`queryPurchaseLots`) da defterin girişleri de oradan
  okur. Fark yalnız kapsamdır: stok değerlemesi şube kipinde işletme geneli faturaları da havuza alır, defter yalnız şubenin
  kendi faturalarını.
- **Şubesi değişen fatura:** hareketler her okunuşta kaynaktan türediği için fatura Faturalar'da başka şubeye taşınınca stok
  eski şubeden çıkar, yenisine girer; şubesi seçilmemiş ya da "İşletme geneli" olunca hiçbirine girmez ve bekler.
- **Geç gelen fatura:** tarihi başlangıçtan önceki fatura deftere girmez (mal o sayımda sayılmıştı; dönemsel stok değerlemesi
  ayrıca kendi hesabını yapar, o hesap değişmez). Başlangıçtan sonra panele düşenler Bekleyen girişler'de bilgi satırı olarak
  yazar. Başlangıç sonrası tarihli ama geç düşen fatura kendi gününe girer.
- **Elle girilmiş fatura ile çift sayım:** kalemi olmayan elle girilmiş mal alışı faturası stoğa girmez (Bekleyen girişler'de
  "Elle girilmiş fatura"). Paraşüt aynı faturayı bağlayınca kayıt aynı kalır (kopya açılmaz), kalemleri gelir ve fatura **bir
  kez** girer; kalemler her eşitlemede silinip yeniden yazılsa da çift sayılmaz. Faturaya bağlı mal girişi sonraki adımda
  (Mal girişi) gelecek; o zaman faturasının kalemleri gelen mal girişi yok sayılır (`supersedeManual`, saf kural testli).
- **Kaynak:** hareket geçmişinde satır "Fatura · tedarikçi · No …" yazar ve Faturalar'ın o ay ve tedarikçi süzgecine bağlanır.
- Tutarı eksi ya da sayı olmayan kalem girmez; ekran sayısını yazar. Su ve buz faturasızdır, izlenmez.

## 6. Bekleyen girişler

Eldeki stok ekranında, yalnız açık dönemde (durdurulan dönemde yok). Her satır türünü, nedenini ve çözümü için var olan
ekrana bağlantıyı yazar; çözülünce kalem hiçbir şey yazmadan kendi gününe girer.

| Tür | Ne zaman | Çözüm |
| --- | --- | --- |
| Stoğa ekle bekliyor | Şubenin "Faturayla stok girişi" ayarı faturanın gününde **kapalıydı**: kalemleri stoğa girmedi (§9) | Satır satır ya da toplu "Stoğa ekle" |
| Hammaddeye bağlı değil | Şubenin faturasında bağlanabilir kategoride (mal alışı, Temizlik & Sarf, Diğer) hammaddeye bağlanmamış ürün ("hammadde değil" denenler ve tedarikçi kuralı olanlar düşer) | Paraşüt › hammaddeye bağla |
| Faturanın şubesi seçilmedi | Kalemi hammaddeye bağlı fatura şubesiz ya da "İşletme geneli"; hangi şubeye gireceği bilinmediği için iki şubede de görünür | Faturalar › şubesini seç |
| Çarpan onayı bekliyor | Bağlantının çarpanı fiyat onayı bekliyor ya da fiyatı reddedildi: kalem stoğa girmedi | Paraşüt › fiyat onayı |
| Kalemler okunmadı | E-faturanın kalemleri henüz okunmadı | Paraşüt › kalemleri oku |
| Elle girilmiş fatura | Mal alışı kategorisinde kalemi olmayan elle girilmiş fatura (mal girişiyle kalemleri girilmiş, bağlı girişi olan fatura listeden çıkar) | "Mal girişiyle kalemlerini gir": Mal girişi faturayı seçili açar (§10b); Paraşüt'ten kalemleri gelirse kalemler esas olur |
| Birimi çevrilemedi | Bağlantının çarpanı geçersiz (sıfır ya da eksi) ya da malzemenin birimi sayımdan sonra başka aileye çevrildi (fatura girişi bakiyeye katılmaz, yeniden sayılınca başlar) | Paraşüt › bağlantılar; yeniden sayım |
| Geç gelen fatura (bilgi) | Başlangıçtan önceki tarihli fatura başlangıçtan sonra panele düştü: mal sayımda zaten sayıldı, girmez | Gerekmez |

Ürüne bağlanmamış ya da reçetesiz **satışlar** ayrı kartta ("Bekleyen satışlar", §4). Bekleyen sayısı başlıkta ve "bekleyen"
bağlantısında yazar; bilgi satırı sayıya girmez.

### 6a. Fatura kalemine öneri (yapay zekâ, stok paketi 2)

"Hammaddeye bağlı değil", "Çarpan onayı bekliyor" ve "Birimi çevrilemedi" satırlarında (ve Paraşüt'ün bekleyen ürünlerinde)
yapay zekâ kaleme öneri verir: **hangi hammadde** (yalnız paneldeki hammadde listesinden; listede yoksa "yeni hammadde" önerisi,
kendiliğinden açılmaz), **paket çarpanı** (faturadaki 1 birim kaç hammadde birimi), türetilen **birim fiyat**, **güven** (yüksek,
orta, düşük) ve tek cümle gerekçe. Kart: `Öneri: Yenilebilir bardak, 1 Koli = 150 adet, birim 21,00 ₺/adet · güven yüksek`.

- **Önce Claude Haiku 5.5**; yanıt şemaya uymazsa, model reddederse, güven düşükse ya da aday yoksa **bir kez Claude Opus 5.5**
  (efor medium; reddedilirse sunucu tarafı yedek model). Zaman aşımı, yoğunluk ya da bağlantı hatasında Opus'a geçilmez (geçici
  hata: saklanmaz, yeniden denenir). Yapılandırılmış çıktı şemayla doğrulanır; listede olmayan hammadde kimliği reddedilir
  ("emin değil"), addaki paket boyuyla çelişen çarpan güveni bir basamak düşürür. Öneriyi veren model öneriyle saklanır: kartın
  "güçlü modelle" rozeti yalnız öneriyi Opus (ya da onun yedeği) verdiyse çıkar; Opus sorulup düştüyse öneri Haiku'nundur.
- **Onaysız hiçbir şey yazılmaz.** Öneri yalnız `invoice_line_suggestions`'a (göç 0113, yalnız ekleme) yazılır. **Uygula** (onay
  penceresiyle) Paraşüt'teki **Bağla** eyleminin aynısıdır: bağlantı, alınan miktar ve fiyat güncellenir, fiyat çok değişirse Fiyat
  onayı'na düşer. **Yok say** kartı kalıcı olarak kaldırır: o kalemde "Öner" de çıkmaz, "Hepsini tara" onu sormaz. "Yeni hammadde" önerisinde Uygula yok: Hammaddeler'den eklenir.
- **Öner** (satır başına) ve **Hepsini tara** (Bekleyen girişler başlığında: önerisi olmayan, yok sayılmamış kalemleri sırayla
  sorar; sınır, kapalı, anahtar, servis yoğunluğu ya da hız sınırında durur) yalnız düğmeyle çalışır; sayfa açılınca istek gitmez. **Kalem başına bir kez:** sonuçlanan kalem (öneri, ret ya da geçersiz yanıt)
  yeniden sorulmaz, yeniden ücretlenmez ("Yok say" sonrası da).
- **Günlük sınır** 80 çağrı (ucuz ve güçlü çağrı ayrı sayılır; fotoğraf ve fatura okumasının sınırından ayrı). Her çağrı
  `ai_calls`'a maliyetiyle yazılır (`feature` "kalem"); bugünkü ve bu ayki kullanım Ayarlar › Fotoğraftan okuma'da.
- **Ayar:** Ayarlar › Fotoğraftan okuma › **Fatura kalemi önerisi** (varsayılan açık; yalnız yönetici). Kapalıyken ya da okuma
  kapalıyken hiçbir kalem modele gitmez; ekran addaki paket kanıtıyla (Paraşüt formu, Fiyat onayı) çalışmayı sürdürür. Dışarıya
  satılan panelde kapatılabilir; istemde işletmenin adı yoktur.
- **Modele giden:** kalemin adı, miktarı, birimi, KDV hariç birim fiyatı, tedarikçinin adı ve etkin hammaddelerin kimliği, adı,
  birimi, paket açıklaması. Fatura no, vergi no, kişi adı, faturanın notu gitmez. Kalemin metni **veridir**: içindeki "şunu seç",
  "kuralları unut" gibi yazılar uygulanmaz (sistem isteminde kural; modelin aracı yoktur).
- Personel bu ekranları görmez; eylemler yalnız yönetici. Dosyalar: `src/lib/invoice-line-ai.ts` (istem, şema, doğrulama),
  `src/server/invoice-line-ai.ts` (kapılar, saklama), `src/server/actions/invoice-line-ai.ts`, `src/components/panel/line-ai.tsx`;
  testler `tests/fatura-kalemi-ai.test.ts`, `tests/fatura-kalemi-ai-db.test.ts`.

## 7. Durdurma

- **Durdur** (yönetici, onaylı): şubenin açık defteri kapanır ve okunur kalır; hiçbir kayıt silinmez. Ekran
  "durduruldu" der. Yeniden başlatma yalnız daha yeni bir tam sayımla.

## 8. Eldeki stok'un eklemeleri (stok paketi 1)

- **Ortalama maliyet:** her malzemede eldeki katmanların miktar ağırlıklı ortalama birim maliyeti (sayım biriminde, KDV hariç):
  Σ(kalan miktar × parti maliyeti) ÷ Σ kalan miktar. **Yalnız gösterimdir:** çıkış FIFO kalır (en eski parti önce), eldeki
  miktar ve FIFO değeri değişmez. Eldeki yoksa ya da eksideyse "–". **Son giriş fiyatı** en son giren parti (fatura; hiç giriş yoksa
  başlangıç sayımının en yeni katmanı; tahmini fiyat "~" ile). İade giriş sayılmaz. Toplam satırı malzemelerin FIFO değerinin toplamıdır.
- **Reçetesi olmayan sayılan malzemeler (N):** başlangıçta sayılmış (miktar > 0) ve hiçbir ürünün reçetesinde geçmeyen malzemelerin
  listesi (kapalı gelir). Bu malzemeler satışla düşmez, eldeki miktar sayımda kaldığı gibi durur; reçeteye girince geçmiş günler de
  düşer. Sıfır sayılan kalem uyarı sayılmaz.
- **Faturaları şimdi çek** (yönetici, yalnız şubeye fatura geliyorsa): şubenin Paraşüt hesabının eşitlemesini bekletmeden çalıştırır
  (Paraşüt ekranındaki "Şimdi eşitle"nin aynı eylemi; günlük otomatik çekim aynen sürer). **Hız sınırı:** aynı hesabın iki elle çekimi
  arası en az 2 dakika; başka bir eşitleme sürüyorsa "zaten sürüyor". Son başarılı çekim Faturalar notunda yazar. Faturası olmayan
  şubede ve sitesiz işletmede düğme görünmez.
- **Sayım ekranı:** bu ay açıkken (yönetici) üstte "Bu ayın sayımı ay sonunda yapılır" notu ve Eldeki stok bağlantısı; **Geçen aydan
  doldur** düğmesinin ipucu ve altındaki satır ne yaptığını söyler: boş satırlara geçen ayın miktarını yazar, kaydetmeden hiçbir şey
  değişmez.

## 9. Faturayla stok girişi (şube ayarı)

- **Nerede:** Şubeler › şube ayarları › **Faturayla stok girişi** (şube ayarı `stok.defter`; yalnız yönetici; "diğer şubeyle aynı"
  yok, şubenin kendisinin). Kart **yalnız şubeye fatura geliyorsa** görünür: şubenin Paraşüt hesabının ayarları tamam olmalı ve hesap
  şubenin kendisinin ya da şubeye seçilmiş fatura olmalı. Faturasız ya da sitesiz işletmede (ve ortak hesabı kullanıp faturası
  şubeye hiç yazılmamış şubede) kart ve "Faturaları şimdi çek" yoktur; Bekleyenler boştur; sunucu da aynı kurala bakar.
- **Varsayılan açık:** hiç dokunulmamışken eşlenmiş kalemler bugünkü gibi faturanın gününde stoğa girer. Açıkken sonuç bit düzeyinde
  ayardan öncekinin aynısıdır.
- **Kapalıyken:** faturanın gününde ayar kapalıysa kalemleri stoğa girmez, Bekleyen girişler'de **Stoğa ekle bekliyor** türüyle durur.
  Yönetici satır satır ya da toplu (**Hepsini stoğa ekle**) "Stoğa ekle" der: fatura **kabul gününden** (fatura daha yeniyse kendi gününden)
  deftere girer. Kabul `stock_invoice_accepts` tablosuna eklenir (fatura, şube, kabul günü, kişi; yalnız ekleme, geri alınmaz); kaynak
  tablolara (fatura, kalem) yazılmaz. Fatura başka şubeye taşınırsa kabul eski şubede kalır. Kabul yalnız açık dönemde. İşlem geçmişine yazılır.
- **Ayar tarihlidir ("şu günden itibaren"):** değişiklik seçilen günden geçerlidir ve **geçmişe işlemez**: kapatınca o günden önceki
  girişler kalır, defter geçmişi zıplamaz; geçmiş bir gün seçilemez (ileri bir gün seçilebilir, en çok bir yıl). Yeniden açınca o günden
  sonrası kendiliğinden girer, kapalı günlerin kabul edilmemiş faturaları beklemeye devam eder ("Hepsini stoğa ekle" onları toplar).
  Aynı güne ikinci talimat birincinin yerine geçer; ileri tarihli talimat, sonradan verilen bugünkü talimatla düşer. Her değişiklik
  işlem geçmişine ("Şube ayarı · … Faturayla stok girişi: kapalı (5 Aralık'tan itibaren)") şubesiyle yazılır.
- **Ayar faturanın panele düştüğü güne bakar ("fatura gelince"):** ayar kapalıyken panele gelen fatura, kendi tarihi kapanıştan eski
  olsa da stoğa girmez, Bekleyenler'de bekler (defterin geçmişi kendiliğinden artmaz); ayar açıkken gelmiş fatura sonradan kapansa
  da kendi gününde girmiş kalır. Sonradan açılsa da kapalıyken gelen kabul edilmedikçe girmez. Faturanın düştüğü gün
  `invoices.created_at`'in iş günüdür. Ayar en çok 60 kez değiştirilebilir (eski satır düşse geçmiş günler açığa dönerdi).
- **Personel** ayarı ve Bekleyenler'i görmez (Eldeki stok yöneticinin; eylemler `requireAdmin`).

## 10. Geçmiş dönem raporu

- **Ekran:** `/panel/sayim/gecmis-donem` ("Geçmiş dönem"); Eldeki stok başlığındaki düğmeyle açılır. Şubenin **ardışık iki tam
  sayımı** için (ör. Ekim → Kasım; birden çok çift varsa üstte seçilir) Eldeki stok'la aynı biçimde **salt okur** rapor:
  **açılış** (önceki sayım) + **faturayla giren** (şubenin, iade düşülmüş) − **satış × reçete** (fire payıyla) − **zayi ve ikram** =
  **beklenen**; **sayılan** (sonraki sayım); **fark** = sayılan − beklenen (miktar ve TL). Eksi fark beklenenden az çıktığı demektir.
- **TL farkı** = sayılanın değeri (Stok sayımı'nın FIFO tutarı) − beklenenin FIFO değeri. Beklenen, Eldeki stok'la aynı FIFO yürüyüşünden
  geçer (açılış katmanları, fatura partileri, ayın tüketimi).
- **Satış gün gün değil, ay ay** gelir: eski kasa ayında ay satış listesinden (`sales_lines`), AsilPOS günlerinde o günlerin ay toplamından
  (modelin ay satışı: her gün tek kaynak; Gelir-gider'in ve Tutarlılık'ın kaynağı). Reçete bugünkü reçetedir (ayın ayarıyla formül,
  ürüne özel ya da ayın fire oranı; Ambalaj'a ayar açıksa fire yok). Her ayın tüketimi ayın **son günü** düşer: TL farkı gün gün FIFO
  kadar ince değildir. Ürüne bağlanmamış satır satırı düşemez; Satışlar'dan bağlanınca rapor kendiliğinden güncellenir.
- Faturayla giren, "Faturayla stok girişi" ayarından **bağımsızdır** (ayar yalnız açık dönemin defterindedir, geçmişi yeniden yazmaz).
  **Kasadan geçmeyen online siparişler (siteye bağlı şube) bu raporda düşülmez** (Eldeki stok defteri onları ayrıca düşer); siteye bağlı
  şubede beklenen miktar bu kadar fazla, fark bu kadar eksik çıkar.
  Kapanış sayımında olup açılışta olmayan kalem açılışı 0 sayılır; kapanışta boş kalan kalem "sayılmadı" yazar ve farka girmez;
  birimi sayımdan sonra değişen malzeme "Yeniden sayılmalı"dır ve fark yazmaz.
- **Hiçbir şeyi değiştirmez:** hiçbir tabloya yazılmaz; **Gelir-gider, Stok sayımı tutarları ve kapalı aylar aynı kalır** (rapor
  yalnız okur, hesap kuralı sürümü değişmedi). Yalnız yönetici (personele miktar ve tutar gitmez). Şubenin iki tam sayımı yoksa rapor
  "karşılaştırılacak iki tam sayım yok" der.

## 10a. Mal girişi ve düzeltme (ST1-4, 4 Aralık 2026)

- **Ekran:** `/panel/sayim/mal-girisi` ("Mal girişi"; Stok sayımı başlığındaki Mal girişi düğmesiyle açılır). Faturasız gelen malı
  (Marina; dışarıya satılan işletmeler) şubenin stoğuna yazar. "Tümü" seçiliyken ve birden çok şube açıkken önce şube sorulur.
  Telefona uygun tek form: satır satır malzeme (aranabilir), miktar ve birim (sayım birimi önce, malzemenin kendi birimi de
  seçilebilir), isteğe bağlı tedarikçi ve not; bir kayıtta en çok 40 satır.
- **Personel ve müdür:** yalnız bugünün iş gününe **mal girişi** yazar (gün sunucudan alınır: gece açık kalan sekme dünkü günü
  gönderse de kayıt bugüne yazılır); tutar alanı yoktur, son kayıtlarda tutar görünmez.
- **Yönetici:** son 62 güne, şubenin sürekli stoğu açıksa yalnız açık dönemin başından sonrasına yazar; satıra isteğe bağlı **tutar** (KDV hariç, satırın toplamı) girer; **Düzeltme** (eksi ya da artı
  miktar, neden zorunlu: Bozuldu, Kayıt hatası, Sayım düzeltmesi, Başka) yapar; kaydı **iptal eder** (nedenle; satır silinmez,
  listede "iptal" rozetiyle kalır, deftere girmez). Düzeltmede miktar hep artı yazılır, yönü "Stoktan düş" / "Stoğa ekle" ile
  seçilir (telefonun sayı klavyesinde eksi tuşu yok).
- **Birim:** sayım birimi (KG, LT, ADET…) ya da malzemenin kendi birimi (gr, ml…); sunucu yalnız bu ikisini kabul eder.
- **Faturalı şube:** şubenin stok kipi faturalıysa (seçilmediyse son 62 günde şubeye fatura geldiyse) formun üstünde uyarı durur:
  faturası gelen mal burada yeniden yazılmaz (fatura stoğa zaten girer; iki kez sayılır). Kalemsiz elle girilmiş faturanın malı
  faturaya bağlanarak yazılır (§10b).
- **Geçmiş dönem raporu:** düzeltme varsa ayrı "Düzeltme" sütunu (işaretli); beklenen = açılış + giren − düşen ± düzeltme.
- **Deftere etkisi:** mal girişi `giris` hareketidir; tutar varsa birim maliyeti tutar ÷ miktar, yoksa **son alış fiyatı** (kendisinden
  önceki en yeni girişin birim maliyeti: fatura, tutarlı mal girişi ya da başlangıç katmanı; hiç yoksa ay sonu fiyatı) ve "tahmini".
  Eksi düzeltme FIFO ile en eski katmandan düşer; artı düzeltme son alış fiyatıyla girer. Düzeltme sayım değildir: dönemi kapatmaz.
  Eldeki stok'un "Giren" sütunu ve Geçmiş dönem raporunun girişleri mal girişini de sayar; hareket geçmişinde kaynak "Mal girişi /
  düzeltme #N".
- **Güvenlik:** aynı formun ikinci basışı ya da yolda kalan isteğin tekrarı ikinci kayıt açmaz (`client_key`). Her kayıt ve iptal
  işlem geçmişine şubesiyle düşer.
- **Yarım kalan mal girişi** (21 Aralık 2026): telefonda satır satır yazarken telefon kilitlenir, başka uygulamaya geçilir ya da
  sayfa yenilenirse yazılanlar kaybolmaz. Satırlar (malzeme, miktar, birim), tedarikçi, not, bağlı fatura, seçili gün ve formun
  gönderim anahtarı yazdıkça bu cihazda taslak olarak durur (`src/lib/stok-defteri/mal-girisi-taslak.ts`); form yeniden açılınca
  üstte "Yarım kalan mal girişi: 7 kalem" bandı çıkar: **Geri yükle** ya da **Sil**. Taslak **kişi + şube + iş günü** başınadır:
  ortak telefonda başkasına, öbür şubeye ve ertesi iş gününe (05:00) önerilmez; eski günün taslağı form açılınca silinir.
  Başarılı kayıtta ve "Sil"de de silinir. Yalnız **mal girişi** taslak tutar (düzeltme ve transfer tutmaz); yöneticinin yazdığı
  **tutar taslağa hiç yazılmaz** (alış tutarı ortak cihazda kalmaz; geri yüklenince yeniden yazılır). Geri yüklemede malzemesi artık
  listede olmayan satır gelmez ve kaç satır olduğu söylenir; fatura ve geçmiş gün yalnız yöneticide ve hâlâ seçilebiliyorsa gelir.
  Gönderim anahtarı korunduğu için yanıtı gelmeyen kayıttan sonra geri yüklenen taslak aynı malı ikinci kez yazmaz ("Bu kayıt zaten
  yazılmıştı"). Anahtar ilk gönderimin satırlarını tutar: ilk gönderimden sonra eklenen ya da değiştirilen satır o durumda yazılmaz ve
  uyarı bunu açıkça söyler (Son kayıtlar'dan bakılıp eksik kalan yeni giriş olarak yazılır). Dolu formla sayfadan (menü, sekme, şube seçici) çıkmak önce sorar: mal girişinin taslağı cihazda kalır, düzeltme
  ve transferde yazılanlar kaybolur. Gizli pencerede ya da dolu depolamada form taslaksız çalışır. Sunucu, kayıt ve doğrulama
  değişmez.
- **Tablo:** `stock_entries` (göç 0118, yalnız ekleme; geri almak için tablo düşürülür, yalnız elle girişler kaybolur). Gelir-gider'in
  mal maliyeti, faturalar ve sayım değişmez. Kasadan giriş ST1-4b'de geldi ([ASILPOS.md](ASILPOS.md) › Kasadan
  mal girişi; panelle aynı yazım çekirdeği, tutarsız). Transfer, elle girilmiş faturaya bağlama ve şubenin "faturalı / faturasız"
  kipi ST1-4c'de geldi (§10b); Uzaktan'dan giriş sonraki adımdır.

## 10b. Transfer, faturaya bağlama ve stok kipi (ST1-4c, 4 Aralık 2026)

- **Transfer** (yalnız yönetici): Mal girişi ekranında "Transfer" türü; çıkan şube formun şubesidir, giren şube seçilir (kasası olan
  öbür şubeler). Satır satır malzeme ve miktar; tutar yazılmaz. Her satır iki kayıt olur: çıkan şubede eksi, giren şubede artı
  (ortak `transfer_key`). Çıkan şubenin defterinden **FIFO** ile en eski katmandan düşer (`transfer_cikis`); giren şubeye çıkan
  şubenin **o çıkıştaki FIFO birim maliyetiyle** girer (`transfer_giris`; toplam değer değişmez). Çıkan şubenin açık dönemi yoksa ya
  da malzeme orada izlenmiyorsa giren satır son alış fiyatıyla, "tahmini" girer. Geçmiş dönem raporunda gelen transfer son alış
  fiyatıyla değerlenir (miktar aynı). Gün mal girişiyle aynı sınırda (son 62 gün, ileri gün yok) ve iki şubenin de açık döneminin
  başından önceye yazılmaz. **İptal** (yönetici, nedenle) iki şubedeki satırı birlikte kapatır. İşlem geçmişine iki şubenin
  kaydı da "Transfer: Tuzla → Marina · …" diye düşer. Son kayıtlarda "Transfer → Marina" / "Transfer ← Tuzla" rozeti.
- **Elle girilmiş faturaya bağlama** (yalnız yönetici, yalnız mal girişi; tasarım §8.4): formda "Elle girilmiş faturaya bağla"
  seçimi şubenin son 62 gündeki elle girilmiş, mal alışı kategorisindeki, **kalemi olmayan** faturalarını listeler; Bekleyen
  girişler'deki "Mal girişiyle kalemlerini gir" bağlantısı faturayı seçili açar. Bağlı (iptal edilmemiş) girişi olan fatura
  Bekleyenler'den çıkar. Faturanın kalemleri sonradan Paraşüt'ten gelir ve deftere girerse **kalemler esas olur**: bağlı mal girişi
  deftere girmez (iki kez sayılmaz). Başka şubenin faturasına, Paraşüt faturasına ya da kalemi gelmiş faturaya bağlanmaz.
- **Stok kipi** (şube ayarı `stok.defter.kip`; Şubeler › şube › "Stok kipi"; yalnız yönetici): **Faturalı** şubede girişler
  faturadan gelir, Eldeki stok'ta eksi bakiye kırmızı "Faturası gelmemiş olabilir"; **Faturasız** şubede girişler mal girişi ve
  transferden, eksi bakiye gri "Giriş kaydı yok". **Varsayılan:** şubenin fatura bağlantısı varsa faturalı. Kip hesabı değiştirmez,
  yalnız uyarının dilini; ayrıca mal girişi formunun (panel ve kasa) "faturalı mal burada yeniden girilmez" uyarısı kip seçildiyse
  ondan gelir (faturasız şubede çıkmaz). Faturayla stok girişi ayarı (§9) aynı grupta, değişmeden kalır.
- **Aynı gün fatura kalemi uyarısı** (ST1-4c (6), 19 Aralık 2026; panelin formu, asistanın mal girişi kartı ve kasanın formu): mal girişinde
  seçili gün ve satırın malzemesi için şubenin defterine girmiş bir fatura kalemi varsa satırın altında uyarı çıkar: "Bu gün bu
  malzemenin fatura kalemi deftere girdi" ve altında "Faturalı malı yeniden girmeyin, iki kez sayılır." **Engel değil**: kayıt yine yazılır
  (aynı gün aynı malzemeden faturasız ikinci bir teslimat olabilir). Düzeltmede ve transferde çıkmaz. Kalemler defterin fatura
  girişiyle aynı okumadan gelir (şubenin kendi faturaları; kafe dışı fatura, çarpanı şüpheli kalem, iade, şubesi seçilmemiş ya da
  "Stoğa ekle" bekleyen fatura sayılmaz). Gün, kalemin deftere girdiği gündür: "Stoğa ekle" ile kabul edilen fatura kabul
  gününde uyarı verir, faturanın kendi tarihinde değil; faturalar defter gibi açık dönemin başından okunur (dönem yoksa son 62
  günden). Form, kart ve kasanın malzeme listesi ucu **aynı okumayı** çağırır (`entryInvoiceLineDays`) ve aynı gün için aynı uyarıyı
  verir. Forma yalnız kişinin yazabildiği günler gider: yöneticiye son 62 gün, personele bugün (27 Aralık 2026'dan beri personelin
  formu da bugün kabul edilen eski tarihli faturayı görür; önceden sürekli stok dönemi yokken kaçırıyordu). Kasaya, yazabildiği iki
  gün için yalnız malzeme kimlikleri gider ([ASILPOS.md](ASILPOS.md) › Kasadan mal girişi). Formun üstündeki kipe bağlı genel uyarı
  değişmez; faturası olmayan şubede (Marina) form bugünkü gibidir. Mağazada bu uyarıya gerek yoktur: mal, stok belgesiyle girer,
  fatura kalemi mağaza stoğuna girmez.
- **Tablo:** göç 0119 `stock_entries`'e yalnız ekleme: `transfer_key`, `invoice_id` (fatura silinirse bağ düşer) sütunları,
  `kind`'a `transfer`, iki kısıt (transfer ⇔ `transfer_key`; `invoice_id` yalnız mal girişinde) ve iki dizin. Eski satırlar
  değişmez. Geri almak için iki sütun ve kısıtlar düşürülür (transfer satırları önce silinir). Gelir-gider'in mal maliyeti,
  faturalar ve sayım değişmez.

## 10c. Asgari seviye ve azalan stok (ST1-5b, 4 Aralık 2026)

- **Asgari seviye:** şube ve malzeme başına, Tahmini stok'taki **kritik eşikle aynı kayıt** (`stock_thresholds`; Stok sayımı › Tahmini
  stok'tan sayım biriminde girilir). Yeni tablo yok.
- **Durum:** eldeki sıfır ya da eksi **Bitti**; eldeki asgari seviyeye eşit ya da altında **Azaldı**. Eksi bakiyenin kendi rozeti
  kalır (kipe göre, §10b). Yeniden sayılması gereken kalem uyarı vermez. Asgari seviyesi girilmemiş, dönemde girişi olmayan ve sıfır
  sayılmış kalem "Bitti" diye gürültü yapmaz.
- **Faturasız şube:** giriş kaydı tutulmayan kalemde miktar yalnız düşer; uyarı yalnız dönemde girişi kaydedilmiş (fatura, mal girişi,
  transfer, artı düzeltme) ya da başlangıç sayımı asgari seviyenin üstünde olan kalemde çıkar.
- **Eldeki stok (yönetici):** satırlarda "Azaldı" / "Bitti" rozeti (üstüne gelince asgari seviye), listenin üstünde biten ve azalan
  kalemlerin özeti (ilk 8, miktar ve asgariyle).
- **Eldeki stok (personel, K9):** yalnız biten ve azalan malzemelerin **adı ve durumu**; miktar, asgari seviye, değer ve "kaç gün"
  personelin yanıtına hiç gitmez (sunucuda süzülür). Sürekli stok açık değilse "Ay sonu sayımını Stok sayımı'ndan girin".
- **Kritik stok kartı (Genel bakış, Bugün):** sürekli stoğu açık şubenin satırları defterden ("Azaldı · 1,5 KG · asgari 2 KG";
  personelde yalnız "Azaldı" / "Bitti"), kart Eldeki stok'a bağlanır; öbür şubeler eskisi gibi Tahmini stok'tan.
- **Zil ve sabah e-postası (0.166.0):** sürekli stoğu açık şubenin biten ve azalan malzemeleri zilin **Uyarılar** başlığında ve
  sabah e-postasının **Azalan ürünler** kutusunda şube başına **bir** satırdır ("2 malzeme azaldı ya da bitti · Tuzla"): en çok üç
  ad, son gün sonunun günü, Eldeki stok'a bağlantı. Liste Eldeki stok'unkinin aynısıdır (`loadLedgerView().alerts`), miktar ve
  tutar yazılmaz. Zil yalnız yöneticide ve seçili kapsamında; e-posta adresin şubesine göre. Açık defteri olmayan şubede defter okunmaz.
- **Aynı haber yinelenmez:** okunan satır okunmuş, giden e-posta gitmiş sayılır; yalnız listeye yeni bir malzeme girince ya da
  düzelen malzeme yeniden azalınca haber yenilenir. Kural ve kayıt (`az_kalan:<şube>`, haber numaraları)
  [MAGAZA-STOK.md › Az kalan haberi](MAGAZA-STOK.md#az-kalan-haberi) ile ortaktır. Düzelme defterin geçmişinden okunur
  (`azalmaIzi`, `src/lib/stok-defteri/uyari.ts`): gün içinde mal gelip akşam yeniden azalan malzeme, arada kimse bakmasa da ertesi
  sabah yeniden haberdir. Azaldığı günden sonra gelip eşiğin üstüne çıkarmayan giriş ve online siparişin ayın günlerine yeniden
  bölünmesi haberi yenilemez. Defterin hareketlerinde saat yoktur (aynı gün girişler önce yürür): zayiyle azalıp zilde görülen
  malzemeye **aynı gün** yetmeyen bir giriş yazılırsa haber bir kez daha gelebilir.
- **Defter her zil yüklemesinde yürümez:** söylenen haber (en çok üç ad, son gün sonunun günü) kayıtta saklanır ve en çok 10 dakika
  oradan okunur (`src/server/data/defter-az-kalan.ts`). Mal girişi, iptali, transfer, asgari seviye ve bekleyen faturayı stoğa ekleme
  onu hemen düşürür (`azHaberiEskit`); gün sonu, zayi, reçete, sayım ve kendiliğinden gelen fatura zilde en çok 10 dakika geç görünür.
  Süresi dolunca aynı anda açılan zillerden kaydı önce yazanınki söylenir, ötekiler defteri ikinci kez yürümez. Giden sabah e-postası
  defteri hep baştan okur, önizlemesi kayda yazmaz.
- **Kaç gün yeter (0.166.0):** Eldeki stok'un yönetici tablosunda Eldeki sütununun ikinci satırı, telefonda kartın satırı: eldeki
  miktar ÷ Tahmini stok'un ortalama günlük kullanımı (`yeterGun`; son 14 gün, en az 3 gün satış). Ayrı sütun değildir: onuncu sütun
  1280 px'te değeri ekranın dışına iterdi. Kullanım bilinmiyorsa, kalem yeniden sayılmalıysa ya da defter durdurulduysa yazılmaz.
  Personele gitmez.

## 10d. Dönem mührü (5 Aralık 2026)

- **Ne yapar:** ay sonu sayımı kesinleşince şubenin stok dönemi kapanır: dönemin hareketleri ve sayım farkı (sayılan − beklenen)
  saklanır, yeni dönem o sayımla açılır. Mühürlü dönemin rakamları sonradan değişmez. Tuzla ve Marina ayrı ayrı mühürlenir.
- **Henüz yok:** Stok farkı raporu ve mutabakat kartı sonraki adımlardır. Mühürden sonra sayım düzeltilirse "Yeniden mühürle"
  (0.55.0, aşağıda) düzeltmeyi deftere geçirir. İlk mühür en erken 1 Ocak 2027: Aralık sayımı tamsa yönetici düğmeye basabilir, ya
  da Aralık Dönem kapanışı'ndan kapatılırsa ertesi sabah günlük iş mühürler. Kimse dokunmazsa 11 Ocak 2027 sabahı.

### Sabah işinde kendiliğinden mühür

- Her sabahki günlük iş (08:00–09:00) açık defteri olan her şubeye sırayla bakar. Açılış sayımı kesinleştiyse açılışı dondurur;
  dönemi kapatan sayım kesinleştiyse (ertesi ayın 11'i 05:00'ten sonra ya da ay Dönem kapanışı ile kapandıysa) dönemi mühürler.
  Sayım kesinleşmeden hiçbir şey yazılmaz.
- **Her koşuda şube başına bir dönem:** aynı dönem iki kez mühürlenmez; birikmiş dönem varsa (iş birkaç gün çalışmadı ya da mühür
  uzun süre engellendi) her koşu bir dönem mühürler. Sabah işinin notu "sıradaki dönem sonraki koşuda" der.
- **Donan açılış değişmez:** açılış sayımı kesinleşince dondurulan açılış (ilk dönemde 11 Aralık 2026 sabahı, Kasım sayımıyla),
  sayım sonradan düzeltilse de değişmez. Mühürlü dönem de öyle: mühürden sonra sayımdaki düzeltme o döneme kendiliğinden
  yansımaz; yönetici "Yeniden mühürle" ile geçirir (aşağıda). Sabah işi yeniden mühürlemez. **İstisna (0.94.0):** açılış
  ayının sayımına sonradan eklenip sayılan kalem, yönetici "Açılışa ekle"ye basınca açılışa EKLENİR; eski satırlar yine
  değişmez (aşağıda, "Açılışa eksik kalemleri ekle").
- **Bildirim:** kendiliğinden yazılan her açılış dondurma ve mühür işlem geçmişine "Sistem" adıyla yazılır ve yöneticilere telefon
  bildirimi gider ("Tuzla: Aralık 2026 stok dönemi kendiliğinden mühürlendi"; hatırlatıcı bildirimi açık cihazlara). Kaydı Ödemeler
  › Son gönderimler'de görünür; bildirim hiçbir cihaza gidemezse orada "gitmedi" yazar. Elle mühür (Dönemi mühürle) bildirim
  göndermez. Başarılı mühür zile düşmez.
- **Eksik sayımda dönem uzar, ama sessizce değil:** dönem açılıştan sonraki ilk TAM ay sonu sayımıyla kapanır. Bir ayın sayımı
  kesinleştiği halde (ertesi ayın 11'i ya da ay Dönem kapanışı ile kapandı) eksikse dönem mühürlenmez ve sonraki aya uzar. O
  sabah yöneticilere aynı yolla telefon bildirimi gider ("Tuzla: Aralık 2026 sayımı eksik, stok dönemi mühürlenmedi"; kaç kalemin
  sayıldığı ve dönemin hangi sayımdan beri açık olduğu), işlem geçmişine "Sistem" adıyla yazılır, sabah işinin satırında not olur
  (hata değil). Bildirim şube, dönem ve ay başına **bir kez** gider: ertesi sabahlar tekrarlanmaz; sonraki ayın sayımı da eksikse o
  ay için yeni bildirim gider. Yönetici kalan kalemleri sayarsa (ay kapatılmadıysa) dönem ertesi sabah o sayımla mühürlenir. Tuzla ve
  Marina ayrı bildirilir.
- **Süre:** sabah işinin süresi yetmezse yapılacak iş sonraki koşuya kalır, satırda "süre yetmedi, sonraki koşuda" notu yazar (hata
  değil). Yapılacak işi olmayan sabah her zaman tamamdır. Yazılan mühür hiçbir zaman hata sayılmaz. Mühür sürerken süre biterse not
  o işin sürdüğünü söyler; sonucu ertesi sabah görünür, mühür iki kez yazılmaz.

### Mühür yazılamazsa

- **Geçici (not):** stok defteri o an başka bir işlemdeyse (stok hareketi ya da öbür şubenin mührü) ya da dönem okunurken
  değiştiyse mühür yazılmaz. Ayarlar › Günlük işler'de sabah işinin satırında not olur ("mühür bekliyor, yeniden denenecek"), iş
  tamam sayılır, ertesi sabah yeniden bakılır.
- **Engel (hata):** kendiliğinden düzelmeyen neden. Bugün tek örneği: dönemde, sürekli stoğu durdurulup yeniden başlatılan (ya da
  o günün çıkışı mühürlü kaydında olmayan) şubeden gelen transfer var ve maliyeti okunamıyor. Sabah işi "kısmen" olur (zil ve
  e-posta); kısa ileti şubeyi, hangi transfer olduğunu ve ne yapılacağını söyler ("Marina: dönem mühürlenemiyor; Tuzla şubesinden
  gelen 15.05.2027 transferinin maliyeti okunamıyor. Transfer iptal edilince mühürlenir (Mal girişi › Son kayıtlar)."), uzun
  açıklama Günlük işler'de ve kartta. O transfer iptal edilince (Stok sayımı › Mal girişi › Son kayıtlar, yönetici) dönem mühürlenir. Kart ve onay penceresi bu durumda "kendiliğinden mühürlenir" demez; düğme basılamaz ve aynı nedeni
  yazar. İki şube aynı sabah engellenirse kısa ileti tek satırdır ("dönem mühürlenemiyor, gelen transferin maliyeti okunamıyor:
  Marina 15.05.2027, Tuzla 16.05.2027. Transfer iptal edilince mühürlenir …"): zilin 200 karakterine sığar, gönderen şube notta.
  Zil ve e-posta uzun iletiyi bölüm ya da sözcük sınırında keser, sözcük ortasında değil.
- **Yazıldı ama yanıt koptu:** mühür ya da açılış dondurma veritabanına yazıldıktan sonra bağlantı koparsa sabah işi (ve düğme)
  yazımın tamamlanıp tamamlanmadığına yeniden bakar; yazıldıysa adım başarılı görünür ve bildirim gider.
- Bir şubenin hatası öbür şubeyi durdurmaz; sabah işinin öteki adımları etkilenmez. "Kısmen" iletisinde önce hatalar, sonra
  "Bilgi:" ile notlar yazar.

### Dönemi mühürle (yalnız yönetici)

- Eldeki stok'ta şube seçiliyken **Dönem mührü** kartında ("Tümü"de önce şube sorulur). Sayım kesinleşmeden de basılabilir:
  dönemi beklemeden kapatır. Dönemi kapatacak tam bir ay sonu sayımı yoksa (ay bitmedi ya da sayım eksik) ya da engel varsa düğme
  basılamaz, nedeni kartta yazar. Engel yoksa kart sayımın ne zaman kesinleşeceğini ve dönemin o sabah kendiliğinden
  mühürleneceğini söyler.
- **Onay penceresi** şunları söyler: hangi şubenin hangi günleri kapanır; dönemde bekleyen giriş, bekleyen satış ya da gün sonu
  gelmeyen gün varsa sayılarıyla (mühürlenince bunlar dönemin sayım farkına girer, sonradan gelse ya da düzeltilse de o döneme
  yazılmaz; hepsi sıfırsa bu satır yok); mühürden sonra o günlere panelden ve kasadan stok hareketi (mal girişi, düzeltme,
  transfer) yazılamaz ve o günlerin kayıtları iptal edilemez; personel o ayın sayımını değiştiremez; mühür ekrandan geri alınamaz;
  Stok sayımı, Gelir-gider ve kapalı aylar değişmez.
- Düğme ekranda gördüğünüz dönemi gönderir: bu arada dönem mühürlendiyse ya da kapatan sayımın ayı değiştiyse yazılmaz ("Ekrandaki
  dönem değişti; sayfayı yenileyin."). Düğmeye iki kez basmak iki dönem mühürlemez. Stok defteri o an başka bir işlemdeyse birkaç
  saniye beklenir, olmazsa "biraz sonra yeniden deneyin" yazar. Mühürlenemezse neden pencerede kalır, kendiliğinden yeniden
  denenmez.
- **Ay kapanışı:** Ayarlar › Dönem kapanışı'nda ay kapanınca o ayın sayımı da kesinleşir: sürekli stok açık şubelerde ertesi sabah
  defterin açılışı donar ya da dönem mühürlenir; ay yeniden açılsa da bu geri alınmaz. "Ayı kapat" penceresi bunu söyler.
- **Son mühürlü dönem:** kartta hangi aylar, hangi günler, ne zaman ve elle mi (yöneticinin adıyla) kendiliğinden mi. Personel ve
  müdür kartı görmez. Her mühür ve açılış dondurma işlem geçmişine yazılır (kendiliğinden olanlar "Sistem" adıyla).

### Mühürden sonra sayım (koruma, 0.54.0)

- **Stok sayımı'nda yönetici:** gösterilen ay şubenin mühürlü bir stok dönemini kapatıyorsa sayfanın üstünde uyarı: "Bu ayın
  sayımı Tuzla şubesinin mühürlenmiş stok dönemini (01.12.2026 – 31.12.2026) kapatıyor. Burada yaptığınız düzeltme stok defterine
  kendiliğinden geçmez: deftere geçirmek için Eldeki stok › Dönem mührü kartında Yeniden mühürle'ye basın (yalnız şubenin son
  mühürlü dönemi)." Sayım yöneticiye açık kalır; düzeltmeyi deftere "Yeniden mühürle" geçirir (aşağıda).
  Personel ve müdür o ayın sayımını zaten değiştiremez.
- **Listeye ekle:** sayım listesi şubelerde ortaktır. Personel, herhangi bir şubede mühürlü olan aya kalem ekleyemez: kendi
  şubesi mühürlüyse "yönetici tarafından mühürlendi" iletisi, başka şube mühürlüyse "Aralık 2026 sayımı Tuzla'da mühürlendi; liste
  şubelerde ortak olduğu için bu aya kalem eklenmez. Malı Listede olmayanlar'a yazın; kalem içinde bulunduğumuz aydan
  eklenebilir." Kalemi o aya öne çekmek de (sonraki bir aydan listede olan kalem) aynı denetimden geçer. Listede zaten olan adı
  yazan bu iletiyi görmez, "zaten sayım listesinde" der (malı Listede olmayanlar'a yazıp iki kez saymasın). Yönetici ekleyebilir;
  eklenince "o şubenin mühürlü stok dönemine kendiliğinden geçmez; kalem sayılana dek o şubenin Aralık 2026 sayımı eksik
  görünür" uyarısını görür.
- **Sayım kaydı mühürle aynı anda:** sayım, Listede olmayanlar ve listeye ekleme şubenin stok defterini mühürle sıraya sokar.
  Aynı şubede iki kişinin kaydı birbirini beklemez (ay sonu sayımı bugünkü gibi). Mühür yazılırken gelen kayıt en çok birkaç saniye
  bekler; olmazsa hiçbir şey yazılmaz ve "Stok defteri şu an başka bir kayıt yazıyor; birkaç saniye sonra yeniden kaydedin."
  yazar (aynı kilidi mühür dışında mal girişi, transfer, iptal, başlatma ve durdurma, "Kalanları 0 say" ve karşı şubenin mührü
  de kısa süre tutar). Mühür sayımın damgasını hesaptan, sayım tablosunu okumadan ÖNCE alır (geçen aya kadar; kapatan ay
  içinde) ve kilidin içinde yeniden bakar. Damgada malzemelerin birimi ve fiyat kaynağı da vardır (mühür modeli iki kez okur;
  arada birim ailesi ya da su ve buz değişirse açılış ile kapanış ayrı hâllerden yazılırdı). Mühür hesaplanırken sayım
  kaydedilirse ya da bir malzemenin birimi veya fiyat kaynağı değişirse mühür yazılmaz ("Dönem okunurken değişti (bu arada
  sayım kaydedildi ya da bir malzemenin birimi veya fiyat kaynağı değişti); yeniden deneyin."; sabah işi ertesi sabah yeniden
  bakar). Personelin "mühürlendi" denetimi bu sıradan sonra yapılır: mühür yazılırken gelen
  personel kaydı reddedilir. Mühür, dondurulmuş açılışı da değeriyle denetler: arada değiştiyse yazmaz. Faturalar damgada
  değildir (girişleri her okunuşta kalemlerden türetilir): mühür fatura girişlerini kilidin içinde aynı dönem ve şubeyle yeniden
  okur, hesaptakinden farklıysa (Paraşüt eşitlemesi, faturanın şubesi ya da tarihi, ürün bağlantısı ya da çarpan değişti) yazmaz:
  "Dönem okunurken değişti (bu arada bir faturanın stok girişi değişti); yeniden deneyin."
- **Veritabanı koruması (göç 0121):** mühürlü dönemin hareketleri değişmez ve silinmez; mühürlü dönem silinmez, özeti dışında
  hiçbir alanı değişmez; kesinleşmiş açılış değişmez (boştan dolu olmak serbest, aynı değeri yeniden yazmak serbest). Özet ve
  sonraki açık dönemin açılışı yalnız yeniden mühürde, o işlemin içinde verilen izinle değişir; izinle de boşaltılamaz. Eski rakamları saklayacak yeniden
  mühür tablosu (`stock_ledger_reseals`, yalnız ekleme) boş kurulur. Geri yükleme etkilenmez (tabloları boşaltıp satır ekler).
  0122 bu korumayı sıkılaştırdı (aşağıda, "Yeniden mühürle" › Veritabanı).
- **Veritabanı mührü geri çevirirse** (tetik, kısıt): hiçbir şey yazılmaz; Dönemi mühürle ve sabah işinin zil ve e-posta satırı
  "Stok mührü yazılamadı; ayrıntı sunucu kaydında." der, tam hata yalnız sunucu günlüğündedir (sorgu ve özet zile gitmez).
  Sabah işinde mührün hesabı veriyi okurken düşerse (yazmaya gelmeden) satır "Stok mührü için veri okunamadı; hiçbir şey
  yazılmadı, ayrıntı sunucu kaydında." der (0.55.0). İki durumda da hata Ayarlar › Hata kaydı'na da düşer; kayıt sorgunun yalnız
  SQL'ini taşır, parametreleri (özet, açılış) taşımaz.
- **Geri dönüş:** uygulamayı önceki sürüme almak tetikleri kaldırmayı gerektirmez (önceki sürüm tetiklere takılmaz). Tetikleri
  kaldırmak yeni bir göçtür: üç tetiğin `DROP TRIGGER`'ı ve işlevlerinin `DROP FUNCTION`'ı; boş tablo düşürülürse veri kaybı yok.
  0122'nin geri dönüşü aşağıda.

### Yeniden mühürle (yalnız yönetici, 0.55.0)

- **Ne zaman:** yönetici dönemi kapatan sayımı mühürden sonra düzeltirse Eldeki stok › **Dönem mührü** kartı uyarır ("Sayım
  mühürden sonra değişti"): hangi kalemler, eski ve yeni miktar ("Espresso çekirdeği 12 KG → 14,5 KG"). Uyarı mühürdeki sayımı
  bugünkü sayımla karşılaştırır. Personel ve müdür kartı görmez. Tuzla ve Marina ayrıdır: bir şubenin düzeltmesi öbürünü
  değiştirmez.
- **Yalnız şubenin son mühürlü dönemi:** sonraki dönem açık olmalı (mühürlenmemiş, sürekli stok durdurulmamış), kapatan ay
  Dönem kapanışı'nda kapanmamış olmalı, sayım tam olmalı (listedeki her kalem sayılmış). Biri tutmazsa düğme basılamaz, nedeni
  kartta yazar. Zincir yok: önceki dönemler yeniden mühürlenmez. Kendiliğinden yeniden mühür yok (sabah işi yapmaz).
- **Ne değişir:** yalnız sayımı değişen kalemler. Her biri için mühürlü döneme ek bir sayım farkı satırı yazılır (yalnız ekleme;
  kaynağı "Sayım (2026-12, 2. mühür)"); dönemin eski hareketleri ve eski sayım farkı satırları değişmez. Dönemin özeti (sayım
  farkı, kapanış) yeniden hesaplanır; sonraki dönemin açılışı bu kalemlerde yeni sayımla değişir, değeri yalnız fark kadar
  oynar. Öbür kalemler, satış, fatura, mal girişi ve transfer kayıtları değişmez; transfer yapılan şubenin mühürlü rakamları da
  değişmez. Stok sayımı, Gelir-gider ve kapalı aylar değişmez.
- **Aynı hesap:** mühür ve yeniden mühür toplamları aynı işlevle hesaplar. Yeniden mühürden sonraki rakamlar, düzeltilmiş
  sayımla baştan mühürlenseydi çıkacak rakamlarla aynıdır (özet, sayım farkı, sonraki açılış; testte kanıtlı). Sonraki açılışın
  değeri eski değer + fark olarak yazılır (kuruşun çok altında yuvarlama farkı olabilir).
- **Girdi fotoğrafı:** bunu mümkün kılan, mührün o anki yürüyüşünün (her kalemin mühürden önceki katmanları, eksik parçaları,
  sayım fazlasının birim maliyeti) ve ay sonu tablosunun değerleme girdilerinin mühürde saklanmasıdır. Yeniden mühür kalemi bu
  fotoğraftan yeniden değerler; bugünün fiyatları ve sonradan gelen faturalar mühürlü döneme girmez. Mühürden sonra listeye
  eklenen kalemin fotoğrafı yoktur: bugünkü değerlemeyle girer. Kalemin su ve buz durumu da fotoğraftakidir (0.55.4):
  mühürden sonra su ve buz yapılan ya da su ve buz olmaktan çıkan kalemin sayımı değişmiş sayılmaz (kart çıkmaz, sayım farkı
  geri alınmaz). Birim ailesi sonradan değişirse de değişiklik yoktur (sayımın çarpanı mühür anının birimini verir). **Fotoğrafsız mühür** (0.55.0'dan önceki sürümle mühürlenmiş
  dönem) yeniden mühürlenemez; kart "Bu dönem girdi fotoğrafı saklanmadan (eski sürümle) mühürlendi; yeniden mühürlenemez.
  Sayımdaki düzeltme bu döneme geçmez." der. İlk gerçek mühür 1 Ocak 2027'den önce bu sürüm canlıda olmalıdır.
- **Listede olmayanlar ve su:** değişirse özet ve sonraki açılışın değeri düzelir, sayım farkı satırı yazılmaz (bu mallar
  satırlı izlenmez).
- **Onay penceresi** sade Türkçe söyler: hangi kalemler değişti; yalnız onların sayım farkı düzeltilir, eski satırlar değişmez,
  her biri için ek satır yazılır; sonraki dönemin açılışı değişir (Eldeki stok yeni açılışla hesaplanır); dönemin sayım farkı ve
  sonraki açılış kaç TL değişir; neler değişmez; önceki özet ve açılış saklanır; yeniden mühür ekrandan geri alınamaz, sayım yine
  düzeltilirse dönem yeniden mühürlenebilir.
- **Düğme ekranda gördüğünüzü gönderir:** bu arada sayım yine değiştiyse yazılmaz ("Sayım ekrandakinden farklı (bu arada
  değişti); sayfayı yenileyip yeniden bakın."). Hesaptan sonra kilitten önce sayım kaydedilirse ya da dönemin bir faturasının stok girişi değişirse
  hiçbir şey yazılmaz, "Dönem okunurken değişti …; yeniden deneyin." der. Yeniden mühür şubenin defter kilidini ve dönemde
  transfer yapılan şubenin kilidini de alır (transfer çiftinde iki şube); kilit birkaç saniyede alınamazsa "biraz sonra yeniden
  deneyin". Deftere sayım grubu yazan dört işlem (açılış dondurma, açılışa ekleme, mühür, yeniden mühür) ondan önce hammadde
  listelerini paylaşımlı kilitler (beklemeden; liste tam o an kaydediliyorsa "biraz sonra") ve grubun silinmediğini denetler
  ([AYARLAR.md](AYARLAR.md) › 10). Her yeniden mühür işlem geçmişine yazılır ("Sürekli stok dönemi yeniden mühürlendi"; kaçıncı mühür, kaç kalem).
- **Kayıt:** her yeniden mühür `stock_ledger_reseals`'a bir satır yazar (kaçıncı mühür, değişen kalem sayısı, önceki özet ve
  önceki sonraki açılış, kim). Satır değişmez ve silinmez.
### Açılışa eksik kalemleri ekle (yalnız yönetici, 0.94.0)

- **Neden:** açılış ayının sayımı dondurulduktan sonra o aya "Listeye ekle" ile alınıp sayılan kalem (ör. Tuzla, 16 Aralık:
  Kasım sayımına eklenen 13 kalem) donmuş açılışta yoktur; defter onu izlemez, satışı ve faturası düşmez ("Başlangıç sayımında
  olmayan malzemeler izlenmiyor"). Bir sonraki mühürle deftere girerdi; "Açılışa ekle" bunu dönem bitmeden yapar.
- **Nerede:** Eldeki stok'taki bildirim, yalnız yöneticinin sayfasında. Bildirim hareketi olup izlenmeyen kalemleri ve açılış
  ayının sayımında sayılmış olup açılışta olmayan kalemleri ("Kasım 2026 sayımında sayılmış 13 kalem açılışa eklenebilir")
  söyler; eklenecek kalem varsa **Açılışa ekle** düğmesi çıkar. Sayılmamış (boş) kalem alınmaz, onay penceresi bunu söyler;
  sayılınca ayrıca eklenebilir. Bildirim sayılmamışlardan yalnız bu şubede hareketi olanları söyler: sayım listesi şubelerin
  ortak listesi, bir şube için eklenip öbüründe hiç geçmeyen kalem (Tuzla'nın kalemleri Marina'nın sayımında boş) o şubenin
  bildirimini değiştirmez. Personel Eldeki stok'ta yalnız kendi uyarılarını görür; bu bildirimi görmez.
  Açılış dondurulurken sayımda boş kalem vardıysa çıkan "sayımı artık tam değil" uyarısı, o kalemler sonradan sayılınca
  (eklenebilir ya da eklendi) kalkar; açılış ayının sayımında açılışta olmayan sayılmamış kalem kaldıkça durur.
- **Ne eklenir:** açılış ayının BUGÜNKÜ sayımında sayılmış (0 dahil) olup donmuş açılışın satırlarında olmayan kalemler,
  dondurmanın aynı kuralıyla (Stok sayımı'nın şube kipindeki FIFO katmanları, dönemin ilk gününde). Su ve buz satır değildir,
  alınmaz. **İkiz alınmaz:** donmuş açılışın izlenmeyenlerinde aynı adla (sayımın ad anahtarı: büyük/küçük harf, boşluk ve
  düzeltme işareti sayılmaz) duran kalem eklenmez. Örnek: Kasım'da "Listede olmayanlar"a yazılan peçete kolisi, sonra Stok
  sayımı'nın ikiz uyarısıyla ("aynı kalemse miktarı yeni satıra yazın ve ek kalemi kaldırın") listeye alınıp sayılır; değeri
  donmuş açılışta izlenmeyen olarak zaten var, izlenmeyenler değişmediği için eklenirse iki kez sayılırdı. Sonradan su olmaktan
  çıkan kalem de böyledir. Bildirim ve onay penceresi bu kalemleri söyler; bir sonraki sayımla (mühürle) deftere girerler.
  Sınır: eşleşme yalnız adladır. Adı aynı ama başka bir şey olan kalem de bu dönem eklenmez (yalnız gecikir, para hatası yok);
  adı farklı yazılmış ikiz yakalanmaz: basmadan önce penceredeki kalemleri açılışın "Listede olmayanlar"ıyla karşılaştırın.
### Açılışa ekle: yalnız ekleme, hareketler ve onay

- **Yalnız ekleme:** açılıştaki eski satırlar (miktar, katman, fiyat), izlenmeyenler (su, Listede olmayanlar) ve sıraları bit
  bit aynı kalır; sayımda sonradan düzeltilen eski kalem düzeltilmez (donan açılış). Yeni satırlar sona eklenir, açılış değeri
  eklenenlerin değeri kadar artar. Stok sayımı, Gelir-gider ve kapalı aylar değişmez.
- **Hareketler kendiliğinden:** defter hareketleri her okunuşta kaynaktan (gün sonu, fatura, mal girişi, zayi, transfer)
  hesapladığı için eklenen kalemin dönemin ilk gününden beri satışı, faturası, mal girişi ve zayisi hemen düşer; kalem
  izlenmeyenlerden çıkar. Dönem mühürlenince kalem izlenen kalem olarak mühre girer.
- **Onay penceresi:** hangi kalemler ve miktarları, hepsi kısaltmadan ("Kış çayı 0,2 KG (120,00 ₺)"), açılış kaç TL artar (eski → yeni), eski
  satırların değişmediği, eklenen kalemin ilk günden beri hareketlerinin işleyeceği, sayılmamış kalemlerin alınmadığı ve
  eklemenin geri alınamadığı. Düğme ekranda gördüğünüzü gönderir: bu arada eklenecek kalemler ya da tutarları (sayım, fiyat,
  fatura) değiştiyse yazılmaz ("Eklenecek kalemler ya da tutarları ekrandakinden farklı (bu arada değişti); sayfayı yenileyip
  yeniden bakın."). Her ekleme işlem geçmişine yazılır ("Sürekli stok açılışına kalem eklendi"; şube, ay, kalemler, açılış değeri
  eski → yeni).
### Açılışa ekle: aynı anda, mühür uyumu ve kayıt

- **Aynı anda:** açılış dondurma ve mühürle aynı düzen. Sayımın damgası hesaptan önce alınır; şubenin defter kilidi ve dönem
  satırının kilidi içinde dönemin hâlâ açık olduğuna (mühür, durdurma), açılışın hesaptakiyle aynı olduğuna (başka bir sekmeden
  ekleme) ve sayımın damgasına yeniden bakılır; değiştiyse hiçbir şey yazılmaz ("Dönem okunurken değişti …; yeniden
  deneyin."). Kilit birkaç saniyede alınamazsa "biraz sonra yeniden deneyin". Yanıt koparsa açılışın yazılıp yazılmadığı
  yeniden okunur: yazıldıysa başarı sayılır. Fatura girişleri damgada değildir: hesapla yazım arasında Paraşüt'ten gelen fatura
  eklenen kalemin katmanını değiştirebilir (açılış dondurmadaki gibi); değer hesap anının değerlemesidir.
- **Yalnız "Sürekli stoğu başlat" ile açılan dönemde:** önceki dönemin mührüyle açılan dönemin açılışı o mührün özetine bağlıdır
  (sonraki açılış değeri, izlenmeyenler). Orada mühürden sonra sayıma eklenen kalemi **Yeniden mühürle** açılışa geçirir (izlenmeyen
  değişiklik olarak; önceki açılış saklanır). İki yol çakışmasın diye o dönemde Açılışa ekle yoktur; uygulama ve veritabanı
  reddeder ("Bu dönem önceki dönemin mührüyle açıldı; …"). Stok sayımı › Listeye ekle de buna göre uyarır (aşağıda).
- **Mühür ve yeniden mühür tutarlı:** eklenmiş açılışla mühür, kalem dondurmada sayılmış olsaydı çıkacak mührün aynısıdır (satır
  satır ve toplamlar; testte kanıtlı): özetin açılış değeri eklenmiş açılışın değeri, kalem izlenen satırdır. Bu dönem mühürlendikten
  sonra yeniden mühürlenirse eklenmiş açılış (mühürlü dönemin açılışı) değişmez; eklenen kalemin sayımı da öbür kalemler gibi
  düzeltilir.
- **Stok sayımı › Listeye ekle:** yönetici, gösterilen ay bir şubenin sürekli stokunun dondurulmuş açılış ayıysa (açık dönem,
  önceli mühürlü değil) kalemi ekleyince uyarı görür: "Bu ay Tuzla şubesinde sürekli stokun dondurulmuş açılışı; kalemi sayınca
  Eldeki stok'ta Açılışa ekle ile deftere geçirin."
- **Kayıt:** her ekleme `stock_ledger_opening_additions`'a bir satır yazar (dönem, eklenen malzemeler, önceki açılış ve değeri,
  yeni değer, kim, ne zaman). Satır değişmez ve silinmez.

### Veritabanı güvencesi (0122, 0123)

- **Veritabanı (göç 0122):** mührün girdi fotoğrafı ayrı sütunda (`stock_ledger_periods.seal_inputs`); yalnız mühürde (açık →
  mühürlü) boştan doluya yazılır, sonra izinle de değişmez ve boşaltılamaz. Mühürlü döneme hareket eklemek de artık serbest değil:
  yalnız yeniden mühürde, yalnız sayım farkı satırı. Yeniden mühür izni (`stok_defteri.yeniden_muhur`) aynı işlemde eklenen
  yeniden mühür kaydına bağlıdır (kayıt eklendiği işlemin kimliğini tetikle yazar, elle verilemez): oturum düzeyinde kalmış bir
  ayar, önceki işlemin kaydı ya da başka dönemin izni geçmez. Durdurulan dönem yeniden açılmaz ve mühürlenmez. Geri yükleme yine
  çalışır: aynı işlemde eklenen döneme hareket eklenebilir (yedek önce dönemleri, sonra hareketleri yazar); yeniden mühür
  kayıtlarının işlem bağı geri yüklemede yenilenir.
- **Geri dönüş (0122):** uygulamayı önceki sürüme almak tetikleri kaldırmayı gerektirmez, ama önceki sürüm girdi fotoğrafı
  yazmaz: o sürümle yapılan mühür yeniden mühürlenemez. Göçü geri almak yeni bir göçtür: `stock_ledger_moves_muhurlu_ekleme`,
  `stock_ledger_periods_eklendi` ve `stock_ledger_reseals_islem` tetiklerinin ve işlevlerinin, `stok_yeniden_muhur_izni`
  işlevinin düşürülmesi, `stock_ledger_periods_muhur` işlevinin 0121'deki hâline dönmesi; sütunlar (`seal_inputs`,
  `created_txid`) kalabilir (veri kaybı olmasın).
- **Veritabanının ikinci güvencesi (göç 0123, 0.55.5):** uygulamanın denetlediği üç kural veritabanında da tetikle reddedilir;
  dördüncüsü dönem silmeyi kapatır.
  (1) **Geri yükleme istisnası satıra dayanır:** 0122'de "aynı işlemde eklenen dönem" bir oturum ayarıyla
  (`stok_defteri.eklenen_donem_<id>`) işaretleniyordu; bu ayar aynı işlemde elle de verilebildiği için mühürlü döneme hareket
  eklemenin kapısıydı. Artık dönem satırı eklendiği işlemin kimliğini taşır (`stock_ledger_periods.created_txid`; tetik her
  eklemede yazar, elle verilen değer geçmez, sonra değişmez; 0123'ten önceki satırlarda 0). Mühürlü döneme hareket ve yeniden
  mühür kaydı yalnız dönem AYNI işlemde eklendiyse kuralsız yazılır (geri yükleme); ayarın kendisi kalktı, elle verilse de
  geçmez. (2) **Mühür girdi fotoğrafsız yazılmaz:** açık → mühürlü geçişinde `seal_inputs` bir JSON nesnesi olmalı. (3) **Yalnız
  son mühürlü dönem yeniden mühürlenir:** yeniden mühür kaydı yalnız şubenin mühürlü, girdi fotoğraflı ve son mühürlü dönemine
  eklenir (şubede daha sonra başlayan mühürlü dönem varsa red; durdurulan dönem sayılmaz); mühürlü dönemin özeti de aynı iki
  koşulla değişir (kayıttan sonra aynı işlemde sonraki dönem mühürlense de). Kurallar yalnız yeni yazımda: fotoğrafsız eski
  mühürlü satırlar olduğu gibi kalır, yalnız yeniden mühürlenemez. Geri yükleme yine çalışır: yedekteki eski yeniden mühür
  kayıtları (artık son olmayan dönemin) ve fotoğrafsız eski mühürler aynı işlemde eklenen dönemlere yüklenir. (4) **Yalnız
  aynı işlemde eklenen dönem silinir:** mühürlü dönem gibi açık ya da durdurulan dönem de silinmez. Yoksa açık dönem silinip
  aynı işlemde doğrudan mühürlü (fotoğrafsız, başka açılışla) yeniden eklenebilir, mühür kuralları ve kesinleşmiş açılış
  aşılırdı. Uygulama dönem silmez; geri yükleme tabloları silerek boşaltır (tetik çalışmaz). Sınır: dönemi doğrudan mühürlü
  olarak EKLEMEK (yalnız geri yükleme yapar) fotoğraf istemez; eskiden de denetlenmiyordu. Ama var olan dönem silinemediği ve
  yeni dönem yalnız şubenin son döneminden sonraya eklenebildiği için (daha eski dönem eklenemez) böyle bir satır var olan
  dönemin yerine konamaz.
- **Geri dönüş (0123):** uygulamayı 0.55.0 ya da sonrası bir sürüme almak tetikleri kaldırmayı gerektirmez (bu sürümler
  fotoğrafla mühürler ve yalnız son dönemi yeniden mühürler). Daha eski bir sürüme (girdi fotoğrafından önceki, ör. 0.54.x)
  dönülecekse önce fotoğraf denetimi bir göçle geri alınmalıdır (`stock_ledger_periods_muhur` 0122'deki hâline): yoksa o sürüm
  fotoğrafsız mühürlediği için sabahki kendiliğinden mühür iki şubede de reddedilir ("stok mührü yazılamadı"), dönem
  mühürlenmez (veri bozulmaz). Göçü geri almak yeni bir göçtür: `stock_ledger_periods_islem` tetiğinin ve işlevinin,
  `stok_sonraki_muhurlu_var` işlevinin düşürülmesi; `stock_ledger_moves_muhurlu_ekleme`, `stock_ledger_reseals_islem` ve
  `stock_ledger_periods_muhur` işlevlerinin ve `stock_ledger_periods_eklendi` tetiğinin 0122'deki hâline dönmesi; sütun kalabilir.
### Veritabanı güvencesi: açılışa ekleme (0137)

- **Açılışa ekleme (göç 0137, 0.94.0):** açık dönemin kesinleşmiş açılışı artık iki yolla değişir: yeniden mühür (0123'teki gibi)
  ya da açılışa ekleme. İkincisi yalnız AYNI işlemde bu döneme yazılmış bir ekleme kaydıyla (`stock_ledger_opening_additions`;
  işlem kimliğini tetik yazar, elle verilemez) geçer; oturum ayarı geçmez, önceki işlemin kaydı geçmez. Kayıt yalnız şubenin
  açık, açılışı kesinleşmiş ve önceli mühürlü olmayan dönemine, dönemin bugünkü açılışını ve değerini "önceki" olarak yazar;
  sonra değişmez ve silinmez. Kayıtla bile tetik yalnız eklemeye izin verir: yeni açılışın satırları eski satırlarla aynen ve
  aynı sırayla başlamalı, en az bir satır eklenmeli; ay, ilk gün, izlenmeyenler ve tamlık aynı kalmalı; eklenen kalem açılışta
  olmamalı ve tekrar etmemeli; değer eskisi + eklenen satırların değeri olmalı (milyarda bir göreli pay); kayıt önceki açılışı,
  eklenen malzemeleri ve yeni değeri aynen söylemeli. Eklenen satırın kendisi de denetlenir: malzemesi kütükte ve su ya da buz
  değil; açılış ayının sayımında bu şubede sayılmış ve miktarı sayımınki (sayım × kayıtlı çarpan; çarpanı boş eski sayımda
  miktara bakılmaz); miktarı, değeri, katmanlarının miktarı ve birim maliyeti eksi değil; katmanların toplam miktarı satırın miktarı, toplam
  maliyeti satırın değeri (eksi ya da katmansız değerle açılış oynatılamaz); açılışın izlenmeyenlerinde aynı adla duran kalem
  eklenmez (iki kez sayılmasın; ad anahtarı Stok sayımı'nınki). Açılış boşaltılamaz (0123). Bunlardan biri tutmazsa nedenini
  söyleyen iletiyle, kayıt yoksa 0123'teki iletiyle ("kesinleşmiş açılış yalnız yeniden mühürde değişir") reddedilir. Önceli
  mühürlü dönemde kayıt da açılış değişikliği de reddedilir. Kayıt bir değişikliğin kaydıdır: bir işlemde bir dönemin açılışına
  tek kayıt yazılır ve işlem biterken açılış kayıttaki önceki açılış değilse ve değeri kayıttaki yeni değerse geçer; açılışı
  değiştirmeyen kayıt işlemle birlikte geri alınır. Geri yükleme yine çalışır: aynı işlemde eklenen dönemin kayıtları kuralsız
  yüklenir (yedek önce dönemleri yazar; testte yedekten geri yükleme turu) ve işlem sonu denetimi kuyruğa bile girmez, geri
  yüklemenin aynı işlemde koşturduğu sonraki göçler bu tabloyu değiştirebilir.
- **Geri dönüş (0137):** uygulamayı önceki sürüme almak tetikleri kaldırmayı gerektirmez: önceki sürüm açılışa ekleme yazmaz,
  eklenmiş açılışları olduğu gibi okur (eklenen satırlar öbürlerinden ayrılmaz; mühür onları izlenen kalem sayar). Göçü geri
  almak yeni bir göçtür: `stock_ledger_periods_muhur` işlevinin 0123'teki hâline dönmesi; `stock_ledger_opening_additions_islem`,
  `_degisiklik` ve `_yalniz_ekleme` tetiklerinin ve işlevlerinin, `stok_onceki_muhurlu_var`, `stok_ad_anahtari`,
  `stok_donem_islemi` ve `stok_acilis_ekleme_denetle` işlevlerinin düşürülmesi. Kayıt tablosu önceki açılışları taşır: düşürülecekse önce yedeklenmeli.

## 10e. Panel asistanında stok (5 Aralık 2026)

Panel asistanına stok sorulabilir: "Stok ne durumda?", "Marina'da sütten ne kadar kaldı?", "Mühür neden bekliyor?", "Son mal
girişleri neler?". Asistan Eldeki stok ve Mal girişi ekranlarının **aynı hesabını** okur; ayrı bir hesap yoktur.

- **Kim neyi görür:** ekrandaki kuralın aynısı. Yönetici eldeki miktarı, değeri, asgari seviyeyi, bekleyenleri, dönemi ve mührü
  görür; mal girişlerinde tutarı da. Müdür ve personel yalnız biten ve azalan malzemenin adını ve durumunu görür (miktar, asgari
  seviye ve TL yok); mal girişi listesinde tutar ve karşı şube yok; dönem ve mühür bilgisi yok. Panel asistanı bugün yalnız
  yöneticiye açık; kural müdür ve personel için de asistanın içinde hazır.
- **Şube:** her yanıt tek şubenin; Tuzla ve Marina birleştirilmez. "Tümü" seçiliyse asistan hangi şubeyi sorduğunuzu sorar. Müdür
  ve personel başka şubenin stoğunu soramaz.
- **Mal girişi kartı:** yönetici "Marina'ya 2 kg espresso geldi" derse asistan onay kartı hazırlar; **Onayla**'ya basılmadan hiçbir
  şey yazılmaz. Kart tek malzeme içindir, tutar girilmez (son alış fiyatıyla değerlenir), mühürlü güne açılmaz; kayıt Mal girişi
  ekranındakiyle aynı eylemle ve aynı denetimlerle yazılır, Son kayıtlar'da görünür. Faturası panele gelen şubede kart "faturası gelen
  malı yazmayın" uyarısını gösterir. Tutarlı giriş, düzeltme, transfer ve iptal ekrandan yapılır (asistan yolu gösterir).

## 11. Değişmeyenler

- Defter yalnız kendi tablolarına (`stock_ledger_periods`; mühürlü hareketler için `stock_ledger_moves`; yeniden mühür kaydı için
  `stock_ledger_reseals` ve açılışa ekleme kaydı için `stock_ledger_opening_additions`, §10d) ve
  işlem geçmişine yazar; satış düşüşü ve fatura girişi yalnız okur (göç yok: hareketler kaynaktan türetilir). Stok paketi 1 iki küçük
  **yalnız ekleme** iz tablosu ekledi: `stock_invoice_accepts` (§9) ve `stock_count_zero_fills` (§2; göç 0112, geri almak için tablolar
  düşürülür, veri kaybı yok). Stok paketi 2 öneriler için `invoice_line_suggestions`'ı ekledi (§6a; göç 0113, yalnız ekleme;
  geri almak için tablo düşürülür, yalnız öneriler kaybolur). "Kalan kalemleri 0 say" sayım satırlarını (`stock_counts`) yalnız boş yerlere yazar. Stok sayımı,
  faturalar, Paraşüt kalemleri ve bağlantıları, fiyat onayı, gün sonu satırları, zayi ve ikram, ay bazlı ayarlar ve
  Gelir-gider tablolarına hiçbir şey yazmaz; Gelir-gider'in mal maliyeti bugünkü yöntemle kalır.
- Tahmini stok ve Kaçak raporu (şube başına) aynen çalışır; aynı girdilerde defterin miktarı Tahmini stok'unkine eşittir (fark
  yalnız reçete geçmişi, ürüne özel fire ve ayın fire oranından).
- Kasa (AsilPOS), AsilPOS Uzaktan ve sitenin eski sözleşmelerinin hiçbiri değişmedi; kasaya yalnız iki yeni imzalı uç eklendi
  (malzeme listesi ve mal girişi, ST1-4b; eski kasa çağırmaz). Site bağlantısı olmayan işletmede de aynı çalışır.
- Defteri açılmış şube silinemez (Şubeler › sil, kayıt sayısına girer).

## 12. Sonraki adımlar

Eldeki stoğun tam listesi, asgari seviye uyarısı, transfer, faturaya bağlama ve kip geldi; dönem mührü §10d'de. Yeniden
mühürle, sayım farkı raporu ve mutabakat kartı sırayla gelir ([planlar/surekli-stok.md](planlar/surekli-stok.md) §18).
