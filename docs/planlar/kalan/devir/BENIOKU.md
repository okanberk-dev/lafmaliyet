# Devir: 28 Aralık 2026

Bu klasör, 27 ve 28 Aralık'taki oturumdan kalan işlerin tarifini, inceleme bulgularını ve verilmiş kararları taşır. Yeni oturum buradan sürer; başka bir
yere bakması gerekmez. Her işin kodu kendi dalında, dalın son "Ara kayıt" commit'indedir. Biten işin dosyası ve satırı silinir; klasör boşalınca o da.

## Önce

1. Açık PR'lara ve dalların son commit'ine bak. Önceki oturum kapandı: dallar boştur, doğrudan sürdürülür. Sonra [kontrol-listesi.md](kontrol-listesi.md) A bölümünü
   baştan sona yap, B bölümünü sahibe küçük parçalar hâlinde sor; sorarken işler durmaz.
2. Aşağıdaki sırayla git. Her işte: dalı al, ana dalı içine birleştir, farkı baştan sona oku, dosyadaki bulgulardan açık kalanları önce düşen testle düzelt,
   yazanı görmemiş ayrı bir ajana okut, PR aç, bütün denetimler yeşilken birleştir.
3. Panelde sıradaki boş ikinci hane alınır (0.191.0, 0.192.0 …); kasada 0.137.0'dan başlar (uyarı dallarının içinde yazan 0.136.0 ve panel sürümü değiştirilir). Aynı sürümü iki iş alırsa sonra gelen artırır.
4. Sahip %98 kullanımda durulmasını ve sınır yenilenince kendiliğinden sürülmesini istedi: yeni oturum bunun için kendi saatlik görevini kurar, işler bitince kapatır.

## Yarım işler, sırasıyla

