# Sürüm notları

Asil yönetim panelinin kullanıcıya görünen değişiklikleri, en yenisi üstte. Sürümü Ayarlar sayfasının en altında
("Asil yönetim paneli 0.2.0 (6540111)": sürüm ve yayına giren değişikliğin kısa kodu) görürsünüz. Kural: kullanıcıya dönük
her değişiklik sürümü artırır (özellik ikinci haneyi, düzeltme üçüncüyü) ve buraya sade Türkçe bir satır ekler.

## 0.222.1 (2 Ocak 2027)

- Sayımları topla: Mağaza'da sayılan mal sonradan doğrudan depoya mal kabulle girildiyse (ya da tersi) ekran artık bunu sorar. "Evet" derseniz aynı mal iki yerde birden görünmez. Daha önce sorulmadan toplandıysa aynı sayımları yeniden toplayıp "Evet" demek fazlayı geri alır.

## 0.222.0 (2 Ocak 2027)

- Yeni sayfa: Menü › Şube menüleri. Tuzla'nın ve Marina'nın kasasında satılan ürünler kategori kategori, görseli ve fiyatıyla panelde görünür. Kasanın listeyi en son ne zaman aldığı üstte yazar.
- Fiyatı bu sayfadan değiştirirsiniz: yalnız o şubede ya da iki şubede birden. Ürünü menüden kaldırır, sonra geri koyarsınız. Değişiklik gün açıkken birkaç dakika içinde kasaya ve AsilPOS Uzaktan'a gider; gün kapalıysa kasa gün açılınca alır.
- Yeni fiyat bugünkünün yarısından çok değişiyorsa sayfa kaydetmeden önce bir kez daha sorar.

## 0.221.0 (2 Ocak 2027)

- Mağazada birden çok kişi aynı anda sayım yapar, sayımlar karışmaz. Aynı yeri sayanlar o yerin sayımına katılır, herkes kendi bölümünü okutur; Mağaza ile her depo aynı anda ayrı ayrı da sayılır. Açık sayımı olan yere yanlışlıkla ikincisi açılmaz, katılma düğmesi çıkar.
- Okutma ekranı o sırada kimin hangi bölümü saydığını yazar. Sizin seçtiğiniz bölümü başkası da okutuyorsa uyarır. Bir telefon sayımı bitirince öbürleri bunu kendiliğinden görür.
- "Sayımı bitir"den sonraki bekleme kısaldı: sayfa kasanın yanıtını kendiliğinden yakalar, yenilemeniz gerekmez. Kasa yeni sürümüne geçince bekleme birkaç saniyeye iner. Uzarsa sayfa nedenini yazar.
- Bugün ekranı ve zil, birden çok sayım sürerken ya da onay beklerken sayısını yazar ve listeye götürür.

## 0.220.0 (2 Ocak 2027)

- Sesli asistan artık panelin her yeni sürümünden sonra kendiliğinden güncellenir; "Sesli asistanı güncelle" düğmesine basmanız gerekmez. Yeni eklenen ürün ve şube adlarını da günde bir kez kendisi öğrenir. Ne zaman güncellendiği Ayarlar › Asistan'da ve İşlem geçmişi'nde yazar.
- Sesli asistan en üst konuşma modeliyle konuşur. Yanıtın ilk sözü yarım saniye kadar geç gelebilir.

## 0.219.0 (2 Ocak 2027)

- Yalnız kendi şubelerini gören yönetici de panel asistanını kullanır: şubelerinin gün sonunu, satışını, ödemelerini, vardiyasını, zayi ve stokunu sorar; zayi, sayım miktarı, mal girişi, vardiya, kasadan çıkan ve harcamayı onay kartıyla yazdırır. Şubelerinden en az biri kafe olmalıdır.
- Asistan bu yöneticiye öbür şubelerin bilgisini ve hiç kimsenin ücretini söylemez. Adı bir çalışanı ya da ücreti çağrıştıran ödemeler yanıtta ve toplamda yer almaz, yanıt bunu yazar. Sesli asistan, fiş fotoğrafı ve hafıza bu hesapta henüz yoktur.
- Asistan mağaza şubesinde kafenin zayi, mal girişi ve sayım kartını artık açmaz; o ekranın bu şubede kullanılmadığını baştan söyler. Eskiden kart açılıyor, onayda düşüyordu.

## 0.218.3 (2 Ocak 2027)

- Sitede olmayan, yalnız kasada satılan ürünlere kasadaki görsel verildi: L'Affogato Lotus, Kış Çayı, Papatya Çayı, Yasemin Çayı, Yenilebilir Bardak, Cookie Pie, Waffle, L'af Casata, Beypazarı Soda, Damla Soda ve Su (PET). Menüsünü panelden alan kasalarda bir sonraki menü güncellemesinde görünür. Görseli önceden elle verilmiş ya da siteye bağlı ürüne dokunulmaz; hangilerine verildiği İşlem geçmişi'nde yazar, ürün kartında "Kasadaki görsel"den değiştirilir.

## 0.218.2 (1 Ocak 2027)

- Şube AsilPOS'a geçtiyse ürün ikramı için asistan artık onayda düşecek kartı açmaz; ikramın kasada işaretlendiğini hemen söyler. Zayi ve hammadde ikramı eskisi gibi girilir.
- Asistanın mal girişi kartı, gün kapanmış bir aydaysa bunu uyarı olarak yazar. Kart açıkken ay kapanırsa kayıt yazılmaz, kart yeniden istenir.

## 0.218.1 (1 Ocak 2027)

- Asistanın zayi ya da ikram kartı açıkken şube kapatılırsa onay kaydı yazmaz; Zayi sayfasının formu gibi şubenin kapalı olduğunu söyler.
- Siteye bağlı şubelerin yalnız bir kısmını gören yönetici Siparişler'de "Bütün şubeler" işaretini görür, Tükendi'ye basınca da ürünün bütün şubelerde kapanacağı söylenip önce sorulur. Öbür şubelerin adı yazılmaz.
- Tükendi'nin "Bütün şubelerde kapanır" cümlesi yalnız siteye bağlı şubeleri sayar; sitede olmayan mağazanın adı artık yazmaz.
- Maaşlar'da olmayan, yalnız vardiyaya yazılmış bir çalışana yapılacak ödemenin tutarı da asistana gitmez; tutarı siz kartta ve panelde görürsünüz.

## 0.218.0 (1 Ocak 2027)

- Asıl yönetici isterse asistana önceden izin verir: Ayarlar › Asistan › Kalıcı izinler'de seçtiği günlerin sabahında asistan, sormadan vardiya haftasının boş yerlerini önceki haftadan doldurur ya da seçilen ürünü Tükendi yapar veya yeniden satışa açar. İzin verilmedikçe hiçbir şey değişmez.
- Asistan izinle yaptığı işi zilde söyler ve iş 24 saat içinde geri alınır. Elle yazdığınız vardiyaya dokunmaz. Aynı izin bir haftaya bir kez yazar: onun yazdığı haftada sildiğiniz hücre yeniden dolmaz; izin o haftaya henüz yazmadıysa ya da aynı şubede ikinci bir hafta izni varsa boş hücre dolar. Sınırı aşan iş yazılmaz, onayınızı bekler; 50'den çok boş vardiya hücresi bir karta sığmaz, o haftayı elle kopyalarsınız.
- İzinler Asistan anahtarı açık ve Deneme modu kapalıyken çalışır. Parolanız ya da iki adımlı doğrulamanız değişince ya da oturumlarınız kapatılınca izinler de kapanır; isterseniz yeniden verirsiniz.
- Zildeki bir satır açık olduğunuz sayfanın bir bölümüne gidiyorsa telefonda kapalı kart da açılır, aynı satıra ikinci dokunuş da bölüme iner.

## 0.217.1 (1 Ocak 2027)

- Sesli asistan sorduğunuz dilde yanıt verir, Türkçede hep "siz" der; ekrandaki kart panelin dilinde kalır.

## 0.217.0 (1 Ocak 2027)

- Yazılı asistana "Marina'yı göster" ya da "bütün şubelere geç" deyince panelde görünen şube değişir; "Geri al" önceki görünüme döner. Açık formda kaydedilmemiş değişiklik varsa önce onu sorar.
- Yazılı asistan online satışları siteden yeniden okur ("Aralık'ın site satışlarını yenile", en çok üç ay). Önce neyin değişebileceğini gösterip sorar, kapanmış ayda iki kez sorar.

## 0.216.0 (1 Ocak 2027)

- Sesli asistana artık iş de yaptırırsınız: "latte bitti", "kirayı bir hafta ertele", "ayranı altmış yap" deyin, kart ekrana gelir. Küçük işi hemen yapar, para yazmayan işi bir kez, fiyat, ödeme, kasa ve stok işini iki kez sorar.
- Onayı düğmeye yeniden basıp "evet" diyerek ya da karta dokunarak verirsiniz. Tutar ya da fiyat yazan işin son onayı her zaman ekrandadır (hatırlatıcıya yazdığınız tutar hariç); bitene kadar kart "Henüz yapılmadı" yazar.
- "Evet" yalnız asistanın son sorduğu işe sayılır: araya başka bir şey söylediyseniz asistan soruyu yineler.
- Asistanın yaptığı işin yanıtı bir dakikada gelmezse kart "Sonucu belirsiz" olur; yapılıp yapılmadığını karttaki düğmeyle denetlersiniz.
- "Geri al" demek son yapılan küçük işi geri alır.
- Deneme modu açıkken bütün şubeleri etkileyen işi (Tükendi, işletmenin fatura vadesi gibi) asistan bir kez sorar.
- Sesli asistan ödeme ve kasadan çıkan paranın tutarını ve kime gittiğini söylemez, ekranda gösterir. Maaş, ücret ve vardiya işini sesle yapmaz.
- Sesli asistanın kendi yapamadığı ya da birkaç adımlı işi yazılı asistan hazırlar; yanıtı ve kartı aynı ekranda görürsünüz.
- Sesli görüşme başladığı şubeye bağlıdır; ekranda şubeyi değiştirirseniz açık kart düşer ve asistan yeniden başlatmanızı ister.
- Bir dakika konuşulmazsa sesli görüşme kendiliğinden kapanır. Ayarlar › Asistan'da sesin aylık harcama sınırı vardır (100 dolar, yalnız asıl yönetici değiştirir): dolunca sesli görüşme ay sonuna kadar açılmaz, yazılı asistan çalışır.
- Asistan görüşmeleri listesi sesle istenen işlerin ne kadar sürdüğünü ve görüşmenin tutarını da gösterir.
- Bu işlerin çalışması için yayından sonra Ayarlar › Asistan'daki "Sesli asistanı güncelle" düğmesine bir kez basılır.

## 0.215.0 (1 Ocak 2027)

- Sesli asistan artık panelden güncellenir: Ayarlar › Asistan'daki "Sesli asistanı güncelle" önce ne değişeceğini gösterir, siz onaylayınca yazar, yazdığını geri okuyup doğrular ve sonucu söyler. Yalnız asıl yönetici kullanır; yeni bir sürüm geldiğinde kartta "Güncelleme var" yazar.
- Güncelleyince sesli asistan en gelişmiş model ve sese geçer; hesabınızda olmayan ya da kabul edilmeyen bir ayar güncellemeyi durdurmaz, eskisi kalır ve kart bunu söyler. Konuşma başına ücret bir miktar artar; pencere bunu onaydan önce söyler.
- Sesli asistan "dün", "geçen salı", "gelecek ay" gibi günleri artık hesaplamaz, panelin takviminden okur; panelin öteki ekranlarındaki gibi yeni gün 05.00'te başlar.
- Sesli asistana İngilizce soran bütünüyle İngilizce yanıt alır; bunun için ayrıca bir ayar gerekmez, güncellemek yeter.
- Güncelledikten sonraki sesli asistan görüşmeleri ses hizmetinden 90 gün sonra silinir; önceki görüşmeler orada kalır.

## 0.214.0 (1 Ocak 2027)

- Asistan söylediğiniz küçük işi artık beklemeden yapar: Tükendi ve satışa açma, hatırlatıcı ekleme ve erteleme, fatura vadesi, hammadde bilgisi, bugünün kontrol maddesini "tamam" işaretleme ve kendi hatırlatıcınızı kurma gibi geri alınabilen işlerde kart "Yapıldı" der ve Geri al düğmesi bir saat durur.
- Hatırlatıcıyı düzenleme ve kapatma, zayi ve ikram, yeni ürün ve hammadde açma, fiyat önerisini reddetme, ay notu, kritik stok eşiği, Tutarlılık bulgusu, kontrol listesi düzenleme ve karaoke sayacı gibi para yazmayan işlerde asistan bir kez sorar.
- Fiyat, ödeme, borç, kasa, stok, personel, vardiya ve toplu işlerde, faturanın şubesini değiştirirken, karaokeyi uzatırken ve kapanmış bir aya yazarken asistan iki kez sorar: önce Onayla, sonra işin adını ve tutarını söyleyen ikinci soruda Kesin yap. İkisine de basmadan hiçbir şey değişmez; tutarı yeniden yazmanız istenen kartlarda yazma ikinci soruya geçti.
- Asistan küçük işi yalnız düz ve açık söylediğinizde beklemeden yapar ("latte bitti", "kirayı bir hafta ertele"); anlamadığı bir söz varsa, söylediğiniz ad birden çok kayda uyuyorsa, gün ya da tutar iletinizde geçmiyorsa, söylediğiniz şubeden fazlası etkilenecekse ya da sohbette fatura ve fiş gibi dışarıdan gelen bir metin okunduysa küçük işi de önce sorar ve nedenini kartta yazar.
- "Haftaya al" gibi bugünden mi vadeden mi sayıldığı belli olmayan vade sözlerini, "öbür hafta" gibi hangi hafta olduğu belli olmayanları, "her ay ertele" gibi tekrarları, aynı gün aynı adla ikinci hatırlatıcıyı, az önce yapılan ertelemenin yinelenmesini ve geçmiş bir günü asistan önce sorar.
- Bir tedarikçinin hem ödenmemiş faturası hem faturasız alımı varsa asistan, sözünüzde "fatura" ya da "alım" geçmedikçe vadeyi sormadan değiştirmez.
- Zayi ve ikram kapanmış bir aya yazılacaksa asistanın kartı ayın kapalı olduğunu söyler; kart açıkken ay kapanırsa ya da vadeyi başkası değiştirirse hiçbir şey yazılmaz, kart yeniden istenir.
- Müdürün asistanı da aynı kuralla çalışır: kendi şubesindeki bugünün kontrol maddesini ve kendi hatırlatıcısını söyleyince yapar, öteki işlerini sorar.
- Asistanın Geri al düğmesi arada başkasının değiştirdiği kaydı ezmez; ürünü yönetici "Kapalı tut" dediyse, sitede elle değiştirildiyse ya da hatırlatıcı düzenlendiyse geri almaz, nedenini söyler.
- Ay notu doluysa asistan yenisini sonuna ekler; eskisinin yerine yazmasını ayrıca istersiniz.
- İşlem geçmişi, asistanla yapılan her işte kaç kez sorulduğunu da yazar: sorulmadan, bir onayla ya da iki onayla.
- Onay sırasında bağlantı kesilirse kart işi kendiliğinden yinelemez; "Sonucu denetle" düğmesi işin yapılıp yapılmadığını söyler.

## 0.213.0 (1 Ocak 2027)

- Asistan artık kritik stok eşiğini, faturanın şubesini, "Alım yok (0)" işaretini ve Tutarlılık bulgularını onay kartıyla hazırlar.
- Asistan bugünün kontrol maddesini yanıtlar, kontrol listelerini düzenler, karaoke sayacını yönetir ve kendi hatırlatıcınızı kurar; kontrol maddesini yanıtlama, karaoke ve kişisel hatırlatıcı müdüre de açıktır.
- Karaokede yanlışlıkla bitirilen oturum, bittikten sonra odada yeni bir oturum başlamadıysa geri açılır; o sırada yan yana süren başka oturum buna engel olmaz.
- Karaoke sayacını başlatma, silme, bitirme ve yeniden açma satırları işlem geçmişine misafirin adı olmadan, oturumun numarasıyla yazılır.
- Şubenin indirilen kayıtlarına kişisel hatırlatıcılar girmez.

## 0.212.0 (1 Ocak 2027)

- Asistan artık nakit planının bakiyesini, Gelir-gider'in elle yazılan tutarlarını, yemek kartı ve platform hakedişlerini ve ay notunu onay kartıyla yazar; kapanmış aya tutar ve not yazmaz.
- Sabit gider açmayı, tutarını bu aydan ya da ileri bir aydan itibaren değiştirmeyi, bitirmeyi, yatırım eklemeyi ve gitmeyen kasa raporu e-postasını yeniden göndermeyi de asistandan isteyebilirsiniz; siz Onayla'ya basmadan hiçbir şey değişmez.
- Gelir-gider'de komisyon tedarikçileri Türkçe alfabeyle dizilir (Ç, İ ve Ş ile başlayanlar sona düşmez).
- Bir şubenin sabit gider tutarı değişince başka şubenin aynı adlı hatırlatıcısı artık değişmez; nakit planı da her hatırlatıcıyı kendi şubesinin, o ay süren gideriyle eşleştirir. Biten ya da henüz başlamamış bir kira yüzünden aynı ödeme iki kez sayılmaz; biten kiranın hatırlatıcısı yalnız onun yerine başlayan kiraya geçer, yoksa panel kapatmanızı hatırlatır.
- Sabit giderin adını değiştirince Ödemeler'deki hatırlatıcısının adı da değişir; nakit planı aynı ödemeyi iki kez saymaz. Arka arkaya aynı adla iki kira varsa panel hangisinin ayrıca sayılacağını söyler. Asistanın kartında Geri al ikisini de döndürür.
- Hatırlatıcının gününü değiştirmek, iki kira arasında boş ay kalması ya da birinin bittiği ay öbürünün başlaması nakit planında kirayı iki kez saydırmaz. Tutarı farklı hatırlatıcının kirası da bitiyorsa panel ikisini de söyler.
- Ödemeler'de "Sabit giderlerden ekle" listesindeki "Listede var" artık şubeye de bakar: başka şubenin aynı adlı hatırlatıcısı sayılmaz.
- Maaş ya da avans gibi bir kişiye ödenen hatırlatıcının tutarını asistan yapay zekâya göndermez: kartta, ödeme listesinde (Claude bağlantısındaki dahil), günün özetinde ve bekleyen işlerde. Tutar ekranda ve zilde görünür.
- Sesli asistan kişiye ödenen hatırlatıcının kişi adını da söylemez: “bir personel ödemesi, tutarı panelde” der ve yalnız gününü verir.

## 0.211.1 (1 Ocak 2027)

- Sabah işi bir kesinti yüzünden aynı gün yeniden çalışırsa, yalnız onay bekleyenleri ya da yarım sayımı söyleyen ikinci bir e-posta gelmez.

## 0.211.0 (1 Ocak 2027)

- Sitede satılan bir ürünün malzemeleri değişince panel, laffogato.net'teki alerjen bilgisine de bakmanızı hatırlatır (reçete kaydında ve personelin önerisini onaylarken).
- Sabah e-postası, bir bölümü okunamıyor diye gecikmez ya da kaybolmaz: o bölüm bir sonraki e-postada yazılır, gerisi zamanında gelir.
- Paraşüt'te tedarikçisi "Paraşüt tedarikçisi" diye kalmış eski faturalar, yeniden okununca tedarikçinin adını alır.
- İngilizcede "Tükendi" bildirimi ve mağazanın birkaç uyarısı düzgün yazılır.
- Asistanın ve fiş okumanın altyapısı güncellendi.

## 0.210.1 (1 Ocak 2027)

- Asistan kapalı bir aya harcama kartı açmaz; harcamanın hesaba girmeyip kararınızı bekleyeceğini ve nereden yazılacağını söyler. Kasadan çıkanın fişi kapalı aydansa kart bunu yazar.
- "Ayı yeniden aç" ya da "Kasım'ı yeniden aç" deyince asistan doğru ekranı gösterir; eskiden kapalı hatırlatıcıyı açmanın yolunu anlatıyordu.
- Yurt dışındaki mağazanın kapalı bir aya düşen harcaması Ayarlar › Dönem kapanışı'ndaki karar listesinde ve zilde artık görünür, tutarı kendi parasıyla yazılır; eskiden görünmediği için hesaba alınamıyordu.

## 0.210.0 (1 Ocak 2027)

- Panel veritabanına ulaşamayıp açılmazsa sahibine e-posta gider: nedeni, kasaların satışı sürdürdüğü ve ne yapılacağı yazar. Kısa kopmada gitmez, günde en çok bir kez gider.
- Süresi dolan ya da 30 gün içinde dolacak personel belgeleri yöneticinin zilinde yeniden görünür.
- Açık bir pencerenin içinden başka sayfaya geçince yeni sayfa artık donmaz; pencere sayfaya dönünce yazdıklarınızla yeniden açılır.
- Siparişlerde düğmeye bastığınızda panelden yanıt gelmezse uyarı nedenini ve kodunu yazar, aşamanın değişmiş olabileceğini söyler.
- Mağazada zilin bir bölümü okunamazsa satır yalnız mağazanın bölümlerini yazar; mağaza belgelerinin okunamadığını söyleyen satır artık kaybolmaz.

## 0.209.1 (31 Aralık 2026)

- Karaoke, Karaoke doluluğu, Fiyatlar, Site menüsü, ürün kartı ve mağazanın dosyadan yükleme sayfaları uzun süre açılmamışken ilk açılışta daha az bekletir.

## 0.209.0 (31 Aralık 2026)

- Mağazada bölümler tek yerde: mağazanın bölümleriyle depoların bölümleri artık Stok menüsündeki "Bölümler" sayfasında. Üstten mağazayı ya da depoyu seçin; sayfa o yeri üç boyutlu gösterir, her bölüm bir raf, raftaki koliler adedi. Rafa ya da adına dokununca bölüm seçilir: son sayımı, adedi, sayma, taşıma, ad değiştirme ve içindeki ürünler yanında açılır. Görünümü yana sürükleyerek çevirir, düğmelerle yakınlaştırırsınız. Raflar adlarının sırasıyla dizilir, gerçek yerlerini göstermez. Eski bağlantılar yeni sayfaya gider.

## 0.208.0 (31 Aralık 2026)

- Mağazada etiket: Katalog menüsüne "Etiketler" sayfası geldi. Ürünü okutun ya da adıyla bulun, yanına kaç etiket istediğinizi yazın ve basın. "Etiket bas" artık ürünün kendi sayfasında da var. A4 etiket kâğıdının yanında etiket yazıcısının rulosuna da basılır: 40 × 30, 50 × 30, 58 × 40, 60 × 40 mm ya da kendi yazdığınız ölçü. Pencere etiketin nasıl görüneceğini gösterir ve son seçtiğiniz boyu hatırlar. Şubede "Raf ve ürün etiketi" açık olmalı.

## 0.207.0 (31 Aralık 2026)

- Mağaza sayımlarını silme: en üst yönetici, Sayımlar sayfasında biten (uygulanan, iptal edilen ya da geri çekilen) sayımı silebilir. Silinen sayım listeden ve "Sayımları topla"dan kalkar, 30 gün boyunca sayfanın altındaki Silinenler'den geri alınır. Silmek stoğu değiştirmez: kasanın o sayımla yazdığı adetler yerinde kalır. Adetleri "Sayımları topla" ile stoğa yazılmış sayım silinmez; pencere nedenini ve yolunu yazar. Başka kimse silemez ve düğmeyi görmez.

## 0.206.3 (31 Aralık 2026)

- Mağazada ürün, bölüm ve etiket ekranlarında kayıt sırasında bağlantı koparsa ekran artık yalnız "yeniden deneyin" demez: kaydın yapılıp yapılmadığını, bilinmiyorsa önce nereye bakacağınızı söyler ve kısa bir kod yazar. Toplu fiyat değişikliğinde yanıt gelmediyse uyarı yeni önizlemede de durur, yüzde ikinci kez uygulanmasın diye.

## 0.206.2 (31 Aralık 2026)

- Mağazada bir kasa serbest bırakılırken aynı anda mal kabul geri çekilir, belge onaylanır, ürün kaydedilir ya da kasa belge listesini alırsa işlemlerden biri artık hata vermez; sırayla yapılır. Kayıtlar eskiden de bozulmuyordu.

## 0.206.1 (31 Aralık 2026)

- "Sayımları topla": sayım onaylanırken "bu mal çoktan çıkmıştı" denen belgede kodu sonradan tanınan, o ekranda görünmeyen bir ürün de varsa stoğu artık fazla yazılmaz. Malın sayımdan önce mi sonra mı çıktığı bilinmediği için az olan adet yazılır; ürün "kesin değil" diye en çoğuyla gösterilir.

## 0.206.0 (30 Aralık 2026)

- Asistan artık ürünlerde ve hammaddelerde de iş yapar; her biri onay kartıyla. "Limonlu keki kapalı tut", "yeni ürün aç: filtre kahve, orta boy, 120 lira", "vanilya şurubunu pasif yap", "karton bardağın paketi 50'lik oldu" ya da "yeni hammadde ekle" demeniz yeter. Ürünün zam uyarısını da kapatır.
- Faturadan gelen fiyat önerisini onaylar, reddeder, son kararı geri alır; öneri bekleyen faturayı bir kez daha okutur. Paraşüt'ten gelen ama hammadde olmayan kalemi "bu hammadde değil" diye bekleyenlerden çıkarır.
- Kart açıkken ürün, hammadde ya da öneri başka yerde değişirse hiçbir şey yazılmaz, asistan bugünkü hâlini gösterir. Geri al, kaydı sizden sonra başkası değiştirdiyse onun değişikliğine dokunmaz.
- Hammadde ve fiyat önerisi uyarıları paneli İngilizce kullananlara artık İngilizce çıkar.

## 0.205.0 (30 Aralık 2026)

- Bir iş yapılamayınca çıkan uyarıların çoğu artık ne olduğunu, nedenini, neyin güvende olduğunu ve ne yapacağınızı yazar. Sonunda kısa bir kod (ör. P-101), gerekiyorsa bir kayıt numarası vardır; "Kopyala"ya dokununca geliştiriciye göndereceğiniz metin hazır olur. Metinde ad, tutar ve parola yoktur, uyarının çıktığı ekran ve saat vardır.
- "Kaydedilmedi" yalnız gerçekten hiçbir şey yazılmadıysa çıkıyor. Sonuç belirsizse "yapılmış olabilir, sayfayı yenileyip bakın" yazar; stok sayımı, kontrol listesi, menü fiyatları ve mağazanın sayım, mal kabul, stok çıkışı, transfer, barkod düzeltme ve içe aktarma ekranları da buna uyar. Mağazanın ürün ve bölüm tanımlama ekranları daha değişmedi.
- Birkaç adımlı bir iş yarıda kalırsa uyarı, o ana kadar neyin yapıldığını da söylüyor (ör. "Ödeme silindi, borç silinirken sorun çıktı").
- "Yapılmış olabilir" diyen uyarı siz kapatana kadar durur: başka bir iş kaydedilince, sayfa değişince ya da aynı işin yeni denemesi internet olmadığı için gitmeyince kaybolmaz. Mağazada belge açarken çıkarsa önce listeye bakmanızı söyler. "Kaydedilmedi" diyen uyarı okunacak kadar durur, siz çalışmaya devam edince kendiliğinden kapanır; "internet yok" uyarısı internet gelince, çıkış yapınca hepsi kapanır. Telefonda Kaydet düğmesinin ve pencerenin başlığının üstüne binmez.
- Ekran açılamazsa personele "yöneticinize gösterin", yöneticiye "Kopyala'ya dokunup geliştiriciye gönderin" yazar. Uyarının kodu ya da numarası Ayarlar › Hata kaydı'nda aranınca anlamı ve ayrıntısı çıkar.
- Dosya indirilemezse boş bir sayfa yerine hangi dosyanın neden hazırlanamadığı yazar.

## 0.204.0 (30 Aralık 2026)

- Asistan artık tedarikçi hesabında da iş yapar; her biri onay kartıyla. "Kuzey Süt'ten bugün 1.200 liralık peynir aldık, faturası gelecek" deyince alımı hesaba yazar, "peyniri ödedik" deyince ödendi yapar. İkisinde de tutarı bir kez daha yazmanızı ister.
- Faturasız alımın vadesini erteler ya da değiştirir, "faturası gelmedi" uyarısını 45 gün susturur, yanlış önerilen faturayı "bu ayrı bir alım" diye ayırır, tedarikçiyle ilgisi olmayan kasa satırını listeden çıkarır.
- Tedarikçi ödemesinin kartı artık hangi borçların kapanacağını, hangisinin yarım kalacağını ve hesapta ne kadar kalacağını onaydan önce gösterir. Kart açıkken hesap değişirse hiçbir şey yazılmaz, yeni kart istenir.

## 0.203.1 (30 Aralık 2026)

- Zayi & ikram'da "Tümü" ve tek gün seçiliyken AsilPOS'ta işaretlenen ikram ve zayi artık kafelerin bütün kasaları için, her biri kendi adıyla görünür. Önceden yalnız ilk kasanınki geliyordu.
- İki kişi aynı anda iki ürüne aynı adı verirse geri çevrilen kartın yeni fiyatı artık panelde de sitedekiyle aynı kalır; uyarı neyin kaydedildiğini, neyin kaydedilmediğini söyler.
- Veritabanı doluluk uyarısı eski ücretsiz planın küçük sınırına göre verilmez; ölçü artık 10 GB.

## 0.203.0 (30 Aralık 2026)

- Mağazada okutulan barkod bulunamazsa ya da katalogda yoksa el terminali artık kalın hata sesi çalar. Tiz bip yalnız kabul edilen okutmada çalar.
- Mağazada toplu fiyat değişikliğinden sonra etiketin nereden basılacağı yazar. Yanındaki "A4 etiket PDF'i" düğmesi yalnız fiyatı değişen ürünlerin etiketini hazırlar.
- Kenya mağazasının haftalık özeti gidemezse Ayarlar › Günlük işler bunu ve nedenini söyler.
- Fişteki "Tutar alışılmadık büyük" uyarısının sınırı artık şubenin parasına göredir: Kenya'da 60.000 KES.
- Form açıkken dil değişince iki türlü okunabilen sayı ("1.250") artık sorulmadan bin iki yüz elli sayılmaz; kutu hangisi olduğunu sorar.
- Kenya mağazasının hesap e-postalarında ve bulunamayan sayfada artık kafenin adı ve işareti değil, kendi adı ve işareti var.
- Kaldırılan "Tahmin" sayfasının eski bağlantısı artık hata vermez, ana sayfaya gider.

## 0.202.4 (30 Aralık 2026)

- Mal kabul, stok çıkışı ya da transfer açarken bağlantı koparsa, formdan çıkıp geri dönseniz ya da sayfayı yenileseniz de aynı bilgilerle yeniden açınca ilk belgeniz gelir; ikinci boş belge açılmaz.
- Bir mal kabul yüzünden "baştan sayın" denen ürün, o mal kabul geri çekilince baştan sayılmadan onaylanır.

## 0.202.3 (30 Aralık 2026)

- Sayım, mal kabul, stok çıkışı ve transferde sayfa açılır açılmaz okutulan barkod artık kaybolmaz: ekran hazır olana dek bekler, sonra sırasıyla ve bir kez yazılır.
- O sırada bölüm değiştirirseniz ya da sayfadan çıkarsanız bekleyen okutma, okuttuğunuz bölüme yazılır.
- Telefonun deposu kısıtlıyken art arda okutulan barkodlar birbirinin yerine geçmez.

## 0.202.2 (30 Aralık 2026)

- Mağazanın Yardım sayfası son yenilikleri iki dilde anlatır: yanlış okutulan ürünü ve barkodu düzeltmek, internet yokken okutmak, sayımları toplamak, onayda sorulan mal kabul, stok çıkışı ve transfer soruları, ürünü henüz kasada olmayan belge.
- Yeni soru: "Yanlış ürünü okuttum" ("I scanned the wrong product").

## 0.202.1 (30 Aralık 2026)

- Kasadaki tek ürün iki ürünün kodunu taşıdığı için sayımın bir satırı uygulanmadıysa belge artık gerçek nedeni yazar: "Uygulanmadı: kasada başka bir ürünle aynı". Uygulanmayan süzgeci ne yapılacağını söyler: kasadaki ürünün barkoduna ve stok koduna bakıp yanlışı düzeltin, iki ürünü yeniden sayın.
- Bu yazının çıkması için mağaza kasasının da yeni sürüme geçmesi gerekir; o zamana dek satırda "kasada karşılığı yok" yazar.

## 0.202.0 (30 Aralık 2026)

- Sayımları topla: sayımdan sonra girilen teslimatın bir kısmı sayılmış, bir kısmı sayılmamış rafa konduysa artık ürün ürün yanıtlayabilirsiniz. Soruyu yanıtlayınca altında ürünlerin listesi açılır, kaç geldiği ve kaç sayıldığı yazar; yanıtı farklı olanları işaretlersiniz. Böylece aynı mal iki kez eklenmez, sayılmayan rafa konan mal da eksik kalmaz.
- Sayımları topla: bir teslimata verdiğiniz yanıt başka ürüne ya da başka sayımlara kendiliğinden geçmez. Listeye yeni ürün girer ya da sayım ekleyip çıkarırsanız ürün adıyla yeniden sorulur; siz yanıtlamadan stok yazılmaz.
- Sayımları topla: sayımı onaylarken ekranda gösterilmeyen ürün (sayılırken kasada ya da panelde kaydı yoktu) artık başka ürüne verdiğiniz yanıtı almaz, burada ayrıca sorulur. Önceden yeni gelen malı stoğa hiç yazılmayabiliyordu.
- Sayımları topla: iki kez sayılan bir bölümün artışı başka bir teslimattan da gelmiş olabiliyorsa ürün artık "kesin" sayılmaz, en az ve en çok kaç olabileceği yazar.

## 0.200.0 (29 Aralık 2026)

- Panel ya da internet kapalıyken kasada bekleyen mal girişleri artık 14 güne kadar kendi gününe yazılır. Aynı mal panelden de girilmişse işlem geçmişi "iki kez sayılmış olabilir" der.
- Veritabanı sabah kapalıysa ya da takılırsa sabah e-postası, günlük yedek ve öteki sabah işleri aynı gün kendiliğinden yapılır. O gün giden ileti yinelenmez; gidip gitmediği bilinmeyen sabah e-postası ertesi sabah yeniden söylenir.
- Uzun bir kesintiden sonra karaoke rezervasyonlarının kaçan günleri kendiliğinden gelir. Kesinti altmış günü aştıysa Karaoke doluluğu ekranı hangi günlerin eksik olabileceğini söyler; yanındaki düğme siteden tamamlar.
- Eksik bir günün kasa raporu sonradan gelince ertesi günün "açılış tutmuyor" notu kendiliğinden düzelir. Sizin düzelttiğiniz rapor, o güne kasadan yeni bilgi gelmedikçe sizin adınızla kalır.
- Uzun bir kesintiden sonra kasanın birçok günü aynı anda gelince Asil yönetim paneli takılmaz.
- Hata kayıtlarına artık ad, adres, tutar gibi bilgiler yazılmaz.
- Girişte "Geri" deyip yeniden denerken Asil yönetim paneline ulaşılamıyorsa nedeni görünür.

## 0.199.0 (29 Aralık 2026)

