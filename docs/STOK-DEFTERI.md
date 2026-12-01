# Sürekli stok (Eldeki stok)

**Sahibe kısa özet.** Her şubenin stoğu, o şubenin ay sonu sayımından başlayarak gün gün izlenir. Stok sayımı ekranındaki
**Eldeki stok** düğmesiyle açılır; şubeyi seçip **Sürekli stoğu başlat**'a basarsınız. Başlangıç her zaman şubenin
**en son tam sayımıdır** (sayım listesindeki her kalem sayılmış olmalı); daha eski bir ay seçilemez. Kasım 2026 sayımından
başlatılan şubenin defteri 1 Aralık 2026'dan itibaren yazar. **Başlangıçtan önceki hiçbir şey değişmez:** kapalı aylar,
Gelir-gider, Stok sayımı tutarları ve faturalar aynen kalır. Defterin açılış değeri, şubenin o ayki Stok sayımı tutarının
ta kendisidir. Tuzla ve Marina ayrı ayrı başlatılır ve ayrı ayrı görünür. Bu ilk sürümde eldeki stok başlangıç sayımıdır;
satışların reçeteye göre düşmesi ve faturaların stoğa girmesi sonraki adımlarda eklenecek.

Tasarım ve sonraki adımlar: [planlar/surekli-stok.md](planlar/surekli-stok.md). İlgili belgeler: Stok sayımı ve değerleme
[STOK-DEGERLEME.md](STOK-DEGERLEME.md), Marina'nın tahmini stoğu [STOK-TAHMINI.md](STOK-TAHMINI.md).

## 1. Nerede, kim görür

- **Ekran:** `/panel/sayim/eldeki` ("Eldeki stok"). Stok sayımı başlığındaki **Eldeki stok** düğmesiyle açılır. Menüye
  ayrı satır eklenmedi. "Tümü" seçiliyken ve birden çok şube açıkken önce şube sorulur.
- **Yönetici:** başlatır, durdurur, eldeki stoğu (malzeme, miktar, birim, değer) görür.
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
  malzemenin birimi başka aileye çevrilirse (gr ↔ adet) satır sayıldığı birimle yazar ve **Yeniden sayılmalı** der.

## 4. Durdurma

- **Durdur** (yönetici, onaylı): şubenin açık defteri kapanır ve okunur kalır; hiçbir kayıt silinmez. Ekran
  "durduruldu" der. Yeniden başlatma yalnız daha yeni bir tam sayımla.

## 5. Değişmeyenler

- Defter yalnız kendi tablolarına (`stock_ledger_periods`; mühürlü hareketler için `stock_ledger_moves`, sonraki adım) ve
  işlem geçmişine yazar. Stok sayımı, faturalar, Paraşüt kalemleri, gün sonu satırları, zayi ve ikram, ay bazlı ayarlar ve
  Gelir-gider tablolarına hiçbir şey yazmaz; Gelir-gider'in mal maliyeti bugünkü yöntemle kalır.
- Kasa (AsilPOS), AsilPOS Uzaktan ve sitenin hiçbir sözleşmesi değişmedi. Site bağlantısı olmayan işletmede de aynı çalışır.
- Defteri açılmış şube silinemez (Şubeler › sil, kayıt sayısına girer).

## 6. Sonraki adımlar

Satış düşüşü (satış × satış günündeki reçete, fire, zayi ve ikram), fatura girişi ve "Bekleyenler", faturasız şube için
mal girişi ve transfer, eldeki stoğun tam listesi ve asgari seviye uyarısı, sayım farkı raporu ve dönem mührü sırayla
gelir ([planlar/surekli-stok.md](planlar/surekli-stok.md) §18).
