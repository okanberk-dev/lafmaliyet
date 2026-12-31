# Bugün

Ekran: **Bugün** (`/panel/bugun`; menüde Genel bakış'ın hemen altında, telefonda alt menüde **Bugün**). "Bugün ne
yapmam gerekiyor, ne bitti?" sorusunun cevabı tek ekranda. Personel ve müdür girişte burada açılır; yöneticinin ana
sayfası Genel bakış olarak kalır.

Ekranda yeni bir yazma eylemi yok: her satır ilgili ekranın doğru yerine götürür, hatırlatıcıyı tamamlamak ve ödemeyi
"Ödedim" demek var olan eylemlerle yapılır.

## Düzen

Başlıkta iş günü ve durum: "23 Ekim Cuma · 3 iş bekliyor (1 sorun) · 2 hatırlatıcı", "Şimdilik iş yok · 2 iş
sonra" ya da "Bugünün işleri tamam". Gece yarısından 05:00'e kadar gün "23 Ekim Cuma gecesi" diye yazar.

Geniş ekranda (xl) solda Yapılacaklar, sağda öteki kartlar (mağazada Bugün mağazada, Şubelerde dün / bugün, İçgörüler,
Kritik stok, Hatırlatıcılarım, Yaklaşan ödemeler, Bugün kafede; herkes kendi kartlarını görür); telefonda tek sütun, bu
sırayla.

### İş, hatırlatıcı, ödeme ve ciro kartları

| Kart | Kimde | İçerik |
|------|-------|--------|
| **Yapılacaklar** | İkisi | Üç bölüm: **Şimdi** (sorunlu ve yapılacak işler), **Sonra** (zamanı gelmemiş), kapalı **Tamamlananlar**. İlk sorunlu iş (yoksa ilk yapılacak) **sıradaki**dir: siyah çerçeve ve "Sıradaki: Raporu gir →" hapı. Dünkü kontrol listeleri (`liste-dun`) başka yapılacak ya da sorunlu satır varken hiçbir rolde sıradaki olmaz (geçmişe bakmaktır); süresi işleyen bir kontrol listesi varken "Gecikti" yazan liste de olmaz. Yöneticide altta "Ayın işleri Genel bakış'ta →" (para birimi Türk lirası olmayan şubede yok) |
| **Hatırlatıcılarım** | İkisi | Geciken ve bugünkü hatırlatıcılar (en çok 6; fazlası "Tümü (14)"). ✓ ile tamamlanır, bildirimde "Geri al" |
| **Yaklaşan ödemeler** | Yönetici | Genel bakış'taki kartın aynısı: geciken ve 7 gün içindekiler (en çok 4; fazlası "Tümü (n)"), tek dokunuşla "Ödedim". Şube seçiliyken işletme geneli ödemelerin yalnız sayısı yazar (Hesabım › Şube görünümü › İşletme geneli kayıtlar "Tutarla göster" değilse) |
| **Şubelerde dün / bugün** | Yönetici ve müdür (yalnız kendi şubesi) | Sağ sütunun başında (Design Lab'in "Şube günlük ciro özeti"; B ve C varyantlarının birleşimi). Karttaki bütün şubeler bugünün gün sonunu gönderdiyse bugün, yoksa dün (yarım günün toplamı gösterilmez). Üstte şubelerin toplam cirosu (ödenmez / ikram hariç, `src/lib/cash-revenue.ts`), geçen haftanın aynı gününe göre değişim (yalnız iki günde de verisi olan şubelerle), fiş sayısı, son sekiz günün toplam cirosunun çizgisi (Arc UI sparkline: gün sonu gelmeyen gün çizilmez, eksik şubeli günün adında "n şube eksik"; üzerinde gezinince o günün cirosu; `dailyTrend`); altında ödeme dağılımı (kart, nakit, yemek kartı, online, diğer; renk yanında ad, tutar ve pay). Şube satırı: ciro, değişim, fiş ve ortalama fiş, AsilPOS'tan geldiyse "AsilPOS gün sonu", eski kasa kaydından geldiyse "Eski kasa kaydından", kasa farkı 1 ₺ ya da fazlaysa "Kasa eksik / fazla …" rozeti; gün sonu yoksa "Gün sonu yok". Satır o şubenin o günkü Kasa'sına götürür (`?gun=…&sube=…`). Kaynak önceliği ay rakamınınkiyle aynı (`tillRows`): kasa raporu > AsilPOS gün sonu (geçiş gününden itibaren) > kapanmış eski kasa kaydı (yalnız ay rakamına yedek ayarı açıkken ve eski kasa günlerinde; Ayarlar'daki anahtarı 29 Kasım 2026'da kaldırıldı, kayıtlı değer okunur; föyün kasa farkı yazılmaz; denetim 13 Kasım HM-09). laffogato.net online kanalı bu kartta yok. "Tümü"de Türk lirasıyla çalışan bütün açık fiziksel şubeler; şube seçiliyken kişinin Hesabım › Şube görünümü › Şubeleri yan yana seçimine göre "Yalnız seçili şube" (varsayılan) ya da "Yan yana". Yurt dışı şubesi seçiliyken yalnız o şube, kendi para biriminde (`src/lib/branch-day.ts`, `src/server/data/branch-day.ts`, `tests/branch-day.test.ts`). Okunamazsa ya da ne o günün ne geçen haftanın verisi varsa kart çizilmez |

### İçgörü, stok, kafe ve mağaza kartları

| Kart | Kimde | İçerik |
|------|-------|--------|
| **İçgörüler** | Yönetici | Şubelerde dün / bugün'ün altında, en önemli 3 not (başlık ve rakam; kasa satırlarından çıkanlar: ciro, fiş, ödenmez / ikram, kasa farkı), altında Genel bakış'a bağlantı ([ICGORULER.md](ICGORULER.md)). Okunamazsa ya da online kanal seçiliyse kart çizilmez |
| **Kritik stok** | İkisi | İçgörüler'in altında; seçili şubede ("Tümü"de tahmini olan her şubede) tükenmek üzere olan en çok 4 malzeme ve Eldeki stok'a ya da Tahmini stok'a bağlantı. Tutar yazmaz; sürekli stoğu açık şubede personel miktar da görmez. Kritik malzeme yoksa çizilmez ([STOK-TAHMINI.md](STOK-TAHMINI.md)) |
| **Bugün kafede** | İkisi | Karaoke odası (süren oturum ya da "Süre doldu", iş gününün rezervasyonları ve rezervasyonsuz oturumları, sıradaki; ödenmemiş tutma ve iptal sayılmaz) ve uygulama siparişleri ("2 açık uygulama siparişi · 1 teslime hazır"; yalnız sayı, liste son 30 dakikada siteden doğrulanmadıysa yazılmaz: bağlantı kopmuş olabilir; Siparişler ekranına götürür). Ardından bugünün vardiyası. Satırın kendi adresi varsa ona götürür, yoksa Karaoke'ye (karaoke kullanılmayan şubede Siparişler'e). Sonda Siparişler ekranının Tükenenler kartıyla kapatılıp hâlâ satışta olmayan ürünler: "Tükendi: Tiramisu, Cheesecake" (en eskisi önce, en çok 3 ad), `/panel/siparisler#tukenenler`'e götürür; personelin kaydı 16 saatten eskiyse uyarı rengi ve "Tiramisu 2 gündür tükendi: geldiyse satışa açın" (dalga 10 §2.1, [SITE-MENU.md](SITE-MENU.md) › Personel: Tükendi / Satışa aç). "Bar ekranı" düğmesi aynı yere götürür. Tutar ve sipariş sahibinin adı yazmaz. Yazacak satır yoksa kart görünmez (laffogato.net bağlı değilse karaoke satırı yalnız bugün oturum varsa çıkar) |
| **Bugün mağazada** | İkisi | Yalnız mağaza (perakende) şubesinde, "Bugün kafede"nin yerinde ve sağ sütunun başında: süren sayım, taslak mal kabul; yönetici ve müdürde onay bekleyen sayım, tamamlanmayı bekleyen stok çıkışı, az kalan ve eksiye düşen ürünler; bugünün vardiyası. Yalnız sayı ve bağlantı (aşağıda **Mağaza şubesinde**) |

### Telefonda görünüm

**Telefon deseni** (29 Eki 2026, [planlar/ux-sade.md](planlar/ux-sade.md) §4.8; [TASARIM.md](TASARIM.md) §6 "Uyarı
bütçesi"): Yapılacaklar'da yalnız **sıradaki** iş tam kart (açıklamasıyla); öteki işler "Diğer {n} iş" düğmesinin
arkasında, açıklamasız tek satır. Kartın en altında yan yana tek satır: **Sonra (n)**, **Tamamlananlar (n)** ve
yöneticide "Ayın işleri Genel bakış'ta" bağlantısı; düğmeler (`aria-expanded`) listeyi satırın altında tam genişlikte
açar. Telefonda "Şimdi" başlığı yalnız ekran okuyucuya. Sıradaki iş yoksa bütün işler tek satır, düğme yok. Geniş
ekran aynı (Sonra açık bölüm, Tamamlananlar kapalı `<details>`). Ödeme düğmesi "Ödedim" (boş daire, ikincil); yeşil
"Ödendi" yalnız durum rozeti. Personelde sesli uyarıların kilidi sayfanın içindeki "Sesli uyarılar kapalı" satırıdır
(yüzen düğme yok).

## Satırlar

Durumlar Genel bakış'taki "Bu ayın işleri"yle aynı: **Tamam**, **Yapılacak**, **Sorun var**, **Sonra**. Satırlar
bu sırayla yazılır; bölümler sırayı korur.

| Satır | Kimde | Kural |
|-------|-------|-------|
| Günlük işler (`isler`) | Yönetici | Yalnız canlıda: sabah işi çalışmadı / hata verdi / yarıda kesildi, Paraşüt işi hata verdi / yarıda kesildi, günlük işlerin anahtarı tanımlı değil (`CRON_SECRET`; Genel bakış şeridinin "ciddi" uyarıları, `src/server/jobs/alerts.ts`) → sorun var, en üstte, Ayarlar › Günlük işler. Paraşüt eşitlemesinin hatası burada söylenir (Faturalar satırında değil; zildeki gibi ayrı bir "Paraşüt eşitlemesi başarısız" satırı yok): Paraşüt işinin hatası, sonradan başarılı bir eşitleme olana kadar görünür. Sabah işi eşitlemeyi yeniden dener; o ya da Paraşüt › Şimdi eşitle başarılı olunca satır kalkar |
| Dünkü kasa raporu (`kasa-dun`) | İkisi | Yönetici: farkı (eksik sorun, fazla yapılacak, tutuyorsa tamam), "Mehmet · Z … · nakit … · kart …", güncellendiyse ve not. **Açılış devirle tutmuyor** ya da **Ertesi gün düzeltildi** satırı "sorun var" yapar (eski kasa gününde raporun saklanan kasa föyünden farklı olmasının **Eski kasa kaydından farklı** işareti 29 Kasım 2026'da canlı bağlantıyla birlikte kaldırıldı; [planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)). Girilmediyse yapılacak (personel bugün de girebilir); personel "kafe kapalıydı" dediyse "Onay bekliyor", eylem "Onaya bak" (dalga 10 §2.9). "Tümü"de birden çok kasa açıkken yöneticiye şube başına bir satır. AsilPOS'un gün sonu gelip çekmece sayılmadıysa iki rolde de rozet "Sayım yok" (iş AsilPOS'ta saymaktır). Personel gönderilmiş raporu görmez; yalnız şunları görür: AsilPOS'tan yazılan raporun gün sonu fotoğrafı bekliyorsa "Dünkü gün sonu fotoğrafı"; rapor girilmediyse "{dün} raporu girilmedi. Kafe açıktıysa bugün girin; kapalıysa raporun sayfasında “Kafe kapalıydı” deyin. Yarından itibaren yöneticinin onayıyla girilir." (§2.6; mağazada "kafe" yerine "mağaza" yazar). Kapalı bildirimi beklerken rozet "Onayda" ve "Ahmet kapalıydı dedi (onay bekliyor). …"; onaylandıysa satır yok; reddedildiyse ve gün hâlâ açıksa "Yönetici bildirimi reddetti{: not}. Raporu bugün girin." (§2.9). Kasa hiç kullanılmadıysa ya da ilk rapor dünden sonraysa satır yok |
| Dünkü kontrol listeleri (`liste-dun`) | İkisi | Yönetici: dünün tamamlanmayan ya da sorunlu (aralık dışı ölçüm, "Sorun var"; sonradan düzeltilen dahil) listesi varsa sorun var: "Kapanış: 3 madde yapılmadı · Bar buzdolabı sıcaklığı: 6 °C (0–4 °C)", rozet "1 eksik" ya da "2 sorun". Dünün kasa raporu da yoksa (kasa kullanılmaya başladıysa) "Kasa raporu da yok; kafe kapalıysa önemsemeyin." Kontrol geçmişinin o gününe götürür ([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md)). Personel (dalga 10 §2.5): yapılacak (sorun değil), yalnız açık sorunlar ve başlamış listelerin eksik maddeleri; hiç açılmamış liste yalnız dünün kasa raporu varken (kafe açıktı) yazılır; eylem "Geçmişe bak" (son 7 gün). Dün onaylı kapalıysa ve liste açılmadıysa satır yok; kapalı bildirimi beklerken açıklamanın sonunda "Personel kapalıydık dedi (onay bekliyor)" |
| Ödemeler (`odeme`) | Yönetici | Geciken sorun var ("Ödendiyse işaretleyin"), bugünkü yapılacak, ikisi de yoksa tamam (yaklaşanlar bilgi) |
| Hakedişler (`komisyon`) | Yönetici | Yemek kartı ya da platform hakedişinin son günü geçtiyse ve "Hakediş geldi" işaretlenmediyse sorun var: "Pluxee hakedişi (Eylül satışları): son gün 20 Ekim. 1 hakediş daha gecikti. Geldiyse işaretleyin.", rozet "2 gecikti", Komisyon & hakediş'e götürür. Ay hakedişin satış ayıdır (ayın 1–5'inde kesilen yemek kartı faturası önceki ayındır; platformda son gün 90 güne kadar sonra), bu yıldan değilse yılıyla yazılır ("Ekim 2025 satışları"). Geciken yoksa satır yok ([KOMISYON.md](KOMISYON.md)) |

### Fatura, fiyat ve onay satırları

| Satır | Kimde | Kural |
|-------|-------|-------|
| Faturalar (`fatura`) | Yönetici | Kontrol bekleyen fatura ya da kasadan faturalı alım (faturası yok, Aylık harcamalar'a yazılmadı; denetim E-42) varsa yapılacak, yoksa tamam. Aylık harcamalar'a yazılmışken faturası gelen kasa alımı (iki kez sayılıyor: gider kaydını silin) da sayılır. Yalnız kasa alımları varsa rozet "2 kasa alımı" ve Faturalar'daki karta götürür |
| Ürün bağlantıları (`urun`) | Yönetici | Hammaddeye bağlanmayı bekleyen fatura ürünü varsa |
| Fiyatı girilmemiş hammaddeler (`fiyat-yok`) | Yönetici | Paket fiyatı 0 olan etkin hammadde varsa (çoğu sayımda "Listeye ekle" ile eklenen); faturadan gelen ilk fiyatı onay bekleyen sayılmaz, o "Fiyat onayı"nda (E-06) |
| Onaylar (`onay`) | Yönetici | Onay bekleyen reçete önerisi ya da personel isteği varsa ([ONAYLAR.md](ONAYLAR.md)): rozet "4 bekliyor". Yalnız reçete önerisi varken "Personelin önerdiği 2 reçete değişikliği ve 1 yeni ürün önerisi onay bekliyor: Latte, Mocha…"; personel isteği de varsa türler tek satırda ve en eskisinin beklediği: "1 kasa düzeltmesi · 2 reçete değişikliği · 1 geç zayi / ikram · en eskisi 2 gündür" (karaoke sayacı silme isteği zayinin ardından). Tutar yok. Onaylar'a götürür |
| Fiyat onayı (`fiyat-onay`) | Yönetici | Onay bekleyen hammadde fiyatı varsa (Hammaddeler › Onay bekleyen fiyatlar): Paraşüt faturasında şimdikinden %40'tan fazla farklı gelen ya da fiyatı olmayan hammaddenin çarpanı faturanın kg / lt biriminden gelmeyen ilk fiyatı ("Faturadan gelen ilk fiyat, çarpanı kesin değil"; onaylanana kadar maliyette 0 ₺) |
| Hammadde zammı (`zam`) | Yönetici | Fiyatı önerilenin altında kalan ürün varsa; metin Genel bakış ve zil ile aynı (zammın ayda kaç lira kâr götürdüğü) |
| Kasadaki fiyatlar (`modpos`) | İkisi | Yönetici: "Kasada değişecek 3 fiyat": eski kasada elle değiştirilip Fiyatlar › Kasaya işle'de işaretlenecekler; son 48 saatte personel işaretlediyse sonuna "Ayşe dün 3 fiyatı kasada işaretledi." Bekleyen yok ama personel işareti varsa satır tamam olur ve "Son işaretlenenler"e götürür (dalga 10 §2.2). Personel (§2.2): "Eski kasada değişecek 3 fiyat; değiştirdikçe işaretleyin. En eskisi 2 gündür bekliyor.", eylem "Listeyi aç", `/panel/kasa/fiyatlar`; kontrol listelerinden sonra, zayiden önce gelir. AsilPOS'a geçiş gününden itibaren satır yalnız yöneticide: yalnız siteye bağlı olmayan, fiyatı AsilPOS günü panelde değişen ürünler sayılır, metin "AsilPOS'ta yerel ürünse orada elle değiştirip …; AsilPOS ürünü siteden alıyorsa Ürünler › Site menüsü'nde bağlayın" der (siteye bağlı ürünün fiyatını AsilPOS siteden alır). Personelde satır yok: AsilPOS'ta ürün fiyatını kasiyer değiştiremez (denetim B11) |

### Sayım, kontrol listesi ve kasa raporu satırları

| Satır | Kimde | Kural |
|-------|-------|-------|
| Geçen ayın stok sayımı (`sayim-gecen`) | İkisi | Ayın ilk 10 gününde geçen ayın sayımı yoksa ("Girilmedi") ya da yarım kaldıysa ("12 / 40", "Sayıma devam"). Geçen aya götürür. Stok sayımı ekranı da adreste ay yokken aynı kuralla (iş günü, 05:00; tamam = listedeki her kalem sayıldı) yarım kalan geçen ayı açar ve ayı adrese yazar. Personel geçen ayın sayımını yalnız bu 10 günde değiştirir; sonrası yöneticide |
| Personelin geç sayım kaydı (`sayim-personel`) | Yönetici | Personel geçen ayın sayımını ay bittikten sonra (sonraki ayın 1'i 05:00'ten sonra; personel yalnız ilk 10 günde yazabilir) değiştirdiyse: "Ayşe, Ekim 2026 sayımını değiştirdi" · "Ay bittikten sonra 2 kayıt, 5 kalem. Geçen ayın kapanışı mal maliyetini, kârı ve bu ayın açılışını değiştirir: kontrol edin.", rozet "Kontrol et", o ayın sayımına götürür. Son kayıt son üç iş günündeyse; sonrası yalnız zilde. Kaynak işlem geçmişi (hesabı personel olan "Stok sayımı" ve "Sayım ek kalemleri" kayıtları; `src/server/data/count-alerts.ts`) |
| Fiyatsız ek kalemler (`sayim-ek-fiyat`) | Yönetici | Bu ayın ya da geçen ayın sayımında "Listede olmayanlar"a miktarıyla girilmiş, birim fiyatı olmayan kalem varsa: "Ekim 2026: 2 ek kalemin fiyatı yok: Bulaşık deterjanı, Kağıt havlu · Birim fiyatı girilmezse kapanış stoğuna 0 ₺ girer…", rozet "2 kalem", o ayın sayımının ek kalemler bölümüne götürür. Fiyat girilince kalkar (denetim E-22). Ek kalemler şube başına: birden çok şube açıkken her ayın her şubesi ayrı ("Kasım 2026 (Marina): …"), bağlantı o şubenin sayımını açar (`&sube=`) |
| Kontrol listesi (`liste-{şablon}`) | İkisi | Bugün beklenen her liste ayrı satır, açılış saatine göre (personelde yalnız "Personel doldurabilir" listeler; pasif liste yok). Aralıktan önce sonra ("08:00–11:00"), aralıkta yapılacak (başladıysa "3 / 13 madde · Ayşe · son saat 11:00" ve kalan fotoğraf), son saatten sonra sorun var ("Gecikti"; personele "Gün 05:00'te kapanır."), bitince tamam (kim, saat, geç bittiyse "geç", fotoğraf sayısı). Yöneticide açık sorunu olan bitmiş liste "1 sorun" (sorun var). Okunamazsa tek gri "Kontrol listeleri · Okunamadı" satırı |
| Zayi & ikram (`zayi`) | Personel | Gün içinde "Gün içinde" (bilgi), akşam rapor gönderilmeden "Rapordan önce" (yapılacak), rapor gönderilince tamam. Günün kayıt sayısı ve özeti. AsilPOS gününde ürünün ikramı AsilPOS'ta işaretlenir, metin bunu söyler |
| Kasa raporu (`kasa`) | İkisi | Gündüz "Akşam" (sonra), 20:00'den sonra yapılacak, gönderilince personelde "Gönderildi" (tamam), yöneticide farkı ve bütünlüğü (dünkü gibi). Personelin akşam metni günün kasasıyla: "Kapanışta eski kasadan Z raporunu alın, kasadaki nakdi sayıp girin.", AsilPOS'a geçiş gününden itibaren "Kapanışta AsilPOS'ta Günü kapat'a basın; rapor AsilPOS'tan gelir …" ve ardından eklenecek gün sonu fotoğrafı (şubenin cihazına göre Pavo'nun gün sonu fişi ya da Beko Z raporu; yurt dışında fotoğraf yok) (`eveningCashText`; denetim B11): AsilPOS gününde personel rakam girmez. Gün sonu gelince satır "Gün sonu fotoğrafı"na döner, fotoğraf eklenince tamam olur. "Tümü"de birden çok kasa açıkken yöneticiye şube başına bir satır |
| Kanalın kasası (`kanal`) | İkisi | Yalnız online kanal (laffogato.net) seçiliyken (şube ayrımı, 27 Kasım 2026; [SUBE.md](SUBE.md#şube-ayrımı-27-kasım-2026)): kasa, sayım ve zayi satırlarının yerinde tek satır "laffogato.net: kasa ve stok" · "Bu kanalın kasası ve stoğu yok: kasa raporu, sayım ve kasadaki fiyatlar şubelerde. …", rozet "Yok", "Tümü'nü göster" (`?sube=hepsi`). Önceden kanal seçiliyken Tuzla'nın kasası ve sayımı görünüyordu |
| Ay sonu stok sayımı (`sayim-son`) | İkisi | Ayın son günü: başlamadıysa "Sayıma başla", yarıdaysa "12 / 40", bittiyse tamam (sayım formundaki "kalem sayıldı" ile aynı kural) |

### Satır sırası, şube seçimi ve personelin gördüğü

Personelin satır sırası: `kasa-dun`, `liste-dun`, `sayim-gecen`, `liste-*`, `modpos`, `zayi`, `kasa`, `kanal`, `sayim-son`.

**Şube seçiliyken** (şube ayrımı, 27 Kasım 2026) yöneticinin sayıları yalnız o şubenin: Faturalar (`fatura`) şubenin
kontrol bekleyen faturaları (Faturalar'ın süzgeciyle aynı; işletme genelinin faturaları yalnız Hesabım › Şube görünümü ›
İşletme geneli kayıtlar "Tutarla göster" ise katılır, şubesi seçilmemiş fatura yalnız "Tümü"de), Ürün bağlantıları
(`urun`) o faturaların kalemleri, Onaylar (`onay`) şubenin personel istekleri (`pendingByKindInScope`) ve önerenin
şubesine göre reçete önerileri (Reçete defteri kapalı şubede sayılmaz); şubesi bilinmeyen istek ve şubesiz hesabın
önerisi her şubede görünür. Hızlı sayım (`hizli-sayim`), mal siparişi (`mal-siparisi`) ve onaylanan sipariş taslağı
(`mal-taslak`) satırları 26 Ekim 2026'da özellikleriyle birlikte kalktı ([MAL-SIPARISI.md](MAL-SIPARISI.md)); Onaylar
satırı eski taslakları saymaz. Yöneticiye zayi satırı gösterilmez (zayi ve ikram kasa raporu e-postasında gelir).
Personel maliyet, alış fiyatı, ödeme, fatura ve karaoke tutarı görmez. Kasa farkını yalnız eski kasa günlerinde, kendi
Kasa ekranında görür; AsilPOS günlerinde hiçbir ekranda görmez (kör kasa). Menünün satış fiyatı herkese açıktır.
Yöneticinin olguları personel için hiç yüklenmez (`adminFacts` / `staffFacts`; `tests/bugun.test.ts` kaynaktan
denetler), satır mantığı da rolü ayrıca denetler. Şubelerle sınırlı yönetici hesabına kapalı ekrana götüren satırı
görmez.

Dalga 10 (personel yetkileri, [planlar/personel-yetki.md](planlar/personel-yetki.md)) satırları iki dosyaya böler:
kasa ve ortak satırlar `logic.ts`'te, operasyonun satırları (kasadaki fiyatlar, dünkü kontrol listeleri, "Bugün kafede"nin Tükendi
satırı) `rows-ops.ts`'te; olguları `src/server/data/today-ops.ts` iki rolde toplar (personelin dalı yalnız
sabit sütunlu personel yükleyicilerini okur). Dünün kapalı gün durumu `closed` olgusundan
(`src/server/closed-days.ts`). Bugünün ve dünün kontrol listeleri iki rolde tek okumada gelir.

## Mağaza şubesinde

Mağaza (perakende) şubesi seçiliyken (KP-56, 14 Aralık 2026; [MAGAZA-STOK.md §14](MAGAZA-STOK.md#14-kim-ne-görür-ne-yapar-kp-56)):

- **"Bugün kafede" kartı ve "Bar ekranı" düğmesi yok** (karaoke, uygulama siparişi ve Tükendi satırları kafenin).
- **Bugün mağazada** kartı sağ sütunun başında, kişinin seçtiği dilde, seçmediyse şubenin dilinde (Nairobi'de İngilizce
  "Today in the store"); başlıkta **Sayım** düğmesi Sayımlar'a götürür. Satırlar: süren sayım ("Sayım sürüyor"; açılış,
  kategori ya da bölüm sayımıysa adıyla); taslak mal kabul ("2 mal kabul taslakta"); yalnız yönetici ve müdürde onay
  bekleyen sayım ("Sayım onayınızı bekliyor") ve tamamlanmayı bekleyen stok çıkışı ("1 stok çıkışı tamamlanmayı
  bekliyor"; okutması olmayan taslak sayılmaz) ve az kalan ürünler ("4 ürün az kaldı (kasanın 14 Ara 21:05 özetine
  göre)", Stok özeti'nin az kalan listesini açar) ve Mağaza'da eksiye düşen ürünler ("Mağaza'da 3 ürün eksiye düştü (…);
  2 ürün iç depoda var: depo transferiyle taşıyın; kalan 1 ürün için mal kabulü tamamlayın ya da sayın", önemli
  işaretiyle; onları düzeltecek tamamlanmış transfer kasayı bekliyorsa onu söyler ve açar: [MAGAZA-STOK.md › Mağaza'da
  eksiye düşen ürün](MAGAZA-STOK.md#mağazada-eksiye-düşen-ürün)). Tek belge varsa satır o belgeyi, birden çoksa listeyi
  açar; iş yoksa "Süren sayım ya da taslak belge yok". Sonda bugünün vardiyası (kafedeki "Vardiyada" satırının aynısı,
  kartın dilinde). Para, beklenen miktar ve fark yazmaz; personel yalnız kendi işini (sayım ve mal kabul) görür.
- Kart yalnız mağazanın stoğu açıkken ve kişi sayabiliyorken çizilir; hesabında şube olmayan personelde, "Tümü"de ve kafede
  çizilmez, mağazanın tablolarına sorgu da gitmez (`src/app/panel/bugun/today-magaza.tsx` › `loadMagazaKarti`).
- **Para birimi Türk lirası olmayan mağazada** (Nairobi, KES) Bugün açılır ama parasızdır: Şubelerde dün / bugün,
  İçgörüler, kritik stok ve Yaklaşan ödemeler kartları çizilmez, Yapılacaklar'da yalnız o para biriminde açık ekrana
  götüren satırlar kalır: kontrol listeleri, kasa satırları (Kasa raporu şubenin para biriminde, 0.85.0; tutarı KES ile
  tam şilin) ve Onaylar; yöneticinin "Ayın işleri Genel bakış'ta" bağlantısı yok (`bugunKartlari`, `acikIsler`; kayıt
  `src/lib/ekran-para.ts`'te Bugün mağazada `parasiz`, Kasa raporu ve Onaylar `hazir`). Hatırlatıcılarım aynı.
- Kafede (Tuzla, Marina) ve "Tümü"de ekran bugünkü gibi. **Para birimi Türk lirası olmayan kafede** (Mombasa, KES; P8,
  15 Aralık 2026) Bugün açılır ve şubenin para biriminde yazar: Şubelerde dün / bugün, İçgörüler ("KES'ten") ve kritik
  stok kartı çizilir; Yaklaşan ödemeler kartı (işletme geneli Türk lirası) ve "Ayın işleri Genel bakış'ta" bağlantısı
  yok (Genel bakış 0.90.0'dan beri o şubede açık ama ayın işleri Türkiye'nin aylık işleridir, orada çizilmez),
  Yapılacaklar'da kapalı ekrana götüren satırlar (günlük işler, ödeme, hakediş, fatura, fiyat, sayım) düşer; kontrol
  listeleri, kasa satırları, Onaylar ve personelin Zayi & ikram satırı kalır, tutarlar şubenin para birimindedir
  ([PARA-BICIMI.md › Dönüşen ekranlar](PARA-BICIMI.md#dönüşen-ekranlar)).

## Saatler (Türkiye)

- **İş günü 05:00'te döner:** kasa ve zayi satırları Kasa ve Zayi ekranlarıyla aynı güne bakar. Gece 05:00'ten önce
  açıklama hangi güne baktığını tarihle söyler ("22 Ekim Perşembe · …"); başlık da iş gününü yazar ("22 Ekim Perşembe
  gecesi").
- **Akşam 20:00:** bugünün kasa raporu bundan sonra beklenir. Zil de aynı kurala bakar (`isCashEvening`,
  `src/lib/cash-report.ts`). Saat şube başına (25 Kasım 2026; Şube ayarları › Çalışma takvimi, [SUBE.md](SUBE.md) ›
  Şube başına ayarlar): Bugün seçili şubenin saatiyle; "Tümü"de kasa satırları her kasanın kendi saatiyle (zil gibi kasa
  kasa) ve ekran her saatte kendini yeniler.
- **Takvim günü:** ödemeler, hatırlatıcılar ve sayım. 1 Kasım 00:30'da ay sonu satırı çıkmaz; Ekim sayılmadıysa ya da
  sayımı yarım kaldıysa "Geçen ayın stok sayımı" çıkar ve Ekim'e götürür (gece kapanıştan sonra başlayan sayım ertesi
  sabah da sürebilir).
- Ekran 00:00, 05:00 ve 20:00'de, kontrol listelerinin açılış ve son saatlerinde (satır 08:00'de "Yapılacak", 11:00'de
  "Gecikti" olsun) ve karaoke oturumu başlayınca ya da bitince kendiliğinden yenilenir; sekme bir
  dakikadan uzun gizli kalıp görünür olunca da. Başka ekrana gidilip geri tuşuyla dönülünce korunan eski hâli
  yenilenir (Kasa'da gönderilen rapor, Ödemeler'de ödenen kayıt görünsün); menüden ya da alt menüden açılınca zaten
  yeniden çizilir. Bildirim gelince (yeni rezervasyon, uygulama siparişi), saatli hatırlatma uyarısından "Tamamlandı"
  denince ve süresi dolan oturum uyarıdan bitirilip uzatılınca da yenilenir.

## Bir kaynak okunamazsa

Sayfa yine açılır. Kasa, ödemeler ve kontrol listeleri "Okunamadı" diye gri satır çıkarır; ötekiler sessizce düşer, hata sunucu
günlüğüne yazılır (`[bugun]`).

## Yeni satır eklemek

1. **Olgu:** `DayFacts`'e isteğe bağlı bir alan (`src/app/panel/bugun/logic.ts`). Yöneticiye aitse yalnız
   `adminFacts`'te, personele aitse yalnız `staffFacts`'te, ikisine aitse `loadToday`'de yüklenir
   (`src/server/data/today.ts`). Operasyonun olguları `ops` alanında (`OpsDayFacts`, `rows-ops.ts`), yükleyicisi
   `src/server/data/today-ops.ts`. Her yükleyici `safe(…)` ile sarılır (`src/server/data/today-safe.ts`).
2. **Fonksiyon:** satırı üreten küçük bir fonksiyon (olgu yoksa ya da sayı 0 ise `null`); `ADMIN_ROWS` /
   `STAFF_ROWS`'ta yerine (ör. komisyon: `komisyon`).
3. **Test:** `tests/bugun.test.ts`'e bir senaryo; yönetici yükleyicisiyse kaynak denetimindeki listeye adı.

Satırın saati varsa (ör. açılış listesi 08:00'de açılır) `nextRefreshAt(now, [an])` ekranı o an yeniler.

Dosyalar: `src/app/panel/bugun/` (sayfa, `logic.ts`, `rows-ops.ts`, kartlar), `src/server/data/today.ts` ve
`today-ops.ts`, durum görünümü
`src/app/panel/task-style.tsx` (Genel bakış'ın "Bu ayın işleri" ile ortak). Test: `tests/bugun.test.ts`.
