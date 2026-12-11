# Barkod okuyucu (mağaza şubesi)

Mağaza şubesinde (perakende) stok sayımı, mal kabul ve stok çıkışı panelde, barkod okutularak yapılır. Okutma el
terminaliyle (ZEBRA TC21, Android ve Chrome), USB ya da Bluetooth okuyucuyla olur: bunlar barkodu klavye gibi yazar.
Panelin okuyucu katmanı (plan KP-47a) bu yazımı insan yazımından ayırır, kodu denetler ve ekrana okutma olarak verir.
Sayım, mal kabul ve ürün bulma ekranları (KP-48, KP-49, KP-23) bu katmanı kullanır; bugün hiçbir ekran kullanmaz.
Telefon kamerasıyla okutma ayrı iştir (KP-47b).

## Yalnız perakende şubede

Okuyucu yalnız iş türü perakende olan ve Barkodla satış, Sayım ya da Mal kabul özelliklerinden biri açık şube seçiliyken
etkindir. Kafe şubelerinde (Tuzla, Marina), "Tümü" görünümünde, online kanalda ve pasif şubede etkin değildir: kafenin
hiçbir ekranı okuyucuyu yüklemez, tuşlar bugünkü gibi davranır. Bunu bir test denetler: okuyucuyu yalnız izin verilen
mağaza ekranları yükleyebilir ve bugün liste boştur. İçerik güvenliği politikası (güvenlik başlıkları) bu işle
değişmedi.

## Okutma nasıl tanınır

Okuyucu karakterleri çok hızlı yazar; insan yazamaz. Kurallar:

- Ardışık karakterler arası ortalama en çok 35 ms ve kod en az 6 karakter olmalı.
- Okutmanın sonunu Enter ya da Tab bildirir. Okuyucu son ek göndermiyorsa son karakterden sonra 100 ms sessizlik yeter
  (yalnız patlama okuyucu hızındaysa).
- İki karakter arası 100 ms'yi geçerse okutma orada biter. Bluetooth'un ya da el terminalinin tek tük takılmaları (ilk
  karakterden sonraki takılma dahil: el terminalinde 0 ms akışta 45 ms, Bluetooth'ta 10 ms akışta 75 ms) ortalamada erir,
  kod bütün kalır; 100 ms'den uzun takılma kodu ikiye böler (parçalar tanınmayan barkod olur, ürüne bağlanmaz). Bu yüzden
  son eksiz kurulumda 100 ms'den yakın gelen iki okutma tek kod olur: okuyucuda Enter son eki açık tutulur (kurulumda 4.
  adım).
- İnsan yazımı (karakter başına 80 ms ve üstü) okutma sayılmaz; yazdığı kutuya olduğu gibi düşer.
- Kısıt: okutmadan 100 ms'den (`KOPMA_MS`) kısa önce elle basılan tuş koda karışır. Zaman, insanın bastığı tuşu
  okuyucunun ilk karakterden sonraki takılmasından ayıramaz; ayırmaya çalışmak okuyucunun kendi kodunu bozar (6
  karakterlik kod okutma sayılmaz, 9 ya da 14 haneli kodun ilk hanesi kutuda kalır). Karışan kod sağlamayla reddedilir
  (okunamadı uyarısı) ya da bilinmeyen barkod olur, ürüne bağlanmaz; tuş adet kutusuna yazılmaz, kutu okutmadan önceki
  hâline döner. ZEBRA TC21'de okutma fiziksel tetikle yapılır; tetik basılıyken 100 ms içinde ekrana yazmak pratikte
  olmaz. Olursa kod yeniden okutulur, tuş yeniden basılır.
- Okutma anlaşılınca karakterler kutuya yazılmaz. İlk iki karakter okuyucu olduğu anlaşılmadan kutuya düşebilir; okutma
  kesinleşince kutu okutmadan önceki hâline (değeri ve imleci) döner. Arama kutusuna elle bir şey yazılmışsa o kalır.
  Açılır listede (birim seçimi gibi) ilk karakterlerin değiştirdiği seçim geri alınır; düzenlenebilir alanda kutuya düşen
  karakterler imlecin önünden silinir.
- Hızlı yazılıp okutma çıkmayan karakterler (ör. iki harfi aynı anda basmak) kaybolmaz: geldiklerinde odakta olan kutuya
  geri yazılır, arada başka kutuya geçilmiş olsa da.