| No | İş | Depo ve dal | Durum | Dosya |
| --- | --- | --- | --- | --- |
| Bulgular | Kenya mağazasının yedi bulgusu (sayım, içe aktarma, kaçak raporu, geçiş günü). **0.193.0 ile yayında** | panel `magaza-sayim-ve-katalog-duzeltmeleri` (PR 677) | Ölçüldü (29 Aralık), küçük açıkları 0.195.1 ile kapandı. Kalan: sahibe iki soru ve bilinen sınırlar | [magaza-bulgulari.md](magaza-bulgulari.md) |
| T38 | Uyarı ne olduğunu, nedenini, neyin güvende olduğunu ve ne yapılacağını söyler; kısa kod ve "Kopyala" düğmesi | kasada 0.142.0 (PR 478), panelde 0.205.0 (PR 672) ile | **Bitti.** Gerçek Pavo'yla, gerçek iPhone'da ve mağazada denenecekler [kontrol-listesi.md](kontrol-listesi.md) B'de ve KALANLAR.md'de. Panelde kalan iki küçük iş aşağıda, "Küçük açıklar"da | [uyari-sozlesme.md](uyari-sozlesme.md), [uyari-bulgular.md](uyari-bulgular.md) |
| T42 | Kasa bilgisayarının ve ağdaki fiş yazıcısının adresi değişince kasa söyler | kasada 0.141.0 (PR 484) ve 0.143.0 (PR 490) ile | **Bitti.** Yazılı ama başlanmamış dilimler (yazıcıyı kendiliğinden bulma, açık sayfanın kendini düzeltmesi, değişmeyen ad, "Kasayı bul") yalnız sahip isterse | [kasa-adres.md](kasa-adres.md) |
| T43 | Veritabanının Neon'dan sahibin Coolify sunucusuna taşınması | araçlar panelde 0.189.0 ile | Araçlar ana dalda; **taşıma yapılmadı**. Günün sırası: [../../coolify-tasima.md](../../coolify-tasima.md), ayrıntısı | [tasima-gunu.md](tasima-gunu.md) |
| T39 | Mağaza sayımları (#1–#6) bölüm olur, stok toplanır | panelde 0.190.0 ile | **Kod bitti.** Kalan yalnız sahibin mağazada yapacakları (aşağıda); ajan 6 numaralı sayıma ve canlı stoğa dokunmaz | [sayim-bulgular.md](sayim-bulgular.md) |

### 30 Aralık'ta durdurulanlar

Sahip kalan kullanım payı için beş oturumu durdurdu. Kodları dallarında kayıtlı, PR'ları yok; 1 Ocak 2027 Cuma'dan sonra bu sırayla sürülür. Mağazanın (Madame Coco)
işleri 31 Aralık'ta sahibin sözüyle önden sürüldü: Sayımları topla'nın birinci sınırı 0.206.1 ile kapandı, ikincisi bağımsız okumada geri çevrildi
([magaza-bulgulari.md](magaza-bulgulari.md) › Bilinen sınırlar); kasayı serbest bırakma 0.206.2, tanım ekranlarının uyarıları 0.206.3, sayım silme 0.207.0, panelde etiket (Etiketler sayfası, rulo) 0.208.0, yarıda durdurulan etiket işi kasa 0.143.1 ile bitti. Her birinde
önce ana dal alınır, eksik denetimler koşulur, yazmamış bir ajan okur, sonra sürüm ve sürüm notu yazılır.

| Sıra | İş | Depo, dal, son kayıt | Ne bitti, ne kaldı |
| --- | --- | --- | --- |
| 4 | Seyrek açılan sekiz sayfanın ilk açılışı yavaş | panel `seyrek-sayfalar-hizli-acilir`, `098a41614` | Tip denetimi, tam test, docs/DEPLOY.md bölümü, bağımsız okuma ve sürüm kaldı |
| 5 | Eski belgeler (T33) | panel `belgeler-guncel`, `b9be76d13` | `docs/KIYAS.md`, `docs/BUGUN.md`, KALANLAR'ın eski satırları ve `isler.md` temizliği kaldı |

Dosyalardaki "session folder" ve göreli yollar önceki oturumun geçici klasörüdür; artık yoktur, gerekmez.

## Sahibin 27–28 Aralık'ta söyledikleri

- **Sayım (T39):** "Daha önce saydıklarım boşa gitmesin; bölüm bölüm göstersin ama toplam sayı versin. 1-2-3-4-5-6 olanların bölümlerini birinci bölüm, ikinci
  bölüm yaz, ben sonra değiştireyim, stokları da topla." Bölüm adı başlarken eklenir, sonra değişir, kaydedilir ve kolayca seçilir. Canlı stok yalnız sahibin
  kendi bastığı düğmeyle değişir; 6 numaralı sayıma ajan dokunmaz.
- **Adresler (T42):** "Başka yerde de olmasın, yazılımla kalıcı yap": Pavo (kasa 0.134.0), tabletler ve karekod (0.141.0), ağ yazıcısının uyarısı (0.143.0) bitti.
- **Taşıma (T43):** Coolify'da ayrı proje; hiçbir şey eksik kalmaz; sahip Vercel'de hiçbir şey yapmaz. Panelin tamamı sonra oraya geçer. Bu taşıma için "tam yetki"
  verdi. Kaydın durduğu birkaç dakika sahibe **önceden** söylenir, sakin bir an seçilir. Neon silinmez; en erken bir ay sonra sahibin kararıyla kapanır.
  O sunucuda başka müşterilerin projeleri de vardır: onlara, ağlarına ve yedeklerine dokunulmaz.
- **Uyarılar (T38):** "Çıkan uyarıdan ne olduğunu anlayalım, sana da söylemesi kolay olsun."

## T39: sahibin mağazada yapacakları

1. 6 numaralı sayım hâlâ açıksa bitirir ve onaylar; sayılmayanlar için "Değiştirme"yi seçer, kasanın uygulamasını bekler.
2. Panel › Mağaza › Sayım › "Sayımları topla" (yer: sayımların açıldığı yer, sahibin dediğine göre Depo): toplanacak sayımları işaretler; bölümleri ("1. bölüm", "2. bölüm") hazır gelir, gerekirse listeden değiştirir; iki kez sayılan yere aynı bölümü seçer.
3. Soruları yanıtlar, önizlemedeki toplam ve farka bakar, "Stoğu topla"ya bir kez basar. Kasa açıksa en geç 20 dakikada uygulanır; hemen istenirse kasada
   Yönetim › Stok › "Panelden belgeleri al" yarım dakika arayla iki kez.
4. Birkaç ürünün rafını önizlemeyle karşılaştırır. Yanlış sayım varsa çıkarıp yeniden toplar; kasa uygulayana kadar iptal edebilir.

## T40: kasa 0.136.0 (bitti), mağazada denenecek (sırası: [kontrol-listesi.md](kontrol-listesi.md) B)

Panel kısa süre kapalı kalıp açılınca gün sonları yaklaşık 10 dakikada, en eskiden başlayarak gider; uzun kesintide patronun telefonuna haber gelir;
"Gönder" hemen ve tek günü yollar; telefonda "Reddedilenleri gördüm" ve gün sonu fotoğraf kartı.

## Sahibin yanıtları (28 Aralık) ve kalan tek soru

1. **Sayımların yeri:** 4, 5 ve 6 numaralı sayımlar **Depo'nun içindeki üç ayrı bölümdür** (sahip doğruladı). Toplama ekranı adları sırayla hazır getirir
   ("1. bölüm", "2. bölüm", "3. bölüm"); sahip gerçek adlarını sonra kendisi yazar. Sayım belgesinin yerinde "Depo" değil "Mağaza" yazıyorsa toplamadan önce
   sahibe söylenir. **Kalan soru:** 4 ve 5 "Değiştirme" ile mi "Sıfırla" ile mi onaylandı? Belgede yazar, önizleme de sorar; işi durdurmaz.
2. **Veritabanı kapanınca haberin adresi:** sahip verdi. Depo herkese açık olduğu için adres burada yazmaz: Vercel'de panelin `KESINTI_EPOSTA` değişkeninde
   (yalnız canlı). **Onu okuyan kod yazılmadı**, 0.205.0'da yok; sıradaki küçük iş ([uyari-sozlesme.md](uyari-sozlesme.md) P2): günde en çok bir e-posta; değişken boşsa hiçbir şey gitmez.
3. **Sunucu dışındaki yedek:** sahip öneriyi kabul etti: panelin bugün de kullandığı **özel Vercel Blob deposu**. Panelin otomatik günlük yedeği oraya zaten yazılır
   (docs/YEDEK.md § 13) ve Coolify sunucusunun dışındadır; yeni hizmet ve ek ücret gerekmez. Taşımadan sonraki sabah oraya yeni bir yedeğin düştüğü ve açıldığı
   görülür. Coolify'ın kendi günlük yedeği sunucuda ayrıca durur. Panelin tamamı taşınınca da bu kopya Vercel Blob'da kalır; panel oradan silinmeden önce yeni yeri sahibe sorulur.

## Taşıma için hazır olanlar (T43)

- Coolify'da "Asil Yönetim Paneli" projesi ve "asil-panel" ağı açık, içi boş. Sunucunun Frankfurt'a uzaklığı 2–3 ms (sınır 5 ms).
- Vercel'de hiçbir değişken konmadı, ad kaydı açılmadı. Neon ücretli planda; taşıma bitene kadar planı değiştirilmez.
- Taşıma başlamadan kapı provası (`node scripts/tasima/deneme.mjs --parca=kapi`) bir kez daha geçmelidir. Bulut oturumunda kutu kurulamazsa hazır bir kutunun adı
  `TASIMA_IMAJ` ile verilir. Docker ağı 192.0.2.x aralığında **açılmaz**: makinenin kendi bağlantısıyla çakışır.
- PostgreSQL 18 ile denetimlerin de GitHub'da koşması önerisi uygulanmadı.

## Küçük açıklar (tablodaki işlere eklenir)

- Veritabanı kapanınca giden haber yazılmadı: `KESINTI_EPOSTA`'yı okuyan kod yok ("Sahibin yanıtları" 2, [uyari-sozlesme.md](uyari-sozlesme.md) P2).
- Kodsuz kalan bildirimler `tests/uyari-kalan.ts`'te (mağazanın tanım ekranları 0.206.3 ile bitti).
- Aynı günün içinde kasadan tutarsız, panelden tutarlı mal girişi varsa değer geliş sırasına göre değişir (miktar aynı); eski davranış.
- Kişinin başlattığı kasa raporu ve gider yazımları şube listesini işlem sürerken okuyabilir (`kayitParasi`'na `tx` verilmeyen yerler); sabah işi ve kasadan
  gelen gün sonları 0.200.0 ile düzeldi, burada takılma görülmedi, denenmedi de.

## Bulut makinesinde işe yarayanlar

- Ağır denetimleri GitHub koşar: PR taslak açılır, yerelde yalnız değişen yere dokunan testler koşar. Taslak `gh api -X POST
  repos/<depo>/pulls/<no>/ccr/ready_for_review` ile hazıra alınır.
- Yerelde açılan her kasa ve panel `ASILPOS_CLOUD_URL` ile bu makineye bağlanır (kasada `http://127.0.0.1:9`; panel yalnız https kabul eder: `https://127.0.0.1:9`); yoksa canlı AsilPOS Uzaktan'a istek gidebilir.
- Kasanın denetimleri İstanbul saatiyle 05.00'i geçerken topluca düşer: 04.20–05.05 arasında kasa PR'ı gönderilmez.
- Yeni çalışma klasöründe `npx next typegen` bir kez, `node scripts/surucu-yamasi.mjs` bir kez koşar; `node_modules/postgres` bağlantı değil gerçek kopya olur.
