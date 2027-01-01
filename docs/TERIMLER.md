# Terimler (panelde üzerine gelince açılan açıklamalar)

Panelde sade Türkçeye çevrilemeyen ya da kısa kalması gereken sözcükler kesik alt çizgiyle yazılır. Üzerine gelince (bilgisayarda), dokununca (telefonda) ya da klavyeyle odaklanınca kısa açıklaması açılır; Esc kapatır. Aşağıda hepsi ekran bölümüne göre sıralıdır. Bu belge `src/lib/terimler.ts`'den üretilir (`npm run asistan:bilgi`), elle değiştirilmez; açıklamayı değiştirmek için o dosya düzenlenir.

## Menünün kaynağı

- **Geçiş dönemi:** Menünün siteden panele taşındığı ara dönemdir. Kasa hem sitedeki ürünleri hem panelden eklediğiniz yeni ürünleri alır; hiçbir şey kaybolmaz ve istediğiniz an eski düzene dönebilirsiniz. (İngilizce ekranda: Transition period)
- **Geçiş raporu:** Kasanın “şimdi panele geçsek ne olur?” diye yaptığı deneme karşılaştırmasıdır. Hiçbir şeyi değiştirmez; yalnız panelle kasadaki ürünlerin tuttuğunu ya da tutmadığını gösterir. (İngilizce ekranda: Transition report)
- **Engel:** Menüyü tamamen panele almayı durduran sorundur; örneğin aynı ürünün iki ayrı kayıtta olması. Engel çözülmeden geçiş yapılmaz. (İngilizce ekranda: Blocker)

## Hesap kuralı

- **Hesap kuralı sürümü:** Rakamların hangi yöntemle hesaplanacağını ay ay seçtiğiniz numaradır. Sürüm 1 bugünkü yöntemdir; yeni sürüm yalnız seçtiğiniz aydan itibaren geçerli olur, kapanmış aylar değişmez. (İngilizce ekranda: Calculation rule version)
- **Tek kuruş politikası:** Her tutarın kuruşa yuvarlanması ve toplamların bu yuvarlanmış tutarlardan oluşmasıdır. Satırların toplamı ile toplam hep birbirini tutar; ay kârı birkaç kuruş değişebilir. (İngilizce ekranda: Single rounding policy)
- **Yasal bordro:** Personel giderinin, bordrodaki gerçek kesintilerle (SGK, gelir ve damga vergisi) hesaplanmasıdır. Asgari ücretin üstündeki maaşlarda personel gideri bugünkünden yüksek çıkabilir. (İngilizce ekranda: Statutory payroll)

## Stok

- **Sürekli stok:** Stoğun ay sonu sayımını beklemeden gün gün izlenmesidir: sayımdaki miktara faturayla giren mal eklenir, satılan ürünlerin reçetesine göre düşen çıkarılır. Elinizde ne kaldığını her gün görürsünüz. (İngilizce ekranda: Perpetual stock)
- **İlk giren ilk çıkar (FIFO):** Önce alınan malın önce satıldığı varsayılır. Rafta kalan mal en son alınanlardır; değeri de o alımların fatura fiyatıyla hesaplanır. (İngilizce ekranda: First in, first out (FIFO))
- **Ortalama maliyet:** Eldeki malın birim fiyatının, miktara göre ortalamasıdır. Yalnız bilgi içindir: stoktan çıkış yine en eski alımın fiyatıyla hesaplanır. (İngilizce ekranda: Average cost)
- **Bekleyen girişler:** Faturada görünen ama stoğa henüz girmemiş kalemlerdir. Nedeni yanında yazar (ör. hammaddeye bağlı değil); çözülünce kendi gününe girer. (İngilizce ekranda: Pending receipts)

## Paraşüt

- **Çarpan:** Faturadaki 1 birimin kaç hammadde birimi ettiğidir: 1 kg = 1000 gr, 1 L = 1000 ml, 1 koli = 12 adet gibi. Alınan miktar bununla hesaplanır, birim fiyat da buna bölünür. (İngilizce ekranda: Multiplier)

## Kasa raporu

- **Kör sayım:** Kasiyer çekmecedeki parayı, “olması gereken” rakamı görmeden önce sayıp kilitler; fark ancak sayım kilitlendikten sonra görünür. Böylece sayım rakama uydurulamaz. (İngilizce ekranda: Blind count)
- **Yazarkasa:** Vergi için satışı kaydeden resmi (mali) cihazdır. Gün sonunda o günün toplam satışını gösteren Z raporunu basar; Z no, o raporun sıra numarasıdır, fişin numarası değildir. (İngilizce ekranda: Cash register (ÖKC))
- **Devir:** Önceki günün kapanış nakdinin ertesi günün açılışı olarak aktarılmasıdır. Açılış devirle tutmuyorsa arada kayıtsız para girmiş ya da çıkmış olabilir. (İngilizce ekranda: Carry-over)

## İşlem geçmişi

- **Asistan aracılığıyla:** İşlemi kişi, panel asistanının hazırladığı kartla yaptı; kaç kez sorulduğu yanında yazar (sorulmadan, bir onayla, iki onayla). Kayıt yine o kişinin adına yazılır; asistan kendi başına hiçbir şey değiştirmez. (İngilizce ekranda: Via the assistant)
