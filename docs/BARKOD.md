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
- İki karakter arası 100 ms'yi geçerse okutma orada biter. Bluetooth'un tek tük takılmaları ortalamada erir; 100 ms'den
  uzun takılma kodu ikiye böler (parçalar tanınmayan barkod olur, ürüne bağlanmaz).
- İnsan yazımı (karakter başına 80 ms ve üstü) okutma sayılmaz; yazdığı kutuya olduğu gibi düşer.
- Okutma anlaşılınca karakterler kutuya yazılmaz. İlk iki karakter okuyucu olduğu anlaşılmadan kutuya düşebilir; okutma
  kesinleşince kutu okutmadan önceki hâline (değeri ve imleci) döner. Arama kutusuna elle bir şey yazılmışsa o kalır.
- Enter son eki yutulur: form gönderilmez, okutma kutusu çift saymaz. Tab son eki odağı kaydırmaz.
- Shift ile gelen büyük harf sayılır. Kısayollar (Ctrl ya da Cmd ile), basılı tutulan tuşun tekrarı, Backspace ve oklar
  okutma değildir. Android'in ekran klavyesinin olayları karakter taşımaz, sayılmaz.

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

Kutu el terminalinde ekran klavyesini açmaz (okutmada klavye ekranı kapatmasın); yanındaki klavye düğmesi elle yazmak
için klavyeyi açar, yeniden basınca kapatır. Kutu odakta tutulur: boş bir yere ya da bir düğmeye dokununca odak kutuya
döner (başka bir yazı kutusu ve açık pencere hariç). Kutu 48 px, düğme 44 px; erişilebilir adı ve metinleri şubenin
dilinde (Türkçe ya da İngilizce).

## ZEBRA TC21 DataWedge kurulumu

TC21'de DataWedge uygulamasında Chrome için bir profil açılır:

1. Profil: yeni profil (ör. "Asil panel"), "Associated apps" › uygulama com.android.chrome, etkinlik yıldız (bütün etkinlikler).
2. Barcode input: açık. Çözücüler (Decoders): EAN-13, EAN-8, UPC-A, UPC-E, Code 128 açık; gerekmeyenler kapalı.
   UPC-E'de "Report check digit" açık kalır.
3. Keystroke output: açık.
4. Keystroke output › Basic Data Formatting: "Enable" açık, "Send data" açık, "Send ENTER key" açık.
5. Keystroke output › "Send characters as events": açık (önerilen). Karakterler tuş olayı olarak gelir; sayfada odak nerede
   olursa olsun okuyucu katmanı okutmayı tanır. Karakter düşerse "Inter character delay" 20 ms yapılır, yetmezse 30 ms;
   35 ms'nin üstünde okutma insan yazımı sayılır ve kod kutuya düşer.
6. "Send characters as events" kapalıysa (dize biçimi) kod yalnız odaktaki kutuya gider: ekranın okutma kutusu odakta
   olmalıdır (kutu odağı kendisi tutar).
7. İsteğe bağlı: Code 128 ile basılmış sayısal mağaza etiketleri için Keystroke output › "Send AIM code ID" (AIM kimliği).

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
7. Kafe şubesi (Tuzla ya da Marina) ve "Tümü" seçiliyken aynı ekranlarda hiçbir şey değişmez; okuyucu yüklenmez.

## Okuyucu katmanı (teknik)

Saf çekirdek `src/lib/barkod/` altında, DOM'a ve Next'e bağlı değil; `tests/barkod-okuyucu.test.ts` doğrudan çalıştırır:

- `algilayici.ts`: `OkutmaAlgilayici` durum makinesi. `tus(girdi)` her keydown için karar verir (`yut`, `sira`, `okutma`
  `{kod, ilkSira, sonek}`, `geriYaz`), `sessizlik(zaman)` son eksiz okutmayı bitirir, `sessizlikZamani` zamanlayıcının
  anıdır. Sabitler: `ARALIK_UST_MS = 35` (ortalama), `EN_AZ_UZUNLUK = 6`, `KOPMA_MS = 100` (dizi kopar),
  `SESSIZLIK_MS = 100` (son eksiz bitiş), `YUTMA_EN_AZ = 3` (yutma bu kadar hızlı karakterden sonra başlar),
  `YUTMA_ARALIK_UST_MS = 70` (yutarken daha uzun ara gelirse yutulanlar geri yazılır), `GEC_SONEK_MS = 300` (son eksiz
  okutmadan sonra gelen Enter/Tab yutulur). `tekSeferdeMetinMi(inputType, data)` dize biçimini tanır.