- Enter son eki yutulur: form gönderilmez, okutma kutusu çift saymaz. Tab son eki odağı kaydırmaz.
- Shift ile gelen büyük harf sayılır. Kısayollar (Ctrl ya da Cmd ile), basılı tutulan tuşun tekrarı, Backspace ve oklar
  okutma değildir. Android'in ekran klavyesinin olayları karakter taşımaz, sayılmaz.
- Ekran klavyesiyle bir sözcük yazılırken (altı çizili öneri açıkken) okutulursa okutma yine tanınır ve Enter formu
  göndermez; bileşimi bozmamak için karakterler önce kutuya düşer, okutma kesinleşince kutu eski hâline döner.

## Biçim ve sağlama hanesi

Okuyucu yalnız metni gönderir; biçim metinden tanınır:

- 13 haneli sayı EAN-13, 12 haneli UPC-A, 8 haneli EAN-8 ya da UPC-E (0 ya da 1 ile başlar; 12 haneli UPC-A karşılığı
  da verilir). Sağlama hanesi denetlenir; tutmazsa okutma reddedilir: "Barkod okunamadı, yeniden okutun" ve pes iki ton.
  Tek hanedeki her hata ve komşu iki hanenin yer değiştirmesinin çoğu böyle yakalanır.
- Öbür kodlar (Code 128 ve başkaları) olduğu gibi kabul edilir: Code 128'in dış sağlama hanesi yoktur, okuyucu kendi
  içinde denetler. 6 haneli sayı ya da harfli kod bu gruptadır.
- Mağazanın kendi etiketleri Code 128 ile basılmış 8, 12 ya da 13 haneli sayılarsa EAN sanılıp reddedilebilir. O zaman
  okuyucuda "AIM kimliği" açılır: okuyucu kodun önüne simgeyi yazar, panel onu atar ve Code 128 kodunu denetlemeden alır.
- Boş, 80 karakterden uzun ya da yazdırılamayan karakterli metin barkod sayılmaz.

## Aynı kod, ses ve titreşim

Aynı kod 1,5 saniye içinde ikinci kez gelirse susturulur (okuyucunun çift okuması, tetiğe iki kez basmak); araya başka kod
girerse aynı kod yeniden sayılır. Sayımda aynı ürünü art arda okutmak bilinçli bir eylemdir: sayım ekranı susturmayı
kapatabilir. Okunan kodda kısa tiz bip, okunamayanda pes iki ton çalar; destekleyen telefonda kısa titreşim de olur. Ses
ve titreşim ekranda kapatılabilir. Sesler panelin öbür sesleri gibi çalar (ilk dokunuştan sonra; uyarı saatleri bu
seslere uygulanmaz, okutma kullanıcının kendi eylemidir).

## Okutma kutusu

Ekrandaki "Barkod okut" kutusu iki iş görür:

- DataWedge'in dize biçimi (varsayılan): kod odaktaki kutuya tek seferde girer, tuş olayı yoktur. Kutu bu metni yazmadan
  okutma sayar; ardından gelen Enter ya da Tab yutulur.
- Elle giriş: kod kutuya yazılıp Enter'a basılırsa okutma sayılır. EAN ve UPC'nin sağlaması yine denetlenir.
- Kutuda elle yarım yazılmış bir kod varken okutulursa okutma ona eklenmez: yazılan kutuda kalır, okutma bir kez sayılır.
  Klavye açıkken (elle yazma) tek seferde gelen metin yalnız 8, 12 ya da 13 haneli sayıysa okutma sayılır; ekran
  klavyesinin sözcük önerisi okutma değildir.

Kutu el terminalinde ekran klavyesini açmaz (okutmada klavye ekranı kapatmasın); yanındaki klavye düğmesi elle yazmak
için klavyeyi açar, yeniden basınca kapatır. Kutu odakta tutulur: boş bir yere ya da bir düğmeye dokununca odak kutuya
döner, düğmenin işi yine olur (başka bir yazı kutusu ve açık pencere hariç). Klavyeyle gezinen kullanıcı kutuya hapsolmaz:
Tab kutudan klavye düğmesine ve sonraki düğmelere geçer, Shift+Tab geri döner; Tab ile varılan düğmeden odak geri
alınmaz. Kutu 48 px, düğme 44 px; erişilebilir adı ve metinleri şubenin dilinde (Türkçe ya da İngilizce).

