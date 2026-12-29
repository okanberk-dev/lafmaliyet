# Kontrol listesi (30 Aralık 2026)

Sahibin sözü: "Kontrol edilecekleri de yaz, her şeyi sonraki oturuma yaptır." A bölümünü ajan sorulmadan kendi yapar; B bölümü mağazadaki cihazı ya da
sahibin kendi hesabını ister. Biten satır silinir, bozuk çıkan şey düzeltilir (önce düşen test) ve sonucu sahibe kısaca yazılır.

## A. Ajanın kendi yapacakları (yarım işlerden önce)

28 Aralık'ta A1, A2, A4, A5 ve A7, 29 Aralık'ta A3 (sabah işleri ve günlük yedek: hepsi hatasız) bakıldı, sorun çıkmadı (toplama ekranı artık "Yazılacak yer"i söyler). Kalanlar, eski numaralarıyla:

- **A6.** Bitti (0.198.1): sayım toplamanın üç küçük açığı kapandı (docs/MAGAZA-STOK.md §16 › Önceki sayımları toplama).
- **A8.** Her yeni sürümden sonra yayın sağlığı (`/api/health`, son commit'in denetimleri) ve canlı hatalar yeniden okunur.

## B. Sahiple birlikte (ajan küçük parçalar hâlinde sorar, sonucu buraya yazar)

Ajan bunları yapılmış saymaz. Bir seferde en çok üç madde sorar; sahip fotoğraf gönderirse ondan okur.

1. **Sayımları toplama (ilk bu):** adımlar [BENIOKU.md](BENIOKU.md) "T39"da. Sonra birkaç ürünün rafı ekranla karşılaştırılır. "Stoğu topla"ya yalnız sahip basar; ajan 6 numaralı
   sayıma ve canlı stoğa dokunmaz.
2. **Kasa sürümü:** her kasada Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme 0.141.1 ya da sonrasını yazıyor mu.
3. **Bekleyen gün sonları (kasa 0.136.0):** panel kapalı kalıp açılırsa gün sonları kısa sürede ve en eskiden başlayarak gitti mi; "Gönder" seçilen günü hemen yolladı mı; patronun
   telefonuna haber geldi mi. Paneli denemek için kapatmak gerekmez, bir kesinti olursa bakılır.
4. **Paket platformunun reddettiği aşama (kasa 0.135.0):** siparişin kartında neden yazıyor mu, "Yeniden dene" çalışıyor mu.
5. **Pavo'nun adresi değişince (kasa 0.134.0):** cihaz yeni adres alırsa kasa kendisi buldu mu; "Cihazda sonucu beklenen hesaplar" bekleyen hesabı gösterip iptal ettirdi mi. Kart iki kez
   çekilmedi mi, cihazın kendi raporundan bakılır.
6. **İşletme logosu (kasa 0.133.0):** Yönetim › Müşteri ekranı'ndan yüklenince gerçek müşteri ekranında açık ve gece temasında düzgün mü.
7. **Windows kısayolu (kasa 0.135.1):** güncellemeden sonra masaüstü ve başlangıç kısayolu yerinde mi, yersiz "Kurulumu yenileyin" çıkmıyor mu.
8. **İki telefonla sayım:** iki bölüm aynı anda, gerçek okuyucuyla; sayarken listeden yeni bölüm ekleyip hemen okutma; sayım sürerken kasadan satış.
9. **Kasaya inmemiş ürün (panel 0.199.0, kasa 0.140.0):** panele yeni ürün eklenip mal kabul tamamlanınca pencere ürünün kasada olmadığını önceden söylüyor mu; belge ürünün adını yazıyor mu;
   gün kapalıyken de kendiliğinden "Uygulandı" oluyor mu. Kasada Yönetim › Stok › "Panelden belgeleri al" ürünleri de getirip belgeyi aynı basışta işliyor mu.
10. **Sayımda yeni ürün (kasa 0.139.3):** sayım sürerken eklenen ürün okutulup sayım bitirilince "kasada yok" denmeden fark geliyor mu.
11. **Hemen okutma (panel 0.200.3):** el terminalinde sayım ya da mal kabul sayfasını açar açmaz okutun: satır bir kez ve doğru bölümde gelmeli.
12. **Yarım kalan açma (panel 0.200.4):** mal kabul açarken bağlantı kesilirse formdan çıkıp aynı bilgilerle yeniden açın: ilk belge gelmeli, ikinci belge açılmamalı.
13. Daha eski sürümlerin denenecekleri: KALANLAR.md › "Mağazada denenecekler (sahip)".
