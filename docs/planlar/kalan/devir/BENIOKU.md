# Devir: 28 Aralık 2026

Bu klasör, 27 ve 28 Aralık'taki oturumdan kalan işlerin tarifini, inceleme bulgularını ve verilmiş kararları taşır. Yeni oturum buradan sürer; başka bir
yere bakması gerekmez. Her işin kodu kendi dalında, dalın son "Ara kayıt" commit'indedir. Biten işin dosyası ve satırı silinir; klasör boşalınca o da.

## Önce

1. Açık PR'lara ve dalların son commit'ine bak. Son commit'i **bir saatten yeni** olan dalda önceki oturum hâlâ çalışıyor olabilir: başka işten başla.
2. Aşağıdaki sırayla git. Her işte: dalı al, ana dalı içine birleştir, farkı baştan sona oku, dosyadaki bulgulardan açık kalanları önce düşen testle düzelt,
   yazanı görmemiş ayrı bir ajana okut, PR aç, bütün denetimler yeşilken birleştir.
3. Panelde sıradaki boş ikinci hane alınır (0.190.0, 0.191.0 …); kasada 0.136.0'dan başlar. Aynı sürümü iki iş alırsa sonra gelen artırır.

## Yarım işler, sırasıyla

| No | İş | Depo ve dal | Durum | Dosya |
| --- | --- | --- | --- | --- |
| T39 | Mağaza sayımları (#1–#6) bölüm olur, stok toplanır | panelde 0.190.0 ile | **Kod bitti.** Kalan yalnız sahibin mağazada yapacakları (aşağıda); ajan 6 numaralı sayıma ve canlı stoğa dokunmaz | [sayim-bulgular.md](sayim-bulgular.md) |
| T38 | Uyarı ne olduğunu, nedenini, neyin güvende olduğunu ve ne yapılacağını söyler; kısa kod ve "Kopyala" düğmesi | kasa `uyarilar-acik-anlatsin` (PR 478), panel `uyarilar-ne-oldugunu-soylesin` (PR 672) | İkisi de yazıldı ve incelendi, bulgular düzeltiliyor. **Kasanınki para bulgusu yüzünden düzelmeden birleşmez** (kablosuz ağ kopup gelince ikinci sepet gidebiliyordu) | [uyari-sozlesme.md](uyari-sozlesme.md), [uyari-bulgular.md](uyari-bulgular.md) |
| T41 | Kesinti sonrası panel: kasaya doğru yanıt, geç gelen mal girişi, sabah işlerinin bir kez koşması | panel `kesinti-sonrasi-panel` | Yazıldı; stok ve para incelemesi bitti, bulguları düzeltiliyor; işler ve gizlilik incelemesi sürüyor | [kesinti-panel.md](kesinti-panel.md) |
| T40 | Kasa: panel geri gelince bekleyen gün sonları hemen ve sırayla gider; uzun süre gidemezse patronun telefonuna haber | kasa `kuyruk-panel-geri-gelince` | Yazıldı, iki inceleme yapıldı, kural sadeleştirildi. Kalan: ikinci bağımsız benzetim, sürüm, PR | [kasa-kuyruk.md](kasa-kuyruk.md) |
| T42 | Kasa bilgisayarının adresi değişince kasa söyler, yeni karekodu gösterir, patronun telefonuna haber gider | kasa `adres-kendini-duzeltsin` | İlk dilim yazıldı, testleri ve ekranları tamam. Kalan: bağımsız inceleme, uyarı kodu (T38'den sonra), sürüm, PR. Sonraki dilimler dosyada (fiş yazıcısı, açık sayfanın kendini düzeltmesi) | [kasa-adres.md](kasa-adres.md) |
| T43 | Veritabanının Neon'dan sahibin Coolify sunucusuna taşınması | araçlar panelde 0.189.0 ile | Araçlar ana dalda; **taşıma yapılmadı**. Günün sırası: [../../coolify-tasima.md](../../coolify-tasima.md), ayrıntısı | [tasima-gunu.md](tasima-gunu.md) |
| T31 | Panelin küçük metinleri | panel `panel-kucuk-duzeltmeler` | Bir bölümü yazıldı, incelenmedi | [../isler.md](../isler.md) T31 |
| T24 | Asistanın tedarikçi hesabı kartları (2. bölüm) | dal yok | Sözleşmesi hazır, kod yok | [asistan-cari-sozlesme.md](asistan-cari-sozlesme.md) |

Dosyalardaki "session folder" ve göreli yollar önceki oturumun geçici klasörüdür; artık yoktur, gerekmez.

## Sahibin 27–28 Aralık'ta söyledikleri

- **Sayım (T39):** "Daha önce saydıklarım boşa gitmesin; bölüm bölüm göstersin ama toplam sayı versin. 1-2-3-4-5-6 olanların bölümlerini birinci bölüm, ikinci
  bölüm yaz, ben sonra değiştireyim, stokları da topla." Bölüm adı başlarken eklenir, sonra değişir, kaydedilir ve kolayca seçilir. Canlı stok yalnız sahibin
  kendi bastığı düğmeyle değişir; 6 numaralı sayıma ajan dokunmaz.
- **Adresler (T42):** "Başka yerde de olmasın, yazılımla kalıcı yap": Pavo bitti (kasa 0.134.0), sırada tabletler, karekod ve ağ yazıcısı.
- **Taşıma (T43):** Coolify'da ayrı proje; hiçbir şey eksik kalmaz; sahip Vercel'de hiçbir şey yapmaz. Panelin tamamı sonra oraya geçer. Bu taşıma için "tam yetki"
  verdi. Kaydın durduğu birkaç dakika sahibe **önceden** söylenir, sakin bir an seçilir. Neon silinmez; en erken bir ay sonra sahibin kararıyla kapanır.
  O sunucuda başka müşterilerin projeleri de vardır: onlara, ağlarına ve yedeklerine dokunulmaz.
- **Uyarılar (T38):** "Çıkan uyarıdan ne olduğunu anlayalım, sana da söylemesi kolay olsun."

## T39: sahibin mağazada yapacakları

1. 6 numaralı sayım hâlâ açıksa bitirir ve onaylar; sayılmayanlar için "Değiştirme"yi seçer, kasanın uygulamasını bekler.
2. Panel › Mağaza › Sayım › "Sayımları topla": toplanacak sayımları işaretler, adlarını yazar ("1. bölüm", "2. bölüm"); iki kez sayılan yere aynı adı verir.
3. Soruları yanıtlar, önizlemedeki toplam ve farka bakar, "Stoğu topla"ya bir kez basar. Kasa açıksa en geç 20 dakikada uygulanır; hemen istenirse kasada
   Yönetim › Stok › "Panelden belgeleri al" yarım dakika arayla iki kez.
4. Birkaç ürünün rafını önizlemeyle karşılaştırır. Yanlış sayım varsa çıkarıp yeniden toplar; kasa uygulayana kadar iptal edebilir.

## Sahibe sorulacaklar (hiçbiri işi durdurmaz)

1. Mağazanın 4, 5 ve 6 numaralı sayımları Mağaza için mi Depo için mi açıldı; 4 ve 5 "Değiştirme" ile mi "Sıfırla" ile mi onaylandı? (T39'un önizlemesi de sorar.)
2. Veritabanı kapanınca haber hangi e-postaya gitsin? Öneri: kendi adresi, günde en çok bir.
3. Taşımadan sonra yedeğin bir kopyası sunucunun dışında nerede dursun?

## Taşıma için hazır olanlar (T43)

- Coolify'da "Asil Yönetim Paneli" projesi ve "asil-panel" ağı açık, içi boş. Sunucunun Frankfurt'a uzaklığı 2–3 ms (sınır 5 ms).
- Vercel'de hiçbir değişken konmadı, ad kaydı açılmadı. Neon ücretli planda; taşıma bitene kadar planı değiştirilmez.
- Taşıma başlamadan kapı provası (`node scripts/tasima/deneme.mjs --parca=kapi`) bir kez daha geçmelidir. Bulut oturumunda kutu kurulamazsa hazır bir kutunun adı
  `TASIMA_IMAJ` ile verilir. Docker ağı 192.0.2.x aralığında **açılmaz**: makinenin kendi bağlantısıyla çakışır.
- PostgreSQL 18 ile denetimlerin de GitHub'da koşması önerisi uygulanmadı.

## Küçük açıklar (tablodaki işlere eklenir)

- Önceki mal girişi işinden: kasanın "gün" yanıtının metni hâlâ "panel yalnız bugünü ve dünü kabul eder" diyor (T41 birleşince T38'in kasa payıyla düzelir).
- Panelde iki kişi aynı anda iki ürüne aynı adı verirse biri reddedilir ama onun yeni fiyatı sitede kalmış olur.
- Zayi sayfasında "Tümü" ve tek gün seçilince yalnız ilk kasa görünür. `DB_QUOTA_MB` varsayılanı (512) hâlâ ücretli plana geçmeyi önerir.
- Kasada Windows'un kısayol günlüğünde Türkçe harfler bozuk yazılıyor.

## Bulut makinesinde işe yarayanlar

- Ağır denetimleri GitHub koşar: PR taslak açılır, yerelde yalnız değişen yere dokunan testler koşar. Taslak `gh api -X POST
  repos/<depo>/pulls/<no>/ccr/ready_for_review` ile hazıra alınır.
- Yerelde açılan her kasa ve panel `ASILPOS_CLOUD_URL` ile bu makineye bağlanır (kasada `http://127.0.0.1:9`; panel yalnız https kabul eder: `https://127.0.0.1:9`); yoksa canlı AsilPOS Uzaktan'a istek gidebilir.
- Kasanın denetimleri İstanbul saatiyle 05.00'i geçerken topluca düşer: 04.20–05.05 arasında kasa PR'ı gönderilmez.
- Yeni çalışma klasöründe `npx next typegen` bir kez, `node scripts/surucu-yamasi.mjs` bir kez koşar; `node_modules/postgres` bağlantı değil gerçek kopya olur.