Dize biçiminde okutma kutusu dışında bir kutu odaktaysa (ör. sayımda adet kutusuna dokunulduysa):

- EAN ve UPC (8, 12 ya da 13 haneli sayı) o kutuya yazılmaz: okutma sayılır, ardından gelen Enter formu göndermez, Tab
  odağı kaydırmaz. Adet kutusuna barkod yazılıp kaydedilmez.
- Metinden sonra gelen ilk Enter ya da Tab, 300 ms içindeyse son ektir. Yakınlık iki saatle ölçülür: tuşun kendi zamanı
  ile metnin zamanı arasındaki fark (hangisi önce olursa olsun; yavaş el terminali metni geç işleyince Enter'ın zamanı
  metninkinden önce kalabilir) ya da ikisinin sayfada işlendiği anlar arasındaki fark. Arada başka bir tuş gelirse
  (elle yazılan harf) Enter son ek sayılmaz, elle giriştir.
- Telefon, e-posta, adres, parola, tarih ve saat kutuları (türü `tel`, `email`, `url`, `password`, `date`, `time`; ekran
  klavyesi kipi `tel`, `email`, `url`; otomatik doldurma `tel`, `email`, `one-time-code`, `cc-…`) ve `data-barkod-yok`
  işaretli kutular bu kuralın dışındadır: tek seferde gelen sayı kutuya yazılır. Android'de ekran klavyesinin pano önerisi
  ve sesle yazma da metni tek seferde yazar; bu kutulara yapıştırılan telefon, fatura ya da belge numarası okutma sayılmaz.
  Sayım ve mal kabul ekranları (KP-48, KP-49) fatura no, belge no ve telefon gibi alanlara `data-barkod-yok` koyar. Kısıt:
  işaretsiz bir yazı kutusuna 8, 12 ya da 13 haneli bir sayı pano önerisiyle ya da sesle yazılamaz (okutma ya da "okunamadı"
  olur); elle tuşlayarak yazılır. Klavye gibi okuyucunun tuşla gelen okutması işaretli kutularda da tanınır.
- Harfli kod (Code 128 ile basılmış mağaza etiketi) ekran klavyesinin sözcük önerisinden ayırt edilemez: o kutuya yazılır
  ve Enter formu gönderir. Bu yüzden "Send characters as events" açık tutulur (kurulumda 5. adım); sayım ve mal kabul
  ekranları (KP-48, KP-49) miktar alanını üst sınırla doğrular.

## ZEBRA TC21 DataWedge kurulumu

TC21'de DataWedge uygulamasında Chrome için bir profil açılır:

1. Profil: yeni profil (ör. "Asil panel"), "Associated apps" › uygulama com.android.chrome, etkinlik yıldız (bütün etkinlikler).
2. Barcode input: açık. Çözücüler (Decoders): EAN-13, EAN-8, UPC-A, UPC-E0, Code 128 açık; gerekmeyenler kapalı.
   UPC-E0'ın ayarlarında "Report check digit" açık ve "Preamble" › "Preamble Sys Char" seçilir: kod 8 hane gelir, panel
   sağlamasını denetler. Bu ayarların varsayılanı Zebra belgesinde yazmıyor; açıkça seçilir. Böyle olmazsa UPC-E 6 ya da
   7 hane gelir, tanınmayan kod sayılır ve sağlaması denetlenmeden kabul edilir. (Başka yol: "Convert UPCE0 To UPCA" açık;
   kod 12 haneli UPC-A olarak gelir ve denetlenir.)
3. Keystroke output: açık.
4. Keystroke output › Basic Data Formatting: "Enable" açık, "Send data" açık, "Send ENTER key" açık.
5. Keystroke output › "Send characters as events": açık (önerilen). Karakterler tuş olayı olarak gelir; sayfada odak nerede
   olursa olsun okuyucu katmanı okutmayı tanır. Karakter düşerse "Inter character delay" 20 ms yapılır, yetmezse 30 ms;
   35 ms'nin üstünde okutma insan yazımı sayılır ve kod kutuya düşer.
6. "Send characters as events" kapalıysa (dize biçimi) kod yalnız odaktaki kutuya gider: ekranın okutma kutusu odakta
   olmalıdır (kutu odağı kendisi tutar).
