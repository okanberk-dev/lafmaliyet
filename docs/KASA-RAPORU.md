# Gün sonu kasa raporu

Ekran: **Kasa raporu** (`/panel/kasa`; iki rolün menüsünde de üst düzeyde, tek tıkla).
Personel her akşam kapanışta eski kasadan Z raporunu alır, banka POS'tan
(yazarkasa) mali Z raporunu alır, kasadaki nakdi sayar ve buraya girer. İki Z ayrı bölümdür: **Eski kasa Z raporu** ve
**Yazarkasa Z raporu** (24 Kasım 2026'ya kadar adı "Banka POS Z raporu (yazarkasa)"; aynı cihaz). Telefonda iki rolün de alt menüsünde **Kasa**; günün kasa işi **Bugün** ekranında da satır olarak
görünür ([BUGUN.md](BUGUN.md)).

## Personel ne girer

| Bölüm | Alanlar |
|-------|---------|
| Eski kasa Z raporu | Toplam satış, nakit, kredi / banka kartı; varsa yemek kartı, online, diğer (Kenya mağazasında içindeki [mobil para](#mobil-para) ayrıca); ödenmez / ikram (ciro dışı); indirim, Z no ve fiş sayısı (isteğe bağlı). Ya da eski kasa Z raporunun fotoğrafını çekin: rakamlar dolar |
| Kasa (nakit) | Açılış (önceki raporun ertesi güne devrinden kendiliğinden dolar), akşam sayılan nakit, gün içinde kasadan çıkan (harcama, teslim; gün içinde girilen satırlardan dolar) ve neye çıktığı, **gün içinde kasaya giren** (nakit satış dışında çekmeceye konan: bozuk para, nakit tahsilat, nakit bahşiş), sayımdan sonra teslim edilen ve **kime** teslim edildiği ([Teslim defteri](#teslim-defteri)), **kasayı sayan** (gönderen değilse listeden seçilir). Kör sayım açık şubede sayılan nakit önce kilitlenir ([Kör sayım](#kör-sayım)) |
| Yazarkasa Z raporu | Banka POS'tan (yazarkasa) alınan mali Z: üstünde Z RAPORU ve KDV dökümü yazar; banka gün sonu fişi değil. Fotoğraf ve dört alan: **Günlük toplam** (NET SATIŞ ya da TOPLAM satırı), **Z no** (Z NO / Z SAYAÇ, fiş no değil), **Nakit**, **Kredi kartı** (K.KARTI satırı; altındaki banka satırları değil). **Ayrıntılar** kutusunda: yemek kartı, diğer, toplam KDV, KDV dökümü (%10 ve %20'nin KDV dahil toplamı ve KDV'si; %1 yalnız okunduysa ya da yazılıysa), fiş sayısı ve **Banka gün sonu** (bankanın ayrı gün sonu fişi varsa neti; yedek). Bölüm isteğe bağlı (aşağıda [Yazarkasa Z raporu](#yazarkasa-z-raporu)) |
| Not | Fark varsa nedeni (bozuk para, iade, yanlış fiş…) |

### Ekranın düzeni (telefon önce)

Sahibin isteği ve ekran incelemesi (24 Kasım 2026): personelin boş formu iPhone'da 6,7, yöneticinin AsilPOS'tan dolu
formu 12,6 ekrandı. Kurallar aynı kaldı (kör kasa, yazarkasa karşılaştırması, kapalı gün, geç rapor, AsilPOS günü),
yalnız düzen ve metin sadeleşti (`src/app/panel/kasa/cash-form.tsx`, `page.tsx`):

- **Sıra.** Eski kasa gününde yeni raporda: Gün içinde kasadan çıkanlar, **Zayi & ikram** (tek satır, formdan önce: metni
  "raporu göndermeden ekleyin" der), **Fiş fotoğrafları**, eski kasa Z, Kasa (nakit), Yazarkasa Z, Sonuç. Gönderilmiş
  raporda rapor kartı en üstte. AsilPOS gününde personelin tek işi olan **Gün sonu fotoğrafı** kartı en üstte;
  yöneticide de formdan önce (Yazarkasa kartı fotoğrafın o karttan eklendiğini söyler).
- **Fiş fotoğrafları tek kartta.** Eski kasa Z'sinin ve yazarkasa Z'sinin seçicisi formun başında, aynı kartta iki
  bölüm. AsilPOS gününde eski kasa Z bölümü yok; gün sonu geldiyse yazarkasa fişi yalnız **Gün sonu fotoğrafı** kartından
  eklenir (formda ikinci seçici çizilmez).
- **Katlı alanlar.** Eski kasa Z'nin yemek kartı, online, diğer, ödenmez / ikram, indirim, fiş sayısı ve Z no'su
  **Diğer ödemeler ve Z ayrıntısı** altında; başlıkta dolu olanların özeti ("Z no 11 · İndirim 90 ₺ · 26 fiş").
  Turuncu, hata ya da ödeme türleri Z'yi tutmuyorsa kendiliğinden açılır. Geç raporda Z no zorunlu, katın dışında.
  Yazarkasa'nın **Ayrıntılar**'ı yöneticide de kapalı gelir. Gönderimde hatalı ilk alan kapalı bir katın içindeyse kat
  açılır, sayfa alana gider ve odak oraya düşer; bildirim alanın adını söyler ("Yemek kartı: Geçerli bir tutar yazın").
- **Tek satırlık ipuçları.** "isteğe bağlı" eski kasa alanlarında alanın içinde (yer tutucu); fişteki satırın adı ("NET
  SATIŞ / TOPLAM satırı", "K.KARTI satırı") yazarkasa alanının yer tutucusunda. Yazarkasanın Günlük toplam ve Kredi
  kartı alanlarında doğruluk ipucu alanın altında kısa satır ("İsteğe bağlı; en büyük rakam (KÜMÜLATİF) değil",
  "İsteğe bağlı; altındaki banka satırları değil"): yer tutucu alan dolunca kaybolur. AsilPOS'tan dolan alanlara rozet basılmaz
  (bant söyler); fotoğraftan dolan alan "Fotoğraftan" rozetini taşır, AsilPOS'tan farklı olan turuncu kalır.

### Kasa (nakit) ve sonuç çubuğu

- **Kasa (nakit).** "Neye çıktı" fişlerden gelen kalemlerle yetinildiğinde gizli (adları kendiliğinden yazılır); elle
  yazılan çıkışta, adlar değiştirildiyse ya da fişlerin toplamının üstüne elle tutar eklendiyse görünür; fişlerden
  fazlası varken personelde zorunlu ([fişsiz çıkış](#gün-içinde-kasadan-çıkanlar)). Sayımdan sonraki alanın adı **Sayımdan sonra teslim** ("Gün içinde çıkan"ın ipucunda "teslim" geçmez).
  **Kasayı sayan** tek satır: "Kasayı sayan: Ayşe (siz) · Değiştir"; başkası saydıysa seçici açık.
- **Sonuç çubuğu.** Telefonda Sonuç kartı ekranın altındayken alt menünün üstünde fark ve **Gönder** durur (öneride
  ve geç raporda **Onaya gönder**, gönderilmiş raporun düzenlenmesinde **Güncelle**); klavye açıkken ve Sonuç kartı
  göründüğünde gizlenir. Çubuk varken bildirimler üstte çıkar (çubuğu örtmez). Fark varken not boşsa ilk gönderim nota götürür ("750 ₺ eksik:
  nedenini nota yazın"); not zorunlu değil, yeniden basınca gönderir. Açılış devirle tutmuyorsa not eskisi gibi zorunlu.

### Taslak ve sayfadan ayrılma

- **Taslak ve ayrılma uyarısı** (denetim 25 Kasım 2026, bulgu 87; `src/lib/cash-draft.ts`, stok sayımının deseni):
  yazılanlar bu cihazda taslak olarak durur (`laf:kasa-taslak:{şube}:{gün}`; yalnız değiştirilen alanlar, kasayı sayan ve
  formda yüklenen fotoğrafların kimlikleri). Z fişi çekilirken telefon sekmeyi yeniden yüklese, sayfa kapansa ya da
  bağlantı gitse form yeniden açılınca bant çıkar: "Bu cihazda gönderilmemiş kasa raporu var" · **Geri yükle** / **Sil**
  (başkası yazdıysa adı: "Ayşe bu cihazda …"; kayıtlı raporda Geri yükle Düzenle'yi açar). Ortak telefonda personel
  yalnız kendi yüklediği fotoğrafı geri alır (sunucu başkasınınkini bağlamaz); başkasının fotoğrafı varsa bant ve
  bildirim "Başkasının yüklediği 2 fotoğraf geri yüklenmez; yeniden çekin." der (`restorableDraftPhotos`; yönetici
  hepsini alır). Taslak şube ve gün başınadır
  (Tuzla'nın taslağı Marina'nın, dünkü bugünkü formda önerilmez) ve raporun sürümüne bağlıdır (arada rapor gönderildiyse
  ya da düzeltildiyse önerilmez, eski rakam yenisinin üstüne yüklenmez). Gönderilince (rapor, düzeltme önerisi, geç
  rapor), **Sil**'le, Düzenle'den **Vazgeç**'le ve başka güne ya da şubeye geçerken silinir; 14 günden eski günlerin
  taslakları form açılınca temizlenir. Yazılanlar varken sayfadan çıkmak (menü, alt çubuk, gün çipi, şube seçici,
  sayfayı kapatma) önce sorar: "Gönderilmemiş kasa raporu var". Pencerenin metni hedefe göredir (`leaveDialogText`):
  başka güne ya da şubeye geçerken "… bu taslak silinir" ve kırmızı **Taslağı silip geç**; Zayi & ikram, Bugün gibi başka
  bir sayfaya giderken "Bu cihazda kalır; sayfaya dönünce geri yükleyebilirsiniz" ve nötr **Sayfadan çık**. Yöneticinin
  Onaylar'daki "Düzeltip onayla"sı taslak tutmaz; düzenlenemeyen raporda (kör kasa, kilitli gün) taslak yok.

### Gönderilmiş rapor ve gün görünümü

- **Gönderilmiş rapor.** Kartın üstünde fark (bir kez; başlıktaki rozet kalktı; AsilPOS gününde personele fark yerine
  "Gün sonu alındı", açılış ve sayılan da yok: [kör kasa](ASILPOS.md#gün-sonu-otomasyonu-22-kasım-2026)), e-posta durumu ve eylemler; satır
  satır döküm **Rapor dökümü** altında katlı ("Z 18.450 ₺ · nakit 6.200 ₺ · sayılan 6.400 ₺"). Açılış ya da ertesi
  günün açılışı devirle tutmuyorsa ya da yöneticinin dikkat etmesi gereken bir şey varsa açık gelir ve özet onu söyler
  ("… · Z tutmuyor · Yazarkasa tutmuyor"): ay listesinin rozetleriyle aynı kural (`src/lib/cash-attention.ts`;
  fotoğraftan ya da AsilPOS'tan farklı, fişsiz çıkış, Z tutmuyor, kart farkı, yazarkasa tutmuyor).
- **Yöneticinin gün görünümü** (`?gun=`): ayın listesi ve rapor ayarları yok (**Günden güne** ile dönülür). AsilPOS
  gününün Pavo kart karşılaştırması ve AsilPOS gün sonu dökümü **Ayrıntı** altında katlı; Pavo farkı varsa,
  karşılaştırılamadıysa ya da AsilPOS'un dökümünde hassas işlem varsa (günü düzeltti, ödeme iptali) açık gelir ve özet
  söyler ("… · AsilPOS düzeltti · 2 ödeme iptali").
- **Dil.** Aynı cihaz tek adla: **Yazarkasa Z raporu** (fotoğrafın türü "Yazarkasa Z"). Düz Türkçe: "Fiş AsilPOS'la
  aynı / AsilPOS'tan farklı", "Fiş fotoğrafı yok", "Açılış devirden farklı" (ok ve ≠ işaretleri yerine).

### Formun hesapladıkları ve kim ne zaman düzeltir

Yazarken hesaplananlar:

- **Olması gereken nakit** = açılış + nakit satış + gün içinde giren − gün içinde çıkan (`computeCash`; form, döküm,
  e-posta, WhatsApp, düzeltme ve geç rapor istekleri, AsilPOS'tan doldur ve Claude bağlantısı aynı hesabı kullanır)
- **Kasa farkı** = sayılan − olması gereken. 1 ₺'nin altı "tutuyor", eksi **eksik** (kırmızı), artı **fazla** (turuncu).
- **Ertesi güne devir** = sayılan − teslim edilen. Ertesi günün açılışı buradan dolar.
- **Kart farkı** = yazarkasanın kredi kartı (yoksa banka gün sonu) − eski kasa kart. Yazarkasa bölümünden önceki
  raporlarda bugünkü gibi banka POS − eski kasa kart.
- **Z kontrolü**: ödeme türlerinin toplamı Z toplamından farklıysa uyarı çıkar (yanlış yazılmış tutar).
- **Yazarkasa Z'si**: kendi içinde tutuyor mu (oranlar ve ödemeler günlük toplamı, oranların KDV'si toplam KDV'yi
  tutuyor mu; Z no önceki yazarkasa Z'sinden büyük mü) ve kartı eski kasayla aynı mı. Personel yalnız bu ikisini görür;
  eski kasa ile yazarkasanın toplam, nakit, yemek kartı ve banka gün sonu karşılaştırması yalnız yöneticide
  ([Yazarkasa Z raporu](#yazarkasa-z-raporu)).

**Gün içinde kasaya giren** çoğu gün yoktur: alan tutarı varken (kayıtlı raporda da), AsilPOS'tan dolunca ya da
**Kasaya giren ekle**'ye basınca görünür (ipucu: "Satış dışı: bozuk para, tahsilat, nakit bahşiş").
Varsa dökümde, e-postada ve WhatsApp'ta nakit satışın altında "+ Gün içinde giren" satırıdır. Gün içinde çıkan gibi
kasa alanıdır: ertesi gün değişirse onaya gider ([Sonradan düzeltme](#sonradan-düzeltme-ve-silme-isteği)). Alan 26 Ekim
2026'da geldi (`cash_reports.cash_in`, varsayılan 0): önceki raporlar ve önceki sürüm kopyaları 0 sayılır, ilk
düzeltmede "Gün içinde giren" değişmiş görünmez.

Gece 05:00'e kadar kapanan gün bir önceki güne yazılır. Personel bugünün ve dünün raporunu girer ya da düzeltir;
ertesi günün raporu girildikten sonra bir raporu (ve o günün kasadan çıkanlarını, fotoğraflarını) yalnız yönetici
düzeltir, çünkü ertesi günün açılışı onun devrine dayanır: "Ertesi günün raporu girildi; düzeltme için yöneticiye
yazın." Unutulan dünü sonradan girmek serbesttir. Daha eski bir günü yalnız yönetici açar. Rapor yeniden gönderilince
"güncellendi" diye işaretlenir ve önceki hâli saklanır ([Düzeltmeler](#düzeltmeler)). Arada başkası göndermişse
üzerine yazılmaz: sayfa yenilenip onun girdikleri görülür.

## WhatsApp metni

TUT-1 (sahibin isteği, 3 Aralık 2026: "her yerde aynı olsun"). Kayıtlı raporun WhatsApp metni **tek işlevden** gelir:
saf `whatsappText` (`src/lib/cash-report.ts`), sunucuda `cashWhatsapp` (`src/server/cash/whatsapp.ts`). Kasa sayfasının
"WhatsApp ile gönder" ve "Metni kopyala"sı sayfanın okuduğu verilerle aynı işlevi aynı kurallarla çağırır; Günden güne'nin
WhatsApp düğmesi, kayıtlı raporun yolu (`cashReportWhatsapp`) ve kaydın yanıtı `cashWhatsapp`'ı kullanır. Böylece her
yolda aynı bölümler, aynı sırayla: başlık (rapor numarası, birden çok kasa açıkken şube), tarih ve kişi, Z no, fotoğraflar,
farklı yazılanlar, Z bölümü (AsilPOS gününde "AsilPOS gün sonu (Z)"), kasa (nakit; kasadan çıkan satırlar "Gün içinde
çıkan"ın altında), kart ya da yazarkasa Z bölümü, **Zayi & ikram**, not. Günden güne'deki eski kopyada Zayi & ikram yoktu. Tuzla ve Marina aynı kuraldan
geçer; farklı olan yalnız veri ve cihaz (Marina'da Pavo'nun banka gün sonu, Tuzla'da Beko'nun yazarkasa Z'si). AsilPOS
gününde fotoğraflar "gün sonu" ve "yazarkasa Z", yazarkasanın bölümü "Yazarkasa Z raporu" adıyla yazılır (eski kasa
günlerinin metni değişmez). Personelin AsilPOS gününde metin sayımsızdır (kör kasa; iki şubede aynı). Kasadaki "WhatsApp
için kopyala" bu biçime eşitlenir (kasa deposu, TUT-1 PR-3). `tests/whatsapp-tek-kaynak.test.ts` metnin başka yerde
kurulmadığını denetler, `tests/whatsapp-kor.test.ts` altın metinleri sabitler.

**Dili:** WhatsApp metni raporun şubesinin dilindedir (kafelerde Türkçe, İngilizce mağazada İngilizce), okuyana göre değişmez. Kasa
raporu ve gün sonu e-postaları alıcının dilindedir ([BILDIRIMLER.md](BILDIRIMLER.md) › Alıcının dili).

## Gün sonu e-postaları

Sahibin isteği (5 Aralık 2026): gün sonunda gelen iki e-posta, kasa raporu kaydedilince giden **kasa raporu e-postası**
(`renderCashReport`) ve AsilPOS gün sonu gelince giden **AsilPOS gün sonu e-postası** (`renderDayEnd`,
[ASILPOS.md](ASILPOS.md) › Gün sonu otomasyonu), WhatsApp metninin düzeninde ve sırasındadır. Gövde aynı bölümlerden
kurulur (`cashReportSections`; WhatsApp metni de bunları birleştirir): başlık satırı (rapor numarası ve şube; düzeltilen
raporda "(güncellendi)"), tarih ve kişi, Z no ve fiş, fotoğraf satırı, ⚠️ farklı yazılanlar ve değişen, Z bölümü, Kasa
(nakit), Kart ya da Yazarkasa Z raporu, Zayi & ikram, Not. Satırlar WhatsApp metnindekiyle aynıdır; e-posta yalnız
kendi biçimini kullanır: başlıklar kalın bölüm başlığı, "Etiket: tutar" satırı etiket–değer satırı, ⚠️ ve 🔴 satırı
turuncu ya da kırmızı, ✅ satırı yeşil (`src/lib/cash-text-email.ts`); satırın ortasındaki ⚠️ ya da 🔴 de satırı
turuncu ya da kırmızı yazar ("Banka POS: 9.100 ₺ ⚠️ eski kasadan 100 ₺ fazla"). Yöneticiye giden e-posta yöneticinin
satırlarını taşır: yazarkasanın günlük toplamı, KDV dökümü ve karşılaştırmaları, fişsiz çıkış, kartla bahşiş ve
yazarkasadan geçmeyen kartın tutarı (personelin WhatsApp'ında bunlar yok ya da tutarsız). E-posta bu satırlara eski
e-postada görünen iki satırı ekler (`cashEmailSections`; yöneticinin metni ve WhatsApp metni değişmez): yazarkasa
bölümünde yazarkasa kartı ↔ kasa kartı satırı ("Yazarkasa kartı, AsilPOS'taki karttan 175 ₺ az. Kartla alınan bir ödeme
AsilPOS'ta başka ödeme türüyle girilmiş olabilir."; AsilPOS gününde kısa kart satırı bankayla karşılaştırdığı için bu
farkı yalnız o söyler; e-postada kısa satır da neyle karşılaştırdığını yazar: "✅ Kart (banka gün sonu) AsilPOS ile
aynı") ve fişsiz çıkışta "Neye çıktı" boşsa "; neye çıktığı yazılmadı". Kör kasa yalnız personelin
WhatsApp metnidir; e-postalar sayımlıdır. Düz metin gövdesi WhatsApp metninin yıldızsız hâliyle başlar.

### Gün sonu e-postalarında WhatsApp'ta olmayan bölümler

WhatsApp metninde olmayan bilgi silinmez, bu bölümlerden **sonra** gelir:

- **Kasa raporu e-postası:** yöneticinin onay satırı ("Yönetici onayıyla düzeltildi: …"), kayıt saati, "✓ Z fotoğrafı
  okundu: yazılan rakamlarla tutuyor", kör sayımın uyarısı ([Kör sayım](#kör-sayım)), **İkram ve ödenmez** (AsilPOS'taki
  ikram, zayi ve iptallerin menü değeri ya da panelde kayıtlı ikram; ödenmez tutarıyla karşılaştırma, ödeme türleri
  tutmuyorsa yazılmaz: Z bölümünün uyarısı öncedir, eskisi gibi), **Yazarkasa cihazı** (Şube ayarlarındaki banka POS ve
  yazarkasa, sicil no; yazarkasanın günlük toplamı boşsa fiş sayısı), **laffogato.net (kasadan geçmez)**, "Panelde aç".
- **AsilPOS gün sonu e-postası:** raporun durumu (düzeltildi, kasa sayıldı, kim yazdı, eksikler), **AsilPOS'un kendi
  rakamları (raporda farklı yazıldı)** (yalnız rapor AsilPOS'tan farklı yazıldıysa: AsilPOS'un kendi toplam satışı, Z no
  ve fiş, indirimi ve kasa açılışı), **Kasa (raporun rakamı, kuruşuyla)** (raporun kasa farkı 1 ₺'nin altındaysa:
  WhatsApp'ın satırı "Kasa tutuyor" yazar, konu kuruşuyla "0,50 ₺ eksik" der; "Kasa farkı: 0,50 ₺ eksik" burada),
  **Ödemeler**
  (AsilPOS'un ödeme dökümü, sayısıyla), **İkram ve ödenmez** (ikram edilenin adedi ve menü değeri), **Kıyas (toplam
  satış)** (dün, geçen hafta), **laffogato.net (kasadan geçmez)**, **Cihazlar ve fotoğraf**, **Fotoğraf ↔ AsilPOS**,
  **Fotoğrafta okunan**, AsilPOS'un gün ayrıntısı (yazarkasadan geçmeyen, iptaller, kasa açılışı ve hareketleri), Pavo
  karşılaştırması, "Panelde aç".

### Gün sonu e-postalarında tekrar, rapor yokken ve değişmeyenler

Aynı bilgi iki kez yazılmaz: AsilPOS gün sonu e-postasında satış, Z no, ödeme türü ve kasa satırı WhatsApp bölümünde
aynısıyla varsa ek bölümde tekrarlanmaz; büyük kasa sonucu ve "düne göre" kutuları yoktur (sonuç Kasa (nakit)
bölümünde, kıyas Kıyas'ta). AsilPOS gün sonu e-postası kayıtlı rapor varsa onun bölümlerini kullanır (WhatsApp
metninin girdileriyle: zayi ve ikram, fotoğraflar, kasadan çıkanlar, AsilPOS'tan farklı yazılanlar, açılış ↔ devir);
kayıtlı rapor yoksa başlık rapor varmış gibi okunmaz: "L'Affogato · AsilPOS gün sonu · Marina" ve "5 Aralık Cumartesi ·
kasa raporu kaydedilmedi" (rapor numarası ve kişi yok; neden yok, raporun durumu notunda: "Kasa raporu henüz yok." ya da
sayım yoksa "Kasa raporu yazılmadı …"); Z ve kasa AsilPOS'un gün sonundan aynı biçimle, kasada "Sayılan: sayım yok"
ya da AsilPOS'un sayımı, sonuç konu gibi kuruşuyla. Raporun bölümleri okunamazsa (yedek yol) aynı düzen raporun
alanlarından kurulur, başlıkta raporu gönderenin adıyla.
Konu satırı, alıcılar, "E-posta gönder" kuralı, tekrar gönderme ve tekillik anahtarları, ekler ve bağlantılar
değişmedi. Tuzla ve Marina aynı kuraldan geçer. `tests/gun-sonu-eposta-duzeni.test.ts` iki e-postanın bölüm sırasını
WhatsApp metniyle karşılaştırır; eski gövdedeki (HTML ve düz metin) her tutarın ve sayının ("46 fiş") yenisinde de
geçtiğini, yeni gövdedeki her tutarın eski iki e-postadan birinde ya da yöneticinin metninde zaten bulunduğunu (AsilPOS
gün sonu e-postası artık kasa raporunun satırlarını da taşır: kasadan çıkanlar, teslim, KDV; bunlar eskiden yalnız kasa
raporu e-postasındaydı) ve WhatsApp ile yöneticinin metninin bayt bayt aynı
kaldığını Tuzla ve Marina örnekleriyle ve durumlarıyla (kart farkı, kuruş farkı, fiş sayısı, neye çıktığı yazılmayan
fişsiz çıkış) sınar.

## Rapor numarası ve yöneticinin rapor penceresi

Sahibin kararı (4 Kasım 2026): her kasa raporunun numarası iş gününden, **KR-YYYYAAGG** (3 Kasım 2026 → `KR-20261103`;
`src/lib/cash-report.ts` `reportNo`). Şubenin günü başına tek rapor olduğu için numara şube içinde benzersizdir;
silinip yeniden girilen ya da geç girilen rapor aynı numarayı alır, sıra kaymaz. Numara Kasa'nın günden güne
listesinde, rapor penceresinin ve kayıtlı rapor kartının başlığında, gün görünümünün Panelde yazılan rapor bölümünde, e-postanın
konusunda ve başlığında, WhatsApp metninin ilk satırında yazar. İki şubenin aynı günkü raporu aynı numarayı taşır:
birden çok kasa açıkken e-postanın konusu ve başlığı, WhatsApp metninin ilk satırı numaranın yanına şubenin adını yazar
("Kasa raporu KR-20261120 · Marina · …"; `branchPart`, `namedTill`). Tek kasada metin bugünkü gibidir.

Yöneticinin rapor penceresi sadedir (`src/app/panel/kasa/report-sheet.tsx`): üç rakam (toplam satış, sayılan nakit,
kasa), tek **Kontrol** listesi (`src/lib/cash-report-checks.ts` `reportChecks`: e-posta hatası, ödeme türleri ↔ Z,
fişsiz çıkış, açılış ↔ devir, kart / yazarkasa, eski kasa kaydı, AsilPOS ve fotoğraftan farklı yazılanlar; her biri tek satır, yoksa
"Kontroller tamam"), satış ve nakit kasa dökümü (satır içi uyarı yok), not ve kapalı **Ayrıntılar** (kart ve
yazarkasa, fotoğraflar, değişiklikler). Personelin kayıtlı rapor kartı ve Onaylar'daki döküm aynı kalır.

## Açılış ve devir

Açılış, önceki raporun **ertesi güne devrinden** (sayılan − teslim edilen) dolar. Yazılan açılış devirden 1 ₺ ya da
daha çok farklıysa:

- Formda açılışın altında turuncu "Önceki raporun devri 1.200 ₺ (21 Ekim); yazdığınız 120 ₺ az. …" ve **Devri
  yaz** çıkar; Sonuç kartında "Açılış devirden 120 ₺ az". Tutarken açılışın altında devrin günü ve (varsa) "arada
  rapor girilmemiş 1 gün var" yazar. Kayıtlı raporun dökümünde "Önceki rapor (21 Ekim) devri 1.200 ₺ · 120 ₺ az".
- **Not zorunludur** (rapor yeniyse ya da açılış değiştiyse): "Açılış önceki günün devrinden farklı (120 ₺ az):
  nedenini nota yazın". Tutmayan eski bir raporda yalnız Z'deki bir yazım hatasını düzeltmek engellenmez.
- Kayıtlı raporda, günden güne listesinde (**Açılış devirden farklı** rozeti), e-postada ve WhatsApp'ta: "⚠️ Önceki devir
  1.200 ₺ (21 Ekim): açılış 120 ₺ az". Yöneticinin zilinde bugünün ve dünün raporu için "Kasa açılışı devirle
  tutmuyor".
- Denetim okurken yapılır: ertesi günün açılışı kullanıldıktan sonra düzeltilen önceki gün de yakalanır. O günün
  "Ertesi güne devir" satırının altında "22 Ekim açılışı 1.080 ₺ · 120 ₺ farklı", e-postada "⚠️ 22 Ekim açılışı
  (1.080 ₺) bu devirle tutmuyor". Düzeltmeyi kaydeden de uyarılır: "22 Ekim açılışı bu devirle artık tutmuyor".

## Fotoğraftan doldurma

Eski kasa Z raporu ve Yazarkasa Z raporu bölümlerinde **Fotoğraf çek** (telefonda arka kamera) ya da
**Galeriden seç**. Fotoğraf telefonda küçültülür, yüklenir ve Claude ile okunur (genelde 5–10 saniye); okunanlar forma
dolar. **Hiçbir şey kendiliğinden kaydedilmez:** personel bakıp **Raporu gönder**'e basar. Yükleme bölüm başınadır:
yazarkasa Z'si okunurken eski kasa Z'sinin fotoğrafı çekilebilir; **Raporu gönder** süren yüklemeyi bekler.

> **Yazarkasa Z'si şimdilik yalnız öneridir.** Banka POS Z raporunun fotoğrafı okunur ama hiçbir rakamı forma
> **yazılmaz**: her alanın altında "Fotoğraftan okundu; fişle karşılaştırıp yazın. Fotoğrafta 9.350 ₺." ve
> **Fotoğraftakini yaz** çıkar, özet satırı "Banka POS Z raporu okundu; turuncu alanları fişten yazın." Bu, gerçek
> fotoğraflarla canlı değerlendirme geçene kadar sahibin kararıdır (`OKC_PREFILL_ENABLED`, `src/lib/okc-z.ts`;
> [planlar/okc-z.md](planlar/okc-z.md) §10, §17 b2). Değerlendirme için gerekenler ve kapı açılınca ne değişir:
> [Yazarkasa Z raporu](#yazarkasa-z-raporu). Eski kasa Z'si ve kasadan çıkan fişler bugünkü gibi dolar.

- Dolan alanın yanında mavi **Fotoğraftan** yazar. Net okunamayan ya da bir denetime takılan alan turuncudur, altında
  nedeni yazar; fişle karşılaştırın.
- Fotoğrafta tahmin edilen (net olmayan) rakam forma yazılmaz: altında "Fotoğrafta net okunamadı (…); fişten yazın."
  ve **Fotoğraftakini yaz** çıkar. Okunamayan alan da turuncu kalır: "Fotoğrafta okunamadı; fişten yazın."
- Önceden elle yazılmış alan değişmez; fotoğraftaki farklıysa altında "Fotoğrafta …" ve **Fotoğraftakini yaz** çıkar.
- Denetimler: fişin tarihi raporun günü değilse, Z no aynı şubenin önceki raporundakinden büyük değilse ya da arada
  atlama varsa, ödeme türleri toplamı Z toplamını tutmuyorsa, tanınmayan bir ödeme satırı, ikram ve iade satırları,
  soluk ya da kesik fotoğraf.
- **Yanlış bölüm** hiçbir alanı doldurmaz; aynı fotoğraf düğmeyle öteki bölüme okutulur:
  - Eski kasa bölümüne yazarkasanın Z'si: "Bu yazarkasanın (banka POS) Z raporu gibi görünüyor, eski kasanınki değil." ve
    **Banka POS Z bölümüne okut**. Banka gün sonu fişi de aynı düğmeyle ("Bu bir banka gün sonu fişi gibi görünüyor,
    Z raporu değil.").
  - Banka POS Z bölümüne eski kasanın Z'si: "Bu eski kasanın Z raporu gibi görünüyor." ve **Eski kasa bölümüne okut**.
  - Banka POS Z bölümüne X raporu ("Bu bir X raporu (gün içi) gibi görünüyor; yazarkasadan Z raporunu alıp çekin."),
    mali hafıza / dönem raporu ("… günün Z raporunu çekin.") ya da başka bir kâğıt: düğme yok.

### Banka POS Z bölümünde okuma

- **Banka POS Z bölümü** ([YAZARKASA-Z.md](YAZARKASA-Z.md)): Z no, günlük toplam, oran oran KDV, ödemeler ve fiş sayısı
  okunur; kümülatif (KÜM.) satırlar günün rakamı olarak hiçbir alana gitmez. Rakamlar birbirini tutmuyorsa tutmayan
  alanın altında tek bir sade neden yazar ("Nakit, kart ve öteki ödemeler toplanınca günlük toplam çıkmıyor (120 ₺
  az)."; ödemeler fazla çıkarsa tutar yazılmaz, fazlası yazarkasa dışı tahsilat olabilir ve tutarı yalnız yöneticiye
  gider. Okuma ya da kayıtlı rapor Z'de yazarkasa dışı tahsilat gördüyse fazlası turuncu olmaz) ve o rakam hiçbir
  zaman kendiliğinden yazılmaz. Z no önceki yazarkasa Z'siyle aynıysa okumanın bütünü durur:
  "Bu Z no (0187) 21 Ekim raporunda da var; dünkü Z raporu olabilir." Aynı şeritte banka gün sonu da basılıysa **Banka
  gün sonu** da okunur ("Aynı fişte banka gün sonu da var: …"); yalnız banka gün sonu fişi çekilirse yalnız o alan:
  "Bu banka gün sonu fişi; yalnız Banka gün sonu okundu. Yazarkasanın Z raporunu da çekin." AsilPOS gününde ayrı mali Z
  basmayan cihazda (Pavo) bunun yerine "Banka gün sonu okundu; yazarkasa rakamları AsilPOS'tan gelir." AsilPOS'un kendi
  gün sonu kâğıdı ("GÜN SONU · Z n", "BANKA GÜN SONU · PAVO") Z sayılmaz, yalnız banka kısmı okunur (FOTOGRAF.md ›
  AsilPOS'un kendi gün sonu kâğıdı). Doldurma kapısı kapalıyken
  alan dolmaz, öneri olur; özet satırı "Banka gün sonu fişi okundu; turuncu alanı fişle karşılaştırıp yazın." (Z raporu
  demez).
- İki banka gün sonu fişi varsa ikincisinde **Toplama ekle** ya da **Yerine yaz** sorulur. İkinci fişin rakamı net
  değilse soruda söylenir; seçilen tutar turuncu kalır, fişle karşılaştırın.
- Uzun bir Z raporu tek fotoğrafta okunmuyorsa üst ve alt yarısını ayrı çekin: ikinci fotoğraf yalnız boş alanları
  doldurur. Banka POS Z bölümünde seçicinin altında "Fişi düz koyun, ekranı fişle doldurun; uzunsa önce üstünü, sonra
  altını çekin."; tek fotoğrafta temel bir rakam tutmazsa ya da net okunmazsa "Fişin üst ve alt yarısını ayrı
  çekerseniz rakamlar daha net okunur." Bölüme en çok 3 fotoğraf (raporun toplamı en çok 6); kesik fişte "Fişin bir
  kısmı fotoğrafta yok; kalan kısmını ayrıca çekin."
- **Kaldır** fotoğrafı formdan çıkarır (ondan dolan ve değiştirilmemiş alanlar boşalır). Gönderilmeyen fotoğraf 2
  günde silinir.
- Okuma kapalıysa ya da bu ortamda kurulu değilse fotoğraf yine kanıt olarak eklenir, rakamlar elle yazılır.

Ayrıntı (depo, kim görür, saklama, maliyet, KVKK): [FOTOGRAF.md](FOTOGRAF.md).

### AsilPOS gününde fotoğraf ve kasa rakamları

**AsilPOS günü** (yalnız AsilPOS'a geçiş gününden itibaren, Ayarlar › AsilPOS (kasa); boşken eski kasa geçerli, form ve metinler
bugünkü gibi; denetim B09): Z bölümünün adı **AsilPOS gün sonu (Z)**, eski kasa Z fotoğrafı çekilmez (Banka POS Z bölümü
kalır). AsilPOS günün sonunu gönderdiyse yeni form açılırken Z ve kasa rakamları fotoğrafınkiyle aynı kuralla yalnız
boş alanlara kendiliğinden yazılır; Düzenle'de (ve düzeltme önerisinde) form yalnız karşılaştırır, AsilPOS'tan farklı
olanlar turuncu ve öneri olarak durur; bant **AsilPOS'tan doldur** ile boş alanları doldurur; hiçbir şey kaydedilmez. Kayıtlı rapor, günden güne görünüm, e-posta ve WhatsApp "AsilPOS'tan farklı yazılan"ı gösterir
([ASILPOS.md](ASILPOS.md) › Kasa raporu). AsilPOS gününde metinler de günün kasasıyla yazılır (denetim B11): sayfanın
açıklaması ve Bugün'ün / zilin akşam satırı "AsilPOS'ta Günü kapat", yazarkasa karşılaştırmaları ("Kart: yazarkasa ile
AsilPOS aynı.", "AsilPOS kart") form, kayıtlı görünüm, onay kartı, e-posta ve WhatsApp'ta; kapalı gün kartının ipucu "o
günün AsilPOS / banka POS'una bakın". Yazarkasa bölümüne çekilen kasa çıktısına "Eski kasa bölümüne okut" önerilmez
([ASILPOS.md](ASILPOS.md) › Metinler ve kasadaki fiyatlar).

## Yazarkasa Z raporu

Banka POS'tan (yazarkasa) alınan mali Z raporu eski kasanın Z'sinden ayrı bir sayaçtır ve formda kendi kartındadır
(`okc-card.tsx`). Kâğıdın düzeni, etiketleri, rakamların birbirini nasıl tutması gerektiği ve okuma tuzakları:
[YAZARKASA-Z.md](YAZARKASA-Z.md). Karar ve gerekçeler: [planlar/okc-z.md](planlar/okc-z.md).

- **İsteğe bağlı.** Bölüm bütünüyle boş kalabilir. Bir tutar yazıldıysa üçü gerekli: "Yazarkasa günlük toplamı gerekli
  (bölümü boş da bırakabilirsiniz)", "Nakit gerekli (yoksa 0 yazın)", "Kredi kartı gerekli (yoksa 0 yazın)". Bir oranın
  toplamı ile KDV'si birlikte yazılır ("%10 için toplam ve KDV birlikte yazılır"), KDV toplamdan büyük olamaz. Kural
  formda ve sunucuda aynı metinle. İlk yazarkasa Z'li rapordan sonra girilmeyen gün yöneticide **Yazarkasa Z yok** rozeti
  alır.
- **Fotoğraf yoksa** dört alan yazılır (Günlük toplam, Z no, Nakit, Kredi kartı; varsa yemek kartı ve diğer). KDV dökümü
  isteğe bağlıdır; boş kalanı yönetici sonradan kâğıttan yazabilir (ay satırı o günü "KDV dökümü eksik" sayar).
- **Ayrıntılar** fotoğraftan dolunca açılmaz; içinde turuncu alan ya da hata varsa, ikinci banka gün sonu fişinin
  sorusu (**Toplama ekle** / **Yerine yaz**) bekliyorsa, yönetici düzenliyorsa ya da yalnız banka POS'u yazılı eski
  raporda açık gelir. Kendiliğinden açılan kutu, turuncu yazarken kaybolsa da açık kalır (yalnız düğmeyle kapanır).
  Kapalıyken başlığı "Ayrıntılar · 1 rakamı fişle karşılaştırın" olur. Ayrıntılar'daki alanlar (fiş sayısı, KDV, döküm,
  yemek kartı, diğer) boş bırakılırsa "Fotoğraftan farklı" sayılmaz; yalnız yazılan karşılaştırılır.
- **Canlı denetim** (elle yazılana da; gönderimi engellemez): alan başına tek turuncu neden ve kartın altında tek özet
  satırı ("2 rakam birbirini tutmuyor; turuncu olanları fişle karşılaştırın."). Z no önceki yazarkasa Z'siyle
  karşılaştırılır: personelin formuna önceki Z'nin yalnız günü ve numarası gelir.

### Yazarkasa ile eski kasanın karşılaştırması

- **Karşılaştırmalar** (1 ₺ tolerans; satır yalnız iki tarafın da değeri varsa çıkar):

| Satır | Kim görür | Metin |
|---|---|---|
| Kart | personel ve yönetici | "Kart: yazarkasa ile eski kasa aynı." / "Yazarkasa kartı, eski kasadaki karttan 120 ₺ fazla. Kartla alınan bir ödeme eski kasada başka ödeme türüyle girilmiş olabilir." Yazarkasa kartı yazılmadıysa banka gün sonuyla: "Banka gün sonu, eski kasadaki karttan 120 ₺ fazla." |
| Kendi içinde | personel tek satır, yönetici ayrıntılı | Formda "1 rakam fişteki ötekileri tutmuyor; turuncu olanı fişle karşılaştırın.", kayıtlı raporda "Yazarkasa rakamları birbirini tutmuyor; fişle karşılaştırın, yanlışsa raporu düzeltin." / "Yazarkasa Z'si kendi içinde tutmuyor: Ödemelerin toplamı (11.420 ₺) günlük toplamı (11.540 ₺) tutmuyor; fişe bakın." Yöneticide (kayıtlı rapor, e-posta, rozet) sunucunun sakladığı yazarkasa dışı tahsilat da sayılır (okumayla aynı); personelin formunda o tutar yoktur |
| Nakit | yönetici | "Nakit: yazarkasa ile eski kasa aynı." / "Yazarkasa nakdi, eski kasadaki nakitten 60 ₺ az." |
| Toplam | yönetici | "Toplam: iki Z aynı." / "Eski kasa toplamı 1.435,50 ₺ fazla; online ve diğer satışlar kadar (yazarkasadan geçmez)." / "Eski kasa toplamı yazarkasadan 2.100 ₺ fazla." |
| Yemek kartı | yönetici | "Yazarkasa yemek kartı, eski kasadakinden 50 ₺ az." (ikisi de doluysa) |
| Banka | yönetici | "Banka gün sonu yazarkasa kartıyla aynı." / "Banka gün sonu, yazarkasa kartından 40 ₺ fazla (bir gün gün sonu alınmadıysa iki günü kapsar)." |

  eski kasa ile yazarkasa arasındaki toplam ve nakit farkı kendiliğinden hata değildir (online satış, faturalı satış, Z'nin
  alındığı saat) ve işletmenin satış dağılımıdır: personelin ekranına, personelin sayfa verisine ve WhatsApp metnine
  girmez; yöneticinin ekranında ve e-postasında eksiksiz durur (plan İlke 8, S2'nin varsayılanı). Personel yalnız kart
  satırını (düzeltebileceği tek fark) ve yazarkasanın kendi içinde tutmadığını görür. Toplam ve nakit farkı rozet de
  almaz.

### Kümülatif, düzeltme ve eski raporlar

- **Kümülatif (yönetici ve müdür).** Fotoğraftaki KÜM. satırları sunucuda okunur ve yalnız inandırıcıysa saklanır (önceki
  saklanan kümülatifle zincir tutuyor, ilk kümülatif ya da arada girilmemiş Z'ler; elle düzeltilmiş raporda hiç). Kayıtlı
  raporda "Kümülatif (cihaz açılışından beri): 1.259.350 ₺ · KDV 118.943,94 ₺" ve **Kümülatifi temizle** (yalnız yönetici; onay penceresi:
  yanlış okunmuş kümülatif sonraki günlerin denetimini bozar; rapor değişmez, işlem geçmişine "Yazarkasa kümülatifi
  temizlendi" düşer, yeni bir Banka POS Z fotoğrafı okununca yeniden yazılır). Saklanmadıysa "Kümülatif okundu ama önceki Z'yle tutmadığı için saklanmadı
  (1.259.530 ₺)." ya da "Kümülatif saklı değil (okunan …). Yeni bir Banka POS Z fotoğrafı okununca yeniden yazılır."
  (temizlenmiş ya da yazıldığında önceki bir kümülatifle tutmamış). Z no ve kümülatif son saklanandan küçükse (cihaz
  değişti ya da EKÜ / mali hafıza yenilendi, Z sayacı sıfırlandı) okunan kümülatif yeni zincirin ilki olarak saklanır;
  okumada Z no "tutmadı" sayılmaz, yöneticiye bilgi satırı çıkar. Personelin formu kümülatifi bilmediği için o ilk gün
  Z no'yu turuncu gösterir. Z'de toplam dışı tahsilat varsa "Z'de toplam
  dışında 1.250 ₺ tahsilat var (faturalı satış, bilgi fişi…); toplama eklenmedi." Bunlar personelin okuma yanıtına ve
  sayfa verisine girmez (`toStaffReading`, `tests/personel-sizinti-kasa.test.ts`).
- **Düzeltme ve geç rapor.** Yazarkasa alanları hassas değildir (Z ve kart gibi): ertesi gün düzeltmesi doğrudan,
  kilitli günde onaya ([Sonradan düzeltme](#sonradan-düzeltme-ve-silme-isteği)). Geç raporda yazarkasa kartı görünür,
  fotoğrafı kabul edilir ama zorunlu değildir; yöneticinin onay kartında iki yanlı satır: "Banka POS Z no 0188: önceki
  0187 (21 Ekim) ✓ · sonraki 0189 (23 Ekim) ✓ · kümülatif iki yanda da tutuyor" (tutmayan halka kırmızı). Onaylanan geç
  raporda kümülatif öteki raporlardaki gibi yazılır.
- **Fotoğraf kaldırma.** Yazarkasa rakamı yazılmış raporun tek Banka POS Z fotoğrafı kaldırılamaz ("Raporun tek Banka
  POS Z fotoğrafı kaldırılamaz: yazarkasa rakamlarının kanıtı"). Onaylanan kaldırmada kümülatif kalan fotoğrafların
  okumasından yeniden hesaplanır.
- **Eski raporlar** (bu bölümden önce): kayıtlı raporda bugünkü "Kart" bölümü, etiket "Banka POS" (o günlerde alan banka
  gün sonunu da yazarkasa Z'sinin kart satırını da tutabilir; anlam iddia edilmez). Eski banka POS fotoğrafları
  (`kasa-pos`) Banka POS Z bölümünde görünür; yeniden okunursa yazarkasa Z'si olarak okunur. Yayın sırasında açık kalan
  eski sayfa fotoğraf yükleyebilir: sunucu onu yazarkasa Z'si olarak okur, eski sayfaya yalnız banka gün sonu fişinden
  okunan tutarı (öneri olarak) döner; yazarkasa Z'sinin toplamı ya da kartı hiçbir zaman Banka POS'a yazılmaz. Eski kasa
  bölümünün yanlış belge düğmesi bu süre boyunca `kasa-pos` der: eski sayfa onu kendi "Banka POS bölümüne okut"
  düğmesiyle gösterir ve aynı eski yoldan okutur; yeni sayfa onu Banka POS Z bölümüne çevirir (`kasa-pos`un
  kaldırıldığı değişiklikte `kasa-okc` olur).

### Yazarkasa Z okumasıyla doldurma ne zaman açılır

**Fotoğraftan doldurma kapısı ve sahipten beklenenler.** Yazarkasa Z'sinin okuması bugün hiçbir alanı doldurmaz
(`OKC_PREFILL_ENABLED = false`, yukarıda [Fotoğraftan doldurma](#fotoğraftan-doldurma)). Kapı, gerçek fişlerle yapılan
canlı değerlendirmede ([planlar/okc-z.md](planlar/okc-z.md) §10, §17 b2 ve b8) **yanlış dolan alan 0** ve **"doğrulandı
ama yanlış" 0** çıkınca açılır. Bunun için:

1. **Sahip:** 5–8 günün banka POS Z fotoğrafı; 2–3'ü ardışık günler (kümülatif satırları ancak böyle sınanır), biri uzun
   ve soluk, en az biri ayrıca üst ve alt yarı olarak. Fotoğraflar **asıl çözünürlükte** (telefonun kendi fotoğrafı;
   WhatsApp'ın sıkıştırdığı resim değil: WhatsApp'tan "belge" olarak, Drive ya da e-postayla) ve aynı günlerin
   kâğıttan doğru rakamları (Z no, günlük toplam, %10 ve %20 toplam ve KDV, toplam KDV, nakit, kart, yemek kartı, fiş
   sayısı, KÜM. TOPLAM ve KÜM. KDV). Ayrıca cihazın markası ve modeli, Z'yi kimin saat kaçta aldığı, eski kasa raporunun
   hangi yazıcıdan çıktığı ([YAZARKASA-Z.md](YAZARKASA-Z.md) §6).
2. **Geliştirici:** fotoğrafları `tests/fixtures/okc-z/`'ye koyar, değerlendirme betiğini (`scripts/okc-eval`, plan
   §10.2; henüz yazılmadı) `ANTHROPIC_API_KEY` ile canlıda üçer kez çalıştırır (para harcar: okuma başına tahmini
   0,05–0,10 $, bütün değerlendirme birkaç dolar), istemi ve eforu sonuca göre düzeltir, tabloyu `docs/planlar/ekler/okc-z/eval.md`'ye yazar.
3. Geçerse `OKC_PREFILL_ENABLED` `true` olur; ekran değişmez: doğrulanan alan mavi dolar, net okunup denetlenemeyen alan
   mavi, orta güvenli alan turuncu dolar; tutmayan ve net okunmayan alan yine yazılmaz, öneri olur.

## Gün içinde kasadan çıkanlar

Formun üstündeki kart: gün içinde kasadan çıkan her para bir satır (market, buz, tamirci, gün ortası teslim).

- **Fiş ekle** fişin fotoğrafını çeker; tutar, yer, ne alındığı, fiş tarihi, KDV ve kategori okunup pencereye dolar
  (**Fişten** yazar), personel bakıp **Kaydet**'e basar. **Fişsiz ekle**: **Alışveriş** ya da **Teslim · ödeme**
  (kime; yer tutucu "ör. patrona, bankaya, tedarikçiye (Sütaş)"). Seçimin altındaki ipucu: "Tedarikçinin şoförüne
  verilen borç ödemesi Teslim · ödeme'dir; gidere yazılmaz."
- Personelin alışveriş satırı (fiş ya da fişsiz) **Aylık harcamalar**'a da yazılır: not "Kasadan · 21 Ekim Çarşamba",
  ödeme şekli nakit, harcama tarihi fişin tarihi (kasa gününden en çok 3 gün önceyse). Fatura ya da e-Arşiv fatura
  yazılmaz (Paraşüt'ten de gelir, iki kez sayılmasın); teslim hiçbir zaman. Yönetici her satırda
  "Aylık harcamalar'a da yaz"ı seçer. Personel yalnız alım ve genel gider kategorilerini seçebilir.

### Faturalı alımlar: faturası beklenen satırlar

- **Faturalı alımlar** (denetim E-42): e-Arşiv ve kâğıt fatura Paraşüt'e ancak muhasebeci girerse düşer
  ([PARASUT.md](PARASUT.md)), bu yüzden fatura ya da e-Arşiv belgeli alışveriş satırı (personelin ya da "Aylık
  harcamalar'a da yaz"ı kapalı yöneticinin) faturası gelene kadar yöneticinin **bekleyen listesinde** durur
  (`src/server/data/cash-out-invoices.ts`): Aylık harcamalar'da kaydı yok, bir tedarikçi ödemesine bağlı değil,
  listeden çıkarılmamış ve aynı mağazadan (aynı ad, adın baştan kelimeleri ya da aynı tedarikçi kartı: diğer adlar,
  vergi no) fişin gününden ±7 gün, ±1 ₺ içinde faturası olmayan satır. Bir fatura tek satırı kapatır; aynı alımdan iki
  tane varsa fatura günü yakın olanındır, öteki bekler ve eylemleri çalışır. Son bir yılın satırlarına bakılır (daha
  eskisi kapanmış yıldadır); kapatılan satırlar sayılmaz. Zil (Faturalar başlığı), Bugün'ün Faturalar satırı,
  Genel bakış › Bu ayın işleri (fişin günü o aydaysa Faturalar yapılacak kalır), Faturalar'ın uyarısı ve (giderse)
  sabah e-postası sayar; liste **Faturalar › Kontrol bekleyen**'in üstündeki **Kasadan faturalı alımlar** kartında.
  Satır başına: **Faturalar'a ekle** (pencere kasadan dolu: tarih fişin günü, tedarikçi yer, Ödenecek kasadan çıkan,
  net fişteki KDV'yle, Ödendi · nakit; parası kasadan çıktığı için cari takipteki kartın hesaptaki parasını kullanmaz;
  kaydedince fişin fotoğrafı faturanın belgesi olur ve satır kalkar: satır kilitlenir, "hâlâ bekliyor mu", fatura ve
  satırın kapanması tek işlemde, iki sekmeden aynı anda ya da "Aylık harcamalar'a yaz"la yarışta alım bir kez sayılır
  (denetim FC-04); fatura silinirse geri gelir, silme Geri al'la
  geri alınırsa satır yine o faturaya bağlanır), **Aylık harcamalar'a yaz** (kategori seçilir; aynı yerin son kasa
  harcamasının kategorisi önerilir; Kasa'nın yazım yolu, Geri al'lı) ve **Listeden çıkar** (faturası başka adla var
  ya da kafenin gideri değil; Geri al'lı; satırı o da kilitler, "Faturalar'a ekle"yle aynı anda basılırsa biri
  ötekinin sonucunu görür, faturanın satırla bağı silinmez). Eşleşen fatura gelince satır kendiliğinden kalkar.
- **İki kez sayılan alım** (inceleme D2): Aylık harcamalar'a yazılmış faturalı satırın faturası sonradan Faturalar'a
  gelirse (muhasebeci e-Arşiv'i Paraşüt'e girdi) alım hem faturada hem gider kaydında sayılıyordur. Satır eşleştirmede
  kendi faturasını alır (başka bir bekleyeni kapatmaz) ve aynı kartta, zilde (kırmızı), Bugün'de, Genel bakış'ta ve sabah
  e-postasında **iki kez sayılıyor** diye çıkar: **Gider kaydını sil** (alım faturayla sayılır; Geri al'lı) ya da **Ayrı
  alım** (fatura başka bir alımın; gider kaydı kalır, satır listeden çıkar). Kaydı bir cari borcun olan satır burada
  çıkmaz: faturası Tedarikçiler'de borca bağlanır. "Faturalar'a ekle" ile faturasına bağlanmış satıra sonradan gider
  kaydı açıldıysa o da iki kez sayılıyor diye çıkar; faturası o satırdan açıldığı için başka bir alımın olamaz: satırda
  yalnız **Gider kaydını sil** var ("bu satırdan eklendi"), Ayrı alım yoktur ve sunucu da reddeder (kapatmak faturayla
  bağını siler, gider kaydı uyarısız kalırdı).
- Personel listeyi görmez; pencerede "Fatura olduğu için Aylık harcamalar'a yazılmadı; yönetici Faturalar'da görür"
  yazar. Faturalı diye girdiği satırı **Fiş**'e (ya da belgesize) düzeltirse satır hâlâ faturasını bekliyorsa Aylık
  harcamalar'a yazılır (kategori sorulur); faturası geldiyse ya da yönetici listeden çıkardıysa yazılmaz (inceleme D5).
- Akşam raporunun **Gün içinde kasadan çıkan** tutarı ve **Neye çıktı** notu satırlardan dolar ("Fişlerden: 2 kalem ·
  …"). Yazılan tutar satırların toplamından azsa uyarı çıkar (engellemez).

### Fişsiz çıkış ve AsilPOS günü

- **Fişsiz çıkış** (denetim 25 Kasım 2026, bulgu 2): yazılan tutar satırların toplamından 1 ₺ ya da daha fazlaysa fark
  fişsizdir. Satır girmeden alana yazılan çıkış olması gereken nakdi düşürür ve açığı örtebilir; bu yüzden:
  - Personel **Neye çıktı**'yı yazmadan gönderemez (form alanın altında "Kasadan çıkanlar'dan 500 ₺ fazla: neye çıktığını
    yazın" der; sunucu da reddeder: "Fişlerden fazla çıkan tutarın neye çıktığını yazın"). Satırların kendiliğinden
    yazılan adları ("Migros, buz") fişsiz kısmı açıklamaz, not onlardan farklı olmalı. Kural yeni raporda ve çıkış ya da
    açıklaması değişince uygulanır (dokunulmayan eski satır yeniden sorulmaz); düzeltme önerisi ve geç rapor da aynı
    kuralla (geç rapor formunda günün satırları olmadığı için kararı sunucu verir). Yönetici serbest.
  - Yöneticiye her yerde aynı hesapla (`src/lib/asilpos/prefill.ts` › `unreceiptedCashOut`; onay kartlarındaki "Fişsiz
    çıkış" da bu): rapor penceresinin **Kontrol** listesinde "Fişsiz çıkış: 500 ₺ (kasadan çıkan satırlarından fazla);
    neye çıktı: …", ay listesinde ve tek gün görünümünün döküm özetinde **Fişsiz çıkış: 500 ₺** rozeti, kasa
    e-postasında Kasa (nakit) bölümünde "Gün içinde çıkan"ın altında turuncu satır, zilde dünün ve bugünün raporu için "Fişsiz çıkış:
    500 ₺" (gövdede gün, çıkan ve satırların toplamı, neye çıktığı, gönderen; rapor düzeltilince yeniden okunmamış olur).
    Personelin WhatsApp metninde yok. AsilPOS gününde farkın Kasadan çıkanlar'a girilmemiş AsilPOS teslimi kadarı fişsiz
    sayılmaz (aşağıda, E-35).
  - **Ne zamandan** (inceleme, 25 Kasım 2026): yalnız 23 Ekim 2026'dan (`UNRECEIPTED_SINCE`; Kasadan çıkanlar o gün
    geldi) itibaren. Önceki günlerde satır girilemezdi; eski aylar rozetle dolmaz.
  - **AsilPOS gün sonu gelmeden** girilmiş raporda (yönetici AsilPOS gününde erken girdi) hesaplanmaz: AsilPOS'un
    harcamaları Kasadan çıkanlar'a gün sonuyla düşer, o arada her çıkış fişsiz görünürdü (`asilposMovesPending`; zil,
    Kontrol, ay listesi, e-posta). Gün sonu gelince hesaplanır.
- **AsilPOS gününde de kaynak bu satırlardır** (denetim E-35): Aylık harcamalar ve tedarikçi ödemeleri buradan
  okunur. **Sahip sorusu 5 yanıtlandı (23 Kasım 2026, Faz 3):** kasadan çıkan para AsilPOS'ta girilir, harcama ve
  teslim gün sonunda buraya satır satır gelir ("AsilPOS" rozetli; tutar, tür ve gün AsilPOS'tan, satır silinmez; fiş
  fotoğrafı, yer, belge ve kategori buradan eklenir; elle girilmiş eşi bire bir sahiplenilir, iki kez sayılmaz;
  [ASILPOS.md](ASILPOS.md) › Kasadan çıkanlar AsilPOS'tan). Eski AsilPOS'un (yalnız toplam yollayan) gününde ve AsilPOS'ta
  olmayan elle satırda: AsilPOS'un harcama + teslimi tutmuyorsa formda bilgi satırı:
  "AsilPOS'ta harcama 450 ₺ + teslim 5.000 ₺; Kasadan çıkanlar'da 450 ₺. Teslimi Kasadan çıkanlar'a "Teslim" olarak
  ekleyin; Gün içinde çıkan kendiliğinden 5.450 ₺ olur." Fişler varken alanın altında "AsilPOS'ta 5.450 ₺" görünür ama
  **AsilPOS'takini yaz** yoktur (fişsiz çıkış olurdu). Geç rapor ve düzeltme kartında fişlerden fazlası AsilPOS'taki teslim
  kadarsa "fişsiz" sayılmaz: "Fark AsilPOS'taki teslim (5.000 ₺), fişsiz değil".

### Kasadan çıkan satırı düzeltme ve silme

- Satıra dokununca düzeltilir ya da silinir (Geri al 8 saniye; satır harcama kaydıyla birlikte, olduğu gibi ve eski
  numarasıyla geri gelir). Geri al'ın taşıdığı kopya sunucunun mühürüdür (`src/lib/cash-outs.ts` › `cashOutUndoJson`):
  yalnız silen kişi, 15 dakika içinde ve bir kez kullanır; istemcinin yazdığı bir kopya kabul edilmez. Gün personele
  kapanınca (ertesi günün raporu girildi ya da dünden eskisi) personelin eklemesi ve düzeltmesi yöneticinin onayına
  gider (aşağıda).
- Personelin düzeltmesi Aylık harcamalar kaydını açmaz ve silmez: yöneticinin oradan sildiği kayıt geri gelmez,
  faturaya açtığı kayıt kalır; tutar ve tarih kayda yansır, yöneticinin yazdığı açıklama, ödeme şekli ve not kalır.
  Kaydı yöneticinin kategorisindeki (maaş, kira gibi) satırın her değişikliği ve silinmesi yöneticinin onayıyla
  (aşağıda); kategoriyi yalnız yönetici değiştirir. Müdür bu satırı düzeltemez ve silemez, isteğine de karar vermez:
  Kasa'da ona kilitli ve yalnız türü ve tutarıyla görünür ("Harcama"; yeri, açıklaması, fişi ve fotoğrafı ne satırda,
  ne ay penceresinde, ne WhatsApp metninde; [ROLLER.md](ROLLER.md) › Kararlar).
- Aylık harcamalar'da bu kayıtlarda fotoğraf simgesi ve **Kasadan** rozeti görünür; tutarı ve tarihi Kasa raporu'nda
  düzeltilir. Aylık harcamalar'dan silinen kayıt kasa satırını silmez.

### Tedarikçiye kasadan ödeme (Teslim · ödeme)

Tedarikçinin şoförüne kasadan verilen borç ödemesi **Teslim · ödeme**'dir (Kime: tedarikçinin adı): gider yazmaz,
akşamki "Gün içinde kasadan çıkan" toplamına girer. Yönetici satırı Tedarikçiler'de o tedarikçinin hesabına ödeme
olarak işler ([TEDARIKCILER.md](TEDARIKCILER.md) *Hesap hareketleri*); gider ve KDV değişmez.

- **Ad ipucu (personel ve yönetici):** fişsiz alışverişte Yer bir tedarikçinin adı ya da diğer adıysa pencere "Sütaş
  tedarikçimiz. Borç ödemesiyse 'Teslim · ödeme' seçin; alışverişse böyle kalsın." der ve **Teslim · ödeme'ye çevir**
  düğmesini gösterir. Ad listesi yalnız adlardır (tutar, borç ya da fatura gitmez) ve borca göre süzülmez.
- **Yöneticinin satır ipuçları** (gün görünümü; son 60 gün):
  - ödemeye bağlı satırda **Sütaş ödemesi** (tedarikçinin sayfasına gider);
  - işlenmemiş, adı bir tedarikçiyle eşleşen Teslim satırında "Tedarikçiye ödeme mi (Sütaş)? · **Hesaba işle**"
    (Ödeme ekle, Kasadan ve bu satırla açılır);
  - fişsiz alışverişte, tedarikçinin o gün açık kalemi varken "Tedarikçi ödemesi miydi (Sütaş)? · **Ödemeye çevir** ·
    **Ayrı alım**". Ödemeye çevir satırın gider kaydını siler (ödeme gider değildir; geçmiş aysa ay onayı), satırı
    Teslim · ödeme yapar ve satıra bağlı ödemeyi açar; Geri al (bildirimden ya da Ödemeler › Son ödenenler'den) satırı
    ve gider kaydını eski hâline getirir (kayıt geçmiş aya dönüyorsa Son ödenenler ayı sorar).
  - Kime / Yer alanı ekle yazılsa da tedarikçiyle eşleşir ("Sütaş'a", "tedarikçiye (Sütaş)").
  - Aynı satırlar Tedarikçiler listesinin "Kasadan işlenmemiş ödemeler" şeridinde ve zilde de durur.
- **Ödemeye bağlı satır:**
  - Personel düzeltemez, silemez ve onaya da gönderemez (kapanmış günde de); satırda kilit simgesi, dokununca "Bu satır
    yöneticinin kaydına bağlı; düzeltmek için yöneticiye haber verin." (tutar ve tedarikçi söylenmez). Sunucu da
    reddeder (`staffCashOutGate` › `rowLocked`). İstek açıldıktan sonra bağlanan satırın isteği onaylanmaz: yönetici
    reddeder, değişikliği Tedarikçiler'den yapar.
  - Yönetici tutarı ve günü düzeltince ödeme de değişir (ödemenin kalemlere sayılan toplamının altına inemez); satır
    alışverişe çevrilemez ("önce Tedarikçiler'de ödemeyi silin"). Kasa'dan silinmez: ödeme Tedarikçiler'den silinir,
    kasaya kendi açtığı satırsa o da silinir, var olan satıra bağlıysa satır durur ve işlenmemişe döner.
- **Personelin verisi:** Kasa sayfası personelin satırlarını beyaz listeyle kurar (`STAFF_CASH_OUT_FIELDS`,
  `src/lib/cash-outs.ts`); ödeme bağı, tedarikçi kimliği ve dağıtımlar personele gitmez, yalnız `locked`.
- Akşam raporunun metni ve WhatsApp satırı değişmez: "Teslim (Sütaş) 2.200 ₺".

## Kasadan çıkan: kapanmış gün, yöneticinin satırı

Kapanmış ya da eski bir güne yazılan kasadan çıkan beklenen nakdi düşürür ve açığı örtebilir; yöneticinin
kategorisindeki satır (maaş, avans) kârı değiştirir. Bunlar yöneticinin onayına gider ([ONAYLAR.md](ONAYLAR.md), tür
`kasa-cikan`); istek onaya kadar hiçbir yere yazmaz.

| Personel ne yapar | Nasıl |
|---|---|
| Açık günde (bugün, dün; ertesi günün raporu girilmemiş) kendi kategorisindeki satırı eklemek, düzeltmek, silmek | Doğrudan (değişmedi) |
| Kilitli düne eklemek, satırını düzeltmek ya da silinmesini istemek | **Onaya gönder** ("Ekleme iste", "Düzeltme iste", "Silinmesini iste"); satırın fotoğrafı gizli kalır |
| Dünden eski 6 güne (D−2 … D−7) eklemek | **Eski bir güne ekle**: önce gün çipi, sonra kamera ya da form; o günün satırları gösterilmez, yalnız ekleme |
| Açık günde yöneticinin kategorisindeki satırın tutarını, metnini ya da türünü değiştirmek, silmek | Onaya gönder; kategori değiştirme isteği açılmaz, fişli satırın türü salt okunur |
| Fotoğrafsız alışveriş satırına fiş eklemek (bugün ve dün, kilitli dün dahil) | **Fiş fotoğrafı ekle**, onaysız: tutar, tür ve kategori değişmez; işlem geçmişinde "Kasadan çıkan: fiş eklendi" |
| Kayıtlı raporun yanlış eski kasa Z ya da banka POS Z fotoğrafını kaldırtmak (açık günde) | Fotoğrafın yanındaki **Kaldırılmasını iste**; okuma farkı olan fotoğrafta, raporun tek eski kasa Z fotoğrafında ve yazarkasa rakamı yazılmış raporun tek banka POS Z fotoğrafında düğme yok |

- İstek penceresi bugün ile 7 gün öncesidir (`src/lib/cash-out-requests.ts` › `requestDayAllowed`); istek 14 gün sonra
  kendiliğinden kapanır ("Süresi doldu", personelin zilinde görünür). Fiş istek beklerken tutulur, başka bir isteğe ya
  da satıra bağlanamaz; onayda satıra bağlanır, retle 7 gün sonra silinir. Personel fişi bu 7 güne yükleyebilir.
- Kapanmış güne kasadan çıkan eklenmesini yöneticinin kategorisi seçilerek istemek olmaz: kategori personelin
  kategorilerinden biridir, yönetici onayda değiştirebilir.
- **Onaylar › Kasa** kartı: satır ve fişi, düzeltmede değişecekler ve bağlı gider; bağlam olarak günün kasa farkı, o
  günün bütün satırları ("satırlar onaydan sonra …"), olası tekrar (aynı tutar, ±1 gün), kırmızı işaretler (tutar günün
  açığına ±1 ₺ eşit; kapanmış güne teslim ya da fişsiz çıkış) ve gider ayı bu ay değilse uyarı. Eklemede ve düzeltmede
  "Aylık harcamalar'a da yaz" ve kategori (bütün etkin kategoriler; müdüre personelinkiler). Yöneticinin kategorisindeki
  satırın isteğinde müdürün kartı karar düğmesi çizmez: "isteğe yönetici karar verir"; kart ona satırı ve öneriyi yalnız
  türü ve tutarıyla gösterir (yeri, açıklaması, fişi ve personelin notu yok). İstekten sonra satır, fişi ya da
  bağlı gider kaydı değiştiyse amber "İstekten sonra değişti" ve **Yine de uygula**. Fiş belgeli işaretlenen satırın
  fotoğrafı yoksa onay reddedilir. Onay satırı isteyenin adıyla yazar ve kasa raporunu **asla** değiştirmez: rapordaki
  fark kartta görünür, rapor normal yoldan düzeltilir.
- **Fotoğraf kaldırma kartı:** küçük resim, okuma farkları ve neden. Onayda okuma farkı işlem geçmişine yazılır
  ("Fotoğraf rapordan çıkarıldı · … · okuma: …"), fotoğrafın rapor bağı silinir ve fotoğraf 30 gün saklanır; okumanın
  kendisi kalır. Yönetici fotoğrafı doğrudan silerse bekleyen kaldırma isteği kapanır.
- İşlem geçmişi: "Kasadan çıkan isteği" (personel), "Kasadan çıkan … · Ayşe'nin isteği" (onay), "Kasa isteği
  reddedildi", "Fotoğraf kaldırma istendi", "Fotoğraf rapordan çıkarıldı", "Fotoğraf kaldırma reddedildi".
- Kod: kural `cashOutNeedsApproval` (saf), kapı `src/server/cash-outs/guard.ts` › `staffCashOutGate` (personelin
  doğrudan ekleme, düzeltme, silme, fiş ekleme ve istek yollarının hepsi buradan geçer; yöneticinin bir tedarikçi
  ödemesine bağladığı satır `rowLocked` ile burada personele kapanır), yazım yolu
  `src/server/cash-outs/write.ts`, istekler `src/server/cash-outs/requests.ts`, uçlar
  `src/server/actions/cash-out-requests.ts`.

## Kafe kapalıydı

Tek kavram: özel günlerin `kapali` satırı ([OZEL-GUNLER.md](OZEL-GUNLER.md); Özel günler bölümü 4 Aralık 2026'da
kaldırıldı, kapalı günler bu ekranda: geçmiş gün aşağıdaki akışla, ileri tarih [İleri tarihli kapalı günler](#ileri-tarihli-kapalı-günler)). Satırı
yalnız yönetici yazar; satırın varlığı onaydır. Kapalı işaretli gün eksik rapor ve kontrol listesi uyarılarına girmez,
ay bilgisinde ve komisyonda eksik sayılmaz ("2 gün kapalı işaretli: 3, 4 Kasım"), geç rapor listesine girmez ve
personel o güne kasadan çıkan yazamaz ("Bu gün kafe kapalı işaretli; kayıt girilemez").

- **Personel, Kasa raporu › Dün (rapor yokken):** formun üstünde "Dün kafe kapalı mıydı?" ve **Kafe kapalıydı**.
  Pencere: "Yönetici onaylayınca … için eksik kasa raporu ve kontrol listesi uyarıları kalkar. Kafe açıktıysa bunun yerine
  raporu girin.", "Neden? (isteğe bağlı)" (60 karakter), **Yöneticiye gönder**. Düğme yalnız dün için, o günün geri
  çekilmemiş bildirimi yokken ve kişinin son 30 günde 3'ten az bildirimi varken görünür. Bildirim geri alındıysa ya da
  kapandıysa (yönetici işareti kaldırdı ya da değiştirdi, AsilPOS'un gün sonu geldi) düğme yerine nedeni yazar:
  "Kapalı gün bildirimi geri alındı: Yönetici kapalı işaretini kaldırdı. Raporu girin." (denetim SB-X1; aynı gün
  yeniden bildirilemez). O gün panelde iz
  varsa (kasa raporu, AsilPOS'un satışlı gün sonu, kasadan çıkan, zayi / ikram, açılan kontrol listesi, karaoke,
  personelin işlem geçmişi kaydı, Z no boşluğu) istek açılmaz: "O gün panelde kayıt var; kafe açık görünüyor. Raporu girin ya da yöneticiye söyleyin."
  Bekleyen durumda "Kapalıydı dediniz · onay bekliyor" ve **Geri çek** (kişi başına günde bir); form yerinde kalır.

### Kapalı gün için kanıt ve yöneticinin onayı

- **Kanıt** (`src/server/closed-days.ts` › `closedDayEvidence`, canlı): iş günü penceresi [D 05:00, D+1 05:00).
  Karaoke `starts_at` ile, personelin işlem geçmişinde hesap, parola, iki adımlı, kurtarma, diğer cihazlar, oturum,
  bildirim ayarı, hatırlatıcı, özel gün ve kapalı gün işlemleri hariç her yazım (silme kayıtları dahil; kanıtı silmek işe
  yaramaz). Z no sürekliliği: önceki ve sonraki raporun Z no'ları arasındaki boşluk arada başka raporsuz gün yokken
  kırmızıdır. Açılış sürekliliği yalnız uyarıdır ("25 Eki açılışı 23 Eki devriyle tutmuyor: 600 ₺ az"). İkisi de şube
  başınadır: kapalı gün işletmenindir ama her şubenin kendi kasası ve Z sayacı var, önceki ve sonraki rapor aynı şubenin
  olur (Tuzla'nın Z'si Marina'nınkiyle, Marina'nın açılışı Tuzla'nın devriyle karşılaştırılmaz); bir şubede kırmızı
  boşluk kanıtı kırmızı yapar (denetim 21 Kasım #1). Sitenin o günkü
  kafe, elle girilen ve kasada ödenen sipariş sayıları yöneticinin kartında ayrı bir Suspense'te sorulur (tutar yok;
  mağaza kolisi yalnız bilgi; site okunamazsa onayı kapatmaz). **AsilPOS'un gün sonu** (denetim E-36; yalnız AsilPOS
  günlerinde, geçiş günü boşken ya da önceki günde hiç okunmaz): satışlıysa kırmızı "AsilPOS'ta Z 14 · 63 fiş" (tutar
  yok), satışsızsa uyarı "AsilPOS'ta Z 15 alınmış, satış yok".
- **Onaylar › Kasa › Kapalı gün** kartı: kanıt listesi (kırmızı varsa **Onayla** kapalı), üst üste günler "3 gün üst
  üste kapalı bildirimi", ipucu "Onaylamadan önce o günün eski kasa / banka POS'una bakın; satış varsa reddedin.", not
  "Not (bütün personele görünür; tutar yazmayın)". Onayda kanıt yeniden sayılır; satır onaylayan yöneticinin adıyla
  yazılır.
- **Yönetici, Kasa › raporsuz gün (`?gun=`):** **Kafe kapalıydı**, onaysız; pencerede o günün izleri uyarı olarak.
  Aynı günün bekleyen bildirimi onaylanmış olur. Raporu olan gün işaretlenmez.

### Kapalı işaretinin kalkması, Bugün ve zil

- **Kapalı satırı silmek ya da düzenlemek** (L5'ten önce Özel günler'de; bugün İleri tarihli kapalı günler'de silmek):
  onaylanmış bildirimin kapalı satırı silinince bildirim "geri alındı" olur
  ("Yönetici kapalı işaretini kaldırdı"). Satır düzenlenip bildirimin gününü artık kapatmıyorsa (türü değişti, günü
  kaydı, başka şubeye geçti) da aynısı: "Yönetici kapalı işaretini değiştirdi" (denetim SB-04). O günü kapsayan başka
  bir kapalı satırı varsa bildirim ona geçer ve onaylı kalır; yalnız adı değişen satırda bildirim olduğu gibi kalır.
- **Rapor gelince:** günün ilk raporu girilince bekleyen bildirim kapanır ("Kasa raporu girildi"), günü kapsayan tek
  günlük kapalı satırı silinir ve onu onaylayan bildirim "geri alındı" olur (yöneticinin zilinde "Kapalı gün işareti
  kaldırıldı (kanıt geldi)"); çok günlük aralıkta yalnız zil. Ertesi günün raporu gelince, aynı şubenin önceki raporuyla
  arasında Z no boşluğu varsa işaret kalkar; açılış farkı varsa yalnız zil (öteki şubenin raporu işareti kaldırmaz,
  zile yazmaz). **AsilPOS'un satışlı gün sonu** geldiğinde de aynısı (`onAsilposDaySaved`, gün
  sonunun yazımıyla aynı işlemde, günün kapalı gün kilidi altında): bekleyen bildirim "AsilPOS gün sonu geldi (Z 14 · 63
  fiş)" notuyla kapanır, tek günlük işaret kalkar. Yalnız AsilPOS gününde; geçiş günü boşken (deneme günü) hiçbir kayıt
  değişmez. AsilPOS'a geçişte Z numarası 1'den başlar: Z no boşluğu kuralı eksi boşlukta zaten susar.
- **Bugün:** personelin `kasa-dun` satırı bekleyende "Onayda", onaylandıysa yok, reddedildiyse "Yönetici bildirimi
  reddetti{: not}. Raporu bugün girin."; yöneticinin `kasa-dun` ve `liste-dun` satırları "Onaya bak". Zil: yöneticide
  "Kapalı gün onayı bekliyor" ve "Dünkü kasa raporu girilmedi · Personel: kapalıydık dedi (onay bekliyor)"; personelde
  "23 Eki Per: kapalı gün onaylandı / reddedildi / geri alındı"; reddedilen ya da geri alınan bildirimde gün personele
  kapandıysa ve raporu yoksa geç rapor penceresinde "Kafe açıktıysa raporu Z fotoğrafıyla geç rapor olarak girin;
  yönetici onaylar." (o güne götürür), pencere de geçtiyse "Raporu yönetici girecek; Z raporunu yöneticiye iletin."
  (`closedFollowUp`). Sabah e-postasında onaylı kapalı gün kontrol kutusuna
  girmez; bekleyen bildirim "Onay bekleyenler"de karar verilene kadar listelenir.
- **İşlem geçmişi:** "Kapalı gün bildirildi", "Kapalı gün bildirimi geri çekildi", "Kapalı gün onaylandı", "Kapalı gün
  reddedildi", "Kapalı gün işaretlendi" (yönetici), "Kapalı gün işareti kaldırıldı (kanıt geldi)".
- Kod: saf kurallar `src/lib/closed-days.ts`, kanıt ve kancalar `src/server/closed-days.ts`, istek ve karar
  `src/server/closed-day-requests.ts`, uçlar `src/server/actions/closed-days.ts`. Testler `tests/kapali-gun.test.ts`,
  `tests/kapali-gun-db.test.ts`, `tests/kapali-gun-duzenleme-db.test.ts`.


## İleri tarihli kapalı günler

4 Aralık 2026'dan (L5) beri ileri tarihli kafe kapalı günler burada; Özel günler bölümü kaldırıldı, eski adresi
(`/panel/ozel-gunler`) bu bölüme yönlenir (`#kapali-gunler`). Veriler silinmedi: aynı `special_days` satırı
(`kind = 'kapali'`), göç yok.

- **Kim:** yönetici ve müdür (`isletme.yonet`; Kasa'daki "Kafe kapalıydı" işaretinin yetkisi).
- **Nerede:** Kasa raporu'nun günden güne görünümü, sağ sütunda **İleri tarihli kapalı günler** kartı (gün açıkken yok).
  "Tümü"de birden çok kasa açıkken her şubenin bölümünde kendi kartı (başlıkta şubenin adı); çapa ilk şubede
  `kapali-gunler`, ötekilerde `kapali-gunler-<şube>`.
- **Liste:** şubenin bugünden sonra süren kapalı günleri ve son 60 günde bitmiş çok günlük aralıkları, en yakın başta
  (`loadClosedDaysAhead`): kendi satırları ve bütün şubelerin (işletme geneli, eski) satırları "Bütün şubeler" etiketiyle.
  Başlamış aralık "başladı", bitmiş aralık "bitti" yazar (kafe arada açıldıysa aralık silinip doğru günler yeniden girilir).
  Maç, AVM, kampanya ve diğer türler gelmez (takvim notu; ekranı yok).
- **Ekle** (`saveClosedDayAhead`): kapalı olacağı gün, isteğe bağlı son gün (en çok 14 gün), isteğe bağlı not (60
  karakter; satırın adı olur, boşsa "Kafe kapalı"). Yarından itibaren, en çok 1 yıl ileriye; geçmiş gün için "Kasa
  raporu'nda o günü açıp Kafe kapalıydı'ya basın". Şube formun şubesidir (`formBranch(…, "till", { requireExplicit })`):
  müdür ve şubesine kilitli hesap yalnız kendi şubesine yazar, başka sekmede seçici değişse de formun kasasına iner.
  Günleri kapsayan bu şubenin ya da bütün şubelerin kapalı satırı varsa reddedilir ("Bu günlerde zaten kapalı işaret
  var"). Özel günlerin danışma kilidi altında. İşlem geçmişi: "Kapalı gün eklendi" (kapalı gün kanıtına girmez).
- **Sil** (`deleteClosedDayAhead`, onay penceresiyle): bugünden sonra süren satır ya da son 60 günde bitmiş çok günlük
  aralık; başlamış aralık da silinir (kapalı aralığa rapor girildiğinde zil buraya gönderir), o zaman geçmiş günleri yeniden
  açık sayılır, onaylanmış bildirim "geri alındı" olur. Aralığın ilk günü kapalı dönemdeyse (Ayarlar › Dönem kapanışı)
  silinmez. Şubenin satırını o şubeyi yöneten siler (müdür yalnız kendi şubesininkini), bütün şubelerin
  satırını yalnız yönetici. İşlem geçmişi: "Kapalı gün silindi".
- **Personel:** "Kapalı gün bildirimlerim" (son 30 gün; tarih, durum, yöneticinin notu; `ownClosedRequests`) Kasa
  raporu'nun altında, bildirimi varken. Çapa (`kapali-gunler`) bildirim yokken de yerinde: eski Özel günler adresi, yardım
  ve asistan bağlantısı personelde de o yere iner. L5'ten önce Özel günler'in altındaydı.
- Tuzla ve Marina'da davranış aynı; site bağlantısı olmadan da çalışır.

## laffogato.net satırı (bilgi)

Formun altında, site bağlıysa o günün online satışı tek satır olarak görünür:

> **laffogato.net · 21 Ekim Çarşamba:** Online (site + uygulama) 1.331,02 ₺ · Karaoke ön ödeme 410 ₺ — kasadan geçmez.

Uygulama ve web siparişleri (kafe + mağaza) ile ön ödemeli karaoke, KDV dahil, iadeler düşülmüş. Parası sanal POS'tan
alındığı için **kasadan geçmez**: kasa farkına, Z kontrolüne ve devre girmez; eski kasanın "Online" ödemesi (Yemeksepeti,
Getir…) ayrıdır. Personel ve müdür karaoke tutarını görmez (yalnız online toplamı; `karaoke.tutar`, [ROLLER.md](ROLLER.md)).
Rapor açılınca, gönderilince ve e-postası gönderilince siteden sorulur (saklanmaz); site düşük ya da yavaşsa (8 saniye)
satır görünmez, form ve gönderim hiç beklemez. Sitenin günü gece yarısında biter (kasanınki 05:00'te). Satır kasanın
şubesinindir (site 21 Kasım'dan beri şubeli): Tuzla'nın kasası `&branch=tuzla`, Marina'nınki `&branch=marina` ile
sorar; Marina'nın masa siparişi Tuzla'nın satırına yazılmaz. Ayrıntı: [SITE-SATIS.md](SITE-SATIS.md).

**Marina (AsilPOS) gün sonu:** geçiş gününden itibaren Marina'nın raporu AsilPOS'un gün sonu gelince kendiliğinden yazılır
(gönderen "AsilPOS (otomatik)", veritabanında eski adıyla; sayım yoksa rapor yazılmaz) ve gün sonu e-postası gider. **Gün sonu tam (24 Kasım 2026):**
Banka POS Pavo'nun kendi gün sonlarından (günün bütün batch'lerinin toplamı), yazarkasa alanları AsilPOS'un cihaz
belgelerinden kendiliğinden yazılır; eski "Uydurma değer yok: Banka POS ve yazarkasa alanları boş kalır" kuralı AsilPOS
günlerinde bunun yerine geçti (Tuzla / eski kasa günleri değişmedi). Cihazın rakamı yoksa (Pavo alınamadı ya da belirsiz,
cihaz yok) alan boş kalır ve not tam nedenini yazar, "panelden ekleyin" demez. **Personelin tek işi gün sonu
fotoğrafıdır:** rapor personelde salt okunur (Düzenle ve silme isteği yok; düzeltme AsilPOS'ta; WhatsApp ile gönder ve
Metni kopyala sayımsız metinle, aşağıda [Gönderince](#gönderince) › WhatsApp), alt
başlık "Rakamlar AsilPOS'tan geldi; Pavo'dan gün sonu fişini (detaylı Z) alıp fotoğrafını ekleyin." ve "Gün sonu
fotoğrafı" kartından tek fotoğraf eklenir: Pavo istenince detaylı Z basar (sahibin yanıtı, 24 Kasım 2026), banka gün sonu
da Z'nin rakamları da aynı fişte (ayrı mali Z basan cihazda yazarkasa Z'si de); kayıt, sürüm, sayan ve onay yok, günden
14 gün içinde. Fotoğrafın adı "Pavo gün sonu fişi". Fotoğraf hiçbir alanı yazmaz (AsilPOS yazarkasa Z no göndermediyse
okunan Z no boş alana yazılır, yöneticiye "fotoğraftan okundu"): okunuşu, batch'ler Banka POS'la, Z'nin rakamları (Z no,
toplam, nakit, kart, yemek kartı / diğer, KDV) yazarkasa alanlarıyla karşılaştırılır; fark yalnız yöneticinin uyarısıdır
(Kasa gün görünümü, zil, gün sonu e-postasında satır satır, ay satırının rozeti). Fotoğraf gün sonu e-postasından sonra
Eklenen her gün sonu fotoğrafı için yöneticiye ayrı "Z raporu" e-postası gider, Z tutsa da ("Z raporu tutuyor"): durum,
okunan rakamlar ve fotoğrafın kendisi ek olarak ([ASILPOS.md](ASILPOS.md) › Z raporu e-postası). Elle yazılan raporun
e-postasında fotoğraf okunup yazılanlarla tutuyorsa yeşil "✓ Z fotoğrafı okundu: yazılan rakamlarla tutuyor" satırı. Fotoğraf önce ucuz modelle, gerekirse bir kez güçlü modelle, yapay zekâ yoksa
kodla (OCR) okunur; kodla okunan bir satır güvenle seçilmediyse ya da OCR okuyamadıysa "okunamadı — yönetici baksın"
(rakam uydurulmaz; okuyan yöneticiye "Yapay zekâ" / "Kodla okundu" diye yazar; [FOTOGRAF.md](FOTOGRAF.md)). Elle girilen
raporun formunu yalnız yapay zekâ okunuşu doldurur; kodla okunduysa ya da okunamadıysa form "rakamları elle yazın" der. Personel farkı görmez: eski "Fotoğraftan farklı
yazılan" kutusu ve WhatsApp satırı AsilPOS'un otomatik gününde personelden süzülür, notun yönetici yönergesi yerine "Banka
POS henüz gelmedi; yönetici ilgileniyor" yazar. Pavo'nun gün sonu alınamadıysa Banka POS boş kalır, föyde personelin
yazdığı kart sayımı onu doldurmaz. Ayrıntı:
[ASILPOS.md › Gün sonu otomasyonu](ASILPOS.md#gün-sonu-otomasyonu-22-kasım-2026).

**Kasa bilgisayarından fotoğraf** (GF1, 1 Aralık 2026): gün sonu alındıktan sonra fotoğraf kasa bilgisayarından da
gönderilebilir (ör. WhatsApp Web'den masaüstüne alınan fotoğraf); telefondan panelden ekleme aynen kalır. Fotoğraf aynı
"Gün sonu fotoğrafı" bölümüne, aynı sınırla (yazarkasa bölümüne en çok 3) girer ve "AsilPOS'tan · Ayşe · 23:52"
etiketiyle görünür; okunuşu, karşılaştırması ve yöneticinin e-postası telefondan eklenenle aynı. Fotoğraf isteğe
bağlıdır, gün sonunu engellemez. Sözleşme: [ASILPOS.md › Kasanın gün sonu fotoğrafı](ASILPOS.md#kasanın-gün-sonu-fotoğrafı-1-aralık-2026).

## Düzeltmeler

Rapor yeniden gönderilince önceki hâli aynı işlemde saklanır (`cash_report_revisions`; rapor silinince onunla gider).

- **Değişiklikler** listesi personelin kayıtlı raporunda ve yöneticinin gün ayrıntısında görünür, en yeni önce: kim,
  ne zaman ("22 Ekim 10:05 · Mehmet") ve hangi alan neyden neye ("Sayılan nakit: 2.880 ₺ → 2.980 ₺"). Not ve "neye
  çıktı" metni yazılmaz, yalnız "Not değişti". En altta ilk gönderim.
- İş günü kapandıktan sonra (ertesi gün 05:00'ten sonra) kasadaki nakdi değiştiren bir alan (açılış, nakit satış, gün
  içinde giren, gün içinde çıkan, sayılan nakit, teslim edilen) ya da kasayı sayan değiştiyse düzeltme **Ertesi gün** rozetini alır; günden güne satırında
  **Ertesi gün düzeltildi** rozeti, yöneticinin zilinde "Kasa raporu ertesi gün değişti" (son 7 gün; kim ve ne
  değişti). Yalnız Z, kart, banka POS Z ya da not düzeltmesi uyarı vermez; ardından yapılan bir not düzeltmesi uyarıyı da kapatmaz.
  Yöneticinin kendi düzeltmesi kendi zilinde görünmez.
- Güncellenen raporun e-postasında ve WhatsApp metninde "Değişen: Sayılan nakit 2.880 ₺ → 2.980 ₺; Not değişti".
- Günden güne satırında "· 2 kez düzeltildi". İşlem geçmişine düzeltmede değişenler, silmede raporun değerleri (Z,
  sayılan, fark, sayan, fotoğraf sayısı) yazılır.
- Bu özellikten önce düzeltilmiş raporların geçmişi ilk yeni düzeltmeden başlar. Bu özellikten önce kaydedilen
  raporlarda sayan boştur: kasayı gönderen saymış sayılır (ilk düzeltmede "Sayan" değişmiş görünmez).

## Sonradan düzeltme ve silme isteği

Personel açabildiği raporlarda (bugün ve dün) üç tür değişikliği doğrudan kaydetmez, **onaya gönderir**: ertesi gün
yapılan kasa alanı ya da sayan değişikliği, kilitli güne (ertesi günün raporu girilmiş) yapılan her değişiklik ve
raporun silinmesi. Rapor onaya kadar değişmez; onaylanan düzeltme yöneticinin kendi düzeltmesi gibi yeni bir sürüm
olur (devir, açılış notu, teslim ve sayan denetimleri yeniden). Karar: dalga 10 ([planlar/personel-yetki.md](planlar/personel-yetki.md)
§2.3), kuyruk [ONAYLAR.md](ONAYLAR.md).

**Kapı kuralı** (`staffCashGate`, personelin kayıtlı rapordaki değişikliği):

| Durum | Metin, Z, kart, banka POS Z | Kasa alanı ya da sayan |
|---|---|---|
| Rapor yok (unutulan dünü girmek) | doğrudan | doğrudan |
| Aynı gece (iş günü kapanmadan, 05:00'ten önce) | doğrudan | doğrudan |
| Ertesi gün, kilitsiz | doğrudan | **onaya** |
| Kilitli gün (ertesi günün raporu girildi) | **onaya** | **onaya** |
| Personelin penceresi geçti (dünden eski) | kapalı | kapalı |

Örnek: 22 Ekim'in raporu 23 Ekim'in raporu girilince kilitlenir. Personelin penceresi 23 Ekim iş günü boyunca açıktır,
24 Ekim 05:00'te kapanır. 23 Ekim 10:00'da 22 Ekim'in "Teslim edilen"ini değiştirmek onaya gider, yalnız notu
değiştirmek doğrudan kaydedilir.

**Personel** (`/panel/kasa`):

- **Kilitli gün:** "Ertesi günün raporu girildi; bu raporu yönetici onayıyla düzeltirsiniz." ve **Düzeltme öner**.
  Aynı form "düzeltme önerisi" olarak açılır: bütün alanlar kayıtlı rapordan dolu, Sonuç kartı çalışır, fotoğraf yok,
  en altta zorunlu **Neden düzeltiyorsunuz?** (5–500 karakter), düğme **Onaya gönder**. Açılış devirle tutmuyor ve not
  boşsa neden nota da yazılır.
- **Kilitsiz dün:** normal **Düzenle**; kasa alanı ya da sayan değiştiyse sunucu kaydetmez, form yazılanları korur ve
  şerit çıkar: "Kasa alanlarını ertesi gün değiştirmek yöneticinin onayıyla olur; nedenini yazıp onaya gönderin."
  Aynı yol 05:00 dönüşünde ve bu arada ertesi günün raporu girildiğinde de çalışır.
- **Bekleyen öneri:** düğmelerin altında "Düzeltme öneriniz onay bekliyor · 23 Ekim 10:05", değişen satırlar
  ("Teslim edilen: 2.400 ₺ → 2.040 ₺") ve sonuç ("Kasa farkı: 120 ₺ eksik → Kasa tutuyor"); **Öneriyi düzenle**
  (aynı istek, sürümü artar) ve **Geri çek**. Başkasının isteği yalnız adıyla görünür ("Mehmet'in düzeltme önerisi onay
  bekliyor"); istek kişi başınadır, kimse kimseyi engellemez.
- **Silinmesini iste:** açılabilen her raporda; zorunlu neden. Kendi silme isteği bekleyen rapor düzenlenmez
  ("Silme isteğiniz bekliyor; önce geri çekin").
- **İsteklerim** (`#isteklerim`, sayfanın altında): son 7 günün kasa istekleri, durum ve yöneticinin notu; bekleyende
  **Geri çek**. Zilde (İsteklerim) "22 Ekim kasa düzeltmeniz onaylandı" / "… reddedildi"; gün hâlâ açıksa rapora,
  değilse İsteklerim'e götürür. Onay ve ret bildirimi açık telefona da gider (aynı başlık; notlu rette "Nedeni panelde",
  not yazılmaz; [ONAYLAR.md](ONAYLAR.md) › Bildirimler › İsteğin sonucu).

### Düzeltme isteğinde yöneticinin kararı

**Yönetici:**

- **Onaylar › Kasa**, istek başına kart (`#istek-<id>`), en eski gün önce. Düzeltmede "Değişecek" listesi raporun
  şimdiki hâlinden onaydan sonraki hâline (kasa alanları kalın ve uyarı renginde); rapor istekten sonra değiştiyse üç
  sütun (öneri anı / şimdi / onaydan sonra; önerinin yalnız değiştirdiği alanlar uygulanır, arada yapılan yönetici
  düzeltmesi ezilmez); kasa farkı ve devir satırları; sonraki raporun açılışı bu devirle tutacak mı; "Gün içinde
  çıkan" değişiyorsa fişlerin sayısı ve toplamı, fişlerden 1 ₺'den fazla aşan kısım kırmızı **Fişsiz çıkış**; ayı
  geçmiş raporda uyarı. Kasa alanı değişiyorsa **Onayla** onay penceresi açar. Öneri artık bir şey değiştirmiyorsa
  "Rapor zaten bu hâlde; isteği kapatın" ve **Kapat**. Silmede raporun özeti ve sonraki raporun açılışının bu devre
  dayandığı; **Onayla ve sil** onay penceresi açar.
- Onay yalnız ekranda görülen istek sürümüyle ve raporun görülen sürümüyle olur; kimse kendi isteğini onaylayamaz.
  Bir düzeltme onaylanınca aynı günün öteki bekleyen düzeltmeleri kapanır ("Rapor başka bir istekle düzeltildi");
  rapor silinince (onaylı ya da yöneticinin kendisi) aynı günün bekleyen istekleri kapanır ("Rapor silindi"),
  reddedilmez. Yöneticinin kendi düzeltmesi istekleri kapatmaz (bir kısmını düzeltmiş olabilir; kart farkı gösterir).
- Yöneticinin formunda bant: "Mehmet'in düzeltme önerisi bekliyor · Onaylar'da bakın".
- Onaylanan düzeltmenin e-postasında "Yönetici onayıyla düzeltildi: Mehmet önerdi, Ayşe onayladı."; Değişiklikler'de
  "23 Ekim 10:05 · Ayşe · Mehmet'in önerisi"; ertesi gün zilinde "Mehmet önerdi · Ayşe onayladı".
- **Zil** (Onaylar): "22 Ekim kasa raporu: düzeltme önerisi" (Mehmet · Teslim edilen 2.400 ₺ → 2.040 ₺ · kasa farkı
  120 ₺ eksik → tutuyor) ve "22 Ekim kasa raporunun silinmesi istendi". "Kasa: X eksik" zili istek beklerken de
  susmaz.
- **İşlem geçmişi:** "Kasa düzeltmesi önerildi", "Kasa raporunun silinmesi istendi", "… geri çekildi"; "Kasa
  düzeltmesi onaylandı / reddedildi", "Kasa raporu silindi … · Mehmet istedi".

### Kasa e-postasının alıcıları ve personelin gördüğü hata

- **Kasa e-postasının alıcıları** arasına personel hesabının ya da pasif hesabın adresi yazılamaz: e-postada karaoke ön
  ödemesi var. Kural gönderim anında da uygulanır (`cashEmailRecipients`, ortak süzgeç `src/server/notify/recipients.ts`):
  ayarlar kaydedildikten sonra personele indirilen, pasif yapılan ya da personel hesabı açılan adres raporu ve deneme
  e-postasını almaz. Düşen adres yöneticinin zilinde ve Rapor alıcıları kartında yazar; hepsi düşerse e-posta "gitmedi"
  sayılır (kapalı değil) ve yönetici nedenini formda görür ("E-posta gitmedi: Alıcıların hepsi personel ya da pasif
  hesaba ait: …"). Personel giriş e-postasını bir alıcının adresine çeviremez, kendi adresi listedeyken de değiştiremez
  (eski adres hesapsız kalıp e-postayı yeniden alırdı); yönetici böyle bir hesabın adresini değiştirince ya da hesabı
  silince uyarı görür ([BILDIRIMLER.md](BILDIRIMLER.md) › Alıcılar ve hesaplar). Kartın notu nedeni kişiye göre yazar:
  personel adresinde karaoke ön ödemesi, pasif hesapta "pasif hesaba e-posta gitmez".
- **Personel e-postanın neden gitmediğini görmez** (denetim E-64): Resend anahtarı ya da alıcı listesi yöneticinin
  işidir. Gönderimde, "Yeniden dene"de ve kayıtlı raporun satırında personel "E-posta gitmedi; yöneticiye haber verin.
  Raporu WhatsApp ile gönderebilirsiniz." görür (`src/lib/staff-errors.ts`; personelin DTO'sunda da bu metin);
  yönetici ayrıntıyı. Kural okuyanın gerçek rolüne bakar, DTO'nun düzeyine değil: rakamları gören müdür
  de (günün formu, ayın penceresi, müdürün Onaylar'daki kararının yanıtı) sabit metni görür ([ROLLER.md](ROLLER.md)).

Dosyalar: `src/lib/cash-requests.ts` (yük, birleştirme, metinler), `src/server/cash/report-store.ts` (yazım yolu,
kapı), `src/server/cash/requests.ts` (istek ve karar), `src/server/actions/cash-requests.ts` (uçlar),
`src/server/data/cash-requests.ts` (okuyucular), `src/app/panel/kasa/cash-requests.tsx`,
`src/app/panel/onaylar/kasa-cards.tsx`. Testler: `tests/kasa-duzeltme-istegi.test.ts`, `tests/kasa-istek-db.test.ts`
(`KASA_ISTEK_TEST_DATABASE_URL`).

## Geç rapor (onaylı)

Personel, dünden eski ve son 14 **takvim** gününe düşen, raporu hiç girilmemiş bir günü Z raporunun fotoğrafı ve Z
numarasıyla girer. Rapor ayrı tabloda (`staff_requests`, tür `kasa-gec`) **onay bekler** ve onaya kadar hiçbir hesaba
girmez: ay bilgisi, sabit gider gün sayısı, komisyon, nakit planı, devir zinciri, Bugün, Claude bağlantısı ve e-posta
değişmez. Karar: dalga 10 ([planlar/personel-yetki.md](planlar/personel-yetki.md) §2.6), kuyruk [ONAYLAR.md](ONAYLAR.md).

| Gün | Personel |
|---|---|
| Bugün ve dün | normal form (doğrudan) |
| 2–14 gün önce, raporu yok, ilk rapordan sonra, kapalı işaretli değil | **geç rapor** (onaylı) |
| Daha eski ya da raporu olan gün | yönetici girer ya da düzeltir |

**Personel** (`/panel/kasa`):

- **Girilmemiş günler** kartı: "Kafe açıktıysa Z raporunun fotoğrafıyla girin; yöneticinin onayıyla kayda geçer." Gün
  çipleri ("14 Eki Sal", "· onay bekliyor", "· reddedildi"); telefonda 4'ten fazla gün tek çipte ("5 gün") toplanır.
  Fotoğraf deposu yoksa çip yerine "Fotoğraf eklenemiyor; bu günleri yöneticiye yazın". AsilPOS'un gün sonu gelen AsilPOS
  gününde (G8) fotoğraf gerekmez: açıklama bunu söyler ("… AsilPOS'un gün sonu gelen günlerde fotoğraf gerekmez, ötekilerde
  Z raporunun fotoğrafıyla …") ve o günlerin çipi fotoğraf deposu yokken de görünür ("Fotoğraf eklenemiyor; öteki
  günleri yöneticiye yazın.").

### Geç rapor formu ve AsilPOS günü

- **`/panel/kasa?gun=D`** geç rapor kipinde açılır: eski kasa Z no'su ve en az bir eski kasa Z fotoğrafı zorunlu (Banka POS Z
  raporu kartı da görünür; fotoğrafı ve rakamları isteğe bağlı). **AsilPOS gününde** (geçiş gününden sonra; B09, G8)
  kanıt AsilPOS'un gün sonudur: geldiyse (gün sonu tam, 24 Kasım 2026) geç rapor yoktur, rapor AsilPOS'tan yazılır ve
  sayfa yalnız "Gün sonu fotoğrafı" kartını açar; geç rapor isteği reddedilir ("AsilPOS'un bu günün sonu geldi: rapor
  AsilPOS'tan yazılır…"). Gelmediyse yazarkasa (Banka POS) Z
  raporunun fotoğrafı zorunlu ("AsilPOS'un bu günün sonu gelmedi: …"). Kural istemcide ve sunucuda aynı
  (`kasaEvidence`, `src/server/data/asilpos-day.ts`); fotoğraf kaldırma isteği de ona bakar (AsilPOS gününde eski kasa Z
  fotoğrafı kanıt değildir, gün sonu gelmediyse tek yazarkasa Z fotoğrafı kaldırılamaz). Yöneticinin kartı AsilPOS'un
  Z'sini ("AsilPOS gün sonu · Z 13 · 63 fiş · …") ve personelin ondan farklı yazdıklarını gösterir, **Düzeltip onayla**
  formu personelin yazdıklarıyla açılır ve AsilPOS'la yalnız karşılaştırır (farklı olanlar turuncu, öneri olarak). Gün
  sonu gelmeyen AsilPOS gününde not: "… yazarkasa (Banka POS) Z raporunun fotoğrafı zorunlu; AsilPOS gün sonu bölümündeki
  Z no'yu AsilPOS › Kasa › Geçmiş günler'den yazın." (zorunlu Z no AsilPOS'unkidir); zorunlu **Neden geç
  giriliyor?** (3–300), kasayı sayan isteyendir (seçici yok; başka biri saydıysa nedene yazılır), teslim varsa
  **Teslim alan** (kasanın kişi listesinden biri ya da Banka; mağazanın ve yurt dışı şubesinin kasasında ayrıca **Başka
  biri**, adı yazılır). Kasadan çıkanlar kartı çizilmez ve "Gün içinde kasadan çıkan" elle
  yazılır (satırlar personele gitmez); e-posta, WhatsApp ve karaoke yok; zayi / ikram için Zayi sayfasının istek yolu.
  Açılış önerisi zincirin önceki **halkasından** gelir: önceki rapor ya da önceki bekleyen geç rapor
  (`src/server/cash/late-chain.ts`). Düğme **Onaya gönder**; "Onaya gönderildi · 120 ₺ eksik".
- Gönderdikten sonra kart: "Onay bekliyor", özet, "Neden: …", "2 fotoğraf eklendi" (AsilPOS gün sonuyla gönderilen
  fotoğrafsız raporda "AsilPOS gün sonuyla gönderildi; fotoğraf gerekmez"), **Düzenle** ("Güncelle ve
  gönder"; tutulan fotoğraflar yalnız önceki isteğin fotoğraflarından) ve **Geri çek**. Başkasının isteği beklerken
  "Mehmet bu günü 21 Ekim'de gönderdi; yöneticinin onayını bekliyor."; istek kişi başınadır. Reddedilen istekte
  "Reddedildi · Ali: …" ve önceki değerlerle dolu form (fotoğraflar yine kişinin kendi küçük resimleri). Aynı gün için
  iki ret ya da geri çekmeden sonra form yerine "Bu günü yöneticiye yazın". Kişi başına en çok 5 bekleyen geç rapor.
- **05:00 dönüşü:** dünün formu gönderilirken gün personelin penceresinden çıktıysa sunucu kaydetmez
  (`{ needsApproval, request: "kasa-gec" }`), form yazılanlarla geç rapora geçer.
- Zil (İsteklerim): "14 Ekim kasa raporu onaylandı" / "… reddedildi"; aynı sonuç bildirimi açık telefona da gider (notlu
  rette "Nedeni panelde"; dokununca o güne, geç rapor yeniden girilir). Bugün'deki dünün satırı: "… raporu girilmedi.
  Kafe açıktıysa bugün girin; yarından itibaren yöneticinin onayıyla girilir."

### Geç raporda yöneticinin kararı

**Yönetici:**

- **Onaylar › Kasa**, en eski gün önce, kart `#istek-<id>`: "14 Ekim Salı kasa raporu" ve **Geç rapor**, "Ayşe
  gönderdi · 21 Ekim 10:05 · 7 gün sonra", "Neden geç: …"; fotoğraflar ve okumaları (gün = D ile yeniden kurulur;
  okuma yoksa "Fotoğraf okunmadı: tarihi ve rakamları fotoğraftan kontrol edin"); **Z no sırası** önceki ve sonraki
  halkayla (`zNoOrder`; bekleyen halka "onay bekliyor"); yazarkasa Z'si yazıldıysa banka POS Z no'su ve kümülatif iki
  yanlı (`okcLateChain`; [Yazarkasa Z raporu](#yazarkasa-z-raporu)); döküm ve teslim alan; devir zinciri iki yönde; ay satırı
  ("Ekim'in açık gün ve POS cirosuna girer" / "… elle yazılmış; bu rapor değiştirmez" / "Kapanmış ay: …"); o güne
  kayıtlı kasadan çıkanlarla fark ("… (fişsiz)"); "Devir zincirinin tutması kanıt değildir: teslim ve çıkan bellekten
  yazılabilir."
- **Onayla ve kaydet** (teslim varsa "Bu teslimi aldım / bankada gördüm" işaretlenene kadar kapalı), **Düzeltip
  onayla** (form personelin değerleriyle açılır; personelin hâli 1. sürüm, sizinki 2. sürüm olur), **Reddet**. Aynı
  aralıkta (önceki rapordan bu yana) daha eski bir bekleyen gün varsa onay kapalı: "Önce 13 Ekim'i karara bağlayın".
  Gün artık raporluysa: "Bu günün raporu artık var; isteği reddedin".
- Onayda rapor personelin adıyla girilir (gönderen ve sayan isteyen; devir ve açılış notu denetimleri işlem içinde
  yeniden), fotoğraflar bağlanır (artık bağlanamayanlar atlanır ve söylenir), aynı günün öteki bekleyen geç raporları
  kapanır. E-posta **yalnız onayda** gider; başlıkta "Geç rapor · Ayşe 21 Ekim'de girdi, Mehmet onayladı" ("düzeltip
  onayladı"), anahtar `cash-{gün}-r{sürüm}-gec{istek}`.
- Kendiniz `?gun=D`'de girerseniz bant: "Ayşe bu günün raporunu 21 Ekim'de onaya gönderdi. Burada girerseniz onun
  isteği kapanır." Girince istek kapanır ("Yönetici günü kendisi girdi"), fotoğrafları 30 gün kalır.
- **Kasa › Günden güne:** bekleyen gün "Onay bekliyor · Ayşe girdi · İncele"; onaylanan geç rapor gri **Geç girildi**
  ve "Ayşe 21 Ekim'de girdi · Mehmet 22 Ekim'de onayladı" (eşleşme `result_id` ile, tarihle değil).
- Satışlar › ay bilgisi ve Genel bakış görevi: gün eksik sayılmaya devam eder, yanına "(onay bekliyor)" yazılır.
- Zil (Onaylar): "Geç kasa raporu onay bekliyor", "14 Ekim Salı · Ayşe · Z 12.400 ₺ · 120 ₺ eksik".
- İşlem geçmişi: "Geç kasa raporu onaya gönderildi", "… geri çekildi", "… onaylandı", "… düzeltilip onaylandı", "…
  reddedildi".

Fotoğraflar istek beklerken tutulur (silinmez, başka bir kayda bağlanamaz); saklama süreleri [FOTOGRAF.md](FOTOGRAF.md)
§ 4. Dosyalar: `src/lib/cash-report.ts` (`staffLateDay`, `zNoOrder`, `lateMissingDays`), `src/lib/cash-requests.ts`
(`LatePayload`, metinler), `src/server/cash/late.ts` (istek ve karar), `src/server/cash/late-chain.ts`,
`src/server/data/cash-late.ts` (okuyucular), `src/app/panel/kasa/late-report.tsx`, `src/app/panel/onaylar/kasa-cards.tsx`.
Testler: `tests/kasa-raporu.test.ts`, `tests/kasa-gec-rapor-db.test.ts` (`KASA_GEC_TEST_DATABASE_URL`),
`tests/foto-altyapi.test.ts` (`uploadRule`).

## Ay bilgisine aktarım

Satışlar › **Ay bilgileri** (açık gün, POS cirosu, indirim, ödenmez, kartlı satış oranı) boş bırakılırsa kasa
raporlarından gelir. Hiçbir şey kopyalanmaz: değerler her açılışta raporlardan hesaplanır, yeni, düzeltilen ya da
silinen rapor ayın rakamını hemen değiştirir.

| Alan | Kasa raporlarından |
|------|--------------------|
| Açık gün | Z toplamı 0'dan büyük raporu olan gün sayısı ("Tümü"de iki şube aynı gün açıksa bir gün) |
| POS cirosu | Z toplamlarının toplamı **eksi** Z toplamlarının içindeki ödenmez / ikram (aşağıda "Ciro ve ödenmez") |
| İndirim, ödenmez / ikram | Girildiği günlerin toplamı (hiç girilmediyse 0) |
| Kartlı satış oranı | (Kart + yemek kartı) ÷ Z toplamı. Satış raporunun ürün başına tahmini komisyonu bu oranla; boşsa Ayarlar'daki kart oranıyla. Gelir-gider'in **banka POS komisyonu** yalnız banka kartı payıyla: kart ÷ Z (yemek kartı hariç, onun komisyonu kendi faturasıyla; elle yazılan orandan kasanın yemek kartı payı düşülür; denetim E-43) |

- **Elle yazılan her zaman geçerlidir;** alan boşaltılınca kasaya döner. Satışlar'da her alanın yanında "Kasadan" ya
  da "Elle" yazar; kasadan gelen alana dokununca elle yazılır, elle yazılan alanın altında kasadaki değer ve
  **Kasadakini kullan**. Gelir-gider'de aylık ciro ve açık gün hücresi aynı kuralla ("Kasaya dön").
- Kasa raporları bir ayın ortasında başladıysa o ayın toplamları ayın yalnız bir kısmıdır: uygulanmaz, elle girilir
  ("Kasa raporları 20 Ekim'de başladı; …"). Kartlı oran yine kasadan. Kural kasanın, kafe zaten açıkken ay ortasında
  başlaması içindir (Tuzla, Ekim 2026). **Sonradan açılan şubenin açılış ayı** buna girmez: şube seçiliyken ilk rapor
  şubenin açılış gününde ya da öncesindeyse (Ayarlar › Şubeler; boşsa sonradan açılan şubenin ilk raporu açılış sayılır)
  ay tamdır, ciro ve açık gün kasadan gelir; ilk rapor açılış gününden sonraysa ay yine elle girilir
  (`src/lib/cash-month.ts` `tillOpenedOn`, `partialStart`; Gelir-gider, Satışlar, Kasa'nın ay satırı ve geç rapor kartı
  aynı kural). Tuzla bugünkü gibi (denetim 21 Kasım #21).
- **Şubeler ve "Tümü"** ([SUBE.md](SUBE.md) › "Tümü"nün ay bilgisi): her satır şubesini taşır. Aynı günün iki şubesi
  ayrı satırdır; açık gün ve raporlu gün günde bir kez sayılır, ciro, indirim ve ödenmez toplanır. Rapor > AsilPOS >
  föy önceliği **aynı şubenin** gününde geçerlidir: Tuzla'nın raporu Marina'nın o günkü föyünü düşürmez. Elle
  yazılanlar şube şube çözülüp toplanır (her şube kendi açılış günüyle): Marina'nın elle yazdığı ciro Tuzla'nın kasa
  cirosunun yerine geçmez (denetim 13 Kasım HM-02). Birden çok kasa açıkken "Tümü"de Gelir-gider'in ciro ve açık gün
  hücresi yazılmaz; Satışlar'ın formu Tuzla'nın satırını adıyla gösterir.
- Raporu girilmemiş günler (süren ayda düne kadar) Satışlar'da sayılır: "3 gün rapor yok: 5, 12, 20 Kasım. O günler
  açıksanız ciro ve açık gün eksik kalır." **Kasa raporuna git**. Kapanmış ayda Genel bakış'ın "Bu ayın işleri"
  kartı uyarır.

### AsilPOS günü, föy yedeği ve sabit giderin günü

- **AsilPOS günü raporsuz kaldıysa** (yalnız geçiş gününden sonra; denetim B09, G6): o günün rakamları AsilPOS'un gün
  sonundan (Z toplamı, kart, yemek kartı, indirim, ödenmez) aya girer, gün yine "rapor yok" sayılır: "1 gün rapor yok:
  3 Kasım. Ciro ve açık gün bu günlerde AsilPOS'un gün sonundan sayıldı." Rapor girilince rapor kazanır. Tek yükleyici
  (`tillRows`, `src/server/data/cash-reports.ts`): Gelir-gider, Satışlar, sabit gider sürümü ve Kasa'nın ay satırı aynı
  rakamı görür. Geçiş günü boşken AsilPOS günleri ay bilgisine girmez.
- **Eski kasa föyü yedeği** (isteğe bağlı, varsayılan kapalı; şube ayarı `modpos`; ekrandaki anahtarı 29 Kasım 2026'da kaldırıldı, değer okunur):
  açıkken raporu ve AsilPOS gün sonu olmayan günün kapanmış eski kasa kaydı aynı kuralla aya girer (ciro, kart, yemek
  kartı, ödenmez; indirim föyde yok). Raporlar başlamadan önceki föy günleri "rapor yok" sayılmaz. Ayrıntı:
  [MODPOS-API.md](arsiv/MODPOS-API.md) › Ay rakamına yedek.
- laffogato.net'in online satırı (kasadan geçmez) hiçbir rakama girmez.
- **Sabit giderin günü:** açık gün kasadan geldiğinde kira, maaş ve öteki aylık kalemler Gelir-gider'de açık gün
  sayısıyla değil, raporların kapsadığı takvim günüyle bölünür (biten ayda ayın tamamı, süren ayda dünün sonuna kadar):
  bayramda kapalı gün ya da raporu girilmemiş gün kirayı ve maaşı düşürmez (`prorationDays`, engine.ts). Günlük
  kalemler (personel yemeği) açık günle çarpılır. Açık gün elle yazıldıysa açık gün ÷ ayın gün sayısı.
  Oran hiçbir zaman 1'i aşmaz (iki şube aynı gün açıkken de). Biten ay ayın sonuna kadar sayılır: ayın 1'inde 00:00 ile
  05:00 arasında son günün raporu daha beklenirken de kira ve maaş tam ay (denetim 13 Kasım HM-10). Genel bakış'ta "Bu ay düşülen sabit gider" kutusu "Ayın geçen günü (16 / 31 gün)" yazar.

### Ay ortasında yüklenmiş satış listesi

- **Ay ortasında yüklenmiş satış listesi** (eski kasa listesi dosya yüklemesi MK4-c'de, 2 Aralık 2026'da kalktı; yüklenmiş
  listeler ve kapsam kayıtları durur, okunur): süren ayda listenin son günü "Liste hangi güne kadar?" ile kaydedilmişti
  (varsayılan dün; `integration_state › sales.coverage`). Kasa raporları o günden ileri gittiyse listeye dayanan
  hesaplar listenin günleriyle yapılır: liste ↔ POS karşılaştırması (Satışlar'ın ay bilgisi kutusu, Tutarlılık, uyarı)
  o günlerin Z toplamı ve indirimiyle, Genel bakış'ın günlük ortalaması listenin açık günüyle, reçeteye göre kârın
  sabit gideri ve online satışı o günlere düşen payla, "ayda …" adetleri listenin açık günüyle. Ay bitince ayın
  tamamının listesi yüklenirdi; biten aya yüklenen liste ayın tamamı sayılırdı (kayıt silinirdi). Listenin
  son günü şube şube de tutulur (`sales.coverage.sube`): şube seçiliyken bu hesaplar şubenin kendi listesinin son gününü
  okur, öteki şubenin aynı aya yüklemesi onu ezmez; ortak kayıt yalnız "Tümü" içindir ([ASILPOS.md](ASILPOS.md) › Günlük
  satış › Şubenin kendi kaydı).
  **AsilPOS'a geçildiyse** (Ayarlar › AsilPOS › geçiş günü) bu kural geçiş gününden önceki aylar içindir: geçiş ayında
  liste ay bittikten sonra da en çok geçiş gününden önceki güne kadar sayılır, sonraki aylar için liste yoktur (satışlar
  her gün sonunda AsilPOS'tan gelir). Ayrıntı: [ASILPOS.md › Günlük satış](ASILPOS.md#günlük-satış-aylık-model).
- Kasa sayfasının ay görünümünde tek satır: "Bu ayın açık gün ve cirosu kasa raporlarından → Satışlar". Genel
  bakış'ta POS cirosu "· kasa raporlarından"; dışa aktarımın (.xlsx) Ay Bilgileri sayfasında "Kartlı satış oranı" ve "Kasa
  raporundan" sütunları.

## Ciro ve ödenmez

Panelin **cirosu ödenmez / ikramı içermez**: eski kasanın Patron › Raporlar › Ciro rakamıyla aynı anlamdadır (KDV dahil,
indirimler düşülmüş, ödenmezler hariç). Oysa kasanın **Z toplamı** ödenmezi satış olarak içerir: sahibin ve personelin
tüketimi, ikram, hediye kartı, zayi de birer "ödeme türüdür", yalnız ciroya dahil değildir. Düzeltilmeden ayın cirosu
Eski kasanın rakamından ödenmez kadar fazla çıkıyordu (Ekim 2026: eski kasa 588 bin, panel 600 bin).

**Kural** (`src/lib/cash-revenue.ts` `dayRevenue`, testi `tests/odenmez-ciro.test.ts`): günün cirosu = Z toplamı −
Z toplamının içindeki ödenmez. Ödenmezin Z toplamının içinde olup olmadığını günün **ödeme dökümü** söyler (nakit +
kart + yemek kartı + online + diğer; ödenmez / ikram bunların hiçbirine girmez):

| Ödemelerin toplamı | Anlamı | Günün cirosu |
|---|---|---|
| Z toplamı − ödenmez | Z toplamı ödenmezi içeriyor | Z toplamı − ödenmez |
| Z toplamı | Z toplamı ödenmezi içermiyor (zaten hariç) | Z toplamı |
| İkisini de tutmuyor (1 ₺'tan büyük fark) | Gün kendi içinde tutmuyor | Z toplamı (değişmez) |

Son satırda tahmin yürütülmez: o gün zaten "Ödeme türleri toplamı … cirodan / Z toplamından … az" uyarısı verir ve
düzeltilmesi istenir. Kural üç kaynakta da aynıdır: elle girilen kasa raporu, AsilPOS gün sonu ve eski kasa föyü
(`tillRows`, `src/server/data/cash-reports.ts`; üçü de ödeme dökümünü taşır).

**Nerede görünür**

- **Kasa raporu** (gün ayrıntısı, e-posta ve WhatsApp): ödenmez Z toplamının içindeyse "Ciro (ödenmez / ikram hariç)"
  satırı çıkar; ödeme türlerinin payı ve toplamı ciroya göre ("ciroyla aynı"), yoksa bugünkü gibi Z toplamına göre.
- **Satışlar › Ay bilgileri:** cironun altında "Kasa raporlarından (27 gün). Ödenmez / ikram 12.000 ₺ Z toplamından
  düşüldü."
- **Kasa'nın ay satırı:** "Bu ayın açık gün ve cirosu kasa raporlarından (ödenmez / ikram 12.000 ₺ düşüldü)".
- **Genel bakış › POS cirosu** dökümü: "Z toplamları (ödenmez dahil)" ve "Ödenmez / ikram · − 12.000 ₺".

Ödenmez alanı olduğu gibi durur (Zayi & ikram tutarlılığı, ödenmezlerin tahmini malzeme maliyeti ve kasa karşılaştırması
onu okur); değişen yalnız ciroya girmemesidir. **Kartlı satış oranı** da ciroya göre hesaplanır: POS komisyonu tahmini
(ciro × oran × pay) yine kart tutarını verir.

## Mağazanın Kasa raporu sayfası

22 Aralık 2026 (0.134.0). Kafelerin (Tuzla, Marina) listesi, formu ve metinleri aynı kaldı.

### Raporun beklendiği ilk gün

Şubenin açılış gününden önceki gün "Rapor girilmedi" sayılmaz. İlk gün kütükteki açılış günüdür
(Yönetim konsolu › Şube › açılış günü); kasası AsilPOS olan şubede geçiş günü daha sonraysa odur. İkisi de boşsa sınır yok.
Kural `src/lib/kasa-gunden-gune.ts` › `raporBaslangici`, sunucuda `src/server/cash/rapor-baslangici.ts`.

- **Günden güne** listesi ve "Rapor girilen gün" sayacı bu günden başlar. Daha önceki gün yalnız kaydı varsa kalır (raporu,
  onay bekleyen geç raporu, AsilPOS gün sonu ya da eski kasa kaydı): ayın cirosuna giren gün listede de görünür.
- **Girilmemiş günler** (personel; AsilPOS gün sonu gelen gün burada da kalır), **Bugün**'ün dünkü rapor satırı, zilin "Dünkü
  kasa raporu girilmedi"si ve şubenin sabah e-postasındaki "Dün kasa raporu da girilmedi" notu aynı güne bakar.
- Ay bilgisinin "… gün rapor yok" cümlesi (Satışlar, Genel bakış, asistanın ay özeti) ve asistanın kasa raporları cevabındaki
  eksik günler de aynı kuralla sayılır; "Tümü"de her şube kendi gününden.
- Mağazanın ve yurt dışı şubesinin geçişten önce girilmiş raporu denemedir, sınırı öne çekmez.
- Geçişten önce rapor ya da eski kasa kaydı olan kafe (Tuzla, Marina) o günlerde eski kasayla çalıştı: sınır yoktur, açılış günü
  kütükte yazılı olsa da ayın bütün günleri listelenir ve sayılır.

### Ülkeye bağlı alanlar

Yemek kartı ve yemek platformları Türkiye'dedir. Ülkesi TR olmayan şubenin formunda (`src/lib/kasa-alanlari.ts`):

- **Yemek kartı** sorulmaz (Yazarkasa Z'sinin Ayrıntılar'ında da).
- **Online** yalnız şubede online satış kanalı açıksa (Pazaryeri, Mağazadan teslim; kafede Uygulama siparişleri) ve platform
  adı yazılmadan sorulur.
- Katlı bölümlerin kapalıyken görünen özeti yalnız çizilen alanları sayar.

Tutarı olan alan her zaman çizilir (kayıtlı rapor, isteğin değerleri, AsilPOS'un gün sonu, taslak) ve değeri kaydedilir;
kural hiçbir tutarı gizlemez ya da silmez. Geç rapor da aynı kuralla; Onaylar'ın "Düzeltip onayla" formu bütün alanları çizer.

**Türkiye'nin cihazı olmayan şube** (ülkesi TR değil; `turkiyeCihaziOf`): formda Yazarkasa kartı ve fiş fotoğrafı kartı yoktur
(Kasa sayfası, geç rapor, "Düzeltip onayla"). Geç rapor fotoğrafsız gider, sunucu da istemez; Girilmemiş günler hepsini açar.
Kayıtlı yazarkasa rakamı ya da eklenmiş fotoğrafı olan raporda kart yine çizilir. Günün AsilPOS ayrıntısında ve gün sonu
e-postasında yazarkasa satırı yoktur, vergi dökümünün başlığı "KDV"dir. Türkiye'de form, ayrıntı ve e-posta aynıdır
(`tests/kasa-cihazsiz-sube.test.ts`).

### Geçiş günü girilmemiş mağaza

Ana para biriminde olmayan şubenin AsilPOS'a geçiş günü boşken gelen günler deneme sayılır ve rapor beklenmez: günden güne
yalnız kaydı olan günleri listeler, "Rapor girilmedi" yazmaz. Sayfanın başında tek satır durur: müdüre ve öbür
yöneticilere (şubeleriyle sınırlı olan da) geçiş günü girilmedi, asıl yöneticiden isteyin; asıl yöneticiye günün konsolda nereye
girileceği (`GECIS_GUNU_METNI`). Türk lirası kasalarında satır da sorgu da yoktur.

### Kapalı günün metinleri

"Kafe kapalıydı", "Kafenin kapalı olacağı günler" ve aynı işin öteki metinleri mağazada "Mağaza kapalıydı", "Mağazanın kapalı
olacağı günler" olur (`src/lib/sube-tipi.ts` › `isYeriMetni`); Bugün'ün dünkü rapor satırı ve kapalı güne kayıt reddi de. Kişinin
yazdığı not değişmez. Asistanın kasa raporları cevabı da "mağaza" der.
Onaylar kartı, zil, sabah e-postası ve Yardım bugünkü metindedir.

## Mobil para

P8a-3 (15 Aralık 2026). Kenya mağazasında M-Pesa ile alınan tutar Kasa raporunda ayrıca yazılır. Alan yalnız şubede
**Mobil para (M-Pesa)** özelliği açıkken görünür (`mobilpara`; katalogda yalnız Kenya'nın ev ve yaşam şubesinde,
[SUBE.md](SUBE.md); `src/lib/branch-features.ts` `mobilParaAcik`). Türkiye şubelerinde alan yoktur; ekran, metin ve
e-posta bayt bayt bugünkü gibidir.

- **Alan:** eski kasa Z bölümünün katlı kısmında, Diğer'in altında "Mobil para (M-Pesa)" (`cash_reports.mobile_money`,
  boş olabilir). Tutar Diğer'in **içindeki** paydır: M-Pesa tutarı Diğer'e de yazılır. Toplamlara ayrıca girmez: olması
  gereken nakit, kasa farkı, ödeme türleri toplamı ve ciro aynı kalır (`computeCash` değişmez).
- **Kural** (form ve sunucu aynı metinle; `mobileMoneyError`, `withMobileOf`): 0 ≤ mobil para ≤ Diğer; büyükse "Mobil
  para, Diğer'den büyük olamaz: …". Tutar alanlarının kuralı da geçerlidir: eksi olamaz, KES'te küsurat yok. Boş ya da
  0: mobil para yok (boş yazılır).
- **Özelliği kapalı şube:** dolu değer gelirse ret ("Bu şubede mobil para (M-Pesa) kullanılmıyor"); kapalı özelliğe
  yazımın öbür yolları gibi, sessizce silinmez. Form alanı göndermez: özelliği sonradan kapatılan şubenin eski raporunda
  kayıtlı pay kalır (not düzeltmesi onu silmez). Türkiye'nin formu alanı hiç göndermez; sütun hep boştur.
- **Gönderilmeyen alan** (eski sayfa): kayıtlı değer kalır (yazarkasa alanları gibi).
- **Görünüm:** mobil para varsa kayıtlı raporun ekranında, rapor penceresinde, kasa raporu e-postasında ve yöneticinin
  metninde Diğer'den önce "Mobil para" satırı, Diğer onu düşülmüş hâliyle (Diğer − mobil para; 0 kalırsa satır yok).
  Yoksa satırlar bugünkü gibidir. Kayıtlı pay Diğer'i aşarsa (yazım kuralı engeller; Diğer'i sonradan düşüren bir yol
  kalırsa) satır Diğer kadar gösterilir, Diğer eksiye düşmez. WhatsApp metni Türkiye şubelerinindir, değişmez.
- **Düzeltmeler:** değişiklik ve işlem geçmişinde "Mobil para" satırı (ör. "Mobil para 25.000 KES → 20.000 KES"). Kasa
  alanı değildir, Z alanları gibi düzeltilir ([Sonradan düzeltme](#sonradan-düzeltme-ve-silme-isteği)). Önceki sürümün
  kopyası alanı yalnız varken taşır.
- **Personelin istekleri (0.136.0):** düzeltme önerisi ve geç rapor mobil parayı taşır. Alan personelin geç rapor formunda
  ve Onaylar'ın "Düzeltip onayla" formunda da vardır; kart değişen mobil parayı gösterir, onay önerilen değeri yazar.
  Diğer'i aşan mobil para istek açılırken reddedilir (`istekMobili`). Alanı göndermeyen istek onu önermemiş sayılır:
  raporun kayıtlı değeri kalır. Türkiye'nin isteklerinde anahtar yoktur.
- **AsilPOS gün sonu (P12, 16 Aralık 2026):** şubede özellik açıkken kendiliğinden yazılan rapor alanı
  `payments[].kind = "mobil"` ödemelerinin toplamından doldurur (`autoMobileOf`; hiç yoksa boş). Toplam Diğer'i aşarsa
  alan yazılmaz (kayıtlı değer kalır) ve raporun notu "Mobil para yazılmadı: …" der. Düzeltmede öteki otomatik alanlar
  gibi: elle değiştirilmemişse yeni değer yazılır, yönetici düzelttiyse korunur (`mergeAuto`). Özelliği kapalı şubede ve
  Türkiye şubelerinde alan otomatik değerlere hiç girmez (`auto_values` ve birleştirme bugünkü gibi;
  [ASILPOS.md › Para birimi](ASILPOS.md#para-birimi-kp-8-9-aralık-2026)).
- **AsilPOS'tan doldur:** formun bandı da mobil parayı aynı kuralla (`autoMobileOf`) doldurur: boş alana AsilPOS'un mobil
  ödemelerinin toplamı (hiç yoksa 0), yazılmış ve farklı değerin altında "AsilPOS'ta …" önerisi; toplam Diğer'i aşarsa alan
  dolmaz, bandın bilgi satırı "Mobil para yazılmadı: …" der. Yalnız toplam gider: ödeme satırları tarayıcıya gitmez
  (`loadAsilposDay` ödemeleri yalnız mobil paralı şubede ayrıca okur). Özelliği kapalı şubede ve Türkiye şubelerinde ön
  doldurmada alan yoktur (bugünkü gibi). Alanı çizmeyen form mobil parayı doldurmaz, farklı saymaz, bantta saymaz
  (`cizilenAlanlar`). Ay görünümü ve zilin "AsilPOS'tan farklı yazılan"ı mobil
  parayı karşılaştırmaz.
- **Günden güne:** ayın Z kutusunda ve günün satırında kartın yanında "· M-Pesa …" yazar (yalnız payı olan günde ve ayda).
- **AsilPOS gün sonu e-postası:** rapor henüz yokken de mobil para kendi satırındadır, Diğer yalnız kalanı yazar. AsilPOS'un kendi
  rakamları ayrıca yazılıyorsa satırın adı ödeme türününkidir ("M-Pesa"; günde birden çok mobil tür varsa "Mobil para").
- Haftalık özet, gelir-gider, Satışlar, muhasebe paketi ve asistan mobil parayı ayrıca göstermez: Diğer'in içinde
  kalır.

## Kör sayım

Dalga 2 (25 Kasım 2026), sahibin isteği: "Tuzla'da kör sayım. Önce sayılan nakit girilip kilitlenir, fark sonra
görünür." Marina'da sayım zaten AsilPOS'ta kördür ([ASILPOS.md](ASILPOS.md) › Kör kasa); bu bölüm kasa raporu panelde
girilen (eski kasa) günleri anlatır. Kurallar `src/lib/kor-sayim.ts` (testleri `tests/kor-sayim.test.ts`), sunucu yolu
`src/server/cash/blind-count.ts` (`tests/kor-sayim-db.test.ts`).

- **Personelin akışı:** Kasa (nakit) kartında önce **Akşam sayılan nakit** yazılır ve **Sayımı kilitle**'ye basılır.
  Kilitlenene kadar Sonuç kartı "Kasa farkı, sayım kilitlenince görünür." der, telefonun alt çubuğu "Fark sayım
  kilitlenince" yazar; olması gereken nakit ve fark çizilmez, rapor gönderilmez. Kilitlenince alan salt okunur olur
  ("Kilitli sayım · Ayşe · 20:14"), olması gereken ve fark görünür, rapor gönderilir. Sayfa yenilense de kilit yerindedir.
- **Kilitli sayım sessizce değişmez:** alanın altındaki **Sayımı değiştir** yeni tutarı ve **nedeni** (en az 5 karakter)
  ister. Değişiklik eski sayımın üzerine yazılmaz: yeni bir sayım satırı olur (`cash_counts`, yalnız eklenir), işlem
  geçmişine "Kasa sayımı değişti" diye düşer ve yöneticiye görünür. Rapor girildikten sonra sayılanı değiştirmek de aynı
  yoldan geçer (personel farkı görmüştür: neden zorunlu).
- **Yönetici ne görür:** günün kasa görünümünde **Kör sayım** kutusu, satır satır: "Kör sayım 6.400 ₺ · Ayşe · 20:14",
  "Sayım değişti: 6.450 ₺ · Ayşe · 20:31 · çekmecenin altında 50 ₺ çıktı". Sayım kilitlendikten sonra değiştiyse kutu
  turuncudur ("Sayım kilitlendikten sonra değişti: 6.400 ₺ → 6.450 ₺"); rapordaki sayılan geçerli sayımdan farklıysa
  (yönetici düzeltti ya da düzeltme önerisi onaylandı) "Raporda sayılan 6.350 ₺, kilitli sayım 6.400 ₺". Aynı uyarı
  kasa e-postasında WhatsApp bölümlerinden sonra turuncu kutuda ve metin sürümünde de yazar (`emailReport`,
  `renderCashReport` › `blindCount`); sayım tutuyorsa e-posta bugünkü gibidir. Yönetici kör değildir: formu bugünkü gibi
  doldurur, kilit beklemez.
- **Sunucu zorlar:** personelin doğrudan yazdığı raporda sayılan nakit geçerli (en son) sayıma eşit olmak zorundadır
  (`assertBlindCount`, `saveCashReport`'un işleminin içinde); sayım yoksa "Önce çekmecedeki nakdi sayıp kilitleyin; kasa
  farkı sonra görünür.", farklıysa "Sayımı değiştir"i söyleyen ret. Kayıtlı raporun değişmeyen sayılanı geçer (ayar
  açılmadan önce girilmiş ya da yöneticinin düzelttiği rapor yeniden gönderilebilsin). Kilitleme eylemi (`lockCashCount`)
  yalnız kilidi döndürür (sayılan, an, kim): olması gereken ve fark yanıtta yoktur. Sayım ile raporun yazımı aynı gün
  kilidinin (`kasa-gec:<şube>:<gün>`) altında sıraya girer.
- **Kapsam:** yalnız günün raporu. Geç rapor ve sonradan düzeltme önerisi zaten yöneticinin onayından geçer, kilit
  istemez. Personel sayımı yalnız raporunu doğrudan yazabildiği günde (bugün ve dün, ertesi günün raporu girilmemişken)
  kilitler ya da değiştirir; sonrası yöneticinindir ("Bu günün sayımını artık yalnız yönetici değiştirir.").
- **Şube ayarı** (`kasa.kor`, Şubeler › şube › **Kör sayım** anahtarı; [SUBE.md](SUBE.md) › Şube ayarları): seçilmemişken
  eski kasa kullanan şubede **açık**, AsilPOS'un şubesinde kapalıdır; AsilPOS'un şubesinin AsilPOS gününde anahtar ne olursa
  olsun uygulanmaz (sayım AsilPOS'ta kör). Anahtar hemen kaydedilir ve işlem geçmişine yazılır. Kapatılınca personelin
  raporu kilidi beklemez; o güne kadarki sayım geçmişi yerinde kalır ve yöneticiye görünür.
- **Bilinen sınır:** kör sayım personelin Z'deki nakit satıştan olması gerekeni kendisinin hesaplamasını engellemez
  (Z rakamlarını o giriyor); engellediği, ekranın farkı gösterip sayımın ona göre yazılmasıdır.

## Teslim defteri

Dalga 2 (25 Kasım 2026), sahibin isteği: "Teslim defteri: teslim edilen nakdi kimin aldığı kaydedilir. Tuzla'nınki
panelde yapılır." Kurallar `src/lib/teslim.ts` (`tests/teslim-defteri.test.ts`), okuyucu
`src/server/data/handover-ledger.ts`.

- **"Kime" alanı:** kasa raporunda **Sayımdan sonra teslim** 0'dan büyükse altında **Kime** seçicisi çıkar: etkin
  yöneticiler, **Banka (yatırıldı)** ya da **Başka biri** (adı yazılır, en çok 60 karakter). Yeni raporda ve teslim tutarı
  değişince zorunludur ("Sayımdan sonra teslim edileni kimin aldığını seçin…"; form da sunucu da aynı kuralla,
  `handedToMissing`); alan gelmeden önce girilmiş, tutarı değişmeyen raporun boş Kime'si yeniden sorulmaz. Kayıt
  `cash_reports.handed_to` (ad; hesap silinse de okunur) ve yönetici hesabıysa `handed_to_user_id`. Teslim 0 yapılınca
  Kime temizlenir. Geç raporun kendi **Teslim alan**'ı onaylanınca raporun Kime'si olur.
- **Mağazanın ve yurt dışı şubesinin kasası:** Kasayı sayan, Kime ve Teslim alan yalnız o şubenin kişilerini sunar (o şubeye
  kilitli hesaplar, şubelerinde o şube olan sınırlı yöneticiler; Kime'de yalnız yöneticiler). Bütün şubeleri gören
  yöneticiler listede yalnız birbirlerine görünür; mağazanın hesabı onlara teslimi **Başka biri** ile adını yazarak girer
  (gün sonu raporunda da geç raporda da; yazılan ad onayda raporun Kime'si olur). Kafelerin geç raporunda **Başka biri** yok.
  Sunucu da aynı kuralla yazar, listede olmayan hesap reddedilir; raporda zaten kayıtlı kişi kalır. Kural tek yerde:
  `src/server/yonetici-kapsami.ts` › `kasaKisisiKosulu`, `kasaKisisiYazilir` ([ROLLER.md](ROLLER.md#mağaza-ile-kafelerin-ayrılığı)).
- **Nerede yazar:** rapor dökümünde, rapor penceresinde, e-postada ve yöneticinin WhatsApp metninde "Teslim edilen
  2.000 ₺ · Kime: Okan".
- **Defter** (`/panel/kasa/teslim`, yalnız yönetici; Kasa raporu'nun ay görünümündeki **Teslim defteri** kartından ve
  ⌘K'dan): ayın teslimleri tek listede, yeni gün üstte: tarih, şube ("Tümü"de), tutar, **Kime**, **Kaydeden** ve türü
  (Sayımdan sonra, Gün içinde, AsilPOS). Üstte ayın toplamı ve alana göre toplamlar ("Okan: 14.000 ₺ (6)"; büyük / küçük
  harf farkı aynı kişi sayılır, Kime'si yazılmamışlar turuncu "Kime yazılmamış"). **Ay** başlıktaki ay seçicisinden
  (`?ay=`), **şube** panelin şube seçicisinden ("Tümü"de iki şube birlikte; [SUBE.md](SUBE.md)).
- **Para birimi (0.136.0):** her satır kaydın şubesinin para biriminde. Farklı para birimleri toplanmaz: "Tümü"de her para
  biriminin kendi toplam kartı vardır (başlığında şubeleri), alana göre toplam da o kartın içindedir (`ledgerByCurrency`).
  Tek para biriminde sayfa tek karttır. "Tümü" kişinin gördüğü şubelerdir; Silinenler'deki şube girmez.
- **İki kaynak:** (1) kasa raporlarının Sayımdan sonra teslim'i (Kime'siyle; panelde girilen kasa, Tuzla); (2) Kasadan
  çıkanlar'ın **Teslim · ödeme** satırları (`cash_outs`, tür teslim; Kime'si satırın "Kime" alanı). Marina'nın
  AsilPOS'tan gelen teslimleri ikinci kaynaktadır: AsilPOS'un `cashMoves[].recipient`'i satırın Kime'si olur
  ([ASILPOS.md](ASILPOS.md) › Kasadan çıkanlar AsilPOS'tan), defterde "AsilPOS" rozetiyle, kaydeden "AsilPOS".
- **Personel defteri görmez:** `/panel/kasa/teslim` `ADMIN_ONLY_PATHS`'tedir (`src/lib/roles.ts`), sayfa `requireAdmin`
  ile açılır (`tests/roller.test.ts`).

## Gönderince

- **E-posta:** yöneticinin seçtiği adreslere gider. Hiç kaydedilmediyse Vercel'deki `CASH_REPORT_RECIPIENTS` (virgülle ayrılmış adresler; adresler kodda durmaz, yerel kurulum gerçek kişilere rapor göndermez); o da yoksa rapor e-postasız kaydedilir.
  Konu örneği: "Kasa raporu · 21 Ekim Salı · 120 ₺ eksik". Gövde WhatsApp gün sonu metninin düzeninde ve sırasındadır
  (başlık, Z, kasa, kart / yazarkasa, kasadan çıkanlar, zayi ve ikram, not), ardından WhatsApp'ta olmayan bölümler
  (ikram ve ödenmez, yazarkasa cihazı, site o an yanıt verdiyse "laffogato.net (kasadan geçmez)"); ayrıntı: [Gün sonu
  e-postaları](#gün-sonu-e-postaları). Başlıkta gönderen ve (başkaysa) sayan: "Mehmet · sayan Ayşe"; güncellenen raporda
  "Değişen: …"; açılış ya da devir tutmuyorsa kasa bölümünde uyarı ([Açılış ve devir](#açılış-ve-devir)). Panelde
  kayıtlı ikramın menü fiyatıyla değeri eski kasanın ödenmez tutarıyla karşılaştırılır.
  E-posta gitmezse rapor yine kaydedilir; ekranda "Yeniden dene" çıkar. Resend'e rapor satırına ve sürümüne özgü
  anahtarla gider (`cash-{rapor}-r{sürüm}`, `cashEmailKey`; denetim E-40): aynı sürüm iki kez gitmez, "Yeniden dene" aynı
  anahtarı kullanır. Silinip aynı gün (24 saat içinde) yeniden girilen raporun e-postası da gider: yeni rapor yeni
  satırdır, sürümü 1'den başlasa da anahtarı silinenden farklıdır (güne göre anahtar Resend'in 24 saatlik hafızasına
  takılırdı: e-posta gitmez, "Yeniden dene" düşerdi).
  Birden çok kasa açıkken konu, başlık ve metin raporun şubesini yazar; "Panelde aç" o şubenin gününü açar
  (`/panel/kasa?gun=G&sube=marina`, zilin bağlantısı gibi). Bağlantıda şube olmasaydı tarayıcıdaki seçim hangi şubeyi
  gösteriyorsa onun raporu açılırdı (21 Kasım denetimi #2). İşlem geçmişinin anahtarı şubenin günüdür (`cashLogKey`:
  Tuzla `cash:G:rN`, öteki `cash:G:rN:şube`): iki şubenin aynı günkü gönderimi birbirinin kaydını ezmez.
- **AsilPOS günü** (geçiş gününden sonra; denetim E-09): e-postanın ve WhatsApp metninin başında rapor AsilPOS'un gün
  sonundan farklıysa "⚠️ AsilPOS'tan farklı yazılan: Sayılan nakit 9.350 ₺ (AsilPOS'ta 9.000 ₺)"; Z bölümünün adı "AsilPOS
  gün sonu (Z)". Teslim sayımdan sonra yazıldıysa (Teslim edilen) aynı para iki biçimde yazılmıştır: çıkan + teslim ve
  devir (sayılan − teslim) AsilPOS'unkiyle karşılaştırılır, ayrı ayrı fark sayılmaz. Kayıtlı rapor ve günden güne
  görünüm aynı listeyi gösterir ("AsilPOS'tan farklı" rozeti); yöneticinin zilinde "Kasa raporu AsilPOS'tan farklı", AsilPOS
  günü rapordan sonra farklı rakamla yeniden gönderdiyse "AsilPOS rapordan sonra farklı rakamla geldi". Kart
  karşılaştırması AsilPOS'un kartla bahşişini ve kartla cari tahsilatını düşer (Z'nin kartında yok, banka POS'unda var;
  personelin formunda ve WhatsApp'ında da, aynı sonuçla; tutar yalnız yöneticinin metninde ve e-postada, Kart bölümünün
  satırında). AsilPOS'un yazarkasadan geçmeyen ödemesi (Faz 2,
  `offDevice`: Z'nin kartında ve nakdinde var, yazarkasada ve banka gün sonunda yok) aynı yoldan AsilPOS'un kartından ve
  nakdinden düşülür (tutarı yöneticinin metninde ve e-postada Kart bölümünün satırında; [ASILPOS.md](ASILPOS.md) › Kart: yazarkasadan geçmeyen
  ödeme). Geçiş günü boşken metin bugünkü gibi.

### Banka POS Z bloğu: WhatsApp ve e-postada kim neyi görür

- **Banka POS Z bloğu: kim neyi görür.** Kart satırının kaynağı formdakiyle aynı (yazarkasa kartı, yoksa banka gün
  sonu).

| | WhatsApp (personel de gönderir; grup güvenli kanal değildir) | E-posta (alıcıları yönetici seçer) |
|---|---|---|
| Başlık | `*Banka POS Z raporu*` | aynı (kalın başlık); cihaz ve sicil no sondaki "Yazarkasa cihazı" bölümünde |
| Rakamlar | Z no, Nakit, Kredi kartı, Banka gün sonu (varsa) | Günlük toplam ve KDV, oran oran KDV dökümü, Nakit, Kredi kartı, Yemek kartı, Diğer, Banka gün sonu |
| Kart satırı | "✅ Kart eski kasa ile aynı" / "⚠️ Yazarkasa kartı eski kasadan 120 ₺ fazla" | aynı |
| Öteki satırlar | yok (günlük toplam, KDV, fiş sayısı, kendi içinde ve eski kasayla toplam, nakit, yemek kartı, banka karşılaştırmaları girmez) | hepsi (yöneticinin metnindeki satırlar; ✅ / ℹ️ / ⚠️ renkli satır) |
| "Değişen" ve "Fotoğraftan farklı" | yazarkasanın Z no'su, nakdi, kartı ve banka gün sonu değeriyle; günlük toplam, KDV, döküm, fiş sayısı, yemek kartı ve diğer yalnız adıyla ("Yazarkasa toplam değişti", "Yazarkasa fiş sayısı") | değerleriyle |

  Yönetici "WhatsApp ile gönder"e bassa da metin personelinkidir (`whatsappText` → `cashReportText(…, "staff")`).
  WhatsApp'ta banka gün sonu satırı yalnız tutardır: banka ↔ yazarkasa kartı karşılaştırması yöneticinin satırıdır
  (planın §8 örneğindeki ✅ bilerek yazılmadı; sahip isterse açılır). Yazarkasa alanı olmayan eski raporda iki kanalda da bugünkü
  "*Kart*" bloğu, etiket "Banka POS".
- **Fotoğraflar** raporla saklanır (eski kasa Z 6 ay, banka POS Z 400 gün; [FOTOGRAF.md](FOTOGRAF.md) § 4). E-postada ve
  WhatsApp'ta fotoğraf ya da adresi yoktur: "📷 Eski kasa Z ve banka POS Z fotoğrafı panelde" satırı (eski banka POS
  fotoğrafı "banka fişi"; e-postada da aynı satır), net okunmuş bir rakamdan farklı
  yazılan alan ("⚠️ Fotoğraftan farklı yazılan: Kart (fotoğrafta 8.915 ₺)") ve "Gün içinde çıkan"ın altında kasadan
  çıkan satırlar (en çok 6) yer alır. WhatsApp'ta bloğa girmeyen yazarkasa rakamı farklı yazıldıysa yalnız adı geçer
  ("Günlük toplam (banka POS Z)"); e-postada değeriyle, aynı satırda.

### WhatsApp, deneme e-postası, zil ve Bugün

- **WhatsApp:** "WhatsApp ile gönder" ayrıntılı metni hazır açar. Ayarlarda numara girildiyse o sohbet açılır,
  girilmediyse kişi ya da grup seçilir. "Metni kopyala" ile başka yere de yapıştırılır.
- **AsilPOS gününde personelin metni sayımsız** (kör kasa; sahibin isteği, 28 Kasım 2026): Marina'da personel iki düğmeyi
  de görür, metin personelin dökümünün gösterdiği kadardır (`whatsappText(…, { blind: true })`): açılış, sayılan nakit,
  teslim, olması gereken, kasa farkı, ertesi güne devir, açılış ↔ devir uyarıları ve "Değişen" satırı yok; kasa
  bölümünde nakit satış, gün içinde giren ve çıkan (kasadan çıkan satırlarıyla), altında "Kör sayım: açılış, sayılan
  nakit ve kasa farkı yalnız yöneticide."; not personelin kartındaki gibi süzülür. Kasa sayfası da sunucunun eylemi de
  (`cashReportWhatsapp`, eskiden reddediyordu) aynı metni verir. Yöneticinin metni ve Tuzla (eski kasa) günü değişmedi.
  Ayrıntı: [ASILPOS.md](ASILPOS.md) › Kör kasa.
- **Deneme e-postası** (yönetici, Rapor alıcıları): son kayıtlı raporla gider; kayıtlı rapor yoksa yazarkasa alanları
  da dolu bir örnek raporla. Son raporu AsilPOS yazdıysa (24 Aralık 2026) alıcılara giden gün sonu e-postasının aynısıdır:
  aynı kurucu (`dayEndMessage`, `src/server/asilpos/gun-sonu.ts`; deneme için `dayEndTestMessage`, yalnız okur), aynı ek,
  "düzeltildi" işareti ve raporu anlatan cümle ("kendiliğinden yazıldı" ya da "düzeltmesiyle güncellendi";
  `asilpos_day_ends.emailed_report`, göç 0155) son giden e-postanınki; yalnız konunun başında "[Deneme]" yazar. Marina'da da böyle. Elle girilen
  raporun ve AsilPOS'un yazıp sonra bir kişinin düzelttiği raporun deneme e-postası Kasa raporu biçimindedir: mağazada gerçek
  e-postanın aynısı (aynı kurucu, `raporIletisi`, `src/server/cash/report-email.ts`), kafede önceki biçim. Mağazanın örnek
  raporunda yemek kartı, banka POS'u ve yazarkasa yoktur, kasası AsilPOS'tur.
- **Zil:**
  - Personele: akşam 20:00'den sonra bugünün raporu girilmediyse hatırlatma. Saat şube başına (Şube ayarları › Çalışma
    takvimi); AsilPOS'lu kasada metin şubenin banka POS'unun fişini söyler, Türkiye'nin cihazı beklenmeyen şubede
    (`turkiyeCihaziOf`) yalnız Günü kapat'ı (Kasa ve Bugün'de de böyle; Şube ayarları › Banka POS ve yazarkasa;
    belirtilmediyse Pavo). Kasa raporu e-postasının sonundaki "Yazarkasa cihazı" bölümünde cihaz ve sicil no
    ([SUBE.md](SUBE.md) › Şube başına ayarlar).
  - Yöneticiye: dünün raporu girilmediyse, son raporda fark varsa, bugünün ya da dünün açılışı devirle tutmuyorsa
    ve son 7 günün bir raporu ertesi gün kasa alanı değiştirilerek düzeltildiyse bildirim (açılış uyarısı rapor
    yeniden gönderilince, düzeltme uyarısı yeni bir ertesi gün düzeltmesiyle yeniden okunmamış olur).
  - Kasa raporu kasanın para biriminde açık değilse iki rolde de bu satırlar çıkmaz (15 Aralık 2026;
    [BILDIRIMLER.md](BILDIRIMLER.md)). Kasa raporu P8a'dan beri Kenya kasasında da açık: satırlar şilinle çıkar.
- **Bugün ekranı** (`/panel/bugun`): kasa satırı gündüz "Akşam" (sonra), 20:00'den sonra "Yapılacak" (zil ile aynı
  kural, `isCashEvening`); personelde gönderilince "Gönderildi", dünün raporu girilmediyse "Dünkü kasa raporu"
  (bugün de girilebilir). Yöneticiye dünkü ve bugünkü raporun farkı (eksik sorun, fazla yapılacak, tutuyorsa tamam);
  açılış devirle tutmuyorsa ya da rapor ertesi gün düzeltildiyse satır "Sorun var" olur ve açıklamaya yazılır.

## Yönetici

- **Günden güne:** ayın her günü bir satır, rapor girilmeyen günler dahil ([raporun beklendiği ilk günden](#raporun-beklendiği-ilk-gün)
  itibaren). Satırda Z toplamı, nakit / kart, kasa
  farkı rozeti, kart farkı ve "Z tutmuyor" işaretleri var. Fotoğraflı raporda fotoğraf simgesi; net okunmuş bir
  rakamdan farklı yazılan alan varsa **Fotoğraftan farklı** rozeti (turuncu bir alanın ya da başka güne ait fişin
  düzeltilmesi sayılmaz), yanında **Açılış devirden farklı** ve **Ertesi gün düzeltildi**. Satırda gönderen, başkaysa sayan
  ve "· 2 kez düzeltildi". Yazarkasa rozetleri: **Yazarkasa tutmuyor** (amber; kayıtlı yazarkasa rakamları kendi
  içinde tutmuyor) ve **Yazarkasa Z yok** (gri; Z toplamı olan ama yazarkasa Z'si girilmemiş gün, ilk yazarkasa Z'li
  rapordan sonra). Eski kasa ile yazarkasa arasındaki toplam ve nakit farkı rozet almaz. Satıra dokununca ayrıntı açılır:
  fotoğraflar (büyütülür, yönetici siler; rapor kalır), fotoğraftan farklı yazılanlar, açılış ve devir uyarıları,
  "Banka POS Z (yazarkasa)" bölümü (Z no ve fiş sayısı, günlük toplam, KDV ve oran oran döküm, ödemeler, banka gün
  sonu, bütün karşılaştırma satırları, kümülatif ve **Kümülatifi temizle**; [Yazarkasa Z
  raporu](#yazarkasa-z-raporu)), kasadan çıkan satırlar, değişiklikler, WhatsApp, düzenle, e-postayı yeniden
  gönder, sil. Silinen raporun fotoğrafları 30 gün saklanır.
- **Ay seçici (30 Kasım 2026):** kartın başlığında ay listesi, şubenin en eski verisinden (kasa raporu, saklanan föy ya
  da eski kasadan içe aktarılan gün; Tuzla'da Temmuz 2026) bu aya; seçilen ay `?ay=YYYY-MM` ile açılır, oklar da listenin
  içinde kalır (`kasaMonthOptions`). Seçici panelin ortak ay seçicisidir (`MonthPicker`: telefonda 16px yazı, dokunmatikte
  44px; öbür parametreler korunur). Şubenin en eski günü okunamazsa seçici gizlenir, önceki ay oku eskisi gibi sınırsız
  kalır (`kasaPrevMonth`). "Tümü"de her şubenin bölümü kendi listesiyle; ay ikisinde de aynı `?ay=`.

### Eski kasadan içe aktarılan günler

- **Eski kasadan içe aktarılan günler (30 Kasım 2026; sahibin isteği: "detaylı içerikleri görünsün"):** Eski kasadan
  içe aktarılmış gün (içe aktarma ekranı MK4-c'de kalktı, veri ve bu okuma durur; [ASILPOS.md › eski kasa geçmişini içe aktarma](ASILPOS.md#eski-kasa-geçmişini-içe-aktarma-29-kasım-2026-ekran-mk4-cde-kalktı)),
  kasa raporu ve kapanmış föyü olmayan günde "Rapor girilmedi" yerine **salt okunur** satır olarak çizilir: ciro, nakit,
  kart, yemek kartı, online, diğer, indirim (bilinmiyorsa "bilinmiyor"), ödenmez / ikram, fiş sayısı, Z no ve KDV dökümü
  (oran, matrah, KDV), **Eski kasadan içe aktarıldı** etiketiyle. Saklanan KDV dökümü yoksa ya da ciroyu kuruşu kuruşuna
  tutmuyorsa satır %10 varsayımını söyler ("KDV dökümü yok (%10 sayıldı): …" ya da "KDV dökümü ciroyu tutmuyor (%10
  sayıldı): …"; `kdvVarsayim`; ucun yanıtı aynı kalır). Girdiler `modpos-gunler` ucunun yükleyicisinden, sıra Kasa
  raporu'nun (`loadKasaImportedDays`: kasa raporu > kapanmış föy > içe aktarılan; aynı gün iki kez çizilmez). Uç 1 Aralık
  2026'dan beri (MP5) içe aktarılanı esas alır; burada sıra değişmedi, raporlu ve föylü gün rapor / föy kalır; yalnız
  sayfanın kasasının şubesi (Tuzla ile Marina ayrı) ve yalnız eski kasa günleri (şubenin geçiş gününden önce). Satırda
  düğme yok (Gir, Düzenle, sil), tıklanmaz; onay bekleyen geç rapor varsa o satır önce gelir ve o gün ay başlığının
  satırında da sayılmaz (`shownImportedDays`: sayı listedeki etiketli satırlarla tutar). Yalnız rakam gören rolün
  görünümünde (yönetici, müdür); personelin sayfası okumaz. **Hiçbir hesaba girmez:** ay özeti (Z toplamı,
  kasa farkı, eksik / fazla, rapor girilen gün) yalnız kasa raporlarından, ay rakamı (Gelir-gider, Satışlar, Genel bakış,
  kartın ay satırı) `tillRows`'tan; ay başlığında ayrı tek satır: "Eski kasadan içe aktarılan: N gün, X ₺ (ay rakamına
  ayrıca girmez; ay rakamı Satışlar'dan)". Kurallar `src/lib/kasa-gunden-gune.ts`; testler `tests/kasa-modpos-gunleri.test.ts`
  ve `tests/kasa-modpos-gunleri-db.test.ts` (`KASA_MODPOS_GUNLERI_TEST_DATABASE_URL`).

### Ay özeti, eski kasa kaydı ve rapor alıcıları

- **Ay özeti:** Z toplamı, net kasa farkı, eksik ve fazlaların toplamı, rapor girilen gün sayısı; altında ayın açık
  gün ve cirosunun nereden geldiği ve Satışlar'a bağlantı. Yazarkasa Z'si girilen ayda iki bilgi satırı: "Yazarkasa
  (mali) toplamı: 381.809 ₺ · 28 / 30 gün · eski kasa toplamından %11 az" ve "KDV: %10 34.710 ₺ · %20 0 ₺" (KDV dökümü
  eksik günler "Yazarkasa KDV dökümü eksik: 2 gün"). Yalnız bilgidir; ay bilgisine ve hiçbir hesaba girmez (`okcMonth`;
  muhasebe paketinin Z KDV dökümü de buradan). Nakit planının KDV tahmini 27 Kasım 2026'da Vergi bölümüyle kalktı.
- **Eski kasa kaydı** (föy; [MODPOS-API.md](arsiv/MODPOS-API.md) › Nerede görünür): eski kasa günlerinde gün görünümünde (`?gun=`),
  kasa raporu formunun altında iki bölüm: **Eski kasa kaydı** (föyün ayrıntısı: ciro, adisyon ve ortalaması, kişi başı, ödeme
  dağılımı, nakit kasa, ödeme yöntemleri ve banka kırılımı, giderler, cari tahsilatlar, ara kasalar) ve **Panelde yazılan
  rapor** (panelde yazılan raporun ayrıntısı: Z, ödemeler, nakit kasa ve devir zinciri, kart ve yazarkasa, kasadan çıkanlar,
  künye). Föy çekimi ve zil satırı 29 Kasım 2026'da kaldırıldı ([planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)):
  kayıt bölümü yalnız föyü saklanmış eski günlerde görünür. 2 Aralık 2026'da (MK4-b1) "Karşılaştırma" bölümü (kayıt ↔ rapor,
  alan alan), günden güne listedeki "farklı" rozeti ve uyarısı, föyün uyarıları, belgede olmayan alanları, ham XML'i ve
  "gün açıkken alındı" kartı kalktı; veri durur, rakam değişmedi.
- **Rapor alıcıları:** e-posta adresleri (en çok 10), e-posta açık / kapalı, WhatsApp numarası ve "Deneme e-postası".
  E-posta için Vercel'de `RESEND_API_KEY` gerekir (`docs/BILDIRIMLER.md`). E-posta kapalıysa, gönderim kurulmamışsa
  ya da adreslerin hepsi personel / pasif hesabınsa formun Sonuç kartı "gönderince yöneticiye e-posta gider" yerine
  "e-posta kapalı; gönderdikten sonra WhatsApp ile paylaşın" der; yöneticinin "Nasıl çalışır?"u da öyle (denetim
  UI-05).
- **Şube başına**: alıcılar, WhatsApp numarası ve çalışan listesi şubenin ayarıdır; birden çok kasa açıkken Marina
  "Tuzla ile aynı" olabilir, kapatılınca değerler kopyalanır ([SUBE.md › Şube başına ayarlar](SUBE.md#şube-başına-ayarlar-25-kasım-2026)).

Dosyalar: `src/lib/cash-report.ts` (hesap, açılış ↔ devir, düzeltme geçmişi, WhatsApp metni; `tests/kasa-raporu.test.ts`),
`src/server/actions/cash-report.ts` (uçlar), `src/server/cash/report-store.ts` (yazım yolu ve silme; onay yolları da
buradan), `src/server/cash/report-email.ts` ve `src/server/notify/cash-report-template.ts` (e-posta), `src/app/panel/kasa/`; ay
bilgisine aktarım `src/lib/cash-month.ts` (`tests/kasa-ay-bilgisi.test.ts`); fotoğraftan okuma `src/lib/photo-read/`
(`tests/fotograf-okuma.test.ts`), kasadan çıkanlar `src/lib/cash-outs.ts` ve `src/server/actions/cash-outs.ts`; banka POS
Z raporu `src/lib/okc-z.ts` (kimlikler, karşılaştırmalar, ay), `src/lib/photo-read/okc.ts` (okuma),
`src/app/panel/kasa/okc-card.tsx` ve `okc-form.ts` (form). Testler: `tests/okc-z.test.ts`,
`tests/personel-sizinti-kasa.test.ts` (personelin yükünde kümülatif ve yöneticinin satırları yok),
`tests/kasa-okc-db.test.ts` (`KASA_OKC_TEST_DATABASE_URL`, yoksa `KASA_GEC_TEST_DATABASE_URL`: sunucu sütunları,
kümülatifin temizlenmesi, geç rapor onayı, fotoğraf kaldırma).