- Mal kabul, stok çıkışı ya da transfer "Kasa bekliyor" diye kalınca belge ve liste hangi ürünlerin kasada olmadığını adıyla yazar ve ne olacağını söyler: ürünler kasaya gün kapalıyken de kendiliğinden gelir, belge kendiliğinden işlenir. Acele varsa kasadaki düğmenin yeri de yazar.
- Fiyatı olmayan ya da satışta olmayan ürün kasaya hiç gitmez: belge onu nedeniyle gösterir, önce Ürünler ekranında düzeltirsiniz.
- Tamamla penceresi kasada olmayan ürünleri önceden söyler, tamamlamanızı engellemez.
- Bir belgeyi bekleyen sayım, hangi belgeyi beklediğini bağlantısıyla gösterir.
- "Kasada günü açın" diyen yazılar düzeldi: ürünler kasaya kendiliğinden gelir. Sayımda kasada olmayan ürün kaldıysa sayımı yeniden bitirmek yeter, kasa ürünü önce kendisi alır.

## 0.198.1 (29 Aralık 2026)

- Sayımları topla: hazırlanması ile tamamlanması arasında sayım yapılmış stok çıkışı ya da transferdeki ürün, o sırada çıkıp çıkmadığı bilinmiyorsa artık kesin gösterilmez. Az olan rakam yazılır, olabilecek en çoğu yanında durur.
- Sayım sürerken malı gelen ya da çıkan ürünün yanında artık yanlış bir "en çok" rakamı yazmaz.
- Kasanın tanımadığı, zaten toplanmayacak bir ürünün sonradan gelen malı için soru sorulmaz. Aynı belgede toplanacak ürün varsa yalnız o sorulur.
- İptal ettiğiniz toplamanın arşivden geri getirdiği bölüm, o arada kullanılmadıysa yeniden arşive döner.
- Eskiden ayrı açılmış "Altı" ve "Alti" gibi iki bölüm varsa her sayım kendi bölümünde kalır.

## 0.198.0 (29 Aralık 2026)

- Bölüm sayımında da, ürünler okutulduktan sonra tamamlanan transfer, mal kabul ya da stok çıkışı onay ekranında sorulur: mal çıktıysa "Bu mal, sayılan bölümlerden sayılmadan önce mi çıktı?", geldiyse "Bu mal sayılan adetlerin içinde mi?" Her yanıtta kaç adet kalacağı seçmeden önce yazar; yanıtlamadan onaylanmaz. Böylece mal iki kez düşmez ya da iki kez eklenmez.
- Mal kabul, stok çıkışı ve depo transferini tamamlarken, belge açıldıktan sonra aynı yerde sayılmış ürün varsa pencere bunu yazar: mal sayılırken oradaydıysa stoğa ikinci kez girer. Tamamlamayı engellemez.

## 0.197.0 (29 Aralık 2026)

- Telefonla okutma sayfası internet yokken de açılır ve yenilenir: sayım, mal kabul, stok çıkışı ve depo transferi. Belgeyi o telefonda bir kez internet varken açmış olmanız yeter; kamera da çalışır.
- İnternet yokken okuttuklarınız telefonda bekler, internet gelince kendiliğinden gider. Belgenin toplamı ve Bitir, Tamamla düğmeleri internet gelince "Sayfanın tamamını aç" ile görünür. Çıkış yapınca bu sayfa telefondan silinir, bekleyen okutmalar kalır.

## 0.196.0 (29 Aralık 2026)

- Yanlış okutulan ürün de belgede düzeltilir: mal kabul, stok çıkışı, depo transferi ve sayımda ürünün yanındaki "Ürünü düzelt"e basıp doğru ürünü okutun ya da adıyla seçin. Hepsi ya da yazdığınız kadarı (ör. 10'un 4'ü) doğru ürüne geçer; onaydan önce iki ürünün de kaç adet olacağı yazar.
- Belgenin toplam adedi değişmez. Ürün birden çok bölümde okutulduysa hangi bölümden geçeceği sorulur. Düzeltme belge açıkken geri alınabilir; sonradan okutulanlar yerinde kalır. İncelemedeki sayımda önce "Saymaya devam"a basın.

## 0.195.1 (29 Aralık 2026)

- Mal kabul, stok çıkışı, depo transferi ya da sayım açarken bağlantı koparsa yeniden bastığınızda ikinci belge açılmaz, ilk açılan belgeye girersiniz.
- Elle yazdığınız stok kodunun ürünü sonradan barkodsuz eklenirse, bitmiş ama henüz onaylanmamış sayımdaki okutmalar da o ürüne geçer. Kodun sonundaki nokta fark etmez.
- Ürün dosyasında barkod yerine harfli bir kod varsa ürünün kayıtlı geçerli barkodu artık silinmez. Önizleme kodun yazılmadığını ve hangi barkodun kaldığını söyler; satırın öbür bilgileri uygulanır.
- İçe aktarmayı geri alma, geri alınınca zaten arşive kalkacak bir ürün yüzünden "çakışma" deyip öbür ürünü atlamaz.
- Mağaza'da eksiye düşen ürünlerin bir kısmı depoda yoksa uyarı onlar için de ne yapılacağını yazar: mal kabulü tamamlayın ya da sayın.
- Depo transferini tamamlarken çıkan "bilinen adetten fazlası" uyarısı, tamamlanmış ama kasanın henüz uygulamadığı belgeleri de hesaba katar. Aynı mal iki transferle götürülürse ikincisi uyarır.
- Yeni açılan mağazanın AsilPOS kartı eski kasadan söz etmez.
- Siparişler ve Hatırlatıcılar sayfalarının ilk açılışı hızlandı.

## 0.195.0 (29 Aralık 2026)

- Yanlış okutulan barkod belgede düzeltilir: mal kabul, stok çıkışı, depo transferi ve sayımda bilinmeyen barkodun yanındaki "Barkodu düzelt"e basıp doğru ürünü okutun ya da adıyla seçin. O kodla okutulanların hepsi, hangi telefondan okutulmuş olursa olsun, o ürüne geçer; onaydan önce kaç adet olacağı yazar.
- Ürünün kendi barkodu değişmez, yanlış kod kataloğa eklenmez. Düzeltme belge açıkken geri alınabilir; ilk okutulan kod belgede ve işlem geçmişinde görünür.

## 0.194.0 (29 Aralık 2026)

- "Sayımları topla" ekranında bölüm artık yazılmaz, sayımdaki listeden seçilir. Eski sayımların numarası ("1. bölüm", "2. bölüm") yine hazır gelir; kendi adı olan bölümler Bölümler sayfasında açılır.
- Aynı bölümü iki sayıma seçerseniz ekran "Aynı yer iki kez sayıldı" yazar: adetler toplanmaz, yeni sayım geçerli olur. Bölümü sonradan ayrıca saydıysanız da hangi sayımın geçerli olduğu yazar.
- Adını değiştirdiğiniz bölümün eski numarası bu ekranda ikinci bir bölüm açmaz. Ekran açıkken başkası aynı numarayı başka bir yer için açarsa sayımınız sıradaki numarayı alır.

## 0.193.0 (28 Aralık 2026)

- Tam sayımda ve kategori sayımında, okutulduktan sonra tamamlanan transfer ya da mal kabul onay ekranında sorulur: "Bu mal sayılan adetlerin içinde mi?" Yanıtınıza göre mal iki kez düşmez ya da iki kez eklenmez; her yanıtta kaç adet kalacağı yazar. Bölüm sayımında bu soru henüz yoktur: önce transferi ve mal kabulü tamamlayın, sonra sayın.
- "Sayımları topla", ürünü sayımdan sonra eklenen barkodları da toplar. Sayılmış mal sonradan mal kabulle de girildiyse sorar ve ikinci kez eklemez; tamamlanmamış mal kabul varsa önceden söyler. Adetlerin hangi yere yazılacağı önizlemenin başında yazar.
- Sayımın bilinmeyen barkod listesi, ürünü artık eklenmiş barkodları gösterir. Uygulanmış sayımda "kendiliğinden eşleşir" yazmaz.
- Mal kabul ve sayım listelerindeki ürün, adet ve bilinmeyen barkod sayıları, belgenin içindekiyle aynıdır.
- Ürün içe aktarmada stok kodunun sonundaki nokta artık ikinci ürün açmaz. Önizleme yeni, değişen, tekrar eden, geçersiz barkodlu, fiyatsız ve kategorisiz satırları ayrı gösterir; barkod yerine yazılmış kodu söyler.
- Kaçak raporu ve sayım onayı, alış maliyeti girilmemiş ürünün fazlasını ve eksiğini adetle yazar, değerinin hesaplanamadığını söyler.
- Geçiş günü seçilirken Mağaza'nın stoğu 0'sa, kasa stok bildirmediyse ya da onay bekleyen sayım varsa pencere uyarır ve onay ister.
- Mağaza'da eksiye düşen ürünler Bugün'de ve Stok özeti'nde uyarı olarak görünür; iç depoda olanlar için depo transferi önerilir. Satış durmaz.
- Stok özetinde stoktaki hiçbir ürünün alış maliyeti yoksa stoğun değeri 0 yerine "Hesaplanamadı" yazar.

## 0.192.0 (28 Aralık 2026)

- Sayımda ve depoya mal kabulde bölüm artık yazılmaz, listeden seçilir. Hiç bölümü olmayan yerde "1. bölüm", "2. bölüm" ve "3. bölüm" hazır gelir; bölümü olan yerde sıradaki numara tek düğmeyle eklenir.
- Farklı bölümler toplanır (5 ve 4, toplam 9); aynı bölüm yeniden sayılınca yalnız onun adedi değişir. Sayım "Bölüm sayımı" seçili açılır, tam sayım yine seçilebilir.
- Bölümün adı yalnız Bölümler sayfasından değişir; sayılanlar aynı bölümde kalır.
- Bölüm seçilmeden ya da bölüm listesi açıkken okutulan ürün yazılmaz: hata sesi çalar ve ne yapılacağı yazar.
- Sayım listesi, onay ve Stok özeti hangi bölümde kaç adet sayıldığını ve toplamı gösterir (adetleri yalnız yetkili görür). Açık sayım varken yenisinin neden açılamadığı yazar.

## 0.190.0 (28 Aralık 2026)

- Mağazayı parça parça saydıysanız önceki sayımlar toplanabilir: Sayım ekranındaki "Sayımları topla", her sayımı adını sizin verdiğiniz bir bölüm yapar ve stoğu bölümlerin toplamına getirir (bir bölümde 5, öbüründe 4 sayılan ürün 9 olur). Önce önizleme gösterilir, siz onaylamadan hiçbir şey değişmez.
- Mağaza da depolar gibi bölümlere ayrılır; yalnız bir bölüm sayılınca öbür bölümlerin malı silinmez.
- Bölüm adı sayımı başlatırken ya da sayarken yazılır, saklanır, sonra listeden seçilir ve istediğiniz zaman değişir. İki telefonda yazılan aynı ad tek bölüm olur.

## 0.189.0 (28 Aralık 2026)

- Panelin veritabanı artık kendi sunucunuza taşınabilir. Taşınırken panel birkaç dakika yalnız okunur: ekranlar açılır, kaydetmeye çalışınca panelin taşındığı ve birkaç dakika sonra yeniden denemeniz yazılır. Kasalar satışa devam eder, bekleyenler sonra kendiliğinden gider.
- Yeni veritabanına, bütün kayıtların eksiksiz kopyalandığı kanıtlanmadan geçilmez.
- Ayarlar › Günlük işler'de yazan nedenlerde sunucu adresi, e-posta ve anahtar görünmez.

## 0.188.2 (28 Aralık 2026)

- Veritabanı bağlantısı işin ortasında koparsa panel artık yanıtsız beklemez; birkaç saniye içinde nedenini söyler, bağlantı gelince kendiliğinden sürer.
- Birkaç saniyelik kesintilerde sayfalar ve kayıtlar çoğunlukla hata vermeden tamamlanır.
- Gece yedeği alınırken bağlantı koparsa yedek takılı kalmaz, hata olarak bildirilir.

## 0.188.1 (28 Aralık 2026)

- İptal ettiğiniz ileri tarihli Marina fiyatı, ürünün tek planı olsa da artık hemen silinir; önceden panel siteyi baştan okuyana kadar saati gelince kasada satılabiliyordu.
- Son toplu fiyat değişikliğini "Geri al" deyince, site bağlantısı kaldırılmış üründe Tuzla'nın önceden planlanmış fiyatı da geri gelir; önceden eski ürün fiyatına düşüyordu.

## 0.188.0 (28 Aralık 2026)

- Tuzla'ya ileri tarihli yazılan fiyat, menüsünü yalnız panelden alan kasaya önceden bildirilir ve tam saatinde geçer; o sırada siteye ulaşılamasa da kasa yeni fiyatla satar.
- Bir ürünün site bağlantısı kaldırılınca ya da ürün sitede silinince Tuzla'nın ileri tarihli fiyatı artık kaybolmaz: panelde kalır, saati gelince uygulanır ve onay penceresinde yazar.
- Bağlantısı kaldırılmış üründe, Tuzla'ya elle ayrı bir fiyat yazmadıysanız, sonradan yazdığınız fiyat eski planın yerine geçer. İki boylu üründe önce L'nin bağlantısını kaldırın: o zaman M'nin planı kalır, L'ninki kalmaz.

## 0.187.2 (28 Aralık 2026)

- Yabancı para birimli şubede, adıyla açılan tedarikçi sayfasındaki şube düğmeleri artık "Sayfa bulunamadı" yerine tedarikçiyi açar.
- Bugün ekranında iş sayısı çok olunca sayfa telefonda yana taşmaz.
- Yardım sayfası açılırken Hata kaydı'na yersiz hata yazılmaz; sayfa daha hafif açılır.

## 0.187.1 (28 Aralık 2026)

- Panel veritabanına bağlanamadığında ekran artık nedenini söyler: aylık kullanım hakkı mı doldu, adrese mi ulaşılamıyor, çok mu bağlantı var. Giriş ekranı da söyler; kayıtlarınızın yerinde durduğunu yazar.
- Bu ekran açık kaldıkça veritabanını kendiliğinden yoklar ve açılınca sayfayı geri getirir; yazdığınız adres silinmez.
- Veritabanı kapalıyken kasaya artık "anahtar tanımlı değil" denmez; kasa bunun geçici olduğunu anlar ve gönderecekleri kuyrukta bekler.
- Veritabanı kapalıyken QR menüde müşteri yalnız "Menü şu an açılamıyor" yazısını görür.

## 0.187.0 (28 Aralık 2026)

- Panel asistanı artık var olan hatırlatıcıyı da değiştirir, erteler ve kapatır; sabit giderden hatırlatıcı açar. "Kirayı 5'ine al" ya da "elektriği bir hafta ertele" demeniz yeter: eski ve yeni değeri yan yana gösterir, siz düğmeye basmadan hiçbir şey yazmaz.
- Asistan faturanın vadesini erteler ya da yazar, kategorisini değiştirir, faturayı kontrol edildi sayar. Kategori değişince gelir-giderde hangi tutarın nereye geçeceğini önceden söyler.
- Faturası gelmeyen kasadan alımı asistanla Aylık harcamalar'a yazabilir ya da listeden çıkarabilirsiniz.
- Bu kartların çoğu bir saat içinde "Geri al" ile döner; dönemeyenlerde nereden düzelteceğiniz kartın üstünde yazar. Kayıt bu arada değiştiyse kart yazmaz, yenisini ister.
- "Ödendi" kartının Geri al'ı, ödemeden sonra düzelttiğiniz tutarı ve notu artık silmez.

## 0.186.1 (27 Aralık 2026)

- Yapay zekâ yanıt vermediğinde gün sonu fotoğrafındaki rakamları panel kendisi okur. Bu yedek okuma yayında çalışmıyordu; düzeltildi.

## 0.186.0 (27 Aralık 2026)

- Kasada elle mal girilirken seçilen malzemenin aynı gün faturası da gelmişse kasa uyarır: aynı mal iki kez sayılmasın. Girişi engellemez. Kasanın 0.132.0 ve sonrası sürümü gerekir.
- Siteye bağlı olmayan ürünlerin maliyeti de kasaya gider: kasanın raporlarında "maliyet yok" yerine maliyet ve kâr görünür. Kasa bunları gün kapanınca ya da "Maliyetleri çek" ile alır.
- Mal girişi sayfası, stok dönemi açılmamış şubede personele de bugün kabul edilmiş eski tarihli faturanın uyarısını gösterir; önceden yalnız yönetici görüyordu.

## 0.185.0 (27 Aralık 2026)

- Panel asistanına "Hatırla: raporlar kısa olsun" gibi kısa tercihlerinizi söyleyebilirsiniz; sonraki yanıtlarında bunlara uyar. Yalnız böyle, tek satırda yazdığınızı kaydeder.
- Kaydettiklerini Ayarlar › Asistan bölümünde görür, tek tek ya da hepsini birden silersiniz. Parola, kart, hesap ve telefon numarası gibi bilgileri kaydetmez.

## 0.184.0 (27 Aralık 2026)

- Genel bakış'taki İçgörüler kartı dört yeni şeyi de söyler: önceki üç ayın epey üstüne çıkan harcama kalemi, iki hafta içinde yetmeyecek görünen nakit, son dört haftada sık sık "Tükendi" yapılan ürün ve karaokenin hep boş kalan saatleri. Her notta dayandığı rakam ve kontrol edeceğiniz ekranın bağlantısı var; yeterli veri yoksa not çıkmaz. Eski notlar değişmedi.
- Maaş ve ücret kalemleri ile adında çalışanınızın adı geçen harcama kalemleri bu notlarda hiç yazılmaz.
- İşlem geçmişinde bir bağlantıyla gelen arama ve tarih aralığı kendiliğinden açılır.

## 0.183.0 (27 Aralık 2026)

- Yapılmamış kontrol listesi telefonunuza bildirim olarak da gelebilir: Hatırlatıcılarım › Bu cihazda uyarılar'dan "Kontrol listesi bildirimleri"ni açın. Kapalı başlar; e-postalar eskisi gibi gelir.
- Personelin onaya gönderdiği istek, karar verebilen şube müdürünün telefonuna da gider. Müdür bunu aynı karttaki "Onay bildirimleri" anahtarından kapatabilir; kendi isteğinin sonucu yine gelir.
- Çıkış yapıp aynı telefonda yeniden girince bildirim seçimleriniz korunur.

## 0.182.0 (27 Aralık 2026)

- Ayarlar sayfası baştan sona İngilizce de kullanılır: oranlar, ayı kapatma, günlük işler, hata kaydı, yedek, işlem geçmişi, asistan, fatura fotoğrafı, muhasebe paketi ve listeler. Dili kişi menüsündeki TR | EN ile seçersiniz; Türkçesi değişmedi. İşlem geçmişinin satırları kayıttaki gibi Türkçe kalır, sayfa bunu söyler.
- Mağaza yöneticisinin Yardım sayfasında işletme geneli soruların cevapları da İngilizce açılır.
- Yedek indirilemezse nedeni okuyanın dilinde yazılır.
- Fotoğraftan okumanın ve asistanın günlük sınırına "1.000" yazılınca 1 olarak kaydedilmez, uyarı çıkar.

## 0.181.0 (27 Aralık 2026)

- Yönetim konsolu baştan sona İngilizce de kullanılır: Genel durum, Şubeler ve kasalar, şubenin sayfası, Yöneticiler, Lisans ve güncelleme ile bütün sihirbazlar. Dili kişi menüsündeki TR | EN ile seçersiniz; Türkçesi değişmedi.
- Kasa ve lisans satırlarının İngilizcesinde AsilPOS Uzaktan artık her yerde kendi adıyla yazılır.

## 0.180.1 (27 Aralık 2026)

- "Tümü" seçiliyken hangi şubeye ait olduğu bilinmeyen kasa raporu, sayım, kasadan çıkan, kapalı gün ve mal girişi artık sessizce Tuzla'ya yazılmaz: ekran şubeyi seçmenizi ister, hiçbir şey kaydedilmez.
- Asistanın "fatura ödendi" kartı açıkken tedarikçinin hesabındaki ödeme ya da faturanın tutarı ve kalanı değişirse onay durur ve kartı yeniden istemenizi söyler; ödenmemiş fatura yanlışlıkla ödendi görünmez.
- Ürün kartında, başka para birimiyle çalışan şubenin satırı artık Türk lirası fiyatı göstermez: şubenin kendi fiyatı varsa o, yoksa "fiyat girilmemiş" yazar. Toplu fiyat değiştirmede bu şubeler listeden çıktı.
- Türkiye'de "eski ürün" diye bıraktığınız bir ad, başka para birimiyle çalışan şubede artık eşleşmiş sayılmaz. O şubede kasadan küsuratlı gelen iade de öbür tutarlar gibi geri çevrilir.

## 0.180.0 (27 Aralık 2026)

- Bölümlere ayrılmış depoda tam sayım sürerken mal girip çıktıysa o mal artık iki kez sayılmaz. Rakamı tutmayan ürün sayımın dışında kalır, stoğu değişmez; onay ekranı hangileri olduğunu yazar.

## 0.179.0 (27 Aralık 2026)

- Bölüm sayımı sürerken yetkililer, sayımda olmayan bölümler arasında ürün taşıyabilir. Sayılan bölümler ve bölümü yazılmamış ürünler sayım bitene kadar kapalıdır, ekran hangilerinin sayımda olduğunu yazar.
- Bölümler arası taşımada, taşıma gönderilirken ya da liste yenilenirken okutulan ürün artık sessizce kaybolmaz: hata sesi çalar ve yeniden okutmanız istenir.
- Taşımak için seçtiğiniz bölüm siz beklerken sayıldıysa seçim silinir ve ekran bunu yazar: aynı mal ikinci kez taşınmaz. Sayım bitince açık duran ekran "Yenile" ile güncellenir.
- Okutma kutusu olan ekranlarda boş bir yere dokununca, adet düzeltip kaydedince ya da pencere kapanınca imleç kutuya geri döner: sonraki okutma kaybolmaz. Asistana ve panel aramasına yazdığınız metin sayıma karışmaz; geçersiz adet yazınca imleç adet kutusunda kalır.

## 0.178.0 (27 Aralık 2026)

- Artık deponun yalnız seçtiğiniz bölümlerini sayabilirsiniz. Öteki bölümler değişmez. Bölümü yazılmamış ürün sayıldığı bölüme yerleşir, toplamı iki kez artmaz. Yerleşmeyen ürünler onayda ayrı görünür. Tam sayım ve kategori sayımı aynen duruyor.

## 0.177.1 (27 Aralık 2026)

- Kenya mağazasının rapor dosyalarında 100.000 KES ve üstü tutarlar artık "###" değil, rakam olarak görünür; Raporlar'dan inen dosyalar yazdırılınca kâğıdın enine sığar.
- Karaoke listesindeki uzun rozet küçük telefonda ekrandan taşmaz, alt satıra inen yazı noktayla başlamaz; İngilizce doluluk tablosunda rezervasyon sayısı da İngilizce yazar.

## 0.177.0 (26 Aralık 2026)

- Raporlar'ın dört ekranında (Şube karşılaştırma, İşçilik / ciro, Kaçak raporu, Kayıp önleme) Dışa aktar düğmesi var: ekrandaki rapor aynı ay ve şubeyle .xlsx dosyası olarak iner. Muhasebe paketinin Faturalar sekmesine tevkifat sütunu geldi; Kaçak raporu da Tümü seçiliyken toplama girmeyen şubeyi yazar.

## 0.176.0 (26 Aralık 2026)

- Karaoke'de misafiri gelmeyen rezervasyon ilk 30 dakikada "Gelmedi" işaretlenir: oda boş sayılır, yöneticilere bildirim gider, aynı sürede geri alınır; sonrasında yönetici rezervasyon bitene kadar geri alır. Gelmeyenler aylık özette ve doluluk haritasında ayrı sayılır; ödeme ve sitedeki rezervasyon değişmez.

## 0.175.0 (26 Aralık 2026)

- Müdür, Hatırlatıcılarım'da kendi şubesinin çalışanlarına da hatırlatıcı kurar: "Kime"den kişiyi seçer, hatırlatıcı o kişinin ekranında açılır ve kimin kurduğu yazar. Öteki şubelerin çalışanlarına ve yöneticilere kuramaz.

## 0.174.0 (26 Aralık 2026)

- Paneli İngilizce gören yönetici kasanın bağlantısını da İngilizce görür: Ayarlar'daki ve şubenin sayfasındaki AsilPOS kartları, kasanın durumu, reddedilen günler, anahtarların sınanması ve bunları yaparken çıkan uyarılar.
- Yönetim konsolunda kasa anahtarı, AsilPOS'a geçiş günü, AsilPOS Uzaktan anahtarı ve Silinenler kartları da okuyanın dilinde. Konsolun öteki yazıları şimdilik Türkçe.
- Yalnız ekranda görünen söz çevrilir: kaydedilen değerler, işlem geçmişi ve kasaya giden yanıt aynıdır. Kimin neyi değiştirebildiği de aynı.
- Paneli Türkçe kullananlarda ekran aynı kalır.
- Açılış saatleri değişince işlem geçmişinde günler artık ayrı yazılır: Pzt, Sal, Çar, Per, Cum, Cmt, Paz. Eskiden Pazartesi ile Pazar, Cuma ile Cumartesi aynı görünüyordu. Eski satırlar olduğu gibi kalır.

## 0.173.0 (26 Aralık 2026)

- Depodaki ürünleri bölümlere ayırmak kolaylaştı. Bölümü seçip ürünü bir kez okutun: bölümsüz adedin hepsi seçilir. Tek tek saymak isterseniz "1 adet" deyin.
- Bir deponun bütün raflarını tek seferde açabilirsiniz: adları alt alta yazın ya da "Raf A" için 1'den 10'a ürettirin.
- Ürünleri sayımına ya da raf notuna göre süzebilir, raf notlarından bölüm açabilirsiniz. Sayımda o rafta okutulanlar seçili gelir; iki yerde sayılan ürün için adedi siz yazarsınız.
- Okuttuğunuz ürün başka bölümdeyse oradan buraya alabilirsiniz. Yarım kalan seçiminiz sayfa kapansa da durur, sonraki açılışta sorulur.
- Ürün sayfasında ürünün hangi bölümde kaç adet olduğu yazar, oradan taşınır.
- Taşıma ekranının altında geçmiş taşımalar durur: ne zaman, kim, nereden nereye. İngilizce arama Türkçe adlı ürünü de bulur.
- Toplam stok değişmez, taşıma geri alınabilir. Kafelerde hiçbir şey değişmez.

## 0.172.0 (26 Aralık 2026)

- Paneli İngilizce gören yönetici Şubeler'i ve bir şubenin ayarlarını İngilizce görür: şube listesi, düzenleme penceresi, özelliklerin adı ve açıklaması, açılış saatleri, takvim, işletme adı ve fiş, KDV oranı, menünün kaynağı, kör sayım, stok, banka POS, hazır vardiyalar, haftalık özetin tabanı ve muhasebe bağlantısı. Kaydederken çıkan uyarılar ve hatalar da onun dilinde.
- İngilizce ekranda kart oranı noktayla yazılır (2.5). Virgüllü yazım orada iki türlü okunabildiği için kabul edilmez, kutunun altında söylenir. Türkçe ekranda virgül eskisi gibi.
- Bir özelliğin ya da ayarın adı yalnız ekranda çevrilir; kaydedilen değer aynıdır, işlem geçmişi Türkçe yazılmaya devam eder.
- Hangi şubede hangi ayarın açık olduğu ve kimin neyi değiştirebildiği aynı.
- Paket servis, Paraşüt, yemek kartı ve platform süreleri ile AsilPOS bağlantısı kartları şimdilik Türkçe; Yönetim konsolunun sayfaları da.
- Paneli Türkçe kullanan kafelerde ekran aynı kalır.

## 0.171.1 (26 Aralık 2026)

- Sayım sayfası daha açılırken okuttuğunuz ürün artık "Son okutmalar"da da görünür; "Son okutmayı geri al" onu geri alır. Sayılan
  adet eskiden de doğruydu.

## 0.171.0 (26 Aralık 2026)

- Ürün bul'da ürünün yeri yanlışsa "Düzelt" ile değiştirirsiniz, hiç yazmıyorsa "Yer yaz" ile eklersiniz. Stok değişmez.
- Mağaza'dan depoya transfer kasada uygulandıktan sonra transferin sayfasındaki "Raf notlarını da taşı" ile sayımda yazdığınız raflar depoya geçer. Bunu yönetici ve müdür yapar; çıktığı yerde hâlâ stoğu olan ürün işaretsiz gelir.
- Yanlış yazılmış raf notu, uygulanmış sayımın sayfasından toplu değişir: rafı seçin, doğrusunu yazın. Bunu da yönetici ve müdür yapar.
- Malı deponun bölümleri arasında taşıyınca Ürün bul'daki yeri de yeni bölüm olur.
- Sayımda son raflar kutunun altında düğme olarak durur, bir dokunuşla yazılır. Yarım saatten uzun aradan sonra kutu boş açılır, eski raf ilk düğmededir.
- Sayımlar, okutmalar ve stok hiçbirinde değişmez; süren sayım bekletilmez. Kafelerde hiçbir şey değişmez.

## 0.170.0 (26 Aralık 2026)

- Paneli İngilizce gören yönetici Kullanıcılar & roller'i baştan sona İngilizce görür: liste, rozetler, ekleme ve düzenleme pencereleri, "Giriş bilgileri" ve davet bağlantısı, parola onayı, Roller kartı. Kaydederken çıkan uyarılar ve hatalar da onun dilinde.
- Eklediğiniz ya da davet ettiğiniz kişiye giden mesaj ve e-posta eskisi gibi o kişinin dilinde yazılır; sizin dilinize bakmaz.
- Mağaza seçiliyken Roller kartı o mağazada açık olan ekranları anlatır, Türkçede de İngilizcede de: sayım, mal kabul, stok onayı ve ürünler yazar; kafenin ekranları ve o ülkede kullanılmayanlar (yurt dışındaki mağazada Paraşüt, Maaşlar, Vergi) anılmaz. "Tümü"nde ve kafede tablo aynı.
- Kullanıcı eklerken ve düzenlerken rolün açıklaması kişi için seçtiğiniz şubeye göre yazılır: mağaza seçince mağazanın işini, kafe seçince ya da şube seçmeyince eskisi gibi kafelerinkini anlatır.
- Kimin neyi görebildiği ve yapabildiği değişmez. Paneli Türkçe kullanan kafelerde ekran aynı kalır, işlem geçmişi Türkçe yazılmaya devam eder.
- Şubeler ve şube ayarları bir sonraki güncellemede.

## 0.169.0 (26 Aralık 2026)

- Asistan artık şu soruları da yanıtlar, rakamlar ilgili ekrandakiyle aynıdır: gün içinde kasadan ne çıktı, bu ay ne kadar zayi ve ikram verdik, yemek kartları ve platformlar ne kesti, hangi hakediş gecikti, ciro gün gün nasıl gitti.
- "Dün geçen haftaya göre nasıldı?" diye sorabilirsiniz: son kapanan günü, haftayı ve ayı öncekiyle karşılaştırır. Raporu girilmemiş günün cirosu AsilPOS'tan geliyorsa bunu söyler. Ayın cirosunu elle girdiyseniz onu da söyler ve ekrandaki ay cirosunu verir.
- "Bugünün içgörüleri" sorusuna Genel bakış'taki İçgörüler kartının notlarıyla yanıt verir.
- Ayın karaoke özetini (rezervasyon, tutar, iptal, doluluk) ve bir hammaddenin fiyatının ne zaman, ne kadar değiştiğini de söyler.
- Zayi ve ikram, karaoke ve fiyat geçmişi soruları panele bağladığınız Claude'da da çalışır; bağlantıyı yenilemeniz gerekmez.
- Bir soruda en çok 31 gün ya da bir ay okunur; listede yer almayan satır kalırsa kaç tane olduğu yazar. Notlar, nedenler ve kişi adları asistana verilmez.
- Bu yanıtlar yalnız bütün şubeleri gören yöneticiye açıktır. Ekranlarda hiçbir şey değişmez.

## 0.168.0 (26 Aralık 2026)

- Yurt dışı şubesinin dışa aktarma dosyası artık indirenin dilinde: sekme adları, başlıklar, notlar ve tarihler İngilizce seçen kişide İngilizce. Rakamlar, toplamlar ve formüller iki dilde aynı.
- Paneli İngilizce gören kişide kasanın açılış düzeltmesi cümlesi ve harcamanın nereden geldiğini söyleyen not ("Kasadan", "Şirket kartı") da İngilizce görünür; kayıt değişmez.
- Sayfa yüklenirken ekran okuyucunun söylediği söz ve içeriği okunamayan telefon bildirimi kişinin dilinde.
- Dosya indirilemediğinde çıkan açıklama kişinin dilinde.
- Yurt dışı mağazasında Satışlar ve Yardım açılırken başlık baştan okuyanın dilinde; önce Türkçe başlık görünmez.
- Paneli İngilizce gören kişi panelin yazdığı harcama açıklamasına, notuna ya da kontrol listesinin fotoğraf cümlesine bir şey eklerse kayıttaki cümle Türkçe kalır, eklediği yazdığı gibi durur.
- Panelin hazır harcama kategorileri ("Nakit malzeme alımı" gibi) İngilizce seçen kişide her ekranda ve dışa aktarma dosyasında İngilizce. Kendi yazdığınız ya da değiştirdiğiniz ad yazdığınız gibi görünür; hazır kategori ekranda görünen adıyla ikinci kez açılmaz.
- Onaylar'daki son kararların başlıkları ve panelin yazdığı notlar İngilizce seçen kişide İngilizce.
- İngilizce hazırlanan vardiya planının, aylık kontrol listesi belgesinin ve personel belgesinin dosya adı da İngilizce.
- Mağaza seçiliyken panelde kafeye özgü söz yok, Türkçede de İngilizcede de: arama ekranları arar, örnekler ve açıklamalar mağazanın işine göre yazılır, karaoke, reçete ve zayi anılmaz. Mağazanın İngilizce dosyası da mağazada doğru olanı söyler.
- Mağazada kullanılmayan bir ekran adresle açılırsa başlığı ve açıklaması aynı dilde; kafeyi anlatan açıklama ve düğmeler görünmez.
- Yalnız seçili şubeleri gören yöneticide Onaylar'ın kasa bölümü ve Kasa'nın ay listesi, öbür şubelerde bekleyen istek ya da gün sonu olsa da eksiksiz açılır; yalnız kendi şubelerinin kayıtları görünür.
- Paneli Türkçe kullanan kafelerde sözler ve dosyalar aynı kalır. Muhasebeciye giden dosyaların içeriği, e-postalar ve WhatsApp metni değişmez.

## 0.167.0 (26 Aralık 2026)

- Ürün bul artık ürünün son bilinen yerini de gösterir: sayımda "Raf notu" kutusuna yazdığınız raf, sayım onaylanıp kasada uygulanınca ürünün kartında çıkar. Yanında o bilginin günü yazar. Kasa yeni sürümünü alınca satış ekranındaki aramada da görünür.
- Mağaza denemedeyken Ürün bul stoğu "Deneme stoğu" yazısıyla gösterir. İç depolar açıksa mağazada ve depolarda kaçar adet olduğu ayrı ayrı yazar. Açık bir sayım varken personel adedi görmez, yönetici ve müdür görür.
- Sayım ekranında "Raf notu" kutusunun altında, yazdığınız rafın ne işe yaradığı ve başka rafa geçince değiştirmeniz gerektiği yazar.
- Sayımlar, stok ve kafeler değişmez.

## 0.166.0 (26 Aralık 2026)

- Azalan ürünler artık kendiliğinden haber verilir, stok sayfasını açmanız gerekmez. Mağazada kasanın son stok özetinde az kalan ürünler Bugün ekranında, bildirimlerde ve sabah e-postasında mağaza başına tek satırdır; rakamın hangi saate ait olduğu da yazar.
- Sürekli stoğu açık kafede azalan ve biten malzemeler de bildirimlerde ve sabah e-postasında, şube başına tek satır.
- Aynı haber her gün yinelenmez: yeni bir ürün azalınca ya da düzelen ürün yeniden azalınca bir kez daha gelir.
- Asistana mağazada neyin azaldığını sorabilirsiniz; yanıt kasanın son özetinin saatini de söyler.
- Eldeki stok'ta miktarın altında kaç gün yeteceği yazar: eldeki miktar, son iki haftanın ortalama günlük kullanımına bölünür.
- Tamamlanmayı bekleyen depo transferi bildirimlerde görünür.
- Personel bu haberleri ve rakamları görmez.