7. İsteğe bağlı: Code 128 ile basılmış sayısal mağaza etiketleri için Barcode input › Scan params › "Code ID type":
   "Code ID Type Aim" (AIM kimliği; okuyucu kodun önüne üç karakterlik simge kimliği yazar).

USB ve Bluetooth okuyucu (masaüstü ya da kasa bilgisayarı) Enter son ekiyle kurulur; Bluetooth okuyucu yavaşsa önce
okuyucunun hızı yükseltilir. Eşik panelde tek sabittir, kurulumda denenir.

## Elle deneme listesi

TC21 üzerinde Chrome'da, mağaza şubesi seçiliyken okuyucuyu kullanan ekranda (ilk ekran KP-48 ile gelir):

1. Arama kutusuna elle birkaç harf yazın: harfler kutuya düşer, okutma sayılmaz.
2. Kutu odaktayken bir EAN-13 etiketi okutun: kod kutuya düşmez, yazdığınız harfler yerinde kalır, okutma sayılır, kısa
   bip çalar.
3. Odak hiçbir kutuda değilken okutun: okutma sayılır.
4. Aynı etiketi hemen yeniden okutun: susturulur (bip yok). Başka bir etiket, sonra ilki: ikisi de sayılır.
5. Sağlaması bozuk bir etiket (ya da elle yazılmış yanlış 13 hane + Enter) okutun: "Barkod okunamadı" uyarısı ve pes iki ton.
6. DataWedge'de "Send characters as events"i kapatın, okutma kutusu odaktayken okutun: okutma bir kez sayılır, kutu boş
   kalır. Klavye düğmesiyle kodu elle yazıp Enter'a basın: okutma sayılır.
