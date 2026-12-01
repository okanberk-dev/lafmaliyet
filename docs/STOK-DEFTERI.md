# Sürekli stok (Eldeki stok)

**Sahibe kısa özet.** Her şubenin stoğu, o şubenin ay sonu sayımından başlayarak gün gün izlenir. Stok sayımı ekranındaki
**Eldeki stok** düğmesiyle açılır; şubeyi seçip **Sürekli stoğu başlat**'a basarsınız. Başlangıç her zaman şubenin
**en son tam sayımıdır** (sayım listesindeki her kalem sayılmış olmalı); daha eski bir ay seçilemez. Kasım 2026 sayımından
başlatılan şubenin defteri 1 Aralık 2026'dan itibaren yazar. **Başlangıçtan önceki hiçbir şey değişmez:** kapalı aylar,
Gelir-gider, Stok sayımı tutarları ve faturalar aynen kalır. Defterin açılış değeri, şubenin o ayki Stok sayımı tutarının
ta kendisidir. Tuzla ve Marina ayrı ayrı başlatılır ve ayrı ayrı görünür. Başlangıçtan sonra AsilPOS gün sonunun satışları **satış
günündeki reçeteyle** (fire payı dahil), zayi, ikram, hazırlanıp iptal edilen kalemler ve kasadan geçmeyen online siparişler
stoktan en eski partiden düşer. Faturaların stoğa girmesi sonraki adımda eklenecek: o zamana dek eldeki miktar olduğundan
düşük, eksi de görünebilir.

Tasarım ve sonraki adımlar: [planlar/surekli-stok.md](planlar/surekli-stok.md). İlgili belgeler: Stok sayımı ve değerleme
[STOK-DEGERLEME.md](STOK-DEGERLEME.md), Marina'nın tahmini stoğu [STOK-TAHMINI.md](STOK-TAHMINI.md).

## 1. Nerede, kim görür

- **Ekran:** `/panel/sayim/eldeki` ("Eldeki stok"). Stok sayımı başlığındaki **Eldeki stok** düğmesiyle açılır. Menüye
  ayrı satır eklenmedi. "Tümü" seçiliyken ve birden çok şube açıkken önce şube sorulur.
- **Yönetici:** başlatır, durdurur, eldeki stoğu (malzeme, başlangıç, düşen, eldeki miktar, birim, değer) ve malzemenin
  hareket geçmişini görür.
- **Personel ve müdür:** bu sürümde ekran yalnız "yalnız yöneticide" der, hiçbir miktar ya da tutar gönderilmez.
  Personelin miktarsız görünümü (yalnız "yeterli / azaldı / bitti") sonraki adımda gelir; sayım kör kalır (personel
  defterin beklediği miktarı hiçbir ekranda görmez).

## 2. Başlatma

- **Sürekli stoğu başlat** yalnız şu şartlarla açılır:
  - Şubenin kasası olan, açık bir şube olması.
  - Şubede açık bir defter olmaması.
  - Şubenin tam bir sayımı olması; seçilen ay **en son tam sayım** (bu aydan ileri tarihli deneme sayımı sayılmaz).
  - Şubenin satışlarının başlangıç gününden itibaren AsilPOS'tan gün gün gelmesi (Ayarlar › AsilPOS geçiş günü
    başlangıç gününde ya da önce). ModPOS'taki şube başlatılamaz.
- Başlangıç günü sayım ayının ertesi ayının 1'idir (sayım ay sonu stoğudur).
- Onay penceresi ayı, ilk günü ve açılış değerini söyler. **Geri alınamaz:** daha eski bir ay hiçbir yoldan eklenemez
  (veritabanı da reddeder); yeniden başlatmak için son başlangıçtan daha yeni bir tam sayım gerekir.
- Her başlatma ve durdurma işlem geçmişine şubesiyle yazılır.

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
  deftere de yansır. Açılışın sayım kesinleşince dondurulması dönem mührüyle gelir. Başlatıldıktan sonra sayımdan kalem silinirse ekran "sayım artık tam değil" der.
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
- **Düşmeyenler:** hizmet satırları (karaoke) ve Satışlar'da "eski ürün" denmiş satırlar. **Bekleyen satışlar:** ürüne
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

## 5. Durdurma

- **Durdur** (yönetici, onaylı): şubenin açık defteri kapanır ve okunur kalır; hiçbir kayıt silinmez. Ekran
  "durduruldu" der. Yeniden başlatma yalnız daha yeni bir tam sayımla.

## 6. Değişmeyenler

- Defter yalnız kendi tablolarına (`stock_ledger_periods`; mühürlü hareketler için `stock_ledger_moves`, sonraki adım) ve
  işlem geçmişine yazar; satış düşüşü yalnız okur. Stok sayımı, faturalar, Paraşüt kalemleri, gün sonu satırları, zayi ve ikram, ay bazlı ayarlar ve
  Gelir-gider tablolarına hiçbir şey yazmaz; Gelir-gider'in mal maliyeti bugünkü yöntemle kalır.
- Tahmini stok ve Kaçak raporu (Marina) aynen çalışır; aynı girdilerde defterin miktarı Tahmini stok'unkine eşittir (fark
  yalnız reçete geçmişi, ürüne özel fire ve ayın fire oranından).
- Kasa (AsilPOS), AsilPOS Uzaktan ve sitenin hiçbir sözleşmesi değişmedi. Site bağlantısı olmayan işletmede de aynı çalışır.
- Defteri açılmış şube silinemez (Şubeler › sil, kayıt sayısına girer).

## 7. Sonraki adımlar

Fatura girişi ve "Bekleyen girişler", faturasız şube için
mal girişi ve transfer, eldeki stoğun tam listesi ve asgari seviye uyarısı, sayım farkı raporu ve dönem mührü sırayla
gelir ([planlar/surekli-stok.md](planlar/surekli-stok.md) §18).