## 0.165.0 (26 Aralık 2026)

- Mağazada sayım onaylanırken bakılması gerekenler tek yerde yazar: "Onaylamadan önce bakın". Yalnız o sayımda olanlar çıkar; hiçbiri yoksa onay eskisi gibidir.
- Daha önce sayılmış ya da belgeyle gelmiş bir ürünün stoğu azalacaksa kaç ürün ve adet olduğu, satırında da önceki sayısı ve o belgenin bağlantısı görünür. Malın kalanı başka raftaysa saymaya devam edip okutursunuz.
- Stoğa girmeyecek bilinmeyen barkodlar, kasada henüz olmayan ya da kasanın farkını göndermediği ürünler ve telefonda gönderilmemiş kalmış olabilecek okutmalar da ne yapılacağıyla yazar.
- "Sıfırla" seçilince kaç ürünün ve adedin silineceği, bunların hangi sayımlarda sayıldığı yazar.
- Bunlar için onaylamadan önce kutu işaretlenir; hiçbir kutu işaretli gelmez, sayım değişirse yeniden sorulur. Önceki sayının yerine geçecek ürünler ve kasayı bekleyen başka belgeler yalnız bilgi olarak yazar.
- Telefonla sayılan her sayımın onay kartında, telefon çevrimdışıyken okutulanların internete bağlanana kadar görünmeyeceği yazar.
- Sayımı bitirme penceresi, yolda olan son okutmayı bekler: okutmanın hemen ardından açılınca "Henüz okutma yok" yazmaz.
- Onaylama yetkisi olan kişi sayımı bitirirken de stoğu azalacak ürünleri görür. Yalnız sayan kişi bunların hiçbirini görmez.
- Onayın sonucu ve kasaya giden bilgi aynıdır. Kafelerde hiçbir şey değişmez.

## 0.164.0 (26 Aralık 2026)

- Mağazada sayım onaylarken, sayılmayan ürünün satırında artık uygulanmayacak bir fark yazmaz: çizgi görürsünüz. "Sıfırla" ile onaylandıysa uygulanan fark ve stoğun sıfırlandığı yazılır.
- Sayılmayan ürün başka bir sayımda okutulduysa satırında yazar ve o sayımı açar: "Sayım #2: 12 adet okutuldu. O sayım iptal edildi, stoğa girmedi." Sayım başka bir depodaysa adı, denemede kalıp gerçek stoğa girmediyse bu da yazar.
- Stoğu sıfırın altında görünen ürünün satırında bu ve sayınca düzeleceği yazar; biliniyorsa nedeni de. Deneme döneminden kaldıysa bu ve şu anki stok yazılır.
- Okutması olan bir sayımı iptal ederken kaç ürün ve adet okutulduğu ve bunların stoğa girmeyeceği yazılır.
- İptal edilen sayımda okutulup sonra sayılmayan ürünler unutulmaz: o sayımın sayfasında ve sonraki tam sayımın onayında listesiyle çıkar, ürün aynı yerde sayılınca kendiliğinden kalkar. Onayı durdurmaz.
- Fark listesinde "Hepsi" seçiliyken sayılan ürünler önce gelir. Stok, onayın sonucu ve kasaya giden bilgi aynıdır; sayan kişi bunları görmez.

## 0.163.0 (26 Aralık 2026)

- Mağazada kapanmış bir belgeye telefondan sonradan gelen okutmalar ve adet düzeltmeleri artık kaybolmaz: yetkili belgenin sayfasında cihazı, ürünü, barkodu ve adedi görür, belge listesinde "Yazılmayan okutma var" yazar, ne yapılacağı da orada yazar. Belgenin kendisi değişmez. Kasadan bir seferde 100'den çok okutma geldiyse kart kasanın Denetim kaydına bakılmasını söyler.
- Kasadan geç gelen eski bir stok bilgisi, daha yeni stok rakamının üstüne yazılmaz.
- Depo transferinde kaynakta bilinenden fazla ürün aktarılıyorsa personel de "Kaynağı kontrol edin" uyarısını görür (adet yazmaz); yetkili artık ürünlerin tamamını görür.
- "Hangi bölümden aldınız?" sorusu yanıtlanmadan belge tamamlanmaz. Bilinmiyorsa "Bilmiyorum" seçilir; çok ürün varsa kalanlar tek dokunuşla işaretlenir. Yanıt verirken bağlantı koparsa pencere soruları yeniden okur.
- Kasaya işlenmiş depo transferini düzeltmek için artık doğru yol yazar: ters yönde yeni bir transfer.
- Kafelerde hiçbir şey değişmez.

## 0.162.0 (25 Aralık 2026)

- Paneli İngilizce gören kişide Sabit giderler artık baştan sona İngilizce: aylık toplam ve günlük başabaş, liste, geçmiş, gider penceresi, KDV, stopaj ve kira alanları, onaylar.
- Tek seferlik yatırımlar da İngilizce: liste, ekleme ve düzenleme penceresi.
- İngilizce yazan kişi aylık tutarı, resmi kirayı ve yatırımı "1,250.50" diye yazar; "1.250" gibi iki türlü okunabilen yazım kaydedilmez, sorulur.
- Yazdığınız gider adları ve notlar olduğu gibi kalır, rakamlar iki dilde aynıdır. Paneli Türkçe kullananlarda sözler ve rakamlar aynı kalır; indirilen dosyalar Türkçe.
- İngilizce yazan kişi binliği noktayla yazınca ("1.250") uyarı artık nasıl yazacağını da söyler: binlik ayırıcısız ("1250").
- Küçük telefonda Sabit giderler'in ve Maaşlar'ın kartındaki düğmeler durum yazısının yanına sığmazsa alt satıra iner, karttan taşmaz.
- Kira giderinde ev sahibi "Şirket" seçilince gizlenen resmi kira kutusunda yanlış bir yazım kaldıysa Kaydet artık sessizce durmaz; kayıtlı resmi kira silinmez.

## 0.161.0 (25 Aralık 2026)

- Paneli İngilizce gören kişide Analiz & senaryo artık İngilizce: menü mühendisliği, matris, senaryo simülatörü ve bütün dökümler.
- Tutarlılık da İngilizce: kartlar, malzeme tablosu, alım pencereleri, bulgular ve online siparişler. Yazdığınız bulgular ve notlar olduğu gibi kalır.
- İngilizce yazan kişi senaryonun tutarını ve alınan miktarı "12,500.50" diye yazar; "12.500" gibi iki türlü okunabilen yazım hesaba girmez ve kaydedilmez, sorulur.
- Kaçak raporu telefonda artık Türkçede de okunur: adın altındaki alış, satış ve zayi satırı alta kayar, tablo sola kaydırılınca bütün rakamlar görünür. Tablette ve bilgisayarda görünüm aynı.
- Genel bakış'ın grafiklerindeki yüzdeler ve sabit gider dökümünde o aya özel satırların adı da İngilizce görende artık İngilizce.
- Rakamlar iki dilde aynıdır. Paneli Türkçe kullananlarda öteki sayfalar aynı kalır; indirilen dosyalar Türkçe.

## 0.160.0 (25 Aralık 2026)

- Paneli İngilizce gören kişide Gelir-gider artık baştan sona İngilizce: tablo, telefondaki ay görünümü, satırların ve hücrelerin açıklamaları, uyarılar, dökümler, tutar ve not pencereleri, online satış kartı.
- Raporlar da İngilizce: Şube karşılaştırma, Kayıp önleme ve kafenin Kaçak raporu. Analiz ve Tutarlılık henüz Türkçe.
- Gelir-gider'de aylık ciroya eksi tutar yazılınca neden kaydedilmediği artık anlaşılır yazılır: "Tutar eksi olamaz".
- İngilizce yazan kişi Gelir-gider'de tutarı "1,250.50" diye yazar; "1.250" gibi iki türlü okunabilen yazım kaydedilmez, sorulur.
- Yazdığınız adlar ve notlar olduğu gibi kalır, rakamlar iki dilde aynıdır. Paneli Türkçe kullananlarda sayfalar aynı kalır; indirilen dosyalar Türkçe.
- İngilizce Kaçak raporu telefonda da okunur: adın altındaki alış, satış ve zayi satırı alta kayar, tablo sola kaydırılınca bütün rakamlar görünür.

## 0.159.1 (25 Aralık 2026)

- Ay sonu tahmininin ayrıntısında, açık renkli kartların köşesindeki "Döküm" yazısı artık okunuyor (açık ve koyu görünümde).
- Paneli İngilizce gören kişi, kasanın kendi yazdığı raporun notunda neyin eksik olduğunu da İngilizce okur.
- Mağazada Hatırlatıcılarım'ın üst satırı "Mağaza" der.
- AsilPOS'a geçiş gününün açıklamaları kafede de doğrusunu söyler: denemede ürün satışları sayılmaz, ama yazılmış Kasa raporu silinene kadar sayılır. Denemeyse raporu silin. Ayarlar'daki AsilPOS kartı ve şubeyi eski kasaya döndürürken çıkan onay da böyle der.
- Kasa denemedeyken uygulanan sayım, sayım listesinde ve kendi sayfasında mal kabul gibi "Eğitimde uygulandı" yazar; deneme bitip gerçek stok olunca "Uygulandı" ve tarihi görünür.
- Ürün formunda ve etiket penceresinde klavyeyle çalışırken bir düğme kapanınca ya da kalkınca yeriniz kaybolmaz.

## 0.159.0 (25 Aralık 2026)

- Paneli İngilizce gören kişide Genel bakış ve Bugün artık baştan sona İngilizce: ay sonu tahmini, dökümü ve hedef kâr penceresi, içgörüler ve günün özeti. Gelir-gider'deki ay sonu tahmini kartı da İngilizce.
- Rakamlar, notların seçimi ve sırası iki dilde aynıdır. Paneli Türkçe kullananlarda hiçbir şey değişmez.

## 0.158.0 (25 Aralık 2026)

- Mağazada deneme sırasında yapılan sayım, mal kabul, stok çıkışı ve depo transferi artık deneme bitince gerçek stok olarak kalıyor; yalnız deneme satışları silinir. Bunun için kasanın yeni sürümü gerekir. Kasa eski sürümdeyken panel önceki gibi denemeyi henüz bitirmemenizi söyler.
- Kasa yeni sürümdeyken sayım onayı ve denemede uygulanan belge, deneme bitince kalacağını yazıyor. Gerçek stok olan belgede "Deneme sırasında girildi" notu ve tarihi duruyor; onu yeniden girmeyin.
- Denemede yapılan açılış sayımı da kalır: ikinci bir açılış sayımı gerekmez. Kasa stoğu sıfırlayarak başlarsa ya da deneme sırasında kasa bilgisayarı değişirse yeni açılış sayımı açılır.
- Mağazanın açılış sayımı yoksa yönetici, ilk gerçek tam sayımı kendi sayfasından açılış sayımı olarak işaretleyebilir. Stok değişmez, sayımın farkı kayıp raporundan çıkar. Denemede yapılmış daha eski bir tam sayım sonradan gerçek stok olursa işaret kendiliğinden kalkar.
- Denemede yapılan sayım, deneme bitince kayıp raporunda yapıldığı ayda ve düzeltilmiş farkıyla görünür; denemedeki stok çıkışı onaylandığı ayın aylık paketine girer. Kafelerde bir şey değişmez.

## 0.157.0 (25 Aralık 2026)

- Depodaki stoğu bölümler arasında taşıyabilirsiniz: Depo transferi ekranındaki "Bölümler arası taşı" ile nereden ve nereye seçilir, ürünler okutulur ya da listeden işaretlenir. Deponun toplamı ve kasa değişmez; yanlış taşıma hemen ardından "Geri al" ile geri alınır.
- Bölümlerin toplamı depodan fazla görünen ürünü Ürün bul ve Stok özeti'ndeki bağlantıyla doğru bölümden düzeltirsiniz.

## 0.156.0 (25 Aralık 2026)

- Paneli İngilizce gören kişide asistanın penceresi de artık İngilizce: öneriler, geçmiş, takip soruları, uyarılar, onay kartları ve sonuçları, fiş ve belge önizlemesi, sesle soru ve sesli asistan ekranı. Mikrofon düğmesi İngilizce dinler.
- Onay kartının yazdığı iş iki dilde aynıdır. Kart başka dilde hazırlandıysa bunu altında söyler; tutar, karttaki yazımla yeniden yazılır.
- Paneli Türkçe kullananlarda hiçbir şey değişmez.

## 0.155.0 (25 Aralık 2026)

- Mağazada deneme sırasında depoya bölüm seçilerek okutulan mal, deneme bitince seçilen bölümlerde görünecek; deponun toplamı değişmez. Bu sırada o depoda gerçek bir mal kabul, çıkış, transfer ya da sayım yapıldıysa deneme malı "Bölümsüz"de kalabilir; o zaman İşlem geçmişi depoyu bölüm bölüm saymanızı söyler. Kasanın bunu kullanan sürümü gelince açılacak; o güne kadar ekranlarda bir şey değişmez.

## 0.154.0 (25 Aralık 2026)

- Panel, mağazada deneme sırasında yapılan sayımları ve mal kabulleri deneme bitince gerçek stok olarak devralmaya hazır: yalnız deneme satışları silinir, sayımın beklenen miktarı ve farkı buna göre düzeltilir. Kasanın bunu kullanan sürümü gelince açılacak; o güne kadar ekranlarda bir şey değişmez.

## 0.152.1 (24 Aralık 2026)

- Mağazanın kasası denemedeyken Stok özeti ve sayım onayı artık denemeyi henüz bitirmemenizi, stoğu koruyan kasa sürümünü beklemenizi söylüyor. Onay ve belgeler önceki gibi çalışır; kafelerde bir şey değişmez.
- Denemede uygulanmış mal kabul, stok çıkışı ve depo transferi, kasa hâlâ denemedeyken belgeyi yeniden girmemenizi söylüyor.

## 0.152.0 (24 Aralık 2026)

- Panelin otomatik tam yedeği artık haftada bir değil, her sabah alınıyor. Son 14 yedek ve son 8 haftanın birer yedeği saklanır; Ayarlar › Yedek'ten parolanızla indirebilirsiniz.
- Mağazanın ürünleri, sayımları, mal kabulleri ve stok belgeleri de bu yedeğin içinde.

## 0.151.0 (24 Aralık 2026)

- Depoyu bölümlere ayırabilir, okuttuğunuz malın bölümünü seçebilir ve ürünün hangi bölümde kaç adet olduğunu görebilirsiniz. Bölüm adlarını Depolar'daki Bölümler bağlantısından yazarsınız; seçim okutma ekranında ve kamera penceresinde durur. Deponun toplamı değişmez, kafelerde bir şey değişmez.
- Bölüm sayımının adı Kategori sayımı oldu. Sayımda elle yazılan yer kutusunun adı da Raf notu.

## 0.150.0 (24 Aralık 2026)

- İngilizce mağazanın müdürü ve personeli, dil seçmemiş olsa da panelin tamamını artık İngilizce görüyor: menü, Bugün, Kasa raporu, Kontrol listeleri, Vardiya, mağaza ekranları, uyarılar ve hata iletileri. Kafelerin ve Türkçe mağazaların ekibinde ve dil seçmemiş yöneticilerde hiçbir şey değişmez; dilini kendisi seçmiş kişi yine seçtiği dilde görür.
- Türkçe kullanmak isteyen kişi Hesabım › Dil'den Türkçe'yi seçer; seçimi sonraki girişlerde de geçerlidir. Varsayılan, mağazasının diline döndürür.
- Bu kişiler sayıyı da İngilizce yazımıyla girer ("1,250.50"). "1,5" gibi iki türlü okunabilen bir sayı yazılırsa panel tahmin etmez, sorar.
- Giriş sayfası yine cihazın dilinde açılır. Giriş sayfasında TR düğmesine basıp giren kişiye hesabında Türkçe kullanmak isteyip istemediği bir kez sorulur.
- Panel asistanının penceresi ve onay kartları şimdilik Türkçe; asistan bu mağazanın müdürüne İngilizce yanıt verir. Hesabım › Dil'deki "Bazı ekranlar henüz Türkçe" notu bu yüzden müdürde durur, mağazanın personelinde kalkar.
- İngilizce mağazanın ekibinde, dilini kendisi seçmiş olanda da: Hesabım varsayılan dili mağazanın dili olarak yazar, Yardım'daki Onaylar cevabı düğmeleri İngilizce adıyla söyler, mağazada kullanılmayan Reçete defteri adresinin başlığı İngilizcedir.
- Paneli İngilizce gören herkeste, bulunamayan bir adresin sekme adı ve bilgisayarda Panel asistanı düğmesinin adı da İngilizce.

## 0.149.0 (24 Aralık 2026)

- Mağazada A4 etiket artık indirimi gösterebiliyor: Etiket bas penceresinde "Eski fiyatı üstü çizili yaz"ı seçin, indirimdeki ürünlerin eski fiyatı üstü çizili, yeni fiyatı büyük basılır; yer varsa indirimin yüzdesi de yazar. Seçenek yalnız seçtiklerinizde indirimde ürün varsa çıkar. Seçmezseniz etiketler önceki gibidir.
- Ürünün fiyatını düşürünce formda "Eski fiyatı üstü çizili göster" düğmesi çıkıyor: eski fiyatı liste fiyatına yazar. Kaydet'e basmadan hiçbir şey değişmez.
- Etiket bas penceresi hatırlatıyor: kasa yeni fiyatı ürünleri yenileyince alır, etiketi ondan önce rafa koymayın.

## 0.148.0 (24 Aralık 2026)

- E-postalar, telefon bildirimleri ve zildeki satırlar artık alıcının dilinde. Dilini English seçen kişi davet, parola, kasa raporu, gün sonu, sabah e-postası, haftalık özet, vardiya, kontrol listesi ve karaoke iletilerini İngilizce alır. Türkçe alan kimsede hiçbir ileti değişmez.
- İngilizce mağazanın müdürü ve personeli dil seçmemiş olsa da iletilerini ve zilini İngilizce görür; ekranlarında bir şey değişmez. Türkçe isteyen kişi Hesabım › Dil'den Türkçe'yi seçer.
- Panelde hesabı olmayan kasa raporu ve gün sonu alıcısı e-postayı şubenin dilinde alır: İngilizce mağazanınki İngilizce, kafelerinki Türkçe. Aynı e-postanın alıcıları farklı dillerdeyse herkese kendi dilinde, birer kez gider.
- WhatsApp gün sonu metni şubenin dilinde: İngilizce mağazada İngilizce, kafelerde önceki gibi.
- Panel asistanı English seçen kişiye İngilizce yanıt verir. Asistanın penceresi ve onay kartları şimdilik Türkçe.
- Ürün, liste, kişi ve şube adları ile yazılmış notlar her dilde yazıldığı gibi kalır.

## 0.147.0 (24 Aralık 2026)

- Mağazanın Satışlar'ındaki ay bilgisi kutusu AsilPOS'un indirimini artık iki kez düşmüyor: rakamlar tutarken çıkan fark uyarısı kalktı. Ürün listesi kasadan gerçekten farklıysa yine uyarır.
- Kasa raporunun deneme e-postası, son raporu AsilPOS yazdıysa gerçek gün sonu e-postasının aynısı: aynı bölümler, önceki gün iadeleri ve ekiyle. Konunun başında yine [Deneme] yazar. Marina'nın raporunu da AsilPOS yazdığı için onun deneme e-postası da böyle değişti. Raporu bir kişi girdiyse ya da AsilPOS yazdıktan sonra düzelttiyse deneme e-postası Kasa raporu e-postası biçimindedir: kafelerde önceki gibi, mağazada gerçeğinin aynısı. Mağazanın deneme e-postasında artık eski kasa, yemek kartı ve yazarkasa geçmiyor.
- Kasa raporu'nu İngilizce okuyan kişi raporu AsilPOS'un yazdığını, otomatik notu, bankaya teslimi ve önceki günün nakit iadesini de İngilizce görüyor. Kişilerin yazdığı adlar ve notlar yazıldığı gibi kalır.
- Mağazada kafenin sözleri kalktı: geçiş gününün onayı mağaza için beş kısa madde (gün ileri alınırsa yazılmış Kasa raporlarının sayılmaya devam ettiğini de söyler), Kontrol listeleri'nin üstünde "Mağaza" yazıyor, Kasa raporu'nun yardım satırları mağazanın işlerini anlatıyor. Kafelerde bu metinler aynı.
- Mağazanın Kasa raporu'ndaki kartın adı "İkram ve hasarlı ürün" oldu ve Stok çıkışı'nı açıyor, personelde de. Kart artık "girilmedi" demiyor: kırılan ürünü Stok çıkışı'na okuttuysanız yeniden okutmayın. Mağaza personeline kapanışta kart cihazının fişini çekmesi söylenmiyor; rapor AsilPOS'tan geliyor.
- Tamamlanmadan iptal edilen mal kabul, stok çıkışı ve depo transferi okutulan ürünleri göstermeye devam ediyor. Yalnız okunur; bir şey değiştirilemez ve etiket basılmaz.

## 0.146.0 (24 Aralık 2026)

- Dilini English seçen kişi Kontrol listeleri, Vardiya, Maaşlar, Personel belgeleri, Personel avansları, Karaoke, Ödemeler, Nakit planı, Aylık harcamalar ve İşçilik / ciro'yu artık İngilizce görüyor; uyarılar, onay soruları ve hata iletileri de İngilizce. Dil seçmeyen kimsede hiçbir şey değişmez.
- Personelin Yardım'ı da iki dilde. Mağazanın Yardım'ı Kontrol listeleri ve Vardiya'nın düğmelerini okuyanın ekranında yazdığı adla anıyor: English seçene İngilizce, dil seçmeyene Türkçe adı ve karşılığı.
- Bu ekranlarda İngilizce kullanan kişi sayıyı da İngilizce yazımıyla girer ("1,250.50"). "1,5" ya da tutarda "28.500" gibi iki türlü okunabilen bir sayı yazılırsa panel tahmin etmez, düzeltmenizi ister. Form açıkken dil değişirse yazdığınız tutar aynı kalır.
- Liste, madde, kategori ve kişi adları ile yazılmış notlar yazıldığı gibi kalır. E-postalar, bildirimler, zildeki satırlar ve işe giriş belgeleri Türkçe.

## 0.145.0 (24 Aralık 2026)

