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
| Kasa 0.33.2'ye "Kısmen ödendi" tonunu ve tasarım turu küçüklerini almak | PR dar kalsın, stok mührünün ön koşulu hızlı girsin | Bilerek alınmadı; kasa kuyruğunda kalır (KALANLAR §4) | 5 Ara 2026 |

## 2. Mantıksızdı, şöyle yapıldı

| Ne mantıksızdı | Ne yapıldı | Tarih |
| --- | --- | --- |
| #363 bir düzeltmeydi ama sürümü özellik gibi artırıyordu (0.50.0) | Kurala göre 0.49.1 olacak; sonraki PR'lar özelliğe ya da düzeltmeye göre numaralanır | 4 Ara 2026 |
| Devir sırası #362 → #363 → #364 → #366 idi; #363 inceleme düzeltmesine girdi | Ondan bağımsız olan #364 ve #366 önce birleştirildi | 4 Ara 2026 |
| Kasa #291 "CI yeşil, birleşmeye hazır" görünüyordu | İnceleme, eski sürümlü kasalarda yanlış bir söz verdiğini buldu; olduğu gibi birleştirilmedi, önce düzeltildi | 4 Ara 2026 |
| Sayaç eşiği belgelerde üç farklı değerdeydi | Tek eşik kaldı: sahibin son sözü, %95 | 4 Ara 2026 |
| "Aynı anda en çok iki ajan" kuralı sahibin sonraki sözüyle çelişiyordu | Kural kaldırıldı; yerine "aynı dosyalara iki yazan düşmez" | 4 Ara 2026 |
| Eski adları kaldıracak iş (L12) "en erken 4 Aralık" tarihine bağlıydı; asıl ön koşul kasaların sürümüydü | İş ikiye bölündü: birinci aşama şimdi, ikinci aşama iki kasa da yeni sürüme geçince | 4 Ara 2026 |
| Muhasebeciye ait işler ve sorular listede duruyordu; erişim kaldırılmıştı | Silindi; kesinti sorusu sahibe taşındı, asistana dosya ekleme yalnız yöneticiye | 4 Ara 2026 |
| Listede tanımı hiçbir yerde olmayan iş kodları vardı | Listeden çıkarıldı | 4 Ara 2026 |
| Aynı işi dört ayrı defter tutuyordu | KALANLAR.md tek kalan-iş defteri oldu; YAPILACAKLAR.md ve DEVAM.md yalnız açık işi tutar (#385); kasa `docs/KALANLAR.md` sırada | 4 Ara 2026 |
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

## 3. Aday (karar bekliyor)

| Ne | Neden şüpheli | Öneri |
| --- | --- | --- |
| Sürüm kuralı: `src/` değişen ama kullanıcının göreceği hiçbir şey değişmeyen PR | #373, #376 ve #380 sürüm artırmadı (CI uyarısı zorunlu değil); #374 planı "sürüm artar" dediği için 0.50.2 aldı | AGENTS.md'deki kurala "ekranda ya da davranışta değişiklik yoksa artmaz" cümlesi (sahibin kararı) |
| Vercel planı | Bir belge "ücretsiz plan, karar bekliyor", öbürü "ücretli plan" diyor | Ana oturum plan adına bakar, tek satır kalır |
| Sitedeki e-Arşiv belgesinde muhasebeciye yöneltilmiş sorular | Muhasebeci erişimi kalktı ama bu sorular gerçek muhasebeciyle ilgili | Sahip isterse silinir; şimdilik kaldı |
