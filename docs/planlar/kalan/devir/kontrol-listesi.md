# Kontrol listesi (28 Aralık 2026)

Sahibin sözü: "Kontrol edilecekleri de yaz, her şeyi sonraki oturuma yaptır." A bölümünü ajan sorulmadan kendi yapar; B bölümü mağazadaki cihazı ya da
sahibin kendi hesabını ister. Biten satır silinir, bozuk çıkan şey düzeltilir (önce düşen test) ve sonucu sahibe kısaca yazılır.

## A. Ajanın kendi yapacakları (yarım işlerden önce)

1. **Yayın sağlam mı:** `https://ladmin.laffogato.net/api/health` yanıtında veritabanı açık. İki deponun ana dalında son commit'in bütün denetimleri yeşil.
   Beklenen sürümler: panel 0.190.0, kasa 0.136.0.
2. **Canlı hatalar:** Vercel'de panelin 28 Aralık 07:50'den (UTC) sonraki çalışma hataları okunur, 0.190.0 ile yeni gelen hata var mı bakılır. Yalnız okunur; canlı veriye
   yazılmaz, gizli değer açılmaz.
3. **Sabah işleri:** 29 Aralık sabahının günlük işleri ve otomatik yedeği hatasız bitti mi (Vercel günlükleri).
4. **Sahibin sayımı, deneme verisiyle tarayıcıda:** Depo'da art arda üç tam sayım (4, 5 ve 6 gibi), aynı havlu birincide 5, ikincide 4. "Sayımları topla"da üçü de
   işaretli ve "1. bölüm", "2. bölüm", "3. bölüm" adıyla gelmeli, toplam 9 yazmalı; ad sonradan değişmeli ve yeni sayımda listeden seçilebilmeli. Telefon ve bilgisayar
   boyunda, Türkçe ve İngilizce.
5. **Aynı deneme, sayımların yeri "Mağaza" yazıyorsa:** sahip deposunu saydı ama belgeler Mağaza yerinde açılmış olabilir. O durumda ne yapacağı ekrandan anlaşılıyor mu
   bakılır; anlaşılmıyorsa yazı düzeltilir, sayımın yerini değiştirmek gerekiyorsa önce sahibe önerilir.
6. **Sayım toplamanın küçük açıkları** ([sayim-bulgular.md](sayim-bulgular.md), en sondaki inceleme): sayım sürerken mal geldiyse "en çok" rakamı düşük kalabiliyor (üst sınır
   gösterilmemeli); toplama iptal edilince geri getirilen bölüm arşive dönmüyor; bir yerde eskiden ayrı açılmış "Altı" ve "Alti" varsa ekran yanlış ad alanını gösterebiliyor.
7. **Kesinti haberi:** Vercel'de `KESINTI_EPOSTA` adı duruyor mu (değeri açılmaz). Kodu T38 ile gelince adresi panelin kendi deneme düğmesi ya da testlerle denenir.
8. Her yeni sürümden sonra 1 ve 2 yinelenir.

## B. Sahiple birlikte (ajan küçük parçalar hâlinde sorar, sonucu buraya yazar)

Ajan bunları yapılmış saymaz. Bir seferde en çok üç madde sorar; sahip fotoğraf gönderirse ondan okur.

1. **Sayımları toplama (ilk bu):** adımlar [BENIOKU.md](BENIOKU.md) "T39"da. Sonra birkaç ürünün rafı ekranla karşılaştırılır. "Stoğu topla"ya yalnız sahip basar; ajan 6 numaralı
   sayıma ve canlı stoğa dokunmaz.
2. **Kasa sürümü:** her kasada Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme 0.136.0 ya da sonrasını yazıyor mu.
3. **Bekleyen gün sonları (kasa 0.136.0):** panel kapalı kalıp açılırsa gün sonları kısa sürede ve en eskiden başlayarak gitti mi; "Gönder" seçilen günü hemen yolladı mı; patronun
   telefonuna haber geldi mi. Paneli denemek için kapatmak gerekmez, bir kesinti olursa bakılır.
4. **Paket platformunun reddettiği aşama (kasa 0.135.0):** siparişin kartında neden yazıyor mu, "Yeniden dene" çalışıyor mu.
5. **Pavo'nun adresi değişince (kasa 0.134.0):** cihaz yeni adres alırsa kasa kendisi buldu mu; "Cihazda sonucu beklenen hesaplar" bekleyen hesabı gösterip iptal ettirdi mi. Kart iki kez
   çekilmedi mi, cihazın kendi raporundan bakılır.
6. **İşletme logosu (kasa 0.133.0):** Yönetim › Müşteri ekranı'ndan yüklenince gerçek müşteri ekranında açık ve gece temasında düzgün mü.
7. **Windows kısayolu (kasa 0.135.1):** güncellemeden sonra masaüstü ve başlangıç kısayolu yerinde mi, yersiz "Kurulumu yenileyin" çıkmıyor mu.
8. **İki telefonla sayım:** iki bölüm aynı anda, gerçek okuyucuyla; sayarken listeden yeni bölüm ekleyip hemen okutma; sayım sürerken kasadan satış.
9. Daha eski sürümlerin denenecekleri: KALANLAR.md › "Mağazada denenecekler (sahip)".