- Mağazanın AsilPOS'a geçiş günü girilmemişse artık söyleniyor: yönetim konsolunun Genel durum'unda uyarı satırı var, basınca şubenin sayfası açılıyor. O gün girilene kadar gelen günler deneme sayılır. Mağaza müdürü de Kasa raporu'nda nedenini ve kime soracağını okuyor.
- Mağaza kasasının gün sonu panele yazılamazsa zildeki satır artık şubenin sayfasındaki AsilPOS kartına götürüyor; reddedilen günler orada görünüyor. Mağaza müdürüne de kısa bir satır düşüyor.
- Barkodu olmayan ürün sayımda ve mal kabulde stok kodu yazılarak sayılıyor. Bilinmeyen kodlar belgeyi bitirirken adıyla yazılıyor; okunamayan barkodda uyarı sesi çalıyor.
- Mağaza sayımında sayılan ürünlerin hiçbiri kasada yoksa onay kapalı: önce kasada günü açmanız istenir, sayımınız boşa gitmez.
- Yurt dışındaki mağazanın kasa raporunda yazarkasa bölümü ve fiş fotoğrafı yok, geç rapor da fotoğraf istemiyor. M-Pesa ay kutusunda, günün satırında ve gün sonu e-postasında ayrı yazıyor; "Diğer" yalnız kalanı gösteriyor.
- Az kalan eşiği artık kasaya da gidiyor: kasanın az kalan listesi (kasa 0.103.0'dan beri) panelde seçilen eşiği kullanıyor.
- Toplu indirim fiyatı artırmıyor: zaten daha ucuza satılan ürün, nedeni yazılarak atlanıyor.
- Fiyatı 0 olan ürün için uyarı var: kasaya gitmez, satılamaz. Ürünü kaydedince kasaya ne kadar sürede gideceği yazıyor. Aynı kategori büyük ya da küçük harfle yazılınca ikinci kez açılmıyor. İçe aktarma önizlemesinde varyant ve fiyat adın yanında.
- "Tümü" seçiliyken Genel bakış, Kasa raporu ve Raporlar toplama girmeyen şubeyi adıyla söylüyor ("Toplamda yok: …"); ada basınca o şube açılıyor.
- Muhasebenin aylık dosyası süren ay için de indiriliyor, başlığında ayın bitmediği yazıyor. Geçiş gününden önceki deneme günleri bu dosyaya girmiyor, kaç gün olduğu dosyada yazıyor. Mağazanın Excel dosyasının içinde ve adında kafenin adı yok; haftalık özetin önizlemesi de mağazanın adını taşıyor.
- Yeni şube eklerken davet e-postası gitmediyse ekran bunu söylüyor. Zilin altındaki kısayollar seçili şubede kapalı olan ekranı göstermiyor.
- Kafelerin ekranları, rakamları, dosyaları ve kendi e-postaları aynı.

## 0.144.0 (23 Aralık 2026)

- Dilini English seçen kişi Kasa raporu'nu ve Sayım'ı artık İngilizce görüyor: rapor formu, ay görünümü, Teslim defteri, kasadan çıkanlar, kapalı günler, düzeltme ve geç rapor istekleri; Stok sayımı, Tahmini stok, Mal girişi, Eldeki stok ve Geçmiş dönem. Onaylar'da açılan kasa raporu formu ("Düzeltip onayla"), uyarılar ve hata iletileri de İngilizce. Dil seçmeyen kimsede hiçbir şey değişmez.
- Bu ekranlarda İngilizce kullanan kişi sayıyı da İngilizce yazımıyla girer ("1,250.50"). "1,5" ya da tutarda "1.250" gibi iki türlü okunabilen bir sayı yazılırsa panel tahmin etmez, düzeltmenizi ister. Dil form açıkken değişirse yazılmış sayılar korunur.
- Malzeme, tedarikçi ve kişi adları ile yazılmış notlar yazıldığı gibi kalır. Kasa raporunun e-postası, WhatsApp metni ve indirilen dosyalar Türkçe.

## 0.143.0 (23 Aralık 2026)

- İngilizce seçen kişide mağaza ekranlarının tamamı İngilizce: ürünler, sayım, mal kabul, stok çıkışı, depolar, stok özeti, satışlar, kaçak raporu, barkod okutma, baskılar, indirilen listelerin başlıkları ve bütün uyarılar. Türkçe seçen kişi aynı ekranları tamamen Türkçe görür; seçmeyende mağazanın dili geçer.
- Mağazaya ya da yurt dışı şubesine bağlı hesaplar panelde artık kafenin adını görmüyor: menünün başında kendi şubelerinin adı ve "Asil yönetim paneli" yazıyor. Davet ve parola sayfaları, kurtarma kodlarının dosyası ve vardiya planının PDF'i de öyle. Yöneticide ve kafelerde değişiklik yok.
- Mağazada toplu fiyat değişikliğinde sınırın dışında bir yüzde yazınca uyarı artık sınırı söylüyor: fiyat en çok %90 düşürülür, en çok %500 artırılır; indirim %0 ile %100 arasındadır.
- Mağazada ürünü kaydedince "Kaydedildi" yazısı artık ekranda kalıyor; bir alanı değiştirince kalkıyor.
- Mağazanın Satışlar'ındaki ay bilgisi formu da ekranın dilinde: İngilizcesinde tutarlar "412,350" diye görünür ve kutuya öyle yazılır.

## 0.142.0 (23 Aralık 2026)

- Dilini English seçen kişi Bugün, Genel bakış, Onaylar, Zayi & ikram ve Siparişler'i artık İngilizce görüyor: başlıklar, uyarılar, düğmeler, onay ve hata iletileri. Dil seçmeyen kimsede hiçbir şey değişmez.
- Bu ekranlarda sayılar İngilizce yazımıyla ("1,250.50 ₺"); zayi miktarı ve Onaylar'daki satış fiyatı kutuları da öyle okunur. "1,5" gibi iki türlü okunabilen bir sayı yazılırsa panel tahmin etmez, sorar.
- Ürün, tedarikçi ve kişi adları, yazılmış notlar ve kayıtların başlıkları yazıldığı gibi kalır. Genel bakış'taki ay sonu tahmini ve İçgörüler kartı, Onaylar'da açılan kasa raporu formu ("Düzeltip onayla"), zildeki satırlar, e-postalar ve bildirimler şimdilik Türkçe.
- Dili İngilizce olan mağazada Satışlar'daki ay bilgisi formu (henüz Türkçe) tutarları da Türkçe yazımıyla gösteriyor: formda görünen "412.350" kutuya aynen yazılınca aynı sayı okunur.
- Bekleyen kasa isteği ("Onay bekliyor") artık şubenin müdürünün zilinde de görünüyor: yalnız kendi şubesinin, Onaylar'da karar verebildiği istekler. Ayrıca bildirim ya da e-posta gitmez.

## 0.141.0 (23 Aralık 2026)

- Mağazada her ürüne kendi "Az kalan eşiği"ni verebilirsiniz: ürün stokta bu kadar ya da daha az kalınca Stok özetinde az kalan sayılır. Boş bırakırsanız mağazanın eşiği geçer, 0 yazarsanız ürün hiç az kalan sayılmaz.
- Çok ürüne birden vermek için Ürünler'de ürünleri seçip "Toplu işlem" › "Az kalan eşiği ver"i kullanın. İçe aktarma dosyasına da isteğe bağlı "Az kalan eşiği" sütunu geldi; boş hücre bir şey değiştirmez.
- Mağazanın kendi eşiği (şimdiye kadar hep 3'tü) Stok özetinde "Az kalan" seçiliyken "Mağazanın az kalan eşiği" kutusundan değişiyor.
- Stok özetinden indirilen listede eşik ayrı bir sütunda yazıyor.
- Eşik kasaya gitmez: kasanın stok listesi kendi eşiğiyle süzmeye devam eder. Kafelerde değişiklik yok.

## 0.140.0 (23 Aralık 2026)

- Panelin dilini artık herkes kendisi seçiyor: Hesabım'daki "Dil" kartından Türkçe ya da English. Seçim yalnız sizin ekranınızı değiştirir; seçmeyen kimsede hiçbir şey değişmez.
- İngilizce seçince menü, arama, giriş sayfaları, Hesabım, Hatırlatıcılarım ve hata iletileri İngilizce; mağaza ekranları da kişinin diline bakıyor. Öteki ekranlar sırayla çevriliyor, çevrilmeyen yer Türkçe görünür.
- İngilizceye çevrilen ekranlarda sayılar İngilizce yazımıyla ("1,250.50") görünür. Sayı yazılan kutular şimdilik eskisi gibi; kendi ekranları çevrilince değişecek.
- Giriş sayfasına TR | EN düğmesi geldi. Düğme yalnız o cihazın giriş sayfasını değiştirir, sonraki kişinin ekranına geçmez; hesabınızda da kullanılsın mı diye bir kez sorulur.
- Yönetici başkasının dilini Kullanıcılar'dan, yeni yöneticininkini Yönetim konsolu'ndan seçebilir. Şube kurarken ilk personele de dil verilebilir.
- Panel hesabı kasadaki kişiye bağlıysa dili kasaya da gider (AsilPOS 0.94.0 ve sonrası). Kasada kendisi seçtiyse o geçer. Fişler ve müşteri ekranı şubenin dilinde kalır.

## 0.139.0 (23 Aralık 2026)

- Mağazada raf ve ürün etiketi basılıyor: Ürünler'de ürünleri seçip (seçmezseniz listedeki bütün ürünler) "Etiket bas"a dokunun, A4 etiket kâğıdına basılacak PDF iniyor. Etikette ürünün adı, rengi ve ebadı, satış fiyatı ve barkodu var; fiyat mağazanın para biriminde, metreyle ya da kiloyla satılanda birimi de yanında yazıyor.
- Üç etiket boyu var: sayfada 65, 21 ya da 14 etiket. Ürün başına kopyayı ve yarım kalan kâğıtta ilk boş etiketi seçiyorsunuz; kaç etiket ve kaç sayfa çıkacağı basmadan önce yazıyor.
- Tamamlanmış bir mal kabulden de etiket basılıyor, isterseniz her üründen kabul edilen adet kadar.
- Barkodu olmayan ürüne aynı pencereden mağaza içi kod veriliyor; kod mağazada tek, kasada ve telefonda okunuyor. Barkodu olan ürüne dokunulmuyor. Verilen kod, ürünün barkodu sonradan değişse de başka ürüne verilmiyor.
- Fiyatı 0 olan ürünün etiketi basılmıyor; pencere hangi ürünler olduğunu yazıyor.
- Uzun ürün adı etikete sığsın diye küçülüyor; yine sığmazsa ortasından kısalıyor, sonu ("Tek Kişilik", "Çift Kişilik" gibi) kalıyor. Pencere adı kısalan ürünleri ve tam sığdığı etiket boyunu yazıyor.
- Barkodu hatalı olan ya da seçilen etikete sığmayan ürünler pencerede nedeniyle yazıyor; bu ürünlerin etiketinde çizgi yerine kodun kendisi basılıyor.
- Şubenin özelliklerinde "Raf ve ürün etiketi" ile "Hediye fişi" artık bugün çalışanlar arasında.
- Mağazanın Yardım'ında etiket basmak anlatılıyor.
- Kafelerde değişiklik yok.

## 0.138.1 (23 Aralık 2026)

- Müdürün Hatırlatıcılarım, Siparişler ve Karaoke ekranındaki "Bu cihazda uyarılar" kartında kapattığı ses, seçtiği hoparlör ve öteki seçimler artık uyarılara işliyor. Müdür bu seçimleri bir kez yeniden yapmalı; sipariş zili müdürde kapalı başlar, aynı karttan açılır.

## 0.138.0 (22 Aralık 2026)

- Mağazada mal kabule "Dosyadan ekle" geldi: tedarikçinin çeki listesini Excel ya da CSV olarak yükleyin (barkod ya da stok kodu, adet). Satırlar okutulmuş gibi eklenir; önce önizleme görürsünüz, hiçbir şey yazılmadan sorunlar gösterilir.
- Dosyadaki adetler alınmış sayılır: aynı ürünleri yeniden okutmayın, okutulan üstüne eklenir. Dosya sayfası ve okutma ekranı bunu yazar; eksik geldiyse dosyayı geri alıp adedi düzelterek yeniden ekleyin.
- Katalogda olmayan barkod okutmadaki gibi eklenir ve ürününü bekler. Barkodu tanınmayan satır stok koduyla eşlenir. Bilinmeyen stok kodu, küsuratlı adet ve toplam satırı gibi barkod olmayan metin eklenmez, nedeniyle listelenir.
- Aynı dosyayı ikinci kez yüklerseniz uyarır ve adetleri iki kez eklemez; dosya başka bir mal kabule eklendiyse hangisi olduğunu söyler. Eklenen dosyayı mal kabul açıkken tek düğmeyle geri alabilirsiniz.
- Siz önizlerken aynı ürünler mal kabule başka yoldan girerse dosya eklenmez, yeniden önizletir. Tamamla penceresi açıkken dosya eklenir ya da geri alınırsa belge tamamlanmaz, değiştiğini söyler. Aynı dosyayı yeniden seçince hangi satırların hâlâ ürününü beklediğini görürsünüz.
- Excel'de birleştirilmiş adet hücresi artık her satırda yeniden sayılmaz: satır sorunlu görünür, hücreyi ayırıp adetleri yazmanızı ister. Açılış sayımında da böyle.
- Binlerce okutması olan sayım ve mal kabul daha hızlı açılıyor, okutma daha hızlı kaydediliyor.
- Mağazanın Yardım'ında çeki listesini dosyadan ekleme anlatılıyor.

## 0.137.0 (22 Aralık 2026)

- Mağazanın kendi Yardım'ı var, mağazanın dilinde (yurt dışı mağazasında İngilizce). Personel mağazanın gününü adım adım okuyor: kasada günü açmak, satış ve barkod okutmak, gelen malı almak, kırılan ürünü yazmak, kasada gün sonu. Sayım, mal kabul, stok çıkışı, depo transferi, Ürün bul, telefon kamerasıyla okutma ve bilinmeyen barkod soruları da orada; düğmeler ekrandaki adlarıyla yazıyor.
- Yönetici ve müdür ayrıca sayımı onaylamayı, açılış sayımını, ürün ve fiyat işlerini, mağazanın KDV'sini seçmeyi, dosyadan ürün yüklemeyi, stok özetini, depoları ve personelin isteklerini onaylamayı okuyor. Yönetici bunu şube seçicide mağaza seçiliyken görüyor. Bar ekranı, reçete, zayi gibi yalnız kafede olan işler mağazanın Yardım'ında çıkmıyor.
- İngilizce mağazada menü hâlâ Türkçe olduğu için Yardım menüdeki her adın İngilizce karşılığını da listeliyor.
- Şube özellikleri listesinde "Renk ve ebat" artık "sırada" değil, çalışan özellik olarak görünüyor.
- Kafelerin Yardım'ı değişmedi.
- Müdür hesabında Hatırlatıcılarım ve Siparişler ekranı açılırken görülen hata giderildi.

## 0.136.0 (22 Aralık 2026)

- Onaylar mağazada ve yurt dışı şubesinde açıldı, tutarlar şubenin kendi parasıyla yazıyor. Kasa düzeltmesi, silme, geç rapor, kasadan çıkan, kapalı gün ve zayi isteği artık orada da gönderilebiliyor; önceden "henüz gönderilemiyor" deniyordu.
- Personelin kasa düzeltmesi ve geç raporu M-Pesa tutarını da taşıyor: kartta görünüyor, onaylayınca rapora yazılıyor. Geç rapor formunda ve "Düzeltip onayla"da da M-Pesa alanı var.
- Teslim defteri de şubenin parasıyla. "Tümü" seçiliyken lira ile şilin toplanmıyor: her para biriminin kendi toplam kartı var. Kafelerin defteri aynı görünüyor.
- Mağaza seçiliyken Onaylar'da kafelerin reçete, fiyat ve karaoke bölümleri çizilmiyor; bekleyen istek yoksa sayfa bunu mağazanın dilinde söylüyor.
- Telefonda mağaza müdürünün alt menüsüne Kasa'nın yerine Onaylar geldi (Kasa menüde duruyor). Mağazanın sabah e-postası bekleyen kendi isteklerini de sayıyor.

## 0.134.0 (22 Aralık 2026)

- Kasa raporu'nda şubenin açılışından önceki günler artık "Rapor girilmedi" diye görünmüyor ve "Rapor girilen gün" sayısına katılmıyor. Kasası AsilPOS'a sonradan geçen mağazada günler geçiş gününden başlıyor. Personelin "Girilmemiş günler"i, Bugün, zil, sabah e-postası, ay bilgisi ve asistan da aynı güne bakıyor. Daha önce girilmiş raporlar ve gün sonu gelmiş günler listede kalıyor.
- Yurt dışındaki şubenin kasa raporunda "Yemek kartı" alanı yok; "Online" yalnız şubede online satış açıksa ve platform adı yazılmadan soruluyor. Kayıtlı raporda bu alanlarda tutar varsa alan görünmeye devam ediyor, düzeltirken tutar kaybolmuyor.
- Mağazanın Kasa raporu'nda kapalı gün metinleri artık "mağaza" diyor: "Mağaza kapalıydı", "Mağazanın kapalı olacağı günler".
- Kafelerin kasa raporu aynı.

## 0.133.0 (22 Aralık 2026)

- Mağazada Ürün bul'da ürünü artık adıyla ya da rengiyle de arayabiliyorsunuz: ilk 20 ürün fiyatı ve son bilinen stoğuyla geliyor, dokununca ürünün kartı açılıyor. Barkod okutma aynı; sayım sürerken stok yine gizli, alış maliyeti hiçbir rolde görünmüyor.
- Mağazanın ürün aramasında Türkçe harf yazmanız gerekmiyor: "cift kisilik" yazınca "Çift Kişilik" geliyor. Stok özeti ve sayım farkları listesinde de öyle.
- İngilizce kullanan mağazada İngilizce sözcükle de aranıyor: "duvet cover" nevresimleri, "blue mug" mavi kupaları buluyor. Ürün adları ve renkleri değişmedi.
- Ürünler'de kategorilerin yanındaki sayılar aramanıza uyuyor; ürünler ve kategoriler Türkçe alfabeye göre sıralanıyor. Aramada yazdığınız sözcük adında geçen ürün önce geliyor.
- Aramaya uyan bütün ürünlere toplu işlem yaparken, aradığınız sözcük yalnız başka bir sözcüğün içinde geçen ürünler önizlemede başta ve sayısıyla gösteriliyor.
- İngilizce ekranda "On sale / Not on sale" yerine "Active / Inactive" yazıyor (indirimli sanılıyordu). Stok kodunun sonundaki nokta ekranda görünmüyor; kodu noktasız yazınca da ürün bulunuyor.
- Tuzla ve Marina'da değişiklik yok.

## 0.132.0 (22 Aralık 2026)

- Mağazanın hesapları (müdür, personel, şubenin kendi hesabı) artık yalnız mağazayı görüyor: kafelerin adı, kayıtları, ürünleri ve tedarikçileri hiçbir ekranda, dosyada ya da bildirimde çıkmıyor. Kafelerin şubesi seçilmemiş personeli de mağazayı hiçbir yerde görmüyor.
- Kontrol listelerinde "Bütün şubeler" kafeler demek: mağaza ve yurt dışı şubesi kafelerin listesini devralmıyor, sabah e-postasında o listeler yüzünden eksik görünmüyor. Mağazanın listesini yazmak için Listeler'de şube olarak mağazayı seçin; hatırlatma e-postası yalnız mağazanın ekibine gidiyor.
- Mağazanın vardiya planında yalnız mağazanın hesapları öneriliyor ve yazılabiliyor. Planda zaten olan kişiler kalıyor, hesabı olmayan çalışan adıyla yazılıyor. Kafelerin planı değişmedi.
- Mağazanın kasa raporunda "Kasayı sayan" ve "Kime" listeleri yalnız mağazanın kişilerini gösteriyor. Mağazanın personeli bütün şubelerin yöneticisine verdiği parayı "Başka biri" ile adını yazarak girer; geç raporun "Teslim alan" listesine de "Başka biri" geldi. Kafelerin listesi değişmedi.

## 0.131.0 (22 Aralık 2026)

- Mağazada katalogda olmayan bir barkodu okuttuğunuzda okutma artık ürününü bekliyor. Ürünü sonradan eklediğinizde, barkodunu ürüne yazdığınızda ya da Excel ile yüklediğinizde okutma kendiliğinden o ürüne eşleşiyor; yeniden okutmanız gerekmiyor. Kaç okutmanın eşleştiği ürünün sayfasında ve yükleme sonucunda yazıyor.
- Bitirilmiş ama onaylanmamış sayımda eşleşen okutma olursa sayım yeniden kasaya gidiyor ve fark yeniden hesaplanıyor. Onaylanmış belge değişmiyor; barkodun hangi belgede kaldığı ve stoğa girmediği size söyleniyor.
- Barkodu yanlış ürüne yazdıysanız düzeltmeniz yeterli: belge hâlâ okutuluyorsa sonradan eşleşen okutmalar doğru ürüne geçiyor. Yüklemeyi geri alırsanız okutmalar yeniden beklemeye dönüyor.
- Tanıttığınız ürün adetle satılmıyorsa (metre, kilo) okutma eşleşmiyor; kaydettiğinizde bunu ve ne yapmanız gerektiğini görüyorsunuz.
- Belgedeki bilinmeyen barkodun yanında yönetici ve müdür için "Ürün ekle" düğmesi var: barkodu yazılmış yeni ürün formunu açıyor.

## 0.130.1 (22 Aralık 2026)

- İşletme geneli haftalık özet yalnız Türk lirası şubelerinin kontrol listelerini sayıyor; yurt dışı şubesinin listeleri kendi haftalık özetinde.
- Şubelerle sınırlı yönetici ana şubenin fiyatını, o fiyatı kullanan şubelerin hepsi onunsa Fiyatlar'dan değiştirebiliyor; önceden online kanal da onun olmadıkça yazamıyordu.
- Bir şubenin ayarını (kasa raporu alıcıları, komisyon, çalışma takvimi gibi) başka şube de kullanıyorsa, sınırlı yönetici ayarı yalnız o şube de onunsa değiştirebiliyor.
- Sınırlı yöneticinin hesabı silinince ya da giriş e-postası değişince, eski adresinin şubelerinden fazlasına yazılı bildirim kaydı kapanıyor ve bu size söyleniyor. Adresi böyle bir listedeyken hesabını kaydedince de uyarı çıkıyor.
- Sınırlı yöneticide açılmayan ekranlara giden düğme ve bağlantılar artık çizilmiyor; Tümü ve online kanal kendi şubesinin çalışma takvimini kullanıyor.
- Bütün şubeleri gören yöneticilerde, müdürlerde ve personelde değişiklik yok.

## 0.130.0 (22 Aralık 2026)

- Bir yönetici artık yalnız seçilen şubelerle sınırlanabiliyor. Yönetim konsolunda şubenin sayfasına "Şubenin yöneticileri" bölümü geldi: oradan eklenen yönetici baştan yalnız o şubeyi görüyor. Genel "Yönetici ekle" penceresi "Bütün şubeler" mi, "Seçili şubeler" mi diye soruyor; yöneticinin gördüğü şubeleri sonradan yalnız asıl yönetici değiştiriyor.
- Sınırlı yönetici kendi şubelerinde her şeyi yapıyor (kasa, personel ve hesaplar, raporlar, mağazada ürün yükleme, alış maliyeti, stok onayları, iç depolar); öbür şubelerin verisini, hesaplarını, bildirimlerini, e-postalarını ve fotoğraflarını görmüyor. Yedek, dönem kapanışı ve asistan gibi bütün işletmenin ekranları ona kapalı. Bütün şubelere uygulanan kayıtları (şubesi seçilmemiş kapalı gün, ortak kontrol listesi, gider kategorileri) yalnız bütün şubeleri gören yönetici değiştiriyor.
- Türk lirası şubelerinin hepsi tek tek seçilmiş bildirim adresi, sabah e-postasında artık yalnız o şubelerin kayıtlarını alıyor: yurt dışı şubesinin personel belgesi ve istekleri girmiyor. Şubesi seçilmemiş adreslerde değişiklik yok.
- Sınırlı yönetici sabah e-postasına başka bir adres de ekleyebiliyor: o adrese yalnız onun şubelerinin e-postası gidiyor, işletme geneli ödemeler ve sistem uyarıları gitmiyor.
- Asıl yöneticinin, müdürlerin, personelin ve sınırlanmamış yöneticilerin gördükleri ve yapabildikleri aynı.

## 0.129.0 (22 Aralık 2026)

- Mağazada Stok özeti'ne "Az kalan" süzgeci geldi: stokta 3 ya da daha az kalan ürünler tek listede. Yer seçiliyken o yerin miktarına bakıyor, Listeyi indir de aynı listeyi veriyor.
- Mağazanın ilk sayımı açılış sayımı olarak açılmadıysa artık uyarılıyorsunuz: onaylanınca açılış sayımı ve dosyadan yükleme kapanır. Uyarı sayım açarken, yönetici ve müdürde sayım sürerken ve onaylarken de çıkıyor; onaylanmamış tam sayım tek düğmeyle açılış sayımına çevrilebiliyor, okutulanlar kalıyor.
- Kasa deneme kipindeyken yapılan sayım artık açılış sayımının yerine geçmiyor: deneme bitince açılış sayımını açabiliyor, dosyadan yükleyebiliyorsunuz. Mağazada başka bir sayım uygulandıysa ikinci açılış sayımı onaylanmıyor, düz sayıma dönüyor ve yeniden onayınızı istiyor.
- Boş açılıp bırakılan ya da bütün okutmaları geri alınan stok çıkışı zilde ve Bugün'de "tamamlanmayı bekliyor" diye sayılmıyor.
- Yönetim konsolunda adı uzun olan şubenin kasası artık kendi şubesiyle eşleşiyor: sürümü, son görülmesi ve lisansı görünüyor, güncelleme konsoldan gönderilebiliyor. Önceden "Eşleşmemiş kasa" diye ayrı duruyordu.

## 0.128.0 (22 Aralık 2026)

- Yurt dışı mağazasının Satışlar sayfası artık satırların AsilPOS'tan geldiğini söylüyor ve ayı ürüne göre topluyor: rengi ya da bedeni farklı ürünler ayrı satırda, özellikleri ve stok koduyla görünüyor. Hangi ürün olduğu bilinmeyen eski birleşik satırlar "Bağsız satırlar" bölümünde duruyor, ay toplamı değişmiyor. Sayfa mağazanın dilinde. Geçiş günü girilmemişse elle satır yazmak yerine sayfanın ne zaman dolacağı ve nereye bakılacağı yazıyor; mağazaya yeni elle satır eklenemiyor, önceden yazılmış satır sayılmaya devam ediyor ve silinebiliyor. Geçiş günü ay ortasında girilirse o ayda elle yazılmış satırlarla kasanın geçişten sonraki günleri birlikte sayılıyor. Kasa raporlarından gelen kart komisyonu ve ay bilgisi geçiş günü girilmeden de görünüyor. Kafelerde ve Türkiye'deki mağazalarda hiçbir şey değişmedi.

## 0.127.0 (22 Aralık 2026)

- Mağazada telefon artık el terminali gibi kullanılıyor. Kamera açıkken okuttuğunuz ürünler adı ve adediyle hemen altında listeleniyor; adedi artı, eksi ya da sayı yazarak kamerayı kapatmadan değiştiriyor, yanlış okutmayı geri alıyorsunuz. Yalnız çerçevenin içindeki barkod okunuyor, yandaki raf etiketi sayılmıyor; okutmayı duraklatabilir, küçük etikette yakınlaştırabilirsiniz. Katalogda olmayan barkod başarı sesi yerine uyarı sesi veriyor ve ne yapacağınızı yazıyor. Ürün bul, bulduğu ürünün kartını kendiliğinden açıyor; Ürünler aramasında ve ürün formunda da kamerayla okutabiliyorsunuz (barkodu telefonla tanımlamak için). "Bu cihazda kamerayla okut" seçeneğiyle okutma ekranlarında kamera kendiliğinden açılıyor; kamera açıkken ekran kararmıyor. El terminali ve okuyucu eskisi gibi çalışıyor.
- Mağazada panelde açılan stok çıkışı da sayım ve mal kabul gibi kasaya bildiriliyor; belge bir depodaysa kasa deponun adını da alıyor. Kasa güncellenince sayıma ve stok çıkışına kasanın okuyucusuyla da ürün okutulabiliyor; güncellenene kadar kasada bir şey değişmez. Belge yine panelde tamamlanır.

## 0.126.0 (22 Aralık 2026)

- Mağazada iç depo açılabiliyor (Stok › Depolar): mal kabulde giriş yeri, stok çıkışında çıkış yeri, sayımda sayılan yer seçiliyor; sayım yalnız seçilen yeri sayıyor. Yeni Depo transferi belgesiyle ürün Mağaza ile depolar arasında barkod okutarak (telefon kamerasıyla da) taşınıyor; toplam stok değişmiyor. Stok özeti yere göre süzülüyor (indirilen liste de seçili yerin), Ürün bul ürünün yerlere dağılımını gösteriyor. Özellik şube ayarlarında "İç depolar" ile açılır ve kasanın güncel sürümünü ister.

## 0.125.0 (22 Aralık 2026)

- Her mağaza ve yurt dışı şubesi AsilPOS Uzaktan'a kendi anahtarıyla bağlanıyor. Anahtar henüz tanımlı değilse Yönetim konsolu ve kurulum penceresi "Uzaktan için şube anahtarı bekleniyor" diyor; kasa yine kurulur, satış ve gün sonu çalışır. Tuzla ve Marina'da hiçbir şey değişmedi.
- Mağaza ve yurt dışı şubesinde çalışanlara giden davet, parola, kurulum, vardiya, kontrol listesi ve gün sonu e-postalarında, ayrıca o şubenin yöneticiye giden gün sonu, kasa raporu, sabah ve haftalık özet e-postalarında L'Affogato adı ve logosu yok, yerinde "Asil yönetim paneli" yazıyor. Yeni açılan İngilizce şubenin hesabı yalnız şubenin adını taşıyor.

## 0.124.0 (22 Aralık 2026)

- Karaoke: rezervasyonsuz grup odadayken siteden aynı saate rezervasyon gelirse bildirim, zil ve rezervasyon satırı odanın ne zamana kadar dolu olduğunu söylüyor; süre uzatma ve elle rezervasyon kaldırma kayıtları işlem geçmişine misafirin adı yerine oturumla yazılıyor.

## 0.123.0 (22 Aralık 2026)

- Personelin isteği onaylanınca ya da reddedilince sonucu telefonuna bildirim olarak gidiyor; yöneticinin notu bildirimde yazmaz, panelde okunur.

## 0.122.1 (22 Aralık 2026)

- Mal girişi ve reçete formları sayfa ilk açıldığında tarayıcıda uyumsuzluk uyarısı vermiyor; satır kutularının etiket ve ipucu bağlantıları ilk açılışta da doğru.

## 0.122.0 (22 Aralık 2026)

- Genel bakış'taki içgörülerde maliyet oranı ya da marjı düşen ürün için "Asistanın önerisi" çıkıyor: "Kartı aç" ürünün önerilen fiyatıyla onay kartını açıyor, fiyat yalnız onaylayınca değişiyor. Günde en çok 3 öneri gelir; kapatılan, onaylanan ya da fiyatı değişen öneri 7 gün gelmez. Yalnız yöneticide.

## 0.121.0 (22 Aralık 2026)

- Mağaza › Stok özeti'nde "Listeyi indir": seçili süzgeç (tümü, tükenen, eksiye düşen) ve aramayla bütün liste tek tablo dosyası olarak iniyor; değer ve alış maliyeti yalnız yöneticinin dosyasında.

## 0.120.0 (22 Aralık 2026)

- Ödemeler'de görünen ödemeler tek dokunuşla ödeme listesine dönüyor: tedarikçi başına IBAN, banka ve tutarla tek metin kopyalanıyor ya da WhatsApp ile paylaşılıyor; IBAN'ı eksik tedarikçiler ayrıca gösteriliyor.

## 0.119.0 (22 Aralık 2026)

- Ayı kapatırken pencere o ayın eksik işlerini (sayım, satış raporu, açık günler, faturalar, harcamalar, su faturası) şube şube ve ilgili ekranın bağlantısıyla gösteriyor; şubesi seçilmemiş ya da işletme geneli faturalar ayrı satırda. Ay yine de kapatılabiliyor.

## 0.118.1 (22 Aralık 2026)

- Mağazada el terminaliyle ya da kamerayla okutulan barkod, ürün kataloğa aynı barkodun başka bir yazımıyla kayıtlıysa da bulunuyor (12 haneli UPC, baştaki 0'lı 13 hane, 14 haneli koli kodu, kısa 8 haneli UPC-E). Aynı barkodun iki yazımı iki farklı üründe varsa yanlış ürün seçilmiyor; yeni üründe böyle bir çakışma kaydedilmiyor.

## 0.118.0 (21 Aralık 2026)

- Mal girişinde yarım kalan satırlar artık kaybolmuyor: telefon kilitlenir ya da sayfa yenilenirse form açılınca "Geri yükle" çıkıyor (yalnız yazan kişiye, o şubede ve o gün). Tutarlar cihazda saklanmıyor; yanıtı gelmeyen bir kayıttan sonra aynı mal ikinci kez yazılmıyor. Dolu formdan çıkmak önce soruyor.

## 0.117.1 (21 Aralık 2026)

- Mağaza ürün dosyası içe aktarılırken (Madame Coco) neredeyse bütün ürünler kategorisine yerleşiyor: önceden kategorisiz kalan kase, supla, banyo seti, maşrapa ve şap taşı gibi ürünler artık kategorili; aynı kodu taşıyan karışık ürünler (kaseyle birlikte gelen tabak, fırın tepsisi ve sufle kabı gibi) adından ayrılıyor. Kategorisi belirsiz kalan çok az ürüne kategori ürünün sayfasından verilir.

## 0.117.0 (21 Aralık 2026)

- Asistan stok sayımı satırını ve ay bazlı bir ayarı da onay kartıyla hazırlayabiliyor; ayar değişikliği "bu aydan itibaren" ya da "yalnız bu ay" olur ve kart o ayın net kârına etkisini gösteriyor. Ücret ve ayar değişikliğinde kapsamı açıkça söylemezseniz ("bu aydan itibaren", "yalnız bu ay") asistan her zaman soruyor. Şube müdürü de asistanı kendi şubesinde vardiya, zayi / ikram ve sayım işleri için kullanabiliyor; müdürün kartlarında tutar görünmüyor.

## 0.116.0 (21 Aralık 2026)

- Ayarlar › İşlem geçmişi'nde artık son 60 kaydın ötesine bakılabiliyor: "Daha eski kayıtlar" seçilen tarih aralığındaki bütün kayıtları işlem türü, kişi ve aramayla getiriyor; ekrandaki liste CSV olarak indirilebiliyor. Kart eskisi gibi son 60 kayıtla açılıyor.

## 0.115.0 (21 Aralık 2026)

- Faturalar'da yeni "Belgesi yok" süzgeci: Paraşüt'e bağlı olmayan ve dosyası yüklenmemiş faturaları sayısıyla listeliyor; her satırdaki "Belge ekle" ile belge oradan yüklenebiliyor, yüklenen fatura listeden düşüyor. Ay sonunda muhasebeciye eksik belge kalmasın diye.

## 0.114.0 (21 Aralık 2026)

- Asistan personel işlerini de onay kartıyla hazırlayabiliyor: işe giriş, son çalıştığı ay ve ücret değişikliği (şu aydan itibaren ya da yalnız o ay; hangisi olduğunu söylemezseniz sorar, önceki aylar hiç değişmez). Reçete değişikliğini doğrudan yapmıyor, Onaylar'a öneri olarak bırakıyor. Ücret değişikliği, fatura ödendi ve tedarikçi ödemesi kartları onaylanırken tutarın bir kez daha yazılmasını istiyor. Kişinin ücreti yalnız kartta görünür.

## 0.113.1 (21 Aralık 2026)

- Paraşüt'ten gelen iadeler daha doğru ayrılıyor (yalnız Türkiye şubeleri): döviz iadesi kendi para birimiyle görünüyor, Türk lirasına çevrilmiyor; bir eksi fatura yalnız bir iadeyi kapatıyor; tedarikçiden gelen iade e-faturası ayrı uyarı olarak görünüyor; iadenin kimden geldiği sonradan değişirse eşitleme özeti bunu söylüyor; satış iadesi yanlışlıkla gider yazılmıyor. Var olan kayıtlar değişmedi.

## 0.113.0 (21 Aralık 2026)

- Başka para birimiyle çalışan şubede (ör. Kenya mağazası) haftalık özete girecek en küçük tutar artık Şubeler › şube › Haftalık özetin tabanı'ndan şubenin kendi parasıyla girilebiliyor; girilmezse bugünkü gibi kalır (100, stok farkında 500). Tuzla ve Marina'nın özeti değişmedi.

## 0.112.0 (21 Aralık 2026)

- Asistan birbirine bağlı birkaç küçük işi (ör. bir ürünün fiyatını değiştirip Tükendi'yi kaldırmak) tek bir plan kartında hazırlayabiliyor: kart her adımı ayrı ayrı gösteriyor, plan ya bütünüyle yapılıyor ya hiç, gerekirse tek dokunuşla geri alınıyor.

## 0.111.0 (20 Aralık 2026)

- Mağaza › Ürünler › İçe aktar artık Madame Coco'nun ürün dökümünü (barkod listesi) olduğu gibi tanıyor: barkod, stok kodu, renk, beden, satış ve liste fiyatı ile yeni ürünlerin kategorisi kendiliğinden okunuyor; aynı ürünün yinelenen satırları tek satıra iniyor. Ön izleme neyin nereden okunduğunu yazıyor, yükleme geri alınabiliyor.

## 0.110.2 (20 Aralık 2026)

- Paraşüt eşitlemesi artık kapalı ayın fatura kalemlerini ve alınan miktarını değiştirmiyor: fark onaya düşüyor, ay açılınca yazılıyor. Kapalı döneme düşüp karar bekleyen faturanın alımı hiçbir aya girmiyor; bekleyen fiyat önerisi sonuçlanınca (onay, ret ya da faturanın silinmesi) kapalı ayın alınan miktarı tamamlanıyor.

## 0.110.1 (20 Aralık 2026)

- Yurt dışı şubede ve mağazada ekranlar yüklenirken artık kafenin açıklaması ve sekmeleri bir an görünmüyor. Şubede kullanılmayan ekranın kartı şubenin dilinde yazıyor. Toplu şube ataması başka para birimli şubeyi önermiyor. AsilPOS kartı ve bildirimi, küsuratlı tutar yüzünden alınamayan gün sonunu adıyla söylüyor.

## 0.110.0 (20 Aralık 2026)

- Asistana eklenen fiş, yurt dışı şubede o şubenin para birimiyle okunuyor; yurt dışı şubenin kasadan çıkan ve harcama kartına artık fiş fotoğrafı eklenebiliyor.

## 0.109.2 (20 Aralık 2026)

- Başka para birimli şubenin sabah özetinde üç düzeltme: o şubenin kendi belge ya da kontrol uyarısı artık "Türk lirası özetine adres yok" uyarısı doğurmuyor. O şubenin e-postası gidemezse işletmeye giden e-posta aynı kalemi ertesi gün yinelemiyor. Hiçbir e-postaya girmeyen eski ödeme kalemi artık Günlük işler'de ve önizlemede yazıyor.

## 0.109.1 (20 Aralık 2026)

- Banka POS Z raporunun fotoğrafında günün KDV'si yalnız "ÖZET" bölümünde "TOPLAM KDV" olarak basılıysa artık okunur; altındaki kümülatif KDV günün KDV'si sanılmaz.

## 0.109.0 (20 Aralık 2026)

- Sesli asistan artık mağazanın kaçak raporunu da söylüyor: en çok eksik ve fazla çıkan ürünler adetle, kaçağın tutarı yöneticiye şubenin para biriminde.

## 0.108.1 (20 Aralık 2026)

- Sayfa geçişlerinde arka planda yapılan ön hazırlık artık şube listesini veritabanından okumuyor; bağlantı zaman aşımı yüzünden şube seçiminin seyrek de olsa "Tümü"ye düşmesi ve tutarların "—" görünmesi azalır.

## 0.108.0 (20 Aralık 2026)

- Ödemeler'de bir hatırlatıcının muhtasar mı, kira stopajı mı, ikisi de değil mi olduğu artık hatırlatıcı penceresinde seçilebiliyor; seçilmeyenler eskisi gibi başlığından tanınıyor, nakit planı ve vergi takvimi değişmiyor.

## 0.107.0 (20 Aralık 2026)

- Satışlar'da kasanın mağaza kataloğundan gelen ürünler artık "Mağaza ürünü" olarak ayrı görünüyor ve eşleşmeyen ürün sayısına girmiyor; ay toplamı ve kâr değişmedi.

## 0.106.0 (20 Aralık 2026)

- Mağaza stok çıkışında artık ayrı bir "Numune" nedeni var; "Mağaza kullanımı" ondan ayrı görünür ve aylık muhasebe dosyasında da ayrı yazılır (Numune, kasa güncellendiğinde seçilebilir).

## 0.105.18 (20 Aralık 2026)

- Mal girişinde, seçilen gün o malzemenin faturası stoğa zaten girdiyse satırın altında "iki kez sayılır" uyarısı çıkar (kaydı engellemez); asistanın mal girişi kartında da aynı uyarı var.

## 0.105.17 (20 Aralık 2026)

- Kalıcı silinen şubenin fotoğrafları artık sahipsiz kalmıyor, bir hafta sonra kendiliğinden siliniyor; Silinenler'deki şubenin bekleyen personel istekleri Onaylar'da, zilde, sabah e-postasında ve telefon bildiriminde görünmüyor ve onaylanamıyor, şube geri alınınca yeniden çıkıyor.

## 0.105.16 (20 Aralık 2026)

- Asistan "Tümü" seçiliyken kasa bağlantısının durumunu her şube için ayrı anlatıyor; yabancı para birimli şubenin kasası bu özete karışmıyor.

## 0.105.15 (20 Aralık 2026)

- Asistanın vardiya kartı yabancı para birimli şubede part-time ücret farkını artık Türk lirasıyla göstermiyor; bu şubede part-time ücretinin hesaplanmadığını söyleyen bir not çıkıyor.

## 0.105.14 (20 Aralık 2026)

- Dışa aktarılan Excel dosyasında "Aylık Alımlar" sayfasının kafe dışı satırları (ör. karaoke), dosya Excel'de yeniden hesaplanınca artık 0'a düşmüyor, faturalardaki tutarı gösteriyor.

## 0.105.13 (20 Aralık 2026)

- Panel asistanındaki "Panel asistanı / Sesli asistan" sekmeleri artık öbür seçicilerle aynı görünüyor: gri şerit üstünde seçili sekme beyaz.

## 0.105.12 (20 Aralık 2026)

- Panelde kart, bölüm ve pencerelerin köşeleri tek ölçüye getirildi; giriş ekranlarının yüklenirken görünen yer tutucusu kartla aynı köşeyi aldı.

## 0.105.11 (19 Aralık 2026)

- Kasa gün görünümündeki AsilPOS gün sonu ayrıntısında ve gün sonu e-postasında aynı gün iptal edilen açık hesap tahsilatları, AsilPOS bunu bildirdiğinde, ödeme iptallerinden ayrı yazılır: "Tahsilat iptalleri" satırı (sayı ve toplam), tek tek tutar ve neden; Ayrıntı özetinde "N tahsilat iptali". Ödeme iptallerinin sayısı ve toplamı yalnız ödemeleri sayar. Bunu bildirmeyen kasada görünüm aynı; rakamlar ve hesaplar değişmez.

## 0.105.10 (18 Aralık 2026)

- Mağaza ekranlarında (sayım, mal kabul, stok çıkışı, stok özeti, ürün bul, Ürünler ve içe aktarma) kutuların köşeleri kartlarla aynı; ürün listesinde satırın vurgusu çizgiye kadar düz. Reçete kartı yüklenirken görünen iskeletin özet kutusu da kartlarla aynı köşede. Yazılar, rakamlar ve yerleşim aynı.

## 0.105.9 (18 Aralık 2026)

- Sayfa yüklenirken görünen kart iskeletleri (Genel bakış, Onaylar, Siparişler, yönetim konsolu ve öteki sayfalar) kartlarla aynı köşede. Yazılar, rakamlar ve yerleşim aynı.

## 0.105.8 (18 Aralık 2026)

- Genel bakış, Bugün, Onaylar, Komisyonlar, Kontrol listeleri, Giderler, Aylık harcamalar, Personel, Vardiya, Tutarlılık, Satışlar, Analiz, Karaoke ve Yardım sayfalarında köşeler kartlarla aynı: kartlar, listeler, bilgi kutuları, açılır bölümler ve özet kutuları. "Daha fazla" düğmeleri, kontrol listesinde madde türü seçimi ve yapıldı işareti, belge yükleme alanı ve küçük ikon düğmeleri tam yuvarlak; Bugün'deki şube satırları köşesiz. Yazılar, rakamlar ve yerleşim aynı.

## 0.105.7 (18 Aralık 2026)

- Panelin ortak parçalarında köşeler kartlarla aynı: sihirbazların Özet kutusu, telefondaki süzgeç seçenek listeleri, rakam dökümlerinin bölümleri, reçete farkı tabloları, AsilPOS kontrol listesi, şirket tipi seçenekleri, fotoğraf penceresi, belge tarayıcının bölmeleri, e-fatura kalemindeki öneri kutusu, köşedeki hatırlatma kartı ve karaoke süresi doldu şeridi. Arama paleti pencerelerle aynı yuvarlaklıkta; paletin kategori çipleri ve temizle düğmesi, bildirim menüsünün alt düğmeleri, parola alanındaki göster/gizle düğmesi, karaoke şeridinin düğmeleri ve konsolun sol üstteki adı (klavyeyle gelince) tam yuvarlak. Yazılar, rakamlar ve yerleşim aynı.

## 0.105.6 (18 Aralık 2026)

- Ayarlar (Asistan görüşmeleri dahil), Paraşüt, Hesabım, Kullanıcılar ve Şubeler (şube sayfası dahil) ekranlarında, Yönetim konsolunda (Genel durum, Şubeler ve kasalar, Yöneticiler, Lisans ve güncelleme, şube işlemleri) ve konsolun sihirbazlarında (şube açma, hızlı ekleme, kasayı taşıma ve güncelleme, AsilPOS'a geçiş, şube kapatma, yönetici ekleme) kutuların, listelerin, seçim kartlarının, alan gruplarının ve açılır kutuların köşeleri panelin kartlarıyla aynı yuvarlaklıkta. Paraşüt'ün Bağlantı kartında "Nasıl alınır?" açılırı ve bağlı şubenin durum kutusu artık yanlarındaki kutularla aynı köşede. Kullanıcılar'da giriş bilgilerini ya da bağlantıyı gösteren penceredeki kopyalama düğmelerinin üzerine gelince çıkan zemini ve konsolda klavyeyle gelinen "İçeriğe geç" bağlantısı tam yuvarlak. Yazılar, rakamlar ve yerleşim aynı; giriş ekranları değişmedi.

## 0.105.5 (18 Aralık 2026)

- Ürünler (ürün sayfası, Fiyatlar, Site menüsü, yeni ürün ve siteye bağlama pencereleri), Tedarikçiler (tedarikçi sayfası ile ödeme, borç, ödeme talebi, faturaya bağlama ve tedarikçi kartı pencereleri), Faturalar (fatura ve belge pencereleri), Hammaddeler, Reçete defteri, Sayım (Eldeki stok ve Mal girişi dahil), Zayi & ikram ve Siparişler ekranlarında kutuların, listelerin, alan kutularının, açılır kutuların, sipariş ve masa çağrısı kartlarının köşeleri panelin kartlarıyla aynı yuvarlaklıkta. Ürünler'in telefondaki süzgeç sayfasının kapat düğmesi, reçetedeki "Malzeme ekle" düğmesi, Sayım'da telefondaki grup süzgeci ile "Sıradaki" düğmesi, toplu fiyat önizlemesindeki yeni fiyat düğmesi ve sipariş satırındaki reçete bağlantısı öbür düğmeler gibi tam yuvarlak. Yazılar, rakamlar ve işleyiş aynı.

## 0.105.4 (18 Aralık 2026)

- Asistana geçen ayın fişiyle kasadan çıkan eklettiğinizde (örneğin 2 Ocak'ta 31 Aralık tarihli fiş) onay kartı artık giderin hangi aya yazılacağını doğru söylüyor: kasa satırı bugünün kasasına, Aylık harcamalar'daki gider fişin gününe yazılır (fiş en çok 3 gün önceyse) ve kart bunu "Giderin günü" satırıyla, "Aralık 2026 gideri" etkisiyle ve "Gider geçmiş aya (Aralık 2026) yazılır: o ayın kârı değişir." uyarısıyla gösterir. Kayıtların yazıldığı günler değişmedi; önceden yalnız kart yanlış ayı yazıyordu.

## 0.105.3 (18 Aralık 2026)

- Ödemeler'de ve Nakit planı'nda kartların, özet karolarının, listelerin, Son ödenenler gibi açılır kutuların, ödeme ekleme penceresindeki seçim karolarının ve masaüstündeki açılır menünün köşeleri panelin kartlarıyla aynı yuvarlaklıkta; alt sayfaların geri ve kapat düğmeleri, süzgeç düğmesi, telefondaki kart listesinin düzenle / sil düğmeleri ve masaüstünde ödeme kartlarının (Genel bakış'takiler dahil) Ödedim ve "…" düğmeleri yuvarlak. Panel asistanında ve sesli asistanda soru kutuları, yazı alanı, onay ve belge kartları kartlarla aynı yuvarlaklıkta; düğmeler (Kopyala ve Yeniden sor dahil), sekmeler, tutar alanı ve kategori seçimi yuvarlak; sohbet geçmişinin satırları köşesiz, listenin çizgileriyle aynı hizada. Masaüstünde belge kartının iki düğmesi artık alt alta ve yazıları tek satırda; bunun dışında yazılar, rakamlar ve yerleşim değişmedi.

## 0.105.2 (18 Aralık 2026)

- Uyarı ve bilgi kutularının, açma-kapama satırlarının, kartların içindeki gri kutuların ve sayfanın altında beliren kaydetme çubuğunun köşeleri panelin kartlarıyla aynı yuvarlaklıkta; açma-kapama satırlarının yanındaki kutular da öyle (Kasa ayarlarında başka şubenin alıcılarını kullanan şubenin alıcı kutusu, Paraşüt kartları ve "Bu cihazda uyarılar" kartı). Telefonda Gelir-gider'deki ay şeridi biraz genişledi ve gri kutunun kenarına yaklaştı, her ayın dokunma alanı da genişledi; ay özetindeki ciro düğmesine klavyeyle gelindiğinde çıkan çerçeve artık üstündeki "Ciro (KDV hariç)" yazısının üstünden geçmiyor. Yazılar ve rakamlar değişmedi.

## 0.105.1 (18 Aralık 2026)

- Kasa ve Gelir-gider sayfalarında ve Onaylar'daki kasa raporu kartında (fotoğraflar ve düzeltme formu) iç kutuların (liste, özet, fotoğraf ve katlanır bölüm kutuları, telefondaki Gönder çubuğu) köşeleri panelin kartlarıyla aynı yuvarlaklıkta; yazılar, rakamlar ve yerleşim değişmedi.

## 0.105.0 (18 Aralık 2026)

- Sabit gider penceresinde kalemin Genel bakış'taki "Para nereye gitti?" grubunu (Kira, Personel, Reklam, Diğer) artık siz seçiyorsunuz; seçmediğinizde pencere kalemin adından bir öneri getirir. Pencereden kaydettiğiniz kalemin grubu, önerilen de olsa saklanır ve kalemin adı değişse de değişmez; pencerede hiç kaydetmediğiniz kalemler eskisi gibi adından bulunur. Kira stopajını ayrıca sabit gider olarak giriyorsanız o kalemi "Kira stopajı kalemi" diye işaretleyebilirsiniz: anahtar Kira bölümünde resmi kirası yazılmamış kalemde ve kira stopajı sayılan her kalemde görünür, kapattığınızda yerinde kalır ve kalem kira stopajı sayılmaz. "Stopaj iki kez sayılabilir" uyarısı bu işarete bakar. Bugünkü gruplar, uyarılar ve rakamlar değişmedi; Genel bakış'ta grupların açıklaması artık grubun nereden seçildiğini de söylüyor.

## 0.104.0 (18 Aralık 2026)

- Hammadde kategorilerini ve sayım gruplarını artık siz düzenliyorsunuz (Ayarlar › Hammadde kategorileri ve Sayım grupları): ekleyebilir, adını ve sırasını değiştirebilir, kullanmadığınızı pasif yapabilirsiniz. Hammadde formunda yazdığınız yeni kategori de bu listeye girer. Adı değişen kategorinin malzemeleri ve eski sayımları yerinde kalır; bugünkü liste ve rakamlar değişmedi.

## 0.103.0 (17 Aralık 2026)

- Asistan emin olamadığında seçenekleri düğme olarak gösteriyor (hangi şube, aynı adlı iki kayıttan hangisi, bu haftanın mı gelecek haftanın mı günü, her ay mı yalnız bu ay mı); onayladığınız işten sonra kaydı yeniden okuyup beklenenden farklıysa kartta farkı söylüyor ve Geri al'ı öne çıkarıyor.

## 0.102.0 (17 Aralık 2026)

- Fatura kategorilerini artık siz düzenliyorsunuz (Ayarlar › Fatura kategorileri): yeni kategori ekleyebilir, adını ve sırasını değiştirebilir, kullanmadığınızı pasif yapabilirsiniz. Adı değişen kategorinin eski faturaları raporlarda aynı satırda kalır; bugünkü liste ve rakamlar değişmedi.

## 0.101.3 (17 Aralık 2026)

- Kapalı ayda bekleyen Paraşüt değişikliği yenilenirken, başı silinmiş eski notun kesik parçası artık kalmıyor; kendi yazdıklarınız korunuyor.

## 0.101.2 (17 Aralık 2026)

- İki boylu bir üründe tek boyun adı değişince o boy artık Tuzla ve Marina kasalarının menüsünden düşmüyor; şubesi, KDV oranı ve görseli korunuyor.

## 0.101.1 (17 Aralık 2026)

- Vergi takviminde KDV-2 satırı artık yalnız tevkifatlı alışı ya da yurt dışına ödenen hizmeti olan ayda çıkıyor; öbür satırlar ve tutarlar aynı.

## 0.101.0 (17 Aralık 2026)

- Asıl yönetici parolasını unutursa e-posta olmadan da girebiliyor: konsol › Yöneticiler › Parola kurtarma kodları'nda tek kullanımlık kodlar oluşturulur ve yazdırılıp saklanır; giriş sayfasındaki "Parolamı unuttum" bu kodlardan biriyle yeni parola koydurur. İki adımlı doğrulama açıksa yine istenir.
- Konsolda parola artık doğrudan değiştirilebiliyor. Yöneticiler sayfası e-posta gönderiminin açık olup olmadığını ve kapalıysa açma adımlarını gösteriyor.

## 0.100.0 (17 Aralık 2026)

- Silinenler'deki şube artık kalıcı silinebiliyor (konsol › Şubeler › Silinenler › Kalıcı sil, yalnız asıl yönetici). Önce neyin silineceği tablo tablo gösterilir; şubenin adı yazılınca bütün kayıtları tek seferde silinir ve geri alınamaz. Faturası, kasasından ödenmiş tedarikçi kaydı, şubeler arası transferi, müdür hesabı ya da sürekli stok defteri olan şube silinmez; ekran ne yapılacağını yazar. Öbür şubelerin kayıtları değişmez.

## 0.99.0 (17 Aralık 2026)

- Kaydı olan şube artık silinebiliyor (konsol › Şubeler, yalnız asıl yönetici). Önce şube kapatılır, kayıtları dosyaya indirilir, adı yazılınca Silinenler'e taşınır: hiçbir listede, seçicide ve kasada görünmez, tutarları "Tümü"den düşer. İstenince geri alınır. Faturası ya da kapanmış ayda kaydı olan şube taşınmaz; ekran nedenini ve yolunu yazar.

## 0.98.0 (17 Aralık 2026)

- Kenya mağazasında Kaçak raporu açıldı: onaylanan sayımların kasanın beklenen stoğuyla farkını ürün ürün, adet ve alış maliyetiyle, şubenin kendi parasıyla gösterir. Onayda sıfırlanan, hiç sayılmamış ürünler de kayıp yazılır. Açılış sayımı ve deneme sayımı rapora girmez. Kafelerin raporu değişmedi.

## 0.97.0 (17 Aralık 2026)

- Kenya mağazasının Genel bakış ve Gelir-gider ekranları artık brüt kârı ve brüt marjı gösteriyor: katalogdaki alış fiyatı × satılan adetle, şubenin kendi parasıyla. Alış fiyatı bilinmeyen satış ayrı yazılıyor, brüt kâra karışmıyor. Türk lirası şubelerinde hiçbir şey değişmedi.

## 0.96.3 (17 Aralık 2026)

- Yeni açılan bir şubenin ülkesi ve para birimi değiştirilirken aynı anda ilk para kaydı girilirse artık yalnız biri kabul ediliyor; şube karışık para birimiyle kalamıyor. Günlük kullanımda hiçbir şey değişmedi.

## 0.96.2 (17 Aralık 2026)

- Küçük düzeltmeler: mağazanın ürün formunda boş KDV seçeneği telefonda kutuya sığıyor, şube seçici başka sekmede şube değişince kendiliğinden yenileniyor, ödemelerin Ödendi ve Geri al düğmeleri ile karaoke seansları başka para birimli şubede kapalı. Tuzla ve Marina'da hesaplar ve tutarlar aynı.

## 0.96.1 (17 Aralık 2026)

- Küçük düzeltmeler: yurt dışı şubenin çalışanına SGK belgesi eklenemiyor, ürün içe aktarmasının geri alınması Türk lirası şubesinde yalnız o şubenin kullandığı alanlara dokunuyor, vergi kodu ve KDV oranı birlikte gelen dosyada vergi kodu geçerli oluyor, sayım onayında kasanın reddettiği satır ayrı sayılıyor. Kafe şubelerinde hiçbir şey değişmedi.

## 0.96.0 (17 Aralık 2026)

- Kenya şubesinin Şube ayarları sayfasından muhasebeci için aylık çalışma kitabı indirilebiliyor: gün gün satış, vergi koduna göre matrah ve vergi, ödeme türleri, önceki gün iadeleri ve stok çıkışları, şubenin kendi parasıyla. Türk lirası şubelerinin muhasebe paketi değişmedi.

## 0.95.3 (17 Aralık 2026)

- Kenya şubesinde asistanın kasadan çıkan ve harcama kartları ile dışa aktarım dosyası artık şubenin para biriminde; Türk lirası gösterilmiyor. Türk lirası şubelerinde hiçbir şey değişmedi.

## 0.95.2 (17 Aralık 2026)

- Başka para birimiyle çalışan şubeye bağlı adresler sabah özetini, yöneticiler de o şubenin haftalık özetini artık şubenin kendi parasıyla, ayrı bir e-posta olarak alıyor; Türk lirası şubelerinin e-postaları değişmedi.

## 0.95.1 (17 Aralık 2026)

- Kenya şubesinde panel asistanı ve Claude bağlantısı artık ay özetini, gelir-gideri, kasa raporlarını, günlük satışları, zayiyi ve hatırlatıcıları şubenin kendi para biriminde veriyor; Türk lirası şubelerinde hiçbir şey değişmedi.

## 0.95.0 (17 Aralık 2026)

- Mağaza kasasında panelden gelen ürünlerin günlük satışları artık mağazanın kendi ürün kataloğundaki ürüne bağlanıyor; kafe şubelerinde hiçbir şey değişmedi.

## 0.94.8 (17 Aralık 2026)

- Mağaza kasasının Kasa raporundaki "Önceki gün iadeleri" kartı artık iadenin Gelir-gider'de yalnız cirosu kasadan gelen ayda düşüldüğünü söylüyor; ay cirosu elle yazıldıysa düşülmediğini de belirtiyor. Kafe şubelerinde hiçbir şey değişmedi.

## 0.94.7 (17 Aralık 2026)

- Kenya mağazasında Kasa raporundaki "AsilPOS'tan doldur" mobil parayı (M-Pesa) da dolduruyor; fotoğraf okuması (Z, yazarkasa, fiş) ve sesli asistan şubenin para birimini kullanıyor. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.94.6 (17 Aralık 2026)

- Kenya şubesinin Satışlar sayfası artık ayın kart komisyonunu şubenin parasıyla gösteriyor: kasa raporlarındaki kart tutarı × Şubeler'deki banka POS oranı. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.94.5 (17 Aralık 2026)

- Mağaza kasasında önceki günlerin fişinden yapılan iadeler artık Gelir-gider'de, Genel bakış'ta ve Vergi'de, iadenin yapıldığı ayda cirodan ve KDV'den düşülüyor; satış cirosu aynı kalıyor, iadeli ayda net ciro ayrı satırda görünüyor. Kafe şubelerinde hiçbir şey değişmedi.

## 0.94.4 (17 Aralık 2026)

- Kenya şubesinin gün ayrıntısında ve gün sonu e-postasında aynı orandaki KDV satırları vergi koduyla ayrılıyor ("KDV C %0" gibi); Şube ayarları'nda fatura ve muhasebe bağlantısının bağlı olmadığını, isteğe bağlı olduğunu söyleyen bir bilgi kartı var. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.94.3 (17 Aralık 2026)

- Kasası kurulmuş ama henüz gün göndermemiş şubenin iş türü (kafe ya da mağaza) artık değiştirilemiyor; önce kasa serbest bırakılıyor. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.94.2 (17 Aralık 2026)

- Kenya mağazasının Şube ayarları › Özellikler kartında ve yeni şube sihirbazında kasada bugün çalışan özellikler (barkodla satış, stok, mal kabul, sayım, iade, M-Pesa, başka POS'tan kart) artık "Bugün çalışıyor" rozetiyle görünüyor; iade yalnız iade olarak anlatılıyor, M-Pesa'nın işlem kodunun kasada elle yazıldığı söyleniyor. Renk ve ebat ile mağaza kredisi sırada. Kafe şubelerinde hiçbir şey değişmedi.

## 0.94.1 (17 Aralık 2026)

- Panelde bir süre bekledikten sonra açılan sayfaların veritabanına bağlanırken takılmasına karşı düzeltme yapıldı: şube seçimi bu yüzden "Tümü"ye düşmemeli, tutarlar "—" görünmemeli.

## 0.94.0 (17 Aralık 2026)

- Eldeki stok: açılış sayımı kesinleştikten sonra o aya eklenip sayılan kalemler artık deftere geçirilebiliyor. Yönetici
  bildirimdeki "Açılışa ekle"ye basınca bu kalemler açılışa eklenir; açılıştaki eski kalemler değişmez, açılış değeri yalnız
  eklenen kalemlerin değeri kadar artar. Eklenen kalemin dönemin ilk gününden beri satışı, faturası, mal girişi ve zayisi kendiliğinden
  düşer. Sayılmamış (boş) kalem alınmaz, sayılınca eklenebilir; o ay "Listede olmayanlar"da sayılmış bir kalem, iki kez
  sayılmasın diye eklenmez. Ekleme geri alınamaz ve işlem geçmişine yazılır. Stok sayımı'nda bu aya kalem ekleyen yönetici ne
  yapması gerektiğini söyleyen bir uyarı görür.

## 0.93.1 (16 Aralık 2026)

- Panelin bir sayfası açılırken veritabanı bağlantısı geç kurulunca şube seçimi kendiliğinden "Tümü"ye düşüyor, para tutarları "—" görünüyordu; şube listesi artık kısa bir beklemeden sonra bir kez daha okunuyor, seçtiğiniz şube ve parası yerinde kalıyor.

## 0.93.0 (16 Aralık 2026)

- Kenya mağazasının gün sonu artık panele kabul ediliyor; kasa raporu, gün sonu e-postası ve satışlar şubenin kendi parasıyla yazılıyor, M-Pesa payı kasa raporuna kendiliğinden geçiyor. Bu şubede banka gün sonu fişi ve yazarkasa olmadığı için onlar eksik sayılmıyor, gün sonu fotoğrafı istenmiyor; Satışlar'da kasadan gelen ay satırları değiştirilemiyor. Kenya mağazası seçiliyken Kasa raporu artık şube sormadan o mağazanın kasasıyla açılıyor. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.92.3 (16 Aralık 2026)

- Türk lirası dışında bir para birimiyle çalışan şubede (bugün Kenya) para kapıları sıkılaştı: bu şube ürün kartından ya da Yeni ürün penceresinden bir ürünün menüsüne eklenemiyor (ürünün Türk lirası fiyatı o şubenin kasasına kendi fiyatı diye gidiyordu) ve bu pencereler o şubeyi artık önermiyor; o şubeye şube fiyatı yazılmıyor, fiyat sabitlenmiyor. Bu şubenin sabit giderini durdurmak ya da silmek ve yatırımını silmek yalnız aynı para birimiyle çalışan bir şube seçiliyken oluyor; o şube seçiliyken de Türkiye şubelerinin ve işletme genelinin kaydı buradan değiştirilmiyor. Geri alınan harcama başka para birimli şubenin kasa satırına bağlanmıyor. Açılış öncesi kayıtlar toplu atamada o şubeye atanmıyor. Tutarlı ödeme hatırlatıcısı ya da süresi dolmamış (24 saat) içe aktarma taslağı olan şubenin ülkesi ve para birimi değişmiyor. Kenya'nın Sabit giderler özetinde boş "Personel giderleri" parçası artık çizilmiyor. Türkiye şubelerinin kayıtlarında ve hesaplarında hiçbir şey değişmedi.

## 0.92.2 (16 Aralık 2026)

- Yeni şube sihirbazının "Ülke ve dil" adımındaki açıklama düzeltildi: kasadan çıkan fiş şubenin dilinde basılır, kasa ekranının dili cihazda ayrıca seçilir.

## 0.92.1 (16 Aralık 2026)

- Panel asistanı yeniden yanıt veriyor. Araç listesi büyüdükçe soru gönderilince "istek reddedildi" hatası çıkıyordu;
  asistanın isteği küçültüldü, aynı hata yine gelirse soru kendiliğinden bir kez daha gönderilir.

## 0.92.0 (15 Aralık 2026)

- Kenya şubesinde Genel bakış ve Gelir-gider artık KDV hariç ciroyu ve kayıtlı giderlerle kârı gösteriyor: günün KDV'si kasanın KDV dökümünden, dökümü olmayan günde Kenya'nın standart oranıyla (%16) ayrılır; kâr, KDV hariç cirodan şubenin sabit giderleri ve aylık harcamaları düşülerek bulunur. Mal stoğunun değişimi ve bordro bu kâra dahil değil (maaşlar Aylık harcamalar'a yazıldıysa girer); ay sonu tahmini, kâr hedefi, başabaş ve brüt kâr o şubede hâlâ görünmez. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.91.0 (15 Aralık 2026)

- Kenya şubesinde Sabit giderler, Aylık harcamalar ve Kayıp önleme, Kenya kafesinde Zayi & ikram da açıldı: tutarlar o şubenin kendi kaydına Kenya şiliniyle, kuruşsuz yazılır ve öyle görünür. Maaşlar, kira stopajı, faturadaki KDV, başabaş, işletme geneli giderler, faturalar ve zayi ile ikramın malzeme maliyeti o şubede görünmez; yerlerinde neyin neden gösterilmediğini söyleyen bir not var. Şube karşılaştırma, İşçilik / ciro ve Kaçak raporu Kenya şubesinde henüz kapalı. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.90.0 (15 Aralık 2026)

- Kenya şubesinde Genel bakış, Satışlar ve Gelir-gider açıldı: tutarlar Kenya şiliniyle, kuruşsuz. Türkiye'ye özgü kartlar (net satış, kâr, ay sonu tahmini, ödemeler, nakit planı, vergi ve bordro) ve ürün eşleştirme o şubede görünmez; yerlerinde KDV hariç rakamların henüz hesaplanmadığını söyleyen bir not var. Kenya şubesinin Gelir-gider tablosu salt okunurdur; Kenya mağazasının telefondaki alt çubuğunda Genel bakış da görünür. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.89.0 (15 Aralık 2026)

- Yeni şube sihirbazında Kenya seçilebiliyor: Kenya şubesi Kenya şiliniyle açılır; Kasa raporu, Bugün, zil ve gün sonu e-postası şilinle çalışır, henüz hazır olmayan ekranlar o şubede kapalı kalır. Kenya kafesinin kasasına lira fiyatı gitmez: kasada yalnız o şubeye kendi fiyatı verilmiş ürünler görünür. Var olan şubenin ülkesi, kasası kuruluyken ya da kaydı varken değiştirilemez. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.88.0 (15 Aralık 2026)

- Kenya mağazasının kasa raporunda mobil para (M-Pesa) ayrı satır: rapor girilirken M-Pesa ile alınan tutar ayrıca yazılır, raporda ve e-postada Diğer'den ayrı görünür. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.87.0 (15 Aralık 2026)

- Kenya şubesi seçiliyken zildeki kasa satırları, asistanın Bugün özeti, bekleyen işleri ve gün sonu, sesli asistanın okuduğu tutarlar ve gün sonu e-postaları şubenin para biriminde (Kenya şilini, kuruşsuz) yazılıyor. O şubede açılmayan ekranlara (ödemeler, faturalar, Onaylar gibi) giden zil satırları ve maliyet uyarıları orada gösterilmiyor. Türkiye şubelerinde ve Tümü'de hiçbir şey değişmedi.

## 0.86.0 (15 Aralık 2026)

- Kenya'daki kafe şubesinde Bugün ekranı açılıyor; şubenin içgörüleri ve şubelerin günü kartı Kenya şiliniyle yazılıyor. İşletme genelindeki ödemeler, faturalar ve fiyat satırları orada gösterilmiyor. Türkiye şubelerinde ve Tümü'de hiçbir şey değişmedi.

## 0.85.0 (15 Aralık 2026)

- Kenya şubesinde Kasa raporu ve kasa raporu e-postası şubenin para biriminde (Kenya şilini, kuruşsuz) yazılır; bu şubede düzeltme, silme ve kafe kapalıydı bildirimi şimdilik gönderilmez, yönetici raporu Kasa raporundan düzeltir ve kapalı günü kendisi işaretler. Kenya mağazasında kasa raporu hatırlatması yeniden geliyor, tutarlar şilinle. Türkiye şubelerinde hiçbir şey değişmedi.

## 0.84.1 (15 Aralık 2026)

- Türkiye ve Kenya mağazaları birbirinden ayrıldı. Türkiye'deki mağazanın ürün formunda, ürün listesinde, toplu işlemde ve ürün dosyasında artık Kenya vergi dairesinin (KRA) alanları ve sınıflandırma kodu yok; dosyadaki vergi sütunu "KDV oranı" diye yazıyor, tablonun yüzde biçimli hücreleri ve "20,00" gibi yazımlar da oran olarak okunuyor; ürün geçmişi bu değişikliği "KDV oranı" diye yazıyor; mal kabulde belge numarası örneği Türkiye'ye göre geliyor. Kenya'daki mağazada Paraşüt, SGK işe giriş belgesi, Türk bankası örneği ve kasa raporu hatırlatması çıkmıyor; personelin Yardım sayfası yalnız şubesinde açık ekranları anlatıyor. Kayıtlı bilgiler silinmedi; kafelerde hiçbir şey değişmedi.
- Şubeler listesinde çok özelliği kapalı şubenin "Kullanılmıyor" etiketi artık ekrandan taşmıyor, sığmazsa alt satıra geçiyor.

## 0.84.0 (15 Aralık 2026)

- Mağazada sayım, mal kabul, stok çıkışı ve Ürün bul ekranlarında okutma kutusunun yanına kamera düğmesi geldi: okuyucusu olmayan telefonda barkod telefonun kamerasıyla okutuluyor. Okunan kod okuyucuyla okutulmuş gibi sayılıyor, pencere açık kalıyor; aynı ürün kamerada durdukça bir kez sayılıyor, çekip yeniden gösterince yeniden sayılıyor. Kafelerde hiçbir şey değişmedi.

## 0.83.0 (15 Aralık 2026)

- Mağazada sayım onayında yönetici artık eksiğin, fazlanın ve net farkın bugünkü alış maliyetiyle değerini, her satırda farkın tutarını ve sıfırlanacak ürünlerin değerini mağazanın para birimiyle görüyor; alış maliyeti girilmemiş ürünler sayıyla belirtiliyor. Mağaza müdürü ve personel tutar görmüyor.

## 0.82.1 (15 Aralık 2026)

- İngilizce kullanılan mağazanın Stok özeti sayfasında sayı bir olduğunda yazılar artık doğru tekil biçimde çıkıyor ("1 products" yerine "1 product").

## 0.82.0 (15 Aralık 2026)

- Mağaza şubesi artık KDV oranını kendisi seçebiliyor: Ürünler ekranının başında (ve Şube ayarları'nda) ülkenin güncel oranlarından biri seçiliyor, kendi oranı seçilmemiş ürünler kasaya bu oranla gidiyor; bir ürüne ayrı oran ürünün formundan verilebiliyor. Türkiye'deki mağaza oran seçmeden kendi oranı olmayan ürünler kasaya gönderilmiyor ve ekran bunu kaç ürün olduğuyla söylüyor; kafelerde hiçbir şey değişmedi.

## 0.81.0 (14 Aralık 2026)

- Ödemeler'de yeni hatırlatıcı eklerken çıkan yıllık vergi kartları artık Ayarlar'da seçtiğiniz şirket tipine göre geliyor: şahıs şirketinde kurumlar vergisi yerine gelir vergisinin iki taksidi görünüyor; limited ve anonim şirkette ya da tip seçilmemişse kartlar eskisi gibi.
- Şirket kartıyla ödenip kategorisi seçilmediği için aylık harcamalara yazılamayan harcamalar artık Aylık harcamalar sayfasında tutarıyla uyarı olarak görünüyor; her satırdan o günün kasa sayfası açılabiliyor.
- Kasa, vardiya ve stok sayfalarındaki şube sorusunda şubesi seçilmemiş personel artık mağazayı görmüyor; stok sayfalarında mağaza kimseye listelenmiyor (bu sayfalar mağazada kullanılmıyor) ve sayfanın açılabildiği tek bir kafe varsa soru sorulmadan o kafeyle açılıyor.
- Mağazada onay bekleyen sayımlar ve tamamlanmayı bekleyen stok çıkışları artık yöneticinin ve mağaza müdürünün bildirim zilinde görünüyor, telefonlarına da bildirim olarak geliyor.
- Mağaza şubesinin ürün kataloğu artık kasaya menüyle iniyor: yeni ürünler, fiyat ve kategori değişiklikleri kasaya kendiliğinden gidiyor, arşivlenen ürün kasada satıştan kalkıyor. Bu şimdilik Kenya'daki mağazada geçerli; Türkiye'deki mağazanın ürünleri, katalogda KDV oranı olmadığı için kasaya gönderilmiyor.
- Mağazada yönetici ve müdür, Stok altındaki yeni Stok özeti ekranında kasanın bildirdiği stoğu görebiliyor: kalan, tükenen ve eksiye düşen ürünler, son sayım ve açılış sayımı yapıldı mı; stoğun alış maliyetiyle değeri yalnız yöneticiye görünüyor.

## 0.80.0 (14 Aralık 2026)

- Yönetim konsoluna beş yeni sihirbaz geldi: kasayı yeni bilgisayara taşıma, yönetici ekleme, şubeyi kapatma, kasaları güncelleme ve şubeyi AsilPOS'a geçirme; her biri adım adım ve güvenli sırayla ilerler.

## 0.79.0 (14 Aralık 2026)

- Mağazada kimin neyi görüp neyi yapabildiği netleşti: şubesi seçilmemiş personel mağaza ekranlarını açamaz ve mağaza ya da yurt dışı şubesinin hesabı şubesiz bırakılamaz; mağazanın Bugün ekranında kafe kartı yerine süren sayımı, taslak mal kabulü ve onay bekleyen işleri sayıyla gösteren "Bugün mağazada" kartı var (yabancı para birimli mağazada Bugün tutarsız açılır); telefonun alt menüsü mağazada Sayım'la başlar.

## 0.78.0 (14 Aralık 2026)

- Vergi sade bir ekranla geri geldi (yalnız yönetici, Kâr & ödemeler altında): geçen ayın KDV'si, yılın kâr vergisi, geçici vergi, maaş vergileri ve SGK, önümüzdeki 60 günün vergi takvimi tahmin olarak görünür; kâr vergisi için Ayarlar'da şirket tipini (şahıs, limited, anonim) seçersiniz. Rakamlar tahmindir, kesin tutar ve beyan muhasebecinizdedir; takvimdeki ödemeyi Ödemeler'e hatırlatıcı olarak ekleyebilirsiniz.

## 0.77.0 (14 Aralık 2026)

- Mağaza kasasının önceki günlerin fişinden yaptığı iadeler Kasa raporunda ayrı görünür ve nakit iade beklenen nakitten düşülür: iade belgeleri, ödeme türü ve KDV dökümü, net ciro (satış − iade) ayrı satırda; satış rakamları değişmez, Satışlar'da ayın iadesi ayrı satırda yazar. Asistan gün sonunda iadeyi söyler, muhasebe paketinde iadeler ayrı sekmededir; kasanın iade bilgisi okunamazsa otomatik rapor ve gün sonu e-postası bunu açıkça yazar.

## 0.76.0 (14 Aralık 2026)

- Mağazanın açılış sayımı kâğıtta ya da el okuyucusuyla yapıldıysa sayım bir Excel ya da CSV dosyasından yüklenebilir: açılış sayımı sürerken yalnız yönetici ve müdür sayım ekranındaki "Dosyadan sayım yükle" bağlantısını görür. Yüklemeden önce hangi satırın yazılacağı ve hangisinin neden yazılamayacağı (örneğin katalogda olmayan barkod) gösterilir; sorunlu satırlar yalnız açıkça seçilirse atlanır. Satırlar dosyada yazan sayım zamanıyla kaydedilir, aynı dosya iki kez yüklense de bir kez sayılır, yüklenen dosya sayım sürerken geri alınabilir. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.75.0 (14 Aralık 2026)

- Mağazanın ürünleri Excel ya da CSV dosyasıyla toplu eklenip güncellenebilir: Ürünler ekranındaki İçe aktar'dan bugünkü katalog Excel olarak indirilir, düzenlenip geri yüklenir. Yüklemeden önce hangi ürünün ekleneceği, neyin değişeceği ve hangi satırın neden uygulanamayacağı gösterilir; hatalı satırlar ayrı bir dosya olarak indirilip düzeltilebilir. Aynı dosya yeniden yüklenirse yalnız değişenler yazılır, boş hücre değeri değiştirmez. Son içe aktarma 7 gün içinde geri alınabilir. Alış maliyetini yalnız yönetici içe aktarır. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.74.0 (14 Aralık 2026)

- Mağazanın ürünleri Ürünler ekranından yönetilir: ad, SKU ya da barkodla aranır (okuyucuyla da), durum ve kategoriye göre süzülür, yeni ürün eklenir, düzenlenir ve onayla arşive kaldırılır; ürünün çeşitleri ve değişiklik geçmişi görünür. Barkodun son hanesi tutmazsa uyarı çıkar, kayıt yine yapılır. Alış maliyetini yalnız yönetici görür. Birden çok ürünün ya da bir kategorinin fiyatı, indirimi, vergi kodu ve sınıflandırma kodu topluca değiştirilir: önce neyin değişeceği gösterilir, sonra tek seferde uygulanır; o arada başkasının değiştirdiği ürün atlanır. Ürün bul ekranında personel barkodu okutup fiyatı, çeşitleri ve kasanın bildirdiği son stoğu görür; maliyet görünmez, düzenleme yapılamaz, kör sayım sürerken stok sayısı yalnız yetkiliye görünür. Telefonda alt menüde personele Sayım ve Ürün bul var. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.73.0 (14 Aralık 2026)

- Mağazada gelen ürün ve stok çıkışı telefonla ya da el terminaliyle okutularak kaydedilir. Mal kabulde kaynak (ithalat, tedarikçi ya da düzeltme), belge numarası ve tedarikçi yazılır; aynı belge numarasıyla açılmış başka bir mal kabul varsa uyarılır. Katalogda olmayan barkod ya da arşivdeki ürün okutulunca Tamamla neden durduğunu söyler. Stok çıkışında neden seçilir (kayıp ve diğer için not zorunlu); çıkışı personel açıp okutur, yetkili tamamlar ("Onay bekliyor"). Tamamlanan mal kabul ve çıkış kasaya gider; kasa uygulamadan önce yetkili geri çekebilir, iptal de edilebilir. Mağazanın menüsünde Stok grubunda Sayım, Mal kabul ve Stok çıkışı var; Zayi mağazada kapalı. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.72.0 (14 Aralık 2026)

- Mağaza sayımı bitirilir, fark listesi incelenir ve yetkili onayıyla kasaya gönderilir. Bitir'e basınca okutan telefonlar kişi ve cihaz adıyla görünür; hâlâ okutan ya da telefonunda gönderilmemiş okutma kalan biri varsa uyarılır (engellenmez). Sayan kişi bitirince "Sayım bitti, yetkili onaylayacak" görür, sayıları görmez. Müdür farkı süzerek ve arayarak inceler (fark olan, sayılmayan, iki kez sayılmış olabilir, bilinmeyen barkod, kasada yok), sayılmayan ürünler için Değiştirme ya da Sıfırla'yı seçmeden onaylayamaz. Onaylı sayım kasa uygulamadan önce geri çekilebilir; sayım iptal edilebilir ya da yeniden açılabilir. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.71.0 (14 Aralık 2026)

- Mağaza şubesinde stok sayımı telefonla barkod okutarak yapılır: Stok › Sayım'dan tam ya da bölüm sayımı açılır, okutulan ürün hemen listede görünür, yanlış okutma geri alınır ya da adedi elle düzeltilir. İnternet kesilse de okutmalar telefonda bekler ve bağlantı gelince gönderilir, hiçbiri kaybolmaz. Sayan kişi beklenen miktarı görmez. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.70.4 (14 Aralık 2026)

- Bugün görünen bir değişiklik yok. Kenya şubesi açılabildiğinde o şubenin kasa satışları Türkiye'nin ürünlerine, reçetelerine ve maliyetine bağlanmayacak: kasada aynı adla satılan bir ürün (ör. "Espresso") Tuzla'nın ürünü sayılmayacak, stoktan bir şey düşmeyecek, o şubenin satırını elle bir ürüne bağlamak istendiğinde neden yapılamadığı yazacak. Tuzla, Marina ve "Tümü"de hiçbir şey değişmedi.

## 0.70.3 (14 Aralık 2026)

- Bugün görünen bir değişiklik yok. Kenya şubesi açılabildiğinde sabah ve haftalık özet, asistan, Claude bağlantısı, dışa aktarım ve muhasebe paketi farklı para birimlerini toplamayacak; "Tümü" yalnız Türk lirasıyla çalışan şubeleri gösterecek. O şubenin özetleri ve dosyaları kendi para biriminde verilene dek kapalı olacak: asistan ve Claude "bu şube başka para birimiyle çalışıyor" diyecek, hiçbir tutar yazmayacak. O şubeye bağlı bildirim adresine sabah özeti gitmeyecek, ama adres sessizce düşmeyecek: Son gönderimler'de ve adresin satırında nedeniyle görünecek. Tuzla, Marina ve "Tümü"de hiçbir şey değişmedi.

## 0.70.2 (14 Aralık 2026)

- Yönetim konsolunun oturumu 12 saat sonra tarayıcıdan da silinir; konsol girişi tarayıcıda artık 30 gün durmaz. Asil yönetim panelinin kendi oturumu değişmedi.

## 0.70.1 (11 Aralık 2026)

- Yönetim konsolunun sayfaları açılırken sunucu, oturumu boşuna ikinci kez okumuyor ve hata kaydına gereksiz satır düşmüyor.

## 0.70.0 (10 Aralık 2026)

- Yönetim konsolu daha sıkı korunuyor: oturum 12 saat sonra kendiliğinden kapanır ve konsol sayfaları giriş yapmadan hiç açılmaz. Asıl yöneticinin hesabı art arda hatalı girişle kilitlenirse kilit her seferinde uzar (15 dakika, 1 saat, 6 saat) ve hesabın adresine saatte en çok bir e-posta gider. Kasa güncellemesi, sürüm sabitleme, bir yöneticinin kilidini açma ve oturumlarını kapatma artık kendi parolanızı ister.
- İki adımlı doğrulama konsolun Yöneticiler sayfasından açılıp kapatılabilir, kurtarma kodları oradan yenilenir; Genel durum'daki "iki adımlı kapalı" uyarısı doğrudan bu karta götürür. İki adımlı yine isteğe bağlı. Kapatmak artık parolanın yanında uygulamadaki kodu ya da bir kurtarma kodunu da ister (Hesabım'da da).

## 0.69.1 (10 Aralık 2026)

- Genel bakış daha hızlı açılıyor: sunucunun sayfayı hazırlama süresi denemede yarıya indi (yaklaşık 1 saniyeden yarım saniyeye), Faturalar da biraz hızlandı. Ekranda görünen hiçbir sayı ve metin değişmedi; oturumu kapatılan ya da pasifleşen kişi yine hemen dışarıda kalır.

## 0.69.0 (10 Aralık 2026)

- Yönetim konsolu yenilendi: girişte kasaların, şubelerin ve yönetici hesaplarının durumunu ve eksikleri tek bakışta gösteren Genel durum sayfası, her eksiğin yanında düzeltileceği yere götüren düğme, solda yeni menü ve telefonda alt sekmeler. Şube listesi artık "Şubeler ve kasalar" bölümünde; açık ve koyu görünüm konsolun kendi düğmesinden seçilir. İşlemler, yetkiler ve kayıtlar değişmedi.

## 0.68.2 (9 Aralık 2026)

- Sabit giderler'de kira stopajı artık kira kaleminin altında yazıyor ("+ stopaj 20.000 ₺") ve bölüm kartlarıyla listenin toplamına giriyor. Önce sayfanın başındaki aylık toplam stopajı sayıyor, kartlar ve liste saymıyordu; Tuzla'da başlık 325.669 ₺, liste 305.669 ₺ görünüyordu. Şimdi üçü de aynı. Gelir-gider ve kâr hesabı değişmedi.

## 0.68.1 (9 Aralık 2026)

- Bugün görünen bir değişiklik yok: panel, tutarları her şubenin kendi para biriminde gösterebilmek için gereken altyapıyı aldı (Kenya şubesinde tutarlar "5.260 KES" diye yazılacak; para birimi bilinmeyen yerde tutar yerine "—" çıkacak, yanlışlıkla "₺" yazılmayacak). Ekranlar bu altyapıya sonraki sürümlerde tek tek geçecek. Tuzla, Marina ve "Tümü"de hiçbir şey değişmedi.

## 0.68.0 (9 Aralık 2026)

- Bugün görünen bir değişiklik yok. Kenya şubesi açılabildiğinde, o şube başka para birimiyle (Kenya şilini) çalıştığı için "Tümü" görünümünün toplamlarına, Gelir-gider'e, Bugün'e, şube karşılaştırmasına, kıyasa, nakit planına, zile, işçilik ve kayıp önleme raporlarına, sayıma ve personel avanslarına girmeyecek; şilin tutarı lira diye toplanmayacak. Şube seçicide ayrı bir grupta "Nairobi · KES" diye duracak; seçildiğinde yalnız kendi verisini gösterecek, işletme geneli kayıtlar ve "Firma geneline geç" o şubede olmayacak. Denetim kaydı, bildirim günlüğü, personel belgeleri ve vardiya "Tümü"de o şubeyi göstermeye devam edecek. Tuzla, Marina ve "Tümü"de hiçbir şey değişmedi.

## 0.67.2 (9 Aralık 2026)

- Bugün görünen bir değişiklik yok. Kenya şubesi açılabildiğinde, panelin o şubenin para biriminde henüz gösteremediği ekranlar (tutar gösteren ya da yazan her ekran; ayrıca Faturalar, Tedarikçiler ve Ödemeler) o şube seçiliyken kapalı gelecek: menüde görünmeyecek, adresiyle açılırsa "Bu ekran bu şubenin para biriminde henüz gösterilmiyor" diyecek ve Türkiye şubelerine geçiş düğmeleri verecek; o şubeye tutar da yazılamayacak (başka şube seçiliyken de) ve o şube faturaların şubesi olarak seçilemeyecek. Vardiya, kontrol listeleri, personel belgeleri, kullanıcılar ve şube ayarları gibi tutarsız ekranlar açık kalacak. Tuzla, Marina ve "Tümü" görünümünde hiçbir şey değişmedi.

## 0.67.1 (9 Aralık 2026)

- Başka para birimiyle çalışan bir şubenin kasası gün sonunu gönderdiğinde panel o günü, o para birimini göstermeye hazır olana dek almıyor; gün kaybolmuyor, kasada bekliyor ve panel hazır olunca kendiliğinden gidiyor. Kasa yanlış para birimiyle gönderirse gün yazılmıyor, Ayarlar'daki kasa kartında nedeni görünüyor. M-Pesa gibi mobil para ödemeleri gün sonunda kendi türüyle saklanıyor. Para kaydı olan şubenin ülkesi ve para birimi artık değiştirilemiyor. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.67.0 (9 Aralık 2026)

- Mağaza şubesi seçiliyken panel yalnız o şubenin işine yarayan ekranları gösteriyor: hammadde, reçete, stok sayımı, karaoke, sipariş, komisyon gibi kafe ekranları yok, Şube ayarları'nda da ilgisiz kartlar gizli. Yurt dışındaki şube (Kenya şubesi açılabildiğinde) Paraşüt, maaş ve SGK, nakit planı, WhatsApp kasa metni ve yemek kartı olmadan açılacak; banka POS kartında Türkiye'nin yazarkasaları seçilmeyecek. "Bu şubede kullanılmıyor" ekranındaki şube düğmeleri yalnız o ekranın gerçekten açık olduğu şubelere götürüyor. Mağaza şubesi Paraşüt, komisyon, eski kasa ve çalışma takvimi ayarlarında artık kendiliğinden Tuzla'nınkini almıyor, kendi ayarıyla başlıyor (istenirse "Tuzla ile aynı" seçilebilir). Tuzla, Marina ve "Tümü" görünümünde hiçbir şey değişmedi.

## 0.66.0 (8 Aralık 2026)

- Yönetim konsolunda yeni şube artık adım adım bir sihirbazla açılıyor: önce şubenin tipi (kafe ya da ev ve yaşam mağazası; market ve giyim yakında), sonra ülke ve dil (bugün Türkiye; para birimi ülkeden gelir), şubenin adı ve fiş başlığı, o tipe özel özellikler, sahiplik (kendi şubemiz ya da franchise), kasa ve ilk personel; son adımda her şey bir kez daha gösteriliyor. Eski kısa form "Hızlı ekle" adıyla aynı sayfada duruyor ve Türkiye'deki kafe şubesini eskisi gibi açıyor. Mağaza şubesinin özellikleri hem sihirbazda hem Şube ayarları'nda konu başlıklarına ayrıldı (satış ve ödeme, stok, iade ve müşteri, kampanya, sipariş ve teslimat); bugün çalışanlar ayrıca işaretli. Şube işlemleri sayfasında şubenin ülkesi, para birimi, iş türü, dili ve sahipliği, franchise şubede sahibin adı ve e-postası görünüyor. Mağaza şubesinin kasası kurulurken bu bilgileri alıyor. Kenya sihirbazda "Yakında" diye görünüyor ama seçilemiyor: Kenya şubesi, panel iki para birimini (TL ve Kenya şilini) ayrı göstermeye hazır olunca sonraki bir sürümde açılacak. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.65.0 (8 Aralık 2026)

- Asil yönetim panelinde açıklamalar kısaldı: sayfa başlıklarının altındaki yazılar, "Nasıl çalışır?" notları, kart açıklamaları ve bilgi ipuçları sadeleşti; yinelenen ve iç işleyişi anlatan cümleler çıktı. Eski kasa programından kalan yönergeler (eski kasadan Z almak, fiyatı eski kasada elle değiştirmek gibi) AsilPOS'a geçmiş şubelerde artık görünmüyor; geçmiş ayların eski kasa kayıtları olduğu gibi duruyor. Genel bakış'ta ayın işleri kartı sadeleşti (her iş tek satır, sıradaki iş turuncu çerçeveli) ve rakamların altına indi. Ay sonu tahmini yeni görünümde: koyu panelde tahmini kâr ya da zarar, temkinli – iyimser aralığı bir şeritte; yanında bugüne kadar net, başabaşa kalan ve günde en az gereken ciro. Panele dokununca bütün döküm ve notlar bir pencerede açılıyor; zarar uyarısı kartta kalıyor. Bu kartlarda yeni, çift tonlu ikonlar var. Bilgisayarda arama ve profil menüsü sol alttan sağ üste taşındı (telefonda yerleri aynı). Hesaplar ve rakamlar değişmedi.

## 0.64.0 (8 Aralık 2026)

- Asil yönetim panelinin grafikleri ve profil kartı AsilPOS'un görünümüne kavuştu. Grafiklerde ızgara AsilPOS'un noktalı deseninde, çizgilerin altı yumuşakça soluyor, yıllık grafikte cironun son ayı bir noktayla belli, günlük ciro çubuklarının tepeleri yuvarlak ve turuncusu yukarı doğru koyulaşıyor, kategori çubukları soluk bir rayın üstünde duruyor; grafiklerin üstüne gelince çıkan kutular hepsinde aynı. Maliyet göstergesinin boş kısmı artık görünüyor. Genel bakış'taki koyu "Net satış" kartında AsilPOS'un nokta deseni ve turuncu ışığı var. Hesabım'daki profil kartı AsilPOS'un koyu panelinde: noktalarla çizilmiş büyük "A", baş harfli avatar ve rol. Sol menüdeki profil düğmesinde de aynı avatar var; eski hareketli metal avatar kaldırıldı, panel telefonda daha hafif çalışıyor. Ekranlardaki bilgiler değişmedi.

## 0.63.0 (7 Aralık 2026)

- Asil yönetim paneli telefonun ana ekranına eklenince uygulama gibi çalışıyor: iPhone ve iPad'de açılırken beyaz ekran yerine AsilPOS simgesi görünüyor, sayfa kenarlarda esnemiyor, sayfanın en üstündeyken aşağı çekip bırakınca bilgiler yenileniyor (yazdıklarınız kaybolmadan). Uygulama ana ekrandan ikinci kez açılınca yeni pencere açılmıyor, açık olan öne geliyor. Hesabım'daki yeni "Telefona uygulama olarak ekle" kartı Chrome'da tek dokunuşla yüklüyor, iPhone'da Safari'den nasıl ekleneceğini adım adım gösteriyor (yalnız yöneticide). Adım adım ilerleyen pencerelerde ("Kullanıcı ekle", "Yeni ürün", "Yeni tedarikçi") adımlar yumuşakça geçiyor. Pencerelerin arkasındaki karartma AsilPOS'un koyu rengine uyduruldu.

## 0.62.0 (7 Aralık 2026)

- Asil yönetim panelinin görünümü yenilendi ve renkleri AsilPOS'unkilerle aynı oldu: kırık beyaz sayfa üstünde ince çizgili beyaz kartlar, kartların içinde soluk gri alanlar, sayfadan ayrık duran beyaz bir sol menü (seçili sayfa koyu hapla gösteriliyor), yuvarlak (hap biçimli) düğmeler, arama ve giriş alanları, rozetler ve sekmeler. Tek vurgu rengi AsilPOS turuncusu ve az yerde kullanılıyor: ana düğme koyu, simgesi turuncu halkada; seçili menü simgesi, Genel bakış'taki koyu "Net satış" kartının simgesi, grafiklerde ciro, gösterge, seçili kutular ve odak çizgisi turuncu. Durum renkleri (yeşil, kehribar, kırmızı, camgöbeği) AsilPOS'taki gibi, yumuşak zeminli haplarda. Koyu tema da AsilPOS'un gece renklerinde. Masaüstünde kartlar arasındaki boşluklar eşitlendi, tablo satırları aynı yükseklikte, arama kutusu, süzgeçler ve ay seçici aynı boyda. Telefonda küçük kalan düğmeler parmakla rahat basılacak boya getirildi. Genel bakış ve Gelir-gider'deki ay sonu notlarında verisi eksik iki şube artık ikisi de ayrı ayrı görünüyor (biri iki kez görünüyordu). Her ekranda öne çıkan tek ana düğme var: Hatırlatıcılarım, Ödemeler, Komisyonlar, Paraşüt, Hesap ve tedarikçi sayfasında yan yana duran ikinci koyu düğmeler sadeleşti; Zayi'de seçili gün koyu hapla gösteriliyor. Ekranların içeriği ve işleyişi değişmedi.
- Telefonda Asil yönetim paneli daha rahat kullanılıyor. Alttaki menüde seçili sayfa koyu bir hapla belli oluyor; açık olan sayfanın düğmesine yeniden dokununca sayfa en başa kayıyor. "Kullanıcı ekle", "Yeni ürün" ve "Yeni tedarikçi" pencereleri artık adım adım ilerliyor: üstte adımlar, yanda (telefonda altta, açılır) girilenlerin özeti ve kaç zorunlu alanın dolduğu. Enter bir sonraki adıma geçiyor; eksik bir alan varsa pencere o alanın adımını açıyor. Telefonda tablolar ekrana sığıyor (Raporlar, İşçilik, Gelir-gider'in şube dağılımı, Kullanıcılar'daki roller), sekmeler sığmayınca alt satıra iniyor. Ayrıca Faturalar'daki "şubesi seçilmemiş" kutusu ilk üç tedarikçiyi gösteriyor, gerisi "Tümünü göster" ile açılıyor. Tedarikçi ve Hammaddeler listelerindeki satırlar sadeleşti, Zayi'deki gün seçimi daha az yer kaplıyor. Fiyat kutularındaki ₺ işareti büyüdü. Kayıp önleme raporunda tek başına kalan nokta kaldırıldı.
- Asil yönetim panelinde artık AsilPOS'un logosu var: sol menüde, telefonun üst çubuğunda, giriş ekranında ve yardımdaki cevap balonlarında noktalı "A" işareti. Panel telefonun ana ekranına eklenince ve tarayıcı sekmesinde de AsilPOS simgesi görünüyor. Müşterilerin açtığı QR menü kafenin kendi logosunda kaldı.

## 0.61.0 (7 Aralık 2026)

- Kasalara giden ürün fotoğrafı: laffogato.net'teki ürünlerin fotoğrafları kendiliğinden Asil yönetim panelinden kasalara da gider (menüyü panelden alan kasada da ürün kartında fotoğraf görünür). Ürün sayfasındaki "Menüde" kartında "Kasadaki görsel" bölümünden ürüne laffogato.net'teki başka bir görselin adresi verilebilir ya da verilen kaldırılabilir; siteden gelen fotoğraf elle verilenin üstüne yazılmaz.

## 0.60.2 (7 Aralık 2026)

- Asil yönetim panelinde iki düzeltme. Kapalı aydaki bir faturanın e-faturaya bağlanması hâlâ beklerken notu artık "bekleyen değişiklik yazıldı" demiyor (notun başını elle silmiş olsanız da); bağ kurulunca söylüyor. Site menüsünde büyük boy yerine bağlanmış orta boy ürünün bağlantısı kaldırılınca orta boyun şube fiyatı, sitedeki büyük boy fiyatından alınıyor (önceden yanlışlıkla sitedeki orta boy fiyatı alınıyordu); Tuzla ve Marina aynı davranıyor.

## 0.60.1 (7 Aralık 2026)

- Asil yönetim panelinde, kasada şirket kartıyla ödenen harcamalar artık Kasa gün görünümünde ve gün sonu e-postasında ayrı bir "Şirket kartı" bölümünde görünüyor: toplamı (kasadan nakit düşmez) ve satır satır durumu. Kategorisi olmadığı için Aylık harcamalar'a yazılamayan harcama sessizce kaybolmuyor, "yazılamadı" diye görünüyor. Kapatılmış (pasif) bir kategoriyle gelen harcama yine yazılıyor ama "Pasif kategori" diye işaretleniyor. Aynı gün, aynı tutar ve kategoride elle de girilmiş bir harcama varsa ikisi de "Çift olabilir" diye işaretleniyor; hiçbiri silinmiyor. Tuzla ve Marina'da aynı çalışıyor.

## 0.60.0 (7 Aralık 2026)

- AsilPOS Uzaktan'dan Tuzla'nın fiyatı da ileri bir tarihe (ör. yarın sabah 05:00) yazılabiliyor; bekleyen bir fiyat Uzaktan'dan iptal edilebiliyor. Tuzla'nın bekleyen fiyatı Marina'yı da etkileyecekse iptali yalnız sahip yapar.

## 0.59.0 (7 Aralık 2026)

- Kasada şirket kartıyla ödenen harcamalar artık Asil yönetim paneline geliyor: Aylık harcamalar'a, kasada seçilen kategoriyle, ödemesi "Kart" ve notu "Şirket kartı · AsilPOS" olarak yazılıyor. Bu harcamalar kasadan çıkmadığı için Kasadan çıkanlar'a girmiyor, Kasa raporunun nakdini ve kasa farkını değiştirmiyor. Tutarı ve günü kasadan gelir; kategori, açıklama ve not panelde düzeltilebilir.

## 0.58.5 (7 Aralık 2026)

- Asil yönetim panelinde tevkifatlı bir e-faturaya bağlanan elle girilmiş faturanın boş KDV'si, faturanın ayı kapatılmışsa artık kendiliğinden doldurulmuyor: ayın KDV'si değişmiyor, kayıt kontrol bekliyor ve notu hangi KDV'nin yazılacağını söylüyor. Ay yeniden açılınca KDV yazılıyor.

## 0.58.4 (7 Aralık 2026)

- Asil yönetim panelinde Paraşüt'te gider faturası olmadan yalnız e-faturadan gelen bir kaydın e-faturası sonradan değişirse, kapatılmış ayın rakamı artık kendiliğinden değişmiyor: değişiklik kayda yazılmıyor, kayıt kontrol bekliyor ve notu ne değiştiğini söylüyor. Ay yeniden açılınca değişiklik yazılıyor; Paraşüt'te geri alınırsa not bekleyen değişiklik kalmadığını söylüyor.

## 0.58.3 (7 Aralık 2026)

- Asil yönetim panelinde bir ürünün site bağlantısı kaldırılınca sitede o ürün için planlanmış ileri tarihli şube fiyatları artık iptal edilebiliyor: panelde kalıp günü gelince uygulanıyorlar, Fiyatlar'dan "İptal" ile kaldırılabiliyorlar. "Bağlantıyı kaldır" penceresi bu fiyatları önceden sayıp listeliyor, sonuç iletisi ve işlem geçmişi de yazıyor.

## 0.58.2 (6 Aralık 2026)

- Asil yönetim panelinde bir ürünü siteye bağlarken, bağı kaldırıp yeniden bağlarken ya da iki boylu bir ürünün bir boyunun ya da iki boyunun da adı veya boyu değişince şube fiyatları artık kaybolmuyor: Marina'nın kendi fiyatı yeni yerine taşınıyor, eski bir bağdan kalan ileri tarihli fiyat ertesi gün kasada satılmıyor, sitenin zaten uygulayacağı bir plan için de "uygulanmayacak" uyarısı çıkmıyor.

## 0.58.1 (6 Aralık 2026)

- Kapatılmış aydaki faturanın bekleyen Paraşüt değişikliği notu artık uzayıp fatura penceresinde kaydetmeyi engellemiyor: değişiklik yazılınca ya da geri alınınca not kısalıyor, ay kaç kez açılıp kapanırsa kapansın aynı söz bir kez kalıyor. Notta elle yazdığınız metin, bekleyen sözün başını silmiş olsanız da yerinde kalıyor. İşlem geçmişinde dönem ve tutarlar artık önce yazıyor, çok kalemli faturada kalemler kesilmeden "ve N kalem daha" diye bitiyor. Paraşüt'te geri alınan bir değişiklik, Paraşüt ürün bilgisini vermediği eşitlemede de "yazıldı" değil "kalmadı" diye görünüyor.

## 0.58.0 (6 Aralık 2026)

- Uzaktan Yönetim'de Tuzla'nın fiyatı Marina'nın fiyatını da değiştirecekse "Yine de değiştir" onayını artık yalnız sahip verebiliyor; yönetici onaylarsa hiçbir fiyat değişmiyor ve nedeni yazıyor. Kasaya hiç ulaşmayacak bir fiyat da artık Uzaktan'dan kaydedilmiyor. Uzaktan'ın sonraki sürümünde gelecek "Yalnız Tuzla değişsin, Marina bugünkü fiyatında kalsın" seçeneği için panel hazır.

## 0.57.2 (6 Aralık 2026)

- Kapatılmış bir aydaki fatura Paraşüt'te sonradan değişirse (tutar, KDV, tarih ya da kalemler) Asil yönetim paneli o ayın rakamını artık kendiliğinden değiştirmiyor: fatura neyin neye değiştiğini söyleyen "dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor" notuyla kontrole düşüyor (aynı değişiklik her eşitlemede yeniden düşmüyor, yeni bir değişiklik yine düşüyor); ayı Ayarlar › Dönem kapanışı'ndan yeniden açınca değişiklik sonraki eşitlemede yazılıyor ve not yazıldığını söylüyor. Elle girilmiş faturanın kapalı ayda Paraşüt faturasına ya da e-faturaya farklı tutarla bağlanması da aynı şekilde bekliyor.

## 0.57.1 (6 Aralık 2026)

- Ürünü siteye bağlarken fiyatlar artık sessizce değişmiyor: iki boylu üründe yalnız bir boy bağlanınca (ya da küçük boy silinince veya adı değişince) kalan boy şubelerde eski fiyatından satmaya devam ediyor, bağlantı sonra kalkarsa iki boy da eski fiyatlarına dönüyor; Tuzla'da elle girilmiş fiyat sitedeki fiyattan farklıysa ürün bağlanmıyor ve ekran ne yapılacağını söylüyor; bağlanınca kalkan ya da uygulanmayacak ileri tarihli şube fiyatları bağlamadan önce (Site menüsündeki toplu bağlamada da) gösteriliyor, sonuç bildiriminde ve işlem geçmişinde yazıyor.

## 0.57.0 (6 Aralık 2026)

- Sağ asistan panosunun Sesli asistan sekmesine yöneticiler artık fiş ya da fatura fotoğrafı ekleyebiliyor: belge okunuyor, okunan değerler ve mevcut kayıtlarla karşılaştırması ekranda görünüyor; tek dokunuşla kasadan çıkan ya da harcama kartı hazırlanıyor ve kayıt yalnız karttaki Onayla'ya basınca yapılıyor. Belgenin kendisi ve içeriği ses hizmetine gönderilmiyor, yalnız "belge okundu" bilgisi gidiyor.

## 0.56.0 (6 Aralık 2026)

- Ayarlar'a "Personel bordrosu" kartı geldi: hesap döneminin başı, asgari ücret desteği ve SGK işveren payı artık buradan değiştirilebiliyor (iki şube için tek ayar). Kart, değişikliğin hangi aydan itibaren personel giderini ve nakit planını etkilediğini söylüyor; kapatılmış bir ayın personel rakamını değiştirecek değişiklik kaydedilmiyor.

## 0.55.6 (6 Aralık 2026)

- AsilPOS'a geçiş gününü seçerken çıkan onay penceresi artık kaldırılmış satış tahmininden söz etmiyor; yalnız bugün gerçekten değişenleri sayıyor.

## 0.55.5 (6 Aralık 2026)

- Mühürlü stok dönemlerinin koruması sıkılaştı: mühürlü bir döneme sonradan hareket eklemenin kalan bir yolu kapandı; girdi fotoğrafı olmadan mühür yazılması ve son mühürlü dönemden önceki bir dönemin yeniden mühürlenmesi artık veritabanı tarafından da reddediliyor. Ekranda ve olağan mühür, yeniden mühür ve yedekten geri yükleme akışlarında bir değişiklik yok.

## 0.55.4 (5 Aralık 2026)

- Stok dönemi mühürlendikten sonra bir malzeme su ve buz yapılırsa (ya da su ve buz olmaktan çıkarılırsa) Eldeki stok'taki "Yeniden mühürle" kartı artık o malzemeyi "sayılmadı" diye göstermiyor; sayım değişmediği için yeniden mühür de o malzemenin sayım farkını geri almıyor ve açılışını değiştirmiyor.

## 0.55.3 (5 Aralık 2026)

- Stok dönemi mühürlenirken aynı anda bir malzemenin birimi (gram ↔ adet) ya da fiyat kaynağı (su ve buz) değiştirilirse mühür artık yazılmıyor ve "yeniden deneyin" diyor; önceden dönemin açılışı ile kapanışı malzemenin eski ve yeni hâlinden karışık yazılabiliyordu (örneğin açılıştaki kahve sıfır değerli görünüyordu).

## 0.55.2 (5 Aralık 2026)

- Ayarlar › Personel yemek kartı'ndaki SGK açıklaması, personel maliyetinin yasal bordrodan hesaplandığı aylarda artık bordro kuralını anlatıyor; o aylarda Maaşlar'da girilemeyen SGK oranının girilmesini isteyen yanlış uyarı da kalktı (Maaşlar'daki uyarıyla aynı kural). Hesaplanan rakamlar değişmedi.

## 0.55.1 (5 Aralık 2026)

- Bir ayın stok sayımı eksik kalınca stok dönemi mühürlenmiyor ve sonraki aya uzuyor; artık o sabah yöneticilere telefon bildirimi gidiyor (hangi şube, kaç kalem sayıldı), bildirim her sabah tekrarlanmıyor. İki şubenin mührü aynı sabah engellenirse uyarı tek kısa satırda geliyor ve zilde yarım kesilmiyor; mühür yazıldıktan sonra bağlantı koparsa sabah işinin satırı artık hata değil, mühürlendi diyor.

## 0.55.0 (5 Aralık 2026)

- Stok dönemi mühürlendikten sonra yönetici o ayın sayımını düzeltirse Eldeki stok'taki Dönem mührü kartı bunu söylüyor ve "Yeniden mühürle" düğmesiyle düzeltme deftere geçiyor: yalnız sayımı değişen kalemlerin sayım farkı ve sonraki dönemin açılışı düzeliyor, eski kayıtlar değişmiyor, önceki rakamlar saklanıyor. Yalnız şubenin son mühürlü dönemi yeniden mühürlenebiliyor; personel bu kartı görmüyor.
- Stok mührü artık hesabın dayandığı rakamları da saklıyor; bu sürümden önce mühürlenen dönem yeniden mühürlenemiyor. Mühürlü stok dönemine yeniden mühür dışında kayıt eklenemiyor, durdurulan dönem yeniden açılamıyor.
- Sabah işinde stok mührü veriyi okurken hata alırsa satır artık "veri okunamadı; hiçbir şey yazılmadı" diyor ve hata, Hata kaydı'na da düşüyor.

## 0.54.3 (5 Aralık 2026)

- Paraşüt eşitlemesi bir faturayı yeniden yazarken aynı anda stok dönemi mühürlenirse o faturanın stok girişi artık mühürden düşmüyor; mühür hesaplanırken bir faturanın stok girişi değişirse mühür yazılmıyor ve "yeniden deneyin" diyor. Eşitleme bir faturada hata alırsa fatura ve kalemleri birlikte eski hâlinde kalıyor.

## 0.54.2 (5 Aralık 2026)

- Yeni açılan bir şubeye kasa raporu alıcısı girilmezse o şubenin kasa raporu e-postası artık hiç gönderilmiyor; önceden Tuzla'nın alıcılarına gidiyordu. Bu durumda şubenin Rapor alıcıları kartı "Bu şubenin alıcısı yok" uyarısını gösterir; isterseniz alıcı yazabilir ya da "Tuzla ile aynı"yı kendiniz seçebilirsiniz. Tuzla ve Marina'da hiçbir şey değişmedi.

## 0.54.1 (5 Aralık 2026)

- Panelde yalnız açılmış bir ürün sitedeki ürüne bağlanırken Marina'nın o üründeki kendi fiyatı artık korunuyor; önceden bağlanınca Marina Tuzla'nın fiyatına düşüyordu. Ürün Marina'nın menüsünden çıkarılmış olsa da (ya da bağlantısı daha önce kaldırılmış olsa da) sitedeki ürün Marina'da satılıyorsa Marina menüye kendi fiyatıyla döner. Marina'nın fiyatı sitede yazılamazsa ürün bağlanmaz, ileti hangi ürün olduğunu, nedenini ve ne yapılacağını söyler; hiçbir fiyat değişmez. Tuzla'da ise eskisi gibi bağlanınca sitedeki fiyat geçerli olur.

## 0.54.0 (5 Aralık 2026)

**Mühürlenmiş stok dönemi korunur**
- Yönetici, sayımı bir şubenin mühürlenmiş stok dönemini kapatan ayı Stok sayımı'nda açınca bunu söyleyen bir uyarı görür: orada yapılan düzeltme stok defterine kendiliğinden geçmez.
- Bir ayın sayımı herhangi bir şubede mühürlendiyse personel o aya sayım listesine yeni kalem ekleyemez, sonraki bir aydan listede olan kalemi de o aya alamaz; mal "Listede olmayanlar"a yazılır. Listede zaten olan bir adı yazan "zaten sayım listesinde" iletisini görür. Yönetici ekleyebilir; eklenen kalemin mühürlü döneme kendiliğinden geçmediği ve kalem sayılana dek o şubenin o ayki sayımının eksik görüneceği uyarısı çıkar.
- Stok defteri başka bir kayıt yazarken (ör. dönem mühürlenirken ya da mal girişi kaydedilirken) sayım kaydı birkaç saniye bekler; olmazsa yarım bir şey yazılmaz ve birkaç saniye sonra yeniden kaydetmeniz istenir. Dönem mühürlenirken sayım kaydedilirse dönem mühürlenmez, yeniden denemeniz istenir: mühür eski sayımla yazılmaz.
- Mühürlenmiş dönemin hareketleri, özeti ve kesinleşmiş açılışı veritabanında da korunur; değiştirilemez, silinemez, boşaltılamaz.
- Mühür veritabanında yazılamazsa "Dönemi mühürle" ve sabah işinin uyarısı (zil ve e-posta) kısa bir satırla "Stok mührü yazılamadı" der; ayrıntı yalnız sunucu kaydındadır.

## 0.53.0 (5 Aralık 2026)

**Panel asistanına stok sorulabilir, faturasız gelen mal kartla yazılır**
- Asistana "Stok ne durumda?", "Marina'da sütten ne kadar kaldı?", "Stok dönemi ne zaman kapanır?" ya da "Son mal girişleri neler?" diye sorabilirsiniz. Yanıt Eldeki stok ve Mal girişi ekranlarındaki rakamların aynısıdır ve her zaman tek şubenindir; Tuzla ile Marina karışmaz, "Tümü" seçiliyse asistan hangi şubeyi sorduğunuzu sorar. Panel asistanı şimdilik yalnız yöneticiye açık; ileride müdür ve personele açıldığında Eldeki stok ekranındaki gibi yalnız biten ve azalan malzemenin adını görecekler, miktar ve tutar görmeyecekler.
- Yönetici "Marina'ya 2 kg espresso geldi" derse asistan bir onay kartı hazırlar; Onayla'ya basmadan hiçbir şey yazılmaz. Kart tek malzeme içindir, tutar girilmez ve kapanmış stok dönemine yazılmaz; kayıt Mal girişi ekranının Son kayıtlar listesinde görünür.

## 0.52.0 (5 Aralık 2026)

**Gün sonu e-postaları WhatsApp gün sonu metninin düzeninde**
- Kasa raporu kaydedilince ve AsilPOS gün sonu gelince giden e-postalar artık WhatsApp'a gönderilen gün sonu metniyle aynı sırada ve aynı başlıklarla geliyor: rapor numarası ve şube, tarih ve kişi, Z no, fotoğraf, farklı yazılanlar, Z, kasa (nakit), kart ya da yazarkasa Z, zayi ve ikram, not. Tuzla ve Marina için aynı.
- WhatsApp metninde olmayan bilgiler silinmedi, bu bölümlerden sonra geliyor: raporun durumu ve onayı, ödeme dökümü, ikram edilenin değeri, düne ve geçen haftaya göre satış, laffogato.net, cihazlar ve fotoğraf, Pavo karşılaştırması. Eski e-postadaki uyarılar da yerinde: yazarkasa kartı kasanın kartından farklıysa uyarı ve öneri, 1 ₺'nin altındaki kasa farkı kuruşuyla, yazarkasanın fiş sayısı, neye çıktığı yazılmayan fişsiz çıkış.
- AsilPOS gün sonu e-postası artık kasa raporunun satırlarını da gösteriyor (kasadan çıkanlar, teslim, yazarkasanın KDV'si gibi); her tutar eski iki e-postadan birinde zaten vardı, yeni hesaplanan tutar yok. Hesap, alıcı ya da gönderim kuralı değişmedi; konu satırı aynı; WhatsApp'a gönderilen metin hiç değişmedi.
- Marina'da kart satırı neyle karşılaştırdığını yazıyor: "Kart (banka gün sonu) AsilPOS ile aynı".

## 0.51.0 (5 Aralık 2026)

**Stok dönemi kendiliğinden ya da "Dönemi mühürle" düğmesiyle kapanır**
- Ay sonu sayımı kesinleşince (ertesi ayın 11'i sabahı) her şubenin stok dönemi sabahki otomatik işte kendiliğinden kapanır: dönemin hareketleri ve sayım farkı saklanır, yeni dönem o sayımla açılır. Tuzla ve Marina ayrı ayrı kapanır; birinde sorun olsa da öbürü kapanır. Kendiliğinden her kapanışta yöneticilere bildirim gider. Birikmiş dönem varsa her sabah bir dönem kapanır. Kendiliğinden düzelmeyen bir engel varsa (ör. maliyeti okunamayan transfer) sabah işi uyarı verir, ne yapılacağını söyler ve düğme de basılamaz. Açılış sayımı bir kez kesinleşince sayım sonradan düzeltilse de defterin açılışı değişmez.
- Yönetici beklemek istemezse Eldeki stok'taki "Dönem mührü" kartında "Dönemi mühürle"ye basabilir. Onay penceresi hangi şubenin hangi tarihe kadar kapanacağını, dönemde bekleyen giriş, satış ya da gün sonu varsa sayılarını, o günlere artık stok hareketi yazılamayacağını, personelin o ayın sayımını değiştiremeyeceğini ve bunun geri alınamayacağını söyler. Ay bitmeden ya da sayım eksikken düğme basılamaz, nedeni kartta yazar. Kartta şubenin son kapanan dönemi, ne zaman ve elle mi kendiliğinden mi kapandığı da görünür. "Ayı kapat" penceresi de ayı kapatmanın o ayın stok sayımını kesinleştirdiğini söyler.

## 0.50.5 (5 Aralık 2026)

**Asistan uzun konuların sonunu da biliyor**
- Kasa raporu, Paraşüt, fotoğraftan okuma, bildirimler, Bugün, komisyon, tedarikçiler ve öteki rehber konularında asistan artık uzun bölümlerin sonunu atlamıyor; sorduğunuz ayrıntı bölümün sonunda olsa da yanıtlayabiliyor. Asistanın yanıtlarında geliştirme sürecine ait kısaltmalar da artık geçmiyor.

## 0.50.4 (5 Aralık 2026)

**Asistan teknik ayar adlarını ve iş numaralarını anmıyor**
- Asistan yanıtlarında artık teknik ayar adlarını ve geliştirme sürecindeki iş numaralarını söylemiyor; bir ayardan söz ederken ne işe yaradığını anlatıyor. Şube belgesinin tamamı da artık asistanın bilgisinde, uzun bölümlerin sonu atlanmıyor.

## 0.50.3 (5 Aralık 2026)

**Kasa raporunda yalnız yöneticinin yapabildiği düğmeler müdüre görünmüyor**
- Kasa raporundaki "Kümülatifi temizle", "Banka POS'a yaz" ve "Fotoğrafı sil" düğmeleri artık yalnız yöneticiye görünüyor; müdür bunları daha önce görüp basınca hata alıyordu. Müdür kümülatifi, fotoğrafta okunan tutarı ve raporun fotoğraflarını görmeye devam ediyor.

## 0.50.2 (5 Aralık 2026)

**Kasadan gelen kayıtlar yeni adla saklanır**
- Kasadan gelen gün sonu kayıtları ve şubenin kasa türü artık yeni adla ("AsilPOS") saklanıyor; ekranlarda ve rakamlarda bir değişiklik yok, eski sürümdeki kasalar da bundan etkilenmez.

## 0.50.1 (5 Aralık 2026)

**Yeni ürün Tuzla ve Marina'da birlikte açılınca Marina'nın fiyatı ayrı kalır**
- Siteye bağlı yeni bir ürünü Tuzla ve Marina'yı birlikte seçerek açtığınızda Marina'daki fiyat artık Marina'nın kendi fiyatı olur: Tuzla'nın fiyatını sonra değiştirdiğinizde Marina'daki fiyat değişmez; bu yapılamazsa uyarı ne yapacağınızı söyler.

## 0.50.0 (4 Aralık 2026)

**Siteye bağlı ürünü başka şubeye eklerken fiyatı o şubede sabit kalır**
- Tuzla'da satılan ve laffogato.net'e bağlı bir ürünü Marina'nın menüsüne eklediğinizde ürün Marina'da o günkü fiyatıyla (kendi fiyatı yoksa Tuzla'daki fiyatıyla) satışa başlar ve bu fiyat Marina'nın kendi fiyatı olur: Tuzla'nın fiyatını sonra değiştirdiğinizde Marina'daki fiyat değişmez.
- Fiyat o an Marina'nın kendi fiyatı yapılamazsa ürün yine Marina'ya eklenir; uyarı ne olduğunu ve ne yapacağınızı söyler, İşlem geçmişine de yazılır. Çoğu durumda birkaç dakika sonra Fiyatlar › Şube fiyatı'ndaki "Bugünkü fiyatları bu şubeye sabitle" ile sabitleyebilirsiniz.
- Panel sitedeki fiyatı kendi bildiğiyle aynı görmezse (örneğin Tuzla'nın fiyatı sitede az önce değiştiyse ya da Marina'nın sitede kendi fiyatı varsa) hiçbir fiyat yazmaz ve siteyi yeniden okur. Böylece Marina'ya eski bir fiyat ya da Marina'nın kendi fiyatının üstüne yanlış fiyat yazılmaz.
- "Bugünkü fiyatları bu şubeye sabitle" kartındaki "Geri al" artık ürünlerin sabitlemeden önceki hâline döndüğünü söyler.
## 0.49.4 (4 Aralık 2026)

**Muhasebeci rolünden kalanlar temizlendi**
- Muhasebeci rolü kaldırıldıktan sonra artık kimsenin görmediği salt okunur ekran parçaları silindi; Yardım ve panel asistanı muhasebeciyi hâlâ varmış gibi anlatmıyor.
- Yönetici, müdür ve personelin gördüğü ekranlar ve yapabildikleri değişmedi.

## 0.49.3 (4 Aralık 2026)

**Asistanın yanıtlarında bozuk noktalama düzeldi**
- Asil yönetim paneli asistanı yardım belgelerini özetlerken yanıtlarda boş parantez, art arda virgül ve yarım kalmış cümle parçaları görünebiliyordu; bunlar temizlendi. Teknik dosya ve adres adları yine gösterilmez, başka belgeye gönderme artık dosya adıyla değil belgenin adıyla yazılır.

## 0.49.2 (4 Aralık 2026)

**Açılış saatleri yalnız panelden**
- Şube sayfasındaki Açılış saatleri kartı artık saatin tek yeri olduğunu söylüyor: saatler buradan değişir, site ve uygulama buradan alır. Sitenin kendi ayarlarındaki saat ekranı yalnız gösterir.
- "Sitenin varsayılanına dön" düğmesi yalnız panelden girilmiş saatte görünür; Tuzla'nın saatinde yoktur (0.42.0 notunun dediği gibi her şubede geri alınamaz). Tuzla'nın saatini değiştirmek için kartta yeni saati kaydedin.

## 0.49.1 (4 Aralık 2026)

**Sabah e-postasında küçük düzeltme**
- Üç ve daha çok kasası olan işletmede kasaların yalnız birkaçını gören alıcının sabah e-postasında personel belgeleri kutusu (bitecek ya da biten belgeler) artık düşmüyor.
- Bu alıcının e-postasında konu ve başlık, gördüğü bütün şubelerin toplamını söylüyor (personel belgeleri, kontrol listeleri, onay bekleyen istekler); aynı uyarı ya da istek iki kez yazılmıyor.
- Bugün iki kasa olduğu için görünür bir fark yok. Kullanılmayan eski tahmin kutusu da kaldırıldı.

## 0.49.0 (4 Aralık 2026)

**Muhasebeci erişimi kaldırıldı**
- Muhasebeci erişimi kaldırıldı: panel artık muhasebeciye açılmıyor. Yeni hesaba "Muhasebeci" rolü verilemiyor, Kullanıcılar ve Yönetim konsolunda bu seçenek yok.
- Var olan muhasebeci hesapları silinmedi: pasif yapıldı ve oturumları kapandı; listede "Muhasebeci (kaldırıldı)" yazar, geçmiş kayıtlar aynen okunur. Böyle bir hesabı kullanmak isterseniz önce yeni bir rol (müdür ya da personel) seçin.
- Muhasebeciye her ay giden muhasebe paketi e-postası ve muhasebeci alıcıları kaldırıldı; Muhasebe ekranı da kalktı.
- Muhasebe paketini Ayarlar › Muhasebe paketi'nden kendiniz indirmeye devam edersiniz; Gelir-gider, Paraşüt ve dışa aktarım aynen.

## 0.48.0 (4 Aralık 2026)

**Ürünü başka şubeye eklerken fiyatı o şubede sabit kalır**
- Yalnız panelde olan bir ürünü başka bir şubenin menüsüne eklediğinizde, o şubedeki bugünkü fiyatı şubenin kendi fiyatı olur. Fiyat değişmez; yalnız ürünün satış fiyatını sonra değiştirdiğinizde eklenen şubenin fiyatı onunla birlikte değişmez.
- Ekleme bildirimi ve işlem geçmişi bu fiyatı gösterir. Şubede zaten kendi fiyatı varsa ona dokunulmaz.

## 0.47.0 (4 Aralık 2026)

**Kasaların güncellemesinde düzeltmeler**
- Bir şubede birden çok kasa kaydı varsa yalnız en son görüleni işlem yapılabilir; öbürleri "Eski kurulum" diye düğmesiz görünür. İşlem sunucuda da denetlenir: panelin şubesiyle eşleşmeyen kasaya güncelleme gönderilmez.
- Onay pencereleri kasanın adını, sürümünü ve son görülme saatini gösterir. Sürüm sabitlemede kasadakinden eski sürümler listelenmez; sabitleme gönderilince satırda "kasa bekleniyor" yazar.
- İşlem geçmişinde "Güncelleme istendi" yalnız istek gerçekten gönderildiyse yazar. Bir işlem çakışır ya da zaman aşımına uğrarsa liste kendiliğinden yenilenir; AsilPOS Uzaktan güncel değilse bu açıkça söylenir.
- Getir Yemek kartı, buraya girilen anahtarın kasadaki değerin yerine geçtiğini söyler.

## 0.45.0 (4 Aralık 2026)

**Getir Yemek anahtarları da panelden**
- Şube ayarları › Paket servis bağlantıları'nda Trendyol ve Yemeksepeti'nin yanına Getir Yemek geldi: uygulama anahtarı ve restoran anahtarı buradan girilir.
- Kasa anahtarları en geç 10 dakikada alır, Getir'e bağlanarak sınar ve sınama geçerse Getir'i kendiliğinden açar; sonuç kartta görünür. Kasa programı eskiyse kart bunu söyler.

## 0.44.0 (4 Aralık 2026)

**Kasaların güncellemesi Yönetim konsolunda**
- Yönetim konsolu › Lisans ve güncelleme'de yeni "Kasaların güncellemesi" bölümü: her kasanın sürümü, günün açık mı kapalı mı olduğu, son görülme saati ve sabitlenmiş sürümü görünür.
- "Şimdi güncelle" ile kasaya yeni sürüm istenir; kasa onu yalnız gün kapalıyken kurar. "Sürümü sabitle" ile kasa seçtiğiniz sürümde kalır, "Sabitlemeyi kaldır" ile olağan güncellemeye döner. Artık bunun için AsilPOS Merkez'e girmeniz gerekmez.

## 0.43.0 (4 Aralık 2026)

**Asistan haftanın vardiyasını tek kartta ayarlıyor**
- Asistana "Mehmet Cuma 10-18, Ayşe Cumartesi izinli, Can Pazar 14-22" gibi birden çok kişiyi tek seferde söyleyebilirsiniz; ayrıca "geçen haftanın vardiyasını bu haftaya kopyala" ve "Pazartesi'yi boşalt" da olur.
- Tek bir onay kartı çıkar: değişecek her hücrenin eskisi ve yenisi, kişi başı haftalık saat ve part-time çalışanların ücretine etkisi görünür. Onaylayınca hepsi birlikte yazılır, tek "Geri al" hepsini eski hâline döndürür.
- Kapatılmış bir aya düşen gün değiştirilmez; tek kişilik vardiya kartı da artık part-time ücret farkını gösterir.
- Vardiya ekranında da kapatılmış aya düşen günler artık değiştirilemez (part-time ücreti vardiyadan sayıldığı için); değiştirmek için önce Ayarlar › Dönem kapanışı'ndan dönemi açın.
- Kopyalamada artık pasif ya da başka şubeye geçmiş kişiler kopyalanmaz; kart onları ayrıca yazar.

## 0.42.1 (4 Aralık 2026)

**Güvenlik düzeltmeleri**
- Kasa "Kasa açılışı" ile bağlandığında şubeye daha önce gönderilmiş kurulum bağlantısı artık geçersiz oluyor; kasa kurulmadan önce gönderilmiş eski bir bağlantıyla başka bir bilgisayar şubenin kasa anahtarını alamıyor. Kasayı bilerek yeni bilgisayara taşımak eskisi gibi.
- Paraşüt bağlantısı kurulamadığında ekranda yalnız panelin kendi cümlesi çıkıyor; ayrıntı İşlem geçmişi'nde.

## 0.42.0 (4 Aralık 2026)

**Şubenin açılış saatleri panelden**
- Şube ayarlarında yeni "Açılış saatleri" kartı: her gün için açılış ve kapanış saati ya da "kapalı". Kaydedince sitede, uygulamada ve masa siparişinde hemen geçerli olur (uygulama birkaç dakikada). Marina'nın saatleri artık sürüm beklemeden buradan değişir; Tuzla'nınki hem buradan hem sitenin ayarlarından.
- Panelden girilen saati "Sitenin varsayılanına dön" ile geri alabilirsiniz.

## 0.41.1 (4 Aralık 2026)

**Stok: azalan ve biten malzeme uyarısı**
- Sürekli stoğu açık şubede Eldeki stok, asgari seviyeye inen malzemeyi "Azaldı", biteni "Bitti" diye işaretler ve üstte listeler. Asgari seviye Tahmini stok'taki kritik eşiktir.
- Genel bakış ve Bugün'deki "Kritik stok" kartı bu şubelerde sürekli stoktan gelir. Personel yalnız malzemenin adını ve durumunu görür, miktar görmez.
- Personel Eldeki stok'u açınca artık biten ve azalan malzemelerin listesini görür.

## 0.41.0 (4 Aralık 2026)

**Stok: şubeler arası transfer, faturaya bağlama, faturalı / faturasız şube**
- Mal girişi ekranında yönetici için yeni "Transfer": Tuzla'dan Marina'ya (ya da tersi) götürülen malı yazarsınız. Mal çıkan şubenin stoğundan düşer, giren şubeye aynı maliyetle girer; yanlış kaydı iptal edince iki şubede birden geri alınır.
- Elle girdiğiniz, kalemi olmayan bir faturanın malını Mal girişi'nde o faturaya bağlayarak yazabilirsiniz; Eldeki stok'taki bekleyen satırdan doğrudan açılır. Faturanın kalemleri sonradan Paraşüt'ten gelirse mal iki kez sayılmaz.
- Şube ayarlarında yeni "Stok kipi": faturalı ya da faturasız. Faturasız şubede eksi stok gri "giriş kaydı yok" diye, faturalıda kırmızı "faturası gelmemiş olabilir" diye görünür; faturasız şubede mal girişi formu fatura uyarısı göstermez. Gelir-gider değişmez.

## 0.40.0 (4 Aralık 2026)

**Dönem kapanışı ve kapalı günler: küçük düzeltmeler**
- Bir ay kapatılırken aynı anda o aya yapılan kayıt (sayım, satış, kasa raporu, kapalı gün) artık arada kalmaz: ya kapanıştan önce yazılır ve kapanışa girer, ya da kapanıştan sonra gelir ve "dönem kapalı" diye reddedilir.
- Personel kapalı gün bildirmemiş olsa da eski "Özel günler" bağlantısı ve yardımdaki bağlantı Kasa raporu'nda doğru yere iner.

## 0.39.3 (4 Aralık 2026)

**Ayarlar daha hızlı açılır**
- Ayarlar sayfası, alttaki Günlük işler, Hata kaydı, Veritabanı ve Yedek kartlarının bilgisini beklemeden açılıyor; o kartlar birkaç an sonra yerine geliyor. İçerikleri aynı.

## 0.39.2 (4 Aralık 2026)

**Ürün kartı daha hızlı açılır**
- Ürün kartının birbirinden bağımsız bilgileri (şubeler, şube fiyatları, Menüde ve Satıldığı şubeler kartları) artık sırayla değil aynı anda okunuyor. Kartın içeriği aynı.

## 0.39.1 (4 Aralık 2026)

**Genel bakış daha hızlı açılır**
- Genel bakış, bir şube seçiliyken nakit planı için o şubenin bütün verisini ikinci kez okumuyor; kritik stok ve onay bekleyen fiyatlar da sayfanın geri kalanıyla aynı anda okunuyor. Rakamlar aynı.

## 0.39.0 (4 Aralık 2026)

**Asistanın onay kartı para etkisini gösteriyor**
- Asistan bir harcama, kasadan çıkan, tedarikçi ödemesi, fatura ödendi, ödeme hatırlatıcısı, hammadde ya da ürün fiyatı kartı açtığında kartta "Para etkisi" bölümü var: ör. "Kasım 2026 gideri +1.250,00 ₺", "Tuzla kasasındaki nakit −85,00 ₺", ürün fiyatında adet başına fiyat ve net kâr farkı. Hesabı panel yapar, asistan tahmin etmez.
- Asistanın işlemleri tek bir kurallar listesine bağlandı (hangi işlem ne kadar riskli, kim yapabilir, nasıl geri alınır). Toplu vardiya gibi çok adımlı işlerin "tek Geri al" altyapısı hazır; onlar sonraki sürümlerde gelecek. Bugünkü kartların davranışı değişmedi.

## 0.37.1 (4 Aralık 2026)

**İçgörülerin günlük özeti: küçük düzeltmeler**
- İçgörü özeti Ayarlar'dan kapatılınca o günün özeti de hemen kaybolur.
- Özet yazılamazsa her açılışta yeniden denenmez (günde en çok iki deneme); uzun yazılan özet atılmaz, kısaltılır.

## 0.37.0 (4 Aralık 2026)

**Özel günler bölümü kaldırıldı; kapalı günler Kasa raporu'nda**
- Menüdeki "Özel günler" kalktı. Kafenin ileride kapalı olacağı günleri (bayram, tadilat) artık Kasa raporu'nda, sağdaki "İleri tarihli kapalı günler" kartından ekleyip siliyorsunuz: yarından itibaren tek gün ya da en çok 14 gün, isteğe bağlı notla. Müdür yalnız kendi şubesine ekler. Geçmiş bir gün için eskisi gibi Kasa raporu'nda o günü açıp "Kafe kapalıydı"ya basılır.
- Personel, dünü "kafe kapalıydı" diye bildirdiği günlerin durumunu Kasa raporu'nun altında "Kapalı gün bildirimlerim"de görür.
- Hiçbir kayıt silinmedi. Maç, AVM ve kampanya notlarının ekranı yok ama kayıtları duruyor. Eski bağlantılar ve yer imleri Kasa raporu'na gider.

## 0.36.0 (4 Aralık 2026)

**Dönem kapanışı daha geniş**
- Bir ayı Ayarlar › Dönem kapanışı'ndan kapattığınızda artık o aya stok sayımı, Satışlar'daki ay bilgisi ve satış satırları, kasa raporu ve "Kafe kapalıydı" işareti de panelden değiştirilemez (önceden yalnız faturalar ve harcamalar kilitliydi). Değiştirmek gerekirse dönemi aynı yerden açarsınız. Kasanın gönderdiği gün sonu raporları her zamanki gibi kabul edilir.

## 0.35.0 (4 Aralık 2026)

**Stok: faturasız mal girişi**
- Stok sayımı ekranında yeni "Mal girişi" düğmesi var. Faturası panele gelmeyen malı (örneğin Marina'ya gelen) buradan stoğa yazarsınız: malzeme, miktar ve birim; birden çok satır tek kayıtta. Personel bugünün girişini yazar, tutarı görmez. Yönetici geçmiş güne yazabilir, isteğe bağlı tutar girer, "Düzeltme" ile bozulan ya da yanlış sayılan malı düşer veya ekler ve yanlış kaydı nedenini yazarak iptal eder.
- Girişler Eldeki stok'ta ve Geçmiş dönem raporunda sayılır; tutarı girilmeyen giriş son alış fiyatıyla değerlenir. Gelir-gider ve sayım değişmez.

## 0.34.0 (4 Aralık 2026)

**İçgörüler: günün kısa özeti**
- Genel bakış'taki İçgörüler kartının üstünde artık günde bir kez yazılan 3-4 cümlelik bir sabah özeti görünür: en önemli konu ve ne yapılması gerektiği. Özeti yapay zekâ, yalnız karttaki notların metninden yazar; kişi adı ve maaş gönderilmez. Tümü, Tuzla ve Marina için ayrı yazılır.
- Maliyeti çok düşüktür (en ucuz model; ayda yaklaşık bir lira) ve ayda en çok 1 dolarla sınırlıdır. İstemezseniz Ayarlar › Fotoğraftan okuma'daki "İçgörü özeti" ile kapatırsınız.

## 0.33.0 (4 Aralık 2026)

**Ay sonu tahmini: hedef kâr, zil ve haftalık özet**
- Ay sonu tahmini kartının başlığında yöneticiye "Hedef kâr" düğmesi var. Aylık kâr hedefinizi (KDV hariç) yazınca kart "Hedef kâr için kalan günlerde günde en az" ne kadar ciro gerektiğini gösterir; tempo yetiyorsa "Bu tempoyla hedefe ulaşılıyor" der. Tümü, Tuzla ve Marina'nın hedefi ayrı yazılır; her ay için aynıdır. "Hedefi kaldır" ile silinir. Muhasebeci hedef satırını görür, değiştiremez.
- Ay böyle giderse zararla kapanacak gibiyse (ayın 7'sinden sonra) yöneticinin zilinde bir uyarı çıkar ve pazartesi gelen haftalık özete bir madde girer: ne kadar zarar beklendiği ve kalan günlerde günde en az ne kadar ciro gerektiği yazar.

## 0.32.7 (4 Aralık 2026)

**Nakit planı: kart komisyonu Gelir-gider'deki gibi**
- Nakit planı satışlardan kart komisyonunu artık Gelir-gider'deki kuralla düşer: banka kartıyla ödenen kısım için şubenin POS oranı (Tuzla ve Marina %2), yemek kartı için hakedişten kesilen pay (en çok %6) ayrı. Önceden kart ve yemek kartının hepsi Ayarlar'daki tek oranla düşülüyordu. Tahmini gelen para biraz değişir; geçmiş aylar ve Gelir-gider değişmez. Satışlar notu hangi tutarın düşüldüğünü yazar.

## 0.32.6 (4 Aralık 2026)

**Satışlar: "maliyet eksik" uyarısı**
- Bir ayda hiçbir satış satırı reçetesi olan bir ürüne bağlı değilse, eşleşmeyen satırların maliyeti tahmin edilemez ve 0 sayılır; brüt kâr olduğundan yüksek görünür. Artık bu durumda Satışlar ekranında, Genel bakış'ın uyarılarında ve Excel dosyasında "Satış maliyeti eksik" yazar. Rakamlar değişmez; bugüne kadarki aylarda bu durum yok.

## 0.32.5 (4 Aralık 2026)

**Satışlar, AsilPOS gün sonu ve ModPOS'ta kuruş yuvarlaması tek kurala bağlandı**
- Satışlar ekranı, AsilPOS'tan gelen gün sonu ve ikram hesapları, ModPOS föyü ve karşılaştırması ve Claude bağlantısının cevaplarındaki tutarlar panelin geri kalanıyla aynı kuralla kuruşa yuvarlanır. Kayıtlı hiçbir tutar değişmez; yalnız tam yarım kuruşa denk gelen nadir bir hesapta sonuç 1 kuruş farklı çıkabilir.

## 0.32.4 (4 Aralık 2026)

**Kasa, tedarikçi hesabı ve harcamalarda kuruş yuvarlaması tek kurala bağlandı**
- Kasa raporu, devir, kasadan çıkanlar, tedarikçi hesabı, faturalar ve nakit planındaki tutarlar artık panelin geri kalanıyla aynı kuralla kuruşa yuvarlanır (yarım kuruş sıfırdan uzağa). Kayıtlı hiçbir tutar değişmez; yalnız tam yarım kuruşa denk gelen nadir bir hesapta sonuç 1 kuruş farklı çıkabilir.

## 0.32.3 (4 Aralık 2026)

**Kapalı aydaki faturalar Paraşüt eşitlemesiyle silinmiyor**
- Ayarlar › Dönem kapanışı'ndan kapattığınız bir ayın faturası Paraşüt'te iptal edilir, silinir ya da sonradan satış iadesi olduğu anlaşılırsa panel artık ona kendiliğinden dokunmuyor; kapalı ayın rakamı değişmiyor. Faturanın notuna ne olduğu yazılıyor. Panelde silinecek bir faturaysa not "dönemi kapalı olduğu için panelde silinmedi" der, fatura kontrol bekleyenlere düşer; gerçekten kaldırmak isterseniz önce ayı açın, sonra faturayı silin. Ödenmemiş görünüyorsa ödeme listesinde kalır, not ödenmemesini söyler.
- E-faturası duran ya da elle girdiğiniz bir faturada not silmenizi istemez: e-faturalı fatura geçerli borç olarak kalır, elle girdiğiniz faturada yalnız "kontrol edin" yazar.

## 0.32.2 (4 Aralık 2026)

**Küçük iyileştirmeler: kasa açılışı, öneri onayı, ay başı gecesi, sitenin ret nedeni**
- Kasada ya da Uzaktan'dan düzeltilen açılış nakdi artık panelde de görünüyor: Kasa raporunun notunda "Düzeltme (AsilPOS): Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak düzeltildi." yazıyor, gün sonu ayrıntısında ve e-postasında "Açılış düzeltmesi" satırı var.
- Personelin yeni ürün önerisini onaylarken ürünün hangi şubede satılacağını seçiyorsunuz (Yeni ürün'deki gibi); ürün doğrudan o şubenin menüsüne giriyor. Önerinin öteki boyu, ilk boyun şubelerini alıyor.
- Ayın ilk gecesi 00:00–05:00 arasında kasa hâlâ önceki ayın son gününde çalışırken, tedarikçi kayıtlarında o ayın kaydı "geçmiş ay" onayı istemiyor.
- Site bir ürünü kendi kuralıyla reddettiğinde (ör. adında alkollü ürün geçen ürün menüye eklenemez) panel nedenini sitenin cümlesiyle gösteriyor.

## 0.32.1 (4 Aralık 2026)

- Şube ayarları › Banka POS ve yazarkasa listesinde Tuzla'nın yazarkasası "Beko (Token kablolu)" olarak seçilebiliyor; seçilince akşam hatırlatması Beko'dan alınan Z raporunun fotoğrafını istiyor ve kasa raporu e-postasının yazarkasa başlığında Beko yazıyor. Hazır vardiya saatleri Şube ayarları'nda kayıtlıysa hep oradan okunuyor (Tuzla ve Marina aynı kural; kayıt yoksa bugünkü saatler).

## 0.32.0 (4 Aralık 2026)

**Ürünler: kasadaki ve sitedeki her ürün panelde**
- Ürünler › Site menüsü › "Yalnız sitede"de "Hepsini panelde aç ve bağla" düğmesi var: listedeki ürünler sitenin adı ve fiyatıyla tek seferde panelde açılır ve bağlanır, fiyat hiçbir yerde değişmez. Kategorisi tahmin edilemeyen, panelde aynı adla ya da başka adla (Öneriler'de) karşılığı olan, sitede menüden kaldırılmış ürün atlanır ve nedeni yazılır; onları tek tek açar ya da bağlarsınız.
- Kasada elle açılmış, panelde karşılığı olmayan ürünler (bitki çayları gibi) artık Ürünler'deki "Kasada var" düğmesiyle görünüyor. Kasa bu listeyi her gün sonunda gönderir (kasanın yeni sürümüyle). "Panele al" ürünü kasanın adı ve fiyatıyla panelde açar ve satışlarını ona bağlar, geçmişte eşleşmeden kalan satışlar da bağlanır. Panelde aynı adla varsa "Bağla" yeterli. Kasada kopyası (ikizi) olan ya da satışı zaten başka bir ürüne bağlı olan ürün buradan alınmaz; kasada tükendi ya da gizli olan ürün müşteri menüsünde gösterilmeden açılır.
- Ürünler'deki "Şubesiz" sayısı artık listede gördüğünüz kadar: pasif ürünler yalnız "Pasifleri göster" açıkken sayılır.

## 0.31.0 (4 Aralık 2026)

**Şubeler ve kasa**
- Şube ayarlarında yeni "İşletme adı ve fiş" kartı: kasanın fişinde ve başlığında görünen işletme adı, adres, telefon, fiş üstü ve fiş altı artık her şube için buradan yazılıyor. Kaydedince kasa (AsilPOS 0.14.0 ve üstü) en geç 10 dakikada alır ve o alanı kendi ayarında kilitli gösterir; boş bırakılan alan kasanın kendi ayarında kalır, alan boşaltılınca kasa kendi değerine döner. Kasa daha eski bir sürümdeyse kart bunu söyler; o kasanın fişi güncellenene kadar değişmez. Tuzla ve Marina'da aynı kart, değerler şubenin kendisinin.

## 0.30.0 (3 Aralık 2026)

**Fiyatlar: Marina'nın fiyatlarını olduğu gibi sabitleme**
- Fiyatlar › Şube fiyatı'nda Marina seçiliyken "Bugünkü fiyatları bu şubeye sabitle" kartı var. Kendi fiyatı olmayan ürünler bugüne dek Tuzla'nın fiyatını izliyordu: Tuzla'da fiyat değişince Marina'da da değişiyordu. Kart bu ürünleri bugünkü fiyatlarıyla listeler; onaylayınca hepsi o fiyatla Marina'nın kendi fiyatı olur. Hiçbir fiyat değişmez, ürün adları da aynı kalır; yalnız Tuzla'nın fiyatı değişince Marina artık değişmez. Yanlışlıkla yaptıysanız aynı karttaki "Geri al" ürünleri yeniden Tuzla'ya bağlar. Tuzla'da bu kart yok: Tuzla'nın fiyatı zaten temel fiyattır.
- Tuzla'da ileri tarihli yeni fiyatı başlamış bir ürün, panel bu fiyatı siteden alana dek birkaç dakika beklemeye alınır; böylece Marina'ya eski fiyat yazılmaz. Birkaç kez sabitlediyseniz "Geri al" hepsini birlikte geri alır.

## 0.29.0 (3 Aralık 2026)

**Fiyatlar: şube seçimi, Hemen ve aramada ikinci ad**
- Fiyatlar'daki Şube fiyatı, Eski fiyattan satılanlar ve Geçmiş sekmeleri artık soldan hangi şube seçiliyse onu açıyor: Tuzla seçiliyken Marina açılmıyor. Tuzla listede kendi adıyla duruyor; "Değiştir" Marina'daki gibi çalışıyor (Tuzla'nın fiyatı aynı zamanda temel fiyattır, kendi fiyatı olmayan şubeler de onu izler). Tuzla için de ileri bir tarih seçilebiliyor. Tuzla'nın fiyatını değiştirince kendi fiyatı olmayan Marina'da da değişecekse pencere bunu adıyla ve yeni fiyatıyla söylüyor ve onayınızı istiyor; Tuzla'nın satmadığı üründe (ör. yalnız Marina'da satılan) Tuzla'dan değiştirme yok.
- Fiyat değiştirme penceresinde Geçerlilik artık varsayılan olarak "Hemen"; ileri bir an isterseniz "Yarın 05:00" ya da "Başka an"ı seçin.
- Toplu değiştir'deki şube seçiminde "Tümü (taban fiyat)" yerine "Tuzla (ana şube · taban)" yazıyor.
- Ürünler, Fiyatlar, Satışlar, Analiz ve arama kutusu ürünü sitedeki ve kasadaki adıyla da buluyor: "tea" yazınca panelde adı "Çay" olan ürün çıkıyor; ürünün altında öteki adı görünüyor.

## 0.28.0 (3 Aralık 2026)

**Kasa ve satışlar**
- Kasa ürünün paneldeki kimliğini gönderdiğinde gün sonundaki satış, ürünün adı kasada farklı olsa da doğru ürüne ve boya bağlanır: panelde yeni açılan ya da adı değişen ürün artık "Eşleşmedi"ye düşmez. Kimliği göndermeyen kasa bugünkü gibi çalışır.
- Kasa iki boylu ürünün boyunu yazmadığında satış küçük boya yazılmaz; eskisi gibi adıyla bulunur. Kimlikle gelen satış Satışlar'da başka ürüne bağlanmak istenirse panel düzeltmenin yerini (Ürünler) söyler: düzeltme ertesi gün sessizce geri dönmez.

## 0.27.0 (3 Aralık 2026)

**Asistan (sesli ve yazılı)**
- Asistan menüdeki İngilizce ve İtalyanca adları (latte, cappuccino, croissant gibi) artık Türkçe okunuşuyla söylüyor; adlar değiştikçe her sabah kendiliğinden güncellenir. Ayarlar › Asistan'daki maliyet kartında bu ayın gün, kişi ve sesli / yazılı ayrıntısı ile 100 dolarlık aylık eşiğe ne kadar yaklaşıldığı (bu hızla ay sonu tahmini dahil) görünüyor. Asistanın kişisel verileri nasıl işlediğini anlatan kısa bilgi notu hem Ayarlar › Asistan'da hem asistan sekmesinde var: yazı dökümleri 90 gün sonra kendiliğinden silinir, ses hiç saklanmaz.

## 0.26.0 (3 Aralık 2026)

**Asistan (sesli ve yazılı)**
- Asistan artık şunları da yanıtlıyor: aylara göre gelir-gider, gelen faturalar, bir ürünün reçetesi ve maliyeti, ayın stok kaçağı, eldeki hammadde, zayi ve ikram kayıtları, onay bekleyen istekler, ödeme hatırlatıcıları, yaklaşan özel günler ve "ciro neden düştü" (dönemi öncekiyle kıyaslayıp farkın hangi gün, şube, ödeme türü ve üründen geldiğini sayıyla söyler, neden uydurmaz). Asistan fiyat değiştiremez; istenirse yalnız bir fiyat önerisi bırakır, öneri Onaylar'da yöneticiye görünür ve fiyatı yönetici ürünün sayfasında kendisi değiştirir. Maaş, kişi adı, not ve kasadan çıkan para asistana yine gitmez; kira ve fatura dışındaki ödemeler yalnız sayı olarak söylenir.

## 0.25.0 (3 Aralık 2026)

**Asistan (sesli ve yazılı)**
- Ayarlar › Asistan'dan açıldığında, panel asistanının sağ panosunda yeni bir "Sesli asistan" sekmesi var: soruyu yazarak (varsayılan) ya da mikrofon ayarı açıksa düğmeyi basılı tutup konuşarak sorabilirsiniz; rakamları panelden okur, bir ekranı açabilir ya da görünen bir formun Kaydet düğmeli alanlarına yazabilir ama siz Kaydet'e basmadan hiçbir şey kaydedilmez; değişince kendiliğinden kaydeden seçimlere hiç dokunmaz. Görüşme en çok 10 dakika sürer. Deneme sürecinde yalnız yönetici ve yalnız deneme şubesinde görünür; personel hiçbir zaman görmez.

## 0.24.0 (3 Aralık 2026)

**Stok**
- Tahmini stok ve Kaçak raporu artık her şubede, şubenin kendi sayımı, satışı, faturası ve zayisiyle çalışıyor: Tuzla ve Marina aynı kuralla ayrı ayrı hesaplanıyor. Soldan şube seçiliyse o şubenin tahmini görünüyor; "Tümü" seçiliyken hangi şube olduğu soruluyor. Kritik eşik de şube başına yazılıyor. AsilPOS'a geçiş günü seçilmemiş şubede "Bu şube için tahmini stok yok" yazıyor. Marina'nın rakamları değişmedi.

## 0.23.0 (3 Aralık 2026)

**Paraşüt: gelen iade e-faturaları**
- laffogato.net'in e-Fatura kestiği bir şirket malı iade edip iade e-faturası keserse panel onu eskisi gibi gider ve indirilecek KDV saymaz, tutarı ciroya da yazmaz. Paraşüt sayfasındaki satış iadesi notu artık açıkça söylüyor: site satışıysa siparişin sitede iade edildiğini kontrol edin (ciro ve satış KDV'si sitedeki iadeyle düşer); kafe satışıysa ciro bu belgeyle değişmez, muhasebecinizle kontrol edin.
- İade e-faturası Tedarikçiler'de kartı olan ya da panelde faturası bulunan bir firmadan geldiyse Paraşüt sayfasında ayrı bir uyarı çıkar ("Tedarikçiden N iade e-faturası geldi, gider sayılmadı"). Muhasebecinizle kontrol edin: Faturalar'a eksi tutarlı fatura yalnız mal gerçekten tedarikçiye geri verildiyse girilir (girilince uyarı kalkar); yapılacak bir şey yoksa satırdaki "Kapat" ile listeden çıkarın (yöneticiler; geri alınabilir, işlem geçmişine yazılır). Reddedilen ya da arşivlenen iade e-faturası bu uyarıda görünmez. Aynı adlı ama vergi numarası farklı firmalar ve Paraşüt'ün adı okunamayan kayıtları ("Paraşüt tedarikçisi") tedarikçi sayılmaz. Panel bu tutarı kendiliğinden hiçbir yere yazmaz; var olan kayıtlar ve rakamlar değişmedi.
- Paraşüt'te sonradan içeri alınan ya da silinip yeniden içeri alınan iade e-faturası Paraşüt sayfasında ve eşitleme özetinde artık iki kez sayılmıyor.

## 0.22.1 (3 Aralık 2026)

**İçgörüler**
- "Kâr marjı hedefin altına indi" notu artık kaç ürün olduğuna göre değil, en çok düşen marjın büyüklüğüne göre sıralanıyor: çok sayıda küçük düşüş, aynı önemdeki kasa farkı gibi notların önüne geçmiyor. Rakamlar değişmedi.

## 0.22.0 (3 Aralık 2026)

**AsilPOS kasaları**
- Bir şubenin kasası güncel sürümden iki günden uzun geride kalırsa yöneticinin zilinde uyarı çıkıyor: "Marina kasası eski sürümde (0.7.0)", güncel sürümle ve ne yapılacağıyla. Kasanın sürümünü panel kasanın kendisinden öğreniyor; bu yüzden uyarı kasalar bir sonraki güncellemeyi aldıktan sonra başlar. Tuzla ve Marina için aynı kural. Hiçbir rakam değişmedi.

## 0.21.1 (3 Aralık 2026)

**Kasa raporu (Tuzla ve Marina aynı)**
- Kasa raporunun WhatsApp metni artık her yerde aynı: Kasa sayfasındaki "WhatsApp ile gönder", Günden güne'deki WhatsApp düğmesi ve kaydettikten sonraki metin aynı yerden geliyor. Günden güne'den gönderilen metinde eksik olan "Zayi & ikram" bölümü geldi. AsilPOS günlerinde fotoğraflar "gün sonu" ve "yazarkasa Z", yazarkasanın bölümü "Yazarkasa Z raporu" diye yazılıyor (eski "banka POS" adı yerine). Rakamlar değişmedi.
- Asistan artık Tuzla'nın da 29 Kasım'dan beri AsilPOS'ta olduğunu biliyor ("Tuzla eski kasada" demiyor). Teslim defterinin açıklaması iki şubeyi de kapsıyor; e-postalarda şube adı bulunamazsa yanlışlıkla "Marina" yazılmıyor.

## 0.21.0 (3 Aralık 2026)

**Şube fiyatı**
- Şube fiyatı değiştirirken "Geçerlilik" artık üç düğmeyle açıkça seçiliyor: "Hemen", "Yarın 05:00 (4 Ara)" ve "Başka an". Gece 05:00'ten önce düğme "Bugün 05:00" der; böylece fiyatın ne zaman geçeceği yanlış anlaşılmaz. Varsayılan eskisi gibi Yarın 05:00 (gün içinde satılmış ürünün fiyatı değişmez). Fiyatlar › Şube fiyatı, ürün kartındaki şube fiyatı penceresi ve Toplu değiştir › Şube aynı seçimi kullanıyor. Hiçbir fiyat değişmedi.

## 0.20.0 (3 Aralık 2026)

**AsilPOS Uzaktan'dan fiyat**
- Asil yönetim paneli artık AsilPOS Uzaktan'dan (telefondan) gelen fiyat değişikliklerini kabul ediyor: sahip ya da yönetici bir şubedeki ürünün fiyatını "Hemen" ya da "Yarın 05:00"ten itibaren değiştirebilecek; değişiklik panele yazılır, siteye bağlı üründe önce laffogato.net'e gider, kasa fiyatı her zamanki gibi alır. Fiyat geçmişinde ve İşlem geçmişinde kimin yaptığı "Selin (Uzaktan)" diye görünür, kaynağı "Uzaktan'dan". Tuzla'da siteden gelen ürünün fiyatı hemen geçerli olur; Marina'nın kendi fiyatı olmayan ürününü de etkileyecekse önce sorulur. Bunu yapabilmek için kişinin panelde de yönetici olması gerekir. Uzaktan'daki ekran ayrı bir AsilPOS güncellemesiyle gelecek; bugün hiçbir fiyat değişmedi.

## 0.19.0 (3 Aralık 2026)

**Genel bakış**
- Genel bakış'ta yeni bir "İçgörüler" kartı var: son günlerin rakamlarından kendiliğinden çıkan kısa notlar. Her notta başlık, rakam, nedeni (nasıl hesaplandığı) ve "nereye bak" bağlantısı yazıyor; en önemli beşi görünüyor, "Tümü" ile hepsi açılıyor. Notlar: bu haftanın cirosu geçen haftaya (ve varsa geçen yılın aynı günlerine) göre, fiş sayısı ve ortalama fiş, ödenmez ve ikram oranı, kasanın art arda eksik çıkması, zayi maliyetinin ciroya oranı, personel giderinin ciroya oranı (yalnız yüzde; ad ya da maaş yazılmaz), maliyet oranı artan ve kâr marjı hedefin altına inen ürünler. Eşiği geçmeyen ya da verisi olmayan not hiç çıkmaz. Tuzla ve Marina ayrı hesaplanır; şube seçiliyken yalnız o şubenin notları görünür. Yapay zekâ kullanılmaz, rakamlar mevcut rakamlardan kurallarla çıkar; hiçbir rakam ya da ayar değişmedi.
- Bugün ekranında (yönetici) bu notların en önemli üçü kısa hâliyle görünüyor.

## 0.18.0 (3 Aralık 2026)

**Asistan (sesli ve yazılı)**
- Ayarlar'a "Asistan" bölümü eklendi: panelde konuşarak ya da yazarak soru sorulan asistanın aç / kapat ayarı (varsayılan kapalı), deneme modu (yalnız yönetici, yalnız seçilen deneme şubesi), deneme bittikten sonra kullanabilecek roller (personel hiçbir zaman), kişi başı günlük görüşme sınırı, mikrofon, bu ayın maliyeti (aylık 100 $ uyarısıyla) ve kurulumun hazır olup olmadığı. Asistan yalnız okur; maaş, ödeme, tedarikçi ayrıntısı ve kasadan çıkan para ona gitmez.
- Asistanla yapılan görüşmelerin yazısı yeni "Asistan görüşmeleri" ekranında (Ayarlar › Asistan'dan) yalnız yöneticiye görünür ve 90 gün saklanır; ses kaydı saklanmaz. Sohbet ekranı sonraki sürümde gelecek.

## 0.17.2 (3 Aralık 2026)

**AsilPOS menü geçişi**
- Şube ayarlarındaki "Menünün kaynağı" kartı kasanın yeni düğme adlarını kullanıyor: "Menüyü panelden almayı dene", "Menüyü tamamen panelden al", "Menüyü yine siteden al" (henüz güncellenmemiş kasada parantezdeki eski adlar). Kart artık güncel kasanın geçiş raporunu kendiliğinden gönderdiğini ve menüyü panelden almaya gün kapanınca kendiliğinden geçtiğini söylüyor; kasada kimsenin düğmeye basması gerekmiyor. Hiçbir ayar ya da rakam değişmedi.

## 0.17.1 (3 Aralık 2026)

**Adlar ve AsilPOS bağlantıları**
- Panelde kalan eski adlar kalktı: Yönetim konsolundaki "Asil yönetim paneline git" ve "Hesabım" yönergeleri, kasa açılışı ve kasayı serbest bırakma metinleri, sabah e-postasının alt notu, Yardım ve asistanın bilgileri artık hep "Asil yönetim paneli" diyor. Hiçbir adres, ayar ya da rakam değişmedi; kasa ve AsilPOS Uzaktan eskisi gibi çalışır.
- Panelin AsilPOS'ta gösterdiği menü yolları kasadaki ekran adlarıyla birebir aynı oldu: eski "Yönetim › Entegrasyon" yerine "Yönetim › Site ve Asil paneli", şube düzeltme için "Ayarlar ve yedek › Şube kimliği", banka gün sonu için "Yazarkasa POS › Gün sonu (banka)". Kasada artık olmayan "Eski kasa dönemini çek" düğmesi anlatımdan çıktı.
- AsilPOS'ta ürün satırındaki "Asil yönetim panelinde aç" bağlantısı artık doğrudan ürünün kartını açıyor (panelden gelen ürün ve siteden gelen ürün; şube seçimi de bağlantıyla geliyor). Panelde karşılığı olmayan site ürünü Site menüsü sayfasına, silinmiş bir ürün Ürünler listesine ve kısa bir nota düşer.
- Tarayıcı sekmesinde ve ana ekrana eklenen uygulamanın adında artık "Asil yönetim paneli" yazıyor. Siteye bağlı olmayan şubede AsilPOS'taki ekranın adı "Asil paneli" olduğu için gün sonu yönergesi iki adı da söylüyor.

## 0.17.0 (2 Aralık 2026)

**Ürünler**
- Ürün kartında yeni "Menüde" kartı: ürünü "Menüden kaldır" ile her şubede menüden çıkarabilir, "Menüye geri koy" ile geri getirebilirsiniz. Siteye bağlı üründe değişiklik önce laffogato.net'e yazılır; ürün uygulamadan, webden, masa QR'ından ve kasalardan birkaç dakikada kalkar, geri koyunca döner. Sitede ürün silinmez. Yalnız panelde olan üründe (siteye bağlı olmayan şubeler dahil) kaldırma panelde kalır ve kasalara gider. Ürün, reçetesi, fiyatı, geçmiş satışlar ve raporlar değişmez. Siteye bağlı üründe müşteriye görünen ad ve menü kategorisi de bu karttan değişir; site kabul etmezse ya da desteklemiyorsa hiçbir şey değişmez ve nedeni yazar. Menüye geri koyunca siteye bağlı ürün sitenin bütün şubelerinde yeniden satışa açılır (sitede Tükendi yapılmışsa o da kalkar); panelde Tükendi yaptıklarınız korunur. Aynı kartta "Bu şubede satılmasın" ile ürünü yalnız bir şubeden (Tuzla dahil) kaldırabilir, "Bu şubede satılsın" ile geri getirebilirsiniz; öbür şubeler etkilenmez. Ürünün satıldığı son şubede bu düğme kapalıdır: tümden kaldırmak için "Menüden kaldır" kullanılır. İki şubenin fiyatı birbirine bağlanmasın diye Tuzla'dan kaldırmadan ya da Tuzla'ya eklemeden önce öbür şube için kendi fiyatını (Fiyatlar › Şube fiyatı) girmeniz istenebilir; yalnız Marina'da satılan ürüne de artık Marina fiyatı girilebilir. Menüden kaldırılan ürün panelin QR menüsünde de görünmez. Hepsi yalnız yöneticinin ve İşlem geçmişi'ne şubesiyle yazılır.

## 0.16.0 (2 Aralık 2026)

**Panelde anlaşılır adlar**
- Panelde "Karma" gibi iç adlar kalktı. Şube ayarları › AsilPOS › Menünün kaynağı'nda düğmeler artık "Geçiş dönemine al", "Menüyü tamamen panelden al" ve "Menüyü yine siteden al" (sitesi olmayan şubede "Menüyü yine kasadan al"); satırlar "Panelde seçili olan" ve "Kasada şu an geçerli olan"; kasanın deneme raporundaki sayılar ("Panelle eşlenen", "Aynı site ürününe iki kez bağlı" gibi) kendini anlatıyor. Hiçbir ayar ya da rakam değişmedi; kasadaki düğme adları ("Panele geç", "Panele geçişi dene") kasada yazdığı gibi anılıyor.
- Çevrilemeyen ya da kısa kalması gereken sözcüklerin altı kesik çizgili: bilgisayarda üzerine gelince, telefonda dokununca (klavyede odaklanınca) iki cümlelik açıklaması açılıyor; Esc ya da başka yere dokunmak kapatır. İlk durakları: geçiş dönemi, geçiş raporu, engel (Menünün kaynağı), hesap kuralı sürümü, tek kuruş, yasal bordro (Ayarlar), sürekli stok, ilk giren ilk çıkar, ortalama maliyet, bekleyen girişler (Eldeki stok), çarpan (Paraşüt), kör sayım, devir, yazarkasa (Kasa) ve "asistan aracılığıyla" (İşlem geçmişi).
- Ayarlar › Hesap kuralı sürümü'nde sürüm seçicisi numaranın yanında ne değiştirdiğini de yazıyor ("Sürüm 2 · tek kuruş"), açıklama daha sade.
- Panel asistanı bu terimleri sorulunca ekrandakiyle aynı açıklamayı verir.

## 0.15.0 (2 Aralık 2026)

**AsilPOS**
- Marina'nın menüsünü panele geçirmenin son engeli kalktı: sitede bir şubeye özel girilen fiyat (ör. Marina'da latte 210 ₺) ve ürünün sitedeki adı artık her eşitlemede panele de yazılır; kasanın "Panele geçişi dene" raporu bu yüzden fiyat farkı göstermez. Panelde kendiniz girdiğiniz şube fiyatı ezilmez ve silinmez, Fiyatlar › Geçmiş'te olduğu gibi kalır; ürün sonradan siteye bağlandıysa kasada sitenin fiyatı geçerlidir. Site bir an boş fiyat listesi gönderse de paneldeki şube fiyatları silinmez. Sitede bir ürünün adı, kategorisi ya da sırası değişince yalnız o ürünün satıldığı şubenin kasasına haber gider; hiçbir şey değişmediyse kasaya haber gitmez. Bugün iki şube de menüyü siteden alıyor: kasada şimdilik hiçbir şey değişmez, rakamlar da değişmez.

## 0.14.1 (2 Aralık 2026)

**Personel ve hesap kuralı**
- Hiçbir rakam değişmedi. Hesap kuralı sürümü 3'te personel gideri yıl içinde biriken matrahla hesaplandığı için, sürüm 3'teki bir ay Dönem kapanışı'yla kapandıktan sonra Maaşlar'da o ayın personel rakamını değiştirecek kayıt (işe başlama ayı, bitiş ayı, şube, çalışma türü, kapanmış aya ya da öncesine dokunan maaş, yeni kişinin kapanmış aydan başlaması, eski bir maaş değişikliğini geri almak) artık kaydedilmez: hangi ayın kapalı olduğu ve ne yapılacağı yazar (maaşı kapanmış aydan sonraki bir aydan itibaren girin ya da önce dönemi açın). Kapanmış ayın rakamını değiştirmeyen kayıt (ör. asgari ücretli kişinin işe başlama ayını düzeltmek) eskisi gibi kaydedilir. Kapanmış ay sürüm 1 ya da 2'deyse her şey eskisi gibi. Gelir-gider'in "işe başlama ayı boş" uyarısı da kapanmış sürüm 3 ayı değişecekse önce dönemin açılmasını söylüyor.
- Ayarlar › Hesap kuralı sürümü'nde sürüm 3 seçilince çıkan açıklama artık personel giderinin yasal bordroya göre değişeceğini söylüyor (kişi başı aylık yüzlerce lira, yüksek maaşlarda daha fazla); eskiden "kuruş düzeyinde değişir" yazıyordu. Sürüm 2'deki bir aydan sürüm 3'e geçerken öteki tutarların değişmediğini söylüyor. Sürüm 2'nin açıklaması aynı.
- Maaşlar'da sürüm 3 ayında işçi kesintileri "SGK, işsizlik, gelir ve damga vergisi" diye yazıyor; SGK oranları bölümü o ay oranların değil bordro kuralının kullanıldığını söylüyor ve sürüm 3 ayına oran girmeyi önermiyor.

## 0.14.0 (2 Aralık 2026)

**AsilPOS**
- Panelde yaptığınız menü değişikliği (fiyat, ad, ürün, kategori, menüden kaldırma) kasaya artık dakikalar içinde gelir (menüsünü panelden alan şubelerde): panel değişikliği kaydeder kaydetmez siteye (Tuzla ve Marina) haber verir, kasa bunu görüp menüyü en geç bir buçuk dakikada çeker. Eskiden kasa ancak 10 dakikada bir soruyordu. AsilPOS Uzaktan anahtarı Vercel'e girildiğinde sitesi olmayan şubelerde de aynı hız Uzaktan üzerinden gelir. Site ya da Uzaktan o an yanıt vermese de kaydınız etkilenmez.

## 0.13.0 (2 Aralık 2026)

**Personel ve hesap kuralı**
- Hiçbir rakam değişmedi. Ayarlar › Hesap kuralı sürümü'nde sürüm 3 seçilirse, seçilen aydan itibaren personel gideri yasal bordrodan hesaplanır: tam zamanlı çalışanın brüt maaşı ve işveren payı gelir vergisi (yıl içinde biriken matrahla), asgari ücret istisnası, damga vergisi ve yılın SGK oranlarıyla bulunur; Gelir-gider ve Maaşlar aynı tutarı gösterir. O aylarda Maaşlar › SGK oranları "bordro kuralından" yazar ve değiştirilemez. Asgari ücretin üstündeki maaşlarda personel gideri yükselir. Kapanmış aylar ve sürüm 3'ten önceki aylar değişmez. Sürüm 3 henüz hiçbir ayda seçili değil.

## 0.12.1 (2 Aralık 2026)

**Ayarlar**
- Ayarlar › Hesap kuralı sürümü'ndeki açıklama düzeltildi: "Muhasebe paketi bu kurala henüz geçmedi" yazıyordu; muhasebe paketi ve çalışma kitabı 0.8.3'ten beri Gelir-gider'in yuvarlanmış tutarlarını kullanıyor. Rakam değişmez.

## 0.12.0 (2 Aralık 2026)

**Stok**
- Bekleyen girişler'de ve Paraşüt'te hammaddeye bağlanmamış ya da çarpanı şüpheli fatura kalemine yapay zekâ öneri veriyor: hangi hammadde, kolinin kaç birim olduğu, birim fiyat ve ne kadar emin olduğu ("Öneri: Yenilebilir bardak, 1 Koli = 150 adet, birim 21,00 ₺/adet · güven yüksek"). Önce ucuz model sorulur, emin değilse bir kez güçlü model. Siz "Uygula" demedikçe hiçbir bağlantı, fiyat ya da stok değişmez; "Uygula" Paraşüt'teki "Bağla" ile aynıdır, fiyat çok değişirse Fiyat onayı'na düşer. "Hepsini tara" bekleyen kalemleri sırayla sorar; aynı kalem ikinci kez sorulmaz, ücret yazmaz. Günlük sınırı ve bu ayki tutarı Ayarlar › Fotoğraftan okuma'da; oradaki "Fatura kalemi önerisi" anahtarıyla kapatabilirsiniz.

## 0.11.0 (2 Aralık 2026)

**Stok**
- Eldeki stok'ta her malzemenin yanında artık ortalama maliyet (elinizdeki partilerin ortalaması) ve son giriş fiyatı yazıyor. Stok yine en eski partiden düşüyor; ortalama yalnız bilgi için.
- Sayım yarım kaldıysa sürekli stoğu başlatırken "Kasım 2026 sayımı 65 / 109 kalem; kalanlar boş" yazıyor (eskiden yanıltıcı bir ileti çıkıyordu). Yönetici geçmiş ayın sayımı için "Kalan kalemleri 0 say" diyebilir (bu ayın sayımı ay sonunda yapıldığı için bu ay sıfırlanmaz); yanlışsa sürekli stok başlamadan "Boşa döndür"le geri alınır.
- Hiçbir reçetede geçmeyen ama sayılmış malzemeler (satışla düşmezler) Eldeki stok'ta ayrı bir uyarıyla listeleniyor.
- Eldeki stok'ta "Faturaları şimdi çek" düğmesi var: günlük otomatik çekimi beklemeden faturaları alır (arka arkaya en az 2 dakika arayla).
- Şube ayarlarında yeni "Faturayla stok girişi" anahtarı: faturalar stoğa kendiliğinden girsin ya da girmesin. Kapatırsanız kapalıyken gelen faturalar (kendi tarihleri daha eski olsa bile) "Stoğa ekle bekliyor" diye bekler, siz tek tek ya da toplu eklersiniz. Anahtar seçtiğiniz günden itibaren geçerli; önceki girişler olduğu gibi kalır. Anahtar en çok 60 kez değiştirilebilir. Faturası olmayan şubede bu kart görünmez.
- Yeni "Geçmiş dönem" ekranı: iki tam sayım arasında (örneğin Ekim ve Kasım) başlangıç stoğu, faturayla gelen, satışla giden ve sayılan stoğu karşılaştırıp farkı miktar ve TL olarak gösteriyor. Hiçbir rakamı değiştirmez; Gelir-gider ve kapalı aylar aynı kalır. Siteye bağlı şubede kasadan geçmeyen online siparişler bu raporda düşülmez; ekran bunu söyler.
- Stok sayımı ekranında bu ayın sayımının ay sonunda yapıldığı, anlık stoğun Eldeki stok'ta görüleceği söyleniyor; "Geçen aydan doldur" düğmesinin ne yaptığı yazılı (boş satırlara geçen ayın miktarını yazar, kaydetmeden hiçbir şey değişmez).

## 0.10.0 (2 Aralık 2026)

**Şubeler**
- Bir şube seçiliyken ödemeler, faturalar, tedarikçi bakiyeleri, nakit planı ve stok değeri artık yalnız o şubeninkini gösteriyor; bütün işletmeye ait kayıtlar (ortak ödeme, fatura, gider, sabit gider ve yatırım) listeye ve toplama girmiyor, yerinde "N işletme geneli kayıt · Tümü'de" diye tek satır not çıkıyor. Hesabım'daki "İşletme geneli kayıtlar" ayarını "Tutarla göster"e alırsanız eskisi gibi görünür; Tümü seçiliyken hiçbir şey değişmedi ve şubenin kârı iki durumda da aynı. Muhasebeci hesabı dahil bütün ekranların varsayılanı "yalnız seçili şube" oldu; daha önce kendi tercihini kaydetmiş hesaplar değişmedi. Ayrıca şube seçiliyken İşlem geçmişi, Son gönderimler, zilin kapalı gün satırları ve sayım uyarısı yalnız o şubeninkini gösteriyor, Tutarlılık bulguları yerine "N bulgu · Tümü'de" notu çıkıyor ve sabah e-postası şubeye bağlı alıcıya yalnız kendi şubesinin ödemelerini ve faturalarını gönderiyor (ortak olanlar bütün işletmeye giden e-postada). Soldaki şube seçicinin altında, bir ekran firma geneline alınmışsa "N ekran firma geneli · Hesabım" yazıyor.

## 0.9.0 (2 Aralık 2026)

**Eski kasa**
- Eski kasanın ürün satış listesini dosyayla ya da yapıştırarak yükleme (Satışlar), Ayarlar'daki "Eski kasa geçmişi" içe aktarma
  ekranı ve Site menüsündeki "Eski kasa adları" aracı kaldırıldı; Satışlar'da yerlerinde "Eski kasa listesi salt okunur" notu
  var. Daha önce yüklenen aylar ve içe aktarılan günler olduğu gibi duruyor ve okunuyor; hiçbir rakam, kasaya giden veri ve
  kayıt değişmedi, hiçbir şey silinmedi. Yardım ve belgeler buna göre güncellendi.

## 0.8.4 (2 Aralık 2026)

**Giderler, ödemeler ve şubeler**
- Tümü seçiliyken eklenen gider, sabit gider, yatırım ve ödeme artık hangi şubenin olduğunu soruyor (işletme geneli yalnız siz seçerseniz yazılıyor); tek şubeli işletmede kayıtlar o şubeye yazılıyor. Paraşüt'ten gelen yeni faturada tedarikçinin şubesi önce geliyor. Ayarlar'a "Açılış öncesi kayıtlar" eklendi: ikinci şube açılmadan önce şubesiz kalmış kayıtları tek tek görüp ilk şubeye toplu atayabilir, dilerseniz Geri al diyebilirsiniz; Tümü'nün rakamı değişmiyor. Kasadan çıkan harcamaların şubesi kasanın şubesine eşitlendi. Açılış öncesi listesinde, açılış ayında başlayan ya da tarihi olmayan kayıtlar işaretsiz geliyor, nedeni yanlarında yazıyor. Giderler'de açık kalmış bir pencerenin sayfaya dönünce başka kaleme ait bilgiyle görünme ihtimaline karşı pencereler sayfadan çıkınca kapanıyor ve alanları birbirine karışmıyor; bu sorunun nedeni gerçek ekranda yeniden üretilemedi, bu yüzden tam çözüldüğünü söyleyemiyoruz, tekrar görürseniz bildirin.

## 0.8.3 (2 Aralık 2026)

**İç düzenleme; rakam değişmez**
- Muhasebe paketi ve Excel çalışma kitabı toplamlarını artık ekranla aynı yerden alıyor: ileride bir ayda kuruş kuralı (hesap kuralı sürümü 2) seçilince bu iki dosya da o ayda ekrandakiyle kuruşu kuruşuna aynı kalacak; bugün hiçbir ayda sürüm 2 seçili olmadığı için hiçbir rakam değişmedi.

## 0.8.2 (2 Aralık 2026)

**Eski kasa**
- Eski kasa döneminin günleri artık eski programın adı yerine sade bir dille, "Eski kasa" diye görünüyor; Kasa'daki gün
  ayrıntısı "Eski kasa kaydı" ve "Panelde yazılan rapor" olarak ikiye ayrıldı. Eski kayıtla rapor arasındaki "farklı" uyarıları ve
  karşılaştırma bölümü kalktı. Muhasebe paketindeki Z sütunlarının başlığı "Kasa Z no" ve "Kasa Z toplamı" oldu. Rakamlar aynı.

## 0.8.1 (1 Aralık 2026)

**İç düzenleme; Ayarlar'da sürüm 2 seçilmedikçe rakam değişmez**
- Hesap kuralı sürümü bölümüne ilk kural geldi: sürüm 2, "tek kuruş" kuralı. Sürüm 2 seçilen aydan itibaren Gelir-gider'deki her
  tutar kuruşa yuvarlanır, satırların toplamı ile toplam ve kâr her zaman tutar, "Tümü" şubelerin toplamıyla aynı çıkar ve
  kartsız ayda Satışlar'daki komisyon Gelir-gider'deki komisyona eşit olur. Açık ayda fark hücre başına en çok yarım kuruştur
  (kârda birkaç kuruş); yalnız kartsız ayda, kartlı oran kasa raporundan gelip ciro elle yazılmışsa komisyon birkaç on
  kuruş oynayabilir; kapanmış aylar değişmez. Şimdilik hiçbir ayda sürüm 2 seçilmedi, yani bugünkü hiçbir rakam değişmedi.
  Muhasebe paketi bu kurala henüz geçmedi; sürüm 2'yi o duyurulana kadar seçmeyin.

## 0.8.0 (1 Aralık 2026)

**Stok**
- Faturalar artık stoğa kendiliğinden girer: sürekli stoğu açık şubede, şubenin faturalarında hammaddeye bağlı kalemler
  başlangıç gününden itibaren, faturanın kendi gününde ve kendi birim maliyetiyle yeni parti olarak girer. İade faturası
  stoktan düşer. Faturanın şubesi sonradan değişirse stok eski şubeden çıkar, yenisine girer. Eldeki stok ekranı artık
  başlangıç, giren, düşen ve eldeki miktarı yan yana yazar; malzemenin hareket geçmişinde girişin hangi faturadan
  geldiği görünür.
- Stoğa giremeyen her şey "Bekleyen girişler"de nedeniyle listelenir: hammaddeye bağlı olmayan kalem, şubesi seçilmemiş
  fatura, onay bekleyen çarpan, henüz okunmamış e-fatura kalemleri, kalemi olmayan elle girilmiş fatura ve birimi çevrilemeyen
  kalem. Çözülünce (bağlayınca, şubeyi seçince, onaylayınca) kalem kendi gününe girer; yeniden bir şey yazmanız gerekmez.
  Başlangıçtan önceki tarihli fatura sonradan gelirse stoğa girmez (mal sayımda zaten sayılmıştı), bilgi olarak yazar.
- Gelir-gider, Stok sayımı tutarları ve kapalı aylar değişmez.

## 0.7.0 (1 Aralık 2026)

**İç düzenleme, rakam değişmez**
- Ayarlar'a "Hesap kuralı sürümü" bölümü geldi (yalnız yönetici görür). İleride bir hesap kuralı rakamı değiştirecekse yalnız
  açık aylardan itibaren uygulanabilsin diye hazırlık: sürüm "şu aydan itibaren" girilir, geriye dönmez, kapanmış aya girilmez.
  Şimdilik hiçbir hesap bu sürüme bakmıyor; ekrandaki, dışa aktarılan ve kapanmış aylardaki hiçbir rakam değişmez.

## 0.6.0 (1 Aralık 2026)

**Stok**
- Eldeki stok artık satışla düşer: sürekli stoğu açık şubede AsilPOS gün sonunun satışları, satış günündeki reçeteyle (fire
  payı dahil, ürüne özel fire varsa o) stoktan en eski partiden düşer; zayi, ikram, hazırlanıp iptal edilen kalemler ve
  kasadan geçmeyen online siparişler de düşer. Ekranda her malzemenin başlangıcı, düşeni ve eldeki miktarı yan yana;
  malzemeye dokununca gün gün hareket geçmişi ve kalan partiler açılır.
- Ürüne bağlanmamış ya da reçetesi boş satışlar "Bekleyen satışlar"da listelenir; Satışlar'da bağlanınca ya da reçete
  yazılınca geçmiş günleriyle birlikte düşer. Hizmet ve "eski ürün" satırları düşmez. Gün sonu gelmeyen günler uyarı olarak
  yazar.
- Sayımdan sonra birimi başka aileye çevrilen (ör. gr'dan adet'e) malzeme "Yeniden sayılmalı" der ve düşüşü bakiyeye
  karışmaz. Faturalar henüz stoğa girmez (sonraki sürüm). Gelir-gider ve Stok sayımı değişmez.

## 0.5.1 (1 Aralık 2026)

**İç düzenleme, rakam değişmez**
- Kuruşa yuvarlama artık tek yerde (para yuvarlamasının ortak kuralı: yarım kuruş sıfırdan uzağa). Gelir-gider, POS komisyonu ve
  bordro bu ortak kuralı kullanır; ekrandaki, dışa aktarılan ve kapanmış aylardaki hiçbir rakam değişmez. Ayrıca yeni bir
  yuvarlama kopyası eklenirse kontrol testi hata verir.

## 0.5.0 (1 Aralık 2026)

**Stok**
- Sürekli stok başlıyor: Stok sayımı › Eldeki stok'ta yönetici her şube için "Sürekli stoğu başlat"a basar; başlangıç
  şubenin en son tam sayımıdır (Kasım sayımıyla başlayan defter 1 Aralık'tan yazar), daha eski ay seçilemez ve başlangıçtan
  önceki hiçbir şey değişmez. Açılış değeri şubenin Stok sayımı tutarıdır; Tuzla ve Marina ayrı tutulur. Bu sürümde eldeki
  stok başlangıç sayımıdır; satışların reçeteye göre düşmesi ve faturaların stoğa girmesi sonraki sürümlerde gelir.
  Gelir-gider ve Stok sayımı değişmez. "Durdur" defteri kapatır, hiçbir kayıt silinmez.

## 0.4.0 (1 Aralık 2026)

**Sitesi olmayan şube**
- Sitesi (laffogato.net, uygulama) olmayan bir şube seçiliyken Ürünler'de Site menüsü düğmesi ve ürünlerin site işareti,
  ürün kartında site kartı ve "Müşteri menüsünde" satırları, Yeni ürün'de "Müşteri menüsünde de göster", Siparişler'de
  siparişler ve Tükenenler görünmez; bildirimlerde site sözü geçmez. Tuzla ve Marina seçiliyken her şey eskisi gibi.
- Böyle bir şubede başka şubelerle ortak olan ürünler "Ortak" işaretiyle görünür; fiyatını ya da menü durumunu
  değiştirince bildirim ve onay penceresi değişikliğin öbür şubelerde de geçerli olduğunu söyler.
- Yönetim konsolundan yeni açılan sitesiz şubenin menüsü baştan Asil yönetim panelinde tutulur (Menünün kaynağı: Asil
  yönetim paneli). Kasası henüz kurulmamış sitesiz şube de Şube ayarları › Menünün kaynağı'ndan kasa raporu beklemeden
  panele alınabilir; kasası kurulu şube eskisi gibi.
- Kasa kurulurken panel kasaya şubenin siteli olup olmadığını ve menünün kaynağını da söyler (bugünkü kasalar bu bilgiyi
  dikkate almaz; kasanın yeni sürümü kullanacak).

## 0.2.1 (1 Aralık 2026)

**Muhasebe**
- Muhasebeci paketinde faturaların KDV'si düzeldi: KDV'si yazılmamış faturalarda (içe aktarılanlar, tutarı panelde
  değiştirilenler) KDV 0 görünüyordu; artık ödenecek tutardan KDV hariç tutar çıkarılarak bulunur, faturada KDV yazıyorsa o
  kullanılır (iade faturalarında her zaman ödenecek tutardan bulunur). Paket ile Dışa aktar dosyasının Faturalar sekmesi aynı rakamı gösterir. Daha önce e-postayla gitmiş paketler
  eski rakamla kalır; geçmiş bir ayın paketi yeniden indirilince doğru KDV çıkar. Gelir-gider ve kâr değişmez.

## 0.2.0 (1 Aralık 2026)

**Menü ve şubeler**
- Şube ayarları › AsilPOS › Menünün kaynağı: şubenin menüsünün kasada nereden geldiği (site, karma, panel) ve kasanın "Panele
  geçişi dene" raporu burada görünür. Rapor engel gösteriyorsa panele geçiş reddedilir; hiçbir şubenin kaynağı kendiliğinden
  değişmez.
- Yeni üründe ve ürün kartında "hangi şubede satılacak" seçilir; bir şubede satılmayan ürün o şubenin menüsüne girmez.
- Marina için Müşteri menüsünde de göster seçeneği ve siteyle şube üyeliği: panel, şube satırlarını sitenin söylediğine
  göre günceller (şube üyeliğini site belirler, panel onu izler).
- Sitede menüden kaldırılmış bir ürünü açmak ya da satışa almak istenince panel kendi cümlesiyle söyler; "Bağlantıyı kaldır"
  demez, böylece ürünün site bağı ve fiyat geçmişi yanlışlıkla kopmaz.

**Ayarlar ve bordro**
- Ayarlar ay bazlı: KDV, POS komisyonu, fire payı, yemek kartı ve SGK oranları "şu aydan itibaren" ya da "yalnız bu ay"
  kaydedilir; geçmiş aylar yeniden hesaplanmaz. Ay bazlı değişiklikler listelenir, yanlış olan kaldırılır, "Geri al" kayıttan
  önceki duruma döner.
- 2027 bordro ve stopaj oranları girildi (SGK, damga vergisi, kira ve serbest meslek stopajı). Henüz açıklanmamış değerler
  (asgari ücret, gelir vergisi tarifesi, SGK tavanları) için Ayarlar, Maaşlar ve Nakit planı "2027 değeri henüz girilmedi
  (2026 ile hesaplanıyor)" der.
- İşveren SGK uyarısı ve Maaşlar'ın "kapalı aylar" cümlesi aynı ayları okur; kapalı bir ay için "açık" denmez.

**AsilPOS ve ModPOS**
- Kasa, gün sonu alındıktan sonra yazarkasa fişinin fotoğrafını (Marina'da Pavo, Tuzla'da Beko) kasa bilgisayarından da
  gönderebilir; fotoğraf günün raporunda "AsilPOS'tan" etiketiyle görünür.
- ModPOS geçmişi: ModPOS dönemi kasaya kendiliğinden iner (gün gün ödeme türleri, ay ay ürünler); Kasa raporunda içe
  aktarılan ModPOS günleri gün gün görünür ve önceki aylar seçilebilir. İçe aktarılan ModPOS günü kasaya giden dönemde esas
  alınır. ModPOS'un canlı bağlantısı kalktı, geçmiş kaldı.
- Tuzla'nın Beko yazarkasası gün sonunda tanınır.
- Paraşüt erişim anahtarını site, Asil yönetim panelinden imzalı istekle alır.

**Satışlar**
- Satışlar › Ürünle eşleştir: eşleştirince ne olacağını anlatan "i" düğmesi, menüde olmayan satır için "Yeni ürün aç",
  siteye bağlı şubede "Panelde ürün aç (siteden)" ve "Eski ürün: tahmini maliyetle bırak" (satır eşleşmeyen sayısından
  düşer, "Eşleşmeyi kaldır" geri alır).

**Sürüm**
- Sürüm Ayarlar sayfasının en altında görünür; sürüm notları bu dosyada tutulur.