7. Dize biçimindeyken adet kutusuna dokunup bir EAN-13 okutun: adet değişmez, form kaydolmaz, okutma sayılır.
8. Okutma kutusuna elle birkaç hane yazın, sonra bir etiket okutun: yazdığınız kalır, okutma bir kez sayılır.
9. Arama kutusunda ekran klavyesiyle bir sözcük yazarken (öneri altı çizili) okutun: okutma sayılır, kod kutuda kalmaz,
   arama gönderilmez. Kod kutuda kalıyorsa sonucu not edin (bu durum yalnız masaüstü Chromium'da denendi).
10. Bilgisayarda USB okuyucuyla, okutma kutusundayken Tab'a basın: odak klavye düğmesine, sonra sonraki düğmeye geçer;
    Enter o düğmeyi çalıştırır.
11. Dize biçimindeyken bir telefon ya da fatura no kutusuna Gboard'un pano önerisinden 12 haneli bir numara yapıştırın:
    numara kutuya yazılır, uyarı çıkmaz. Aynı kutudayken bir etiket okutun ("Send characters as events" açık): okutma
    sayılır, kod kutuya düşmez.
12. Dize biçimindeyken arama kutusuna, ekran yüklenirken ya da yavaşken, peş peşe birkaç etiket okutun: form hiç
    gönderilmez, her okutma bir kez sayılır. Gönderilen ya da iki kez sayılan okutma olursa sonucu not edin.
13. Kafe şubesi (Tuzla ya da Marina) ve "Tümü" seçiliyken aynı ekranlarda hiçbir şey değişmez; okuyucu yüklenmez.

## Okuyucu katmanı (teknik)

Saf çekirdek `src/lib/barkod/` altında, DOM'a ve Next'e bağlı değil; `tests/barkod-okuyucu.test.ts` doğrudan çalıştırır:

- `algilayici.ts`: `OkutmaAlgilayici` durum makinesi. `tus(girdi)` her keydown için karar verir (`yut`, `sira`, `okutma`
  `{kod, ilkSira, sonek}`, `geriYaz`), `sessizlik(zaman)` son eksiz okutmayı bitirir, `sessizlikZamani` zamanlayıcının
  anıdır. Sabitler: `ARALIK_UST_MS = 35` (ortalama), `EN_AZ_UZUNLUK = 6`, `KOPMA_MS = 100` (dizi kopar),
  `SESSIZLIK_MS = 100` (son eksiz bitiş), `YUTMA_EN_AZ = 3` (yutma bu kadar hızlı karakterden sonra başlar),
  `YUTMA_ARALIK_UST_MS = 70` (yutarken daha uzun ara gelirse yutulanlar geri yazılır), `GEC_SONEK_MS = 300` (son eksiz okutmadan sonra gelen
  Enter/Tab yutulur). Ortalama ve uzunluk dizinin tamamına bakar; kod dizinin bütün karakterleridir (dizinin başındaki
  yavaş karakter ayrılmaz). `geriYaz` ile birlikte `geriYazSira` (ilk yutulan karakterin sırası: çağıran o karakterin
  anlığındaki kutuya yazar). `isComposing`'li ama gerçek tuş kodlu (229 değil) tuş sayılır, yutulmaz.
  `tekSeferdeMetinMi(inputType, data, { siki })` dize biçimini tanır (`siki`: yalnız 8, 12, 13 haneli sayı);
  `metinSonekiMi(sonMetin, simdi)` dize okutmasının son ekini: iki taraf da `OlayAni` `{zaman, islenme}` (olayın
  `timeStamp`'i ve işlendiği anın `performance.now()`'ı); damgalar arası mutlak fark ya da işlenme farkı `GEC_SONEK_MS`
  içindeyse son ek. Çağıran metni arada gelen her başka tuşta unutur. `barkodDisiKutu({tur, kip, tamamlama, isaretli})`:
  dize biçiminin öbür kutularda okutma sayılmayacağı kutu (tel, email, url, password, tarih ve saat türleri; tel, email,
  url kipleri; tel*, email, one-time-code, cc-* belirteçleri; `data-barkod-yok`).
- `bicim.ts`: `barkodCoz(ham)` → `{tamam, kod, bicim, upcA?}` ya da `{tamam: false, neden: "saglama" | "gecersiz"}`;
  `gs1SaglamaHanesi`, `upcEGenislet`; AIM kimliği (`]C0`, `]E0`, `]E4`). `BARKOD_EN_UZUN = 80`.
- `okutma.ts`: `OkutmaIsleyici.isle(ham, kaynak, zaman)` → okundu / okunamadi / susturuldu; `TEKRAR_SUSTURMA_MS = 1500`
  son kabulden sayılır; `tekrarSustur` kapatılabilir, `unut()` hafızayı siler.
- `etkin.ts`: `okuyucuEtkin(sube)` ve `okuyucuKapsamdaEtkin(kapsam, subeler)`; `OKUYUCU_OZELLIKLERI`.
- `odak.ts`: `odakGeriAlinsinMi(hedef, sonGiris)`: okutma kutusu odağı yalnız boşluktan (`bos`) ve işaretçiyle geçilen
  düğmeden (`dugme` + `isaretci`) geri alır; kendi klavye düğmesi, pencere içi, başka kutu ve klavyeyle geçiş hariç.
- `metin.ts`: iki dilli metin tablosu `BARKOD_METINLERI` (`tr`, `en`), `barkodMetinleri(dil)`, `okunamadiMetni`.

React katmanı `src/components/barkod/` altında (istemci):

- `use-barkod-okuyucu.ts`: `useBarkodOkuyucu({ etkin, onOkut, onHata?, tekrarSustur?, ses?, titresim? })`. Pencerede,
  yakalama aşamasında keydown dinler; `etkin` false iken dinleyici kurmaz. Yutulan olayda `preventDefault` ve
  `stopImmediatePropagation`. Her karakterden önce odaktaki kutunun değeri ve seçimi saklanır; okutmada dizinin ilk
  karakterinin anlığına dönülür. Pencerede yakalama aşamasında `beforeinput` da dinlenir: okutma kutusu
  (`data-barkod-kutusu`) dışındaki kutuya tek seferde gelen 8, 12, 13 haneli sayı iptal edilir (edilemezse `input`'ta
  anlığa dönülür), okutma sayılır (`kaynak: "metin"`), ardından `metinSonekiMi` ile tanınan Enter/Tab yutulur;
  `barkodDisiKutu` kutuları ve `data-barkod-yok` atası olan kutular hariç.
- `kutu-deger.ts`: anlık üç türlü (`yazi`, `liste`, `duzenlenebilir`). React'in denetimli kutularında değer prototipin
  yerleşik ayarlayıcısıyla yazılır, ardından `input` (listede `change` da) olayı gönderilir; geri yazma `setRangeText`
  ile. Düzenlenebilir alanda geri alma `Selection.modify` + `execCommand("delete")`, geri yazma `execCommand("insertText")`
  (yalnız alan hâlâ odaktaysa).
- `okutma-kutusu.tsx`: `<OkutmaKutusu dil onOkut onHata? tekrarSustur? ses? titresim? klavyesiz? odakta? autoFocus? />`.
  `beforeinput` `insertText` (iptal edilemezse `input`'ta geri alınır; kutudaki elle metin ve seçim kalır), Enter ile elle
  giriş, `inputmode="none"`; klavye kipinde `siki`. Odak kaçınca `odakGeriAlinsinMi` (son girdi `pointerdown` mı
  `keydown` mı, pencerede yakalama aşamasında izlenir).
- `geri-bildirim.ts`: sesler `src/components/panel/live/sounds.ts`'in `okut` ve `okut_hata` türleriyle (panelde bütün
  sesler oradan; `tests/ses-cikisi.test.ts`), titreşim `navigator.vibrate`.

Okuyucuyu kullanacak sayfa `tests/barkod-kapsam.test.ts` › `IZIN_LISTESI`'ne eklenir ve kancayı
`etkin: okuyucuKapsamdaEtkin(kapsam, subeler)` ile açar. Kafenin hiçbir dosyası okuyucu modülünü içe aktarmaz.

### Tarayıcı denemesi (teknik)

`npm run barkod:tarayici` (`scripts/barkod-tarayici.ts`): kanca ve kutu esbuild ile geçici bir HTML düzeneğine derlenir
(uygulamaya rota eklenmez), Playwright'ın Chromium'unda CDP `Input.dispatchKeyEvent` (5 ms, 0 ms, 3 ms son eksiz, 50 ms,
90–120 ms insan) ve `Input.insertText` (DataWedge dize biçimi, önünde keyCode 229) ile denenir; ikinci tur Android
Chrome öykünmesi (dokunmatik, 360 px, İngilizce). React'in denetimli kutusu, denetimsiz kutu ve çok satırlı alanın
ortasında geri dönüş, form gönderilmemesi, susturma, `etkin` false, kutunun ölçüleri (`.next` derlemesi varsa panelin
CSS'iyle) denetlenir. İnceleme bulgularının adımları: Tab ile kutudan çıkış ve fareyle / dokunarak düğme, yarım metinli
kutuda dize okutması (klavye kapalı ve açık), adet ve arama kutusunda dize okutması (`Input.insertText` + Enter / Tab),
harfli tek seferlik metin, açılır liste ve düzenlenebilir alanda okutma, yuvarlamadan sonra kutu değiştirme, okutmadan
60 ms önce adet kutusuna elle basılan hane (kısıt: koda karışır, 'diğer' ya da okunamadı; adet "1" kalır) ve IME
bileşimi (`Input.imeSetComposition`) sürerken okutma. Doğrulama bulgularının adımları: ilk karakterden sonra takılma (75
ms + 10 ms akış, 45 ms + 0 ms akış; EAN-13 ve harfli kod), Enter'ın donanım zamanı metinden 10, 30 ve 400 ms önce (CDP
`timestamp`), okutmanın işleyicisi sayfayı 400 ms tutarken Enter, okutma kutusunda yarım metin varken geride Enter, dize
okutmasından sonra elle harf ve Enter, `type="tel"` ve `data-barkod-yok` kutusuna tek seferde sayı ve işaretli kutuda
tuşla okutma. Önek ayırmanın kaldırılmasının adımları: adet "1" odaktayken ilk karakterden sonra 45/0 ve 75/10 ms
takılmayla 6 karakterlik kod (sayısal ve harfli), 9 ve 14 haneli sayısal kod, ilk hanesi 0 olan EAN-13 ve harfli Code
128 (kod tam, adet "1" kalır, form gönderilmez); toplam 63 adım. Tarayıcıda bekleme CDP'nin gidiş dönüşüyle uzar: 90 ms
bekleme gerçekte 105 ms olabilir ve diziyi `KOPMA_MS`'de böler (bilinen kısıt); takılma adımı bu yüzden 75 ms bekler, 90
ms birim testindedir. `npm test`'te değildir: Playwright panelin bağımlılığı değil (CI'da Chromium yok) ve deneme gerçek
zamanlı tuş aralıklarıyla koşar. Okuyucuya dokunan PR'da yerelde koşulur ve sonucu PR'a yazılır.