- `bicim.ts`: `barkodCoz(ham)` → `{tamam, kod, bicim, upcA?}` ya da `{tamam: false, neden: "saglama" | "gecersiz"}`;
  `gs1SaglamaHanesi`, `upcEGenislet`; AIM kimliği (`]C0`, `]E0`, `]E4`). `BARKOD_EN_UZUN = 80`.
- `okutma.ts`: `OkutmaIsleyici.isle(ham, kaynak, zaman)` → okundu / okunamadi / susturuldu; `TEKRAR_SUSTURMA_MS = 1500`
  son kabulden sayılır; `tekrarSustur` kapatılabilir, `unut()` hafızayı siler.
- `etkin.ts`: `okuyucuEtkin(sube)` ve `okuyucuKapsamdaEtkin(kapsam, subeler)`; `OKUYUCU_OZELLIKLERI`.
- `metin.ts`: iki dilli metin tablosu `BARKOD_METINLERI` (`tr`, `en`), `barkodMetinleri(dil)`, `okunamadiMetni`.

React katmanı `src/components/barkod/` altında (istemci):

- `use-barkod-okuyucu.ts`: `useBarkodOkuyucu({ etkin, onOkut, onHata?, tekrarSustur?, ses?, titresim? })`. Pencerede,
  yakalama aşamasında keydown dinler; `etkin` false iken dinleyici kurmaz. Yutulan olayda `preventDefault` ve
  `stopImmediatePropagation`. Her karakterden önce odaktaki kutunun değeri ve seçimi saklanır; okutmada dizinin ilk
  karakterinin anlığına dönülür.
- `kutu-deger.ts`: React'in denetimli kutularında değer prototipin yerleşik ayarlayıcısıyla yazılır, ardından `input`
  olayı gönderilir; geri yazma `setRangeText` ile.
- `okutma-kutusu.tsx`: `<OkutmaKutusu dil onOkut onHata? tekrarSustur? ses? titresim? klavyesiz? odakta? autoFocus? />`.
  `beforeinput` `insertText` (iptal edilemezse `input`'ta geri alınır), Enter ile elle giriş, `inputmode="none"`.
- `geri-bildirim.ts`: sesler `src/components/panel/live/sounds.ts`'in `okut` ve `okut_hata` türleriyle (panelde bütün
  sesler oradan; `tests/ses-cikisi.test.ts`), titreşim `navigator.vibrate`.

Okuyucuyu kullanacak sayfa `tests/barkod-kapsam.test.ts` › `IZIN_LISTESI`'ne eklenir ve kancayı
`etkin: okuyucuKapsamdaEtkin(kapsam, subeler)` ile açar. Kafenin hiçbir dosyası okuyucu modülünü içe aktarmaz.

### Tarayıcı denemesi (teknik)

`npm run barkod:tarayici` (`scripts/barkod-tarayici.ts`): kanca ve kutu esbuild ile geçici bir HTML düzeneğine derlenir
(uygulamaya rota eklenmez), Playwright'ın Chromium'unda CDP `Input.dispatchKeyEvent` (5 ms, 0 ms, 3 ms son eksiz, 50 ms,
90–120 ms insan) ve `Input.insertText` (DataWedge dize biçimi, önünde keyCode 229) ile denenir; ikinci tur Android Chrome
öykünmesi (dokunmatik, 360 px, İngilizce). React'in denetimli kutusu, denetimsiz kutu ve çok satırlı alanın ortasında
geri dönüş, form gönderilmemesi, susturma, `etkin` false, kutunun ölçüleri (`.next` derlemesi varsa panelin CSS'iyle)
denetlenir. `npm test`'te değildir: Playwright panelin bağımlılığı değil (CI'da Chromium yok) ve deneme gerçek zamanlı
tuş aralıklarıyla koşar. Okuyucuya dokunan PR'da yerelde koşulur ve sonucu PR'a yazılır.
