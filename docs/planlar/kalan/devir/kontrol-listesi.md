# Kontrol listesi (31 Aralık 2026)

Sahibin sözü: "Kontrol edilecekleri de yaz, her şeyi sonraki oturuma yaptır." A bölümünü ajan sorulmadan kendi yapar; B bölümü mağazadaki cihazı ya da
sahibin kendi hesabını ister. Biten satır silinir, bozuk çıkan şey düzeltilir (önce düşen test) ve sonucu sahibe kısaca yazılır.

## A. Ajanın kendi yapacakları (yarım işlerden önce)

28 Aralık'ta A1, A2, A4, A5 ve A7, 29 Aralık'ta A3 (sabah işleri ve günlük yedek: hepsi hatasız) bakıldı, sorun çıkmadı (toplama ekranı artık "Yazılacak yer"i söyler). Kalanlar, eski numaralarıyla:

- **A6.** Bitti (0.198.1): sayım toplamanın üç küçük açığı kapandı (docs/MAGAZA-STOK.md §16 › Önceki sayımları toplama).
- **A8.** Her yeni sürümden sonra yayın sağlığı (`/api/health`, son commit'in denetimleri) ve canlı hatalar yeniden okunur.

## B. Sahiple birlikte (ajan küçük parçalar hâlinde sorar, sonucu buraya yazar)

Ajan bunları yapılmış saymaz. Bir seferde en çok üç madde sorar; sahip fotoğraf gönderirse ondan okur.

1. **Sayımları toplama: yapıldı** (sayım #16, 30 Aralık 16:03'te uygulandı). Kalan yalnız fazla görünen 1.389 adedin düzeltilmesi: KALANLAR.md, sahibin onayıyla. Eski adımlar [BENIOKU.md](BENIOKU.md) "T39"da. Sonra birkaç ürünün rafı ekranla karşılaştırılır. 6 numaralı sayım bitti (sahip, 2 Ocak). "Stoğu topla"ya yalnız
   sahip basar; ajan canlı stoğa dokunmaz.
2. **Kasa sürümü:** her kasada Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme 0.143.1 ya da sonrasını yazıyor mu.
3. **Bekleyen gün sonları (kasa 0.136.0):** panel kapalı kalıp açılırsa gün sonları kısa sürede ve en eskiden başlayarak gitti mi; "Gönder" seçilen günü hemen yolladı mı; patronun
   telefonuna haber geldi mi. Paneli denemek için kapatmak gerekmez, bir kesinti olursa bakılır.
4. **Paket platformunun reddettiği aşama (kasa 0.135.0):** siparişin kartında neden yazıyor mu, "Yeniden dene" çalışıyor mu.
5. **Pavo'nun adresi değişince (kasa 0.134.0):** cihaz yeni adres alırsa kasa kendisi buldu mu; "Cihazda sonucu beklenen hesaplar" bekleyen hesabı gösterip iptal ettirdi mi. Kart iki kez
   çekilmedi mi, cihazın kendi raporundan bakılır.
6. **İşletme logosu (kasa 0.133.0):** Yönetim › Müşteri ekranı'ndan yüklenince gerçek müşteri ekranında açık ve gece temasında düzgün mü.
7. **Windows kısayolu (kasa 0.135.1):** güncellemeden sonra masaüstü ve başlangıç kısayolu yerinde mi, yersiz "Kurulumu yenileyin" çıkmıyor mu.
8. **Birlikte sayım (panel 0.221.0):** iki kişi aynı sayıma kendi telefonuyla katılır ("Sayıma katıl"), ayrı bölüm okutur: her ekranda öbürünün adı ve bölümü yazmalı, aynı bölüm
   seçilince uyarı çıkmalı. Biri depoyu, öbürü Mağaza'yı aynı anda ayrı sayımda sayabilmeli. Sayarken listeden yeni bölüm ekleyip hemen okutma; sayım sürerken kasadan satış.
   **Bitir** dendikten sonra fark birkaç saniyede gelmeli (kasa 0.148.0 kuruluyken), sayfa kendiliğinden yenilenmeli.
9. **Kasaya inmemiş ürün (panel 0.199.0, kasa 0.140.0):** panele yeni ürün eklenip mal kabul tamamlanınca pencere ürünün kasada olmadığını önceden söylüyor mu; belge ürünün adını yazıyor mu;
   gün kapalıyken de kendiliğinden "Uygulandı" oluyor mu. Kasada Yönetim › Stok › "Panelden belgeleri al" ürünleri de getirip belgeyi aynı basışta işliyor mu.
10. **Sayımda yeni ürün (kasa 0.139.3):** sayım sürerken eklenen ürün okutulup sayım bitirilince "kasada yok" denmeden fark geliyor mu.
11. **Hemen okutma (panel 0.202.3):** el terminalinde sayım ya da mal kabul sayfasını açar açmaz okutun: satır bir kez ve doğru bölümde gelmeli.
12. **Yarım kalan açma (panel 0.202.4):** mal kabul açarken bağlantı kesilirse formdan çıkıp aynı bilgilerle yeniden açın: ilk belge gelmeli, ikinci belge açılmamalı.
13. **Cihazda ödeme sürerken bağlantı (kasa 0.142.0, gerçek Pavo):** sepeti gönderip kablosuz ağı kesin, cihazda ödeyin, ağı açıp bir kez dokunun: ödeme ekranında "Ödeme alındı"
    yazmalı, cihaza ikinci sepet düşmemeli.
14. **İptal edilen sepetin ödenmesi (kasa 0.142.0, gerçek Pavo):** gönderilen sepeti kasada iptal edip, cihaz izin verirse yine ödeyin: ödeme adisyona yazılamazsa kasa ekranlarında K-301
    kutusu cihazın aldığı tutarla çıkmalı. Sonra "Başka yoldan aldım" ile yazıp fişi cihazda iptal edin: ödeme geri alınmalı, adisyon yeniden açılmalı.
15. **Kasanın ağ adresi (kasa 0.141.0):** modemden kasaya başka adres verdirin: iki dakikada sarı satır çıkmalı, karekodu okutan tablette kasa açılmalı.
16. **Ağdaki fiş yazıcısı (kasa 0.143.0):** yazıcıyı kapatıp kartlı ödeme alın: nüshanın basılamadığı yazmalı, yazıcı açılınca nüsha kendiliğinden bir kez çıkmalı.
17. **Yarıda durdurulan etiket işi (kasa 0.143.1, gerçek yazıcı):** fiyatı değişen ürüne 12 etiket başlatıp 5'i çıkınca durdurun: ürün "Fiyatı değişenler"de 7 adetle kalmalı; kalan 7
    basılınca listeden düşmeli. İndirimdeki üründe de denenir.
18. **Sayımları topla (panel 0.206.1):** onayda "çoktan çıkmıştı" denen belgede kodu sonradan tanınan ürün varsa "kesin değil" diye en azı ve en çoğuyla yazmalı.
19. **Tanım ekranları (panel 0.206.3):** ürün, bölüm ya da etiket ekranında kaydederken kablosuz ağı kesin: kaydın yapılıp yapılmadığını ve nereye bakılacağını yazmalı.
20. **Sayım silme (panel 0.207.0):** Sayımlar sayfasında biten bir deneme sayımının yanındaki "Sil"e yalnız sahip basar: sayım listeden kalkmalı, sayfanın altındaki Silinenler'de
   durmalı, "Geri al" ile dönmeli, Stok özeti değişmemeli. Müdürün hesabında düğme görünmemeli.
21. **Etiket yazıcısının rulosu (panel 0.208.0, gerçek yazıcı):** Katalog › Etiketler'de bir ürünü okutun, "Etiket boyu"nda rulonun ölçüsünü seçin, PDF'i %100 ölçekle basın: yazılar
   etiketin içinde kalmalı, barkodu kasanın okuyucusu okumalı. Menüde Etiketler yoksa Şubeler'de "Raf ve ürün etiketi" açılır.
22. **Bölümler (panel 0.209.0, telefon ve el terminali):** Stok › Bölümler'de depoyu seçin, görünümde bir rafa dokunun: bölümün son sayımı, adedi ve düğmeleri altta açılmalı.
   Yana sürükleyince görünüm dönmeli, bölüm seçilmemeli; sayfa aşağı yukarı kaymaya devam etmeli. "Bölümü say" o bölümün sayımını açmalı.
23. **Tahsilat belgesi (kasa 0.143.2, kafede, Pavo ve Beko güncellendikten sonra):** ilk nakit, kart ve yemek kartı satışında cihazın kâğıdındaki belge adına bakın;
   Pavo'da adisyonun yazarkasa satırı aynı adı yazmalı.
24. **Sabah e-postası (panel 0.211.0):** yayından sonraki sabah tek özet gelmeli; Ayarlar › Günlük işler "okunamayan bölüm" yazmamalı, yazarsa hangi bölüm olduğu sorulur.
25. **Asistan (panel 0.210.1 ve 0.211.0):** asistana bir soru sorun: yanıt gelmeli (kitaplığı yenilendi, gerçek modelle denenmedi). "Kasım'ı yeniden aç" deyince Ayarlar ›
   Dönem kapanışı'nı göstermeli; kapalı aya harcama yazdırınca kart açmamalı, nedenini ve yolunu söylemeli.
26. **Asistanın yeni kartları (panel 0.212.0 ve 0.213.0):** asistana "yarın saat 10'da bana sayımı hatırlat" ve "sütün kritik eşiğini 10 litre yap" yazın: her birinde
   kart açılmalı, Onayla'ya basınca yapılmalı, İşlem geçmişi'nde görünmeli. Nakit planında aynı adlı gider (kira gibi) bir kez yazmalı.
27. **Kasa asistanı kendisi kurulur (kasa 0.146.0):** düğmeye basmak gerekmez. Kasada Yönetim › Ayarlar ve yedek › Kasa ve gün › Kasa asistanı'nı açın, asistan penceresini açın:
    "hazırlanıyor" derse bir dakika sonra yeniden deneyin, açılmalı. Vercel'de kasa projesindeki ses anahtarının asistanlara yazma izni olmalı.
28. **Söyleyince yapan asistan (panel 0.214.0):** asistana "latte bitti" yazın: ürün hemen Tükendi olmalı, "geri al" eski hâline döndürmeli. Bir fiyat
    değişikliği isteyin: iki kez sormadan yazılmamalı.
29. **Sesli asistan (panel 0.215.0–0.220.0, gerçek mikrofon):** düğmeye basmak gerekmez; 0.220.0 çıktıktan birkaç dakika sonra Ayarlar › Asistan'daki kurulum
    satırı "Güncel" yazmalı. Sonra sesle "latte bitti" deyin: hemen yapılmalı, "geri al" eski hâline döndürmeli. Bir fiyat değişikliği isteyin: iki kez
    sormadan yazılmamalı. Aynı şeyi İngilizce söyleyin: yanıt İngilizce gelmeli.
30. **Kasada konuşma (kasa 0.145.0, gerçek mikrofon):** Kasada otomatik kilidi 1 ile 10 dakika arasına ayarlayın.
    Asistan penceresinde mikrofonu ya da F8'i basılı tutup "masa üçe bir latte ekle" deyin: izin bir kez sorulmalı, bırakınca kısa geri sayımla eklenmeli, "geri al"
    kaldırmalı. Sonra satış isteyin: ekranda iki ayrı onay olmadan ödeme alınmamalı. Düğmeyi bırakınca mikrofon ışığı sönmeli.
31. **Kalıcı izinler (panel 0.218.0, isterseniz):** Ayarlar › Asistan › Kalıcı izinler'de akşam Tükendi yaptığınız bir ürün için ertesi sabaha "satışa aç" izni verin
    (Asistan anahtarı açık, Deneme modu kapalı olmalı). Ertesi sabah ürün satışta olmalı, sonuç zilde ve izin satırında yazmalı, kartındaki "Geri al" çalışmalı. Sonra izni kapatın.
32. **Sınırlı yöneticinin asistanı (panel 0.219.0):** yalnız bir kafeyi gören yöneticinin hesabıyla girin: asistan düğmesi görünmeli, "dünkü gün sonu nasıldı?" kendi şubesini yanıtlamalı.
    Öbür kafeyi ve bir çalışanın maaşını sorun: rakam gelmemeli. Küçük bir zayi yazdırın: Onayla'ya basmadan kaydolmamalı. Yalnız mağazayı gören yöneticide düğme olmamalı.
33. **Kasa asistanının mağaza işleri (kasa 0.147.0, gerçek etiket yazıcısı):** mağaza kasasında asistana bir ürünün adını yazıp "kaldı mı?" deyin: adet Ürün bul'dakiyle aynı olmalı.
    "… ürününden 2 etiket bas" deyin: dört saniye saymalı, sonra iki etiket çıkmalı, fiyatı kasadaki olmalı. Bir kez de sayarken "Dur"a basın: etiket çıkmamalı. İndirimdeki bir üründe
    hangi etiketi istediğinizi sormalı. Aynı adlı iki renkten birini satın: onay ekranında rengi yazmalı.
34. **Şube menüleri (panel 0.222.0):** Menü › Şube menüleri'nde Tuzla'yı seçin, üstte "Kasa listeyi aldı" yazmalı. Gün açıkken az satan bir ürünün fiyatını 1 ₺ değiştirin: birkaç dakikada
    kasada ve AsilPOS Uzaktan'da yeni fiyat görünmeli, Marina'nınki değişmemeli. Sonra eski fiyatına döndürün. Bir ürünü kaldırıp "Menüde olmayanlar"dan geri koyun: kasadan kalkıp dönmeli.
35. Daha eski sürümlerin denenecekleri: KALANLAR.md › "Mağazada denenecekler (sahip)".
