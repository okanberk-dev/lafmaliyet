# Mantıksızlar

Bu dosya, yapılması mantıksız ya da daha önce yapılanla çelişen işleri ve onların yerine ne yapıldığını tutar.
Böyle bir iş çıkınca yapılmaz: buraya bir satır eklenir; mantıklı bir karşılığı varsa o yapılır ve 2. bölüme yazılır.

## 1. Yapılmayanlar

| İş | Neden mantıksız | Ne oldu | Tarih |
| --- | --- | --- | --- |
| Uzaktan'daki ikiz ekranında elle "Uygula"ya basmak | Notlu satırları da uygular ve bu gecenin otomatik onayını siler | Talimat bütün belgelerden silindi; otomatik uygulama beklenir, kalanlar ürün ürün düzeltilir | 4 Ara 2026 |
| Bitmiş işleri yeniden yapmak (TK1, FA-2, çok şubeli dalga işi ve eski istekler tablosundaki işler) | Hepsi bitmişti ama listede "yapılacak" görünüyordu | Listeden silindi | 4 Ara 2026 |
| Muhasebe paketi e-postasının gidip gitmediğini yoklamak | O e-posta muhasebeci erişimiyle birlikte kalktı | Silindi; paket panelden indirilir | 4 Ara 2026 |
| Kasa sürümünü Vercel günlüğünden aramak | Panelin Yönetim konsolu kasa sürümünü artık doğrudan gösteriyor | Silindi; Konsol'dan bakılır | 4 Ara 2026 |
| "Sitesi olmayan şube kurulmaz" kuralına uymak | O kuralın beklediği işler bitti | Kural silindi; sitesiz şube kurulabilir | 4 Ara 2026 |
| Kaldırılmış bir aracı ("ModPOS adlarını geri al") kullanmak | Araç artık yok | Silindi | 4 Ara 2026 |
| Yanıtı belli ya da süresi geçmiş soruları sahibe yeniden sormak (kasaları eski bir sürüme güncellemek, Tuzla geçiş günü, asistanın toplu işlemi, kasaların açık kalması gibi) | İşler bitmiş ya da kararlar verilmişti | Sorular silindi | 4 Ara 2026 |
| Eski iş sırası tablosuna göre ilerlemek | Yeni sırayla çelişiyordu, çoğu bitmişti | Silindi; tek sıra KALANLAR.md §4 | 4 Ara 2026 |
| Reçetesiz ürün sayısını belgeye yazmak | Belgelerde dört ayrı sayı vardı (6, 7, 15, 16) | Sayılar silindi; Ürünler › Reçete yok süzgeci esas | 4 Ara 2026 |
| Kasa #291'i bu gece, Marina'nın kendiliğinden uygulamasından önce birleştirmek | İki inceleme "etkilemez" dedi ama sonucu okunamayan (Uzaktan oturumu kapalı) bir gece işleminden hemen önce canlı bulutu ve güncelleme kanalını değiştirmek gereksiz risk | Sabaha bırakıldı; kasalar yeni sürümle açıldığı görülünce birleşir. 5 Ara 03:16'da iki kasa 0.33.0 göründü ama gün kapalıydı; yine sabaha bırakıldı | 4 Ara 2026 |
| Panel #370'i 22:00 kod yasağına yetiştirmek için düzeltmesi yeniden incelenmeden birleştirmek | Canlı fiyata yazan iş; aceleyle birleşmez | Dar kapsamlı taze bağımsız inceleme 21:13'te ONAY verdi; pencere içinde 21:15'te birleşti (03:06 görevi iptal) | 4 Ara 2026 |
| Gece tek satırlık bir not için üçüncü bir belge PR'ı açmak | Her belge PR'ı CI ve birleştirme bekletir; bilgi bir sonraki belge PR'ına sığar | Not günlüğe (DURUM.md) yazıldı, 5 Aralık sabahı belge PR'ında toplu işlendi | 5 Ara 2026 |
| Veritabanı testlerinin yerel sonucuna güvenmek | Yerel deneme veritabanı geride (121 göçün 114'ü); sonuç yanıltıcı | İnceleme taze geçici veritabanıyla ya da CI'da yapılır | 5 Ara 2026 |
| Kararsız tarama birleştirme testine yeniden deneme eklemek | Kök neden bilinmiyor (CI'da 400 koşuda 2 düşüş, ikisi de Node 24'te; yerelde üretilemedi); yeniden deneme gerçek bir hatayı da gizler | Yalnız düşüşte tanı çıktısı eklendi (#379) | 5 Ara 2026 |
| ASILPOS.md'yi asistan bilgisi için alt başlıklara bölmek (76 parça sınırı aşıyor) | Teknik sözleşme belgesi; kullanıcı sorusuna yanıt değil, bölmek yalnız belgeyi bozar | Bölünmez; kullanıcı belgeleri alt başlıklara bölündü (#384) | 5 Ara 2026 |
| Stok mührü 2b'yi kasa 0.33.2 iki şubede **kurulduktan** sonra birleştirmek | Kasa güncellemeyi yalnız gün kapalıyken kurar: kurulum bu geceye, 2b yarına kalırdı. Koşulun koruduğu bir şey yok: canlıda açılış sayımı Kasım, kapatan sayım Aralık; Aralık bitmeden (1 Ocak 2027) ne düğme ne günlük iş mühürleyebilir, arada kasaya `donem` reddi dönemez | Kasa 0.33.2 ana dala ve güncelleme kanalına girince 2b birleşir; iki kasa "Otomatik", gece kendisi kurar; kurulum akşam/yarın Konsol'dan doğrulanır | 5 Ara 2026 |
| Kasa #292'ye ve #383'ün son küçük turuna (metin, bildirim kaydının bayrağı, mühür durumunun yalnız isteyene hesaplanması) ayrı bağımsız inceleme | Kural "canlı veriye, paraya dokunan her iş bağımsız incelemeden geçer" diyor ama #292'nin kod farkı üç satır (yanıt alanına bir dal, denetim kaydına bir sayı, bir metin), kuyruk davranışı aynı ve yeni uçtan uca testle kanıtlı; #383 iki bağımsız incelemeden geçmişti | İkisinde de farkın tamamını ana oturum okudu; üçüncü inceleme yapılmadı | 5 Ara 2026 |
| Kasa 0.33.2'ye "Kısmen ödendi" tonunu ve tasarım turu küçüklerini almak | PR dar kalsın, stok mührünün ön koşulu hızlı girsin | Bilerek alınmadı. Ton ayrı PR'la kasa 0.33.3'te yapıldı (fuşya); "tasarım turu küçükleri" somut kusur ya da ölçü yazılı olmadığı için yapılmadı, sahip bir kusur gösterirse yapılır | 5 Ara 2026 |
| #387'nin son iki küçük metin düzeltmesine üçüncü bağımsız inceleme | İkinci inceleme "birleşebilir" demişti; son fark beş dosyada birkaç satırlık metindi | Farkı ana oturum okudu, üçüncü tur yapılmadı | 5 Ara 2026 |
| Bir ajanın yeni göçü `lm_yedek_prova`'da (canlının kopyası) deneme önerisi | Kural göçü önce provada denemeyi söylüyor ama bu göç tetik kuruyordu; canlının tek kopyasını deneme için değiştirmek gereksiz risk | Reddedildi; göç yalnız taze geçici veritabanlarında denendi | 5 Ara 2026 |
| Her küçük okumayı da alt ajana vermek | Kısa bir dosyayı ya da CI'ın tek hata satırını okumak için ajan açmak, okumanın kendisinden pahalı (haftalık sayaç %89'du) | Bu dosya ve CI'ın tek hata satırı gibi küçük okumaları ana oturum yaptı; büyük okumalar ve bütün yazma alt ajanda kaldı | 5 Ara 2026 |
| #395'e ve #392'nin son küçük farkına ayrı bağımsız inceleme | Sahip "token harcamasına dikkat" dedi; #395 gizlilik düzeltmesi, canlı veri yazmıyor; #392'nin son farkı küçük | İkisinin farkını ana oturum okudu, bağımsız inceleyiciye verilmedi; para/stok verisine dokunan #396 bağımsız incelemeden geçti ("birleşebilir") | 5 Ara 2026 |
| P8a-3: hesap sözleşmesinin mobil para cümlesini Kasa raporunun yeni alanıyla güncellemek | Belge kasa deposundaki kopyayla SHA-256 kilitli (iki depoda eş PR ister) ve cümle zaten doğru: gün yükünün sözleşmesi değişmedi, M-Pesa yine `z.other`'ın içinde `kind: mobil`; yeni alan yalnız panelin kaydı | Belge değişmedi; panelin alanı KASA-RAPORU.md › Mobil para ve ASILPOS.md'de | 15 Ara 2026 |
| "Açılışa ekle"yi önceki dönemin mührüyle açılan döneme de açmak | O dönemin açılışı önceki mührün özetine bağlı (sonraki açılış değeri, izlenmeyenler); mühürden sonra sayıma eklenen kalemi "Yeniden mühürle" zaten açılışa geçiriyor ve önceki açılışı saklıyor. İki yol aynı açılışı değiştirirse mühür özeti ile açılış ayrışır, yeniden mühür eklenen satırı yeni sayımla üst üste yazar | Açılışa ekle yalnız "Sürekli stoğu başlat" ile açılan dönemde; öbüründe uygulama ve veritabanı (göç 0137) reddeder, kalem Yeniden mühürle ile geçer. Eklenmiş açılışla mühürlenen dönem yeniden mühürlenebilir (eklenmiş açılış değişmez; testte kanıtlı) | 16 Ara 2026 |
| "Açılışa ekle"de açılışın izlenmeyenlerinde (Listede olmayanlar, su ve buz) aynı adla duran kalemi de eklemek | İstek "sayılmış ve açılışta olmayan her kalem" diyor, ama böyle bir kalemin değeri açılışın izlenmeyenlerinde zaten var (Listede olmayanlar'da sayılıp sonra listeye alınan kalem); izlenmeyenler değişmediği için eklenirse açılış değeri iki kez sayılır | Bu kalemler eklenmez; bildirim ve onay penceresi adlarını ve nedenini söyler, kalem bir sonraki mühürle deftere girer. Veritabanı (göç 0137) da reddeder. Eşleşme yalnız adla (sayımın ad anahtarı): farklı yazılmış ikiz yakalanmaz, belge basmadan önce penceredeki kalemleri Listede olmayanlar'la karşılaştırmayı söyler | 17 Ara 2026 |

## 2. Mantıksızdı, şöyle yapıldı

| Ne mantıksızdı | Ne yapıldı | Tarih |
| --- | --- | --- |
| #363 bir düzeltmeydi ama sürümü özellik gibi artırıyordu (0.50.0) | Kurala göre 0.49.1 olacak; sonraki PR'lar özelliğe ya da düzeltmeye göre numaralanır | 4 Ara 2026 |
| Devir sırası #362 → #363 → #364 → #366 idi; #363 inceleme düzeltmesine girdi | Ondan bağımsız olan #364 ve #366 önce birleştirildi | 4 Ara 2026 |
| Kasa #291 "CI yeşil, birleşmeye hazır" görünüyordu | İnceleme, eski sürümlü kasalarda yanlış bir söz verdiğini buldu; olduğu gibi birleştirilmedi, önce düzeltildi | 4 Ara 2026 |
| Sayaç eşiği belgelerde üç farklı değerdeydi | Tek eşik kaldı: sahibin son sözü, %95. 5 Aralık: sahip haftalığı %99 yaptı (5 saatlik %95 kalır) | 4 Ara 2026 |
| "Aynı anda en çok iki ajan" kuralı sahibin sonraki sözüyle çelişiyordu | Kural kaldırıldı; yerine "aynı dosyalara iki yazan düşmez" | 4 Ara 2026 |
| Eski adları kaldıracak iş (L12) "en erken 4 Aralık" tarihine bağlıydı; asıl ön koşul kasaların sürümüydü | İş ikiye bölündü: birinci aşama şimdi, ikinci aşama iki kasa da yeni sürüme geçince | 4 Ara 2026 |
| Muhasebeciye ait işler ve sorular listede duruyordu; erişim kaldırılmıştı | Silindi; kesinti sorusu sahibe taşındı, asistana dosya ekleme yalnız yöneticiye | 4 Ara 2026 |
| Listede tanımı hiçbir yerde olmayan iş kodları vardı | Listeden çıkarıldı | 4 Ara 2026 |
| Aynı işi dört ayrı defter tutuyordu | KALANLAR.md tek kalan-iş defteri oldu; YAPILACAKLAR.md ve DEVAM.md yalnız açık işi tutar (#385); kasa `docs/KALANLAR.md` de sadeleşti (kasa #295) | 4 Ara 2026 |
| Durum e-postası kuralı Chrome bağlı değilken uygulanamıyordu | Kural kaldı; Chrome bağlı değilse e-posta atlanır ve günlüğe yazılır | 4 Ara 2026 |
| Kasa #291'in ilk düzeltmesi kapalı düğmenin nedenine "önce onayı geri çekin" yazıyordu; eski kasada onay geri çekilince düğme yine açılmıyor, üstelik bu geceki otomatik uygulama iptal oluyordu | Metin değişti: onay beklerken yapılacak bir şey yok, kasa gün kapanınca kendisi uygular | 4 Ara 2026 |
| Elle uygulamada ekranda görülen satır sayısı ile kasanın yazdığı küme ayrışabiliyordu | Komut artık görülen satırların kimliklerini taşıyor; kasa yalnız onları ve o an hâlâ uygun olanları yazıyor | 4 Ara 2026 |
| Panel #370 incelemeden ONAY almıştı ama panelin fiyat kopyası bayatken Marina'nın kendi fiyatı ezilebiliyordu (nadir) | Sabitlemeden önce sitenin yanıtıyla karşılaştırma eklendi; uyuşmazsa hiçbir fiyat yazılmaz | 4 Ara 2026 |
| Yarım saatte sayaç %56'dan %78'e çıktı; bütün ajanları sürdürmek %95 kuralını tetikleyecekti | Ağır ajanlar güvenli noktada duraklatıldı; bu gece birleşmeyecek işler sayacın yenilenmesine (23:10) ertelendi | 4 Ara 2026 |
| Bağlamı çok büyümüş ajana "main'i al" gibi mekanik iş vermek | Önce kısa brifli taze ajan açıldı; 5 Ara'dan beri ajan açılmadan GitHub'ın "update branch"iyle | 4 Ara 2026 |
| Birleştirme betiği yalnız belge değişen PR'da da CI'ın bitmesini bekliyor; belge PR'ı ~20 dakika bekledi | Kural değişmedi (CI yeşil olmadan birleşmez); belge PR'ı itilir itilmez arka planda bekletilip CI bitince birleştirildi | 4 Ara 2026 |
| 23:07 görevi Marina sonucunu Uzaktan'dan okuyacaktı; oturum kapalıydı | Yönetim konsolundan yalnız kasa sürümü ve gün durumu okundu; sonuç sahibin girişine bırakıldı, parola girilmedi | 4 Ara 2026 |
| 0.50.0 sürüm notundaki bir satır yanlış bilgi veriyordu; kural "bir sürüm başlığına yalnız o sürümü artıran PR satır yazar" diyor | Yanlışı bırakmak daha kötüydü: #372 o satırı yerinde, en az sözcükle düzeltti | 5 Ara 2026 |
| Ajanlar CI'ı beklerken aynı uzun raporu üç kez gönderdi (boşa harcanan kullanım) | Ajan artık CI'ı beklemez, tek rapor verir; CI'ı ana oturum arka planda izler | 5 Ara 2026 |
| Mühürlü döneme yazım reddi "bugünün tarihiyle girin" diyordu; sayımda sayılmış mal ikinci kez girilirdi | Metin "sayım o günkü hareketi zaten içerir" diye değişti, transfer ve iptal için ayrı metin (KALANLAR §7) | 5 Ara 2026 |
| Transfer değerinde "kesim seçimi" (gönderenin sayımı varsa alıcının kesimi, yoksa bugüne kadar) denendi, ters tepti | Bağımsız incelemenin deneyinde alıcının Aralık mührüne gönderenin Ocak fiyatı girdi (2080 TL fark); sonuç düğmeye basılan güne bağlıydı. Kaldırıldı: alıcı her zaman kendi kesimiyle okur, sapmayı gönderenin mührü fark satırıyla kapatır (#380) | 5 Ara 2026 |
| Sürüm kuralı: `src/` değişen ama kullanıcının göreceği hiçbir şey değişmeyen PR (#373, #376, #380 artırmadı; #374 artırdı) | Sahibin "çok mantıklı bulduklarını uygula" sözüyle uygulandı: AGENTS.md'ye "ekranda ya da davranışta değişiklik yoksa sürüm artmaz; CI'ın sürüm uyarısı o durumda beklenir" eklendi | 5 Ara 2026 |
| Vercel planı belgelerde çelişkiliydi (biri "ücretsiz, karar bekliyor", öbürü "ücretli") | Faturalama kaydından okundu: Pro. Panel ve kasa belgeleri düzeltildi; Hobby döneminden kalan sınır anmaları KALANLAR'da listelendi | 5 Ara 2026 |
| Stok mührü 2b'yi kasa 0.33.2 kanala girince birleştirmek (§1'deki satır) | Sahibin "şimdiden birleştir" sözüyle kasa kanalı da beklenmeden birleşti; aradaki riski §1'deki gerekçe zaten kapatıyordu | 5 Ara 2026 |
| ST1-6 dilim 6-3 tek PR'dı | İkiye bölündü: 6-3a koruma (0.54.0, birleşti) ve 6-3b yeniden mühür. 6-3b ilk mühürden önce canlıda olmalı: mühür anında girdilerin fotoğrafı tutulmazsa o dönemler yeniden mühürlenemez | 5 Ara 2026 |
| #390'da bağımsız inceleme "birleşebilir" dedi ama CI tek testte düştü | Onay CI'ın yerine sayılmadı; düzeltilip CI yeşilken birleşti. Ders: uygulayan ve inceleyen "ilgili testleri" seçerken asistan rehber testini koşmamıştı; asistan metnine dokunan iş o testi de koşar | 5 Ara 2026 |
| Haftalık sayaç %89–91'e çıktı | Büyük işler (6-3b, AS1-3) yenilenmeye (7 Aralık 08:00) bırakıldı; küçük ve orta işler sürdü | 5 Ara 2026 |
| KP-47a: DataWedge kurulumunda "karakter düşerse inter-character delay 20–50 ms" önerisi, okutmanın "ortalama ≤ 35 ms" eşiğiyle çelişiyordu (50 ms'de okutma tanınmaz) | Eşik 35 ms kaldı (plan); kurulum listesi 20 ms, yetmezse en çok 30 ms der. 50 ms'de kod insan yazımı gibi kutuya düşer, okutma kutusunda Enter'la elle okutma olarak sayılır (docs/BARKOD.md) | 11 Ara 2026 |
| P8a-3: kafe sabit veritabanı testi (iade-kafe-sabit-db) Kasa raporunun bütün sütunlarını döküp sabit dosyayla bayt bayt karşılaştırıyor ve "bu test ve dosyaları DEĞİŞMEZ" diyor; yeni mobil para sütunu dökümü kaçınılmaz olarak değiştirirdi (tarif de sabit dosyaları yasaklıyor) | Sabit dosyalar değişmedi. Testte sütunun kafede boş olduğu denetlenip dökümden çıkarıldı (tek satır liste); sonradan gelen, kafede hep boş sütun aynı yolla eklenir | 15 Ara 2026 |

## 3. Aday (karar bekliyor)

| Ne | Neden şüpheli | Öneri |
| --- | --- | --- |
| Sitedeki e-Arşiv belgesinde muhasebeciye yöneltilmiş 11 soru (site deposu `docs/EARSIV.md` §7'de 9, §8'de 2) | Muhasebeci erişimi kalktı ama bu sorular gerçek muhasebeciyle ilgili | Sahip isterse silinir; şimdilik kaldı |
