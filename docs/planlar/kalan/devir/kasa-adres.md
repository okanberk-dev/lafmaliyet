# Mağaza ağında değişen adresler (T42): kalan dilimler

**Bitti:** kasa kendi ağ adresinin değiştiğini söyler (sarı satır, K-206, yeni karekod, patronun telefonuna haber) ve müşteri ekranının tablette açılacak adresi
`localhost` yerine ağ adresi ve karekoduyla yazar (kasa 0.141.0). Ağa bağlı fiş yazıcısına ulaşılamayınca kasa uyarır, basılamayan işyeri nüshası basılmış sayılmaz (0.143.0).
Pavo'nun adresi 0.134.0'da bitmişti. Yollar AsilPOS deposuna göredir. "Denenmedi" yazan satır depodan değil, Windows ve tarayıcı üzerine genel bilgidir.

## Sonra (sahip isterse)

1. **Yazıcıyı kendiliğinden bulmak:** başarılı basımdan sonra yazıcının donanım (MAC) adresi saklanır; ulaşılamayınca ağda 9100 kapısı taranır (`server/okc/pavo-bul.ts` yöntemi),
   yalnız aynı donanım adresi tek cihazda bulunursa geçilir; Windows'un yazıcı kapısı da düzeltilir. Yanlış cihaza fiş gitmesin diye tam eşleşme şarttır.
2. **Açık sayfa kendini düzeltir:** bağlantı kopunca bilgisayarın adı ve bilinen son adresler denenir, aynı kasa olduğu doğrulanır, bekleyen siparişlerle
   (`src/lib/cart.ts`, `src/lib/okutma-kuyrugu.ts`) oraya geçilir. Her gönderimin kendi numarası vardır, ikinci kez yazılmaz. PIN oturumu taşınmaz.
3. **Değişmeyen ad:** karekod `http://<bilgisayar-adı>.local:4000` gösterir, adres ikinci seçenek olur. Eski Android'de ve bazı modemlerde açılmayabilir (denenmedi);
   cihaz başına "bu ad burada açılıyor mu" denemesinden sonra önerilir. Aynı yerdeki iki kasanın adı ayrı olmalıdır.
4. **"Kasayı bul" sayfası (AsilPOS Uzaktan):** kasa yerel adresini zaten gönderdiği özete ekler (yeni istek yok), sayfa oraya yönlendirir. İnternet ister, yalnız kurtarma içindir;
   yalnız özel ağ adresi, giriş ya da şube koduyla. Yeni alan docs/03-ENTEGRASYON.md'ye yazılır.
5. **Küçükler:** ikinci kasa bilgisayarı `ASILPOS_URL`'de adres yerine ilk kasanın adını kullansın; Android'in "güvenli sayılan adres" ayarı adresle yazıldığı için
   adres değişince tam ekran düşer (docs/05-KASA-BILGISAYARI.md); `ASILPOS_HOST`'a elle adres yazılmışsa sunucu açılmayabilir (denenmedi), 0.0.0.0'a düşsün.

Önerilmez: AsilPOS'un Windows'a kendiliğinden sabit adres vermesi (başka cihazla çakışır, modem değişince internet kesilir). Modemde adres ayırmak ek önlem olarak kalır.

## Mağazada bakılacak

- `.local` adı her tablet ve telefonda açılıyor mu; adresi değişen yazıcıya gönderilen işi Windows ne yapıyor; hangi mağazada ağ yazıcısı ya da ikinci kasa bilgisayarı var.
